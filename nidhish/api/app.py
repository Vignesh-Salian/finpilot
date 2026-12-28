from __future__ import annotations

import base64
from datetime import date, datetime, timezone
import json
import os
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from nidhish.api.schemas import (
    ApproveRuleRequest,
    CompareRegimesRequest,
    CopilotAskRequest,
    PdfStatementParseRequest,
    ProposeRuleRequest,
    RollbackRuleRequest,
    SimulateImpactRequest,
    StatementParseRequest,
    TaxSummaryRequest,
    TdsReconcileRequest,
    VerifyTaxDocRequest,
)
from nidhish.copilot import PersonalCACopilot, ProactiveAlertEngine, SavingsOptimizer, is_loopback_url, probe_local_llm
from nidhish.ingestion import StatementParser, TaxDocumentVerifier
from nidhish.integrations import VigneshCFOClient
from nidhish.rule_updater import ProposedRuleChange, RuleType, SourceAuthorityLevel, VersionedRuleStore
from nidhish.security import ProhibitedCredentialError
from nidhish.tax_engine.calculator import compare_regimes
from nidhish.tax_engine.capital_gains import quick_capital_gains_estimate
from nidhish.tax_engine.deposits_loans import compute_deposit_tax_from_telemetry, compute_loan_relief_from_telemetry
from nidhish.tax_engine.real_estate import compute_property_sale_tax
from nidhish.tax_engine.rules import SECTION_CROSSWALK, list_supported_financial_years, rupees
from nidhish.tax_engine.statutory_engine import FiveHeadIncomeInput, compute_full_statutory_tax
from nidhish.tax_engine.tds_reconciler import TdsReconciler

WEB_INDEX_PATH = Path(__file__).resolve().parent.parent / "web" / "index.html"


def create_app(
    db_path: Optional[str] = None,
    cfo_client: Optional[VigneshCFOClient] = None,
) -> FastAPI:
    app = FastAPI(
        title="FinPilot — Personal CA, Tax Intelligence & AI Copilot API",
        version="1.0.0",
        description="Nidhish domain service bridging Vignesh's Personal CFO engine with statutory tax intelligence.",
    )

    origins_env = os.getenv("FINPILOT_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    allow_origins = [o.strip() for o in origins_env.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    store = VersionedRuleStore(db_path or os.getenv("FINPILOT_RULES_DB_PATH", ":memory:"))
    cfo = cfo_client or VigneshCFOClient()
    copilot = PersonalCACopilot(cfo_client=cfo)
    alert_engine = ProactiveAlertEngine()
    savings_optimizer = SavingsOptimizer()
    stmt_parser = StatementParser()
    doc_verifier = TaxDocumentVerifier()

    def _compute_tax_bundle(
        financial_year: str = "FY 2026-27",
        salary_gross_paise: int = rupees(18_00_000),
        ded_80c: int = rupees(1_50_000),
        ded_80d: int = rupees(25_000),
        extra: Optional[FiveHeadIncomeInput] = None,
    ):
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        inp = extra or FiveHeadIncomeInput(
            salary_gross_paise=salary_gross_paise,
            deduction_80c_other_paise=ded_80c,
            deduction_80d_self_paise=ded_80d,
            form_16_tds_paise=rupees(1_10_000),
            form_26as_tds_paise=rupees(1_10_000),
        )
        rep = compute_full_statutory_tax(
            inp,
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
            portfolio_overview=bundle.portfolio_overview,
        )
        return bundle, rep

    # --- UI & Health ---
    @app.get("/")
    def serve_ui():
        if WEB_INDEX_PATH.exists():
            return FileResponse(str(WEB_INDEX_PATH), media_type="text/html")
        return {"service": "finpilot-personal-ca", "status": "OK", "ui": "not_built"}

    @app.get("/health")
    @app.get("/api/v1/ca/health")
    def health() -> dict[str, Any]:
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        return {
            "status": "OK",
            "service": "finpilot-personal-ca",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "cfo_bridge_status": bundle.source,
            "cfo_base_url": cfo.base_url,
            "llm_provider": copilot.llm_router.config.provider,
            "supported_financial_years": list_supported_financial_years(),
        }

    # --- Internal Contracts (Vignesh <-> Nidhish) ---
    @app.get("/api/v1/internal/ca/tax-summary")
    def internal_tax_summary(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: int = Query(default=rupees(18_00_000), ge=0),
        sync_to_cfo: bool = Query(default=False),
    ) -> dict[str, Any]:
        try:
            bundle, rep = _compute_tax_bundle(financial_year=financial_year, salary_gross_paise=salary_gross_paise)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        cfo_sync_result: Optional[dict[str, Any]] = None
        if sync_to_cfo:
            try:
                cfo_sync_result = cfo.sync_tax_provision(rep.accrued_tax_provision_paise)
            except Exception as exc:
                cfo_sync_result = {"synced": False, "error": str(exc)}
        return {
            "data_source": bundle.source,
            "cfo_sync": cfo_sync_result,
            **rep.to_dict(),
        }

    @app.post("/api/v1/internal/ca/tax-summary")
    def compute_tax_summary(req: TaxSummaryRequest) -> dict[str, Any]:
        inp = FiveHeadIncomeInput(
            salary_gross_paise=req.salary_gross_paise,
            business_professional_gross_paise=req.business_professional_gross_paise,
            use_presumptive_44ada=req.use_presumptive_44ada,
            savings_interest_paise=req.savings_interest_paise,
            dividend_income_paise=req.dividend_income_paise,
            other_income_paise=req.other_income_paise,
            deduction_80c_other_paise=req.deduction_80c_other_paise,
            deduction_80d_self_paise=req.deduction_80d_self_paise,
            deduction_80d_parents_paise=req.deduction_80d_parents_paise,
            deduction_80ccd1b_nps_paise=req.deduction_80ccd1b_nps_paise,
            deduction_80g_paise=req.deduction_80g_paise,
            hra_exemption_paise=req.hra_exemption_paise,
            is_salaried=req.is_salaried,
            is_senior_citizen=req.is_senior_citizen,
            parents_senior_citizen=req.parents_senior_citizen,
            form_16_tds_paise=req.form_16_tds_paise,
            form_26as_tds_paise=req.form_26as_tds_paise,
            ais_reported_tds_paise=req.ais_reported_tds_paise,
            advance_tax_paid_paise=req.advance_tax_paid_paise,
            self_assessment_tax_paid_paise=req.self_assessment_tax_paid_paise,
        )
        try:
            bundle, rep = _compute_tax_bundle(financial_year=req.financial_year, extra=inp)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        sync_res = None
        if req.sync_to_cfo:
            try:
                sync_res = cfo.sync_tax_provision(rep.accrued_tax_provision_paise)
            except Exception as exc:
                sync_res = {"synced": False, "error": str(exc)}
        return {"data_source": bundle.source, "cfo_sync": sync_res, **rep.to_dict()}

    @app.post("/api/v1/internal/ca/simulate-impact")
    def simulate_impact(req: SimulateImpactRequest) -> dict[str, Any]:
        if req.scenario_type == "REAL_ESTATE_SALE":
            p_dt = req.purchase_date or "2022-01-15"
            s_dt = req.sale_date or "2026-09-10"
            days = max(0, (date.fromisoformat(s_dt) - date.fromisoformat(p_dt)).days)
            res = compute_property_sale_tax(
                sale={
                    "propertyId": "api_sim",
                    "propertyName": "Simulated Property",
                    "propertyType": req.property_type or "LAND_PLOT",
                    "purchaseDate": p_dt,
                    "saleDate": s_dt,
                    "holdingDays": days,
                    "totalCostBasisPaise": req.cost_basis_paise,
                    "grossSaleProceedsPaise": req.sale_proceeds_paise,
                    "saleExpensesPaise": req.sale_expenses_paise,
                    "improvements": [],
                },
                sec_54_reinvestment_paise=req.sec_54_reinvestment_paise,
                sec_54ec_bond_paise=req.sec_54ec_bond_paise,
                financial_year=req.financial_year,
            )
            return {"scenario_type": "REAL_ESTATE_SALE", **res.to_dict()}
        cg = quick_capital_gains_estimate(
            stcg_111a_paise=req.stcg_111a_paise,
            ltcg_112a_paise=req.ltcg_112a_paise,
            financial_year=req.financial_year,
        )
        return {"scenario_type": "EQUITY_TRADE", **cg.to_dict()}

    @app.get("/api/v1/internal/ca/tax-deductions/loans-deposits")
    def internal_loans_deposits_deductions(
        financial_year: str = Query(default="FY 2026-27"),
        is_senior_citizen: bool = Query(default=False),
    ) -> dict[str, Any]:
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        dep = compute_deposit_tax_from_telemetry(
            bundle.deposits_telemetry,
            is_senior_citizen=is_senior_citizen,
            financial_year=financial_year,
        )
        loan = compute_loan_relief_from_telemetry(bundle.loans_telemetry, financial_year=financial_year)
        return {"data_source": bundle.source, "deposits": dep.to_dict(), "loans": loan.to_dict()}

    @app.get("/api/v1/internal/ca/tax-rules/status")
    def internal_tax_rules_status(financial_year: Optional[str] = Query(default=None)) -> dict[str, Any]:
        rules = store.list_rules(financial_year=financial_year, active_only=True)
        return {
            "supported_financial_years": list_supported_financial_years(),
            "active_rules_count": len(rules),
            "active_rules": [r.to_dict() for r in rules],
            "section_crosswalk": SECTION_CROSSWALK,
        }

    # --- Public CA APIs ---
    @app.post("/api/v1/ca/compare-regimes")
    def api_compare_regimes(req: CompareRegimesRequest) -> dict[str, Any]:
        try:
            res = compare_regimes(
                gross_income_paise=req.gross_income_paise,
                old_regime_deductions_paise=req.old_regime_deductions_paise,
                is_salaried=req.is_salaried,
                financial_year=req.financial_year,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {
            "financial_year": res.financial_year,
            "source_citation": res.source_citation,
            "recommended_regime": res.recommended_regime,
            "tax_savings_paise": res.tax_savings_paise,
            "new_regime": res.new_regime.__dict__,
            "old_regime": res.old_regime.__dict__,
        }

    @app.post("/api/v1/ca/tds/reconcile")
    def api_tds_reconcile(req: TdsReconcileRequest) -> dict[str, Any]:
        return TdsReconciler().reconcile(**req.model_dump()).to_dict()

    @app.get("/api/v1/ca/advance-tax-schedule")
    def api_advance_tax(financial_year: str = Query(default="FY 2026-27")) -> dict[str, Any]:
        try:
            bundle, rep = _compute_tax_bundle(financial_year=financial_year)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {
            "data_source": bundle.source,
            "financial_year": rep.financial_year,
            "advance_tax_applicable": rep.advance_tax_applicable,
            "net_tax_payable_paise": rep.net_tax_payable_paise,
            "interest_234b_estimate_paise": rep.interest_234b_estimate_paise,
            "schedule": [i.to_dict() for i in rep.advance_tax_schedule],
        }

    @app.get("/api/v1/ca/proactive-alerts")
    def api_proactive_alerts(financial_year: str = Query(default="FY 2026-27")) -> dict[str, Any]:
        try:
            bundle, rep = _compute_tax_bundle(financial_year=financial_year)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        alerts = alert_engine.evaluate(bundle, rep)
        return {"data_source": bundle.source, "alerts": [a.to_dict() for a in alerts]}

    @app.get("/api/v1/ca/savings-plan")
    def api_savings_plan(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: int = Query(default=rupees(18_00_000), ge=0),
        deduction_80c_other_paise: int = Query(default=rupees(1_50_000), ge=0),
        deduction_80d_self_paise: int = Query(default=rupees(25_000), ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        plan = savings_optimizer.build_plan(bundle, rep)
        return {"data_source": bundle.source, **plan.to_dict()}

    @app.get("/api/v1/ca/copilot/dossier")
    def api_copilot_dossier(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: int = Query(default=rupees(18_00_000), ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep = _compute_tax_bundle(financial_year=financial_year, salary_gross_paise=salary_gross_paise)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        plan = savings_optimizer.build_plan(bundle, rep)
        return {
            "data_source": bundle.source,
            "dossier": plan.scrubbed_prompt_dossier,
            "total_potential_annual_savings_paise": plan.total_potential_annual_savings_paise,
            "pii_redactions": plan.pii_redactions,
        }

    @app.get("/api/v1/ca/copilot/local-llm/status")
    def api_local_llm_status(base_url: str = Query(default="http://localhost:11434/v1")) -> dict[str, Any]:
        if not is_loopback_url(base_url):
            raise HTTPException(
                status_code=400,
                detail="Only loopback URLs (localhost / 127.0.0.1) are permitted for local AI detection.",
            )
        return probe_local_llm(base_url=base_url)

    @app.get("/api/v1/ca/itr-prefill")
    def api_itr_prefill(financial_year: str = Query(default="FY 2026-27")) -> dict[str, Any]:
        try:
            _, rep = _compute_tax_bundle(financial_year=financial_year)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return rep.to_itr_prefill_json()

    # --- Official Tax Rules Governance APIs ---
    @app.get("/api/v1/ca/rules/proposals")
    def api_list_proposals() -> dict[str, Any]:
        return {"proposals": store.list_proposals()}

    @app.post("/api/v1/ca/rules/propose")
    def api_propose_rule(req: ProposeRuleRequest) -> dict[str, Any]:
        try:
            prop = ProposedRuleChange(
                rule_id=req.rule_id,
                rule_type=RuleType(req.rule_type),
                description=req.description,
                financial_year=req.financial_year,
                assessment_year=req.assessment_year,
                effective_date=req.effective_date,
                value=req.value,
                unit=req.unit,
                source_url=req.source_url,
                source_document=req.source_document,
                source_publication_date=req.source_publication_date,
                raw_content=req.raw_content,
                applicability=req.applicability,
                authority_level=SourceAuthorityLevel(req.authority_level),
                regime=req.regime,
                affected_modules=tuple(req.affected_modules),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        pid, report = store.propose(prop)
        return {"proposal_id": pid, "validation": report.to_dict()}

    @app.post("/api/v1/ca/rules/{proposal_id}/approve")
    def api_approve_rule(proposal_id: str, req: ApproveRuleRequest) -> dict[str, Any]:
        try:
            committed = store.approve(proposal_id, approved_by=req.approved_by)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"rule": committed.to_dict()}

    @app.post("/api/v1/ca/rules/rollback")
    def api_rollback_rule(req: RollbackRuleRequest) -> dict[str, Any]:
        try:
            restored = store.rollback(req.rule_id, req.financial_year, reason=req.reason)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"rule": restored.to_dict()}

    @app.get("/api/v1/ca/rules/audit-log")
    def api_audit_log(limit: int = Query(default=50, ge=1, le=200)) -> dict[str, Any]:
        return {"audit_log": [r.to_dict() for r in store.get_audit_log(limit=limit)]}

    # --- Ingestion & Zero-Silent-Error Verification APIs ---
    @app.post("/api/v1/ca/ingestion/parse-statement")
    def api_parse_statement(req: StatementParseRequest) -> dict[str, Any]:
        if not req.csv_content.strip():
            raise HTTPException(status_code=400, detail="CSV statement content cannot be empty.")
        res = stmt_parser.parse_csv_bytes(req.csv_content.encode("utf-8"), account_id=req.account_id)
        return res.to_dict()

    @app.post("/api/v1/ca/ingestion/parse-pdf")
    def api_parse_pdf_statement(req: PdfStatementParseRequest) -> dict[str, Any]:
        try:
            pdf_bytes = base64.b64decode(req.pdf_base64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 PDF payload: {exc}") from exc
        if not pdf_bytes.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="Payload is not a valid PDF document.")
        return stmt_parser.parse_pdf_bytes(pdf_bytes, account_id=req.account_id).to_dict()

    @app.post("/api/v1/ca/ingestion/verify-tax-doc")
    def api_verify_tax_doc(req: VerifyTaxDocRequest) -> dict[str, Any]:
        doc = dict(req.payload)
        doc["doc_type"] = req.doc_type
        return doc_verifier.verify_form_16(doc).to_dict()

    # --- Zero-PII AI Copilot APIs ---
    @app.post("/api/v1/ca/copilot/ask")
    def api_copilot_ask(req: CopilotAskRequest) -> dict[str, Any]:
        try:
            res = copilot.ask(
                question=req.question,
                income_input=FiveHeadIncomeInput(
                    salary_gross_paise=req.salary_gross_paise,
                    deduction_80c_other_paise=req.deduction_80c_other_paise,
                    deduction_80d_self_paise=req.deduction_80d_self_paise,
                ),
                financial_year=req.financial_year,
                extra_names=tuple(req.extra_names),
                history=req.history,
                local_llm_url=req.local_llm_url,
                local_llm_model=req.local_llm_model,
            )
            return res.to_dict()
        except (ProhibitedCredentialError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/v1/ca/copilot/stream")
    def api_copilot_stream(req: CopilotAskRequest):
        try:
            res = copilot.ask(
                question=req.question,
                income_input=FiveHeadIncomeInput(
                    salary_gross_paise=req.salary_gross_paise,
                    deduction_80c_other_paise=req.deduction_80c_other_paise,
                    deduction_80d_self_paise=req.deduction_80d_self_paise,
                ),
                financial_year=req.financial_year,
                extra_names=tuple(req.extra_names),
                history=req.history,
                local_llm_url=req.local_llm_url,
                local_llm_model=req.local_llm_model,
            )
        except (ProhibitedCredentialError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        def _event_gen():
            yield f"data: {json.dumps({'event': 'status', 'text': 'Scrubbing PII & fetching CFO telemetry...'})}\n\n"
            yield f"data: {json.dumps({'event': 'status', 'text': 'Running deterministic statutory tax engine...'})}\n\n"
            yield f"data: {json.dumps({'event': 'result', 'payload': res.to_dict()})}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(_event_gen(), media_type="text/event-stream")

    return app
