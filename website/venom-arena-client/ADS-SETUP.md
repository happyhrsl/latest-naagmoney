# ADS-SETUP.md — Rewarded Ads (AdMob, Option C)

NaagMoney monetizes with **real IAP** (see `IAP-SETUP.md`) plus **AdMob rewarded video ads**
that award small free chip bonuses. Everything ships behind a feature flag:
**nothing ad-related is visible or earnable until you complete this guide.**

## How it works (server-authoritative)

```
1. Client  POST /api/ads/session        → server issues a one-time nonce (stored in AdRewardSession)
2. Client  shows a real rewarded ad     → nonce rides along as the ad's SSV custom_data
3. Google  GET https://YOUR-DOMAIN/api/ads/ssv?...&custom_data=<nonce>&signature=...&key_id=...
           (signed ECDSA callback — configured in the AdMob console, step 4)
4. Server  verifies the signature against Google's public verifier keys,
           claims the nonce (single-use) and unlocks the 10-minute pre-join
           window (sets Player.adUnlockUntil). Chips-ads retired — no chip credit.
5. Client  polls GET /api/ads/session?nonce=... — window is now active
```

- The ad reward is a **10-minute pre-join window unlock** (unlimited arena joins
  during the window; each join still pays its own buyIn from banked chips) —
  NOT a chip credit. Chips are earned through gameplay only.
- Chips are NEVER credited by ads — a modified client can never mint chips.
- The old fake "Watch Sponsor Ad" buttons (no ad, instant chip credit) were
  **deleted** — a button promising an ad that shows none is a Play Store policy violation.
- Legacy chip-credit faucet route `POST /api/player/video-reward` was removed.
- The prior chip-per-verified-ad model (with its daily cap) was
  **retired 2026-09** (see `src/lib/game-config.ts` — "Chips-ads (watch-ad-for-chips,
  [daily cap]) also retired — only the pre-join ad gate remains. Chips are earned
  through gameplay only."). The `VideoReward` table + `adsTodayCount` are
  currently ORPHAN data — still computed in `/api/player/tournament-stats` +
  `/api/ads/session` but no client UI consumes them (the Profile "Rewarded Ads
  Today" card was removed 2026-09-05). Scheduled for cleanup. There is NO
  daily cap. The only throttles are 10-per-60s rate limits on session-issuance,
  web-reward, and mock-complete (anti-spam, not a daily cap).

## Step 1 — AdMob console (Google)

1. Sign in at https://apps.admob.com → **Apps → Add app** (Android, package `com.naagmoney.game`).
2. **Ad units → Add ad unit → Rewarded**. Name it e.g. `Pre-Join Gate`. Copy the unit id
   (`ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY`).
3. Repeat for iOS later if/when the iOS shell ships (same console, Apple app entry).

## Step 2 — SSV callback (critical)

In the AdMob console open the rewarded ad unit → **Advanced settings → Server-side verification**
and set the callback URL to:

```
https://YOUR-DOMAIN/api/ads/ssv
```

No query parameters needed — Google appends its signed payload automatically.
Do **not** put a fake URL: without SSV the whole flow never credits.

## Step 3 — Android + iOS App IDs in the manifests

`android/app/src/main/AndroidManifest.xml` + `ios/App/App/Info.plist` currently
ship PLACEHOLDER App IDs (`ca-app-pub-1234567890123456789~...`) — these are NOT
Google's official test IDs and must be replaced before a release build.

```xml
<!-- android/app/src/main/AndroidManifest.xml -->
<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="ca-app-pub-1234567890123456789~8765432109" />
```

```xml
<!-- ios/App/App/Info.plist -->
<key>GADApplicationIdentifier</key>
<string>ca-app-pub-1234567890123456789~9876543210</string>
```

Set `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` + `NEXT_PUBLIC_ADMOB_APP_ID_IOS` in your
env, then run `npm run mobile:sync` — the `inject-admob-ids.mjs` script patches
both manifests before `cap sync`. The LAUNCH-13 preflight check then validates
they're not still placeholders.

## Step 4 — Env vars (set on the VPS, then rebuild the web app)

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_ADMOB_ENABLED` | `true` — master flag; ads UI stays hidden while unset/false |
| `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` | your AdMob **App ID** for Android (`ca-app-pub-XXXXXXXX~YYYYYYYY`) — required by `inject-admob-ids.mjs` |
| `NEXT_PUBLIC_ADMOB_APP_ID_IOS` | your AdMob **App ID** for iOS (`ca-app-pub-XXXXXXXX~YYYYYYYY`) — required by `inject-admob-ids.mjs` |
| `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID` | your rewarded ad unit id (falls back to Google's TEST rewarded unit if unset) |
| `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS` | your iOS rewarded ad unit id (optional until iOS ships) |

## Step 5 — Rebuild

```bash
npm install            # pulls @capacitor-community/admob (already in package.json)
npm run mobile:sync    # runs inject-admob-ids.mjs → mobile-preflight.sh → cap sync (wires the native plugin into the APK project)
npm run build:prod     # bakes the NEXT_PUBLIC_* values into the web bundle
# then build the APK as usual (RELEASE-CHECKLIST.md Phase B)
```

## Step 6 — UMP (EEA) + ATT (iOS)

Google's User Messaging Platform (UMP) consent flow for EEA users + Apple's
App Tracking Transparency (ATT) prompt are BOTH already wired in code:

- **UMP**: `src/lib/ads.ts:104` calls `requestConsentIfNeeded()` BEFORE
  `AdMob.initialize()` — AdMob refuses personalized ads in EEA without a
  stored UMP decision.
- **ATT**: `src/components/modals/join-gate-modal.tsx:260` calls
  `requestAttIfNeeded()` on the first "Watch Ad" tap (not at app launch —
  avoids Apple 5.1.1 "premature ATT" rejection).

For the native build steps + console configuration (UMP GDPR message setup,
ATT usage description, EEA debug geography testing), see
**STORE-COMPLIANCE.md — "Google UMP / ATT native build steps"**.

## Testing

- With no env vars set: no ad card anywhere (safe default).
- Dev build + flag on + test unit id: Google serves **test rewarded ads** — the full
  SSV round-trip runs (SSV callbacks fire for test ads too). Great for verifying
  the callback URL end-to-end before going live.
- Enable SSV "test mode" (AdMob console, ad unit advanced settings) adds
  `ssv_test=true`-style responses — turn it OFF for production.
- Watch the server logs for `[ads/ssv]` lines; signature/key-verification
  failures are logged (`[ads/ssv] rejected callback:` in `ssv/route.ts:56-61`).
  The `unknown_session`/`expired`/`already_used` cases return silently as JSON
  status bodies (no log line).

## Policy notes

- Ads must never be shown before purchase flows or in a way that can be clicked by
  accident — the current single entry point is the pre-join gate modal
  (`src/components/modals/join-gate-modal.tsx`) — explicit user tap on "Watch Ad".
- Google requires a valid published privacy policy (see IAP-SETUP.md § policy).

---

## Join-gate placement (added 2026-09-04 — locked spec)

The pre-join gate is the ONLY rewarded-ad placement (the old chips-faucet was
retired). Online arena joins require one rewarded ad, which unlocks
`Player.adUnlockUntil` = **10 minutes** of unlimited entries (each entry still
pays its own buy-in).

- POST `/api/ads/session` — `purpose` is IMPLICITLY `'join'` (hardcoded in
  `session/route.ts:70`); the body only accepts `{ platform }`. The SSV callback
  sets `adUnlockUntil` instead of crediting chips.
- HARD RULE: ads appear at exactly ONE surface — the pre-join gate — and
  NEVER mid-gameplay (expiry is only evaluated at join time).
- You may reuse the SAME rewarded ad unit, or create a dedicated one for
  better analytics; either way the SSV URL stays `/api/ads/ssv`.
- Web/preview: a labeled TEST-AD simulation unlocks the window via
  `/api/ads/mock-complete`, gated behind `NEXT_PUBLIC_ADS_MOCK=true`.
  NEVER set that env in production.

---

## Platform matrix — where real ads run (2026-09-26)

| Platform | Ad surface | SDK | Server verification | Status |
|---|---|---|---|---|
| **Android app** | pre-join gate | AdMob via `@capacitor-community/admob` | signed **SSV** callback `/api/ads/ssv` | ✅ code-ready — needs Steps 1–5 below |
| **iOS app** | pre-join gate | same Capacitor plugin (iOS unit id) | signed **SSV** callback | ✅ code-ready — needs iOS App entry + unit id |
| **Desktop / web** | pre-join gate | **AdSense H5 Games Ads** (Ad Placement API: `adBreak`) | server-issued nonce + single-use claim + min view time via `/api/ads/web-reward` | ✅ code-ready — needs AdSense approval + env below |
| dev/preview (any) | pre-join gate | labeled TEST-AD simulation | `/api/ads/mock-complete` (403 unless `NEXT_PUBLIC_ADS_MOCK=true`) | default in this sandbox |

The gate picks ONE surface automatically (`src/components/modals/join-gate-modal.tsx`):
native → AdMob; web + `NEXT_PUBLIC_AFG_CLIENT_ID` → Ad Placement API;
web without it → pass/ticket message (prod) or TEST AD (dev).

## Desktop/web real ads — AdSense H5 Games (Ad Placement API)

1. Sign up at https://adsense.google.com and enable **H5 Games Ads** for your
   domain (site must pass review: original gameplay, privacy policy, no
   incentive-violating copy).
2. Copy your publisher ID (`ca-pub-XXXXXXXXXXXXXXXX`) and set on the server:

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_AFG_CLIENT_ID` | `ca-pub-…` — enables the web rewarded path |
   | `NEXT_PUBLIC_AFG_TEST` | `true` in staging → `data-adbreak-test="on"` serves always-fill TEST ads (no revenue) until Google approves the site |

3. The loader script (`https://fundingchoicesmessages.google.com/i/{client}`) is
   injected lazily by `src/lib/web-ads.ts` only when configured — zero requests
   for players in regions/modes without ads. CSP already allows the Google ad
   origins (see `next.config.ts`).
4. Trust chain (weaker than native SSV by design — virtual chips only):
   server nonce → `adBreak` reward event → `/api/ads/web-reward` validates
   single-use + TTL + ≥5s view time → unlocks the same 10-minute window.
5. **Adblockers:** `detectAdblocker()` (bait element + Google-script probe)
   flags the browser; the gate shows *"Ad blocker detected — disable it for
   this site"* with an **I disabled it — Recheck** button, and the Watch button
   stays disabled until the recheck passes. QA without a real blocker: open
   the page with `?simulate_adblock=1`.

## Launch checklist (all three platforms live)

- [ ] AdMob: rewarded units created for Android + iOS, SSV URL set, `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` + `_IOS` set in env (inject-admob-ids.mjs patches both manifests), `NEXT_PUBLIC_ADMOB_ENABLED=true` + unit ids in env, `npm run mobile:sync` (runs inject-admob-ids.mjs → mobile-preflight.sh → cap sync), store build shipped.
- [ ] AdSense: H5 Games Ads approved, `NEXT_PUBLIC_AFG_CLIENT_ID` set, `NEXT_PUBLIC_AFG_TEST` removed/false.
- [ ] `NEXT_PUBLIC_ADS_MOCK` **removed** from production env (it 403s the mock route when absent).
- [ ] One rewarded ad on any platform unlocks the same 10-min window (`Player.adUnlockUntil`) — verify each platform once with a real device/browser.
