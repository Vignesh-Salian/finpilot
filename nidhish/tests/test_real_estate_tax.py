import unittest

from nidhish.tax_engine.real_estate import (
    compute_property_sale_tax,
    compute_real_estate_tax_from_telemetry,
)
from nidhish.tax_engine.rules import rupees


class TestRealEstateTax(unittest.TestCase):
    def test_pre_2024_property_picks_lower_of_indexed_vs_flat_and_computes_194ia(self):
        sale = {
            "propertyId": "plot_1",
            "propertyName": "Devanahalli Plot #42",
            "propertyType": "LAND_PLOT",
            "purchaseDate": "2018-06-10",
            "saleDate": "2026-09-10",
            "holdingDays": 3014,
            "basePurchasePricePaise": rupees(40_00_000),
            "stampDutyAndRegistrationPaise": rupees(2_00_000),
            "totalCostBasisPaise": rupees(42_00_000),
            "grossSaleProceedsPaise": rupees(65_00_000),
            "saleExpensesPaise": rupees(1_00_000),
            "improvements": [],
        }
        res = compute_property_sale_tax(sale, financial_year="FY 2026-27")
        self.assertTrue(res.is_long_term)
        # 1% of ₹65L = ₹65,000
        self.assertEqual(res.tds_194ia_paise, rupees(65_000))
        self.assertIsNotNone(res.tax_with_indexation_paise)
        self.assertEqual(res.recommended_method, "20%_WITH_INDEXATION")
        self.assertLess(res.optimal_tax_paise, res.tax_without_indexation_paise)

    def test_sec_54ec_cap_at_50_lakh(self):
        sale = {
            "propertyId": "plot_2",
            "propertyName": "Corner Plot",
            "propertyType": "LAND_PLOT",
            "purchaseDate": "2022-01-15",
            "saleDate": "2026-09-10",
            "holdingDays": 1699,
            "totalCostBasisPaise": rupees(20_00_000),
            "grossSaleProceedsPaise": rupees(90_00_000),
            "saleExpensesPaise": 0,
            "improvements": [],
        }
        res = compute_property_sale_tax(sale, sec_54ec_bond_paise=rupees(60_00_000))
        self.assertEqual(res.sec_54ec_exemption_paise, rupees(50_00_000))
        # Net gain: ₹70L - ₹50L = ₹20L -> 12.5% = ₹2.5L
        self.assertEqual(res.tax_without_indexation_paise, rupees(2_50_000))

    def test_rental_income_standard_30_percent_deduction(self):
        telemetry = {
            "realizedSales": [],
            "rentalProperties": [
                {
                    "propertyId": "flat_1",
                    "propertyName": "Whitefield 3BHK",
                    "annualGrossRentalIncomePaise": rupees(4_20_000),
                    "annualMunicipalTaxPaise": rupees(20_000),
                }
            ],
        }
        res = compute_real_estate_tax_from_telemetry(
            telemetry,
            mortgage_interest_by_property_paise={"flat_1": rupees(1_50_000)},
        )
        # NAV = ₹4L, 30% std ded = ₹1.2L, interest = ₹1.5L -> taxable = ₹1.3L
        self.assertEqual(res.rentals[0].net_annual_value_paise, rupees(4_00_000))
        self.assertEqual(res.rentals[0].standard_deduction_24a_paise, rupees(1_20_000))
        self.assertEqual(res.total_net_house_property_income_paise, rupees(1_30_000))


if __name__ == "__main__":
    unittest.main()
