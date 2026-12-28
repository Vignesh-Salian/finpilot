from __future__ import annotations

import json
import re
from typing import Any, Callable, Optional

from nidhish.rule_updater.models import ProposedRuleChange, RuleType, SourceAuthorityLevel
from nidhish.tax_engine.rules import rupees

_AMOUNT_RE = re.compile(r"(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)", re.IGNORECASE)
_PERCENT_RE = re.compile(r"(\d{1,2}(?:\.\d{1,2})?)\s*%")
_FY_RE = re.compile(r"FY\s*(\d{4})-(\d{2})", re.IGNORECASE)
_DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")


def _next_ay(fy: str) -> str:
    m = re.match(r"FY\s+(\d{4})-(\d{2})", fy)
    if not m:
        return "AY 2027-28"
    y = int(m.group(1))
    return f"AY {y + 1}-{(y + 2) % 100:02d}"


class RegulatoryRuleParser:
    """Extracts structured ProposedRuleChange candidates from official gazette/circular text.

    Supports deterministic offline regex extraction and an optional LLM structured-JSON hook.
    Outputs are NEVER committed directly — they must pass RuleValidator.
    """

    def __init__(self, llm_extractor: Optional[Callable[[str], dict[str, Any]]] = None) -> None:
        self._llm_extractor = llm_extractor

    def parse_document(
        self,
        text: str,
        source_url: str,
        source_document: str,
        publication_date: str,
        authority_level: SourceAuthorityLevel = SourceAuthorityLevel.CIRCULAR,
    ) -> ProposedRuleChange:
        if self._llm_extractor is not None:
            data = self._llm_extractor(text)
            return ProposedRuleChange(
                rule_id=data["rule_id"],
                rule_type=RuleType(data["rule_type"]),
                description=data["description"],
                financial_year=data["financial_year"],
                assessment_year=data.get("assessment_year") or _next_ay(data["financial_year"]),
                effective_date=data.get("effective_date", publication_date),
                value=data["value"],
                unit=data["unit"],
                source_url=source_url,
                source_document=source_document,
                source_publication_date=publication_date,
                raw_content=text,
                authority_level=authority_level,
                proposed_by="llm_structured_parser",
                affected_modules=tuple(data.get("affected_modules", ["TaxEstimator"])),
            ).with_hash()

        lower = text.lower()
        fy_m = _FY_RE.search(text)
        fy = f"FY {fy_m.group(1)}-{fy_m.group(2)}" if fy_m else "FY 2026-27"
        ay = _next_ay(fy)
        date_m = _DATE_RE.search(text)
        effective_date = date_m.group(1) if date_m else f"{fy.split()[1].split('-')[0]}-04-01"

        if "112a" in lower and ("exemption" in lower or "threshold" in lower):
            amt_m = _AMOUNT_RE.search(text)
            val = rupees(int(amt_m.group(1).replace(",", "").split(".")[0])) if amt_m else rupees(125_000)
            return ProposedRuleChange(
                rule_id="RULE_SEC_112A_LTCG_EXEMPT",
                rule_type=RuleType.LTCG_EXEMPTION,
                description="Section 112A LTCG annual exemption threshold",
                financial_year=fy,
                assessment_year=ay,
                effective_date=effective_date,
                value=val,
                unit="PAISE",
                source_url=source_url,
                source_document=source_document,
                source_publication_date=publication_date,
                raw_content=text,
                authority_level=authority_level,
                proposed_by="regex_clause_parser",
                affected_modules=("CapitalGainsEngine", "TaxEstimator"),
            ).with_hash()

        if "111a" in lower:
            pct_m = _PERCENT_RE.search(text)
            rate = float(pct_m.group(1)) if pct_m else 20.0
            return ProposedRuleChange(
                rule_id="RULE_SEC_111A_STCG_RATE",
                rule_type=RuleType.STCG_RATE,
                description="Section 111A STCG rate on listed equity",
                financial_year=fy,
                assessment_year=ay,
                effective_date=effective_date,
                value=rate,
                unit="PERCENTAGE",
                source_url=source_url,
                source_document=source_document,
                source_publication_date=publication_date,
                raw_content=text,
                authority_level=authority_level,
                proposed_by="regex_clause_parser",
                affected_modules=("CapitalGainsEngine", "TaxEstimator"),
            ).with_hash()

        if "194a" in lower:
            amt_m = _AMOUNT_RE.search(text)
            val = rupees(int(amt_m.group(1).replace(",", "").split(".")[0])) if amt_m else rupees(50_000)
            return ProposedRuleChange(
                rule_id="RULE_SEC_194A_THRESHOLD",
                rule_type=RuleType.TDS_THRESHOLD,
                description="Section 194A deposit interest TDS threshold",
                financial_year=fy,
                assessment_year=ay,
                effective_date=effective_date,
                value=val,
                unit="PAISE",
                source_url=source_url,
                source_document=source_document,
                source_publication_date=publication_date,
                raw_content=text,
                authority_level=authority_level,
                proposed_by="regex_clause_parser",
                affected_modules=("DepositsTaxEngine", "TdsReconciler"),
            ).with_hash()

        raise ValueError(
            f"Unable to deterministically extract tax rule from document: {json.dumps(text[:120])}"
        )
