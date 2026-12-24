import { Bank } from '../domain/types';
import {
  DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL,
  buildGlobalBankLogoUrl,
  findGlobalBankCatalogEntry
} from './global-bank-catalog';

export interface BankLogoInfo {
  logoKey: string;
  logoUrl: string;
}

export type BankLogoResolvable = Pick<Bank, 'canonicalName'> & Partial<Pick<Bank, 'logoKey' | 'logoUrl' | 'domain'>>;

export interface IBankLogoResolver {
  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null;
}

/**
 * Deterministic local bank logo resolver.
 *
 * Checks explicit logo properties or known local static SVGs.
 * Returns null if not locally cached, allowing subsequent resolvers to attempt resolution.
 */
export class LocalBankLogoResolver implements IBankLogoResolver {
  private static readonly KNOWN_LOGOS: Record<string, BankLogoInfo> = {
    hdfc: { logoKey: 'hdfc', logoUrl: '/assets/banks/hdfc.svg' },
    'hdfc bank': { logoKey: 'hdfc', logoUrl: '/assets/banks/hdfc.svg' },
    icici: { logoKey: 'icici', logoUrl: '/assets/banks/icici.svg' },
    'icici bank': { logoKey: 'icici', logoUrl: '/assets/banks/icici.svg' },
    sbi: { logoKey: 'sbi', logoUrl: '/assets/banks/sbi.svg' },
    'state bank of india': { logoKey: 'sbi', logoUrl: '/assets/banks/sbi.svg' },
    axis: { logoKey: 'axis', logoUrl: '/assets/banks/axis.svg' },
    'axis bank': { logoKey: 'axis', logoUrl: '/assets/banks/axis.svg' },
    kotak: { logoKey: 'kotak', logoUrl: '/assets/banks/kotak.svg' },
    'kotak bank': { logoKey: 'kotak', logoUrl: '/assets/banks/kotak.svg' },
    'kotak mahindra bank': { logoKey: 'kotak', logoUrl: '/assets/banks/kotak.svg' }
  };

  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    if (!bank || !bank.canonicalName) {
      return null;
    }

    // 1. If bank already has explicit logo properties populated, use them
    if (bank.logoUrl && bank.logoKey) {
      return {
        logoKey: bank.logoKey,
        logoUrl: bank.logoUrl
      };
    }

    // 2. Deterministic lookup by canonical name or logoKey
    const lookupKey = (bank.logoKey || bank.canonicalName).trim().toLowerCase();
    const known = LocalBankLogoResolver.KNOWN_LOGOS[lookupKey];
    if (known) {
      return { ...known };
    }

    return null;
  }
}

export interface ExternalProviderConfig {
  providerUrlTemplate?: string; // e.g. 'https://unavatar.io/{domain}'
  apiKey?: string;
  proxyUrlPath?: string; // e.g. '/api/banks/logo-proxy' when apiKey is present
  enabled?: boolean;
}

/**
 * Domain-based external bank logo provider resolver.
 *
 * Resolves bank logos dynamically from canonical bank domains (e.g. hdfcbank.com, sbi.co.in).
 * Configurable via constructor config or process.env.
 *
 * Security:
 * - If an API key is configured, the browser is given a backend proxy URL
 *   to ensure secrets are never leaked to client-side JS or network requests.
 * - Non-blocking: returns null safely on missing domain, disabled state, or error.
 */
export class ExternalProviderBankLogoResolver implements IBankLogoResolver {
  private providerUrlTemplate: string;
  private apiKey?: string;
  private proxyUrlPath: string;
  private enabled: boolean;

  constructor(config?: ExternalProviderConfig) {
    this.enabled = config?.enabled ?? (process.env.BANK_LOGO_PROVIDER_ENABLED !== 'false');
    this.apiKey = config?.apiKey || process.env.BANK_LOGO_API_KEY;
    this.proxyUrlPath = config?.proxyUrlPath || process.env.BANK_LOGO_PROXY_PATH || '/api/banks/logo-proxy';
    this.providerUrlTemplate =
      config?.providerUrlTemplate ||
      process.env.BANK_LOGO_PROVIDER_URL_TEMPLATE ||
      'https://unavatar.io/{domain}';
  }

  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    if (!this.enabled || !bank || !bank.domain || typeof bank.domain !== 'string') {
      return null;
    }

    const cleanDomain = bank.domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');

    if (!cleanDomain || !cleanDomain.includes('.')) {
      return null;
    }

    try {
      let logoUrl: string;

      // If an API secret is configured, proxy through backend to protect secrets
      if (this.apiKey) {
        logoUrl = `${this.proxyUrlPath}?domain=${encodeURIComponent(cleanDomain)}`;
      } else {
        logoUrl = this.providerUrlTemplate.replace('{domain}', encodeURIComponent(cleanDomain));
      }

      const keySafe = cleanDomain.replace(/[^a-z0-9]/g, '_');
      return {
        logoKey: `domain_${keySafe}`,
        logoUrl
      };
    } catch {
      return null;
    }
  }
}

export interface GlobalBankLogosConfig {
  baseUrl?: string;
  enabled?: boolean;
}

/**
 * CDN-backed bank logo resolver powered by auraveni/global-bank-logos (MIT).
 *
 * Deterministically resolves 91 verified Indian & International bank SVG logos
 * directly from jsDelivr CDN by bank name/alias without storing SVG files locally.
 * Non-blocking: returns null safely for unknown banks or when disabled.
 */
export class GlobalBankLogosResolver implements IBankLogoResolver {
  private baseUrl: string;
  private enabled: boolean;

  constructor(config?: GlobalBankLogosConfig) {
    this.enabled = config?.enabled ?? (process.env.GLOBAL_BANK_LOGOS_ENABLED !== 'false');
    this.baseUrl =
      config?.baseUrl ||
      process.env.GLOBAL_BANK_LOGOS_BASE_URL ||
      DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL;
  }

  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    if (!this.enabled || !bank || !bank.canonicalName) {
      return null;
    }

    const entry =
      (bank.logoKey ? findGlobalBankCatalogEntry(bank.logoKey) : null) ||
      findGlobalBankCatalogEntry(bank.canonicalName);

    if (!entry) {
      return null;
    }

    return {
      logoKey: entry.slug,
      logoUrl: buildGlobalBankLogoUrl(entry, this.baseUrl)
    };
  }
}

/**
 * Generic fallback resolver.
 * Can provide a default icon or return null.
 */
export class GenericFallbackBankLogoResolver implements IBankLogoResolver {
  constructor(private fallback: BankLogoInfo | null = null) {}

  resolve(_bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    return this.fallback ? { ...this.fallback } : null;
  }
}

/**
 * In-memory caching resolver for IBankLogoResolver.
 *
 * Caches resolution results by domain or canonical name to avoid redundant
 * lookups, string interpolations, or external provider evaluations.
 * Returns cached safe logo URLs instantly.
 */
export class CachedBankLogoResolver implements IBankLogoResolver {
  private cache = new Map<string, BankLogoInfo | null>();
  private hits = 0;
  private misses = 0;

  constructor(private delegate: IBankLogoResolver) {}

  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    if (!bank) return null;

    const cacheKey = bank.domain
      ? `domain:${bank.domain.trim().toLowerCase()}`
      : `name:${(bank.canonicalName || '').trim().toLowerCase()}`;

    if (this.cache.has(cacheKey)) {
      this.hits++;
      const cached = this.cache.get(cacheKey);
      return cached ? { ...cached } : null;
    }

    this.misses++;
    try {
      const result = this.delegate.resolve(bank);
      this.cache.set(cacheKey, result ? { ...result } : null);
      return result;
    } catch {
      // Non-blocking: fail gracefully
      return null;
    }
  }

  clearCache(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  getStats(): { hits: number; misses: number; size: number } {
    return { hits: this.hits, misses: this.misses, size: this.cache.size };
  }

  hasCached(bank: BankLogoResolvable): boolean {
    const cacheKey = bank.domain
      ? `domain:${bank.domain.trim().toLowerCase()}`
      : `name:${(bank.canonicalName || '').trim().toLowerCase()}`;
    return this.cache.has(cacheKey);
  }
}

/**
 * Composite bank logo resolver with built-in caching.
 *
 * Evaluates resolvers in sequence (e.g. Local/cached -> External provider -> Generic fallback).
 * If a resolver throws or returns null, execution non-blockingly proceeds to the next resolver.
 * Results are cached in-memory for instant subsequent lookups.
 */
export class CompositeBankLogoResolver implements IBankLogoResolver {
  private resolvers: IBankLogoResolver[];
  private cache: CachedBankLogoResolver;

  constructor(resolvers?: IBankLogoResolver[]) {
    this.resolvers = resolvers || [
      new LocalBankLogoResolver(),
      new ExternalProviderBankLogoResolver(),
      new GlobalBankLogosResolver(),
      new GenericFallbackBankLogoResolver()
    ];
    this.cache = new CachedBankLogoResolver({
      resolve: (bank) => this.resolveChain(bank)
    });
  }

  private resolveChain(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    if (!bank) {
      return null;
    }

    for (const resolver of this.resolvers) {
      try {
        const result = resolver.resolve(bank);
        if (result && result.logoUrl) {
          return result;
        }
      } catch {
        // Non-blocking: provider failure immediately falls through to next resolver
        continue;
      }
    }

    return null;
  }

  resolve(bank: BankLogoResolvable | null | undefined): BankLogoInfo | null {
    return this.cache.resolve(bank);
  }

  clearCache(): void {
    this.cache.clearCache();
  }

  getCacheSize(): number {
    return this.cache.getCacheSize();
  }

  getStats(): { hits: number; misses: number; size: number } {
    return this.cache.getStats();
  }
}

