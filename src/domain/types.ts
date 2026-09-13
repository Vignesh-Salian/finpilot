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
  createdAt: string;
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
