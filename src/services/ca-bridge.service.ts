import { Request, Response, Router } from 'express';

export interface CaBridgeOptions {
  caBaseUrl?: string;
  timeoutMs?: number;
}

const DEFAULT_CA_BASE_URL = 'http://127.0.0.1:8000';
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_PAISE_VALIDATION_DEPTH = 20;

/**
 * Explicit user-safe route allowlist for the Express -> Personal CA bridge.
 * Statutory rule mutation endpoints (`/api/v1/ca/rules/propose`, `/approve`, `/rollback`)
 * are intentionally EXCLUDED and blocked with 403 Forbidden.
 */
const ALLOWED_CA_BRIDGE_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/v1/ca/health',
  'POST /api/v1/ca/compare-regimes',
  'POST /api/v1/ca/tds/reconcile',
  'GET /api/v1/ca/advance-tax-schedule',
  'GET /api/v1/ca/proactive-alerts',
  'GET /api/v1/ca/savings-plan',
  'GET /api/v1/ca/itr-prefill',
  'GET /api/v1/ca/rules/proposals',
  'GET /api/v1/ca/rules/audit-log',
  'POST /api/v1/ca/ingestion/parse-statement',
  'POST /api/v1/ca/ingestion/parse-pdf',
  'POST /api/v1/ca/ingestion/verify-tax-doc',
  'POST /api/v1/ca/copilot/ask',
  'POST /api/v1/ca/copilot/stream',
  'GET /api/v1/ca/copilot/dossier',
  'GET /api/v1/ca/copilot/local-llm/status',
  'GET /api/v1/internal/ca/tax-summary',
  'POST /api/v1/internal/ca/tax-summary',
  'POST /api/v1/internal/ca/simulate-impact',
  'GET /api/v1/internal/ca/tax-deductions/loans-deposits',
  'GET /api/v1/internal/ca/tax-rules/status',
]);

function isValidPaiseInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

/**
 * Recursively validates that any `*_paise` / `*Paise` keys in a JSON payload (including nested
 * objects and arrays) are finite, non-negative safe integers (or arrays thereof, e.g. quarterly TDS).
 * Prevents floating-point drift, NaN, Infinity, or negative amounts from crossing the Express -> CA boundary.
 */
export function validatePaiseFields(
  node: unknown,
  pathPrefix = '',
  depth = 0
): string | null {
  if (depth > MAX_PAISE_VALIDATION_DEPTH) {
    return 'Request payload exceeds maximum supported nesting depth.';
  }
  if (node === null || typeof node !== 'object') {
    return null;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const err = validatePaiseFields(node[i], `${pathPrefix}[${i}]`, depth + 1);
      if (err) return err;
    }
    return null;
  }

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const fieldPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (key.endsWith('_paise') || key.endsWith('Paise')) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          if (!isValidPaiseInteger(value[i])) {
            return `Invalid field "${fieldPath}[${i}]": expected a non-negative integer in paise.`;
          }
        }
        continue;
      }
      if (!isValidPaiseInteger(value)) {
        return `Invalid field "${fieldPath}": expected a non-negative integer in paise.`;
      }
      continue;
    }

    if (value !== null && typeof value === 'object') {
      const nestedErr = validatePaiseFields(value, fieldPath, depth + 1);
      if (nestedErr) return nestedErr;
    }
  }
  return null;
}

/**
 * Validates numeric `*_paise` query parameters on GET endpoints.
 */
export function validatePaiseQueryParams(query: Record<string, unknown>): string | null {
  for (const [key, raw] of Object.entries(query)) {
    if (!key.endsWith('_paise') && !key.endsWith('Paise')) continue;
    if (raw === undefined || raw === '') continue;
    const str = Array.isArray(raw) ? String(raw[0]) : String(raw);
    if (!/^\d+$/.test(str)) {
      return `Invalid query parameter "${key}": expected a non-negative integer in paise.`;
    }
    const parsed = Number(str);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return `Invalid query parameter "${key}": value out of safe integer range.`;
    }
  }
  return null;
}

function normalizeBridgePathname(originalUrl: string): string | null {
  const rawPath = originalUrl.split('?')[0] || '';
  if (!rawPath || rawPath.includes('\\') || rawPath.includes('//')) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('//')) {
    return null;
  }
  return rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
}

/**
 * Creates an Express Router that bridges allowlisted `/api/v1/ca/*` and `/api/v1/internal/ca/*`
 * routes to Nidhish's Python FastAPI Personal CA & Tax Engine (`nidhish/api/app.py`).
 *
 * Guarantees:
 * - Zero duplication of statutory tax rules (Python engine remains single source of truth).
 * - Explicit user-safe route allowlist (blocks rule mutation endpoints `/propose`, `/approve`, `/rollback`).
 * - Recursive integer-paise boundary validation (400 on invalid inputs, zero CFO state mutation).
 * - Strict upstream Content-Type enforcement (`application/json`, or `text/event-stream` on `/copilot/stream`).
 * - Graceful 503 JSON response without leaking internal upstream URLs when Python CA is offline.
 */
export function createCaBridgeRouter(options: CaBridgeOptions = {}): Router {
  const router = Router();
  const baseUrl = (options.caBaseUrl || process.env.FINPILOT_CA_BASE_URL || DEFAULT_CA_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  router.all(/.*/, async (req: Request, res: Response) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const method = req.method.toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      return res.status(405).json({ error: `Method ${method} not allowed on Personal CA bridge.` });
    }

    const normalizedPath = normalizeBridgePathname(req.originalUrl);
    if (!normalizedPath || !ALLOWED_CA_BRIDGE_ROUTES.has(`${method} ${normalizedPath}`)) {
      return res.status(403).json({
        error: 'This Personal CA route is not permitted through the Express bridge.',
        code: 'CA_BRIDGE_ROUTE_BLOCKED',
      });
    }

    // 1. Validate query params
    const queryErr = validatePaiseQueryParams(req.query as Record<string, unknown>);
    if (queryErr) {
      return res.status(400).json({ error: queryErr });
    }

    // 2. Validate JSON body recursively on POST
    if (method === 'POST') {
      if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const bodyErr = validatePaiseFields(req.body as Record<string, unknown>);
      if (bodyErr) {
        return res.status(400).json({ error: bodyErr });
      }
    }

    // 3. Forward to Personal CA FastAPI service preserving exact original path + query string
    const targetUrl = `${baseUrl}${req.originalUrl}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const isStreamRoute = method === 'POST' && normalizedPath === '/api/v1/ca/copilot/stream';

    try {
      const fetchInit: RequestInit = {
        method,
        headers: {
          Accept: isStreamRoute ? 'text/event-stream, application/json' : 'application/json',
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        signal: controller.signal,
      };
      if (method === 'POST') {
        fetchInit.body = JSON.stringify(req.body);
      }

      const upstream = await fetch(targetUrl, fetchInit);
      const rawContentType = upstream.headers.get('content-type') || '';
      const baseMime = rawContentType.split(';')[0].trim().toLowerCase();
      const rawText = await upstream.text();

      if (isStreamRoute && baseMime === 'text/event-stream') {
        res.status(upstream.status);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(rawText);
      }

      if (baseMime === 'application/json' || baseMime === 'application/problem+json') {
        try {
          const parsedJson = JSON.parse(rawText);
          return res.status(upstream.status).json(parsedJson);
        } catch {
          return res.status(502).json({
            error: 'Personal CA & Tax Engine returned malformed JSON.',
            code: 'CA_ENGINE_INVALID_RESPONSE',
          });
        }
      }

      return res.status(502).json({
        error: 'Personal CA & Tax Engine returned an unsupported content type.',
        code: 'CA_ENGINE_INVALID_CONTENT_TYPE',
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      return res.status(503).json({
        error: isTimeout
          ? 'Personal CA & Tax Engine timed out while processing the request.'
          : 'Personal CA & Tax Engine is currently offline.',
        code: 'CA_ENGINE_UNAVAILABLE',
        hint: 'Start the Personal CA service with: python -m nidhish.run_server',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
