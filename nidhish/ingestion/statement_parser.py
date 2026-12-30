from __future__ import annotations

import csv
from dataclasses import asdict, dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
import io
import re
from typing import Optional


class PdfParserUnavailableError(RuntimeError):
    """Raised when neither optional pdfplumber nor pypdf is installed."""

_AMOUNT_CLEAN_RE = re.compile(r"[^\d.-]")
_DATE_FORMATS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%d %b %Y")
_PDF_ROW_RE = re.compile(
    r"(\d{2,4}[-/]\d{2}[-/]\d{2,4})\s+(.+?)\s+(-?[\d,]+\.\d{2})\s+(DR|CR|DEBIT|CREDIT)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ParsedTransaction:
    account_id: str
    transaction_date: str  # ISO YYYY-MM-DD
    amount_paise: int      # Non-negative integer paise
    tx_type: str           # "DEBIT" | "CREDIT"
    raw_narration: str
    channel: str           # "UPI" | "NEFT" | "IMPS" | "ATM" | "CARD" | "BANK"
    balance_after_paise: Optional[int]
    fingerprint: str
    potential_duplicate: bool = False

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


@dataclass(frozen=True)
class StatementParseResult:
    account_id: str
    source_format: str  # "CSV" | "PDF"
    transactions: tuple[ParsedTransaction, ...]
    duplicate_count: int
    total_debits_paise: int
    total_credits_paise: int
    balance_invariant_ok: Optional[bool]
    warnings: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        d = asdict(self)
        d["transactions"] = [t.to_dict() for t in self.transactions]
        return d


def _to_iso_date(raw: str) -> str:
    s = raw.strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError(f"Unrecognized date format: {raw!r}")


def _to_paise(raw: str, *, allow_negative: bool = False) -> int:
    cleaned = _AMOUNT_CLEAN_RE.sub("", (raw or "").strip())
    if not cleaned or cleaned in ("-", ".", "-."):
        return 0
    try:
        dec = Decimal(cleaned) * Decimal(100)
        paise = int(dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except InvalidOperation:
        return 0
    return paise if allow_negative else abs(paise)


def _detect_channel(narration: str) -> str:
    up = narration.upper()
    for kw in ("UPI", "NEFT", "IMPS", "RTGS", "ATM", "POS", "NACH"):
        if kw in up:
            return "CARD" if kw == "POS" else kw
    return "BANK"


def compute_dedup_fingerprint(account_id: str, tx_date: str, amount_paise: int, narration: str) -> str:
    canonical = f"{account_id}|{tx_date}|{amount_paise}|{re.sub(r'\s+', ' ', narration.strip().lower())}"
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]


class StatementParser:
    """Ephemeral in-memory parser for Indian bank CSV & PDF statements."""

    def parse_csv_bytes(self, content: bytes, account_id: str = "acc_primary") -> StatementParseResult:
        text = content.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        txs: list[ParsedTransaction] = []
        seen: dict[str, int] = {}
        warnings: list[str] = []

        for idx, row in enumerate(reader, start=1):
            norm = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            raw_date = norm.get("date") or norm.get("txn date") or norm.get("transaction date") or ""
            narration = norm.get("narration") or norm.get("description") or norm.get("particulars") or ""
            if not raw_date or not narration:
                continue
            try:
                iso_date = _to_iso_date(raw_date)
            except ValueError as exc:
                warnings.append(f"Row {idx}: {exc}")
                continue

            debit_str = norm.get("debit") or norm.get("withdrawal") or norm.get("dr") or ""
            credit_str = norm.get("credit") or norm.get("deposit") or norm.get("cr") or ""
            amount_str = norm.get("amount") or ""
            type_str = (norm.get("type") or "").upper()

            debit_p = _to_paise(debit_str)
            credit_p = _to_paise(credit_str)
            if debit_p > 0:
                amount_p, tx_type = debit_p, "DEBIT"
            elif credit_p > 0:
                amount_p, tx_type = credit_p, "CREDIT"
            elif amount_str:
                amount_p = _to_paise(amount_str)
                if "DR" in type_str or "DEB" in type_str or "WITHDRAW" in type_str:
                    tx_type = "DEBIT"
                elif "CR" in type_str or "CRED" in type_str or "DEPOSIT" in type_str:
                    tx_type = "CREDIT"
                else:
                    tx_type = "DEBIT" if amount_str.strip().startswith("-") else "CREDIT"
            else:
                continue

            bal_str = norm.get("balance") or norm.get("closing balance") or ""
            bal_p = _to_paise(bal_str, allow_negative=True) if bal_str else None
            fp = compute_dedup_fingerprint(account_id, iso_date, amount_p, narration)
            is_dup = fp in seen
            seen[fp] = seen.get(fp, 0) + 1

            txs.append(
                ParsedTransaction(
                    account_id=account_id,
                    transaction_date=iso_date,
                    amount_paise=amount_p,
                    tx_type=tx_type,
                    raw_narration=narration,
                    channel=_detect_channel(narration),
                    balance_after_paise=bal_p,
                    fingerprint=fp,
                    potential_duplicate=is_dup,
                )
            )

        bal_ok = self._check_running_balance(txs, warnings)
        return StatementParseResult(
            account_id=account_id,
            source_format="CSV",
            transactions=tuple(txs),
            duplicate_count=sum(1 for t in txs if t.potential_duplicate),
            total_debits_paise=sum(t.amount_paise for t in txs if t.tx_type == "DEBIT"),
            total_credits_paise=sum(t.amount_paise for t in txs if t.tx_type == "CREDIT"),
            balance_invariant_ok=bal_ok,
            warnings=tuple(warnings),
        )

    def parse_pdf_bytes(self, content: bytes, account_id: str = "acc_primary") -> StatementParseResult:
        """Parse bank statement PDF strictly in-memory without writing to disk."""
        extracted_text = ""
        warnings: list[str] = []
        has_pdfplumber = False
        has_pypdf = False
        try:
            import pdfplumber
            has_pdfplumber = True
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                extracted_text = "\n".join((page.extract_text() or "") for page in pdf.pages)
        except ModuleNotFoundError:
            pass
        except Exception as exc:
            warnings.append(f"pdfplumber extraction error: {exc}")

        if not has_pdfplumber:
            try:
                from pypdf import PdfReader
                has_pypdf = True
                reader = PdfReader(io.BytesIO(content))
                extracted_text = "\n".join((p.extract_text() or "") for p in reader.pages)
            except ModuleNotFoundError:
                pass
            except Exception as exc:
                warnings.append(f"pypdf extraction error: {exc}")

        if not has_pdfplumber and not has_pypdf:
            raise PdfParserUnavailableError(
                "Optional PDF parser (pypdf or pdfplumber) is not installed. Install via: pip install pypdf pdfplumber"
            )

        txs: list[ParsedTransaction] = []
        seen: set[str] = set()
        for m in _PDF_ROW_RE.finditer(extracted_text):
            try:
                iso_date = _to_iso_date(m.group(1))
            except ValueError:
                continue
            narration = m.group(2).strip()
            amount_p = _to_paise(m.group(3))
            tx_type = "CREDIT" if m.group(4).upper().startswith("CR") else "DEBIT"
            fp = compute_dedup_fingerprint(account_id, iso_date, amount_p, narration)
            is_dup = fp in seen
            seen.add(fp)
            txs.append(
                ParsedTransaction(
                    account_id=account_id,
                    transaction_date=iso_date,
                    amount_paise=amount_p,
                    tx_type=tx_type,
                    raw_narration=narration,
                    channel=_detect_channel(narration),
                    balance_after_paise=None,
                    fingerprint=fp,
                    potential_duplicate=is_dup,
                )
            )
        if not txs and not warnings:
            warnings.append("No structured bank transactions detected in PDF text layer.")
        return StatementParseResult(
            account_id=account_id,
            source_format="PDF",
            transactions=tuple(txs),
            duplicate_count=sum(1 for t in txs if t.potential_duplicate),
            total_debits_paise=sum(t.amount_paise for t in txs if t.tx_type == "DEBIT"),
            total_credits_paise=sum(t.amount_paise for t in txs if t.tx_type == "CREDIT"),
            balance_invariant_ok=None,
            warnings=tuple(warnings),
        )

    @staticmethod
    def _check_running_balance(txs: list[ParsedTransaction], warnings: list[str]) -> Optional[bool]:
        with_bal = [t for t in txs if t.balance_after_paise is not None]
        if len(with_bal) < 2:
            return None
        all_ok = True
        for prev, curr in zip(txs, txs[1:]):
            if prev.balance_after_paise is None or curr.balance_after_paise is None:
                continue
            delta = curr.amount_paise if curr.tx_type == "CREDIT" else -curr.amount_paise
            expected = prev.balance_after_paise + delta
            if abs(expected - curr.balance_after_paise) > 100:  # ₹1 rounding tolerance
                all_ok = False
                warnings.append(
                    f"Running balance mismatch on {curr.transaction_date}: "
                    f"expected ₹{expected // 100:,}, got ₹{curr.balance_after_paise // 100:,}."
                )
        return all_ok
