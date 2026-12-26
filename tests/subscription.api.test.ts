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
    const upcoming: any[] = await upRes.json();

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
    const hdfcOnly: any[] = await (
      await fetch(`${baseUrl}/api/upcoming-payments?asOfDate=2026-02-25&windowDays=10&accountId=${hdfcAccountId}`)
    ).json();
    assert.strictEqual(hdfcOnly.length, 1);
    assert.strictEqual(hdfcOnly[0].name, 'Gym Membership');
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
});
