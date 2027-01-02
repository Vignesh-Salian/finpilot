import {
  AccountType,
  LoanType,
  NetWorthBreakdownItem,
  NetWorthSnapshot,
  NetWorthTrajectoryMetrics,
  UnifiedNetWorthReport
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import { IAccountRepository } from '../repositories/account.repository';
import { INetWorthRepository } from '../repositories/net-worth.repository';
import { DepositService } from './deposit.service';
import { InvestmentService } from './investment.service';
import { PropertyService } from './property.service';
import { LoanService } from './loan.service';
import { diffDays, parseISODate } from './subscription-recurrence';

export interface CaptureSnapshotDTO {
  snapshotDate?: string;
  note?: string;
}

const LOAN_TYPE_LABELS: Record<LoanType, string> = {
  HOME_LOAN: 'Home Loans',
  PERSONAL_LOAN: 'Personal Loans',
  VEHICLE_LOAN: 'Vehicle Loans',
  EDUCATION_LOAN: 'Education Loans',
  GOLD_LOAN: 'Gold Loans',
  BUSINESS_LOAN: 'Business Loans',
  CREDIT_CARD: 'Credit Card Term Loans'
};

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Unified Net Worth Engine (Milestone 9 / Step 10 — vignesh/net-worth.md).
 *
 * Solvency Equation:
 *   Unified Net Worth = sum(Assets) - (sum(Liabilities) + Accrued Tax Provision)
 *
 * Architectural & Financial Invariants:
 * - Strictly integer paise for all monetary amounts and integer basis points for shares/ratios.
 * - Zero double-counting: negative CREDIT_CARD account balances appear ONLY in liabilities
 *   (never subtracted from liquidBalancePaise); PAID_OFF loans contribute 0; IPO blocked funds
 *   stay inside liquid cash until allotted.
 * - Zero Tax Code Invariant: never computes tax slabs, cess, or deductions — strictly accepts
 *   `accruedTaxProvisionPaise` as an external input from Nidhish's CA Tax Engine.
 * - Read-only balance sheet aggregation & snapshot capture NEVER mutate accounts, transactions,
 *   deposits, investments, properties, or loans.
 */
export class NetWorthService {
  constructor(
    private netWorthRepo: INetWorthRepository,
    private accountRepo: IAccountRepository,
    private depositService: DepositService,
    private investmentService: InvestmentService,
    private propertyService: PropertyService,
    private loanService: LoanService
  ) {}

  getUnifiedNetWorth(asOfDate?: string): UnifiedNetWorthReport {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    // 1. Liquid Cash & Bank Accounts vs. Credit Card Account Dues
    const accounts = this.accountRepo.findAll();
    let liquidBalancePaise = 0;
    let liquidAccountCount = 0;
    let creditCardLiabilitiesPaise = 0;
    let creditCardDebtCount = 0;

    for (const acc of accounts) {
      if (acc.type === AccountType.CREDIT_CARD) {
        if (acc.balancePaise < 0) {
          creditCardLiabilitiesPaise += Math.abs(acc.balancePaise);
          creditCardDebtCount++;
        } else if (acc.balancePaise > 0) {
          liquidBalancePaise += acc.balancePaise;
          liquidAccountCount++;
        }
      } else {
        liquidBalancePaise += acc.balancePaise;
        liquidAccountCount++;
      }
    }

    // 2. Bank Deposits (FD & RD — active only; payout FDs are principal-only)
    const depOverview = this.depositService.getDepositsOverview({ asOfDate: refDate });
    const activeDeposits = depOverview.deposits.filter(d => d.status === 'ACTIVE');
    let fdValuePaise = 0;
    let fdCount = 0;
    let rdValuePaise = 0;
    let rdCount = 0;
    for (const d of activeDeposits) {
      if (d.type === 'FD') {
        fdValuePaise += d.currentValuePaise;
        fdCount++;
      } else if (d.type === 'RD') {
        rdValuePaise += d.currentValuePaise;
        rdCount++;
      }
    }

    // 3. Investments (Stocks, MFs/ETFs, Bonds/G-Secs/SGB, Gold — exact non-overlapping buckets)
    const invOverview = this.investmentService.getPortfolioOverview({ asOfDate: refDate });
    let equityPaise = 0;
    let equityCount = 0;
    let mfEtfPaise = 0;
    let mfEtfCount = 0;
    let bondPaise = 0;
    let bondCount = 0;
    let goldPaise = 0;
    let goldCount = 0;

    for (const h of invOverview.holdings) {
      const cls = h.instrument.assetClass;
      if (cls === 'EQUITY_STOCK') {
        equityPaise += h.currentValuePaise;
        equityCount++;
      } else if (cls === 'MUTUAL_FUND' || cls === 'ETF') {
        mfEtfPaise += h.currentValuePaise;
        mfEtfCount++;
      } else if (cls === 'GOV_BOND' || cls === 'CORP_BOND' || cls === 'SGB') {
        bondPaise += h.currentValuePaise;
        bondCount++;
      } else if (cls === 'GOLD_DIGITAL' || cls === 'GOLD_PHYSICAL') {
        goldPaise += h.currentValuePaise;
        goldCount++;
      }
    }

    // 4. Real Estate & Plots (owned only — effectiveCurrentValuePaise falls back to Book Value if unappraised)
    const propOverview = this.propertyService.getPropertiesOverview({ asOfDate: refDate });
    const propertyCostBasisPaise = propOverview.summary.totalCostBasisPaise;
    const propertyCurrentValuePaise = propOverview.summary.totalCurrentValuePaise;
    const propertyUnrealizedGainPaise = propOverview.summary.totalUnrealizedGainPaise;
    const ownedPropertyCount = propOverview.summary.ownedCount;

    // 5. Loans (active only — PAID_OFF and REFINANCED contribute 0)
    const loanOverview = this.loanService.getLoansOverview({ asOfDate: refDate });
    const activeLoans = loanOverview.loans.filter(
      l => l.status === 'ACTIVE' && l.currentOutstandingPrincipalPaise > 0
    );
    const loanBuckets = new Map<LoanType, { amountPaise: number; count: number }>();
    let loanLiabilitiesPaise = 0;
    for (const loan of activeLoans) {
      loanLiabilitiesPaise += loan.currentOutstandingPrincipalPaise;
      const cur = loanBuckets.get(loan.loanType) || { amountPaise: 0, count: 0 };
      cur.amountPaise += loan.currentOutstandingPrincipalPaise;
      cur.count += 1;
      loanBuckets.set(loan.loanType, cur);
    }

    // 6. Totals & Solvency Equation
    const depositsCurrentValuePaise = depOverview.summary.totalCurrentValuePaise;
    const investmentsCurrentValuePaise = invOverview.summary.totalCurrentValuePaise;
    const totalAssetsPaise =
      liquidBalancePaise +
      depositsCurrentValuePaise +
      investmentsCurrentValuePaise +
      propertyCurrentValuePaise;

    const liabilitiesPaise = creditCardLiabilitiesPaise + loanLiabilitiesPaise;
    const accruedTaxProvisionPaise = this.netWorthRepo.getAccruedTaxProvisionPaise();
    const totalObligationsPaise = liabilitiesPaise + accruedTaxProvisionPaise;
    const netWorthPaise = totalAssetsPaise - totalObligationsPaise;

    const shareOf = (part: number, whole: number): number =>
      whole > 0 ? Math.round((part * 10000) / whole) : 0;

    // Asset Breakdown (strictly summing to totalAssetsPaise)
    const rawAssets: Array<{ key: string; label: string; amountPaise: number; count: number }> = [
      { key: 'LIQUID_CASH', label: 'Bank & Cash', amountPaise: liquidBalancePaise, count: liquidAccountCount },
      { key: 'FIXED_DEPOSITS', label: 'Fixed Deposits (FD)', amountPaise: fdValuePaise, count: fdCount },
      { key: 'RECURRING_DEPOSITS', label: 'Recurring Deposits (RD)', amountPaise: rdValuePaise, count: rdCount },
      { key: 'EQUITY_STOCKS', label: 'Stocks & Equities', amountPaise: equityPaise, count: equityCount },
      { key: 'MUTUAL_FUNDS_ETFS', label: 'Mutual Funds & ETFs', amountPaise: mfEtfPaise, count: mfEtfCount },
      { key: 'BONDS_GSECS', label: 'Bonds & SGBs', amountPaise: bondPaise, count: bondCount },
      { key: 'GOLD_METALS', label: 'Gold & Metals', amountPaise: goldPaise, count: goldCount },
      { key: 'REAL_ESTATE', label: 'Real Estate & Plots', amountPaise: propertyCurrentValuePaise, count: ownedPropertyCount }
    ];

    const assetBreakdown: NetWorthBreakdownItem[] = rawAssets
      .filter(a => a.amountPaise !== 0 || a.count > 0)
      .map(a => ({
        ...a,
        shareBps: shareOf(a.amountPaise, totalAssetsPaise)
      }))
      .sort((a, b) => b.amountPaise - a.amountPaise || a.key.localeCompare(b.key));

    // Liability Breakdown (strictly summing to liabilitiesPaise)
    const rawLiabilities: Array<{ key: string; label: string; amountPaise: number; count: number }> = [];
    if (creditCardLiabilitiesPaise > 0) {
      rawLiabilities.push({
        key: 'CREDIT_CARDS',
        label: 'Credit Card Dues',
        amountPaise: creditCardLiabilitiesPaise,
        count: creditCardDebtCount
      });
    }
    for (const [loanType, bucket] of loanBuckets.entries()) {
      rawLiabilities.push({
        key: loanType === 'CREDIT_CARD' ? 'CREDIT_CARD_LOAN' : loanType,
        label: LOAN_TYPE_LABELS[loanType] || loanType,
        amountPaise: bucket.amountPaise,
        count: bucket.count
      });
    }

    const liabilityBreakdown: NetWorthBreakdownItem[] = rawLiabilities
      .map(l => ({
        ...l,
        shareBps: shareOf(l.amountPaise, liabilitiesPaise)
      }))
      .sort((a, b) => b.amountPaise - a.amountPaise || a.key.localeCompare(b.key));

    // 7. Historical Snapshots & Wealth Trajectory
    const snapshots = this.netWorthRepo.findAllSnapshots();
    const trajectory = this.computeTrajectoryMetrics(snapshots, netWorthPaise, refDate);

    const liquidRatioBps = totalAssetsPaise > 0
      ? Math.max(0, Math.round((liquidBalancePaise * 10000) / totalAssetsPaise))
      : 0;
    const debtToAssetRatioBps = totalAssetsPaise > 0
      ? Math.round((liabilitiesPaise * 10000) / totalAssetsPaise)
      : 0;

    return {
      asOfDate: refDate,
      liquidBalancePaise,
      depositsInvestedPaise: depOverview.summary.totalInvestedPaise,
      depositsAccruedInterestPaise: depOverview.summary.totalAccruedInterestPaise,
      depositsCurrentValuePaise,
      investmentsInvestedPaise: invOverview.summary.totalInvestedCostPaise,
      investmentsCurrentValuePaise,
      investmentsUnrealizedPnlPaise: invOverview.summary.totalUnrealizedPnlPaise,
      propertyCostBasisPaise,
      propertyCurrentValuePaise,
      propertyUnrealizedGainPaise,
      totalAssetsPaise,
      creditCardLiabilitiesPaise,
      loanLiabilitiesPaise,
      liabilitiesPaise,
      accruedTaxProvisionPaise,
      totalObligationsPaise,
      netWorthPaise,
      liquidRatioBps,
      debtToAssetRatioBps,
      assetBreakdown,
      liabilityBreakdown,
      trajectory,
      snapshots
    };
  }

  captureSnapshot(dto?: CaptureSnapshotDTO): NetWorthSnapshot {
    const snapDate = dto?.snapshotDate ? dto.snapshotDate.trim() : getTodayISODate();
    parseISODate(snapDate, 'snapshotDate');

    const report = this.getUnifiedNetWorth(snapDate);
    return this.netWorthRepo.upsertSnapshot({
      snapshotDate: snapDate,
      totalAssetsPaise: report.totalAssetsPaise,
      totalLiabilitiesPaise: report.liabilitiesPaise,
      accruedTaxProvisionPaise: report.accruedTaxProvisionPaise,
      netWorthPaise: report.netWorthPaise,
      liquidAssetsPaise: report.liquidBalancePaise,
      depositsCurrentValuePaise: report.depositsCurrentValuePaise,
      investmentsCurrentValuePaise: report.investmentsCurrentValuePaise,
      propertyCurrentValuePaise: report.propertyCurrentValuePaise,
      creditCardLiabilitiesPaise: report.creditCardLiabilitiesPaise,
      loanLiabilitiesPaise: report.loanLiabilitiesPaise,
      note: dto?.note
    });
  }

  getSnapshots(asOfDate?: string): {
    snapshots: NetWorthSnapshot[];
    trajectory: NetWorthTrajectoryMetrics;
  } {
    const report = this.getUnifiedNetWorth(asOfDate);
    return {
      snapshots: report.snapshots,
      trajectory: report.trajectory
    };
  }

  deleteSnapshot(id: string): boolean {
    const existing = this.netWorthRepo.findSnapshotById(id);
    if (!existing) {
      throw new NotFoundError(`Net worth snapshot not found: ${id}`);
    }
    return this.netWorthRepo.deleteSnapshot(id);
  }

  setAccruedTaxProvision(amountPaise: number, asOfDate?: string): UnifiedNetWorthReport {
    if (!Number.isInteger(amountPaise) || amountPaise < 0) {
      throw new ValidationError(
        'accruedTaxProvisionPaise must be a non-negative integer in paise.'
      );
    }
    this.netWorthRepo.setAccruedTaxProvisionPaise(amountPaise);
    return this.getUnifiedNetWorth(asOfDate);
  }

  private computeTrajectoryMetrics(
    snapshots: NetWorthSnapshot[],
    liveNetWorthPaise: number,
    refDate: string
  ): NetWorthTrajectoryMetrics {
    if (snapshots.length === 0) {
      return {
        snapshotCount: 0,
        latestSnapshotDate: null,
        previousSnapshotDate: null,
        growthSinceLastSnapshotPaise: null,
        growthSinceLastSnapshotBps: null,
        growthSinceLastMonthPaise: null,
        wealthVelocityPaisePerMonth: null,
        velocityWindowSpanDays: null,
        velocityWindowDeltaPaise: null
      };
    }

    const latest = snapshots[snapshots.length - 1];
    const previous = snapshots.length >= 2 ? snapshots[snapshots.length - 2] : null;

    let growthSinceLastSnapshotPaise: number | null = null;
    let growthSinceLastSnapshotBps: number | null = null;

    if (previous) {
      growthSinceLastSnapshotPaise = latest.netWorthPaise - previous.netWorthPaise;
      if (Math.abs(previous.netWorthPaise) > 0) {
        growthSinceLastSnapshotBps = Math.round(
          (growthSinceLastSnapshotPaise * 10000) / Math.abs(previous.netWorthPaise)
        );
      }
    } else if (latest.snapshotDate < refDate) {
      growthSinceLastSnapshotPaise = liveNetWorthPaise - latest.netWorthPaise;
      if (Math.abs(latest.netWorthPaise) > 0) {
        growthSinceLastSnapshotBps = Math.round(
          (growthSinceLastSnapshotPaise * 10000) / Math.abs(latest.netWorthPaise)
        );
      }
    }

    // Month-over-month growth: compare current point against latest snapshot from an earlier month
    const refMonth = refDate.slice(0, 7);
    const priorMonthSnapshots = snapshots.filter(s => s.snapshotDate.slice(0, 7) < refMonth);
    const priorMonthAnchor =
      priorMonthSnapshots.length > 0
        ? priorMonthSnapshots[priorMonthSnapshots.length - 1]
        : null;
    const growthSinceLastMonthPaise = priorMonthAnchor
      ? liveNetWorthPaise - priorMonthAnchor.netWorthPaise
      : null;

    // Rolling 3-month (up to 4 latest snapshots) annualized-per-month wealth velocity.
    // Guard: never extrapolate a monthly velocity when snapshot span is < 30 days.
    let wealthVelocityPaisePerMonth: number | null = null;
    let velocityWindowSpanDays: number | null = snapshots.length === 1 ? 0 : null;
    let velocityWindowDeltaPaise: number | null = null;
    if (snapshots.length >= 2) {
      const windowSnaps = snapshots.slice(-4);
      const first = windowSnaps[0];
      const last = windowSnaps[windowSnaps.length - 1];
      const spanDays = diffDays(first.snapshotDate, last.snapshotDate);
      velocityWindowSpanDays = spanDays;
      if (spanDays >= 1) {
        velocityWindowDeltaPaise = last.netWorthPaise - first.netWorthPaise;
      }
      if (spanDays >= 30) {
        wealthVelocityPaisePerMonth = Math.round(
          ((last.netWorthPaise - first.netWorthPaise) * 30.4375) / spanDays
        );
      }
    }

    return {
      snapshotCount: snapshots.length,
      latestSnapshotDate: latest.snapshotDate,
      previousSnapshotDate: previous ? previous.snapshotDate : null,
      growthSinceLastSnapshotPaise,
      growthSinceLastSnapshotBps,
      growthSinceLastMonthPaise,
      wealthVelocityPaisePerMonth,
      velocityWindowSpanDays,
      velocityWindowDeltaPaise
    };
  }
}
