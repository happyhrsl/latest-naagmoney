// Native Sign in with Apple — iOS bridge.
//
// P1-SIWA-ADMOBIDS audit fix (risk #8 from AUDIT-STORE-LEGAL):
//   Apple Guideline 4.8 reviewers have rejected apps where Sign in with Apple
//   on iOS is implemented via the WEB OAuth flow (appleid.apple.com/auth/authorize
//   redirect) rather than the native ASAuthorizationAppleIDRequest. The native
//   request shows Apple's first-party Sign in sheet inside the app — no browser
//   handoff, no redirect URI, no `code` exchange. Apple's reviewer RFI for
//   "the native button" is satisfied by wiring `@capacitor-community/apple-sign-in`
//   (a thin Capacitor wrapper around `ASAuthorizationAppleIDRequest`) on iOS.
//
// Platform matrix:
//   • iOS native   → ASAuthorizationAppleIDRequest via the plugin. Returns
//                    { identityToken, user, email?, givenName?, familyName?,
//                      authorizationCode }. We POST { identityToken, userIdentifier,
//                      name? } to /api/auth/apple which cryptographically verifies
//                    the JWT signature + aud claim (Bundle ID) before issuing a
//                    session. Apple shows its own native UI.
//   • Android      → NOT supported by the @capacitor-community/apple-sign-in
//                    plugin (per its README "Instructions (Android): Not
//                    supported"). Falls back to the existing web OAuth flow
//                    in src/lib/oauth.ts → /api/auth/social-callback.
//   • Web (PWA)    → Same web OAuth flow as Android (appleid.apple.com/auth/authorize
//                    form_post callback).
//
// Security:
//   • The `identityToken` is a JWT signed RS256 by Apple whose `x5c` chain in
//     the header walks up to Apple Root CA - G3 (embedded in src/lib/apple-root.ts).
//     The backend verifies the signature + chain + leaf-validity + aud/iss/exp
//     claims via the shared src/lib/apple-jws.ts → verifyAppleJwsChain(). The
//     same code path that secures the web-OAuth ID token (SEC-14 audit fix) and
//     StoreKit 2 transactions. NO duplicate crypto here.
//   • The `user` field returned by the plugin == `sub` claim in the JWT ==
//     Apple's stable per-user identifier (rotates email; sub does not). The
//     backend asserts payload.sub === userIdentifier from the request body.
//
// Native build steps the operator MUST run before this code path activates:
//   1. Apple Developer console → Certificates, Identifiers & Profiles →
//      Identifiers → App IDs → select com.naagmoney.game → Capabilities →
//      check "Sign in with Apple" → Save.
//   2. `bun run mobile:sync:ios` (or `npx cap sync ios`) — pulls the
//      @capacitor-community/apple-sign-in pod into ios/App/Podfile.
//   3. Open ios/App/App.xcworkspace in Xcode → Signing & Capabilities →
//      "Sign in with Apple" capability MUST be present (cap sync adds it
//      automatically from the plugin's podspec). Build for a physical iOS
//      device (simulator works for the sheet but won't show TouchID/FaceID).
//
// See STORE-COMPLIANCE.md → "Native Sign in with Apple button (Apple 4.8)".

import { Capacitor } from '@capacitor/core';

/**
 * Result of a successful native Sign in with Apple authorization.
 * Mirrors `ASAuthorizationAppleIDCredential` plus the JWT identityToken.
 */
export interface NativeAppleCredential {
  /** Apple's JWT ID token (RS256, x5c chain → Apple Root CA-G3). Sent to /api/auth/apple. */
  identityToken: string;
  /** Apple's stable per-user identifier (== `sub` claim in the JWT). */
  userIdentifier: string;
  /** Apple authorization code (rotates per session — not used to issue our session). */
  authorizationCode?: string;
  /** Email — only present on the FIRST authorization (Apple hides it on later logins). */
  email?: string | null;
  /** Given name — first authorization only. */
  givenName?: string | null;
  /** Family name — first authorization only. */
  familyName?: string | null;
}

/**
 * The Apple ID token's `aud` claim — for the native iOS path this is the
 * Bundle ID (the developer registers a Sign-in-with-Apple capability on the
 * App ID; the JWT aud is that App ID). For the WEB OAuth flow it is the
 * Services ID (a separate identifier registered for web sign-in).
 *
 * We let the operator override via env for the rare case of a developer who
 * configured a Services ID even on native; defaulting to the Bundle ID is
 * the documented-correct behavior for `ASAuthorizationAppleIDRequest`.
 */
function nativeAppleAudience(): string {
  return (
    process.env.APPLE_BUNDLE_ID?.trim() ||
    // APPLE_SERVICES_ID is the new explicit env for the web Services ID; fall
    // back to APPLE_CLIENT_ID for backward compatibility with existing .env.
    process.env.APPLE_SERVICES_ID?.trim() ||
    process.env.APPLE_CLIENT_ID?.trim() ||
    'com.naagmoney.game'
  );
}

/**
 * Generate a 16-byte hex nonce to bind the native authorization to the JWT
 * (Apple includes `nonce` in the JWT payload when the client provides one —
 * a tampered client can't replay a token minted for a different nonce). The
 * backend currently uses the sub claim as the stable account key, but the
 * nonce is forwarded for future server-side nonce verification if added.
 */
function randomNonce(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Returns true ONLY on iOS native where the
 * @capacitor-community/apple-sign-in plugin wraps
 * ASAuthorizationAppleIDRequest. Web + Android fall back to the existing
 * OAuth web flow — see src/lib/oauth.ts.
 */
export function nativeAppleSignInAvailable(): boolean {
  if (typeof window === 'undefined') return false; // SSR — no native bridge
  try {
    if (Capacitor.getPlatform() !== 'ios') return false;
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

/**
 * The audience (`aud` claim) the backend will assert when verifying a native
 * Apple identityToken. Exposed so the backend route can read the exact same
 * value the JS layer would pass to the plugin (single source of truth).
 */
export function nativeAppleExpectedAudience(): string {
  return nativeAppleAudience();
}

/**
 * Trigger the native Sign in with Apple sheet on iOS.
 *
 * Throws if:
 *   • the current platform is not iOS native (use `nativeAppleSignInAvailable()`
 *     to gate the caller — see auth-gate.tsx),
 *   • the user cancels the sheet (Apple returns ASAuthorizationError.cancelled),
 *   • the device cannot show the sheet (no Apple ID signed in / restriction on),
 *   • Apple does not return an identityToken (should never happen — fail loud).
 *
 * On success the returned credential MUST be POSTed to /api/auth/apple which
 * verifies the JWT before issuing a session — never trust the client-side
 * decoded payload directly.
 */
export async function nativeSignInWithApple(): Promise<NativeAppleCredential> {
  if (!nativeAppleSignInAvailable()) {
    throw new Error(
      'Sign in with Apple native is only available on iOS. ' +
        'Call nativeAppleSignInAvailable() before invoking this.',
    );
  }

  // Dynamic import: the plugin's web/Android surface would otherwise be a
  // no-op that throws at runtime, but statically importing it pulls the
  // scriptjs-based web OAuth fallback into the JS bundle on every platform.
  // Lazy-loading on iOS native only keeps the web bundle slim.
  const { SignInWithApple } = await import('@capacitor-community/apple-sign-in');

  const nonce = randomNonce();
  const state = crypto.randomUUID();

  const response = await SignInWithApple.authorize({
    // clientId for the NATIVE path is the Bundle ID registered with the
    // Sign-in-with-Apple capability on the App ID. (The web OAuth flow in
    // src/lib/oauth.ts uses the Services ID — a different identifier.)
    clientId: nativeAppleAudience(),
    // redirectURI is required by the plugin type but UNUSED on iOS native
    // (ASAuthorizationAppleIDRequest does not redirect). Pass the deployed
    // origin so the plugin's web fallback (if it ever runs) lands somewhere
    // sane — it will not be invoked on the iOS native path.
    redirectURI:
      process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/$/, '') ||
      (typeof window !== 'undefined' ? window.location.origin : ''),
    scopes: 'email name',
    state,
    nonce,
  });

  const r = response?.response;
  if (!r?.identityToken) {
    throw new Error(
      'Sign in with Apple did not return an identity token. ' +
        'The user may have cancelled, or the device is not signed in to an Apple ID.',
    );
  }
  if (!r.user) {
    // Apple's plugin guarantees `user` is populated alongside the identityToken.
    // If it isn't, we can still trust the JWT `sub` — but we surface this so
    // ops triage has a signal that the plugin contract changed.
    console.warn(
      '[apple-sign-in] Plugin returned identityToken without `user` — falling ' +
        'back to JWT `sub` claim on the backend. Verify the plugin version is ' +
        'still @capacitor-community/apple-sign-in@^7.1.0.',
    );
  }

  return {
    identityToken: r.identityToken,
    userIdentifier: r.user ?? '',
    authorizationCode: r.authorizationCode ?? undefined,
    email: r.email ?? null,
    givenName: r.givenName ?? null,
    familyName: r.familyName ?? null,
  };
}

/**
 * Build the display name from Apple's optional given/family name fields.
 * Apple only sends these on the FIRST authorization — subsequent logins
 * return null and we fall back to the email local-part on the backend.
 * Returns null if neither field is present (the backend handles it).
 */
export function appleDisplayName(
  givenName?: string | null,
  familyName?: string | null,
): string | null {
  const g = (givenName ?? '').trim();
  const f = (familyName ?? '').trim();
  if (g && f) return `${g} ${f}`;
  if (g) return g;
  if (f) return f;
  return null;
}
