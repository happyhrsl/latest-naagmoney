# Google Play Data Safety Form — Reference Guide

> **Purpose:** Google Play requires every app to fill out a Data Safety form
> disclosing what data the app collects and how it's used. This document
> provides the exact answers to select in the Play Console → App Content →
> Data Safety section. Audit compliance fix.

## Does your app collect or share any of the following user data?
**Yes.**

## Data types collected (check each that applies):

### 1. Personal Info
- ☑ **Email address** — Used for account registration and login (optional for guest players)
- ☑ **User ID** — Randomly generated player tag (e.g., `VM-abc123`) — used for game functionality, account identity, leaderboards

### 2. Financial Info
- ☑ **Purchase history** — Google Play Billing purchase tokens + product IDs (used to verify IAP and grant virtual items). We do NOT collect credit card or banking information — Google Play handles all payments.

### 3. App Activity
- ☑ **App interactions** — Match results, scores, kills, game duration, leaderboard placements, clan memberships (used for game functionality: rankings, matchmaking, economy)
- ☑ **Search history** — Player search (clan lookup, leaderboard filters) — used for app functionality only

### 4. App info and performance
- ☑ **Crash logs** — @sentry/nextjs is integrated and activates only when SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN are set (see .env.example). With a DSN configured, disclose: Sentry (crash logs + diagnostics, retained per Sentry plan, no advertising use). Without a DSN no crash data leaves the server.
- ☑ **Diagnostics** — Connection logs for abuse prevention and integrity (IP, timestamps)

### 5. Device or other IDs
- ☑ **Device or other identifiers** — Advertising ID (GAID) for AdMob rewarded ads (when ads are enabled). Only collected when the user watches a rewarded ad.

## For each data type, answer:

### Email address
- **Collected?** Yes
- **Shared?** No (only stored on our servers for account auth)
- **Processing** (ephemeral / stored): Stored
- **Use:** App functionality (account login, password recovery, support)
- **User can delete:** Yes (Profile → Delete Account)

### User ID (player tag)
- **Collected?** Yes
- **Shared?** No
- **Processing:** Stored
- **Use:** App functionality (identity, leaderboards, clan membership)
- **User can delete:** Yes (Profile → Delete Account)

### Purchase history
- **Collected?** Yes
- **Shared?** No
- **Processing:** Stored
- **Use:** App functionality (IAP verification, virtual item crediting)
- **User can delete:** Yes (Profile → Delete Account)

### App interactions (gameplay data)
- **Collected?** Yes
- **Shared?** No
- **Processing:** Stored
- **Use:** App functionality (matchmaking, leaderboards, economy, anti-cheat)
- **User can delete:** Yes (Profile → Delete Account)

### Device or other identifiers (Advertising ID)
- **Collected?** Yes (only when ads enabled)
- **Shared?** Yes — shared with Google AdMob for ad delivery and measurement
- **Processing:** Ephemeral (passed to AdMob SDK; not stored on our servers)
- **Use:** Advertising (rewarded video ads), Analytics (ad attribution)
- **User can delete:** No (managed by Google via device settings → Reset advertising ID)

## Is your data collection encrypted in transit?
**Yes** — All API calls use HTTPS/TLS.

## Is your data collection encrypted at rest?
**Yes** — Database (PostgreSQL 16) is on an encrypted VPS volume. Passwords are bcrypt-hashed (cost 12).

## Do you provide a way for users to request deletion of their data?
**Yes** — In-app: Profile → Delete Account. Also via email request to support@naagmoney.com.

## Is your app compliant with the Google Play Families policy?
**No** — The app is not designed for children under 13. Target audience: general audience (13+). Do NOT enroll in the Designed for Families program.

## Independent processing
**No** — We do not use independent processors that collect data on their behalf.

---

## App Store Connect Privacy Policy URL

Set in App Store Connect → App Information → Privacy Policy URL:
```
https://<your-domain>/privacy
```
Must be a live, accessible URL before submission.

## App Store Connect Privacy Details ("App Privacy" section)

In App Store Connect → App Privacy, declare the same data types:

| Data Type | Used to Track You | Linked to You | Collected for |
|-----------|------------------|---------------|---------------|
| Email Address | No | Yes | App Functionality |
| User ID | No | Yes | App Functionality |
| Device ID (IDFA) | Yes | Yes | Third-Party Advertising, Analytics |
| Purchase History | No | Yes | App Functionality |
| Product Interaction | No | Yes | App Functionality, Analytics |
| Crash Data | No | Yes | App Functionality |

**Used to Track You:** Device ID (IDFA) — because AdMob uses it for personalized ads.
**This matches the iOS PrivacyInfo.xcprivacy `NSPrivacyTracking = true` declaration.**

---

## Web purchases — Stripe Checkout (optional, web-only)

> WEB-STRIPE-PAYMENT (2026-10). A second, OPTIONAL purchase surface for web /
> PWA users. When the operator configures Stripe env vars, web users can buy
> ad-free Time Passes from the website using a card via **Stripe Checkout**
> — Stripe's hosted payment page (no merchant PCI scope, no card data
> touches our server).

### Surface split

| Surface | Purchase path | Apple / Google policy |
|---|---|---|
| iOS native app | `cordova-plugin-purchase` (StoreKit 2) → `POST /api/store/verify-pass` | Apple 3.1.1 — IAP required inside the app; native path unchanged |
| Android native app | `cordova-plugin-purchase` (Play Billing) → `POST /api/store/verify-pass` | Google Play Payments — Play Billing required inside the app; native path unchanged |
| Web / PWA | `POST /api/store/create-checkout-session` → Stripe Checkout (redirect) → `POST /api/store/stripe-webhook` (signed) → `pass-order.ts` | NOT in scope — a website transaction, NOT an in-app purchase |

### No app-to-web link-out

The iOS app + Android app **MUST NOT** link out to the web purchase surface
(Apple 3.1.1 + Google Play Payments prohibit app-to-web purchase link-outs
unless the app has the External Link Account / External Purchase Link
entitlement — NaagMoney does NOT). The AdFree panel gates on
`isNativeApp() && nativeBillingAvailable()` FIRST — the native branch is
unchanged and uses `purchasePassAndVerify` → `POST /api/store/verify-pass`.
The Stripe path is ONLY reachable when NOT in a native app.

### Entitlement syncs to the account

The entitlement (adFreeUntil + bundled Virtual Tickets) is server-side
state on the Player row — NOT device-bound. A web purchase made outside the
native app is respected inside the native app via the existing
`GET /api/store/restore` endpoint (already implemented, satisfies Apple
3.1.1 restore requirement for non-consumables). The native app does NOT
need an app-to-web link-out feature for this.

### Data Safety / App Privacy declarations — unchanged

The Stripe web flow does NOT add any new data type to the Data Safety form
or App Privacy details:
- **Email / User ID**: still declared (already disclosed for account auth).
- **Purchase history**: still declared (already disclosed for IAP
  verification). The Stripe flow adds a second source of purchase history
  (Stripe checkout session ID + Stripe's metadata) but the data category
  is the same — no new disclosure needed.
- **Payment info**: NOT collected by us. Stripe Checkout is a hosted
  payment page — the card data goes directly to Stripe, never touches our
  server. (Same as Google Play Billing / App Store — we never collect
  payment credentials.)
- **Device ID (IDFA)**: NOT collected by the web Stripe flow (no AdMob on
  the web checkout path).

### Operator setup

See `IAP-SETUP.md` → "Web — Stripe Checkout (optional)" for the full
operator runbook (Stripe account, 6 products + prices, webhook endpoint
configuration, Stripe CLI testing). Env vars documented in `.env.example`
→ "Web payments (Stripe Checkout — optional, web-only)".

---

## Google UMP / ATT native build steps

> AUDIT FIX 2026-09-14 (P0-ATT-UMP, Part A + Part B). App Store / Play Store
> compliance blockers: Apple 5.1.1 "premature ATT" and Google Play EEA ad
> policy ("no UMP / CMP for native AdMob").

### What's already wired in code

| Concern | Code |
|---|---|
| iOS ATT prompt moved out of `didFinishLaunchingWithOptions` | `ios/App/App/AppDelegate.swift` — now just `return true` |
| JS-callable ATT bridge (no-op on web/Android) | `src/lib/att.ts` — `requestAttIfNeeded()` wraps `AdMob.requestTrackingAuthorization()` |
| ATT call site (user-action context — first "Watch Ad" tap) | `src/components/modals/join-gate-modal.tsx` `watchAd()` |
| Google UMP SDK consent flow (native only; no-op on web) | `src/lib/native-consent.ts` — `requestConsentIfNeeded()` wraps `AdMob.requestConsentInfo` + `AdMob.showConsentForm` |
| UMP wired BEFORE `AdMob.initialize()` | `src/lib/ads.ts` `ensureInitialized()` |
| Web AdSense path unchanged (uses Funding Choices CMP) | `src/lib/web-ads.ts:79` |

The UMP SDK and the ATT bridge are BOTH exposed by the existing
`@capacitor-community/admob` plugin (^8.1.0, already a project dependency).
Its podspec (`node_modules/@capacitor-community/admob/CapacitorCommunityAdmob.podspec`)
declares:
```
s.dependency 'Google-Mobile-Ads-SDK', '13.6.0'
s.dependency 'GoogleUserMessagingPlatform', '~> 3.1'
```
So the Google UMP SDK and the Google Mobile Ads SDK are pulled in
automatically on `npx cap sync`. No additional podspec / Gradle manual
edit is required.

### Native build steps the operator MUST run before shipping

1. **Install native pods / Gradle deps** — at the repo root:
   ```bash
   bun run mobile:sync:all   # runs mobile:admob-inject + mobile-preflight + cap sync
   # OR manually:
   npx cap sync ios
   npx cap sync android
   ```
   This generates `ios/App/Podfile` + `Podfile.lock` and pulls in
   `GoogleUserMessagingPlatform ~> 3.1`, `Google-Mobile-Ads-SDK 13.6.0`,
   and Capacitor's iOS + Android plugin registry. Verify by running
   `pod install` inside `ios/App/` and checking
   `ios/App/Podfile.lock` contains `GoogleUserMessagingPlatform`.

2. **Xcode build (iOS)** — open `ios/App/App.xcworkspace` in Xcode, select
   a real device or simulator, build. The first build will compile the
   UMP + Mobile Ads SDKs. Verify the build succeeds with no
   "missing pod" errors.

3. **Replace the PLACEHOLDER AdMob App IDs before release** (audit
   risk #12 — the manifests ship a PLACEHOLDER, NOT Google's official
   test ID):
   - `ios/App/App/Info.plist` (lines ~71-72): `GADApplicationIdentifier`
     currently ships the PLACEHOLDER `ca-app-pub-1234567890123456789~9876543210` —
     neither Google's official test ID nor a real production ID.
     Replace with the production iOS AdMob App ID via
     `NEXT_PUBLIC_ADMOB_APP_ID_IOS` + `bun run mobile:sync:ios`.
   - `android/app/src/main/AndroidManifest.xml` (lines ~48-49): same
     placeholder pattern — `ca-app-pub-1234567890123456789~8765432109`.
     Replace via `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` + `bun run mobile:sync`.
   - Verify the rewarded ad unit IDs are set via env
     (`NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS` /
     `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID`) — see `.env.example`.
   - **Latent bug**: `scripts/mobile-preflight.sh` LAUNCH-13 greps for the
     OFFICIAL Google test IDs (`ca-app-pub-3940256099942544~1458002511` /
     `~3347511713`) and silently PASSES on the current placeholders —
     the guard is effectively disabled. Either restore the official test
     IDs in the manifests OR update the preflight to also refuse the
     placeholder pattern (`ca-app-pub-1234567890123456789~…`).

4. **Configure the UMP GDPR message in AdMob/AdSense console** —
   https://support.google.com/admob/answer/10100848
   - AdMob → Privacy & messaging → GDPR — create a GDPR message for your
     app (select the iOS + Android app IDs from step 3).
   - Set the ad provider list, the legal basis options (Consent / Legitimate
     interest), and the destination URLs (privacy policy URL from
     `STORE-COMPLIANCE.md` line 88).
   - The UMP SDK fetches this message automatically on
     `AdMob.requestConsentInfo()` — no app-side message text is needed.

5. **Test on an EEA device** (or use UMP debug geography):
   - In the AdMob console, register your test device ID.
   - OR set the debug geography from JS:
     ```ts
     import { AdMob, AdmobConsentDebugGeography } from '@capacitor-community/admob';
     await AdMob.requestConsentInfo({
       debugGeography: AdmobConsentDebugGeography.EEA,
       testDeviceIdentifiers: ['<your-test-device-id>'],
     });
     ```
   - Verify the consent form renders, the user's choice is persisted, and
     `canRequestAds` reflects the decision before the first rewarded ad.

6. **"Privacy Options" button in Settings** (required by Google's
   EEA consent policy — users must be able to revisit their choice).
   Wired at `src/components/panels/settings-section.tsx:381-405`
   (native only — hidden on web). Calls `resetConsentIfNeeded()` then
   `AdMob.showPrivacyOptionsForm()` to re-show the form.

7. **Verify the ATT prompt fires on the first "Watch Ad" tap**, not on app
   launch. Steps:
   - Fresh install the app on a physical iOS device.
   - Launch the app — verify NO ATT modal appears.
   - Tap "Watch Ad" on the join gate — verify the ATT modal appears
     exactly once, before the rewarded ad.
   - Force-quit and re-launch — verify the ATT modal does NOT re-appear
     (iOS itself suppresses re-prompts; the localStorage flag is the JS
     backstop).

---

## AdMob production IDs

> AUDIT FIX 2026-09-14 (P1-SIWA-ADMOBIDS, Part B, audit risk #12). The native
> manifests ship Google's well-known TEST AdMob App IDs. Shipping a release
> build with these IDs + `NEXT_PUBLIC_ADMOB_ENABLED=true` causes AdMob to
> refuse real ad serving ("no fill" on every rewarded-ad request) and is a
> Play Store policy violation. This section documents the env-driven ID
> injection pipeline that replaces the test IDs before a release build.

### Manifest App IDs (PLACEHOLDER — replace before release)

| Platform | File | Entry | Current value |
|---|---|---|---|
| iOS | `ios/App/App/Info.plist` (line ~71-72) | `<key>GADApplicationIdentifier</key><string>…</string>` | `ca-app-pub-1234567890123456789~9876543210` (PLACEHOLDER) |
| Android | `android/app/src/main/AndroidManifest.xml` (line ~48-49) | `<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="…" />` | `ca-app-pub-1234567890123456789~8765432109` (PLACEHOLDER) |

These manifest values are PLACEHOLDERS — neither Google's official test
App IDs (`ca-app-pub-3940256099942544~1458002511` iOS / `~3347511713`
Android, documented at https://developers.google.com/admob/android/test)
nor real production IDs. AdMob will refuse to serve real ads against the
placeholder — it is neither a dev-friendly always-fill test ID nor a
valid production ID. Replace via the env vars before a release build
(see "Production IDs" below).

> **Latent guard bug:** `scripts/mobile-preflight.sh` LAUNCH-13 greps
> for the official Google test IDs (`ca-app-pub-3940256099942544~1458002511`
> / `~3347511713`) and silently PASSES on the current placeholders — the
> guard is effectively disabled. Either restore the official test IDs in
> the manifests OR update the preflight to also refuse the placeholder
> pattern (`ca-app-pub-1234567890123456789~…`).

### Production IDs (env-driven — REQUIRED before a release build with ads)

| Env var | Used by | Where it lands |
|---|---|---|
| `NEXT_PUBLIC_ADMOB_APP_ID_IOS` | `scripts/inject-admob-ids.mjs` → patches `ios/App/App/Info.plist` `GADApplicationIdentifier` before `cap sync ios` | `ios/App/App/Info.plist` |
| `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` | `scripts/inject-admob-ids.mjs` → patches `android/app/src/main/AndroidManifest.xml` `<meta-data …APPLICATION_ID>` before `cap sync android` | `android/app/src/main/AndroidManifest.xml` |
| `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS` | `src/lib/ads.ts` `rewardedAdUnitId()` — the rewarded ad UNIT ID (uses `/` separator, NOT `~`) passed to `AdMob.prepareRewardVideoAd({ adId })` | runtime JS layer |
| `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID` | same as above, Android | runtime JS layer |
| `NEXT_PUBLIC_ADMOB_ENABLED` | `src/lib/ads.ts` `adsFlagEnabled()` — master switch; if false, no ad UI is rendered | runtime JS layer |

> **App ID vs. Ad UNIT ID — they are different.** An App ID identifies the
> AdMob *app* (uses the `~` separator: `ca-app-pub-XXXXXXXX~YYYYYYYY`). An ad
> UNIT ID identifies a specific ad *placement* inside that app (uses the `/`
> separator: `ca-app-pub-XXXXXXXX/ZZZZZZZZZZ`). The native manifest needs the
> App ID; the JS layer needs the ad unit ID. Don't confuse them.

### What's already wired in code

| Concern | Code |
|---|---|
| Env-driven App ID injection (pre-`cap sync` step) | `scripts/inject-admob-ids.mjs` — patches `ios/App/App/Info.plist` + `android/app/src/main/AndroidManifest.xml` from `NEXT_PUBLIC_ADMOB_APP_ID_*` env vars. Idempotent (no-op if env unset, no-op if already patched). Refuses to patch with test IDs (rejects `ca-app-pub-3940256099942544~…` env values) and validates the `~` separator. |
| Mobile sync pipeline includes the inject step | `package.json` scripts `mobile:sync` / `mobile:sync:ios` / `mobile:sync:all` all run `npm run mobile:admob-inject` BEFORE `npm run mobile:preflight` BEFORE `cap sync`. |
| Preflight rejects release builds with test IDs + ads enabled | `scripts/mobile-preflight.sh` LAUNCH-13 check — exits non-zero if `NEXT_PUBLIC_ADMOB_ENABLED=true` AND the manifests still contain the test App IDs (i.e. the operator forgot to set the env vars before running `mobile:sync`). |
| Loud JS console warning if env missing in production | `src/lib/ads.ts` `ensureInitialized()` — `console.warn` if `process.env.NODE_ENV === 'production'` AND `NEXT_PUBLIC_ADMOB_APP_ID_*` is unset (the native manifest still ships the test ID in that case — surfaces as "no fill" on the rewarded-ad path). |
| Web AdSense path unchanged | `src/lib/web-ads.ts` (Google Ad Placement API) — uses `NEXT_PUBLIC_AFG_CLIENT_ID`, NOT the native App IDs. |

### Native build steps the operator MUST run before shipping

1. **Find your App IDs in the AdMob console** — https://admob.google.com →
   Apps → your app → "App ID". The format is `ca-app-pub-XXXXXXXX~YYYYYYYY`.
   Copy the iOS and Android App IDs separately (they are different per
   platform). DO NOT confuse with the Ad UNIT ID (which uses `/`).
2. **Set the env vars in `.env`** (or in CI's secret store):
   ```
   NEXT_PUBLIC_ADMOB_APP_ID_IOS=ca-app-pub-XXXXXXXX~YYYYYYYY
   NEXT_PUBLIC_ADMOB_APP_ID_ANDROID=ca-app-pub-XXXXXXXX~ZZZZZZZZ
   NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS=ca-app-pub-XXXXXXXX/AAAAAAAAA
   NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID=ca-app-pub-XXXXXXXX/BBBBBBBBB
   NEXT_PUBLIC_ADMOB_ENABLED=true
   ```
3. **Run mobile:sync with the env set** — this runs the inject script
   (patches the manifests) BEFORE the preflight validates them, BEFORE
   `cap sync` copies them into the Xcode / Gradle build:
   ```bash
   CAPACITOR_SERVER_URL=https://www.naagmoney.com \
   NEXT_PUBLIC_ADMOB_APP_ID_IOS=...~... \
   NEXT_PUBLIC_ADMOB_APP_ID_ANDROID=...~... \
   bun run mobile:sync:all
   ```
   Verify the patched manifests before building:
   ```bash
   grep -A1 GADApplicationIdentifier ios/App/App/Info.plist
   grep APPLICATION_ID android/app/src/main/AndroidManifest.xml
   ```
4. **Build in Xcode / Android Studio** — the SDK now reads the production
   App IDs. A release build with these IDs will serve real ads (assuming
   the UMP consent flow + ATT prompt from the section above are also wired).
5. **Revert the manifest changes after the build** (optional, but
   recommended to keep the working tree clean for the next dev cycle):
   ```bash
   git checkout ios/App/App/Info.plist android/app/src/main/AndroidManifest.xml
   ```
   Or just leave them patched if your release branch tracks the production
   IDs intentionally.

### Test-vs-production distinction (one-page summary)

| Build type | `NEXT_PUBLIC_ADMOB_ENABLED` | Env App IDs set? | Manifest after inject | AdMob behavior |
|---|---|---|---|---|
| Dev (sandbox / emulator) | unset / false | no | TEST IDs (Google's `ca-app-pub-3940256099942544~…`) | Serves always-fill test ads (no revenue). |
| Dev with real ads locally | true | yes | production IDs | Serves real ads on your test device only — register the device ID in the AdMob console to avoid invalid-traffic flagging. |
| Release | true | yes (REQUIRED) | production IDs | Serves real ads to all users. UMP consent + ATT prompt must be wired (see above). |
| Release | true | no | TEST IDs (inject was a no-op) | **AdMob refuses to serve real ads ("no fill" on every request). Preflight LAUNCH-13 fails before `cap sync`.** |
| Release | false | (don't care) | (don't care) | No ad UI rendered anywhere. Safe to ship with test IDs in the manifest — the SDK is never initialized. |

### `scripts/inject-admob-ids.mjs` reference

- **Idempotent.** No-op if the env vars are unset (dev keeps the test IDs).
  No-op if the manifest already contains the env value (re-running is safe).
- **Validates the format.** Refuses to patch with values that don't match
  `ca-app-pub-\d+~\d+` (rejects ad UNIT IDs that use `/` by mistake).
- **Refuses test IDs as env values.** If the operator accidentally pastes
  the test ID into the env var, the script refuses to "patch" the manifest
  with the same test ID — surfaces the mistake loudly.
- **Patches in place.** Does NOT regenerate the native files; it surgically
  replaces the `<string>…</string>` value (iOS) or the `android:value="…"`
  attribute (Android) inside the existing XML. The rest of the file
  (formatting, comments, other entries) is preserved.

---

## Native Sign in with Apple button (Apple 4.8)

> AUDIT FIX 2026-09-14 (P1-SIWA-ADMOBIDS, Part A, audit risk #8). Apple
> Guideline 4.8 is *technically* met by the presence of Sign in with Apple
> alongside Google + Facebook, BUT reviewers have rejected apps where the
> iOS Sign in with Apple is wired via the WEB OAuth flow
> (`appleid.apple.com/auth/authorize` redirect) rather than the native
> `ASAuthorizationAppleIDRequest`. The native request shows Apple's
> first-party sheet inside the app — no browser handoff, no `code` exchange,
> no redirect URI. The reviewer RFI for "the native button" is satisfied by
> wiring the `@capacitor-community/apple-sign-in` plugin on iOS.

### What's already wired in code

| Concern | Code |
|---|---|
| JS bridge to `ASAuthorizationAppleIDRequest` (iOS native only) | `src/lib/apple-sign-in.ts` — `nativeSignInWithApple()` calls `SignInWithApple.authorize({ scopes: 'email name', nonce })` from the `@capacitor-community/apple-sign-in` plugin. Returns `{ identityToken, userIdentifier, email?, givenName?, familyName?, authorizationCode? }`. |
| Platform gate (iOS native only; web + Android fall back to web OAuth) | `src/lib/apple-sign-in.ts` `nativeAppleSignInAvailable()` — returns `true` only when `Capacitor.getPlatform() === 'ios' && Capacitor.isNativePlatform() === true`. |
| Auth-gate button handler | `src/components/auth/auth-gate.tsx` `handleAppleLogin()` — calls `nativeSignInWithApple()` on iOS native, falls back to `handleSocialLogin('apple')` (the existing web OAuth flow) on web + Android. UI unchanged (the Apple-logo button is preserved). |
| Backend native-token verification route | `src/app/api/auth/apple/route.ts` `POST` — accepts `{ identityToken, userIdentifier, name? }`, calls `verifyAppleIdToken(identityToken, audience)` (which delegates to `verifyAppleJwsChain` — walks the `x5c` chain to Apple Root CA-G3, verifies the RS256 signature, asserts `iss`/`exp`/`aud`), asserts `payload.sub === userIdentifier`, then issues the session via the shared `handleOAuthLogin('apple', userInfo, …, 'json')`. |
| Shared create/link/login helper (web + native paths share it) | `src/lib/oauth-account.ts` `handleOAuthLogin(provider, userInfo, origin, ip, headers, mode)` — extracted from `src/app/api/auth/social-callback/route.ts` so the native Apple path reuses the same DB-side logic. `mode: 'redirect'` (web OAuth → 302) vs `mode: 'json'` (native → JSON `{ ok, code/error }`). |
| `verifyAppleIdToken` extended to accept an audience override | `src/lib/oauth.ts` — the helper now accepts an optional `audienceOverride` so the native path can pass the Bundle ID (different from the web flow's Services ID). |
| Web OAuth flow preserved (web + Android fallback) | `src/lib/oauth.ts` + `src/app/api/auth/social-login/route.ts` + `src/app/api/auth/social-callback/route.ts` `POST` — unchanged; the Apple web OAuth flow (`form_post` callback to `/api/auth/social-callback`) still works on web + Android. |

### Security model — what the backend verifies

The native Apple identityToken is a JWT signed RS256 by Apple. The backend
(`POST /api/auth/apple`) verifies ALL of the following before issuing a
session — there is no path that trusts a client-asserted payload:

1. **JWT signature** — walked against the `x5c` chain in the JWT header, leaf
   cert signs the JWS, each intermediate signs the next, last must chain to
   (or be) the Apple Root CA-G3 PEM embedded in `src/lib/apple-root.ts`.
2. **Leaf cert time-validity** — Apple rotates signing certs; replaying a
   stale signing cert's token fails this check.
3. **`iss` claim** — must equal `https://appleid.apple.com`.
4. **`exp` claim** — must be in the future.
5. **`aud` claim** — must equal `APPLE_BUNDLE_ID` (the App ID registered
   with the Sign-in-with-Apple capability on the native app). Falls back to
   `APPLE_SERVICES_ID` → `APPLE_CLIENT_ID` → `com.naagmoney.game` to mirror
   `src/lib/apple-sign-in.ts::nativeAppleExpectedAudience` — single source
   of truth, no env drift between client + server.
6. **`sub` claim === `userIdentifier`** — defense in depth. Apple's plugin
   guarantees these are equal; we assert it so a malicious client can't
   mint a fake token for a victim's `sub` and pass its OWN `userIdentifier`
   in the body to fool a naive implementation.

The same crypto path is shared with the web-OAuth ID-token verification
(audit SEC-14) and StoreKit 2 transaction verification
(`src/lib/iap-verifier.ts`) — no duplicated code.

### Native build steps the operator MUST run before shipping

1. **Apple Developer console → App ID capability** —
   https://developer.apple.com → Account → Certificates, Identifiers &
   Profiles → Identifiers → App IDs → select `com.naagmoney.game` →
   Capabilities tab → check "Sign in with Apple" → Save. (The capability
   MUST be on the App ID, NOT the Services ID — the Services ID is for the
   web OAuth flow only.)
2. **Apple Developer console → Services ID (web OAuth flow, kept for web +
   Android fallback)** — if you also want Sign in with Apple on the web/PWA
   (the existing web OAuth flow that's still wired), register a Services ID
   like `web.naagmoney.com` and configure its Return URL to
   `https://www.naagmoney.com/api/auth/social-callback`. Set
   `APPLE_SERVICES_ID` (or the legacy `APPLE_CLIENT_ID` env var) to this
   value. The native path does NOT need the Services ID — only the App ID.
3. **Install the native pod** — at the repo root:
   ```bash
   bun add @capacitor-community/apple-sign-in   # already installed
   bun run mobile:sync:ios   # or: npx cap sync ios
   ```
   The `@capacitor-community/apple-sign-in` plugin's podspec is bundled
   with the package — `cap sync` generates `ios/App/Podfile` and pulls
   the pod automatically. Verify by running `pod install` inside
   `ios/App/` and checking `ios/App/Podfile.lock` contains
   `CapacitorCommunityAppleSignIn`.
4. **Xcode build (iOS)** — open `ios/App/App.xcworkspace` in Xcode, select
   the App target → Signing & Capabilities → confirm "Sign in with Apple"
   appears as a capability (cap sync adds it from the plugin's podspec).
   Build for a real iOS device. The first Sign in with Apple tap should
   show Apple's first-party sheet (NOT a SafariViewController redirect to
   appleid.apple.com) — that's the reviewer-visible signal the native path
   is wired.
5. **Verify the audience env vars** — set in `.env` (or CI secrets):
   ```
   APPLE_BUNDLE_ID=com.naagmoney.game
   APPLE_SERVICES_ID=web.naagmoney.com
   ```
   `APPLE_BUNDLE_ID` is the `aud` claim the native identityToken carries.
   `APPLE_SERVICES_ID` (or the legacy `APPLE_CLIENT_ID` alias) is the
   `aud` claim the WEB OAuth ID token carries. The backend resolves the
   expected audience from these env vars — see
   `src/lib/apple-sign-in.ts::nativeAppleExpectedAudience`.
6. **Verify the native path on a device** — fresh install → AuthGate →
   Apple button → Apple's first-party sheet appears → authorize →
   `POST /api/auth/apple` returns `{ ok: true, code: 'success' }` → the
   auth context refreshes and the player is logged in. No browser
   handoff, no redirect, no `appleid.apple.com` URL.
7. **Verify the web + Android fallback still works** — the same Apple
   button on web + Android should still navigate to
   `appleid.apple.com/auth/authorize` (the web OAuth flow). This path is
   UNCHANGED from the pre-audit behavior; the only change is the iOS
   native branch.

