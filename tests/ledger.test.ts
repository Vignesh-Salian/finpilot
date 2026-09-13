import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { InMemoryBudgetRepository } from '../src/repositories/budget.repository';
import { LedgerService } from '../src/services/ledger.service';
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

