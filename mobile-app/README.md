# NaagMoney Native — TRUE native iOS & Android apps

This is the **real native app** for NaagMoney / Venom Arena (multiplayer snake battle game).
It is NOT a Capacitor/WebView wrapper. It is built with **React Native + Expo SDK 58** and
renders the game with **@shopify/react-native-skia** (GPU, the same engine family Chrome and
Flutter use). It talks to your **existing, untouched backend** (naagmoney.com web + game
servers) using the exact same REST API and byte-for-byte identical binary WebSocket protocol.

---

## What is inside (complete feature parity with the website)

| Feature | Web (PWA) | Native app | Status |
|---|---|---|---|
| Multiplayer arenas (30 tiers + 3 practice) | Yes | Yes | Same servers, same protocol |
| 20Hz binary snapshots, 60–120fps interpolation | Canvas 2D | **Skia GPU** (faster) | Byte-exact port |
| Auto-join guard, reconnect/backoff, heartbeat | Yes | Yes | Byte-exact port |
| Fleet routing (region-server allocator) | Yes | Yes | Same allocator |
| Login / Register / Guest + age gate | Yes | Yes | Same endpoints |
| Sign in with Apple | Yes | **Native** (expo-apple-authentication) | Improved |
| Ad-free Time Passes (6 SKUs) | Stripe web | **StoreKit 2 + Play Billing** | Store-compliant |
| Rewarded ads (SSV nonce → poll credit) | AdMob + Ad Placement API | **AdMob native + UMP consent** | Same SSV flow |
| Chips / extraction / commission economy | Yes | Yes | Same ledger |
| Skins + rarity glow + Genetic Lab custom skins | Yes | Yes | Same registry |
| Clans / friends / rivals / referral / season pass / championships / Hall of Fame / clips | Yes | Yes | All panels |
| Daily rewards / hourly / streak freeze / challenges | Yes | Yes | Same endpoints |
| Leaderboards (score/chips/my-rank) | Yes | Yes | Same endpoints |
| Admin panel | Yes | Yes | Same endpoints |
| Controls: classic drag + joystick + boost + extract | Yes | Yes | Touch-native |
| Haptics (death/cash/kill) | Capacitor Haptics | expo-haptics | Same presets |
| Landscape-in-match lock | Capacitor ScreenOrientation | expo-screen-orientation | Stronger lock |
| Music (73-min theme) + SFX | WebAudio | expo-audio + bundled WAV | Same theme stream |
| Keep awake in match | Wake Lock API | expo-keep-awake | Same |
| Back button exits arena | Capacitor App | BackHandler | Same |
| Offline / banned / taken-over / session-expired overlays | Yes | Yes | Same UX |
| Speed | Web bundle download | **Instant cold start, no browser, no SW** | Faster |

## Repository layout

```
naagmoney-native/
├── App.tsx                      # root: providers + gate (loading/banned/auth/home)
├── app.json                     # Expo config (bundle id com.naagmoney.game, permissions)
├── eas.json                     # EAS cloud-build profiles (dev/preview/production)
├── assets/                      # generated icon set + sfx wavs
├── scripts/
│   ├── generate-sfx.mjs         # rebuild the sound effects
│   └── process-icons.mjs        # rebuild icon sizes from assets/icon-raw.png
└── src/
    ├── config/env.ts            # EXPO_PUBLIC_* settings (API URL, AdMob, flags)
    ├── lib/
    │   ├── game/                # THE CORE — byte-exact ports:
    │   │   ├── protocol.ts      #   opcodes, BinReader, snapshot parser, builders
    │   │   ├── game-socket.ts   #   full connection manager (heartbeat, backoff…)
    │   │   ├── remote-snake-manager.ts # 60fps interpolation engine (1:1)
    │   │   ├── pool.ts, camera.ts, config.ts, types.ts, skins.ts
    │   │   └── custom-skins.ts  #   Genetic Lab registry
    │   ├── api.ts               # REST client (cookie session + CSRF double-submit)
    │   ├── settings.ts          # device settings (same 'va.settings.v1' schema)
    │   ├── ads.ts               # AdMob rewarded + UMP + mock mode
    │   ├── iap.ts               # StoreKit 2 / Play Billing → server verify-pass
    │   ├── haptics.ts, orientation.ts, audio.ts, storage.ts, pass-catalog.ts,
    │   ├── game-config.ts       # 30+3 arenas, countries, economy constants
    │   └── format-chips.ts
    ├── game/
    │   ├── SkiaWorldRenderer.ts # GPU picture builder (background→snakes→HUD)
    │   ├── useGameLoop.ts       # RAF loop + input dedupe
    │   └── GameScreen.tsx       # match UI, overlays, controls
    ├── state/AuthProvider.tsx   # auth context (player cache, takeover, ban)
    ├── screens/AuthScreen.tsx   # login/register/guest/age-gate/Apple
    ├── screens/HomeScreen.tsx   # dashboard shell + bottom tabs
    └── components/panels+modals # all 14 lobby panels
```

## Run it yourself (no coding needed)

### Option A — try on your phone TODAY (Expo Go, 5 minutes)

1. Install **Expo Go** on your phone: Play Store / App Store (free app by Expo).
2. On any computer (or ask anyone with a computer):
   - Install Node.js from https://nodejs.org (LTS version), then in a terminal:
     ```
     git clone https://github.com/happyhrsl/naagmoney-native.git
     cd naagmoney-native
     npm install
     npx expo start
     ```
   - A QR code appears. Scan it with Expo Go (Android: in-app scanner, iPhone: Camera app).
3. The app opens on your phone, connects to naagmoney.com and you can play.

> NOTE: Expo Go runs the game in "mock ads + no native IAP" mode — perfect for testing gameplay.

### Option B — real installable APK/IPA (EAS Build, no Mac needed)

1. Create a free Expo account at https://expo.dev and note your username.
2. In the project folder:
   ```
   npm install -g eas-cli
   eas login
   eas init          # links this project to your Expo account
   ```
3. Android APK (installs on any Android phone):
   ```
   eas build -p android --profile preview
   ```
   Wait ~10-15 minutes in the browser dashboard → download the APK → open it on your phone
   → allow "install from this source". That's the real app.
4. iOS (needs a $99/yr Apple Developer account at developer.apple.com):
   ```
   eas build -p ios --profile production
   eas submit -p ios --latest    # sends to App Store Connect
   ```
   No Mac required — EAS builds in the cloud.

## Before releasing to the stores — fill these in

1. **expo.dev project id**: put it in `app.json` → `extra.eas.projectId` (eas init does this).
2. **AdMob** (real ads revenue): create an AdMob app for iOS + Android, then set:
   - `app.json` → `react-native-google-mobile-ads.androidAppId` / `iosAppId`
   - env `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID` / `_IOS` in `eas.json` production env.
   Until then, the app uses Google's TEST ad unit (safe, zero revenue, clearly logged).
3. **IAP products**: create the 6 products in App Store Connect + Play Console with the EXACT
   ids from `src/lib/pass-catalog.ts` (`venom.pass.5d` … `venom.pass.1y`), then set
   `EXPO_PUBLIC_STORE_NATIVE_ENABLED=1` in `eas.json` production env. Server verification is
   already wired (`/api/store/verify-pass` — no backend changes needed).
4. **Apple/Google OAuth**: Google/Facebook sign-in currently opens the web OAuth flow.
   For a fully in-app round-trip, apply the small server patch in
   `docs/SERVER-PATCH-OAUTH.md` (adds a `client=native` deep-link redirect).
   Sign in with **Apple** already works fully native.
5. **Expo EAS secrets**: `eas secret:create --name EXPO_PUBLIC_API_BASE_URL` etc. if you
   want to override the default naagmoney.com host per build profile.

## Environment variables (EXPO_PUBLIC_*)

| Var | Default | Meaning |
|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | https://www.naagmoney.com | REST base (cookies + CSRF handled) |
| `EXPO_PUBLIC_WS_URL` | (empty) | Force a WS endpoint (otherwise fleet allocator decides) |
| `EXPO_PUBLIC_GAME_SERVER_URL` | (empty) | Legacy ws fallback |
| `EXPO_PUBLIC_ADS_MOCK` | 0 | 1 = fake rewarded ads (dev) |
| `EXPO_PUBLIC_STORE_NATIVE_ENABLED` | 0 | 1 = enable real IAP |
| `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID/_IOS` | TEST ids | Real rewarded ad units |
| `EXPO_PUBLIC_APP_STORE_URL` / `EXPO_PUBLIC_GOOGLE_PLAY_URL` | (empty/Play link) | Cross-platform badges |

## How the native app talks to your backend (no server changes needed)

- **REST**: identical endpoints, cookie session stored in the OS cookie jar, CSRF token
  fetched from `/api/auth/csrf` and echoed as `x-csrf-token` (native requests send no
  `Origin` header, so your middleware falls back to double-submit — exactly as designed).
- **Game WebSocket**: byte-for-byte the same protocol (`game-socket.ts` port): AUTH (0x01)
  with the 1-hour JWT from `/api/auth/game-token`, JOIN (0x10) with optional ticket byte,
  INPUT (0x20) 11-byte frames with monotonic seq, PING/PONG 10s/30s, snapshot parser with
  string table + pooled decode + spine seeding, 20s first-connect cap, 1s→15s backoff ×50,
  fleet re-route after 2 failures, buy-in guard on auto-join, token refresh at −5 min.
- **Match settlement**: unchanged — the game server still calls `/api/match/result`.

## Performance notes (why it is faster than the PWA)

- No browser download of ~1-5MB JS bundles: the app shell is the binary itself.
- Rendering is GPU-accelerated Skia pictures (rebuilt off the React tree each frame —
  no reconciliation), running at the device's full refresh rate (60/120Hz).
- Zero-alloc snapshot parsing (pooled snakes/food/stars/minimap) — the same GC-churn fixes
  from the web client are already in.
- Native networking stack (no service-worker/SW-cache layers) and OS-level WebSocket.

## Maintenance

- Rebuild sound effects: `node scripts/generate-sfx.mjs`
- Regenerate icon sizes after editing `assets/icon-raw.png`: `node scripts/process-icons.mjs`
- Type check: `npx tsc --noEmit` (must stay clean)
- Update Expo deps: `npx expo install --fix`
