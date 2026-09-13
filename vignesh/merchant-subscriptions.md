# Vignesh Phase 1 — Merchant Intelligence & Subscription Engine

> **Domain**: Vignesh (Personal CFO & Merchant Recognition)  
> **Scope**: Raw Narration Cleaning, Canonical Normalization, Brand Logo Resolution, Fallback Heuristics, Subscription Cadence Detection  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Merchant Normalization Pipeline

Raw transaction descriptions from bank statements and UPI payment rails are notoriously cluttered and unstructured:
* `UPI/NETFLIX/IND/9182/AUTOPAY`
* `POS 412345 NETFLIX MUMBAI IN`
* `NETFLIX.COM PAYMENT GID1029`

FinPilot normalizes raw strings into clean, canonical merchant entities through a 5-stage deterministic pipeline:

```
[Raw Transaction Narration]
             │
             ▼
[Stage 1: Sanitizer & Tokenizer]
   • Strip noise prefixes: "UPI/", "POS ", "NEFT-", "ACH-", "IMPS-", "BILLDESK*"
   • Remove transaction reference numbers, terminal IDs, date stamps
   • Case normalization & whitespace trimming
             │
             ▼
[Stage 2: Alias & Regex Matcher]
   • High-confidence alias index: "SWIGGY*BANGALORE" -> "Swiggy"
   • Pattern-matching heuristics across known merchant dictionaries
             │
             ▼
[Stage 3: Canonical Entity Resolution]
   • Resolves to `merchant_id` with canonical name, website, and default category
   • Generates confidence score: 1.0 (Exact match) to 0.0 (Unrecognized)
             │
             ▼
[Stage 4: Logo & Visual Asset Resolver]
   • Resolves SVG/PNG logo asset
   • Fallback to deterministic category badge if logo is absent
             │
             ▼
[Stage 5: User Override / Confirmation Loop]
   • User manual correction stored in `merchant_user_overrides`
   • User override overrides automated resolution forever for that pattern
```

---

## 2. Canonical Merchant Data Model

* `merchant_id` (UUID): Unique canonical merchant identifier.
* `canonical_name` (String): e.g., "Netflix", "Spotify", "Swiggy", "Amazon", "Zerodha".
* `aliases` (Array of Strings): Normalized match tokens (`netflix`, `netflix.com`, `netflix mumbai`).
* `primary_category_id` (UUID): Default category assignment (e.g., Entertainment).
* `default_transaction_type` (Enum): `EXPENSE`, `INVESTMENT_PURCHASE`, `SUBSCRIPTION`.
* `logo_slug` (String, Nullable): Reference to local curated SVG asset (e.g., `netflix.svg`).
* `logo_url` (String, Nullable): Remote fallback CDN URL.
* `confidence_score` (Float): Quality metric ($0.0 \le s \le 1.0$).
* `created_at`, `updated_at` (Timestamp).

---

## 3. Logo Resolution & Fallback Behavior

FinPilot **never blindly depends on external third-party logo APIs** that can cause rate limiting, latency spikes, broken image links, or tracking leaks.

### Resolution Hierarchy:
1. **Curated Local Brand SVGs**: Packaged high-resolution brand icons stored in the asset repository (e.g., Netflix, Spotify, Amazon, Swiggy, Zomato, Uber, HDFC, Zerodha).
2. **Deterministic Category Fallback Badges**: If no logo exists or the merchant is unrecognized, FinPilot renders a deterministic styled badge:
   * **Badge Symbol**: Category icon (e.g., 🍔 Food, 🎬 Entertainment, ⚡ Utilities, 🛒 Shopping).
   * **Monogram**: Initial letter of the canonical or raw name with a deterministic color palette generated from a hash of the name.
   * **Confidence Indicator**: Low-confidence matches display an subtle "Verify Merchant" flag.

---

## 4. Subscription & Recurring Payment Engine

### A. Detection Heuristics
The engine scans transaction history to detect subscriptions without requiring manual user configuration:
1. **Periodic Interval Detection**:
   * Monthly cadence: $28 \le \Delta t \le 31$ days.
   * Quarterly cadence: $88 \le \Delta t \le 93$ days.
   * Annual cadence: $360 \le \Delta t \le 370$ days.
2. **Amount Consistency**:
   * Fixed subscription: Amount variance $\le 1\%$.
   * Dynamic subscription / bill: Amount varies, but same merchant and recurring interval (e.g., electricity bills, postpaid mobile).
3. **Minimum Occurrences**: At least 2 consecutive occurrences required to establish a recurring pattern.

### B. Subscription Entity Model
* `subscription_id` (UUID): Unique recurring payment record.
* `user_id` (UUID): Owner identifier.
* `merchant_id` (UUID): Canonical merchant counterparty.
* `account_id` (UUID): Payment account charged.
* `billing_frequency` (Enum): `WEEKLY`, `MONTHLY`, `QUARTERLY`, `ANNUALLY`.
* `billing_amount_paise` (BigInt): Scheduled recurring amount.
* `last_payment_date` (Date): Most recent charge.
* `next_expected_date` (Date): Projected upcoming charge.
* `annualized_cost_paise` (BigInt): $\text{Monthly} \times 12$ or equivalent normalized annual cost.
* `status` (Enum): `ACTIVE`, `CANCELLED`, `PAUSED`, `FLAGGED_PRICE_INCREASE`.
* `is_user_confirmed` (Boolean): True if user approved the detected subscription.
* `created_at`, `updated_at` (Timestamp).

---

## 5. Vignesh's Ownership Boundaries

* **I OWN**:
  * The normalization pipeline, alias tables, regex matchers, and user override rules.
  * Local logo resolution and deterministic category badge fallbacks.
  * Subscription detection heuristics, recurrence metrics, and Upcoming Payments forecasting card.
* **I DO NOT OWN**:
  * External bank statement parsing (Owned by Nidhish).
  * Tax deductions on subscriptions/expenses (Owned by Nidhish).
* **I DEPEND ON**:
  * Raw transaction stream provided by Nidhish.
* **I PROVIDE**:
  * Normalized merchant metadata and subscription burn telemetry to the Personal CFO recommendations engine.
