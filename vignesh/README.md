# Vignesh — Personal CFO Domain (Finance, Wealth, Debt & Assets)

> **Owner**: Vignesh  
> **Domain**: Personal CFO Engine — Financial Foundation, Complete Financial Life Tracker, Balance Sheet, Real Estate, Investments, Debt Optimization & CFO Telemetry  
> **Status**: Architecture & Technical Blueprint Complete (No Production Code)

---

## 1. Executive Summary & Domain Scope

Vignesh owns the **Financial Foundation & Personal CFO Engine** of FinPilot. His objective is to construct the high-integrity financial ledger, multi-asset portfolio, real estate tracking engine, and debt optimization framework that empowers the user to answer the core financial questions:

$$\textbf{"Where is all my money?"} \quad \textbf{"What do I own?"} \quad \textbf{"What do I owe?"} \quad \textbf{"What should I do next?"}$$

Vignesh's engine models every asset class, liability, and cash flow stream into an interconnected financial graph, computes the **Unified Net Worth**, and feeds structured balance sheet telemetry to Nidhish's statutory tax engine and the **6-Pillar Personal CFO Recommendation Engine**.

---

## 2. Vignesh's Technical Architecture Documentation Index

The complete technical blueprint for Vignesh's domain is organized into dedicated architectural specifications:

| Specification Document | File Path | Focus & Core Content |
| :--- | :--- | :--- |
| **Financial Foundation** | [`financial-foundation.md`](./financial-foundation.md) | Account entity, double-entry transaction model, category hierarchies, budget envelopes, cash flow engine. |
| **Merchant Intelligence & Subscriptions** | [`merchant-subscriptions.md`](./merchant-subscriptions.md) | Raw narration cleaning, canonical normalization pipeline, brand logo fallback hierarchy, cadence heuristics. |
| **Bank Deposits (FD & RD)** | [`deposits.md`](./deposits.md) | FD/RD models, quarterly compounding math, accrued interest formulas, maturity countdown, tax handshakes. |
| **Investments & Wealth** | [`investments.md`](./investments.md) | Stocks, Mutual Funds, ETFs, IPO lifecycle, Bonds, Gold, lot-level FIFO tracking, user data vs. market feeds. |
| **Real Estate & Plots** | [`property.md`](./property.md) | Residential, commercial, plots/land, cost basis indexing, capital improvements, rental yields, linked mortgages. |
| **Loans & Debt Intelligence** | [`loans.md`](./loans.md) | 7 debt types, reducing-balance amortization schedules, "What If I Prepay?" simulator, interest savings math. |
| **Unified Net Worth** | [`net-worth.md`](./net-worth.md) | Solvency equation ($\text{Assets} - \text{Liabilities} - \text{Tax}$), transaction impact rules, historical snapshots. |
| **Goals & Health Metrics** | [`goals-and-health.md`](./goals-and-health.md) | 7 goal types, dynamic contribution calculators, emergency runway, debt-to-income, read-only reporting layer. |
| **Integration Contracts & Invariants** | [`integration-contracts.md`](./integration-contracts.md) | CFO data contract, statutory tax boundary (provides/consumes), data quality & duplicate handling invariants. |

---

## 3. Explicit Ownership Boundaries

### I OWN
* **Financial Foundation**: Account entities, Transaction ledger, Category hierarchies, Budget envelopes, Operating Cash Flow, and Upcoming Obligations calendar.
* **Merchant & Subscription Engine**: Raw string sanitization, canonical normalization, curated SVG brand logo resolver with category badge fallbacks, cadence detection heuristics, and price creep alerts.
* **Bank Deposits (FD & RD)**: Quarterly compounding engine, accrued interest calculations, maturity schedules, and reinvestment scenarios.
* **Investments & Wealth**: Lot-level trade logs, FIFO accounting, real-time market valuations, portfolio XIRR, IPO application/allotment lifecycle, Bonds, and Precious Metals.
* **Real Estate & Plots**: Documented cost basis (purchase price + stamp duty + verified improvements), market valuations, rental cash flows, and linked mortgages.
* **Loans & Liabilities**: 7 liability types, reducing-balance amortization engine, visual debt asymmetry cards, and "What If I Prepay?" scenario simulator.
* **Unified Net Worth**: Total solvency calculation ($\sum \text{Assets} - \sum \text{Liabilities} - \text{Tax Provision}$) and historical wealth progression.
* **Goals & Health**: Dynamic goal contribution calculators, emergency runway, debt-to-income ratio, and reporting synthesis.
* **Personal CFO Telemetry**: Compiling the structured balance sheet payload (`GET /api/v1/internal/cfo/cfo-intelligence`).

### I DO NOT OWN (Owned by Nidhish)
* **Official Tax Rules Update Engine**: Monitoring CBDT, FinMin, ITD gazettes, AI parsing, deterministic validation gate, and FY versioned rule repositories.
* **Statutory Tax Calculations**: All 5 income heads, tax slabs, surcharge, cess, Section 87A rebate, and Old vs. New Regime comparisons.
* **Capital Gains Taxation**: STCG/LTCG holding period classification, Section 111A/112A calculations, Section 54/54EC real estate exemptions, and Section 194-IA property TDS.
* **Deposit & Loan Tax Calculations**: Section 80TTA/80TTB deposit interest deductions, Section 194A TDS reconciliation, Section 24b home loan interest relief, and Section 80E education loan deductions.
* **Bank & Ingestion Pipelines**: Account Aggregator consent flows, bank statement PDF/CSV parsing workers.
* **Conversational AI Interface**: LLM prompt orchestration, RAG indexing, and conversational UI answering the 11 Core Questions.

---

## 4. The Statutory Tax Integration Boundary

```
+-------------------------------------------------------+
|             VIGNESH (FINANCE & ASSET CORE)            |
+-------------------------------------------------------+
|  WHAT VIGNESH PROVIDES TO NIDHISH:                    |
|  • Gross Income by category (Salary, Freelance, etc.) |
|  • Trade lot buy/sell executions with holding days    |
|  • Real estate acquisition costs, improvements & sale |
|  • Deposit interest earned & bank-reported TDS        |
|  • Loan interest paid & principal repaid              |
+---------------------------+---------------------------+
                            |
                            v
+-------------------------------------------------------+
|             NIDHISH (STATUTORY TAX CORE)              |
+-------------------------------------------------------+
|  WHAT NIDHISH CONSUMES & CALCULATES:                  |
|  • Applies Section 111A / 112A capital gains tax      |
|  • Computes Section 54 / 54EC real estate exemptions  |
|  • Applies Section 80TTA / 80TTB deposit deductions   |
|  • Deducts Section 24b interest & Section 80C principal|
|  • Reconciles Form 26AS / AIS / 194A TDS credits      |
|  • Compares Old vs New Tax Regimes                    |
+---------------------------+---------------------------+
                            |
                            v
+-------------------------------------------------------+
|             WHAT NIDHISH RETURNS TO VIGNESH:          |
|  • GET /ca/tax-summary:                               |
|    - Net tax liability due                            |
|    - Accrued tax provision (deducted from Net Worth)  |
|    - Advance tax payment schedule                     |
+-------------------------------------------------------+
```

---

## 5. Implementation Roadmap for Vignesh's Modules

When implementation begins, Vignesh's development will strictly follow this dependency-ordered 14-step sequence:

```
[Step 1: Domain Foundation] ────────► [Step 2: Accounts & Transactions]
                                                   │
                                                   ▼
[Step 4: Merchant Intelligence] ◄──── [Step 3: Income, Expenses, Categories]
       │
       ▼
[Step 5: Subscriptions & Upcoming Bills]
       │
       ▼
[Step 6: Bank Deposits (FD/RD)]
       │
       ▼
[Step 7: Investment Portfolio (Stocks/MFs/IPOs)]
       │
       ▼
[Step 8: Real Estate & Plot Investments]
       │
       ▼
[Step 9: Loans & Debt Amortization Engine]
       │
       ▼
[Step 10: Unified Net Worth Engine]
       │
       ▼
[Step 11: Financial Goals] ─────────► [Step 12: Financial Health Metrics]
                                                   │
                                                   ▼
[Step 14: CFO Data Contracts] ◄────── [Step 13: Reporting Layer]
```

### Step-by-Step Rationale:
1. **Step 1: Financial Domain Foundation**: Core data types, paise fixed-point math utilities, and error-handling base classes.
2. **Step 2: Account & Transaction Model**: Double-entry ledger state machine (`PENDING`, `CLEARED`, `RECONCILED`) and balance invariants.
3. **Step 3: Income, Expenses & Categories**: Hierarchical category tree, budget envelopes, and operating cash flow formulas.
4. **Step 4: Merchant Recognition**: Regex sanitizer, canonical alias tables, and local brand SVG resolver with fallback badges.
5. **Step 5: Subscriptions & Bills**: Periodic interval detection algorithms and the predictive Upcoming Payments card.
6. **Step 6: FD & RD Engines**: Quarterly compounding math, accrued interest accumulators, and maturity alert schedules.
7. **Step 7: Investment Portfolio**: Instrument registry, FIFO trade lot allocator, and IPO application/allotment manager.
8. **Step 8: Real Estate & Plots**: Documented cost basis ledgers, improvement trail vaults, and rental cash flow trackers.
9. **Step 9: Loans & Amortization**: Reducing-balance math, Principal vs. Interest split cards, and "What If I Prepay?" simulator.
10. **Step 10: Unified Net Worth Engine**: Aggregating all 9 asset classes, deducting liabilities, and deducting accrued tax provisions.
11. **Step 11: Financial Goals**: Dynamic monthly contribution calculators and milestone projection curves.
12. **Step 12: Financial Health Metrics**: Emergency fund runway, debt-to-income ratio, and liquid asset reserves.
13. **Step 13: Reporting Layer**: Read-only synthesis generating Cash Flow Statements, P&L summaries, and Net Worth statements.
14. **Step 14: CFO Data Contracts**: Exposing `GET /api/v1/internal/cfo/cfo-intelligence` and inter-domain tax telemetry endpoints.

---

## 6. Architecture & Implementation Checklist

- [x] Complete conceptual data models specified for all 10 foundational entities.
- [x] Merchant recognition and logo fallback hierarchy specified without external dependencies.
- [x] Subscription cadence detection algorithms and Upcoming Payments card designed.
- [x] FD and RD quarterly compounding formulas and maturity models documented.
- [x] Multi-asset investment holding models and FIFO lot-level tracking specified.
- [x] Real estate documented cost basis and improvement indexing models established.
- [x] Reducing-balance loan amortization math and "What If I Prepay?" simulator designed.
- [x] Unified Net Worth solvency equation and event impact rules defined.
- [x] Financial goals and health metrics defined (with composite score marked TBD).
- [x] Read-only reporting layer architecture specified without logic duplication.
- [x] Statutory tax integration boundary documented (Vignesh facts vs. Nidhish tax calculations).
- [x] CFO balance sheet telemetry contract (`GET /cfo-intelligence`) fully specified.
- [x] Implementation order established and validated against domain dependencies.
- [x] **Zero production or application code created or modified.**
