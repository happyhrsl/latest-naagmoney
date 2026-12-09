// ============================================================================
// Collision Detection V2 — Clean rewrite of the NaagMoney snake collision system.
//
// This file is a DROP-IN REPLACEMENT for collision.ts. It is kept alongside
// the old file until fully tested. To switch over, change the import in the
// game server from './collision' to './collision-v2'.
//
// KEY CHANGES FROM V1:
//
//  1. PROPER TUNNELING DETECTION (fixes B2):
//     useSwept is now based on whether the ATTACKER can actually tunnel
//     through the defender's body: attackerSpeed > 2 * defenderBodyR.
//     V1 used a fixed threshold (otherBodyR <= 4.8) that ignored the
//     attacker's speed entirely.
//
//  2. BETTER GRACE SCALING (fixes B3):
//     Grace now scales more generously for big bodies. Configurable for
//     online vs offline. Offline uses flat 2px (no lag); online scales
//     up to 12px.
//
//  3. PROXIMITY ADDED TO HEAD-ON-HEAD (fixes B9):
//     Two heads that touch but whose swept lines don't cross now trigger
//     head-on-head resolution.
//
//  4. UNIFIED WINNER LOGIC (fixes B10):
//     Both PASS 1 and PASS 2 use the same headOnHeadWinner() function.
//
//  5. BODY RADIUS STORED PER ENTITY (fixes B4):
//     Body hash entities carry the snake's actual bodyRadius.
//
//  6. PARAMETERIZED CONFIG (fixes offline grace issue):
//     CollisionConfig { maxStepPx, isOnline } passed by caller.
//
//  7. DEAD CODE REMOVED (fixes B12, B13, B14).
//  8. NaN GUARDS (fixes B15).
//  9. VISUAL TAIL ALWAYS FRESH (kept from V1 fix).
// ============================================================================

import type { Snake } from './types';
import { SpatialHash, type SpatialEntity } from './spatial-hash';
import {
  SPAWN_PROTECTION_MS,
  HEAD_ON_HEAD_BOOST_WINS,
  HEAD_ON_BOOST_MIN_SCORE_FRACTION,
  SNAKE_RADIUS,
  SEGMENT_SPACING,
} from './config';
import {
  collectFreezeAnchors,
  nearestAnchorDistSq,
  isFreezeDistSq,
  type FreezeAnchor,
} from './freeze';
import { getBotIsHunter } from './bot-ai';
import { perfEnter, perfExit } from './perf-ticks';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface KillEvent {
  victimId: string;
  victimName: string;
  killerId: string;
  killerName: string;
  score: number;
  timestamp: number;
}

interface CollisionResult {
  deadIds: Set<string>;
  killEvents: KillEvent[];
}

export interface CollisionConfig {
  maxStepPx: number;
  isOnline: boolean;
}

// ─── Constants ──────────────────────────────────────────────────────────────

const DOT_DIST_FACTOR = 0.75;
const DOT_OFF = SNAKE_RADIUS * DOT_DIST_FACTOR;
const _singleAnchorScratch: FreezeAnchor[] = [{ x: 0, y: 0 }];
const BOT_SPAWN_PROTECTION_MS = 300;

// ─── Module-level scratch ───────────────────────────────────────────────────

const _scratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };
const _deadSnakesSet = new Set<string>();
const _checkedSnakesSet = new Set<string>();
const _h2bMap = new Map<string, string>();
const _tailIdxCache = new Map<string, number>();

// ─── Visual tail boundary ───────────────────────────────────────────────────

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

// ─── Geometry primitives ────────────────────────────────────────────────────

function cross2d(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function segsIntersect(
  p1x: number, p1y: number, p2x: number, p2y: number,
  p3x: number, p3y: number, p4x: number, p4y: number,
): boolean {
  const d1x = p2x - p1x, d1y = p2y - p1y;
  const d2x = p4x - p3x, d2y = p4y - p3y;
  const len1Sq = d1x * d1x + d1y * d1y;
  const len2Sq = d2x * d2x + d2y * d2y;

  if (len1Sq < 1e-10 && len2Sq < 1e-10) {
    const ddx = p1x - p3x, ddy = p1y - p3y;
    return ddx * ddx + ddy * ddy <= SNAKE_RADIUS * SNAKE_RADIUS;
  }
  if (len1Sq < 1e-10) {
    return distPointToSegSq(p1x, p1y, p3x, p3y, p4x, p4y) <= SNAKE_RADIUS * SNAKE_RADIUS;
  }
  if (len2Sq < 1e-10) {
    return distPointToSegSq(p3x, p3y, p1x, p1y, p2x, p2y) <= SNAKE_RADIUS * SNAKE_RADIUS;
  }

  const d3x = p3x - p1x, d3y = p3y - p1y;
  const denom = cross2d(d1x, d1y, d2x, d2y);
  if (Math.abs(denom) < 1e-10) return false;

  const t = cross2d(d3x, d3y, d2x, d2y) / denom;
  const u = cross2d(d3x, d3y, d1x, d1y) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function distPointToSegSq(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
): number {
  const abx = bx - ax, aby = by - ay;
  const apx = px - ax, apy = py - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-10) return apx * apx + apy * apy;
  let t = (apx * abx + apy * aby) / lenSq;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const cx = ax + t * abx - px;
  const cy = ay + t * aby - py;
  return cx * cx + cy * cy;
}

// ─── Grace zone ─────────────────────────────────────────────────────────────

function computeGrace(defenderBodyR: number, isOnline: boolean): number {
  if (!isOnline) return 2;
  if (defenderBodyR <= 5) return 2;
  return Math.min(12, 2 + (defenderBodyR - 5) * 0.5);
}

// ─── Unified winner resolution ──────────────────────────────────────────────

function headOnHeadWinner(snake: Snake, other: Snake): boolean {
  const scoreA = snake.score;
  const scoreB = other.score;
  const aBoost = snake.boosting;
  const bBoost = other.boosting;

  if (HEAD_ON_HEAD_BOOST_WINS && aBoost !== bBoost) {
    const boosterScore = aBoost ? scoreA : scoreB;
    const defenderScore = aBoost ? scoreB : scoreA;
    if (boosterScore >= defenderScore * HEAD_ON_BOOST_MIN_SCORE_FRACTION) {
      return aBoost;
    }
  }
  if (scoreA !== scoreB) return scoreA > scoreB;
  return snake.id < other.id;
}

// ─── NaN guard ──────────────────────────────────────────────────────────────

function isValidHead(snake: Snake): boolean {
  return (
    Number.isFinite(snake.path.headX) &&
    Number.isFinite(snake.path.headY) &&
    Number.isFinite(snake.angle)
  );
}

// ─── Main collision check ───────────────────────────────────────────────────

export function checkCollisions(
  snakes: Map<string, Snake>,
  bodyHash: SpatialHash,
  headHash: SpatialHash,
  now: number,
  playerX?: number,
  playerY?: number,
  playerAnchors?: FreezeAnchor[],
  config?: CollisionConfig,
): CollisionResult {
  const cfg: CollisionConfig = config ?? { maxStepPx: 9.6, isOnline: true };
  const isOnline = cfg.isOnline;

  const scratch = _scratch;
  const VIEWPORT_COLLISION_RANGE_SQ = 6500 * 6500;
  const BODY_HASH_RANGE_SQ = 2500 * 2500;
  const HEAD_HASH_RANGE_SQ = 2000 * 2000;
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

  _tailIdxCache.clear();
  _deadSnakesSet.clear();
  const deadSnakes = _deadSnakesSet;
  const killEvents: KillEvent[] = [];

  // ═════ BUILD BODY SPATIAL HASH ═════
  perfEnter('coll.hashBuild');
  bodyHash.clear();
  for (const [, snake] of snakes) {
    if (!snake.alive || !isValidHead(snake)) continue;
    if (hasAnchors && snake.isBot) {
      const dSq = (snake as any)._anchorDistSq !== undefined
        ? (snake as any)._anchorDistSq
        : nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY);
      if (dSq > BODY_HASH_RANGE_SQ) continue;
    }
    const visualLenPx = snake.cachedBodyLength * SEGMENT_SPACING;
    let maxIdx = getVisualTailIdx(
      (i) => snake.path.getX(i),
      (i) => snake.path.getY(i),
      snake.path.length,
      visualLenPx,
    );
    const maxValidIdx = snake.path.length - 2;
    if (maxIdx > maxValidIdx) maxIdx = maxValidIdx;
    _tailIdxCache.set(snake.id, maxIdx);

    const bodyR = snake.bodyRadius || SNAKE_RADIUS;
    scratch.id = snake.id;
    scratch.radius = bodyR;
    for (let i = 1; i <= maxIdx; i++) {
      scratch.x = snake.path.getX(i);
      scratch.y = snake.path.getY(i);
      bodyHash.insert(scratch);
    }
  }
  perfExit('coll.hashBuild');

  // ═════ BUILD HEAD SPATIAL HASH ═════
  perfEnter('coll.headHash');
  headHash.clear();
  for (const [, snake] of snakes) {
    if (!snake.alive || !isValidHead(snake)) continue;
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
  perfExit('coll.headHash');

  // ═════ SCAN MAX BODY RADIUS (needed by BOTH passes) ═════
  // CRITICAL FIX (head-on-head broad-phase miss): head radii grow with score
  // (3px → ~25px). When a big snake's head touches a small player's head,
  // their head DOTS can be up to (aHeadR + bHeadR + 2*DOT_OFF) ≈ 57px apart.
  // V1 queried with a fixed 12px radius (+3 entity radius = 15px reach) — it
  // NEVER found big-snake head pairs, so every head encounter with a big bot
  // fell through to PASS 2 where the smaller snake died as the "attacker"
  // hitting the neck. This was a major cause of "unusual death to bigger
  // snakes". The query must cover the defender's radius too — we use the
  // arena max (bBodyR <= maxBodyR) since the pair isn't known yet.
  let maxBodyR = SNAKE_RADIUS;
  for (const [, s] of snakes) {
    if (s.alive && (s.bodyRadius || SNAKE_RADIUS) > maxBodyR) maxBodyR = s.bodyRadius || SNAKE_RADIUS;
  }

  // ═════ PASS 1: HEAD-ON-HEAD ═════
  for (const [, snake] of snakes) {
    if (!snake.alive || !isValidHead(snake) || deadSnakes.has(snake.id)) continue;
    if (now - snake.spawnTime < (snake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;
    if (hasAnchors && snake.isBot && !getBotIsHunter(snake.id)) {
      const isFrozen = (snake as any).isFrozen !== undefined
        ? (snake as any).isFrozen
        : isFreezeDistSq(nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY));
      if (isFrozen) continue;
    }

    const hx = snake.path.headX;
    const hy = snake.path.headY;
    const dotX = hx + Math.cos(snake.angle) * DOT_OFF;
    const dotY = hy + Math.sin(snake.angle) * DOT_OFF;
    let prevDotX = dotX, prevDotY = dotY;
    if (snake.path.length >= 2) {
      const pX = snake.path.getX(1);
      const pY = snake.path.getY(1);
      const dx = hx - pX, dy = hy - pY;
      const pAngle = (dx * dx + dy * dy > 0.01) ? Math.atan2(dy, dx) : snake.angle;
      prevDotX = pX + Math.cos(pAngle) * DOT_OFF;
      prevDotY = pY + Math.sin(pAngle) * DOT_OFF;
    }

    const aHeadR = snake.bodyRadius || SNAKE_RADIUS;
    // Broad-phase reach must cover: attacker head R + defender head R (up to
    // maxBodyR) + dot offsets + margin. Query semantics add the entity radius
    // (+3) on top, so this safely covers any pair whose heads can touch.
    const headQueryR = aHeadR + maxBodyR + 4;
    const nearby = headHash.query(dotX, dotY, headQueryR);
    for (let i = 0; i < nearby.length; i++) {
      const otherId = nearby[i].id as string;
      if (otherId === snake.id || deadSnakes.has(otherId)) continue;
      if (!(snake.id < otherId)) continue;

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive || !isValidHead(otherSnake)) continue;
      if (now - otherSnake.spawnTime < (otherSnake.isBot ? BOT_SPAWN_PROTECTION_MS : SPAWN_PROTECTION_MS)) continue;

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

      const bHeadR = otherSnake.bodyRadius || SNAKE_RADIUS;
      const headTouchDist = aHeadR + bHeadR;

      // FIX B9: check BOTH line crossing AND proximity
      const linesCross = segsIntersect(
        prevDotX, prevDotY, dotX, dotY,
        otherPrevDotX, otherPrevDotY, otherDotX, otherDotY,
      );
      const headProxDist = Math.max(SNAKE_RADIUS, headTouchDist - 2);
      const headProxHit =
        distPointToSegSq(hx, hy, otherPrevDotX, otherPrevDotY, otherDotX, otherDotY) <= headProxDist * headProxDist ||
        distPointToSegSq(ohx, ohy, prevDotX, prevDotY, dotX, dotY) <= headProxDist * headProxDist;

      if (linesCross || headProxHit) {
        const winnerIsA = headOnHeadWinner(snake, otherSnake);
        const victim = winnerIsA ? otherSnake : snake;
        const killer = winnerIsA ? snake : otherSnake;
        deadSnakes.add(victim.id);
        killEvents.push({
          victimId: victim.id, victimName: victim.name,
          killerId: killer.id, killerName: killer.name,
          score: victim.score, timestamp: now,
        });
      }
    }
  }

  // ═════ PASS 2: HEAD-TO-BODY ═════
  const h2bHits: Array<[string, string]> = [];
  // maxBodyR was already scanned before PASS 1 (shared by both passes).

  for (const [, snake] of snakes) {
    if (!snake.alive || !isValidHead(snake) || deadSnakes.has(snake.id)) continue;
    if ((snake as any).isFrozen && snake.isBot) continue;
    if (!snake.isBot && now - snake.spawnTime < SPAWN_PROTECTION_MS) continue;

    const hx = snake.path.headX;
    const hy = snake.path.headY;
    const hcx = hx;
    const hcy = hy;
    let prevHcx = hcx, prevHcy = hcy;
    if (snake.path.length >= 2) {
      prevHcx = snake.path.getX(1);
      prevHcy = snake.path.getY(1);
    }

    const attackerHeadR = snake.bodyRadius || SNAKE_RADIUS;
    const moveDx = hx - prevHcx;
    const moveDy = hy - prevHcy;
    const attackerSpeed = Math.sqrt(moveDx * moveDx + moveDy * moveDy);

    const midHcx = (prevHcx + hcx) * 0.5;
    const midHcy = (prevHcy + hcy) * 0.5;
    const q1Hcx = prevHcx + moveDx * 0.25;
    const q1Hcy = prevHcy + moveDy * 0.25;
    const q3Hcx = prevHcx + moveDx * 0.75;
    const q3Hcy = prevHcy + moveDy * 0.75;

    const nearX = (hcx + prevHcx) * 0.5;
    const nearY = (hcy + prevHcy) * 0.5;
    const nearby = bodyHash.query(nearX, nearY, SNAKE_RADIUS * 8 + (maxBodyR - SNAKE_RADIUS));
    const checkedSnakes = _checkedSnakesSet;
    checkedSnakes.clear();

    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      const otherId = entity.id as string;
      if (otherId === snake.id || checkedSnakes.has(otherId)) continue;
      checkedSnakes.add(otherId);

      const otherSnake = snakes.get(otherId);
      if (!otherSnake || !otherSnake.alive || !isValidHead(otherSnake) || deadSnakes.has(otherId)) continue;

      if (hasAnchors && snake.isBot && otherSnake.isBot) {
        if (nearestAnchorDistSq(anchors, hcx, hcy) > VIEWPORT_COLLISION_RANGE_SQ
            && nearestAnchorDistSq(anchors, otherSnake.path.headX, otherSnake.path.headY) > VIEWPORT_COLLISION_RANGE_SQ) {
          continue;
        }
      }

      let maxCheckIdx = _tailIdxCache.get(otherId);
      if (maxCheckIdx === undefined) {
        const visualLenPx = (otherSnake.cachedBodyLength || 1) * SEGMENT_SPACING;
        maxCheckIdx = getVisualTailIdx(
          (i: number) => otherSnake.path.getX(i),
          (i: number) => otherSnake.path.getY(i),
          otherSnake.path.length,
          visualLenPx,
        );
        const maxValid = otherSnake.path.length - 2;
        if (maxCheckIdx > maxValid) maxCheckIdx = maxValid;
        _tailIdxCache.set(otherId, maxCheckIdx);
      }

      const otherBodyR = otherSnake.bodyRadius || SNAKE_RADIUS;
      const grace = computeGrace(otherBodyR, isOnline);
      const crawlDist = Math.max(SNAKE_RADIUS, attackerHeadR + otherBodyR - grace);
      const crawlDistSq = crawlDist * crawlDist;

      // FIX B2: proper tunneling detection based on actual attacker speed
      const canTunnel = attackerSpeed > 2 * otherBodyR;

      let hit = false;
      for (let j = 1; j <= maxCheckIdx; j++) {
        const sx = otherSnake.path.getX(j);
        const sy = otherSnake.path.getY(j);
        const ex = otherSnake.path.getX(j + 1);
        const ey = otherSnake.path.getY(j + 1);

        if (distPointToSegSq(hcx, hcy, sx, sy, ex, ey) <= crawlDistSq) {
          hit = true;
          break;
        }
        if (canTunnel && (
          distPointToSegSq(prevHcx, prevHcy, sx, sy, ex, ey) <= crawlDistSq ||
          distPointToSegSq(midHcx, midHcy, sx, sy, ex, ey) <= crawlDistSq ||
          distPointToSegSq(q1Hcx, q1Hcy, sx, sy, ex, ey) <= crawlDistSq ||
          distPointToSegSq(q3Hcx, q3Hcy, sx, sy, ex, ey) <= crawlDistSq
        )) {
          hit = true;
          break;
        }
      }

      if (hit) {
        h2bHits.push([snake.id, otherId]);
        break;
      }
    }
  }

  // ── Resolve head-to-body hits ──
  const h2bMapScratch = _h2bMap;
  h2bMapScratch.clear();
  for (const [attackerId, bodyOwnerId] of h2bHits) {
    h2bMapScratch.set(attackerId, bodyOwnerId);
  }

  for (const [attackerId, bodyOwnerId] of h2bHits) {
    const attacker = snakes.get(attackerId)!;
    const bodyOwner = snakes.get(bodyOwnerId)!;
    const reverseBodyOwnerId = h2bMapScratch.get(bodyOwnerId);

    if (reverseBodyOwnerId === attackerId) {
      // Mutual: unified winner resolution (fixes B10)
      const winnerIsAttacker = headOnHeadWinner(attacker, bodyOwner);
      if (winnerIsAttacker) {
        if (!deadSnakes.has(bodyOwnerId)) {
          deadSnakes.add(bodyOwnerId);
          killEvents.push({
            victimId: bodyOwnerId, victimName: bodyOwner.name,
            killerId: attackerId, killerName: attacker.name,
            score: bodyOwner.score, timestamp: now,
          });
        }
      } else {
        if (!deadSnakes.has(attackerId)) {
          deadSnakes.add(attackerId);
          killEvents.push({
            victimId: attackerId, victimName: attacker.name,
            killerId: bodyOwnerId, killerName: bodyOwner.name,
            score: attacker.score, timestamp: now,
          });
        }
      }
    } else {
      // One-sided: attacker dies
      if (!deadSnakes.has(attackerId)) {
        deadSnakes.add(attackerId);
        killEvents.push({
          victimId: attackerId, victimName: attacker.name,
          killerId: bodyOwnerId, killerName: bodyOwner.name,
          score: attacker.score, timestamp: now,
        });
      }
    }
  }

  return { deadIds: deadSnakes, killEvents };
}
