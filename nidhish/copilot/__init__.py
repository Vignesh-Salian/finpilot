"""Zero-PII Personal CA AI Copilot, Free-Tier LLM Router & Proactive Alert Engine."""

from nidhish.copilot.assistant import CopilotResponse, PersonalCACopilot
from nidhish.copilot.llm_router import (
    ALLOWED_LOCAL_LLM_PORTS,
    FreeLLMRouter,
    LLMRouterConfig,
    is_allowed_local_llm_url,
    is_local_llm_override_allowed,
    is_loopback_url,
    is_production_env,
    probe_local_llm,
)
from nidhish.copilot.proactive_alerts import ProactiveAlert, ProactiveAlertEngine
from nidhish.copilot.savings_optimizer import (
    SavingsOptimizer,
    SavingsPlan,
    SavingsRecommendation,
    build_zero_pii_dossier,
)

__all__ = [
    "ALLOWED_LOCAL_LLM_PORTS",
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
    "is_allowed_local_llm_url",
    "is_local_llm_override_allowed",
    "is_loopback_url",
    "is_production_env",
    "probe_local_llm",
]
