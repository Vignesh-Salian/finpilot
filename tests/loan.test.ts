import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';
import {
  computeMonthlyInterestPaise,
  computeReducingBalanceEmiPaise,
  generateAmortizationSchedule,
  simulateLoanPrepayment
} from '../src/services/loan-calculator';
import { Loan } from '../src/domain/types';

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

describe('Loans & Debt Amortization Engine (Milestone 8 / Step 9)', () => {
  describe('Deterministic Reducing-Balance Calculator & Prepayment Simulator', () => {
    it('computes exact reducing-balance EMI and closes amortization schedule cleanly at 0 paise', () => {
      // ₹50,00,000 Home Loan at 8.50% p.a. for 20 years (240 months)
      const principal = 500_000_000; // ₹50,00,000 in paise
      const rateBps = 850;
      const tenure = 240;

      const emi = computeReducingBalanceEmiPaise(principal, rateBps, tenure);
      // Standard EMI = 43,391.16 -> 4,339,116 paise (±2 paise rounding)
      assert.ok(Math.abs(emi - 4_339_116) <= 2, `Expected ~4339116 paise, got ${emi}`);

      const sched = generateAmortizationSchedule(principal, rateBps, emi, '2026-12-01');
      assert.equal(sched.isNegativeAmortization, false);
      assert.equal(sched.totalMonths, 240);
      assert.equal(sched.totalPrincipalPaise, principal);
      assert.equal(sched.entries[sched.entries.length - 1].closingPrincipalPaise, 0);

      // Debt asymmetry: on a 20-year 8.50% loan, total interest exceeds original principal!
      assert.ok(
        sched.totalInterestPaise > principal,
        `Expected total interest (${sched.totalInterestPaise}) > principal (${principal})`
      );

      // 0% interest loan uses exact ceiling division
      assert.equal(computeReducingBalanceEmiPaise(120_000, 0, 12), 10_000);
    });

    it('guards safely against negative amortization when EMI does not cover monthly interest', () => {
      const principal = 100_000_000; // ₹10,00,000
      const rateBps = 1200; // 12% p.a. -> ₹10,000/mo interest (1,000,000 paise)
      const monthlyInt = computeMonthlyInterestPaise(principal, rateBps);
      assert.equal(monthlyInt, 1_000_000);

      const sched = generateAmortizationSchedule(principal, rateBps, 900_000, '2026-12-01');
      assert.equal(sched.isNegativeAmortization, true);
      assert.equal(sched.entries.length, 0);
    });

    it('simulates 3-way "What If I Prepay?" (Status Quo vs Prepayment vs Index SIP) accurately', () => {
      const principal = 400_000_000; // ₹40,00,000
      const rateBps = 850;
      const emi = computeReducingBalanceEmiPaise(principal, rateBps, 180);
      const loan: Loan = {
        id: 'loan_sim',
        name: 'HDFC Home Loan',
        institutionName: 'HDFC Bank',
        bankId: 'bank_hdfc',
        loanType: 'HOME_LOAN',
        originalPrincipalPaise: 500_000_000,
        currentOutstandingPrincipalPaise: principal,
        interestRateBps: rateBps,
        interestType: 'FLOATING_REPO_LINKED',
        monthlyEmiPaise: emi,
        startDate: '2023-01-01',
        originalTenureMonths: 240,
        remainingTenureMonths: 180,
        totalPrincipalPaidPaise: 100_000_000,
        totalInterestPaidPaise: 120_000_000,
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      };

      const sim = simulateLoanPrepayment(
        loan,
        {
          lumpSumPaise: 50_000_000, // ₹5,00,000 lump sum
          extraMonthlyPaise: 500_000, // ₹5,000/mo extra
          expectedIndexReturnBps: 1200 // 12% Nifty 50 benchmark
        },
        '2026-12-01'
      );

      assert.equal(sim.statusQuo.remainingMonths, 180);
      assert.ok(sim.prepayment.newRemainingMonths < 180);
      assert.ok(sim.prepayment.monthsSaved >= 40, `Expected >=40 months saved, got ${sim.prepayment.monthsSaved}`);
      assert.ok(sim.prepayment.interestSavedPaise > 100_000_000, 'Expected >₹10L interest saved');
      assert.equal(sim.prepayment.guaranteedReturnBps, 850);
      assert.equal(sim.prepayment.effectiveLumpSumPaise, 50_000_000);

      // Option C invests identical surplus over status-quo horizon
      assert.equal(
        sim.indexInvesting.totalContributedPaise,
        50_000_000 + 500_000 * sim.prepayment.newRemainingMonths
      );
      assert.ok(sim.indexInvesting.projectedCorpusPaise > sim.indexInvesting.totalContributedPaise);
      assert.equal(
        sim.indexInvesting.projectedGainPaise,
        sim.indexInvesting.projectedCorpusPaise - sim.indexInvesting.totalContributedPaise
      );

      // Full lump-sum payoff clears loan immediately
      const fullPayoff = simulateLoanPrepayment(
        loan,
        { lumpSumPaise: 500_000_000, extraMonthlyPaise: 0 },
        '2026-12-01'
      );
      assert.equal(fullPayoff.prepayment.effectiveLumpSumPaise, principal);
      assert.equal(fullPayoff.prepayment.newRemainingMonths, 0);
      assert.equal(fullPayoff.prepayment.totalInterestPaise, 0);
      assert.equal(fullPayoff.prepayment.interestSavedPaise, fullPayoff.statusQuo.totalInterestPaise);
      assert.equal(fullPayoff.prepayment.payoffDate, '2026-12-01');
    });
  });

  describe('Loans REST API, Payments, Net Worth Liabilities & Tax Telemetry', () => {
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

    it('supports full loan CRUD, bank & property auto-linking, Avalanche/Snowball strategy, and schedule endpoint', async () => {
      // Create a property to link Home Loan
      const propRes = await request(baseUrl, 'POST', '/api/properties', {
        name: 'Whitefield 3BHK',
        type: 'RESIDENTIAL_APARTMENT',
        location: { city: 'Bengaluru', state: 'Karnataka' },
        purchaseDate: '2024-04-01',
        basePurchasePricePaise: 1_200_000_000,
        stampDutyAndRegistrationPaise: 70_000_000,
        currentEstimatedValuePaise: 1_400_000_000
      });
      assert.equal(propRes.status, 201);
      const propId = propRes.data.id;

      // 1. Create Home Loan (auto EMI + HDFC auto-link + property link)
      const homeRes = await request(baseUrl, 'POST', '/api/loans', {
        name: 'HDFC Home Loan',
        institutionName: 'HDFC Bank',
        loanType: 'HOME_LOAN',
        originalPrincipalPaise: 500_000_000,
        currentOutstandingPrincipalPaise: 450_000_000,
        interestRateBps: 850,
        interestType: 'FLOATING_REPO_LINKED',
        startDate: '2024-04-01',
        originalTenureMonths: 240,
        remainingTenureMonths: 210,
        linkedPropertyId: propId
      });
      assert.equal(homeRes.status, 201);
      assert.ok(homeRes.data.bankId);
      assert.equal(homeRes.data.bankName, 'HDFC Bank');
      assert.equal(homeRes.data.linkedPropertyName, 'Whitefield 3BHK');
      assert.ok(homeRes.data.monthlyEmiPaise > 4_000_000);
      assert.equal(homeRes.data.isHighAprAlert, false);

      // 2. Create High-APR Personal Loan (smaller balance, higher APR -> both Avalanche & Snowball #1)
      const plRes = await request(baseUrl, 'POST', '/api/loans', {
        name: 'Axis Personal Loan',
        institutionName: 'Axis Bank',
        loanType: 'PERSONAL_LOAN',
        originalPrincipalPaise: 40_000_000,
        interestRateBps: 1450,
        interestType: 'FIXED',
        startDate: '2026-01-01',
        originalTenureMonths: 36
      });
      assert.equal(plRes.status, 201);
      assert.ok(plRes.data.bankId);
      assert.equal(plRes.data.bankName, 'Axis Bank');
      assert.equal(plRes.data.isHighAprAlert, true);

      // 3. Overview lists active loans sorted by highest APR and identifies Avalanche/Snowball
      const listRes = await request(baseUrl, 'GET', '/api/loans?asOfDate=2026-12-01');
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.loans.length, 2);
      assert.equal(listRes.data.loans[0].id, plRes.data.id);
      assert.equal(listRes.data.summary.activeCount, 2);
      assert.equal(listRes.data.summary.highAprDebtCount, 1);
      assert.equal(listRes.data.summary.avalanchePriorityLoanId, plRes.data.id);
      assert.equal(listRes.data.summary.snowballPriorityLoanId, plRes.data.id);
      assert.equal(listRes.data.summary.totalOutstandingPrincipalPaise, 490_000_000);

      // 4. Amortization Schedule endpoint
      const schedRes = await request(
        baseUrl,
        'GET',
        `/api/loans/${plRes.data.id}/schedule?asOfDate=2026-12-01`
      );
      assert.equal(schedRes.status, 200);
      assert.equal(schedRes.data.totalMonths, 36);
      assert.equal(schedRes.data.entries.length, 36);
      assert.equal(schedRes.data.entries[35].closingPrincipalPaise, 0);

      // 5. Simulate Prepayment HTTP endpoint
      const simRes = await request(
        baseUrl,
        'POST',
        `/api/loans/${homeRes.data.id}/simulate-prepayment?asOfDate=2026-12-01`,
        { lumpSumPaise: 50_000_000, extraMonthlyPaise: 500_000, expectedIndexReturnBps: 1200 }
      );
      assert.equal(simRes.status, 200);
      assert.ok(simRes.data.prepayment.interestSavedPaise > 0);
      assert.ok(simRes.data.prepayment.monthsSaved > 0);

      // 6. PATCH rate update & DELETE
      const patchRes = await request(baseUrl, 'PATCH', `/api/loans/${homeRes.data.id}`, {
        interestRateBps: 825,
        notes: 'RBI repo cut 25 bps'
      });
      assert.equal(patchRes.status, 200);
      assert.equal(patchRes.data.interestRateBps, 825);
      assert.equal(patchRes.data.notes, 'RBI repo cut 25 bps');

      const delRes = await request(baseUrl, 'DELETE', `/api/loans/${plRes.data.id}`);
      assert.equal(delRes.status, 200);
      const afterDel = await request(baseUrl, 'GET', '/api/loans');
      assert.equal(afterDel.data.loans.length, 1);
    });

    it('records EMI & Prepayment payments, transitions to PAID_OFF, reverses cleanly, and preserves strict financial invariance', async () => {
      const beforeAccounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
      const beforeTxs = (await request(baseUrl, 'GET', '/api/transactions')).data;

      const loanRes = await request(baseUrl, 'POST', '/api/loans', {
        name: 'SBI Education Loan',
        institutionName: 'State Bank of India',
        loanType: 'EDUCATION_LOAN',
        originalPrincipalPaise: 100_000_000, // ₹10,00,000
        interestRateBps: 900, // 9.00% -> ₹7,500 first month interest (750,000 paise)
        interestType: 'FLOATING_REPO_LINKED',
        monthlyEmiPaise: 2_075_836,
        startDate: '2026-04-01',
        originalTenureMonths: 60
      });
      assert.equal(loanRes.status, 201);
      const loanId = loanRes.data.id;

      // Record an EMI in FY2026-27 (auto reducing-balance split)
      const emiPay = await request(baseUrl, 'POST', `/api/loans/${loanId}/payments`, {
        kind: 'EMI',
        paymentDate: '2026-05-05',
        totalAmountPaise: 2_075_836,
        notes: 'May 2026 EMI'
      });
      assert.equal(emiPay.status, 201);
      assert.equal(emiPay.data.payment.interestComponentPaise, 750_000);
      assert.equal(emiPay.data.payment.principalComponentPaise, 2_075_836 - 750_000);
      assert.equal(
        emiPay.data.loan.currentOutstandingPrincipalPaise,
        100_000_000 - (2_075_836 - 750_000)
      );

      // Record a Lump-Sum Prepayment clearing the entire remaining principal
      const remaining = emiPay.data.loan.currentOutstandingPrincipalPaise;
      const prepayRes = await request(baseUrl, 'POST', `/api/loans/${loanId}/payments`, {
        kind: 'PREPAYMENT',
        paymentDate: '2026-06-15',
        totalAmountPaise: remaining,
        notes: 'Full foreclosure'
      });
      assert.equal(prepayRes.status, 201);
      assert.equal(prepayRes.data.payment.interestComponentPaise, 0);
      assert.equal(prepayRes.data.payment.principalComponentPaise, remaining);
      assert.equal(prepayRes.data.loan.currentOutstandingPrincipalPaise, 0);
      assert.equal(prepayRes.data.loan.status, 'PAID_OFF');
      assert.equal(prepayRes.data.loan.remainingTenureMonths, 0);

      // Recording another payment on a PAID_OFF loan is rejected with 400
      const blockedPay = await request(baseUrl, 'POST', `/api/loans/${loanId}/payments`, {
        kind: 'PREPAYMENT',
        paymentDate: '2026-07-01',
        totalAmountPaise: 100_000
      });
      assert.equal(blockedPay.status, 400);

      // Reversing the foreclosure payment restores ACTIVE status and outstanding principal
      const revRes = await request(
        baseUrl,
        'DELETE',
        `/api/loans/${loanId}/payments/${prepayRes.data.payment.id}`
      );
      assert.equal(revRes.status, 200);
      assert.equal(revRes.data.loan.status, 'ACTIVE');
      assert.equal(revRes.data.loan.currentOutstandingPrincipalPaise, remaining);

      // Strict Financial Invariance: accounts & ledger transactions are completely untouched
      const afterAccounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
      const afterTxs = (await request(baseUrl, 'GET', '/api/transactions')).data;
      assert.deepEqual(afterAccounts, beforeAccounts);
      assert.deepEqual(afterTxs, beforeTxs);
    });

    it('integrates loan liabilities into GET /api/net-worth and exposes FY tax telemetry for Nidhish (Sec 24b, 80C, 80E)', async () => {
      // Seed liquid cash + property + Home Loan + Education Loan
      const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
      const hdfcAcc = accounts.find((a: any) => a.name === 'HDFC Savings');
      const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
      const salaryCat = cats.find((c: any) => c.type === 'INCOME');

      await request(baseUrl, 'POST', '/api/transactions', {
        accountId: hdfcAcc.id,
        categoryId: salaryCat.id,
        type: 'INCOME',
        amountPaise: 200_000_000, // ₹20,00,000 cash
        date: '2026-12-01',
        description: 'Bonus'
      });

      const homeLoan = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'HDFC Home Loan',
          institutionName: 'HDFC Bank',
          loanType: 'HOME_LOAN',
          originalPrincipalPaise: 500_000_000,
          currentOutstandingPrincipalPaise: 100_000_000, // ₹10,00,000 outstanding
          interestRateBps: 850,
          interestType: 'FLOATING_REPO_LINKED',
          monthlyEmiPaise: 4_000_000,
          startDate: '2025-01-01',
          originalTenureMonths: 240,
          remainingTenureMonths: 30
        })
      ).data;

      const eduLoan = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'SBI Scholar Loan',
          institutionName: 'State Bank of India',
          loanType: 'EDUCATION_LOAN',
          originalPrincipalPaise: 50_000_000,
          currentOutstandingPrincipalPaise: 20_000_000, // ₹2,00,000 outstanding
          interestRateBps: 900,
          interestType: 'FIXED',
          monthlyEmiPaise: 1_000_000,
          startDate: '2025-01-01',
          originalTenureMonths: 60,
          remainingTenureMonths: 24
        })
      ).data;

      // Net Worth before payments: Assets = ₹20,00,000, Loan Liabilities = ₹12,00,000 -> Net Worth = ₹8,00,000
      const nwBefore = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-15')).data;
      assert.equal(nwBefore.totalAssetsPaise, 200_000_000);
      assert.equal(nwBefore.creditCardLiabilitiesPaise, 0);
      assert.equal(nwBefore.loanLiabilitiesPaise, 120_000_000);
      assert.equal(nwBefore.liabilitiesPaise, 120_000_000);
      assert.equal(nwBefore.netWorthPaise, 80_000_000);

      // Record prior-FY payment (excluded from FY2026-27) + current-FY payments
      await request(baseUrl, 'POST', `/api/loans/${homeLoan.id}/payments`, {
        kind: 'EMI',
        paymentDate: '2026-03-10', // FY2025-26
        totalAmountPaise: 4_000_000,
        principalComponentPaise: 3_000_000,
        interestComponentPaise: 1_000_000
      });
      await request(baseUrl, 'POST', `/api/loans/${homeLoan.id}/payments`, {
        kind: 'EMI',
        paymentDate: '2026-06-10', // FY2026-27
        totalAmountPaise: 4_000_000,
        principalComponentPaise: 3_200_000,
        interestComponentPaise: 800_000
      });
      await request(baseUrl, 'POST', `/api/loans/${homeLoan.id}/payments`, {
        kind: 'PREPAYMENT',
        paymentDate: '2026-10-05', // FY2026-27
        totalAmountPaise: 10_000_000
      });
      await request(baseUrl, 'POST', `/api/loans/${eduLoan.id}/payments`, {
        kind: 'EMI',
        paymentDate: '2026-08-10', // FY2026-27
        totalAmountPaise: 1_000_000,
        principalComponentPaise: 850_000,
        interestComponentPaise: 150_000
      });

      // Net Worth after principal reductions (30L + 32L + 100L + 8.5L = 17,050,000 paise reduced)
      const nwAfter = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-15')).data;
      assert.equal(nwAfter.loanLiabilitiesPaise, 120_000_000 - 17_050_000);
      assert.equal(nwAfter.netWorthPaise, 80_000_000 + 17_050_000);

      // Nidhish FY2026-27 Loan Tax Telemetry (excludes 2026-03-10 prior-FY payment)
      const taxFy = (
        await request(baseUrl, 'GET', '/api/v1/internal/cfo/loans-tax-data?asOfDate=2026-12-15')
      ).data;
      assert.equal(taxFy.financialYear, 'FY 2026-27');
      assert.equal(taxFy.fyStartDate, '2026-04-01');
      assert.equal(taxFy.fyEndDate, '2027-03-31');
      assert.equal(taxFy.homeLoanInterestPaidFyPaise, 800_000);
      assert.equal(taxFy.homeLoanPrincipalRepaidFyPaise, 13_200_000);
      assert.equal(taxFy.educationLoanInterestPaidFyPaise, 150_000);
      assert.equal(taxFy.totalInterestPaidFyPaise, 950_000);
      assert.equal(taxFy.totalPrincipalRepaidFyPaise, 14_050_000);

      // Scope=all includes prior-FY payment
      const taxAll = (
        await request(
          baseUrl,
          'GET',
          '/api/v1/internal/cfo/loans-tax-data?asOfDate=2026-12-15&scope=all'
        )
      ).data;
      assert.equal(taxAll.homeLoanInterestPaidFyPaise, 1_800_000);
      assert.equal(taxAll.homeLoanPrincipalRepaidFyPaise, 16_200_000);
    });

    it('rejects invalid payloads, floats, overpayments, and unknown linked IDs with 400/404', async () => {
      const badFloat = await request(baseUrl, 'POST', '/api/loans', {
        name: 'Float Loan',
        institutionName: 'HDFC Bank',
        loanType: 'PERSONAL_LOAN',
        originalPrincipalPaise: 1000.5,
        interestRateBps: 1200,
        startDate: '2026-01-01',
        originalTenureMonths: 12
      });
      assert.equal(badFloat.status, 400);

      const badOut = await request(baseUrl, 'POST', '/api/loans', {
        name: 'Over Loan',
        institutionName: 'HDFC Bank',
        loanType: 'PERSONAL_LOAN',
        originalPrincipalPaise: 100_000,
        currentOutstandingPrincipalPaise: 200_000,
        interestRateBps: 1200,
        startDate: '2026-01-01',
        originalTenureMonths: 12
      });
      assert.equal(badOut.status, 400);

      const badProp = await request(baseUrl, 'POST', '/api/loans', {
        name: 'Ghost Home Loan',
        institutionName: 'HDFC Bank',
        loanType: 'HOME_LOAN',
        originalPrincipalPaise: 100_000_000,
        interestRateBps: 850,
        startDate: '2026-01-01',
        originalTenureMonths: 120,
        linkedPropertyId: 'prop_nonexistent'
      });
      assert.equal(badProp.status, 404);

      const validLoan = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'Gold Loan',
          institutionName: 'Muthoot Finance',
          loanType: 'GOLD_LOAN',
          originalPrincipalPaise: 5_000_000,
          interestRateBps: 1100,
          startDate: '2026-06-01',
          originalTenureMonths: 12
        })
      ).data;

      // Prepayment exceeding outstanding principal -> 400
      const overPay = await request(baseUrl, 'POST', `/api/loans/${validLoan.id}/payments`, {
        kind: 'PREPAYMENT',
        paymentDate: '2026-07-01',
        totalAmountPaise: 6_000_000
      });
      assert.equal(overPay.status, 400);

      // Payment before loan startDate -> 400 (and zero state mutation)
      const earlyPay = await request(baseUrl, 'POST', `/api/loans/${validLoan.id}/payments`, {
        kind: 'PREPAYMENT',
        paymentDate: '2026-05-01',
        totalAmountPaise: 1_000_000
      });
      assert.equal(earlyPay.status, 400);

      const afterInvalid = (await request(baseUrl, 'GET', `/api/loans/${validLoan.id}`)).data;
      assert.equal(afterInvalid.currentOutstandingPrincipalPaise, 5_000_000);
      assert.equal(afterInvalid.paymentsCount, 0);
    });

    it('verifies Net Worth coexistence with CREDIT_CARD account + Property + PAID_OFF exclusion + overlap prevention', async () => {
      const accounts = (await request(baseUrl, 'GET', '/api/accounts')).data;
      const hdfcAcc = accounts.find((a: any) => a.name === 'HDFC Savings');
      const cats = (await request(baseUrl, 'GET', '/api/categories')).data;
      const salaryCat = cats.find((c: any) => c.type === 'INCOME');
      const expCat = cats.find((c: any) => c.type === 'EXPENSE');

      // Bank/Cash = ₹2,95,632.00 (29,563,200 paise)
      await request(baseUrl, 'POST', '/api/transactions', {
        accountId: hdfcAcc.id,
        categoryId: salaryCat.id,
        type: 'INCOME',
        amountPaise: 29_563_200,
        date: '2026-12-01',
        description: 'Liquid Cash'
      });

      // CREDIT_CARD account = -₹16,149.00 (-1,614,900 paise)
      const ccAcc = (
        await request(baseUrl, 'POST', '/api/accounts', {
          name: 'ICICI Sapphiro Card',
          type: 'CREDIT_CARD',
          initialBalancePaise: 0,
          currency: 'INR'
        })
      ).data;
      await request(baseUrl, 'POST', '/api/transactions', {
        accountId: ccAcc.id,
        categoryId: expCat.id,
        type: 'EXPENSE',
        amountPaise: 1_614_900,
        date: '2026-12-05',
        description: 'Card spend'
      });

      // Gross Property = ₹1,12,00,000.00 (1,120,000,000 paise)
      const prop = (
        await request(baseUrl, 'POST', '/api/properties', {
          name: 'Prestige Lakeside 2BHK',
          type: 'RESIDENTIAL_APARTMENT',
          location: { city: 'Bengaluru', state: 'Karnataka' },
          purchaseDate: '2023-06-01',
          basePurchasePricePaise: 900_000_000,
          currentEstimatedValuePaise: 1_120_000_000
        })
      ).data;

      // Active Home Loan = ₹50,00,000.00 (500,000,000 paise) + PAID_OFF loan (must contribute 0)
      const activeLoan = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'HDFC Home Loan',
          institutionName: 'HDFC Bank',
          loanType: 'HOME_LOAN',
          originalPrincipalPaise: 500_000_000,
          currentOutstandingPrincipalPaise: 500_000_000,
          interestRateBps: 850,
          startDate: '2023-06-01',
          originalTenureMonths: 198,
          remainingTenureMonths: 198,
          linkedPropertyId: prop.id
        })
      ).data;

      await request(baseUrl, 'POST', '/api/loans', {
        name: 'Old Auto Loan',
        institutionName: 'SBI',
        loanType: 'VEHICLE_LOAN',
        originalPrincipalPaise: 80_000_000,
        currentOutstandingPrincipalPaise: 0,
        interestRateBps: 900,
        monthlyEmiPaise: 2_000_000,
        startDate: '2020-01-01',
        originalTenureMonths: 60,
        remainingTenureMonths: 0,
        status: 'PAID_OFF'
      });

      // Exact Net Worth check: ₹16,149 subtracted ONCE, PAID_OFF contributes 0
      const nw = (await request(baseUrl, 'GET', '/api/net-worth?asOfDate=2026-12-15')).data;
      assert.equal(nw.liquidBalancePaise, 29_563_200);
      assert.equal(nw.propertyCurrentValuePaise, 1_120_000_000);
      assert.equal(nw.totalAssetsPaise, 1_149_563_200);
      assert.equal(nw.creditCardLiabilitiesPaise, 1_614_900);
      assert.equal(nw.loanLiabilitiesPaise, 500_000_000);
      assert.equal(nw.liabilitiesPaise, 501_614_900);
      assert.equal(nw.netWorthPaise, 647_948_300);

      const overview = (await request(baseUrl, 'GET', '/api/loans?asOfDate=2026-12-15')).data;
      assert.equal(overview.summary.activeCount, 1);
      assert.equal(overview.summary.paidOffCount, 1);
      assert.equal(overview.summary.totalMonthlyEmiPaise, activeLoan.monthlyEmiPaise);

      // Full 198-month schedule reconciles cleanly to exact 0 paise without truncation
      const fullSched = (
        await request(baseUrl, 'GET', `/api/loans/${activeLoan.id}/schedule?asOfDate=2026-12-15`)
      ).data;
      assert.equal(fullSched.entries.length, 198);
      assert.equal(fullSched.entries[fullSched.entries.length - 1].closingPrincipalPaise, 0);

      // Prevent Credit Card Account/Loan double-counting (both by linkedAccountId and by matching name)
      const dupByLink = await request(baseUrl, 'POST', '/api/loans', {
        name: 'Sapphiro Revolver',
        institutionName: 'ICICI Bank',
        loanType: 'CREDIT_CARD',
        originalPrincipalPaise: 1_614_900,
        interestRateBps: 3600,
        startDate: '2026-12-01',
        originalTenureMonths: 12,
        linkedAccountId: ccAcc.id
      });
      assert.equal(dupByLink.status, 400);

      const dupByName = await request(baseUrl, 'POST', '/api/loans', {
        name: 'ICICI Sapphiro Card',
        institutionName: 'ICICI Bank',
        loanType: 'CREDIT_CARD',
        originalPrincipalPaise: 1_614_900,
        interestRateBps: 3600,
        startDate: '2026-12-01',
        originalTenureMonths: 12
      });
      assert.equal(dupByName.status, 400);
    });

    it('enforces 409 delete guard on M7 linkedMortgageLoanId, handles 0% loans cleanly, and tie-breaks same-date payments numerically', async () => {
      // 1. 0% interest loan with indivisible principal closes cleanly at 0 paise with zero NaN/Infinity
      const zeroLoan = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'No-Cost EMI Laptop',
          institutionName: 'HDFC Bank',
          loanType: 'PERSONAL_LOAN',
          originalPrincipalPaise: 100_000, // ₹1,000 over 3 months
          interestRateBps: 0,
          interestType: 'FIXED',
          startDate: '2026-12-01',
          originalTenureMonths: 3
        })
      ).data;
      assert.equal(zeroLoan.monthlyEmiPaise, 33_334);

      const zeroSched = (
        await request(baseUrl, 'GET', `/api/loans/${zeroLoan.id}/schedule?asOfDate=2026-12-01`)
      ).data;
      assert.equal(zeroSched.totalMonths, 3);
      assert.equal(zeroSched.totalInterestPaise, 0);
      assert.equal(zeroSched.entries[2].closingPrincipalPaise, 0);

      const zeroSim = (
        await request(
          baseUrl,
          'POST',
          `/api/loans/${zeroLoan.id}/simulate-prepayment?asOfDate=2026-12-01`,
          { lumpSumPaise: 30_000, extraMonthlyPaise: 10_000, expectedIndexReturnBps: 1200 }
        )
      ).data;
      assert.equal(Number.isFinite(zeroSim.prepayment.interestSavedPaise), true);
      assert.equal(zeroSim.prepayment.interestSavedPaise, 0);
      assert.equal(zeroSim.prepayment.effectiveInterestRateSavedBps, 0);

      // 2. Numeric sequence tie-breaking on 10 same-date payments (lpay_10 sorts newer than lpay_9)
      for (let i = 1; i <= 10; i++) {
        const pRes = await request(baseUrl, 'POST', `/api/loans/${zeroLoan.id}/payments`, {
          kind: 'PREPAYMENT',
          paymentDate: '2026-12-15',
          totalAmountPaise: 5_000,
          notes: `Part #${i}`
        });
        assert.equal(pRes.status, 201);
      }
      const after10 = (await request(baseUrl, 'GET', `/api/loans/${zeroLoan.id}`)).data;
      assert.equal(after10.payments.length, 10);
      assert.equal(after10.payments[0].notes, 'Part #10');
      assert.equal(after10.payments[1].notes, 'Part #9');
      assert.equal(after10.payments[9].notes, 'Part #1');

      // 3. M7 linkedMortgageLoanId 409 Conflict delete guard
      const mortgage = (
        await request(baseUrl, 'POST', '/api/loans', {
          name: 'SBI Home Mortgage',
          institutionName: 'SBI',
          loanType: 'HOME_LOAN',
          originalPrincipalPaise: 400_000_000,
          interestRateBps: 840,
          startDate: '2024-01-01',
          originalTenureMonths: 240
        })
      ).data;
      const propRes = await request(baseUrl, 'POST', '/api/properties', {
        name: 'Indiranagar Villa',
        type: 'RESIDENTIAL_VILLA',
        location: { city: 'Bengaluru', state: 'Karnataka' },
        purchaseDate: '2024-01-01',
        basePurchasePricePaise: 800_000_000,
        linkedMortgageLoanId: mortgage.id
      });
      assert.equal(propRes.status, 201);
      const prop = propRes.data;

      const blockedDel = await request(baseUrl, 'DELETE', `/api/loans/${mortgage.id}`);
      assert.equal(blockedDel.status, 409);

      // Unlink property -> deletion succeeds cleanly
      await request(baseUrl, 'PATCH', `/api/properties/${prop.id}`, {
        linkedMortgageLoanId: null
      });
      const allowedDel = await request(baseUrl, 'DELETE', `/api/loans/${mortgage.id}`);
      assert.equal(allowedDel.status, 200);
    });
  });
});
