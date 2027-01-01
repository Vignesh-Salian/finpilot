import crypto from 'crypto';
import { NextFunction, Request, RequestHandler, Response } from 'express';

export interface InternalCfoAuthOptions {
  /**
   * Shared secret or service token required for `/api/v1/internal/cfo/*` callers.
   * When omitted, falls back to `process.env.FINPILOT_INTERNAL_CFO_TOKEN`.
   */
  expectedToken?: string;
  /**
   * Force authentication even when no token is configured (returns 503 if misconfigured).
   * Defaults to false so local dev remains seamless until `feature/security-hardening`.
   */
  requireAuth?: boolean;
}

function timingSafeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractInternalToken(req: Request): string | null {
  const headerToken = req.header('x-finpilot-internal-token');
  if (typeof headerToken === 'string' && headerToken.trim() !== '') {
    return headerToken.trim();
  }
  const auth = req.header('authorization');
  if (typeof auth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match && match[1].trim() !== '') {
      return match[1].trim();
    }
  }
  return null;
}

/**
 * Security-readiness middleware seam for internal service-to-service CFO telemetry routes.
 *
 * Current posture (pre-`feature/security-hardening`):
 * - If `expectedToken` or `process.env.FINPILOT_INTERNAL_CFO_TOKEN` is set (or `requireAuth: true`),
 *   requests MUST present a matching `X-FinPilot-Internal-Token` or `Authorization: Bearer <token>`
 *   verified with constant-time comparison.
 * - If neither is configured in local dev, requests pass through so local Express <-> FastAPI
 *   integration stays frictionless until `feature/security-hardening` enforces signed service tokens.
 */
export function createInternalCfoAuthMiddleware(
  options: InternalCfoAuthOptions = {}
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const configured =
      options.expectedToken !== undefined
        ? options.expectedToken.trim()
        : (process.env.FINPILOT_INTERNAL_CFO_TOKEN || '').trim();

    const enforce = Boolean(options.requireAuth || configured.length > 0);
    if (!enforce) {
      return next();
    }

    if (!configured) {
      return res.status(503).json({
        error: 'Internal CFO authentication is required but FINPILOT_INTERNAL_CFO_TOKEN is not configured.',
        code: 'INTERNAL_AUTH_MISCONFIGURED'
      });
    }

    const provided = extractInternalToken(req);
    if (!provided || !timingSafeTokenEquals(provided, configured)) {
      return res.status(401).json({
        error: 'Unauthorized internal CFO request. Provide a valid X-FinPilot-Internal-Token or Bearer token.',
        code: 'INTERNAL_AUTH_REQUIRED'
      });
    }

    return next();
  };
}
