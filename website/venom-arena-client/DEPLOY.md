# NaagMoney — Deployment Runbook

Production deployment guide. Two deployment methods:

1. **Docker (recommended)** — one command, includes PostgreSQL + an explicit migration gate
2. **Manual (systemd + rsync)** — for VPS without Docker

---

## Quick Start: Docker

```bash
# 1. Clone + enter the repo
git clone https://github.com/happyhrsl/NMVA.git
cd NMVA/naagmoney-main

# 2. Copy .env.example → .env and fill in secrets
cp .env.example .env
nano .env  # Set POSTGRES_PASSWORD, JWT_SECRET, INTERNAL_SECRET, ADMIN_PASSWORD

# 3. Build + start everything (PostgreSQL + web + game server)
docker compose up -d --build

# 4. Verify it's running
docker compose ps          # All services should be "healthy" or "running"
curl http://localhost:3000  # Should return 200 (the app)

# 5. (Optional) Start nginx reverse proxy for TLS
# Uncomment the nginx service in docker-compose.yml and add your TLS certs

# Logs
docker compose logs -f web game-server

# Stop
docker compose down

# Full reset (wipes DB + rebuilds)
docker compose down -v && docker compose up -d --build
```

Docker Compose runs a one-shot `migrate` service using `prisma migrate deploy` before the web service starts. The migration history must be committed to `prisma/migrations/` first. The application container never runs schema mutation on startup.

---

## Manual Deploy: systemd + rsync

```
Internet ──> nginx :443 (TLS, WS upgrade) ──> Next.js standalone :3000   (web + /api/*)
                                        └──> Bun game server   :3001   (same-origin WS via /?XTransformPort=3001)
```

The client always talks to one origin: REST goes to `/api/*`, the game socket connects to `/?XTransformPort=3001`. nginx upgrades WebSockets on the root location, so no separate `ws.` domain and no client-side `NEXT_PUBLIC_*` URL config is required for a standard deploy.

---

## 1. One-command deploy (manual method)

`scripts/deploy/deploy.sh` builds the standalone bundle locally, ships it plus the game server via rsync, installs systemd units, restarts services, and health-checks.

Prereqs:

- **Local (build machine):** Node + npm working; ssh access to the target host.
- **Remote VPS (one-time):**
  - Bun installed: `curl -fsSL https://bun.sh/install | bash`
  - nginx + TLS configured (template: `scripts/deploy/nginx/naagmoney.conf`)
  - ssh user with passwordless sudo (needed to install systemd units)
- **DNS:** an A/AAAA record pointing your domain at the VPS.

Usage:

```bash
REMOTE_USER=ubuntu REMOTE_HOST=www.naagmoney.com bash scripts/deploy/deploy.sh
```

Optional env: `REMOTE_APP_DIR=/opt/naagmoney` (default), `SKIP_BUILD=1` (reuse the last `build:prod` output for a fast re-ship).

What it does, in order:

1. `npm run build:prod` — isolated build (distDir `.next-prod-build`, never touches a running dev server), standalone output + static assets placed at `standalone/.next-prod-build/static/` and `public/`.
2. Defensively copies Prisma query engines into the bundle (bun-run standalone has historically missed them).
3. rsync web bundle → `/opt/naagmoney/web/` and `mini-services/game-server/` → `/opt/naagmoney/game-server/`, each with a copy of `.env` (chmod 600 remote).
4. Installs `naagmoney-web`, `naagmoney-game`, and `naagmoney-reaper` systemd units (bun path rewritten to the remote's `which bun`), plus the reaper timer, then enables + restarts the long-running services (`naagmoney-web` + `naagmoney-game`) and enables the `naagmoney-reaper.timer`.
5. Health checks from the remote's point of view: `:3000/`, `:3001/socket.io/?EIO=4&transport=polling`, `/sw.js`.

If the schema changed, create and review a Prisma migration before deployment. Production deployment applies it with `prisma migrate deploy`; never use `db push` against production.

---

## 2. First-time VPS setup (manual, once)

```bash
# 1. bun
curl -fsSL https://bun.sh/install | bash

# 2. nginx
sudo apt install -y nginx
sudo cp scripts/deploy/nginx/naagmoney.conf /etc/nginx/sites-available/naagmoney
#    edit server_name to your domain, then:
sudo ln -s /etc/nginx/sites-available/naagmoney /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 3. TLS (Capacitor release shell requires https)
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d www.naagmoney.com
```

The nginx template does three non-obvious things — keep them if you customize:

- **Game socket routing:** the client opens a raw WebSocket to `/?XTransformPort=3001` (same origin, any path + query param). That convention is understood by the sandbox preview proxy but **not by stock nginx** — so the template rewrites any request carrying the `XTransformPort` query param to an internal `/_game_ws` location that proxies to `:3001` with `Upgrade`/`Connection` headers. Without this, the handshake hits Next.js (which has no WebSocket server) and **production multiplayer silently breaks**.
- `client_max_body_size 20m` (avatar/skin uploads ride the same origin).
- `proxy_read_timeout 300s` for long-lived game sockets.

---

## 3. Environment variables

Remote `.env` files (both services) — same three secrets as local:

| Var | Used by | Purpose |
|-----|---------|---------|
| `DATABASE_URL` | web + game server | PostgreSQL connection string (e.g. `postgresql://user:pass@localhost:5432/naagmoney`). SQLite was removed (schema provider is postgresql since 2026-09) — its single-writer lock deadlocked under concurrent writes. |
| `JWT_SECRET` | web | Session/game token signing |
| `INTERNAL_SECRET` | web + game server | Server-to-server auth (`x-internal-secret`) |

Optional client flags (baked in at **build time** — set them before `deploy.sh` if used):

| Var | Purpose |
|-----|---------|
| `NEXT_PUBLIC_API_BASE_URL` | Point REST at a different API host (empty = same origin) |
| `NEXT_PUBLIC_GAME_WS_URL` | Override the game socket URL (empty = `/?XTransformPort=3001` same origin) |
| `NEXTAUTH_URL` / `NEXT_PUBLIC_BASE_URL` | OAuth callback base — required only if social login is enabled |

> Note: these four build-time client flags are read by code (`src/lib/oauth.ts:32` falls back to `NEXTAUTH_URL || NEXT_PUBLIC_BASE_URL`, and the game-socket client reads `NEXT_PUBLIC_GAME_WS_URL`) but are NOT templated in `.env.example`. Set them only if your deployed origin differs from the default. `NEXTAUTH_URL` / `NEXT_PUBLIC_BASE_URL` = the OAuth callback base URL; `NEXT_PUBLIC_API_BASE_URL` = REST host override; `NEXT_PUBLIC_GAME_WS_URL` = game WS override.
>
> A single-domain deploy needs **none** of the `NEXT_PUBLIC_*` vars.

---

## 4. Post-deploy verification

Run from your machine against `https://<domain>` (or use `scripts/deploy/smoke.sh`):

```bash
BASE=https://www.naagmoney.com
curl -sf $BASE/ | grep viewport-fit=cover          # web + mobile viewport meta
curl -sf $BASE/sw.js | grep venom-shell            # service worker served
curl -sf $BASE/manifest.json > /dev/null           # PWA manifest
CHUNK=$(curl -s $BASE/ | grep -oP '/_next/static/[^"]+\.(js|css)' | head -1)
curl -sf "$BASE$CHUNK" > /dev/null                 # a REAL _next/static asset (catches distDir placement bugs)
curl -sf "$BASE/socket.io/?EIO=4&transport=polling" > /dev/null   # game WS reachable via nginx
```

That `_next/static` chunk check matters: the first prod-verification build placed static assets under the default distDir path instead of `.next-prod-build/`, so every page rendered but every CSS/JS chunk 404'd — invisible to plain HTML checks. The chunk fetch is the regression guard.

Browser-level checks:

- Open the game, play one round — socket connects, no console errors.
- DevTools → Application → Service Workers: registered and activated (production only; dev never registers).
- Offline toggle + reload → `/offline` fallback page renders.

---

## 5. Service worker / cache policy

`public/sw.js`:

- Navigation requests: network-first → last-good HTML cache → `/offline` fallback.
- `/_next/static/*` and `/icons/*`: cache-first (immutable, content-hashed).
- `/api/*` and `socket.io`: always network, never cached.

**The SW `VERSION` is stamped automatically from `package.json:version`** by `scripts/inject-sw-version.mjs`, wired as the `prebuild` lifecycle script in `package.json` (`"prebuild": "bun scripts/inject-sw-version.mjs"`). Bump `package.json:version` before each release that changes precached assets — no manual `public/sw.js` edit needed (the script rewrites `const VERSION = 'venom-shell-v<x.y.z>';` on disk before `next build` copies it into the output). Override the cache key per build via `NEXT_PUBLIC_SW_VERSION=v0.2.1-<git-sha>`.

---

## 6. Android APK (Capacitor shell)

The Android app is a branded remote-URL shell (no bundled web assets), so it needs the live https URL at sync time:

```bash
CAPACITOR_SERVER_URL=https://www.naagmoney.com npm run mobile:sync
npm run mobile:open        # opens Android Studio
```

Then in Android Studio: **Build → Build Bundle(s)/APK(s) → Build APK(s)**. Requires Android Studio + SDK locally (not buildable in the sandbox). Note: the manifest sets `android:usesCleartextTraffic="true"` so the dev-emulator `http://10.0.2.2:3000` target works; **release builds must use `https://`** (cleartext is permitted, never required — and Apple forbids it on iOS entirely).

Before a store release you also need: a signing keystore, version bump in `android/app/build.gradle`, and store listing assets (see section 7).

---

## 7. Redeploys, rollback, troubleshooting

**Redeploy:** just re-run `deploy.sh` (add `SKIP_BUILD=1` to re-ship the last build). systemd restarts take ~1s; in-flight game sockets drop on restart of `naagmoney-game`, so prefer low-traffic windows or announce restarts.

**Rollback:** the standalone bundle is fully self-contained per release. Keep the previous release by rsyncing to a versioned dir (e.g. `/opt/naagmoney-releases/$(date +%s)/`) and pointing a `web-current` symlink at it — or simply re-deploy an older git tag from a checkout.

**Logs / status on the VPS:**

```bash
sudo systemctl status naagmoney-web naagmoney-game
sudo journalctl -u naagmoney-web -n 100 --no-pager   # web errors
sudo journalctl -u naagmoney-game -n 100 --no-pager  # game server errors
```

**Common failures:**

| Symptom | Likely cause |
|---------|--------------|
| Pages load but unstyled / chunks 404 | static assets not at `standalone/.next-prod-build/static/` — re-run `build:prod` (fixed in `build:prod` script), never hand-copy to `.next/` |
| `naagmoney-web` crash-loops | missing/invalid `DATABASE_URL` in `/opt/naagmoney/web/.env`, or Prisma engine missing (deploy.sh copies it defensively) |
| Game connects locally but not via domain | nginx missing the `XTransformPort` → `/_game_ws` → `:3001` routing (see section 2) — the WS handshake is landing on Next.js |
| Old UI after deploy | SW kept old cache — bump `VERSION` in `public/sw.js` and redeploy |
| 502 from nginx | upstream service down — check `systemctl status`, then journalctl |

**Operational notes:**

- Ops history for this project lives in `/home/z/my-project/worklog.md` (sandbox side); the repo itself is the source of truth for code.
- Admin console: `ADMIN-GUIDE.md` in the repo root.

---

## 8. Pending match reaper (GAME-02 durability)

Match results are reported by the game server via fire-and-forget HTTP to `/api/match/result`. If the game server crashed OR `naagmoney-web` restarted between the moment a player died/extracted and the moment the credit transaction committed, the result was silently LOST — players who paid a buy-in got no chips and no refund.

The fix is a durable `PendingMatchResult` table. The game server writes a `pending` row to `/api/match/result/pending` BEFORE the live processing call; `/api/match/result` marks the row `done` on success. A reaper endpoint replays any `pending` row older than 30s through the SAME processor so a replayed result is byte-for-byte identical to a clean one.

**You MUST run a sweeper** or stuck `pending` rows will pile up forever (no auto-eviction by default — `done`/`failed` rows are kept for audit). The unit files ship in `scripts/deploy/systemd/naagmoney-reaper.{service,timer}` and `deploy.sh` installs + enables the timer automatically — manual install only if you deploy by hand. Two options:

### Option A — systemd timer (recommended)

See `scripts/deploy/systemd/naagmoney-reaper.{service,timer}` for the actual units (the inline example below diverged from the shipped files). The shipped `.service` uses `After=network-online.target` + `Wants=network-online.target` and an explicit `ExecStart=/usr/bin/bash /opt/naagmoney/web/scripts/reaper-cron.sh` (deploy.sh rewrites the `/usr/bin/bun` exec prefix to the remote's `which bun`-resolved path on install); the shipped `.timer` carries `Persistent=true` (so a missed run while the VM was suspended still fires on resume) and `Unit=naagmoney-reaper.service`. Both ship in `scripts/deploy/systemd/` and are installed + enabled by `deploy.sh` automatically (manual install only if you deploy by hand).

```bash
sudo systemctl enable --now naagmoney-reaper.timer
systemctl list-timers naagmoney-reaper.timer   # verify
journalctl -u naagmoney-reaper.service -n 50   # recent sweeps
```

### Option B — plain cron (single-box)

```cron
# /etc/cron.d/naagmoney-reaper
* * * * * ubuntu /opt/naagmoney/web/scripts/reaper-cron.sh >> /var/log/naagmoney-reaper.log 2>&1
```

### Manual sweep

```bash
curl -X POST http://localhost:3000/api/match/result/reaper \
  -H "x-internal-secret: $INTERNAL_SECRET"
# → {"swept":3,"succeeded":3,"failed":0}
```

### Schema migration

`PendingMatchResult` is a new table. After pulling this change, run:

```bash
bunx prisma db push   # sandbox/dev
# or
bunx prisma migrate dev --name add_pending_match_result   # prod with migrations
```

Then restart `naagmoney-web`. Prisma Client is generated as part of the application build; use `bunx prisma generate` only when rebuilding the release bundle.

### Operational notes

- The reaper never deletes rows. `done` and `failed` rows are kept as an audit trail. Periodic cleanup (e.g. `DELETE FROM "PendingMatchResult" WHERE "createdAt" < NOW() - INTERVAL '30 days';` — Postgres syntax, quoted identifiers; the schema provider is `postgresql` since 2026-09) is safe once you've confirmed no support tickets reference them.
- A row that fails 5 sweep attempts is marked `failed` and logged at `WARN` level — investigate via `journalctl -u naagmoney-web | grep 'reaper'`.
- The reaper bypasses the 5-min timestamp-freshness check (legitimate replays may be older than that by the time the sweep runs) — the content-signature on the row is the durable idempotency key, so a replay can never double-credit.
