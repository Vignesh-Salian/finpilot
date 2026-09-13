# Official Tax Rules Update Engine Architecture

> **Authoritative, Validated & Versioned Tax Rule Intelligence for FinPilot**

---

## 1. System Vision & Purpose

Tax laws, slab thresholds, deduction ceilings, surcharge rates, and capital gains exemptions undergo regular statutory amendments through Union Budgets, Central Board of Direct Taxes (CBDT) circulars, and Ministry of Finance gazette notifications.

Most financial applications either hard-code tax rules—leading to stale, inaccurate calculations—or rely on unverified third-party blogs, news aggregators, and social media commentary.

**FinPilot strictly enforces an Authoritative Regulatory Pipeline**:
* Authoritative Indian government publications are the **exclusive** permissible sources of truth.
* No rule change is ever introduced from blogs, news summaries, or unverified financial portals.
* AI is utilized solely as an extraction parser and summarizer—**never** as an unverified authority. Every extracted rule must pass through a strict deterministic validation and approval layer before entering production.
* Tax rules are **strictly versioned** by Financial Year (FY) and Assessment Year (AY), preserving full historical calculation integrity.

---

## 2. High-Level Ingestion & Validation Pipeline

```mermaid
flowchart TD
    subgraph S1 ["1. Authoritative Government Sources"]
        MOF["Ministry of Finance"]
        CBDT["Central Board of Direct Taxes (CBDT)"]
        ITD["Income Tax Department"]
        BUDGET["Official Union Budget Gazette"]
        CIRCULARS["Official Circulars & Notifications"]
    end

    subgraph S2 ["2. Source Monitoring & Ingestion"]
        MONITOR["Official Source Monitor (RSS/APIs/Feeds)"]
        DOC_RETRIEVAL["Document & Gazette Notification Retrieval"]
    end

    subgraph S3 ["3. Extraction & AI Parsing"]
        AI_PARSER["AI Regulatory Parser (LLM)"]
        PROPOSED_RULE["Structured Proposed Rule Object"]
    end

    subgraph S4 ["4. Deterministic Validation Engine"]
        VAL_AUTH["Source Authenticity & Hash Check"]
        VAL_DATES["Effective Date & FY/AY Alignment"]
        VAL_NUM["Numerical Range & Unit Checks"]
        VAL_CONFLICT["Conflict & Regression Detection"]
        APPROVAL{"Verification & Approval Gate"}
    end

    subgraph S5 ["5. Production Datastore & Calculation"]
        RULE_DB[("Versioned Tax Rules Database (FY 2024-25, FY 2025-26, ...)")]
        AUDIT_LOG[("Immutable Tax Rule Change Audit Trail")]
        TAX_ENGINE["Tax Calculation Engine"]
        NOTIF["User Impact Notification Engine"]
    end

    MOF --> MONITOR
    CBDT --> MONITOR
    ITD --> MONITOR
    BUDGET --> MONITOR
    CIRCULARS --> MONITOR

    MONITOR --> DOC_RETRIEVAL
    DOC_RETRIEVAL --> AI_PARSER
    AI_PARSER --> PROPOSED_RULE

    PROPOSED_RULE --> VAL_AUTH
    VAL_AUTH --> VAL_DATES
    VAL_DATES --> VAL_NUM
    VAL_NUM --> VAL_CONFLICT
    VAL_CONFLICT --> APPROVAL

    APPROVAL -- Approved --> RULE_DB
    APPROVAL -- Audit Log Entry --> AUDIT_LOG
    RULE_DB --> TAX_ENGINE
    RULE_DB --> NOTIF
```

---

## 3. Authoritative Government Sources

FinPilot prioritizes official Indian government sources relevant to taxation:

1. **Income Tax Department of India** (`incometax.gov.in`): Official press releases, statutory forms, and taxpayer instructions.
2. **Central Board of Direct Taxes (CBDT)**: Statutory notifications, circulars, clarification orders, and advance rulings.
3. **Ministry of Finance (FinMin)** (`finmin.nic.in`): Press information bureau releases, gazette notifications, and economic division updates.
4. **Official Union Budget Documents** (`indiabudget.gov.in`): Finance Bills, Explanatory Memoranda, and enacted Finance Acts.
5. **The Gazette of India** (`egazette.gov.in`): Official statutory notifications of enacted law and commencement dates.

### Engineering & Compliance Standards for Retrieval
* **Official Feeds First**: The system must prioritize officially supported APIs, RSS feeds, downloadable gazette PDFs, or notification webhooks.
* **Terms & Legal Compliance**: Where automated fetching is implemented, it must strictly comply with website terms of service, `robots.txt` rules, rate-limiting constraints, and applicable Indian cyber and information technology laws.
* **No Unverified Third-Party Sources**: Blogs, unofficial tax calculators, social media posts, and news aggregator articles are strictly prohibited as sources for rule updates.

---

## 4. "Never Blindly Trust AI" Architectural Mandate

While Large Language Models (LLMs) excel at natural language parsing and regulatory summarization, **AI output must NEVER automatically become a production tax rule without passing through deterministic validation**.

```
Official Government Document 
       ↓ 
AI Parser (Extracts parameters, summaries, and affected scopes)
       ↓ 
Proposed Rule Change (Unverified Candidate)
       ↓ 
Validation Engine (Deterministic rules, schema checks, conflict analysis)
       ↓ 
Verification / Approval Gate (Automated invariant verification & sign-off)
       ↓ 
Production Tax Rule (Committed to Versioned Rules Database)
```

### Deterministic Validation Checks
The validation engine performs automated checks before any proposed rule is eligible for activation:
1. **Source Authenticity**: Verifies cryptographic hash, digital signature (where available), and publication provenance from an authorized government domain.
2. **Effective Date & Applicability Timeline**: Verifies commencement dates, retrospective clauses, and sunset/expiry dates.
3. **Financial Year (FY) & Assessment Year (AY) Alignment**: Validates that FY and AY are correctly paired (e.g. FY 2026-27 corresponds to AY 2027-28).
4. **Rule Type & Schema Validation**: Verifies that the rule maps to known taxonomy (e.g. `SLAB_RATE`, `SURCHARGE`, `CESS`, `DEDUCTION_LIMIT`, `REBATE_87A`, `STCG_RATE`, `LTCG_RATE`, `TDS_THRESHOLD`).
5. **Numerical & Unit Checks**: Asserts that percentage rates are within reasonable bounds ($0 \le \text{rate} \le 100$) and monetary limits are positive numbers in recognized units.
6. **Conflict & Regression Detection**: Detects collisions with active rules in the same financial year and ensures statutory hierarchy (e.g., an Act overrides an earlier circular).
7. **Applicability Scope to FinPilot**: Confirms whether the rule impacts individual/HUF personal taxation (ignoring corporate or cross-border rules outside FinPilot's scope).

---

## 5. Versioned Tax Rules Architecture

Tax rules must **never overwrite** previous rules in-place. Financial calculations are historically contextual: calculating tax for FY 2024-25 must use FY 2024-25 rules, even when computed in FY 2026-27.

### Conceptual Directory & Version Structure
```text
tax-rules/
├── FY 2024-25/
│   ├── income-slabs-old-regime.json
│   ├── income-slabs-new-regime.json
│   ├── deductions-80c-80d.json
│   ├── capital-gains.json
│   └── tds-thresholds.json
├── FY 2025-26/
├── FY 2026-27/
└── FY 2027-28/
```

### Conceptual Tax Rule Data Schema
Each tax rule contains complete statutory metadata:

```json
{
  "rule_id": "RULE_IN_FY26_NEW_SLAB_03",
  "rule_type": "INCOME_TAX_SLAB",
  "regime": "NEW_REGIME",
  "financial_year": "2026-2027",
  "assessment_year": "2027-2028",
  "slab_min": 70000000,
  "slab_max": 100000000,
  "rate_pct": 10.0,
  "unit": "PERCENTAGE",
  "effective_date": "2026-04-01",
  "expiry_date": "2027-03-31",
  "applicability": "INDIVIDUAL_RESIDENT",
  "source": "Ministry of Finance",
  "source_document": "Finance Act 2026, Section 2",
  "source_publication_date": "2026-03-28",
  "retrieved_date": "2026-03-29T08:30:00Z",
  "verification_status": "VERIFIED",
  "rule_version": "v1.2",
  "previous_rule_version": "v1.1"
}
```

---

## 6. Tax Rule Change History & Audit Trail

The platform maintains an immutable audit log of all rule updates. For every change, the system can answer:
* **What changed?** (Attribute name and semantic description)
* **When was it published?** (Official government publication date)
* **When did it become effective?** (Statutory enforcement date)
* **Which financial year does it apply to?** (Target FY/AY)
* **What was the previous value?** (Prior rule value/threshold)
* **What is the new value?** (Updated rule value/threshold)
* **Which official document caused the change?** (Exact gazette / circular citation)
* **Was the change verified?** (Automated verification status and checks passed)
* **Who/what approved it?** (Automated validation engine run ID or reviewer identifier)
* **Which calculation modules are affected?** (e.g. `TaxEstimator`, `AdvanceTaxScheduler`, `CapitalGainsEngine`)

### Example Audit Trail Record
```text
--------------------------------------------------------------------------------
RULE CHANGE AUDIT RECORD
--------------------------------------------------------------------------------
Change ID:             CHG-2026-0042
Rule ID:               RULE_SEC_112A_LTCG_EXEMPT
Rule Description:      Section 112A Long-Term Capital Gains Exemption Threshold
Previous Value:        ₹1,00,000 (10,000,000 paise)
New Value:             ₹1,25,000 (12,500,000 paise)
Effective Date:        2024-07-23
Financial Year:        FY 2024-2025 onwards
Source Authority:      Ministry of Finance / Parliament of India
Source Document:       Finance (No. 2) Act 2024, Schedule II
Publication Date:      2024-08-16
Status:                VERIFIED & COMMITTED
Approved By:           ValidationEngine-v2.4 (CheckSum: sha256:7f8a9...)
Affected Modules:      [CapitalGainsEngine, TaxEstimator, TaxSavingOptimizer]
--------------------------------------------------------------------------------
```

---

## 7. User Transparency & Source Attribution

FinPilot never treats calculations as a "black box." The user interface must provide transparent attribution for every tax estimate:

```text
+------------------------------------------------------------------------------+
| ESTIMATED TAX LIABILITY BREAKDOWN                                            |
+------------------------------------------------------------------------------+
| Total Estimated Tax:      ₹1,42,500                                          |
|                                                                              |
| Calculation Inputs:                                                          |
|   • Gross Taxable Income: ₹18,50,000                                         |
|   • TDS Deducted:         ₹95,000 (Form 26AS reconciled)                     |
|   • Net Capital Gains:    ₹2,20,000 (STCG: ₹1.2L @ 20%, LTCG: ₹1.0L @ 12.5%)  |
|   • Selected Regime:      New Tax Regime (Section 115BAC)                    |
|                                                                              |
| Rule Provenance:                                                             |
|   • Active Rule Version:  FY 2026-27 (v2.1)                                  |
|   • Governing Law:        Finance Act 2026, Notification No. 45/2026/CBDT    |
|   • Published Date:       2026-03-28 (Income Tax Department of India)        |
+------------------------------------------------------------------------------+
```

---

## 8. Automatic Update Lifecycle & Effective Date Handling

```
New Government Notification Published
       ↓
FinPilot Detects & Retrieves Document
       ↓
Determine Applicability to Personal Tax Scope
       ↓
AI Parser Extracts Structured Parameters
       ↓
Deterministic Validation Engine Asserts Integrity
       ↓
Approval Gate Verified
       ↓
New Rule Version Created in Tax Rules Database
       ↓
Tax Calculation Engine Evaluates Effective Dates
       ↓
Proactive User Impact Assessment Conducted
       ↓
Affected Users Receive Contextual Notification
```

### Effective Date Invariance
* Newly gazetted rules do **not** automatically alter calculations for past or out-of-scope periods.
* Rules with prospective effective dates (e.g. published in February for the upcoming April 1 FY) are queued and activated only on their statutory commencement date.
* Historical calculations for previous fiscal years continue using the exact rules in effect during those years.

---

## 9. Proactive User Notifications on Regulatory Changes

When a validated rule change is committed, the notification system identifies users whose projected tax liabilities are altered and dispatches a personalized notification:

> **Notification Example**:
> 
> **Title**: Official Tax Rule Update: Long-Term Capital Gains Exemption Increased  
> **Summary**: The statutory annual exemption limit for LTCG under Section 112A has been revised from ₹1,00,000 to ₹1,25,000.  
> **Effective Date**: Effective from FY 2024-25 (Finance Act).  
> **Impact on Your Portfolio**: Based on your realized equity gains of ₹1,80,000 this year, your taxable capital gains are reduced by ₹25,000, lowering your estimated tax by approximately ₹3,120.  
> **Official Citation**: Finance Act Gazette Notification No. 82/2024.  
> **Advisory Note**: This estimate is provided for financial guidance. Please verify during your annual filing with a qualified Chartered Accountant.

---

## 10. Security, Reliability & Fail-Safe Architecture

1. **Source Availability Fail-Safe**:
   * If official government websites or feeds experience downtime, FinPilot must **fail safely**.
   * The platform must **never** overwrite or invalidate an existing validated rule with an empty or corrupt state due to a fetch failure.
   * Offline cached rules remain active, and a telemetry warning is flagged in the system health log.
2. **Duplicate Notification Detection**:
   * Notifications and gazettes are fingerprinted using cryptographic content hashes (`sha256`) to prevent redundant processing.
3. **Rollback Capability**:
   * If a government circular is subsequently stayed, amended, or superseded by a higher statutory authority (e.g. court order or errata notification), FinPilot supports point-in-time rule rollbacks to previous versions.
4. **Historical Calculation Integrity**:
   * Tax rule records are immutable. Once a financial year is finalized, its rule set is locked to guarantee reproducible calculations.
