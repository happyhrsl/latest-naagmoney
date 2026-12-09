# App Review Notes — NaagMoney

> Letter for **Apple App Store** and **Google Play** reviewers. Read top-to-bottom
> before testing the build. Contacts and source-file references are inline so the
> reviewer can verify any claim against the source tree.
>
> App: **NaagMoney** (`com.naagmoney.game`)
> Operator: **NaagMoney** — support@naagmoney.com
> Last updated: September 26, 2026

---

## 1. App summary

NaagMoney is a **real-time multiplayer snake battle arena** in the spirit of
slither.io, wrapped in a seasonal championship structure. Players steer a
snake in a circular PvP arena, harvest food orbs and the **star-chips**
dropped by eliminated opponents, grow longer, and **extract** to bank their
haul before a bigger snake cuts them off. The banked chips feed a global
championship leaderboard that resets every January 1.

Surrounding the core loop:

- **30 arena tiers** scaling the buy-in from 10 chips to 1,000,000,000 chips.
  Each online arena runs 500 live snakes — real players slot in top of an AI
  population that respawns to keep the floor full (1:1 bot eviction at cap).
- **3 free offline practice tiers** (no chip cost, no ad gate) with up to 500
  device-scaled bots each — score-only, never touches the chip economy.
- **Championships, season pass, cosmetics, custom skins, hall of fame, clans,
  clip sharing** — full meta-game.
- **Ad-free Time Passes** (1 day → 1 year) are the only real-money purchases.
- **No real-money chips anywhere**. Chips are earned through gameplay and
  free rewarded ads only.

The app is a hybrid: a native **Capacitor 8** shell (iOS / Android) wrapping a
**Next.js 16** server-rendered web app, plus a plain-browser PWA build. The
native shell exists so the app can use **Sign in with Apple**, **StoreKit 2 /
Play Billing**, **AdMob** rewarded ads, and native **Haptics** — none of which
are available to a plain website.

---

## 2. Why this is NOT just a website wrapper (Apple 4.3 / 4.7)

The native bundle ships a **standalone branded shell** from `webDir: 'public'`
(see `capacitor.config.ts`):
- `public/offline.html` — a rich branded offline page (snake wordmark, status
  pill, "what is NaagMoney" summary, how-to-play preview, retry button). The
  WebView boots from local device storage and falls back to this page when
  `server.url` is unreachable, so the app is **never a blank WebView**.
- PWA manifest, service worker (`public/sw.js`), icon set, splash.

Beyond the shell, the app integrates these **native platform features**
(no third-party WebView-only API can do these on iOS):

| Capability | Source of truth | Notes |
|---|---|---|
| **Sign in with Apple** | `src/lib/apple-sign-in.ts` (native iOS via `@capacitor-community/apple-sign-in` plugin → wraps `ASAuthorizationAppleIDRequest`) + `src/lib/oauth.ts` (web OAuth flow for web/Android fallback); button in `src/components/auth/auth-gate.tsx` next to Google + Facebook | **iOS native** uses the native `ASAuthorizationAppleIDRequest` sheet (Apple's first-party UI, no browser handoff). The plugin returns `{ identityToken, user, email?, givenName?, familyName? }`; the app POSTs the identityToken + userIdentifier to `/api/auth/apple` which verifies the RS256 JWT (x5c chain → Apple Root CA-G3, `iss`/`exp`/`aud` claims, `sub === userIdentifier`) before issuing a session. **Web + Android** fall back to the existing OAuth web flow (`appleid.apple.com/auth/authorize` → `/api/auth/social-callback`). See `STORE-COMPLIANCE.md` → "Native Sign in with Apple button". |
| **StoreKit 2 / Google Play Billing** for IAP | `src/lib/iap.ts` + `cordova-plugin-purchase` v13 | **Time Passes ONLY** — no real-money chips. Server-authoritative: `/api/store/verify-pass` re-verifies the JWS / purchase token with Apple/Google before crediting; `PassOrder.storeOrderId` is UNIQUE so a replayed receipt can never double-credit. |
| **AdMob** rewarded + interstitial ads | `src/lib/ads.ts` via `@capacitor-community/admob` ^8.1.0 | Server-side-verification flow: AdMob calls Google's SSV endpoint → `/api/ads/ssv` validates the signature + one-time nonce → only then are chips credited. The client can never mint chips. |
| **Google UMP consent** (EEA / UK / CH) | `src/lib/native-consent.ts` (`requestConsentIfNeeded()` wraps `AdMob.requestConsentInfo` + `AdMob.showConsentForm`) | Runs BEFORE `AdMob.initialize()` (see `src/lib/ads.ts ensureInitialized()`). The UMP SDK is pulled in automatically by the AdMob podspec (`GoogleUserMessagingPlatform ~> 3.1`). |
| **Apple ATT (App Tracking Transparency)** | `src/lib/att.ts` (`requestAttIfNeeded()` wraps `AdMob.requestTrackingAuthorization()`) | Fired **on demand** from the first "Watch Ad" tap in `src/components/modals/join-gate-modal.tsx` — NOT at app launch. Apple's "premature ATT" pattern is avoided. `AppDelegate.swift` does not call ATT anymore. |
| **Native Haptics** | `src/lib/haptics.ts` via `@capacitor/haptics` | iOS `UIFeedbackGenerator` / Android Vibrator. Gated by a Settings toggle. |
| **Audio (Web Audio API)** | `src/lib/audio.ts` | Procedural SFX synthesized with oscillators; the `AudioContext` is created lazily on first user gesture and resumed if suspended (autoplay-policy safe). |
| **Push notifications** | Not wired in this release | `@capacitor/push-notifications` is **not** a dependency and no push code path exists in `src/lib`. Push is on the roadmap but omitted from the v1 submission to keep the privacy footprint minimal. |
| **Capacitor native shell** | `capacitor.config.ts`, `ios/App/`, `android/` | Wraps a Next.js 16 app — gives the WebView access to the native bridges above. |

These integrations give the app functionality that no plain website can
replicate on iOS (StoreKit, native ATT, native haptics) — the app is not a
reskinned website, it is a native client to a server-authoritative game.

---

## 3. What works offline

When the device has no network or the live matchmaking server is unreachable,
the app shows the **bundled branded offline page** (served from device storage
via `capacitor.config.ts` → `errorPath: 'offline.html'`):

- **Snake wordmark** + "Championship Multiplayer" subtitle in NaagMoney's
  gold + emerald theme (`#0a0a0f` background, gold-to-emerald gradient title).
- **Status pill**: "You're offline · Reconnect to continue" with a pulsing red
  dot.
- **Headline**: "Live matchmaking needs an active connection. Your banked
  chips are safe — reconnect to slide back into the arena."
- **Retry button** — probes the live origin and reloads. Also auto-fires when
  the device regains connectivity (the `online` event is wired).
- **"What is NaagMoney?"** card — a 4-sentence summary of the game loop
  (buy-in, harvest, extract, 30 tiers, 500 snakes/arena).
- **"How to Play" preview card** — 5 bullets on controls + objective
  (steer, boost, extract, objective, lethal boundary). A pointer to the
  in-game Rules panel for the full 22-section ruleset.
- **Footer**: banked chips are stored server-side and unaffected; support email.

Source files: `public/offline.html` (the bundled Capacitor fallback) and
`src/app/offline/page.tsx` (the Next.js `/offline` route, used by the web
service worker's navigation-fallback chain in `public/sw.js`). Both pages
render the same branded content so the experience is consistent across
native bundle, service-worker cache, and live server.

**Login/register cannot work offline** (no backend) — that is by design: real
auth + chip economy require the server-authoritative backend. The offline
page does not fake a login form; it gives the app meaningful standalone
value (branding + how-to-play) instead of being a blank shell.

---

## 4. Test account

A dedicated reviewer test account is provisioned on the dev / staging DB:

```
Email:    test-bot@naagmoney.local
Password: TestBot2026!
```

> ⚠️ This account is **seeded into the dev database only** (see
> `tests/integration/_helpers.ts → ensureTestPlayer()`). If the build under
> review is pointed at production, the account will not exist — in that case
> the reviewer can **self-register at `/register`** (registration is open and
> free; no email verification is required to enter the dashboard for review
> purposes). An age-gate (13+ checkbox) + Terms/Privacy acceptance checkbox
> is required at signup (`src/components/auth/age-gate.tsx`).

If the reviewer needs chips to test a paid arena, they can:
1. Tap **Watch Ad** on the join gate — a rewarded ad (mock in dev / real
   AdMob in release) credits chips via SSV.
2. Use the daily-rewards + hourly-rewards panels (free chip grants).
3. Or play the **free offline practice tiers** (no buy-in).

---

## 5. How to access each feature (walkthrough)

1. **Launch** — the app boots from the bundled shell, then hydrates to the live
   server. If offline, the branded offline page (section 3) appears.
2. **Register / login** — tap **Sign Up** (or **Log In**). Email + password,
   or Sign in with Apple / Google / Facebook. The **age-gate** (13+ checkbox
   + Terms/Privacy acceptance) is enforced on the register form.
3. **Dashboard** — after login the dashboard appears. Tap the **Play Endless
   Arenas** CTA to open the arena selector.
4. **Ad gate** (online play only) — pick a tier → the **join gate modal**
   appears. Tap **Watch Ad**. This is where:
   - the iOS **ATT prompt** fires (first time only — Apple's "premature ATT"
     pattern is avoided);
   - the Google **UMP consent form** renders (EEA / UK / CH only, first time
     only);
   - then the rewarded ad plays.
   - Ad-Free Pass holders and Jade Corridor Virtual Ticket holders skip the
     gate entirely.
5. **Arena** — once the ad completes (or is skipped by a pass), you're
   dropped into the live arena. **Drag to steer** (or move the cursor / WASD
   on desktop). **Boost** with the on-screen Boost button (bottom-left), a
   second finger anywhere on the canvas, or Space / left-click. Boost burns
   mass and drops food orbs.
6. **Extract** — hold the **EXTRACT** button (bottom-left, above Boost), or
   E / right-click, for 3 seconds. A white-to-green ring around your head
   fills. Steering resets the ring. On extraction, the carried chips (minus
   the 35% commission if 4+ real players are in the arena; 0% otherwise)
   are banked.
7. **Review purchases / IAP** — open the **Ad-Free** panel from the dashboard.
   The 6 Time Pass products are listed; tapping one fires the native
   StoreKit 2 / Play Billing sheet. Verify the purchase at
   `/api/store/verify-pass` and restore at `/api/store/restore` (Apple 3.1.1
   restore requirement).
8. **Settings** — profile, security (PIN change), cosmetics, clan, leaderboard,
   hall of fame, season pass, clips, and the full 22-section Rules panel
   are all reachable from the bottom tab bar.

---

## 6. IAP / No-real-money note

- **Chips and Virtual Tickets have zero monetary value** — explicitly stated in
  `/terms` § 2 and `/privacy`. They **cannot** be redeemed, exchanged, or
  cash-settled for real-world fiat currency. There is no cashout, withdrawal,
  or real-money redemption path anywhere in the codebase.
- **Time Passes are the ONLY real-money purchases** — sold exclusively via
  the native IAP flow (`StoreKit 2` on iOS, `Google Play Billing` on Android)
  through `cordova-plugin-purchase` v13. The web/PWA build shows "Buy in the
  mobile app" instead of a paywall (Apple 3.1.1 / Play Payments policy).
- **Server-authoritative verification** — `/api/store/verify-pass` re-checks
  the JWS (iOS) or purchase token (Android) with Apple/Google before any
  entitlement is credited. `PassOrder.storeOrderId` is UNIQUE → replayed
  receipts cannot double-credit. Unfinished transactions auto-reconcile on
  the next app start.
- **Restore purchases** — `/api/store/restore` satisfies Apple 3.1.1's
  restore requirement for non-consumables.
- **No loot-box or randomized virtual-item mechanism exists in the game.** The
  Lucky Spin (the only prior randomized draw) was removed entirely for Apple
  3.1.1 + Play loot-box compliance — there is no paid or free randomized
  draw in the app.

---

## 7. Privacy + compliance pointers

| Concern | Where |
|---|---|
| **Sign in with Apple present** (Apple 4.8) | `src/lib/oauth.ts` (apple provider) + `src/components/auth/auth-gate.tsx` — equal option next to Google/Facebook. |
| **Age gate enforced** (Apple 4.8 / GDPR Art. 8 / Play Families) | `src/components/auth/age-gate.tsx` — 13+ checkbox + Terms/Privacy acceptance required on RegisterForm and GuestPlaySection. |
| **Apple ATT prompt** (Apple 5.1.1) | `src/lib/att.ts` + `src/components/modals/join-gate-modal.tsx` — fired on the first "Watch Ad" tap, NOT at launch. `ios/App/App/AppDelegate.swift` no longer calls ATT. |
| **Google UMP consent** (EEA / UK / CH AdMob) | `src/lib/native-consent.ts` — `requestConsentInfo` + `showConsentForm` run BEFORE `AdMob.initialize()`. The podspec pulls in `GoogleUserMessagingPlatform ~> 3.1` automatically. |
| **iOS PrivacyInfo.xcprivacy** | `ios/App/App/PrivacyInfo.xcprivacy` — `NSPrivacyTracking = true`, IDFA declared for Third-Party Advertising, tracking + privacy domains listed, User Defaults + File Timestamp API reasons present. |
| **Android Data Safety form** | `STORE-COMPLIANCE.md` — Email, UserID, DeviceID (IDFA for ads), PurchaseHistory, ProductInteraction, CrashData. |
| **Privacy Policy URL** | `https://www.naagmoney.com/privacy` (or whatever domain is configured) — `src/app/privacy/page.tsx`. Must be live before submission (App Store Connect HEAD-checks the URL). |
| **Terms of Service URL** | `https://www.naagmoney.com/terms` — `src/app/terms/page.tsx`. |
| **No loot-box / randomized draw** (Apple 3.1.1 / Play loot-box guidance) | N/A — the Lucky Spin was removed; no randomized virtual-item mechanism exists in the app. |
| **Account deletion** (Apple 5.1.2 / GDPR Art. 17) | Profile → Delete Account; also by email to support@naagmoney.com. |
| **Restore purchases** (Apple 3.1.1) | `/api/store/restore`. |

---

## 8. Operator notes — confirm BEFORE submission

These are runtime / build-time steps that **cannot be verified from source
alone**; the operator must confirm them before opening an App Review or Play
review ticket.

### A. Production AdMob App IDs + ad unit IDs

The repo currently ships **PLACEHOLDER** AdMob App IDs (not Google's official
test IDs) as a dev fallback:

- `ios/App/App/Info.plist` (lines ~71–72): `GADApplicationIdentifier` is
  `ca-app-pub-1234567890123456789~9876543210` — a non-functional placeholder
  string. Replaced at `mobile:sync` time by `scripts/inject-admob-ids.mjs`
  with `NEXT_PUBLIC_ADMOB_APP_ID_IOS`.
- `android/app/src/main/AndroidManifest.xml` (lines ~48–49):
  `ca-app-pub-1234567890123456789~8765432109` — same kind of placeholder.
  Replaced by `scripts/inject-admob-ids.mjs` with
  `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID`.
- Rewarded ad unit IDs must be set via env:
  `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_IOS` and
  `NEXT_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID` (see `.env.example`).
- Master switch: `NEXT_PUBLIC_ADMOB_ENABLED=true`. With the flag off, no ad
  UI renders anywhere (a "watch ad" button that shows no ad is a Play Store
  policy violation).
- ⚠️ `scripts/mobile-preflight.sh` LAUNCH-13 greps for Google's OFFICIAL
  test App IDs (`ca-app-pub-3940256099942544~…`). Because the manifests
  ship the placeholder strings above (not the official test IDs), the
  preflight **silently passes** on a default checkout — the guard is
  effectively disabled. The operator MUST set `NEXT_PUBLIC_ADMOB_APP_ID_IOS`
  + `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` (real AdMob console App IDs) and run
  `bun run mobile:sync` to inject real IDs via `inject-admob-ids.mjs` before
  a release build with `NEXT_PUBLIC_ADMOB_ENABLED=true`.
- See `STORE-COMPLIANCE.md` → "AdMob production IDs" for the full test-vs-prod
  matrix.

### A2. Native Sign in with Apple capability (Apple 4.8) — iOS only

Apple Guideline 4.8 reviewers have rejected apps where Sign in with Apple on
iOS is wired via the WEB OAuth flow. The code is wired (see the integrations
table in §2 above) — the operator MUST do these console + build steps:

1. **Apple Developer console → App ID capability**: https://developer.apple.com →
   Account → Certificates, Identifiers & Profiles → Identifiers → App IDs →
   `com.naagmoney.game` → Capabilities → check **"Sign in with Apple"** → Save.
   (Must be on the **App ID**, NOT the Services ID — the Services ID is for
   the web OAuth flow only.)
2. **Install the native pod**: `bun run mobile:sync:ios` (the
   `@capacitor-community/apple-sign-in` plugin's podspec is bundled with the
   npm package; `cap sync` pulls the pod into `ios/App/Podfile`). Verify by
   running `pod install` inside `ios/App/` and checking
   `ios/App/Podfile.lock` contains `CapacitorCommunityAppleSignIn`.
3. **Xcode capability**: open `ios/App/App.xcworkspace` → App target →
   Signing & Capabilities → confirm **"Sign in with Apple"** appears (cap
   sync adds it from the plugin's podspec).
4. **Audience env vars**: set in `.env` —
   `APPLE_BUNDLE_ID=com.naagmoney.game` (the `aud` claim the native
   identityToken carries). For the web/Android OAuth fallback, also
   register a Services ID like `web.naagmoney.com` and set
   `APPLE_SERVICES_ID` (or the legacy `APPLE_CLIENT_ID`) to that value.
5. **Device test**: fresh install → AuthGate → Apple button → Apple's
   first-party sheet appears (NOT a SafariViewController to
   `appleid.apple.com`) → authorize → `POST /api/auth/apple` returns
   `{ ok: true, code: 'success' }` → player logged in.
6. See `STORE-COMPLIANCE.md` → "Native Sign in with Apple button" for the
   full security model (x5c chain → Apple Root CA-G3, `iss`/`exp`/`aud`/`sub`
   claims, defense-in-depth `sub === userIdentifier` assertion).

### B. Google UMP GDPR message in the AdMob console

Configure the GDPR message in the AdMob/AdSense console before any EEA
user can be served an ad:

- AdMob → Privacy & messaging → GDPR → create a GDPR message for the iOS
  + Android app IDs from step A.
- Set the ad provider list, the legal basis options (Consent / Legitimate
  interest), and the destination URLs (privacy policy URL from section 7).
- The UMP SDK fetches this message automatically on
  `AdMob.requestConsentInfo()` — no app-side message text is needed.

### C. EU representative contact (GDPR Art. 27)

The Privacy Policy is **GDPR/CCPA/COPPA-expanded**
(`src/app/privacy/page.tsx`, 17 sections — including §11 EU Representative
(GDPR Art. 27) + §6 Legal Basis + §8 International Transfers + §10 Rights
Catalogue + §13 Cookie Policy + §14 Children's Privacy), landed in the
P1-LEGAL-TEXT batch. The EU representative contact is still a bracketed
placeholder. The operator must fill the 8 bracketed placeholders before
submission (hosting region, EU representative contact, jurisdiction,
arbitration seat, support email, deployed `/privacy` + `/terms` URLs,
etc.) in `src/app/privacy/page.tsx` + `src/app/terms/page.tsx`.

### D. Governing-law + jurisdiction clause in Terms

Terms §9 "Governing Law & Dispute Resolution" is **already implemented** at
`src/app/terms/page.tsx:177-284` (Governing Law + Jurisdiction/Courts +
Informal Dispute Resolution + Arbitration + Class-Action Waiver +
Severability + Limitation Period), landed in the P1-LEGAL-TEXT batch.
The operator must verify the 8 bracketed placeholders in §9 + §10 are
filled before submission (hosting region, EU representative, jurisdiction,
arbitration seat, support email, deployed URLs, etc.).

### E. Static-export build step (full 4.3/4.7 compliance)

The current Next.js config is `output: 'standalone'` (`next.config.ts`) —
this is required for the live server to host the `/api/*` routes and the
real-time game socket. A **static export** (`output: 'export'`) would break
those routes. The shipped native bundle therefore relies on the **bundled
branded offline page** (`public/offline.html`, served via
`capacitor.config.ts → errorPath: 'offline.html'`) for offline value, which
satisfies Apple 4.3/4.7's "the app does something meaningful offline" bar
(see section 3).

**Optional future enhancement** (not required for v1 submission but
strengthening): ship a Next.js static export of the read-only marketing +
rules + offline page alongside the standalone server build, and merge it
into `public/` so the native bundle carries a fuller read-only shell.
Build step (run on a clean checkout, output not committed):

```bash
# 1) Temporary export of read-only routes only (NOT the full app — the
#    /api/* routes and the game socket cannot be statically exported).
#    Configure next.config.ts export-output ignores for /api, /admin, etc.,
#    then:
NEXT_PUBLIC_STATIC_EXPORT=1 npx next build   # writes ./out
# 2) Merge the exported shell into public/ so cap sync bundles it:
rsync -av --delete --exclude='offline.html' --exclude='sw.js' \
  ./out/ ./public/static-shell/
# 3) Rebuild the native bundle:
CAPACITOR_SERVER_URL=https://www.naagmoney.com npx cap sync
```

This is **not** required for the v1 submission — the bundled branded
`offline.html` already gives the app meaningful offline value. The static
export is on the roadmap as a defense-in-depth for any 4.3/4.7 RFI Apple
may send after first review.

### F. Native pod / Gradle sync + replace test IDs

Before opening Xcode / Android Studio for a release build:

```bash
bun run mobile:sync:all    # scripts/mobile-preflight.sh + cap sync (iOS + Android)
```

This generates `ios/App/Podfile` + `Podfile.lock` and pulls in
`GoogleUserMessagingPlatform ~> 3.1`, `Google-Mobile-Ads-SDK 13.6.0`, and
the Capacitor plugin registry. Verify `Podfile.lock` contains
`GoogleUserMessagingPlatform` (UMP) before submitting — without it, AdMob
will not serve personalized ads in EEA.

### G. Privacy Policy + Terms URLs must be live 24/7

App Store Connect HEAD-checks the Privacy Policy URL before allowing
submission. Confirm `https://<your-domain>/privacy` and
`https://<your-domain>/terms` return 200 from an external network BEFORE
opening the review ticket.

### H. Privacy Options button in Settings (Google EEA consent policy)

Google's EEA consent policy requires users to be able to revisit their UMP
choice. The **Privacy Options button is already wired** in Settings →
Legal & Data card at `src/components/panels/settings-section.tsx:381-405`
(calls `resetConsentIfNeeded()` then `AdMob.showPrivacyOptionsForm()`,
gated on `isNative` and hidden on web — landed in commit `04ad5fea`,
P2-CRYPTO-PRIVACY-OPTIONS). The operator must verify on a real EEA device
that it opens Google's UMP privacy-options modal.

---

**Bottom line for the reviewer:** The app is a native iOS / Android client
to a server-authoritative multiplayer game. It is NOT a website wrapper —
it integrates Sign in with Apple, StoreKit 2 / Play Billing, AdMob (with
UMP + on-demand ATT), native Haptics, and Web Audio, none of which a plain
website can do on iOS. The native bundle ships a branded offline page so
the app is never a blank shell. Chips have zero monetary value; only Time
Passes are sold via native IAP. No loot-box or randomized virtual-item
mechanism exists in the game. The age gate, privacy policy, and terms are wired. The remaining items in
section 8 are operator-side runtime / build / legal confirmations.

For any reviewer RFI, contact **support@naagmoney.com** with the question
and a pointer to the source file in question.
