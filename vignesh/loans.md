# Vignesh Phase 1 — Loans & Debt Intelligence Architecture

> **Domain**: Vignesh (Personal CFO & Debt Engine)  
> **Scope**: Home Loans, Personal Loans, Vehicle Loans, Education Loans, Gold Loans, Credit Cards, Reducing Balance Amortization, "What If I Prepay?" Simulator  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Executive Summary

Debt is often the single greatest drag on personal wealth creation. FinPilot's debt architecture provides transparent visibility into loan mechanics, isolating the money building equity from the interest lost to the lender. It powers actionable debt reduction strategies including the Avalanche and Snowball methods and a "What If I Prepay?" simulator.

---

## 2. Debt Classification Spectrum

FinPilot models 7 categories of liabilities:
1. **Home Loans (Mortgages)**: Large-ticket, long-tenure (15-30 years), repo-linked floating/fixed rates, with statutory tax relief under Section 24(b) and Section 80C.
2. **Personal Loans**: High-cost unsecured debt (11-18% APR), fixed tenure, critical target for accelerated payoff.
3. **Vehicle / Auto Loans**: Fixed-rate amortizing loans secured by vehicles.
4. **Education Loans**: Moratorium interest periods, floating rates, Section 80E tax deduction on interest without upper limit.
5. **Gold Loans**: Shorter-tenure bullet or EMI loans secured by pledged gold ornaments.
6. **Business / Commercial Loans**: Working capital or term loans.
7. **Credit Card Debt**: Revolving, high-APR (36-45% annualized) debt requiring immediate payoff warnings.

---

## 3. Mathematical Amortization Engine

### A. Monthly Reducing Balance Equation
For an outstanding principal $P$, annual rate $r$, monthly rate $R = r / (12 \times 100)$, and remaining tenure $N$ months:
$$\text{Monthly EMI} = P \cdot \frac{R(1 + R)^N}{(1 + R)^N - 1}$$

For each month $m$:
* $\text{Interest Component}_m = P_{m-1} \times R$
* $\text{Principal Component}_m = \text{EMI} - \text{Interest Component}_m$
* $\text{New Outstanding Principal}_m = P_{m-1} - \text{Principal Component}_m$

### B. Visual Debt Asymmetry
FinPilot visually highlights the critical asymmetry:
$$\text{Total Cost of Debt} = \text{Principal Borrowed} + \sum \text{Interest Paid}$$
In a 20-year home loan at 8.5%, the total interest paid often exceeds the original principal borrowed.

---

## 4. "What If I Prepay?" Scenario Simulator

The simulator models three concrete options for surplus capital:
* **Option A: Status Quo**: Continue current EMI schedule without prepayments.
* **Option B: Prepayment**: Deploy a lump-sum or an extra monthly amount toward the principal:
  * Calculates exact interest saved in rupees.
  * Calculates months/years shaved off the remaining tenure.
  * Calculates guaranteed annualized rate of return (equivalent to the loan interest rate risk-free).
* **Option C: Systematic Index Investing**: Invest the surplus capital into a diversified equity index fund (Nifty 50):
  * Models projected wealth accumulation using historical return distributions.
  * Contrasts guaranteed interest savings (zero risk) against potential market returns (with market risk/volatility).

---

## 5. Conceptual Loan Entity Model

* `loan_id` (UUID): Unique loan record.
* `user_id` (UUID): Owner identifier.
* `institution_name` (String): Lending bank / NBFC (e.g., "HDFC Bank", "SBI").
* `loan_type` (Enum): `HOME_LOAN`, `PERSONAL_LOAN`, `VEHICLE_LOAN`, `EDUCATION_LOAN`, `GOLD_LOAN`, `CREDIT_CARD`.
* `original_principal_paise` (BigInt): Initial sanctioned amount.
* `current_outstanding_principal_paise` (BigInt): Current unpaid balance.
* `interest_rate_basis_points` (Integer): e.g., `850` for 8.50%.
* `interest_type` (Enum): `FLOATING_REPO_LINKED`, `FIXED`.
* `monthly_emi_paise` (BigInt): Contractual monthly payment.
* `start_date` (Date): First disbursement date.
* `original_tenure_months` (Integer): Total agreed tenure.
* `remaining_tenure_months` (Integer): Months left on current schedule.
* `total_principal_paid_paise` (BigInt): Cumulative principal cleared to date.
* `total_interest_paid_paise` (BigInt): Cumulative interest paid to lender.
* `status` (Enum): `ACTIVE`, `PAID_OFF`, `REFINANCED`.
* `created_at`, `updated_at` (Timestamp).

---

## 6. Integration Boundaries: Tax, Net Worth & Personal CFO

### A. Loan Tax Telemetry to Nidhish
* **Contract**: `GET /api/v1/internal/cfo/loans-tax-data`
* **Vignesh Provides**:
  * Exact interest paid in current Financial Year across all active home and education loans.
  * Exact principal repaid in current Financial Year on home loans.
* **Nidhish Consumes & Computes**:
  * Deducts Home Loan Interest under Section 24(b) (up to ₹2,00,000 for self-occupied property).
  * Deducts Home Loan Principal under Section 80C (within the ₹1,50,000 limit).
  * Deducts Education Loan Interest under Section 80E (no cap for up to 8 assessment years).

### B. Net Worth Impact
Every rupee of principal repaid directly reduces total liabilities and increases total Net Worth. Interest paid is an expense that reduces liquid cash without reducing liabilities.

### C. Personal CFO Recommendations
* Evaluates debt avalanche (paying highest APR first) vs. debt snowball (clearing smallest balance first).
* Generates refinancing alerts when prevailing market repo rates drop $\ge 0.50\%$ below active floating loan rates.

---

## 7. Vignesh's Ownership Boundaries

* **I OWN**:
  * Loan registries, reducing-balance amortization schedules, prepayment simulations, refinancing calculators, and debt-to-income metrics.
* **I DO NOT OWN**:
  * Statutory tax deductions under Section 24(b), 80C, and 80E (Owned by Nidhish).
* **I DEPEND ON**:
  * Transaction history confirming EMI debits and principal prepayments.
* **I PROVIDE**:
  * Loan tax telemetry to Nidhish (`GET /api/v1/internal/cfo/loans-tax-data`).
  * Total liabilities to the Unified Net Worth Engine.
