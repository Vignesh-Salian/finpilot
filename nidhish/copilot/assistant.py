from __future__ import annotations

from dataclasses import asdict, dataclass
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
from nidhish.tax_engine.rules import rupees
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


def _fmt_inr(paise: int) -> str:
    sign = "-" if paise < 0 else ""
    s = str(abs(paise) // 100)
    if len(s) > 3:
        last3 = s[-3:]
        rest = s[:-3]
        groups: list[str] = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        s = ",".join(groups) + "," + last3
    return f"{sign}₹{s}"


_INR_AMOUNT_RE = re.compile(
    r"(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)?\b",
    re.IGNORECASE,
)


def _extract_property_amounts_paise(
    question_low: str,
    properties_overview: dict[str, Any],
) -> tuple[int, int, int, str]:
    """Extract (cost_basis_paise, sale_proceeds_paise, sec_54ec_paise, label) from NL or live properties."""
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

    cost_m = re.search(r"(?:bought|purchased|cost|paid|acquired)\s+(?:at|for|of)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)\b", question_low)
    sell_m = re.search(r"(?:sell|sold|sale)\s+(?:my\s+)?(?:plot|property|flat|house|land)?\s*(?:at|for|of)?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs|k)\b", question_low)

    cost_p = _parse_inr(cost_m.group(1), cost_m.group(2)) if cost_m else 0
    sell_p = _parse_inr(sell_m.group(1), sell_m.group(2)) if sell_m else 0
    label = "User-Specified Property"

    if not cost_p and not sell_p:
        props = properties_overview.get("properties") or []
        owned = [p for p in props if str(p.get("status", "")) != "SOLD"]
        if owned:
            p0 = owned[0]
            cost_p = int(p0.get("totalCostBasisPaise", 0))
            sell_p = int(p0.get("effectiveCurrentValuePaise") or p0.get("currentEstimatedValuePaise") or 0)
            label = str(p0.get("name", "Owned Property"))

    if cost_p <= 0 and sell_p > 0:
        cost_p = round(sell_p * 0.70)
    elif cost_p <= 0:
        cost_p = rupees(15_00_000)
        label = "Example Land Plot"
    if sell_p <= 0:
        sell_p = rupees(21_00_000) if cost_p == rupees(15_00_000) else round(cost_p * 1.4)

    gain = max(0, sell_p - cost_p)
    sec_54ec = min(gain, rupees(50_00_000)) if "54ec" in question_low or "bond" in question_low else 0
    return cost_p, sell_p, sec_54ec, label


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
        inp = income_input or FiveHeadIncomeInput(
            salary_gross_paise=rupees(18_00_000),
            deduction_80c_other_paise=rupees(1_50_000),
            deduction_80d_self_paise=rupees(25_000),
            form_16_tds_paise=rupees(1_10_000),
            form_26as_tds_paise=rupees(1_10_000),
        )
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

        if any(k in q_low for k in ("plot", "property", "real estate", "54ec", "sell")):
            cat = "REAL_ESTATE_CAPITAL_GAINS"
            cost_p, sell_p, sec_54ec_p, prop_label = _extract_property_amounts_paise(
                q_low, cfo.properties_overview
            )
            sim = compute_property_sale_tax(
                {
                    "propertyId": "sim_plot",
                    "propertyName": prop_label,
                    "propertyType": "LAND_PLOT",
                    "purchaseDate": "2022-01-15",
                    "saleDate": "2026-09-10",
                    "holdingDays": 1699,
                    "totalCostBasisPaise": cost_p,
                    "grossSaleProceedsPaise": sell_p,
                    "saleExpensesPaise": 0,
                    "improvements": [],
                },
                sec_54ec_bond_paise=sec_54ec_p,
                financial_year=financial_year,
            )
            tax_no_54ec = round(sim.raw_gain_paise * 0.125)
            fallback = (
                f"Selling {prop_label} (cost {_fmt_inr(cost_p)}) for {_fmt_inr(sell_p)} yields "
                f"{_fmt_inr(sim.raw_gain_paise)} LTCG. Without rollover, tax at 12.5% is {_fmt_inr(tax_no_54ec)}. "
                f"With Sec 54EC bonds ({_fmt_inr(sim.sec_54ec_exemption_paise)}), tax drops to "
                f"{_fmt_inr(sim.optimal_tax_paise)}. Sec 194-IA TDS: {_fmt_inr(sim.tds_194ia_paise)}. ({sim.notes})"
            )
            card_7part = {
                "what": f"Invest up to {_fmt_inr(min(sim.raw_gain_paise, rupees(50_00_000)))} LTCG in NHAI/REC/PFC Sec 54EC bonds within 6 months of sale.",
                "why": "Reduces 12.5% LTCG tax while preserving principal in AAA-rated infrastructure bonds.",
                "data": f"Cost basis {_fmt_inr(cost_p)}; gross sale {_fmt_inr(sell_p)}; holding 1,699 days (> 24 months).",
                "assumptions": "Assumes no transfer/brokerage expenses and timely 6-month bond subscription.",
                "estimated_impact": f"Saves up to {_fmt_inr(round(min(sim.raw_gain_paise, rupees(50_00_000)) * 0.125))} in LTCG tax (excl. cess).",
                "risks": "5-year mandatory lock-in on 54EC bonds; interest on bonds is taxable.",
                "tax_rules": "Section 54EC (Act 2025: Sec 85), max ₹50L cap; Section 194-IA 1% TDS if sale ≥ ₹50L.",
            }
            widgets.append(
                {
                    "type": "metric_grid",
                    "title": f"Property Sale Tax Simulation ({prop_label})",
                    "items": [
                        {"label": "Gross LTCG", "value": _fmt_inr(sim.raw_gain_paise)},
                        {"label": "Tax w/o 54EC (12.5%)", "value": _fmt_inr(tax_no_54ec)},
                        {"label": "Optimal Tax", "value": _fmt_inr(sim.optimal_tax_paise)},
                        {"label": "Sec 194-IA TDS", "value": _fmt_inr(sim.tds_194ia_paise)},
                    ],
                }
            )
            citations.append("Section 54EC / Income-Tax Act 2025 Sec 85")
        elif any(k in q_low for k in ("prepay", "loan", "debt", "fd", "arbitrage")):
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
        elif any(k in q_low for k in ("where can", "save money", "saving", "budget", "cut", "waste", "optimize")):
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
        elif any(k in q_low for k in ("tax", "regime", "80c", "112a", "advance", "tds", "old", "new")):
            cat = "STATUTORY_TAX_AND_REGIME"
            fallback = (
                f"For {tax_rep.financial_year} ({tax_rep.tax_year_label}), the **{tax_rep.recommended_regime} Regime** "
                f"is optimal, saving {_fmt_inr(tax_rep.tax_savings_paise)}. "
                f"New Regime tax: {_fmt_inr(tax_rep.new_regime.total_tax_paise)} | "
                f"Old Regime tax: {_fmt_inr(tax_rep.old_regime.total_tax_paise)}. "
                f"Old Regime break-even deductions: {_fmt_inr(tax_rep.breakeven_deductions_paise)}. "
                f"Net tax payable after verified TDS ({_fmt_inr(tax_rep.tds_reconciliation.verified_tds_credit_paise)}): "
                f"{_fmt_inr(tax_rep.net_tax_payable_paise)}."
            )
            widgets.append(
                {
                    "type": "comparison_bars",
                    "title": f"Old vs New Tax Regime ({tax_rep.financial_year})",
                    "bars": [
                        {"label": "New Regime", "value_paise": tax_rep.new_regime.total_tax_paise, "display": _fmt_inr(tax_rep.new_regime.total_tax_paise)},
                        {"label": "Old Regime", "value_paise": tax_rep.old_regime.total_tax_paise, "display": _fmt_inr(tax_rep.old_regime.total_tax_paise)},
                    ],
                }
            )
        elif any(k in q_low for k in ("net worth", "owe", "own", "portfolio", "money")):
            cat = "BALANCE_SHEET_AND_NET_WORTH"
            total_assets = int(nw.get("totalAssetsPaise", 0))
            liab = int(nw.get("liabilitiesPaise", 0))
            post_tax_nw = total_assets - liab - tax_rep.accrued_tax_provision_paise
            fallback = (
                f"Total Assets: {_fmt_inr(total_assets)} | Total Liabilities: {_fmt_inr(liab)} | "
                f"Accrued Tax Provision: {_fmt_inr(tax_rep.accrued_tax_provision_paise)} | "
                f"Post-Tax Net Worth: {_fmt_inr(post_tax_nw)}. "
                f"Liquid cash available: {_fmt_inr(int(nw.get('liquidBalancePaise', 0)))}."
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
        elif any(k in q_low for k in ("spend", "leak", "earn", "cash flow", "subscription")):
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
        else:
            cat = "NEXT_BEST_ACTION"
            top_summary = alerts[0].summary if alerts else "Your finances look balanced."
            fallback = (
                f"Recommended top priority ({tax_rep.financial_year}): {top_summary} "
                f"Optimal tax regime is **{tax_rep.recommended_regime}** (saves {_fmt_inr(tax_rep.tax_savings_paise)})."
            )
            if alerts:
                card_7part = alerts[0].cfo_7part_card

        # 4. Build multi-turn messages over strictly scrubbed PII-free dossier + verified facts
        scrubbed_prompt = (
            f"User question (PII scrubbed): {redaction.scrubbed_text}\n\n"
            f"Verified deterministic answer:\n{fallback}\n\n"
            f"Full anonymized financial dossier:\n{savings_plan.scrubbed_prompt_dossier}"
        )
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
            pii_redactions=redaction.total_redactions + savings_plan.pii_redactions,
            cfo_7part_card=card_7part,
            widgets=widgets,
            citations=citations,
            scrubbed_prompt_sent=scrubbed_prompt,
        )
