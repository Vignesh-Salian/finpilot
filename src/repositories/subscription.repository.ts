import { Subscription, SubscriptionFrequency, SubscriptionStatus } from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface CreateSubscriptionData {
  name: string;
  merchantId?: string | null;
  amountPaise: number;
  currency?: string;              // default 'INR'
  frequency: SubscriptionFrequency;
  startDate: string;
  endDate?: string | null;
  resumeDate?: string | null;
  accountId: string;
  categoryId?: string | null;
  status?: SubscriptionStatus;    // default 'ACTIVE'
  notes?: string;
}

export interface UpdateSubscriptionData {
  name?: string;
  merchantId?: string | null;
  amountPaise?: number;
  currency?: string;
  frequency?: SubscriptionFrequency;
  startDate?: string;
  endDate?: string | null;
  resumeDate?: string | null;
  accountId?: string;
  categoryId?: string | null;
  status?: SubscriptionStatus;
  notes?: string;
}

export interface ISubscriptionRepository {
  create(data: CreateSubscriptionData): Subscription;
  findById(id: string): Subscription | undefined;
  findAll(): Subscription[];
  findByAccountId(accountId: string): Subscription[];
  findByMerchantId(merchantId: string): Subscription[];
  findByCategoryId(categoryId: string): Subscription[];
  update(id: string, patch: UpdateSubscriptionData): Subscription | undefined;
  delete(id: string): boolean;
  clearMerchantReferences(merchantId: string): number;
  clearCategoryReferences(categoryId: string): number;
  countByAccountId(accountId: string): number;
}

export class InMemorySubscriptionRepository implements ISubscriptionRepository {
  private readonly subscriptions = new Map<string, Subscription>();
  private idCounter = 1;

  create(data: CreateSubscriptionData): Subscription {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Subscription name is required.');
    }

    if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
      throw new ValidationError('Subscription amountPaise must be a positive integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `sub_${this.idCounter++}`;

    const subscription: Subscription = {
      id,
      name: data.name.trim(),
      merchantId: 'merchantId' in data ? data.merchantId : undefined,
      amountPaise: data.amountPaise,
      currency: data.currency ? data.currency.trim() : 'INR',
      frequency: data.frequency,
      startDate: data.startDate,
      endDate: 'endDate' in data ? data.endDate : undefined,
      resumeDate: 'resumeDate' in data ? data.resumeDate : undefined,
      accountId: data.accountId,
      categoryId: 'categoryId' in data ? data.categoryId : undefined,
      status: data.status || 'ACTIVE',
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.subscriptions.set(id, subscription);
    return { ...subscription };
  }

  findById(id: string): Subscription | undefined {
    const sub = this.subscriptions.get(id);
    return sub ? { ...sub } : undefined;
  }

  findAll(): Subscription[] {
    return Array.from(this.subscriptions.values()).map(sub => ({ ...sub }));
  }

  findByAccountId(accountId: string): Subscription[] {
    return Array.from(this.subscriptions.values())
      .filter(sub => sub.accountId === accountId)
      .map(sub => ({ ...sub }));
  }

  findByMerchantId(merchantId: string): Subscription[] {
    if (!merchantId) return [];
    return Array.from(this.subscriptions.values())
      .filter(sub => sub.merchantId === merchantId)
      .map(sub => ({ ...sub }));
  }

  findByCategoryId(categoryId: string): Subscription[] {
    if (!categoryId) return [];
    return Array.from(this.subscriptions.values())
      .filter(sub => sub.categoryId === categoryId)
      .map(sub => ({ ...sub }));
  }

  update(id: string, patch: UpdateSubscriptionData): Subscription | undefined {
    const existing = this.subscriptions.get(id);
    if (!existing) {
      return undefined;
    }

    if (patch.name !== undefined) {
      if (!patch.name || patch.name.trim() === '') {
        throw new ValidationError('Subscription name cannot be empty.');
      }
    }

    if (patch.amountPaise !== undefined) {
      if (!Number.isInteger(patch.amountPaise) || patch.amountPaise <= 0) {
        throw new ValidationError('Subscription amountPaise must be a positive integer in paise.');
      }
    }

    const updated: Subscription = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      merchantId: 'merchantId' in patch ? patch.merchantId : existing.merchantId,
      amountPaise: patch.amountPaise !== undefined ? patch.amountPaise : existing.amountPaise,
      currency: patch.currency !== undefined ? patch.currency.trim() : existing.currency,
      frequency: patch.frequency !== undefined ? patch.frequency : existing.frequency,
      startDate: patch.startDate !== undefined ? patch.startDate : existing.startDate,
      endDate: 'endDate' in patch ? patch.endDate : existing.endDate,
      resumeDate: 'resumeDate' in patch ? patch.resumeDate : existing.resumeDate,
      accountId: patch.accountId !== undefined ? patch.accountId : existing.accountId,
      categoryId: 'categoryId' in patch ? patch.categoryId : existing.categoryId,
      status: patch.status !== undefined ? patch.status : existing.status,
      notes: patch.notes !== undefined ? (patch.notes ? patch.notes.trim() : undefined) : existing.notes,
      updatedAt: new Date().toISOString()
    };

    this.subscriptions.set(id, updated);
    return { ...updated };
  }

  delete(id: string): boolean {
    return this.subscriptions.delete(id);
  }

  clearMerchantReferences(merchantId: string): number {
    if (!merchantId) return 0;
    let count = 0;
    const now = new Date().toISOString();

    for (const sub of this.subscriptions.values()) {
      if (sub.merchantId === merchantId) {
        sub.merchantId = null;
        sub.updatedAt = now;
        count++;
      }
    }

    return count;
  }

  clearCategoryReferences(categoryId: string): number {
    if (!categoryId) return 0;
    let count = 0;
    const now = new Date().toISOString();

    for (const sub of this.subscriptions.values()) {
      if (sub.categoryId === categoryId) {
        sub.categoryId = null;
        sub.updatedAt = now;
        count++;
      }
    }

    return count;
  }

  countByAccountId(accountId: string): number {
    let count = 0;
    for (const sub of this.subscriptions.values()) {
      if (sub.accountId === accountId) {
        count++;
      }
    }
    return count;
  }
}
