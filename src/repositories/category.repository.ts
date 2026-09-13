import { Category, CategoryType } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface ICategoryRepository {
  create(category: Omit<Category, 'id' | 'createdAt'>): Category;
  findById(id: string): Category | undefined;
  findAll(): Category[];
  clear(): void;
  seedDefaults(): void;
}

export class InMemoryCategoryRepository implements ICategoryRepository {
  private categories: Map<string, Category> = new Map();
  private idCounter = 1;

  constructor() {
    this.seedDefaults();
  }

  create(data: Omit<Category, 'id' | 'createdAt'>): Category {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Category name is required.');
    }
    if (!Object.values(CategoryType).includes(data.type)) {
      throw new ValidationError(`Invalid category type: ${data.type}`);
    }

    const id = `cat_${this.idCounter++}`;
    const category: Category = {
      id,
      name: data.name.trim(),
      type: data.type,
      createdAt: new Date().toISOString()
    };

    this.categories.set(id, category);
    return { ...category };
  }

  findById(id: string): Category | undefined {
    const cat = this.categories.get(id);
    return cat ? { ...cat } : undefined;
  }

  findAll(): Category[] {
    return Array.from(this.categories.values()).map(cat => ({ ...cat }));
  }

  clear(): void {
    this.categories.clear();
    this.idCounter = 1;
  }

  seedDefaults(): void {
    this.clear();
    const defaults: Array<{ name: string; type: CategoryType }> = [
      { name: 'Salary', type: CategoryType.INCOME },
      { name: 'Freelance', type: CategoryType.INCOME },
      { name: 'Business', type: CategoryType.INCOME },
      { name: 'Interest', type: CategoryType.INCOME },
      { name: 'Other Income', type: CategoryType.INCOME },
      { name: 'Rent', type: CategoryType.EXPENSE },
      { name: 'Food & Dining', type: CategoryType.EXPENSE },
      { name: 'Groceries', type: CategoryType.EXPENSE },
      { name: 'Utilities', type: CategoryType.EXPENSE },
      { name: 'Transport', type: CategoryType.EXPENSE },
      { name: 'Shopping', type: CategoryType.EXPENSE },
      { name: 'Healthcare', type: CategoryType.EXPENSE },
      { name: 'Entertainment', type: CategoryType.EXPENSE },
      { name: 'Other Expense', type: CategoryType.EXPENSE }
    ];

    for (const item of defaults) {
      this.create(item);
    }
  }
}
