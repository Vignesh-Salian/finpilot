import fs from 'fs';
import path from 'path';

let envLoaded = false;

/**
 * Lightweight zero-dependency .env loader.
 * Loads key=value pairs from project root .env into process.env without
 * overwriting variables already defined in the environment.
 */
export function loadEnv(envPath?: string): void {
  if (envLoaded) return;

  const candidatePaths = envPath
    ? [envPath]
    : [
        path.resolve(process.cwd(), '.env'),
        path.resolve(__dirname, '../../.env')
      ];

  for (const candidate of candidatePaths) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
      envLoaded = true;
      return;
    } catch {
      // Non-blocking: missing or unreadable .env must never crash app startup
    }
  }
  envLoaded = true;
}

/**
 * Returns the Logo.dev CDN publishable token (pk_*).
 * Strictly rejects any sk_* secret key so secrets are never used or exposed.
 */
export function getLogoDevPublishableToken(explicitToken?: string): string | null {
  const token = (explicitToken ?? process.env.LOGO_DEV_TOKEN ?? '').trim();
  if (!token) return null;
  if (/^sk_/i.test(token)) {
    return null;
  }
  return token;
}

/**
 * Returns the Logo.dev API Secret Key (sk_*) strictly for server-side
 * authenticated requests (e.g. GET /api/brands/search).
 * NEVER expose this value in API responses or frontend assets.
 */
export function getLogoDevSecretKey(explicitKey?: string): string | null {
  const key = (explicitKey ?? process.env.LOGO_DEV_SECRET_KEY ?? '').trim();
  if (!key) return null;
  return key;
}
