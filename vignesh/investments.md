# Vignesh Phase 1 — Investments & Wealth Architecture

> **Domain**: Vignesh (Personal CFO & Wealth Portfolio)  
> **Scope**: Stocks, Mutual Funds, ETFs, IPOs, Bonds, G-Secs, Precious Metals, Holding Registers, Lot-Level Accounting  
> **Status**: Architecture & Design Blueprint (No Production Code)

---

## 1. Unified Investment Multi-Asset Model

FinPilot tracks capital market and wealth instruments across 8 major asset classes:
1. **Direct Stocks / Equities** (NSE / BSE listed equities)
2. **Mutual Funds** (Direct growth & regular funds across Equity, Debt, and Hybrid)
3. **Exchange Traded Funds (ETFs)** (Index, Sector, Gold, and Liquid ETFs)
4. **Initial Public Offerings (IPOs)** (Bid lifecycle, allotment status, listing gains)
5. **Government Securities (G-Secs) & T-Bills** (Sovereign fixed income)
6. **Corporate Bonds & NCDs** (Fixed coupon debt securities)
7. **Sovereign Gold Bonds (SGBs)** (2.5% semi-annual interest + tax-exempt sovereign redemption)
8. **Physical & Digital Gold** (Gold coins, jewelry, 24K digital gold holdings)

---

## 2. Core Concepts & Separation of Data Sources

To maintain complete architectural integrity, FinPilot strictly isolates **User-Entered Financial Facts** from **External Market Feeds**:

```
+------------------------------------------+       +-----------------------------------------+
|        USER-RECORDED / BROKER DATA       |       |       EXTERNAL MARKET PRICING FEEDS     |
|   (Trade Lots, Quantities, Buy Prices,   |       |   (Current NAV, Real-Time CMP, Gold     |
|    Brokerage Fees, Allotment Status)     |       |    Spot Rate, Daily Indices)            |
+--------------------+---------------------+       +--------------------+--------------------+
                     |                                                  |
                     +─────────────────────────┬────────────────────────+
                                               │
                                               ▼
                           +---------------------------------------+
                           |      VIGNESH INVESTMENT PORTFOLIO     |
                           |  • Invested Value (Cost Basis)        |
                           |  • Current Market Valuation           |
                           |  • Unrealized P&L = Value - Cost      |
                           |  • Holding Duration (Days held)       |
                           |  • Portfolio XIRR & Asset Allocation  |
                           +---------------------------------------+
```

* **Invariant**: If external market feeds fail or are unavailable, the portfolio displays the **last known price with a timestamp** and clearly marks pricing as stale. FinPilot **never invents or guesses market valuations**.

---

## 3. Conceptual Entities

### A. Investment Instrument
Catalog of unique financial assets.
* `instrument_id` (UUID): Unique asset identifier.
* `symbol` (String): e.g., `RELIANCE`, `INFY`, `HDFCBANK`.
* `isin` (String): International Securities Identification Number (e.g., `INE002A01018`).
* `name` (String): Full company/fund name (e.g., "Reliance Industries Ltd", "Parag Parikh Flexi Cap Fund").
* `asset_class` (Enum): `EQUITY_STOCK`, `MUTUAL_FUND`, `ETF`, `GOV_BOND`, `CORP_BOND`, `SGB`, `GOLD_DIGITAL`, `GOLD_PHYSICAL`.
* `sub_category` (Enum): `LARGE_CAP`, `MID_CAP`, `SMALL_CAP`, `LIQUID`, `GOLD`, `DEBT`.
* `last_market_price_paise` (BigInt): Most recent closing or live price.
* `price_updated_at` (Timestamp): Timestamp of price sync.

### B. Investment Holding (Portfolio Position)
Aggregated position for a specific user and instrument.
* `holding_id` (UUID): Unique holding record.
* `user_id` (UUID): Owner identifier.
* `instrument_id` (UUID): Target instrument.
* `total_quantity` (Decimal): Total units held (supports fractional units for MFs/Digital Gold).
* `average_buy_price_paise` (BigInt): Weighted average purchase price.
* `total_invested_cost_paise` (BigInt): Total capital deployed.
* `current_value_paise` (BigInt): `total_quantity * last_market_price_paise`.
* `unrealized_pnl_paise` (BigInt): `current_value_paise - total_invested_cost_paise`.
* `realized_pnl_paise` (BigInt): Historical cumulative realized gains.
* `dividend_income_paise` (BigInt): Total dividends received.

### C. Trade Lot (FIFO Tax Accounting)
Lot-level records required for precise capital gains tax attribution.
* `lot_id` (UUID): Unique lot identifier.
* `holding_id` (UUID): Parent holding.
* `buy_date` (Date): Execution date.
* `buy_quantity` (Decimal): Initial quantity in lot.
* `remaining_quantity` (Decimal): Unsold quantity in lot.
* `buy_price_per_unit_paise` (BigInt): Exact execution price.
* `stamp_duty_and_brokerage_paise` (BigInt): Allowable expenses on purchase.
* `is_fully_liquidated` (Boolean): True when remaining quantity reaches 0.

### D. IPO Bid Lifecycle Tracker
* `ipo_id` (UUID): Unique IPO application record.
* `user_id` (UUID): Applicant identifier.
* `company_name` (String): e.g., "Premier Energies Ltd".
* `bid_lot_quantity` (Integer): Shares applied for.
* `bid_price_paise` (BigInt): Cut-off price applied.
* `total_bid_amount_paise` (BigInt): Total blocked capital via ASBA / UPI mandate.
* `application_status` (Enum): `APPLIED`, `ALLOTTED`, `PARTIALLY_ALLOTTED`, `NOT_ALLOTTED_REFUNDED`.
* `allotted_quantity` (Integer): Shares received.
* `listing_date` (Date): Exchange listing date.
* `listing_open_price_paise` (BigInt): Opening price on Day 1.
* `listing_gain_loss_paise` (BigInt): $(\text{Listing Price} - \text{Bid Price}) \times \text{Allotted Quantity}$.

---

## 4. Integration Boundaries: Tax & Personal CFO

### A. Handshake with Nidhish's Capital Gains Engine
Vignesh provides execution details and holding periods, while Nidhish calculates statutory tax obligations:
* **Contract**: `GET /api/v1/internal/cfo/investment-trades`
* **Vignesh Provides**:
  * Instrument type (`EQUITY_STOCK`, `EQUITY_MF`, `DEBT_MF`, `GOLD`, `SGB`).
  * Trade lots: Buy date, sell date, buy price, sell price, holding duration in days.
  * IPO listing day trades.
* **Nidhish Consumes & Computes**:
  * Classifies into Short-Term Capital Gains (STCG) vs. Long-Term Capital Gains (LTCG) based on statutory holding period rules ($12$, $24$, or $36$ months).
  * Computes Section 111A STCG (@ 20%) and Section 112A LTCG (@ 12.5% above ₹1.25 Lakh exemption limit).
  * Evaluates Grandfathering clause for acquisitions before January 31, 2018.

### B. Handshake with Personal CFO
* **Asset Allocation Radar**: Evaluates portfolio balance across Equities, Debt, Gold, Cash, and Real Estate against recommended risk profiles.
* **Idle Cash & Rebalancing Alerts**: Flags excessive cash dragging returns and suggests index fund deployment.

---

## 5. Vignesh's Ownership Boundaries

* **I OWN**:
  * Instrument catalogs, user trade logs, FIFO lot allocation, portfolio value computation, P&L calculations, and IPO lifecycle registers.
* **I DO NOT OWN**:
  * Capital gains tax computations under Section 111A/112A (Owned by Nidhish).
  * Brokerage OAuth integrations and API syncs (Owned by Nidhish).
* **I DEPEND ON**:
  * External market prices (NAV/CMP feeds).
* **I PROVIDE**:
  * Trade lot telemetry to Nidhish (`GET /api/v1/internal/cfo/investment-trades`).
  * Asset valuations to the Unified Net Worth Engine.
