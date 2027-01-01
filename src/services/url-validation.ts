import { ValidationError } from '../domain/errors';

export const ALLOWED_LOGO_PROXY_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon'
]);

export const MAX_LOGO_PROXY_BYTES = 256 * 1024; // 256 KB

const RELATIVE_ASSET_LOGO_REGEX = /^\/assets\/[a-zA-Z0-9._/-]+$/;
const PUBLIC_HOSTNAME_REGEX =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const RESERVED_LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa'];

/**
 * Validates user-supplied `logoUrl` strings stored on Bank or Merchant records.
 * Strictly allows `https://` URLs (without embedded credentials) or relative `/assets/...` paths
 * (without path traversal `..` or protocol-relative `//`).
 * Rejects `javascript:`, `data:`, `http://`, `file:`, `vbscript:`, etc.
 */
export function assertSafeLogoUrl(rawUrl: unknown, fieldName = 'logoUrl'): string {
  if (typeof rawUrl !== 'string') {
    throw new ValidationError(`Invalid ${fieldName}: must be a string URL.`);
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ValidationError(`Invalid ${fieldName}: URL cannot be empty.`);
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    throw new ValidationError(`Invalid ${fieldName}: URL must not contain whitespace or control characters.`);
  }

  // Allow relative local static assets under /assets/
  if (trimmed.startsWith('/')) {
    if (
      trimmed.startsWith('//') ||
      trimmed.includes('..') ||
      trimmed.includes('\\') ||
      !RELATIVE_ASSET_LOGO_REGEX.test(trimmed)
    ) {
      throw new ValidationError(
        `Invalid ${fieldName}: relative logo URLs must reside strictly under /assets/.`
      );
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError(
      `Invalid ${fieldName}: must be a valid https:// URL or relative /assets/... path.`
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new ValidationError(
      `Invalid ${fieldName}: only https:// or relative /assets/... URLs are allowed.`
    );
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new ValidationError(`Invalid ${fieldName}: URL must have a valid hostname without credentials.`);
  }

  return trimmed;
}

/**
 * Strictly validates a domain query parameter for `/api/banks/logo-proxy`.
 * Rejects IP literals, `localhost`, reserved internal TLDs, `..`, paths, ports, and malformed hostnames.
 */
export function validatePublicLogoProxyDomain(rawDomain: unknown): string {
  if (typeof rawDomain !== 'string') {
    throw new ValidationError('Domain parameter is required.');
  }
  const trimmed = rawDomain.trim().toLowerCase();
  if (!trimmed) {
    throw new ValidationError('Domain parameter is required.');
  }
  if (
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes(':') ||
    trimmed.includes('@') ||
    trimmed.includes('[') ||
    trimmed.includes(']')
  ) {
    throw new ValidationError('Invalid domain parameter.');
  }
  if (trimmed === 'localhost' || RESERVED_LOCAL_SUFFIXES.some(suffix => trimmed.endsWith(suffix))) {
    throw new ValidationError('Local or internal domains are not permitted for logo proxy.');
  }
  if (!PUBLIC_HOSTNAME_REGEX.test(trimmed)) {
    throw new ValidationError('Domain must be a valid public hostname (e.g. hdfcbank.com).');
  }
  return trimmed;
}
