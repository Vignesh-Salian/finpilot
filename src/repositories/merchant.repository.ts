import { Merchant } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';
import { normalizeMerchantName, normalizeKey } from '../services/merchant-normalizer';
import { IMerchantLogoResolver, LocalMerchantLogoResolver } from '../services/merchant-logo-resolver';
import { assertSafeLogoUrl } from '../services/url-validation';

export interface IMerchantRepository {
  create(data: { canonicalName: string; aliases?: string[]; logoKey?: string; logoUrl?: string }): Merchant;
  findById(id: string): Merchant | undefined;
  findByNormalizedKey(normalizedKey: string): Merchant | undefined;
  findAll(): Merchant[];
  update(id: string, updates: { canonicalName?: string; aliases?: string[]; logoKey?: string; logoUrl?: string }): Merchant;
  delete(id: string): boolean;
  clear(): void;
  seedDefaults(): void;
  seedExtendedCatalog?(): void;
}

export class InMemoryMerchantRepository implements IMerchantRepository {
  private merchants: Map<string, Merchant> = new Map();
  private idCounter = 1;
  private logoResolver: IMerchantLogoResolver;

  constructor(logoResolver?: IMerchantLogoResolver) {
    this.logoResolver = logoResolver || new LocalMerchantLogoResolver();
    this.seedDefaults();
  }

  create(data: { canonicalName: string; aliases?: string[]; logoKey?: string; logoUrl?: string }): Merchant {
    if (!data.canonicalName || data.canonicalName.trim() === '') {
      throw new ValidationError('Merchant canonical name is required.');
    }

    const trimmedName = data.canonicalName.trim();
    const normalizedKey = normalizeMerchantName(trimmedName);

    if (!normalizedKey) {
      throw new ValidationError('Merchant canonical name must contain valid alphanumeric characters.');
    }

    // Check for duplicate canonical name / normalized key
    const existing = this.findByNormalizedKey(normalizedKey);
    if (existing) {
      throw new ValidationError(`Merchant with canonical name '${trimmedName}' already exists.`);
    }

    // Clean and validate aliases if provided
    let cleanedAliases: string[] | undefined;
    if (data.aliases) {
      if (!Array.isArray(data.aliases)) {
        throw new ValidationError('Merchant aliases must be an array of strings.');
      }
      cleanedAliases = [];
      for (const a of data.aliases) {
        if (typeof a !== 'string' || a.trim() === '') continue;
        const normAlias = normalizeKey(a);
        if (!normAlias) continue;

        // Check if alias collides with another merchant's key
        for (const m of this.merchants.values()) {
          if (m.normalizedKey === normAlias) {
            throw new ValidationError(`Alias '${a}' collides with existing merchant '${m.canonicalName}'.`);
          }
        }
        cleanedAliases.push(a.trim());
      }
    }

    const validatedLogoUrl =
      data.logoUrl !== undefined && data.logoUrl !== ''
        ? assertSafeLogoUrl(data.logoUrl, 'logoUrl')
        : undefined;

    const resolvedLogo = (!data.logoKey || !validatedLogoUrl)
      ? this.logoResolver.resolve({ canonicalName: trimmedName, logoKey: data.logoKey, logoUrl: validatedLogoUrl })
      : null;

    const now = new Date().toISOString();
    const id = `merch_${this.idCounter++}`;
    const merchant: Merchant = {
      id,
      canonicalName: trimmedName,
      normalizedKey,
      aliases: cleanedAliases && cleanedAliases.length > 0 ? cleanedAliases : undefined,
      logoKey: data.logoKey ? data.logoKey.trim() : (resolvedLogo?.logoKey || undefined),
      logoUrl: validatedLogoUrl ?? (resolvedLogo?.logoUrl || undefined),
      createdAt: now,
      updatedAt: now
    };

    this.merchants.set(id, merchant);
    return { ...merchant, aliases: merchant.aliases ? [...merchant.aliases] : undefined };
  }

  findById(id: string): Merchant | undefined {
    const m = this.merchants.get(id);
    return m ? { ...m, aliases: m.aliases ? [...m.aliases] : undefined } : undefined;
  }

  findByNormalizedKey(normalizedKey: string): Merchant | undefined {
    for (const m of this.merchants.values()) {
      if (m.normalizedKey === normalizedKey) {
        return { ...m, aliases: m.aliases ? [...m.aliases] : undefined };
      }
    }
    return undefined;
  }

  findAll(): Merchant[] {
    return Array.from(this.merchants.values()).map(m => ({
      ...m,
      aliases: m.aliases ? [...m.aliases] : undefined
    }));
  }

  update(id: string, updates: { canonicalName?: string; aliases?: string[]; logoKey?: string; logoUrl?: string }): Merchant {
    const existing = this.merchants.get(id);
    if (!existing) {
      throw new NotFoundError(`Merchant not found: ${id}`);
    }

    let newCanonical = existing.canonicalName;
    let newKey = existing.normalizedKey;

    if (updates.canonicalName !== undefined) {
      if (!updates.canonicalName || updates.canonicalName.trim() === '') {
        throw new ValidationError('Merchant canonical name cannot be empty.');
      }
      newCanonical = updates.canonicalName.trim();
      newKey = normalizeMerchantName(newCanonical);

      // Check uniqueness against other merchants
      for (const m of this.merchants.values()) {
        if (m.id !== id && m.normalizedKey === newKey) {
          throw new ValidationError(`Merchant with canonical name '${newCanonical}' already exists.`);
        }
      }
    }

    let newAliases = existing.aliases ? [...existing.aliases] : undefined;
    if (updates.aliases !== undefined) {
      if (!Array.isArray(updates.aliases)) {
        throw new ValidationError('Merchant aliases must be an array of strings.');
      }
      const cleaned: string[] = [];
      for (const a of updates.aliases) {
        if (typeof a !== 'string' || a.trim() === '') continue;
        const normAlias = normalizeKey(a) || normalizeMerchantName(a);
        if (!normAlias) continue;

        // Check if alias collides with another merchant's key or aliases
        for (const m of this.merchants.values()) {
          if (m.id !== id && (m.normalizedKey === normAlias || normalizeKey(m.canonicalName) === normAlias)) {
            throw new ValidationError(`Alias '${a}' collides with existing merchant '${m.canonicalName}'.`);
          }
          if (m.id !== id && m.aliases) {
            for (const otherAlias of m.aliases) {
              if (normalizeKey(otherAlias) === normAlias || normalizeMerchantName(otherAlias) === normAlias) {
                throw new ValidationError(`Alias '${a}' collides with existing merchant alias '${otherAlias}'.`);
              }
            }
          }
        }
        cleaned.push(a.trim());
      }
      newAliases = cleaned.length > 0 ? cleaned : undefined;
    }

    const newLogoUrl =
      updates.logoUrl !== undefined
        ? (updates.logoUrl ? assertSafeLogoUrl(updates.logoUrl, 'logoUrl') : undefined)
        : existing.logoUrl;

    const updated: Merchant = {
      ...existing,
      canonicalName: newCanonical,
      normalizedKey: newKey,
      aliases: newAliases && newAliases.length > 0 ? newAliases : undefined,
      logoKey: updates.logoKey !== undefined ? (updates.logoKey ? updates.logoKey.trim() : undefined) : existing.logoKey,
      logoUrl: newLogoUrl,
      updatedAt: new Date().toISOString()
    };

    this.merchants.set(id, updated);
    return { ...updated, aliases: updated.aliases ? [...updated.aliases] : undefined };
  }

  delete(id: string): boolean {
    return this.merchants.delete(id);
  }

  clear(): void {
    this.merchants.clear();
    this.idCounter = 1;
  }

  seedDefaults(): void {
    this.merchants.clear();
    this.idCounter = 1;

    const defaults = [
      { canonicalName: 'Swiggy', aliases: ['swiggy instamart', 'swigy'], logoKey: 'swiggy', logoUrl: '/assets/merchants/swiggy.svg' },
      { canonicalName: 'Amazon', aliases: ['amzn', 'amzn mktp', 'amazon pay'], logoKey: 'amazon', logoUrl: '/assets/merchants/amazon.svg' },
      { canonicalName: 'Uber', aliases: ['uber trip', 'uber india'], logoKey: 'uber', logoUrl: '/assets/merchants/uber.svg' },
      { canonicalName: 'Zomato', aliases: ['zomato order', 'zomoto'], logoKey: 'zomato', logoUrl: '/assets/merchants/zomato.svg' },
      { canonicalName: 'Flipkart', aliases: ['flipkart order', 'flipkart internet'], logoKey: 'flipkart', logoUrl: '/assets/merchants/flipkart.svg' }
    ];

    for (const d of defaults) {
      this.create(d);
    }
  }

  /**
   * Seeds additional canonical Indian & global merchants for live recognition & autocomplete,
   * automatically resolving Logo.dev CDN URLs via the configured IMerchantLogoResolver.
   */
  seedExtendedCatalog(): void {
    const extended: Array<{ canonicalName: string; aliases: string[] }> = [
      // Food & Dining
      { canonicalName: 'Dominos', aliases: ["domino's", 'dominos pizza'] },
      { canonicalName: "McDonald's", aliases: ['mcdonalds', 'mcd'] },
      { canonicalName: 'Starbucks', aliases: ['starbucks india', 'tata starbucks'] },
      // Groceries
      { canonicalName: 'Blinkit', aliases: ['blinkt', 'grofers', 'blinkit grocery'] },
      { canonicalName: 'Zepto', aliases: ['zeptonow', 'zepto now'] },
      { canonicalName: 'BigBasket', aliases: ['big basket', 'bbdaily'] },
      { canonicalName: 'DMart', aliases: ['d mart', 'dmart ready'] },
      // Subscriptions & Digital
      { canonicalName: 'Netflix', aliases: ['netflix.com', 'nflx', 'netflx'] },
      { canonicalName: 'Spotify', aliases: ['spotify india', 'spotfy'] },
      { canonicalName: 'Google One', aliases: ['google storage', 'g.co/helppay'] },
      { canonicalName: 'YouTube', aliases: ['youtube premium', 'yt premium'] },
      { canonicalName: 'Hotstar', aliases: ['disney hotstar', 'jiohotstar'] },
      { canonicalName: 'Prime Video', aliases: ['amazon prime', 'amazon prime video'] },
      { canonicalName: 'Jio', aliases: ['jio recharge', 'reliance jio', 'jiofiber'] },
      { canonicalName: 'Airtel', aliases: ['airtel recharge', 'bharti airtel'] },
      // Investments & Utilities
      { canonicalName: 'Zerodha', aliases: ['zerodha broking', 'kite zerodha', 'coin zerodha'] },
      { canonicalName: 'HDFC Mutual Fund', aliases: ['hdfc mf', 'hdfc amc'] },
      { canonicalName: 'BESCOM', aliases: ['bescom electricity', 'bescom bangalore'] }
    ];

    for (const item of extended) {
      const normKey = normalizeMerchantName(item.canonicalName);
      if (this.findByNormalizedKey(normKey)) {
        continue;
      }
      this.create(item);
    }
  }
}
