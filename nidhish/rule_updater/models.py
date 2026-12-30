from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum
import hashlib
from typing import Any, Optional


class RuleType(str, Enum):
    SLAB_RATE = "SLAB_RATE"
    SURCHARGE = "SURCHARGE"
    CESS = "CESS"
    DEDUCTION_LIMIT = "DEDUCTION_LIMIT"
    REBATE_87A = "REBATE_87A"
    STCG_RATE = "STCG_RATE"
    LTCG_RATE = "LTCG_RATE"
    LTCG_EXEMPTION = "LTCG_EXEMPTION"
    TDS_THRESHOLD = "TDS_THRESHOLD"
    TDS_RATE = "TDS_RATE"
    CII_INDEX = "CII_INDEX"


class SourceAuthorityLevel(str, Enum):
    ACT = "ACT"                  # Highest: Finance Act / Income-Tax Act
    GAZETTE = "GAZETTE"          # Gazette of India notification
    CIRCULAR = "CIRCULAR"        # CBDT circular
    NOTIFICATION = "NOTIFICATION"  # Press release / order


AUTHORITY_RANK: dict[SourceAuthorityLevel, int] = {
    SourceAuthorityLevel.ACT: 4,
    SourceAuthorityLevel.GAZETTE: 3,
    SourceAuthorityLevel.CIRCULAR: 2,
    SourceAuthorityLevel.NOTIFICATION: 1,
}


def compute_sha256(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class ProposedRuleChange:
    rule_id: str
    rule_type: RuleType
    description: str
    financial_year: str  # e.g. "FY 2026-27"
    assessment_year: str  # e.g. "AY 2027-28"
    effective_date: str  # ISO YYYY-MM-DD
    value: float | int   # rate percent or integer paise
    unit: str            # "PERCENTAGE" | "PAISE" | "INDEX"
    source_url: str
    source_document: str
    source_publication_date: str
    raw_content: str
    applicability: str = "INDIVIDUAL_RESIDENT"
    authority_level: SourceAuthorityLevel = SourceAuthorityLevel.NOTIFICATION
    expiry_date: Optional[str] = None
    content_hash: str = ""
    proposed_by: str = "ai_parser"
    affected_modules: tuple[str, ...] = ("TaxEstimator",)
    regime: Optional[str] = None

    def with_hash(self) -> ProposedRuleChange:
        if self.content_hash:
            return self
        return ProposedRuleChange(
            **{**asdict(self), "content_hash": compute_sha256(self.raw_content)}
        )

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["rule_type"] = self.rule_type.value
        d["authority_level"] = self.authority_level.value
        d["affected_modules"] = list(self.affected_modules)
        return d


@dataclass(frozen=True)
class ValidationCheckResult:
    check_name: str
    passed: bool
    message: str


@dataclass(frozen=True)
class ValidationReport:
    passed: bool
    checks: tuple[ValidationCheckResult, ...]
    checksum: str
    errors: tuple[str, ...] = field(default_factory=tuple)

    def to_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "checksum": self.checksum,
            "checks": [asdict(c) for c in self.checks],
            "errors": list(self.errors),
        }


@dataclass(frozen=True)
class VersionedTaxRule:
    rule_id: str
    rule_version: str
    rule_type: str
    description: str
    financial_year: str
    assessment_year: str
    effective_date: str
    expiry_date: Optional[str]
    value: float | int
    unit: str
    regime: Optional[str]
    applicability: str
    source_url: str
    source_document: str
    source_publication_date: str
    authority_level: str
    content_hash: str
    verification_status: str
    previous_rule_version: Optional[str]
    created_at: str
    is_active: bool = True

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class AuditLogRecord:
    change_id: str
    rule_id: str
    rule_description: str
    action: str  # "COMMIT" | "ROLLBACK" | "REJECT"
    previous_value: Optional[str]
    new_value: str
    effective_date: str
    financial_year: str
    source_authority: str
    source_document: str
    publication_date: str
    status: str
    approved_by: str
    checksum: str
    affected_modules: tuple[str, ...]
    recorded_at: str

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["affected_modules"] = list(self.affected_modules)
        return d
