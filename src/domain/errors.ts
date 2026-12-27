export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class InsufficientFundsError extends Error {
  public readonly availableBalancePaise: number;
  public readonly attemptedAmountPaise: number;
  public readonly shortfallPaise: number;

  constructor(availableBalancePaise: number, attemptedAmountPaise: number) {
    const shortfall = attemptedAmountPaise - availableBalancePaise;
    const format = (p: number) => `₹${(p / 100).toFixed(2)}`;
    super(
      `INSUFFICIENT_FUNDS: Available balance ${format(availableBalancePaise)} is less than attempted amount ${format(attemptedAmountPaise)} (Shortfall: ${format(shortfall)}).`
    );
    this.name = 'InsufficientFundsError';
    this.availableBalancePaise = availableBalancePaise;
    this.attemptedAmountPaise = attemptedAmountPaise;
    this.shortfallPaise = shortfall;
  }
}

export interface BudgetCapacityDetails {
  reasons: ('MONTHLY_INCOME' | 'AVAILABLE_CASH')[];
  monthlyIncomePaise: number;
  availableCashPaise: number;
  existingBudgetedPaise: number;
  proposedBudgetPaise: number;
  totalPlannedBudgetPaise: number;
  maximumAllowedPaise: number;
  shortfallPaise: number;
}

export class BudgetCapacityExceededError extends ValidationError {
  public readonly code = 'BUDGET_CAPACITY_EXCEEDED';
  public readonly details: BudgetCapacityDetails;
  public readonly reasons: ('MONTHLY_INCOME' | 'AVAILABLE_CASH')[];
  public readonly reason: 'MONTHLY_INCOME' | 'AVAILABLE_CASH' | 'INCOME_AND_CASH';
  public readonly monthlyIncomePaise: number;
  public readonly availableCashPaise: number;
  public readonly existingBudgetedPaise: number;
  public readonly proposedBudgetPaise: number;
  public readonly totalPlannedBudgetPaise: number;
  public readonly maximumAllowedPaise: number;
  public readonly shortfallPaise: number;

  constructor(details: BudgetCapacityDetails) {
    const reasonText = details.reasons.length === 2
      ? 'both monthly income and available bank/cash'
      : details.reasons[0] === 'MONTHLY_INCOME'
      ? 'monthly operating income'
      : 'available bank/cash';

    const format = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
    super(
      `BUDGET_CAPACITY_EXCEEDED: Total planned budget (${format(details.totalPlannedBudgetPaise)}) exceeds ${reasonText} limit (${format(details.maximumAllowedPaise)}) by ${format(details.shortfallPaise)}.`
    );
    this.name = 'BudgetCapacityExceededError';
    this.details = details;
    this.reasons = details.reasons;
    this.reason = details.reasons.length === 2 ? 'INCOME_AND_CASH' : details.reasons[0];
    this.monthlyIncomePaise = details.monthlyIncomePaise;
    this.availableCashPaise = details.availableCashPaise;
    this.existingBudgetedPaise = details.existingBudgetedPaise;
    this.proposedBudgetPaise = details.proposedBudgetPaise;
    this.totalPlannedBudgetPaise = details.totalPlannedBudgetPaise;
    this.maximumAllowedPaise = details.maximumAllowedPaise;
    this.shortfallPaise = details.shortfallPaise;
  }
}
