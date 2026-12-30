import unittest
from nidhish.tax_engine.calculator import compare_regimes
from nidhish.tax_engine.rules import rupees


class TestTaxCalculator(unittest.TestCase):
    def test_new_regime_zero_tax_with_87a_rebate(self):
        # ₹12.75L gross - ₹75k std deduction = ₹12L taxable -> full 87A rebate -> ₹0 tax
        result = compare_regimes(gross_income_paise=rupees(12_75_000))
        self.assertEqual(result.new_regime.taxable_income_paise, rupees(12_00_000))
        self.assertEqual(result.new_regime.rebate_87a_paise, rupees(60_000))
        self.assertEqual(result.new_regime.total_tax_paise, 0)
        self.assertEqual(result.recommended_regime, "NEW")

    def test_new_regime_wins_with_moderate_deductions(self):
        result = compare_regimes(
            gross_income_paise=rupees(15_00_000),
            old_regime_deductions_paise=rupees(2_00_000),
        )
        self.assertEqual(result.new_regime.total_tax_paise, rupees(97_500))
        self.assertEqual(result.old_regime.total_tax_paise, rupees(1_95_000))
        self.assertEqual(result.recommended_regime, "NEW")
        self.assertEqual(result.tax_savings_paise, rupees(97_500))

    def test_old_regime_wins_with_high_deductions(self):
        result = compare_regimes(
            gross_income_paise=rupees(15_00_000),
            old_regime_deductions_paise=rupees(8_00_000),
        )
        self.assertEqual(result.old_regime.total_tax_paise, rupees(44_200))
        self.assertEqual(result.new_regime.total_tax_paise, rupees(97_500))
        self.assertEqual(result.recommended_regime, "OLD")
        self.assertEqual(result.tax_savings_paise, rupees(53_300))

    def test_zero_income_returns_zero_tax(self):
        result = compare_regimes(gross_income_paise=0)
        self.assertEqual(result.new_regime.total_tax_paise, 0)
        self.assertEqual(result.old_regime.total_tax_paise, 0)

    def test_negative_income_raises_error(self):
        with self.assertRaises(ValueError):
            compare_regimes(gross_income_paise=-100)


if __name__ == "__main__":
    unittest.main()