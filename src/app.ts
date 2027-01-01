import express, { Request, Response } from 'express';
import path from 'path';
import { LedgerService } from './services/ledger.service';
import { InMemoryAccountRepository } from './repositories/account.repository';
import { InMemoryCategoryRepository } from './repositories/category.repository';
import { InMemoryTransactionRepository } from './repositories/transaction.repository';
import { InMemoryBudgetRepository } from './repositories/budget.repository';
import { InMemoryMerchantRepository } from './repositories/merchant.repository';
import { InMemoryBankRepository } from './repositories/bank.repository';
import { InMemorySubscriptionRepository } from './repositories/subscription.repository';
import { SubscriptionService } from './services/subscription.service';
import { InMemoryDepositRepository } from './repositories/deposit.repository';
import { DepositService } from './services/deposit.service';
import { InMemoryInvestmentRepository } from './repositories/investment.repository';
import { InvestmentService } from './services/investment.service';
import { InMemoryPropertyRepository } from './repositories/property.repository';
import { PropertyService } from './services/property.service';
import { InMemoryLoanRepository } from './repositories/loan.repository';
import { LoanService } from './services/loan.service';
import { InMemoryNetWorthRepository } from './repositories/net-worth.repository';
import { NetWorthService } from './services/net-worth.service';
import { InMemoryGoalRepository } from './repositories/goal.repository';
import { GoalHealthService } from './services/goal-health.service';
import { ReportingService } from './services/reporting.service';
import {
  createInternalCfoAuthMiddleware,
  InternalAuthenticatedRequest,
  InternalCfoAuthOptions
} from './services/internal-auth.middleware';
import {
  createCaBridgeRouter,
  createCaUiProxyHandler,
  CaBridgeOptions
} from './services/ca-bridge.service';
import {
  ALLOWED_LOGO_PROXY_MIME_TYPES,
  MAX_LOGO_PROXY_BYTES,
  assertSafeLogoUrl,
  validatePublicLogoProxyDomain
} from './services/url-validation';
import { CompositeBankLogoResolver } from './services/bank-logo-resolver';
import { loadEnv, getLogoDevPublishableToken, getLogoDevSecretKey } from './config/env';
import {
  CompositeMerchantLogoResolver,
  KNOWN_MERCHANT_DOMAINS,
  findKnownMerchantDomain
} from './services/merchant-logo-resolver';
import { normalizeMerchantName } from './services/merchant-normalizer';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
  InsufficientFundsError,
  BudgetCapacityExceededError
} from './domain/errors';
import {
  AccountType,
  DepositStatus,
  DepositType,
  GoalLifecycleState,
  GoalPriority,
  GoalStatus,
  GoalType,
  InvestmentAssetClass,
  LoanStatus,
  LoanType,
  PropertyStatus,
  PropertyType,
  ReportStatementKind,
  SubscriptionStatus,
  TransactionType
} from './domain/types';

export function createApp(
  options: {
    caBridge?: CaBridgeOptions;
    internalCfoAuth?: InternalCfoAuthOptions;
    logoProxyFetch?: typeof fetch;
  } = {}
) {
  loadEnv();
  const app = express();
  app.disable('x-powered-by');

  // Baseline security headers (Track A1 local hardening; inline script/style extraction deferred to Track B)
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data:; connect-src 'self' http://127.0.0.1:8000 http://localhost:8000; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
    );
    next();
  });

  app.use('/api/v1/ca/ingestion', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '256kb' }));
  app.use(
    express.static(path.join(__dirname, 'public'), {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        }
      }
    })
  );

  const accountRepo = new InMemoryAccountRepository();
  const categoryRepo = new InMemoryCategoryRepository();
  const transactionRepo = new InMemoryTransactionRepository();
  const budgetRepo = new InMemoryBudgetRepository();
  const merchantLogoResolver = new CompositeMerchantLogoResolver();
  const merchantRepo = new InMemoryMerchantRepository(merchantLogoResolver);
  merchantRepo.seedDefaults();
  merchantRepo.seedExtendedCatalog();
  const bankRepo = new InMemoryBankRepository();
  bankRepo.seedDefaults();
  bankRepo.seedGlobalCatalog();
  const bankLogoResolver = new CompositeBankLogoResolver();
  const subscriptionRepo = new InMemorySubscriptionRepository();
  const depositRepo = new InMemoryDepositRepository();
  const ledgerService = new LedgerService(
    accountRepo,
    categoryRepo,
    transactionRepo,
    budgetRepo,
    merchantRepo,
    merchantLogoResolver,
    bankRepo,
    bankLogoResolver,
    subscriptionRepo,
    depositRepo
  );
  const subscriptionService = new SubscriptionService(
    subscriptionRepo,
    accountRepo,
    categoryRepo,
    merchantRepo
  );
  const depositService = new DepositService(
    depositRepo,
    accountRepo,
    bankRepo,
    bankLogoResolver
  );
  const investmentRepo = new InMemoryInvestmentRepository();
  const investmentService = new InvestmentService(investmentRepo);
  const propertyRepo = new InMemoryPropertyRepository();
  const propertyService = new PropertyService(propertyRepo);
  const loanRepo = new InMemoryLoanRepository();
  const loanService = new LoanService(
    loanRepo,
    accountRepo,
    bankRepo,
    bankLogoResolver,
    propertyRepo
  );
  const netWorthRepo = new InMemoryNetWorthRepository();
  const netWorthService = new NetWorthService(
    netWorthRepo,
    accountRepo,
    depositService,
    investmentService,
    propertyService,
    loanService
  );
  const goalRepo = new InMemoryGoalRepository();
  const goalHealthService = new GoalHealthService(
    goalRepo,
    accountRepo,
    depositRepo,
    investmentRepo,
    ledgerService,
    depositService,
    investmentService,
    loanService,
    netWorthService
  );
  const reportingService = new ReportingService(
    ledgerService,
    subscriptionService,
    depositService,
    investmentService,
    propertyService,
    loanService,
    netWorthService,
    goalHealthService
  );
  const internalCfoAuthMiddleware = createInternalCfoAuthMiddleware(options.internalCfoAuth);

  // Seed standard dev accounts: link HDFC Savings to HDFC Bank, leave Cash Wallet unlinked
  ledgerService.createAccount({ name: 'HDFC Savings', type: AccountType.SAVINGS, initialBalancePaise: 0, currency: 'INR' });
  ledgerService.createAccount({ name: 'Cash Wallet', type: AccountType.CASH_WALLET, initialBalancePaise: 0, currency: 'INR' });

  // 0. Session-Ready Current User Endpoint (Lightweight dev profile — no login wall yet)
  app.get('/api/auth/me', (_req: Request, res: Response) => {
    const rawName = process.env.FINPILOT_DEV_USER_NAME;
    const displayName = rawName !== undefined ? (rawName.trim() || null) : 'Vignesh';
    const role = (process.env.FINPILOT_DEV_USER_ROLE || 'USER').toUpperCase();
    const email = process.env.FINPILOT_DEV_USER_EMAIL || null;
    res.json({ displayName, role, email });
  });

  // 1. Accounts API
  app.get('/api/accounts', (req: Request, res: Response) => {
    res.json(ledgerService.getAccounts());
  });

  app.get('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      const account = ledgerService.getAccountById(req.params.id as string);
      res.json(account);
    } catch (err: any) {
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/accounts', (req: Request, res: Response) => {
    try {
      const account = ledgerService.createAccount(req.body);
      res.status(201).json(account);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateAccount(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/accounts/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteAccount(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 2. Categories API
  app.get('/api/categories', (req: Request, res: Response) => {
    res.json(ledgerService.getCategories());
  });

  app.post('/api/categories', (req: Request, res: Response) => {
    try {
      const category = ledgerService.createCategory(req.body);
      res.status(201).json(category);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/categories/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateCategory(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/categories/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteCategory(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Helper: extract clean domain from a Logo.dev image URL
  function extractLogoDevDomain(url?: string | null): string | null {
    if (!url || typeof url !== 'string') return null;
    const m = /^https:\/\/img\.logo\.dev\/([a-z0-9.-]+\.[a-z]{2,})(?:\?|$)/i.exec(url.trim());
    return m ? m[1].toLowerCase() : null;
  }

  // Helper: ensure a user-selected live brand (domain + logo) is persisted as a canonical Merchant
  function resolveOrCreateBrandMerchant(body: any): string | undefined {
    const rawDomain = typeof body?.brandDomain === 'string' ? body.brandDomain.trim().toLowerCase() : '';
    if (!rawDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(rawDomain)) {
      return undefined;
    }

    const pkToken = getLogoDevPublishableToken();
    const safeLogoUrl = pkToken
      ? `https://img.logo.dev/${encodeURIComponent(rawDomain)}?token=${encodeURIComponent(pkToken)}&format=png&fallback=404`
      : `https://logos.hunter.io/${encodeURIComponent(rawDomain)}`;

    const rawName = (typeof body?.brandName === 'string' && body.brandName.trim())
      ? body.brandName.trim()
      : (typeof body?.description === 'string' && body.description.trim() ? body.description.trim() : rawDomain);

    const normKey = normalizeMerchantName(rawName);
    if (!normKey) return undefined;

    const existing = merchantRepo.findByNormalizedKey(normKey);
    if (existing) {
      if (!existing.logoUrl) {
        merchantRepo.update(existing.id, {
          logoKey: `logodev_domain_${rawDomain.replace(/[^a-z0-9]/gi, '_')}`,
          logoUrl: safeLogoUrl
        });
      }
      return existing.id;
    }

    try {
      const created = merchantRepo.create({
        canonicalName: rawName,
        logoKey: `logodev_domain_${rawDomain.replace(/[^a-z0-9]/gi, '_')}`,
        logoUrl: safeLogoUrl
      });
      return created.id;
    } catch {
      return undefined;
    }
  }

  // 3. Transactions API
  app.post('/api/transactions/backfill-merchants', (_req: Request, res: Response) => {
    const result = ledgerService.backfillTransactionMerchants();
    res.json(result);
  });

  app.get('/api/transactions', (req: Request, res: Response) => {
    const accountId = req.query.accountId as string | undefined;
    const txs = ledgerService.getTransactions(accountId);
    const merchantMap = new Map(ledgerService.getMerchants().map(m => [m.id, m]));
    const enriched = txs.map(tx => {
      if (tx.type === TransactionType.TRANSFER) {
        return { ...tx, merchantName: null, merchantLogoUrl: null, merchantDomain: null };
      }
      let merchant = tx.merchantId ? merchantMap.get(tx.merchantId) : undefined;
      if (!merchant && tx.description) {
        const rec = ledgerService.recognizeMerchant(tx.description);
        if (rec.merchantId) {
          merchant = merchantMap.get(rec.merchantId);
        }
      }
      let resolvedLogo = merchant
        ? (merchant.logoUrl ? { logoKey: merchant.logoKey || merchant.normalizedKey, logoUrl: merchant.logoUrl } : ledgerService.resolveMerchantLogo(merchant))
        : null;
      const matchedDomain =
        extractLogoDevDomain(resolvedLogo?.logoUrl) ||
        (merchant ? findKnownMerchantDomain(merchant.canonicalName) : null) ||
        (tx.description ? findKnownMerchantDomain(tx.description) : null);
      if (!resolvedLogo && matchedDomain && tx.description) {
        resolvedLogo = ledgerService.resolveMerchantLogo({ canonicalName: tx.description });
      }
      return {
        ...tx,
        merchantName: merchant ? merchant.canonicalName : null,
        merchantLogoUrl: resolvedLogo ? resolvedLogo.logoUrl : null,
        merchantDomain: matchedDomain || null
      };
    });
    res.json(enriched);
  });

  app.post('/api/transactions', (req: Request, res: Response) => {
    try {
      const dto = { ...req.body };
      if (!dto.merchantId && dto.brandDomain && dto.type !== TransactionType.TRANSFER) {
        const resolvedBrandId = resolveOrCreateBrandMerchant(dto);
        if (resolvedBrandId) {
          dto.merchantId = resolvedBrandId;
        }
      }
      const tx = ledgerService.recordTransaction(dto);
      res.status(201).json(tx);
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/transactions/:id', (req: Request, res: Response) => {
    try {
      const dto = { ...req.body };
      if (!dto.merchantId && dto.brandDomain && dto.type !== TransactionType.TRANSFER) {
        const resolvedBrandId = resolveOrCreateBrandMerchant(dto);
        if (resolvedBrandId) {
          dto.merchantId = resolvedBrandId;
        }
      }
      const updated = ledgerService.updateTransaction(req.params.id as string, dto);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/transactions/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteTransaction(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof InsufficientFundsError) {
        return res.status(400).json({
          error: err.message,
          code: 'INSUFFICIENT_FUNDS',
          availableBalancePaise: err.availableBalancePaise,
          attemptedAmountPaise: err.attemptedAmountPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 4. Cash Flow Summary API (Milestone 2)
  app.get('/api/cash-flow', (req: Request, res: Response) => {
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    res.json(ledgerService.getCashFlowSummary(startDate, endDate));
  });

  // 5. Category Summary API (Milestone 2)
  app.get('/api/category-summary', (req: Request, res: Response) => {
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    res.json(ledgerService.getCategorySummary(startDate, endDate));
  });

  // 6. Budgets API (Milestone 2 & Affordability Rules)
  app.get('/api/budgets/capacity', (req: Request, res: Response) => {
    const month = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    res.json(ledgerService.getBudgetCapacity(month));
  });

  app.get('/api/budgets', (req: Request, res: Response) => {
    const month = req.query.month as string | undefined;
    if (month && req.query.progress === 'true') {
      return res.json(ledgerService.getBudgetProgress(month));
    }
    res.json(ledgerService.getBudgets(month));
  });

  app.post('/api/budgets', (req: Request, res: Response) => {
    try {
      const budget = ledgerService.createBudget(req.body);
      res.status(201).json(budget);
    } catch (err: any) {
      if (err instanceof BudgetCapacityExceededError) {
        return res.status(400).json({
          error: err.message,
          code: err.code,
          reason: err.reason,
          reasons: err.reasons,
          monthlyIncomePaise: err.monthlyIncomePaise,
          availableCashPaise: err.availableCashPaise,
          existingBudgetedPaise: err.existingBudgetedPaise,
          proposedBudgetPaise: err.proposedBudgetPaise,
          totalPlannedBudgetPaise: err.totalPlannedBudgetPaise,
          maximumAllowedPaise: err.maximumAllowedPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/budgets/:id', (req: Request, res: Response) => {
    try {
      const updated = ledgerService.updateBudget(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof BudgetCapacityExceededError) {
        return res.status(400).json({
          error: err.message,
          code: err.code,
          reason: err.reason,
          reasons: err.reasons,
          monthlyIncomePaise: err.monthlyIncomePaise,
          availableCashPaise: err.availableCashPaise,
          existingBudgetedPaise: err.existingBudgetedPaise,
          proposedBudgetPaise: err.proposedBudgetPaise,
          totalPlannedBudgetPaise: err.totalPlannedBudgetPaise,
          maximumAllowedPaise: err.maximumAllowedPaise,
          shortfallPaise: err.shortfallPaise
        });
      }
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/budgets/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteBudget(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Live Brand Search Proxy (Logo.dev v2 Search API — uses server-side sk_ secret key, never exposed to client)
  const brandSearchCache = new Map<string, { expiresAt: number; data: Array<{ name: string; domain: string; logo_url: string }> }>();
  const BRAND_SEARCH_TTL_MS = 5 * 60 * 1000;
  const BRAND_SEARCH_MAX_ENTRIES = 500;

  function setBrandSearchCache(
    key: string,
    data: Array<{ name: string; domain: string; logo_url: string }>
  ) {
    const now = Date.now();
    if (brandSearchCache.size >= BRAND_SEARCH_MAX_ENTRIES) {
      for (const [k, v] of brandSearchCache.entries()) {
        if (v.expiresAt <= now) {
          brandSearchCache.delete(k);
        }
      }
      while (brandSearchCache.size >= BRAND_SEARCH_MAX_ENTRIES) {
        const oldestKey = brandSearchCache.keys().next().value;
        if (oldestKey === undefined) break;
        brandSearchCache.delete(oldestKey);
      }
    }
    brandSearchCache.set(key, {
      expiresAt: now + BRAND_SEARCH_TTL_MS,
      data
    });
  }

  app.get('/api/brands/search', async (req: Request, res: Response) => {
    const q = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      return res.json({ data: [] });
    }

    const cacheKey = q.toLowerCase();
    const cached = brandSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: cached.data });
    }

    const secretKey = getLogoDevSecretKey();
    const pkToken = getLogoDevPublishableToken();

    if (!secretKey) {
      return res.json({ data: [] });
    }

    try {
      const url = `https://api.logo.dev/v2/search?q=${encodeURIComponent(q)}&method=typeahead&limit=8`;
      const upstream = await fetch(url, {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: 'application/json'
        }
      });

      if (!upstream.ok) {
        return res.json({ data: [] });
      }

      const payload: any = await upstream.json();
      const rawItems: any[] = Array.isArray(payload?.data) ? payload.data : [];

      const items = rawItems
        .filter(item => item && typeof item.domain === 'string' && item.domain.trim() !== '')
        .map(item => {
          const domain = item.domain.trim().toLowerCase();
          const name = (typeof item.name === 'string' && item.name.trim()) ? item.name.trim() : domain;
          // Always construct browser-safe logo_url using publishable pk_ token (never sk_)
          const logo_url = pkToken
            ? `https://img.logo.dev/${encodeURIComponent(domain)}?token=${encodeURIComponent(pkToken)}&format=png&fallback=404`
            : `https://logos.hunter.io/${encodeURIComponent(domain)}`;
          return { name, domain, logo_url };
        });

      setBrandSearchCache(cacheKey, items);

      return res.json({ data: items });
    } catch {
      // Non-blocking: upstream network failures never break the app
      return res.json({ data: [] });
    }
  });

  // 5. Merchants API (Milestone 3 & 3.1)
  // IMPORTANT: /api/merchants/recognize, /api/merchants/categorize, and /api/merchants/logo MUST be registered BEFORE /api/merchants/:id
  app.get('/api/config/logos', (_req: Request, res: Response) => {
    res.json({
      logoDevToken: getLogoDevPublishableToken(),
      merchantDomains: KNOWN_MERCHANT_DOMAINS
    });
  });

  app.get('/api/merchants/logo', (req: Request, res: Response) => {
    const name = typeof req.query?.name === 'string' ? req.query.name.trim() : '';
    if (!name) {
      return res.json({ logoKey: null, logoUrl: null });
    }
    const resolved = ledgerService.resolveMerchantLogo({ canonicalName: name });
    return res.json(resolved || { logoKey: null, logoUrl: null });
  });

  app.post('/api/merchants/recognize', (req: Request, res: Response) => {
    const description = typeof req.body?.description === 'string' ? req.body.description : '';
    const result = ledgerService.recognizeMerchant(description);
    res.json(result);
  });

  app.post('/api/merchants/categorize', (req: Request, res: Response) => {
    const description = typeof req.body?.description === 'string' ? req.body.description : '';
    const result = ledgerService.categorizeMerchant(description);
    res.json(result);
  });

  app.get('/api/merchants', (req: Request, res: Response) => {
    res.json(ledgerService.getMerchants());
  });

  app.post('/api/merchants', (req: Request, res: Response) => {
    try {
      if (req.body?.logoUrl !== undefined && req.body?.logoUrl !== null && req.body?.logoUrl !== '') {
        assertSafeLogoUrl(req.body.logoUrl, 'logoUrl');
      }
      const merchant = ledgerService.createMerchant(req.body);
      res.status(201).json(merchant);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/merchants/:id', (req: Request, res: Response) => {
    try {
      const merchant = ledgerService.getMerchantById(req.params.id as string);
      res.json(merchant);
    } catch (err: any) {
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/merchants/:id', (req: Request, res: Response) => {
    try {
      if (req.body?.logoUrl !== undefined && req.body?.logoUrl !== null && req.body?.logoUrl !== '') {
        assertSafeLogoUrl(req.body.logoUrl, 'logoUrl');
      }
      const updated = ledgerService.updateMerchant(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/merchants/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteMerchant(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 6. Banks API (Milestone 3.2 & M3.2.1)
  app.post('/api/banks/identify', (req: Request, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const result = ledgerService.identifyBank(name);
    res.json(result);
  });

  // Secure server-side logo proxy protecting private provider API keys (strict MIME/size/domain guard)
  const logoProxyFetch = options.logoProxyFetch || fetch;

  app.get('/api/banks/logo-proxy', async (req: Request, res: Response) => {
    let cleanDomain: string;
    try {
      cleanDomain = validatePublicLogoProxyDomain(req.query?.domain);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Invalid domain parameter' });
    }

    const apiKey = process.env.BANK_LOGO_API_KEY;
    const template = process.env.BANK_LOGO_PROVIDER_URL_TEMPLATE || 'https://unavatar.io/{domain}';
    const targetUrl = template
      .replace('{domain}', encodeURIComponent(cleanDomain))
      .replace('{apiKey}', apiKey || '');

    try {
      const response = await logoProxyFetch(targetUrl, {
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) {
        return res.status(404).json({ error: 'Logo not found' });
      }

      const rawContentType = response.headers.get('content-type') || '';
      const baseMime = rawContentType.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_LOGO_PROXY_MIME_TYPES.has(baseMime)) {
        return res.status(415).json({
          error: 'Unsupported logo media type; only raster images (PNG, JPEG, WebP, ICO) are permitted.'
        });
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredBytes = Number(contentLengthHeader);
        if (Number.isFinite(declaredBytes) && declaredBytes > MAX_LOGO_PROXY_BYTES) {
          return res.status(413).json({ error: 'Remote logo exceeds the 256 KB maximum size limit.' });
        }
      }

      let payloadBuffer: Buffer;
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_LOGO_PROXY_BYTES) {
              try {
                await reader.cancel();
              } catch {
                // ignore cancellation error
              }
              return res.status(413).json({ error: 'Remote logo exceeds the 256 KB maximum size limit.' });
            }
            chunks.push(value);
          }
        }
        payloadBuffer = Buffer.concat(chunks.map(c => Buffer.from(c)));
      } else {
        const arrayBuffer = await response.arrayBuffer();
        if (arrayBuffer.byteLength > MAX_LOGO_PROXY_BYTES) {
          return res.status(413).json({ error: 'Remote logo exceeds the 256 KB maximum size limit.' });
        }
        payloadBuffer = Buffer.from(arrayBuffer);
      }

      res.setHeader('Content-Type', baseMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(payloadBuffer);
    } catch {
      return res.status(502).json({ error: 'Error fetching remote logo' });
    }
  });

  app.get('/api/banks', (req: Request, res: Response) => {
    res.json(ledgerService.getBanks());
  });

  app.post('/api/banks', (req: Request, res: Response) => {
    try {
      if (req.body?.logoUrl !== undefined && req.body?.logoUrl !== null && req.body?.logoUrl !== '') {
        assertSafeLogoUrl(req.body.logoUrl, 'logoUrl');
      }
      const bank = ledgerService.createBank(req.body);
      res.status(201).json(bank);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/banks/:id', (req: Request, res: Response) => {
    try {
      const bank = ledgerService.getBankById(req.params.id as string);
      res.json(bank);
    } catch (err: any) {
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/banks/:id', (req: Request, res: Response) => {
    try {
      if (req.body?.logoUrl !== undefined && req.body?.logoUrl !== null && req.body?.logoUrl !== '') {
        assertSafeLogoUrl(req.body.logoUrl, 'logoUrl');
      }
      const updated = ledgerService.updateBank(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/banks/:id', (req: Request, res: Response) => {
    try {
      ledgerService.deleteBank(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 7. Subscriptions & Upcoming Payments API (Milestone 4 — Slice 3)
  function enrichSubscriptionLogoMetadata<T extends { merchantId?: string | null; merchantName?: string | null; name: string }>(
    item: T
  ): T & { merchantLogoUrl: string | null; merchantDomain: string | null } {
    try {
      const merchant = item.merchantId ? merchantRepo.findById(item.merchantId) : undefined;
      let resolvedLogo = merchant
        ? (merchant.logoUrl ? { logoKey: merchant.logoKey || merchant.normalizedKey, logoUrl: merchant.logoUrl } : ledgerService.resolveMerchantLogo(merchant))
        : null;
      const matchedDomain =
        extractLogoDevDomain(resolvedLogo?.logoUrl) ||
        (merchant ? findKnownMerchantDomain(merchant.canonicalName) : null) ||
        (item.name ? findKnownMerchantDomain(item.name) : null);
      if (!resolvedLogo && matchedDomain && item.name) {
        resolvedLogo = ledgerService.resolveMerchantLogo({ canonicalName: item.name });
      }
      return {
        ...item,
        merchantLogoUrl: resolvedLogo ? resolvedLogo.logoUrl : null,
        merchantDomain: matchedDomain || null
      };
    } catch {
      return {
        ...item,
        merchantLogoUrl: null,
        merchantDomain: null
      };
    }
  }

  app.get('/api/subscriptions', (req: Request, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' && req.query.status.trim() !== ''
        ? (req.query.status.trim() as SubscriptionStatus)
        : undefined;
      const accountId = typeof req.query.accountId === 'string' && req.query.accountId.trim() !== ''
        ? req.query.accountId.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;

      const models = subscriptionService.getSubscriptionReadModels({ status, accountId, asOfDate });
      res.json(models.map(m => enrichSubscriptionLogoMetadata(m)));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/subscriptions', (req: Request, res: Response) => {
    try {
      const dto = { ...req.body };
      if (!('merchantId' in dto) && dto.brandDomain) {
        const resolvedBrandId = resolveOrCreateBrandMerchant({
          brandDomain: dto.brandDomain,
          brandName: dto.brandName || dto.name,
          description: dto.name
        });
        if (resolvedBrandId) {
          dto.merchantId = resolvedBrandId;
        }
      }
      const created = subscriptionService.createSubscription(dto);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const readModel = subscriptionService.getSubscriptionReadModel(created.id, asOfDate);
      res.status(201).json(enrichSubscriptionLogoMetadata(readModel));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/subscriptions/:id', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const readModel = subscriptionService.getSubscriptionReadModel(req.params.id as string, asOfDate);
      res.json(enrichSubscriptionLogoMetadata(readModel));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/subscriptions/:id', (req: Request, res: Response) => {
    try {
      const dto = { ...req.body };
      if (!('merchantId' in dto) && dto.brandDomain) {
        const resolvedBrandId = resolveOrCreateBrandMerchant({
          brandDomain: dto.brandDomain,
          brandName: dto.brandName || dto.name,
          description: dto.name
        });
        if (resolvedBrandId) {
          dto.merchantId = resolvedBrandId;
        }
      }
      const updated = subscriptionService.updateSubscription(req.params.id as string, dto);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const readModel = subscriptionService.getSubscriptionReadModel(updated.id, asOfDate);
      res.json(enrichSubscriptionLogoMetadata(readModel));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/subscriptions/:id', (req: Request, res: Response) => {
    try {
      subscriptionService.deleteSubscription(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/subscriptions/:id/skip-next', (req: Request, res: Response) => {
    try {
      const queryAsOf = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const bodyAsOf = typeof req.body?.asOfDate === 'string' && req.body.asOfDate.trim() !== ''
        ? req.body.asOfDate.trim()
        : undefined;
      const asOfDate = queryAsOf || bodyAsOf;
      const updated = subscriptionService.skipNextCycle(req.params.id as string, asOfDate);
      const readModel = subscriptionService.getSubscriptionReadModel(updated.id, asOfDate);
      res.json(enrichSubscriptionLogoMetadata(readModel));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Read-only derived Upcoming Payments projection (never mutates balances or transactions)
  app.get('/api/upcoming-payments', (req: Request, res: Response) => {
    try {
      const rawWindow = req.query.windowDays !== undefined ? req.query.windowDays : req.query.days;
      let windowDays: number | undefined = undefined;
      if (rawWindow !== undefined && String(rawWindow).trim() !== '') {
        const parsed = Number(rawWindow);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new ValidationError(`windowDays must be a non-negative integer, received: ${rawWindow}`);
        }
        windowDays = parsed;
      }

      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const accountId = typeof req.query.accountId === 'string' && req.query.accountId.trim() !== ''
        ? req.query.accountId.trim()
        : undefined;

      const projection = subscriptionService.getUpcomingPaymentsProjection({ windowDays, asOfDate, accountId });
      res.json({
        payments: projection.payments.map(p => enrichSubscriptionLogoMetadata(p)),
        summary: projection.summary
      });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 11. Bank Deposits — FD & RD API (Milestone 5)
  app.get('/api/deposits', (req: Request, res: Response) => {
    try {
      const type = typeof req.query.type === 'string' && req.query.type.trim() !== ''
        ? (req.query.type.trim().toUpperCase() as DepositType)
        : undefined;
      const status = typeof req.query.status === 'string' && req.query.status.trim() !== ''
        ? (req.query.status.trim().toUpperCase() as DepositStatus)
        : undefined;
      const accountId = typeof req.query.accountId === 'string' && req.query.accountId.trim() !== ''
        ? req.query.accountId.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;

      res.json(depositService.getDepositsOverview({ type, status, accountId, asOfDate }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/deposits', (req: Request, res: Response) => {
    try {
      const created = depositService.createDeposit(req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.status(201).json(depositService.getDepositReadModel(created.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/deposits/:id', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(depositService.getDepositReadModel(req.params.id as string, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/deposits/:id', (req: Request, res: Response) => {
    try {
      const updated = depositService.updateDeposit(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(depositService.getDepositReadModel(updated.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/deposits/:id', (req: Request, res: Response) => {
    try {
      depositService.deleteDeposit(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Shared internal CFO router — ALL `/api/v1/internal/cfo/*` routes protected by internalCfoAuthMiddleware
  const internalCfoRouter = express.Router();
  internalCfoRouter.use(internalCfoAuthMiddleware);

  // 12. Internal Tax Telemetry Contract (deposits interest & TDS facts)
  internalCfoRouter.get('/deposits-interest', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(depositService.getDepositsInterestTelemetry(asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 13. Investment Portfolio, FIFO Trades & IPO Tracker API (Milestone 6)
  app.get('/api/investments/portfolio', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const assetClass = typeof req.query.assetClass === 'string' && req.query.assetClass.trim() !== ''
        ? (req.query.assetClass.trim().toUpperCase() as InvestmentAssetClass)
        : undefined;
      res.json(investmentService.getPortfolioOverview({ asOfDate, assetClass }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/investments/instruments', (_req: Request, res: Response) => {
    res.json(investmentService.getInstruments());
  });

  app.post('/api/investments/instruments', (req: Request, res: Response) => {
    try {
      const created = investmentService.createInstrument(req.body);
      res.status(201).json(created);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/investments/instruments/:id', (req: Request, res: Response) => {
    try {
      const updated = investmentService.updateInstrument(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/investments/instruments/:id/price', (req: Request, res: Response) => {
    try {
      const { lastMarketPricePaise, priceUpdatedAt } = req.body || {};
      const updated = investmentService.updateMarketPrice(
        req.params.id as string,
        lastMarketPricePaise === undefined ? null : lastMarketPricePaise,
        priceUpdatedAt
      );
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/investments/instruments/:id', (req: Request, res: Response) => {
    try {
      investmentService.deleteInstrument(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/investments/trades', (req: Request, res: Response) => {
    try {
      const trade = investmentService.recordTrade(req.body);
      res.status(201).json(trade);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/investments/trades/:id', (req: Request, res: Response) => {
    try {
      investmentService.deleteTrade(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/investments/ipos', (_req: Request, res: Response) => {
    res.json(investmentService.getIpos());
  });

  app.post('/api/investments/ipos', (req: Request, res: Response) => {
    try {
      const created = investmentService.createIpo(req.body);
      res.status(201).json(created);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/investments/ipos/:id', (req: Request, res: Response) => {
    try {
      const updated = investmentService.updateIpo(req.params.id as string, req.body);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/investments/ipos/:id', (req: Request, res: Response) => {
    try {
      investmentService.deleteIpo(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 14. Internal Capital Gains Tax Telemetry Contract (FIFO trade lots & holding periods)
  internalCfoRouter.get('/investment-trades', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';
      res.json(investmentService.getInvestmentTradesTelemetry(asOfDate, scope));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 15. Real Estate & Plot Investments API (Milestone 7)
  app.get('/api/properties', (req: Request, res: Response) => {
    try {
      const type = typeof req.query.type === 'string' && req.query.type.trim() !== ''
        ? (req.query.type.trim().toUpperCase() as PropertyType)
        : undefined;
      const status = typeof req.query.status === 'string' && req.query.status.trim() !== ''
        ? (req.query.status.trim().toUpperCase() as PropertyStatus)
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(propertyService.getPropertiesOverview({ type, status, asOfDate }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/properties', (req: Request, res: Response) => {
    try {
      const created = propertyService.createProperty(req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.status(201).json(propertyService.getPropertyReadModel(created.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/properties/:id', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(propertyService.getPropertyReadModel(req.params.id as string, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/properties/:id', (req: Request, res: Response) => {
    try {
      const updated = propertyService.updateProperty(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(propertyService.getPropertyReadModel(updated.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/properties/:id/valuation', (req: Request, res: Response) => {
    try {
      const { currentEstimatedValuePaise, valuationDate } = req.body || {};
      const updated = propertyService.updateValuation(
        req.params.id as string,
        currentEstimatedValuePaise === undefined ? null : currentEstimatedValuePaise,
        valuationDate
      );
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(propertyService.getPropertyReadModel(updated.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/properties/:id/sell', (req: Request, res: Response) => {
    try {
      const updated = propertyService.recordSale(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(propertyService.getPropertyReadModel(updated.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/properties/:id', (req: Request, res: Response) => {
    try {
      propertyService.deleteProperty(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/properties/:id/improvements', (req: Request, res: Response) => {
    try {
      const imp = propertyService.addImprovement(req.params.id as string, req.body);
      res.status(201).json(imp);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/properties/:id/improvements/:improvementId', (req: Request, res: Response) => {
    try {
      propertyService.deleteImprovement(
        req.params.id as string,
        req.params.improvementId as string
      );
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 16. Internal Real Estate & Rental Tax Telemetry Contract
  internalCfoRouter.get('/real-estate-trades', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';
      res.json(propertyService.getRealEstateTradesTelemetry(asOfDate, scope));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 16b. Loans & Debt Amortization Engine API (Milestone 8 / Step 9)
  app.get('/api/loans', (req: Request, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' && req.query.status.trim() !== ''
        ? (req.query.status.trim() as LoanStatus)
        : undefined;
      const loanType = typeof req.query.loanType === 'string' && req.query.loanType.trim() !== ''
        ? (req.query.loanType.trim() as LoanType)
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(loanService.getLoansOverview({ status, loanType, asOfDate }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/loans/:id', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(loanService.getLoanReadModel(req.params.id as string, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/loans', (req: Request, res: Response) => {
    try {
      const created = loanService.createLoan(req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.status(201).json(loanService.getLoanReadModel(created.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/loans/:id', (req: Request, res: Response) => {
    try {
      const updated = loanService.updateLoan(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(loanService.getLoanReadModel(updated.id, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/loans/:id', (req: Request, res: Response) => {
    try {
      loanService.deleteLoan(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      if (err instanceof ConflictError) return res.status(409).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/loans/:id/schedule', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      let extraMonthlyPaise = 0;
      if (typeof req.query.extraMonthlyPaise === 'string' && req.query.extraMonthlyPaise.trim() !== '') {
        const parsed = Number(req.query.extraMonthlyPaise.trim());
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new ValidationError('extraMonthlyPaise query param must be a non-negative integer.');
        }
        extraMonthlyPaise = parsed;
      }
      res.json(
        loanService.getAmortizationSchedule(req.params.id as string, {
          asOfDate,
          extraMonthlyPaise
        })
      );
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/loans/:id/simulate-prepayment', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(loanService.simulatePrepayment(req.params.id as string, req.body || {}, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/loans/:id/payments', (req: Request, res: Response) => {
    try {
      const { loan, payment } = loanService.recordPayment(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.status(201).json({
        payment,
        loan: loanService.getLoanReadModel(loan.id, asOfDate)
      });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/loans/:id/payments/:paymentId', (req: Request, res: Response) => {
    try {
      const loan = loanService.deletePayment(
        req.params.id as string,
        req.params.paymentId as string
      );
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json({
        success: true,
        loan: loanService.getLoanReadModel(loan.id, asOfDate)
      });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 16c. Internal Loans Tax Telemetry Contract (Section 24b, 80C, 80E raw facts)
  internalCfoRouter.get('/loans-tax-data', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';
      res.json(loanService.getLoansTaxTelemetry(asOfDate, scope));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 17. Unified Net Worth Engine, Historical Snapshots & External Tax Provision (Milestone 9 / Step 10)
  app.get('/api/net-worth', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(netWorthService.getUnifiedNetWorth(asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/net-worth/snapshots', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(netWorthService.getSnapshots(asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/net-worth/snapshots', (req: Request, res: Response) => {
    try {
      const snapshot = netWorthService.captureSnapshot(req.body || {});
      res.status(201).json(snapshot);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/net-worth/snapshots/:id', (req: Request, res: Response) => {
    try {
      netWorthService.deleteSnapshot(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // User-facing manual tax provision endpoint (flagged for Phase 4 user-session auth; never requires
  // FINPILOT_INTERNAL_CFO_TOKEN in browser JS). FastAPI service push sync can use the token-protected
  // `/api/v1/internal/cfo/tax-provision` alias below.
  app.patch('/api/net-worth/tax-provision', (req: Request, res: Response) => {
    try {
      const amountPaise = req.body?.accruedTaxProvisionPaise;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(netWorthService.setAccruedTaxProvision(amountPaise, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Internal token-protected alias for FastAPI Tax & CA push sync
  internalCfoRouter.patch('/tax-provision', (req: Request, res: Response) => {
    try {
      const amountPaise = req.body?.accruedTaxProvisionPaise;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(netWorthService.setAccruedTaxProvision(amountPaise, asOfDate));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 18. Financial Goals & Financial Health Metrics API (Milestone 10 / Steps 11–12 + Dream vs Plan Feasibility)
  app.get('/api/goals', (req: Request, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' && req.query.status.trim() !== ''
        ? (req.query.status.trim().toUpperCase() as GoalStatus)
        : undefined;
      const goalType = typeof req.query.goalType === 'string' && req.query.goalType.trim() !== ''
        ? (req.query.goalType.trim().toUpperCase() as GoalType)
        : undefined;
      const priority = typeof req.query.priority === 'string' && req.query.priority.trim() !== ''
        ? (req.query.priority.trim().toUpperCase() as GoalPriority)
        : undefined;
      const lifecycleState = typeof req.query.lifecycleState === 'string' && req.query.lifecycleState.trim() !== ''
        ? (req.query.lifecycleState.trim().toUpperCase() as GoalLifecycleState)
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(
        goalHealthService.getGoalsOverview({
          status,
          goalType,
          priority,
          lifecycleState,
          month,
          asOfDate
        })
      );
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/goals/linkable-assets', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const excludeGoalId = typeof req.query.excludeGoalId === 'string' && req.query.excludeGoalId.trim() !== ''
        ? req.query.excludeGoalId.trim()
        : undefined;
      res.json(goalHealthService.getLinkableAssets(asOfDate, excludeGoalId));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/goals/:id', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.json(goalHealthService.getGoalReadModel(req.params.id as string, asOfDate, month));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/goals', (req: Request, res: Response) => {
    try {
      const created = goalHealthService.createGoal(req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.status(201).json(goalHealthService.getGoalReadModel(created.id, asOfDate, month));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.patch('/api/goals/:id', (req: Request, res: Response) => {
    try {
      const updated = goalHealthService.updateGoal(req.params.id as string, req.body);
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.json(goalHealthService.getGoalReadModel(updated.id, asOfDate, month));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/goals/:id/adjust-plan', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.json(
        goalHealthService.adjustGoalPlan(req.params.id as string, req.body, { asOfDate, month })
      );
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/goals/:id/contribute', (req: Request, res: Response) => {
    try {
      const amountPaise = req.body?.amountPaise;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.json(
        goalHealthService.recordContribution(req.params.id as string, amountPaise, asOfDate, month)
      );
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.delete('/api/goals/:id', (req: Request, res: Response) => {
    try {
      goalHealthService.deleteGoal(req.params.id as string);
      res.json({ success: true });
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/health-metrics', (req: Request, res: Response) => {
    try {
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      let monthlyEssentialOverridePaise: number | undefined;
      if (
        typeof req.query.monthlyEssentialOverridePaise === 'string' &&
        req.query.monthlyEssentialOverridePaise.trim() !== ''
      ) {
        const parsed = Number(req.query.monthlyEssentialOverridePaise.trim());
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new ValidationError(
            'monthlyEssentialOverridePaise query param must be a non-negative integer in paise.'
          );
        }
        monthlyEssentialOverridePaise = parsed;
      }
      res.json(
        goalHealthService.getFinancialHealthReport({
          month,
          asOfDate,
          monthlyEssentialOverridePaise
        })
      );
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 19. Read-Only Reporting Layer (Step 13 — Cash Flow, P&L, Net Worth Statements & Safe CSV Export)
  app.get('/api/reports/overview', (req: Request, res: Response) => {
    try {
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';
      res.json(reportingService.getFinancialReportsOverview({ month, asOfDate, scope }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/reports/cash-flow', (req: Request, res: Response) => {
    try {
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const startDate = typeof req.query.startDate === 'string' && req.query.startDate.trim() !== ''
        ? req.query.startDate.trim()
        : undefined;
      const endDate = typeof req.query.endDate === 'string' && req.query.endDate.trim() !== ''
        ? req.query.endDate.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      res.json(reportingService.getCashFlowStatement({ month, startDate, endDate, asOfDate }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/reports/pnl', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';
      res.json(reportingService.getProfitAndLossReport({ asOfDate, scope }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/reports/net-worth', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      res.json(reportingService.getNetWorthStatement({ asOfDate, month }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/reports/export.csv', (req: Request, res: Response) => {
    try {
      const statement = (
        typeof req.query.statement === 'string' && req.query.statement.trim() !== ''
          ? req.query.statement.trim().toLowerCase()
          : 'overview'
      ) as ReportStatementKind;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const startDate = typeof req.query.startDate === 'string' && req.query.startDate.trim() !== ''
        ? req.query.startDate.trim()
        : undefined;
      const endDate = typeof req.query.endDate === 'string' && req.query.endDate.trim() !== ''
        ? req.query.endDate.trim()
        : undefined;
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const scope = req.query.scope === 'all' ? 'all' : 'fy';

      const exported = reportingService.exportStatementCsv(statement, {
        month,
        startDate,
        endDate,
        asOfDate,
        scope
      });
      res.setHeader('Content-Type', exported.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(exported.csv);
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 20. Step 14 — Personal CFO Intelligence Telemetry Contract (caller-supplied ?userId= ignored)
  internalCfoRouter.get('/cfo-intelligence', (req: Request, res: Response) => {
    try {
      const asOfDate = typeof req.query.asOfDate === 'string' && req.query.asOfDate.trim() !== ''
        ? req.query.asOfDate.trim()
        : undefined;
      const month = typeof req.query.month === 'string' && req.query.month.trim() !== ''
        ? req.query.month.trim()
        : undefined;
      const verifiedUserId = (req as InternalAuthenticatedRequest).internalAuth?.verifiedUserId;
      res.json(reportingService.getCfoIntelligence({ asOfDate, month, verifiedUserId }));
    } catch (err: any) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.use('/api/v1/internal/cfo', internalCfoRouter);

  // Tax & CA Engine Bridge & Same-Origin `/ca` UI Route (Python FastAPI via CA_ENGINE_URL)
  const caBridgeRouter = createCaBridgeRouter(options.caBridge);
  app.use('/api/v1/ca', caBridgeRouter);
  app.use('/api/v1/internal/ca', caBridgeRouter);
  app.get(['/ca', '/ca/'], createCaUiProxyHandler(options.caBridge));

  // Health check
  app.get('/api/health', (req: Request, res: Response) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
  });

  // Global Express JSON error handler: catches malformed JSON, malformed gzip/Content-Encoding,
  // oversized payloads (413), and unexpected errors cleanly without leaking HTML or stack traces.
  app.use((err: any, _req: Request, res: Response, _next: any) => {
    if (res.headersSent) return;
    const status = typeof err?.status === 'number'
      ? err.status
      : (typeof err?.statusCode === 'number' ? err.statusCode : 500);
    const errType = String(err?.type || '');
    const errCode = String(err?.code || '');

    if (errType === 'entity.too.large' || status === 413) {
      return res.status(413).json({
        error: 'Request payload exceeds the 256 KB maximum size limit.',
        code: 'PAYLOAD_TOO_LARGE'
      });
    }
    if (
      errType === 'encoding.unsupported' ||
      errType === 'stream.encoding.set' ||
      errCode.startsWith('Z_') ||
      status === 415
    ) {
      return res.status(status === 415 ? 415 : 400).json({
        error: 'Invalid or unsupported request Content-Encoding.',
        code: 'INVALID_CONTENT_ENCODING'
      });
    }
    if (errType === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400)) {
      return res.status(400).json({
        error: 'Malformed JSON request body.',
        code: 'INVALID_JSON'
      });
    }
    if (status >= 400 && status < 500) {
      return res.status(status).json({
        error: typeof err?.message === 'string' && err.message ? err.message : 'Bad request.',
        code: 'BAD_REQUEST'
      });
    }
    return res.status(500).json({
      error: 'Internal server error',
      code: 'INTERNAL_SERVER_ERROR'
    });
  });

  return {
    app,
    ledgerService,
    subscriptionService,
    depositService,
    investmentService,
    propertyService,
    loanService,
    netWorthService,
    goalHealthService,
    reportingService,
    accountRepo,
    categoryRepo,
    transactionRepo,
    budgetRepo,
    merchantRepo,
    bankRepo,
    subscriptionRepo,
    depositRepo,
    investmentRepo,
    propertyRepo,
    loanRepo,
    netWorthRepo,
    goalRepo
  };
}
