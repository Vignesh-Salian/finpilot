# FinPilot — Your Personal Finance, Investment & Tax Assistant

> **The all-in-one financial cockpit designed to function as your Personal CFO + Personal CA Assistant.**

---

## 1. Project Overview & Vision

Managing modern personal finances is fragmented and stressful. Users juggle separate apps for daily expenses, multiple brokerage accounts for investments, and clunky spreadsheets or once-a-year tax portals for filing returns. 

**FinPilot** is conceived to unify personal finance, investments, and proactive tax strategy into one intelligent operating system:
* **Personal CFO**: Delivering total day-to-day cash flow transparency, disciplined budgeting, portfolio tracking, and net worth projection.
* **Personal CA Assistant**: Providing year-round tax estimation, TDS reconciliation, capital gains calculation, tax-regime comparison (Old vs. New), and tax optimization advice.
* **AI Financial Copilot**: Offering an interactive natural language interface capable of answering ad-hoc financial and tax questions based on real user context.

---

## 2. Team Structure & Ownership Architecture

FinPilot is developed by a two-person engineering team with cleanly separated domains to ensure independent velocity, clear boundaries, and zero merge conflicts.

```text
finpilot/
│
├── README.md                      # Complete project vision, architecture & security
│
├── docs/                          # Shared interface contracts & collaboration guidelines
│   └── shared-contracts.md        # API schemas, data exchange protocols & events
│
├── vignesh/                       # VIGNESH'S DOMAIN: Personal CFO (Finance & Investments)
│   └── README.md                  # Responsibilities, boundaries, deliverables & checklist
│
└── nidhidh/                       # NIDHIDH'S DOMAIN: Personal CA & AI (Tax, Integrations & AI)
    └── README.md                  # Responsibilities, boundaries, deliverables & checklist
```

### Team Division Summary

| Engineer | Primary Role | Domain Coverage |
| :--- | :--- | :--- |
| **Vignesh** | **Personal CFO Engine** | Income Tracking, Expense Management, Transaction Ledger, Auto-Categorization, Cash Flow, Budgets, Financial Goals, Investments (Stocks, MFs, ETFs, FDs, Gold), Net Worth, Financial Reports |
| **Nidhidh** | **Personal CA & Intelligence** | Tax Engine, Taxable Income Tracking, TDS Tracking & Reconciliation, Capital Gains, Tax Estimation, Tax-Regime Comparison, Tax-Saving Analysis, Bank Sync Integrations, AI Assistant, Alerts |

---

## 3. Planned Functionality & Roadmap

> [!NOTE]
> **Implementation Status**: This repository is currently in the **Architectural & Organization Phase**. No production feature code, database connections, or live third-party integrations are implemented yet.

### A. Personal Finance (Personal CFO)
* **Income Tracking**: Multi-stream income tracking (Salary, Freelance, Business, Dividends, Rental, Interest) with periodicity analysis.
* **Daily Expense Tracking**: Granular expense logging with multi-currency support, payment mode tags, merchant metadata, and split transactions.
* **Transaction Management & Ledger**: High-integrity, double-entry style ledger supporting transaction lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`) and audit trails.
* **Automatic Categorization & Rules Engine**: Intelligent taxonomy mapping (Needs, Wants, Savings, Debt) powered by merchant pattern-matching rules and user heuristics.
* **Cash-Flow Tracking & Summaries**: Monthly and yearly inflow vs. outflow analytics, burn rates, and savings rate calculations.
* **Budget Management**: Envelope and zero-based budgeting, category-level spending limits, rollover allowances, and variance analysis.
* **Financial Goals**: Goal planning (Emergency Fund, Down Payment, Vacation) with SIP calculators and timeline projection curves.
* **Net-Worth Tracking**: Real-time asset vs. liability consolidation, debt paydown tracking, and historical equity progression curves.

### B. Investments
* **Multi-Asset Portfolio Tracking**: Consolidated view across:
  * Stocks (Equities)
  * Mutual Funds
  * Exchange Traded Funds (ETFs)
  * Fixed Deposits (FDs) & Recurring Deposits (RDs)
  * Gold (Sovereign Gold Bonds, Physical, Digital)
  * Provident Funds (EPF, PPF, NPS)
  * Other Alternative Investments (Real Estate, Crypto)
* **Performance & Returns**: Real-time tracking of Absolute Profit/Loss, CAGR, and extended internal rate of return (**XIRR**).
* **Asset Allocation**: Dynamic visual breakdown across Equity, Debt, Commodities, and Cash equivalents against target allocation weights.

### C. Tax Management (Personal CA)
* **Taxable Income Tracking**: Continuous aggregation across all 5 income heads: Salary, House Property, Capital Gains, Business/Profession, and Other Sources.
* **TDS Tracking & Reconciliation**: Deductions at source recorded from employers, banks, and clients; cross-referenced with Form 26AS and AIS (Annual Information Statement) data.
* **Capital Gains Engine**: Automatic computation of Short-Term Capital Gains (STCG) and Long-Term Capital Gains (LTCG) with holding period rules, indexation, grandfathering (e.g. Jan 31, 2018), and Section 112A exemption limits.
* **Dividend & Interest Income**: Tracking tax liabilities on bank interest (80TTA/80TTB) and dividend distributions.
* **Tax Estimation & Advance Tax Schedules**: Computation of gross tax liability, surcharge, health & education cess, and Section 87A rebate; proactive quarterly advance tax schedules (15%, 45%, 75%, 100%) to mitigate Sections 234B and 234C interest penalties.
* **Tax-Regime Comparison**: Side-by-side analytical comparison between Old and New Tax Regimes customized to the user's specific deduction profile.
* **Legitimate Tax-Saving Opportunities**: Algorithmic gap analysis identifying unexhausted allowances under Section 80C, 80D, 80CCD(1B) (NPS), HRA exemptions, and preventative health checkups.
* **Documentation & Deadline Tracking**: Calendar tracking for advance tax installments, ITR filing deadlines, and tax proof submission cutoffs.

### D. Automatic Financial Synchronization *(Future Functionality)*
* **Secure Financial Data Aggregation**: Future integration with authorized regulatory frameworks (e.g., RBI-regulated Account Aggregators in India, Open Banking APIs, Plaid) and statement parsers (PDF/Excel).
* **Read-Only Authorization**: All financial synchronization will strictly use authorized, read-only protocols.
* **Zero Storage of Payment Credentials**: The platform will **never** capture, handle, or store payment credentials.

### E. AI Financial Assistant *(Future Functionality)*
A conversational copilot grounded in the user's personal financial telemetry to answer questions such as:
* *"How much did I spend this month on dining and food delivery?"*
* *"Where am I spending the most compared to last quarter?"*
* *"How much tax might I owe at the end of the year under the New Regime?"*
* *"Why was my TDS so high on my salary slip this month?"*
* *"What are my potential tax-saving options before March 31?"*
* *"How are my mutual fund investments performing relative to Nifty 50?"*
* *"How much should I save each month to hit my Emergency Fund goal by December?"*

---

## 4. Security, Privacy & Compliance Architecture

FinPilot operates on the philosophy that **financial data is sacred**. Strict security controls are non-negotiable across every layer of the platform:

### Critical Credential Restrictions
> [!CAUTION]
> **FinPilot must NEVER request, capture, process, or store:**
> * **UPI PINs**
> * **ATM PINs**
> * **Credit / Debit Card CVVs**
> * **One-Time Passwords (OTPs)**
> * **Net Banking Passwords**
> * **Payment App Passwords (GPay, PhonePe, Paytm, etc.)**

### Core Security Principles
1. **Authorized, Read-Only Integrations**: All third-party financial data sources must use authorized, consent-based OAuth / Account Aggregator protocols with strictly read-only scopes.
2. **Encryption Standards**:
   * **In-Transit**: TLS 1.3 encryption mandatory for all client-server and inter-service communications.
   * **At-Rest**: AES-256 field-level encryption for sensitive financial identifiers (e.g., account numbers, masked PAN).
3. **Identity & Access Management**:
   * Multi-Factor Authentication (MFA) and Passkey (WebAuthn) support.
   * Short-lived JWT session tokens paired with secure, HTTP-only refresh cookies.
   * Strict Role-Based Access Control (RBAC) and Row-Level Security (RLS) guaranteeing tenant data isolation.
4. **Data Minimization & Ephemerality**:
   * Uploaded bank statement files (PDF/CSV) must be processed in memory and deleted immediately after parsing.
   * No personally identifiable information (PII) like PAN or account numbers may be passed to third-party LLM providers during AI queries.
5. **Audit Logging & Tamper-Proof Trails**: Immutable append-only audit logs for all security-sensitive actions (logins, password updates, exports).

### Statutory Disclaimer
> [!IMPORTANT]
> **Tax & Financial Guidance Disclaimer**: All tax calculations, regime comparisons, and recommendations generated by FinPilot are intended purely as **educational financial guidance and estimation tools**. FinPilot is **not** a licensed Chartered Accountancy firm, legal advisor, or certified financial planner. Users should consult a qualified Chartered Accountant (CA) or tax professional for formal statutory tax filings and binding financial decisions.

---

## 5. Ownership Rules & Collaboration Process

* **`vignesh/`**: Contains documentation, specifications, schemas, and future source modules owned by Vignesh (Personal CFO & Investment domain).
* **`nidhidh/`**: Contains documentation, specifications, schemas, and future source modules owned by Nidhidh (Personal CA, Sync & AI domain).
* **Shared Architecture Collaboration**:
  * When shared infrastructure (e.g., unified authentication, API gateway, global UI shell) is developed, it must adhere to the interface contracts defined in [`docs/shared-contracts.md`](./docs/shared-contracts.md).
  * Neither developer writes directly to the other's core database models or private service layers. Communication occurs exclusively over versioned APIs or event queues.
