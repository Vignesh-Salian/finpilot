"""Integration client bridging Nidhish Personal CA to Vignesh's Personal CFO Express API."""

from nidhish.integrations.cfo_client import (
    CFOIntelligenceBundle,
    VigneshCFOClient,
    compute_monthly_subscription_burn_paise,
    extract_cash_flow_totals,
)

__all__ = [
    "CFOIntelligenceBundle",
    "VigneshCFOClient",
    "compute_monthly_subscription_burn_paise",
    "extract_cash_flow_totals",
]
