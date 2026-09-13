import { Transaction, TransactionType } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface ITransactionRepository {
  create(transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Transaction;
  findById(id: string): Transaction | undefined;
  findAll(): Transaction[];
  findByAccountId(accountId: string): Transaction[];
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
      description: data.description.trim(),
      categoryId: data.categoryId,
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

  clear(): void {
    this.transactions.clear();
    this.idCounter = 1;
  }
}
