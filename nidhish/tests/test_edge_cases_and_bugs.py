import base64
import unittest

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.copilot import PersonalCACopilot
from nidhish.integrations import (
    compute_monthly_subscription_burn_paise,
    extract_cash_flow_totals,
)
from nidhish.integrations.cfo_client import build_demo_bundle
from nidhish.rule_updater import ProposedRuleChange, RuleType, RuleValidator, SourceAuthorityLevel
from nidhish.security import PIIScrubber
from nidhish.tax_engine.calculator import calculate_regime_tax, compare_regimes
from nidhish.tax_engine.capital_gains import compute_capital_gains_from_telemetry
from nidhish.tax_engine.deposits_loans import compute_deposit_tax_from_telemetry
from nidhish.tax_engine.rules import get_rules, rupees
from nidhish.tax_engine.statutory_engine import (
    FiveHeadIncomeInput,
    compute_full_statutory_tax,
    compute_surcharge_with_marginal_relief,
)


class TestEdgeCasesAndRegressions(unittest.TestCase):
    def test_section_87a_marginal_relief_new_regime(self):
        # FY 2025-26 / 2026-27: ₹12.10L taxable (₹10k above ₹12L) -> tax BEFORE cess capped at ₹10k!
        rules = get_rules("FY 2026-27")
        res = calculate_regime_tax(rupees(12_85_000), rules.new_regime, is_salaried=True)
        self.assertEqual(res.taxable_income_paise, rupees(12_10_000))
        self.assertEqual(res.slab_tax_paise - res.rebate_87a_paise, rupees(10_000))
        self.assertEqual(res.total_tax_paise, rupees(10_400))

        # Above crossover (~₹12.75L taxable), no marginal relief applies
        hi = calculate_regime_tax(rupees(13_55_000), rules.new_regime, is_salaried=True)
        self.assertEqual(hi.rebate_87a_paise, 0)

        # FY 2024-25: ₹7.05L taxable (₹5k above ₹7L) -> tax BEFORE cess capped at ₹5k!
        r24 = get_rules("FY 2024-25")
        res24 = calculate_regime_tax(rupees(7_80_000), r24.new_regime, is_salaried=True)
        self.assertEqual(res24.slab_tax_paise - res24.rebate_87a_paise, rupees(5_000))

    def test_surcharge_marginal_relief_and_new_vs_old_caps(self):
        rules = get_rules("FY 2026-27")
        # Just above ₹50L threshold -> marginal relief should kick in
        inc = rupees(50_10_000)
        base_tax = rupees(11_00_000)
        surch, relief = compute_surcharge_with_marginal_relief(inc, base_tax, rules.new_regime)
        self.assertGreater(relief, 0)
        self.assertLess(surch, round(base_tax * 0.10))

        # Above ₹5 Cr: New Regime caps at 25%, Old Regime hits 37%
        s_new, _ = compute_surcharge_with_marginal_relief(rupees(6_00_00_000), rupees(1_50_00_000), rules.new_regime)
        s_old, _ = compute_surcharge_with_marginal_relief(rupees(6_00_00_000), rupees(1_50_00_000), rules.old_regime)
        self.assertEqual(s_new, round(rupees(1_50_00_000) * 0.25))
        self.assertEqual(s_old, round(rupees(1_50_00_000) * 0.37))

    def test_sec_194a_tds_computed_per_bank(self):
        # Two banks at ₹35k each = ₹70k total (> ₹50k) -> ZERO TDS u/s 194A!
        tel_split = {
            "totalFyAccruedInterestPaise": rupees(70_000),
            "totalTdsDeductedPaise": 0,
            "deposits": [
                {"bankId": "hdfc", "fyAccruedInterestPaise": rupees(35_000)},
                {"bankId": "icici", "fyAccruedInterestPaise": rupees(35_000)},
            ],
        }
        r_split = compute_deposit_tax_from_telemetry(tel_split, financial_year="FY 2026-27")
        self.assertFalse(r_split.sec_194a_applicable)
        self.assertEqual(r_split.estimated_sec_194a_tds_paise, 0)

        # Single bank at ₹60k (> ₹50k) -> ₹6,000 TDS!
        tel_single = {
            "totalFyAccruedInterestPaise": rupees(60_000),
            "totalTdsDeductedPaise": rupees(6_000),
            "deposits": [
                {"bankId": "hdfc", "fyAccruedInterestPaise": rupees(32_000)},
                {"bankId": "hdfc", "fyAccruedInterestPaise": rupees(28_000)},
            ],
        }
        r_single = compute_deposit_tax_from_telemetry(tel_single, financial_year="FY 2026-27")
        self.assertTrue(r_single.sec_194a_applicable)
        self.assertEqual(r_single.estimated_sec_194a_tds_paise, rupees(6_000))

    def test_property_stcg_taxed_at_slab_and_no_double_24b_deduction(self):
        inp = FiveHeadIncomeInput(salary_gross_paise=rupees(15_00_000))
        re_tel = {
            "realizedSales": [
                {
                    "propertyId": "st_plot",
                    "propertyName": "Quick Flip Plot",
                    "propertyType": "LAND_PLOT",
                    "purchaseDate": "2026-01-01",
                    "saleDate": "2026-09-01",
                    "holdingDays": 243,
                    "totalCostBasisPaise": rupees(20_00_000),
                    "grossSaleProceedsPaise": rupees(25_00_000),
                    "saleExpensesPaise": 0,
                    "improvements": [],
                }
            ],
            "rentalProperties": [
                {
                    "propertyId": "flat_rent",
                    "propertyName": "Let-Out Flat",
                    "annualGrossRentalIncomePaise": rupees(2_00_000),
                    "annualMunicipalTaxPaise": 0,
                }
            ],
        }
        loans_tel = {
            "homeLoanInterestPaidFyPaise": rupees(2_50_000),
            "homeLoanPrincipalRepaidFyPaise": rupees(50_000),
            "educationLoanInterestPaidFyPaise": 0,
            "loans": [
                {
                    "loanId": "l_rent",
                    "loanType": "HOME_LOAN",
                    "linkedPropertyId": "flat_rent",
                    "interestPaidFyPaise": rupees(2_50_000),
                }
            ],
        }
        rep = compute_full_statutory_tax(inp, real_estate_telemetry=re_tel, loans_telemetry=loans_tel)
        # Short-term property gain ₹5L MUST be included in normal slab income!
        self.assertGreaterEqual(rep.new_regime.normal_gross_income_paise, rupees(20_00_000))
        # Let-out mortgage interest MUST NOT also be claimed as self-occupied 24(b)
        self.assertEqual(rep.deductions_breakdown_old_paise["sec_24b"], 0)
        # Let-out NAV = ₹2L, 24(a) = ₹60k, 24(b) = ₹2.5L -> loss = -₹1.1L
        # Under New Regime, HP loss cannot be set off against salary (capped at 0)
        self.assertEqual(rep.new_regime.normal_gross_income_paise, rupees(20_00_000))
        # Under Old Regime, HP loss -₹1.1L offsets normal income -> ₹18.9L
        self.assertEqual(rep.old_regime.normal_gross_income_paise, rupees(18_90_000))

    def test_cross_bucket_stcl_ltcl_setoff_and_live_portfolio_harvesting(self):
        inv = {
            "realizedTrades": [
                {
                    "sellTradeId": "stcl",
                    "symbol": "LOSER",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2026-01-01",
                    "sellDate": "2026-03-01",
                    "holdingDays": 59,
                    "quantity": 1,
                    "buyCostBasisPaise": rupees(1_00_000),
                    "sellProceedsPaise": rupees(20_000),
                    "realizedPnlPaise": -rupees(80_000),
                },
                {
                    "sellTradeId": "gold_lt",
                    "symbol": "GOLD",
                    "assetClass": "GOLD_DIGITAL",
                    "buyDate": "2022-01-01",
                    "sellDate": "2026-03-01",
                    "holdingDays": 1520,
                    "quantity": 1,
                    "buyCostBasisPaise": rupees(1_00_000),
                    "sellProceedsPaise": rupees(1_50_000),
                    "realizedPnlPaise": rupees(50_000),
                },
            ],
            "openLots": [
                {
                    "lotId": "open_1",
                    "symbol": "NIFTYBEES",
                    "assetClass": "ETF",
                    "remainingQuantity": 100,
                    "remainingCostBasisPaise": rupees(1_00_000),
                    "holdingDays": 500,
                }
            ],
        }
        portfolio = {
            "holdings": [
                {"instrument": {"symbol": "NIFTYBEES", "lastMarketPricePaise": rupees(1_800)}}
            ]
        }
        rep = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(10_00_000)),
            investments_telemetry=inv,
            portfolio_overview=portfolio,
        )
        # ₹80k STCL wipes ₹50k gold LTCG -> ₹0 gold tax, ₹30k carried forward
        self.assertEqual(rep.capital_gains.ltcg_other_tax_paise, 0)
        self.assertEqual(rep.capital_gains.carry_forward_stcl_paise, rupees(30_000))
        # Live price harvest: ₹1.8L - ₹1L = ₹80k unrealized LTCG -> harvest opportunity created!
        self.assertEqual(len(rep.capital_gains.harvesting_opportunities), 1)
        self.assertEqual(rep.capital_gains.harvesting_opportunities[0].action, "HARVEST_TAX_FREE_LTCG")

    def test_vignesh_cashflow_and_subscription_schemas(self):
        inc, exp = extract_cash_flow_totals({"grossIncomePaise": rupees(2_50_000), "totalExpensesPaise": rupees(95_000)})
        self.assertEqual((inc, exp), (rupees(2_50_000), rupees(95_000)))
        subs = {
            "items": [
                {"amountPaise": rupees(1200), "frequency": "YEARLY", "status": "ACTIVE"},
                {"amountPaise": rupees(500), "frequency": "MONTHLY", "status": "ACTIVE"},
                {"amountPaise": rupees(999), "frequency": "MONTHLY", "status": "PAUSED"},
            ]
        }
        # ₹1200/12 + ₹500 = ₹600/mo (paused excluded!)
        self.assertEqual(compute_monthly_subscription_burn_paise(subs), rupees(600))

    def test_copilot_parses_dynamic_property_amounts(self):
        res = PersonalCACopilot().ask(
            "If I bought at 30L and sell my plot for 80L with 54EC bonds, how much tax?",
            bundle=build_demo_bundle("http://demo"),
        )
        self.assertIn("₹50,00,000", res.answer)
        self.assertIn("₹80,00,000", res.answer)

    def test_adversarial_validator_and_pii_scrubber(self):
        v = RuleValidator()
        spoof = ProposedRuleChange(
            rule_id="SPOOF",
            rule_type=RuleType.LTCG_EXEMPTION,
            description="Subdomain spoof test",
            financial_year="FY 2026-27",
            assessment_year="AY 2027-28",
            effective_date="2026-04-01",
            expiry_date="2025-04-01",
            value=True,  # bool-as-int attack!
            unit="PAISE",
            source_url="https://incometax.gov.in.evil.com/fake",
            source_document="Fake",
            source_publication_date="2026-03-28",
            raw_content="spoofed",
            applicability="CORPORATE_FOREIGN",
            authority_level=SourceAuthorityLevel.GAZETTE,
        )
        rep = v.validate(spoof)
        self.assertFalse(rep.passed)
        self.assertGreaterEqual(len(rep.errors), 4)

        # Currency amount / paise must NOT trigger false phone redaction; real mobile MUST
        scrubber = PIIScrubber()
        no_phone = scrubber.scrub("Total value is ₹9876543210 and balance is 1500000000 paise.")
        self.assertEqual(no_phone.total_redactions, 0)
        with_phone = scrubber.scrub("Call me on +91 9876543210")
        self.assertEqual(with_phone.total_redactions, 1)

    def test_api_error_handling_and_pdf_endpoint(self):
        client = TestClient(create_app(db_path=":memory:"))
        self.assertEqual(client.get("/api/v1/internal/ca/tax-summary?financial_year=FY+1999-00").status_code, 400)
        self.assertEqual(client.post("/api/v1/ca/compare-regimes", json={"gross_income_paise": 1000, "financial_year": "FY 1999-00"}).status_code, 400)
        self.assertEqual(client.post("/api/v1/ca/ingestion/parse-statement", json={"csv_content": "   "}).status_code, 400)
        bad_pdf = client.post(
            "/api/v1/ca/ingestion/parse-pdf",
            json={"pdf_base64": base64.b64encode(b"not a pdf").decode("ascii")},
        )
        self.assertEqual(bad_pdf.status_code, 400)


if __name__ == "__main__":
    unittest.main()
