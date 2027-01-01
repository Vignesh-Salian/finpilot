import {
  CashFlowStatementCategoryRow,
  CashFlowStatementReport,
  CfoCanonicalGoalItem,
  CfoHighestInterestLoan,
  CfoIntelligencePayload,
  CfoUpcomingObligationItem,
  FinancialReportsOverview,
  NetWorthStatementReport,
  ProfitAndLossReport,
  ReportStatementKind,
  Subscription,
  TransactionType
} from '../domain/types';
import { ValidationError } from '../domain/errors';
import { LedgerService } from './ledger.service';
import { SubscriptionService } from './subscription.service';
import { DepositService } from './deposit.service';
import { InvestmentService } from './investment.service';
import { PropertyService } from './property.service';
import { LoanService } from './loan.service';
import { NetWorthService } from './net-worth.service';
import {
  GoalHealthService,
  isEssentialExpenseCategory,
  isLedgerEmiExpense
} from './goal-health.service';
import { getIndianFinancialYearBounds } from './deposit-calculator';
import {
  addMonthsClamped,
  daysInMonth,
  diffDays,
  parseISODate
} from './subscription-recurrence';

export const VALID_REPORT_STATEMENTS: readonly ReportStatementKind[] = [
  'overview',
  'cash-flow',
  'pnl',
  'net-worth'
] as const;

const MONTH_REGEX = /^(\d{4})-(\d{2})$/;
const LEADING_INVISIBLE_CHARS_REGEX = /^[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]+/;
const FORMULA_PREFIX_REGEX = /^[\t\r=+\-@]/;
const LEADING_SPACE_FORMULA_REGEX = /^[\s\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+[=+\-@\t\r]/;

export interface CashFlowReportQuery {
  month?: string;
  startDate?: string;
  endDate?: string;
  asOfDate?: string;
}

export interface ProfitAndLossQuery {
  asOfDate?: string;
  scope?: 'fy' | 'all';
}

export interface NetWorthStatementQuery {
  asOfDate?: string;
  month?: string;
}

export interface ReportsOverviewQuery {
  asOfDate?: string;
  month?: string;
  scope?: 'fy' | 'all';
}

export interface CfoIntelligenceQuery {
  asOfDate?: string;
  month?: string;
  /** Verified server-side identity from authenticated context (never populated from query params). */
  verifiedUserId?: string;
}

export interface CsvExportResult {
  filename: string;
  contentType: string;
  csv: string;
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

function bpsToPct2(bps: number | null): number | null {
  if (bps === null) return null;
  return Number((bps / 100).toFixed(2));
}

function formatPaiseDecimal(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}${rupees}.${rem}`;
}

function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Neutralizes spreadsheet formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR — including
 * after leading ASCII/Unicode whitespace or zero-width characters, and flattens embedded CR/LF)
 * and applies RFC-4180 CSV quoting.
 *
 * Pass `isNumeric = true` ONLY for server-generated finite numbers / integer-paise decimals.
 * All user-controlled strings default to `isNumeric = false` and are unconditionally neutralized.
 */
export function sanitizeCsvCell(
  value: string | number | null | undefined,
  isNumeric = false
): string {
  if (value === null || value === undefined) return '';

  if (isNumeric && typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  let str = String(value);
  if (isNumeric && /^-?\d+(\.\d+)?$/.test(str)) {
    return str;
  }

  // Strip leading zero-width/BOM characters and flatten embedded CR/LF (and leading LF) so
  // spreadsheet importers cannot hide or split formulas onto a new line (e.g. `\u200B=SUM(1)` or `note\n=SUM(1)`),
  // while still neutralizing and RFC-4180-quoting a leading `\r` prefix cleanly.
  str = str
    .replace(LEADING_INVISIBLE_CHARS_REGEX, '')
    .replace(/(?<=.)[\r\n]+/g, ' ')
    .replace(/^\n+/g, ' ');

  const trimmedForFormulaCheck = str.replace(LEADING_INVISIBLE_CHARS_REGEX, '');
  if (
    FORMULA_PREFIX_REGEX.test(trimmedForFormulaCheck) ||
    LEADING_SPACE_FORMULA_REGEX.test(trimmedForFormulaCheck)
  ) {
    str = `'${str}`;
  }

  if (/[",\n\r\t]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvDocument(rows: Array<Array<{ v: string | number | null | undefined; num?: boolean }>>): string {
  // Prepend a single UTF-8 BOM (\uFEFF) at byte 0 so Microsoft Excel decodes UTF-8 characters
  // (e.g., middle dot `·`, currency symbols, Unicode labels) cleanly without mojibake.
  return (
    '\uFEFF' +
    rows
      .map(row => row.map(cell => sanitizeCsvCell(cell.v, Boolean(cell.num))).join(','))
      .join('\r\n') +
    '\r\n'
  );
}

/**
 * Deterministic monthly-equivalent recurring commitment across ACTIVE subscriptions (integer paise).
 */
export function computeMonthlySubscriptionCommitmentPaise(subscriptions: Subscription[]): number {
  let total = 0;
  for (const sub of subscriptions) {
    if (sub.status !== 'ACTIVE') continue;
    switch (sub.frequency) {
      case 'MONTHLY':
        total += sub.amountPaise;
        break;
      case 'QUARTERLY':
        total += Math.round(sub.amountPaise / 3);
        break;
      case 'YEARLY':
        total += Math.round(sub.amountPaise / 12);
        break;
      case 'WEEKLY':
        total += Math.round((sub.amountPaise * 52) / 12);
        break;
      default:
        total += sub.amountPaise;
    }
  }
  return total;
}

/**
 * Derives the next monthly EMI due date on or after `asOfDate`, anchored on the loan's
 * `startDate` day-of-month with safe month-end clamping.
 */
export function computeNextLoanEmiDueDate(startDate: string, asOfDate: string): string {
  const start = parseISODate(startDate, 'startDate');
  const ref = parseISODate(asOfDate, 'asOfDate');

  if (startDate >= asOfDate) {
    return startDate;
  }

  const clampedDayThisMonth = Math.min(start.day, daysInMonth(ref.year, ref.month));
  const candidateThisMonth = formatIsoDate(ref.year, ref.month, clampedDayThisMonth);
  if (candidateThisMonth >= asOfDate) {
    return candidateThisMonth;
  }

  return addMonthsClamped(ref.year, ref.month, start.day, 1);
}

/**
 * Read-Only Reporting Synthesis Engine & Personal CFO Intelligence Service (Steps 13–14).
 *
 * Architectural & Financial Invariants:
 * - Strictly read-only consumer of existing domain services — zero mutations to accounts,
 *   transactions, subscriptions, deposits, investments, properties, loans, net worth, or goals.
 * - Strictly integer paise for monetary totals and integer basis points for ratios/shares.
 * - Zero Tax Code Invariant: reports raw pre-tax financial facts only; statutory tax slabs,
 *   exemptions, rebates, and regime calculations belong strictly to Nidhish's CA engine.
 * - Canonical Goal Fields: reads `lifecycleState`, `displayStatus`, `requiredMonthlySipPaise`,
 *   `summary.activeRequiredMonthlySipPaise`, `summary.activeRemainingGapPaise`, `feasibility`,
 *   and `surplus` so WISHLIST, PAUSED, and OVERDUE goals never distort active SIP commitments.
 */
export class ReportingService {
  constructor(
    private ledgerService: LedgerService,
    private subscriptionService: SubscriptionService,
    private depositService: DepositService,
    private investmentService: InvestmentService,
    private propertyService: PropertyService,
    private loanService: LoanService,
    private netWorthService: NetWorthService,
    private goalHealthService: GoalHealthService
  ) {}

  getCashFlowStatement(query?: CashFlowReportQuery): CashFlowStatementReport {
    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    let periodType: 'MONTH' | 'CUSTOM' = 'MONTH';
    let month: string | null = null;
    let startDate: string;
    let endDate: string;

    if (query?.startDate || query?.endDate) {
      if (!query.startDate || !query.endDate) {
        throw new ValidationError('Both startDate and endDate are required when specifying a custom date range.');
      }
      startDate = query.startDate.trim();
      endDate = query.endDate.trim();
      parseISODate(startDate, 'startDate');
      parseISODate(endDate, 'endDate');
      if (endDate < startDate) {
        throw new ValidationError(`endDate (${endDate}) cannot be earlier than startDate (${startDate}).`);
      }
      periodType = 'CUSTOM';
    } else {
      month = this.resolveValidMonth(query?.month, refDate);
      const yearNum = Number(month.slice(0, 4));
      const monthNum = Number(month.slice(5, 7));
      startDate = `${month}-01`;
      endDate = `${month}-${String(daysInMonth(yearNum, monthNum)).padStart(2, '0')}`;
    }

    const cashFlow = this.ledgerService.getCashFlowSummary(startDate, endDate);
    const catSummary = this.ledgerService.getCategorySummary(startDate, endDate);
    const loanOverview = this.loanService.getLoansOverview({ asOfDate: refDate });
    const activeSubs = this.subscriptionService.getSubscriptions({ status: 'ACTIVE' });

    // Split operating expenses into essential vs. discretionary using existing category classifier
    let essentialOutflowsPaise = 0;
    for (const cat of catSummary.expenseCategories) {
      if (
        isEssentialExpenseCategory(cat.categoryName) ||
        isEssentialExpenseCategory(cat.parentName || '')
      ) {
        essentialOutflowsPaise += cat.totalAmountPaise;
      }
    }
    const discretionaryOutflowsPaise = Math.max(0, cashFlow.totalExpensesPaise - essentialOutflowsPaise);

    // Detect EMI payments already recorded as EXPENSE transactions in this window (zero double-count)
    const activeLoanEmisPaise = loanOverview.summary.totalMonthlyEmiPaise;
    let ledgerRecordedEmiOutflowsPaise = 0;
    if (cashFlow.totalExpensesPaise > 0) {
      const categories = this.ledgerService.getCategories();
      const catById = new Map(categories.map(c => [c.id, c]));
      const periodExpenses = this.ledgerService
        .getTransactions()
        .filter(
          t =>
            t.type === TransactionType.EXPENSE &&
            t.date >= startDate &&
            t.date <= endDate
        );
      for (const tx of periodExpenses) {
        const cat = tx.categoryId ? catById.get(tx.categoryId) : undefined;
        const parentCat = cat?.parentId ? catById.get(cat.parentId) : undefined;
        if (isLedgerEmiExpense(cat?.name || '', parentCat?.name || '', tx.description || '')) {
          ledgerRecordedEmiOutflowsPaise += tx.amountPaise;
        }
      }
    }

    // For month-based statements, deduct only incremental active EMIs not already in ledger expenses.
    // For arbitrary multi-month custom ranges, keep incremental EMI bounded to 1x monthly when single month,
    // or pro-rated month count cleanly.
    const monthSpan =
      periodType === 'MONTH'
        ? 1
        : Math.max(1, Math.round((diffDays(startDate, endDate) + 1) / 30.4375));
    const periodExpectedEmiPaise = activeLoanEmisPaise * monthSpan;
    const deductedIncrementalEmiPaise = Math.max(
      0,
      periodExpectedEmiPaise - ledgerRecordedEmiOutflowsPaise
    );

    const monthlySubscriptionsCommitmentPaise = computeMonthlySubscriptionCommitmentPaise(activeSubs);
    const netOperatingCashFlowPaise = cashFlow.netCashFlowPaise;
    const freeCashFlowPaise =
      cashFlow.grossIncomePaise - cashFlow.totalExpensesPaise - deductedIncrementalEmiPaise;
    const savingsRateBps =
      cashFlow.grossIncomePaise > 0
        ? Math.round((netOperatingCashFlowPaise * 10000) / cashFlow.grossIncomePaise)
        : null;

    const incomeCategories: CashFlowStatementCategoryRow[] = catSummary.incomeCategories.map(c => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      parentName: c.parentName || null,
      amountPaise: c.totalAmountPaise,
      shareBps:
        catSummary.totalIncomePaise > 0
          ? Math.round((c.totalAmountPaise * 10000) / catSummary.totalIncomePaise)
          : 0,
      transactionCount: c.transactionCount
    }));

    const expenseCategories: CashFlowStatementCategoryRow[] = catSummary.expenseCategories.map(c => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      parentName: c.parentName || null,
      amountPaise: c.totalAmountPaise,
      shareBps:
        catSummary.totalExpensePaise > 0
          ? Math.round((c.totalAmountPaise * 10000) / catSummary.totalExpensePaise)
          : 0,
      transactionCount: c.transactionCount,
      isEssential:
        isEssentialExpenseCategory(c.categoryName) ||
        isEssentialExpenseCategory(c.parentName || '')
    }));

    return {
      periodType,
      month,
      startDate,
      endDate,
      asOfDate: refDate,
      operatingInflowsPaise: cashFlow.grossIncomePaise,
      operatingOutflowsPaise: cashFlow.totalExpensesPaise,
      essentialOutflowsPaise,
      discretionaryOutflowsPaise,
      ledgerRecordedEmiOutflowsPaise,
      activeLoanEmisPaise: periodExpectedEmiPaise,
      deductedIncrementalEmiPaise,
      monthlySubscriptionsCommitmentPaise,
      activeSubscriptionsCount: activeSubs.length,
      netOperatingCashFlowPaise,
      freeCashFlowPaise,
      transfersExcludedPaise: cashFlow.totalTransfersPaise,
      savingsRateBps,
      transactionCount: cashFlow.transactionCount,
      incomeCategories,
      expenseCategories
    };
  }

  getProfitAndLossReport(query?: ProfitAndLossQuery): ProfitAndLossReport {
    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const scope: 'fy' | 'all' = query?.scope === 'all' ? 'all' : 'fy';
    const fy = getIndianFinancialYearBounds(refDate);

    // Read-only aggregation strictly from existing domain services
    const operatingCf =
      scope === 'all'
        ? this.ledgerService.getCashFlowSummary()
        : this.ledgerService.getCashFlowSummary(fy.fyStartDate, fy.fyEndDate);
    const invTelemetry = this.investmentService.getInvestmentTradesTelemetry(refDate, scope);
    const propTelemetry = this.propertyService.getRealEstateTradesTelemetry(refDate, scope);
    const depTelemetry = this.depositService.getDepositsInterestTelemetry(refDate);
    const loanTelemetry = this.loanService.getLoansTaxTelemetry(refDate, scope);
    const netWorth = this.netWorthService.getUnifiedNetWorth(refDate);

    const investmentRealizedPnlPaise = invTelemetry.totalRealizedPnlPaise;
    const propertyRealizedGainPaise = propTelemetry.totalRealizedGainPaise;
    const totalRealizedCapitalGainsPaise = investmentRealizedPnlPaise + propertyRealizedGainPaise;

    const depositAccruedInterestPaise =
      scope === 'all'
        ? depTelemetry.totalAccruedInterestPaise
        : depTelemetry.totalFyAccruedInterestPaise;
    const grossRentalIncomePaise = propTelemetry.totalAnnualGrossRentalPaise;
    const municipalTaxPaise = propTelemetry.totalAnnualMunicipalTaxPaise;
    const netPreTaxRentalIncomePaise = grossRentalIncomePaise - municipalTaxPaise;
    const totalPassiveYieldIncomePaise = depositAccruedInterestPaise + netPreTaxRentalIncomePaise;

    const loanInterestPaidPaise = loanTelemetry.totalInterestPaidFyPaise;
    const loansPaymentsCount = loanTelemetry.loans.reduce(
      (sum, l) => sum + l.totalPaymentsInScopeCount,
      0
    );

    const netRealizedWealthPnlPaise =
      totalRealizedCapitalGainsPaise + totalPassiveYieldIncomePaise - loanInterestPaidPaise;

    const totalUnrealizedPnlPaise =
      netWorth.investmentsUnrealizedPnlPaise + netWorth.propertyUnrealizedGainPaise;

    return {
      financialYear: fy.financialYear,
      scope,
      fyStartDate: fy.fyStartDate,
      fyEndDate: fy.fyEndDate,
      asOfDate: refDate,
      operatingSummary: {
        grossIncomePaise: operatingCf.grossIncomePaise,
        totalExpensesPaise: operatingCf.totalExpensesPaise,
        netOperatingSurplusPaise: operatingCf.netCashFlowPaise,
        transfersExcludedPaise: operatingCf.totalTransfersPaise,
        transactionCount: operatingCf.transactionCount
      },
      realizedCapitalGains: {
        investmentRealizedPnlPaise,
        realizedTradesCount: invTelemetry.realizedTrades.length,
        propertyRealizedGainPaise,
        soldPropertiesCount: propTelemetry.realizedSales.length,
        totalRealizedCapitalGainsPaise
      },
      passiveAndYieldIncome: {
        depositAccruedInterestPaise,
        depositTdsDeductedMemoPaise: depTelemetry.totalTdsDeductedPaise,
        depositsCount: depTelemetry.deposits.length,
        grossRentalIncomePaise,
        municipalTaxPaise,
        netPreTaxRentalIncomePaise,
        rentedPropertiesCount: propTelemetry.rentalProperties.length,
        totalPassiveYieldIncomePaise
      },
      financingCosts: {
        loanInterestPaidPaise,
        homeLoanInterestPaidPaise: loanTelemetry.homeLoanInterestPaidFyPaise,
        educationLoanInterestPaidPaise: loanTelemetry.educationLoanInterestPaidFyPaise,
        loanPrincipalRepaidMemoPaise: loanTelemetry.totalPrincipalRepaidFyPaise,
        loansPaymentsCount
      },
      netRealizedWealthPnlPaise,
      unrealizedMemo: {
        investmentsUnrealizedPnlPaise: netWorth.investmentsUnrealizedPnlPaise,
        propertyUnrealizedGainPaise: netWorth.propertyUnrealizedGainPaise,
        totalUnrealizedPnlPaise,
        note: 'Paper gains/losses are memo-only and strictly excluded from realized P&L.'
      },
      taxBoundaryNote:
        'Pre-tax factual summary only. Statutory capital gains slabs, exemptions (Sec 54/54EC/112A), and deductions (Sec 24b/80C/80TTA) are evaluated exclusively by the Personal CA Tax Engine.'
    };
  }

  getNetWorthStatement(query?: NetWorthStatementQuery): NetWorthStatementReport {
    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const month = this.resolveValidMonth(query?.month, refDate);

    const nw = this.netWorthService.getUnifiedNetWorth(refDate);
    const goalsOverview = this.goalHealthService.getGoalsOverview({ asOfDate: refDate, month });
    const gs = goalsOverview.summary;

    return {
      asOfDate: refDate,
      month,
      solvency: {
        totalAssetsPaise: nw.totalAssetsPaise,
        creditCardLiabilitiesPaise: nw.creditCardLiabilitiesPaise,
        loanLiabilitiesPaise: nw.loanLiabilitiesPaise,
        totalLiabilitiesPaise: nw.liabilitiesPaise,
        accruedTaxProvisionPaise: nw.accruedTaxProvisionPaise,
        totalObligationsPaise: nw.totalObligationsPaise,
        netWorthPaise: nw.netWorthPaise,
        liquidRatioBps: nw.liquidRatioBps,
        debtToAssetRatioBps: nw.debtToAssetRatioBps
      },
      assetBreakdown: nw.assetBreakdown,
      liabilityBreakdown: nw.liabilityBreakdown,
      trajectory: nw.trajectory,
      goalsCommitment: {
        totalCount: gs.totalCount,
        activeCount: gs.activeCount,
        overdueCount: gs.overdueCount,
        achievedCount: gs.achievedCount,
        pausedCount: gs.pausedCount,
        wishlistCount: gs.wishlistCount,
        activeTargetPaise: gs.activeTargetPaise,
        activeAllocatedPaise: gs.activeAllocatedPaise,
        activeRemainingGapPaise: gs.activeRemainingGapPaise,
        activeRequiredMonthlySipPaise: gs.activeRequiredMonthlySipPaise,
        overallProgressBps: gs.overallProgressBps,
        wishlistTargetPaise: gs.wishlistTargetPaise,
        wishlistAllocatedPaise: gs.wishlistAllocatedPaise
      }
    };
  }

  getFinancialReportsOverview(query?: ReportsOverviewQuery): FinancialReportsOverview {
    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const month = this.resolveValidMonth(query?.month, refDate);
    const scope: 'fy' | 'all' = query?.scope === 'all' ? 'all' : 'fy';

    const cashFlowStatement = this.getCashFlowStatement({ month, asOfDate: refDate });
    const profitAndLoss = this.getProfitAndLossReport({ asOfDate: refDate, scope });
    const netWorthStatement = this.getNetWorthStatement({ asOfDate: refDate, month });
    const healthMetrics = this.goalHealthService.getFinancialHealthReport({ month, asOfDate: refDate });

    return {
      generatedAt: new Date().toISOString(),
      asOfDate: refDate,
      month,
      financialYear: profitAndLoss.financialYear,
      cashFlowStatement,
      profitAndLoss,
      netWorthStatement,
      healthMetrics
    };
  }

  exportStatementCsv(
    statement: ReportStatementKind,
    query?: CashFlowReportQuery & ProfitAndLossQuery
  ): CsvExportResult {
    if (!VALID_REPORT_STATEMENTS.includes(statement)) {
      throw new ValidationError(
        `Invalid report statement '${statement}'. Must be one of: ${VALID_REPORT_STATEMENTS.join(', ')}.`
      );
    }

    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');

    const rows: Array<Array<{ v: string | number | null | undefined; num?: boolean }>> = [
      [
        { v: 'Statement' },
        { v: 'Section' },
        { v: 'Line Item' },
        { v: 'Amount (INR)' },
        { v: 'Amount (Paise)' },
        { v: 'Notes' }
      ]
    ];

    const pushRow = (
      stmtLabel: string,
      section: string,
      item: string,
      amountPaise: number | null,
      notes = ''
    ) => {
      rows.push([
        { v: stmtLabel },
        { v: section },
        { v: item },
        { v: amountPaise !== null ? formatPaiseDecimal(amountPaise) : '', num: amountPaise !== null },
        { v: amountPaise !== null ? amountPaise : '', num: amountPaise !== null },
        { v: notes }
      ]);
    };

    if (statement === 'cash-flow' || statement === 'overview') {
      const cf = this.getCashFlowStatement(query);
      const periodNote = `${cf.startDate} to ${cf.endDate}`;
      pushRow('Cash Flow', 'Summary', 'Operating Inflows', cf.operatingInflowsPaise, periodNote);
      pushRow('Cash Flow', 'Summary', 'Operating Outflows', cf.operatingOutflowsPaise, periodNote);
      pushRow('Cash Flow', 'Summary', 'Essential Outflows', cf.essentialOutflowsPaise, periodNote);
      pushRow('Cash Flow', 'Summary', 'Discretionary Outflows', cf.discretionaryOutflowsPaise, periodNote);
      pushRow('Cash Flow', 'Summary', 'Active Loan EMIs', cf.activeLoanEmisPaise, `Incremental deducted: ${formatPaiseDecimal(cf.deductedIncrementalEmiPaise)} INR`);
      pushRow('Cash Flow', 'Summary', 'Active Subscriptions (Monthly Equivalent)', cf.monthlySubscriptionsCommitmentPaise, `${cf.activeSubscriptionsCount} active`);
      pushRow('Cash Flow', 'Summary', 'Net Operating Cash Flow', cf.netOperatingCashFlowPaise, cf.savingsRateBps !== null ? `Savings Rate ${(cf.savingsRateBps / 100).toFixed(1)}%` : 'No income');
      pushRow('Cash Flow', 'Summary', 'Free Cash Flow (After Incremental EMIs)', cf.freeCashFlowPaise, periodNote);
      pushRow('Cash Flow', 'Summary', 'Internal Transfers Excluded', cf.transfersExcludedPaise, 'Excluded from net cash flow');

      for (const inc of cf.incomeCategories) {
        pushRow('Cash Flow', 'Income Categories', inc.categoryName, inc.amountPaise, `${inc.transactionCount} txns · ${(inc.shareBps / 100).toFixed(1)}%`);
      }
      for (const exp of cf.expenseCategories) {
        pushRow('Cash Flow', 'Expense Categories', exp.categoryName, exp.amountPaise, `${exp.transactionCount} txns · ${(exp.shareBps / 100).toFixed(1)}%${exp.isEssential ? ' · Essential' : ''}`);
      }
    }

    if (statement === 'pnl' || statement === 'overview') {
      const pnl = this.getProfitAndLossReport({ asOfDate: refDate, scope: query?.scope });
      const fyNote = `${pnl.financialYear} (${pnl.fyStartDate} to ${pnl.fyEndDate})`;
      pushRow('Profit & Loss', 'Operating Ledger', 'Operating Gross Income', pnl.operatingSummary.grossIncomePaise, fyNote);
      pushRow('Profit & Loss', 'Operating Ledger', 'Operating Total Expenses', pnl.operatingSummary.totalExpensesPaise, fyNote);
      pushRow('Profit & Loss', 'Operating Ledger', 'Net Operating Surplus', pnl.operatingSummary.netOperatingSurplusPaise, fyNote);
      pushRow('Profit & Loss', 'Realized Capital Gains', 'Investments Realized P&L', pnl.realizedCapitalGains.investmentRealizedPnlPaise, `${pnl.realizedCapitalGains.realizedTradesCount} realized FIFO matches`);
      pushRow('Profit & Loss', 'Realized Capital Gains', 'Real Estate Realized Gain', pnl.realizedCapitalGains.propertyRealizedGainPaise, `${pnl.realizedCapitalGains.soldPropertiesCount} sold properties`);
      pushRow('Profit & Loss', 'Passive & Yield Income', 'Deposits Accrued Interest (FD/RD)', pnl.passiveAndYieldIncome.depositAccruedInterestPaise, `Bank TDS memo: ${formatPaiseDecimal(pnl.passiveAndYieldIncome.depositTdsDeductedMemoPaise)} INR`);
      pushRow('Profit & Loss', 'Passive & Yield Income', 'Gross Rental Income (Annualized)', pnl.passiveAndYieldIncome.grossRentalIncomePaise, `${pnl.passiveAndYieldIncome.rentedPropertiesCount} rented properties`);
      pushRow('Profit & Loss', 'Passive & Yield Income', 'Municipal Property Tax', pnl.passiveAndYieldIncome.municipalTaxPaise, 'Annualized');
      pushRow('Profit & Loss', 'Passive & Yield Income', 'Net Pre-Tax Rental Income', pnl.passiveAndYieldIncome.netPreTaxRentalIncomePaise, 'Pre-tax');
      pushRow('Profit & Loss', 'Financing Costs', 'Loan Interest Paid', pnl.financingCosts.loanInterestPaidPaise, `Principal repaid memo: ${formatPaiseDecimal(pnl.financingCosts.loanPrincipalRepaidMemoPaise)} INR`);
      pushRow('Profit & Loss', 'Summary', 'Net Realized Wealth P&L (Pre-Tax)', pnl.netRealizedWealthPnlPaise, 'Excludes unrealized paper gains');
      pushRow('Profit & Loss', 'Unrealized Memo', 'Unrealized Investments & Property Gains', pnl.unrealizedMemo.totalUnrealizedPnlPaise, pnl.unrealizedMemo.note);
    }

    if (statement === 'net-worth' || statement === 'overview') {
      const nws = this.getNetWorthStatement({ asOfDate: refDate, month: query?.month });
      for (const a of nws.assetBreakdown) {
        pushRow('Net Worth', 'Assets', a.label, a.amountPaise, `${a.count} item(s) · ${(a.shareBps / 100).toFixed(1)}% of assets`);
      }
      pushRow('Net Worth', 'Totals', 'Total Gross Assets', nws.solvency.totalAssetsPaise, `As of ${nws.asOfDate}`);
      for (const l of nws.liabilityBreakdown) {
        pushRow('Net Worth', 'Liabilities', l.label, l.amountPaise, `${l.count} item(s) · ${(l.shareBps / 100).toFixed(1)}% of liabilities`);
      }
      pushRow('Net Worth', 'Totals', 'Total Debt Liabilities', nws.solvency.totalLiabilitiesPaise, `Debt-to-Asset ${(nws.solvency.debtToAssetRatioBps / 100).toFixed(1)}%`);
      pushRow('Net Worth', 'Totals', 'Accrued Tax Provision (External CA Input)', nws.solvency.accruedTaxProvisionPaise, 'Read-only external provision');
      pushRow('Net Worth', 'Totals', 'Unified Net Worth (Solvent Equity)', nws.solvency.netWorthPaise, `As of ${nws.asOfDate}`);
      pushRow(
        'Net Worth',
        'Goals Commitment',
        'Active Required Monthly SIP',
        nws.goalsCommitment.activeRequiredMonthlySipPaise,
        `${nws.goalsCommitment.activeCount} active (${nws.goalsCommitment.overdueCount} overdue, ${nws.goalsCommitment.achievedCount} achieved) · ${nws.goalsCommitment.pausedCount} paused · ${nws.goalsCommitment.wishlistCount} wishlist`
      );
      pushRow(
        'Net Worth',
        'Goals Commitment',
        'Active Remaining Gap',
        nws.goalsCommitment.activeRemainingGapPaise,
        `Wishlist target excluded: ${formatPaiseDecimal(nws.goalsCommitment.wishlistTargetPaise)} INR`
      );
    }

    let filenameTag: string;
    if (statement === 'pnl') {
      const fy = getIndianFinancialYearBounds(refDate);
      filenameTag = fy.financialYear.replace(/\s+/g, '-').replace(/[^A-Za-z0-9-]/g, '');
    } else if (query?.startDate && query?.endDate) {
      const safeStart = query.startDate.trim().replace(/[^0-9-]/g, '');
      const safeEnd = query.endDate.trim().replace(/[^0-9-]/g, '');
      filenameTag = `${safeStart}_to_${safeEnd}`;
    } else {
      filenameTag = query?.month ? query.month.trim().replace(/[^0-9-]/g, '') : refDate;
    }

    return {
      filename: `finpilot-${statement}-${filenameTag}.csv`,
      contentType: 'text/csv; charset=utf-8',
      csv: buildCsvDocument(rows)
    };
  }

  /**
   * Step 14 — Personal CFO Data Contract (`GET /api/v1/internal/cfo/cfo-intelligence`).
   * Matches `vignesh/integration-contracts.md` §1 snake_case schema with canonical goal telemetry.
   * Strictly read-only, integer paise for money, zero tax code.
   */
  getCfoIntelligence(query?: CfoIntelligenceQuery): CfoIntelligencePayload {
    const refDate = query?.asOfDate ? query.asOfDate.trim() : getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const month = this.resolveValidMonth(query?.month, refDate);

    const userId =
      (query?.verifiedUserId && query.verifiedUserId.trim()) ||
      (process.env.FINPILOT_DEV_USER_ID && process.env.FINPILOT_DEV_USER_ID.trim()) ||
      'usr_vignesh_01';

    // Aggregate exclusively from existing domain services (zero duplicated formulas, zero mutations)
    const nw = this.netWorthService.getUnifiedNetWorth(refDate);
    const health = this.goalHealthService.getFinancialHealthReport({ month, asOfDate: refDate });
    const goalsOverview = this.goalHealthService.getGoalsOverview({ asOfDate: refDate, month });
    const loanOverview = this.loanService.getLoansOverview({ asOfDate: refDate });
    const activeSubs = this.subscriptionService.getSubscriptions({ status: 'ACTIVE' });
    const upcomingSubs = this.subscriptionService.getUpcomingPaymentsProjection({
      asOfDate: refDate,
      windowDays: 30
    });

    const surplus = goalsOverview.surplus;
    const monthlySubsPaise = computeMonthlySubscriptionCommitmentPaise(activeSubs);

    // Asset allocation on Gross Assets basis (0–100%, derived strictly from integer bps)
    const alloc = health.investmentAllocation.breakdown;
    const equitiesBps = alloc.equitiesShareBps + alloc.mutualFundsEtfsShareBps;

    // Liabilities summary: highest-interest active loan & 12-month reducing-balance interest burn
    const activeLoansWithBalance = loanOverview.loans.filter(
      l => l.status === 'ACTIVE' && l.currentOutstandingPrincipalPaise > 0
    );
    let highestInterestLoan: CfoHighestInterestLoan | null = null;
    if (activeLoansWithBalance.length > 0) {
      const top = activeLoansWithBalance[0]; // LoanService sorts active loans by interestRateBps desc, outstanding desc
      highestInterestLoan = {
        loan_id: top.id,
        loan_name: top.name,
        loan_type: top.loanType,
        outstanding_paise: top.currentOutstandingPrincipalPaise,
        interest_rate_pct: Number((top.interestRateBps / 100).toFixed(2)),
        interest_rate_bps: top.interestRateBps,
        monthly_emi_paise: top.monthlyEmiPaise
      };
    }

    let totalAnnualInterestBurnPaise = 0;
    for (const loan of activeLoansWithBalance) {
      const schedule = this.loanService.getAmortizationSchedule(loan.id, { asOfDate: refDate });
      if (!schedule.isNegativeAmortization && schedule.entries.length > 0) {
        totalAnnualInterestBurnPaise += schedule.entries
          .slice(0, 12)
          .reduce((sum, e) => sum + e.interestComponentPaise, 0);
      } else {
        const months = Math.min(12, Math.max(1, loan.remainingTenureMonths));
        totalAnnualInterestBurnPaise += loan.nextMonthInterestPaise * months;
      }
    }

    // Upcoming 30-day obligations: Active Loan EMIs + Upcoming Subscriptions, chronologically sorted
    const obligations: CfoUpcomingObligationItem[] = [];

    for (const loan of activeLoansWithBalance) {
      if (loan.monthlyEmiPaise <= 0) continue;
      const dueDate = computeNextLoanEmiDueDate(loan.startDate, refDate);
      const deltaDays = diffDays(refDate, dueDate);
      if (deltaDays >= 0 && deltaDays <= 30) {
        obligations.push({
          obligation_type: 'LOAN_EMI',
          source_id: loan.id,
          title: `${loan.name} EMI`,
          amount_paise: loan.monthlyEmiPaise,
          due_date: dueDate
        });
      }
    }

    for (const subPayment of upcomingSubs.payments) {
      obligations.push({
        obligation_type: 'SUBSCRIPTION',
        source_id: subPayment.subscriptionId,
        title: subPayment.name,
        amount_paise: subPayment.amountPaise,
        due_date: subPayment.dueDate
      });
    }

    obligations.sort(
      (a, b) =>
        a.due_date.localeCompare(b.due_date) ||
        b.amount_paise - a.amount_paise ||
        a.title.localeCompare(b.title)
    );

    // Canonical goals summary (strictly using lifecycleState, displayStatus, requiredMonthlySipPaise, feasibility)
    const gs = goalsOverview.summary;
    const activeGoals: CfoCanonicalGoalItem[] = goalsOverview.goals
      .filter(g => g.lifecycleState === 'ACTIVE')
      .map(g => ({
        goal_id: g.id,
        name: g.name,
        goal_type: g.goalType,
        priority: g.priority,
        lifecycle_state: g.lifecycleState,
        display_status: g.displayStatus,
        target_amount_paise: g.targetAmountPaise,
        current_allocated_paise: g.currentAllocatedPaise,
        remaining_amount_paise: g.remainingAmountPaise,
        required_monthly_sip_paise: g.requiredMonthlySipPaise,
        target_date: g.targetDate,
        feasibility_status: g.feasibility.status,
        surplus_share_bps: g.feasibility.surplusShareBps,
        tier_cumulative_sip_paise: g.feasibility.tierCumulativeSipPaise,
        cumulative_surplus_exceeded: g.feasibility.cumulativeSurplusExceeded
      }));

    return {
      user_id: userId,
      evaluated_at: new Date().toISOString(),
      as_of_date: refDate,
      month,
      balance_sheet: {
        net_worth_paise: nw.netWorthPaise,
        total_assets_paise: nw.totalAssetsPaise,
        total_liabilities_paise: nw.liabilitiesPaise,
        liquid_cash_paise: nw.liquidBalancePaise,
        accrued_tax_provision_paise: nw.accruedTaxProvisionPaise,
        total_obligations_paise: nw.totalObligationsPaise
      },
      cash_flow: {
        monthly_gross_income_paise: surplus.monthlyIncomePaise,
        monthly_living_expenses_paise: surplus.monthlyExpensesPaise,
        monthly_debt_emis_paise: surplus.activeMonthlyEmiPaise,
        ledger_recorded_emi_expenses_paise: surplus.ledgerRecordedEmiExpensesPaise,
        deducted_incremental_emi_paise: surplus.deductedIncrementalEmiPaise,
        monthly_subscriptions_paise: monthlySubsPaise,
        monthly_free_cash_flow_paise: surplus.monthlySurplusPaise,
        savings_rate_pct: bpsToPct2(health.savingsRate.rateBps),
        savings_rate_bps: health.savingsRate.rateBps
      },
      health_metrics: {
        emergency_fund_runway_months: health.emergencyFundRunway.months,
        debt_to_income_pct: bpsToPct2(health.debtToIncome.ratioBps),
        liquid_ratio_pct: bpsToPct2(health.liquidRatio.ratioBps),
        investment_allocation_gross_assets_pct:
          health.investmentAllocation.totalAssetsPaise > 0
            ? bpsToPct2(health.investmentAllocation.investedToTotalAssetsBps)
            : null,
        composite_score: null,
        composite_score_status: 'TBD'
      },
      asset_allocation: {
        equities_pct: Number((equitiesBps / 100).toFixed(2)),
        real_estate_pct: Number((alloc.realEstateShareBps / 100).toFixed(2)),
        bank_deposits_pct: Number((alloc.depositsShareBps / 100).toFixed(2)),
        bonds_sgb_pct: Number((alloc.bondsSgbShareBps / 100).toFixed(2)),
        retirement_pct: 0, // No separate EPF/PPF/NPS module yet — never fabricate
        gold_pct: Number((alloc.goldShareBps / 100).toFixed(2)),
        liquid_cash_pct: Number((alloc.liquidCashShareBps / 100).toFixed(2))
      },
      liabilities_summary: {
        highest_interest_loan: highestInterestLoan,
        total_annual_interest_burn_paise: totalAnnualInterestBurnPaise,
        active_loans_count: loanOverview.summary.activeCount,
        credit_card_dues_paise: nw.creditCardLiabilitiesPaise,
        weighted_average_rate_bps: loanOverview.summary.weightedAverageRateBps
      },
      goals_summary: {
        total_count: gs.totalCount,
        active_count: gs.activeCount,
        overdue_count: gs.overdueCount,
        achieved_count: gs.achievedCount,
        paused_count: gs.pausedCount,
        wishlist_count: gs.wishlistCount,
        active_target_paise: gs.activeTargetPaise,
        active_allocated_paise: gs.activeAllocatedPaise,
        active_remaining_gap_paise: gs.activeRemainingGapPaise,
        active_required_monthly_sip_paise: gs.activeRequiredMonthlySipPaise,
        overall_progress_bps: gs.overallProgressBps,
        wishlist_target_paise: gs.wishlistTargetPaise,
        wishlist_allocated_paise: gs.wishlistAllocatedPaise,
        active_goals: activeGoals
      },
      upcoming_obligations_30d: obligations
    };
  }

  private resolveValidMonth(rawMonth: string | undefined, refDate: string): string {
    const month = rawMonth ? rawMonth.trim() : refDate.slice(0, 7);
    const mMatch = MONTH_REGEX.exec(month);
    if (!mMatch) {
      throw new ValidationError(`Invalid month '${month}': expected YYYY-MM format.`);
    }
    const monthNum = Number(mMatch[2]);
    if (monthNum < 1 || monthNum > 12) {
      throw new ValidationError(`Invalid month '${month}': month must be between 01 and 12.`);
    }
    return month;
  }
}
