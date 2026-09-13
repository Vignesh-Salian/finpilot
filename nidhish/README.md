# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish  
> **Domain**: Personal CA Engine — Tax Computation, Property Taxes, Capital Gains, Official Tax Rules & AI Copilot

---

## 1. Domain Overview & Mandate

Nidhish owns the **Personal CA, Tax Intelligence & Conversational AI Copilot** architecture of FinPilot. His objective is to construct a proactive, verified statutory tax operating system and conversational AI assistant that:
* Maintains its tax knowledge base up to date using **official government sources only**.
* Accurately computes **Real Estate & Property Taxation** (Long-term gains, indexation, Section 54/54EC capital gains exemptions, and Section 194-IA TDS on property transactions).
* Computes **Capital Markets Taxation** (Stocks, Mutual Funds, and IPO listing gains under Sections 111A and 112A).
* Accurately models **Income from House Property** (Rental income, municipal tax deduction, 30% statutory standard deduction under Section 24a, and home loan interest under Section 24b).
* Orchestrates the **Conversational AI Copilot** answering the **11 Foundational Financial Questions** using Vignesh's verified balance sheet telemetry.

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Official Tax Rules Update Engine**: Source monitoring design, official gazette/circular retrieval, AI parsing with deterministic validation, and automated rule activation pipelines.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) preserving historical calculation integrity.
* **Tax Management & Calculation Core**: Core computation across all 5 income heads, tax slabs, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **Real Estate Capital Gains Engine**: Property/plot sale tax calculations, holding period classification, and statutory exemption compliance under Section 54 (reinvestment in house) and Section 54EC (capital gain bonds).
* **Rental Income & House Property Tax Engine**: Standard 30% statutory deduction under Section 24(a), municipal taxes deduction, and home loan interest relief under Section 24(b).
* **Capital Gains Engine (Equities, MFs, IPOs)**: Automated STCG (@ 20%) and LTCG (@ 12.5% above ₹1.25L threshold) computation on listed shares, mutual funds, and IPO listing gains.
* **Deposit Interest & Loan Tax Relief**: Section 80TTA/80TTB interest deductions, Section 194A TDS on FDs, Section 80C principal deductions, and Section 80E education loan relief.
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV) with duplicate detection.
* **Conversational AI Copilot (11 Questions)**: Natural language copilot grounded in Vignesh's balance sheet telemetry (Real Estate, Stocks, FDs, Loans, Net Worth, Cash Flow) answering complex user queries with strict compliance boundaries.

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

### I PROVIDE (What Nidhish Provides to Vignesh)
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Exposes accrued tax liability, TDS credits, and net tax payable so Vignesh can calculate post-tax net worth and cash flow projections.
* **Real Estate & Investment Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Simulates exact capital gains tax and Section 54/54EC exemption requirements before a user confirms a property or stock sale.
* **Deposit & Loan Tax Deductions (`GET /api/v1/internal/ca/tax-deductions/loans-deposits`)**: Exposes computed tax savings from Section 24(b), Section 80C, Section 80E, and Section 80TTA/TTB.
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Pushes external transaction feeds to Vignesh's ledger for merchant normalization.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Exposes active tax rule versions and governing law citations for attribution badges.

---

## 3. Detailed Functional Areas: Real Estate, Capital Gains & AI Copilot

### Area 1: Real Estate & Property Taxation
* **Objective**: Compute capital gains on land/property sales and apply statutory exemptions.
* **Responsibilities**:
  * Calculating Short-Term vs. Long-Term Capital Gains on real estate.
  * Factoring in indexed cost of acquisition and capital improvement expenses.
  * Simulating Section 54 capital gains relief (reinvesting in a residential house within statutory timelines).
  * Simulating Section 54EC capital gains relief (reinvesting up to ₹50 Lakh in approved infrastructure bonds like NHAI/REC).
  * Accounting for Section 194-IA TDS (1% deducted by buyer on property transactions $\ge$ ₹50 Lakh).

### Area 2: Capital Markets & IPO Listing Gains Tax
* **Objective**: Accurately calculate tax liabilities on equity trades, mutual funds, and IPO allotments.
* **Responsibilities**:
  * Applying Section 111A STCG (20% on listed shares/equity funds held $< 12$ months, including IPO listing day flips).
  * Applying Section 112A LTCG (12.5% on gains exceeding ₹1,25,000 threshold for assets held $\ge 12$ months).
  * Factoring in grandfathering clauses for holdings acquired prior to Jan 31, 2018.

### Area 3: Rental Income & House Property Tax Engine
* **Objective**: Compute taxable income from rented residential and commercial properties.
* **Responsibilities**:
  * Ingesting gross rental income from Vignesh.
  * Deducting municipal property taxes paid.
  * Applying standard statutory 30% deduction under Section 24(a) for repairs/maintenance.
  * Applying Section 24(b) interest deduction on linked home loans.

### Area 4: Conversational AI Copilot: The 11 Core Questions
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

1. **Step 1: Real Estate & Capital Markets Tax Rules**: Section 54/54EC logic, Section 111A/112A rates, and Section 194-IA TDS rules.
2. **Step 2: House Property Tax Engine**: Rental income standard 30% deduction and municipal tax relief.
3. **Step 3: AI Copilot Telemetry Consumer**: Ingesting Vignesh's `cfo-intelligence` payload.
4. **Step 4: 11-Question Conversational Handlers**: Implementing grounded prompt templates with strict safety guardrails.

---

## 6. Future Development Checklist

- [ ] Implement Section 54 and Section 54EC real estate capital gains exemption simulators.
- [ ] Implement Section 111A (20% STCG) and Section 112A (12.5% LTCG) calculators for equities, mutual funds, and IPOs.
- [ ] Implement Section 24(a) standard 30% deduction for rental income.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/real-estate-trades` for property tax calculations.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/cfo-intelligence` to ground the 11-question AI Copilot.
- [ ] Implement conversational Q&A handlers for real estate sales, loan prepayment, and asset allocation queries.
- [ ] Display prominent CA and financial adviser disclaimer across all tax and advisory views.
