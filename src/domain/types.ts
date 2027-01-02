export enum AccountType {
  SAVINGS = 'SAVINGS',
  CHECKING = 'CHECKING',
  CASH_WALLET = 'CASH_WALLET',
  CREDIT_CARD = 'CREDIT_CARD'
}

export enum TransactionType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
  TRANSFER = 'TRANSFER'
}

export enum CategoryType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE'
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balancePaise: number; // Stored in integer paise (₹1.00 = 100 paise)
  currency: string;
  bankId?: string; // Optional canonical bank reference
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  parentId?: string; // Optional parent category for subcategory hierarchies
  createdAt: string;
}

export interface Budget {
  id: string;
  categoryId: string; // Target expense category
  amountPaise: number; // Budgeted spending limit in paise (strictly positive integer)
  month: string; // Format: YYYY-MM
  createdAt: string;
  updatedAt: string;
}

export interface BudgetProgress {
  id: string;
  categoryId: string;
  month: string;
  budget: Budget;
  categoryName: string;
  budgetedPaise: number;
  actualSpentPaise: number;
  remainingPaise: number;
  utilizationPercentage: number; // e.g. 62.5 for 62.5%
}

export interface BudgetCapacity {
  month: string;
  monthlyIncomePaise: number;
  availableCashPaise: number;
  alreadyPlannedPaise: number;
  maximumAllowedPaise: number;
  remainingCapacityPaise: number;
}

export interface CashFlowSummary {
  startDate?: string;
  endDate?: string;
  grossIncomePaise: number;
  totalExpensesPaise: number;
  netCashFlowPaise: number; // grossIncomePaise - totalExpensesPaise
  totalTransfersPaise: number; // Tracked separately, strictly excluded from net cash flow
  transactionCount: number;
}

export interface CategorySummaryItem {
  categoryId: string;
  categoryName: string;
  categoryType: CategoryType;
  parentId?: string;
  parentName?: string;
  totalAmountPaise: number;
  transactionCount: number;
}

export interface CategorySummary {
  startDate?: string;
  endDate?: string;
  incomeCategories: CategorySummaryItem[];
  expenseCategories: CategorySummaryItem[];
  totalIncomePaise: number;
  totalExpensePaise: number;
}

export interface Transaction {
  id: string;
  accountId: string; // Source account (or target for income)
  toAccountId?: string; // Target account for transfers
  type: TransactionType;
  amountPaise: number; // Strictly positive integer paise
  currency: string;
  date: string; // ISO date string YYYY-MM-DD
  description: string;
  categoryId?: string; // Optional for transfer, required/recommended for income/expense
  merchantId?: string; // Optional recognized or explicitly assigned merchant
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Merchant {
  id: string;
  canonicalName: string;
  normalizedKey: string;
  aliases?: string[];
  logoKey?: string;
  logoUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantRecognitionResult {
  merchantId: string | null;
  canonicalName: string | null;
}

export interface CreateMerchantDTO {
  canonicalName: string;
  aliases?: string[];
  logoKey?: string;
  logoUrl?: string;
}

export interface UpdateMerchantDTO {
  canonicalName?: string;
  aliases?: string[];
  logoKey?: string;
  logoUrl?: string;
}

export interface Bank {
  id: string;
  canonicalName: string;
  normalizedKey: string;
  aliases?: string[];
  domain?: string; // Canonical bank domain (e.g. 'hdfcbank.com', 'sbi.co.in')
  logoKey?: string;
  logoUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankIdentificationResult {
  bankId: string | null;
  canonicalName: string | null;
}

export interface CreateBankDTO {
  canonicalName: string;
  aliases?: string[];
  domain?: string;
  logoKey?: string;
  logoUrl?: string;
}

export interface UpdateBankDTO {
  canonicalName?: string;
  aliases?: string[];
  domain?: string;
  logoKey?: string;
  logoUrl?: string;
}

// ===== Subscriptions (M4) =====

export type SubscriptionFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export type SubscriptionStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED';

export interface Subscription {
  id: string;
  name: string;
  merchantId?: string | null;
  amountPaise: number;
  currency: string;
  frequency: SubscriptionFrequency;
  startDate: string;      // ISO YYYY-MM-DD
  endDate?: string | null; // ISO YYYY-MM-DD
  resumeDate?: string | null; // ISO YYYY-MM-DD — skips occurrences strictly before this date while preserving startDate anchor
  accountId: string;
  categoryId?: string | null;
  status: SubscriptionStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentCoverageStatus = 'COVERED' | 'INSUFFICIENT_BALANCE';

export interface AccountShortfallSummary {
  accountId: string;
  accountName: string;
  currentBalancePaise: number;
  totalUpcomingPaise: number;
  shortfallPaise: number;
  earliestShortfallDate: string; // ISO YYYY-MM-DD
  affectedPaymentCount: number;
}

export interface UpcomingPaymentsSummary {
  atRiskCount: number;
  urgentAtRiskCount: number;
  accountShortfalls: AccountShortfallSummary[];
}

export interface SubscriptionReadModel extends Subscription {
  nextPaymentDate: string | null; // Derived, never persisted
  accountName: string;
  bankId?: string;
  categoryName: string | null;
  merchantName: string | null;
  nextPaymentCoverageStatus: PaymentCoverageStatus | null;
  nextPaymentShortfallPaise: number | null;
}

export interface UpcomingPayment {
  subscriptionId: string;
  name: string;
  amountPaise: number;
  currency: string;
  dueDate: string; // Derived ISO YYYY-MM-DD
  frequency: SubscriptionFrequency;
  status: SubscriptionStatus;
  accountId: string;
  accountName: string;
  bankId?: string;
  categoryId: string | null;
  categoryName: string | null;
  merchantId: string | null;
  merchantName: string | null;
  daysUntilDue: number; // 0 = due today, >0 = upcoming days
  balanceBeforePaise: number;
  balanceAfterPaise: number;
  shortfallPaise: number;
  coverageStatus: PaymentCoverageStatus;
  isUrgent: boolean;
}

// ===== Bank Deposits — FD & RD (Milestone 5) =====

export type DepositType = 'FD' | 'RD';

export type CompoundingFrequency = 'QUARTERLY' | 'MONTHLY' | 'ANNUAL' | 'SIMPLE_INTEREST';

export type DepositPayoutType = 'CUMULATIVE' | 'MONTHLY_PAYOUT' | 'QUARTERLY_PAYOUT';

export type DepositStatus = 'ACTIVE' | 'MATURED' | 'PREMATURELY_CLOSED';

export interface Deposit {
  id: string;
  type: DepositType;
  name: string;
  institutionName: string;
  bankId?: string | null;
  linkedAccountId?: string | null;
  referenceNumber?: string;
  principalPaise: number;            // FD: lump-sum principal; RD: monthly installment (integer paise)
  interestRateBps: number;           // Annual interest rate in basis points (e.g. 710 = 7.10%)
  startDate: string;                 // ISO YYYY-MM-DD
  maturityDate: string;              // ISO YYYY-MM-DD (strictly > startDate)
  tenureMonths?: number;             // Required for RD; optional for FD
  compoundingFrequency: CompoundingFrequency;
  payoutType: DepositPayoutType;
  installmentsPaidCount?: number;    // Optional explicit RD installments paid override
  tdsDeductedPaise: number;          // Non-negative integer paise reported by bank
  autoRenewal: boolean;
  status: DepositStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DepositReadModel extends Deposit {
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
  linkedAccountName: string | null;
  bankName: string | null;
  bankLogoKey?: string | null;
  bankLogoUrl?: string | null;
}

export interface DepositsSummary {
  activeCount: number;
  fdCount: number;
  rdCount: number;
  totalInvestedPaise: number;
  totalAccruedInterestPaise: number;
  totalCurrentValuePaise: number;
  totalProjectedMaturityPaise: number;
  totalTdsDeductedPaise: number;
  maturingSoonCount: number;
  maturingSoonValuePaise: number;
}

export interface DepositInterestTelemetryItem {
  depositId: string;
  type: DepositType;
  name: string;
  institutionName: string;
  bankId: string | null;
  status: DepositStatus;
  startDate: string;
  maturityDate: string;
  principalPaise: number;
  interestRateBps: number;
  accruedInterestPaise: number;
  fyAccruedInterestPaise: number;
  tdsDeductedPaise: number;
}

export interface DepositInterestTelemetryResponse {
  financialYear: string;
  fyStartDate: string;
  fyEndDate: string;
  asOfDate: string;
  totalAccruedInterestPaise: number;
  totalFyAccruedInterestPaise: number;
  totalTdsDeductedPaise: number;
  deposits: DepositInterestTelemetryItem[];
}

export interface NetWorthSummary {
  asOfDate: string;
  liquidBalancePaise: number;
  depositsInvestedPaise: number;
  depositsAccruedInterestPaise: number;
  depositsCurrentValuePaise: number;
  investmentsInvestedPaise: number;
  investmentsCurrentValuePaise: number;
  investmentsUnrealizedPnlPaise: number;
  propertyCostBasisPaise: number;
  propertyCurrentValuePaise: number;
  propertyUnrealizedGainPaise: number;
  totalAssetsPaise: number;
  creditCardLiabilitiesPaise: number;
  loanLiabilitiesPaise: number;
  liabilitiesPaise: number;
  netWorthPaise: number;
}

// ===== Investment Portfolio & IPO Tracker (Milestone 6) =====

export type InvestmentAssetClass =
  | 'EQUITY_STOCK'
  | 'MUTUAL_FUND'
  | 'ETF'
  | 'GOV_BOND'
  | 'CORP_BOND'
  | 'SGB'
  | 'GOLD_DIGITAL'
  | 'GOLD_PHYSICAL';

export type InvestmentSubCategory =
  | 'LARGE_CAP'
  | 'MID_CAP'
  | 'SMALL_CAP'
  | 'FLEXI_CAP'
  | 'INDEX'
  | 'LIQUID'
  | 'DEBT'
  | 'GOLD'
  | 'OTHER';

export type InvestmentTradeType = 'BUY' | 'SELL';

export type IpoApplicationStatus =
  | 'APPLIED'
  | 'ALLOTTED'
  | 'PARTIALLY_ALLOTTED'
  | 'NOT_ALLOTTED_REFUNDED';

export interface InvestmentInstrument {
  id: string;
  symbol: string;
  isin?: string;
  name: string;
  assetClass: InvestmentAssetClass;
  subCategory?: InvestmentSubCategory;
  lastMarketPricePaise: number | null;
  priceUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvestmentTrade {
  id: string;
  instrumentId: string;
  type: InvestmentTradeType;
  tradeDate: string; // ISO YYYY-MM-DD
  quantity: number;  // Positive, up to 4 decimal places (supports MF / digital gold units)
  pricePerUnitPaise: number; // Positive integer paise
  chargesPaise: number;      // Stamp duty + brokerage in non-negative integer paise
  notes?: string;
  createdAt: string;
}

export interface TradeLotView {
  lotId: string;
  buyDate: string;
  buyQuantity: number;
  remainingQuantity: number;
  buyPricePerUnitPaise: number;
  chargesPaise: number;
  remainingCostBasisPaise: number;
  holdingDays: number;
  isFullyLiquidated: boolean;
}

export interface RealizedTradeMatch {
  sellTradeId: string;
  buyLotId: string;
  instrumentId: string;
  symbol: string;
  instrumentName: string;
  assetClass: InvestmentAssetClass;
  buyDate: string;
  sellDate: string;
  holdingDays: number;
  quantity: number;
  buyPricePerUnitPaise: number;
  sellPricePerUnitPaise: number;
  buyCostBasisPaise: number;
  sellProceedsPaise: number;
  realizedPnlPaise: number;
}

export interface InvestmentHoldingReadModel {
  instrument: InvestmentInstrument;
  totalQuantity: number;
  averageBuyPricePaise: number;
  totalInvestedCostPaise: number;
  currentValuePaise: number;
  unrealizedPnlPaise: number;
  unrealizedPnlPercentBps: number;
  realizedPnlPaise: number;
  hasMarketPrice: boolean;
  isPriceStale: boolean;
  openLotsCount: number;
  lots: TradeLotView[];
}

export interface AssetAllocationItem {
  assetClass: InvestmentAssetClass;
  label: string;
  investedCostPaise: number;
  currentValuePaise: number;
  allocationPercentBps: number;
  holdingsCount: number;
}

export interface InvestmentPortfolioSummary {
  holdingsCount: number;
  totalInvestedCostPaise: number;
  totalCurrentValuePaise: number;
  totalUnrealizedPnlPaise: number;
  totalUnrealizedPnlPercentBps: number;
  totalRealizedPnlPaise: number;
  stalePriceCount: number;
  blockedIpoAmountPaise: number;
  allocation: AssetAllocationItem[];
}

export interface IpoApplication {
  id: string;
  companyName: string;
  symbol?: string;
  bidLotQuantity: number;
  bidPricePaise: number;
  applicationDate: string; // ISO YYYY-MM-DD
  status: IpoApplicationStatus;
  allottedQuantity: number;
  listingDate?: string | null;
  listingOpenPricePaise?: number | null;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IpoApplicationReadModel extends IpoApplication {
  totalBidAmountPaise: number;
  allottedAmountPaise: number;
  listingGainLossPaise: number | null;
  listingGainLossPercentBps: number | null;
}

export interface OpenLotTelemetryItem {
  lotId: string;
  instrumentId: string;
  symbol: string;
  instrumentName: string;
  assetClass: InvestmentAssetClass;
  buyDate: string;
  remainingQuantity: number;
  buyPricePerUnitPaise: number;
  remainingCostBasisPaise: number;
  holdingDays: number;
}

export interface InvestmentTradesTelemetryResponse {
  financialYear: string;
  fyStartDate: string;
  fyEndDate: string;
  asOfDate: string;
  totalRealizedPnlPaise: number;
  realizedTrades: RealizedTradeMatch[];
  openLots: OpenLotTelemetryItem[];
  ipoListingEvents: IpoApplicationReadModel[];
}

// ===== Real Estate & Plot Investments (Milestone 7) =====

export type PropertyType =
  | 'RESIDENTIAL_APARTMENT'
  | 'RESIDENTIAL_VILLA'
  | 'COMMERCIAL_OFFICE'
  | 'COMMERCIAL_RETAIL'
  | 'LAND_PLOT'
  | 'AGRICULTURAL_LAND'
  | 'REIT';

export type PropertyStatus =
  | 'OWNED_SELF_OCCUPIED'
  | 'OWNED_RENTED_OUT'
  | 'UNDER_CONSTRUCTION'
  | 'SOLD';

export interface PropertyLocation {
  city: string;
  state?: string;
  pinCode?: string;
  surveyOrKhataNumber?: string;
}

export interface PropertyImprovement {
  id: string;
  propertyId: string;
  expenseDate: string; // ISO YYYY-MM-DD
  amountPaise: number; // Positive integer paise
  description: string;
  invoiceDocumentRef?: string;
  createdAt: string;
}

export interface PropertyAsset {
  id: string;
  name: string;
  type: PropertyType;
  location: PropertyLocation;
  purchaseDate: string; // ISO YYYY-MM-DD
  basePurchasePricePaise: number;           // Positive integer paise
  stampDutyAndRegistrationPaise: number;    // Non-negative integer paise
  currentEstimatedValuePaise: number | null; // User/appraisal estimate (never invented)
  valuationDate: string | null;             // ISO YYYY-MM-DD
  linkedMortgageLoanId?: string | null;     // Future FK to Loans (Step 9)
  monthlyRentalIncomePaise: number;         // Non-negative integer paise
  annualMunicipalTaxPaise: number;          // Non-negative integer paise
  status: PropertyStatus;
  saleDate?: string | null;                 // ISO YYYY-MM-DD when status === SOLD
  saleProceedsPaise?: number | null;        // Gross sale proceeds in integer paise when SOLD
  saleExpensesPaise?: number;               // Brokerage/legal sale expenses in paise
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyReadModel extends PropertyAsset {
  accumulatedImprovementsPaise: number;
  totalCostBasisPaise: number;
  hasMarketValuation: boolean;
  isValuationStale: boolean;
  effectiveCurrentValuePaise: number;
  unrealizedGainPaise: number;
  unrealizedGainPercentBps: number;
  realizedGainPaise: number | null;
  holdingDays: number;
  annualRentalIncomePaise: number;
  grossRentalYieldBps: number;
  improvementsCount: number;
  improvements: PropertyImprovement[];
}

export interface PropertiesSummary {
  ownedCount: number;
  soldCount: number;
  rentedCount: number;
  unappraisedCount: number;
  totalCostBasisPaise: number;
  totalCurrentValuePaise: number;
  totalUnrealizedGainPaise: number;
  totalUnrealizedGainPercentBps: number;
  totalRealizedGainPaise: number;
  totalMonthlyRentalPaise: number;
  totalAnnualRentalPaise: number;
  totalAnnualMunicipalTaxPaise: number;
}

export interface RealEstateSaleTelemetryItem {
  propertyId: string;
  propertyName: string;
  propertyType: PropertyType;
  location: PropertyLocation;
  purchaseDate: string;
  saleDate: string;
  holdingDays: number;
  basePurchasePricePaise: number;
  stampDutyAndRegistrationPaise: number;
  accumulatedImprovementsPaise: number;
  totalCostBasisPaise: number;
  improvements: PropertyImprovement[];
  grossSaleProceedsPaise: number;
  saleExpensesPaise: number;
  realizedGainPaise: number;
}

export interface RealEstateRentalTelemetryItem {
  propertyId: string;
  propertyName: string;
  propertyType: PropertyType;
  monthlyRentalIncomePaise: number;
  annualGrossRentalIncomePaise: number;
  annualMunicipalTaxPaise: number;
  linkedMortgageLoanId: string | null;
}

export interface RealEstateTradesTelemetryResponse {
  financialYear: string;
  fyStartDate: string;
  fyEndDate: string;
  asOfDate: string;
  totalRealizedGainPaise: number;
  realizedSales: RealEstateSaleTelemetryItem[];
  totalAnnualGrossRentalPaise: number;
  totalAnnualMunicipalTaxPaise: number;
  rentalProperties: RealEstateRentalTelemetryItem[];
}

// ===== Loans & Debt Amortization Engine (Milestone 8 / Step 9) =====

export type LoanType =
  | 'HOME_LOAN'
  | 'PERSONAL_LOAN'
  | 'VEHICLE_LOAN'
  | 'EDUCATION_LOAN'
  | 'GOLD_LOAN'
  | 'BUSINESS_LOAN'
  | 'CREDIT_CARD';

export type LoanInterestType = 'FLOATING_REPO_LINKED' | 'FIXED';

export type LoanStatus = 'ACTIVE' | 'PAID_OFF' | 'REFINANCED';

export type LoanPaymentKind = 'EMI' | 'PREPAYMENT';

export interface Loan {
  id: string;
  name: string;
  institutionName: string;
  bankId?: string | null;
  loanType: LoanType;
  originalPrincipalPaise: number;
  currentOutstandingPrincipalPaise: number;
  interestRateBps: number; // integer basis points, e.g., 850 = 8.50% p.a.
  interestType: LoanInterestType;
  monthlyEmiPaise: number;
  startDate: string; // ISO YYYY-MM-DD
  originalTenureMonths: number;
  remainingTenureMonths: number;
  totalPrincipalPaidPaise: number;
  totalInterestPaidPaise: number;
  linkedPropertyId?: string | null;
  linkedAccountId?: string | null;
  status: LoanStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoanPayment {
  id: string;
  loanId: string;
  paymentDate: string; // ISO YYYY-MM-DD
  kind: LoanPaymentKind;
  totalAmountPaise: number;
  principalComponentPaise: number;
  interestComponentPaise: number;
  outstandingAfterPaise: number;
  notes?: string;
  createdAt: string;
}

export interface AmortizationScheduleEntry {
  monthIndex: number;
  dueDate: string; // ISO YYYY-MM-DD
  openingPrincipalPaise: number;
  emiPaise: number;
  principalComponentPaise: number;
  interestComponentPaise: number;
  closingPrincipalPaise: number;
  cumulativePrincipalPaise: number;
  cumulativeInterestPaise: number;
}

export interface AmortizationScheduleResponse {
  loanId: string;
  asOfDate: string;
  monthlyEmiPaise: number;
  extraMonthlyPaise: number;
  interestRateBps: number;
  isNegativeAmortization: boolean;
  totalMonths: number;
  totalPrincipalPaise: number;
  totalInterestPaise: number;
  totalOutflowPaise: number;
  payoffDate: string | null;
  entries: AmortizationScheduleEntry[];
}

export interface LoanReadModel extends Loan {
  bankName: string | null;
  bankLogoKey: string | null;
  bankLogoUrl: string | null;
  linkedPropertyName: string | null;
  linkedAccountName: string | null;
  computedEmiPaise: number;
  nextMonthInterestPaise: number;
  nextMonthPrincipalPaise: number;
  projectedRemainingInterestPaise: number;
  totalCostOfDebtPaise: number;
  interestToPrincipalRatioBps: number;
  principalPaidPercentBps: number;
  estimatedPayoffDate: string | null;
  isNegativeAmortization: boolean;
  isHighAprAlert: boolean;
  paymentsCount: number;
  payments: LoanPayment[];
}

export interface LoansSummary {
  activeCount: number;
  paidOffCount: number;
  refinancedCount: number;
  totalOriginalPrincipalPaise: number;
  totalOutstandingPrincipalPaise: number;
  totalMonthlyEmiPaise: number;
  totalPrincipalPaidPaise: number;
  totalInterestPaidPaise: number;
  totalProjectedRemainingInterestPaise: number;
  weightedAverageRateBps: number;
  highAprDebtCount: number;
  avalanchePriorityLoanId: string | null;
  snowballPriorityLoanId: string | null;
}

export interface PrepaymentSimulationRequest {
  lumpSumPaise?: number;
  extraMonthlyPaise?: number;
  expectedIndexReturnBps?: number; // default 1200 (12.00% p.a. Nifty 50 benchmark)
}

export interface PrepaymentSimulationResult {
  loanId: string;
  loanName: string;
  asOfDate: string;
  currentOutstandingPrincipalPaise: number;
  interestRateBps: number;
  monthlyEmiPaise: number;
  statusQuo: {
    remainingMonths: number;
    totalInterestPaise: number;
    totalOutflowPaise: number;
    payoffDate: string | null;
    isNegativeAmortization: boolean;
  };
  prepayment: {
    lumpSumPaise: number;
    effectiveLumpSumPaise: number;
    extraMonthlyPaise: number;
    newRemainingMonths: number;
    monthsSaved: number;
    totalInterestPaise: number;
    interestSavedPaise: number;
    effectiveInterestRateSavedBps: number;
    guaranteedReturnBps: number;
    totalOutflowPaise: number;
    payoffDate: string | null;
  };
  indexInvesting: {
    expectedReturnBps: number;
    horizonMonths: number;
    totalContributedPaise: number;
    projectedCorpusPaise: number;
    projectedGainPaise: number;
    netGainVsInterestSavedPaise: number;
  };
}

export interface LoanTaxTelemetryItem {
  loanId: string;
  loanName: string;
  institutionName: string;
  loanType: LoanType;
  interestType: LoanInterestType;
  status: LoanStatus;
  linkedPropertyId: string | null;
  currentOutstandingPrincipalPaise: number;
  interestPaidFyPaise: number;
  principalRepaidFyPaise: number;
  totalPaymentsInScopeCount: number;
}

export interface LoansTaxTelemetryResponse {
  financialYear: string;
  fyStartDate: string;
  fyEndDate: string;
  asOfDate: string;
  homeLoanInterestPaidFyPaise: number;
  homeLoanPrincipalRepaidFyPaise: number;
  educationLoanInterestPaidFyPaise: number;
  totalInterestPaidFyPaise: number;
  totalPrincipalRepaidFyPaise: number;
  loans: LoanTaxTelemetryItem[];
}

// ===== Unified Net Worth Engine (Milestone 9 / Step 10) =====

export type NetWorthAssetCategoryKey =
  | 'LIQUID_CASH'
  | 'FIXED_DEPOSITS'
  | 'RECURRING_DEPOSITS'
  | 'EQUITY_STOCKS'
  | 'MUTUAL_FUNDS_ETFS'
  | 'BONDS_GSECS'
  | 'GOLD_METALS'
  | 'REAL_ESTATE';

export type NetWorthLiabilityCategoryKey =
  | 'CREDIT_CARDS'
  | 'HOME_LOAN'
  | 'PERSONAL_LOAN'
  | 'VEHICLE_LOAN'
  | 'EDUCATION_LOAN'
  | 'GOLD_LOAN'
  | 'BUSINESS_LOAN'
  | 'CREDIT_CARD_LOAN';

export interface NetWorthBreakdownItem {
  key: string;
  label: string;
  amountPaise: number;
  shareBps: number; // integer basis points (0..10000)
  count: number;
}

export interface NetWorthSnapshot {
  id: string;
  snapshotDate: string; // ISO YYYY-MM-DD (unique per date)
  totalAssetsPaise: number;
  totalLiabilitiesPaise: number;
  accruedTaxProvisionPaise: number;
  netWorthPaise: number;
  liquidAssetsPaise: number;
  depositsCurrentValuePaise: number;
  investmentsCurrentValuePaise: number;
  propertyCurrentValuePaise: number;
  creditCardLiabilitiesPaise: number;
  loanLiabilitiesPaise: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NetWorthTrajectoryMetrics {
  snapshotCount: number;
  latestSnapshotDate: string | null;
  previousSnapshotDate: string | null;
  growthSinceLastSnapshotPaise: number | null;
  growthSinceLastSnapshotBps: number | null;
  growthSinceLastMonthPaise: number | null;
  wealthVelocityPaisePerMonth: number | null;
  velocityWindowSpanDays: number | null;
  velocityWindowDeltaPaise: number | null;
}

export interface UnifiedNetWorthReport extends NetWorthSummary {
  accruedTaxProvisionPaise: number;
  totalObligationsPaise: number;
  liquidRatioBps: number;
  debtToAssetRatioBps: number;
  assetBreakdown: NetWorthBreakdownItem[];
  liabilityBreakdown: NetWorthBreakdownItem[];
  trajectory: NetWorthTrajectoryMetrics;
  snapshots: NetWorthSnapshot[];
}

// ===== Financial Goals & Financial Health Metrics (Milestone 10 / Steps 11–12) =====

export type GoalType =
  | 'EMERGENCY_FUND'
  | 'HOUSE_DOWNPAYMENT'
  | 'VEHICLE'
  | 'EDUCATION'
  | 'RETIREMENT'
  | 'TRAVEL'
  | 'CUSTOM';

export type GoalPriority = 'ESSENTIAL' | 'IMPORTANT' | 'DISCRETIONARY';

export type GoalLifecycleState = 'ACTIVE' | 'WISHLIST' | 'PAUSED';

export type GoalStatus =
  | 'IN_PROGRESS'
  | 'ON_TRACK'
  | 'OFF_TRACK'
  | 'ACHIEVED'
  | 'WISHLIST'
  | 'PAUSED'
  | 'OVERDUE';

export type GoalFeasibilityStatus =
  | 'NO_INCOME_DATA'
  | 'FEASIBLE'
  | 'STRETCH'
  | 'BEYOND_CURRENT_INCOME'
  | 'NOT_APPLICABLE';

export type GoalAdjustPlanAction =
  | 'MOVE_TO_WISHLIST'
  | 'PAUSE'
  | 'RESUME'
  | 'EXTEND_TARGET_DATE'
  | 'SWITCH_TO_PHASE_ONE';

export type GoalLinkedAssetKind = 'ACCOUNT' | 'DEPOSIT' | 'INVESTMENT';

export interface GoalAssetLink {
  kind: GoalLinkedAssetKind;
  assetId: string;
  allocationBps?: number; // integer basis points 1..10000 (default 10000 = 100%)
}

export interface Goal {
  id: string;
  name: string;
  goalType: GoalType;
  targetAmountPaise: number; // positive integer in paise
  manualAllocatedPaise: number; // non-negative integer virtual allocation in paise
  plannedMonthlyContributionPaise: number; // non-negative integer planned SIP in paise
  targetDate: string; // ISO YYYY-MM-DD
  priority: GoalPriority;
  lifecycleState: GoalLifecycleState;
  linkedAssets: GoalAssetLink[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GoalResolvedLink {
  kind: GoalLinkedAssetKind;
  assetId: string;
  label: string;
  allocationBps: number;
  assetValuePaise: number;
  allocatedValuePaise: number;
  isAvailable: boolean;
}

export interface GoalSurplusSnapshot {
  month: string; // YYYY-MM
  monthlyIncomePaise: number;
  monthlyExpensesPaise: number;
  activeMonthlyEmiPaise: number;
  ledgerRecordedEmiExpensesPaise: number;
  deductedIncrementalEmiPaise: number;
  monthlySurplusPaise: number;
  cumulativeActiveRequiredSipPaise: number;
  cumulativeSipByPriorityPaise: {
    ESSENTIAL: number;
    IMPORTANT: number;
    DISCRETIONARY: number;
  };
}

export interface GoalPhaseOneOption {
  enabled: boolean;
  label: string;
  downPaymentBps: number; // 2000 = 20%
  phaseOneTargetPaise: number;
  remainingForPhaseOnePaise: number;
  estimatedFinancedPrincipalPaise: number;
  benchmarkInterestRateBps: number;
  benchmarkTenureMonths: number;
  estimatedMonthlyEmiPaise: number;
  projectedDtiWithLoanBps: number | null;
  withinHealthyDti: boolean | null; // <= 3500 bps (35%)
  dtiNote: string;
}

export interface GoalFeasibilityAssessment {
  status: GoalFeasibilityStatus;
  label: string;
  advisoryMessage: string;
  month: string;
  monthlyIncomePaise: number;
  monthlyExpensesPaise: number;
  activeMonthlyEmiPaise: number;
  ledgerRecordedEmiExpensesPaise: number;
  deductedIncrementalEmiPaise: number;
  monthlySurplusPaise: number;
  requiredMonthlySipPaise: number | null;
  surplusShareBps: number | null; // requiredMonthlySip / monthlySurplus * 10000 when surplus > 0
  cumulativeActiveSipPaise: number; // total active non-overdue SIP across all priorities
  tierCumulativeSipPaise: number; // priority-waterfall cumulative SIP up to this goal's priority tier
  cumulativeSurplusExceeded: boolean; // true when tierCumulativeSipPaise exceeds monthly free surplus
  allActiveSurplusExceeded: boolean; // informational: true when total active SIP across all tiers exceeds surplus
  monthlySurplusGapPaise: number; // max(0, required - max(0, monthlySurplusPaise))
  projectedMonthsAtCurrentSurplus: number | null;
  projectedDateAtCurrentSurplus: string | null;
  projectedMonthsAtPlannedSip: number | null;
  projectedDateAtPlannedSip: string | null;
  projectedAmountAtTargetDatePaise: number; // linear: allocated + plannedMonthly * remainingMonths
  phaseOneOption: GoalPhaseOneOption | null;
}

export interface GoalReadModel extends Goal {
  linkedAllocatedPaise: number;
  currentAllocatedPaise: number;
  remainingAmountPaise: number;
  progressBps: number; // integer basis points (e.g., 5000 = 50.00%, capped at 10000 only in UI bar)
  remainingMonths: number;
  isPastDue: boolean;
  isOverdue: boolean;
  overduePrompt: string | null;
  monthlyContributionRequiredPaise: number; // legacy non-null field kept for backward compatibility
  requiredMonthlySipPaise: number | null; // null when OVERDUE; 0 when ACHIEVED/WISHLIST/PAUSED
  monthlyGapPaise: number;
  projectedCompletionDate: string | null;
  status: GoalStatus; // backward-compatible status ('OFF_TRACK' for overdue active; 'WISHLIST'/'PAUSED' for lifecycle)
  displayStatus: GoalStatus; // UI-canonical status including 'OVERDUE', 'WISHLIST', 'PAUSED'
  feasibility: GoalFeasibilityAssessment;
  linkedAccountOrAssetIds: string[];
  resolvedLinks: GoalResolvedLink[];
}

export interface GoalsSummary {
  totalCount: number;
  activeCount: number;
  wishlistCount: number;
  pausedCount: number;
  overdueCount: number;
  achievedCount: number;
  onTrackCount: number;
  inProgressCount: number;
  offTrackCount: number;
  essentialCount: number;
  totalTargetPaise: number;
  totalAllocatedPaise: number;
  totalRemainingPaise: number;
  activeTargetPaise: number;
  activeAllocatedPaise: number;
  activeRemainingGapPaise: number;
  overallProgressBps: number;
  totalMonthlyRequiredPaise: number;
  activeRequiredMonthlySipPaise: number;
  totalPlannedMonthlyPaise: number;
  wishlistTargetPaise: number;
  wishlistAllocatedPaise: number;
}

export interface GoalsOverviewResponse {
  asOfDate: string;
  month: string;
  surplus: GoalSurplusSnapshot;
  summary: GoalsSummary;
  goals: GoalReadModel[];
}

export interface LinkableGoalAsset {
  kind: GoalLinkedAssetKind;
  assetId: string;
  label: string;
  sublabel: string;
  currentValuePaise: number;
  alreadyAllocatedBps: number;
  availableAllocationBps: number;
}

export type HealthMetricStatus = 'STRONG' | 'HEALTHY' | 'CAUTION' | 'CRITICAL' | 'INFORMATIVE' | 'NO_DATA';

export interface FinancialHealthReport {
  asOfDate: string;
  month: string; // YYYY-MM
  compositeScore: null;
  compositeScoreStatus: 'TBD';
  compositeScoreNote: string;
  emergencyFundRunway: {
    months: number | null; // rounded to 2 decimals, null if essential monthly expenses === 0
    liquidBankAndCashPaise: number;
    liquidMutualFundsPaise: number;
    activeFixedDepositsPaise: number;
    emergencyLiquidPoolPaise: number;
    monthlyEssentialCategoriesPaise: number;
    monthlyEssentialExpensesPaise: number;
    usedTotalExpensesFallback: boolean;
    usedCustomOverride: boolean;
    benchmarkLabel: string;
    status: HealthMetricStatus;
  };
  savingsRate: {
    rateBps: number | null; // null if monthlyIncomePaise === 0
    monthlyIncomePaise: number;
    monthlyExpensesPaise: number;
    monthlySavingsPaise: number;
    monthlyTransfersExcludedPaise: number;
    benchmarkLabel: string;
    status: HealthMetricStatus;
  };
  debtToIncome: {
    ratioBps: number | null; // null if monthlyIncomePaise === 0 && monthlyDebtEmisPaise === 0
    monthlyDebtEmisPaise: number;
    monthlyGrossIncomePaise: number;
    activeLoansCount: number;
    benchmarkLabel: string;
    status: HealthMetricStatus;
  };
  liquidRatio: {
    ratioBps: number | null; // null if netWorthPaise <= 0
    liquidAssetsPaise: number; // Bank & Cash + Liquid MFs + Active FDs
    bankAndCashOnlyPaise: number;
    netWorthPaise: number;
    benchmarkLabel: string;
    status: HealthMetricStatus;
  };
  investmentAllocation: {
    investedToNetWorthBps: number | null; // (Equities + MFs/ETFs + Bonds/SGB + Gold + Real Estate) / Net Worth
    investedToTotalAssetsBps: number;
    investedAssetsPaise: number;
    totalAssetsPaise: number;
    netWorthPaise: number;
    breakdown: {
      equitiesPaise: number;
      mutualFundsEtfsPaise: number;
      bondsSgbPaise: number;
      goldPaise: number;
      realEstatePaise: number;
      depositsPaise: number;
      liquidCashPaise: number;
      equitiesShareBps: number;
      mutualFundsEtfsShareBps: number;
      bondsSgbShareBps: number;
      goldShareBps: number;
      realEstateShareBps: number;
      depositsShareBps: number;
      liquidCashShareBps: number;
    };
    benchmarkLabel: string;
    status: HealthMetricStatus;
  };
  goalsSnapshot: {
    totalGoals: number;
    achievedCount: number;
    onTrackCount: number;
    offTrackCount: number;
    inProgressCount: number;
    overallProgressBps: number;
    totalMonthlyRequiredPaise: number;
  };
}

// ===== Read-Only Reporting Layer & Personal CFO Intelligence Contract (Steps 13–14) =====

export type ReportStatementKind = 'overview' | 'cash-flow' | 'pnl' | 'net-worth';

export interface CashFlowStatementCategoryRow {
  categoryId: string;
  categoryName: string;
  parentName: string | null;
  amountPaise: number;
  shareBps: number; // integer basis points (0..10000)
  transactionCount: number;
  isEssential?: boolean;
}

export interface CashFlowStatementReport {
  periodType: 'MONTH' | 'CUSTOM';
  month: string | null;
  startDate: string; // ISO YYYY-MM-DD
  endDate: string; // ISO YYYY-MM-DD
  asOfDate: string; // ISO YYYY-MM-DD
  operatingInflowsPaise: number;
  operatingOutflowsPaise: number;
  essentialOutflowsPaise: number;
  discretionaryOutflowsPaise: number;
  ledgerRecordedEmiOutflowsPaise: number;
  activeLoanEmisPaise: number;
  deductedIncrementalEmiPaise: number;
  monthlySubscriptionsCommitmentPaise: number;
  activeSubscriptionsCount: number;
  netOperatingCashFlowPaise: number; // operatingInflowsPaise - operatingOutflowsPaise
  freeCashFlowPaise: number; // operatingInflowsPaise - operatingOutflowsPaise - deductedIncrementalEmiPaise
  transfersExcludedPaise: number;
  savingsRateBps: number | null; // null when operatingInflowsPaise === 0
  transactionCount: number;
  incomeCategories: CashFlowStatementCategoryRow[];
  expenseCategories: CashFlowStatementCategoryRow[];
}

export interface ProfitAndLossReport {
  financialYear: string;
  scope: 'fy' | 'all';
  fyStartDate: string;
  fyEndDate: string;
  asOfDate: string;
  operatingSummary: {
    grossIncomePaise: number;
    totalExpensesPaise: number;
    netOperatingSurplusPaise: number;
    transfersExcludedPaise: number;
    transactionCount: number;
  };
  realizedCapitalGains: {
    investmentRealizedPnlPaise: number;
    realizedTradesCount: number;
    propertyRealizedGainPaise: number;
    soldPropertiesCount: number;
    totalRealizedCapitalGainsPaise: number;
  };
  passiveAndYieldIncome: {
    depositAccruedInterestPaise: number;
    depositTdsDeductedMemoPaise: number;
    depositsCount: number;
    grossRentalIncomePaise: number;
    municipalTaxPaise: number;
    netPreTaxRentalIncomePaise: number;
    rentedPropertiesCount: number;
    totalPassiveYieldIncomePaise: number;
  };
  financingCosts: {
    loanInterestPaidPaise: number;
    homeLoanInterestPaidPaise: number;
    educationLoanInterestPaidPaise: number;
    loanPrincipalRepaidMemoPaise: number;
    loansPaymentsCount: number;
  };
  netRealizedWealthPnlPaise: number; // realizedCapitalGains + passiveAndYieldIncome - loanInterestPaid
  unrealizedMemo: {
    investmentsUnrealizedPnlPaise: number;
    propertyUnrealizedGainPaise: number;
    totalUnrealizedPnlPaise: number;
    note: string;
  };
  taxBoundaryNote: string;
}

export interface NetWorthStatementReport {
  asOfDate: string;
  month: string;
  solvency: {
    totalAssetsPaise: number;
    creditCardLiabilitiesPaise: number;
    loanLiabilitiesPaise: number;
    totalLiabilitiesPaise: number;
    accruedTaxProvisionPaise: number;
    totalObligationsPaise: number;
    netWorthPaise: number;
    liquidRatioBps: number;
    debtToAssetRatioBps: number;
  };
  assetBreakdown: NetWorthBreakdownItem[];
  liabilityBreakdown: NetWorthBreakdownItem[];
  trajectory: NetWorthTrajectoryMetrics;
  goalsCommitment: {
    totalCount: number;
    activeCount: number;
    overdueCount: number;
    achievedCount: number;
    pausedCount: number;
    wishlistCount: number;
    activeTargetPaise: number;
    activeAllocatedPaise: number;
    activeRemainingGapPaise: number;
    activeRequiredMonthlySipPaise: number;
    overallProgressBps: number;
    wishlistTargetPaise: number;
    wishlistAllocatedPaise: number;
  };
}

export interface FinancialReportsOverview {
  generatedAt: string;
  asOfDate: string;
  month: string;
  financialYear: string;
  cashFlowStatement: CashFlowStatementReport;
  profitAndLoss: ProfitAndLossReport;
  netWorthStatement: NetWorthStatementReport;
  healthMetrics: FinancialHealthReport;
}

export interface CfoHighestInterestLoan {
  loan_id: string;
  loan_name: string;
  loan_type: LoanType;
  outstanding_paise: number;
  interest_rate_pct: number;
  interest_rate_bps: number;
  monthly_emi_paise: number;
}

export interface CfoUpcomingObligationItem {
  obligation_type: 'LOAN_EMI' | 'SUBSCRIPTION';
  source_id: string;
  title: string;
  amount_paise: number;
  due_date: string; // ISO YYYY-MM-DD
}

export interface CfoCanonicalGoalItem {
  goal_id: string;
  name: string;
  goal_type: GoalType;
  priority: GoalPriority;
  lifecycle_state: GoalLifecycleState;
  display_status: GoalStatus;
  target_amount_paise: number;
  current_allocated_paise: number;
  remaining_amount_paise: number;
  required_monthly_sip_paise: number | null;
  target_date: string;
  feasibility_status: GoalFeasibilityStatus;
  surplus_share_bps: number | null;
  tier_cumulative_sip_paise: number;
  cumulative_surplus_exceeded: boolean;
}

export interface CfoCanonicalGoalsSummary {
  total_count: number;
  active_count: number;
  overdue_count: number;
  achieved_count: number;
  paused_count: number;
  wishlist_count: number;
  active_target_paise: number;
  active_allocated_paise: number;
  active_remaining_gap_paise: number;
  active_required_monthly_sip_paise: number;
  overall_progress_bps: number;
  wishlist_target_paise: number;
  wishlist_allocated_paise: number;
  active_goals: CfoCanonicalGoalItem[];
}

export interface CfoIntelligencePayload {
  user_id: string;
  evaluated_at: string;
  as_of_date: string;
  month: string;
  balance_sheet: {
    net_worth_paise: number;
    total_assets_paise: number;
    total_liabilities_paise: number;
    liquid_cash_paise: number;
    accrued_tax_provision_paise: number;
    total_obligations_paise: number;
  };
  cash_flow: {
    monthly_gross_income_paise: number;
    monthly_living_expenses_paise: number;
    monthly_debt_emis_paise: number;
    ledger_recorded_emi_expenses_paise: number;
    deducted_incremental_emi_paise: number;
    monthly_subscriptions_paise: number;
    monthly_free_cash_flow_paise: number;
    savings_rate_pct: number | null;
    savings_rate_bps: number | null;
  };
  health_metrics: {
    emergency_fund_runway_months: number | null;
    debt_to_income_pct: number | null;
    liquid_ratio_pct: number | null;
    investment_allocation_gross_assets_pct: number | null;
    composite_score: null;
    composite_score_status: 'TBD';
  };
  asset_allocation: {
    equities_pct: number;
    real_estate_pct: number;
    bank_deposits_pct: number;
    bonds_sgb_pct: number;
    retirement_pct: number;
    gold_pct: number;
    liquid_cash_pct: number;
  };
  liabilities_summary: {
    highest_interest_loan: CfoHighestInterestLoan | null;
    total_annual_interest_burn_paise: number;
    active_loans_count: number;
    credit_card_dues_paise: number;
    weighted_average_rate_bps: number;
  };
  goals_summary: CfoCanonicalGoalsSummary;
  upcoming_obligations_30d: CfoUpcomingObligationItem[];
}




