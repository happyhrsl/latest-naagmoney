// ============================================================================
// CSRF token helpers (audit finding SEC-03).
//
// Implements the double-submit cookie pattern: a random token is issued in a
// JS-readable cookie (`va_csrf`, httpOnly:false) and the frontend echoes the
// same value back as the `x-csrf-token` request header on every mutating
// request. Next.js middleware (src/middleware.ts) compares the header to the
// cookie with a constant-time compare and rejects mismatches with 403.
//
// Defense-in-depth on top of the existing `sameSite: 'lax'` session cookie
// (which already blocks the most common cross-site form-POST CSRF vector):
//   - Blocks subdomain cookie-tossing attacks (a malicious subdomain that can
//     set `va_session` from a parent domain would still lack the matching
//     `va_csrf` header value because it cannot read the existing cookie).
//   - Blocks any future state-changing GET endpoint from accidentally being
//     CSRFable (middleware only enforces POST/PUT/PATCH/DELETE today, but the
//     pattern is in place).
//
// No server-side state (no DB schema change) — token rotation per session is
// sufficient for the threat model.
// ============================================================================

import crypto from 'crypto';
import { cookies } from 'next/headers';

export const CSRF_COOKIE_NAME = 'va_csrf';
export const CSRF_HEADER = 'x-csrf-token';
const CSRF_DAYS = 30; // match SESSION_DAYS in auth.ts

/**
 * Generate a fresh CSRF token (32 bytes of CSPRNG output, base64url-encoded
 * so it is URL/header-safe without further escaping).
 */
export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Set the CSRF cookie. `httpOnly:false` so the frontend JS can read it and
 * send it back as a request header — this is the core of the double-submit
 * pattern (the attacker cannot read the cookie value cross-origin).
 */
export async function setCsrfCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: CSRF_DAYS * 24 * 60 * 60,
  });
}

/**
 * Read the current CSRF token from the cookie jar. Returns null if absent.
 */
export async function getCsrfTokenFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(CSRF_COOKIE_NAME)?.value ?? null;
}
