from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator


class CompareRegimesRequest(BaseModel):
    gross_income_paise: int = Field(ge=0)
    old_regime_deductions_paise: int = Field(default=0, ge=0)
    is_salaried: bool = True
    financial_year: str = "FY 2026-27"


class TaxSummaryRequest(BaseModel):
    salary_gross_paise: int = Field(default=0, ge=0)
    business_professional_gross_paise: int = Field(default=0, ge=0)
    use_presumptive_44ada: bool = True
    savings_interest_paise: int = Field(default=0, ge=0)
    dividend_income_paise: int = Field(default=0, ge=0)
    other_income_paise: int = Field(default=0, ge=0)
    deduction_80c_other_paise: int = Field(default=0, ge=0)
    deduction_80d_self_paise: int = Field(default=0, ge=0)
    deduction_80d_parents_paise: int = Field(default=0, ge=0)
    deduction_80ccd1b_nps_paise: int = Field(default=0, ge=0)
    deduction_80g_paise: int = Field(default=0, ge=0)
    hra_exemption_paise: int = Field(default=0, ge=0)
    is_salaried: bool = True
    is_senior_citizen: bool = False
    is_super_senior_citizen: bool = False
    parents_senior_citizen: bool = False
    form_16_tds_paise: int = Field(default=0, ge=0)
    form_26as_tds_paise: int = Field(default=0, ge=0)
    ais_reported_tds_paise: int = Field(default=0, ge=0)
    advance_tax_paid_paise: int = Field(default=0, ge=0)
    self_assessment_tax_paid_paise: int = Field(default=0, ge=0)
    financial_year: str = "FY 2026-27"
    sync_to_cfo: bool = False


class SimulateImpactRequest(BaseModel):
    scenario_type: str = Field(pattern="^(REAL_ESTATE_SALE|EQUITY_TRADE)$")
    financial_year: str = "FY 2026-27"
    # Real estate fields (required for REAL_ESTATE_SALE — never defaulted to invented dates/types)
    property_type: Optional[str] = None
    purchase_date: Optional[str] = None
    sale_date: Optional[str] = None
    cost_basis_paise: int = Field(default=0, ge=0)
    sale_proceeds_paise: int = Field(default=0, ge=0)
    sale_expenses_paise: int = Field(default=0, ge=0)
    sec_54_reinvestment_paise: int = Field(default=0, ge=0)
    sec_54ec_bond_paise: int = Field(default=0, ge=0)
    # Equity fields
    stcg_111a_paise: int = Field(default=0, ge=0)
    ltcg_112a_paise: int = Field(default=0, ge=0)


class TdsReconcileRequest(BaseModel):
    form_16_tds_paise: int = Field(default=0, ge=0)
    form_16a_tds_paise: int = Field(default=0, ge=0)
    form_26as_tds_paise: int = Field(default=0, ge=0)
    ais_reported_tds_paise: int = Field(default=0, ge=0)
    sec_194ia_tds_paise: int = Field(default=0, ge=0)
    advance_tax_paid_paise: int = Field(default=0, ge=0)
    self_assessment_tax_paid_paise: int = Field(default=0, ge=0)


class ProposeRuleRequest(BaseModel):
    rule_id: str = Field(min_length=1, max_length=128)
    rule_type: str = Field(min_length=1, max_length=64)
    description: str = Field(min_length=1, max_length=1_000)
    financial_year: str = Field(min_length=1, max_length=16)
    assessment_year: str = Field(min_length=1, max_length=16)
    effective_date: str = Field(min_length=1, max_length=32)
    value: float | int
    unit: str = Field(min_length=1, max_length=32)
    source_url: str = Field(min_length=1, max_length=1_000)
    source_document: str = Field(min_length=1, max_length=256)
    source_publication_date: str = Field(min_length=1, max_length=32)
    raw_content: str = Field(min_length=1, max_length=200_000)
    applicability: str = Field(default="INDIVIDUAL_RESIDENT", max_length=64)
    authority_level: str = Field(default="GAZETTE", max_length=32)
    regime: Optional[str] = Field(default=None, max_length=32)
    affected_modules: list[str] = Field(default_factory=lambda: ["TaxEstimator"], max_length=20)


class ApproveRuleRequest(BaseModel):
    approved_by: str = Field(default="CA-Reviewer", min_length=1, max_length=128)


class RollbackRuleRequest(BaseModel):
    rule_id: str = Field(min_length=1, max_length=128)
    financial_year: str = Field(min_length=1, max_length=16)
    reason: str = Field(default="Superseded by errata", min_length=1, max_length=500)


class StatementParseRequest(BaseModel):
    csv_content: str = Field(min_length=1, max_length=2_000_000)
    account_id: str = Field(default="acc_primary", min_length=1, max_length=128)


class PdfStatementParseRequest(BaseModel):
    pdf_base64: str = Field(min_length=1, max_length=7_000_000)
    account_id: str = Field(default="acc_primary", min_length=1, max_length=128)


class VerifyTaxDocRequest(BaseModel):
    doc_type: str = Field(default="FORM_16", min_length=1, max_length=32)
    payload: dict[str, Any]


class CopilotAskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2_000)
    financial_year: str = Field(default="FY 2026-27", max_length=16)
    salary_gross_paise: Optional[int] = Field(default=None, ge=0)
    deduction_80c_other_paise: Optional[int] = Field(default=None, ge=0)
    deduction_80d_self_paise: Optional[int] = Field(default=None, ge=0)
    form_16_tds_paise: int = Field(default=0, ge=0)
    form_26as_tds_paise: int = Field(default=0, ge=0)
    extra_names: list[str] = Field(default_factory=list, max_length=20)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    local_llm_url: Optional[str] = Field(default=None, max_length=256)
    local_llm_model: Optional[str] = Field(default=None, max_length=128)

    @field_validator("extra_names")
    @classmethod
    def _validate_extra_names(cls, items: list[str]) -> list[str]:
        for name in items:
            if len(name) > 120:
                raise ValueError("Each extra_names entry must be at most 120 characters.")
        return items

    @field_validator("history")
    @classmethod
    def _validate_history(cls, turns: list[dict[str, str]]) -> list[dict[str, str]]:
        for turn in turns:
            if len(turn.get("role", "")) > 32:
                raise ValueError("History turn role must be at most 32 characters.")
            if len(turn.get("content", "")) > 4_000:
                raise ValueError("Each history turn content must be at most 4000 characters.")
        return turns
