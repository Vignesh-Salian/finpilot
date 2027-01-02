import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../src/app';

describe('Subscriptions & Upcoming Payments REST API (M4 Slice 3)', () => {
  let server: http.Server;
  let baseUrl: string;
  let hdfcAccountId: string;
  let cashAccountId: string;
  let entertainmentCatId: string;
  let utilitiesCatId: string;
  let salaryCatId: string;

  beforeEach(async () => {
    const { app } = createApp();
    server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;

    const accounts: any[] = await (await fetch(`${baseUrl}/api/accounts`)).json();
    hdfcAccountId = accounts.find(a => a.name === 'HDFC Savings').id;
    cashAccountId = accounts.find(a => a.name === 'Cash Wallet').id;

    const categories: any[] = await (await fetch(`${baseUrl}/api/categories`)).json();
    entertainmentCatId = categories.find(c => c.type === 'EXPENSE' && c.name === 'Entertainment').id;
    utilitiesCatId = categories.find(c => c.type === 'EXPENSE' && c.name === 'Utilities').id;
    salaryCatId = categories.find(c => c.type === 'INCOME' && c.name === 'Salary').id;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('supports full CRUD lifecycle for /api/subscriptions with derived read model and logo enrichment', async () => {
    // 1. Create Netflix monthly subscription (omitting merchantId and categoryId -> auto-resolves Netflix)
    const createRes = await fetch(`${baseUrl}/api/subscriptions?asOfDate=2026-10-01`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Netflix',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2026-09-15',
        accountId: hdfcAccountId
      })
    });
    assert.strictEqual(createRes.status, 201);
    const created: any = await createRes.json();

    assert.ok(created.id.startsWith('sub_'));
    assert.strictEqual(created.name, 'Netflix');
    assert.strictEqual(created.amountPaise, 64900);
    assert.strictEqual(created.currency, 'INR');
    assert.strictEqual(created.status, 'ACTIVE');
    assert.strictEqual(created.nextPaymentDate, '2026-10-15');
    assert.strictEqual(created.accountName, 'HDFC Savings');
    assert.strictEqual(created.merchantName, 'Netflix');
    assert.strictEqual(created.merchantDomain, 'netflix.com');

    // 2. Read list & single item
    const listRes = await fetch(`${baseUrl}/api/subscriptions?asOfDate=2026-10-01`);
    assert.strictEqual(listRes.status, 200);
    const list: any[] = await listRes.json();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].id, created.id);

    const getRes = await fetch(`${baseUrl}/api/subscriptions/${created.id}?asOfDate=2026-10-20`);
    assert.strictEqual(getRes.status, 200);
    const fetched: any = await getRes.json();
    assert.strictEqual(fetched.nextPaymentDate, '2026-11-15');

    // 3. Patch status to PAUSED and update amount
    const patchRes = await fetch(`${baseUrl}/api/subscriptions/${created.id}?asOfDate=2026-10-20`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amountPaise: 79900,
        status: 'PAUSED'
      })
    });
    assert.strictEqual(patchRes.status, 200);
    const updated: any = await patchRes.json();
    assert.strictEqual(updated.amountPaise, 79900);
    assert.strictEqual(updated.status, 'PAUSED');
    assert.strictEqual(updated.nextPaymentDate, null);

    // 4. Filter by status
    const pausedRes = await fetch(`${baseUrl}/api/subscriptions?status=PAUSED`);
    assert.strictEqual((await pausedRes.json()).length, 1);
    const activeRes = await fetch(`${baseUrl}/api/subscriptions?status=ACTIVE`);
    assert.strictEqual((await activeRes.json()).length, 0);

    // 5. Delete subscription
    const delRes = await fetch(`${baseUrl}/api/subscriptions/${created.id}`, { method: 'DELETE' });
    assert.strictEqual(delRes.status, 200);
    assert.deepStrictEqual(await delRes.json(), { success: true });

    // 6. Second get / delete returns 404
    const missingRes = await fetch(`${baseUrl}/api/subscriptions/${created.id}`);
    assert.strictEqual(missingRes.status, 404);
  });

  it('rejects invalid payloads, floats, income categories, invalid dates, and bad query params with 400/404', async () => {
    // Zero amount
    const zeroAmt = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bad Sub',
        amountPaise: 0,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId
      })
    });
    assert.strictEqual(zeroAmt.status, 400);

    // Non-integer float amount
    const floatAmt = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Float Sub',
        amountPaise: 199.5,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId
      })
    });
    assert.strictEqual(floatAmt.status, 400);

    // Invalid frequency
    const badFreq = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Daily Sub',
        amountPaise: 10000,
        frequency: 'DAILY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId
      })
    });
    assert.strictEqual(badFreq.status, 400);

    // INCOME category rejected
    const incomeCat = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Salary Sub',
        amountPaise: 10000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        categoryId: salaryCatId
      })
    });
    assert.strictEqual(incomeCat.status, 400);

    // Non-existent account returns 404
    const badAcc = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Orphan Sub',
        amountPaise: 10000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_does_not_exist'
      })
    });
    assert.strictEqual(badAcc.status, 404);

    // Invalid windowDays on upcoming-payments returns 400
    const badWindow = await fetch(`${baseUrl}/api/upcoming-payments?windowDays=-5`);
    assert.strictEqual(badWindow.status, 400);
    const nonIntWindow = await fetch(`${baseUrl}/api/upcoming-payments?windowDays=12.5`);
    assert.strictEqual(nonIntWindow.status, 400);
  });

  it('derives read-only chronological /api/upcoming-payments with month-end clamping and excludes PAUSED/CANCELLED', async () => {
    // Sub 1: Monthly on 31st (Jan 31 -> Feb 28 -> Mar 31)
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Gym Membership',
        amountPaise: 150000,
        frequency: 'MONTHLY',
        startDate: '2026-01-31',
        accountId: hdfcAccountId,
        categoryId: utilitiesCatId
      })
    });

    // Sub 2: Weekly Spotify on Cash Wallet
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Spotify',
        amountPaise: 11900,
        frequency: 'WEEKLY',
        startDate: '2026-02-20',
        accountId: cashAccountId,
        categoryId: entertainmentCatId
      })
    });

    // Sub 3: Cancelled subscription (must never appear)
    await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Old Magazine',
        amountPaise: 29900,
        frequency: 'MONTHLY',
        startDate: '2026-02-25',
        accountId: hdfcAccountId,
        status: 'CANCELLED'
      })
    });

    const upRes = await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-02-25&windowDays=10`);
    assert.strictEqual(upRes.status, 200);
    const upBody: any = await upRes.json();
    const upcoming: any[] = upBody.payments;
    assert.ok(upBody.summary);

    // Expected: Spotify on 2026-02-27 (daysUntilDue 2), Gym on 2026-02-28 (daysUntilDue 3), Spotify on 2026-03-06 (daysUntilDue 9)
    assert.strictEqual(upcoming.length, 3);
    assert.strictEqual(upcoming[0].name, 'Spotify');
    assert.strictEqual(upcoming[0].dueDate, '2026-02-27');
    assert.strictEqual(upcoming[0].daysUntilDue, 2);
    assert.strictEqual(upcoming[0].merchantDomain, 'spotify.com');

    assert.strictEqual(upcoming[1].name, 'Gym Membership');
    assert.strictEqual(upcoming[1].dueDate, '2026-02-28');
    assert.strictEqual(upcoming[1].daysUntilDue, 3);

    assert.strictEqual(upcoming[2].name, 'Spotify');
    assert.strictEqual(upcoming[2].dueDate, '2026-03-06');
    assert.strictEqual(upcoming[2].daysUntilDue, 9);

    // Filter by accountId
    const hdfcOnlyBody: any = await (
      await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-02-25&windowDays=10&accountId=${hdfcAccountId}`)
    ).json();
    assert.strictEqual(hdfcOnlyBody.payments.length, 1);
    assert.strictEqual(hdfcOnlyBody.payments[0].name, 'Gym Membership');
  });

  it('enforces live HTTP deletion guards and maintains strict financial invariance', async () => {
    // Record initial snapshot of balances, transactions, and cash flow
    const accountsBefore: any[] = await (await fetch(`${baseUrl}/api/accounts`)).json();
    const txsBefore: any[] = await (await fetch(`${baseUrl}/api/transactions`)).json();
    const cfBefore: any = await (await fetch(`${baseUrl}/api/cash-flow`)).json();

    // Create a custom account & custom expense category for guard testing
    const tempAcc: any = await (
      await fetch(`${baseUrl}/api/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Axis Savings', type: 'SAVINGS', initialBalancePaise: 500000 })
      })
    ).json();

    const tempCat: any = await (
      await fetch(`${baseUrl}/api/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Cloud Storage', type: 'EXPENSE' })
      })
    ).json();

    const sub: any = await (
      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'iCloud+',
          amountPaise: 7500,
          frequency: 'MONTHLY',
          startDate: '2026-10-05',
          accountId: tempAcc.id,
          categoryId: tempCat.id,
          brandDomain: 'icloud.com',
          brandName: 'iCloud+'
        })
      })
    ).json();

    assert.strictEqual(sub.merchantDomain, 'icloud.com');

    // 1. Account deletion MUST be blocked while referenced by subscription
    const blockedAccDel = await fetch(`${baseUrl}/api/accounts/${tempAcc.id}`, { method: 'DELETE' });
    assert.strictEqual(blockedAccDel.status, 400);

    // 2. Deleting category clears subscription.categoryId to null cleanly
    const catDel = await fetch(`${baseUrl}/api/categories/${tempCat.id}`, { method: 'DELETE' });
    assert.strictEqual(catDel.status, 200);
    const subAfterCatDel: any = await (await fetch(`${baseUrl}/api/subscriptions/${sub.id}`)).json();
    assert.strictEqual(subAfterCatDel.categoryId, null);
    assert.strictEqual(subAfterCatDel.categoryName, null);

    // 3. Financial invariance: subscription never created fake transactions or mutated account balance/cash flow
    const tempAccNow: any = await (await fetch(`${baseUrl}/api/accounts/${tempAcc.id}`)).json();
    assert.strictEqual(tempAccNow.balancePaise, 500000);
    const txsNow: any[] = await (await fetch(`${baseUrl}/api/transactions`)).json();
    assert.strictEqual(txsNow.length, txsBefore.length);
    const cfNow: any = await (await fetch(`${baseUrl}/api/cash-flow`)).json();
    assert.deepStrictEqual(cfNow, cfBefore);

    // 4. After deleting subscription, account deletion succeeds
    const subDel = await fetch(`${baseUrl}/api/subscriptions/${sub.id}`, { method: 'DELETE' });
    assert.strictEqual(subDel.status, 200);
    const accDelOk = await fetch(`${baseUrl}/api/accounts/${tempAcc.id}`, { method: 'DELETE' });
    assert.strictEqual(accDelOk.status, 200);

    // Original accounts untouched
    const accountsAfter: any[] = await (await fetch(`${baseUrl}/api/accounts`)).json();
    assert.strictEqual(accountsAfter.length, accountsBefore.length);
  });

  describe('Insufficient Balance Before Due Date Projection (Read-Only Running Balance)', () => {
    it('marks single payment COVERED when balance === amountPaise and INSUFFICIENT_BALANCE when balance < amountPaise', async () => {
      const exactAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Exact Savings', type: 'SAVINGS', initialBalancePaise: 64900 })
        })
      ).json();

      const shortAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Short Savings', type: 'SAVINGS', initialBalancePaise: 20000 })
        })
      ).json();

      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Netflix Exact',
          amountPaise: 64900,
          frequency: 'MONTHLY',
          startDate: '2026-10-03',
          accountId: exactAcc.id
        })
      });

      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Spotify Short',
          amountPaise: 50000,
          frequency: 'MONTHLY',
          startDate: '2026-10-02',
          accountId: shortAcc.id
        })
      });

      const body: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-10-01&windowDays=30`)
      ).json();

      const exactPay = body.payments.find((p: any) => p.name === 'Netflix Exact');
      assert.strictEqual(exactPay.balanceBeforePaise, 64900);
      assert.strictEqual(exactPay.balanceAfterPaise, 0);
      assert.strictEqual(exactPay.shortfallPaise, 0);
      assert.strictEqual(exactPay.coverageStatus, 'COVERED');
      assert.strictEqual(exactPay.isUrgent, false);

      const shortPay = body.payments.find((p: any) => p.name === 'Spotify Short');
      assert.strictEqual(shortPay.balanceBeforePaise, 20000);
      assert.strictEqual(shortPay.balanceAfterPaise, -30000);
      assert.strictEqual(shortPay.shortfallPaise, 30000);
      assert.strictEqual(shortPay.coverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(shortPay.isUrgent, true); // daysUntilDue = 1 <= 3

      assert.strictEqual(body.summary.atRiskCount, 1);
      assert.strictEqual(body.summary.urgentAtRiskCount, 1);
      assert.strictEqual(body.summary.accountShortfalls.length, 1);
      assert.strictEqual(body.summary.accountShortfalls[0].accountId, shortAcc.id);
      assert.strictEqual(body.summary.accountShortfalls[0].shortfallPaise, 30000);
      assert.strictEqual(body.summary.accountShortfalls[0].earliestShortfallDate, '2026-10-02');
      assert.strictEqual(body.summary.accountShortfalls[0].affectedPaymentCount, 1);
    });

    it('projects cumulative stacking per account (₹600 balance: ₹499 day 2 COVERED -> ₹500 day 5 INSUFFICIENT_BALANCE shortfall ₹399)', async () => {
      const acc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Stacking Account', type: 'SAVINGS', initialBalancePaise: 60000 })
        })
      ).json();

      const subA: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Payment A',
            amountPaise: 49900,
            frequency: 'MONTHLY',
            startDate: '2026-10-03', // day +2 from 2026-10-01
            accountId: acc.id
          })
        })
      ).json();

      const subB: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Payment B',
            amountPaise: 50000,
            frequency: 'MONTHLY',
            startDate: '2026-10-06', // day +5 from 2026-10-01
            accountId: acc.id
          })
        })
      ).json();

      // Paused & Cancelled subs on the same account must NOT deduct from running balance
      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Paused Heavy',
          amountPaise: 900000,
          frequency: 'MONTHLY',
          startDate: '2026-10-02',
          accountId: acc.id,
          status: 'PAUSED'
        })
      });

      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Cancelled Heavy',
          amountPaise: 900000,
          frequency: 'MONTHLY',
          startDate: '2026-10-02',
          accountId: acc.id,
          status: 'CANCELLED'
        })
      });

      const body: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-10-01&windowDays=20`)
      ).json();

      assert.strictEqual(body.payments.length, 2);

      const pA = body.payments[0];
      assert.strictEqual(pA.subscriptionId, subA.id);
      assert.strictEqual(pA.balanceBeforePaise, 60000);
      assert.strictEqual(pA.balanceAfterPaise, 10100);
      assert.strictEqual(pA.shortfallPaise, 0);
      assert.strictEqual(pA.coverageStatus, 'COVERED');
      assert.strictEqual(pA.isUrgent, false);

      const pB = body.payments[1];
      assert.strictEqual(pB.subscriptionId, subB.id);
      assert.strictEqual(pB.balanceBeforePaise, 10100);
      assert.strictEqual(pB.balanceAfterPaise, -39900);
      assert.strictEqual(pB.shortfallPaise, 39900);
      assert.strictEqual(pB.coverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(pB.isUrgent, false); // daysUntilDue = 5 > 3

      assert.strictEqual(body.summary.atRiskCount, 1);
      assert.strictEqual(body.summary.urgentAtRiskCount, 0);
      assert.strictEqual(body.summary.accountShortfalls.length, 1);
      assert.deepStrictEqual(body.summary.accountShortfalls[0], {
        accountId: acc.id,
        accountName: 'Stacking Account',
        currentBalancePaise: 60000,
        totalUpcomingPaise: 99900,
        shortfallPaise: 39900,
        earliestShortfallDate: '2026-10-06',
        affectedPaymentCount: 1
      });

      // Verify GET /api/subscriptions enrichment matches projection and nulls PAUSED/CANCELLED
      const subsList: any[] = await (
        await fetch(`${baseUrl}/api/subscriptions?asOfDate=2026-10-01`)
      ).json();
      const sA = subsList.find(s => s.id === subA.id);
      const sB = subsList.find(s => s.id === subB.id);
      const sPaused = subsList.find(s => s.name === 'Paused Heavy');
      const sCancelled = subsList.find(s => s.name === 'Cancelled Heavy');

      assert.strictEqual(sA.nextPaymentCoverageStatus, 'COVERED');
      assert.strictEqual(sA.nextPaymentShortfallPaise, 0);
      assert.strictEqual(sB.nextPaymentCoverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(sB.nextPaymentShortfallPaise, 39900);
      assert.strictEqual(sPaused.nextPaymentCoverageStatus, null);
      assert.strictEqual(sPaused.nextPaymentShortfallPaise, null);
      assert.strictEqual(sCancelled.nextPaymentCoverageStatus, null);
      assert.strictEqual(sCancelled.nextPaymentShortfallPaise, null);
    });

    it('handles zero and negative balance accounts, independent accounts, and out-of-window subscriptions accurately', async () => {
      // Canara Bank has huge surplus (₹10,000), HDFC Savings has ₹0 -> Canara surplus MUST NOT cover HDFC shortfall
      const canaraAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Canara Bank', type: 'SAVINGS', initialBalancePaise: 1000000 })
        })
      ).json();

      // Credit card with negative balance (-₹200) via an expense
      const ccAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'ICICI Credit Card', type: 'CREDIT_CARD', initialBalancePaise: 0 })
        })
      ).json();
      await fetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: ccAcc.id,
          type: 'EXPENSE',
          amountPaise: 20000,
          date: '2026-10-01',
          description: 'Prior Card Spend'
        })
      });

      // Zero-balance HDFC Savings subscription due in 2 days (urgent!)
      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'HDFC Due Soon',
          amountPaise: 50000,
          frequency: 'MONTHLY',
          startDate: '2026-10-03',
          accountId: hdfcAccountId
        })
      });

      // Negative-balance Credit Card subscription due in 10 days (card dues != cash overdraft -> no shortfall)
      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'CC Renewal',
          amountPaise: 30000,
          frequency: 'MONTHLY',
          startDate: '2026-10-11',
          accountId: ccAcc.id
        })
      });

      // Canara covered subscription
      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Canara Covered',
          amountPaise: 100000,
          frequency: 'MONTHLY',
          startDate: '2026-10-04',
          accountId: canaraAcc.id
        })
      });

      // Out-of-window subscription (> 30 days away) -> coverage fields null on GET /api/subscriptions
      const farSub: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Annual Domain',
            amountPaise: 120000,
            frequency: 'YEARLY',
            startDate: '2026-12-15',
            accountId: hdfcAccountId
          })
        })
      ).json();

      const body: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-10-01&windowDays=30`)
      ).json();

      const hdfcPay = body.payments.find((p: any) => p.name === 'HDFC Due Soon');
      assert.strictEqual(hdfcPay.balanceBeforePaise, 0);
      assert.strictEqual(hdfcPay.balanceAfterPaise, -50000);
      assert.strictEqual(hdfcPay.shortfallPaise, 50000);
      assert.strictEqual(hdfcPay.coverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(hdfcPay.isUrgent, true);

      const ccPay = body.payments.find((p: any) => p.name === 'CC Renewal');
      assert.strictEqual(ccPay.balanceBeforePaise, -20000);
      assert.strictEqual(ccPay.balanceAfterPaise, -50000);
      assert.strictEqual(ccPay.shortfallPaise, 0);
      assert.strictEqual(ccPay.coverageStatus, 'COVERED');
      assert.strictEqual(ccPay.isUrgent, false);

      const canaraPay = body.payments.find((p: any) => p.name === 'Canara Covered');
      assert.strictEqual(canaraPay.coverageStatus, 'COVERED');
      assert.strictEqual(canaraPay.shortfallPaise, 0);
      assert.strictEqual(canaraPay.balanceAfterPaise, 900000);

      assert.strictEqual(body.summary.atRiskCount, 1);
      assert.strictEqual(body.summary.urgentAtRiskCount, 1);
      assert.strictEqual(body.summary.accountShortfalls.length, 1);
      assert.ok(!body.summary.accountShortfalls.some((a: any) => a.accountId === ccAcc.id));
      assert.ok(!body.summary.accountShortfalls.some((a: any) => a.accountId === canaraAcc.id));

      // Out-of-window subscription has null coverage status on /api/subscriptions
      const farRead: any = await (
        await fetch(`${baseUrl}/api/subscriptions/${farSub.id}?asOfDate=2026-10-01`)
      ).json();
      assert.strictEqual(farRead.nextPaymentDate, '2026-12-15');
      assert.strictEqual(farRead.nextPaymentCoverageStatus, null);
      assert.strictEqual(farRead.nextPaymentShortfallPaise, null);

      // Financial invariance: balances untouched
      const hdfcAfter: any = await (await fetch(`${baseUrl}/api/accounts/${hdfcAccountId}`)).json();
      const canaraAfter: any = await (await fetch(`${baseUrl}/api/accounts/${canaraAcc.id}`)).json();
      assert.strictEqual(hdfcAfter.balancePaise, 0);
      assert.strictEqual(canaraAfter.balancePaise, 1000000);
    });
  });

  describe('Strict endDate Validation, Skip Next Cycle & resumeDate Projection', () => {
    it('returns HTTP 400 when endDate is earlier than startDate on POST and PATCH', async () => {
      const badCreate = await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Bad Range Plan',
          amountPaise: 50000,
          frequency: 'MONTHLY',
          startDate: '2026-12-26',
          endDate: '2026-01-26',
          accountId: hdfcAccountId
        })
      });
      assert.strictEqual(badCreate.status, 400);
      const createErr: any = await badCreate.json();
      assert.match(createErr.error, /endDate/i);

      const created: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Valid Plan',
            amountPaise: 50000,
            frequency: 'MONTHLY',
            startDate: '2026-12-26',
            accountId: hdfcAccountId
          })
        })
      ).json();

      const badPatch = await fetch(`${baseUrl}/api/subscriptions/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endDate: '2026-01-26' })
      });
      assert.strictEqual(badPatch.status, 400);
      const patchErr: any = await badPatch.json();
      assert.match(patchErr.error, /endDate/i);
    });

    it('skips next cycle on Jan 31 anchor to Mar 31, re-enters 30-day window with shortfall status, and preserves financial invariance', async () => {
      const subAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Skip Test Savings', type: 'SAVINGS', initialBalancePaise: 20000 })
        })
      ).json();

      const created: any = await (
        await fetch(`${baseUrl}/api/subscriptions?asOfDate=2026-02-01`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Netflix 4K',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-01-31',
            accountId: subAcc.id
          })
        })
      ).json();

      assert.strictEqual(created.nextPaymentDate, '2026-02-28');

      // Skip the Feb cycle via POST /api/subscriptions/:id/skip-next
      const skipRes = await fetch(`${baseUrl}/api/subscriptions/${created.id}/skip-next?asOfDate=2026-02-01`, {
        method: 'POST'
      });
      assert.strictEqual(skipRes.status, 200);
      const skipped: any = await skipRes.json();

      // Anchor startDate stays 2026-01-31; resumeDate & nextPaymentDate advance to 2026-03-31 (no drift to Mar 28)
      assert.strictEqual(skipped.startDate, '2026-01-31');
      assert.strictEqual(skipped.resumeDate, '2026-03-31');
      assert.strictEqual(skipped.nextPaymentDate, '2026-03-31');

      // On Feb 1 (30-day window ends Mar 3), Feb 28 is skipped so upcoming payments is empty
      const febWindow: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-02-01&windowDays=30&accountId=${subAcc.id}`)
      ).json();
      assert.strictEqual(febWindow.payments.length, 0);
      assert.strictEqual(febWindow.summary.atRiskCount, 0);

      // On Mar 10 (30-day window includes Mar 31), resumed payment appears BEFORE due date with shortfall projection
      const marWindow: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-03-10&windowDays=30&accountId=${subAcc.id}`)
      ).json();
      assert.strictEqual(marWindow.payments.length, 1);
      assert.strictEqual(marWindow.payments[0].dueDate, '2026-03-31');
      assert.strictEqual(marWindow.payments[0].balanceBeforePaise, 20000);
      assert.strictEqual(marWindow.payments[0].balanceAfterPaise, -44900);
      assert.strictEqual(marWindow.payments[0].shortfallPaise, 44900);
      assert.strictEqual(marWindow.payments[0].coverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(marWindow.payments[0].isUrgent, false); // 21 days away

      // On Mar 29 (2 days before Mar 31), urgent flag fires before due date
      const marUrgent: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-03-29&windowDays=30&accountId=${subAcc.id}`)
      ).json();
      assert.strictEqual(marUrgent.payments.length, 1);
      assert.strictEqual(marUrgent.payments[0].isUrgent, true);
      assert.strictEqual(marUrgent.summary.urgentAtRiskCount, 1);

      // Pause with resumeDate behaves the same way inside 30d window; Pause with resumeDate=null hides indefinitely
      const pauseWithResume: any = await (
        await fetch(`${baseUrl}/api/subscriptions/${created.id}?asOfDate=2026-03-10`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED', resumeDate: '2026-03-01' })
        })
      ).json();
      assert.strictEqual(pauseWithResume.status, 'PAUSED');
      assert.strictEqual(pauseWithResume.nextPaymentDate, '2026-03-31');
      assert.strictEqual(pauseWithResume.nextPaymentCoverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(pauseWithResume.nextPaymentShortfallPaise, 44900);

      const pauseIndefinite: any = await (
        await fetch(`${baseUrl}/api/subscriptions/${created.id}?asOfDate=2026-03-10`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED', resumeDate: null })
        })
      ).json();
      assert.strictEqual(pauseIndefinite.nextPaymentDate, null);
      assert.strictEqual(pauseIndefinite.nextPaymentCoverageStatus, null);

      // Strict financial invariance: balance and transactions untouched
      const accAfter: any = await (await fetch(`${baseUrl}/api/accounts/${subAcc.id}`)).json();
      assert.strictEqual(accAfter.balancePaise, 20000);
      const txsAfter: any = await (await fetch(`${baseUrl}/api/transactions`)).json();
      assert.strictEqual(txsAfter.length, 0);
    });

    it('never triggers cash shortfall warnings for CREDIT_CARD accounts with negative balances while still flagging insufficient bank accounts', async () => {
      const ccAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Axis Magnus Credit Card',
            type: 'CREDIT_CARD',
            initialBalancePaise: 0
          })
        })
      ).json();

      // Record a ₹57,279 card expense so the credit card carries a negative balance (card dues owed)
      const ccExpenseRes = await fetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: ccAcc.id,
          type: 'EXPENSE',
          amountPaise: 5727900,
          date: '2026-10-01',
          description: 'Flight Booking on Magnus Card'
        })
      });
      assert.strictEqual(ccExpenseRes.status, 201);

      const lowBankAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Low Cash Savings',
            type: 'SAVINGS',
            initialBalancePaise: 20000
          })
        })
      ).json();

      const ccSub1: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Netflix Premium 4K',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-03',
            accountId: ccAcc.id
          })
        })
      ).json();

      const ccSub2: any = await (
        await fetch(`${baseUrl}/api/subscriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Apple iCloud+ 2TB Storage',
            amountPaise: 74900,
            frequency: 'MONTHLY',
            startDate: '2026-10-05',
            accountId: ccAcc.id
          })
        })
      ).json();

      await fetch(`${baseUrl}/api/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Airtel Xstream Fiber',
          amountPaise: 117900,
          frequency: 'MONTHLY',
          startDate: '2026-10-03',
          accountId: lowBankAcc.id
        })
      });

      const body: any = await (
        await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-10-01&windowDays=30`)
      ).json();

      // Credit card charges must NEVER report INSUFFICIENT_BALANCE or shortfallPaise > 0
      const ccPayments = body.payments.filter((p: any) => p.accountId === ccAcc.id);
      assert.strictEqual(ccPayments.length, 2);
      for (const p of ccPayments) {
        assert.strictEqual(p.coverageStatus, 'COVERED');
        assert.strictEqual(p.shortfallPaise, 0);
        assert.strictEqual(p.isUrgent, false);
      }

      // Bank account with ₹200 balance vs ₹1,179 bill MUST still trigger a genuine shortfall
      const bankPay = body.payments.find((p: any) => p.accountId === lowBankAcc.id);
      assert.ok(bankPay);
      assert.strictEqual(bankPay.coverageStatus, 'INSUFFICIENT_BALANCE');
      assert.strictEqual(bankPay.shortfallPaise, 97900);
      assert.strictEqual(bankPay.isUrgent, true);

      // Summary counts and accountShortfalls must contain ONLY the low-cash bank account
      assert.strictEqual(body.summary.atRiskCount, 1);
      assert.strictEqual(body.summary.urgentAtRiskCount, 1);
      assert.strictEqual(body.summary.accountShortfalls.length, 1);
      assert.strictEqual(body.summary.accountShortfalls[0].accountId, lowBankAcc.id);
      assert.strictEqual(body.summary.accountShortfalls[0].shortfallPaise, 97900);

      // Read models for credit-card subscriptions also show COVERED with 0 shortfall
      const ccSubsList: any[] = await (
        await fetch(`${baseUrl}/api/subscriptions?asOfDate=2026-10-01&accountId=${ccAcc.id}`)
      ).json();
      assert.strictEqual(ccSubsList.length, 2);
      for (const sub of ccSubsList) {
        assert.ok(sub.id === ccSub1.id || sub.id === ccSub2.id);
        assert.strictEqual(sub.nextPaymentCoverageStatus, 'COVERED');
        assert.strictEqual(sub.nextPaymentShortfallPaise, 0);
      }
    });
  });
});
