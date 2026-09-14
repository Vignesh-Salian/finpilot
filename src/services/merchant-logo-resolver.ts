import { Merchant } from '../domain/types';

export interface MerchantLogoInfo {
  logoKey: string;
  logoUrl: string;
}

export interface IMerchantLogoResolver {
  resolve(merchant: (Pick<Merchant, 'canonicalName'> & Partial<Pick<Merchant, 'logoKey' | 'logoUrl'>>) | null | undefined): MerchantLogoInfo | null;
}

/**
 * Deterministic local merchant logo resolver.
 *
 * Primary strategy:
 * Known merchant -> Local static asset (/assets/merchants/{logoKey}.svg) -> Use immediately.
 * Unknown merchant -> Returns null (triggering generic fallback avatar/badge in UI).
 *
 * Safety:
 * - Never calls an external logo API for transactions.
 * - Never throws: returns null on missing or unresolvable merchants.
 * - Logo resolution is strictly non-blocking and decoupled from financial transaction ingestion.
 * - Future external providers can implement IMerchantLogoResolver without touching financial logic.
 */
export class LocalMerchantLogoResolver implements IMerchantLogoResolver {
  private static readonly KNOWN_LOGOS: Record<string, MerchantLogoInfo> = {
    swiggy: { logoKey: 'swiggy', logoUrl: '/assets/merchants/swiggy.svg' },
    zomato: { logoKey: 'zomato', logoUrl: '/assets/merchants/zomato.svg' },
    uber: { logoKey: 'uber', logoUrl: '/assets/merchants/uber.svg' },
    amazon: { logoKey: 'amazon', logoUrl: '/assets/merchants/amazon.svg' },
    flipkart: { logoKey: 'flipkart', logoUrl: '/assets/merchants/flipkart.svg' }
  };

  resolve(
    merchant: (Pick<Merchant, 'canonicalName'> & Partial<Pick<Merchant, 'logoKey' | 'logoUrl'>>) | null | undefined
  ): MerchantLogoInfo | null {
    if (!merchant || !merchant.canonicalName) {
      return null;
    }

    // 1. If merchant already has explicit logo properties populated, use them
    if (merchant.logoUrl && merchant.logoKey) {
      return {
        logoKey: merchant.logoKey,
        logoUrl: merchant.logoUrl
      };
    }

    // 2. Deterministic lookup by canonical name or logoKey
    const lookupKey = (merchant.logoKey || merchant.canonicalName).trim().toLowerCase();
    const known = LocalMerchantLogoResolver.KNOWN_LOGOS[lookupKey];
    if (known) {
      return { ...known };
    }

    return null;
  }
}
