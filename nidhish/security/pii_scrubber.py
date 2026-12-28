from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Iterable


class ProhibitedCredentialError(ValueError):
    """Raised when text attempts to submit prohibited banking secrets."""


_PROHIBITED_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("UPI_PIN", re.compile(r"\bupi\s*pin\s*(?:is|:|=)\s*\d{4,6}\b", re.IGNORECASE)),
    ("ATM_PIN", re.compile(r"\batm\s*pin\s*(?:is|:|=)\s*\d{4,6}\b", re.IGNORECASE)),
    ("CVV", re.compile(r"\bcvv\s*(?:is|:|=)\s*\d{3,4}\b", re.IGNORECASE)),
    ("OTP", re.compile(r"\botp\s*(?:is|:|=)\s*\d{4,8}\b", re.IGNORECASE)),
    ("NET_BANKING_PASSWORD", re.compile(r"\bnet\s*banking\s*password\s*(?:is|:|=)\s*\S+", re.IGNORECASE)),
)

_PII_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("PAN", re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b")),
    ("TAN", re.compile(r"\b[A-Z]{4}[0-9]{5}[A-Z]\b")),
    ("AADHAAR", re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")),
    ("IFSC", re.compile(r"\b[A-Z]{4}0[A-Z0-9]{6}\b")),
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("UPI_ID", re.compile(r"\b[a-zA-Z0-9._-]{2,}@(?:oksbi|okhdfcbank|okaxis|okicici|ybl|ibl|axl|paytm|upi)\b", re.IGNORECASE)),
    ("PHONE", re.compile(r"(?<![\d₹])(?<!paise\s)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d|\s*paise\b)", re.IGNORECASE)),
    ("SURVEY", re.compile(r"\b(?:Survey|Khata)\s*(?:No\.?|#)\s*[A-Z0-9/-]+\b", re.IGNORECASE)),
    ("ACCT", re.compile(r"\b\d{11,18}\b")),
)


@dataclass(frozen=True)
class RedactionResult:
    scrubbed_text: str
    replacements: dict[str, str]  # placeholder -> original
    redaction_counts: dict[str, int]

    @property
    def total_redactions(self) -> int:
        return sum(self.redaction_counts.values())


def assert_no_prohibited_credentials(text: str) -> None:
    """Hard-block UPI PIN, ATM PIN, CVV, OTP, and net banking passwords."""
    for label, pattern in _PROHIBITED_SECRET_PATTERNS:
        if pattern.search(text):
            raise ProhibitedCredentialError(
                f"Security policy violation: FinPilot never requests, processes, or stores {label}."
            )


class PIIScrubber:
    """Reversible PII redactor that masks sensitive Indian identifiers before LLM calls."""

    def scrub(self, text: str, extra_names: Iterable[str] = ()) -> RedactionResult:
        assert_no_prohibited_credentials(text)
        replacements: dict[str, str] = {}
        reverse_lookup: dict[str, str] = {}
        counts: dict[str, int] = {}
        scrubbed = text

        def _make_replacer(label: str):
            def _replace(match: re.Match[str]) -> str:
                raw = match.group(0)
                if raw in reverse_lookup:
                    return reverse_lookup[raw]
                idx = counts.get(label, 0) + 1
                counts[label] = idx
                token = f"[{label}_{idx}]"
                replacements[token] = raw
                reverse_lookup[raw] = token
                return token

            return _replace

        for name in extra_names:
            cleaned = name.strip()
            if len(cleaned) >= 2:
                scrubbed = re.sub(re.escape(cleaned), _make_replacer("NAME"), scrubbed, flags=re.IGNORECASE)

        for label, pattern in _PII_PATTERNS:
            scrubbed = pattern.sub(_make_replacer(label), scrubbed)

        return RedactionResult(
            scrubbed_text=scrubbed,
            replacements=replacements,
            redaction_counts=counts,
        )

    @staticmethod
    def restore(scrubbed_text: str, replacements: dict[str, str]) -> str:
        restored = scrubbed_text
        for token, original in replacements.items():
            restored = restored.replace(token, original)
        return restored
