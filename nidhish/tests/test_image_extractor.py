from __future__ import annotations

import base64
import json
import struct
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zlib

from fastapi.testclient import TestClient

from nidhish.api import create_app
from nidhish.copilot.llm_router import LLMRouterConfig
from nidhish.ingestion.image_extractor import (
    MAX_DECODED_IMAGE_BYTES,
    ImageDocumentExtractor,
    VisionUnavailableError,
    _sanitize_extraction,
    detect_image_mime,
)
from nidhish.security import ProhibitedCredentialError


def _make_png(w: int = 32, h: int = 32) -> bytes:
    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + b"\xff\xff\xff" * w for _ in range(h))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


class _FakeVisionClient:
    def __init__(self, response_text: str) -> None:
        self.response_text = response_text
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **_kwargs):
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=self.response_text))]
        )


class TestImageExtractor(unittest.TestCase):
    def test_detect_image_mime_magic_bytes(self):
        self.assertEqual(detect_image_mime(_make_png()), "image/png")
        self.assertEqual(detect_image_mime(b"\xff\xd8\xff\xe0fakejpeg"), "image/jpeg")
        self.assertEqual(detect_image_mime(b"RIFF\x12\x34\x56\x78WEBPvp8 "), "image/webp")
        self.assertIsNone(detect_image_mime(b'<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'))
        self.assertIsNone(detect_image_mime(b"%PDF-1.7 fake"))
        self.assertIsNone(detect_image_mime(b"<html>not an image</html>"))
        self.assertIsNone(detect_image_mime(b"random bytes"))

    def test_sanitize_extraction_for_all_four_types(self):
        tx = _sanitize_extraction(
            "TRANSACTION",
            {
                "detected_doc_type": "TRANSACTION",
                "confidence": "HIGH",
                "summary": "Swiggy order",
                "fields": {
                    "tx_type": "EXPENSE",
                    "amount_rupees": "549.50",
                    "date": "2026-12-10",
                    "merchant_or_description": "Swiggy",
                    "category_hint": "Food",
                },
            },
            provider_used="mock:vision",
        )
        self.assertEqual(tx.fields["amount_rupees"], 549.5)
        self.assertEqual(tx.fields_to_verify, [])

        dep = _sanitize_extraction(
            "DEPOSIT",
            {
                "confidence": "MEDIUM",
                "fields": {
                    "deposit_type": "FD",
                    "institution": "HDFC Bank",
                    "amount_rupees": -100,
                    "interest_rate_percent": 7.1,
                    "start_date": "2026-06-01",
                    "maturity_date": "2026-01-01",
                },
            },
            provider_used="mock:vision",
        )
        self.assertIsNone(dep.fields["amount_rupees"])
        self.assertIn("amount_rupees", dep.fields_to_verify)
        self.assertTrue(any("Maturity date" in w for w in dep.warnings))

        loan = _sanitize_extraction(
            "LOAN",
            {
                "confidence": "HIGH",
                "fields": {
                    "institution": "SBI",
                    "loan_type": "HOME_LOAN",
                    "interest_type": "FLOATING_REPO_LINKED",
                    "original_principal_rupees": 5000000,
                    "interest_rate_percent": 8.4,
                    "original_tenure_months": 240,
                },
            },
            provider_used="mock:vision",
        )
        self.assertEqual(loan.fields["loan_type"], "HOME_LOAN")
        self.assertEqual(loan.fields_to_verify, [])

        f16 = _sanitize_extraction(
            "FORM_16",
            {
                "confidence": "MEDIUM",
                "fields": {
                    "employee_pan": "abcde1234f",
                    "employer_tan": "BLRA12345B",
                    "gross_salary_rupees": 1500000,
                    "total_deductions_rupees": 75000,
                    "taxable_income_rupees": 1200000,  # intentional mismatch
                    "total_tds_deducted_rupees": 90000,
                },
            },
            provider_used="mock:vision",
        )
        self.assertEqual(f16.fields["employee_pan"], "ABCDE1234F")
        self.assertTrue(any("Form 16 math check" in w and "₹" in w for w in f16.warnings))
        self.assertIn("taxable_income_rupees", f16.fields_to_verify)

    def test_extractor_parses_markdown_fenced_json_and_blocks_secrets(self):
        cfg = LLMRouterConfig("groq", "qwen/qwen3.8-27b", "https://api.groq.com/openai/v1", "fake-key")
        fenced = '```json\n' + json.dumps({
            "detected_doc_type": "TRANSACTION",
            "confidence": "HIGH",
            "summary": "Coffee receipt",
            "fields": {"tx_type": "EXPENSE", "amount_rupees": 250, "date": "2026-12-20", "merchant_or_description": "Third Wave Coffee"},
        }) + '\n```'
        extractor = ImageDocumentExtractor(llm_config=cfg, client_factory=lambda _c: _FakeVisionClient(fenced))
        res = extractor.extract(_make_png(), "image/png", "TRANSACTION")
        self.assertEqual(res.fields["merchant_or_description"], "Third Wave Coffee")
        self.assertEqual(res.provider_used, "groq:qwen/qwen3.8-27b")

        bad_json = json.dumps({
            "detected_doc_type": "TRANSACTION",
            "fields": {"merchant_or_description": "UPI PIN is 1234"},
        })
        bad_extractor = ImageDocumentExtractor(llm_config=cfg, client_factory=lambda _c: _FakeVisionClient(bad_json))
        with self.assertRaises(ProhibitedCredentialError):
            bad_extractor.extract(_make_png(), "image/png", "TRANSACTION")

        det_cfg = LLMRouterConfig("deterministic", "det", "", "")
        with self.assertRaises(VisionUnavailableError):
            ImageDocumentExtractor(llm_config=det_cfg).extract(_make_png(), "image/png", "TRANSACTION")

    def test_extract_image_endpoint_validations_and_success(self):
        client = TestClient(create_app(db_path=":memory:"))

        # Invalid base64 -> 400
        self.assertEqual(
            client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": "!!!bad!!!"}).status_code,
            400,
        )
        # SVG payload rejected -> 400
        svg_b64 = base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').decode("ascii")
        self.assertEqual(
            client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": svg_b64}).status_code,
            400,
        )
        # Non-image magic bytes (PDF disguised as image) -> 400
        pdf_b64 = base64.b64encode(b"%PDF-1.7 fake").decode("ascii")
        self.assertEqual(
            client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": pdf_b64}).status_code,
            400,
        )
        # Extra field forbidden -> 422
        png_b64 = base64.b64encode(_make_png()).decode("ascii")
        self.assertEqual(
            client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": png_b64, "extra": 1}).status_code,
            422,
        )
        # Oversized decoded image -> 413
        big_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * (MAX_DECODED_IMAGE_BYTES + 10)).decode("ascii")
        self.assertEqual(
            client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": big_b64}).status_code,
            413,
        )
        # Deterministic server returns 503 cleanly
        with patch.dict("os.environ", {"FINPILOT_LLM_PROVIDER": "deterministic", "GROQ_API_KEY": ""}, clear=False):
            r503 = client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": png_b64})
            self.assertEqual(r503.status_code, 503)

    def test_extract_image_rate_limit_429(self):
        client = TestClient(create_app(db_path=":memory:"))
        png_b64 = base64.b64encode(_make_png()).decode("ascii")

        with patch.dict("os.environ", {"FINPILOT_LLM_PROVIDER": "deterministic", "GROQ_API_KEY": ""}, clear=False):
            for _ in range(10):
                res = client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": png_b64})
                self.assertEqual(res.status_code, 503)

            r429 = client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": png_b64})
            self.assertEqual(r429.status_code, 429)
            self.assertIn("Too many image scan requests", r429.json()["detail"])

            # Fresh app instance resets its per-instance rate limit window cleanly
            fresh_client = TestClient(create_app(db_path=":memory:"))
            r_fresh = fresh_client.post("/api/v1/ca/ingestion/extract-image", json={"doc_type": "TRANSACTION", "image_base64": png_b64})
            self.assertEqual(r_fresh.status_code, 503)

    def test_extract_image_requires_internal_auth_in_production(self):
        png_b64 = base64.b64encode(_make_png()).decode("ascii")
        env = {
            "FINPILOT_ENV": "production",
            "FINPILOT_INTERNAL_CA_TOKEN": "prod-vision-secret-token",
            "FINPILOT_LLM_PROVIDER": "deterministic",
            "GROQ_API_KEY": "",
        }
        with patch.dict("os.environ", env, clear=False):
            client = TestClient(create_app(db_path=":memory:"))

            r_missing = client.post(
                "/api/v1/ca/ingestion/extract-image",
                json={"doc_type": "TRANSACTION", "image_base64": png_b64},
            )
            self.assertEqual(r_missing.status_code, 401)

            r_wrong = client.post(
                "/api/v1/ca/ingestion/extract-image",
                headers={"X-FinPilot-Internal-Token": "wrong-token"},
                json={"doc_type": "TRANSACTION", "image_base64": png_b64},
            )
            self.assertEqual(r_wrong.status_code, 403)

            r_authed = client.post(
                "/api/v1/ca/ingestion/extract-image",
                headers={"X-FinPilot-Internal-Token": "prod-vision-secret-token"},
                json={"doc_type": "TRANSACTION", "image_base64": png_b64},
            )
            self.assertEqual(r_authed.status_code, 503)
            self.assertNotIn("GEMINI_API_KEY", r_authed.json()["detail"])
            self.assertIn("unavailable", r_authed.json()["detail"].lower())

    def test_auto_detect_provider_and_vision_model_override(self):
        # Unset FINPILOT_LLM_PROVIDER + GEMINI_API_KEY set -> auto-detects gemini
        with patch.dict(
            "os.environ",
            {
                "FINPILOT_LLM_PROVIDER": "",
                "GEMINI_API_KEY": "fake-gemini-key",
                "GROQ_API_KEY": "",
                "FINPILOT_VISION_MODEL": "",
                "VISION_MODEL": "",
            },
            clear=False,
        ):
            cfg = ImageDocumentExtractor()._resolve_config()
            self.assertEqual(cfg.provider, "gemini")
            self.assertEqual(cfg.api_key, "fake-gemini-key")

        # Unset FINPILOT_LLM_PROVIDER + GROQ_API_KEY set + GROQ_VISION_MODEL override
        with patch.dict(
            "os.environ",
            {
                "FINPILOT_LLM_PROVIDER": "",
                "GEMINI_API_KEY": "",
                "GROQ_API_KEY": "fake-groq-key",
                "GROQ_MODEL": "llama-3.3-70b-versatile",
                "GROQ_VISION_MODEL": "meta-llama/llama-4-scout-17b-16e-instruct",
                "FINPILOT_VISION_MODEL": "",
                "VISION_MODEL": "",
            },
            clear=False,
        ):
            cfg = ImageDocumentExtractor()._resolve_config()
            self.assertEqual(cfg.provider, "groq")
            self.assertEqual(cfg.model, "meta-llama/llama-4-scout-17b-16e-instruct")
            self.assertEqual(cfg.api_key, "fake-groq-key")

        # Explicit FINPILOT_LLM_PROVIDER=deterministic still disables vision even if a key is present
        with patch.dict(
            "os.environ",
            {
                "FINPILOT_LLM_PROVIDER": "deterministic",
                "GEMINI_API_KEY": "fake-gemini-key",
                "FINPILOT_VISION_PROVIDER": "",
            },
            clear=False,
        ):
            cfg = ImageDocumentExtractor()._resolve_config()
            self.assertEqual(cfg.provider, "deterministic")

    def test_dev_503_message_is_helpful(self):
        client = TestClient(create_app(db_path=":memory:"))
        png_b64 = base64.b64encode(_make_png()).decode("ascii")
        with patch.dict(
            "os.environ",
            {
                "FINPILOT_ENV": "development",
                "NODE_ENV": "development",
                "FINPILOT_LLM_PROVIDER": "deterministic",
                "GEMINI_API_KEY": "",
                "GROQ_API_KEY": "",
            },
            clear=False,
        ):
            r503 = client.post(
                "/api/v1/ca/ingestion/extract-image",
                json={"doc_type": "TRANSACTION", "image_base64": png_b64},
            )
            self.assertEqual(r503.status_code, 503)
            self.assertIn("manually", r503.json()["detail"].lower())


if __name__ == "__main__":
    unittest.main()
