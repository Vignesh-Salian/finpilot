# Vignesh — Personal CFO Domain (Finance & Investments)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Cash Flow, Transaction Ledger, Budgets, Investments, Net Worth & Tax Feeds

---

## 1. Domain Overview & Mandate

Vignesh owns the **Personal CFO** architecture of FinPilot. His objective is to build an immutable, double-entry financial ledger and analytics suite that provides users with complete visibility over their daily cash flow, wealth accumulation, and long-term milestones.

Crucially, **Vignesh's finance and investment modules serve as the foundational data provider for Nidhish's Tax Engine**. The tax system cannot calculate statutory liabilities without the granular financial data produced by Vignesh's ledger and portfolio engines:

```
[Vignesh: Personal CFO Engine]
  • Income Streams (Salary, Freelance, Business)
  • Daily Expenses & Deductible Receipts
  • Transaction Ledger & Historical Logs
  • Investment Trade Lots (Equities, MFs, Debt)
  • Interest & Dividend Income Feeds
                   │
                   ▼
        [Internal API Feeds]
                   │
                   ▼
[Nidhish: Personal CA & Tax Engine]
  • Taxable Income Computation
  • Section 80C/80D Deductions
  • Capital Gains (STCG/LTCG)
  • Advance Tax Schedules
  • Tax-Regime Comparison
```

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Income Management**: Salary credits, freelance/consulting earnings, rental cash flows, dividends, and interest income tracking.
* **Expense Management**: Daily transaction tracking, merchant tagging, split bills, recurring expense tracking, and payment mode categorizations.
* **Transaction Management & Ledger**: Core double-entry-style immutable transaction ledger with transaction state machines (`PENDING`, `CLEARED`, `RECONCILED`).
* **Categories & Rules**: Hierarchical taxonomy (Needs, Wants, Savings, Debt) and high-speed rule matching engine (regex, keyword, threshold matching) for auto-tagging.
* **Budget Management**: Envelope and zero-based budgeting, monthly category spending limits, rollover logic, and variance calculations.
* **Financial Dashboard**: Core CFO executive summary views (cash flow gauges, monthly burn rate, budget progress, net worth trend).
* **Financial Goals**: Goal planning (Emergency Fund, Down Payment, Vehicle, Vacation) with SIP calculators and timeline projection curves.
* **Investment Portfolio**: Tracking holdings and trade transactions across Stocks, Mutual Funds, ETFs, Fixed Deposits, Gold, and EPF/PPF, including returns (XIRR, CAGR, Absolute P&L).
* **Net Worth Engine**: Asset and liability balance consolidation, historical equity curves, debt amortization, and net worth milestone alerts.
* **Financial Reports**: Monthly cash flow statements, P&L reports, spending heatmaps, category distributions, and CSV/PDF export engines.
* **Tax Data Provider Services**: Exposing validated internal APIs that feed income, trades, interest, and deductible expense streams into Nidhish's Tax Module.

### I DO NOT OWN (Owned by Nidhish)
* **Official Tax Rules Update Engine**: Official government source monitoring (CBDT, FinMin, ITD), document retrieval, AI parsing with deterministic validation, and rule activation.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) and audit logs.
* **Tax Calculation & Slabs**: Tax brackets, surcharge, cess, Section 87A rebates, and tax computation algorithms.
* **TDS Tracking & Form 26AS/AIS**: Deductions at source tracking and government tax credit reconciliation.
* **Capital Gains Tax Engine**: STCG/LTCG tax classification, holding period indexation, and Section 112A calculations (Vignesh provides raw trade logs; Nidhish calculates the tax).
* **Advance Tax Projections**: Quarterly installment forecasting and Sections 234B/C interest calculations.
* **Tax-Regime Comparison**: Old vs. New tax regime comparison simulator and tax-saving recommendations.
* **Bank Integrations & Raw Aggregator Sync**: Account Aggregator APIs, bank statement parsers, and raw transaction ingestion workers.
* **AI Financial Assistant**: LLM integration, prompt engineering, RAG indexing, and conversational chat UI.
* **Notification Dispatcher**: Push/email/SMS notification delivery infrastructure.
* **Security Key Vault**: Master credential encryption, OAuth token lifecycle management.

### I DEPEND ON (What Vignesh Needs from Nidhish)
* **Standardized Ingested Transactions**: Nidhish's sync engine extracts external transactions from bank statements or Account Aggregators and invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Vignesh queries Nidhish to deduct accrued tax liabilities from the Net Worth and cash flow forecasts.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Vignesh retrieves active tax rule versions and citations to display in dashboard summaries and financial reports.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Vignesh calls Nidhish's simulator to display estimated tax impact before a user confirms an investment sale or rebalancing trade.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Vignesh emits budget breach and goal milestone events to Nidhish's notification service for multi-channel dispatch.

### I PROVIDE (What Vignesh Provides to Nidhish)
Vignesh provides all required financial transaction and portfolio telemetry to Nidhish via clean internal interfaces:
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Detailed gross salary, bonuses, freelance earnings, dividend distributions, and interest credits for a given financial year.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Transactions tagged as eligible for statutory deductions (e.g. Section 80C life insurance / tuition fees, Section 80D health insurance, Section 80G donations, HRA rent receipts).
* **Financial-Year Transaction History (`GET /api/v1/internal/cfo/fy-transactions`)**: Complete, categorized audit stream of all transactions in a financial year for statutory reconciliation and tax audit preparation.
* **Investment Trade Lots (`GET /api/v1/internal/cfo/investment-trades`)**: Realized buy/sell trade pairs, asset classes (Equity, Debt, Real Estate), transaction dates, purchase prices, sell prices, quantities, and STT flags for STCG/LTCG computation.
* **Interest & Dividend Income Breakdown (`GET /api/v1/internal/cfo/investment-yields`)**: Separate categorization of savings account interest (for Section 80TTA/80TTB), FD interest, and corporate dividends.
* **User Account & Asset Profile (`GET /api/v1/internal/cfo/account-info`)**: User residential status, active asset balances, and accounts overview.
* **Aggregated CFO Context for AI (`GET /api/v1/internal/cfo/user-context`)**: Delivers net worth, current month cash flow, burn rate, and top spending categories to ground Nidhish's AI Assistant.

---

## 3. Detailed Functional Areas & Tax Integration Contracts

### Area 1: Income Management & Tax Data Feed
* **Objective**: Track all incoming cash flows and package gross income streams for Nidhish's Tax Engine.
* **Responsibilities**: Multi-source income logging, automated salary cycle detection, bonus attribution, and segregating taxable vs. exempt allowances.
* **Future Tax Contract Provided**:
  * `GET /api/v1/internal/cfo/income-summary?user_id=:id&fy=:year`: Returns gross salary, allowances, freelance receipts, and rental income.

### Area 2: Expense Management & Deductions Tagging
* **Objective**: Granular expense recording with automated detection of tax-deductible payments.
* **Responsibilities**: Daily expense tracking, merchant tagging, and auto-flagging transactions eligible for tax relief (health insurance premiums, children's tuition fees, ELSS investments, charity receipts).
* **Future Tax Contract Provided**:
  * `GET /api/v1/internal/cfo/deductible-expenses?user_id=:id&fy=:year`: Returns tagged deductible candidates categorized by potential Section (80C, 80D, 80G, HRA).

### Area 3: Transaction Management & Full FY Ledger
* **Objective**: Maintain an immutable, double-entry financial ledger and provide complete fiscal-year history to the tax module.
* **Responsibilities**: Account balance tracking, transaction lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`), and historical data preservation.
* **Future Tax Contract Provided**:
  * `GET /api/v1/internal/cfo/fy-transactions?user_id=:id&fy=:year`: Provides full categorized ledger transactions for tax compliance checks.

### Area 4: Investment Portfolio & Capital Gains Data Feed
* **Objective**: Track multi-asset wealth accumulation and provide trade logs to Nidhish's Capital Gains Engine.
* **Responsibilities**: Holding positions in Stocks, Mutual Funds, ETFs, FDs, Gold, and EPF/PPF; buy/sell transaction lot tracking; performance calculations (XIRR, CAGR, absolute returns).
* **Future Tax Contract Provided**:
  * `GET /api/v1/internal/cfo/investment-trades?user_id=:id&fy=:year`: Delivers realized trade lots with asset class, buy/sell dates, purchase cost, sale proceeds, and STT payment status.
  * `GET /api/v1/internal/cfo/investment-yields?user_id=:id&fy=:year`: Delivers interest and dividend breakdowns for tax schedule preparation.

### Area 5: Net Worth Engine & Tax Provisions
* **Objective**: Real-time calculation of total assets minus total liabilities, factoring in accrued tax liabilities.
* **Responsibilities**: Aggregating asset balances (cash, investments, real estate), deducting liabilities (mortgages, credit cards), and deducting accrued tax provisions received from Nidhish's `GET /api/v1/internal/ca/tax-summary`.
* **Testing Requirements**: Net worth balance invariance; seamless handling of retrospective tax adjustments.

### Area 6: Financial Dashboard & Regulatory Attribution
* **Objective**: High-impact executive cockpit summarizing financial health and active tax status.
* **Responsibilities**: Displaying cash flow gauges, burn rate, investment returns, and displaying the active tax rule version and attribution badge provided by Nidhish.

---

## 4. Security & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Fixed-Point Monetary Precision**: All monetary values must be represented as non-negative integers in the lowest currency unit (paise/cents) or arbitrary-precision decimals. No IEEE-754 floating point numbers.
* **Row-Level Security**: Every database query must enforce user tenancy constraints (`WHERE user_id = :authenticated_user_id`).
* **Historical Audit Invariance**: Financial year transaction logs must remain immutable to guarantee reproducible tax filings.

---

## 5. Suggested Implementation Order

1. **Step 1: Database Schemas & Ledger Core**: Accounts, Transactions, Categories, and Balance invariants.
2. **Step 2: Transaction Ingestion & Categorization Rules**: Ingestion API contract, pattern matcher for auto-categorization.
3. **Step 3: Income, Expense & Tax Deductible Tagging**: Expense entry, envelope budgeting, and auto-tagging potential 80C/80D expenses.
4. **Step 4: Investment Portfolio & Capital Gains Trade Feeds**: Holding positions, trade lot tracking, XIRR engine, and trade feed API for Nidhish.
5. **Step 5: Net Worth & Reports**: Consolidated balance aggregation, deducting tax provisions, historical snapshots.
6. **Step 6: Dashboard & CA Handshakes**: CFO cockpit widgets, verifying internal API handshakes with Nidhish.

---

## 6. Future Development Checklist

- [ ] Define database migrations for Accounts, Categories, Transactions, Budgets, Holdings, Goals, and Net Worth.
- [ ] Implement Ledger balance consistency check unit tests.
- [ ] Build high-performance regex/keyword categorization rule evaluator.
- [ ] Implement `POST /api/v1/internal/transactions/ingest` conforming to `docs/shared-contracts.md`.
- [ ] Implement `GET /api/v1/internal/cfo/income-summary` to feed Nidhish's Tax Engine.
- [ ] Implement `GET /api/v1/internal/cfo/investment-trades` to feed Nidhish's Capital Gains Engine.
- [ ] Implement `GET /api/v1/internal/cfo/investment-yields` for dividend and interest income feeds.
- [ ] Implement `GET /api/v1/internal/cfo/deductible-expenses` for Section 80C/80D analyzer.
- [ ] Implement `GET /api/v1/internal/cfo/fy-transactions` for full fiscal year transaction history.
- [ ] Implement `GET /api/v1/internal/cfo/user-context` for Nidhish's AI Assistant.
- [ ] Consume Nidhish's `GET /api/v1/internal/ca/tax-summary` for post-tax net worth adjustments.
- [ ] Display active tax rule version and attribution badge on CFO dashboard.
