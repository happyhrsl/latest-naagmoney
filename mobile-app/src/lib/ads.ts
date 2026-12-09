// ============================================================================
// ads.ts — Rewarded ads via AdMob (replaces @capacitor-community/admob)
// ============================================================================
// Same contract as the web client's ads.ts:
//  • The ONLY rewarded-ad surface is the pre-join gate (never mid-gameplay).
//  • Server issues a one-time nonce → passed to Google as SSV custom_data →
//    Google's signed callback hits /api/ads/ssv → server credits a 10-minute
//    pre-join window. The client shows the ad then POLLS for the credit —
//    it can never mint chips.
//  • Google's official TEST ad unit is used until the operator configures
//    real AdMob ids (EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID/_IOS).
//
// react-native-google-mobile-ads is lazy-required so the app still boots in
// Expo Go (where the native module is absent) — the mock flow runs instead,
// mirroring the web's mock-ads mode.

import { Platform } from 'react-native';
import { ADS_MOCK, ADMOB_REWARDED_ANDROID, ADMOB_REWARDED_IOS } from '@/config/env';

// Google's official TEST rewarded ad unit — always safe in dev, zero revenue.
const TEST_REWARDED_UNIT = 'ca-app-pub-3940256099942544/5224354917';

export function rewardedAdUnitId(): string {
  const id = Platform.OS === 'ios' ? ADMOB_REWARDED_IOS : ADMOB_REWARDED_ANDROID;
  return id || TEST_REWARDED_UNIT;
}

/** Whether real AdMob ids are configured (release builds must set these). */
export function admobConfigured(): boolean {
  return Platform.OS === 'ios'
    ? ADMOB_REWARDED_IOS.startsWith('ca-app-pub-')
    : ADMOB_REWARDED_ANDROID.startsWith('ca-app-pub-');
}

/** Whether the mock ad flow should run (dev / Expo Go / unconfigured). */
export function useMockAds(): boolean {
  return ADS_MOCK || !admobConfigured();
}

export type RewardedAdResult = 'earned' | 'dismissed' | 'failed';

// ─── Native AdMob (lazy) ─────────────────────────────────────────────────────

type RnGmaModule = typeof import('react-native-google-mobile-ads');

let gma: RnGmaModule | null = null;
let initPromise: Promise<void> | null = null;

function loadGma(): RnGmaModule | null {
  if (gma) return gma;
  try {
    // Lazy require — throws in Expo Go (native module missing)
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    gma = require('react-native-google-mobile-ads') as RnGmaModule;
    return gma;
  } catch {
    return null;
  }
}

async function ensureInitialized(): Promise<void> {
  const mod = loadGma();
  if (!mod) throw new Error('AdMob module unavailable (Expo Go / dev client)');
  if (!initPromise) {
    initPromise = (async () => {
      // Google UMP consent (EEA) — AdsConsent static API. Runs FIRST: Google's
      // documented iOS order is UMP consent form → ATT prompt → SDK init.
      try {
        const { AdsConsent } = mod;
        await AdsConsent.requestInfoUpdate();
        await AdsConsent.loadAndShowConsentFormIfRequired();
      } catch (e) {
        console.warn('[ads] UMP consent skipped:', e);
      }
      // iOS App Tracking Transparency (App Store 5.1.1/5.1.2 — the prompt
      // MUST precede any ad load when tracking descriptors are used; the
      // NSUserTrackingUsageDescription string lives in app.json infoPlist).
      // No-op elsewhere; guarded so Expo Go / web preview never crash.
      if (Platform.OS === 'ios') {
        try {
          const TT = require('expo-tracking-transparency') as typeof import('expo-tracking-transparency');
          const { status } = await TT.requestTrackingPermissionsAsync();
          if (status !== 'granted') {
            console.info('[ads] ATT not granted — ads will serve non-personalized creatives');
          }
        } catch (e) {
          console.warn('[ads] ATT request skipped:', e);
        }
      }
      await mod.default().initialize();
    })();
  }
  return initPromise;
}

/**
 * Google UMP "Privacy Options" — re-opens the consent form so the user can
 * revise their ad-consent choice (Google's EEA consent policy requires an
 * in-app entry point for revising consent — web settings-section.tsx:435-454).
 * Returns false when the Ads module or the form is unavailable (mock mode).
 */
export async function showPrivacyOptionsForm(): Promise<boolean> {
  const mod = loadGma();
  if (!mod) return false;
  try {
    const { AdsConsent } = mod;
    await AdsConsent.showPrivacyOptionsForm();
    return true;
  } catch (e) {
    console.warn('[ads] privacy options form failed:', e);
    return false;
  }
}

/**
 * Prepare + show a rewarded ad bound to `nonce` (SSV custom_data).
 * Resolves when the ad flow finishes. Crediting happens server-side via the
 * SSV callback — poll /api/ads/session?nonce= afterwards.
 */
export async function showRewardedAd(nonce: string): Promise<RewardedAdResult> {
  if (useMockAds()) return mockRewardedAd();
  const mod = loadGma();
  if (!mod) return 'failed';
  await ensureInitialized();

  const { RewardedAd, RewardedAdEventType } = mod;
  let earned = false;

  return new Promise<RewardedAdResult>((resolve) => {
    let ad: import('react-native-google-mobile-ads').RewardedAd | null = null;
    const listeners: Array<() => void> = [];
    let settled = false;
    const settle = (result: RewardedAdResult) => {
      if (settled) return;
      settled = true;
      for (const off of listeners) off();
      try {
        ad?.removeAllListeners();
      } catch {
        /* noop */
      }
      resolve(result);
    };
    // Hard timeout — never strand the join gate
    const timeout = setTimeout(() => settle('failed'), 120000);

    try {
      ad = RewardedAd.createForAdRequest(rewardedAdUnitId(), {
        serverSideVerificationOptions: { customData: nonce },
      });

      listeners.push(
        ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
          void ad?.show();
        }),
        ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
          earned = true;
        }),
        ad.addAdEventListener(mod.AdEventType.CLOSED, () => {
          clearTimeout(timeout);
          // Give EARNED_REWARD a short grace window to land
          if (earned) settle('earned');
          else setTimeout(() => settle('dismissed'), 700);
        }),
        ad.addAdEventListener(mod.AdEventType.ERROR, () => {
          clearTimeout(timeout);
          settle('failed');
        }),
      );

      void ad.load();
    } catch {
      clearTimeout(timeout);
      settle('failed');
    }
  });
}

// ─── Mock flow (dev / unconfigured) — mirrors the web's mock ads ─────────────

async function mockRewardedAd(): Promise<RewardedAdResult> {
  // Simulate a 4-second rewarded video
  await new Promise((r) => setTimeout(r, 4000));
  return 'earned';
}

/** Ad-free Time Pass entitlement snapshot (server-authoritative). */
export interface AdsGate {
  passActive: boolean;
  /** Server serialises ISO strings; kept `string | number | null` for defense. */
  adFreeUntil: string | number | null;
  windowActive: boolean;
  /** Server serialises ISO strings; kept `string | number | null` for defense. */
  adUnlockUntil: string | number | null;
  windowMs: number;
  needsAd: boolean;
  tickets: number;
  ticketArenaId: string | null;
  mockAds: boolean;
  webAds: boolean;
}
