import {
  Loan,
  LoanInterestType,
  LoanPayment,
  LoanPaymentKind,
  LoanStatus,
  LoanType
} from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface CreateLoanData {
  name: string;
  institutionName: string;
  bankId?: string | null;
  loanType: LoanType;
  originalPrincipalPaise: number;
  currentOutstandingPrincipalPaise: number;
  interestRateBps: number;
  interestType: LoanInterestType;
  monthlyEmiPaise: number;
  startDate: string;
  originalTenureMonths: number;
  remainingTenureMonths: number;
  totalPrincipalPaidPaise?: number;
  totalInterestPaidPaise?: number;
  linkedPropertyId?: string | null;
  linkedAccountId?: string | null;
  status?: LoanStatus;
  notes?: string;
}

export interface UpdateLoanData {
  name?: string;
  institutionName?: string;
  bankId?: string | null;
  loanType?: LoanType;
  originalPrincipalPaise?: number;
  currentOutstandingPrincipalPaise?: number;
  interestRateBps?: number;
  interestType?: LoanInterestType;
  monthlyEmiPaise?: number;
  startDate?: string;
  originalTenureMonths?: number;
  remainingTenureMonths?: number;
  totalPrincipalPaidPaise?: number;
  totalInterestPaidPaise?: number;
  linkedPropertyId?: string | null;
  linkedAccountId?: string | null;
  status?: LoanStatus;
  notes?: string;
}

export interface CreateLoanPaymentData {
  loanId: string;
  paymentDate: string;
  kind: LoanPaymentKind;
  totalAmountPaise: number;
  principalComponentPaise: number;
  interestComponentPaise: number;
  outstandingAfterPaise: number;
  notes?: string;
}

export interface ILoanRepository {
  createLoan(data: CreateLoanData): Loan;
  findLoanById(id: string): Loan | undefined;
  findAllLoans(): Loan[];
  updateLoan(id: string, patch: UpdateLoanData): Loan | undefined;
  deleteLoan(id: string): boolean;

  createPayment(data: CreateLoanPaymentData): LoanPayment;
  findPaymentById(id: string): LoanPayment | undefined;
  findPaymentsByLoanId(loanId: string): LoanPayment[];
  deletePayment(id: string): boolean;
  deletePaymentsByLoanId(loanId: string): number;
}

export class InMemoryLoanRepository implements ILoanRepository {
  private readonly loans = new Map<string, Loan>();
  private readonly payments = new Map<string, LoanPayment>();
  private loanCounter = 1;
  private paymentCounter = 1;

  createLoan(data: CreateLoanData): Loan {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Loan name is required.');
    }
    if (!data.institutionName || data.institutionName.trim() === '') {
      throw new ValidationError('Loan institutionName is required.');
    }
    if (!Number.isInteger(data.originalPrincipalPaise) || data.originalPrincipalPaise <= 0) {
      throw new ValidationError('Loan originalPrincipalPaise must be a positive integer in paise.');
    }
    if (
      !Number.isInteger(data.currentOutstandingPrincipalPaise) ||
      data.currentOutstandingPrincipalPaise < 0
    ) {
      throw new ValidationError(
        'Loan currentOutstandingPrincipalPaise must be a non-negative integer in paise.'
      );
    }
    if (
      !Number.isInteger(data.interestRateBps) ||
      data.interestRateBps < 0 ||
      data.interestRateBps > 10000
    ) {
      throw new ValidationError(
        'Loan interestRateBps must be an integer between 0 and 10000 (0%–100%).'
      );
    }
    if (!Number.isInteger(data.monthlyEmiPaise) || data.monthlyEmiPaise < 0) {
      throw new ValidationError('Loan monthlyEmiPaise must be a non-negative integer in paise.');
    }
    if (
      !Number.isInteger(data.originalTenureMonths) ||
      data.originalTenureMonths < 1 ||
      data.originalTenureMonths > 600
    ) {
      throw new ValidationError('Loan originalTenureMonths must be an integer between 1 and 600.');
    }
    if (
      !Number.isInteger(data.remainingTenureMonths) ||
      data.remainingTenureMonths < 0 ||
      data.remainingTenureMonths > 600
    ) {
      throw new ValidationError('Loan remainingTenureMonths must be an integer between 0 and 600.');
    }
    const principalPaid =
      data.totalPrincipalPaidPaise ??
      Math.max(0, data.originalPrincipalPaise - data.currentOutstandingPrincipalPaise);
    if (!Number.isInteger(principalPaid) || principalPaid < 0) {
      throw new ValidationError('Loan totalPrincipalPaidPaise must be a non-negative integer in paise.');
    }
    const interestPaid = data.totalInterestPaidPaise ?? 0;
    if (!Number.isInteger(interestPaid) || interestPaid < 0) {
      throw new ValidationError('Loan totalInterestPaidPaise must be a non-negative integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `loan_${this.loanCounter++}`;
    const loan: Loan = {
      id,
      name: data.name.trim(),
      institutionName: data.institutionName.trim(),
      bankId: 'bankId' in data ? data.bankId : null,
      loanType: data.loanType,
      originalPrincipalPaise: data.originalPrincipalPaise,
      currentOutstandingPrincipalPaise: data.currentOutstandingPrincipalPaise,
      interestRateBps: data.interestRateBps,
      interestType: data.interestType,
      monthlyEmiPaise: data.monthlyEmiPaise,
      startDate: data.startDate,
      originalTenureMonths: data.originalTenureMonths,
      remainingTenureMonths: data.remainingTenureMonths,
      totalPrincipalPaidPaise: principalPaid,
      totalInterestPaidPaise: interestPaid,
      linkedPropertyId: 'linkedPropertyId' in data ? data.linkedPropertyId : null,
      linkedAccountId: 'linkedAccountId' in data ? data.linkedAccountId : null,
      status: data.status || (data.currentOutstandingPrincipalPaise === 0 ? 'PAID_OFF' : 'ACTIVE'),
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.loans.set(id, loan);
    return { ...loan };
  }

  findLoanById(id: string): Loan | undefined {
    const loan = this.loans.get(id);
    return loan ? { ...loan } : undefined;
  }

  findAllLoans(): Loan[] {
    return Array.from(this.loans.values()).map(l => ({ ...l }));
  }

  updateLoan(id: string, patch: UpdateLoanData): Loan | undefined {
    const existing = this.loans.get(id);
    if (!existing) return undefined;

    if (patch.name !== undefined && patch.name.trim() === '') {
      throw new ValidationError('Loan name cannot be empty.');
    }
    if (patch.institutionName !== undefined && patch.institutionName.trim() === '') {
      throw new ValidationError('Loan institutionName cannot be empty.');
    }
    if (
      patch.originalPrincipalPaise !== undefined &&
      (!Number.isInteger(patch.originalPrincipalPaise) || patch.originalPrincipalPaise <= 0)
    ) {
      throw new ValidationError('Loan originalPrincipalPaise must be a positive integer in paise.');
    }
    if (
      patch.currentOutstandingPrincipalPaise !== undefined &&
      (!Number.isInteger(patch.currentOutstandingPrincipalPaise) ||
        patch.currentOutstandingPrincipalPaise < 0)
    ) {
      throw new ValidationError(
        'Loan currentOutstandingPrincipalPaise must be a non-negative integer in paise.'
      );
    }
    if (
      patch.interestRateBps !== undefined &&
      (!Number.isInteger(patch.interestRateBps) ||
        patch.interestRateBps < 0 ||
        patch.interestRateBps > 10000)
    ) {
      throw new ValidationError(
        'Loan interestRateBps must be an integer between 0 and 10000 (0%–100%).'
      );
    }
    if (
      patch.monthlyEmiPaise !== undefined &&
      (!Number.isInteger(patch.monthlyEmiPaise) || patch.monthlyEmiPaise < 0)
    ) {
      throw new ValidationError('Loan monthlyEmiPaise must be a non-negative integer in paise.');
    }
    if (
      patch.originalTenureMonths !== undefined &&
      (!Number.isInteger(patch.originalTenureMonths) ||
        patch.originalTenureMonths < 1 ||
        patch.originalTenureMonths > 600)
    ) {
      throw new ValidationError('Loan originalTenureMonths must be an integer between 1 and 600.');
    }
    if (
      patch.remainingTenureMonths !== undefined &&
      (!Number.isInteger(patch.remainingTenureMonths) ||
        patch.remainingTenureMonths < 0 ||
        patch.remainingTenureMonths > 600)
    ) {
      throw new ValidationError('Loan remainingTenureMonths must be an integer between 0 and 600.');
    }
    if (
      patch.totalPrincipalPaidPaise !== undefined &&
      (!Number.isInteger(patch.totalPrincipalPaidPaise) || patch.totalPrincipalPaidPaise < 0)
    ) {
      throw new ValidationError('Loan totalPrincipalPaidPaise must be a non-negative integer in paise.');
    }
    if (
      patch.totalInterestPaidPaise !== undefined &&
      (!Number.isInteger(patch.totalInterestPaidPaise) || patch.totalInterestPaidPaise < 0)
    ) {
      throw new ValidationError('Loan totalInterestPaidPaise must be a non-negative integer in paise.');
    }

    const updated: Loan = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      institutionName:
        patch.institutionName !== undefined
          ? patch.institutionName.trim()
          : existing.institutionName,
      bankId: 'bankId' in patch ? patch.bankId : existing.bankId,
      loanType: patch.loanType !== undefined ? patch.loanType : existing.loanType,
      originalPrincipalPaise:
        patch.originalPrincipalPaise !== undefined
          ? patch.originalPrincipalPaise
          : existing.originalPrincipalPaise,
      currentOutstandingPrincipalPaise:
        patch.currentOutstandingPrincipalPaise !== undefined
          ? patch.currentOutstandingPrincipalPaise
          : existing.currentOutstandingPrincipalPaise,
      interestRateBps:
        patch.interestRateBps !== undefined ? patch.interestRateBps : existing.interestRateBps,
      interestType:
        patch.interestType !== undefined ? patch.interestType : existing.interestType,
      monthlyEmiPaise:
        patch.monthlyEmiPaise !== undefined ? patch.monthlyEmiPaise : existing.monthlyEmiPaise,
      startDate: patch.startDate !== undefined ? patch.startDate : existing.startDate,
      originalTenureMonths:
        patch.originalTenureMonths !== undefined
          ? patch.originalTenureMonths
          : existing.originalTenureMonths,
      remainingTenureMonths:
        patch.remainingTenureMonths !== undefined
          ? patch.remainingTenureMonths
          : existing.remainingTenureMonths,
      totalPrincipalPaidPaise:
        patch.totalPrincipalPaidPaise !== undefined
          ? patch.totalPrincipalPaidPaise
          : existing.totalPrincipalPaidPaise,
      totalInterestPaidPaise:
        patch.totalInterestPaidPaise !== undefined
          ? patch.totalInterestPaidPaise
          : existing.totalInterestPaidPaise,
      linkedPropertyId:
        'linkedPropertyId' in patch ? patch.linkedPropertyId : existing.linkedPropertyId,
      linkedAccountId:
        'linkedAccountId' in patch ? patch.linkedAccountId : existing.linkedAccountId,
      status: patch.status !== undefined ? patch.status : existing.status,
      notes:
        patch.notes !== undefined ? (patch.notes ? patch.notes.trim() : undefined) : existing.notes,
      updatedAt: new Date().toISOString()
    };

    this.loans.set(id, updated);
    return { ...updated };
  }

  deleteLoan(id: string): boolean {
    const deleted = this.loans.delete(id);
    if (deleted) {
      this.deletePaymentsByLoanId(id);
    }
    return deleted;
  }

  createPayment(data: CreateLoanPaymentData): LoanPayment {
    if (!Number.isInteger(data.totalAmountPaise) || data.totalAmountPaise <= 0) {
      throw new ValidationError('Loan payment totalAmountPaise must be a positive integer in paise.');
    }
    if (!Number.isInteger(data.principalComponentPaise) || data.principalComponentPaise < 0) {
      throw new ValidationError(
        'Loan payment principalComponentPaise must be a non-negative integer in paise.'
      );
    }
    if (!Number.isInteger(data.interestComponentPaise) || data.interestComponentPaise < 0) {
      throw new ValidationError(
        'Loan payment interestComponentPaise must be a non-negative integer in paise.'
      );
    }
    if (data.principalComponentPaise + data.interestComponentPaise !== data.totalAmountPaise) {
      throw new ValidationError(
        'Loan payment principalComponentPaise + interestComponentPaise must equal totalAmountPaise.'
      );
    }
    if (!Number.isInteger(data.outstandingAfterPaise) || data.outstandingAfterPaise < 0) {
      throw new ValidationError(
        'Loan payment outstandingAfterPaise must be a non-negative integer in paise.'
      );
    }

    const id = `lpay_${this.paymentCounter++}`;
    const payment: LoanPayment = {
      id,
      loanId: data.loanId,
      paymentDate: data.paymentDate,
      kind: data.kind,
      totalAmountPaise: data.totalAmountPaise,
      principalComponentPaise: data.principalComponentPaise,
      interestComponentPaise: data.interestComponentPaise,
      outstandingAfterPaise: data.outstandingAfterPaise,
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: new Date().toISOString()
    };

    this.payments.set(id, payment);
    return { ...payment };
  }

  findPaymentById(id: string): LoanPayment | undefined {
    const p = this.payments.get(id);
    return p ? { ...p } : undefined;
  }

  findPaymentsByLoanId(loanId: string): LoanPayment[] {
    return Array.from(this.payments.values())
      .filter(p => p.loanId === loanId)
      .map(p => ({ ...p }));
  }

  deletePayment(id: string): boolean {
    return this.payments.delete(id);
  }

  deletePaymentsByLoanId(loanId: string): number {
    let count = 0;
    for (const [id, p] of this.payments.entries()) {
      if (p.loanId === loanId) {
        this.payments.delete(id);
        count++;
      }
    }
    return count;
  }
}
