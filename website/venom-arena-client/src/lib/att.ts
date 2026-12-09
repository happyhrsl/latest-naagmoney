// iOS App Tracking Transparency (ATT) — on-demand bridge.
//
// AUDIT FIX 2026-09-14 (P0-ATT-UMP, Part A): the ATT prompt was previously
// fired from AppDelegate.didFinishLaunchingWithOptions, which Apple App
// Review rejects as "premature ATT" (guideline 5.1.1). The prompt must follow
// a user action that explains why tracking is needed.
//
// This helper is invoked from the FIRST "Watch Ad" tap (see the call site in
// src/components/modals/join-gate-modal.tsx), which is the natural user-action
// context: the player has just asked to watch a rewarded ad — the explainer
// copy on the gate already says "NaagMoney is free thanks to ads".
//
// Implementation: the @capacitor-community/admob plugin (^8.1.0, already a
// project dependency) exposes `AdMob.requestTrackingAuthorization()` which
// calls the native iOS `ATTrackingManager.requestTrackingAuthorization` and is
// a no-op on Android/web. No separate Capacitor plugin or native code needed
// — the admob plugin's iOS sources (AdMobPlugin.swift) wires the call.
//
// The "already requested" flag is cached in localStorage so the prompt fires at
// most once per install (Apple's guidance: do not re-prompt after a decision;
// the system itself also suppresses re-prompts, but the cache keeps the JS
// path idempotent across ad sessions).
import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';

const ATT_FLAG_KEY = 'va_att_requested';

/**
 * Request the iOS ATT prompt at most once per install, in a user-action
 * context. No-op on web/Android. Failures are swallowed so the ad flow is
 * never blocked by a missing ATT response — AdMob falls back to non-personalized
 * ads in EEA when tracking is denied.
 *
 * Call this from the FIRST "Watch Ad" button tap (or equivalent user action
 * that would use IDFA), BEFORE AdMob.prepareRewardVideoAd().
 */
export async function requestAttIfNeeded(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (Capacitor.getPlatform() !== 'ios') return; // no-op on web + Android
  try {
    if (localStorage.getItem(ATT_FLAG_KEY) === '1') return;
    // Set the flag BEFORE awaiting so a double-tap does not double-prompt.
    // The OS itself also suppresses re-prompts, but the cache keeps the JS
    // path idempotent across ad sessions.
    localStorage.setItem(ATT_FLAG_KEY, '1');
    await AdMob.requestTrackingAuthorization();
  } catch {
    // Swallow: ATT refusal or platform error must not block the rewarded ad.
    // If the user denies tracking, AdMob serves non-personalized ads in EEA.
  }
}

/**
 * Reset the cached ATT flag (e.g. for a "Reset consent" button in Settings,
 * or for QA). The OS itself does NOT re-prompt once a decision is made
 * (until the app is uninstalled + reinstalled), so this is mostly for tests.
 */
export function resetAttFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ATT_FLAG_KEY);
  } catch {
    /* noop */
  }
}
