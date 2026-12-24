import { Merchant } from '../domain/types';
import { getLogoDevPublishableToken } from '../config/env';
import { normalizeKey, normalizeMerchantName } from './merchant-normalizer';

export interface MerchantLogoInfo {
  logoKey: string;
  logoUrl: string;
}

export type MerchantLogoResolvable = Pick<Merchant, 'canonicalName'> &
  Partial<Pick<Merchant, 'logoKey' | 'logoUrl'>>;

export interface IMerchantLogoResolver {
  resolve(merchant: MerchantLogoResolvable | null | undefined): MerchantLogoInfo | null;
}

/**
 * Pre-mapped canonical domains for common Indian & global merchants.
 * Used by LogoDevMerchantLogoResolver for deterministic domain-based CDN lookups.
 */
export const KNOWN_MERCHANT_DOMAINS: Readonly<Record<string, string>> = {
  // UPI & Payment Apps
  'google pay': 'pay.google.com',
  googlepay: 'pay.google.com',
  gpay: 'pay.google.com',
  phonepe: 'phonepe.com',
  phonepay: 'phonepe.com',
  'phone pay': 'phonepe.com',
  'bhim upi': 'bhimupi.org.in',
  bhimupi: 'bhimupi.org.in',
  bhimpay: 'bhimupi.org.in',
  'bhim pay': 'bhimupi.org.in',
  bhim: 'bhimupi.org.in',
  paytm: 'paytm.com',
  cred: 'cred.club',
  razorpay: 'razorpay.com',
  mobikwik: 'mobikwik.com',
  freecharge: 'freecharge.in',
  paypal: 'paypal.com',
  slice: 'slice.bank.in',
  'slice bank': 'slice.bank.in',
  sliceit: 'sliceit.com',
  'slice pay': 'sliceit.com',

  // Food & Dining
  zomato: 'zomato.com',
  swiggy: 'swiggy.com',
  dominos: 'dominos.co.in',
  "domino's": 'dominos.co.in',
  'dominos pizza': 'dominos.co.in',
  mcdonalds: 'mcdonaldsindia.com',
  "mcdonald's": 'mcdonaldsindia.com',
  starbucks: 'starbucks.in',
  kfc: 'online.kfc.co.in',
  'pizza hut': 'pizzahut.co.in',
  pizzahut: 'pizzahut.co.in',
  subway: 'subway.com',
  'burger king': 'burgerking.in',

  // Groceries & Shopping
  blinkit: 'blinkit.com',
  zepto: 'zeptonow.com',
  bigbasket: 'bigbasket.com',
  'big basket': 'bigbasket.com',
  instamart: 'swiggy.com',
  'swiggy instamart': 'swiggy.com',
  dmart: 'dmartindia.com',
  'd mart': 'dmartindia.com',
  amazon: 'amazon.in',
  'amazon pay': 'amazon.in',
  flipkart: 'flipkart.com',
  myntra: 'myntra.com',
  nykaa: 'nykaa.com',
  meesho: 'meesho.com',
  ajio: 'ajio.com',
  decathlon: 'decathlon.in',
  ikea: 'ikea.com',

  // Subscriptions & Digital
  netflix: 'netflix.com',
  spotify: 'spotify.com',
  'google one': 'one.google.com',
  'google storage': 'one.google.com',
  youtube: 'youtube.com',
  'youtube premium': 'youtube.com',
  'prime video': 'primevideo.com',
  'amazon prime': 'primevideo.com',
  'amazon prime video': 'primevideo.com',
  hotstar: 'hotstar.com',
  'disney hotstar': 'hotstar.com',
  jiohotstar: 'hotstar.com',
  jio: 'jio.com',
  airtel: 'airtel.in',
  bookmyshow: 'bookmyshow.com',

  // Travel & Mobility
  uber: 'uber.com',
  ola: 'olacabs.com',
  'ola cabs': 'olacabs.com',
  rapido: 'rapido.bike',
  makemytrip: 'makemytrip.com',
  irctc: 'irctc.co.in',
  indigo: 'goindigo.in',

  // Health & Fitness
  'apollo pharmacy': 'apollopharmacy.in',
  apollo: 'apollopharmacy.in',
  'tata 1mg': '1mg.com',
  '1mg': '1mg.com',
  pharmeasy: 'pharmeasy.in',
  'cult.fit': 'cult.fit',
  cultfit: 'cult.fit',

  // Investments & Utilities
  zerodha: 'zerodha.com',
  'zerodha broking': 'zerodha.com',
  groww: 'groww.in',
  upstox: 'upstox.com',
  'angel one': 'angelone.in',
  'hdfc mutual fund': 'hdfcfund.com',
  'hdfc mf': 'hdfcfund.com',
  bescom: 'bescom.karnataka.gov.in',

  // Major Employers & Freelance Platforms (Salary / Income)
  infosys: 'infosys.com',
  tcs: 'tcs.com',
  'tata consultancy services': 'tcs.com',
  ltm: 'ltm.com',
  ltimindtree: 'ltm.com',
  'lti mindtree': 'ltm.com',
  wipro: 'wipro.com',
  hcl: 'hcltech.com',
  hcltech: 'hcltech.com',
  'tech mahindra': 'techmahindra.com',
  accenture: 'accenture.com',
  cognizant: 'cognizant.com',
  capgemini: 'capgemini.com',
  deloitte: 'deloitte.com',
  ibm: 'ibm.com',
  microsoft: 'microsoft.com',
  google: 'google.com',
  meta: 'meta.com',
  apple: 'apple.com',
  oracle: 'oracle.com',
  sap: 'sap.com',
  zoho: 'zoho.com',
  reliance: 'ril.com',
  upwork: 'upwork.com',
  fiverr: 'fiverr.com'
};

// Pre-sorted longest phrase first so specific phrases (e.g., "prime video", "swiggy instamart") win over shorter words
const SORTED_MERCHANT_DOMAIN_KEYS = Object.keys(KNOWN_MERCHANT_DOMAINS).sort(
  (a, b) => b.length - a.length
);

/**
 * Deterministically resolves a known merchant name or raw transaction description to its canonical domain.
 */
export function findKnownMerchantDomain(nameOrDescription: string | null | undefined): string | null {
  if (!nameOrDescription || typeof nameOrDescription !== 'string') {
    return null;
  }

  const normalizedName = normalizeMerchantName(nameOrDescription);
  if (!normalizedName) {
    return null;
  }

  // Pass 1: Direct lookup
  if (KNOWN_MERCHANT_DOMAINS[normalizedName]) {
    return KNOWN_MERCHANT_DOMAINS[normalizedName];
  }

  const normalizedDesc = normalizeKey(nameOrDescription);
  if (normalizedDesc && KNOWN_MERCHANT_DOMAINS[normalizedDesc]) {
    return KNOWN_MERCHANT_DOMAINS[normalizedDesc];
  }

  // Pass 2: Whole-word / whole-phrase boundary match (longest phrase first)
  const paddedRaw = ` ${normalizedName} `;
  const paddedDesc = normalizedDesc ? ` ${normalizedDesc} ` : '';

  for (const key of SORTED_MERCHANT_DOMAIN_KEYS) {
    const normKey = normalizeMerchantName(key);
    if (!normKey) continue;
    if (paddedRaw.includes(` ${normKey} `) || (paddedDesc && paddedDesc.includes(` ${normKey} `))) {
      return KNOWN_MERCHANT_DOMAINS[key];
    }
  }

  return null;
}

/**
 * Deterministic local merchant logo resolver.
 *
 * Primary strategy:
 * Known merchant -> Local static asset (/assets/merchants/{logoKey}.svg) -> Use immediately.
 * Unknown merchant -> Returns null (triggering next resolver or fallback icon in UI).
 */
export class LocalMerchantLogoResolver implements IMerchantLogoResolver {
  private static readonly KNOWN_LOGOS: Record<string, MerchantLogoInfo> = {
    swiggy: { logoKey: 'swiggy', logoUrl: '/assets/merchants/swiggy.svg' },
    zomato: { logoKey: 'zomato', logoUrl: '/assets/merchants/zomato.svg' },
    uber: { logoKey: 'uber', logoUrl: '/assets/merchants/uber.svg' },
    amazon: { logoKey: 'amazon', logoUrl: '/assets/merchants/amazon.svg' },
    flipkart: { logoKey: 'flipkart', logoUrl: '/assets/merchants/flipkart.svg' }
  };

  resolve(merchant: MerchantLogoResolvable | null | undefined): MerchantLogoInfo | null {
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

export interface LogoDevMerchantConfig {
  token?: string;
  baseUrl?: string;
  enabled?: boolean;
}

/**
 * Logo.dev CDN merchant logo resolver.
 *
 * Uses ONLY the Logo.dev CDN publishable key (pk_*). Strictly rejects any sk_* secret key.
 * - Known merchant domain lookup: https://img.logo.dev/{domain}?token={token}&format=png&fallback=404
 * - Unknown merchant name lookup: https://img.logo.dev/name/{encodedName}?token={token}&format=png&fallback=404
 *
 * Non-blocking: returns null safely when disabled, missing token, or invalid input.
 */
export class LogoDevMerchantLogoResolver implements IMerchantLogoResolver {
  private readonly explicitToken?: string;
  private readonly baseUrl: string;
  private readonly enabled: boolean;

  constructor(config?: LogoDevMerchantConfig) {
    this.explicitToken = config?.token;
    this.baseUrl = (config?.baseUrl || 'https://img.logo.dev').replace(/\/+$/, '');
    this.enabled = config?.enabled ?? (process.env.LOGO_DEV_ENABLED !== 'false');
  }

  resolve(merchant: MerchantLogoResolvable | null | undefined): MerchantLogoInfo | null {
    if (!this.enabled || !merchant || !merchant.canonicalName) {
      return null;
    }

    const token = getLogoDevPublishableToken(this.explicitToken);
    if (!token) {
      return null;
    }

    const rawName = merchant.canonicalName.trim();
    if (!rawName) {
      return null;
    }

    // 1. Known merchant domain lookup
    const domain =
      (merchant.logoKey ? findKnownMerchantDomain(merchant.logoKey) : null) ||
      findKnownMerchantDomain(rawName);

    if (domain) {
      return {
        logoKey: `logodev_domain_${domain.replace(/[^a-z0-9]/gi, '_')}`,
        logoUrl: `${this.baseUrl}/${encodeURIComponent(domain)}?token=${encodeURIComponent(token)}&format=png&fallback=404`
      };
    }

    // 2. Unknown merchant name lookup (cleaned of UPI/POS noise when possible)
    const cleaned = normalizeKey(rawName) || normalizeMerchantName(rawName) || rawName;
    if (!cleaned) {
      return null;
    }

    return {
      logoKey: `logodev_name_${cleaned.replace(/[^a-z0-9]/gi, '_')}`,
      logoUrl: `${this.baseUrl}/name/${encodeURIComponent(cleaned)}?token=${encodeURIComponent(token)}&format=png&fallback=404`
    };
  }
}

/**
 * Composite merchant logo resolver with in-memory caching.
 * Evaluates resolvers in order (e.g. Local -> Logo.dev CDN) without blocking on errors.
 */
export class CompositeMerchantLogoResolver implements IMerchantLogoResolver {
  private readonly resolvers: IMerchantLogoResolver[];
  private readonly cache = new Map<string, MerchantLogoInfo | null>();

  constructor(resolvers?: IMerchantLogoResolver[]) {
    this.resolvers = resolvers || [
      new LocalMerchantLogoResolver(),
      new LogoDevMerchantLogoResolver()
    ];
  }

  resolve(merchant: MerchantLogoResolvable | null | undefined): MerchantLogoInfo | null {
    if (!merchant || !merchant.canonicalName) {
      return null;
    }

    const cacheKey = `${(merchant.logoKey || '').trim().toLowerCase()}|${merchant.canonicalName.trim().toLowerCase()}|${merchant.logoUrl || ''}`;
    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey);
      return cached ? { ...cached } : null;
    }

    for (const resolver of this.resolvers) {
      try {
        const res = resolver.resolve(merchant);
        if (res && res.logoUrl) {
          this.cache.set(cacheKey, { ...res });
          return res;
        }
      } catch {
        continue;
      }
    }

    this.cache.set(cacheKey, null);
    return null;
  }

  clearCache(): void {
    this.cache.clear();
  }
}
