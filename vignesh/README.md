# Vignesh — Personal CFO Domain (Finance, Wealth, Debt & Assets)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Complete Financial Life Tracker, Balance Sheet, Real Estate, IPOs, Debt Optimization & Recommendations

---

## 1. Domain Overview & Mandate

Vignesh owns the **Personal CFO & Complete Financial Life Tracking** architecture of FinPilot. His objective is to construct the high-integrity financial ledger, multi-asset portfolio, real estate tracking engine, and debt optimization framework that empowers the user to answer:

$$\textbf{"Where is all my money?"} \quad \textbf{"What do I own?"} \quad \textbf{"What do I owe?"} \quad \textbf{"What should I do next?"}$$

Vignesh's engine tracks every asset class, liability, and cash flow stream, synthesizes them into the **Unified Net Worth** calculation, and powers the **Save $\rightarrow$ Invest $\rightarrow$ Protect $\rightarrow$ Reduce Debt $\rightarrow$ Optimize Tax $\rightarrow$ Reach Goals** recommendation engine.

```
[Vignesh: Personal CFO Engine]
  • Complete Asset Registry (Cash, FDs, Stocks, MFs, Real Estate, Gold, EPF/PPF/NPS)
  • Real Estate & Plot Tracking (Cost basis, appreciation, linked mortgages)
  • Stocks & IPO Application / Allotment Tracker
  • Debt Liabilities & Reducing-Balance Amortization
  • "What If I Prepay?" Scenario Simulator
  • Unified Net Worth Aggregation
  • 6-Pillar Holistic CFO Recommendations
                   │
                   ▼
        [Internal API Feeds]
                   │
                   ▼
[Nidhish: Personal CA & Tax Engine]
  • Real Estate Capital Gains (Sec 54/54EC Exemptions)
  • Equities, Mutual Funds & IPO STCG/LTCG
  • FD Interest Taxability (Sec 80TTA/TTB & 194A TDS)
  • Home Loan Tax Relief (Sec 24b Interest & Sec 80C Principal)
  • Conversational AI Copilot Grounding (11 Questions)
```

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Complete Asset Tracking**:
  * *Banking & Liquid*: Savings accounts, physical cash, FDs, RDs.
  * *Capital Markets*: Direct equities, active/index mutual funds, ETFs, IPO applications & allotments.
  * *Fixed Income*: Government securities (G-Secs), T-Bills, corporate bonds.
  * *Precious Metals*: Physical gold, digital gold, Sovereign Gold Bonds (SGBs).
  * *Real Estate & Land*: Residential property, commercial units, development plots, agricultural land, REITs.
  * *Retirement*: EPF, PPF, NPS (Tier-I & Tier-II).
* **Real Estate & Plot Tracking Engine**: Recording purchase date/price, registration and stamp duty costs, capital improvement additions, current estimated market valuations, appreciation rates, linked loans, and rental cash flows.
* **Stocks & IPO Lifecycle Tracker**: Lot-level buy/sell trade logs, real-time market valuations, realized vs. unrealized P&L, dividend credits, corporate action adjustments, and IPO bid-to-allotment tracking.
* **Unified Multi-Asset Portfolio & Asset Allocation**: Consolidated valuation, portfolio XIRR, absolute gains, and dynamic allocation radar across the 9 asset classes.
* **Debt Liabilities & Loan Amortization Engine**: Tracking Home Loans, Personal Loans, Car Loans, Education Loans, Gold Loans, and Credit Card revolving balances; generating reducing-balance amortization schedules.
* **"What If I Prepay?" Scenario Simulator**: Objective mathematical comparison between continuing the loan schedule, making prepayments, or investing in equity index funds.
* **Unified Net Worth Engine**: Absolute mathematical solvency: $\sum \text{Total Assets} - \sum \text{Total Liabilities}$ over time.
* **Holistic Personal CFO Recommendations Engine**: Continuous cross-domain synthesis across the 6 pillars: Save, Invest, Protect, Reduce Debt, Optimize Tax, and Reach Goals.
* **Intelligent Merchant Recognition & Logo Engine**: Canonical merchant name resolution and brand logo resolution.
* **Double-Entry Transaction Ledger**: Immutable ledger states (`PENDING`, `CLEARED`, `RECONCILED`) and balance invariants.

### I DO NOT OWN (Owned by Nidhish)
* **Official Tax Rules Update Engine**: Official government source monitoring (CBDT, FinMin, ITD), gazette retrieval, AI parsing with deterministic validation, and rule activation.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) and audit logs.
* **Tax Calculation & Slabs**: Multi-slab income tax computations, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **Real Estate Capital Gains Taxation**: Long-term capital gains on property sales, indexation calculations, and Section 54/54EC exemption compliance.
* **Capital Gains Tax Engine**: STCG/LTCG tax classification, holding period rules, and Section 112A calculations on equities, mutual funds, and IPO listing gains.
* **TDS Tracking & Form 26AS/AIS Reconciliation**: Deductions at source tracking across employers, banks, and property transactions (Section 194-IA TDS on property purchases).
* **Loan Tax Relief Calculations**: Statutory tax deductions under Section 24(b) (Home loan interest up to ₹2L), Section 80C (Home loan principal up to ₹1.5L), and Section 80E (Education loan interest).
* **Bank Integrations & Raw Aggregator Sync**: Account Aggregator APIs, bank statement parsers, and raw transaction ingestion workers.
* **AI Financial Assistant Conversational Interface**: LLM prompt engineering, RAG indexing, and conversational chat UI answering the 11 Questions.

### I DEPEND ON (What Vignesh Needs from Nidhish)
* **Standardized Ingested Transactions**: Nidhish's sync engine extracts external transactions from bank statements or Account Aggregators and invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Vignesh queries Nidhish to deduct accrued tax liabilities from Net Worth and cash flow forecasts.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Vignesh retrieves active tax rule versions and citations for dashboard attribution badges.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Vignesh calls Nidhish's simulator to display estimated tax impact before a user confirms a property or stock sale.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Vignesh emits budget breach, maturity, and goal milestone events to Nidhish's notification service.

### I PROVIDE (What Vignesh Provides to Nidhish)
* **Real Estate Transaction Telemetry (`GET /api/v1/internal/cfo/real-estate-trades`)**: Realized property/plot sales, acquisition date, indexed cost basis, improvement expenses, and sale proceeds for Section 54/54EC capital gains computation.
* **Stock, Mutual Fund & IPO Trades (`GET /api/v1/internal/cfo/investment-trades`)**: Lot-level trade logs with holding durations and listing day prices for STCG/LTCG computation.
* **FD & RD Interest Telemetry (`GET /api/v1/internal/cfo/deposits-interest`)**: Accrued and paid deposit interest for Section 80TTA/80TTB calculation and Section 194A TDS reconciliation.
* **Loan Repayment & Interest Telemetry (`GET /api/v1/internal/cfo/loans-tax-data`)**: Home loan interest paid (Section 24b), principal repaid (Section 80C), and education loan interest (Section 80E).
* **Full Balance Sheet & CFO Recommendations (`GET /api/v1/internal/cfo/cfo-intelligence`)**: Complete balance sheet state, debt prepayment scenarios, and 6-pillar recommendations to ground Nidhish's AI Copilot answering the 11 Questions.

---

## 3. Detailed Functional Areas: Assets, Wealth & CFO Core

### Area 1: Real Estate, Land & Plot Tracking Engine
* **Objective**: Model properties as active investments with cost basis, appreciation, rental yields, and linked debt.
* **Responsibilities**:
  * Tracking purchase price, stamp duty, registration fees, and documented improvement expenses.
  * Calculating unrealized appreciation vs. acquisition cost basis.
  * Linking mortgages and property loans.
  * Tracking rental cash flow and property tax outflows.
  * Distinguishing paper gains from realized sales.
* **Future API Provided**: `GET /api/v1/cfo/real-estate`, `POST /api/v1/cfo/real-estate`.

### Area 2: Stocks, Mutual Funds & IPO Tracker
* **Objective**: Comprehensive lot-level tracking across capital market instruments.
* **Responsibilities**:
  * Tracking open and closed stock positions, buy prices, real-time valuations, and realized/unrealized P&L.
  * IPO bids, lot quantities, allotment status (Allotted/Refunded), and listing day performance.
  * Dividend credit tracking and corporate action adjustments.
* **Future API Provided**: `GET /api/v1/cfo/investments/equities`, `GET /api/v1/cfo/investments/ipos`.

### Area 3: Bank Deposits & Fixed Income (FD/RD/Bonds)
* **Objective**: Track fixed-income assets with exact quarterly compounding and maturity alert schedules.
* **Responsibilities**:
  * Modeling FDs, RDs, G-Secs, T-Bills, and Corporate Bonds.
  * Tracking quarterly compounding yields, accrued interest, and maturity proceeds.
* **Future API Provided**: `GET /api/v1/cfo/deposits`.

### Area 4: Debt Liabilities & Amortization Engine
* **Objective**: Track all loans with precise reducing-balance calculations and visual debt breakdown.
* **Responsibilities**:
  * Modeling Home, Personal, Auto, Education, and Gold loans.
  * Month-by-month amortization schedules splitting Principal from Interest.
  * "What If I Prepay?" scenario simulator comparing prepayment vs. index investing.
* **Future API Provided**: `GET /api/v1/cfo/loans`, `POST /api/v1/cfo/loans/simulate-prepayment`.

### Area 5: Unified Net Worth Engine
* **Objective**: Maintain real-time balance sheet solvency: $\text{Assets} - \text{Liabilities}$.
* **Responsibilities**:
  * Aggregating all 9 asset classes and deducting all 7 liability categories.
  * Tracking historical net worth progression and milestone velocity.
* **Future API Provided**: `GET /api/v1/cfo/net-worth`.

### Area 6: Holistic Personal CFO Recommendations Engine
* **Objective**: Continuously synthesize all domains into prioritized, actionable guidance across the 6 pillars: Save, Invest, Protect, Reduce Debt, Optimize Tax, and Reach Goals.
* **Future API Provided**: `GET /api/v1/internal/cfo/cfo-intelligence`.

---

## 4. Security & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Document Vault Encryption**: Encrypted storage (AES-256) for property deeds, loan sanction letters, and share certificates.
* **Fixed-Point Monetary Precision**: All monetary values are represented as non-negative integers in the lowest currency unit (paise/cents). No IEEE-754 floating point numbers.
* **Advisory Disclaimer**: All valuations, simulations, and recommendations are educational financial guidance and mathematical estimates.

---

## 5. Suggested Implementation Order

1. **Step 1: Complete Balance Sheet Database Schemas**: Accounts, Deposits, Equities, IPOs, Real Estate, Loans, and Net Worth snapshots.
2. **Step 2: Capital Markets & IPO Engine**: Lot tracking, market feeds, and IPO lifecycle manager.
3. **Step 3: Real Estate & Plot Engine**: Cost basis, appreciation, and rental cash flow tracking.
4. **Step 4: Deposits & Debt Amortization**: Quarterly compounding math, reducing-balance loan engine, and prepayment simulator.
5. **Step 5: Unified Net Worth Aggregator**: Real-time solvency calculation across all assets and liabilities.
6. **Step 6: Holistic Personal CFO Recommendations**: 6-pillar action generator and internal API handshakes with Nidhish.

---

## 6. Future Development Checklist

- [ ] Design database migrations for `real_estate_properties`, `ipos`, `investments_equities`, `deposits_fd`, `deposits_rd`, and `loans`.
- [ ] Implement Real Estate & Plot tracking engine with stamp duty and capital improvement indexing.
- [ ] Build IPO application and allotment lifecycle tracker.
- [ ] Implement lot-level equity P&L tracking (realized vs. unrealized) and dividend logging.
- [ ] Implement reducing-balance loan amortization and "What If I Prepay?" scenario simulator.
- [ ] Build Unified Net Worth aggregation engine ($\text{Total Assets} - \text{Total Liabilities}$).
- [ ] Implement 6-pillar Personal CFO Recommendations Engine (Save $\rightarrow$ Invest $\rightarrow$ Protect $\rightarrow$ Reduce Debt $\rightarrow$ Optimize Tax $\rightarrow$ Reach Goals).
- [ ] Implement `GET /api/v1/internal/cfo/real-estate-trades` for Nidhish's Section 54/54EC capital gains engine.
- [ ] Implement `GET /api/v1/internal/cfo/cfo-intelligence` to ground Nidhish's conversational AI Copilot answering the 11 Questions.
