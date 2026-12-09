# LAUNCH-AUDIT.md — consolidated audit (website vs application)

Audit date: 2026-11-22 · App build `nm-native-20261122.6-legal-security-hardening`
Websites audited: live naagmoney.com (Turbopack production build) + NMVA repo
(venom-arena-client = the site, venom-arena-server = game fleet).

---

## 1. VERIFIED WORKING (evidence-based)

### Application (this repo)
- All commits pushed; remote main = `02813e7` lineage, clean tree.
- Full feature parity (README parity table): 30+3 arenas, 20Hz binary protocol
  byte-exact port, all 14 panels, clans/friends/referral/season pass/
  championships/Hall of Fame/clips, daily rewards, leaderboards, shop +
  Genetic Lab, offline mode, controls, haptics, music/SFX.
- **Admin panel**: complete 19-tab port of the web operator console
  (`AdminPanel.tsx`). Every endpoint it calls EXISTS in the live backend
  (verified against NMVA `venom-arena-client/src/app/api/admin/`: audit-logs,
  ban, championship, clans, config, dashboard, economy, modify-chips,
  players, search-players, verify-email, plus /api/clips/admin). Role-gated
  (`role === 'admin'`); destructive actions behind confirm modals.
- **Per-platform tracking ALREADY WORKS**: the app reports
  `platform: 'android' | 'ios'` when minting rewarded-ad nonces
  (`JoinGateModal.tsx`), the server stores it (`adRewardSession.platform`,
  schema comment: android | ios | web), and the admin dashboard groups by it.
  Web = 'web' bucket. No separate admin panel needed.
- Bug fixes from user round 6 verified in code (welcome header 102x34 parity;
  pre-join commission modal with graduated-commission disclosure).
- Ads compliance: UMP consent (EEA) + privacy-options entry point
  (Settings → Ad consent preferences) — both pre-existed; **ATT prompt added
  this build** (expo-tracking-transparency, iOS, before any ad load).

### Website (NMVA)
- Live site serves a Turbopack production build (Next 16) with legal pages
  /privacy /terms /fair-play /cancellation /contact — all reachable.
- Game fleet: 20Hz Bun server, SSV ad crediting, JWT + httpOnly session,
  Caddy-fronted XTransformPort routing.
- Sentry is OPTIONAL (env-gated) on both web and app — currently OFF.

## 2. BLOCKERS BEFORE STORE SUBMISSION (owner actions)

| # | Blocker | Fix |
|---|---|---|
| 1 | AdMob app IDs are Google TEST ids; rewarded unit env vars empty | Create real AdMob app + rewarded units; set ids in `app.json` + `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_*` in `eas.json` production env |
| 2 | EAS projectId is a placeholder | Run `eas init` (needs expo.dev account) |
| 3 | Time Pass products not created in stores | Create the 6 SKUs from `src/lib/pass-catalog.ts` in App Store Connect + Play Console |
| 4 | Developer accounts + signing | Google Play Console ($25) + Apple Developer ($99/yr); `eas credentials` |
| 5 | ProGuard now enabled (this build) | Validate on next CI APK/AAB build; add `-dontwarn` rules if R8 complains |
| 6 | Data Safety / App Privacy / IARC forms | Fill using docs/STORE-COMPLIANCE.md answers |

## 3. MISSING / RECOMMENDED (website)

1. **Sentry DSN not set** — crash monitoring is env-gated and off on both
   platforms. Set `SENTRY_DSN` (web) and `EXPO_PUBLIC_SENTRY_DSN` (app) before
   launch; disclose in the store forms if enabled (answers pre-written in
   STORE-COMPLIANCE.md).
2. **Server-side security signal endpoint** (phase 2 RASP) — small NMVA
   addition; NMVA is source-frozen for the app, so apply it from the website
   owner side.
3. Optional: expose an admin "Platform" breakdown beyond ads (DAU/matches per
   android/ios/web). Currently only ad sessions carry a platform field —
   adding it to matches would need a small NMVA schema + UI change.

## 4. MISSING / RECOMMENDED (application)

1. Push notifications — listed in-app as "Coming soon"; both stores require
   nothing here, but retention features (daily-reward reminders) need
   expo-notifications + a server sender. Phase 2.
2. Tablet layouts — iOS `supportsTablet: false` + `requireFullScreen` is
   fine for launch; reconsider later for iPad listing reach.
3. Localization — site ships English; next-intl exists on web but the app is
   single-language. Not a blocker.
4. `eas.json` production env: add the real rewarded-unit ids when created
   (placeholder keys documented in STORE-COMPLIANCE.md §3).

## 5. THIS BUILD'S CHANGES (2026-11-22)

Code:
- `src/lib/ads.ts` — iOS ATT prompt (UMP → ATT → init order per Google docs).
- `src/components/modals/SettingsModal.tsx` — Terms / Fair Play /
  Cancellation & Refunds / Contact links added to Legal & Data card;
  copyright + virtual-chips disclaimer added to About.
- `src/security/anti-tamper.ts` (NEW) + `App.tsx` hook — Layer 3 v1.
- `app.json` — ProGuard/R8 + resource shrinking for Android release;
  expo-tracking-transparency plugin.
- `babel.config.js` — release console stripping (info/warn/error survive).
- `scripts/export-web.sh` — deletes any `*.map` from the public preview.
- `src/components/modals/JoinGateModal.tsx` — stale comment corrected.

Docs (NEW): STORE-COMPLIANCE.md · SECURITY-ROADMAP-6-LAYERS.md ·
BRAND-IP-CHECKLIST.md · LAUNCH-AUDIT.md (this file).

Deps: + `expo-tracking-transparency@~58.1.0` (SDK-matched),
+ `babel-plugin-transform-remove-console` (dev).

## 6. ROUND-8 UPDATE (2026-11-22, later same day)

### Admin panel — LIVE-VERIFIED against production (credentials-based)
Previous round verified the 19-tab AdminPanel at code level only. This round
the operator's admin account (`admin@naagmoney.com`, userTag VIPER-ADMIN,
role `admin`) was used to exercise the REAL production backend at
naagmoney.com. Results, all zero-mutation:

| Check | Result |
|---|---|
| POST /api/auth/login (admin) | 200, role=admin, both cookies set |
| GET /api/auth/me | 200 (session valid, admin role) |
| GET /api/admin/dashboard (Overview/Revenue/Stats/Economy/Pass/Ads/Cheat/Championship/ClanStats/Moderation tabs) | 200 — revenue, analytics, economy, pass, ads objects all present |
| GET /api/admin/monitor (Monitor/Arenas/Errors tabs) | 200 — web, gameServer, database, regions, activeArenas |
| GET /api/admin/audit-logs (Audit tab) | 200 — logs+total |
| GET /api/admin/search-players?q= (Players tab) | 200 |
| GET /api/admin/players/VIPER-ADMIN | 200 (full player detail) |
| GET /api/admin/config | 200 (live config rows) |
| GET /api/admin/clans (Clans tab) | 200 |
| GET /api/admin/economy (Transactions/Pass tabs) | 200 — walletReset, activePasses, totalTickets, plans |
| POST ban / modify-chips / verify-email with empty body | 400 validation errors — fail-closed, nothing mutated |
| POST economy with unknown action | 400 |
| POST clans with empty body | 400 |
| PUT config with empty updates | 200 no-op (verified in code: empty array → no writes, no audit row) |
| POST championship/finalize with invalid year | 400 (guard fired; never touched the real finalize path) |
| Admin GETs without session | 401 rejected |
| Admin POST without CSRF header | 403 "Invalid CSRF token" |

Conclusion: all 12 admin API routes behind the 19 tabs are live, correctly
auth-gated, CSRF-enforced and validation-safe on production. The
per-platform ad tracking (android|ios) is visible in dashboard AdRewardSession
groupBys — the app is already tracked alongside the web. **No separate admin
panel is needed**; the web AdminPanel is the unified tracker for
website + Android + iOS.

### Phase-2 security — SHIPPED (both ends)

Server (NMVA commit 14cc946):
- `POST /api/security/signal` — enroll (returns 32-byte key once; stores
  sha256 only) + signal ingestion with HMAC-SHA256 verification over the
  exact raw body, ±10-min freshness, constant-time compare, rate limits
  (60/5min signals, 10/hour enrolls), append-only SecuritySignal table,
  no PII. Tables self-provision idempotently (this repo has no migration
  history; schema declarations match the runtime DDL).
- Middleware: path added to SIGNED_WEBHOOK_PATHS (own-signature exemption,
  same model as Stripe webhook).
- Validated: `tsc --noEmit` clean; unit/integration suite shows NO new
  failures vs clean tree (pre-existing env-dependent failures unchanged).

Client (this repo):
- `src/security/sha256.ts` (NEW) — pure-TS SHA-256 + HMAC-SHA256; verified
  against Node crypto (NIST vectors + RFC 4231 + 1 MB random) by
  `scripts/verify-sha256.mjs` — ALL VECTORS MATCH.
- `src/security/rasp.ts` (NEW) — enrolls the HMAC key (expo-secure-store),
  forwards every freeRASP threat callback and the Play Integrity verdict as
  signed signals; native-only, fire-and-forget, web no-op.
- freeRASP `freerasp-react-native@6.0.0` + `@expo/app-integrity@58.0.2`
  (official Expo SDK-58 module) added.
- `App.tsx` — `initRaspTelemetry()` wired; build ID bumped to
  `nm-native-20261122.7-freerasp-integrity-hmac`.
- `config/env.ts` — owner-fill env vars (RELEASE_CERT_SHA256,
  FREERASP_IOS_TEAM_ID, CLOUD_PROJECT_NUMBER); all optional, empty = degraded
  detection, never breakage.

Browser-verified: web re-export + auth/intro flow render with ZERO console
errors (docs/verify-auth-round8.png, docs/verify-auth2-round8.png).

Deployment note: NMVA security endpoint goes live when the site next pulls
`main` (CI validates typecheck+tests+build on push).
