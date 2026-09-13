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

### Contract 2: Real Estate & Plot Sales Telemetry (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/real-estate-trades`
* **Caller**: Nidhish (Real Estate Capital Gains Engine)
* **Handler**: Vignesh (Real Estate Management Service)
* **Purpose**: Delivers realized property/plot sales, acquisition date, base cost, stamp duty, improvement costs, and sale proceeds for Section 54/54EC capital gains calculations.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "financial_year": "2026-2027",
  "real_estate_sales": [
    {
      "property_id": "prop_plot_devanahalli_42",
      "property_name": "Devanahalli Airport Plot #42",
      "property_type": "LAND_PLOT",
      "acquisition_date": "2022-01-15",
      "sale_date": "2026-09-10",
      "holding_duration_days": 1699,
      "base_purchase_price": 150000000,
      "stamp_duty_and_fees": 12000000,
      "capital_improvements": 5000000,
      "total_cost_basis": 167000000,
      "gross_sale_proceeds": 210000000,
      "gross_capital_gain": 43000000,
      "eligible_for_sec54ec": true
    }
  ]
}
```

---

### Contract 3: Deposit Interest Telemetry (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/deposits-interest`
* **Caller**: Nidhish (Deposit Interest Tax Engine)
* **Handler**: Vignesh (Deposits Management Service)
* **Purpose**: Provides accrued and paid FD/RD interest for Section 80TTA/80TTB calculation and Section 194A TDS reconciliation.

---

### Contract 4: Loan Repayment & Interest Telemetry (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/loans-tax-data`
* **Caller**: Nidhish (Loan Tax Relief Engine)
* **Handler**: Vignesh (Loan Management Service)
* **Purpose**: Provides exact home loan interest paid (Section 24b), principal repaid (Section 80C), and education loan interest (Section 80E).

---

### Contract 5: Full Balance Sheet & CFO Intelligence (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/cfo-intelligence`
* **Caller**: Nidhish (Conversational AI Financial Copilot)
* **Handler**: Vignesh (Personal CFO Recommendations Engine)
* **Purpose**: Provides the complete financial life tracker state across all 9 asset classes and 7 liability types to answer the 11 Core Questions.

#### Response Schema
```json
{
  "user_id": "usr_vignesh_01",
  "net_worth": {
    "total_assets": 482000000,
    "total_liabilities": 341500000,
    "net_worth_value": 140500000
  },
  "asset_breakdown": {
    "liquid_and_cash": 15000000,
    "bank_deposits_fd_rd": 85000000,
    "equities_and_mfs": 185000000,
    "real_estate_and_plots": 120000000,
    "retirement_epf_ppf": 52000000,
    "precious_metals_gold": 25000000
  },
  "liability_breakdown": {
    "home_loans": 324000000,
    "vehicle_loans": 12000000,
    "credit_cards": 5500000
  },
  "cash_flow": {
    "monthly_surplus": 4500000,
    "monthly_burn": 11500000
  },
  "cfo_recommendations_6_pillars": [
    {
      "pillar": "SAVE",
      "title": "Discretionary Spending Review",
      "message": "Trimming subscriptions could free ₹1,200/mo into emergency savings."
    },
    {
      "pillar": "INVEST",
      "title": "Idle Cash Deployment",
      "message": "Deploy ₹1,40,000 idle cash into diversified index equity funds."
    },
    {
      "pillar": "PROTECT",
      "title": "Emergency Fund Allocation",
      "message": "Maintain ₹3,00,000 in liquid reserve representing 6 months of baseline living expenses."
    },
    {
      "pillar": "REDUCE_DEBT",
      "title": "High-Interest Personal Loan Payoff",
      "message": "Deploy maturing FD proceeds to eliminate ₹3,00,000 personal loan costing 12.5%."
    },
    {
      "pillar": "OPTIMIZE_TAX",
      "title": "Section 24(b) Deduction Claim",
      "message": "Claim maximum ₹2,00,000 deduction on home loan interest under Old Regime."
    },
    {
      "pillar": "REACH_GOALS",
      "title": "House Down Payment Acceleration",
      "message": "Channel monthly cash surplus to achieve milestone 3 months ahead of schedule."
    }
  ]
}
```

---

### Contract 6: Stock, Mutual Fund & IPO Trades (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/investment-trades`
* **Caller**: Nidhish (Capital Gains Engine)
* **Handler**: Vignesh (Portfolio Service)
* **Purpose**: Retrieves buy/sell trade pairs and IPO listing day flips to calculate STCG and LTCG.

---

### Contract 7: Gross Income Query (Nidhish <- Vignesh)
* **Endpoint**: `GET /api/v1/internal/cfo/income-summary`
* **Caller**: Nidhish (Tax Engine)
* **Handler**: Vignesh (Income & Ledger Service)
* **Purpose**: Ingests total gross income across categories (salary, freelance, rental, interest, dividends).

---

### Contract 8: Tax Rule Status & Attribution (Vignesh <- Nidhish)
* **Endpoint**: `GET /api/v1/internal/ca/tax-rules/status`
* **Caller**: Vignesh (Dashboard & Reporting Service)
* **Handler**: Nidhish (Official Tax Rules Update Engine)
* **Purpose**: Retrieves active tax rule versions and official government citations for attribution badges.
