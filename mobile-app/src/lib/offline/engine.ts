// ============================================================================
// Game Engine — SHARED — used by both offline and online modes.
// ============================================================================

import type {
  GameState, InputState, FoodOrb, Snake, SkinRarity, FoodSize, ArenaConfig,
} from './types';
import { PathBuffer } from './pool';
import { SpatialHash, type SpatialEntity } from './spatial-hash';
import { checkCollisions, type KillEvent } from './collision';
import {
  updateAllBotAI, getBotBoost, getBotIsHunter, respawnDeadBots, removeBot, resetBotAIState, botWalkInActive,
  updateBotEmergencySurvival, updatePlayerStalkers,
  BOT_TYPE_COLORS, type BotType,
} from './bot-ai';
import { collectFreezeAnchors, nearestAnchorDistSq, isFreezeDistSq, type FreezeAnchor } from './freeze';
import { pathPointAtArc, collectPathPointsAtArcs } from './path-arc'; // T52: arc-based boost drops + corpse scatter; PHASE-2: batched corpse sampler
import { perfEnter, perfExit, perfTickDone } from './perf-ticks';
import { nowMs } from './now';
// NATIVE PORT: the web imports SKIN_PRESETS (73 free preset skins) from the
// cosmetics panel types and builds the bot pool from the FULL preset catalog
// with accentColor = colors[1]. The native equivalent is the generated
// PRESET_SKINS catalog in src/lib/game/preset-skins.ts (same 73 ids, same
// colors — accentColor is colors[1] per the generator), so bots look exactly
// like they do on the web.
import { PRESET_SKINS } from '@/lib/game/preset-skins';
import {
  // MOVEMENT
  BASE_SPEED, BOOST_SPEED, BOOST_TURN_RADIUS_MULT, MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS, MAX_TURN_RADIUS, SEGMENT_SPACING,
  TURN_RAMP_TIME, TURN_RAMP_START, TURN_RAMP_DROP, COIL_TIGHTEN_TIME, COIL_TIGHTEN_MAX, COIL_RELEASE_TIME,
  TURN_RAMP_DEADZONE_RAD, COIL_HOLD_DEADZONE_RAD,
  FIXED_DT,
  computeBodyLength, computeBodyRadius,
  // FOOD
  FOOD_SPAWN_WEIGHTS, FOOD_VALUES, FOOD_RADII,
  FOOD_COLORS, FOOD_GLOW_COLORS,
  randomFoodColor,
  // FOOD MAGNET
  FOOD_MAGNET_PULL_RADIUS, FOOD_MAGNET_DEATH_RADIUS,
  FOOD_MAGNET_MIN_SPEED, FOOD_MAGNET_MAX_SPEED, FOOD_MAGNET_CONE_DEG,
  // BOOST
  BOOST_DROP_INTERVAL, BOOST_MIN_SCORE, BOOST_DROP_COUNT,
  BOOST_SCORE_COST_AMOUNT, BOOST_SCORE_COST_INTERVAL,
  // ARENA
  getArenaConfig,
  // Task 35: per-player food visibility (Fix 1), pump ring anchors (Fix 3)
  computeFoodVisRadius, FOOD_PUMP_MAX_RING,
  FOOD_PUMP_CLOSE_MIN, FOOD_PUMP_CLOSE_MAX, FOOD_PUMP_CLOSE_TARGET, FOOD_PUMP_CLOSE_BATCH,
} from './config';

// Task 35 Fix 2: one eaten orb → one replacement spawned AT the eaten location
type FoodEatEvent = { x: number; y: number; byPlayer: boolean };
const _eatLogScratch: FoodEatEvent[] = [];

// ─── Types ───────────────────────────────────────────────────────────────────

/** Optional skin override for the player snake (includes pattern/animation) */
export interface PlayerSkinOverride {
  skinId: string;
  bodyColor: string;
  headColor: string;
  accentColor: string;
  pattern?: any;
  animation?: any;
  rarity: SkinRarity;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Path buffer stores one head position per tick at BASE_SPEED spacing.
 * Original game logic uses SEGMENT_SPACING for segment counts.
 * This ratio scales path-length-dependent values accordingly. */
const SPACING_RATIO = SEGMENT_SPACING / BASE_SPEED;



const SNAKE_PALETTES: [string, string][] = [
  ['#ef4444', '#f87171'], ['#f97316', '#fb923c'],
  ['#eab308', '#facc15'], ['#22c55e', '#4ade80'],
  ['#06b6d4', '#22d3ee'], ['#8b5cf6', '#a78bfa'],
  ['#ec4899', '#f472b6'], ['#f43f5e', '#fb7185'],
  ['#14b8a6', '#2dd4bf'], ['#a855f7', '#c084fc'],
];

const FOOD_SIZES: Array<FoodSize> = ['small', 'medium', 'large'];

// FIX MAGNET-2: pull/eat distances are computed PER SNAKE from its live head
// radius (snake.bodyRadius, refreshed by the movement step whenever score
// changes) — the old SNAKE_RADIUS=3 constant meant big snakes (head radius up
// to ~17px) visually swallowed orbs without eating them. Only the zone WIDTH
// between the two boundaries is constant (PULL_RADIUS - DEATH_RADIUS = 33px),
// which is all the pull-speed curve needs.
const MAGNET_ZONE_WIDTH = Math.max(1, FOOD_MAGNET_PULL_RADIUS - FOOD_MAGNET_DEATH_RADIUS);
const MAGNET_CONE_LIMIT = (FOOD_MAGNET_CONE_DEG * Math.PI) / 180;

// ─── Move Context (passed to moveSnake) ─────────────────────────────────────

interface MoveContext {
  foods: FoodOrb[];
  nextFoodId: { value: number };
  mapHalf: number;
  /** Current pulsing boundary radius (kill zone) */
  boundaryRadius: number;
}

// ─── Module-level singletons ─────────────────────────────────────────────────

const foodHash = new SpatialHash();
const bodyHash = new SpatialHash();
const headHash = new SpatialHash();

// ─── Bot Skin Pool ───────────────────────────────────────────────────────────
/** Pre-computed skin overrides from ALL free presets for random bot assignment
 *  (web parity: SKIN_PRESETS → skinId = p.id, body/head = colors[0],
 *  accentColor = colors[1] when present, else colors[0]). */
const BOT_SKIN_POOL: PlayerSkinOverride[] = PRESET_SKINS.map((p) => ({
  skinId: p.id,
  bodyColor: p.bodyColor,
  headColor: p.bodyColor,
  accentColor: p.accentColor ?? p.bodyColor,
  rarity: 'common' as SkinRarity,
}));

function getRandomBotSkin(): PlayerSkinOverride {
  return BOT_SKIN_POOL[Math.floor(Math.random() * BOT_SKIN_POOL.length)];
}

// ─── Module-level cached food hash (rebuilt every 3 ticks) ───────────────
const foodValueCache = new Map<number, number>();
const _cachedFoodById = new Map<number, FoodOrb>();
const _foodHashScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };
// Track magnetized food IDs for efficient flag reset (Issue #10)
const _magnetizedIds: number[] = [];
// Pre-allocated eaten IDs set (Issue #6 GC fix — avoids new Set() per tick)
const _eatenIdsSet = new Set<number>();

// PERF FOOD-RESYNC: safety-net resync interval (5s at 60Hz). The hash is
// maintained incrementally on every mutation — this only bounds any drift.
const FOOD_HASH_RESYNC_INTERVAL = 300;

// FIX G2: Incremental food-hash maintenance.
// The hash used to be rebuilt from scratch every N ticks; food spawned between
// rebuilds was invisible to spatial queries, and the renderer scanned the FULL
// 20K food array every frame. Now every spawn indexes into the hash immediately
// and every eat/despawn unindexes — the hash + id-cache stay accurate enough
// for rendering culling at all times (the eat path still does its periodic
// full rebuild as a source-of-truth resync).
// FIX MAGNET-1: magnet pull moves food AND its hash entry — checkFoodEating
// re-anchors every pulled orb's hash entry (and origX/origY key) to its live
// position at the end of each tick. Before this, pulled orbs drifted up to
// ~40px from their anchored spawn point and became invisible to future hash
// queries: rendered on screen but never pullable/eatable again — not even
// head-on at 0px, since the eat check only runs for hash hits ("ghost food").
// They also polluted the density maintainer, which counts hash entries.
function indexFood(f: FoodOrb): void {
  if (f.origX === undefined) { f.origX = f.x; f.origY = f.y; }
  _foodHashScratch.x = f.origX ?? f.x; _foodHashScratch.y = f.origY ?? f.y;
  _foodHashScratch.radius = f.radius; _foodHashScratch.id = f.id;
  foodHash.insert(_foodHashScratch);
  _cachedFoodById.set(f.id, f);
  // Keeps boost-cost/food-value scoring correct for food eaten BEFORE the
  // next periodic rebuild (previously such food scored 1 via `?? 1`).
  foodValueCache.set(f.id, f.value);
}

function unindexFood(f: FoodOrb): void {
  _foodHashScratch.x = f.origX ?? f.x; _foodHashScratch.y = f.origY ?? f.y;
  _foodHashScratch.radius = f.radius; _foodHashScratch.id = f.id;
  foodHash.remove(_foodHashScratch);
  _cachedFoodById.delete(f.id);
  foodValueCache.delete(f.id);
}

// FIX G2: Reused buffer for render-side food culling (zero allocation per frame).
const _visibleFoodBuf: FoodOrb[] = [];
// Dedupe set for queryVisibleFoods — a food orb at a spatial-cell boundary is
// inserted into 2 cells (correct for collision queries) and would otherwise be
// returned twice per query. Rendering the same orb twice is invisible, but the
// clean contract is one entry per orb.
const _querySeenIds = new Set<number>();

/** Query alive food orbs near a world point (for render culling).
 *  Returns a SHARED reused array — valid until the next call. Callers must
 *  not retain it across frames. */
export function queryVisibleFoods(cx: number, cy: number, radius: number): FoodOrb[] {
  const buf = _visibleFoodBuf;
  buf.length = 0;
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !(radius > 0)) return buf;
  const nearby = foodHash.query(cx, cy, radius);
  if (nearby.length === 0) return buf;
  const seen = _querySeenIds;
  seen.clear();
  for (let i = 0; i < nearby.length; i++) {
    const id = nearby[i].id as number;
    if (seen.has(id)) continue;
    seen.add(id);
    const orb = _cachedFoodById.get(id);
    if (orb) buf.push(orb);
  }
  return buf;
}

// NOTE: MAP_FOOD_GRID_SIZE, MAP_HALF, MAP_GRID_COLS/ROWS, MAP_RADIUS_SQ, DESPAWN_RADIUS_SQ,
// VISIBLE_RADIUS_SQ, MAP_FOOD_TARGET_PER_CELL, MAP_FOOD_SPAWN_PER_CELL are now per-arena
// and read from state.arenaConfig. Module-level fallbacks kept for spatial hash sizing.

// Grid counts buffer — pre-allocated for largest possible grid (29K map, 5K cells = 12×12 = 144)
const _gridCounts = new Int32Array(144);

// FIX RESPAWN-1 (Task 29 audit Fix 3): rotating scan cursor — each
// maintainMapFood call starts its deficit sweep at a different cell so the
// spawn budget is spread across the whole map instead of always being
// consumed by the same first cells in row-major order (which starved every
// region far from the top-left: "food never respawns in the cleared area").
let _mapFoodScanOffset = 0;
// FIX RESPAWN-3: dedupe set for density counting — an orb on a spatial-cell
// boundary is inserted into 2+ hash cells, so query() returns it several
// times; counting duplicates inflated nearbyCount and made the density pump
// under-spawn around the player.
const _densityDedupeIds = new Set<number>();
// FIX RESPAWN-4: redistribution eviction guard — ambient orbs are worth 1-5;
// anything above this is a stacked corpse drop. Never evict corpse orbs to
// make room at the food cap (kill payouts must survive redistribution).
const CORPSE_VALUE_GUARD = 100;

// ==========================================================================
// Snake Creation
// ==========================================================================

function createSnake(
  id: string, name: string, startScore: number,
  posX: number, posY: number, now: number,
  skinOverride?: PlayerSkinOverride | null,
  botType?: BotType,
): Snake {
  const targetLength = computeBodyLength(startScore);
  const palette = SNAKE_PALETTES[Math.floor(Math.random() * SNAKE_PALETTES.length)];
  const angle = 0;

  const pathTarget = Math.max(Math.ceil(targetLength * SPACING_RATIO), 10);
  const path = new PathBuffer(Math.max(pathTarget * 2, 100));
  path.resetTo(posX, posY);
  for (let i = 1; i < pathTarget; i++) {
    const x = posX - Math.cos(angle) * i * BASE_SPEED;
    const y = posY - Math.sin(angle) * i * BASE_SPEED;
    path.appendTail(x, y);
  }

  // Use skinOverride if provided (bots get random presets), otherwise type-specific or random
  let color: string;
  let headColor: string;
  if (skinOverride) {
    color = skinOverride.bodyColor;
    headColor = skinOverride.headColor;
  } else if (botType && BOT_TYPE_COLORS[botType]) {
    [color, headColor] = BOT_TYPE_COLORS[botType];
  } else {
    color = palette[0];
    headColor = palette[1];
  }
  const skinId = skinOverride ? skinOverride.skinId : 'skin-default';
  const rarity = skinOverride ? skinOverride.rarity : 'common' as SkinRarity;

  return {
    id, name, path, angle, prevAngle: angle,
    speed: BASE_SPEED, score: startScore,
    boosting: false, alive: true, isBot: !!botType, isPlayer: !botType,
    spawnTime: now, color, headColor,
    lastBoostDrop: 0, targetAngle: angle,
    bodyRadius: computeBodyRadius(startScore),
    cachedBodyLength: computeBodyLength(startScore),
    cachedBodyScore: startScore,
    cachedVisualTailIdx: 0,
    skinId, rarity,
    prevHeadX: posX, prevHeadY: posY, smoothBrakeFactor: 1.0,
    carriedChips: 0,
  };
}

// ==========================================================================
// Safe Spawn
// ==========================================================================

function findSafeSpawn(
  snakes: Map<string, Snake>,
  nearX: number, nearY: number,
  spawnRadius: number = 29000,
  safeDist: number = 300,
  attempts: number = 50,
): { x: number; y: number } {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = 200 + Math.random() * (spawnRadius - 200);
    const x = nearX + Math.cos(a) * d;
    const y = nearY + Math.sin(a) * d;
    let safe = true;
    const safeDistSq = safeDist * safeDist;
    for (const [, snake] of snakes) {
      if (!snake.alive) continue;
      const dx = snake.path.headX - x;
      const dy = snake.path.headY - y;
      if (dx * dx + dy * dy < safeDistSq) { safe = false; break; }
      // FIX OFF-3: body-aware safety. Head-only checks were never enough — a
      // big snake's body extends 900-1500px BEHIND its head, so respawns
      // materialized inside coils and died the moment protection ended.
      const bodyLen = Math.min(snake.path.length, snake.cachedBodyLength || snake.path.length);
      if (bodyLen > 2) {
        const bodySafeDist = Math.max(40, snake.bodyRadius * 4 + 20);
        const bodySafeDistSq = bodySafeDist * bodySafeDist;
        const step = Math.max(2, Math.floor(bodyLen / 40)); // ~40 samples max
        for (let i = step; i < bodyLen; i += step) {
          const bdx = snake.path.getX(i) - x;
          const bdy = snake.path.getY(i) - y;
          if (bdx * bdx + bdy * bdy < bodySafeDistSq) { safe = false; break; }
        }
        if (!safe) break;
      }
    }
    if (safe) return { x, y };
  }
  const a = Math.random() * Math.PI * 2;
  return { x: nearX + Math.cos(a) * spawnRadius, y: nearY + Math.sin(a) * spawnRadius };
}

// ==========================================================================
// Snake Movement
// ==========================================================================

function moveSnake(snake: Snake, targetAngle: number, wantBoost: boolean, now: number, ctx: MoveContext): boolean {
  snake.targetAngle = targetAngle;
  snake.prevAngle = snake.angle;

  // NOTE: prevHeadX/Y is saved by the GAME LOOP before the last tick in a batch
  // (for player render interpolation). Bots don't need it (alpha=1.0 → offset=0).
  // The old per-tick save here was redundant and could interfere with the
  // game loop's carefully-timed save.

  let diff = targetAngle - snake.angle;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));

  const canBoost = wantBoost && snake.score >= BOOST_MIN_SCORE;
  const currentSpeed = canBoost ? BOOST_SPEED : BASE_SPEED;
  // Classic .io-arena min turn radius: the cap is a RADIUS, not a rate.
  // Floor grows with body size so big snakes coil visibly, but is CAPPED at
  // MAX_TURN_RADIUS so even the biggest snakes can still steer (was unbounded).
  // (spiral assist removed — turn radius is now fixed by snake size, not
  // sharpened over time by holding a turn.)
  // SMOOTH-TURN MODEL (friend spec 2026-12-04; PHASE-1 retune 2026-12-06): on
  // top of the fixed radius,
  //   (a) PHASE-1: TURN_RAMP_START = 1.0 → instant authority (the head rotates
  //       the instant touch/joystick input changes — the old 35%-start ramp is
  //       gone),
  //   (b) sustained hard turns tighten the coil by up to 18% toward the
  //   absolute floor over 0.6s and relax in 0.5s. Forward speed is NEVER
  //   touched. Server game-server/index.ts moveSnake runs the identical model
  //   at 20Hz.
  const absoluteMinRadius = Math.max(7, snake.bodyRadius * 0.7);
  const minTurnRadius = Math.min(
    Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * snake.bodyRadius),
    MAX_TURN_RADIUS,
  );
  const effMinRadius = Math.max(absoluteMinRadius, minTurnRadius);

  // ── Per-snake smooth-turn state (undefined = 0: fresh spawns start at rest) ──
  const dt = FIXED_DT; // 1/60s offline tick
  const absDiff = Math.abs(diff);
  const prevRamp = snake.turnRamp ?? 0;
  const prevCoil = snake.coilHold ?? 0;

  const ramp = absDiff > TURN_RAMP_DEADZONE_RAD
    ? Math.min(1, prevRamp + dt / TURN_RAMP_TIME)
    : Math.max(0, prevRamp - dt / TURN_RAMP_DROP);
  snake.turnRamp = ramp;

  const coil = absDiff > COIL_HOLD_DEADZONE_RAD
    ? Math.min(1, prevCoil + dt / COIL_TIGHTEN_TIME)
    : Math.max(0, prevCoil - dt / COIL_RELEASE_TIME);
  snake.coilHold = coil;

  const coilRadius = effMinRadius + (absoluteMinRadius - effMinRadius) * (coil * COIL_TIGHTEN_MAX);

  // 2026-12-07 owner: "turn while boosting is not that accurate" — the old
  // hardcoded ×1.35 widened the boosting turn circle 35%. BOOST_TURN_RADIUS_MULT
  // = 1.0 → boost turns exactly as tight as normal speed. Lockstep with
  // venom-arena-client engine.ts and venom-arena-server moveSnake.
  const speedRadiusMult = canBoost ? BOOST_TURN_RADIUS_MULT : 1.0;
  const maxTurn = currentSpeed / (coilRadius * speedRadiusMult);
  const rampedMaxTurn = maxTurn * (TURN_RAMP_START + (1 - TURN_RAMP_START) * ramp);

  // PHASE-3 JITTER FIX (lockstep with venom-arena-client engine.ts): save the
  // PRE-tick angle for render interpolation BEFORE the turn is applied. The
  // old post-turn save made renderPrevAngle === snake.angle always — the
  // renderer's lerpAngle was a no-op and head rotation snapped at 60Hz while
  // position glided (the offline "shaking / head tilt-snap" report).
  snake.renderPrevAngle = snake.angle;
  const clampedTurn = Math.max(-rampedMaxTurn, Math.min(rampedMaxTurn, diff));
  snake.angle += clampedTurn;
  if (snake.angle > Math.PI) snake.angle -= 2 * Math.PI;
  else if (snake.angle < -Math.PI) snake.angle += 2 * Math.PI;

  // Detect boost transition for instant first drop
  const boostJustStarted = canBoost && !snake.boosting;
  // FIX BOOST-COLLISION: invalidate cachedVisualTailIdx when boost STATE changes.
  // During boost, path points are 4px apart (vs 2px normal). The cached idx
  // was only invalidated on score change — so during/after boost transitions,
  // collision checked the SAME number of segments but each was 2x longer,
  // creating an invisible 2x-length collision tail ("phantom death when
  // crossing behind boosting snake's tail"). Now: recalculate on boost change.
  const boostChanged = canBoost !== snake.boosting;
  snake.boosting = canBoost;
  snake.speed = canBoost ? BOOST_SPEED : BASE_SPEED;
  if (boostChanged) snake.cachedVisualTailIdx = -1;

  // Path buffer movement
  // Save previous head BEFORE prepending new position for stable fixed-timestep
  // interpolation. (renderPrevAngle is saved pre-turn above — PHASE-3.)
  snake.prevHeadX = snake.path.headX;
  snake.prevHeadY = snake.path.headY;

  const newHeadX = snake.path.getX(0) + Math.cos(snake.angle) * snake.speed;
  const newHeadY = snake.path.getY(0) + Math.sin(snake.angle) * snake.speed;

  // Arena boundary — DEATH on touch, no food drop
  const distFromCenter = Math.sqrt(newHeadX * newHeadX + newHeadY * newHeadY);
  const bRadius = ctx.boundaryRadius;
  if (distFromCenter >= bRadius) {
    // Snake crossed the boundary — mark dead, no food
    return true; // caller must kill this snake
  }

  snake.path.prepend(newHeadX, newHeadY);

  // Growth / Shrink — use cached body length, recompute only when score changes.
  // This saves ~3 Math.log calls per snake per tick (~18,000 logs/frame at 6 ticks).
  const prevBodyScore = snake.cachedBodyScore;
  const scoreChanged = snake.score !== prevBodyScore;
  if (scoreChanged) {
    snake.cachedBodyLength = computeBodyLength(snake.score);
    snake.bodyRadius = computeBodyRadius(snake.score);
    snake.cachedBodyScore = snake.score;
    snake.cachedVisualTailIdx = -1; // Invalidate visual tail cache too
  }
  const logicalLen = snake.cachedBodyLength;
  const targetLength = Math.ceil(logicalLen * SPACING_RATIO);

  // Boost food drop — instant on press, then every BOOST_DROP_INTERVAL
  const shouldDrop = canBoost && (boostJustStarted || now - snake.lastBoostDrop >= BOOST_DROP_INTERVAL);
  if (shouldDrop) {
    snake.lastBoostDrop = now;
    const pathLen = snake.path.length;
    const dropCount = Math.min(BOOST_DROP_COUNT, Math.max(1, pathLen - 1));
    if (dropCount > 0) {
      // T52 BOOST-DROP FIX: arc-based indexing (see path-arc.ts header for the
      // full root-cause). The old code picked the point at 0.8-1.0 × pathLen —
      // a FRACTION OF POINT COUNT — but the buffer stores one point per tick,
      // so under boost each point spans 4px of arc and the 0.8-index landed far
      // beyond the VISUAL tail (overshoot ≈ 4.8 × bodyLen px, scaling with
      // size — the exact reported bug). Drops now land AT the visual tail tip:
      // logicalLen × SEGMENT_SPACING px of real travel from the head — the same
      // bound the renderer and collision.ts getVisualTailIdx walk — plus a
      // small per-drop offset if BOOST_DROP_COUNT is ever raised above 1.
      const tailArc = logicalLen * SEGMENT_SPACING;
      const dropGap = Math.max(4, snake.bodyRadius);
      for (let d = 0; d < dropCount; d++) {
        const p = pathPointAtArc(snake.path, tailArc + d * dropGap);
        const dropX = p.x;
        const dropY = p.y;
        const drop: FoodOrb = {
          id: ctx.nextFoodId.value++, x: dropX, y: dropY,
          size: 'small', value: 1, radius: FOOD_RADII[0],
          color: randomFoodColor(), glowColor: FOOD_GLOW_COLORS[0], magnetized: false,
          origX: dropX, origY: dropY,
        };
        ctx.foods.push(drop);
        indexFood(drop); // FIX G2: boost drops are visible immediately
      }
    }
  }
  // Reset drop timer when not boosting so next boost press is instant
  if (!canBoost) {
    snake.lastBoostDrop = 0;
  }

  // Boost score cost
  if (canBoost) {
    snake.boostCostAccum = (snake.boostCostAccum ?? 0) + 1;
    if (snake.boostCostAccum >= BOOST_SCORE_COST_INTERVAL) {
      snake.boostCostAccum = 0;
      snake.score = Math.max(0, snake.score - BOOST_SCORE_COST_AMOUNT);
    }
  } else {
    snake.boostCostAccum = 0;
  }

  // Length management
  const excess = snake.path.length - targetLength;
  if (excess > 0) {
    const pops = Math.min(excess, 2);
    for (let i = 0; i < pops; i++) snake.path.pop();
  }

  // P1: Path buffer trimming — cap path to target length + safety margin.
  // The path grows by 1 per tick (prepend). If the snake shrinks rapidly
  // (boost drain, death drops), excess tail lingers in the buffer.
  // This trim prevents unbounded memory growth in long sessions.
  // Margin = 10% extra for collision detection lookback + coil rendering.
  const pathCeil = Math.ceil(targetLength * 1.1) + 20;
  snake.path.trimTo(pathCeil);
  return false; // survived
}

// ==========================================================================
// Food Creation
// ==========================================================================

function makeFood(nextId: { value: number }, x: number, y: number, forceSize?: number): FoodOrb {
  let sizeIndex = 0;
  if (forceSize !== undefined) {
    sizeIndex = forceSize;
  } else {
    const roll = Math.random();
    let cumulative = 0;
    for (let i = 0; i < 3; i++) {
      cumulative += FOOD_SPAWN_WEIGHTS[i];
      if (roll <= cumulative) { sizeIndex = i; break; }
    }
  }
  // COLOR IS NOW RANDOM — decoupled from size (matches server-side makeFood).
  // A small orb can be any of the 10 palette colors, same for medium/large.
  const color = randomFoodColor();
  return {
    id: nextId.value++, x, y,
    size: FOOD_SIZES[sizeIndex], value: FOOD_VALUES[sizeIndex],
    radius: FOOD_RADII[sizeIndex], color,
    glowColor: FOOD_GLOW_COLORS[sizeIndex], magnetized: false,
    origX: x, origY: y,
  };
}

/** Post-processing wrapper: create + index into the spatial hash (FIX G2).
 *  makeFood stays pure (no side effects) for any future non-arena use; every
 *  arena spawn path goes through makeFoodIndexed instead. */
function makeFoodIndexed(nextId: { value: number }, x: number, y: number, forceSize?: number): FoodOrb {
  const f = makeFood(nextId, x, y, forceSize);
  indexFood(f);
  return f;
}

function spawnFoodBatch(nextId: { value: number }, foods: FoodOrb[], count: number, cx: number, cy: number, radius: number): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * radius; // area-uniform distribution
    foods.push(makeFoodIndexed(nextId, cx + Math.cos(a) * d, cy + Math.sin(a) * d));
  }
}

// ==========================================================================
// Food Eating (Magnet + Vacuum)
// ==========================================================================

function checkFoodEating(
  snakes: Iterable<Snake>, foods: FoodOrb[],
  fh: SpatialHash, fvc: Map<number, number>, now: number,
  useCachedHash: boolean,
  // G1 (Tier-2): when provided, frozen bots (beyond BOT_FREEZE_DIST of every
  // player, hunters exempt) skip eating/magnet queries entirely.
  freezeAnchors?: FreezeAnchor[],
  // Task 35 Fix 2: when provided, filled with {x, y, byPlayer} for every orb
  // eaten this tick — the caller converts these into same-tick replacements
  // at the eaten location via processFoodReplacements().
  eatLog?: FoodEatEvent[],
): Set<number> {
  // FIX #10: Instead of resetting ALL food magnetized flags (O(20K-50K) writes/tick),
  // only reset the ones that were magnetized last tick. Track them in _magnetizedIds.
  for (let i = 0; i < _magnetizedIds.length; i++) {
    const f = _cachedFoodById.get(_magnetizedIds[i]);
    if (f) f.magnetized = false;
  }
  _magnetizedIds.length = 0;

  // Food hash is incrementally maintained by indexFood/unindexFood on all spawns/eats.
  // Full rebuild is never needed, saving ~30ms every 300 ticks.

  const foodById = _cachedFoodById;

  const eatenIds = _eatenIdsSet;
  eatenIds.clear();
  const speedRange = FOOD_MAGNET_MAX_SPEED - FOOD_MAGNET_MIN_SPEED;

  perfEnter('food.loop');
  let _perfCandidates = 0;

  for (const snake of snakes) {
    if (!snake.alive) continue;
    const hx = snake.path.headX;
    const hy = snake.path.headY;
    // FIX OFF-4: protected snakes can now EAT. Spawn protection exists to stop
    // them being KILLED, not to lock them out of food — the old skip made every
    // spawn/respawn start with 2s of driving through the food-rich start ring
    // unable to eat anything.
    // G1: frozen bots don't eat and don't pull food (they don't move).
    if (freezeAnchors && snake.isBot && !getBotIsHunter(snake.id) &&
        isFreezeDistSq(nearestAnchorDistSq(freezeAnchors, hx, hy))) continue;

    // FIX MAGNET-2: scale both magnet boundaries with the head's LIVE radius.
    const headR = snake.bodyRadius;
    const pullDist = headR + FOOD_MAGNET_PULL_RADIUS;
    const deathDist = headR + FOOD_MAGNET_DEATH_RADIUS;
    const pullDistSq = pullDist * pullDist;
    const deathDistSq = deathDist * deathDist;

    const queryDist = Math.max(pullDist, deathDist);
    const nearby = fh.query(hx, hy, queryDist);
    _perfCandidates += nearby.length;
    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      const fid = entity.id as number;
      if (eatenIds.has(fid)) continue;
      const food = foodById.get(fid);
      if (!food) continue;

      // Use ACTUAL food position for all checks (accurate physics) —
      // kept in lockstep with the server's copy in mini-services/game-server.
      const ex = food.x;
      const ey = food.y;
      const edx = hx - ex;
      const edy = hy - ey;
      const eDistSq = edx * edx + edy * edy;

      if (eDistSq <= deathDistSq) {
        eatenIds.add(fid);
        snake.score += fvc.get(fid) ?? 1;
        // Task 35 Fix 2: record WHERE this orb was collected so the caller can
        // respawn a replacement right there (the cleared patch refills same-tick).
        if (eatLog) eatLog.push({ x: food.x, y: food.y, byPlayer: snake.isPlayer === true });
        continue;
      }

      if (FOOD_MAGNET_PULL_RADIUS > 0 && eDistSq <= pullDistSq) {
        // Cone check: only pull food within FOOD_MAGNET_CONE_DEG (±150°) of the
        // head's facing direction — only the narrow rear wedge is excluded.
        // FIX MAGNET-2: widened from ±90°, which released orbs mid-pull the
        // moment they drifted behind the head.
        let coneDiff = Math.atan2(-edy, -edx) - snake.angle;
        while (coneDiff > Math.PI) coneDiff -= 2 * Math.PI;
        while (coneDiff < -Math.PI) coneDiff += 2 * Math.PI;
        if (Math.abs(coneDiff) > MAGNET_CONE_LIMIT) continue; // outside cone
        food.magnetized = true;
        _magnetizedIds.push(fid);
        const eDist = Math.sqrt(eDistSq);
        const closeness = Math.min(1, Math.max(0, 1 - (eDist - deathDist) / MAGNET_ZONE_WIDTH));
        const pullSpeed = FOOD_MAGNET_MIN_SPEED + speedRange * closeness * closeness;
        // Use actual food position for pull direction (accurate physics)
        const adx = hx - food.x;
        const ady = hy - food.y;
        const aDist = Math.sqrt(adx * adx + ady * ady);
        if (aDist > 0.01) {
          food.x += (adx / aDist) * pullSpeed;
          food.y += (ady / aDist) * pullSpeed;
        }
      }
    }
  }

  // FIX MAGNET-1: re-anchor the hash entry (and origX/origY key) of every orb
  // the pull moved this tick, so the hash always mirrors true positions. The
  // old behavior anchored pulled orbs at their original spawn point forever —
  // orbs displaced ~40px became invisible to hash queries: rendered on screen
  // but never pullable/eatable again, even head-on ("ghost food").
  for (let i = 0; i < _magnetizedIds.length; i++) {
    const fid = _magnetizedIds[i];
    if (eatenIds.has(fid)) continue; // eaten orbs are unindexed by the caller
    const f = _cachedFoodById.get(fid);
    if (!f) continue;
    const ox = f.origX, oy = f.origY;
    if (ox === undefined || oy === undefined) continue;
    if (ox === f.x && oy === f.y) continue;
    _foodHashScratch.id = f.id; _foodHashScratch.radius = f.radius;
    _foodHashScratch.x = ox; _foodHashScratch.y = oy;
    foodHash.remove(_foodHashScratch);
    _foodHashScratch.x = f.x; _foodHashScratch.y = f.y;
    foodHash.insert(_foodHashScratch);
    f.origX = f.x; f.origY = f.y;
  }
  if ((globalThis as any).__PERF) (globalThis as any).__PERF_FOOD_CANDIDATES = _perfCandidates;
  perfExit('food.loop');
  return eatenIds;
}

// ─── Task 35 Fix 2: Eat-Location Replacement (mirror of game-server) ────────

/** Owner directive: "collected food must respawn quickly in the collected area
 *  so the area does not feel empty".
 *
 *  Every orb a REAL player eats spawns an immediate replacement 200-1000px
 *  around WHERE IT WAS EATEN — not near the head, not random on the map — so
 *  the freshly grazed patch refills the same tick it was cleared.
 *  Bot-eaten orbs replace at 25% so distant bot regions stay lively.
 *
 *  Net food delta per event is ≤ +1 and spawn volume tracks consumption 1:1,
 *  so totals stay bounded; the foodMaxCount guard is kept as a check
 *  (1M safety net — never binds in practice).
 *  Returns the number of replacements spawned. */
function processFoodReplacements(
  eatLog: FoodEatEvent[], state: GameState, nextIdRef: { value: number },
): number {
  const ac = state.arenaConfig;
  const foods = state.foods;
  let spawned = 0;
  const radiusSq = ac.mapRadiusSq;
  for (let i = 0; i < eatLog.length; i++) {
    const e = eatLog[i];
    if (!e.byPlayer && Math.random() >= 0.25) continue;
    if (foods.length >= ac.foodMaxCount) break;
    let px = 0, py = 0, ok = false;
    for (let t = 0; t < 4 && !ok; t++) {
      const a = Math.random() * Math.PI * 2;
      const d = 200 + Math.random() * 800; // 200-1000px around the eat point
      px = e.x + Math.cos(a) * d;
      py = e.y + Math.sin(a) * d;
      ok = px * px + py * py < radiusSq;
    }
    if (!ok) continue; // eaten at the very edge — sweeper owns that zone
    foods.push(makeFoodIndexed(nextIdRef, px, py));
    spawned++;
  }
  eatLog.length = 0;
  return spawned;
}


// (Collision detection moved to shared collision.ts)

// ==========================================================================
// Death & Food Distribution
// ==========================================================================

// PHASE-2 FREEZE FIX — zero-allocation corpse-sampler scratch (reused across
// kills; grown lazily to the largest corpse seen). Lockstep with
// venom-arena-client engine.ts.
let _corpseArcTargets = new Float64Array(512);
const _corpseArcPoints: Array<{ x: number; y: number }> = [];
for (let _i = 0; _i < 512; _i++) _corpseArcPoints.push({ x: 0, y: 0 });

// PHASE-2 FREEZE FIX — deferred corpse scatter (lockstep with web engine.ts).
// Deaths are processed IMMEDIATELY but the LOOT DROP is queued and flushed at
// ≤CORPSE_DROPS_PER_TICK corpses per tick — orbs appear a few frames later,
// never a stall. The queue holds dead Snake objects (removed from
// state.snakes — their paths are frozen, safe to sample late).
const CORPSE_DROPS_PER_TICK = 4;
const CORPSE_QUEUE_MAX = 120;
const _corpseQueue: Snake[] = [];
let _corpseQueueHead = 0;

/** Flush up to CORPSE_DROPS_PER_TICK queued corpse loot drops. EXPORTED for
 *  scripts/phase2-app-freeze-verify.ts. */
export function flushCorpseQueue(
  state: GameState,
  nextFoodId: { value: number },
): void {
  if (_corpseQueueHead >= _corpseQueue.length) {
    _corpseQueue.length = 0;
    _corpseQueueHead = 0;
    return;
  }
  let budget = CORPSE_DROPS_PER_TICK;
  while (budget > 0 && _corpseQueueHead < _corpseQueue.length) {
    const corpse = _corpseQueue[_corpseQueueHead++];
    killSnake(corpse, nextFoodId, state.foods, state.arenaConfig);
    budget--;
  }
  if (_corpseQueueHead >= _corpseQueue.length) {
    _corpseQueue.length = 0;
    _corpseQueueHead = 0;
  }
}

/** EXPORTED for scripts/phase2-app-freeze-verify.ts (test hook). */
export function _testQueueCorpse(snake: Snake): void {
  if (_corpseQueue.length - _corpseQueueHead < CORPSE_QUEUE_MAX) {
    _corpseQueue.push(snake);
  } else {
    throw new Error('corpse queue overflow in test hook');
  }
}

function killSnake(snake: Snake, nextFoodId: { value: number }, foods: FoodOrb[], ac: ArenaConfig): void {
  snake.alive = false;
  const dropValue = Math.max(1, snake.score);
  const segLen = snake.path.length;
  // FIX OFF-6: the old distribution computed orb COUNTS from value but capped
  // every tier by path length — an 8K corpse dropped ~18% of its value and a
  // 50K corpse ~5%, so finally cutting off the #1 snake paid almost nothing.
  // Now a fixed slot mix (capped by path length) carries the FULL value as
  // stacked per-orb value — big kills finally pay what they're worth.
  const maxFood = Math.max(1, segLen);
  // FIX RESPAWN-4 (soft cap — throttle corpse drops first): when the map is
  // at/near foodMaxCount, shrink the orb COUNT instead of pushing the count
  // past the cap (which used to halt both food maintainers — "food stopped
  // respawning after a while"). Per-orb value grows to keep the full payout.
  // A minimum of 3 orbs keeps every kill worth something.
  const room = ac.foodMaxCount - foods.length;
  const slotCount = Math.min(maxFood, 500, Math.max(room, 3));
  const largeCount = Math.max(1, Math.floor(slotCount * 0.4));
  const medCount = Math.max(1, Math.floor(slotCount * 0.3));
  const smallCount = Math.max(1, slotCount - largeCount - medCount);
  const totalFood = largeCount + medCount + smallCount;

  const sizes: Array<0 | 1 | 2> = [];
  for (let i = 0; i < largeCount; i++) sizes.push(2);
  for (let i = 0; i < medCount; i++) sizes.push(1);
  for (let i = 0; i < smallCount; i++) sizes.push(0);
  for (let i = sizes.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = sizes[i]; sizes[i] = sizes[j]; sizes[j] = tmp;
  }

  // T52 CORPSE-SCATTER FIX: distribute orbs along the VISUAL body arc
  // (0 → cachedBodyLength × SEGMENT_SPACING px of real travel) instead of
  // buffer point indices. A corpse that was boosting has a boost-stretched
  // buffer (one point per 4px instead of 2px) up to ~2× its visual arc — the
  // old index spread scattered roughly half the loot in a dotted line beyond
  // the tail (same root cause as the boost-drop bug; see path-arc.ts).
  // PHASE-2 FREEZE FIX: ONE linear walk for ALL orb positions
  // (collectPathPointsAtArcs) instead of pathPointAtArc per orb (≤500 ×
  // ~800-point path ≈ 400K sqrt per corpse) — identical results, ~100× faster.
  const visualArc = Math.max(1, snake.cachedBodyLength * SEGMENT_SPACING);
  const arcPer = totalFood > 1 ? visualArc / (totalFood - 1) : 0;
  const perOrb = Math.floor(dropValue / totalFood);
  let leftover = dropValue - perOrb * totalFood;
  if (_corpseArcTargets.length < totalFood) {
    _corpseArcTargets = new Float64Array(totalFood + 64);
    _corpseArcPoints.length = 0;
    for (let i = 0; i < _corpseArcTargets.length; i++) _corpseArcPoints.push({ x: 0, y: 0 });
  }
  for (let i = 0; i < totalFood; i++) _corpseArcTargets[i] = i * arcPer;
  collectPathPointsAtArcs(snake.path, _corpseArcTargets, totalFood, _corpseArcPoints);
  for (let i = 0; i < sizes.length; i++) {
    const dropX = _corpseArcPoints[i].x;
    const dropY = _corpseArcPoints[i].y;
    const sizeIdx = sizes[i];
    let value = perOrb;
    if (leftover > 0) { value++; leftover--; }
    if (value < 1) value = 1;
    const drop: FoodOrb = {
      id: nextFoodId.value++, x: dropX, y: dropY,
      size: FOOD_SIZES[sizeIdx], value, radius: FOOD_RADII[sizeIdx],
      color: randomFoodColor(), glowColor: FOOD_GLOW_COLORS[sizeIdx], magnetized: false,
      origX: dropX, origY: dropY,
    };
    foods.push(drop);
    indexFood(drop); // FIX G2: death drops are visible immediately
  }
}

// ==========================================================================
// Initialization
// ==========================================================================

/** Create the initial game state (player + food spawned in batches).
 *  Food is NOT spawned synchronously — the caller must call seedInitialFood()
 *  to populate food in chunks across multiple frames. This prevents the
 *  main thread from blocking for 30-50ms creating 30K objects. */
export function createInitialState(
  playerSkin?: PlayerSkinOverride | null,
  initialScore?: number,
  playerName?: string,
  arenaId?: string,
): GameState {
  const arenaConfig = getArenaConfig(arenaId);
  // FIX G2: reset module-level food index state — the hash/cache are module
  // singletons that survive across game restarts (arena switch, respawn menu).
  // Without this reset, a new game would inherit ghost entries from the old one
  // until the first periodic rebuild.
  foodHash.clear();
  _cachedFoodById.clear();
  foodValueCache.clear();
  _magnetizedIds.length = 0;
  resetBotAIState();
  // PHASE-2: drop any corpse loot queued by a previous match.
  _corpseQueue.length = 0;
  _corpseQueueHead = 0;
  const state: GameState = {
    snakes: new Map(), foods: [], player: null,
    nextFoodId: 0, showControls: true, tickCount: 0,
    botsEnabled: false,
    stars: [],
    nextStarId: 0,
    arenaConfig,
    boundaryRadius: arenaConfig.mapHalf,
  };

  const now = nowMs();

  const player = createSnake('player', playerName || 'Player', initialScore ?? 0, 0, 0, now, playerSkin);
  state.player = player;
  state.snakes.set(player.id, player);

  // Seed a small ring of food around player spawn (0-2000px) so the screen
  // isn't empty on the first frame. Keep it light — dense food makes the
  // player gain score too fast. The rest fills in via maintainMapFood.
  const nextIdRef = { value: 0 };
  spawnFoodBatch(nextIdRef, state.foods, 200, 0, 0, 2000);
  state.nextFoodId = nextIdRef.value;

  return state;
}

/** Incrementally seed food across the map. Call once per frame until returns false.
 *  Spawns 2000 food per call (safe budget for <1ms). */
export function seedInitialFood(state: GameState): boolean {
  const ac = state.arenaConfig;
  if (state.foods.length >= ac.initialFoodTarget) return false;

  // SPAWN-FREEZE FIX (owner 2026-12-04 round 3: app offline froze from spawn
  // entirely): one 2000-orb batch measured ~18ms on desktop and ~4-6× that
  // on phones — every frame for the first ~8 frames. Spawn in 250-orb
  // chunks inside a ~4ms time budget: fast devices still complete 2000 per
  // call, slow devices stretch the seeding over more frames, no stutter.
  const budgetEnd = nowMs() + 4;
  const nextIdRef = { value: state.nextFoodId };
  let spawned = 0;
  while (spawned < 2000 && state.foods.length < ac.initialFoodTarget) {
    spawnFoodBatch(nextIdRef, state.foods, 250, 0, 0, ac.initialSpawnRadius);
    spawned += 250;
    if (nowMs() >= budgetEnd) break;
  }
  state.nextFoodId = nextIdRef.value;
  return state.foods.length < ac.initialFoodTarget;
}

// ==========================================================================
// Main Game Tick
// ==========================================================================

// ISSUE-5: per-tick scratch objects hoisted OUT of gameTick (Hermes GC
// churn — ~180 allocs/sec at 60Hz for 3 small objects). All consumers use
// them synchronously within the tick, so reuse is safe.
const _tickFoodIdRef = { value: 0 };
const _tickBoundaryDead: string[] = [];
const _tickMoveCtx: MoveContext = { foods: [], nextFoodId: _tickFoodIdRef, mapHalf: 0, boundaryRadius: 0 };

export function gameTick(state: GameState, input: InputState, _dt: number): KillEvent[] {
  state.tickCount++;
  const now = nowMs();
  perfEnter('tick.total');
  const ac = state.arenaConfig;
  _tickFoodIdRef.value = state.nextFoodId;
  const foodIdRef = _tickFoodIdRef;

  // ── Pulsing boundary: 30s shrink inward, 30s grow outward ──
  // Full cycle = 60 seconds (3600 ticks at 60fps).
  // Amplitude = 8% of mapHalf. Cosine gives smooth accel/decel at endpoints.
  const PULSE_CYCLE_TICKS = 60 * 60; // 60 seconds
  const PULSE_AMPLITUDE = 0.08; // 8%
  const phase = (state.tickCount % PULSE_CYCLE_TICKS) / PULSE_CYCLE_TICKS;
  const pulseOffset = PULSE_AMPLITUDE * 0.5 * (1 - Math.cos(phase * 2 * Math.PI));
  const boundaryRadius = ac.mapHalf * (1 - pulseOffset);
  state.boundaryRadius = boundaryRadius;

  _tickMoveCtx.foods = state.foods;
  _tickMoveCtx.nextFoodId = foodIdRef;
  _tickMoveCtx.mapHalf = ac.mapHalf;
  _tickMoveCtx.boundaryRadius = boundaryRadius;
  const moveCtx = _tickMoveCtx;

  // ── PER-PLAYER STALKER SWEEP (owner 2026-12-03, web engine parity) ──
  // Exactly ONE bot is dedicated to approaching the real player (assignment
  // within ~1s of spawn). Runs BEFORE the AI + the movement freeze loop so a
  // newly assigned stalker is wake-exempt this same tick (getBotIsHunter
  // exempts stalkers). A dead stalker is replaced within ~1s.
  if (state.botsEnabled && state.tickCount % 20 === 0) {
    updatePlayerStalkers(state);
  }

  // 1. Update bot AI (compute target angles + boost decisions) — offline only
  if (state.botsEnabled && state.tickCount % ac.aiTickThrottle === 0) {
    // PERF: Pass foodHash so AI uses spatial food queries instead of random sampling
    // V3 BOT BRAIN: also pass the collision bodyHash (built during LAST tick's
    // checkCollisions — every body segment near every player) so bot survival
    // probes see real killer geometry (coiled bodies with far-away heads were
    // invisible to the old head-hash scan — bots kept ramming into coils).
    perfEnter('phase.botAI');
    updateAllBotAI(state, foodHash, bodyHash);
    perfExit('phase.botAI');
  }

  // Collect boundary-killed snakes (separate from collision kills)
  const boundaryDead = _tickBoundaryDead;
  boundaryDead.length = 0;

  // G1 (Tier-2): freeze anchors — alive real players. Collected once per tick,
  // shared by the movement loop and the food-eating pass below.
  perfEnter('phase.freezeAnchors');
  const freezeAnchors = collectFreezeAnchors(state.snakes);
  perfExit('phase.freezeAnchors');

  // 1b. V5 BOT BRAIN: EVERY-TICK emergency survival — reflex layer between
  // the throttled full-AI decisions. Without it a bot crosses 20-90px of
  // unsampled space between AI ticks and face-plants into heads/bodies it
  // never got to see. Pure reflex: head repulsion + intercept prediction +
  // body probe + immediate boost cut. Skips frozen/coiled bots internally.
  if (state.botsEnabled) {
    perfEnter('phase.botEmergency');
    updateBotEmergencySurvival(state, bodyHash, freezeAnchors);
    perfExit('phase.botEmergency');
  }

  // 2. Move player
  perfEnter('phase.moveSnakes');
  const player = state.player;
  if (player && player.alive) {
    const hitWall = moveSnake(player, input.targetAngle, input.boosting, now, moveCtx);
    if (hitWall) boundaryDead.push(player.id);
  }

  // 3. Move all bots — offline only
  if (state.botsEnabled) {
    // G1 (Tier-2): bots beyond BOT_FREEZE_DIST of every real player are
    // FROZEN — no moveSnake, no AI motion, no boost cost. They remain static
    // world geometry (bodies still collide via the shared body hash).
    // Hunters are exempt (they hunt the player from anywhere on the map).
    const boundarySq = boundaryRadius * boundaryRadius;
    for (const [id, snake] of state.snakes) {
      if (!snake.isBot || !snake.alive) continue;
      if (!getBotIsHunter(id) && !botWalkInActive(id) &&
          isFreezeDistSq(nearestAnchorDistSq(freezeAnchors, snake.path.headX, snake.path.headY))) {
        // FROZEN — but the pulsing boundary can still swallow a static bot.
        // Compare squared distance from center (no sqrt needed).
        const hx = snake.path.headX;
        const hy = snake.path.headY;
        if (hx * hx + hy * hy >= boundarySq) boundaryDead.push(id);
        continue;
      }
      const botBoost = getBotBoost(id);
      const hitWall = moveSnake(snake, snake.targetAngle, botBoost, now, moveCtx);
      if (hitWall) boundaryDead.push(id);
    }
  }
  perfExit('phase.moveSnakes');

  // 3b. Kill boundary-hit snakes (no food drop)
  for (const deadId of boundaryDead) {
    const deadSnake = state.snakes.get(deadId);
    if (deadSnake && deadSnake.alive) {
      deadSnake.alive = false;
      if (deadSnake.isBot) {
        removeBot(deadId);
        state.snakes.delete(deadId);
      }
    }
  }

  // 4. Check food eating (rebuild spatial hash per arena config)
  perfEnter('phase.foodEat');
  // PERF FOOD-RESYNC (offline lag fix): useCachedHash must be TRUE on normal
  // ticks and FALSE only on the rare resync tick. The old call passed
  // `tickCount % interval === 0` — INVERTED — so the engine rebuilt the FULL
  // 20-25K-food hash on every NON-multiple tick (598 of 600 ticks measured,
  // 7.7ms each ≈ 46% of the whole tick) and SKIPPED it on the multiples.
  // Combined with per-arena intervals of 2-6 this was the single biggest
  // offline frame cost and the source of the "start stop" judder spikes.
  // All mutation paths maintain the hash incrementally (FIX G2), so the
  // resync now runs once every 300 ticks (5s) as a self-healing safety net.
  const useCachedFoodHash = state.tickCount % FOOD_HASH_RESYNC_INTERVAL !== 0;
  const eatenIds = checkFoodEating(state.snakes.values(), state.foods, foodHash, foodValueCache, now, useCachedFoodHash, freezeAnchors, _eatLogScratch);
  perfExit('phase.foodEat');
  if (eatenIds.size > 0) {
    // FIX G2: unindex eaten food so the hash/id-cache stay render-accurate
    // (no ghost orbs between periodic rebuilds).
    for (const fid of eatenIds) {
      const f = _cachedFoodById.get(fid);
      if (f) unindexFood(f);
    }
    let writeIdx = 0;
    for (let i = 0; i < state.foods.length; i++) {
      if (!eatenIds.has(state.foods[i].id)) { state.foods[writeIdx++] = state.foods[i]; }
    }
    state.foods.length = writeIdx;
  }

  // Task 35 Fix 2: same-tick replacement of eaten orbs AT the eaten location
  // (1:1 for players, 25% for bots) — the freshly cleared patch refills before
  // the next render frame draws it.
  if (_eatLogScratch.length > 0) {
    processFoodReplacements(_eatLogScratch, state, foodIdRef);
  }

  // 5. Food management
  perfEnter('phase.foodMaint');
  // PHASE-2 FREEZE FIX: flush queued corpse loot drops FIRST (≤4 corpses per
  // tick) so this tick's food maintenance sees them — lockstep with web.
  flushCorpseQueue(state, foodIdRef);
  if (state.tickCount % ac.playerFoodInterval === 0) {
    maintainFoodAroundPlayer(state, foodIdRef, foodHash);
  }
  // Global map food for far-away bots
  if (state.tickCount % ac.mapFoodInterval === 0) {
    maintainMapFood(state, foodIdRef);
  }
  perfExit('phase.foodMaint');

  // 6. Check collisions (shared) — T3: pass ALL player anchors so body-hash
  // inserts and viewport culling measure distance to the NEAREST player.
  perfEnter('phase.collision');
  const collisionResult = checkCollisions(state.snakes, bodyHash, headHash, now, state.player?.path.headX, state.player?.path.headY, freezeAnchors);
  perfExit('phase.collision');
  for (const deadId of collisionResult.deadIds) {
    const deadSnake = state.snakes.get(deadId);
    if (deadSnake) {
      // PHASE-2 FREEZE FIX: deaths are processed immediately, but the orb
      // drop is QUEUED (≤4 corpses/tick) instead of stacking dozens of
      // 1-5ms scatters into one frame budget. Overflow falls back to
      // immediate scatter so loot can never be lost. alive=false is set HERE
      // (killSnake sets it too when it runs) — death must be immediate and
      // observable; only the LOOT is deferred.
      deadSnake.alive = false;
      if (_corpseQueue.length - _corpseQueueHead < CORPSE_QUEUE_MAX) {
        _corpseQueue.push(deadSnake);
      } else {
        killSnake(deadSnake, foodIdRef, state.foods, state.arenaConfig);
      }
      if (deadSnake.isBot) {
        removeBot(deadId);
        state.snakes.delete(deadId);
      }
    }
  }

  // 7. Respawn dead bots — offline only
  perfEnter('phase.respawn');
  if (state.botsEnabled) {
    // FIX OFF-17: adaptive fill — the fixed 8-10 respawns/tick left the first
    // ~2 seconds of every match a barren map. 8× fill during the initial
    // window lands the full arena in under a second; steady state keeps the
    // gentle trickle (no bot-flood after that).
    // SPAWN-FREEZE FIX (owner 2026-12-04 round 3: the app offline froze from
    // spawn entirely — measured 54ms/tick on desktop during the 8× burst,
    // ~300-500ms/tick on a phone = the whole first seconds frozen). The fill
    // is TIME-BUDGETED: fast devices still complete the full burst, slow
    // devices stop after ~6ms of spawn work per tick and stretch the same
    // fill over more ticks instead of hard-freezing. Steady state untouched.
    const fillMultiplier = state.tickCount < 150 ? 8 : 1;
    if (fillMultiplier > 1) {
      const fillBudgetEnd = nowMs() + 6;
      for (let r = 0; r < ac.respawnPerTick * fillMultiplier; r++) {
        // Budget check BEFORE each spawn: one dense-area spawn search alone
        // can cost ~10-15ms (desktop), so checking every spawn is the only
        // way to actually honor the ~6ms budget on slow devices.
        if (r > 0 && nowMs() >= fillBudgetEnd) break;
        respawnDeadBots(state, ac.botMix as any, createBotSnakeFactory);
      }
    } else {
      for (let r = 0; r < ac.respawnPerTick; r++) {
        respawnDeadBots(state, ac.botMix as any, createBotSnakeFactory);
      }
    }
  }

  state.nextFoodId = foodIdRef.value;

  perfExit('phase.respawn');
  perfExit('tick.total');
  perfTickDone();
  return collisionResult.killEvents;
}

// ==========================================================================
// Bot Snake Factory (avoids exposing private createSnake)
// ==========================================================================

function createBotSnakeFactory(
  id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType,
): Snake {
  return createSnake(id, name, score, x, y, now, getRandomBotSkin(), botType);
}

// ==========================================================================
// Food Management (density-based, classic .io style)
// ==========================================================================

function maintainFoodAroundPlayer(state: GameState, nextIdRef: { value: number }, fh: SpatialHash): void {
  const player = state.player;
  const refSnake = (player && player.alive && player.path.length > 0)
    ? player
    : [...state.snakes.values()].find(s => s.alive && s.path.length > 0);
  if (!refSnake) return;

  const ac = state.arenaConfig;
  const hx = refSnake.path.headX;
  const hy = refSnake.path.headY;
  const angle = refSnake.angle;
  const foods = state.foods;
  const visibleR = ac.foodVisibleRadius;
  const visibleRSq = ac.visibleRadiusSq;

  // P5 OPTIMIZATION: Use food spatial hash to count nearby food instead of
  // iterating all food items.
  // FIX RESPAWN-3: dedupe by id — boundary orbs appear in multiple hash cells
  // and were counted once per cell, inflating density and under-spawning.
  // Task 35 Fix 3: ALSO count the guaranteed-on-screen close ring (≤800px) in
  // the same pass — the pump must defend the visible screen against bot
  // grazing even when the big 4000px disc sits at its density target.
  let nearbyCount = 0;
  let closeNearby = 0;
  const closeMaxSq = FOOD_PUMP_CLOSE_MAX * FOOD_PUMP_CLOSE_MAX;
  const nearby = fh.query(hx, hy, visibleR);
  const seenIds = _densityDedupeIds;
  seenIds.clear();
  for (let i = 0; i < nearby.length; i++) {
    const id = nearby[i].id as number;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const dx = nearby[i].x - hx;
    const dy = nearby[i].y - hy;
    const distSq = dx * dx + dy * dy;
    if (distSq < visibleRSq) nearbyCount++;
    if (distSq < closeMaxSq) closeNearby++;
  }

  // Task 35 Fix 3: two independent deficits —
  //  1) big-disc deficit (density target in the 4000px disc), as before;
  //  2) close-ring deficit (visible-screen top-up, capped small).
  const bigDeficit = ac.foodDensityTarget - nearbyCount;
  const closeDeficit = FOOD_PUMP_CLOSE_TARGET - closeNearby;
  if (foods.length >= ac.foodMaxCount) return;
  const bigBatch = bigDeficit > 0 ? Math.min(bigDeficit, ac.foodRespawnBatch) : 0;
  const closeBatch = closeDeficit > 0 ? Math.min(closeDeficit, FOOD_PUMP_CLOSE_BATCH) : 0;
  if (bigBatch <= 0 && closeBatch <= 0) return;

  // Task 35 Fix 1/3: rings anchored to the player's ACTUAL visible screen
  // (grows with score as the camera zooms out), clamped to the pump band.
  const visR = Math.min(Math.max(ac.foodVisibleRadius, computeFoodVisRadius(refSnake.score)), FOOD_PUMP_MAX_RING);

  // Fix RESPAWN-5 evolution: 40% of the big batch + the whole close top-up
  // land CLOSE to the player (100-800px — guaranteed on-screen at any zoom).
  // Remaining 60%: 25% ahead cone (300-visR — food the player drives into)
  // + 35% ambient ring (200-visR, formerly capped at 4000). The old fixed
  // 200-1200px close ring + 2500px cone pushed most refill beyond what the
  // player could ever see once the snake grew.
  const closeShare = Math.ceil(bigBatch * 0.15);
  const aheadCount = Math.ceil(bigBatch * 0.50);
  const uniformCount = Math.max(0, bigBatch - closeShare - aheadCount);
  const closeCount = closeShare + closeBatch;

  for (let i = 0; i < closeCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = FOOD_PUMP_CLOSE_MIN + Math.random() * (FOOD_PUMP_CLOSE_MAX - FOOD_PUMP_CLOSE_MIN);
    foods.push(makeFoodIndexed(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist));
  }
  for (let i = 0; i < aheadCount; i++) {
    const spread = (Math.random() - 0.5) * Math.PI * 0.8;
    const dist = 300 + Math.random() * (visR - 300);
    const a = angle + spread;
    foods.push(makeFoodIndexed(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist));
  }
  for (let i = 0; i < uniformCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = 200 + Math.random() * (visR - 200);
    foods.push(makeFoodIndexed(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist));
  }
}

/** Spawn food across the entire map using a grid-based system.
 *  Divides the map into grid cells, counts food per cell in O(food), then spawns
 *  in deficit cells. Also handles despawn of out-of-bounds food.
 *
 *  FIX RESPAWN (Task 29 audit Fix 3 — "food does not respawn after some time"):
 *  - RESPAWN-1 rotating scan cursor: the deficit sweep starts at a different
 *    cell each call so the spawn budget reaches every region, instead of the
 *    row-major order spending it all on the same top-left cells every time.
 *  - RESPAWN-2 per-tier spawn batch (config mapFoodSpawnBatch, 300-600 — was
 *    a hard-coded 100, then 200) so refill outruns bot consumption instead of
 *    trending barren map-wide.
 *  - RESPAWN-3 soft foodMaxCount: at the cap the maintainer no longer halts —
 *    it redistributes, evicting stale low-value ambient orbs from SURPLUS
 *    cells (areas nobody eats) to make room for spawns into the cells that
 *    were cleared. Stacked corpse orbs (value > CORPSE_VALUE_GUARD) are never
 *    evicted, so kill payouts survive. */
function maintainMapFood(state: GameState, nextIdRef: { value: number }): void {
  const ac = state.arenaConfig;
  const foods = state.foods;
  const cellSize = ac.mapFoodGridSize;
  const halfMap = ac.mapHalf;
  const cols = ac.mapGridCols;
  const rows = ac.mapGridRows;
  const radiusSq = ac.mapRadiusSq;
  const despawnRSq = ac.despawnRadiusSq;
  const targetPerCell = ac.mapFoodTargetPerCell;
  const spawnPerCell = ac.mapFoodSpawnPerCell;
  const maxFood = ac.foodMaxCount;

  // Phase 0: Despawn out-of-bounds food + count per cell in one pass — O(food)
  const counts = _gridCounts;
  counts.fill(0);
  let writeIdx = 0;
  for (let i = 0; i < foods.length; i++) {
    const f = foods[i];
    if (f.x * f.x + f.y * f.y > despawnRSq) {
      unindexFood(f); // FIX G2: keep hash/cache in sync with despawns
      continue;
    }
    if (writeIdx !== i) foods[writeIdx] = f;
    writeIdx++;
    const col = Math.floor((f.x + halfMap) / cellSize);
    const row = Math.floor((f.y + halfMap) / cellSize);
    if (col >= 0 && col < cols && row >= 0 && row < rows) {
      counts[row * cols + col]++;
    }
  }
  foods.length = writeIdx;

  // FIX RESPAWN-1: rotate the sweep start so every call covers new ground.
  const totalCells = rows * cols;
  _mapFoodScanOffset = (_mapFoodScanOffset + 1) % totalCells;
  const scanStart = _mapFoodScanOffset;

  // FIX RESPAWN-2: plan the batch over deficit cells in rotated order
  // (≤ totalCells ≈ 144 iterations — trivial) so we know how much room is
  // needed BEFORE the global cap can silently halt the maintainer.
  const MAX_SPAWN_BATCH = ac.mapFoodSpawnBatch; // per-tier (300-600) — sized to outrun bot demand
  let planned = 0;
  for (let k = 0; k < totalCells && planned < MAX_SPAWN_BATCH; k++) {
    const idx = (k + scanStart) % totalCells;
    const count = counts[idx];
    if (count >= targetPerCell) continue;
    const col = idx % cols;
    const row = (idx - col) / cols;
    const cx = col * cellSize + cellSize / 2 - halfMap;
    const cy = row * cellSize + cellSize / 2 - halfMap;
    if (cx * cx + cy * cy > radiusSq) continue;
    planned += Math.min(targetPerCell - count, spawnPerCell);
  }

  // FIX RESPAWN-3 (soft cap): when the global cap leaves insufficient room,
  // evict stale low-value ambient orbs from SURPLUS cells (count > target —
  // regions nobody is eating) to make room. This turns foodMaxCount from a
  // hard stop into redistribution: cleared areas keep refilling even when the
  // map is "full". Candidates are scanned oldest-first (index order = spawn
  // order), so the longest-unclaimed orbs recycle first.
  const room = maxFood - foods.length;
  if (planned > room) {
    const evictNeeded = planned - room;
    let evicted = 0;
    let ew = 0;
    for (let i = 0; i < foods.length; i++) {
      const f = foods[i];
      let drop = false;
      if (evicted < evictNeeded && f.value <= CORPSE_VALUE_GUARD) {
        const col = Math.floor((f.x + halfMap) / cellSize);
        const row = Math.floor((f.y + halfMap) / cellSize);
        if (col >= 0 && col < cols && row >= 0 && row < rows) {
          const cell = row * cols + col;
          // counts[cell]-- self-caps eviction at the cell's surplus — a cell
          // can only be drained down to targetPerCell, never below.
          if (counts[cell] > targetPerCell) {
            counts[cell]--;
            unindexFood(f); // keep hash/id-cache in sync with the eviction
            evicted++;
            drop = true;
          }
        }
      }
      if (!drop) {
        if (ew !== i) foods[ew] = f;
        ew++;
      }
    }
    foods.length = ew;
  }

  // Phase 2: spawn into deficit cells in rotated order.
  let totalSpawned = 0;
  for (let k = 0; k < totalCells && totalSpawned < MAX_SPAWN_BATCH; k++) {
    const idx = (k + scanStart) % totalCells;
    const count = counts[idx];
    if (count >= targetPerCell) continue;
    const col = idx % cols;
    const row = (idx - col) / cols;
    const cx = col * cellSize + cellSize / 2 - halfMap;
    const cy = row * cellSize + cellSize / 2 - halfMap;
    if (cx * cx + cy * cy > radiusSq) continue;

    const deficit = targetPerCell - count;
    const toSpawn = Math.min(deficit, spawnPerCell, MAX_SPAWN_BATCH - totalSpawned);
    for (let i = 0; i < toSpawn; i++) {
      if (foods.length >= maxFood) return; // eviction shortfall — genuinely full
      const x = cx + (Math.random() - 0.5) * cellSize;
      const y = cy + (Math.random() - 0.5) * cellSize;
      if (x * x + y * y < radiusSq) {
        foods.push(makeFoodIndexed(nextIdRef, x, y));
        totalSpawned++;
      }
    }
  }
}

// ==========================================================================
// Player Respawn
// ==========================================================================

export function respawnPlayer(state: GameState): void {
  const ac = state.arenaConfig;
  const old = state.player;
  if (old) old.alive = false;
  const pos = findSafeSpawn(state.snakes, 0, 0, 2000, ac.safeSpawnDist, ac.safeSpawnAttempts);
  const skinOverride = old ? {
    skinId: old.skinId, bodyColor: old.color, headColor: old.headColor,
    accentColor: '', rarity: old.rarity,
  } : null;
  const newPlayer = createSnake('player', old?.name || 'Player', 0, pos.x, pos.y, nowMs(), skinOverride);
  state.player = newPlayer;
  state.snakes.set(newPlayer.id, newPlayer);
}


