// ============================================================================
// oauth-exchange.ts — one-time OAuth session handoff codes
// ============================================================================
// docs/SERVER-PATCH-OAUTH.md (patch applied 2026-11-23).
//
// The website's Google/Facebook OAuth is a browser redirect flow: the
// social-callback sets the httpOnly va_session cookie and 302s to /?oauth=…
// That works for the website because the cookie lands in the SAME browser
// jar that will load the site. It does NOT work for:
//   • the native app — the cookie lands in the OS browser jar, never in the
//     app's own cookie jar (React Native fetch jar);
//   • the native app's web preview — the cookie lands on the naagmoney.com
//     origin, never on the preview origin the app is served from.
//
// For those clients the callback mints a ONE-TIME, 120-second exchange code
// bound to the already-signed session token and redirects with it (deep link
// for native, URL fragment for the preview). The client POSTs the code to
// /api/auth/native-exchange, which sets the session cookie in the CLIENT's
// own jar. Codes are single-use and expire fast, so a leaked code is worth
// nothing after first redemption or two minutes — whichever comes first.
//
// Storage is an in-memory Map (single Next.js server process). A restart
// between callback and exchange (a ≤120s window) simply fails the exchange
// and the user retries the login — same trade-off the patch doc proposed.

import { randomBytes } from 'crypto';

const EXCHANGE_TTL_MS = 120_000;
const MAX_ENTRIES = 500;

const exchangeCodes = new Map<string, { token: string; expiresAt: number }>();

function evictExpired(): void {
  const now = Date.now();
  for (const [code, entry] of exchangeCodes) {
    if (entry.expiresAt < now) exchangeCodes.delete(code);
  }
}

/** Store a signed session token behind a fresh one-time code (120s TTL). */
export function storeExchangeToken(token: string): string {
  evictExpired();
  if (exchangeCodes.size >= MAX_ENTRIES) {
    // Drop the oldest entries — abuse guard, never expected in practice.
    const drop = exchangeCodes.size - MAX_ENTRIES + 1;
    let i = 0;
    for (const code of exchangeCodes.keys()) {
      if (i++ >= drop) break;
      exchangeCodes.delete(code);
    }
  }
  const code = randomBytes(32).toString('base64url');
  exchangeCodes.set(code, { token, expiresAt: Date.now() + EXCHANGE_TTL_MS });
  return code;
}

/** Redeem a one-time code — returns the session token or null. Single use. */
export function takeExchangeToken(code: string): string | null {
  const entry = exchangeCodes.get(code);
  if (!entry) return null;
  exchangeCodes.delete(code);
  if (entry.expiresAt < Date.now()) return null;
  return entry.token;
}
