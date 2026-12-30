import asyncio
import unittest

import pytest

pytest.importorskip("mcp", reason="Optional `mcp` package not installed")

from nidhish.mcp_server import create_mcp_server


class TestMCPServer(unittest.TestCase):
    def test_registers_all_finpilot_tools_and_resources(self):
        server = create_mcp_server(":memory:")
        tools = asyncio.run(server.list_tools())
        names = {t.name for t in tools}
        expected = {
            "finpilot_compare_tax_regimes",
            "finpilot_full_tax_summary",
            "finpilot_simulate_real_estate_tax",
            "finpilot_simulate_capital_gains",
            "finpilot_proactive_tax_alerts",
            "finpilot_ask_personal_ca",
            "finpilot_get_active_tax_rules",
            "finpilot_get_savings_plan",
            "finpilot_get_scrubbed_dossier",
        }
        self.assertTrue(expected.issubset(names))

        resources = asyncio.run(server.list_resources())
        uris = {str(r.uri) for r in resources}
        self.assertIn("finpilot://tax-rules/status", uris)
        self.assertIn("finpilot://audit-log/recent", uris)

    def test_tool_execution_compare_regimes(self):
        server = create_mcp_server(":memory:")
        content, structured = asyncio.run(
            server.call_tool(
                "finpilot_compare_tax_regimes",
                {"gross_income_rupees": 1_275_000, "financial_year": "FY 2026-27"},
            )
        )
        self.assertTrue(len(content) > 0)
        self.assertEqual(structured["recommended_regime"], "NEW")
        self.assertEqual(structured["new_regime_tax_rupees"], 0.0)


if __name__ == "__main__":
    unittest.main()
