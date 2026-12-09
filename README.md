# NaagMoney — Latest (Unified Repository)

This repository merges the two previous NaagMoney repositories into one:

| Folder | Contents | Was |
|---|---|---|
| `website/` | naagmoney.com — Next.js web client (`venom-arena-client`), Bun authoritative game server (`venom-arena-server`), Prisma schema, deploy manifests | `happyhrsl/NMVA` |
| `mobile-app/` | True native iOS/Android app — React Native + Expo + Skia (`@shopify/react-native-skia`), byte-exact protocol port of the web client | `happyhrsl/naagmoney-native` |

## Layout

```
latest-naagmoney/
├── preview/                  # PLAYABLE single-file preview of the new core logic
│   ├── index.html            # (open directly or use the deployed URL in preview/README.md)
│   └── README.md             # constant-by-constant mapping to the repo engine
├── website/
│   ├── venom-arena-client/   # Next.js 16 web app (game client + REST API + admin)
│   ├── venom-arena-server/   # Bun WebSocket game server (20Hz authoritative sim)
│   ├── prisma/               # root helper schema (client has its own too)
│   ├── deploy/               # GitHub Actions CI + k8s manifests
│   ├── Caddyfile             # reverse proxy: :3000 web + :3001-3003 game servers
│   └── docker-compose.fleet.yml
└── mobile-app/
    ├── App.tsx               # root providers + gate
    ├── src/
    │   ├── game/             # match screens + Skia renderers
    │   ├── lib/game/         # online client library (protocol, socket, render core)
    │   ├── lib/offline/      # offline practice sim (engine, bots, collision)
    │   └── components/       # HUD panels (shop, clans, leaderboards, ...)
    ├── assets/               # icons + SFX
    └── eas.json              # EAS cloud build profiles
```

## Try the new gameplay now

The transplanted **Neon Serpents** core (snake movement, food, death, boost, bots,
appearance, background) is playable instantly as a single-file preview:

> **https://naagmoney-preview-oapr.zai-ai.site**

No build, no login — open and play. Every tuning value in the preview matches the
server lockstep constants (see `preview/README.md` for the exact mapping table).

## What was deduplicated during the merge

- `naagmoney-native/website-source/` — a full vendored copy of the website repo that the
  app never imported (verified: zero imports from `src/`). Removed; the live copy lives in
  `website/`.
- `NMVA/.verify/` — ~640 MB of QA screenshots / recordings / probe artifacts. Removed
  (preserved in the original NMVA repository).
- `NMVA/skills/` — ~60 MB of AI-assistant tooling skills (not product code). Removed.
- `NMVA/backups/` — database dumps (user data should not live in git). Removed.
- `NMVA/upload/` — pasted working images. Removed.

Everything else from both repositories is included unchanged.

## Gameplay (Neon Serpents feel)

The arena gameplay has been retuned to the "Neon Serpents" feel while keeping every
NaagMoney feature (chips economy, 30 arenas + practice, extraction, clans, leaderboards,
auth, IAP, admin, bot types, skins, Genetic Lab, background shop, ...):

- Faster base speed + 2.3x boost (was 2.0x)
- Neon-Serpents mass-based turn-rate model (replaces the radius-cap model)
- Food magnet re-enabled: orbs visibly fly into your head (was disabled)
- Denser, bigger, glowing 3-layer food orbs
- New default arena background: dark hex-tile floor with red boundary ring
- Faster bot respawn (20s) and far more boosting bots

See `website/venom-arena-server/src/lib/snake/config.ts` and the mirrored configs in
`website/venom-arena-client/src/lib/snake/config.ts` and `mobile-app/src/lib/offline/config.ts`
(all kept in lockstep).
