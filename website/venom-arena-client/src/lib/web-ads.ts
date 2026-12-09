// Desktop/web REAL rewarded ads — Google Ad Placement API (H5 Games Ads).
//
// Mobile (Capacitor native) uses AdMob + SSV (see lib/ads.ts). Web uses
// Google's Ad Placement API instead:
//   loader  → https://fundingchoicesmessages.google.com/i/{ca-pub-…}
//   reward  → adBreak({ type:'reward', beforeReward, adViewed, adDismissed,
//                       adBreakDone(placementInfo) })
// Docs: https://developers.google.com/ad-placement/apis/adbreak
//
// Adblockers usually block the loader origin, so detection is built in: the
// join gate shows a "disable your ad blocker" notice instead of a dead button.
import { Capacitor } from '@capacitor/core';
import { webAdsClientId, webAdsTestMode, webRewardedConfigured } from './ads-web-config';

export { webRewardedConfigured };

// ── Ad Placement API typings (minimal) ──────────────────────────────────────
interface AdBreakPlacementInfo {
  breakType?: string;
  breakName?: string;
  breakFormat?: string;
  breakStatus?: string; // 'notReady'|'timeout'|'error'|'noAdPreloaded'|'frequencyCapped'|'ignored'|'other'|'dismissed'|'viewed'
}

interface AdBreakConfig {
  type: 'preroll' | 'start' | 'next' | 'reward';
  name: string;
  beforeAd?: () => void;
  afterAd?: () => void;
  beforeReward?: (showAdFn: () => void) => void;
  adDismissed?: () => void;
  adViewed?: () => void;
  adBreakDone?: (placementInfo: AdBreakPlacementInfo) => void;
}

declare global {
  interface Window {
    adBreak?: (config: AdBreakConfig) => void;
    adConfig?: (config: { preloadAdBreaks?: 'on' | 'off'; sound?: 'on' | 'off' }) => void;
  }
}

const LOADER_TIMEOUT_MS = 8000;
const REWARD_SAFETY_TIMEOUT_MS = 90_000;
const ADBLOCK_FLAG_KEY = 'va_adblock_flag';

/** True on a normal browser tab — the web ad path NEVER runs inside the native app (AdMob owns that). */
export function isWebPlatform(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform() === false;
  } catch {
    return false;
  }
}

// ── Loader ──────────────────────────────────────────────────────────────────
let loadPromise: Promise<boolean> | null = null;

/**
 * Inject the Ad Placement API once and resolve when window.adBreak exists.
 * Resolves false on script error (typically an adblocker) or timeout.
 */
function loadAdPlacementApi(): Promise<boolean> {
  if (typeof window === 'undefined' || !webRewardedConfigured()) return Promise.resolve(false);
  if (typeof window.adBreak === 'function') return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (!ok) loadPromise = null; // allow a later retry
      resolve(ok);
    };

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://fundingchoicesmessages.google.com/i/${webAdsClientId()}`;
    if (webAdsTestMode()) script.setAttribute('data-adbreak-test', 'on'); // TEST ads (no revenue) until AdSense approval
    script.onload = () => {
      try {
        window.adConfig?.({ preloadAdBreaks: 'on', sound: 'on' });
      } catch {
        /* adConfig is optional */
      }
      done(typeof window.adBreak === 'function');
    };
    script.onerror = () => done(false); // blocked / offline
    setTimeout(() => done(typeof window.adBreak === 'function'), LOADER_TIMEOUT_MS);
    document.head.appendChild(script);
  });

  return loadPromise;
}

// ── Adblocker detection ─────────────────────────────────────────────────────
// Any one of these signals means "ads cannot run in this browser right now":
//   1. QA override ?simulate_adblock=1 — verifies the notification UI without
//      installing a real blocker (never set by the app itself).
//   2. Bait element using classnames blockers filter — hidden ⇒ blocking.
//   3. no-cors probe of a canonical Google ads script — fetch error ⇒ blocked.

function baitTest(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const bait = document.createElement('div');
      bait.className =
        'adsbox ad-banner adsbygoogle pub_300x250 pub_728x90 textAd text_ad doubleclick ad-placement ad-slot banner-ads';
      bait.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:320px;height:60px;';
      document.body.appendChild(bait);
      window.setTimeout(() => {
        const hidden =
          bait.offsetHeight === 0 ||
          bait.offsetParent === null ||
          window.getComputedStyle(bait).display === 'none';
        bait.remove();
        resolve(hidden);
      }, 120);
    } catch {
      resolve(false);
    }
  });
}

async function probeTest(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    await fetch('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return false; // reached Google ⇒ not blocked
  } catch {
    return true; // blocked (or offline — rare; recheck button covers it)
  }
}

function cacheFlag(blocked: boolean): boolean {
  try {
    sessionStorage.setItem(ADBLOCK_FLAG_KEY, blocked ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  return blocked;
}

/**
 * Detect adblockers. Uses the cached flag when present (avoids flicker);
 * pass force=true to re-run all probes (the gate's "Recheck" button does).
 */
export async function detectAdblocker(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  try {
    if (new URLSearchParams(window.location.search).get('simulate_adblock') === '1') {
      return true;
    }
  } catch {
    /* URL unavailable */
  }

  // On recheck (force=true), run probeTest ONLY (skip baitTest). Rationale:
  //   - baitTest: checks if a bait element is hidden by CSS. Adblockers inject
  //     CSS rules at PAGE-LOAD time that persist in the DOM until refresh — so
  //     after disabling the adblocker (without a refresh), the bait is STILL
  //     hidden → false positive. Skip it on recheck.
  //   - probeTest: fetches pagead2.googlesyndication.com (no-cors). This is a
  //     NETWORK test — no CSS persistence issue. If the adblocker is ON (network
  //     filter active), the fetch fails → "still blocked" → popup stays. If the
  //     adblocker is genuinely OFF (network filter lifted), the fetch succeeds →
  //     "not blocked" → popup disappears. This correctly detects an active
  //     adblocker even after the user clicks "I disabled it" without actually
  //     disabling it.
  //   - Edge case: browser-level tracking protection (Firefox ETP, Safari ITP,
  //     Brave Shields) also blocks the fetch → false positive. Acceptable
  //     trade-off (the user would need to disable tracking protection for this
  //     site, which is a different action than disabling an adblocker extension).
  //   - Do NOT cache the result (no sessionStorage) — a cached result would go
  //     stale + hide an active adblocker on the next gate open.
  if (force) return await probeTest();

  // Initial check (force=false): run BOTH probes fresh. No sessionStorage cache.
  if (await baitTest()) return true;
  return await probeTest();
}

// ── Rewarded flow ───────────────────────────────────────────────────────────
type WebAdResult = 'earned' | 'dismissed' | 'failed';

/**
 * Run one rewarded placement. The user already opted in (Watch button), so
 * beforeReward calls showAdFn() immediately. Resolves 'earned' only when
 * Google's SDK reports adViewed — the server then validates the nonce.
 */
export async function showWebRewardedAd(): Promise<WebAdResult> {
  const loaded = await loadAdPlacementApi();
  if (!loaded || typeof window.adBreak !== 'function') return 'failed';

  return new Promise<WebAdResult>((resolve) => {
    let settled = false;
    const finish = (result: WebAdResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      window.adBreak!({
        type: 'reward',
        name: 'join-gate',
        beforeAd: () => {
          /* game is paused behind the modal — nothing to mute yet */
        },
        afterAd: () => {
          /* resume hook */
        },
        beforeReward: (showAdFn) => showAdFn(),
        adDismissed: () => finish('dismissed'),
        adViewed: () => finish('earned'),
        adBreakDone: (placementInfo) => {
          if (settled) return;
          const status = placementInfo?.breakStatus || 'other';
          finish(status === 'dismissed' ? 'dismissed' : 'failed');
        },
      });
    } catch {
      finish('failed');
    }

    // Never leave the modal hanging if Google's callbacks never arrive.
    setTimeout(() => finish('failed'), REWARD_SAFETY_TIMEOUT_MS);
  });
}
