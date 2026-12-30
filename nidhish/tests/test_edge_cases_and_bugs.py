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

    def test_itr_prefill_splits_standard_deduction_and_chapter_via(self):
        inp = FiveHeadIncomeInput(
            salary_gross_paise=rupees(18_00_000),
            deduction_80c_other_paise=rupees(1_50_000),
            deduction_80d_self_paise=rupees(25_000),
            is_salaried=True,
        )
        rep = compute_full_statutory_tax(inp, financial_year="FY 2026-27")
        prefill = rep.to_itr_prefill_json()
        part_b = prefill["part_b_ti_total_income"]
        self.assertEqual(part_b["salary_standard_deduction_old_paise"], rupees(50_000))
        self.assertEqual(part_b["chapter_via_deductions_old_paise"], rupees(1_75_000))

    def test_breakeven_rounding_and_indian_grouping_consistency(self):
        from nidhish.tax_engine.rules import format_inr
        from nidhish.tax_engine.statutory_engine import find_breakeven_deductions

        be = find_breakeven_deductions(rupees(18_00_000), financial_year="FY 2026-27", is_salaried=True)
        # Ensure format_inr uses round() matching JS Math.round(paise/100) with zero ₹1 drift
        self.assertEqual(format_inr(be), "₹6,41,667")
        self.assertEqual(format_inr(rupees(1_25_000)), "₹1,25,000")

    def test_copilot_routes_post_tax_net_worth_correctly(self):
        res = PersonalCACopilot().ask(
            "What is my true post-tax net worth today?",
            bundle=build_demo_bundle("http://demo"),
        )
        self.assertEqual(res.question_category, "BALANCE_SHEET_AND_NET_WORTH")
        self.assertIn("Post-Tax Net Worth", res.answer)
        self.assertNotIn("₹125,000", res.answer)

    def test_equity_surcharge_capped_at_15_percent_and_marginal_relief_with_special_rate(self):
        # ₹1 Cr normal salary + ₹2 Cr LTCG 112A = ₹3 Cr total (> ₹2 Cr -> 25% New Regime slab surcharge)
        # Statutory cap: equity 112A tax gets max 15% surcharge, NOT 25%!
        inv = {
            "realizedTrades": [
                {
                    "sellTradeId": "eq_big",
                    "symbol": "HDFCBANK",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2022-01-10",
                    "sellDate": "2026-06-15",
                    "holdingDays": 1617,
                    "quantity": 1,
                    "buyCostBasisPaise": 0,
                    "sellProceedsPaise": rupees(2_01_25_000),
                    "realizedPnlPaise": rupees(2_01_25_000),
                }
            ]
        }
        inp = FiveHeadIncomeInput(salary_gross_paise=rupees(1_00_75_000), is_salaried=True)
        rep = compute_full_statutory_tax(inp, investments_telemetry=inv, financial_year="FY 2026-27")
        # Normal taxable = ₹1 Cr (slab tax = ₹25,80,000 -> 25% surcharge = ₹6,45,000)
        # Taxable LTCG 112A = ₹2 Cr (tax = ₹25,00,000 -> 15% CAPPED surcharge = ₹3,75,000, NOT ₹6,25,000)
        expected_surcharge = round(rep.new_regime.slab_tax_paise * 0.25) + round(rep.capital_gains.ltcg_112a_tax_paise * 0.15)
        self.assertEqual(rep.new_regime.surcharge_paise, expected_surcharge)

        # Marginal relief just over ₹50L with special-rate STCG included
        inv_mr = {
            "realizedTrades": [
                {
                    "sellTradeId": "st_mr",
                    "symbol": "INFY",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2026-04-01",
                    "sellDate": "2026-06-01",
                    "holdingDays": 61,
                    "quantity": 1,
                    "buyCostBasisPaise": 0,
                    "sellProceedsPaise": rupees(10_00_000),
                    "realizedPnlPaise": rupees(10_00_000),
                }
            ]
        }
        inp_mr = FiveHeadIncomeInput(salary_gross_paise=rupees(41_75_000), is_salaried=True)
        rep_mr = compute_full_statutory_tax(inp_mr, investments_telemetry=inv_mr, financial_year="FY 2026-27")
        self.assertGreater(rep_mr.new_regime.marginal_relief_paise, 0)

    def test_sec_87a_uses_total_income_and_excludes_special_rate_in_both_regimes(self):
        def _stcg_inv(amount_paise: int) -> dict:
            return {
                "realizedTrades": [
                    {
                        "sellTradeId": "st_87a",
                        "symbol": "TCS",
                        "assetClass": "EQUITY_STOCK",
                        "buyDate": "2026-04-01",
                        "sellDate": "2026-06-01",
                        "holdingDays": 61,
                        "quantity": 1,
                        "buyCostBasisPaise": 0,
                        "sellProceedsPaise": amount_paise,
                        "realizedPnlPaise": amount_paise,
                    }
                ]
            }

        # 1. New Regime: ₹11L normal + ₹3L STCG 111A = ₹14L total (> ₹12L) -> ZERO New 87A rebate
        rep_new_over = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(11_75_000), is_salaried=True),
            investments_telemetry=_stcg_inv(rupees(3_00_000)),
            financial_year="FY 2026-27",
        )
        self.assertEqual(rep_new_over.new_regime.rebate_87a_paise, 0)
        self.assertEqual(
            rep_new_over.new_regime.tax_before_surcharge_paise,
            rep_new_over.new_regime.slab_tax_paise + rupees(60_000),
        )

        # 2. New Regime: ₹9L normal + ₹2L STCG 111A = ₹11L total (<= ₹12L) -> normal slab tax rebated, STCG ₹40k NEVER rebated
        rep_new_under = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(9_75_000), is_salaried=True),
            investments_telemetry=_stcg_inv(rupees(2_00_000)),
            financial_year="FY 2026-27",
        )
        self.assertEqual(rep_new_under.new_regime.rebate_87a_paise, rep_new_under.new_regime.slab_tax_paise)
        self.assertEqual(rep_new_under.new_regime.tax_before_surcharge_paise, rupees(40_000))

        # 3. Old Regime: ₹4.5L normal + ₹2L STCG 111A = ₹6.5L total (> ₹5L) -> ZERO Old 87A rebate
        rep_old_over = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(5_00_000), is_salaried=True),
            investments_telemetry=_stcg_inv(rupees(2_00_000)),
            financial_year="FY 2026-27",
        )
        self.assertEqual(rep_old_over.old_regime.rebate_87a_paise, 0)

        # 4. Old Regime: ₹3.5L normal + ₹1L STCG 111A = ₹4.5L total (<= ₹5L) -> normal slab tax ₹5k rebated, STCG ₹20k NEVER rebated
        rep_old_under = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(4_00_000), is_salaried=True),
            investments_telemetry=_stcg_inv(rupees(1_00_000)),
            financial_year="FY 2026-27",
        )
        self.assertEqual(rep_old_under.old_regime.rebate_87a_paise, rupees(5_000))
        self.assertEqual(rep_old_under.old_regime.tax_before_surcharge_paise, rupees(20_000))

    def test_senior_and_super_senior_old_regime_slabs(self):
        # ₹6.5L salary, salaried -> ₹6L Old taxable income
        # Regular (<60): 0–2.5L (0) + 2.5–5L (12.5k) + 5–6L (20k) = ₹32,500 slab tax
        # Senior (60–79): 0–3L (0) + 3–5L (10k) + 5–6L (20k) = ₹30,000 slab tax
        # Super-senior (80+): 0–5L (0) + 5–6L (20k) = ₹20,000 slab tax
        reg = compute_full_statutory_tax(FiveHeadIncomeInput(salary_gross_paise=rupees(6_50_000)))
        sen = compute_full_statutory_tax(FiveHeadIncomeInput(salary_gross_paise=rupees(6_50_000), is_senior_citizen=True))
        sup = compute_full_statutory_tax(FiveHeadIncomeInput(salary_gross_paise=rupees(6_50_000), is_super_senior_citizen=True))
        self.assertEqual(reg.old_regime.slab_tax_paise, rupees(32_500))
        self.assertEqual(sen.old_regime.slab_tax_paise, rupees(30_000))
        self.assertEqual(sup.old_regime.slab_tax_paise, rupees(20_000))

    def test_advance_tax_sec_207_senior_exemption_and_234b_234c_estimates(self):
        # Senior citizen with NO business income -> exempt under Sec 207
        sen_sal = compute_full_statutory_tax(
            FiveHeadIncomeInput(salary_gross_paise=rupees(20_00_000), is_senior_citizen=True)
        )
        self.assertFalse(sen_sal.advance_tax_applicable)
        self.assertEqual(sen_sal.interest_234b_estimate_paise, 0)
        self.assertEqual(sen_sal.interest_234c_estimate_paise, 0)
        self.assertIn("207", sen_sal.advance_tax_exemption_note)

        # Non-senior with ₹20L salary & ₹0 TDS -> advance tax applicable, 4-month 234B & non-zero 234C
        non_sen = compute_full_statutory_tax(FiveHeadIncomeInput(salary_gross_paise=rupees(20_00_000)))
        self.assertTrue(non_sen.advance_tax_applicable)
        self.assertEqual(non_sen.interest_234b_estimate_paise, round(non_sen.net_tax_payable_paise * 0.04))
        self.assertGreater(non_sen.interest_234c_estimate_paise, 0)

    def test_live_cfo_mode_does_not_inject_fake_18l_salary_or_tds(self):
        from unittest.mock import MagicMock
        from nidhish.integrations.cfo_client import CFOIntelligenceBundle

        live_bundle = CFOIntelligenceBundle(
            source="live_cfo",
            base_url="http://localhost:3000",
            as_of_date=None,
            deposits_telemetry={},
            investments_telemetry={},
            real_estate_telemetry={},
            loans_telemetry={},
            net_worth={"totalAssetsPaise": rupees(5_00_000), "liabilitiesPaise": 0, "liquidBalancePaise": rupees(5_00_000)},
            cash_flow={"grossIncomePaise": 0, "totalExpensesPaise": 0},
            loans_overview={"loans": []},
            deposits_overview={"deposits": []},
            portfolio_overview={},
            properties_overview={},
            subscriptions={"items": []},
            upcoming_payments={"payments": []},
        )
        mock_cfo = MagicMock()
        mock_cfo.base_url = "http://localhost:3000"
        mock_cfo.fetch_intelligence_bundle.return_value = live_bundle

        client = TestClient(create_app(db_path=":memory:", cfo_client=mock_cfo))
        resp = client.get("/api/v1/internal/ca/tax-summary")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["data_source"], "live_cfo")
        self.assertEqual(body["income_heads_paise"]["salary"], 0)
        self.assertEqual(body["tds_reconciliation"]["form_16_tds_paise"], 0)

    def test_copilot_property_parses_real_dates_and_prompts_when_missing(self):
        # 1. Missing dates -> MUST prompt user instead of inventing 2022-01-15 / 1,699 days
        no_dates = PersonalCACopilot().ask(
            "If I bought at 30L and sell my plot for 80L with 54EC bonds, how much tax?",
            bundle=build_demo_bundle("http://demo"),
        )
        self.assertNotIn("1,699", no_dates.answer)
        self.assertNotIn("2022-01-15", no_dates.answer)
        self.assertIn("purchase date", no_dates.answer.lower())

        # 2. Explicit short-term dates (<24 months) -> STCG at slab rate, NOT 12.5% LTCG
        stcg_res = PersonalCACopilot().ask(
            "I bought a flat in 2025-06-01 for 40L and sell in 2026-08-01 for 55L with 54EC bonds",
            bundle=build_demo_bundle("http://demo"),
        )
        self.assertIn("Short-Term Capital Gain", stcg_res.answer)
        self.assertIn("do NOT apply", stcg_res.answer)

    def test_fy_2026_27_notified_cii_384_and_section_393_crosswalk_clarity(self):
        from nidhish.tax_engine.real_estate import compute_property_sale_tax
        from nidhish.tax_engine.rules import get_cii_info, get_section_crosswalk

        cii_val, is_prov = get_cii_info("2026-27")
        self.assertEqual(cii_val, 384)
        self.assertFalse(is_prov)
        res = compute_property_sale_tax(
            {
                "propertyId": "p1",
                "propertyName": "Old Flat",
                "propertyType": "RESIDENTIAL_APARTMENT",
                "purchaseDate": "2018-06-01",
                "saleDate": "2026-09-01",
                "holdingDays": 3014,
                "totalCostBasisPaise": rupees(40_00_000),
                "grossSaleProceedsPaise": rupees(70_00_000),
                "saleExpensesPaise": 0,
                "improvements": [],
            },
            financial_year="FY 2026-27",
        )
        # 2018-19 CII = 280 -> 2026-27 CII = 384
        self.assertEqual(res.indexed_cost_basis_paise, round(rupees(40_00_000) * 384 / 280))
        self.assertNotIn("Provisional/unnotified", res.notes)
        self.assertEqual(get_section_crosswalk("194A")["act_2025_ref"], "Section 393(1) table entry (TDS on interest)")
        self.assertEqual(
            get_section_crosswalk("194-IA")["act_2025_ref"],
            "Section 393(1) table entry (TDS on immovable property)",
        )

    def test_sec_234b_and_234c_use_net_tax_after_tds_and_rule_119a_rounding(self):
        # ₹18L salaried sample: ₹1,50,800 gross tax, ₹1,10,000 TDS -> ₹40,800 shortfall, ₹0 advance tax paid
        sample = compute_full_statutory_tax(
            FiveHeadIncomeInput(
                salary_gross_paise=rupees(18_00_000),
                deduction_80c_other_paise=rupees(1_50_000),
                deduction_80d_self_paise=rupees(25_000),
                form_16_tds_paise=rupees(1_10_000),
                form_26as_tds_paise=rupees(1_10_000),
            ),
            financial_year="FY 2026-27",
        )
        self.assertTrue(sample.advance_tax_applicable)
        self.assertEqual(sample.net_tax_payable_paise, rupees(40_800))
        # Sec 234B (4 months Apr-Jul @ 1%/mo on ₹40,800): ₹1,632
        self.assertEqual(sample.interest_234b_estimate_paise, rupees(1_632))
        # Sec 234C (Rule 119A ₹100 floor: Q1 ₹6,100×3%=183, Q2 ₹18,300×3%=549, Q3 ₹30,600×3%=918, Q4 ₹40,800×1%=408): ₹2,058
        self.assertEqual(sample.interest_234c_estimate_paise, rupees(2_058))

        # Changing TDS to ₹1,20,000 (₹30,800 shortfall) updates BOTH Sec 234B and Sec 234C cleanly
        higher_tds = compute_full_statutory_tax(
            FiveHeadIncomeInput(
                salary_gross_paise=rupees(18_00_000),
                form_16_tds_paise=rupees(1_20_000),
                form_26as_tds_paise=rupees(1_20_000),
            ),
            financial_year="FY 2026-27",
        )
        self.assertEqual(higher_tds.net_tax_payable_paise, rupees(30_800))
        self.assertEqual(higher_tds.interest_234b_estimate_paise, rupees(1_232))
        # Q1 ₹4,600×3%=138 + Q2 ₹13,800×3%=414 + Q3 ₹23,100×3%=693 + Q4 ₹30,800×1%=308 = ₹1,553
        self.assertEqual(higher_tds.interest_234c_estimate_paise, rupees(1_553))

        # Shortfall <= ₹10,000 (exact ₹10,000 and ₹5,000) -> ₹0 advance tax interest
        for tds_amt in (rupees(1_40_800), rupees(1_45_800)):
            low_shortfall = compute_full_statutory_tax(
                FiveHeadIncomeInput(
                    salary_gross_paise=rupees(18_00_000),
                    form_16_tds_paise=tds_amt,
                    form_26as_tds_paise=tds_amt,
                ),
                financial_year="FY 2026-27",
            )
            self.assertFalse(low_shortfall.advance_tax_applicable)
            self.assertEqual(low_shortfall.interest_234b_estimate_paise, 0)
            self.assertEqual(low_shortfall.interest_234c_estimate_paise, 0)

        # End-to-end API parity: advance-tax-schedule + savings-plan honour form_16_tds_paise
        from unittest.mock import MagicMock
        from nidhish.integrations.cfo_client import CFOIntelligenceBundle

        live_bundle = CFOIntelligenceBundle(
            source="live_cfo",
            base_url="http://localhost:3000",
            as_of_date=None,
            deposits_telemetry={},
            investments_telemetry={},
            real_estate_telemetry={},
            loans_telemetry={},
            net_worth={"totalAssetsPaise": rupees(5_00_000), "liabilitiesPaise": 0, "liquidBalancePaise": rupees(5_00_000)},
            cash_flow={"grossIncomePaise": 0, "totalExpensesPaise": 0},
            loans_overview={"loans": []},
            deposits_overview={"deposits": []},
            portfolio_overview={},
            properties_overview={},
            subscriptions={"items": []},
            upcoming_payments={"payments": []},
        )
        mock_cfo = MagicMock()
        mock_cfo.base_url = "http://localhost:3000"
        mock_cfo.fetch_intelligence_bundle.return_value = live_bundle
        client = TestClient(create_app(db_path=":memory:", cfo_client=mock_cfo))

        adv_resp = client.get(
            "/api/v1/ca/advance-tax-schedule?financial_year=FY+2026-27&salary_gross_paise=180000000&form_16_tds_paise=11000000"
        )
        self.assertEqual(adv_resp.status_code, 200)
        adv_json = adv_resp.json()
        self.assertEqual(adv_json["interest_234b_estimate_paise"], rupees(1_632))
        self.assertEqual(adv_json["interest_234c_estimate_paise"], rupees(2_058))

        sp_resp = client.get(
            "/api/v1/ca/savings-plan?financial_year=FY+2026-27&salary_gross_paise=180000000&form_16_tds_paise=11000000"
        )
        self.assertEqual(sp_resp.status_code, 200)
        adv_recs = [r for r in sp_resp.json()["recommendations"] if r["rec_id"] == "tax_advance_tax_penalty"]
        self.assertEqual(len(adv_recs), 1)
        self.assertEqual(adv_recs[0]["annual_savings_paise"], rupees(1_632 + 2_058))

    def test_csv_parser_decimal_negative_balance_and_dr_type_column(self):
        from nidhish.ingestion.statement_parser import StatementParser

        csv_bytes = (
            "Date,Narration,Amount,Type,Balance\n"
            "2026-09-01,UPI/SWIGGY,500.25,DR,-1500.50\n"
            "2026-09-02,SALARY NEFT,10000.10,CR,8499.60\n"
        ).encode("utf-8")
        res = StatementParser().parse_csv_bytes(csv_bytes, account_id="acc_od")
        self.assertEqual(len(res.transactions), 2)
        self.assertEqual(res.transactions[0].tx_type, "DEBIT")
        self.assertEqual(res.transactions[0].amount_paise, 50_025)
        self.assertEqual(res.transactions[0].balance_after_paise, -150_050)
        self.assertEqual(res.transactions[1].tx_type, "CREDIT")
        self.assertEqual(res.transactions[1].amount_paise, 1_000_010)
        self.assertTrue(res.balance_invariant_ok)


if __name__ == "__main__":
    unittest.main()
