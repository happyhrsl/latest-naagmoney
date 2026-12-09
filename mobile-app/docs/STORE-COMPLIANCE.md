# STORE-COMPLIANCE.md — NaagMoney native app (com.naagmoney.game)

Console-ready compliance reference for Google Play and the Apple App Store.
Facts below are verified against the codebase on 2026-11-22
(build `nm-native-20261122.6-legal-security-hardening`).
Copy-paste the answers into Play Console → App content and App Store Connect →
App Privacy. Chips are a virtual play currency with NO real-money value —
this is what makes the app a game, not gambling, for both stores.

---

## 1. Apple App Store — requirement status

| Requirement | Status | Where |
|---|---|---|
| App Privacy answers | See section 2 | App Store Connect form |
| Privacy manifest (declared SDK APIs) | DONE | `app.json` → `ios.privacyManifests` (UserDefaults CA92.1, SystemBootTime 35F9.1, DiskSpace E174.1) |
| Collected-data declarations | DONE | `app.json` → `NSPrivacyCollectedDataTypes` (Email, UserID, PurchaseHistory, Gameplay — all linked, AppFunctionality; no tracking flag) |
| ATT prompt BEFORE ads | DONE (this build) | `src/lib/ads.ts` → UMP consent first, then `expo-tracking-transparency` ATT request, then SDK init |
| ATT usage string | DONE | `app.json` → `NSUserTrackingUsageDescription` |
| Sign in with Apple (required because Google login is offered — guideline 4.8) | DONE | `app.json` entitlement `com.apple.developer.applesignin`; native button in `AuthScreen.tsx` |
| Account deletion in-app (guideline 5.1.1(v)) | DONE | `Profile → Delete Account` (`DeleteAccountSection.tsx`) |
| IAP for digital goods (guideline 3.1.1) | COMPLIANT BY DESIGN | Chips are NEVER purchasable with real money in the app — they are earned by playing. The only real-money products are the 6 ad-free Time Passes, sold via StoreKit 2 (`react-native-iap`, `STORE_NATIVE_ENABLED=1` in production). No Stripe/web-checkout redirect exists in the app (`grep` for stripe/checkout/buyChips = zero hits). |
| `ITSAppUsesNonExemptEncryption` | DONE | `false` in `app.json` (standard HTTPS only → France declaration not needed) |
| Export compliance | Standard HTTPS exempt | same key |
| Minimum iOS | 16.4 | `app.json` → expo-build-properties |

### Apple App Privacy — exact answers
- **Data Not Collected for Tracking**: set **"Data Not Used to Track You"** unless
  AdMob personalized ads are enabled with ATT granted — then Advertising ID is
  "Used to Track You" (matches the ATT string). Default-safe answer: Email,
  User ID, Purchase History, Gameplay → **App Functionality**, linked to identity,
  NOT tracked. Advertising ID → **Advertising**, only if personalized ads ship.
- **Third-party SDKs**: Google Mobile Ads (AdMob), StoreKit 2 / Play Billing,
  Sentry ONLY if `EXPO_PUBLIC_SENTRY_DSN` is set (currently empty → no crash
  data leaves the device; if enabled later, disclose Crash Data → Diagnostics).

## 2. Google Play — requirement status

| Requirement | Status | Where |
|---|---|---|
| Data Safety form | See answers below | Play Console → App content |
| Target API level | DONE | targetSdk 35 (Android 15) via expo-build-properties |
| Runtime permissions minimal | DONE | INTERNET, VIBRATE, BILLING, AD_ID only |
| Content rating (IARC) | Fill questionnaire: NO real gambling (virtual chips, no withdrawal, no cash-out, no purchases of chips) → expected rating Everyone/Teen (simulated gambling questions must be answered NO — chips have no monetary value and cannot be exchanged) | Play Console |
| Financial features declaration | Declare In-App purchases (Time Passes via Play Billing). NOT a loan/finance app. | Play Console → Financial features |
| Ads declaration | Contains ads (rewarded, pre-join gate only — never mid-gameplay) | Play Console → App content → Ads |
| Account deletion URL | The website `naagmoney.com` profile page + in-app self-service both exist; provide the web URL in the Data Safety form | Play Console → Data Safety |
| Privacy policy URL | `https://www.naagmoney.com/privacy` (live site page) | Play Console + store listing |
| App signing | Google Play App Signing (default with AAB) | Release setup |

### Play Data Safety — exact answers
- **Does your app collect or share user data?** Yes.
- Email address — collected (account registration/login), linked, App functionality.
- User IDs (player tag) — collected, linked, App functionality.
- Purchase history — collected (Play Billing tokens for Time Pass verification), linked, App functionality.
- App activity / App interactions — collected (match results, scores, leaderboards, clans), linked, App functionality.
- Advertising ID (GAID) — collected ONLY when watching a rewarded ad (AdMob SSV); used for ads; set "Collected", purpose Advertising, NOT shared.
- Crash logs / diagnostics — ONLY if `EXPO_PUBLIC_SENTRY_DSN` is set (currently empty → answer No).
- **All data transmitted over TLS; no data sold; no data shared with third parties except Google's ad SDK acting as a service provider.**

## 3. Both stores — listing prerequisites (operator actions)

1. Real AdMob IDs — `app.json` androidAppId/iosAppId are Google's TEST ids and
   `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID/_IOS` are empty (app falls back to
   Google's TEST rewarded unit). Create real units in AdMob and set them in
   `eas.json` production env before submitting. Shipping with test ids = zero
   revenue and is against AdMob policy for published apps.
2. Create the 6 Time Pass products in App Store Connect + Play Console with the
   exact product IDs from `src/lib/pass-catalog.ts`.
3. EAS project — `extra.eas.projectId` is a placeholder; run `eas init`.
4. Store listings: screenshots (phone + tablet if applicable), description,
   keywords, support email naagmoney@support.com, marketing URL naagmoney.com.
5. Age rating questionnaires: answer simulated-gambling questions NO (chips
   cannot be bought, withdrawn or exchanged for anything of value).
6. UGC: leaderboards/clans exist → both stores require abuse-reporting + block
   features. The web app provides admin moderation (AdminPanel); verify the
   in-app report/block surfaces match the site before submission (store review
   sometimes asks for UGC policy link — the site's /fair-play page covers it).
