import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/app';
import { timingSafeTokenEquals } from '../src/services/internal-auth.middleware';

const ALL_INTERNAL_CFO_GET_ROUTES = [
  '/api/v1/internal/cfo/deposits-interest',
  '/api/v1/internal/cfo/investment-trades',
  '/api/v1/internal/cfo/real-estate-trades',
  '/api/v1/internal/cfo/loans-tax-data',
  '/api/v1/internal/cfo/cfo-intelligence',
] as const;

async function startServer(app: ReturnType<typeof createApp>['app']): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function closeServer(server: http.Server | null): Promise<void> {
  if (!server) return;
  await new Promise<void>(resolve => server.close(() => resolve()));
}

async function jsonReq(
  baseUrl: string,
  method: string,
  route: string,
  options: { headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; headers: Headers; data: any; rawText: string }> {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const rawText = await res.text();
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = rawText;
  }
  return { status: res.status, headers: res.headers, data, rawText };
}

describe('Track A2 — Internal CFO Auth, Token Forwarding & Single-Origin /ca Route', () => {
  const openServers: http.Server[] = [];

  afterEach(async () => {
    while (openServers.length > 0) {
      const s = openServers.pop()!;
      await closeServer(s);
    }
  });

  it('compares tokens via SHA-256 constant-time equality across mismatched lengths without throwing', () => {
    assert.equal(timingSafeTokenEquals('exact-secret-token', 'exact-secret-token'), true);
    assert.equal(timingSafeTokenEquals('x', 'exact-secret-token'), false);
    assert.equal(timingSafeTokenEquals('a'.repeat(512), 'exact-secret-token'), false);
    assert.equal(timingSafeTokenEquals('', 'exact-secret-token'), false);
  });

  it('protects ALL 5 /api/v1/internal/cfo/* GET routes and internal /tax-provision alias with 401 UNAUTHORIZED', async () => {
    const SECRET = 'fp_service_secret_token_a2_test_999';
    const { app } = createApp({
      internalCfoAuth: { expectedToken: SECRET, requireAuth: true },
    });
    const { server, baseUrl } = await startServer(app);
    openServers.push(server);

    for (const route of ALL_INTERNAL_CFO_GET_ROUTES) {
      // Missing header -> 401 UNAUTHORIZED
      const missing = await jsonReq(baseUrl, 'GET', route);
      assert.equal(missing.status, 401, `Expected 401 missing token on ${route}`);
      assert.equal(missing.data.code, 'UNAUTHORIZED');

      // Short mismatched-length token -> 401 UNAUTHORIZED (no throw)
      const shortWrong = await jsonReq(baseUrl, 'GET', route, {
        headers: { 'X-FinPilot-Internal-Token': 'x' },
      });
      assert.equal(shortWrong.status, 401, `Expected 401 short token on ${route}`);
      assert.equal(shortWrong.data.code, 'UNAUTHORIZED');

      // Long mismatched-length token -> 401 UNAUTHORIZED (no throw)
      const longWrong = await jsonReq(baseUrl, 'GET', route, {
        headers: { 'X-FinPilot-Internal-Token': 'wrong_'.repeat(80) },
      });
      assert.equal(longWrong.status, 401, `Expected 401 long token on ${route}`);
      assert.equal(longWrong.data.code, 'UNAUTHORIZED');

      // Valid X-FinPilot-Internal-Token -> 200
      const okHeader = await jsonReq(baseUrl, 'GET', route, {
        headers: { 'X-FinPilot-Internal-Token': SECRET },
      });
      assert.equal(okHeader.status, 200, `Expected 200 valid header on ${route}`);

      // Valid Authorization: Bearer -> 200
      const okBearer = await jsonReq(baseUrl, 'GET', route, {
        headers: { Authorization: `Bearer ${SECRET}` },
      });
      assert.equal(okBearer.status, 200, `Expected 200 valid bearer on ${route}`);
    }

    // Internal tax-provision alias requires token
    const unauthAlias = await jsonReq(baseUrl, 'PATCH', '/api/v1/internal/cfo/tax-provision', {
      body: { accruedTaxProvisionPaise: 125_000 },
    });
    assert.equal(unauthAlias.status, 401);
    assert.equal(unauthAlias.data.code, 'UNAUTHORIZED');

    const okAlias = await jsonReq(baseUrl, 'PATCH', '/api/v1/internal/cfo/tax-provision', {
      headers: { 'X-FinPilot-Internal-Token': SECRET },
      body: { accruedTaxProvisionPaise: 125_000 },
    });
    assert.equal(okAlias.status, 200);
    assert.equal(okAlias.data.accruedTaxProvisionPaise, 125_000);

    // Browser-facing PATCH /api/net-worth/tax-provision remains accessible without leaking service secret to browser
    const browserProvision = await jsonReq(baseUrl, 'PATCH', '/api/net-worth/tax-provision', {
      body: { accruedTaxProvisionPaise: 250_000 },
    });
    assert.equal(browserProvision.status, 200);
    assert.equal(browserProvision.data.accruedTaxProvisionPaise, 250_000);
  });

  it('fails closed with 503 INTERNAL_AUTH_NOT_CONFIGURED in NODE_ENV=production when token is unset', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevToken = process.env.FINPILOT_INTERNAL_CFO_TOKEN;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.FINPILOT_INTERNAL_CFO_TOKEN;

      const { app } = createApp();
      const { server, baseUrl } = await startServer(app);
      openServers.push(server);

      for (const route of ALL_INTERNAL_CFO_GET_ROUTES) {
        const res = await jsonReq(baseUrl, 'GET', route);
        assert.equal(res.status, 503, `Expected fail-closed 503 in production on ${route}`);
        assert.equal(res.data.code, 'INTERNAL_AUTH_NOT_CONFIGURED');
      }
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevToken === undefined) delete process.env.FINPILOT_INTERNAL_CFO_TOKEN;
      else process.env.FINPILOT_INTERNAL_CFO_TOKEN = prevToken;
    }
  });

  it('ignores caller-supplied ?userId= spoofing on GET /api/v1/internal/cfo/cfo-intelligence', async () => {
    const SECRET = 'fp_userid_guard_secret_12345';
    const { app } = createApp({
      internalCfoAuth: { expectedToken: SECRET, requireAuth: true },
    });
    const { server, baseUrl } = await startServer(app);
    openServers.push(server);

    const spoofed = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/internal/cfo/cfo-intelligence?userId=usr_attacker_999&asOfDate=2026-12-15&month=2026-12',
      { headers: { 'X-FinPilot-Internal-Token': SECRET } }
    );
    assert.equal(spoofed.status, 200);
    assert.notEqual(spoofed.data.user_id, 'usr_attacker_999');
    assert.equal(spoofed.data.user_id, process.env.FINPILOT_DEV_USER_ID || 'usr_vignesh_01');

    // Verified auth context userId (never query param) is respected when provided server-side
    const { app: ctxApp } = createApp({
      internalCfoAuth: {
        expectedToken: SECRET,
        requireAuth: true,
        verifiedUserId: 'usr_verified_server_42',
      },
    });
    const { server: ctxServer, baseUrl: ctxBaseUrl } = await startServer(ctxApp);
    openServers.push(ctxServer);

    const verified = await jsonReq(
      ctxBaseUrl,
      'GET',
      '/api/v1/internal/cfo/cfo-intelligence?userId=usr_attacker_999',
      { headers: { 'X-FinPilot-Internal-Token': SECRET } }
    );
    assert.equal(verified.status, 200);
    assert.equal(verified.data.user_id, 'usr_verified_server_42');
  });

  it('forwards X-FinPilot-Internal-Token to FastAPI, proxies GET /ca cleanly, degrades gracefully offline, and keeps rule mutations blocked', async () => {
    const FORWARDED_SECRET = 'fp_forward_bridge_secret_xyz';
    const seenHeaders: Array<{ url: string; token: string | undefined }> = [];

    const mockCaServer = http.createServer((req, res) => {
      seenHeaders.push({
        url: req.url || '/',
        token: req.headers['x-finpilot-internal-token'] as string | undefined,
      });

      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!DOCTYPE html><html><body><h1>FinPilot Tax &amp; CA Engine</h1></body></html>');
        return;
      }
      if (req.url?.startsWith('/api/v1/internal/ca/tax-summary')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ recommended_regime: 'NEW', accrued_tax_provision_paise: 0 }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Not found' }));
    });

    await new Promise<void>(resolve => mockCaServer.listen(0, '127.0.0.1', () => resolve()));
    openServers.push(mockCaServer);
    const caAddr = mockCaServer.address();
    if (!caAddr || typeof caAddr === 'string') throw new Error('Failed to bind mock CA');
    const mockCaUrl = `http://127.0.0.1:${caAddr.port}`;

    const { app } = createApp({
      caBridge: {
        caBaseUrl: mockCaUrl,
        timeoutMs: 8000,
        internalToken: FORWARDED_SECRET,
      },
    });
    const { server: cfoServer, baseUrl: cfoBaseUrl } = await startServer(app);
    openServers.push(cfoServer);

    // 1. Express -> FastAPI internal call forwards X-FinPilot-Internal-Token
    const summaryRes = await jsonReq(cfoBaseUrl, 'GET', '/api/v1/internal/ca/tax-summary');
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.data.recommended_regime, 'NEW');
    assert.equal(seenHeaders[0].token, FORWARDED_SECRET);

    // 2. GET /ca serves HTML with nosniff and forwards service token
    const caUiRes = await jsonReq(cfoBaseUrl, 'GET', '/ca');
    assert.equal(caUiRes.status, 200);
    assert.match(caUiRes.headers.get('content-type') || '', /text\/html/i);
    assert.equal(caUiRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(caUiRes.rawText.includes('FinPilot Tax &amp; CA Engine'));
    assert.equal(seenHeaders[1].token, FORWARDED_SECRET);

    // 3. Rule mutation routes remain strictly blocked through Express bridge
    for (const blocked of [
      '/api/v1/ca/rules/propose',
      '/api/v1/ca/rules/PROP-0001/approve',
      '/api/v1/ca/rules/rollback',
    ]) {
      const blockedRes = await jsonReq(cfoBaseUrl, 'POST', blocked, { body: { rule_id: 'R1' } });
      assert.equal(blockedRes.status, 403, `Expected 403 on ${blocked}`);
      assert.equal(blockedRes.data.code, 'CA_BRIDGE_ROUTE_BLOCKED');
    }

    // 4. GET /ca degrades cleanly to production-safe offline HTML when FastAPI is unreachable
    const closedServer = http.createServer();
    await new Promise<void>(resolve => closedServer.listen(0, '127.0.0.1', () => resolve()));
    const unusedAddr = closedServer.address();
    if (!unusedAddr || typeof unusedAddr === 'string') throw new Error('Failed to bind ephemeral port');
    const unusedPort = unusedAddr.port;
    await closeServer(closedServer);

    const { app: offlineApp } = createApp({
      caBridge: { caBaseUrl: `http://127.0.0.1:${unusedPort}`, timeoutMs: 2000 },
    });
    const { server: offlineServer, baseUrl: offlineBaseUrl } = await startServer(offlineApp);
    openServers.push(offlineServer);

    const offlineUi = await jsonReq(offlineBaseUrl, 'GET', '/ca');
    assert.equal(offlineUi.status, 503);
    assert.match(offlineUi.headers.get('content-type') || '', /text\/html/i);
    assert.equal(offlineUi.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(offlineUi.rawText.includes('Tax &amp; CA Engine is waking up or temporarily unavailable'));
    assert.ok(offlineUi.rawText.includes('Retry Connection'));
    assert.equal(offlineUi.rawText.includes(':8000'), false);
    assert.equal(offlineUi.rawText.includes('nidhish.run_server'), false);
  });

  it('uses unified in-app tax views, production-safe copy in index.html, and documents required placeholders in .env.example', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../src/public/index.html'), 'utf8');
    assert.ok(html.includes('id="ca-cockpit-link"'));
    assert.ok(html.includes('id="fp-view-tax-planner"'));
    assert.ok(html.includes('id="fp-view-assistant"'));
    assert.ok(html.includes('href="/ca"'));
    assert.ok(html.includes('id="fp-ai-advanced-console-link"'));
    assert.equal(html.includes('id="fp-settings-ca-console-link"'), false);
    assert.equal(html.includes('http://127.0.0.1:8000'), false);
    assert.equal(html.includes('python -m nidhish.run_server'), false);
    assert.equal(html.includes("Start Nidhish's FastAPI service"), false);
    assert.equal(html.includes('(:8000 offline)'), false);
    assert.equal(html.includes('Start Personal CA Engine (:8000) to compute'), false);
    assert.equal(html.includes('Powered by Nidhish Personal CA Engine'), false);
    assert.ok(html.includes('Tax Engine is waking up or temporarily unavailable.'));

    const envExample = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf8');
    for (const key of [
      'PORT=',
      'HOST=',
      'NODE_ENV=',
      'CA_ENGINE_URL=',
      'FINPILOT_INTERNAL_CFO_TOKEN=',
      'GEMINI_API_KEY=',
      'FINPILOT_ENABLE_DOCS=',
      'LOGO_DEV_TOKEN=',
      'LOGO_DEV_SECRET_KEY=',
    ]) {
      assert.ok(envExample.includes(key), `Expected ${key} in .env.example`);
    }
  });
});
