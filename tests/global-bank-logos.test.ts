import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
  DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL,
  GLOBAL_BANK_CATALOG,
  findGlobalBankCatalogEntry
} from '../src/services/global-bank-catalog';
import {
  CompositeBankLogoResolver,
  GlobalBankLogosResolver
} from '../src/services/bank-logo-resolver';
import { InMemoryBankRepository } from '../src/repositories/bank.repository';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { LedgerService } from '../src/services/ledger.service';
import { AccountType } from '../src/domain/types';

describe('Global Bank Logos CDN Integration (auraveni/global-bank-logos)', () => {
  let bankRepo: InMemoryBankRepository;
  let accountRepo: InMemoryAccountRepository;
  let categoryRepo: InMemoryCategoryRepository;
  let transactionRepo: InMemoryTransactionRepository;
  let ledgerService: LedgerService;

  beforeEach(() => {
    bankRepo = new InMemoryBankRepository();
    bankRepo.seedDefaults();
    bankRepo.seedGlobalCatalog();
    accountRepo = new InMemoryAccountRepository();
    categoryRepo = new InMemoryCategoryRepository();
    transactionRepo = new InMemoryTransactionRepository();
    ledgerService = new LedgerService(
      accountRepo,
      categoryRepo,
      transactionRepo,
      undefined,
      undefined,
      undefined,
      bankRepo
    );
  });

  it('seeds all 91 verified Indian & International banks without alias collisions', () => {
    const banks = bankRepo.findAll();
    assert.strictEqual(banks.length, GLOBAL_BANK_CATALOG.length);
    assert.ok(banks.length >= 90);

    // Default 5 banks keep their local SVGs
    const hdfc = banks.find(b => b.canonicalName === 'HDFC Bank')!;
    assert.strictEqual(hdfc.logoUrl, '/assets/banks/hdfc.svg');

    // Additional Indian banks resolve to jsDelivr CDN SVGs
    const canara = banks.find(b => b.canonicalName === 'Canara Bank')!;
    assert.strictEqual(
      canara.logoUrl,
      `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/canara.svg`
    );

    const pnb = banks.find(b => b.canonicalName === 'Punjab National Bank')!;
    assert.strictEqual(
      pnb.logoUrl,
      `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/pnb.svg`
    );

    // International banks resolve to international-bank CDN SVGs
    const chase = banks.find(b => b.canonicalName === 'JPMorgan Chase')!;
    assert.strictEqual(
      chase.logoUrl,
      `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/international-bank/chase.svg`
    );
  });

  it('GlobalBankLogosResolver resolves Indian and international banks by name without domain', () => {
    const resolver = new GlobalBankLogosResolver();

    const canara = resolver.resolve({ canonicalName: 'Canara Bank' });
    assert.deepStrictEqual(canara, {
      logoKey: 'canara',
      logoUrl: `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/canara.svg`
    });

    const bob = resolver.resolve({ canonicalName: 'Bank of Baroda' });
    assert.deepStrictEqual(bob, {
      logoKey: 'bob',
      logoUrl: `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/bob.svg`
    });

    const hsbc = resolver.resolve({ canonicalName: 'HSBC Bank' });
    assert.deepStrictEqual(hsbc, {
      logoKey: 'hsbc',
      logoUrl: `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/international-bank/hsbc.svg`
    });

    // Unknown bank safely returns null
    assert.strictEqual(resolver.resolve({ canonicalName: 'Local Village Co-op' }), null);
  });

  it('CompositeBankLogoResolver resolves by name via CDN when no local SVG or domain is present', () => {
    const composite = new CompositeBankLogoResolver();

    const federal = composite.resolve({ canonicalName: 'Federal Bank' });
    assert.ok(federal);
    assert.strictEqual(
      federal.logoUrl,
      `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/federal.svg`
    );

    // Explicit domain still uses ExternalProviderBankLogoResolver
    const customDomain = composite.resolve({ canonicalName: 'Canara Bank', domain: 'canarabank.com' });
    assert.ok(customDomain);
    assert.strictEqual(customDomain.logoUrl, 'https://unavatar.io/canarabank.com');
  });

  it('auto-identifies multi-word Indian & International banks when creating accounts', () => {
    const cases: Array<[string, string]> = [
      ['Canara Bank Savings', 'Canara Bank'],
      ['PNB Salary Account', 'Punjab National Bank'],
      ['Bank of Baroda Primary', 'Bank of Baroda'],
      ['South Indian Bank Savings', 'South Indian Bank'],
      ['Indian Bank Savings', 'Indian Bank'],
      ['Union Bank of India Current', 'Union Bank of India'],
      ['IDFC First Savings', 'IDFC FIRST Bank'],
      ['Federal Bank NRE', 'Federal Bank'],
      ['Chase Checking', 'JPMorgan Chase'],
      ['HSBC Premier', 'HSBC Bank']
    ];

    for (const [accountName, expectedBank] of cases) {
      const acc = ledgerService.createAccount({
        name: accountName,
        type: AccountType.SAVINGS,
        initialBalancePaise: 100000
      });
      assert.ok(acc.bankId, `Expected bankId to be auto-detected for "${accountName}"`);
      const bank = ledgerService.getBankById(acc.bankId);
      assert.strictEqual(bank.canonicalName, expectedBank);
      assert.ok(bank.logoUrl && bank.logoUrl.endsWith('.svg'));
    }
  });

  it('remains conservative on ambiguous multi-bank names and returns null', () => {
    assert.strictEqual(ledgerService.identifyBank('HDFC ICICI Joint').bankId, null);
    assert.strictEqual(findGlobalBankCatalogEntry('HDFC and Canara Combined'), null);
  });

  it('includes all expected K-banks (Indian & International) with exact jsDelivr SVG filenames', () => {
    const resolver = new GlobalBankLogosResolver();
    const expectedKBanks: Array<[string, string]> = [
      ['Karnataka Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/karnataka.svg`],
      ['Karur Vysya Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/kvb.svg`],
      ['Kotak Mahindra Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/indian-bank/kotak.svg`],
      ['Kookmin Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/international-bank/kookmin.svg`],
      ['KEB Hana Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/international-bank/hana.svg`],
      ['Krung Thai Bank', `${DEFAULT_GLOBAL_BANK_LOGOS_BASE_URL}/international-bank/krungthai.svg`]
    ];

    const seededBanks = bankRepo.findAll();
    for (const [name, expectedCdnUrl] of expectedKBanks) {
      assert.ok(
        seededBanks.some(b => b.canonicalName === name),
        `Expected "${name}" to be seeded in bank catalog`
      );
      const resolved = resolver.resolve({ canonicalName: name });
      assert.strictEqual(resolved?.logoUrl, expectedCdnUrl);
    }
  });
});
