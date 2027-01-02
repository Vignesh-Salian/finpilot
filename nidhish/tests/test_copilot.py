import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.config import load_env
from nidhish.copilot import FreeLLMRouter, LLMRouterConfig, PersonalCACopilot, ProactiveAlertEngine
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

    def test_load_env_respects_existing_vars_and_quotes(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            env_file = Path(tmpdir) / ".env"
            env_file.write_text(
                "\n".join(
                    [
                        "# comment line",
                        "",
                        "FINPILOT_TEST_UNQUOTED = hello ",
                        'FINPILOT_TEST_DQUOTED="world value"',
                        "FINPILOT_TEST_SQUOTED='single value'",
                        "export FINPILOT_TEST_EXPORT=exported",
                        "FINPILOT_TEST_EXISTING=from_file",
                    ]
                ),
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"FINPILOT_TEST_EXISTING": "already_set"}, clear=False):
                for k in (
                    "FINPILOT_TEST_UNQUOTED",
                    "FINPILOT_TEST_DQUOTED",
                    "FINPILOT_TEST_SQUOTED",
                    "FINPILOT_TEST_EXPORT",
                ):
                    os.environ.pop(k, None)
                loaded = load_env(env_file)
                self.assertEqual(loaded, env_file)
                self.assertEqual(os.environ["FINPILOT_TEST_UNQUOTED"], "hello")
                self.assertEqual(os.environ["FINPILOT_TEST_DQUOTED"], "world value")
                self.assertEqual(os.environ["FINPILOT_TEST_SQUOTED"], "single value")
                self.assertEqual(os.environ["FINPILOT_TEST_EXPORT"], "exported")
                self.assertEqual(os.environ["FINPILOT_TEST_EXISTING"], "already_set")

    def test_load_env_merges_nidhish_and_root_env_precedence(self):
        import nidhish.config as cfg_mod

        with tempfile.TemporaryDirectory() as tmpdir:
            root_dir = Path(tmpdir)
            pkg_dir = root_dir / "nidhish"
            pkg_dir.mkdir()
            fake_config_file = pkg_dir / "config.py"
            fake_config_file.write_text("# stub", encoding="utf-8")
            (pkg_dir / ".env").write_text("FINPILOT_MERGE_SHARED=from_nidhish\nFINPILOT_MERGE_ONLY_N=yes\n", encoding="utf-8")
            (root_dir / ".env").write_text("FINPILOT_MERGE_SHARED=from_root\nFINPILOT_MERGE_ONLY_R=yes\n", encoding="utf-8")

            with patch.object(cfg_mod, "__file__", str(fake_config_file)):
                with patch.dict(os.environ, {}, clear=False):
                    for k in ("FINPILOT_MERGE_SHARED", "FINPILOT_MERGE_ONLY_N", "FINPILOT_MERGE_ONLY_R"):
                        os.environ.pop(k, None)
                    loaded = cfg_mod.load_env()
                    self.assertEqual(loaded, (pkg_dir / ".env").resolve())
                    self.assertEqual(os.environ["FINPILOT_MERGE_SHARED"], "from_nidhish")
                    self.assertEqual(os.environ["FINPILOT_MERGE_ONLY_N"], "yes")
                    self.assertEqual(os.environ["FINPILOT_MERGE_ONLY_R"], "yes")

    def test_llm_router_config_strips_whitespace(self):
        with patch.dict(
            os.environ,
            {
                "FINPILOT_LLM_PROVIDER": "  groq  ",
                "GROQ_API_KEY": "  gsk_secret_whitespace_12345  ",
                "GROQ_MODEL": "  llama-3.3-70b-versatile  ",
            },
            clear=False,
        ):
            cfg = LLMRouterConfig.from_env()
            self.assertEqual(cfg.provider, "groq")
            self.assertEqual(cfg.api_key, "gsk_secret_whitespace_12345")
            self.assertEqual(cfg.model, "llama-3.3-70b-versatile")

    def test_llm_router_logs_sanitized_warning_on_fallback(self):
        secret = "gsk_super_secret_token_987654"
        cfg = LLMRouterConfig(
            provider="groq",
            model="llama-3.3-70b-versatile",
            base_url="https://api.groq.com/openai/v1",
            api_key=secret,
        )
        router = FreeLLMRouter(config=cfg)
        with patch("openai.OpenAI", side_effect=RuntimeError(f"auth failed for {secret}")):
            with self.assertLogs("nidhish.copilot.llm_router", level="WARNING") as cm:
                text, label = router.synthesize_chat(
                    messages=[{"role": "user", "content": "hi"}],
                    fallback_text="safe fallback",
                )
        self.assertEqual(text, "safe fallback")
        self.assertEqual(label, "deterministic_fallback")
        joined_logs = "\n".join(cm.output)
        self.assertNotIn(secret, joined_logs)
        self.assertIn("[REDACTED]", joined_logs)
        self.assertIn("RuntimeError", joined_logs)

    def test_where_is_all_my_money_routes_to_net_worth(self):
        res_nw = self.copilot.ask("where is all my money", bundle=self.bundle)
        self.assertEqual(res_nw.question_category, "BALANCE_SHEET_AND_NET_WORTH")
        self.assertTrue(any(w["type"] == "metric_grid" for w in res_nw.widgets))

        res_save = self.copilot.ask("Where can I save money this year?", bundle=self.bundle)
        self.assertEqual(res_save.question_category, "SAVINGS_OPTIMIZER_6_PILLARS")

    def test_health_exposes_llm_active_and_model(self):
        client = TestClient(create_app(db_path=":memory:"))
        resp = client.get("/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn("llm_active", data)
        self.assertIn("llm_model", data)
        self.assertIsInstance(data["llm_active"], bool)
        self.assertIsInstance(data["llm_model"], str)


if __name__ == "__main__":
    unittest.main()
