from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from nidhish.integrations.cfo_client import (
    CFOIntelligenceBundle,
    compute_monthly_subscription_burn_paise,
    extract_cash_flow_totals,
)
from nidhish.security.pii_scrubber import PIIScrubber
from nidhish.tax_engine.rules import rupees
from nidhish.tax_engine.statutory_engine import StatutoryTaxReport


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


@dataclass(frozen=True)
class SavingsRecommendation:
    rec_id: str
    pillar: str  # "SAVE" | "INVEST" | "PROTECT" | "REDUCE_DEBT" | "OPTIMIZE_TAX" | "REACH_GOALS"
    priority: str  # "HIGH" | "MEDIUM" | "INFO"
    title: str
    summary: str
    annual_savings_paise: int
    action_steps: tuple[str, ...]
    cfo_7part_card: dict[str, str]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["action_steps"] = list(self.action_steps)
        return d


@dataclass(frozen=True)
class SavingsPlan:
    financial_year: str
    total_potential_annual_savings_paise: int
    monthly_income_paise: int
    monthly_expenses_paise: int
    monthly_surplus_paise: int
    savings_rate_pct: float
    emergency_runway_months: float
    recommendations: tuple[SavingsRecommendation, ...]
    scrubbed_prompt_dossier: str
    pii_redactions: int

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["recommendations"] = [r.to_dict() for r in self.recommendations]
        return d


def build_zero_pii_dossier(
    bundle: CFOIntelligenceBundle,
    tax_report: StatutoryTaxReport,
    recommendations: list[SavingsRecommendation],
    monthly_income_paise: int,
    monthly_expenses_paise: int,
    savings_rate_pct: float,
    emergency_runway_months: float,
) -> tuple[str, int]:
    """Build a crisp Markdown dossier scrubbed of all PII, ready to paste into any AI chat."""
    nw = bundle.net_worth
    total_assets = int(nw.get("totalAssetsPaise", 0))
    total_liab = int(nw.get("liabilitiesPaise", 0))
    liquid_cash = int(nw.get("liquidBalancePaise", 0))
    post_tax_nw = total_assets - total_liab - tax_report.accrued_tax_provision_paise

    lines = [
        "You are an objective Indian Personal Finance & Tax Coach. Analyze my verified, anonymized FinPilot financial snapshot and suggest practical ways to save more money and optimize taxes. Do NOT invent guaranteed returns.",
        "",
        f"## Snapshot ({tax_report.financial_year} — {tax_report.tax_year_label})",
        f"- Total Assets: {_fmt_inr(total_assets)} | Total Liabilities: {_fmt_inr(total_liab)} | Tax Provision: {_fmt_inr(tax_report.accrued_tax_provision_paise)}",
        f"- Post-Tax Net Worth: {_fmt_inr(post_tax_nw)} | Liquid Cash: {_fmt_inr(liquid_cash)} ({emergency_runway_months:.1f} months runway)",
        f"- Monthly Income: {_fmt_inr(monthly_income_paise)} | Monthly Expenses: {_fmt_inr(monthly_expenses_paise)} | Savings Rate: {savings_rate_pct:.1f}%",
        f"- Recommended Tax Regime: {tax_report.recommended_regime} (New: {_fmt_inr(tax_report.new_regime.total_tax_paise)} vs Old: {_fmt_inr(tax_report.old_regime.total_tax_paise)}, saves {_fmt_inr(tax_report.tax_savings_paise)})",
        f"- Old Regime Break-Even Deductions: {_fmt_inr(tax_report.breakeven_deductions_paise)}",
        f"- Unused Sec 112A Tax-Free LTCG Quota: {_fmt_inr(tax_report.capital_gains.ltcg_112a_exemption_remaining_paise)}",
        "",
        "## Ranked Opportunities Identified by FinPilot Engine",
    ]
    for i, rec in enumerate(recommendations[:8], start=1):
        lines.append(
            f"{i}. [{rec.pillar} / {rec.priority}] {rec.title} (~{_fmt_inr(rec.annual_savings_paise)}/yr): {rec.summary}"
        )

    lines.extend(
        [
            "",
            "## Top Expense Categories (Monthly)",
        ]
    )
    for cat in (bundle.category_summary.get("expenseCategories") or [])[:6]:
        lines.append(f"- {cat.get('categoryName', 'Category')}: {_fmt_inr(int(cat.get('totalAmountPaise', 0)))}")

    lines.extend(
        [
            "",
            "Please give me a prioritized 90-day money-saving plan using ONLY the exact numbers above, and highlight any trade-offs or risks.",
        ]
    )

    raw_dossier = "\n".join(lines)
    redacted = PIIScrubber().scrub(raw_dossier)
    return redacted.scrubbed_text, redacted.total_redactions


class SavingsOptimizer:
    """Deterministic 6-Pillar Money-Saving Optimizer (Zero LLM, Zero API Keys required)."""

    def build_plan(self, bundle: CFOIntelligenceBundle, tax_report: StatutoryTaxReport) -> SavingsPlan:
        recs: list[SavingsRecommendation] = []
        inc, exp = extract_cash_flow_totals(bundle.cash_flow)
        surplus = inc - exp
        savings_rate = round((surplus / inc) * 100.0, 2) if inc > 0 else 0.0
        liquid_cash = int(bundle.net_worth.get("liquidBalancePaise", 0))
        baseline_monthly_exp = max(exp, rupees(1))
        runway_months = round(liquid_cash / baseline_monthly_exp, 2)

        # 1. SAVE — Over-budget categories from Vignesh's /api/budgets?progress=true
        budget_items = bundle.budget_progress.get("items") or []
        for item in budget_items:
            budgeted = int(item.get("budgetedPaise", 0))
            actual = int(item.get("actualSpentPaise", 0))
            if budgeted > 0 and actual > budgeted:
                over_monthly = actual - budgeted
                over_annual = over_monthly * 12
                cat_name = str(item.get("categoryName", "Expense Category"))
                util = float(item.get("utilizationPercentage", (actual / budgeted) * 100.0))
                recs.append(
                    SavingsRecommendation(
                        rec_id=f"save_overbudget_{str(item.get('categoryId', cat_name)).lower().replace(' ', '_')}",
                        pillar="SAVE",
                        priority="HIGH" if util >= 125 else "MEDIUM",
                        title=f"Trim {cat_name} Overspend ({util:.0f}% of budget)",
                        summary=(
                            f"Spent {_fmt_inr(actual)} vs {_fmt_inr(budgeted)} budget this month "
                            f"(+{_fmt_inr(over_monthly)}/mo, {_fmt_inr(over_annual)}/yr)."
                        ),
                        annual_savings_paise=over_annual,
                        action_steps=(
                            f"Cap {cat_name} back to {_fmt_inr(budgeted)}/month.",
                            "Enable weekly mid-month alerts when utilization crosses 70%.",
                        ),
                        cfo_7part_card={
                            "what": f"Reduce monthly {cat_name} spend by {_fmt_inr(over_monthly)}.",
                            "why": f"Category is running at {util:.0f}% of your planned envelope.",
                            "data": f"Actual {_fmt_inr(actual)} vs budget {_fmt_inr(budgeted)}.",
                            "assumptions": "Annualized assuming current month pace continues.",
                            "estimated_impact": f"Frees ~{_fmt_inr(over_annual)}/year in cash flow.",
                            "risks": "Lifestyle adjustment required; re-baseline if budget is outdated.",
                            "tax_rules": "Personal discretionary expense (non-deductible).",
                        },
                    )
                )

        # 2. SAVE — Recurring subscription audit
        monthly_subs = compute_monthly_subscription_burn_paise(bundle.subscriptions)
        if monthly_subs > 0:
            annual_subs = monthly_subs * 12
            # Conservative 25% trim target (unused/overlapping services)
            trim_annual = round(annual_subs * 0.25)
            active_names = [
                str(s.get("name", ""))
                for s in (bundle.subscriptions.get("items") or [])
                if str(s.get("status", "ACTIVE")).upper() == "ACTIVE" and s.get("name")
            ]
            names_text = ", ".join(active_names[:4]) or "recurring services"
            recs.append(
                SavingsRecommendation(
                    rec_id="save_subscriptions_audit",
                    pillar="SAVE",
                    priority="MEDIUM" if monthly_subs >= rupees(2_000) else "INFO",
                    title=f"Audit Recurring Subscriptions ({_fmt_inr(annual_subs)}/yr)",
                    summary=(
                        f"Active subscriptions ({names_text}) cost {_fmt_inr(monthly_subs)}/mo. "
                        f"Trimming 25% of unused plans saves {_fmt_inr(trim_annual)}/yr."
                    ),
                    annual_savings_paise=trim_annual,
                    action_steps=(
                        "Cancel or downgrade any plan unused in the last 30 days.",
                        "Switch frequently used services from monthly to annual billing.",
                    ),
                    cfo_7part_card={
                        "what": f"Audit and trim ~25% of {_fmt_inr(monthly_subs)}/mo subscription spend.",
                        "why": "Small recurring charges quietly compound into large annual leaks.",
                        "data": f"Active items: {names_text}; annualized {_fmt_inr(annual_subs)}.",
                        "assumptions": "Assumes 25% of recurring spend is low-utility or overlapping.",
                        "estimated_impact": f"~{_fmt_inr(trim_annual)}/year saved without cutting essentials.",
                        "risks": "Verify annual-plan cancellation locks before switching.",
                        "tax_rules": "Personal recurring expenses (non-deductible).",
                    },
                )
            )

        # 3. PROTECT / INVEST — 6-Month Emergency Fund vs Idle Cash Deployment
        target_reserve = exp * 6 if exp > 0 else 0
        if exp > 0 and liquid_cash < target_reserve:
            gap = target_reserve - liquid_cash
            recs.append(
                SavingsRecommendation(
                    rec_id="protect_emergency_fund",
                    pillar="PROTECT",
                    priority="HIGH",
                    title=f"Build 6-Month Emergency Fund ({runway_months:.1f} mo runway)",
                    summary=(
                        f"Liquid cash ({_fmt_inr(liquid_cash)}) is {_fmt_inr(gap)} short of the "
                        f"6-month safety target ({_fmt_inr(target_reserve)})."
                    ),
                    annual_savings_paise=0,
                    action_steps=(
                        f"Auto-transfer surplus cash each month until liquid reserve hits {_fmt_inr(target_reserve)}.",
                        "Keep reserve in sweep-in FD or high-liquidity savings/liquid fund.",
                    ),
                    cfo_7part_card={
                        "what": f"Top up liquid emergency reserve by {_fmt_inr(gap)}.",
                        "why": "Prevents forced high-interest borrowing or selling equities in a downturn.",
                        "data": f"Liquid cash {_fmt_inr(liquid_cash)}; monthly burn {_fmt_inr(exp)}.",
                        "assumptions": "Standard 6-month living expense buffer.",
                        "estimated_impact": "Eliminates distress debt risk during income interruptions.",
                        "risks": "Slightly lower yield than long-term equities (intentional safety trade-off).",
                        "tax_rules": "Savings interest u/s 80TTA/80TTB (Old Regime); FD TDS u/s 194A.",
                    },
                )
            )
        elif exp > 0 and liquid_cash > target_reserve + rupees(50_000):
            idle_excess = liquid_cash - target_reserve
            extra_yield = round(idle_excess * 0.04)  # ~7% FD/liquid vs ~3% savings
            recs.append(
                SavingsRecommendation(
                    rec_id="invest_idle_cash",
                    pillar="INVEST",
                    priority="MEDIUM",
                    title=f"Deploy {_fmt_inr(idle_excess)} Idle Cash Above 6-Mo Reserve",
                    summary=(
                        f"Excess cash above your 6-month buffer ({_fmt_inr(target_reserve)}) earns low savings yield. "
                        f"Moving it to 7% FD/liquid fund adds ~{_fmt_inr(extra_yield)}/yr."
                    ),
                    annual_savings_paise=extra_yield,
                    action_steps=(
                        f"Keep {_fmt_inr(target_reserve)} liquid; shift {_fmt_inr(idle_excess)} to short-term FD or index SIP.",
                    ),
                    cfo_7part_card={
                        "what": f"Redeploy {_fmt_inr(idle_excess)} idle cash above 6-month buffer.",
                        "why": "Beats typical ~3% savings-account drag while preserving safety net.",
                        "data": f"Liquid cash {_fmt_inr(liquid_cash)} vs 6-mo target {_fmt_inr(target_reserve)}.",
                        "assumptions": "Illustrates +4% pre-tax yield spread (7% vs 3%).",
                        "estimated_impact": f"~{_fmt_inr(extra_yield)}/year incremental pre-tax interest.",
                        "risks": "Pre-closure penalty on term FDs or NAV fluctuation on funds.",
                        "tax_rules": "Interest taxed at slab rate; Sec 194A 10% TDS above threshold.",
                    },
                )
            )

        # 4. REDUCE_DEBT — High-APR Loan vs Post-Tax FD Arbitrage
        loans = bundle.loans_overview.get("loans", []) or []
        deposits = bundle.deposits_overview.get("deposits", []) or []
        high_apr = [
            l for l in loans
            if int(l.get("interestRateBps", 0)) >= 1100 and int(l.get("currentOutstandingPrincipalPaise", 0)) > 0
        ]
        if high_apr:
            top_loan = max(high_apr, key=lambda x: int(x.get("interestRateBps", 0)))
            loan_rate = int(top_loan.get("interestRateBps", 0)) / 100.0
            fd_rate = (int(deposits[0].get("interestRateBps", 700)) / 100.0) if deposits else 7.0
            post_tax_fd = round(fd_rate * 0.70, 2)
            deploy = (
                min(int(top_loan.get("currentOutstandingPrincipalPaise", 0)), int(deposits[0].get("principalPaise", 0)))
                if deposits
                else min(int(top_loan.get("currentOutstandingPrincipalPaise", 0)), liquid_cash)
            )
            spread_bps = max(0, round((loan_rate - post_tax_fd) * 100))
            annual_saved = round(deploy * spread_bps / 10000.0)
            if annual_saved > 0:
                recs.append(
                    SavingsRecommendation(
                        rec_id="debt_high_apr_prepay",
                        pillar="REDUCE_DEBT",
                        priority="HIGH",
                        title=f"Prepay {top_loan.get('name', 'High-APR Loan')} ({loan_rate:.2f}%)",
                        summary=(
                            f"Using {_fmt_inr(deploy)} against a {loan_rate:.2f}% loan vs ~{post_tax_fd:.2f}% post-tax FD "
                            f"saves ~{_fmt_inr(annual_saved)}/yr guaranteed."
                        ),
                        annual_savings_paise=annual_saved,
                        action_steps=(
                            f"Check prepayment penalty terms on {top_loan.get('name', 'loan')}.",
                            f"Apply {_fmt_inr(deploy)} lump sum directly toward principal reduction.",
                        ),
                        cfo_7part_card={
                            "what": f"Prepay {_fmt_inr(deploy)} on {top_loan.get('name')}.",
                            "why": f"{loan_rate:.2f}% borrowing cost far exceeds {post_tax_fd:.2f}% post-tax FD yield.",
                            "data": f"Outstanding {_fmt_inr(int(top_loan.get('currentOutstandingPrincipalPaise', 0)))}.",
                            "assumptions": "Assumes 30% tax slab on FD interest and zero prepayment penalty.",
                            "estimated_impact": f"~{_fmt_inr(annual_saved)}/year guaranteed net interest saved.",
                            "risks": "Do not drain emergency reserve below 6 months.",
                            "tax_rules": "Personal loan interest is generally non-deductible.",
                        },
                    )
                )

        # 5. OPTIMIZE_TAX — LTCG 112A Quota, 80C / 80CCD(1B) Headroom & Advance Tax
        rem_112a = tax_report.capital_gains.ltcg_112a_exemption_remaining_paise
        if rem_112a > 0:
            saved_112a = round(rem_112a * 0.125)
            recs.append(
                SavingsRecommendation(
                    rec_id="tax_ltcg_112a_quota",
                    pillar="OPTIMIZE_TAX",
                    priority="MEDIUM",
                    title=f"Harvest {_fmt_inr(rem_112a)} Tax-Free LTCG (Sec 112A)",
                    summary=f"Book eligible long-term equity gains before March 31 to save up to {_fmt_inr(saved_112a)} in 12.5% tax.",
                    annual_savings_paise=saved_112a,
                    action_steps=(
                        "Review open equity/MF lots held >= 365 days with unrealized gains.",
                        "Sell and optionally re-buy up to the remaining ₹1,25,000 limit.",
                    ),
                    cfo_7part_card={
                        "what": f"Harvest up to {_fmt_inr(rem_112a)} of LTCG this FY.",
                        "why": "Annual ₹1,25,000 Sec 112A exemption does not carry forward.",
                        "data": f"Used {_fmt_inr(tax_report.capital_gains.ltcg_112a_exemption_used_paise)} of ₹1,25,000.",
                        "assumptions": "Excludes nominal STT/brokerage charges.",
                        "estimated_impact": f"Up to {_fmt_inr(saved_112a)} future tax eliminated.",
                        "risks": "Short intraday price drift during sell/rebuy.",
                        "tax_rules": "Section 112A (Act 2025: Section 198).",
                    },
                )
            )

        if tax_report.recommended_regime == "OLD":
            gap_80c = max(0, rupees(150_000) - tax_report.deductions_breakdown_old_paise.get("sec_80c", 0))
            gap_nps = max(0, rupees(50_000) - tax_report.deductions_breakdown_old_paise.get("sec_80ccd1b", 0))
            if gap_80c > 0:
                saved = round(gap_80c * 0.30)
                recs.append(
                    SavingsRecommendation(
                        rec_id="tax_80c_headroom",
                        pillar="OPTIMIZE_TAX",
                        priority="MEDIUM",
                        title=f"Fill {_fmt_inr(gap_80c)} Sec 80C Deduction Gap",
                        summary=f"Under Old Regime, claiming remaining 80C limit saves up to {_fmt_inr(saved)} (at 30% slab).",
                        annual_savings_paise=saved,
                        action_steps=("Consider ELSS (3-yr lock-in), PPF, or EPF/VPF top-up.",),
                        cfo_7part_card={
                            "what": f"Invest remaining {_fmt_inr(gap_80c)} in 80C-eligible instruments.",
                            "why": "Old Regime is currently optimal for your deduction profile.",
                            "data": f"Claimed {_fmt_inr(tax_report.deductions_breakdown_old_paise.get('sec_80c', 0))} of ₹1,50,000.",
                            "assumptions": "Illustrated at 30% marginal tax slab.",
                            "estimated_impact": f"Up to {_fmt_inr(saved)}/yr tax saved.",
                            "risks": "Statutory lock-in periods apply (ELSS 3 yrs, PPF 15 yrs).",
                            "tax_rules": "Section 80C (Act 2025: Section 123).",
                        },
                    )
                )
            if gap_nps > 0:
                saved = round(gap_nps * 0.30)
                recs.append(
                    SavingsRecommendation(
                        rec_id="tax_nps_80ccd1b",
                        pillar="OPTIMIZE_TAX",
                        priority="INFO",
                        title=f"Claim Extra {_fmt_inr(gap_nps)} NPS Deduction (80CCD(1B))",
                        summary=f"Additional NPS Tier-I contribution above 80C saves up to {_fmt_inr(saved)} (at 30% slab).",
                        annual_savings_paise=saved,
                        action_steps=("Contribute to NPS Tier-I before March 31.",),
                        cfo_7part_card={
                            "what": f"Contribute up to {_fmt_inr(gap_nps)} to NPS Tier-I.",
                            "why": "Separate ₹50,000 cap over and above Section 80C.",
                            "data": f"Current 80CCD(1B): {_fmt_inr(tax_report.deductions_breakdown_old_paise.get('sec_80ccd1b', 0))}.",
                            "assumptions": "Illustrated at 30% marginal tax slab.",
                            "estimated_impact": f"Up to {_fmt_inr(saved)}/yr tax saved.",
                            "risks": "Locked until retirement (age 60) with partial withdrawal rules.",
                            "tax_rules": "Section 80CCD(1B) (Act 2025: Section 124).",
                        },
                    )
                )

        if tax_report.advance_tax_applicable and tax_report.interest_234b_estimate_paise > 0:
            annual_int_risk = tax_report.interest_234b_estimate_paise * 12
            recs.append(
                SavingsRecommendation(
                    rec_id="tax_advance_tax_penalty",
                    pillar="OPTIMIZE_TAX",
                    priority="HIGH",
                    title="Avoid Sec 234B/234C Advance Tax Penalty Interest",
                    summary=(
                        f"Net tax payable ({_fmt_inr(tax_report.net_tax_payable_paise)}) exceeds ₹10,000. "
                        f"Paying on schedule saves ~{_fmt_inr(tax_report.interest_234b_estimate_paise)}/mo."
                    ),
                    annual_savings_paise=annual_int_risk,
                    action_steps=("Pay quarterly advance tax by Jun 15 / Sep 15 / Dec 15 / Mar 15.",),
                    cfo_7part_card={
                        "what": f"Schedule advance tax installments for {_fmt_inr(tax_report.net_tax_payable_paise)}.",
                        "why": "Avoids statutory 1%/month penalty interest on unpaid assessed tax.",
                        "data": f"Verified TDS credit {_fmt_inr(tax_report.tds_reconciliation.verified_tds_credit_paise)}.",
                        "assumptions": "Assumes full-year delay if left unpaid.",
                        "estimated_impact": f"Avoids ~{_fmt_inr(tax_report.interest_234b_estimate_paise)}/mo penalty.",
                        "risks": "Overpayment awaits refund after ITR processing.",
                        "tax_rules": "Sections 208, 234B & 234C.",
                    },
                )
            )

        # 6. REACH_GOALS — Savings Rate Coaching
        if inc > 0 and savings_rate < 25.0:
            target_monthly = round(inc * 0.25)
            gap_mo = max(0, target_monthly - surplus)
            recs.append(
                SavingsRecommendation(
                    rec_id="goals_savings_rate_boost",
                    pillar="REACH_GOALS",
                    priority="INFO",
                    title=f"Raise Savings Rate ({savings_rate:.1f}% → 25%)",
                    summary=f"Directing an extra {_fmt_inr(gap_mo)}/mo accelerates long-term wealth goals by {_fmt_inr(gap_mo * 12)}/yr.",
                    annual_savings_paise=gap_mo * 12,
                    action_steps=("Automate SIP transfer the day after salary credit (pay yourself first).",),
                    cfo_7part_card={
                        "what": f"Increase monthly savings by {_fmt_inr(gap_mo)}.",
                        "why": "25%+ savings rate compounds resilience and goal timelines.",
                        "data": f"Income {_fmt_inr(inc)}, expenses {_fmt_inr(exp)}, surplus {_fmt_inr(surplus)}.",
                        "assumptions": "Benchmark target of 25% of monthly inflow.",
                        "estimated_impact": f"+{_fmt_inr(gap_mo * 12)}/yr directed to wealth goals.",
                        "risks": "Needs alignment with fixed EMI obligations.",
                        "tax_rules": "Channel into tax-efficient instruments where eligible.",
                    },
                )
            )

        recs.sort(key=lambda r: r.annual_savings_paise, reverse=True)
        total_savings = sum(r.annual_savings_paise for r in recs)
        dossier, pii_count = build_zero_pii_dossier(
            bundle=bundle,
            tax_report=tax_report,
            recommendations=recs,
            monthly_income_paise=inc,
            monthly_expenses_paise=exp,
            savings_rate_pct=savings_rate,
            emergency_runway_months=runway_months,
        )

        return SavingsPlan(
            financial_year=tax_report.financial_year,
            total_potential_annual_savings_paise=total_savings,
            monthly_income_paise=inc,
            monthly_expenses_paise=exp,
            monthly_surplus_paise=surplus,
            savings_rate_pct=savings_rate,
            emergency_runway_months=runway_months,
            recommendations=tuple(recs),
            scrubbed_prompt_dossier=dossier,
            pii_redactions=pii_count,
        )
