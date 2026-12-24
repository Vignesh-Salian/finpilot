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
 * Computes Damerau-Levenshtein edit distance between two short strings.
 * Used conservatively for single-character typo tolerance (e.g. "zomoto" -> "zomato").
 */
export function damerauLevenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;
  if (Math.abs(lenA - lenB) > 2) return 3;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array<number>(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[lenA][lenB];
}

/**
 * Deterministically recognizes a merchant from a transaction description given a list of known merchants.
 *
 * Follows conservative recognition rules:
 * 1. Exact match against canonical normalizedKey.
 * 2. Exact match against any normalized alias.
 * 3. Phrase / token-based unambiguous match (including multi-word names like "Google One", "Prime Video").
 * 4. Conservative single-typo tolerance (Damerau-Levenshtein distance <= 1 for tokens length >= 5,
 *    e.g. "Zomoto" -> "Zomato"), ONLY when exactly one merchant uniquely matches.
 *    If 0 or >1 merchants match, returns null (prefers UNKNOWN over false positive).
 */
export function matchMerchant(
  description: string,
  merchants: Merchant[]
): { merchantId: string | null; canonicalName: string | null } {
  if (!description || typeof description !== 'string' || merchants.length === 0) {
    return { merchantId: null, canonicalName: null };
  }

  const normalizedDesc = normalizeKey(description);
  const normalizedRaw = normalizeMerchantName(description);
  if (!normalizedDesc && !normalizedRaw) {
    return { merchantId: null, canonicalName: null };
  }

  // Pass 1: Exact match against normalizedKey
  for (const m of merchants) {
    if (m.normalizedKey === normalizedDesc || m.normalizedKey === normalizedRaw) {
      return { merchantId: m.id, canonicalName: m.canonicalName };
    }
  }

  // Pass 2: Exact match against normalized aliases
  for (const m of merchants) {
    if (m.aliases && m.aliases.length > 0) {
      for (const alias of m.aliases) {
        const ak = normalizeKey(alias);
        const an = normalizeMerchantName(alias);
        if (
          (normalizedDesc && (ak === normalizedDesc || an === normalizedDesc)) ||
          (normalizedRaw && (ak === normalizedRaw || an === normalizedRaw))
        ) {
          return { merchantId: m.id, canonicalName: m.canonicalName };
        }
      }
    }
  }

  // Pass 3: Phrase & token-level unambiguous deterministic match
  const descTokens = normalizedDesc ? normalizedDesc.split(' ') : [];
  const paddedDesc = normalizedDesc ? ` ${normalizedDesc} ` : '';
  const paddedRaw = normalizedRaw ? ` ${normalizedRaw} ` : '';
  const candidates: Array<{ merchant: Merchant; phrase: string }> = [];

  for (const m of merchants) {
    const phrases: string[] = [m.normalizedKey];
    if (m.aliases) {
      for (const a of m.aliases) {
        const ak = normalizeKey(a);
        const an = normalizeMerchantName(a);
        if (ak) phrases.push(ak);
        if (an && an !== ak) phrases.push(an);
      }
    }

    let bestPhrase = '';
    for (const phrase of phrases) {
      if (!phrase) continue;
      const matched =
        descTokens.includes(phrase) ||
        (paddedDesc !== '' && paddedDesc.includes(` ${phrase} `)) ||
        (paddedRaw !== '' && paddedRaw.includes(` ${phrase} `));
      if (matched && phrase.length > bestPhrase.length) {
        bestPhrase = phrase;
      }
    }

    if (bestPhrase) {
      candidates.push({ merchant: m, phrase: bestPhrase });
    }
  }

  if (candidates.length > 0) {
    // Drop strict sub-phrase matches (e.g., "amazon" inside "amazon prime")
    const maximal = candidates.filter(c =>
      !candidates.some(
        other =>
          other.merchant.id !== c.merchant.id &&
          ` ${other.phrase} `.includes(` ${c.phrase} `) &&
          other.phrase.length > c.phrase.length
      )
    );

    if (maximal.length === 1) {
      return {
        merchantId: maximal[0].merchant.id,
        canonicalName: maximal[0].merchant.canonicalName
      };
    }

    // Multiple disjoint merchants matched -> ambiguous, do not guess
    return { merchantId: null, canonicalName: null };
  }

  // Pass 4: Conservative single-character typo tolerance (distance <= 1 for tokens length >= 5)
  const fuzzyMatches: Merchant[] = [];
  for (const m of merchants) {
    const targetWords = new Set<string>();
    if (!m.normalizedKey.includes(' ') && m.normalizedKey.length >= 5) {
      targetWords.add(m.normalizedKey);
    }
    if (m.aliases) {
      for (const a of m.aliases) {
        const an = normalizeMerchantName(a);
        if (an && !an.includes(' ') && an.length >= 5) {
          targetWords.add(an);
        }
      }
    }

    let matchedTypo = false;
    for (const token of descTokens) {
      if (token.length < 5) continue;
      for (const target of targetWords) {
        if (Math.abs(token.length - target.length) > 1) continue;
        if (damerauLevenshteinDistance(token, target) <= 1) {
          matchedTypo = true;
          break;
        }
      }
      if (matchedTypo) break;
    }

    if (matchedTypo) {
      fuzzyMatches.push(m);
    }
  }

  if (fuzzyMatches.length === 1) {
    return {
      merchantId: fuzzyMatches[0].id,
      canonicalName: fuzzyMatches[0].canonicalName
    };
  }

  // Conservative fallback: Unknown
  return { merchantId: null, canonicalName: null };
}
