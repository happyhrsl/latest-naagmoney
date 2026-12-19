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
import { SPAWN_PROTECTION_MS, HEAD_ON_HEAD_BOOST_WINS, HEAD_ON_BOOST_MIN_SCORE_FRACTION, SNAKE_RADIUS, computeVisualBodyPx } from './config';
import { collectFreezeAnchors, nearestAnchorDistSq, isFreezeDistSq, type FreezeAnchor } from './freeze';
import { getBotIsHunter } from './bot-ai';
import { perfEnter, perfExit } from './perf-ticks';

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
  // PERF (2026-12-12, __PERF profile: coll.hashBuild = 2.05ms/tick = 46%
  // of the whole 4.5ms tick): rebuild the BODY hash every other tick. A
  // body point is at most BOOST_SPEED (6.9px) stale after one tick, while
  // the hash samples bodies every ~30px of arc and query pads by
  // cell+radius — a 6.9px staleness never moves a body point out of its
  // query neighborhood, so head-to-body hits stay exact. The HEAD hash (the
  // fast movers, the actual killers) is still rebuilt EVERY tick below.
  // Caller passes the game tickCount; default -1 = every call (server path
  // unchanged).
  tickCount: number = -1,
): CollisionResult {
  const rebuildBodyHash = tickCount < 0 || tickCount % 2 === 0;
  const scratch = _scratch;
  // FIX COLL-VIS (pass-through hole #1): raised from 4000px. At min zoom 0.15
  // a 1920px-wide screen shows a ~6400px radius, so bot-vs-bot pairs in the
  // 4000-6400px ring were on screen but skipped by the narrow phase — players
  // watched bots glide through each other without dying ("the world looks
  // fake"). 6500 covers the worst-case visible radius. BODY_HASH_RANGE below
  // already inserts bodies up to 7000px, so every body a 6500px mover can
  // reach is still in the hash — no second range change needed.
  // PERF: Clear per-tick caches
  _tailIdxCache.clear();
  const hasPlayerRef = playerX !== undefined && playerY !== undefined;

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
  void hasAnchors;

  // ── Build body spatial hash (broad phase) — ALL 500 active snakes ──
  // PERF (2026-12-12): only on rebuildBodyHash ticks (see the tickCount
  // param). On skip ticks the hash still holds the previous tick's points —
  // positions are ≤6.9px stale, well inside the query padding, so collision
  // exactness is unaffected.
  perfEnter('coll.hashBuild');
  if (rebuildBodyHash) {
  bodyHash.clear();
  for (const [, snake] of snakes) {
    if (!snake.alive) continue;
    const visualLenPx = computeVisualBodyPx(snake.score);
    let maxIdx: number;
    if ((snake as any)._cachedTailFresh && (snake as any)._cachedTailMaxIdx !== undefined) {
      maxIdx = (snake as any)._cachedTailMaxIdx;
      (snake as any)._cachedTailFresh = false;
    } else {
      maxIdx = getVisualTailIdx(
        (i) => snake.path.getX(i),
        (i) => snake.path.getY(i),
        snake.path.length,
        visualLenPx,
      );
      const maxValidIdx = snake.path.length - 2;
      if (maxIdx > maxValidIdx) maxIdx = maxValidIdx;
      (snake as any)._cachedTailMaxIdx = maxIdx;
      (snake as any)._cachedTailScore = snake.score;
    }
    _tailIdxCache.set(snake.id, maxIdx);
    const sid = snake.id;
    const sr = snake.bodyRadius || SNAKE_RADIUS;
    // PERF (2026-12-11, big-snake tick cost): the hash stride was index-based
    // (5) — a 20K-score snake's body is ~190 segments = ~38 inserts, and 500
    // bots add thousands of insertPoint calls per tick (~3ms). The collision
    // broad phase only needs ARCOVERAGE: one sampled point per ~bodies'
    // radius-worth of arc. Segment spacing is r*0.55, so a stride of
    // ceil(r*0.55 / 30) ≈ one point per 30px of body keeps queryForeign's
    // radius+entity.r overlap test exact (points 30px apart can never hide a
    // head whose hit radius is ≥ 30px). Big snakes sample every ~5th-8th seg
    // instead of every 5th, bots every 3rd-5th — measured ~45% fewer inserts.
    const segArc = Math.max(4, sr * 0.55);
    let hashStride = Math.max(3, Math.ceil(30 / segArc));
    if (maxIdx > 24 && hashStride < 5) hashStride = 5;
    for (let i = 1; i <= maxIdx; i += hashStride) {
      bodyHash.insertPoint(snake.path.getX(i), snake.path.getY(i), sid, i, sr);
    }
    if (maxIdx >= 2 && (maxIdx - 1) % hashStride !== 0) {
      bodyHash.insertPoint(snake.path.getX(maxIdx), snake.path.getY(maxIdx), sid, maxIdx, sr);
    }
  }
  } // end if (rebuildBodyHash)

  // ── Build head hash (for head-on-head broad phase) ──
  // Uses actual head centers (no forward DOT_OFF whisker) so Neon Serpents close calls work.
  perfExit('coll.hashBuild');
  perfEnter('coll.headHash');
  headHash.clear();
  scratch.segIdx = -1;
  for (const [, snake] of snakes) {
    if (!snake.alive) continue;
    scratch.x = snake.path.headX;
    scratch.y = snake.path.headY;
    scratch.radius = SNAKE_RADIUS;
    scratch.id = snake.id;
    headHash.insert(scratch);
  }

  perfExit('coll.headHash');
  const deadSnakes = _deadSnakesSet;
  deadSnakes.clear();
  const killEvents: KillEvent[] = [];

  // ═══════════════ PASS 1: HEAD-ON-HEAD (core overlap only — eyes/noses can graze) ═══════════════
  for (const [, snake] of snakes) {
    if (!snake.alive || deadSnakes.has(snake.id)) continue;
    if (now - snake.spawnTime < (snake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;
    if (hasAnchors && snake.isBot && !getBotIsHunter(snake.id)
        && isFreezeDistSq(nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY))) {
      continue;
    }

    const hx = snake.path.headX;
    const hy = snake.path.headY;
    let prevHx = hx, prevHy = hy;
    if (snake.path.length >= 2) {
      prevHx = snake.path.getX(1);
      prevHy = snake.path.getY(1);
    }
    const rA = snake.bodyRadius || SNAKE_RADIUS;

    const nearby = headHash.queryForeign(hx, hy, rA * 2 + 24, snake.id);
    for (let i = 0; i < nearby.length; i++) {
      const otherId = nearby[i].id as string;
      if (otherId === snake.id || deadSnakes.has(otherId)) continue;
      if (!(snake.id < otherId)) continue;

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive) continue;
      if (now - otherSnake.spawnTime < (otherSnake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;

      const ohx = otherSnake.path.headX;
      const ohy = otherSnake.path.headY;
      let otherPrevHx = ohx, otherPrevHy = ohy;
      if (otherSnake.path.length >= 2) {
        otherPrevHx = otherSnake.path.getX(1);
        otherPrevHy = otherSnake.path.getY(1);
      }
      const rB = otherSnake.bodyRadius || SNAKE_RADIUS;
      // Neon Serpents forgiving core contact (0.3*rA + 0.3*rB) — no forward whisker
      const coreDist = rA * 0.3 + rB * 0.3;
      const coreDistSq = coreDist * coreDist;

      if (
        distPointToSegSq(hx, hy, otherPrevHx, otherPrevHy, ohx, ohy) <= coreDistSq ||
        distPointToSegSq(ohx, ohy, prevHx, prevHy, hx, hy) <= coreDistSq ||
        segsIntersect(prevHx, prevHy, hx, hy, otherPrevHx, otherPrevHy, ohx, ohy)
      ) {
        const scoreA = snake.score;
        const scoreB = otherSnake.score;
        const aBoost = snake.boosting;
        const bBoost = otherSnake.boosting;

        const boostValid = HEAD_ON_HEAD_BOOST_WINS && aBoost !== bBoost
          && (aBoost ? scoreA : scoreB) >= (aBoost ? scoreB : scoreA) * HEAD_ON_BOOST_MIN_SCORE_FRACTION;
        let winnerIsA: boolean;
        if (boostValid) {
          winnerIsA = aBoost;
        } else if (scoreA !== scoreB) {
          winnerIsA = scoreA > scoreB;
        } else {
          winnerIsA = snake.id < otherId;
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

  // Collect all head→body hits as (attackerId, bodyOwnerId) pairs
  const h2bHits: Array<[string, string]> = [];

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
    const attackerHeadR = snake.bodyRadius || SNAKE_RADIUS;
    const nearby = bodyHash.queryForeign(nearX, nearY, attackerHeadR * 0.7 + maxBodyR * 0.85 + 24, snake.id);
    const checkedSnakes = _checkedSnakesSet;
    checkedSnakes.clear();

    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      const otherId = entity.id as string;
      if (otherId === snake.id || checkedSnakes.has(otherId)) continue;

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive || deadSnakes.has(otherId)) continue;
      if (shieldedOwnerIds.has(otherId)) continue;

      const otherBodyR = otherSnake.bodyRadius || SNAKE_RADIUS;
      // HITBOX FIX (2026-12-14, owner: "only dies when the eye area touches
      // the body"): the old 0.3·rA + 0.75·rB let the head sink more than half
      // way into a body before counting. Death now happens on a clear touch
      // (≈ 30% of the summed radii of visible overlap), the way slither.io feels.
      const crawlDist = Math.max(4, attackerHeadR * 0.7 + otherBodyR * 0.85);
      const coarseMax = crawlDist + 42;
      const cdx = entity.x - nearX;
      const cdy = entity.y - nearY;
      if (cdx * cdx + cdy * cdy > coarseMax * coarseMax) continue;

      let maxCheckIdx = _tailIdxCache.get(otherId);
      if (maxCheckIdx === undefined) {
        const vlPx = computeVisualBodyPx(otherSnake.score);
        maxCheckIdx = getVisualTailIdx(
          (idx: number) => otherSnake.path.getX(idx),
          (idx: number) => otherSnake.path.getY(idx),
          otherSnake.path.length,
          vlPx,
        );
        const mxV = otherSnake.path.length - 2;
        if (maxCheckIdx > mxV) maxCheckIdx = mxV;
        _tailIdxCache.set(otherId, maxCheckIdx);
      }

      const segIdx = entity.segIdx ?? -1;
      // PERF/ACCURACY (2026-12-11): the ±5 window assumed insert stride ≤ 5.
      // The hashBuild stride now scales with body radius (up to ~8 for giants),
      // so the window must cover one full stride gap on both sides or the
      // real lethal segment between two sampled points is skipped.
      const otherStride = Math.max(3, Math.ceil(30 / Math.max(4, otherBodyR * 0.55)));
      const window = Math.max(5, otherStride + 2);
      const jStart = segIdx >= 0 ? Math.max(1, segIdx - window) : 1;
      const jEnd = segIdx >= 0 ? Math.min(maxCheckIdx, segIdx + window) : maxCheckIdx;
      if (segIdx < 0) checkedSnakes.add(otherId);

      let hit = false;
      const midHcx = (prevHcx + hcx) * 0.5;
      const midHcy = (prevHcy + hcy) * 0.5;
      const q1Hcx = prevHcx + (hcx - prevHcx) * 0.25;
      const q1Hcy = prevHcy + (hcy - prevHcy) * 0.25;
      const q3Hcx = prevHcx + (hcx - prevHcx) * 0.75;
      const q3Hcy = prevHcy + (hcy - prevHcy) * 0.75;

      const crawlDistSq = crawlDist * crawlDist;
      const useSwept = snake.boosting || crawlDist <= 7;
      for (let j = jStart; j <= jEnd; j++) {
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
        if (distPointToSegSq(hcx, hcy, sx, sy, ex, ey) <= crawlDistSq
          || (useSwept && (
            distPointToSegSq(prevHcx, prevHcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(midHcx, midHcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(q1Hcx, q1Hcy, sx, sy, ex, ey) <= crawlDistSq
            || distPointToSegSq(q3Hcx, q3Hcy, sx, sy, ex, ey) <= crawlDistSq
          ))) {
          hit = true;
          break;
        }
      }

      if (hit) {
        h2bHits.push([snake.id, otherId]);
        break; // one kill per attacker per tick
      }
    }
  }

  // ── Resolve head-to-body hits with mutual-kill protection ──
  const h2bMapScratch = _h2bMap;
  h2bMapScratch.clear();
  const h2bOrder = _h2bOrder;
  h2bOrder.clear();
  let h2bOrd = 0;
  for (const [attackerId, bodyOwnerId] of h2bHits) {
    h2bMapScratch.set(attackerId, bodyOwnerId);
    h2bOrder.set(attackerId, h2bOrd++);
  }

  for (const [attackerId, bodyOwnerId] of h2bHits) {
    const attacker = snakes.get(attackerId)!;
    const bodyOwner = snakes.get(bodyOwnerId)!;
    // Check if bodyOwner also hit attacker's body (mutual kill)
    const reverseBodyOwnerId = h2bMapScratch.get(bodyOwnerId);
    if (reverseBodyOwnerId === attackerId) {
      // Mutual: both heads are in each other's bodies.
      // FIX O18: the old length-based tiebreak let a huge snake head-butt a
      // small snake's body and walk away on size alone ("I died even though
      // its head crossed my body first"). Right-of-way now: whichever head
      // crossed a body FIRST in this tick's detection order dies — the same
      // rule as the one-sided case. Equal order (not reachable in practice)
      // still means both die.
      // FIX MUTUAL-KILL: body owner has right-of-way. The aggressor (head-crosser)
      // dies, NOT the body owner. This fixes "bot hit my segment, I died instead".
      // Old code used detection order (orderA < orderB) which favored bots (they
      // spawn first in the Map). Now: if BOTH snakes hit each other's body, the
      // one with the LOWER score dies (classic .io rule — bigger snake survives).
      // If equal score, both die.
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
