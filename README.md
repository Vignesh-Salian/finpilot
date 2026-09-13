# FinPilot — Your Personal Finance, Investment & Tax Assistant

> **The all-in-one financial cockpit designed to function as your Personal CFO + CA Assistant.**

---

## 1. Project Overview & Vision

Managing modern personal finances is fragmented and stressful. Individuals juggle separate apps for daily expenses, multiple brokerage accounts for investments, and clunky spreadsheets or once-a-year tax preparation portals. 

**FinPilot** unifies personal finance, investments, and proactive statutory tax strategy into one cohesive operating system:
* **Personal CFO**: Providing day-to-day cash flow transparency, disciplined budgeting, multi-asset portfolio tracking, and net worth projection.
* **Personal CA Assistant**: Delivering year-round tax estimation, TDS tracking, capital gains calculation, tax-regime comparison (Old vs. New), legitimate tax-saving optimization, and official-source regulatory intelligence.
* **AI Financial Assistant**: Offering an interactive conversational copilot grounded in real financial telemetry and validated regulatory data.

---

## 2. Team Structure & Work Division

FinPilot is engineered by a two-person team with cleanly decoupled architectural domains:

```text
finpilot/
│
├── README.md                          # Master Project Vision, Modules, Security & Regulatory Pipeline
│
├── docs/                              # Joint Architecture & Contracts
│   ├── shared-contracts.md            # API Specifications, Data Formats & Inter-Domain Handshakes
│   └── tax-rules-architecture.md      # Official Tax Rules Update Engine Architecture & Invariants
│
├── vignesh/                           # VIGNESH: Personal CFO Domain (Finance & Investments)
│   └── README.md                      # Responsibilities, Data Provided to Tax, Interfaces & Checklist
│
└── nidhidh/                           # NIDHIDH: Personal CA Domain (Tax, Sync, AI & Regulatory Engine)
    └── README.md                      # Responsibilities, Tax Rules Architecture, Interfaces & Checklist
```

### High-Level Division of Responsibilities

| Team Member | Domain | Primary Areas of Ownership |
| :--- | :--- | :--- |
| **Vignesh** | **Personal CFO Engine** *(Finance & Investments)* | Income Tracking, Daily Expense Management, Transaction Ledger, Auto-Categorization & Rules, Cash Flow Summaries, Budgeting, Financial Goals, Investment Portfolio (Stocks, MFs, ETFs, FDs, Gold), Net Worth, Financial Reports |
| **Nidhidh** | **Personal CA & Intelligence Engine** *(Tax, Sync & AI)* | Official Tax Rules Update Engine, Tax-Rule Versioning & Audit Logs, Taxable Income Tracking, TDS & Form 26AS/AIS, Capital Gains (STCG/LTCG), Tax Estimation, Tax-Regime Comparison, Tax-Saving Analysis, Bank Data Sync, AI Assistant, Tax Notifications |

*Shared directories and architectural contracts are documented centrally under [`docs/`](./docs/).*

---

## 3. Planned Functionality & Modules

> [!IMPORTANT]
> **No Application Code Implemented**: This repository is currently in the **Architectural & Organization Phase**. No production feature code, scraping routines, database instances, or live integrations have been implemented.

### A. Personal Finance (Personal CFO)
* **Income Tracking**: Multi-stream tracking (Salary, Freelance, Business, Dividends, Rental, Interest) with periodicity analysis.
* **Daily Expense Tracking**: Granular expense logging with multi-currency support, payment mode tags, merchant metadata, and split transactions.
* **Transaction Management & Ledger**: Immutable, double-entry style ledger supporting transaction lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`) and audit trails.
* **Automatic Categorization & Rules Engine**: Intelligent taxonomy mapping (Needs, Wants, Savings, Debt) powered by pattern-matching rules.
* **Cash-Flow Tracking & Summaries**: Monthly and yearly inflow vs. outflow analytics, burn rates, and savings rate calculations.
* **Budget Management**: Envelope and zero-based budgeting, category-level spending limits, rollover allowances, and variance analysis.
* **Financial Goals**: Goal planning (Emergency Fund, Down Payment, Vacation) with SIP calculators and timeline projection curves.
* **Net-Worth Tracking**: Real-time asset vs. liability consolidation, debt amortization, and historical equity curves.

### B. Investments
* **Multi-Asset Portfolio Tracking**: Consolidated positions across:
  * Stocks (Equities)
  * Mutual Funds
  * Exchange Traded Funds (ETFs)
  * Fixed Deposits (FDs) & Recurring Deposits (RDs)
  * Gold (Sovereign Gold Bonds, Physical, Digital)
  * Provident Funds (EPF, PPF, NPS)
  * Other Alternative Investments
* **Performance & Returns**: Real-time tracking of Absolute Profit/Loss, CAGR, and extended internal rate of return (**XIRR**).
* **Asset Allocation**: Dynamic visual breakdown across Equity, Debt, Commodities, and Cash equivalents against target allocation weights.

### C. Tax Management & Compliance (Personal CA)
* **Taxable Income Tracking**: Continuous aggregation across all 5 statutory income heads: Salary, House Property, Capital Gains, Business/Profession, and Other Sources.
* **TDS Tracking & Reconciliation**: Deductions at source recorded from employers, banks, and clients; cross-referenced with Form 26AS and AIS (Annual Information Statement) data.
* **Capital Gains Engine**: Automated Short-Term Capital Gains (STCG) and Long-Term Capital Gains (LTCG) calculation applying holding period rules, indexation, grandfathering (e.g. Jan 31, 2018), and Section 112A exemption thresholds.
* **Dividend & Interest Income**: Tracking tax liabilities on bank interest (80TTA/80TTB) and dividend distributions.
* **Tax Estimation & Advance Tax Schedules**: Computation of gross tax liability, surcharge, health & education cess, and Section 87A rebate; proactive quarterly advance tax schedules (June 15, Sept 15, Dec 15, Mar 15) to mitigate Sections 234B and 234C interest penalties.
* **Tax-Regime Comparison**: Side-by-side analytical comparison between Old and New Tax Regimes customized to the user's specific deduction profile.
* **Legitimate Tax-Saving Opportunities**: Algorithmic gap analysis identifying unexhausted allowances under Section 80C, 80D, 80CCD(1B) (NPS), HRA exemptions, and preventative health checkups.
* **Documentation & Deadline Tracking**: Calendar tracking for advance tax installments, ITR filing deadlines, and tax proof submission cutoffs.

### D. Official Tax Rules Update Engine *(Regulatory Intelligence)*
* Keeps FinPilot's tax calculation knowledge base current using **authoritative government sources only**.
* Enforces deterministic validation, strict rule versioning by Financial Year, full audit logs, and fail-safe behavior.
*(Detailed in Section 4 below).*

### E. Automatic Financial Synchronization *(Future Functionality)*
* **Secure Financial Data Aggregation**: Future integration with authorized regulatory frameworks (e.g., RBI-regulated Account Aggregators in India, Open Banking APIs, Plaid) and statement parsers (PDF/Excel).
* **Read-Only Authorization**: All financial synchronization will strictly use authorized, read-only protocols.
* **Zero Storage of Payment Credentials**: The platform will **never** capture, handle, or store payment credentials.

### F. AI Financial Assistant *(Future Functionality)*
A conversational copilot grounded in the user's personal financial telemetry to answer questions such as:
* *"How much did I spend this month on dining and food delivery?"*
* *"Where am I spending the most compared to last quarter?"*
* *"How much tax might I owe at the end of the year under the New Regime?"*
* *"Why was my TDS so high on my salary slip this month?"*
* *"What are my potential tax-saving options before March 31?"*
* *"How are my mutual fund investments performing relative to Nifty 50?"*
* *"How much should I save each month to hit my Emergency Fund goal by December?"*

---

## 4. Official Tax Rules Update Engine Architecture

FinPilot guarantees that its tax calculations are based strictly on official statutory law rather than hearsay, blogs, or unverified commentary.

### A. Authoritative Pipeline Concept
```
Official Government Sources
           ↓
Official Source Monitoring
           ↓
Document / Notification Retrieval
           ↓
Rule Extraction (AI-Assisted Parsing)
           ↓
Deterministic Validation Engine
           ↓
Tax Rules Database (Versioned by FY)
           ↓
Tax Calculation Engine
           ↓
FinPilot User Experience
```

> **Strict Rule**: The system must **never** rely on random blogs, social media posts, unverified financial portals, or hearsay as authoritative sources for tax rules.

### B. Authoritative Official Government Sources
FinPilot prioritizes official Indian government sources relevant to taxation:
* **Income Tax Department of India** (`incometax.gov.in`)
* **Central Board of Direct Taxes (CBDT)**
* **Ministry of Finance (FinMin)** (`finmin.nic.in`)
* **Official Union Budget Documents** (`indiabudget.gov.in`)
* **The Gazette of India** (`egazette.gov.in`)
* **Official Government Circulars, Notifications, and Press Releases**

**Retrieval Standards**:
* Future engineering must first check whether an official API, feed, downloadable document, or notification service exists.
* If no official API exists, retrieval designs must strictly respect website terms of service, `robots.txt` rules, access restrictions, rate limits, and applicable laws.
* No scraping code or hard-coded URLs are implemented now.

### C. "Never Blindly Trust AI" Principle
AI is employed strictly as an intelligent assistant for document parsing and summarization—**never as an unverified authority**.

```
Official Government Document
           ↓
AI Parser (Extracts parameters, summaries, and affected scopes)
           ↓
Proposed Rule Change (Unverified Candidate)
           ↓
Deterministic Validation Engine (Schema, math bounds, conflicts, dates)
           ↓
Verification / Approval Gate (Automated invariant verification & sign-off)
           ↓
Production Tax Rule (Committed to Versioned Database)
```

**The Validation Layer Checks**:
1. **Source Authenticity**: Validates publisher domain, cryptographic hash, or digital gazette signature.
2. **Effective Date**: Validates statutory enforcement date and sunset/expiry clauses.
3. **Financial Year (FY) & Assessment Year (AY)**: Asserts correct alignment (e.g., FY 2026-27 $\leftrightarrow$ AY 2027-28).
4. **Rule Type & Taxonomy**: Validates mapping to recognized rule types (`SLAB_RATE`, `DEDUCTION_LIMIT`, `SURCHARGE`, `CESS`, `STCG_RATE`, `LTCG_RATE`, `TDS_THRESHOLD`).
5. **Numerical Values & Units**: Asserts mathematical bounds ($0 \le \text{rate} \le 100$, non-negative amounts).
6. **Applicability Scope**: Confirms applicability to individual/HUF personal taxation.
7. **Conflict & Regression Analysis**: Checks for collisions with active rules and statutory hierarchy.
8. **Relevance to FinPilot**: Confirms whether the rule impacts personal finance calculations.

### D. Versioned Tax Rules
Tax rules **must never overwrite** previous rules in-place. FinPilot maintains an immutable, versioned hierarchy:
```text
Tax Rules
│
├── FY 2024-25/
├── FY 2025-26/
├── FY 2026-27/
└── FY 2027-28/
```
Each rule conceptually contains:
`Rule ID`, `Rule Type`, `Financial Year`, `Assessment Year`, `Value`, `Unit`, `Effective Date`, `Expiry Date`, `Applicability`, `Source`, `Source Document`, `Source Publication Date`, `Retrieved Date`, `Verification Status`, `Rule Version`, `Previous Rule Version`.

### E. Tax Rule Change History & Audit Trail
The system maintains a comprehensive audit trail answering:
* What changed?
* When was it published?
* When did it become effective?
* Which financial year does it apply to?
* What was the previous value?
* What is the new value?
* Which official document caused the change?
* Was the change verified?
* Who/what approved it?
* Which calculation modules are affected?

**Example Audit Trail Record**:
```text
Rule Change Audit:
  Rule:                 Income Tax Slab (New Regime - Slab 3)
  Previous Value:       ₹6,00,000 to ₹9,00,000 @ 10%
  New Value:            ₹7,00,000 to ₹10,00,000 @ 10%
  Effective Date:       2026-04-01
  Financial Year:       FY 2026-27
  Source Document:      Finance Act Gazette Notification No. 24/2026
  Verification Status:  VERIFIED
  Approved By:          ValidationEngine-v2.1
  Affected Modules:     [TaxEstimator, AdvanceTaxScheduler, RegimeComparator]
```

### F. User Transparency & Source Attribution
FinPilot explains the authoritative source behind every important tax calculation:
```text
Estimated Tax: ₹1,42,500
Based on:
  • Taxable Income:       ₹18,50,000
  • TDS Deducted:         ₹95,000
  • Capital Gains:        ₹2,20,000
  • Applicable Regime:    New Tax Regime (Section 115BAC)
  • Tax Rule Version:     FY 2026-27 (v2.1)
  • Source:               Official Government Notification (Finance Act 2026)
```

### G. Automatic Update Lifecycle & Effective Date Handling
```
New Government Notification
           ↓
FinPilot Detects & Retrieves Document
           ↓
Determine Whether It Affects Personal Taxation
           ↓
AI Extracts Proposed Rule
           ↓
Validation Engine Asserts Integrity
           ↓
Approval Gate Verified
           ↓
Create New Rule Version in Database
           ↓
Tax Engine Evaluates Effective Date
           ↓
Affected Users Informed Proactively
```
* **Effective Date Invariance**: A newly published rule does not immediately alter calculations if its effective date is prospective. Historical calculations continue using the rules applicable to their specific financial period.

### H. Proactive Regulatory Notifications
Users receive clear, actionable notifications when official rules change:
> **"A new official tax rule may affect your estimated tax."**  
> * **What Changed**: Section 112A LTCG annual exemption increased to ₹1,25,000.  
> * **Effective Date**: FY 2024-25 onwards.  
> * **Financial Impact**: Lowers your estimated tax by approximately ₹3,120 based on your current realized gains.  
> * **Official Source**: Finance (No. 2) Act Gazette Notification.  
> * **Action**: Consult your Chartered Accountant for statutory return filing.

---

## 5. Security, Reliability & Fail-Safe Architecture

1. **Source Authenticity & Data Integrity**: Only documents originating from verified government domains and matching integrity checksums are parsed.
2. **Fail-Safe Behavior on Source Downtime**:
   * If an official government portal experiences downtime, FinPilot **fails safely**.
   * The system will **never replace a known valid rule with an empty or corrupt value** because an external fetch failed.
   * Cached, verified rules remain operational, and an administrative telemetry alert is raised.
3. **Duplicate Detection**: Cryptographic content hashes prevent duplicate notification processing.
4. **Rollback Capability**: Point-in-time rollback restores previous rule versions if an official circular is clarified or superseded.
5. **Historical Calculation Integrity**: Immutable historical rules guarantee that prior year tax reports remain permanently reproducible.
6. **Prohibited Credentials**: FinPilot must **never** request, store, or process:
   * **UPI PINs, ATM PINs, Card CVVs, OTPs, Banking Passwords, or Payment App Passwords**.

---

## 6. Tax Assistant Boundaries & Statutory Disclaimer

> [!IMPORTANT]
> **Tax Assistant Boundaries & CA Disclaimer**:
> FinPilot is designed to provide **tax calculations, tax estimates, plain-language tax explanations, potential tax-saving opportunities, tax planning assistance, government-rule information, and structured reports for discussion with a Chartered Accountant (CA)**.
> 
> FinPilot **must not falsely represent itself as a Chartered Accountant, licensed tax professional, or legal authority**. All statutory tax filings, audit requirements, and official declarations should be reviewed and verified by a qualified Chartered Accountant.

---

## 7. Development Guidelines & Team Agreement

1. **Strict Interface Decoupling**: Vignesh and Nidhidh build their respective modules behind versioned API endpoints documented in [`docs/shared-contracts.md`](./docs/shared-contracts.md).
2. **No Cross-Domain Direct DB Writes**: 
   * Nidhidh's sync engine pushes transactions to Vignesh's Ingestion API; it never writes directly to the core ledger.
   * Nidhidh's tax engine queries Vignesh's income and investment endpoints; it never mutates financial ledger records.
3. **Integer / Fixed-Point Monetary Precision**: All monetary values are represented as non-negative integers in the lowest currency unit (paise/cents) to eliminate floating-point drift.
