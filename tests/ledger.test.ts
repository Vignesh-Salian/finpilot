import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { InMemoryBudgetRepository } from '../src/repositories/budget.repository';
import { InMemoryMerchantRepository } from '../src/repositories/merchant.repository';
import { InMemoryBankRepository } from '../src/repositories/bank.repository';
import { LedgerService } from '../src/services/ledger.service';
import { mapMerchantToCategory } from '../src/services/merchant-category-mapper';
import { LocalMerchantLogoResolver } from '../src/services/merchant-logo-resolver';
import {
  LocalBankLogoResolver,
  CompositeBankLogoResolver,
  ExternalProviderBankLogoResolver,
  GenericFallbackBankLogoResolver,
  CachedBankLogoResolver,
  IBankLogoResolver
} from '../src/services/bank-logo-resolver';
import { AccountType, TransactionType, CategoryType } from '../src/domain/types';
import { ValidationError, NotFoundError, InsufficientFundsError, BudgetCapacityExceededError } from '../src/domain/errors';

describe('Milestone 1 — Financial Foundation: Transaction Core', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo);
  });

  describe('1. Account Management', () => {
    it('should create an account with zero initial balance in paise', () => {
      const acc = ledgerService.createAccount({
        name: 'HDFC Savings',
        type: AccountType.SAVINGS
      });

      assert.strictEqual(acc.id, 'acc_1');
      assert.strictEqual(acc.name, 'HDFC Savings');
      assert.strictEqual(acc.type, AccountType.SAVINGS);
      assert.strictEqual(acc.balancePaise, 0);
      assert.strictEqual(acc.currency, 'INR');
    });

    it('should create an account with a custom positive initial balance in paise', () => {
      const acc = ledgerService.createAccount({
        name: 'Cash Wallet',
        type: AccountType.CASH_WALLET,
        initialBalancePaise: 500000 // ₹5,000.00
      });

      assert.strictEqual(acc.balancePaise, 500000);
    });

    it('should reject creating account without name', () => {
      assert.throws(() => {
        ledgerService.createAccount({ name: '', type: AccountType.SAVINGS });
      }, ValidationError);
    });

    it('should reject invalid account types', () => {
      assert.throws(() => {
        ledgerService.createAccount({ name: 'Test', type: 'INVALID_TYPE' as any });
      }, ValidationError);
    });

    it('should reject non-integer balances', () => {
      assert.throws(() => {
        ledgerService.createAccount({ name: 'Test', type: AccountType.SAVINGS, initialBalancePaise: 100.55 });
      }, ValidationError);
    });
  });

  describe('2. Category Management', () => {
    it('should seed standard default categories', () => {
      const categories = ledgerService.getCategories();
      assert.ok(categories.length > 5);
      
      const salary = categories.find(c => c.name === 'Salary');
      assert.ok(salary);
      assert.strictEqual(salary?.type, CategoryType.INCOME);

      const rent = categories.find(c => c.name === 'Rent');
      assert.ok(rent);
      assert.strictEqual(rent?.type, CategoryType.EXPENSE);
    });

    it('should allow creating custom categories', () => {
      const cat = ledgerService.createCategory({
        name: 'Gym Membership',
        type: CategoryType.EXPENSE
      });

      assert.strictEqual(cat.name, 'Gym Membership');
      assert.strictEqual(cat.type, CategoryType.EXPENSE);
    });
  });

  describe('3. Transaction Core: Income, Expense & Transfer', () => {
    let savingsAccId: string;
    let cashAccId: string;
    let salaryCatId: string;
    let rentCatId: string;
    let foodCatId: string;

    beforeEach(() => {
      const acc1 = ledgerService.createAccount({ name: 'HDFC Savings', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const acc2 = ledgerService.createAccount({ name: 'Cash Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 0 });
      savingsAccId = acc1.id;
      cashAccId = acc2.id;

      salaryCatId = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!.id;
      rentCatId = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Rent')!.id;
      foodCatId = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!.id;
    });

    it('should record an Income transaction and increase account balance in paise', () => {
      // ₹50,000.00 = 5,000,000 paise
      const tx = ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Monthly Salary',
        categoryId: salaryCatId
      });

      assert.strictEqual(tx.amountPaise, 5000000);
      assert.strictEqual(tx.type, TransactionType.INCOME);

      const updatedAcc = ledgerService.getAccountById(savingsAccId);
      assert.strictEqual(updatedAcc.balancePaise, 5000000);
    });

    it('should record an Expense transaction and decrease account balance in paise', () => {
      // Initial credit of ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary Credit',
        categoryId: salaryCatId
      });

      // Expense: Rent ₹15,000.00 = 1,500,000 paise
      const rentTx = ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 1500000,
        date: '2026-09-02',
        description: 'House Rent',
        categoryId: rentCatId
      });

      assert.strictEqual(rentTx.amountPaise, 1500000);
      const accAfterRent = ledgerService.getAccountById(savingsAccId);
      assert.strictEqual(accAfterRent.balancePaise, 3500000); // ₹35,000

      // Expense: Food ₹5,000.00 = 500,000 paise
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-03',
        description: 'Grocery Shopping',
        categoryId: foodCatId
      });

      const accAfterFood = ledgerService.getAccountById(savingsAccId);
      assert.strictEqual(accAfterFood.balancePaise, 3000000); // ₹30,000
    });

    it('should record a Transfer between accounts with atomic balance updates', () => {
      // Step 1: Fund HDFC Savings with ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCatId
      });

      // Step 2: Transfer ₹5,000 from HDFC Savings to Cash Wallet
      const transferTx = ledgerService.recordTransaction({
        accountId: savingsAccId,
        toAccountId: cashAccId,
        type: TransactionType.TRANSFER,
        amountPaise: 500000,
        date: '2026-09-05',
        description: 'ATM Cash Withdrawal'
      });

      assert.strictEqual(transferTx.type, TransactionType.TRANSFER);
      assert.strictEqual(transferTx.amountPaise, 500000);

      const updatedSavings = ledgerService.getAccountById(savingsAccId);
      const updatedCash = ledgerService.getAccountById(cashAccId);

      assert.strictEqual(updatedSavings.balancePaise, 4500000); // ₹45,000
      assert.strictEqual(updatedCash.balancePaise, 500000); // ₹5,000
    });

    it('should preserve exact paise precision without floating-point errors', () => {
      // 3 items with fractional paise: ₹33.33, ₹33.33, ₹33.34 = exactly ₹100.00 (10,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 3333,
        date: '2026-09-10',
        description: 'Micro Credit 1'
      });
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 3333,
        date: '2026-09-10',
        description: 'Micro Credit 2'
      });
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 3334,
        date: '2026-09-10',
        description: 'Micro Credit 3'
      });

      const acc = ledgerService.getAccountById(savingsAccId);
      assert.strictEqual(acc.balancePaise, 10000); // Exactly ₹100.00
    });

    it('should reject negative and zero transaction amounts', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.EXPENSE,
          amountPaise: -500,
          date: '2026-09-10',
          description: 'Negative'
        });
      }, ValidationError);

      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.EXPENSE,
          amountPaise: 0,
          date: '2026-09-10',
          description: 'Zero'
        });
      }, ValidationError);
    });

    it('should reject non-integer paise values', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.INCOME,
          amountPaise: 1000.75,
          date: '2026-09-10',
          description: 'Float'
        });
      }, ValidationError);
    });

    it('should reject transactions on non-existent accounts', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: 'acc_non_existent',
          type: TransactionType.INCOME,
          amountPaise: 10000,
          date: '2026-09-10',
          description: 'Ghost account'
        });
      }, NotFoundError);
    });

    it('should reject transfer to the same account', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          toAccountId: savingsAccId,
          type: TransactionType.TRANSFER,
          amountPaise: 10000,
          date: '2026-09-10',
          description: 'Self loop'
        });
      }, ValidationError);
    });

    it('should reject category mismatch (Income category for Expense transaction)', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.EXPENSE,
          amountPaise: 10000,
          date: '2026-09-10',
          description: 'Rent',
          categoryId: salaryCatId // Salary is an INCOME category
        });
      }, ValidationError);
    });

    it('should maintain strict atomicity on transfer failure (neither account altered on failure)', () => {
      // 1. Initial balance: HDFC Savings has 10,000 paise (₹100)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 10000,
        date: '2026-09-10',
        description: 'Fund'
      });

      const initialSavingsBalance = ledgerService.getAccountById(savingsAccId).balancePaise;
      const initialCashBalance = ledgerService.getAccountById(cashAccId).balancePaise;

      // 2. Attempt transfer to non-existent account
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          toAccountId: 'acc_ghost',
          type: TransactionType.TRANSFER,
          amountPaise: 5000,
          date: '2026-09-10',
          description: 'Failed transfer'
        });
      }, NotFoundError);

      // Balances must remain completely unchanged
      assert.strictEqual(ledgerService.getAccountById(savingsAccId).balancePaise, initialSavingsBalance);
      assert.strictEqual(ledgerService.getAccountById(cashAccId).balancePaise, initialCashBalance);

      // No failed transaction should appear in repository
      const txs = ledgerService.getTransactions();
      assert.strictEqual(txs.length, 1); // Only the initial fund transaction exists
    });

    it('should rollback balance changes if transaction persistence fails', () => {
      // 1. Initial funding: ₹10,000 (1,000,000 paise) so transfer has sufficient balance
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 1000000,
        date: '2026-09-01',
        description: 'Fund account'
      });

      // Monkey-patch transaction repo to simulate an unexpected persistence error
      const originalCreate = transactionRepo.create.bind(transactionRepo);
      transactionRepo.create = () => {
        throw new Error('Database disk write failure');
      };

      const initialSavingsBalance = ledgerService.getAccountById(savingsAccId).balancePaise;
      const initialCashBalance = ledgerService.getAccountById(cashAccId).balancePaise;

      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          toAccountId: cashAccId,
          type: TransactionType.TRANSFER,
          amountPaise: 5000,
          date: '2026-09-10',
          description: 'Disk failure transfer'
        });
      }, /Database disk write failure/);

      // Verify that balances were rolled back
      assert.strictEqual(ledgerService.getAccountById(savingsAccId).balancePaise, initialSavingsBalance);
      assert.strictEqual(ledgerService.getAccountById(cashAccId).balancePaise, initialCashBalance);

      // Restore create method
      transactionRepo.create = originalCreate;
    });

    it('should allow expense when amount is exactly equal to available balance (balance becomes 0)', () => {
      // 1. Initial credit: ₹2,000 (200,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 200000,
        date: '2026-09-10',
        description: 'Initial deposit'
      });

      // 2. Expense equal to balance: ₹2,000
      const tx = ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 200000,
        date: '2026-09-11',
        description: 'Healthcare treatment',
        categoryId: rentCatId // using expense category
      });

      assert.strictEqual(tx.amountPaise, 200000);
      const acc = ledgerService.getAccountById(savingsAccId);
      assert.strictEqual(acc.balancePaise, 0); // Becomes exactly 0
    });

    it('should reject expense when amount is strictly greater than available balance', () => {
      // Balance is 0 initially in savingsAccId
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.EXPENSE,
          amountPaise: 200000, // ₹2,000
          date: '2026-09-11',
          description: 'Healthcare treatment'
        });
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        assert.strictEqual(err.availableBalancePaise, 0);
        assert.strictEqual(err.attemptedAmountPaise, 200000);
        assert.strictEqual(err.shortfallPaise, 200000);
        assert.match(err.message, /INSUFFICIENT_FUNDS/);
        return true;
      });
    });

    it('should ensure failed expense does not change balance or create a transaction', () => {
      // 1. Fund account with ₹1,000 (100,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 100000,
        date: '2026-09-10',
        description: 'Fund ₹1,000'
      });

      const beforeBalance = ledgerService.getAccountById(savingsAccId).balancePaise;
      const beforeTxCount = ledgerService.getTransactions().length;

      // 2. Attempt ₹2,000 expense (shortfall ₹1,000)
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.EXPENSE,
          amountPaise: 200000,
          date: '2026-09-11',
          description: 'Medical Overdraft Attempt'
        });
      }, InsufficientFundsError);

      // 3. Verify balance and transaction count are strictly preserved
      const afterBalance = ledgerService.getAccountById(savingsAccId).balancePaise;
      const afterTxCount = ledgerService.getTransactions().length;

      assert.strictEqual(afterBalance, beforeBalance); // Still 100,000 paise (₹1,000)
      assert.strictEqual(afterTxCount, beforeTxCount); // No new transaction stored
    });

    it('should reject transfer when source account has insufficient balance', () => {
      // Savings account has 0 initially
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          toAccountId: cashAccId,
          type: TransactionType.TRANSFER,
          amountPaise: 50000, // ₹500
          date: '2026-09-11',
          description: 'Transfer without funds'
        });
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        assert.strictEqual(err.availableBalancePaise, 0);
        assert.strictEqual(err.attemptedAmountPaise, 50000);
        assert.strictEqual(err.shortfallPaise, 50000);
        return true;
      });

      // Verify neither account changed
      assert.strictEqual(ledgerService.getAccountById(savingsAccId).balancePaise, 0);
      assert.strictEqual(ledgerService.getAccountById(cashAccId).balancePaise, 0);
    });
  });
});

describe('Milestone 2 — Income, Expenses & Categories', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let ledgerService: LedgerService;

  let savingsAccId: string;
  let walletAccId: string;
  let salaryCatId: string;
  let freelanceCatId: string;
  let rentCatId: string;
  let foodCatId: string;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo);

    // Initial accounts
    const acc1 = ledgerService.createAccount({ name: 'HDFC Savings', type: AccountType.SAVINGS, initialBalancePaise: 10000000 }); // ₹100,000
    const acc2 = ledgerService.createAccount({ name: 'Cash Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 500000 }); // ₹5,000
    savingsAccId = acc1.id;
    walletAccId = acc2.id;

    salaryCatId = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!.id;
    freelanceCatId = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Freelance')!.id;
    rentCatId = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Rent')!.id;
    foodCatId = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!.id;
  });

  describe('1. Category Hierarchy & Parent/Child Relationships', () => {
    it('1. create category with parentId', () => {
      const diningOut = ledgerService.createCategory({
        name: 'Dining Out',
        type: CategoryType.EXPENSE,
        parentId: foodCatId
      });

      assert.ok(diningOut.id);
      assert.strictEqual(diningOut.name, 'Dining Out');
      assert.strictEqual(diningOut.type, CategoryType.EXPENSE);
      assert.strictEqual(diningOut.parentId, foodCatId);
    });

    it('2. reject child category when parent category type does not match', () => {
      // Trying to attach an EXPENSE child to an INCOME parent (Salary)
      assert.throws(() => {
        ledgerService.createCategory({
          name: 'Office Lunch Reimbursement',
          type: CategoryType.EXPENSE,
          parentId: salaryCatId
        });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Parent category type mismatch/);
        return true;
      });
    });

    it('3. reject non-existent parentId', () => {
      assert.throws(() => {
        ledgerService.createCategory({
          name: 'Mystery Category',
          type: CategoryType.EXPENSE,
          parentId: 'cat_999999'
        });
      }, (err: any) => {
        assert.ok(err instanceof NotFoundError);
        assert.match(err.message, /Parent category not found/);
        return true;
      });
    });

    it('4. reject cycle in category hierarchy (A -> B -> C -> A) and preserve state', () => {
      const catA = ledgerService.createCategory({
        name: 'Category A',
        type: CategoryType.EXPENSE
      });
      const catB = ledgerService.createCategory({
        name: 'Category B',
        type: CategoryType.EXPENSE,
        parentId: catA.id
      });
      const catC = ledgerService.createCategory({
        name: 'Category C',
        type: CategoryType.EXPENSE,
        parentId: catB.id
      });

      // Attempting to set catA's parent to catC creates a cycle: catA -> catB -> catC -> catA
      assert.throws(() => {
        ledgerService.updateCategoryParent(catA.id, catC.id);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cycle detected/);
        return true;
      });

      // Invariant: Existing category hierarchy MUST remain strictly unchanged
      assert.strictEqual(ledgerService.getCategoryById(catA.id).parentId, undefined);
      assert.strictEqual(ledgerService.getCategoryById(catB.id).parentId, catA.id);
      assert.strictEqual(ledgerService.getCategoryById(catC.id).parentId, catB.id);
    });
  });

  describe('2. Cash Flow Engine & Invariants', () => {
    beforeEach(() => {
      // Income: ₹50,000 Salary (5,000,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary September',
        categoryId: salaryCatId
      });

      // Income: ₹10,000 Freelance (1,000,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 1000000,
        date: '2026-09-05',
        description: 'Freelance Design',
        categoryId: freelanceCatId
      });

      // Expense: ₹15,000 Rent (1,500,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 1500000,
        date: '2026-09-02',
        description: 'Monthly Rent',
        categoryId: rentCatId
      });

      // Transfer: ₹5,000 from Savings to Wallet (500,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        toAccountId: walletAccId,
        type: TransactionType.TRANSFER,
        amountPaise: 500000,
        date: '2026-09-03',
        description: 'ATM Withdrawal to Cash Wallet'
      });
    });

    it('5. grossIncome correctly sums only income transactions', () => {
      const summary = ledgerService.getCashFlowSummary();
      // ₹50,000 + ₹10,000 = ₹60,000 = 6,000,000 paise
      assert.strictEqual(summary.grossIncomePaise, 6000000);
    });

    it('6. totalExpenses correctly sums only expense transactions', () => {
      const summary = ledgerService.getCashFlowSummary();
      // ₹15,000 = 1,500,000 paise
      assert.strictEqual(summary.totalExpensesPaise, 1500000);
    });

    it('7. transfers are strictly excluded from grossIncome and totalExpenses', () => {
      const summary = ledgerService.getCashFlowSummary();
      // Transfer of 500,000 paise must NOT appear in grossIncome or totalExpenses
      assert.strictEqual(summary.grossIncomePaise, 6000000);
      assert.strictEqual(summary.totalExpensesPaise, 1500000);
      assert.strictEqual(summary.totalTransfersPaise, 500000);
    });

    it('8. netCashFlow equals grossIncome - totalExpenses', () => {
      const summary = ledgerService.getCashFlowSummary();
      // 6,000,000 - 1,500,000 = 4,500,000 paise (₹45,000)
      assert.strictEqual(summary.netCashFlowPaise, summary.grossIncomePaise - summary.totalExpensesPaise);
      assert.strictEqual(summary.netCashFlowPaise, 4500000);
    });

    it('9. cash flow summary respects date filtering (startDate, endDate)', () => {
      // Add transactions outside September
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 4000000,
        date: '2026-08-01',
        description: 'August Salary',
        categoryId: salaryCatId
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 800000,
        date: '2026-10-02',
        description: 'October Advance',
        categoryId: rentCatId
      });

      // Query only September 2026
      const septSummary = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(septSummary.grossIncomePaise, 6000000);
      assert.strictEqual(septSummary.totalExpensesPaise, 1500000);
      assert.strictEqual(septSummary.netCashFlowPaise, 4500000);
      assert.strictEqual(septSummary.totalTransfersPaise, 500000);
      assert.strictEqual(septSummary.transactionCount, 4);
    });

    it('10. cash flow values are strictly integer paise', () => {
      const summary = ledgerService.getCashFlowSummary();
      assert.ok(Number.isInteger(summary.grossIncomePaise));
      assert.ok(Number.isInteger(summary.totalExpensesPaise));
      assert.ok(Number.isInteger(summary.netCashFlowPaise));
      assert.ok(Number.isInteger(summary.totalTransfersPaise));
    });
  });

  describe('3. Category Summary Breakdown', () => {
    beforeEach(() => {
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCatId
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 1500000,
        date: '2026-09-10',
        description: 'Freelance',
        categoryId: freelanceCatId
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 1500000,
        date: '2026-09-02',
        description: 'Rent',
        categoryId: rentCatId
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 300000,
        date: '2026-09-05',
        description: 'Groceries Dinner',
        categoryId: foodCatId
      });

      // Transfer should be excluded from category summary
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        toAccountId: walletAccId,
        type: TransactionType.TRANSFER,
        amountPaise: 200000,
        date: '2026-09-06',
        description: 'Transfer'
      });
    });

    it('11. category summary correctly groups income by category', () => {
      const summary = ledgerService.getCategorySummary();
      assert.strictEqual(summary.incomeCategories.length, 2);
      
      const salaryItem = summary.incomeCategories.find(c => c.categoryId === salaryCatId);
      assert.ok(salaryItem);
      assert.strictEqual(salaryItem?.totalAmountPaise, 5000000);
      assert.strictEqual(salaryItem?.transactionCount, 1);

      const freelanceItem = summary.incomeCategories.find(c => c.categoryId === freelanceCatId);
      assert.ok(freelanceItem);
      assert.strictEqual(freelanceItem?.totalAmountPaise, 1500000);
    });

    it('12. category summary correctly groups expenses by category', () => {
      const summary = ledgerService.getCategorySummary();
      assert.strictEqual(summary.expenseCategories.length, 2);

      const rentItem = summary.expenseCategories.find(c => c.categoryId === rentCatId);
      assert.ok(rentItem);
      assert.strictEqual(rentItem?.totalAmountPaise, 1500000);

      const foodItem = summary.expenseCategories.find(c => c.categoryId === foodCatId);
      assert.ok(foodItem);
      assert.strictEqual(foodItem?.totalAmountPaise, 300000);
    });

    it('13. category summary respects date filtering', () => {
      // Add an August expense
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 700000,
        date: '2026-08-20',
        description: 'August Food',
        categoryId: foodCatId
      });

      const septSummary = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      const foodItem = septSummary.expenseCategories.find(c => c.categoryId === foodCatId);
      assert.ok(foodItem);
      // Only September food expense of 300,000 paise
      assert.strictEqual(foodItem?.totalAmountPaise, 300000);
      assert.strictEqual(foodItem?.transactionCount, 1);
    });
  });

  describe('4. Monthly Budget Envelopes', () => {
    describe('Budget creation and envelope progress', () => {
      beforeEach(() => {
        // Ensure sufficient income and cash for budget envelope testing (₹100,000)
        ledgerService.recordTransaction({
          accountId: savingsAccId,
          type: TransactionType.INCOME,
          amountPaise: 10000000,
          date: '2026-09-01',
          description: 'Monthly Income for Budget Tests',
          categoryId: salaryCatId
        });
      });

      it('14. create valid monthly budget', () => {
      const budget = ledgerService.createBudget({
        categoryId: foodCatId,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      assert.ok(budget.id);
      assert.strictEqual(budget.categoryId, foodCatId);
      assert.strictEqual(budget.month, '2026-09');
      assert.strictEqual(budget.amountPaise, 1500000);
    });

    it('15. budget progress correctly calculates actual spent in paise', () => {
      ledgerService.createBudget({
        categoryId: foodCatId,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      // Record ₹5,000 expense
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-05',
        description: 'Supermarket',
        categoryId: foodCatId
      });

      const progressList = ledgerService.getBudgetProgress('2026-09');
      assert.strictEqual(progressList.length, 1);
      assert.strictEqual(progressList[0].actualSpentPaise, 500000);
    });

    it('16. budget progress correctly calculates remaining budget', () => {
      ledgerService.createBudget({
        categoryId: foodCatId,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-05',
        description: 'Supermarket',
        categoryId: foodCatId
      });

      const progressList = ledgerService.getBudgetProgress('2026-09');
      // 1,500,000 - 500,000 = 1,000,000 paise (₹10,000)
      assert.strictEqual(progressList[0].remainingPaise, 1000000);
    });

    it('17. budget progress calculates utilization percentage', () => {
      ledgerService.createBudget({
        categoryId: foodCatId,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-05',
        description: 'Supermarket',
        categoryId: foodCatId
      });

      const progressList = ledgerService.getBudgetProgress('2026-09');
      // (500,000 / 1,500,000) * 100 = 33.333% -> rounded to 33.3%
      assert.strictEqual(progressList[0].utilizationPercentage, 33.3);
    });

    it('18. reject budget with negative amount', () => {
      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: foodCatId,
          month: '2026-09',
          amountPaise: -50000
        });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /positive integer/);
        return true;
      });
    });

    it('19. reject budget for non-existent category', () => {
      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: 'non_existent_category',
          month: '2026-09',
          amountPaise: 100000
        });
      }, (err: any) => {
        assert.ok(err instanceof NotFoundError);
        assert.match(err.message, /Category not found/);
        return true;
      });
    });

    it('20. reject budget for income category (budgets are for expense categories)', () => {
      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: salaryCatId, // INCOME category
          month: '2026-09',
          amountPaise: 5000000
        });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Budget can only be created for EXPENSE categories/);
        return true;
      });
    });

    it('21. budget subcategory behavior: parent budget aggregates child subcategories', () => {
      // Setup hierarchy:
      // Food & Dining (parent)
      //   ├── Groceries (child)
      //   └── Dining Out (child)
      const groceriesCat = ledgerService.createCategory({
        name: 'Groceries Subcat',
        type: CategoryType.EXPENSE,
        parentId: foodCatId
      });
      const diningOutCat = ledgerService.createCategory({
        name: 'Dining Out Subcat',
        type: CategoryType.EXPENSE,
        parentId: foodCatId
      });

      // Budget for Food & Dining: ₹8,000 (800,000 paise)
      ledgerService.createBudget({
        categoryId: foodCatId,
        month: '2026-09',
        amountPaise: 800000
      });

      // Groceries expense: ₹3,000 (300,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 300000,
        date: '2026-09-10',
        description: 'Weekly Groceries',
        categoryId: groceriesCat.id
      });

      // Dining Out expense: ₹2,000 (200,000 paise)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 200000,
        date: '2026-09-15',
        description: 'Dinner Out',
        categoryId: diningOutCat.id
      });

      const progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === foodCatId);
      assert.ok(progress);
      // Expected actual spent: ₹3,000 + ₹2,000 = ₹5,000 (500,000 paise)
      assert.strictEqual(progress?.actualSpentPaise, 500000);
      // Remaining: ₹8,000 - ₹5,000 = ₹3,000 (300,000 paise)
      assert.strictEqual(progress?.remainingPaise, 300000);
      // Utilization: (500,000 / 800,000) * 100 = 62.5%
      assert.strictEqual(progress?.utilizationPercentage, 62.5);
    });

    it('22. budget utilization formula handles 0%, 100%, and >100% with integer paise', () => {
      // Budget: ₹1,000 (100,000 paise)
      ledgerService.createBudget({
        categoryId: rentCatId,
        month: '2026-09',
        amountPaise: 100000
      });

      // Case A: actual = 0 -> 0%
      let progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === rentCatId)!;
      assert.strictEqual(progress.actualSpentPaise, 0);
      assert.strictEqual(progress.remainingPaise, 100000);
      assert.strictEqual(progress.utilizationPercentage, 0);
      assert.ok(Number.isInteger(progress.budgetedPaise));
      assert.ok(Number.isInteger(progress.actualSpentPaise));
      assert.ok(Number.isInteger(progress.remainingPaise));

      // Case B: actual = budgeted (₹1,000) -> 100%
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 100000,
        date: '2026-09-02',
        description: 'Exact Rent',
        categoryId: rentCatId
      });
      progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === rentCatId)!;
      assert.strictEqual(progress.actualSpentPaise, 100000);
      assert.strictEqual(progress.remainingPaise, 0);
      assert.strictEqual(progress.utilizationPercentage, 100);

      // Case C: actual > budgeted (spend another ₹1,000, total ₹2,000) -> 200%
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 100000,
        date: '2026-09-03',
        description: 'Extra Rent',
        categoryId: rentCatId
      });
      progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === rentCatId)!;
      assert.strictEqual(progress.actualSpentPaise, 200000);
      assert.strictEqual(progress.remainingPaise, -100000); // Deficit in integer paise
      assert.strictEqual(progress.utilizationPercentage, 200);
      assert.ok(Number.isInteger(progress.remainingPaise));
    });
  });

    it('23. date boundaries: strictly excludes transactions outside requested range', () => {
      // Target range: 2026-09-01 to 2026-09-30
      // 1 day before start: 2026-08-31
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 1000000,
        date: '2026-08-31',
        description: 'August Last Day'
      });
      // Start boundary: 2026-09-01
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 2000000,
        date: '2026-09-01',
        description: 'September First Day'
      });
      // End boundary: 2026-09-30
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-30',
        description: 'September Last Day'
      });
      // 1 day after end: 2026-10-01
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 300000,
        date: '2026-10-01',
        description: 'October First Day'
      });

      const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      // Only 2026-09-01 (₹20,000) and 2026-09-30 (₹5,000)
      assert.strictEqual(cf.grossIncomePaise, 2000000);
      assert.strictEqual(cf.totalExpensesPaise, 500000);
      assert.strictEqual(cf.netCashFlowPaise, 1500000);
      assert.strictEqual(cf.transactionCount, 2);
    });

    it('24. transfer invariant: transfers are completely excluded from all income/expense totals', () => {
      // Record transfers of ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        toAccountId: walletAccId,
        type: TransactionType.TRANSFER,
        amountPaise: 5000000,
        date: '2026-09-12',
        description: 'Big Inter-account Transfer'
      });

      // Income & Expense totals in cash flow
      const cf = ledgerService.getCashFlowSummary();
      assert.strictEqual(cf.grossIncomePaise, 0);
      assert.strictEqual(cf.totalExpensesPaise, 0);
      assert.strictEqual(cf.netCashFlowPaise, 0);
      assert.strictEqual(cf.totalTransfersPaise, 5000000);

      // Income & Expense totals in category summary
      const cs = ledgerService.getCategorySummary();
      assert.strictEqual(cs.totalIncomePaise, 0);
      assert.strictEqual(cs.totalExpensePaise, 0);
      assert.strictEqual(cs.incomeCategories.length, 0);
      assert.strictEqual(cs.expenseCategories.length, 0);
    });

    it('25. budget domain rule: exceeding budget does not reject or block expense transactions', () => {
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.INCOME,
        amountPaise: 10000000,
        date: '2026-09-01',
        description: 'September Base Income',
        categoryId: salaryCatId
      });
      // Create budget for Shopping: ₹15,000 (1,500,000 paise)
      const shoppingCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Shopping')!;
      ledgerService.createBudget({
        categoryId: shoppingCat.id,
        month: '2026-09',
        amountPaise: 1500000
      });

      // Spend ₹15,000 (100% of budget)
      ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 1500000,
        date: '2026-09-05',
        description: 'Clothes Shopping',
        categoryId: shoppingCat.id
      });

      // Budget is now 100% utilized.
      // Now attempt an additional expense of ₹3,000 (takes spending to ₹18,000 / 120%)
      const extraTx = ledgerService.recordTransaction({
        accountId: savingsAccId,
        type: TransactionType.EXPENSE,
        amountPaise: 300000,
        date: '2026-09-08',
        description: 'Extra Shoes',
        categoryId: shoppingCat.id
      });

      // Domain Invariant: Transaction MUST succeed and account balance MUST be debited
      assert.ok(extraTx.id);
      assert.strictEqual(extraTx.amountPaise, 300000);

      // Budget progress reflects 120% without throwing or blocking
      const progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === shoppingCat.id)!;
      assert.strictEqual(progress.actualSpentPaise, 1800000);
      assert.strictEqual(progress.remainingPaise, -300000);
      assert.strictEqual(progress.utilizationPercentage, 120);
    });
  });
});

describe('Source Data Edit / Delete Controls', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo);
  });

  describe('1. Accounts: Edit & Safe Deletion', () => {
    it('1. edit account name', () => {
      const acc = ledgerService.createAccount({ name: 'HDFC Savings', type: AccountType.SAVINGS, initialBalancePaise: 50000 });
      const updated = ledgerService.updateAccount(acc.id, { name: 'HDFC Salary Account' });

      assert.strictEqual(updated.name, 'HDFC Salary Account');
      assert.strictEqual(updated.balancePaise, 50000);
      assert.strictEqual(updated.type, AccountType.SAVINGS);
      assert.strictEqual(ledgerService.getAccountById(acc.id).name, 'HDFC Salary Account');
    });

    it('2. edit account type when safe', () => {
      const acc = ledgerService.createAccount({ name: 'Main Account', type: AccountType.SAVINGS, initialBalancePaise: 100000 });
      const updated = ledgerService.updateAccount(acc.id, { type: AccountType.CHECKING });

      assert.strictEqual(updated.type, AccountType.CHECKING);
      assert.strictEqual(ledgerService.getAccountById(acc.id).type, AccountType.CHECKING);
    });

    it('3. reject editing account balance directly', () => {
      const acc = ledgerService.createAccount({ name: 'Main Account', type: AccountType.SAVINGS, initialBalancePaise: 100000 });
      assert.throws(() => {
        ledgerService.updateAccount(acc.id, { balancePaise: 9999999 } as any);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Account balance cannot be edited directly/);
        return true;
      });
      // Invariant: Balance unchanged
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 100000);
    });

    it('4. delete account with no transactions succeeds', () => {
      const acc = ledgerService.createAccount({ name: 'Unused Account', type: AccountType.CASH_WALLET, initialBalancePaise: 0 });
      const res = ledgerService.deleteAccount(acc.id);

      assert.strictEqual(res, true);
      assert.strictEqual(ledgerService.getAccounts().some(a => a.id === acc.id), false);
      assert.throws(() => ledgerService.getAccountById(acc.id), NotFoundError);
    });

    it('5. reject deleting account with transaction history', () => {
      const acc = ledgerService.createAccount({ name: 'Active Account', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.INCOME,
        amountPaise: 50000,
        date: '2026-09-01',
        description: 'Initial Deposit'
      });

      assert.throws(() => {
        ledgerService.deleteAccount(acc.id);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cannot delete account .* with existing transaction history/);
        return true;
      });

      // Account still exists
      assert.ok(ledgerService.getAccountById(acc.id));
    });

    it('6. account edit reflects in account queries', () => {
      const acc = ledgerService.createAccount({ name: 'Old Name', type: AccountType.SAVINGS, currency: 'INR' });
      ledgerService.updateAccount(acc.id, { name: 'Renamed Account', currency: 'USD' });

      const fromFindAll = ledgerService.getAccounts().find(a => a.id === acc.id);
      const fromFindById = ledgerService.getAccountById(acc.id);

      assert.strictEqual(fromFindAll?.name, 'Renamed Account');
      assert.strictEqual(fromFindAll?.currency, 'USD');
      assert.strictEqual(fromFindById.name, 'Renamed Account');
      assert.strictEqual(fromFindById.currency, 'USD');
    });
  });

  describe('2. Transactions: Edit & Delete / Void with Atomic Reversal', () => {
    it('7. edit transaction amount updates account balance correctly', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 }); // ₹10,000
      const rentCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Rent')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 200000, // ₹2,000
        date: '2026-09-02',
        description: 'Rent',
        categoryId: rentCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 800000); // ₹8,000

      // Edit amount to ₹3,000 (300,000 paise)
      const updated = ledgerService.updateTransaction(tx.id, { amountPaise: 300000 });
      assert.strictEqual(updated.amountPaise, 300000);
      // Balance becomes 10,000 - 3,000 = ₹7,000 (700,000 paise)
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 700000);
    });

    it('8. edit transaction from expense to income reverses expense and applies income', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 500000 }); // ₹5,000
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const salaryCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 200000, // ₹2,000
        date: '2026-09-02',
        description: 'Dining',
        categoryId: foodCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 300000); // ₹3,000

      // Change from EXPENSE ₹2,000 to INCOME ₹2,000
      ledgerService.updateTransaction(tx.id, {
        type: TransactionType.INCOME,
        amountPaise: 200000,
        categoryId: salaryCat.id
      });

      // Reversal (+₹2,000 -> ₹5,000) + Income (+₹2,000) = ₹7,000 (700,000 paise)
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 700000);
    });

    it('9. edit transaction category updates category summaries', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 });
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const shoppingCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Shopping')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 100000, // ₹1,000
        date: '2026-09-05',
        description: 'Mall purchases',
        categoryId: foodCat.id
      });

      let cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === foodCat.id)?.totalAmountPaise, 100000);
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === shoppingCat.id), undefined);

      // Edit category to Shopping
      ledgerService.updateTransaction(tx.id, { categoryId: shoppingCat.id });

      cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === foodCat.id), undefined);
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === shoppingCat.id)?.totalAmountPaise, 100000);
    });

    it('10. edit transfer destination account updates old and new destination balances', () => {
      const accA = ledgerService.createAccount({ name: 'A', type: AccountType.SAVINGS, initialBalancePaise: 1000000 }); // ₹10,000
      const accB = ledgerService.createAccount({ name: 'B', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const accC = ledgerService.createAccount({ name: 'C', type: AccountType.SAVINGS, initialBalancePaise: 0 });

      const tx = ledgerService.recordTransaction({
        accountId: accA.id,
        toAccountId: accB.id,
        type: TransactionType.TRANSFER,
        amountPaise: 300000, // ₹3,000
        date: '2026-09-05',
        description: 'Transfer A->B'
      });

      assert.strictEqual(ledgerService.getAccountById(accA.id).balancePaise, 700000);
      assert.strictEqual(ledgerService.getAccountById(accB.id).balancePaise, 300000);
      assert.strictEqual(ledgerService.getAccountById(accC.id).balancePaise, 0);

      // Edit transfer to point to accC instead of accB
      ledgerService.updateTransaction(tx.id, { toAccountId: accC.id });

      assert.strictEqual(ledgerService.getAccountById(accA.id).balancePaise, 700000);
      assert.strictEqual(ledgerService.getAccountById(accB.id).balancePaise, 0); // Reversal: B debited back
      assert.strictEqual(ledgerService.getAccountById(accC.id).balancePaise, 300000); // New dest: C credited
    });

    it('11. edit transaction respects insufficient funds check', () => {
      const acc = ledgerService.createAccount({ name: 'Checking', type: AccountType.CHECKING, initialBalancePaise: 150000 }); // ₹1,500
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000, // ₹500
        date: '2026-09-01',
        description: 'Lunch',
        categoryId: foodCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 100000);

      // Edit expense to ₹2,000 (available post-reversal is ₹1,500)
      assert.throws(() => {
        ledgerService.updateTransaction(tx.id, { amountPaise: 200000 });
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        assert.strictEqual(err.availableBalancePaise, 150000);
        assert.strictEqual(err.attemptedAmountPaise, 200000);
        assert.strictEqual(err.shortfallPaise, 50000);
        return true;
      });
    });

    it('12. failed transaction edit rolls back all balances to pre-edit state', () => {
      const acc = ledgerService.createAccount({ name: 'Checking', type: AccountType.CHECKING, initialBalancePaise: 150000 });
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000,
        date: '2026-09-01',
        description: 'Lunch',
        categoryId: foodCat.id
      });
      const preEditBalance = ledgerService.getAccountById(acc.id).balancePaise; // 100000

      assert.throws(() => {
        ledgerService.updateTransaction(tx.id, { amountPaise: 200000 });
      }, InsufficientFundsError);

      // Invariant: Balance preserved at ₹1,000
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, preEditBalance);
      // Stored transaction preserved at ₹500
      const stored = ledgerService.getTransactions().find(t => t.id === tx.id)!;
      assert.strictEqual(stored.amountPaise, 50000);
    });

    it('13. delete expense transaction restores account balance', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 }); // ₹10,000
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 300000, // ₹3,000
        date: '2026-09-02',
        description: 'Dining',
        categoryId: foodCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 700000);

      const res = ledgerService.deleteTransaction(tx.id);
      assert.strictEqual(res, true);
      // Balance restored to ₹10,000
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 1000000);
      // Transaction removed
      assert.strictEqual(ledgerService.getTransactions().some(t => t.id === tx.id), false);
    });

    it('14. delete income transaction reduces account balance', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const salaryCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.INCOME,
        amountPaise: 500000, // ₹5,000
        date: '2026-09-01',
        description: 'Bonus',
        categoryId: salaryCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 500000);

      ledgerService.deleteTransaction(tx.id);
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 0);
    });

    it('15. reject delete income transaction if it causes negative balance on standard account', () => {
      const acc = ledgerService.createAccount({ name: 'Checking', type: AccountType.CHECKING, initialBalancePaise: 0 });
      const salaryCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const incomeTx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.INCOME,
        amountPaise: 500000, // ₹5,000
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCat.id
      });

      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 400000, // ₹4,000
        date: '2026-09-02',
        description: 'Groceries',
        categoryId: foodCat.id
      });
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 100000); // ₹1,000

      // Attempting to delete ₹5,000 income would cause balance -₹4,000
      assert.throws(() => {
        ledgerService.deleteTransaction(incomeTx.id);
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        assert.strictEqual(err.availableBalancePaise, 100000);
        assert.strictEqual(err.attemptedAmountPaise, 500000);
        assert.strictEqual(err.shortfallPaise, 400000);
        return true;
      });

      // Invariants preserved
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 100000);
      assert.ok(ledgerService.getTransactions().some(t => t.id === incomeTx.id));
    });

    it('16. delete transfer reverses both source and destination balances', () => {
      const src = ledgerService.createAccount({ name: 'Source', type: AccountType.SAVINGS, initialBalancePaise: 1000000 }); // ₹10,000
      const dest = ledgerService.createAccount({ name: 'Dest', type: AccountType.SAVINGS, initialBalancePaise: 200000 }); // ₹2,000

      const tx = ledgerService.recordTransaction({
        accountId: src.id,
        toAccountId: dest.id,
        type: TransactionType.TRANSFER,
        amountPaise: 400000, // ₹4,000
        date: '2026-09-05',
        description: 'Transfer'
      });

      assert.strictEqual(ledgerService.getAccountById(src.id).balancePaise, 600000);
      assert.strictEqual(ledgerService.getAccountById(dest.id).balancePaise, 600000);

      ledgerService.deleteTransaction(tx.id);

      assert.strictEqual(ledgerService.getAccountById(src.id).balancePaise, 1000000);
      assert.strictEqual(ledgerService.getAccountById(dest.id).balancePaise, 200000);
      assert.strictEqual(ledgerService.getTransactions().some(t => t.id === tx.id), false);
    });

    it('17. reject delete transfer if destination has insufficient balance to reverse', () => {
      const src = ledgerService.createAccount({ name: 'HDFC', type: AccountType.SAVINGS, initialBalancePaise: 1000000 });
      const dest = ledgerService.createAccount({ name: 'Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 0 });
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const transferTx = ledgerService.recordTransaction({
        accountId: src.id,
        toAccountId: dest.id,
        type: TransactionType.TRANSFER,
        amountPaise: 400000, // ₹4,000
        date: '2026-09-01',
        description: 'ATM Withdrawal'
      });

      ledgerService.recordTransaction({
        accountId: dest.id,
        type: TransactionType.EXPENSE,
        amountPaise: 300000, // ₹3,000
        date: '2026-09-02',
        description: 'Cash Dinner',
        categoryId: foodCat.id
      });

      assert.strictEqual(ledgerService.getAccountById(dest.id).balancePaise, 100000); // ₹1,000 left

      // Attempting to delete transfer requires debiting ₹4,000 from dest, but dest only has ₹1,000
      assert.throws(() => {
        ledgerService.deleteTransaction(transferTx.id);
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        assert.strictEqual(err.availableBalancePaise, 100000);
        assert.strictEqual(err.attemptedAmountPaise, 400000);
        assert.strictEqual(err.shortfallPaise, 300000);
        return true;
      });

      // Invariants preserved
      assert.strictEqual(ledgerService.getAccountById(src.id).balancePaise, 600000);
      assert.strictEqual(ledgerService.getAccountById(dest.id).balancePaise, 100000);
      assert.ok(ledgerService.getTransactions().some(t => t.id === transferTx.id));
    });
  });

  describe('3. Categories: Edit & Safe Deletion', () => {
    it('18. edit category name', () => {
      const cat = ledgerService.createCategory({ name: 'Dining', type: CategoryType.EXPENSE });
      const updated = ledgerService.updateCategory(cat.id, { name: 'Fine Dining & Takeout' });

      assert.strictEqual(updated.name, 'Fine Dining & Takeout');
      assert.strictEqual(ledgerService.getCategoryById(cat.id).name, 'Fine Dining & Takeout');
    });

    it('19. edit category parent with cycle check', () => {
      const catA = ledgerService.createCategory({ name: 'A', type: CategoryType.EXPENSE });
      const catB = ledgerService.createCategory({ name: 'B', type: CategoryType.EXPENSE, parentId: catA.id });
      const catC = ledgerService.createCategory({ name: 'C', type: CategoryType.EXPENSE, parentId: catB.id });

      // Setting Cat A's parent to Cat C creates cycle A -> B -> C -> A
      assert.throws(() => {
        ledgerService.updateCategory(catA.id, { parentId: catC.id });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cycle detected/);
        return true;
      });

      // Hierarchy unchanged
      assert.strictEqual(ledgerService.getCategoryById(catA.id).parentId, undefined);
      assert.strictEqual(ledgerService.getCategoryById(catB.id).parentId, catA.id);
      assert.strictEqual(ledgerService.getCategoryById(catC.id).parentId, catB.id);
    });

    it('20. reject editing category type when transactions exist', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 500000 });
      const rentCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Rent')!;

      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 100000,
        date: '2026-09-02',
        description: 'September Rent',
        categoryId: rentCat.id
      });

      // Attempt to change Rent from EXPENSE to INCOME
      assert.throws(() => {
        ledgerService.updateCategory(rentCat.id, { type: CategoryType.INCOME });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cannot change type of category .* referenced by .* transaction/);
        return true;
      });

      assert.strictEqual(ledgerService.getCategoryById(rentCat.id).type, CategoryType.EXPENSE);
    });

    it('21. allow editing category type when no transactions exist', () => {
      const cat = ledgerService.createCategory({ name: 'Misc Pool', type: CategoryType.EXPENSE });
      const updated = ledgerService.updateCategory(cat.id, { type: CategoryType.INCOME });

      assert.strictEqual(updated.type, CategoryType.INCOME);
      assert.strictEqual(ledgerService.getCategoryById(cat.id).type, CategoryType.INCOME);
    });

    it('22. delete category with no references succeeds', () => {
      const cat = ledgerService.createCategory({ name: 'Temporary Tag', type: CategoryType.EXPENSE });
      const res = ledgerService.deleteCategory(cat.id);

      assert.strictEqual(res, true);
      assert.strictEqual(ledgerService.getCategories().some(c => c.id === cat.id), false);
      assert.throws(() => ledgerService.getCategoryById(cat.id), NotFoundError);
    });

    it('23. reject deleting category referenced by transactions', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 500000 });
      const cat = ledgerService.createCategory({ name: 'Gym', type: CategoryType.EXPENSE });

      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 100000,
        date: '2026-09-02',
        description: 'Gym membership',
        categoryId: cat.id
      });

      assert.throws(() => {
        ledgerService.deleteCategory(cat.id);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cannot delete category .* referenced by .* transaction/);
        return true;
      });

      assert.ok(ledgerService.getCategoryById(cat.id));
    });

    it('24. reject deleting category referenced by budgets', () => {
      const acc = ledgerService.createAccount({ name: 'Budget Savings', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const salCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;
      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.INCOME,
        amountPaise: 10000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salCat.id
      });
      const cat = ledgerService.createCategory({ name: 'Streaming', type: CategoryType.EXPENSE });
      ledgerService.createBudget({
        categoryId: cat.id,
        month: '2026-09',
        amountPaise: 100000
      });

      assert.throws(() => {
        ledgerService.deleteCategory(cat.id);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /Cannot delete category .* referenced by .* budget/);
        return true;
      });

      assert.ok(ledgerService.getCategoryById(cat.id));
    });
  });

  describe('4. Budgets: Edit & Deletion Envelopes', () => {
    const setupBudgetIncome = () => {
      const incAcc = ledgerService.createAccount({ name: 'Budget Income ' + Date.now() + Math.random(), type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const salCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;
      ledgerService.recordTransaction({
        accountId: incAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 10000000, // ₹100,000
        date: '2026-09-01',
        description: 'September Base Income',
        categoryId: salCat.id
      });
      ledgerService.recordTransaction({
        accountId: incAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 10000000, // ₹100,000
        date: '2026-10-01',
        description: 'October Base Income',
        categoryId: salCat.id
      });
    };

    it('25. edit budget amount updates budget progress', () => {
      setupBudgetIncome();
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 });
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1000000 // ₹10,000
      });

      ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 400000, // ₹4,000
        date: '2026-09-05',
        description: 'Food',
        categoryId: foodCat.id
      });

      let prog = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.id === budget.id)!;
      assert.strictEqual(prog.budgetedPaise, 1000000);
      assert.strictEqual(prog.actualSpentPaise, 400000);
      assert.strictEqual(prog.remainingPaise, 600000);
      assert.strictEqual(prog.utilizationPercentage, 40);

      // Update budget amount to ₹20,000 (2,000,000 paise)
      ledgerService.updateBudget(budget.id, { amountPaise: 2000000 });

      prog = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.id === budget.id)!;
      assert.strictEqual(prog.budgetedPaise, 2000000);
      assert.strictEqual(prog.actualSpentPaise, 400000);
      assert.strictEqual(prog.remainingPaise, 1600000);
      assert.strictEqual(prog.utilizationPercentage, 20);
    });

    it('26. edit budget month', () => {
      setupBudgetIncome();
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1000000
      });

      ledgerService.updateBudget(budget.id, { month: '2026-10' });

      assert.strictEqual(ledgerService.getBudgetProgress('2026-09').length, 0);
      const octProg = ledgerService.getBudgetProgress('2026-10');
      assert.strictEqual(octProg.length, 1);
      assert.strictEqual(octProg[0].budget.id, budget.id);
    });

    it('27. edit budget category', () => {
      setupBudgetIncome();
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const shoppingCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Shopping')!;

      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1000000
      });

      ledgerService.updateBudget(budget.id, { categoryId: shoppingCat.id });

      const prog = ledgerService.getBudgetProgress('2026-09')[0];
      assert.strictEqual(prog.budget.categoryId, shoppingCat.id);
      assert.strictEqual(prog.categoryName, 'Shopping');
    });

    it('28. delete budget removes envelope only', () => {
      setupBudgetIncome();
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1000000
      });

      const res = ledgerService.deleteBudget(budget.id);
      assert.strictEqual(res, true);
      assert.strictEqual(ledgerService.getBudgets('2026-09').length, 0);
    });

    it('29. delete budget does not delete transactions', () => {
      setupBudgetIncome();
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 });
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1000000
      });

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 300000,
        date: '2026-09-05',
        description: 'Dining',
        categoryId: foodCat.id
      });

      ledgerService.deleteBudget(budget.id);

      // Transaction strictly preserved
      assert.ok(ledgerService.getTransactions().some(t => t.id === tx.id));
    });

    it('30. delete budget does not mutate account balance', () => {
      setupBudgetIncome();
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 5000000 }); // ₹50,000
      const rentCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Rent')!;

      const budget = ledgerService.createBudget({
        categoryId: rentCat.id,
        month: '2026-09',
        amountPaise: 2000000
      });

      const initialBal = ledgerService.getAccountById(acc.id).balancePaise;
      ledgerService.deleteBudget(budget.id);
      const finalBal = ledgerService.getAccountById(acc.id).balancePaise;

      // Balance unchanged
      assert.strictEqual(finalBal, initialBal);
    });

    it('31. cash flow reflects transaction edits immediately', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 0 });
      const salaryCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000, // ₹50,000
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCat.id
      });

      let cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cf.grossIncomePaise, 5000000);
      assert.strictEqual(cf.netCashFlowPaise, 5000000);

      // Edit income to ₹60,000
      ledgerService.updateTransaction(tx.id, { amountPaise: 6000000 });

      cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cf.grossIncomePaise, 6000000);
      assert.strictEqual(cf.netCashFlowPaise, 6000000);
    });

    it('32. category summary reflects transaction deletes immediately', () => {
      const acc = ledgerService.createAccount({ name: 'Savings', type: AccountType.SAVINGS, initialBalancePaise: 1000000 });
      const groceriesCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Groceries')!;

      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 500000, // ₹5,000
        date: '2026-09-05',
        description: 'Weekly grocery cart',
        categoryId: groceriesCat.id
      });

      let cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === groceriesCat.id)?.totalAmountPaise, 500000);

      // Delete transaction
      ledgerService.deleteTransaction(tx.id);

      cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === groceriesCat.id), undefined);
      assert.strictEqual(cs.totalExpensePaise, 0);
    });

    it('33. budget progress items expose top-level id, categoryId, and month for direct editing', () => {
      setupBudgetIncome();
      const shoppingCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Shopping')!;
      const createdBudget = ledgerService.createBudget({
        categoryId: shoppingCat.id,
        month: '2026-09',
        amountPaise: 2000000 // ₹20,000
      });

      const progressList = ledgerService.getBudgetProgress('2026-09');
      const item = progressList.find(p => p.id === createdBudget.id);

      assert.ok(item, 'Budget progress item should be found by top-level id');
      assert.strictEqual(item.id, createdBudget.id);
      assert.strictEqual(item.categoryId, shoppingCat.id);
      assert.strictEqual(item.month, '2026-09');
      assert.strictEqual(item.budget.id, createdBudget.id);
      assert.strictEqual(item.budgetedPaise, 2000000);
    });

    it('34. updating budget via progress id succeeds and reflects in subsequent progress query', () => {
      setupBudgetIncome();
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      const budget = ledgerService.createBudget({
        categoryId: foodCat.id,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      // Query progress list as dashboard does
      const progressList = ledgerService.getBudgetProgress('2026-09');
      const target = progressList.find(p => p.id === budget.id)!;
      assert.ok(target);

      // Perform update using the top-level id
      const updated = ledgerService.updateBudget(target.id, {
        amountPaise: 2500000 // ₹25,000
      });

      assert.strictEqual(updated.id, budget.id);
      assert.strictEqual(updated.amountPaise, 2500000);

      // Verify subsequent progress query reflects the update
      const updatedProgress = ledgerService.getBudgetProgress('2026-09').find(p => p.id === budget.id)!;
      assert.strictEqual(updatedProgress.budgetedPaise, 2500000);
      assert.strictEqual(updatedProgress.remainingPaise, 2500000);

      // Verify non-existent ID throws NotFoundError
      assert.throws(
        () => ledgerService.updateBudget('bdg_non_existent', { amountPaise: 3000000 }),
        (err: any) => err instanceof NotFoundError
      );
    });
  });

  describe('5. Hard Budget Affordability & Capacity Rule', () => {
    let savingsAcc: any;
    let checkingAcc: any;
    let walletAcc: any;
    let creditCardAcc: any;
    let salaryCategory: any;
    let shoppingCategory: any;
    let diningCategory: any;

    beforeEach(() => {
      salaryCategory = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;
      shoppingCategory = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Shopping')!;
      diningCategory = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
      savingsAcc = ledgerService.createAccount({ name: 'Primary Savings', type: AccountType.SAVINGS, initialBalancePaise: 0 });
    });

    it('1. budget <= monthly operating income AND <= available cash is allowed', () => {
      // Income: ₹50,000 in 2026-09
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });
      // Cash is now ₹50,000. Income is ₹50,000.
      const budget = ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 3000000 // ₹30,000
      });

      assert.ok(budget.id);
      assert.strictEqual(budget.amountPaise, 3000000);

      const cap = ledgerService.getBudgetCapacity('2026-09');
      assert.strictEqual(cap.monthlyIncomePaise, 5000000);
      assert.strictEqual(cap.availableCashPaise, 5000000);
      assert.strictEqual(cap.alreadyPlannedPaise, 3000000);
      assert.strictEqual(cap.maximumAllowedPaise, 5000000);
      assert.strictEqual(cap.remainingCapacityPaise, 2000000);
    });

    it('2. budget > monthly operating income fails with MONTHLY_INCOME reason', () => {
      // Income: ₹30,000 in 2026-09
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 3000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });
      // Extra cash in account: total cash = ₹60,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 3000000,
        date: '2026-08-15', // August income increases current cash balance to ₹60,000, but Sep income is only ₹30,000
        description: 'August Old Income',
        categoryId: salaryCategory.id
      });

      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: shoppingCategory.id,
          month: '2026-09',
          amountPaise: 3500000 // ₹35,000 > ₹30,000 Sep income
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.code, 'BUDGET_CAPACITY_EXCEEDED');
        assert.deepStrictEqual(err.details.reasons, ['MONTHLY_INCOME']);
        assert.strictEqual(err.details.monthlyIncomePaise, 3000000);
        assert.strictEqual(err.details.availableCashPaise, 6000000);
        assert.strictEqual(err.details.maximumAllowedPaise, 3000000);
        assert.strictEqual(err.details.shortfallPaise, 500000);
        return true;
      });
    });

    it('3. budget > available cash fails with AVAILABLE_CASH reason', () => {
      // Income: ₹50,000 in 2026-09
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });
      // But spend ₹25,000 so available cash is only ₹25,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 2500000,
        date: '2026-09-02',
        description: 'Bill Payment',
        categoryId: shoppingCategory.id
      });

      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: shoppingCategory.id,
          month: '2026-09',
          amountPaise: 3000000 // ₹30,000 > ₹25,000 cash
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.code, 'BUDGET_CAPACITY_EXCEEDED');
        assert.deepStrictEqual(err.details.reasons, ['AVAILABLE_CASH']);
        assert.strictEqual(err.details.monthlyIncomePaise, 5000000);
        assert.strictEqual(err.details.availableCashPaise, 2500000);
        assert.strictEqual(err.details.maximumAllowedPaise, 2500000);
        assert.strictEqual(err.details.shortfallPaise, 500000);
        return true;
      });
    });

    it('4. budget > both constraints fails with both reasons', () => {
      // Income: ₹20,000 in Sep. Cash is ₹20,000.
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 2000000,
        date: '2026-09-01',
        description: 'Part-time Income',
        categoryId: salaryCategory.id
      });

      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: shoppingCategory.id,
          month: '2026-09',
          amountPaise: 3000000 // ₹30,000 exceeds both income (₹20,000) and cash (₹20,000)
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.code, 'BUDGET_CAPACITY_EXCEEDED');
        assert.ok(err.details.reasons.includes('MONTHLY_INCOME'));
        assert.ok(err.details.reasons.includes('AVAILABLE_CASH'));
        assert.strictEqual(err.details.reasons.length, 2);
        assert.strictEqual(err.details.shortfallPaise, 1000000);
        return true;
      });
    });

    it('5. editing budget correctly subtracts old budget amount before calculating new total (no double counting)', () => {
      // Income: ₹50,000, Cash: ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });

      const b1 = ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 3000000 // ₹30,000
      });

      // If old budget was not subtracted, ₹30,000 + ₹40,000 = ₹70,000 would exceed ₹50,000!
      // But new total is (30,000 - 30,000 + 40,000) = ₹40,000 <= ₹50,000 -> must succeed!
      const updated = ledgerService.updateBudget(b1.id, {
        amountPaise: 4000000 // ₹40,000
      });

      assert.strictEqual(updated.id, b1.id);
      assert.strictEqual(updated.amountPaise, 4000000);
      assert.strictEqual(ledgerService.getBudgetCapacity('2026-09').alreadyPlannedPaise, 4000000);
      assert.strictEqual(ledgerService.getBudgetCapacity('2026-09').remainingCapacityPaise, 1000000);
    });

    it('6. editing budget downward succeeds and increases remaining capacity', () => {
      // Income: ₹50,000, Cash: ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });

      const b1 = ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 4000000 // ₹40,000
      });

      const updated = ledgerService.updateBudget(b1.id, { amountPaise: 2000000 });
      assert.strictEqual(updated.amountPaise, 2000000);

      const cap = ledgerService.getBudgetCapacity('2026-09');
      assert.strictEqual(cap.alreadyPlannedPaise, 2000000);
      assert.strictEqual(cap.remainingCapacityPaise, 3000000);
    });

    it('7. editing budget upward fails when exceeding either constraint and leaves budget intact', () => {
      // Income: ₹50,000, Cash: ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });

      const b1 = ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 3000000 // ₹30,000
      });
      const b2 = ledgerService.createBudget({
        categoryId: diningCategory.id,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000. Total planned = ₹45,000.
      });

      // Attempt to edit b2 from ₹15,000 to ₹25,000 -> New total = ₹30,000 + ₹25,000 = ₹55,000 > ₹50,000
      assert.throws(() => {
        ledgerService.updateBudget(b2.id, { amountPaise: 2500000 });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.details.existingBudgetedPaise, 3000000); // Other budgets
        assert.strictEqual(err.details.proposedBudgetPaise, 2500000);
        assert.strictEqual(err.details.totalPlannedBudgetPaise, 5500000);
        assert.strictEqual(err.details.maximumAllowedPaise, 5000000);
        assert.strictEqual(err.details.shortfallPaise, 500000);
        return true;
      });

      // Budget b2 remains unchanged at ₹15,000
      const preserved = ledgerService.getBudgets('2026-09').find(b => b.id === b2.id)!;
      assert.strictEqual(preserved.amountPaise, 1500000);
    });

    it('8. multiple budgets aggregate correctly toward total capacity', () => {
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000, // ₹50,000
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-09', amountPaise: 2000000 });
      ledgerService.createBudget({ categoryId: diningCategory.id, month: '2026-09', amountPaise: 2000000 });

      // Total planned is ₹40,000. Next budget of ₹15,000 would exceed limit (total ₹55,000 > ₹50,000)
      const otherCat = ledgerService.createCategory({ name: 'Entertainment', type: CategoryType.EXPENSE });
      assert.throws(() => {
        ledgerService.createBudget({ categoryId: otherCat.id, month: '2026-09', amountPaise: 1500000 });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.details.totalPlannedBudgetPaise, 5500000);
        return true;
      });
    });

    it('9. different months have independent income capacities', () => {
      // September Income: ₹50,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'September Salary',
        categoryId: salaryCategory.id
      });
      // October Income: ₹80,000
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 8000000,
        date: '2026-10-01',
        description: 'October Salary',
        categoryId: salaryCategory.id
      });

      // Total cash is now ₹130,000.
      // September budget of ₹45,000:
      ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-09', amountPaise: 4500000 });

      // October budget of ₹70,000 is allowed because Oct income = ₹80,000 and total cash = ₹130,000
      const octBudget = ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-10', amountPaise: 7000000 });
      assert.ok(octBudget.id);

      // But September budget cannot take another ₹10,000 because Sep income is capped at ₹50,000
      assert.throws(() => {
        ledgerService.createBudget({ categoryId: diningCategory.id, month: '2026-09', amountPaise: 1000000 });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.deepStrictEqual(err.details.reasons, ['MONTHLY_INCOME']);
        return true;
      });
    });

    it('10. CREDIT_CARD balance is strictly NOT counted as available cash', () => {
      creditCardAcc = ledgerService.createAccount({ name: 'HDFC Credit Card', type: AccountType.CREDIT_CARD, initialBalancePaise: 10000000 }); // ₹100,000 limit/balance
      // Monthly income: ₹50,000
      ledgerService.recordTransaction({
        accountId: creditCardAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Income in CC',
        categoryId: salaryCategory.id
      });

      // Savings account balance is 0. Available cash across SAVINGS, CHECKING, CASH_WALLET is 0!
      assert.strictEqual(ledgerService.getAvailableCashPaise(), 0);

      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: shoppingCategory.id,
          month: '2026-09',
          amountPaise: 1000000 // ₹10,000
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.deepStrictEqual(err.details.reasons, ['AVAILABLE_CASH']);
        assert.strictEqual(err.details.availableCashPaise, 0);
        return true;
      });
    });

    it('11. SAVINGS balance is counted as available cash', () => {
      const sav = ledgerService.createAccount({ name: 'HDFC Savings', type: AccountType.SAVINGS, initialBalancePaise: 5000000 }); // ₹50,000
      ledgerService.recordTransaction({
        accountId: sav.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      assert.ok(ledgerService.getAvailableCashPaise() >= 5000000);
      const b = ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-09', amountPaise: 5000000 });
      assert.ok(b.id);
    });

    it('12. CHECKING balance is counted as available cash', () => {
      const chk = ledgerService.createAccount({ name: 'ICICI Checking', type: AccountType.CHECKING, initialBalancePaise: 5000000 }); // ₹50,000
      ledgerService.recordTransaction({
        accountId: chk.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      assert.ok(ledgerService.getAvailableCashPaise() >= 5000000);
      const b = ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-09', amountPaise: 5000000 });
      assert.ok(b.id);
    });

    it('13. CASH_WALLET balance is counted as available cash', () => {
      const wlt = ledgerService.createAccount({ name: 'Physical Cash Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 5000000 }); // ₹50,000
      ledgerService.recordTransaction({
        accountId: wlt.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      assert.ok(ledgerService.getAvailableCashPaise() >= 5000000);
      const b = ledgerService.createBudget({ categoryId: shoppingCategory.id, month: '2026-09', amountPaise: 5000000 });
      assert.ok(b.id);
    });

    it('14. zero income and zero cash allows no positive budget', () => {
      assert.strictEqual(ledgerService.getAvailableCashPaise(), 0);
      assert.strictEqual(ledgerService.getMonthlyOperatingIncomePaise('2026-09'), 0);

      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: shoppingCategory.id,
          month: '2026-09',
          amountPaise: 100 // 1 rupee
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.details.maximumAllowedPaise, 0);
        return true;
      });
    });

    it('15. exact limit: budget equal to income and cash is allowed, but +1 paisa fails', () => {
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000, // ₹50,000
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      // Exactly equal
      const b = ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 5000000
      });
      assert.strictEqual(b.amountPaise, 5000000);

      // Now remaining capacity is 0. Creating 1 paisa more fails:
      assert.throws(() => {
        ledgerService.createBudget({
          categoryId: diningCategory.id,
          month: '2026-09',
          amountPaise: 1
        });
      }, (err: any) => {
        assert.ok(err instanceof BudgetCapacityExceededError);
        assert.strictEqual(err.details.shortfallPaise, 1);
        return true;
      });
    });

    it('16. actual spending exceeding budget warns but does NOT block expense transactions', () => {
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000, // ₹50,000
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 1500000 // ₹15,000
      });

      // Expense 1: ₹15,000 (100% of budget)
      ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 1500000,
        date: '2026-09-05',
        description: 'First buy',
        categoryId: shoppingCategory.id
      });

      // Expense 2: ₹5,000 (total spent ₹20,000 / 133% of budget)
      const extraTx = ledgerService.recordTransaction({
        accountId: savingsAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 500000,
        date: '2026-09-10',
        description: 'Second buy',
        categoryId: shoppingCategory.id
      });

      // Invariant: Transaction succeeds, cash balance deducted (₹50,000 - ₹20,000 = ₹30,000)
      assert.ok(extraTx.id);
      assert.strictEqual(ledgerService.getAccountById(savingsAcc.id).balancePaise, 3000000);

      const progress = ledgerService.getBudgetProgress('2026-09').find(b => b.budget.categoryId === shoppingCategory.id)!;
      assert.strictEqual(progress.actualSpentPaise, 2000000);
      assert.strictEqual(progress.remainingPaise, -500000); // Deficit
      assert.strictEqual(progress.utilizationPercentage, 133.3);
    });

    it('17. insufficient account balance still strictly blocks transactions regardless of budget', () => {
      // Account has ₹5,000 balance
      const smallAcc = ledgerService.createAccount({ name: 'Small Savings', type: AccountType.SAVINGS, initialBalancePaise: 500000 });
      // Record income into a separate account to give budget capacity
      const bigAcc = ledgerService.createAccount({ name: 'Big Account', type: AccountType.CHECKING, initialBalancePaise: 5000000 });
      ledgerService.recordTransaction({
        accountId: bigAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 5000000,
        date: '2026-09-01',
        description: 'Salary',
        categoryId: salaryCategory.id
      });

      // Budget is ₹20,000
      ledgerService.createBudget({
        categoryId: shoppingCategory.id,
        month: '2026-09',
        amountPaise: 2000000
      });

      // Spending ₹6,000 from smallAcc (which only has ₹5,000) MUST fail with InsufficientFundsError
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: smallAcc.id,
          type: TransactionType.EXPENSE,
          amountPaise: 600000, // ₹6,000 > ₹5,000
          date: '2026-09-05',
          description: 'Shopping beyond balance',
          categoryId: shoppingCategory.id
        });
      }, (err: any) => {
        assert.ok(err instanceof InsufficientFundsError);
        return true;
      });
    });
  });
});

describe('Milestone 3 — Merchant Recognition Foundation', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let ledgerService: LedgerService;
  let checkingAcc: any;
  let foodCat: any;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults(); // Seeds Swiggy, Amazon, Uber, Zomato, Flipkart
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo, merchantRepo);

    checkingAcc = ledgerService.createAccount({
      name: 'HDFC Checking',
      type: AccountType.CHECKING,
      initialBalancePaise: 5000000 // ₹50,000
    });

    foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;
  });

  describe('1. Merchant Repository & CRUD Operations', () => {
    it('1. creates merchant with canonical name and default normalizedKey', () => {
      const m = ledgerService.createMerchant({ canonicalName: 'Starbucks Coffee' });
      assert.ok(m.id);
      assert.strictEqual(m.canonicalName, 'Starbucks Coffee');
      assert.strictEqual(m.normalizedKey, 'starbucks coffee');
      assert.strictEqual(m.aliases, undefined);
    });

    it('2. creates merchant with aliases and trims them', () => {
      const m = ledgerService.createMerchant({
        canonicalName: 'Netflix India',
        aliases: ['NFLX', 'Netflix.com']
      });
      assert.strictEqual(m.canonicalName, 'Netflix India');
      assert.deepStrictEqual(m.aliases, ['NFLX', 'Netflix.com']);
    });

    it('3. rejects creating merchant with empty canonical name', () => {
      assert.throws(() => {
        ledgerService.createMerchant({ canonicalName: '   ' });
      }, ValidationError);
    });

    it('4. rejects creating duplicate merchant canonical name', () => {
      assert.throws(() => {
        ledgerService.createMerchant({ canonicalName: 'Swiggy' }); // Already seeded
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /already exists/i);
        return true;
      });
    });

    it('5. rejects alias collision with existing canonical name or alias', () => {
      assert.throws(() => {
        ledgerService.createMerchant({ canonicalName: 'New Brand', aliases: ['Amazon'] });
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /collides with existing merchant/i);
        return true;
      });
    });

    it('6. updates merchant canonical name and recomputes normalizedKey', () => {
      const m = ledgerService.createMerchant({ canonicalName: 'BigBasket' });
      const updated = ledgerService.updateMerchant(m.id, { canonicalName: 'Big Basket Grocery' });
      assert.strictEqual(updated.canonicalName, 'Big Basket Grocery');
      assert.strictEqual(updated.normalizedKey, 'big basket grocery');
    });

    it('7. updates merchant aliases and prevents collisions', () => {
      const m = ledgerService.createMerchant({ canonicalName: 'Apple Store' });
      const updated = ledgerService.updateMerchant(m.id, { aliases: ['Apple.com', 'itunes'] });
      assert.deepStrictEqual(updated.aliases, ['Apple.com', 'itunes']);

      assert.throws(() => {
        ledgerService.updateMerchant(m.id, { aliases: ['Zomato'] });
      }, ValidationError);
    });

    it('8. finds merchants by id and lists all merchants', () => {
      const all = ledgerService.getMerchants();
      assert.ok(all.length >= 5); // 5 seeded
      const swiggy = all.find(m => m.canonicalName === 'Swiggy')!;
      const found = ledgerService.getMerchantById(swiggy.id);
      assert.strictEqual(found.id, swiggy.id);
    });

    it('8b. seeded default merchants configure logoKey and logoUrl properly', () => {
      const all = ledgerService.getMerchants();
      const swiggy = all.find(m => m.canonicalName === 'Swiggy')!;
      assert.strictEqual(swiggy.logoKey, 'swiggy');
      assert.strictEqual(swiggy.logoUrl, '/assets/merchants/swiggy.svg');

      const amazon = all.find(m => m.canonicalName === 'Amazon')!;
      assert.strictEqual(amazon.logoKey, 'amazon');
      assert.strictEqual(amazon.logoUrl, '/assets/merchants/amazon.svg');

      const uber = all.find(m => m.canonicalName === 'Uber')!;
      assert.strictEqual(uber.logoKey, 'uber');
      assert.strictEqual(uber.logoUrl, '/assets/merchants/uber.svg');

      const zomato = all.find(m => m.canonicalName === 'Zomato')!;
      assert.strictEqual(zomato.logoKey, 'zomato');
      assert.strictEqual(zomato.logoUrl, '/assets/merchants/zomato.svg');

      const flipkart = all.find(m => m.canonicalName === 'Flipkart')!;
      assert.strictEqual(flipkart.logoKey, 'flipkart');
      assert.strictEqual(flipkart.logoUrl, '/assets/merchants/flipkart.svg');
    });

    it('8c. supports creating and updating merchants with custom logoKey and logoUrl', () => {
      const created = ledgerService.createMerchant({
        canonicalName: 'Costco Wholesale',
        logoKey: 'costco',
        logoUrl: '/assets/merchants/costco.svg'
      });
      assert.strictEqual(created.logoKey, 'costco');
      assert.strictEqual(created.logoUrl, '/assets/merchants/costco.svg');

      const updated = ledgerService.updateMerchant(created.id, {
        logoUrl: '/assets/merchants/costco-v2.svg'
      });
      assert.strictEqual(updated.logoKey, 'costco');
      assert.strictEqual(updated.logoUrl, '/assets/merchants/costco-v2.svg');
    });
  });

  describe('2. Deterministic Normalizer & Recognition Engine', () => {
    it('9. recognizes exact canonical name', () => {
      const res = ledgerService.recognizeMerchant('Swiggy');
      assert.strictEqual(res.canonicalName, 'Swiggy');
      assert.ok(res.merchantId);
    });

    it('10. recognizes case-insensitive variations', () => {
      const resLower = ledgerService.recognizeMerchant('swiggy');
      assert.strictEqual(resLower.canonicalName, 'Swiggy');

      const resUpper = ledgerService.recognizeMerchant('AMAZON');
      assert.strictEqual(resUpper.canonicalName, 'Amazon');

      const resMixed = ledgerService.recognizeMerchant('uBeR');
      assert.strictEqual(resMixed.canonicalName, 'Uber');
    });

    it('11. recognizes descriptions with noise, ref codes, and punctuation', () => {
      const res1 = ledgerService.recognizeMerchant('Swiggy*12345');
      assert.strictEqual(res1.canonicalName, 'Swiggy');

      const res2 = ledgerService.recognizeMerchant('AMZN Mktp');
      assert.strictEqual(res2.canonicalName, 'Amazon');

      const res3 = ledgerService.recognizeMerchant('Amazon.in');
      assert.strictEqual(res3.canonicalName, 'Amazon');
    });

    it('12. recognizes descriptions with transaction stopwords and numbers', () => {
      const res1 = ledgerService.recognizeMerchant('SWIGGY ORDER 847392');
      assert.strictEqual(res1.canonicalName, 'Swiggy');

      const res2 = ledgerService.recognizeMerchant('SWIGGY INSTAMART');
      assert.strictEqual(res2.canonicalName, 'Swiggy');

      const res3 = ledgerService.recognizeMerchant('Uber India *Trip');
      assert.strictEqual(res3.canonicalName, 'Uber');
    });

    it('13. recognizes merchant via configured alias', () => {
      const res = ledgerService.recognizeMerchant('AMZN');
      assert.strictEqual(res.canonicalName, 'Amazon');
    });

    it('14. returns null/Unknown for unknown merchant descriptions', () => {
      const res1 = ledgerService.recognizeMerchant('MYSTERY_STORE_898492');
      assert.strictEqual(res1.merchantId, null);
      assert.strictEqual(res1.canonicalName, null);

      const res2 = ledgerService.recognizeMerchant('Corner Kirana Shop');
      assert.strictEqual(res2.merchantId, null);
      assert.strictEqual(res2.canonicalName, null);
    });

    it('15. returns null for empty or whitespace-only description', () => {
      assert.strictEqual(ledgerService.recognizeMerchant('').merchantId, null);
      assert.strictEqual(ledgerService.recognizeMerchant('   ').merchantId, null);
    });

    it('16. returns null when description matches multiple merchants (prefers Unknown over false positive)', () => {
      // If a description matches two merchants equally
      ledgerService.createMerchant({ canonicalName: 'Store Alpha', aliases: ['Market'] });
      ledgerService.createMerchant({ canonicalName: 'Store Beta', aliases: ['Market'] }); // collision prevented on creation!
      // But if raw description has tokens of both "Swiggy" and "Zomato":
      const ambiguous = ledgerService.recognizeMerchant('Swiggy Zomato combo food order');
      assert.strictEqual(ambiguous.merchantId, null);
      assert.strictEqual(ambiguous.canonicalName, null);
    });
  });

  describe('3. Transaction Creation with Recognition & Overrides', () => {
    it('17. automatically recognizes and links merchant when merchantId is omitted', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 45000,
        date: '2026-09-05',
        description: 'SWIGGY ORDER 847392',
        categoryId: foodCat.id
      });

      assert.ok(tx.merchantId);
      const swiggy = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
      assert.strictEqual(tx.merchantId, swiggy.id);
    });

    it('18. leaves merchantId undefined/unlinked when description is unknown and merchantId omitted', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 12000,
        date: '2026-09-06',
        description: 'Random Street Food Vendor',
        categoryId: foodCat.id
      });

      assert.strictEqual(tx.merchantId, undefined);
    });

    it('19. strictly respects explicit null merchantId without re-recognizing (even for Swiggy)', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 35000,
        date: '2026-09-06',
        description: 'SWIGGY ORDER 847392',
        categoryId: foodCat.id,
        merchantId: null // User explicitly wants NO merchant linked
      });

      assert.strictEqual(tx.merchantId, undefined);
    });

    it('20. strictly respects explicit valid merchantId without replacing via recognition', () => {
      const zomato = ledgerService.getMerchants().find(m => m.canonicalName === 'Zomato')!;
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 25000,
        date: '2026-09-07',
        description: 'SWIGGY ORDER 847392', // Description says Swiggy
        categoryId: foodCat.id,
        merchantId: zomato.id // User explicitly overrides to Zomato
      });

      assert.strictEqual(tx.merchantId, zomato.id);
    });

    it('21. throws NotFoundError when non-existent merchantId is explicitly provided', () => {
      assert.throws(() => {
        ledgerService.recordTransaction({
          accountId: checkingAcc.id,
          type: TransactionType.EXPENSE,
          amountPaise: 20000,
          date: '2026-09-07',
          description: 'Payment',
          categoryId: foodCat.id,
          merchantId: 'non_existent_id'
        });
      }, (err: any) => {
        assert.ok(err instanceof NotFoundError);
        assert.match(err.message, /merchant not found/i);
        return true;
      });
    });

    it('22. preserves original raw transaction description 100% verbatim', () => {
      const raw = '  SWIGGY ORDER #847392 *LUNCH*  ';
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 55000,
        date: '2026-09-08',
        description: raw,
        categoryId: foodCat.id
      });

      assert.strictEqual(tx.description, raw);
    });
  });

  describe('4. Transaction Updates & Override Semantics', () => {
    it('23. changing description with merchantId omitted re-runs recognition', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 40000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 123',
        categoryId: foodCat.id
      });
      const swiggy = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
      const uber = ledgerService.getMerchants().find(m => m.canonicalName === 'Uber')!;
      assert.strictEqual(tx.merchantId, swiggy.id);

      // Edit description to Uber
      const updated = ledgerService.updateTransaction(tx.id, {
        description: 'Uber India *Trip 999'
      });
      assert.strictEqual(updated.merchantId, uber.id);
    });

    it('24. changing description with explicit null clears merchant association', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 40000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 123',
        categoryId: foodCat.id
      });
      assert.ok(tx.merchantId);

      const updated = ledgerService.updateTransaction(tx.id, {
        merchantId: null
      });
      assert.strictEqual(updated.merchantId, undefined);
    });

    it('25. explicit merchantId update overrides existing merchant', () => {
      const swiggy = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
      const amazon = ledgerService.getMerchants().find(m => m.canonicalName === 'Amazon')!;

      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 10000,
        date: '2026-09-08',
        description: 'Swiggy 123',
        categoryId: foodCat.id
      });
      assert.strictEqual(tx.merchantId, swiggy.id);

      const updated = ledgerService.updateTransaction(tx.id, {
        merchantId: amazon.id
      });
      assert.strictEqual(updated.merchantId, amazon.id);
    });

    it('26. updating non-description fields preserves existing merchantId', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 30000,
        date: '2026-09-08',
        description: 'SWIGGY 456',
        categoryId: foodCat.id
      });
      const originalMerchantId = tx.merchantId;
      assert.ok(originalMerchantId);

      const updated = ledgerService.updateTransaction(tx.id, {
        amountPaise: 35000,
        notes: 'Added tip'
      });
      assert.strictEqual(updated.merchantId, originalMerchantId);
      assert.strictEqual(updated.amountPaise, 35000);
      assert.strictEqual(updated.notes, 'Added tip');
    });
  });

  describe('5. Invariants & Financial Safety Rules', () => {
    it('27. deleting a merchant referenced by any transaction is strictly rejected', () => {
      const swiggy = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
      ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 20000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 1',
        categoryId: foodCat.id
      });

      assert.throws(() => {
        ledgerService.deleteMerchant(swiggy.id);
      }, (err: any) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, /referenced by existing transactions/i);
        return true;
      });

      // Confirm merchant still exists
      assert.ok(ledgerService.getMerchantById(swiggy.id));
    });

    it('28. deleting an unreferenced merchant succeeds', () => {
      const m = ledgerService.createMerchant({ canonicalName: 'Temporary Vendor' });
      assert.ok(ledgerService.getMerchantById(m.id));

      const deleted = ledgerService.deleteMerchant(m.id);
      assert.strictEqual(deleted, true);

      assert.throws(() => {
        ledgerService.getMerchantById(m.id);
      }, NotFoundError);
    });

    it('29. merchant recognition is metadata only: amounts, balances, and cash flows are untouched', () => {
      const preBalance = ledgerService.getAccountById(checkingAcc.id).balancePaise;
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 150000, // ₹1,500
        date: '2026-09-09',
        description: 'SWIGGY ORDER 99999',
        categoryId: foodCat.id
      });

      // Balance reduced exactly by amountPaise
      assert.strictEqual(ledgerService.getAccountById(checkingAcc.id).balancePaise, preBalance - 150000);
      assert.strictEqual(tx.amountPaise, 150000);
      assert.strictEqual(tx.type, TransactionType.EXPENSE);
      assert.strictEqual(tx.date, '2026-09-09');

      // Cash flow
      const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cf.totalExpensesPaise, 150000);

      // Category summary
      const cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === foodCat.id)?.totalAmountPaise, 150000);
    });
  });
});

describe('Milestone 3.1 — Automatic Merchant → Category Mapping', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let ledgerService: LedgerService;
  let checkingAcc: any;
  let foodCat: any;
  let transportCat: any;
  let groceriesCat: any;
  let shoppingCat: any;
  let entertainmentCat: any;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository(); // Seeds standard categories
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults(); // Seeds Swiggy, Amazon, Uber, Zomato, Flipkart
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo, merchantRepo);

    checkingAcc = ledgerService.createAccount({
      name: 'HDFC Checking',
      type: AccountType.CHECKING,
      initialBalancePaise: 5000000 // ₹50,000
    });

    const expCats = ledgerService.getCategories(CategoryType.EXPENSE);
    foodCat = expCats.find(c => c.name === 'Food & Dining')!;
    transportCat = expCats.find(c => c.name === 'Transport')!;
    groceriesCat = expCats.find(c => c.name === 'Groceries')!;
    shoppingCat = expCats.find(c => c.name === 'Shopping')!;
    entertainmentCat = expCats.find(c => c.name === 'Entertainment')!;
  });

  describe('1. Deterministic Merchant → Category Rules', () => {
    it('1. Swiggy maps to Food & Dining', () => {
      const res = ledgerService.categorizeMerchant('SWIGGY ORDER 847392');
      assert.strictEqual(res.merchant, 'Swiggy');
      assert.strictEqual(res.category, 'Food & Dining');
      assert.strictEqual(res.categoryId, foodCat.id);
    });

    it('2. Zomato maps to Food & Dining', () => {
      const res = ledgerService.categorizeMerchant('ZOMATO ORDER #8372');
      assert.strictEqual(res.merchant, 'Zomato');
      assert.strictEqual(res.category, 'Food & Dining');
      assert.strictEqual(res.categoryId, foodCat.id);
    });

    it('3. Uber maps to Transport or Transportation', () => {
      const res = ledgerService.categorizeMerchant('UBER INDIA *TRIP 4444');
      assert.strictEqual(res.merchant, 'Uber');
      assert.strictEqual(res.category, 'Transport');
      assert.strictEqual(res.categoryId, transportCat.id);
    });

    it('4. FLIPKART GROCERY maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('FLIPKART GROCERY ORDER 123');
      assert.strictEqual(res.merchant, 'Flipkart');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('5. FLIPKART SUPERMARKET maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('FLIPKART SUPERMARKET 123');
      assert.strictEqual(res.merchant, 'Flipkart');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('6. FLIPKART FRESH maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('FLIPKART FRESH 123');
      assert.strictEqual(res.merchant, 'Flipkart');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('7. Generic FLIPKART maps to Shopping, strictly NOT Groceries', () => {
      const res = ledgerService.categorizeMerchant('FLIPKART');
      assert.strictEqual(res.merchant, 'Flipkart');
      assert.strictEqual(res.category, 'Shopping');
      assert.strictEqual(res.categoryId, shoppingCat.id);
      assert.notStrictEqual(res.category, 'Groceries');
    });

    it('8. FLIPKART MOBILE ORDER maps to Shopping, strictly NOT Groceries', () => {
      const res = ledgerService.categorizeMerchant('FLIPKART MOBILE ORDER 123');
      assert.strictEqual(res.merchant, 'Flipkart');
      assert.strictEqual(res.category, 'Shopping');
      assert.strictEqual(res.categoryId, shoppingCat.id);
      assert.notStrictEqual(res.category, 'Groceries');
    });

    it('9. AMAZON FRESH maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('AMAZON FRESH ORDER 123');
      assert.strictEqual(res.merchant, 'Amazon');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('10. AMAZON GROCERY maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('AMAZON GROCERY ORDER 123');
      assert.strictEqual(res.merchant, 'Amazon');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('11. AMAZON PANTRY maps to Groceries', () => {
      const res = ledgerService.categorizeMerchant('AMAZON PANTRY ORDER 123');
      assert.strictEqual(res.merchant, 'Amazon');
      assert.strictEqual(res.category, 'Groceries');
      assert.strictEqual(res.categoryId, groceriesCat.id);
    });

    it('12. Generic AMAZON and AMAZON LAPTOP map to Shopping, strictly NOT Groceries', () => {
      const res1 = ledgerService.categorizeMerchant('AMAZON');
      assert.strictEqual(res1.merchant, 'Amazon');
      assert.strictEqual(res1.category, 'Shopping');
      assert.notStrictEqual(res1.category, 'Groceries');

      const res2 = ledgerService.categorizeMerchant('AMAZON LAPTOP ORDER 123');
      assert.strictEqual(res2.merchant, 'Amazon');
      assert.strictEqual(res2.category, 'Shopping');
      assert.notStrictEqual(res2.category, 'Groceries');
    });

    it('13. Unknown merchant yields null category and null merchant', () => {
      const res = ledgerService.categorizeMerchant('MYSTERY STORE 999');
      assert.strictEqual(res.merchant, null);
      assert.strictEqual(res.merchantId, null);
      assert.strictEqual(res.category, null);
      assert.strictEqual(res.categoryId, null);
    });

    it('14. Missing target category yields null category', () => {
      // Map when Food & Dining doesn't exist in category list
      const customCats = categoryRepo.findAll().filter(c => c.name !== 'Food & Dining');
      const res = mapMerchantToCategory('Swiggy', 'Swiggy order', customCats);
      assert.strictEqual(res.categoryId, null);
      assert.strictEqual(res.categoryName, null);
    });
  });

  describe('2. Transaction Creation with Category Auto-Mapping', () => {
    it('15. expense without categoryId automatically gets mapped category', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 45000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 847392'
      });

      assert.strictEqual(tx.categoryId, foodCat.id);
      const swiggy = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
      assert.strictEqual(tx.merchantId, swiggy.id);
    });

    it('16. expense with explicit categoryId preserves user category (precedence #1)', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 847392',
        categoryId: entertainmentCat.id // User explicitly selects Entertainment
      });

      assert.strictEqual(tx.categoryId, entertainmentCat.id);
      assert.notStrictEqual(tx.categoryId, foodCat.id);
    });

    it('17. expense with explicit categoryId: null remains uncategorized', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 35000,
        date: '2026-09-08',
        description: 'SWIGGY ORDER 847392',
        categoryId: null // User explicitly requested uncategorized
      });

      assert.strictEqual(tx.categoryId, undefined);
    });

    it('18. raw description remains 100% byte-for-byte unchanged', () => {
      const raw = '   SWIGGY ORDER #847392   ';
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 40000,
        date: '2026-09-08',
        description: raw
      });

      assert.strictEqual(tx.description, raw);
      assert.strictEqual(tx.categoryId, foodCat.id);
    });
  });

  describe('3. Transaction Updates & Override Protection', () => {
    it('19. explicit category string update is preserved', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 30000,
        date: '2026-09-08',
        description: 'SWIGGY 123'
      });
      assert.strictEqual(tx.categoryId, foodCat.id);

      const updated = ledgerService.updateTransaction(tx.id, {
        categoryId: entertainmentCat.id
      });
      assert.strictEqual(updated.categoryId, entertainmentCat.id);
    });

    it('20. explicit category null update is preserved and clears category', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 30000,
        date: '2026-09-08',
        description: 'SWIGGY 123'
      });
      assert.strictEqual(tx.categoryId, foodCat.id);

      const updated = ledgerService.updateTransaction(tx.id, {
        categoryId: null
      });
      assert.strictEqual(updated.categoryId, undefined);
    });

    it('21. existing category is not overwritten when categoryId is omitted on update', () => {
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 30000,
        date: '2026-09-08',
        description: 'SWIGGY 123'
      });
      // User manual override
      ledgerService.updateTransaction(tx.id, { categoryId: entertainmentCat.id });

      // Later update to description (or notes/amount) with categoryId omitted
      const updated = ledgerService.updateTransaction(tx.id, {
        description: 'SWIGGY ORDER 456',
        amountPaise: 35000
      });
      assert.strictEqual(updated.categoryId, entertainmentCat.id); // Stays Entertainment!
      assert.strictEqual(updated.amountPaise, 35000);
    });

    it('22. merchant recognition still works independently of category mapping', () => {
      // Transaction with unknown merchant but explicit category
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 20000,
        date: '2026-09-08',
        description: 'LOCAL CORNER SHOP',
        categoryId: shoppingCat.id
      });
      assert.strictEqual(tx.merchantId, undefined);
      assert.strictEqual(tx.categoryId, shoppingCat.id);

      // Transaction with recognized merchant but explicit null category
      const tx2 = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 20000,
        date: '2026-09-08',
        description: 'SWIGGY 999',
        categoryId: null
      });
      assert.ok(tx2.merchantId);
      assert.strictEqual(tx2.categoryId, undefined);
    });
  });

  describe('4. Type Safety & Financial Invariants', () => {
    it('23. INCOME transaction never receives an expense category', () => {
      const salaryCat = ledgerService.getCategories(CategoryType.INCOME).find(c => c.name === 'Salary')!;
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.INCOME,
        amountPaise: 1000000,
        date: '2026-09-01',
        description: 'SWIGGY REFUND 123', // Description matches Swiggy
        categoryId: salaryCat.id
      });
      assert.strictEqual(tx.categoryId, salaryCat.id);
      assert.strictEqual(tx.type, TransactionType.INCOME);
    });

    it('24. TRANSFER transaction never receives an expense category', () => {
      const destAcc = ledgerService.createAccount({ name: 'Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 0 });
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        toAccountId: destAcc.id,
        type: TransactionType.TRANSFER,
        amountPaise: 50000,
        date: '2026-09-02',
        description: 'UBER TRANSFER' // Description matches Uber
      });
      assert.strictEqual(tx.categoryId, undefined);
      assert.strictEqual(tx.type, TransactionType.TRANSFER);
    });

    it('25. financial invariants: transaction amount and account balance are untouched by auto-categorization', () => {
      const preBalance = ledgerService.getAccountById(checkingAcc.id).balancePaise;
      const tx = ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 125000, // ₹1,250
        date: '2026-09-05',
        description: 'SWIGGY FEAST 555'
      });

      assert.strictEqual(tx.amountPaise, 125000);
      assert.strictEqual(tx.categoryId, foodCat.id);
      const postBalance = ledgerService.getAccountById(checkingAcc.id).balancePaise;
      assert.strictEqual(postBalance, preBalance - 125000);
    });

    it('26. cash flow, category summary, and budgets accurately reflect auto-categorized transactions', () => {
      ledgerService.recordTransaction({
        accountId: checkingAcc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000, // ₹500
        date: '2026-09-05',
        description: 'SWIGGY DINNER'
      });

      const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cf.totalExpensesPaise, 50000);

      const cs = ledgerService.getCategorySummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cs.expenseCategories.find(c => c.categoryId === foodCat.id)?.totalAmountPaise, 50000);
    });
  });
});

describe('Milestone 3 Architecture — Automatic Ingestion & Decoupled Resolution Pipeline', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let logoResolver: LocalMerchantLogoResolver;
  let ledgerService: LedgerService;
  let checkingAcc: any;
  let foodCat: any;
  let groceriesCat: any;
  let shoppingCat: any;
  let transportCat: any;
  let salaryCat: any;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults();
    logoResolver = new LocalMerchantLogoResolver();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo, merchantRepo, logoResolver);

    checkingAcc = ledgerService.createAccount({
      name: 'Salary Checking',
      type: AccountType.CHECKING,
      initialBalancePaise: 5000000,
      currency: 'INR'
    });

    const expCats = ledgerService.getCategories(CategoryType.EXPENSE);
    foodCat = expCats.find(c => c.name === 'Food & Dining')!;
    groceriesCat = expCats.find(c => c.name === 'Groceries')!;
    shoppingCat = expCats.find(c => c.name === 'Shopping')!;
    transportCat = expCats.find(c => c.name === 'Transport')!;
    const incCats = ledgerService.getCategories(CategoryType.INCOME);
    salaryCat = incCats.find(c => c.name === 'Salary')!;
  });

  it('1. Existing Swiggy recognition still works in ingestion pipeline', () => {
    const rec = ledgerService.recognizeMerchant('UPI-SWIGGY-ORDER-847392');
    assert.strictEqual(rec.canonicalName, 'Swiggy');
    assert.ok(rec.merchantId);
  });

  it('2. Existing Swiggy -> Food & Dining mapping still works automatically', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 35000,
      date: '2026-09-10',
      description: 'UPI-SWIGGY-ORDER-847392'
    });
    assert.strictEqual(tx.categoryId, foodCat.id);
  });

  it('3. Existing Zomato -> Food & Dining works automatically', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 42000,
      date: '2026-09-10',
      description: 'ZOMATO*ORDER 99281'
    });
    assert.strictEqual(tx.categoryId, foodCat.id);
    const m = merchantRepo.findById(tx.merchantId!);
    assert.strictEqual(m?.canonicalName, 'Zomato');
  });

  it('4. Existing Uber -> Transport works automatically', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 25000,
      date: '2026-09-10',
      description: 'UBER TRIP MUMBAI'
    });
    assert.strictEqual(tx.categoryId, transportCat.id);
    const m = merchantRepo.findById(tx.merchantId!);
    assert.strictEqual(m?.canonicalName, 'Uber');
  });

  it('5. Existing Flipkart grocery context works vs generic shopping', () => {
    const groceryTx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 150000,
      date: '2026-09-10',
      description: 'FLIPKART GROCERY 7721'
    });
    assert.strictEqual(groceryTx.categoryId, groceriesCat.id);

    const shoppingTx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 200000,
      date: '2026-09-10',
      description: 'FLIPKART ELECTRONICS 4412'
    });
    assert.strictEqual(shoppingTx.categoryId, shoppingCat.id);
  });

  it('6. Existing Amazon grocery context works vs generic shopping', () => {
    const freshTx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 110000,
      date: '2026-09-10',
      description: 'AMAZON FRESH BANGALORE'
    });
    assert.strictEqual(freshTx.categoryId, groceriesCat.id);

    const shoppingTx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 90000,
      date: '2026-09-10',
      description: 'AMAZON.IN*MKTP BOOKS'
    });
    assert.strictEqual(shoppingTx.categoryId, shoppingCat.id);
  });

  it('7. Explicit category override still wins over merchant mapping', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 30000,
      date: '2026-09-10',
      description: 'SWIGGY ORDER 123',
      categoryId: shoppingCat.id // User manually forced Shopping
    });
    assert.strictEqual(tx.categoryId, shoppingCat.id);
    assert.notStrictEqual(tx.categoryId, foodCat.id);
  });

  it('8. Explicit null still remains uncategorized without auto-categorization override', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 30000,
      date: '2026-09-10',
      description: 'SWIGGY ORDER 123',
      categoryId: null // User deliberately wants uncategorized
    });
    assert.strictEqual(tx.categoryId, undefined);
  });

  it('9. Income remains excluded from expense merchant auto-categorization', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.INCOME,
      amountPaise: 500000,
      date: '2026-09-10',
      description: 'SWIGGY PAYROLL CASHBACK',
      categoryId: salaryCat.id
    });
    assert.strictEqual(tx.categoryId, salaryCat.id);
    assert.notStrictEqual(tx.categoryId, foodCat.id);
  });

  it('10. Transfer remains excluded from expense merchant auto-categorization', () => {
    const wallet = accountRepo.create({ name: 'Wallet', type: AccountType.CASH_WALLET, balancePaise: 0, currency: 'INR' });
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      toAccountId: wallet.id,
      type: TransactionType.TRANSFER,
      amountPaise: 10000,
      date: '2026-09-10',
      description: 'SWIGGY SETTLEMENT TRANSFER'
    });
    assert.strictEqual(tx.categoryId, undefined);
    assert.strictEqual(tx.type, TransactionType.TRANSFER);
  });

  it('11. Raw description remains verbatim byte-for-byte in stored transaction', () => {
    const raw = '  UPI-SWIGGY-ORDER-847392  ';
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 29900,
      date: '2026-09-10',
      description: raw
    });
    assert.strictEqual(tx.description, raw);
  });

  it('12. Merchant logo/badge resolution does not affect financial calculations', () => {
    const initialBal = ledgerService.getAccountById(checkingAcc.id).balancePaise;
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 15000,
      date: '2026-09-10',
      description: 'SWIGGY QUICK ORDER'
    });

    // Logo resolution check
    const logoInfo = ledgerService.resolveMerchantLogo(tx.merchantId!);
    assert.strictEqual(logoInfo?.logoKey, 'swiggy');
    assert.strictEqual(logoInfo?.logoUrl, '/assets/merchants/swiggy.svg');

    // Balance invariant check
    const newBal = ledgerService.getAccountById(checkingAcc.id).balancePaise;
    assert.strictEqual(newBal, initialBal - 15000);

    // Cash flow invariant check
    const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
    assert.strictEqual(cf.totalExpensesPaise, 15000);
  });

  it('13. Unknown merchant gets fallback logo/avatar (null logo info)', () => {
    const res = logoResolver.resolve({ canonicalName: 'Unregistered Corner Bakery' });
    assert.strictEqual(res, null);

    const nullMerchantRes = logoResolver.resolve(null);
    assert.strictEqual(nullMerchantRes, null);
  });

  it('14. Known merchant gets deterministic local logo/badge without network call', () => {
    const swiggy = logoResolver.resolve({ canonicalName: 'Swiggy' });
    assert.deepStrictEqual(swiggy, { logoKey: 'swiggy', logoUrl: '/assets/merchants/swiggy.svg' });

    const zomato = logoResolver.resolve({ canonicalName: 'Zomato' });
    assert.deepStrictEqual(zomato, { logoKey: 'zomato', logoUrl: '/assets/merchants/zomato.svg' });

    const uber = logoResolver.resolve({ canonicalName: 'Uber' });
    assert.deepStrictEqual(uber, { logoKey: 'uber', logoUrl: '/assets/merchants/uber.svg' });

    const amazon = logoResolver.resolve({ canonicalName: 'Amazon' });
    assert.deepStrictEqual(amazon, { logoKey: 'amazon', logoUrl: '/assets/merchants/amazon.svg' });

    const flipkart = logoResolver.resolve({ canonicalName: 'Flipkart' });
    assert.deepStrictEqual(flipkart, { logoKey: 'flipkart', logoUrl: '/assets/merchants/flipkart.svg' });
  });
});

describe('M3.2 Semantics Check — Exact Cases 1 to 5', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let ledgerService: LedgerService;
  let checkingAcc: any;
  let foodCat: any;
  let entertainmentCat: any;
  let swiggyMerchant: any;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo, merchantRepo);

    checkingAcc = ledgerService.createAccount({
      name: 'Checking Account',
      type: AccountType.CHECKING,
      initialBalancePaise: 5000000,
      currency: 'INR'
    });

    const expCats = ledgerService.getCategories(CategoryType.EXPENSE);
    foodCat = expCats.find(c => c.name === 'Food & Dining')!;
    entertainmentCat = expCats.find(c => c.name === 'Entertainment')!;
    swiggyMerchant = ledgerService.getMerchants().find(m => m.canonicalName === 'Swiggy')!;
  });

  it('CASE 1 — categoryId omitted: merchant = Swiggy, category = Food & Dining (automatic mapping MUST run)', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 45000,
      date: '2026-09-12',
      description: 'SWIGGY ORDER 123'
    });

    assert.strictEqual(tx.merchantId, swiggyMerchant.id);
    assert.strictEqual(tx.categoryId, foodCat.id);
  });

  it('CASE 2 — categoryId explicitly null: merchant = Swiggy, category = uncategorized (automatic Food & Dining mapping MUST NOT run)', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 45000,
      date: '2026-09-12',
      description: 'SWIGGY ORDER 123',
      categoryId: null
    });

    assert.strictEqual(tx.merchantId, swiggyMerchant.id);
    assert.strictEqual(tx.categoryId, undefined); // Uncategorized
    assert.notStrictEqual(tx.categoryId, foodCat.id);
  });

  it('CASE 3 — explicit category (Entertainment): merchant = Swiggy, category = Entertainment (automatic mapping MUST NOT overwrite it)', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 45000,
      date: '2026-09-12',
      description: 'SWIGGY ORDER 123',
      categoryId: entertainmentCat.id
    });

    assert.strictEqual(tx.merchantId, swiggyMerchant.id);
    assert.strictEqual(tx.categoryId, entertainmentCat.id);
    assert.notStrictEqual(tx.categoryId, foodCat.id);
  });

  it('CASE 4 — update existing categorized transaction (Swiggy -> Entertainment): update description only, existing category MUST remain', () => {
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 45000,
      date: '2026-09-12',
      description: 'SWIGGY ORDER 123',
      categoryId: entertainmentCat.id
    });
    assert.strictEqual(tx.categoryId, entertainmentCat.id);

    // Update description only, with categoryId omitted
    const updated = ledgerService.updateTransaction(tx.id, {
      description: 'SWIGGY ORDER 456'
    });

    assert.strictEqual(updated.description, 'SWIGGY ORDER 456');
    assert.strictEqual(updated.categoryId, entertainmentCat.id);
  });

  it('CASE 5 — explicit null on update (Swiggy -> Food & Dining): update with categoryId: null becomes uncategorized, mapping MUST NOT restore it', () => {
    // Initially created with categoryId omitted -> automatically gets Food & Dining
    const tx = ledgerService.recordTransaction({
      accountId: checkingAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 45000,
      date: '2026-09-12',
      description: 'SWIGGY ORDER 123'
    });
    assert.strictEqual(tx.categoryId, foodCat.id);

    // Update with explicit null
    const updated = ledgerService.updateTransaction(tx.id, {
      categoryId: null
    });

    assert.strictEqual(updated.categoryId, undefined); // Successfully uncategorized
    assert.notStrictEqual(updated.categoryId, foodCat.id); // NOT restored
  });
});

describe('Milestone 3.2 — Bank Identity & Bank Logo Resolution Architecture', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let merchantLogoResolver: LocalMerchantLogoResolver;
  let bankRepo: InMemoryBankRepository;
  let bankLogoResolver: LocalBankLogoResolver;
  let ledgerService: LedgerService;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults();
    merchantLogoResolver = new LocalMerchantLogoResolver();
    bankRepo = new InMemoryBankRepository();
    bankRepo.seedDefaults();
    bankLogoResolver = new LocalBankLogoResolver();

    ledgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      merchantLogoResolver,
      bankRepo,
      bankLogoResolver
    );
  });

  describe('1. Bank Identification Engine', () => {
    it('1. identifies HDFC Bank from various account names and aliases', () => {
      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;
      const res1 = ledgerService.identifyBank('HDFC Bank Savings');
      assert.ok(res1);
      assert.strictEqual(res1?.canonicalName, 'HDFC Bank');
      assert.strictEqual(res1?.bankId, hdfcBank.id);

      const res2 = ledgerService.identifyBank('HDFC Salary Account');
      assert.strictEqual(res2?.canonicalName, 'HDFC Bank');

      const res3 = ledgerService.identifyBank('Primary HDFC Checking A/C');
      assert.strictEqual(res3?.canonicalName, 'HDFC Bank');
    });

    it('2. identifies ICICI Bank from various account names and aliases', () => {
      const iciciBank = ledgerService.getBanks().find(b => b.logoKey === 'icici')!;
      const res1 = ledgerService.identifyBank('ICICI Bank Corporate');
      assert.ok(res1);
      assert.strictEqual(res1?.canonicalName, 'ICICI Bank');
      assert.strictEqual(res1?.bankId, iciciBank.id);

      const res2 = ledgerService.identifyBank('My ICICI Direct Account');
      assert.strictEqual(res2?.canonicalName, 'ICICI Bank');
    });

    it('3. identifies State Bank of India from various account names and aliases', () => {
      const sbiBank = ledgerService.getBanks().find(b => b.logoKey === 'sbi')!;
      const res1 = ledgerService.identifyBank('State Bank of India Savings');
      assert.ok(res1);
      assert.strictEqual(res1?.canonicalName, 'State Bank of India');
      assert.strictEqual(res1?.bankId, sbiBank.id);

      const res2 = ledgerService.identifyBank('SBI Checking Account');
      assert.strictEqual(res2?.canonicalName, 'State Bank of India');
    });

    it('4. identifies Axis Bank from various account names and aliases', () => {
      const axisBank = ledgerService.getBanks().find(b => b.logoKey === 'axis')!;
      const res1 = ledgerService.identifyBank('Axis Bank Corp');
      assert.ok(res1);
      assert.strictEqual(res1?.canonicalName, 'Axis Bank');
      assert.strictEqual(res1?.bankId, axisBank.id);

      const res2 = ledgerService.identifyBank('Axis Savings');
      assert.strictEqual(res2?.canonicalName, 'Axis Bank');
    });

    it('5. identifies Kotak Mahindra Bank from various account names and aliases', () => {
      const kotakBank = ledgerService.getBanks().find(b => b.logoKey === 'kotak')!;
      const res1 = ledgerService.identifyBank('Kotak Mahindra Bank 811');
      assert.ok(res1);
      assert.strictEqual(res1?.canonicalName, 'Kotak Mahindra Bank');
      assert.strictEqual(res1?.bankId, kotakBank.id);

      const res2 = ledgerService.identifyBank('Kotak 811 Digital Savings');
      assert.strictEqual(res2?.canonicalName, 'Kotak Mahindra Bank');
    });

    it('6. returns null bankId for generic, unknown, or non-bank account names', () => {
      assert.strictEqual(ledgerService.identifyBank('Personal Piggy Bank').bankId, null);
      assert.strictEqual(ledgerService.identifyBank('Cash Wallet').bankId, null);
      assert.strictEqual(ledgerService.identifyBank('Crypto Vault').bankId, null);
      assert.strictEqual(ledgerService.identifyBank('Drawer Cash').bankId, null);
      assert.strictEqual(ledgerService.identifyBank('').bankId, null);
    });
  });

  describe('2. Bank Logo Resolution', () => {
    it('7. resolves local SVGs for all 5 seeded canonical banks', () => {
      const banks = ledgerService.getBanks();
      const hdfc = banks.find(b => b.logoKey === 'hdfc')!;
      const icici = banks.find(b => b.logoKey === 'icici')!;
      const sbi = banks.find(b => b.logoKey === 'sbi')!;
      const axis = banks.find(b => b.logoKey === 'axis')!;
      const kotak = banks.find(b => b.logoKey === 'kotak')!;

      assert.strictEqual(ledgerService.resolveBankLogo(hdfc)?.logoUrl, '/assets/banks/hdfc.svg');
      assert.strictEqual(ledgerService.resolveBankLogo(icici)?.logoUrl, '/assets/banks/icici.svg');
      assert.strictEqual(ledgerService.resolveBankLogo(sbi)?.logoUrl, '/assets/banks/sbi.svg');
      assert.strictEqual(ledgerService.resolveBankLogo(axis)?.logoUrl, '/assets/banks/axis.svg');
      assert.strictEqual(ledgerService.resolveBankLogo(kotak)?.logoUrl, '/assets/banks/kotak.svg');
    });

    it('8. returns null safely for unknown bank logo or missing resolver without throwing', () => {
      const unknownBank = {
        id: 'bnk_custom',
        canonicalName: 'Unknown Bank',
        normalizedKey: 'unknown',
        aliases: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const logoUrl = ledgerService.resolveBankLogo(unknownBank);
      assert.strictEqual(logoUrl, null);
    });
  });

  describe('3. Three-State Bank Linking Semantics on Account Creation', () => {
    it('9. CASE 1: bankId omitted -> triggers automatic deterministic bank identification', () => {
      const acc = ledgerService.createAccount({
        name: 'HDFC Savings Account',
        type: AccountType.SAVINGS
      });

      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;
      assert.strictEqual(acc.bankId, hdfcBank.id);

      // Verify retrieval
      const fetched = ledgerService.getAccountById(acc.id);
      assert.strictEqual(fetched.bankId, hdfcBank.id);
    });

    it('10. CASE 1b: bankId omitted on unknown bank name leaves bankId undefined', () => {
      const acc = ledgerService.createAccount({
        name: 'Emergency Cash Fund',
        type: AccountType.CASH_WALLET
      });

      assert.strictEqual(acc.bankId, undefined);
    });

    it('11. CASE 2: bankId explicitly null -> unlinked; auto-identification MUST NOT run even if name matches a bank', () => {
      const acc = ledgerService.createAccount({
        name: 'HDFC Bank Savings',
        type: AccountType.SAVINGS,
        bankId: null
      });

      // Explicit null must prevent automatic identification
      assert.strictEqual(acc.bankId, undefined);
    });

    it('12. CASE 3: explicit valid bankId -> validates existence and links to requested bank', () => {
      const sbiBank = ledgerService.getBanks().find(b => b.logoKey === 'sbi')!;

      // Even if name says Axis, user explicitly selected SBI
      const acc = ledgerService.createAccount({
        name: 'Axis Salary Account',
        type: AccountType.CHECKING,
        bankId: sbiBank.id
      });

      assert.strictEqual(acc.bankId, sbiBank.id);
    });

    it('13. CASE 3b: explicit invalid bankId throws NotFoundError', () => {
      assert.throws(() => {
        ledgerService.createAccount({
          name: 'My Account',
          type: AccountType.SAVINGS,
          bankId: 'bnk_non_existent'
        });
      }, NotFoundError);
    });
  });

  describe('4. Three-State Bank Linking Semantics on Account Update', () => {
    it('14. CASE 1: bankId omitted on update -> authoritatively preserves existing bankId even if name changes', () => {
      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;
      const acc = ledgerService.createAccount({
        name: 'HDFC Primary Account',
        type: AccountType.SAVINGS,
        bankId: hdfcBank.id
      });

      // Update name to something that matches ICICI, but omit bankId
      const updated = ledgerService.updateAccount(acc.id, {
        name: 'ICICI Transition Account'
      });

      // Must preserve HDFC Bank link and NOT overwrite it!
      assert.strictEqual(updated.bankId, hdfcBank.id);
      assert.strictEqual(ledgerService.getAccountById(acc.id).bankId, hdfcBank.id);
    });

    it('15. CASE 2: bankId explicitly null on update -> explicitly unlinks the account', () => {
      const acc = ledgerService.createAccount({
        name: 'HDFC Savings Account',
        type: AccountType.SAVINGS
      });
      assert.ok(acc.bankId);

      const updated = ledgerService.updateAccount(acc.id, {
        bankId: null
      });

      assert.strictEqual(updated.bankId, undefined);
      assert.strictEqual(ledgerService.getAccountById(acc.id).bankId, undefined);
    });

    it('16. CASE 3: explicit valid bankId on update -> switches to requested bank', () => {
      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;
      const kotakBank = ledgerService.getBanks().find(b => b.logoKey === 'kotak')!;

      const acc = ledgerService.createAccount({
        name: 'Primary Account',
        type: AccountType.SAVINGS,
        bankId: hdfcBank.id
      });
      assert.strictEqual(acc.bankId, hdfcBank.id);

      const updated = ledgerService.updateAccount(acc.id, {
        bankId: kotakBank.id
      });

      assert.strictEqual(updated.bankId, kotakBank.id);
      assert.strictEqual(ledgerService.getAccountById(acc.id).bankId, kotakBank.id);
    });

    it('17. CASE 3b: explicit invalid bankId on update throws NotFoundError', () => {
      const acc = ledgerService.createAccount({
        name: 'Savings',
        type: AccountType.SAVINGS
      });

      assert.throws(() => {
        ledgerService.updateAccount(acc.id, {
          bankId: 'bnk_does_not_exist'
        });
      }, NotFoundError);
    });
  });

  describe('5. Bank Reference Safety on Deletion', () => {
    it('18. cannot delete a bank referenced by active accounts', () => {
      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;

      ledgerService.createAccount({
        name: 'HDFC Savings Account',
        type: AccountType.SAVINGS,
        bankId: hdfcBank.id
      });

      assert.throws(() => {
        ledgerService.deleteBank(hdfcBank.id);
      }, (err: any) => {
        return err instanceof ValidationError && err.message.includes('referenced by existing accounts');
      });

      // Bank must still exist
      assert.ok(ledgerService.getBankById(hdfcBank.id));
    });

    it('19. can delete an unreferenced bank successfully', () => {
      const newBank = ledgerService.createBank({
        canonicalName: 'Temporary Test Bank',
        aliases: ['TempBank']
      });

      assert.ok(ledgerService.getBankById(newBank.id));

      const deleted = ledgerService.deleteBank(newBank.id);
      assert.strictEqual(deleted, true);
      assert.throws(() => ledgerService.getBankById(newBank.id), NotFoundError);
    });
  });

  describe('6. Financial Invariance: Bank Metadata Never Affects Calculations', () => {
    it('20. bank linking and logo resolution do not alter balances, cash flow, or budgets', () => {
      const hdfcBank = ledgerService.getBanks().find(b => b.logoKey === 'hdfc')!;
      const foodCat = ledgerService.getCategories(CategoryType.EXPENSE).find(c => c.name === 'Food & Dining')!;

      const acc = ledgerService.createAccount({
        name: 'HDFC Savings Account',
        type: AccountType.SAVINGS,
        initialBalancePaise: 5000000, // ₹50,000
        bankId: hdfcBank.id
      });

      assert.strictEqual(acc.balancePaise, 5000000);

      // Record a transaction with merchant recognition & auto-categorization
      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000, // ₹500
        date: '2026-09-14',
        description: 'SWIGGY ORDER 7766'
      });

      // Balance decreases accurately
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 4950000);

      // Merchant is recognized
      assert.ok(tx.merchantId);
      const swiggyMerchant = merchantRepo.findById(tx.merchantId!);
      assert.strictEqual(swiggyMerchant?.canonicalName, 'Swiggy');
      assert.strictEqual(tx.categoryId, foodCat.id);

      // Transaction only references accountId, not bank directly
      assert.strictEqual(tx.accountId, acc.id);
      assert.strictEqual((tx as any).bankId, undefined);

      // Account references bank
      const retrievedAcc = ledgerService.getAccountById(tx.accountId);
      assert.strictEqual(retrievedAcc.bankId, hdfcBank.id);

      // Cash flow summary invariant
      const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cf.totalExpensesPaise, 50000);

      // Update bank link to null (unlink)
      ledgerService.updateAccount(acc.id, { bankId: null });

      // Balance and cash flow remain completely unchanged!
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 4950000);
      const cfAfterUnlink = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
      assert.strictEqual(cfAfterUnlink.totalExpensesPaise, 50000);
    });

    it('21. logo resolution failure does not prevent account creation or transaction recording', () => {
      // Create a bank with no logo and dummy logoKey
      const noLogoBank = ledgerService.createBank({
        canonicalName: 'No Logo Cooperative Bank',
        aliases: ['NoLogo']
      });

      // Resolver returns null for unknown logo
      const logo = ledgerService.resolveBankLogo(noLogoBank);
      assert.strictEqual(logo, null);

      // Account creation succeeds without error
      const acc = ledgerService.createAccount({
        name: 'Cooperative Savings',
        type: AccountType.SAVINGS,
        initialBalancePaise: 200000,
        bankId: noLogoBank.id
      });
      assert.ok(acc.id);
      assert.strictEqual(acc.balancePaise, 200000);

      // Transaction succeeds without error
      const tx = ledgerService.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        amountPaise: 50000,
        date: '2026-09-14',
        description: 'GROCERY STORE'
      });
      assert.ok(tx.id);
      assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, 150000);
    });
  });
});

describe('Milestone 3.2.1 — Scalable Bank Logo Resolution & Provider Abstraction', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let bankRepo: InMemoryBankRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    merchantRepo.seedDefaults();
    bankRepo = new InMemoryBankRepository();
    bankRepo.seedDefaults();
    ledgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo
    );
  });

  it('1. local logo resolution: resolves known bank to local SVG asset', () => {
    const localResolver = new LocalBankLogoResolver();
    const hdfcBank = bankRepo.findAll().find(b => b.logoKey === 'hdfc')!;
    const res = localResolver.resolve(hdfcBank);
    assert.ok(res);
    assert.strictEqual(res?.logoUrl, '/assets/banks/hdfc.svg');
    assert.strictEqual(res?.logoKey, 'hdfc');
  });

  it('2. provider resolution: resolves bank with canonical domain dynamically without local SVG', () => {
    const providerResolver = new ExternalProviderBankLogoResolver({
      providerUrlTemplate: 'https://unavatar.io/{domain}'
    });
    const canaraBank = {
      canonicalName: 'Canara Bank',
      domain: 'canarabank.com'
    };
    const res = providerResolver.resolve(canaraBank);
    assert.ok(res);
    assert.strictEqual(res?.logoUrl, 'https://unavatar.io/canarabank.com');
    assert.strictEqual(res?.logoKey, 'domain_canarabank_com');
  });

  it('3. provider resolution with secure proxy path: never exposes private API secret in URL', () => {
    const secretProvider = new ExternalProviderBankLogoResolver({
      apiKey: 'secret_live_api_token_123',
      proxyUrlPath: '/api/banks/logo-proxy'
    });
    const bank = {
      canonicalName: 'Barclays',
      domain: 'barclays.com'
    };
    const res = secretProvider.resolve(bank);
    assert.ok(res);
    // Must return safe backend proxy URL and NEVER leak the API key
    assert.strictEqual(res?.logoUrl, '/api/banks/logo-proxy?domain=barclays.com');
    assert.strictEqual(res?.logoUrl.includes('secret_live_api_token_123'), false);
  });

  it('4. provider failure → local fallback in CompositeBankLogoResolver', () => {
    // Failing provider resolver that throws an exception or network error
    const failingProvider: IBankLogoResolver = {
      resolve: () => {
        throw new Error('Network error / provider 503 service unavailable');
      }
    };
    const localResolver = new LocalBankLogoResolver();
    const composite = new CompositeBankLogoResolver([failingProvider, localResolver]);

    const sbiBank = bankRepo.findAll().find(b => b.logoKey === 'sbi')!;
    // Provider fails -> Composite non-blockingly falls back to local resolver
    const res = composite.resolve(sbiBank);
    assert.ok(res);
    assert.strictEqual(res?.logoUrl, '/assets/banks/sbi.svg');
  });

  it('5. provider + local failure → generic fallback (null or generic icon info)', () => {
    const failingProvider: IBankLogoResolver = {
      resolve: () => null
    };
    const failingLocal: IBankLogoResolver = {
      resolve: () => null
    };
    const composite = new CompositeBankLogoResolver([failingProvider, failingLocal]);

    const unknownBank = {
      canonicalName: 'Regional Co-op Bank',
      domain: undefined
    };
    const res = composite.resolve(unknownBank);
    // Generic fallback: returns null (so UI displays fallback icon)
    assert.strictEqual(res, null);
  });

  it('6. unknown bank → generic fallback', () => {
    const composite = new CompositeBankLogoResolver();
    const unknownBank = {
      canonicalName: 'Rural Savings Society'
    };
    const res = composite.resolve(unknownBank);
    assert.strictEqual(res, null);
  });

  it('7. logo failure never blocks account creation: succeeds even if resolver throws', () => {
    const brokenResolver: IBankLogoResolver = {
      resolve: () => {
        throw new Error('Fatal logo service crash');
      }
    };
    const brokenLedgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo,
      brokenResolver
    );

    const sbiBank = bankRepo.findAll().find(b => b.logoKey === 'sbi')!;
    const acc = brokenLedgerService.createAccount({
      name: 'SBI Farmer Account',
      type: AccountType.SAVINGS,
      initialBalancePaise: 1500000,
      bankId: sbiBank.id
    });

    assert.ok(acc.id);
    assert.strictEqual(acc.balancePaise, 1500000);
    assert.strictEqual(acc.bankId, sbiBank.id);
    // Financial balance intact
    assert.strictEqual(brokenLedgerService.getAccountById(acc.id).balancePaise, 1500000);
  });

  it('8. logo failure never blocks transaction creation: expense succeeds and balance decreases accurately', () => {
    const brokenResolver: IBankLogoResolver = {
      resolve: () => {
        throw new Error('Fatal logo service crash');
      }
    };
    const brokenLedgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo,
      brokenResolver
    );

    const acc = brokenLedgerService.createAccount({
      name: 'Primary Salary',
      type: AccountType.CHECKING,
      initialBalancePaise: 5000000
    });

    const tx = brokenLedgerService.recordTransaction({
      accountId: acc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 75000,
      date: '2026-09-14',
      description: 'Electricity Bill'
    });

    assert.ok(tx.id);
    assert.strictEqual(tx.amountPaise, 75000);
    assert.strictEqual(brokenLedgerService.getAccountById(acc.id).balancePaise, 4925000);
  });

  it('9. bank identification remains deterministic with canonical domain populated', () => {
    const hdfcMatch = ledgerService.identifyBank('HDFC Bank Salary A/C');
    assert.ok(hdfcMatch);
    assert.strictEqual(hdfcMatch?.canonicalName, 'HDFC Bank');

    const bank = ledgerService.getBankById(hdfcMatch!.bankId!);
    assert.strictEqual(bank.domain, 'hdfcbank.com');

    const sbiMatch = ledgerService.identifyBank('State Bank of India Checking');
    const sbiBank = ledgerService.getBankById(sbiMatch!.bankId!);
    assert.strictEqual(sbiBank.domain, 'sbi.co.in');

    const iciciMatch = ledgerService.identifyBank('ICICI Direct');
    const iciciBank = ledgerService.getBankById(iciciMatch!.bankId!);
    assert.strictEqual(iciciBank.domain, 'icicibank.com');

    const axisMatch = ledgerService.identifyBank('Axis Bank Corp');
    const axisBank = ledgerService.getBankById(axisMatch!.bankId!);
    assert.strictEqual(axisBank.domain, 'axisbank.com');

    const kotakMatch = ledgerService.identifyBank('Kotak 811 Savings');
    const kotakBank = ledgerService.getBankById(kotakMatch!.bankId!);
    assert.strictEqual(kotakBank.domain, 'kotak.com');
  });

  it('10. account → bank relationship remains unchanged: transactions reference accounts, accounts reference banks', () => {
    const kotakBank = bankRepo.findAll().find(b => b.logoKey === 'kotak')!;
    const acc = ledgerService.createAccount({
      name: 'Kotak 811 Account',
      type: AccountType.SAVINGS,
      initialBalancePaise: 1000000,
      bankId: kotakBank.id
    });

    const tx = ledgerService.recordTransaction({
      accountId: acc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 200000,
      date: '2026-09-14',
      description: 'Shopping'
    });

    // Transaction only points to accountId
    assert.strictEqual(tx.accountId, acc.id);
    assert.strictEqual((tx as any).bankId, undefined);

    // Account points to bankId
    const storedAcc = ledgerService.getAccountById(tx.accountId);
    assert.strictEqual(storedAcc.bankId, kotakBank.id);

    // Bank entity has domain and canonicalName
    const storedBank = ledgerService.getBankById(storedAcc.bankId!);
    assert.strictEqual(storedBank.canonicalName, 'Kotak Mahindra Bank');
    assert.strictEqual(storedBank.domain, 'kotak.com');
  });

  it('11. bank creation with canonical domain resolves logo through external provider without local SVG', () => {
    // Test creating a new bank (e.g. Canara Bank) with domain, without adding any Canara.svg
    const canara = ledgerService.createBank({
      canonicalName: 'Canara Bank',
      domain: 'canarabank.com',
      aliases: ['canara', 'canara bank']
    });

    assert.strictEqual(canara.canonicalName, 'Canara Bank');
    assert.strictEqual(canara.domain, 'canarabank.com');
    // Resolved via external provider into bank.logoUrl
    assert.ok(canara.logoUrl);
    assert.strictEqual(canara.logoUrl, 'https://unavatar.io/canarabank.com');

    // Bank identification works deterministically
    const identified = ledgerService.identifyBank('Canara Bank Savings');
    assert.ok(identified);
    assert.strictEqual(identified?.bankId, canara.id);
    assert.strictEqual(identified?.canonicalName, 'Canara Bank');
  });

  it('12. transfer transaction resolves both source and destination banks and logos through accounts graph', () => {
    const hdfcBank = bankRepo.findAll().find(b => b.logoKey === 'hdfc')!;
    const sbiBank = bankRepo.findAll().find(b => b.logoKey === 'sbi')!;

    const hdfcAcc = ledgerService.createAccount({
      name: 'HDFC Savings',
      type: AccountType.SAVINGS,
      initialBalancePaise: 10000000, // ₹1,00,000
      bankId: hdfcBank.id
    });

    const sbiAcc = ledgerService.createAccount({
      name: 'SBI Salary',
      type: AccountType.SAVINGS,
      initialBalancePaise: 5000000, // ₹50,000
      bankId: sbiBank.id
    });

    const tx = ledgerService.recordTransaction({
      accountId: hdfcAcc.id,
      toAccountId: sbiAcc.id,
      type: TransactionType.TRANSFER,
      amountPaise: 2500000, // ₹25,000
      date: '2026-09-14',
      description: 'Transfer HDFC to SBI'
    });

    // 1. Transaction references accounts only (no redundant bank/logo metadata)
    assert.strictEqual(tx.accountId, hdfcAcc.id);
    assert.strictEqual(tx.toAccountId, sbiAcc.id);
    assert.strictEqual((tx as any).sourceBankId, undefined);
    assert.strictEqual((tx as any).destinationBankId, undefined);
    assert.strictEqual((tx as any).sourceLogo, undefined);
    assert.strictEqual((tx as any).destinationLogo, undefined);

    // 2. Source Account -> Bank -> Logo
    const srcAcc = ledgerService.getAccountById(tx.accountId);
    assert.strictEqual(srcAcc.bankId, hdfcBank.id);
    const srcBank = ledgerService.getBankById(srcAcc.bankId!);
    assert.strictEqual(srcBank.canonicalName, 'HDFC Bank');
    const srcLogo = ledgerService.resolveBankLogo(srcBank);
    assert.strictEqual(srcLogo?.logoUrl, '/assets/banks/hdfc.svg');

    // 3. Destination Account -> Bank -> Logo
    const destAcc = ledgerService.getAccountById(tx.toAccountId!);
    assert.strictEqual(destAcc.bankId, sbiBank.id);
    const destBank = ledgerService.getBankById(destAcc.bankId!);
    assert.strictEqual(destBank.canonicalName, 'State Bank of India');
    const destLogo = ledgerService.resolveBankLogo(destBank);
    assert.strictEqual(destLogo?.logoUrl, '/assets/banks/sbi.svg');

    // 4. Invariant: Financial balances updated accurately
    assert.strictEqual(ledgerService.getAccountById(hdfcAcc.id).balancePaise, 7500000);
    assert.strictEqual(ledgerService.getAccountById(sbiAcc.id).balancePaise, 7500000);
  });

  it('13. transfer to unlinked destination account (HDFC -> Cash Wallet) resolves source logo and generic fallback for destination', () => {
    const hdfcBank = bankRepo.findAll().find(b => b.logoKey === 'hdfc')!;

    const hdfcAcc = ledgerService.createAccount({
      name: 'HDFC Savings',
      type: AccountType.SAVINGS,
      initialBalancePaise: 5000000,
      bankId: hdfcBank.id
    });

    // Explicitly unlinked destination account
    const cashAcc = ledgerService.createAccount({
      name: 'Cash Wallet',
      type: AccountType.CASH_WALLET,
      initialBalancePaise: 100000,
      bankId: null
    });

    const tx = ledgerService.recordTransaction({
      accountId: hdfcAcc.id,
      toAccountId: cashAcc.id,
      type: TransactionType.TRANSFER,
      amountPaise: 500000,
      date: '2026-09-14',
      description: 'ATM Cash Withdrawal'
    });

    // Source resolves to HDFC
    const srcAcc = ledgerService.getAccountById(tx.accountId);
    assert.strictEqual(srcAcc.bankId, hdfcBank.id);
    assert.strictEqual(ledgerService.resolveBankLogo(hdfcBank)?.logoUrl, '/assets/banks/hdfc.svg');

    // Destination has no bank -> generic fallback
    const destAcc = ledgerService.getAccountById(tx.toAccountId!);
    assert.strictEqual(destAcc.bankId, undefined);
    assert.strictEqual(destAcc.bankId ? ledgerService.resolveBankLogo(destAcc.bankId) : null, null);

    // Balances intact
    assert.strictEqual(ledgerService.getAccountById(hdfcAcc.id).balancePaise, 4500000);
    assert.strictEqual(ledgerService.getAccountById(cashAcc.id).balancePaise, 600000);
  });

  it('14. transfer from unlinked source account (Cash Wallet -> HDFC) resolves generic fallback for source and logo for destination', () => {
    const hdfcBank = bankRepo.findAll().find(b => b.logoKey === 'hdfc')!;

    const cashAcc = ledgerService.createAccount({
      name: 'Cash Wallet',
      type: AccountType.CASH_WALLET,
      initialBalancePaise: 1000000,
      bankId: null
    });

    const hdfcAcc = ledgerService.createAccount({
      name: 'HDFC Savings',
      type: AccountType.SAVINGS,
      initialBalancePaise: 2000000,
      bankId: hdfcBank.id
    });

    const tx = ledgerService.recordTransaction({
      accountId: cashAcc.id,
      toAccountId: hdfcAcc.id,
      type: TransactionType.TRANSFER,
      amountPaise: 300000,
      date: '2026-09-14',
      description: 'Cash Deposit at Branch'
    });

    // Source has no bank -> generic fallback
    const srcAcc = ledgerService.getAccountById(tx.accountId);
    assert.strictEqual(srcAcc.bankId, undefined);

    // Destination resolves to HDFC logo
    const destAcc = ledgerService.getAccountById(tx.toAccountId!);
    assert.strictEqual(destAcc.bankId, hdfcBank.id);
    assert.strictEqual(ledgerService.resolveBankLogo(hdfcBank)?.logoUrl, '/assets/banks/hdfc.svg');

    // Balances intact
    assert.strictEqual(ledgerService.getAccountById(cashAcc.id).balancePaise, 700000);
    assert.strictEqual(ledgerService.getAccountById(hdfcAcc.id).balancePaise, 2300000);
  });

  it('15. transfer succeeds and balances update accurately even if logo resolution throws', () => {
    const brokenResolver: IBankLogoResolver = {
      resolve: () => {
        throw new Error('Fatal logo service crash');
      }
    };
    const brokenLedgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo,
      brokenResolver
    );

    const hdfcBank = bankRepo.findAll().find(b => b.logoKey === 'hdfc')!;
    const sbiBank = bankRepo.findAll().find(b => b.logoKey === 'sbi')!;

    const hdfcAcc = brokenLedgerService.createAccount({
      name: 'HDFC Account',
      type: AccountType.SAVINGS,
      initialBalancePaise: 3000000,
      bankId: hdfcBank.id
    });

    const sbiAcc = brokenLedgerService.createAccount({
      name: 'SBI Account',
      type: AccountType.SAVINGS,
      initialBalancePaise: 1000000,
      bankId: sbiBank.id
    });

    const tx = brokenLedgerService.recordTransaction({
      accountId: hdfcAcc.id,
      toAccountId: sbiAcc.id,
      type: TransactionType.TRANSFER,
      amountPaise: 1000000,
      date: '2026-09-14',
      description: 'Funds Transfer'
    });

    assert.ok(tx.id);
    assert.strictEqual(brokenLedgerService.getAccountById(hdfcAcc.id).balancePaise, 2000000);
    assert.strictEqual(brokenLedgerService.getAccountById(sbiAcc.id).balancePaise, 2000000);
  });
});

describe('Milestone 3.2.2 — Logo Provider Cleanup & Caching', () => {
  let bankRepo: InMemoryBankRepository;
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let budgetRepo: InMemoryBudgetRepository;
  let merchantRepo: InMemoryMerchantRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    bankRepo = new InMemoryBankRepository();
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    budgetRepo = new InMemoryBudgetRepository();
    merchantRepo = new InMemoryMerchantRepository();
    ledgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      budgetRepo,
      merchantRepo,
      undefined,
      bankRepo
    );
  });

  it('1. provider resolution: resolves bank with canonical domain dynamically without local SVG', () => {
    const provider = new ExternalProviderBankLogoResolver();
    const canara = { canonicalName: 'Canara Bank', domain: 'canarabank.com' };
    const res = provider.resolve(canara);

    assert.ok(res);
    assert.strictEqual(res.logoUrl, 'https://unavatar.io/canarabank.com');
    assert.strictEqual(res.logoKey, 'domain_canarabank_com');
  });

  it('2. caching behavior: cache misses on first call, hits on second call without re-invoking delegate', () => {
    let callCount = 0;
    const mockDelegate: IBankLogoResolver = {
      resolve: (bank) => {
        callCount++;
        return {
          logoKey: `key_${bank?.canonicalName}`,
          logoUrl: `https://cdn.example.com/${bank?.domain}`
        };
      }
    };

    const cachedResolver = new CachedBankLogoResolver(mockDelegate);
    const bank = { canonicalName: 'Kotak Mahindra Bank', domain: 'kotak.com' };

    // First lookup: Cache miss -> invokes delegate
    assert.strictEqual(cachedResolver.getCacheSize(), 0);
    const res1 = cachedResolver.resolve(bank);
    assert.strictEqual(callCount, 1);
    assert.strictEqual(cachedResolver.getCacheSize(), 1);
    assert.strictEqual(res1?.logoUrl, 'https://cdn.example.com/kotak.com');

    // Second lookup: Cache hit -> does NOT invoke delegate
    const res2 = cachedResolver.resolve(bank);
    assert.strictEqual(callCount, 1); // callCount unchanged
    assert.strictEqual(res2?.logoUrl, 'https://cdn.example.com/kotak.com');

    const stats = cachedResolver.getStats();
    assert.strictEqual(stats.misses, 1);
    assert.strictEqual(stats.hits, 1);
    assert.strictEqual(stats.size, 1);
  });

  it('3. caching behavior: clearCache resets cache entries and statistics', () => {
    const mockDelegate: IBankLogoResolver = {
      resolve: (bank) => ({
        logoKey: `k_${bank?.domain}`,
        logoUrl: `https://cdn.test/${bank?.domain}`
      })
    };
    const cached = new CachedBankLogoResolver(mockDelegate);
    cached.resolve({ canonicalName: 'Bank A', domain: 'banka.com' });
    cached.resolve({ canonicalName: 'Bank B', domain: 'bankb.com' });
    assert.strictEqual(cached.getCacheSize(), 2);

    cached.clearCache();
    assert.strictEqual(cached.getCacheSize(), 0);
    assert.strictEqual(cached.getStats().hits, 0);
    assert.strictEqual(cached.getStats().misses, 0);
  });

  it('4. provider failure → generic fallback (null): non-blocking resolution', () => {
    const failingProvider: IBankLogoResolver = {
      resolve: () => {
        throw new Error('Provider 500 internal server error');
      }
    };
    const fallbackResolver = new GenericFallbackBankLogoResolver(null);
    const composite = new CompositeBankLogoResolver([failingProvider, fallbackResolver]);

    const bankWithoutLocalSvg = {
      canonicalName: 'Rural Development Bank',
      domain: 'ruraldevbank.org'
    };

    // Does not throw; falls back safely to null
    const res = composite.resolve(bankWithoutLocalSvg);
    assert.strictEqual(res, null);
  });

  it('5. caching of null results (negative caching): avoids repeated failures', () => {
    let callCount = 0;
    const failingDelegate: IBankLogoResolver = {
      resolve: () => {
        callCount++;
        return null;
      }
    };
    const cached = new CachedBankLogoResolver(failingDelegate);
    const unknownBank = { canonicalName: 'Mystery Bank' };

    const first = cached.resolve(unknownBank);
    assert.strictEqual(first, null);
    assert.strictEqual(callCount, 1);

    // Second call serves cached null without re-calling delegate
    const second = cached.resolve(unknownBank);
    assert.strictEqual(second, null);
    assert.strictEqual(callCount, 1);
    assert.strictEqual(cached.getStats().hits, 1);
  });

  it('6. safe logo URL: never exposes backend private API keys to consumers', () => {
    const secureProvider = new ExternalProviderBankLogoResolver({
      apiKey: 'sk_live_super_secret_key_finpilot',
      proxyUrlPath: '/api/banks/logo-proxy'
    });
    const bank = { canonicalName: 'Canara Bank', domain: 'canarabank.com' };
    const res = secureProvider.resolve(bank);

    assert.ok(res);
    assert.strictEqual(res.logoUrl, '/api/banks/logo-proxy?domain=canarabank.com');
    assert.strictEqual(res.logoUrl.includes('sk_live_super_secret_key_finpilot'), false);
  });

  it('7. financial independence: dynamic bank creation & transactions succeed regardless of logo availability', () => {
    // 1. Dynamically create a bank with domain (e.g. Canara Bank)
    const canaraBank = bankRepo.create({
      canonicalName: 'Canara Bank',
      aliases: ['canara', 'canara bank'],
      domain: 'canarabank.com'
    });
    assert.ok(canaraBank.id);
    assert.strictEqual(canaraBank.domain, 'canarabank.com');
    assert.strictEqual(canaraBank.logoUrl, 'https://unavatar.io/canarabank.com');

    // 2. Create account linked to Canara Bank
    const canaraAcc = ledgerService.createAccount({
      name: 'Canara Salary Account',
      type: AccountType.SAVINGS,
      initialBalancePaise: 5000000, // ₹50,000
      bankId: canaraBank.id
    });
    assert.strictEqual(canaraAcc.bankId, canaraBank.id);
    assert.strictEqual(canaraAcc.balancePaise, 5000000);

    // 3. Perform transactions
    const expenseTx = ledgerService.recordTransaction({
      accountId: canaraAcc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 120000, // ₹1,200
      date: '2026-09-14',
      description: 'Grocery Shopping'
    });
    assert.ok(expenseTx.id);

    // Financial balance updated accurately (5,000,000 - 120,000 = 4,880,000 paise / ₹48,800)
    assert.strictEqual(ledgerService.getAccountById(canaraAcc.id).balancePaise, 4880000);

    // Cash flow updated accurately
    const cf = ledgerService.getCashFlowSummary('2026-09-01', '2026-09-30');
    assert.strictEqual(cf.totalExpensesPaise, 120000);
  });
});




