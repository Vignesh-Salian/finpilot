import { Category, CategoryType } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';

export interface ICategoryRepository {
  create(category: Omit<Category, 'id' | 'createdAt'>): Category;
  findById(id: string): Category | undefined;
  findAll(): Category[];
  updateParent?(id: string, parentId?: string): Category;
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

    if (data.parentId) {
      const parent = this.findById(data.parentId);
      if (!parent) {
        throw new NotFoundError(`Parent category not found: ${data.parentId}`);
      }
      if (parent.type !== data.type) {
        throw new ValidationError(
          `Parent category type mismatch: parent '${parent.name}' is ${parent.type}, child is ${data.type}.`
        );
      }

      // Detect cycles in ancestry
      let currId: string | undefined = data.parentId;
      const visited = new Set<string>();
      while (currId) {
        if (visited.has(currId)) {
          throw new ValidationError('Cycle detected in category hierarchy.');
        }
        visited.add(currId);
        const p = this.findById(currId);
        currId = p?.parentId;
      }
    }

    const id = `cat_${this.idCounter++}`;
    const category: Category = {
      id,
      name: data.name.trim(),
      type: data.type,
      parentId: data.parentId,
      createdAt: new Date().toISOString()
    };

    this.categories.set(id, category);
    return { ...category };
  }

  findById(id: string): Category | undefined {
    const cat = this.categories.get(id);
    return cat ? { ...cat } : undefined;
  }

  updateParent(id: string, parentId?: string): Category {
    const cat = this.categories.get(id);
    if (!cat) {
      throw new NotFoundError(`Category not found: ${id}`);
    }

    if (parentId) {
      if (parentId === id) {
        throw new ValidationError('Category cannot be its own parent.');
      }
      const parent = this.findById(parentId);
      if (!parent) {
        throw new NotFoundError(`Parent category not found: ${parentId}`);
      }
      if (parent.type !== cat.type) {
        throw new ValidationError(
          `Parent category type mismatch: parent '${parent.name}' is ${parent.type}, child is ${cat.type}.`
        );
      }

      // Detect cycle: traverse up from parentId
      let currId: string | undefined = parentId;
      const visited = new Set<string>();
      while (currId) {
        if (currId === id || visited.has(currId)) {
          throw new ValidationError('Cycle detected in category hierarchy.');
        }
        visited.add(currId);
        const p = this.findById(currId);
        currId = p?.parentId;
      }
    }

    const updated: Category = {
      ...cat,
      parentId
    };
    this.categories.set(id, updated);
    return { ...updated };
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
