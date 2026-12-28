from __future__ import annotations

from dataclasses import asdict, dataclass
import re
from typing import Any

# Reuse PatramGuard's tri-state Zero-Silent-Error verification contract
PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
TAN_RE = re.compile(r"^[A-Z]{4}[0-9]{5}[A-Z]$")


@dataclass(frozen=True)
class VerificationDecision:
    field: str
    value: Any
    status: str  # "accept" | "send_for_review" | "abstain"
    confidence: float
    reasons: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["reasons"] = list(self.reasons)
        return d


@dataclass(frozen=True)
class TaxDocVerificationReport:
    doc_type: str  # "FORM_16" | "FORM_26AS" | "AIS"
    overall_status: str  # "accept" | "send_for_review" | "abstain"
    accepted_count: int
    review_count: int
    abstained_count: int
    arithmetic_invariants_passed: bool
    decisions: tuple[VerificationDecision, ...]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["decisions"] = [dec.to_dict() for dec in self.decisions]
        return d


class TaxDocumentVerifier:
    """Zero-Silent-Error verification gate for Form 16, Form 26AS & AIS payloads.

    Returns strict tri-state decisions (`accept` | `send_for_review` | `abstain`)
    inspired by the PatramGuard conformal + arithmetic-invariant architecture.
    """

    TOLERANCE_PAISE = 100  # ₹1 rounding tolerance

    def verify_form_16(self, doc: dict[str, Any]) -> TaxDocVerificationReport:
        decisions: list[VerificationDecision] = []
        arith_ok = True

        # 1. Identifier checks (PAN / TAN)
        pan = str(doc.get("employee_pan") or "").strip().upper()
        if not pan:
            decisions.append(VerificationDecision("employee_pan", None, "abstain", 0.0, ("Field blank or missing.",)))
        elif PAN_RE.match(pan):
            decisions.append(VerificationDecision("employee_pan", pan, "accept", 0.99, ("Valid PAN format.",)))
        else:
            decisions.append(
                VerificationDecision("employee_pan", pan, "send_for_review", 0.25, ("Invalid PAN checksum/regex format.",))
            )

        tan = str(doc.get("employer_tan") or "").strip().upper()
        if not tan:
            decisions.append(VerificationDecision("employer_tan", None, "abstain", 0.0, ("Field blank or missing.",)))
        elif TAN_RE.match(tan):
            decisions.append(VerificationDecision("employer_tan", tan, "accept", 0.99, ("Valid TAN format.",)))
        else:
            decisions.append(
                VerificationDecision("employer_tan", tan, "send_for_review", 0.25, ("Invalid TAN format.",))
            )

        # 2. Arithmetic invariant: Gross Salary - Exemptions - Deductions == Taxable Income
        gross = doc.get("gross_salary_paise")
        ded = doc.get("total_deductions_paise", 0)
        taxable = doc.get("taxable_income_paise")
        if gross is None or taxable is None:
            decisions.append(
                VerificationDecision(
                    "income_math", None, "abstain", 0.0, ("Gross or taxable salary missing — refusing to guess.",)
                )
            )
            arith_ok = False
        else:
            expected_taxable = max(0, int(gross) - int(ded))
            if abs(expected_taxable - int(taxable)) <= self.TOLERANCE_PAISE:
                decisions.append(
                    VerificationDecision(
                        "income_math", int(taxable), "accept", 0.98, ("Gross - Deductions == Taxable invariant passed.",)
                    )
                )
            else:
                arith_ok = False
                decisions.append(
                    VerificationDecision(
                        "income_math",
                        int(taxable),
                        "send_for_review",
                        0.18,
                        (
                            f"Arithmetic mismatch: Gross ({gross}) - Ded ({ded}) = {expected_taxable}, "
                            f"but document reports {taxable}.",
                        ),
                    )
                )

        # 3. Quarterly TDS sum invariant: Q1+Q2+Q3+Q4 == total_tds_deducted_paise
        q_tds = doc.get("quarterly_tds_paise")
        total_tds = doc.get("total_tds_deducted_paise")
        if q_tds is not None and total_tds is not None:
            q_sum = sum(int(x) for x in q_tds)
            if abs(q_sum - int(total_tds)) <= self.TOLERANCE_PAISE:
                decisions.append(
                    VerificationDecision(
                        "quarterly_tds_sum", int(total_tds), "accept", 0.99, ("Q1+Q2+Q3+Q4 TDS sum matches total.",)
                    )
                )
            else:
                arith_ok = False
                decisions.append(
                    VerificationDecision(
                        "quarterly_tds_sum",
                        int(total_tds),
                        "send_for_review",
                        0.15,
                        (f"Quarterly TDS sum ({q_sum}) does not equal declared total ({total_tds}).",),
                    )
                )
        elif total_tds is None:
            decisions.append(
                VerificationDecision("total_tds_deducted_paise", None, "abstain", 0.0, ("Total TDS missing.",))
            )
        else:
            decisions.append(
                VerificationDecision(
                    "total_tds_deducted_paise", int(total_tds), "accept", 0.90, ("Present; no quarterly breakdown to cross-check.",)
                )
            )

        # 4. Cross-check against external OCR/26AS witness if provided
        witness_tds = doc.get("form_26as_witness_tds_paise")
        if witness_tds is not None and total_tds is not None:
            if abs(int(witness_tds) - int(total_tds)) <= self.TOLERANCE_PAISE:
                decisions.append(
                    VerificationDecision("peer_26as_match", int(total_tds), "accept", 0.99, ("Matches Form 26AS witness.",))
                )
            else:
                arith_ok = False
                decisions.append(
                    VerificationDecision(
                        "peer_26as_match",
                        int(total_tds),
                        "send_for_review",
                        0.20,
                        (f"Form 16 TDS ({total_tds}) disagrees with Form 26AS ({witness_tds}).",),
                    )
                )

        accepted = sum(1 for d in decisions if d.status == "accept")
        review = sum(1 for d in decisions if d.status == "send_for_review")
        abstained = sum(1 for d in decisions if d.status == "abstain")
        overall = "send_for_review" if review > 0 else ("abstain" if abstained == len(decisions) else "accept")

        return TaxDocVerificationReport(
            doc_type=str(doc.get("doc_type", "FORM_16")).upper(),
            overall_status=overall,
            accepted_count=accepted,
            review_count=review,
            abstained_count=abstained,
            arithmetic_invariants_passed=arith_ok,
            decisions=tuple(decisions),
        )
