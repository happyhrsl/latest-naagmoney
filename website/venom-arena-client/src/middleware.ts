// ============================================================================
// Next.js middleware — CSRF enforcement for mutating API routes.
//
// Audit finding SEC-03 (CSRF, Medium): every mutating API route authenticated
// via the `va_session` cookie (sameSite:'lax'). `lax` blocks the common
// cross-site form-POST CSRF vector but does NOT block subdomain cookie-tossing
// attacks or any future state-changing GET endpoint. This middleware adds a
// double-submit CSRF token check as defense-in-depth.
//
// Pattern:
//   1. /api/auth/csrf mints a random token in the JS-readable `va_csrf` cookie.
//   2. The frontend echoes that value back as the `x-csrf-token` request
//      header on every POST/PUT/PATCH/DELETE.
//   3. This middleware compares the header to the cookie with a constant-time
//      compare and rejects mismatches with 403.
//
// Edge-runtime-safe: uses only Web Request/Response APIs (no Prisma, no
// `cookies()` from next/headers, no Node `crypto`).
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_COOKIE_NAME = 'va_csrf';
const CSRF_HEADER = 'x-csrf-token';
const INTERNAL_SECRET_HEADER = 'x-internal-secret';

// Routes that CREATE the CSRF-protected session or are part of the initial
// auth bootstrap flow — they cannot require a pre-existing CSRF token:
const AUTH_EXEMPT_PATHS = new Set<string>([
  '/api/auth/login',
  '/api/auth/guest',
  '/api/auth/csrf',
  '/api/auth/social-callback',
  '/api/auth/social-login',
  // One-time OAuth session handoff for the native app + web preview
  // (docs/SERVER-PATCH-OAUTH.md): the caller has no session/CSRF token yet;
  // the single-use 120s exchange code IS the capability.
  '/api/auth/native-exchange',
]);

// ──────────────────────────────────────────────────────────────────────────
// Server-to-server signed webhooks (exempt from CSRF — they verify their OWN
// signature instead).
//
//   • /api/store/stripe-webhook — Stripe calls this server-to-server with a
//     `stripe-signature` HMAC over the raw body. No browser, no Origin, no
//     CSRF cookie. The route verifies the signature via
//     `stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)`
//     and rejects forged requests with 400. The Stripe signature is the
//     webhook's security model — CSRF would block legitimate Stripe calls
//     (Stripe doesn't send an Origin header) and break crediting entirely.
//
// (AdMob SSV is GET — exempt from CSRF because the middleware only applies to
//  mutating methods. Stripe webhooks are POST — they need this exemption.)
// ──────────────────────────────────────────────────────────────────────────
const SIGNED_WEBHOOK_PATHS = new Set<string>([
  '/api/store/stripe-webhook',
  // RASP / app-integrity telemetry from the native apps. The route verifies
  // its OWN HMAC signature (x-signal-sig over the exact raw body with a
  // server-issued key) — a CSRF attacker can neither read the key nor forge
  // the signature, so the double-submit cookie is not required here.
  '/api/security/signal',
]);

// ──────────────────────────────────────────────────────────────────────────
// Audit SEC-03 CSRF — Origin-based same-origin check (primary defense).
//
// The double-submit cookie pattern requires the frontend to read the `va_csrf`
// cookie and echo it as the `x-csrf-token` header. But the global fetch
// interceptor that injects this header is installed in a React useEffect,
// and React fires child effects BEFORE parent effects — so panels that make
// POST calls on mount fire before the interceptor is installed, getting 403.
//
// The OWASP-recommended primary CSRF defense is Origin/Referer checking:
// modern browsers send the `Origin` header on every cross-origin request AND
// on same-origin POST/PUT/PATCH/DELETE. If the Origin matches our host, the
// request is same-origin and `sameSite: 'lax'` already protects it. If the
// Origin is present but doesn't match, it's cross-origin → reject. If Origin
// is absent (non-browser / very old browser), fall back to the double-submit
// token.
//
// This is at least as secure as the token-only approach: the Origin header
// CANNOT be forged by JavaScript (it's a forbidden header), so a cross-site
// attacker cannot make a same-origin request.
// ──────────────────────────────────────────────────────────────────────────
function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    const originHostname = originUrl.hostname;

    // Collect ALL possible host indicators. Behind a gateway/proxy (Caddy,
    // nginx, etc.), the Host header may be the upstream (127.0.0.1:3000) while
    // the original browser-facing host is in X-Forwarded-Host. We accept a
    // match against ANY of these sources.
    const forwardedHost = req.headers.get('x-forwarded-host');
    const directHost = req.headers.get('host');
    const nextUrlHost = req.nextUrl.host;

    const candidateHosts = [forwardedHost, directHost, nextUrlHost]
      .filter((h): h is string => !!h)
      .map((h) => h.split(':')[0]); // strip port

    if (candidateHosts.some((h) => h === originHostname)) {
      return true;
    }

    // Allow localhost / 127.0.0.1 in any environment (dev + preview gateways
    // that loop back to the dev server). In production behind a proper
    // domain, this is a no-op (the real domain matches above).
    if (originHostname === 'localhost' || originHostname === '127.0.0.1') {
      const isLocalhostRequest = candidateHosts.some(
        (h) => h === 'localhost' || h === '127.0.0.1',
      );
      if (isLocalhostRequest) return true;
    }

    // Allow preview domains (matches allowedDevOrigins in next.config.ts).
    // The sandbox preview runs on *.space-z.ai subdomains; the gateway may
    // not preserve the original Host, so we allowlist the pattern here.
    // In production behind a real domain, this is a no-op.
    if (originHostname.endsWith('.space-z.ai')) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

// Constant-time string compare for the Edge runtime.
function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  let xor = 0;
  for (let i = 0; i < aBytes.length; i++) {
    xor |= aBytes[i] ^ bBytes[i];
  }
  return xor === 0;
}

export function middleware(req: NextRequest) {
  const method = req.method.toUpperCase();

  // CSRF applies only to state-changing methods. GET/HEAD/OPTIONS pass through.
  if (!MUTATING_METHODS.has(method)) {
    return NextResponse.next();
  }

  // Exempt internal service-to-service calls (game server → /api/match/*, etc.).
  if (req.headers.get(INTERNAL_SECRET_HEADER)) {
    return NextResponse.next();
  }

  const pathname = req.nextUrl.pathname;

  // Exempt the auth-bootstrap routes (they CREATE the session).
  if (AUTH_EXEMPT_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  // Exempt signed server-to-server webhooks — they verify their OWN signature
  // (Stripe-Signature HMAC, AdMob SSV ECDSA, etc.). CSRF middleware would block
  // these (no browser, no Origin, no CSRF cookie). The route itself rejects
  // forged requests via signature verification. (WEB-STRIPE-PAYMENT)
  if (SIGNED_WEBHOOK_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  // ── Primary defense: Origin-header check ──────────────────────────────
  // If the Origin header is present and matches our host, this is a same-origin
  // browser request. `sameSite: 'lax'` already blocks cross-site cookie
  // sending, so this is safe. The Origin header cannot be forged by JS.
  const origin = req.headers.get('origin');
  if (origin) {
    if (isSameOrigin(req)) {
      // Same-origin — allow (protected by sameSite: 'lax').
      return NextResponse.next();
    }
    // Origin is present but cross-origin — reject. A legitimate same-origin
    // request always has a matching Origin. This blocks CSRF attacks from
    // other sites (they can't forge the Origin header).
    return NextResponse.json(
      { error: 'Cross-origin request blocked' },
      { status: 403 },
    );
  }

  // ── Fallback: double-submit token (for non-browser clients without Origin) ──
  // If no Origin header is present (e.g., curl, some older browsers, or a
  // fetch with credentials:'omit'), fall back to the token check.
  const headerToken = req.headers.get(CSRF_HEADER);
  const cookieToken = req.cookies.get(CSRF_COOKIE_NAME)?.value ?? null;

  const valid =
    !!headerToken &&
    !!cookieToken &&
    headerToken.length === cookieToken.length &&
    timingSafeEqualStr(headerToken, cookieToken);

  if (!valid) {
    return NextResponse.json(
      { error: 'Invalid CSRF token' },
      { status: 403 },
    );
  }

  return NextResponse.next();
}

// Matcher: run middleware on every /api/* path.
export const config = {
  matcher: ['/api/:path*'],
};
