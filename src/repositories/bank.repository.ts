import { Bank } from '../domain/types';
import { ValidationError, NotFoundError } from '../domain/errors';
import { normalizeBankName } from '../services/bank-normalizer';
import { IBankLogoResolver, CompositeBankLogoResolver } from '../services/bank-logo-resolver';
import { assertSafeLogoUrl } from '../services/url-validation';
import {
  DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL,
  GLOBAL_BANK_CATALOG,
  buildGlobalBankLogoUrl
} from '../services/global-bank-catalog';

export interface IBankRepository {
  create(data: { canonicalName: string; aliases?: string[]; domain?: string; logoKey?: string; logoUrl?: string }): Bank;
  findById(id: string): Bank | undefined;
  findByNormalizedKey(normalizedKey: string): Bank | undefined;
  findAll(): Bank[];
  update(id: string, updates: { canonicalName?: string; aliases?: string[]; domain?: string; logoKey?: string; logoUrl?: string }): Bank;
  delete(id: string): boolean;
  clear(): void;
  seedDefaults(): void;
  seedGlobalCatalog?(baseUrl?: string): void;
}

export class InMemoryBankRepository implements IBankRepository {
  private banks: Map<string, Bank> = new Map();
  private idCounter = 1;
  private logoResolver: IBankLogoResolver;

  constructor(logoResolver?: IBankLogoResolver) {
    this.logoResolver = logoResolver || new CompositeBankLogoResolver();
    this.seedDefaults();
  }

  create(data: { canonicalName: string; aliases?: string[]; domain?: string; logoKey?: string; logoUrl?: string }): Bank {
    if (!data.canonicalName || data.canonicalName.trim() === '') {
      throw new ValidationError('Bank canonical name is required.');
    }

    const trimmedName = data.canonicalName.trim();
    const normalizedKey = normalizeBankName(trimmedName);

    if (!normalizedKey) {
      throw new ValidationError('Bank canonical name must contain valid alphanumeric characters.');
    }

    // Check duplicate
    const existing = this.findByNormalizedKey(normalizedKey);
    if (existing) {
      throw new ValidationError(`Bank with canonical name '${trimmedName}' already exists.`);
    }

    // Validate and normalize aliases
    let cleanedAliases: string[] | undefined;
    if (data.aliases) {
      if (!Array.isArray(data.aliases)) {
        throw new ValidationError('Bank aliases must be an array of strings.');
      }
      cleanedAliases = [];
      for (const a of data.aliases) {
        if (typeof a !== 'string' || a.trim() === '') continue;
        const normAlias = normalizeBankName(a);
        if (!normAlias) continue;

        // Check alias collision
        for (const b of this.banks.values()) {
          if (b.normalizedKey === normAlias) {
            throw new ValidationError(`Alias '${a}' collides with existing bank '${b.canonicalName}'.`);
          }
        }
        cleanedAliases.push(a.trim());
      }
    }

    const cleanDomain = data.domain ? data.domain.trim().toLowerCase() : undefined;
    const validatedLogoUrl =
      data.logoUrl !== undefined && data.logoUrl !== ''
        ? assertSafeLogoUrl(data.logoUrl, 'logoUrl')
        : undefined;

    const resolvedLogo = (!data.logoKey || !validatedLogoUrl)
      ? this.logoResolver.resolve({ canonicalName: trimmedName, logoKey: data.logoKey, logoUrl: validatedLogoUrl, domain: cleanDomain })
      : null;

    const now = new Date().toISOString();
    const id = `bank_${this.idCounter++}`;
    const bank: Bank = {
      id,
      canonicalName: trimmedName,
      normalizedKey,
      aliases: cleanedAliases && cleanedAliases.length > 0 ? cleanedAliases : undefined,
      domain: cleanDomain,
      logoKey: data.logoKey ? data.logoKey.trim() : (resolvedLogo?.logoKey || undefined),
      logoUrl: validatedLogoUrl ?? (resolvedLogo?.logoUrl || undefined),
      createdAt: now,
      updatedAt: now
    };

    this.banks.set(id, bank);
    return { ...bank, aliases: bank.aliases ? [...bank.aliases] : undefined };
  }

  findById(id: string): Bank | undefined {
    const b = this.banks.get(id);
    return b ? { ...b, aliases: b.aliases ? [...b.aliases] : undefined } : undefined;
  }

  findByNormalizedKey(normalizedKey: string): Bank | undefined {
    for (const b of this.banks.values()) {
      if (b.normalizedKey === normalizedKey) {
        return { ...b, aliases: b.aliases ? [...b.aliases] : undefined };
      }
    }
    return undefined;
  }

  findAll(): Bank[] {
    return Array.from(this.banks.values()).map(b => ({
      ...b,
      aliases: b.aliases ? [...b.aliases] : undefined
    }));
  }

  update(id: string, updates: { canonicalName?: string; aliases?: string[]; domain?: string; logoKey?: string; logoUrl?: string }): Bank {
    const existing = this.banks.get(id);
    if (!existing) {
      throw new NotFoundError(`Bank not found: ${id}`);
    }

    let newCanonical = existing.canonicalName;
    let newKey = existing.normalizedKey;

    if (updates.canonicalName !== undefined) {
      if (!updates.canonicalName || updates.canonicalName.trim() === '') {
        throw new ValidationError('Bank canonical name cannot be empty.');
      }
      newCanonical = updates.canonicalName.trim();
      newKey = normalizeBankName(newCanonical);

      // Check uniqueness against other banks
      for (const b of this.banks.values()) {
        if (b.id !== id && b.normalizedKey === newKey) {
          throw new ValidationError(`Bank with canonical name '${newCanonical}' already exists.`);
        }
      }
    }

    let newAliases = existing.aliases ? [...existing.aliases] : undefined;
    if (updates.aliases !== undefined) {
      if (!Array.isArray(updates.aliases)) {
        throw new ValidationError('Bank aliases must be an array of strings.');
      }
      const cleaned: string[] = [];
      for (const a of updates.aliases) {
        if (typeof a !== 'string' || a.trim() === '') continue;
        const normAlias = normalizeBankName(a);
        if (!normAlias) continue;

        for (const b of this.banks.values()) {
          if (b.id !== id && b.normalizedKey === normAlias) {
            throw new ValidationError(`Alias '${a}' collides with existing bank '${b.canonicalName}'.`);
          }
          if (b.id !== id && b.aliases) {
            for (const otherAlias of b.aliases) {
              if (normalizeBankName(otherAlias) === normAlias) {
                throw new ValidationError(`Alias '${a}' collides with existing bank alias '${otherAlias}'.`);
              }
            }
          }
        }
        cleaned.push(a.trim());
      }
      newAliases = cleaned.length > 0 ? cleaned : undefined;
    }

    const newDomain = updates.domain !== undefined ? (updates.domain ? updates.domain.trim().toLowerCase() : undefined) : existing.domain;
    const newLogoUrl =
      updates.logoUrl !== undefined
        ? (updates.logoUrl ? assertSafeLogoUrl(updates.logoUrl, 'logoUrl') : undefined)
        : existing.logoUrl;

    const updated: Bank = {
      ...existing,
      canonicalName: newCanonical,
      normalizedKey: newKey,
      aliases: newAliases && newAliases.length > 0 ? newAliases : undefined,
      domain: newDomain,
      logoKey: updates.logoKey !== undefined ? (updates.logoKey ? updates.logoKey.trim() : undefined) : existing.logoKey,
      logoUrl: newLogoUrl,
      updatedAt: new Date().toISOString()
    };

    this.banks.set(id, updated);
    return { ...updated, aliases: updated.aliases ? [...updated.aliases] : undefined };
  }

  delete(id: string): boolean {
    return this.banks.delete(id);
  }

  clear(): void {
    this.banks.clear();
    this.idCounter = 1;
  }

  seedDefaults(): void {
    this.banks.clear();
    this.idCounter = 1;

    const defaults = [
      { canonicalName: 'HDFC Bank', aliases: ['hdfc', 'hdfc bank'], domain: 'hdfcbank.com', logoKey: 'hdfc', logoUrl: '/assets/banks/hdfc.svg' },
      { canonicalName: 'ICICI Bank', aliases: ['icici', 'icici bank'], domain: 'icicibank.com', logoKey: 'icici', logoUrl: '/assets/banks/icici.svg' },
      { canonicalName: 'State Bank of India', aliases: ['sbi', 'state bank of india', 'state bank'], domain: 'sbi.co.in', logoKey: 'sbi', logoUrl: '/assets/banks/sbi.svg' },
      { canonicalName: 'Axis Bank', aliases: ['axis', 'axis bank'], domain: 'axisbank.com', logoKey: 'axis', logoUrl: '/assets/banks/axis.svg' },
      { canonicalName: 'Kotak Mahindra Bank', aliases: ['kotak', 'kotak bank', 'kotak mahindra'], domain: 'kotak.com', logoKey: 'kotak', logoUrl: '/assets/banks/kotak.svg' }
    ];

    for (const d of defaults) {
      this.create(d);
    }
  }

  /**
   * Seeds all remaining verified Indian & International banks from auraveni/global-bank-logos
   * using jsDelivr CDN SVG URLs without overwriting already-seeded banks.
   */
  seedGlobalCatalog(baseUrl: string = DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL): void {
    for (const entry of GLOBAL_BANK_CATALOG) {
      const normKey = normalizeBankName(entry.canonicalName);
      if (this.findByNormalizedKey(normKey)) {
        continue;
      }
      this.create({
        canonicalName: entry.canonicalName,
        aliases: entry.aliases,
        domain: entry.domain,
        logoKey: entry.slug,
        logoUrl: buildGlobalBankLogoUrl(entry, baseUrl)
      });
    }
  }
}
