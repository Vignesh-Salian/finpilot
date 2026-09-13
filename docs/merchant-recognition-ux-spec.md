# Intelligent Transaction & Merchant Recognition Specification
> **Architectural, UI/UX & Data Model Blueprint for FinPilot**

---

## 1. Executive Summary & Vision

FinPilot rejects the archaic "plain-text statement" approach of traditional banking applications. Raw transaction narrations (e.g., `UPI/NETFLIX-MUM-IND/928301/SUB`, `POS-SWIGGY-BANGALORE-9812`, `ACH-ZERODHA-BROKING-8821`) are visually noisy, ambiguous, and exhausting for users to decipher.

FinPilot introduces an **Intelligent Transaction & Merchant Recognition System** that transforms raw banking strings into rich, contextual, and recognizable financial events. Every transaction is enriched with:
* Canonical merchant identification and normalized naming (e.g., `NETFLIX.COM` $\rightarrow$ `Netflix`)
* Recognizable, high-resolution merchant brand logos and icons
* Accurate automatic categorization and transaction typing (`Subscription`, `Utility`, `Investment`, `Shopping`)
* Recurring cadence and subscription detection
* Direct integration into the **Upcoming Payments Dashboard** and **AI Financial Insights**

```
Raw Transaction
      ↓
Merchant Identification & Normalization
      ↓
Brand Logo Resolution
      ↓
Category & Transaction Type Assignment
      ↓
Recurring Pattern & Cadence Detection
      ↓
Upcoming Payments Schedule & AI Insights
```

---

## 2. Core Product Principles & Foundation

Merchant recognition is not merely a cosmetic enhancement; it serves as the foundational data backbone across multiple FinPilot domains:

```mermaid
flowchart LR
    RAW["Raw Ingested Transaction"] --> MR["Merchant Recognition & Normalization Engine"]
    MR --> CAT["Accurate Categories & Rules"]
    MR --> SUB["Recurring & Subscription Detection"]
    MR --> INV["Investment & AMC Attribution"]
    MR --> BILLS["Utilities & Bill Providers"]

    SUB --> UP["Upcoming Payments Dashboard"]
    SUB --> BUD["Budget Envelope Adjustments"]
    SUB --> AI["Contextual AI Financial Insights"]

    INV --> PORT["Portfolio & Trade Ingestion"]
    PORT --> CG["Capital Gains Engine (Nidhish)"]

    CAT --> CF["Cash Flow & P&L Reports (Vignesh)"]
```

1. **Transactions $\rightarrow$ Categories $\rightarrow$ Subscriptions $\rightarrow$ Budgets $\rightarrow$ Cash Flow $\rightarrow$ AI Insights $\rightarrow$ Financial Reports**: Normalized merchant entities allow the system to group spending across accounts, cards, and payment modes with zero manual tagging.
2. **Investments $\rightarrow$ Broker/AMC Identification $\rightarrow$ Investment Transactions $\rightarrow$ Portfolio Tracking**:
   * Recognizes brokerages and fund houses (e.g. *Zerodha, Groww, AngelOne, HDFC Mutual Fund, Nippon India AMC*).
   * Automatically routes trades and SIP debits into Vignesh's investment portfolio and Nidhish's capital gains tracker.
3. **Bills $\rightarrow$ Provider Identification $\rightarrow$ Recurring Bill Detection $\rightarrow$ Upcoming Payments**:
   * Identifies power distributors, telecommunication operators, and municipal services (e.g. *BESCOM, Tata Power, Airtel Broadband, JioFiber*).
   * Flags variable utility bills and forecasts upcoming due dates.

---

## 3. Merchant Normalization & Logo Resolution

### A. Canonical Normalization Logic
Raw transaction strings vary drastically across banks, payment gateways, and UPI handles. The normalizer matches noisy patterns to canonical brand entities:

| Raw Narration Variant | Resolved Canonical Merchant | Brand Logo Asset | Default Category | Transaction Type |
| :--- | :--- | :--- | :--- | :--- |
| `NETFLIX.COM`, `Netflix Mumbai`, `UPI/NETFLIX/IND/9182` | **Netflix** | `assets/merchants/netflix.svg` | Entertainment | Subscription |
| `SPOTIFY-INDIA-PAY`, `Spotify AB Stockholm`, `UPI/SPOTIFY` | **Spotify** | `assets/merchants/spotify.svg` | Entertainment | Subscription |
| `AMZN Mktp IN`, `Amazon Seller Services`, `AMAZON PAY` | **Amazon** | `assets/merchants/amazon.svg` | Shopping / Ecommerce | Expense |
| `SWIGGY BANGALORE`, `Swiggy Instamart`, `BUNDL TECH SWIGGY` | **Swiggy** | `assets/merchants/swiggy.svg` | Food & Dining | Expense |
| `GOOGLE *Google One`, `GOOGLE STORAGE G.CO/HELPPAY` | **Google One** | `assets/merchants/google-one.svg` | Digital Services | Subscription |
| `ZERODHA BROKING LTD`, `ACH-ZERODHA-FUNDS` | **Zerodha** | `assets/merchants/zerodha.svg` | Investments | Capital Transfer |
| `HDFC ASSET MANAGEMENT CO`, `HDFC MF SIP ACH` | **HDFC Mutual Fund**| `assets/merchants/hdfc-mf.svg` | Investments | Mutual Fund SIP |
| `BESCOM ELECTRICITY BILL`, `BESCOM BANGALORE` | **BESCOM** | `assets/merchants/bescom.svg` | Utilities | Recurring Bill |

### B. Logo Resolution Fallback Hierarchy
1. **Primary**: High-resolution vector SVG from the local curated brand repository.
2. **Secondary**: Authorized CDN / Clearbit / Brandfetch API lookup cached locally.
3. **Fallback Glyph**: A high-contrast, category-specific icon (e.g. lightning bolt for Utilities, shopping cart for Groceries) encased in a rounded brand-colored badge with the merchant's first letter.

---

## 4. Subscription & Recurring Payment Detection

### A. Detection Engine Heuristics
FinPilot identifies subscriptions and recurring bills dynamically from transaction histories rather than forcing manual entry:
1. **Interval Periodicity**: Analyzes recurring date delta clusters ($28\text{--}31$ days for monthly, $88\text{--}92$ days for quarterly, $360\text{--}366$ days for annual).
2. **Amount Consistency**:
   * *Fixed Subscriptions*: Exact amount match ($\pm 0\%$, e.g., Netflix ₹649/month, Spotify ₹119/month).
   * *Variable Utility Bills*: Elastic amount matching ($\pm 25\%$ variation, e.g., electricity bills fluctuating seasonally between ₹1,400 and ₹1,900).
3. **Descriptor Invariance**: Matching normalized merchant IDs and payment handles over 2+ consecutive billing cycles.

### B. Subscription Lifecycle & Analytics
For every detected subscription, FinPilot computes:
* **Cadence**: `WEEKLY` | `MONTHLY` | `QUARTERLY` | `ANNUAL`
* **Recurring Amount**: ₹649/month
* **Next Expected Charge Date**: e.g., `12 Oct 2026`
* **Estimated Annual Cost**: $\text{Monthly Amount} \times 12$ (e.g. ₹649 $\times$ 12 = **₹7,788/year**)
* **Active Status**: `DETECTED` $\rightarrow$ `CONFIRMED_BY_USER` $\rightarrow$ `ACTIVE` $\rightarrow$ `PAUSED` $\rightarrow$ `CANCELLED`

---

## 5. UI/UX Specification: AI-First Dark Fintech Aesthetic

The user interface adheres to a **premium, AI-first dark fintech design language** optimized for data density, visual hierarchy, and focus.

### Color Palette Tokens
* **Base Background**: `#0B0F0E` (Deep green-black obsidian)
* **Card Surface**: `#131B18` with subtle 1px border (`#1F2E29`)
* **Card Hover Surface**: `#182420` with bright border highlight (`#2A4038`)
* **Primary Accent**: `#10B981` (Emerald Mint)
* **Secondary Accent**: `#34D399` (Soft Green)
* **Text Primary**: `#F8FAFC` (Pure High-Contrast White)
* **Text Muted**: `#94A3B8` (Cool Grey) / `#64748B` (Dark Slate)
* **Urgency Indicators**:
  * 🔴 **Imminent (< 48 hrs)**: `#EF4444` / Crimson
  * 🟢 **Upcoming (3–7 days)**: `#10B981` / Emerald
  * 🔵 **Later (8+ days)**: `#3B82F6` / Cobalt

---

### Dashboard Component 1: Upcoming Payments / Subscriptions

Positioned prominently in the CFO Dashboard, this card gives the user proactive visibility into upcoming cash outflows:

```text
+-----------------------------------------------------------------------------------------+
|  UPCOMING PAYMENTS & SUBSCRIPTIONS                                [ View All / Manage ] |
|  Total Expected (Next 30 Days): ₹3,418                                                  |
+-----------------------------------------------------------------------------------------+
|                                                                                         |
|  🔴  [LOGO]  Netflix           Monthly Subscription     ₹649        Tomorrow, 14 Sep    |
|  🟢  [LOGO]  Spotify           Individual Plan          ₹119        In 2 days, 15 Sep   |
|  🔵  [LOGO]  Google One        2TB Cloud Storage        ₹130        In 5 days, 18 Sep   |
|  🔵  [LOGO]  BESCOM            Electricity (Est.)      ₹1,620       In 9 days, 22 Sep   |
|  🔵  [LOGO]  Airtel Fiber      Broadband 200Mbps        ₹900        In 12 days, 25 Sep  |
|                                                                                         |
|  [ + Add Subscription Manually ]                   [ ⚡ Optimize Subscriptions with AI ] |
+-----------------------------------------------------------------------------------------+
```

---

### Dashboard Component 2: Recent Transactions with Merchant Logos

Transactions are displayed with high contrast, recognizable brand logos, clean typography, and transaction badges:

```text
+-----------------------------------------------------------------------------------------+
|  RECENT TRANSACTIONS                                                  [ Filter | Export ]|
+-----------------------------------------------------------------------------------------+
|                                                                                         |
|  [ NETFLIX LOGO ]  Netflix               Entertainment      −₹649       11 Sep 2026     |
|                    Recurring Subscription                   [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ SWIGGY LOGO ]   Swiggy                Food & Dining      −₹482       10 Sep 2026     |
|                    Delivery · UPI HDFC                      [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ ZERODHA LOGO ]  Zerodha               Investments      −₹15,000      09 Sep 2026     |
|                    Fund Transfer · Demat                    [ Completed ]       [ ··· ] |
|                                                                                         |
|  [ TECH CORP LOGO] Tech Corp Inc         Salary Credit    +₹2,50,000    01 Sep 2026     |
|                    Monthly Salary · ACH                     [ Cleared ]         [ ··· ] |
|                                                                                         |
+-----------------------------------------------------------------------------------------+
```

#### Visual Anatomy of Each Transaction Row
1. **Merchant Brand Icon** (40x40px rounded container with subtle border).
2. **Merchant Name** (Semi-bold, `#F8FAFC`, e.g. `Netflix`).
3. **Transaction Context / Payment Method** (Muted `#94A3B8`, e.g. `Recurring Subscription` or `Delivery · UPI HDFC`).
4. **Category Pill** (`Entertainment`, `Food & Dining`, `Investments`).
5. **Amount & Direction** (Debit: `−₹649` in `#F8FAFC`, Credit: `+₹2,50,000` in `#10B981`).
6. **Transaction Status Badge** (`Completed`, `Pending`, `Reconciled`).
7. **Date** (`11 Sep 2026`).
8. **More Action Trigger** (`···` button opening split, re-categorize, receipt attach).

---

## 6. AI Financial Insights Integration

The intelligence generated by merchant normalization and subscription detection directly grounds FinPilot's conversational AI assistant.

### Realistic Grounding Principle
The AI copilot **never fabricates usage figures or estimates**. It operates strictly on detected transaction cadences and verified amounts.

### Sample Insights Generated
* **Subscription Audit & Creep Alert**:
  > *"You currently spend **₹1,248/month** on digital entertainment subscriptions. Netflix has been charged every month for the last 6 months (₹649/mo). You also have Spotify (₹119/mo) and YouTube Premium (₹149/mo). Review your active subscriptions to see if any are underutilized."*
* **Annualized Cost Perspective**:
  > *"Your detected recurring subscriptions total **₹14,976 per year**. Would you like to allocate this into your annual budget envelope?"*
* **Price Hike Detection**:
  > *"Alert: Google One charged ₹130 this month compared to ₹110 last month (+18% price revision). Your upcoming payments forecast has been adjusted accordingly."*

---

## 7. Data Models & Schemas (Conceptual Specification)

### A. Merchant Entity Schema (`merchants`)
```sql
CREATE TABLE merchants (
    id                     VARCHAR(64) PRIMARY KEY,
    canonical_name         VARCHAR(128) NOT NULL,
    brand_slug             VARCHAR(64) UNIQUE NOT NULL,
    logo_path              VARCHAR(255),
    brand_color_hex        VARCHAR(7),
    default_category_id    VARCHAR(64) REFERENCES categories(id),
    default_tx_type        VARCHAR(32), -- 'SUBSCRIPTION', 'EXPENSE', 'UTILITY', 'INVESTMENT'
    website_domain         VARCHAR(128),
    created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### B. Normalized Transaction Schema (`transactions` Extension)
```sql
-- Extended fields for the existing transaction ledger
ALTER TABLE transactions ADD COLUMN merchant_id VARCHAR(64) REFERENCES merchants(id);
ALTER TABLE transactions ADD COLUMN raw_merchant_narration TEXT;
ALTER TABLE transactions ADD COLUMN is_recurring BOOLEAN DEFAULT FALSE;
ALTER TABLE transactions ADD COLUMN subscription_id VARCHAR(64);
```

### C. Subscription Schedule Schema (`subscriptions`)
```sql
CREATE TABLE subscriptions (
    id                     VARCHAR(64) PRIMARY KEY,
    user_id                VARCHAR(64) NOT NULL,
    merchant_id            VARCHAR(64) REFERENCES merchants(id),
    billing_cadence        VARCHAR(32) NOT NULL, -- 'MONTHLY', 'ANNUAL', 'QUARTERLY'
    expected_amount        BIGINT NOT NULL, -- In paise/cents
    currency               VARCHAR(3) DEFAULT 'INR',
    next_expected_date     DATE NOT NULL,
    is_variable_amount     BOOLEAN DEFAULT FALSE,
    status                 VARCHAR(32) DEFAULT 'ACTIVE', -- 'ACTIVE', 'PAUSED', 'CANCELLED'
    annualized_cost        BIGINT NOT NULL,
    last_billed_date       DATE,
    created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

## 8. Security & Data Isolation Invariants

1. **Credential Prohibition**: FinPilot must **never** request, store, or process **UPI PINs, ATM PINs, Card CVVs, OTPs, or Banking Passwords**.
2. **Metadata-Only Ingestion**: Merchant identification operates exclusively on authorized transaction narrations, timestamps, and amounts legitimately provided via statements or authorized Account Aggregator feeds.
3. **Tenant Data Isolation**: Subscriptions and recognized merchant associations are strictly scoped to the authenticated user's session (`WHERE user_id = :current_user`).

---

## 9. Development Ownership & Phasing

* **Vignesh's Ownership**:
  * Normalization pattern matching engine & merchant dictionary.
  * Logo asset management and fallback renderer.
  * Subscription cadence detection heuristics and database tables.
  * Upcoming Payments dashboard widget and Recent Transactions row UI.
* **Nidhish's Ownership**:
  * Passing raw merchant narrations from bank statements / Account Aggregator feeds.
  * Ingesting broker/AMC investment trades into the capital gains engine.
  * Feeding subscription metrics into the AI Financial Assistant RAG pipeline.
