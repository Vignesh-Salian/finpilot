# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish  
> **Domain**: Personal CA Engine — Statutory Tax Core, Property & Investment Taxes, Official Tax Rules Engine & AI Copilot

---

## 1. Domain Overview & Mandate

Nidhish owns the **Personal CA, Tax Intelligence & Conversational AI Copilot** architecture of FinPilot. His mandate is to construct a proactive, verified statutory tax operating system and conversational AI assistant that:
* Maintains its tax knowledge base up to date using **official government sources only** (Income Tax Department, CBDT, Ministry of Finance, Official Gazette).
* Enforces the **"Never Blindly Trust AI"** validation gate so proposed regulatory amendments are strictly verified before activation.
* Calculates taxable income across all 5 statutory heads, applying exact statutory deductions (Section 80C, 80D, 80CCD, 80G, HRA, Section 24b, 80E, 80TTA/80TTB).
* Reconciles TDS credits (Form 16, Form 16A, Form 26AS, AIS, Section 194A TDS on deposits, Section 194-IA TDS on real estate).
* Computes capital gains across equities, mutual funds, IPO listing gains (Sections 111A/112A), and real estate (with Section 54/54EC exemptions).
* Simulates side-by-side break-even comparisons between the **Old vs. New Tax Regimes**.
* Orchestrates the **Conversational AI Financial Copilot** answering the **11 Foundational Financial Questions** using Vignesh's verified balance sheet telemetry.

```
[Vignesh: Personal CFO Engine]
  • Income Streams (Salary, Business, Rental, Dividends, Interest)
  • Deductible Expense Candidates (80C, 80D, 80G, HRA)
  • Real Estate Sales & Acquisition Cost Basis
  • Equities, Mutual Funds & IPO Trade Lots
  • Bank Deposits (FD/RD) Interest Telemetry
  • Loan Interest & Principal Repayment Records
  • Full Balance Sheet & 6-Pillar CFO Recommendations
                   │
                   ▼
        [Internal API Handshakes]
                   │
                   ▼
[Nidhish: Personal CA & Tax Intelligence]
  • Taxable Income Computation across 5 Heads
  • Section 54 / 54EC Real Estate Exemption Engine
  • Capital Gains Tax Engine (111A STCG @ 20%, 112A LTCG @ 12.5%)
  • Deposit Interest Tax (80TTA/TTB & 194A TDS)
  • Loan Tax Relief (Sec 24b Interest & Sec 80C Principal)
  • Old vs. New Regime Comparison Simulator
  • Official Government Regulatory Pipeline (CBDT/ITD)
  • Conversational AI Copilot answering the 11 Questions
```

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Official Tax Rules Update Engine**: Source monitoring design, official gazette/circular retrieval, AI parsing with deterministic validation, and automated rule activation pipelines.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, FY 2026-27, FY 2027-28) preserving historical calculation integrity.
* **Tax Rule Change History & Audit Logs**: Tamper-proof audit logs recording what changed, publication date, effective date, target FY, previous value, new value, official gazette citation, approval run ID, and affected calculation modules.
* **Core Statutory Tax Engine**: Multi-slab income tax computation across all 5 income heads, surcharge, cess (4%), Section 87A rebate, and Old vs. New Regime comparisons.
* **Real Estate Capital Gains Engine**: Property/plot sale tax calculations, holding period classification, and statutory exemption compliance under Section 54 (reinvestment in house) and Section 54EC (capital gain bonds up to ₹50L).
* **Rental Income & House Property Tax Engine**: Standard 30% statutory deduction under Section 24(a), municipal taxes deduction, and home loan interest relief under Section 24(b).
* **Capital Gains Engine (Equities, MFs, IPOs)**: Automated STCG (@ 20% u/s 111A) and LTCG (@ 12.5% u/s 112A above ₹1.25L threshold) computation on listed shares, mutual funds, and IPO listing day gains.
* **Deposit Interest & Loan Tax Relief**: Section 80TTA/80TTB interest deductions, Section 194A 10% TDS on FDs, Section 80C principal deductions, and Section 80E education loan relief.
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV) with duplicate detection.
* **Conversational AI Copilot (11 Questions)**: Natural language copilot grounded in Vignesh's balance sheet telemetry (Real Estate, Stocks, FDs, Loans, Net Worth, Cash Flow) answering complex user queries with strict compliance boundaries.
* **Tax Change Notifications & Alerts**: Multi-channel alert dispatcher for upcoming tax deadlines, advance tax schedules, and proactive user notifications when new official tax rules alter liabilities.

### I DO NOT OWN (Owned by Vignesh)
* **Real Estate & Plot Asset Management**: Property purchase tracking, stamp duty indexing, appreciation rates, market valuation updates, and title document vault.
* **Stocks & IPO Portfolio Tracking**: Lot-level trade logs, market price feeds, corporate actions, and IPO bid-to-allotment lifecycle tracking.
* **Bank Deposits & Fixed Income (FD/RD/Bonds)**: Principal tracking, quarterly compounding math, accrued interest calculations, and maturity alert schedules.
* **Loan & Debt Management**: Tracking loan balances, fixed vs. floating rates, EMI processing, and amortization schedules.
* **Unified Net Worth Engine**: Consolidating Total Assets minus Total Liabilities.
* **Personal CFO Recommendations Rules Engine**: Algorithmic rules analyzing cash surplus, debt payoff prioritization, and 6-pillar action generation.
* **Intelligent Merchant Recognition & Logo Engine**: Canonical merchant name resolution and brand logo resolution.
* **Core Financial Ledger & Categories**: Double-entry ledger state, category taxonomy, and envelope budgets.

### I DEPEND ON (What Nidhish Needs from Vignesh)
* **Real Estate Transaction Telemetry (`GET /api/v1/internal/cfo/real-estate-trades`)**: Realized property/plot sales, acquisition date, indexed cost basis, improvement expenses, and sale proceeds for Section 54/54EC capital gains computation.
* **Stock, Mutual Fund & IPO Trades (`GET /api/v1/internal/cfo/investment-trades`)**: Lot-level trade logs with holding durations and listing day prices for STCG/LTCG computation.
* **Deposit Interest Telemetry (`GET /api/v1/internal/cfo/deposits-interest`)**: Accrued and credited deposit interest for taxable income computation and Section 194A TDS reconciliation.
* **Loan Repayment & Interest Telemetry (`GET /api/v1/internal/cfo/loans-tax-data`)**: Home loan interest paid (Section 24b), principal repaid (Section 80C), and education loan interest (Section 80E).
* **Full Balance Sheet & CFO Recommendations (`GET /api/v1/internal/cfo/cfo-intelligence`)**: Complete balance sheet state, upcoming payments, debt prepayment scenarios, and 6-pillar recommendations to ground the conversational AI Copilot answering the 11 Questions.
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Detailed gross salary, bonuses, freelance earnings, dividend distributions, and interest credits.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Transactions tagged as eligible for statutory deductions.

### I PROVIDE (What Nidhish Provides to Vignesh)
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Exposes accrued tax liability, TDS credits, and net tax payable so Vignesh can calculate post-tax net worth and cash flow projections.
* **Real Estate & Investment Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Simulates exact capital gains tax and Section 54/54EC exemption requirements before a user confirms a property or stock sale.
* **Deposit & Loan Tax Deductions (`GET /api/v1/internal/ca/tax-deductions/loans-deposits`)**: Exposes computed tax savings from Section 24(b), Section 80C, Section 80E, and Section 80TTA/TTB.
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Pushes external transaction feeds to Vignesh's ledger for merchant normalization.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Exposes active tax rule versions and governing law citations for attribution badges.

---

## 3. Detailed Functional Areas: Real Estate, Capital Gains, Tax & AI Copilot

### Area 1: Official Tax Rules Update Engine Architecture
* **Objective**: Maintain FinPilot's tax knowledge base up to date using **authoritative government sources only**.
* **Authoritative Sources**:
  * Income Tax Department of India (`incometax.gov.in`)
  * Central Board of Direct Taxes (CBDT)
  * Ministry of Finance (`finmin.nic.in`)
  * Official Union Budget Documents (`indiabudget.gov.in`)
  * The Gazette of India (`egazette.gov.in`)
* **Pipeline Architecture**:
  ```
  Official Government Sources
             ↓
  Source Monitoring (RSS/APIs/Feeds)
             ↓
  Document / Notification Retrieval (Gazettes/Circulars)
             ↓
  Rule Extraction (AI-Assisted Parsing)
             ↓
  Deterministic Validation Engine (Invariants, Dates, Schema, Bounds)
             ↓
  Verification & Approval Gate
             ↓
  Tax Rules Database (Versioned by FY/AY)
             ↓
  Tax Calculation Engine
             ↓
  FinPilot User Experience & Proactive Alerts
  ```
* **"Never Blindly Trust AI" Rule**: AI output never becomes a production rule without passing deterministic validation checking publisher authenticity, effective dates, FY/AY pairing, numerical bounds ($0 \le \text{rate} \le 100$), and conflict regressions.
* **Versioned Hierarchy**: Rules are organized by fiscal year (`FY 2024-25`, `FY 2025-26`, `FY 2026-27`, `FY 2027-28`) and never overwrite past rules.
* **Fail-Safe Behavior**: If government portals experience downtime, the system fails safely and never invalidates or clears existing verified rules.

### Area 2: Real Estate & Property Taxation
* **Objective**: Compute capital gains on land/property sales and apply statutory exemptions.
* **Responsibilities**:
  * Calculating Short-Term vs. Long-Term Capital Gains on real estate.
  * Factoring in indexed cost of acquisition and capital improvement expenses.
  * Simulating Section 54 capital gains relief (reinvesting in residential property within statutory timelines).
  * Simulating Section 54EC capital gains relief (reinvesting up to ₹50 Lakh in approved infrastructure bonds like NHAI/REC).
  * Accounting for Section 194-IA TDS (1% deducted by buyer on property transactions $\ge$ ₹50 Lakh).

### Area 3: Capital Markets & IPO Listing Gains Tax
* **Objective**: Accurately calculate tax liabilities on equity trades, mutual funds, and IPO allotments.
* **Responsibilities**:
  * Applying Section 111A STCG (20% on listed shares/equity funds held $< 12$ months, including IPO listing day flips).
  * Applying Section 112A LTCG (12.5% on gains exceeding ₹1,25,000 threshold for assets held $\ge 12$ months).
  * Factoring in grandfathering clauses for holdings acquired prior to Jan 31, 2018.

### Area 4: Rental Income & House Property Tax Engine
* **Objective**: Compute taxable income from rented residential and commercial properties.
* **Responsibilities**:
  * Ingesting gross rental income from Vignesh.
  * Deducting municipal property taxes paid.
  * Applying standard statutory 30% deduction under Section 24(a) for repairs/maintenance.
  * Applying Section 24(b) interest deduction on linked home loans.

### Area 5: Deposit Interest & Loan Tax Relief
* **Objective**: Tax computation for fixed-income banking assets and debt deductions.
* **Responsibilities**:
  * Applying Section 80TTA deduction (up to ₹10,000 for non-seniors on savings interest).
  * Applying Section 80TTB deduction (up to ₹50,000 for senior citizens on all deposit interest).
  * Estimating Section 194A TDS (10% on interest exceeding ₹40,000 / ₹50,000) and cross-referencing Form 26AS.
  * Applying Section 24(b) (Home loan interest up to ₹2 Lakh), Section 80C (Principal up to ₹1.5 Lakh), and Section 80E (Education loan interest).

### Area 6: Conversational AI Copilot: The 11 Core Questions
* **Objective**: Answer the user's complete financial life questions authoritatively using verified data.
* **Core Capability**:
  * *"Where is all my money?"*
  * *"What is my true net worth today after factoring in my home loan?"*
  * *"How much interest am I earning from FDs versus paying on my loans?"*
  * *"Should I prepay ₹2 Lakh on my 8.4% home loan or invest it in an equity index fund?"*
  * *"How much capital gains tax will I owe if I sell my plot for ₹21 Lakh, and can I save it under Section 54EC?"*
  * *"What are my biggest financial leaks this quarter?"*
* **Grounding & Safety**: Answers are strictly generated from verified telemetry received via `GET /api/v1/internal/cfo/cfo-intelligence`. The AI **never invents hypothetical returns or assumes guaranteed equity profits**.

---

## 4. Security, Reliability & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Zero PII Leak to LLMs**: All personal identifying identifiers (PAN number, full name, property survey numbers) must be masked before prompt assembly.
* **Statutory Guidance Disclaimer**: All tax calculations, exemption simulations, and AI recommendations are for **informational and educational guidance only**, and do not constitute certified Chartered Accountancy or legal advice.

---

## 5. Suggested Implementation Order

1. **Step 1: Official Tax Rules Schema & Seed Data**: Tax rules hierarchy (`FY 2024-25`, `FY 2025-26`, `FY 2026-27`), database schema, and audit trail tables.
2. **Step 2: Deterministic Validation Engine**: Automated checks for dates, numerical bounds, conflict analysis, and schema assertions.
3. **Step 3: Core Tax & Regime Calculation Engine**: Slabs, surcharge, cess, rebate 87A, and Old vs. New comparison math.
4. **Step 4: Real Estate & Capital Markets Tax Rules**: Section 54/54EC logic, Section 111A/112A rates, and Section 194-IA TDS rules.
5. **Step 5: House Property, Deposits & Loan Relief**: Rental income standard 30% deduction, 80TTA/TTB, 194A TDS, and Section 24b relief.
6. **Step 6: Bank Statement Parser & Ingestion Feed**: Ingestion microservice feeding Vignesh's `POST /api/v1/internal/transactions/ingest`.
7. **Step 7: AI Financial Copilot & 11-Question Interaction**: PII sanitizer, telemetry consumer, prompt guardrails, and conversational interface.

---

## 6. Future Development Checklist

- [ ] Design database migrations for `versioned_tax_rules`, `tax_rule_audit_log`, `tax_profiles`, `tds_records`, and `capital_gains_records`.
- [ ] Implement deterministic validation engine with date, schema, and numerical invariant tests.
- [ ] Implement Section 54 and Section 54EC real estate capital gains exemption simulators.
- [ ] Implement Section 111A (20% STCG) and Section 112A (12.5% LTCG) calculators for equities, mutual funds, and IPOs.
- [ ] Implement Section 24(a) standard 30% deduction and Section 24(b) loan interest relief for rental income.
- [ ] Implement Section 80TTA, Section 80TTB, and Section 194A TDS reconciliation for bank deposits.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/real-estate-trades` for property tax calculations.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/cfo-intelligence` to ground the 11-question AI Copilot.
- [ ] Implement conversational Q&A handlers for real estate sales, loan prepayment, and asset allocation queries.
- [ ] Display prominent CA and financial adviser disclaimer across all tax and advisory views.
