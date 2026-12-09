// ============================================================================
// oauth-return.ts — shared Google/Facebook OAuth client flow (app-wide)
// ============================================================================
// Fixes "Google login directs me to the website" + "a new tab opened" +
// "intro/login replayed after Google auth":
//
//   • WEB (preview + any browser build): the consent leg now runs in a
//     POPUP (window.open) with a same-tab navigation only as fallback.
//     WHY (user-reported "after Google login the music stopped and only
//     came back after I tapped anywhere"): the same-tab round-trip
//     DESTROYS the page — the WebAudio context dies with it, and a fresh
//     page load has no user gesture, so browsers block audio until the
//     first tap. With a popup THIS page never unloads: the AudioContext
//     keeps running, the theme keeps playing through the whole consent,
//     and the popup relays the one-time exchange code back via postMessage
//     and closes itself. The popup never shows a second lobby: it loads
//     this same bundle with #oauth-code=…, recognizes itself via
//     window.name (survives the round-trip) and hands the code over.
//     Before navigating we mark the session (sessionStorage 'nm_oauth_flow')
//     so the boot gate recognizes the return as a CONTINUATION of the same
//     app session — not a cold start — and skips the intro even when the
//     user cancels on Google's side and presses Back.
//
//   • NATIVE: the consent leg opens an IN-APP auth session
//     (expo-web-browser → Chrome Custom Tabs on Android /
//     ASWebAuthenticationSession on iOS). The user never leaves the app UI;
//     the server 302s the consent browser to naagmoney://oauth-exchange?code=…
//     and the app resumes with a one-time exchange code (deep-link handler
//     lives in AuthProvider so it works from ANY screen, not just login).
//
//   • The session itself NEVER lands in a website cookie jar: the server
//     hands back a one-time exchange code which the app redeems at
//     POST /api/auth/native-exchange (sets the session cookie in the APP's
//     own jar). See docs/SERVER-PATCH-OAUTH.md on the website repo.
//
//   • Boot-time return detection (detectOAuthReturn) is eager + synchronous:
//     App.tsx calls it in a useState initializer BEFORE the first render, so
//     an OAuth return can never mount the intro video.
// -----------------------------------------------------------------------------

import { Linking, Platform } from 'react-native';
import { apiFetch } from '@/lib/api';
import { OAUTH_ENTRY_URL } from '@/config/env';

/** sessionStorage key marking "consent leg started from this app session". */
const FLOW_FLAG = 'nm_oauth_flow';

/** sessionStorage key set by the relay page when a SAME-TAB return landed
 *  (the relay consumed the code and is bouncing back to index.html). The
 *  boot gate treats it like a continuation: no intro replay, straight to
 *  the session refresh. */
const RELAY_LANDED_FLAG = 'nm_oauth_landed';

// ----------------------------------------------------------------------------
// LIGHTWEIGHT POPUP RETURN (2026-11-30): the consent popup's return target
// used to be the FULL app (index.html) — every Google/Facebook login made the
// popup download the whole bundle (3.1MB JS + 7.8MB CanvasKit + fonts) just
// to postMessage one short code to the opener. Slow networks showed a white
// popup for many seconds, and the popup hogged same-origin connections while
// the opener tried to POST the exchange. Now the popup returns to a ~4KB
// static relay page (public/oauth-relay.html) that relays the code and closes
// itself instantly. If the relay page is missing (stale export), fall back to
// the old full-app target — probed once per session.
// ----------------------------------------------------------------------------
let relayProbe: Promise<boolean> | null = null;

function probeRelayPage(relayUrl: string): Promise<boolean> {
  if (!relayProbe) {
    relayProbe = (async () => {
      try {
        // GET, not HEAD — some edge gateways 403 HEAD requests (the sandbox
        // preview gateway does). The page is ~4KB and probed ONCE per
        // session (module singleton), so the extra bytes are negligible.
        const res = await fetch(relayUrl, { method: 'GET', cache: 'no-store' });
        return res.ok;
      } catch {
        return false;
      }
    })();
  }
  return relayProbe;
}

async function resolveWebReturnTarget(): Promise<string> {
  const base = window.location.pathname.replace(/[^/]*$/, '');
  const relayUrl = `${window.location.origin}${base}oauth-relay.html`;
  const ok = await probeRelayPage(relayUrl);
  if (ok) return relayUrl;
  // Stale export without the relay page — the old full-app target still
  // works (the popup boots the bundle and relays from OAuthPopupRelay).
  return `${window.location.origin}${window.location.pathname}`;
}

/** window.name of the consent popup — survives the consent round-trip, so
 *  the app copy inside the popup can recognize itself and relay. */
export const OAUTH_POPUP_NAME = 'nm-oauth';

// The popup handle for the in-flight consent leg (web only). The popup host
// in App.tsx polls it: when the popup closes WITHOUT relaying (user closed
// it, or the popup completed the exchange itself), the host refreshes the
// session so the main page picks the shared cookie up.
let activePopup: Window | null = null;

/** One-shot check: did the active consent popup close? Resets the handle. */
export function takeClosedOAuthPopup(): boolean {
  if (Platform.OS !== 'web') return false;
  if (activePopup && activePopup.closed) {
    activePopup = null;
    return true;
  }
  return false;
}

/** Clear the "consent leg in flight" session mark (relay path consumed it). */
export function clearOAuthFlowFlag(): void {
  try {
    sessionStorage.removeItem(FLOW_FLAG);
  } catch {
    /* private mode */
  }
}

export type OAuthProviderId = 'google' | 'facebook' | 'apple';

export interface OAuthReturnInfo {
  /** One-time exchange code from the server (#oauth-code=…). */
  code?: string;
  /** Server-sent failure reason (#oauth-error=…). */
  error?: string;
  /** Same-tab return WITHOUT a completed consent (user cancelled on Google
   *  and came back). Just a continuation — skip the intro, show login. */
  continuationOnly?: boolean;
}

// Module singleton — detectOAuthReturn() runs exactly once per page load;
// AuthProvider later queries the snapshot to avoid racing the boot refresh.
let bootReturn: OAuthReturnInfo | null = null;
let bootDetected = false;

/**
 * Eager boot-time OAuth return detection. Call ONCE at App mount (in a
 * useState initializer so it runs before the first render). Strips the
 * #oauth-* fragment immediately so a reload or re-share of the URL can never
 * re-redeem a consumed one-time code.
 */
export function detectOAuthReturn(): OAuthReturnInfo | null {
  if (Platform.OS !== 'web') return null;
  if (bootDetected) return bootReturn;
  bootDetected = true;

  // RELAY-PAGE same-tab return (popup blocked → the ~4KB relay page consumed
  // the code, bounced back to index.html and set this flag): treat as a
  // CONTINUATION of the same app session — skip the intro; the session is
  // already live in this jar, the boot refresh lands it.
  try {
    if (sessionStorage.getItem(RELAY_LANDED_FLAG)) {
      sessionStorage.removeItem(RELAY_LANDED_FLAG);
      bootReturn = { continuationOnly: true };
      return bootReturn;
    }
  } catch {
    /* private mode */
  }

  const m = (window.location.hash || '').match(/oauth-(code|error)=([A-Za-z0-9_-]+)/);
  if (m) {
    // Strip the fragment NOW — the code is single-use and must not survive
    // in the address bar (reload / copy-paste / referrer).
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    try {
      sessionStorage.removeItem(FLOW_FLAG);
    } catch {
      /* private mode */
    }
    bootReturn = m[1] === 'code' ? { code: m[2] } : { error: m[2] };
    return bootReturn;
  }
  // No fragment — was the app mid-flow when the browser left (Back after a
  // cancelled consent)? sessionStorage survives same-tab navigation.
  try {
    if (sessionStorage.getItem(FLOW_FLAG)) {
      sessionStorage.removeItem(FLOW_FLAG);
      bootReturn = { continuationOnly: true };
      return bootReturn;
    }
  } catch {
    /* private mode */
  }
  bootReturn = null;
  return null;
}

/** Snapshot of the boot detection for non-UI modules (AuthProvider boot). */
export function getBootOAuthReturn(): OAuthReturnInfo | null {
  return bootDetected ? bootReturn : null;
}

/**
 * Start the OAuth consent leg for a provider.
 *  • web — SAME-TAB navigation (the app itself goes to the consent entry on
 *    the apex naagmoney.com, which registers this origin as the validated
 *    web-return target and 307s on to Google).
 *  • native — in-app auth session (stays inside the application). The
 *    server deep-links naagmoney://oauth-exchange?code=… back into the app;
 *    AuthProvider's Linking handler redeems it.
 */
export function startOAuth(provider: OAuthProviderId): void {
  if (Platform.OS === 'web') {
    // Origin + pathname only — the server validates/normalizes the return
    // target the same way (no query, no fragment — it appends its own).
    // The relay page keeps the popup tiny (see probeRelayPage above).
    void (async () => {
      const returnUrl = await resolveWebReturnTarget();
      const authUrl = `${OAUTH_ENTRY_URL}/api/auth/social-login?provider=${provider}&client=web&return=${encodeURIComponent(returnUrl)}`;
      try {
        sessionStorage.setItem(FLOW_FLAG, '1');
      } catch {
        /* private mode */
      }
      try {
        const popup = window.open(
          authUrl,
          OAUTH_POPUP_NAME,
          `popup=yes,width=520,height=700,left=${Math.max(
            0,
            Math.floor((window.screen.availWidth - 520) / 2),
          )},top=${Math.max(0, Math.floor((window.screen.availHeight - 700) / 2))}`,
        );
        if (popup) {
          activePopup = popup;
          try {
            popup.focus();
          } catch {
            /* harmless */
          }
          return;
        }
      } catch {
        /* popup blocked — fall through to the same-tab round-trip */
      }
      // FALLBACK (popup blocked): same-tab navigation. The page unloads, so
      // the theme stops and the browser blocks audio until the first tap
      // after the return — the old behavior, kept only as a safety net.
      window.location.assign(authUrl);
    })();
    return;
  }
  // NATIVE — in-app browser sheet so consent stays inside the application.
  // Falls back to the OS browser only if the auth session cannot be shown.
  const authUrl = `${OAUTH_ENTRY_URL}/api/auth/social-login?provider=${provider}&client=native`;
  void (async () => {
    try {
      const WebBrowser = await import('expo-web-browser');
      await WebBrowser.openAuthSessionAsync(authUrl, 'naagmoney://oauth-exchange');
      // 'dismiss'/'cancel' → the user closed the sheet without finishing;
      // nothing to consume. A successful consent resumes the app via the
      // deep link, which AuthProvider handles.
    } catch {
      void Linking.openURL(authUrl).catch(() => undefined);
    }
  })();
}

/**
 * Redeem a one-time exchange code into a session cookie in THIS client's
 * own jar. Returns whether the server accepted the code (caller refreshes
 * the session afterwards).
 *
 * HARD TIMEOUT (2026-11-30): this call had NO timeout — the "Completing
 * Google sign-in…" splash awaited it bare, so one stalled request (weak
 * wifi, Cloudflare hiccup, dead upstream) left the boot gate spinning
 * FOREVER with no toast and no way out. Now: 15s abort per attempt + one
 * network-retry. A 400 (expired/used single-use code) returns fast and is
 * NEVER retried (the code is dead). The caller always regains control.
 */
export async function consumeExchangeCode(code: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await apiFetch('/api/auth/native-exchange', {
        method: 'POST',
        skipCsrf: true,
        timeoutMs: 15000,
        body: JSON.stringify({ code }),
      });
      return res.ok;
    } catch {
      // Network-level failure (timeout/abort/offline). Retry once, then
      // give up — the caller checks isSessionLive() before alarming.
      if (attempt === 1) return false;
    }
  }
  return false;
}

/**
 * Is there a LIVE session in this client's cookie jar right now?
 *
 * Used by the OAuth return consumers before they alarm the user: the
 * exchange code is SINGLE-USE, and two windows race to redeem it (the
 * consent popup's self-consume fallback vs the opener's relay consumer).
 * The loser gets a 400 — but the WINNER still landed the session in the
 * shared jar. A blind "could not be completed" toast on the loser's 400
 * told the user login failed WHILE the lobby was loading behind it. Now
 * every failed exchange first checks /api/auth/me and only toasts when
 * the session truly did not land.
 */
export async function isSessionLive(): Promise<boolean> {
  try {
    const res = await apiFetch('/api/auth/me', { skipCsrf: true, timeoutMs: 8000 });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { player?: unknown } | null;
    return !!(data && data.player);
  } catch {
    return false;
  }
}
