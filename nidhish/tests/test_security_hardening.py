from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import unittest

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.rule_updater import ProposedRuleChange, RuleType, SourceAuthorityLevel, VersionedRuleStore


class TestTrackA1SecurityHardening(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(create_app(db_path=":memory:"))

    def test_security_headers_and_docs_gating(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(res.headers.get("x-frame-options"), "DENY")
        self.assertEqual(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
        self.assertIn("camera=()", res.headers.get("permissions-policy", ""))
        self.assertIn("frame-ancestors 'none'", res.headers.get("content-security-policy", ""))

        # Docs disabled when enable_docs=False
        locked_client = TestClient(create_app(db_path=":memory:", enable_docs=False))
        self.assertEqual(locked_client.get("/docs").status_code, 404)
        self.assertEqual(locked_client.get("/redoc").status_code, 404)
        self.assertEqual(locked_client.get("/openapi.json").status_code, 404)

        # Unreachable local LLM probe returns sanitized message without leaking raw OS/httpx exception strings
        probe = self.client.get("/api/v1/ca/copilot/local-llm/status?base_url=http://127.0.0.1:1/v1")
        self.assertEqual(probe.status_code, 200)
        self.assertFalse(probe.json()["reachable"])
        self.assertEqual(probe.json()["error"], "Local AI endpoint is not reachable on localhost.")

    def test_pydantic_max_length_bounds_reject_oversized_inputs(self):
        big_csv = self.client.post(
            "/api/v1/ca/ingestion/parse-statement",
            json={"csv_content": "a" * 2_000_005, "account_id": "acc_1"},
        )
        self.assertEqual(big_csv.status_code, 422)

        big_q = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={"question": "x" * 2_500},
        )
        self.assertEqual(big_q.status_code, 422)

        big_history = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={
                "question": "Which regime is better?",
                "history": [{"role": "user", "content": "hi"}] * 25,
            },
        )
        self.assertEqual(big_history.status_code, 422)

        big_names = self.client.post(
            "/api/v1/ca/copilot/ask",
            json={
                "question": "Which regime is better?",
                "extra_names": ["A" * 150],
            },
        )
        self.assertEqual(big_names.status_code, 422)

    def test_pdf_upload_enforces_strict_magic_header_and_valid_base64(self):
        # Missing hyphen ("%PDF" instead of "%PDF-") must be rejected
        no_hyphen = base64.b64encode(b"%PDF1.7 fake body").decode("ascii")
        res1 = self.client.post(
            "/api/v1/ca/ingestion/parse-pdf",
            json={"pdf_base64": no_hyphen, "account_id": "acc_1"},
        )
        self.assertEqual(res1.status_code, 400)
        self.assertIn("%PDF-", res1.json()["detail"])

        # Arbitrary HTML disguised as PDF base64 must be rejected
        html_b64 = base64.b64encode(b"<html><script>alert(1)</script></html>").decode("ascii")
        res2 = self.client.post(
            "/api/v1/ca/ingestion/parse-pdf",
            json={"pdf_base64": html_b64, "account_id": "acc_1"},
        )
        self.assertEqual(res2.status_code, 400)

        # Invalid base64 returns clean 400 without leaking raw decoder internals
        res3 = self.client.post(
            "/api/v1/ca/ingestion/parse-pdf",
            json={"pdf_base64": "!!!not-base64!!!", "account_id": "acc_1"},
        )
        self.assertEqual(res3.status_code, 400)
        self.assertEqual(res3.json()["detail"], "Invalid base64 PDF payload.")

    def test_sqlite_wal_mode_busy_timeout_and_thread_safe_writes(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = str(Path(tmpdir) / "rules_wal_test.db")
            store = VersionedRuleStore(db_path=db_file)
            try:
                journal_mode = store._conn.execute("PRAGMA journal_mode;").fetchone()[0]
                busy_timeout = store._conn.execute("PRAGMA busy_timeout;").fetchone()[0]
                self.assertEqual(str(journal_mode).lower(), "wal")
                self.assertEqual(int(busy_timeout), 5000)
                before_count = len(store.list_proposals())

                def worker(idx: int) -> str:
                    prop = ProposedRuleChange(
                        rule_id=f"RULE_CONCURRENT_{idx}",
                        rule_type=RuleType.LTCG_EXEMPTION,
                        description=f"Concurrent proposal {idx}",
                        financial_year="FY 2026-27",
                        assessment_year="AY 2027-28",
                        effective_date="2026-04-01",
                        value=12_500_000 + idx * 100,
                        unit="PAISE",
                        source_url="https://incometaxindia.gov.in/notifications/concurrent-test",
                        source_document=f"CBDT Test {idx}",
                        source_publication_date="2026-03-28",
                        raw_content=f"Unique concurrent notification payload #{idx}",
                        authority_level=SourceAuthorityLevel.GAZETTE,
                    )
                    pid, report = store.propose(prop)
                    self.assertTrue(report.passed)
                    return pid

                with ThreadPoolExecutor(max_workers=6) as pool:
                    proposal_ids = list(pool.map(worker, range(12)))

                self.assertEqual(len(set(proposal_ids)), 12)
                self.assertEqual(len(store.list_proposals()), before_count + 12)
            finally:
                store.close()


if __name__ == "__main__":
    unittest.main()
