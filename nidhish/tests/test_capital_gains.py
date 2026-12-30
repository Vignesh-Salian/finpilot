import unittest

from nidhish.tax_engine.capital_gains import (
    apply_grandfathering_cost,
    compute_capital_gains_from_telemetry,
)
from nidhish.tax_engine.rules import rupees


class TestCapitalGains(unittest.TestCase):
    def test_stcg_111a_and_ltcg_112a_exemption(self):
        telemetry = {
            "realizedTrades": [
                {
                    "sellTradeId": "t1",
                    "symbol": "TCS",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2025-11-01",
                    "sellDate": "2026-02-01",
                    "holdingDays": 92,
                    "quantity": 10,
                    "buyCostBasisPaise": rupees(100_000),
                    "sellProceedsPaise": rupees(150_000),
                    "realizedPnlPaise": rupees(50_000),
                },
                {
                    "sellTradeId": "t2",
                    "symbol": "INFY",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2023-01-01",
                    "sellDate": "2026-02-01",
                    "holdingDays": 1127,
                    "quantity": 100,
                    "buyCostBasisPaise": rupees(100_000),
                    "sellProceedsPaise": rupees(325_000),
                    "realizedPnlPaise": rupees(225_000),
                },
            ],
            "openLots": [
                {
                    "lotId": "lot_1",
                    "symbol": "HDFCBANK",
                    "assetClass": "EQUITY_STOCK",
                    "remainingQuantity": 10,
                    "remainingCostBasisPaise": rupees(15_000),
                    "holdingDays": 400,
                }
            ],
        }
        res = compute_capital_gains_from_telemetry(
            telemetry,
            financial_year="FY 2025-26",
            current_prices_by_symbol={"HDFCBANK": rupees(1_200)},
        )
        # STCG: ₹50k * 20% = ₹10k
        self.assertEqual(res.stcg_111a_tax_paise, rupees(10_000))
        # LTCG: ₹2.25L - ₹1.25L exempt = ₹1L * 12.5% = ₹12.5k
        self.assertEqual(res.taxable_ltcg_112a_paise, rupees(100_000))
        self.assertEqual(res.ltcg_112a_tax_paise, rupees(12_500))
        self.assertEqual(len(res.harvesting_opportunities), 1)
        self.assertEqual(res.harvesting_opportunities[0].action, "HARVEST_LOSS")

    def test_stcl_offsets_ltcg_and_sgb_is_exempt(self):
        telemetry = {
            "realizedTrades": [
                {
                    "sellTradeId": "s1",
                    "symbol": "XYZ",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2026-01-01",
                    "sellDate": "2026-03-01",
                    "holdingDays": 59,
                    "quantity": 10,
                    "buyCostBasisPaise": rupees(100_000),
                    "sellProceedsPaise": rupees(40_000),
                    "realizedPnlPaise": -rupees(60_000),
                },
                {
                    "sellTradeId": "l1",
                    "symbol": "ABC",
                    "assetClass": "MUTUAL_FUND",
                    "buyDate": "2022-01-01",
                    "sellDate": "2026-03-01",
                    "holdingDays": 1520,
                    "quantity": 10,
                    "buyCostBasisPaise": rupees(100_000),
                    "sellProceedsPaise": rupees(285_000),
                    "realizedPnlPaise": rupees(185_000),
                },
                {
                    "sellTradeId": "g1",
                    "symbol": "SGB2017",
                    "assetClass": "SGB",
                    "buyDate": "2017-01-01",
                    "sellDate": "2026-01-01",
                    "holdingDays": 3287,
                    "quantity": 10,
                    "buyCostBasisPaise": rupees(30_000),
                    "sellProceedsPaise": rupees(75_000),
                    "realizedPnlPaise": rupees(45_000),
                },
            ]
        }
        res = compute_capital_gains_from_telemetry(telemetry)
        # ₹1.85L LTCG - ₹60k STCL = ₹1.25L net -> fully covered by ₹1.25L exemption!
        self.assertEqual(res.net_ltcg_112a_paise, rupees(125_000))
        self.assertEqual(res.ltcg_112a_tax_paise, 0)
        self.assertEqual(res.classified_trades[2].classification, "EXEMPT_SGB")

    def test_grandfathering_cost_rule(self):
        # Bought ₹100, FMV on 31 Jan 2018 = ₹180, Sold = ₹250 -> deemed cost ₹180
        self.assertEqual(
            apply_grandfathering_cost("2016-05-01", rupees(100), rupees(180), rupees(250)),
            rupees(180),
        )
        # Bought ₹100, FMV = ₹180, Sold = ₹150 -> capped at ₹150
        self.assertEqual(
            apply_grandfathering_cost("2016-05-01", rupees(100), rupees(180), rupees(150)),
            rupees(150),
        )


if __name__ == "__main__":
    unittest.main()
