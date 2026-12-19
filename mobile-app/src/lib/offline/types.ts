// ============================================================================
// Snake Game Types — Pure TypeScript types, no logic.
// ============================================================================

import type { IPathBuffer } from './pool';

/** Camera state for rendering */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** Viewport bounds for culling off-screen rendering */
export interface Viewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

// ─── Food ───────────────────────────────────────────────────────────────────

/** Food orb size categories */
export type FoodSize = 'small' | 'medium' | 'large';

/** A food orb in the arena */
export interface FoodOrb {
  id: number;
  x: number;
  y: number;
  size: FoodSize;
  value: number;
  radius: number;
  color: string;
  glowColor: string;
  /** True when food is within the magnet pull zone and being attracted toward a head */
  magnetized: boolean;
  /** Original insertion coordinates for coherent SpatialHash removal (magnet drift tracking) */
  origX?: number;
  origY?: number;
}

// ─── Star Chip (Online Mode) ─────────────────────────────────────────────
// Dropped when a real player dies. Each star = carriedChips ÷ 10.
// Only real players can collect stars. Bots cannot see or collect them.

export interface StarOrb {
  id: number;
  x: number;
  y: number;
  /** Chip value of this star */
  value: number;
  /** Visual radius — matches dead player's bodyRadius */
  radius: number;
  /** Timestamp (ms) when spawned */
  spawnTime: number;
}


// ─── Skin & Rarity (Phase A types, used by Phases C/D) ─────────────────────

/** 4-tier skin rarity system */
export type SkinRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** A single skin asset definition */
export interface SkinAsset {
  id: string;
  name: string;
  rarity: SkinRarity;
  /** Body fill color (hex) */
  bodyColor: string;
  /** Head fill color (hex) */
  headColor: string;
  /** Accent/trim color */
  accentColor?: string;
  /** Pattern type for body segments */
  pattern?: 'solid' | 'striped' | 'spotted' | 'gradient' | 'spiral' | 'cyber' | 'lava' | 'pulse'
    | 'cracks' | 'facets' | 'circuit' | 'starfield' | 'sheen' | 'mottle' | 'rgbSplit'
    | 'interference' | 'edgeLight' | 'spots' | 'arcs' | 'ermine'
    | 'rings' | 'waves' | 'runes' | 'chevron' | 'scales' | 'bolt';
  /** Animation type for epic+ rarity */
  animation?: 'none' | 'pulse' | 'flow' | 'glow' | 'lava' | 'cyberpulse';
  /** Whether legendary particles are emitted */
  hasParticles?: boolean;
}

/** UV-like region in a texture atlas */
export interface AtlasRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Complete texture atlas for one skin */
export interface SkinAtlas {
  skinId: string;
  canvas: OffscreenCanvas;
  rarity: SkinRarity;
  /** Head sprite region */
  head: AtlasRegion;
  /** Body segment sprite regions (indexed by position) */
  body: AtlasRegion[];
  /** Tail sprite region */
  tail: AtlasRegion;
}

/** Particle emitter config for legendary skins */
export interface ParticleEmitterConfig {
  /** Particles per second */
  rate: number;
  /** Initial speed (px/s) */
  speed: number;
  /** Lifetime in seconds */
  lifetime: number;
  /** Particle radius */
  radius: number;
  /** Color (hex) */
  color: string;
  /** Spread angle in radians (0 = straight back) */
  spread: number;
  /** Gravity (negative = float up) */
  gravity: number;
}

// ─── Snake ──────────────────────────────────────────────────────────────────

/** A snake (player or bot) — uses PathBuffer for zero-alloc path history */
export interface Snake {
  id: string;
  name: string;
  /** Zero-alloc path buffer. Logical index 0 = HEAD. */
  path: IPathBuffer;
  /** FIX O3/O4: render-time forward extrapolation offset (world px).
   *  Set by RemoteSnakeManager for online adapters (self lead + remote dead
   *  reckoning); undefined offline → renderer treats as 0. Never simulated. */
  extrapX?: number;
  extrapY?: number;
  /** Current movement angle in radians */
  angle: number;
  /** Previous tick's angle (for turn detection) */
  prevAngle: number;
  /**
   * Tier-2 (render): angle saved ONCE PER RENDER FRAME (before the tick
   * batch) by the game loops. moveSnake overwrites prevAngle on every tick,
   * so with 2+ ticks per frame the render lerp only spanned the LAST tick's
   * rotation — heads lagged behind their position at low FPS. Renderers
   * prefer this field and fall back to prevAngle when absent (online
   * adapters use snapshot angles). */
  renderPrevAngle?: number;
  /** Current movement speed */
  speed: number;
  /** Accumulated score from eating food */
  score: number;
  /** Carried chips (online only): Arena Entry + star values collected. Independent of score. */
  carriedChips: number;
  /** Whether the snake is currently boosting */
  boosting: boolean;
  /** Whether the snake is alive */
  alive: boolean;
  /** Whether this is a bot */
  isBot: boolean;
  /** Whether this is the player-controlled snake */
  isPlayer: boolean;
  /** Timestamp (ms) when this snake spawned */
  spawnTime: number;
  /** Body fill color */
  color: string;
  /** Head fill color */
  headColor: string;
  /** Last time a boost food was dropped (ms) */
  lastBoostDrop: number;
  /** Current target angle (used for smooth turning) */
  targetAngle: number;

  // ── SMOOTH-TURN MODEL state (friend spec 2026-12-04; undefined = 0) ──
  /** Turn-in ramp 0..1 — fresh turns start at TURN_RAMP_START of max turn
   *  authority and reach 1.0 over TURN_RAMP_TIME; sheds over TURN_RAMP_DROP
   *  when the snake goes straight. Written by moveSnake every tick. */
  turnRamp?: number;
  /** Coil tightening 0..1 — grows while a hard turn (>0.6 rad) is held,
   *  slides the effective turn radius up to COIL_TIGHTEN_MAX of the way
   *  toward absoluteMinRadius; relaxes over COIL_RELEASE_TIME. */
  coilHold?: number;

  /** Cached body radius (avoids recalculation) */
  bodyRadius: number;
  /** Cached body length in segments (avoids Math.log per tick/frame) */
  cachedBodyLength: number;
  /** Score value that produced cachedBodyLength and bodyRadius — invalidates cache when score changes */
  cachedBodyScore: number;
  /** Cached visual tail path index (avoids sqrt-walk per tick in collision) */
  cachedVisualTailIdx: number;
  /** Tick accumulator for integer-based boost score cost */
  boostCostAccum?: number;

  // ── Interpolation fields (P0: render-time smoothing) ──
  /** Head X before the most recent tick (for render interpolation) */
  prevHeadX: number;
  /** Head Y before the most recent tick (for render interpolation) */
  prevHeadY: number;
  /** Smoothed brake factor (P1: eliminates instant speed jumps during sharp turns) */
  smoothBrakeFactor: number;

  /** Online bot turn smoothing: arc-length distance between the most recent two snapshots along the spline */
  snapDist?: number;

  // ── Skin fields (Phase A, rendering in Phase C) ──
  /** Skin asset ID */
  skinId: string;
  /** Skin rarity */
  rarity: SkinRarity;

  // ── Neon Serpents smooth growth & eye look tracking ──
  /** Queued eaten mass fed smoothly into score/length over subsequent ticks */
  pendingMass?: number;
  /** Smoothed eye-look offset in radians (-1.3..1.3) */
  look?: number;
}

// ─── Arena Config ─────────────────────────────────────────────────────────

/** Per-arena configuration that controls map size, food, bots, and AI behavior */
export interface ArenaConfig {
  // ── Map ──
  /** Arena boundary radius (px) */
  spawnRadius: number;
  /** Food beyond this distance from origin gets despawned */
  foodDespawnRadius: number;
  /** Minimum distance from other snakes for safe spawn */
  safeSpawnDist: number;
  /** Max attempts to find safe spawn position */
  safeSpawnAttempts: number;

  // ── Food ──
  foodMaxCount: number;
  foodDensityTarget: number;
  foodVisibleRadius: number;
  foodRespawnBatch: number;
  /** Initial food spawn area radius */
  initialSpawnRadius: number;
  /** Target initial food count (seeded incrementally) */
  initialFoodTarget: number;
  mapFoodGridSize: number;
  mapFoodTargetPerCell: number;
  mapFoodSpawnPerCell: number;
  /** Max orbs the map-grid sweep may spawn per maintenance call */
  mapFoodSpawnBatch: number;

  // ── Bots ──
  botMix: { neon?: number; predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number };
  /** Normal bot score range [min, max] */
  normalBotScoreMin: number;
  normalBotScoreMax: number;
  /** Power curve exponent for score distribution */
  normalBotScoreExp: number;
  /** Pre-set scores for ranked bots (index 0 = rank 1) */
  rankedScores: number[];

  // ── Bot Spawning ──
  /** Min radius from center for normal bot spawn */
  botSpawnInner: number;
  /** Factor × spawnRadius for max bot spawn distance */
  botSpawnOuterFactor: number;
  /** Ranked bot home radius range [min, max] */
  rankedHomeMin: number;
  rankedHomeMax: number;
  /** Jitter range for ranked home radius */
  rankedHomeJitter: number;

  // ── AI Performance ──
  /** AI runs every N ticks (lower = smarter but heavier) */
  aiTickThrottle: number;
  /** Distance threshold for lite AI (skip body scan) */
  aiDistanceTier: number;
  /** Distance threshold for ranked lite AI */
  rankedAiDistanceTier: number;
  /** Dead bots respawned per tick */
  respawnPerTick: number;
  /** Food hash rebuild interval (ticks) */
  foodHashRebuildInterval: number;
  /** Map food maintenance interval (ticks) */
  mapFoodInterval: number;
  /** Player food maintenance interval (ticks) */
  playerFoodInterval: number;
  /** Retarget interval for bot AI (ticks) */
  retargetInterval: number;

  // ── AI Behavior ──
  /** Bot sight range (px) */
  sightRange: number;
  /** Food seek range (px) */
  foodSeekRange: number;
  /** Body scan distance ahead (px) */
  bodyScanDist: number;
  /** Head-on threat detection range (px) */
  headOnRange: number;
  /** Range at which normal bots flee the player (0 = never flee) */
  playerFleeRange: number;
  /** Food aggression multiplier (1.0 = default) */
  foodAggressionMult: number;
  /** Fraction of aggressive bots that permanently hunt the player (0 = none, 0.4 = 40%) */
  hunterFraction: number;
  /** Offensive boost multiplier (0 = never boost offensively, 1 = always boost when AI wants) */
  botBoostMult: number;

  // ── Precomputed (set by buildArenaConfig) ──
  mapHalf: number;
  mapRadiusSq: number;
  despawnRadiusSq: number;
  visibleRadiusSq: number;
  mapGridCols: number;
  mapGridRows: number;
  sightRangeSq: number;
  foodSeekRangeSq: number;
  aiDistanceTierSq: number;
  rankedAiDistanceTierSq: number;
  playerFleeRangeSq: number;
}

// ─── Game State ─────────────────────────────────────────────────────────────

/** Full game state */
export interface GameState {
  snakes: Map<string, Snake>;
  foods: FoodOrb[];
  /** Star chips dropped by dead real players (online only) */
  stars: StarOrb[];
  /** Monotonic star ID counter */
  nextStarId: number;
  player: Snake | null;
  /** Monotonic food ID counter */
  nextFoodId: number;
  /** Whether the player has seen the controls hint */
  showControls: boolean;
  /** Current tick count (monotonic, for snapshot sync) */
  tickCount: number;
  /** Whether offline bots are enabled (false in online mode) */
  botsEnabled: boolean;
  /** Per-arena configuration (map size, food, bots, AI) */
  arenaConfig: ArenaConfig;
  /** Current pulsing boundary radius (changes every tick — 30s shrink, 30s grow) */
  boundaryRadius: number;
}

// ─── Input ──────────────────────────────────────────────────────────────────

/** Player input state per frame */
export interface InputState {
  /** Desired movement angle in radians */
  targetAngle: number;
  /** Whether boost is requested */
  boosting: boolean;
}
