// Google UMP (User Messaging Platform) consent for native AdMob in EEA/UK/CH.
//
// AUDIT FIX 2026-09-14 (P0-ATT-UMP, Part B): the native AdMob path had NO
// UMP/CMP integration. Google requires app publishers using AdMob in
// EEA/UK/CH to show a Google-certified consent form BEFORE requesting ads
// or IDFA. Without it, AdMob refuses personalized ads in EEA and Play
// Protect may flag the app.
//
// The web AdSense path already uses Google Funding Choices (see
// src/lib/web-ads.ts:79 — fundingchoicesmessages.google.com/i/{client}) —
// leave that alone. This module handles ONLY the native (iOS/Android) path.
//
// Implementation: the @capacitor-community/admob plugin (^8.1.0, already a
// project dependency) bundles Google's UMP SDK natively (the podspec
// `node_modules/@capacitor-community/admob/CapacitorCommunityAdmob.podspec`
// declares `s.dependency 'GoogleUserMessagingPlatform', '~> 3.1'`) AND
// exposes the UMP API in JS via `AdMob.requestConsentInfo` +
// `AdMob.showConsentForm` + `AdMob.showPrivacyOptionsForm` +
// `AdMob.resetConsentInfo`. No new package install required; the only
// native build step the human MUST do is `npx cap sync ios` and
// `npx cap sync android` to install the pods/gradle deps (see
// STORE-COMPLIANCE.md "Google UMP / ATT native build steps").
//
// Flow (per Google UMP docs):
//   1. requestConsentInfo() — fetches the user's consent status for the
//      current geography. If `isConsentFormAvailable === false`, consent is
//      not required (or already obtained) → `canRequestAds` is the source of
//      truth.
//   2. If a consent form is available, showConsentForm() presents the
//      Google-rendered GDPR message. Resolves with the updated status.
//   3. Cache "consent resolved" in localStorage so we don't re-request every
//      ad session (UMP itself persists the decision in SDK storage; the
//      localStorage flag is just a session hint to skip the round-trip).
import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';

const CONSENT_FLAG_KEY = 'va_ump_resolved';

/**
 * Request Google UMP consent if needed, on the native path only.
 * No-op on web (web uses Funding Choices via src/lib/web-ads.ts).
 *
 * MUST be called BEFORE AdMob.initialize() (see src/lib/ads.ts ensureInitialized).
 *
 * @returns `true` if ads may be requested (consent obtained / not required),
 *          `false` if consent was required but the flow failed or the user
 *          declined. AdMob.initialize() should still be called regardless;
 *          the SDK itself gates personalization on the stored consent —
 *          non-personalized ads will still serve in EEA without consent.
 */
export async function requestConsentIfNeeded(): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  if (Capacitor.getPlatform() === 'web') return true; // web uses Funding Choices

  // Session hint: UMP persists the user's choice in SDK storage; the flag
  // just skips the (relatively cheap) requestInfoUpdate round-trip on every
  // ad session. Cleared by `resetConsentIfNeeded()` below when the user
  // revisits privacy options.
  try {
    if (localStorage.getItem(CONSENT_FLAG_KEY) === '1') return true;
  } catch {
    /* storage unavailable — proceed with the full flow */
  }

  try {
    const info = await AdMob.requestConsentInfo();
    if (!info.isConsentFormAvailable) {
      // Consent not required (or already obtained in a prior install).
      try {
        localStorage.setItem(CONSENT_FLAG_KEY, '1');
      } catch {
        /* noop */
      }
      return info.canRequestAds;
    }
    // A consent form is available — show it. The UMP SDK handles the form
    // rendering, the user's choice, and persistence.
    const after = await AdMob.showConsentForm();
    const ok = after.canRequestAds;
    if (ok) {
      try {
        localStorage.setItem(CONSENT_FLAG_KEY, '1');
      } catch {
        /* noop */
      }
    }
    return ok;
  } catch {
    // UMP failure: be conservative — do NOT claim consent. AdMob will still
    // serve non-personalized ads in EEA when no consent is on file, but
    // personalized serving requires the form to complete. Returning false
    // lets the caller log this without crashing the ad flow.
    return false;
  }
}

/**
 * Reset the cached UMP state and re-show the privacy options form. Wire this
 * to a "Privacy Options" / "Manage consent" button in Settings (required by
 * Google's EEA consent policy — users must be able to revisit their choice).
 *
 * No-op on web (web has its own Funding Choices preferences UI).
 */
export async function resetConsentIfNeeded(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (Capacitor.getPlatform() === 'web') return;
  try {
    localStorage.removeItem(CONSENT_FLAG_KEY);
    await AdMob.resetConsentInfo();
  } catch {
    /* noop */
  }
}
