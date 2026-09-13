# Vignesh — Personal CFO Domain (Finance & Investments)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Cash Flow, Transaction Ledger, Budgets, Investments & Net Worth

---

## 1. Domain Overview & Mandate

Vignesh owns the **Personal CFO** architecture of FinPilot. His objective is to build a rock-solid, double-entry financial ledger and analytics suite that provides users with complete transparency and control over their daily finances, wealth accumulation, and long-term milestones.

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

### I DO NOT OWN (Owned by Nidhidh)
* **Tax Management & Slabs**: Tax brackets, surcharge, cess, 87A rebates, and tax computation algorithms.
* **TDS Tracking & Form 26AS/AIS**: Deductions at source tracking and government tax credit reconciliation.
* **Capital Gains Tax Engine**: STCG/LTCG tax classification, holding period indexation, and Section 112A calculations (Vignesh provides the raw trade logs; Nidhidh calculates the tax).
* **Advance Tax Projections**: Quarterly installment forecasting and Sections 234B/C interest calculations.
* **Tax-Regime Comparison**: Old vs. New tax regime comparison simulator and tax-saving recommendations.
* **Bank Integrations & Sync**: Account Aggregator APIs, bank statement parsers, and raw transaction ingestion workers.
* **AI Financial Assistant**: LLM integration, prompt engineering, RAG indexing, and conversational chat UI.
* **Notification Dispatcher**: Push/email/SMS notification delivery infrastructure.
* **Security Key Vault**: Master credential encryption, OAuth token lifecycle management.

### I DEPEND ON (What Vignesh Needs from Nidhidh)
* **Standardized Ingested Transactions**: Nidhidh's sync engine extracts external transactions from bank statements or Account Aggregators and invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **Tax Liability Provisions**: Vignesh queries Nidhidh's `GET /api/v1/internal/ca/tax-summary` to deduct accrued tax liabilities from the Net Worth and cash flow forecasts.
* **Notification Webhook**: Vignesh emits budget breach and goal milestone events to Nidhidh's `POST /api/v1/internal/notifications/trigger` for multi-channel dispatch.

### I PROVIDE (What Vignesh Provides to Nidhidh)
* **Income Summary (`GET /api/v1/internal/cfo/income-summary`)**: Provides gross salary, freelance income, and dividend records for a fiscal year to feed Nidhidh's Tax Engine.
* **Investment Trades (`GET /api/v1/internal/cfo/investment-trades`)**: Provides buy/sell pairs, purchase dates, sale dates, quantities, and cost basis for Nidhidh's Capital Gains calculator.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Surfaces expenses flagged as eligible for tax deductions (e.g., life insurance, health insurance, tuition fees, charitable donations).
* **Aggregated CFO Context (`GET /api/v1/internal/cfo/user-context`)**: Delivers net worth, current month cash flow, burn rate, and top spending categories to ground Nidhidh's AI Assistant.

---

## 3. Detailed Functional Areas

### Area 1: Income Management
* **Objective**: Track all incoming cash flows, frequency, predictability, and taxability status.
* **Responsibilities**: Multi-source income logging, automated salary cycle detection, bonus attribution.
* **Expected Deliverables**: Income CRUD API, recurring income detector, income breakdown views.
* **Dependencies**: Bank ingestion feed from Nidhidh.
* **APIs Provided**: `GET /api/v1/cfo/income`, `POST /api/v1/cfo/income`, `GET /api/v1/internal/cfo/income-summary`.
* **Testing Requirements**: Recurring date projection tests, multi-currency conversion accuracy.
* **Security**: Enforce strict user isolation; encrypt employer and account details.

### Area 2: Expense Management
* **Objective**: Provide granular logging and visibility into every outgoing rupee/cent.
* **Responsibilities**: Expense logging, payment mode tagging (Credit Card, Debit Card, UPI, Cash), merchant tracking, split expenses among participants.
* **Expected Deliverables**: Expense entry endpoints, split bill calculator, merchant normalization engine.
* **Dependencies**: Ingested transactions from Nidhidh's sync engine.
* **APIs Provided**: `GET /api/v1/cfo/expenses`, `POST /api/v1/cfo/expenses`, `PATCH /api/v1/cfo/expenses/:id`.
* **Testing Requirements**: Split allocation sum checks (splits must equal 100% of expense amount).
* **Security**: No card CVVs or banking credentials recorded.

### Area 3: Transaction Management & Ledger
* **Objective**: Serve as the immutable, double-entry financial ledger of FinPilot.
* **Responsibilities**: Balance tracking across accounts (Bank, Wallet, Demat, Credit Card), transaction state machine (`PENDING` -> `CLEARED` -> `RECONCILED`), duplicate detection.
* **Expected Deliverables**: Thread-safe transaction ledger service, balance snapshot tables.
* **Dependencies**: Ingestion pipeline from Nidhidh.
* **APIs Provided**: `POST /api/v1/internal/transactions/ingest`, `GET /api/v1/cfo/transactions`.
* **Testing Requirements**: Ledger balance invariance: $\sum \text{Debits} - \sum \text{Credits} = \text{Balance}$.
* **Security**: Append-only audit log; corrections must be posted as offsetting adjustments, not hard deletes.

### Area 4: Categories & Rules Engine
* **Objective**: Automate classification of raw transactions into meaningful budgeting buckets.
* **Responsibilities**: Hierarchical categories (Parent -> Child), 50/30/20 standard rules, keyword & regex rule matching engine with priority ranking.
* **Expected Deliverables**: Rule evaluation engine, category manager UI and APIs.
* **Dependencies**: Raw transaction narrations from Nidhidh's sync engine.
* **APIs Provided**: `GET /api/v1/cfo/categories`, `POST /api/v1/cfo/rules/evaluate`.
* **Testing Requirements**: Benchmark rule matcher on 1,000 transactions in < 50ms.
* **Security**: ReDoS (Regular Expression Denial of Service) protection on user-entered regex rules.

### Area 5: Budget Management
* **Objective**: Enforce spending discipline through proactive envelope budgeting.
* **Responsibilities**: Monthly category caps, rollover unspent amounts, warning threshold triggers (80%, 100%).
* **Expected Deliverables**: Budgeting calculation engine, variance analytics, threshold alerts.
* **Dependencies**: Real-time expense aggregations; triggers Nidhidh's notification service.
* **APIs Provided**: `GET /api/v1/cfo/budgets`, `POST /api/v1/cfo/budgets`.
* **Testing Requirements**: Rollover arithmetic verification across month boundaries.
* **Security**: Safe threshold triggers without user data leakage.

### Area 6: Financial Dashboard
* **Objective**: High-impact executive cockpit summarizing the user's financial health.
* **Responsibilities**: Cash flow overview, monthly burn rate, budget progress gauges, recent transaction widgets.
* **Expected Deliverables**: Executive dashboard aggregate API and responsive frontend widgets.
* **Dependencies**: Aggregations from Ledger, Budgets, and Investments.
* **APIs Provided**: `GET /api/v1/cfo/dashboard`.
* **Testing Requirements**: Fast load time (< 200ms) via pre-calculated Redis or DB view caches.
* **Security**: Mask balances option for public/screen-share privacy.

### Area 7: Financial Goals
* **Objective**: Help users plan, fund, and track milestones (e.g., Emergency Fund, House Down Payment).
* **Responsibilities**: Target setting, linked savings accounts, monthly contribution calculations, time-to-completion projections.
* **Expected Deliverables**: Goal tracking service, SIP projection calculator.
* **Dependencies**: Account balances from Ledger.
* **APIs Provided**: `GET /api/v1/cfo/goals`, `POST /api/v1/cfo/goals`.
* **Testing Requirements**: Compound interest and SIP calculation parity with benchmark financial math.
* **Security**: User data isolation.

### Area 8: Investment Portfolio
* **Objective**: Track multi-asset wealth accumulation and portfolio performance.
* **Responsibilities**: Holding positions in Stocks, Mutual Funds, ETFs, FDs, Gold, and EPF/PPF; buy/sell transaction lot tracking; performance calculations (XIRR, CAGR, absolute returns).
* **Expected Deliverables**: Portfolio tracking engine, XIRR calculation worker, asset allocation donut chart.
* **Dependencies**: Manual trade inputs or imported trade books.
* **APIs Provided**: `GET /api/v1/cfo/investments/portfolio`, `GET /api/v1/internal/cfo/investment-trades`.
* **Testing Requirements**: Newton-Raphson XIRR convergence testing with irregular cash flows.
* **Security**: Sensitive brokerage account numbers masked.

### Area 9: Net Worth Engine
* **Objective**: Provide an accurate, real-time calculation of total assets minus total liabilities.
* **Responsibilities**: Summing all asset values (cash, investments, real estate, deposits) and deducting liabilities (mortgages, personal loans, credit card balances); daily/monthly snapshotting.
* **Expected Deliverables**: Net worth computation engine, time-series historical chart API.
* **Dependencies**: Accounts ledger, Investment valuations, and Tax provisions from Nidhidh.
* **APIs Provided**: `GET /api/v1/cfo/net-worth`.
* **Testing Requirements**: Historical snapshot integrity; backdated transaction adjustments.
* **Security**: Field-level encryption on loan and asset account numbers.

### Area 10: Financial Reports
* **Objective**: Generate clean, exportable financial summaries.
* **Responsibilities**: Monthly Cash Flow Statements, P&L summaries, spending breakdown heatmaps, PDF and CSV statement generators.
* **Expected Deliverables**: Reporting service and export workers.
* **Dependencies**: Ledger and Category historical data.
* **APIs Provided**: `GET /api/v1/cfo/reports/cash-flow`, `POST /api/v1/cfo/reports/export`.
* **Testing Requirements**: Verify PDF layout rendering and CSV formatting standards.
* **Security**: Ensure generated report files in temporary storage are automatically scrubbed.

---

## 4. Security & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot and all CFO modules must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Precision Math**: All monetary values must be represented in integer minor currency units (paise/cents) or arbitrary-precision decimals. No IEEE-754 floating point numbers for currency calculations.
* **Row-Level Security**: Every single database query must enforce user tenancy constraints (`WHERE user_id = :authenticated_user_id`).

---

## 5. Suggested Implementation Order

1. **Step 1: Database Schemas & Ledger Core**: Accounts, Transactions, Categories, and Balance invariants.
2. **Step 2: Transaction Ingestion & Rules Engine**: Ingestion API contract, pattern matcher for auto-categorization.
3. **Step 3: Income, Expense & Budgets**: Expense entry, envelope budgeting, rollover logic, and variance tracking.
4. **Step 4: Investment Portfolio & Goals**: Holding positions, trade lot tracking, XIRR engine, goal projection curves.
5. **Step 5: Net Worth & Reports**: Consolidated balance aggregation, historical snapshots, PDF/CSV reports.
6. **Step 6: Dashboard & CA Handshakes**: CFO cockpit widgets, verifying internal API handshakes with Nidhidh.

---

## 6. Future Development Checklist

- [ ] Define database migrations for Accounts, Categories, Transactions, Budgets, Holdings, Goals, and Net Worth.
- [ ] Implement Ledger balance consistency check unit tests.
- [ ] Build high-performance regex/keyword categorization rule evaluator.
- [ ] Implement `POST /api/v1/internal/transactions/ingest` conforming to `docs/shared-contracts.md`.
- [ ] Implement `GET /api/v1/internal/cfo/income-summary` for Nidhidh's Tax Engine.
- [ ] Implement `GET /api/v1/internal/cfo/investment-trades` for Nidhidh's Capital Gains Engine.
- [ ] Implement `GET /api/v1/internal/cfo/deductible-expenses` for Section 80C/80D analyzer.
- [ ] Implement `GET /api/v1/internal/cfo/user-context` for Nidhidh's AI Assistant.
- [ ] Implement XIRR calculation with automated test vectors.
- [ ] Build responsive CFO Dashboard UI components.
