import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';
import {
  computeMonthlySubscriptionCommitmentPaise,
  computeNextLoanEmiDueDate,
  sanitizeCsvCell
} from '../src/services/reporting.service';
import { Subscription } from '../src/domain/types';

async function request(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
): Promise<{ status: number; data: any; text: string; headers: Headers }> {
  const reqHeaders: Record<string, string> = { ...(headers || {}) };
  if (body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, text, headers: res.headers };
}

describe('Reporting & CFO Intelligence Pure Helpers (Steps 13–14)', () => {
  it('neutralizes all CSV formula-injection prefixes and applies RFC-4180 escaping cleanly', () => {
    assert.equal(sanitizeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(sanitizeCsvCell('+cmd|/C calc!A0'), "'+cmd|/C calc!A0");
    assert.equal(sanitizeCsvCell('-2+3'), "'-2+3");
    assert.equal(sanitizeCsvCell('@SUM(1,2)'), "\"'@SUM(1,2)\"");
    assert.equal(sanitizeCsvCell('\t=1+1'), "\"'\t=1+1\"");
    assert.equal(sanitizeCsvCell('\r=1+1'), "\"'\r=1+1\"");
    assert.equal(sanitizeCsvCell('  =HYPERLINK("http://x")'), "\"'  =HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(sanitizeCsvCell('Groceries & Dining'), 'Groceries & Dining');
    assert.equal(sanitizeCsvCell('Rent, Maintenance'), '"Rent, Maintenance"');
    // Server-generated numeric values remain numeric when explicitly marked
    assert.equal(sanitizeCsvCell(-12500, true), '-12500');
    assert.equal(sanitizeCsvCell('-125.00', true), '-125.00');
    // Defense-in-depth: non-numeric formula string is neutralized even if isNumeric=true
    assert.equal(sanitizeCsvCell('=1+1', true), "'=1+1");
  });

  it('normalizes ACTIVE subscriptions to deterministic monthly integer paise and skips PAUSED/CANCELLED', () => {
    const base: Omit<Subscription, 'id' | 'name' | 'amountPaise' | 'frequency' | 'status'> = {
      currency: 'INR',
      startDate: '2026-01-01',
      accountId: 'acc_1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    };
    const subs: Subscription[] = [
      { ...base, id: 's1', name: 'Netflix', amountPaise: 64_900, frequency: 'MONTHLY', status: 'ACTIVE' },
      { ...base, id: 's2', name: 'Prime', amountPaise: 149_900, frequency: 'YEARLY', status: 'ACTIVE' }, // round(149900/12)=12492
      { ...base, id: 's3', name: 'Gym', amountPaise: 900_000, frequency: 'QUARTERLY', status: 'ACTIVE' }, // 300000
      { ...base, id: 's4', name: 'Milk', amountPaise: 30_000, frequency: 'WEEKLY', status: 'ACTIVE' }, // round(30000*52/12)=130000
      { ...base, id: 's5', name: 'Paused App', amountPaise: 100_000, frequency: 'MONTHLY', status: 'PAUSED' },
      { ...base, id: 's6', name: 'Cancelled App', amountPaise: 200_000, frequency: 'MONTHLY', status: 'CANCELLED' }
    ];
    assert.equal(
      computeMonthlySubscriptionCommitmentPaise(subs),
      64_900 + 12_492 + 300_000 + 130_000
    );
  });

  it('derives next loan EMI due date with month-end clamping and future start dates', () => {
    assert.equal(computeNextLoanEmiDueDate('2025-01-15', '2026-12-10'), '2026-12-15');
    assert.equal(computeNextLoanEmiDueDate('2025-01-15', '2026-12-15'), '2026-12-15');
    assert.equal(computeNextLoanEmiDueDate('2025-01-15', '2026-12-20'), '2027-01-15');
    assert.equal(computeNextLoanEmiDueDate('2025-01-31', '2027-02-10'), '2027-02-28');
    assert.equal(computeNextLoanEmiDueDate('2025-01-31', '2028-02-10'), '2028-02-29');
    assert.equal(computeNextLoanEmiDueDate('2027-01-05', '2026-12-20'), '2027-01-05');
  });
});

describe('Read-Only Reporting Layer & Internal CFO Intelligence API (Steps 13–14)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    const { app } = createApp();
    server = app.listen(0);
    await new Promise<void>(resolve => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('handles empty / zero-balance state cleanly across all reporting endpoints and CFO contract without NaN or division errors', async () => {
    const refDate = '2026-12-15';
    const month = '2026-12';

    const overviewRes = await request(
      baseUrl,
      'GET',
      `/api/reports/overview?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(overviewRes.status, 200);
    const ov = overviewRes.data;
    assert.equal(ov.financialYear, 'FY 2026-27');
    assert.equal(ov.cashFlowStatement.operatingInflowsPaise, 0);
    assert.equal(ov.cashFlowStatement.operatingOutflowsPaise, 0);
    assert.equal(ov.cashFlowStatement.savingsRateBps, null);
    assert.equal(ov.profitAndLoss.netRealizedWealthPnlPaise, 0);
    assert.equal(ov.netWorthStatement.solvency.netWorthPaise, 0);
    assert.equal(ov.netWorthStatement.goalsCommitment.activeRequiredMonthlySipPaise, 0);

    const cfoRes = await request(
      baseUrl,
      'GET',
      `/api/v1/internal/cfo/cfo-intelligence?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(cfoRes.status, 200);
    const cfo = cfoRes.data;
    assert.equal(cfo.balance_sheet.net_worth_paise, 0);
    assert.equal(cfo.balance_sheet.total_assets_paise, 0);
    assert.equal(cfo.cash_flow.savings_rate_pct, null);
    assert.equal(cfo.health_metrics.emergency_fund_runway_months, null);
    assert.equal(cfo.health_metrics.debt_to_income_pct, null);
    assert.equal(cfo.health_metrics.liquid_ratio_pct, null);
    assert.equal(cfo.health_metrics.composite_score, null);
    assert.equal(cfo.health_metrics.composite_score_status, 'TBD');
    assert.equal(cfo.asset_allocation.equities_pct, 0);
    assert.equal(cfo.asset_allocation.liquid_cash_pct, 0);
    assert.equal(cfo.liabilities_summary.highest_interest_loan, null);
    assert.equal(cfo.liabilities_summary.total_annual_interest_burn_paise, 0);
    assert.deepEqual(cfo.upcoming_obligations_30d, []);
    assert.equal(cfo.goals_summary.total_count, 0);
    assert.deepEqual(cfo.goals_summary.active_goals, []);
  });

  it('synthesizes Cash Flow, P&L, Net Worth statements, canonical goal separation, CFO intelligence contract, and strict invariance', async () => {
    const refDate = '2026-12-15';
    const month = '2026-12';

    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cash = accounts.find((a: any) => a.name === 'Cash Wallet');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const catId = (name: string) => cats.find((c: any) => c.name === name).id;

    // 1. Ledger transactions in Dec 2026:
    // Income: ₹2,00,000; Essential: Rent ₹40,000 + Groceries ₹10,000 = ₹50,000; Discretionary: Shopping ₹30,000; Transfer: ₹20,000 (excluded)
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 20_000_000,
      date: '2026-12-01',
      categoryId: catId('Salary'),
      description: 'Dec Salary'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 4_000_000,
      date: '2026-12-03',
      categoryId: catId('Rent'),
      description: 'Apartment Rent'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 1_000_000,
      date: '2026-12-04',
      categoryId: catId('Groceries'),
      description: 'Monthly Groceries'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 3_000_000,
      date: '2026-12-06',
      categoryId: catId('Shopping'),
      description: 'Electronics'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      toAccountId: cash.id,
      type: 'TRANSFER',
      amountPaise: 2_000_000,
      date: '2026-12-07',
      description: 'ATM Withdrawal'
    });

    // 2. Active Subscription due in 3 days (2026-12-18): Netflix ₹649/mo
    await request(baseUrl, 'POST', '/api/subscriptions', {
      name: 'Netflix Premium',
      amountPaise: 64_900,
      frequency: 'MONTHLY',
      startDate: '2026-01-18',
      accountId: hdfc.id,
      status: 'ACTIVE'
    });

    // 3. Active FD: ₹2,00,000 started 2026-04-01 @ 7.20% with ₹1,000 TDS reported
    await request(baseUrl, 'POST', `/api/deposits?asOfDate=${refDate}`, {
      name: 'SBI Savings FD',
      type: 'FD',
      institutionName: 'State Bank of India',
      principalPaise: 20_000_000,
      interestRateBps: 720,
      compoundingFrequency: 'QUARTERLY',
      payoutType: 'CUMULATIVE',
      startDate: '2026-04-01',
      maturityDate: '2027-04-01',
      tdsDeductedPaise: 100_000,
      status: 'ACTIVE'
    });

    // 4. Investments: Buy 100 TCS @ ₹3,000 (₹3L), Sell 40 @ ₹3,500 (+₹20,000 realized gain), CMP ₹3,600 (+₹36,000 unrealized)
    const tcsRes = await request(baseUrl, 'POST', '/api/investments/instruments', {
      symbol: 'TCS',
      name: 'Tata Consultancy Services',
      assetClass: 'EQUITY_STOCK'
    });
    assert.equal(tcsRes.status, 201);
    await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: tcsRes.data.id,
      type: 'BUY',
      quantity: 100,
      pricePerUnitPaise: 300_000,
      tradeDate: '2026-04-10'
    });
    await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: tcsRes.data.id,
      type: 'SELL',
      quantity: 40,
      pricePerUnitPaise: 350_000,
      tradeDate: '2026-10-15'
    });
    await request(baseUrl, 'PATCH', `/api/investments/instruments/${tcsRes.data.id}/price`, {
      lastMarketPricePaise: 360_000
    });

    // 5. Real Estate: 1 rented property (₹30k/mo rent, ₹18k/yr municipal tax) + 1 sold plot (+₹5,00,000 realized gain)
    await request(baseUrl, 'POST', `/api/properties?asOfDate=${refDate}`, {
      name: 'Whitefield 2BHK',
      type: 'RESIDENTIAL_APARTMENT',
      location: { city: 'Bengaluru' },
      purchaseDate: '2023-05-01',
      basePurchasePricePaise: 500_000_000,
      stampDutyAndRegistrationPaise: 30_000_000,
      currentEstimatedValuePaise: 600_000_000,
      valuationDate: '2026-12-01',
      monthlyRentalIncomePaise: 3_000_000,
      annualMunicipalTaxPaise: 1_800_000,
      status: 'OWNED_RENTED_OUT'
    });
    const plotRes = await request(baseUrl, 'POST', `/api/properties?asOfDate=${refDate}`, {
      name: 'Devanahalli Plot',
      type: 'LAND_PLOT',
      location: { city: 'Bengaluru' },
      purchaseDate: '2024-06-01',
      basePurchasePricePaise: 200_000_000,
      stampDutyAndRegistrationPaise: 10_000_000,
      status: 'OWNED_SELF_OCCUPIED'
    });
    await request(baseUrl, 'POST', `/api/properties/${plotRes.data.id}/sell?asOfDate=${refDate}`, {
      saleDate: '2026-09-20',
      saleProceedsPaise: 265_000_000,
      saleExpensesPaise: 5_000_000 // Realized gain = 265M - 5M - 210M = 50M (₹5,00,000)
    });

    // 6. Two Active Loans: Home Loan (8.50%, EMI ₹35k, due on 20th) + Personal Loan (12.50%, EMI ₹15k, due on 22nd)
    const homeLoanRes = await request(baseUrl, 'POST', `/api/loans?asOfDate=${refDate}`, {
      name: 'HDFC Home Loan',
      institutionName: 'HDFC Bank',
      loanType: 'HOME_LOAN',
      originalPrincipalPaise: 350_000_000,
      currentOutstandingPrincipalPaise: 300_000_000,
      interestRateBps: 850,
      interestType: 'FLOATING_REPO_LINKED',
      monthlyEmiPaise: 3_500_000,
      startDate: '2024-01-20',
      originalTenureMonths: 180,
      remainingTenureMonths: 144,
      status: 'ACTIVE'
    });
    await request(baseUrl, 'POST', `/api/loans/${homeLoanRes.data.id}/payments?asOfDate=${refDate}`, {
      paymentDate: '2026-11-20',
      kind: 'EMI',
      totalAmountPaise: 3_500_000,
      principalComponentPaise: 1_375_000,
      interestComponentPaise: 2_125_000
    });
    const personalLoanRes = await request(baseUrl, 'POST', `/api/loans?asOfDate=${refDate}`, {
      name: 'ICICI Personal Loan',
      institutionName: 'ICICI Bank',
      loanType: 'PERSONAL_LOAN',
      originalPrincipalPaise: 40_000_000,
      currentOutstandingPrincipalPaise: 30_000_000,
      interestRateBps: 1250,
      interestType: 'FIXED',
      monthlyEmiPaise: 1_500_000,
      startDate: '2025-05-22',
      originalTenureMonths: 36,
      remainingTenureMonths: 22,
      status: 'ACTIVE'
    });

    // 7. External Accrued Tax Provision: ₹45,000
    await request(baseUrl, 'PATCH', `/api/net-worth/tax-provision?asOfDate=${refDate}`, {
      accruedTaxProvisionPaise: 4_500_000
    });

    // 8. Canonical Goals mix: Active Essential, Overdue Active, Paused, Wishlist, Achieved
    await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Emergency Fund',
      goalType: 'EMERGENCY_FUND',
      targetAmountPaise: 24_000_000,
      manualAllocatedPaise: 0,
      targetDate: '2027-12-15', // ₹20,000/mo required
      priority: 'ESSENTIAL',
      lifecycleState: 'ACTIVE'
    });
    await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Past Due Camera',
      goalType: 'CUSTOM',
      targetAmountPaise: 15_000_000,
      manualAllocatedPaise: 3_000_000,
      targetDate: '2026-10-01', // OVERDUE -> requiredMonthlySipPaise: null (excluded from active SIP!)
      priority: 'IMPORTANT',
      lifecycleState: 'ACTIVE'
    });
    await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Paused Vacation',
      goalType: 'TRAVEL',
      targetAmountPaise: 25_000_000,
      targetDate: '2027-12-15',
      priority: 'DISCRETIONARY',
      lifecycleState: 'PAUSED'
    });
    await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Someday Supercar',
      goalType: 'VEHICLE',
      targetAmountPaise: 1_000_000_000,
      targetDate: '2030-12-15',
      priority: 'DISCRETIONARY',
      lifecycleState: 'WISHLIST'
    });

    // Snapshot state BEFORE reporting calls (Financial Invariance guard)
    const accBefore = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const nwBefore = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;

    // A. Cash Flow Statement
    const cfRes = await request(
      baseUrl,
      'GET',
      `/api/reports/cash-flow?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(cfRes.status, 200);
    const cf = cfRes.data;
    assert.equal(cf.operatingInflowsPaise, 20_000_000);
    assert.equal(cf.operatingOutflowsPaise, 8_000_000);
    assert.equal(cf.essentialOutflowsPaise, 5_000_000);
    assert.equal(cf.discretionaryOutflowsPaise, 3_000_000);
    assert.equal(cf.activeLoanEmisPaise, 5_000_000); // ₹35k + ₹15k
    assert.equal(cf.deductedIncrementalEmiPaise, 5_000_000);
    assert.equal(cf.monthlySubscriptionsCommitmentPaise, 64_900);
    assert.equal(cf.netOperatingCashFlowPaise, 12_000_000);
    assert.equal(cf.freeCashFlowPaise, 7_000_000); // ₹2L - ₹80k - ₹50k
    assert.equal(cf.transfersExcludedPaise, 2_000_000);
    assert.equal(cf.savingsRateBps, 6000);

    // B. Profit & Loss Summary (FY 2026-27)
    const pnlRes = await request(baseUrl, 'GET', `/api/reports/pnl?asOfDate=${refDate}`);
    assert.equal(pnlRes.status, 200);
    const pnl = pnlRes.data;
    assert.equal(pnl.financialYear, 'FY 2026-27');
    assert.equal(pnl.realizedCapitalGains.investmentRealizedPnlPaise, 2_000_000); // ₹20,000
    assert.equal(pnl.realizedCapitalGains.propertyRealizedGainPaise, 50_000_000); // ₹5,00,000
    assert.equal(pnl.realizedCapitalGains.totalRealizedCapitalGainsPaise, 52_000_000);
    assert.ok(pnl.passiveAndYieldIncome.depositAccruedInterestPaise > 0);
    assert.equal(pnl.passiveAndYieldIncome.depositTdsDeductedMemoPaise, 100_000);
    assert.equal(pnl.passiveAndYieldIncome.grossRentalIncomePaise, 36_000_000);
    assert.equal(pnl.passiveAndYieldIncome.municipalTaxPaise, 1_800_000);
    assert.equal(pnl.passiveAndYieldIncome.netPreTaxRentalIncomePaise, 34_200_000);
    assert.equal(pnl.financingCosts.loanInterestPaidPaise, 2_125_000);
    assert.equal(pnl.financingCosts.loanPrincipalRepaidMemoPaise, 1_375_000);
    // Realized result = 52M + (depositInterest + 34.2M) - 2.125M (strictly excludes unrealized paper gains!)
    assert.equal(
      pnl.netRealizedWealthPnlPaise,
      pnl.realizedCapitalGains.totalRealizedCapitalGainsPaise +
        pnl.passiveAndYieldIncome.totalPassiveYieldIncomePaise -
        pnl.financingCosts.loanInterestPaidPaise
    );
    assert.equal(pnl.unrealizedMemo.investmentsUnrealizedPnlPaise, 3_600_000); // 60 * ₹600 = ₹36,000
    assert.equal(pnl.unrealizedMemo.propertyUnrealizedGainPaise, 70_000_000); // ₹60L - ₹53L = ₹7L

    // C. Net Worth Statement + Canonical Goal Separation
    const nwsRes = await request(
      baseUrl,
      'GET',
      `/api/reports/net-worth?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(nwsRes.status, 200);
    const nws = nwsRes.data;
    assert.equal(nws.solvency.netWorthPaise, nwBefore.netWorthPaise);
    assert.equal(
      nws.solvency.netWorthPaise,
      nws.solvency.totalAssetsPaise -
        nws.solvency.totalLiabilitiesPaise -
        nws.solvency.accruedTaxProvisionPaise
    );
    assert.equal(nws.goalsCommitment.totalCount, 4);
    assert.equal(nws.goalsCommitment.activeCount, 2); // Emergency + Overdue Camera
    assert.equal(nws.goalsCommitment.overdueCount, 1);
    assert.equal(nws.goalsCommitment.pausedCount, 1);
    assert.equal(nws.goalsCommitment.wishlistCount, 1);
    // ONLY Emergency Fund's ₹20,000/mo counts in activeRequiredMonthlySipPaise (OVERDUE, PAUSED, WISHLIST excluded!)
    assert.equal(nws.goalsCommitment.activeRequiredMonthlySipPaise, 2_000_000);
    // Remaining gap includes active goals only (₹2.4L + ₹1.2L = ₹3.6L), NOT Paused or ₹1 Cr Wishlist!
    assert.equal(nws.goalsCommitment.activeRemainingGapPaise, 36_000_000);
    assert.equal(nws.goalsCommitment.wishlistTargetPaise, 1_000_000_000);

    // D. Step 14 — Personal CFO Intelligence Telemetry Contract
    const cfoRes = await request(
      baseUrl,
      'GET',
      `/api/v1/internal/cfo/cfo-intelligence?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(cfoRes.status, 200);
    const cfo = cfoRes.data;
    assert.equal(cfo.as_of_date, refDate);
    assert.equal(cfo.month, month);
    assert.equal(cfo.balance_sheet.net_worth_paise, nwBefore.netWorthPaise);
    assert.equal(cfo.balance_sheet.accrued_tax_provision_paise, 4_500_000);
    assert.equal(cfo.cash_flow.monthly_gross_income_paise, 20_000_000);
    assert.equal(cfo.cash_flow.monthly_living_expenses_paise, 8_000_000);
    assert.equal(cfo.cash_flow.monthly_debt_emis_paise, 5_000_000);
    assert.equal(cfo.cash_flow.monthly_subscriptions_paise, 64_900);
    assert.equal(cfo.cash_flow.monthly_free_cash_flow_paise, 7_000_000);
    assert.equal(cfo.cash_flow.savings_rate_pct, 60);
    assert.equal(cfo.health_metrics.composite_score, null);
    assert.equal(cfo.health_metrics.composite_score_status, 'TBD');
    assert.equal(cfo.health_metrics.debt_to_income_pct, 25); // 50k / 200k = 25%

    // Highest-interest loan must be the 12.50% ICICI Personal Loan (Avalanche top)
    assert.ok(cfo.liabilities_summary.highest_interest_loan);
    assert.equal(cfo.liabilities_summary.highest_interest_loan.loan_id, personalLoanRes.data.id);
    assert.equal(cfo.liabilities_summary.highest_interest_loan.interest_rate_pct, 12.5);
    assert.ok(cfo.liabilities_summary.total_annual_interest_burn_paise > 0);

    // Upcoming 30-day obligations must combine Subscription (Dec 18) + Home Loan EMI (Dec 20) + Personal Loan EMI (Dec 22) in date order
    assert.equal(cfo.upcoming_obligations_30d.length, 3);
    assert.equal(cfo.upcoming_obligations_30d[0].obligation_type, 'SUBSCRIPTION');
    assert.equal(cfo.upcoming_obligations_30d[0].due_date, '2026-12-18');
    assert.equal(cfo.upcoming_obligations_30d[1].obligation_type, 'LOAN_EMI');
    assert.equal(cfo.upcoming_obligations_30d[1].due_date, '2026-12-20');
    assert.equal(cfo.upcoming_obligations_30d[2].obligation_type, 'LOAN_EMI');
    assert.equal(cfo.upcoming_obligations_30d[2].due_date, '2026-12-22');

    // Canonical goals telemetry check
    assert.equal(cfo.goals_summary.active_required_monthly_sip_paise, 2_000_000);
    assert.equal(cfo.goals_summary.wishlist_count, 1);
    assert.equal(cfo.goals_summary.paused_count, 1);
    assert.equal(cfo.goals_summary.active_goals.length, 2);
    const overdueItem = cfo.goals_summary.active_goals.find((g: any) => g.name === 'Past Due Camera');
    assert.equal(overdueItem.display_status, 'OVERDUE');
    assert.equal(overdueItem.required_monthly_sip_paise, null);
    const efItem = cfo.goals_summary.active_goals.find((g: any) => g.name === 'Emergency Fund');
    assert.equal(efItem.feasibility_status, 'FEASIBLE');

    // Strict Financial Invariance: zero balance or Net Worth mutation!
    const accAfter = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const nwAfter = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;
    assert.deepEqual(accAfter, accBefore);
    assert.equal(nwAfter.netWorthPaise, nwBefore.netWorthPaise);
    assert.equal(nwAfter.totalAssetsPaise, nwBefore.totalAssetsPaise);
    assert.equal(nwAfter.liabilitiesPaise, nwBefore.liabilitiesPaise);
  });

  it('exports formula-injection-safe CSV statements and rejects invalid parameters with 400', async () => {
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const salaryCat = cats.find((c: any) => c.name === 'Salary');

    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 10_000_000,
      date: '2026-12-01',
      categoryId: salaryCat.id,
      description: 'Funding'
    });

    // Create adversarial formula-prefixed category names
    const evilNames = [
      '=HYPERLINK("http://evil.test","Click")',
      '+2+3',
      '-2+3',
      '@SUM(A1:A5)'
    ];
    for (const name of evilNames) {
      const catRes = await request(baseUrl, 'POST', '/api/categories', {
        name,
        type: 'EXPENSE'
      });
      assert.equal(catRes.status, 201);
      await request(baseUrl, 'POST', '/api/transactions', {
        accountId: hdfc.id,
        type: 'EXPENSE',
        amountPaise: 10_000,
        date: '2026-12-05',
        categoryId: catRes.data.id,
        description: 'Formula test'
      });
    }

    const rawCsvFetch = await fetch(
      `${baseUrl}/api/reports/export.csv?statement=cash-flow&month=2026-12&asOfDate=2026-12-15`
    );
    assert.equal(rawCsvFetch.status, 200);
    assert.match(rawCsvFetch.headers.get('content-type') || '', /text\/csv;\s*charset=utf-8/i);
    assert.match(rawCsvFetch.headers.get('content-disposition') || '', /finpilot-cash-flow-2026-12\.csv/);
    assert.equal(rawCsvFetch.headers.get('x-content-type-options'), 'nosniff');

    // Verify raw UTF-8 BOM (0xEF 0xBB 0xBF) at byte 0 (before header row, NOT inside cells)
    const rawBytes = new Uint8Array(await rawCsvFetch.arrayBuffer());
    assert.equal(rawBytes[0], 0xef);
    assert.equal(rawBytes[1], 0xbb);
    assert.equal(rawBytes[2], 0xbf);
    const decodedWithBom = new TextDecoder('utf-8', { ignoreBOM: true }).decode(rawBytes);
    assert.ok(decodedWithBom.startsWith('\uFEFFStatement,Section,Line Item,'));
    // Confirm only a single BOM at byte 0 and statement=cash-flow returns Cash Flow rows only
    assert.equal(decodedWithBom.indexOf('\uFEFF', 1), -1);
    assert.ok(decodedWithBom.includes('\r\nCash Flow,Summary,Operating Inflows,'));
    assert.equal(decodedWithBom.includes('\r\nNet Worth,'), false);
    assert.equal(decodedWithBom.includes('\r\nProfit & Loss,'), false);

    // Every formula prefix MUST be neutralized with a leading apostrophe
    assert.ok(decodedWithBom.includes('"\'=HYPERLINK(""http://evil.test"",""Click"")"'));
    assert.ok(decodedWithBom.includes(",'+2+3,"));
    assert.ok(decodedWithBom.includes(",'-2+3,"));
    assert.ok(decodedWithBom.includes(",'@SUM(A1:A5),"));

    // Verify Profit & Loss filename uses FY tag and Net Worth filename uses month tag, both with UTF-8 BOM
    const pnlCsvFetch = await fetch(
      `${baseUrl}/api/reports/export.csv?statement=pnl&month=2026-12&asOfDate=2026-12-15`
    );
    assert.equal(pnlCsvFetch.status, 200);
    assert.match(pnlCsvFetch.headers.get('content-disposition') || '', /finpilot-pnl-FY-2026-27\.csv/);
    const pnlBytes = new Uint8Array(await pnlCsvFetch.arrayBuffer());
    assert.deepEqual(Array.from(pnlBytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
    const pnlText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(pnlBytes);
    assert.ok(pnlText.includes('\r\nProfit & Loss,Realized Capital Gains,'));

    const nwCsvFetch = await fetch(
      `${baseUrl}/api/reports/export.csv?statement=net-worth&month=2026-12&asOfDate=2026-12-15`
    );
    assert.equal(nwCsvFetch.status, 200);
    assert.match(nwCsvFetch.headers.get('content-disposition') || '', /finpilot-net-worth-2026-12\.csv/);
    const nwBytes = new Uint8Array(await nwCsvFetch.arrayBuffer());
    assert.deepEqual(Array.from(nwBytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
    const nwText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(nwBytes);
    assert.ok(nwText.includes('\r\nNet Worth,Totals,Unified Net Worth (Solvent Equity),'));

    // Invalid params return 400 cleanly
    assert.equal((await request(baseUrl, 'GET', '/api/reports/export.csv?statement=invalid')).status, 400);
    assert.equal((await request(baseUrl, 'GET', '/api/reports/cash-flow?month=2026-13')).status, 400);
    assert.equal((await request(baseUrl, 'GET', '/api/reports/cash-flow?startDate=2026-12-20&endDate=2026-12-01')).status, 400);
    assert.equal((await request(baseUrl, 'GET', '/api/reports/cash-flow?startDate=2026-12-01')).status, 400);
  });
});

describe('Internal CFO Intelligence Auth Middleware Seam (Security Hardening Readiness)', () => {
  let server: http.Server;
  let baseUrl: string;
  const SECRET = 'fp_internal_test_token_987654321';

  beforeEach(async () => {
    const { app } = createApp({
      internalCfoAuth: { expectedToken: SECRET, requireAuth: true }
    });
    server = app.listen(0);
    await new Promise<void>(resolve => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('rejects missing or invalid tokens with 401 and accepts valid X-FinPilot-Internal-Token or Bearer token', async () => {
    const unauth = await request(baseUrl, 'GET', '/api/v1/internal/cfo/cfo-intelligence');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.data.code, 'INTERNAL_AUTH_REQUIRED');

    const wrong = await request(
      baseUrl,
      'GET',
      '/api/v1/internal/cfo/cfo-intelligence',
      undefined,
      { 'X-FinPilot-Internal-Token': 'wrong-token' }
    );
    assert.equal(wrong.status, 401);

    const okHeader = await request(
      baseUrl,
      'GET',
      '/api/v1/internal/cfo/cfo-intelligence?asOfDate=2026-12-15&month=2026-12',
      undefined,
      { 'X-FinPilot-Internal-Token': SECRET }
    );
    assert.equal(okHeader.status, 200);
    assert.equal(okHeader.data.as_of_date, '2026-12-15');

    const okBearer = await request(
      baseUrl,
      'GET',
      '/api/v1/internal/cfo/cfo-intelligence?asOfDate=2026-12-15&month=2026-12',
      undefined,
      { Authorization: `Bearer ${SECRET}` }
    );
    assert.equal(okBearer.status, 200);
    assert.equal(okBearer.data.month, '2026-12');
  });
});
