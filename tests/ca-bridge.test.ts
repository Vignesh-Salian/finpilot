import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app';
import {
  IMAGE_EXTRACT_TIMEOUT_MS,
  resolveBridgeRouteTimeoutMs,
  validatePaiseFields,
  validatePaiseQueryParams,
} from '../src/services/ca-bridge.service';

async function request(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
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
  return { status: res.status, data };
}

describe('Personal CA & Tax Engine Express Bridge (Nidhish36 Integration)', () => {
  let mockCaServer: http.Server;
  let mockCaUrl: string;
  let receivedRequests: Array<{ method: string; url: string; body: any }> = [];

  let cfoServer: http.Server;
  let cfoBaseUrl: string;

  beforeEach(async () => {
    receivedRequests = [];

    mockCaServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', chunk => {
        raw += chunk;
      });
      req.on('end', () => {
        let parsed: any = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = raw;
        }
        receivedRequests.push({ method: req.method || 'GET', url: req.url || '/', body: parsed });

        if (req.url?.startsWith('/api/v1/ca/health?delay=true')) {
          setTimeout(() => {
            if (!res.writableEnded) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ status: 'OK' }));
            }
          }, 400);
          return;
        }

        if (req.url?.startsWith('/api/v1/ca/health')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              status: 'OK',
              service: 'finpilot-personal-ca',
              cfo_bridge_status: 'live_cfo',
              supported_financial_years: ['FY 2024-25', 'FY 2025-26', 'FY 2026-27'],
            })
          );
          return;
        }

        if (req.url?.startsWith('/api/v1/ca/compare-regimes') && req.method === 'POST') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              financial_year: parsed.financial_year || 'FY 2025-26',
              recommended_regime: 'NEW',
              tax_savings_paise: 12_480_000,
              new_regime: { total_tax_paise: 0 },
              old_regime: { total_tax_paise: 12_480_000 },
            })
          );
          return;
        }

        if (req.url?.startsWith('/api/v1/ca/ingestion/extract-image') && req.method === 'POST') {
          setTimeout(() => {
            if (!res.writableEnded) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  detected_doc_type: 'TRANSACTION',
                  confidence: 'HIGH',
                  provider_used: 'mock:vision',
                  fields: { tx_type: 'EXPENSE', amount_rupees: 250 },
                  fields_to_verify: [],
                  warnings: [],
                  summary: 'Mock coffee receipt ₹250',
                })
              );
            }
          }, 250);
          return;
        }

        if (req.url?.startsWith('/api/v1/internal/ca/tax-summary')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              data_source: 'live_cfo',
              financial_year: 'FY 2025-26',
              recommended_regime: 'NEW',
              accrued_tax_provision_paise: 14_560_000,
            })
          );
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Not found' }));
      });
    });

    await new Promise<void>(resolve => mockCaServer.listen(0, '127.0.0.1', () => resolve()));
    const caAddr = mockCaServer.address();
    if (!caAddr || typeof caAddr === 'string') throw new Error('Failed to bind mock CA port');
    mockCaUrl = `http://127.0.0.1:${caAddr.port}`;

    const { app } = createApp({ caBridge: { caBaseUrl: mockCaUrl, timeoutMs: 9000 } });
    cfoServer = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => cfoServer.once('listening', resolve));
    const cfoAddr = cfoServer.address();
    if (!cfoAddr || typeof cfoAddr === 'string') throw new Error('Failed to bind CFO port');
    cfoBaseUrl = `http://127.0.0.1:${cfoAddr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>(resolve => cfoServer.close(() => resolve()));
    await new Promise<void>(resolve => mockCaServer.close(() => resolve()));
  });

  it('validates integer-paise payloads and query params strictly', () => {
    assert.equal(validatePaiseFields({ gross_income_paise: 120_000_000, old_regime_deductions_paise: 0 }), null);
    assert.ok(validatePaiseFields({ gross_income_paise: -100 }));
    assert.ok(validatePaiseFields({ gross_income_paise: 1234.56 }));
    assert.ok(validatePaiseFields({ gross_income_paise: Number.NaN }));
    assert.ok(validatePaiseFields({ gross_income_paise: '10000' as any }));

    assert.equal(validatePaiseQueryParams({ salary_gross_paise: '180000000' }), null);
    assert.ok(validatePaiseQueryParams({ salary_gross_paise: '-500' }));
    assert.ok(validatePaiseQueryParams({ salary_gross_paise: '12.5' }));
  });

  it('forwards valid GET & POST requests to /api/v1/ca/* and /api/v1/internal/ca/* without mutating CFO ledger', async () => {
    const accountsBefore = (await request(cfoBaseUrl, 'GET', '/api/accounts')).data;

    const healthRes = await request(cfoBaseUrl, 'GET', '/api/v1/ca/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.data.status, 'OK');
    assert.deepEqual(healthRes.data.supported_financial_years, ['FY 2024-25', 'FY 2025-26', 'FY 2026-27']);

    const compareRes = await request(cfoBaseUrl, 'POST', '/api/v1/ca/compare-regimes', {
      gross_income_paise: 120_000_000,
      old_regime_deductions_paise: 15_000_000,
      is_salaried: true,
      financial_year: 'FY 2025-26',
    });
    assert.equal(compareRes.status, 200);
    assert.equal(compareRes.data.recommended_regime, 'NEW');
    assert.equal(compareRes.data.tax_savings_paise, 12_480_000);

    const summaryRes = await request(
      cfoBaseUrl,
      'GET',
      '/api/v1/internal/ca/tax-summary?financial_year=FY%202025-26&salary_gross_paise=180000000'
    );
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.data.accrued_tax_provision_paise, 14_560_000);

    assert.equal(receivedRequests.length, 3);
    assert.equal(receivedRequests[1].url, '/api/v1/ca/compare-regimes');
    assert.equal(receivedRequests[2].url, '/api/v1/internal/ca/tax-summary?financial_year=FY%202025-26&salary_gross_paise=180000000');

    // Verify CFO ledger invariance
    const accountsAfter = (await request(cfoBaseUrl, 'GET', '/api/accounts')).data;
    assert.deepEqual(accountsAfter, accountsBefore);
  });

  it('rejects negative, float, or invalid paise inputs with 400 before contacting upstream', async () => {
    const negRes = await request(cfoBaseUrl, 'POST', '/api/v1/ca/compare-regimes', {
      gross_income_paise: -50_000,
      old_regime_deductions_paise: 0,
      financial_year: 'FY 2025-26',
    });
    assert.equal(negRes.status, 400);
    assert.match(negRes.data.error, /gross_income_paise/);

    const floatRes = await request(cfoBaseUrl, 'POST', '/api/v1/ca/compare-regimes', {
      gross_income_paise: 120000.5,
      old_regime_deductions_paise: 0,
      financial_year: 'FY 2025-26',
    });
    assert.equal(floatRes.status, 400);

    const badQueryRes = await request(
      cfoBaseUrl,
      'GET',
      '/api/v1/internal/ca/tax-summary?salary_gross_paise=-100'
    );
    assert.equal(badQueryRes.status, 400);

    // Upstream should never have been called for invalid inputs
    assert.equal(receivedRequests.length, 0);
  });

  it('returns 503 CA_ENGINE_UNAVAILABLE gracefully without leaking caBaseUrl when Python CA service is offline or times out', async () => {
    // Bind an ephemeral loopback server and immediately close it for deterministic ECONNREFUSED
    const closedServer = http.createServer();
    await new Promise<void>(resolve => closedServer.listen(0, '127.0.0.1', () => resolve()));
    const closedAddr = closedServer.address();
    if (!closedAddr || typeof closedAddr === 'string') throw new Error('Failed to bind ephemeral port');
    const unusedPort = closedAddr.port;
    await new Promise<void>(resolve => closedServer.close(() => resolve()));

    const { app } = createApp({
      caBridge: { caBaseUrl: `http://127.0.0.1:${unusedPort}`, timeoutMs: 2000 }
    });
    const offlineServer = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => offlineServer.once('listening', resolve));
    const addr = offlineServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind offline test port');
    const offlineUrl = `http://127.0.0.1:${addr.port}`;

    // Also verify timeout handling cleanly against the dedicated delayed route
    const { app: slowApp } = createApp({
      caBridge: { caBaseUrl: mockCaUrl, timeoutMs: 120 }
    });
    const slowServer = slowApp.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => slowServer.once('listening', resolve));
    const slowAddr = slowServer.address();
    if (!slowAddr || typeof slowAddr === 'string') throw new Error('Failed to bind timeout test port');
    const slowUrl = `http://127.0.0.1:${slowAddr.port}`;

    try {
      const res = await request(offlineUrl, 'GET', '/api/v1/ca/health');
      assert.equal(res.status, 503);
      assert.equal(res.data.code, 'CA_ENGINE_UNAVAILABLE');
      assert.equal(res.data.caBaseUrl, undefined);
      assert.match(res.data.hint, /Core CFO features remain active/i);

      const timeoutRes = await request(slowUrl, 'GET', '/api/v1/ca/health?delay=true');
      assert.equal(timeoutRes.status, 503);
      assert.equal(timeoutRes.data.code, 'CA_ENGINE_UNAVAILABLE');
      assert.equal(timeoutRes.data.caBaseUrl, undefined);
      assert.match(timeoutRes.data.error, /timed out/i);
    } finally {
      await new Promise<void>(resolve => offlineServer.close(() => resolve()));
      await new Promise<void>(resolve => slowServer.close(() => resolve()));
    }
  });

  it('applies a 30s upstream timeout override for POST /api/v1/ca/ingestion/extract-image while keeping 10s default on other routes', async () => {
    assert.equal(IMAGE_EXTRACT_TIMEOUT_MS, 30_000);
    assert.equal(resolveBridgeRouteTimeoutMs('POST', '/api/v1/ca/ingestion/extract-image'), 30_000);
    assert.equal(resolveBridgeRouteTimeoutMs('GET', '/api/v1/ca/health'), 10_000);
    assert.equal(resolveBridgeRouteTimeoutMs('POST', '/api/v1/ca/compare-regimes'), 10_000);

    const { app } = createApp({
      caBridge: { caBaseUrl: mockCaUrl, timeoutMs: 100, imageExtractTimeoutMs: 2000 },
    });
    const srv = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => srv.once('listening', resolve));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind bridge timeout test port');
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      const slowHealth = await request(url, 'GET', '/api/v1/ca/health?delay=true');
      assert.equal(slowHealth.status, 503);

      const visionRes = await request(url, 'POST', '/api/v1/ca/ingestion/extract-image', {
        doc_type: 'TRANSACTION',
        image_base64: 'iVBORw0KGgo=',
      });
      assert.equal(visionRes.status, 200);
      assert.equal(visionRes.data.detected_doc_type, 'TRANSACTION');
    } finally {
      await new Promise<void>(resolve => srv.close(() => resolve()));
    }
  });
});
