import { Transaction, TransactionType } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface ITransactionRepository {
  create(transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Transaction;
  findById(id: string): Transaction | undefined;
  findAll(): Transaction[];
  findByAccountId(accountId: string): Transaction[];
  update(id: string, updates: Partial<Omit<Transaction, 'id' | 'createdAt'>>): Transaction;
  delete(id: string): boolean;
  clear(): void;
}

export class InMemoryTransactionRepository implements ITransactionRepository {
  private transactions: Map<string, Transaction> = new Map();
  private idCounter = 1;

  create(data: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Transaction {
    if (!data.accountId || data.accountId.trim() === '') {
      throw new ValidationError('Account ID is required.');
    }
    if (!Object.values(TransactionType).includes(data.type)) {
      throw new ValidationError(`Invalid transaction type: ${data.type}`);
    }
    if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
      throw new ValidationError('Amount must be a strictly positive integer in paise.');
    }
    if (!data.date || isNaN(Date.parse(data.date))) {
      throw new ValidationError('Valid transaction date (YYYY-MM-DD) is required.');
    }
    if (!data.description || data.description.trim() === '') {
      throw new ValidationError('Transaction description is required.');
    }

    if (data.type === TransactionType.TRANSFER) {
      if (!data.toAccountId || data.toAccountId.trim() === '') {
        throw new ValidationError('Target account (toAccountId) is required for transfers.');
      }
      if (data.accountId === data.toAccountId) {
        throw new ValidationError('Cannot transfer to the same account.');
      }
    }

    const now = new Date().toISOString();
    const id = `tx_${this.idCounter++}`;
    const transaction: Transaction = {
      id,
      accountId: data.accountId,
      toAccountId: data.toAccountId,
      type: data.type,
      amountPaise: data.amountPaise,
      currency: data.currency || 'INR',
      date: data.date,
      description: data.description,
      categoryId: data.categoryId,
      merchantId: data.merchantId,
      notes: data.notes?.trim(),
      createdAt: now,
      updatedAt: now
    };

    this.transactions.set(id, transaction);
    return { ...transaction };
  }

  findById(id: string): Transaction | undefined {
    const tx = this.transactions.get(id);
    return tx ? { ...tx } : undefined;
  }

  findAll(): Transaction[] {
    return Array.from(this.transactions.values())
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(tx => ({ ...tx }));
  }

  findByAccountId(accountId: string): Transaction[] {
    return this.findAll().filter(tx => tx.accountId === accountId || tx.toAccountId === accountId);
  }

  update(id: string, updates: Partial<Omit<Transaction, 'id' | 'createdAt'>>): Transaction {
    const tx = this.transactions.get(id);
    if (!tx) {
      throw new NotFoundError(`Transaction not found: ${id}`);
    }

    if (updates.accountId !== undefined) {
      if (!updates.accountId || updates.accountId.trim() === '') {
        throw new ValidationError('Account ID cannot be empty.');
      }
      tx.accountId = updates.accountId.trim();
    }

    if (updates.type !== undefined) {
      if (!Object.values(TransactionType).includes(updates.type)) {
        throw new ValidationError(`Invalid transaction type: ${updates.type}`);
      }
      tx.type = updates.type;
    }

    if (updates.amountPaise !== undefined) {
      if (!Number.isInteger(updates.amountPaise) || updates.amountPaise <= 0) {
        throw new ValidationError('Amount must be a strictly positive integer in paise.');
      }
      tx.amountPaise = updates.amountPaise;
    }

    if (updates.date !== undefined) {
      if (!updates.date || isNaN(Date.parse(updates.date))) {
        throw new ValidationError('Valid transaction date (YYYY-MM-DD) is required.');
      }
      tx.date = updates.date;
    }

    if (updates.description !== undefined) {
      if (!updates.description || updates.description.trim() === '') {
        throw new ValidationError('Transaction description cannot be empty.');
      }
      tx.description = updates.description;
    }

    if (updates.toAccountId !== undefined) {
      tx.toAccountId = updates.toAccountId ? updates.toAccountId.trim() : undefined;
    }

    if (tx.type === TransactionType.TRANSFER) {
      if (!tx.toAccountId || tx.toAccountId.trim() === '') {
        throw new ValidationError('Target account (toAccountId) is required for transfers.');
      }
      if (tx.accountId === tx.toAccountId) {
        throw new ValidationError('Cannot transfer to the same account.');
      }
    } else {
      if (updates.type !== undefined && updates.type !== TransactionType.TRANSFER) {
        tx.toAccountId = undefined;
      }
    }

    if ('categoryId' in updates) {
      tx.categoryId = updates.categoryId ? updates.categoryId.trim() : undefined;
    }

    if (updates.notes !== undefined) {
      tx.notes = updates.notes ? updates.notes.trim() : undefined;
    }

    if ('merchantId' in updates) {
      tx.merchantId = updates.merchantId ? updates.merchantId.trim() : undefined;
    }

    if (updates.currency !== undefined) {
      tx.currency = updates.currency.trim();
    }

    tx.updatedAt = new Date().toISOString();
    this.transactions.set(id, tx);
    return { ...tx };
  }

  delete(id: string): boolean {
    return this.transactions.delete(id);
  }

  clear(): void {
    this.transactions.clear();
    this.idCounter = 1;
  }
}
