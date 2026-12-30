import json
import unittest
from pathlib import Path

from nidhish.tax_engine.calculator import compare_regimes
from nidhish.tax_engine.rules import (
    SECTION_CROSSWALK,
    get_cii,
    get_rules,
    get_section_crosswalk,
    list_supported_financial_years,
    rupees,
)


class TestRulesVersioning(unittest.TestCase):
    def test_all_three_financial_years_supported(self):
        years = list_supported_financial_years()
        self.assertIn("FY 2024-25", years)
        self.assertIn("FY 2025-26", years)
        self.assertIn("FY 2026-27", years)

    def test_fy_2024_25_rebate_limit_differs_from_fy_2025_26(self):
        r24 = compare_regimes(rupees(10_75_000), financial_year="FY 2024-25")
        r25 = compare_regimes(rupees(10_75_000), financial_year="FY 2025-26")
        self.assertGreater(r24.new_regime.total_tax_paise, 0)
        self.assertEqual(r25.new_regime.total_tax_paise, 0)

    def test_fy_2026_27_has_tax_year_label_and_crosswalk(self):
        r26 = get_rules("FY 2026-27")
        self.assertEqual(r26.assessment_year, "AY 2027-28")
        self.assertEqual(r26.tax_year_label, "Tax Year 2026-27")
        self.assertIn("Income-Tax Act, 2025", r26.act_reference)
        for sec in ("80C", "24(b)", "111A", "112A", "54", "54EC", "194A", "194-IA", "115BAC"):
            mapping = get_section_crosswalk(sec)
            self.assertIn("act_2025_ref", mapping)
            self.assertIn(sec, SECTION_CROSSWALK)

    def test_cii_table_and_surcharge_caps(self):
        self.assertEqual(get_cii("2001-02"), 100)
        self.assertEqual(get_cii("2024-25"), 363)
        self.assertEqual(get_cii("FY 2026-27"), 384)
        rules = get_rules("FY 2026-27")
        self.assertEqual(rules.new_regime.surcharge_slabs[-1].rate_percent, 25.0)
        self.assertEqual(rules.old_regime.surcharge_slabs[-1].rate_percent, 37.0)

    def test_json_rule_snapshots_match_python_registry(self):
        base = Path(__file__).resolve().parent.parent / "tax_rules"
        for filename, fy in [
            ("FY_2024_25.json", "FY 2024-25"),
            ("FY_2025_26.json", "FY 2025-26"),
            ("FY_2026_27.json", "FY 2026-27"),
        ]:
            data = json.loads((base / filename).read_text(encoding="utf-8"))
            r = get_rules(fy)
            self.assertEqual(data["financial_year"], r.financial_year)
            self.assertEqual(data["assessment_year"], r.assessment_year)
            self.assertEqual(
                data["new_regime"]["rebate_87a_income_limit_paise"],
                r.new_regime.rebate_87a_income_limit_paise,
            )


if __name__ == "__main__":
    unittest.main()
