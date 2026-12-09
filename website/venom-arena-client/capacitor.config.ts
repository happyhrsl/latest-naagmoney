import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor shell — hybrid bundled-shell + live server (T5 + P1-APPLE-43-47).
 *
 * ── Why this is NOT a "website wrapper" (Apple 4.3 / 4.7) ──────────────────
 * The native bundle ships a STANDALONE BRANDED SHELL from `webDir: 'public'`
 * — icons, splash, manifest, sw.js, AND public/offline.html (a rich branded
 * page: snake wordmark, "what is NaagMoney" summary, how-to-play preview,
 * retry button). The WebView boots from local device storage, then hydrates
 * to the live server.url when the network is up. When the live server is
 * unreachable, Capacitor serves the bundled `errorPath: 'offline.html'`
 * (NOT a blank shell — see public/offline.html). This gives the app
 * standalone value offline: a branded landing + rules preview, satisfying
 * the "app does SOMETHING meaningful without a network" bar in 4.3/4.7 RFI
 * responses.
 *
 * Beyond the bundled shell, the app integrates NATIVE platform features
 * (see APP-REVIEW-NOTES.md for the full reviewer letter):
 *   • Sign in with Apple (src/lib/oauth.ts + auth-gate.tsx)
 *   • StoreKit 2 / Play Billing via cordova-plugin-purchase — Time Passes
 *     ONLY, no real-money chips (src/lib/iap.ts)
 *   • AdMob rewarded + interstitial via @capacitor-community/admob, with
 *     Google UMP consent (EEA) + Apple ATT (on-demand, not at launch)
 *     (src/lib/ads.ts + native-consent.ts + att.ts)
 *   • Native Haptics (src/lib/haptics.ts — @capacitor/haptics)
 *   • Capacitor native shell (iOS/Android) wrapping a Next.js 16 app
 *   • Web Audio API unlocked on first touch (src/lib/audio.ts)
 *
 * ── Server URL resolution order (set at `cap sync` time, not baked twice) ─
 *   1. CAPACITOR_SERVER_URL env — the deployed origin, e.g.
 *      `CAPACITOR_SERVER_URL=https://www.naagmoney.com npx cap sync android`
 *   2. default: http://10.0.2.2:3000 — Android emulator alias for the host
 *      machine's localhost:3000 dev server (emulator dev loop).
 *
 * cleartext is auto-enabled for http:// targets (emulator/dev only); release
 * builds MUST point at https.
 *
 * ── Optional: full static-export offline gameplay ─────────────────────────
 * For an even stronger 4.3/4.7 posture, the operator MAY ship a Next.js
 * static export of the read-only marketing + register flow (output: 'export'
 * in next.config.ts, then `next build` writes a self-contained static bundle
 * that could be merged into public/ so login/register works offline). This
 * is NOT feasible in the default `output: 'standalone'` config because the
 * /api/* routes and the live game socket can't be statically exported. See
 * APP-REVIEW-NOTES.md "Operator notes" for the exact build step.
 */
const serverUrl = process.env.CAPACITOR_SERVER_URL;
const isHttp = !!serverUrl && serverUrl.startsWith('http://');

const config: CapacitorConfig = {
  appId: 'com.naagmoney.game',
  appName: 'NaagMoney',
  // webDir = 'public' — the bundle that `cap sync` copies into the native
  // project. Includes the branded offline shell (offline.html), PWA manifest,
  // service worker, icons, splash. The WebView loads server.url when it's
  // reachable and falls back to offline.html (errorPath, below) when it
  // isn't — so the native app is NEVER a blank WebView.
  webDir: 'public',
  backgroundColor: '#0a0a0f',
  server: serverUrl
    ? { url: serverUrl, cleartext: isHttp, errorPath: 'offline.html' }
    : { url: 'http://10.0.2.2:3000', cleartext: true, errorPath: 'offline.html' },
  android: {
    // Release hardening happens per-build; keep mixed content off.
    allowMixedContent: false,
    backgroundColor: '#0a0a0f',
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    scheme: 'NaagMoney',
    backgroundColor: '#0a0a0f',
    allowsLinkPreview: false,
  },
};

export default config;
