import {
  AmortizationScheduleEntry,
  AmortizationScheduleResponse,
  Loan,
  LoanInterestType,
  LoanPaymentKind,
  LoanStatus,
  LoanType,
  PrepaymentSimulationRequest,
  PrepaymentSimulationResult
} from '../domain/types';
import { ValidationError } from '../domain/errors';
import { addMonthsClamped, parseISODate } from './subscription-recurrence';

const VALID_LOAN_TYPES: ReadonlySet<string> = new Set([
  'HOME_LOAN',
  'PERSONAL_LOAN',
  'VEHICLE_LOAN',
  'EDUCATION_LOAN',
  'GOLD_LOAN',
  'BUSINESS_LOAN',
  'CREDIT_CARD'
]);

const VALID_INTEREST_TYPES: ReadonlySet<string> = new Set([
  'FLOATING_REPO_LINKED',
  'FIXED'
]);

const VALID_LOAN_STATUSES: ReadonlySet<string> = new Set([
  'ACTIVE',
  'PAID_OFF',
  'REFINANCED'
]);

const VALID_PAYMENT_KINDS: ReadonlySet<string> = new Set([
  'EMI',
  'PREPAYMENT'
]);

const MAX_SCHEDULE_MONTHS = 600; // 50-year hard cap to guarantee termination

export function assertValidLoanType(type: string): asserts type is LoanType {
  if (!VALID_LOAN_TYPES.has(type)) {
    throw new ValidationError(
      `Invalid loanType: ${type}. Must be one of: ${Array.from(VALID_LOAN_TYPES).join(', ')}.`
    );
  }
}

export function assertValidLoanInterestType(
  type: string
): asserts type is LoanInterestType {
  if (!VALID_INTEREST_TYPES.has(type)) {
    throw new ValidationError(
      `Invalid interestType: ${type}. Must be FLOATING_REPO_LINKED or FIXED.`
    );
  }
}

export function assertValidLoanStatus(status: string): asserts status is LoanStatus {
  if (!VALID_LOAN_STATUSES.has(status)) {
    throw new ValidationError(
      `Invalid loan status: ${status}. Must be ACTIVE, PAID_OFF, or REFINANCED.`
    );
  }
}

export function assertValidLoanPaymentKind(kind: string): asserts kind is LoanPaymentKind {
  if (!VALID_PAYMENT_KINDS.has(kind)) {
    throw new ValidationError(
      `Invalid payment kind: ${kind}. Must be EMI or PREPAYMENT.`
    );
  }
}

/**
 * Computes exact monthly EMI in integer paise using the standard reducing-balance formula:
 *   EMI = P * [R * (1 + R)^N] / [(1 + R)^N - 1]
 * where R = interestRateBps / (12 * 10000).
 */
export function computeReducingBalanceEmiPaise(
  principalPaise: number,
  interestRateBps: number,
  tenureMonths: number
): number {
  if (principalPaise <= 0 || tenureMonths <= 0) return 0;
  if (interestRateBps <= 0) {
    return Math.ceil(principalPaise / tenureMonths);
  }
  const monthlyRate = interestRateBps / (12 * 10000);
  const factor = Math.pow(1 + monthlyRate, tenureMonths);
  const emi = (principalPaise * monthlyRate * factor) / (factor - 1);
  return Math.max(1, Math.ceil(emi));
}

/**
 * Computes a single month's interest component in integer paise on the reducing balance.
 */
export function computeMonthlyInterestPaise(
  outstandingPrincipalPaise: number,
  interestRateBps: number
): number {
  if (outstandingPrincipalPaise <= 0 || interestRateBps <= 0) return 0;
  return Math.round((outstandingPrincipalPaise * interestRateBps) / (12 * 10000));
}

export interface ScheduleComputationResult {
  entries: AmortizationScheduleEntry[];
  isNegativeAmortization: boolean;
  totalMonths: number;
  totalPrincipalPaise: number;
  totalInterestPaise: number;
  totalOutflowPaise: number;
  payoffDate: string | null;
}

/**
 * Generates a deterministic month-by-month reducing-balance amortization schedule in integer paise.
 * Guards against negative amortization (EMI <= monthly interest) and closes out final-month
 * rounding cleanly so closingPrincipalPaise reaches 0 exactly.
 */
export function generateAmortizationSchedule(
  outstandingPrincipalPaise: number,
  interestRateBps: number,
  monthlyEmiPaise: number,
  asOfDate: string,
  extraMonthlyPaise = 0,
  maxMonths = MAX_SCHEDULE_MONTHS
): ScheduleComputationResult {
  if (outstandingPrincipalPaise <= 0) {
    return {
      entries: [],
      isNegativeAmortization: false,
      totalMonths: 0,
      totalPrincipalPaise: 0,
      totalInterestPaise: 0,
      totalOutflowPaise: 0,
      payoffDate: null
    };
  }

  const effectivePayment = monthlyEmiPaise + Math.max(0, extraMonthlyPaise);
  const firstMonthInterest = computeMonthlyInterestPaise(
    outstandingPrincipalPaise,
    interestRateBps
  );

  if (effectivePayment <= 0 || effectivePayment <= firstMonthInterest) {
    return {
      entries: [],
      isNegativeAmortization: true,
      totalMonths: 0,
      totalPrincipalPaise: 0,
      totalInterestPaise: 0,
      totalOutflowPaise: 0,
      payoffDate: null
    };
  }

  const anchor = parseISODate(asOfDate, 'asOfDate');
  const entries: AmortizationScheduleEntry[] = [];
  let opening = outstandingPrincipalPaise;
  let cumulativePrincipal = 0;
  let cumulativeInterest = 0;
  const cap = Math.min(Math.max(1, maxMonths), MAX_SCHEDULE_MONTHS);

  for (let m = 1; m <= cap && opening > 0; m++) {
    const interest = computeMonthlyInterestPaise(opening, interestRateBps);
    const totalNeededToClose = opening + interest;

    let emiPaid: number;
    let principalPaid: number;

    if (effectivePayment >= totalNeededToClose) {
      emiPaid = totalNeededToClose;
      principalPaid = opening;
    } else {
      emiPaid = effectivePayment;
      principalPaid = effectivePayment - interest;
      if (principalPaid <= 0) {
        return {
          entries,
          isNegativeAmortization: true,
          totalMonths: entries.length,
          totalPrincipalPaise: cumulativePrincipal,
          totalInterestPaise: cumulativeInterest,
          totalOutflowPaise: cumulativePrincipal + cumulativeInterest,
          payoffDate: entries.length > 0 ? entries[entries.length - 1].dueDate : null
        };
      }
    }

    const closing = Math.max(0, opening - principalPaid);
    cumulativePrincipal += principalPaid;
    cumulativeInterest += interest;

    entries.push({
      monthIndex: m,
      dueDate: addMonthsClamped(anchor.year, anchor.month, anchor.day, m),
      openingPrincipalPaise: opening,
      emiPaise: emiPaid,
      principalComponentPaise: principalPaid,
      interestComponentPaise: interest,
      closingPrincipalPaise: closing,
      cumulativePrincipalPaise: cumulativePrincipal,
      cumulativeInterestPaise: cumulativeInterest
    });

    opening = closing;
  }

  const payoffDate =
    opening === 0 && entries.length > 0 ? entries[entries.length - 1].dueDate : null;

  return {
    entries,
    isNegativeAmortization: opening > 0 && entries.length >= cap,
    totalMonths: entries.length,
    totalPrincipalPaise: cumulativePrincipal,
    totalInterestPaise: cumulativeInterest,
    totalOutflowPaise: cumulativePrincipal + cumulativeInterest,
    payoffDate
  };
}

export function buildAmortizationScheduleResponse(
  loan: Loan,
  asOfDate: string,
  extraMonthlyPaise = 0
): AmortizationScheduleResponse {
  const principal = loan.status === 'ACTIVE' ? loan.currentOutstandingPrincipalPaise : 0;
  const result = generateAmortizationSchedule(
    principal,
    loan.interestRateBps,
    loan.monthlyEmiPaise,
    asOfDate,
    extraMonthlyPaise
  );

  return {
    loanId: loan.id,
    asOfDate,
    monthlyEmiPaise: loan.monthlyEmiPaise,
    extraMonthlyPaise,
    interestRateBps: loan.interestRateBps,
    isNegativeAmortization: result.isNegativeAmortization,
    totalMonths: result.totalMonths,
    totalPrincipalPaise: result.totalPrincipalPaise,
    totalInterestPaise: result.totalInterestPaise,
    totalOutflowPaise: result.totalOutflowPaise,
    payoffDate: result.payoffDate,
    entries: result.entries
  };
}

/**
 * Projects future value (in integer paise) of deploying an initial lump sum plus
 * a recurring monthly contribution for `sipMonths`, then letting the corpus compound
 * through `horizonMonths` at `expectedReturnBps` annualized (monthly compounding).
 */
export function projectIndexFundCorpusPaise(
  lumpSumPaise: number,
  monthlySipPaise: number,
  sipMonths: number,
  horizonMonths: number,
  expectedReturnBps: number
): number {
  const safeHorizon = Math.max(0, horizonMonths);
  const safeSipMonths = Math.min(Math.max(0, sipMonths), safeHorizon);
  if (safeHorizon === 0) {
    return lumpSumPaise;
  }
  const monthlyRate = expectedReturnBps / (12 * 10000);
  let corpus = lumpSumPaise;
  for (let m = 1; m <= safeHorizon; m++) {
    if (m <= safeSipMonths) {
      corpus += monthlySipPaise;
    }
    corpus = corpus * (1 + monthlyRate);
  }
  return Math.round(corpus);
}

/**
 * "What If I Prepay?" 3-Way Scenario Simulator (vignesh/loans.md Section 4):
 *  - Option A: Status Quo (continue current EMI with zero prepayment)
 *  - Option B: Prepayment (lump sum applied to principal + extra monthly payment)
 *  - Option C: Systematic Index Investing (invest identical surplus at expectedReturnBps)
 */
export function simulateLoanPrepayment(
  loan: Loan,
  request: PrepaymentSimulationRequest,
  asOfDate: string
): PrepaymentSimulationResult {
  const lumpSumPaise = request.lumpSumPaise ?? 0;
  const extraMonthlyPaise = request.extraMonthlyPaise ?? 0;
  const expectedIndexReturnBps = request.expectedIndexReturnBps ?? 1200;

  if (!Number.isInteger(lumpSumPaise) || lumpSumPaise < 0) {
    throw new ValidationError('lumpSumPaise must be a non-negative integer in paise.');
  }
  if (!Number.isInteger(extraMonthlyPaise) || extraMonthlyPaise < 0) {
    throw new ValidationError('extraMonthlyPaise must be a non-negative integer in paise.');
  }
  if (
    !Number.isInteger(expectedIndexReturnBps) ||
    expectedIndexReturnBps < 0 ||
    expectedIndexReturnBps > 5000
  ) {
    throw new ValidationError(
      'expectedIndexReturnBps must be an integer between 0 and 5000 (0%–50%).'
    );
  }

  const outstanding = loan.status === 'ACTIVE' ? loan.currentOutstandingPrincipalPaise : 0;
  const statusQuoSched = generateAmortizationSchedule(
    outstanding,
    loan.interestRateBps,
    loan.monthlyEmiPaise,
    asOfDate,
    0
  );

  const effectiveLumpSumPaise = Math.min(lumpSumPaise, outstanding);
  const principalAfterLumpSum = Math.max(0, outstanding - effectiveLumpSumPaise);

  const prepaySched = generateAmortizationSchedule(
    principalAfterLumpSum,
    loan.interestRateBps,
    loan.monthlyEmiPaise,
    asOfDate,
    extraMonthlyPaise
  );

  const monthsSaved = Math.max(0, statusQuoSched.totalMonths - prepaySched.totalMonths);
  const interestSavedPaise = Math.max(
    0,
    statusQuoSched.totalInterestPaise - prepaySched.totalInterestPaise
  );
  const prepayTotalOutflow = effectiveLumpSumPaise + prepaySched.totalOutflowPaise;

  // Option C: deploy the exact same surplus capital into an index fund over the status-quo horizon
  const horizonMonths = Math.max(statusQuoSched.totalMonths, prepaySched.totalMonths);
  const sipMonths = prepaySched.totalMonths;
  const totalContributedPaise = effectiveLumpSumPaise + extraMonthlyPaise * sipMonths;
  const projectedCorpusPaise = projectIndexFundCorpusPaise(
    effectiveLumpSumPaise,
    extraMonthlyPaise,
    sipMonths,
    horizonMonths,
    expectedIndexReturnBps
  );
  const projectedGainPaise = Math.max(0, projectedCorpusPaise - totalContributedPaise);

  return {
    loanId: loan.id,
    loanName: loan.name,
    asOfDate,
    currentOutstandingPrincipalPaise: outstanding,
    interestRateBps: loan.interestRateBps,
    monthlyEmiPaise: loan.monthlyEmiPaise,
    statusQuo: {
      remainingMonths: statusQuoSched.totalMonths,
      totalInterestPaise: statusQuoSched.totalInterestPaise,
      totalOutflowPaise: statusQuoSched.totalOutflowPaise,
      payoffDate: statusQuoSched.payoffDate,
      isNegativeAmortization: statusQuoSched.isNegativeAmortization
    },
    prepayment: {
      lumpSumPaise,
      effectiveLumpSumPaise,
      extraMonthlyPaise,
      newRemainingMonths: prepaySched.totalMonths,
      monthsSaved,
      totalInterestPaise: prepaySched.totalInterestPaise,
      interestSavedPaise,
      effectiveInterestRateSavedBps: loan.interestRateBps,
      guaranteedReturnBps: loan.interestRateBps,
      totalOutflowPaise: prepayTotalOutflow,
      payoffDate:
        principalAfterLumpSum === 0 && outstanding > 0 ? asOfDate : prepaySched.payoffDate
    },
    indexInvesting: {
      expectedReturnBps: expectedIndexReturnBps,
      horizonMonths,
      totalContributedPaise,
      projectedCorpusPaise,
      projectedGainPaise,
      netGainVsInterestSavedPaise: projectedGainPaise - interestSavedPaise
    }
  };
}
