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
