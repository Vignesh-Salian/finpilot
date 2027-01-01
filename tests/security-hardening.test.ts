import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/app';
import { validatePaiseFields } from '../src/services/ca-bridge.service';
import { sanitizeCsvCell } from '../src/services/reporting.service';
import {
  MAX_LOGO_PROXY_BYTES,
  assertSafeLogoUrl,
  validatePublicLogoProxyDomain
} from '../src/services/url-validation';

async function jsonReq(
  baseUrl: string,
  method: string,
  route: string,
  body?: unknown
): Promise<{ status: number; headers: Headers; data: any }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

describe('Track A1 Local Security Hardening Regression Suite', () => {
  let server: http.Server;
  let baseUrl: string;
  let mockProxyHandler: (url: string) => Promise<Response>;

  beforeEach(async () => {
    mockProxyHandler = async () =>
      new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });

    const { app } = createApp({
      logoProxyFetch: (async (input: RequestInfo | URL) =>
        mockProxyHandler(String(input))) as typeof fetch,
    });

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('sets baseline security headers, hides X-Powered-By, and enforces 256kb JSON limit', async () => {
    const res = await jsonReq(baseUrl, 'GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('permissions-policy'));
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);

    const oversized = await jsonReq(baseUrl, 'POST', '/api/accounts', {
      name: 'Oversized ' + 'A'.repeat(300 * 1024),
      type: 'SAVINGS',
      initialBalancePaise: 0,
      currency: 'INR',
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.data.code, 'PAYLOAD_TOO_LARGE');
    assert.match(oversized.headers.get('content-type') || '', /application\/json/i);
  });

  it('handles malformed JSON and malformed gzip request bodies cleanly without HTML stack traces or crashing', async () => {
    // 1. Malformed JSON
    const badJsonFetch = await fetch(`${baseUrl}/api/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name": "broken"',
    });
    assert.equal(badJsonFetch.status, 400);
    assert.match(badJsonFetch.headers.get('content-type') || '', /application\/json/i);
    const badJson = await badJsonFetch.json();
    assert.equal(badJson.code, 'INVALID_JSON');
    assert.equal(String(badJson.error).includes('SyntaxError'), false);

    // 2. Malformed gzip body (Content-Encoding: gzip with corrupt payload)
    const badGzipFetch = await fetch(`${baseUrl}/api/accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: Buffer.from('not-a-valid-gzip-stream-payload-12345'),
    });
    assert.ok(badGzipFetch.status === 400 || badGzipFetch.status === 415);
    assert.match(badGzipFetch.headers.get('content-type') || '', /application\/json/i);
    const badGzip = await badGzipFetch.json();
    assert.equal(badGzip.code, 'INVALID_CONTENT_ENCODING');

    // 3. Server stays completely healthy and responsive afterward
    const healthAfter = await jsonReq(baseUrl, 'GET', '/api/health');
    assert.equal(healthAfter.status, 200);
    assert.equal(healthAfter.data.status, 'OK');
  });

  it('maintains consistent asOfDate and FY alignment across 2026-12 / 2027-01 year boundary', async () => {
    const nwRes = await jsonReq(baseUrl, 'GET', '/api/net-worth?asOfDate=2027-01-01');
    assert.equal(nwRes.status, 200);
    assert.equal(nwRes.data.asOfDate, '2027-01-01');

    const repRes = await jsonReq(baseUrl, 'GET', '/api/reports/overview?month=2027-01&asOfDate=2027-01-01');
    assert.equal(repRes.status, 200);
    assert.equal(repRes.data.month, '2027-01');
    assert.equal(repRes.data.asOfDate, '2027-01-01');
    assert.equal(repRes.data.financialYear, 'FY 2026-27');
    assert.equal(repRes.data.netWorthStatement.asOfDate, '2027-01-01');
  });

  it('safely handles account & subscription names with apostrophes/quotes without inline onclick XSS', async () => {
    const trickyAccNames = ["Vignesh's HDFC", "Acc'); alert(1); //"];
    const createdAccountIds: string[] = [];

    for (const name of trickyAccNames) {
      const accRes = await jsonReq(baseUrl, 'POST', '/api/accounts', {
        name,
        type: 'SAVINGS',
        initialBalancePaise: 10_000,
        currency: 'INR',
      });
      assert.equal(accRes.status, 201);
      assert.equal(accRes.data.name, name);
      createdAccountIds.push(accRes.data.id);
    }

    const subRes = await jsonReq(baseUrl, 'POST', '/api/subscriptions', {
      name: "Netflix's '); alert(1); //",
      amountPaise: 64_900,
      frequency: 'MONTHLY',
      startDate: '2027-01-15',
      accountId: createdAccountIds[0],
    });
    assert.equal(subRes.status, 201);
    assert.equal(subRes.data.name, "Netflix's '); alert(1); //");

    // Verify BOTH HTML files have ZERO dynamic inline on*="...${...}" template interpolations
    const cfoHtml = fs.readFileSync(path.resolve(__dirname, '../src/public/index.html'), 'utf8');
    const cfoInterpolatedHandlers = [...cfoHtml.matchAll(/\bon[a-z]+\s*=\s*"[^"]*\$\{/gi)];
    assert.equal(
      cfoInterpolatedHandlers.length,
      0,
      `Expected 0 interpolated inline handlers in src/public/index.html, found: ${cfoInterpolatedHandlers.map(m => m[0]).join(', ')}`
    );
    assert.ok(cfoHtml.includes('data-action="transfer-shortfall"'));
    assert.ok(cfoHtml.includes('data-reason-label="${escapeHtml(acc.name)}"'));
    assert.ok(cfoHtml.includes('data-reason-label="${escapeHtml(p.name)}"'));

    const caHtml = fs.readFileSync(path.resolve(__dirname, '../nidhish/web/index.html'), 'utf8');
    const caInterpolatedHandlers = [...caHtml.matchAll(/\bon[a-z]+\s*=\s*"[^"]*\$\{/gi)];
    assert.equal(caInterpolatedHandlers.length, 0);
    assert.ok(caHtml.includes('data-action="approve-proposal"'));
    assert.ok(caHtml.includes('readAsDataURL'));
    assert.equal(caHtml.includes('String.fromCharCode(...new Uint8Array'), false);
  });

  it('hardens /api/banks/logo-proxy against localhost, IPs, traversal, SVG/HTML XSS, and oversized bodies', async () => {
    // Domain validation rejections
    const badDomains = [
      'localhost',
      'api.localhost',
      '127.0.0.1',
      '169.254.169.254',
      '[::1]',
      'bank..example.com',
      'hdfcbank.com/evil',
      'intranet.local',
      'notadomain',
    ];
    for (const domain of badDomains) {
      assert.throws(() => validatePublicLogoProxyDomain(domain));
      const res = await jsonReq(baseUrl, 'GET', `/api/banks/logo-proxy?domain=${encodeURIComponent(domain)}`);
      assert.equal(res.status, 400, `Expected 400 for domain ${domain}`);
    }

    // Reject image/svg+xml
    mockProxyHandler = async () =>
      new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
        status: 200,
        headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' },
      });
    const svgRes = await jsonReq(baseUrl, 'GET', '/api/banks/logo-proxy?domain=hdfcbank.com');
    assert.equal(svgRes.status, 415);

    // Reject text/html
    mockProxyHandler = async () =>
      new Response('<html><body><script>alert(1)</script></body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    const htmlRes = await jsonReq(baseUrl, 'GET', '/api/banks/logo-proxy?domain=hdfcbank.com');
    assert.equal(htmlRes.status, 415);

    // Reject oversized response (> 256 KB) even without Content-Length header
    const tooBig = Buffer.alloc(MAX_LOGO_PROXY_BYTES + 1024, 0x41);
    mockProxyHandler = async () =>
      new Response(tooBig, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    const bigRes = await jsonReq(baseUrl, 'GET', '/api/banks/logo-proxy?domain=hdfcbank.com');
    assert.equal(bigRes.status, 413);

    // Accept valid raster PNG with strict sandbox CSP + nosniff
    mockProxyHandler = async () =>
      new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), {
        status: 200,
        headers: { 'Content-Type': 'image/png; charset=binary' },
      });
    const okFetch = await fetch(`${baseUrl}/api/banks/logo-proxy?domain=hdfcbank.com`);
    assert.equal(okFetch.status, 200);
    assert.equal(okFetch.headers.get('content-type'), 'image/png');
    assert.equal(okFetch.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okFetch.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  });

  it('rejects javascript:, data:, http://, and traversal logoUrl values on banks & merchants', async () => {
    const unsafeUrls = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'http://insecure.example.com/logo.png',
      '//evil.example.com/logo.png',
      '/assets/../secret.svg',
      'https://user:pass@example.com/logo.png',
    ];

    for (const badUrl of unsafeUrls) {
      assert.throws(() => assertSafeLogoUrl(badUrl));

      const bankRes = await jsonReq(baseUrl, 'POST', '/api/banks', {
        canonicalName: `Test Bank ${Math.random()}`,
        logoUrl: badUrl,
      });
      assert.equal(bankRes.status, 400, `Expected bank create 400 for ${badUrl}`);

      const merchRes = await jsonReq(baseUrl, 'POST', '/api/merchants', {
        canonicalName: `Test Merchant ${Math.random()}`,
        logoUrl: badUrl,
      });
      assert.equal(merchRes.status, 400, `Expected merchant create 400 for ${badUrl}`);
    }

    // Valid https:// and /assets/... URLs succeed
    const okBank = await jsonReq(baseUrl, 'POST', '/api/banks', {
      canonicalName: 'Safe Test Bank',
      logoUrl: 'https://cdn.example.com/safe-bank.png',
    });
    assert.equal(okBank.status, 201);
    assert.equal(okBank.data.logoUrl, 'https://cdn.example.com/safe-bank.png');

    const okMerch = await jsonReq(baseUrl, 'POST', '/api/merchants', {
      canonicalName: 'Safe Local Merchant',
      logoUrl: '/assets/merchants/safe-local.svg',
    });
    assert.equal(okMerch.status, 201);
    assert.equal(okMerch.data.logoUrl, '/assets/merchants/safe-local.svg');

    // PATCH also rejects unsafe logoUrl
    const badPatch = await jsonReq(baseUrl, 'PATCH', `/api/merchants/${okMerch.data.id}`, {
      logoUrl: 'javascript:alert(1)',
    });
    assert.equal(badPatch.status, 400);
  });

  it('neutralizes zero-width, Unicode-whitespace, and embedded-newline formula payloads in sanitizeCsvCell()', () => {
    assert.equal(sanitizeCsvCell('\u200B=SUM(1)'), "'=SUM(1)");
    assert.equal(sanitizeCsvCell('\uFEFF+CMD()'), "'+CMD()");
    assert.equal(sanitizeCsvCell('\u00A0=HYPERLINK("https://evil.test")'), '"\'\u00A0=HYPERLINK(""https://evil.test"")"');
    assert.equal(sanitizeCsvCell('\n=SUM(1)'), "' =SUM(1)");
    assert.equal(sanitizeCsvCell('Note line 1\r\n=SUM(1)'), 'Note line 1 =SUM(1)');
    assert.equal(sanitizeCsvCell('Note line 1\n=SUM(1)').includes('\n'), false);
    assert.equal(sanitizeCsvCell('Note line 1\r\n=SUM(1)').includes('\r'), false);
    // Genuine numeric cells still pass untouched
    assert.equal(sanitizeCsvCell('1234.56', true), '1234.56');
    assert.equal(sanitizeCsvCell(-4500, true), '-4500');
  });
});

describe('CA Bridge Allowlist, Content-Type & Recursive Paise Hardening', () => {
  let mockCaServer: http.Server;
  let mockCaUrl: string;
  let cfoServer: http.Server;
  let cfoBaseUrl: string;
  let hitCount = 0;

  beforeEach(async () => {
    hitCount = 0;
    mockCaServer = http.createServer((req, res) => {
      hitCount++;
      if (req.url === '/api/v1/ca/health') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html><script>alert("xss")</script></html>');
        return;
      }
      if (req.url === '/api/v1/ca/copilot/stream') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end('data: {"ok":true}\n\ndata: [DONE]\n\n');
        return;
      }
      if (req.url === '/api/v1/ca/ingestion/verify-tax-doc') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ overall_status: 'accept' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>(resolve => mockCaServer.listen(0, '127.0.0.1', () => resolve()));
    const caAddr = mockCaServer.address();
    if (!caAddr || typeof caAddr === 'string') throw new Error('Failed to bind mock CA');
    mockCaUrl = `http://127.0.0.1:${caAddr.port}`;

    const { app } = createApp({ caBridge: { caBaseUrl: mockCaUrl, timeoutMs: 8000 } });
    cfoServer = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => cfoServer.once('listening', resolve));
    const cfoAddr = cfoServer.address();
    if (!cfoAddr || typeof cfoAddr === 'string') throw new Error('Failed to bind CFO');
    cfoBaseUrl = `http://127.0.0.1:${cfoAddr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => cfoServer.close(() => resolve()));
    await new Promise<void>(resolve => mockCaServer.close(() => resolve()));
  });

  it('blocks /api/v1/ca/rules/propose, /approve, /rollback and unknown routes with 403 before contacting upstream', async () => {
    const blockedCalls = [
      { method: 'POST', path: '/api/v1/ca/rules/propose', body: { rule_id: 'R1' } },
      { method: 'POST', path: '/api/v1/ca/rules/PROP-0001/approve', body: { approved_by: 'attacker' } },
      { method: 'POST', path: '/api/v1/ca/rules/rollback', body: { rule_id: 'R1', financial_year: 'FY 2026-27' } },
      { method: 'GET', path: '/api/v1/ca/admin/debug' },
    ];

    for (const c of blockedCalls) {
      const res = await jsonReq(cfoBaseUrl, c.method, c.path, c.body);
      assert.equal(res.status, 403, `Expected 403 for ${c.method} ${c.path}`);
      assert.equal(res.data.code, 'CA_BRIDGE_ROUTE_BLOCKED');
    }

    // Raw TCP path via http.get options object so Node's URL parser does not normalize %2e%2e client-side
    const parsedCfo = new URL(cfoBaseUrl);
    const rawTraversal = await new Promise<{ status: number; data: any }>((resolve, reject) => {
      const req = http.get(
        { hostname: parsedCfo.hostname, port: Number(parsedCfo.port), path: '/api/v1/ca/%2e%2e/health' },
        res => {
          let body = '';
          res.on('data', chunk => { body += chunk; });
          res.on('end', () => resolve({ status: res.statusCode || 0, data: JSON.parse(body) }));
        }
      );
      req.on('error', reject);
    });
    assert.equal(rawTraversal.status, 403);
    assert.equal(rawTraversal.data.code, 'CA_BRIDGE_ROUTE_BLOCKED');
    assert.equal(hitCount, 0);
  });

  it('rejects non-JSON upstream Content-Type with 502 while allowing SSE on /copilot/stream', async () => {
    const htmlRes = await jsonReq(cfoBaseUrl, 'GET', '/api/v1/ca/health');
    assert.equal(htmlRes.status, 502);
    assert.equal(htmlRes.data.code, 'CA_ENGINE_INVALID_CONTENT_TYPE');
    assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');

    const sseFetch = await fetch(`${cfoBaseUrl}/api/v1/ca/copilot/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Which regime is better?' }),
    });
    assert.equal(sseFetch.status, 200);
    assert.match(sseFetch.headers.get('content-type') || '', /text\/event-stream/i);
    assert.equal(sseFetch.headers.get('x-content-type-options'), 'nosniff');
    const sseBody = await sseFetch.text();
    assert.ok(sseBody.includes('[DONE]'));
  });

  it('recursively validates nested *_paise fields including arrays', async () => {
    assert.ok(validatePaiseFields({ payload: { gross_salary_paise: -100 } }));
    assert.ok(validatePaiseFields({ payload: { gross_salary_paise: 12.5 } }));
    assert.ok(validatePaiseFields({ payload: { quarterly_tds_paise: [100_000, -50] } }));
    assert.ok(validatePaiseFields({ items: [{ amountPaise: 99.9 }] }));
    assert.equal(
      validatePaiseFields({
        doc_type: 'FORM_16',
        payload: { gross_salary_paise: 150_000_000, quarterly_tds_paise: [100, 200, 300, 400] },
      }),
      null
    );

    const badNested = await jsonReq(cfoBaseUrl, 'POST', '/api/v1/ca/ingestion/verify-tax-doc', {
      doc_type: 'FORM_16',
      payload: { gross_salary_paise: -500 },
    });
    assert.equal(badNested.status, 400);
    assert.match(badNested.data.error, /payload\.gross_salary_paise/);
    assert.equal(hitCount, 0);

    const okNested = await jsonReq(cfoBaseUrl, 'POST', '/api/v1/ca/ingestion/verify-tax-doc', {
      doc_type: 'FORM_16',
      payload: { gross_salary_paise: 150_000_000, quarterly_tds_paise: [100, 200, 300, 400] },
    });
    assert.equal(okNested.status, 200);
    assert.equal(hitCount, 1);
  });
});
