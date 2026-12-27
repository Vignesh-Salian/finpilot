import {
  AccountType,
  Deposit,
  DepositInterestTelemetryItem,
  DepositInterestTelemetryResponse,
  DepositReadModel,
  DepositStatus,
  DepositsSummary,
  DepositType,
  NetWorthSummary
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import {
  CreateDepositData,
  IDepositRepository,
  UpdateDepositData
} from '../repositories/deposit.repository';
import { IAccountRepository } from '../repositories/account.repository';
import { IBankRepository } from '../repositories/bank.repository';
import { matchBank } from './bank-normalizer';
import { IBankLogoResolver, CompositeBankLogoResolver } from './bank-logo-resolver';
import { addMonthsClamped, parseISODate } from './subscription-recurrence';
import {
  assertValidCompoundingFrequency,
  assertValidDepositStatus,
  assertValidDepositType,
  assertValidPayoutType,
  computeDepositFyAccruedInterestPaise,
  evaluateDepositMetrics,
  getIndianFinancialYearBounds
} from './deposit-calculator';

export interface CreateDepositDTO {
  type: DepositType;
  name: string;
  institutionName?: string;
  bankId?: string | null;
  linkedAccountId?: string | null;
  referenceNumber?: string;
  principalPaise: number;
  interestRateBps: number;
  startDate: string;
  maturityDate?: string;
  tenureMonths?: number;
  compoundingFrequency?: Deposit['compoundingFrequency'];
  payoutType?: Deposit['payoutType'];
  installmentsPaidCount?: number;
  tdsDeductedPaise?: number;
  autoRenewal?: boolean;
  status?: DepositStatus;
  notes?: string;
}

export type UpdateDepositDTO = UpdateDepositData;

export interface DepositListFilters {
  type?: DepositType;
  status?: DepositStatus;
  accountId?: string;
  asOfDate?: string;
}

export interface DepositsOverview {
  deposits: DepositReadModel[];
  summary: DepositsSummary;
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Bank Deposits Service — Fixed Deposits (FD) & Recurring Deposits (RD) (Milestone 5).
 *
 * Architectural & Financial Invariants:
 * - Strictly integer paise for money and integer basis points for interest rates.
 * - Creating, editing, maturing, or deleting deposits NEVER mutates savings account
 *   balances or fabricates ledger transactions.
 * - Bank logo resolution is strictly presentation metadata and isolated from financial state.
 * - Tax telemetry exports raw accrued interest & bank-reported TDS facts only
 *   (statutory 80TTA/80TTB/194A calculations belong to Nidhish's tax engine).
 */
export class DepositService {
  private bankLogoResolver: IBankLogoResolver;

  constructor(
    private depositRepo: IDepositRepository,
    private accountRepo: IAccountRepository,
    private bankRepo?: IBankRepository,
    bankLogoResolver?: IBankLogoResolver
  ) {
    this.bankLogoResolver = bankLogoResolver || new CompositeBankLogoResolver();
  }

  createDeposit(dto: CreateDepositDTO): Deposit {
    assertValidDepositType(dto.type);

    if (!dto.name || typeof dto.name !== 'string' || dto.name.trim() === '') {
      throw new ValidationError('Deposit name is required.');
    }
    if (!Number.isInteger(dto.principalPaise) || dto.principalPaise <= 0) {
      throw new ValidationError('Deposit principalPaise must be a positive integer in paise.');
    }
    if (
      !Number.isInteger(dto.interestRateBps) ||
      dto.interestRateBps < 0 ||
      dto.interestRateBps > 5000
    ) {
      throw new ValidationError(
        'Deposit interestRateBps must be an integer between 0 and 5000 (0%–50%).'
      );
    }

    if (dto.compoundingFrequency !== undefined) {
      assertValidCompoundingFrequency(dto.compoundingFrequency);
    }
    if (dto.payoutType !== undefined) {
      assertValidPayoutType(dto.payoutType);
    }
    if (dto.status !== undefined) {
      assertValidDepositStatus(dto.status);
    }
    if (
      dto.tdsDeductedPaise !== undefined &&
      (!Number.isInteger(dto.tdsDeductedPaise) || dto.tdsDeductedPaise < 0)
    ) {
      throw new ValidationError('Deposit tdsDeductedPaise must be a non-negative integer in paise.');
    }

    const startParsed = parseISODate(dto.startDate, 'startDate');

    let resolvedTenureMonths: number | undefined = dto.tenureMonths;
    if (dto.type === 'RD') {
      if (
        resolvedTenureMonths === undefined ||
        !Number.isInteger(resolvedTenureMonths) ||
        resolvedTenureMonths < 1 ||
        resolvedTenureMonths > 600
      ) {
        throw new ValidationError(
          'Recurring Deposit tenureMonths must be an integer between 1 and 600.'
        );
      }
      if (
        dto.installmentsPaidCount !== undefined &&
        (!Number.isInteger(dto.installmentsPaidCount) ||
          dto.installmentsPaidCount < 0 ||
          dto.installmentsPaidCount > resolvedTenureMonths)
      ) {
        throw new ValidationError(
          `installmentsPaidCount must be an integer between 0 and tenureMonths (${resolvedTenureMonths}).`
        );
      }
    } else if (resolvedTenureMonths !== undefined) {
      if (!Number.isInteger(resolvedTenureMonths) || resolvedTenureMonths < 1 || resolvedTenureMonths > 600) {
        throw new ValidationError('Deposit tenureMonths must be an integer between 1 and 600.');
      }
    }

    let resolvedMaturityDate = dto.maturityDate;
    if (!resolvedMaturityDate && resolvedTenureMonths) {
      resolvedMaturityDate = addMonthsClamped(
        startParsed.year,
        startParsed.month,
        startParsed.day,
        resolvedTenureMonths
      );
    }
    if (!resolvedMaturityDate) {
      throw new ValidationError('Deposit maturityDate is required.');
    }
    parseISODate(resolvedMaturityDate, 'maturityDate');
    if (resolvedMaturityDate <= dto.startDate) {
      throw new ValidationError(
        `Deposit maturityDate (${resolvedMaturityDate}) must be strictly after startDate (${dto.startDate}).`
      );
    }

    // Validate optional linkedAccountId (three-state)
    let resolvedLinkedAccountId: string | null | undefined = undefined;
    let linkedAccountBankId: string | undefined = undefined;
    if (dto.linkedAccountId === null) {
      resolvedLinkedAccountId = null;
    } else if (dto.linkedAccountId !== undefined) {
      if (typeof dto.linkedAccountId !== 'string' || dto.linkedAccountId.trim() === '') {
        throw new ValidationError('Deposit linkedAccountId cannot be empty.');
      }
      const accId = dto.linkedAccountId.trim();
      const account = this.accountRepo.findById(accId);
      if (!account) {
        throw new NotFoundError(`Account not found: ${accId}`);
      }
      resolvedLinkedAccountId = account.id;
      linkedAccountBankId = account.bankId;
    }

    // Three-state bankId resolution:
    // - explicit null -> unlinked
    // - explicit string -> validate in bankRepo
    // - omitted -> deterministic identification from institutionName / name / linkedAccount
    let resolvedBankId: string | null | undefined = undefined;
    let resolvedInstitutionName = (dto.institutionName || '').trim();

    if (dto.bankId === null) {
      resolvedBankId = null;
    } else if (dto.bankId !== undefined) {
      if (typeof dto.bankId !== 'string' || dto.bankId.trim() === '') {
        throw new ValidationError('Deposit bankId cannot be empty.');
      }
      const bId = dto.bankId.trim();
      if (!this.bankRepo) {
        throw new NotFoundError(`Bank not found: ${bId}`);
      }
      const bank = this.bankRepo.findById(bId);
      if (!bank) {
        throw new NotFoundError(`Bank not found: ${bId}`);
      }
      resolvedBankId = bank.id;
      if (!resolvedInstitutionName) {
        resolvedInstitutionName = bank.canonicalName;
      }
    } else if (this.bankRepo) {
      const banks = this.bankRepo.findAll();
      const probe = resolvedInstitutionName || dto.name;
      const matched = matchBank(probe, banks);
      if (matched.bankId) {
        resolvedBankId = matched.bankId;
        if (!resolvedInstitutionName && matched.canonicalName) {
          resolvedInstitutionName = matched.canonicalName;
        }
      } else if (linkedAccountBankId) {
        const linkedBank = this.bankRepo.findById(linkedAccountBankId);
        if (linkedBank) {
          resolvedBankId = linkedBank.id;
          if (!resolvedInstitutionName) {
            resolvedInstitutionName = linkedBank.canonicalName;
          }
        }
      }
    }

    if (!resolvedInstitutionName) {
      throw new ValidationError('Deposit institutionName is required when no bank is matched.');
    }

    const createData: CreateDepositData = {
      type: dto.type,
      name: dto.name.trim(),
      institutionName: resolvedInstitutionName,
      referenceNumber: dto.referenceNumber,
      principalPaise: dto.principalPaise,
      interestRateBps: dto.interestRateBps,
      startDate: dto.startDate,
      maturityDate: resolvedMaturityDate,
      tenureMonths: resolvedTenureMonths,
      compoundingFrequency: dto.compoundingFrequency || 'QUARTERLY',
      payoutType: dto.type === 'RD' ? 'CUMULATIVE' : (dto.payoutType || 'CUMULATIVE'),
      installmentsPaidCount: dto.type === 'RD' ? dto.installmentsPaidCount : undefined,
      tdsDeductedPaise: dto.tdsDeductedPaise ?? 0,
      autoRenewal: Boolean(dto.autoRenewal),
      status: dto.status || 'ACTIVE',
      notes: dto.notes
    };

    if (resolvedBankId !== undefined) {
      createData.bankId = resolvedBankId;
    }
    if (resolvedLinkedAccountId !== undefined) {
      createData.linkedAccountId = resolvedLinkedAccountId;
    }

    return this.depositRepo.create(createData);
  }

  getDepositById(id: string): Deposit {
    const dep = this.depositRepo.findById(id);
    if (!dep) {
      throw new NotFoundError(`Deposit not found: ${id}`);
    }
    return dep;
  }

  getDeposits(filters?: Omit<DepositListFilters, 'asOfDate'>): Deposit[] {
    if (filters?.type !== undefined) {
      assertValidDepositType(filters.type);
    }
    if (filters?.status !== undefined) {
      assertValidDepositStatus(filters.status);
    }

    let list = filters?.accountId
      ? this.depositRepo.findByAccountId(filters.accountId)
      : this.depositRepo.findAll();

    if (filters?.type) {
      list = list.filter(d => d.type === filters.type);
    }
    if (filters?.status) {
      list = list.filter(d => d.status === filters.status);
    }
    return list;
  }

  updateDeposit(id: string, dto: UpdateDepositDTO): Deposit {
    const existing = this.depositRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Deposit not found: ${id}`);
    }

    const patch: UpdateDepositData = {};

    if (dto.name !== undefined) {
      if (typeof dto.name !== 'string' || dto.name.trim() === '') {
        throw new ValidationError('Deposit name cannot be empty.');
      }
      patch.name = dto.name.trim();
    }

    if (dto.institutionName !== undefined) {
      if (typeof dto.institutionName !== 'string' || dto.institutionName.trim() === '') {
        throw new ValidationError('Deposit institutionName cannot be empty.');
      }
      patch.institutionName = dto.institutionName.trim();
    }

    if (dto.principalPaise !== undefined) {
      if (!Number.isInteger(dto.principalPaise) || dto.principalPaise <= 0) {
        throw new ValidationError('Deposit principalPaise must be a positive integer in paise.');
      }
      patch.principalPaise = dto.principalPaise;
    }

    if (dto.interestRateBps !== undefined) {
      if (!Number.isInteger(dto.interestRateBps) || dto.interestRateBps < 0 || dto.interestRateBps > 5000) {
        throw new ValidationError(
          'Deposit interestRateBps must be an integer between 0 and 5000 (0%–50%).'
        );
      }
      patch.interestRateBps = dto.interestRateBps;
    }

    if (dto.compoundingFrequency !== undefined) {
      assertValidCompoundingFrequency(dto.compoundingFrequency);
      patch.compoundingFrequency = dto.compoundingFrequency;
    }

    if (dto.payoutType !== undefined) {
      assertValidPayoutType(dto.payoutType);
      patch.payoutType = existing.type === 'RD' ? 'CUMULATIVE' : dto.payoutType;
    }

    if (dto.status !== undefined) {
      assertValidDepositStatus(dto.status);
      patch.status = dto.status;
    }

    if (dto.tdsDeductedPaise !== undefined) {
      if (!Number.isInteger(dto.tdsDeductedPaise) || dto.tdsDeductedPaise < 0) {
        throw new ValidationError('Deposit tdsDeductedPaise must be a non-negative integer in paise.');
      }
      patch.tdsDeductedPaise = dto.tdsDeductedPaise;
    }

    if (dto.autoRenewal !== undefined) {
      patch.autoRenewal = Boolean(dto.autoRenewal);
    }

    if (dto.referenceNumber !== undefined) {
      patch.referenceNumber = dto.referenceNumber;
    }

    if (dto.notes !== undefined) {
      patch.notes = dto.notes;
    }

    const effectiveStartDate = dto.startDate !== undefined ? dto.startDate : existing.startDate;
    if (dto.startDate !== undefined) {
      parseISODate(dto.startDate, 'startDate');
      patch.startDate = dto.startDate;
    }

    const effectiveTenureMonths =
      dto.tenureMonths !== undefined ? dto.tenureMonths : existing.tenureMonths;
    if (dto.tenureMonths !== undefined) {
      if (!Number.isInteger(dto.tenureMonths) || dto.tenureMonths < 1 || dto.tenureMonths > 600) {
        throw new ValidationError('Deposit tenureMonths must be an integer between 1 and 600.');
      }
      patch.tenureMonths = dto.tenureMonths;
    }

    const effectiveMaturityDate =
      dto.maturityDate !== undefined ? dto.maturityDate : existing.maturityDate;
    if (dto.maturityDate !== undefined) {
      parseISODate(dto.maturityDate, 'maturityDate');
      patch.maturityDate = dto.maturityDate;
    }

    if (effectiveMaturityDate <= effectiveStartDate) {
      throw new ValidationError(
        `Deposit maturityDate (${effectiveMaturityDate}) must be strictly after startDate (${effectiveStartDate}).`
      );
    }

    if (dto.installmentsPaidCount !== undefined) {
      const maxInst = effectiveTenureMonths || 600;
      if (
        !Number.isInteger(dto.installmentsPaidCount) ||
        dto.installmentsPaidCount < 0 ||
        dto.installmentsPaidCount > maxInst
      ) {
        throw new ValidationError(
          `installmentsPaidCount must be an integer between 0 and ${maxInst}.`
        );
      }
      patch.installmentsPaidCount = dto.installmentsPaidCount;
    }

    if ('linkedAccountId' in dto && dto.linkedAccountId !== undefined) {
      if (dto.linkedAccountId === null) {
        patch.linkedAccountId = null;
      } else {
        if (typeof dto.linkedAccountId !== 'string' || dto.linkedAccountId.trim() === '') {
          throw new ValidationError('Deposit linkedAccountId cannot be empty.');
        }
        const accId = dto.linkedAccountId.trim();
        const account = this.accountRepo.findById(accId);
        if (!account) {
          throw new NotFoundError(`Account not found: ${accId}`);
        }
        patch.linkedAccountId = account.id;
      }
    }

    if ('bankId' in dto && dto.bankId !== undefined) {
      if (dto.bankId === null) {
        patch.bankId = null;
      } else {
        if (typeof dto.bankId !== 'string' || dto.bankId.trim() === '') {
          throw new ValidationError('Deposit bankId cannot be empty.');
        }
        const bId = dto.bankId.trim();
        if (!this.bankRepo) {
          throw new NotFoundError(`Bank not found: ${bId}`);
        }
        const bank = this.bankRepo.findById(bId);
        if (!bank) {
          throw new NotFoundError(`Bank not found: ${bId}`);
        }
        patch.bankId = bank.id;
      }
    }

    const updated = this.depositRepo.update(id, patch);
    if (!updated) {
      throw new NotFoundError(`Deposit not found: ${id}`);
    }
    return updated;
  }

  deleteDeposit(id: string): boolean {
    const existing = this.depositRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Deposit not found: ${id}`);
    }
    return this.depositRepo.delete(id);
  }

  getDepositReadModel(id: string, asOfDate?: string): DepositReadModel {
    const dep = this.getDepositById(id);
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    return this.toReadModel(dep, refDate);
  }

  getDepositsOverview(filters?: DepositListFilters): DepositsOverview {
    const refDate = filters?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    const rawDeposits = this.getDeposits({
      type: filters?.type,
      status: filters?.status,
      accountId: filters?.accountId
    });

    const models = rawDeposits.map(d => this.toReadModel(d, refDate));

    // Active deposits first sorted by maturityDate ascending, then closed/matured
    models.sort((a, b) => {
      const aActive = a.status === 'ACTIVE' ? 0 : 1;
      const bActive = b.status === 'ACTIVE' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      if (a.maturityDate !== b.maturityDate) return a.maturityDate.localeCompare(b.maturityDate);
      return a.id.localeCompare(b.id);
    });

    const activeModels = models.filter(m => m.status === 'ACTIVE');
    const summary: DepositsSummary = {
      activeCount: activeModels.length,
      fdCount: activeModels.filter(m => m.type === 'FD').length,
      rdCount: activeModels.filter(m => m.type === 'RD').length,
      totalInvestedPaise: activeModels.reduce((sum, m) => sum + m.totalInvestedPaise, 0),
      totalAccruedInterestPaise: activeModels.reduce((sum, m) => sum + m.accruedInterestPaise, 0),
      totalCurrentValuePaise: activeModels.reduce((sum, m) => sum + m.currentValuePaise, 0),
      totalProjectedMaturityPaise: activeModels.reduce(
        (sum, m) => sum + m.projectedMaturityAmountPaise,
        0
      ),
      totalTdsDeductedPaise: models.reduce((sum, m) => sum + m.tdsDeductedPaise, 0),
      maturingSoonCount: activeModels.filter(m => m.isMaturingSoon).length,
      maturingSoonValuePaise: activeModels
        .filter(m => m.isMaturingSoon)
        .reduce((sum, m) => sum + m.projectedMaturityAmountPaise, 0)
    };

    return { deposits: models, summary };
  }

  /**
   * Vignesh -> Nidhish statutory tax telemetry contract (`GET /api/v1/internal/cfo/deposits-interest`).
   * Supplies pure financial facts (accrued interest & bank-reported TDS); statutory deductions
   * (Section 80TTA / 80TTB / 194A) are computed strictly in Nidhish's tax engine.
   */
  getDepositsInterestTelemetry(asOfDate?: string): DepositInterestTelemetryResponse {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const fy = getIndianFinancialYearBounds(refDate);

    const allDeposits = this.depositRepo.findAll();
    const items: DepositInterestTelemetryItem[] = allDeposits.map(dep => {
      const metrics = evaluateDepositMetrics(dep, refDate);
      const fyAccrued = computeDepositFyAccruedInterestPaise(dep, refDate);
      return {
        depositId: dep.id,
        type: dep.type,
        name: dep.name,
        institutionName: dep.institutionName,
        bankId: dep.bankId ?? null,
        status: dep.status,
        startDate: dep.startDate,
        maturityDate: dep.maturityDate,
        principalPaise: dep.principalPaise,
        interestRateBps: dep.interestRateBps,
        accruedInterestPaise: metrics.accruedInterestPaise,
        fyAccruedInterestPaise: fyAccrued,
        tdsDeductedPaise: dep.tdsDeductedPaise
      };
    });

    items.sort((a, b) => a.depositId.localeCompare(b.depositId));

    return {
      financialYear: fy.financialYear,
      fyStartDate: fy.fyStartDate,
      fyEndDate: fy.fyEndDate,
      asOfDate: refDate,
      totalAccruedInterestPaise: items.reduce((s, d) => s + d.accruedInterestPaise, 0),
      totalFyAccruedInterestPaise: items.reduce((s, d) => s + d.fyAccruedInterestPaise, 0),
      totalTdsDeductedPaise: items.reduce((s, d) => s + d.tdsDeductedPaise, 0),
      deposits: items
    };
  }

  /**
   * Unified Net Worth snapshot combining liquid accounts + active Bank Deposits + Investments + Real Estate - Liabilities.
   */
  getNetWorthSummary(
    asOfDate?: string,
    investmentValuation?: {
      investedPaise: number;
      currentValuePaise: number;
      unrealizedPnlPaise: number;
    },
    propertyValuation?: {
      costBasisPaise: number;
      currentValuePaise: number;
      unrealizedGainPaise: number;
    },
    loanValuation?: {
      totalOutstandingPrincipalPaise: number;
    }
  ): NetWorthSummary {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    const accounts = this.accountRepo.findAll();
    let liquidBalancePaise = 0;
    let creditCardLiabilitiesPaise = 0;

    for (const acc of accounts) {
      if (acc.type === AccountType.CREDIT_CARD) {
        if (acc.balancePaise < 0) {
          creditCardLiabilitiesPaise += Math.abs(acc.balancePaise);
        } else {
          liquidBalancePaise += acc.balancePaise;
        }
      } else {
        liquidBalancePaise += acc.balancePaise;
      }
    }

    const { summary } = this.getDepositsOverview({ asOfDate: refDate });
    const investmentsInvestedPaise = investmentValuation?.investedPaise ?? 0;
    const investmentsCurrentValuePaise = investmentValuation?.currentValuePaise ?? 0;
    const investmentsUnrealizedPnlPaise = investmentValuation?.unrealizedPnlPaise ?? 0;
    const propertyCostBasisPaise = propertyValuation?.costBasisPaise ?? 0;
    const propertyCurrentValuePaise = propertyValuation?.currentValuePaise ?? 0;
    const propertyUnrealizedGainPaise = propertyValuation?.unrealizedGainPaise ?? 0;
    const loanLiabilitiesPaise = loanValuation?.totalOutstandingPrincipalPaise ?? 0;
    const liabilitiesPaise = creditCardLiabilitiesPaise + loanLiabilitiesPaise;
    const totalAssetsPaise =
      liquidBalancePaise +
      summary.totalCurrentValuePaise +
      investmentsCurrentValuePaise +
      propertyCurrentValuePaise;
    const netWorthPaise = totalAssetsPaise - liabilitiesPaise;

    return {
      asOfDate: refDate,
      liquidBalancePaise,
      depositsInvestedPaise: summary.totalInvestedPaise,
      depositsAccruedInterestPaise: summary.totalAccruedInterestPaise,
      depositsCurrentValuePaise: summary.totalCurrentValuePaise,
      investmentsInvestedPaise,
      investmentsCurrentValuePaise,
      investmentsUnrealizedPnlPaise,
      propertyCostBasisPaise,
      propertyCurrentValuePaise,
      propertyUnrealizedGainPaise,
      totalAssetsPaise,
      creditCardLiabilitiesPaise,
      loanLiabilitiesPaise,
      liabilitiesPaise,
      netWorthPaise
    };
  }

  private toReadModel(dep: Deposit, asOfDate: string): DepositReadModel {
    const metrics = evaluateDepositMetrics(dep, asOfDate);
    const linkedAccount = dep.linkedAccountId
      ? this.accountRepo.findById(dep.linkedAccountId)
      : undefined;
    const bank = dep.bankId && this.bankRepo ? this.bankRepo.findById(dep.bankId) : undefined;

    let bankLogoKey: string | null = null;
    let bankLogoUrl: string | null = null;
    try {
      if (bank) {
        const resolved = this.bankLogoResolver.resolve(bank);
        if (resolved) {
          bankLogoKey = resolved.logoKey || null;
          bankLogoUrl = resolved.logoUrl || null;
        }
      }
    } catch {
      // Strict logo isolation: resolver failure never blocks deposit reads
      bankLogoKey = null;
      bankLogoUrl = null;
    }

    return {
      ...dep,
      ...metrics,
      linkedAccountName: linkedAccount ? linkedAccount.name : null,
      bankName: bank ? bank.canonicalName : null,
      bankLogoKey,
      bankLogoUrl
    };
  }
}
