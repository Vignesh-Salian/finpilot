# FinPilot — Your Personal Finance, Investment & Tax Assistant

> **The all-in-one financial cockpit designed to function as your Personal CFO + CA Assistant.**

---

## 1. Project Overview & Vision

Managing modern personal finances is fragmented and stressful. Individuals juggle separate apps for daily expenses, multiple brokerage accounts for investments, and clunky spreadsheets or once-a-year tax preparation portals. 

**FinPilot** unifies personal finance, investments, and proactive statutory tax strategy into one cohesive operating system:
* **Personal CFO**: Providing day-to-day cash flow transparency, disciplined budgeting, multi-asset portfolio tracking, intelligent merchant recognition, subscription management, and net worth projection.
* **Personal CA Assistant**: Delivering year-round tax estimation, TDS tracking, capital gains calculation, tax-regime comparison (Old vs. New), legitimate tax-saving optimization, and official-source regulatory intelligence.
* **AI Financial Assistant**: Offering an interactive conversational copilot grounded in real financial telemetry and validated regulatory data.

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
│   └── merchant-recognition-ux-spec.md# Intelligent Merchant Recognition & Dark Fintech UI/UX Blueprint
│
├── vignesh/                           # VIGNESH: Personal CFO Domain (Finance & Investments)
│   └── README.md                      # Responsibilities, Merchant Normalization, Schemas & Checklist
│
└── nidhish/                           # NIDHISH: Personal CA Domain (Tax, Sync, AI & Regulatory Engine)
    └── README.md                      # Responsibilities, Tax Rules Architecture, AI Assistant & Checklist
```

### High-Level Division of Responsibilities

| Team Member | Domain | Primary Areas of Ownership |
| :--- | :--- | :--- |
| **Vignesh** | **Personal CFO Engine** *(Finance & Investments)* | Intelligent Merchant Recognition & Logo Engine, Transaction Ledger, Subscription & Recurring Payment Detection, Upcoming Payments Dashboard, Income & Expense Management, Budgets, Financial Goals, Investment Portfolio (Stocks, MFs, ETFs, FDs, Gold), Net Worth, Financial Reports |
| **Nidhish** | **Personal CA & Intelligence Engine** *(Tax, Sync & AI)* | Official Tax Rules Update Engine, Tax-Rule Versioning & Audit Logs, Taxable Income Tracking, TDS & Form 26AS/AIS, Capital Gains (STCG/LTCG), Tax Estimation, Tax-Regime Comparison, Tax-Saving Analysis, Bank Data Sync, AI Assistant Grounding, Tax Change Notifications |

---

## 3. Planned Functionality & Modules

> [!IMPORTANT]
> **No Application Code Implemented**: This repository is currently in the **Architectural & Organization Phase**. No production feature code, scraping routines, database instances, or live integrations have been implemented.

### A. Personal Finance (Personal CFO)
* **Intelligent Transaction & Merchant Recognition**: Replaces plain-text bank narrations with normalized merchant names and recognizable brand logos/icons (e.g. `NETFLIX.COM` $\rightarrow$ **Netflix** with logo).
* **Subscription & Recurring Payment Detection**: Heuristic detection of recurring cadences, tracking next expected charge dates, and calculating estimated yearly subscription costs.
* **Income Tracking**: Multi-stream tracking (Salary, Freelance, Business, Dividends, Rental, Interest) with periodicity analysis.
* **Daily Expense Tracking**: Granular expense logging with payment mode tags, merchant metadata, and split transactions.
* **Transaction Management & Ledger**: Immutable, double-entry style ledger supporting transaction lifecycle states (`PENDING`, `CLEARED`, `RECONCILED`) and audit trails.
* **Automatic Categorization & Rules Engine**: Intelligent taxonomy mapping (Needs, Wants, Savings, Debt) powered by merchant pattern-matching rules.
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
* **Broker & AMC Attribution**: Automatic routing of recognized brokers (e.g. *Zerodha, Groww*) and fund houses (*HDFC MF, Nippon India*) into portfolio tracking.
* **Performance & Returns**: Real-time tracking of Absolute Profit/Loss, CAGR, and extended internal rate of return (**XIRR**).
* **Asset Allocation**: Dynamic visual breakdown across Equity, Debt, Commodities, and Cash equivalents.

### C. Tax Management & Compliance (Personal CA)
* **Taxable Income Tracking**: Continuous aggregation across all 5 statutory income heads: Salary, House Property, Capital Gains, Business/Profession, and Other Sources.
* **TDS Tracking & Reconciliation**: Deductions at source recorded from employers, banks, and clients; cross-referenced with Form 26AS and AIS data.
* **Capital Gains Engine**: Automated Short-Term Capital Gains (STCG) and Long-Term Capital Gains (LTCG) calculation applying holding period rules, indexation, grandfathering (Jan 31, 2018), and Section 112A exemption thresholds.
* **Tax Estimation & Advance Tax Schedules**: Quarterly advance tax schedules (June 15, Sept 15, Dec 15, Mar 15) to mitigate Sections 234B and 234C interest penalties.
* **Tax-Regime Comparison**: Side-by-side analytical comparison between Old and New Tax Regimes.
* **Legitimate Tax-Saving Opportunities**: Algorithmic gap analysis identifying unexhausted allowances under Section 80C, 80D, 80CCD(1B), and HRA exemptions.

### D. Official Tax Rules Update Engine *(Regulatory Intelligence)*
* Keeps FinPilot's tax calculation knowledge base current using **authoritative government sources only** (CBDT, FinMin, Income Tax Dept, Gazette of India).
* Enforces deterministic validation, strict rule versioning by Financial Year, full audit logs, and fail-safe behavior.

### E. Automatic Financial Synchronization *(Future Functionality)*
* **Secure Financial Data Aggregation**: Future integration with authorized regulatory frameworks (e.g., RBI Account Aggregators, Open Banking APIs) and statement parsers (PDF/Excel). Strictly read-only; zero payment credentials stored.

### F. AI Financial Assistant *(Future Functionality)*
A conversational copilot grounded in the user's personal financial telemetry and detected merchant patterns to answer queries such as:
* *"How much did I spend this month on dining and food delivery?"*
* *"You currently spend ₹1,248/month on subscriptions. Review your subscriptions to see whether you still need them."*
* *"How much tax might I owe at the end of the year under the New Regime?"*

---

## 4. Intelligent Transaction & Merchant Recognition System

FinPilot elevates transaction tracking from cryptic plain-text strings into a visually rich, intuitive experience.

### A. Processing Pipeline
```
Raw Transaction Narration (e.g. "UPI/NETFLIX-MUM-IND/928301/SUB")
           ↓
Merchant Identification & Normalization ("Netflix")
           ↓
Brand Logo & Asset Resolution (SVG/Icon)
           ↓
Category & Transaction Type ("Entertainment" / "Subscription")
           ↓
Recurring Cadence & Pattern Detection (Monthly, ₹649/mo)
           ↓
Upcoming Payments Schedule & AI Insights
```

### B. Merchant Normalization & Mapping Examples
Noisy, disparate bank descriptions referring to the same merchant are resolved to a single canonical entity:
* `NETFLIX.COM`, `Netflix`, `NETFLIX INDIA` $\rightarrow$ **Netflix** (Category: *Entertainment*, Type: *Subscription*)
* `SPOTIFY-INDIA-PAY`, `Spotify AB` $\rightarrow$ **Spotify** (Category: *Entertainment*, Type: *Subscription*)
* `AMZN Mktp IN`, `Amazon Seller Services` $\rightarrow$ **Amazon** (Category: *Shopping*, Type: *Expense*)
* `SWIGGY BANGALORE`, `Bundl Tech Swiggy` $\rightarrow$ **Swiggy** (Category: *Food & Dining*, Type: *Expense*)
* `GOOGLE *Google One`, `Google Storage` $\rightarrow$ **Google One** (Category: *Digital Services*, Type: *Subscription*)
* `BESCOM ELECTRICITY BILL` $\rightarrow$ **BESCOM** (Category: *Utilities*, Type: *Recurring Bill*)
* `ZERODHA BROKING LTD` $\rightarrow$ **Zerodha** (Category: *Investments*, Type: *Capital Transfer*)
* `HDFC ASSET MANAGEMENT CO` $\rightarrow$ **HDFC Mutual Fund** (Category: *Investments*, Type: *Mutual Fund SIP*)

### C. Automated Subscription Detection
FinPilot dynamically detects recurring charges based on historical interval periodicity and amount consistency rather than requiring manual user entry:
* **Example**:
  * **Merchant**: Netflix
  * **Plan**: Monthly Subscription
  * **Amount**: ₹649/month
  * **Next Expected Charge**: 12 Oct 2026
  * **Estimated Yearly Cost**: ₹7,788/year

### D. Foundational Architecture Principle
Merchant recognition serves as a core primitive across the entire FinPilot platform:
* **Transactions $\rightarrow$ Categories $\rightarrow$ Subscriptions $\rightarrow$ Budgets $\rightarrow$ Cash Flow $\rightarrow$ AI Insights $\rightarrow$ Financial Reports**
* **Investments $\rightarrow$ Broker/AMC Identification $\rightarrow$ Investment Transactions $\rightarrow$ Portfolio Tracking**
* **Bills $\rightarrow$ Provider Identification $\rightarrow$ Recurring Bill Detection $\rightarrow$ Upcoming Payments**

---

## 5. Dashboard UI/UX Specification: AI-First Dark Fintech

The visual interface is designed with a **premium, AI-first dark fintech aesthetic**:
* **Background**: Deep obsidian green-black (`#0B0F0E` / `#050807`)
* **Cards & Surfaces**: Clean dark slate cards (`#131B18`) with crisp subtle borders (`#1F2E29`)
* **Primary Accent**: Emerald / Mint Green (`#10B981` / `#34D399`)
* **Visual Hierarchy**: Recognizable high-resolution brand logos, clear status badges, minimal clutter

### Component 1: Upcoming Payments & Subscriptions Card
Prominently featured on the CFO Dashboard to forecast recurring cash outflows:

```text
+-----------------------------------------------------------------------------------------+
|  UPCOMING PAYMENTS & SUBSCRIPTIONS                                [ Manage All ]        |
|  Total Expected This Month: ₹3,418                                                      |
+-----------------------------------------------------------------------------------------+
|                                                                                         |
|  🔴  [LOGO]  Netflix           Monthly Subscription     ₹649        Tomorrow            |
|  🟢  [LOGO]  Spotify           Individual Plan          ₹119        15 Sep              |
|  🔵  [LOGO]  Google One        2TB Cloud Storage        ₹130        18 Sep              |
|  🔵  [LOGO]  BESCOM            Electricity (Est.)      ₹1,620       22 Sep              |
|  🔵  [LOGO]  Airtel Fiber      Broadband 200Mbps        ₹900        25 Sep              |
|                                                                                         |
+-----------------------------------------------------------------------------------------+
```

### Component 2: Recent Transactions with Merchant Logos
Each transaction displays its verified brand icon, merchant name, category pill, amount, status, and date:

```text
+-----------------------------------------------------------------------------------------+
|  RECENT TRANSACTIONS                                                  [ Filter | Export ]|
+-----------------------------------------------------------------------------------------+
|                                                                                         |
|  [ NETFLIX LOGO ]  Netflix               Entertainment      −₹649       11 Sep 2026     |
|                    Recurring Subscription                   [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ SWIGGY LOGO ]   Swiggy                Food & Dining      −₹482       10 Sep 2026     |
|                    Delivery · UPI HDFC                      [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ ZERODHA LOGO ]  Zerodha               Investments      −₹15,000      09 Sep 2026     |
|                    Fund Transfer · Demat                    [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ TECH CORP LOGO] Tech Corp Inc         Salary Credit    +₹2,50,000    01 Sep 2026     |
|                    Monthly Salary · ACH                     [ Cleared ]         [ ··· ] |
|                                                                                         |
+-----------------------------------------------------------------------------------------+
```

---

## 6. AI Financial Insights Integration

Merchant recognition and subscription cadences feed directly into FinPilot's AI Insights engine to provide contextual, data-backed guidance:
> **AI Insight Example**:  
> *"You currently spend **₹1,248/month** on subscriptions. Netflix has been charged every month for the last 6 months. Review your subscriptions to see whether you still need them."*

* The AI strictly utilizes **actual transaction data and verified cadences**; it never invents fictitious usage metrics.

---

## 7. Security, Privacy & Credential Prohibitions

FinPilot enforces strict security boundaries across all merchant recognition and synchronization operations:
> [!CAUTION]
> **FinPilot must NEVER store, request, or handle:**
> * **UPI PINs**
> * **ATM PINs**
> * **Credit / Debit Card CVVs**
> * **One-Time Passwords (OTPs)**
> * **Banking or Payment App Passwords**

* **Metadata-Only Operations**: Merchant identification operates exclusively on transaction narrations and metadata legitimately provided through user statements or authorized read-only Account Aggregator feeds.

---

## 8. Tax Assistant Boundaries & Statutory Disclaimer

> [!IMPORTANT]
> **Tax Assistant Boundaries & CA Disclaimer**:
> FinPilot provides **tax calculations, estimates, explanations, planning guidance, and reports for discussion with a Chartered Accountant (CA)**. FinPilot does **not** replace a certified Chartered Accountant or legal professional for statutory tax filings.
