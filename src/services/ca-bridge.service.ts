import { Request, RequestHandler, Response, Router } from 'express';

export interface CaBridgeOptions {
  caBaseUrl?: string;
  timeoutMs?: number;
  /**
   * Upstream timeout override for Vision extraction (`POST /api/v1/ca/ingestion/extract-image`).
   * Defaults to 30_000 ms to exceed FastAPI's 25 s Vision LLM client timeout.
   */
  imageExtractTimeoutMs?: number;
  /**
   * Optional service-to-service token forwarded as `X-FinPilot-Internal-Token`.
   * Defaults dynamically to `process.env.FINPILOT_INTERNAL_CFO_TOKEN`.
   */
  internalToken?: string;
}

const DEFAULT_CA_BASE_URL = 'http://127.0.0.1:8000';
const DEFAULT_TIMEOUT_MS = 10_000;
export const IMAGE_EXTRACT_TIMEOUT_MS = 30_000;
const MAX_PAISE_VALIDATION_DEPTH = 20;

export function resolveBridgeRouteTimeoutMs(
  method: string,
  normalizedPath: string,
  defaultTimeoutMs = DEFAULT_TIMEOUT_MS,
  imageExtractTimeoutMs = IMAGE_EXTRACT_TIMEOUT_MS
): number {
  if (method.toUpperCase() === 'POST' && normalizedPath === '/api/v1/ca/ingestion/extract-image') {
    return imageExtractTimeoutMs;
  }
  return defaultTimeoutMs;
}

export function resolveCaBaseUrl(explicit?: string): string {
  return (
    explicit ||
    process.env.CA_ENGINE_URL ||
    process.env.FINPILOT_CA_BASE_URL ||
    DEFAULT_CA_BASE_URL
  ).replace(/\/+$/, '');
}

function resolveInternalServiceToken(explicit?: string): string {
  if (explicit !== undefined) return explicit.trim();
  return (process.env.FINPILOT_INTERNAL_CFO_TOKEN || '').trim();
}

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
  'POST /api/v1/ca/ingestion/extract-image',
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

function renderCaOfflineHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FinPilot Tax &amp; CA Engine — Temporarily Unavailable</title>
  <script>
    (function(){
      try {
        var saved = localStorage.getItem('finpilot-theme') || localStorage.getItem('finpilot_theme');
        if (saved === 'dark' || (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
          document.documentElement.setAttribute('data-theme', 'dark');
        }
      } catch (e) {}
    })();
  </script>
  <style>
    :root {
      --bg: #F4F4F1;
      --card: #FFFFFF;
      --border: rgba(17, 17, 19, 0.10);
      --ink: #111113;
      --muted: #66676E;
      --accent: #FF4F17;
      --btn-bg: #111113;
      --btn-ink: #FFFFFF;
    }
    [data-theme="dark"] {
      --bg: #0A0807;
      --card: #151210;
      --border: rgba(255, 232, 210, 0.11);
      --ink: #F5F2EE;
      --muted: #A39B93;
      --accent: #FF6B2B;
      --btn-bg: #FAF7F4;
      --btn-ink: #111111;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 28px 26px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.08);
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 14px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent);
    }
    h1 {
      margin: 0 0 10px;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    p {
      margin: 0 0 22px;
      font-size: 14px;
      line-height: 1.55;
      color: var(--muted);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 16px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--ink);
    }
    .btn-primary {
      background: var(--btn-bg);
      color: var(--btn-ink);
      border-color: transparent;
    }
  </style>
</head>
<body>
  <main class="card" role="status">
    <div class="pill"><span class="dot" aria-hidden="true"></span>FinPilot Tax &amp; CA Engine</div>
    <h1>Tax &amp; CA Engine is temporarily unavailable</h1>
    <p>Tax &amp; CA Engine is waking up or temporarily unavailable. Core CFO features remain active.</p>
    <div class="actions">
      <button type="button" class="btn btn-primary" onclick="window.location.reload()">Retry Connection</button>
      <a class="btn" href="/?app=1">Return to FinPilot CFO</a>
    </div>
  </main>
</body>
</html>`;
}

/**
 * Same-origin proxy handler for `GET /ca` that serves the Full CA UI from `CA_ENGINE_URL`
 * without exposing upstream ports or hostnames, degrading cleanly to an offline fallback page.
 */
export function createCaUiProxyHandler(options: CaBridgeOptions = {}): RequestHandler {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return async (_req: Request, res: Response) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const baseUrl = resolveCaBaseUrl(options.caBaseUrl);
    const internalToken = resolveInternalServiceToken(options.internalToken);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const upstream = await fetch(`${baseUrl}/`, {
        method: 'GET',
        headers: {
          Accept: 'text/html',
          ...(internalToken ? { 'X-FinPilot-Internal-Token': internalToken } : {}),
        },
        signal: controller.signal,
      });

      const rawContentType = upstream.headers.get('content-type') || '';
      const baseMime = rawContentType.split(';')[0].trim().toLowerCase();
      if (!upstream.ok || baseMime !== 'text/html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(503).send(renderCaOfflineHtml());
      }

      const html = await upstream.text();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(html);
    } catch {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(503).send(renderCaOfflineHtml());
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Creates an Express Router that bridges allowlisted `/api/v1/ca/*` and `/api/v1/internal/ca/*`
 * routes to the Python FastAPI Tax & CA Engine (`CA_ENGINE_URL`).
 *
 * Guarantees:
 * - Zero duplication of statutory tax rules (Python engine remains single source of truth).
 * - Explicit user-safe route allowlist (blocks rule mutation endpoints `/propose`, `/approve`, `/rollback`).
 * - Recursive integer-paise boundary validation (400 on invalid inputs, zero CFO state mutation).
 * - Forwards `X-FinPilot-Internal-Token` when configured on the server (never exposed to browser JS).
 * - Strict upstream Content-Type enforcement (`application/json`, or `text/event-stream` on `/copilot/stream`).
 * - Graceful 503 JSON response without leaking internal upstream URLs when the CA service is offline.
 */
export function createCaBridgeRouter(options: CaBridgeOptions = {}): Router {
  const router = Router();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const imageExtractTimeoutMs = options.imageExtractTimeoutMs ?? IMAGE_EXTRACT_TIMEOUT_MS;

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

    // 3. Forward to Tax & CA FastAPI service preserving exact original path + query string
    const baseUrl = resolveCaBaseUrl(options.caBaseUrl);
    const internalToken = resolveInternalServiceToken(options.internalToken);
    const targetUrl = `${baseUrl}${req.originalUrl}`;
    const routeTimeoutMs = resolveBridgeRouteTimeoutMs(method, normalizedPath, timeoutMs, imageExtractTimeoutMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), routeTimeoutMs);
    const isStreamRoute = method === 'POST' && normalizedPath === '/api/v1/ca/copilot/stream';

    try {
      const fetchInit: RequestInit = {
        method,
        headers: {
          Accept: isStreamRoute ? 'text/event-stream, application/json' : 'application/json',
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
          ...(internalToken ? { 'X-FinPilot-Internal-Token': internalToken } : {}),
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
            error: 'Tax & CA Engine returned malformed JSON.',
            code: 'CA_ENGINE_INVALID_RESPONSE',
          });
        }
      }

      return res.status(502).json({
        error: 'Tax & CA Engine returned an unsupported content type.',
        code: 'CA_ENGINE_INVALID_CONTENT_TYPE',
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      return res.status(503).json({
        error: isTimeout
          ? 'Tax & CA Engine timed out while processing the request.'
          : 'Tax & CA Engine is waking up or temporarily unavailable.',
        code: 'CA_ENGINE_UNAVAILABLE',
        hint: 'Core CFO features remain active. Please retry shortly.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
