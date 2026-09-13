# Vignesh Phase 1 — Bank Deposits: FD & RD Architecture

> **Domain**: Vignesh (Personal CFO & Bank Deposits)  
> **Scope**: Fixed Deposits (FD), Recurring Deposits (RD), Quarterly Compounding, Accrued Interest, Maturity Forecasts  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Executive Summary

Fixed Deposits (FD) and Recurring Deposits (RD) represent foundational guaranteed capital for users. FinPilot treats deposits not as static text fields, but as live mathematical contracts tracking daily interest accrual, compounding mechanics, maturity alerts, and statutory tax feeds.

---

## 2. Fixed Deposit (FD) Architecture

### A. Core Compounding Mechanics
Standard Indian bank FDs compound interest quarterly. The maturity formula is:
$$A = P \left(1 + \frac{r}{400}\right)^{4t}$$
Where:
* $P$ = Principal deposit amount
* $r$ = Annual interest rate in percentage
* $t$ = Tenure in years ($days / 365$)
* $A$ = Maturity proceeds

For non-cumulative FDs (monthly or quarterly payout), the principal remains constant while regular interest is disbursed directly to a linked savings account.

### B. Fixed Deposit Entity Model
* `fd_id` (UUID): Unique deposit record.
* `user_id` (UUID): Owner identifier.
* `linked_account_id` (UUID): Savings account from which funds originated / maturity funds will land.
* `institution_name` (String): e.g., "HDFC Bank", "ICICI Bank", "SBI".
* `fd_number_or_ref` (String): Reference number or certificate identifier.
* `principal_amount_paise` (BigInt): Invested capital in paise.
* `interest_rate_basis_points` (Integer): e.g., `710` for 7.10%.
* `start_date` (Date): Value date of deposit.
* `maturity_date` (Date): Contractual maturity date.
* `tenure_days` (Integer): Total duration in days.
* `compounding_frequency` (Enum): `QUARTERLY`, `MONTHLY`, `ANNUAL`, `SIMPLE_INTEREST`.
* `payout_type` (Enum): `CUMULATIVE` (reinvested), `MONTHLY_PAYOUT`, `QUARTERLY_PAYOUT`.
* `maturity_amount_paise` (BigInt): Precomputed or contractual proceeds at maturity.
* `current_accrued_interest_paise` (BigInt): Interest earned from `start_date` to current evaluation date.
* `tds_deducted_paise` (BigInt): Actual TDS deducted by bank (from statement or user confirmation).
* `status` (Enum): `ACTIVE`, `MATURED`, `PREMATURELY_CLOSED`.
* `auto_renewal_flag` (Boolean): Indicates whether the bank automatically rolls over principal.
* `created_at`, `updated_at` (Timestamp).

---

## 3. Recurring Deposit (RD) Architecture

### A. RD Compounding Mechanics
An RD involves monthly installments compounding quarterly according to statutory Indian banking conventions:
$$M = P \cdot \frac{\left(1 + \frac{r}{400}\right)^{n/3} - 1}{1 - \left(1 + \frac{r}{400}\right)^{-1/3}}$$
Where $P$ is monthly installment, $r$ is annual rate, and $n$ is number of quarters.

### B. Recurring Deposit Entity Model
* `rd_id` (UUID): Unique RD identifier.
* `user_id` (UUID): Owner identifier.
* `institution_name` (String): e.g., "State Bank of India".
* `monthly_installment_paise` (BigInt): Fixed monthly installment amount.
* `interest_rate_basis_points` (Integer): e.g., `680` for 6.80%.
* `start_date` (Date): First installment date.
* `maturity_date` (Date): Final maturity date.
* `tenure_months` (Integer): Total planned tenure in months.
* `installments_paid_count` (Integer): Number of completed installments.
* `installments_remaining_count` (Integer): `tenure_months - installments_paid_count`.
* `total_invested_so_far_paise` (BigInt): `monthly_installment_paise * installments_paid_count`.
* `current_accrued_interest_paise` (BigInt): Accumulated interest accrued to date.
* `expected_maturity_amount_paise` (BigInt): Projected maturity value upon full completion.
* `status` (Enum): `ACTIVE`, `MATURED`, `DEFAULTED`, `PREMATURELY_CLOSED`.
* `created_at`, `updated_at` (Timestamp).

---

## 4. Integration Boundaries: Tax, Net Worth & Personal CFO

### A. Integration with Nidhish's Statutory Tax Engine
Vignesh's deposit engine computes clean financial facts and exposes them to Nidhish via internal API:
* **Contract**: `GET /api/v1/internal/cfo/deposits-interest`
* **Vignesh Provides**:
  * Institution name, deposit ID, and deposit type (FD vs. RD).
  * Total interest accrued / credited in current Financial Year.
  * TDS deducted as reported by the bank.
* **Nidhish Consumes & Computes**:
  * Evaluates aggregate interest against Section 80TTA limit (₹10,000 for individuals) or Section 80TTB limit (₹50,000 for senior citizens).
  * Evaluates Section 194A TDS threshold (₹40,000 / ₹50,000) and reconciles against AIS / Form 26AS.
  * Adds taxable interest to "Income from Other Sources".

### B. Integration with Net Worth Engine
$$\text{FD Contribution to Net Worth} = \text{Principal Amount} + \text{Accrued Interest to Date}$$
For mature or liquidated FDs, the principal and interest transfer into the liquid savings account without inflating net worth.

### C. Integration with Personal CFO
* **Maturity Alert Engine**: Flags deposits maturing within 30 days.
* **Reinvestment vs. Debt Payoff Recommender**: If user holds high-cost personal loans (e.g., 12.5% APR) while FDs earn 7.1%, the CFO generates an action plan to allocate maturing FD proceeds toward debt reduction.

---

## 5. Vignesh's Ownership Boundaries

* **I OWN**:
  * Deposit registries, quarterly compounding calculators, accrued interest formulas, maturity schedules, and status lifecycles.
* **I DO NOT OWN**:
  * Section 80TTA/80TTB tax deduction calculations (Owned by Nidhish).
  * Form 26AS/AIS TDS reconciliation (Owned by Nidhish).
* **I DEPEND ON**:
  * Account balances and transfer transactions linking deposit creation/maturities.
* **I PROVIDE**:
  * Deposit interest telemetry to Nidhish (`GET /api/v1/internal/cfo/deposits-interest`).
  * Deposit valuation to the Unified Net Worth Engine.
