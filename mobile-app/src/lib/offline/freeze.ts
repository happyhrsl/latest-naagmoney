// ============================================================================
// G1: BOT HARD FREEZE (Tier-2 flagship optimization)
// ============================================================================
// Bots farther than BOT_FREEZE_DIST from EVERY real player are FROZEN:
//   - no AI (not even lite AI)
//   - no movement (moveSnake skipped)
//   - no food eating / magnet pulls
//   - no score growth
// They are static world geometry until a player comes within range.
//
// WHY: with 999 bots spread over a 29,000px-radius map, >90% are beyond the
// ~2000px view distance at any moment. Skipping their per-tick simulation
// removes the dominant offline/server cost (moveSnake xN, headHash inserts,
// eating queries) while being invisible to players — frozen bots are outside
// everyone's view.
//
// RULES:
//   - Reference = NEAREST ALIVE REAL PLAYER (multiplayer-safe: the online
//     server hosts many players; freezing relative to one arbitrary player
//     would freeze bots that sit next to another player).
//   - Hunter bots (bot-ai isHunter) are EXEMPT — they hunt the player from
//     anywhere on the map; freezing them would break that behavior. Callers
//     check hunter status via bot-ai (getBotIsHunter) so this module stays
//     dependency-free (no import cycles).
//   - When NO player is alive, ALL non-hunter bots freeze (nothing is visible
//     anyway — death screen / empty server). Hunters keep wandering.
//   - Frozen snakes that end up OUTSIDE the pulsing boundary still die —
//     callers apply the boundary check cheaply (distSq vs radiusSq).
//
// This module is pure: imports only types, safe for engine / bot-ai /
// collision / game-server to share without cycles.
// ============================================================================

import type { Snake } from './types';
import { nowMs } from './now'; // V4: dead-anchor time cap (tiny, dependency-free)

// ─────────────────────────────────────────────────────────────────────────────
// P0-GAMESERVER Part 2 (AUDIT-BOT-PLAYER-COEXIST Finding 3): the adaptive
// formula `Math.sqrt(mapArea / numPlayers) * 1.5` had its polarity INVERTED.
// It GREW the freeze radius as player count grew, which means a bot had to
// be FARTHER from EVERY player to freeze → fewer bots froze → MORE bots ran
// `moveSnake` every tick → CPU explosion at ≥2 real players. With 100
// players on a 29000px-radius map, ZERO bots froze (the radius exceeded the
// map diameter). The sandbox perf baseline (17-25 ms at 999 bots) was
// measured at 1 player with the legacy 2000 px freeze effective — it does
// NOT hold once a second player joins.
//
// Fix: replaced with a FIXED 2000 px threshold (= BOT_FREEZE_MIN_DIST_SQ).
// With N players spread across a large map, the average nearest-player
// distance is ~5000 px at 100 players, so the MAJORITY of bots are
// >2000 px from EVERY player → frozen → static world geometry. This
// restores the perf baseline for mixed bot+player arenas.
// ─────────────────────────────────────────────────────────────────────────────

/** Minimum freeze radius (world px). Used as the FIXED freeze threshold.

BOT FUN FIX (owner 2026-11-28: "bots are far from players, game feels boring"):
the old 2000 px freeze put ~98% of the map's bots to sleep and they could
NEVER come back (frozen bots skip AI + movement entirely). 4500 px keeps the
CPU guard (bots beyond 4500 of every player still freeze — that is the
majority on a 12000 px map) while waking the 2000-4500 shell so bots can
actually drift toward the player (population-ring pull in bot-ai).

PERF RESTORE (2026-12-11, live-site profiling): the "no freeze" experiment
(BOT_FREEZE_MIN_DIST = Infinity + isFreezeDistSq() stubbed false) made ALL
500 bots simulate every tick on the main thread — measured 50-130 ms
long tasks EVERY tick window in offline mode on naagmoney.com, which is the
reported "offline mode lags / snake slows down". The wake shell is kept
GENEROUS so the world still feels alive where the player can see it:
- 6000 px = bots fully simulated (AI, movement, eating, kills)
  — beyond the worst-case visible radius at min camera zoom (0.15):
    a 1920 px screen shows ~6400 px, so 6000 covers essentially the whole
    visible ring; only truly off-screen bots sleep.
- Frozen bots are static geometry — invisible to every player, so freezing
  them cannot change anything a player sees.
- Frozen bots OUTSIDE the pulsing boundary still die (callers apply the
  cheap boundary check), so the population stays organic.
*/
const BOT_FREEZE_MIN_DIST = 6000;
const BOT_FREEZE_MIN_DIST_SQ = BOT_FREEZE_MIN_DIST * BOT_FREEZE_MIN_DIST;

/**
 * Compute the freeze distance² for the current player count.
 * Fixed 6000 px per the live-site perf profile above.
 */
export function computeFreezeDistSq(_mapArea: number, _numPlayers: number): number {
  return BOT_FREEZE_MIN_DIST_SQ;
}

/** Freeze threshold (world px). */
export const BOT_FREEZE_DIST = BOT_FREEZE_MIN_DIST;

export interface FreezeAnchor {
  x: number;
  y: number;
}

// Scratch reused per collection — valid until the next collectFreezeAnchors()
// call. Each consumer collects once per tick and finishes using the array
// before any other consumer collects, so sharing is safe and zero-alloc.
const _anchors: FreezeAnchor[] = [];

/**
 * Collect alive real players as freeze anchors (offline: 1 player;
 * online server: every connected alive player).
 * Accepts either the snakes Map or a values() iterable.
 * Reuses a scratch array — do NOT retain the returned array across calls.
 */
export function collectFreezeAnchors(snakes: Map<string, Snake> | Iterable<Snake>): FreezeAnchor[] {
  _anchors.length = 0;
  const it = snakes instanceof Map ? snakes.values() : snakes;
  let deadPlayerHead: FreezeAnchor | null = null;
  for (const s of it) {
    if (s.isBot || !s.isPlayer) continue;
    if (s.alive) {
      const x = s.path.headX;
      const y = s.path.headY;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      _anchors.push({ x, y });
    } else if (!deadPlayerHead) {
      // FIX OFF-15: remember where the player DIED — during the 5s
      // elimination screen the old code returned zero anchors, so EVERY bot
      // hard-froze mid-chase while the killer's red highlight kept animating
      // (the world read as a frame hitch). Anchoring on the death spot keeps
      // the surrounding arena alive through the death flow.
      const x = s.path.headX;
      const y = s.path.headY;
      if (Number.isFinite(x) && Number.isFinite(y)) deadPlayerHead = { x, y };
    }
  }
  if (_anchors.length === 0 && deadPlayerHead) {
    // V4 FIX: the death anchor had NO TIME LIMIT — a dead-but-present player
    // kept the whole neighborhood awake FOREVER (death audit: hundreds of
    // bot-vs-bot kills around a ghost position long after the player died).
    // The anchor's job is only to keep the world alive through the ~5s
    // elimination screen. After that, freeze everything again.
    const key = `${Math.round(deadPlayerHead.x)}:${Math.round(deadPlayerHead.y)}`;
    const now = nowMs();
    let firstSeen = _deadAnchorSeen.get(key);
    if (firstSeen === undefined) {
      firstSeen = now;
      _deadAnchorSeen.clear(); // one dead head is enough; reset stale keys
      _deadAnchorSeen.set(key, firstSeen);
    }
    if (now - firstSeen <= DEAD_ANCHOR_MAX_MS) {
      _anchors.push(deadPlayerHead);
    }
  }
  return _anchors;
}

/** V4: how long a dead player's death spot keeps bots awake (elimination
 *  screen length). After this, bots refreeze — no endless ghost wars. */
const DEAD_ANCHOR_MAX_MS = 6000;
const _deadAnchorSeen = new Map<string, number>();

/**
 * Squared distance from (x, y) to the NEAREST anchor.
 * Returns Infinity when there are no anchors (no alive players).
 * AUDIT FIX 2026-09-14: accepts dynamic freezeDistSq for adaptive scaling.
 */
export function nearestAnchorDistSq(anchors: FreezeAnchor[], x: number, y: number, freezeDistSq?: number): number {
  const threshold = freezeDistSq ?? BOT_FREEZE_MIN_DIST_SQ;
  let best = Infinity;
  for (let i = 0; i < anchors.length; i++) {
    const dx = anchors[i].x - x;
    const dy = anchors[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      // Early break: if any anchor is already within freeze radius, bot will NOT freeze
      if (best <= threshold) return best;
    }
  }
  return best;
}

/**
 * Find the nearest anchor and write its coordinates into out (mutated).
 * Returns the squared distance (Infinity when no anchors; out untouched then).
 * Used where callers need both the distance AND the nearest player position
 * (e.g. hunter steering in bot AI).
 */
export function nearestAnchor(
  anchors: FreezeAnchor[], x: number, y: number,
  out: { x: number; y: number },
): number {
  let best = Infinity;
  let bx = 0, by = 0;
  for (let i = 0; i < anchors.length; i++) {
    const dx = anchors[i].x - x;
    const dy = anchors[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < best) { best = d; bx = anchors[i].x; by = anchors[i].y; }
  }
  if (Number.isFinite(best)) { out.x = bx; out.y = by; }
  return best;
}

/**
 * G1 core predicate: is a bot at distSq from its nearest player frozen?
 * Hunter exemption is applied by CALLERS (they know bot identity).
 * AUDIT FIX 2026-09-14: accepts dynamic freezeDistSq for adaptive scaling.
 */
export function isFreezeDistSq(distSq: number, freezeDistSq?: number): boolean {
  // Offline passes a view-based radius (single player); otherwise the
  // multiplayer default applies.
  return distSq > (freezeDistSq ?? BOT_FREEZE_MIN_DIST_SQ);
}
