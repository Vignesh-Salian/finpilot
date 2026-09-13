# Vignesh — Personal CFO Domain (Finance, Wealth & Debt)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Cash Flow, Ledger, Deposits, Loans, Debt Optimization, Net Worth & Recommendations

---

## 1. Domain Overview & Mandate

Vignesh owns the **Personal CFO** architecture of FinPilot. His mandate encompasses the user's complete balance sheet: tracking liquid cash flow, bank deposits (FD/RD), multi-asset investments, and outstanding loan liabilities.

Vignesh's engine transforms passive financial reporting into an active **SEE $\rightarrow$ UNDERSTAND $\rightarrow$ ACT** system:
* Calculating exact reducing-balance loan amortization schedules.
* Visually segregating wealth creation (Principal) from lender costs (Interest).
* Simulating capital allocation dilemmas via the **"What If I Prepay?"** engine.
* Powering the **Unified Net Worth** calculation ($\text{Total Assets} - \text{Total Liabilities}$).
* Generating data-driven **Personal CFO Recommendations** across 6 core pillars.

```
[Vignesh: Personal CFO Engine]
  • Raw Ledger & Merchant Normalization
  • Fixed Deposits (FD) & Recurring Deposits (RD)
  • Loans & Debt Amortization Schedules
  • Prepayment vs. Invest Simulator
  • Unified Net Worth Aggregation
  • Personal CFO Recommendations Engine
                   │
                   ▼
        [Internal API Feeds]
                   │
                   ▼
[Nidhish: Personal CA & Tax Engine]
  • FD Interest Taxability (Sec 80TTA/TTB & 194A TDS)
  • Home Loan Tax Relief (Sec 24b Interest & Sec 80C Principal)
  • Education Loan Tax Relief (Sec 80E Interest)
  • Contextual AI Financial Copilot Delivery
```

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Bank Deposits Management (FD & RD)**: Tracking principal, quarterly compounding terms, accrued interest, maturity schedules, and cumulative vs. payout options.
* **Deposits Dashboard & Maturity Alerting**: Cockpit displaying total deposits (e.g. ₹8.5L), interest earned, upcoming maturity alerts, and reinvestment/redirection workflows.
* **Loan & Debt Management**: Tracking Home Loans, Personal Loans, Car Loans, Education Loans, Gold Loans, and Credit Card debt.
* **Visual Debt Breakdown**: Visualizing the exact split between Principal (reducing debt) and Interest (paid to lender).
* **Loan Amortization Engine**: Precise month-by-month reducing-balance amortization schedules based on lender terms.
* **"What If I Prepay?" Scenario Simulator**: Algorithmic comparison between continuing the loan schedule, making lump-sum/incremental prepayments, or investing in equity index funds.
* **EMI Optimization & Refinancing Scanner**: Detecting interest rate disparities ($\ge 75\text{ bps}$) against market benchmark repo rates.
* **Unified Net Worth Engine**: Consolidating Total Assets (Cash, FDs, RDs, Equities, Gold, EPF) minus Total Liabilities (Home, Personal, Car loans, Credit cards).
* **Personal CFO Recommendations Engine**: Continuous 7-domain analysis producing actionable guidance across:
  💰 *Save More* | 📈 *Invest Better* | 🏦 *Optimize Deposits* | 💳 *Reduce Debt* | 🧾 *Reduce Tax Legally* | 🎯 *Reach Goals Faster*
* **Intelligent Merchant Recognition & Logo Engine**: Canonical merchant normalization (`NETFLIX.COM` $\rightarrow$ `Netflix`) and brand logo resolution.
* **Subscription & Recurring Payment Detection**: Automatic cadence detection and Upcoming Payments dashboard card.
* **Transaction Management & Double-Entry Ledger**: Ledger state machine (`PENDING`, `CLEARED`, `RECONCILED`) and balance invariants.

### I DO NOT OWN (Owned by Nidhish)
* **Official Tax Rules Update Engine**: Official government source monitoring (CBDT, FinMin, ITD), gazette retrieval, AI parsing with deterministic validation, and rule activation.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) and audit logs.
* **Tax Calculation & Slabs**: Multi-slab income tax computations, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **TDS Tracking & Form 26AS/AIS Reconciliation**: Deductions at source tracking and government tax credit reconciliation (including Section 194A on FDs).
* **Loan Tax Relief Calculations**: Computing exact tax deductions under Section 24(b) (Home loan interest up to ₹2L), Section 80C (Home loan principal up to ₹1.5L), and Section 80E (Education loan interest).
* **Capital Gains Tax Engine**: STCG/LTCG tax classification, holding period indexation, and Section 112A calculations.
* **Bank Integrations & Raw Aggregator Sync**: Account Aggregator APIs, bank statement parsers, and raw transaction ingestion workers.
* **AI Financial Assistant Conversational Interface**: LLM prompt engineering, RAG indexing, and chat UI.
* **Notification Dispatcher**: Push/email/SMS notification delivery infrastructure.

### I DEPEND ON (What Vignesh Needs from Nidhish)
* **Standardized Ingested Transactions**: Nidhish's sync engine extracts external transactions from bank statements or Account Aggregators and invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Vignesh queries Nidhish to deduct accrued tax liabilities from the Net Worth and cash flow forecasts.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Vignesh retrieves active tax rule versions and citations to display in dashboard summaries and financial reports.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Vignesh calls Nidhish's simulator to display estimated tax impact before a user confirms an investment sale or rebalancing trade.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Vignesh emits budget breach, maturity, and goal milestone events to Nidhish's notification service.

### I PROVIDE (What Vignesh Provides to Nidhish)
* **FD & RD Interest Telemetry (`GET /api/v1/internal/cfo/deposits-interest`)**: Provides accrued and paid FD/RD interest for Section 80TTA/80TTB calculation and Section 194A TDS reconciliation.
* **Loan Repayment & Interest Telemetry (`GET /api/v1/internal/cfo/loans-tax-data`)**: Provides home loan interest paid (for Section 24b), principal repaid (for Section 80C), and education loan interest (for Section 80E).
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Detailed gross salary, bonuses, freelance earnings, dividend distributions, and interest credits.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Transactions tagged as eligible for statutory deductions (Section 80C, 80D, 80G, HRA rent receipts).
* **Investment Trade Lots (`GET /api/v1/internal/cfo/investment-trades`)**: Realized buy/sell trade pairs for STCG/LTCG computation.
* **Full Balance Sheet & CFO Recommendations (`GET /api/v1/internal/cfo/cfo-intelligence`)**: Complete balance sheet state, upcoming payments, debt prepayment scenarios, and 6-pillar recommendations to ground Nidhish's AI Copilot.

---

## 3. Detailed Functional Areas: Balance Sheet & CFO Core

### Area 1: Bank Deposits Management (FD & RD)
* **Objective**: Track fixed-income deposits with exact quarterly compounding and maturity forecasting.
* **Responsibilities**:
  * Recording Principal, Bank, Start/End dates, Interest rate, and Compounding frequency (Quarterly).
  * Supporting Cumulative vs. Periodic Payout structures.
  * Computing daily accrued interest and estimated maturity amounts.
  * Tracking Section 194A TDS thresholds (₹40,000 / ₹50,000 limit).
* **Future API Provided**: `GET /api/v1/cfo/deposits`, `POST /api/v1/cfo/deposits`.

### Area 2: Loans & Debt Liabilities Management
* **Objective**: Model all consumer and commercial loans with clear principal vs. interest tracking.
* **Responsibilities**:
  * Tracking Home, Personal, Auto, Education, and Gold loans.
  * Storing original principal, current balance, interest rate (fixed/floating), tenure, and monthly EMI.
  * Visualizing the monthly split: Principal (debt reduction) vs. Interest (lender cost).
  * Tracking cumulative interest paid and remaining future interest liability.
* **Future API Provided**: `GET /api/v1/cfo/loans`, `POST /api/v1/cfo/loans`.

### Area 3: Loan Amortization Engine
* **Objective**: Generate precise month-by-month reducing-balance amortization schedules.
* **Responsibilities**:
  * Implementing reducing-balance formulas: $\text{Interest} = \text{Balance} \times \frac{r}{1200}$, $\text{Principal} = \text{EMI} - \text{Interest}$.
  * Generating schedules showing Month, EMI, Principal, Interest, Balance, and Cumulative Interest.
* **Future API Provided**: `GET /api/v1/cfo/loans/:id/amortization`.

### Area 4: "What If I Prepay?" Scenario Simulator
* **Objective**: Provide objective mathematical comparisons for debt prepayment vs. equity investing.
* **Responsibilities**:
  * Simulating Option A (Continue schedule), Option B (Prepay lump-sum or incremental amount), and Option C (Invest surplus in equity index fund).
  * Calculating guaranteed interest saved vs. projected investment returns with explicit volatility and risk disclosures.
* **Future API Provided**: `POST /api/v1/cfo/loans/simulate-prepayment`.

### Area 5: Unified Net Worth Engine
* **Objective**: Maintain an accurate, real-time balance sheet: $\text{Assets} - \text{Liabilities}$.
* **Responsibilities**:
  * Aggregating Liquid Cash, FDs, RDs, Equities, Mutual Funds, Gold, and Retirement accounts.
  * Deducting Home Loans, Personal Loans, Car Loans, Education Loans, and Credit Card debt.
  * Generating historical time-series net worth snapshots.
* **Future API Provided**: `GET /api/v1/cfo/net-worth`.

### Area 6: Personal CFO Recommendations Engine
* **Objective**: Continuously synthesize the 7 financial domains into prioritized, actionable guidance.
* **Responsibilities**:
  * Analyzing `Income + Expenses + Investments + Deposits + Loans + Taxes + Goals`.
  * Producing categorized suggestions across the 6 pillars: Save More, Invest Better, Optimize Deposits, Reduce Debt, Reduce Tax Legally, and Reach Goals Faster.
* **Future API Provided**: `GET /api/v1/internal/cfo/cfo-intelligence`.

---

## 4. Security & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Integer / Fixed-Point Monetary Precision**: All monetary values are represented as non-negative integers in the lowest currency unit (paise/cents).
* **Advisory Disclaimer**: All calculations, prepayment simulations, and recommendations are educational financial guidance and do not replace certified financial or tax advice.

---

## 5. Suggested Implementation Order

1. **Step 1: Database Schemas & Balance Sheet Entities**: Accounts, Deposits (FD/RD), Loans, Transactions, and Categories.
2. **Step 2: Deposits Engine**: Quarterly compounding math, accrued interest tracking, and maturity alerts.
3. **Step 3: Loan Management & Amortization Engine**: Reducing-balance math, amortization tables, and Principal vs. Interest visual cards.
4. **Step 4: Prepayment Simulator & Refinancing Scanner**: Scenario comparison engine (Option A, B, C) with transparent risk disclosures.
5. **Step 6: Unified Net Worth & CFO Recommendations**: Aggregating assets minus liabilities, historical equity curves, and 6-pillar action generator.
6. **Step 7: CA & AI Handshakes**: Providing deposit interest and loan relief feeds to Nidhish's Tax Engine and AI Copilot.

---

## 6. Future Development Checklist

- [ ] Design database migrations for `deposits_fd`, `deposits_rd`, `loans`, `loan_amortization_cache`, and `cfo_recommendations`.
- [ ] Implement quarterly compounding formula for Fixed Deposits.
- [ ] Build Deposits Cockpit UI with upcoming maturity warning badges.
- [ ] Implement reducing-balance loan amortization calculation engine.
- [ ] Build visual loan card distinguishing Principal (equity building) vs. Interest (lender expense).
- [ ] Implement "What If I Prepay?" scenario simulator comparing prepayment vs. index investing.
- [ ] Build Unified Net Worth aggregator ($\text{Total Assets} - \text{Total Liabilities}$).
- [ ] Build 6-pillar Personal CFO Recommendations Engine.
- [ ] Implement `GET /api/v1/internal/cfo/deposits-interest` for Nidhish's Section 194A/80TTA module.
- [ ] Implement `GET /api/v1/internal/cfo/loans-tax-data` for Nidhish's Section 24b/80C/80E tax deductions.
- [ ] Implement `GET /api/v1/internal/cfo/cfo-intelligence` to ground Nidhish's AI Financial Copilot.
