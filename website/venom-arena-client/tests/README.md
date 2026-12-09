# Venom Arena — Test Suite

Bun's built-in test runner (`bun test`, Jest-compatible). No extra deps.

## Run

```bash
bun test                 # all tests (unit + integration)
bun test tests/unit/     # unit tests only (no server needed, ~1s)
bun test tests/integration/  # integration tests only (needs the dev server)
```

Or via npm script: `bun run test`.

## Structure

- `tests/setup.ts` — preloaded (via `bunfig.toml`) before every test file. Sets
  `JWT_SECRET` + points Prisma at an in-memory SQLite so unit tests never touch
  the dev DB.
- `tests/unit/` — **unit tests** (pure logic, no DB, no server). Fast + always green.
  - `auth.test.ts` — JWT sign/verify (round-trip, tamper, expiry, wrong-secret),
    bcrypt hash/verify (correct, wrong, salted).
  - `player-helpers.test.ts` — `encodeSkins` (dedupe + JSON), `generateReferralCode`
    (format), `toProfile` (field mapping, unlockedSkins parsing, invalid-input).
  - `game-config.test.ts` — `ARENA_TIERS` (count, uniqueness, ascending buyIns),
    `MILESTONE_TIERS`, `getCosmeticById` (unknown), food/speed constants.
  - `snake-config.test.ts` — `computeBodyRadius`/`computeBodyLength` (base +
    monotonic), `lerpAngle` (shortest-path), turn-radius formula (base vs grown,
    boost 1.35× mult).
- `tests/integration/` — **integration tests** (HTTP to a running dev server).
  - `api.test.ts` — `/api/health`, admin login round-trip (login → /me → logout
    with CSRF), wrong-password 401, /me without session. **Auto-skips** if the dev
    server isn't reachable.

## Notes

- **Integration tests need the dev server**: `bash start-dev-daemon.sh` first.
  They probe `http://localhost:3000` at module load and `test.if(serverUp)`-skip
  if it's down (so `bun test` never hard-fails just because the server is off).
- **Auth rate limiting**: the login route limits 10 attempts / 15 min / IP
  (in-memory). If integration tests start returning 429, restart the dev server
  (`pkill -f next-server; bash start-dev-daemon.sh`) to clear the in-memory
  limiter. Each full run makes ~2 login calls, so a fresh server runs ~5× before
  hitting the cap.
- **API routes use Next.js `cookies()`/`headers()`** — they can't be invoked
  directly in a Bun unit test (they throw "outside a request scope"). So API
  routes are tested via real HTTP in `tests/integration/`, not direct calls.
- Set admin creds via env if the defaults don't match your DB:
  `ADMIN_EMAIL=... ADMIN_PASSWORD=... bun test tests/integration/`.
