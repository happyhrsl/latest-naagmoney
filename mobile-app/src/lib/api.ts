// ============================================================================
// api.ts — Native REST client for the NaagMoney backend (naagmoney.com)
// ============================================================================
// Mirrors the web client's fetch behavior:
//  • Session: the server sets an httpOnly `va_session` cookie; React Native's
//    fetch shares the OS cookie jar (iOS NSHTTPCookieStorage / Android
//    CookieManager), so session persistence works identically to the web.
//  • CSRF: native requests send NO Origin header → the web middleware falls
//    back to the double-submit token check. GET /api/auth/csrf returns the
//    token in the JSON body; we cache it and echo it as `x-csrf-token` on
//    every mutating request. (Exempt: login/guest/csrf/social-*.)
//  • Cookies on 401: the AuthProvider refreshes and retries at the caller.

import { API_BASE_URL } from '@/config/env';

/** Resolve an API path against the configured base (port of api-base.ts). */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return path.startsWith('/') ? `${API_BASE_URL}${path}` : `${API_BASE_URL}/${path}`;
}

let csrfToken: string | null = null;
let csrfInFlight: Promise<boolean> | null = null;

/** Abort guard for the bootstrap fetch (see ensureCsrfToken). */
const CSRF_TIMEOUT_MS = 8000;

/** Fetch (and cache) the CSRF token. Safe to call concurrently.
 *  8s abort guard — offline boots must not hang on the bootstrap fetch.
 *  `force` clears any cached token first (the server ROTATES the va_csrf
 *  cookie on login/session change — the web client re-reads the cookie on
 *  every call so it never goes stale; the native cache must be dropped the
 *  same way or every mutating call 403s until relaunch). */
export async function ensureCsrfToken(force = false): Promise<boolean> {
  if (force) csrfToken = null;
  if (csrfToken) return true;
  if (csrfInFlight) return csrfInFlight;
  csrfInFlight = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CSRF_TIMEOUT_MS);
    try {
      const res = await fetch(apiUrl('/api/auth/csrf'), { method: 'GET', signal: ctrl.signal });
      if (!res.ok) return false;
      const data = await res.json();
      if (typeof data?.csrfToken === 'string' && data.csrfToken.length > 0) {
        csrfToken = data.csrfToken;
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      csrfInFlight = null;
    }
  })();
  return csrfInFlight;
}

export function setCsrfToken(token: string | null) {
  csrfToken = token && token.length > 0 ? token : null;
}

export interface ApiOptions extends RequestInit {
  /** Skip CSRF header injection + retry (used by the bootstrap calls). */
  skipCsrf?: boolean;
  /** Abort the request after N ms (React Native fetch has NO default
   *  timeout — on a wifi network that is associated but not actually
   *  reaching the internet a bare fetch can hang for 60s+, freezing the
   *  session boot on the loading screen). Used by the auth boot paths so
   *  OFFLINE STARTS fall back to the cached session in seconds.
   *  Omit for normal calls (no behavior change). */
  timeoutMs?: number;
}

/**
 * Native-safe JSON API fetch. Throws ApiError on network failure; returns the
 * Response untouched for the caller to inspect (same shape as web call sites).
 */
export class ApiError extends Error {
  status: number;
  payload: unknown;
  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

// ─── FRIENDLY NETWORK ERRORS (owner 2026-12-03) ─────────────────────────────
// With no internet, Android's fetch surfaces the RAW platform exception text
// — the owner saw literally "fetch failed: java.net.unknownhost exception:
// unable to resolve host naagmoney.com no address associated with hostname"
// in the join-arena gate. Every network-level failure now becomes ONE
// friendly message instead. HTTP-level failures keep their server messages.
const OFFLINE_MESSAGE = 'No internet connection. Check your internet and try again.';
const TIMEOUT_MESSAGE = 'The connection timed out. Check your internet and try again.';

function friendlyFetchError(err: unknown): ApiError {
  const raw = err instanceof Error ? `${err.message} ${err.name}` : String(err);
  const aborted = err instanceof Error && err.name === 'AbortError';
  const msg = aborted || /timed?\s*out|timeout/i.test(raw)
    ? TIMEOUT_MESSAGE
    : OFFLINE_MESSAGE;
  const apiErr = new ApiError(0, msg, undefined);
  // Keep the raw text on the error for crash-report diagnostics ONLY — the
  // UI reads .message, so users always see the friendly wording.
  (apiErr as { cause?: unknown }).cause = err;
  (apiErr as { rawText?: string }).rawText = raw.trim();
  return apiErr;
}

export async function apiFetch(path: string, opts: ApiOptions = {}): Promise<Response> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const mutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const headers = new Headers(opts.headers as HeadersInit | undefined);
  headers.set('Accept', 'application/json');
  if (mutating && !opts.skipCsrf && csrfToken) {
    headers.set('x-csrf-token', csrfToken);
  }
  if (opts.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Optional abort guard (auth boot paths) — RN fetch never times out on its
  // own, so a half-dead network would otherwise hang the session boot.
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (opts.timeoutMs && opts.timeoutMs > 0 && !opts.signal) {
    const ctrl = new AbortController();
    timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    opts.signal = ctrl.signal;
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...opts,
      method,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    // OWNER 2026-12-03: no-internet joins must NEVER show the raw Java
    // exception ("java.net.unknownhost exception: unable to resolve host…").
    // Every transport-level failure becomes the friendly offline message.
    throw friendlyFetchError(err);
  } finally {
    if (timer) clearTimeout(timer);
  }

  // Bootstrap the CSRF token lazily on ANY mutating 403 (matches the web's
  // interceptor, which always re-reads the va_csrf cookie). TWO cases:
  //   • no cached token yet → fetch + retry;
  //   • STALE cached token (the server rotates the cookie on login/session
  //     change) → force-refresh + retry once. Without the force path every
  //     mutating call kept 403ing until relaunch (found in audit: the online
  //     join gate's mock-complete dead-ended with "Rewarded ad verification
  //     failed" after sign-in).
  if (mutating && res.status === 403 && !opts.skipCsrf) {
    const alreadyRetried = (opts as { _csrfRetried?: boolean })._csrfRetried === true;
    if (!alreadyRetried) {
      const ok = await ensureCsrfToken(csrfToken !== null);
      if (ok) {
        return apiFetch(path, {
          ...opts,
          headers: opts.headers,
          _csrfRetried: true,
        } as ApiOptions);
      }
    }
  }
  return res;
}

/** JSON helper that throws ApiError with a parsed payload on failure. */
export async function apiJson<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await apiFetch(path, opts);
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const msg =
      (payload as { error?: string })?.error ||
      (payload as { message?: string })?.message ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, payload);
  }
  return payload as T;
}
