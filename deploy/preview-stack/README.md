# Single-Instance Preview Deployment (NMVA as-is)

Deploys the **unmodified** NMVA stack into one ZCode Sites instance, replicating
the production topology from this repo:

```
TLS edge (ZCode gateway, wss)
  └─ Caddy :$PORT            ← their routing contract (XTransformPort query)
       ├─ ?XTransformPort=3001 → Bun game server localhost:3001
       ├─ /bootlog/*           → live boot diagnostics (file server on $DATA_DIR)
       └─ everything else      → Next.js standalone localhost:4000
                                    └─ embedded PostgreSQL localhost:5432
```

Zero repo code changes — only environment wiring plus these deployment files.

## Boot sequence (start.sh)

1. Extract caddy (gzip) → serve a static "booting" page immediately so the
   platform warmup passes fast.
2. Extract bun + postgres libs + pre-seeded data dir (node zlib, no tar/gzip
   needed in the runtime).
3. Start embedded PostgreSQL (pre-seeded schema → no prisma push at boot),
   Bun game server (:3001), Next standalone (:4000).
4. `caddy reload` hot-swaps the boot page for the real app.

## Package disk contract (512MB shared by /app + /data)

- Package unpacked ≈ 244MB; /data needs ≈ 225MB (bun 88 + caddy 39 + pglib 45
  + postgres data 49). Total ≈ 470MB — leave headroom.
- After extraction, start.sh deletes the .gz sources from /app (cloud only)
  to reclaim ~70MB.
- theme.mp3 is shipped at 40kbps mono (22MB, still under the 25MB per-file cap).

## Environment

| Var | Value |
|---|---|
| PUBLIC_HOST | the preview domain (game-server Origin allowlist) |
| MAIN_SERVER | https://<preview domain> |
| GAME_SERVER_PORT | 3001 |
| REGION | DEFAULT (dev mode: also allows localhost origins) |
| SNAPSHOT_WORKERS | 0 (single-thread snapshots, saves memory) |
| NEXT_PUBLIC_ADS_MOCK | true (mock ad gate so guest users can join) |
| DATABASE_URL | postgresql://venom:venom@127.0.0.1:5432/naagmoney |

JWT_SECRET / INTERNAL_SECRET / GAME_SERVER_INTERNAL_KEY are dev-preview values
and must match across the client API and the game server.

## Live preview

https://naagmoney-live-84f8.zai-ai.site

## Assets that ship with the stage (not in git)

bin/bun.gz.part-00/01 (bun runtime, split <25MB each), bin/caddy.gz,
db/pglibs/*.gz (postgres .so by SONAME), db/pgdata-seed.tar.gz (pre-seeded
cluster with both Prisma schemas pushed), app/ (Next standalone build of
venom-arena-client), game/ (venom-arena-server + lean node_modules).
Rebuild them from the repo with the commands in the commit history.
