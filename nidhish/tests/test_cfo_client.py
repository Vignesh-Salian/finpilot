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
            if request.method == "PATCH" and request.url.path == "/api/net-worth/tax-provision":
                captured["body"] = json.loads(request.content.decode("utf-8"))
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

        client = VigneshCFOClient(base_url="http://mock-cfo:3000", transport=httpx.MockTransport(handler))
        bundle = client.fetch_intelligence_bundle(allow_demo_fallback=False)
        self.assertEqual(bundle.source, "live_cfo")
        self.assertEqual(bundle.deposits_telemetry["totalFyAccruedInterestPaise"], rupees(50_000))
        self.assertEqual(bundle.category_summary["expenseCategories"][0]["categoryName"], "Dining")
        self.assertEqual(bundle.budget_progress["items"][0]["actualSpentPaise"], rupees(15_000))

        sync = client.sync_tax_provision(rupees(45_000))
        self.assertEqual(captured["body"], {"accruedTaxProvisionPaise": rupees(45_000)})
        self.assertEqual(sync["accruedTaxProvisionPaise"], rupees(45_000))


if __name__ == "__main__":
    unittest.main()
