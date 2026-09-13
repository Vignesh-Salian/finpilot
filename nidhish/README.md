# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish (Nidhidh)  
> **Domain**: Personal CA Engine — Tax Computation, Official Tax Rules Update Engine, TDS, Capital Gains, Bank Sync & AI Copilot

---

## 1. Domain Overview & Mandate

Nidhish owns the **Personal CA, Tax Intelligence & Regulatory Update** architecture of FinPilot. His objective is to construct a proactive, verified statutory tax operating system that:
* Maintains its tax knowledge base up to date using **official government sources only**.
* Enforces deterministic validation so AI parsing is never blindly trusted.
* Provides versioned, transparent, and reproducible tax calculations across Financial Years.
* Automates TDS reconciliation, capital gains computations, advance tax planning, and legitimate tax-saving opportunities.
* Delivers conversational financial guidance powered by a grounded AI assistant with strict compliance boundaries.

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Official Tax Rules Update Engine**: Source monitoring design, official gazette/circular retrieval, AI parsing with deterministic validation, and automated rule activation pipelines.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) preserving historical calculation integrity.
* **Tax Rule Change History & Audit Logs**: Full audit trail answering what changed, effective dates, source citations, verification checksums, and approval records.
* **Tax Management & Calculation Engine**: Core computation across all 5 income heads, tax slabs, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **TDS Tracking & Form 26AS/AIS Reconciliation**: Ingestion and matching of tax deductions at source across employers, banks, and clients against official tax credit statements.
* **Capital Gains Engine**: Automated Short-Term (STCG) and Long-Term (LTCG) capital gains calculation factoring in holding periods, indexation, grandfathering (Jan 31, 2018), and Section 112A exemptions.
* **Tax Estimation & Advance Tax Projections**: Quarterly advance tax installment calculations (June 15, Sept 15, Dec 15, Mar 15) and interest penalty forecasting (Sections 234B & 234C).
* **Tax-Saving Analysis & Optimization**: Proactive gap analysis identifying unexhausted allowances under Section 80C, 80D, 80CCD(1B), 80G, and HRA exemptions.
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV) with duplicate detection.
* **Tax-Related AI Functionality**: LLM-powered financial and tax assistant with contextual grounding, prompt guardrails, and PII anonymization.
* **Tax Change Notifications & Alerts**: Multi-channel alert dispatcher for upcoming tax deadlines, advance tax schedules, and proactive user notifications when new official tax rules alter liabilities.

### I DO NOT OWN (Owned by Vignesh)
* **Core Financial Ledger**: Double-entry ledger state, manual transaction CRUD, balance snapshotting, and account reconciliation.
* **Expense Management & Daily Tracking**: Expense logging, payment mode tagging, merchant tracking, and split bills.
* **Income Management**: Salary cycle tracking, employer records, and cash flow predictability scoring.
* **Categories & Classification Rules Engine**: Category tree taxonomy (Needs, Wants, Savings, Debt) and user rule-matching heuristics.
* **Budget Management**: Envelope budgeting, monthly category spending caps, rollover logic, and budget variance metrics.
* **Investment Portfolio Tracking**: Holding positions, real-time prices, portfolio XIRR, CAGR, and asset allocation balances.
* **Net Worth Computation**: Consolidating asset balances vs. liability debts into net worth snapshots.
* **Financial Goals**: Goal timelines, target amounts, and monthly SIP contribution planning.
* **Financial Reports**: Cash flow statements, P&L summaries, and exportable financial reports (PDF/CSV).

### I DEPEND ON (What Nidhish Needs from Vignesh)
* **Gross Income Data**: Vignesh provides gross salary, bonuses, freelance earnings, dividend distributions, and interest credits via `GET /api/v1/internal/cfo/income-summary`.
* **Expense Data & Deductible Candidates**: Vignesh flags transactions representing potential tax deductions (life insurance, health insurance, tuition fees, donations) via `GET /api/v1/internal/cfo/deductible-expenses`.
* **Financial-Year Transaction History**: Vignesh provides complete categorized transaction streams for tax audit trails via `GET /api/v1/internal/cfo/fy-transactions`.
* **Investment Trade Lots**: Vignesh provides realized trade records (asset class, buy date, buy price, sell date, sell price, quantity, STT paid) via `GET /api/v1/internal/cfo/investment-trades`.
* **User & Account Information**: Vignesh provides account metadata and residency status via `GET /api/v1/internal/cfo/account-info`.
* **Aggregated Financial Telemetry for AI**: Vignesh provides cash flow metrics, net worth, and top expense categories via `GET /api/v1/internal/cfo/user-context`.

### I PROVIDE (What Nidhish Provides to Vignesh)
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Nidhish parses bank statements / Account Aggregator feeds and pushes standardized transaction records to Vignesh's ledger.
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Exposes accrued tax liability, TDS credits, and net tax payable so Vignesh can calculate post-tax net worth and cash flow projections.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Exposes active tax rule versions and governing law citations for display in financial dashboards and reports.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Allows Vignesh's portfolio module to simulate tax liability before a user executes an investment sale.
* **Tax-Related Alerts & Notification Trigger (`POST /api/v1/internal/notifications/trigger`)**: Ingestion endpoint for budget and goal threshold triggers dispatched through Nidhish's multi-channel notification engine.
* **Tax Reports**: Generates structured tax summary reports and schedules for discussion with a Chartered Accountant.

---

## 3. Detailed Functional Areas

### Area 1: Official Tax Rules Update Engine
* **Objective**: Automatically maintain FinPilot's tax knowledge base current using **official government sources only**.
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
* **Authoritative Official Sources**:
  * Income Tax Department of India (`incometax.gov.in`)
  * Central Board of Direct Taxes (CBDT)
  * Ministry of Finance (`finmin.nic.in`)
  * Official Union Budget Documents (`indiabudget.gov.in`)
  * The Gazette of India (`egazette.gov.in`)
  * Official statutory circulars, notifications, and press releases.
* **Strict Source Policy**: Random blogs, financial aggregator websites, social media commentary, and unverified third-party content are strictly prohibited as authoritative sources.
* **Engineering Standards**: Check official APIs/feeds first; respect terms of service, `robots.txt`, and rate limits; do not implement web scraping now.

### Area 2: "Never Blindly Trust AI" Validation Architecture
* **Objective**: Guard against LLM hallucinations, prompt injections, and computational drift in statutory tax law.
* **Architecture**:
  ```
  Official Government Document 
         ↓ 
  AI Parser (Extracts parameters, summaries, and affected scopes)
         ↓ 
  Proposed Rule Change (Unverified Candidate)
         ↓ 
  Deterministic Validation Engine 
         ↓ 
  Verification / Approval Gate 
         ↓ 
  Production Tax Rule
  ```
* **Validation Layer Invariants**:
  1. *Source Authenticity*: Verification of official publishing domain, digital signatures, and content hash.
  2. *Effective Date & Expiry*: Validation of statutory enforcement dates, sunset clauses, and retrospective provisions.
  3. *Financial Year (FY) & Assessment Year (AY)*: Consistency verification (e.g. FY 2026-27 $\leftrightarrow$ AY 2027-28).
  4. *Rule Type & Schema*: Strict typing (`SLAB_RATE`, `DEDUCTION_LIMIT`, `SURCHARGE`, `CESS`, `STCG_RATE`, `LTCG_RATE`, `TDS_THRESHOLD`).
  5. *Numerical Values & Units*: Bounds checking ($0 \le \text{rate} \le 100$, non-negative amounts, proper unit specifications).
  6. *Conflict & Hierarchy Analysis*: Ensures new circulars properly supersede older ones without introducing logical contradictions.
  7. *Applicability Scope*: Checks applicability to personal/individual tax (excluding irrelevant corporate provisions).

### Area 3: Versioned Tax Rules & Historical Integrity
* **Objective**: Ensure tax rules never overwrite past rules in-place, preserving 100% historical calculation accuracy.
* **Hierarchy**:
  ```text
  tax-rules/
  ├── FY 2024-25/
  ├── FY 2025-26/
  ├── FY 2026-27/
  └── FY 2027-28/
  ```
* **Rule Metadata Schema**: Each rule record stores `rule_id`, `rule_type`, `financial_year`, `assessment_year`, `value`, `unit`, `effective_date`, `expiry_date`, `applicability`, `source`, `source_document`, `source_publication_date`, `retrieved_date`, `verification_status`, `rule_version`, `previous_rule_version`.

### Area 4: Tax Rule Change History & Audit Logs
* **Objective**: Provide a tamper-proof audit trail for regulatory compliance.
* **Audit Trail Coverage**: For every rule amendment, records answer:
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

### Area 5: User Transparency & Source Attribution
* **Objective**: Present plain-language, fully attributed tax estimates to users.
* **Attribution Card Format**:
  ```text
  Estimated Tax: ₹1,42,500
  Based on:
    • Taxable Income:     ₹18,50,000
    • TDS Deducted:       ₹95,000 (reconciled with Form 26AS)
    • Capital Gains:      ₹2,20,000
    • Applicable Regime:  New Tax Regime (Section 115BAC)
    • Tax Rule Version:   FY 2026-27 (v2.1)
    • Official Source:    Finance Act Gazette Notification No. 24/2026 (Ministry of Finance)
  ```

### Area 6: Proactive Tax Change Notifications
* **Objective**: Inform affected users when new official rules alter their tax liabilities.
* **Notification Content**:
  * Clear explanation of what changed in the official rule.
  * Effective date of the amendment.
  * Contextual calculation showing exact estimated financial impact on the user's specific portfolio/income.
  * Official government publication citation.
  * Advisory recommendation to discuss with a Chartered Accountant.

### Area 7: Tax Management & Calculation Core
* **Objective**: Compute exact statutory tax liabilities across all income heads.
* **Responsibilities**: Multi-slab income tax calculation, surcharge, health & education cess (4%), Section 87A rebate rules, and side-by-side Old vs. New Tax Regime comparisons.
* **Dependencies**: Gross income and deductible candidate streams from Vignesh.
* **Testing Requirements**: 100% calculation parity with official government income tax utility test cases.

### Area 8: TDS Tracking & Capital Gains Engine
* **Objective**: Reconcile TDS with Form 26AS/AIS and compute STCG/LTCG.
* **Responsibilities**: Deductions at source tracking across employers, banks, and clients; capital gains holding period classification, grandfathering rules (Jan 31, 2018), and Section 112A exemption caps.
* **Dependencies**: Realized investment trade lots from Vignesh.

### Area 9: Financial-Data Integrations & Bank Sync
* **Objective**: Ingest banking transactions from authorized external institutions.
* **Responsibilities**: Account Aggregator (AA) integrations, bank statement parsers (PDF, Excel, CSV), duplicate detection via content hashes, pushing standardized payloads to Vignesh's ledger.
* **Security**: Read-only access; zero storage of bank credentials; statement files processed in memory and purged immediately.

### Area 10: AI Financial Assistant
* **Objective**: Natural language financial and tax advisory copilot.
* **Responsibilities**: Grounded RAG queries over user financial context, strict financial safety guardrails, PII anonymization before LLM prompt dispatch.

---

## 4. Security, Reliability & Fail-Safe Architecture

1. **Source Availability Fail-Safe**:
   * If official government portals or feeds experience downtime, FinPilot **fails safely**.
   * The platform must **never replace a known valid rule with an empty or potentially incorrect value** simply because the latest source fetch failed.
   * Existing verified rules remain operational while raising an administrative telemetry alert.
2. **Duplicate Notification Detection**: Cryptographic content hashes prevent redundant parsing of already-ingested circulars.
3. **Rollback Capability**: Point-in-time rollbacks restore prior rule versions if an official circular is clarified or modified by a subsequent gazette.
4. **Historical Calculation Integrity**: Finalized financial years are locked and immutable, ensuring historical tax reports remain indefinitely reproducible.
5. **Credential Prohibition**: FinPilot must **never** request, store, or process UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.

---

## 5. Tax Assistant Boundaries & Statutory Disclaimer

> [!IMPORTANT]
> **Tax Assistant Boundaries & CA Disclaimer**:
> FinPilot is designed to provide **tax calculations, tax estimates, plain-language tax explanations, potential tax-saving opportunities, tax planning assistance, government-rule information, and structured reports for discussion with a Chartered Accountant (CA)**.
> 
> FinPilot **must not falsely represent itself as a Chartered Accountant, licensed tax professional, or legal authority**. All statutory tax filings, audit requirements, and official declarations should be reviewed and verified by a qualified Chartered Accountant.

---

## 6. Suggested Implementation Order

1. **Step 1: Versioned Tax Rules Schema & Seed Data**: Tax rules hierarchy (FY 2024-25, FY 2025-26), database schema, and audit trail tables.
2. **Step 2: Deterministic Validation Engine**: Automated checks for dates, numerical bounds, conflict analysis, and schema assertions.
3. **Step 3: Core Tax & Regime Calculation Engine**: Slabs, surcharge, cess, rebate 87A, and Old vs. New comparison math.
4. **Step 4: TDS & Capital Gains Engine**: 26AS reconciliation and STCG/LTCG holding period logic with Section 112A limits.
5. **Step 5: Bank Statement Parser & Ingestion Feed**: Ingestion microservice feeding Vignesh's `POST /api/v1/internal/transactions/ingest`.
6. **Step 6: Official Source Retrieval & AI Parsing Pipeline**: Monitored feed readers, AI parser, proposed rule candidate generator, and validation gate.
7. **Step 7: Proactive Notifications & AI Assistant**: Tax change alert dispatcher and conversational copilot with PII scrubbing.

---

## 7. Future Development Checklist

- [ ] Design database migrations for VersionedTaxRules, TaxRuleAuditLog, TaxProfiles, TDSRecords, and CapitalGainsRecords.
- [ ] Implement deterministic validation engine with date, schema, and numerical invariant tests.
- [ ] Implement Indian Income Tax calculation engine (Old vs. New Regime) with 100% test parity against government test cases.
- [ ] Build capital gains engine supporting equity, debt, real estate, and Section 112A exemption caps.
- [ ] Implement fail-safe fallback logic ensuring no valid rule is invalidated by source retrieval downtime.
- [ ] Build audit trail logger recording every rule change, publication date, and citation.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/income-summary` and `GET /api/v1/internal/cfo/investment-trades`.
- [ ] Implement `POST /api/v1/internal/transactions/ingest` client to feed parsed bank statements to Vignesh.
- [ ] Build user transparency card component attributing calculations to official gazette citations.
- [ ] Implement proactive regulatory change notification service with individualized tax impact estimation.
- [ ] Integrate CA disclaimer banner across all tax views and exported reports.
