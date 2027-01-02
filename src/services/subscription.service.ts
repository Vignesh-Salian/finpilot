import {
  AccountShortfallSummary,
  AccountType,
  CategoryType,
  PaymentCoverageStatus,
  Subscription,
  SubscriptionReadModel,
  SubscriptionStatus,
  UpcomingPayment,
  UpcomingPaymentsSummary
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import {
  CreateSubscriptionData,
  ISubscriptionRepository,
  UpdateSubscriptionData
} from '../repositories/subscription.repository';
import { IAccountRepository } from '../repositories/account.repository';
import { ICategoryRepository } from '../repositories/category.repository';
import { IMerchantRepository } from '../repositories/merchant.repository';
import { matchMerchant } from './merchant-normalizer';
import { mapMerchantToCategory } from './merchant-category-mapper';
import {
  assertValidFrequency,
  assertValidStatus,
  computeNextCycleResumeDate,
  computeNextPaymentDate,
  diffDays,
  generateOccurrencesInWindow,
  parseISODate
} from './subscription-recurrence';

export type CreateSubscriptionDTO = CreateSubscriptionData;
export type UpdateSubscriptionDTO = UpdateSubscriptionData;

export interface SubscriptionListFilters {
  status?: SubscriptionStatus;
  accountId?: string;
}

export interface UpcomingPaymentsOptions {
  windowDays?: number;
  asOfDate?: string;
  accountId?: string;
}

export interface UpcomingPaymentsProjection {
  payments: UpcomingPayment[];
  summary: UpcomingPaymentsSummary;
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Subscription & Upcoming Payments Service (Milestone 4).
 *
 * Financial invariants:
 * - Strictly isolated from transaction recording and account balance mutation.
 * - Never creates fake transactions and never deducts money when overdue.
 * - Upcoming payments and nextPaymentDate are derived read-only projections.
 */
export class SubscriptionService {
  constructor(
    private subscriptionRepo: ISubscriptionRepository,
    private accountRepo: IAccountRepository,
    private categoryRepo: ICategoryRepository,
    private merchantRepo?: IMerchantRepository
  ) {}

  createSubscription(dto: CreateSubscriptionDTO): Subscription {
    if (!dto.name || typeof dto.name !== 'string' || dto.name.trim() === '') {
      throw new ValidationError('Subscription name is required.');
    }

    if (!Number.isInteger(dto.amountPaise) || dto.amountPaise <= 0) {
      throw new ValidationError('Subscription amountPaise must be a positive integer in paise.');
    }

    assertValidFrequency(dto.frequency);

    if (dto.status !== undefined) {
      assertValidStatus(dto.status);
    }

    if (dto.currency !== undefined && (typeof dto.currency !== 'string' || dto.currency.trim() === '')) {
      throw new ValidationError('Subscription currency cannot be empty.');
    }

    parseISODate(dto.startDate, 'startDate');
    if (dto.endDate !== undefined && dto.endDate !== null) {
      parseISODate(dto.endDate, 'endDate');
      if (dto.endDate < dto.startDate) {
        throw new ValidationError(
          `Subscription endDate (${dto.endDate}) cannot be earlier than startDate (${dto.startDate}).`
        );
      }
    }
    if (dto.resumeDate !== undefined && dto.resumeDate !== null) {
      parseISODate(dto.resumeDate, 'resumeDate');
    }

    // Validate account existence
    if (!dto.accountId || typeof dto.accountId !== 'string' || dto.accountId.trim() === '') {
      throw new ValidationError('Subscription accountId is required.');
    }
    const accountId = dto.accountId.trim();
    const account = this.accountRepo.findById(accountId);
    if (!account) {
      throw new NotFoundError(`Account not found: ${accountId}`);
    }

    // Three-state merchantId semantics:
    // - explicit null -> unlinked (skip auto-recognition)
    // - explicit string -> validate and link
    // - omitted / undefined -> deterministic merchant recognition from name
    let resolvedMerchantId: string | null | undefined = undefined;
    let resolvedMerchantName: string | null = null;

    if (dto.merchantId === null) {
      resolvedMerchantId = null;
    } else if (dto.merchantId !== undefined) {
      if (typeof dto.merchantId !== 'string' || dto.merchantId.trim() === '') {
        throw new ValidationError('Subscription merchantId cannot be empty.');
      }
      const mId = dto.merchantId.trim();
      if (!this.merchantRepo) {
        throw new NotFoundError(`Merchant not found: ${mId}`);
      }
      const merchant = this.merchantRepo.findById(mId);
      if (!merchant) {
        throw new NotFoundError(`Merchant not found: ${mId}`);
      }
      resolvedMerchantId = merchant.id;
      resolvedMerchantName = merchant.canonicalName;
    } else if (this.merchantRepo) {
      const rec = matchMerchant(dto.name, this.merchantRepo.findAll());
      if (rec.merchantId && rec.canonicalName) {
        resolvedMerchantId = rec.merchantId;
        resolvedMerchantName = rec.canonicalName;
      }
    }

    // Three-state categoryId semantics:
    // - explicit null -> explicitly uncategorized (skip auto-mapping)
    // - explicit string -> validate existence and EXPENSE type
    // - omitted / undefined -> deterministic merchant -> category mapping when merchant is resolved
    let resolvedCategoryId: string | null | undefined = undefined;

    if (dto.categoryId === null) {
      resolvedCategoryId = null;
    } else if (dto.categoryId !== undefined) {
      if (typeof dto.categoryId !== 'string' || dto.categoryId.trim() === '') {
        throw new ValidationError('Subscription categoryId cannot be empty.');
      }
      const cId = dto.categoryId.trim();
      const category = this.categoryRepo.findById(cId);
      if (!category) {
        throw new NotFoundError(`Category not found: ${cId}`);
      }
      if (category.type !== CategoryType.EXPENSE) {
        throw new ValidationError(
          `Subscription category '${category.name}' must be an EXPENSE category, got ${category.type}.`
        );
      }
      resolvedCategoryId = category.id;
    } else if (resolvedMerchantName) {
      const mapping = mapMerchantToCategory(
        resolvedMerchantName,
        dto.name,
        this.categoryRepo.findAll()
      );
      if (mapping.categoryId) {
        resolvedCategoryId = mapping.categoryId;
      }
    }

    const createData: CreateSubscriptionData = {
      name: dto.name.trim(),
      amountPaise: dto.amountPaise,
      currency: dto.currency ? dto.currency.trim() : undefined,
      frequency: dto.frequency,
      startDate: dto.startDate,
      accountId,
      status: dto.status,
      notes: dto.notes
    };

    if (resolvedMerchantId !== undefined) {
      createData.merchantId = resolvedMerchantId;
    }
    if (resolvedCategoryId !== undefined) {
      createData.categoryId = resolvedCategoryId;
    }
    if ('endDate' in dto) {
      createData.endDate = dto.endDate;
    }
    if ('resumeDate' in dto) {
      createData.resumeDate = dto.resumeDate;
    }

    return this.subscriptionRepo.create(createData);
  }

  getSubscriptionById(id: string): Subscription {
    const sub = this.subscriptionRepo.findById(id);
    if (!sub) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }
    return sub;
  }

  getSubscriptions(filters?: SubscriptionListFilters): Subscription[] {
    if (filters?.status !== undefined) {
      assertValidStatus(filters.status);
    }

    let subs = filters?.accountId
      ? this.subscriptionRepo.findByAccountId(filters.accountId)
      : this.subscriptionRepo.findAll();

    if (filters?.status) {
      subs = subs.filter(s => s.status === filters.status);
    }

    return subs;
  }

  updateSubscription(id: string, dto: UpdateSubscriptionDTO): Subscription {
    const existing = this.subscriptionRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }

    const patch: UpdateSubscriptionData = {};

    if (dto.name !== undefined) {
      if (typeof dto.name !== 'string' || dto.name.trim() === '') {
        throw new ValidationError('Subscription name cannot be empty.');
      }
      patch.name = dto.name.trim();
    }

    if (dto.amountPaise !== undefined) {
      if (!Number.isInteger(dto.amountPaise) || dto.amountPaise <= 0) {
        throw new ValidationError('Subscription amountPaise must be a positive integer in paise.');
      }
      patch.amountPaise = dto.amountPaise;
    }

    if (dto.currency !== undefined) {
      if (typeof dto.currency !== 'string' || dto.currency.trim() === '') {
        throw new ValidationError('Subscription currency cannot be empty.');
      }
      patch.currency = dto.currency.trim();
    }

    if (dto.frequency !== undefined) {
      assertValidFrequency(dto.frequency);
      patch.frequency = dto.frequency;
    }

    if (dto.status !== undefined) {
      assertValidStatus(dto.status);
      patch.status = dto.status;
    }

    if (dto.accountId !== undefined) {
      if (typeof dto.accountId !== 'string' || dto.accountId.trim() === '') {
        throw new ValidationError('Subscription accountId cannot be empty.');
      }
      const accountId = dto.accountId.trim();
      const account = this.accountRepo.findById(accountId);
      if (!account) {
        throw new NotFoundError(`Account not found: ${accountId}`);
      }
      patch.accountId = accountId;
    }

    const effectiveStartDate = dto.startDate !== undefined ? dto.startDate : existing.startDate;
    if (dto.startDate !== undefined) {
      parseISODate(dto.startDate, 'startDate');
      patch.startDate = dto.startDate;
    }

    let effectiveEndDate: string | null | undefined = existing.endDate;
    if ('endDate' in dto && dto.endDate !== undefined) {
      if (dto.endDate === null) {
        patch.endDate = null;
        effectiveEndDate = null;
      } else {
        parseISODate(dto.endDate, 'endDate');
        patch.endDate = dto.endDate;
        effectiveEndDate = dto.endDate;
      }
    }

    if (effectiveEndDate !== undefined && effectiveEndDate !== null && effectiveEndDate < effectiveStartDate) {
      throw new ValidationError(
        `Subscription endDate (${effectiveEndDate}) cannot be earlier than startDate (${effectiveStartDate}).`
      );
    }

    if ('resumeDate' in dto && dto.resumeDate !== undefined) {
      if (dto.resumeDate === null) {
        patch.resumeDate = null;
      } else {
        parseISODate(dto.resumeDate, 'resumeDate');
        patch.resumeDate = dto.resumeDate;
      }
    }

    // Three-state merchantId update: omitted preserves existing (never overwrites manual links)
    if ('merchantId' in dto && dto.merchantId !== undefined) {
      if (dto.merchantId === null) {
        patch.merchantId = null;
      } else {
        if (typeof dto.merchantId !== 'string' || dto.merchantId.trim() === '') {
          throw new ValidationError('Subscription merchantId cannot be empty.');
        }
        const mId = dto.merchantId.trim();
        if (!this.merchantRepo) {
          throw new NotFoundError(`Merchant not found: ${mId}`);
        }
        const merchant = this.merchantRepo.findById(mId);
        if (!merchant) {
          throw new NotFoundError(`Merchant not found: ${mId}`);
        }
        patch.merchantId = merchant.id;
      }
    }

    // Three-state categoryId update: omitted preserves existing (never overwrites user override)
    if ('categoryId' in dto && dto.categoryId !== undefined) {
      if (dto.categoryId === null) {
        patch.categoryId = null;
      } else {
        if (typeof dto.categoryId !== 'string' || dto.categoryId.trim() === '') {
          throw new ValidationError('Subscription categoryId cannot be empty.');
        }
        const cId = dto.categoryId.trim();
        const category = this.categoryRepo.findById(cId);
        if (!category) {
          throw new NotFoundError(`Category not found: ${cId}`);
        }
        if (category.type !== CategoryType.EXPENSE) {
          throw new ValidationError(
            `Subscription category '${category.name}' must be an EXPENSE category, got ${category.type}.`
          );
        }
        patch.categoryId = category.id;
      }
    }

    if (dto.notes !== undefined) {
      patch.notes = dto.notes;
    }

    const updated = this.subscriptionRepo.update(id, patch);
    if (!updated) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }
    return updated;
  }

  deleteSubscription(id: string): boolean {
    const existing = this.subscriptionRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }
    return this.subscriptionRepo.delete(id);
  }

  /**
   * Skips the current next upcoming billing cycle by advancing `resumeDate` to the
   * subsequent anchored occurrence without altering `startDate`, balances, or transactions.
   */
  skipNextCycle(id: string, asOfDate?: string): Subscription {
    const existing = this.subscriptionRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }

    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    if (existing.status === 'CANCELLED') {
      throw new ValidationError('Cannot skip next cycle for a cancelled subscription.');
    }
    if (existing.status === 'PAUSED' && !existing.resumeDate) {
      throw new ValidationError('Cannot skip next cycle for an indefinitely paused subscription.');
    }

    const nextResumeDate = computeNextCycleResumeDate(
      {
        startDate: existing.startDate,
        frequency: existing.frequency,
        endDate: existing.endDate,
        resumeDate: existing.resumeDate,
        status: existing.status
      },
      refDate
    );

    if (!nextResumeDate) {
      throw new ValidationError('No upcoming payment cycle available to skip.');
    }

    const updated = this.subscriptionRepo.update(id, { resumeDate: nextResumeDate });
    if (!updated) {
      throw new NotFoundError(`Subscription not found: ${id}`);
    }
    return updated;
  }

  getSubscriptionReadModel(id: string, asOfDate?: string, windowDays = 30): SubscriptionReadModel {
    const sub = this.getSubscriptionById(id);
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const coverageMap = this.buildNextPaymentCoverageMap(refDate, windowDays);
    return this.toReadModel(sub, refDate, coverageMap);
  }

  getSubscriptionReadModels(options?: {
    asOfDate?: string;
    status?: SubscriptionStatus;
    accountId?: string;
    windowDays?: number;
  }): SubscriptionReadModel[] {
    const refDate = options?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const windowDays = options?.windowDays !== undefined ? options.windowDays : 30;
    const subs = this.getSubscriptions({
      status: options?.status,
      accountId: options?.accountId
    });
    const coverageMap = this.buildNextPaymentCoverageMap(refDate, windowDays);
    return subs.map(sub => this.toReadModel(sub, refDate, coverageMap));
  }

  /**
   * Derives read-only upcoming payments AND per-account chronological running-balance shortfall projection
   * across ACTIVE subscriptions within [asOfDate, asOfDate + windowDays].
   * Strictly integer paise; never mutates balances or creates transactions.
   */
  getUpcomingPaymentsProjection(options?: UpcomingPaymentsOptions): UpcomingPaymentsProjection {
    const windowDays = options?.windowDays !== undefined ? options.windowDays : 30;
    const asOfDate = options?.asOfDate || getTodayISODate();

    if (!Number.isInteger(windowDays) || windowDays < 0) {
      throw new ValidationError(`windowDays must be a non-negative integer, received: ${windowDays}`);
    }
    parseISODate(asOfDate, 'asOfDate');

    const subs = options?.accountId
      ? this.subscriptionRepo.findByAccountId(options.accountId)
      : this.subscriptionRepo.findAll();

    const accountMap = new Map(this.accountRepo.findAll().map(a => [a.id, a]));
    const categoryMap = new Map(this.categoryRepo.findAll().map(c => [c.id, c]));
    const merchantMap = new Map(
      (this.merchantRepo ? this.merchantRepo.findAll() : []).map(m => [m.id, m])
    );

    type RawOccurrence = Omit<
      UpcomingPayment,
      'balanceBeforePaise' | 'balanceAfterPaise' | 'shortfallPaise' | 'coverageStatus' | 'isUrgent'
    >;

    const byAccount = new Map<string, RawOccurrence[]>();

    for (const sub of subs) {
      const isEligible =
        sub.status === 'ACTIVE' || (sub.status === 'PAUSED' && Boolean(sub.resumeDate));
      if (!isEligible) {
        continue;
      }

      const dueDates = generateOccurrencesInWindow(
        {
          startDate: sub.startDate,
          frequency: sub.frequency,
          endDate: sub.endDate,
          resumeDate: sub.resumeDate,
          status: sub.status
        },
        asOfDate,
        windowDays
      );

      if (dueDates.length === 0) {
        continue;
      }

      const account = accountMap.get(sub.accountId);
      const category = sub.categoryId ? categoryMap.get(sub.categoryId) : undefined;
      const merchant = sub.merchantId ? merchantMap.get(sub.merchantId) : undefined;

      const list = byAccount.get(sub.accountId) || [];
      for (const dueDate of dueDates) {
        list.push({
          subscriptionId: sub.id,
          name: sub.name,
          amountPaise: sub.amountPaise,
          currency: sub.currency,
          dueDate,
          frequency: sub.frequency,
          status: sub.status,
          accountId: sub.accountId,
          accountName: account ? account.name : 'Unknown Account',
          bankId: account?.bankId,
          categoryId: sub.categoryId ?? null,
          categoryName: category ? category.name : null,
          merchantId: sub.merchantId ?? null,
          merchantName: merchant ? merchant.canonicalName : null,
          daysUntilDue: diffDays(asOfDate, dueDate)
        });
      }
      byAccount.set(sub.accountId, list);
    }

    const payments: UpcomingPayment[] = [];
    const accountShortfalls: AccountShortfallSummary[] = [];
    let atRiskCount = 0;
    let urgentAtRiskCount = 0;

    for (const [accId, rawList] of byAccount.entries()) {
      // Chronological per-account order; deterministic tie-break by subscriptionId ascending
      rawList.sort((a, b) => {
        if (a.dueDate !== b.dueDate) {
          return a.dueDate.localeCompare(b.dueDate);
        }
        return a.subscriptionId.localeCompare(b.subscriptionId);
      });

      const account = accountMap.get(accId);
      const currentBalancePaise = account ? account.balancePaise : 0;
      const accountName = account ? account.name : 'Unknown Account';
      const isCreditCard = account?.type === AccountType.CREDIT_CARD;
      let runningBalancePaise = currentBalancePaise;
      let totalUpcomingPaise = 0;
      let earliestShortfallDate: string | null = null;
      let affectedPaymentCount = 0;

      for (const occ of rawList) {
        totalUpcomingPaise += occ.amountPaise;
        const balanceBeforePaise = runningBalancePaise;
        const balanceAfterPaise = balanceBeforePaise - occ.amountPaise;
        // Credit card negative balances represent accrued card dues (liability), not a cash overdraft.
        // Skip cash-balance shortfall warnings for credit cards unless a credit-limit check applies.
        const isShort = !isCreditCard && balanceAfterPaise < 0;
        const shortfallPaise = isShort ? Math.abs(balanceAfterPaise) : 0;
        const coverageStatus: PaymentCoverageStatus = isShort
          ? 'INSUFFICIENT_BALANCE'
          : 'COVERED';
        const isUrgent = occ.daysUntilDue <= 3 && coverageStatus === 'INSUFFICIENT_BALANCE';

        runningBalancePaise = balanceAfterPaise;

        if (coverageStatus === 'INSUFFICIENT_BALANCE') {
          atRiskCount += 1;
          affectedPaymentCount += 1;
          if (!earliestShortfallDate) {
            earliestShortfallDate = occ.dueDate;
          }
          if (isUrgent) {
            urgentAtRiskCount += 1;
          }
        }

        payments.push({
          ...occ,
          balanceBeforePaise,
          balanceAfterPaise,
          shortfallPaise,
          coverageStatus,
          isUrgent
        });
      }

      if (!isCreditCard && affectedPaymentCount > 0 && earliestShortfallDate) {
        const accountShortfallPaise = runningBalancePaise < 0 ? Math.abs(runningBalancePaise) : 0;
        accountShortfalls.push({
          accountId: accId,
          accountName,
          currentBalancePaise,
          totalUpcomingPaise,
          shortfallPaise: accountShortfallPaise,
          earliestShortfallDate,
          affectedPaymentCount
        });
      }
    }

    payments.sort((a, b) => {
      if (a.dueDate !== b.dueDate) {
        return a.dueDate.localeCompare(b.dueDate);
      }
      if (a.subscriptionId !== b.subscriptionId) {
        return a.subscriptionId.localeCompare(b.subscriptionId);
      }
      return b.amountPaise - a.amountPaise;
    });

    accountShortfalls.sort((a, b) => {
      if (a.earliestShortfallDate !== b.earliestShortfallDate) {
        return a.earliestShortfallDate.localeCompare(b.earliestShortfallDate);
      }
      return a.accountId.localeCompare(b.accountId);
    });

    return {
      payments,
      summary: {
        atRiskCount,
        urgentAtRiskCount,
        accountShortfalls
      }
    };
  }

  /**
   * Convenience projection returning the flat chronologically sorted UpcomingPayment[] list.
   */
  getUpcomingPayments(options?: UpcomingPaymentsOptions): UpcomingPayment[] {
    return this.getUpcomingPaymentsProjection(options).payments;
  }

  private buildNextPaymentCoverageMap(
    asOfDate: string,
    windowDays: number
  ): Map<string, { coverageStatus: PaymentCoverageStatus; shortfallPaise: number }> {
    const map = new Map<string, { coverageStatus: PaymentCoverageStatus; shortfallPaise: number }>();
    const { payments } = this.getUpcomingPaymentsProjection({ asOfDate, windowDays });
    for (const p of payments) {
      const key = `${p.subscriptionId}::${p.dueDate}`;
      if (!map.has(key)) {
        map.set(key, {
          coverageStatus: p.coverageStatus,
          shortfallPaise: p.shortfallPaise
        });
      }
    }
    return map;
  }

  private toReadModel(
    sub: Subscription,
    asOfDate: string,
    coverageMap: Map<string, { coverageStatus: PaymentCoverageStatus; shortfallPaise: number }>
  ): SubscriptionReadModel {
    const account = this.accountRepo.findById(sub.accountId);
    const category = sub.categoryId ? this.categoryRepo.findById(sub.categoryId) : undefined;
    const merchant = sub.merchantId && this.merchantRepo
      ? this.merchantRepo.findById(sub.merchantId)
      : undefined;

    const nextPaymentDate = computeNextPaymentDate(
      {
        startDate: sub.startDate,
        frequency: sub.frequency,
        endDate: sub.endDate,
        resumeDate: sub.resumeDate,
        status: sub.status
      },
      asOfDate
    );

    let nextPaymentCoverageStatus: PaymentCoverageStatus | null = null;
    let nextPaymentShortfallPaise: number | null = null;
    const isProjected = sub.status === 'ACTIVE' || (sub.status === 'PAUSED' && Boolean(sub.resumeDate));
    if (isProjected && nextPaymentDate) {
      const cov = coverageMap.get(`${sub.id}::${nextPaymentDate}`);
      if (cov) {
        nextPaymentCoverageStatus = cov.coverageStatus;
        nextPaymentShortfallPaise = cov.shortfallPaise;
      }
    }

    return {
      ...sub,
      nextPaymentDate,
      accountName: account ? account.name : 'Unknown Account',
      bankId: account?.bankId,
      categoryName: category ? category.name : null,
      merchantName: merchant ? merchant.canonicalName : null,
      nextPaymentCoverageStatus,
      nextPaymentShortfallPaise
    };
  }
}
