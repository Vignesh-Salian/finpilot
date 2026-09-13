# Vignesh Phase 1 — Unified Net Worth Engine Architecture

> **Domain**: Vignesh (Personal CFO & Net Worth Engine)  
> **Scope**: Mathematical Solvency, Multi-Asset Aggregation, Liabilities Summation, Historical Snapshots, Wealth Velocity  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. The Solvency Equation

The Unified Net Worth Engine represents the ultimate balance sheet metric of FinPilot:

$$\textbf{Unified Net Worth} = \sum_{i=1}^{M} \textbf{Asset}_i - \left( \sum_{j=1}^{N} \textbf{Liability}_j + \textbf{Accrued Tax Provision} \right)$$

Where:
* $\textbf{Asset}_i$ represents all positive economic value owned across 9 asset classes.
* $\textbf{Liability}_j$ represents all debts owed across 7 liability categories.
* $\textbf{Accrued Tax Provision}$ is the estimated unpaid tax obligation calculated by Nidhish's Tax Engine.

---

## 2. Asset & Liability Composition Matrix

```text
+---------------------------------------------------------------------------------------------------+
|                                  UNIFIED NET WORTH ENGINE MATRIX                                  |
+---------------------------------------------------------------------------------------------------+
|  ASSETS (WHAT YOU OWN)                                            LIABILITIES (WHAT YOU OWE)      |
|  1. Liquid Cash & Bank Savings                                    1. Home Loans (Mortgages)       |
|  2. Fixed Deposits (Principal + Accrued Int)                      2. Personal Loans               |
|  3. Recurring Deposits (Paid + Accrued Int)                       3. Vehicle Loans                |
|  4. Stocks & Equities (Mark-to-market CMP)                        4. Education Loans              |
|  5. Mutual Funds & ETFs (Latest NAV)                              5. Gold Loans                   |
|  6. IPO Allotments (Blocked capital / CMP)                        6. Business Loans               |
|  7. Bonds & G-Secs (Face value / Market price)                    7. Credit Card Statement Debt   |
|  8. Precious Metals (Gold spot valuation)                                                         |
|  9. Real Estate & Plots (Estimated market value)                  PROVISIONS                      |
|  10. Retirement Assets (EPF, PPF, NPS)                            8. Accrued Statutory Tax Due    |
+---------------------------------------------------------------------------------------------------+
```

---

## 3. How Financial Events Impact Net Worth

To prevent erroneous double-counting, FinPilot categorizes events based on their true balance sheet impact:

1. **Pure Transfers (Zero Net Worth Change)**:
   * Transfer ₹50,000 from Savings to Fixed Deposit: Cash decreases by ₹50k, Deposits increase by ₹50k $\rightarrow \Delta \text{Net Worth} = 0$.
   * Buy ₹1,00,000 of Mutual Funds from Bank: Cash decreases by ₹1L, Investments increase by ₹1L $\rightarrow \Delta \text{Net Worth} = 0$.
2. **Income Events (Positive Net Worth Change)**:
   * Salary credit of ₹1,50,000: Cash increases by ₹1.5L $\rightarrow \Delta \text{Net Worth} = +₹1,50,000$.
3. **Consumption / Expenses (Negative Net Worth Change)**:
   * Pay restaurant bill ₹3,000: Cash decreases by ₹3k $\rightarrow \Delta \text{Net Worth} = -₹3,000$.
4. **Debt Repayment (Split Impact)**:
   * Pay ₹40,000 Home Loan EMI (₹15,000 Principal + ₹25,000 Interest):
     * Cash decreases by ₹40,000.
     * Liabilities decrease by ₹15,000 (Principal).
     * Interest paid (₹25,000) is an expense.
     * Net impact: $\Delta \text{Net Worth} = -₹25,000$ (only the interest paid reduces net worth).
5. **Asset Valuation Adjustments (Market Driven)**:
   * Stocks gain ₹20,000 in market value: Unrealized gain $\rightarrow \Delta \text{Net Worth} = +₹20,000$.

---

## 4. Historical Snapshots & Wealth Trajectory

* `snapshot_id` (UUID): Unique historical record.
* `user_id` (UUID): Owner identifier.
* `snapshot_date` (Date): Snapshot date (recorded daily/weekly/monthly).
* `total_assets_paise` (BigInt): Sum of all assets on snapshot date.
* `total_liabilities_paise` (BigInt): Sum of all liabilities on snapshot date.
* `net_worth_paise` (BigInt): `total_assets_paise - total_liabilities_paise`.
* `liquid_assets_paise` (BigInt): Bank accounts, liquid MFs, cash.
* `growth_since_last_month_paise` (BigInt): Month-over-month wealth delta.
* `wealth_velocity_paise_per_month` (BigInt): Rolling 3-month average net savings + capital appreciation.

---

## 5. Vignesh's Ownership Boundaries

* **I OWN**:
  * The Net Worth calculation engine, asset class summators, liability aggregators, historical snapshots, and wealth trajectory graphs.
* **I DO NOT OWN**:
  * Accrued tax liability computations (Owned by Nidhish).
* **I DEPEND ON**:
  * Asset valuations from Vignesh's own asset modules.
  * Liability balances from Vignesh's own debt modules.
  * Accrued tax liability from Nidhish (`GET /api/v1/internal/ca/tax-summary`).
* **I PROVIDE**:
  * Solvency and Net Worth telemetry to the Personal CFO layer and Nidhish's AI Copilot (`GET /api/v1/internal/cfo/cfo-intelligence`).
