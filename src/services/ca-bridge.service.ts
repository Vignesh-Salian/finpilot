import { Request, Response, Router } from 'express';

export interface CaBridgeOptions {
  caBaseUrl?: string;
  timeoutMs?: number;
}

const DEFAULT_CA_BASE_URL = 'http://127.0.0.1:8000';
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Validates that any `*_paise` keys in a JSON payload (top-level) are finite,
 * non-negative safe integers. Prevents floating-point drift, NaN, Infinity,
 * or negative amounts from crossing the Express -> Personal CA boundary.
 */
export function validatePaiseFields(obj: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(obj)) {
    if (!key.endsWith('_paise') && !key.endsWith('Paise')) continue;
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
      return `Invalid field "${key}": expected a non-negative integer in paise.`;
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

/**
 * Creates an Express Router that bridges `/api/v1/ca/*` and `/api/v1/internal/ca/*`
 * to Nidhish's Python FastAPI Personal CA & Tax Engine (`nidhish/api/app.py`).
 *
 * Guarantees:
 * - Zero duplication of statutory tax rules (Python engine remains single source of truth).
 * - Strict integer-paise boundary validation (400 on invalid inputs, zero CFO state mutation).
 * - Graceful 503 JSON response when the Python CA service is offline.
 */
export function createCaBridgeRouter(options: CaBridgeOptions = {}): Router {
  const router = Router();
  const baseUrl = (options.caBaseUrl || process.env.FINPILOT_CA_BASE_URL || DEFAULT_CA_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  router.all(/.*/, async (req: Request, res: Response) => {
    const method = req.method.toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      return res.status(405).json({ error: `Method ${method} not allowed on Personal CA bridge.` });
    }

    // 1. Validate query params
    const queryErr = validatePaiseQueryParams(req.query as Record<string, unknown>);
    if (queryErr) {
      return res.status(400).json({ error: queryErr });
    }

    // 2. Validate JSON body on POST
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

    try {
      const fetchInit: RequestInit = {
        method,
        headers: {
          Accept: 'application/json',
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        signal: controller.signal,
      };
      if (method === 'POST') {
        fetchInit.body = JSON.stringify(req.body);
      }

      const upstream = await fetch(targetUrl, fetchInit);
      const contentType = upstream.headers.get('content-type') || 'application/json';
      const rawText = await upstream.text();

      res.status(upstream.status);
      if (contentType.includes('application/json')) {
        try {
          return res.json(JSON.parse(rawText));
        } catch {
          return res.type('application/json').send(rawText);
        }
      }
      return res.type(contentType).send(rawText);
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      return res.status(503).json({
        error: isTimeout
          ? 'Personal CA & Tax Engine timed out while processing the request.'
          : 'Personal CA & Tax Engine is currently offline.',
        code: 'CA_ENGINE_UNAVAILABLE',
        caBaseUrl: baseUrl,
        hint: 'Start the Personal CA service with: python -m nidhish.run_server',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
