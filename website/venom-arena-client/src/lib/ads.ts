// Rewarded-ads bridge (Ads option C — real AdMob behind a feature flag).
//
// The ONLY rewarded-ad surface in the game. Chips are credited exclusively by
// the server when Google's SSV (server-side verification) callback arrives at
// /api/ads/ssv with a valid signature and our one-time nonce (see ads-ssv.ts).
// The client shows the ad, then POLLS for the credit — it can never mint chips.
//
// Feature flag (Ads option C): ads stay invisible until every piece is set:
//   NEXT_PUBLIC_ADMOB_ENABLED=true                master switch
//   NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID       ca-app-pub-xxx/yyy
//   NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS           ca-app-pub-xxx/yyy
//   NEXT_PUBLIC_ADMOB_APP_ID_ANDROID              ca-app-pub-xxx~appid  (P1-SIWA-ADMOBIDS)
//   NEXT_PUBLIC_ADMOB_APP_ID_IOS                  ca-app-pub-xxx~appid  (P1-SIWA-ADMOBIDS)
// With the flag off, no ad UI is rendered anywhere (the fake "sponsor" buttons
// of the old build were removed — a "watch ad" button that shows no ad is a
// Play Store policy violation).
//
// ── AdMob App ID resolution (P1-SIWA-ADMOBIDS, audit risk #12) ─────────────
// The Google Mobile Ads SDK reads the App ID from the NATIVE manifest at build
// time (iOS Info.plist `GADApplicationIdentifier` + Android
// `AndroidManifest.xml <meta-data android:name="...APPLICATION_ID">`). The
// @capacitor-community/admob JS plugin's `AdMob.initialize()` does NOT accept
// an `appId` option — there is no JS-layer override.
//
// Strategy:
//   • Dev: native manifests ship Google's well-known TEST App IDs — the SDK
//     initializes against them and serves test ads. No env required.
//   • Release: `scripts/inject-admob-ids.mjs` (a pre-`mobile:sync` step in
//     package.json) patches the native manifests with the operator's env-driven
//     production App IDs (`NEXT_PUBLIC_ADMOB_APP_ID_IOS` / `_ANDROID`) BEFORE
//     `cap sync` copies them into the Xcode / Gradle build. The TEST IDs
//     remain as a safe fallback if the env vars are unset (so dev still
//     works). `scripts/mobile-preflight.sh` then VALIDATES that the test IDs
//     are gone from the manifests when `NEXT_PUBLIC_ADMOB_ENABLED=true` —
//     i.e. you cannot ship a release with test IDs and ads enabled.
//   • This JS layer: cannot set the App ID at runtime — but it CAN loudly
//     `console.warn` in production if the env vars are missing, so an operator
//     who forgot to set them before `bun run mobile:sync` sees a clear signal
//     in the JS console (the native build still ships test IDs in that case —
//     AdMob will refuse to serve real ads, which surfaces as "no fill" on
//     the rewarded-ad path).
//
// Full setup walkthrough: ADS-SETUP.md at the repo root.
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';
import { requestConsentIfNeeded } from './native-consent';

// Google's official TEST ad unit — always safe to show in dev, zero revenue.
// Replace via env (or AndroidManifest app-id) before enabling in production.
const TEST_REWARDED_UNIT = 'ca-app-pub-3940256099942544/5224354917';

// Google's official TEST App IDs (the same ones shipped in the native
// manifests as fallbacks). Used here only for the loud-missing-env warning
// so the operator can read the expected shape.
const TEST_APP_ID_IOS = 'ca-app-pub-3940256099942544~1458002511';
const TEST_APP_ID_ANDROID = 'ca-app-pub-3940256099942544~3347511713';

function adsFlagEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ADMOB_ENABLED === 'true';
}

function rewardedAdUnitId(): string {
  const id =
    Capacitor.getPlatform() === 'ios'
      ? process.env.NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS
      : process.env.NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID;
  return id || TEST_REWARDED_UNIT;
}

/**
 * Reads the env-driven AdMob App ID for the current platform. Does NOT pass it
 * to `AdMob.initialize()` — the plugin's signature has no `appId` field — but
 * is the source of truth the loud-missing-env warning below consults.
 *
 * The actual App ID injection happens at `cap sync` time via
 * `scripts/inject-admob-ids.mjs` which patches the native manifests BEFORE
 * the SDK picks them up.
 */
function admobAppIdForPlatform(): string | undefined {
  return Capacitor.getPlatform() === 'ios'
    ? process.env.NEXT_PUBLIC_ADMOB_APP_ID_IOS
    : process.env.NEXT_PUBLIC_ADMOB_APP_ID_ANDROID;
}

/** Ads are offered only inside the native app with the flag on. */
export function rewardedAdsAvailable(): boolean {
  if (!adsFlagEnabled()) return false;
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

let initialized = false;
async function ensureInitialized(): Promise<void> {
  if (initialized) return;
  // AUDIT FIX 2026-09-14 (P0-ATT-UMP, Part B): Google UMP consent must run
  // BEFORE the Mobile Ads SDK is initialized — AdMob refuses personalized
  // ads in EEA without a stored UMP decision, and Play Protect may flag the
  // app. No-op on web (Funding Choices owns the web AdSense path — see
  // src/lib/web-ads.ts). See src/lib/native-consent.ts for the full flow.
  await requestConsentIfNeeded();

  // P1-SIWA-ADMOBIDS (audit risk #12): loudly warn if the AdMob App ID env
  // is missing in a production build with ads enabled. The Mobile Ads SDK
  // reads the App ID from the native manifest at build time — but if the
  // operator forgot to set the env var, `scripts/inject-admob-ids.mjs` left
  // the test ID in the manifest, and AdMob will silently refuse to serve
  // real ads ("no fill" on every rewarded request). Surface it as a
  // console-level signal so it's obvious in the device logs.
  //
  // We do NOT block AdMob.initialize() — the SDK still initializes against
  // the test ID, the user can still test the flow, and the loud warning
  // fires once per page-load (the next rewarded-ad request will then fail
  // to fill, confirming the env is missing).
  if (process.env.NODE_ENV === 'production') {
    const appId = admobAppIdForPlatform();
    const testId =
      Capacitor.getPlatform() === 'ios'
        ? TEST_APP_ID_IOS
        : TEST_APP_ID_ANDROID;
    if (!appId) {
      console.warn(
        '[ads] NEXT_PUBLIC_ADMOB_APP_ID_' +
          (Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID') +
          ' is not set. The native manifest still ships the Google TEST ' +
          `App ID (${testId}) — AdMob will refuse to serve real ads in ` +
          'this release build. Run `bun run mobile:sync` with the env ' +
          'var set to your production AdMob App ID. ' +
          'See STORE-COMPLIANCE.md → "AdMob production IDs".',
      );
    }
  }

  await AdMob.initialize({ initializeForTesting: process.env.NODE_ENV !== 'production' });
  initialized = true;
}

type RewardedAdResult = 'earned' | 'dismissed' | 'failed';

/**
 * Prepare + show a rewarded ad bound to `nonce` (passed to Google as the SSV
 * custom_data). Resolves when the ad flow finishes. Crediting happens
 * server-side via the SSV callback — poll /api/ads/session?nonce= afterwards.
 */
export async function showRewardedAd(nonce: string): Promise<RewardedAdResult> {
  if (!rewardedAdsAvailable()) return 'failed';
  await ensureInitialized();

  let earned = false;
  const listeners: PluginListenerHandle[] = [];

  const rewardedListener = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
    earned = true;
  });
  listeners.push(rewardedListener);

  try {
    await AdMob.prepareRewardVideoAd({
      adId: rewardedAdUnitId(),
      ssv: { customData: nonce },
    });
    await AdMob.showRewardVideoAd();
    // showRewardVideoAd resolves when the ad closes; the Rewarded event fires
    // while it is still open. Give the event a short grace window to land.
    if (!earned) {
      await new Promise((r) => setTimeout(r, 700));
    }
    return earned ? 'earned' : 'dismissed';
  } catch {
    return 'failed';
  } finally {
    for (const l of listeners) {
      try {
        await l.remove();
      } catch {
        /* noop */
      }
    }
  }
}
