# FinPilot Shared Contracts & Collaboration Specification

> **Inter-domain interface specifications connecting Vignesh (Personal CFO) and Nidhish (Personal CA & Tax Regulatory Engine)**

---

## 1. Collaboration Principles

1. **Strict Interface Decoupling**: Neither domain may directly read or write to the other's relational database models. All cross-domain data exchange must traverse well-defined internal REST APIs or message queues.
2. **Deterministic Data Types**: All monetary values are represented as non-negative integers in the lowest minor currency denomination (e.g. `amount_in_paise` or `amount_in_cents`) to eliminate floating-point calculation anomalies.
3. **No Code Duplication**: Common architectural elements (e.g. auth middleware, date utilities, precision math libraries) are maintained centrally under shared libraries; feature logic stays within the respective owner's domain.

---

## 2. Ingestion & Core Data Pipelines

### Contract 1: External Transaction Ingestion (Nidhish -> Vignesh)
* **Endpoint**: `POST /api/v1/internal/transactions/ingest`
* **Caller**: Nidhish (Bank Sync / Statement Ingestion Service)
* **Handler**: Vignesh (Ledger, Merchant Normalization & Auto-Categorization Service)
* **Purpose**: Feeds raw transaction records parsed from bank statements or Account Aggregator streams into the core ledger.

---

### Contract 2: Deposit Interest Telemetry (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/deposits-interest`
* **Caller**: Nidhish (Deposit Interest Tax Engine)
* **Handler**: Vignesh (Deposits Management Service)
* **Purpose**: Provides accrued and paid FD/RD interest for Section 80TTA/80TTB calculation and Section 194A TDS reconciliation.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "total_fd_interest_earned": 4250000,
  "total_rd_interest_earned": 118000,
  "projected_fy_interest": 6120000,
  "currency": "INR",
  "deposits": [
    {
      "deposit_id": "fd_hdfc_01",
      "bank": "HDFC Bank",
      "principal": 50000000,
      "interest_rate_pct": 7.10,
      "accrued_interest": 1528000,
      "tds_deducted_so_far": 0,
      "estimated_tds_sec194a": 364500
    }
  ]
}
```

---

### Contract 3: Loan Repayment & Interest Telemetry (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/loans-tax-data`
* **Caller**: Nidhish (Loan Tax Relief Engine)
* **Handler**: Vignesh (Loan Management Service)
* **Purpose**: Provides exact home loan interest paid (Section 24b), principal repaid (Section 80C), and education loan interest (Section 80E).

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "home_loan": {
    "has_active_loan": true,
    "annual_interest_projected": 21800000,
    "eligible_sec24b_interest": 20000000,
    "annual_principal_projected": 11760000,
    "eligible_sec80c_principal": 11760000
  },
  "education_loan": {
    "has_active_loan": false,
    "eligible_sec80e_interest": 0
  }
}
```

---

### Contract 4: Full Balance Sheet & CFO Recommendations (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/cfo-intelligence`
* **Caller**: Nidhish (Conversational AI Financial Assistant)
* **Handler**: Vignesh (Personal CFO Recommendations Engine)
* **Purpose**: Provides the unified balance sheet state, debt prepayment scenarios, and 6-pillar recommendations to ground conversational AI answers.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "net_worth": {
    "total_assets": 482000000,
    "total_liabilities": 341500000,
    "net_worth_value": 140500000
  },
  "cash_flow": {
    "monthly_surplus": 4500000,
    "monthly_burn": 11500000
  },
  "top_recommendations": [
    {
      "pillar": "REDUCE_DEBT",
      "title": "High-Interest Personal Loan Payoff",
      "message": "Paying ₹50,000 on your 12.5% personal loan yields an estimated ₹6,250 in annual interest savings.",
      "priority": "HIGH"
    },
    {
      "pillar": "OPTIMIZE_DEPOSITS",
      "title": "Upcoming SBI FD Maturity",
      "message": "₹2,00,000 SBI FD matures on 12 Nov. Review reallocation options before default renewal.",
      "priority": "MEDIUM"
    }
  ]
}
```

---

### Contract 5: Subscription & Recurring Telemetry for AI (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/subscriptions-summary`
* **Caller**: Nidhish (AI Financial Assistant / Insights Engine)
* **Handler**: Vignesh (Subscription & Recurring Payment Engine)
* **Purpose**: Provides detected active subscriptions, monthly cadence, and upcoming charges.

---

### Contract 6: Gross Income Query (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/income-summary`
* **Caller**: Nidhish (Tax Engine)
* **Handler**: Vignesh (Income & Ledger Service)
* **Purpose**: Ingests total gross income across categories to calculate annual taxable income.

---

### Contract 7: Investment Trade History (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/investment-trades`
* **Caller**: Nidhish (Capital Gains Engine)
* **Handler**: Vignesh (Portfolio Service)
* **Purpose**: Retrieves buy/sell trade pairs identified from recognized brokerages (e.g. Zerodha, Groww) to calculate STCG and LTCG.

---

### Contract 8: Deductible Expense Candidates (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/deductible-expenses`
* **Caller**: Nidhish (Tax Optimization Engine)
* **Handler**: Vignesh (Expense Service)
* **Purpose**: Surfaces transactions tagged as potential tax deductions under Section 80C, 80D, 80G, or HRA.

---

### Contract 9: Tax Rule Status & Attribution (Vignesh <- Nidhish)
* **Endpoint**: `GET /api/v1/internal/ca/tax-rules/status`
* **Caller**: Vignesh (Dashboard & Reporting Service)
* **Handler**: Nidhish (Official Tax Rules Update Engine)
* **Purpose**: Retrieves active tax rule versions and official government citations for attribution badges.
