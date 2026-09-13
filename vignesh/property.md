# Vignesh Phase 1 — Real Estate & Plot Investments Architecture

> **Domain**: Vignesh (Personal CFO & Real Estate Assets)  
> **Scope**: Residential Property, Commercial Property, Development Plots / Land, Cost Basis Indexing, Capital Improvements, Rental Cash Flow, Mortgages  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Executive Summary

Real estate and land holdings often constitute the single largest portion of an Indian individual's net worth. In FinPilot, properties are not treated as static speculative figures, but as detailed, auditable financial assets tracking base acquisition costs, registration fees, capital improvement trails, rental cash flows, linked mortgages, and realized sales.

---

## 2. Real Estate Asset Taxonomy

1. **Residential Property**: Apartments, standalone villas, independent houses.
2. **Commercial Property**: Office spaces, retail shops, warehouses.
3. **Plots & Land Investments**: Residential plots in gated layouts, industrial plots, development land, and agricultural holdings.
4. **Real Estate Investment Trusts (REITs)**: Listed units (e.g., Embassy, Mindspace) tracking dividend/interest yields.

---

## 3. Strict Invariant: Financial Book Value vs. Estimated Market Value

FinPilot enforces an architectural separation between:
1. **Total Documented Cost Basis (Book Value)**:
   $$\text{Cost Basis} = \text{Base Purchase Price} + \text{Stamp Duty \& Registration} + \sum \text{Documented Capital Improvements}$$
   *This value is strictly auditable and backed by purchase deeds and invoices.*
2. **Current Estimated Market Valuation**:
   *User-estimated or appraisal-based market value. FinPilot never invents automatic valuations.*
3. **Unrealized Paper Gain**:
   $$\text{Unrealized Gain} = \text{Estimated Market Value} - \text{Total Cost Basis}$$
   *Strict Invariant: Unrealized paper gains do NOT trigger tax obligations.* Only realized sales invoke the Section 54/54EC tax pipeline.

---

## 4. Conceptual Data Model

### A. Real Estate Asset Entity
* `property_id` (UUID): Unique property record.
* `user_id` (UUID): Owner identifier.
* `property_name` (String): e.g., "Devanahalli Airport Plot #42", "Brigade Gateway Apt 4B".
* `property_type` (Enum): `RESIDENTIAL_APARTMENT`, `RESIDENTIAL_VILLA`, `COMMERCIAL_OFFICE`, `COMMERCIAL_RETAIL`, `LAND_PLOT`, `AGRICULTURAL_LAND`.
* `location` (Object): City, State, Pin Code, Survey / Khata number.
* `purchase_date` (Date): Registration date.
* `base_purchase_price_paise` (BigInt): Agreement value in paise.
* `stamp_duty_and_registration_paise` (BigInt): Official government registration charges and stamp duty.
* `accumulated_improvements_paise` (BigInt): Sum of verified capital improvements.
* `total_cost_basis_paise` (BigInt): `base_purchase_price + stamp_duty + improvements`.
* `current_estimated_value_paise` (BigInt): User-estimated market valuation.
* `valuation_date` (Date): Date of last manual appraisal/estimate.
* `linked_mortgage_loan_id` (UUID, Nullable): Foreign key to associated home loan in the Liabilities domain.
* `monthly_rental_income_paise` (BigInt, Nullable): Gross monthly rent received.
* `status` (Enum): `OWNED_SELF_OCCUPIED`, `OWNED_RENTED_OUT`, `UNDER_CONSTRUCTION`, `SOLD`.
* `created_at`, `updated_at` (Timestamp).

### B. Capital Improvement Record
Tracks expenditure that adds permanent value to the property (critical for statutory cost indexing on sale):
* `improvement_id` (UUID): Unique improvement record.
* `property_id` (UUID): Parent property.
* `expense_date` (Date): Completion date.
* `amount_paise` (BigInt): Incurred capital expenditure.
* `description` (String): e.g., "Compound wall construction", "Modular kitchen installation", "Borewell drilling".
* `invoice_document_ref` (String, Nullable): Secure vault file path.

---

## 5. Integration Boundaries: Tax, Net Worth & Personal CFO

### A. Real Estate Tax Handshake with Nidhish
* **Contract**: `GET /api/v1/internal/cfo/real-estate-trades`
* **Vignesh Provides**:
  * Property type, purchase date, sale date, and holding duration.
  * Base price, stamp duty, verified improvement trail, and gross sale proceeds.
* **Nidhish Consumes & Computes**:
  * Determines Short-Term vs. Long-Term Capital Gains.
  * Computes tax liability under the enacted Finance Act.
  * Evaluates eligibility for **Section 54** (reinvestment in residential house) and **Section 54EC** (reinvestment in REC/NHAI 54EC bonds up to ₹50 Lakh).
  * Evaluates Section 194-IA TDS (1% TDS on property sales exceeding ₹50 Lakh).

### B. Rental Income & Deductions Handshake
* **Vignesh Provides**: Gross annual rent collected and municipal taxes paid.
* **Nidhish Computes**: Statutory 30% standard deduction under Section 24(a), municipal tax relief, and home loan interest deduction under Section 24(b).

### C. Net Worth Contribution
$$\text{Property Net Worth Contribution} = \text{Estimated Market Value} - \text{Outstanding Linked Mortgage Principal}$$

---

## 6. Vignesh's Ownership Boundaries

* **I OWN**:
  * Property asset catalog, acquisition cost ledgers, capital improvement tracking, market valuation inputs, rental cash flows, and mortgage linkages.
* **I DO NOT OWN**:
  * Capital gains calculations on property sales (Owned by Nidhish).
  * Section 54/54EC rollover relief compliance (Owned by Nidhish).
  * Section 194-IA TDS verification (Owned by Nidhish).
* **I DEPEND ON**:
  * Linked home loan outstanding balance from the Liabilities module.
* **I PROVIDE**:
  * Real estate trade telemetry to Nidhish (`GET /api/v1/internal/cfo/real-estate-trades`).
  * Equity contribution to the Unified Net Worth Engine.
