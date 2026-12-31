import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';
import {
  addMonthsToISODate,
  calculateRemainingMonths,
  calculateRequiredMonthlyContributionPaise,
  evaluateDtiStatus,
  evaluateLiquidRatioStatus,
  evaluateRunwayStatus,
  evaluateSavingsRateStatus,
  isEssentialExpenseCategory,
  isLiquidMutualFundName
} from '../src/services/goal-health.service';

async function request(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

describe('Goals & Financial Health Deterministic Calculators (Milestone 10 / Steps 11–12)', () => {
  it('computes exact remaining months, integer-paise required monthly SIP, and month-end date clamping', () => {
    assert.equal(calculateRemainingMonths('2026-12-01', '2027-12-01'), 12);
    assert.equal(calculateRemainingMonths('2026-12-15', '2027-06-15'), 6);
    assert.equal(calculateRemainingMonths('2026-12-01', '2026-12-20'), 1);
    assert.equal(calculateRemainingMonths('2026-12-01', '2026-12-01'), 0);
    assert.equal(calculateRemainingMonths('2026-12-15', '2026-10-01'), 0);

    // Exact division and ceiling rounding in integer paise (never under-saves by 1 paise)
    assert.equal(calculateRequiredMonthlyContributionPaise(12_000_000, 0, 12), 1_000_000);
    assert.equal(calculateRequiredMonthlyContributionPaise(10_000_000, 0, 3), 3_333_334);
    assert.equal(calculateRequiredMonthlyContributionPaise(5_000_000, 6_000_000, 10), 0);
    // Past due with remaining shortfall clamps divisor to 1 (no Infinity/NaN)
    assert.equal(calculateRequiredMonthlyContributionPaise(5_000_000, 2_000_000, 0), 3_000_000);

    // Month-end clamping (Jan 31 + 1m -> Feb 28 / leap Feb 29)
    assert.equal(addMonthsToISODate('2027-01-31', 1), '2027-02-28');
    assert.equal(addMonthsToISODate('2028-01-31', 1), '2028-02-29');
    assert.equal(addMonthsToISODate('2026-12-15', 14), '2028-02-15');
  });

  it('classifies essential categories, liquid mutual funds, and health status thresholds deterministically', () => {
    assert.equal(isEssentialExpenseCategory('Rent'), true);
    assert.equal(isEssentialExpenseCategory('Groceries'), true);
    assert.equal(isEssentialExpenseCategory('Utilities'), true);
    assert.equal(isEssentialExpenseCategory('Healthcare'), true);
    assert.equal(isEssentialExpenseCategory('Transport'), true);
    assert.equal(isEssentialExpenseCategory('Entertainment'), false);
    assert.equal(isEssentialExpenseCategory('Shopping'), false);
    assert.equal(isEssentialExpenseCategory('Food & Dining'), false);

    assert.equal(isLiquidMutualFundName('PARAGLIQ', 'Parag Parikh Liquid Fund'), true);
    assert.equal(isLiquidMutualFundName('HDFCOVER', 'HDFC Overnight Direct Growth'), true);
    assert.equal(isLiquidMutualFundName('NIFTY50', 'UTI Nifty 50 Index Fund'), false);

    assert.equal(evaluateRunwayStatus(null), 'NO_DATA');
    assert.equal(evaluateRunwayStatus(0.5), 'CRITICAL');
    assert.equal(evaluateRunwayStatus(2.2), 'CAUTION');
    assert.equal(evaluateRunwayStatus(4.5), 'HEALTHY');
    assert.equal(evaluateRunwayStatus(6.0), 'STRONG');

    assert.equal(evaluateSavingsRateStatus(null), 'NO_DATA');
    assert.equal(evaluateSavingsRateStatus(500), 'CRITICAL');
    assert.equal(evaluateSavingsRateStatus(1800), 'CAUTION');
    assert.equal(evaluateSavingsRateStatus(2500), 'HEALTHY');
    assert.equal(evaluateSavingsRateStatus(4200), 'STRONG');

    assert.equal(evaluateDtiStatus(null, 0, 0), 'NO_DATA');
    assert.equal(evaluateDtiStatus(null, 2_500_000, 0), 'CRITICAL');
    assert.equal(evaluateDtiStatus(1800, 1_800_000, 10_000_000), 'STRONG');
    assert.equal(evaluateDtiStatus(3500, 3_500_000, 10_000_000), 'HEALTHY');
    assert.equal(evaluateDtiStatus(4200, 4_200_000, 10_000_000), 'CAUTION');
    assert.equal(evaluateDtiStatus(5500, 5_500_000, 10_000_000), 'CRITICAL');

    assert.equal(evaluateLiquidRatioStatus(null, 0), 'NO_DATA');
    assert.equal(evaluateLiquidRatioStatus(null, -100_000), 'CRITICAL');
    assert.equal(evaluateLiquidRatioStatus(300, 10_000_000), 'CRITICAL');
    assert.equal(evaluateLiquidRatioStatus(800, 10_000_000), 'CAUTION');
    assert.equal(evaluateLiquidRatioStatus(1500, 10_000_000), 'HEALTHY');
    assert.equal(evaluateLiquidRatioStatus(2448, 10_000_000), 'HEALTHY');
    assert.equal(evaluateLiquidRatioStatus(2500, 10_000_000), 'HEALTHY');
    assert.equal(evaluateLiquidRatioStatus(2501, 10_000_000), 'STRONG');
    assert.equal(evaluateLiquidRatioStatus(3000, 10_000_000), 'STRONG');
  });
});

describe('Financial Goals & Financial Health Metrics REST API (Milestone 10 / Steps 11–12)', () => {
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

  it('supports full Goal CRUD, all status transitions, virtual contributions, and filtering', async () => {
    const refDate = '2026-12-01';

    // 1. Create IN_PROGRESS goal (no planned monthly SIP yet)
    const createRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'Emergency Fund 6 Months',
      goalType: 'EMERGENCY_FUND',
      targetAmountPaise: 60_000_000, // ₹6,00,000
      manualAllocatedPaise: 12_000_000, // ₹1,20,000
      plannedMonthlyContributionPaise: 0,
      targetDate: '2027-12-01', // 12 months
      priority: 'ESSENTIAL',
      notes: 'Keep liquid'
    });
    assert.equal(createRes.status, 201);
    const goal = createRes.data;
    assert.equal(goal.status, 'IN_PROGRESS');
    assert.equal(goal.remainingMonths, 12);
    assert.equal(goal.remainingAmountPaise, 48_000_000);
    assert.equal(goal.monthlyContributionRequiredPaise, 4_000_000); // ₹40,000/mo
    assert.equal(goal.progressBps, 2000); // 20%
    assert.equal(goal.isPastDue, false);

    // 2. Set planned monthly SIP below required -> OFF_TRACK
    const offTrackRes = await request(baseUrl, 'PATCH', `/api/goals/${goal.id}?asOfDate=${refDate}`, {
      plannedMonthlyContributionPaise: 2_500_000 // ₹25,000 < ₹40,000
    });
    assert.equal(offTrackRes.status, 200);
    assert.equal(offTrackRes.data.status, 'OFF_TRACK');
    assert.equal(offTrackRes.data.monthlyGapPaise, 1_500_000);
    assert.equal(offTrackRes.data.projectedCompletionDate, '2028-08-01'); // ceil(48L / 2.5L) = 20 months

    // 3. Raise planned monthly SIP to meet required -> ON_TRACK
    const onTrackRes = await request(baseUrl, 'PATCH', `/api/goals/${goal.id}?asOfDate=${refDate}`, {
      plannedMonthlyContributionPaise: 4_000_000
    });
    assert.equal(onTrackRes.status, 200);
    assert.equal(onTrackRes.data.status, 'ON_TRACK');
    assert.equal(onTrackRes.data.monthlyGapPaise, 0);

    // 4. Record virtual top-up contribution that reaches target -> ACHIEVED
    const contribRes = await request(
      baseUrl,
      'POST',
      `/api/goals/${goal.id}/contribute?asOfDate=${refDate}`,
      { amountPaise: 48_000_000 }
    );
    assert.equal(contribRes.status, 200);
    assert.equal(contribRes.data.status, 'ACHIEVED');
    assert.equal(contribRes.data.currentAllocatedPaise, 60_000_000);
    assert.equal(contribRes.data.remainingAmountPaise, 0);
    assert.equal(contribRes.data.monthlyContributionRequiredPaise, 0);
    assert.equal(contribRes.data.progressBps, 10000);

    // 5. Past-due unfunded goal -> OFF_TRACK with isPastDue = true
    const pastDueRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'Europe Trip',
      goalType: 'TRAVEL',
      targetAmountPaise: 25_000_000,
      manualAllocatedPaise: 5_000_000,
      targetDate: '2026-10-01',
      priority: 'DISCRETIONARY'
    });
    assert.equal(pastDueRes.status, 201);
    assert.equal(pastDueRes.data.isPastDue, true);
    assert.equal(pastDueRes.data.status, 'OFF_TRACK');
    assert.equal(pastDueRes.data.remainingMonths, 0);
    assert.equal(pastDueRes.data.monthlyContributionRequiredPaise, 20_000_000);

    // 6. Overview filtering preserves portfolio-wide summary
    const filteredRes = await request(
      baseUrl,
      'GET',
      `/api/goals?asOfDate=${refDate}&status=ACHIEVED`
    );
    assert.equal(filteredRes.status, 200);
    assert.equal(filteredRes.data.summary.totalCount, 2);
    assert.equal(filteredRes.data.summary.achievedCount, 1);
    assert.equal(filteredRes.data.summary.offTrackCount, 1);
    assert.equal(filteredRes.data.goals.length, 1);
    assert.equal(filteredRes.data.goals[0].id, goal.id);

    // 7. Delete goal cleanly
    const delRes = await request(baseUrl, 'DELETE', `/api/goals/${pastDueRes.data.id}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.success, true);

    const missingRes = await request(baseUrl, 'GET', `/api/goals/${pastDueRes.data.id}`);
    assert.equal(missingRes.status, 404);
  });

  it('links Accounts, Active Deposits, and Investment holdings with cross-goal 100% cap and rejects CREDIT_CARD / invalid inputs', async () => {
    const refDate = '2026-12-01';
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const salaryCat = cats.find((c: any) => c.name === 'Salary');

    // Fund HDFC Savings with ₹4,00,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 40_000_000,
      date: '2026-12-01',
      categoryId: salaryCat.id,
      description: 'Bonus credit'
    });

    // Create a Credit Card account (must be rejected for goal linking)
    const ccRes = await request(baseUrl, 'POST', '/api/accounts', {
      name: 'ICICI Coral CC',
      type: 'CREDIT_CARD',
      initialBalancePaise: -2_000_000,
      currency: 'INR'
    });
    assert.equal(ccRes.status, 201);

    // Create an Active FD of ₹2,00,000 (started today -> current value = ₹2,00,000)
    const fdRes = await request(baseUrl, 'POST', `/api/deposits?asOfDate=${refDate}`, {
      name: 'SBI Safety FD',
      type: 'FD',
      institutionName: 'State Bank of India',
      principalPaise: 20_000_000,
      interestRateBps: 700,
      compoundingFrequency: 'QUARTERLY',
      payoutType: 'CUMULATIVE',
      startDate: refDate,
      maturityDate: '2027-12-01',
      status: 'ACTIVE'
    });
    assert.equal(fdRes.status, 201);

    // Create a Mutual Fund holding worth ₹3,00,000 (300 units @ ₹1,000)
    const instRes = await request(baseUrl, 'POST', '/api/investments/instruments', {
      symbol: 'NIFTY50',
      name: 'UTI Nifty 50 Index Fund',
      assetClass: 'MUTUAL_FUND'
    });
    assert.equal(instRes.status, 201);
    const mfTrade = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: instRes.data.id,
      type: 'BUY',
      quantity: 300,
      pricePerUnitPaise: 100_000, // ₹1,000
      tradeDate: '2026-06-01'
    });
    assert.equal(mfTrade.status, 201);
    const mfPrice = await request(
      baseUrl,
      'PATCH',
      `/api/investments/instruments/${instRes.data.id}/price`,
      { lastMarketPricePaise: 100_000 }
    );
    assert.equal(mfPrice.status, 200);

    // Reject linking CREDIT_CARD account
    const ccLinkRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'Bad Link Goal',
      goalType: 'CUSTOM',
      targetAmountPaise: 10_000_000,
      targetDate: '2027-12-01',
      linkedAssets: [{ kind: 'ACCOUNT', assetId: ccRes.data.id }]
    });
    assert.equal(ccLinkRes.status, 400);

    // Reject non-existent asset link
    const badAssetRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'Missing Link Goal',
      goalType: 'CUSTOM',
      targetAmountPaise: 10_000_000,
      targetDate: '2027-12-01',
      linkedAssets: [{ kind: 'DEPOSIT', assetId: 'dep_missing' }]
    });
    assert.equal(badAssetRes.status, 404);

    // Goal 1 links 60% of HDFC Savings (₹2,40,000) + 100% of SBI FD (₹2,00,000) + 50% of MF (₹1,50,000) = ₹5,90,000
    const g1Res = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'House Down Payment',
      goalType: 'HOUSE_DOWNPAYMENT',
      targetAmountPaise: 100_000_000, // ₹10,00,000
      manualAllocatedPaise: 10_000_000, // ₹1,00,000 virtual
      targetDate: '2028-12-01',
      priority: 'ESSENTIAL',
      linkedAssets: [
        { kind: 'ACCOUNT', assetId: hdfc.id, allocationBps: 6000 },
        { kind: 'DEPOSIT', assetId: fdRes.data.id, allocationBps: 10000 },
        { kind: 'INVESTMENT', assetId: instRes.data.id, allocationBps: 5000 }
      ]
    });
    assert.equal(g1Res.status, 201);
    assert.equal(g1Res.data.linkedAllocatedPaise, 59_000_000);
    assert.equal(g1Res.data.currentAllocatedPaise, 69_000_000);
    assert.equal(g1Res.data.remainingAmountPaise, 31_000_000);
    assert.equal(g1Res.data.resolvedLinks.length, 3);

    // Check linkable-assets exposes exact remaining allocationBps (4000 for HDFC, 0 for FD, 5000 for MF)
    const linkableRes = await request(baseUrl, 'GET', `/api/goals/linkable-assets?asOfDate=${refDate}`);
    assert.equal(linkableRes.status, 200);
    const hdfcLinkable = linkableRes.data.find((x: any) => x.kind === 'ACCOUNT' && x.assetId === hdfc.id);
    const fdLinkable = linkableRes.data.find((x: any) => x.kind === 'DEPOSIT' && x.assetId === fdRes.data.id);
    assert.equal(hdfcLinkable.availableAllocationBps, 4000);
    assert.equal(fdLinkable.availableAllocationBps, 0);

    // Reject cross-goal over-allocation (>100% on HDFC Savings: 60% + 50% = 110%)
    const overAllocRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'New Car',
      goalType: 'VEHICLE',
      targetAmountPaise: 50_000_000,
      targetDate: '2028-06-01',
      linkedAssets: [{ kind: 'ACCOUNT', assetId: hdfc.id, allocationBps: 5000 }]
    });
    assert.equal(overAllocRes.status, 400);

    // Accept exact remaining 40% on HDFC Savings
    const g2Res = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'New Car',
      goalType: 'VEHICLE',
      targetAmountPaise: 50_000_000,
      targetDate: '2028-06-01',
      linkedAssets: [{ kind: 'ACCOUNT', assetId: hdfc.id, allocationBps: 4000 }]
    });
    assert.equal(g2Res.status, 201);
    assert.equal(g2Res.data.linkedAllocatedPaise, 16_000_000); // 40% of ₹4L = ₹1.6L

    // Deleting a linked deposit gracefully resolves to unavailable / 0 without crashing
    const delFd = await request(baseUrl, 'DELETE', `/api/deposits/${fdRes.data.id}`);
    assert.equal(delFd.status, 200);
    const g1After = await request(baseUrl, 'GET', `/api/goals/${g1Res.data.id}?asOfDate=${refDate}`);
    assert.equal(g1After.status, 200);
    assert.equal(g1After.data.linkedAllocatedPaise, 39_000_000); // ₹2.4L + ₹1.5L
    const missingLink = g1After.data.resolvedLinks.find((l: any) => l.assetId === fdRes.data.id);
    assert.equal(missingLink.isAvailable, false);
    assert.equal(missingLink.allocatedValuePaise, 0);
  });

  it('computes all 5 deterministic Financial Health Metrics accurately with TBD composite score and strict financial invariance', async () => {
    const refDate = '2026-12-15';
    const month = '2026-12';

    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cash = accounts.find((a: any) => a.name === 'Cash Wallet');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const salaryCat = cats.find((c: any) => c.name === 'Salary');
    const rentCat = cats.find((c: any) => c.name === 'Rent');
    const groceriesCat = cats.find((c: any) => c.name === 'Groceries');
    const shoppingCat = cats.find((c: any) => c.name === 'Shopping');

    // Monthly Income: ₹2,00,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 20_000_000,
      date: '2026-12-01',
      categoryId: salaryCat.id,
      description: 'December Salary'
    });
    // Essential Expenses: Rent ₹40,000 + Groceries ₹10,000 = ₹50,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 4_000_000,
      date: '2026-12-03',
      categoryId: rentCat.id,
      description: 'House Rent'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 1_000_000,
      date: '2026-12-05',
      categoryId: groceriesCat.id,
      description: 'Supermarket Groceries'
    });
    // Discretionary Expense: Shopping ₹30,000 -> Total Monthly Expenses = ₹80,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 3_000_000,
      date: '2026-12-07',
      categoryId: shoppingCat.id,
      description: 'Apparel'
    });
    // Internal Transfer: ₹20,000 HDFC -> Cash Wallet (must NEVER inflate income or expenses!)
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      toAccountId: cash.id,
      type: 'TRANSFER',
      amountPaise: 2_000_000,
      date: '2026-12-08',
      description: 'ATM Withdrawal'
    });
    // Liquid Bank & Cash total = ₹2,00,000 - ₹80,000 = ₹1,20,000

    // Active FD: ₹1,00,000 (started refDate -> current value = ₹1,00,000)
    await request(baseUrl, 'POST', `/api/deposits?asOfDate=${refDate}`, {
      name: 'HDFC Emergency FD',
      type: 'FD',
      institutionName: 'HDFC Bank',
      principalPaise: 10_000_000,
      interestRateBps: 725,
      compoundingFrequency: 'QUARTERLY',
      payoutType: 'CUMULATIVE',
      startDate: refDate,
      maturityDate: '2027-12-15',
      status: 'ACTIVE'
    });

    // Liquid Mutual Fund: ₹80,000 (included in Emergency Liquid Pool AND Mutual Funds)
    const liqMfRes = await request(baseUrl, 'POST', '/api/investments/instruments', {
      symbol: 'PPLIQ',
      name: 'Parag Parikh Liquid Fund Direct',
      assetClass: 'MUTUAL_FUND'
    });
    assert.equal(liqMfRes.status, 201);
    const liqMf = liqMfRes.data;
    const liqTrade = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: liqMf.id,
      type: 'BUY',
      quantity: 80,
      pricePerUnitPaise: 100_000,
      tradeDate: '2026-11-01'
    });
    assert.equal(liqTrade.status, 201);
    const liqPrice = await request(baseUrl, 'PATCH', `/api/investments/instruments/${liqMf.id}/price`, {
      lastMarketPricePaise: 100_000
    });
    assert.equal(liqPrice.status, 200);

    // Equity Stock: ₹4,00,000 (NOT in Emergency Liquid Pool)
    const eqRes = await request(baseUrl, 'POST', '/api/investments/instruments', {
      symbol: 'INFY',
      name: 'Infosys Ltd',
      assetClass: 'EQUITY_STOCK'
    });
    assert.equal(eqRes.status, 201);
    const eq = eqRes.data;
    const eqTrade = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: eq.id,
      type: 'BUY',
      quantity: 200,
      pricePerUnitPaise: 200_000,
      tradeDate: '2026-01-10'
    });
    assert.equal(eqTrade.status, 201);
    const eqPrice = await request(baseUrl, 'PATCH', `/api/investments/instruments/${eq.id}/price`, {
      lastMarketPricePaise: 200_000
    });
    assert.equal(eqPrice.status, 200);

    // Active Home Loan: ₹2,00,000 outstanding, EMI ₹50,000/mo -> DTI = 50k / 200k = 25%
    await request(baseUrl, 'POST', `/api/loans?asOfDate=${refDate}`, {
      name: 'HDFC Home Loan',
      institutionName: 'HDFC Bank',
      loanType: 'HOME_LOAN',
      originalPrincipalPaise: 25_000_000,
      currentOutstandingPrincipalPaise: 20_000_000,
      interestRateBps: 850,
      interestType: 'FLOATING_REPO_LINKED',
      monthlyEmiPaise: 5_000_000,
      startDate: '2025-01-01',
      originalTenureMonths: 60,
      remainingTenureMonths: 48,
      status: 'ACTIVE'
    });

    // Snapshot Net Worth BEFORE Goals & Health calls to verify strict financial invariance
    const nwBefore = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;
    // Assets: Liquid ₹1.2L + FD ₹1.0L + Liquid MF ₹0.8L + Equity ₹4.0L = ₹7,00,000
    // Liabilities: Loan ₹2,00,000 -> Net Worth = ₹5,00,000
    assert.equal(nwBefore.totalAssetsPaise, 70_000_000);
    assert.equal(nwBefore.netWorthPaise, 50_000_000);

    // Create a goal & query health metrics
    await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}`, {
      name: 'Retirement Corpus',
      goalType: 'RETIREMENT',
      targetAmountPaise: 500_000_000,
      manualAllocatedPaise: 25_000_000,
      plannedMonthlyContributionPaise: 5_000_000,
      targetDate: '2040-12-15',
      priority: 'ESSENTIAL'
    });

    const healthRes = await request(
      baseUrl,
      'GET',
      `/api/health-metrics?month=${month}&asOfDate=${refDate}`
    );
    assert.equal(healthRes.status, 200);
    const h = healthRes.data;

    // Composite Score strictly TBD (never fabricated!)
    assert.equal(h.compositeScore, null);
    assert.equal(h.compositeScoreStatus, 'TBD');

    // 1. Emergency Runway: (1.2L + 0.8L + 1.0L) / 0.5L = 3.0L / 0.5L = 6.0 months (STRONG)
    assert.equal(h.emergencyFundRunway.liquidBankAndCashPaise, 12_000_000);
    assert.equal(h.emergencyFundRunway.liquidMutualFundsPaise, 8_000_000);
    assert.equal(h.emergencyFundRunway.activeFixedDepositsPaise, 10_000_000);
    assert.equal(h.emergencyFundRunway.emergencyLiquidPoolPaise, 30_000_000);
    assert.equal(h.emergencyFundRunway.monthlyEssentialExpensesPaise, 5_000_000);
    assert.equal(h.emergencyFundRunway.usedTotalExpensesFallback, false);
    assert.equal(h.emergencyFundRunway.months, 6);
    assert.equal(h.emergencyFundRunway.status, 'STRONG');

    // 2. Savings Rate: (2.0L - 0.8L) / 2.0L = 60.00% (6000 bps, STRONG), transfer excluded
    assert.equal(h.savingsRate.monthlyIncomePaise, 20_000_000);
    assert.equal(h.savingsRate.monthlyExpensesPaise, 8_000_000);
    assert.equal(h.savingsRate.monthlySavingsPaise, 12_000_000);
    assert.equal(h.savingsRate.monthlyTransfersExcludedPaise, 2_000_000);
    assert.equal(h.savingsRate.rateBps, 6000);
    assert.equal(h.savingsRate.status, 'STRONG');

    // 3. Debt-to-Income: 0.5L / 2.0L = 25.00% (2500 bps, HEALTHY)
    assert.equal(h.debtToIncome.monthlyDebtEmisPaise, 5_000_000);
    assert.equal(h.debtToIncome.ratioBps, 2500);
    assert.equal(h.debtToIncome.status, 'HEALTHY');

    // 4. Liquid Ratio: 3.0L / 5.0L Net Worth = 60.00% (6000 bps, STRONG), target aligns with HEALTHY rule (10%-25%)
    assert.equal(h.liquidRatio.liquidAssetsPaise, 30_000_000);
    assert.equal(h.liquidRatio.ratioBps, 6000);
    assert.equal(h.liquidRatio.benchmarkLabel, '10% to 25% of Net Worth');
    assert.equal(h.liquidRatio.status, 'STRONG');

    // 5. Investment Allocation: Gross Assets basis (4.8L / 7.0L = 6857 bps) aligned with breakdown shares; Net Worth ratio preserved
    assert.equal(h.investmentAllocation.investedAssetsPaise, 48_000_000);
    assert.equal(h.investmentAllocation.investedToTotalAssetsBps, 6857);
    assert.equal(h.investmentAllocation.investedToNetWorthBps, 9600);
    assert.equal(h.investmentAllocation.benchmarkLabel, 'Share of gross assets (age & risk based)');
    assert.equal(h.investmentAllocation.breakdown.equitiesPaise, 40_000_000);
    assert.equal(h.investmentAllocation.breakdown.mutualFundsEtfsPaise, 8_000_000);
    const totalShareBps =
      h.investmentAllocation.breakdown.equitiesShareBps +
      h.investmentAllocation.breakdown.mutualFundsEtfsShareBps +
      h.investmentAllocation.breakdown.bondsSgbShareBps +
      h.investmentAllocation.breakdown.goldShareBps +
      h.investmentAllocation.breakdown.realEstateShareBps +
      h.investmentAllocation.breakdown.depositsShareBps +
      h.investmentAllocation.breakdown.liquidCashShareBps;
    assert.ok(Math.abs(totalShareBps - 10000) <= 5, `Expected Gross Assets shares to sum near 10000 bps, got ${totalShareBps}`);

    // Custom monthlyEssentialOverridePaise check: 3.0L / 1.0L = 3.0 months (HEALTHY)
    const overrideRes = await request(
      baseUrl,
      'GET',
      `/api/health-metrics?month=${month}&asOfDate=${refDate}&monthlyEssentialOverridePaise=10000000`
    );
    assert.equal(overrideRes.status, 200);
    assert.equal(overrideRes.data.emergencyFundRunway.usedCustomOverride, true);
    assert.equal(overrideRes.data.emergencyFundRunway.months, 3);
    assert.equal(overrideRes.data.emergencyFundRunway.status, 'HEALTHY');

    // Strict Financial Invariance: Net Worth & balances completely untouched!
    const nwAfter = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;
    assert.equal(nwAfter.totalAssetsPaise, nwBefore.totalAssetsPaise);
    assert.equal(nwAfter.liabilitiesPaise, nwBefore.liabilitiesPaise);
    assert.equal(nwAfter.netWorthPaise, nwBefore.netWorthPaise);
  });

  it('rejects float paise, invalid enums, bad dates, and invalid query params cleanly with 400', async () => {
    const floatTarget = await request(baseUrl, 'POST', '/api/goals', {
      name: 'Float Goal',
      goalType: 'CUSTOM',
      targetAmountPaise: 1000.5,
      targetDate: '2027-12-01'
    });
    assert.equal(floatTarget.status, 400);

    const badType = await request(baseUrl, 'POST', '/api/goals', {
      name: 'Bad Type',
      goalType: 'CRYPTO_MOON',
      targetAmountPaise: 100_000,
      targetDate: '2027-12-01'
    });
    assert.equal(badType.status, 400);

    const badDate = await request(baseUrl, 'POST', '/api/goals', {
      name: 'Bad Date',
      goalType: 'TRAVEL',
      targetAmountPaise: 100_000,
      targetDate: '2027-02-30'
    });
    assert.equal(badDate.status, 400);

    const badMonth = await request(baseUrl, 'GET', '/api/health-metrics?month=2026-13');
    assert.equal(badMonth.status, 400);

    const badOverride = await request(
      baseUrl,
      'GET',
      '/api/health-metrics?monthlyEssentialOverridePaise=-500'
    );
    assert.equal(badOverride.status, 400);
  });
});
