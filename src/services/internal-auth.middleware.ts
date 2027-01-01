import crypto from 'crypto';
import { NextFunction, Request, RequestHandler, Response } from 'express';

export interface InternalAuthContext {
  authenticated: boolean;
  verifiedUserId?: string;
}

export interface InternalAuthenticatedRequest extends Request {
  internalAuth?: InternalAuthContext;
}

export interface InternalCfoAuthOptions {
  /**
   * Shared secret or service token required for `/api/v1/internal/cfo/*` callers.
   * When omitted, falls back to `process.env.FINPILOT_INTERNAL_CFO_TOKEN`.
   */
  expectedToken?: string;
  /**
   * Force authentication even when no token is configured (returns 503 INTERNAL_AUTH_NOT_CONFIGURED).
   * Always enforced automatically when `NODE_ENV === 'production'`.
   */
  requireAuth?: boolean;
  /**
   * Optional override for NODE_ENV (used in deterministic tests).
   */
  nodeEnv?: string;
  /**
   * Optional verified user identity derived from service/session auth context (never query params).
   */
  verifiedUserId?: string;
}

let hasLoggedOpenDevAuthWarning = false;

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Constant-time token comparison using fixed 32-byte SHA-256 digests so
 * expected token length is never leaked via early return or timing side-channels.
 */
export function timingSafeTokenEquals(provided: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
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
 * Service-to-service authentication middleware for all `/api/v1/internal/cfo/*` routes.
 *
 * Security posture:
 * - Pre-hashes both provided and expected tokens with SHA-256 before `crypto.timingSafeEqual`.
 * - Fails CLOSED in production (`NODE_ENV === 'production'` or explicit `requireAuth: true`):
 *   - Returns `503` (`INTERNAL_AUTH_NOT_CONFIGURED`) if `FINPILOT_INTERNAL_CFO_TOKEN` is unset.
 *   - Returns `401` (`UNAUTHORIZED`) if `X-FinPilot-Internal-Token` / `Authorization: Bearer` is missing or invalid.
 * - In local dev (`NODE_ENV !== 'production'` and token unset and `requireAuth` not true),
 *   allows pass-through with a one-time startup warning so local development stays frictionless.
 */
export function createInternalCfoAuthMiddleware(
  options: InternalCfoAuthOptions = {}
): RequestHandler {
  const initEnv = (options.nodeEnv ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
  const initConfigured =
    options.expectedToken !== undefined
      ? options.expectedToken.trim()
      : (process.env.FINPILOT_INTERNAL_CFO_TOKEN || '').trim();

  if (
    initEnv !== 'production' &&
    !options.requireAuth &&
    initConfigured.length === 0 &&
    !hasLoggedOpenDevAuthWarning &&
    !process.env.NODE_TEST_CONTEXT
  ) {
    hasLoggedOpenDevAuthWarning = true;
    console.warn(
      '[FinPilot] Warning: FINPILOT_INTERNAL_CFO_TOKEN is unset; /api/v1/internal/cfo/* routes are open in non-production dev mode.'
    );
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const effectiveEnv = (options.nodeEnv ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
    const isProduction = effectiveEnv === 'production';
    const configured =
      options.expectedToken !== undefined
        ? options.expectedToken.trim()
        : (process.env.FINPILOT_INTERNAL_CFO_TOKEN || '').trim();

    const enforce = Boolean(options.requireAuth || isProduction || configured.length > 0);
    if (!enforce) {
      (req as InternalAuthenticatedRequest).internalAuth = {
        authenticated: false,
        verifiedUserId: options.verifiedUserId
      };
      return next();
    }

    if (!configured) {
      return res.status(503).json({
        error: 'Internal CFO authentication is required but FINPILOT_INTERNAL_CFO_TOKEN is not configured.',
        code: 'INTERNAL_AUTH_NOT_CONFIGURED'
      });
    }

    const provided = extractInternalToken(req);
    if (!provided || !timingSafeTokenEquals(provided, configured)) {
      return res.status(401).json({
        error: 'Unauthorized internal CFO request. Provide a valid X-FinPilot-Internal-Token or Bearer token.',
        code: 'UNAUTHORIZED'
      });
    }

    (req as InternalAuthenticatedRequest).internalAuth = {
      authenticated: true,
      verifiedUserId: options.verifiedUserId
    };
    return next();
  };
}
