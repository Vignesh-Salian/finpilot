import {
  AccountType,
  AmortizationScheduleResponse,
  Loan,
  LoanInterestType,
  LoanPayment,
  LoanPaymentKind,
  LoanReadModel,
  LoansSummary,
  LoansTaxTelemetryResponse,
  LoanStatus,
  LoanTaxTelemetryItem,
  LoanType,
  PrepaymentSimulationRequest,
  PrepaymentSimulationResult
} from '../domain/types';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors';
import {
  CreateLoanData,
  ILoanRepository,
  UpdateLoanData
} from '../repositories/loan.repository';
import { IAccountRepository } from '../repositories/account.repository';
import { IBankRepository } from '../repositories/bank.repository';
import { IPropertyRepository } from '../repositories/property.repository';
import { matchBank } from './bank-normalizer';
import { CompositeBankLogoResolver, IBankLogoResolver } from './bank-logo-resolver';
import { parseISODate } from './subscription-recurrence';
import { getIndianFinancialYearBounds } from './deposit-calculator';
import {
  assertValidLoanInterestType,
  assertValidLoanPaymentKind,
  assertValidLoanStatus,
  assertValidLoanType,
  buildAmortizationScheduleResponse,
  computeMonthlyInterestPaise,
  computeReducingBalanceEmiPaise,
  generateAmortizationSchedule,
  simulateLoanPrepayment
} from './loan-calculator';

export interface CreateLoanDTO {
  name: string;
  institutionName?: string;
  bankId?: string | null;
  loanType: LoanType;
  originalPrincipalPaise: number;
  currentOutstandingPrincipalPaise?: number;
  interestRateBps: number;
  interestType?: LoanInterestType;
  monthlyEmiPaise?: number;
  startDate: string;
  originalTenureMonths: number;
  remainingTenureMonths?: number;
  totalPrincipalPaidPaise?: number;
  totalInterestPaidPaise?: number;
  linkedPropertyId?: string | null;
  linkedAccountId?: string | null;
  status?: LoanStatus;
  notes?: string;
}

export type UpdateLoanDTO = UpdateLoanData;

export interface RecordLoanPaymentDTO {
  paymentDate: string;
  kind: LoanPaymentKind;
  totalAmountPaise: number;
  principalComponentPaise?: number;
  interestComponentPaise?: number;
  notes?: string;
}

export interface LoansOverview {
  loans: LoanReadModel[];
  summary: LoansSummary;
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

function extractNumericIdSeq(id: string): number {
  const match = /(\d+)$/.exec(id);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Loans & Debt Amortization Engine (Milestone 8 / Step 9).
 *
 * Architectural & Financial Invariants:
 * - Strictly integer paise for money and integer basis points for interest rates.
 * - Creating, updating, simulating, recording payments on, or deleting loans NEVER
 *   mutates bank account balances or fabricates ledger transactions.
 * - Tax telemetry (`GET /api/v1/internal/cfo/loans-tax-data`) exports raw interest paid
 *   and principal repaid facts only (Section 24(b), 80C, and 80E rules belong to Nidhish).
 * - Bank logo resolution is strictly presentation metadata and isolated from financial state.
 */
export class LoanService {
  private readonly bankLogoResolver: IBankLogoResolver;

  constructor(
    private loanRepo: ILoanRepository,
    private accountRepo?: IAccountRepository,
    private bankRepo?: IBankRepository,
    bankLogoResolver?: IBankLogoResolver,
    private propertyRepo?: IPropertyRepository
  ) {
    this.bankLogoResolver = bankLogoResolver || new CompositeBankLogoResolver();
  }

  createLoan(dto: CreateLoanDTO): Loan {
    assertValidLoanType(dto.loanType);
    const interestType: LoanInterestType = dto.interestType || 'FLOATING_REPO_LINKED';
    assertValidLoanInterestType(interestType);
    if (dto.status !== undefined) {
      assertValidLoanStatus(dto.status);
    }
    parseISODate(dto.startDate, 'startDate');

    if (!Number.isInteger(dto.originalPrincipalPaise) || dto.originalPrincipalPaise <= 0) {
      throw new ValidationError('Loan originalPrincipalPaise must be a positive integer in paise.');
    }
    if (
      !Number.isInteger(dto.interestRateBps) ||
      dto.interestRateBps < 0 ||
      dto.interestRateBps > 10000
    ) {
      throw new ValidationError(
        'Loan interestRateBps must be an integer between 0 and 10000 (0%–100%).'
      );
    }
    if (
      !Number.isInteger(dto.originalTenureMonths) ||
      dto.originalTenureMonths < 1 ||
      dto.originalTenureMonths > 600
    ) {
      throw new ValidationError('Loan originalTenureMonths must be an integer between 1 and 600.');
    }

    const currentOutstanding =
      dto.currentOutstandingPrincipalPaise !== undefined
        ? dto.currentOutstandingPrincipalPaise
        : dto.originalPrincipalPaise;
    if (!Number.isInteger(currentOutstanding) || currentOutstanding < 0) {
      throw new ValidationError(
        'Loan currentOutstandingPrincipalPaise must be a non-negative integer in paise.'
      );
    }
    if (currentOutstanding > dto.originalPrincipalPaise) {
      throw new ValidationError(
        'currentOutstandingPrincipalPaise cannot exceed originalPrincipalPaise.'
      );
    }

    const remainingTenure =
      dto.remainingTenureMonths !== undefined
        ? dto.remainingTenureMonths
        : currentOutstanding === 0
          ? 0
          : dto.originalTenureMonths;
    if (
      !Number.isInteger(remainingTenure) ||
      remainingTenure < 0 ||
      remainingTenure > 600
    ) {
      throw new ValidationError('Loan remainingTenureMonths must be an integer between 0 and 600.');
    }

    const effectiveStatus: LoanStatus =
      dto.status || (currentOutstanding === 0 ? 'PAID_OFF' : 'ACTIVE');

    if (effectiveStatus === 'ACTIVE' && currentOutstanding > 0 && remainingTenure === 0) {
      throw new ValidationError(
        'Active loan with outstanding principal must have remainingTenureMonths >= 1.'
      );
    }

    // Derive deterministic reducing-balance EMI if caller omitted monthlyEmiPaise
    const computedEmi =
      currentOutstanding > 0 && remainingTenure > 0
        ? computeReducingBalanceEmiPaise(
            currentOutstanding,
            dto.interestRateBps,
            remainingTenure
          )
        : computeReducingBalanceEmiPaise(
            dto.originalPrincipalPaise,
            dto.interestRateBps,
            dto.originalTenureMonths
          );
    const monthlyEmiPaise =
      dto.monthlyEmiPaise !== undefined ? dto.monthlyEmiPaise : computedEmi;
    if (!Number.isInteger(monthlyEmiPaise) || monthlyEmiPaise < 0) {
      throw new ValidationError('Loan monthlyEmiPaise must be a non-negative integer in paise.');
    }
    if (effectiveStatus === 'ACTIVE' && currentOutstanding > 0 && monthlyEmiPaise <= 0) {
      throw new ValidationError('Active loan monthlyEmiPaise must be a positive integer in paise.');
    }

    // Validate optional linked references & prevent Credit Card Account/Loan Net Worth double-counting
    let linkedAccountId: string | null = null;
    if (dto.linkedAccountId !== undefined && dto.linkedAccountId !== null) {
      const linkedAcc = this.accountRepo ? this.accountRepo.findById(dto.linkedAccountId) : undefined;
      if (this.accountRepo && !linkedAcc) {
        throw new NotFoundError(`Linked account not found: ${dto.linkedAccountId}`);
      }
      if (dto.loanType === 'CREDIT_CARD' && linkedAcc && linkedAcc.type === AccountType.CREDIT_CARD) {
        throw new ValidationError(
          `Cannot link a CREDIT_CARD loan to Credit Card account '${linkedAcc.name}' — credit card dues are already counted under Liabilities in Net Worth.`
        );
      }
      linkedAccountId = dto.linkedAccountId;
    }

    if (dto.loanType === 'CREDIT_CARD' && this.accountRepo) {
      const normLoanName = dto.name.trim().toLowerCase();
      const dupCcAcc = this.accountRepo
        .findAll()
        .find(
          a =>
            a.type === AccountType.CREDIT_CARD &&
            a.name.trim().toLowerCase() === normLoanName
        );
      if (dupCcAcc) {
        throw new ValidationError(
          `Credit Card '${dupCcAcc.name}' is already tracked under Accounts & Wallets. Avoid duplicating it as a CREDIT_CARD loan to prevent double-counting in Net Worth.`
        );
      }
    }

    let linkedPropertyId: string | null = null;
    if (dto.linkedPropertyId !== undefined && dto.linkedPropertyId !== null) {
      if (this.propertyRepo && !this.propertyRepo.findPropertyById(dto.linkedPropertyId)) {
        throw new NotFoundError(`Linked property not found: ${dto.linkedPropertyId}`);
      }
      linkedPropertyId = dto.linkedPropertyId;
    }

    // Resolve bank identity cleanly
    const { bankId, institutionName } = this.resolveBankAndInstitution(
      dto.bankId,
      dto.institutionName,
      dto.name
    );

    const createData: CreateLoanData = {
      name: dto.name,
      institutionName,
      bankId,
      loanType: dto.loanType,
      originalPrincipalPaise: dto.originalPrincipalPaise,
      currentOutstandingPrincipalPaise:
        effectiveStatus === 'PAID_OFF' ? 0 : currentOutstanding,
      interestRateBps: dto.interestRateBps,
      interestType,
      monthlyEmiPaise,
      startDate: dto.startDate,
      originalTenureMonths: dto.originalTenureMonths,
      remainingTenureMonths: effectiveStatus === 'PAID_OFF' ? 0 : remainingTenure,
      totalPrincipalPaidPaise:
        dto.totalPrincipalPaidPaise ??
        Math.max(
          0,
          dto.originalPrincipalPaise - (effectiveStatus === 'PAID_OFF' ? 0 : currentOutstanding)
        ),
      totalInterestPaidPaise: dto.totalInterestPaidPaise ?? 0,
      linkedPropertyId,
      linkedAccountId,
      status: effectiveStatus,
      notes: dto.notes
    };

    return this.loanRepo.createLoan(createData);
  }

  getLoanById(id: string): Loan {
    const loan = this.loanRepo.findLoanById(id);
    if (!loan) {
      throw new NotFoundError(`Loan not found: ${id}`);
    }
    return loan;
  }

  updateLoan(id: string, dto: UpdateLoanDTO): Loan {
    const existing = this.getLoanById(id);

    if (dto.loanType !== undefined) {
      assertValidLoanType(dto.loanType);
    }
    if (dto.interestType !== undefined) {
      assertValidLoanInterestType(dto.interestType);
    }
    if (dto.status !== undefined) {
      assertValidLoanStatus(dto.status);
    }
    if (dto.startDate !== undefined) {
      parseISODate(dto.startDate, 'startDate');
    }

    const nextLoanType = dto.loanType !== undefined ? dto.loanType : existing.loanType;
    const nextLoanName = dto.name !== undefined ? dto.name.trim() : existing.name;
    const nextLinkedAccId =
      'linkedAccountId' in dto ? dto.linkedAccountId : existing.linkedAccountId;

    if ('linkedAccountId' in dto && dto.linkedAccountId !== undefined && dto.linkedAccountId !== null) {
      if (this.accountRepo && !this.accountRepo.findById(dto.linkedAccountId)) {
        throw new NotFoundError(`Linked account not found: ${dto.linkedAccountId}`);
      }
    }
    if (nextLoanType === 'CREDIT_CARD' && this.accountRepo) {
      if (nextLinkedAccId) {
        const linkedAcc = this.accountRepo.findById(nextLinkedAccId);
        if (linkedAcc && linkedAcc.type === AccountType.CREDIT_CARD) {
          throw new ValidationError(
            `Cannot link a CREDIT_CARD loan to Credit Card account '${linkedAcc.name}' — credit card dues are already counted under Liabilities in Net Worth.`
          );
        }
      }
      const normName = nextLoanName.toLowerCase();
      const dupCcAcc = this.accountRepo
        .findAll()
        .find(
          a =>
            a.type === AccountType.CREDIT_CARD &&
            a.name.trim().toLowerCase() === normName
        );
      if (dupCcAcc) {
        throw new ValidationError(
          `Credit Card '${dupCcAcc.name}' is already tracked under Accounts & Wallets. Avoid duplicating it as a CREDIT_CARD loan to prevent double-counting in Net Worth.`
        );
      }
    }
    if ('linkedPropertyId' in dto && dto.linkedPropertyId !== undefined && dto.linkedPropertyId !== null) {
      if (this.propertyRepo && !this.propertyRepo.findPropertyById(dto.linkedPropertyId)) {
        throw new NotFoundError(`Linked property not found: ${dto.linkedPropertyId}`);
      }
    }

    const patch: UpdateLoanData = { ...dto };

    if ('bankId' in dto || dto.institutionName !== undefined) {
      const resolved = this.resolveBankAndInstitution(
        'bankId' in dto ? dto.bankId : undefined,
        dto.institutionName ?? existing.institutionName,
        dto.name ?? existing.name
      );
      patch.bankId = resolved.bankId;
      if (dto.institutionName !== undefined || ('bankId' in dto && resolved.institutionName)) {
        patch.institutionName = resolved.institutionName;
      }
    }

    const nextOriginal = patch.originalPrincipalPaise ?? existing.originalPrincipalPaise;
    let nextOutstanding =
      patch.currentOutstandingPrincipalPaise ?? existing.currentOutstandingPrincipalPaise;
    if (nextOutstanding > nextOriginal) {
      throw new ValidationError(
        'currentOutstandingPrincipalPaise cannot exceed originalPrincipalPaise.'
      );
    }

    if (patch.status === 'PAID_OFF') {
      nextOutstanding = 0;
      patch.currentOutstandingPrincipalPaise = 0;
      patch.remainingTenureMonths = 0;
    }

    const updated = this.loanRepo.updateLoan(id, patch);
    if (!updated) {
      throw new NotFoundError(`Loan not found: ${id}`);
    }
    return updated;
  }

  deleteLoan(id: string): boolean {
    const loan = this.getLoanById(id);
    if (this.propertyRepo) {
      const referencingProps = this.propertyRepo
        .findAllProperties()
        .filter(p => p.linkedMortgageLoanId === id);
      if (referencingProps.length > 0) {
        throw new ConflictError(
          `Cannot delete loan '${loan.name}' because it is linked as the mortgage on property '${referencingProps[0].name}'. Unlink the property first.`
        );
      }
    }
    return this.loanRepo.deleteLoan(id);
  }

  /**
   * Records an EMI or Prepayment against a loan without mutating bank accounts or ledger transactions.
   * - For PREPAYMENT: defaults to 100% principal reduction (0 interest) unless explicit split provided.
   * - For EMI: if split omitted, derives reducing-balance interest = round(outstanding * R) and principal = total - interest.
   * - Automatically updates outstanding principal, cumulative paid totals, remaining tenure, and status (PAID_OFF at 0).
   */
  recordPayment(loanId: string, dto: RecordLoanPaymentDTO): { loan: Loan; payment: LoanPayment } {
    const loan = this.getLoanById(loanId);
    if (loan.status !== 'ACTIVE') {
      throw new ValidationError(
        `Cannot record payment on loan '${loan.name}' with status ${loan.status}.`
      );
    }
    assertValidLoanPaymentKind(dto.kind);
    parseISODate(dto.paymentDate, 'paymentDate');

    if (dto.paymentDate < loan.startDate) {
      throw new ValidationError(
        `Payment date (${dto.paymentDate}) cannot be earlier than loan startDate (${loan.startDate}).`
      );
    }
    if (!Number.isInteger(dto.totalAmountPaise) || dto.totalAmountPaise <= 0) {
      throw new ValidationError('Payment totalAmountPaise must be a positive integer in paise.');
    }

    let principalComponent: number;
    let interestComponent: number;

    if (
      dto.principalComponentPaise !== undefined &&
      dto.interestComponentPaise !== undefined
    ) {
      principalComponent = dto.principalComponentPaise;
      interestComponent = dto.interestComponentPaise;
      if (principalComponent + interestComponent !== dto.totalAmountPaise) {
        throw new ValidationError(
          'principalComponentPaise + interestComponentPaise must equal totalAmountPaise.'
        );
      }
    } else if (dto.kind === 'PREPAYMENT') {
      principalComponent = dto.totalAmountPaise;
      interestComponent = 0;
    } else {
      // Standard EMI reducing-balance split
      const monthlyInterest = computeMonthlyInterestPaise(
        loan.currentOutstandingPrincipalPaise,
        loan.interestRateBps
      );
      interestComponent = Math.min(dto.totalAmountPaise, monthlyInterest);
      principalComponent = dto.totalAmountPaise - interestComponent;
    }

    if (principalComponent > loan.currentOutstandingPrincipalPaise) {
      throw new ValidationError(
        `Principal component (${principalComponent} paise) exceeds current outstanding principal (${loan.currentOutstandingPrincipalPaise} paise).`
      );
    }

    const outstandingAfter = loan.currentOutstandingPrincipalPaise - principalComponent;
    const payment = this.loanRepo.createPayment({
      loanId,
      paymentDate: dto.paymentDate,
      kind: dto.kind,
      totalAmountPaise: dto.totalAmountPaise,
      principalComponentPaise: principalComponent,
      interestComponentPaise: interestComponent,
      outstandingAfterPaise: outstandingAfter,
      notes: dto.notes
    });

    const nextStatus: LoanStatus = outstandingAfter === 0 ? 'PAID_OFF' : 'ACTIVE';
    let nextRemainingTenure = 0;
    if (outstandingAfter > 0) {
      const recalc = generateAmortizationSchedule(
        outstandingAfter,
        loan.interestRateBps,
        loan.monthlyEmiPaise,
        dto.paymentDate,
        0
      );
      nextRemainingTenure =
        recalc.totalMonths > 0
          ? recalc.totalMonths
          : Math.max(1, loan.remainingTenureMonths - (dto.kind === 'EMI' ? 1 : 0));
    }

    const updatedLoan = this.loanRepo.updateLoan(loanId, {
      currentOutstandingPrincipalPaise: outstandingAfter,
      totalPrincipalPaidPaise: loan.totalPrincipalPaidPaise + principalComponent,
      totalInterestPaidPaise: loan.totalInterestPaidPaise + interestComponent,
      remainingTenureMonths: nextRemainingTenure,
      status: nextStatus
    })!;

    return { loan: updatedLoan, payment };
  }

  deletePayment(loanId: string, paymentId: string): Loan {
    const loan = this.getLoanById(loanId);
    const payment = this.loanRepo.findPaymentById(paymentId);
    if (!payment || payment.loanId !== loanId) {
      throw new NotFoundError(`Loan payment not found: ${paymentId}`);
    }

    this.loanRepo.deletePayment(paymentId);

    const restoredOutstanding = Math.min(
      loan.originalPrincipalPaise,
      loan.currentOutstandingPrincipalPaise + payment.principalComponentPaise
    );
    const restoredPrincipalPaid = Math.max(
      0,
      loan.totalPrincipalPaidPaise - payment.principalComponentPaise
    );
    const restoredInterestPaid = Math.max(
      0,
      loan.totalInterestPaidPaise - payment.interestComponentPaise
    );
    const restoredStatus: LoanStatus =
      restoredOutstanding > 0 && loan.status === 'PAID_OFF' ? 'ACTIVE' : loan.status;

    let restoredRemaining = 0;
    if (restoredOutstanding > 0) {
      const recalc = generateAmortizationSchedule(
        restoredOutstanding,
        loan.interestRateBps,
        loan.monthlyEmiPaise,
        getTodayISODate(),
        0
      );
      restoredRemaining =
        recalc.totalMonths > 0 ? recalc.totalMonths : Math.max(1, loan.remainingTenureMonths + 1);
    }

    return this.loanRepo.updateLoan(loanId, {
      currentOutstandingPrincipalPaise: restoredOutstanding,
      totalPrincipalPaidPaise: restoredPrincipalPaid,
      totalInterestPaidPaise: restoredInterestPaid,
      remainingTenureMonths: restoredRemaining,
      status: restoredStatus
    })!;
  }

  getAmortizationSchedule(
    loanId: string,
    options?: { asOfDate?: string; extraMonthlyPaise?: number }
  ): AmortizationScheduleResponse {
    const loan = this.getLoanById(loanId);
    const refDate = options?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const extra = options?.extraMonthlyPaise ?? 0;
    if (!Number.isInteger(extra) || extra < 0) {
      throw new ValidationError('extraMonthlyPaise must be a non-negative integer in paise.');
    }
    return buildAmortizationScheduleResponse(loan, refDate, extra);
  }

  simulatePrepayment(
    loanId: string,
    request: PrepaymentSimulationRequest,
    asOfDate?: string
  ): PrepaymentSimulationResult {
    const loan = this.getLoanById(loanId);
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    return simulateLoanPrepayment(loan, request, refDate);
  }

  getLoanReadModel(loanId: string, asOfDate?: string): LoanReadModel {
    const loan = this.getLoanById(loanId);
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    return this.toReadModel(loan, refDate);
  }

  getLoansOverview(options?: {
    asOfDate?: string;
    status?: LoanStatus;
    loanType?: LoanType;
  }): LoansOverview {
    const refDate = options?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    if (options?.status !== undefined) {
      assertValidLoanStatus(options.status);
    }
    if (options?.loanType !== undefined) {
      assertValidLoanType(options.loanType);
    }

    let rawLoans = this.loanRepo.findAllLoans();
    if (options?.status) {
      rawLoans = rawLoans.filter(l => l.status === options.status);
    }
    if (options?.loanType) {
      rawLoans = rawLoans.filter(l => l.loanType === options.loanType);
    }

    const models = rawLoans.map(l => this.toReadModel(l, refDate));

    // Active loans first sorted by highest APR (Avalanche priority), then largest outstanding
    models.sort((a, b) => {
      const aActive = a.status === 'ACTIVE' ? 0 : 1;
      const bActive = b.status === 'ACTIVE' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      if (b.interestRateBps !== a.interestRateBps) {
        return b.interestRateBps - a.interestRateBps;
      }
      if (b.currentOutstandingPrincipalPaise !== a.currentOutstandingPrincipalPaise) {
        return b.currentOutstandingPrincipalPaise - a.currentOutstandingPrincipalPaise;
      }
      return a.id.localeCompare(b.id);
    });

    const active = models.filter(m => m.status === 'ACTIVE');
    const paidOff = models.filter(m => m.status === 'PAID_OFF');
    const refinanced = models.filter(m => m.status === 'REFINANCED');

    const totalOriginalPrincipalPaise = active.reduce((s, m) => s + m.originalPrincipalPaise, 0);
    const totalOutstandingPrincipalPaise = active.reduce(
      (s, m) => s + m.currentOutstandingPrincipalPaise,
      0
    );
    const totalMonthlyEmiPaise = active.reduce((s, m) => s + m.monthlyEmiPaise, 0);
    const totalPrincipalPaidPaise = models.reduce((s, m) => s + m.totalPrincipalPaidPaise, 0);
    const totalInterestPaidPaise = models.reduce((s, m) => s + m.totalInterestPaidPaise, 0);
    const totalProjectedRemainingInterestPaise = active.reduce(
      (s, m) => s + m.projectedRemainingInterestPaise,
      0
    );

    const weightedRateNumerator = active.reduce(
      (s, m) => s + m.currentOutstandingPrincipalPaise * m.interestRateBps,
      0
    );
    const weightedAverageRateBps =
      totalOutstandingPrincipalPaise > 0
        ? Math.round(weightedRateNumerator / totalOutstandingPrincipalPaise)
        : 0;

    const highAprDebtCount = active.filter(m => m.isHighAprAlert).length;

    const activeWithBalance = active.filter(m => m.currentOutstandingPrincipalPaise > 0);
    let avalanchePriorityLoanId: string | null = null;
    let snowballPriorityLoanId: string | null = null;

    if (activeWithBalance.length > 0) {
      const byAvalanche = [...activeWithBalance].sort((a, b) => {
        if (b.interestRateBps !== a.interestRateBps) return b.interestRateBps - a.interestRateBps;
        return b.currentOutstandingPrincipalPaise - a.currentOutstandingPrincipalPaise;
      });
      avalanchePriorityLoanId = byAvalanche[0].id;

      const bySnowball = [...activeWithBalance].sort((a, b) => {
        if (a.currentOutstandingPrincipalPaise !== b.currentOutstandingPrincipalPaise) {
          return a.currentOutstandingPrincipalPaise - b.currentOutstandingPrincipalPaise;
        }
        return b.interestRateBps - a.interestRateBps;
      });
      snowballPriorityLoanId = bySnowball[0].id;
    }

    return {
      loans: models,
      summary: {
        activeCount: active.length,
        paidOffCount: paidOff.length,
        refinancedCount: refinanced.length,
        totalOriginalPrincipalPaise,
        totalOutstandingPrincipalPaise,
        totalMonthlyEmiPaise,
        totalPrincipalPaidPaise,
        totalInterestPaidPaise,
        totalProjectedRemainingInterestPaise,
        weightedAverageRateBps,
        highAprDebtCount,
        avalanchePriorityLoanId,
        snowballPriorityLoanId
      }
    };
  }

  /**
   * Vignesh -> Nidhish Loan Tax Telemetry Contract (`GET /api/v1/internal/cfo/loans-tax-data`).
   * Exports raw interest paid & principal repaid facts for the Indian Financial Year (Apr 1 – Mar 31).
   * Statutory deduction caps (Section 24(b), Section 80C, Section 80E) are strictly computed by Nidhish.
   */
  getLoansTaxTelemetry(
    asOfDate?: string,
    scope: 'fy' | 'all' = 'fy'
  ): LoansTaxTelemetryResponse {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const fy = getIndianFinancialYearBounds(refDate);

    const allLoans = this.loanRepo.findAllLoans();
    const items: LoanTaxTelemetryItem[] = [];

    let homeLoanInterestPaidFyPaise = 0;
    let homeLoanPrincipalRepaidFyPaise = 0;
    let educationLoanInterestPaidFyPaise = 0;
    let totalInterestPaidFyPaise = 0;
    let totalPrincipalRepaidFyPaise = 0;

    for (const loan of allLoans) {
      const payments = this.loanRepo.findPaymentsByLoanId(loan.id);
      const scopedPayments =
        scope === 'all'
          ? payments
          : payments.filter(
              p => p.paymentDate >= fy.fyStartDate && p.paymentDate <= fy.fyEndDate
            );

      const interestInScope = scopedPayments.reduce((s, p) => s + p.interestComponentPaise, 0);
      const principalInScope = scopedPayments.reduce((s, p) => s + p.principalComponentPaise, 0);

      totalInterestPaidFyPaise += interestInScope;
      totalPrincipalRepaidFyPaise += principalInScope;

      if (loan.loanType === 'HOME_LOAN') {
        homeLoanInterestPaidFyPaise += interestInScope;
        homeLoanPrincipalRepaidFyPaise += principalInScope;
      } else if (loan.loanType === 'EDUCATION_LOAN') {
        educationLoanInterestPaidFyPaise += interestInScope;
      }

      items.push({
        loanId: loan.id,
        loanName: loan.name,
        institutionName: loan.institutionName,
        loanType: loan.loanType,
        interestType: loan.interestType,
        status: loan.status,
        linkedPropertyId: loan.linkedPropertyId ?? null,
        currentOutstandingPrincipalPaise: loan.currentOutstandingPrincipalPaise,
        interestPaidFyPaise: interestInScope,
        principalRepaidFyPaise: principalInScope,
        totalPaymentsInScopeCount: scopedPayments.length
      });
    }

    return {
      financialYear: fy.financialYear,
      fyStartDate: fy.fyStartDate,
      fyEndDate: fy.fyEndDate,
      asOfDate: refDate,
      homeLoanInterestPaidFyPaise,
      homeLoanPrincipalRepaidFyPaise,
      educationLoanInterestPaidFyPaise,
      totalInterestPaidFyPaise,
      totalPrincipalRepaidFyPaise,
      loans: items
    };
  }

  private resolveBankAndInstitution(
    requestedBankId: string | null | undefined,
    requestedInstitutionName: string | undefined,
    loanName: string
  ): { bankId: string | null; institutionName: string } {
    let bankId: string | null = null;
    let institutionName = (requestedInstitutionName || '').trim();

    if (requestedBankId !== undefined && requestedBankId !== null && this.bankRepo) {
      const bank = this.bankRepo.findById(requestedBankId);
      if (!bank) {
        throw new NotFoundError(`Bank not found: ${requestedBankId}`);
      }
      bankId = bank.id;
      if (!institutionName) {
        institutionName = bank.canonicalName;
      }
    } else if (requestedBankId !== null && this.bankRepo) {
      const allBanks = this.bankRepo.findAll();
      const firstMatch = institutionName ? matchBank(institutionName, allBanks) : null;
      const matched =
        firstMatch && firstMatch.bankId ? firstMatch : matchBank(loanName, allBanks);
      if (matched && matched.bankId) {
        bankId = matched.bankId;
        if (!institutionName && matched.canonicalName) {
          institutionName = matched.canonicalName;
        }
      }
    }

    if (!institutionName) {
      throw new ValidationError('Loan institutionName is required.');
    }

    return { bankId, institutionName };
  }

  private toReadModel(loan: Loan, asOfDate: string): LoanReadModel {
    const bank = loan.bankId && this.bankRepo ? this.bankRepo.findById(loan.bankId) : undefined;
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
      bankLogoKey = null;
      bankLogoUrl = null;
    }

    const linkedProp =
      loan.linkedPropertyId && this.propertyRepo
        ? this.propertyRepo.findPropertyById(loan.linkedPropertyId)
        : undefined;
    const linkedAcc =
      loan.linkedAccountId && this.accountRepo
        ? this.accountRepo.findById(loan.linkedAccountId)
        : undefined;

    const activePrincipal = loan.status === 'ACTIVE' ? loan.currentOutstandingPrincipalPaise : 0;
    const sched = generateAmortizationSchedule(
      activePrincipal,
      loan.interestRateBps,
      loan.monthlyEmiPaise,
      asOfDate,
      0
    );

    const computedEmiPaise =
      activePrincipal > 0 && loan.remainingTenureMonths > 0
        ? computeReducingBalanceEmiPaise(
            activePrincipal,
            loan.interestRateBps,
            loan.remainingTenureMonths
          )
        : loan.monthlyEmiPaise;

    const nextMonthInterestPaise =
      activePrincipal > 0
        ? computeMonthlyInterestPaise(activePrincipal, loan.interestRateBps)
        : 0;
    const nextMonthPrincipalPaise =
      activePrincipal > 0
        ? Math.min(
            activePrincipal,
            Math.max(0, loan.monthlyEmiPaise - nextMonthInterestPaise)
          )
        : 0;

    const totalLifetimeInterestPaise = loan.totalInterestPaidPaise + sched.totalInterestPaise;
    const totalCostOfDebtPaise = loan.originalPrincipalPaise + totalLifetimeInterestPaise;
    const interestToPrincipalRatioBps =
      loan.originalPrincipalPaise > 0
        ? Math.round((totalLifetimeInterestPaise * 10000) / loan.originalPrincipalPaise)
        : 0;
    const principalPaidPercentBps =
      loan.originalPrincipalPaise > 0
        ? Math.min(
            10000,
            Math.max(
              0,
              Math.round(
                ((loan.originalPrincipalPaise - loan.currentOutstandingPrincipalPaise) * 10000) /
                  loan.originalPrincipalPaise
              )
            )
          )
        : 10000;

    const payments = this.loanRepo
      .findPaymentsByLoanId(loan.id)
      .sort((a, b) => {
        if (b.paymentDate !== a.paymentDate) return b.paymentDate.localeCompare(a.paymentDate);
        const seqDiff = extractNumericIdSeq(b.id) - extractNumericIdSeq(a.id);
        if (seqDiff !== 0) return seqDiff;
        return b.id.localeCompare(a.id);
      });

    return {
      ...loan,
      bankName: bank ? bank.canonicalName : null,
      bankLogoKey,
      bankLogoUrl,
      linkedPropertyName: linkedProp ? linkedProp.name : null,
      linkedAccountName: linkedAcc ? linkedAcc.name : null,
      computedEmiPaise,
      nextMonthInterestPaise,
      nextMonthPrincipalPaise,
      projectedRemainingInterestPaise: sched.totalInterestPaise,
      totalCostOfDebtPaise,
      interestToPrincipalRatioBps,
      principalPaidPercentBps,
      estimatedPayoffDate: sched.payoffDate,
      isNegativeAmortization: sched.isNegativeAmortization,
      isHighAprAlert:
        loan.status === 'ACTIVE' &&
        loan.currentOutstandingPrincipalPaise > 0 &&
        (loan.loanType === 'CREDIT_CARD' || loan.interestRateBps >= 1400),
      paymentsCount: payments.length,
      payments
    };
  }
}
