# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish  
> **Domain**: Personal CA Engine — Tax Computation, Official Tax Rules Update Engine, TDS, Capital Gains, Bank Sync & AI Copilot

---

## 1. Domain Overview & Mandate

Nidhish owns the **Personal CA, Tax Intelligence & Regulatory Update** architecture of FinPilot. His objective is to construct a proactive, verified statutory tax operating system and an intelligent AI financial copilot that:
* Maintains its tax knowledge base up to date using **official government sources only**.
* Enforces deterministic validation so AI parsing is never blindly trusted.
* Ingests external bank statement and Account Aggregator feeds to pass raw narrations to Vignesh's merchant recognition engine.
* Leverages Vignesh's detected merchant subscriptions, cash flow, and tax data to generate grounded, realistic **AI Financial Insights**.
* Automates TDS reconciliation, capital gains computations from broker trades, advance tax planning, and legitimate tax-saving opportunities.

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Official Tax Rules Update Engine**: Source monitoring design, official gazette/circular retrieval, AI parsing with deterministic validation, and automated rule activation pipelines.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) preserving historical calculation integrity.
* **Tax Rule Change History & Audit Logs**: Full audit trail answering what changed, effective dates, source citations, verification checksums, and approval records.
* **Tax Management & Calculation Engine**: Core computation across all 5 income heads, tax slabs, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **TDS Tracking & Form 26AS/AIS Reconciliation**: Ingestion and matching of tax deductions at source across employers, banks, and clients against official tax credit statements.
* **Capital Gains Engine**: Automated Short-Term (STCG) and Long-Term (LTCG) capital gains calculation factoring in holding periods, indexation, grandfathering (Jan 31, 2018), and Section 112A exemptions (consuming broker trades identified by Vignesh's merchant engine).
* **Tax Estimation & Advance Tax Projections**: Quarterly advance tax installment calculations (June 15, Sept 15, Dec 15, Mar 15) and interest penalty forecasting (Sections 234B & 234C).
* **Tax-Saving Analysis & Optimization**: Proactive gap analysis identifying unexhausted allowances under Section 80C, 80D, 80CCD(1B), 80G, and HRA exemptions.
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV) with duplicate detection.
* **AI Financial Assistant & Grounded Insights**: Conversational assistant grounded in Vignesh's merchant recognition, subscription detection, and cash flow telemetry, with prompt guardrails and PII anonymization.
* **Tax Change Notifications & Alerts**: Multi-channel alert dispatcher for upcoming tax deadlines, advance tax schedules, and proactive user notifications when new official tax rules alter liabilities.

### I DO NOT OWN (Owned by Vignesh)
* **Intelligent Merchant Recognition & Logo Engine**: Canonical merchant name resolution (`NETFLIX.COM` $\rightarrow$ `Netflix`), brand asset library, and fallback badges.
* **Subscription & Recurring Payment Detection Engine**: Historical cadence analysis, next expected payment calculation, and annualized subscription cost projection.
* **Upcoming Payments Dashboard Widget**: Proactive upcoming payments card and recent transactions row visual rendering.
* **Core Financial Ledger**: Double-entry ledger state, manual transaction CRUD, balance snapshotting, and account reconciliation.
* **Expense Management & Daily Tracking**: Expense logging, payment mode tagging, merchant tracking, and split bills.
* **Income Management**: Salary cycle tracking, employer records, and cash flow predictability scoring.
* **Categories & Classification Rules Engine**: Category tree taxonomy (Needs, Wants, Savings, Debt) and user rule-matching heuristics.
* **Budget Management**: Envelope budgeting, monthly category spending caps, rollover logic, and budget variance metrics.
* **Investment Portfolio Tracking**: Holding positions, real-time prices, portfolio XIRR, CAGR, and asset allocation balances.
* **Net Worth Computation**: Consolidating asset balances vs. liability debts into net worth snapshots.

### I DEPEND ON (What Nidhish Needs from Vignesh)
* **Gross Income Data**: Vignesh provides gross salary, bonuses, freelance earnings, dividend distributions, and interest credits via `GET /api/v1/internal/cfo/income-summary`.
* **Deductible Expense Candidates**: Vignesh flags transactions representing potential tax deductions (life insurance, health insurance, tuition fees, donations) via `GET /api/v1/internal/cfo/deductible-expenses`.
* **Financial-Year Transaction History**: Vignesh provides complete categorized transaction streams for tax audit trails via `GET /api/v1/internal/cfo/fy-transactions`.
* **Investment Trade Lots**: Vignesh provides realized trade records from recognized brokers (Zerodha, Groww) via `GET /api/v1/internal/cfo/investment-trades`.
* **Subscription & Recurring Spending Telemetry**: Vignesh provides active subscriptions, recurring cadences, and monthly burn via `GET /api/v1/internal/cfo/subscriptions-summary` to ground the AI Financial Insights engine.
* **Aggregated Financial Telemetry for AI**: Vignesh provides cash flow metrics, net worth, and top expense categories via `GET /api/v1/internal/cfo/user-context`.

### I PROVIDE (What Nidhish Provides to Vignesh)
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Nidhish parses bank statements / Account Aggregator feeds (containing raw narrations like `UPI/NETFLIX-MUM/9281`) and pushes them to Vignesh's ledger for normalization.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Exposes accrued tax liability, TDS credits, and net tax payable so Vignesh can calculate post-tax net worth and cash flow projections.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Exposes active tax rule versions and governing law citations for display in financial dashboards and reports.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Allows Vignesh's portfolio module to simulate tax liability before a user executes an investment sale.
* **Tax-Related Alerts & Notification Trigger (`POST /api/v1/internal/notifications/trigger`)**: Ingestion endpoint for budget and goal threshold triggers dispatched through Nidhish's multi-channel notification engine.

---

## 3. Detailed Functional Areas: AI Insights & Tax Intelligence

### Area 1: AI Financial Assistant & Grounded Insights
* **Objective**: Deliver contextual, trustworthy financial and tax guidance powered by LLMs grounded in actual verified data.
* **Data-Grounded Principle**: The AI copilot strictly consumes detected transaction patterns and verified subscription cadences from Vignesh; it **never invents fictitious usage statistics or assumptions**.
* **Subscription & Spending Insights**:
  * Consumes `GET /api/v1/internal/cfo/subscriptions-summary`.
  * Generates actionable insights:
    > *"You currently spend **₹1,248/month** on subscriptions. Netflix has been charged every month for the last 6 months (₹649/mo). Review your subscriptions to see whether you still need all of them."*
  * Detects price revisions and alerts the user to subscription creep.
* **Tax Scenario Explanations**: Answers questions such as *"How much tax might I owe under the New Regime?"* and *"Why was my TDS higher this quarter?"*.
* **Security & Privacy**: Zero PII (names, PAN numbers, full bank account numbers) sent to LLM providers; inputs sanitized before prompt assembly.

### Area 2: Official Tax Rules Update Engine
* **Objective**: Automatically maintain FinPilot's tax knowledge base current using **official government sources only** (CBDT, FinMin, Income Tax Dept, Gazette of India).
* **Pipeline**:
  ```
  Official Government Sources
             ↓
  Official Source Monitoring (RSS/APIs/Feeds)
             ↓
  Document / Notification Retrieval (Gazettes/Circulars)
             ↓
  Rule Extraction (AI-Assisted Parsing)
             ↓
  Deterministic Validation Engine (Schema, Dates, Bounds, Conflicts)
             ↓
  Verification / Approval Gate
             ↓
  Tax Rules Database (Versioned by Financial Year)
             ↓
  Tax Calculation Engine
  ```
* **Strict Source Policy**: Random blogs, financial aggregator websites, social media commentary, and unverified third-party content are strictly prohibited as authoritative sources.

### Area 3: "Never Blindly Trust AI" Validation Architecture
* **Objective**: Guard against LLM hallucinations, prompt injections, and computational drift in statutory tax law.
* **Validation Layer Invariants**:
  1. *Source Authenticity*: Verification of official publishing domain, digital signatures, and content hash.
  2. *Effective Date & Expiry*: Validation of statutory enforcement dates, sunset clauses, and retrospective provisions.
  3. *Financial Year (FY) & Assessment Year (AY)*: Consistency verification (e.g. FY 2026-27 $\leftrightarrow$ AY 2027-28).
  4. *Rule Type & Schema*: Strict typing (`SLAB_RATE`, `DEDUCTION_LIMIT`, `SURCHARGE`, `CESS`, `STCG_RATE`, `LTCG_RATE`, `TDS_THRESHOLD`).
  5. *Numerical Values & Units*: Bounds checking ($0 \le \text{rate} \le 100$, non-negative amounts).
  6. *Conflict Analysis*: Ensures new circulars properly supersede older ones without introducing logical contradictions.

### Area 4: Versioned Tax Rules & Historical Integrity
* **Objective**: Ensure tax rules never overwrite past rules in-place, preserving 100% historical calculation accuracy across `FY 2024-25`, `FY 2025-26`, `FY 2026-27`, and `FY 2027-28`.

### Area 5: Tax Management, TDS & Capital Gains Core
* **Objective**: Compute exact statutory tax liabilities across all income heads, reconcile Form 26AS/AIS, and compute STCG/LTCG from recognized broker trade logs.
* **Broker & AMC Identification**: Correlates trade inputs recognized by Vignesh's merchant engine (*Zerodha, Groww, AMCs*) to apply appropriate tax treatments.

### Area 6: Financial-Data Integrations & Bank Sync
* **Objective**: Ingest banking transactions from authorized external institutions.
* **Responsibilities**: Account Aggregator (AA) integrations, bank statement parsers (PDF, Excel, CSV), pushing raw narrations to Vignesh's ledger for merchant normalization.
* **Security**: Read-only access; zero storage of bank credentials; statement files processed in memory and purged immediately.

---

## 4. Security, Reliability & Fail-Safe Architecture

1. **Source Availability Fail-Safe**: If government portals or feeds experience downtime, FinPilot **fails safely** without replacing known valid rules.
2. **Duplicate Notification Detection**: Cryptographic content hashes prevent redundant parsing.
3. **Rollback Capability**: Point-in-time rollbacks restore prior rule versions if an official circular is amended.
4. **Credential Prohibition**: FinPilot must **never** request, store, or process UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.

---

## 5. Tax Assistant Boundaries & Statutory Disclaimer

> [!IMPORTANT]
> **Tax Assistant Boundaries & CA Disclaimer**:
> FinPilot is designed to provide **tax calculations, tax estimates, plain-language tax explanations, potential tax-saving opportunities, tax planning assistance, government-rule information, and structured reports for discussion with a Chartered Accountant (CA)**.
> 
> FinPilot **must not falsely represent itself as a Chartered Accountant, licensed tax professional, or legal authority**. All statutory tax filings, audit requirements, and official declarations should be reviewed and verified by a qualified Chartered Accountant.

---

## 6. Suggested Implementation Order

1. **Step 1: Versioned Tax Rules Schema & Seed Data**: Tax rules hierarchy, database schema, and audit trail tables.
2. **Step 2: Deterministic Validation Engine**: Automated checks for dates, numerical bounds, conflict analysis, and schema assertions.
3. **Step 3: Core Tax & Regime Calculation Engine**: Slabs, surcharge, cess, rebate 87A, and Old vs. New comparison math.
4. **Step 4: TDS & Capital Gains Engine**: 26AS reconciliation and STCG/LTCG holding period logic with Section 112A limits.
5. **Step 5: Bank Statement Parser & Ingestion Feed**: Ingestion microservice feeding Vignesh's `POST /api/v1/internal/transactions/ingest`.
6. **Step 6: Official Source Retrieval & AI Parsing Pipeline**: Monitored feed readers, AI parser, proposed rule candidate generator, and validation gate.
7. **Step 7: AI Financial Assistant & Grounded Insights**: PII sanitizer, subscription context consumer, prompt guardrails, and conversational interface.

---

## 7. Future Development Checklist

- [ ] Design database migrations for VersionedTaxRules, TaxRuleAuditLog, TaxProfiles, TDSRecords, and CapitalGainsRecords.
- [ ] Implement deterministic validation engine with date, schema, and numerical invariant tests.
- [ ] Build capital gains engine supporting equity and debt trades identified from recognized brokers.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/subscriptions-summary` for AI subscription audit insights.
- [ ] Implement AI Insight generator using actual transaction cadences without hallucinating figures.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/income-summary` and `GET /api/v1/internal/cfo/investment-trades`.
- [ ] Implement `POST /api/v1/internal/transactions/ingest` client feeding raw transaction strings to Vignesh's normalizer.
- [ ] Build user transparency card component attributing calculations to official gazette citations.
- [ ] Implement proactive regulatory change notification service with individualized tax impact estimation.
- [ ] Integrate CA disclaimer banner across all tax views and exported reports.
