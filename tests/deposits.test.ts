import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { Server } from 'http';
import { createApp } from '../src/app';
import {
  computeEffectiveAnnualYieldBps,
  computeElapsedRdInstallments,
  computeFdAmountPaise,
  computeRdMaturityPaise,
  getIndianFinancialYearBounds
} from '../src/services/deposit-calculator';

describe('Bank Deposits — FD & RD (Milestone 5)', () => {
  describe('Deterministic Compounding Calculator', () => {
    it('computes quarterly-compounded FD maturity in integer paise matching Indian bank formula', () => {
      // ₹1,00,000.00 @ 7.10% p.a. quarterly compounded for 365 days (1 year)
      // A = 10000000 * (1 + 0.071/4)^4 = 10729128.17... -> 10729128 paise
      const res = computeFdAmountPaise(10_000_000, 710, 365, 'QUARTERLY', 'CUMULATIVE');
      assert.strictEqual(Number.isInteger(res.totalValuePaise), true);
      assert.strictEqual(Number.isInteger(res.interestPaise), true);
      assert.strictEqual(res.totalValuePaise, 10_729_128);
      assert.strictEqual(res.interestPaise, 729_128);

      // Effective annual yield: (1 + 0.071/4)^4 - 1 = 7.2912% -> 729 bps
      assert.strictEqual(computeEffectiveAnnualYieldBps(710, 'QUARTERLY', 'CUMULATIVE'), 729);
    });

    it('handles non-cumulative payouts, simple interest, and zero-rate edge cases cleanly', () => {
      const nonCum = computeFdAmountPaise(10_000_000, 700, 365, 'QUARTERLY', 'QUARTERLY_PAYOUT');
      assert.strictEqual(nonCum.interestPaise, 700_000);
      assert.strictEqual(nonCum.totalValuePaise, 10_700_000);
      assert.strictEqual(computeEffectiveAnnualYieldBps(700, 'QUARTERLY', 'QUARTERLY_PAYOUT'), 700);

      const zeroRate = computeFdAmountPaise(5_000_000, 0, 365, 'QUARTERLY', 'CUMULATIVE');
      assert.strictEqual(zeroRate.interestPaise, 0);
      assert.strictEqual(zeroRate.totalValuePaise, 5_000_000);

      const zeroDays = computeFdAmountPaise(5_000_000, 750, 0, 'QUARTERLY', 'CUMULATIVE');
      assert.strictEqual(zeroDays.interestPaise, 0);
      assert.strictEqual(zeroDays.totalValuePaise, 5_000_000);
    });

    it('computes quarterly-compounded RD maturity matching closed-form Indian RD formula', () => {
      // ₹5,000/month @ 6.80% p.a. for 12 months (4 quarters)
      const P = 500_000; // paise
      const r = 680 / 10000;
      const nQuarters = 12 / 3;
      const closedForm = Math.round(
        P * ((Math.pow(1 + r / 4, nQuarters) - 1) / (1 - Math.pow(1 + r / 4, -1 / 3)))
      );

      const res = computeRdMaturityPaise(P, 680, 12, 'QUARTERLY');
      assert.strictEqual(res.totalInvestedPaise, 6_000_000);
      assert.ok(
        Math.abs(res.maturityAmountPaise - closedForm) <= 1,
        `Expected ${res.maturityAmountPaise} to match closed-form ${closedForm}`
      );
      assert.ok(res.interestPaise > 200_000 && res.interestPaise < 250_000);

      // Zero-rate RD never divides by zero
      const zeroRd = computeRdMaturityPaise(500_000, 0, 12, 'QUARTERLY');
      assert.strictEqual(zeroRd.maturityAmountPaise, 6_000_000);
      assert.strictEqual(zeroRd.interestPaise, 0);
    });

    it('computes elapsed RD installments and Indian Financial Year bounds accurately', () => {
      assert.strictEqual(computeElapsedRdInstallments('2026-01-31', 12, '2026-01-30'), 0);
      assert.strictEqual(computeElapsedRdInstallments('2026-01-31', 12, '2026-01-31'), 1);
      assert.strictEqual(computeElapsedRdInstallments('2026-01-31', 12, '2026-02-28'), 2);
      assert.strictEqual(computeElapsedRdInstallments('2026-01-31', 12, '2026-03-30'), 2);
      assert.strictEqual(computeElapsedRdInstallments('2026-01-31', 12, '2026-03-31'), 3);

      assert.deepStrictEqual(getIndianFinancialYearBounds('2026-12-26'), {
        financialYear: 'FY 2026-27',
        fyStartDate: '2026-04-01',
        fyEndDate: '2027-03-31'
      });
      assert.deepStrictEqual(getIndianFinancialYearBounds('2027-02-15'), {
        financialYear: 'FY 2026-27',
        fyStartDate: '2026-04-01',
        fyEndDate: '2027-03-31'
      });
    });
  });

  describe('Deposits REST API, Net Worth, Tax Telemetry & Deletion Guards', () => {
    let server: Server;
    let baseUrl: string;
    let hdfcAccountId: string;

    beforeEach(async () => {
      const created = createApp();
      const accounts = created.ledgerService.getAccounts();
      hdfcAccountId = accounts.find(a => a.name === 'HDFC Savings')!.id;

      await new Promise<void>(resolve => {
        server = created.app.listen(0, () => {
          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('supports full FD & RD CRUD lifecycle with bank auto-linking, maturity alerts, and RD tenure derivation', async () => {
      // 1. Create FD maturing in 15 days (triggers isMaturingSoon)
      const fdRes = await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'HDFC 1Y Tax Saver FD',
          institutionName: 'HDFC Bank',
          linkedAccountId: hdfcAccountId,
          principalPaise: 10_000_000, // ₹1,00,000
          interestRateBps: 710,       // 7.10%
          startDate: '2026-01-10',
          maturityDate: '2027-01-10', // 15 days from 2026-12-26
          compoundingFrequency: 'QUARTERLY',
          payoutType: 'CUMULATIVE',
          tdsDeductedPaise: 50_000,   // ₹500
          autoRenewal: true
        })
      });
      assert.strictEqual(fdRes.status, 201);
      const fd: any = await fdRes.json();

      assert.strictEqual(fd.id, 'dep_1');
      assert.strictEqual(fd.type, 'FD');
      assert.strictEqual(fd.bankName, 'HDFC Bank');
      assert.ok(fd.bankId, 'Expected HDFC Bank auto-linked');
      assert.ok(fd.bankLogoUrl, 'Expected resolved bank logo URL');
      assert.strictEqual(fd.linkedAccountName, 'HDFC Savings');
      assert.strictEqual(fd.daysRemaining, 15);
      assert.strictEqual(fd.isMaturingSoon, true);
      assert.strictEqual(fd.totalInvestedPaise, 10_000_000);
      assert.ok(fd.accruedInterestPaise > 690_000 && fd.accruedInterestPaise < 730_000);
      assert.strictEqual(fd.currentValuePaise, fd.totalInvestedPaise + fd.accruedInterestPaise);
      assert.strictEqual(fd.projectedMaturityAmountPaise, 10_729_128);

      // 2. Create RD with tenureMonths (maturityDate auto-derived)
      const rdRes = await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'RD',
          name: 'SBI Monthly Goal RD',
          institutionName: 'State Bank of India',
          principalPaise: 500_000, // ₹5,000 / mo
          interestRateBps: 680,    // 6.80%
          startDate: '2026-07-01',
          tenureMonths: 12
        })
      });
      assert.strictEqual(rdRes.status, 201);
      const rd: any = await rdRes.json();

      assert.strictEqual(rd.type, 'RD');
      assert.strictEqual(rd.maturityDate, '2027-07-01');
      assert.strictEqual(rd.bankName, 'State Bank of India');
      assert.strictEqual(rd.effectiveInstallmentsPaid, 6); // Jul..Dec
      assert.strictEqual(rd.installmentsRemaining, 6);
      assert.strictEqual(rd.totalInvestedPaise, 3_000_000);
      assert.strictEqual(rd.isMaturingSoon, false);
      assert.ok(rd.accruedInterestPaise > 0);
      assert.ok(rd.projectedMaturityAmountPaise > 6_200_000);

      // 3. List overview summary
      const listRes = await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`);
      assert.strictEqual(listRes.status, 200);
      const overview: any = await listRes.json();

      assert.strictEqual(overview.deposits.length, 2);
      assert.strictEqual(overview.summary.activeCount, 2);
      assert.strictEqual(overview.summary.fdCount, 1);
      assert.strictEqual(overview.summary.rdCount, 1);
      assert.strictEqual(overview.summary.maturingSoonCount, 1);
      assert.strictEqual(overview.summary.totalInvestedPaise, 13_000_000);
      assert.strictEqual(
        overview.summary.totalCurrentValuePaise,
        fd.currentValuePaise + rd.currentValuePaise
      );
      assert.strictEqual(overview.summary.totalTdsDeductedPaise, 50_000);

      // 4. Mark FD MATURED via PATCH -> drops from active summary
      const matureRes = await fetch(`${baseUrl}/api/deposits/${fd.id}?asOfDate=2026-12-26`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'MATURED' })
      });
      assert.strictEqual(matureRes.status, 200);
      const matured: any = await matureRes.json();
      assert.strictEqual(matured.status, 'MATURED');
      assert.strictEqual(matured.isMaturingSoon, false);
      assert.strictEqual(matured.daysRemaining, 0);

      // 5. Delete RD
      const delRes = await fetch(`${baseUrl}/api/deposits/${rd.id}`, { method: 'DELETE' });
      assert.strictEqual(delRes.status, 200);

      const notFoundRes = await fetch(`${baseUrl}/api/deposits/${rd.id}`);
      assert.strictEqual(notFoundRes.status, 404);
    });

    it('rejects invalid payloads, floats, bad rate bps, and maturityDate <= startDate with 400/404', async () => {
      const badDate = await fetch(`${baseUrl}/api/deposits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'Bad Dates FD',
          institutionName: 'HDFC Bank',
          principalPaise: 100_000,
          interestRateBps: 700,
          startDate: '2026-12-26',
          maturityDate: '2026-12-26'
        })
      });
      assert.strictEqual(badDate.status, 400);

      const floatMoney = await fetch(`${baseUrl}/api/deposits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'Float FD',
          institutionName: 'HDFC Bank',
          principalPaise: 1000.5,
          interestRateBps: 700,
          startDate: '2026-01-01',
          maturityDate: '2027-01-01'
        })
      });
      assert.strictEqual(floatMoney.status, 400);

      const missingRdTenure = await fetch(`${baseUrl}/api/deposits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'RD',
          name: 'No Tenure RD',
          institutionName: 'SBI',
          principalPaise: 500_000,
          interestRateBps: 650,
          startDate: '2026-01-01',
          maturityDate: '2027-01-01'
        })
      });
      assert.strictEqual(missingRdTenure.status, 400);

      const unknownAcc = await fetch(`${baseUrl}/api/deposits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'Unknown Account FD',
          institutionName: 'HDFC Bank',
          linkedAccountId: 'acc_999',
          principalPaise: 100_000,
          interestRateBps: 700,
          startDate: '2026-01-01',
          maturityDate: '2027-01-01'
        })
      });
      assert.strictEqual(unknownAcc.status, 404);
    });

    it('exposes Nidhish tax telemetry contract, Net Worth integration, deletion guards, and strict financial invariance', async () => {
      // Create a custom savings account with ₹50,000 balance
      const savAcc: any = await (
        await fetch(`${baseUrl}/api/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Canara Savings',
            type: 'SAVINGS',
            initialBalancePaise: 5_000_000
          })
        })
      ).json();

      // Create FD spanning FY boundary (started Jan 1, 2026 -> evaluated Dec 26, 2026 in FY 2026-27)
      const fd: any = await (
        await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'FD',
            name: 'Canara FD',
            institutionName: 'Canara Bank',
            linkedAccountId: savAcc.id,
            principalPaise: 10_000_000,
            interestRateBps: 720,
            startDate: '2026-01-01',
            maturityDate: '2027-01-01',
            tdsDeductedPaise: 25_000
          })
        })
      ).json();

      // 1. Financial invariance: savings balance and transactions untouched
      const accAfter: any = await (await fetch(`${baseUrl}/api/accounts/${savAcc.id}`)).json();
      assert.strictEqual(accAfter.balancePaise, 5_000_000);
      const txs: any = await (await fetch(`${baseUrl}/api/transactions`)).json();
      assert.strictEqual(txs.length, 0);

      // 2. Deletion guard: cannot delete linked account while deposit references it
      const blockedDel = await fetch(`${baseUrl}/api/accounts/${savAcc.id}`, { method: 'DELETE' });
      assert.strictEqual(blockedDel.status, 400);
      const blockedErr: any = await blockedDel.json();
      assert.match(blockedErr.error, /deposit/i);

      // 3. Tax Telemetry Contract (GET /api/v1/internal/cfo/deposits-interest)
      const telRes = await fetch(`${baseUrl}/api/v1/internal/cfo/deposits-interest?asOfDate=2026-12-26`);
      assert.strictEqual(telRes.status, 200);
      const tel: any = await telRes.json();
      assert.strictEqual(tel.financialYear, 'FY 2026-27');
      assert.strictEqual(tel.fyStartDate, '2026-04-01');
      assert.strictEqual(tel.fyEndDate, '2027-03-31');
      assert.strictEqual(tel.deposits.length, 1);
      assert.strictEqual(tel.totalTdsDeductedPaise, 25_000);
      assert.strictEqual(tel.deposits[0].accruedInterestPaise, fd.accruedInterestPaise);
      // FY accrued (Apr 1 -> Dec 26) must be strictly less than total accrued (Jan 1 -> Dec 26)
      assert.ok(tel.deposits[0].fyAccruedInterestPaise > 0);
      assert.ok(tel.deposits[0].fyAccruedInterestPaise < tel.deposits[0].accruedInterestPaise);

      // 4. Net Worth Summary (GET /api/net-worth)
      const nwRes = await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`);
      assert.strictEqual(nwRes.status, 200);
      const nw: any = await nwRes.json();
      assert.strictEqual(nw.liquidBalancePaise, 5_000_000);
      assert.strictEqual(nw.depositsInvestedPaise, 10_000_000);
      assert.strictEqual(nw.depositsAccruedInterestPaise, fd.accruedInterestPaise);
      assert.strictEqual(nw.depositsCurrentValuePaise, fd.currentValuePaise);
      assert.strictEqual(nw.netWorthPaise, 5_000_000 + fd.currentValuePaise);

      // 5. After unlinking account, deletion succeeds cleanly
      await fetch(`${baseUrl}/api/deposits/${fd.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ linkedAccountId: null })
      });
      const okDel = await fetch(`${baseUrl}/api/accounts/${savAcc.id}`, { method: 'DELETE' });
      assert.strictEqual(okDel.status, 200);
    });

    it('keeps non-cumulative payout FD currentValuePaise at principal only in Net Worth while preserving accrued interest in tax telemetry', async () => {
      // Create MONTHLY_PAYOUT and QUARTERLY_PAYOUT FDs
      const monthlyRes = await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'Monthly Payout FD',
          institutionName: 'HDFC Bank',
          principalPaise: 10_000_000, // ₹1,00,000
          interestRateBps: 700,       // 7.00%
          startDate: '2026-04-01',
          maturityDate: '2027-04-01',
          compoundingFrequency: 'QUARTERLY',
          payoutType: 'MONTHLY_PAYOUT'
        })
      });
      assert.strictEqual(monthlyRes.status, 201);
      const monthlyFd: any = await monthlyRes.json();

      const quarterlyRes = await fetch(`${baseUrl}/api/deposits?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'FD',
          name: 'Quarterly Payout FD',
          institutionName: 'State Bank of India',
          principalPaise: 5_000_000, // ₹50,000
          interestRateBps: 680,      // 6.80%
          startDate: '2026-04-01',
          maturityDate: '2027-04-01',
          compoundingFrequency: 'QUARTERLY',
          payoutType: 'QUARTERLY_PAYOUT'
        })
      });
      assert.strictEqual(quarterlyRes.status, 201);
      const quarterlyFd: any = await quarterlyRes.json();

      // Both payout FDs hold principal only as FD asset value (avoiding Net Worth double-counting)
      assert.strictEqual(monthlyFd.currentValuePaise, 10_000_000);
      assert.strictEqual(monthlyFd.projectedMaturityAmountPaise, 10_000_000);
      assert.ok(monthlyFd.accruedInterestPaise > 500_000);
      assert.strictEqual(monthlyFd.projectedMaturityInterestPaise, 700_000);

      assert.strictEqual(quarterlyFd.currentValuePaise, 5_000_000);
      assert.strictEqual(quarterlyFd.projectedMaturityAmountPaise, 5_000_000);
      assert.ok(quarterlyFd.accruedInterestPaise > 240_000);

      // Net Worth reflects principal only (₹1,50,000), NOT principal + paid-out interest
      const nw: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      assert.strictEqual(nw.depositsInvestedPaise, 15_000_000);
      assert.strictEqual(nw.depositsCurrentValuePaise, 15_000_000);
      assert.strictEqual(nw.netWorthPaise, 15_000_000);

      // Tax telemetry STILL reports full accrued & FY taxable interest
      const tel: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/deposits-interest?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(tel.deposits.length, 2);
      assert.strictEqual(
        tel.totalAccruedInterestPaise,
        monthlyFd.accruedInterestPaise + quarterlyFd.accruedInterestPaise
      );
      assert.strictEqual(
        tel.totalFyAccruedInterestPaise,
        monthlyFd.accruedInterestPaise + quarterlyFd.accruedInterestPaise
      );
    });
  });
});
