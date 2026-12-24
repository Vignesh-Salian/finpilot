import { normalizeBankName } from './bank-normalizer';

export type BankCatalogRegion = 'indian-bank' | 'international-bank';

export interface GlobalBankCatalogEntry {
  slug: string;
  canonicalName: string;
  aliases: string[];
  region: BankCatalogRegion;
  country: string;
  domain?: string;
}

export const DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL =
  'https://cdn.jsdelivr.net/gh/auraveni/global-bank-logos@main/assets/bank';

/**
 * Verified catalog of SVG bank logos from https://github.com/auraveni/global-bank-logos (MIT License).
 * Covers 41 Indian banks (Private, Public, Small Finance, Payments) and 50 International banks.
 */
export const GLOBAL_BANK_CATALOG: readonly GlobalBankCatalogEntry[] = [
  // ===== Indian Private Sector Banks =====
  { slug: 'hdfc', canonicalName: 'HDFC Bank', aliases: ['hdfc', 'hdfc bank', 'hdfc bank ltd'], region: 'indian-bank', country: 'India', domain: 'hdfcbank.com' },
  { slug: 'icici', canonicalName: 'ICICI Bank', aliases: ['icici', 'icici bank', 'icici bank ltd'], region: 'indian-bank', country: 'India', domain: 'icicibank.com' },
  { slug: 'axis', canonicalName: 'Axis Bank', aliases: ['axis', 'axis bank', 'axis bank ltd'], region: 'indian-bank', country: 'India', domain: 'axisbank.com' },
  { slug: 'kotak', canonicalName: 'Kotak Mahindra Bank', aliases: ['kotak', 'kotak bank', 'kotak mahindra', 'kotak 811'], region: 'indian-bank', country: 'India', domain: 'kotak.com' },
  { slug: 'bandhan', canonicalName: 'Bandhan Bank', aliases: ['bandhan', 'bandhan bank'], region: 'indian-bank', country: 'India', domain: 'bandhanbank.com' },
  { slug: 'csb', canonicalName: 'CSB Bank', aliases: ['csb', 'csb bank', 'catholic syrian bank'], region: 'indian-bank', country: 'India', domain: 'csb.co.in' },
  { slug: 'city', canonicalName: 'City Union Bank', aliases: ['cub', 'city union', 'city union bank'], region: 'indian-bank', country: 'India', domain: 'cityunionbank.com' },
  { slug: 'dcb', canonicalName: 'DCB Bank', aliases: ['dcb', 'dcb bank'], region: 'indian-bank', country: 'India', domain: 'dcbbank.com' },
  { slug: 'dhanlaxmi', canonicalName: 'Dhanlaxmi Bank', aliases: ['dhanlaxmi', 'dhanlaxmi bank'], region: 'indian-bank', country: 'India', domain: 'dhanbank.com' },
  { slug: 'federal', canonicalName: 'Federal Bank', aliases: ['federal', 'federal bank'], region: 'indian-bank', country: 'India', domain: 'federalbank.co.in' },
  { slug: 'indus', canonicalName: 'IndusInd Bank', aliases: ['indusind', 'indusind bank'], region: 'indian-bank', country: 'India', domain: 'indusind.com' },
  { slug: 'idfc', canonicalName: 'IDFC FIRST Bank', aliases: ['idfc', 'idfc first', 'idfc first bank', 'idfc bank'], region: 'indian-bank', country: 'India', domain: 'idfcfirstbank.com' },
  { slug: 'jnk', canonicalName: 'Jammu & Kashmir Bank', aliases: ['j&k bank', 'jk bank', 'jammu and kashmir bank', 'jnk bank'], region: 'indian-bank', country: 'India', domain: 'jkbank.com' },
  { slug: 'karnataka', canonicalName: 'Karnataka Bank', aliases: ['karnataka', 'karnataka bank', 'karnataka bank ltd', 'kbl'], region: 'indian-bank', country: 'India', domain: 'karnatakabank.com' },
  { slug: 'kvb', canonicalName: 'Karur Vysya Bank', aliases: ['kvb', 'karur vysya', 'karur vysya bank'], region: 'indian-bank', country: 'India', domain: 'kvb.co.in' },
  { slug: 'ntb', canonicalName: 'Nainital Bank', aliases: ['nainital', 'nainital bank', 'ntb'], region: 'indian-bank', country: 'India', domain: 'nainitalbank.co.in' },
  { slug: 'rbl', canonicalName: 'RBL Bank', aliases: ['rbl', 'rbl bank', 'ratnakar bank'], region: 'indian-bank', country: 'India', domain: 'rblbank.com' },
  { slug: 'sib', canonicalName: 'South Indian Bank', aliases: ['sib', 'south indian bank'], region: 'indian-bank', country: 'India', domain: 'southindianbank.com' },
  { slug: 'tmb', canonicalName: 'Tamilnad Mercantile Bank', aliases: ['tmb', 'tamilnad mercantile', 'tamilnad mercantile bank'], region: 'indian-bank', country: 'India', domain: 'tmb.in' },
  { slug: 'yes', canonicalName: 'YES Bank', aliases: ['yes bank', 'yes bank ltd'], region: 'indian-bank', country: 'India', domain: 'yesbank.in' },
  { slug: 'idbi', canonicalName: 'IDBI Bank', aliases: ['idbi', 'idbi bank'], region: 'indian-bank', country: 'India', domain: 'idbibank.in' },

  // ===== Indian Public Sector Banks =====
  { slug: 'sbi', canonicalName: 'State Bank of India', aliases: ['sbi', 'state bank of india', 'state bank'], region: 'indian-bank', country: 'India', domain: 'sbi.co.in' },
  { slug: 'bob', canonicalName: 'Bank of Baroda', aliases: ['bob', 'bank of baroda', 'baroda'], region: 'indian-bank', country: 'India', domain: 'bankofbaroda.in' },
  { slug: 'boi', canonicalName: 'Bank of India', aliases: ['boi', 'bank of india'], region: 'indian-bank', country: 'India', domain: 'bankofindia.co.in' },
  { slug: 'bom', canonicalName: 'Bank of Maharashtra', aliases: ['bom', 'bank of maharashtra', 'maharashtra bank'], region: 'indian-bank', country: 'India', domain: 'bankofmaharashtra.in' },
  { slug: 'canara', canonicalName: 'Canara Bank', aliases: ['canara', 'canara bank'], region: 'indian-bank', country: 'India', domain: 'canarabank.com' },
  { slug: 'cbi', canonicalName: 'Central Bank of India', aliases: ['cbi', 'central bank of india', 'central bank'], region: 'indian-bank', country: 'India', domain: 'centralbankofindia.co.in' },
  { slug: 'indian', canonicalName: 'Indian Bank', aliases: ['indian bank'], region: 'indian-bank', country: 'India', domain: 'indianbank.in' },
  { slug: 'iob', canonicalName: 'Indian Overseas Bank', aliases: ['iob', 'indian overseas', 'indian overseas bank'], region: 'indian-bank', country: 'India', domain: 'iob.in' },
  { slug: 'psb', canonicalName: 'Punjab & Sind Bank', aliases: ['psb', 'punjab and sind bank', 'punjab sind bank'], region: 'indian-bank', country: 'India', domain: 'punjabandsindbank.co.in' },
  { slug: 'pnb', canonicalName: 'Punjab National Bank', aliases: ['pnb', 'punjab national', 'punjab national bank'], region: 'indian-bank', country: 'India', domain: 'pnbindia.in' },
  { slug: 'uco', canonicalName: 'UCO Bank', aliases: ['uco', 'uco bank'], region: 'indian-bank', country: 'India', domain: 'ucobank.com' },
  { slug: 'ubi', canonicalName: 'Union Bank of India', aliases: ['ubi', 'union bank', 'union bank of india'], region: 'indian-bank', country: 'India', domain: 'unionbankofindia.co.in' },

  // ===== Indian Small Finance & Payment Banks =====
  { slug: 'ausfb', canonicalName: 'AU Small Finance Bank', aliases: ['ausfb', 'au bank', 'au small finance', 'au small finance bank'], region: 'indian-bank', country: 'India', domain: 'aubank.in' },
  { slug: 'esaf', canonicalName: 'ESAF Small Finance Bank', aliases: ['esaf', 'esaf bank', 'esaf small finance bank'], region: 'indian-bank', country: 'India', domain: 'esafbank.com' },
  { slug: 'ujjivan', canonicalName: 'Ujjivan Small Finance Bank', aliases: ['ujjivan', 'ujjivan bank', 'ujjivan small finance bank'], region: 'indian-bank', country: 'India', domain: 'ujjivansfb.in' },
  { slug: 'apb', canonicalName: 'Airtel Payments Bank', aliases: ['apb', 'airtel payments bank', 'airtel bank'], region: 'indian-bank', country: 'India', domain: 'airtel.in' },
  { slug: 'indiapost', canonicalName: 'India Post Payments Bank', aliases: ['ippb', 'indiapost', 'india post payments bank', 'india post bank'], region: 'indian-bank', country: 'India', domain: 'ippbonline.com' },
  { slug: 'fino', canonicalName: 'FINO Payments Bank', aliases: ['fino', 'fino bank', 'fino payments bank'], region: 'indian-bank', country: 'India', domain: 'finobank.com' },
  { slug: 'paytm', canonicalName: 'Paytm Payments Bank', aliases: ['paytm bank', 'paytm payments bank'], region: 'indian-bank', country: 'India', domain: 'paytmbank.com' },
  { slug: 'jio', canonicalName: 'Jio Payments Bank', aliases: ['jio bank', 'jio payments bank'], region: 'indian-bank', country: 'India', domain: 'jiopaymentsbank.com' },

  // ===== International Banks =====
  { slug: 'anz', canonicalName: 'ANZ Bank', aliases: ['anz', 'anz bank', 'australia and new zealand banking group'], region: 'international-bank', country: 'Australia' },
  { slug: 'commonwealth', canonicalName: 'Commonwealth Bank', aliases: ['commonwealth', 'commonwealth bank', 'commbank'], region: 'international-bank', country: 'Australia' },
  { slug: 'nab', canonicalName: 'National Australia Bank', aliases: ['nab', 'national australia bank'], region: 'international-bank', country: 'Australia' },
  { slug: 'westpac', canonicalName: 'Westpac', aliases: ['westpac', 'westpac bank'], region: 'international-bank', country: 'Australia' },
  { slug: 'bbk', canonicalName: 'Bank of Bahrain and Kuwait', aliases: ['bbk', 'bank of bahrain and kuwait'], region: 'international-bank', country: 'Bahrain' },
  { slug: 'sonali', canonicalName: 'Sonali Bank', aliases: ['sonali', 'sonali bank'], region: 'international-bank', country: 'Bangladesh' },
  { slug: 'rbc', canonicalName: 'Royal Bank of Canada', aliases: ['rbc', 'royal bank of canada'], region: 'international-bank', country: 'Canada' },
  { slug: 'scotia', canonicalName: 'Scotiabank', aliases: ['scotia', 'scotiabank', 'bank of nova scotia'], region: 'international-bank', country: 'Canada' },
  { slug: 'td', canonicalName: 'TD Bank', aliases: ['td bank', 'toronto dominion'], region: 'international-bank', country: 'Canada' },
  { slug: 'boc', canonicalName: 'Bank of China', aliases: ['boc', 'bank of china'], region: 'international-bank', country: 'China' },
  { slug: 'icbc', canonicalName: 'ICBC', aliases: ['icbc', 'industrial and commercial bank of china'], region: 'international-bank', country: 'China' },
  { slug: 'saxo', canonicalName: 'Saxo Bank', aliases: ['saxo', 'saxo bank'], region: 'international-bank', country: 'Denmark' },
  { slug: 'barclays', canonicalName: 'Barclays', aliases: ['barclays', 'barclays bank'], region: 'international-bank', country: 'United Kingdom' },
  { slug: 'hsbc', canonicalName: 'HSBC Bank', aliases: ['hsbc', 'hsbc bank', 'hsbc india'], region: 'international-bank', country: 'United Kingdom' },
  { slug: 'standard', canonicalName: 'Standard Chartered Bank', aliases: ['standard chartered', 'standard chartered bank', 'stanchart', 'scb'], region: 'international-bank', country: 'United Kingdom' },
  { slug: 'bnp', canonicalName: 'BNP Paribas', aliases: ['bnp', 'bnp paribas'], region: 'international-bank', country: 'France' },
  { slug: 'societe-generale', canonicalName: 'Societe Generale', aliases: ['societe generale', 'socgen'], region: 'international-bank', country: 'France' },
  { slug: 'cacib', canonicalName: 'Credit Agricole CIB', aliases: ['cacib', 'credit agricole'], region: 'international-bank', country: 'France' },
  { slug: 'deutsche', canonicalName: 'Deutsche Bank', aliases: ['deutsche', 'deutsche bank'], region: 'international-bank', country: 'Germany' },
  { slug: 'maybank', canonicalName: 'Maybank', aliases: ['maybank', 'bank maybank'], region: 'international-bank', country: 'Indonesia' },
  { slug: 'mizuho', canonicalName: 'Mizuho Bank', aliases: ['mizuho', 'mizuho bank', 'mizuho corporate bank'], region: 'international-bank', country: 'Japan' },
  { slug: 'mufg', canonicalName: 'MUFG Bank', aliases: ['mufg', 'mufg bank'], region: 'international-bank', country: 'Japan' },
  { slug: 'smbc', canonicalName: 'SMBC Bank', aliases: ['smbc', 'sumitomo mitsui'], region: 'international-bank', country: 'Japan' },
  { slug: 'abn-amro', canonicalName: 'ABN AMRO', aliases: ['abn amro', 'abn-amro'], region: 'international-bank', country: 'Netherlands' },
  { slug: 'rabobank', canonicalName: 'Rabobank', aliases: ['rabobank'], region: 'international-bank', country: 'Netherlands' },
  { slug: 'doha', canonicalName: 'Doha Bank', aliases: ['doha bank'], region: 'international-bank', country: 'Qatar' },
  { slug: 'qnb', canonicalName: 'Qatar National Bank', aliases: ['qnb', 'qatar national bank'], region: 'international-bank', country: 'Qatar' },
  { slug: 'sberbank', canonicalName: 'Sberbank', aliases: ['sberbank'], region: 'international-bank', country: 'Russia' },
  { slug: 'natwest', canonicalName: 'NatWest', aliases: ['natwest', 'natwest group'], region: 'international-bank', country: 'United Kingdom' },
  { slug: 'dbs', canonicalName: 'DBS Bank', aliases: ['dbs', 'dbs bank', 'digibank'], region: 'international-bank', country: 'Singapore' },
  { slug: 'ocbc', canonicalName: 'OCBC Bank', aliases: ['ocbc', 'ocbc bank'], region: 'international-bank', country: 'Singapore' },
  { slug: 'uob', canonicalName: 'UOB Bank', aliases: ['uob', 'uob bank', 'united overseas bank'], region: 'international-bank', country: 'Singapore' },
  { slug: 'firstrand', canonicalName: 'FirstRand Bank', aliases: ['firstrand', 'firstrand bank'], region: 'international-bank', country: 'South Africa' },
  { slug: 'korea-bank', canonicalName: 'Industrial Bank of Korea', aliases: ['ibk', 'industrial bank of korea'], region: 'international-bank', country: 'South Korea' },
  { slug: 'hana', canonicalName: 'KEB Hana Bank', aliases: ['keb hana', 'hana bank'], region: 'international-bank', country: 'South Korea' },
  { slug: 'kookmin', canonicalName: 'Kookmin Bank', aliases: ['kookmin', 'kb kookmin', 'kookmin bank'], region: 'international-bank', country: 'South Korea' },
  { slug: 'shinhan', canonicalName: 'Shinhan Bank', aliases: ['shinhan', 'shinhan bank'], region: 'international-bank', country: 'South Korea' },
  { slug: 'woori', canonicalName: 'Woori Bank', aliases: ['woori', 'woori bank'], region: 'international-bank', country: 'South Korea' },
  { slug: 'ceylon-bank', canonicalName: 'Bank of Ceylon', aliases: ['bank of ceylon', 'ceylon bank'], region: 'international-bank', country: 'Sri Lanka' },
  { slug: 'handelsbanken', canonicalName: 'Handelsbanken', aliases: ['handelsbanken'], region: 'international-bank', country: 'Sweden' },
  { slug: 'credit-suisse', canonicalName: 'Credit Suisse', aliases: ['credit suisse'], region: 'international-bank', country: 'Switzerland' },
  { slug: 'ubs', canonicalName: 'UBS', aliases: ['ubs', 'ubs bank'], region: 'international-bank', country: 'Switzerland' },
  { slug: 'krungthai', canonicalName: 'Krung Thai Bank', aliases: ['krungthai', 'krung thai bank'], region: 'international-bank', country: 'Thailand' },
  { slug: 'adcb', canonicalName: 'Abu Dhabi Commercial Bank', aliases: ['adcb', 'abu dhabi commercial bank'], region: 'international-bank', country: 'UAE' },
  { slug: 'emirates-nbd', canonicalName: 'Emirates NBD', aliases: ['emirates nbd', 'enbd'], region: 'international-bank', country: 'UAE' },
  { slug: 'fab', canonicalName: 'First Abu Dhabi Bank', aliases: ['fab', 'first abu dhabi bank'], region: 'international-bank', country: 'UAE' },
  { slug: 'american-express', canonicalName: 'American Express', aliases: ['amex', 'american express'], region: 'international-bank', country: 'USA' },
  { slug: 'boa', canonicalName: 'Bank of America', aliases: ['boa', 'bofa', 'bank of america'], region: 'international-bank', country: 'USA' },
  { slug: 'citi', canonicalName: 'Citibank', aliases: ['citi', 'citibank', 'citigroup'], region: 'international-bank', country: 'USA' },
  { slug: 'chase', canonicalName: 'JPMorgan Chase', aliases: ['chase', 'chase bank', 'jpmorgan', 'jpmorgan chase'], region: 'international-bank', country: 'USA' },
  { slug: 'wells', canonicalName: 'Wells Fargo', aliases: ['wells fargo', 'wells fargo bank'], region: 'international-bank', country: 'USA' }
];

// Build fast deterministic lookup index once at module load
const EXACT_INDEX = new Map<string, GlobalBankCatalogEntry>();
for (const entry of GLOBAL_BANK_CATALOG) {
  EXACT_INDEX.set(entry.slug.toLowerCase(), entry);
  EXACT_INDEX.set(normalizeBankName(entry.canonicalName), entry);
  for (const alias of entry.aliases) {
    const norm = normalizeBankName(alias);
    if (norm && !EXACT_INDEX.has(norm)) {
      EXACT_INDEX.set(norm, entry);
    }
  }
}

export function buildGlobalBankLogoUrl(
  entry: GlobalBankCatalogEntry,
  baseUrl: string = DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${entry.region}/${entry.slug}.svg`;
}

/**
 * Deterministically resolves a bank name or slug to a verified auraveni/global-bank-logos catalog entry.
 */
export function findGlobalBankCatalogEntry(nameOrKey: string | null | undefined): GlobalBankCatalogEntry | null {
  if (!nameOrKey || typeof nameOrKey !== 'string') {
    return null;
  }

  const normalized = normalizeBankName(nameOrKey);
  if (!normalized) {
    return null;
  }

  // Pass 1: Exact match against slug, canonicalName, or alias
  const exact = EXACT_INDEX.get(normalized);
  if (exact) {
    return exact;
  }

  // Pass 2: Deterministic whole-phrase word-boundary match (longest unambiguous phrase wins)
  const padded = ` ${normalized} `;
  const candidates: Array<{ entry: GlobalBankCatalogEntry; phrase: string }> = [];

  for (const entry of GLOBAL_BANK_CATALOG) {
    const phrases = [normalizeBankName(entry.canonicalName), ...entry.aliases.map(a => normalizeBankName(a))];
    let bestPhraseForEntry = '';
    for (const phrase of phrases) {
      if (!phrase) continue;
      if (padded.includes(` ${phrase} `) && phrase.length > bestPhraseForEntry.length) {
        bestPhraseForEntry = phrase;
      }
    }
    if (bestPhraseForEntry) {
      candidates.push({ entry, phrase: bestPhraseForEntry });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Drop strict sub-phrase matches (e.g., "indian bank" inside "south indian bank")
  const maximal = candidates.filter(c =>
    !candidates.some(
      other =>
        other.entry.slug !== c.entry.slug &&
        ` ${other.phrase} `.includes(` ${c.phrase} `) &&
        other.phrase.length > c.phrase.length
    )
  );

  if (maximal.length === 1) {
    return maximal[0].entry;
  }

  return null;
}
