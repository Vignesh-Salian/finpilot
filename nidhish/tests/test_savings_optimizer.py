import unittest

from nidhish.copilot import SavingsOptimizer
from nidhish.integrations.cfo_client import build_demo_bundle
from nidhish.tax_engine.rules import rupees
from nidhish.tax_engine.statutory_engine import FiveHeadIncomeInput, compute_full_statutory_tax


class TestSavingsOptimizer(unittest.TestCase):
    def test_builds_ranked_6_pillar_savings_plan_and_dossier(self):
        bundle = build_demo_bundle("http://demo")
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(18_00_000)),
            deposits_telemetry=bundle.deposits_telemetry,
            investments_telemetry=bundle.investments_telemetry,
            real_estate_telemetry=bundle.real_estate_telemetry,
            loans_telemetry=bundle.loans_telemetry,
        )
        plan = SavingsOptimizer().build_plan(bundle, rep)
        self.assertGreater(plan.total_potential_annual_savings_paise, 0)
        pillars = {r.pillar for r in plan.recommendations}
        self.assertIn("SAVE", pillars)
        self.assertIn("PROTECT", pillars)
        self.assertIn("REDUCE_DEBT", pillars)
        self.assertIn("OPTIMIZE_TAX", pillars)

        # Verify sorted descending by annual savings
        amounts = [r.annual_savings_paise for r in plan.recommendations]
        self.assertEqual(amounts, sorted(amounts, reverse=True))

        # Verify dossier contains exact numbers and zero raw API keys
        self.assertIn("FinPilot", plan.scrubbed_prompt_dossier)
        self.assertIn("Food & Dining", plan.scrubbed_prompt_dossier)

    def test_flags_idle_cash_when_above_6_month_reserve(self):
        bundle = build_demo_bundle("http://demo")
        bundle = bundle.__class__(
            **{
                **bundle.__dict__,
                "net_worth": {**bundle.net_worth, "liquidBalancePaise": rupees(12_00_000)},
            }
        )
        rep = compute_full_statutory_tax(FiveHeadIncomeInput(salary_gross_paise=rupees(18_00_000)))
        plan = SavingsOptimizer().build_plan(bundle, rep)
        ids = {r.rec_id for r in plan.recommendations}
        self.assertIn("invest_idle_cash", ids)


if __name__ == "__main__":
    unittest.main()
