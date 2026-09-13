import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { InMemoryBudgetRepository } from '../src/repositories/budget.repository';
import { LedgerService } from '../src/services/ledger.service';
import { AccountType, TransactionType, CategoryType } from '../src/domain/types';
import { ValidationError, NotFoundError, InsufficientFundsError } from '../src/domain/errors';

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


