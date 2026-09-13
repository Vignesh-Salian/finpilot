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
* **Handler**: Vignesh (Ledger & Auto-Categorization Service)
* **Purpose**: Feeds standardized transaction records parsed from bank statements or Account Aggregator streams into the core ledger.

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
      "amount": 45000,
      "currency": "INR",
      "direction": "DEBIT",
      "raw_narration": "UPI-SWIGGY-BANGALORE-REF291039401",
      "merchant_name": "Swiggy",
      "suggested_category": "Food & Dining"
    }
  ]
}
```

#### Response Schema
```json
{
  "status": "SUCCESS",
  "processed_count": 1,
  "duplicate_count": 0,
  "transaction_ids": ["tx_ledger_001"]
}
```

---

### Contract 2: Gross Income Query (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/income-summary`
* **Caller**: Nidhish (Tax Engine)
* **Handler**: Vignesh (Income & Ledger Service)
* **Purpose**: Ingests total gross income across categories to calculate annual taxable income.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "gross_salary_income": 300000000,
  "dividend_income": 4500000,
  "interest_income": 3200000,
  "rental_income": 0,
  "other_income": 1500000,
  "currency": "INR"
}
```

---

### Contract 3: Investment Trade History (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/investment-trades`
* **Caller**: Nidhish (Capital Gains Engine)
* **Handler**: Vignesh (Portfolio Service)
* **Purpose**: Retrieves buy/sell trade pairs with dates, prices, and holding durations to calculate STCG and LTCG.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "trades": [
    {
      "trade_id": "trd_8912",
      "asset_class": "EQUITY_LISTED",
      "symbol": "INFY",
      "buy_date": "2025-04-10T10:00:00Z",
      "buy_price": 142000,
      "sell_date": "2026-08-15T11:30:00Z",
      "sell_price": 185000,
      "quantity": 100,
      "stt_paid": true,
      "holding_duration_days": 492
    }
  ]
}
```

---

### Contract 4: Deductible Expense Candidates (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/deductible-expenses`
* **Caller**: Nidhish (Tax Optimization Engine)
* **Handler**: Vignesh (Expense Service)
* **Purpose**: Surfaces transactions tagged as potential tax deductions under Section 80C, 80D, 80G, or HRA.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "deductible_candidates": [
    {
      "transaction_id": "tx_ledger_099",
      "date": "2026-05-15",
      "amount": 2500000,
      "suggested_section": "80D",
      "merchant": "HDFC ERGO Health",
      "description": "Health Insurance Annual Premium"
    }
  ]
}
```

---

### Contract 5: Full FY Transaction Audit History (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/fy-transactions`
* **Caller**: Nidhish (Tax Reconciliation & Audit Service)
* **Handler**: Vignesh (Ledger Service)
* **Purpose**: Delivers the complete categorized ledger stream for a financial year for tax audit preparation.

---

### Contract 6: Tax Rule Status & Attribution (Vignesh <- Nidhish)
* **Endpoint**: `GET /api/v1/internal/ca/tax-rules/status`
* **Caller**: Vignesh (Dashboard & Reporting Service)
* **Handler**: Nidhish (Official Tax Rules Update Engine)
* **Purpose**: Retrieves active tax rule versions and official government citations for attribution badges.

#### Response Schema
```json
{
  "financial_year": "2026-2027",
  "active_rule_version": "v2.1",
  "governing_document": "Finance Act 2026 / Gazette Notification No. 24/2026",
  "last_verified_at": "2026-03-29T08:30:00Z",
  "verification_checksum": "sha256:7f8a91b..."
}
```

---

### Contract 7: Financial Telemetry for AI (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/user-context`
* **Caller**: Nidhish (AI Financial Assistant)
* **Handler**: Vignesh (CFO Aggregation Service)
* **Purpose**: Delivers aggregated cash flow metrics and top expenses to ground AI responses without passing raw PII.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "current_net_worth": 450000000,
  "monthly_cash_flow": {
    "income": 25000000,
    "expenses": 11500000,
    "savings_rate_pct": 54.0
  },
  "top_expense_categories": [
    { "category": "Rent & Housing", "amount": 4500000 },
    { "category": "Food & Dining", "amount": 2800000 }
  ],
  "budget_health": {
    "status": "ON_TRACK",
    "breached_categories": []
  }
}
```
