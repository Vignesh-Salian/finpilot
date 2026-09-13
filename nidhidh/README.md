# Nidhidh — Personal CA & Intelligence Domain (Tax, Sync & AI)

> **Owner**: Nidhidh  
> **Domain**: Personal CA Engine — Tax Computation, TDS, Capital Gains, Financial Sync & AI Assistant

---

## 1. Domain Overview & Mandate

Nidhidh owns the **Personal CA & Intelligence** architecture of FinPilot. His objective is to transform reactive, annual tax filing into proactive, automated year-round tax optimization, seamless authorized bank data synchronization, and intelligent AI-powered financial advisory.

---

## 2. Explicit Ownership Boundaries

### I OWN
* **Tax Management Engine**: Income tax computational logic across all 5 income heads (Salary, House Property, Capital Gains, Business/Profession, Other Sources).
* **TDS Tracking & Reconciliation**: Deductions at source tracking across employers, banks, and clients; cross-referencing with Form 26AS / AIS records.
* **Capital Gains Engine**: Automated Short-Term Capital Gains (STCG) and Long-Term Capital Gains (LTCG) computation with holding period logic, indexation, grandfathering (Jan 31, 2018), and Section 112A exemption caps.
* **Tax Estimation & Advance Tax Projections**: Quarterly advance tax liability projections (June 15, Sept 15, Dec 15, Mar 15) and penalty interest forecasting (Sections 234B & 234C).
* **Tax-Saving Analysis & Optimizer**: Proactive identification of unutilized tax exemptions and deductions (Section 80C, 80D, 80CCD, 80G, HRA) before fiscal year-end.
* **Tax-Regime Comparison Engine**: Side-by-side analytical comparison between Old and New Tax Regimes customized to the user's specific deduction profile.
* **Financial-Data Integrations**: Ingestion pipelines for authorized Account Aggregators (AA), Open Banking APIs, and bank statement parsers (PDF/Excel/CSV).
* **AI Financial Assistant**: Conversational copilot powered by LLMs with contextual RAG grounding, prompt safety guardrails, and financial knowledge base.
* **Notifications & Compliance Alerts**: Event-driven and scheduled alert pipeline for tax deadlines, budget overruns, and unusual transactions.
* **Security-Related Integration Infrastructure**: Encryption vault for sync tokens, PII scrubbing before LLM queries, and security audit trails.

### I DO NOT OWN (Owned by Vignesh)
* **Core Financial Ledger**: Double-entry ledger state, manual transaction CRUD, and account balance reconciliation.
* **Categories & Rule Engine**: Category hierarchical taxonomy, rule definitions, and budget allocations.
* **Cash Flow & Expense Tracking**: Daily spending envelopes, rollover calculations, and merchant tagging.
* **Investment Portfolio Tracking**: Tracking real-time asset allocations, stock/MF holding quantities, portfolio XIRR, and current valuations.
* **Net Worth Computation**: Consolidating asset balances vs. liability debts into historical net worth snapshots.
* **Financial Goals**: Goal timelines, target amounts, and monthly SIP contribution planning.

### I DEPEND ON (What Nidhidh Needs from Vignesh)
* **Gross Income Data (`GET /api/v1/internal/cfo/income-summary`)**: Vignesh provides gross salary, dividend, and other source records needed to calculate gross total income.
* **Investment Trade Lots (`GET /api/v1/internal/cfo/investment-trades`)**: Vignesh provides buy/sell transaction pairs, asset classes, and dates needed to calculate capital gains.
* **Deductible Expense Candidates (`GET /api/v1/internal/cfo/deductible-expenses`)**: Vignesh provides transactions flagged as potential tax deductions (insurance premiums, tuition fees, donations).
* **Aggregated Financial Context (`GET /api/v1/internal/cfo/user-context`)**: Vignesh provides net worth, cash flow metrics, and budget statuses to ground the AI Assistant's answers.

### I PROVIDE (What Nidhidh Provides to Vignesh)
* **Standardized Ingestion Feed (`POST /api/v1/internal/transactions/ingest`)**: Nidhidh parses bank statements / sync streams and feeds standardized transaction records into Vignesh's ledger.
* **Accrued Tax Provisions (`GET /api/v1/internal/ca/tax-summary`)**: Nidhidh exposes estimated accrued tax liability so Vignesh can calculate post-tax net worth and cash flow projections.
* **Notification Webhook (`POST /api/v1/internal/notifications/trigger`)**: Nidhidh provides an endpoint for Vignesh's budget and goal engines to dispatch user alerts.

---

## 3. Detailed Functional Areas

### Area 1: Tax Management Engine
* **Objective**: Calculate exact taxable income and tax liability based on current statutory tax laws.
* **Responsibilities**: Multi-slab income tax calculation, surcharge, health & education cess (4%), Section 87A rebate rules, and fiscal calendar management.
* **Expected Deliverables**: Tax computation service, tax profile API, tax summary views.
* **Dependencies**: Income summary from Vignesh.
* **APIs Provided**: `GET /api/v1/ca/tax-profile`, `POST /api/v1/ca/tax-profile`, `GET /api/v1/internal/ca/tax-summary`.
* **Testing Requirements**: 100% calculation parity against official government income tax test cases.
* **Security**: Enforce tenant isolation; sanitize inputs to avoid computational injection.

### Area 2: TDS Tracking & Form 26AS/AIS Reconciliation
* **Objective**: Reconcile tax deducted at source with government records to avoid mismatches.
* **Responsibilities**: Ingest Form 16/16A/26AS/AIS data, match deductor TAN against reported gross income, alert on uncredited TDS.
* **Expected Deliverables**: TDS tracking table, mismatch detection report, quarterly reconciliation view.
* **Dependencies**: Income records from Vignesh; user-provided tax credit statements.
* **APIs Provided**: `GET /api/v1/ca/tds-records`, `POST /api/v1/ca/tds-records/upload`.
* **Testing Requirements**: Verification against diverse Form 26AS text/JSON formats.
* **Security**: PAN numbers masked in logs and encrypted at rest.

### Area 3: Capital Gains Engine
* **Objective**: Compute Short-Term and Long-Term Capital Gains across diverse asset classes.
* **Responsibilities**: Classify holding periods (Equities vs. Debt vs. Real Estate), apply grandfathering fair market values (Jan 31, 2018), compute Section 112A exemption limits (e.g. ₹1 Lakh / ₹1.25 Lakh threshold), and calculate STCG/LTCG tax.
* **Expected Deliverables**: Capital gains tax computation engine, trade tax report generator.
* **Dependencies**: Realized trades provided by Vignesh (`GET /api/v1/internal/cfo/investment-trades`).
* **APIs Provided**: `GET /api/v1/ca/capital-gains/summary`.
* **Testing Requirements**: Test cases covering stock splits, bonus shares, and multi-lot FIFO/LIFO matching.
* **Security**: Financial trade data encrypted at rest.

### Area 4: Tax Estimation & Advance Tax Projections
* **Objective**: Eliminate last-minute tax shocks and prevent Section 234B/234C interest penalties.
* **Responsibilities**: Project full-year income, calculate quarterly advance tax installment obligations (June 15 - 15%, Sept 15 - 45%, Dec 15 - 75%, Mar 15 - 100%), compute accrued interest penalties.
* **Expected Deliverables**: Advance tax projection dashboard, quarterly schedule reminders.
* **Dependencies**: Vignesh's income projections and current TDS data.
* **APIs Provided**: `GET /api/v1/ca/advance-tax/projections`.
* **Testing Requirements**: Accurate interest penalty calculations based on statutory penalty rates (1% per month).
* **Security**: Projections stored with strict user tenancy.

### Area 5: Tax-Saving Analysis & Optimization
* **Objective**: Provide proactive, algorithmic suggestions to minimize legitimate tax liability.
* **Responsibilities**: Analyze unutilized headroom under Section 80C (PPF, ELSS, EPF), Section 80D (health insurance), Section 80CCD(1B) (NPS), and Section 80G; suggest actionable savings before fiscal year-end.
* **Expected Deliverables**: Optimization engine, tax-saving opportunity cards on UI.
* **Dependencies**: Deductible expenses from Vignesh.
* **APIs Provided**: `GET /api/v1/ca/tax-savings/recommendations`.
* **Testing Requirements**: Ensure recommendations never exceed statutory section ceilings.
* **Security & Disclaimer**: Must include prominent CA guidance disclaimer.

### Area 6: Tax-Regime Comparison (Old vs. New)
* **Objective**: Provide mathematically rigorous comparison between Old and New Tax Regimes.
* **Responsibilities**: Simulate net tax liability under both regimes factoring in user's specific deductions (HRA, 80C, 80D, standard deduction) and determine the exact break-even point.
* **Expected Deliverables**: Side-by-side regime comparison simulator, break-even visual chart.
* **Dependencies**: User deductions profile and Vignesh's gross income data.
* **APIs Provided**: `GET /api/v1/ca/tax-regime/compare`.
* **Testing Requirements**: Edge case verification where deductions equal the break-even threshold.
* **Security**: Client-side or isolated backend simulation.

### Area 7: Financial-Data Integrations (Bank & Statement Sync)
* **Objective**: Seamlessly ingest financial transactions from authorized external institutions.
* **Responsibilities**: Integration with authorized Account Aggregator (AA) frameworks, bank statement parsers (PDF, Excel, CSV), transaction deduplication (hash generation), pushing standardized data to Vignesh's ledger.
* **Expected Deliverables**: Statement parser workers, AA webhook listeners, sync status monitor.
* **Dependencies**: None for ingestion; invokes Vignesh's `POST /api/v1/internal/transactions/ingest`.
* **APIs Provided**: `POST /api/v1/ca/sync/upload-statement`, `GET /api/v1/ca/sync/status`.
* **Testing Requirements**: Robust parsing across top 10 retail banks; password-protected PDF handling.
* **Security**: Zero retention of statement files after parsing; NO banking passwords or PINs stored.

### Area 8: AI Financial Assistant
* **Objective**: Offer a natural language copilot for personal finance and tax inquiries.
* **Responsibilities**: Intent classification, RAG retrieval over user context, prompt engineering with strict financial safety guardrails, conversational state management.
* **Expected Deliverables**: AI chat service, prompt templates, conversational UI drawer.
* **Dependencies**: Context endpoint from Vignesh (`GET /api/v1/internal/cfo/user-context`).
* **APIs Provided**: `POST /api/v1/ca/ai/chat`, `GET /api/v1/ca/ai/conversations`.
* **Testing Requirements**: Adversarial prompt injection tests; hallucination benchmark against tax facts.
* **Security**: Mandatory PII scrubbing (no names, PANs, account numbers sent to LLMs).

### Area 9: Notifications & Alerts
* **Objective**: Deliver timely, multi-channel alerts for compliance and financial discipline.
* **Responsibilities**: Cron scheduler for advance tax deadlines, ITR filing dates, budget breach triggers, unusual transaction detection.
* **Expected Deliverables**: Notification dispatcher microservice (in-app, email, push).
* **Dependencies**: Triggered by internal cron and Vignesh's budget events.
* **APIs Provided**: `POST /api/v1/internal/notifications/trigger`, `GET /api/v1/ca/notifications`.
* **Testing Requirements**: Rate limiting and anti-spam verification for user notifications.
* **Security**: Opt-out preferences respected; notification payloads sanitized.

---

## 4. Security, Compliance & Disclaimer Mandate

* **NEVER STORE SENSITIVE CREDENTIALS**: FinPilot must never request, handle, or store UPI PINs, ATM PINs, card CVVs, OTPs, or banking passwords.
* **Authorized Read-Only Integrations**: All banking and financial sync integrations must strictly utilize authorized, consent-based read-only protocols.
* **Statutory Guidance Disclaimer**:
  > All tax calculations, regime comparisons, and recommendations provided by FinPilot are for **informational and educational financial guidance only**, and do not constitute certified Chartered Accountancy or legal advice. Users must consult a qualified tax professional for statutory tax filings.
* **Zero PII in AI Prompts**: Before sending user context to third-party LLMs, all identifying numbers (PAN, account numbers, personal names) must be anonymized or masked.

---

## 5. Suggested Implementation Order

1. **Step 1: Database Schemas & Tax Core Engine**: Tax profiles, deductions, multi-slab tax calculators, and regime comparison math.
2. **Step 2: Bank Statement Ingestion & Deduplication**: PDF/CSV parser, transaction standardizer, calling Vignesh's Ingestion API.
3. **Step 3: TDS & Capital Gains Calculators**: TDS reconciliation, STCG/LTCG holding period algorithms, Section 112A rules.
4. **Step 4: Advance Tax & Tax Optimizer**: Quarterly tax calendar, penalty calculations, Section 80C/80D gap analyzer.
5. **Step 5: Notifications & Webhook Dispatcher**: Cron scheduler for tax milestones and alert delivery pipeline.
6. **Step 6: AI Financial Assistant**: PII sanitizer, context retriever, prompt guardrails, and conversational interface.

---

## 6. Future Development Checklist

- [ ] Define database migrations for TaxProfiles, TaxDeductions, TDSRecords, CapitalGainsRecords, and SyncConnections.
- [ ] Implement deterministic Indian Income Tax calculation engine (Old vs. New Regime).
- [ ] Implement capital gains logic with Section 112A threshold and Jan 31, 2018 grandfathering rules.
- [ ] Implement PDF bank statement parser with password handling and deduplication.
- [ ] Integrate transaction push with Vignesh's `POST /api/v1/internal/transactions/ingest`.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/income-summary` for gross total income calculation.
- [ ] Consume Vignesh's `GET /api/v1/internal/cfo/investment-trades` for capital gains processing.
- [ ] Implement quarterly advance tax reminder scheduler and penalty interest estimator.
- [ ] Build PII anonymization layer for AI prompt grounding.
- [ ] Implement AI Chat API with financial safety guardrails and disclaimer banner.
