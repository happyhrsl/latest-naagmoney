// POST /api/auth/apple — native Sign in with Apple identityToken verification.
//
// P1-SIWA-ADMOBIDS audit fix (risk #8 from AUDIT-STORE-LEGAL):
//   Apple Guideline 4.8 reviewers have rejected apps where Sign in with Apple
//   on iOS is implemented via the WEB OAuth flow (appleid.apple.com/auth/authorize
//   redirect). The native ASAuthorizationAppleIDRequest path (wired in
//   src/lib/apple-sign-in.ts via the @capacitor-community/apple-sign-in plugin)
//   does NOT redirect — it returns the Apple identityToken + user identifier
//   directly to the app, which POSTs them here for server-side verification +
//   session issuance.
//
// This route accepts:
//   {
//     identityToken:   string  // JWT signed RS256 by Apple — verified below.
//     userIdentifier: string  // ASAuthorizationAppleIDCredential.user (== JWT `sub`).
//     name?:           string // Optional display name (first sign-in only) —
//                             //   composed from givenName + familyName on the client.
//   }
//
// Verification steps:
//   1. Parse the JWT header + payload + signature.
//   2. Walk the `x5c` certificate chain in the JWT header: leaf signs the JWS,
//      each intermediate signs the next, last must chain to Apple Root CA-G3
//      (embedded PEM in src/lib/apple-root.ts). Verify the JWS signature with
//      the leaf cert's public key (RS256 / PKCS#1 v1.5).
//   3. Assert the leaf cert is currently time-valid (Apple rotates signing
//      certs — defends against replay of stale signing certs).
//   4. Assert `iss === 'https://appleid.apple.com'` and `exp` is in the future.
//   5. Assert `aud === APPLE_BUNDLE_ID` (the Bundle ID — the native app's
//      audience is the App ID, NOT the web Services ID used by the web OAuth
//      flow in /api/auth/social-callback). Falls back to APPLE_SERVICES_ID
//      then APPLE_CLIENT_ID then 'com.naagmoney.game' to mirror
//      src/lib/apple-sign-in.ts::nativeAppleExpectedAudience — single source
//      of truth, no env drift.
//   6. Defense in depth: assert `payload.sub === userIdentifier` (the plugin
//      guarantees this; we assert it so a malicious client can't claim a sub
//      it doesn't have a token for).
//
//   ALL of (1)-(6) happen inside verifyAppleIdToken() (src/lib/oauth.ts) which
//   delegates to verifyAppleJwsChain() (src/lib/apple-jws.ts) — the SAME
//   crypto path used to verify the web OAuth ID token (SEC-14 audit fix) and
//   StoreKit 2 transactions (src/lib/iap-verifier.ts). No duplicated crypto.
//
// On success: the same create/link/login path as the web OAuth flow —
//   handleOAuthLogin() in src/lib/oauth-account.ts issues the session cookie
//   + CSRF cookie. The JS caller refreshes the page (no 302 — the native path
//   never leaves the app, so a redirect would land on a blank WebView).
import { NextRequest, NextResponse } from 'next/server';
import { verifyAppleIdToken, type OAuthUserInfo } from '@/lib/oauth';
import { handleOAuthLogin } from '@/lib/oauth-account';
import { nativeAppleExpectedAudience } from '@/lib/apple-sign-in';

/**
 * Native Apple identityToken verification + session issuance.
 *
 * Body: { identityToken: string, userIdentifier: string, name?: string }
 *
 * Returns:
 *   200 { ok: true, code: 'success' | 'linked' | 'registered' }
 *   400 { ok: false, error: <machine-readable code> }
 *
 * The caller (src/lib/apple-sign-in.ts → src/components/auth/auth-gate.tsx)
 * refreshes the auth context on 200; on 4xx it surfaces a friendly toast.
 */
export async function POST(req: NextRequest) {
  let body: {
    identityToken?: string;
    userIdentifier?: string;
    name?: string;
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'invalid_body' },
      { status: 400 },
    );
  }

  const { identityToken, userIdentifier, name } = body;

  if (
    typeof identityToken !== 'string' ||
    identityToken.length === 0 ||
    typeof userIdentifier !== 'string'
  ) {
    return NextResponse.json(
      { ok: false, error: 'missing_identity_token_or_user' },
      { status: 400 },
    );
  }

  // Audience: the Bundle ID the native app registered with the Sign-in-with-
  // Apple capability. Mirror the JS layer's exact resolution so a misconfigured
  // env fails symmetrically on both sides (verifier + token producer).
  const expectedAudience = nativeAppleExpectedAudience();

  // verifyAppleIdToken walks the x5c chain to Apple Root CA-G3, verifies the
  // RS256 signature against the leaf cert, asserts iss/exp/aud, returns the
  // sub + email + email_verified claim. Returns null on any failure (the
  // failure reason is logged inside the helper for ops triage).
  const claims = await verifyAppleIdToken(identityToken, expectedAudience);

  if (!claims || !claims.sub) {
    console.error(
      '[oauth/apple/native] identity token verification failed ' +
        '(invalid signature / chain / aud / iss / exp / sub).',
    );
    return NextResponse.json(
      { ok: false, error: 'invalid_identity_token' },
      { status: 400 },
    );
  }

  // Defense in depth: the JWT `sub` MUST match the userIdentifier the plugin
  // returned in the request body. A malicious client that minted a fake
  // identityToken for a victim's sub could otherwise pass its OWN
  // userIdentifier in the body to fool a naive implementation. Apple's plugin
  // guarantees these are equal — we assert it so the invariant holds even if
  // the plugin contract drifts.
  if (claims.sub !== userIdentifier) {
    console.error(
      '[oauth/apple/native] sub claim (%s) does not match userIdentifier (%s) — ' +
        'possible tampered client or plugin contract drift.',
      claims.sub,
      userIdentifier,
    );
    return NextResponse.json(
      { ok: false, error: 'sub_user_mismatch' },
      { status: 400 },
    );
  }

  // Compose the OAuthUserInfo that handleOAuthLogin expects. The Apple
  // identity token exposes the email + email_verified claim but NOT the
  // display name — Apple only sends the name in the FIRST native authorization
  // (returned by the plugin as givenName/familyName), so the JS bridge composes
  // `name` from those and passes it here. Subsequent logins return no name;
  // handleOAuthLogin falls back to the email local-part on the DB side.
  const userInfo: OAuthUserInfo = {
    provider: 'apple',
    providerId: claims.sub,
    email: claims.email || '',
    name: typeof name === 'string' && name.trim() ? name.trim() : '',
    emailVerified:
      claims.email_verified === true || claims.email_verified === 'true',
  };

  // If the identity token carries no email (Apple hides it on second+ logins
  // and on the "hide my email" relay path), we cannot create a fresh account
  // by email — but the existing-account lookup by oauthProviderId still
  // succeeds. For a FIRST sign-in with no email we synthesize a stable
  // synthetic address keyed on Apple's stable `sub` so subsequent native
  // logins re-link to the same account. The user CAN still receive mail via
  // Apple's private relay when they chose "hide my email" (the relay address
  // would have been in `claims.email`); the synthetic fallback only fires in
  // the truly-no-email edge case (rare on first sign-in, common on second+).
  if (!userInfo.email) {
    userInfo.email = `apple-${claims.sub}@appleid.private`;
    userInfo.emailVerified = false; // we cannot verify what we never received
  }

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  return await handleOAuthLogin(
    'apple',
    userInfo,
    req.nextUrl.origin,
    ip,
    req.headers,
    'json',
  );
}
