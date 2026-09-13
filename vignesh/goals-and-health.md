# Vignesh Phase 1 — Financial Goals & Health Metrics Architecture

> **Domain**: Vignesh (Personal CFO & Financial Health)  
> **Scope**: Financial Goals, Milestone Tracking, Health Metrics (Emergency Runway, Debt-to-Income, Savings Rate), Reporting Layer  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Financial Goals & Milestone Engine

Goals bridge the gap between static balance sheets and purposeful wealth creation. FinPilot supports goal tracking linked to dedicated or virtual asset allocations.

### A. Supported Goal Types
* **Emergency Fund**: 3-6 months of essential living expenses kept in high-liquidity accounts.
* **House Down Payment**: Target capital for property acquisition by a specific year.
* **Vehicle Purchase**: Debt-free or low-loan car/bike purchase corpus.
* **Child Higher Education**: Long-term inflation-adjusted education fund.
* **Retirement Corpus**: Financial independence target based on the 25x/30x annual expenditure rule.
* **Travel / Vacation**: Short-term recurring lifestyle fund.
* **Custom Milestone**: Any user-defined target with custom deadline.

### B. Conceptual Goal Entity Model
* `goal_id` (UUID): Unique goal record.
* `user_id` (UUID): Owner identifier.
* `goal_name` (String): e.g., "Emergency Fund 6 Months", "Down Payment Whitefield Apt".
* `goal_type` (Enum): `EMERGENCY_FUND`, `HOUSE_DOWNPAYMENT`, `VEHICLE`, `EDUCATION`, `RETIREMENT`, `TRAVEL`, `CUSTOM`.
* `target_amount_paise` (BigInt): Desired capital in paise.
* `current_allocated_paise` (BigInt): Sum of linked assets or virtual ledger allocations.
* `target_date` (Date): Planned milestone date.
* `priority` (Enum): `ESSENTIAL`, `IMPORTANT`, `DISCRETIONARY`.
* `monthly_contribution_required_paise` (BigInt): Dynamic required SIP amount:
  $$\text{Required Monthly Contribution} = \frac{\text{Target Amount} - \text{Current Allocated}}{\text{Remaining Months}}$$
* `status` (Enum): `IN_PROGRESS`, `ON_TRACK`, `OFF_TRACK`, `ACHIEVED`.
* `linked_account_or_asset_ids` (Array of UUIDs): Specific FDs, mutual funds, or savings accounts tagged to this goal.
* `created_at`, `updated_at` (Timestamp).

---

## 2. Financial Health Metrics Engine

FinPilot calculates objective financial health ratios to diagnose balance sheet vulnerabilities:

| Metric | Mathematical Formula | Healthy Benchmark |
| :--- | :--- | :--- |
| **Emergency Fund Runway** | $\frac{\text{Liquid Cash + Liquid MFs + FDs}}{\text{Monthly Essential Living Expenses}}$ | $3.0 \text{ to } 6.0 \text{ Months}$ |
| **Savings Rate** | $\frac{\text{Monthly Net Income} - \text{Monthly Expenses}}{\text{Monthly Net Income}}$ | $\ge 25\% \text{ to } 40\%$ |
| **Debt-to-Income (DTI) Ratio** | $\frac{\text{Total Monthly Debt EMIs}}{\text{Total Monthly Gross Income}}$ | $\le 35\% \text{ (Critical if } > 50\%)$ |
| **Liquid Ratio** | $\frac{\text{Liquid Assets}}{\text{Total Net Worth}}$ | $10\% \text{ to } 20\%$ |
| **Investment Allocation** | $\frac{\text{Equities + MFs + Gold + Real Estate}}{\text{Total Net Worth}}$ | Based on age / risk profile |

> [!NOTE]
> **Composite Health Score Formula**: Status is currently **TBD (To Be Determined)**. FinPilot deliberately avoids fabricating an arbitrary composite 1-to-100 score until empirical multi-asset weighting models are validated. The raw metrics above are computed deterministically.

---

## 3. Financial Reporting Architecture

The reporting layer operates strictly as a **read-only consumer** of underlying domain data models. It performs zero independent balance mutations and duplicates zero financial math:

```
[Underlying Domain Models]
(Accounts, Transactions, FDs, Equities, Properties, Loans, Goals)
                           │
                           ▼
               [Reporting Synthesis Engine]
                           │
  ┌────────────────────────┼────────────────────────┐
  ▼                        ▼                        ▼
[Cash Flow Statement]    [Profit & Loss Summary]  [Net Worth Statement]
• Operating Inflows      • Realized Capital Gains • Consolidated Assets
• Debt Service Outflows  • Rental Yields          • Consolidated Debts
• Discretionary Outflows • Interest Income        • Solvent Equity
```

---

## 4. Vignesh's Ownership Boundaries

* **I OWN**:
  * Goal registers, asset allocation linkers, required contribution calculators, emergency runway formulas, DTI metrics, and report synthesis.
* **I DO NOT OWN**:
  * Conversational AI goal explanations (Owned by Nidhish).
  * Automated payment mandate execution with external banks (Owned by Nidhish).
* **I DEPEND ON**:
  * Total liquid assets from Cash, Bank, and Deposit modules.
  * Monthly living expenses from the Transaction Ledger.
  * Total monthly EMIs from the Loan module.
* **I PROVIDE**:
  * Goal progress and financial health ratios to the Personal CFO layer and Nidhish's AI Copilot (`GET /api/v1/internal/cfo/cfo-intelligence`).
