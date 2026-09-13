import {
  Account,
  AccountType,
  Category,
  CategoryType,
  Transaction,
  TransactionType,
  Budget,
  BudgetProgress,
  CashFlowSummary,
  CategorySummary,
  CategorySummaryItem
} from '../domain/types';
import { ValidationError, NotFoundError, InsufficientFundsError } from '../domain/errors';
import { IAccountRepository } from '../repositories/account.repository';
import { ICategoryRepository } from '../repositories/category.repository';
import { ITransactionRepository } from '../repositories/transaction.repository';
import { IBudgetRepository } from '../repositories/budget.repository';

export interface CreateAccountDTO {
  name: string;
  type: AccountType;
  initialBalancePaise?: number;
  currency?: string;
}

export interface CreateCategoryDTO {
  name: string;
  type: CategoryType;
  parentId?: string;
}

export interface CreateTransactionDTO {
  accountId: string;
  toAccountId?: string;
  type: TransactionType;
  amountPaise: number;
  date: string;
  description: string;
  categoryId?: string;
  notes?: string;
}

export interface CreateBudgetDTO {
  categoryId: string;
  amountPaise: number;
  month: string; // YYYY-MM
}

export class LedgerService {
  constructor(
    private accountRepo: IAccountRepository,
    private categoryRepo: ICategoryRepository,
    private transactionRepo: ITransactionRepository,
    private budgetRepo?: IBudgetRepository
  ) {}

  createAccount(dto: CreateAccountDTO): Account {
    return this.accountRepo.create({
      name: dto.name,
      type: dto.type,
      balancePaise: dto.initialBalancePaise ?? 0,
      currency: dto.currency || 'INR'
    });
  }

  getAccounts(): Account[] {
    return this.accountRepo.findAll();
  }

  getAccountById(id: string): Account {
    const acc = this.accountRepo.findById(id);
    if (!acc) {
      throw new NotFoundError(`Account not found: ${id}`);
    }
    return acc;
  }

  createCategory(dto: CreateCategoryDTO): Category {
    if (dto.parentId) {
      const parent = this.categoryRepo.findById(dto.parentId);
      if (!parent) {
        throw new NotFoundError(`Parent category not found: ${dto.parentId}`);
      }
      if (parent.type !== dto.type) {
        throw new ValidationError(
          `Parent category type mismatch: parent '${parent.name}' is ${parent.type}, child is ${dto.type}.`
        );
      }
    }

    return this.categoryRepo.create({
      name: dto.name,
      type: dto.type,
      parentId: dto.parentId
    });
  }

  getCategories(type?: CategoryType): Category[] {
    const categories = this.categoryRepo.findAll();
    return type ? categories.filter(c => c.type === type) : categories;
  }

  getCategoryById(id: string): Category {
    const cat = this.categoryRepo.findById(id);
    if (!cat) {
      throw new NotFoundError(`Category not found: ${id}`);
    }
    return cat;
  }

  updateCategoryParent(id: string, parentId?: string): Category {
    if (this.categoryRepo.updateParent) {
      return this.categoryRepo.updateParent(id, parentId);
    }
    throw new Error('updateParent not supported by category repository.');
  }

  recordTransaction(dto: CreateTransactionDTO): Transaction {
    // 1. Verify primary account exists
    const account = this.accountRepo.findById(dto.accountId);
    if (!account) {
      throw new NotFoundError(`Source account not found: ${dto.accountId}`);
    }

    // 2. Validate category if provided
    if (dto.categoryId) {
      const cat = this.categoryRepo.findById(dto.categoryId);
      if (!cat) {
        throw new NotFoundError(`Category not found: ${dto.categoryId}`);
      }
      // Type alignment check
      if (dto.type === TransactionType.INCOME && cat.type !== CategoryType.INCOME) {
        throw new ValidationError(`Category '${cat.name}' is an EXPENSE category, but transaction is INCOME.`);
      }
      if (dto.type === TransactionType.EXPENSE && cat.type !== CategoryType.EXPENSE) {
        throw new ValidationError(`Category '${cat.name}' is an INCOME category, but transaction is EXPENSE.`);
      }
    }

    // 3. Pre-validate transaction payload fields BEFORE touching balances
    if (!Number.isInteger(dto.amountPaise) || dto.amountPaise <= 0) {
      throw new ValidationError('Amount must be a strictly positive integer in paise.');
    }
    if (!dto.date || isNaN(Date.parse(dto.date))) {
      throw new ValidationError('Valid transaction date (YYYY-MM-DD) is required.');
    }
    if (!dto.description || dto.description.trim() === '') {
      throw new ValidationError('Transaction description is required.');
    }

    // 4. Pre-validate destination account and balance constraints
    const isStandardAssetAccount =
      account.type === AccountType.SAVINGS ||
      account.type === AccountType.CHECKING ||
      account.type === AccountType.CASH_WALLET;

    if (dto.type === TransactionType.EXPENSE) {
      if (isStandardAssetAccount && account.balancePaise < dto.amountPaise) {
        throw new InsufficientFundsError(account.balancePaise, dto.amountPaise);
      }
    } else if (dto.type === TransactionType.TRANSFER) {
      if (!dto.toAccountId || dto.toAccountId.trim() === '') {
        throw new ValidationError('Transfer requires a destination account (toAccountId).');
      }
      if (dto.accountId === dto.toAccountId) {
        throw new ValidationError('Source and destination accounts must be distinct.');
      }
      const destAccount = this.accountRepo.findById(dto.toAccountId);
      if (!destAccount) {
        throw new NotFoundError(`Destination account not found: ${dto.toAccountId}`);
      }
      if (isStandardAssetAccount && account.balancePaise < dto.amountPaise) {
        throw new InsufficientFundsError(account.balancePaise, dto.amountPaise);
      }
    } else if (dto.type !== TransactionType.INCOME) {
      throw new ValidationError(`Unsupported transaction type: ${dto.type}`);
    }

    // 5. Atomic balance update with rollback guarantee
    if (dto.type === TransactionType.TRANSFER) {
      this.accountRepo.updateBalance(dto.accountId, -dto.amountPaise);
      try {
        this.accountRepo.updateBalance(dto.toAccountId!, dto.amountPaise);
      } catch (err) {
        // Rollback source account if destination balance update fails
        this.accountRepo.updateBalance(dto.accountId, dto.amountPaise);
        throw err;
      }
    } else if (dto.type === TransactionType.INCOME) {
      this.accountRepo.updateBalance(dto.accountId, dto.amountPaise);
    } else if (dto.type === TransactionType.EXPENSE) {
      this.accountRepo.updateBalance(dto.accountId, -dto.amountPaise);
    }

    // 6. Persist transaction record (with rollback if persistence fails)
    try {
      return this.transactionRepo.create({
        accountId: dto.accountId,
        toAccountId: dto.toAccountId,
        type: dto.type,
        amountPaise: dto.amountPaise,
        currency: account.currency,
        date: dto.date,
        description: dto.description,
        categoryId: dto.categoryId,
        notes: dto.notes
      });
    } catch (err) {
      // Rollback balances if persistence throws
      if (dto.type === TransactionType.TRANSFER) {
        this.accountRepo.updateBalance(dto.accountId, dto.amountPaise);
        this.accountRepo.updateBalance(dto.toAccountId!, -dto.amountPaise);
      } else if (dto.type === TransactionType.INCOME) {
        this.accountRepo.updateBalance(dto.accountId, -dto.amountPaise);
      } else if (dto.type === TransactionType.EXPENSE) {
        this.accountRepo.updateBalance(dto.accountId, dto.amountPaise);
      }
      throw err;
    }
  }

  getTransactions(accountId?: string): Transaction[] {
    return accountId
      ? this.transactionRepo.findByAccountId(accountId)
      : this.transactionRepo.findAll();
  }

  /**
   * Cash Flow Aggregation (Milestone 2)
   * Formula: Net Operating Cash Flow = Gross Income - Total Expenses
   * Strict Domain Rule: Transfers are completely excluded from gross income and operating expenses.
   */
  getCashFlowSummary(startDate?: string, endDate?: string): CashFlowSummary {
    let transactions = this.transactionRepo.findAll();

    if (startDate) {
      transactions = transactions.filter(t => t.date >= startDate);
    }
    if (endDate) {
      transactions = transactions.filter(t => t.date <= endDate);
    }

    let grossIncomePaise = 0;
    let totalExpensesPaise = 0;
    let totalTransfersPaise = 0;

    for (const tx of transactions) {
      if (tx.type === TransactionType.INCOME) {
        grossIncomePaise += tx.amountPaise;
      } else if (tx.type === TransactionType.EXPENSE) {
        totalExpensesPaise += tx.amountPaise;
      } else if (tx.type === TransactionType.TRANSFER) {
        totalTransfersPaise += tx.amountPaise;
      }
    }

    return {
      startDate,
      endDate,
      grossIncomePaise,
      totalExpensesPaise,
      netCashFlowPaise: grossIncomePaise - totalExpensesPaise,
      totalTransfersPaise,
      transactionCount: transactions.length
    };
  }

  /**
   * Category Summary Aggregation (Milestone 2)
   * Provides spending and income breakdown grouped by category over a date range.
   */
  getCategorySummary(startDate?: string, endDate?: string): CategorySummary {
    let transactions = this.transactionRepo.findAll();

    if (startDate) {
      transactions = transactions.filter(t => t.date >= startDate);
    }
    if (endDate) {
      transactions = transactions.filter(t => t.date <= endDate);
    }

    const categories = this.categoryRepo.findAll();
    const catMap = new Map<string, Category>(categories.map(c => [c.id, c]));

    const incomeMap = new Map<string, { total: number; count: number }>();
    const expenseMap = new Map<string, { total: number; count: number }>();

    let totalIncomePaise = 0;
    let totalExpensePaise = 0;

    for (const tx of transactions) {
      if (tx.type === TransactionType.TRANSFER) continue; // Exclude transfers

      const catId = tx.categoryId || 'uncategorized';
      const amount = tx.amountPaise;

      if (tx.type === TransactionType.INCOME) {
        totalIncomePaise += amount;
        const current = incomeMap.get(catId) || { total: 0, count: 0 };
        incomeMap.set(catId, { total: current.total + amount, count: current.count + 1 });
      } else if (tx.type === TransactionType.EXPENSE) {
        totalExpensePaise += amount;
        const current = expenseMap.get(catId) || { total: 0, count: 0 };
        expenseMap.set(catId, { total: current.total + amount, count: current.count + 1 });
      }
    }

    const toItem = (catId: string, agg: { total: number; count: number }, type: CategoryType): CategorySummaryItem => {
      const cat = catMap.get(catId);
      const parent = cat?.parentId ? catMap.get(cat.parentId) : undefined;
      return {
        categoryId: catId,
        categoryName: cat ? cat.name : (catId === 'uncategorized' ? 'Uncategorized' : catId),
        categoryType: type,
        parentId: cat?.parentId,
        parentName: parent?.name,
        totalAmountPaise: agg.total,
        transactionCount: agg.count
      };
    };

    const incomeCategories = Array.from(incomeMap.entries())
      .map(([id, agg]) => toItem(id, agg, CategoryType.INCOME))
      .sort((a, b) => b.totalAmountPaise - a.totalAmountPaise);

    const expenseCategories = Array.from(expenseMap.entries())
      .map(([id, agg]) => toItem(id, agg, CategoryType.EXPENSE))
      .sort((a, b) => b.totalAmountPaise - a.totalAmountPaise);

    return {
      startDate,
      endDate,
      incomeCategories,
      expenseCategories,
      totalIncomePaise,
      totalExpensePaise
    };
  }

  /**
   * Budget Envelope Management (Milestone 2)
   */
  createBudget(dto: CreateBudgetDTO): Budget {
    if (!this.budgetRepo) {
      throw new Error('Budget repository not configured.');
    }

    const category = this.categoryRepo.findById(dto.categoryId);
    if (!category) {
      throw new NotFoundError(`Category not found: ${dto.categoryId}`);
    }

    // Domain rule: Budgets apply to EXPENSE categories
    if (category.type !== CategoryType.EXPENSE) {
      throw new ValidationError(
        `Budget can only be created for EXPENSE categories. '${category.name}' is an ${category.type} category.`
      );
    }

    return this.budgetRepo.create({
      categoryId: dto.categoryId,
      amountPaise: dto.amountPaise,
      month: dto.month
    });
  }

  getBudgets(month?: string): Budget[] {
    if (!this.budgetRepo) return [];
    return month ? this.budgetRepo.findByMonth(month) : this.budgetRepo.findAll();
  }

  getBudgetProgress(month: string): BudgetProgress[] {
    if (!this.budgetRepo) return [];

    const budgets = this.budgetRepo.findByMonth(month);
    const categories = this.categoryRepo.findAll();
    const catMap = new Map<string, Category>(categories.map(c => [c.id, c]));

    // Fetch transactions in this month
    const startOfMonth = `${month}-01`;
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    // Last day of month
    const lastDay = new Date(year, monthNum, 0).getDate();
    const endOfMonth = `${month}-${lastDay.toString().padStart(2, '0')}`;

    const transactions = this.transactionRepo.findAll().filter(
      t => t.date >= startOfMonth && t.date <= endOfMonth && t.type === TransactionType.EXPENSE
    );

    // Sum actual expenses by category (including subcategories if parent budgeted)
    const spentMap = new Map<string, number>();
    for (const tx of transactions) {
      if (!tx.categoryId) continue;
      const current = spentMap.get(tx.categoryId) || 0;
      spentMap.set(tx.categoryId, current + tx.amountPaise);
    }

    return budgets.map(budget => {
      const cat = catMap.get(budget.categoryId);
      const categoryName = cat ? cat.name : 'Unknown Category';

      // Actual spent: direct expenses for this category
      let actualSpentPaise = spentMap.get(budget.categoryId) || 0;

      // Include all descendant subcategory expenses deterministically
      const descendantIds = this.getDescendantCategoryIds(budget.categoryId, categories);
      for (const childId of descendantIds) {
        actualSpentPaise += spentMap.get(childId) || 0;
      }

      const remainingPaise = budget.amountPaise - actualSpentPaise;
      const utilization = (actualSpentPaise / budget.amountPaise) * 100;

      return {
        budget,
        categoryName,
        budgetedPaise: budget.amountPaise,
        actualSpentPaise,
        remainingPaise,
        utilizationPercentage: Math.round(utilization * 10) / 10 // Rounded to 1 decimal place at presentation layer
      };
    });
  }

  /**
   * Helper: Traverses category tree and returns all descendant category IDs
   */
  private getDescendantCategoryIds(categoryId: string, allCategories: Category[]): Set<string> {
    const descendants = new Set<string>();
    const queue = [categoryId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const c of allCategories) {
        if (c.parentId === current && !descendants.has(c.id)) {
          descendants.add(c.id);
          queue.push(c.id);
        }
      }
    }
    return descendants;
  }
}

