// ============================================================================
// config.ts — Snake physics/config constants (client-side subset, 1:1 port)
// ============================================================================
// Source: venom-arena-client/src/lib/snake/config.ts (+ server mirror).
// Only constants/functions consumed by the native renderer/interpolation are
// included — the SERVER is authoritative for all physics.

// ─── Movement ────────────────────────────────────────────────────────────────

// ─── SERVER MIRROR (online truth) ──────────────────────────────────────────
// The SERVER is authoritative for all physics. The constants in this block
// mirror venom-arena-client/src/lib/snake/config.ts + venom-arena-server
// config verbatim (values verified 2026-12 W1-D2 port). Offline-specific
// tuning lives in src/lib/offline/config.ts — do NOT retune offline values
// here.

/** Base movement speed (pixels per tick at 60fps) — server truth
 *  (web config.ts:23 `BASE_SPEED = 3.0`, 1.25 × 60 = 75 px/s).
 *  Was stale 0.75 from the 2026-12-07 owner-tuning round — that round
 *  applied to the OFFLINE sim only. */
export const BASE_SPEED = 3.0;
/** Speed while boosting — server truth (web config.ts:26 `BOOST_SPEED = 6.9`,
 *  Neon Serpents 3.0 × 2.3 = 6.9 px/tick = 414 px/s). */
export const BOOST_SPEED = 6.9;

/** Server hitbox segment spacing — the web server config.ts:47 uses 5.
 *  NEW explicit constant for online code (remote-snake-manager, food
 *  predictor, render parity): the old `SEGMENT_SPACING = 8` below is kept
 *  as a legacy alias for call sites that have not been re-pointed yet. */
export const SEGMENT_SPACING_ONLINE = 5;

/** Server-mirror food radii [small, medium, large] (web config.ts:105).
 *  protocol.ts decode (FOOD_RADII_LOOKUP) was already aligned to these. */
export const FOOD_RADII_ONLINE: [number, number, number] = [2.8, 3.8, 5.0];

/** FOOD MAGNET server mirror (web config.ts:353/356) — consumed by the
 *  online food predictor. The web also defines FOOD_MAGNET_CONE_DEG = 180,
 *  FOOD_MAGNET_MIN_SPEED = 4.0, FOOD_MAGNET_MAX_SPEED = 14.0 (add when a
 *  consumer needs them). */
export const FOOD_MAGNET_PULL_RADIUS = 42;
export const FOOD_MAGNET_DEATH_RADIUS = 12;

/** Neon Serpents total visual body pixel length (web config.ts:57-59
 *  `computeVisualBodyPx`) — `40 + 12 * m^0.6`. The shared snake renderer
 *  derives the drawn body length from this (web render-snake-atlas.tsx:1311);
 *  the remote-snake-manager uses it for render/hitbox parity. */
export function computeVisualBodyPx(score: number): number {
  return 40 + 12 * Math.pow(Math.max(0, score), 0.6);
}

// ─── Legacy aliases (kept until every online consumer is re-pointed) ───────

/** @deprecated use SEGMENT_SPACING_ONLINE (=5, server truth). This file's
 *  online consumers (remote-snake-manager/self-predictor) are owned by
 *  another agent mid-port; offline code has its own constant in
 *  src/lib/offline/config.ts and never imports this one. */
export const SEGMENT_SPACING = 8;

/** Genre-standard minimum turn radius (world px). */
export const MIN_TURN_RADIUS_BASE = 10;
export const MIN_TURN_RADIUS_PER_BODY_RADIUS = 2.2;
export const MAX_TURN_RADIUS = 100;

// ─── Growth formulas (Neon Serpents — server-authoritative visuals) ─────────

/** Starting body segment count (web config.ts:62 —
 *  `n = clamp(round(40 / (9 * 0.55)), 8, 300) = 8`). Was stale 4. */
export const START_LENGTH = 8;

// ─── Collision — snake radius (server mirror, web config.ts:172-176) ───────

/** Base snake radius (matches Neon Serpents starting radius 9px).
 *  Was stale 3 from the old offline-tuned port — consumers outside this file
 *  are the shop skin previews (SNAKE_RADIUS × CAMERA_BASE_ZOOM segment size),
 *  which now render at the web's 9×1.0 exactly like the game does. */
export const SNAKE_RADIUS = 9;

/** Minimum visual body radius (at score 0) — web config.ts:176. */
export const SNAKE_RADIUS_MIN = 9;

/** Spawn shield duration for REAL PLAYERS (bots never get a shield).
 *  V3 owner directive 2026-11-28: 6s, visible, no-kill/no-die/pass-through.
 *  Must mirror src/lib/offline/config.ts and venom-arena-server config. */
export const SPAWN_PROTECTION_MS = 6000;

/** Neon Serpents radius growth (web config.ts:89-92):
 *  `r = 9 + sqrt(m) * 0.5` — never stops growing. Replaces the stale
 *  dual-log growth from the old port. */
export function computeBodyRadius(score: number): number {
  return SNAKE_RADIUS_MIN + Math.sqrt(Math.max(0, score)) * 0.5;
}

/** Compute visual body segment count using Neon Serpents formula
 *  (web config.ts:74-79): `L = 40 + 12 * m^0.6`,
 *  `n = min(300, max(8, round(L / (r * 0.55))))`. */
export function computeBodyLength(score: number): number {
  const s = Math.max(0, score);
  const r = computeBodyRadius(s);
  const lenPx = computeVisualBodyPx(s);
  return Math.min(300, Math.max(START_LENGTH, Math.round(lenPx / (r * 0.55))));
}

/** Shortest-path angle interpolation (±π wrap). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// ─── Food ────────────────────────────────────────────────────────────────────

/** Visual radii for [small, medium, large] food — server mirror
 *  (web config.ts:105; compact crisp glowing orbs). Was stale [1.5, 2, 3].
 *  Offline code imports FOOD_RADII from src/lib/offline/config.ts (already
 *  2.8/3.8/5.0), not from here. See also FOOD_RADII_ONLINE above. */
export const FOOD_RADII: [number, number, number] = [2.8, 3.8, 5.0];

export const FOOD_COLOR_PALETTE: readonly string[] = [
  '#ff4d6d', // rose red
  '#ff9f1c', // orange
  '#ffe14a', // yellow
  '#7bff4d', // lime
  '#2affb0', // mint green
  '#2ad4ff', // cyan
  '#4d7cff', // blue
  '#a05cff', // violet
  '#ff5cf0', // magenta
  '#ff7b4d', // coral
  '#c6ff4d', // chartreuse
  '#ffffff', // white
];

/** Darker border shade for each palette color — used on light backgrounds.
 *  Server mirror (web config.ts:123-136) — borderForFoodColor consumes this
 *  for EVERY online orb border (SkiaWorldRenderer); the stale 10-color palette
 *  missed the server's 12-color fills and fell back to flat #1f2937. */
export const FOOD_BORDER_PALETTE: readonly string[] = [
  '#8b1630', '#8a4f06', '#806c08', '#2c7a12', '#0d7d52',
  '#0b6982', '#1b3b8f', '#4f1d8f', '#8a1b82', '#8b3915',
  '#5c8012', '#64748b',
];

export function borderForFoodColor(fillColor: string): string {
  const idx = FOOD_COLOR_PALETTE.indexOf(fillColor);
  if (idx >= 0) return FOOD_BORDER_PALETTE[idx]!;
  return '#1f2937';
}

/** Fill colors for [small, medium, large] food (dark themes) — legacy 3-tuple
 *  (web config.ts:149-153; indexes into the server palette). */
export const FOOD_COLORS: [string, string, string] = [
  FOOD_COLOR_PALETTE[4]!, // mint green (small)
  FOOD_COLOR_PALETTE[7]!, // violet (medium)
  FOOD_COLOR_PALETTE[9]!, // magenta (large)
];

/** Glow colors for [small, medium, large] food (dark themes) — legacy 3-tuple
 *  (web config.ts:156-160). */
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
// boosting — used by GameScreen's local boost gate (the online SelfPredictor
// is being retired). Must stay in lockstep with the server AND the web
// client's lib/snake/config.ts.
export const BOOST_MIN_SCORE = 1;

// ─── Camera (server mirror — web config.ts:262-288) ────────────────────────

/** Base camera zoom — web config.ts:266 (`CAMERA_BASE_ZOOM = 1.0`).
 *  Was stale 2.1 from the old 12000px-map port. Consumers: camera.ts
 *  createCamera initial zoom + the shop skin previews. */
export const CAMERA_BASE_ZOOM = 1.0;

/** Minimum camera zoom level — lowered to support massive snakes (unlimited
 *  growth). Unchanged from the web (config.ts:269). */
const CAMERA_ZOOM_MIN = 0.15;
/** Zoom floor — the web's ZOOM FIX (2026-12-14, owner: "when the snake grows
 *  bigger, small snakes look like dots"): gentler /70 curve + a 0.3 floor so
 *  other snakes stay readable; the renderer also enforces a minimum on-screen
 *  thickness (MIN_SNAKE_SCREEN_R in snake-render-core). */
const CAMERA_ZOOM_FLOOR = Math.max(CAMERA_ZOOM_MIN, 0.3);

/** Camera zoom lerp factor — Neon Serpents smooth 0.04 transition
 *  (web config.ts:273; was stale 0.015). */
export const CAMERA_ZOOM_LERP = 0.04;

/** Neon Serpents viewport-responsive camera zoom (web config.ts:277-288 —
 *  EXACT port). `base = clamp(min(W, H) / 760, 0.55, 1.25)` when the canvas
 *  dimensions are known; without dimensions the web falls back to
 *  CAMERA_BASE_ZOOM (1.0) — which keeps the old single-argument call sites
 *  (camera.ts) valid. Returns `max(CAMERA_ZOOM_FLOOR,
 *  base / (1 + sqrt(score) / 70))`. */
export function computeCameraZoomForScore(score: number, canvasW?: number, canvasH?: number): number {
  const base =
    canvasW && canvasH
      ? Math.min(1.25, Math.max(0.55, Math.min(canvasW, canvasH) / 760))
      : CAMERA_BASE_ZOOM;
  return Math.max(CAMERA_ZOOM_FLOOR, base / (1 + Math.sqrt(Math.max(0, score)) / 70));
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
