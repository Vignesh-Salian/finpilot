from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date
import re
from typing import Any, Optional

from nidhish.copilot.llm_router import FreeLLMRouter
from nidhish.copilot.proactive_alerts import ProactiveAlertEngine
from nidhish.copilot.savings_optimizer import SavingsOptimizer
from nidhish.integrations.cfo_client import (
    CFOIntelligenceBundle,
    VigneshCFOClient,
    compute_monthly_subscription_burn_paise,
    extract_cash_flow_totals,
)
from nidhish.security.pii_scrubber import PIIScrubber
from nidhish.tax_engine.real_estate import compute_property_sale_tax
from nidhish.tax_engine.rules import format_inr as _fmt_inr, rupees
from nidhish.tax_engine.statutory_engine import (
    FiveHeadIncomeInput,
    StatutoryTaxReport,
    compute_full_statutory_tax,
)

CA_DISCLAIMER = (
    "FinPilot provides tax calculations, estimates, educational explanations, and reports for discussion with "
    "a Chartered Accountant (CA). It is NOT a licensed Chartered Accountant or legal professional."
)

SYSTEM_PROMPT = (
    "You are FinPilot's Personal CA Assistant. "
    "Use ONLY the exact deterministic numbers provided in the tool context. "
    "Never invent investment returns, never perform mental arithmetic, and keep advice concise, grounded, and compliant."
)


@dataclass(frozen=True)
class CopilotResponse:
    question_category: str
    answer: str
    provider_used: str
    data_source: str  # "live_cfo" | "demo_fallback"
    pii_redactions: int
    cfo_7part_card: Optional[dict[str, str]]
    widgets: list[dict[str, Any]]
    citations: list[str]
    scrubbed_prompt_sent: str = ""
    disclaimer: str = CA_DISCLAIMER

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


# _fmt_inr imported from nidhish.tax_engine.rules (Indian grouping + consistent rounding)


_INR_AMOUNT_RE = re.compile(
    r"(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)?\b",
    re.IGNORECASE,
)

_SLEEP_GOODBYE_RE = re.compile(
    r"\b(?:sleep|sleepy|tired|good\s*night|gn|bye|goodbye|see\s+you|take\s+care|going\s+to\s+bed|bedtime|nap|rest)\b",
    re.IGNORECASE,
)
_GREETING_RE = re.compile(
    r"\b(?:hi|hello|hey|hii+|heyy+|good\s+(?:morning|afternoon|evening)|yo|sup|howdy|namaste)\b",
    re.IGNORECASE,
)
_THANKS_ACK_RE = re.compile(
    r"\b(?:thanks|thank\s+you|thx|ty|cheers|appreciate\s+it|ok|okay|cool|got\s+it|nice|great)\b",
    re.IGNORECASE,
)


def _has_keyword(
    text: str,
    exact_words: tuple[str, ...] = (),
    substrings: tuple[str, ...] = (),
) -> bool:
    if any(sub in text for sub in substrings):
        return True
    if exact_words:
        pattern = r"\b(?:" + "|".join(re.escape(w) for w in exact_words) + r")\b"
        if re.search(pattern, text):
            return True
    return False


def _extract_property_context(
    question_low: str,
    properties_overview: dict[str, Any],
) -> dict[str, Any]:
    """Extract property sale amounts, type, and real dates from NL or live CFO properties (never inventing fake dates)."""
    def _parse_inr(num_s: str, unit_s: Optional[str]) -> int:
        val = float(num_s)
        u = (unit_s or "").lower()
        if u in ("cr", "crore", "crores"):
            return round(val * 10_000_000 * 100)
        if u in ("l", "lac", "lacs", "lakh", "lakhs"):
            return round(val * 100_000 * 100)
        if u == "k":
            return round(val * 1_000 * 100)
        return round(val * 100)

    cost_m = re.search(
        r"(?:bought|purchased|cost|paid|acquired)\s+(?:at|for|of)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)\b",
        question_low,
    )
    sell_m = re.search(
        r"(?:sell|sold|sale)\s+(?:my\s+)?(?:plot|property|flat|house|land|apartment|villa)?\s*(?:at|for|of)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)\b",
        question_low,
    )

    # Parse explicit property type if mentioned
    prop_type: Optional[str] = None
    if any(k in question_low for k in ("agricultural", "farmland")):
        prop_type = "AGRICULTURAL_LAND"
    elif any(k in question_low for k in ("apartment", "flat")):
        prop_type = "RESIDENTIAL_APARTMENT"
    elif any(k in question_low for k in ("villa", "house", "home")):
        prop_type = "RESIDENTIAL_VILLA"
    elif any(k in question_low for k in ("plot", "land")):
        prop_type = "LAND_PLOT"

    # Parse explicit ISO dates or buy/sell years or holding duration
    iso_dates = re.findall(r"\b(20\d{2}-\d{2}-\d{2})\b", question_low)
    purchase_date: Optional[str] = None
    sale_date: Optional[str] = None
    holding_days: Optional[int] = None

    if len(iso_dates) >= 2:
        purchase_date, sale_date = iso_dates[0], iso_dates[1]
    else:
        buy_yr_m = re.search(r"(?:bought|purchased|acquired)\s+(?:in|on)\s+(20\d{2})\b", question_low)
        sell_yr_m = re.search(r"(?:sell|sold|selling)\s+(?:in|on)\s+(20\d{2})\b", question_low)
        if buy_yr_m:
            purchase_date = f"{buy_yr_m.group(1)}-06-01"
        if sell_yr_m:
            sale_date = f"{sell_yr_m.group(1)}-09-01"
        elif buy_yr_m:
            sale_date = date.today().isoformat()

        dur_m = re.search(r"(?:held|holding)\s+(?:for\s+)?(\d+)\s*(month|months|mo|year|years|yr|yrs)\b", question_low)
        if dur_m:
            qty = int(dur_m.group(1))
            unit = dur_m.group(2)
            holding_days = qty * 365 if unit.startswith("y") else qty * 30

    cost_p = _parse_inr(cost_m.group(1), cost_m.group(2)) if cost_m else 0
    sell_p = _parse_inr(sell_m.group(1), sell_m.group(2)) if sell_m else 0
    label = "User-Specified Property"

    props = properties_overview.get("properties") or []
    owned = [p for p in props if str(p.get("status", "")) != "SOLD"]
    if owned:
        p0 = owned[0]
        if not cost_p and not sell_p:
            cost_p = int(p0.get("totalCostBasisPaise", 0))
            sell_p = int(p0.get("effectiveCurrentValuePaise") or p0.get("currentEstimatedValuePaise") or 0)
            label = str(p0.get("name", "Owned Property"))
        if not purchase_date and p0.get("purchaseDate"):
            purchase_date = str(p0.get("purchaseDate"))[:10]
            if not sale_date:
                sale_date = date.today().isoformat()
        if not prop_type and p0.get("propertyType"):
            prop_type = str(p0.get("propertyType")).upper()

    if cost_p <= 0 and sell_p > 0:
        cost_p = round(sell_p * 0.70)
    elif cost_p <= 0:
        cost_p = rupees(15_00_000)
        label = "Example Property"
    if sell_p <= 0:
        sell_p = rupees(21_00_000) if cost_p == rupees(15_00_000) else round(cost_p * 1.4)

    if purchase_date and sale_date and holding_days is None:
        try:
            holding_days = max(0, (date.fromisoformat(sale_date) - date.fromisoformat(purchase_date)).days)
        except ValueError:
            holding_days = None

    gain = max(0, sell_p - cost_p)
    sec_54ec = min(gain, rupees(50_00_000)) if ("54ec" in question_low or "bond" in question_low) else 0
    return {
        "cost_p": cost_p,
        "sell_p": sell_p,
        "sec_54ec_p": sec_54ec,
        "label": label,
        "prop_type": prop_type,
        "purchase_date": purchase_date,
        "sale_date": sale_date,
        "holding_days": holding_days,
    }


class PersonalCACopilot:
    """Grounded 11-Question Personal CA Copilot using deterministic tools + Zero-PII guardrails."""

    def __init__(
        self,
        cfo_client: Optional[VigneshCFOClient] = None,
        llm_router: Optional[FreeLLMRouter] = None,
    ) -> None:
        self.cfo_client = cfo_client or VigneshCFOClient()
        self.llm_router = llm_router or FreeLLMRouter()
        self.scrubber = PIIScrubber()
        self.alert_engine = ProactiveAlertEngine()
        self.savings_optimizer = SavingsOptimizer()

    def ask(
        self,
        question: str,
        income_input: Optional[FiveHeadIncomeInput] = None,
        financial_year: str = "FY 2026-27",
        bundle: Optional[CFOIntelligenceBundle] = None,
        extra_names: tuple[str, ...] = (),
        history: Optional[list[dict[str, str]]] = None,
        local_llm_url: Optional[str] = None,
        local_llm_model: Optional[str] = None,
    ) -> CopilotResponse:
        # 1. Hard-block secrets & scrub PII BEFORE any tool/LLM processing
        redaction = self.scrubber.scrub(question, extra_names=extra_names)
        q_low = redaction.scrubbed_text.lower()

        # 2. Fetch live CFO telemetry (or demo fallback)
        cfo = bundle or self.cfo_client.fetch_intelligence_bundle(allow_demo_fallback=True)
        if income_input is not None:
            inp = income_input
        elif cfo.source == "demo_fallback":
            inp = FiveHeadIncomeInput(
                salary_gross_paise=rupees(18_00_000),
                deduction_80c_other_paise=rupees(1_50_000),
                deduction_80d_self_paise=rupees(25_000),
                form_16_tds_paise=rupees(1_10_000),
                form_26as_tds_paise=rupees(1_10_000),
            )
        else:
            inp = FiveHeadIncomeInput()
        tax_rep: StatutoryTaxReport = compute_full_statutory_tax(
            inp,
            deposits_telemetry=cfo.deposits_telemetry,
            investments_telemetry=cfo.investments_telemetry,
            real_estate_telemetry=cfo.real_estate_telemetry,
            loans_telemetry=cfo.loans_telemetry,
            financial_year=financial_year,
            portfolio_overview=cfo.portfolio_overview,
        )

        # 3. Deterministic tool routing across the 11 Core Questions
        nw = cfo.net_worth
        cf = cfo.cash_flow
        alerts = self.alert_engine.evaluate(cfo, tax_rep)
        savings_plan = self.savings_optimizer.build_plan(cfo, tax_rep)
        widgets: list[dict[str, Any]] = []
        card_7part: Optional[dict[str, str]] = None
        citations = [tax_rep.source_citation, tax_rep.act_reference]

        if _has_keyword(
            q_low,
            exact_words=("plot", "plots", "sell", "sold", "54ec"),
            substrings=("property", "real estate", "194-ia"),
        ):
            cat = "REAL_ESTATE_CAPITAL_GAINS"
            ctx = _extract_property_context(q_low, cfo.properties_overview)
            cost_p = ctx["cost_p"]
            sell_p = ctx["sell_p"]
            sec_54ec_p = ctx["sec_54ec_p"]
            prop_label = ctx["label"]
            prop_type = ctx["prop_type"]
            purchase_date = ctx["purchase_date"]
            sale_date = ctx["sale_date"]
            holding_days = ctx["holding_days"]

            if holding_days is not None and prop_type is not None:
                sim = compute_property_sale_tax(
                    {
                        "propertyId": "sim_plot",
                        "propertyName": prop_label,
                        "propertyType": prop_type,
                        "purchaseDate": purchase_date or "2024-08-01",
                        "saleDate": sale_date or date.today().isoformat(),
                        "holdingDays": holding_days,
                        "totalCostBasisPaise": cost_p,
                        "grossSaleProceedsPaise": sell_p,
                        "saleExpensesPaise": 0,
                        "improvements": [],
                    },
                    sec_54ec_bond_paise=sec_54ec_p,
                    financial_year=financial_year,
                )
                if not sim.is_long_term:
                    fallback = (
                        f"Selling {prop_label} ({prop_type}, held {holding_days} days < 24 months) bought at "
                        f"{_fmt_inr(cost_p)} for {_fmt_inr(sell_p)} yields {_fmt_inr(sim.raw_gain_paise)} Short-Term Capital Gain (STCG), "
                        f"taxed at your normal income slab rate. Sec 54/54EC exemptions do NOT apply to STCG. "
                        f"Sec 194-IA TDS: {_fmt_inr(sim.tds_194ia_paise)}."
                    )
                    tax_no_54ec = 0
                else:
                    tax_no_54ec = round(sim.raw_gain_paise * 0.125)
                    fallback = (
                        f"Selling {prop_label} ({prop_type}, held {holding_days:,} days) bought at {_fmt_inr(cost_p)} "
                        f"for {_fmt_inr(sell_p)} yields {_fmt_inr(sim.raw_gain_paise)} LTCG. Without rollover, tax at 12.5% is "
                        f"{_fmt_inr(tax_no_54ec)}. With Sec 54EC bonds ({_fmt_inr(sim.sec_54ec_exemption_paise)}), tax drops to "
                        f"{_fmt_inr(sim.optimal_tax_paise)}. Sec 194-IA TDS: {_fmt_inr(sim.tds_194ia_paise)}. ({sim.notes})"
                    )
                card_7part = {
                    "what": (
                        "STCG applies (<24 months) — consider waiting past 24 months for 12.5% LTCG & Sec 54EC eligibility."
                        if not sim.is_long_term
                        else f"Invest up to {_fmt_inr(min(sim.raw_gain_paise, rupees(50_00_000)))} LTCG in NHAI/REC/PFC Sec 54EC bonds within 6 months of sale."
                    ),
                    "why": "Holding period & property type determine 12.5%/20% LTCG vs slab STCG and Sec 54/54EC eligibility.",
                    "data": f"Cost {_fmt_inr(cost_p)}; sale {_fmt_inr(sell_p)}; type {prop_type}; holding {holding_days:,} days.",
                    "assumptions": "Assumes zero brokerage/transfer expenses and timely statutory reinvestment.",
                    "estimated_impact": (
                        "Sec 54EC not applicable on STCG."
                        if not sim.is_long_term
                        else f"Saves up to {_fmt_inr(round(min(sim.raw_gain_paise, rupees(50_00_000)) * 0.125))} in LTCG tax (excl. cess)."
                    ),
                    "risks": "5-year mandatory lock-in on 54EC bonds; bond interest is taxable.",
                    "tax_rules": "Section 54EC (Act 2025: Sec 85), max ₹50L cap; Section 194-IA 1% TDS if sale ≥ ₹50L.",
                }
                widgets.append(
                    {
                        "type": "metric_grid",
                        "title": f"Property Sale Tax Simulation ({prop_label})",
                        "items": [
                            {"label": "Gross Gain", "value": _fmt_inr(sim.raw_gain_paise)},
                            {"label": "Tax w/o 54EC", "value": _fmt_inr(tax_no_54ec) if sim.is_long_term else "Slab Rate"},
                            {"label": "Optimal Tax", "value": _fmt_inr(sim.optimal_tax_paise) if sim.is_long_term else "Slab Rate"},
                            {"label": "Sec 194-IA TDS", "value": _fmt_inr(sim.tds_194ia_paise)},
                        ],
                    }
                )
            else:
                # Never invent purchase/sale dates or holding days when omitted — ask user clearly while giving conditional LTCG estimate
                missing_parts = []
                if holding_days is None:
                    missing_parts.append("purchase date & expected sale date")
                if prop_type is None:
                    missing_parts.append("property type (plot / flat / villa / agricultural)")
                missing_str = " and ".join(missing_parts)
                raw_gain = max(0, sell_p - cost_p)
                tax_no_54ec = round(raw_gain * 0.125)
                net_after_54ec = max(0, raw_gain - sec_54ec_p)
                tax_with_54ec = round(net_after_54ec * 0.125)
                tds_194ia = round(sell_p * 0.01) if sell_p >= rupees(50_00_000) and prop_type != "AGRICULTURAL_LAND" else 0
                fallback = (
                    f"To give an exact calculation (including <24-month STCG vs LTCG and pre-July 23, 2024 indexation), "
                    f"please share your **{missing_str}**. "
                    f"Conditional LTCG (>24 months, 12.5% flat) estimate for cost {_fmt_inr(cost_p)} → sale {_fmt_inr(sell_p)}: "
                    f"gross gain {_fmt_inr(raw_gain)}, tax without Sec 54EC is {_fmt_inr(tax_no_54ec)}, "
                    f"with Sec 54EC bonds ({_fmt_inr(sec_54ec_p)}) tax drops to {_fmt_inr(tax_with_54ec)}, "
                    f"and Sec 194-IA 1% TDS is {_fmt_inr(tds_194ia)}."
                )
                card_7part = {
                    "what": f"Share {missing_str}; if held >24 months, up to {_fmt_inr(min(raw_gain, rupees(50_00_000)))} LTCG qualifies for Sec 54EC bonds.",
                    "why": "Exact holding period & property type control LTCG vs STCG slab rate, pre-July 2024 indexation, and Sec 54/54EC eligibility.",
                    "data": f"Cost {_fmt_inr(cost_p)}; sale {_fmt_inr(sell_p)}; dates not yet provided.",
                    "assumptions": "Conditional >24-month LTCG at 12.5% without indexation; zero brokerage expenses assumed.",
                    "estimated_impact": f"Up to {_fmt_inr(round(min(raw_gain, rupees(50_00_000)) * 0.125))} LTCG tax saved via Sec 54EC (if held >24 months).",
                    "risks": "If held <24 months, gains are taxed at slab rate with no Sec 54EC exemption; 54EC bonds have a 5-year lock-in.",
                    "tax_rules": "Section 54EC (Act 2025: Sec 85), max ₹50L cap; Section 194-IA 1% TDS if sale ≥ ₹50L.",
                }
                widgets.append(
                    {
                        "type": "metric_grid",
                        "title": f"Conditional LTCG Estimate ({prop_label})",
                        "items": [
                            {"label": "Gross Gain", "value": _fmt_inr(raw_gain)},
                            {"label": "12.5% LTCG (No 54EC)", "value": _fmt_inr(tax_no_54ec)},
                            {"label": "With Sec 54EC", "value": _fmt_inr(tax_with_54ec)},
                            {"label": "Sec 194-IA TDS", "value": _fmt_inr(tds_194ia)},
                        ],
                    }
                )
            citations.append("Section 54EC / Income-Tax Act 2025 Sec 85")
        elif _has_keyword(
            q_low,
            exact_words=("fd", "fds", "rd", "rds", "emi", "emis", "debt", "loan", "loans"),
            substrings=("prepay", "arbitrage", "mortgage", "fixed deposit"),
        ):
            cat = "PREPAY_VS_INVEST_AND_DEBT"
            dep_int = tax_rep.deposits.total_fy_deposit_interest_paise
            loan_int = int(cfo.loans_telemetry.get("totalInterestPaidFyPaise", 0))
            fallback = (
                f"You earn {_fmt_inr(dep_int)}/FY in deposit interest while paying {_fmt_inr(loan_int)}/FY in loan interest "
                f"(net interest leakage: {_fmt_inr(loan_int - dep_int)}). "
                f"Prepaying high-APR loans gives a guaranteed risk-free return equal to the loan rate vs post-tax FD yield."
            )
            if alerts:
                card_7part = alerts[0].cfo_7part_card
            widgets.append(
                {
                    "type": "comparison_bars",
                    "title": "Annual Interest Earned vs Paid",
                    "bars": [
                        {"label": "FD/RD Interest Earned", "value_paise": dep_int, "display": _fmt_inr(dep_int)},
                        {"label": "Loan Interest Paid", "value_paise": loan_int, "display": _fmt_inr(loan_int)},
                    ],
                }
            )
        elif _has_keyword(
            q_low,
            exact_words=("budget", "budgets", "cut", "waste", "runway"),
            substrings=("where can", "save money", "save tax", "saving", "optimiz", "emergency", "idle cash"),
        ):
            cat = "SAVINGS_OPTIMIZER_6_PILLARS"
            top_recs = savings_plan.recommendations[:4]
            top_lines = "; ".join(
                f"{r.title} ({_fmt_inr(r.annual_savings_paise)}/yr)" for r in top_recs
            )
            fallback = (
                f"Identified {_fmt_inr(savings_plan.total_potential_annual_savings_paise)}/yr in total potential "
                f"savings & wealth-building moves across your 6 pillars (savings rate: {savings_plan.savings_rate_pct:.1f}%, "
                f"emergency runway: {savings_plan.emergency_runway_months:.1f} months). Top actions: {top_lines}."
            )
            if top_recs:
                card_7part = top_recs[0].cfo_7part_card
            widgets.append(
                {
                    "type": "savings_plan",
                    "title": f"Top Money-Saving Moves ({_fmt_inr(savings_plan.total_potential_annual_savings_paise)}/yr potential)",
                    "items": [
                        {
                            "pillar": r.pillar,
                            "priority": r.priority,
                            "title": r.title,
                            "annual_savings": _fmt_inr(r.annual_savings_paise),
                        }
                        for r in savings_plan.recommendations[:6]
                    ],
                }
            )
        elif _has_keyword(
            q_low,
            exact_words=("portfolio",),
            substrings=("net worth", "balance sheet", "assets", "liabilities", "all my money", "my money"),
        ) or (
            _has_keyword(q_low, exact_words=("own", "owe"))
            and not _has_keyword(q_low, exact_words=("tax", "taxes", "tds", "234b", "234c"), substrings=("advance tax",))
        ):
            cat = "BALANCE_SHEET_AND_NET_WORTH"
            total_assets = int(nw.get("totalAssetsPaise", 0))
            liab = int(nw.get("liabilitiesPaise", 0))
            post_tax_nw = total_assets - liab - tax_rep.accrued_tax_provision_paise
            tds_note = (
                " (Tax provision reflects ₹0 TDS entered in chat; Cockpit defaults to ₹1,10,000 Form 16 TDS.)"
                if tax_rep.tds_reconciliation.verified_tds_credit_paise == 0
                else ""
            )
            fallback = (
                f"Total Assets: {_fmt_inr(total_assets)} | Total Liabilities: {_fmt_inr(liab)} | "
                f"Accrued Tax Provision: {_fmt_inr(tax_rep.accrued_tax_provision_paise)} | "
                f"Post-Tax Net Worth: {_fmt_inr(post_tax_nw)}. "
                f"Liquid cash available: {_fmt_inr(int(nw.get('liquidBalancePaise', 0)))}.{tds_note}"
            )
            widgets.append(
                {
                    "type": "metric_grid",
                    "title": "Unified Balance Sheet Snapshot",
                    "items": [
                        {"label": "Total Assets", "value": _fmt_inr(total_assets)},
                        {"label": "Total Liabilities", "value": _fmt_inr(liab)},
                        {"label": "Tax Provision", "value": _fmt_inr(tax_rep.accrued_tax_provision_paise)},
                        {"label": "Post-Tax Net Worth", "value": _fmt_inr(post_tax_nw)},
                    ],
                }
            )
        elif _has_keyword(
            q_low,
            exact_words=(
                "tax",
                "taxes",
                "80c",
                "80d",
                "80e",
                "87a",
                "112a",
                "111a",
                "tds",
                "old",
                "new",
                "itr",
                "234b",
                "234c",
                "26as",
                "ais",
                "ltcg",
                "stcg",
                "nps",
                "hra",
                "cess",
            ),
            substrings=("regime", "advance tax", "form 16", "deduction", "surcharge", "capital gain", "harvest", "slab"),
        ):
            cat = "STATUTORY_TAX_AND_REGIME"
            tds_credit = tax_rep.tds_reconciliation.verified_tds_credit_paise
            tds_label = (
                "₹0 — no Form 16/26AS TDS supplied here; live CFO does not store salary TDS"
                if tds_credit == 0
                else _fmt_inr(tds_credit)
            )
            fallback = (
                f"For {tax_rep.financial_year} ({tax_rep.tax_year_label}), the **{tax_rep.recommended_regime} Regime** "
                f"is optimal, saving {_fmt_inr(tax_rep.tax_savings_paise)}. "
                f"New Regime tax: {_fmt_inr(tax_rep.new_regime.total_tax_paise)} | "
                f"Old Regime tax: {_fmt_inr(tax_rep.old_regime.total_tax_paise)}. "
                f"Old Regime break-even deductions: {_fmt_inr(tax_rep.breakeven_deductions_paise)}. "
                f"Net tax payable after verified TDS ({tds_label}): "
                f"{_fmt_inr(tax_rep.net_tax_payable_paise)}."
            )
            widgets.append(
                {
                    "type": "comparison_bars",
                    "title": f"Old vs New Tax Regime ({tax_rep.financial_year})",
                    "bars": [
                        {
                            "label": "New Regime",
                            "value_paise": tax_rep.new_regime.total_tax_paise,
                            "display": _fmt_inr(tax_rep.new_regime.total_tax_paise),
                            "is_optimal": tax_rep.recommended_regime == "NEW",
                        },
                        {
                            "label": "Old Regime",
                            "value_paise": tax_rep.old_regime.total_tax_paise,
                            "display": _fmt_inr(tax_rep.old_regime.total_tax_paise),
                            "is_optimal": tax_rep.recommended_regime == "OLD",
                        },
                    ],
                }
            )
        elif _has_keyword(
            q_low,
            exact_words=("earn", "earning", "earnings", "income", "expense", "expenses"),
            substrings=("spend", "leak", "cash flow", "cashflow", "subscription", "monthly burn"),
        ):
            cat = "CASH_FLOW_AND_LEAKS"
            inc, exp = extract_cash_flow_totals(cf)
            subs = compute_monthly_subscription_burn_paise(cfo.subscriptions)
            fallback = (
                f"Monthly Income: {_fmt_inr(inc)} | Expenses: {_fmt_inr(exp)} | "
                f"Monthly Surplus: {_fmt_inr(inc - exp)} | Recurring Subscriptions: {_fmt_inr(subs)}/mo "
                f"({_fmt_inr(subs * 12)}/yr)."
            )
            widgets.append(
                {
                    "type": "metric_grid",
                    "title": "Cash Flow & Subscription Burn",
                    "items": [
                        {"label": "Monthly Income", "value": _fmt_inr(inc)},
                        {"label": "Monthly Expenses", "value": _fmt_inr(exp)},
                        {"label": "Monthly Surplus", "value": _fmt_inr(inc - exp)},
                        {"label": "Subscriptions/yr", "value": _fmt_inr(subs * 12)},
                    ],
                }
            )
        elif _has_keyword(
            q_low,
            exact_words=("priority", "priorities", "alert", "alerts"),
            substrings=(
                "next best",
                "highest-impact",
                "highest impact",
                "financial move",
                "what should i do",
                "recommend",
                "action plan",
                "top move",
                "next move",
                "next step",
            ),
        ):
            cat = "NEXT_BEST_ACTION"
            top_summary = alerts[0].summary if alerts else "Your finances look balanced."
            fallback = (
                f"Recommended top priority ({tax_rep.financial_year}): {top_summary} "
                f"Optimal tax regime is **{tax_rep.recommended_regime}** (saves {_fmt_inr(tax_rep.tax_savings_paise)})."
            )
            if alerts:
                card_7part = alerts[0].cfo_7part_card
        else:
            citations = []
            card_7part = None
            widgets = []
            if _SLEEP_GOODBYE_RE.search(q_low):
                cat = "GENERAL_CHAT"
                fallback = (
                    "Rest well! Whenever you're back, I'm here in offline deterministic mode for your tax regimes, "
                    "capital gains, net worth, loans vs FD, or savings plan — or connect a local model in Connect AI "
                    "for open-ended chat."
                )
            elif _GREETING_RE.search(q_low):
                cat = "GENERAL_CHAT"
                fallback = (
                    "Hi! I'm running in offline deterministic mode, ready to help with your tax regimes, "
                    "capital gains, net worth, loans vs FD, spending leaks, and savings plan. Pick a suggested prompt "
                    "or ask a financial question — or connect a local model in Connect AI for open-ended chat."
                )
            elif _THANKS_ACK_RE.search(q_low):
                cat = "GENERAL_CHAT"
                fallback = (
                    "You're welcome! Ask anytime about your tax regimes, capital gains, net worth, loans vs FD, "
                    "or savings plan — or connect a local model in Connect AI for open-ended chat."
                )
            else:
                cat = "OUT_OF_SCOPE"
                fallback = (
                    "I'm in offline deterministic mode, so I can answer questions about your taxes, regimes, "
                    "capital gains, net worth, loans vs FD, and spending leaks. Try one of the suggested prompts, "
                    "or connect a local model in Connect AI for open-ended chat."
                )

        # 4. Build multi-turn messages over strictly scrubbed PII-free dossier + verified facts
        if cat in ("GENERAL_CHAT", "OUT_OF_SCOPE"):
            scrubbed_prompt = f"User message (PII scrubbed): {redaction.scrubbed_text}"
            pii_redactions = redaction.total_redactions
        else:
            scrubbed_prompt = (
                f"User question (PII scrubbed): {redaction.scrubbed_text}\n\n"
                f"Verified deterministic answer:\n{fallback}\n\n"
                f"Full anonymized financial dossier:\n{savings_plan.scrubbed_prompt_dossier}"
            )
            pii_redactions = redaction.total_redactions + savings_plan.pii_redactions
        chat_messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
        for turn in (history or [])[-6:]:
            role = "assistant" if turn.get("role") == "assistant" else "user"
            txt = str(turn.get("content", "")).strip()
            if txt:
                chat_messages.append({"role": role, "content": self.scrubber.scrub(txt, extra_names=extra_names).scrubbed_text})
        chat_messages.append({"role": "user", "content": scrubbed_prompt})

        answer_text, provider_used = self.llm_router.synthesize_chat(
            messages=chat_messages,
            fallback_text=fallback,
            local_llm_url=local_llm_url,
            local_llm_model=local_llm_model,
        )
        answer_text = self.scrubber.restore(answer_text, redaction.replacements)

        return CopilotResponse(
            question_category=cat,
            answer=answer_text,
            provider_used=provider_used,
            data_source=cfo.source,
            pii_redactions=pii_redactions,
            cfo_7part_card=card_7part,
            widgets=widgets,
            citations=citations,
            scrubbed_prompt_sent=scrubbed_prompt,
        )
