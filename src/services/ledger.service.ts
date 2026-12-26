import {
  Account,
  AccountType,
  Category,
  CategoryType,
  Transaction,
  TransactionType,
  Budget,
  BudgetProgress,
  BudgetCapacity,
  CashFlowSummary,
  CategorySummary,
  CategorySummaryItem,
  Merchant,
  MerchantRecognitionResult,
  CreateMerchantDTO,
  UpdateMerchantDTO
} from '../domain/types';
import {
  ValidationError,
  NotFoundError,
  InsufficientFundsError,
  BudgetCapacityExceededError
} from '../domain/errors';
import { IAccountRepository } from '../repositories/account.repository';
import { ICategoryRepository } from '../repositories/category.repository';
import { ITransactionRepository } from '../repositories/transaction.repository';
import { IBudgetRepository } from '../repositories/budget.repository';
import { IMerchantRepository } from '../repositories/merchant.repository';
import { matchMerchant } from './merchant-normalizer';
import { mapMerchantToCategory } from './merchant-category-mapper';
import { IMerchantLogoResolver, LocalMerchantLogoResolver, MerchantLogoInfo, MerchantLogoResolvable } from './merchant-logo-resolver';
import { Bank, BankIdentificationResult, CreateBankDTO, UpdateBankDTO } from '../domain/types';
import { IBankRepository } from '../repositories/bank.repository';
import { matchBank } from './bank-normalizer';
import { IBankLogoResolver, CompositeBankLogoResolver, BankLogoInfo } from './bank-logo-resolver';
import { ISubscriptionRepository } from '../repositories/subscription.repository';
import { IDepositRepository } from '../repositories/deposit.repository';

export interface CreateAccountDTO {
  name: string;
  type: AccountType;
  initialBalancePaise?: number;
  currency?: string;
  bankId?: string | null;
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
  categoryId?: string | null;
  merchantId?: string | null;
  notes?: string;
}

export interface CreateBudgetDTO {
  categoryId: string;
  amountPaise: number;
  month: string; // YYYY-MM
}

export interface UpdateAccountDTO {
  name?: string;
  type?: AccountType;
  currency?: string;
  bankId?: string | null;
  balancePaise?: any; // For rejecting direct balance edit
}

export interface UpdateCategoryDTO {
  name?: string;
  type?: CategoryType;
  parentId?: string | null;
}

export interface UpdateTransactionDTO {
  accountId?: string;
  toAccountId?: string;
  type?: TransactionType;
  amountPaise?: number;
  date?: string;
  description?: string;
  categoryId?: string | null;
  merchantId?: string | null;
  notes?: string;
}

export interface UpdateBudgetDTO {
  categoryId?: string;
  amountPaise?: number;
  month?: string;
}

function isStandardAssetAccount(account: Account): boolean {
  return (
    account.type === AccountType.SAVINGS ||
    account.type === AccountType.CHECKING ||
    account.type === AccountType.CASH_WALLET
  );
}

export class LedgerService {
  private logoResolver: IMerchantLogoResolver;
  private bankLogoResolver: IBankLogoResolver;

  constructor(
    private accountRepo: IAccountRepository,
    private categoryRepo: ICategoryRepository,
    private transactionRepo: ITransactionRepository,
    private budgetRepo?: IBudgetRepository,
    private merchantRepo?: IMerchantRepository,
    logoResolver?: IMerchantLogoResolver,
    private bankRepo?: IBankRepository,
    bankLogoResolver?: IBankLogoResolver,
    private subscriptionRepo?: ISubscriptionRepository,
    private depositRepo?: IDepositRepository
  ) {
    this.logoResolver = logoResolver || new LocalMerchantLogoResolver();
    this.bankLogoResolver = bankLogoResolver || new CompositeBankLogoResolver();
  }

  createAccount(dto: CreateAccountDTO): Account {
    let resolvedBankId: string | undefined = undefined;

    if ('bankId' in dto) {
      if (dto.bankId === null) {
        // State B: Explicit null -> Explicit unlink; never auto-identify
        resolvedBankId = undefined;
      } else if (typeof dto.bankId === 'string' && dto.bankId.trim() !== '') {
        // State C: Explicit bankId -> Validate and use
        const bId = dto.bankId.trim();
        if (this.bankRepo) {
          const bank = this.bankRepo.findById(bId);
          if (!bank) {
            throw new NotFoundError(`Bank not found: ${bId}`);
          }
        }
        resolvedBankId = bId;
      }
    } else {
      // State A: bankId omitted -> Deterministic identification may run
      const bankIdent = this.identifyBank(dto.name);
      resolvedBankId = bankIdent.bankId || undefined;
    }

    return this.accountRepo.create({
      name: dto.name,
      type: dto.type,
      balancePaise: dto.initialBalancePaise ?? 0,
      currency: dto.currency || 'INR',
      bankId: resolvedBankId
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

  updateAccount(id: string, dto: UpdateAccountDTO): Account {
    if (dto.balancePaise !== undefined) {
      throw new ValidationError('Account balance cannot be edited directly. Balances are derived from transactions.');
    }
    const acc = this.accountRepo.findById(id);
    if (!acc) {
      throw new NotFoundError(`Account not found: ${id}`);
    }

    let updatedBankId: string | undefined | null = acc.bankId;
    if ('bankId' in dto) {
      if (dto.bankId === null) {
        // Explicit null -> Explicit unlink
        updatedBankId = null;
      } else if (typeof dto.bankId === 'string' && dto.bankId.trim() !== '') {
        // Explicit bankId -> Validate and assign
        const bId = dto.bankId.trim();
        if (this.bankRepo) {
          const bank = this.bankRepo.findById(bId);
          if (!bank) {
            throw new NotFoundError(`Bank not found: ${bId}`);
          }
        }
        updatedBankId = bId;
      }
    } else {
      // bankId omitted -> Authoritatively preserve existing bank link (never overwrite during unrelated updates!)
      updatedBankId = acc.bankId;
    }

    return this.accountRepo.update(id, {
      name: dto.name,
      type: dto.type,
      currency: dto.currency,
      bankId: updatedBankId
    });
  }

  deleteAccount(id: string): boolean {
    const acc = this.accountRepo.findById(id);
    if (!acc) {
      throw new NotFoundError(`Account not found: ${id}`);
    }
    const txs = this.transactionRepo.findByAccountId(id);
    if (txs.length > 0) {
      throw new ValidationError(`Cannot delete account '${acc.name}' with existing transaction history (${txs.length} transactions).`);
    }
    if (this.subscriptionRepo) {
      const subCount = this.subscriptionRepo.countByAccountId(id);
      if (subCount > 0) {
        throw new ValidationError(
          `Cannot delete account '${acc.name}' because it is referenced by ${subCount} subscription(s).`
        );
      }
    }
    if (this.depositRepo) {
      const depCount = this.depositRepo.countByAccountId(id);
      if (depCount > 0) {
        throw new ValidationError(
          `Cannot delete account '${acc.name}' because it is linked to ${depCount} bank deposit(s).`
        );
      }
    }
    return this.accountRepo.delete(id);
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

  updateCategory(id: string, dto: UpdateCategoryDTO): Category {
    const cat = this.categoryRepo.findById(id);
    if (!cat) {
      throw new NotFoundError(`Category not found: ${id}`);
    }

    if (dto.type !== undefined && dto.type !== cat.type) {
      // Check if transactions exist
      const txs = this.transactionRepo.findAll().filter(t => t.categoryId === id);
      if (txs.length > 0) {
        throw new ValidationError(
          `Cannot change type of category '${cat.name}' because it is referenced by ${txs.length} transaction(s).`
        );
      }
      // Check if budgets exist
      if (this.budgetRepo) {
        const budgets = this.budgetRepo.findAll().filter(b => b.categoryId === id);
        if (budgets.length > 0) {
          throw new ValidationError(
            `Cannot change type of category '${cat.name}' because it is referenced by ${budgets.length} budget(s).`
          );
        }
      }
      // Check if child categories exist
      const children = this.categoryRepo.findAll().filter(c => c.parentId === id);
      if (children.length > 0) {
        throw new ValidationError(
          `Cannot change type of category '${cat.name}' because child categories depend on it.`
        );
      }
    }

    if (this.categoryRepo.update) {
      return this.categoryRepo.update(id, dto);
    }
    throw new Error('update not supported by category repository.');
  }

  deleteCategory(id: string): boolean {
    const cat = this.categoryRepo.findById(id);
    if (!cat) {
      throw new NotFoundError(`Category not found: ${id}`);
    }

    // Reject if referenced by transactions
    const txs = this.transactionRepo.findAll().filter(t => t.categoryId === id);
    if (txs.length > 0) {
      throw new ValidationError(
        `Cannot delete category '${cat.name}' because it is referenced by ${txs.length} transaction(s).`
      );
    }

    // Reject if referenced by budgets
    if (this.budgetRepo) {
      const budgets = this.budgetRepo.findAll().filter(b => b.categoryId === id);
      if (budgets.length > 0) {
        throw new ValidationError(
          `Cannot delete category '${cat.name}' because it is referenced by ${budgets.length} budget(s).`
        );
      }
    }

    // Reject if has subcategories
    const children = this.categoryRepo.findAll().filter(c => c.parentId === id);
    if (children.length > 0) {
      throw new ValidationError(
        `Cannot delete category '${cat.name}' because it has ${children.length} subcategory/subcategories.`
      );
    }

    const deleted = this.categoryRepo.delete(id);
    if (deleted && this.subscriptionRepo) {
      this.subscriptionRepo.clearCategoryReferences(id);
    }
    return deleted;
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

    // 6. Resolve merchant association according to strict override semantics
    let resolvedMerchantId: string | undefined = undefined;
    let resolvedMerchantCanonicalName: string | null = null;
    if ('merchantId' in dto) {
      if (dto.merchantId === null) {
        // Case B: Explicit null -> Unlinked, do not run recognition
        resolvedMerchantId = undefined;
      } else if (typeof dto.merchantId === 'string' && dto.merchantId.trim() !== '') {
        // Case C: Explicit merchantId -> Validate and use
        const mId = dto.merchantId.trim();
        const m = this.merchantRepo ? this.merchantRepo.findById(mId) : undefined;
        if (!m) {
          throw new NotFoundError(`Merchant not found: ${mId}`);
        }
        resolvedMerchantId = mId;
        resolvedMerchantCanonicalName = m.canonicalName;
      }
    } else {
      // Case A: merchantId omitted -> Automatically run deterministic recognition
      const rec = this.recognizeMerchant(dto.description);
      resolvedMerchantId = rec.merchantId || undefined;
      resolvedMerchantCanonicalName = rec.canonicalName;
    }

    // 6.5. Resolve category association according to strict user override semantics (Milestone 3.1)
    let resolvedCategoryId: string | undefined = undefined;
    if ('categoryId' in dto) {
      if (dto.categoryId === null) {
        // State B: Explicit null -> User explicitly wants transaction uncategorized
        resolvedCategoryId = undefined;
      } else if (typeof dto.categoryId === 'string' && dto.categoryId.trim() !== '') {
        // State C: Explicit categoryId -> User explicitly selected category
        resolvedCategoryId = dto.categoryId.trim();
      }
    } else {
      // State A: categoryId omitted -> Automatic categorization MAY run only for EXPENSE
      if (dto.type === TransactionType.EXPENSE && resolvedMerchantCanonicalName) {
        const mapping = mapMerchantToCategory(
          resolvedMerchantCanonicalName,
          dto.description,
          this.categoryRepo.findAll()
        );
        if (mapping.categoryId) {
          resolvedCategoryId = mapping.categoryId;
        }
      }
    }

    // 7. Persist transaction record (with rollback if persistence fails)
    try {
      return this.transactionRepo.create({
        accountId: dto.accountId,
        toAccountId: dto.toAccountId,
        type: dto.type,
        amountPaise: dto.amountPaise,
        currency: account.currency,
        date: dto.date,
        description: dto.description,
        categoryId: resolvedCategoryId,
        merchantId: resolvedMerchantId,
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

  updateTransaction(id: string, dto: UpdateTransactionDTO): Transaction {
    const oldTx = this.transactionRepo.findById(id);
    if (!oldTx) {
      throw new NotFoundError(`Transaction not found: ${id}`);
    }

    const newAccountId = dto.accountId !== undefined ? dto.accountId : oldTx.accountId;
    const newType = dto.type !== undefined ? dto.type : oldTx.type;
    const newToAccountId = newType === TransactionType.TRANSFER
      ? (dto.toAccountId !== undefined ? dto.toAccountId : oldTx.toAccountId)
      : undefined;
    const newAmountPaise = dto.amountPaise !== undefined ? dto.amountPaise : oldTx.amountPaise;
    const newDate = dto.date !== undefined ? dto.date : oldTx.date;
    const newDescription = dto.description !== undefined ? dto.description : oldTx.description;
    let newCategoryId: string | undefined = undefined;
    if ('categoryId' in dto) {
      if (dto.categoryId === null) {
        newCategoryId = undefined;
      } else if (typeof dto.categoryId === 'string' && dto.categoryId.trim() !== '') {
        newCategoryId = dto.categoryId.trim();
      }
    } else {
      // categoryId omitted: preserve user's existing category (authoritative)
      newCategoryId = oldTx.categoryId;
    }
    const newNotes = dto.notes !== undefined ? (dto.notes || undefined) : oldTx.notes;

    // 1. Pre-validate fields
    if (!Number.isInteger(newAmountPaise) || newAmountPaise <= 0) {
      throw new ValidationError('Amount must be a strictly positive integer in paise.');
    }
    if (!newDate || isNaN(Date.parse(newDate))) {
      throw new ValidationError('Valid transaction date (YYYY-MM-DD) is required.');
    }
    if (!newDescription || newDescription.trim() === '') {
      throw new ValidationError('Transaction description is required.');
    }

    // 2. Validate accounts existence
    const newAccount = this.accountRepo.findById(newAccountId);
    if (!newAccount) {
      throw new NotFoundError(`Source account not found: ${newAccountId}`);
    }

    if (newType === TransactionType.TRANSFER) {
      if (!newToAccountId || newToAccountId.trim() === '') {
        throw new ValidationError('Transfer requires a destination account (toAccountId).');
      }
      if (newAccountId === newToAccountId) {
        throw new ValidationError('Source and destination accounts must be distinct.');
      }
      const newToAccount = this.accountRepo.findById(newToAccountId);
      if (!newToAccount) {
        throw new NotFoundError(`Destination account not found: ${newToAccountId}`);
      }
    }

    // 3. Validate category if provided
    if (newCategoryId) {
      const cat = this.categoryRepo.findById(newCategoryId);
      if (!cat) {
        throw new NotFoundError(`Category not found: ${newCategoryId}`);
      }
      if (newType === TransactionType.INCOME && cat.type !== CategoryType.INCOME) {
        throw new ValidationError(`Category '${cat.name}' is an EXPENSE category, but transaction is INCOME.`);
      }
      if (newType === TransactionType.EXPENSE && cat.type !== CategoryType.EXPENSE) {
        throw new ValidationError(`Category '${cat.name}' is an INCOME category, but transaction is EXPENSE.`);
      }
    }

    // 4. Snapshot current balances of all involved accounts for rollback guarantee
    const involvedAccountIds = new Set<string>([oldTx.accountId, newAccountId]);
    if (oldTx.toAccountId) involvedAccountIds.add(oldTx.toAccountId);
    if (newToAccountId) involvedAccountIds.add(newToAccountId);

    const initialBalances = new Map<string, number>();
    for (const accId of involvedAccountIds) {
      const acc = this.accountRepo.findById(accId);
      if (acc) initialBalances.set(accId, acc.balancePaise);
    }

    const rollbackBalances = () => {
      for (const [accId, bal] of initialBalances.entries()) {
        const current = this.accountRepo.findById(accId);
        if (current) {
          this.accountRepo.updateBalance(accId, bal - current.balancePaise);
        }
      }
    };

    try {
      // Step A: Reverse old transaction balance effect
      if (oldTx.type === TransactionType.INCOME) {
        const oldAcc = this.accountRepo.findById(oldTx.accountId)!;
        if (isStandardAssetAccount(oldAcc) && !(newAccountId === oldTx.accountId && newType === TransactionType.INCOME)) {
          if (oldAcc.balancePaise < oldTx.amountPaise) {
            throw new InsufficientFundsError(oldAcc.balancePaise, oldTx.amountPaise);
          }
        }
        this.accountRepo.updateBalance(oldTx.accountId, -oldTx.amountPaise);
      } else if (oldTx.type === TransactionType.EXPENSE) {
        this.accountRepo.updateBalance(oldTx.accountId, oldTx.amountPaise);
      } else if (oldTx.type === TransactionType.TRANSFER) {
        const oldDest = this.accountRepo.findById(oldTx.toAccountId!)!;
        if (isStandardAssetAccount(oldDest) && !(newToAccountId === oldTx.toAccountId && newType === TransactionType.TRANSFER)) {
          if (oldDest.balancePaise < oldTx.amountPaise) {
            throw new InsufficientFundsError(oldDest.balancePaise, oldTx.amountPaise);
          }
        }
        this.accountRepo.updateBalance(oldTx.toAccountId!, -oldTx.amountPaise);
        this.accountRepo.updateBalance(oldTx.accountId, oldTx.amountPaise);
      }

      // Step B: Apply new transaction balance effect with fund validation
      const postRevAccount = this.accountRepo.findById(newAccountId)!;
      const isStandard = isStandardAssetAccount(postRevAccount);

      if (newType === TransactionType.EXPENSE) {
        if (isStandard && postRevAccount.balancePaise < newAmountPaise) {
          throw new InsufficientFundsError(postRevAccount.balancePaise, newAmountPaise);
        }
        this.accountRepo.updateBalance(newAccountId, -newAmountPaise);
      } else if (newType === TransactionType.TRANSFER) {
        if (isStandard && postRevAccount.balancePaise < newAmountPaise) {
          throw new InsufficientFundsError(postRevAccount.balancePaise, newAmountPaise);
        }
        this.accountRepo.updateBalance(newAccountId, -newAmountPaise);
        this.accountRepo.updateBalance(newToAccountId!, newAmountPaise);
      } else if (newType === TransactionType.INCOME) {
        this.accountRepo.updateBalance(newAccountId, newAmountPaise);
      }

      // Check all involved accounts to ensure no standard account ended up negative
      for (const accId of involvedAccountIds) {
        const a = this.accountRepo.findById(accId)!;
        if (isStandardAssetAccount(a) && a.balancePaise < 0) {
          throw new InsufficientFundsError(initialBalances.get(accId) || 0, Math.abs(a.balancePaise));
        }
      }

      // Resolve updated merchantId according to strict override semantics
      let updatedMerchantId: string | undefined | null = oldTx.merchantId;
      if ('merchantId' in dto) {
        if (dto.merchantId === null) {
          // Explicit null -> Clear merchant
          updatedMerchantId = null;
        } else if (typeof dto.merchantId === 'string' && dto.merchantId.trim() !== '') {
          // Explicit merchantId -> Validate and assign
          const mId = dto.merchantId.trim();
          if (this.merchantRepo && !this.merchantRepo.findById(mId)) {
            throw new NotFoundError(`Merchant not found: ${mId}`);
          }
          updatedMerchantId = mId;
        }
      } else if (dto.description !== undefined && dto.description.trim() !== oldTx.description) {
        // Description changed and merchantId was omitted -> Re-run deterministic recognition
        const rec = this.recognizeMerchant(dto.description);
        updatedMerchantId = rec.merchantId || null;
      }

      // If categoryId was omitted and transaction was uncategorized and is EXPENSE:
      if (!('categoryId' in dto) && !newCategoryId && newType === TransactionType.EXPENSE) {
        let mName: string | null = null;
        if (updatedMerchantId && this.merchantRepo) {
          mName = this.merchantRepo.findById(updatedMerchantId)?.canonicalName || null;
        } else {
          mName = this.recognizeMerchant(newDescription).canonicalName;
        }
        if (mName) {
          const mapping = mapMerchantToCategory(mName, newDescription, this.categoryRepo.findAll());
          if (mapping.categoryId) {
            newCategoryId = mapping.categoryId;
          }
        }
      }

      // Step C: Persist updated transaction record
      return this.transactionRepo.update(id, {
        accountId: newAccountId,
        toAccountId: newToAccountId,
        type: newType,
        amountPaise: newAmountPaise,
        date: newDate,
        description: newDescription,
        categoryId: newCategoryId,
        merchantId: updatedMerchantId as any,
        notes: newNotes,
        currency: newAccount.currency
      });
    } catch (err) {
      rollbackBalances();
      throw err;
    }
  }

  deleteTransaction(id: string): boolean {
    const tx = this.transactionRepo.findById(id);
    if (!tx) {
      throw new NotFoundError(`Transaction not found: ${id}`);
    }

    const involvedAccountIds = new Set<string>([tx.accountId]);
    if (tx.toAccountId) involvedAccountIds.add(tx.toAccountId);

    const initialBalances = new Map<string, number>();
    for (const accId of involvedAccountIds) {
      const acc = this.accountRepo.findById(accId);
      if (acc) initialBalances.set(accId, acc.balancePaise);
    }

    const rollbackBalances = () => {
      for (const [accId, bal] of initialBalances.entries()) {
        const current = this.accountRepo.findById(accId);
        if (current) {
          this.accountRepo.updateBalance(accId, bal - current.balancePaise);
        }
      }
    };

    try {
      if (tx.type === TransactionType.INCOME) {
        const acc = this.accountRepo.findById(tx.accountId)!;
        if (isStandardAssetAccount(acc) && acc.balancePaise < tx.amountPaise) {
          throw new InsufficientFundsError(acc.balancePaise, tx.amountPaise);
        }
        this.accountRepo.updateBalance(tx.accountId, -tx.amountPaise);
      } else if (tx.type === TransactionType.EXPENSE) {
        this.accountRepo.updateBalance(tx.accountId, tx.amountPaise);
      } else if (tx.type === TransactionType.TRANSFER) {
        const dest = this.accountRepo.findById(tx.toAccountId!)!;
        if (isStandardAssetAccount(dest) && dest.balancePaise < tx.amountPaise) {
          throw new InsufficientFundsError(dest.balancePaise, tx.amountPaise);
        }
        this.accountRepo.updateBalance(tx.toAccountId!, -tx.amountPaise);
        this.accountRepo.updateBalance(tx.accountId, tx.amountPaise);
      }

      return this.transactionRepo.delete(id);
    } catch (err) {
      rollbackBalances();
      throw err;
    }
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
   * Available owned cash across SAVINGS, CHECKING, and CASH_WALLET accounts.
   * CREDIT_CARD accounts are strictly excluded.
   */
  getAvailableCashPaise(): number {
    const eligibleTypes = new Set([AccountType.SAVINGS, AccountType.CHECKING, AccountType.CASH_WALLET]);
    return this.accountRepo
      .findAll()
      .filter(acc => eligibleTypes.has(acc.type))
      .reduce((sum, acc) => sum + acc.balancePaise, 0);
  }

  /**
   * Monthly operating income strictly sums only TransactionType.INCOME for that month,
   * excluding transfers and transactions in other months.
   */
  getMonthlyOperatingIncomePaise(month: string): number {
    if (!month || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) {
      return 0;
    }
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    const lastDay = new Date(year, monthNum, 0).getDate();
    const startDate = `${month}-01`;
    const endDate = `${month}-${lastDay.toString().padStart(2, '0')}`;

    return this.transactionRepo
      .findAll()
      .filter(t => t.date >= startDate && t.date <= endDate && t.type === TransactionType.INCOME)
      .reduce((sum, t) => sum + t.amountPaise, 0);
  }

  /**
   * Retrieves budget capacity details for a selected month
   */
  getBudgetCapacity(month: string): BudgetCapacity {
    const monthlyIncomePaise = this.getMonthlyOperatingIncomePaise(month);
    const availableCashPaise = this.getAvailableCashPaise();
    const alreadyPlannedPaise = this.budgetRepo
      ? this.budgetRepo.findByMonth(month).reduce((sum, b) => sum + b.amountPaise, 0)
      : 0;
    const maximumAllowedPaise = Math.max(0, Math.min(monthlyIncomePaise, availableCashPaise));
    const remainingCapacityPaise = Math.max(0, maximumAllowedPaise - alreadyPlannedPaise);

    return {
      month,
      monthlyIncomePaise,
      availableCashPaise,
      alreadyPlannedPaise,
      maximumAllowedPaise,
      remainingCapacityPaise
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

    if (!dto.month || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(dto.month)) {
      throw new ValidationError('Budget month must be in YYYY-MM format.');
    }
    if (!Number.isInteger(dto.amountPaise) || dto.amountPaise <= 0) {
      throw new ValidationError('Budget amount must be a strictly positive integer in paise.');
    }

    // Hard Budget Affordability Rule:
    // Total planned budgets for the month <= monthly income AND <= available cash
    const monthlyIncomePaise = this.getMonthlyOperatingIncomePaise(dto.month);
    const availableCashPaise = this.getAvailableCashPaise();
    const existingBudgets = this.budgetRepo.findByMonth(dto.month);
    const existingBudgetedPaise = existingBudgets.reduce((sum, b) => sum + b.amountPaise, 0);
    const totalPlannedBudgetPaise = existingBudgetedPaise + dto.amountPaise;

    const incomeFailed = totalPlannedBudgetPaise > monthlyIncomePaise;
    const cashFailed = totalPlannedBudgetPaise > availableCashPaise;

    if (incomeFailed || cashFailed) {
      const reasons: ('MONTHLY_INCOME' | 'AVAILABLE_CASH')[] = [];
      if (incomeFailed) reasons.push('MONTHLY_INCOME');
      if (cashFailed) reasons.push('AVAILABLE_CASH');

      const maximumAllowedPaise = Math.max(0, Math.min(monthlyIncomePaise, availableCashPaise));
      const shortfallPaise = totalPlannedBudgetPaise - maximumAllowedPaise;

      throw new BudgetCapacityExceededError({
        reasons,
        monthlyIncomePaise,
        availableCashPaise,
        existingBudgetedPaise,
        proposedBudgetPaise: dto.amountPaise,
        totalPlannedBudgetPaise,
        maximumAllowedPaise,
        shortfallPaise
      });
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

  updateBudget(id: string, dto: UpdateBudgetDTO): Budget {
    if (!this.budgetRepo) {
      throw new Error('Budget repository not configured.');
    }
    const budget = this.budgetRepo.findById(id);
    if (!budget) {
      throw new NotFoundError(`Budget not found: ${id}`);
    }

    if (dto.categoryId !== undefined) {
      const cat = this.categoryRepo.findById(dto.categoryId);
      if (!cat) {
        throw new NotFoundError(`Category not found: ${dto.categoryId}`);
      }
      if (cat.type !== CategoryType.EXPENSE) {
        throw new ValidationError(
          `Budget can only be created for EXPENSE categories. '${cat.name}' is an ${cat.type} category.`
        );
      }
    }

    const targetMonth = dto.month !== undefined ? dto.month.trim() : budget.month;
    const newAmountPaise = dto.amountPaise !== undefined ? dto.amountPaise : budget.amountPaise;

    if (dto.month !== undefined && !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(targetMonth)) {
      throw new ValidationError('Budget month must be in YYYY-MM format.');
    }
    if (dto.amountPaise !== undefined && (!Number.isInteger(newAmountPaise) || newAmountPaise <= 0)) {
      throw new ValidationError('Budget amount must be a strictly positive integer in paise.');
    }

    // Hard Budget Affordability Rule for updates:
    // NEW TOTAL = CURRENT TOTAL - OLD BUDGET AMOUNT + NEW BUDGET AMOUNT (never double-count)
    const monthlyIncomePaise = this.getMonthlyOperatingIncomePaise(targetMonth);
    const availableCashPaise = this.getAvailableCashPaise();
    const existingBudgets = this.budgetRepo.findByMonth(targetMonth);
    const existingBudgetedPaise = existingBudgets
      .filter(b => b.id !== id)
      .reduce((sum, b) => sum + b.amountPaise, 0);
    const totalPlannedBudgetPaise = existingBudgetedPaise + newAmountPaise;

    const incomeFailed = totalPlannedBudgetPaise > monthlyIncomePaise;
    const cashFailed = totalPlannedBudgetPaise > availableCashPaise;

    if (incomeFailed || cashFailed) {
      const reasons: ('MONTHLY_INCOME' | 'AVAILABLE_CASH')[] = [];
      if (incomeFailed) reasons.push('MONTHLY_INCOME');
      if (cashFailed) reasons.push('AVAILABLE_CASH');

      const maximumAllowedPaise = Math.max(0, Math.min(monthlyIncomePaise, availableCashPaise));
      const shortfallPaise = totalPlannedBudgetPaise - maximumAllowedPaise;

      throw new BudgetCapacityExceededError({
        reasons,
        monthlyIncomePaise,
        availableCashPaise,
        existingBudgetedPaise,
        proposedBudgetPaise: newAmountPaise,
        totalPlannedBudgetPaise,
        maximumAllowedPaise,
        shortfallPaise
      });
    }

    return this.budgetRepo.update(id, dto);
  }

  deleteBudget(id: string): boolean {
    if (!this.budgetRepo) {
      throw new Error('Budget repository not configured.');
    }
    const budget = this.budgetRepo.findById(id);
    if (!budget) {
      throw new NotFoundError(`Budget not found: ${id}`);
    }
    return this.budgetRepo.delete(id);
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
        id: budget.id,
        categoryId: budget.categoryId,
        month: budget.month,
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

  /**
   * Merchant Management & Recognition (Milestone 3)
   */
  createMerchant(dto: CreateMerchantDTO): Merchant {
    if (!this.merchantRepo) {
      throw new Error('Merchant repository not configured.');
    }
    if (!dto.canonicalName || dto.canonicalName.trim() === '') {
      throw new ValidationError('Merchant canonical name is required.');
    }
    return this.merchantRepo.create({
      canonicalName: dto.canonicalName.trim(),
      aliases: dto.aliases,
      logoKey: dto.logoKey,
      logoUrl: dto.logoUrl
    });
  }

  getMerchants(): Merchant[] {
    if (!this.merchantRepo) return [];
    return this.merchantRepo.findAll();
  }

  getMerchantById(id: string): Merchant {
    if (!this.merchantRepo) {
      throw new NotFoundError(`Merchant not found: ${id}`);
    }
    const merchant = this.merchantRepo.findById(id);
    if (!merchant) {
      throw new NotFoundError(`Merchant not found: ${id}`);
    }
    return merchant;
  }

  updateMerchant(id: string, dto: UpdateMerchantDTO): Merchant {
    if (!this.merchantRepo) {
      throw new Error('Merchant repository not configured.');
    }
    const merchant = this.merchantRepo.findById(id);
    if (!merchant) {
      throw new NotFoundError(`Merchant not found: ${id}`);
    }
    if (dto.canonicalName !== undefined && dto.canonicalName.trim() === '') {
      throw new ValidationError('Merchant canonical name cannot be empty.');
    }
    return this.merchantRepo.update(id, dto);
  }

  deleteMerchant(id: string): boolean {
    if (!this.merchantRepo) {
      throw new Error('Merchant repository not configured.');
    }
    const merchant = this.merchantRepo.findById(id);
    if (!merchant) {
      throw new NotFoundError(`Merchant not found: ${id}`);
    }
    // Safe deletion invariant: prevent deletion if referenced by any transaction
    const isReferenced = this.transactionRepo.findAll().some(t => t.merchantId === id);
    if (isReferenced) {
      throw new ValidationError('Cannot delete merchant: referenced by existing transactions.');
    }
    const deleted = this.merchantRepo.delete(id);
    if (deleted && this.subscriptionRepo) {
      this.subscriptionRepo.clearMerchantReferences(id);
    }
    return deleted;
  }

  recognizeMerchant(description: string): MerchantRecognitionResult {
    if (!this.merchantRepo || !description || description.trim() === '') {
      return { merchantId: null, canonicalName: null };
    }
    const merchants = this.merchantRepo.findAll();
    return matchMerchant(description, merchants);
  }

  /**
   * Re-runs merchant recognition on existing non-transfer transactions where merchantId is missing (Unknown).
   * Strictly metadata-only: never alters amounts, balances, dates, categories, or raw descriptions.
   */
  backfillTransactionMerchants(): { scanned: number; updated: number; updatedIds: string[] } {
    if (!this.merchantRepo) {
      return { scanned: 0, updated: 0, updatedIds: [] };
    }
    const allTxs = this.transactionRepo.findAll();
    const updatedIds: string[] = [];
    let scanned = 0;

    for (const tx of allTxs) {
      if (tx.type === TransactionType.TRANSFER || tx.merchantId) {
        continue;
      }
      scanned++;
      const rec = this.recognizeMerchant(tx.description);
      if (rec.merchantId) {
        this.transactionRepo.update(tx.id, { merchantId: rec.merchantId });
        updatedIds.push(tx.id);
      }
    }

    return { scanned, updated: updatedIds.length, updatedIds };
  }

  categorizeMerchant(description: string): {
    merchant: string | null;
    merchantId: string | null;
    category: string | null;
    categoryId: string | null;
  } {
    if (!description || description.trim() === '') {
      return {
        merchant: null,
        merchantId: null,
        category: null,
        categoryId: null
      };
    }

    const rec = this.recognizeMerchant(description);
    if (!rec.merchantId || !rec.canonicalName) {
      return {
        merchant: null,
        merchantId: null,
        category: null,
        categoryId: null
      };
    }

    const mapping = mapMerchantToCategory(rec.canonicalName, description, this.categoryRepo.findAll());
    return {
      merchant: rec.canonicalName,
      merchantId: rec.merchantId,
      category: mapping.categoryName,
      categoryId: mapping.categoryId
    };
  }

  resolveMerchantLogo(merchantOrId: string | MerchantLogoResolvable): MerchantLogoInfo | null {
    if (!merchantOrId) return null;
    if (typeof merchantOrId === 'string') {
      if (!this.merchantRepo) return null;
      const m = this.merchantRepo.findById(merchantOrId);
      if (!m) return null;
      return this.logoResolver.resolve(m);
    }
    return this.logoResolver.resolve(merchantOrId);
  }

  /**
   * Bank Management & Identification (Milestone 3.2)
   */
  createBank(dto: CreateBankDTO): Bank {
    if (!this.bankRepo) {
      throw new Error('Bank repository not configured.');
    }
    if (!dto.canonicalName || dto.canonicalName.trim() === '') {
      throw new ValidationError('Bank canonical name is required.');
    }
    return this.bankRepo.create({
      canonicalName: dto.canonicalName.trim(),
      aliases: dto.aliases,
      domain: dto.domain,
      logoKey: dto.logoKey,
      logoUrl: dto.logoUrl
    });
  }

  getBanks(): Bank[] {
    if (!this.bankRepo) return [];
    return this.bankRepo.findAll();
  }

  getBankById(id: string): Bank {
    if (!this.bankRepo) {
      throw new NotFoundError(`Bank not found: ${id}`);
    }
    const bank = this.bankRepo.findById(id);
    if (!bank) {
      throw new NotFoundError(`Bank not found: ${id}`);
    }
    return bank;
  }

  updateBank(id: string, dto: UpdateBankDTO): Bank {
    if (!this.bankRepo) {
      throw new Error('Bank repository not configured.');
    }
    const bank = this.bankRepo.findById(id);
    if (!bank) {
      throw new NotFoundError(`Bank not found: ${id}`);
    }
    if (dto.canonicalName !== undefined && dto.canonicalName.trim() === '') {
      throw new ValidationError('Bank canonical name cannot be empty.');
    }
    return this.bankRepo.update(id, dto);
  }

  deleteBank(id: string): boolean {
    if (!this.bankRepo) {
      throw new Error('Bank repository not configured.');
    }
    const bank = this.bankRepo.findById(id);
    if (!bank) {
      throw new NotFoundError(`Bank not found: ${id}`);
    }
    // Strict deletion invariant: prevent deletion if referenced by any active account or deposit
    const isReferenced = this.accountRepo.findAll().some(a => a.bankId === id);
    if (isReferenced) {
      throw new ValidationError('Cannot delete bank: referenced by existing accounts.');
    }
    if (this.depositRepo && this.depositRepo.countByBankId(id) > 0) {
      throw new ValidationError('Cannot delete bank: referenced by existing deposits.');
    }
    return this.bankRepo.delete(id);
  }

  identifyBank(nameOrDescription: string): BankIdentificationResult {
    if (!this.bankRepo || !nameOrDescription || nameOrDescription.trim() === '') {
      return { bankId: null, canonicalName: null };
    }
    const banks = this.bankRepo.findAll();
    return matchBank(nameOrDescription, banks);
  }

  resolveBankLogo(bankOrId: string | Bank): BankLogoInfo | null {
    if (!bankOrId) return null;
    if (typeof bankOrId === 'string') {
      if (!this.bankRepo) return null;
      const b = this.bankRepo.findById(bankOrId);
      if (!b) return null;
      return this.bankLogoResolver.resolve(b);
    }
    return this.bankLogoResolver.resolve(bankOrId);
  }
}

