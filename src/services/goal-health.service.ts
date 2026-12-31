import {
  AccountType,
  FinancialHealthReport,
  Goal,
  GoalAssetLink,
  GoalLinkedAssetKind,
  GoalPriority,
  GoalReadModel,
  GoalResolvedLink,
  GoalsOverviewResponse,
  GoalsSummary,
  GoalStatus,
  GoalType,
  HealthMetricStatus,
  LinkableGoalAsset
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import { IAccountRepository } from '../repositories/account.repository';
import { IDepositRepository } from '../repositories/deposit.repository';
import { IInvestmentRepository } from '../repositories/investment.repository';
import { IGoalRepository } from '../repositories/goal.repository';
import { LedgerService } from './ledger.service';
import { DepositService } from './deposit.service';
import { InvestmentService } from './investment.service';
import { LoanService } from './loan.service';
import { NetWorthService } from './net-worth.service';
import { daysInMonth, parseISODate } from './subscription-recurrence';

export const VALID_GOAL_TYPES: readonly GoalType[] = [
  'EMERGENCY_FUND',
  'HOUSE_DOWNPAYMENT',
  'VEHICLE',
  'EDUCATION',
  'RETIREMENT',
  'TRAVEL',
  'CUSTOM'
] as const;

export const VALID_GOAL_PRIORITIES: readonly GoalPriority[] = [
  'ESSENTIAL',
  'IMPORTANT',
  'DISCRETIONARY'
] as const;

export const VALID_GOAL_STATUSES: readonly GoalStatus[] = [
  'IN_PROGRESS',
  'ON_TRACK',
  'OFF_TRACK',
  'ACHIEVED'
] as const;

export const VALID_GOAL_ASSET_KINDS: readonly GoalLinkedAssetKind[] = [
  'ACCOUNT',
  'DEPOSIT',
  'INVESTMENT'
] as const;

export interface CreateGoalDTO {
  name: string;
  goalType: GoalType;
  targetAmountPaise: number;
  manualAllocatedPaise?: number;
  plannedMonthlyContributionPaise?: number;
  targetDate: string;
  priority?: GoalPriority;
  linkedAssets?: GoalAssetLink[];
  notes?: string;
}

export interface UpdateGoalDTO {
  name?: string;
  goalType?: GoalType;
  targetAmountPaise?: number;
  manualAllocatedPaise?: number;
  plannedMonthlyContributionPaise?: number;
  targetDate?: string;
  priority?: GoalPriority;
  linkedAssets?: GoalAssetLink[];
  notes?: string | null;
}

export interface GoalsQueryFilter {
  status?: GoalStatus;
  goalType?: GoalType;
  priority?: GoalPriority;
  asOfDate?: string;
}

export interface FinancialHealthQuery {
  month?: string; // YYYY-MM
  asOfDate?: string; // YYYY-MM-DD
  monthlyEssentialOverridePaise?: number;
}

const MONTH_REGEX = /^(\d{4})-(\d{2})$/;

const ESSENTIAL_CATEGORY_PATTERN =
  /\b(rent|housing|mortgage|grocer(?:y|ies)|utilit(?:y|ies)|electric(?:ity)?|water|gas|internet|broadband|mobile|phone|health(?:care)?|medic(?:al|ine)|insur(?:ance)?|transport(?:ation)?|commut(?:e|ing)|fuel|school|tuition|education|essential|bills?|childcare)\b/i;

const LIQUID_MF_PATTERN =
  /\b(liquid|overnight|money[\s_-]?market|ultra[\s_-]?short|treasury|t-bill|cash[\s_-]?fund)\b/i;

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function calculateRemainingMonths(asOfDate: string, targetDate: string): number {
  const from = parseISODate(asOfDate, 'asOfDate');
  const to = parseISODate(targetDate, 'targetDate');
  if (targetDate <= asOfDate) return 0;

  const rawMonths = (to.year - from.year) * 12 + (to.month - from.month);
  if (to.day === from.day) {
    return Math.max(1, rawMonths);
  }
  const approxMonths = rawMonths + (to.day - from.day) / 30.4375;
  return Math.max(1, Math.round(approxMonths));
}

export function calculateRequiredMonthlyContributionPaise(
  targetAmountPaise: number,
  currentAllocatedPaise: number,
  remainingMonths: number
): number {
  const remaining = Math.max(0, targetAmountPaise - currentAllocatedPaise);
  if (remaining === 0) return 0;
  const divisor = Math.max(1, remainingMonths);
  return Math.ceil(remaining / divisor);
}

export function addMonthsToISODate(baseDate: string, monthsToAdd: number): string {
  const parsed = parseISODate(baseDate, 'baseDate');
  const totalMonths = (parsed.year * 12 + (parsed.month - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const targetDay = Math.min(parsed.day, daysInMonth(targetYear, targetMonth));
  const y = String(targetYear).padStart(4, '0');
  const m = String(targetMonth).padStart(2, '0');
  const d = String(targetDay).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isEssentialExpenseCategory(categoryName: string): boolean {
  if (!categoryName) return false;
  return ESSENTIAL_CATEGORY_PATTERN.test(categoryName.trim());
}

export function isLiquidMutualFundName(symbol: string, name: string): boolean {
  const text = `${symbol || ''} ${name || ''}`;
  return LIQUID_MF_PATTERN.test(text);
}

export function evaluateRunwayStatus(months: number | null): HealthMetricStatus {
  if (months === null) return 'NO_DATA';
  if (months >= 6) return 'STRONG';
  if (months >= 3) return 'HEALTHY';
  if (months >= 1) return 'CAUTION';
  return 'CRITICAL';
}

export function evaluateSavingsRateStatus(rateBps: number | null): HealthMetricStatus {
  if (rateBps === null) return 'NO_DATA';
  if (rateBps >= 4000) return 'STRONG';
  if (rateBps >= 2500) return 'HEALTHY';
  if (rateBps >= 1000) return 'CAUTION';
  return 'CRITICAL';
}

export function evaluateDtiStatus(
  ratioBps: number | null,
  monthlyDebtEmisPaise: number,
  monthlyGrossIncomePaise: number
): HealthMetricStatus {
  if (monthlyGrossIncomePaise <= 0) {
    return monthlyDebtEmisPaise > 0 ? 'CRITICAL' : 'NO_DATA';
  }
  if (ratioBps === null) return 'NO_DATA';
  if (ratioBps <= 2000) return 'STRONG';
  if (ratioBps <= 3500) return 'HEALTHY';
  if (ratioBps <= 5000) return 'CAUTION';
  return 'CRITICAL';
}

export function evaluateLiquidRatioStatus(
  ratioBps: number | null,
  netWorthPaise: number
): HealthMetricStatus {
  if (netWorthPaise < 0) return 'CRITICAL';
  if (netWorthPaise === 0 || ratioBps === null) return 'NO_DATA';
  if (ratioBps >= 1000 && ratioBps <= 2500) return 'HEALTHY';
  if (ratioBps > 2500) return 'STRONG';
  if (ratioBps >= 500) return 'CAUTION';
  return 'CRITICAL';
}

const PRIORITY_SORT_RANK: Record<GoalPriority, number> = {
  ESSENTIAL: 0,
  IMPORTANT: 1,
  DISCRETIONARY: 2
};

const STATUS_SORT_RANK: Record<GoalStatus, number> = {
  OFF_TRACK: 0,
  IN_PROGRESS: 1,
  ON_TRACK: 2,
  ACHIEVED: 3
};

/**
 * Financial Goals & Financial Health Metrics Engine (Milestone 10 / Steps 11–12 — vignesh/goals-and-health.md).
 *
 * Invariants:
 * - Strictly integer paise for all monetary values and integer basis points (bps) for ratios.
 * - Zero double-allocation: cross-goal allocationBps for any linked asset never exceeds 10000 bps (100%).
 * - Zero Financial Mutation: Goal CRUD, virtual contributions, and health diagnostics never mutate
 *   account balances, transactions, deposits, investments, properties, loans, or Net Worth snapshots.
 * - Zero Tax Code Invariant: Never calculates tax slabs, cess, surcharge, or statutory deductions.
 * - Composite Health Score stays explicitly `null` (`TBD`) per vignesh/goals-and-health.md.
 */
export class GoalHealthService {
  constructor(
    private goalRepo: IGoalRepository,
    private accountRepo: IAccountRepository,
    private depositRepo: IDepositRepository,
    private investmentRepo: IInvestmentRepository,
    private ledgerService: LedgerService,
    private depositService: DepositService,
    private investmentService: InvestmentService,
    private loanService: LoanService,
    private netWorthService: NetWorthService
  ) {}

  createGoal(dto: CreateGoalDTO): Goal {
    if (!dto || typeof dto !== 'object') {
      throw new ValidationError('Goal payload is required.');
    }
    if (!dto.name || typeof dto.name !== 'string' || dto.name.trim() === '') {
      throw new ValidationError('Goal name is required.');
    }
    if (!VALID_GOAL_TYPES.includes(dto.goalType)) {
      throw new ValidationError(
        `Invalid goalType '${dto.goalType}'. Must be one of: ${VALID_GOAL_TYPES.join(', ')}.`
      );
    }
    if (!Number.isInteger(dto.targetAmountPaise) || dto.targetAmountPaise <= 0) {
      throw new ValidationError('targetAmountPaise must be a positive integer in paise.');
    }

    const manualAllocatedPaise = dto.manualAllocatedPaise ?? 0;
    if (!Number.isInteger(manualAllocatedPaise) || manualAllocatedPaise < 0) {
      throw new ValidationError('manualAllocatedPaise must be a non-negative integer in paise.');
    }

    const plannedMonthlyContributionPaise = dto.plannedMonthlyContributionPaise ?? 0;
    if (
      !Number.isInteger(plannedMonthlyContributionPaise) ||
      plannedMonthlyContributionPaise < 0
    ) {
      throw new ValidationError('plannedMonthlyContributionPaise must be a non-negative integer in paise.');
    }

    parseISODate(dto.targetDate, 'targetDate');

    const priority: GoalPriority = dto.priority || 'IMPORTANT';
    if (!VALID_GOAL_PRIORITIES.includes(priority)) {
      throw new ValidationError(
        `Invalid priority '${priority}'. Must be one of: ${VALID_GOAL_PRIORITIES.join(', ')}.`
      );
    }

    const normalizedLinks = this.validateAndNormalizeLinks(dto.linkedAssets || [], undefined);

    return this.goalRepo.create({
      name: dto.name.trim(),
      goalType: dto.goalType,
      targetAmountPaise: dto.targetAmountPaise,
      manualAllocatedPaise,
      plannedMonthlyContributionPaise,
      targetDate: dto.targetDate,
      priority,
      linkedAssets: normalizedLinks,
      notes: dto.notes
    });
  }

  updateGoal(id: string, dto: UpdateGoalDTO): Goal {
    const existing = this.goalRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Goal not found: ${id}`);
    }
    if (!dto || typeof dto !== 'object') {
      throw new ValidationError('Goal update payload is required.');
    }

    if (dto.name !== undefined && (typeof dto.name !== 'string' || dto.name.trim() === '')) {
      throw new ValidationError('Goal name cannot be empty.');
    }
    if (dto.goalType !== undefined && !VALID_GOAL_TYPES.includes(dto.goalType)) {
      throw new ValidationError(
        `Invalid goalType '${dto.goalType}'. Must be one of: ${VALID_GOAL_TYPES.join(', ')}.`
      );
    }
    if (
      dto.targetAmountPaise !== undefined &&
      (!Number.isInteger(dto.targetAmountPaise) || dto.targetAmountPaise <= 0)
    ) {
      throw new ValidationError('targetAmountPaise must be a positive integer in paise.');
    }
    if (
      dto.manualAllocatedPaise !== undefined &&
      (!Number.isInteger(dto.manualAllocatedPaise) || dto.manualAllocatedPaise < 0)
    ) {
      throw new ValidationError('manualAllocatedPaise must be a non-negative integer in paise.');
    }
    if (
      dto.plannedMonthlyContributionPaise !== undefined &&
      (!Number.isInteger(dto.plannedMonthlyContributionPaise) ||
        dto.plannedMonthlyContributionPaise < 0)
    ) {
      throw new ValidationError('plannedMonthlyContributionPaise must be a non-negative integer in paise.');
    }
    if (dto.targetDate !== undefined) {
      parseISODate(dto.targetDate, 'targetDate');
    }
    if (dto.priority !== undefined && !VALID_GOAL_PRIORITIES.includes(dto.priority)) {
      throw new ValidationError(
        `Invalid priority '${dto.priority}'. Must be one of: ${VALID_GOAL_PRIORITIES.join(', ')}.`
      );
    }

    let normalizedLinks: GoalAssetLink[] | undefined;
    if (dto.linkedAssets !== undefined) {
      normalizedLinks = this.validateAndNormalizeLinks(dto.linkedAssets, id);
    }

    return this.goalRepo.update(id, {
      name: dto.name,
      goalType: dto.goalType,
      targetAmountPaise: dto.targetAmountPaise,
      manualAllocatedPaise: dto.manualAllocatedPaise,
      plannedMonthlyContributionPaise: dto.plannedMonthlyContributionPaise,
      targetDate: dto.targetDate,
      priority: dto.priority,
      linkedAssets: normalizedLinks,
      notes: dto.notes
    });
  }

  recordContribution(id: string, amountPaise: number, asOfDate?: string): GoalReadModel {
    const existing = this.goalRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Goal not found: ${id}`);
    }
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new ValidationError('amountPaise must be a positive integer in paise.');
    }
    this.goalRepo.update(id, {
      manualAllocatedPaise: existing.manualAllocatedPaise + amountPaise
    });
    return this.getGoalReadModel(id, asOfDate);
  }

  deleteGoal(id: string): boolean {
    const existing = this.goalRepo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Goal not found: ${id}`);
    }
    return this.goalRepo.delete(id);
  }

  getGoalReadModel(id: string, asOfDate?: string): GoalReadModel {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const goal = this.goalRepo.findById(id);
    if (!goal) {
      throw new NotFoundError(`Goal not found: ${id}`);
    }

    const assetValuationMap = this.buildAssetValuationMap(refDate);
    return this.projectGoalReadModel(goal, refDate, assetValuationMap);
  }

  getGoalsOverview(filter?: GoalsQueryFilter): GoalsOverviewResponse {
    const refDate = filter?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    if (filter?.status && !VALID_GOAL_STATUSES.includes(filter.status)) {
      throw new ValidationError(
        `Invalid status filter '${filter.status}'. Must be one of: ${VALID_GOAL_STATUSES.join(', ')}.`
      );
    }
    if (filter?.goalType && !VALID_GOAL_TYPES.includes(filter.goalType)) {
      throw new ValidationError(
        `Invalid goalType filter '${filter.goalType}'. Must be one of: ${VALID_GOAL_TYPES.join(', ')}.`
      );
    }
    if (filter?.priority && !VALID_GOAL_PRIORITIES.includes(filter.priority)) {
      throw new ValidationError(
        `Invalid priority filter '${filter.priority}'. Must be one of: ${VALID_GOAL_PRIORITIES.join(', ')}.`
      );
    }

    const assetValuationMap = this.buildAssetValuationMap(refDate);
    const allProjected = this.goalRepo
      .findAll()
      .map(g => this.projectGoalReadModel(g, refDate, assetValuationMap))
      .sort(
        (a, b) =>
          STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status] ||
          PRIORITY_SORT_RANK[a.priority] - PRIORITY_SORT_RANK[b.priority] ||
          a.targetDate.localeCompare(b.targetDate) ||
          a.name.localeCompare(b.name)
      );

    // Summary reflects the full portfolio of goals (matching Deposits/Properties summary pattern)
    let achievedCount = 0;
    let onTrackCount = 0;
    let inProgressCount = 0;
    let offTrackCount = 0;
    let essentialCount = 0;
    let totalTargetPaise = 0;
    let totalAllocatedPaise = 0;
    let totalRemainingPaise = 0;
    let totalMonthlyRequiredPaise = 0;
    let totalPlannedMonthlyPaise = 0;

    for (const g of allProjected) {
      if (g.status === 'ACHIEVED') achievedCount++;
      else if (g.status === 'ON_TRACK') onTrackCount++;
      else if (g.status === 'OFF_TRACK') offTrackCount++;
      else inProgressCount++;

      if (g.priority === 'ESSENTIAL') essentialCount++;
      totalTargetPaise += g.targetAmountPaise;
      totalAllocatedPaise += Math.min(g.targetAmountPaise, g.currentAllocatedPaise);
      totalRemainingPaise += g.remainingAmountPaise;
      totalMonthlyRequiredPaise += g.monthlyContributionRequiredPaise;
      totalPlannedMonthlyPaise += g.status === 'ACHIEVED' ? 0 : g.plannedMonthlyContributionPaise;
    }

    const overallProgressBps =
      totalTargetPaise > 0
        ? Math.min(10000, Math.round((totalAllocatedPaise * 10000) / totalTargetPaise))
        : 0;

    const summary: GoalsSummary = {
      totalCount: allProjected.length,
      achievedCount,
      onTrackCount,
      inProgressCount,
      offTrackCount,
      essentialCount,
      totalTargetPaise,
      totalAllocatedPaise,
      totalRemainingPaise,
      overallProgressBps,
      totalMonthlyRequiredPaise,
      totalPlannedMonthlyPaise
    };

    let filtered = allProjected;
    if (filter?.status) {
      filtered = filtered.filter(g => g.status === filter.status);
    }
    if (filter?.goalType) {
      filtered = filtered.filter(g => g.goalType === filter.goalType);
    }
    if (filter?.priority) {
      filtered = filtered.filter(g => g.priority === filter.priority);
    }

    return {
      asOfDate: refDate,
      summary,
      goals: filtered
    };
  }

  getLinkableAssets(asOfDate?: string, excludeGoalId?: string): LinkableGoalAsset[] {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    const usedBps = this.computeAllocatedBpsByAsset(excludeGoalId);
    const items: LinkableGoalAsset[] = [];

    // 1. Non-credit Accounts
    for (const acc of this.accountRepo.findAll()) {
      if (acc.type === AccountType.CREDIT_CARD) continue;
      const key = `ACCOUNT:${acc.id}`;
      const already = usedBps.get(key) || 0;
      items.push({
        kind: 'ACCOUNT',
        assetId: acc.id,
        label: acc.name,
        sublabel: acc.type.replace(/_/g, ' '),
        currentValuePaise: Math.max(0, acc.balancePaise),
        alreadyAllocatedBps: already,
        availableAllocationBps: Math.max(0, 10000 - already)
      });
    }

    // 2. Active Bank Deposits (FD & RD)
    const depOverview = this.depositService.getDepositsOverview({ asOfDate: refDate });
    for (const dep of depOverview.deposits) {
      if (dep.status !== 'ACTIVE') continue;
      const key = `DEPOSIT:${dep.id}`;
      const already = usedBps.get(key) || 0;
      items.push({
        kind: 'DEPOSIT',
        assetId: dep.id,
        label: dep.name,
        sublabel: `${dep.type} · ${dep.institutionName}`,
        currentValuePaise: Math.max(0, dep.currentValuePaise),
        alreadyAllocatedBps: already,
        availableAllocationBps: Math.max(0, 10000 - already)
      });
    }

    // 3. Investment Holdings / Instruments
    const invOverview = this.investmentService.getPortfolioOverview({ asOfDate: refDate });
    const holdingValueById = new Map<string, number>();
    for (const h of invOverview.holdings) {
      holdingValueById.set(h.instrument.id, Math.max(0, h.currentValuePaise));
    }
    for (const inst of this.investmentRepo.findAllInstruments()) {
      const key = `INVESTMENT:${inst.id}`;
      const already = usedBps.get(key) || 0;
      items.push({
        kind: 'INVESTMENT',
        assetId: inst.id,
        label: `${inst.symbol} — ${inst.name}`,
        sublabel: inst.assetClass.replace(/_/g, ' '),
        currentValuePaise: holdingValueById.get(inst.id) || 0,
        alreadyAllocatedBps: already,
        availableAllocationBps: Math.max(0, 10000 - already)
      });
    }

    return items;
  }

  getFinancialHealthReport(query?: FinancialHealthQuery): FinancialHealthReport {
    const refDate = query?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    let month = query?.month ? query.month.trim() : refDate.slice(0, 7);
    const mMatch = MONTH_REGEX.exec(month);
    if (!mMatch) {
      throw new ValidationError(`Invalid month '${month}': expected YYYY-MM format.`);
    }
    const yearNum = Number(mMatch[1]);
    const monthNum = Number(mMatch[2]);
    if (monthNum < 1 || monthNum > 12) {
      throw new ValidationError(`Invalid month '${month}': month must be between 01 and 12.`);
    }

    if (query?.monthlyEssentialOverridePaise !== undefined) {
      if (
        !Number.isInteger(query.monthlyEssentialOverridePaise) ||
        query.monthlyEssentialOverridePaise < 0
      ) {
        throw new ValidationError(
          'monthlyEssentialOverridePaise must be a non-negative integer in paise.'
        );
      }
    }

    const monthStart = `${month}-01`;
    const monthEnd = `${month}-${String(daysInMonth(yearNum, monthNum)).padStart(2, '0')}`;

    // 1. Read-only aggregation from existing domain services (ZERO math duplication)
    const cashFlow = this.ledgerService.getCashFlowSummary(monthStart, monthEnd);
    const categorySummary = this.ledgerService.getCategorySummary(monthStart, monthEnd);
    const netWorth = this.netWorthService.getUnifiedNetWorth(refDate);
    const depOverview = this.depositService.getDepositsOverview({ asOfDate: refDate });
    const invOverview = this.investmentService.getPortfolioOverview({ asOfDate: refDate });
    const loanOverview = this.loanService.getLoansOverview({ asOfDate: refDate });
    const goalsOverview = this.getGoalsOverview({ asOfDate: refDate });

    // 2. Emergency Liquid Pool: Liquid Bank/Cash + Liquid MFs + Active FDs
    const liquidBankAndCashPaise = Math.max(0, netWorth.liquidBalancePaise);
    let liquidMutualFundsPaise = 0;
    let equitiesPaise = 0;
    let mutualFundsEtfsPaise = 0;
    let bondsSgbPaise = 0;
    let goldPaise = 0;

    for (const h of invOverview.holdings) {
      const cls = h.instrument.assetClass;
      const val = Math.max(0, h.currentValuePaise);
      if (cls === 'EQUITY_STOCK') {
        equitiesPaise += val;
      } else if (cls === 'MUTUAL_FUND' || cls === 'ETF') {
        mutualFundsEtfsPaise += val;
        if (
          cls === 'MUTUAL_FUND' &&
          isLiquidMutualFundName(h.instrument.symbol, h.instrument.name)
        ) {
          liquidMutualFundsPaise += val;
        }
      } else if (cls === 'GOV_BOND' || cls === 'CORP_BOND' || cls === 'SGB') {
        bondsSgbPaise += val;
      } else if (cls === 'GOLD_DIGITAL' || cls === 'GOLD_PHYSICAL') {
        goldPaise += val;
      }
    }

    let activeFixedDepositsPaise = 0;
    for (const dep of depOverview.deposits) {
      if (dep.status === 'ACTIVE' && dep.type === 'FD') {
        activeFixedDepositsPaise += Math.max(0, dep.currentValuePaise);
      }
    }

    const emergencyLiquidPoolPaise =
      liquidBankAndCashPaise + liquidMutualFundsPaise + activeFixedDepositsPaise;

    // 3. Monthly Essential Living Expenses (from expense categories, with transparent fallback/override)
    let monthlyEssentialCategoriesPaise = 0;
    for (const cat of categorySummary.expenseCategories) {
      if (
        isEssentialExpenseCategory(cat.categoryName) ||
        isEssentialExpenseCategory(cat.parentName || '')
      ) {
        monthlyEssentialCategoriesPaise += cat.totalAmountPaise;
      }
    }

    let monthlyEssentialExpensesPaise = 0;
    let usedTotalExpensesFallback = false;
    let usedCustomOverride = false;

    if (
      query?.monthlyEssentialOverridePaise !== undefined &&
      query.monthlyEssentialOverridePaise > 0
    ) {
      monthlyEssentialExpensesPaise = query.monthlyEssentialOverridePaise;
      usedCustomOverride = true;
    } else if (monthlyEssentialCategoriesPaise > 0) {
      monthlyEssentialExpensesPaise = monthlyEssentialCategoriesPaise;
    } else if (cashFlow.totalExpensesPaise > 0) {
      monthlyEssentialExpensesPaise = cashFlow.totalExpensesPaise;
      usedTotalExpensesFallback = true;
    }

    const runwayMonths =
      monthlyEssentialExpensesPaise > 0
        ? Math.round((emergencyLiquidPoolPaise / monthlyEssentialExpensesPaise) * 100) / 100
        : null;

    // 4. Savings Rate = (Monthly Net Income - Monthly Expenses) / Monthly Net Income
    const monthlySavingsPaise = cashFlow.grossIncomePaise - cashFlow.totalExpensesPaise;
    const savingsRateBps =
      cashFlow.grossIncomePaise > 0
        ? Math.round((monthlySavingsPaise * 10000) / cashFlow.grossIncomePaise)
        : null;

    // 5. Debt-to-Income (DTI) = Total Monthly Debt EMIs / Total Monthly Gross Income
    const monthlyDebtEmisPaise = loanOverview.summary.totalMonthlyEmiPaise;
    const dtiBps =
      cashFlow.grossIncomePaise > 0
        ? Math.round((monthlyDebtEmisPaise * 10000) / cashFlow.grossIncomePaise)
        : null;

    // 6. Liquid Ratio = Liquid Assets / Total Net Worth
    const liquidRatioBps =
      netWorth.netWorthPaise > 0
        ? Math.round((emergencyLiquidPoolPaise * 10000) / netWorth.netWorthPaise)
        : null;

    // 7. Investment Allocation = (Equities + MFs/ETFs + Bonds/SGB + Gold + Real Estate) / Total Net Worth
    const realEstatePaise = Math.max(0, netWorth.propertyCurrentValuePaise);
    const depositsPaise = Math.max(0, netWorth.depositsCurrentValuePaise);
    const investedAssetsPaise =
      equitiesPaise + mutualFundsEtfsPaise + bondsSgbPaise + goldPaise + realEstatePaise;

    const investedToNetWorthBps =
      netWorth.netWorthPaise > 0
        ? Math.round((investedAssetsPaise * 10000) / netWorth.netWorthPaise)
        : null;
    const investedToTotalAssetsBps =
      netWorth.totalAssetsPaise > 0
        ? Math.round((investedAssetsPaise * 10000) / netWorth.totalAssetsPaise)
        : 0;

    const shareOfAssets = (part: number): number =>
      netWorth.totalAssetsPaise > 0
        ? Math.round((part * 10000) / netWorth.totalAssetsPaise)
        : 0;

    return {
      asOfDate: refDate,
      month,
      compositeScore: null,
      compositeScoreStatus: 'TBD',
      compositeScoreNote:
        'Composite 1–100 health score is intentionally TBD until multi-asset weighting models are empirically validated. All 5 underlying ratios below are computed deterministically.',
      emergencyFundRunway: {
        months: runwayMonths,
        liquidBankAndCashPaise,
        liquidMutualFundsPaise,
        activeFixedDepositsPaise,
        emergencyLiquidPoolPaise,
        monthlyEssentialCategoriesPaise,
        monthlyEssentialExpensesPaise,
        usedTotalExpensesFallback,
        usedCustomOverride,
        benchmarkLabel: '3.0 to 6.0 Months',
        status: evaluateRunwayStatus(runwayMonths)
      },
      savingsRate: {
        rateBps: savingsRateBps,
        monthlyIncomePaise: cashFlow.grossIncomePaise,
        monthlyExpensesPaise: cashFlow.totalExpensesPaise,
        monthlySavingsPaise,
        monthlyTransfersExcludedPaise: cashFlow.totalTransfersPaise,
        benchmarkLabel: '>= 25% to 40%',
        status: evaluateSavingsRateStatus(savingsRateBps)
      },
      debtToIncome: {
        ratioBps: dtiBps,
        monthlyDebtEmisPaise,
        monthlyGrossIncomePaise: cashFlow.grossIncomePaise,
        activeLoansCount: loanOverview.summary.activeCount,
        benchmarkLabel: '<= 35% (Critical > 50%)',
        status: evaluateDtiStatus(dtiBps, monthlyDebtEmisPaise, cashFlow.grossIncomePaise)
      },
      liquidRatio: {
        ratioBps: liquidRatioBps,
        liquidAssetsPaise: emergencyLiquidPoolPaise,
        bankAndCashOnlyPaise: liquidBankAndCashPaise,
        netWorthPaise: netWorth.netWorthPaise,
        benchmarkLabel: '10% to 20% of Net Worth',
        status: evaluateLiquidRatioStatus(liquidRatioBps, netWorth.netWorthPaise)
      },
      investmentAllocation: {
        investedToNetWorthBps,
        investedToTotalAssetsBps,
        investedAssetsPaise,
        totalAssetsPaise: netWorth.totalAssetsPaise,
        netWorthPaise: netWorth.netWorthPaise,
        breakdown: {
          equitiesPaise,
          mutualFundsEtfsPaise,
          bondsSgbPaise,
          goldPaise,
          realEstatePaise,
          depositsPaise,
          liquidCashPaise: liquidBankAndCashPaise,
          equitiesShareBps: shareOfAssets(equitiesPaise),
          mutualFundsEtfsShareBps: shareOfAssets(mutualFundsEtfsPaise),
          bondsSgbShareBps: shareOfAssets(bondsSgbPaise),
          goldShareBps: shareOfAssets(goldPaise),
          realEstateShareBps: shareOfAssets(realEstatePaise),
          depositsShareBps: shareOfAssets(depositsPaise),
          liquidCashShareBps: shareOfAssets(liquidBankAndCashPaise)
        },
        benchmarkLabel: 'Age & risk-profile based',
        status: netWorth.totalAssetsPaise > 0 ? 'INFORMATIVE' : 'NO_DATA'
      },
      goalsSnapshot: {
        totalGoals: goalsOverview.summary.totalCount,
        achievedCount: goalsOverview.summary.achievedCount,
        onTrackCount: goalsOverview.summary.onTrackCount,
        offTrackCount: goalsOverview.summary.offTrackCount,
        inProgressCount: goalsOverview.summary.inProgressCount,
        overallProgressBps: goalsOverview.summary.overallProgressBps,
        totalMonthlyRequiredPaise: goalsOverview.summary.totalMonthlyRequiredPaise
      }
    };
  }

  private validateAndNormalizeLinks(
    rawLinks: GoalAssetLink[],
    excludeGoalId?: string
  ): GoalAssetLink[] {
    if (!Array.isArray(rawLinks)) {
      throw new ValidationError('linkedAssets must be an array.');
    }

    const usedBps = this.computeAllocatedBpsByAsset(excludeGoalId);
    const seenInGoal = new Set<string>();
    const normalized: GoalAssetLink[] = [];

    for (const link of rawLinks) {
      if (!link || typeof link !== 'object') {
        throw new ValidationError('Each linkedAsset must be an object with kind and assetId.');
      }
      if (!VALID_GOAL_ASSET_KINDS.includes(link.kind)) {
        throw new ValidationError(
          `Invalid linkedAsset kind '${link.kind}'. Must be one of: ${VALID_GOAL_ASSET_KINDS.join(', ')}.`
        );
      }
      if (!link.assetId || typeof link.assetId !== 'string' || link.assetId.trim() === '') {
        throw new ValidationError('Each linkedAsset must have a non-empty assetId.');
      }

      const assetId = link.assetId.trim();
      const allocationBps = link.allocationBps === undefined ? 10000 : link.allocationBps;
      if (!Number.isInteger(allocationBps) || allocationBps < 1 || allocationBps > 10000) {
        throw new ValidationError(
          `allocationBps for ${link.kind} '${assetId}' must be an integer between 1 and 10000 (0.01% to 100%).`
        );
      }

      const key = `${link.kind}:${assetId}`;
      if (seenInGoal.has(key)) {
        throw new ValidationError(
          `Duplicate linkedAsset '${key}' within the same goal is not allowed.`
        );
      }
      seenInGoal.add(key);

      // Verify target asset exists and is a valid positive-side asset
      if (link.kind === 'ACCOUNT') {
        const acc = this.accountRepo.findById(assetId);
        if (!acc) {
          throw new NotFoundError(`Linked account not found: ${assetId}`);
        }
        if (acc.type === AccountType.CREDIT_CARD) {
          throw new ValidationError(
            `Cannot link CREDIT_CARD account '${acc.name}' to a financial goal.`
          );
        }
      } else if (link.kind === 'DEPOSIT') {
        const dep = this.depositRepo.findById(assetId);
        if (!dep) {
          throw new NotFoundError(`Linked deposit not found: ${assetId}`);
        }
        if (dep.status !== 'ACTIVE') {
          throw new ValidationError(
            `Cannot link ${dep.status} deposit '${dep.name}' to a financial goal. Only ACTIVE deposits can be linked.`
          );
        }
      } else if (link.kind === 'INVESTMENT') {
        const inst = this.investmentRepo.findInstrumentById(assetId);
        if (!inst) {
          throw new NotFoundError(`Linked investment instrument not found: ${assetId}`);
        }
      }

      // Cross-goal over-allocation guard (<= 10000 bps = 100%)
      const alreadyUsed = usedBps.get(key) || 0;
      if (alreadyUsed + allocationBps > 10000) {
        const remainingPct = ((10000 - alreadyUsed) / 100).toFixed(2);
        throw new ValidationError(
          `Asset '${key}' exceeds 100% allocation across goals (already allocated ${(alreadyUsed / 100).toFixed(2)}%, only ${remainingPct}% available).`
        );
      }
      usedBps.set(key, alreadyUsed + allocationBps);

      normalized.push({
        kind: link.kind,
        assetId,
        allocationBps
      });
    }

    return normalized;
  }

  private computeAllocatedBpsByAsset(excludeGoalId?: string): Map<string, number> {
    const map = new Map<string, number>();
    for (const g of this.goalRepo.findAll()) {
      if (excludeGoalId && g.id === excludeGoalId) continue;
      for (const link of g.linkedAssets) {
        const key = `${link.kind}:${link.assetId}`;
        const cur = map.get(key) || 0;
        map.set(key, cur + (link.allocationBps ?? 10000));
      }
    }
    return map;
  }

  private buildAssetValuationMap(
    refDate: string
  ): Map<string, { label: string; valuePaise: number }> {
    const map = new Map<string, { label: string; valuePaise: number }>();

    for (const acc of this.accountRepo.findAll()) {
      if (acc.type === AccountType.CREDIT_CARD) continue;
      map.set(`ACCOUNT:${acc.id}`, {
        label: acc.name,
        valuePaise: Math.max(0, acc.balancePaise)
      });
    }

    const depOverview = this.depositService.getDepositsOverview({ asOfDate: refDate });
    for (const dep of depOverview.deposits) {
      map.set(`DEPOSIT:${dep.id}`, {
        label: `${dep.name} (${dep.type})`,
        valuePaise: dep.status === 'ACTIVE' ? Math.max(0, dep.currentValuePaise) : 0
      });
    }

    const invOverview = this.investmentService.getPortfolioOverview({ asOfDate: refDate });
    const holdingVal = new Map<string, number>();
    for (const h of invOverview.holdings) {
      holdingVal.set(h.instrument.id, Math.max(0, h.currentValuePaise));
    }
    for (const inst of this.investmentRepo.findAllInstruments()) {
      map.set(`INVESTMENT:${inst.id}`, {
        label: `${inst.symbol} (${inst.name})`,
        valuePaise: holdingVal.get(inst.id) || 0
      });
    }

    return map;
  }

  private projectGoalReadModel(
    goal: Goal,
    refDate: string,
    assetValuationMap: Map<string, { label: string; valuePaise: number }>
  ): GoalReadModel {
    const resolvedLinks: GoalResolvedLink[] = [];
    let linkedAllocatedPaise = 0;

    for (const link of goal.linkedAssets) {
      const allocationBps = link.allocationBps ?? 10000;
      const key = `${link.kind}:${link.assetId}`;
      const info = assetValuationMap.get(key);
      if (info) {
        const allocatedValuePaise = Math.round((info.valuePaise * allocationBps) / 10000);
        linkedAllocatedPaise += allocatedValuePaise;
        resolvedLinks.push({
          kind: link.kind,
          assetId: link.assetId,
          label: info.label,
          allocationBps,
          assetValuePaise: info.valuePaise,
          allocatedValuePaise,
          isAvailable: true
        });
      } else {
        resolvedLinks.push({
          kind: link.kind,
          assetId: link.assetId,
          label: `Unavailable ${link.kind.toLowerCase()} (${link.assetId})`,
          allocationBps,
          assetValuePaise: 0,
          allocatedValuePaise: 0,
          isAvailable: false
        });
      }
    }

    const currentAllocatedPaise = goal.manualAllocatedPaise + linkedAllocatedPaise;
    const remainingAmountPaise = Math.max(0, goal.targetAmountPaise - currentAllocatedPaise);
    const progressBps =
      goal.targetAmountPaise > 0
        ? Math.round((currentAllocatedPaise * 10000) / goal.targetAmountPaise)
        : 0;
    const remainingMonths = calculateRemainingMonths(refDate, goal.targetDate);
    const isPastDue = goal.targetDate < refDate && remainingAmountPaise > 0;
    const monthlyContributionRequiredPaise = calculateRequiredMonthlyContributionPaise(
      goal.targetAmountPaise,
      currentAllocatedPaise,
      remainingMonths
    );
    const monthlyGapPaise = Math.max(
      0,
      monthlyContributionRequiredPaise - goal.plannedMonthlyContributionPaise
    );

    let status: GoalStatus;
    if (remainingAmountPaise === 0) {
      status = 'ACHIEVED';
    } else if (isPastDue) {
      status = 'OFF_TRACK';
    } else if (goal.plannedMonthlyContributionPaise > 0) {
      status =
        goal.plannedMonthlyContributionPaise >= monthlyContributionRequiredPaise
          ? 'ON_TRACK'
          : 'OFF_TRACK';
    } else {
      status = 'IN_PROGRESS';
    }

    let projectedCompletionDate: string | null = null;
    if (remainingAmountPaise === 0) {
      projectedCompletionDate = refDate;
    } else if (goal.plannedMonthlyContributionPaise > 0) {
      const monthsNeeded = Math.ceil(remainingAmountPaise / goal.plannedMonthlyContributionPaise);
      if (monthsNeeded <= 1200) {
        projectedCompletionDate = addMonthsToISODate(refDate, monthsNeeded);
      }
    }

    return {
      ...goal,
      linkedAllocatedPaise,
      currentAllocatedPaise,
      remainingAmountPaise,
      progressBps,
      remainingMonths,
      isPastDue,
      monthlyContributionRequiredPaise,
      monthlyGapPaise,
      projectedCompletionDate,
      status,
      linkedAccountOrAssetIds: goal.linkedAssets.map(l => l.assetId),
      resolvedLinks
    };
  }
}
