import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';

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

describe('Unified Net Worth Engine (Milestone 9 / Step 10)', () => {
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

  it('aggregates all asset & liability classes with exact solvency equation and zero double-counting', async () => {
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const incCat = cats.find((c: any) => c.type === 'INCOME');
    const expCat = cats.find((c: any) => c.type === 'EXPENSE');

    // 1. Liquid Cash = ₹5,00,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 50_000_000,
      date: '2026-12-01',
      description: 'Salary'
    });

    // 2. Credit Card due = ₹25,000 (-2,500,000 paise)
    const ccAcc = (
      await request(baseUrl, 'POST', '/api/accounts', {
        name: 'HDFC Regalia Card',
        type: 'CREDIT_CARD',
        initialBalancePaise: 0,
        currency: 'INR'
      })
    ).data;
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: ccAcc.id,
      categoryId: expCat.id,
      type: 'EXPENSE',
      amountPaise: 2_500_000,
      date: '2026-12-02',
      description: 'Travel'
    });

    // 3. Fixed Deposit (payout FD -> principal only ₹2,00,000) + RD
    await request(baseUrl, 'POST', '/api/deposits', {
      type: 'FD',
      name: 'SBI Payout FD',
      institutionName: 'State Bank of India',
      principalPaise: 20_000_000,
      interestRateBps: 700,
      startDate: '2026-01-01',
      maturityDate: '2027-01-01',
      payoutType: 'QUARTERLY_PAYOUT'
    });
    await request(baseUrl, 'POST', '/api/deposits', {
      type: 'RD',
      name: 'HDFC Goal RD',
      institutionName: 'HDFC Bank',
      principalPaise: 1_000_000,
      interestRateBps: 700,
      startDate: '2026-06-01',
      tenureMonths: 12,
      installmentsPaidCount: 6
    });

    // 4. Investments: Equity + MF + Bond + Gold
    const stock = (
      await request(baseUrl, 'POST', '/api/investments/instruments', {
        symbol: 'INFY',
        name: 'Infosys Ltd',
        assetClass: 'EQUITY_STOCK'
      })
    ).data;
    const buyStock = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: stock.id,
      type: 'BUY',
      tradeDate: '2026-06-01',
      quantity: 100,
      pricePerUnitPaise: 150_000 // ₹1,50,000
    });
    assert.equal(buyStock.status, 201);

    const gold = (
      await request(baseUrl, 'POST', '/api/investments/instruments', {
        symbol: 'SGB2031',
        name: 'Sovereign Gold Bond',
        assetClass: 'SGB'
      })
    ).data;
    const buyGold = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: gold.id,
      type: 'BUY',
      tradeDate: '2026-06-01',
      quantity: 10,
      pricePerUnitPaise: 700_000 // ₹70,000
    });
    assert.equal(buyGold.status, 201);

    // 5. Real Estate = ₹1,00,00,000
    await request(baseUrl, 'POST', '/api/properties', {
      name: 'Bengaluru Flat',
      type: 'RESIDENTIAL_APARTMENT',
      location: { city: 'Bengaluru', state: 'Karnataka' },
      purchaseDate: '2024-01-01',
      basePurchasePricePaise: 850_000_000,
      currentEstimatedValuePaise: 1_000_000_000
    });

    // 6. Loans: Home Loan ₹40,00,000 + Paid-Off Loan (0 contribution)
    await request(baseUrl, 'POST', '/api/loans', {
      name: 'HDFC Home Loan',
      institutionName: 'HDFC Bank',
      loanType: 'HOME_LOAN',
      originalPrincipalPaise: 500_000_000,
      currentOutstandingPrincipalPaise: 400_000_000,
      interestRateBps: 850,
      startDate: '2024-01-01',
      originalTenureMonths: 240,
      remainingTenureMonths: 200
    });
    await request(baseUrl, 'POST', '/api/loans', {
      name: 'Closed Car Loan',
      institutionName: 'Axis Bank',
      loanType: 'VEHICLE_LOAN',
      originalPrincipalPaise: 60_000_000,
      currentOutstandingPrincipalPaise: 0,
      interestRateBps: 900,
      monthlyEmiPaise: 1_500_000,
      startDate: '2021-01-01',
      originalTenureMonths: 48,
      remainingTenureMonths: 0,
      status: 'PAID_OFF'
    });

    // 7. External Accrued Tax Provision from Nidhish CA Engine = ₹45,000
    const taxRes = await request(
      baseUrl,
      'PATCH',
      '/api/net-worth/tax-provision?asOfDate=2026-12-15',
      { accruedTaxProvisionPaise: 4_500_000 }
    );
    assert.equal(taxRes.status, 200);
    const nw = taxRes.data;

    // Exact non-overlapping breakdown sums
    const assetSum = nw.assetBreakdown.reduce((s: number, a: any) => s + a.amountPaise, 0);
    const liabSum = nw.liabilityBreakdown.reduce((s: number, l: any) => s + l.amountPaise, 0);

    assert.equal(assetSum, nw.totalAssetsPaise);
    assert.equal(liabSum, nw.liabilitiesPaise);
    assert.equal(nw.liquidBalancePaise, 50_000_000);
    assert.equal(nw.creditCardLiabilitiesPaise, 2_500_000);
    assert.equal(nw.loanLiabilitiesPaise, 400_000_000);
    assert.equal(nw.liabilitiesPaise, 402_500_000);
    assert.equal(nw.accruedTaxProvisionPaise, 4_500_000);
    assert.equal(nw.totalObligationsPaise, 407_000_000);
    assert.equal(nw.netWorthPaise, nw.totalAssetsPaise - nw.totalObligationsPaise);
    assert.ok(nw.debtToAssetRatioBps > 0 && nw.debtToAssetRatioBps < 10000);
    assert.ok(nw.liquidRatioBps > 0 && nw.liquidRatioBps < 10000);
  });

  it('enforces Net Worth financial event impact rules (transfer neutral, income +, expense -, split EMI, valuation +)', async () => {
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const wallet = accounts.find((a: any) => a.name === 'Cash Wallet');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const incCat = cats.find((c: any) => c.type === 'INCOME');
    const expCat = cats.find((c: any) => c.type === 'EXPENSE');

    // Start at 0
    const nw0 = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-01')).data;
    assert.equal(nw0.netWorthPaise, 0);

    // 1. Income +₹1,50,000 -> ΔNW = +₹1,50,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 15_000_000,
      date: '2026-12-01',
      description: 'Monthly Salary'
    });
    const nw1 = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-01')).data;
    assert.equal(nw1.netWorthPaise - nw0.netWorthPaise, 15_000_000);

    // 2. Pure transfer ₹50,000 from HDFC Savings -> Cash Wallet -> ΔNW = 0
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      toAccountId: wallet.id,
      type: 'TRANSFER',
      amountPaise: 5_000_000,
      date: '2026-12-02',
      description: 'ATM Withdrawal'
    });
    const nw2 = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-02')).data;
    assert.equal(nw2.netWorthPaise - nw1.netWorthPaise, 0);

    // 3. Consumption expense ₹3,000 -> ΔNW = -₹3,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: wallet.id,
      categoryId: expCat.id,
      type: 'EXPENSE',
      amountPaise: 300_000,
      date: '2026-12-03',
      description: 'Dinner'
    });
    const nw3 = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-03')).data;
    assert.equal(nw3.netWorthPaise - nw2.netWorthPaise, -300_000);

    // 4. Market valuation gain +₹20,000 on Stock -> ΔNW = +₹20,000
    const inst = (
      await request(baseUrl, 'POST', '/api/investments/instruments', {
        symbol: 'TCS',
        name: 'Tata Consultancy Services',
        assetClass: 'EQUITY_STOCK'
      })
    ).data;
    const buyTcs = await request(baseUrl, 'POST', '/api/investments/trades', {
      instrumentId: inst.id,
      type: 'BUY',
      tradeDate: '2026-12-03',
      quantity: 10,
      pricePerUnitPaise: 300_000
    });
    assert.equal(buyTcs.status, 201);
    const nwBeforeGain = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-04')).data;
    const priceRes = await request(baseUrl, 'PATCH', `/api/investments/instruments/${inst.id}/price`, {
      lastMarketPricePaise: 500_000, // +₹2,000 x 10 = +₹20,000
      priceUpdatedAt: '2026-12-04'
    });
    assert.equal(priceRes.status, 200);
    const nwAfterGain = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-04')).data;
    assert.equal(nwAfterGain.netWorthPaise - nwBeforeGain.netWorthPaise, 2_000_000);

    // 5. Split Debt Repayment: ₹40,000 cash expense + ₹15,000 loan principal repaid -> ΔNW = -₹25,000 (interest only)
    const loan = (
      await request(baseUrl, 'POST', '/api/loans', {
        name: 'Home Loan',
        institutionName: 'HDFC Bank',
        loanType: 'HOME_LOAN',
        originalPrincipalPaise: 300_000_000,
        currentOutstandingPrincipalPaise: 300_000_000,
        interestRateBps: 1000,
        monthlyEmiPaise: 4_000_000,
        startDate: '2026-01-01',
        originalTenureMonths: 120
      })
    ).data;
    const nwBeforeEmi = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-05')).data;
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: expCat.id,
      type: 'EXPENSE',
      amountPaise: 4_000_000, // ₹40,000 cash out
      date: '2026-12-05',
      description: 'Home Loan EMI'
    });
    await request(baseUrl, 'POST', `/api/loans/${loan.id}/payments`, {
      kind: 'EMI',
      paymentDate: '2026-12-05',
      totalAmountPaise: 4_000_000,
      principalComponentPaise: 1_500_000, // ₹15,000 principal reduced
      interestComponentPaise: 2_500_000 // ₹25,000 interest
    });
    const nwAfterEmi = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-05')).data;
    assert.equal(nwAfterEmi.netWorthPaise - nwBeforeEmi.netWorthPaise, -2_500_000);
  });

  it('captures, upserts, and deletes historical snapshots, computes MoM growth & wealth velocity, and preserves invariance', async () => {
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const incCat = cats.find((c: any) => c.type === 'INCOME');

    // Oct 2026: ₹1,00,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 10_000_000,
      date: '2026-10-15',
      description: 'Oct Savings'
    });
    const s1 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2026-10-15',
      note: 'Oct checkpoint'
    });
    assert.equal(s1.status, 201);
    assert.equal(s1.data.netWorthPaise, 10_000_000);

    // Nov 2026: +₹50,000 -> ₹1,50,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 5_000_000,
      date: '2026-11-15',
      description: 'Nov Savings'
    });
    const s2 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2026-11-15',
      note: 'Nov checkpoint'
    });
    assert.equal(s2.status, 201);
    assert.equal(s2.data.netWorthPaise, 15_000_000);

    // Dec 2026: +₹70,000 -> ₹2,20,000
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 7_000_000,
      date: '2026-12-15',
      description: 'Dec Savings'
    });
    const s3 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2026-12-15',
      note: 'Dec checkpoint'
    });
    assert.equal(s3.status, 201);

    // Re-capturing same date upserts (no duplicate date row!)
    const s3Updated = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2026-12-15',
      note: 'Dec checkpoint refreshed'
    });
    assert.equal(s3Updated.status, 201);
    assert.equal(s3Updated.data.id, s3.data.id);
    assert.equal(s3Updated.data.note, 'Dec checkpoint refreshed');

    const histRes = await request(baseUrl, 'GET', '/api/net-worth/snapshots?asOfDate=2026-12-15');
    assert.equal(histRes.status, 200);
    assert.equal(histRes.data.snapshots.length, 3);
    assert.equal(histRes.data.trajectory.growthSinceLastSnapshotPaise, 7_000_000);
    assert.equal(histRes.data.trajectory.growthSinceLastMonthPaise, 7_000_000);
    // +₹1,20,000 over 61 days (~2 months) -> ~₹59,877/mo velocity
    assert.ok(
      histRes.data.trajectory.wealthVelocityPaisePerMonth > 5_500_000 &&
        histRes.data.trajectory.wealthVelocityPaisePerMonth < 6_500_000
    );

    // Rejects invalid tax provision (negative / float) with 400
    const badNeg = await request(baseUrl, 'PATCH', '/api/net-worth/tax-provision', {
      accruedTaxProvisionPaise: -100
    });
    assert.equal(badNeg.status, 400);
    const badFloat = await request(baseUrl, 'PATCH', '/api/net-worth/tax-provision', {
      accruedTaxProvisionPaise: 123.45
    });
    assert.equal(badFloat.status, 400);

    // Delete snapshot + 404 on missing ID
    const delOk = await request(baseUrl, 'DELETE', `/api/net-worth/snapshots/${s1.data.id}`);
    assert.equal(delOk.status, 200);
    const del404 = await request(baseUrl, 'DELETE', '/api/net-worth/snapshots/nws_999');
    assert.equal(del404.status, 404);
  });

  it('guards wealth velocity against short-span extrapolation (< 30 days) and handles 0/1/30+ day spans cleanly', async () => {
    const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
    const hdfc = accounts.find((a: any) => a.name === 'HDFC Savings');
    const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
    const incCat = cats.find((c: any) => c.type === 'INCOME');

    // 0 snapshots
    const emptyHist = await request(baseUrl, 'GET', '/api/net-worth/snapshots?asOfDate=2027-01-02');
    assert.equal(emptyHist.status, 200);
    assert.equal(emptyHist.data.trajectory.wealthVelocityPaisePerMonth, null);
    assert.equal(emptyHist.data.trajectory.velocityWindowSpanDays, null);
    assert.equal(emptyHist.data.trajectory.velocityWindowDeltaPaise, null);

    // 1 snapshot (2026-12-31)
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 10_000_000,
      date: '2026-12-31',
      description: 'Year-end balance'
    });
    const snap1 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2026-12-31',
      note: 'Dec 31 baseline'
    });
    assert.equal(snap1.status, 201);

    const oneHist = await request(baseUrl, 'GET', '/api/net-worth/snapshots?asOfDate=2027-01-02');
    assert.equal(oneHist.data.trajectory.wealthVelocityPaisePerMonth, null);
    assert.equal(oneHist.data.trajectory.velocityWindowSpanDays, 0);
    assert.equal(oneHist.data.trajectory.velocityWindowDeltaPaise, null);

    // 2 snapshots, 2 days apart (+₹46,220.51 = +4,622,051 paise) -> MUST NOT extrapolate monthly average
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 4_622_051,
      date: '2027-01-02',
      description: 'Two-day inflow'
    });
    const snap2 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2027-01-02',
      note: 'Jan 2 live snapshot'
    });
    assert.equal(snap2.status, 201);

    const shortHist = await request(baseUrl, 'GET', '/api/net-worth/snapshots?asOfDate=2027-01-02');
    assert.equal(shortHist.data.trajectory.wealthVelocityPaisePerMonth, null);
    assert.equal(shortHist.data.trajectory.velocityWindowSpanDays, 2);
    assert.equal(shortHist.data.trajectory.velocityWindowDeltaPaise, 4_622_051);

    // 3rd snapshot >= 30 days after first (2027-01-30 -> 30 days after 2026-12-31) -> computes monthly avg
    await request(baseUrl, 'POST', '/api/transactions', {
      accountId: hdfc.id,
      categoryId: incCat.id,
      type: 'INCOME',
      amountPaise: 1_377_949, // total delta over 30d = ₹60,000.00 (6,000,000 paise)
      date: '2027-01-30',
      description: 'Jan month-end inflow'
    });
    const snap3 = await request(baseUrl, 'POST', '/api/net-worth/snapshots', {
      snapshotDate: '2027-01-30',
      note: 'Jan 30 checkpoint'
    });
    assert.equal(snap3.status, 201);

    const longHist = await request(baseUrl, 'GET', '/api/net-worth/snapshots?asOfDate=2027-01-30');
    assert.equal(longHist.data.trajectory.velocityWindowSpanDays, 30);
    assert.equal(longHist.data.trajectory.velocityWindowDeltaPaise, 6_000_000);
    assert.equal(
      longHist.data.trajectory.wealthVelocityPaisePerMonth,
      Math.round((6_000_000 * 30.4375) / 30)
    );
  });
});
