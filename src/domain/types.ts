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
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
