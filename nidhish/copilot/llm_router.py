from __future__ import annotations

from dataclasses import dataclass
import os
from typing import Optional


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
    """OpenAI-compatible router supporting free Gemini, Groq, local Ollama, or deterministic mode."""

    def __init__(self, config: Optional[LLMRouterConfig] = None) -> None:
        self.config = config or LLMRouterConfig.from_env()

    @property
    def is_llm_active(self) -> bool:
        if self.config.provider == "deterministic":
            return False
        if self.config.provider == "ollama":
            return True
        return bool(self.config.api_key)

    def synthesize(self, system_prompt: str, scrubbed_user_prompt: str, fallback_text: str) -> tuple[str, str]:
        """Return (response_text, provider_used). Falls back safely to deterministic output on error."""
        if not self.is_llm_active:
            return fallback_text, "deterministic"
        try:
            from openai import OpenAI

            client = OpenAI(base_url=self.config.base_url, api_key=self.config.api_key, timeout=15.0)
            completion = client.chat.completions.create(
                model=self.config.model,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": scrubbed_user_prompt},
                ],
                temperature=0.1,
            )
            content = completion.choices[0].message.content
            if content and content.strip():
                return content.strip(), f"{self.config.provider}:{self.config.model}"
        except Exception:
            pass
        return fallback_text, "deterministic_fallback"
