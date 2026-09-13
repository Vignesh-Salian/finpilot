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
* **Purpose**: Feeds raw transaction records parsed from bank statements or Account Aggregator streams into the core ledger for canonical merchant identification, logo resolution, and categorization.

#### Request Schema
```json
{
  "sync_id": "sync_batch_2026_09_13_001",
  "source": "ACCOUNT_AGGREGATOR",
  "user_id": "usr_vignesh_01",
  "transactions": [
    {
      "external_ref_id": "tx_hdfc_982139120",
      "account_identifier": "acc_salary_hdfc",
      "transaction_timestamp": "2026-09-12T10:15:00Z",
      "amount": 64900,
      "currency": "INR",
      "direction": "DEBIT",
      "raw_narration": "UPI/NETFLIX-MUM-IND/928301/SUB",
      "raw_merchant_hint": "NETFLIX"
    },
    {
      "external_ref_id": "tx_hdfc_982139121",
      "account_identifier": "acc_salary_hdfc",
      "transaction_timestamp": "2026-09-10T14:20:00Z",
      "amount": 1500000,
      "currency": "INR",
      "direction": "DEBIT",
      "raw_narration": "ACH-ZERODHA-BROKING-88210",
      "raw_merchant_hint": "ZERODHA"
    }
  ]
}
```

#### Response Schema
```json
{
  "status": "SUCCESS",
  "processed_count": 2,
  "duplicate_count": 0,
  "transaction_ids": ["tx_ledger_001", "tx_ledger_002"]
}
```

---

### Contract 2: Subscription & Recurring Telemetry for AI (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/subscriptions-summary`
* **Caller**: Nidhish (AI Financial Assistant / Insights Engine)
* **Handler**: Vignesh (Subscription & Recurring Payment Engine)
* **Purpose**: Provides detected active subscriptions, monthly cadence, and upcoming charges to ground AI insights in verified transaction history.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "total_monthly_subscription_spend": 124800,
  "total_annualized_cost": 1497600,
  "currency": "INR",
  "active_subscriptions": [
    {
      "subscription_id": "sub_netflix_01",
      "merchant_name": "Netflix",
      "category": "Entertainment",
      "monthly_amount": 64900,
      "billing_cadence": "MONTHLY",
      "consecutive_months_billed": 6,
      "next_expected_date": "2026-09-14",
      "estimated_yearly_cost": 778800
    },
    {
      "subscription_id": "sub_spotify_02",
      "merchant_name": "Spotify",
      "category": "Entertainment",
      "monthly_amount": 11900,
      "billing_cadence": "MONTHLY",
      "consecutive_months_billed": 12,
      "next_expected_date": "2026-09-15",
      "estimated_yearly_cost": 142800
    },
    {
      "subscription_id": "sub_google_03",
      "merchant_name": "Google One",
      "category": "Digital Services",
      "monthly_amount": 13000,
      "billing_cadence": "MONTHLY",
      "consecutive_months_billed": 8,
      "next_expected_date": "2026-09-18",
      "estimated_yearly_cost": 156000
    }
  ]
}
```

---

### Contract 3: Gross Income Query (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/income-summary`
* **Caller**: Nidhish (Tax Engine)
* **Handler**: Vignesh (Income & Ledger Service)
* **Purpose**: Ingests total gross income across categories to calculate annual taxable income.

---

### Contract 4: Investment Trade History (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/investment-trades`
* **Caller**: Nidhish (Capital Gains Engine)
* **Handler**: Vignesh (Portfolio Service)
* **Purpose**: Retrieves buy/sell trade pairs identified from recognized brokerages (e.g. Zerodha, Groww) to calculate STCG and LTCG.

---

### Contract 5: Deductible Expense Candidates (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/deductible-expenses`
* **Caller**: Nidhish (Tax Optimization Engine)
* **Handler**: Vignesh (Expense Service)
* **Purpose**: Surfaces transactions tagged as potential tax deductions under Section 80C, 80D, 80G, or HRA.

---

### Contract 6: Full FY Transaction Audit History (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/fy-transactions`
* **Caller**: Nidhish (Tax Reconciliation & Audit Service)
* **Handler**: Vignesh (Ledger Service)
* **Purpose**: Delivers the complete categorized ledger stream for a financial year for tax audit preparation.

---

### Contract 7: Tax Rule Status & Attribution (Vignesh <- Nidhish)
* **Endpoint**: `GET /api/v1/internal/ca/tax-rules/status`
* **Caller**: Vignesh (Dashboard & Reporting Service)
* **Handler**: Nidhish (Official Tax Rules Update Engine)
* **Purpose**: Retrieves active tax rule versions and official government citations for attribution badges.

---

### Contract 8: Financial Telemetry for AI (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/user-context`
* **Caller**: Nidhish (AI Financial Assistant)
* **Handler**: Vignesh (CFO Aggregation Service)
* **Purpose**: Delivers aggregated cash flow metrics and top expenses to ground AI responses without passing raw PII.
