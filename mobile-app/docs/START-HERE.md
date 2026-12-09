# START HERE — Launching your NaagMoney apps (non-technical guide)

Welcome! Your native iOS and Android apps are BUILT and sitting in this repo.
This guide is written for you specifically — no coding knowledge assumed.
Follow the steps in order. Each step tells you exactly what to click.

---

## What you already have (done for you)

- **github.com/happyhrsl/naagmoney-native** — the complete native app source
  (React Native + Expo). TypeScript checks pass, iOS bundle compiles.
- Your **existing website + game servers are untouched** — the app connects to
  naagmoney.com exactly like the PWA does, same accounts, same arenas, same chips.
- App identity is ready: **NaagMoney**, package/app ID **com.naagmoney.game**,
  gold serpent icon generated, sound effects generated, all 30+3 arenas wired.

---

## STEP 0 — Play it on your phone in 10 minutes (free, nothing to buy)

You need: any computer (Windows/Mac/Linux) + your phone + same Wi-Fi.

1. On the computer, install Node.js: https://nodejs.org → download the "LTS"
   version → run the installer → keep clicking Next.
2. Open the "Terminal" (Mac) or "PowerShell" (Windows) and paste these 4 lines,
   pressing Enter after each:
   ```
   git clone https://github.com/happyhrsl/naagmoney-native.git
   cd naagmoney-native
   npm install
   npx expo start
   ```
   (The first run downloads for a few minutes — normal.)
3. Install **Expo Go** on your phone (Play Store / App Store — free).
4. A QR code appears in the terminal. Scan it:
   - Android: open Expo Go → "Scan QR code"
   - iPhone: open the Camera app and point it at the QR
5. The NaagMoney app opens on your phone. Log in with your existing account —
   your chips, skins and clan are all there.

> Any errors in the terminal? Screenshot it and send it to your AI assistant.

## STEP 1 — Make the real installable Android app (APK)

You need: a free Expo account.

1. Create an account at https://expo.dev (Sign Up — free).
2. In your terminal (inside the naagmoney-native folder):
   ```
   npm install -g eas-cli
   eas login          (enter your Expo email + password)
   eas init           (press Enter if it asks anything)
   eas build -p android --profile preview
   ```
3. Wait ~15 minutes. The terminal shows a link — open it to watch the build.
4. When it finishes, download the APK from that page, open it on your Android
   phone, allow "install from this source" when asked. Done — real app, real
   icon, on your home screen.

## STEP 2 — Apple Developer account (needed before anything iPhone)

1. Go to https://developer.apple.com/programs → Enroll.
2. Sign in with your Apple ID, choose "Individual", pay $99/year.
3. Apple verifies you (usually 1-2 days). You can continue Step 3 meanwhile.

## STEP 3 — Turn on the money (AdMob ads + in-app purchases)

### 3a. AdMob (ad revenue)
1. Go to https://apps.admob.com → Apps → Add app (make TWO: one Android, one iOS).
2. For each app: Ad units → Add ad unit → choose **Rewarded**.
3. You now have 3 IDs per app: an "App ID" (looks like ca-app-pub-XXXX~YYYY) and
   a "Rewarded unit ID" (ca-app-pub-XXXX/YYYY).
4. Put them in the project (ask your AI assistant if unsure — takes 2 minutes):
   - App IDs → `app.json` → the `react-native-google-mobile-ads` section.
   - Rewarded unit IDs → `eas.json` → `build.production.env` →
     `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID` and `..._IOS`.

### 3b. In-app purchases (the 6 Time Passes)
1. Google Play Console → Monetize → Products → In-app products → create 6 products
   with these EXACT ids and prices:
   - venom.pass.5d ($1.19) · venom.pass.15d ($2.99) · venom.pass.30d ($5.99)
   - venom.pass.3m ($11.99) · venom.pass.6m ($19.99) · venom.pass.1y ($34.99)
2. App Store Connect → your app → In-App Purchases → create the same 6
   (non-consumable is WRONG — choose **Consumable**).
3. In `eas.json` → `build.production.env` set `EXPO_PUBLIC_STORE_NATIVE_ENABLED=1`.

> The server already verifies every purchase (same endpoint the PWA uses) —
> nothing to change on the website.

## STEP 4 — Google Play Store submission

1. Create a Play Console account: https://play.google.com/console ($25 one-time).
2. Create app → name "NaagMoney" → the console asks for privacy policy etc.
   → reuse the pages already live on naagmoney.com/privacy and /terms.
3. In your terminal:
   ```
   eas build -p android --profile production
   eas submit -p android --latest
   ```
4. In Play Console: upload the Data Safety answers from your website repo file
   `venom-arena-client/STORE-COMPLIANCE.md` (the answers are written there).
5. Submit for review (usually 1-3 days).

## STEP 5 — Apple App Store submission

1. In your terminal:
   ```
   eas build -p ios --profile production
   eas submit -p ios --latest
   ```
2. At appstoreconnect.apple.com → My Apps → your app → fill:
   - Review notes: copy from `venom-arena-client/APP-REVIEW-NOTES.md`
   - Sign in with Apple is already native; ATT prompt appears only when a
     player taps "Watch Ad" (this is deliberate — Apple requires it).
3. Submit for review (usually 1-2 days).

---

## Money & timing summary

| Thing | Cost | When |
|---|---|---|
| Test on your phone (Expo Go) | Free | Today (Step 0) |
| Android APK testing | Free | Step 1 |
| Apple Developer Program | $99/year | Step 2 (blocks iOS release only) |
| Google Play Console | $25 once | Step 4 |
| AdMob account | Free | Step 3a |
| IAP products | Free to create | Step 3b |

## Quick troubleshooting

- **"command not found"** → Node.js not installed or terminal closed; reopen terminal.
- **QR scan shows nothing** → phone and computer must be on the SAME Wi-Fi.
- **eas build fails** → open the build page link, screenshot the red error, send it
  to your AI assistant — it is almost always a missing ID from Step 3.
- **AdMob "no fill"** → you are using TEST ad unit IDs in a release build.
- **Purchases not crediting** → check product IDs match EXACTLY (venom.pass.5d…).

## Security reminders

- The GitHub token you shared expires by itself in 30 days — after launch, go to
  github.com/settings/tokens and delete it.
- Never put real AdMob/Stripe keys in chat; keep them in `eas.json` secrets or
  your own notes.

## What the app does NOT have yet (by design, nothing hidden)

- Google/Facebook in-app sign-in needs a tiny server patch — full instructions in
  `docs/SERVER-PATCH-OAUTH.md`. (Apple / email / guest logins already work.)
- Push notifications — planned future work (same as your architecture doc).
- The web's fully-offline local bot practice — the app uses the server's practice
  arenas instead (needs internet, like the PWA does for multiplayer).
