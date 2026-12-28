import unittest

from nidhish.ingestion import StatementParser, TaxDocumentVerifier
from nidhish.tax_engine.rules import rupees


class TestIngestion(unittest.TestCase):
    def test_csv_parser_dedup_and_running_balance(self):
        csv_data = (
            "Date,Narration,Debit,Credit,Balance\n"
            "2026-09-01,SALARY NEFT ACME CORP,,100000.00,150000.00\n"
            "2026-09-02,UPI/SWIGGY/BANGALORE,500.00,,149500.00\n"
            "2026-09-02,UPI/SWIGGY/BANGALORE,500.00,,149000.00\n"
        ).encode("utf-8")
        res = StatementParser().parse_csv_bytes(csv_data, account_id="hdfc_01")
        self.assertEqual(len(res.transactions), 3)
        self.assertEqual(res.duplicate_count, 1)
        self.assertEqual(res.total_credits_paise, rupees(100_000))
        self.assertEqual(res.total_debits_paise, rupees(1_000))
        self.assertTrue(res.balance_invariant_ok)

    def test_form_16_verifier_accepts_consistent_doc(self):
        doc = {
            "employee_pan": "ABCDE1234F",
            "employer_tan": "BLRA12345B",
            "gross_salary_paise": rupees(15_00_000),
            "total_deductions_paise": rupees(75_000),
            "taxable_income_paise": rupees(14_25_000),
            "quarterly_tds_paise": [rupees(25_000), rupees(25_000), rupees(25_000), rupees(22_500)],
            "total_tds_deducted_paise": rupees(97_500),
            "form_26as_witness_tds_paise": rupees(97_500),
        }
        rep = TaxDocumentVerifier().verify_form_16(doc)
        self.assertEqual(rep.overall_status, "accept")
        self.assertTrue(rep.arithmetic_invariants_passed)
        self.assertEqual(rep.review_count, 0)

    def test_form_16_verifier_flags_tampered_math_and_bad_pan(self):
        doc = {
            "employee_pan": "INVALID123",
            "employer_tan": "BLRA12345B",
            "gross_salary_paise": rupees(15_00_000),
            "total_deductions_paise": rupees(75_000),
            "taxable_income_paise": rupees(12_00_000),  # Wrong!
            "quarterly_tds_paise": [rupees(20_000), rupees(20_000), rupees(20_000), rupees(20_000)],
            "total_tds_deducted_paise": rupees(95_000),  # Wrong!
        }
        rep = TaxDocumentVerifier().verify_form_16(doc)
        self.assertEqual(rep.overall_status, "send_for_review")
        self.assertFalse(rep.arithmetic_invariants_passed)
        self.assertGreaterEqual(rep.review_count, 3)


if __name__ == "__main__":
    unittest.main()
