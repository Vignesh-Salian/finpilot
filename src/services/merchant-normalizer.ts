import { Merchant } from '../domain/types';

// Carefully curated domain suffixes to strip
const DOMAIN_EXTENSIONS = [
  '.co.in',
  '.com.au',
  '.co.uk',
  '.in',
  '.com',
  '.org',
  '.net',
  '.co',
  '.io',
  '.app'
];

// Conservative transaction stopwords: only obvious transaction descriptors
const TRANSACTION_STOPWORDS = new Set([
  'order',
  'orders',
  'mktp',
  'marketplace',
  'trip',
  'trips',
  'india',
  'pay',
  'payments',
  'pvt',
  'ltd',
  'limited',
  'txn',
  'tx',
  'ref',
  'pos',
  'upi',
  'bill'
]);

/**
 * Normalizes a raw string (merchant name or transaction description) into a clean,
 * deterministic key.
 *
 * Rules:
 * 1. Lowercase
 * 2. Strip domain extensions (.in, .com, etc.)
 * 3. Replace punctuation noise (*, #, -, /, @, _, :, ,, |, ~, (, )) with spaces
 * 4. Remove standalone numbers and transaction reference IDs
 * 5. Remove conservative transaction stopwords
 * 6. Collapse consecutive whitespace and trim
 */
export function normalizeKey(raw: string): string {
  if (!raw || typeof raw !== 'string') {
    return '';
  }

  let cleaned = raw.toLowerCase().trim();

  // Strip known domain suffixes
  for (const ext of DOMAIN_EXTENSIONS) {
    if (cleaned.endsWith(ext)) {
      cleaned = cleaned.slice(0, -ext.length);
      break;
    }
  }

  // Replace punctuation noise and symbols with space
  cleaned = cleaned.replace(/[*#/\\@\-_:;,|~()&^%$!+=[\]{}?<>]/g, ' ');

  // Split into tokens
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  // Strip known domain suffixes from individual tokens (e.g. amazon.in -> amazon)
  const strippedTokens = tokens.map(token => {
    for (const ext of DOMAIN_EXTENSIONS) {
      if (token.length > ext.length && token.endsWith(ext)) {
        return token.slice(0, -ext.length);
      }
    }
    return token;
  });

  // Filter out pure numbers / reference IDs (e.g. 847392, 12345) and known stopwords
  const filteredTokens = strippedTokens.filter(token => {
    // Drop tokens that are purely digits or digit-heavy reference codes
    if (/^\d+$/.test(token)) {
      return false;
    }
    // Drop single characters except alphanumeric identifiers
    if (token.length <= 1 && !/^[a-z]$/.test(token)) {
      return false;
    }
    // Drop known transaction stopwords
    if (TRANSACTION_STOPWORDS.has(token)) {
      return false;
    }
    return true;
  });

  return filteredTokens.join(' ').trim();
}

/**
 * Normalizes a merchant canonical name or alias for unique index storage.
 * Keeps letters and numbers without stopword removal so merchant names like
 * "The Store" or "Paytm" aren't corrupted.
 */
export function normalizeMerchantName(name: string): string {
  if (!name || typeof name !== 'string') {
    return '';
  }
  return name
    .toLowerCase()
    .trim()
    .replace(/[*#/\\@\-_:;,|~()&^%$!+=[\]{}?<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministically recognizes a merchant from a transaction description given a list of known merchants.
 *
 * Follows conservative recognition rules:
 * 1. Exact match against canonical normalizedKey.
 * 2. Exact match against any normalized alias.
 * 3. Token-based unambiguous match:
 *    - If the cleaned description tokens match a merchant's normalizedKey or alias as a complete token,
 *      and exactly one registered merchant matches, resolve to that merchant.
 *    - If 0 or >1 merchants match, returns null (prefers UNKNOWN over false positive).
 */
export function matchMerchant(
  description: string,
  merchants: Merchant[]
): { merchantId: string | null; canonicalName: string | null } {
  if (!description || typeof description !== 'string' || merchants.length === 0) {
    return { merchantId: null, canonicalName: null };
  }

  const normalizedDesc = normalizeKey(description);
  if (!normalizedDesc) {
    return { merchantId: null, canonicalName: null };
  }

  // Pass 1: Exact match against normalizedKey
  for (const m of merchants) {
    if (m.normalizedKey === normalizedDesc) {
      return { merchantId: m.id, canonicalName: m.canonicalName };
    }
  }

  // Pass 2: Exact match against normalized aliases
  for (const m of merchants) {
    if (m.aliases && m.aliases.length > 0) {
      for (const alias of m.aliases) {
        if (normalizeKey(alias) === normalizedDesc || normalizeMerchantName(alias) === normalizedDesc) {
          return { merchantId: m.id, canonicalName: m.canonicalName };
        }
      }
    }
  }

  // Pass 3: Token-level unambiguous deterministic match
  // Tokens from the normalized description
  const descTokens = normalizedDesc.split(' ');
  const matchedMerchants: Merchant[] = [];

  for (const m of merchants) {
    const mKey = m.normalizedKey;
    // Check if the merchant's key matches any token in the description
    const hasKeyToken = descTokens.includes(mKey);

    // Check if any alias matches any token in the description
    let hasAliasToken = false;
    if (m.aliases) {
      for (const a of m.aliases) {
        const aKey = normalizeKey(a) || normalizeMerchantName(a);
        if (aKey && descTokens.includes(aKey)) {
          hasAliasToken = true;
          break;
        }
      }
    }

    if (hasKeyToken || hasAliasToken) {
      matchedMerchants.push(m);
    }
  }

  // Only return a match if EXACTLY one merchant is unambiguously identified
  if (matchedMerchants.length === 1) {
    return {
      merchantId: matchedMerchants[0].id,
      canonicalName: matchedMerchants[0].canonicalName
    };
  }

  // Conservative fallback: Unknown
  return { merchantId: null, canonicalName: null };
}
