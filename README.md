# FinPilot — Your Personal Finance, Investment & Tax Assistant

> **The all-in-one financial operating system designed to function as your Personal CFO + CA Assistant.**

---

## 1. Project Overview & Vision

Managing modern personal finances is fragmented and stressful. Individuals juggle separate apps for daily expenses, multiple brokerage accounts for investments, opaque loan statements from banks, and clunky spreadsheets or once-a-year tax preparation portals.

**FinPilot** unifies personal finance, investments, bank deposits, loan liabilities, and proactive statutory tax strategy into one cohesive, intelligent operating system.

### The Core Philosophy: SEE → UNDERSTAND → ACT
FinPilot is not merely a passive dashboard reporting historical numbers. It empowers users through an actionable feedback loop:
1. **SEE**: Total real-time aggregation across bank accounts, credit cards, investments, fixed/recurring deposits, and outstanding debts.
2. **UNDERSTAND**: Visually distinguishing true wealth creation from interest leakages (e.g. Principal reducing debt vs. Interest paid to lender; pre-tax vs. post-tax FD yields).
3. **ACT**: Delivering high-impact Personal CFO recommendations (e.g., whether to prepay an 8.4% home loan or invest in an index fund; reallocating maturing FDs).

---

## 2. Team Structure & Work Division

FinPilot is engineered by a two-person team with cleanly decoupled architectural domains:

```text
finpilot/
│
├── README.md                          # Master Project Vision, Modules, Security & UI/UX Guidelines
│
├── docs/                              # Joint Architecture & Specifications
│   ├── shared-contracts.md            # API Specifications, Data Formats & Inter-Domain Handshakes
│   ├── tax-rules-architecture.md      # Official Tax Rules Update Engine Architecture
│   ├── merchant-recognition-ux-spec.md# Intelligent Merchant Recognition & Dark Fintech UI Blueprint
│   └── deposits-loans-cfo-intelligence-spec.md # Deposits, Loans, Debt Optimization & Recommendations
│
├── vignesh/                           # VIGNESH: Personal CFO Domain (Finance, Wealth & Debt)
│   └── README.md                      # Responsibilities, FD/RD, Loans, Amortization & Checklist
│
└── nidhish/                           # NIDHISH: Personal CA Domain (Tax, Sync, AI & Regulatory Engine)
    └── README.md                      # Responsibilities, Tax Slabs, TDS on FDs, Loan Deductions & Checklist
```

### High-Level Division of Responsibilities

| Team Member | Domain | Primary Areas of Ownership |
| :--- | :--- | :--- |
| **Vignesh** | **Personal CFO Engine** *(Finance, Wealth & Debt)* | Intelligent Merchant Recognition, Transaction Ledger, Subscriptions, Bank Deposits (FD & RD), Loans & Debt Liabilities, Amortization Engine, Prepayment Scenario Simulator, Budgeting, Investment Portfolio, Unified Net Worth, Financial Reports, CFO Recommendations Engine |
| **Nidhish** | **Personal CA & Intelligence Engine** *(Tax, Sync & AI)* | Official Tax Rules Update Engine, Tax-Rule Versioning, Taxable Income Tracking, TDS & Form 26AS/AIS (including Section 194A on FDs), Loan Tax Deductions (Section 24b, 80C, 80E), Capital Gains (STCG/LTCG), Advance Tax, Bank Data Sync, AI Assistant Grounding, Tax Change Alerts |

---

## 3. Unified Financial Intelligence Model

The platform operates across an 11-stage intelligence pipeline:

```
Income
  ↓
Expenses
  ↓
Transactions & Merchants
  ↓
Subscriptions & Bills
  ↓
Liquid Savings
  ↓
Bank Deposits (FD & RD)
  ↓
Investments (Equities, MFs, Gold)
  ↓
Loans & Debt Liabilities
  ↓
Taxes & TDS
  ↓
Financial Goals
  ↓
🧠 Personal CFO Recommendations (SEE → UNDERSTAND → ACT)
```

---

## 4. Planned Functionality & Core Modules

> [!IMPORTANT]
> **No Application Code Implemented**: This repository is currently in the **Architectural & Organization Phase**. No production feature code, scraping routines, database instances, or live integrations have been implemented.

### A. Personal Finance & Cash Flow (Personal CFO)
* **Intelligent Transaction & Merchant Recognition**: Canonical merchant normalization and brand logo resolution (e.g. `NETFLIX.COM` $\rightarrow$ **Netflix** with logo).
* **Subscription & Recurring Payment Detection**: Automatic cadence detection, tracking next charge dates, and calculating estimated annual subscription costs.
* **Income & Expense Tracking**: Multi-stream tracking (Salary, Freelance, Dividends, Rental, Interest) with periodicity analysis.
* **Transaction Management & Ledger**: Immutable, double-entry style ledger supporting transaction lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`) and audit trails.
* **Budget Management & Goals**: Envelope budgeting, rollover allowances, and target milestone savings curves.

### B. Bank Deposits (Fixed & Recurring Deposits)
* **Fixed Deposit (FD) Management**:
  * Tracking Bank, Principal, Tenure, Interest Rate, and Compounding Frequency (Quarterly/Monthly/Simple).
  * Distinguishing Cumulative vs. Regular Payout deposits.
  * Live tracking of accrued interest, maturity dates, and maturity values.
  * Section 194A TDS estimation and reconciliation.
* **Recurring Deposit (RD) Management**:
  * Tracking monthly installments, tenure progress (installments paid vs. remaining), accrued interest, and expected maturity proceeds.
* **Deposits Cockpit & Maturity Alerts**:
  * Total Deposits (₹8,50,000) & Total Interest Earned summary.
  * Proactive alerts for upcoming maturities with actionable redirection options (renew, liquidate, or prepay high-interest loans).

### C. Loans, Liabilities & Debt Optimization
* **Multi-Loan Tracking**: Home Loans, Personal Loans, Vehicle Loans, Education Loans, Gold Loans, and Credit Card revolving debt.
* **Visual Debt Breakdown**:
  * Clearly separating **Principal (reducing your debt)** from **Interest (money paid to the lender)**.
  * Tracking cumulative interest paid vs. future interest remaining.
* **Loan Amortization Engine**: Month-by-month reducing-balance amortization schedules.
* **"What If I Prepay?" Scenario Simulator**:
  * Simulating lump-sum or incremental prepayments against investing in equities.
  * Comparing guaranteed interest saved vs. projected investment gains with full risk and volatility disclosures.
* **EMI Optimization & Refinancing Scanner**: Identifying opportunities to refinance high-rate debt or reduce tenure via micro-prepayments.

### D. Investment Portfolio & Wealth
* **Consolidated Portfolio**: Stocks, Mutual Funds, ETFs, Fixed Deposits, Sovereign Gold Bonds, EPF, PPF, and NPS.
* **Broker & AMC Attribution**: Automatic routing of recognized brokers (*Zerodha, Groww*) and fund houses (*HDFC MF, Nippon India*).
* **Performance Analytics**: Real-time Absolute P&L, CAGR, and extended internal rate of return (**XIRR**).

### E. Unified Net Worth Engine
* Consolidating the full balance sheet:
  $$\textbf{Net Worth} = \sum \textbf{Total Assets} - \sum \textbf{Total Liabilities}$$
* **Total Assets**: Bank Balances + Cash + FDs + RDs + Stocks + Mutual Funds + Gold + Retirement Accounts.
* **Total Liabilities**: Home Loans + Personal Loans + Car Loans + Education Loans + Credit Card Balances.
* Tracking historical net worth trajectory and debt-to-asset ratios.

### F. Tax Management & Compliance (Personal CA)
* **All 5 Statutory Income Heads**: Salary, House Property, Capital Gains, Business/Profession, and Other Sources (including FD interest).
* **Loan-Related Deductions**: Tracking Section 24(b) home loan interest (up to ₹2 Lakh), Section 80C principal repayments, and Section 80E education loan interest.
* **TDS Tracking & Form 26AS/AIS**: Reconciling TDS on salary (Form 16) and bank interest (Section 194A / Form 16A).
* **Capital Gains Engine**: Automated STCG and LTCG computation with holding periods, indexation, grandfathering (Jan 31, 2018), and Section 112A exemptions.
* **Official Tax Rules Update Engine**: Authoritative regulatory pipeline consuming official Indian government gazettes and notifications (CBDT, FinMin) with deterministic validation and strict FY versioning.

### G. Personal CFO Recommendations Engine
FinPilot provides expert-style actionable suggestions across 6 core pillars:
1. 💰 **Save More**: Discretionary spending creep alerts and subscription optimizations.
2. 📈 **Invest Better**: Identifying idle cash exceeding emergency reserves and deploying into productive assets.
3. 🏦 **Optimize Deposits**: Warning on maturing FDs defaulting to low auto-renewal rates.
4. 💳 **Reduce Debt**: Directing surplus capital to high-interest debt (e.g. 12.5% personal loans) for guaranteed interest savings.
5. 🧾 **Reduce Tax Legally**: Maximizing Section 24(b) deductions and warning on taxable FD interest thresholds.
6. 🎯 **Reach Goals Faster**: Reallocating cash surpluses to accelerate milestone timelines.

---

## 5. UI/UX: AI-First Dark Fintech Aesthetic

* **Base Canvas**: Deep obsidian green-black (`#0B0F0E` / `#050807`)
* **Surfaces**: Clean dark slate cards (`#131B18`) with subtle borders (`#1F2E29`)
* **Primary Accent**: Emerald / Mint Green (`#10B981` / `#34D399`)
* **Visual Cards**:
  * **Upcoming Payments & Subscriptions**: Urgency badges (🔴 Tomorrow, 🟢 15 Sep, 🔵 18 Sep).
  * **Deposits & Maturities**: Tracking yields, accrued interest, and maturity countdowns.
  * **Loan Debt Visualizer**: High-contrast split of Principal vs. Interest paid.
  * **Recent Transactions**: Recognizable brand logos, category pills, and status tags.

---

## 6. AI Financial Copilot Capabilities

The conversational assistant operates on verified user balance sheet data:
* *"Where is my money going each month between investments and loan interest?"*
* *"How much interest will I earn from all my FDs this financial year, and will TDS be deducted?"*
* *"Should I prepay ₹2,00,000 on my 8.4% home loan or invest it in an equity index fund?"*
* *"What is my exact principal vs. interest breakdown for the home loan this month?"*
* *"What should I do with the ₹3,00,000 FD maturing next month?"*
* *"How much faster will I become debt-free if I add ₹3,000 to my EMI?"*

---

## 7. Security & Compliance Mandate

> [!CAUTION]
> **FinPilot must NEVER store, request, or process:**
> * **UPI PINs, ATM PINs, Card CVVs, OTPs, Banking Passwords, or Payment App Passwords.**

* **Read-Only Ingestion**: All financial data integrations operate strictly on authorized, consent-based read-only protocols.
* **Exact Monetary Precision**: All monetary values are represented as non-negative integers in the lowest currency unit (paise/cents). No floating-point math.

---

## 8. Tax Assistant & Financial Advice Boundaries

> [!IMPORTANT]
> **Advisory Disclaimer**:
> FinPilot provides **financial calculations, educational scenarios, personalized suggestions, and structured reports for discussion with a Chartered Accountant (CA) or certified financial adviser**.
> 
> FinPilot is **not a licensed Chartered Accountant, registered investment adviser (SEBI RIA), or certified legal professional**. Users should consult a qualified professional before executing irreversible debt refinancing, investment commitments, or statutory tax filings.
