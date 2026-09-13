# FinPilot — Your Complete Personal Financial Operating System

> **The all-in-one financial intelligence platform functioning as your Personal CFO + CA Assistant.**

---

## 1. Product Vision & Positioning

Managing modern personal finances is fragmented, reactive, and stressful. An individual today juggles separate mobile apps for daily expenses, multiple brokerage platforms for investments, opaque banking portals for fixed deposits and home loans, and chaotic spreadsheets or once-a-year tax filing software.

**FinPilot is not an expense tracker, a simple budgeting utility, or a single-broker portfolio viewer.**

**FinPilot is a Complete Personal Financial Operating System.** Its mandate is to maintain an integrated, real-time view of the user's entire financial life—capturing, connecting, and optimizing every financial asset, liability, income stream, investment instrument, and statutory tax obligation.

FinPilot functions continuously as:
1. **Personal CFO**: Delivering total balance sheet visibility, cash flow forecasting, merchant normalization, debt amortization tracking, multi-asset portfolio analytics, and holistic capital allocation recommendations.
2. **Personal CA Assistant**: Providing year-round statutory tax tracking across all 5 income heads, TDS reconciliation, capital gains computations (STCG/LTCG), loan tax relief, Old vs. New Regime comparisons, and an authoritative regulatory update pipeline based on official government gazettes.

---

## 2. Core Philosophy: SEE → UNDERSTAND → ACT

FinPilot rejects passive retrospective reporting in favor of an actionable, continuous feedback loop:

```
+---------------------------------------------------------------------------------------------------+
|  1. SEE          Total real-time aggregation across the entire financial spectrum: bank accounts,  |
|                  deposits, direct stocks, mutual funds, gold, real estate, and loan liabilities.  |
+---------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+---------------------------------------------------------------------------------------------------+
|  2. UNDERSTAND   Visually distinguishing true wealth creation from interest leakages and paper    |
|                  gains from cash: Principal reducing debt vs. Interest paid to lender; pre-tax   |
|                  vs. post-tax yields; realized capital gains vs. unrealized market valuations.    |
+---------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+---------------------------------------------------------------------------------------------------+
|  3. ACT          Delivering mathematically rigorous, prioritized Personal CFO recommendations:   |
|                  Prepayment vs. Index Investing, FD maturity redirection, and legal tax savings.  |
+---------------------------------------------------------------------------------------------------+
```

---

## 3. The Grand Unified Financial Architecture

```
MONEY COMING IN
  → Salary / Freelance / Business Profits / Rental Income / Dividends / Deposit Interest / Capital Gains

MONEY GOING OUT
  → Living Expenses / Utility Bills / Subscriptions / Loan EMIs (P+I) / Credit Card Dues / Taxes

WHAT I OWN (TOTAL ASSETS)
  → Bank & Savings / Cash / Fixed Deposits / Recurring Deposits / Direct Stocks / Mutual Funds /
    Index ETFs / IPO Bids / Government Securities / Corporate Bonds / Sovereign Gold / Physical Gold /
    Residential Property / Commercial Property / Plots & Land / REITs / EPF / PPF / NPS

WHAT I OWE (TOTAL LIABILITIES)
  → Home Loans / Personal Loans / Car Loans / Education Loans / Gold Loans / Credit Card Balances

                                      │
                                      ▼
FINPILOT CONTINUOUSLY COMPUTES:
  💰 Cash Flow  ·  📊 Unified Portfolio  ·  🏦 Net Interest  ·  🧾 Statutory Tax Optimization  ·  
  🏠 True Assets · 💳 True Liabilities   ·  📈 Total Net Worth · 🧠 Personal CFO Recommendations
```

---

## 4. The 11 Essential Questions FinPilot Answers

A user should never have to open multiple banking apps, spreadsheets, and tax portals to understand their standing. FinPilot answers the 11 foundational questions of financial life:

1. **"Where is all my money?"** $\rightarrow$ Unified liquidity across all bank accounts, cash reserves, wallets, and deposits.
2. **"What do I own?"** $\rightarrow$ Granular valuation of all liquid, equity, debt, real estate, precious metal, and retirement assets.
3. **"What do I owe?"** $\rightarrow$ Consolidated debt ledger with outstanding balances, interest rates, and loan tenures.
4. **"How much am I earning?"** $\rightarrow$ Active salary, freelance income, business profits, dividends, rental yields, and interest.
5. **"How much am I spending?"** $\rightarrow$ Living expenses, recurring subscriptions, lifestyle burn, and financial leaks.
6. **"How much interest am I earning?"** $\rightarrow$ Accrued and realized yields from FDs, RDs, savings accounts, and bond coupons.
7. **"How much interest am I paying?"** $\rightarrow$ The true borrowing cost paid to lenders across all active debts.
8. **"How much tax will I owe?"** $\rightarrow$ Real-time statutory tax estimation under Old vs. New Regimes.
9. **"How much is my entire portfolio worth?"** $\rightarrow$ Consolidated multi-asset valuation and unified XIRR.
10. **"What is my net worth?"** $\rightarrow$ Exact mathematical solvency: $\sum \text{Total Assets} - \sum \text{Total Liabilities}$.
11. **"What should I do next?"** $\rightarrow$ Actionable, prioritized Personal CFO recommendations based on your whole financial picture.

---

## 5. Planned Module Breakdown (Sections A through AQ)

> [!IMPORTANT]
> **Implementation Baseline**: All modules below are **Fully Planned & Architecturally Specified** in this repository. In accordance with project instructions, no production application code has been written yet.

### A. Product Vision
An AI-first Personal Financial Operating System unifying wealth tracking, debt management, and statutory tax strategy.

### B. Core Philosophy
Enforcing the **SEE $\rightarrow$ UNDERSTAND $\rightarrow$ ACT** continuum across all financial decisions.

### C. Complete Financial Life Tracking
Unifying every balance sheet item and cash flow stream into an interrelated financial model.

### D. Money Management
Foundational cash flow engine managing account liquidity, expense transactions, and budget allocations.

### E. Income & Expense Tracking
* **Income**: Categorizing Salary, Business, Freelance, Dividends, Rental yields, and Interest.
* **Expenses**: Granular expense logging with multi-currency support, payment method tags, split bills, and receipt metadata.

### F. Intelligent Merchant Recognition & Normalization
* **Pipeline**: `Raw Narration → Canonical Merchant Identification → Brand Logo Resolution → Category → Transaction Type → Cadence → Insights`
* **Canonical Normalization**: Resolves noisy bank descriptions into standardized entities:
  * `NETFLIX.COM`, `Netflix Mumbai`, `UPI/NETFLIX/IND/9182` $\rightarrow$ **Netflix** (*Entertainment · Subscription*)
  * `SPOTIFY-INDIA-PAY`, `Spotify AB` $\rightarrow$ **Spotify** (*Entertainment · Subscription*)
  * `AMZN Mktp IN`, `Amazon Seller Services` $\rightarrow$ **Amazon** (*Shopping · Expense*)
  * `SWIGGY BANGALORE`, `Bundl Tech Swiggy` $\rightarrow$ **Swiggy** (*Food & Dining · Expense*)
  * `GOOGLE *Google One` $\rightarrow$ **Google One** (*Digital Services · Subscription*)
  * `BESCOM ELECTRICITY BILL` $\rightarrow$ **BESCOM** (*Utilities · Recurring Bill*)
  * `ZERODHA BROKING LTD` $\rightarrow$ **Zerodha** (*Investments · Capital Transfer*)
  * `HDFC ASSET MANAGEMENT CO` $\rightarrow$ **HDFC Mutual Fund** (*Investments · Mutual Fund SIP*)
* **Brand Logo Resolution**: High-resolution curated SVGs with deterministic category fallback badges.

### G. Subscription & Recurring Payment Detection
* **Cadence Heuristics**: Analyzes historical interval periodicity ($28\text{--}31$ days) and amount consistency without requiring manual entry.
* **Subscription Metrics**: Calculates recurring amount, billing frequency, next expected charge date, and annualized cost ($\text{Monthly} \times 12$).

### H. Bills & Upcoming Payments
* **Upcoming Payments Card**: Urgency-coded dashboard card (🔴 Tomorrow, 🟢 15 Sep, 🔵 18 Sep) forecasting upcoming recurring bills and subscriptions with total monthly commitment.

### I. Bank & Cash Accounts
* **Account Aggregation**: Checking accounts, savings accounts, physical cash reserves, and digital wallets.

### J. Investments & Wealth
* Consolidated multi-asset portfolio with live valuations, cost basis tracking, and asset allocation analysis.

### K. Stocks & Equities
* Lot-level trade logs, real-time market pricing, invested capital, current market value, realized P&L, unrealized P&L, dividend tracking, and corporate action adjustments (splits, bonuses).

### L. Mutual Funds
* Direct growth and dividend mutual funds, SIP mandate schedules, NAV updates, and expense ratio tracking.

### M. Exchange Traded Funds (ETFs)
* Equity index ETFs, gold ETFs, and debt ETFs tracked with intraday market pricing.

### N. Initial Public Offering (IPO) Tracking
* Full bid lifecycle: company name, application lot, bid amount, allotment status (`APPLIED`, `ALLOTTED`, `REFUNDED`), listing day price, and listing day gain/loss.

### O. Bonds & Government Securities
* Government Securities (G-Secs), Treasury Bills (T-Bills), and Corporate Bonds with coupon payout schedules and yield-to-maturity (YTM).

### P. Gold & Precious Metals
* Sovereign Gold Bonds (SGBs with 2.5% annual coupon and tax-exempt maturity), physical gold, and digital gold spot-price valuations.

### Q. Fixed Deposit (FD) Management
* **Attributes**: Bank, Principal, Start/Maturity dates, Interest rate, Compounding frequency (Quarterly: $A = P(1 + r/400)^{4t}$), Payout type (`CUMULATIVE` vs. `MONTHLY`/`QUARTERLY`), Maturity value, Daily accrued interest, and Maturity countdown.
* **Tax Link**: Section 194A TDS estimation (10% on interest exceeding ₹40,000 / ₹50,000 for seniors) and Section 80TTA/80TTB taxable interest feeding the Tax Engine.

### R. Recurring Deposit (RD) Management
* **Attributes**: Bank, Monthly installment, Interest rate, Tenure, Installments paid vs. remaining, Accrued interest, and Expected maturity proceeds.

### S. Retirement Assets (NPS / EPF / PPF)
* **EPF**: Monthly employee/employer contributions, interest accrual, and VPF tracking.
* **PPF**: Annual contributions, tax-free compounding interest, and 15-year maturity lock-ins.
* **NPS**: Tier-I and Tier-II holdings, fund manager asset allocations, and Section 80CCD(1B) tax deduction tracking.

### T. Real Estate, Land & Plot Tracking
* **Attributes**: Property Name, Location, Purchase Date, Base Purchase Price, Stamp Duty & Registration, Capital Improvements, Current Estimated Market Value, Annualized Appreciation (CAGR), Associated Mortgage Linkage, Rental Cash Flow, and Document Vault.
* **Strict Invariant**: Distinctly separates **paper/unrealized valuation changes** from **actual realized sales** triggering Section 54/54EC capital gains tax workflows.

### U. Real Estate Investment Trusts (REITs)
* Tracking publicly listed commercial REIT units and quarterly distribution yields (Dividends, Interest, Capital Repayment).

### V. Other Assets
* Alternative investments, private equity holdings, angel investments, and physical collectibles.

### W. Comprehensive Loans & Liabilities
* **Supported Loans**: Home Loans (Mortgages), Personal Loans, Vehicle / Auto Loans, Education Loans, Gold Loans, Business Loans, and Credit Card revolving debt.
* **Tracking Parameters**: Original principal, Current outstanding balance, Interest rate (fixed vs. floating repo-linked), Monthly EMI, Tenure, and Remaining tenure.

### X. Loan Amortization Schedule Engine
* Precise month-by-month reducing-balance schedule: Month, EMI, Principal Component, Interest Component, Outstanding Balance, and Cumulative Interest Paid.

### Y. Visual Debt Breakdown: Principal vs. Interest
* Visually highlights the asymmetry between **Principal (money building your equity)** vs. **Interest (money lost to the lender)**.

### Z. "What If I Prepay?" Scenario Simulator
* Algorithmic comparison evaluating:
  * **Option A**: Continue current schedule.
  * **Option B**: Make lump-sum or incremental prepayments (calculates guaranteed interest saved and shortened tenure).
  * **Option C**: Invest surplus capital in diversified equity index funds (models projected returns vs. volatility/market risk).

### AA. Refinancing Analysis & EMI Optimization
* Scans active loan interest rates against prevailing repo rates, alerting users when refinancing can save net interest after processing fees.

### AB. Credit Card Debt Tracking
* Tracks statement balances, due dates, minimum payments, and high APR interest warnings.

### AC. Complete Net Worth Engine
* Solvency equation:
  $$\textbf{Net Worth} = \sum \textbf{Total Assets} - \sum \textbf{Total Liabilities}$$
* Historical net worth trajectory and debt-to-asset ratios.

### AD. Asset Allocation Radar
* Consolidated allocation breakdown across 9 asset classes: Equities, Real Estate, FDs/RDs, Gold, Retirement, Cash, Bonds, Commodities, Alternatives.

### AE. Financial Goals & Milestones
* Goal planning (Emergency Fund, House Down Payment, Retirement) with dynamic SIP calculators and milestone projection curves.

### AF. Financial Reports
* Monthly Cash Flow Statements, P&L summaries, spending category heatmaps, and exportable PDF/CSV statements.

### AG. Financial Health Metrics
* Emergency fund runway (months of living expenses), debt-to-income ratio, and net worth growth velocity (₹/month).

### AH. Personal CFO Recommendations Engine
* Continuously synthesizes the entire balance sheet across 6 actionable pillars:
  1. 💰 **SAVE**: Trimming discretionary creep and optimizing subscriptions.
  2. 📈 **INVEST**: Deploying idle cash exceeding the 6-month emergency reserve.
  3. 🛡️ **PROTECT**: Ensuring an inviolable 6-month liquid emergency fund and insurance coverage.
  4. 💳 **REDUCE DEBT**: Deploying surplus cash/FD proceeds to wipe out high-interest personal loans (e.g. 12.5%).
  5. 🧾 **OPTIMIZE TAX**: Maximizing statutory deductions across Section 80C, 80D, 80CCD(1B), 24(b), and Section 54/54EC.
  6. 🎯 **REACH GOALS**: Adjusting monthly savings to hit target milestone dates faster.

### AI. AI Financial Assistant
* Grounded conversational copilot answering the 11 Core Questions using verified balance sheet data without fabricating returns.

---

## 6. TAX MANAGEMENT — Comprehensive Statutory Architecture

FinPilot treats statutory tax intelligence as a **First-Class Architectural Domain** owned by Nidhish. Tax planning is integrated continuously into daily financial life rather than treated as an annual scramble.

```text
+---------------------------------------------------------------------------------------------------+
|                                  STATUTORY TAX ARCHITECTURE OVERVIEW                              |
+---------------------------------------------------------------------------------------------------+
|  1. INCOME HEADS TAXED          Salary, House Property, Capital Gains, Business/Profession, Other |
|  2. TAX DEDUCTIONS MONITORED    80C, 80D, 80CCD(1B), 80G, HRA, Section 24(b), 80E, 80TTA, 80TTB   |
|  3. COMPLIANCE & RECONCILIATION Form 16, Form 16A, Form 26AS, AIS, Section 194A TDS, 194-IA TDS   |
|  4. REGIME OPTIMIZATION         Side-by-side Old vs. New Tax Regime break-even simulator          |
|  5. PROJECTIONS & SCHEDULES     Quarterly Advance Tax Schedules (June 15, Sept 15, Dec 15, Mar 15) |
+---------------------------------------------------------------------------------------------------+
```

### Comprehensive Statutory Tax Capabilities Included
1. **Tax Dashboard**: Executive CA cockpit displaying gross income, eligible deductions, tax credits, active rule version, and estimated tax due.
2. **Taxable Income Computation**: Real-time aggregation across all 5 statutory heads of income.
3. **Income Heads Segregation**:
   * *Income from Salary*: Standard deduction (₹50k/₹75k), professional tax, and HRA exemptions.
   * *Income from House Property*: Rental income, municipal taxes deduction, statutory 30% standard deduction under Section 24(a), and home loan interest under Section 24(b).
   * *Profits & Gains from Business/Profession*: Freelance/consulting income, presumptive taxation (Section 44ADA).
   * *Capital Gains*: STCG and LTCG across equities, mutual funds, real estate, and gold.
   * *Income from Other Sources*: Bank savings interest, FD/RD interest, dividends, and bond coupons.
4. **TDS Tracking & Reconciliation**: Form 16 (salary), Form 16A (non-salary/deposits), Form 26AS, and Annual Information Statement (AIS) reconciliation.
5. **Capital Gains Engine**:
   * *Equities & Mutual Funds*: Section 111A STCG (@ 20%) and Section 112A LTCG (@ 12.5% above ₹1.25 Lakh exemption limit).
   * *Grandfathering Clause*: Fair market value adjustments for holdings acquired prior to January 31, 2018.
   * *Real Estate Capital Gains*: Short-term vs. long-term property gains with indexation rules.
   * *Exemption Relief*: Section 54 (reinvestment in residential house) and Section 54EC (reinvestment in capital gain bonds up to ₹50 Lakh).
6. **Deposit Interest Taxation**:
   * Tracking FD and RD interest income across all banking institutions.
   * Section 80TTA deduction (up to ₹10,000 on savings interest for non-senior citizens).
   * Section 80TTB deduction (up to ₹50,000 on all deposit interest for senior citizens).
   * Section 194A TDS estimation (10% TDS on annual deposit interest exceeding ₹40,000 / ₹50,000).
7. **Loan Tax Relief**:
   * Section 24(b) home loan interest deduction (up to ₹2,00,000 for self-occupied property under Old Regime).
   * Section 80C home loan principal repayment deduction (within the ₹1,50,000 limit).
   * Section 80E education loan interest deduction (available for up to 8 consecutive assessment years with no upper cap).
8. **Chapter VI-A Deductions**: Section 80C (PPF, ELSS, EPF, life insurance, tuition), Section 80D (health insurance), Section 80CCD(1B) (NPS additional ₹50,000), Section 80G (donations).
9. **Tax Already Paid vs. Remaining Liability**: Reconciles TDS credits and quarterly advance tax installments paid to compute exact net tax due or refundable.
10. **Old vs. New Tax Regime Comparison**: Side-by-side analytical break-even simulator modeling the user's specific deduction profile to identify the optimal tax regime.
11. **Advance Tax Projections**: Quarterly schedules (15% by June 15, 45% by Sept 15, 75% by Dec 15, 100% by Mar 15) to eliminate Sections 234B and 234C interest penalties.
12. **Tax Assistant Boundaries & CA Disclaimer**:
    > **Statutory Guidance Disclaimer**: FinPilot provides **tax calculations, estimates, educational explanations, and reports for discussion with a Chartered Accountant (CA)**. FinPilot is **not** a licensed Chartered Accountant or legal professional. Users must verify filings with a qualified Chartered Accountant.

---

## 7. Official Tax Rule Update Engine Architecture

FinPilot guarantees that its tax calculations are based strictly on official statutory law rather than unverified commentary or blogs.

### A. Authoritative Pipeline Architecture
```
Official Government Sources (CBDT / FinMin / Income Tax Dept / Gazette)
                   ↓
Official Source Monitoring (RSS / APIs / Gazette Feeds)
                   ↓
Document / Notification Retrieval (Enacted Acts / Circulars)
                   ↓
Rule Extraction (AI-Assisted Parsing)
                   ↓
Deterministic Validation Engine (Invariants, Dates, Schema, Bounds)
                   ↓
Verification & Approval Gate
                   ↓
Tax Rules Database (Versioned by FY / AY)
                   ↓
Tax Calculation Engine
                   ↓
FinPilot User Experience & Proactive Alerts
```

### B. Core Principles & Safeguards
* **"Never Blindly Trust AI" Architectural Mandate**: AI is utilized strictly as a natural language parser and summarizer. **AI output never directly enters production**. Every proposed rule must pass through a deterministic validation engine verifying source domain, effective dates, FY/AY alignment, numerical bounds ($0 \le \text{rate} \le 100$), and conflict checks.
* **Authoritative Government Sources Only**: Prioritizes **Income Tax Department (`incometax.gov.in`)**, **Central Board of Direct Taxes (CBDT)**, **Ministry of Finance (`finmin.nic.in`)**, **Union Budget Documents (`indiabudget.gov.in`)**, and **The Gazette of India (`egazette.gov.in`)**. Strictly prohibits blogs, social media, or unverified financial portals.
* **Versioned Tax Rules by Financial Year**: Tax rules **never overwrite** previous rules in-place. FinPilot maintains an immutable versioned repository (`FY 2024-25`, `FY 2025-26`, `FY 2026-27`, `FY 2027-28`) ensuring historical calculations remain permanently reproducible.
* **Tax Rule Change History & Audit Logs**: Tamper-proof audit logs recording what changed, publication date, effective date, target FY, previous value, new value, official gazette citation, approval run ID, and affected modules.
* **Source Attribution & User Transparency**: Calculation cards display the governing official circular or gazette notification number.
* **Fail-Safe Behavior on Source Downtime**: If government portals experience downtime, FinPilot **fails safely** without invalidating or replacing known valid rules with empty or corrupt data. Cached verified rules remain active.
* **Tax Notifications**: Personalized notifications alerting users when an official rule amendment (e.g. Section 112A LTCG limit revision) impacts their portfolio.

*For complete technical schemas and validation checks, see [`docs/tax-rules-architecture.md`](./docs/tax-rules-architecture.md).*

---

## 8. Security, Privacy & Credential Prohibitions

> [!CAUTION]
> **FinPilot must NEVER request, process, or store:**
> * **UPI PINs**
> * **ATM PINs**
> * **Credit / Debit Card CVVs**
> * **One-Time Passwords (OTPs)**
> * **Net Banking Passwords**
> * **Payment App Passwords (GPay, PhonePe, Paytm, etc.)**

### Core Security Controls
1. **Consent-Based Read-Only Access**: Financial synchronization strictly utilizes authorized, consent-based read-only Account Aggregator (AA) and Open Banking APIs.
2. **Data Minimization & Ephemeral Parsing**: Bank statements (PDF/CSV) are parsed in memory and permanently deleted immediately.
3. **Zero PII Leak to LLMs**: Personal identifying information (PAN number, full name, bank account numbers) is scrubbed before prompt assembly.
4. **Encryption Standards**: TLS 1.3 encryption in-transit; AES-256 field-level encryption at-rest for all sensitive financial identifiers.
5. **Tamper-Proof Audit Logging**: Immutable append-only audit trails for all security-sensitive events.

---

## 9. Team Structure & Responsibilities

FinPilot is engineered by a two-person team with cleanly separated, decoupled architectural responsibilities:

```text
finpilot/
│
├── README.md                          # Master Vision, Grand Architecture & Complete Life Tracker
│
├── docs/                              # Joint Architecture & Deep Specifications
│   ├── shared-contracts.md            # API Schemas, Data Formats & Inter-Domain Handshakes
│   ├── tax-rules-architecture.md      # Official Tax Rules Update Engine Technical Specification
│   ├── merchant-recognition-ux-spec.md# Intelligent Merchant Recognition & Dark Fintech UI/UX
│   ├── deposits-loans-cfo-intelligence-spec.md # Deposits, Loans, Amortization & Debt Optimization
│   └── complete-financial-life-tracker-spec.md  # Complete Financial Life Tracker Specification
│
├── vignesh/                           # VIGNESH: Personal CFO Domain (Finance, Wealth, Debt & Assets)
│   └── README.md                      # Responsibilities, Real Estate, IPOs, Ledger, Net Worth & Checklist
│
└── nidhish/                           # NIDHISH: Personal CA Domain (Tax, Sync, AI & Regulatory Engine)
    └── README.md                      # Responsibilities, Property Taxes, Section 54, AI Assistant & Checklist
```

### Unambiguous Work Division

#### VIGNESH Owns (Personal CFO Engine)
* Income & Expense Management, Ledger State Machine (`PENDING`, `CLEARED`, `RECONCILED`), Categories & Budget Envelopes
* Intelligent Merchant Recognition, Brand Logo Engine, Subscription Detection & Upcoming Payments Card
* Bank Accounts, Cash Management, Fixed Deposits (FD) & Recurring Deposits (RD) Compounding Engines
* Stocks, Mutual Funds, ETFs, IPO Application/Allotment Tracking, Bonds, Gold, and Multi-Asset Allocation
* Real Estate, Land & Plot Tracking (Cost basis, stamp duty indexing, market valuation, rental cash flows)
* Loans & Liabilities Management (Home, Personal, Auto, Education, Gold, Credit Cards)
* Reducing-Balance Loan Amortization Engine & "What If I Prepay?" Scenario Simulator
* Unified Net Worth Engine ($\sum \text{Total Assets} - \sum \text{Total Liabilities}$)
* Financial Goals & Milestone Planning
* Financial Reports (Cash Flow Statements, P&L, Statement Exports)
* 6-Pillar Personal CFO Recommendations Engine (Save $\rightarrow$ Invest $\rightarrow$ Protect $\rightarrow$ Reduce Debt $\rightarrow$ Optimize Tax $\rightarrow$ Reach Goals)

#### NIDHISH Owns (Personal CA & Intelligence Engine)
* Bank Synchronization, Statement Ingestion Workers, and Account Aggregator Pipelines
* **Official Tax Rules Update Engine** (CBDT / FinMin / ITD source monitoring, AI validation gate, FY versioning)
* Core Statutory Tax Engine (All 5 income heads, tax slabs, surcharge, cess, rebate 87A, Old vs. New comparison)
* TDS Tracking & Form 26AS / AIS Reconciliation
* Equities, Mutual Funds & IPO Capital Gains Engine (Section 111A STCG @ 20%, Section 112A LTCG @ 12.5%)
* Real Estate Capital Gains Taxation (Section 54/54EC exemptions & Section 194-IA TDS)
* Rental Income & House Property Tax Engine (30% statutory deduction under Section 24a, municipal tax relief)
* Bank Deposits Tax Engine (Section 80TTA/80TTB interest deductions & Section 194A 10% TDS reconciliation)
* Loan Tax Relief Engine (Section 24b home loan interest, Section 80C principal, Section 80E education loan)
* Accrued Tax Provision calculations (`GET /ca/tax-summary`)
* Conversational AI Financial Copilot answering the 11 Core Questions
* Tax Change Notifications & Compliance Alerts

---

## 10. Inter-Domain Dependency & Handshake Model

All cross-domain data exchange traverses versioned internal REST APIs documented in [`docs/shared-contracts.md`](./docs/shared-contracts.md):

```
[Bank Statements / AA Sync] (Nidhish) ──► POST /transactions/ingest ──► [Transaction Ledger] (Vignesh)
                                                                                  │
                                                                                  ▼
                                                                   [Merchant Recognition & Normalizer]
                                                                                  │
                                     ┌────────────────────────────────────────────┴───────────────────────────┐
                                     ▼                                                                        ▼
                        [Asset & Investment Registry]                                           [Liabilities & Loans Registry]
                        • Bank, Cash, FDs, RDs                                                  • Home, Personal, Auto, Ed Loans
                        • Stocks, MFs, ETFs, IPOs                                               • Amortization Schedules
                        • Real Estate, Plots, Gold                                              • Prepayment Simulator
                                     │                                                                        │
                                     └────────────────────────────┬───────────────────────────────────────────┘
                                                                  ▼
                                                      [Unified Net Worth Engine]
                                                                  │
                    ┌─────────────────────────────────────────────┼──────────────────────────────────────────┐
                    ▼                                             ▼                                          ▼
     GET /cfo/income-summary                       GET /cfo/investment-trades                 GET /cfo/real-estate-trades
                    │                                             │                                          │
                    ▼                                             ▼                                          ▼
      [Taxable Income 5 Heads]                      [STCG / LTCG 111A/112A Engine]              [Section 54/54EC Engine]
                    │                                             │                                          │
                    └─────────────────────────────────────────────┼──────────────────────────────────────────┘
                                                                  ▼
                                                   [Nidhish: Statutory Tax Engine]
                                              • CBDT Feeds ──► AI Parser ──► Validation Gate
                                              • Old vs. New Regime Simulator
                                                                  │
                                                                  ▼
                                                       GET /ca/tax-summary
                                             (Accrued Tax Provision adjusts Net Worth)
                                                                  │
                                                                  ▼
                                                    GET /cfo/cfo-intelligence
                                            (Complete Balance Sheet Telemetry to AI)
                                                                  │
                                                                  ▼
                                             [Nidhish: Conversational AI Copilot]
                                          • Authoritatively answers the 11 Questions
                                          • Delivers 6-Pillar CFO Recommendations
```

---

## 11. Development Roadmap & Phasing Status

| Phase | Milestone | Scope & Deliverables | Status |
| :--- | :--- | :--- | :---: |
| **Phase 0** | **Architecture & Documentation Baseline** | Complete product vision, 11 questions, deep technical specifications, schemas, team boundaries, and API contracts. | 🟢 **COMPLETED & BASELINED** |
| **Phase 1** | **Foundations & Core Ledger** | Database migrations (Accounts, Categories, Transactions), Ledger balance invariants, Double-entry state machine, Bank statement CSV/PDF parser. | 📋 **PLANNED** |
| **Phase 2** | **Merchant Intelligence & Cash Flow** | Normalization pattern matching engine, brand logo asset resolver, subscription cadence heuristics, Upcoming Payments card, envelope budgeting. | 📋 **PLANNED** |
| **Phase 3** | **Deposits, Debt & Amortization** | FD/RD quarterly compounding engine, loan reducing-balance amortization schedules, Principal vs. Interest cards, "What If I Prepay?" simulator. | 📋 **PLANNED** |
| **Phase 4** | **Tax Engine & Regulatory Update Pipeline** | Deterministic income tax core across 5 heads, Old vs. New Regime comparator, CBDT gazette feed readers, validation gate, FY versioning hierarchy. | 📋 **PLANNED** |
| **Phase 5** | **Wealth, Real Estate & Net Worth** | Stocks lot tracking, IPO manager, Real Estate/Plot cost basis & appreciation engine, Section 54/54EC tax relief, Unified Net Worth engine. | 📋 **PLANNED** |
| **Phase 6** | **AI Copilot & CFO Recommendations** | PII scrubber, RAG context builder over balance sheet telemetry, 6-pillar action generator, 11-question conversational interface. | 📋 **PLANNED** |
| **Phase 7** | **Security Audits & Launch** | Security pen-testing, credential vault validation, rate-limiting, statutory tax parity verification against official government test vectors. | 📋 **PLANNED** |

---

## 12. Documentation Index

The complete architectural specifications of FinPilot are organized across the following dedicated documents:

| Document | Path | Scope & Detailed Focus |
| :--- | :--- | :--- |
| **Master Blueprint** | [`README.md`](./README.md) | High-level product vision, 11 questions, 21-module summary, architecture, and team responsibilities. |
| **Tax Rules Architecture** | [`docs/tax-rules-architecture.md`](./docs/tax-rules-architecture.md) | Official Government Sources (CBDT/FinMin/ITD), AI validation gate, FY versioned schemas, audit trail, and fail-safe rules. |
| **Merchant Recognition Spec** | [`docs/merchant-recognition-ux-spec.md`](./docs/merchant-recognition-ux-spec.md) | Normalization pipeline, brand logo resolver, subscription detection heuristics, dark fintech design tokens, and UI cards. |
| **Deposits & Debt Spec** | [`docs/deposits-loans-cfo-intelligence-spec.md`](./docs/deposits-loans-cfo-intelligence-spec.md) | FD/RD quarterly compounding, reducing-balance loan amortization, "What If I Prepay?" simulator, and 6-pillar recommendations. |
| **Complete Life Tracker Spec**| [`docs/complete-financial-life-tracker-spec.md`](./docs/complete-financial-life-tracker-spec.md) | Asset taxonomy (Real Estate, Plots, Stocks, IPOs, Bonds, Gold, EPF/PPF/NPS), liabilities spectrum, and 11-question engine. |
| **Shared API Contracts** | [`docs/shared-contracts.md`](./docs/shared-contracts.md) | Inter-domain internal REST endpoints, JSON request/response schemas, data types, and asynchronous event triggers. |
| **Vignesh's Workspace** | [`vignesh/README.md`](./vignesh/README.md) | Personal CFO domain ownership, boundary definitions (`I OWN`, `I DO NOT OWN`, `I DEPEND ON`, `I PROVIDE`), and development checklist. |
| **Nidhish's Workspace** | [`nidhish/README.md`](./nidhish/README.md) | Personal CA domain ownership, boundary definitions (`I OWN`, `I DO NOT OWN`, `I DEPEND ON`, `I PROVIDE`), and development checklist. |
