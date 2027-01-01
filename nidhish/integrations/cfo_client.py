from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
import os
from typing import Any, Optional

import httpx

from nidhish.tax_engine.rules import rupees


@dataclass(frozen=True)
class CFOIntelligenceBundle:
    source: str  # "live_cfo" | "demo_fallback"
    base_url: str
    as_of_date: Optional[str]
    deposits_telemetry: dict[str, Any]
    investments_telemetry: dict[str, Any]
    real_estate_telemetry: dict[str, Any]
    loans_telemetry: dict[str, Any]
    net_worth: dict[str, Any]
    cash_flow: dict[str, Any]
    loans_overview: dict[str, Any]
    deposits_overview: dict[str, Any]
    portfolio_overview: dict[str, Any]
    properties_overview: dict[str, Any]
    subscriptions: dict[str, Any]
    upcoming_payments: dict[str, Any]
    category_summary: dict[str, Any] = field(default_factory=dict)
    budget_progress: dict[str, Any] = field(default_factory=dict)
    cfo_intelligence: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def extract_cash_flow_totals(cash_flow: dict[str, Any]) -> tuple[int, int]:
    """Return (gross_income_paise, total_expenses_paise) for Vignesh's CashFlowSummary or legacy keys."""
    income = int(cash_flow.get("grossIncomePaise", cash_flow.get("incomePaise", 0)))
    expenses = int(cash_flow.get("totalExpensesPaise", cash_flow.get("expensePaise", 0)))
    return income, expenses


def compute_monthly_subscription_burn_paise(subscriptions: dict[str, Any]) -> int:
    """Normalize Vignesh's SubscriptionReadModel[] (`items`) or summary payload to monthly paise."""
    items = subscriptions.get("items")
    if isinstance(items, list):
        total = 0
        for sub in items:
            if str(sub.get("status", "ACTIVE")).upper() != "ACTIVE":
                continue
            amt = int(sub.get("amountPaise", 0))
            freq = str(sub.get("frequency", "MONTHLY")).upper()
            if freq == "YEARLY" or freq == "ANNUAL":
                total += round(amt / 12)
            elif freq == "QUARTERLY":
                total += round(amt / 3)
            elif freq == "WEEKLY":
                total += round(amt * 52 / 12)
            elif freq == "BIWEEKLY":
                total += round(amt * 26 / 12)
            else:
                total += amt
        return total
    return int((subscriptions.get("summary") or {}).get("totalMonthlyCommitmentPaise", 0))


def build_demo_bundle(base_url: str, as_of_date: Optional[str] = None) -> CFOIntelligenceBundle:
    """Deterministic fallback telemetry matching Vignesh's exact camelCase contracts."""
    return CFOIntelligenceBundle(
        source="demo_fallback",
        base_url=base_url,
        as_of_date=as_of_date,
        deposits_telemetry={
            "financialYear": "FY 2026-27",
            "totalAccruedInterestPaise": rupees(68_000),
            "totalFyAccruedInterestPaise": rupees(68_000),
            "totalTdsDeductedPaise": rupees(6_800),
            "deposits": [
                {
                    "depositId": "dep_hdfc_fd1",
                    "type": "FD",
                    "name": "HDFC 1-Year FD",
                    "institutionName": "HDFC Bank",
                    "interestRateBps": 710,
                    "principalPaise": rupees(8_50_000),
                    "fyAccruedInterestPaise": rupees(68_000),
                    "tdsDeductedPaise": rupees(6_800),
                }
            ],
        },
        investments_telemetry={
            "financialYear": "FY 2026-27",
            "totalRealizedPnlPaise": rupees(1_15_000),
            "realizedTrades": [
                {
                    "sellTradeId": "trd_tcs_1",
                    "symbol": "TCS",
                    "instrumentName": "Tata Consultancy Services",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2024-03-10",
                    "sellDate": "2026-06-15",
                    "holdingDays": 827,
                    "quantity": 50,
                    "buyCostBasisPaise": rupees(1_50_000),
                    "sellProceedsPaise": rupees(2_20_000),
                    "realizedPnlPaise": rupees(70_000),
                },
                {
                    "sellTradeId": "trd_zomato_1",
                    "symbol": "ETERNAL",
                    "instrumentName": "Eternal Ltd",
                    "assetClass": "EQUITY_STOCK",
                    "buyDate": "2026-02-01",
                    "sellDate": "2026-05-10",
                    "holdingDays": 98,
                    "quantity": 200,
                    "buyCostBasisPaise": rupees(35_000),
                    "sellProceedsPaise": rupees(80_000),
                    "realizedPnlPaise": rupees(45_000),
                },
            ],
            "openLots": [
                {
                    "lotId": "lot_nifty_1",
                    "symbol": "NIFTYBEES",
                    "assetClass": "ETF",
                    "buyDate": "2023-08-01",
                    "remainingQuantity": 1000,
                    "remainingCostBasisPaise": rupees(2_20_000),
                    "holdingDays": 1100,
                }
            ],
            "ipoListingEvents": [],
        },
        real_estate_telemetry={
            "financialYear": "FY 2026-27",
            "totalRealizedGainPaise": 0,
            "realizedSales": [],
            "totalAnnualGrossRentalPaise": rupees(3_60_000),
            "totalAnnualMunicipalTaxPaise": rupees(18_000),
            "rentalProperties": [
                {
                    "propertyId": "prop_wf_3bhk",
                    "propertyName": "Whitefield 3BHK",
                    "propertyType": "RESIDENTIAL_APARTMENT",
                    "monthlyRentalIncomePaise": rupees(30_000),
                    "annualGrossRentalIncomePaise": rupees(3_60_000),
                    "annualMunicipalTaxPaise": rupees(18_000),
                    "linkedMortgageLoanId": "loan_home_01",
                }
            ],
        },
        loans_telemetry={
            "financialYear": "FY 2026-27",
            "homeLoanInterestPaidFyPaise": rupees(2_45_000),
            "homeLoanPrincipalRepaidFyPaise": rupees(1_10_000),
            "educationLoanInterestPaidFyPaise": 0,
            "totalInterestPaidFyPaise": rupees(2_82_500),
            "totalPrincipalRepaidFyPaise": rupees(1_85_000),
            "loans": [
                {
                    "loanId": "loan_home_01",
                    "loanName": "HDFC Home Loan",
                    "loanType": "HOME_LOAN",
                    "interestPaidFyPaise": rupees(2_45_000),
                    "principalRepaidFyPaise": rupees(1_10_000),
                    "currentOutstandingPrincipalPaise": rupees(32_40_000),
                },
                {
                    "loanId": "loan_pers_01",
                    "loanName": "Personal Loan",
                    "loanType": "PERSONAL_LOAN",
                    "interestPaidFyPaise": rupees(37_500),
                    "principalRepaidFyPaise": rupees(75_000),
                    "currentOutstandingPrincipalPaise": rupees(3_00_000),
                },
            ],
        },
        net_worth={
            "totalAssetsPaise": rupees(48_20_000),
            "liabilitiesPaise": rupees(35_95_000),
            "liquidBalancePaise": rupees(3_50_000),
            "depositsCurrentValuePaise": rupees(8_50_000),
            "investmentsCurrentValuePaise": rupees(18_50_000),
            "propertyCurrentValuePaise": rupees(17_70_000),
            "netWorthPaise": rupees(12_25_000),
            "accruedTaxProvisionPaise": 0,
        },
        cash_flow={
            "grossIncomePaise": rupees(2_00_000),
            "totalExpensesPaise": rupees(1_15_000),
            "netCashFlowPaise": rupees(85_000),
            "totalTransfersPaise": 0,
            "transactionCount": 14,
        },
        loans_overview={
            "loans": [
                {
                    "id": "loan_home_01",
                    "name": "HDFC Home Loan",
                    "loanType": "HOME_LOAN",
                    "interestRateBps": 850,
                    "currentOutstandingPrincipalPaise": rupees(32_40_000),
                    "monthlyEmiPaise": rupees(35_000),
                },
                {
                    "id": "loan_pers_01",
                    "name": "Personal Loan",
                    "loanType": "PERSONAL_LOAN",
                    "interestRateBps": 1250,
                    "currentOutstandingPrincipalPaise": rupees(3_00_000),
                    "monthlyEmiPaise": rupees(14_000),
                },
            ]
        },
        deposits_overview={
            "deposits": [
                {
                    "id": "dep_hdfc_fd1",
                    "name": "HDFC 1-Year FD",
                    "type": "FD",
                    "principalPaise": rupees(8_50_000),
                    "interestRateBps": 710,
                    "maturityDate": "2027-01-12",
                }
            ]
        },
        portfolio_overview={"summary": {"totalCurrentValuePaise": rupees(18_50_000)}},
        properties_overview={"summary": {"totalCurrentValuePaise": rupees(17_70_000)}},
        subscriptions={
            "items": [
                {"id": "sub_netflix", "name": "Netflix Premium", "amountPaise": rupees(649), "frequency": "MONTHLY", "status": "ACTIVE"},
                {"id": "sub_spotify", "name": "Spotify Duo", "amountPaise": rupees(149), "frequency": "MONTHLY", "status": "ACTIVE"},
                {"id": "sub_prime", "name": "Amazon Prime", "amountPaise": rupees(1499), "frequency": "YEARLY", "status": "ACTIVE"},
                {"id": "sub_icloud", "name": "Cloud Storage", "amountPaise": rupees(3577), "frequency": "MONTHLY", "status": "ACTIVE"},
            ]
        },
        upcoming_payments={"payments": []},
        category_summary={
            "expenseCategories": [
                {"categoryId": "cat_rent", "categoryName": "Rent & Housing", "categoryType": "EXPENSE", "totalAmountPaise": rupees(45_000), "transactionCount": 1},
                {"categoryId": "cat_food", "categoryName": "Food & Dining", "categoryType": "EXPENSE", "totalAmountPaise": rupees(27_000), "transactionCount": 18},
                {"categoryId": "cat_shop", "categoryName": "Shopping", "categoryType": "EXPENSE", "totalAmountPaise": rupees(19_500), "transactionCount": 9},
                {"categoryId": "cat_util", "categoryName": "Utilities & Bills", "categoryType": "EXPENSE", "totalAmountPaise": rupees(11_000), "transactionCount": 4},
                {"categoryId": "cat_subs", "categoryName": "Subscriptions", "categoryType": "EXPENSE", "totalAmountPaise": rupees(4_500), "transactionCount": 4},
            ],
            "totalIncomePaise": rupees(2_00_000),
            "totalExpensePaise": rupees(1_15_000),
        },
        budget_progress={
            "items": [
                {
                    "id": "bud_food",
                    "categoryId": "cat_food",
                    "categoryName": "Food & Dining",
                    "month": datetime.now(timezone.utc).strftime("%Y-%m"),
                    "budgetedPaise": rupees(20_000),
                    "actualSpentPaise": rupees(27_000),
                    "remainingPaise": -rupees(7_000),
                    "utilizationPercentage": 135.0,
                },
                {
                    "id": "bud_shop",
                    "categoryId": "cat_shop",
                    "categoryName": "Shopping",
                    "month": datetime.now(timezone.utc).strftime("%Y-%m"),
                    "budgetedPaise": rupees(18_000),
                    "actualSpentPaise": rupees(19_500),
                    "remainingPaise": -rupees(1_500),
                    "utilizationPercentage": 108.3,
                },
                {
                    "id": "bud_util",
                    "categoryId": "cat_util",
                    "categoryName": "Utilities & Bills",
                    "month": datetime.now(timezone.utc).strftime("%Y-%m"),
                    "budgetedPaise": rupees(12_000),
                    "actualSpentPaise": rupees(11_000),
                    "remainingPaise": rupees(1_000),
                    "utilizationPercentage": 91.7,
                },
            ]
        },
    )


def _map_cfo_intelligence_to_legacy_views(
    intel: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    """Map Contract 5 `cfo-intelligence` payload to existing bundle views."""
    bs = intel.get("balance_sheet") if isinstance(intel.get("balance_sheet"), dict) else {}
    cf = intel.get("cash_flow") if isinstance(intel.get("cash_flow"), dict) else {}
    obligations = intel.get("upcoming_obligations_30d")
    payments = obligations if isinstance(obligations, list) else []

    net_worth = {
        "netWorthPaise": bs.get("net_worth_paise", 0),
        "totalAssetsPaise": bs.get("total_assets_paise", 0),
        "liabilitiesPaise": bs.get("total_liabilities_paise", 0),
        "liquidBalancePaise": bs.get("liquid_cash_paise", 0),
        "accruedTaxProvisionPaise": bs.get("accrued_tax_provision_paise", 0),
        "totalObligationsPaise": bs.get("total_obligations_paise", 0),
    }
    cash_flow = {
        "grossIncomePaise": cf.get("monthly_gross_income_paise", 0),
        "totalExpensesPaise": cf.get("monthly_living_expenses_paise", 0),
        "netCashFlowPaise": cf.get("monthly_free_cash_flow_paise", 0),
        "monthlyDebtEmisPaise": cf.get("monthly_debt_emis_paise", 0),
        "monthlySubscriptionsPaise": cf.get("monthly_subscriptions_paise", 0),
    }
    upcoming_payments = {"payments": payments}
    subs_fallback = {
        "summary": {
            "totalMonthlyCommitmentPaise": int(cf.get("monthly_subscriptions_paise", 0)),
        }
    }
    return net_worth, cash_flow, upcoming_payments, subs_fallback


class VigneshCFOClient:
    """HTTP client connecting Nidhish's CA engine to Vignesh's Express CFO server."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        timeout: float = 3.0,
        transport: Optional[httpx.BaseTransport] = None,
        internal_token: Optional[str] = None,
    ) -> None:
        self.base_url = (base_url or os.getenv("FINPILOT_CFO_BASE_URL", "http://localhost:3000")).rstrip("/")
        self.timeout = timeout
        self._transport = transport
        raw_token = internal_token if internal_token is not None else os.getenv("FINPILOT_INTERNAL_CFO_TOKEN", "")
        self.internal_token = raw_token.strip()

    def _client(self) -> httpx.Client:
        headers: dict[str, str] = {}
        if self.internal_token:
            headers["X-FinPilot-Internal-Token"] = self.internal_token
        return httpx.Client(
            base_url=self.base_url,
            timeout=self.timeout,
            transport=self._transport,
            headers=headers or None,
        )

    def _get_json(self, client: httpx.Client, path: str, params: Optional[dict[str, str]] = None) -> dict[str, Any]:
        resp = client.get(path, params=params)
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, dict) else {"items": data}

    def _get_optional_json(
        self,
        client: httpx.Client,
        path: str,
        default: dict[str, Any],
        params: Optional[dict[str, str]] = None,
    ) -> dict[str, Any]:
        try:
            return self._get_json(client, path, params)
        except Exception:
            return default

    def fetch_intelligence_bundle(
        self,
        as_of_date: Optional[str] = None,
        allow_demo_fallback: bool = True,
    ) -> CFOIntelligenceBundle:
        params = {"asOfDate": as_of_date} if as_of_date else None
        try:
            with self._client() as client:
                # Fast health probe so offline fallback completes in <0.5s instead of waiting on full timeout
                probe = client.get("/api/health", timeout=0.4)
                probe.raise_for_status()
                month_str = (as_of_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:7]

                intel_params: dict[str, str] = {"month": month_str}
                if as_of_date:
                    intel_params["asOfDate"] = as_of_date

                cfo_intel: dict[str, Any] = {}
                intel_resp = client.get("/api/v1/internal/cfo/cfo-intelligence", params=intel_params)
                if intel_resp.status_code in (401, 403, 503):
                    intel_resp.raise_for_status()
                if intel_resp.status_code == 200:
                    intel_json = intel_resp.json()
                    if isinstance(intel_json, dict) and "balance_sheet" in intel_json:
                        cfo_intel = intel_json
                elif intel_resp.status_code != 404:
                    intel_resp.raise_for_status()

                if cfo_intel:
                    net_worth, cash_flow, upcoming_payments, subs_fallback = _map_cfo_intelligence_to_legacy_views(cfo_intel)
                else:
                    net_worth = self._get_json(client, "/api/net-worth", params)
                    cash_flow = self._get_json(client, "/api/cash-flow", params)
                    upcoming_payments = self._get_json(client, "/api/upcoming-payments", params)
                    subs_fallback = {}

                deposits_telemetry = self._get_json(client, "/api/v1/internal/cfo/deposits-interest", params)
                investments_telemetry = self._get_json(client, "/api/v1/internal/cfo/investment-trades", params)
                real_estate_telemetry = self._get_json(client, "/api/v1/internal/cfo/real-estate-trades", params)
                loans_telemetry = self._get_json(client, "/api/v1/internal/cfo/loans-tax-data", params)

                cat_sum = self._get_optional_json(client, "/api/category-summary", {})
                bud_prog = self._get_optional_json(
                    client,
                    "/api/budgets",
                    {"items": []},
                    {"month": month_str, "progress": "true"},
                )
                loans_overview = self._get_optional_json(client, "/api/loans", {}, params)
                deposits_overview = self._get_optional_json(client, "/api/deposits", {}, params)
                portfolio_overview = self._get_optional_json(client, "/api/investments/portfolio", {}, params)
                properties_overview = self._get_optional_json(client, "/api/properties", {}, params)
                subscriptions = self._get_optional_json(client, "/api/subscriptions", subs_fallback)

                return CFOIntelligenceBundle(
                    source="live_cfo",
                    base_url=self.base_url,
                    as_of_date=as_of_date,
                    deposits_telemetry=deposits_telemetry,
                    investments_telemetry=investments_telemetry,
                    real_estate_telemetry=real_estate_telemetry,
                    loans_telemetry=loans_telemetry,
                    net_worth=net_worth,
                    cash_flow=cash_flow,
                    loans_overview=loans_overview,
                    deposits_overview=deposits_overview,
                    portfolio_overview=portfolio_overview,
                    properties_overview=properties_overview,
                    subscriptions=subscriptions,
                    upcoming_payments=upcoming_payments,
                    category_summary=cat_sum,
                    budget_progress=bud_prog,
                    cfo_intelligence=cfo_intel,
                )
        except Exception:
            if allow_demo_fallback:
                return build_demo_bundle(self.base_url, as_of_date=as_of_date)
            raise

    def sync_tax_provision(self, accrued_tax_provision_paise: int, as_of_date: Optional[str] = None) -> dict[str, Any]:
        """Push calculated tax provision to Vignesh's token-protected PATCH /api/v1/internal/cfo/tax-provision."""
        params = {"asOfDate": as_of_date} if as_of_date else None
        with self._client() as client:
            resp = client.patch(
                "/api/v1/internal/cfo/tax-provision",
                params=params,
                json={"accruedTaxProvisionPaise": int(accrued_tax_provision_paise)},
            )
            resp.raise_for_status()
            return resp.json()

    def push_transaction(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Forward a parsed bank transaction to Vignesh's POST /api/transactions."""
        with self._client() as client:
            resp = client.post("/api/transactions", json=payload)
            resp.raise_for_status()
            return resp.json()
