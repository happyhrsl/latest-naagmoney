# Second-Pass Audit — NEW Findings (2026-11-27) — ALL RESOLVED 2026-11-28

Scope: fresh bug hunt over both codebases after the Jan-1 rollover fix.
The 9 findings in `SERVER-FIXES-NEEDED.md` and the Jan-1 work are NOT repeated here.
Severity: CRITICAL > HIGH > MEDIUM > LOW.

STATUS (2026-11-28): every finding below is FIXED, typechecked and pushed.
- Website fixes 5-12: commit 6281732 (github.com/happyhrsl/NMVA)
- App fixes 14-20: commit 85ec8f6 (github.com/happyhrsl/naagmoney-native)
- Bots empty-arena fix (the owner's top gameplay issue): commits ea44bd4
  (app) + 5c9a5b5 (website) — 6.7x more bots in view, simulation-proven.

## Website (NMVA) — 4 FIXED this round

1. FIXED (CRITICAL, commit 9fd9eb9e) — `api/store/create-checkout-session/route.ts`
   Free paid passes when Stripe not configured: the `!stripe` branch fulfilled
   the pass instantly (self-minted web_order id, no payment). Any signed-in
   player could script it for unlimited ad-free passes + tickets.
   Now: 503 "not configured", never a free grant.
2. FIXED (HIGH) — `api/leaderboard/route.ts`: rank ignored `offset`; page 2+
   restarted at #1 (wrong medals / prize tiers). Now `rank: offset + i + 1`.
3. FIXED (MEDIUM) — `api/player/tournament-stats/route.ts`: server-local UTC
   year instead of the IST championship year (mismatched guardrails on Dec 31).
   Now `championshipYear()` + IST year boundaries.
4. FIXED (MEDIUM) — `api/clips/route.ts` GET: `?pending=true&player=<OTHER_TAG>`
   let any signed-in account read another player's unapproved clips.
   Now owner/admin-only.

## Website (NMVA) — ALL FIXED 2026-11-28 (commit 6281732)

5. FIXED (HIGH) — `api/player/hourly/route.ts`: cooldown now lives in the
   UPDATE's WHERE (guarded updateMany); only ONE concurrent claim can flip
   lastHourlyClaim, the loser matches 0 rows -> COOLDOWN_ACTIVE.
6. FIXED (HIGH) — lib/clan-war-expiry.ts (new): 72h TTL reaper refunds both
   wagers, guarded status flip; wired into declare + war GET. Match processor
   finalize is status-guarded so it can never double-pay against the reaper.
7. FIXED (HIGH family) — season-pass/claim + cosmetic buy take a
   SELECT...FOR UPDATE row lock (new lockPlayerRow helper in api-helpers.ts);
   unlock-elite locked the same way; challenges uses the claimed:false
   guarded updateMany.
8. FIXED (MEDIUM) — treasury decrements are race-proof (WHERE bankedChips >=
   amount, count!==1 -> error) + clan row locks; payout got the same rate
   limit deposit/withdraw already had.
9. FIXED (MEDIUM) — recovery admin fallback now uses the standard getSession()
   (correct cookie + banned/tokenVersion/scope checks).
10. FIXED (LOW) — reset tokens stored as SHA-256 hashes; reset-password
    verifies the hash.
11. FIXED (LOW) — HOF badge set cached in-process for 5 minutes.
12. FIXED (LOW) — seeds once per process; concurrent cold GETs can't double-seed.

## Application (naagmoney-native) — ALL FIXED 2026-11-28 (commit 85ec8f6)

13. FIXED (HIGH, commit c1e4629) — `lib/storage.ts`: `init()` set `flushed=true`
    BEFORE the AsyncStorage read finished → every later awaiter read an EMPTY
    cache → `getSettings()` cached DEFAULT_SETTINGS over the user's saved
    prefs (music/theme/haptics silently reset) and offline boot missed the
    session cache. Now one shared in-flight promise.
14. FIXED (MEDIUM) — cleanup now runs BEFORE the skin restore inside refresh()
    (cleanup + prevPlayerTagRef hoisted above refresh).
15. FIXED (MEDIUM) — connect() accepts the server's real expiresAt; the
    pre-emptive refresh timer is armed AFTER the token arrives (was dead code).
16. FIXED (MEDIUM) — monotonic sequence token; stale responses self-discard.
17. FIXED (MEDIUM/LOW) — same sequence-token guard (rows + Move deltas).
18. FIXED (LOW) — wallet refresh handles tracked and cleared on unmount.
19. FIXED (LOW) — catch added: error shown, dialog closes, spinner resets.
20. FIXED (LOW) — runSearch accepts a limitOverride; the size change passes
    the new size explicitly.

## Verified clean this round (no action needed)
- Offline practice never touches the wallet; online crediting is
  server-authoritative (no client-side double-credit path).
- Championship year/countdown math correct on the app side (IST +5.5h, no
  hardcoded display years).
- All 13 `/api/admin/*` routes have role checks; CSRF/Origin checks correct.
- Stripe webhook signature + idempotency correct (once the fail-open above
  was removed). Ads nonce chain correct. IAP verify → credit → finish
  ordering correct.
