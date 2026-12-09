// ============================================================================
// OAuth Utility Library — Google, Facebook, Apple
// ============================================================================
//
// PKCE (RFC 7636) — Bug #2 fix:
// The original implementation used `response_type=code + state` only. The
// `state` parameter protects against CSRF but does NOT protect against
// authorization-code interception attacks (the threat RFC 7636 was designed
// to close): if an attacker steals the `code` from the redirect URL (e.g.
// via a malicious browser extension, referrer leak, or OS-level intercept on
// mobile), they could redeem it themselves.
//
// With PKCE enabled, the original `code_verifier` (a high-entropy secret
// generated server-side) must be presented at the token-exchange step.
// An attacker who steals only the `code` cannot redeem it without the
// verifier, which never left the server.
//
// PKCE is enabled here for Google and Apple (both fully support RFC 7636
// for confidential clients). Facebook's server-side flow uses
// `client_secret` as the confidentiality mechanism; PKCE is skipped there
// to avoid breaking the existing FB OAuth flow (FB's PKCE support has
// historically been inconsistent across Graph API versions).
//
// PKCE does NOT replace `state` — `state` (CSRF) and `code_verifier`
// (code interception) protect against different threats. Both are used.

import { randomBytes, createHash } from 'crypto';
import { verifyAppleJwsChain, AppleJwsError } from '@/lib/apple-jws';

export const OAUTH_PROVIDERS = ['google', 'facebook', 'apple'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

// ─── PKCE ─────────────────────────────────────────────────────────────────

export interface PkcePair {
  /**
   * Random 43-char base64url string (256 bits of entropy). Stored server-side
   * in a short-lived httpOnly cookie; sent to the provider's token endpoint
   * at the code-for-token exchange step. NEVER appears in any URL.
   */
  verifier: string;
  /**
   * `base64url(sha256(verifier))` — sent in the authorization URL as
   * `code_challenge` with `code_challenge_method=S256`. The provider stores
   * it and later compares `sha256(received_verifier)` against this challenge
   * at the token-exchange step.
   */
  challenge: string;
}

/**
 * Generate a fresh PKCE pair for an OAuth flow.
 *
 * Uses Node's `crypto.randomBytes` (CSPRNG) — not `Math.random()` — since the
 * verifier is a security credential. 32 bytes → 43 base64url chars (within
 * RFC 7636's 43-128 char range).
 */
export function generatePkcePair(): PkcePair {
  // base64url produces 43 chars for 32 bytes (no padding), all chars within
  // the RFC 7636 unreserved charset [A-Z][a-z][0-9]-._~
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/**
 * Whether PKCE should be enabled for a given provider's flow. Google and
 * Apple both fully support RFC 7636 for confidential (server-side) clients.
 * Facebook is skipped to avoid breaking the existing flow.
 */
export function pkceSupportedFor(provider: OAuthProvider): boolean {
  return provider === 'google' || provider === 'apple';
}

export interface OAuthUserInfo {
  provider: OAuthProvider;
  providerId: string; // unique ID from the provider
  email: string;
  name: string;
  avatar?: string;
  // Audit A4: provider's email-verification claim. true/false when the provider
  // reports it; null when the provider doesn't expose it (Facebook gates email
  // issuance on verification server-side).
  emailVerified?: boolean | null;
}

interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scopes: string[];
}

function getBaseUrl(): string {
  // Production reverse-proxy fix: the redirect_uri sent to Google/Facebook/Apple
  // must match the public URL configured in Google Cloud Console's authorized
  // redirect URIs (https://naagmoney.com/api/auth/social-callback). Previously
  // this looked for NEXTAUTH_URL / NEXT_PUBLIC_BASE_URL which weren't set in
  // the .env, so it fell back to 'http://localhost:3000' — and Google sent
  // users to localhost:3000 (unreachable from the user's browser) after they
  // authenticated.
  //
  // Resolution order:
  // 1. NEXT_PUBLIC_APP_URL (canonical NaagMoney env var, set in prod .env)
  // 2. NEXTAUTH_URL (NextAuth.js conventional env var, in case anyone uses it)
  // 3. NEXT_PUBLIC_BASE_URL (legacy fallback)
  // 4. 'http://localhost:3000' (dev fallback)
  return process.env.NEXT_PUBLIC_APP_URL
    || process.env.NEXTAUTH_URL
    || process.env.NEXT_PUBLIC_BASE_URL
    || 'http://localhost:3000';
}

function getRedirectUri(): string {
  return `${getBaseUrl()}/api/auth/social-callback`;
}

function getProviderConfig(provider: OAuthProvider): OAuthConfig | null {
  const envPrefix = provider.toUpperCase();
  const clientId = process.env[`${envPrefix}_CLIENT_ID`];
  const clientSecret = process.env[`${envPrefix}_CLIENT_SECRET`];

  if (!clientId || !clientSecret) return null;

  const redirectUri = getRedirectUri();

  switch (provider) {
    case 'google':
      return {
        clientId,
        clientSecret,
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        userInfoUrl: 'https://www.googleapis.com/oauth2/v2/userinfo',
        scopes: ['openid', 'email', 'profile'],
      };
    case 'facebook':
      return {
        clientId,
        clientSecret,
        authUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
        tokenUrl: 'https://graph.facebook.com/v18.0/oauth/access_token',
        userInfoUrl: 'https://graph.facebook.com/v18.0/me?fields=id,name,email,picture',
        scopes: ['email', 'public_profile'],
      };
    case 'apple':
      return {
        clientId,
        clientSecret,
        authUrl: 'https://appleid.apple.com/auth/authorize',
        tokenUrl: 'https://appleid.apple.com/auth/token',
        userInfoUrl: '', // Apple returns user info in the token response + ID token
        scopes: ['name', 'email'],
      };
  }
}

/**
 * Build the provider's authorization URL.
 *
 * @param state    CSRF nonce (also stored in a cookie, verified on callback).
 * @param codeChallenge  Optional PKCE `code_challenge` (S256). When provided,
 *                       `code_challenge` + `code_challenge_method=S256` are
 *                       appended. Callers should only pass this when
 *                       `pkceSupportedFor(provider)` returns true.
 */
export function getAuthorizationUrl(
  provider: OAuthProvider,
  state: string,
  codeChallenge?: string,
): string | null {
  const config = getProviderConfig(provider);
  if (!config) return null;

  const redirectUri = getRedirectUri();
  const scopeParam = config.scopes.join(' ');
  const pkceParam = codeChallenge
    ? `&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`
    : '';

  switch (provider) {
    case 'google':
      return `${config.authUrl}?client_id=${config.clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopeParam)}&access_type=offline&prompt=select_account&state=${state}${pkceParam}`;
    case 'facebook':
      // Facebook: no PKCE param appended (server-side flow uses client_secret).
      return `${config.authUrl}?client_id=${config.clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopeParam)}&state=${state}`;
    case 'apple':
      return `${config.authUrl}?client_id=${config.clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code%20id_token&scope=${encodeURIComponent(scopeParam)}&response_mode=form_post&state=${state}${pkceParam}`;
  }
}

/**
 * Exchange an authorization code for access/ID tokens.
 *
 * @param codeVerifier  The original PKCE `code_verifier` generated alongside
 *                      the `code_challenge` sent in the authorization URL.
 *                      The provider computes `sha256(verifier)` and compares
 *                      it to the stored challenge — if they don't match
 *                      (i.e. an attacker stole only the `code`), the exchange
 *                      is rejected. Pass undefined only when PKCE was not
 *                      used for this flow (Facebook).
 */
export async function exchangeCodeForTokens(
  provider: OAuthProvider,
  code: string,
  codeVerifier?: string,
): Promise<{ accessToken: string; idToken?: string; refreshToken?: string } | null> {
  const config = getProviderConfig(provider);
  if (!config) return null;

  const redirectUri = getRedirectUri();

  const params: Record<string, string> = {
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  };
  // PKCE (RFC 7636 §4.5): if the authorization request used a `code_challenge`,
  // the token request MUST include the matching `code_verifier`. Provider will
  // hash it and reject if it doesn't match the stored challenge.
  if (codeVerifier) {
    params.code_verifier = codeVerifier;
  }

  try {
    const tokenRes = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      console.error(`[oauth/${provider}] token exchange failed:`, errBody);
      return null;
    }

    const data = (await tokenRes.json()) as Record<string, string>;

    return {
      accessToken: data.access_token || '',
      idToken: data.id_token,
      refreshToken: data.refresh_token,
    };
  } catch (e) {
    console.error(`[oauth/${provider}] token exchange error:`, e);
    return null;
  }
}

export async function getUserInfo(
  provider: OAuthProvider,
  accessToken: string,
  idToken?: string,
): Promise<OAuthUserInfo | null> {
  const config = getProviderConfig(provider);
  if (!config) return null;

  try {
    switch (provider) {
      case 'google': {
        const res = await fetch(config.userInfoUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as Record<string, unknown>;
        return {
          provider: 'google',
          providerId: String(data.id || data.sub || ''),
          email: String(data.email || ''),
          name: String(data.name || 'Player'),
          avatar: typeof data.picture === 'string' ? data.picture : undefined,
          // Google returns email_verified as a boolean for gmail accounts.
          // Some accounts (Workspace with admin-restricted scopes, newly
          // created accounts) may omit the field entirely. Map:
          //   - true → true (verified)
          //   - false → false (explicitly unverified — reject)
          //   - undefined / missing → undefined (unknown — don't reject;
          //     the strict === false check in oauth-account.ts won't fire)
          emailVerified: data.email_verified === true
            ? true
            : (data.email_verified === false ? false : undefined),
        };
      }
      case 'facebook': {
        const res = await fetch(config.userInfoUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as Record<string, unknown>;
        const pic = data.picture as Record<string, unknown> | undefined;
        const picData = pic?.data as Record<string, string> | undefined;
        return {
          provider: 'facebook',
          providerId: String(data.id || ''),
          email: String(data.email || ''),
          name: String(data.name || 'Player'),
          avatar: picData?.url,
          emailVerified: null, // FB doesn't expose the flag; it only issues verified emails
        };
      }
      case 'apple': {
        // Apple returns user info in the ID token (JWT signed RS256 by Apple).
        // Audit SEC-14: previously this decoded the payload via base64url
        // without verifying the JWS signature — fragile invariant. We now
        // cryptographically verify the signature + x5c chain to Apple Root
        // CA - G3 + aud/iss/exp claims before trusting any field.
        const claims = await verifyAppleIdToken(idToken);
        if (!claims) return null;
        const email = claims.email || '';
        // Apple only sends name on FIRST authorization via POST body, not in
        // the ID token. For subsequent logins we fall back to the email's
        // local-part. `sub` is Apple's stable per-user identifier — it does
        // NOT rotate even if the user hides their email, so it is the correct
        // oauthProviderId for stable account lookup.
        return {
          provider: 'apple',
          providerId: claims.sub,
          email,
          name: email ? email.split('@')[0] : 'Player',
          emailVerified:
            claims.email_verified === true || claims.email_verified === 'true',
        };
      }
    }
  } catch (e) {
    console.error(`[oauth/${provider}] getUserInfo error:`, e);
    return null;
  }
}

export function getSetupGuide(provider: OAuthProvider): string {
  switch (provider) {
    case 'google':
      return 'Go to https://console.cloud.google.com → APIs & Services → Credentials → Create OAuth 2.0 Client ID. Add redirect URI: ' + getRedirectUri();
    case 'facebook':
      return 'Go to https://developers.facebook.com → My Apps → Create App → Add Facebook Login. Set redirect URI: ' + getRedirectUri();
    case 'apple':
      return 'Go to https://developer.apple.com → Certificates → Register an App ID with Sign in with Apple. Set redirect URI: ' + getRedirectUri();
  }
}

export function isProviderConfigured(provider: OAuthProvider): boolean {
  return getProviderConfig(provider) !== null;
}

// ============================================================================
// Apple — Sign in with Apple ID token verification (audit finding SEC-14)
// ============================================================================
//
// Sign in with Apple returns an OpenID Connect ID token (JWT signed RS256 by
// Apple). The previous `getUserInfo('apple', ...)` decoded the JWT payload
// via base64url decode WITHOUT verifying the JWS signature — a fragile
// invariant that was only safe because the idToken came straight from
// Apple's token endpoint. Any refactor that accepted an attacker-controlled
// id_token (e.g. from a malicious client or a relayed callback) would have
// let an attacker forge any `sub` / `email` they wanted and take over an
// arbitrary account.
//
// We now cryptographically verify the ID token before trusting any claim:
//   1. Parse the JWS header + payload + signature.
//   2. Walk the `x5c` certificate chain: leaf cert signs the JWS, intermediates
//      sign each other, the last cert must chain to (or be) the embedded
//      Apple Root CA - G3 (PEM in src/lib/apple-root.ts).
//   3. Verify the JWS signature with `crypto.verify` against the leaf cert's
//      public key (RS256 / PKCS#1 v1.5 padding).
//   4. Confirm the leaf cert is currently time-valid (Apple rotates signing
//      certs).
//   5. Assert `aud` === our configured Apple client ID / bundle ID, `iss`
//      === 'https://appleid.apple.com', and `exp` is in the future.
//
// The chain-walk + signature + leaf-validity logic is shared with the
// StoreKit 2 IAP path via src/lib/apple-jws.ts — no duplicated crypto.

const APPLE_ID_TOKEN_ISSUER = 'https://appleid.apple.com';
// Apple's `aud` for an ID token is the Services ID (web) or Bundle ID (iOS
// native) the developer registered. We accept either env var since both are
// project-specific identifiers — falling back to the canonical bundle ID.
const DEFAULT_APPLE_AUDIENCE = 'com.naagmoney.game';

interface AppleIdTokenClaims {
  sub: string; // Apple's stable per-user identifier (rotates email; sub does not).
  email?: string;
  email_verified?: string | boolean; // Apple sends 'true'/'false' as a string.
}

/**
 * Verify a Sign in with Apple ID token's JWS signature and aud/iss/exp claims
 * before trusting its payload. Returns null on any verification failure so
 * the OAuth caller's existing null-handling routes the user to the
 * `oauth_error=no_user_info` redirect; the failure reason is logged for
 * ops triage. Gracefully handles undefined/null idToken (Apple sometimes
 * omits it on the token endpoint response).
 *
 * @param idToken  The Apple ID token (JWT signed RS256 by Apple). Carries an
 *                 `x5c` chain in the header that we walk up to Apple Root CA-G3.
 * @param audienceOverride
 *                 Optional explicit `aud` claim expected in the token. Pass this
 *                 when the caller knows the audience differs from the env-default
 *                 resolution below — e.g. the NATIVE iOS path (POST /api/auth/apple)
 *                 receives an identityToken whose `aud` is the Bundle ID
 *                 (`com.naagmoney.game`), whereas the WEB OAuth flow returns a
 *                 token whose `aud` is the Services ID (`APPLE_CLIENT_ID`).
 *                 If omitted, the audience is resolved:
 *                   APPLE_BUNDLE_ID || APPLE_CLIENT_ID || DEFAULT_APPLE_AUDIENCE
 *                 which preserves the original behavior (web flow is the only
 *                 caller when omitted). P1-SIWA-ADMOBIDS audit fix.
 */
export async function verifyAppleIdToken(
  idToken: string | undefined | null,
  audienceOverride?: string,
): Promise<AppleIdTokenClaims | null> {
  if (!idToken) return null;
  const audience = (
    audienceOverride?.trim() ||
    process.env.APPLE_BUNDLE_ID?.trim() ||
    process.env.APPLE_CLIENT_ID?.trim() ||
    DEFAULT_APPLE_AUDIENCE
  );
  try {
    const { payload } = verifyAppleJwsChain(idToken, {
      audience,
      issuer: APPLE_ID_TOKEN_ISSUER,
      requireExpiry: true,
    });
    const sub = typeof payload.sub === 'string' ? payload.sub : '';
    if (!sub) {
      console.error('[oauth/apple] ID token missing sub claim.');
      return null;
    }
    return {
      sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      email_verified: payload.email_verified as string | boolean | undefined,
    };
  } catch (e) {
    console.error(
      '[oauth/apple] ID token verification failed:',
      e instanceof AppleJwsError ? e.message : e,
    );
    return null;
  }
}
