// ============================================================================
// Snake Game Configuration — 85+ Admin-Tunable Parameters
// ============================================================================
// All values are plain named exports for admin slider binding.
// No imports required.
// ============================================================================

// ============================================================================
// 1. ARENA — arena grid appearance
// ============================================================================

/** Background grid cell size in pixels */
export const ARENA_GRID_SIZE = 100;

// ============================================================================
// 2. MOVEMENT — speed, turning, growth, length caps
// ============================================================================

/** Base movement speed (pixels per tick at 60fps) — 1.25 × 60 = 75 px/s
 *  2026-12-03 owner tuning: "normal 25 px/s, boost 50 px/s" was measured against
 *  a WRONG earlier report (real speed was 96 px/s, not 32). This value applies
 *  the SAME slowdown RATIO the owner asked for (25/32 = 0.78125): 96 → 75 px/s. */
export const BASE_SPEED = 3.0;

/** Speed while boosting (pixels per tick at 60fps) — Neon Serpents 3.0 × 2.3 = 6.9 px/tick (414 px/s). */
export const BOOST_SPEED = 6.9;

/** Genre-standard MINIMUM TURN RADIUS (world px) — kept for config compat;
 *  steering uses Neon Serpents crisp turnRate(m) = max(0.035, 0.11 / (1 + sqrt(m)/55)). */
export const MIN_TURN_RADIUS_BASE = 28;

/** The min turn radius floor grows with body size (tested invariant). */
export const MIN_TURN_RADIUS_PER_BODY_RADIUS = 2.2;

/** Hard cap on grown turn radius. */
export const MAX_TURN_RADIUS = 100;

// ── SMOOTH-TURN MODEL params (retained for compat) ──────────────────────────
export const TURN_RAMP_TIME = 0.3;
export const TURN_RAMP_START = 0.35;
export const TURN_RAMP_DROP = 0.12;
export const COIL_TIGHTEN_TIME = 1.2;
export const COIL_TIGHTEN_MAX = 0.45;
export const COIL_RELEASE_TIME = 0.5;
export const TURN_RAMP_DEADZONE_RAD = 0.05;
export const COIL_HOLD_DEADZONE_RAD = 0.6;

/** Nominal distance between rendered segments at start score */
export const SEGMENT_SPACING = 5;

/** Dynamic Neon Serpents segment spacing (`r * 0.55`, floored at 4px) */
export function computeSegmentSpacing(bodyRadius: number): number {
  return Math.max(4, bodyRadius * 0.55);
}

/** Neon Serpents total visual body pixel length (`40 + 12 * m^0.6`) */
export function computeVisualBodyPx(score: number): number {
  return 40 + 12 * Math.pow(Math.max(0, score), 0.6);
}

/** Starting body segment count (`n = clamp(round(40 / (9 * 0.55)), 8, 300) = 8`). */
export const START_LENGTH = 8;

/** BOT LENGTH CAP (2026-12-13, sim-phase forensics): bot bodies used to grow
 *  without limit — visual body px = 40 + 12·score^0.6, and with 500 bots
 *  eating for minutes the offline sim phase grew 10→28ms avg (spikes to
 *  115ms) until the GPU context died at 432s. Bots' SCORES keep growing
 *  (leaderboard unaffected) but their BODIES freeze at the 2500-score size
 *  (~1350px ≈ one screen length). Real players are never capped. */
export const BOT_LENGTH_SCORE_CAP = 2500;

/** Compute visual body segment count using Neon Serpents formula:
 *  `L = 40 + 12 * m^0.6`, `n = min(300, max(8, round(L / (r * 0.55))))`. */
export function computeBodyLength(score: number): number {
  const s = Math.max(0, score);
  const r = computeBodyRadius(s);
  const lenPx = computeVisualBodyPx(s);
  return Math.min(300, Math.max(START_LENGTH, Math.round(lenPx / (r * 0.55))));
}

/** FIX H2: Shortest-path angle interpolation ("lerpAngle"). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Neon Serpents radius growth: `r = 9 + sqrt(m) * 0.5` (never stops growing). */
export function computeBodyRadius(score: number): number {
  return SNAKE_RADIUS_MIN + Math.sqrt(Math.max(0, score)) * 0.5;
}

// ============================================================================
// 3. FOOD — orbs: weights, values, sizes, colors, spawn/despawn areas
// ============================================================================

/** Spawn weight probabilities for [small, medium, large] food (~10% big orbs like Neon HTML) */
export const FOOD_SPAWN_WEIGHTS: [number, number, number] = [0.90, 0.05, 0.05];

/** Point values for [small, medium, large] food */
export const FOOD_VALUES: [number, number, number] = [1, 3, 5];

/** Visual radii for [small, medium, large] food — compact crisp glowing orbs */
export const FOOD_RADII: [number, number, number] = [2.8, 3.8, 5.0];

export const FOOD_COLOR_PALETTE: readonly string[] = [
  '#ff4d6d',
  '#ff9f1c',
  '#ffe14a',
  '#7bff4d',
  '#2affb0',
  '#2ad4ff',
  '#4d7cff',
  '#a05cff',
  '#ff5cf0',
  '#ff7b4d',
  '#c6ff4d',
  '#ffffff',
];

/** Darker border shade for each palette color — used on light backgrounds. */
export const FOOD_BORDER_PALETTE: readonly string[] = [
  '#8b1630',
  '#8a4f06',
  '#806c08',
  '#2c7a12',
  '#0d7d52',
  '#0b6982',
  '#1b3b8f',
  '#4f1d8f',
  '#8a1b82',
  '#8b3915',
  '#5c8012',
  '#64748b',
];

export function borderForFoodColor(fillColor: string): string {
  const idx = FOOD_COLOR_PALETTE.indexOf(fillColor);
  if (idx >= 0) return FOOD_BORDER_PALETTE[idx]!;
  return '#1f2937';
}

export function randomFoodColor(): string {
  return FOOD_COLOR_PALETTE[Math.floor(Math.random() * FOOD_COLOR_PALETTE.length)]!;
}

/** Fill colors for [small, medium, large] food (dark themes) — legacy 3-tuple */
export const FOOD_COLORS: [string, string, string] = [
  FOOD_COLOR_PALETTE[4]!,
  FOOD_COLOR_PALETTE[7]!,
  FOOD_COLOR_PALETTE[9]!,
];

/** Glow colors for [small, medium, large] food (dark themes) — legacy 3-tuple */
export const FOOD_GLOW_COLORS: [string, string, string] = [
  FOOD_BORDER_PALETTE[4]!,
  FOOD_BORDER_PALETTE[7]!,
  FOOD_BORDER_PALETTE[9]!,
];

/** Darker high-contrast fill colors for food on light arena backgrounds */
export const FOOD_COLORS_LIGHT_BG: [string, string, string] = ['#047857', '#1d4ed8', '#be123c'];

/** Darker glow colors for food on light arena backgrounds */
export const FOOD_GLOW_COLORS_LIGHT_BG: [string, string, string] = ['#064e3b', '#1e3a8a', '#881337'];

// ============================================================================
// 4. COLLISION — snake radius, protection zones, death rules
// ============================================================================

/** Base snake radius (matches Neon Serpents starting radius 9px). */
export const SNAKE_RADIUS = 9;

/** Minimum visual body radius (at score 0). */
export const SNAKE_RADIUS_MIN = 9;

/** Spawn protection duration in milliseconds.
 *  BOT FUN FIX 2 (owner 2026-11-28: "spawning shield is not at all visible —
 *  make it 6 seconds"): raised 2s → 6s for REAL PLAYERS ONLY. During the
 *  shield the player cannot die, cannot kill, and passes through every
 *  snake body (see collision.ts). Bots get NO shield (BOT_SPAWN_PROTECTION_MS
 *  = 0 in collision.ts) and rely on safe-spawn placement instead.
 *  The renderer draws a big visible bubble + countdown ring for the full 6s. */
export const SPAWN_PROTECTION_MS = 6000;

/** Head-on-head: if true, the boosting snake wins (subject to the score
 *  fraction gate below) */
export const HEAD_ON_HEAD_BOOST_WINS = true;

/** FIX OFF-5: boost-priority in head-on collisions only applies when the
 *  booster holds at least this fraction of the other snake's score. Without
 *  the gate, a 500-score bot holding boost could one-shot a 20K snake (and
 *  players could one-shot ANY bot for the price of a boost drain).
 *  0.25 = boost still gives peers an edge, giants no longer fall to minnows. */
export const HEAD_ON_BOOST_MIN_SCORE_FRACTION = 0.25;

/** Spatial hash cell size in pixels for collision detection */
export const SPATIAL_CELL_SIZE = 100;

// ============================================================================
// 5. BOOST — drop interval, prerequisites, speed multiplier
// ============================================================================

/** Milliseconds between boost food drops (~12.5 per second). */
export const BOOST_DROP_INTERVAL = 80;

/** Number of food orbs to drop per boost interval.
 *  1 drop × 80ms ≈ 12.5 food/sec. */
export const BOOST_DROP_COUNT = 1;

/** Minimum score required to boost — must have score to spend.
 *  Score > 0 required. Boost drains 1 point every 5 ticks (~12/sec).
 *  When score hits 0, boost automatically stops. */
export const BOOST_MIN_SCORE = 1;

/** Score deducted each interval while boosting (integer — no decimals in score).
 *  Combined with BOOST_SCORE_COST_INTERVAL: 1 point every 5 ticks ≈ 12/sec at 60fps. */
export const BOOST_SCORE_COST_AMOUNT = 1;

/** Ticks between each score deduction while boosting.
 *  At 60fps: 1 point every 5 ticks ≈ 12 points/sec (matches 80ms drop interval).
 *  Replaces old float-based BOOST_SCORE_COST_PER_TICK (0.08) which caused decimal scores. */
export const BOOST_SCORE_COST_INTERVAL = 5;


// ============================================================================
// 7. SPAWN — initial spawn radius, safe positioning, respawn timing
// ============================================================================

/** Map boundary radius — the arena is a circle of this radius.
 *  29000px = 58000×58000px map. Calculated for 1000 entities:
 *  - 4000px radius for 20 bots → 2,513,274 sq px per bot
 *  - 1000 bots → √(800,000,000/π) ≈ 28,284px → rounded to 29,000px
 *  - Each bot gets ~2.6M sq px of roaming space
 *  - ~320 sec to cross at base speed — massive arena feel */
export const SPAWN_RADIUS = 29000;

/** Minimum distance from all other snakes for safe spawn.
 *  Lower for 1000-bot arena — bots are smaller (avg score ~250) and map is huge. */
export const SAFE_SPAWN_DIST = 400;

/** Max attempts to find a safe spawn position before forcing placement */
export const SAFE_SPAWN_ATTEMPTS = 100;

// ============================================================================
// 10. EXTRAPOLATION — server/client timing, interpolation, camera
// ============================================================================

/** Fixed timestep in seconds for offline game loop (targeting 60fps) */
export const FIXED_DT = 1 / 60;

/** Server tick frequency in Hz (20Hz = 50ms physics update frame) */
export const SERVER_TICK_RATE = 20;

/** Server fixed timestep in milliseconds (exactly 50ms per frame) */
export const SERVER_TICK_MS = 1000 / SERVER_TICK_RATE;

/** Server fixed timestep in seconds (0.05s) */
export const SERVER_FIXED_DT = 1 / SERVER_TICK_RATE;

/** Base camera zoom — starts closer for better visibility.
 *  Raised from 1.6 → 2.1 to fit the smaller 12000px-radius map (was 29000).
 *  At zoom 2.1, the viewport shows ~31% more world area than at zoom 1.6,
 *  so the smaller map fills the view properly without being too zoomed in. */
export const CAMERA_BASE_ZOOM = 1.0;

/** Minimum camera zoom level — lowered to support massive snakes (unlimited growth). */
const CAMERA_ZOOM_MIN = 0.15;
const CAMERA_ZOOM_FLOOR = Math.max(CAMERA_ZOOM_MIN, 0.3);

/** Camera zoom lerp factor — Neon Serpents smooth 0.04 transition. */
export const CAMERA_ZOOM_LERP = 0.04;

/** Neon Serpents viewport-responsive camera zoom:
 *  `clamp(min(W, H) / 760, 0.55, 1.25) / (1 + sqrt(m) / 50)`. */
export function computeCameraZoomForScore(score: number, canvasW?: number, canvasH?: number): number {
  const base =
    canvasW && canvasH
      ? Math.min(1.25, Math.max(0.55, Math.min(canvasW, canvasH) / 760))
      : CAMERA_BASE_ZOOM;
  // ZOOM FIX (2026-12-14, owner: "when the snake grows bigger, small snakes
  // look like dots"): the camera zoomed out with sqrt(score)/50 down to 0.15,
  // so at 40k score a small snake was ~3 px wide. Gentler curve (/70) and a
  // 0.3 floor keep other snakes readable; the renderer also enforces a
  // minimum on-screen thickness (MIN_SNAKE_SCREEN_R).
  return Math.max(CAMERA_ZOOM_FLOOR, base / (1 + Math.sqrt(Math.max(0, score)) / 70));
}

/** Assumed client screen diagonal (px) — covers 1920×1080 with margin; 4K
 *  clients get a slightly smaller margin of safety but remain covered by the
 *  1.15 scaling factor below. */
const ASSUMED_SCREEN_DIAGONAL = 2200;

/** Task 35 Fix 1: food snapshot radius for a player at `score`.
 *  = world-space half-diagonal of the client viewport at its current zoom,
 *  scaled 1.15× for margin, floored at the legacy 1400 and capped at 9000
 *  (bandwidth guard: beyond this the per-snapshot orb cap dominates anyway). */
export function computeFoodVisRadius(score: number): number {
  const zoom = computeCameraZoomForScore(score);
  const halfDiag = (ASSUMED_SCREEN_DIAGONAL / 2) / zoom;
  return Math.min(Math.max(1400, halfDiag * 1.15 + 150), 9000);
}

/** Task 35 Fix 3: pump ambient/ahead rings extend to the player's visible
 *  screen but never beyond this (world-fill beyond 6000px is the sweeper's
 *  job — the pump must stay focused where the player can SEE it). */
export const FOOD_PUMP_MAX_RING = 6000;

/** Task 35 Fix 3: the pump's guaranteed on-screen close ring. Every pump
 *  cycle drops a share of its batch inside 100-800px of the player's head —
 *  always inside the viewport at any zoom — so freshly collected areas refill
 *  where the player is actually looking. */
export const FOOD_PUMP_CLOSE_MIN = 100;
export const FOOD_PUMP_CLOSE_MAX = 400;
/** If fewer than this many orbs sit within FOOD_PUMP_CLOSE_MAX of the player,
 *  the pump spawns an extra close batch regardless of the big-disc deficit
 *  (defends the visible screen against bot grazing between pump cycles). */
export const FOOD_PUMP_CLOSE_TARGET = 120;
export const FOOD_PUMP_CLOSE_BATCH = 80;

// ============================================================================
// 11. TEXTURE_ATLAS — sprite sizes, segment counts, UV mapping
// ============================================================================

/** Base sprite size in pixels for atlas tiles */
export const SPRITE_SIZE = 64;

/** Number of distinct body segment sprite variants in the atlas */
export const BODY_SEGMENT_COUNT = 8;

/** Head sprite size in pixels (larger for detail) */
export const HEAD_SPRITE_SIZE = 80;

/** Tail sprite size in pixels (tapered) */
export const TAIL_SPRITE_SIZE = 56;

/** UV scale factor for pattern textures on snake body */
export const PATTERN_UV_SCALE = 1.0;

/** Padding in pixels between atlas tiles to prevent bleeding */
export const ATLAS_PADDING = 2;

/** Extra glow radius in pixels for legendary-quality snakes */
export const LEGENDARY_GLOW_SIZE = 16;

// ============================================================================
// 12. FOOD MAGNET — vacuum pull mechanic around snake head
// ============================================================================

/** Pull zone: food within (snake head radius + this) pixels of head center gets
 *  attracted. Set to 0 to disable magnetic pull physics (static food). */
export const FOOD_MAGNET_PULL_RADIUS = 42;

/** Death zone: food within (snake head radius + this) pixels is eaten instantly. */
export const FOOD_MAGNET_DEATH_RADIUS = 12;

/** Pull cone half-angle in degrees: 180° = full 360° radial attraction around head. */
export const FOOD_MAGNET_CONE_DEG = 180;

/** Minimum pull speed at the edge of the pull zone (pixels per tick). */
export const FOOD_MAGNET_MIN_SPEED = 4.0;

/** Maximum pull speed at the death zone boundary (pixels per tick). */
export const FOOD_MAGNET_MAX_SPEED = 14.0;

// ============================================================================
// 13. ARENA CONFIG — per-arena presets for easy/medium/hard practice arenas
// ============================================================================

import type { ArenaConfig } from './types';

/** Build an ArenaConfig with all precomputed derived values */
function buildArenaConfig(overrides: Omit<ArenaConfig,
  'mapHalf' | 'mapRadiusSq' | 'despawnRadiusSq' | 'visibleRadiusSq'
  | 'mapGridCols' | 'mapGridRows'
  | 'sightRangeSq' | 'foodSeekRangeSq'
  | 'aiDistanceTierSq' | 'rankedAiDistanceTierSq' | 'playerFleeRangeSq'
>): ArenaConfig {
  const mapHalf = overrides.spawnRadius;
  const mapGridCols = Math.ceil(mapHalf * 2 / overrides.mapFoodGridSize);
  return {
    ...overrides,
    mapHalf,
    mapRadiusSq: mapHalf * mapHalf,
    despawnRadiusSq: overrides.foodDespawnRadius * overrides.foodDespawnRadius,
    visibleRadiusSq: overrides.foodVisibleRadius * overrides.foodVisibleRadius,
    mapGridCols,
    mapGridRows: mapGridCols,
    sightRangeSq: overrides.sightRange * overrides.sightRange,
    foodSeekRangeSq: overrides.foodSeekRange * overrides.foodSeekRange,
    aiDistanceTierSq: overrides.aiDistanceTier * overrides.aiDistanceTier,
    rankedAiDistanceTierSq: overrides.rankedAiDistanceTier * overrides.rankedAiDistanceTier,
    playerFleeRangeSq: overrides.playerFleeRange * overrides.playerFleeRange,
  };
}

// ── Easy: Spacious map, passive bots, abundant food ─────────────────────

const ARENA_EASY = buildArenaConfig({
  // Map: owner 2026-12-04 round-3 directive — 6000px radius arena (was 8000).
  spawnRadius: 6000,
  foodDespawnRadius: 13000,
  safeSpawnDist: 400,
  safeSpawnAttempts: 100,

  // Food: abundant (Fix A supply rebalance — refill must outrun bot demand)
  // FOOD CAP (2026-12-13 memory fix): a REAL 100K cap (~1.5-3× the observed
  // 30-65K equilibrium) — spawns are still deficit-driven and the cap never
  // binds in normal play, but the old `Number.MAX_SAFE_INTEGER` meant bot
  // corpse orbs were never recycled (maintainMapFood's RESPAWN-3 eviction
  // only runs when the cap leaves insufficient room) and `state.foods` grew
  // without bound over a session → GC pauses → the few-minute crash.
  // At the cap, surplus ambient orbs in unvisited cells recycle (food stays
  // abundant everywhere players go) and corpse drops shrink slightly — food
  // is still never a difficulty lever.
  // Task 35 Fix 4: refill rates raised again (batch 250→450, sweep every 4
  // ticks, per-cell 150→300) so collected areas refill FASTER than bots can
  // graze them. Identical across ALL tiers (owner: food is never a difficulty
  // lever — only bots/map/AI are).
  foodMaxCount: 100_000,
  foodDensityTarget: 420,
  foodVisibleRadius: 2400,
  foodRespawnBatch: 80,
  initialSpawnRadius: 6000,
  initialFoodTarget: 9000,
  mapFoodGridSize: 250,
  mapFoodTargetPerCell: 5,
  mapFoodSpawnPerCell: 5,
  mapFoodSpawnBatch: 400,

  // Bots: 100% Neon Serpents (490 regular + 10 leaderboard giants = 500 total)
  botMix: { neon: 490, predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0, ranked: 10 },
  normalBotScoreMin: 25,
  normalBotScoreMax: 35,
  normalBotScoreExp: 1.5,
  rankedScores: [35, 34, 33, 32, 31, 30, 29, 28, 27, 25],

  // Spawn: spread across full map 200-4800px (safely inside pulsing wall)
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.80,
  rankedHomeMin: 3000,
  rankedHomeMax: 4600,
  rankedHomeJitter: 1200,

  // AI: slow reactions, narrow full-AI tier (only nearby bots run personality)
  aiTickThrottle: 3,
  aiDistanceTier: 2000,
  rankedAiDistanceTier: 4000,
  respawnPerTick: 8,
  foodHashRebuildInterval: 6,
  mapFoodInterval: 15,
  playerFoodInterval: 10,
  retargetInterval: 60,

  // Behavior (BOT FUN FIX): hunters actively come to the player from anywhere
  // (was 0 = nobody hunted on easy), flee range cut 350→90 so passive bots
  // only sidestep at point-blank instead of clearing the screen.
  sightRange: 900,
  foodSeekRange: 1200,
  bodyScanDist: 180,
  headOnRange: 250,
  playerFleeRange: 90,
  foodAggressionMult: 1.0,
  hunterFraction: 0.20,
  botBoostMult: 0.3,
});

// ── Medium: Smaller map, balanced bots, moderate food ───────────────────

const ARENA_MEDIUM = buildArenaConfig({
  // Map: 6000px radius (owner 2026-12-04 round 3) — denser than easy
  spawnRadius: 6000,
  foodDespawnRadius: 13000,
  safeSpawnDist: 400,
  safeSpawnAttempts: 100,

  // Food: parity with easy
  foodMaxCount: 100_000,
  foodDensityTarget: 420,
  foodVisibleRadius: 2400,
  foodRespawnBatch: 80,
  initialSpawnRadius: 6000,
  initialFoodTarget: 9000,
  mapFoodGridSize: 250,
  mapFoodTargetPerCell: 5,
  mapFoodSpawnPerCell: 5,
  mapFoodSpawnBatch: 400,

  // Bots: 100% Neon Serpents (490 regular + 10 leaderboard giants = 500 total)
  botMix: { neon: 490, predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0, ranked: 10 },
  normalBotScoreMin: 25,
  normalBotScoreMax: 35,
  normalBotScoreExp: 1.4,
  rankedScores: [35, 34, 33, 32, 31, 30, 29, 28, 27, 25],

  // Spawn: full map coverage safely inside pulsing wall
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.80,
  rankedHomeMin: 3000,
  rankedHomeMax: 4600,
  rankedHomeJitter: 1200,

  // AI: faster reactions (every 3 ticks), wider full-AI tier
  aiTickThrottle: 3,
  aiDistanceTier: 1500,
  rankedAiDistanceTier: 3500,
  respawnPerTick: 8,
  foodHashRebuildInterval: 4,
  mapFoodInterval: 15,
  playerFoodInterval: 10,
  retargetInterval: 45,

  // Behavior (BOT FUN FIX): more hunters (0.15→0.25), shorter flee range
  // (200→130) so medium keeps pressure on the player.
  sightRange: 1000,
  foodSeekRange: 1400,
  bodyScanDist: 220,
  headOnRange: 300,
  playerFleeRange: 130,
  foodAggressionMult: 1.3,
  hunterFraction: 0.25,
  botBoostMult: 0.6,
});

// ── Hard: Tight map, aggressive hunters, food parity with Easy ───────────
// Owner directive: food abundance must MATCH easy mode exactly — difficulty
// comes from bots/map size, never from food scarcity.

const ARENA_HARD = buildArenaConfig({
  // Map: 6000px radius (owner 2026-12-04 round 3) — denser than easy
  spawnRadius: 6000,
  foodDespawnRadius: 13000,
  safeSpawnDist: 400,
  safeSpawnAttempts: 100,

  // Food: IDENTICAL to easy
  foodMaxCount: 100_000,
  foodDensityTarget: 420,
  foodVisibleRadius: 2400,
  foodRespawnBatch: 80,
  initialSpawnRadius: 6000,
  initialFoodTarget: 9000,
  mapFoodGridSize: 250,
  mapFoodTargetPerCell: 5,
  mapFoodSpawnPerCell: 5,
  mapFoodSpawnBatch: 400,

  // Bots: 100% Neon Serpents (490 regular + 10 leaderboard giants = 500 total)
  botMix: { neon: 490, predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0, ranked: 10 },
  normalBotScoreMin: 25,
  normalBotScoreMax: 35,
  normalBotScoreExp: 1.2,
  rankedScores: [35, 34, 33, 32, 31, 30, 29, 28, 27, 25],

  // Spawn: full map coverage safely inside pulsing wall
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.80,
  rankedHomeMin: 3000,
  rankedHomeMax: 4600,
  rankedHomeJitter: 1200,

  // AI: very fast reactions (every 2 ticks), widest full-AI tier
  aiTickThrottle: 2,
  aiDistanceTier: 1200,
  rankedAiDistanceTier: 3000,
  respawnPerTick: 10,
  foodHashRebuildInterval: 2,
  mapFoodInterval: 15,
  playerFoodInterval: 10,
  retargetInterval: 30,

  // Behavior: very aggressive, bots DON'T flee player — they're the predators
  sightRange: 1200,
  foodSeekRange: 1600,
  bodyScanDist: 280,
  headOnRange: 350,
  playerFleeRange: 0,
  foodAggressionMult: 1.6,
  hunterFraction: 0.40,
  botBoostMult: 1.0,
});

/** Map from arena ID to its configuration */
export const ARENA_CONFIGS: Record<string, ArenaConfig> = {
  'practice-easy': ARENA_EASY,
  'practice-medium': ARENA_MEDIUM,
  'practice-hard': ARENA_HARD,
};

/** Default config used when no arena ID is specified (matches easy) */
const DEFAULT_ARENA_CONFIG: ArenaConfig = ARENA_EASY;

/** Resolve arena config from arena ID, fallback to default (strips regional / sibling suffixes e.g. ':DEFAULT:2') */
export function getArenaConfig(arenaId?: string): ArenaConfig {
  const baseId = arenaId?.includes(':') ? arenaId.split(':')[0] : arenaId;
  return ARENA_CONFIGS[baseId ?? ''] ?? DEFAULT_ARENA_CONFIG;
}

// ============================================================================
// 13b. ADAPTIVE OFFLINE BOT POPULATION (BOT-SCALE)
// ============================================================================
// The 999-bot default simulated the full arena on the CLIENT CPU (movement,
// AI, collisions, food) and was too heavy for phones — and mid-range laptops
// when a big crowd gathered near the player. The population is now adaptive:
//   • localStorage override 'venom:bot-count' (user control, 50-500)
//   • otherwise a device heuristic (cores / memory / mobile UA)
// respawns and leaderboard derive their target from the scaled botMix sum,
// so scaling the mix is the single lever for the whole simulation.
// ============================================================================

const OFFLINE_BOT_TARGETS = { high: 500, medium: 450, low: 350 } as const;

/** Resolve the offline bot population for THIS device.
 *  Mobile & desktop all target the full 500 bots (+ 1 player = 501 snakes)
 *  with culling maintaining solid 60fps across platforms.
 *  NATIVE PORT: localStorage is unavailable in React Native — the optional
 *  'venom:bot-count' override is read through a global bridge that App.tsx
 *  binds to AsyncStorage-backed storage (globalThis.__NM_LS__). Behavior is
 *  identical to the web (override wins, otherwise full 500 on every device).
 */
export function resolveOfflineBotTarget(): { count: number; source: 'override' | 'device' } {
  try {
    const ls = (globalThis as any).__NM_LS__;
    const raw = ls && typeof ls.getItem === 'function' ? ls.getItem('venom:bot-count') : null;
    if (raw) {
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && n >= 50 && n <= 500) return { count: n, source: 'override' };
    }
  } catch { /* private mode */ }
  // Mobile and PC all get full 500 bots (501 total snakes) — owner directive
  return { count: OFFLINE_BOT_TARGETS.high, source: 'device' };
}

/** Scale a bot mix proportionally down to `targetTotal` (never scales UP —
 *  mixes are already at most 500). Keeps at least 1 ranked bot so the
 *  leaderboard giants still exist on low-end devices. */
export function scaleBotMix(
  mix: { neon?: number; predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number },
  targetTotal: number,
): { neon?: number; predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number } {
  const neonVal = mix.neon ?? 0;
  const total = neonVal + mix.predator + mix.coiler + mix.baiter + mix.interceptor + mix.grazer + mix.trapper + mix.ranked;
  if (targetTotal >= total || total <= 0) return mix;
  const ratio = targetTotal / total;
  const out = {
    ranked: Math.max(1, Math.round(mix.ranked * ratio)),
    neon: neonVal > 0 ? Math.max(1, Math.floor(neonVal * ratio)) : 0,
    predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0,
  };
  const rest: Array<'predator' | 'coiler' | 'baiter' | 'interceptor' | 'grazer' | 'trapper'> = ['predator', 'coiler', 'baiter', 'interceptor', 'grazer', 'trapper'];
  let used = out.ranked + out.neon;
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (i === rest.length - 1) {
      out[k] = Math.max(0, targetTotal - used);
      break;
    }
    const v = Math.max(1, Math.floor((mix[k] as number) * ratio));
    out[k] = v;
    used += v;
  }
  return out;
}

// ============================================================================
// 14. BOT SKIN OVERRIDES — real skinId assignments for bots (server-safe)
// ============================================================================
// Mirrors SKIN_PRESETS from cosmetics-types.ts so the server (which cannot
// import client-only modules) can assign real preset skins to bots.
// Each entry: { skinId, bodyColor, headColor }. The client's renderSnakeFallback
// will look up getPresetVisualProps(skinId) to get the full multi-color pattern.
// ============================================================================

interface BotSkinOverride {
  skinId: string;
  bodyColor: string;
  headColor: string;
}

const BOT_SKIN_OVERRIDES: BotSkinOverride[] = [
  { skinId: 'preset-fish',          bodyColor: '#06b6d4', headColor: '#06b6d4' },
  { skinId: 'preset-lion',          bodyColor: '#f59e0b', headColor: '#f59e0b' },
  { skinId: 'preset-motorbike',     bodyColor: '#3b82f6', headColor: '#3b82f6' },
  { skinId: 'preset-coin',          bodyColor: '#fbbf24', headColor: '#fbbf24' },
  { skinId: 'preset-bumblebee',     bodyColor: '#f59e0b', headColor: '#f59e0b' },
  { skinId: 'preset-patriot',       bodyColor: '#ef4444', headColor: '#ef4444' },
  { skinId: 'preset-watermelon',    bodyColor: '#22c55e', headColor: '#22c55e' },
  { skinId: 'preset-tiger',         bodyColor: '#f97316', headColor: '#f97316' },
  { skinId: 'preset-mint',          bodyColor: '#10b981', headColor: '#10b981' },
  { skinId: 'preset-rainbow-unicorn', bodyColor: '#ef4444', headColor: '#ef4444' },
  { skinId: 'preset-brazil',        bodyColor: '#22c55e', headColor: '#22c55e' },
  { skinId: 'preset-france',        bodyColor: '#3b82f6', headColor: '#3b82f6' },
  { skinId: 'preset-pride',         bodyColor: '#ef4444', headColor: '#ef4444' },
  { skinId: 'preset-solar',         bodyColor: '#f59e0b', headColor: '#f59e0b' },
  { skinId: 'preset-cosmic',        bodyColor: '#6366f1', headColor: '#6366f1' },
  { skinId: 'preset-lava',          bodyColor: '#ef4444', headColor: '#ef4444' },
  { skinId: 'preset-tron',          bodyColor: '#06b6d4', headColor: '#06b6d4' },
  { skinId: 'preset-mech',          bodyColor: '#64748b', headColor: '#64748b' },
  { skinId: 'preset-gold-dragon',   bodyColor: '#f59e0b', headColor: '#f59e0b' },
];

/** Get a random bot skin override (real skinId + matching colors) */
export function getRandomBotSkinOverride(): BotSkinOverride {
  return BOT_SKIN_OVERRIDES[Math.floor(Math.random() * BOT_SKIN_OVERRIDES.length)];
}


// ─── Task 38: online arena population cap + real-player spawn anchoring ────
// Online-mode-only consumers (mini-services/game-server). The offline engine
// never reads these — single-player keeps its own spawn/population behavior.
//
// ONLINE_ARENA_PLAYER_CAP: total ALIVE snakes per arena (real players + bots).
// Every real join displaces exactly ONE bot (1:1 eviction) so the arena stays
// alive at 500 total live entities. Restored to 500 (original design) — must
// match the server's ONLINE_ARENA_PLAYER_CAP in venom-arena-server.
export const ONLINE_ARENA_PLAYER_CAP = 500;
// Dynamic Arena Scaling: when alive real players >= ARENA_SCALING_THRESHOLD,
// a new sibling arena spawns and the client shows a CHOICE modal:
//   "Join Active Crowded Arena (NNN players)" vs "Join Fresh New Arena (0 players)"
//
// Default 450 (production). The server must use the same value — override
// via NEXT_PUBLIC_ARENA_SCALING_THRESHOLD env so both stay in sync. For demo
// testing, set to 2 (sibling spawns after 2 real players).
export const ARENA_SCALING_THRESHOLD = parseInt(
  process.env.NEXT_PUBLIC_ARENA_SCALING_THRESHOLD || '450', 10
);
// New joiners spawn on a ring [SPAWN_ANCHOR_MIN_DIST, SPAWN_ANCHOR_MAX_DIST]
// around a random alive real player (never a boosting one), with a bigger
// safety floor (ANCHORED_SAFE_DIST) against ALL snakes, clamped inside the
// arena disc (boundaryRadius − ANCHORED_CLAMP_MARGIN). Falls back to the
// legacy random map-center spawn when no anchor candidate exists or all
// anchored attempts fail the safety check.
export const SPAWN_ANCHOR_MIN_DIST = 1500;
export const SPAWN_ANCHOR_MAX_DIST = 3000;
export const ANCHORED_SAFE_DIST = 1000;
export const ANCHORED_CLAMP_MARGIN = 1500;
