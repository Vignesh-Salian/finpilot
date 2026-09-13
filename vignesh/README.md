# Vignesh — Personal CFO Domain (Finance & Investments)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Cash Flow, Transaction Ledger, Merchant Recognition, Budgets, Investments, Net Worth & Tax Feeds

---

## 1. Domain Overview & Mandate

Vignesh owns the **Personal CFO** architecture of FinPilot. His objective is to build an immutable, double-entry financial ledger, an **Intelligent Merchant Recognition & Normalization Engine**, cash flow analytics, wealth tracking, and an AI-first dark fintech dashboard.

Crucially, **Vignesh's finance, merchant, and investment modules serve as the foundational data backbone across the entire platform**:

```
[Vignesh: Personal CFO Engine]
  • Raw Transaction Ingestion & Ledger
  • Intelligent Merchant Recognition & Logo Resolver
  • Subscription & Recurring Payment Detector
  • Upcoming Payments & Cash Flow Forecaster
  • Investment Portfolio & Trade Logs
                   │
                   ▼
        [Internal API Feeds]
                   │
                   ▼
[Nidhish: Personal CA & Tax Engine]
  • Taxable Income Computation
  • Capital Gains (STCG/LTCG via Broker Trades)
  • Deductible Expenses (80C/80D/80G)
  • Contextual AI Financial Insights (Subscription Audit)
```

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Intelligent Merchant Recognition & Normalization**: Canonical merchant resolution (e.g. `NETFLIX.COM`, `NETFLIX INDIA` $\rightarrow$ **Netflix**), merchant entity catalog, brand logo resolution, and fallback badge rendering.
* **Subscription & Recurring Payment Detection**: Pattern-matching heuristics on transaction histories (detecting cadence, amount consistency, next expected charge date, estimated yearly cost).
* **Upcoming Payments & Subscriptions Dashboard Widget**: Proactive calendar forecasting card with total expected payments and urgency-colored badges (🔴 Tomorrow, 🟢 15 Sep, 🔵 18 Sep).
* **Enhanced Transaction UI**: Visual dark fintech transactions table displaying high-resolution merchant logos, category pills, amounts, status badges, and action triggers.
* **Transaction Management & Ledger**: Immutable double-entry ledger with lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`) and balance invariants.
* **Categories & Classification Rules**: Hierarchical taxonomy (Needs, Wants, Savings, Debt) and user rule-matching heuristics.
* **Income & Expense Management**: Salary cycles, split bills, recurring expense tracking, and deductible tagging.
* **Budget Management**: Envelope budgeting, monthly category spending caps, rollover logic, and budget variance metrics.
* **Investment Portfolio Tracking**: Tracking holdings in Stocks, Mutual Funds, ETFs, FDs, and Gold; automatic attribution from recognized broker/AMC transactions (e.g. *Zerodha, Groww, HDFC AMC*).
* **Net Worth Engine**: Asset and liability balance consolidation, historical equity curves, debt amortization, and deducting accrued tax provisions.
* **Financial Reports**: Cash flow statements, P&L reports, and exportable statements (PDF/CSV).

### I DO NOT OWN (Owned by Nidhish)
* **Official Tax Rules Update Engine**: Official government source monitoring (CBDT, FinMin, ITD), document retrieval, AI parsing with deterministic validation, and rule activation.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year and statutory audit logs.
* **Tax Calculation & Slabs**: Multi-slab income tax computations, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **TDS Tracking & Form 26AS/AIS**: Deductions at source tracking and tax credit reconciliation.
* **Capital Gains Tax Engine**: STCG/LTCG tax classification, holding period indexation, and Section 112A calculations (Vignesh provides raw trade logs; Nidhish calculates tax).
* **Advance Tax Projections**: Quarterly installment forecasting and Sections 234B/C interest calculations.
* **Tax-Regime Comparison & Tax-Saving Analysis**: Old vs. New comparison simulator and Section 80C/80D optimization engine.
* **Bank Integrations & Raw Aggregator Sync**: Account Aggregator APIs, bank statement parsers, and raw transaction ingestion workers.
* **AI Financial Assistant**: LLM integration, prompt engineering, RAG indexing, and conversational chat UI.
* **Notification Dispatcher**: Multi-channel alert delivery infrastructure.

### I DEPEND ON (What Vignesh Needs from Nidhish)
* **Standardized Ingested Transactions**: Nidhish's sync engine extracts external transactions from bank statements or Account Aggregators and invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Vignesh queries Nidhish to deduct accrued tax liabilities from the Net Worth and cash flow forecasts.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Vignesh retrieves active tax rule versions and citations to display in dashboard summaries and financial reports.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Vignesh calls Nidhish's simulator to display estimated tax impact before a user confirms an investment sale or rebalancing trade.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Vignesh emits budget breach and goal milestone events to Nidhish's notification service for multi-channel dispatch.

### I PROVIDE (What Vignesh Provides to Nidhish)
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Detailed gross salary, bonuses, freelance earnings, dividend distributions, and interest credits for a given financial year.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Transactions tagged as eligible for statutory deductions (Section 80C, 80D, 80G, HRA rent receipts).
* **Financial-Year Transaction History (`GET /api/v1/internal/cfo/fy-transactions`)**: Complete, categorized audit stream of all transactions in a financial year for statutory reconciliation and tax audit preparation.
* **Investment Trade Lots (`GET /api/v1/internal/cfo/investment-trades`)**: Realized buy/sell trade pairs, asset classes (Equity, Debt, Real Estate), transaction dates, purchase prices, sell prices, quantities, and STT flags for STCG/LTCG computation.
* **Subscription & Recurring Spending Telemetry (`GET /api/v1/internal/cfo/subscriptions-summary`)**: Exposes active subscriptions, monthly subscription burn, and upcoming charges to ground Nidhish's AI Assistant insights.
* **Aggregated CFO Context for AI (`GET /api/v1/internal/cfo/user-context`)**: Delivers net worth, current month cash flow, burn rate, and top spending categories to ground Nidhish's AI Assistant.

---

## 3. Detailed Functional Areas: Merchant Recognition & CFO Core

### Area 1: Intelligent Merchant Recognition & Normalization
* **Objective**: Transform messy raw bank descriptions into clean canonical brands with high-resolution logos.
* **Responsibilities**:
  * Pattern-matching normalizer resolving variants (e.g. `NETFLIX.COM`, `Netflix Mumbai` $\rightarrow$ **Netflix**).
  * Curated brand asset library (SVGs/icons) with deterministic fallback glyphs.
  * Mapping merchants to default categories and transaction types (`Subscription`, `Utility`, `Investment`, `Shopping`).
  * Connecting recognized broker/AMC transactions (*Zerodha, Groww, HDFC AMC*) directly to the investment portfolio.
  * Connecting recognized utility providers (*BESCOM, Tata Power, Airtel Fiber*) to recurring bills.
* **Future API Provided**: `GET /api/v1/cfo/merchants/:id`, `POST /api/v1/cfo/merchants/normalize`.

### Area 2: Subscription & Recurring Payment Detection Engine
* **Objective**: Automatically detect subscriptions and recurring bills based on transaction history without requiring manual setup.
* **Responsibilities**:
  * Historical time-series cadence detection ($28\text{--}31$ days for monthly, $88\text{--}92$ days for quarterly, $360\text{--}366$ days for annual).
  * Amount consistency analysis (fixed subscriptions vs. elastic utility bills $\pm 25\%$).
  * Computing next expected charge date and estimated annualized cost ($\text{Monthly} \times 12$).
* **Future API Provided**: `GET /api/v1/cfo/subscriptions`, `GET /api/v1/internal/cfo/subscriptions-summary`.

### Area 3: Dashboard UI/UX & Upcoming Payments Widget
* **Objective**: Deliver a premium AI-first dark fintech user experience.
* **Responsibilities**:
  * Implementing the **Upcoming Payments / Subscriptions Card** displaying expected debits, total monthly commitment, and urgency indicators (🔴 Tomorrow, 🟢 15 Sep, 🔵 18 Sep).
  * Implementing the **Recent Transactions Table** with 40x40px merchant logos, category pills, amount styling, status badges, and action triggers.
  * Enforcing dark fintech design tokens: Deep obsidian green-black (`#0B0F0E`), clean cards (`#131B18`), and emerald accents (`#10B981`).

### Area 4: Transaction Ledger & Balance Invariants
* **Objective**: Maintain an immutable, double-entry financial ledger.
* **Responsibilities**: Account balance updates, transaction state machine (`PENDING`, `CLEARED`, `RECONCILED`), and balance invariance checks ($\sum \text{Debits} - \sum \text{Credits} = \text{Balance}$).

### Area 5: Investment Portfolio & Capital Gains Data Feed
* **Objective**: Track multi-asset wealth accumulation and provide trade logs to Nidhish's Capital Gains Engine.
* **Responsibilities**: Ingesting broker trade feeds, tracking holding positions, calculating portfolio returns (XIRR, CAGR), and exposing trade lots to Nidhish via `GET /api/v1/internal/cfo/investment-trades`.

---

## 4. Security & Credential Protection Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Metadata-Only Operations**: Merchant identification operates exclusively on authorized transaction narrations and metadata legitimately provided through statements or Account Aggregators.
* **Fixed-Point Monetary Precision**: All monetary values must be represented as non-negative integers in the lowest currency unit (paise/cents) or arbitrary-precision decimals. No IEEE-754 floating point numbers.

---

## 5. Suggested Implementation Order

1. **Step 1: Database Schemas & Ledger Core**: Accounts, Transactions, Categories, and Balance invariants.
2. **Step 2: Merchant Recognition & Asset Resolver**: Merchant catalog, normalization rules, and SVG brand logo resolver.
3. **Step 3: Subscription Detection Engine**: Interval cadence heuristics, recurring amount consistency, next charge calculation.
4. **Step 4: Dark Fintech Dashboard Components**: Upcoming Payments card, Recent Transactions row with logos, and cash flow gauges.
5. **Step 5: Investment Portfolio & Broker Attribution**: Holding positions, trade lot tracking, XIRR engine, and trade feed API for Nidhish.
6. **Step 6: Net Worth, Reports & CA Handshakes**: Consolidated balance aggregation, deducting tax provisions, and verifying internal API handshakes with Nidhish.

---

## 6. Future Development Checklist

- [ ] Design database migrations for `merchants`, `subscriptions`, `transactions` (with `merchant_id` & `is_recurring`), and `accounts`.
- [ ] Build merchant normalization engine mapping raw strings (`NETFLIX.COM`, `AMZN Mktp`) to canonical entities.
- [ ] Create curated SVG brand asset library and fallback lettermark badge renderer.
- [ ] Implement automated subscription detection heuristics based on historical transaction intervals.
- [ ] Build Upcoming Payments / Subscriptions card with urgency badges (🔴 Tomorrow, 🟢 15 Sep, 🔵 18 Sep).
- [ ] Implement Recent Transactions UI component following AI-first dark fintech styling (`#0B0F0E`, `#10B981`).
- [ ] Implement `GET /api/v1/internal/cfo/subscriptions-summary` to feed Nidhish's AI Assistant.
- [ ] Implement `POST /api/v1/internal/transactions/ingest` to receive raw narrations from Nidhish's sync engine.
- [ ] Connect recognized broker/AMC transactions (Zerodha, Groww, Mutual Funds) directly to portfolio tracking.
- [ ] Connect recognized utility providers (BESCOM, Tata Power, Telecom) to upcoming bill forecasts.
