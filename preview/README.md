# New Core Logic — Playable Preview

A single-file, zero-dependency browser replica of the transplanted **Neon Serpents**
engine that now powers the merged repo (commit `d1967f2`), so the gameplay can be
tested instantly without building the full stack.

**Live URL: https://naagmoney-preview-oapr.zai-ai.site**

## What this preview implements (all constants from server lockstep config)

| System | Preview behavior | Source of truth in repo |
|---|---|---|
| Snake logic | Mass-based turn rate `max(0.035, 0.11/(1+sqrt(score)/55))` rad/60Hz-tick; BASE_SPEED 144 px/s; BOOST 331.2 px/s (2.3x); boost does NOT widen the turn; no ramp/coil | `website/venom-arena-server/src/lib/snake/config.ts`, `game-server/index.ts` |
| Food logic | 2400-orb density in 6000-radius arena; orb radii [2,3,4] / values [1,3,5]; magnet radius = bodyRadius + 70; pull 90→360 px/s; 3-layer additive glow + breathing pulse | `config.ts` FOOD_*, `renderer.ts`, Skia renderers |
| Death logic | Head-vs-body kill, head-vs-head (smaller dies, within 25% both die), border = instant death; corpse = `min(pathPoints, 120)` slots split 40/30/30 large/med/small along the body arc with full score payout | `game-server/index.ts killSnake()` |
| Boost logic | 12 score/sec cost (1 point per 5 ticks @20Hz), drops 1 orb every 160 ms behind the tail | `config.ts` BOOST_*, `index.ts` boost block |
| Bot logic | 6 personalities (predator / interceptor / grazer / coiler / baiter / trapper); half the bots never boost (`BOT_NO_BOOST_FRACTION 0.5`); 20 s respawn; safe spawn 400 px | `config.ts` bot section, `bot-ai.ts` |
| Appearance | bodyRadius `3 + 2.36·ln(1+s/300) + 0.65·ln(1+s/1e5)`; bodyLength `4 + 45·ln(1+s/800)`; gradient body, eyes, name tags, boost aura | `config.ts` compute* functions |
| Background | Hex-tile floor `#161c22` base / `#0e1216` fill / `#1f2830` bevel at 26 px circumradius; red boundary ring; camera zoom `max(0.15, 2.1 − growth·0.12)` | `backgrounds.ts` bg-neon-hex |

## Controls

- Desktop: mouse steers, hold LEFT CLICK or SPACE to boost
- Mobile: drag to steer, BOOST button on the right

## Note

This file is a **test harness**, not part of the shipped game. The real game logic
lives in `website/venom-arena-server` (authoritative), `website/venom-arena-client`
(web) and `mobile-app/src/lib/offline` (app) — all three carry the same constants
in lockstep. If gameplay tuning is adjusted after playtesting, update those three
locations and keep this preview in sync so it stays a faithful tester.
