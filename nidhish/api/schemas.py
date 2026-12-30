from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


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
    rule_id: str
    rule_type: str
    description: str
    financial_year: str
    assessment_year: str
    effective_date: str
    value: float | int
    unit: str
    source_url: str
    source_document: str
    source_publication_date: str
    raw_content: str
    applicability: str = "INDIVIDUAL_RESIDENT"
    authority_level: str = "GAZETTE"
    regime: Optional[str] = None
    affected_modules: list[str] = Field(default_factory=lambda: ["TaxEstimator"])


class ApproveRuleRequest(BaseModel):
    approved_by: str = "CA-Reviewer"


class RollbackRuleRequest(BaseModel):
    rule_id: str
    financial_year: str
    reason: str = "Superseded by errata"


class StatementParseRequest(BaseModel):
    csv_content: str = Field(min_length=1)
    account_id: str = "acc_primary"


class PdfStatementParseRequest(BaseModel):
    pdf_base64: str = Field(min_length=1)
    account_id: str = "acc_primary"


class VerifyTaxDocRequest(BaseModel):
    doc_type: str = "FORM_16"
    payload: dict[str, Any]


class CopilotAskRequest(BaseModel):
    question: str = Field(min_length=1)
    financial_year: str = "FY 2026-27"
    salary_gross_paise: Optional[int] = Field(default=None, ge=0)
    deduction_80c_other_paise: Optional[int] = Field(default=None, ge=0)
    deduction_80d_self_paise: Optional[int] = Field(default=None, ge=0)
    form_16_tds_paise: int = Field(default=0, ge=0)
    form_26as_tds_paise: int = Field(default=0, ge=0)
    extra_names: list[str] = Field(default_factory=list)
    history: list[dict[str, str]] = Field(default_factory=list)
    local_llm_url: Optional[str] = None
    local_llm_model: Optional[str] = None
