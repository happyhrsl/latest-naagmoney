# SERVER FIXES NEEDED (website repo — naagmoney.com backend)

Status: 2026-11-27 audit. The APP side is fixed in this repo. The items below
live in the WEBSITE/backend repo (venom-arena-client on the server). Per the
owner's standing rule, this repo never touches the website git, so these are
documented here for the owner to apply (or to hand over when authorized).
All findings were verified by code audit + live API tests through the
production backend (2026-11-27).

Priority order (highest first):

## 1. CRITICAL — /api/ads/mock-complete is fail-open in production
File: `src/lib/ads-mock.ts:10-13`
`adsMockEnabled()` returns TRUE unless `NEXT_PUBLIC_ADS_MOCK === 'false'` —
unset env = enabled. Any signed-in player can POST /api/ads/mock-complete
(rate limit 10/min) and mint a 10-minute join window WITHOUT watching an ad.
Proven live: POST mock-complete from a fresh guest on production returned
`{"unlocked":true,...}` and /api/ads/gate flipped to `windowActive: true`.
Ad revenue loss + gate bypass.
FIX (one line): `return process.env.NEXT_PUBLIC_ADS_MOCK === 'true';`
(fail-closed), or additionally gate on `NODE_ENV !== 'production'`.

## 2. CRITICAL for the mobile app — /api/ads/session POST 403s native clients
File: `src/app/api/ads/session/route.ts:72` gates on `rewardedAdsAvailable()`
which is a CLIENT-only helper (`src/lib/ads.ts:86-94`; `Capacitor.isNativePlatform()`
is always false server-side). On the server the check reduces to
`webRewardedConfigured()` — so unless the web AdSense/AFG client id
(`NEXT_PUBLIC_AFG_CLIENT_ID`) is a ca-pub-* id, EVERY native-app nonce request
returns 403 → the mobile app can never satisfy the join gate once real AdMob
is configured (match/join then always answers `ad_required`).
FIX: gate on server-side config (e.g. `NEXT_PUBLIC_ADMOB_ENABLED === 'true'`
+ rewarded unit ids present) instead of `rewardedAdsAvailable()`.

## 3. HIGH — iOS SANDBOX purchases are credited in production
File: `src/lib/iap-verifier.ts:291-299` returns `environment`, but
`src/app/api/store/verify-pass/route.ts:94-106` never rejects
`environment === 'Sandbox'` and never checks `revocationDate`.
A StoreKit sandbox/test transaction on any device credits a real paid pass.
FIX: reject `Sandbox` unless an `ALLOW_IAP_SANDBOX` env is set; skip payloads
with `revocationDate`.

## 4. HIGH — admin modify-chips writes NO player ledger row
File: `src/app/api/admin/modify-chips/route.ts:33-62`
Balance is updated + AdminAuditLog written, but no TransactionLedger row →
the player's wallet history shows nothing for admin adjustments and economy
reconciliation cannot reconstruct balances (balanceAfter never set for admin ops).
FIX: inside the same tx, create a TransactionLedger row
(type ADMIN_GRANT/ADMIN_REVOKE, amount, balanceAfter, note 'admin_adjustment').

## 5. HIGH — admin dashboard slowness (the 12-19s admin panel load)
Files: `src/app/api/admin/dashboard/route.ts:167-174` (N+1: one
`player.count({ OR: [passClaimedFree contains id, passClaimedElite contains id] })`
per cosmetic tier — 40+ full-table CONTAINS scans), `:134-143` + `:160-161`
(DAU/MAU scan MatchHistory on bare createdAt), and `prisma/schema.prisma:520`
(MatchHistory has only `@@index([playerId, createdAt])` — no bare createdAt index).
FIX: replace per-tier counts with two groupBy/raw-unnest queries; add
`@@index([createdAt])` on MatchHistory; compute DAU/MAU via groupBy/raw
COUNT(DISTINCT). This is the entire fix for "admin panel takes too long".

## 6. MEDIUM — match-history GET omits killer fields + wrong total
File: `src/app/api/player/match-history/route.ts:89-102`
`killerName/killerTag/killerIsBot` are stored (written at
match-result-processor.ts:503-505) but never returned → "Killed by X" cannot
render. `total` (`:128`) = matchTotal + ledgerEntries.length caps the ledger
contribution at `limit`; and both tables page off the SAME offset (`:52-86`)
→ duplicates/missing rows across pages.
FIX: include the killer fields; count both tables; paginate the merged feed
properly (or a cursor over a union).

## 7. MEDIUM — client-writable POST /api/player/match-history mints highlight cards
File: `match-history/route.ts:137-208` — accepts arbitrary chipsEarned/kills
from any authenticated client and publishes Match Cards from them (feed spam
with fake stats). The route has zero callers.
FIX: disable the POST or gate to offline-only with sanity caps.

## 8. LOW (narrow race) — late replay can pay after a recovery refund
File: `src/lib/match-result-processor.ts:368-392` — the session settle uses an
unchecked updateMany (0 rows if already REFUNDED by session-sweep/recovery)
but crediting proceeds anyway.
FIX: inside the tx, abort crediting when updateMany.count === 0.

## 9. LOW — dashboard cosmetics
- `dashboard/route.ts:196`: completedWars counts `status: 'completed'` but wars
  end as `'ended'` → always 0.
- `dashboard/route.ts:158-159`: faucet math stale — ads no longer credit chips
  (join-window only); chipsCreatedToday misses daily/referral/admin ledger types.
- `config/route.ts:16-21`: GET /api/admin/config performs a write (auto-seed)
  on GET.
- `clips/admin/route.ts:140-156`: PUT bulk accepts an unbounded clipIds array.

## VERIFIED CORRECT (no action needed)
- Store verify-pass: Android (Play Developer API + acknowledge) and iOS (ES256
  JWS chain to Apple Root CA-G3), idempotent via unique storeOrderId, correct
  time stacking, TicketLedger rows. /api/store/restore shape matches the app.
- Ads SSV: full Google spec (ECDSA P-256, gstatic key cache, single-use nonce,
  10-min window). Cannot mint chips.
- Match result crediting: game server → HMAC-signed /api/match/result, durable
  PendingMatchResult claim inside the credit tx (double-credit safe), reaper
  replays failures, join row-locks + guarded debits, refund idempotent.
- Admin auth: DB role check per request on every admin route, CSRF middleware
  on mutations, constant-time internal-secret compares. Live-verified: a player
  role gets 403 on dashboard/monitor/economy/config.
- Cross-play: app and website clients reach the SAME game-server fleet
  (wss://…:3001 via the gateway), identical game-token auth handshake, and
  byte-identical JOIN messages. Room assignment is server-side and
  client-agnostic → a website player and an app player join the same room.

# SECOND AUDIT ROUND — 2026-11-27 (Jan-1 automation + auth + security)

## 10. CRITICAL (owner requirement: zero manual work) — Jan 1 winners are MANUAL and currently unrunnable correctly
Files: `src/app/api/admin/championship/finalize/route.ts` (the ONLY code that
pays top-100 prizes, inducts HOF, archives the year — admin-session only),
`src/lib/year-rollover.ts:27-68` (wallet reset — automatic, lazy, CAS-guarded).
THE TRAP: the wallet reset fires automatically on the first authenticated
request on/after 00:00 IST Jan 1 — and the admin's own finalize call passes
through getSession() → so the reset ALWAYS runs before finalize ranks players.
Finalize ranks by LIVE bankedChips → after the reset every wallet is 0 → wrong
winners. Finalizing on Dec 31 with {force:true} preserves rankings, but prizes
are credited to bankedChips → the Jan 1 reset then zeroes the winners' prizes.
One of the two wrong outcomes is unavoidable today.
ALSO: championship year is HARDCODED — `CURRENT_YEAR = 2026` in
`championship/standings/route.ts:17` and `championship/register/route.ts:5`,
`currentYear: 2026` in `archives/route.ts:30`, hardcoded "2026" strings in
`src/components/panels/championships.tsx:296,308,389`, and the New Year
"Double Rewards" holiday key `'2026-01-01'` in `game-config.ts:399` (both
copies) will not recur in 2027 without an edit.
FIX (backend): (a) snapshot year-end chips per registration (persist
yearEndChips on every match credit) and run the finalize logic INSIDE the same
CAS transaction as the wallet reset — rank from the snapshot, pay AFTER
zeroing; (b) replace the hardcoded 2026 constants with the IST-year helper
(`currentIstYear()`); (c) make the holiday map rule-based ("Jan 1 every year").

STATUS (2026-11-27): FIXED IN CODE — waiting for deploy. The complete fix was
written (17 files changed in venom-arena-client working tree; full diff saved
as `docs/website-patch/jan1-rollover-and-year-fix.patch` in this repo):
- NEW `src/lib/championship-finalize.ts` — one shared close core (rank +
  snapshot + pay + HOF + archive, idempotent via payoutsProcessed gate).
- `src/lib/year-rollover.ts` — the Jan 1 IST flip now runs, in ONE protected
  transaction: snapshot -> crown (from PRE-reset chips) -> reset -> pay into
  fresh wallets -> archive. If admin already finalized manually before the
  flip, prize chips are automatically re-credited after the reset (rescue
  path). Zero registrations = still resets safely.
- `finalize/route.ts` — refactored onto the same core (manual fallback; same
  behavior + snapshot; IST default year).
- Year-proofing: `championshipYear()` (IST) now drives standings/register/
  archives/match-processor/HOF titles and all panel labels; holiday bonuses
  match by month-day in ANY year (`seasonalBonusFor`); crown titles yearized.
- APP side committed in THIS repo: ChampionshipsPanel/Leaderboards/AdminPanel
  guide/DailyRewards use the dynamic year + year-agnostic holidays; countdown
  rolls to the next Jan 1 IST automatically (nextYearFlipIST).
- Website type-check (`tsc --noEmit`) PASSED; app type-check PASSED.
- TO GO LIVE: commit + deploy the venom-arena-client working tree (owner
  approval required — this repo never pushes the website git).

## 11. Apple sign-in — WORKS on iOS; no action needed in the app
Native Apple sheet (never a browser tab), real crypto verification server-side
(x5c chain to Apple Root CA-G3, aud = com.naagmoney.game, issuer, expiry,
sub/userIdentifier cross-check). Android/web show a "coming soon" toast by
design (Apple has no Android native sign-in; web needs a Services ID).
Operator: enable Sign in with Apple on the App ID com.naagmoney.game in the
Apple Developer portal. Optional hardening: add an OAuth nonce.

## 12. Facebook sign-in — backend ready, client NOW WIRED in the app
The app login screen now calls startOAuth('facebook') (same popup/in-app-sheet
flow as Google — never a new tab) with a precheck that keeps the honest
"coming soon" toast while unconfigured. STILL MISSING (operator):
FACEBOOK_CLIENT_ID + FACEBOOK_CLIENT_SECRET env on the production host, a Meta
app at developers.facebook.com with Facebook Login and redirect URI
https://naagmoney.com/api/auth/social-callback. Nothing else to change.

## 13. SECURITY (app repo) — clean; operator actions listed
- No hardcoded secrets anywhere in the app (no sk_/whsec_/AKIA/AIza/ghp_/
  PRIVATE KEY; only Google TEST ad unit ids). Session = httpOnly cookie in the
  OS jar; game JWT in memory only; CSRF double-submit; no tokens in URLs.
- FIXED in this repo: website-source/backups/*.sql.gz (18 production DB dumps
  with player PII) were COMMITTED and pushed — now untracked + .gitignore now
  also covers plain `.env`. NOTE: the dumps remain in git HISTORY — purge
  history (or make the repo private / rotate exposure) as a follow-up.
- Reverse-engineering: Hermes bytecode + minify + ProGuard ON; server
  authoritative economy (client cannot self-credit — verified). freeRASP is
  ACTIVE for root/debugger/hook/emulator detection, but three values are EMPTY
  until the first release build: EXPO_PUBLIC_RELEASE_CERT_SHA256 (clone
  detection), EXPO_PUBLIC_FREERASP_IOS_TEAM_ID (iOS RASP skipped without it),
  EXPO_PUBLIC_CLOUD_PROJECT_NUMBER (Play Integrity skipped without it).
- Operator checks: keep LOAD_TEST_MODE unset in production game-server deploys
  (LOAD_ tokens = WS auth bypass); one-line hardening — result-HMAC compare at
  `match/result/route.ts:97` should use timingSafeEqual; confirm
  SUPPORT_EMAIL is a monitored inbox.
- Store-risk checklist: chips-only (no cash-out) ✓, ads only at the join gate ✓,
  13+ age gate ✓, privacy manifest + ATT strings ✓, account deletion ✓,
  IAP legal text ✓, no purchase link-outs ✓. Remaining = operator tasks
  (IARC questionnaire, data-safety forms, real AdMob ids).
