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



