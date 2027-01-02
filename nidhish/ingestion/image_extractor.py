from __future__ import annotations

import base64
from dataclasses import asdict, dataclass
from datetime import date
import json
import logging
import math
import os
import re
from typing import Any, Callable, Optional

from nidhish.copilot.llm_router import LLMRouterConfig
from nidhish.security import ProhibitedCredentialError, assert_no_prohibited_credentials

logger = logging.getLogger(__name__)

MAX_DECODED_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB decoded image ceiling

SUPPORTED_DOC_TYPES = frozenset({"AUTO", "TRANSACTION", "DEPOSIT", "LOAN", "FORM_16"})
_VALID_TX_TYPES = frozenset({"EXPENSE", "INCOME", "TRANSFER"})
_VALID_DEPOSIT_TYPES = frozenset({"FD", "RD"})
_VALID_LOAN_TYPES = frozenset(
    {
        "HOME_LOAN",
        "PERSONAL_LOAN",
        "VEHICLE_LOAN",
        "EDUCATION_LOAN",
        "GOLD_LOAN",
        "BUSINESS_LOAN",
        "CREDIT_CARD",
    }
)
_VALID_INTEREST_TYPES = frozenset({"FLOATING_REPO_LINKED", "FIXED"})
_VALID_CONFIDENCE = frozenset({"HIGH", "MEDIUM", "LOW"})

_PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
_TAN_RE = re.compile(r"^[A-Z]{4}[0-9]{5}[A-Z]$")
_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*(.*?)\s*```$", re.DOTALL | re.IGNORECASE)

_DOC_SCHEMAS: dict[str, str] = {
    "TRANSACTION": (
        '{"detected_doc_type":"TRANSACTION","confidence":"HIGH|MEDIUM|LOW","summary":"short note",'
        '"warnings":[],"fields":{"tx_type":"EXPENSE|INCOME|TRANSFER","amount_rupees":number|null,'
        '"date":"YYYY-MM-DD"|null,"merchant_or_description":"string"|null,"category_hint":"string"|null}}'
    ),
    "DEPOSIT": (
        '{"detected_doc_type":"DEPOSIT","confidence":"HIGH|MEDIUM|LOW","summary":"short note",'
        '"warnings":[],"fields":{"deposit_type":"FD|RD","name":"string"|null,"institution":"string"|null,'
        '"amount_rupees":number|null,"interest_rate_percent":number|null,"start_date":"YYYY-MM-DD"|null,'
        '"tenure_months":integer|null,"maturity_date":"YYYY-MM-DD"|null}}'
    ),
    "LOAN": (
        '{"detected_doc_type":"LOAN","confidence":"HIGH|MEDIUM|LOW","summary":"short note",'
        '"warnings":[],"fields":{"name":"string"|null,"institution":"string"|null,'
        '"loan_type":"HOME_LOAN|PERSONAL_LOAN|VEHICLE_LOAN|EDUCATION_LOAN|GOLD_LOAN|BUSINESS_LOAN|CREDIT_CARD",'
        '"interest_type":"FLOATING_REPO_LINKED|FIXED","original_principal_rupees":number|null,'
        '"outstanding_rupees":number|null,"interest_rate_percent":number|null,'
        '"original_tenure_months":integer|null,"remaining_tenure_months":integer|null,'
        '"emi_rupees":number|null,"start_date":"YYYY-MM-DD"|null}}'
    ),
    "FORM_16": (
        '{"detected_doc_type":"FORM_16","confidence":"HIGH|MEDIUM|LOW","summary":"short note",'
        '"warnings":[],"fields":{"employee_pan":"string"|null,"employer_tan":"string"|null,'
        '"gross_salary_rupees":number|null,"total_deductions_rupees":number|null,'
        '"taxable_income_rupees":number|null,"total_tds_deducted_rupees":number|null}}'
    ),
    "AUTO": (
        'Detect which type applies ("TRANSACTION", "DEPOSIT", "LOAN", or "FORM_16") and return JSON '
        'matching that type: {"detected_doc_type":"TRANSACTION|DEPOSIT|LOAN|FORM_16",'
        '"confidence":"HIGH|MEDIUM|LOW","summary":"short note","warnings":[],"fields":{...}}'
    ),
}

_SYSTEM_PROMPT = (
    "You extract structured Indian personal finance fields from document images. "
    "Return ONLY valid JSON with no markdown prose. "
    "Never guess, invent, or hallucinate unreadable values — return null for anything unclear or missing. "
    "All monetary amounts must be plain numeric rupees (no commas, no currency symbols). "
    "All dates must be ISO YYYY-MM-DD. Never output PINs, OTPs, CVVs, or passwords."
)


class VisionUnavailableError(RuntimeError):
    """Raised when no Vision-capable LLM provider is configured on the server."""


@dataclass(frozen=True)
class ImageExtractionResult:
    detected_doc_type: str
    confidence: str
    provider_used: str
    fields: dict[str, Any]
    fields_to_verify: list[str]
    warnings: list[str]
    summary: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def detect_image_mime(raw: bytes) -> Optional[str]:
    """Validate image file format strictly using magic bytes (ignores untrusted MIME headers)."""
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def _parse_json_response(raw_text: str) -> dict[str, Any]:
    cleaned = (raw_text or "").strip()
    fence = _JSON_FENCE_RE.match(cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    if not cleaned.startswith("{"):
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start >= 0 and end > start:
            cleaned = cleaned[start : end + 1]
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Vision output must be a JSON object.")
    return parsed


def _clean_str(value: Any, max_len: int = 120) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    assert_no_prohibited_credentials(text)
    return text[:max_len]


def _clean_non_neg_number(
    value: Any,
    field_name: str,
    warnings: list[str],
    *,
    as_int: bool = False,
    max_value: Optional[float] = None,
) -> Optional[int | float]:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        warnings.append(f"Ignored invalid boolean value for {field_name}.")
        return None
    try:
        cleaned = str(value).replace(",", "").replace("₹", "").strip()
        num = float(cleaned)
    except (TypeError, ValueError):
        warnings.append(f"Could not parse numeric value for {field_name}.")
        return None
    if not math.isfinite(num) or num < 0:
        warnings.append(f"Ignored invalid or negative value for {field_name}.")
        return None
    if max_value is not None and num > max_value:
        warnings.append(f"Ignored out-of-bounds value for {field_name}.")
        return None
    return int(round(num)) if as_int else round(num, 2)


def _clean_iso_date(value: Any, field_name: str, warnings: list[str]) -> Optional[str]:
    if value is None or str(value).strip() == "":
        return None
    text = str(value).strip()
    try:
        parsed = date.fromisoformat(text)
        return parsed.isoformat()
    except ValueError:
        warnings.append(f"Unrecognized date format for {field_name}; please enter manually.")
        return None


def _sanitize_extraction(
    requested_type: str,
    raw_payload: dict[str, Any],
    provider_used: str,
) -> ImageExtractionResult:
    warnings: list[str] = []
    raw_warnings = raw_payload.get("warnings")
    if isinstance(raw_warnings, list):
        for w in raw_warnings[:8]:
            ws = _clean_str(w, max_len=200)
            if ws:
                warnings.append(ws)

    raw_detected = str(raw_payload.get("detected_doc_type") or "").strip().upper()
    if requested_type != "AUTO":
        doc_type = requested_type
    elif raw_detected in ("TRANSACTION", "DEPOSIT", "LOAN", "FORM_16"):
        doc_type = raw_detected
    else:
        doc_type = "TRANSACTION"
        warnings.append("Document type could not be detected with certainty; defaulted to Transaction.")

    raw_conf = str(raw_payload.get("confidence") or "MEDIUM").strip().upper()
    confidence = raw_conf if raw_conf in _VALID_CONFIDENCE else "MEDIUM"
    summary = _clean_str(raw_payload.get("summary"), max_len=240) or f"Extracted {doc_type.replace('_', ' ').title()} details."

    raw_fields = raw_payload.get("fields")
    rf = raw_fields if isinstance(raw_fields, dict) else {}
    fields: dict[str, Any] = {}
    verify: list[str] = []

    if doc_type == "TRANSACTION":
        tx_type = str(rf.get("tx_type") or "EXPENSE").strip().upper()
        if tx_type not in _VALID_TX_TYPES:
            tx_type = "EXPENSE"
            verify.append("tx_type")
        amount = _clean_non_neg_number(rf.get("amount_rupees"), "amount_rupees", warnings)
        tx_date = _clean_iso_date(rf.get("date"), "date", warnings)
        desc = _clean_str(rf.get("merchant_or_description"), max_len=120)
        cat_hint = _clean_str(rf.get("category_hint"), max_len=60)
        fields = {
            "tx_type": tx_type,
            "amount_rupees": amount,
            "date": tx_date,
            "merchant_or_description": desc,
            "category_hint": cat_hint,
        }
        for key in ("amount_rupees", "date", "merchant_or_description"):
            if fields[key] is None:
                verify.append(key)

    elif doc_type == "DEPOSIT":
        dep_type = str(rf.get("deposit_type") or "FD").strip().upper()
        if dep_type not in _VALID_DEPOSIT_TYPES:
            dep_type = "FD"
            verify.append("deposit_type")
        start_d = _clean_iso_date(rf.get("start_date"), "start_date", warnings)
        mat_d = _clean_iso_date(rf.get("maturity_date"), "maturity_date", warnings)
        if start_d and mat_d and mat_d <= start_d:
            warnings.append("Maturity date should be after start date; please verify both dates.")
            verify.extend(["start_date", "maturity_date"])
        fields = {
            "deposit_type": dep_type,
            "name": _clean_str(rf.get("name"), max_len=100),
            "institution": _clean_str(rf.get("institution"), max_len=80),
            "amount_rupees": _clean_non_neg_number(rf.get("amount_rupees"), "amount_rupees", warnings),
            "interest_rate_percent": _clean_non_neg_number(
                rf.get("interest_rate_percent"), "interest_rate_percent", warnings, max_value=50.0
            ),
            "start_date": start_d,
            "tenure_months": _clean_non_neg_number(
                rf.get("tenure_months"), "tenure_months", warnings, as_int=True, max_value=600
            ),
            "maturity_date": mat_d,
        }
        for key in ("institution", "amount_rupees", "interest_rate_percent", "start_date"):
            if fields[key] is None and key not in verify:
                verify.append(key)

    elif doc_type == "LOAN":
        loan_type = str(rf.get("loan_type") or "HOME_LOAN").strip().upper()
        if loan_type not in _VALID_LOAN_TYPES:
            loan_type = "PERSONAL_LOAN"
            verify.append("loan_type")
        int_type = str(rf.get("interest_type") or "FLOATING_REPO_LINKED").strip().upper()
        if int_type not in _VALID_INTEREST_TYPES:
            int_type = "FLOATING_REPO_LINKED"
            verify.append("interest_type")
        fields = {
            "name": _clean_str(rf.get("name"), max_len=100),
            "institution": _clean_str(rf.get("institution"), max_len=80),
            "loan_type": loan_type,
            "interest_type": int_type,
            "original_principal_rupees": _clean_non_neg_number(
                rf.get("original_principal_rupees"), "original_principal_rupees", warnings
            ),
            "outstanding_rupees": _clean_non_neg_number(
                rf.get("outstanding_rupees"), "outstanding_rupees", warnings
            ),
            "interest_rate_percent": _clean_non_neg_number(
                rf.get("interest_rate_percent"), "interest_rate_percent", warnings, max_value=100.0
            ),
            "original_tenure_months": _clean_non_neg_number(
                rf.get("original_tenure_months"), "original_tenure_months", warnings, as_int=True, max_value=600
            ),
            "remaining_tenure_months": _clean_non_neg_number(
                rf.get("remaining_tenure_months"), "remaining_tenure_months", warnings, as_int=True, max_value=600
            ),
            "emi_rupees": _clean_non_neg_number(rf.get("emi_rupees"), "emi_rupees", warnings),
            "start_date": _clean_iso_date(rf.get("start_date"), "start_date", warnings),
        }
        for key in ("institution", "original_principal_rupees", "interest_rate_percent", "original_tenure_months"):
            if fields[key] is None and key not in verify:
                verify.append(key)

    elif doc_type == "FORM_16":
        pan_raw = _clean_str(rf.get("employee_pan"), max_len=20)
        tan_raw = _clean_str(rf.get("employer_tan"), max_len=20)
        pan = pan_raw.upper() if pan_raw else None
        tan = tan_raw.upper() if tan_raw else None
        if pan and not _PAN_RE.match(pan):
            warnings.append("Extracted PAN does not match standard format (ABCDE1234F); please verify.")
            verify.append("employee_pan")
        if tan and not _TAN_RE.match(tan):
            warnings.append("Extracted TAN does not match standard format (ABCD12345E); please verify.")
            verify.append("employer_tan")
        gross = _clean_non_neg_number(rf.get("gross_salary_rupees"), "gross_salary_rupees", warnings)
        ded = _clean_non_neg_number(rf.get("total_deductions_rupees"), "total_deductions_rupees", warnings)
        taxable = _clean_non_neg_number(rf.get("taxable_income_rupees"), "taxable_income_rupees", warnings)
        tds = _clean_non_neg_number(rf.get("total_tds_deducted_rupees"), "total_tds_deducted_rupees", warnings)
        if gross is not None and ded is not None and taxable is not None:
            expected_taxable = gross - ded
            if abs(expected_taxable - taxable) > 10:
                warnings.append(
                    f"Form 16 math check: Gross (₹{gross:,.0f}) - Deductions (₹{ded:,.0f}) != Taxable (₹{taxable:,.0f})."
                )
                for k in ("gross_salary_rupees", "total_deductions_rupees", "taxable_income_rupees"):
                    if k not in verify:
                        verify.append(k)
        fields = {
            "employee_pan": pan,
            "employer_tan": tan,
            "gross_salary_rupees": gross,
            "total_deductions_rupees": ded,
            "taxable_income_rupees": taxable,
            "total_tds_deducted_rupees": tds,
        }
        for key in ("gross_salary_rupees", "taxable_income_rupees", "total_tds_deducted_rupees"):
            if fields[key] is None and key not in verify:
                verify.append(key)

    return ImageExtractionResult(
        detected_doc_type=doc_type,
        confidence=confidence,
        provider_used=provider_used,
        fields=fields,
        fields_to_verify=verify,
        warnings=warnings,
        summary=summary,
    )


class ImageDocumentExtractor:
    """In-memory Vision AI extractor with deterministic validation gates."""

    def __init__(
        self,
        llm_config: Optional[LLMRouterConfig] = None,
        client_factory: Optional[Callable[[LLMRouterConfig], Any]] = None,
    ) -> None:
        self._explicit_config = llm_config
        self._client_factory = client_factory

    def _resolve_config(self) -> LLMRouterConfig:
        if self._explicit_config is not None:
            return self._explicit_config

        vision_provider = os.getenv("FINPILOT_VISION_PROVIDER", "").strip().lower()
        if vision_provider == "gemini":
            base = LLMRouterConfig(
                provider="gemini",
                model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
                base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
                api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            )
        elif vision_provider == "groq":
            base = LLMRouterConfig(
                provider="groq",
                model=os.getenv("GROQ_VISION_MODEL", "").strip()
                or os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip(),
                base_url="https://api.groq.com/openai/v1",
                api_key=os.getenv("GROQ_API_KEY", "").strip(),
            )
        elif vision_provider == "ollama":
            base = LLMRouterConfig(
                provider="ollama",
                model=os.getenv("OLLAMA_VISION_MODEL", "").strip()
                or os.getenv("OLLAMA_MODEL", "qwen2.5:7b").strip(),
                base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1").strip(),
                api_key="ollama",
            )
        else:
            base = LLMRouterConfig.from_env()

        vision_model_override = (
            os.getenv("FINPILOT_VISION_MODEL", "").strip()
            or os.getenv("VISION_MODEL", "").strip()
            or (os.getenv("GROQ_VISION_MODEL", "").strip() if base.provider == "groq" else "")
            or (os.getenv("OLLAMA_VISION_MODEL", "").strip() if base.provider == "ollama" else "")
        )
        if vision_model_override and base.provider != "deterministic":
            return LLMRouterConfig(
                provider=base.provider,
                model=vision_model_override,
                base_url=base.base_url,
                api_key=base.api_key,
            )
        return base

    def _create_client(self, config: LLMRouterConfig) -> Any:
        if self._client_factory is not None:
            return self._client_factory(config)
        from openai import OpenAI

        return OpenAI(base_url=config.base_url, api_key=config.api_key, timeout=25.0)

    def extract(self, image_bytes: bytes, mime_type: str, doc_type: str = "AUTO") -> ImageExtractionResult:
        requested = (doc_type or "AUTO").strip().upper()
        if requested not in SUPPORTED_DOC_TYPES:
            raise ValueError("Unsupported document type.")
        if len(image_bytes) == 0:
            raise ValueError("Image payload is empty.")
        if len(image_bytes) > MAX_DECODED_IMAGE_BYTES:
            raise ValueError("Image exceeds 5 MB limit.")

        config = self._resolve_config()
        if config.provider == "deterministic" or (config.provider != "ollama" and not config.api_key):
            raise VisionUnavailableError("Vision extraction requires an active AI provider on the server.")

        b64 = base64.b64encode(image_bytes).decode("ascii")
        data_uri = f"data:{mime_type};base64,{b64}"
        schema_hint = _DOC_SCHEMAS[requested]
        user_prompt = (
            f"Extract fields for document type: {requested}. "
            f"Return strict JSON matching this schema:\n{schema_hint}"
        )

        client = self._create_client(config)
        try:
            completion = client.chat.completions.create(
                model=config.model,
                messages=[
                    {"role": "system", "content": _SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": user_prompt},
                            {"type": "image_url", "image_url": {"url": data_uri}},
                        ],
                    },
                ],
                temperature=0.0,
                max_tokens=900,
            )
            raw_content = completion.choices[0].message.content or ""
        except Exception as exc:
            sanitized = str(exc)
            if config.api_key and len(config.api_key) >= 4:
                sanitized = sanitized.replace(config.api_key, "[REDACTED]")
            logger.warning("Vision extraction failed on %s:%s (%s): %s", config.provider, config.model, type(exc).__name__, sanitized)
            raise RuntimeError("Vision provider failed to process image.") from exc

        payload = _parse_json_response(raw_content)
        try:
            return _sanitize_extraction(requested, payload, provider_used=f"{config.provider}:{config.model}")
        except ProhibitedCredentialError:
            raise
