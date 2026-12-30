"""Zero-PII Personal CA AI Copilot, Free-Tier LLM Router & Proactive Alert Engine."""

from nidhish.copilot.assistant import CopilotResponse, PersonalCACopilot
from nidhish.copilot.llm_router import FreeLLMRouter, LLMRouterConfig, is_loopback_url, probe_local_llm
from nidhish.copilot.proactive_alerts import ProactiveAlert, ProactiveAlertEngine
from nidhish.copilot.savings_optimizer import (
    SavingsOptimizer,
    SavingsPlan,
    SavingsRecommendation,
    build_zero_pii_dossier,
)

__all__ = [
    "CopilotResponse",
    "FreeLLMRouter",
    "LLMRouterConfig",
    "PersonalCACopilot",
    "ProactiveAlert",
    "ProactiveAlertEngine",
    "SavingsOptimizer",
    "SavingsPlan",
    "SavingsRecommendation",
    "build_zero_pii_dossier",
    "is_loopback_url",
    "probe_local_llm",
]
