from __future__ import annotations

import os
from pathlib import Path
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.api.app import MAX_REQUEST_BODY_BYTES
from nidhish.copilot import FreeLLMRouter, LLMRouterConfig, is_allowed_local_llm_url
from nidhish.tax_engine.rules import rupees


class TestProdIntegrationSecurity(unittest.TestCase):
    def _sample_rule_proposal(self, rule_id: str = "PROD_TEST_RULE") -> dict:
        return {
            "rule_id": rule_id,
            "rule_type": "LTCG_EXEMPTION",
            "description": "Production auth test rule",
            "financial_year": "FY 2026-27",
            "assessment_year": "AY 2027-28",
            "effective_date": "2026-04-01",
            "value": 12_500_000,
            "unit": "PAISE",
            "source_url": "https://incometaxindia.gov.in/notifications/prod-auth-test",
            "source_document": "CBDT Test Notification",
            "source_publication_date": "2026-03-28",
            "raw_content": f"Official notification content for {rule_id}",
            "authority_level": "GAZETTE",
        }

    def test_internal_ca_and_rule_writes_require_token(self):
        client = TestClient(create_app(db_path=":memory:", internal_auth_token="super-secret-ca-token"))

        # Missing token -> 401
        self.assertEqual(client.get("/api/v1/internal/ca/tax-summary").status_code, 401)
        self.assertEqual(client.get("/api/v1/internal/ca/tax-deductions/loans-deposits").status_code, 401)
        self.assertEqual(client.get("/api/v1/internal/ca/tax-rules/status").status_code, 401)
        self.assertEqual(
            client.post("/api/v1/ca/rules/propose", json=self._sample_rule_proposal()).status_code,
            401,
        )

        # Wrong token -> 403
        bad_headers = {"X-FinPilot-Internal-Token": "wrong-token"}
        self.assertEqual(client.get("/api/v1/internal/ca/tax-summary", headers=bad_headers).status_code, 403)
        self.assertEqual(
            client.post("/api/v1/ca/rules/propose", json=self._sample_rule_proposal(), headers=bad_headers).status_code,
            403,
        )

        # Valid X-FinPilot-Internal-Token -> 200
        ok_headers = {"X-FinPilot-Internal-Token": "super-secret-ca-token"}
        self.assertEqual(client.get("/api/v1/internal/ca/tax-summary", headers=ok_headers).status_code, 200)

        # Valid Authorization: Bearer token -> 200
        bearer_headers = {"Authorization": "Bearer super-secret-ca-token"}
        self.assertEqual(client.get("/api/v1/internal/ca/tax-rules/status", headers=bearer_headers).status_code, 200)

        # Public UI aliases remain accessible without internal S2S token
        self.assertEqual(client.get("/api/v1/ca/tax-summary").status_code, 200)
        self.assertEqual(client.get("/api/v1/ca/tax-rules/status").status_code, 200)

    def test_internal_cfo_token_env_fallback_matches_track_a2_bridge(self):
        with patch.dict(
            os.environ,
            {
                "FINPILOT_INTERNAL_CA_TOKEN": "",
                "FINPILOT_INTERNAL_CFO_TOKEN": "shared-bridge-token-a2",
            },
            clear=False,
        ):
            client = TestClient(create_app(db_path=":memory:"))
            self.assertEqual(client.get("/api/v1/internal/ca/tax-summary").status_code, 401)
            self.assertEqual(
                client.get(
                    "/api/v1/internal/ca/tax-summary",
                    headers={"X-FinPilot-Internal-Token": "wrong"},
                ).status_code,
                403,
            )
            self.assertEqual(
                client.get(
                    "/api/v1/internal/ca/tax-summary",
                    headers={"X-FinPilot-Internal-Token": "shared-bridge-token-a2"},
                ).status_code,
                200,
            )

    def test_production_fails_closed_without_internal_token(self):
        with patch.dict(os.environ, {"FINPILOT_ENV": "production", "FINPILOT_INTERNAL_CA_TOKEN": ""}, clear=False):
            client = TestClient(create_app(db_path=":memory:"))
            r1 = client.get("/api/v1/internal/ca/tax-summary")
            self.assertEqual(r1.status_code, 403)
            r2 = client.post("/api/v1/ca/rules/propose", json=self._sample_rule_proposal())
            self.assertEqual(r2.status_code, 403)

    def test_approve_rule_derives_approved_by_from_verified_caller(self):
        client = TestClient(create_app(db_path=":memory:", internal_auth_token="approver-secret"))
        headers = {"X-FinPilot-Internal-Token": "approver-secret", "X-FinPilot-Actor": "ca-lead@finpilot"}

        prop_res = client.post("/api/v1/ca/rules/propose", json=self._sample_rule_proposal("APPROVAL_ACTOR_TEST"), headers=headers)
        self.assertEqual(prop_res.status_code, 200)
        pid = prop_res.json()["proposal_id"]

        # Client attempting to spoof approved_by is rejected by extra="forbid"
        spoof_res = client.post(
            f"/api/v1/ca/rules/{pid}/approve",
            json={"approved_by": "Fake-Admin"},
            headers=headers,
        )
        self.assertEqual(spoof_res.status_code, 422)

        # Valid empty body derives approved_by from verified caller in audit log
        approve_res = client.post(f"/api/v1/ca/rules/{pid}/approve", json={}, headers=headers)
        self.assertEqual(approve_res.status_code, 200)
        audit_entries = client.get("/api/v1/ca/rules/audit-log").json()["audit_log"]
        match = next(e for e in audit_entries if e["rule_id"] == "APPROVAL_ACTOR_TEST" and e["action"] == "COMMIT")
        self.assertIn("ca-lead@finpilot", match["approved_by"])

    def test_schemas_forbid_extra_fields(self):
        client = TestClient(create_app(db_path=":memory:"))
        self.assertEqual(
            client.post(
                "/api/v1/ca/compare-regimes",
                json={"gross_income_paise": rupees(10_00_000), "unexpected_field": 123},
            ).status_code,
            422,
        )
        self.assertEqual(
            client.post(
                "/api/v1/ca/tax-summary",
                json={"salary_gross_paise": rupees(10_00_000), "hack": True},
            ).status_code,
            422,
        )
        self.assertEqual(
            client.post(
                "/api/v1/ca/copilot/ask",
                json={"question": "What is my net worth?", "unknown": "x"},
            ).status_code,
            422,
        )

    def test_chunked_body_over_8mb_returns_413(self):
        client = TestClient(create_app(db_path=":memory:"))

        def large_stream():
            chunk = b"a" * (1024 * 1024)
            for _ in range((MAX_REQUEST_BODY_BYTES // len(chunk)) + 1):
                yield chunk

        resp = client.post(
            "/api/v1/ca/ingestion/parse-statement",
            content=large_stream(),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(resp.status_code, 413)

    def test_error_responses_do_not_leak_raw_exception_strings(self):
        client = TestClient(create_app(db_path=":memory:"))
        res = client.post(
            "/api/v1/ca/compare-regimes",
            json={"gross_income_paise": rupees(10_00_000), "financial_year": "FY 1899-00-SENTINEL"},
        )
        self.assertEqual(res.status_code, 400)
        self.assertNotIn("SENTINEL", res.json()["detail"])

        missing_rule = client.post("/api/v1/ca/rules/nonexistent-id-sentinel/approve", json={})
        self.assertEqual(missing_rule.status_code, 404)
        self.assertNotIn("nonexistent-id-sentinel", missing_rule.json()["detail"])

    def test_local_llm_port_allowlist_and_prod_disable(self):
        self.assertTrue(is_allowed_local_llm_url("http://localhost:11434/v1"))
        self.assertTrue(is_allowed_local_llm_url("http://127.0.0.1:1234/v1"))
        self.assertFalse(is_allowed_local_llm_url("http://127.0.0.1:3000/v1"))
        self.assertFalse(is_allowed_local_llm_url("http://localhost:5432/v1"))
        self.assertFalse(is_allowed_local_llm_url("http://localhost/v1"))

        router = FreeLLMRouter(config=LLMRouterConfig("deterministic", "det", "", ""))
        with self.assertRaises(ValueError):
            router.synthesize_chat(
                messages=[{"role": "user", "content": "hi"}],
                fallback_text="fb",
                local_llm_url="http://127.0.0.1:3000/v1",
            )

        with patch.dict(os.environ, {"FINPILOT_ENV": "production"}, clear=False):
            with self.assertRaises(ValueError):
                router.synthesize_chat(
                    messages=[{"role": "user", "content": "hi"}],
                    fallback_text="fb",
                    local_llm_url="http://localhost:11434/v1",
                )
            client = TestClient(create_app(db_path=":memory:"))
            probe = client.get("/api/v1/ca/copilot/local-llm/status?base_url=http://localhost:11434/v1")
            self.assertEqual(probe.status_code, 200)
            self.assertFalse(probe.json()["reachable"])
            self.assertIn("disabled in production", probe.json()["error"])

    def test_web_ui_uses_relative_ca_routes_and_mobile_media_query(self):
        import re

        html_path = Path(__file__).resolve().parent.parent / "web" / "index.html"
        html = html_path.read_text(encoding="utf-8")
        self.assertNotIn(":8000", html)
        self.assertNotIn('href="http://localhost:3000"', html)
        self.assertIn('id="cfo-workspace-link" href="/?app=1"', html)
        self.assertNotIn("fetch('/health')", html)
        self.assertIn("fetch('/api/v1/ca/health')", html)
        self.assertIn("@media (max-width: 480px)", html)

        # Verify every non-mutation /api/v1/ route used by index.html is in Track A2's ALLOWED_CA_BRIDGE_ROUTES
        bridge_ts = (Path(__file__).resolve().parent.parent.parent / "src" / "services" / "ca-bridge.service.ts").read_text(encoding="utf-8")
        allowed_paths = set(re.findall(r"'(?:GET|POST) (/api/v1/[^']+)'", bridge_ts))
        used_paths = set(re.findall(r"['\"](/api/v1/[^'\"?]+)", html))
        mutation_routes = {"/api/v1/ca/rules/propose", "/api/v1/ca/rules/", "/api/v1/ca", "/api/v1/internal/ca"}
        for path in used_paths:
            if path in mutation_routes:
                continue
            self.assertIn(path, allowed_paths, msg=f"UI route {path} missing from ALLOWED_CA_BRIDGE_ROUTES")
        self.assertIn("overflow-x: clip", html)
        self.assertIn("font-size: 16px", html)
        self.assertIn("CA_TAX_BASE", html)

    def test_public_tax_summary_rejects_unauthenticated_sync_to_cfo(self):
        client = TestClient(create_app(db_path=":memory:", internal_auth_token="sync-guard-secret"))

        # Read-only public tax-summary succeeds without token
        self.assertEqual(client.get("/api/v1/ca/tax-summary").status_code, 200)
        self.assertEqual(
            client.post("/api/v1/ca/tax-summary", json={"salary_gross_paise": rupees(10_00_000), "sync_to_cfo": False}).status_code,
            200,
        )

        # Writeback sync_to_cfo=True requires internal auth (401 missing, 403 invalid, 200 valid)
        self.assertEqual(client.get("/api/v1/ca/tax-summary?sync_to_cfo=true").status_code, 401)
        self.assertEqual(
            client.post("/api/v1/ca/tax-summary", json={"salary_gross_paise": rupees(10_00_000), "sync_to_cfo": True}).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                "/api/v1/ca/tax-summary",
                json={"salary_gross_paise": rupees(10_00_000), "sync_to_cfo": True},
                headers={"X-FinPilot-Internal-Token": "wrong-token"},
            ).status_code,
            403,
        )
        self.assertEqual(
            client.post(
                "/api/v1/ca/tax-summary",
                json={"salary_gross_paise": rupees(10_00_000), "sync_to_cfo": True},
                headers={"X-FinPilot-Internal-Token": "sync-guard-secret"},
            ).status_code,
            200,
        )

    def test_production_masks_cfo_base_url_and_disables_docs_by_default(self):
        with patch.dict(os.environ, {"FINPILOT_ENV": "production", "FINPILOT_ENABLE_DOCS": ""}, clear=False):
            client = TestClient(create_app(db_path=":memory:"))
            h1 = client.get("/health").json()
            h2 = client.get("/api/v1/ca/health").json()
            self.assertIsNone(h1["cfo_base_url"])
            self.assertIsNone(h2["cfo_base_url"])
            self.assertEqual(client.get("/docs").status_code, 404)
            self.assertEqual(client.get("/redoc").status_code, 404)
            self.assertEqual(client.get("/openapi.json").status_code, 404)

    def test_requirements_pinned_and_dockerfile_non_root_proxy_headers(self):
        nidhish_dir = Path(__file__).resolve().parent.parent
        reqs = [
            line.strip()
            for line in (nidhish_dir / "requirements.txt").read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        self.assertGreater(len(reqs), 0)
        for line in reqs:
            self.assertIn("==", line, msg=f"Unpinned requirement: {line}")

        dockerfile = (nidhish_dir / "Dockerfile").read_text(encoding="utf-8")
        self.assertIn("USER finpilot", dockerfile)
        self.assertIn("--proxy-headers", dockerfile)
        self.assertIn("EXPOSE 8000", dockerfile)


if __name__ == "__main__":
    unittest.main()
