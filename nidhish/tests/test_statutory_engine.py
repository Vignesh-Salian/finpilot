import unittest

from nidhish.tax_engine.rules import rupees
from nidhish.tax_engine.statutory_engine import (
    FiveHeadIncomeInput,
    compute_full_statutory_tax,
    find_breakeven_deductions,
)
from nidhish.tax_engine.tds_reconciler import TdsReconciler


class TestStatutoryEngine(unittest.TestCase):
    def test_sec_87a_does_not_offset_special_rate_111a_tax(self):
        inp = FiveHeadIncomeInput(salary_gross_paise=rupees(10_00_000))
        inv = {
            "realizedTrades": [
                {
                    "sellTradeId": "st1",
                    "symbol": "TCS",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2026-04-01",
                    "sellDate": "2026-06-01",
                    "holdingDays": 61,
                    "quantity": 1,
                    "buyCostBasisPaise": 0,
                    "sellProceedsPaise": rupees(1_00_000),
                    "realizedPnlPaise": rupees(1_00_000),
                }
            ]
        }
        rep = compute_full_statutory_tax(inp, investments_telemetry=inv, financial_year="FY 2026-27")
        self.assertEqual(rep.new_regime.slab_tax_paise, rep.new_regime.rebate_87a_paise)
        # STCG ₹1L @ 20% = ₹20,000 + 4% cess = ₹20,800
        self.assertEqual(rep.new_regime.total_tax_paise, rupees(20_800))

    def test_full_five_head_aggregation_and_itr_prefill(self):
        inp = FiveHeadIncomeInput(
            salary_gross_paise=rupees(18_00_000),
            business_professional_gross_paise=rupees(4_00_000),  # 44ADA -> ₹2L taxable
            deduction_80c_other_paise=rupees(1_50_000),
            deduction_80d_self_paise=rupees(25_000),
            deduction_80ccd1b_nps_paise=rupees(50_000),
            form_16_tds_paise=rupees(1_20_000),
            form_26as_tds_paise=rupees(1_25_000),
            advance_tax_paid_paise=rupees(20_000),
        )
        dep = {"totalFyAccruedInterestPaise": rupees(50_000), "totalTdsDeductedPaise": rupees(5_000)}
        loans = {"homeLoanInterestPaidFyPaise": rupees(2_00_000), "homeLoanPrincipalRepaidFyPaise": rupees(80_000)}
        rep = compute_full_statutory_tax(
            inp,
            deposits_telemetry=dep,
            loans_telemetry=loans,
            financial_year="FY 2026-27",
        )
        self.assertEqual(rep.income_heads_paise["business_profession"], rupees(2_00_000))
        self.assertEqual(rep.tds_reconciliation.status, "RECONCILED")
        self.assertEqual(rep.advance_tax_applicable, True)
        self.assertEqual(len(rep.advance_tax_schedule), 4)
        prefill = rep.to_itr_prefill_json()
        self.assertEqual(prefill["schema_version"], "finpilot-itr-prefill-v1")

    def test_breakeven_deduction_finder(self):
        be = find_breakeven_deductions(rupees(15_00_000), financial_year="FY 2025-26")
        self.assertGreater(be, rupees(4_00_000))
        self.assertLess(be, rupees(8_00_000))

    def test_tds_mismatch_flagged(self):
        rec = TdsReconciler().reconcile(
            form_16_tds_paise=rupees(1_00_000),
            form_26as_tds_paise=rupees(85_000),
            ais_reported_tds_paise=rupees(90_000),
        )
        self.assertEqual(rec.status, "MISMATCH_DETECTED")
        self.assertEqual(len(rec.mismatches), 2)


if __name__ == "__main__":
    unittest.main()
