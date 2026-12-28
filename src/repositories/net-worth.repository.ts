import { NetWorthSnapshot } from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface UpsertNetWorthSnapshotData {
  snapshotDate: string;
  totalAssetsPaise: number;
  totalLiabilitiesPaise: number;
  accruedTaxProvisionPaise: number;
  netWorthPaise: number;
  liquidAssetsPaise: number;
  depositsCurrentValuePaise: number;
  investmentsCurrentValuePaise: number;
  propertyCurrentValuePaise: number;
  creditCardLiabilitiesPaise: number;
  loanLiabilitiesPaise: number;
  note?: string;
}

export interface INetWorthRepository {
  upsertSnapshot(data: UpsertNetWorthSnapshotData): NetWorthSnapshot;
  findSnapshotById(id: string): NetWorthSnapshot | undefined;
  findSnapshotByDate(snapshotDate: string): NetWorthSnapshot | undefined;
  findAllSnapshots(): NetWorthSnapshot[];
  deleteSnapshot(id: string): boolean;

  getAccruedTaxProvisionPaise(): number;
  setAccruedTaxProvisionPaise(amountPaise: number): number;
}

export class InMemoryNetWorthRepository implements INetWorthRepository {
  private readonly snapshots = new Map<string, NetWorthSnapshot>();
  private snapshotCounter = 1;
  private accruedTaxProvisionPaise = 0;

  upsertSnapshot(data: UpsertNetWorthSnapshotData): NetWorthSnapshot {
    const intFields: Array<[string, number, boolean]> = [
      ['totalAssetsPaise', data.totalAssetsPaise, false],
      ['totalLiabilitiesPaise', data.totalLiabilitiesPaise, true],
      ['accruedTaxProvisionPaise', data.accruedTaxProvisionPaise, true],
      ['netWorthPaise', data.netWorthPaise, false],
      ['liquidAssetsPaise', data.liquidAssetsPaise, false],
      ['depositsCurrentValuePaise', data.depositsCurrentValuePaise, true],
      ['investmentsCurrentValuePaise', data.investmentsCurrentValuePaise, true],
      ['propertyCurrentValuePaise', data.propertyCurrentValuePaise, true],
      ['creditCardLiabilitiesPaise', data.creditCardLiabilitiesPaise, true],
      ['loanLiabilitiesPaise', data.loanLiabilitiesPaise, true]
    ];

    for (const [name, val, nonNegative] of intFields) {
      if (!Number.isInteger(val)) {
        throw new ValidationError(`NetWorthSnapshot ${name} must be an integer in paise.`);
      }
      if (nonNegative && val < 0) {
        throw new ValidationError(`NetWorthSnapshot ${name} must be a non-negative integer in paise.`);
      }
    }

    const expectedNetWorth =
      data.totalAssetsPaise - (data.totalLiabilitiesPaise + data.accruedTaxProvisionPaise);
    if (data.netWorthPaise !== expectedNetWorth) {
      throw new ValidationError(
        `NetWorthSnapshot netWorthPaise (${data.netWorthPaise}) must equal totalAssetsPaise - (totalLiabilitiesPaise + accruedTaxProvisionPaise) (${expectedNetWorth}).`
      );
    }

    const now = new Date().toISOString();
    const existing = Array.from(this.snapshots.values()).find(
      s => s.snapshotDate === data.snapshotDate
    );

    if (existing) {
      const updated: NetWorthSnapshot = {
        ...existing,
        totalAssetsPaise: data.totalAssetsPaise,
        totalLiabilitiesPaise: data.totalLiabilitiesPaise,
        accruedTaxProvisionPaise: data.accruedTaxProvisionPaise,
        netWorthPaise: data.netWorthPaise,
        liquidAssetsPaise: data.liquidAssetsPaise,
        depositsCurrentValuePaise: data.depositsCurrentValuePaise,
        investmentsCurrentValuePaise: data.investmentsCurrentValuePaise,
        propertyCurrentValuePaise: data.propertyCurrentValuePaise,
        creditCardLiabilitiesPaise: data.creditCardLiabilitiesPaise,
        loanLiabilitiesPaise: data.loanLiabilitiesPaise,
        note: data.note !== undefined ? (data.note.trim() || undefined) : existing.note,
        updatedAt: now
      };
      this.snapshots.set(existing.id, updated);
      return { ...updated };
    }

    const id = `nws_${this.snapshotCounter++}`;
    const created: NetWorthSnapshot = {
      id,
      snapshotDate: data.snapshotDate,
      totalAssetsPaise: data.totalAssetsPaise,
      totalLiabilitiesPaise: data.totalLiabilitiesPaise,
      accruedTaxProvisionPaise: data.accruedTaxProvisionPaise,
      netWorthPaise: data.netWorthPaise,
      liquidAssetsPaise: data.liquidAssetsPaise,
      depositsCurrentValuePaise: data.depositsCurrentValuePaise,
      investmentsCurrentValuePaise: data.investmentsCurrentValuePaise,
      propertyCurrentValuePaise: data.propertyCurrentValuePaise,
      creditCardLiabilitiesPaise: data.creditCardLiabilitiesPaise,
      loanLiabilitiesPaise: data.loanLiabilitiesPaise,
      note: data.note ? data.note.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };
    this.snapshots.set(id, created);
    return { ...created };
  }

  findSnapshotById(id: string): NetWorthSnapshot | undefined {
    const snap = this.snapshots.get(id);
    return snap ? { ...snap } : undefined;
  }

  findSnapshotByDate(snapshotDate: string): NetWorthSnapshot | undefined {
    const snap = Array.from(this.snapshots.values()).find(
      s => s.snapshotDate === snapshotDate
    );
    return snap ? { ...snap } : undefined;
  }

  findAllSnapshots(): NetWorthSnapshot[] {
    return Array.from(this.snapshots.values())
      .map(s => ({ ...s }))
      .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  }

  deleteSnapshot(id: string): boolean {
    return this.snapshots.delete(id);
  }

  getAccruedTaxProvisionPaise(): number {
    return this.accruedTaxProvisionPaise;
  }

  setAccruedTaxProvisionPaise(amountPaise: number): number {
    if (!Number.isInteger(amountPaise) || amountPaise < 0) {
      throw new ValidationError(
        'accruedTaxProvisionPaise must be a non-negative integer in paise.'
      );
    }
    this.accruedTaxProvisionPaise = amountPaise;
    return this.accruedTaxProvisionPaise;
  }
}
