// ============================================================================
// Environment configuration — mirrors the web client's NEXT_PUBLIC_* contract
// ============================================================================
// In Expo, environment variables are prefixed EXPO_PUBLIC_* and are inlined
// at bundle time (the exact same mechanism as NEXT_PUBLIC_* on the web).
// A native app NEVER connects "to itself" — it always talks to the hosted
// naagmoney.com backend, so API_BASE_URL must point at the production host.

import { Platform } from 'react-native';

function env(name: string, fallback = ''): string {
  // eslint-disable-next-line no-undef
  const v = process.env[name] as string | undefined;
  return v && v.length > 0 ? v : fallback;
}

/**
 * Canonical web origin — used for OAuth redirects, share links, legal pages.
 * On web builds (expo export --platform web) the default is RELATIVE (''):
 * the bundle is served from the same origin as the real site / preview host,
 * so all /api calls stay same-origin — identical to the website client.
 * Native builds always target the production host (no same-origin exists).
 * MUST be the APEX (https://naagmoney.com), never https://www.naagmoney.com:
 * Cloudflare 301s every www request to the apex, and an HTTP 301 turns a
 * POST into a GET (RFC 9110) — the apex route then answers 405 and EVERY
 * native POST (login, guest, register, native-exchange) would fail with
 * "could not be completed" while GETs keep working.
 */
export const APP_URL =
  Platform.OS === 'web' ? env('EXPO_PUBLIC_APP_URL', '') : env('EXPO_PUBLIC_APP_URL', 'https://naagmoney.com');

/**
 * Base URL for ALL REST calls (`/api/...`). Empty string is not valid in a
 * native app (there is no same-origin) — the fallback is the production site.
 * Example override: https://staging.naagmoney.com
 */
export const API_BASE_URL = env('EXPO_PUBLIC_API_BASE_URL', APP_URL).replace(/\/+$/, '');

/**
 * OAuth ENTRY host — where the BROWSER leg of Google sign-in starts.
 * MUST be the apex `https://naagmoney.com`, the exact host Google's
 * registered redirect_uri lives on (…/api/auth/social-callback).
 *
 * ROOT CAUSE of "Google login directs me to the website": the oauth_state /
 * oauth_client / oauth_verifier cookies are host-only. Starting the flow on
 * `https://www.naagmoney.com` (the old apiBase) stored them on www — Google
 * then returned to the APEX callback, which never received them → the server
 * answered `csrf_mismatch` and 307'd the user to the WEBSITE homepage
 * instead of back into the app. Both the web-preview popup flow and the
 * native deep-link flow must therefore start on the apex. API_BASE_URL is
 * untouched (it serves the app's own fetch/cookie traffic).
 */
export const OAUTH_ENTRY_URL = 'https://naagmoney.com';

/**
 * Explicit WebSocket override (e.g. wss://game.naagmoney.com).
 * Empty = the fleet allocator (/api/player/region-server) decides, exactly
 * like the web client. Keep this empty unless debugging a specific region.
 */
export const WS_OVERRIDE_URL = env('EXPO_PUBLIC_WS_URL', '');

/** Web game server URL fallback (http->ws swap), mirrors NEXT_PUBLIC_GAME_SERVER_URL. */
export const GAME_SERVER_URL = env('EXPO_PUBLIC_GAME_SERVER_URL', '');

/** AdMob: '1' forces the mock rewarded-ad flow (dev builds). */
export const ADS_MOCK = env('EXPO_PUBLIC_ADS_MOCK', '') === '1';

/** Native IAP feature flag (off while store products are not yet created). */
export const STORE_NATIVE_ENABLED = env('EXPO_PUBLIC_STORE_NATIVE_ENABLED', '0') === '1';

/** AdMob rewarded unit ids per platform (empty until AdMob is configured). */
export const ADMOB_REWARDED_ANDROID = env('EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID', '');
export const ADMOB_REWARDED_IOS = env('EXPO_PUBLIC_ADMOB_REWARDED_UNIT_IOS', '');

/** App store listing URLs (shown on the login screen of the OTHER platform). */
export const APP_STORE_URL = env('EXPO_PUBLIC_APP_STORE_URL', '');
export const GOOGLE_PLAY_URL = env(
  'EXPO_PUBLIC_GOOGLE_PLAY_URL',
  'https://play.google.com/store/apps/details?id=com.naagmoney.game',
);

/** Support contact (same as web settings.ts). */
export const SUPPORT_EMAIL = 'naagmoney@support.com';
export const APP_VERSION = '1.0.0';

/** Sentry DSN (optional native crash reporting, prod builds). */
export const SENTRY_DSN = env('EXPO_PUBLIC_SENTRY_DSN', '');

// ── Security telemetry (Layer 3 RASP + Layer 5 signal signing) ─────────────
// All optional: empty values only DEGRADE detection, never break the app.
// Owner actions after the first EAS release build (documented in
// docs/SECURITY-ROADMAP-6-LAYERS.md):
//   • RELEASE_CERT_SHA256  — SHA-256 of the release signing cert (EAS build
//     detail page → credentials, or `keytool -list -printcert`). Comma-separate
//     for rotation. Enables freeRASP appIntegrity (clone/repackage detection).
//   • FREERASP_IOS_TEAM_ID — Apple Developer Team ID (needed for iOS freeRASP).
//   • CLOUD_PROJECT_NUMBER — Google Cloud project number (enables Play
//     Integrity verdicts on Android).

/** freeRASP: release signing cert SHA-256 hashes (comma-separated). */
export const RELEASE_CERT_SHA256 = env('EXPO_PUBLIC_RELEASE_CERT_SHA256', '');

/** freeRASP iOS: Apple Developer Team ID. */
export const FREERASP_IOS_TEAM_ID = env('EXPO_PUBLIC_FREERASP_IOS_TEAM_ID', '');

/** Play Integrity (Android): Google Cloud project number. */
export const CLOUD_PROJECT_NUMBER = env('EXPO_PUBLIC_CLOUD_PROJECT_NUMBER', '');
