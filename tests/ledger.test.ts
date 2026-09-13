import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { LedgerService } from '../src/services/ledger.service';
import { AccountType, TransactionType, CategoryType } from '../src/domain/types';
import { ValidationError, NotFoundError, InsufficientFundsError } from '../src/domain/errors';

describe('Milestone 1 — Financial Foundation: Transaction Core', () => {
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo);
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
