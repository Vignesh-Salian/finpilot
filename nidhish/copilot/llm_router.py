from __future__ import annotations

from dataclasses import dataclass
import logging
import os
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1", "[::1]"})
ALLOWED_LOCAL_LLM_PORTS: frozenset[int] = frozenset({11434, 1234})


def is_production_env() -> bool:
    """Return True when running in production mode."""
    finpilot_env = os.getenv("FINPILOT_ENV", "development").strip().lower()
    node_env = os.getenv("NODE_ENV", "").strip().lower()
    return finpilot_env in ("prod", "production") or node_env == "production"


def is_local_llm_override_allowed() -> bool:
    """Disable per-request local LLM overrides in production or when explicitly turned off."""
    if is_production_env():
        return False
    raw = os.getenv("FINPILOT_ALLOW_LOCAL_LLM_OVERRIDE", "").strip().lower()
    if raw in ("0", "false", "no", "off"):
        return False
    return True


def is_loopback_url(url: str) -> bool:
    """Strictly allow only loopback hosts for per-request local LLM overrides (prevents SSRF)."""
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    return host in _LOOPBACK_HOSTS


def is_allowed_local_llm_url(url: str) -> bool:
    """Allow loopback hosts ONLY on explicitly allowlisted local AI ports (11434, 1234)."""
    if not is_loopback_url(url):
        return False
    try:
        parsed = urlparse(url.strip())
        port = parsed.port
    except ValueError:
        return False
    return port in ALLOWED_LOCAL_LLM_PORTS


def probe_local_llm(base_url: str = "http://localhost:11434/v1", timeout: float = 1.0) -> dict[str, Any]:
    """Check if local Ollama / LM Studio is running on localhost (Zero API keys)."""
    if not is_local_llm_override_allowed():
        return {
            "reachable": False,
            "base_url": "",
            "models": [],
            "error": "Local AI probing is disabled in production.",
        }
    cleaned = base_url.strip().rstrip("/")
    if not is_loopback_url(cleaned):
        return {
            "reachable": False,
            "base_url": cleaned,
            "models": [],
            "error": "Only loopback URLs (localhost / 127.0.0.1) are permitted for local AI.",
        }
    if not is_allowed_local_llm_url(cleaned):
        return {
            "reachable": False,
            "base_url": cleaned,
            "models": [],
            "error": "Local AI endpoint is not reachable on localhost.",
        }
    models_url = cleaned if cleaned.endswith("/models") else f"{cleaned}/models"
    try:
        resp = httpx.get(models_url, timeout=timeout)
        resp.raise_for_status()
        payload = resp.json()
        raw_models = payload.get("data") or payload.get("models") or []
        names = [
            str(m.get("id") or m.get("name"))
            for m in raw_models
            if isinstance(m, dict) and (m.get("id") or m.get("name"))
        ]
        return {"reachable": True, "base_url": cleaned, "models": names, "error": None}
    except Exception:
        return {
            "reachable": False,
            "base_url": cleaned,
            "models": [],
            "error": "Local AI endpoint is not reachable on localhost.",
        }


@dataclass(frozen=True)
class LLMRouterConfig:
    provider: str  # "deterministic" | "gemini" | "groq" | "ollama"
    model: str
    base_url: str
    api_key: str

    @classmethod
    def from_env(cls) -> LLMRouterConfig:
        raw_provider = os.getenv("FINPILOT_LLM_PROVIDER", "").strip().lower()
        if raw_provider:
            provider = raw_provider
        elif os.getenv("GEMINI_API_KEY", "").strip():
            provider = "gemini"
        elif os.getenv("GROQ_API_KEY", "").strip():
            provider = "groq"
        else:
            provider = "deterministic"

        if provider == "gemini":
            return cls(
                provider="gemini",
                model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
                base_url="https://generativelanguage.googleapis.com/v1beta/openai/".strip(),
                api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            )
        if provider == "groq":
            return cls(
                provider="groq",
                model=os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip(),
                base_url="https://api.groq.com/openai/v1".strip(),
                api_key=os.getenv("GROQ_API_KEY", "").strip(),
            )
        if provider == "ollama":
            return cls(
                provider="ollama",
                model=os.getenv("OLLAMA_MODEL", "qwen2.5:7b").strip(),
                base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1").strip(),
                api_key="ollama",
            )
        return cls(provider="deterministic", model="deterministic-rule-synthesizer", base_url="", api_key="")


class FreeLLMRouter:
    """Zero-lock-in router supporting Deterministic, Local Ollama/LM Studio, or env-configured free APIs."""

    def __init__(self, config: Optional[LLMRouterConfig] = None) -> None:
        self.config = config or LLMRouterConfig.from_env()

    @property
    def is_llm_active(self) -> bool:
        if self.config.provider == "deterministic":
            return False
        if self.config.provider == "ollama":
            return True
        return bool(self.config.api_key)

    def synthesize_chat(
        self,
        messages: list[dict[str, str]],
        fallback_text: str,
        local_llm_url: Optional[str] = None,
        local_llm_model: Optional[str] = None,
    ) -> tuple[str, str]:
        """Run multi-turn chat against loopback local AI (preferred) or env config; fall back cleanly."""
        if local_llm_url:
            if not is_local_llm_override_allowed():
                raise ValueError("Per-request local_llm_url override is disabled in production.")
            if not is_allowed_local_llm_url(local_llm_url):
                raise ValueError(
                    "local_llm_url must target localhost on an allowlisted local AI port (11434 or 1234)."
                )
            base_url = local_llm_url.strip().rstrip("/")
            model = (local_llm_model or os.getenv("OLLAMA_MODEL", "qwen2.5:7b")).strip()
            api_key = "local-no-key"
            label = f"local:{model}"
        elif self.is_llm_active:
            base_url = self.config.base_url
            model = self.config.model
            api_key = self.config.api_key
            label = f"{self.config.provider}:{model}"
        else:
            return fallback_text, "deterministic"

        try:
            from openai import OpenAI

            client = OpenAI(base_url=base_url, api_key=api_key, timeout=20.0)
            completion = client.chat.completions.create(
                model=model,
                messages=messages,  # type: ignore[arg-type]
                temperature=0.15,
            )
            content = completion.choices[0].message.content
            if content and content.strip():
                return content.strip(), label
        except Exception as exc:
            sanitized = str(exc)
            if api_key and len(api_key) >= 4:
                sanitized = sanitized.replace(api_key, "[REDACTED]")
            logger.warning("LLM provider %s failed (%s): %s", label, type(exc).__name__, sanitized)
        return fallback_text, "deterministic_fallback"

    def synthesize(self, system_prompt: str, scrubbed_user_prompt: str, fallback_text: str) -> tuple[str, str]:
        return self.synthesize_chat(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": scrubbed_user_prompt},
            ],
            fallback_text=fallback_text,
        )
