# Nidhish — Personal CA, Intelligence & Tax Regulatory Domain

> **Owner**: Nidhish  
> **Domain**: Personal CA Engine — Statutory Tax Core, Property & Investment Taxes, Official Tax Rules Engine, Document Verifier, Zero-PII AI Copilot, MCP Server & Web CA Cockpit  
> **Branch**: `nidhish/personal-ca-engine` (zero edits outside `nidhish/`)

---

## 1. Status & What Is Implemented

All modules in Nidhish's domain are implemented in **Python 3.13** with strict integer-`paise` arithmetic (`₹1.00 = 100 paise`), backward-compatible with Vignesh's Express CFO server (`src/domain/types.ts`).

| Module | Package / Entry Point | Highlights |
| :--- | :--- | :--- |
| **Versioned Tax Rules & 2025 Act Crosswalk** | `nidhish/tax_engine/rules.py`, `nidhish/tax_rules/FY_*.json` | `FY 2024-25`, `FY 2025-26`, and `FY 2026-27` (`Tax Year 2026-27`) + 18-section `1961 → 2025` crosswalk + CBDT CII table (`2001-02` to `2026-27`) |
| **Official Tax Rules Update Engine** | `nidhish/rule_updater/` | 7-check deterministic `RuleValidator` (gov-domain allowlist, SHA-256 hash, FY/AY alignment, numeric bounds, statutory hierarchy, scope), SQLite immutable audit trail (`CHG-YYYY-NNNN`), rollback, fail-safe feed monitor, user tax-delta notifier |
| **Capital Gains & Harvesting Engine** | `nidhish/tax_engine/capital_gains.py` | Sec 111A STCG (20%), Sec 112A LTCG (12.5% above ₹1.25L), Jan 31 2018 grandfathering, STCL/LTCL set-off, SGB exemption, IPO listing gains, tax-free LTCG & tax-loss harvesting |
| **Real Estate & Rental Tax Engine** | `nidhish/tax_engine/real_estate.py` | Dual-method pre-July 23, 2024 LTCG optimizer (12.5% flat vs 20% CII indexed), Sec 54 (₹10 Cr cap), Sec 54EC (₹50L cap), Sec 194-IA 1% TDS, Sec 24(a) 30% & Sec 24(b) rental math |
| **Deposits & Loan Tax Relief** | `nidhish/tax_engine/deposits_loans.py` | FY-aware Sec 194A TDS thresholds (`₹40k/₹50k` → `₹50k/₹1L`), Sec 80TTA/80TTB, Sec 24(b) ₹2L, Sec 80C ₹1.5L, Sec 80E uncapped |
| **5-Head Statutory Aggregator & TDS Reconciler** | `nidhish/tax_engine/statutory_engine.py`, `tds_reconciler.py` | All 5 heads (incl. Sec 44ADA 50%), surcharge + marginal relief (25% New Regime cap), Sec 87A normal-only rebate, Old vs New break-even finder, Form 16/16A/26AS/AIS reconciler, quarterly Advance Tax schedule (Sec 234B), ITR pre-fill JSON |
| **Statement Parser & Zero-Silent-Error Verifier** | `nidhish/ingestion/` | Ephemeral in-memory CSV & PDF parser with SHA-256 duplicate fingerprinting + running-balance check; Form 16 tri-state verifier (`accept` \| `send_for_review` \| `abstain`) |
| **Zero-PII Vault & Secret Guard** | `nidhish/security/pii_scrubber.py` | Reversible masking for PAN, TAN, Aadhaar, IFSC, UPI ID, phone, email, survey no., bank accounts; hard-blocks UPI PIN, ATM PIN, CVV, OTP & net banking passwords |
| **Vignesh CFO Bridge Client** | `nidhish/integrations/cfo_client.py` | Calls Vignesh's exact camelCase endpoints on `:3000` + `PATCH /api/net-worth/tax-provision` sync, with deterministic `demo_fallback` when offline |
| **Zero-Key AI, 6-Pillar Savings Optimizer & Copilot** | `nidhish/copilot/` | Ranked 6-Pillar Money-Saving Plan (`SAVE` / `INVEST` / `PROTECT` / `REDUCE_DEBT` / `OPTIMIZE_TAX` / `REACH_GOALS`), **Copy Zero-PII Dossier**, loopback-only **Local Ollama / LM Studio** multi-turn chat, prompt inspector drawer |
| **FinPilot MCP Server** | `nidhish/mcp_server/server.py` | Official Python `FastMCP` server exposing **9 read-only, Zero-PII tools** (incl. `finpilot_get_savings_plan` & `finpilot_get_scrubbed_dossier`) & 2 resources (`finpilot://tax-rules/status`, `finpilot://audit-log/recent`) |
| **FastAPI Service & FinPilot-Matched Dual-Theme UI** | `nidhish/api/`, `nidhish/web/index.html`, `nidhish/run_server.py` | All internal CA contracts + public endpoints + Zero-Key **Connect Your AI** modal + Light / Warm Obsidian Dark shell with Global Privacy Toggle |

---

## 2. Quickstart

```bash
# 1. Install Python dependencies (if not already installed)
pip install -r nidhish/requirements.txt

# 2. Run the full test suite (all unit, integration, MCP & API tests)
python -m unittest discover -s nidhish/tests -v

# 3. Start the Personal CA API & Web Cockpit (http://127.0.0.1:8000)
python -m nidhish.run_server
```

### Live Bridge with Vignesh's Personal CFO Server
1. Start Vignesh's server: `npm start` (runs on `http://localhost:3000`).
2. Start Nidhish's server: `python -m nidhish.run_server` (runs on `http://127.0.0.1:8000`).
3. Nidhish's service automatically detects Vignesh's live server (`FINPILOT_CFO_BASE_URL=http://localhost:3000`), pulls real telemetry from `/api/v1/internal/cfo/*`, and syncs calculated tax provisions back via `PATCH /api/net-worth/tax-provision`.
4. If Vignesh's server isn't running, it gracefully switches to `demo_fallback` telemetry so the UI and tests always work.

---

## 3. Zero-Key AI Architecture (No API Keys Ever Required in UI)

FinPilot never asks users to paste cloud API keys into the app:
1. **Local AI (`Ollama` / `LM Studio`):** Click **Connect Your AI** in the top bar → detect models on `localhost:11434/v1` or `localhost:1234/v1` (strictly loopback-only, prevents SSRF). 100% offline and private.
2. **MCP Server (9 Read-Only Tools):** Connect FinPilot directly into Antigravity, Claude Desktop (free), Gemini CLI, or VS Code — your AI account stays inside your AI app.
3. **Deterministic 6-Pillar Savings Engine + Copy Zero-PII Dossier:** Zero setup default. Click **Copy Zero-PII Prompt** to paste an anonymized snapshot (with exact FinPilot math & ranked ₹/yr savings) directly into ChatGPT, Gemini, or Claude.

*(Optional env vars for self-hosters: `FINPILOT_LLM_PROVIDER=deterministic|ollama|gemini|groq` in `nidhish/.env.example`.)*

---

## 4. MCP Server Setup (100% Free & Open Source)

Add this snippet to any MCP-compatible client (Claude Desktop free tier, Antigravity, VS Code, Gemini CLI):

```json
{
  "mcpServers": {
    "finpilot-personal-ca": {
      "command": "python",
      "args": ["-m", "nidhish.mcp_server.server"],
      "env": {
        "FINPILOT_CFO_BASE_URL": "http://localhost:3000",
        "FINPILOT_RULES_DB_PATH": "nidhish/data/tax_rules.db"
      }
    }
  }
}
```

Test visually in the browser with zero LLM cost:
```bash
npx @modelcontextprotocol/inspector python -m nidhish.mcp_server.server
```

---

## 5. Key API Endpoints

### Internal Contracts (`Vignesh ↔ Nidhish`)
- `GET / POST /api/v1/internal/ca/tax-summary` *(supports `?sync_to_cfo=true`)*
- `POST /api/v1/internal/ca/simulate-impact`
- `GET /api/v1/internal/ca/tax-deductions/loans-deposits`
- `GET /api/v1/internal/ca/tax-rules/status`

### Public Personal CA APIs
- `POST /api/v1/ca/compare-regimes`
- `POST /api/v1/ca/tds/reconcile`
- `GET /api/v1/ca/advance-tax-schedule`
- `GET /api/v1/ca/proactive-alerts`
- `GET /api/v1/ca/savings-plan` *(6-Pillar ranked ₹/yr money-saving plan + dossier)*
- `GET /api/v1/ca/copilot/dossier` *(Zero-PII anonymized snapshot prompt)*
- `GET /api/v1/ca/copilot/local-llm/status` *(loopback-only Ollama/LM Studio model probe)*
- `GET /api/v1/ca/itr-prefill`
- `GET /api/v1/ca/rules/proposals`, `POST /api/v1/ca/rules/propose`, `POST /api/v1/ca/rules/{id}/approve`, `POST /api/v1/ca/rules/rollback`, `GET /api/v1/ca/rules/audit-log`
- `POST /api/v1/ca/ingestion/parse-statement`, `POST /api/v1/ca/ingestion/verify-tax-doc`
- `POST /api/v1/ca/copilot/ask`, `POST /api/v1/ca/copilot/stream` *(SSE)*
- `GET /health` and `GET /api/v1/ca/health`

---

## 6. Ownership Boundaries & Safety

- **I OWN**: Official Tax Rules Engine, Versioned FY Rules & Audit Logs, Core 5-Head Statutory Tax Engine, Real Estate & Equity Capital Gains, Deposit & Loan Tax Relief, TDS/26AS/AIS Reconciliation, Ephemeral Statement Ingestion & Tri-State Document Verification, Zero-PII Scrubber, AI Copilot, MCP Server, and CA Cockpit UI.
- **I DO NOT OWN (Owned by Vignesh)**: Double-entry ledger, merchant/subscription normalization, FD/RD compounding, FIFO trade matching, property cost-basis vault, loan amortization, and unified Net Worth engine.
- **Never Stores Sensitive Credentials**: FinPilot hard-blocks UPI PINs, ATM PINs, card CVVs, OTPs, and net banking passwords.
- **Statutory Disclaimer**: All tax calculations, exemption simulations, and AI explanations are for informational and educational guidance only, and do NOT constitute certified Chartered Accountancy or legal advice.

---

## 7. Completed Development Checklist

- [x] Versioned tax rules (`FY 2024-25`, `FY 2025-26`, `FY 2026-27` Tax Year) + SQLite `versioned_tax_rules` & `tax_rule_audit_log`.
- [x] Deterministic 7-check rule validation engine with gov-domain allowlist, SHA-256 hashes, conflict hierarchy & rollback.
- [x] Official source fail-safe monitor, regulatory parser & user tax-delta impact notifier.
- [x] Section 54 / Section 54EC real estate exemption & dual-method indexation optimizer + Section 194-IA TDS.
- [x] Section 111A (20% STCG) and Section 112A (12.5% LTCG) calculators + grandfathering + harvesting analyzer.
- [x] Section 24(a) standard 30% deduction and Section 24(b) loan interest relief for rental income.
- [x] Section 80TTA, Section 80TTB, FY-aware Section 194A TDS, Section 80C & Section 80E engines.
- [x] 5-head aggregator, surcharge with marginal relief, Form 16/16A/26AS/AIS reconciler, Advance Tax schedule & ITR pre-fill JSON.
- [x] Ephemeral CSV/PDF statement parser + Zero-Silent-Error Form 16 tri-state verifier (`accept` / `send_for_review` / `abstain`).
- [x] Reversible Zero-PII scrubber + hard-blocking prohibited-credential guard.
- [x] Live HTTP client consuming Vignesh's `/api/v1/internal/cfo/*` endpoints + `PATCH /api/net-worth/tax-provision` sync.
- [x] Free-tier LLM router + 11-question AI Copilot with 7-part CFO cards & Generative UI widgets.
- [x] FinPilot Personal CA MCP Server (`FastMCP`, 7 tools, 2 resources).
- [x] FastAPI service + 5-tab obsidian & copper-ember web cockpit with prominent CA disclaimer.
