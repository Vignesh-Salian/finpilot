# Vignesh Phase 1 — Financial Foundation: Technical Architecture

> **Domain**: Vignesh (Personal CFO & Financial Foundation)  
> **Scope**: Core Ledger, Accounts, Transactions, Categories, Merchant Intelligence, Subscriptions, Cash Flow, Bills & Upcoming Payments  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Executive Summary & Domain Scope

Vignesh owns the foundational layer of FinPilot. Every financial asset, liability, calculation, and tax computation downstream depends on the integrity of this foundation.

```
                  +-----------------------------------+
                  |   Nidhish: Ingestion / Sync       |
                  |   (AA Stream, PDF/CSV Parser)     |
                  +-----------------+-----------------+
                                    | POST /api/v1/internal/transactions/ingest
                                    v
+-------------------------------------------------------------------------------+
|                       VIGNESH: FINANCIAL FOUNDATION ENGINE                    |
|                                                                               |
|  +--------------------+    +--------------------+    +---------------------+  |
|  |   Account Domain   |--->| Transaction Ledger |--->| Merchant Normalizer |  |
|  | (Bank, Cash, Wallet|    | (Double-entry /    |    | (Pattern Matching,  |  |
|  |  FD, RD, Loan)     |    |  Immutable States) |    |  Canonical Entity)  |  |
|  +--------------------+    +--------------------+    +----------+----------+  |
|                                                                 |             |
|                                                                 v             |
|  +--------------------+    +--------------------+    +---------------------+  |
|  |   Cash Flow &      |<---|   Subscription &   |<---| Category & Envelope |  |
|  | Upcoming Payments  |    | Recurring Detector |    | Tax Attribution Tag |  |
|  +---------+----------+    +--------------------+    +---------------------+  |
+------------|------------------------------------------------------------------+
             |
             +---------> Telemetry Feeds to Assets, Debt, Net Worth & Tax
```

---

## 2. Conceptual Data Models

### A. Account Entity
Represents any financial container that holds positive or negative monetary value.
* `account_id` (UUID): Unique account identifier.
* `user_id` (UUID): Owner identifier.
* `institution_name` (String): e.g., "HDFC Bank", "Zerodha", "State Bank of India".
* `account_type` (Enum): `SAVINGS`, `CHECKING`, `CASH_WALLET`, `CREDIT_CARD`, `LOAN_ACCOUNT`, `INVESTMENT_DEMAT`, `FD_ACCOUNT`, `RD_ACCOUNT`.
* `account_number_mask` (String): Last 4 digits (e.g., `•••• 4821`). Never store full account numbers unless required, never store credentials.
* `currency` (String): ISO-4217 code (default `INR`).
* `current_balance_paise` (BigInt): Current settled balance in paise.
* `available_balance_paise` (BigInt): Balance available for immediate withdrawal/spending.
* `is_active` (Boolean): Soft deletion/archival flag.
* `created_at`, `updated_at` (Timestamp).

### B. Transaction Entity
The atomic unit of financial event history.
* `transaction_id` (UUID): Unique event identifier.
* `account_id` (UUID): Source or target account.
* `transaction_date` (Date): Value date of the transaction.
* `raw_description` (String): Unprocessed string from bank statement (e.g. `UPI/NETFLIX/IND/9182`).
* `amount_paise` (BigInt): Magnitude of transaction in paise (always positive).
* `direction` (Enum): `DEBIT` (outflow) or `CREDIT` (inflow).
* `transaction_type` (Enum): Distinguishes the fundamental financial nature:
  * `INCOME`: Value creation (salary, dividend, interest).
  * `EXPENSE`: Value destruction / consumption (dining, utilities).
  * `TRANSFER`: Balance movement between user-owned accounts (no wealth change).
  * `REFUND`: Reversal of a prior expense.
  * `INVESTMENT_PURCHASE` / `INVESTMENT_SALE`: Asset exchange.
  * `LOAN_DISBURSEMENT` / `LOAN_REPAYMENT`: Debt drawdown or paydown.
  * `DEPOSIT_CREATION` / `DEPOSIT_MATURITY`: Cash to FD/RD conversion.
  * `TAX_PAYMENT` / `TDS_DEDUCTION`: Statutory tax outflow/withholding.
* `status` (Enum): `PENDING` (authorized/uncleared), `CLEARED` (posted), `RECONCILED` (verified against statement).
* `merchant_id` (UUID, Nullable): Foreign key to recognized canonical merchant.
* `category_id` (UUID, Nullable): Foreign key to assigned budget category.
* `is_recurring` (Boolean): Flagged if identified as subscription or regular bill.
* `notes` (String, Nullable): User custom annotation.
* `created_at`, `updated_at` (Timestamp).

### C. Category & Budget Envelopes
Hierarchical classification of spending and income.
* `category_id` (UUID): Unique identifier.
* `parent_category_id` (UUID, Nullable): Allows subcategories (e.g., `Food` -> `Groceries` vs `Dining Out`).
* `name` (String): Category label.
* `category_type` (Enum): `INCOME`, `ESSENTIAL_EXPENSE`, `DISCRETIONARY_EXPENSE`, `INVESTMENT`, `DEBT_SERVICE`.
* `monthly_budget_paise` (BigInt, Nullable): Target spending cap for envelope budgeting.
* `tax_head_hint` (Enum, Nullable): Hints integration to Nidhish's Tax engine (`SALARY`, `HOUSE_PROPERTY`, `BUSINESS_PROFESSION`, `CAPITAL_GAINS`, `OTHER_SOURCES`, `EXEMPT`).

---

## 3. Clear Entity Separation & Disambiguation

To prevent design conflation, FinPilot strictly enforces distinct separation between these entities:

| Entity | Role in Architecture | Example |
| :--- | :--- | :--- |
| **Transaction Type** | Financial nature of the balance movement | `EXPENSE`, `TRANSFER`, `INVESTMENT_PURCHASE` |
| **Category** | Budgetary / behavioral classification | `Entertainment`, `Groceries`, `Utilities` |
| **Merchant** | Counterparty / commercial entity | `Netflix`, `Swiggy`, `Amazon`, `Tata Power` |
| **Account** | Financial repository / vehicle | `HDFC Salary Account`, `ICICI Credit Card` |
| **Asset / Liability** | Balance sheet balance entry | `Plot #42`, `HDFC Home Loan`, `SGB Series IV` |
| **Tax Attribution** | Statutory classification handed to CA engine | Section 80C, Section 194A TDS, Section 24b |

*Tax attribution is NEVER computed in Vignesh's ledger.* The ledger merely attaches clean financial facts (`source_account`, `amount`, `category`, `counterparty`) and exposes them across the boundary.

---

## 4. Cash Flow & Upcoming Obligations Engine

### A. Cash Flow Computation
$$\text{Net Operating Cash Flow} = \sum \text{Operating Inflows} - \left(\sum \text{Living Expenses} + \sum \text{Debt EMIs} + \sum \text{Subscriptions}\right)$$

### B. Predictive Upcoming Payments Card
Aggregates known future obligations due within the next 30 days:
1. **Recurring Subscriptions**: Detected software/media recurring charges.
2. **Loan EMIs**: Scheduled principal + interest installments.
3. **Utility Bills**: Recurring municipal or utility billing patterns.
4. **Credit Card Due Dates**: Total statement balances due on payment dates.
5. **SIP Mandates**: Scheduled mutual fund purchases.

---

## 5. Vignesh's Phase 1 Ownership Boundaries

* **I OWN**:
  * Account, Transaction, Category, Budget, and Cash Flow conceptual schemas.
  * Invariant enforcement: Double-entry consistency, zero negative amounts, paise integer precision.
  * Upcoming obligation timeline aggregation.
* **I DO NOT OWN**:
  * Bank statement parsing algorithms (Owned by Nidhish).
  * Account Aggregator consent flows (Owned by Nidhish).
  * Tax slab deductions on income or expenses (Owned by Nidhish).
* **I DEPEND ON**:
  * Normalized transaction ingestion stream from Nidhish (`POST /api/v1/internal/transactions/ingest`).
* **I PROVIDE**:
  * Gross income summary to Nidhish's Tax Engine (`GET /api/v1/internal/cfo/income-summary`).
  * Real-time cash flow telemetry to the Personal CFO layer.
