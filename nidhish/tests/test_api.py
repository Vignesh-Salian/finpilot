import unittest

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.tax_engine.rules import rupees


class TestPersonalCAAPI(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(create_app(db_path=":memory:"))

    def test_health_and_internal_tax_contracts(self):
        h = self.client.get("/health")
        self.assertEqual(h.status_code, 200)
        self.assertEqual(h.json()["status"], "OK")

        ts = self.client.get("/api/v1/internal/ca/tax-summary")
        self.assertEqual(ts.status_code, 200)
        self.assertIn("recommended_regime", ts.json())

        ld = self.client.get("/api/v1/internal/ca/tax-deductions/loans-deposits")
        self.assertEqual(ld.status_code, 200)
        self.assertIn("deposits", ld.json())

        rs = self.client.get("/api/v1/internal/ca/tax-rules/status")
        self.assertEqual(rs.status_code, 200)
        self.assertIn("80C", rs.json()["section_crosswalk"])

    def test_simulate_impact_and_document_verifier(self):
        sim = self.client.post(
            "/api/v1/internal/ca/simulate-impact",
            json={
                "scenario_type": "REAL_ESTATE_SALE",
                "property_type": "LAND_PLOT",
                "purchase_date": "2022-01-15",
                "sale_date": "2026-09-10",
                "cost_basis_paise": rupees(15_00_000),
                "sale_proceeds_paise": rupees(21_00_000),
                "sec_54ec_bond_paise": rupees(6_00_000),
            },
        )
        self.assertEqual(sim.status_code, 200)
        self.assertEqual(sim.json()["optimal_tax_paise"], 0)

        ver = self.client.post(
            "/api/v1/ca/ingestion/verify-tax-doc",
            json={
                "doc_type": "FORM_16",
                "payload": {
                    "employee_pan": "ABCDE1234F",
                    "employer_tan": "BLRA12345B",
                    "gross_salary_paise": rupees(15_00_000),
                    "total_deductions_paise": rupees(75_000),
                    "taxable_income_paise": rupees(14_25_000),
                    "total_tds_deducted_paise": rupees(97_500),
                },
            },
        )
        self.assertEqual(ver.status_code, 200)
        self.assertEqual(ver.json()["overall_status"], "accept")

    def test_copilot_blocks_secrets_and_propose_rejects_blogs(self):
        bad_chat = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={"question": "My UPI PIN is 1234 check my tax"},
        )
        self.assertEqual(bad_chat.status_code, 400)

        good_chat = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={"question": "Which tax regime saves me more money?"},
        )
        self.assertEqual(good_chat.status_code, 200)
        self.assertEqual(good_chat.json()["question_category"], "STATUTORY_TAX_AND_REGIME")

        blog_prop = self.client.post(
            "/api/v1/ca/rules/propose",
            json={
                "rule_id": "TEST_RULE",
                "rule_type": "LTCG_EXEMPTION",
                "description": "Unverified blog post",
                "financial_year": "FY 2026-27",
                "assessment_year": "AY 2027-28",
                "effective_date": "2026-04-01",
                "value": 20_000_000,
                "unit": "PAISE",
                "source_url": "https://fake-tax-blog.example.com/post",
                "source_document": "Blog",
                "source_publication_date": "2026-03-28",
                "raw_content": "Unverified blog content",
            },
        )
        self.assertEqual(blog_prop.status_code, 200)
        self.assertFalse(blog_prop.json()["validation"]["passed"])

    def test_statement_parser_and_sse_stream(self):
        csv_text = "Date,Narration,Debit,Credit,Balance\n2026-09-01,SALARY NEFT,,100000.00,100000.00\n"
        parsed = self.client.post(
            "/api/v1/ca/ingestion/parse-statement",
            json={"csv_content": csv_text, "account_id": "acc_1"},
        )
        self.assertEqual(parsed.status_code, 200)
        self.assertEqual(len(parsed.json()["transactions"]), 1)

        sse = self.client.post(
            "/api/v1/ca/copilot/stream",
            json={"question": "What is my net worth?"},
        )
        self.assertEqual(sse.status_code, 200)
        self.assertIn("[DONE]", sse.text)

    def test_web_ui_served_at_root(self):
        ui = self.client.get("/")
        self.assertEqual(ui.status_code, 200)
        self.assertIn("FinPilot", ui.text)
        self.assertIn("text/html", ui.headers.get("content-type", ""))
        for token in ("data-theme", "Plus Jakarta Sans", "escapeHtml", "sidebar", "global-privacy-btn", "connect-ai-modal", "Copy Zero-PII Prompt"):
            self.assertIn(token, ui.text)

    def test_savings_plan_dossier_and_local_llm_ssrf_guard(self):
        sp = self.client.get("/api/v1/ca/savings-plan")
        self.assertEqual(sp.status_code, 200)
        self.assertGreater(sp.json()["total_potential_annual_savings_paise"], 0)
        self.assertGreater(len(sp.json()["recommendations"]), 0)

        dos = self.client.get("/api/v1/ca/copilot/dossier")
        self.assertEqual(dos.status_code, 200)
        self.assertIn("FinPilot", dos.json()["dossier"])

        # SSRF block on non-loopback local-llm URL
        bad_llm = self.client.get("/api/v1/ca/copilot/local-llm/status?base_url=https://evil.example.com/v1")
        self.assertEqual(bad_llm.status_code, 400)

        bad_ask = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={"question": "Where can I save money?", "local_llm_url": "https://evil.example.com/v1"},
        )
        self.assertEqual(bad_ask.status_code, 400)


if __name__ == "__main__":
    unittest.main()
