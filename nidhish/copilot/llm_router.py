from __future__ import annotations

from dataclasses import dataclass
import os
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1", "[::1]"})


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


def probe_local_llm(base_url: str = "http://localhost:11434/v1", timeout: float = 1.0) -> dict[str, Any]:
    """Check if local Ollama / LM Studio is running on localhost (Zero API keys)."""
    cleaned = base_url.strip().rstrip("/")
    if not is_loopback_url(cleaned):
        return {
            "reachable": False,
            "base_url": cleaned,
            "models": [],
            "error": "Only loopback URLs (localhost / 127.0.0.1) are permitted for local AI.",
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
        provider = os.getenv("FINPILOT_LLM_PROVIDER", "deterministic").strip().lower()
        if provider == "gemini":
            return cls(
                provider="gemini",
                model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
                api_key=os.getenv("GEMINI_API_KEY", ""),
            )
        if provider == "groq":
            return cls(
                provider="groq",
                model=os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"),
                base_url="https://api.groq.com/openai/v1",
                api_key=os.getenv("GROQ_API_KEY", ""),
            )
        if provider == "ollama":
            return cls(
                provider="ollama",
                model=os.getenv("OLLAMA_MODEL", "qwen2.5:7b"),
                base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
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
            if not is_loopback_url(local_llm_url):
                raise ValueError("local_llm_url must be a loopback address (localhost / 127.0.0.1).")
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
        except Exception:
            pass
        return fallback_text, "deterministic_fallback"

    def synthesize(self, system_prompt: str, scrubbed_user_prompt: str, fallback_text: str) -> tuple[str, str]:
        return self.synthesize_chat(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": scrubbed_user_prompt},
            ],
            fallback_text=fallback_text,
        )
