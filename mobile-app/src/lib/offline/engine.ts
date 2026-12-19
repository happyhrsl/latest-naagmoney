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
import { pathPointAtArc, trimPathByArc, tightenPathCoils } from './path-arc'; // T52: arc-based boost drops + coil-safe trim
import { perfEnter, perfExit, perfTickDone } from './perf-ticks';
import { simPhaseEnter, simPhaseExit } from './sim-phases';
import { nowMs } from './now';
// NATIVE PORT: the web imports SKIN_PRESETS (73 free preset skins) from the
// cosmetics panel types. The native equivalent is the generated PRESET_SKINS
// catalog in src/lib/game/preset-skins.ts (same 73 ids, same colors —
// bodyColor = web colors[0], accentColor = web colors[1]), so bots look
// exactly like they do on the web.
import { PRESET_SKINS } from '@/lib/game/preset-skins';
// NATIVE PORT: data-only module (no canvas machinery) carrying the web
// catalog's 56 basic `ns-*` bot-pool skins — same ids/colors, same shape.
import { getNeonBotSkinEntries } from '@/lib/game/neon-serpents';
import {
  // MOVEMENT
  BASE_SPEED, BOOST_SPEED, MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS, MAX_TURN_RADIUS, SEGMENT_SPACING,
  TURN_RAMP_TIME, TURN_RAMP_START, TURN_RAMP_DROP, COIL_TIGHTEN_TIME, COIL_TIGHTEN_MAX, COIL_RELEASE_TIME,
  TURN_RAMP_DEADZONE_RAD, COIL_HOLD_DEADZONE_RAD,
  FIXED_DT,
  computeBodyLength, computeBodyRadius, computeVisualBodyPx, BOT_LENGTH_SCORE_CAP,
  SPAWN_PROTECTION_MS,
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
  tickCount: number;
}

// ─── Module-level singletons ─────────────────────────────────────────────────

const foodHash = new SpatialHash();
const bodyHash = new SpatialHash();
const headHash = new SpatialHash();

// ─── Bot Skin Pool ───────────────────────────────────────────────────────────
/** Pre-computed skin overrides from all free presets + Neon Serpents skins */
const BOT_SKIN_POOL: PlayerSkinOverride[] = [
  ...PRESET_SKINS.map((p) => ({
    skinId: p.id,
    bodyColor: p.bodyColor,
    headColor: p.bodyColor,
    accentColor: p.accentColor ?? p.bodyColor,
    rarity: 'common' as SkinRarity,
  })),
  ...getNeonBotSkinEntries().map((ns) => ({
    skinId: ns.skinId,
    bodyColor: ns.bodyColor,
    headColor: ns.headColor,
    accentColor: ns.headColor,
    rarity: 'common' as SkinRarity,
  })),
];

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
// FOOD COMPACTOR (2026-12-13, live-site crash forensics): density ceiling
// slack over foodDensityTarget (25% + 60 orbs ≈ 585 at target 420) and the
// per-call despawn batch. See maintainFoodAroundPlayer.
const FOOD_COMPACT_SLACK = 60 + Math.round(0.25 * 420);
const FOOD_COMPACT_BATCH = 48;
const _compactPick: FoodOrb[] = [];
const _compactIds = new Set<number>();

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

  const pathTarget = Math.max(Math.ceil((computeVisualBodyPx(startScore) + 60) / BASE_SPEED), 16);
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
  // FIX SAFE-SPAWN-UNITS (P1): pre-compute body sample points ONCE per call.
  // The old body check used cachedBodyLength — a SEGMENT count — as a
  // PATH-INDEX bound. Path points are per-tick (~3px apart at 60Hz), while
  // segments sit r*0.55 apart, so the check covered only a fraction of the
  // real body (score-500 snake: ~93px checked of ~540px; score-2000: ~204px
  // of ~1188px) and respawns materialized inside the UNCHECKED rear of coils,
  // killing the player the moment the 6s shield expired. Samples are now
  // spaced by ACCUMULATED PIXEL DISTANCE across the snake's true VISUAL body
  // length (computeVisualBodyPx — the same math the renderer uses) + margin.
  const headSafeDistSq = safeDist * safeDist;
  const bodies: { pts: number[]; safeDistSq: number }[] = [];
  for (const [, snake] of snakes) {
    if (!snake.alive) continue;
    const bodySafeDist = Math.max(40, snake.bodyRadius * 4 + 20);
    const pts: number[] = [];
    const visualPx = computeVisualBodyPx(snake.score) + 80;
    const plen = snake.path.length;
    let acc = 0;
    let nextAt = 24; // sample every ~24px of body arc (≤ ~48 samples even for a giant)
    let px = snake.path.headX;
    let py = snake.path.headY;
    for (let i = 1; i < plen && acc < visualPx; i++) {
      const nx = snake.path.getX(i);
      const ny = snake.path.getY(i);
      acc += Math.sqrt((nx - px) * (nx - px) + (ny - py) * (ny - py));
      px = nx;
      py = ny;
      if (acc >= nextAt) {
        nextAt += 24;
        pts.push(nx, ny);
        if (pts.length >= 96) break; // 48 points cap — plenty for the test
      }
    }
    if (pts.length > 0) bodies.push({ pts, safeDistSq: bodySafeDist * bodySafeDist });
  }

  // FIX SAFE-SPAWN-FALLBACK (P1): the old code returned a COMPLETELY UNCHECKED
  // point after the attempt budget (with 500 bots the ring search exhausts
  // regularly — ~55 head discs of r=400 ≈ 27M px² inside the 12.6M px² ring),
  // so respawns could land on a bot. Retry with progressively tighter rings
  // and reduced clearance instead; never return an unchecked point.
  const passes = [
    { radius: spawnRadius, dist: safeDist, attempts },
    { radius: Math.min(spawnRadius, 1000), dist: Math.min(safeDist, 200), attempts: 60 },
    { radius: Math.min(spawnRadius, 400), dist: Math.min(safeDist, 80), attempts: 60 },
  ];
  for (const pass of passes) {
    for (let attempt = 0; attempt < pass.attempts; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const d = 200 + Math.random() * Math.max(1, pass.radius - 200);
      const x = nearX + Math.cos(a) * d;
      const y = nearY + Math.sin(a) * d;
      let safe = true;
      for (const [, snake] of snakes) {
        if (!snake.alive) continue;
        const dx = snake.path.headX - x;
        const dy = snake.path.headY - y;
        if (dx * dx + dy * dy < headSafeDistSq) { safe = false; break; }
      }
      if (safe) {
        for (const body of bodies) {
          const pts = body.pts;
          for (let i = 0; i < pts.length; i += 2) {
            const bdx = pts[i] - x;
            const bdy = pts[i + 1] - y;
            if (bdx * bdx + bdy * bdy < body.safeDistSq) { safe = false; break; }
          }
          if (!safe) break;
        }
      }
      if (safe) return { x, y };
    }
  }
  // Absolute last resort — tightest ring, smallest clearance. Still chosen by
  // the SAME checks (best effort), never blind.
  const a = Math.random() * Math.PI * 2;
  const d = 100 + Math.random() * 300;
  return { x: nearX + Math.cos(a) * d, y: nearY + Math.sin(a) * d };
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
  // Neon Serpents crisp steering: turnRate(m) = max(0.035, 0.11 / (1 + sqrt(m) / 55))
  const maxTurn = Math.max(0.035, 0.11 / (1 + Math.sqrt(Math.max(0, snake.score)) / 55));

  const clampedTurn = Math.max(-maxTurn, Math.min(maxTurn, diff));
  const clampedLook = Math.max(-1.3, Math.min(1.3, diff));
  snake.look = (snake.look ?? 0) + (clampedLook - (snake.look ?? 0)) * 0.25;
  snake.angle += clampedTurn;
  if (snake.angle > Math.PI) snake.angle -= 2 * Math.PI;
  else if (snake.angle < -Math.PI) snake.angle += 2 * Math.PI;

  // Neon Serpents smooth growth queue: drain eaten mass gradually into score
  if ((snake.pendingMass ?? 0) > 0) {
    const pend = snake.pendingMass!;
    const gr = Math.min(pend, 0.3 + pend * 0.03, 6);
    snake.score += gr;
    snake.pendingMass = pend - gr;
  }

  // Detect boost transition for instant first drop
  const boostJustStarted = canBoost && !snake.boosting;
  const boostChanged = canBoost !== snake.boosting;
  snake.boosting = canBoost;
  snake.speed = canBoost ? BOOST_SPEED : BASE_SPEED;
  if (boostChanged) snake.cachedVisualTailIdx = -1;

  // Path buffer movement
  snake.prevHeadX = snake.path.headX;
  snake.prevHeadY = snake.path.headY;
  snake.renderPrevAngle = snake.angle;

  const newHeadX = snake.path.getX(0) + Math.cos(snake.angle) * snake.speed;
  const newHeadY = snake.path.getY(0) + Math.sin(snake.angle) * snake.speed;

  // Arena boundary — DEATH on touch (matches Neon Serpents (R - 6)^2 check)
  const distFromCenter = Math.sqrt(newHeadX * newHeadX + newHeadY * newHeadY);
  const bRadius = ctx.boundaryRadius;
  if (distFromCenter >= Math.max(100, bRadius - 6)) {
    // FIX WALL-SHIELD (P2): a real player inside its 6s spawn shield cannot
    // die — but the wall kill bypassed the shield entirely (latent: any spawn
    // placement near the pulsing boundary killed a fresh spawn with no killer
    // name). Bounce the heading back toward the arena center instead; bots
    // and unshielded players still die on touch.
    if (!snake.isBot && now - snake.spawnTime < SPAWN_PROTECTION_MS) {
      snake.angle = Math.atan2(-newHeadY, -newHeadX) + (Math.random() - 0.5) * 0.2;
      snake.targetAngle = snake.angle;
      snake.prevAngle = snake.angle;
      snake.renderPrevAngle = snake.angle;
      snake.path.prepend(snake.path.getX(0) + Math.cos(snake.angle) * snake.speed, snake.path.getY(0) + Math.sin(snake.angle) * snake.speed);
      return false;
    }
    return true; // caller must kill this snake
  }

  snake.path.prepend(newHeadX, newHeadY);

  // Neon Serpents dual-pass coil tightening (rmin=0.6*r, full midpoint pull):
  // every tick for player (60Hz), deterministic 20Hz for turning bots
  if (!snake.isBot || ((Math.abs(snake.angle - snake.prevAngle) > 0.002) && ((snake.id.charCodeAt(4) || 0) + ctx.tickCount) % 3 === 0)) {
    tightenPathCoils(snake.path, snake.bodyRadius, canBoost, 10, (snake as any)._cachedTailMaxIdx);
  }

  // Growth / Shrink — use cached body length, recompute when score changes.
  // BOT LENGTH CAP: bots' bodies are frozen at the BOT_LENGTH_SCORE_CAP size
  // (sim-phase forensics — uncapped bot growth drove the offline sim from
  // 10→28ms avg until the context died at 432s). Score still grows; only the
  // body stops. Real players are never capped.
  const lenScore = snake.isBot ? Math.min(snake.score, BOT_LENGTH_SCORE_CAP) : snake.score;
  if (snake.score !== snake.cachedBodyScore) {
    snake.cachedBodyLength = computeBodyLength(lenScore);
    snake.bodyRadius = computeBodyRadius(lenScore);
    snake.cachedBodyScore = snake.score;
    snake.cachedVisualTailIdx = -1;
  }
  const visualPx = computeVisualBodyPx(lenScore);
  const targetLength = Math.ceil((visualPx + 60) / BASE_SPEED);

  // Boost food drop — every 11 ticks (~183ms) matching Neon Serpents HTML
  if (canBoost) {
    snake.boostCostAccum = (snake.boostCostAccum ?? 0) + 1;
    snake.score = Math.max(0, snake.score - 0.25);
    if (boostJustStarted || snake.boostCostAccum >= 11) {
      snake.boostCostAccum = 0;
      snake.lastBoostDrop = now;
      const p = pathPointAtArc(snake.path, visualPx);
      const dropX = p.x + (Math.random() - 0.5) * snake.bodyRadius * 1.4;
      const dropY = p.y + (Math.random() - 0.5) * snake.bodyRadius * 1.4;
      const drop: FoodOrb = {
        id: ctx.nextFoodId.value++, x: dropX, y: dropY,
        size: 'small', value: 1.65, radius: FOOD_RADII[0],
        color: randomFoodColor(), glowColor: FOOD_GLOW_COLORS[0], magnetized: false,
        origX: dropX, origY: dropY,
      };
      ctx.foods.push(drop);
      indexFood(drop);
    }
  } else {
    snake.boostCostAccum = 0;
    snake.lastBoostDrop = 0;
  }

  // Arc-length management: retains slack points inside tightened spirals while caching visual tail index
  void targetLength;
  const needExactTrim = !snake.isBot || canBoost
    || (snake as any)._cachedTailMaxIdx === undefined
    || (((snake.id.charCodeAt(4) || 0) + ctx.tickCount) & 3) === 0;
  if (needExactTrim) {
    (snake as any)._cachedTailMaxIdx = trimPathByArc(snake.path, visualPx, 100);
  } else {
    (snake as any)._cachedTailMaxIdx = Math.min(snake.path.length - 2, ((snake as any)._cachedTailMaxIdx as number) + 1);
  }
  (snake as any)._cachedTailScore = snake.score;
  (snake as any)._cachedTailFresh = true;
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
    // G1 parity with the server's food loop: frozen bots don't eat and don't
    // pull food (they don't move — nothing they'd eat can change). This was
    // the remaining per-tick cost after the freeze restore: all 500 bots ran
    // the spatial-hash food query + magnet math every tick. Frozen means
    // static geometry NO player can see, so skipping is invisible.
    if (snake.isBot && (snake as any).isFrozen) continue;
    const hx = snake.path.headX;
    const hy = snake.path.headY;
    // FIX OFF-4: protected snakes can now EAT. Spawn protection exists to stop
    // them being KILLED, not to lock them out of food — the old skip made every
    // spawn/respawn start with 2s of driving through the food-rich start ring
    // unable to eat anything.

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
        snake.pendingMass = (snake.pendingMass ?? 0) + (fvc.get(fid) ?? 1);
        // Task 35 Fix 2: record WHERE this orb was collected so the caller can
        // respawn a replacement right there (the cleared patch refills same-tick).
        if (eatLog) eatLog.push({ x: food.x, y: food.y, byPlayer: snake.isPlayer === true });
        continue;
      }

      if (FOOD_MAGNET_PULL_RADIUS > 0 && eDistSq <= pullDistSq) {
        let coneDiff = Math.atan2(-edy, -edx) - snake.angle;
        while (coneDiff > Math.PI) coneDiff -= 2 * Math.PI;
        while (coneDiff < -Math.PI) coneDiff += 2 * Math.PI;
        if (Math.abs(coneDiff) > MAGNET_CONE_LIMIT) continue; // outside cone
        food.magnetized = true;
        _magnetizedIds.push(fid);
        const eDist = Math.sqrt(eDistSq);
        const closeness = Math.min(1, Math.max(0, 1 - (eDist - deathDist) / MAGNET_ZONE_WIDTH));
        const pullSpeed = FOOD_MAGNET_MIN_SPEED + speedRange * closeness * closeness;
        const adx = hx - food.x;
        const ady = hy - food.y;
        const aDist = Math.sqrt(adx * adx + ady * ady);
        if (aDist > 0.01) {
          const step = Math.min(pullSpeed, aDist);
          food.x += (adx / aDist) * step;
          food.y += (ady / aDist) * step;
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

function killSnake(
  snake: Snake,
  nextFoodId: { value: number },
  foods: FoodOrb[],
  ac: ArenaConfig,
  boundaryRadius?: number,
  dropFood = true,
): void {
  snake.alive = false;
  // OWNER RULE (2026-12-13): a snake that dies by touching the arena
  // boundary drops NO food. Only kills by another snake leave a corpse.
  if (!dropFood) return;
  const totalMass = snake.score + (snake.pendingMass ?? 0);
  const dropValue = Math.max(8, Math.floor(totalMass * 0.9));
  const segLen = snake.path.length;
  const maxFood = Math.max(6, segLen);
  const room = ac.foodMaxCount - foods.length;
  const slotCount = Math.min(maxFood, 90, Math.max(room, 6));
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

  const maxOrbR = Math.max(100, (boundaryRadius ?? ac.mapHalf) - 26);
  const visualArc = Math.max(1, computeVisualBodyPx(snake.score));
  const arcPer = totalFood > 1 ? visualArc / (totalFood - 1) : 0;
  const perOrb = Math.floor(dropValue / totalFood);
  let leftover = dropValue - perOrb * totalFood;
  const jitter = Math.max(1, snake.bodyRadius * 0.85);
  for (let i = 0; i < sizes.length; i++) {
    const p = pathPointAtArc(snake.path, i * arcPer);
    const sizeIdx = sizes[i];
    let value = perOrb;
    if (leftover > 0) { value++; leftover--; }
    if (value < 1) value = 1;
    let dropX = p.x + (Math.random() - 0.5) * jitter;
    let dropY = p.y + (Math.random() - 0.5) * jitter;
    const dSq = dropX * dropX + dropY * dropY;
    if (dSq > maxOrbR * maxOrbR) {
      const s = maxOrbR / Math.sqrt(dSq);
      dropX *= s;
      dropY *= s;
    }
    const orbR = Math.max(FOOD_RADII[sizeIdx], Math.min(10.5, 2.8 + Math.sqrt(value) * 1.15));
    const drop: FoodOrb = {
      id: nextFoodId.value++, x: dropX, y: dropY,
      size: FOOD_SIZES[sizeIdx], value, radius: orbR,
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

  // DEV DEBUG ONLY: venom:debug-score lets a local dev/QA override the starting
  // score to profile big-snake performance. Ignored in normal play (guard is a
  // try/catch'd storage read that only local testers set).
  // NATIVE PORT: localStorage is unavailable in React Native — the optional
  // override is read through the global bridge App.tsx binds to the storage
  // wrapper (globalThis.__NM_LS__), mirroring resolveOfflineBotTarget().
  let startScore = initialScore ?? 30;
  try {
    const ls = (globalThis as any).__NM_LS__;
    const dbg = ls && typeof ls.getItem === 'function' ? ls.getItem('venom:debug-score') : null;
    if (dbg) startScore = parseInt(dbg, 10) || 30;
  } catch { /* not available */ }
  const player = createSnake('player', playerName || 'Player', startScore, 0, 0, now, playerSkin);
  state.player = player;
  state.snakes.set(player.id, player);

  // Seed uniform initial food across the entire arena + light starter ring around spawn
  const nextIdRef = { value: 0 };
  spawnFoodBatch(nextIdRef, state.foods, 1500, 0, 0, arenaConfig.initialSpawnRadius);
  state.nextFoodId = nextIdRef.value;

  return state;
}

/** Incrementally seed food across the map. Call once per frame until returns false.
 *  Spawns up to 2000 food per call within a ~4ms time budget — slow devices
 *  (phones) stretch the seeding over more frames instead of stuttering
 *  (SPAWN-FREEZE FIX: one 2000-orb batch measured ~18ms on desktop, ~4-6×
 *  that on phones, every frame for the first ~8 frames). */
export function seedInitialFood(state: GameState): boolean {
  const ac = state.arenaConfig;
  if (state.foods.length >= ac.initialFoodTarget) return false;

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

// ISSUE-5: per-tick scratch objects hoisted OUT of gameTick — the offline
// engine ran at 60Hz, so 3 small allocations per tick (foodIdRef, moveCtx,
// boundaryDead array) were ~180 allocs/sec of pure GC churn. All consumers
// use them synchronously within the tick, so reuse is safe.
const _tickFoodIdRef = { value: 0 };
const _tickBoundaryDead: string[] = [];
const _tickMoveCtx: MoveContext = { foods: [], nextFoodId: _tickFoodIdRef, mapHalf: 0, boundaryRadius: 0, tickCount: 0 };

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
  _tickMoveCtx.tickCount = state.tickCount;
  const moveCtx = _tickMoveCtx;

  // ── PER-PLAYER STALKER SWEEP (owner 2026-12-03) ──
  // Exactly ONE bot is dedicated to approaching the real player (assignment
  // within ~1s of spawn — owner budget is 15s). Runs BEFORE the AI + the
  // movement freeze loop so a newly assigned stalker is wake-exempt this
  // same tick (getBotIsHunter exempts stalkers). A dead stalker is replaced
  // within ~1s so engagement never stops.
  if (state.botsEnabled && state.tickCount % 20 === 0) {
    updatePlayerStalkers(state);
  }

  // 1. Update Neon bot AI — offline only.
  // PERF (2026-12-11, big-snake tick cost): stagger 4→6 (15Hz→10Hz per bot).
  // Measured profile at 20K score: phase.botAI = 2.9ms/tick. The think loop
  // cost is dominated by per-bot hash queries (findBestFoodTarget +
  // probeForeignBody × rays). 10Hz decisions with the every-2-tick reflex
  // layer (below) still exceeds the 150-250ms reaction window Neon Serpents
  // bots were tuned for; wander/AI behavior is visually unchanged.
  if (state.botsEnabled) {
    perfEnter('phase.botAI'); simPhaseEnter('ai');
    updateAllBotAI(state, foodHash, bodyHash, 6);
    perfExit('phase.botAI'); simPhaseExit('ai');
  }

  // Collect boundary-killed snakes (separate from collision kills)
  const boundaryDead = _tickBoundaryDead;
  boundaryDead.length = 0;

  // G1 (Tier-2): freeze anchors — alive real players. Collected once per tick,
  // shared by the movement loop and the food-eating pass below.
  perfEnter('phase.freezeAnchors'); simPhaseEnter('frz');
  const freezeAnchors = collectFreezeAnchors(state.snakes);
  // G1 PERF RESTORE (2026-12-11): mark bots' frozen state once per tick.
  // isFrozen gates movement (below), food queries (checkFoodEating) and
  // collision pass-2 attackers — the server marks bots the same way.
  // Freeze window is throttled to every 5 ticks: a bot at 60px/s covers
  // 5px per 5 ticks vs a 6000px threshold — wakes BEFORE entering the shell.
  if (state.botsEnabled && state.tickCount % 5 === 0) {
    // OFFLINE SPEED FIX (2026-12-13 audit, owner console: sim 20-27 ms per
    // frame at 500 bots → fps 12-17, and the 2-ticks-per-frame cap turned
    // that into SLOW MOTION — "the snake feels slower as it grows"). The
    // 6000 px multiplayer freeze radius covered the whole 6000 px practice
    // map, so all 500 bots were simulated every tick. Offline there is one
    // viewer: bots more than (its visible radius + 800 px) away are paused
    // until the player approaches — never on screen. All 500 bots still exist.
    const pl = state.player;
    const viewR = pl && pl.alive ? Math.max(2600, computeFoodVisRadius(pl.score) + 800) : 0;
    const freezeSq = viewR > 0 ? viewR * viewR : undefined;
    for (const [, s] of state.snakes) {
      if (!s.isBot || !s.alive) continue;
      (s as any).isFrozen = isFreezeDistSq(nearestAnchorDistSq(freezeAnchors, s.path.headX, s.path.headY), freezeSq);
    }
  }
  perfExit('phase.freezeAnchors'); simPhaseExit('frz');

  // 1b. V5 BOT BRAIN: EVERY-TICK emergency survival — reflex layer between
  // the throttled full-AI decisions. Without it a bot crosses 20-90px of
  // unsampled space between AI ticks and face-plants into heads/bodies it
  // never got to see. Pure reflex: head repulsion + intercept prediction +
  // body probe + lateral body guard + immediate boost cut. Skips
  // frozen/coiled bots internally.
  if (state.botsEnabled && state.tickCount % 2 === 0) {
    perfEnter('phase.botEmergency'); simPhaseEnter('emrg');
    updateBotEmergencySurvival(state, bodyHash, freezeAnchors);
    perfExit('phase.botEmergency'); simPhaseExit('emrg');
  }

  // 2. Move player
  perfEnter('phase.moveSnakes'); simPhaseEnter('move');
  const player = state.player;
  if (player && player.alive) {
    const hitWall = moveSnake(player, input.targetAngle, input.boosting, now, moveCtx);
    if (hitWall) boundaryDead.push(player.id);
  }

  // 3. Move all bots — offline only.
  // G1 PERF RESTORE (2026-12-11): bots beyond 6000px of the player hard-freeze
  // (same regime as the game server). Before this, ALL 500 bots ran moveSnake
  // every tick — the measured source of the 50-130ms-per-tick long tasks on
  // the live site. The freeze predicate + boundary check below are O(1).
  if (state.botsEnabled) {
    const boundaryRSq = boundaryRadius * boundaryRadius;
    for (const [id, snake] of state.snakes) {
      if (!snake.isBot || !snake.alive) continue;
      if ((snake as any).isFrozen) {
        // Frozen: static geometry; boundary can still swallow them (matches server)
        const fhx = snake.path.headX;
        const fhy = snake.path.headY;
        if (fhx * fhx + fhy * fhy >= boundaryRSq) boundaryDead.push(id);
        continue;
      }
      const botBoost = getBotBoost(id);
      const hitWall = moveSnake(snake, snake.targetAngle, botBoost, now, moveCtx);
      if (hitWall) boundaryDead.push(id);
    }
  }
  perfExit('phase.moveSnakes'); simPhaseExit('move');

  // 3b. Kill boundary-hit snakes (no food drop — owner rule)
  for (const deadId of boundaryDead) {
    const deadSnake = state.snakes.get(deadId);
    if (deadSnake && deadSnake.alive) {
      killSnake(deadSnake, foodIdRef, state.foods, ac, boundaryRadius, false);
      if (deadSnake.isBot) {
        removeBot(deadId);
        state.snakes.delete(deadId);
      }
    }
  }

  // 4. Check food eating (rebuild spatial hash per arena config)
  perfEnter('phase.foodEat'); simPhaseEnter('food');
  const useCachedFoodHash = state.tickCount % FOOD_HASH_RESYNC_INTERVAL !== 0;
  const eatenIds = checkFoodEating(state.snakes.values(), state.foods, foodHash, foodValueCache, now, useCachedFoodHash, freezeAnchors, _eatLogScratch);
  perfExit('phase.foodEat'); simPhaseExit('food');
  if (eatenIds.size > 0) {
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

  if (_eatLogScratch.length > 0) {
    processFoodReplacements(_eatLogScratch, state, foodIdRef);
  }

  // 5. Food management
  perfEnter('phase.foodMaint'); simPhaseEnter('fmnt');
  if (state.tickCount % ac.playerFoodInterval === 0) {
    maintainFoodAroundPlayer(state, foodIdRef, foodHash);
  }
  if (state.tickCount % ac.mapFoodInterval === 0) {
    maintainMapFood(state, foodIdRef);
  }
  perfExit('phase.foodMaint'); simPhaseExit('fmnt');

  // 6. Check collisions (shared)
  perfEnter('phase.collision'); simPhaseEnter('col');
  // PERF (2026-12-12): pass tickCount so checkCollisions can rebuild the
  // body hash every 2nd tick (halves the measured 2.05ms/tick hashBuild).
  const collisionResult = checkCollisions(state.snakes, bodyHash, headHash, now, state.player?.path.headX, state.player?.path.headY, freezeAnchors, state.tickCount);
  perfExit('phase.collision'); simPhaseExit('col');
  for (const deadId of collisionResult.deadIds) {
    const deadSnake = state.snakes.get(deadId);
    if (deadSnake) {
      killSnake(deadSnake, foodIdRef, state.foods, state.arenaConfig, boundaryRadius);
      if (deadSnake.isBot) {
        removeBot(deadId);
        state.snakes.delete(deadId);
      }
    }
  }

  // 7. Respawn dead bots — offline only
  perfEnter('phase.respawn'); simPhaseEnter('resp');
  if (state.botsEnabled) {
    const fillMultiplier = state.tickCount < 150 ? 8 : 1;
    if (fillMultiplier > 1) {
      const fillBudgetEnd = nowMs() + 6;
      for (let r = 0; r < ac.respawnPerTick * fillMultiplier; r++) {
        if (r > 0 && nowMs() >= fillBudgetEnd) break;
        if (!respawnDeadBots(state, ac.botMix as any, createBotSnakeFactory, undefined, bodyHash)) break;
      }
    } else {
      for (let r = 0; r < ac.respawnPerTick; r++) {
        if (!respawnDeadBots(state, ac.botMix as any, createBotSnakeFactory, undefined, bodyHash)) break;
      }
    }
  }

  state.nextFoodId = foodIdRef.value;

  perfExit('phase.respawn'); simPhaseExit('resp');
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
// Food Management (uniform 360° disc density)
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
  const foods = state.foods;
  const visibleR = ac.foodVisibleRadius;
  const visibleRSq = ac.visibleRadiusSq;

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

  // FOOD COMPACTOR (2026-12-13, live-site crash forensics): density used
  // to grow WITHOUT BOUND — corpse drops (up to 90 orbs per death, hundreds
  // of bot deaths over minutes) pile on top of foodDensityTarget and
  // nothing ever removed the excess. The production debugger measured
  // visible food 266→1205 (2.9× the 420 target) while fps fell 60→8 over
  // ~3.5 minutes, ending in the GPU context reset (offline crash). Policy:
  // when the visible ring exceeds the target by 25% + 60, despawn the
  // OLDEST orbs (lowest id — fresh corpse drops carry the highest ids and
  // are kept longest, so the reward stays collectable) back down toward
  // the target, batched to avoid frame spikes. Runs every 10 ticks, so
  // the ceiling holds with up to ~290 despawns/sec of headroom.
  // VANISHING-FOOD FIX (2026-12-13 audit, measured in a real browser): this
  // compactor used to trigger whenever the 2400px ring held more than
  // target+165 orbs — which is the NORMAL map density — and deleted the 48
  // oldest orbs anywhere in that ring, on screen included, 6 times a second.
  // Result: ~5 orbs blinked out next to the player for every orb eaten, and
  // total food drained 16.6k → 11k in a minute. Now it only acts on a real
  // pile-up (2× the density target) and only removes orbs OUTSIDE the
  // player's visible screen (computeFoodVisRadius = screen half-diagonal at
  // the current zoom + margin), farthest first — the player never sees it.
  if (nearbyCount > Math.max(ac.foodDensityTarget * 2, ac.foodDensityTarget + FOOD_COMPACT_SLACK)) {
    const excess = nearbyCount - ac.foodDensityTarget * 2;
    const toRemove = Math.min(Math.max(excess, 0), FOOD_COMPACT_BATCH);
    const safeR = computeFoodVisRadius(refSnake.score);
    const safeRSq = safeR * safeR;
    const outerR = Math.max(visibleR, safeR + 800);
    const candidates = outerR > visibleR ? fh.query(hx, hy, outerR) : nearby;
    _compactPick.length = 0;
    _compactIds.clear();
    for (let i = 0; i < candidates.length && toRemove > 0; i++) {
      const ent = candidates[i];
      const id = ent.id as number;
      if (_compactIds.has(id)) continue; // straddles two hash cells
      const dx = ent.x - hx;
      const dy = ent.y - hy;
      const dSq = dx * dx + dy * dy;
      if (dSq <= safeRSq) continue; // on (or near) the player's screen — never touch
      const real = _cachedFoodById.get(id);
      if (!real || real.value > CORPSE_VALUE_GUARD) continue;
      _compactIds.add(id);
      _compactPick.push(real);
    }
    _compactIds.clear();
    const n = Math.min(toRemove, _compactPick.length);
    if (n > 0) {
      // Farthest from the player first.
      _compactPick.sort((a, b) => ((b.x - hx) ** 2 + (b.y - hy) ** 2) - ((a.x - hx) ** 2 + (a.y - hy) ** 2));
      for (let i = 0; i < n; i++) {
        unindexFood(_compactPick[i]);
        _compactIds.add(_compactPick[i].id as number);
      }
      let writeIdx = 0;
      for (let i = 0; i < foods.length; i++) {
        if (!_compactIds.has(foods[i].id)) foods[writeIdx++] = foods[i];
      }
      foods.length = writeIdx;
      _compactIds.clear();
    }
  }

  const bigDeficit = ac.foodDensityTarget - nearbyCount;
  const closeDeficit = FOOD_PUMP_CLOSE_TARGET - closeNearby;
  if (foods.length >= ac.foodMaxCount) return;
  const bigBatch = bigDeficit > 0 ? Math.min(bigDeficit, ac.foodRespawnBatch) : 0;
  const closeBatch = closeDeficit > 0 ? Math.min(closeDeficit, FOOD_PUMP_CLOSE_BATCH) : 0;
  if (bigBatch <= 0 && closeBatch <= 0) return;

  const visR = Math.min(Math.max(ac.foodVisibleRadius, computeFoodVisRadius(refSnake.score)), FOOD_PUMP_MAX_RING);
  const radiusSq = ac.mapRadiusSq;
  const totalCount = bigBatch + closeBatch;

  for (let i = 0; i < totalCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = 200 + Math.sqrt(Math.random()) * Math.max(200, visR - 200);
    const px = hx + Math.cos(a) * dist;
    const py = hy + Math.sin(a) * dist;
    if (px * px + py * py >= radiusSq) continue;
    foods.push(makeFoodIndexed(nextIdRef, px, py));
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


