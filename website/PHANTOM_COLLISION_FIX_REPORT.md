# PHANTOM COLLISION FIX — "the tail passed, the way was clear, and I still died"

Date: 2026-12-01
Repos: website (this repo) + application (naagmoney-native)
Scope: online mode (game server + web/app client) and offline rendering.

For months the game had "phantom deaths": a big snake (5K, 12K+ score) passes,
its tail is visually gone, the player drives forward into empty-looking space
and dies anyway. Other players and bots died the same way. This document
explains, in simple words, how the collision code works, exactly which four
bugs caused the phantom deaths, and what each fix does.

---

## PART 1 — How collision works today (each piece explained)

### 1. Movement and the "path" (the body trail)
- The server moves every snake head 20 times per second (one "tick" = 50ms).
- Every tick, the new head position is PREPENDED to a trail buffer
  (`PathBuffer`, in `venom-arena-server/src/lib/snake/pool.ts`).
  Index 0 = head, index N = tail tip.
- The buffer is trimmed to slightly more than the snake's visual body length,
  so the trail never grows forever.
- Body thickness (`bodyRadius`) and body length (`cachedBodyLength`) are
  computed from score (`computeBodyRadius` / `computeBodyLength` in
  `venom-arena-server/src/lib/snake/config.ts`). A 12K snake is 128 segments
  = 1024px of body.

### 2. How far the body reaches (the hitbox tail)
- `getVisualTailIdx()` in `venom-arena-server/src/lib/snake/collision.ts`
  walks the trail from the head, adding REAL pixel distances, until it
  reaches `bodyLength × SEGMENT_SPACING (8px)` of arc. That index is the
  last segment the collision system treats as body — it matches what the
  renderer draws.
- The renderer (`walkPathFixedStep` in
  `venom-arena-client/src/components/game/render-snake-atlas.tsx`) walks the
  same arc length to draw the body.

### 3. The two collision passes (every tick, in `checkCollisions`)
- PASS 1 — head-on-head: two head "dots" crossing = the higher score (or a
  valid booster) wins, the other dies.
- PASS 2 — head-to-body: for every snake, take its head position and check
  the distance from the head to EVERY body segment of every nearby snake
  (found fast through a spatial hash built fresh each tick). If the distance
  is inside `crawlDist = headRadius + bodyRadius - grace`, the head dies.
  `grace` is forgiveness in pixels: the head must push slightly INTO the body
  before dying.

### 4. Who decides death (authority)
- The SERVER is the only judge. The client never kills locally — it only
  shows the death the server reports (`matchEnd` message).
- The client draws the world from snapshots. The server sends 20 snapshots
  per second, but they arrive with network delay (usually 50–150ms late), so
  the player's screen always shows the recent past, not "now".

---

## PART 2 — The four root causes of phantom deaths

### RC1 — THE VANISH BUG (server visibility measured from the HEAD only)
`game-server/index.ts` had: a snake is in your snapshot only if its HEAD is
within `SNAKE_VIS_RANGE = 4000px` of you. A 12K snake's head can be at 4100px
while its 1024px body is still next to you. At that moment the server stopped
sending the snake, and the client DELETED it completely (path + rendering) —
the tail vanished from your screen while the server hitbox stayed alive.
You drove into "clear" space and died on an invisible body. This bug also
fired whenever a snapshot was dropped (worker overload / WS backpressure /
the 35-visible-snake cap culls by head distance).

### RC2 — THE INVISIBLE TAIL AFTER MEALS (renderer smoothing bug)
The renderer smooths the drawn body length (`getSmoothedMaxSegs`, 10% per
frame lerp) to avoid score jitter. But when a snake eats — especially a
corpse (5K → 12K in one tick) — the SERVER hitbox extends backward instantly
while the drawn body needed ~0.4–1s to catch up. For up to a second there
were hundreds of px of REAL hitbox body drawn as EMPTY space behind the tail.
Crossing that strip = death in clear space. This bug existed in BOTH repos,
offline AND online (the same renderer code is shared).

### RC3 — THE KILL ZONE WAS FATTER THAN WHAT YOU SEE (latency stack)
The server kills when the TRUE head is within `crawlDist` (~17px for a 5K
head vs a 12K body) of the body spine. But your screen shows the past:
your true head is 3–13px deeper than you see (20Hz snapshots + network delay
+ interpolation). So you needed a visible gap of ~25–35px to be safe, while a
human judges "clear" much earlier. Deaths felt like they happened in clear
space. Worst while boosting (the head moves 9.6px per tick).

### RC4 — ONE-TICK GHOST PENETRATIONS (no persistence check)
One bad tick (late snapshot, interpolation overshoot, Hermite curve
approximation vs the server's circular arc) could push the true head inside
`crawlDist` for a SINGLE tick — instant death, then your screen showed the
head back OUTSIDE the body. A real drive-in stays inside for many ticks
(the head moves only 4.8–9.6px per tick, crawlDist is ~14px deep). There was
no "did this contact persist?" check — every one-tick ghost was a death.

---

## PART 3 — The fixes (each one explained)

### FIX 1 (RC1) — Body-aware visibility — `game-server/index.ts`, both
broadcast paths (`broadcastSnapshots` + `broadcastHeadOnlySnapshots`)
- Before: visible while `headDist < 4000`.
- Now: visible while `headDist < 4000 + bodyLength` (that snake's own
  `bl × SEGMENT_SPACING` — the exact hitbox bound collision walks).
- The spatial-hash query radius was extended to `4000 + 3500` so far-head
  giants are returned by the hash first; the per-snake filter is exact.
- Why it is safe: triangle inequality — if any body point is within 4000px
  of you, the head is within `4000 + bodyLength`, so this filter can NEVER
  hide a lethal body. The 35-snake cap still bounds bandwidth, and big
  snakes (score >= 2000) are already prioritized in that cap.

### FIX 2 (RC1 defense-in-depth) — 600ms vanish grace in the client
`venom-arena-client/src/lib/remote-snake-manager.ts` (and the app copy):
a snake missing from ONE snapshot is now HELD frozen for 600ms (~12 missed
snapshots) before deletion. Safe direction: the real hitbox can only move
AWAY from a frozen drawing, so a held snake can never kill you "invisible".

### FIX 3 (RC2) — Growth snaps, shrink lerps — the renderer
`render-snake-atlas.tsx` (website) + `snake-render-core.ts` (app):
`getSmoothedMaxSegs` now SNAPS to the true hitbox length the moment the body
grows (the trail buffer already holds the true path, so drawing it is
honest). Only SHRINKING keeps the 10%/frame lerp — shrink lag leaves the
drawn body slightly LONGER than the hitbox (the safe direction) and keeps
boost-burn shrink smooth.

### FIX 4 (RC3) — Bigger, two-sided grace — `collision.ts`
- Before: `grace = min(10, 2 + (bodyR-5) * 0.35)` — defender radius only.
- Now: `grace = min(14, 2 + (bodyR-5) * 0.4 + attackerHeadR * 0.25)`.
- Effect (5K head vs 12K body): kill distance 17.25px → 14.46px. The
  "phantom zone" beyond the drawn body shrinks by ~3px, and it scales for
  bigger heads/bodies.

### FIX 5 (RC4) — Two-tick persistence gate — `collision.ts` + server wiring
- `checkCollisions` takes an optional per-arena streak map
  (`H2BHitStreak`: lastNow, count, spawnTime).
- A head-to-body hit now only kills when the SAME attacker's head is inside
  SOME body for 2 CONSECUTIVE ticks (≤ 75ms apart). Tick 1 = forgiven.
  Tick 2 = dead (50ms later — imperceptible).
- A head that exits the body resets the streak; recycled bot ids start
  fresh (spawnTime is part of the entry).
- Head-on-head (PASS 1) and boundary deaths stay instant.
- Offline callers pass no map → legacy instant behavior, unchanged.
- Server passes `this._h2bStreaks` (per arena) in `tick()`.

---

## PART 4 — Where each change lives

| Fix | Website repo | App repo |
|-----|--------------|----------|
| RC1 body-aware visibility | `venom-arena-server/src/game-server/index.ts` (both broadcast paths) | same server (app connects to it) |
| RC1 vanish grace 600ms | `venom-arena-client/src/lib/remote-snake-manager.ts` | `src/lib/game/remote-snake-manager.ts` |
| RC2 growth snap | `venom-arena-client/src/components/game/render-snake-atlas.tsx` | `src/lib/game/snake-render-core.ts` |
| RC3 grace scaling | `venom-arena-server/src/lib/snake/collision.ts` | offline collision unchanged (no network lag offline) |
| RC4 persistence gate | `venom-arena-server/src/lib/snake/collision.ts` + `game-server/index.ts` | same server |

DEPLOY NOTE: the server fixes are inside the game server (this repo's
`venom-arena-server/`). The app's ONLINE mode uses the same game server —
the server must be redeployed for the app to benefit. The app's OFFLINE mode
had no server-side component; its phantom deaths came from RC2 and are fixed
by the renderer change in `src/lib/game/snake-render-core.ts`.

---

## PART 5 — Test evidence (6 rounds, all real runs)

1. `venom-arena-server/scripts/phantom-collision-audit.ts` (NEW harness):
   10/10 PASS — grace shrinks kill zone 17.25→14.46px; 1-tick ghost forgiven;
   2-tick real drive-in dies; graze-exit never kills; streak resets after a
   gap; far-head near-body giant stays visible; triangle-inequality worst
   case covered.
2. App `scripts/bot-death-audit.ts 7 practice-easy` — runs clean, 0 spawn
   kills, all deaths honest rams (no regression from this change).
3. Live server (LOAD_TEST_MODE, 500 bots) + `online-bot-test.ts 3003 tier-1`:
   ALL CHECKS PASSED (auth, join, 1199 snapshots, shield, density avg 11.5).
4. Live 130s run tier-1: ALL CHECKS PASSED + kill events broadcast through
   the persistence gate + 0 slow ticks + 0 errors.
5. Live tier-2: ALL CHECKS PASSED (kill event broadcast, avg 11.2 bots near
   player) + app audit seed 11: no regression (honest rams only).
6. Verified-fresh-boot tier-1: ALL CHECKS PASSED, 0 errors in server log.
   Plus: `tsc --noEmit` clean (server + app), eslint clean on every changed
   file.

---

# PART 6 — BOT DODGE FIXES (V5.3/V5.4) — "bots do not even try to avoid collision"

Owner report after deploying the earlier bot commits: bots still hit players'
bodies, other bots, and each other — "they do not even try to avoid collision
and save their head". A fresh instrumented audit (a per-tick trace of every
dying bot's brain decisions) found and fixed four REAL mechanisms:

## RC-B1 — TWO HEADS CANCELLED THE ESCAPE (sequential repulsion)
The old head-repulsion steered the bot away from each nearby head ONE BY ONE.
With two heads on opposite sides the two steers pulled the escape angle in
opposite directions and CANCELLED — the trace literally showed
`repel d=98 -> 0.30` then `repel d=122 -> -0.09` (back where it started), so
the bot drove straight BETWEEN the two threats and clipped one.
FIX (V5.3): the repulsion is now VECTOR-SUMMED — all nearby heads push as
weighted 2D vectors and the bot steers along the combined away-direction
(the bisector for a flanking pair). Closer head = stronger push.

## RC-B2 — THE U-TURN THAT NEVER HAPPENED (knife-edge wrap)
When the danger sat directly BEHIND the bot, the escape direction was exactly
±180° from the current heading. The shortest-path angle lerp is numerically
ambiguous there (it can wrap either way), so the bot jittered instead of
turning and a chaser behind simply ran it down.
FIX (V5.3): when the escape points backward, the bot commits to a fixed
sideway-back escape (~151°) on its id-parity side — paired bots break to
opposite sides and the turn always lands.

## RC-B3 — THE FOOD-ANCHOR SPIRAL RETURNED AFTER EVERY ESCAPE
The panic latch silences goal steering for 15 ticks (0.25s) while escaping.
But the moment it expired, the personality re-anchored the bot onto the SAME
contested food cluster next to the threat it just fled — the escape spiralled
back into danger until a clip. (The death evidence: same-age bot pairs from
the same spawn cluster converging on one orb.)
FIX (V5.3): THREAT MEMORY — when the reflex fires, the bot remembers WHERE
the danger was for ~2 seconds; food-cluster goals within 260px of the
remembered spot are skipped, so the bot leaves the contested area instead of
spiralling back into it.

## RC-B4 — THE COIL WAS A DEATH TRAP (the big one)
The audit instrumented the AI state of every dying bot in its final second.
RESULT: 10 out of 10 remaining bot-vs-bot victims were COILED (curled in the
defensive orbit) at the moment of death. The coil-orbit only steers the bot's
own curl — it never watches threats — so a coiled bot was a blind, slow-
moving target that any passing head or body could clip. The bot LOOKED like
it was "sitting there not even trying" — because it was blind by design.
This matches the owner's complaint exactly.
FIX (V5.4): COIL THREAT AWARENESS — a coiled bot now watches for a foreign
head inside 90px or a foreign body segment inside 40px of its head, and BREAKS
the coil the instant one approaches: it steers straight away from the threat
(with the same U-turn commitment rule) and re-coiling is suppressed for ~0.8s
so the detect cycle cannot re-form the coil inside the same danger zone. The
coil stays a defense; it is no longer a death trap.

## Where the fixes live (identical logic in all 3 brains)
| Fix | App (offline) | Website practice | ONLINE server |
|-----|---------------|------------------|---------------|
| RC-B1 vector repulsion | src/lib/offline/bot-ai.ts | venom-arena-client/src/lib/snake/bot-ai.ts | venom-arena-server/src/lib/snake/bot-ai.ts |
| RC-B2 U-turn commitment | same file | same file | same file |
| RC-B3 threat memory | same file + food goals | same | same |
| RC-B4 coil break | same file | same | same |

## Test evidence for Part 6 (all real runs, results in tool-results/)
1. App death audit seeds 7/11/21/42/99 practice-easy — TOTAL bot deaths 0 in
   every run (was 4-14 per run before; was 35-43 per run on v4).
2. App death audit practice-medium and practice-hard — 0 deaths.
3. The audit's own quality bars: "avoidable deaths minority" now PASSES
   (0/0) — this line had FAILED for months.
4. Website practice brain audit seeds 7/11/42 — 0, 1, 0 deaths per 120s.
5. Live online server (LOAD_TEST_MODE, 500 bots): tier-1 ALL CHECKS PASSED
   (auth, join, 1198 snapshots, 6s spawn shield, density avg 13.3, constant
   action 100%); tier-2 PASSED on fresh boot and rerun; zero errors in the
   server log across all runs.
6. World-activity probe: bots still eat (827 orbs/60s), grow (avg score 715),
   stay near the player (143-145 awake bots), and can still kill the player —
   only the mutual rams are gone.
7. tsc clean on all three repos' changed files; eslint clean on every changed
   website file.
