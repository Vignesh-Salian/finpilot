import { describe, it } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import {
  CompositeMerchantLogoResolver,
  KNOWN_MERCHANT_DOMAINS,
  LocalMerchantLogoResolver,
  LogoDevMerchantLogoResolver,
  findKnownMerchantDomain
} from '../src/services/merchant-logo-resolver';
import { getLogoDevPublishableToken } from '../src/config/env';
import { createApp } from '../src/app';
import { InMemoryAccountRepository } from '../src/repositories/account.repository';
import { InMemoryCategoryRepository } from '../src/repositories/category.repository';
import { InMemoryTransactionRepository } from '../src/repositories/transaction.repository';
import { InMemoryMerchantRepository } from '../src/repositories/merchant.repository';
import { LedgerService } from '../src/services/ledger.service';
import { AccountType, TransactionType } from '../src/domain/types';

describe('Logo.dev Merchant Logo Resolution (IMerchantLogoResolver)', () => {
  const TEST_PK_TOKEN = 'pk_test_publishable_token_123';

  it('maps all canonical Indian & global merchants to their verified domains', () => {
    const expectedMappings: Array<[string, string]> = [
      // Food & Dining
      ['Zomato', 'zomato.com'],
      ['Swiggy', 'swiggy.com'],
      ['Dominos', 'dominos.co.in'],
      ["McDonald's", 'mcdonaldsindia.com'],
      ['Starbucks', 'starbucks.in'],
      // Shopping & Groceries
      ['Amazon', 'amazon.in'],
      ['Blinkit', 'blinkit.com'],
      ['Zepto', 'zeptonow.com'],
      ['BigBasket', 'bigbasket.com'],
      ['Instamart', 'swiggy.com'],
      ['DMart', 'dmartindia.com'],
      // Subscriptions & Digital
      ['Netflix', 'netflix.com'],
      ['Spotify', 'spotify.com'],
      ['Google One', 'one.google.com'],
      ['YouTube', 'youtube.com'],
      ['Hotstar', 'hotstar.com'],
      ['Prime Video', 'primevideo.com'],
      ['Jio', 'jio.com'],
      ['Airtel', 'airtel.in'],
      // Investments & Utilities
      ['Zerodha', 'zerodha.com'],
      ['HDFC Mutual Fund', 'hdfcfund.com'],
      ['BESCOM', 'bescom.karnataka.gov.in']
    ];

    for (const [merchantName, expectedDomain] of expectedMappings) {
      assert.strictEqual(
        findKnownMerchantDomain(merchantName),
        expectedDomain,
        `Expected "${merchantName}" -> "${expectedDomain}"`
      );
    }

    assert.ok(Object.keys(KNOWN_MERCHANT_DOMAINS).length >= 22);
  });

  it('builds exact domain CDN URL for known merchants including raw UPI narrations', () => {
    const resolver = new LogoDevMerchantLogoResolver({ token: TEST_PK_TOKEN });

    const netflix = resolver.resolve({ canonicalName: 'Netflix' });
    assert.strictEqual(
      netflix?.logoUrl,
      `https://img.logo.dev/netflix.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const upiBlinkit = resolver.resolve({ canonicalName: 'UPI/BLINKIT/ORDER/918273' });
    assert.strictEqual(
      upiBlinkit?.logoUrl,
      `https://img.logo.dev/blinkit.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const bescom = resolver.resolve({ canonicalName: 'BESCOM ELECTRICITY BILL' });
    assert.strictEqual(
      bescom?.logoUrl,
      `https://img.logo.dev/bescom.karnataka.gov.in?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const zerodha = resolver.resolve({ canonicalName: 'Zerodha Broking' });
    assert.strictEqual(
      zerodha?.logoUrl,
      `https://img.logo.dev/zerodha.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const googleOne = resolver.resolve({ canonicalName: 'GOOGLE *Google One' });
    assert.strictEqual(
      googleOne?.logoUrl,
      `https://img.logo.dev/one.google.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
  });

  it('falls back to Logo.dev /name/{encodedName} lookup for unknown merchants', () => {
    const resolver = new LogoDevMerchantLogoResolver({ token: TEST_PK_TOKEN });

    const unmapped = resolver.resolve({ canonicalName: 'UPI-ACMEWORKSHOP-ORDER-5541' });
    assert.strictEqual(
      unmapped?.logoUrl,
      `https://img.logo.dev/name/acmeworkshop?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const blueTokai = resolver.resolve({ canonicalName: 'Blue Tokai Coffee' });
    assert.strictEqual(
      blueTokai?.logoUrl,
      `https://img.logo.dev/name/blue%20tokai%20coffee?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    // Newly mapped UPI apps & employers resolve directly to their verified domains
    assert.strictEqual(
      resolver.resolve({ canonicalName: 'GOOGLE pay' })?.logoUrl,
      `https://img.logo.dev/pay.google.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
    assert.strictEqual(
      resolver.resolve({ canonicalName: 'Rahul Bhimpay' })?.logoUrl,
      `https://img.logo.dev/bhimupi.org.in?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
    assert.strictEqual(
      resolver.resolve({ canonicalName: 'PhonePe' })?.logoUrl,
      `https://img.logo.dev/phonepe.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
    assert.strictEqual(
      resolver.resolve({ canonicalName: 'infosys' })?.logoUrl,
      `https://img.logo.dev/infosys.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
  });

  it('strictly rejects sk_ secret keys and returns null without throwing', () => {
    assert.strictEqual(getLogoDevPublishableToken('sk_secret_do_not_use'), null);
    assert.strictEqual(getLogoDevPublishableToken('SK_UPPER_SECRET'), null);
    assert.strictEqual(getLogoDevPublishableToken('pk_valid_publishable'), 'pk_valid_publishable');

    const secretResolver = new LogoDevMerchantLogoResolver({ token: 'sk_forbidden_secret_key' });
    assert.strictEqual(secretResolver.resolve({ canonicalName: 'Netflix' }), null);

    const emptyResolver = new LogoDevMerchantLogoResolver({ token: '' });
    assert.strictEqual(emptyResolver.resolve({ canonicalName: 'Netflix' }), null);
  });

  it('CompositeMerchantLogoResolver preserves local SVGs first and falls back to Logo.dev CDN', () => {
    const composite = new CompositeMerchantLogoResolver([
      new LocalMerchantLogoResolver(),
      new LogoDevMerchantLogoResolver({ token: TEST_PK_TOKEN })
    ]);

    // Local SVG wins for seeded local merchants
    const swiggy = composite.resolve({ canonicalName: 'Swiggy' });
    assert.strictEqual(swiggy?.logoUrl, '/assets/merchants/swiggy.svg');

    // Logo.dev CDN resolves non-local merchants seamlessly
    const spotify = composite.resolve({ canonicalName: 'Spotify' });
    assert.strictEqual(
      spotify?.logoUrl,
      `https://img.logo.dev/spotify.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    const hdfcMf = composite.resolve({ canonicalName: 'HDFC Mutual Fund' });
    assert.strictEqual(
      hdfcMf?.logoUrl,
      `https://img.logo.dev/hdfcfund.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );
  });

  it('seedExtendedCatalog resolves Blinkit, Netflix, Zepto, etc. with Logo.dev URLs and recognizes typos like Zomoto', () => {
    const logoResolver = new CompositeMerchantLogoResolver([
      new LocalMerchantLogoResolver(),
      new LogoDevMerchantLogoResolver({ token: TEST_PK_TOKEN })
    ]);
    const accountRepo = new InMemoryAccountRepository();
    const categoryRepo = new InMemoryCategoryRepository();
    const txRepo = new InMemoryTransactionRepository();
    const merchantRepo = new InMemoryMerchantRepository(logoResolver);
    merchantRepo.seedDefaults();
    merchantRepo.seedExtendedCatalog();

    const ledgerService = new LedgerService(accountRepo, categoryRepo, txRepo, undefined, merchantRepo, logoResolver);

    // Blinkit resolves to Blinkit with Logo.dev URL
    const blinkitRec = ledgerService.recognizeMerchant('Blinkit');
    assert.ok(blinkitRec.merchantId);
    assert.strictEqual(blinkitRec.canonicalName, 'Blinkit');
    const blinkitMerchant = ledgerService.getMerchantById(blinkitRec.merchantId);
    assert.strictEqual(
      blinkitMerchant.logoUrl,
      `https://img.logo.dev/blinkit.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
    );

    // Typo tolerance: "Zomoto" resolves to Zomato, "Blinkt" -> Blinkit, "Netflx" -> Netflix
    assert.strictEqual(ledgerService.recognizeMerchant('Zomoto').canonicalName, 'Zomato');
    assert.strictEqual(ledgerService.recognizeMerchant('Blinkt Order 42').canonicalName, 'Blinkit');
    assert.strictEqual(ledgerService.recognizeMerchant('Netflx Monthly').canonicalName, 'Netflix');

    // Truly unknown stays null
    assert.strictEqual(ledgerService.recognizeMerchant('Local Corner Hardware Shop').merchantId, null);
  });

  it('backfillTransactionMerchants updates existing Unknown transactions for Blinkit and Zomoto without altering balances', () => {
    const logoResolver = new CompositeMerchantLogoResolver([
      new LocalMerchantLogoResolver(),
      new LogoDevMerchantLogoResolver({ token: TEST_PK_TOKEN })
    ]);
    const accountRepo = new InMemoryAccountRepository();
    const categoryRepo = new InMemoryCategoryRepository();
    const txRepo = new InMemoryTransactionRepository();
    const merchantRepo = new InMemoryMerchantRepository(logoResolver);
    merchantRepo.seedDefaults();

    const ledgerService = new LedgerService(accountRepo, categoryRepo, txRepo, undefined, merchantRepo, logoResolver);
    const acc = ledgerService.createAccount({
      name: 'HDFC Savings',
      type: AccountType.SAVINGS,
      initialBalancePaise: 500000
    });

    // Record Blinkit BEFORE extended catalog is seeded -> merchantId starts undefined (Unknown)
    const blinkitTx = ledgerService.recordTransaction({
      accountId: acc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 35000,
      date: '2026-12-24',
      description: 'Blinkit'
    });
    assert.strictEqual(blinkitTx.merchantId, undefined);

    // Explicitly create an unlinked Zomoto transaction directly in repo to simulate pre-upgrade Unknown data
    const zomotoTx = txRepo.create({
      accountId: acc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 25000,
      currency: 'INR',
      date: '2026-12-24',
      description: 'Zomoto'
    });
    assert.strictEqual(zomotoTx.merchantId, undefined);

    const unknownTx = ledgerService.recordTransaction({
      accountId: acc.id,
      type: TransactionType.EXPENSE,
      amountPaise: 10000,
      date: '2026-12-24',
      description: 'Neighborhood Tailor'
    });

    const balanceBefore = ledgerService.getAccountById(acc.id).balancePaise;

    // Seed extended catalog and run backfill
    merchantRepo.seedExtendedCatalog();
    const result = ledgerService.backfillTransactionMerchants();

    assert.strictEqual(result.updated, 2);
    assert.ok(result.updatedIds.includes(blinkitTx.id));
    assert.ok(result.updatedIds.includes(zomotoTx.id));

    const updatedBlinkit = txRepo.findById(blinkitTx.id)!;
    const updatedZomoto = txRepo.findById(zomotoTx.id)!;
    const stillUnknown = txRepo.findById(unknownTx.id)!;

    assert.strictEqual(ledgerService.getMerchantById(updatedBlinkit.merchantId!).canonicalName, 'Blinkit');
    assert.strictEqual(ledgerService.getMerchantById(updatedZomoto.merchantId!).canonicalName, 'Zomato');
    assert.strictEqual(stillUnknown.merchantId, undefined);
    // Raw descriptions & balances untouched
    assert.strictEqual(updatedBlinkit.description, 'Blinkit');
    assert.strictEqual(updatedZomoto.description, 'Zomoto');
    assert.strictEqual(ledgerService.getAccountById(acc.id).balancePaise, balanceBefore);
  });

  it('maps immediate brands slice -> slice.bank.in and ltm/ltimindtree -> ltm.com', () => {
    assert.strictEqual(findKnownMerchantDomain('slice'), 'slice.bank.in');
    assert.strictEqual(findKnownMerchantDomain('slice bank'), 'slice.bank.in');
    assert.strictEqual(findKnownMerchantDomain('sliceit'), 'sliceit.com');
    assert.strictEqual(findKnownMerchantDomain('LTM'), 'ltm.com');
    assert.strictEqual(findKnownMerchantDomain('LTIMindtree'), 'ltm.com');
    assert.strictEqual(findKnownMerchantDomain('LTI Mindtree'), 'ltm.com');
    assert.strictEqual(findKnownMerchantDomain('Rahul'), null);
  });

  it('proxies GET /api/brands/search using server-side sk_ secret key without leaking sk_, and persists selected brandDomain on transactions', async () => {
    const prevSecret = process.env.LOGO_DEV_SECRET_KEY;
    const prevToken = process.env.LOGO_DEV_TOKEN;
    const origFetch = globalThis.fetch;

    process.env.LOGO_DEV_TOKEN = TEST_PK_TOKEN;
    process.env.LOGO_DEV_SECRET_KEY = 'sk_unit_test_secret_never_leak';

    let capturedAuthHeader = '';
    let capturedUpstreamUrl = '';

    globalThis.fetch = (async (input: any, init?: any) => {
      const urlStr = typeof input === 'string' ? input : String(input);
      if (urlStr.startsWith('https://api.logo.dev/v2/search')) {
        capturedUpstreamUrl = urlStr;
        capturedAuthHeader = init?.headers?.Authorization || '';
        return new Response(
          JSON.stringify({
            data: [
              { name: 'slice', domain: 'slice.bank.in', logo_url: 'https://img.logo.dev/slice.bank.in?token=pk_upstream' },
              { name: 'LTM', domain: 'ltm.com', logo_url: 'https://img.logo.dev/ltm.com?token=pk_upstream' }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return origFetch(input, init);
    }) as typeof fetch;

    const { app } = createApp();
    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Short query (<2 chars) returns empty data without calling upstream
      const shortRes = await origFetch(`${baseUrl}/api/brands/search?q=s`);
      assert.strictEqual(shortRes.status, 200);
      const shortJson: any = await shortRes.json();
      assert.deepStrictEqual(shortJson, { data: [] });
      assert.strictEqual(capturedUpstreamUrl, '');

      // 2. Valid query calls Logo.dev v2 Search API with server-side Bearer sk_ and returns pk_-safe logo_url
      const searchRes = await origFetch(`${baseUrl}/api/brands/search?q=slice`);
      assert.strictEqual(searchRes.status, 200);
      const searchBodyText = await searchRes.text();
      assert.ok(!searchBodyText.includes('sk_unit_test_secret_never_leak'), 'Secret key must never appear in response');
      const searchJson = JSON.parse(searchBodyText);
      assert.strictEqual(capturedAuthHeader, 'Bearer sk_unit_test_secret_never_leak');
      assert.ok(capturedUpstreamUrl.includes('method=typeahead&limit=8'));
      assert.strictEqual(searchJson.data[0].name, 'slice');
      assert.strictEqual(searchJson.data[0].domain, 'slice.bank.in');
      assert.strictEqual(
        searchJson.data[0].logo_url,
        `https://img.logo.dev/slice.bank.in?token=${TEST_PK_TOKEN}&format=png&fallback=404`
      );

      // 3. Record Salary income with user-selected brandDomain (LTM) and Expense with slice, plus free-text Rahul
      const accsRes = await origFetch(`${baseUrl}/api/accounts`);
      const accs: any[] = await accsRes.json();
      const catsRes = await origFetch(`${baseUrl}/api/categories`);
      const cats: any[] = await catsRes.json();
      const salaryCat = cats.find(c => c.type === 'INCOME' && c.name === 'Salary');
      const otherIncCat = cats.find(c => c.type === 'INCOME' && c.name === 'Other Income');
      const accountId = accs[0].id;

      const ltmPost = await origFetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          type: 'INCOME',
          categoryId: salaryCat?.id,
          amountPaise: 5000000,
          date: '2026-12-24',
          description: 'LTM',
          brandDomain: 'ltm.com',
          brandName: 'LTM'
        })
      });
      assert.strictEqual(ltmPost.status, 201);

      const slicePost = await origFetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          type: 'EXPENSE',
          amountPaise: 15000,
          date: '2026-12-24',
          description: 'slice'
        })
      });
      assert.strictEqual(slicePost.status, 201);

      const rahulPost = await origFetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          type: 'INCOME',
          categoryId: otherIncCat?.id,
          amountPaise: 30000,
          date: '2026-12-24',
          description: 'Rahul'
        })
      });
      assert.strictEqual(rahulPost.status, 201);

      const txsRes = await origFetch(`${baseUrl}/api/transactions`);
      assert.strictEqual(txsRes.status, 200);
      const txs: any[] = await txsRes.json();

      const ltmTx = txs.find(t => t.description === 'LTM');
      assert.ok(ltmTx);
      assert.strictEqual(ltmTx.merchantDomain, 'ltm.com');
      assert.strictEqual(
        ltmTx.merchantLogoUrl,
        `https://img.logo.dev/ltm.com?token=${TEST_PK_TOKEN}&format=png&fallback=404`
      );

      const sliceTx = txs.find(t => t.description === 'slice');
      assert.ok(sliceTx);
      assert.strictEqual(sliceTx.merchantDomain, 'slice.bank.in');
      assert.strictEqual(
        sliceTx.merchantLogoUrl,
        `https://img.logo.dev/slice.bank.in?token=${TEST_PK_TOKEN}&format=png&fallback=404`
      );

      const rahulTx = txs.find(t => t.description === 'Rahul');
      assert.ok(rahulTx);
      assert.strictEqual(rahulTx.merchantName, null);
      assert.strictEqual(rahulTx.merchantLogoUrl, null);
      assert.strictEqual(rahulTx.merchantDomain, null);
    } finally {
      server.close();
      globalThis.fetch = origFetch;
      if (prevSecret === undefined) delete process.env.LOGO_DEV_SECRET_KEY;
      else process.env.LOGO_DEV_SECRET_KEY = prevSecret;
      if (prevToken === undefined) delete process.env.LOGO_DEV_TOKEN;
      else process.env.LOGO_DEV_TOKEN = prevToken;
    }
  });
});
