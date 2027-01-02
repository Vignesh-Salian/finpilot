import json
import unittest

import httpx

from nidhish.integrations import VigneshCFOClient
from nidhish.tax_engine.rules import rupees


class TestCFOClient(unittest.TestCase):
    def test_falls_back_gracefully_when_offline(self):
        def failing(_request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("refused")

        client = VigneshCFOClient(transport=httpx.MockTransport(failing))
        bundle = client.fetch_intelligence_bundle(allow_demo_fallback=True)
        self.assertEqual(bundle.source, "demo_fallback")
        self.assertGreater(bundle.net_worth["totalAssetsPaise"], 0)
        self.assertIn("loans", bundle.loans_telemetry)
        self.assertGreater(len(bundle.category_summary.get("expenseCategories", [])), 0)
        self.assertGreater(len(bundle.budget_progress.get("items", [])), 0)

    def test_live_fetch_and_tax_provision_sync(self):
        captured: dict[str, object] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/health":
                return httpx.Response(200, json={"status": "OK"})
            if request.method == "PATCH" and request.url.path == "/api/v1/internal/cfo/tax-provision":
                captured["body"] = json.loads(request.content.decode("utf-8"))
                captured["token"] = request.headers.get("x-finpilot-internal-token")
                return httpx.Response(200, json={"accruedTaxProvisionPaise": captured["body"]["accruedTaxProvisionPaise"]})
            if request.url.path == "/api/v1/internal/cfo/deposits-interest":
                return httpx.Response(200, json={"totalFyAccruedInterestPaise": rupees(50_000), "totalTdsDeductedPaise": rupees(5_000)})
            if request.url.path == "/api/net-worth":
                return httpx.Response(200, json={"netWorthPaise": rupees(10_00_000), "totalAssetsPaise": rupees(15_00_000), "liabilitiesPaise": rupees(5_00_000)})
            if request.url.path == "/api/category-summary":
                return httpx.Response(200, json={"expenseCategories": [{"categoryName": "Dining", "totalAmountPaise": rupees(15_000)}]})
            if request.url.path == "/api/budgets":
                return httpx.Response(200, json=[{"categoryName": "Dining", "budgetedPaise": rupees(10_000), "actualSpentPaise": rupees(15_000)}])
            return httpx.Response(200, json={})

        client = VigneshCFOClient(
            base_url="http://mock-cfo:3000",
            internal_token="mock-sync-token",
            transport=httpx.MockTransport(handler),
        )
        bundle = client.fetch_intelligence_bundle(allow_demo_fallback=False)
        self.assertEqual(bundle.source, "live_cfo")
        self.assertEqual(bundle.deposits_telemetry["totalFyAccruedInterestPaise"], rupees(50_000))
        self.assertEqual(bundle.category_summary["expenseCategories"][0]["categoryName"], "Dining")
        self.assertEqual(bundle.budget_progress["items"][0]["actualSpentPaise"], rupees(15_000))

        sync = client.sync_tax_provision(rupees(45_000))
        self.assertEqual(captured["body"], {"accruedTaxProvisionPaise": rupees(45_000)})
        self.assertEqual(captured["token"], "mock-sync-token")
        self.assertEqual(sync["accruedTaxProvisionPaise"], rupees(45_000))

    def test_sends_internal_token_and_consumes_cfo_intelligence(self):
        seen_headers: dict[str, str] = {}
        seen_paths: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_paths.append(request.url.path)
            if "x-finpilot-internal-token" in request.headers:
                seen_headers[request.url.path] = request.headers["x-finpilot-internal-token"]
            if request.url.path == "/api/health":
                return httpx.Response(200, json={"status": "OK"})
            if request.url.path == "/api/v1/internal/cfo/cfo-intelligence":
                return httpx.Response(
                    200,
                    json={
                        "user_id": "usr_test",
                        "balance_sheet": {
                            "net_worth_paise": rupees(25_00_000),
                            "total_assets_paise": rupees(40_00_000),
                            "total_liabilities_paise": rupees(15_00_000),
                            "liquid_cash_paise": rupees(5_00_000),
                            "accrued_tax_provision_paise": rupees(1_00_000),
                            "total_obligations_paise": rupees(16_00_000),
                        },
                        "cash_flow": {
                            "monthly_gross_income_paise": rupees(2_50_000),
                            "monthly_living_expenses_paise": rupees(1_20_000),
                            "monthly_free_cash_flow_paise": rupees(90_000),
                            "monthly_debt_emis_paise": rupees(40_000),
                            "monthly_subscriptions_paise": rupees(3_500),
                        },
                        "upcoming_obligations_30d": [
                            {"obligation_type": "SUBSCRIPTION", "title": "Streaming", "amount_paise": rupees(649), "due_date": "2027-01-10"}
                        ],
                    },
                )
            if request.url.path == "/api/v1/internal/cfo/deposits-interest":
                return httpx.Response(200, json={"totalFyAccruedInterestPaise": rupees(30_000)})
            return httpx.Response(200, json={})

        client = VigneshCFOClient(
            base_url="http://mock-cfo:3000",
            internal_token="s2s-secret-token",
            transport=httpx.MockTransport(handler),
        )
        bundle = client.fetch_intelligence_bundle(allow_demo_fallback=False)
        self.assertEqual(bundle.source, "live_cfo")
        self.assertEqual(seen_headers.get("/api/v1/internal/cfo/cfo-intelligence"), "s2s-secret-token")
        self.assertEqual(seen_headers.get("/api/v1/internal/cfo/deposits-interest"), "s2s-secret-token")
        self.assertNotIn("/api/net-worth", seen_paths)
        self.assertNotIn("/api/cash-flow", seen_paths)
        self.assertEqual(bundle.net_worth["netWorthPaise"], rupees(25_00_000))
        self.assertEqual(bundle.net_worth["liquidBalancePaise"], rupees(5_00_000))
        self.assertEqual(bundle.cash_flow["grossIncomePaise"], rupees(2_50_000))
        self.assertEqual(bundle.cash_flow["netCashFlowPaise"], rupees(90_000))
        self.assertEqual(len(bundle.upcoming_payments["payments"]), 1)
        self.assertEqual(bundle.cfo_intelligence["user_id"], "usr_test")

    def test_auth_failure_on_cfo_intelligence_raises_or_falls_back(self):
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/api/health":
                return httpx.Response(200, json={"status": "OK"})
            if request.url.path == "/api/v1/internal/cfo/cfo-intelligence":
                return httpx.Response(401, json={"error": "Unauthorized"})
            return httpx.Response(200, json={})

        client = VigneshCFOClient(base_url="http://mock-cfo:3000", transport=httpx.MockTransport(handler))
        with self.assertRaises(httpx.HTTPStatusError):
            client.fetch_intelligence_bundle(allow_demo_fallback=False)

        fallback_bundle = client.fetch_intelligence_bundle(allow_demo_fallback=True)
        self.assertEqual(fallback_bundle.source, "demo_fallback")


if __name__ == "__main__":
    unittest.main()
