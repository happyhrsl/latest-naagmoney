# How to Download & Install the APK on Your Android Phone

No computer tools needed — everything happens in your phone browser and on
github.com. Follow the steps in order. Total time: about 10–15 minutes.

---

## PART 0 — One-time setup: turn the repo into an APK factory (pick ONE option)

The repo contains everything needed to build the APK automatically in
GitHub's cloud, but GitHub requires a one-time 2-minute confirmation before
it will run it. Choose **Option A** (fastest, nothing to share) or **Option B**
(lets me handle builds for you).

### OPTION A — Copy-paste one file in your browser (recommended, ~5 min)

1. Open **https://github.com/happyhrsl/naagmoney-native** (make sure you are
   logged in to GitHub).
2. First grab the file content: open
   **https://github.com/happyhrsl/naagmoney-native/blob/main/docs/android-apk-workflow.yml.txt**
   → tap the **Raw** button → press-and-hold → **Select all → Copy**.
3. Back on the repo home page: tap the **＋** next to your profile picture
   (or the green **<> Code** dropdown) → **Add file → Create new file**.
4. In the big filename box, type EXACTLY (including the dot):
   ```
   .github/workflows/android-apk.yml
   ```
5. Tap the big content box → paste what you copied.
6. Tap the green **Commit changes** button (twice — it may ask to confirm).
7. Open the **Actions** tab → a workflow named **"Build Android APK"** now
   exists. Open it → tap **Run workflow** → **Run workflow**.
8. Continue to PART 1.

### OPTION B — Upgrade my token (I do everything automatically for 30 days)

1. GitHub website (desktop or phone browser) → click your **profile picture**
   (top right) → **Settings**.
2. Scroll all the way down → **Developer settings** (bottom of the left menu).
3. **Personal access tokens** → **Tokens (classic)** → **Generate new token** →
   **Generate new token (classic)**.
4. Fill in:
   - **Note**: `native app builder`
   - **Expiration**: 30 days
   - **Scopes**: tick **repo** AND **workflow** (workflow is the important one)
5. Click **Generate token** → copy the new token (starts with `ghp_`).
6. Paste the new token to me in our chat. I will push the workflow file
   myself, start builds, and watch them for you.

---

## PART 1 — Wait for the build to finish (automatic)

1. Open this link in your phone or computer browser:
   **https://github.com/happyhrsl/naagmoney-native/actions**
2. You will see a list named **"Build Android APK"**.
3. If the newest entry shows a **yellow dot** — it is still building (takes
   roughly 15–30 minutes on the first run). Refresh the page every few minutes.
4. When it shows a **green check mark** — the APK is ready. If it ever shows a
   **red X**, tell me and I will fix it and push again.

> After PART 0, the build ALSO runs automatically every time new code is
> pushed to the repo. You never need to press "Run workflow" again —
> but you always CAN.

---

## PART 2 — Download the APK

1. On the **Actions** page, click the latest green **"Build Android APK"** row.
2. Scroll down to the bottom of that page — you will see a section called
   **"Artifacts"**.
3. Click **NaagMoney-APK-<number>**. A `.zip` file downloads.
4. Android phones cannot install a `.zip` directly — open the **Files** app
   (or your browser's Downloads), tap the downloaded zip, and use
   **"Extract"**. Inside you will find **app-release.apk**.

---

## PART 3 — Install it on your phone

1. Tap **app-release.apk** in your Files app.
2. Android will warn: *"For your security, your phone is not allowed to
   install unknown apps from this source."*
   - Tap **Settings** on that popup (or go to Settings → Apps → Special access
     → Install unknown apps).
   - Find the app you used (Chrome or Files), and switch **ON** "Allow from
     this source".
3. Go back and tap **Install**.
4. If Play Protect pops up ("Unknown app installed" / "App not verified"):
   tap **More details** → **Install anyway**. This warning appears because the
   APK is not from the Play Store — the app is yours, it is safe.
5. Open **NaagMoney** from your app list. Log in with your existing account —
   the same account as the website, same chips, same skins.

---

## PART 4 — What to test first (2 minutes)

| Feature | Where | What should happen |
| --- | --- | --- |
| Offline practice | ARENA tab → **PRACTICE** → pick Easy/Medium/Hard → PLAY | Match starts instantly, no internet needed, 500 bots, same rules as the website |
| Online PvP | ARENA tab → **ONLINE PVP** → pick any tier → PLAY | Ad gate (like the website) → connects to the real game server |
| Boost / Extract | Bottom-right buttons | Boost burns score for speed; hold EXTRACT 3s steady to bank & leave |
| Death screen | Die on purpose | 5s ELIMINATED banner → Play Again / Back to Arena — same as website |
| Controls | Settings ⚙ → control scheme | Classic drag-to-steer (2nd finger = boost) or fixed joystick |

---

## Notes

- **AdMob IDs**: the app currently ships with Google's official **test** ad
  IDs (`ca-app-pub-3940256099942544~3347511713`). When you create your real
  AdMob account IDs, replace them in `app.json` (the
  `react-native-google-mobile-ads` → `androidAppId` / `iosAppId` values) and
  push — a fresh APK builds automatically.
- **iOS**: the same codebase builds an iOS app, but iOS requires Apple's tools
  (Xcode + a paid Apple Developer account, $99/year) and cannot be installed
  from a link the way Android can. Say the word when you are ready and I will
  walk you through TestFlight step by step.
- The **first** build takes the longest (downloads the Android SDK pieces).
  Later builds are faster.
