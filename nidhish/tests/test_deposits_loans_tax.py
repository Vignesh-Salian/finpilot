import unittest

from nidhish.tax_engine.deposits_loans import (
    compute_deposit_tax_from_telemetry,
    compute_loan_relief_from_telemetry,
)
from nidhish.tax_engine.rules import rupees


class TestDepositsLoansTax(unittest.TestCase):
    def test_fy_aware_194a_threshold_for_senior_citizens(self):
        tel = {"totalFyAccruedInterestPaise": rupees(80_000), "totalTdsDeductedPaise": 0}
        fy24 = compute_deposit_tax_from_telemetry(tel, is_senior_citizen=True, financial_year="FY 2024-25")
        fy25 = compute_deposit_tax_from_telemetry(tel, is_senior_citizen=True, financial_year="FY 2025-26")
        self.assertTrue(fy24.sec_194a_applicable)   # ₹80k > ₹50k
        self.assertFalse(fy25.sec_194a_applicable)  # ₹80k <= ₹1L
        self.assertEqual(fy25.sec_80ttb_deduction_old_paise, rupees(50_000))

    def test_non_senior_80tta_cap(self):
        tel = {"totalFyAccruedInterestPaise": rupees(60_000), "totalTdsDeductedPaise": rupees(6_000)}
        res = compute_deposit_tax_from_telemetry(tel, savings_interest_paise=rupees(18_000))
        self.assertEqual(res.sec_80tta_deduction_old_paise, rupees(10_000))
        self.assertEqual(res.estimated_sec_194a_tds_paise, rupees(6_000))
        self.assertEqual(res.tds_reconciliation_diff_paise, 0)
        self.assertEqual(res.net_taxable_interest_old_paise, rupees(68_000))

    def test_loan_relief_caps_24b_80c_and_uncapped_80e(self):
        tel = {
            "homeLoanInterestPaidFyPaise": rupees(2_80_000),
            "homeLoanPrincipalRepaidFyPaise": rupees(1_90_000),
            "educationLoanInterestPaidFyPaise": rupees(1_20_000),
        }
        res = compute_loan_relief_from_telemetry(tel)
        self.assertEqual(res.sec_24b_deduction_old_paise, rupees(2_00_000))
        self.assertEqual(res.sec_80c_principal_eligible_old_paise, rupees(1_50_000))
        self.assertEqual(res.sec_80e_deduction_old_paise, rupees(1_20_000))
        self.assertEqual(res.total_loan_deductions_old_paise, rupees(4_70_000))


if __name__ == "__main__":
    unittest.main()
