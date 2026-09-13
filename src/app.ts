import express, { Request, Response } from 'express';
import path from 'path';
import { LedgerService } from './services/ledger.service';
import { InMemoryAccountRepository } from './repositories/account.repository';
import { InMemoryCategoryRepository } from './repositories/category.repository';
import { InMemoryTransactionRepository } from './repositories/transaction.repository';
import { InMemoryBudgetRepository } from './repositories/budget.repository';
import {
  ValidationError,
  NotFoundError,
  InsufficientFundsError,
  BudgetCapacityExceededError
} from './domain/errors';
import { AccountType, TransactionType } from './domain/types';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  const accountRepo = new InMemoryAccountRepository();
  const categoryRepo = new InMemoryCategoryRepository();
  const transactionRepo = new InMemoryTransactionRepository();
  const budgetRepo = new InMemoryBudgetRepository();
  const ledgerService = new LedgerService(accountRepo, categoryRepo, transactionRepo, budgetRepo);

  // Seed standard dev accounts
  accountRepo.create({ name: 'HDFC Savings', type: AccountType.SAVINGS, balancePaise: 0, currency: 'INR' });
  accountRepo.create({ name: 'Cash Wallet', type: AccountType.CASH_WALLET, balancePaise: 0, currency: 'INR' });

  // 1. Accounts API
  app.get('/api/accounts', (req: Request, res: Response) => {
    res.json(ledgerService.getAccounts());
  });

  app.get('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      const account = ledgerService.getAccountById(req.params.id as string);
      res.json(account);
    } catch (err: any) {
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/accounts', (req: Request, res: Response) => {
    try {
      const account = ledgerService.createAccount(req.body);
      res.status(201).json(account);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateAccount(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteAccount(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 2. Categories API
  app.get('/api/categories', (req: Request, res: Response) => {
    res.json(ledgerService.getCategories());
  });

  app.post('/api/categories', (req: Request, res: Response) => {
    try {
      const category = ledgerService.createCategory(req.body);
      res.status(201).json(category);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/categories/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateCategory(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/categories/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteCategory(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 3. Transactions API
  app.get('/api/transactions', (req: Request, res: Response) => {
    const accountId = req.query.accountId as string | undefined;
    res.json(ledgerService.getTransactions(accountId));
  });

  app.post('/api/transactions', (req: Request, res: Response) => {
    try {
      const tx = ledgerService.recordTransaction(req.body);
      res.status(201).json(tx);
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/transactions/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateTransaction(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/transactions/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteTransaction(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 4. Cash Flow Summary API (Milestone 2)
  app.get('/api/cash-flow', (req: Request, res: Response) => {
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    res.json(ledgerService.getCashFlowSummary(startDate, endDate));
  });

  // 5. Category Summary API (Milestone 2)
  app.get('/api/category-summary', (req: Request, res: Response) => {
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    res.json(ledgerService.getCategorySummary(startDate, endDate));
  });

  // 6. Budgets API (Milestone 2 & Affordability Rules)
  app.get('/api/budgets/capacity', (req: Request, res: Response) => {
    const month = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    res.json(ledgerService.getBudgetCapacity(month));
  });

  app.get('/api/budgets', (req: Request, res: Response) => {
    const month = req.query.month as string | undefined;
    if (month && req.query.progress === 'true') {
      return res.json(ledgerService.getBudgetProgress(month));
    }
    res.json(ledgerService.getBudgets(month));
  });

  app.post('/api/budgets', (req: Request, res: Response) => {
    try {
      const budget = ledgerService.createBudget(req.body);
      res.status(201).json(budget);
    } catch (err: any) {
      if (err instanceof BudgetCapacityExceededError) {
        return res.status(400).json({
          error: err.message,
          code: err.code,
          reason: err.reason,
          reasons: err.reasons,
          monthlyIncomePaise: err.monthlyIncomePaise,
          availableCashPaise: err.availableCashPaise,
          existingBudgetedPaise: err.existingBudgetedPaise,
          proposedBudgetPaise: err.proposedBudgetPaise,
          totalPlannedBudgetPaise: err.totalPlannedBudgetPaise,
          maximumAllowedPaise: err.maximumAllowedPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/budgets/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateBudget(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof BudgetCapacityExceededError) {
        return res.status(400).json({
          error: err.message,
          code: err.code,
          reason: err.reason,
          reasons: err.reasons,
          monthlyIncomePaise: err.monthlyIncomePaise,
          availableCashPaise: err.availableCashPaise,
          existingBudgetedPaise: err.existingBudgetedPaise,
          proposedBudgetPaise: err.proposedBudgetPaise,
          totalPlannedBudgetPaise: err.totalPlannedBudgetPaise,
          maximumAllowedPaise: err.maximumAllowedPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/budgets/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteBudget(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Health check
  app.get('/api/health', (req: Request, res: Response) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
  });

  return { app, ledgerService, accountRepo, categoryRepo, transactionRepo, budgetRepo };
}
