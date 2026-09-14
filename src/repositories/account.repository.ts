import { Account, AccountType } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface IAccountRepository {
  create(account: Omit<Account, 'id' | 'createdAt' | 'updatedAt'>): Account;
  findById(id: string): Account | undefined;
  findAll(): Account[];
  updateBalance(id: string, deltaPaise: number): Account;
  update(id: string, updates: { name?: string; type?: AccountType; currency?: string; bankId?: string | null }): Account;
  delete(id: string): boolean;
  clear(): void;
}

export class InMemoryAccountRepository implements IAccountRepository {
  private accounts: Map<string, Account> = new Map();
  private idCounter = 1;

  create(data: Omit<Account, 'id' | 'createdAt' | 'updatedAt'>): Account {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Account name is required.');
    }
    if (!Object.values(AccountType).includes(data.type)) {
      throw new ValidationError(`Invalid account type: ${data.type}`);
    }
    if (!Number.isInteger(data.balancePaise)) {
      throw new ValidationError('Initial balance must be an integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `acc_${this.idCounter++}`;
    const account: Account = {
      id,
      name: data.name.trim(),
      type: data.type,
      balancePaise: data.balancePaise,
      currency: data.currency || 'INR',
      bankId: data.bankId ? data.bankId.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.accounts.set(id, account);
    return { ...account };
  }

  findById(id: string): Account | undefined {
    const acc = this.accounts.get(id);
    return acc ? { ...acc } : undefined;
  }

  findAll(): Account[] {
    return Array.from(this.accounts.values()).map(acc => ({ ...acc }));
  }

  updateBalance(id: string, deltaPaise: number): Account {
    if (!Number.isInteger(deltaPaise)) {
      throw new ValidationError('Balance change must be an integer in paise.');
    }
    const acc = this.accounts.get(id);
    if (!acc) {
      throw new NotFoundError(`Account not found: ${id}`);
    }

    acc.balancePaise += deltaPaise;
    acc.updatedAt = new Date().toISOString();
    this.accounts.set(id, acc);
    return { ...acc };
  }

  update(id: string, updates: { name?: string; type?: AccountType; currency?: string; bankId?: string | null }): Account {
    const acc = this.accounts.get(id);
    if (!acc) {
      throw new NotFoundError(`Account not found: ${id}`);
    }

    if (updates.name !== undefined) {
      if (!updates.name || updates.name.trim() === '') {
        throw new ValidationError('Account name cannot be empty.');
      }
      acc.name = updates.name.trim();
    }

    if (updates.type !== undefined) {
      if (!Object.values(AccountType).includes(updates.type)) {
        throw new ValidationError(`Invalid account type: ${updates.type}`);
      }
      acc.type = updates.type;
    }

    if (updates.currency !== undefined) {
      if (!updates.currency || updates.currency.trim() === '') {
        throw new ValidationError('Currency cannot be empty.');
      }
      acc.currency = updates.currency.trim();
    }

    if ('bankId' in updates) {
      acc.bankId = updates.bankId ? updates.bankId.trim() : undefined;
    }

    acc.updatedAt = new Date().toISOString();
    this.accounts.set(id, acc);
    return { ...acc };
  }

  delete(id: string): boolean {
    return this.accounts.delete(id);
  }

  clear(): void {
    this.accounts.clear();
    this.idCounter = 1;
  }
}
