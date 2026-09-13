import { Account, AccountType, Category, CategoryType, Transaction, TransactionType } from '../domain/types';
import { ValidationError, NotFoundError, InsufficientFundsError } from '../domain/errors';
import { IAccountRepository } from '../repositories/account.repository';
import { ICategoryRepository } from '../repositories/category.repository';
import { ITransactionRepository } from '../repositories/transaction.repository';

export interface CreateAccountDTO {
  name: string;
  type: AccountType;
  initialBalancePaise?: number;
  currency?: string;
}

export interface CreateCategoryDTO {
  name: string;
  type: CategoryType;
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

export class LedgerService {
  constructor(
    private accountRepo: IAccountRepository,
    private categoryRepo: ICategoryRepository,
    private transactionRepo: ITransactionRepository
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
    return this.categoryRepo.create({
      name: dto.name,
      type: dto.type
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
}
