from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from nidhish.integrations.cfo_client import CFOIntelligenceBundle
from nidhish.tax_engine.rules import format_inr, rupees
from nidhish.tax_engine.statutory_engine import StatutoryTaxReport


@dataclass(frozen=True)
class ProactiveAlert:
    alert_id: str
    pillar: str  # "REDUCE_DEBT" | "OPTIMIZE_TAX" | "PROTECT" | "INVEST"
    severity: str  # "HIGH" | "MEDIUM" | "INFO"
    title: str
    summary: str
    estimated_impact_paise: int
    tax_section_ref: str
    cfo_7part_card: dict[str, str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class ProactiveAlertEngine:
    """Scans unified CFO balance sheet + statutory tax report for high-value actions."""

    def evaluate(self, bundle: CFOIntelligenceBundle, tax_report: StatutoryTaxReport) -> list[ProactiveAlert]:
        alerts: list[ProactiveAlert] = []

        # 1. FD vs High-Interest Loan Arbitrage
        loans = bundle.loans_overview.get("loans", [])
        deposits = bundle.deposits_overview.get("deposits", [])
        high_apr_loans = [l for l in loans if int(l.get("interestRateBps", 0)) >= 1100 and int(l.get("currentOutstandingPrincipalPaise", 0)) > 0]
        if high_apr_loans and deposits:
            top_loan = max(high_apr_loans, key=lambda x: int(x.get("interestRateBps", 0)))
            top_dep = deposits[0]
            loan_rate = int(top_loan.get("interestRateBps", 0)) / 100.0
            fd_rate = int(top_dep.get("interestRateBps", 700)) / 100.0
            post_tax_fd = round(fd_rate * 0.7, 2)  # Conservative 30%-slab comparison
            deploy_amt = min(
                int(top_loan.get("currentOutstandingPrincipalPaise", 0)),
                int(top_dep.get("principalPaise", 0)),
            )
            spread_bps = max(0, round((loan_rate - post_tax_fd) * 100))
            annual_gain = round(deploy_amt * spread_bps / 10000.0)
            if annual_gain > 0:
                alerts.append(
                    ProactiveAlert(
                        alert_id="alert_fd_loan_arbitrage",
                        pillar="REDUCE_DEBT",
                        severity="HIGH",
                        title=f"Prepay {top_loan.get('name', 'High-APR Loan')} ({loan_rate:.2f}%) vs {post_tax_fd:.2f}% post-tax FD",
                        summary=(
                            f"Redirecting {format_inr(deploy_amt)} from {top_dep.get('name', 'FD')} to clear "
                            f"{top_loan.get('name', 'debt')} saves ~{format_inr(annual_gain)}/year in guaranteed net interest."
                        ),
                        estimated_impact_paise=annual_gain,
                        tax_section_ref="Section 194A / Other Sources Interest Tax",
                        cfo_7part_card={
                            "what": f"Redirect {format_inr(deploy_amt)} from maturing FD to prepay {top_loan.get('name')}.",
                            "why": f"Loan costs {loan_rate:.2f}% while FD yields ~{post_tax_fd:.2f}% after tax.",
                            "data": f"Loan bal {format_inr(top_loan['currentOutstandingPrincipalPaise'])}, FD {format_inr(top_dep['principalPaise'])}.",
                            "assumptions": "Assumes 30% marginal tax bracket on FD interest and no prepayment penalty.",
                            "estimated_impact": f"~{format_inr(annual_gain)}/year guaranteed interest spread saved.",
                            "risks": "Lower liquid cash buffer if emergency fund drops below 6 months.",
                            "tax_rules": "FD interest taxed at slab rate; Sec 194A 10% TDS applies above threshold.",
                        },
                    )
                )

        # 2. Unused ₹1.25L Tax-Free Sec 112A LTCG Quota
        rem_112a = tax_report.capital_gains.ltcg_112a_exemption_remaining_paise
        if rem_112a > 0:
            max_tax_saved = round(rem_112a * 12.5 / 100.0)
            alerts.append(
                ProactiveAlert(
                    alert_id="alert_ltcg_112a_harvest",
                    pillar="OPTIMIZE_TAX",
                    severity="MEDIUM",
                    title=f"{format_inr(rem_112a)} Tax-Free LTCG Quota Remaining (Sec 112A)",
                    summary=(
                        f"You can harvest up to {format_inr(rem_112a)} in long-term equity gains tax-free before March 31, "
                        f"saving up to {format_inr(max_tax_saved)} in future 12.5% LTCG tax."
                    ),
                    estimated_impact_paise=max_tax_saved,
                    tax_section_ref="Section 112A (Act 2025: Sec 198)",
                    cfo_7part_card={
                        "what": f"Consider selling & rebuying eligible LTCG equity lots up to {format_inr(rem_112a)}.",
                        "why": "Sec 112A ₹1.25L annual exemption resets every year (use-it-or-lose-it).",
                        "data": f"Used {format_inr(tax_report.capital_gains.ltcg_112a_exemption_used_paise)} of ₹1,25,000 limit.",
                        "assumptions": "Excludes nominal STT/brokerage charges and intraday price slippage.",
                        "estimated_impact": f"Up to {format_inr(max_tax_saved)} in deferred LTCG tax permanently eliminated.",
                        "risks": "Minor market movement risk between sell and rebuy.",
                        "tax_rules": "Section 112A — 12.5% LTCG above ₹1,25,000 per FY.",
                    },
                )
            )

        # 3. Advance Tax Shortfall Check
        if tax_report.advance_tax_applicable and tax_report.net_tax_payable_paise > rupees(10_000):
            alerts.append(
                ProactiveAlert(
                    alert_id="alert_advance_tax",
                    pillar="OPTIMIZE_TAX",
                    severity="HIGH",
                    title=f"Advance Tax Due: {format_inr(tax_report.net_tax_payable_paise)} (Avoid Sec 234B/234C Interest)",
                    summary=(
                        f"Projected tax liability after TDS exceeds ₹10,000. Estimated interest if unpaid: "
                        f"{format_inr(tax_report.interest_234b_estimate_paise)} Sec 234B + "
                        f"{format_inr(tax_report.interest_234c_estimate_paise)} Sec 234C."
                    ),
                    estimated_impact_paise=tax_report.interest_234b_estimate_paise + tax_report.interest_234c_estimate_paise,
                    tax_section_ref="Sections 208, 234B & 234C",
                    cfo_7part_card={
                        "what": f"Schedule quarterly advance tax payment covering {format_inr(tax_report.net_tax_payable_paise)}.",
                        "why": "Unpaid assessed tax above ₹10,000 attracts 1%/month statutory interest.",
                        "data": f"Recommended regime: {tax_report.recommended_regime}; verified TDS {format_inr(tax_report.tds_reconciliation.verified_tds_credit_paise)}.",
                        "assumptions": "Based on current-FY realized trades and accrued interest.",
                        "estimated_impact": (
                            f"Avoids ~{format_inr(tax_report.interest_234b_estimate_paise + tax_report.interest_234c_estimate_paise)} "
                            f"one-time Sec 234B/234C interest this FY."
                        ),
                        "risks": "Overpayment results in refund wait; revise estimates each quarter.",
                        "tax_rules": "Quarterly schedule: 15% Jun, 45% Sep, 75% Dec, 100% Mar.",
                    },
                )
            )

        # 4. Old-Regime 80C / 80CCD(1B) Gap
        if tax_report.recommended_regime == "OLD":
            gap_80c = max(0, rupees(150_000) - tax_report.deductions_breakdown_old_paise.get("sec_80c", 0))
            if gap_80c > 0:
                saved = round(gap_80c * 0.30)
                alerts.append(
                    ProactiveAlert(
                        alert_id="alert_80c_gap",
                        pillar="OPTIMIZE_TAX",
                        severity="INFO",
                        title=f"{format_inr(gap_80c)} Unclaimed Section 80C Headroom",
                        summary=f"Maximizing Sec 80C under the Old Regime can save up to {format_inr(saved)} (at 30% slab).",
                        estimated_impact_paise=saved,
                        tax_section_ref="Section 80C (Act 2025: Sec 123)",
                        cfo_7part_card={
                            "what": f"Invest/claim remaining {format_inr(gap_80c)} in PPF, ELSS, or EPF.",
                            "why": "Old Regime is optimal for you; every eligible rupee lowers taxable income.",
                            "data": f"Currently claimed {format_inr(tax_report.deductions_breakdown_old_paise.get('sec_80c', 0))}.",
                            "assumptions": "Illustrated at 30% slab; actual savings match your marginal slab.",
                            "estimated_impact": f"Up to {format_inr(saved)} additional tax reduction.",
                            "risks": "Lock-in periods (3 yrs ELSS, 15 yrs PPF).",
                            "tax_rules": "Section 80C cap ₹1,50,000 under Old Regime only.",
                        },
                    )
                )

        return alerts
