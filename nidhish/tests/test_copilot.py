import unittest

from nidhish.copilot import PersonalCACopilot, ProactiveAlertEngine
from nidhish.integrations.cfo_client import build_demo_bundle
from nidhish.security import ProhibitedCredentialError
from nidhish.tax_engine.rules import rupees
from nidhish.tax_engine.statutory_engine import FiveHeadIncomeInput, compute_full_statutory_tax


class TestCopilot(unittest.TestCase):
    def setUp(self) -> None:
        self.bundle = build_demo_bundle("http://demo")
        self.copilot = PersonalCACopilot()

    def test_answers_property_54ec_question_with_7part_card(self):
        res = self.copilot.ask(
            "How much capital gains tax if I sell my plot for 21L and save via 54EC? My PAN is ABCDE1234F",
            bundle=self.bundle,
        )
        self.assertEqual(res.question_category, "REAL_ESTATE_CAPITAL_GAINS")
        self.assertEqual(res.pii_redactions, 1)
        self.assertIsNotNone(res.cfo_7part_card)
        for key in ("what", "why", "data", "assumptions", "estimated_impact", "risks", "tax_rules"):
            self.assertIn(key, res.cfo_7part_card)
        self.assertIn("Chartered Accountant", res.disclaimer)

    def test_answers_regime_and_net_worth_questions(self):
        r_tax = self.copilot.ask("Which tax regime is better for me, old or new?", bundle=self.bundle)
        self.assertEqual(r_tax.question_category, "STATUTORY_TAX_AND_REGIME")
        self.assertTrue(any(w["type"] == "comparison_bars" for w in r_tax.widgets))

        r_nw = self.copilot.ask("What is my true net worth today?", bundle=self.bundle)
        self.assertEqual(r_nw.question_category, "BALANCE_SHEET_AND_NET_WORTH")

    def test_blocks_prohibited_secrets_in_chat(self):
        with self.assertRaises(ProhibitedCredentialError):
            self.copilot.ask("Check my tax, my UPI PIN is 4321", bundle=self.bundle)

    def test_proactive_alert_engine_finds_arbitrage_and_ltcg_quota(self):
        inp = FiveHeadIncomeInput(salary_gross_paise=rupees(18_00_000))
        rep = compute_full_statutory_tax(
            inp,
            deposits_telemetry=self.bundle.deposits_telemetry,
            investments_telemetry=self.bundle.investments_telemetry,
            real_estate_telemetry=self.bundle.real_estate_telemetry,
            loans_telemetry=self.bundle.loans_telemetry,
        )
        alerts = ProactiveAlertEngine().evaluate(self.bundle, rep)
        ids = {a.alert_id for a in alerts}
        self.assertIn("alert_fd_loan_arbitrage", ids)
        self.assertIn("alert_ltcg_112a_harvest", ids)

    def test_savings_intent_and_loopback_ssrf_guard(self):
        res = self.copilot.ask(
            "Where can I save money this year?",
            bundle=self.bundle,
            history=[{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello"}],
        )
        self.assertEqual(res.question_category, "SAVINGS_OPTIMIZER_6_PILLARS")
        self.assertTrue(any(w["type"] == "savings_plan" for w in res.widgets))
        self.assertIn("Food & Dining", res.scrubbed_prompt_sent)

        # Non-loopback URL MUST be rejected (prevents SSRF)
        with self.assertRaises(ValueError):
            self.copilot.ask(
                "Where can I save money?",
                bundle=self.bundle,
                local_llm_url="https://evil.example.com/v1",
            )

    def test_casual_and_unmatched_inputs_do_not_dump_ltcg_cards(self):
        cases = [
            ("hi", "GENERAL_CHAT"),
            ("i am feeling sleepy now", "GENERAL_CHAT"),
            ("let me sleep", "GENERAL_CHAT"),
            ("thanks", "GENERAL_CHAT"),
            ("random unrelated text", "OUT_OF_SCOPE"),
        ]
        for prompt, expected_cat in cases:
            res = self.copilot.ask(prompt, bundle=self.bundle)
            self.assertEqual(res.question_category, expected_cat, msg=f"prompt={prompt!r}")
            self.assertEqual(res.provider_used, "deterministic")
            self.assertIsNone(res.cfo_7part_card, msg=f"Unexpected 7-part card for {prompt!r}")
            self.assertEqual(res.widgets, [], msg=f"Unexpected widgets for {prompt!r}")
            self.assertEqual(res.citations, [], msg=f"Unexpected citations for {prompt!r}")
            low = res.answer.lower()
            self.assertNotIn("112a", low, msg=f"Leaked Sec 112A fallback for {prompt!r}")
            self.assertNotIn("ltcg", low, msg=f"Leaked LTCG fallback for {prompt!r}")
            self.assertNotIn("harvest", low, msg=f"Leaked harvest fallback for {prompt!r}")
            self.assertIn("connect ai", low)

    def test_all_11_deterministic_financial_prompts_still_route_cleanly(self):
        expected = [
            ("What is my true post-tax net worth today?", "BALANCE_SHEET_AND_NET_WORTH"),
            ("Which tax regime is better for me, old or new?", "STATUTORY_TAX_AND_REGIME"),
            ("Where can I save money this year?", "SAVINGS_OPTIMIZER_6_PILLARS"),
            ("If I bought at 30L and sell my plot for 80L with 54EC bonds, how much tax?", "REAL_ESTATE_CAPITAL_GAINS"),
            ("Should I prepay my high-interest loan or keep my FD?", "PREPAY_VS_INVEST_AND_DEBT"),
            ("What are my biggest spending leaks and subscriptions?", "CASH_FLOW_AND_LEAKS"),
            ("How much advance tax do I owe this quarter to avoid 234B interest?", "STATUTORY_TAX_AND_REGIME"),
            ("Do I have any TDS mismatch between Form 16, 26AS, and AIS?", "STATUTORY_TAX_AND_REGIME"),
            ("How much tax-free LTCG under 112A can I harvest before March 31?", "STATUTORY_TAX_AND_REGIME"),
            ("Is my emergency fund runway healthy or do I hold idle cash?", "SAVINGS_OPTIMIZER_6_PILLARS"),
            ("What is the single highest-impact financial move I should make next?", "NEXT_BEST_ACTION"),
        ]
        for prompt, expected_cat in expected:
            res = self.copilot.ask(prompt, bundle=self.bundle)
            self.assertEqual(res.question_category, expected_cat, msg=f"prompt={prompt!r}")


if __name__ == "__main__":
    unittest.main()
