/* ==========================================================================
   FinPilot Unified Views Controller (Tax Planner, Capital Gains, Documents,
   Tax Rules, FinPilot AI — Personal CA Bot).
   - Zero hardcoded localhost ports (all relative /api/v1/... calls).
   - Zero interpolated inline event handlers (data-* delegation only).
   - Strict HTML escaping on all dynamic strings.
   ========================================================================== */
(function () {
  'use strict';

  const VIEW_LABELS = {
    dashboard: { navId: 'nav-dashboard', label: 'Dashboard' },
    transactions: { navId: 'nav-transactions', label: 'Transactions' },
    budgets: { navId: 'nav-budgets', label: 'Budgets' },
    subscriptions: { navId: 'nav-subscriptions', label: 'Subscriptions' },
    deposits: { navId: 'nav-deposits', label: 'Deposits (FD/RD)' },
    investments: { navId: 'nav-investments', label: 'Investments' },
    property: { navId: 'nav-property', label: 'Real Estate & Plots' },
    loans: { navId: 'nav-loans', label: 'Loans & EMI' },
    'net-worth': { navId: 'nav-net-worth', label: 'Net Worth' },
    'goals-health': { navId: 'nav-goals-health', label: 'Goals & Health' },
    'tax-planner': { navId: 'nav-tax-planner', label: 'Tax Planner' },
    'capital-gains': { navId: 'nav-capital-gains', label: 'Capital Gains' },
    documents: { navId: 'nav-documents', label: 'Documents & Import' },
    'tax-rules': { navId: 'nav-tax-rules', label: 'Tax Rules & Audit' },
    assistant: { navId: 'nav-assistant', label: 'FinPilot AI' },
    reports: { navId: 'nav-reports', label: 'Reports' },
    settings: { navId: 'nav-settings', label: 'Settings' },
  };

  const DEFAULT_FY_KEY = 'finpilot-default-fy';
  const DEFAULT_SALARIED_KEY = 'finpilot-default-salaried';
  const PROFILE_AVATAR_KEY = 'finpilot.profileAvatar';
  const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
  const ALLOWED_AVATAR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

  const MAX_PDF_BYTES = 5 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

  let chatHistory = [];
  let chatWidgetBindings = [];
  let chatMessageBindings = [];
  let lastTaxData = null;
  let lastAlerts = [];
  let lastSchedule = null;
  let lastRulesStatus = null;
  let lastTaxRulesData = null;
  let lastSavingsPlan = null;
  let balancesVisible =
    typeof window.getShowCardBalances === 'function' ? Boolean(window.getShowCardBalances()) : false;
  let backendAiState = { provider: 'deterministic', active: false, model: '', cfoBridgeStatus: '' };
  let isAiModePopoverOpen = false;
  let savedDisplayNameSnapshot = '';

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isMasked() {
    if (typeof window.getShowCardBalances === 'function') {
      balancesVisible = Boolean(window.getShowCardBalances());
    }
    return !balancesVisible;
  }

  function maskMoneyText(text) {
    const raw = String(text ?? '');
    if (!isMasked()) return raw;
    return raw.replace(
      /(?:[+\-\u2212]\s*)?₹\s*[\d,]+(?:\.\d+)?(?:\s*(?:Cr|L|K|Lakh|Lakhs|Crore|Crores))?/gi,
      '₹ ••••••'
    );
  }

  function formatInr(paise, allowMask = true) {
    if (allowMask && isMasked()) return '₹ ••••••';
    const num = Number(paise || 0);
    const sign = num < 0 ? '-' : '';
    const rupees = Math.round(Math.abs(num) / 100);
    return sign + '₹' + rupees.toLocaleString('en-IN');
  }

  function humanize(val) {
    return String(val || '')
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function rupeesInputToPaise(id) {
    const el = document.getElementById(id);
    if (!el) return 0;
    const raw = String(el.value || '').replace(/[^\d]/g, '');
    const n = Number(raw || 0);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) * 100 : 0;
  }

  function getSelectedFy() {
    const sel = document.getElementById('fp-tp-fy');
    return (sel && sel.value) || 'FY 2026-27';
  }

  function showError(bannerId, msg) {
    const el = document.getElementById(bannerId);
    if (!el) return;
    el.textContent = msg || 'Unable to reach the tax service.';
    el.classList.add('is-visible');
  }

  function clearError(bannerId) {
    const el = document.getElementById(bannerId);
    if (!el) return;
    el.textContent = '';
    el.classList.remove('is-visible');
  }

  async function fetchJson(url, init) {
    const resp = await fetch(url, init);
    const ct = resp.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await resp.json() : {};
    if (!resp.ok) {
      const msg = data.detail || data.error || `Request failed (${resp.status})`;
      const err = new Error(msg);
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  function setInlineStatus(el, text, toneClass) {
    if (!el) return;
    el.className = `fp-status-inline${toneClass ? ' ' + toneClass : ''}`;
    const textSpan = el.querySelector('.fp-status-text');
    if (textSpan) {
      textSpan.textContent = text;
    } else {
      el.textContent = text;
    }
  }

  function syncAiGreeting() {
    const el = document.getElementById('fp-ai-greeting');
    if (!el) return;
    const hr = new Date().getHours();
    const salutation = hr < 12 ? 'Good morning' : (hr < 17 ? 'Good afternoon' : 'Good evening');
    let name = '';
    if (typeof window.getFinPilotCurrentUser === 'function') {
      const user = window.getFinPilotCurrentUser();
      if (user && typeof user.displayName === 'string') name = user.displayName.trim();
    }
    if (!name) {
      try {
        name = (localStorage.getItem('finpilot-display-name') || '').trim();
      } catch {
        // Ignore storage errors
      }
    }
    el.textContent = name && name.toLowerCase() !== 'guest' ? `${salutation}, ${name}` : salutation;
  }

  function syncAiComposerState() {
    const input = document.getElementById('fp-chat-input');
    const sendBtn = document.getElementById('fp-chat-send-btn');
    if (!input) return;
    input.style.height = 'auto';
    const nextH = Math.min(160, Math.max(28, input.scrollHeight));
    input.style.height = nextH + 'px';
    input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden';
    if (sendBtn) {
      sendBtn.disabled = input.value.trim().length === 0;
    }
  }

  function closeAiModePopover(returnFocus = false) {
    const pop = document.getElementById('fp-ai-mode-popover');
    const trigger = document.getElementById('fp-ai-mode-trigger');
    if (!pop || !trigger) return;
    if (!isAiModePopoverOpen && !pop.classList.contains('is-open')) return;
    isAiModePopoverOpen = false;
    pop.classList.remove('is-open');
    pop.setAttribute('aria-hidden', 'true');
    trigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger.focus();
  }

  function toggleAiModePopover() {
    const pop = document.getElementById('fp-ai-mode-popover');
    const trigger = document.getElementById('fp-ai-mode-trigger');
    if (!pop || !trigger) return;
    if (isAiModePopoverOpen) {
      closeAiModePopover(false);
    } else {
      isAiModePopoverOpen = true;
      pop.classList.add('is-open');
      pop.setAttribute('aria-hidden', 'false');
      trigger.setAttribute('aria-expanded', 'true');
    }
  }

  function updateAiProviderBadge() {
    const pill = document.getElementById('fp-ai-provider-pill');
    const dot = document.getElementById('fp-ai-mode-dot');
    const popEngine = document.getElementById('fp-ai-popover-engine');
    const popLedger = document.getElementById('fp-ai-popover-ledger');
    if (popLedger) {
      popLedger.textContent =
        backendAiState.cfoBridgeStatus === 'live_cfo'
          ? 'Live Ledger Connected'
          : (backendAiState.cfoBridgeStatus === 'offline' ? 'Engine Offline' : 'Sample / Local Mode');
    }
    if (backendAiState.active) {
      const pretty =
        backendAiState.provider.charAt(0).toUpperCase() + backendAiState.provider.slice(1);
      const label = backendAiState.model ? `${pretty} · ${backendAiState.model}` : pretty;
      if (pill) {
        pill.textContent = pretty;
        pill.title = label;
      }
      if (dot) dot.classList.add('is-live');
      if (popEngine) popEngine.textContent = label;
      return;
    }
    if (pill) {
      pill.textContent = 'Local · Deterministic';
      pill.title = 'Deterministic local statutory & ledger reasoning';
    }
    if (dot) dot.classList.remove('is-live');
    if (popEngine) popEngine.textContent = 'Local · Deterministic';
  }

  async function refreshAiHealth() {
    if (document.body.classList.contains('portal-locked')) return;
    try {
      const h = await fetchJson('/api/v1/ca/health');
      backendAiState = {
        provider: h.llm_provider || 'deterministic',
        active: Boolean(h.llm_active),
        model: h.llm_model || '',
        cfoBridgeStatus: h.cfo_bridge_status || '',
      };
      const enginePill = document.getElementById('fp-tp-engine-pill');
      if (enginePill) {
        const live = h.cfo_bridge_status === 'live_cfo';
        enginePill.className = live ? 'fp-pill is-live' : 'fp-pill is-warn';
        const txt = enginePill.querySelector('.fp-pill-text');
        if (txt) txt.textContent = live ? 'Live Data Connected' : 'Sample Data Mode';
      }
      const dataStatus = document.getElementById('fp-settings-data-status');
      if (dataStatus) {
        const live = h.cfo_bridge_status === 'live_cfo';
        setInlineStatus(dataStatus, live ? 'Ledger Connected' : 'Sample Data Mode', live ? 'is-live' : 'is-warn');
      }
    } catch {
      backendAiState = {
        provider: 'deterministic',
        active: false,
        model: '',
        cfoBridgeStatus: 'offline',
      };
      const enginePill = document.getElementById('fp-tp-engine-pill');
      if (enginePill) {
        enginePill.className = 'fp-pill is-warn';
        const txt = enginePill.querySelector('.fp-pill-text');
        if (txt) txt.textContent = 'Tax Engine Offline';
      }
      const dataStatus = document.getElementById('fp-settings-data-status');
      if (dataStatus) {
        setInlineStatus(dataStatus, 'Engine Offline', 'is-warn');
      }
    }
    updateAiProviderBadge();
    const aiStatus = document.getElementById('fp-settings-ai-status');
    if (aiStatus) {
      if (backendAiState.active) {
        const pretty =
          backendAiState.provider.charAt(0).toUpperCase() + backendAiState.provider.slice(1);
        setInlineStatus(aiStatus, `${pretty}${backendAiState.model ? ' (' + backendAiState.model + ')' : ''}`, 'is-live');
      } else {
        setInlineStatus(aiStatus, 'Deterministic Mode', 'is-warn');
      }
    }
  }

  // --- Focused Single-View Router ---
  function openUnifiedView(viewId, explicitLabel, explicitNavId) {
    const meta = VIEW_LABELS[viewId] || VIEW_LABELS.dashboard;
    const resolvedView = VIEW_LABELS[viewId] ? viewId : 'dashboard';
    document.body.dataset.activeView = resolvedView;
    document.body.classList.remove('tax-ca-isolated');

    document.querySelectorAll('.sidebar .nav-item').forEach((el) => el.classList.remove('active'));
    const resolvedNavId = explicitNavId || meta.navId;
    const navEl = document.getElementById(resolvedNavId);
    if (navEl) navEl.classList.add('active');
    if (typeof window.syncMobileBottomNavActive === 'function') {
      window.syncMobileBottomNavActive(resolvedNavId);
    }
    if (typeof window.setMobileSidebarOpen === 'function') {
      window.setMobileSidebarOpen(false);
    }

    const askBtn = document.getElementById('header-ask-ai-btn');
    if (askBtn) askBtn.classList.toggle('is-active', resolvedView === 'assistant');

    const labelEl = document.getElementById('sticky-section-label');
    if (labelEl) labelEl.textContent = explicitLabel || meta.label;

    if (window.location.hash !== `#${resolvedView}`) {
      try {
        window.history.replaceState(null, '', `#${resolvedView}`);
      } catch {
        // Ignore history restrictions
      }
    }

    window.scrollTo({ top: 0, behavior: 'instant' });

    if (resolvedView === 'tax-planner') {
      loadTaxPlanner();
    } else if (resolvedView === 'tax-rules') {
      loadTaxRulesView();
    } else if (resolvedView === 'assistant') {
      closeAiModePopover(false);
      syncAiGreeting();
      syncAiComposerState();
      refreshAiHealth();
    } else if (resolvedView === 'settings') {
      setAvatarError('');
      syncSettingsPageUI();
      syncProfileAvatarUI();
      refreshAiHealth();
    } else if (resolvedView === 'dashboard' && typeof window.loadTaxCaData === 'function') {
      window.loadTaxCaData(false);
    }
  }

  // --- Tax Planner ---
  function buildTaxRequestPayload(syncToCfo = false) {
    return {
      financial_year: getSelectedFy(),
      salary_gross_paise: rupeesInputToPaise('fp-tp-salary'),
      deduction_80c_other_paise: rupeesInputToPaise('fp-tp-80c'),
      deduction_80d_self_paise: rupeesInputToPaise('fp-tp-80d'),
      deduction_80ccd1b_nps_paise: rupeesInputToPaise('fp-tp-nps'),
      form_16_tds_paise: rupeesInputToPaise('fp-tp-tds'),
      form_26as_tds_paise: rupeesInputToPaise('fp-tp-tds'),
      sync_to_cfo: Boolean(syncToCfo),
    };
  }

  function renderTaxPlanner() {
    const kpiRegime = document.getElementById('fp-tp-kpi-regime');
    const kpiRegimeSub = document.getElementById('fp-tp-kpi-regime-sub');
    const kpiPayable = document.getElementById('fp-tp-kpi-payable');
    const kpiPayableSub = document.getElementById('fp-tp-kpi-payable-sub');
    const kpiBreakeven = document.getElementById('fp-tp-kpi-breakeven');
    const kpiBreakevenSub = document.getElementById('fp-tp-kpi-breakeven-sub');
    const kpiTds = document.getElementById('fp-tp-kpi-tds');
    const kpiTdsSub = document.getElementById('fp-tp-kpi-tds-sub');

    if (lastTaxData) {
      if (kpiRegime) kpiRegime.textContent = lastTaxData.recommended_regime || '—';
      if (kpiRegimeSub) {
        kpiRegimeSub.textContent = `Saves ${formatInr(lastTaxData.tax_savings_paise)} vs. alternate regime`;
      }
      if (kpiPayable) kpiPayable.textContent = formatInr(lastTaxData.net_tax_payable_paise);
      const tdsRec = lastTaxData.tds_reconciliation || {};
      if (kpiPayableSub) {
        kpiPayableSub.textContent = `After ${formatInr(tdsRec.verified_tds_credit_paise || 0)} TDS credit`;
      }
      if (kpiBreakeven) kpiBreakeven.textContent = formatInr(lastTaxData.breakeven_deductions_paise || 0);
      if (kpiBreakevenSub) kpiBreakevenSub.textContent = 'Deductions for Old Regime parity';
      const hasMismatch = Array.isArray(tdsRec.mismatches) && tdsRec.mismatches.length > 0;
      if (kpiTds) kpiTds.textContent = tdsRec.status ? humanize(tdsRec.status) : (hasMismatch ? 'Mismatch Flagged' : 'Reconciled');
      if (kpiTdsSub) kpiTdsSub.textContent = lastTaxData.tax_year_label || lastTaxData.financial_year || '';

      const newTax = Number((lastTaxData.new_regime || {}).total_tax_paise || 0);
      const oldTax = Number((lastTaxData.old_regime || {}).total_tax_paise || 0);
      const maxTax = Math.max(1, newTax, oldTax);
      const cmpEl = document.getElementById('fp-tp-comparison');
      if (cmpEl) {
        cmpEl.innerHTML = `
          <div class="fp-bar-row">
            <div class="fp-bar-head"><span>New Regime</span><strong>${escapeHtml(formatInr(newTax))}</strong></div>
            <div class="fp-bar-track"><div class="fp-bar-fill ${lastTaxData.recommended_regime === 'NEW' ? '' : 'is-muted'}" style="width:${Math.round((newTax / maxTax) * 100)}%"></div></div>
          </div>
          <div class="fp-bar-row">
            <div class="fp-bar-head"><span>Old Regime</span><strong>${escapeHtml(formatInr(oldTax))}</strong></div>
            <div class="fp-bar-track"><div class="fp-bar-fill ${lastTaxData.recommended_regime === 'OLD' ? '' : 'is-muted'}" style="width:${Math.round((oldTax / maxTax) * 100)}%"></div></div>
          </div>
          <div class="fp-view-subtitle" style="margin-top:10px;">Source: ${escapeHtml(lastTaxData.source_citation || 'Income Tax Department of India')}</div>
        `;
      }

      const headsEl = document.getElementById('fp-tp-heads');
      if (headsEl) {
        const heads = lastTaxData.income_heads_paise || lastTaxData.income_heads || {};
        const rows = [
          ['Salary', heads.salary ?? heads.salary_paise ?? 0],
          ['House Property', heads.house_property ?? heads.house_property_paise ?? 0],
          ['Business / Profession', heads.business_profession ?? heads.business_profession_paise ?? 0],
          ['Capital Gains', heads.capital_gains ?? heads.capital_gains_total_paise ?? 0],
          ['Other Sources', heads.other_sources ?? heads.other_sources_paise ?? 0],
        ];
        headsEl.innerHTML = `
          <div class="fp-table-wrap"><table class="fp-table">
            <thead><tr><th>Income Head</th><th style="text-align:right;">Amount</th></tr></thead>
            <tbody>${rows.map(([label, amt]) => `<tr><td>${escapeHtml(label)}</td><td style="text-align:right;font-weight:600;">${escapeHtml(formatInr(amt))}</td></tr>`).join('')}</tbody>
          </table></div>
        `;
      }
    }

    const alertsEl = document.getElementById('fp-tp-alerts');
    if (alertsEl) {
      const items = [];
      if (lastSavingsPlan && Array.isArray(lastSavingsPlan.recommendations)) {
        lastSavingsPlan.recommendations.slice(0, 4).forEach((r) => {
          items.push({
            title: r.title,
            badge: r.priority || 'INFO',
            body: `${humanize(r.pillar)} · Est. ${formatInr(r.annual_savings_paise)}/yr savings. ${r.summary || ''}`,
          });
        });
      }
      lastAlerts.slice(0, 4).forEach((a) => {
        items.push({
          title: a.title || a.alert_id,
          badge: a.severity || 'INFO',
          body: a.summary || '',
        });
      });
      alertsEl.innerHTML = items.length
        ? items
            .map(
              (it) => `
          <div class="fp-list-item">
            <div class="fp-list-item-head"><span>${escapeHtml(it.title)}</span><span class="fp-badge ${escapeHtml(it.badge)}">${escapeHtml(humanize(it.badge))}</span></div>
            <div class="fp-list-item-body">${escapeHtml(it.body)}</div>
          </div>`
            )
            .join('')
        : '<div class="fp-view-subtitle">No active alerts or savings opportunities found for this profile.</div>';
    }

    const schedEl = document.getElementById('fp-tp-schedule');
    if (schedEl && lastSchedule) {
      const rows = Array.isArray(lastSchedule.schedule) ? lastSchedule.schedule : [];
      const note = lastSchedule.advance_tax_exemption_note
        ? `<div class="fp-view-subtitle" style="margin-bottom:8px;">${escapeHtml(lastSchedule.advance_tax_exemption_note)}</div>`
        : '';
      schedEl.innerHTML =
        note +
        (rows.length
          ? `<div class="fp-table-wrap"><table class="fp-table">
              <thead><tr><th>Installment</th><th>Due Date</th><th>Cumulative</th><th style="text-align:right;">Shortfall</th></tr></thead>
              <tbody>${rows
                .map(
                  (r) =>
                    `<tr><td><strong>${escapeHtml(r.installment || '')}</strong></td><td>${escapeHtml(r.due_date || r.label || '')}</td><td>${escapeHtml(r.cumulative_pct ?? r.cumulative_percent ?? '')}%</td><td style="text-align:right;font-weight:600;">${escapeHtml(formatInr(r.shortfall_paise ?? r.cumulative_required_paise ?? 0))}</td></tr>`
                )
                .join('')}</tbody>
            </table></div>`
          : '<div class="fp-view-subtitle">Advance tax installments are not required below ₹10,000 net tax payable.</div>') +
        `<div class="fp-view-subtitle" style="margin-top:8px;">Sec 234B est.: <strong>${escapeHtml(formatInr(lastSchedule.interest_234b_estimate_paise || 0))}</strong> · Sec 234C est.: <strong>${escapeHtml(formatInr(lastSchedule.interest_234c_estimate_paise || 0))}</strong></div>`;
    }

    const xwalkEl = document.getElementById('fp-tp-crosswalk');
    if (xwalkEl && lastRulesStatus && lastRulesStatus.section_crosswalk) {
      const entries = Object.entries(lastRulesStatus.section_crosswalk);
      xwalkEl.innerHTML = `<div class="fp-table-wrap"><table class="fp-table">
        <thead><tr><th>Topic / Section</th><th>1961 Act</th><th>2025 Act Mapping</th></tr></thead>
        <tbody>${entries
          .map(([k, v]) => {
            if (v && typeof v === 'object') {
              return `<tr><td><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(v.act_1961 || k)}</td><td>${escapeHtml(v.act_2025_ref || v.act_2025 || '')}</td></tr>`;
            }
            return `<tr><td><strong>${escapeHtml(k)}</strong></td><td>Sec ${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`;
          })
          .join('')}</tbody>
      </table></div>`;
    }
  }

  async function loadTaxPlanner(syncToCfo = false) {
    clearError('fp-tp-error');
    const body = buildTaxRequestPayload(syncToCfo);
    const qs = new URLSearchParams({
      financial_year: body.financial_year,
      salary_gross_paise: String(body.salary_gross_paise),
      deduction_80c_other_paise: String(body.deduction_80c_other_paise),
      deduction_80d_self_paise: String(body.deduction_80d_self_paise),
      deduction_80ccd1b_nps_paise: String(body.deduction_80ccd1b_nps_paise),
      form_16_tds_paise: String(body.form_16_tds_paise),
    }).toString();

    try {
      const [summary, alerts, schedule, rulesStatus, savingsPlan] = await Promise.all([
        fetchJson('/api/v1/internal/ca/tax-summary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        fetchJson('/api/v1/ca/proactive-alerts?' + qs),
        fetchJson('/api/v1/ca/advance-tax-schedule?' + qs),
        fetchJson('/api/v1/internal/ca/tax-rules/status?financial_year=' + encodeURIComponent(body.financial_year)),
        fetchJson('/api/v1/ca/savings-plan?' + qs),
      ]);
      lastTaxData = summary;
      lastAlerts = alerts.alerts || [];
      lastSchedule = schedule;
      lastRulesStatus = rulesStatus;
      lastSavingsPlan = savingsPlan;

      const enginePill = document.getElementById('fp-tp-engine-pill');
      if (enginePill) {
        const live = summary.data_source === 'live_cfo';
        enginePill.className = live ? 'fp-pill is-live' : 'fp-pill is-warn';
        const txt = enginePill.querySelector('.fp-pill-text');
        if (txt) txt.textContent = live ? 'Live Data Connected' : 'Sample Data Mode';
      }

      renderTaxPlanner();
      if (syncToCfo && typeof window.showToast === 'function') {
        const synced = summary.cfo_sync && summary.cfo_sync.synced !== false;
        window.showToast(
          synced
            ? 'Accrued tax provision synced to Net Worth.'
            : 'Tax computed, but Net Worth sync was unavailable.',
          !synced
        );
      }
      if (syncToCfo && typeof window.refreshUnifiedNetWorth === 'function') {
        window.refreshUnifiedNetWorth();
      }
    } catch (err) {
      showError('fp-tp-error', err.message || 'Tax engine is temporarily unavailable.');
    }
  }

  function loadTaxSampleProfile() {
    const map = {
      'fp-tp-salary': '1800000',
      'fp-tp-80c': '150000',
      'fp-tp-80d': '25000',
      'fp-tp-nps': '50000',
      'fp-tp-tds': '110000',
    };
    Object.entries(map).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    });
    loadTaxPlanner(false);
  }

  async function downloadItrPrefill() {
    clearError('fp-tp-error');
    const body = buildTaxRequestPayload(false);
    const qs = new URLSearchParams({
      financial_year: body.financial_year,
      salary_gross_paise: String(body.salary_gross_paise),
      deduction_80c_other_paise: String(body.deduction_80c_other_paise),
      deduction_80d_self_paise: String(body.deduction_80d_self_paise),
      deduction_80ccd1b_nps_paise: String(body.deduction_80ccd1b_nps_paise),
      form_16_tds_paise: String(body.form_16_tds_paise),
    }).toString();
    try {
      const data = await fetchJson('/api/v1/ca/itr-prefill?' + qs);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finpilot-itr-prefill-${body.financial_year.replace(/\s+/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showError('fp-tp-error', 'Could not export ITR pre-fill JSON: ' + err.message);
    }
  }

  // --- Capital Gains Simulator ---
  async function runRealEstateSim() {
    clearError('fp-cg-error');
    const out = document.getElementById('fp-re-out');
    const payload = {
      scenario_type: 'REAL_ESTATE_SALE',
      financial_year: getSelectedFy(),
      property_type: (document.getElementById('fp-re-type') || {}).value || 'LAND_PLOT',
      purchase_date: (document.getElementById('fp-re-buy-date') || {}).value || '',
      sale_date: (document.getElementById('fp-re-sell-date') || {}).value || '',
      cost_basis_paise: rupeesInputToPaise('fp-re-cost'),
      sale_proceeds_paise: rupeesInputToPaise('fp-re-proceeds'),
      sec_54_reinvestment_paise: rupeesInputToPaise('fp-re-54'),
      sec_54ec_bond_paise: rupeesInputToPaise('fp-re-54ec'),
    };
    try {
      const d = await fetchJson('/api/v1/internal/ca/simulate-impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (out) {
        const gainType = d.is_long_term ? 'Long-Term Capital Gain (LTCG)' : 'Short-Term Capital Gain (STCG)';
        out.innerHTML = `
          <div><strong>Classification:</strong> ${escapeHtml(gainType)} · ${escapeHtml(d.holding_days || 0)} days</div>
          <div><strong>Gross Capital Gain:</strong> ${escapeHtml(formatInr(d.raw_gain_paise ?? 0, false))}</div>
          <div><strong>Exemptions Applied:</strong> Sec 54 ${escapeHtml(formatInr(d.sec_54_exemption_paise || 0, false))} · Sec 54EC ${escapeHtml(formatInr(d.sec_54ec_exemption_paise || 0, false))}</div>
          <div><strong>Optimal Tax Payable:</strong> <strong style="color:var(--signal-orange);">${escapeHtml(formatInr(d.optimal_tax_paise || 0, false))}</strong> (${escapeHtml(humanize(d.recommended_method || ''))})</div>
          ${d.tds_194ia_paise ? `<div><strong>Buyer TDS (Sec 194-IA 1%):</strong> ${escapeHtml(formatInr(d.tds_194ia_paise, false))}</div>` : ''}
          ${d.notes ? `<div class="fp-view-subtitle" style="margin-top:6px;">${escapeHtml(d.notes)}</div>` : ''}
        `;
      }
    } catch (err) {
      showError('fp-cg-error', err.message);
    }
  }

  async function runEquitySim() {
    clearError('fp-cg-error');
    const out = document.getElementById('fp-eq-out');
    const payload = {
      scenario_type: 'EQUITY_TRADE',
      financial_year: getSelectedFy(),
      stcg_111a_paise: rupeesInputToPaise('fp-eq-stcg'),
      ltcg_112a_paise: rupeesInputToPaise('fp-eq-ltcg'),
    };
    try {
      const d = await fetchJson('/api/v1/internal/ca/simulate-impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (out) {
        out.innerHTML = `
          <div><strong>STCG Tax (Sec 111A @ 20%):</strong> ${escapeHtml(formatInr(d.stcg_111a_tax_paise ?? d.stcg_tax_paise ?? 0, false))}</div>
          <div><strong>LTCG Exempt Threshold (Sec 112A):</strong> ${escapeHtml(formatInr(d.ltcg_112a_exemption_used_paise ?? 0, false))}</div>
          <div><strong>LTCG Tax (Sec 112A @ 12.5%):</strong> ${escapeHtml(formatInr(d.ltcg_112a_tax_paise ?? d.ltcg_tax_paise ?? 0, false))}</div>
          <div><strong>Total Equity Capital Gains Tax:</strong> <strong style="color:var(--signal-orange);">${escapeHtml(formatInr(d.total_special_rate_tax_paise ?? d.total_tax_paise ?? 0, false))}</strong></div>
        `;
      }
    } catch (err) {
      showError('fp-cg-error', err.message);
    }
  }

  // --- Documents & Import ---
  async function runForm16Verify() {
    clearError('fp-doc-error');
    const out = document.getElementById('fp-f16-out');
    const payload = {
      employee_pan: ((document.getElementById('fp-f16-pan') || {}).value || '').trim().toUpperCase(),
      employer_tan: ((document.getElementById('fp-f16-tan') || {}).value || '').trim().toUpperCase(),
      gross_salary_paise: rupeesInputToPaise('fp-f16-gross'),
      total_deductions_paise: rupeesInputToPaise('fp-f16-ded'),
      taxable_income_paise: rupeesInputToPaise('fp-f16-taxable'),
      total_tds_deducted_paise: rupeesInputToPaise('fp-f16-tds'),
    };
    try {
      const d = await fetchJson('/api/v1/ca/ingestion/verify-tax-doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doc_type: 'FORM_16', payload }),
      });
      if (out) {
        const decisions = Array.isArray(d.decisions) ? d.decisions : [];
        out.innerHTML = `
          <div style="margin-bottom:8px;"><strong>Verification Status:</strong> <span class="fp-badge ${escapeHtml(d.overall_status)}">${escapeHtml(humanize(d.overall_status))}</span> · Invariants: <strong>${d.arithmetic_invariants_passed ? 'Passed' : 'Check Needed'}</strong></div>
          ${decisions.map((c) => `<div class="fp-view-subtitle">${c.status === 'accept' ? '✓' : '⚠'} <strong>${escapeHtml(humanize(c.field))}:</strong> ${escapeHtml((c.reasons || []).join(' '))}</div>`).join('')}
        `;
      }
    } catch (err) {
      showError('fp-doc-error', err.message);
    }
  }

  function renderStatementResult(d) {
    const out = document.getElementById('fp-stmt-out');
    if (!out) return;
    const txns = Array.isArray(d.transactions) ? d.transactions : [];
    out.innerHTML = `
      <div style="margin-bottom:8px;">Parsed <strong>${txns.length}</strong> transactions${d.duplicates_skipped ? ` · <strong>${escapeHtml(d.duplicates_skipped)}</strong> duplicates skipped` : ''}.</div>
      ${
        txns.length
          ? `<div class="fp-table-wrap"><table class="fp-table">
              <thead><tr><th>Date</th><th>Description</th><th style="text-align:right;">Amount</th></tr></thead>
              <tbody>${txns
                .slice(0, 12)
                .map(
                  (t) =>
                    `<tr><td>${escapeHtml(t.date || t.transaction_date || '')}</td><td>${escapeHtml(t.narration || t.description || '')}</td><td style="text-align:right;font-weight:600;">${escapeHtml(formatInr(t.amount_paise || 0, false))}</td></tr>`
                )
                .join('')}</tbody>
            </table></div>`
          : ''
      }
    `;
  }

  async function runCsvParse() {
    clearError('fp-doc-error');
    const csv = ((document.getElementById('fp-csv-input') || {}).value || '').trim();
    if (!csv) {
      showError('fp-doc-error', 'Paste CSV statement content first.');
      return;
    }
    try {
      const d = await fetchJson('/api/v1/ca/ingestion/parse-statement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv_content: csv, account_id: 'acc_import' }),
      });
      renderStatementResult(d);
    } catch (err) {
      showError('fp-doc-error', err.message);
    }
  }

  async function runPdfParse() {
    clearError('fp-doc-error');
    const input = document.getElementById('fp-pdf-input');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      showError('fp-doc-error', 'Select a PDF bank statement first.');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      showError('fp-doc-error', 'PDF exceeds the 5 MB maximum upload size.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const resultStr = String(reader.result || '');
        const commaIdx = resultStr.indexOf(',');
        const b64 = commaIdx >= 0 ? resultStr.slice(commaIdx + 1) : resultStr;
        const d = await fetchJson('/api/v1/ca/ingestion/parse-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdf_base64: b64, account_id: 'acc_pdf' }),
        });
        renderStatementResult(d);
      } catch (err) {
        showError('fp-doc-error', err.message);
      }
    };
    reader.onerror = () => showError('fp-doc-error', 'Could not read the selected PDF file.');
    reader.readAsDataURL(file);
  }

  // --- Tax Rules & Audit (Read-only Governance) ---
  function buildRuleUnitLookup(activeRules, proposalsList) {
    const byChecksum = new Map();
    const byRuleFy = new Map();
    const byRuleId = new Map();

    const record = (ruleId, fy, unit, checksum) => {
      if (!unit) return;
      const u = String(unit).trim().toUpperCase();
      if (!u) return;
      if (checksum) byChecksum.set(String(checksum).trim(), u);
      if (ruleId && fy) byRuleFy.set(`${ruleId}|${fy}`, u);
      if (ruleId && !byRuleId.has(ruleId)) byRuleId.set(ruleId, u);
    };

    if (Array.isArray(activeRules)) {
      activeRules.forEach((r) => record(r && r.rule_id, r && r.financial_year, r && r.unit, null));
    }
    if (Array.isArray(proposalsList)) {
      proposalsList.forEach((p) => {
        const pl = (p && p.payload) || {};
        const val = (p && p.validation) || {};
        record(pl.rule_id, pl.financial_year, pl.unit, val.checksum);
      });
    }
    return { byChecksum, byRuleFy, byRuleId };
  }

  function resolveAuditRuleUnit(auditRow, unitLookup) {
    if (auditRow && auditRow.unit) {
      return String(auditRow.unit).trim().toUpperCase();
    }
    const checksum = String((auditRow && auditRow.checksum) || '').trim();
    const ruleId = String((auditRow && auditRow.rule_id) || '').trim();
    const fy = String((auditRow && auditRow.financial_year) || '').trim();
    if (unitLookup) {
      if (checksum && unitLookup.byChecksum.has(checksum)) return unitLookup.byChecksum.get(checksum);
      if (ruleId && fy && unitLookup.byRuleFy.has(`${ruleId}|${fy}`)) {
        return unitLookup.byRuleFy.get(`${ruleId}|${fy}`);
      }
      if (ruleId && unitLookup.byRuleId.has(ruleId)) return unitLookup.byRuleId.get(ruleId);
    }
    // Safe fallback when unit metadata is unavailable: never misclassify rates/percentages/indices/counts
    const desc = `${ruleId} ${String((auditRow && auditRow.rule_description) || '')}`;
    if (/\b(rate|cess|surcharge|percent|pct|cii|index|count|days|months|years)\b/i.test(desc)) {
      return '';
    }
    const rawStr = String((auditRow && auditRow.new_value) ?? '').trim();
    if (
      /^\d+$/.test(rawStr) &&
      Number(rawStr) >= 10000 &&
      /\b(exempt|exemption|limit|threshold|deduction|rebate|cap|paise|rupee|slab)\b/i.test(desc)
    ) {
      return 'PAISE';
    }
    return '';
  }

  function formatPaiseRuleInr(paiseInt) {
    const sign = paiseInt < 0 ? '−' : '';
    const abs = Math.abs(paiseInt);
    const rupees = Math.floor(abs / 100);
    const rem = abs % 100;
    const formatted =
      rem === 0
        ? `${sign}₹${rupees.toLocaleString('en-IN')}`
        : `${sign}₹${rupees.toLocaleString('en-IN')}.${String(rem).padStart(2, '0')}`;
    return maskMoneyText(formatted);
  }

  function formatAuditRuleValue(auditRow, unitLookup) {
    const rawStr = String((auditRow && auditRow.new_value) ?? '').trim();
    if (!rawStr) {
      return { display: '—', rawTitle: 'Raw value: —' };
    }
    const unit = resolveAuditRuleUnit(auditRow, unitLookup);
    if (unit === 'PAISE' && /^-?\d+$/.test(rawStr)) {
      const paise = Number(rawStr);
      if (Number.isSafeInteger(paise)) {
        return {
          display: formatPaiseRuleInr(paise),
          rawTitle: `Raw value: ${rawStr} paise`,
        };
      }
    }
    if (unit === 'PERCENTAGE' && /^-?\d+(?:\.\d+)?$/.test(rawStr)) {
      return {
        display: `${rawStr}%`,
        rawTitle: `Raw value: ${rawStr} (${unit})`,
      };
    }
    return {
      display: rawStr,
      rawTitle: unit ? `Raw value: ${rawStr} (${unit})` : `Raw value: ${rawStr}`,
    };
  }

  function getAuditActionBadgeClass(action) {
    const norm = String(action || '').trim().toUpperCase();
    if (norm === 'COMMIT' || norm === 'APPROVE' || norm === 'APPROVED') return 'is-emerald';
    if (norm === 'REJECT' || norm === 'REJECTED' || norm === 'ROLLBACK' || norm === 'ROLLED_BACK') {
      return 'is-rose';
    }
    return 'is-slate';
  }

  function getProposalStatusMeta(status) {
    const norm = String(status || '').trim().toUpperCase();
    if (norm === 'COMMITTED' || norm === 'APPROVED') {
      return { cls: 'is-emerald', label: norm === 'APPROVED' ? 'Approved' : 'Committed' };
    }
    if (norm === 'VALIDATION_FAILED' || norm === 'REJECTED' || norm === 'FAILED') {
      return {
        cls: 'is-rose',
        label: norm === 'VALIDATION_FAILED' ? 'Validation Failed' : humanize(norm),
      };
    }
    if (norm === 'PENDING' || norm === 'PENDING_APPROVAL') {
      return { cls: 'is-amber', label: 'Pending' };
    }
    return { cls: 'is-slate', label: humanize(norm || 'Unknown') };
  }

  function renderTaxRules() {
    if (!lastTaxRulesData) return;
    const { status, proposals, audit } = lastTaxRulesData;
    const activeRules = status && Array.isArray(status.active_rules) ? status.active_rules : [];
    const list = proposals && Array.isArray(proposals.proposals) ? proposals.proposals : [];
    const rows = audit && Array.isArray(audit.audit_log) ? audit.audit_log : [];

    const countEl = document.getElementById('fp-rules-active-count');
    if (countEl && status) {
      countEl.textContent = `${status.active_rules_count || 0} Active Rules`;
    }

    const propsEl = document.getElementById('fp-rules-proposals');
    if (propsEl) {
      propsEl.innerHTML = list.length
        ? list
            .slice(0, 8)
            .map((p) => {
              const st = getProposalStatusMeta(p.status);
              const ruleId = (p.payload || {}).rule_id || '';
              return `
            <div class="fp-list-item">
              <div class="fp-list-item-head fp-proposal-head">
                <span class="fp-proposal-title"><code class="fp-mono">${escapeHtml(p.proposal_id)}</code>${ruleId ? ` <span aria-hidden="true">·</span> <span>${escapeHtml(ruleId)}</span>` : ''}</span>
                <span class="fp-badge ${st.cls}">${escapeHtml(st.label)}</span>
              </div>
              <div class="fp-list-item-body">${escapeHtml((p.payload || {}).description || '')}</div>
            </div>`;
            })
            .join('')
        : '<div class="fp-view-subtitle">No rule proposals recorded yet.</div>';
    }

    const auditEl = document.getElementById('fp-rules-audit');
    if (auditEl) {
      const unitLookup = buildRuleUnitLookup(activeRules, list);
      auditEl.innerHTML = rows.length
        ? `<div class="fp-table-wrap"><table class="fp-table fp-audit-table">
              <thead><tr><th>Change ID</th><th>Action</th><th>Rule</th><th>New Value</th><th>Source</th><th>Checksum</th></tr></thead>
              <tbody>${rows
                .map((a) => {
                  const actionCls = getAuditActionBadgeClass(a.action);
                  const valInfo = formatAuditRuleValue(a, unitLookup);
                  const fullChecksum = String(a.checksum || '');
                  const shortChecksum =
                    fullChecksum.length > 14 ? `${fullChecksum.slice(0, 14)}…` : fullChecksum;
                  return `<tr><td class="fp-nowrap"><code class="fp-mono">${escapeHtml(a.change_id)}</code></td><td class="fp-nowrap"><span class="fp-badge ${actionCls}">${escapeHtml(humanize(a.action))}</span></td><td class="fp-audit-rule-cell">${escapeHtml(a.rule_id)}</td><td class="fp-audit-val-cell" title="${escapeHtml(valInfo.rawTitle)}">${escapeHtml(valInfo.display)}</td><td class="fp-audit-src-cell">${escapeHtml(a.source_authority)}</td><td class="fp-nowrap"><code class="fp-mono fp-checksum-pill" title="${escapeHtml(fullChecksum)}">${escapeHtml(shortChecksum)}</code></td></tr>`;
                })
                .join('')}</tbody>
            </table></div>`
        : '<div class="fp-view-subtitle">No audit entries available.</div>';
    }
  }

  async function loadTaxRulesView() {
    clearError('fp-rules-error');
    try {
      const [statusOut, proposalsOut, auditOut] = await Promise.allSettled([
        fetchJson('/api/v1/internal/ca/tax-rules/status'),
        fetchJson('/api/v1/ca/rules/proposals'),
        fetchJson('/api/v1/ca/rules/audit-log?limit=50'),
      ]);

      const status = statusOut.status === 'fulfilled' ? statusOut.value : null;
      const proposals = proposalsOut.status === 'fulfilled' ? proposalsOut.value : null;
      const audit = auditOut.status === 'fulfilled' ? auditOut.value : null;

      if (!status && !proposals && !audit) {
        const firstErr =
          (proposalsOut.status === 'rejected' && proposalsOut.reason) ||
          (auditOut.status === 'rejected' && auditOut.reason) ||
          (statusOut.status === 'rejected' && statusOut.reason);
        throw firstErr || new Error('Unable to load tax rules and audit trail.');
      }

      lastTaxRulesData = { status, proposals, audit };
      if (!status && proposals) {
        const committedCount = (proposals.proposals || []).filter(
          (p) => String(p.status || '').toUpperCase() === 'COMMITTED'
        ).length;
        const countEl = document.getElementById('fp-rules-active-count');
        if (countEl) countEl.textContent = `${committedCount} Committed Rules`;
      }
      renderTaxRules();
    } catch (err) {
      showError('fp-rules-error', err.message);
    }
  }

  // --- FinPilot AI (Personal CA Bot) ---
  function renderWidget(w) {
    if (!w || typeof w !== 'object') return '';
    if (w.type === 'metric_grid' && Array.isArray(w.items)) {
      return `
        <div class="fp-widget-card">
          <div class="fp-widget-title">${escapeHtml(w.title || 'Snapshot')}</div>
          <div class="fp-widget-metrics">
            ${w.items
              .map(
                (it) =>
                  `<div class="fp-widget-metric"><div class="fp-widget-metric-label">${escapeHtml(it.label)}</div><div class="fp-widget-metric-val">${escapeHtml(maskMoneyText(it.value))}</div></div>`
              )
              .join('')}
          </div>
        </div>
      `;
    }
    if (w.type === 'comparison_bars' && Array.isArray(w.bars)) {
      const maxVal = Math.max(1, ...w.bars.map((b) => Number(b.value_paise || 0)));
      return `
        <div class="fp-widget-card">
          <div class="fp-widget-title">${escapeHtml(w.title || 'Comparison')}</div>
          ${w.bars
            .map(
              (b) => `
            <div class="fp-bar-row">
              <div class="fp-bar-head"><span>${escapeHtml(b.label)}</span><strong>${escapeHtml(maskMoneyText(b.display))}</strong></div>
              <div class="fp-bar-track"><div class="fp-bar-fill ${b.is_optimal ? '' : 'is-muted'}" style="width:${Math.round((Number(b.value_paise || 0) / maxVal) * 100)}%"></div></div>
            </div>`
            )
            .join('')}
        </div>
      `;
    }
    if (w.type === 'savings_plan' && Array.isArray(w.items)) {
      return `
        <div class="fp-widget-card">
          <div class="fp-widget-title">${escapeHtml(w.title || 'Savings Plan')}</div>
          <div class="fp-list">
            ${w.items
              .map(
                (it) =>
                  `<div class="fp-list-item"><div class="fp-list-item-head"><span>${escapeHtml(it.title)}</span><span class="fp-badge ${escapeHtml(it.priority)}">${escapeHtml(maskMoneyText(it.annual_savings))}/yr</span></div><div class="fp-list-item-body">${escapeHtml(humanize(it.pillar))}</div></div>`
              )
              .join('')}
          </div>
        </div>
      `;
    }
    return '';
  }

  function renderWidgetsMarkup(widgets) {
    return (Array.isArray(widgets) ? widgets : []).map(renderWidget).join('');
  }

  function rerenderChatWidgets() {
    chatWidgetBindings.forEach((entry) => {
      if (entry && entry.el && entry.el.isConnected) {
        entry.el.innerHTML = renderWidgetsMarkup(entry.widgets);
      }
    });
    chatMessageBindings.forEach((entry) => {
      if (entry && entry.el && entry.el.isConnected) {
        entry.el.textContent = maskMoneyText(entry.rawText);
      }
    });
  }

  function renderAiSparkBadgeHtml() {
    return `<span class="fp-msg-ai-spark" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.75L14.45 9.55L21.25 12L14.45 14.45L12 21.25L9.55 14.45L2.75 12L9.55 9.55L12 2.75Z"></path></svg></span>`;
  }

  function appendChatMessage(role, text, meta) {
    const feed = document.getElementById('fp-chat-feed');
    if (!feed) return null;
    const shell = document.getElementById('fp-chat-shell');
    const viewEl = document.getElementById('fp-view-assistant');
    if (shell) shell.classList.remove('is-empty');
    if (viewEl) viewEl.classList.add('has-messages');

    const wrap = document.createElement('div');
    wrap.className = `fp-msg ${role === 'user' ? 'is-user' : 'is-ai'}`;

    if (role === 'user') {
      wrap.innerHTML = `<div class="fp-msg-bubble">${escapeHtml(text)}</div>`;
    } else {
      const metaHtml = meta
        ? `<div class="fp-msg-ai-head">${renderAiSparkBadgeHtml()}<div class="fp-msg-meta">${escapeHtml(meta)}</div></div>`
        : '';
      wrap.innerHTML = `${metaHtml}<div class="fp-msg-bubble">${escapeHtml(text)}</div>`;
    }
    feed.appendChild(wrap);
    wrap.scrollIntoView({ behavior: 'smooth', block: 'end' });
    return wrap;
  }

  async function sendChatQuestion(rawQuestion) {
    closeAiModePopover(false);
    const input = document.getElementById('fp-chat-input');
    const q = String(rawQuestion ?? (input ? input.value : '')).trim();
    if (!q) return;
    if (input) {
      input.value = '';
      syncAiComposerState();
    }

    appendChatMessage('user', q);
    const pending = appendChatMessage('ai', 'Reviewing your verified FinPilot numbers…', 'FinPilot AI');

    const payload = {
      question: q,
      financial_year: getSelectedFy(),
      history: chatHistory.slice(-6),
    };
    const sal = rupeesInputToPaise('fp-tp-salary');
    const d80c = rupeesInputToPaise('fp-tp-80c');
    const d80d = rupeesInputToPaise('fp-tp-80d');
    if (sal > 0) payload.salary_gross_paise = sal;
    if (d80c > 0) payload.deduction_80c_other_paise = d80c;
    if (d80d > 0) payload.deduction_80d_self_paise = d80d;

    try {
      const data = await fetchJson('/api/v1/ca/copilot/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawAnswer = data.answer || '';
      chatHistory.push({ role: 'user', content: q });
      chatHistory.push({ role: 'assistant', content: rawAnswer });

      if (pending) {
        const srcLabel = data.data_source === 'live_cfo' ? 'Live Ledger' : 'Sample Data';
        const metaText = `${srcLabel} · ${data.provider_used || 'deterministic'} · ${data.pii_redactions || 0} PII scrubbed`;
        const widgets = Array.isArray(data.widgets) ? data.widgets : [];
        const previewId = 'fp-prompt-' + Date.now() + '-' + Math.floor(Math.random() * 9999);
        const promptPreview = data.scrubbed_prompt_sent
          ? `<pre class="fp-prompt-preview" id="${escapeHtml(previewId)}">${escapeHtml(data.scrubbed_prompt_sent)}</pre>`
          : '';
        pending.innerHTML = `
          <div class="fp-msg-ai-head">${renderAiSparkBadgeHtml()}<div class="fp-msg-meta">${escapeHtml(metaText)}</div></div>
          <div class="fp-msg-bubble">${escapeHtml(maskMoneyText(rawAnswer))}</div>
          <div class="fp-msg-widgets"></div>
          <div class="fp-msg-actions">
            <button type="button" class="fp-link-btn" data-fp-action="copy-text" data-copy-text="${escapeHtml(rawAnswer)}">Copy</button>
            ${data.scrubbed_prompt_sent ? `<button type="button" class="fp-link-btn" data-fp-action="toggle-prompt" data-target-id="${escapeHtml(previewId)}">Inspect Zero-PII prompt</button>` : ''}
            <button type="button" class="fp-link-btn" data-fp-action="new-chat">New chat</button>
          </div>
          ${promptPreview}
        `;
        const bubbleEl = pending.querySelector('.fp-msg-bubble');
        if (bubbleEl) {
          chatMessageBindings.push({ el: bubbleEl, rawText: rawAnswer });
        }
        const widgetsEl = pending.querySelector('.fp-msg-widgets');
        if (widgetsEl && widgets.length > 0) {
          widgetsEl.innerHTML = renderWidgetsMarkup(widgets);
          chatWidgetBindings.push({ el: widgetsEl, widgets });
        }
        pending.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    } catch (err) {
      if (pending) {
        pending.innerHTML = `
          <div class="fp-msg-ai-head">${renderAiSparkBadgeHtml()}<div class="fp-msg-meta">FinPilot AI · Unavailable</div></div>
          <div class="fp-msg-bubble">${escapeHtml(err.message || 'Unable to reach FinPilot AI right now.')}</div>
        `;
      }
    }
  }

  function resetChat() {
    closeAiModePopover(false);
    chatHistory = [];
    chatWidgetBindings = [];
    chatMessageBindings = [];
    const feed = document.getElementById('fp-chat-feed');
    if (feed) {
      feed.querySelectorAll('.fp-msg').forEach((el) => el.remove());
    }
    const shell = document.getElementById('fp-chat-shell');
    const viewEl = document.getElementById('fp-view-assistant');
    if (shell) shell.classList.add('is-empty');
    if (viewEl) viewEl.classList.remove('has-messages');
    syncAiGreeting();
    syncAiComposerState();
  }

  // --- Dedicated Settings Page ---
  function applySavedTaxDefaults() {
    try {
      const savedFy = localStorage.getItem(DEFAULT_FY_KEY);
      if (savedFy) {
        const settingsFy = document.getElementById('fp-settings-default-fy');
        const tpFy = document.getElementById('fp-tp-fy');
        const caFy = document.getElementById('ca-fy-select');
        if (settingsFy) settingsFy.value = savedFy;
        if (tpFy) tpFy.value = savedFy;
        if (caFy) caFy.value = savedFy;
      }
      const savedSal = localStorage.getItem(DEFAULT_SALARIED_KEY);
      if (savedSal !== null) {
        const isSalaried = savedSal === 'true';
        const settingsSal = document.getElementById('fp-settings-salaried');
        const caSal = document.getElementById('ca-is-salaried');
        if (settingsSal) settingsSal.checked = isSalaried;
        if (caSal) caSal.checked = isSalaried;
      }
    } catch {
      // Ignore storage errors
    }
  }

  function syncSettingsSaveButtonState() {
    const nameInput = document.getElementById('fp-settings-display-name');
    const saveBtn = document.getElementById('fp-settings-save-name-btn');
    if (!nameInput || !saveBtn) return;
    const isDirty = nameInput.value.trim() !== savedDisplayNameSnapshot.trim();
    saveBtn.classList.toggle('is-unchanged', !isDirty);
  }

  function setActiveSettingsRail(navKey) {
    const rail = document.getElementById('fp-settings-rail');
    if (!rail) return;
    rail.querySelectorAll('.fp-settings-rail-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-fp-settings-nav') === navKey);
    });
  }

  function syncSettingsPageUI() {
    const nameInput = document.getElementById('fp-settings-display-name');
    const userObj =
      typeof window.getFinPilotCurrentUser === 'function'
        ? window.getFinPilotCurrentUser()
        : window.currentUser;
    if (nameInput) {
      let resolvedName =
        userObj && typeof userObj.displayName === 'string' ? userObj.displayName : '';
      if (!resolvedName) {
        try {
          resolvedName = (localStorage.getItem('finpilot-display-name') || '').trim();
        } catch {
          // Ignore storage errors
        }
      }
      savedDisplayNameSnapshot = resolvedName || '';
      if (resolvedName && document.activeElement !== nameInput) {
        nameInput.value = resolvedName;
      }
      syncSettingsSaveButtonState();
    }
    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    const darkOpt = document.getElementById('fp-theme-opt-dark');
    const lightOpt = document.getElementById('fp-theme-opt-light');
    if (darkOpt) darkOpt.classList.toggle('is-selected', theme === 'dark');
    if (lightOpt) lightOpt.classList.toggle('is-selected', theme !== 'dark');

    const maskedNow = isMasked();
    const privacyEl = document.getElementById('fp-settings-privacy-status');
    if (privacyEl) {
      privacyEl.textContent = maskedNow
        ? 'Balances are currently hidden across FinPilot.'
        : 'Balances are currently visible across FinPilot.';
    }
    const privacySwitch = document.getElementById('fp-settings-privacy-switch');
    if (privacySwitch) {
      privacySwitch.checked = maskedNow;
    }

    try {
      const savedFy = localStorage.getItem(DEFAULT_FY_KEY);
      const fyEl = document.getElementById('fp-settings-default-fy');
      if (fyEl && savedFy) fyEl.value = savedFy;
      const savedSal = localStorage.getItem(DEFAULT_SALARIED_KEY);
      const salEl = document.getElementById('fp-settings-salaried');
      if (salEl && savedSal !== null) salEl.checked = savedSal === 'true';
    } catch {
      // Ignore storage errors
    }
  }

  async function copyToClipboard(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      if (typeof window.showToast === 'function') window.showToast(okMsg || 'Copied to clipboard.');
    } catch {
      // Fallback ignored
    }
  }

  // --- Platform Keycap & Global Ctrl/Cmd+K Shortcut ---
  function isMacPlatform() {
    try {
      const uaPlatform = navigator.userAgentData && navigator.userAgentData.platform;
      const raw = String(uaPlatform || navigator.platform || navigator.userAgent || '');
      return /mac|iphone|ipad|ipod/i.test(raw);
    } catch {
      return false;
    }
  }

  function syncAskAiShortcutBadge() {
    const isMac = isMacPlatform();
    const kbd = document.getElementById('header-ask-ai-kbd');
    const btn = document.getElementById('header-ask-ai-btn');
    if (kbd) kbd.textContent = isMac ? '⌘K' : 'Ctrl K';
    if (btn) btn.title = isMac ? 'Open FinPilot AI (⌘K)' : 'Open FinPilot AI (Ctrl+K)';
  }

  // --- Safe Client-Side Profile Avatar Storage & 512x512 Center-Crop ---
  let lightboxTriggerEl = null;

  function isValidAvatarDataUrl(val) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (trimmed.length < 32 || trimmed.length > 750_000) return false;
    return /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/i.test(trimmed);
  }

  function getResolvedDisplayName() {
    if (typeof window.getFinPilotCurrentUser === 'function') {
      const user = window.getFinPilotCurrentUser();
      if (user && typeof user.displayName === 'string' && user.displayName.trim()) {
        return user.displayName.trim();
      }
    }
    return 'Guest';
  }

  function isAvatarLightboxOpen() {
    const lb = document.getElementById('fp-avatar-lightbox');
    return Boolean(lb && lb.classList.contains('is-open'));
  }

  function openAvatarLightbox(triggerEl) {
    const stored = getStoredProfileAvatar();
    if (!stored) return;
    const lb = document.getElementById('fp-avatar-lightbox');
    const lbImg = document.getElementById('fp-lightbox-img');
    const lbName = document.getElementById('fp-lightbox-name');
    const closeBtn = document.getElementById('fp-lightbox-close-btn');
    if (!lb || !lbImg) return;

    const popoverShell = document.getElementById('popover-avatar-shell');
    if (triggerEl === popoverShell) {
      if (typeof window.closeProfilePopover === 'function') {
        window.closeProfilePopover();
      }
      lightboxTriggerEl = document.getElementById('header-profile-pill');
    } else {
      lightboxTriggerEl = triggerEl instanceof HTMLElement ? triggerEl : null;
    }

    lbImg.src = stored;
    if (lbName) lbName.textContent = getResolvedDisplayName();
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    if (closeBtn) {
      setTimeout(() => closeBtn.focus(), 20);
    }
  }

  function closeAvatarLightbox(restoreFocus = true) {
    const lb = document.getElementById('fp-avatar-lightbox');
    const lbImg = document.getElementById('fp-lightbox-img');
    if (!lb || !lb.classList.contains('is-open')) return;
    lb.classList.remove('is-open');
    lb.setAttribute('aria-hidden', 'true');
    if (lbImg) lbImg.removeAttribute('src');

    const prevTrigger = lightboxTriggerEl;
    lightboxTriggerEl = null;
    if (restoreFocus && prevTrigger && typeof prevTrigger.focus === 'function') {
      prevTrigger.focus();
    }
  }

  function getStoredProfileAvatar() {
    try {
      const raw = localStorage.getItem(PROFILE_AVATAR_KEY);
      return isValidAvatarDataUrl(raw) ? raw.trim() : null;
    } catch {
      return null;
    }
  }

  function setAvatarError(msg) {
    const el = document.getElementById('settings-avatar-error');
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function applyAvatarToSlot(shellId, imgId, dataUrl) {
    const shell = document.getElementById(shellId);
    const img = document.getElementById(imgId);
    if (!shell || !img) return;
    if (dataUrl && isValidAvatarDataUrl(dataUrl)) {
      if (img.getAttribute('src') !== dataUrl) {
        img.src = dataUrl;
      }
      img.hidden = false;
      shell.classList.add('has-photo');
    } else {
      img.hidden = true;
      img.removeAttribute('src');
      shell.classList.remove('has-photo');
    }
  }

  function syncProfileAvatarUI() {
    const stored = getStoredProfileAvatar();
    const hasPhoto = Boolean(stored);

    applyAvatarToSlot('header-avatar-shell', 'header-avatar-img', stored);
    applyAvatarToSlot('popover-avatar-shell', 'popover-avatar-img', stored);
    applyAvatarToSlot('settings-avatar-shell', 'settings-avatar-img', stored);

    const setLabel = document.getElementById('settings-avatar-upload-label');
    if (setLabel) setLabel.textContent = hasPhoto ? 'Change photo' : 'Add photo';

    const setRem = document.getElementById('settings-avatar-remove-btn');
    if (setRem) setRem.hidden = !hasPhoto;

    const setName = document.getElementById('settings-user-name');
    if (setName) setName.textContent = getResolvedDisplayName();

    const lbName = document.getElementById('fp-lightbox-name');
    if (lbName) lbName.textContent = getResolvedDisplayName();

    ['popover-avatar-shell', 'settings-avatar-shell'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (hasPhoto) {
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', 'View profile photo');
        el.setAttribute('title', 'View profile photo');
      } else {
        el.removeAttribute('role');
        el.removeAttribute('tabindex');
        el.removeAttribute('aria-label');
        el.removeAttribute('title');
      }
    });

    if (!hasPhoto && isAvatarLightboxOpen()) {
      closeAvatarLightbox(false);
    }
  }

  function bindAvatarImgFallbacks() {
    [
      ['header-avatar-shell', 'header-avatar-img'],
      ['popover-avatar-shell', 'popover-avatar-img'],
      ['settings-avatar-shell', 'settings-avatar-img'],
    ].forEach(([shellId, imgId]) => {
      const img = document.getElementById(imgId);
      if (!img || img.dataset.fallbackBound === 'true') return;
      img.dataset.fallbackBound = 'true';
      img.addEventListener('error', () => {
        applyAvatarToSlot(shellId, imgId, null);
      });
    });
  }

  function removeProfileAvatar() {
    setAvatarError('');
    try {
      localStorage.removeItem(PROFILE_AVATAR_KEY);
    } catch {
      // Ignore storage errors
    }
    syncProfileAvatarUI();
    if (typeof window.showToast === 'function') {
      window.showToast('Profile photo removed.');
    }
  }

  function processProfileAvatarFile(file) {
    setAvatarError('');
    if (!file) return;

    const fileName = String(file.name || '').toLowerCase();
    const mime = String(file.type || '').toLowerCase();
    if (mime === 'image/svg+xml' || fileName.endsWith('.svg') || !ALLOWED_AVATAR_MIMES.has(mime)) {
      setAvatarError('Unsupported file type. Upload a PNG, JPG, or WebP image (SVG is not allowed).');
      return;
    }

    if (typeof file.size !== 'number' || file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
      setAvatarError('Image exceeds the 2 MB limit. Please choose a smaller photo.');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setAvatarError('Could not read the selected image file.');
    };
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result.trim() : '';
      if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(rawDataUrl)) {
        setAvatarError('Unsupported file type. Upload a PNG, JPG, or WebP image (SVG is not allowed).');
        return;
      }

      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 0;
        const h = img.naturalHeight || 0;
        if (w <= 0 || h <= 0) {
          setAvatarError('Invalid image dimensions. Please choose a valid PNG, JPG, or WebP photo.');
          return;
        }

        const side = Math.min(w, h);
        const sx = Math.floor((w - side) / 2);
        const sy = Math.floor((h - side) / 2);
        const targetSize = 512;

        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setAvatarError('Image processing is unavailable in this browser.');
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

        let dataUrl = '';
        try {
          dataUrl = canvas.toDataURL('image/webp', 0.85);
          if (!dataUrl.startsWith('data:image/webp;base64,')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          }
        } catch {
          setAvatarError('Could not encode profile photo.');
          return;
        }

        if (!isValidAvatarDataUrl(dataUrl)) {
          setAvatarError('Processed image could not be validated. Please try another photo.');
          return;
        }

        try {
          localStorage.setItem(PROFILE_AVATAR_KEY, dataUrl);
        } catch {
          setAvatarError('Could not save photo — browser storage quota exceeded.');
          return;
        }

        setAvatarError('');
        syncProfileAvatarUI();
        if (typeof window.showToast === 'function') {
          window.showToast('Profile photo updated.');
        }
      };
      img.onerror = () => {
        setAvatarError('Could not load this image. Please choose a valid PNG, JPG, or WebP file.');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  }

  function triggerAvatarFileDialog() {
    const input = document.getElementById('fp-avatar-file-input');
    if (!input) return;
    input.value = '';
    input.click();
  }

  // --- Delegated Click & Submit Handlers ---
  // --- Smart Image Import (Extract -> Review & Edit -> User Confirms Save) ---
  const latestScanBanners = new Map();

  function isValidScanDataUrl(val) {
    if (typeof val !== 'string') return false;
    return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(val.trim());
  }

  function maskScanText(text) {
    const raw = String(text ?? '');
    if (!isMasked()) return raw;
    let masked = maskMoneyText(raw);
    masked = masked.replace(
      /\b(?:Rs\.?|INR)\s*[\d,]+(?:\.\d+)?(?:\s*(?:Cr|L|K|Lakh|Lakhs|Crore|Crores))?/gi,
      '₹ ••••••'
    );
    return masked;
  }

  function markAiFilled(el) {
    if (!el) return;
    el.classList.add('fp-ai-filled');
    const clear = () => {
      el.classList.remove('fp-ai-filled');
      el.removeEventListener('input', clear);
      el.removeEventListener('change', clear);
    };
    el.addEventListener('input', clear);
    el.addEventListener('change', clear);
  }

  function setInputVal(id, value) {
    if (value === null || value === undefined || value === '') return false;
    const el = document.getElementById(id);
    if (!el) return false;
    el.value = String(value);
    markAiFilled(el);
    return true;
  }

  function selectMatchingCategory(hint) {
    if (!hint) return;
    const sel = document.getElementById('modal-tx-category');
    if (!sel || !sel.options) return;
    const h = String(hint).toLowerCase();
    for (const opt of sel.options) {
      const txt = String(opt.textContent || '').toLowerCase();
      if (txt && (txt.includes(h) || h.includes(txt))) {
        sel.value = opt.value;
        markAiFilled(sel);
        return;
      }
    }
  }

  function applyExtractedFields(docType, fields) {
    if (!fields || typeof fields !== 'object') return 0;
    let filledCount = 0;

    if (docType === 'TRANSACTION') {
      if (fields.tx_type) {
        if (setInputVal('modal-tx-type', fields.tx_type)) filledCount++;
        if (typeof window.onTxTypeChange === 'function') window.onTxTypeChange();
      }
      if (setInputVal('modal-tx-amount', fields.amount_rupees)) filledCount++;
      if (setInputVal('modal-tx-date', fields.date)) filledCount++;
      if (setInputVal('modal-tx-desc', fields.merchant_or_description)) filledCount++;
      selectMatchingCategory(fields.category_hint);
      if (typeof window.updateTxPreventiveNotice === 'function') window.updateTxPreventiveNotice();
    } else if (docType === 'DEPOSIT') {
      const dt = String(fields.deposit_type || 'FD').toUpperCase();
      if (typeof window.selectDepositType === 'function') {
        window.selectDepositType(dt === 'RD' ? 'RD' : 'FD');
        filledCount++;
      }
      if (setInputVal('dep-name', fields.name)) filledCount++;
      if (setInputVal('dep-institution', fields.institution)) filledCount++;
      if (setInputVal('dep-amount', fields.amount_rupees)) filledCount++;
      if (setInputVal('dep-rate', fields.interest_rate_percent)) filledCount++;
      if (setInputVal('dep-start-date', fields.start_date)) filledCount++;
      if (setInputVal('dep-tenure-months', fields.tenure_months)) filledCount++;
      if (setInputVal('dep-maturity-date', fields.maturity_date)) filledCount++;
      if (
        fields.start_date &&
        fields.tenure_months &&
        !fields.maturity_date &&
        typeof window.onDepositTenureOrStartChange === 'function'
      ) {
        window.onDepositTenureOrStartChange();
      }
      if (typeof window.updateDepositLivePreview === 'function') window.updateDepositLivePreview();
    } else if (docType === 'LOAN') {
      if (setInputVal('loan-name', fields.name)) filledCount++;
      if (setInputVal('loan-institution', fields.institution)) filledCount++;
      if (setInputVal('loan-type', fields.loan_type)) filledCount++;
      if (setInputVal('loan-interest-type', fields.interest_type)) filledCount++;
      if (setInputVal('loan-orig-principal', fields.original_principal_rupees)) filledCount++;
      if (setInputVal('loan-outstanding', fields.outstanding_rupees)) filledCount++;
      if (setInputVal('loan-rate', fields.interest_rate_percent)) filledCount++;
      if (setInputVal('loan-orig-tenure', fields.original_tenure_months)) filledCount++;
      if (setInputVal('loan-rem-tenure', fields.remaining_tenure_months)) filledCount++;
      if (setInputVal('loan-emi', fields.emi_rupees)) filledCount++;
      if (setInputVal('loan-start-date', fields.start_date)) filledCount++;
      if (typeof window.updateLoanEmiLivePreview === 'function') window.updateLoanEmiLivePreview();
    } else if (docType === 'FORM_16') {
      if (setInputVal('fp-f16-pan', fields.employee_pan)) filledCount++;
      if (setInputVal('fp-f16-tan', fields.employer_tan)) filledCount++;
      if (setInputVal('fp-f16-gross', fields.gross_salary_rupees)) filledCount++;
      if (setInputVal('fp-f16-ded', fields.total_deductions_rupees)) filledCount++;
      if (setInputVal('fp-f16-taxable', fields.taxable_income_rupees)) filledCount++;
      if (setInputVal('fp-f16-tds', fields.total_tds_deducted_rupees)) filledCount++;
    }
    return filledCount;
  }

  function renderScanBanner(docType) {
    const state = latestScanBanners.get(docType);
    const statusEl = document.getElementById('fp-scan-status-' + docType);
    if (!statusEl) return;
    if (!state) {
      statusEl.innerHTML = '';
      statusEl.classList.remove('is-visible');
      return;
    }

    statusEl.classList.add('is-visible');
    const safeThumb = state.thumbnail && isValidScanDataUrl(state.thumbnail)
      ? `<img class="fp-scan-thumb" src="${escapeHtml(state.thumbnail)}" alt="Uploaded document preview" />`
      : '';

    if (state.kind === 'loading') {
      statusEl.innerHTML = `
        <div class="fp-scan-banner">
          ${safeThumb}
          <div class="fp-scan-banner-body">
            <strong>Scanning image…</strong>
            <div class="fp-view-subtitle">Extracting details for your review. Nothing is saved automatically.</div>
          </div>
        </div>`;
      return;
    }

    if (state.kind === 'error') {
      statusEl.innerHTML = `
        <div class="fp-scan-banner">
          <div class="fp-scan-banner-body" style="color:var(--pill-red-text);">${escapeHtml(maskScanText(state.errorMessage || 'Could not extract details from image.'))}</div>
          <button type="button" class="fp-link-btn" data-fp-action="clear-scan" data-scan-type="${escapeHtml(docType)}">Dismiss</button>
        </div>`;
      return;
    }

    const warnings = Array.isArray(state.warnings) ? state.warnings : [];
    const confClass = state.confidence === 'HIGH' ? 'accept' : state.confidence === 'LOW' ? 'HIGH' : 'MEDIUM';
    const warnHtml = warnings.length
      ? `<ul class="fp-scan-warnings">${warnings.map((w) => `<li>${escapeHtml(maskScanText(w))}</li>`).join('')}</ul>`
      : '';
    const verifyNote =
      Array.isArray(state.fieldsToVerify) && state.fieldsToVerify.length > 0
        ? `<div class="fp-view-subtitle">Please double-check: <strong>${escapeHtml(state.fieldsToVerify.map(humanize).join(', '))}</strong></div>`
        : '';

    statusEl.innerHTML = `
      <div class="fp-scan-banner">
        ${safeThumb}
        <div class="fp-scan-banner-body">
          <div>
            <span class="fp-badge ${escapeHtml(confClass)}">${escapeHtml(state.confidence || 'MEDIUM')} Confidence</span>
            <strong> Pre-filled ${state.filledCount} field${state.filledCount === 1 ? '' : 's'} — review &amp; edit below before saving.</strong>
          </div>
          <div class="fp-view-subtitle">${escapeHtml(maskScanText(state.summary || ''))}</div>
          ${verifyNote}
          ${warnHtml}
        </div>
        <button type="button" class="fp-link-btn" data-fp-action="clear-scan" data-scan-type="${escapeHtml(docType)}">Dismiss</button>
      </div>`;
  }

  function rerenderScanBanners() {
    for (const docType of latestScanBanners.keys()) {
      renderScanBanner(docType);
    }
  }

  function clearScanStatus(docType) {
    if (!docType) return;
    latestScanBanners.delete(docType);
    const statusEl = document.getElementById('fp-scan-status-' + docType);
    if (statusEl) {
      statusEl.innerHTML = '';
      statusEl.classList.remove('is-visible');
    }
    const strip = document.querySelector(`.fp-scan-strip[data-fp-scan-box="${docType}"]`);
    const form = strip ? strip.closest('form') : null;
    if (form) {
      form.querySelectorAll('.fp-ai-filled').forEach((el) => el.classList.remove('fp-ai-filled'));
    }
    const input = document.querySelector(`.fp-scan-file-input[data-fp-scan-type="${docType}"]`);
    if (input) input.value = '';
  }

  function clearModalScanStatuses() {
    ['TRANSACTION', 'DEPOSIT', 'LOAN'].forEach((dt) => clearScanStatus(dt));
  }

  function handleImageScanFile(fileInput) {
    const docType = fileInput.getAttribute('data-fp-scan-type') || 'AUTO';
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    const fileName = String(file.name || '').toLowerCase();
    const mime = String(file.type || '').toLowerCase();
    if (fileName.endsWith('.svg') || mime === 'image/svg+xml' || !ALLOWED_IMAGE_TYPES.has(mime)) {
      latestScanBanners.set(docType, {
        kind: 'error',
        docType,
        errorMessage: 'Please upload a PNG, JPEG, or WEBP image (SVG is not allowed).',
      });
      renderScanBanner(docType);
      fileInput.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      latestScanBanners.set(docType, {
        kind: 'error',
        docType,
        errorMessage: 'Image exceeds the 5 MB maximum upload limit.',
      });
      renderScanBanner(docType);
      fileInput.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '').trim();
      if (!isValidScanDataUrl(dataUrl)) {
        latestScanBanners.set(docType, {
          kind: 'error',
          docType,
          errorMessage: 'Unsupported image format. Please upload a valid PNG, JPEG, or WEBP image.',
        });
        renderScanBanner(docType);
        fileInput.value = '';
        return;
      }

      const commaIdx = dataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

      latestScanBanners.set(docType, {
        kind: 'loading',
        docType,
        thumbnail: dataUrl,
      });
      renderScanBanner(docType);

      try {
        const res = await fetchJson('/api/v1/ca/ingestion/extract-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doc_type: docType, image_base64: b64 }),
        });

        const filledCount = applyExtractedFields(docType, res.fields);
        latestScanBanners.set(docType, {
          kind: 'result',
          docType,
          thumbnail: dataUrl,
          filledCount,
          confidence: res.confidence || 'MEDIUM',
          summary: res.summary || '',
          fieldsToVerify: Array.isArray(res.fields_to_verify) ? res.fields_to_verify : [],
          warnings: Array.isArray(res.warnings) ? res.warnings : [],
        });
        renderScanBanner(docType);
      } catch (err) {
        const rawMsg = String((err && err.message) || '');
        const friendlyMsg =
          (err && err.status === 503) || /not configured on this server/i.test(rawMsg)
            ? (rawMsg && !/not configured on this server/i.test(rawMsg)
                ? rawMsg
                : 'Smart image scan needs an AI vision provider configured on the server. You can enter the details manually below.')
            : (rawMsg || 'Could not extract details from image.');
        latestScanBanners.set(docType, {
          kind: 'error',
          docType,
          errorMessage: friendlyMsg,
        });
        renderScanBanner(docType);
      } finally {
        fileInput.value = '';
      }
    };
    reader.onerror = () => {
      latestScanBanners.set(docType, {
        kind: 'error',
        docType,
        errorMessage: 'Could not read the selected image.',
      });
      renderScanBanner(docType);
    };
    reader.readAsDataURL(file);
  }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;

      if (isAiModePopoverOpen && !target.closest('#fp-ai-mode-wrap')) {
        closeAiModePopover(false);
      }

      const settingsNavBtn = target.closest('[data-fp-settings-nav]');
      if (settingsNavBtn) {
        const key = settingsNavBtn.getAttribute('data-fp-settings-nav');
        const targetId = settingsNavBtn.getAttribute('data-target-card');
        if (key) setActiveSettingsRail(key);
        const cardEl = targetId ? document.getElementById(targetId) : null;
        if (cardEl) cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      const viewTrigger = target.closest('[data-fp-view]');
      if (viewTrigger) {
        e.preventDefault();
        if (viewTrigger.getAttribute('data-fp-close-popover') === 'true' && typeof window.closeProfilePopover === 'function') {
          window.closeProfilePopover();
        }
        openUnifiedView(
          viewTrigger.getAttribute('data-fp-view'),
          viewTrigger.getAttribute('data-fp-label') || undefined,
          viewTrigger.id && viewTrigger.id.startsWith('nav-') ? viewTrigger.id : undefined
        );
        return;
      }

      const promptChip = target.closest('[data-fp-prompt]');
      if (promptChip) {
        sendChatQuestion(promptChip.getAttribute('data-fp-prompt'));
        return;
      }

      const themeBtn = target.closest('[data-fp-theme]');
      if (themeBtn) {
        const nextTheme = themeBtn.getAttribute('data-fp-theme');
        if (typeof window.setTheme === 'function') window.setTheme(nextTheme);
        syncSettingsPageUI();
        return;
      }

      const actionBtn = target.closest('[data-fp-action]');
      if (!actionBtn) return;
      const action = actionBtn.getAttribute('data-fp-action');
      if (action === 'recalc-tax') loadTaxPlanner(false);
      else if (action === 'load-sample') loadTaxSampleProfile();
      else if (action === 'sync-provision') loadTaxPlanner(true);
      else if (action === 'export-itr') downloadItrPrefill();
      else if (action === 'sim-re') runRealEstateSim();
      else if (action === 'sim-eq') runEquitySim();
      else if (action === 'verify-f16') runForm16Verify();
      else if (action === 'parse-csv') runCsvParse();
      else if (action === 'parse-pdf') runPdfParse();
      else if (action === 'refresh-rules') loadTaxRulesView();
      else if (action === 'save-display-name') {
        const nameEl = document.getElementById('fp-settings-display-name');
        if (nameEl && typeof window.onDisplayNameInput === 'function') {
          window.onDisplayNameInput(nameEl.value);
        }
        savedDisplayNameSnapshot = nameEl ? nameEl.value.trim() : '';
        syncSettingsSaveButtonState();
        syncAiGreeting();
        syncProfileAvatarUI();
        if (typeof window.showToast === 'function') window.showToast('Display name saved.');
      } else if (action === 'toggle-ai-mode-popover') {
        toggleAiModePopover();
      } else if (action === 'ai-attach-scan') {
        closeAiModePopover(false);
        openUnifiedView('documents', 'Documents & Import', 'nav-documents');
      } else if (action === 'open-accounts') {
        if (typeof window.openAccountsModal === 'function') window.openAccountsModal();
      } else if (action === 'open-categories') {
        if (typeof window.openCategoriesModal === 'function') window.openCategoriesModal();
      } else if (action === 'toggle-privacy') {
        if (typeof window.toggleCardBalances === 'function') window.toggleCardBalances();
        syncSettingsPageUI();
      } else if (action === 'clear-scan') {
        clearScanStatus(actionBtn.getAttribute('data-scan-type') || '');
      } else if (action === 'lock-workspace') {
        if (typeof window.closeProfilePopover === 'function') window.closeProfilePopover();
        if (typeof window.lockWorkspace === 'function') window.lockWorkspace();
      } else if (action === 'trigger-avatar-upload') {
        triggerAvatarFileDialog();
      } else if (action === 'remove-avatar') {
        removeProfileAvatar();
      } else if (action === 'open-avatar-lightbox') {
        if (actionBtn.classList.contains('has-photo')) {
          openAvatarLightbox(actionBtn);
        }
      } else if (action === 'close-avatar-lightbox') {
        const lb = document.getElementById('fp-avatar-lightbox');
        if (actionBtn === lb && target !== lb) return;
        closeAvatarLightbox(true);
      } else if (action === 'lightbox-change-photo') {
        closeAvatarLightbox(false);
        openUnifiedView('settings', 'Settings', 'nav-settings');
        setTimeout(() => {
          const profileCard = document.getElementById('fp-settings-profile-card');
          if (profileCard) profileCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const uploadBtn = document.getElementById('settings-avatar-upload-btn');
          if (uploadBtn) uploadBtn.focus();
        }, 60);
      } else if (action === 'open-settings-tax') {
        if (typeof window.closeProfilePopover === 'function') window.closeProfilePopover();
        openUnifiedView('settings', 'Settings', 'nav-settings');
        setActiveSettingsRail('tax');
        setTimeout(() => {
          const taxCard = document.getElementById('fp-settings-tax-card');
          if (taxCard) taxCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const fySel = document.getElementById('fp-settings-default-fy');
          if (fySel) fySel.focus();
        }, 60);
      } else if (action === 'copy-text') {
        copyToClipboard(actionBtn.getAttribute('data-copy-text') || '', 'Reply copied.');
      } else if (action === 'toggle-prompt') {
        const box = document.getElementById(actionBtn.getAttribute('data-target-id') || '');
        if (box) box.classList.toggle('is-open');
      } else if (action === 'new-chat') {
        resetChat();
      }
    });

    const chatForm = document.getElementById('fp-chat-form');
    if (chatForm) {
      chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendChatQuestion();
      });
    }

    const chatInput = document.getElementById('fp-chat-input');
    if (chatInput) {
      chatInput.addEventListener('input', syncAiComposerState);
      chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendChatQuestion();
        }
      });
    }

    const nameInput = document.getElementById('fp-settings-display-name');
    if (nameInput) {
      nameInput.addEventListener('input', syncSettingsSaveButtonState);
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const saveBtn = document.getElementById('fp-settings-save-name-btn');
          if (saveBtn) saveBtn.click();
        }
      });
    }

    const privacySwitch = document.getElementById('fp-settings-privacy-switch');
    if (privacySwitch) {
      privacySwitch.addEventListener('change', () => {
        if (typeof window.toggleCardBalances === 'function') {
          window.toggleCardBalances();
        }
        syncSettingsPageUI();
      });
    }

    const fySelect = document.getElementById('fp-tp-fy');
    if (fySelect) {
      fySelect.addEventListener('change', () => loadTaxPlanner(false));
    }

    const settingsFy = document.getElementById('fp-settings-default-fy');
    if (settingsFy) {
      settingsFy.addEventListener('change', () => {
        const val = settingsFy.value;
        try { localStorage.setItem(DEFAULT_FY_KEY, val); } catch {}
        const tpFy = document.getElementById('fp-tp-fy');
        const caFy = document.getElementById('ca-fy-select');
        if (tpFy) tpFy.value = val;
        if (caFy) caFy.value = val;
        if (typeof window.showToast === 'function') window.showToast(`Default FY set to ${val}.`);
      });
    }

    const settingsSal = document.getElementById('fp-settings-salaried');
    if (settingsSal) {
      settingsSal.addEventListener('change', () => {
        try { localStorage.setItem(DEFAULT_SALARIED_KEY, String(settingsSal.checked)); } catch {}
        const caSal = document.getElementById('ca-is-salaried');
        if (caSal) caSal.checked = settingsSal.checked;
      });
    }

    const avatarInput = document.getElementById('fp-avatar-file-input');
    if (avatarInput) {
      avatarInput.addEventListener('change', () => {
        const file = avatarInput.files && avatarInput.files[0];
        if (file) {
          processProfileAvatarFile(file);
        }
        avatarInput.value = '';
      });
    }

    document.addEventListener('change', (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.classList.contains('fp-scan-file-input')) {
        handleImageScanFile(target);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isAiModePopoverOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeAiModePopover(true);
        return;
      }
      if (e.key === 'Escape' && isAvatarLightboxOpen()) {
        e.preventDefault();
        e.stopPropagation();
        closeAvatarLightbox(true);
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element) {
        const zoomTarget = e.target.closest('[data-fp-action="open-avatar-lightbox"]');
        if (zoomTarget && zoomTarget.classList.contains('has-photo')) {
          e.preventDefault();
          openAvatarLightbox(zoomTarget);
          return;
        }
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (String(e.key || '').toLowerCase() !== 'k') return;
      if (document.body.classList.contains('portal-locked')) return;
      const active = document.activeElement;
      if (active) {
        const tag = (active.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
          return;
        }
      }
      e.preventDefault();
      if (typeof window.closeProfilePopover === 'function') window.closeProfilePopover();
      openUnifiedView('assistant', 'FinPilot AI', 'nav-assistant');
      setTimeout(() => {
        const chatInput = document.getElementById('fp-chat-input');
        if (chatInput) chatInput.focus();
      }, 30);
    });
  }

  function init() {
    if (!document.body.dataset.activeView) {
      document.body.dataset.activeView = 'dashboard';
    }
    syncAskAiShortcutBadge();
    bindAvatarImgFallbacks();
    bindEvents();
    applySavedTaxDefaults();
    syncSettingsPageUI();
    syncProfileAvatarUI();
    syncAiGreeting();
    syncAiComposerState();
    if (!document.body.classList.contains('portal-locked')) {
      refreshAiHealth();
    }

    const hashView = (window.location.hash || '').replace(/^#/, '');
    if (hashView && VIEW_LABELS[hashView]) {
      openUnifiedView(hashView);
    }
  }

  window.openUnifiedView = openUnifiedView;
  window.FinPilotUnified = {
    openView: openUnifiedView,
    syncSettings: () => {
      syncSettingsPageUI();
      syncProfileAvatarUI();
    },
    syncProfileAvatar: syncProfileAvatarUI,
    clearAvatarError: () => setAvatarError(''),
    clearScanStatus,
    clearModalScanStatuses,
    onPrivacyChange: (visible) => {
      if (typeof visible === 'boolean') {
        balancesVisible = visible;
      } else if (typeof window.getShowCardBalances === 'function') {
        balancesVisible = Boolean(window.getShowCardBalances());
      }
      if (lastTaxData) renderTaxPlanner();
      if (lastTaxRulesData) renderTaxRules();
      rerenderChatWidgets();
      rerenderScanBanners();
      syncSettingsPageUI();
    },
    onWorkspaceUnlocked: () => {
      if (typeof window.getShowCardBalances === 'function') {
        balancesVisible = Boolean(window.getShowCardBalances());
      }
      applySavedTaxDefaults();
      syncSettingsPageUI();
      syncProfileAvatarUI();
      refreshAiHealth();
    },
    refreshAiHealth,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
