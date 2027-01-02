from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictRequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BaseResponseModel(BaseModel):
    model_config = ConfigDict(extra="allow")


class CompareRegimesRequest(StrictRequestModel):
    gross_income_paise: int = Field(ge=0)
    old_regime_deductions_paise: int = Field(default=0, ge=0)
    is_salaried: bool = True
    financial_year: str = "FY 2026-27"


class TaxSummaryRequest(StrictRequestModel):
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


class SimulateImpactRequest(StrictRequestModel):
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


class TdsReconcileRequest(StrictRequestModel):
    form_16_tds_paise: int = Field(default=0, ge=0)
    form_16a_tds_paise: int = Field(default=0, ge=0)
    form_26as_tds_paise: int = Field(default=0, ge=0)
    ais_reported_tds_paise: int = Field(default=0, ge=0)
    sec_194ia_tds_paise: int = Field(default=0, ge=0)
    advance_tax_paid_paise: int = Field(default=0, ge=0)
    self_assessment_tax_paid_paise: int = Field(default=0, ge=0)


class ProposeRuleRequest(StrictRequestModel):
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


class ApproveRuleRequest(StrictRequestModel):
    # `approved_by` is intentionally NOT accepted from clients; it is derived from the verified caller.
    note: Optional[str] = Field(default=None, max_length=500)


class RollbackRuleRequest(StrictRequestModel):
    rule_id: str = Field(min_length=1, max_length=128)
    financial_year: str = Field(min_length=1, max_length=16)
    reason: str = Field(default="Superseded by errata", min_length=1, max_length=500)


class StatementParseRequest(StrictRequestModel):
    csv_content: str = Field(min_length=1, max_length=2_000_000)
    account_id: str = Field(default="acc_primary", min_length=1, max_length=128)


class PdfStatementParseRequest(StrictRequestModel):
    pdf_base64: str = Field(min_length=1, max_length=7_000_000)
    account_id: str = Field(default="acc_primary", min_length=1, max_length=128)


class VerifyTaxDocRequest(StrictRequestModel):
    doc_type: str = Field(default="FORM_16", min_length=1, max_length=32)
    payload: dict[str, Any]


class ImageExtractRequest(StrictRequestModel):
    doc_type: str = Field(default="AUTO", pattern="^(AUTO|TRANSACTION|DEPOSIT|LOAN|FORM_16)$")
    image_base64: str = Field(min_length=1, max_length=7_000_000)


class CopilotAskRequest(StrictRequestModel):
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


# --- Response Models ---


class HealthResponse(BaseResponseModel):
    status: str
    service: str
    timestamp: str
    cfo_bridge_status: str
    cfo_base_url: Optional[str] = None
    llm_provider: str
    llm_active: bool
    llm_model: str
    supported_financial_years: list[str]


class TaxSummaryResponse(BaseResponseModel):
    data_source: str
    input_mode: str
    cfo_sync: Optional[dict[str, Any]] = None
    financial_year: str
    recommended_regime: str
    tax_savings_paise: int
    net_tax_payable_paise: int
    accrued_tax_provision_paise: int


class SimulateImpactResponse(BaseResponseModel):
    scenario_type: str


class LoansDepositsDeductionsResponse(BaseResponseModel):
    data_source: str
    deposits: dict[str, Any]
    loans: dict[str, Any]


class TaxRulesStatusResponse(BaseResponseModel):
    supported_financial_years: list[str]
    active_rules_count: int
    active_rules: list[dict[str, Any]]
    section_crosswalk: dict[str, Any]


class CompareRegimesResponse(BaseResponseModel):
    financial_year: str
    source_citation: str
    recommended_regime: str
    tax_savings_paise: int
    new_regime: dict[str, Any]
    old_regime: dict[str, Any]


class TdsReconcileResponse(BaseResponseModel):
    verified_tds_credit_paise: int


class AdvanceTaxScheduleResponse(BaseResponseModel):
    data_source: str
    input_mode: str
    financial_year: str
    advance_tax_applicable: bool
    net_tax_payable_paise: int
    schedule: list[dict[str, Any]]


class ProactiveAlertsResponse(BaseResponseModel):
    data_source: str
    input_mode: str
    alerts: list[dict[str, Any]]


class SavingsPlanResponse(BaseResponseModel):
    data_source: str
    input_mode: str
    total_potential_annual_savings_paise: int
    recommendations: list[dict[str, Any]]


class CopilotDossierResponse(BaseResponseModel):
    data_source: str
    input_mode: str
    dossier: str
    total_potential_annual_savings_paise: int
    pii_redactions: int


class LocalLlmStatusResponse(BaseResponseModel):
    reachable: bool
    base_url: str
    models: list[str]
    error: Optional[str] = None


class ItrPrefillResponse(BaseResponseModel):
    financial_year: str


class ProposalsListResponse(BaseResponseModel):
    proposals: list[dict[str, Any]]


class ProposeRuleResponse(BaseResponseModel):
    proposal_id: str
    validation: dict[str, Any]


class RuleCommitResponse(BaseResponseModel):
    rule: dict[str, Any]


class AuditLogResponse(BaseResponseModel):
    audit_log: list[dict[str, Any]]


class StatementParseResponse(BaseResponseModel):
    transactions: list[dict[str, Any]]


class VerifyTaxDocResponse(BaseResponseModel):
    overall_status: str


class ImageExtractResponse(BaseResponseModel):
    detected_doc_type: str
    confidence: str
    provider_used: str
    fields: dict[str, Any]
    fields_to_verify: list[str]
    warnings: list[str]
    summary: str


class CopilotAskResponse(BaseResponseModel):
    question_category: str
    answer: str
    provider_used: str
    data_source: str
    pii_redactions: int
    cfo_7part_card: Optional[dict[str, str]] = None
    widgets: list[dict[str, Any]]
    citations: list[str]
    scrubbed_prompt_sent: str
    disclaimer: str
