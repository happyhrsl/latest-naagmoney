// ============================================================================
// config.ts — Snake physics/config constants (client-side subset, 1:1 port)
// ============================================================================
// Source: venom-arena-client/src/lib/snake/config.ts (+ server mirror).
// Only constants/functions consumed by the native renderer/interpolation are
// included — the SERVER is authoritative for all physics.

// ─── Movement ────────────────────────────────────────────────────────────────

/** Base movement speed (pixels per tick at 60fps).
 *  NEON SERPENTS (owner 2026-12-10): 2.4 px/tick = 144 px/s — the 60Hz instance
 *  of the server's value (server runs 2.4 × 3 = 7.2 px/tick @ 20Hz). This also
 *  FIXES the previous predictor desync: the old 0.75 here was 40% slower than
 *  the server's real 1.25×3/60, so the self-prediction trail constantly fell
 *  behind server truth and lived inside the reconcile pull. */
export const BASE_SPEED = 2.4;
/** Speed while boosting — 2.3× base (Neon Serpents BOOST_MULT): 5.52 = 331 px/s. */
export const BOOST_SPEED = 5.52;

/** Genre-standard minimum turn radius (world px). */
export const MIN_TURN_RADIUS_BASE = 10;
export const MIN_TURN_RADIUS_PER_BODY_RADIUS = 2.2;
export const MAX_TURN_RADIUS = 100;

/** Visual segment spacing (world px between dense path points). */
export const SEGMENT_SPACING = 8;
export const START_LENGTH = 4;

// ─── Growth formulas (logarithmic — server-authoritative visuals) ────────────

const LENGTH_GROWTH_RATE = 45;
const LENGTH_GROWTH_OFFSET = 800;

/** Visual body length (segments) from score — log growth. */
export function computeBodyLength(score: number): number {
  return Math.floor(START_LENGTH + LENGTH_GROWTH_RATE * Math.log(1 + score / LENGTH_GROWTH_OFFSET));
}

export const SNAKE_RADIUS = 3;

/** Spawn shield duration for REAL PLAYERS (bots never get a shield).
 *  V3 owner directive 2026-11-28: 6s, visible, no-kill/no-die/pass-through.
 *  Must mirror src/lib/offline/config.ts and venom-arena-server config. */
export const SPAWN_PROTECTION_MS = 6000;
export const SNAKE_RADIUS_MIN = 3;
const SNAKE_RADIUS_GROWTH_RATE_1 = 2.36;
const SNAKE_RADIUS_GROWTH_OFFSET_1 = 300;
const SNAKE_RADIUS_GROWTH_RATE_2 = 0.65;
const SNAKE_RADIUS_GROWTH_OFFSET_2 = 100000;

/** Visual body radius from score — dual-log growth. */
export function computeBodyRadius(score: number): number {
  return (
    SNAKE_RADIUS_MIN +
    SNAKE_RADIUS_GROWTH_RATE_1 * Math.log(1 + score / SNAKE_RADIUS_GROWTH_OFFSET_1) +
    SNAKE_RADIUS_GROWTH_RATE_2 * Math.log(1 + score / SNAKE_RADIUS_GROWTH_OFFSET_2)
  );
}

/** Shortest-path angle interpolation (±π wrap). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// ─── Food ────────────────────────────────────────────────────────────────────

export const FOOD_RADII: [number, number, number] = [1.5, 2, 3];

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

export const FOOD_BORDER_PALETTE: readonly string[] = [
  '#7f1d1d', '#7c2d12', '#713f12', '#365314', '#14532d',
  '#134e4a', '#0e4f5e', '#1e3a8a', '#4c1d95', '#831843',
];

export function borderForFoodColor(fillColor: string): string {
  const idx = FOOD_COLOR_PALETTE.indexOf(fillColor);
  if (idx >= 0) return FOOD_BORDER_PALETTE[idx]!;
  return '#1f2937';
}

/** Legacy 3-tuples indexed by sizeIndex (small/medium/large). */
export const FOOD_COLORS: [string, string, string] = [
  FOOD_COLOR_PALETTE[4]!, // green (small)
  FOOD_COLOR_PALETTE[7]!, // blue (medium)
  FOOD_COLOR_PALETTE[9]!, // pink (large)
];

export const FOOD_GLOW_COLORS: [string, string, string] = [
  FOOD_BORDER_PALETTE[4]!,
  FOOD_BORDER_PALETTE[7]!,
  FOOD_BORDER_PALETTE[9]!,
];

// ─── Tick rates ──────────────────────────────────────────────────────────────

export const FIXED_DT = 1 / 60;
export const SERVER_TICK_RATE = 20;
export const SERVER_TICK_MS = 1000 / SERVER_TICK_RATE;

// Server mirror (venom-arena-server BOOST_MIN_SCORE = 1): score gate for
// boosting — used by the online SelfPredictor's local boost gate. Must stay
// in lockstep with the server AND the web client's lib/snake/config.ts.
export const BOOST_MIN_SCORE = 1;

// ─── Camera ──────────────────────────────────────────────────────────────────

export const CAMERA_BASE_ZOOM = 2.1;
const CAMERA_ZOOM_MIN = 0.15;
export const CAMERA_ZOOM_LERP = 0.015;
const CAMERA_ZOOM_SCORE_BRACKET = 200;

/** Zoom a client WILL show for a given score (shared with the server for
 *  per-player food-visibility sizing — must stay in lockstep with camera.ts). */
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

// ─── In-game canvas palette ──────────────────────────────────────────────────

export const GAME_BG = '#0a0a0f';
export const ARENA_GRID_SIZE = 100;
export const BOUNDARY_RING = '#ef4444';
export const MINIMAP_BG = 'rgba(160,175,195,0.45)';
export const MINIMAP_PLAYER_DOT = '#16a34a';
export const MINIMAP_BOT_DOT = '#64748b';
export const MINIMAP_PLAYER_DOT_OTHER = '#d97706';
export const STAR_COLOR = '#fbbf24';
