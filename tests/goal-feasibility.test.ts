import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';
import { computePhaseOneOption, isLedgerEmiExpense } from '../src/services/goal-health.service';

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

describe('Goal Feasibility & Adjust Plan ("Dream vs. Plan")', () => {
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

  it('classifies ledger EMI expense detection and Phase 1 20% down payment with DTI headroom deterministically', () => {
    assert.equal(isLedgerEmiExpense('Loan EMI', '', 'Monthly payment'), true);
    assert.equal(isLedgerEmiExpense('Other Expense', '', 'HDFC Home Loan EMI'), true);
    assert.equal(isLedgerEmiExpense('Groceries', '', 'Blinkit order'), false);

    // ₹45,00,000 car goal -> Phase 1 = ₹9,00,000 (20%), financed ₹36,00,000 @ 9.50% 60m
    const phaseOne = computePhaseOneOption('VEHICLE', 450_000_000, 10_000_000, 0, 20_000_000);
    assert.ok(phaseOne);
    assert.equal(phaseOne.phaseOneTargetPaise, 90_000_000);
    assert.equal(phaseOne.remainingForPhaseOnePaise, 80_000_000);
    assert.equal(phaseOne.estimatedFinancedPrincipalPaise, 360_000_000);
    assert.equal(phaseOne.downPaymentBps, 2000);
    assert.equal(phaseOne.withinHealthyDti, false); // ~₹75.6k EMI on ₹2L income > 35%

    // ₹15,00,000 car goal on ₹2,00,000 income -> 80% financed (₹12L) EMI ~₹25.2k (~12.6% DTI <= 35%)
    const feasibleCar = computePhaseOneOption('VEHICLE', 150_000_000, 0, 0, 20_000_000);
    assert.ok(feasibleCar);
    assert.equal(feasibleCar.phaseOneTargetPaise, 30_000_000);
    assert.equal(feasibleCar.withinHealthyDti, true);

    // Non-vehicle/house goal returns null
    assert.equal(computePhaseOneOption('TRAVEL', 20_000_000, 0, 0, 20_000_000), null);
  });

  it('excludes WISHLIST and PAUSED goals from active REQUIRED MONTHLY SIP and REMAINING GAP while keeping progress intact', async () => {
    const refDate = '2026-12-01';
    const month = '2026-12';

    // Active goal: ₹1,20,000 target over 12 months -> ₹10,000/mo required
    const activeRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Emergency Starter',
      goalType: 'EMERGENCY_FUND',
      targetAmountPaise: 12_000_000,
      manualAllocatedPaise: 0,
      targetDate: '2027-12-01',
      priority: 'ESSENTIAL',
      lifecycleState: 'ACTIVE'
    });
    assert.equal(activeRes.status, 201);
    assert.equal(activeRes.data.feasibility.status, 'NO_INCOME_DATA');
    assert.equal(activeRes.data.feasibility.label, 'Add income to check feasibility');

    // Wishlist dream: ₹45,00,000 car saved with ₹0 income — must succeed calmly & NOT inflate active SIP/gap
    const wishlistRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Dream SUV',
      goalType: 'VEHICLE',
      targetAmountPaise: 450_000_000,
      manualAllocatedPaise: 5_000_000,
      targetDate: '2027-12-01',
      priority: 'DISCRETIONARY',
      lifecycleState: 'WISHLIST'
    });
    assert.equal(wishlistRes.status, 201);
    assert.equal(wishlistRes.data.lifecycleState, 'WISHLIST');
    assert.equal(wishlistRes.data.displayStatus, 'WISHLIST');
    assert.equal(wishlistRes.data.requiredMonthlySipPaise, 0);
    assert.equal(wishlistRes.data.feasibility.status, 'NOT_APPLICABLE');

    // Paused goal: ₹2,40,000 travel goal -> excluded from active SIP & gap
    const pausedRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Japan Trip',
      goalType: 'TRAVEL',
      targetAmountPaise: 24_000_000,
      manualAllocatedPaise: 4_000_000,
      targetDate: '2027-12-01',
      priority: 'DISCRETIONARY',
      lifecycleState: 'PAUSED'
    });
    assert.equal(pausedRes.status, 201);
    assert.equal(pausedRes.data.lifecycleState, 'PAUSED');
    assert.equal(pausedRes.data.displayStatus, 'PAUSED');
    assert.equal(pausedRes.data.requiredMonthlySipPaise, 0);

    const overview = (await request(baseUrl, 'GET', `/api/goals?asOfDate=${refDate}&month=${month}`)).data;
    assert.equal(overview.summary.totalCount, 3);
    assert.equal(overview.summary.activeCount, 1);
    assert.equal(overview.summary.wishlistCount, 1);
    assert.equal(overview.summary.pausedCount, 1);
    // Only the active goal's ₹10,000/mo and ₹1,20,000 gap count in active headlines!
    assert.equal(overview.summary.activeRequiredMonthlySipPaise, 1_000_000);
    assert.equal(overview.summary.totalMonthlyRequiredPaise, 1_000_000);
    assert.equal(overview.summary.activeRemainingGapPaise, 12_000_000);
    assert.equal(overview.summary.totalRemainingPaise, 12_000_000);
    assert.equal(overview.summary.wishlistTargetPaise, 450_000_000);
    assert.equal(overview.summary.wishlistAllocatedPaise, 5_000_000);

    // Move WISHLIST -> ACTIVE via Adjust Plan RESUME preserves ₹50,000 progress
    const resumed = await request(
      baseUrl,
      'POST',
      `/api/goals/${wishlistRes.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'RESUME' }
    );
    assert.equal(resumed.status, 200);
    assert.equal(resumed.data.lifecycleState, 'ACTIVE');
    assert.equal(resumed.data.currentAllocatedPaise, 5_000_000);
  });

  it('handles OVERDUE goals calmly with requiredMonthlySipPaise: null and excludes single-month lump sum from active SIP', async () => {
    const refDate = '2026-12-15';
    const month = '2026-12';

    const overdueRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Past Due Laptop',
      goalType: 'CUSTOM',
      targetAmountPaise: 15_000_000,
      manualAllocatedPaise: 3_000_000,
      targetDate: '2026-10-01',
      priority: 'IMPORTANT'
    });
    assert.equal(overdueRes.status, 201);
    assert.equal(overdueRes.data.isOverdue, true);
    assert.equal(overdueRes.data.displayStatus, 'OVERDUE');
    assert.equal(overdueRes.data.requiredMonthlySipPaise, null);
    assert.equal(overdueRes.data.overduePrompt, 'Target date passed — re-plan timeline');

    const overview = (await request(baseUrl, 'GET', `/api/goals?asOfDate=${refDate}&month=${month}`)).data;
    assert.equal(overview.summary.overdueCount, 1);
    assert.equal(overview.summary.activeRequiredMonthlySipPaise, 0); // NO bogus 1-month ₹1.2L lump-sum demand!

    // Filter by status=OVERDUE returns the overdue goal
    const onlyOverdue = (
      await request(baseUrl, 'GET', `/api/goals?asOfDate=${refDate}&month=${month}&status=OVERDUE`)
    ).data;
    assert.equal(onlyOverdue.goals.length, 1);
    assert.equal(onlyOverdue.goals[0].id, overdueRes.data.id);

    // Re-plan overdue goal by extending date via adjust-plan
    const extended = await request(
      baseUrl,
      'POST',
      `/api/goals/${overdueRes.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'EXTEND_TARGET_DATE', targetDate: '2027-12-15' }
    );
    assert.equal(extended.status, 200);
    assert.equal(extended.data.isOverdue, false);
    assert.equal(extended.data.displayStatus, 'IN_PROGRESS');
    assert.equal(extended.data.requiredMonthlySipPaise, 1_000_000); // ₹12L / 12m = ₹10k/mo
  });

  it('computes FEASIBLE, STRETCH, and BEYOND_CURRENT_INCOME transitions without EMI double-counting or ledger mutation', async () => {
    const refDate = '2026-12-15';
    const month = '2026-12';

    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const salaryCat = cats.find((c: any) => c.name === 'Salary');
    const rentCat = cats.find((c: any) => c.name === 'Rent');
    const otherExpCat = cats.find((c: any) => c.name === 'Other Expense');

    // Monthly Income: ₹2,00,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 20_000_000,
      date: '2026-12-01',
      categoryId: salaryCat.id,
      description: 'December Salary'
    });
    // Living expense: Rent ₹60,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 6_000_000,
      date: '2026-12-03',
      categoryId: rentCat.id,
      description: 'House Rent'
    });
    // Active loan with ₹40,000/mo EMI
    await request(baseUrl, 'POST', `/api/loans?asOfDate=${refDate}`, {
      name: 'HDFC Home Loan',
      institutionName: 'HDFC Bank',
      loanType: 'HOME_LOAN',
      originalPrincipalPaise: 400_000_000,
      currentOutstandingPrincipalPaise: 350_000_000,
      interestRateBps: 850,
      interestType: 'FLOATING_REPO_LINKED',
      monthlyEmiPaise: 4_000_000,
      startDate: '2025-01-01',
      originalTenureMonths: 120,
      remainingTenureMonths: 96,
      status: 'ACTIVE'
    });
    // Surplus BEFORE recording EMI in ledger: ₹2,00,000 - ₹60,000 - ₹40,000 = ₹1,00,000/mo

    // 1. FEASIBLE goal: ₹3,60,000 over 12m = ₹30,000/mo (30% of ₹1,00,000 surplus <= 60%)
    const feasibleGoal = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Education Fund',
      goalType: 'EDUCATION',
      targetAmountPaise: 36_000_000,
      plannedMonthlyContributionPaise: 3_000_000,
      targetDate: '2027-12-15',
      priority: 'ESSENTIAL'
    });
    assert.equal(feasibleGoal.status, 201);
    assert.equal(feasibleGoal.data.feasibility.monthlySurplusPaise, 10_000_000);
    assert.equal(feasibleGoal.data.feasibility.deductedIncrementalEmiPaise, 4_000_000);
    assert.equal(feasibleGoal.data.feasibility.status, 'FEASIBLE');
    assert.equal(feasibleGoal.data.feasibility.surplusShareBps, 3000); // 30%
    assert.equal(feasibleGoal.data.feasibility.monthlySurplusGapPaise, 0);

    // Verify EMI double-count guard: now ALSO log the ₹40,000 EMI as a ledger expense tx
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 4_000_000,
      date: '2026-12-05',
      categoryId: otherExpCat.id,
      description: 'HDFC Home Loan EMI'
    });
    const afterEmiTx = (
      await request(baseUrl, 'GET', `/api/goals/${feasibleGoal.data.id}?asOfDate=${refDate}&month=${month}`)
    ).data;
    assert.equal(afterEmiTx.feasibility.ledgerRecordedEmiExpensesPaise, 4_000_000);
    assert.equal(afterEmiTx.feasibility.deductedIncrementalEmiPaise, 0);
    // Surplus stays EXACTLY ₹1,00,000/mo — NOT ₹60,000/mo!
    assert.equal(afterEmiTx.feasibility.monthlySurplusPaise, 10_000_000);

    // 2. STRETCH goal: ₹8,40,000 over 12m = ₹70,000/mo (70% of ₹1,00,000 surplus > 60%)
    const stretchGoal = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'House Renovation',
      goalType: 'CUSTOM',
      targetAmountPaise: 84_000_000,
      targetDate: '2027-12-15',
      priority: 'IMPORTANT'
    });
    assert.equal(stretchGoal.status, 201);
    assert.equal(stretchGoal.data.feasibility.status, 'STRETCH');
    assert.equal(stretchGoal.data.feasibility.surplusShareBps, 7000); // 70%

    // 3. BEYOND_CURRENT_INCOME goal: ₹45,00,000 car over 12m = ₹3,75,000/mo > ₹1,00,000/mo surplus
    const nwBefore = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;
    const carGoal = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Luxury SUV',
      goalType: 'VEHICLE',
      targetAmountPaise: 450_000_000,
      plannedMonthlyContributionPaise: 5_000_000,
      targetDate: '2027-12-15',
      priority: 'DISCRETIONARY'
    });
    assert.equal(carGoal.status, 201); // Never blocks saving!
    assert.equal(carGoal.data.feasibility.status, 'BEYOND_CURRENT_INCOME');
    assert.equal(carGoal.data.feasibility.monthlySurplusGapPaise, 27_500_000); // ₹3.75L - ₹1.00L = ₹2.75L
    assert.equal(carGoal.data.feasibility.projectedMonthsAtCurrentSurplus, 45); // ₹45L / ₹1L = 45m
    assert.equal(carGoal.data.feasibility.projectedDateAtCurrentSurplus, '2030-09-15');
    assert.equal(carGoal.data.feasibility.projectedAmountAtTargetDatePaise, 60_000_000); // ₹50k * 12m
    assert.ok(carGoal.data.feasibility.phaseOneOption);
    assert.equal(carGoal.data.feasibility.phaseOneOption.phaseOneTargetPaise, 90_000_000); // 20% = ₹9,00,000

    // 4. Switch Car Goal to Phase 1 (20% Down Payment = ₹9,00,000 -> ₹75,000/mo over 12m -> STRETCH, no longer BEYOND)
    const phaseOneRes = await request(
      baseUrl,
      'POST',
      `/api/goals/${carGoal.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'SWITCH_TO_PHASE_ONE' }
    );
    assert.equal(phaseOneRes.status, 200);
    assert.equal(phaseOneRes.data.targetAmountPaise, 90_000_000);
    assert.equal(phaseOneRes.data.requiredMonthlySipPaise, 7_500_000); // ₹75k/mo <= ₹1L surplus
    assert.equal(phaseOneRes.data.feasibility.status, 'STRETCH');

    // 5. Auto-extend target date using projectedDateAtCurrentSurplus
    const autoExtend = await request(
      baseUrl,
      'POST',
      `/api/goals/${carGoal.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'EXTEND_TARGET_DATE' }
    );
    assert.equal(autoExtend.status, 200);
    assert.equal(autoExtend.data.targetDate, '2027-09-15'); // ceil(90L / 10L) = 9 months from 2026-12-15

    // 6. Pause & Move to Wishlist actions
    const paused = await request(
      baseUrl,
      'POST',
      `/api/goals/${carGoal.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'PAUSE' }
    );
    assert.equal(paused.status, 200);
    assert.equal(paused.data.lifecycleState, 'PAUSED');

    const wishlisted = await request(
      baseUrl,
      'POST',
      `/api/goals/${carGoal.data.id}/adjust-plan?asOfDate=${refDate}&month=${month}`,
      { action: 'MOVE_TO_WISHLIST' }
    );
    assert.equal(wishlisted.status, 200);
    assert.equal(wishlisted.data.lifecycleState, 'WISHLIST');

    // Strict Financial Invariance: zero mutation to Net Worth, accounts, or transactions!
    const nwAfter = (await request(baseUrl, 'GET', `/api/net-worth?asOfDate=${refDate}`)).data;
    assert.equal(nwAfter.totalAssetsPaise, nwBefore.totalAssetsPaise);
    assert.equal(nwAfter.liabilitiesPaise, nwBefore.liabilitiesPaise);
    assert.equal(nwAfter.netWorthPaise, nwBefore.netWorthPaise);
  });

  it('evaluates cumulative surplus by priority tier (ESSENTIAL -> IMPORTANT -> DISCRETIONARY) so discretionary dreams never degrade Essential goals', async () => {
    const refDate = '2026-12-31';
    const month = '2026-12';

    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const salaryCat = cats.find((c: any) => c.name === 'Salary');
    const rentCat = cats.find((c: any) => c.name === 'Rent');

    // Monthly Income: ₹1,50,000; Expenses: ₹60,000; Active Loan EMI: ₹20,000 -> Free surplus = ₹70,000/mo
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'INCOME',
      amountPaise: 15_000_000,
      date: '2026-12-01',
      categoryId: salaryCat.id,
      description: 'Dec Salary'
    });
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      type: 'EXPENSE',
      amountPaise: 6_000_000,
      date: '2026-12-02',
      categoryId: rentCat.id,
      description: 'Dec Living Expenses'
    });
    await request(baseUrl, 'POST', `/api/loans?asOfDate=${refDate}`, {
      name: 'Personal Loan',
      institutionName: 'HDFC Bank',
      loanType: 'PERSONAL_LOAN',
      originalPrincipalPaise: 50_000_000,
      currentOutstandingPrincipalPaise: 40_000_000,
      interestRateBps: 1100,
      interestType: 'FIXED',
      monthlyEmiPaise: 2_000_000,
      startDate: '2026-01-01',
      originalTenureMonths: 36,
      remainingTenureMonths: 24,
      status: 'ACTIVE'
    });

    // 1. ESSENTIAL goal: ₹2,40,000 over 12m = ₹20,000/mo (28.6% of ₹70,000 surplus)
    const essentialRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Emergency Fund (6 Months)',
      goalType: 'EMERGENCY_FUND',
      targetAmountPaise: 24_000_000,
      targetDate: '2027-12-31',
      priority: 'ESSENTIAL'
    });
    assert.equal(essentialRes.status, 201);

    // 2. IMPORTANT goal: ₹5,40,000 over 12m = ₹45,000/mo (64.3% solo; ESSENTIAL+IMPORTANT = ₹65,000 <= ₹70,000)
    const importantRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Home Down Payment',
      goalType: 'HOUSE_DOWNPAYMENT',
      targetAmountPaise: 54_000_000,
      targetDate: '2027-12-31',
      priority: 'IMPORTANT'
    });
    assert.equal(importantRes.status, 201);

    // 3. DISCRETIONARY BEYOND_CURRENT_INCOME goal: ₹45,00,000 over 12m = ₹3,75,000/mo
    const dreamSuvRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Dream SUV (Full Price)',
      goalType: 'VEHICLE',
      targetAmountPaise: 450_000_000,
      targetDate: '2027-12-31',
      priority: 'DISCRETIONARY'
    });
    assert.equal(dreamSuvRes.status, 201);

    const overview1 = (await request(baseUrl, 'GET', `/api/goals?asOfDate=${refDate}&month=${month}`)).data;
    assert.deepEqual(overview1.surplus.cumulativeSipByPriorityPaise, {
      ESSENTIAL: 2_000_000,
      IMPORTANT: 6_500_000,
      DISCRETIONARY: 44_000_000
    });

    const ef1 = overview1.goals.find((g: any) => g.id === essentialRes.data.id);
    const home1 = overview1.goals.find((g: any) => g.id === importantRes.data.id);
    const suv1 = overview1.goals.find((g: any) => g.id === dreamSuvRes.data.id);

    // ESSENTIAL stays cleanly FEASIBLE despite discretionary Dream SUV!
    assert.equal(ef1.feasibility.status, 'FEASIBLE');
    assert.equal(ef1.feasibility.tierCumulativeSipPaise, 2_000_000);
    assert.equal(ef1.feasibility.cumulativeSurplusExceeded, false);
    assert.equal(ef1.feasibility.allActiveSurplusExceeded, true);
    assert.match(ef1.feasibility.advisoryMessage, /lower-priority active goals/i);

    // IMPORTANT is STRETCH only from its 64.3% solo share (tier sum ₹65k <= ₹70k)
    assert.equal(home1.feasibility.status, 'STRETCH');
    assert.equal(home1.feasibility.tierCumulativeSipPaise, 6_500_000);
    assert.equal(home1.feasibility.cumulativeSurplusExceeded, false);

    // DISCRETIONARY SUV is BEYOND_CURRENT_INCOME
    assert.equal(suv1.feasibility.status, 'BEYOND_CURRENT_INCOME');

    // 4. Add a small IMPORTANT goal (₹10,000/mo = 14.3% solo) pushing ESSENTIAL+IMPORTANT to ₹75,000 > ₹70,000
    const laptopImportantRes = await request(baseUrl, 'POST', `/api/goals?asOfDate=${refDate}&month=${month}`, {
      name: 'Workstation Upgrade',
      goalType: 'CUSTOM',
      targetAmountPaise: 12_000_000,
      targetDate: '2027-12-31',
      priority: 'IMPORTANT'
    });
    assert.equal(laptopImportantRes.status, 201);

    const overview2 = (await request(baseUrl, 'GET', `/api/goals?asOfDate=${refDate}&month=${month}`)).data;
    const ef2 = overview2.goals.find((g: any) => g.id === essentialRes.data.id);
    const laptop2 = overview2.goals.find((g: any) => g.id === laptopImportantRes.data.id);

    // ESSENTIAL STILL stays FEASIBLE!
    assert.equal(ef2.feasibility.status, 'FEASIBLE');
    assert.equal(ef2.feasibility.cumulativeSurplusExceeded, false);

    // Small IMPORTANT goal (14.3% solo) turns STRETCH strictly due to Essential + Important cumulative overflow
    assert.equal(laptop2.feasibility.status, 'STRETCH');
    assert.equal(laptop2.feasibility.surplusShareBps, 1429);
    assert.equal(laptop2.feasibility.tierCumulativeSipPaise, 7_500_000);
    assert.equal(laptop2.feasibility.cumulativeSurplusExceeded, true);
    assert.match(laptop2.feasibility.advisoryMessage, /Essential & Important/);
  });
});
