# SECURITY-ROADMAP-6-LAYERS.md — NaagMoney

Implementation of the 6-Layer Application Security Playbook
(source: vikasbuilds.com/resources/application-security-playbook), mapped to
the NaagMoney stack (React Native + Expo + Skia client, Next.js web client,
Bun game-server fleet). Status legend: DONE / PARTIAL / TODO(owner).

---

## Layer 1 — Backend Isolation — **DONE (verified)**

Playbook requirement: secrets + core business logic server-side; client is a
display layer.

Verified in this repo (2026-11-22):
- Secrets scan of `src/`, `app.json`, `eas.json`, `App.tsx`, `index.ts`:
  **zero embedded secrets** (no live keys, no private blocks; only Google's
  public TEST ad ids exist by design).
- Chip mutations, commission math (0% ≤3 players / 20% ≥4), prize pools,
  ad crediting (SSV nonce → Google signed callback → server credit → client
  poll) are ALL server-side. The client can never mint chips.
- Session is an httpOnly `va_session` cookie in the OS cookie jar — no token
  in AsyncStorage (CSRF token cached in memory only).

Owner action: none for the app. Keep the GitHub token out of the repo
(already true — it is used only by the operator locally).

## Layer 2 — Build Obfuscation & Symbol Stripping — **DONE (this build)**

- Hermes bytecode: ON (default, RN 0.88) — JS ships as bytecode, comments and
  most identifiers gone.
- **ProGuard/R8 `minifyEnabled` + `shrinkResources`: ENABLED** in `app.json`
  (expo-build-properties → android.enableProguardInReleaseBuilds +
  enableShrinkResourcesInReleaseBuilds). REQUIRES validation on the next APK/AAB
  build: if R8 warns about missing classes, add `-dontwarn` rules to
  `android/app/proguard-rules.pro` (react-native-google-mobile-ads and
  react-native-iap ship their own consumer rules). Rollback = set both flags
  false.
- Release `.aab` + Play App Signing: configured in `eas.json` (production →
  app-bundle).
- Console stripping: **NEW** — `babel.config.js` production env strips
  `console.log/debug/*` while preserving `info/warn/error` (the `[Build]`
  marker uses `console.info` so bug reports stay matchable).
- Source maps: never shipped. `scripts/export-web.sh` now deletes any `*.map`
  from the public preview; EAS stores native maps privately.

## Layer 3 — Anti-Tamper & RASP — **SHIPPED (v2 code done; validate on next CI build)**

- **v1 `src/security/anti-tamper.ts`** (wired in `App.tsx`): release-only
  Android emulator detection via `Platform.constants` build fingerprint
  (Genymotion/Nox/BlueStacks/generic SDK images), detect-and-log — never
  blocks (a false positive must not brick a real device).
- **v2 `src/security/rasp.ts`** (this build): **freeRASP integrated**
  (`freerasp-react-native@6.0.0` — root/jailbreak, hooks, debugger,
  emulator, unofficial store, malware, bootloader, automation, screenshots,
  multi-instance, time/location spoofing) + **Play Integrity via
  `@expo/app-integrity@58.0.2`** (official SDK-58 module, Android).
  All threat callbacks are forwarded as **HMAC-signed signals** to
  `POST /api/security/signal` (NMVA commit 14cc946) for admin correlation.
  Detect-and-flag semantics only; `killOnBypass: false`.
- OWNER ACTIONS (after the first EAS release build, all env-driven and
  optional — empty values only degrade detection, never break the app):
  1. `EXPO_PUBLIC_RELEASE_CERT_SHA256` — release cert SHA-256 (enables
     freeRASP appIntegrity clone detection). Get from EAS build credentials.
  2. `EXPO_PUBLIC_FREERASP_IOS_TEAM_ID` — Apple Team ID (enables iOS RASP).
  3. `EXPO_PUBLIC_CLOUD_PROJECT_NUMBER` — Google Cloud project number
     (enables Play Integrity verdicts on Android).
  4. freeRASP weekly Security Report mails go to naagmoney@support.com
     (watcherMail) — free tier, no account needed beyond that.
- Server-side Google verdict decode (Play Integrity JWS) is the LAST step
  and needs the operator's Google Cloud service account JSON.

## Layer 4 — Anti-LLM Trap — **PARTIAL**

- For React Native the primary defense is already Layer 2: Hermes bytecode +
  R8 + no public source maps + console stripping = an LLM feeding decompiled
  output gets bytecode with stripped semantics.
- Decoy/opaque-predicate injection into JS is deliberately NOT added: it
  survives as plain JS in the bundle, adds hot-path overhead, and risks
  shipping bugs (operator requirement: zero mistakes). If wanted later, apply
  it to native modules only.
- TODO: keep game-protocol details out of public docs — they currently live in
  private repo docs only.

## Layer 5 — Network & Assets — **PARTIAL**

- Secure storage: DONE — auth is an httpOnly cookie (Keystore-backed on
  Android via CookieManager, Keychain-backed on iOS via NSHTTPCookieStorage);
  expo-secure-store available for any future secrets.
- Cleartext traffic: disabled (Expo default; no `usesCleartextTraffic` flag).
- Source maps: never public (see Layer 2).
- TODO(owner decision needed): **SSL pinning** — must be config-driven with
  the operator's CURRENT public-key pin + a BACKUP pin (naagmoney.com runs
  short-lived certs; a wrong pin bricks all API traffic). Recommended tool:
  react-native-ssl-pinning or TrustKit-iOS, applied only after cert rotation
  plan exists.
- **HMAC request signing: SHIPPED (this build)** — signals are signed with
  HMAC-SHA256 over `${ts}.${rawBody}` using a server-issued key whose RAW
  value is never stored (only sha256(key), which doubles as the shared HMAC
  key; persisted client-side in Keystore/Keychain via expo-secure-store).
  Server verifies freshness (±10 min) + signature (constant-time) and
  appends to SecuritySignal. Extending HMAC signing to core gameplay API
  calls is now a config change on the existing endpoint pattern, not new
  infrastructure.
- Asset encryption: skins/audio are proprietary art; AES-bundling is a
  phase-2 item because it touches the Skia render path (pixel-parity risk).

## Layer 6 — Legal & Brand IP — **DONE (docs) + owner filings**

- In-app: **NEW** legal links (Privacy, Terms, Fair Play, Cancellation &
  Refunds, Contact) in Settings → Legal & Data; copyright line
  `© 2026 NaagMoney™. All rights reserved.` + "Chips are a virtual play
  currency with no real-money value" in Settings → About.
- TODO(owner): file trademarks for "NaagMoney" + logo under **Class 9**
  (software) and **Class 41** (entertainment/gaming) in target jurisdictions
  (start with India + US via WIPO Madrid protocol); use ™ until granted.
- TODO(owner): timestamped copyright archive — private repo history is the
  primary proof (never rewrite history); archive Figma/vector/audio sources
  with dated hashes.
- TODO(owner): lock social handles + domain variants (.com/.io/.app).
- DMCA/takedown template: see docs/BRAND-IP-CHECKLIST.md.

---

## Pre-launch security execution order (from the playbook)

| # | Item | Status |
|---|---|---|
| 1 | Secrets/logic server-side | DONE (verified) |
| 2 | R8/ProGuard + log stripping + no public maps | DONE this build — validate next CI build |
| 3 | Runtime signature verification & RASP | CODE DONE (freeRASP + Play Integrity + HMAC signals) — owner env fills + 1 CI build to validate |
| 4 | Anti-LLM semantic stripping | Covered by Layer 2 for RN |
| 5 | SSL pinning + HMAC | HMAC signal signing DONE (both ends); SSL pinning TODO (needs owner pins + rotation plan) |
| 6 | Trademark filing + copyright archive | TODO — owner filings; in-app ™ done |
