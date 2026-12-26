import {
  CompoundingFrequency,
  Deposit,
  DepositPayoutType,
  DepositStatus,
  DepositType
} from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface CreateDepositData {
  type: DepositType;
  name: string;
  institutionName: string;
  bankId?: string | null;
  linkedAccountId?: string | null;
  referenceNumber?: string;
  principalPaise: number;
  interestRateBps: number;
  startDate: string;
  maturityDate: string;
  tenureMonths?: number;
  compoundingFrequency?: CompoundingFrequency;
  payoutType?: DepositPayoutType;
  installmentsPaidCount?: number;
  tdsDeductedPaise?: number;
  autoRenewal?: boolean;
  status?: DepositStatus;
  notes?: string;
}

export interface UpdateDepositData {
  name?: string;
  institutionName?: string;
  bankId?: string | null;
  linkedAccountId?: string | null;
  referenceNumber?: string;
  principalPaise?: number;
  interestRateBps?: number;
  startDate?: string;
  maturityDate?: string;
  tenureMonths?: number;
  compoundingFrequency?: CompoundingFrequency;
  payoutType?: DepositPayoutType;
  installmentsPaidCount?: number;
  tdsDeductedPaise?: number;
  autoRenewal?: boolean;
  status?: DepositStatus;
  notes?: string;
}

export interface IDepositRepository {
  create(data: CreateDepositData): Deposit;
  findById(id: string): Deposit | undefined;
  findAll(): Deposit[];
  findByAccountId(accountId: string): Deposit[];
  findByBankId(bankId: string): Deposit[];
  update(id: string, patch: UpdateDepositData): Deposit | undefined;
  delete(id: string): boolean;
  countByAccountId(accountId: string): number;
  countByBankId(bankId: string): number;
}

export class InMemoryDepositRepository implements IDepositRepository {
  private readonly deposits = new Map<string, Deposit>();
  private idCounter = 1;

  create(data: CreateDepositData): Deposit {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Deposit name is required.');
    }
    if (!data.institutionName || data.institutionName.trim() === '') {
      throw new ValidationError('Deposit institutionName is required.');
    }
    if (!Number.isInteger(data.principalPaise) || data.principalPaise <= 0) {
      throw new ValidationError('Deposit principalPaise must be a positive integer in paise.');
    }
    if (!Number.isInteger(data.interestRateBps) || data.interestRateBps < 0 || data.interestRateBps > 5000) {
      throw new ValidationError('Deposit interestRateBps must be an integer between 0 and 5000 (0%–50%).');
    }
    const tds = data.tdsDeductedPaise !== undefined ? data.tdsDeductedPaise : 0;
    if (!Number.isInteger(tds) || tds < 0) {
      throw new ValidationError('Deposit tdsDeductedPaise must be a non-negative integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `dep_${this.idCounter++}`;

    const deposit: Deposit = {
      id,
      type: data.type,
      name: data.name.trim(),
      institutionName: data.institutionName.trim(),
      bankId: 'bankId' in data ? data.bankId : undefined,
      linkedAccountId: 'linkedAccountId' in data ? data.linkedAccountId : undefined,
      referenceNumber: data.referenceNumber ? data.referenceNumber.trim() : undefined,
      principalPaise: data.principalPaise,
      interestRateBps: data.interestRateBps,
      startDate: data.startDate,
      maturityDate: data.maturityDate,
      tenureMonths: data.tenureMonths,
      compoundingFrequency: data.compoundingFrequency || 'QUARTERLY',
      payoutType: data.type === 'RD' ? 'CUMULATIVE' : (data.payoutType || 'CUMULATIVE'),
      installmentsPaidCount: data.installmentsPaidCount,
      tdsDeductedPaise: tds,
      autoRenewal: Boolean(data.autoRenewal),
      status: data.status || 'ACTIVE',
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.deposits.set(id, deposit);
    return { ...deposit };
  }

  findById(id: string): Deposit | undefined {
    const dep = this.deposits.get(id);
    return dep ? { ...dep } : undefined;
  }

  findAll(): Deposit[] {
    return Array.from(this.deposits.values()).map(d => ({ ...d }));
  }

  findByAccountId(accountId: string): Deposit[] {
    if (!accountId) return [];
    return Array.from(this.deposits.values())
      .filter(d => d.linkedAccountId === accountId)
      .map(d => ({ ...d }));
  }

  findByBankId(bankId: string): Deposit[] {
    if (!bankId) return [];
    return Array.from(this.deposits.values())
      .filter(d => d.bankId === bankId)
      .map(d => ({ ...d }));
  }

  update(id: string, patch: UpdateDepositData): Deposit | undefined {
    const existing = this.deposits.get(id);
    if (!existing) {
      return undefined;
    }

    if (patch.name !== undefined && (!patch.name || patch.name.trim() === '')) {
      throw new ValidationError('Deposit name cannot be empty.');
    }
    if (patch.institutionName !== undefined && (!patch.institutionName || patch.institutionName.trim() === '')) {
      throw new ValidationError('Deposit institutionName cannot be empty.');
    }
    if (patch.principalPaise !== undefined && (!Number.isInteger(patch.principalPaise) || patch.principalPaise <= 0)) {
      throw new ValidationError('Deposit principalPaise must be a positive integer in paise.');
    }
    if (
      patch.interestRateBps !== undefined &&
      (!Number.isInteger(patch.interestRateBps) || patch.interestRateBps < 0 || patch.interestRateBps > 5000)
    ) {
      throw new ValidationError('Deposit interestRateBps must be an integer between 0 and 5000 (0%–50%).');
    }
    if (
      patch.tdsDeductedPaise !== undefined &&
      (!Number.isInteger(patch.tdsDeductedPaise) || patch.tdsDeductedPaise < 0)
    ) {
      throw new ValidationError('Deposit tdsDeductedPaise must be a non-negative integer in paise.');
    }

    const updated: Deposit = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      institutionName: patch.institutionName !== undefined ? patch.institutionName.trim() : existing.institutionName,
      bankId: 'bankId' in patch ? patch.bankId : existing.bankId,
      linkedAccountId: 'linkedAccountId' in patch ? patch.linkedAccountId : existing.linkedAccountId,
      referenceNumber: patch.referenceNumber !== undefined
        ? (patch.referenceNumber ? patch.referenceNumber.trim() : undefined)
        : existing.referenceNumber,
      principalPaise: patch.principalPaise !== undefined ? patch.principalPaise : existing.principalPaise,
      interestRateBps: patch.interestRateBps !== undefined ? patch.interestRateBps : existing.interestRateBps,
      startDate: patch.startDate !== undefined ? patch.startDate : existing.startDate,
      maturityDate: patch.maturityDate !== undefined ? patch.maturityDate : existing.maturityDate,
      tenureMonths: patch.tenureMonths !== undefined ? patch.tenureMonths : existing.tenureMonths,
      compoundingFrequency: patch.compoundingFrequency !== undefined ? patch.compoundingFrequency : existing.compoundingFrequency,
      payoutType: existing.type === 'RD'
        ? 'CUMULATIVE'
        : (patch.payoutType !== undefined ? patch.payoutType : existing.payoutType),
      installmentsPaidCount: patch.installmentsPaidCount !== undefined ? patch.installmentsPaidCount : existing.installmentsPaidCount,
      tdsDeductedPaise: patch.tdsDeductedPaise !== undefined ? patch.tdsDeductedPaise : existing.tdsDeductedPaise,
      autoRenewal: patch.autoRenewal !== undefined ? Boolean(patch.autoRenewal) : existing.autoRenewal,
      status: patch.status !== undefined ? patch.status : existing.status,
      notes: patch.notes !== undefined ? (patch.notes ? patch.notes.trim() : undefined) : existing.notes,
      updatedAt: new Date().toISOString()
    };

    this.deposits.set(id, updated);
    return { ...updated };
  }

  delete(id: string): boolean {
    return this.deposits.delete(id);
  }

  countByAccountId(accountId: string): number {
    if (!accountId) return 0;
    let count = 0;
    for (const d of this.deposits.values()) {
      if (d.linkedAccountId === accountId) count++;
    }
    return count;
  }

  countByBankId(bankId: string): number {
    if (!bankId) return 0;
    let count = 0;
    for (const d of this.deposits.values()) {
      if (d.bankId === bankId) count++;
    }
    return count;
  }
}
