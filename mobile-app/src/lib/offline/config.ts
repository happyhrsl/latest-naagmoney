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

/** Base movement speed (pixels per tick at 60fps) — 0.75 × 60 = 45 px/s
 *  NEON SERPENTS FEEL (owner 2026-12-10): raised with the server retune by the
 *  same 1.92× factor (0.75 × 2.4/1.25 = 1.44 px/tick = 86 px/s) so the phone
 *  keeps its deliberate view-proportional pacing (~0.6× of the desktop world
 *  speed — smaller screens show less world at the same zoom). */
export const BASE_SPEED = 1.44;

/** Speed while boosting (pixels per tick at 60fps) — 2.3× base (Neon Serpents
 *  BOOST_MULT = 2.3): 3.31 × 60 = 199 px/s. */
export const BOOST_SPEED = 3.31;

/** Neon Serpents mass-based turn rate — rad per 60Hz tick. Lockstep instance
 *  of venom-arena-server/src/lib/snake/config.ts computeTurnRate (same
 *  formula; offline applies it directly per 60Hz tick). */
export function computeTurnRate(score: number): number {
  return Math.max(0.035, 0.11 / (1 + Math.sqrt(Math.max(score, 0)) / 55));
}

/** Multiplier on the minimum turn radius WHILE BOOSTING. Was hardcoded 1.35 in
 *  both moveSnake implementations; 2026-12-07 owner report "turn while boosting
 *  is not that accurate" → boost now turns EXACTLY as tight as normal speed.
 *  MUST stay identical to venom-arena-server/src/lib/snake/config.ts. */
export const BOOST_TURN_RADIUS_MULT = 1.0;

/** Genre-standard MINIMUM TURN RADIUS (world px) — the tightest circle any
 *  snake can hold, at ANY speed. The per-tick turn cap is derived FROM this
 *  radius (maxTurn = speed / minTurnRadius), exactly like the classic .io
 *  arenas: boosting makes you faster, not tighter. */
export const MIN_TURN_RADIUS_BASE = 10;

/** The min turn radius floor grows with body size: radius = max(BASE,
 *  PER_BODY_RADIUS × bodyRadius), then CAPPED at MAX_TURN_RADIUS. 2.2 →
 *  minimum circle diameter ≈ 4.4 body widths — a visibly wide coil,
 *  never a hairpin. */
export const MIN_TURN_RADIUS_PER_BODY_RADIUS = 1.2;

/** Hard cap on the grown turn radius so even the biggest snakes can still
 *  steer. Without this, radius = PER_BODY_RADIUS × bodyRadius grows without
 *  bound (a score-1M snake would need a ~1700px turning circle and be unable
 *  to turn). Applied as min(grown, MAX_TURN_RADIUS). */
export const MAX_TURN_RADIUS = 60;

// ── SMOOTH-TURN MODEL (friend spec, owner-approved 2026-12-04) ──────────────
// MUST MATCH venom-arena-server/src/lib/snake/config.ts + the web client
// config (NMVA/venom-arena-client/src/lib/snake/config.ts) — the online
// server, the web offline engine and this app offline engine all run the
// same model so the snake feels identical everywhere.
export const TURN_RAMP_TIME = 0.3;
export const TURN_RAMP_START = 1.0; // PHASE-1: instant authority (head rotates the instant touch/joystick input changes — no 35% ramp)
export const TURN_RAMP_DROP = 0.12;
export const COIL_TIGHTEN_TIME = 0.6; // PHASE-1: coil cinches in 0.6s (was 1.2s)
export const COIL_TIGHTEN_MAX = 0.18; // PHASE-1: 18% radius cinch (was 45%)
export const COIL_RELEASE_TIME = 0.5;
export const TURN_RAMP_DEADZONE_RAD = 0.05;
export const COIL_HOLD_DEADZONE_RAD = 0.6;

/** Distance between consecutive segment positions in the path history */
export const SEGMENT_SPACING = 8;

/** Starting body segment count for new snakes. */
export const START_LENGTH = 4;

/** Logarithmic body length growth — same pattern as bodyRadius.
 *  Formula: length = START_LENGTH + RATE × ln(1 + score / OFFSET)
 *  No hard cap — naturally flattens but ALWAYS grows (different scores = different lengths).
 *  Fitted to checkpoints: 0→15 | 1K→100 | 10K→288 | 50K→451 | 100K→523 | 1M→764 */
const LENGTH_GROWTH_RATE = 45;
const LENGTH_GROWTH_OFFSET = 800;

/** Compute visual body length (segments) from score using logarithmic growth.
 *  Same structure as computeBodyRadius — fast early, flattens at high scores, no cap.
 *  Score 0→4 | 100→20 | 500→60 | 1K→93 | 5K→214 | 10K→276 | 50K→435 | 100K→507 | 1M→748 */
export function computeBodyLength(score: number): number {
  return Math.floor(START_LENGTH + LENGTH_GROWTH_RATE * Math.log(1 + score / LENGTH_GROWTH_OFFSET));
}

/** FIX H2: Shortest-path angle interpolation ("lerpAngle").
 *  Interpolates from angle `a` to angle `b` by fraction `t` (0–1), always taking
 *  the SHORT way around the circle (handles the ±π wrap correctly).
 *  Used by the renderer to interpolate head rotation between physics ticks
 *  (offline, alpha = accumulator fraction) or snapshots (online, alpha = time
 *  since last snapshot / interval). Without this, the head sprite snaps to the
 *  post-tick angle each tick while its position glides — the "head tilt/snap"
 *  artifact. Snake.prevAngle already stores the pre-tick angle; this pairs
 *  with it. Server-safe (pure function, no DOM). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Dual-logarithmic radius growth — two logarithmic terms for balanced growth.
 *  Primary: fast early growth (RATE_1=2.36 / OFFSET_1=300)
 *  Secondary: slow continuous growth at high scores (RATE_2=0.65 / OFFSET_2=100K)
 *  Score 0→3  |  1K→6.5  |  5K→9.8  |  10K→11.4  |  25K→13.6  |  100K→17.2  |  1M→25.0 */
export function computeBodyRadius(score: number): number {
  return SNAKE_RADIUS_MIN
    + SNAKE_RADIUS_GROWTH_RATE_1 * Math.log(1 + score / SNAKE_RADIUS_GROWTH_OFFSET_1)
    + SNAKE_RADIUS_GROWTH_RATE_2 * Math.log(1 + score / SNAKE_RADIUS_GROWTH_OFFSET_2);
}


// ============================================================================
// 3. FOOD — orbs: weights, values, sizes, colors, spawn/despawn areas
// ============================================================================

/** Spawn weight probabilities for [small, medium, large] food */
export const FOOD_SPAWN_WEIGHTS: [number, number, number] = [0.93, 0.04, 0.03];

/** Point values for [small, medium, large] food */
export const FOOD_VALUES: [number, number, number] = [1, 3, 5];

/** Visual radii for [small, medium, large] food — reduced for cleaner look */
export const FOOD_RADII: [number, number, number] = [2, 3, 4];

// ============================================================================
// FOOD COLORS — 10-color vibrant palette (slither.io style)
// ============================================================================
// MUST mirror the server's FOOD_COLOR_PALETTE in venom-arena-server/src/lib/snake/config.ts.
// Color is decoupled from size — makeFood() picks a RANDOM palette index.
// The renderer buckets food by COLOR STRING (up to 10 buckets) and draws
// fill + stroke(border) for each, giving every orb a visible rim against
// any background.
//
// The legacy 3-element FOOD_COLORS / FOOD_GLOW_COLORS tuples are kept below
// for backward compat with code that indexes by sizeIndex.
export const FOOD_COLOR_PALETTE: readonly string[] = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // yellow
  '#84cc16', // lime
  '#22c55e', // green
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
];

/** Darker border shade for each palette color — used by the renderer to stroke
 *  a rim around every food orb so it stays visible against matching backgrounds. */
export const FOOD_BORDER_PALETTE: readonly string[] = [
  '#7f1d1d', // red-dark
  '#7c2d12', // orange-dark
  '#713f12', // yellow-dark
  '#365314', // lime-dark
  '#14532d', // green-dark
  '#134e4a', // teal-dark
  '#0e4f5e', // cyan-dark
  '#1e3a8a', // blue-dark
  '#4c1d95', // violet-dark
  '#831843', // pink-dark
];

/** Helper: look up the matching border color for a given fill color.
 *  Returns the dark shade for known palette colors; falls back to gray-800. */
export function borderForFoodColor(fillColor: string): string {
  const idx = FOOD_COLOR_PALETTE.indexOf(fillColor);
  if (idx >= 0) return FOOD_BORDER_PALETTE[idx]!;
  return '#1f2937'; // gray-800 fallback
}

/** Helper: pick a random color from the palette (used by client-side makeFood
 *  in offline/practice mode). Mirrors the server's randomFoodColor(). */
export function randomFoodColor(): string {
  return FOOD_COLOR_PALETTE[Math.floor(Math.random() * FOOD_COLOR_PALETTE.length)]!;
}

/** Fill colors for [small, medium, large] food (dark themes) — legacy 3-tuple */
export const FOOD_COLORS: [string, string, string] = [
  FOOD_COLOR_PALETTE[4]!, // green (small)
  FOOD_COLOR_PALETTE[7]!, // blue (medium)
  FOOD_COLOR_PALETTE[9]!, // pink (large)
];

/** Glow colors for [small, medium, large] food (dark themes) — legacy 3-tuple */
export const FOOD_GLOW_COLORS: [string, string, string] = [
  FOOD_BORDER_PALETTE[4]!, // green-dark
  FOOD_BORDER_PALETTE[7]!, // blue-dark
  FOOD_BORDER_PALETTE[9]!, // pink-dark
];

/** Darker high-contrast fill colors for food on light arena backgrounds */
export const FOOD_COLORS_LIGHT_BG: [string, string, string] = ['#047857', '#1d4ed8', '#be123c'];

/** Darker glow colors for food on light arena backgrounds */
export const FOOD_GLOW_COLORS_LIGHT_BG: [string, string, string] = ['#064e3b', '#1e3a8a', '#881337'];

// ============================================================================
// 4. COLLISION — snake radius, protection zones, death rules
// ============================================================================

/** Collision/food-eat radius — stays constant regardless of score (fair gameplay).
 *  Bigger snakes LOOK fatter (visual radius grows) but hitbox stays the same. */
export const SNAKE_RADIUS = 3;

/** Minimum visual body radius (at score 0). Thin starting snake. */
export const SNAKE_RADIUS_MIN = 3;

/** Primary radius growth rate: dominant early-game growth.
 *  Formula term: RATE_1 × ln(1 + score / OFFSET_1)
 *  Reaches ~13.6 radius at score 25K. */
const SNAKE_RADIUS_GROWTH_RATE_1 = 2.36;

/** Primary radius growth offset. */
const SNAKE_RADIUS_GROWTH_OFFSET_1 = 300;

/** Secondary radius growth rate: slow continuous growth at high scores.
 *  Prevents radius from completely flattening. */
const SNAKE_RADIUS_GROWTH_RATE_2 = 0.65;

/** Secondary radius growth offset. */
const SNAKE_RADIUS_GROWTH_OFFSET_2 = 100000;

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

/** Milliseconds between boost food drops (~6.25 per second).
 *  2026-12-07 owner round 2: "double the interval of food drop while boosting"
 *  — was 80ms (~12.5 food/sec); interval DOUBLED so boosting drops HALF the
 *  food per second (6.25/sec). Score burn unchanged (see BOOST_SCORE_COST). */
export const BOOST_DROP_INTERVAL = 160;

/** Number of food orbs to drop per boost interval.
 *  1 drop × 160ms ≈ 6.25 food/sec (owner round 2: was 80ms ≈ 12.5/sec). */
export const BOOST_DROP_COUNT = 1;

/** Minimum score required to boost — must have score to spend.
 *  Score > 0 required. Boost drains 1 point every 5 ticks (~12/sec).
 *  When score hits 0, boost automatically stops. */
export const BOOST_MIN_SCORE = 1;

/** Score deducted each interval while boosting (integer — no decimals in score).
 *  Combined with BOOST_SCORE_COST_INTERVAL: 1 point every 5 ticks ≈ 12/sec at 60fps. */
export const BOOST_SCORE_COST_AMOUNT = 1;

/** Ticks between each score deduction while boosting.
 *  At 60fps: 1 point every 5 ticks ≈ 12 points/sec (drop interval is now 160ms —
 *  score burn intentionally unchanged by the owner round-2 drop-rate halving).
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
 *  Raised from 1.6 → 2.1 to fit the smaller 8000px-radius map (owner 2026-12-04).
 *  At zoom 2.1, the viewport shows ~31% more world area than at zoom 1.6,
 *  so the smaller map fills the view properly without being too zoomed in. */
export const CAMERA_BASE_ZOOM = 2.1;

/** Minimum camera zoom level — lowered to support massive snakes (unlimited growth).
 *  At zoom 0.15, the viewport shows ~9× more world area than at zoom 1.35. */
const CAMERA_ZOOM_MIN = 0.15;

/** Camera zoom lerp factor (0–1, lower = smoother zoom transitions).
 *  0.015 → 90% convergence in ~153 frames (2.5s at 60fps).
 *  Combined with gradual target changes, the player barely notices zoom shifting. */
export const CAMERA_ZOOM_LERP = 0.015;

/** Score bracket size for camera zoom quantization (camera.ts ZOOM_SCORE_BRACKET).
 *  Defined here so the SERVER can reproduce the client's exact zoom from a
 *  player's score (Task 35 Fix 1: per-player dynamic food visibility). */
const CAMERA_ZOOM_SCORE_BRACKET = 200;

/** Task 35 Fix 1: compute the camera zoom a client WILL show for a given score.
 *  MUST stay in lockstep with updateCameraInterpolated() in camera.ts — the
 *  online server uses this to size each player's food snapshot radius so food
 *  is delivered across the player's ENTIRE visible screen, not just a fixed
 *  1400px disc around the head (the old behavior that made ~half of every
 *  respawn batch land in space the client never received). Server-safe. */
export function computeCameraZoomForScore(score: number): number {
  const quantizedScore = Math.floor(score / CAMERA_ZOOM_SCORE_BRACKET) * CAMERA_ZOOM_SCORE_BRACKET;
  const targetLength = computeBodyLength(quantizedScore);
  const lengthFactor = Math.log2(Math.max(targetLength / START_LENGTH, 1));
  const quantizedBodyRadius = computeBodyRadius(quantizedScore);
  const bodyRatio = quantizedBodyRadius / SNAKE_RADIUS_MIN;
  const widthFactor = Math.log2(Math.max(bodyRatio, 1)) * 0.8;
  const totalGrowth = lengthFactor + widthFactor;
  return Math.max(CAMERA_ZOOM_MIN, CAMERA_BASE_ZOOM - totalGrowth * 0.12);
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
export const FOOD_PUMP_CLOSE_TARGET = 360; // 2026-12-07 owner round 2: triple the food — every food-density knob ×3 (was 120)
export const FOOD_PUMP_CLOSE_BATCH = 240; // ×3 with the target (was 80) — refill speed scales with 3× density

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
 *  attracted. NEON SERPENTS FEEL (owner 2026-12-10): re-enabled at 70 — the
 *  reference build eats with reach = snakeRadius + 70, so orbs visibly FLY
 *  into your head. Set to 0 to disable magnetic pull physics (static food). */
export const FOOD_MAGNET_PULL_RADIUS = 70;

/** Death zone: food within (snake head radius + this) pixels is eaten instantly.
 *  12px = generous contact eating boundary matching Slither.io mechanics:
 *  food is consumed as soon as the head circle touches or sweeps over it,
 *  without requiring microscopic pixel precision. */
export const FOOD_MAGNET_DEATH_RADIUS = 12;

/** Pull cone half-angle in degrees: food is attracted only within ±150° of the
 *  head's facing direction (only the narrow rear wedge is excluded).
 *  FIX MAGNET-2: widened from ±90° — the narrow cone released orbs mid-pull
 *  the instant they drifted behind the head, stranding them beside the trail
 *  on every grazing pass ("food moves but doesn't get collected"). */
export const FOOD_MAGNET_CONE_DEG = 150;

/** Minimum pull speed at the edge of the pull zone (pixels per tick).
 *  FIX MAGNET-2: raised 1.0 → 2.5 so edge-zone orbs keep pace with BASE_SPEED
 *  (2.0) and converge into the mouth instead of trailing behind a moving head
 *  until the cone cut them loose. */
export const FOOD_MAGNET_MIN_SPEED = 2.5;

/** Maximum pull speed at the death zone boundary (pixels per tick).
 *  Quadratic ramp from MIN to MAX creates the snappy vacuum snap. */
export const FOOD_MAGNET_MAX_SPEED = 10.0;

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
  // NO FOOD CAP (owner directive): 1,000,000 is a memory safety net that never
  // binds in practice (real equilibrium 30-65K) — spawns are deficit-driven.
  // Task 35 Fix 4: refill rates raised again (batch 250→450, sweep every 4
  // ticks, per-cell 150→300) so collected areas refill FASTER than bots can
  // graze them. Identical across ALL tiers (owner: food is never a difficulty
  // lever — only bots/map/AI are).
  foodMaxCount: Number.MAX_SAFE_INTEGER,
  foodDensityTarget: 2400,
  foodVisibleRadius: 4000,
  foodRespawnBatch: 450,
  initialSpawnRadius: 6000,
  initialFoodTarget: 48000,
  mapFoodGridSize: 4000,
  mapFoodTargetPerCell: 1500,
  mapFoodSpawnPerCell: 1500,
  mapFoodSpawnBatch: 1200,

  // Bots: 490 normal + 10 ranked = 500 (owner directive: 500, not 999)
  // BOT FUN FIX (owner 2026-11-28: "bots run away, player hardly sees bots"):
  // old mix was 64% flee-types (grazer/trapper/baiter) — bots ran from the
  // player instead of fighting. Rebalanced to 54% aggressive so the player
  // sees action immediately; total stays 490 normal + 10 ranked.
  botMix: { predator: 120, coiler: 60, baiter: 45, interceptor: 85, grazer: 90, trapper: 90, ranked: 10 },
  normalBotScoreMin: 50,
  normalBotScoreMax: 450,
  normalBotScoreExp: 1.2,
  rankedScores: [50000, 42000, 35000, 28000, 22000, 17000, 13000, 10000, 8500, 8000],

  // Spawn: spread across full map 200-27840px
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.96,
  rankedHomeMin: 6000,
  rankedHomeMax: 10000,
  rankedHomeJitter: 3000,

  // AI: slow reactions, narrow full-AI tier (only nearby bots run personality)
  aiTickThrottle: 6,
  aiDistanceTier: 2000,
  rankedAiDistanceTier: 4000,
  respawnPerTick: 8,
  foodHashRebuildInterval: 6,
  mapFoodInterval: 20,
  playerFoodInterval: 6,
  retargetInterval: 60,

  // Behavior (BOT FUN FIX): hunters actively come to the player from anywhere
  // (was 0 = nobody hunted on easy/offline), flee range cut 350→90 so passive
  // bots only sidestep at point-blank instead of clearing the screen.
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

  // Food: Task 35 Fix 5 — FULL parity with easy (owner directive: food count
  // and refill speed are the same in every mode; only map size differs).
  foodMaxCount: Number.MAX_SAFE_INTEGER,
  foodDensityTarget: 2400,
  foodVisibleRadius: 4000,
  foodRespawnBatch: 450,
  initialSpawnRadius: 6000,
  initialFoodTarget: 48000,
  mapFoodGridSize: 4000,
  mapFoodTargetPerCell: 1500,
  mapFoodSpawnPerCell: 1500,
  mapFoodSpawnBatch: 1200,

  // Bots: 490 normal + 10 ranked = 500 (owner directive: 500, not 999)
  botMix: { predator: 108, coiler: 59, baiter: 44, interceptor: 88, grazer: 78, trapper: 113, ranked: 10 },
  normalBotScoreMin: 50,
  normalBotScoreMax: 450,
  normalBotScoreExp: 1.2,
  rankedScores: [70000, 60000, 50000, 42000, 35000, 28000, 22000, 17000, 12000, 10000],

  // Spawn: full map coverage 200-19200px
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.96,
  rankedHomeMin: 6000,
  rankedHomeMax: 10000,
  rankedHomeJitter: 2000,

  // AI: faster reactions (every 4 ticks), wider full-AI tier
  aiTickThrottle: 4,
  aiDistanceTier: 1500,
  rankedAiDistanceTier: 3500,
  respawnPerTick: 8,
  foodHashRebuildInterval: 4,
  mapFoodInterval: 20,
  playerFoodInterval: 6,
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

  // Food: IDENTICAL to easy (seed 60K, 300/cell, density 3000 @ 4000px) + NO CAP
  // Task 35 Fix 4: same raised refill rates as every other tier.
  foodMaxCount: Number.MAX_SAFE_INTEGER,
  foodDensityTarget: 2400,
  foodVisibleRadius: 4000,
  foodRespawnBatch: 450,
  initialSpawnRadius: 6000,
  initialFoodTarget: 48000,
  mapFoodGridSize: 3500,
  mapFoodTargetPerCell: 1500,
  mapFoodSpawnPerCell: 1500,
  mapFoodSpawnBatch: 1200,

  // Bots: 490 normal + 10 ranked = 500 (owner directive: 500, not 999)
  botMix: { predator: 137, coiler: 88, baiter: 29, interceptor: 108, grazer: 24, trapper: 104, ranked: 10 },
  normalBotScoreMin: 50,
  normalBotScoreMax: 450,
  normalBotScoreExp: 1.2,
  rankedScores: [100000, 85000, 70000, 58000, 48000, 38000, 30000, 23000, 18000, 12000],

  // Spawn: full map coverage 200-13440px
  botSpawnInner: 200,
  botSpawnOuterFactor: 0.96,
  rankedHomeMin: 6000,
  rankedHomeMax: 10000,
  rankedHomeJitter: 1500,

  // AI: very fast reactions (every 2 ticks), widest full-AI tier
  aiTickThrottle: 2,
  aiDistanceTier: 1200,
  rankedAiDistanceTier: 3000,
  respawnPerTick: 10,
  foodHashRebuildInterval: 2,
  mapFoodInterval: 20,
  playerFoodInterval: 6,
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

/** PHASE-4: exported for scripts/phase4-app-bots-verify.ts (parity test). */
export const OFFLINE_BOT_TARGETS = { high: 500, medium: 450, low: 350 } as const;

/** PHASE-4 (owner 2026-12-06): SESSION-ONLY auto tier. The in-match perf
 *  watchdog may lower the bot population for THIS SESSION when the device
 *  provably cannot hold ~50Hz — but it is NEVER persisted (the old
 *  'venom:bot-count:auto' storage tier made a single laggy match downgrade
 *  the arena to 200 bots FOREVER — the "app spawns 200 bots vs website 500"
 *  report). The session tier lives in module memory only: it resets on every
 *  app start and auto-recovers back to 500 when frame times stabilize. */
let _sessionAutoBotCount: number | null = null;

/** Set/clear the session-only watchdog tier (null = cleared → full 500). */
export function setSessionAutoBotCount(count: number | null): void {
  _sessionAutoBotCount = count === null ? null : Math.max(50, Math.min(500, Math.round(count)));
}

/** Current session tier (test/diagnostic hook). */
export function getSessionAutoBotCount(): number | null {
  return _sessionAutoBotCount;
}

/** Resolve the offline bot population for THIS device.
 *  Mobile & desktop all target the full 500 bots (+ 1 player = 501 snakes)
 *  with culling maintaining solid 60fps across platforms.
 *  NATIVE PORT: localStorage is unavailable in React Native — the optional
 *  'venom:bot-count' override is read through a global bridge that App.tsx
 *  binds to AsyncStorage-backed storage (globalThis.__NM_LS__). Behavior is
 *  identical to the web (override wins, otherwise full 500 on every device).
 *  Priority: user override > session watchdog tier > 500.
 */
export function resolveOfflineBotTarget(): { count: number; source: 'override' | 'device' | 'device-auto' } {
  try {
    const ls = (globalThis as any).__NM_LS__;
    const raw = ls && typeof ls.getItem === 'function' ? ls.getItem('venom:bot-count') : null;
    if (raw) {
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && n >= 50 && n <= 500) return { count: n, source: 'override' };
    }
  } catch { /* private mode */ }
  if (_sessionAutoBotCount !== null) {
    return { count: _sessionAutoBotCount, source: 'device-auto' };
  }
  // Mobile and PC all get full 500 bots (501 total snakes) — owner directive
  return { count: OFFLINE_BOT_TARGETS.high, source: 'device' };
}

/** Scale a bot mix proportionally down to `targetTotal` (never scales UP —
 *  mixes are already at most 500). Keeps at least 1 ranked bot so the
 *  leaderboard giants still exist on low-end devices. */
export function scaleBotMix(
  mix: { predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number },
  targetTotal: number,
): { predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number } {
  const total = mix.predator + mix.coiler + mix.baiter + mix.interceptor + mix.grazer + mix.trapper + mix.ranked;
  if (targetTotal >= total || total <= 0) return mix;
  const ratio = targetTotal / total;
  const out = {
    ranked: Math.max(1, Math.round(mix.ranked * ratio)),
    predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0,
  };
  const rest: Array<keyof typeof out> = ['predator', 'coiler', 'baiter', 'interceptor', 'grazer', 'trapper'];
  let used = out.ranked;
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (i === rest.length - 1) {
      // Last key absorbs the rounding remainder so the sum EXACTLY equals target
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

export const BOT_SKIN_OVERRIDES: BotSkinOverride[] = [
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
