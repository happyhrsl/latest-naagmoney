import { NextRequest, NextResponse } from 'next/server';
import { takeExchangeToken } from '@/lib/oauth-exchange';
import { setSessionCookie } from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';

/**
 * POST /api/auth/native-exchange
 *
 * One-time OAuth session handoff for the native app and its web preview
 * (docs/SERVER-PATCH-OAUTH.md — applied 2026-11-23).
 *
 * The Google/Facebook OAuth callback cannot set a useful session cookie for
 * these clients: the native app's cookie jar is not the OS browser's, and
 * the web preview's origin is not the website's. Instead the callback hands
 * the client a ONE-TIME, 120-second exchange code (deep link for native,
 * URL fragment for the preview). The client POSTs it here:
 *   { code: "<base64url>" }
 * and the response sets the SAME httpOnly va_session cookie the login route
 * sets — but in the CLIENT's own cookie jar — plus a fresh CSRF cookie.
 *
 * CSRF: exempt in middleware (AUTH_EXEMPT_PATHS) — same class as
 * /api/auth/login: the caller has no session or CSRF token yet, and the
 * code itself is the single-use capability (128-bit, 120s TTL).
 */
export async function POST(req: NextRequest) {
  let code = '';
  try {
    const body = (await req.json()) as { code?: unknown };
    if (typeof body?.code === 'string') code = body.code;
  } catch {
    /* fallthrough — invalid body → invalid code */
  }

  const token = code ? takeExchangeToken(code) : null;
  if (!token) {
    return NextResponse.json(
      { error: 'Invalid or expired exchange code. Please sign in again.' },
      { status: 400 },
    );
  }

  // Same cookie attributes as /api/auth/login (httpOnly, secure, SameSite
  // Lax, 30-day maxAge) — reused helper, one path through the session model.
  await setSessionCookie(token);
  const csrfToken = generateCsrfToken();
  await setCsrfCookie(csrfToken);

  return NextResponse.json({ ok: true });
}
