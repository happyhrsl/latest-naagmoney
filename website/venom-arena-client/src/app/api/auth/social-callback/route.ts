import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';

/** Constant-time string comparison — prevents timing attacks on OAuth state. */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return timingSafeEqual(bufA, bufB);
}

/**
 * Get the public origin for redirect URLs.
 *
 * Next.js standalone server doesn't respect X-Forwarded-Host by default —
 * when running behind Caddy reverse proxy, url.origin resolves to the
 * server's bind address (e.g. 'https://0.0.0.0:3000') instead of the public
 * URL. This helper uses the env var NEXT_PUBLIC_APP_URL first,
 * then falls back to X-Forwarded-Host/X-Forwarded-Proto headers, then
 * to url.origin as last resort.
 */
function getPublicOrigin(req: NextRequest, url: { origin: string }): string {
  // Production env var takes precedence — set in .env as
  // NEXT_PUBLIC_APP_URL=https://naagmoney.com
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  // Trust Caddy's X-Forwarded-Host + X-Forwarded-Proto headers
  const fwdHost = req.headers.get('x-forwarded-host');
  const fwdProto = req.headers.get('x-forwarded-proto');
  if (fwdHost) {
    return `${fwdProto || 'https'}://${fwdHost}`;
  }
  // Last resort: use url.origin (works in dev, broken in prod behind proxy)
  return url.origin;
}

/** The cookieStore type returned by next/headers cookies() in a Route Handler. */
type CookieStore = Awaited<ReturnType<typeof import('next/headers').cookies>>;

/**
 * Detect which provider's OAuth flow this callback belongs to by matching
 * the received `state` against every provider's `oauth_state_*` cookie
 * (constant-time compare each — the state itself is the 122-bit CSRF nonce
 * the provider echoed back, so an exact match uniquely identifies the flow).
 *
 * Returns null when nothing matches (caller redirects to csrf_mismatch).
 */
function detectProviderByState(
  cookieStore: CookieStore,
  receivedState: string | null,
): OAuthProvider | null {
  if (!receivedState) return null;
  for (const cand of OAUTH_PROVIDERS) {
    const saved = cookieStore.get(`oauth_state_${cand}`)?.value;
    if (saved && timingSafeEqualStr(saved, receivedState)) return cand;
  }
  return null;
}

/**
 * Best-effort cleanup of every provider's stale client-handoff cookie.
 * Runs on the early-abort paths (invalid_provider / csrf_mismatch) so an
 * interrupted flow never leaves an `oauth_client_*` note behind that a
 * later login could misread (same goal as the 2026-11-30 fix, now
 * provider-independent).
 */
function clearClientHandoffCookies(cookieStore: CookieStore): void {
  for (const cand of OAUTH_PROVIDERS) {
    try {
      cookieStore.delete(`oauth_client_${cand}`);
    } catch {
      /* non-fatal */
    }
  }
}

import {
  OAUTH_PROVIDERS,
  exchangeCodeForTokens,
  getUserInfo,
  type OAuthProvider,
} from '@/lib/oauth';
import { handleOAuthLogin, type OAuthClientHandoff } from '@/lib/oauth-account';

/**
 * GET /api/auth/social-callback?code=xxx&state=xxx[&provider=google]
 *
 * Handles the OAuth callback from Google, Facebook and Apple.
 *
 * PROVIDER RESOLUTION (FIX 2026-12-02 — facebook web login csrf_mismatch):
 * The redirect_uri registered with every provider is the BARE callback
 * (`…/api/auth/social-callback`, no query). Providers never re-send the
 * starting URL's query — they append ONLY `code` + `state` (+ Facebook's
 * `#_=_` fragment). So a real Facebook callback arrives with NO provider
 * param. The route used to default it to 'google' and then read
 * `oauth_state_google` — which was never set (social-login stores
 * `oauth_state_facebook`) — so EVERY Facebook web login bounced to
 * `/?oauth_error=csrf_mismatch`. Google only worked by accident of the
 * default. Proven live on 2026-12-02 against production:
 *   GET callback?code=FAKE&state=<facebook state>            → csrf_mismatch
 *   GET callback?provider=facebook&code=FAKE&state=<same>    → token_exchange_failed
 * Resolution order now:
 *   1. provider param present + its state cookie matches → that provider
 *      (behavior unchanged for Google and the client=native handoff).
 *   2. provider param missing (real Facebook redirect) or its cookie
 *      mismatches → detect the flow's provider by matching the received
 *      state against each provider's oauth_state_* cookie.
 *   3. no match anywhere → csrf_mismatch (security posture unchanged).
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const providerParam = url.searchParams.get('provider')?.toLowerCase() || '';
  const code = url.searchParams.get('code');
  const receivedState = url.searchParams.get('state');

  if (!code) {
    return NextResponse.redirect(new URL('/?oauth_error=no_code', getPublicOrigin(req, url)));
  }

  const { cookies } = await import('next/headers');
  const cookieStore = await cookies();

  // ── Step 1: resolve which provider's flow this callback belongs to ──
  let provider: OAuthProvider | null = null;
  if (providerParam) {
    if (!OAUTH_PROVIDERS.includes(providerParam as OAuthProvider)) {
      clearClientHandoffCookies(cookieStore);
      return NextResponse.redirect(new URL('/?oauth_error=invalid_provider', getPublicOrigin(req, url)));
    }
    const savedForParam = cookieStore.get(`oauth_state_${providerParam}`)?.value;
    if (savedForParam && receivedState && timingSafeEqualStr(savedForParam, receivedState)) {
      provider = providerParam as OAuthProvider;
    }
  }
  if (!provider) {
    // Real Facebook redirects (and any provider param / cookie mix-up):
    // identify the flow by the state nonce itself.
    provider = detectProviderByState(cookieStore, receivedState);
  }
  if (!provider) {
    console.error(`[oauth] CSRF state missing or mismatch (provider param: ${providerParam || 'none'})`);
    clearClientHandoffCookies(cookieStore);
    return NextResponse.redirect(new URL('/?oauth_error=csrf_mismatch', getPublicOrigin(req, url)));
  }
  const p = provider;
  cookieStore.delete(`oauth_state_${p}`);

  // ── Step 2: OAuth client handoff (native app / app web preview) ──
  // Read + clear for the RESOLVED provider. social-login stored the handoff
  // under `oauth_client_${p}` for the provider the user clicked — which for
  // a bare Facebook redirect is exactly the provider detected above.
  // (Historic note, 2026-11-30: this read+delete runs before any later
  // failure path, and the csrf_mismatch / invalid_provider early returns
  // clear ALL providers' handoff cookies — a stale handoff can never
  // survive an aborted flow and hijack the next login.)
  const clientCookieRaw = cookieStore.get(`oauth_client_${p}`)?.value;
  if (clientCookieRaw) {
    cookieStore.delete(`oauth_client_${p}`);
  }
  let oauthClient: OAuthClientHandoff | undefined;
  if (clientCookieRaw) {
    try {
      const parsed = JSON.parse(clientCookieRaw) as { mode?: string; returnUrl?: string };
      if (parsed.mode === 'native') {
        oauthClient = { mode: 'native' };
      } else if (parsed.mode === 'web-return' && parsed.returnUrl) {
        oauthClient = { mode: 'web-return', returnUrl: parsed.returnUrl };
      }
    } catch {
      // corrupt cookie → treat as the classic website flow
    }
  }

  // ── Step 3: PKCE verifier for the resolved provider ──
  const codeVerifier = cookieStore.get(`oauth_verifier_${p}`)?.value;
  if (codeVerifier) {
    cookieStore.delete(`oauth_verifier_${p}`);
  }

  // Exchange code for tokens
  const tokens = await exchangeCodeForTokens(p, code, codeVerifier);
  if (!tokens || !tokens.accessToken) {
    console.error(`[oauth/${p}] Failed to exchange code for tokens`);
    return NextResponse.redirect(new URL('/?oauth_error=token_exchange_failed', getPublicOrigin(req, url)));
  }

  // Get user info from provider
  const userInfo = await getUserInfo(p, tokens.accessToken, tokens.idToken);
  if (!userInfo || !userInfo.email) {
    console.error(`[oauth/${p}] Failed to get user info`);
    return NextResponse.redirect(new URL('/?oauth_error=no_user_info', getPublicOrigin(req, url)));
  }

  // Get IP for GeoIP detection
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  // Read referral code from cookie (set by the auth-gate when user visits
  // with ?ref=CODE in the URL, then re-set by /api/auth/social-login at the
  // start of the OAuth flow).
  const referralCode = cookieStore.get('va_referral')?.value || undefined;

  // DIAGNOSTIC LOG (referral bug 2026-10-19): log the state of the referral
  // cookie at callback time. This is the critical moment — if the cookie is
  // missing here, the referral is silently dropped. Logs are sampled by the
  // OS log layer (journald) so this won't flood.
  console.log(`[oauth/${p}] callback reached — email=${userInfo.email} referralCode=${referralCode ?? '(none)'}`);

  // Clear the referral cookie after reading it — so a subsequent OAuth
  // login (e.g. user signs out + signs in again) doesn't re-apply the same
  // referral code. The cookie was set with maxAge=600 in social-login; we
  // delete it here once consumed. Best-effort — if this fails, the cookie
  // will expire on its own in 10 min.
  if (referralCode) {
    try {
      cookieStore.delete('va_referral');
    } catch {
      // non-fatal
    }
  }

  return await handleOAuthLogin(p, userInfo, getPublicOrigin(req, url), ip, req.headers, 'redirect', referralCode, oauthClient);
}

/**
 * POST /api/auth/social-callback
 *
 * Handles Apple OAuth callback (form_post mode sends POST).
 */
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const provider = 'apple' as OAuthProvider;
    const code = formData.get('code') as string | null;

    if (!code) {
      return NextResponse.redirect(new URL('/?oauth_error=no_code', getPublicOrigin(req, req.nextUrl)));
    }

    // Verify state
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    const savedState = cookieStore.get('oauth_state_apple')?.value;
    const receivedState = (formData.get('state') as string | null) || '';
    if (!savedState || !receivedState || !timingSafeEqualStr(savedState, receivedState)) {
      return NextResponse.redirect(new URL('/?oauth_error=csrf_mismatch', getPublicOrigin(req, req.nextUrl)));
    }
    cookieStore.delete('oauth_state_apple');

    // PKCE: read + clear the verifier cookie. Apple OAuth supports PKCE
    // (RFC 7636) for confidential clients; the verifier was generated in
    // /api/auth/social-login and stored alongside state.
    const codeVerifier = cookieStore.get('oauth_verifier_apple')?.value;
    if (codeVerifier) {
      cookieStore.delete('oauth_verifier_apple');
    }

    // Apple user info is in the POST body on first authorization only
    const appleName = formData.get('name') as string | null;

    const tokens = await exchangeCodeForTokens(provider, code, codeVerifier);
    if (!tokens || !tokens.accessToken) {
      return NextResponse.redirect(new URL('/?oauth_error=token_exchange_failed', getPublicOrigin(req, req.nextUrl)));
    }

    const userInfo = await getUserInfo(provider, tokens.accessToken, tokens.idToken);
    if (!userInfo) {
      return NextResponse.redirect(new URL('/?oauth_error=no_user_info', getPublicOrigin(req, req.nextUrl)));
    }

    // Apple only sends name on first authorization; use it if available
    if (appleName) {
      userInfo.name = appleName;
    }

    // Get IP for GeoIP detection
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    // Read referral code from cookie (set by the auth-gate when user visits
    // with ?ref=CODE in the URL)
    const referralCode = cookieStore.get('va_referral')?.value || undefined;
    console.log(`[oauth/apple] callback reached — email=${userInfo.email ?? '(none)'} referralCode=${referralCode ?? '(none)'}`);

    if (referralCode) {
      try {
        cookieStore.delete('va_referral');
      } catch {
        // non-fatal
      }
    }

    return await handleOAuthLogin(provider, userInfo, getPublicOrigin(req, req.nextUrl), ip, req.headers, 'redirect', referralCode);
  } catch (e) {
    console.error('[oauth/apple] callback error:', e);
    return NextResponse.redirect(new URL('/?oauth_error=account_error', getPublicOrigin(req, req.nextUrl)));
  }
}
