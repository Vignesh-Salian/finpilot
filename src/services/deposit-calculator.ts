import {
  CompoundingFrequency,
  Deposit,
  DepositPayoutType,
  DepositStatus,
  DepositType
} from '../domain/types';
import { ValidationError } from '../domain/errors';
import { addDays, addMonthsClamped, diffDays, parseISODate } from './subscription-recurrence';

export const VALID_DEPOSIT_TYPES: readonly DepositType[] = ['FD', 'RD'] as const;

export const VALID_COMPOUNDING_FREQUENCIES: readonly CompoundingFrequency[] = [
  'QUARTERLY',
  'MONTHLY',
  'ANNUAL',
  'SIMPLE_INTEREST'
] as const;

export const VALID_DEPOSIT_PAYOUT_TYPES: readonly DepositPayoutType[] = [
  'CUMULATIVE',
  'MONTHLY_PAYOUT',
  'QUARTERLY_PAYOUT'
] as const;

export const VALID_DEPOSIT_STATUSES: readonly DepositStatus[] = [
  'ACTIVE',
  'MATURED',
  'PREMATURELY_CLOSED'
] as const;

export function assertValidDepositType(type: unknown): asserts type is DepositType {
  if (typeof type !== 'string' || !VALID_DEPOSIT_TYPES.includes(type as DepositType)) {
    throw new ValidationError(
      `Invalid deposit type '${String(type)}'. Allowed: ${VALID_DEPOSIT_TYPES.join(', ')}.`
    );
  }
}

export function assertValidCompoundingFrequency(
  freq: unknown
): asserts freq is CompoundingFrequency {
  if (
    typeof freq !== 'string' ||
    !VALID_COMPOUNDING_FREQUENCIES.includes(freq as CompoundingFrequency)
  ) {
    throw new ValidationError(
      `Invalid compoundingFrequency '${String(freq)}'. Allowed: ${VALID_COMPOUNDING_FREQUENCIES.join(', ')}.`
    );
  }
}

export function assertValidPayoutType(payout: unknown): asserts payout is DepositPayoutType {
  if (
    typeof payout !== 'string' ||
    !VALID_DEPOSIT_PAYOUT_TYPES.includes(payout as DepositPayoutType)
  ) {
    throw new ValidationError(
      `Invalid payoutType '${String(payout)}'. Allowed: ${VALID_DEPOSIT_PAYOUT_TYPES.join(', ')}.`
    );
  }
}

export function assertValidDepositStatus(status: unknown): asserts status is DepositStatus {
  if (typeof status !== 'string' || !VALID_DEPOSIT_STATUSES.includes(status as DepositStatus)) {
    throw new ValidationError(
      `Invalid deposit status '${String(status)}'. Allowed: ${VALID_DEPOSIT_STATUSES.join(', ')}.`
    );
  }
}

export function getPeriodsPerYear(freq: CompoundingFrequency): number {
  switch (freq) {
    case 'QUARTERLY':
      return 4;
    case 'MONTHLY':
      return 12;
    case 'ANNUAL':
      return 1;
    case 'SIMPLE_INTEREST':
      return 0;
  }
}

/**
 * Computes effective annual yield in integer basis points (e.g. 710 bps quarterly -> 729 bps).
 */
export function computeEffectiveAnnualYieldBps(
  interestRateBps: number,
  compoundingFrequency: CompoundingFrequency,
  payoutType: DepositPayoutType
): number {
  if (interestRateBps <= 0) return 0;
  if (payoutType !== 'CUMULATIVE' || compoundingFrequency === 'SIMPLE_INTEREST') {
    return interestRateBps;
  }
  const n = getPeriodsPerYear(compoundingFrequency);
  const r = interestRateBps / 10000;
  const eff = Math.pow(1 + r / n, n) - 1;
  return Math.round(eff * 10000);
}

/**
 * Deterministic Fixed Deposit (FD) valuation over `elapsedDays` days.
 *
 * Formulas (per vignesh/deposits.md):
 * - Cumulative Quarterly (Indian bank standard): A = P * (1 + r/400)^(4 * days/365)
 * - Cumulative Monthly / Annual: A = P * (1 + r/(100*n))^(n * days/365)
 * - Simple / Non-cumulative Payouts: Interest = P * (r/100) * (days/365)
 *
 * Returns integer paise only.
 */
export function computeFdAmountPaise(
  principalPaise: number,
  interestRateBps: number,
  elapsedDays: number,
  compoundingFrequency: CompoundingFrequency,
  payoutType: DepositPayoutType
): { totalValuePaise: number; interestPaise: number } {
  if (elapsedDays <= 0 || interestRateBps <= 0 || principalPaise <= 0) {
    return { totalValuePaise: principalPaise, interestPaise: 0 };
  }

  const tYears = elapsedDays / 365;
  const r = interestRateBps / 10000;

  if (payoutType !== 'CUMULATIVE' || compoundingFrequency === 'SIMPLE_INTEREST') {
    const interestPaise = Math.round(principalPaise * r * tYears);
    return {
      totalValuePaise: principalPaise + interestPaise,
      interestPaise
    };
  }

  const n = getPeriodsPerYear(compoundingFrequency);
  const compounded = principalPaise * Math.pow(1 + r / n, n * tYears);
  const totalValuePaise = Math.max(principalPaise, Math.round(compounded));
  return {
    totalValuePaise,
    interestPaise: totalValuePaise - principalPaise
  };
}

/**
 * Computes elapsed RD monthly installments from startDate up to asOfDate (inclusive),
 * anchored to startDate's day of month (clamped to month-end).
 * Example: startDate 2026-01-15, asOfDate 2026-01-15 -> 1 installment paid.
 *          startDate 2026-01-15, asOfDate 2026-03-15 -> 3 installments paid.
 */
export function computeElapsedRdInstallments(
  startDate: string,
  tenureMonths: number,
  asOfDate: string
): number {
  if (asOfDate < startDate) {
    return 0;
  }
  const start = parseISODate(startDate, 'startDate');
  let paid = 0;
  for (let i = 0; i < tenureMonths; i++) {
    const dueDate = addMonthsClamped(start.year, start.month, start.day, i);
    if (dueDate <= asOfDate) {
      paid++;
    } else {
      break;
    }
  }
  return paid;
}

/**
 * Deterministic Indian Banking Recurring Deposit (RD) valuation.
 *
 * Each monthly installment `k` (1..N) earns quarterly compounded interest for its exact
 * holding duration in quarters:
 *   Installment k value at maturity = P * (1 + r/4)^((N - k + 1) / 3)
 * Which matches the closed-form Indian RD formula:
 *   M = P * [((1 + r/4)^(N/3) - 1) / (1 - (1 + r/4)^(-1/3))]
 * while safely handling 0% interest rates and arbitrary asOfDate accrual evaluations.
 */
export function computeRdMaturityPaise(
  monthlyInstallmentPaise: number,
  interestRateBps: number,
  tenureMonths: number,
  compoundingFrequency: CompoundingFrequency = 'QUARTERLY'
): { maturityAmountPaise: number; totalInvestedPaise: number; interestPaise: number } {
  const totalInvestedPaise = monthlyInstallmentPaise * tenureMonths;
  if (tenureMonths <= 0 || monthlyInstallmentPaise <= 0) {
    return { maturityAmountPaise: 0, totalInvestedPaise: 0, interestPaise: 0 };
  }
  if (interestRateBps <= 0) {
    return {
      maturityAmountPaise: totalInvestedPaise,
      totalInvestedPaise,
      interestPaise: 0
    };
  }

  const r = interestRateBps / 10000;
  const n = getPeriodsPerYear(compoundingFrequency);
  let total = 0;

  for (let i = 0; i < tenureMonths; i++) {
    const monthsInvested = tenureMonths - i;
    const yearsInvested = monthsInvested / 12;
    if (n === 0) {
      total += monthlyInstallmentPaise * (1 + r * yearsInvested);
    } else {
      total += monthlyInstallmentPaise * Math.pow(1 + r / n, n * yearsInvested);
    }
  }

  const maturityAmountPaise = Math.max(totalInvestedPaise, Math.round(total));
  return {
    maturityAmountPaise,
    totalInvestedPaise,
    interestPaise: maturityAmountPaise - totalInvestedPaise
  };
}

/**
 * Computes RD accrued value & interest as of `asOfDate` across the paid installments.
 */
export function computeRdAccruedAtDatePaise(
  monthlyInstallmentPaise: number,
  interestRateBps: number,
  startDate: string,
  maturityDate: string,
  tenureMonths: number,
  paidCount: number,
  asOfDate: string,
  compoundingFrequency: CompoundingFrequency = 'QUARTERLY'
): { currentValuePaise: number; totalInvestedPaise: number; accruedInterestPaise: number } {
  const clampedPaid = Math.max(0, Math.min(paidCount, tenureMonths));
  const totalInvestedPaise = monthlyInstallmentPaise * clampedPaid;

  if (clampedPaid === 0 || monthlyInstallmentPaise <= 0) {
    return { currentValuePaise: 0, totalInvestedPaise: 0, accruedInterestPaise: 0 };
  }

  const effectiveEvalDate = asOfDate > maturityDate ? maturityDate : asOfDate;
  if (effectiveEvalDate <= startDate || interestRateBps <= 0) {
    return {
      currentValuePaise: totalInvestedPaise,
      totalInvestedPaise,
      accruedInterestPaise: 0
    };
  }

  // If fully matured and all installments paid, match exact maturity formula cleanly
  if (effectiveEvalDate >= maturityDate && clampedPaid === tenureMonths) {
    const mat = computeRdMaturityPaise(
      monthlyInstallmentPaise,
      interestRateBps,
      tenureMonths,
      compoundingFrequency
    );
    return {
      currentValuePaise: mat.maturityAmountPaise,
      totalInvestedPaise: mat.totalInvestedPaise,
      accruedInterestPaise: mat.interestPaise
    };
  }

  const start = parseISODate(startDate, 'startDate');
  const r = interestRateBps / 10000;
  const n = getPeriodsPerYear(compoundingFrequency);
  let total = 0;

  for (let i = 0; i < clampedPaid; i++) {
    const instDate = addMonthsClamped(start.year, start.month, start.day, i);
    const daysHeld = Math.max(0, diffDays(instDate, effectiveEvalDate));
    const yearsHeld = daysHeld / 365;
    if (daysHeld === 0) {
      total += monthlyInstallmentPaise;
    } else if (n === 0) {
      total += monthlyInstallmentPaise * (1 + r * yearsHeld);
    } else {
      total += monthlyInstallmentPaise * Math.pow(1 + r / n, n * yearsHeld);
    }
  }

  const currentValuePaise = Math.max(totalInvestedPaise, Math.round(total));
  return {
    currentValuePaise,
    totalInvestedPaise,
    accruedInterestPaise: currentValuePaise - totalInvestedPaise
  };
}

/**
 * Returns the Indian Financial Year window (April 1 to March 31) containing `asOfDate`.
 */
export function getIndianFinancialYearBounds(asOfDate: string): {
  financialYear: string;
  fyStartDate: string;
  fyEndDate: string;
} {
  const { year, month } = parseISODate(asOfDate, 'asOfDate');
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const endShort = String(endYear).slice(-2);
  return {
    financialYear: `FY ${startYear}-${endShort}`,
    fyStartDate: `${String(startYear).padStart(4, '0')}-04-01`,
    fyEndDate: `${String(endYear).padStart(4, '0')}-03-31`
  };
}

export interface ComputedDepositMetrics {
  tenureDays: number;
  daysRemaining: number;
  isMaturingSoon: boolean;
  totalInvestedPaise: number;
  effectiveInstallmentsPaid: number;
  installmentsRemaining: number;
  accruedInterestPaise: number;
  currentValuePaise: number;
  projectedMaturityAmountPaise: number;
  projectedMaturityInterestPaise: number;
  effectiveAnnualYieldBps: number;
}

/**
 * Evaluates all derived metrics for a Deposit as of `asOfDate` (pure, read-only).
 */
export function evaluateDepositMetrics(
  deposit: Deposit,
  asOfDate: string
): ComputedDepositMetrics {
  parseISODate(deposit.startDate, 'startDate');
  parseISODate(deposit.maturityDate, 'maturityDate');
  parseISODate(asOfDate, 'asOfDate');

  const tenureDays = Math.max(1, diffDays(deposit.startDate, deposit.maturityDate));
  const rawRemaining = diffDays(asOfDate, deposit.maturityDate);
  const daysRemaining = deposit.status === 'ACTIVE' ? Math.max(0, rawRemaining) : 0;
  const isMaturingSoon = deposit.status === 'ACTIVE' && daysRemaining <= 30;
  const effectiveAnnualYieldBps = computeEffectiveAnnualYieldBps(
    deposit.interestRateBps,
    deposit.compoundingFrequency,
    deposit.payoutType
  );

  if (deposit.type === 'FD') {
    const maturity = computeFdAmountPaise(
      deposit.principalPaise,
      deposit.interestRateBps,
      tenureDays,
      deposit.compoundingFrequency,
      deposit.payoutType
    );

    const evalDate = asOfDate > deposit.maturityDate ? deposit.maturityDate : asOfDate;
    const elapsedDays = Math.max(0, diffDays(deposit.startDate, evalDate));
    const current = computeFdAmountPaise(
      deposit.principalPaise,
      deposit.interestRateBps,
      elapsedDays,
      deposit.compoundingFrequency,
      deposit.payoutType
    );

    // Non-cumulative FDs disburse interest out to savings periodically, so the FD asset
    // carries principal only (preventing Net Worth double-counting when payout interest is
    // logged as Income), while accruedInterestPaise remains intact for FY tax telemetry.
    const isNonCumulative =
      deposit.payoutType === 'MONTHLY_PAYOUT' || deposit.payoutType === 'QUARTERLY_PAYOUT';

    return {
      tenureDays,
      daysRemaining,
      isMaturingSoon,
      totalInvestedPaise: deposit.principalPaise,
      effectiveInstallmentsPaid: 1,
      installmentsRemaining: 0,
      accruedInterestPaise: current.interestPaise,
      currentValuePaise: isNonCumulative ? deposit.principalPaise : current.totalValuePaise,
      projectedMaturityAmountPaise: isNonCumulative ? deposit.principalPaise : maturity.totalValuePaise,
      projectedMaturityInterestPaise: maturity.interestPaise,
      effectiveAnnualYieldBps
    };
  }

  // RD valuation
  const tenureMonths = deposit.tenureMonths || Math.max(1, Math.round(tenureDays / 30));
  const maturity = computeRdMaturityPaise(
    deposit.principalPaise,
    deposit.interestRateBps,
    tenureMonths,
    deposit.compoundingFrequency
  );

  const effectiveInstallmentsPaid =
    deposit.installmentsPaidCount !== undefined
      ? Math.max(0, Math.min(deposit.installmentsPaidCount, tenureMonths))
      : computeElapsedRdInstallments(deposit.startDate, tenureMonths, asOfDate);

  const current = computeRdAccruedAtDatePaise(
    deposit.principalPaise,
    deposit.interestRateBps,
    deposit.startDate,
    deposit.maturityDate,
    tenureMonths,
    effectiveInstallmentsPaid,
    asOfDate,
    deposit.compoundingFrequency
  );

  return {
    tenureDays,
    daysRemaining,
    isMaturingSoon,
    totalInvestedPaise: current.totalInvestedPaise,
    effectiveInstallmentsPaid,
    installmentsRemaining: Math.max(0, tenureMonths - effectiveInstallmentsPaid),
    accruedInterestPaise: current.accruedInterestPaise,
    currentValuePaise: current.currentValuePaise,
    projectedMaturityAmountPaise: maturity.maturityAmountPaise,
    projectedMaturityInterestPaise: maturity.interestPaise,
    effectiveAnnualYieldBps
  };
}

/**
 * Computes interest accrued strictly within the Indian Financial Year containing `asOfDate`.
 */
export function computeDepositFyAccruedInterestPaise(
  deposit: Deposit,
  asOfDate: string
): number {
  const { fyStartDate } = getIndianFinancialYearBounds(asOfDate);
  const currentTotal = evaluateDepositMetrics(deposit, asOfDate).accruedInterestPaise;

  if (deposit.startDate >= fyStartDate) {
    return currentTotal;
  }

  const dayBeforeFy = addDays(fyStartDate, -1);
  if (dayBeforeFy <= deposit.startDate) {
    return currentTotal;
  }

  const priorTotal = evaluateDepositMetrics(deposit, dayBeforeFy).accruedInterestPaise;
  return Math.max(0, currentTotal - priorTotal);
}
