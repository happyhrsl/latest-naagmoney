import { NextResponse } from 'next/server';
import {
  generateCsrfToken,
  setCsrfCookie,
  getCsrfTokenFromCookie,
} from '@/lib/csrf';

// ----------------------------------------------------------------------------
// GET /api/auth/csrf
//
// Returns the current CSRF token (refreshing the cookie's maxAge) or mints a
// new one. The frontend calls this on app load (before any mutating request)
// to guarantee the double-submit cookie is present and to learn the value to
// echo back in the `x-csrf-token` header.
//
// No auth required — the login form must be able to fetch a token before the
// session exists. This route is also in the middleware's CSRF-exempt list
// (it would otherwise create a chicken-and-egg dependency on itself).
// ----------------------------------------------------------------------------
export async function GET() {
  try {
    const existing = await getCsrfTokenFromCookie();
    if (existing) {
      // Refresh maxAge by re-setting the cookie with the same value so a
      // long-idle tab keeps a valid token. The value never changes within
      // a 30-day window — the client can keep using whatever it cached.
      await setCsrfCookie(existing);
      return NextResponse.json({ csrfToken: existing });
    }
    const token = generateCsrfToken();
    await setCsrfCookie(token);
    return NextResponse.json({ csrfToken: token });
  } catch (e) {
    console.error('[auth/csrf] error', e);
    return NextResponse.json(
      { error: 'Failed to issue CSRF token.' },
      { status: 500 },
    );
  }
}

// Cookie-set on every response — never let a CDN cache this endpoint.
export const dynamic = 'force-dynamic';
