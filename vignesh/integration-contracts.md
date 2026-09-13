# Vignesh Phase 1 — Integration Contracts & Quality Invariants

> **Domain**: Vignesh (Personal CFO & Integration Boundaries)  
> **Scope**: CFO Data Contract, Statutory Tax Boundary, Internal Service Contracts, Data Quality & Error Handling Invariants  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. The Personal CFO Data Contract

Vignesh's modules synthesize the entire balance sheet into an auditable telemetry payload exposed to the Personal CFO layer and Nidhish's Conversational AI Copilot.

### Endpoint: `GET /api/v1/internal/cfo/cfo-intelligence`
* **Caller**: Personal CFO Recommendation Generator & Nidhish's AI Copilot
* **Handler**: Vignesh (CFO Intelligence Service)

```json
{
  "user_id": "usr_vignesh_01",
  "evaluated_at": "2026-09-13T10:00:00Z",
  "balance_sheet": {
    "net_worth_paise": 140500000,
    "total_assets_paise": 482000000,
    "total_liabilities_paise": 341500000,
    "liquid_cash_paise": 15000000,
    "accrued_tax_provision_paise": 4500000
  },
  "cash_flow": {
    "monthly_gross_income_paise": 20000000,
    "monthly_living_expenses_paise": 8500000,
    "monthly_debt_emis_paise": 7000000,
    "monthly_subscriptions_paise": 450000,
    "monthly_free_cash_flow_paise": 4050000,
    "savings_rate_pct": 20.25
  },
  "health_metrics": {
    "emergency_fund_runway_months": 3.76,
    "debt_to_income_pct": 35.0,
    "liquid_ratio_pct": 10.67
  },
  "asset_allocation": {
    "equities_pct": 38.38,
    "real_estate_pct": 24.89,
    "bank_deposits_pct": 17.63,
    "retirement_pct": 10.78,
    "gold_pct": 5.18,
    "liquid_cash_pct": 3.11
  },
  "liabilities_summary": {
    "highest_interest_loan": {
      "loan_id": "loan_personal_01",
      "loan_type": "PERSONAL_LOAN",
      "outstanding_paise": 30000000,
      "interest_rate_pct": 12.50,
      "monthly_emi_paise": 2800000
    },
    "total_annual_interest_burn_paise": 29027500
  },
  "upcoming_obligations_30d": [
    {
      "obligation_type": "LOAN_EMI",
      "title": "HDFC Home Loan EMI",
      "amount_paise": 4200000,
      "due_date": "2026-09-15"
    },
    {
      "obligation_type": "SUBSCRIPTION",
      "title": "Netflix Premium",
      "amount_paise": 64900,
      "due_date": "2026-09-18"
    }
  ]
}
```

---

## 2. The Statutory Tax Integration Boundary

FinPilot enforces an ironclad division of responsibility between Vignesh's factual financial records and Nidhish's statutory tax calculation engine:

```
+------------------------------------+               +-------------------------------------+
|        VIGNESH (FINANCE CORE)      |               |     NIDHISH (STATUTORY TAX CORE)    |
+------------------------------------+               +-------------------------------------+
|  1. WHAT VIGNESH PROVIDES:         |               |  2. WHAT NIDHISH CONSUMES:          |
|  • Gross Income by category        |──────────────►|  • Evaluates 5 statutory heads      |
|  • Trade lot buy/sell executions   |               |  • Classifies STCG vs LTCG          |
|  • Property acquisition cost basis |               |  • Applies Sec 111A/112A tax slabs  |
|  • Improvement expenses invoices   |               |  • Computes Sec 54/54EC exemptions  |
|  • Gross property sale proceeds    |               |  • Applies Sec 80TTA/80TTB caps     |
|  • Deposit interest earned & TDS   |               |  • Reconciles Sec 194A TDS credits  |
|  • Home loan interest paid         |               |  • Applies Sec 24b / 80C caps       |
|  • Home loan principal repaid      |               |  • Simulates Old vs New Regime      |
|  • Education loan interest paid    |               |                                     |
+------------------------------------+               +-------------------------------------+
                                                                │
                                                                ▼
                                                     3. WHAT NIDHISH RETURNS:
                                                     • GET /ca/tax-summary:
                                                       - Net tax liability due
                                                       - Remaining advance tax tranches
                                                       - Accrued tax provision for Net Worth
```

> [!CAUTION]
> **Zero Tax Code Invariant**: Vignesh's modules must NEVER contain tax slab formulas, surcharge percentages, Section 87A rebate rules, or regime comparisons. All statutory taxation code resides exclusively inside Nidhish's domain.

---

## 3. Data Quality & Error Handling Invariants

FinPilot handles dirty real-world financial data with strict principles:

1. **Duplicate Transaction Invariant**:
   * Deduplication fingerprint: `hash(account_id, transaction_date, amount_paise, raw_narration)`.
   * Identical fingerprints within a 48-hour window are flagged as `POTENTIAL_DUPLICATE` and quarantined for user verification.
2. **Missing Merchant / Unknown Category**:
   * Fallback to raw narration with a generic category badge.
   * Never invent or hallucinate merchant entities. Unrecognized items are marked `UNCATEGORIZED` with confidence `0.0`.
3. **Missing Market Prices**:
   * If stock CMP or MF NAV is temporarily unavailable, use the **last verified closing price** and append a visual `STALE_PRICING` warning with the last sync timestamp. Never fabricate market returns.
4. **Missing Property Valuation**:
   * Properties without market appraisals use their **Total Documented Cost Basis** as the conservative valuation floor.
5. **Partial or Missing Loan Terms**:
   * If loan interest rate is missing from statement data, prompt the user for input; do not generate an estimated amortization schedule without the true interest rate.
6. **Manual User Corrections**:
   * User manual edits always take absolute precedence over algorithmic guesses and create permanent override rules.
7. **Paise Precision Standard**:
   * All monetary values across all internal contracts are non-negative 64-bit integers in paise (`₹1.00 = 100 paise`). Zero floating-point roundoff errors permitted.
