import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/auth/social-login?provider=google
 *
 * Redirects the user to the OAuth provider's authorization page.
 * After authentication, the provider redirects back to /api/auth/social-callback.
 */
import {
  OAUTH_PROVIDERS,
  getAuthorizationUrl,
  getSetupGuide,
  isProviderConfigured,
  generatePkcePair,
  pkceSupportedFor,
  type OAuthProvider,
} from '@/lib/oauth';

export async function GET(req: NextRequest) {
  const provider = req.nextUrl.searchParams.get('provider')?.toLowerCase();
  // Referral code — passed from the frontend via query param so it survives
  // the OAuth redirect (Google → /api/auth/social-callback). Stored in a
  // short-lived cookie that the callback route reads.
  const referralCode = req.nextUrl.searchParams.get('ref')?.trim().toUpperCase() || '';

  // OAuth client handoff (docs/SERVER-PATCH-OAUTH.md — applied 2026-11-23):
  //   • client=native        — the native app opens this URL in the OS
  //     browser; the session cookie would land in the BROWSER jar, so the
  //     callback gives the app a one-time exchange code via the
  //     naagmoney:// deep link instead.
  //   • client=web&return=X  — the native app's WEB PREVIEW: the cookie
  //     would land on the website origin, not the preview origin, so the
  //     callback redirects back to X (origin + path only) with the code in
  //     the URL fragment.
  //   • (absent)             — classic website flow, unchanged.
  const clientParam = req.nextUrl.searchParams.get('client');
  const oauthClient = resolveOAuthClient(clientParam, req.nextUrl.searchParams.get('return'));

  if (!provider || !OAUTH_PROVIDERS.includes(provider as OAuthProvider)) {
    return NextResponse.json(
      { error: `Unsupported or missing provider. Supported: ${OAUTH_PROVIDERS.join(', ')}` },
      { status: 400 },
    );
  }

  const p = provider as OAuthProvider;

  // Check if credentials are configured
  if (!isProviderConfigured(p)) {
    return NextResponse.json(
      {
        error: `${p.charAt(0).toUpperCase() + p.slice(1)} login is not configured.`,
        notConfigured: true,
        provider: p,
        setupGuide: getSetupGuide(p),
      },
      { status: 200 },
    );
  }

  // Generate a random state for CSRF protection
  const state = crypto.randomUUID();

  // PKCE (RFC 7636): generate a verifier/challenge pair for providers that
  // support it (Google + Apple). The verifier is stored server-side in a
  // short-lived httpOnly cookie and presented at the token-exchange step.
  // See src/lib/oauth.ts for the full threat-model rationale.
  const usePkce = pkceSupportedFor(p);
  const pkce = usePkce ? generatePkcePair() : null;

  const authUrl = getAuthorizationUrl(p, state, pkce?.challenge);
  if (!authUrl) {
    return NextResponse.json(
      { error: 'Failed to generate authorization URL.' },
      { status: 500 },
    );
  }

  // CRITICAL FIX (referral bug 2026-10-19): set cookies directly on the
  // NextResponse.redirect() object. The previous pattern used
  // `await import('next/headers').then(m => m.cookies()).set(...)` which
  // mutates the "implicit" response cookies in the AsyncLocalStorage context.
  // In Next.js 16 Route Handlers, when you then return a FRESH
  // `NextResponse.redirect(authUrl)`, the cookies set via cookies() are NOT
  // always merged into the new Response — they're on a different Response
  // object. This caused the va_referral cookie to silently NOT be set on
  // ~some redirect responses, dropping the referral code before the OAuth
  // callback ran. Setting cookies on the explicit NextResponse object
  // guarantees the Set-Cookie headers reach the browser.
  //
  // The same fix is applied to oauth_state + oauth_verifier cookies for
  // consistency (even though those appeared to work — they may have been
  // surviving via a different code path; making it explicit is safer).
  const response = NextResponse.redirect(authUrl);

  const cookieOpts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1800, // 30 minutes — bumped from 10min so slow Google signup/2FA flows don't expire the CSRF state mid-OAuth
    path: '/',
    sameSite: 'lax' as const,
    // Domain-scoped so the OAuth state cookie is visible across
    // www.naagmoney.com <-> naagmoney.com. Without this, a cookie set
    // on www is invisible to the apex callback -> csrf_mismatch.
    // Production only (dev runs on localhost, where a real domain attr
    // would cause the browser to reject the cookie).
    ...(process.env.NODE_ENV === 'production'
      ? { domain: '.naagmoney.com' }
      : {}),
  };

  // Set state cookie for CSRF verification
  response.cookies.set(`oauth_state_${p}`, state, cookieOpts);

  // OAuth client handoff cookie — read back (and cleared) by the callback so
  // the success redirect can target the right client with the exchange code.
  //
  // FIX (2026-11-30, website-login-redirects-to-app-preview bug): ALWAYS set
  // this cookie, even for the classic website flow. Previously the website
  // flow only set it when `client=web&return=...` / `client=native` was
  // passed — so a STALE handoff cookie written by an earlier APP-PREVIEW
  // login (mode 'web-return', returnUrl = sandbox preview URL) survived in
  // the browser for up to 30 minutes. The next WEBSITE Google/Facebook login
  // then read that stale cookie at the callback and 302'd the user to the
  // app preview URL instead of the website — the exact
  // "naagmoney.com login lands on preview-chat-*.space-z.ai" report.
  // Overwriting with {"mode":"web"} (a value the callback treats as the
  // classic website flow) destroys the stale handoff on every website login.
  if (oauthClient) {
    response.cookies.set(`oauth_client_${p}`, JSON.stringify(oauthClient), cookieOpts);
  } else {
    response.cookies.set(`oauth_client_${p}`, JSON.stringify({ mode: 'web' }), cookieOpts);
  }

  // PKCE verifier cookie — same lifetime as state cookie. Bound to the same
  // provider so a Google verifier can't be used to redeem an Apple code.
  if (pkce) {
    response.cookies.set(`oauth_verifier_${p}`, pkce.verifier, cookieOpts);
  }

  // Referral code cookie — stored here (at the START of the OAuth flow) so
  // it's available when the callback arrives. The va_referral cookie set by
  // the frontend (in auth-gate.tsx) uses SameSite=Lax which gets dropped on
  // cross-site redirects from Google. This server-side cookie is set BEFORE
  // the redirect to Google, so it's a first-party cookie that survives.
  //
  // FALLBACK (2026-10-19): if the URL doesn't include ?ref=, also check the
  // existing va_referral cookie set by auth-gate.tsx (30-day, non-httpOnly).
  // The frontend reads document.cookie and passes &ref= in the URL, but if
  // that read failed (e.g., the cookie was set httpOnly by a previous OAuth
  // attempt and the JS can't see it), we'd lose the referral. Reading the
  // cookie here as a fallback ensures the referral survives the OAuth flow
  // even if the frontend couldn't pass it via URL.
  const existingRefCookie = req.cookies.get('va_referral')?.value?.trim().toUpperCase() || '';
  const finalReferralCode = referralCode || existingRefCookie;
  if (finalReferralCode) {
    response.cookies.set('va_referral', finalReferralCode, cookieOpts);
    // Diagnostic log — helps debug "referral not working" reports.
    console.log(`[oauth/${p}] referral cookie set for OAuth flow (code=${finalReferralCode}, source=${referralCode ? 'url' : 'cookie'})`);
  } else {
    // Log when no referral code is passed — helps confirm the frontend
    // is/isn't sending the code.
    console.log(`[oauth/${p}] no referral code in social-login request`);
  }

  return response;
}

/**
 * Validate a client handoff request. Returns null for the classic website
 * flow. `return` URLs are normalized to origin + pathname (no query, no
 * fragment — the callback appends its own fragment) and must be plain
 * http(s) without embedded credentials.
 */
function resolveOAuthClient(
  clientParam: string | null,
  rawReturn: string | null,
): { mode: 'native' } | { mode: 'web-return'; returnUrl: string } | null {
  if (clientParam === 'native') return { mode: 'native' };
  if (clientParam !== 'web' || !rawReturn) return null;
  try {
    const u = new URL(rawReturn);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (u.search || u.hash) return null;
    if (rawReturn.length > 2048) return null;
    // origin + path only — normalizes / drops any trickery
    return { mode: 'web-return', returnUrl: `${u.origin}${u.pathname}` };
  } catch {
    return null;
  }
}
