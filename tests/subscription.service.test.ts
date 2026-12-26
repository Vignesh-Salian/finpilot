import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { InMemoryBudgetRepository } from '../src/repositories/budget.repository';
import { InMemoryMerchantRepository } from '../src/repositories/merchant.repository';
import { InMemoryBankRepository } from '../src/repositories/bank.repository';
import { InMemorySubscriptionRepository } from '../src/repositories/subscription.repository';
import { LedgerService } from '../src/services/ledger.service';
import { SubscriptionService } from '../src/services/subscription.service';
import { AccountType, CategoryType, TransactionType } from '../src/domain/types';
import { NotFoundError, ValidationError } from '../src/domain/errors';

describe('SubscriptionService & Ledger Integration (M4 Slice 2)', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let bankRepo: InMemoryBankRepository;
  let subscriptionRepo: InMemorySubscriptionRepository;
  let ledgerService: LedgerService;
  let subscriptionService: SubscriptionService;

  let hdfcAccountId: string;
  let cashAccountId: string;
  let entertainmentCatId: string;
  let foodCatId: string;
  let salaryCatId: string;
  let swiggyMerchantId: string;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    bankRepo = new InMemoryBankRepository();
    bankRepo.seedDefaults();
    subscriptionRepo = new InMemorySubscriptionRepository();

    ledgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo,
      undefined,
      subscriptionRepo
    );

    subscriptionService = new SubscriptionService(
      subscriptionRepo,
      accountRepo,
      categoryRepo,
      merchantRepo
    );

    const hdfc = ledgerService.createAccount({
      name: 'HDFC Savings',
      type: AccountType.SAVINGS,
      initialBalancePaise: 1000000 // ₹10,000.00
    });
    hdfcAccountId = hdfc.id;

    const cash = ledgerService.createAccount({
      name: 'Cash Wallet',
      type: AccountType.CASH_WALLET,
      initialBalancePaise: 500000 // ₹5,000.00
    });
    cashAccountId = cash.id;

    const categories = ledgerService.getCategories();
    const entertainment = categories.find(c => c.name === 'Entertainment');
    entertainmentCatId = entertainment
      ? entertainment.id
      : ledgerService.createCategory({ name: 'Entertainment', type: CategoryType.EXPENSE }).id;

    const food = categories.find(c => c.name === 'Food & Dining');
    foodCatId = food
      ? food.id
      : ledgerService.createCategory({ name: 'Food & Dining', type: CategoryType.EXPENSE }).id;

    const salary = categories.find(c => c.name === 'Salary' && c.type === CategoryType.INCOME);
    salaryCatId = salary
      ? salary.id
      : ledgerService.createCategory({ name: 'Salary', type: CategoryType.INCOME }).id;

    const swiggy = merchantRepo.findAll().find(m => m.canonicalName === 'Swiggy')!;
    swiggyMerchantId = swiggy.id;
  });

  describe('CRUD & Validation', () => {
    it('creates, reads, updates, and deletes a subscription cleanly', () => {
      const created = subscriptionService.createSubscription({
        name: 'Netflix',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2026-10-15',
        accountId: hdfcAccountId,
        categoryId: entertainmentCatId,
        notes: 'Standard HD plan'
      });

      assert.strictEqual(created.id, 'sub_1');
      assert.strictEqual(created.name, 'Netflix');
      assert.strictEqual(created.amountPaise, 64900);
      assert.strictEqual(created.currency, 'INR');
      assert.strictEqual(created.frequency, 'MONTHLY');
      assert.strictEqual(created.status, 'ACTIVE');
      assert.strictEqual('nextPaymentDate' in created, false);

      const fetched = subscriptionService.getSubscriptionById(created.id);
      assert.strictEqual(fetched.id, created.id);

      const updated = subscriptionService.updateSubscription(created.id, {
        amountPaise: 79900,
        status: 'PAUSED'
      });
      assert.strictEqual(updated.amountPaise, 79900);
      assert.strictEqual(updated.status, 'PAUSED');
      assert.strictEqual(updated.name, 'Netflix');

      assert.strictEqual(subscriptionService.deleteSubscription(created.id), true);
      assert.throws(() => subscriptionService.getSubscriptionById(created.id), NotFoundError);
    });

    it('rejects invalid amountPaise, frequency, status, and dates', () => {
      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Invalid Zero',
            amountPaise: 0,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: hdfcAccountId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Invalid Float',
            amountPaise: 649.5,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: hdfcAccountId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Invalid Freq',
            amountPaise: 64900,
            frequency: 'BIWEEKLY' as any,
            startDate: '2026-10-15',
            accountId: hdfcAccountId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Invalid Status',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            status: 'EXPIRED' as any,
            startDate: '2026-10-15',
            accountId: hdfcAccountId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Invalid Start Date',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-02-30',
            accountId: hdfcAccountId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'End Before Start',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            endDate: '2026-10-01',
            accountId: hdfcAccountId
          }),
        ValidationError
      );
    });

    it('rejects non-existent accountId, non-existent categoryId, INCOME category, and non-existent merchantId', () => {
      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Netflix',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: 'acc_missing'
          }),
        NotFoundError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Netflix',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: hdfcAccountId,
            categoryId: 'cat_missing'
          }),
        NotFoundError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Income Cat Sub',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: hdfcAccountId,
            categoryId: salaryCatId
          }),
        ValidationError
      );

      assert.throws(
        () =>
          subscriptionService.createSubscription({
            name: 'Netflix',
            amountPaise: 64900,
            frequency: 'MONTHLY',
            startDate: '2026-10-15',
            accountId: hdfcAccountId,
            merchantId: 'merch_missing'
          }),
        NotFoundError
      );
    });

    it('rejects update that moves endDate before startDate', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Gym',
        amountPaise: 150000,
        frequency: 'MONTHLY',
        startDate: '2026-05-01',
        endDate: '2026-12-31',
        accountId: hdfcAccountId
      });

      assert.throws(
        () => subscriptionService.updateSubscription(sub.id, { endDate: '2026-04-30' }),
        ValidationError
      );

      assert.throws(
        () => subscriptionService.updateSubscription(sub.id, { startDate: '2027-01-01' }),
        ValidationError
      );

      // Clearing endDate with null succeeds
      const cleared = subscriptionService.updateSubscription(sub.id, { endDate: null });
      assert.strictEqual(cleared.endDate, null);
    });
  });

  describe('Three-State Merchant & Category Semantics', () => {
    it('auto-recognizes merchant and auto-maps category when both are omitted', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy One Membership',
        amountPaise: 29900,
        frequency: 'QUARTERLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId
      });

      assert.strictEqual(sub.merchantId, swiggyMerchantId);
      assert.strictEqual(sub.categoryId, foodCatId);
    });

    it('respects explicit categoryId: null (never auto-maps Food & Dining)', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy One Membership',
        amountPaise: 29900,
        frequency: 'QUARTERLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        categoryId: null
      });

      assert.strictEqual(sub.merchantId, swiggyMerchantId);
      assert.strictEqual(sub.categoryId, null);
    });

    it('respects explicit merchantId: null (skips auto-recognition and auto-categorization)', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy Custom',
        amountPaise: 29900,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        merchantId: null
      });

      assert.strictEqual(sub.merchantId, null);
      assert.strictEqual(sub.categoryId, undefined);
    });

    it('explicit user category override always wins over automatic merchant mapping', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy One Membership',
        amountPaise: 29900,
        frequency: 'QUARTERLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        categoryId: entertainmentCatId
      });

      assert.strictEqual(sub.merchantId, swiggyMerchantId);
      assert.strictEqual(sub.categoryId, entertainmentCatId);
    });

    it('unrelated updates preserve existing manual category/merchant links and explicit null clears them', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy One',
        amountPaise: 29900,
        frequency: 'QUARTERLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        categoryId: entertainmentCatId
      });

      // Unrelated update (amountPaise & name) must keep manual override Entertainment
      const updated = subscriptionService.updateSubscription(sub.id, {
        name: 'Swiggy One Renewed',
        amountPaise: 34900
      });
      assert.strictEqual(updated.merchantId, swiggyMerchantId);
      assert.strictEqual(updated.categoryId, entertainmentCatId);

      // Explicit null clears them without restoring automatic mapping
      const cleared = subscriptionService.updateSubscription(sub.id, {
        merchantId: null,
        categoryId: null
      });
      assert.strictEqual(cleared.merchantId, null);
      assert.strictEqual(cleared.categoryId, null);
    });
  });

  describe('Derived Read Models & Upcoming Payments', () => {
    it('projects SubscriptionReadModel with derived nextPaymentDate and enriched metadata', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Swiggy One',
        amountPaise: 29900,
        frequency: 'MONTHLY',
        startDate: '2026-01-31',
        accountId: hdfcAccountId
      });

      const readModel = subscriptionService.getSubscriptionReadModel(sub.id, '2026-02-15');
      assert.strictEqual(readModel.nextPaymentDate, '2026-02-28');
      assert.strictEqual(readModel.accountName, 'HDFC Savings');
      assert.ok(readModel.bankId);
      assert.strictEqual(readModel.merchantName, 'Swiggy');
      assert.strictEqual(readModel.categoryName, 'Food & Dining');

      // After pausing, derived nextPaymentDate becomes null
      subscriptionService.updateSubscription(sub.id, { status: 'PAUSED' });
      const pausedModel = subscriptionService.getSubscriptionReadModel(sub.id, '2026-02-15');
      assert.strictEqual(pausedModel.nextPaymentDate, null);
    });

    it('generates chronologically sorted upcoming payments across multiple subscriptions and excludes PAUSED/CANCELLED', () => {
      subscriptionService.createSubscription({
        name: 'Netflix',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2026-01-15',
        accountId: hdfcAccountId,
        categoryId: entertainmentCatId
      });

      subscriptionService.createSubscription({
        name: 'Weekly Meal Box',
        amountPaise: 120000,
        frequency: 'WEEKLY',
        startDate: '2026-10-05',
        accountId: cashAccountId,
        categoryId: foodCatId
      });

      subscriptionService.createSubscription({
        name: 'Paused Gym',
        amountPaise: 200000,
        frequency: 'MONTHLY',
        startDate: '2026-10-06',
        accountId: hdfcAccountId,
        status: 'PAUSED'
      });

      subscriptionService.createSubscription({
        name: 'Cancelled Cloud',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-07',
        accountId: hdfcAccountId,
        status: 'CANCELLED'
      });

      const upcoming = subscriptionService.getUpcomingPayments({
        asOfDate: '2026-10-05',
        windowDays: 14
      });

      // Expected dates in [2026-10-05, 2026-10-19]:
      // 2026-10-05 (Weekly Meal Box, daysUntilDue: 0)
      // 2026-10-12 (Weekly Meal Box, daysUntilDue: 7)
      // 2026-10-15 (Netflix, daysUntilDue: 10)
      // 2026-10-19 (Weekly Meal Box, daysUntilDue: 14)
      assert.strictEqual(upcoming.length, 4);
      assert.deepStrictEqual(
        upcoming.map(u => ({ name: u.name, dueDate: u.dueDate, daysUntilDue: u.daysUntilDue })),
        [
          { name: 'Weekly Meal Box', dueDate: '2026-10-05', daysUntilDue: 0 },
          { name: 'Weekly Meal Box', dueDate: '2026-10-12', daysUntilDue: 7 },
          { name: 'Netflix', dueDate: '2026-10-15', daysUntilDue: 10 },
          { name: 'Weekly Meal Box', dueDate: '2026-10-19', daysUntilDue: 14 }
        ]
      );

      // Account filter works
      const hdfcOnly = subscriptionService.getUpcomingPayments({
        asOfDate: '2026-10-05',
        windowDays: 14,
        accountId: hdfcAccountId
      });
      assert.strictEqual(hdfcOnly.length, 1);
      assert.strictEqual(hdfcOnly[0].name, 'Netflix');
    });
  });

  describe('Referential Integrity & Deletion Guards', () => {
    it('blocks deleting an account referenced by a subscription until the subscription is deleted', () => {
      const sub = subscriptionService.createSubscription({
        name: 'Netflix',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2026-10-15',
        accountId: cashAccountId
      });

      assert.throws(
        () => ledgerService.deleteAccount(cashAccountId),
        (err: any) => err instanceof ValidationError && /referenced by 1 subscription/i.test(err.message)
      );

      subscriptionService.deleteSubscription(sub.id);
      assert.strictEqual(ledgerService.deleteAccount(cashAccountId), true);
    });

    it('clears categoryId to null on subscriptions when an unreferenced-by-tx category is deleted', () => {
      const customCat = ledgerService.createCategory({
        name: 'Cloud Hosting',
        type: CategoryType.EXPENSE
      });

      const sub = subscriptionService.createSubscription({
        name: 'VPS Server',
        amountPaise: 85000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        categoryId: customCat.id
      });

      assert.strictEqual(ledgerService.deleteCategory(customCat.id), true);
      const refreshed = subscriptionService.getSubscriptionById(sub.id);
      assert.strictEqual(refreshed.categoryId, null);
    });

    it('clears merchantId to null on subscriptions when an unreferenced-by-tx merchant is deleted', () => {
      const customMerchant = ledgerService.createMerchant({
        canonicalName: 'Spotify'
      });

      const sub = subscriptionService.createSubscription({
        name: 'Spotify Premium',
        amountPaise: 11900,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: hdfcAccountId,
        merchantId: customMerchant.id
      });

      assert.strictEqual(ledgerService.deleteMerchant(customMerchant.id), true);
      const refreshed = subscriptionService.getSubscriptionById(sub.id);
      assert.strictEqual(refreshed.merchantId, null);
    });
  });

  describe('Financial Invariance', () => {
    it('subscription lifecycle and upcoming payments never mutate balances, transactions, cash flow, or budgets', () => {
      // Establish baseline ledger activity
      ledgerService.recordTransaction({
        accountId: hdfcAccountId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-10-01',
        description: 'October Salary',
        categoryId: salaryCatId
      });

      ledgerService.createBudget({
        categoryId: entertainmentCatId,
        amountPaise: 500000,
        month: '2026-10'
      });

      const balanceBefore = ledgerService.getAccountById(hdfcAccountId).balancePaise;
      const txCountBefore = ledgerService.getTransactions().length;
      const cashFlowBefore = ledgerService.getCashFlowSummary('2026-10-01', '2026-10-31');
      const budgetBefore = ledgerService.getBudgetProgress('2026-10');

      // Exercise full subscription lifecycle including past-started recurring schedule
      const sub = subscriptionService.createSubscription({
        name: 'Netflix Premium',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2025-01-15',
        accountId: hdfcAccountId,
        categoryId: entertainmentCatId
      });

      subscriptionService.getUpcomingPayments({ asOfDate: '2026-10-01', windowDays: 90 });
      subscriptionService.updateSubscription(sub.id, { amountPaise: 99900 });
      subscriptionService.updateSubscription(sub.id, { status: 'CANCELLED' });
      subscriptionService.deleteSubscription(sub.id);

      assert.strictEqual(ledgerService.getAccountById(hdfcAccountId).balancePaise, balanceBefore);
      assert.strictEqual(ledgerService.getTransactions().length, txCountBefore);
      assert.deepStrictEqual(ledgerService.getCashFlowSummary('2026-10-01', '2026-10-31'), cashFlowBefore);
      assert.deepStrictEqual(ledgerService.getBudgetProgress('2026-10'), budgetBefore);
    });
  });
});
