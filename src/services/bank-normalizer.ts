import { Bank } from '../domain/types';

// Conservative account/banking stopwords to ignore when identifying the bank
const ACCOUNT_STOPWORDS = new Set([
  'account',
  'accounts',
  'acc',
  'ac',
  'savings',
  'salary',
  'checking',
  'current',
  'wallet',
  'deposit',
  'primary',
  'secondary',
  'main',
  'branch',
  'corp',
  'corporate',
  'retail',
  'personal',
  'direct',
  'online',
  'banking',
  'bank'
]);

/**
 * Normalizes a raw string (account name or bank name) into a deterministic tokenized key.
 */
export function normalizeBankKey(raw: string): string {
  if (!raw || typeof raw !== 'string') {
    return '';
  }

  let cleaned = raw.toLowerCase().trim();

  // Replace punctuation noise and symbols with space
  cleaned = cleaned.replace(/[*#/\\@\-_:;,|~()&^%$!+=[\]{}?<>.]/g, ' ');

  // Split into tokens
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  // Filter out pure numbers and conservative account stopwords
  const filteredTokens = tokens.filter(token => {
    if (/^\d+$/.test(token)) {
      return false;
    }
    if (token.length <= 1 && !/^[a-z]$/.test(token)) {
      return false;
    }
    if (ACCOUNT_STOPWORDS.has(token)) {
      return false;
    }
    return true;
  });

  return filteredTokens.join(' ').trim();
}

/**
 * Normalizes a bank canonical name or alias for unique index storage.
 */
export function normalizeBankName(name: string): string {
  if (!name || typeof name !== 'string') {
    return '';
  }
  return name
    .toLowerCase()
    .trim()
    .replace(/[*#/\\@\-_:;,|~()&^%$!+=[\]{}?<>. ]+/g, ' ')
    .trim();
}

/**
 * Deterministically recognizes/identifies a bank from an account name or financial descriptor
 * given a list of known banks.
 *
 * Rules:
 * 1. Exact match against canonical normalizedKey.
 * 2. Exact match against any normalized alias.
 * 3. Token-based unambiguous match:
 *    - If the cleaned account description tokens match a bank's normalizedKey or alias as a complete token,
 *      and exactly one registered bank matches, resolve to that bank.
 *    - If 0 or >1 banks match, returns null (prefers UNKNOWN over false positive).
 *
 * Conservative: No fuzzy matching, no AI, strictly deterministic.
 */
export function matchBank(
  nameOrDescription: string,
  banks: Bank[]
): { bankId: string | null; canonicalName: string | null } {
  if (!nameOrDescription || typeof nameOrDescription !== 'string' || banks.length === 0) {
    return { bankId: null, canonicalName: null };
  }

  const rawNormalized = normalizeBankName(nameOrDescription);
  if (!rawNormalized) {
    return { bankId: null, canonicalName: null };
  }

  // Pass 1: Exact match against normalizedKey
  for (const b of banks) {
    if (b.normalizedKey === rawNormalized) {
      return { bankId: b.id, canonicalName: b.canonicalName };
    }
  }

  // Pass 2: Exact match against normalized aliases
  for (const b of banks) {
    if (b.aliases && b.aliases.length > 0) {
      for (const alias of b.aliases) {
        if (normalizeBankName(alias) === rawNormalized || normalizeBankKey(alias) === rawNormalized) {
          return { bankId: b.id, canonicalName: b.canonicalName };
        }
      }
    }
  }

  // Pass 3: Deterministic word-boundary phrase and token-level unambiguous match
  const filteredKey = normalizeBankKey(nameOrDescription);
  const paddedRaw = ` ${rawNormalized} `;
  const paddedFiltered = filteredKey ? ` ${filteredKey} ` : '';
  const descTokens = rawNormalized.split(' ');
  const filteredTokens = filteredKey ? filteredKey.split(' ') : [];
  const allTokens = new Set([...descTokens, ...filteredTokens]);

  const candidates: Array<{ bank: Bank; phrase: string }> = [];

  for (const b of banks) {
    const candidatePhrases: string[] = [];
    const bKey = b.normalizedKey;
    const bKeyFiltered = normalizeBankKey(b.canonicalName);

    if (bKey) candidatePhrases.push(bKey);
    // Avoid using overly generic single-token filtered keys like "indian" when canonical name has multiple words
    if (bKeyFiltered && bKeyFiltered !== 'indian' && bKeyFiltered !== 'central' && bKeyFiltered !== 'union' && bKeyFiltered !== 'state' && bKeyFiltered !== 'city') {
      candidatePhrases.push(bKeyFiltered);
    }

    if (b.aliases) {
      for (const a of b.aliases) {
        const normAlias = normalizeBankName(a);
        const normAliasFiltered = normalizeBankKey(a);
        if (normAlias) candidatePhrases.push(normAlias);
        if (
          normAliasFiltered &&
          normAliasFiltered !== 'indian' &&
          normAliasFiltered !== 'central' &&
          normAliasFiltered !== 'union' &&
          normAliasFiltered !== 'state' &&
          normAliasFiltered !== 'city'
        ) {
          candidatePhrases.push(normAliasFiltered);
        }
      }
    }

    let bestPhrase = '';
    for (const phrase of candidatePhrases) {
      const matched =
        allTokens.has(phrase) ||
        paddedRaw.includes(` ${phrase} `) ||
        (paddedFiltered !== '' && paddedFiltered.includes(` ${phrase} `));
      if (matched && phrase.length > bestPhrase.length) {
        bestPhrase = phrase;
      }
    }

    if (bestPhrase) {
      candidates.push({ bank: b, phrase: bestPhrase });
    }
  }

  // Drop strict sub-phrase matches (e.g., "indian bank" contained inside "south indian bank")
  const maximal = candidates.filter(c =>
    !candidates.some(
      other =>
        other.bank.id !== c.bank.id &&
        ` ${other.phrase} `.includes(` ${c.phrase} `) &&
        other.phrase.length > c.phrase.length
    )
  );

  // Only return a match if EXACTLY one bank is unambiguously identified
  if (maximal.length === 1) {
    return {
      bankId: maximal[0].bank.id,
      canonicalName: maximal[0].bank.canonicalName
    };
  }

  // Conservative fallback: Unknown
  return { bankId: null, canonicalName: null };
}
