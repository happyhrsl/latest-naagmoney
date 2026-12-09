// ============================================================================
// Collision Detection — SHARED collision logic for both offline and online modes.
//
// Two detection methods, each with its own geometry:
//
//   1. SWEPT LINE CROSSING (tunneling prevention)
//      Head DOT movement line vs body SPINE segment line.
//      Catches perpendicular/angled approaches where the head passes through.
//      Exact: any crossing = death (no distance threshold needed).
//
//   2. PROXIMITY (parallel crawling detection)
//      Head CENTER vs body SPINE segment.
//      Catches parallel movement where lines don't cross but the head
//      is physically inside the other snake's body cylinder.
//      Threshold: 2*R-2 = 10px (2px grace before surfaces touch).
//
//   Head-on-head: movement line crossing only (eyes can touch, no proximity).
//
// ORDER: Head-on-head checked FIRST to prevent false double-kills on neck
// segments. Head-to-body checked SECOND, skips already-dead snakes.
// ============================================================================

import type { Snake } from './types';
import { SpatialHash, type SpatialEntity } from './spatial-hash';
import { SPAWN_PROTECTION_MS, HEAD_ON_HEAD_BOOST_WINS, HEAD_ON_BOOST_MIN_SCORE_FRACTION, SNAKE_RADIUS, SEGMENT_SPACING, SERVER_TICK_MS } from './config';
import { collectFreezeAnchors, nearestAnchorDistSq, isFreezeDistSq, type FreezeAnchor } from './freeze';
import { getBotIsHunter } from './bot-ai';
import { perfEnter, perfExit } from './perf-ticks';

// ─── PHANTOM-DEATH FIX (RC4): one-tick ghost penetration gate ─────────────────
// Per-attacker head-to-body hit streak bookkeeping. A head that penetrates a
// body for ONE tick only (network jitter, interpolation overshoot, Hermite
// approximation error vs the server's circular arc) is a GHOST — the player's
// screen showed clear space and the next snapshot pulls the head back out.
// A REAL drive-in stays inside the body for many consecutive ticks (a head
// moves only 1.6-3.2px per tick; crawlDist is ~10-15px deep).
// The online server passes a per-arena Map so a kill requires the penetration
// to PERSIST across 2 consecutive ticks (≤ SERVER_TICK_MS × 1.5 apart).
// Offline callers pass nothing and keep the instant legacy behavior.
export interface H2BHitStreak {
  lastNow: number;
  count: number;
  spawnTime: number; // bot ids are recycled (H9) — a respawned snake starts a FRESH streak
}

// ─── Types ──────────────────────────────────────────────────────────────────

/** A kill event emitted when a snake dies from collision */
export interface KillEvent {
  victimId: string;
  victimName: string;
  killerId: string;
  killerName: string;
  score: number;
  timestamp: number;
}

/** Result of a collision check pass */
interface CollisionResult {
  deadIds: Set<string>;
  killEvents: KillEvent[];
}

// ─── Constants ──────────────────────────────────────────────────────────────

const DOT_DIST_FACTOR = 0.75;
/** Head-dot offset from head center (inlined in hot loops — T3 zero-alloc). */
const DOT_OFF = SNAKE_RADIUS * DOT_DIST_FACTOR;
/** T3: single-player fallback anchor (no per-call allocation). */
const _singleAnchorScratch: FreezeAnchor[] = [{ x: 0, y: 0 }];
// Proximity uses head CENTER (not dot) against body spine.
// Head surface touches body surface when center-to-spine distance <=
// headRadius + bodyRadius. We allow 2px grace so collision triggers at
// (headR + bodyR - 2). Previously used fixed SNAKE_RADIUS=3 for BOTH
// radii, causing pass-through on larger snakes (bodyRadius grows to 10+).
// Now computed per-snake pair in the narrow phase below.
// This constant is only used as a MINIMUM threshold (for degenerate cases).
const MIN_CRAWL_HIT_DIST_SQ = (2 * SNAKE_RADIUS - 2) * (2 * SNAKE_RADIUS - 2); // 16 for R=3
/** Bots get NO spawn shield (owner directive 2026-11-28: "only real player
 *  has the shield, not bots"). Bots rely on body-aware safe-spawn placement
 *  (isSafeSpawnPos / isSafeSpawnMass in bot-ai.ts) instead of a protection
 *  window, so they can never visibly glide through bodies after spawning. */
const BOT_SPAWN_PROTECTION_MS = 0;

// ─── Module-level scratch (avoids per-tick allocation) ──────────────────────

const _scratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };
// Pre-allocated Sets/Maps — cleared each tick, never re-allocated (Issue #6 GC fix)
const _deadSnakesSet = new Set<string>();
const _hohCheckedSet = new Set<string>();
const _checkedSnakesSet = new Set<string>();
const _h2bMap = new Map<string, string>();
const _h2bOrder = new Map<string, number>(); // FIX O18: detection order per head-to-body hit
// SPAWN SHIELD: reusable set of shielded real-player ids (PASS 2 owner side)
const _shieldedOwnerIds = new Set<string>();
// PERF: Cache visualTailIdx per tick — avoids recomputing the sqrt-walk
// for the same snake in both body hash build AND narrow phase.
const _tailIdxCache = new Map<string, number>();

// ─── Visual tail boundary (matches renderer exactly) ───────────────────────
// The renderer (walkPathFixedStep) draws the body by walking the path from
// head and accumulating actual pixel distance. It stops at visualLenPx =
// computeBodyLength(score) * SEGMENT_SPACING. When a snake boosts (4 px/tick
// vs 2 px/tick), path points are further apart so fewer path indices cover
// the same visual length. This function returns the last path index whose
// segment (idx, idx+1) starts within the visual body — matching the renderer.
// Without this, collision checks invisible stretched tail during/after boost.

function getVisualTailIdx(
  getX: (i: number) => number,
  getY: (i: number) => number,
  pathLen: number,
  visualLenPx: number,
): number {
  if (pathLen < 2) return 0;
  let acc = 0;
  for (let i = 0; i < pathLen - 1; i++) {
    const dx = getX(i + 1) - getX(i);
    const dy = getY(i + 1) - getY(i);
    acc += Math.sqrt(dx * dx + dy * dy);
    if (acc > visualLenPx) return i;
  }
  return pathLen - 2;
}

// ─── 2D cross product ──────────────────────────────────────────────────────

function cross2d(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

// ─── Segment-segment intersection ──────────────────────────────────────────
// Returns true if segment (p1→p2) crosses segment (p3→p4).
// G1 (Tier-2): handles DEGENERATE segments (zero length). Frozen bots don't
// move, so their swept head line collapses to a point. A moving head's line
// must still register a hit when it passes through a frozen head's dot:
// degenerate-vs-segment becomes a point-to-segment distance test against
// SNAKE_RADIUS (the head dot's physical size). Without this, flying through
// a frozen bot's head would silently pass — a new pass-through exploit.

function segsIntersect(
  p1x: number, p1y: number, p2x: number, p2y: number,
  p3x: number, p3y: number, p4x: number, p4y: number,
): boolean {
  const d1x = p2x - p1x, d1y = p2y - p1y;
  const d2x = p4x - p3x, d2y = p4y - p3y;
  const len1Sq = d1x * d1x + d1y * d1y;
  const len2Sq = d2x * d2x + d2y * d2y;

  // Degenerate cases (frozen snakes)
  if (len1Sq < 1e-10 && len2Sq < 1e-10) {
    // Two points: collide only if effectively coincident
    const ddx = p1x - p3x, ddy = p1y - p3y;
    return ddx * ddx + ddy * ddy <= SNAKE_RADIUS * SNAKE_RADIUS;
  }
  if (len1Sq < 1e-10) {
    // Point p1 vs segment p3→p4: within head-dot radius of the other line?
    return distPointToSegSq(p1x, p1y, p3x, p3y, p4x, p4y) <= SNAKE_RADIUS * SNAKE_RADIUS;
  }
  if (len2Sq < 1e-10) {
    return distPointToSegSq(p3x, p3y, p1x, p1y, p2x, p2y) <= SNAKE_RADIUS * SNAKE_RADIUS;
  }

  const d3x = p3x - p1x, d3y = p3y - p1y;

  const denom = cross2d(d1x, d1y, d2x, d2y);
  if (Math.abs(denom) < 1e-10) return false; // parallel

  const t = cross2d(d3x, d3y, d2x, d2y) / denom;
  const u = cross2d(d3x, d3y, d1x, d1y) / denom;

  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// ─── Point-to-segment squared distance ────────────────────────────────────
// Returns the squared distance from point (px,py) to segment (ax,ay)→(bx,by).
// Used to detect parallel crawling: if a head dot stays close to a body
// segment without the movement lines actually crossing.

function distPointToSegSq(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
): number {
  const abx = bx - ax, aby = by - ay;
  const apx = px - ax, apy = py - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-10) return apx * apx + apy * apy; // degenerate segment
  let t = (apx * abx + apy * aby) / lenSq;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const cx = ax + t * abx - px;
  const cy = ay + t * aby - py;
  return cx * cx + cy * cy;
}

// ─── Collision Detection ───────────────────────────────────────────────────

/**
 * Check all snake-to-snake collisions using swept line-segment intersection.
 *
 * ORDER: Head-on-head is resolved FIRST, then head-to-body.
 * This prevents false double-kills where both snakes die from hitting
 * each other's neck segments during a head-on approach.
 *
 * @param hitStreaks PHANTOM-DEATH FIX (RC4): optional per-arena streak map.
 *   When provided (online server), a head-to-body kill only registers when
 *   the SAME attacker's head is inside SOME body for 2 consecutive ticks.
 *   One-tick ghost penetrations are forgiven. Pass undefined (offline) for
 *   the legacy instant-kill behavior.
 */
export function checkCollisions(
  snakes: Map<string, Snake>,
  bodyHash: SpatialHash,
  headHash: SpatialHash,
  now: number,
  // P2 FIX #8: Viewport culling — skip expensive narrow-phase for bot pairs
  // far from the player (player can't see them, so precision doesn't matter).
  playerX?: number,
  playerY?: number,
  // T3 (Tier-3): ALL alive real players — collision culling is measured
  // against the NEAREST player, not one arbitrary player. The online server
  // passes every connected player; with a single anchor, bots near ANOTHER
  // player were culled from the body hash entirely (pass-through hole).
  playerAnchors?: FreezeAnchor[],
  hitStreaks?: Map<string, H2BHitStreak>,
): CollisionResult {
  const scratch = _scratch;
  // FIX COLL-VIS (pass-through hole #1): raised from 4000px. At min zoom 0.15
  // a 1920px-wide screen shows a ~6400px radius, so bot-vs-bot pairs in the
  // 4000-6400px ring were on screen but skipped by the narrow phase — players
  // watched bots glide through each other without dying ("the world looks
  // fake"). 6500 covers the worst-case visible radius. BODY_HASH_RANGE below
  // already inserts bodies up to 7000px, so every body a 6500px mover can
  // reach is still in the hash — no second range change needed.
  const VIEWPORT_COLLISION_RANGE_SQ = 6500 * 6500;
  // PERF: Clear per-tick caches
  _tailIdxCache.clear();
  // Body-hash insert range optimized for 1000-bot performance:
  // Viewport at max zoom-out covers ~1800px from player center. 2500px comfortably
  // covers all on-screen and immediately incoming snakes while cutting ~88% of
  // unnecessary body-segment insertions for far-away bots across the 29,000px arena.
  const BODY_HASH_RANGE_SQ = 2500 * 2500;
  const hasPlayerRef = playerX !== undefined && playerY !== undefined;

  // T3: resolve anchor list — explicit anchors, else single player, else
  // collect from the snakes map (covers all callers).
  let anchors: FreezeAnchor[];
  if (playerAnchors !== undefined && playerAnchors.length > 0) {
    anchors = playerAnchors;
  } else if (hasPlayerRef) {
    _singleAnchorScratch[0].x = playerX!;
    _singleAnchorScratch[0].y = playerY!;
    anchors = _singleAnchorScratch;
  } else {
    anchors = collectFreezeAnchors(snakes);
  }
  const hasAnchors = anchors.length > 0;

  // ── Build body spatial hash (broad phase) ──
  perfEnter('coll.hashBuild');
  bodyHash.clear();
  scratch.radius = SNAKE_RADIUS;
  for (const [, snake] of snakes) {
    if (!snake.alive) continue;
    // FIX COLL-SPAWN (#2): bots spawn-protected for a shorter window. Players
    // keep the full SPAWN_PROTECTION_MS (spawning inside someone's body must
    // not instantly kill a human). Bots respawn constantly (8/tick at high
    // churn), so a 2s full-protection window meant freshly spawned bots were
    // ALWAYS visible gliding through bodies — the most common report of
    // "collision not working". 700ms is enough to leave a spawn point, and
    // PASS 2 below still lets a protected bot DIE if its own head crosses
    // someone's body (attacker-side), which removes the pass-through look
    // almost entirely.
    if (hasAnchors && snake.isBot) {
      const dSq = (snake as any)._anchorDistSq !== undefined
        ? (snake as any)._anchorDistSq
        : nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY);
      if (dSq > BODY_HASH_RANGE_SQ) continue;
    }
    // FIX INVISIBLE-TAIL (root cause of "boosting bot kills me with 10cm gap"):
    // The persistent cachedVisualTailIdx was only invalidated on boost STATE
    // change and score change. Between invalidations the path shifted every
    // tick (prepend + pop) while the cached index stayed frozen. During boost
    // the path points are 9.6px apart (vs 4.8px normal), so each tick of boost
    // prepends a wider segment — the TRUE visual tail index drifts DOWN by ~1
    // per tick, but the frozen cache stayed at the old (higher) value. This
    // made the collision check up to a few body segments BEYOND the visible
    // tail — old trail positions the renderer no longer draws. Players who
    // crossed behind a boosting snake's tail died from an "invisible extended
    // tail" despite a clear visible gap.
    //
    // Fix: ALWAYS recompute fresh every tick. The sqrt-walk is O(maxIdx) ≈
    // 80-170 iterations per snake — negligible at 20Hz for the online bot
    // population (<100 visible snakes). The per-tick _tailIdxCache still
    // avoids recomputing within the same tick (body hash build + narrow phase).
    const visualLenPx = snake.cachedBodyLength * SEGMENT_SPACING;
    let maxIdx = getVisualTailIdx(
      (i) => snake.path.getX(i),
      (i) => snake.path.getY(i),
      snake.path.length,
      visualLenPx,
    );
    // Safety clamp: path.getX() returns 0 for out-of-range indices, which
    // would create a phantom segment from the last real body point to the
    // arena origin (0,0) — a lethal false positive for anyone near center.
    const maxValidIdx = snake.path.length - 2;
    if (maxIdx > maxValidIdx) maxIdx = maxValidIdx;
    // Cache for narrow phase reuse (per-tick, cleared at top of checkCollisions)
    _tailIdxCache.set(snake.id, maxIdx);
    scratch.id = snake.id;
    for (let i = 1; i <= maxIdx; i++) {
      scratch.x = snake.path.getX(i);
      scratch.y = snake.path.getY(i);
      bodyHash.insert(scratch);
    }
  }

  // ── Build head hash (for head-on-head broad phase) ──
  // T3: inlined head-dot math (getHeadDot allocated {x,y} per snake per tick)
  perfExit('coll.hashBuild');
  perfEnter('coll.headHash');
  headHash.clear();
  // PERF HEAD-CULL (offline lag fix): Only heads within 2000px of player
  // anchor can ever participate in head-on-head interaction with the player or nearby bots.
  const HEAD_HASH_RANGE_SQ = 2000 * 2000;
  for (const [, snake] of snakes) {
    if (!snake.alive) continue;
    if (hasAnchors && snake.isBot) {
      const dSq = (snake as any)._anchorDistSq !== undefined
        ? (snake as any)._anchorDistSq
        : nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY);
      if (dSq > HEAD_HASH_RANGE_SQ) continue;
    }
    scratch.x = snake.path.headX + Math.cos(snake.angle) * DOT_OFF;
    scratch.y = snake.path.headY + Math.sin(snake.angle) * DOT_OFF;
    scratch.radius = SNAKE_RADIUS;
    scratch.id = snake.id;
    headHash.insert(scratch);
  }

  // Reuse pre-allocated Sets/Maps (Issue #6 GC fix)
  perfExit('coll.headHash');
  const deadSnakes = _deadSnakesSet;
  deadSnakes.clear();
  const killEvents: KillEvent[] = [];

  // ═══════════════ PASS 1: HEAD-ON-HEAD ═══════════════
  // T3 zero-alloc + freeze-aware rewrite:
  //  - head dots computed inline (getHeadDot/getPrevHeadDot allocated 2-4K
  //    {x,y} objects per tick)
  //  - pairs processed in CANONICAL order (snake.id < otherId) — the pair is
  //    seen from exactly one side, so the hohChecked Set + `${a}|${b}` string
  //    keys (~2-4K allocations/tick) are GONE. Symmetry is guaranteed: the
  //    head hash query radius is the same from both sides.
  //  - FROZEN bots skip the outer loop: they don't move, so no crossing can
  //    START from their side; movers still detect frozen heads via the hash
  //    (degenerate-segment branch in segsIntersect keeps the kill live).
  for (const [, snake] of snakes) {
    if (!snake.alive || deadSnakes.has(snake.id)) continue;
    // Per-snake spawn protection (players 2s, bots 0.7s) — a protected snake
    // cannot KILL head-on-head. (In PASS 2 a protected BOT can still die by
    // crawling into a body — see COLL-SPAWN note there.)
    if (now - snake.spawnTime < (snake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;
    if (hasAnchors && snake.isBot && !getBotIsHunter(snake.id)) {
      const isFrozen = (snake as any).isFrozen !== undefined
        ? (snake as any).isFrozen
        : isFreezeDistSq(nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY));
      if (isFrozen) continue; // frozen — no self-initiated movement, no crossings from this side
    }

    // Inline head dot (movement END point)
    const hx = snake.path.headX;
    const hy = snake.path.headY;
    const dotX = hx + Math.cos(snake.angle) * DOT_OFF;
    const dotY = hy + Math.sin(snake.angle) * DOT_OFF;

    // Inline previous head dot (movement START point)
    let prevDotX = dotX, prevDotY = dotY;
    if (snake.path.length >= 2) {
      const pX = snake.path.getX(1);
      const pY = snake.path.getY(1);
      const dx = hx - pX, dy = hy - pY;
      const pAngle = (dx * dx + dy * dy > 0.01) ? Math.atan2(dy, dx) : snake.angle;
      prevDotX = pX + Math.cos(pAngle) * DOT_OFF;
      prevDotY = pY + Math.sin(pAngle) * DOT_OFF;
    }

    const nearby = headHash.query(dotX, dotY, SNAKE_RADIUS * 4);
    for (let i = 0; i < nearby.length; i++) {
      const otherId = nearby[i].id as string;
      if (otherId === snake.id || deadSnakes.has(otherId)) continue;
      // Canonical pair order: process only from the smaller id — exactly once.
      if (!(snake.id < otherId)) continue;

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive) continue;
      // Defender spawn protection (players 2s, bots 0.7s): a protected
      // snake cannot be killed head-on-head either.
      if (now - otherSnake.spawnTime < (otherSnake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;

      // Inline other snake's head dot + prev dot
      const ohx = otherSnake.path.headX;
      const ohy = otherSnake.path.headY;
      const otherDotX = ohx + Math.cos(otherSnake.angle) * DOT_OFF;
      const otherDotY = ohy + Math.sin(otherSnake.angle) * DOT_OFF;
      let otherPrevDotX = otherDotX, otherPrevDotY = otherDotY;
      if (otherSnake.path.length >= 2) {
        const opX = otherSnake.path.getX(1);
        const opY = otherSnake.path.getY(1);
        const odx = ohx - opX, ody = ohy - opY;
        const opAngle = (odx * odx + ody * ody > 0.01) ? Math.atan2(ody, odx) : otherSnake.angle;
        otherPrevDotX = opX + Math.cos(opAngle) * DOT_OFF;
        otherPrevDotY = opY + Math.sin(opAngle) * DOT_OFF;
      }

      // Only movement line crossing — no proximity death (eyes can touch)
      if (segsIntersect(
        prevDotX, prevDotY, dotX, dotY,
        otherPrevDotX, otherPrevDotY, otherDotX, otherDotY,
      )) {
        const scoreA = snake.score;
        const scoreB = otherSnake.score;
        const aBoost = snake.boosting;
        const bBoost = otherSnake.boosting;

        // Determine winner — there is ALWAYS exactly one winner (never both die).
        // Priority: legit boost > higher score > deterministic ID tiebreaker.
        // FIX OFF-5: boost-priority is now gated — the booster must hold at
        // least HEAD_ON_BOOST_MIN_SCORE_FRACTION of the other's score, so a
        // 500-score minnow can no longer one-shot a 20K giant by holding boost.
        const boostValid = HEAD_ON_HEAD_BOOST_WINS && aBoost !== bBoost
          && (aBoost ? scoreA : scoreB) >= (aBoost ? scoreB : scoreA) * HEAD_ON_BOOST_MIN_SCORE_FRACTION;
        let winnerIsA: boolean;
        if (boostValid) {
          winnerIsA = aBoost; // boosting snake wins
        } else if (scoreA !== scoreB) {
          winnerIsA = scoreA > scoreB; // higher score wins
        } else {
          winnerIsA = snake.id < otherId; // deterministic ID tiebreaker
        }

        const victim = winnerIsA ? otherSnake : snake;
        const killer = winnerIsA ? snake : otherSnake;
        deadSnakes.add(victim.id);
        killEvents.push({ victimId: victim.id, victimName: victim.name, killerId: killer.id, killerName: killer.name, score: victim.score, timestamp: now });
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PASS 2: HEAD-TO-BODY (checked SECOND, skips head-on-head victims)
  // ══════════════════════════════════════════════════════════════════════════
  // Swept line-segment intersection + point-to-segment proximity.
  // No neck skip — ALL body segments are checked. No crawl exploit.
  // Snakes already dead from head-on-head are skipped.
  //
  // MUTUAL KILL RESOLUTION: If both A hits B's body AND B hits A's body
  // in the same tick (common in head-on approaches where each head enters
  // the other's neck zone), only the shorter snake dies. Longer snake
  // survives. Equal length = both die. This matches classic .io convention:
  // the body-owner has right-of-way; shorter snake is the aggressor.

  // Collect all head→body hits as (attackerId, bodyOwnerId, definite) tuples.
  // definite = the head CENTER's movement path (prev→cur this tick) geometrically
  // CROSSED the body spine segment (segsIntersect) — a tunneling event.
  const h2bHits: Array<[string, string, boolean]> = [];

  // E5 fix: the PASS-2 broad-phase query uses a fixed SNAKE_RADIUS*8 (+3 entity
  // radius ≈ 27px reach), but the narrow-phase crawl threshold grows with the
  // target's bodyRadius (3 + bodyR - 2). At score ≳800K, bodyRadius ≈ 23 →
  // needed reach ≈ 27.4px — the fixed query could miss a lethal crawl overlap.
  // Track the largest grown body radius once per tick and extend the query.
  let maxBodyR = SNAKE_RADIUS;
  for (const [, s] of snakes) {
    if (s.alive && (s.bodyRadius || SNAKE_RADIUS) > maxBodyR) maxBodyR = s.bodyRadius || SNAKE_RADIUS;
  }

  // SPAWN SHIELD (owner 2026-11-28): build the shielded-player id set ONCE
  // per tick. A shielded REAL PLAYER (6s after spawn):
  //   - cannot DIE  → their own head skips this whole pass (below)
  //   - cannot KILL → any head touching THEIR body passes through (pair loop)
  // Net effect: full two-sided pass-through while the shield is up.
  const shieldedOwnerIds = _shieldedOwnerIds;
  shieldedOwnerIds.clear();
  for (const [, s] of snakes) {
    if (s.alive && !s.isBot && now - s.spawnTime < SPAWN_PROTECTION_MS) {
      shieldedOwnerIds.add(s.id);
    }
  }

  for (const [, snake] of snakes) {
    if (!snake.alive || deadSnakes.has(snake.id) || (snake.isBot && (snake as any).isFrozen)) continue;
    // FIX COLL-SPAWN: spawn protection is applied ASYMMETRICALLY in PASS 2.
    //  - Only a protected PLAYER attacker skips the pass entirely (a fresh
    //    human spawn must not be killed seconds after joining).
    //  - A protected BOT whose own head crosses someone's body still DIES —
    //    previously a fresh bot was untouchable for 2 full seconds and could
    //    visibly glide straight through any snake, the #1 "collision doesn't
    //    work" report.
    //  - The body OWNER's own protection is checked in the pair loop below
    //    (a protected owner can't be hit).
    if (!snake.isBot && now - snake.spawnTime < SPAWN_PROTECTION_MS) continue;

    // T3: inlined dot math (no {x,y} allocations per snake per tick)
    const hx = snake.path.headX;
    const hy = snake.path.headY;
    const dotX = hx + Math.cos(snake.angle) * DOT_OFF;
    const dotY = hy + Math.sin(snake.angle) * DOT_OFF;
    // Head CENTER for proximity (crawl detection) — symmetric, no dot-offset bias
    const hcx = hx;
    const hcy = hy;
    let prevHcx = hcx, prevHcy = hcy;
    let prevDotX = dotX, prevDotY = dotY;
    if (snake.path.length >= 2) {
      prevHcx = snake.path.getX(1);
      prevHcy = snake.path.getY(1);
      const dx = hx - prevHcx, dy = hy - prevHcy;
      const pAngle = (dx * dx + dy * dy > 0.01) ? Math.atan2(dy, dx) : snake.angle;
      prevDotX = prevHcx + Math.cos(pAngle) * DOT_OFF;
      prevDotY = prevHcy + Math.sin(pAngle) * DOT_OFF;
    }

    // Broad phase: find which snakes have body near this head
    const nearX = (hcx + prevHcx) * 0.5;
    const nearY = (hcy + prevHcy) * 0.5;
    // E5: fixed 8× base radius was marginal vs grown crawl thresholds — extend by
    // the largest grown body radius so mega-snakes can't tunnel the broad phase.
    const nearby = bodyHash.query(nearX, nearY, SNAKE_RADIUS * 8 + (maxBodyR - SNAKE_RADIUS));
    const checkedSnakes = _checkedSnakesSet;
    checkedSnakes.clear();

    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      const otherId = entity.id as string;
      if (otherId === snake.id || checkedSnakes.has(otherId)) continue;
      checkedSnakes.add(otherId);

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive || deadSnakes.has(otherId)) continue;
      // SPAWN SHIELD: the shielded player's body cannot kill — attacker
      // passes through (owner directive: shield players "cant kill players
      // or bot and cant die ... could pass other players and bots body").
      if (shieldedOwnerIds.has(otherId)) continue;

      // P2 FIX #8 + T3: Skip expensive narrow-phase for bot-vs-bot pairs
      // where BOTH are far from EVERY player's viewport (nearest-anchor).
      if (hasAnchors && snake.isBot && otherSnake.isBot) {
        if (nearestAnchorDistSq(anchors, hcx, hcy) > VIEWPORT_COLLISION_RANGE_SQ
            && nearestAnchorDistSq(anchors, otherSnake.path.headX, otherSnake.path.headY) > VIEWPORT_COLLISION_RANGE_SQ) {
          continue;
        }
      }

      // Narrow phase: two independent detection methods.
      // Starts from segment 1 (first body point, no neck skip).
      // The visual tail index comes from the per-tick _tailIdxCache (populated
      // during body hash build above, always fresh). If the defender was
      // culled from the body hash (bot far from all players), compute on-the-fly
      // with the same fresh logic + safety clamp.
      let maxCheckIdx = _tailIdxCache.get(otherId);
      if (maxCheckIdx === undefined) {
        const visualLenPx = (otherSnake.cachedBodyLength || 1) * SEGMENT_SPACING;
        maxCheckIdx = getVisualTailIdx(
          (i: number) => otherSnake.path.getX(i),
          (i: number) => otherSnake.path.getY(i),
          otherSnake.path.length,
          visualLenPx,
        );
        // Safety clamp — same as body hash build (prevents phantom segment to origin)
        const maxValid = otherSnake.path.length - 2;
        if (maxCheckIdx > maxValid) maxCheckIdx = maxValid;
        _tailIdxCache.set(otherId, maxCheckIdx);
      }
      let hit = false;
      let definite = false; // FIX PASS-THROUGH: true when the head path CROSSED the spine
      // Multi-point swept samples of head center to prevent high-speed tunneling
      const midHcx = (prevHcx + hcx) * 0.5;
      const midHcy = (prevHcy + hcy) * 0.5;
      const q1Hcx = prevHcx + (hcx - prevHcx) * 0.25;
      const q1Hcy = prevHcy + (hcy - prevHcy) * 0.25;
      const q3Hcx = prevHcx + (hcx - prevHcx) * 0.75;
      const q3Hcy = prevHcy + (hcy - prevHcy) * 0.75;

      const otherBodyR = otherSnake.bodyRadius || SNAKE_RADIUS;
      const attackerHeadR = snake.bodyRadius || SNAKE_RADIUS;
      // FIX LAG-DEATH ("boosting bot kills me with 10cm gap") + PHANTOM-DEATH
      // FIX RC3 ("the kill zone is fatter than what I see", 2026-12-01):
      // The grace SCALES with both radii now. In ONLINE mode the player's
      // rendered head is 1-3 snapshots behind the server's authoritative head
      // (20Hz snapshots + RTT/2 + interpolation buffer = 3-13px of movement
      // the player cannot see), and the rendered tail of the OTHER snake also
      // lags. The server therefore kills on penetrations the player's screen
      // still shows as clear. The grace absorbs a bounded slice of that lag:
      // it scales with the defender's body radius (bigger bodies absorb more
      // grace — the penetration is a smaller FRACTION of the body) and with
      // the attacker's own head radius (a wide head overlapping the spine by
      // grace px still looks like a graze, not a face-plant). Paired with the
      // RC4 two-tick persistence gate (below), the effective "phantom death
      // zone" beyond the drawn body shrinks from ~25-35px to ~15-20px while
      // real drive-ins still die one tick later (50ms — imperceptible).
      const grace = otherBodyR > 5
        ? Math.min(14, 2 + (otherBodyR - 5) * 0.4 + attackerHeadR * 0.25)
        : 2;
      const crawlDist = Math.max(SNAKE_RADIUS, attackerHeadR + otherBodyR - grace);
      const crawlDistSq = crawlDist * crawlDist;
      // FIX invisible-extended-body: for big defender bodies (diameter > 9.6px =
      // the max boost step per tick), tunneling is impossible — the head can't
      // jump over a body wider than its per-tick movement. So check ONLY the
      // current head position (no swept samples). This eliminates the false
      // positive where the head's 9.6px swept path grazes a big body during
      // movement but the head isn't touching at the current position — the
      // "invisible extended body" on big/boosting snakes. For small bodies
      // (diameter <= 9.6px, i.e. otherBodyR <= 4.8), keep the 5 swept samples
      // to catch tunneling through thin bodies.
      const useSwept = otherBodyR <= 4.8;
      for (let j = 1; j <= maxCheckIdx; j++) {
        const sx = otherSnake.path.getX(j);
        const sy = otherSnake.path.getY(j);
        const ex = otherSnake.path.getX(j + 1);
        const ey = otherSnake.path.getY(j + 1);
        // PROXIMITY ONLY: head CENTER swept samples vs body SPINE segment.
        // Catches all collision types: perpendicular, angled, parallel crawling,
        // and fast-swept tunneling. The 5 samples (prev, q1, mid, q3, current)
        // span the head's full movement path this tick.
        //
        // REMOVED: segsIntersect (line crossing) check. It had NO distance
        // threshold — any geometric crossing of the head dot's line with the
        // body spine = death. This caused PHANTOM DEATHS when a big snake's
        // curved/turning spine crossed the player's path geometrically while
        // the body surfaces were far apart. Especially bad with boosting big
        // snakes (wide body sweep = more spine crossings). The proximity check
        // correctly accounts for body width (crawlDist = headR + bodyR - 2).
        //
        // FIX PASS-THROUGH (2026-12-03, user report: "I just passed the snake
        // body without dying"): the RC4 two-tick persistence gate FORGIVES a
        // boost-speed crossing of any body whose crawl band is ≤ ~2 ticks of
        // movement (crawlDist < 9.6px — ALL small and mid-size snakes): tick 1
        // the head is inside the band (hit → count 1), tick 2 it has already
        // EXITED the band (no hit) — the streak never reaches 2 and the snake
        // visibly passes straight through. The proximity path alone cannot fix
        // this without re-introducing phantom deaths, so we reintroduce a
        // CROSSING test — but ONLY on the head CENTER's actual movement path
        // THIS tick (prev→cur) against the spine SEGMENT (finite extent). A
        // crossing means the head center was ON the spine at some fraction of
        // this tick — i.e. the head physically passed through the body core
        // (surfaces overlapped by headR+bodyR) — which is unambiguous and must
        // kill IMMEDIATELY, bypassing the RC4 streak gate. The RC3 phantom
        // scenario (distant geometric graze) cannot trigger this: it used the
        // head DOT line with no extent/distance guard; here the crossing point
        // is on the segment the head actually traversed through.
        //
        // FIX CROSSING-SHADOW (2026-12-03 re-audit, simulation-proven): the
        // original fix `break`ed at the FIRST segment that hit. For a
        // perpendicular boost crossing the head's nearest segment is the one
        // just BESIDE the crossing point — its PROXIMITY test hits first
        // (definite=false), the loop breaks, and the CROSSING segment (next
        // j) is never evaluated. RC4 then forgives the 1-tick proximity and
        // the boosted head exits the crawl band on the next tick — the body
        // pass-through SURVIVED despite the crossing fix. Now: a proximity
        // hit NO LONGER breaks the scan — we keep walking the segments for a
        // definite crossing (crossing → break immediately, kill now). The
        // full-scan worst case equals the existing no-hit cost; the common
        // early-break cases (crossing found) stay early.
        if (segsIntersect(prevHcx, prevHcy, hcx, hcy, sx, sy, ex, ey)) {
          hit = true;
          definite = true;
          break;
        }
        if (distPointToSegSq(hcx, hcy, sx, sy, ex, ey) <= crawlDistSq
          || (useSwept && (
            distPointToSegSq(prevHcx, prevHcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(midHcx, midHcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(q1Hcx, q1Hcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(q3Hcx, q3Hcy, sx, sy, ex, ey) <= crawlDistSq
          ))) {
          hit = true;
          // NO break — keep scanning: a definite crossing on a later segment
          // must escalate this hit to an immediate RC4-bypassing kill.
        }
      }

      if (hit) {
        h2bHits.push([snake.id, otherId, definite]);
        break; // one kill per attacker per tick
      }
    }
  }

  // ── PHANTOM-DEATH FIX (RC4): two-tick persistence gate ──
  // Update the per-attacker streak map and keep only hits whose head
  // penetration PERSISTED from the previous tick. A one-tick ghost (network
  // jitter / interpolation overshoot pulling the true head marginally inside
  // crawlDist for a single tick) is forgiven; a real drive-in registers on
  // its second consecutive tick (50ms later — imperceptible).
  // Offline callers (hitStreaks undefined) keep the legacy instant kill.
  let effectiveHits: Array<[string, string, boolean]> = h2bHits;
  if (hitStreaks) {
    effectiveHits = [];
    for (const [attackerId, bodyOwnerId, definite] of h2bHits) {
      const attacker = snakes.get(attackerId);
      if (!attacker || !attacker.alive) continue;
      let st = hitStreaks.get(attackerId);
      if (!st || st.spawnTime !== attacker.spawnTime || now - st.lastNow > SERVER_TICK_MS * 1.5) {
        // Fresh streak: new snake, recycled id (H9), or a tick gap — the
        // head had LEFT the body in between, so the previous count resets.
        st = { lastNow: now, count: 1, spawnTime: attacker.spawnTime };
      } else {
        st.count++;
        st.lastNow = now;
      }
      hitStreaks.set(attackerId, st);
      // FIX PASS-THROUGH: a definite CROSSING (head path through the spine
      // segment this tick) kills IMMEDIATELY — the 2-tick gate exists to
      // forgive 1-tick ghost PROXIMITY grazes, not to forgive physically
      // driving through the body core in a single boosted tick.
      if (st.count >= 2 || definite) {
        effectiveHits.push([attackerId, bodyOwnerId, definite]);
      }
    }
    // Drop streaks for heads that are no longer inside any body (they exited
    // without dying — e.g. a graze). SERVER_TICK_MS × 1.5 window = the head
    // must hit again on the very next tick to keep the streak alive.
    for (const [id, st] of hitStreaks) {
      if (now - st.lastNow > SERVER_TICK_MS * 1.5) hitStreaks.delete(id);
    }
  }

  // ── Resolve head-to-body hits with mutual-kill protection ──
  const h2bMapScratch = _h2bMap;
  h2bMapScratch.clear();
  const h2bOrder = _h2bOrder;
  h2bOrder.clear();
  let h2bOrd = 0;
  for (const [attackerId, bodyOwnerId] of effectiveHits) {
    h2bMapScratch.set(attackerId, bodyOwnerId);
    h2bOrder.set(attackerId, h2bOrd++);
  }

  for (const [attackerId, bodyOwnerId] of effectiveHits) {
    const attacker = snakes.get(attackerId)!;
    const bodyOwner = snakes.get(bodyOwnerId)!;
    const reverseBodyOwnerId = h2bMapScratch.get(bodyOwnerId);
    if (reverseBodyOwnerId === attackerId) {
      // Mutual: both heads are in each other's bodies.
      // FIX MUTUAL-KILL CONSISTENCY (port from client): the server used
      // detection-ORDER (favored bots — they spawn first in the Map), but the
      // CLIENT uses SCORE (lower score dies, bigger survives — classic .io
      // rule). This divergence meant the same head-on encounter produced a
      // different survivor online vs offline → perceived as random collisions.
      // Now both use score-based → online == offline.
      const scoreA = attacker.score;
      const scoreB = bodyOwner.score;
      if (scoreA < scoreB) {
        // Attacker has lower score → attacker dies, body owner survives
        if (!deadSnakes.has(attackerId)) {
          deadSnakes.add(attackerId);
          killEvents.push({ victimId: attackerId, victimName: attacker.name, killerId: bodyOwnerId, killerName: bodyOwner.name, score: attacker.score, timestamp: now });
        }
      } else if (scoreB < scoreA) {
        // Body owner has lower score → body owner dies
        if (!deadSnakes.has(bodyOwnerId)) {
          deadSnakes.add(bodyOwnerId);
          killEvents.push({ victimId: bodyOwnerId, victimName: bodyOwner.name, killerId: attackerId, killerName: attacker.name, score: bodyOwner.score, timestamp: now });
        }
      } else {
        // Equal score: both die
        if (!deadSnakes.has(attackerId)) {
          deadSnakes.add(attackerId);
          killEvents.push({ victimId: attackerId, victimName: attacker.name, killerId: bodyOwnerId, killerName: bodyOwner.name, score: attacker.score, timestamp: now });
        }
        if (!deadSnakes.has(bodyOwnerId)) {
          deadSnakes.add(bodyOwnerId);
          killEvents.push({ victimId: bodyOwnerId, victimName: bodyOwner.name, killerId: attackerId, killerName: attacker.name, score: bodyOwner.score, timestamp: now });
        }
      }
    } else {
      // One-sided: attacker's head hit body, normal kill
      if (!deadSnakes.has(attackerId)) {
        deadSnakes.add(attackerId);
        killEvents.push({ victimId: attackerId, victimName: attacker.name, killerId: bodyOwnerId, killerName: bodyOwner.name, score: attacker.score, timestamp: now });
      }
    }
  }

  return { deadIds: deadSnakes, killEvents };
}
