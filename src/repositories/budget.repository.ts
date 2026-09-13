import { Budget } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface IBudgetRepository {
  create(data: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>): Budget;
  findById(id: string): Budget | undefined;
  findByCategoryAndMonth(categoryId: string, month: string): Budget | undefined;
  findAll(): Budget[];
  findByMonth(month: string): Budget[];
  update(id: string, updates: { amountPaise?: number; month?: string; categoryId?: string }): Budget;
  delete(id: string): boolean;
  clear(): void;
}

export class InMemoryBudgetRepository implements IBudgetRepository {
  private budgets: Map<string, Budget> = new Map();
  private idCounter = 1;

  create(data: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>): Budget {
    if (!data.categoryId || data.categoryId.trim() === '') {
      throw new ValidationError('Category ID is required for budget.');
    }
    if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
      throw new ValidationError('Budget amount must be a strictly positive integer in paise.');
    }
    if (!data.month || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(data.month)) {
      throw new ValidationError('Budget month must be in YYYY-MM format.');
    }

    const existing = this.findByCategoryAndMonth(data.categoryId, data.month);
    if (existing) {
      throw new ValidationError(`A budget for this category and month (${data.month}) already exists.`);
    }

    const now = new Date().toISOString();
    const id = `bdg_${this.idCounter++}`;
    const budget: Budget = {
      id,
      categoryId: data.categoryId,
      amountPaise: data.amountPaise,
      month: data.month,
      createdAt: now,
      updatedAt: now
    };

    this.budgets.set(id, budget);
    return { ...budget };
  }

  findById(id: string): Budget | undefined {
    const b = this.budgets.get(id);
    return b ? { ...b } : undefined;
  }

  findByCategoryAndMonth(categoryId: string, month: string): Budget | undefined {
    for (const b of this.budgets.values()) {
      if (b.categoryId === categoryId && b.month === month) {
        return { ...b };
      }
    }
    return undefined;
  }

  findAll(): Budget[] {
    return Array.from(this.budgets.values()).map(b => ({ ...b }));
  }

  findByMonth(month: string): Budget[] {
    return Array.from(this.budgets.values())
      .filter(b => b.month === month)
      .map(b => ({ ...b }));
  }

  update(id: string, updates: { amountPaise?: number; month?: string; categoryId?: string }): Budget {
    const budget = this.budgets.get(id);
    if (!budget) {
      throw new NotFoundError(`Budget not found: ${id}`);
    }

    const targetCategoryId = updates.categoryId !== undefined ? updates.categoryId.trim() : budget.categoryId;
    const targetMonth = updates.month !== undefined ? updates.month.trim() : budget.month;

    if (updates.categoryId !== undefined && !targetCategoryId) {
      throw new ValidationError('Category ID cannot be empty.');
    }

    if (updates.amountPaise !== undefined) {
      if (!Number.isInteger(updates.amountPaise) || updates.amountPaise <= 0) {
        throw new ValidationError('Budget amount must be a strictly positive integer in paise.');
      }
      budget.amountPaise = updates.amountPaise;
    }

    if (updates.month !== undefined) {
      if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(targetMonth)) {
        throw new ValidationError('Budget month must be in YYYY-MM format.');
      }
    }

    if (targetCategoryId !== budget.categoryId || targetMonth !== budget.month) {
      const existing = this.findByCategoryAndMonth(targetCategoryId, targetMonth);
      if (existing && existing.id !== id) {
        throw new ValidationError(`A budget for this category and month (${targetMonth}) already exists.`);
      }
    }

    budget.categoryId = targetCategoryId;
    budget.month = targetMonth;
    budget.updatedAt = new Date().toISOString();
    this.budgets.set(id, budget);
    return { ...budget };
  }

  delete(id: string): boolean {
    return this.budgets.delete(id);
  }

  clear(): void {
    this.budgets.clear();
    this.idCounter = 1;
  }
}
