// ============================================================================
// Client-side API fetch helper + CSRF token management (audit finding SEC-03).
//
// The Next.js middleware enforces the double-submit CSRF pattern on every
// POST/PUT/PATCH/DELETE to /api/*: the request must carry an `x-csrf-token`
// header that matches the `va_csrf` cookie. This module provides:
//
//   1. `getCsrfToken()` — read the token from the `va_csrf` cookie
//      (httpOnly:false so JS can read it). The cookie is the single source
//      of truth — login/guest/register/upgrade/social-callback all set it
//      alongside the session cookie, and /api/auth/csrf refreshes its
//      maxAge. No in-memory cache because the cache could go stale across
//      login/logout transitions; the cookie parse is cheap.
//   2. `installCsrfInterceptor()` — monkey-patches `window.fetch` ONCE so
//      any client-side mutating request to a same-origin /api/* path gets
//      the CSRF header auto-injected. This protects the ~88 existing
//      direct `fetch(...)` call sites in src/components/** without a
//      mass refactor (the audit explicitly flagged a refactor as too
//      risky). Idempotent.
//   3. `refreshCsrfToken()` — fetch /api/auth/csrf on app load to ensure
//      the cookie exists (covers the very first page load before login).
//
// IMPORTANT: the interceptor ONLY intercepts same-origin /api/* paths. It
// never touches cross-origin requests, OAuth redirects (which use
// `redirect: 'manual'` and don't want headers added), or WebSocket
// connections. It only runs in the browser (guarded by typeof window).
// ============================================================================

import { apiUrl } from '@/lib/api-base';

const CSRF_COOKIE_NAME = 'va_csrf';
const CSRF_HEADER = 'x-csrf-token';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let interceptorInstalled = false;

/**
 * Read the current CSRF token from the `va_csrf` cookie. Returns null if no
 * cookie is set (the request will go out without the header and the
 * middleware will return 403 — the caller can then re-fetch /api/auth/csrf).
 *
 * The cookie is httpOnly:false by design (the double-submit pattern
 * requires JS to read it so it can echo it back as a header).
 */
function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(
    '(?:^|; )' + CSRF_COOKIE_NAME + '=([^;]*)',
  );
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * True if the URL targets a same-origin /api/* path (the only path the
 * middleware protects and the only path we should inject CSRF into).
 */
function isSameOriginApiUrl(input: string | URL): boolean {
  try {
    const url =
      typeof input === 'string' ? new URL(input, window.location.origin) : input;
    if (url.origin !== window.location.origin) return false;
    return url.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

/**
 * Install a global `window.fetch` interceptor that injects the CSRF header
 * on every mutating request to a same-origin /api/* path.
 *
 * Idempotent: safe to call multiple times. Only runs in the browser.
 *
 * Audit fix: previously called in a React useEffect in AuthProvider, but
 * React fires child effects before parent effects — so panels making POST
 * calls on mount fired before the interceptor was installed. Now installed
 * at module-load time via the side-effect call at the bottom of this file,
 * ensuring it's active before any component renders.
 */
export function installCsrfInterceptor(): void {
  if (typeof window === 'undefined') return;
  if (interceptorInstalled) return;
  if (typeof window.fetch !== 'function') return;

  const originalFetch = window.fetch.bind(window);
  interceptorInstalled = true;

  window.fetch = ((
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    let urlStr: string;
    if (typeof input === 'string') {
      urlStr = input;
    } else if (input instanceof URL) {
      urlStr = input.href;
    } else {
      urlStr = input.url;
    }

    let method: string;
    if (init?.method) {
      method = init.method;
    } else if (typeof input !== 'string' && !(input instanceof URL)) {
      method = input.method;
    } else {
      method = 'GET';
    }
    method = method.toUpperCase();

    if (!MUTATING_METHODS.has(method) || !isSameOriginApiUrl(urlStr)) {
      return originalFetch(input as RequestInfo | URL, init);
    }

    const headers = new Headers(init?.headers || undefined);
    if (!headers.has(CSRF_HEADER)) {
      const token = getCsrfToken();
      if (token) headers.set(CSRF_HEADER, token);
    }

    return originalFetch(input as RequestInfo | URL, {
      ...init,
      headers,
      credentials: init?.credentials ?? 'same-origin',
    });
  }) as typeof window.fetch;
}

// ── Module-load side-effect: install interceptor before any component renders ──
// This runs once when the module is first imported (which happens before any
// React component effect). The middleware's Origin-based check is the primary
// defense, but this interceptor provides the double-submit token as a fallback
// for the (rare) case where Origin is absent.
installCsrfInterceptor();

/**
 * Fetch the CSRF token from /api/auth/csrf to ensure the cookie exists on
 * the very first page load (before login). The endpoint is exempt from
 * CSRF (it mints the token) and from auth (the login form needs it
 * before the session exists). Returns null on network failure.
 *
 * Safe to call repeatedly; only fetches when invoked. Cheap to call from
 * the AuthProvider mount effect.
 */
export async function refreshCsrfToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(apiUrl('/api/auth/csrf'), {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
    return data.csrfToken ?? null;
  } catch {
    return null;
  }
}
