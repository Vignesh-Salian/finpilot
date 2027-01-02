from __future__ import annotations

import base64
from collections import deque
from datetime import date, datetime, timezone
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import secrets
import threading
import time
from typing import Any, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from nidhish.api.schemas import (
    AdvanceTaxScheduleResponse,
    ApproveRuleRequest,
    AuditLogResponse,
    CompareRegimesRequest,
    CompareRegimesResponse,
    CopilotAskRequest,
    CopilotAskResponse,
    CopilotDossierResponse,
    HealthResponse,
    ImageExtractRequest,
    ImageExtractResponse,
    ItrPrefillResponse,
    LoansDepositsDeductionsResponse,
    LocalLlmStatusResponse,
    PdfStatementParseRequest,
    ProactiveAlertsResponse,
    ProposalsListResponse,
    ProposeRuleRequest,
    ProposeRuleResponse,
    RollbackRuleRequest,
    RuleCommitResponse,
    SavingsPlanResponse,
    SimulateImpactRequest,
    SimulateImpactResponse,
    StatementParseRequest,
    StatementParseResponse,
    TaxRulesStatusResponse,
    TaxSummaryRequest,
    TaxSummaryResponse,
    TdsReconcileRequest,
    TdsReconcileResponse,
    VerifyTaxDocRequest,
    VerifyTaxDocResponse,
)
from nidhish.copilot import (
    PersonalCACopilot,
    ProactiveAlertEngine,
    SavingsOptimizer,
    is_local_llm_override_allowed,
    is_loopback_url,
    is_production_env,
    probe_local_llm,
)
from nidhish.ingestion import (
    MAX_DECODED_IMAGE_BYTES,
    ImageDocumentExtractor,
    StatementParser,
    TaxDocumentVerifier,
    VisionUnavailableError,
    detect_image_mime,
)
from nidhish.ingestion.statement_parser import PdfParserUnavailableError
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

logger = logging.getLogger(__name__)

WEB_INDEX_PATH = Path(__file__).resolve().parent.parent / "web" / "index.html"
MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024  # 8 MB ceiling (supports up to ~5 MB base64-encoded PDFs)
MAX_DECODED_PDF_BYTES = 5 * 1024 * 1024   # 5 MB decoded PDF cap

_ACTOR_SANITIZE_RE = re.compile(r"[^A-Za-z0-9._:@ -]")

_CA_CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com data:; "
    "img-src 'self' https: data:; "
    "connect-src 'self' http://127.0.0.1:3000 http://localhost:3000; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)


def _docs_enabled_from_env() -> bool:
    raw = os.getenv("FINPILOT_ENABLE_DOCS")
    if raw is None or not raw.strip():
        return not is_production_env()
    return raw.strip().lower() not in ("0", "false", "no", "off")


def _constant_time_sha256_match(provided: str, expected: str) -> bool:
    a = hashlib.sha256(provided.encode("utf-8")).digest()
    b = hashlib.sha256(expected.encode("utf-8")).digest()
    return secrets.compare_digest(a, b)


def _extract_internal_token(request: Request) -> Optional[str]:
    header_token = request.headers.get("x-finpilot-internal-token")
    if header_token and header_token.strip():
        return header_token.strip()
    auth = request.headers.get("authorization")
    if auth:
        match = re.match(r"^Bearer\s+(.+)$", auth.strip(), re.IGNORECASE)
        if match and match.group(1).strip():
            return match.group(1).strip()
    return None


def _derive_verified_caller(request: Request, token: str) -> str:
    raw_actor = (request.headers.get("x-finpilot-actor") or "").strip()
    if raw_actor:
        cleaned = _ACTOR_SANITIZE_RE.sub("", raw_actor)[:64].strip()
        if cleaned:
            return cleaned
    return f"verified-caller:{hashlib.sha256(token.encode('utf-8')).hexdigest()[:12]}"


def create_app(
    db_path: Optional[str] = None,
    cfo_client: Optional[VigneshCFOClient] = None,
    enable_docs: Optional[bool] = None,
    internal_auth_token: Optional[str] = None,
    require_internal_auth: Optional[bool] = None,
) -> FastAPI:
    docs_on = _docs_enabled_from_env() if enable_docs is None else bool(enable_docs)
    app = FastAPI(
        title="FinPilot — Personal CA, Tax Intelligence & AI Copilot API",
        version="1.0.0",
        description="Nidhish domain service bridging Vignesh's Personal CFO engine with statutory tax intelligence.",
        docs_url="/docs" if docs_on else None,
        redoc_url="/redoc" if docs_on else None,
        openapi_url="/openapi.json" if docs_on else None,
    )

    origins_env = os.getenv("FINPILOT_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    allow_origins = [o.strip() for o in origins_env.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "Accept",
            "Authorization",
            "X-FinPilot-Internal-Token",
            "X-FinPilot-Actor",
        ],
    )

    @app.middleware("http")
    async def security_and_body_limit_middleware(request: Request, call_next):
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > MAX_REQUEST_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request payload exceeds the 8 MB maximum size limit."},
                    )
            except ValueError:
                return JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})

        if request.method in ("POST", "PUT", "PATCH"):
            chunks: list[bytes] = []
            total_bytes = 0
            async for chunk in request.stream():
                if not chunk:
                    continue
                total_bytes += len(chunk)
                if total_bytes > MAX_REQUEST_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request payload exceeds the 8 MB maximum size limit."},
                    )
                chunks.append(chunk)
            request._body = b"".join(chunks)

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
        )
        if not request.url.path.startswith(("/docs", "/redoc")):
            response.headers.setdefault("Content-Security-Policy", _CA_CSP_HEADER)
        return response

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception):
        logger.warning("Unhandled exception in CA service (%s)", type(exc).__name__)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    def _require_internal_auth(request: Request) -> str:
        configured = (
            internal_auth_token
            if internal_auth_token is not None
            else (os.getenv("FINPILOT_INTERNAL_CA_TOKEN", "").strip() or os.getenv("FINPILOT_INTERNAL_CFO_TOKEN", "").strip())
        ).strip()
        enforce = is_production_env() or bool(configured) or bool(require_internal_auth)
        if not enforce:
            return "local-dev-reviewer"
        if not configured:
            raise HTTPException(
                status_code=403,
                detail="Internal authentication is required but not configured.",
            )
        provided = _extract_internal_token(request)
        if not provided:
            raise HTTPException(
                status_code=401,
                detail="Missing internal authentication token.",
            )
        if not _constant_time_sha256_match(provided, configured):
            raise HTTPException(
                status_code=403,
                detail="Invalid internal authentication token.",
            )
        return _derive_verified_caller(request, provided)

    store = VersionedRuleStore(db_path or os.getenv("FINPILOT_RULES_DB_PATH", ":memory:"))
    cfo = cfo_client or VigneshCFOClient()
    copilot = PersonalCACopilot(cfo_client=cfo)
    alert_engine = ProactiveAlertEngine()
    savings_optimizer = SavingsOptimizer()
    stmt_parser = StatementParser()
    doc_verifier = TaxDocumentVerifier()
    image_extractor = ImageDocumentExtractor()
    image_extract_rate_limit = 10
    image_extract_rate_window_seconds = 60.0
    image_extract_rate_lock = threading.Lock()
    image_extract_timestamps: deque[float] = deque()

    def _enforce_image_extract_rate_limit() -> None:
        now = time.monotonic()
        cutoff = now - image_extract_rate_window_seconds
        with image_extract_rate_lock:
            while image_extract_timestamps and image_extract_timestamps[0] <= cutoff:
                image_extract_timestamps.popleft()
            if len(image_extract_timestamps) >= image_extract_rate_limit:
                raise HTTPException(
                    status_code=429,
                    detail="Too many image scan requests. Please wait a minute and try again.",
                )
            image_extract_timestamps.append(now)

    def _compute_tax_bundle(
        financial_year: str = "FY 2026-27",
        salary_gross_paise: Optional[int] = None,
        ded_80c: Optional[int] = None,
        ded_80d: Optional[int] = None,
        extra: Optional[FiveHeadIncomeInput] = None,
        use_sample: bool = False,
        tds_paise: Optional[int] = None,
        ded_nps: Optional[int] = None,
        advance_tax_paid: Optional[int] = None,
    ):
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        # Never silently inject fake ₹18L salary / ₹1.1L TDS when Live CFO is connected.
        # Sample defaults are used ONLY when explicitly requested (`use_sample=True`)
        # or in offline `demo_fallback` mode when no explicit values were provided.
        if extra is not None:
            inp = extra
            input_mode = "explicit_input"
        elif use_sample or (
            bundle.source == "demo_fallback"
            and salary_gross_paise is None
            and ded_80c is None
            and ded_80d is None
            and tds_paise is None
        ):
            sample_tds = rupees(1_10_000) if tds_paise is None else tds_paise
            inp = FiveHeadIncomeInput(
                salary_gross_paise=rupees(18_00_000) if salary_gross_paise is None else salary_gross_paise,
                deduction_80c_other_paise=rupees(1_50_000) if ded_80c is None else ded_80c,
                deduction_80d_self_paise=rupees(25_000) if ded_80d is None else ded_80d,
                deduction_80ccd1b_nps_paise=ded_nps or 0,
                form_16_tds_paise=sample_tds,
                form_26as_tds_paise=sample_tds,
                advance_tax_paid_paise=advance_tax_paid or 0,
            )
            input_mode = "demo_sample"
        else:
            inp = FiveHeadIncomeInput(
                salary_gross_paise=salary_gross_paise or 0,
                deduction_80c_other_paise=ded_80c or 0,
                deduction_80d_self_paise=ded_80d or 0,
                deduction_80ccd1b_nps_paise=ded_nps or 0,
                form_16_tds_paise=tds_paise or 0,
                form_26as_tds_paise=tds_paise or 0,
                advance_tax_paid_paise=advance_tax_paid or 0,
            )
            input_mode = "live_cfo_inputs"

        rep = compute_full_statutory_tax(
            inp,
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
            portfolio_overview=bundle.portfolio_overview,
        )
        return bundle, rep, input_mode

    def _run_get_tax_summary(
        financial_year: str,
        salary_gross_paise: Optional[int],
        form_16_tds_paise: Optional[int],
        advance_tax_paid_paise: Optional[int],
        sync_to_cfo: bool,
        use_sample: bool,
    ) -> dict[str, Any]:
        try:
            bundle, rep, input_mode = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                use_sample=use_sample,
                tds_paise=form_16_tds_paise,
                advance_tax_paid=advance_tax_paid_paise,
            )
        except ValueError as exc:
            logger.warning("Tax summary validation error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        cfo_sync_result: Optional[dict[str, Any]] = None
        if sync_to_cfo:
            try:
                cfo_sync_result = cfo.sync_tax_provision(rep.accrued_tax_provision_paise)
            except Exception:
                cfo_sync_result = {"synced": False, "error": "Personal CFO server unreachable or rejected sync."}
        return {
            "data_source": bundle.source,
            "input_mode": input_mode,
            "cfo_sync": cfo_sync_result,
            **rep.to_dict(),
        }

    def _run_post_tax_summary(req: TaxSummaryRequest) -> dict[str, Any]:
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
            is_super_senior_citizen=req.is_super_senior_citizen,
            parents_senior_citizen=req.parents_senior_citizen,
            form_16_tds_paise=req.form_16_tds_paise,
            form_26as_tds_paise=req.form_26as_tds_paise,
            ais_reported_tds_paise=req.ais_reported_tds_paise,
            advance_tax_paid_paise=req.advance_tax_paid_paise,
            self_assessment_tax_paid_paise=req.self_assessment_tax_paid_paise,
        )
        try:
            bundle, rep, input_mode = _compute_tax_bundle(financial_year=req.financial_year, extra=inp)
        except ValueError as exc:
            logger.warning("Tax summary computation error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        sync_res = None
        if req.sync_to_cfo:
            try:
                sync_res = cfo.sync_tax_provision(rep.accrued_tax_provision_paise)
            except Exception:
                sync_res = {"synced": False, "error": "Personal CFO server unreachable or rejected sync."}
        return {"data_source": bundle.source, "input_mode": input_mode, "cfo_sync": sync_res, **rep.to_dict()}

    def _run_simulate_impact(req: SimulateImpactRequest) -> dict[str, Any]:
        if req.scenario_type == "REAL_ESTATE_SALE":
            missing = [
                name
                for name, val in (
                    ("purchase_date", req.purchase_date),
                    ("sale_date", req.sale_date),
                    ("property_type", req.property_type),
                )
                if not val
            ]
            if missing:
                raise HTTPException(
                    status_code=400,
                    detail=f"Real estate simulation requires {', '.join(missing)} (never defaulted to invented values).",
                )
            p_dt = str(req.purchase_date)
            s_dt = str(req.sale_date)
            try:
                days = max(0, (date.fromisoformat(s_dt) - date.fromisoformat(p_dt)).days)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="purchase_date and sale_date must be ISO YYYY-MM-DD.") from exc
            try:
                res = compute_property_sale_tax(
                    sale={
                        "propertyId": "api_sim",
                        "propertyName": "Simulated Property",
                        "propertyType": str(req.property_type),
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
            except ValueError as exc:
                logger.warning("Real estate simulation error (%s)", type(exc).__name__)
                raise HTTPException(
                    status_code=400,
                    detail="Invalid financial year or tax calculation parameters.",
                ) from exc
            return {"scenario_type": "REAL_ESTATE_SALE", **res.to_dict()}
        try:
            cg = quick_capital_gains_estimate(
                stcg_111a_paise=req.stcg_111a_paise,
                ltcg_112a_paise=req.ltcg_112a_paise,
                financial_year=req.financial_year,
            )
        except ValueError as exc:
            logger.warning("Capital gains simulation error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        return {"scenario_type": "EQUITY_TRADE", **cg.to_dict()}

    def _run_tax_rules_status(financial_year: Optional[str]) -> dict[str, Any]:
        rules = store.list_rules(financial_year=financial_year, active_only=True)
        return {
            "supported_financial_years": list_supported_financial_years(),
            "active_rules_count": len(rules),
            "active_rules": [r.to_dict() for r in rules],
            "section_crosswalk": SECTION_CROSSWALK,
        }

    # --- UI & Health ---
    @app.get("/")
    def serve_ui():
        if WEB_INDEX_PATH.exists():
            return FileResponse(str(WEB_INDEX_PATH), media_type="text/html")
        return {"service": "finpilot-personal-ca", "status": "OK", "ui": "not_built"}

    @app.get("/health", response_model=HealthResponse)
    @app.get("/api/v1/ca/health", response_model=HealthResponse)
    def health() -> dict[str, Any]:
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        return {
            "status": "OK",
            "service": "finpilot-personal-ca",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "cfo_bridge_status": bundle.source,
            "cfo_base_url": None if is_production_env() else cfo.base_url,
            "llm_provider": copilot.llm_router.config.provider,
            "llm_active": copilot.llm_router.is_llm_active,
            "llm_model": copilot.llm_router.config.model,
            "supported_financial_years": list_supported_financial_years(),
        }

    # --- Internal Contracts (Vignesh <-> Nidhish, protected by SHA-256 constant-time token guard) ---
    @app.get(
        "/api/v1/internal/ca/tax-summary",
        response_model=TaxSummaryResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def internal_tax_summary(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
        advance_tax_paid_paise: Optional[int] = Query(default=None, ge=0),
        sync_to_cfo: bool = Query(default=False),
        use_sample: bool = Query(default=False),
    ) -> dict[str, Any]:
        return _run_get_tax_summary(
            financial_year,
            salary_gross_paise,
            form_16_tds_paise,
            advance_tax_paid_paise,
            sync_to_cfo,
            use_sample,
        )

    @app.post(
        "/api/v1/internal/ca/tax-summary",
        response_model=TaxSummaryResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def compute_tax_summary(req: TaxSummaryRequest) -> dict[str, Any]:
        return _run_post_tax_summary(req)

    @app.post(
        "/api/v1/internal/ca/simulate-impact",
        response_model=SimulateImpactResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def simulate_impact(req: SimulateImpactRequest) -> dict[str, Any]:
        return _run_simulate_impact(req)

    @app.get(
        "/api/v1/internal/ca/tax-deductions/loans-deposits",
        response_model=LoansDepositsDeductionsResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def internal_loans_deposits_deductions(
        financial_year: str = Query(default="FY 2026-27"),
        is_senior_citizen: bool = Query(default=False),
    ) -> dict[str, Any]:
        bundle = cfo.fetch_intelligence_bundle(allow_demo_fallback=True)
        try:
            dep = compute_deposit_tax_from_telemetry(
                bundle.deposits_telemetry,
                is_senior_citizen=is_senior_citizen,
                financial_year=financial_year,
            )
            loan = compute_loan_relief_from_telemetry(bundle.loans_telemetry, financial_year=financial_year)
        except ValueError as exc:
            logger.warning("Loans/deposits deduction error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        return {"data_source": bundle.source, "deposits": dep.to_dict(), "loans": loan.to_dict()}

    @app.get(
        "/api/v1/internal/ca/tax-rules/status",
        response_model=TaxRulesStatusResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def internal_tax_rules_status(financial_year: Optional[str] = Query(default=None)) -> dict[str, Any]:
        return _run_tax_rules_status(financial_year)

    # --- Public CA APIs (used by browser UI — never require internal S2S token for read-only computation) ---
    @app.get("/api/v1/ca/tax-summary", response_model=TaxSummaryResponse)
    def api_get_tax_summary(
        request: Request,
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
        advance_tax_paid_paise: Optional[int] = Query(default=None, ge=0),
        sync_to_cfo: bool = Query(default=False),
        use_sample: bool = Query(default=False),
    ) -> dict[str, Any]:
        if sync_to_cfo:
            _require_internal_auth(request)
        return _run_get_tax_summary(
            financial_year,
            salary_gross_paise,
            form_16_tds_paise,
            advance_tax_paid_paise,
            sync_to_cfo,
            use_sample,
        )

    @app.post("/api/v1/ca/tax-summary", response_model=TaxSummaryResponse)
    def api_post_tax_summary(req: TaxSummaryRequest, request: Request) -> dict[str, Any]:
        if req.sync_to_cfo:
            _require_internal_auth(request)
        return _run_post_tax_summary(req)

    @app.post("/api/v1/ca/simulate-impact", response_model=SimulateImpactResponse)
    def api_simulate_impact(req: SimulateImpactRequest) -> dict[str, Any]:
        return _run_simulate_impact(req)

    @app.get("/api/v1/ca/tax-rules/status", response_model=TaxRulesStatusResponse)
    def api_tax_rules_status(financial_year: Optional[str] = Query(default=None)) -> dict[str, Any]:
        return _run_tax_rules_status(financial_year)

    @app.post("/api/v1/ca/compare-regimes", response_model=CompareRegimesResponse)
    def api_compare_regimes(req: CompareRegimesRequest) -> dict[str, Any]:
        try:
            res = compare_regimes(
                gross_income_paise=req.gross_income_paise,
                old_regime_deductions_paise=req.old_regime_deductions_paise,
                is_salaried=req.is_salaried,
                financial_year=req.financial_year,
            )
        except ValueError as exc:
            logger.warning("Compare regimes error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        return {
            "financial_year": res.financial_year,
            "source_citation": res.source_citation,
            "recommended_regime": res.recommended_regime,
            "tax_savings_paise": res.tax_savings_paise,
            "new_regime": res.new_regime.__dict__,
            "old_regime": res.old_regime.__dict__,
        }

    @app.post("/api/v1/ca/tds/reconcile", response_model=TdsReconcileResponse)
    def api_tds_reconcile(req: TdsReconcileRequest) -> dict[str, Any]:
        return TdsReconciler().reconcile(**req.model_dump()).to_dict()

    @app.get("/api/v1/ca/advance-tax-schedule", response_model=AdvanceTaxScheduleResponse)
    def api_advance_tax(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80c_other_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80d_self_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80ccd1b_nps_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
        advance_tax_paid_paise: Optional[int] = Query(default=None, ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep, input_mode = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
                ded_nps=deduction_80ccd1b_nps_paise,
                tds_paise=form_16_tds_paise,
                advance_tax_paid=advance_tax_paid_paise,
            )
        except ValueError as exc:
            logger.warning("Advance tax schedule error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        return {
            "data_source": bundle.source,
            "input_mode": input_mode,
            "financial_year": rep.financial_year,
            "advance_tax_applicable": rep.advance_tax_applicable,
            "advance_tax_exemption_note": rep.advance_tax_exemption_note,
            "net_tax_payable_paise": rep.net_tax_payable_paise,
            "interest_234b_estimate_paise": rep.interest_234b_estimate_paise,
            "interest_234c_estimate_paise": rep.interest_234c_estimate_paise,
            "schedule": [i.to_dict() for i in rep.advance_tax_schedule],
        }

    @app.get("/api/v1/ca/proactive-alerts", response_model=ProactiveAlertsResponse)
    def api_proactive_alerts(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80c_other_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80d_self_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80ccd1b_nps_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
        advance_tax_paid_paise: Optional[int] = Query(default=None, ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep, input_mode = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
                ded_nps=deduction_80ccd1b_nps_paise,
                tds_paise=form_16_tds_paise,
                advance_tax_paid=advance_tax_paid_paise,
            )
        except ValueError as exc:
            logger.warning("Proactive alerts error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        alerts = alert_engine.evaluate(bundle, rep)
        return {"data_source": bundle.source, "input_mode": input_mode, "alerts": [a.to_dict() for a in alerts]}

    @app.get("/api/v1/ca/savings-plan", response_model=SavingsPlanResponse)
    def api_savings_plan(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80c_other_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80d_self_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80ccd1b_nps_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
        advance_tax_paid_paise: Optional[int] = Query(default=None, ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep, input_mode = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
                ded_nps=deduction_80ccd1b_nps_paise,
                tds_paise=form_16_tds_paise,
                advance_tax_paid=advance_tax_paid_paise,
            )
        except ValueError as exc:
            logger.warning("Savings plan error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        plan = savings_optimizer.build_plan(bundle, rep)
        return {"data_source": bundle.source, "input_mode": input_mode, **plan.to_dict()}

    @app.get("/api/v1/ca/copilot/dossier", response_model=CopilotDossierResponse)
    def api_copilot_dossier(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80c_other_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80d_self_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80ccd1b_nps_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
    ) -> dict[str, Any]:
        try:
            bundle, rep, input_mode = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
                ded_nps=deduction_80ccd1b_nps_paise,
                tds_paise=form_16_tds_paise,
            )
        except ValueError as exc:
            logger.warning("Copilot dossier error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        plan = savings_optimizer.build_plan(bundle, rep)
        return {
            "data_source": bundle.source,
            "input_mode": input_mode,
            "dossier": plan.scrubbed_prompt_dossier,
            "total_potential_annual_savings_paise": plan.total_potential_annual_savings_paise,
            "pii_redactions": plan.pii_redactions,
        }

    @app.get("/api/v1/ca/copilot/local-llm/status", response_model=LocalLlmStatusResponse)
    def api_local_llm_status(base_url: str = Query(default="http://localhost:11434/v1")) -> dict[str, Any]:
        if not is_local_llm_override_allowed():
            return {
                "reachable": False,
                "base_url": "",
                "models": [],
                "error": "Local AI probing is disabled in production.",
            }
        if not is_loopback_url(base_url):
            raise HTTPException(
                status_code=400,
                detail="Only loopback URLs (localhost / 127.0.0.1) are permitted for local AI detection.",
            )
        return probe_local_llm(base_url=base_url)

    @app.get("/api/v1/ca/itr-prefill", response_model=ItrPrefillResponse)
    def api_itr_prefill(
        financial_year: str = Query(default="FY 2026-27"),
        salary_gross_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80c_other_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80d_self_paise: Optional[int] = Query(default=None, ge=0),
        deduction_80ccd1b_nps_paise: Optional[int] = Query(default=None, ge=0),
        form_16_tds_paise: Optional[int] = Query(default=None, ge=0),
    ) -> dict[str, Any]:
        try:
            _, rep, _ = _compute_tax_bundle(
                financial_year=financial_year,
                salary_gross_paise=salary_gross_paise,
                ded_80c=deduction_80c_other_paise,
                ded_80d=deduction_80d_self_paise,
                ded_nps=deduction_80ccd1b_nps_paise,
                tds_paise=form_16_tds_paise,
            )
        except ValueError as exc:
            logger.warning("ITR prefill error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid financial year or tax calculation parameters.",
            ) from exc
        return rep.to_itr_prefill_json()

    # --- Official Tax Rules Governance APIs ---
    @app.get("/api/v1/ca/rules/proposals", response_model=ProposalsListResponse)
    def api_list_proposals() -> dict[str, Any]:
        return {"proposals": store.list_proposals()}

    @app.post(
        "/api/v1/ca/rules/propose",
        response_model=ProposeRuleResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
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
            logger.warning("Rule proposal validation error (%s)", type(exc).__name__)
            raise HTTPException(status_code=400, detail="Invalid tax rule proposal parameters.") from exc
        pid, report = store.propose(prop)
        return {"proposal_id": pid, "validation": report.to_dict()}

    @app.post("/api/v1/ca/rules/{proposal_id}/approve", response_model=RuleCommitResponse)
    def api_approve_rule(
        proposal_id: str,
        _req: ApproveRuleRequest,
        verified_caller: str = Depends(_require_internal_auth),
    ) -> dict[str, Any]:
        try:
            committed = store.approve(proposal_id, approved_by=verified_caller)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Tax rule proposal not found.") from exc
        except ValueError as exc:
            logger.warning("Rule approval error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Tax rule proposal cannot be approved in its current state.",
            ) from exc
        return {"rule": committed.to_dict()}

    @app.post(
        "/api/v1/ca/rules/rollback",
        response_model=RuleCommitResponse,
        dependencies=[Depends(_require_internal_auth)],
    )
    def api_rollback_rule(req: RollbackRuleRequest) -> dict[str, Any]:
        try:
            restored = store.rollback(req.rule_id, req.financial_year, reason=req.reason)
        except ValueError as exc:
            logger.warning("Rule rollback error (%s)", type(exc).__name__)
            raise HTTPException(status_code=400, detail="Unable to roll back the requested tax rule.") from exc
        return {"rule": restored.to_dict()}

    @app.get("/api/v1/ca/rules/audit-log", response_model=AuditLogResponse)
    def api_audit_log(limit: int = Query(default=50, ge=1, le=200)) -> dict[str, Any]:
        return {"audit_log": [r.to_dict() for r in store.get_audit_log(limit=limit)]}

    # --- Ingestion & Zero-Silent-Error Verification APIs ---
    @app.post("/api/v1/ca/ingestion/parse-statement", response_model=StatementParseResponse)
    def api_parse_statement(req: StatementParseRequest) -> dict[str, Any]:
        if not req.csv_content.strip():
            raise HTTPException(status_code=400, detail="CSV statement content cannot be empty.")
        try:
            res = stmt_parser.parse_csv_bytes(req.csv_content.encode("utf-8"), account_id=req.account_id)
        except ValueError as exc:
            logger.warning("CSV statement parse error (%s)", type(exc).__name__)
            raise HTTPException(status_code=400, detail="Invalid CSV bank statement payload.") from exc
        return res.to_dict()

    @app.post("/api/v1/ca/ingestion/parse-pdf", response_model=StatementParseResponse)
    def api_parse_pdf_statement(req: PdfStatementParseRequest) -> dict[str, Any]:
        try:
            pdf_bytes = base64.b64decode(req.pdf_base64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid base64 PDF payload.") from exc
        if len(pdf_bytes) > MAX_DECODED_PDF_BYTES:
            raise HTTPException(status_code=413, detail="Decoded PDF exceeds the 5 MB maximum size limit.")
        if not pdf_bytes.startswith(b"%PDF-"):
            raise HTTPException(status_code=400, detail="Payload is not a valid PDF document (missing %PDF- header).")
        try:
            return stmt_parser.parse_pdf_bytes(pdf_bytes, account_id=req.account_id).to_dict()
        except PdfParserUnavailableError as exc:
            logger.warning("PDF parser unavailable (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=501,
                detail="PDF statement parsing is currently unavailable on this server.",
            ) from exc

    @app.post("/api/v1/ca/ingestion/verify-tax-doc", response_model=VerifyTaxDocResponse)
    def api_verify_tax_doc(req: VerifyTaxDocRequest) -> dict[str, Any]:
        doc = dict(req.payload)
        doc["doc_type"] = req.doc_type
        return doc_verifier.verify_form_16(doc).to_dict()

    @app.post("/api/v1/ca/ingestion/extract-image", response_model=ImageExtractResponse)
    def api_extract_image(req: ImageExtractRequest, request: Request) -> dict[str, Any]:
        if is_production_env():
            _require_internal_auth(request)
        _enforce_image_extract_rate_limit()
        try:
            image_bytes = base64.b64decode(req.image_base64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid base64 image payload.") from exc
        if len(image_bytes) > MAX_DECODED_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="Decoded image exceeds the 5 MB maximum size limit.")
        mime = detect_image_mime(image_bytes)
        if not mime:
            raise HTTPException(
                status_code=400,
                detail="Unsupported image format. Upload a PNG, JPEG, or WEBP image.",
            )
        try:
            return image_extractor.extract(image_bytes, mime_type=mime, doc_type=req.doc_type).to_dict()
        except VisionUnavailableError as exc:
            detail = (
                "Smart image scan is currently unavailable. Please enter the details manually."
                if is_production_env()
                else "Smart image scan needs an AI vision provider (set GEMINI_API_KEY or GROQ_API_KEY in .env, or configure Ollama). You can enter the details manually below."
            )
            raise HTTPException(
                status_code=503,
                detail=detail,
            ) from exc
        except ProhibitedCredentialError as exc:
            raise HTTPException(
                status_code=400,
                detail="Sensitive credentials (PINs, OTPs, CVVs, or passwords) are strictly prohibited.",
            ) from exc
        except (ValueError, RuntimeError) as exc:
            logger.warning("Image extraction error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=422,
                detail="Could not extract structured fields from this image. Try a clearer image or enter details manually.",
            ) from exc

    def _build_copilot_income_input(req: CopilotAskRequest) -> Optional[FiveHeadIncomeInput]:
        if (
            req.salary_gross_paise is None
            and req.deduction_80c_other_paise is None
            and req.deduction_80d_self_paise is None
            and req.form_16_tds_paise == 0
            and req.form_26as_tds_paise == 0
        ):
            return None
        return FiveHeadIncomeInput(
            salary_gross_paise=req.salary_gross_paise or 0,
            deduction_80c_other_paise=req.deduction_80c_other_paise or 0,
            deduction_80d_self_paise=req.deduction_80d_self_paise or 0,
            form_16_tds_paise=req.form_16_tds_paise,
            form_26as_tds_paise=req.form_26as_tds_paise,
        )

    # --- Zero-PII AI Copilot APIs ---
    @app.post("/api/v1/ca/copilot/ask", response_model=CopilotAskResponse)
    def api_copilot_ask(req: CopilotAskRequest) -> dict[str, Any]:
        try:
            res = copilot.ask(
                question=req.question,
                income_input=_build_copilot_income_input(req),
                financial_year=req.financial_year,
                extra_names=tuple(req.extra_names),
                history=req.history,
                local_llm_url=req.local_llm_url,
                local_llm_model=req.local_llm_model,
            )
            return res.to_dict()
        except ProhibitedCredentialError as exc:
            raise HTTPException(
                status_code=400,
                detail="Sensitive credentials (PINs, OTPs, CVVs, or passwords) are strictly prohibited.",
            ) from exc
        except ValueError as exc:
            logger.warning("Copilot ask validation error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid copilot request or local LLM URL.",
            ) from exc

    @app.post("/api/v1/ca/copilot/stream")
    def api_copilot_stream(req: CopilotAskRequest):
        try:
            res = copilot.ask(
                question=req.question,
                income_input=_build_copilot_income_input(req),
                financial_year=req.financial_year,
                extra_names=tuple(req.extra_names),
                history=req.history,
                local_llm_url=req.local_llm_url,
                local_llm_model=req.local_llm_model,
            )
        except ProhibitedCredentialError as exc:
            raise HTTPException(
                status_code=400,
                detail="Sensitive credentials (PINs, OTPs, CVVs, or passwords) are strictly prohibited.",
            ) from exc
        except ValueError as exc:
            logger.warning("Copilot stream validation error (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=400,
                detail="Invalid copilot request or local LLM URL.",
            ) from exc

        def _event_gen():
            yield f"data: {json.dumps({'event': 'status', 'text': 'Scrubbing PII & fetching CFO telemetry...'})}\n\n"
            yield f"data: {json.dumps({'event': 'status', 'text': 'Running deterministic statutory tax engine...'})}\n\n"
            yield f"data: {json.dumps({'event': 'result', 'payload': res.to_dict()})}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(_event_gen(), media_type="text/event-stream")

    return app
