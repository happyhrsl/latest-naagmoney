# NaagMoney — Release Checklist (the "do it later" handoff)

Everything buildable in the sandbox is done and pushed. What remains needs **your machine / your accounts**. Work top to bottom; each step is copy-paste. Deep details live in `DEPLOY.md`.

State at handoff: Base commit: see `git log -1` for the current handoff commit on `main` (the project advances with each P0/P1/P2 fix batch). TypeScript checking is enforced via `npm run typecheck` (tsc --noEmit) and `next build` no longer ignores type errors. Tests: `bun test` (unit + integration via `tests/unit/` + `tests/integration/`), Playwright e2e (`tests/e2e/`, `playwright.config.ts`), and `tests/smoke.mjs` (login → guest → health smoke). Run `bun run test` before release. Run `npm run typecheck && npm run lint` before every deploy.

---

## Phase A — VPS + domain (one-time, ~30 min)

**A1.** Buy a small VPS: Ubuntu 24.04, 1 vCPU / 1–2 GB RAM is plenty to start (Hetzner CX22, DigitalOcean Basic $6, etc.).

**A2.** Point a domain (or subdomain) at it: DNS `A` record → VPS IP. Example: `www.naagmoney.com`.

**A3.** Install bun + nginx + TLS on the VPS (ssh in as root first):

```bash
curl -fsSL https://bun.sh/install | bash && source ~/.bashrc
apt update && apt install -y nginx certbot python3-certbot-nginx
```

**A4.** Install the nginx template (from your local clone of the repo, or copy-paste the file):

```bash
# from your repo clone:
scp scripts/deploy/nginx/naagmoney.conf root@<VPS_IP>:/etc/nginx/sites-available/naagmoney
# then on the VPS:
sed -i 's/server_name _;/server_name www.naagmoney.com;/' /etc/nginx/sites-available/naagmoney
ln -sf /etc/nginx/sites-available/naagmoney /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d www.naagmoney.com    # free https, auto-renews
```

## Phase B — Deploy (~5 min, repeatable)

From the machine that has the repo + `.env` (this sandbox can do it too if you provide SSH access):

```bash
npm run build:prod        # only if you changed code since last build
REMOTE_USER=root REMOTE_HOST=www.naagmoney.com bash scripts/deploy/deploy.sh
```

The script ships the web bundle + game server, installs systemd services (`venom-web`, `venom-game`), restarts them, and health-checks. Verify from anywhere:

```bash
BASE=https://www.naagmoney.com bash scripts/deploy/smoke.sh
```

Then play one live round in a desktop browser — socket must connect.

> Database: the VPS reuses your existing `DATABASE_URL` (shipped inside `.env`). If the DB lives elsewhere, make sure it accepts connections from the VPS IP.

**B-SCHEMA (REQUIRED after every code update — do not skip).** Newer API routes
read/write newer tables. If the VPS database is behind the code, the lobby shows
"Network error during registration", "Failed to load clips", failing claims, and
empty leaderboards/HOF details. After every deploy, run on the VPS (in the app
folder that contains `prisma/schema.prisma`):

```bash
npx prisma db push        # applies schema diffs to PostgreSQL (non-destructive for additive changes)
pm2 restart venom-web || systemctl restart venom-web   # or your process manager
```

Then verify with the built-in self-check (reports any missing table by name):

```bash
curl -s https://www.naagmoney.com/api/health
# ok:true  → schema current. missingTables:[...] → run npx prisma db push.

## Phase C — Android APK / AAB (needs Android Studio)

**C1.** Run the signing helper to generate your release keystore:

```cmd
scripts\setup-release-signing.bat
```
This generates `android/naagmoney-release.jks` and writes `android/keystore.properties` automatically.
⚠️ Back up your `.jks` file and password safely! Google Play will reject app updates if signed with a different key.

**C2.** Point the shell at your deployed HTTPS domain and sync:

```bash
CAPACITOR_SERVER_URL=https://www.naagmoney.com \
NEXT_PUBLIC_ADMOB_APP_ID_ANDROID=ca-app-pub-XXXXXXXX~ZZZZZZZZ \
bun run mobile:sync
npm run mobile:open
```

> **P1-SIWA-ADMOBIDS (audit risk #12):** `bun run mobile:sync` now runs
> `scripts/inject-admob-ids.mjs` BEFORE `cap sync`, which patches the
> `AndroidManifest.xml` `com.google.android.gms.ads.APPLICATION_ID` with
> your env-driven production AdMob App ID. If you skip the
> `NEXT_PUBLIC_ADMOB_APP_ID_ANDROID` env var, the manifest keeps the
> PLACEHOLDER App ID (`ca-app-pub-1234567890123456789~8765432109`) —
> neither Google's official test ID nor a real production ID. AdMob will
> refuse real ads with this placeholder. Set the env + run
> `bun run mobile:sync` to inject the real ID.
> See `STORE-COMPLIANCE.md` → "AdMob production IDs".

**C3.** In Android Studio:
- **Build → Generate Signed Bundle / APK → Android App Bundle (.aab)**
- Select your `naagmoney-release.jks` and release build type.
- Upload this `.aab` to Google Play Console.

> **Note on Android Sign in with Apple:** the
> `@capacitor-community/apple-sign-in` plugin does NOT support Android
> (per its README). On Android the Apple button falls back to the existing
> WEB OAuth flow (appleid.apple.com/auth/authorize redirect). This is
> acceptable to Google Play (no equivalent guideline to Apple 4.8); it is
> NOT acceptable to Apple App Review on iOS, which is why the native path
> is wired for iOS only. See `STORE-COMPLIANCE.md` → "Native Sign in with
> Apple button".

## Phase C2 — iOS App Store Build (needs Mac + Xcode)

**C1.** On your Mac, ensure Xcode and CocoaPods are installed.

**C1b. Wire the Release xcconfig (audit LAUNCH-04 fix).**
   `ios/release.xcconfig` (sets `CAPACITOR_DEBUG = false`) is now in the repo.
   In Xcode: select the **App** target → **Info** → **Configurations** → for the
   **Release** configuration set **Configuration File** to `ios/release.xcconfig`
   (Debug keeps `ios/debug.xcconfig`). Without this, release builds ship with
   `CAPACITOR_DEBUG = true`, which is an App Store rejection risk.

**C1c. Set the signing identity (manual, one-time).** The project ships with a
   generic `CODE_SIGN_IDENTITY = "iPhone Developer"` and no `DEVELOPMENT_TEAM`.
   In Xcode → **Signing & Capabilities** for the App target (Release config):
   - Check **Automatically manage signing**.
   - Select your **Apple Developer Team** (this populates `DEVELOPMENT_TEAM`).
   - Xcode will create the provisioning profile. Back up the profile + team ID.

**C2.** Point the shell at your live site and sync:

```bash
CAPACITOR_SERVER_URL=https://www.naagmoney.com \
NEXT_PUBLIC_ADMOB_APP_ID_IOS=ca-app-pub-XXXXXXXX~YYYYYYYY \
NEXT_PUBLIC_ADMOB_APP_ID_ANDROID=ca-app-pub-XXXXXXXX~ZZZZZZZZ \
bun run mobile:sync:ios
npm run mobile:open:ios
```

> **P1-SIWA-ADMOBIDS (audit risk #12):** `bun run mobile:sync:ios` now runs
> `scripts/inject-admob-ids.mjs` BEFORE `cap sync`, which patches the iOS
> `Info.plist` `GADApplicationIdentifier` with your env-driven production
> AdMob App ID. If you skip the `NEXT_PUBLIC_ADMOB_APP_ID_IOS` env var, the
> manifest keeps the PLACEHOLDER App ID
> (`ca-app-pub-1234567890123456789~9876543210`) — neither Google's
> official test ID nor a real production ID. AdMob will refuse real ads
> with this placeholder. Set the env + run `bun run mobile:sync:ios` to
> inject the real ID.
> See `STORE-COMPLIANCE.md` → "AdMob production IDs".

**C2b. (P1-SIWA-ADMOBIDS, audit risk #8) Apple Developer console — Sign in
with Apple capability on the App ID.**

Apple Guideline 4.8 reviewers have rejected apps where Sign in with Apple on
iOS uses the WEB OAuth flow (`appleid.apple.com/auth/authorize` redirect)
rather than the native `ASAuthorizationAppleIDRequest`. The code is wired:

- `src/lib/apple-sign-in.ts` — `nativeSignInWithApple()` calls the
  `@capacitor-community/apple-sign-in` plugin (which wraps
  `ASAuthorizationAppleIDRequest`). iOS native only — web + Android fall
  back to the existing web OAuth flow.
- `src/app/api/auth/apple/route.ts` `POST` — verifies the Apple identityToken
  (RS256 JWT, x5c chain → Apple Root CA-G3) and issues the session.

Native build steps:

1. https://developer.apple.com → Account → Certificates, Identifiers &
   Profiles → Identifiers → App IDs → `com.naagmoney.game` → Capabilities →
   check **"Sign in with Apple"** → Save. (Must be on the App ID — the
   Services ID is for the web flow only.)
2. `bun run mobile:sync:ios` — pulls the
   `@capacitor-community/apple-sign-in` pod into `ios/App/Podfile`.
3. Xcode → App target → Signing & Capabilities → confirm **"Sign in with
   Apple"** capability is listed (cap sync adds it from the plugin's
   podspec).
4. Set `APPLE_BUNDLE_ID=com.naagmoney.game` in `.env` (the `aud` claim the
   native identityToken carries). If you also want the web flow (web +
   Android fallback) to work, register a Services ID like
   `web.naagmoney.com` and set `APPLE_SERVICES_ID` (or the legacy
   `APPLE_CLIENT_ID`) to that value.
5. Test on a real iOS device: AuthGate → Apple button → Apple's first-party
   sheet appears (NOT a SafariViewController to appleid.apple.com) →
   `POST /api/auth/apple` returns `{ ok: true, code: 'success' }` → player
   logged in.

See `STORE-COMPLIANCE.md` → "Native Sign in with Apple button".

**C3.** In Xcode:
1. Select the `App` target → **Signing & Capabilities** → select your Apple Developer Team.
2. Ensure Bundle Identifier is `com.naagmoney.game`.
3. Set destination to **Any iOS Device (arm64)**.
4. Select **Product → Archive** → **Distribute App → App Store Connect / TestFlight**.

## Phase D — Store Publishing & Compliance

### Google Play Console ($25 one-time)
1. **Create app:** Name: **NaagMoney**, package ID: `com.naagmoney.game`.
2. **App Access & Data Safety:**
   - Privacy Policy URL: `https://www.naagmoney.com/privacy`
   - Terms of Service URL: `https://www.naagmoney.com/terms`
   - Disclose Data Collection: User ID, Email, Purchase History, Device/Ad IDs (AdMob).
3. **Mandatory 20-Tester Closed Testing (for accounts created after Nov 2023):**
   - Must run a Closed Test with at least 20 opted-in testers for at least 14 consecutive days before applying for Production release.
4. **Store Assets:**
   - App Icon: 512×512 PNG (`public/icons/icon-512.png`).
   - Feature Graphic: 1024×500 PNG/JPG.
   - At least 2 phone screenshots (16:9 or 9:16).

### Apple App Store Connect ($99/year)
1. **New App:** Bundle ID: `com.naagmoney.game`, SKU: `naagmoney`.
2. **App Privacy:**
   - Privacy Policy URL: `https://www.naagmoney.com/privacy`
   - Privacy Manifest: Already generated at `ios/App/App/PrivacyInfo.xcprivacy`.
3. **In-App Purchases:**
   - Create products matching `IAP-SETUP.md` (`venom.pass.*`).
   - Accept Paid Applications Agreement & Tax/Banking in App Store Connect.
4. **TestFlight:** Distribute to internal testers first to verify socket connections and rendering.

## Phase E — Every future release

1. Bump `VERSION` in `public/sw.js` (cache-bust for web/returning players).
2. Bump `versionCode` (+1) and `versionName` in `android/app/build.gradle`.
3. Bump `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in Xcode (`ios/App/App.xcodeproj`).
4. `npm run build:prod` → `deploy.sh` → `smoke.sh` → `mobile:sync:all` → build AAB / Archive IPA.
