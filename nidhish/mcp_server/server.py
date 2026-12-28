from __future__ import annotations

import json
import os
from typing import Any

from mcp.server.fastmcp import FastMCP

from nidhish.copilot import PersonalCACopilot, ProactiveAlertEngine, SavingsOptimizer
from nidhish.integrations import VigneshCFOClient
from nidhish.rule_updater import VersionedRuleStore
from nidhish.tax_engine.calculator import compare_regimes
from nidhish.tax_engine.capital_gains import quick_capital_gains_estimate
from nidhish.tax_engine.real_estate import compute_property_sale_tax
from nidhish.tax_engine.rules import (
    SECTION_CROSSWALK,
    list_supported_financial_years,
    rupees,
)
from nidhish.tax_engine.statutory_engine import FiveHeadIncomeInput, compute_full_statutory_tax


def create_mcp_server(db_path: str = ":memory:") -> FastMCP:
    """Create a read-only, PII-safe FinPilot Personal CA MCP Server."""
    mcp = FastMCP("finpilot-personal-ca")
    store = VersionedRuleStore(db_path=db_path)
    cfo_client = VigneshCFOClient()
    copilot = PersonalCACopilot(cfo_client=cfo_client)
    alerts_engine = ProactiveAlertEngine()
    savings_optimizer = SavingsOptimizer()

    @mcp.tool()
    def finpilot_compare_tax_regimes(
        gross_income_rupees: int,
        old_regime_deductions_rupees: int = 0,
        is_salaried: bool = True,
        financial_year: str = "FY 2026-27",
    ) -> dict[str, Any]:
        """Compare Old vs New Tax Regime deterministically (integer paise math)."""
        res = compare_regimes(
            gross_income_paise=rupees(gross_income_rupees),
            old_regime_deductions_paise=rupees(old_regime_deductions_rupees),
            is_salaried=is_salaried,
            financial_year=financial_year,
        )
        return {
            "financial_year": res.financial_year,
            "source_citation": res.source_citation,
            "recommended_regime": res.recommended_regime,
            "tax_savings_rupees": res.tax_savings_paise / 100,
            "new_regime_tax_rupees": res.new_regime.total_tax_paise / 100,
            "old_regime_tax_rupees": res.old_regime.total_tax_paise / 100,
        }

    @mcp.tool()
    def finpilot_full_tax_summary(
        salary_gross_rupees: int = 1_800_000,
        deduction_80c_rupees: int = 150_000,
        deduction_80d_rupees: int = 25_000,
        financial_year: str = "FY 2026-27",
    ) -> dict[str, Any]:
        """Compute full 5-head statutory tax summary linked to Vignesh's CFO telemetry."""
        bundle = cfo_client.fetch_intelligence_bundle(allow_demo_fallback=True)
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(
                salary_gross_paise=rupees(salary_gross_rupees),
                deduction_80c_other_paise=rupees(deduction_80c_rupees),
                deduction_80d_self_paise=rupees(deduction_80d_rupees),
            ),
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
        )
        return {"data_source": bundle.source, **rep.to_dict()}

    @mcp.tool()
    def finpilot_simulate_real_estate_tax(
        property_type: str,
        purchase_date: str,
        sale_date: str,
        cost_basis_rupees: int,
        sale_proceeds_rupees: int,
        sec_54_reinvestment_rupees: int = 0,
        sec_54ec_bonds_rupees: int = 0,
        financial_year: str = "FY 2026-27",
    ) -> dict[str, Any]:
        """Simulate real estate capital gains with dual-method indexation, Sec 54/54EC & 194-IA TDS."""
        from datetime import date

        holding_days = max(0, (date.fromisoformat(sale_date) - date.fromisoformat(purchase_date)).days)
        res = compute_property_sale_tax(
            sale={
                "propertyId": "mcp_sim",
                "propertyName": "Simulated Property",
                "propertyType": property_type,
                "purchaseDate": purchase_date,
                "saleDate": sale_date,
                "holdingDays": holding_days,
                "totalCostBasisPaise": rupees(cost_basis_rupees),
                "grossSaleProceedsPaise": rupees(sale_proceeds_rupees),
                "saleExpensesPaise": 0,
                "improvements": [],
            },
            sec_54_reinvestment_paise=rupees(sec_54_reinvestment_rupees),
            sec_54ec_bond_paise=rupees(sec_54ec_bonds_rupees),
            financial_year=financial_year,
        )
        return res.to_dict()

    @mcp.tool()
    def finpilot_simulate_capital_gains(
        stcg_111a_rupees: int = 0,
        ltcg_112a_rupees: int = 0,
        financial_year: str = "FY 2026-27",
    ) -> dict[str, Any]:
        """Simulate equity/MF STCG (111A @ 20%) and LTCG (112A @ 12.5% above Rs 1.25L)."""
        return quick_capital_gains_estimate(
            stcg_111a_paise=rupees(stcg_111a_rupees),
            ltcg_112a_paise=rupees(ltcg_112a_rupees),
            financial_year=financial_year,
        ).to_dict()

    @mcp.tool()
    def finpilot_proactive_tax_alerts(
        salary_gross_rupees: int = 1_800_000,
        financial_year: str = "FY 2026-27",
    ) -> list[dict[str, Any]]:
        """Return proactive FD-vs-loan arbitrage, LTCG harvesting, and advance tax alerts."""
        bundle = cfo_client.fetch_intelligence_bundle(allow_demo_fallback=True)
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(salary_gross_rupees)),
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
        )
        return [a.to_dict() for a in alerts_engine.evaluate(bundle, rep)]

    @mcp.tool()
    def finpilot_ask_personal_ca(question: str, financial_year: str = "FY 2026-27") -> dict[str, Any]:
        """Ask the grounded Zero-PII Personal CA Copilot any of the 11 core financial questions."""
        return copilot.ask(question, financial_year=financial_year).to_dict()

    @mcp.tool()
    def finpilot_get_active_tax_rules() -> dict[str, Any]:
        """Get supported financial years, active rule versions & 1961->2025 section crosswalk."""
        return {
            "supported_financial_years": list_supported_financial_years(),
            "active_rules": [r.to_dict() for r in store.list_rules()],
            "section_crosswalk": SECTION_CROSSWALK,
        }

    @mcp.tool()
    def finpilot_get_savings_plan(
        salary_gross_rupees: int = 1_800_000,
        financial_year: str = "FY 2026-27",
    ) -> dict[str, Any]:
        """Get ranked 6-Pillar Money-Saving Plan across budgets, subscriptions, debt, emergency fund & taxes."""
        bundle = cfo_client.fetch_intelligence_bundle(allow_demo_fallback=True)
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(salary_gross_rupees)),
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
            portfolio_overview=bundle.portfolio_overview,
        )
        return savings_optimizer.build_plan(bundle, rep).to_dict()

    @mcp.tool()
    def finpilot_get_scrubbed_dossier(
        salary_gross_rupees: int = 1_800_000,
        financial_year: str = "FY 2026-27",
    ) -> str:
        """Return a Zero-PII anonymized financial dossier ready for any AI assistant (no keys needed)."""
        bundle = cfo_client.fetch_intelligence_bundle(allow_demo_fallback=True)
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(salary_gross_rupees)),
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
            financial_year=financial_year,
            portfolio_overview=bundle.portfolio_overview,
        )
        return savings_optimizer.build_plan(bundle, rep).scrubbed_prompt_dossier

    @mcp.resource("finpilot://tax-rules/status")
    def tax_rules_status_resource() -> str:
        return json.dumps(
            {
                "supported_financial_years": list_supported_financial_years(),
                "active_rules_count": len(store.list_rules()),
                "active_rules": [r.to_dict() for r in store.list_rules()],
            },
            indent=2,
        )

    @mcp.resource("finpilot://audit-log/recent")
    def audit_log_recent_resource() -> str:
        return json.dumps([r.to_dict() for r in store.get_audit_log(limit=25)], indent=2)

    return mcp


def main() -> None:
    db_path = os.getenv("FINPILOT_RULES_DB_PATH", ":memory:")
    server = create_mcp_server(db_path=db_path)
    server.run()


if __name__ == "__main__":
    main()
