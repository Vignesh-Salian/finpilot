# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish  
> **Domain**: Personal CA Engine — Tax Computation, Official Tax Rules Update Engine, TDS, Loan Relief, Bank Sync & AI Copilot

---

## 1. Domain Overview & Mandate

Nidhish owns the **Personal CA, Tax Intelligence & AI Copilot** architecture of FinPilot. His mandate is to construct a proactive, verified statutory tax operating system and conversational assistant that:
* Maintains its tax knowledge base up to date using **official government sources only**.
* Accurately factors in **Bank Deposits (FD/RD) Interest** (Section 80TTA/80TTB and Section 194A TDS).
* Accurately computes **Loan Tax Relief** (Section 24b Home Loan Interest, Section 80C Principal Repayment, and Section 80E Education Loan Interest).
* Orchestrates the **Conversational AI Assistant** grounded in Vignesh's full balance sheet (Income, Expenses, Deposits, Loans, Investments, Goals).
* Delivers the **6-Category Personal CFO Recommendations** with clear distinctions between calculations, financial education, and statutory CA advice.

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Official Tax Rules Update Engine**: Source monitoring design, official gazette/circular retrieval, AI parsing with deterministic validation, and automated rule activation pipelines.
* **Tax Rules Architecture & Versioning**: Versioned tax rule repositories by Financial Year (FY 2024-25, FY 2025-26, etc.) preserving historical calculation integrity.
* **Tax Management & Calculation Core**: Core computation across all 5 income heads, tax slabs, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **Deposit Interest Tax Engine**: Computing taxable interest from FDs and RDs, applying Section 80TTA (up to ₹10,000 for non-seniors) and Section 80TTB (up to ₹50,000 for senior citizens), and reconciling Section 194A TDS credits against Form 26AS/AIS.
* **Loan Tax Relief Engine**: Calculating statutory deductions under Section 24(b) (Home loan interest deduction up to ₹2,00,000 under Old Regime), Section 80C (Home loan principal repayment up to ₹1,50,000), and Section 80E (Education loan interest without monetary cap).
* **Capital Gains Engine**: Automated Short-Term (STCG) and Long-Term (LTCG) capital gains calculation factoring in holding periods, indexation, grandfathering (Jan 31, 2018), and Section 112A exemptions.
* **Tax Estimation & Advance Tax Projections**: Quarterly advance tax installment calculations (June 15, Sept 15, Dec 15, Mar 15) and interest penalty forecasting (Sections 234B & 234C).
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV) with duplicate detection.
* **Conversational AI Financial Assistant**: Natural language copilot grounded in Vignesh's balance sheet telemetry (FDs, Loans, Net Worth, Cash Flow) answering complex user queries with strict compliance boundaries.
* **Tax Change Notifications & Alerts**: Multi-channel alert dispatcher for upcoming tax deadlines, advance tax schedules, and proactive user notifications when new official tax rules alter liabilities.

### I DO NOT OWN (Owned by Vignesh)
* **Fixed Deposit & Recurring Deposit Management**: Principal tracking, quarterly compounding math, accrued interest calculations, and maturity alert schedules.
* **Loan & Debt Management**: Tracking loan balances, fixed vs. floating rates, EMI processing, and amortization schedules.
* **Visual Debt Breakdown**: Visualizing the split between Principal (equity building) and Interest (lender expense).
* **"What If I Prepay?" Prepayment Simulator**: Mathematical scenario modeling comparing loan prepayment vs. equity investing.
* **Unified Net Worth Engine**: Consolidating Total Assets minus Total Liabilities.
* **Personal CFO Recommendations Rules Engine**: Algorithmic rules analyzing cash surplus and loan-vs-deposit interest deltas.
* **Intelligent Merchant Recognition & Logo Engine**: Canonical merchant name resolution and brand logo resolution.
* **Core Financial Ledger & Categories**: Double-entry ledger state, category taxonomy, and envelope budgets.

### I DEPEND ON (What Nidhish Needs from Vignesh)
* **Deposit Interest Telemetry (`GET /api/v1/internal/cfo/deposits-interest`)**: Accrued and credited FD/RD interest amounts for taxable income computation and Section 194A TDS reconciliation.
* **Loan Repayment & Interest Telemetry (`GET /api/v1/internal/cfo/loans-tax-data`)**: Exact home loan interest paid (Section 24b), principal repaid (Section 80C), and education loan interest (Section 80E).
* **Balance Sheet & Recommendations Telemetry (`GET /api/v1/internal/cfo/cfo-intelligence`)**: Complete balance sheet state, upcoming payments, debt prepayment scenarios, and 6-pillar recommendations to ground the conversational AI Copilot.
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Detailed gross salary, bonuses, freelance earnings, dividend distributions, and interest credits.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Transactions tagged as eligible for statutory deductions.
* **Investment Trade Lots (`GET /api/v1/internal/cfo/investment-trades`)**: Realized trade records from recognized brokers (Zerodha, Groww).

### I PROVIDE (What Nidhish Provides to Vignesh)
* **Tax Calculation Results (`GET /api/v1/internal/ca/tax-summary`)**: Exposes accrued tax liability, TDS credits, and net tax payable so Vignesh can calculate post-tax net worth and cash flow projections.
* **Deposit & Loan Tax Deductions (`GET /api/v1/internal/ca/tax-deductions/loans-deposits`)**: Exposes computed tax savings from Section 24(b), Section 80C, Section 80E, and Section 80TTA/TTB to display on loan and deposit dashboards.
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Pushes external transaction feeds to Vignesh's ledger for merchant normalization.
* **Tax Rule Status (`GET /api/v1/internal/ca/tax-rules/status`)**: Exposes active tax rule versions and governing law citations for attribution badges.
* **Tax Impact Analysis (`POST /api/v1/internal/ca/simulate-impact`)**: Simulates tax liability before investment sales.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Multi-channel notification delivery for budget breaches and maturity alerts.

---

## 3. Detailed Functional Areas: Deposits, Loans & AI Copilot

### Area 1: Deposit Interest Tax & TDS Reconciliation
* **Objective**: Automatically compute tax liabilities on interest income and reconcile TDS credits.
* **Responsibilities**:
  * Ingesting FD/RD interest telemetry from Vignesh.
  * Applying Section 80TTA deduction (up to ₹10,000 on savings interest for non-seniors).
  * Applying Section 80TTB deduction (up to ₹50,000 on all deposit interest for senior citizens).
  * Estimating Section 194A TDS (10% on interest exceeding ₹40,000 / ₹50,000) and cross-referencing against Form 26AS/AIS.

### Area 2: Loan Tax Relief Calculation Engine
* **Objective**: Compute statutory tax relief for qualifying loans under the Old Tax Regime.
* **Responsibilities**:
  * Ingesting home loan interest from Vignesh; applying Section 24(b) cap (maximum ₹2,00,000 for self-occupied property).
  * Ingesting home loan principal repaid; applying Section 80C cap (within overall ₹1,50,000 basket).
  * Ingesting education loan interest; applying Section 80E deduction (no upper limit for up to 8 assessment years).
  * Highlighting loan deduction benefits during Old vs. New Regime comparisons.

### Area 3: Conversational AI Copilot (Personal CFO + CA)
* **Objective**: Answer complex cross-domain financial questions authoritatively using actual user data.
* **Core Capabilities**:
  * *"Where is my money going each month between investments and loan interest?"*
  * *"How much interest will I earn from my FDs this year, and will TDS be deducted?"*
  * *"Should I prepay my loan or invest the extra money?"*
  * *"What is my exact principal vs. interest breakdown for the home loan this month?"*
  * *"What should I do with my ₹3,00,000 FD maturing next month?"*
  * *"What are my biggest financial leaks?"*
* **Grounding & Safety**: Answers are strictly generated from verified telemetry received via `GET /api/v1/internal/cfo/cfo-intelligence`. The AI **never invents hypothetical returns or assumes guaranteed equity profits**.

---

## 4. Security, Reliability & Compliance Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Zero PII Leak to LLMs**: All personal identifying identifiers (PAN number, full name, bank account numbers) must be masked before prompt assembly.
* **Statutory Guidance Disclaimer**:
  > All tax calculations, loan relief estimates, and AI recommendations provided by FinPilot are for **informational, educational, and planning guidance only**, and do not constitute certified Chartered Accountancy, legal advice, or registered investment advisory. Users must consult a qualified professional for statutory filings and binding decisions.

---

## 5. Suggested Implementation Order

1. **Step 1: Deposit Interest Tax & Section 194A TDS Module**: Section 80TTA/80TTB logic and 26AS matching.
2. **Step 2: Loan Tax Relief Module**: Section 24(b), Section 80C principal, and Section 80E education loan calculations.
3. **Step 3: Regime Comparison Integration**: Factoring loan deductions and deposit interest into the Old vs. New Regime simulator.
4. **Step 4: AI Financial Copilot Telemetry Consumer**: Ingesting Vignesh's `cfo-intelligence` payload.
5. **Step 5: Conversational Q&A Handlers**: Building prompt templates with guardrails for loan prepayment, FD maturity, and net worth queries.

---

## 6. Future Development Checklist

- [ ] Implement Section 80TTA and Section 80TTB interest deduction algorithms.
- [ ] Implement Section 194A TDS estimation and Form 26AS reconciliation for bank deposits.
- [ ] Implement Section 24(b) home loan interest deduction rules (₹2 Lakh cap).
- [ ] Implement Section 80E education loan interest deduction tracking.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/deposits-interest`.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/loans-tax-data`.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/cfo-intelligence` to ground AI conversational answers.
- [ ] Implement AI Copilot response handlers for loan prepayment, FD maturity, and financial leak queries.
- [ ] Display prominent CA and financial adviser disclaimer on all AI recommendations.
