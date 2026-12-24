import { Category, CategoryType } from '../domain/types';

export interface MerchantCategoryMappingResult {
  categoryId: string | null;
  categoryName: string | null;
}

/**
 * Deterministically maps a recognized merchant canonical name and raw transaction description
 * to an appropriate existing expense category.
 *
 * Rules:
 * - Swiggy -> Food & Dining
 * - Zomato -> Food & Dining
 * - Uber -> Transport or Transportation (matching existing category name)
 * - Flipkart:
 *   - If raw description contains grocery-context word tokens (grocery, groceries, supermarket, fresh, mart) -> Groceries
 *   - Otherwise -> Shopping (if exists, else null). NEVER Groceries.
 * - Amazon:
 *   - If raw description contains grocery-context word tokens (fresh, grocery, groceries, pantry) -> Groceries
 *   - Otherwise -> Shopping (if exists, else null). NEVER Groceries.
 * - Unknown or unmapped merchants -> null
 */
export function mapMerchantToCategory(
  merchantCanonicalName: string | null | undefined,
  rawDescription: string | null | undefined,
  categories: Category[]
): MerchantCategoryMappingResult {
  if (!merchantCanonicalName || typeof merchantCanonicalName !== 'string') {
    return { categoryId: null, categoryName: null };
  }

  // Filter only EXPENSE categories
  const expenseCategories = categories.filter(c => c.type === CategoryType.EXPENSE);
  if (expenseCategories.length === 0) {
    return { categoryId: null, categoryName: null };
  }

  const findCategory = (names: string[]): Category | undefined => {
    const lowerNames = names.map(n => n.toLowerCase());
    return expenseCategories.find(c => lowerNames.includes(c.name.toLowerCase()));
  };

  const mName = merchantCanonicalName.trim().toLowerCase();
  const rawDesc = typeof rawDescription === 'string' ? rawDescription : '';

  // 1. Swiggy -> Food & Dining
  if (mName === 'swiggy') {
    const cat = findCategory(['Food & Dining', 'Food and Dining', 'Dining']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 2. Zomato -> Food & Dining
  if (mName === 'zomato') {
    const cat = findCategory(['Food & Dining', 'Food and Dining', 'Dining']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 3. Uber -> Transport or Transportation
  if (mName === 'uber') {
    const cat = findCategory(['Transport', 'Transportation']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 4. Flipkart
  if (mName === 'flipkart') {
    // Check grocery context with word boundaries
    const hasGroceryContext = /\b(grocery|groceries|supermarket|fresh|mart)\b/i.test(rawDesc);
    if (hasGroceryContext) {
      const cat = findCategory(['Groceries', 'Grocery']);
      return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
    }
    // Generic Flipkart -> Shopping (strictly NOT Groceries)
    const cat = findCategory(['Shopping']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 5. Amazon
  if (mName === 'amazon') {
    // Check grocery context with word boundaries
    const hasGroceryContext = /\b(fresh|grocery|groceries|pantry)\b/i.test(rawDesc);
    if (hasGroceryContext) {
      const cat = findCategory(['Groceries', 'Grocery']);
      return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
    }
    // Generic Amazon -> Shopping (strictly NOT Groceries)
    const cat = findCategory(['Shopping']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 6. Food & Dining brands
  if (mName === 'dominos' || mName === "mcdonald's" || mName === 'mcdonalds' || mName === 'starbucks') {
    const cat = findCategory(['Food & Dining', 'Food and Dining', 'Dining']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 7. Groceries brands
  if (mName === 'blinkit' || mName === 'zepto' || mName === 'bigbasket' || mName === 'dmart') {
    const cat = findCategory(['Groceries', 'Grocery']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 8. Digital Entertainment / Subscriptions
  if (
    mName === 'netflix' ||
    mName === 'spotify' ||
    mName === 'youtube' ||
    mName === 'hotstar' ||
    mName === 'prime video'
  ) {
    const cat = findCategory(['Entertainment', 'Subscriptions']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // 9. Utilities & Telecom
  if (mName === 'jio' || mName === 'airtel' || mName === 'bescom' || mName === 'google one') {
    const cat = findCategory(['Utilities', 'Bills', 'Digital Services']);
    return cat ? { categoryId: cat.id, categoryName: cat.name } : { categoryId: null, categoryName: null };
  }

  // Fallback / Unknown merchant
  return { categoryId: null, categoryName: null };
}
