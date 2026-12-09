// ============================================================================
// NaagMoney — Native WebSocket Game Server
// ============================================================================
// Standalone Bun mini-service (port 3001) for multiplayer snake game.
// Reuses shared types, config, collision, and bot-ai from parent project.
// Engine functions (moveSnake, killSnake, checkFoodEating, food management)
// are reimplemented here because engine.ts imports client-side SKIN_PRESETS.
// ============================================================================

declare const Bun: any;

import { OP, WSPlayerConnection, preEncodeLeaderboardBundle, WriteBuffer } from './protocol';

// P0-GAMESERVER Part 1: worker_threads import for the snapshot fan-out pool.
// Bun supports node:worker_threads (verified to spawn .ts workers directly).
import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import os from 'os';

// ─── Shared imports from server modules (pure modules, no browser deps) ──────
import type {
  GameState, Snake, FoodOrb, StarOrb, ArenaConfig, SkinRarity, FoodSize,
} from '../lib/snake/types';
import { PathBuffer, type IPathBuffer } from '../lib/snake/pool';
import { SpatialHash, type SpatialEntity } from '../lib/snake/spatial-hash';
import {
  checkCollisions,
} from '../lib/snake/collision';
import { pathPointAtArc } from '../lib/snake/path-arc'; // T52: arc-based boost drops + corpse scatter
import {
  updateAllBotAI, getBotBoost, getBotIsHunter, spawnBots, respawnDeadBots, removeBot, botWalkInActive,
  getBotData, updateBotEmergencySurvival, updatePlayerStalkers, BOT_TYPE_COLORS, type BotType, type BotSpawnConfig,
} from '../lib/snake/bot-ai';
import { collectFreezeAnchors, nearestAnchorDistSq, nearestAnchor, isFreezeDistSq, computeFreezeDistSq, type FreezeAnchor } from '../lib/snake/freeze';
import {
  // MOVEMENT
  BASE_SPEED as CONFIG_BASE_SPEED, BOOST_SPEED as CONFIG_BOOST_SPEED, MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS, MAX_TURN_RADIUS, SEGMENT_SPACING,
  TURN_RAMP_TIME, TURN_RAMP_START, TURN_RAMP_DROP, COIL_TIGHTEN_TIME, COIL_TIGHTEN_MAX, COIL_RELEASE_TIME,
  TURN_RAMP_DEADZONE_RAD, COIL_HOLD_DEADZONE_RAD,
  computeBodyLength, computeBodyRadius,
  // FOOD
  FOOD_SPAWN_WEIGHTS, FOOD_VALUES, FOOD_RADII,
  FOOD_COLORS, FOOD_GLOW_COLORS,
  randomFoodColor,
  // COLLISION
  SPAWN_RADIUS, SAFE_SPAWN_DIST, SAFE_SPAWN_ATTEMPTS,
  // FOOD MAGNET
  FOOD_MAGNET_PULL_RADIUS, FOOD_MAGNET_DEATH_RADIUS,
  FOOD_MAGNET_MIN_SPEED, FOOD_MAGNET_MAX_SPEED, FOOD_MAGNET_CONE_DEG,
  // BOOST
  BOOST_DROP_INTERVAL, BOOST_MIN_SCORE, BOOST_DROP_COUNT,
  BOOST_SCORE_COST_AMOUNT, BOOST_SCORE_COST_INTERVAL,
  // ARENA
  getArenaConfig, ARENA_CONFIGS,
  // Task 35: per-player food visibility (Fix 1), pump ring anchors (Fix 3)
  computeFoodVisRadius, FOOD_PUMP_MAX_RING,
  FOOD_PUMP_CLOSE_MIN, FOOD_PUMP_CLOSE_MAX, FOOD_PUMP_CLOSE_TARGET, FOOD_PUMP_CLOSE_BATCH,
  // Task 38: online arena population cap (1:1 bot eviction) + spawn anchoring
  ONLINE_ARENA_PLAYER_CAP, SPAWN_ANCHOR_MIN_DIST, SPAWN_ANCHOR_MAX_DIST,
  ANCHORED_SAFE_DIST, ANCHORED_CLAMP_MARGIN,
  // BOT SKINS
  getRandomBotSkinOverride,
  // SPAWN SHIELD (V3): remaining-ms is broadcast per real player so clients
  // render the shield at the same moment the server-side protection expires.
  SPAWN_PROTECTION_MS,
} from '../lib/snake/config';

// game-config.ts has NO imports — pure data file
import { getArenaById, regionOf } from '../lib/game-config';
import { serverRegistry } from '../lib/server-registry';

// ─── Incremental Food Hash Helpers ─────────────────────────────────────────
// Module-level scratch for zero-allocation food hash operations
const _foodInsertScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };
const _foodRemoveScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };

/** Insert a single food orb into the spatial hash (zero-allocation) */
function foodHashInsert(fh: SpatialHash, f: FoodOrb, fhVis?: SpatialHash): void {
  if (f.origX === undefined) { f.origX = f.x; f.origY = f.y; }
  const s = _foodInsertScratch;
  s.x = f.origX ?? f.x; s.y = f.origY ?? f.y; s.radius = f.radius; s.id = f.id;
  fh.insert(s);
  if (fhVis) { fhVis.insert(s); }
}

/** Remove a single food orb from the spatial hash (zero-allocation) */
function foodHashRemove(fh: SpatialHash, f: FoodOrb, fhVis?: SpatialHash): void {
  const s = _foodRemoveScratch;
  s.x = f.origX ?? f.x; s.y = f.origY ?? f.y; s.radius = f.radius; s.id = f.id;
  fh.remove(s);
  if (fhVis) { fhVis.remove(s); }
}

/** FIX MAGNET-1: move a pulled food orb's hash entries (game + visibility
 *  hashes) from its previously-anchored position to its current position and
 *  re-anchor origX/origY, so hash lookups always find food where it really is.
 *  Without this, orbs the magnet dragged up to ~40px away from their spawn
 *  point became invisible to checkFoodEating's hash query — rendered on screen
 *  but never pullable/eatable again, even head-on at 0px ("ghost food"). */
function foodHashRelocate(fh: SpatialHash, f: FoodOrb, fhVis?: SpatialHash): void {
  const ox = f.origX, oy = f.origY;
  if (ox === undefined || oy === undefined) return;
  if (ox === f.x && oy === f.y) return;
  const s = _foodRemoveScratch;
  s.x = ox; s.y = oy; s.radius = f.radius; s.id = f.id;
  fh.remove(s);
  if (fhVis) { fhVis.remove(s); }
  s.x = f.x; s.y = f.y;
  fh.insert(s);
  if (fhVis) { fhVis.insert(s); }
  f.origX = f.x; f.origY = f.y;
}

// ============================================================================
// Constants
// ============================================================================

const INTERNAL_SECRET = (() => {
  const s = process.env.INTERNAL_SECRET;
  // Fail-fast: a 'dev-secret' fallback lets anyone forge internal API calls.
  if (!s || s === 'dev-secret') {
    console.error('[GameServer] FATAL: INTERNAL_SECRET env var missing or insecure — refusing to start.');
    process.exit(1);
  }
  return s;
})();
const dbg = process.env.DEBUG ? console.log : () => {};
const MAIN_SERVER = process.env.MAIN_SERVER || 'http://localhost:3000';
const PORT = parseInt(process.env.GAME_SERVER_PORT || process.env.GAME_PORT || '3001', 10);
const SERVER_REGION = process.env.REGION || 'DEFAULT';
const SERVER_ID = process.env.SERVER_ID || `gs-${SERVER_REGION.toLowerCase()}-${PORT}`;
const PUBLIC_HOST = process.env.PUBLIC_HOST || process.env.HOST || '127.0.0.1';
const PUBLIC_PORT = parseInt(process.env.PUBLIC_PORT || String(PORT), 10);
const PUBLIC_WS_URL = process.env.PUBLIC_WS_URL;
const SERVER_START_TIME = Date.now();
let isDraining = false;
let _snapshotBatchesDropped = 0;
let _snapshotSnapshotsDropped = 0;
const _eventLoopLagSamples: number[] = [];
let _eventLoopLagP95 = 0;
let _eventLoopLagMax = 0;
let _eventLoopExpectedAt = performance.now() + 1000;
setInterval(() => {
  const now = performance.now();
  const lag = Math.max(0, now - _eventLoopExpectedAt);
  _eventLoopExpectedAt = now + 1000;
  _eventLoopLagSamples.push(lag);
  if (_eventLoopLagSamples.length > 60) _eventLoopLagSamples.shift();
  const sorted = [..._eventLoopLagSamples].sort((a, b) => a - b);
  _eventLoopLagP95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  _eventLoopLagMax = sorted[sorted.length - 1] ?? 0;
}, 1000);

// ── Sentry (optional — only if SENTRY_DSN is set) ──────────────────────────
const SENTRY_DSN = process.env.SENTRY_DSN;
if (SENTRY_DSN) {
  try {
    // @ts-expect-error — @sentry/bun is an optional dependency (installed when SENTRY_DSN is set)
    const Sentry = await import('@sentry/bun');
    Sentry.init({
      dsn: SENTRY_DSN,
      tracesSampleRate: 0.1,
      environment: process.env.NODE_ENV || 'development',
      enabled: process.env.NODE_ENV === 'production',
    });
    console.log('[GameServer] Sentry initialized.');
  } catch {
    console.warn('[GameServer] @sentry/bun not installed — skipping error tracking. Run: bun add @sentry/bun');
  }
}

console.log(`[GameServer] Starting region=${SERVER_REGION} on port=${PORT}`);
// Recalibrated server tick frequency: 20Hz frequency (exactly 50ms per physics update frame)
const TICK_RATE = 20; // ticks per second (20Hz)
const TICK_MS = 1000 / TICK_RATE; // 50ms per physics update frame
const SNAPSHOT_INTERVAL = 1; // broadcast every tick (20Hz snapshots)
const DEATH_SCREEN_DELAY = 6000; // ms before disconnecting dead player (6s: 5s elimination banner + 1s overlay)

// Scale speeds so snakes maintain exact same real-world velocity (px/sec) at 20Hz as at 60Hz:
// BASE_SPEED = 2.0 px/tick @ 60Hz -> 6.0 px/tick @ 20Hz (120 px/sec)
// BOOST_SPEED = 4.0 px/tick @ 60Hz -> 12.0 px/tick @ 20Hz (240 px/sec)
const SPEED_SCALE = 60 / TICK_RATE;
const BASE_SPEED = CONFIG_BASE_SPEED * SPEED_SCALE;
const BOOST_SPEED = CONFIG_BOOST_SPEED * SPEED_SCALE;
console.log(`[GameServer] Loaded speeds: BASE_SPEED=${BASE_SPEED} px/tick, BOOST_SPEED=${BOOST_SPEED} px/tick (boost=${(BOOST_SPEED / BASE_SPEED).toFixed(2)}x)`);

// ============================================================================
// P0-GAMESERVER Part 1: Snapshot Fan-Out Worker Pool
// ============================================================================
// Snapshot encoding is always dispatched through the bounded worker pool.
// SNAPSHOT_WORKERS is clamped to at least one worker; there is no synchronous
// encoding fallback on the authoritative game loop. The per-client snapshot ENCODING
// (binary WriteBuffer packing + StringTable.getOrAdd) is parallelized across
// N worker_threads, freeing the main Bun event loop to handle AI, movement,
// collisions, and food without saturating the 16.67 ms tick budget.
//
// The per-client CULLING (spatial-hash queries for visible snakes/food,
// spine attachment) still runs on the main thread — it reads from per-arena
// state (headVisHash, foodVisHash, _snakeLookup, _cachedFoodById, players
// Map) that is too expensive to structured-clone to workers every tick.
// Only the byte-packing step is offloaded; the bytes on the wire are
// byte-for-byte identical to the single-threaded path (verified by the
// sendEncodedSnapshot method on WSPlayerConnection which applies the
// worker's newStrings to the live per-conn StringTable in the same order
// the worker assigned them, so string indices match).
//
// Worker errors/timeouts NEVER fall back to synchronous encoding on the game
// loop. A stale render snapshot is disposable; authoritative simulation is not.
// Failed or superseded snapshots are dropped and the next snapshot wins.
// Auto-calculate safe worker count based on host CPU cores to prevent thread oversubscription.
const _hostCpus = os.cpus()?.length || 4;
// Keep enough arena concurrency for sibling-shard routing on normal 4-vCPU hosts.
// Operators can override this explicitly; the default scales at roughly one
// active arena per two logical CPUs and is capped to prevent accidental fan-out.
const DEFAULT_MAX_ACTIVE_SIMULATION_ARENAS = Math.max(1, Math.min(8, Math.floor(_hostCpus / 2)));
const MAX_ACTIVE_SIMULATION_ARENAS = Math.max(1, parseInt(
  process.env.MAX_ACTIVE_SIMULATION_ARENAS || String(DEFAULT_MAX_ACTIVE_SIMULATION_ARENAS),
  10,
));
const _configuredServerCapacity = parseInt(process.env.SERVER_CAPACITY || String(MAX_ACTIVE_SIMULATION_ARENAS * 200), 10);
const SERVER_CAPACITY = Math.max(1, Math.min(_configuredServerCapacity, MAX_ACTIVE_SIMULATION_ARENAS * 200));
const SERVER_MEMORY_LIMIT_MB = Math.max(512, parseInt(process.env.SERVER_MEMORY_LIMIT_MB || String(Math.round((os.totalmem() / (1024 * 1024)) * 0.85)), 10));
let _lastCpuUsage = process.cpuUsage();
let _lastCpuSampleMs = performance.now();
function getProcessCpuPercent(): number {
  const now = performance.now();
  const elapsedUs = Math.max(1, (now - _lastCpuSampleMs) * 1000);
  const usage = process.cpuUsage(_lastCpuUsage);
  _lastCpuUsage = process.cpuUsage();
  _lastCpuSampleMs = now;
  return Math.min(100, ((usage.user + usage.system) / elapsedUs) * 100);
}
// Default to 1 worker per server process if cores <= 4, max 2 if cores > 4, to avoid starving the host
const _defaultSafeWorkers = Math.max(1, Math.min(2, Math.floor(_hostCpus / 4)));
const _envWorkers = process.env.SNAPSHOT_WORKERS !== undefined ? parseInt(process.env.SNAPSHOT_WORKERS, 10) : undefined;
const SNAPSHOT_WORKERS_COUNT = Math.max(1, _envWorkers !== undefined && !isNaN(_envWorkers) ? _envWorkers : _defaultSafeWorkers);
const SNAPSHOT_WORKER_TIMEOUT_MS = Math.max(80, parseInt(process.env.SNAPSHOT_WORKER_TIMEOUT_MS ?? '80', 10)); // Drop stale render work after 80ms minimum

// Worker pool + bounded latest-snapshot-wins task slots.
// We post ONE batched task per worker per snapshot tick (round-robin by
// Pipeline Task Queuing: a tagged request-response model using
// { taskId: number, items: WorkerTaskItem[] }. Each task gets a unique
// taskId; the worker echoes it back in the response. This allows the main
// thread to PIPELINE multiple tasks to the same worker without blocking —
// only the newest task is retained. The worker processes its current task
// sequentially; the main thread never waits for it and never encodes a
// replacement snapshot synchronously.
//
// This protects the 20 Hz authoritative loop from snapshot serialization:
// render snapshots may be dropped under load, but physics/input/collision
// processing is never delayed by snapshot encoding.
const _snapshotWorkerPool: Worker[] = [];
const _snapshotTaskMaps: Map<number, { resolve: (v: any) => void; reject: (e: any) => void; timer: ReturnType<typeof setTimeout> }>[] = [];
const _snapshotWorkerGeneration: number[] = [];
let _snapshotTaskIdCounter = 0;

function spawnSnapshotWorker(idx: number): void {
  const workerFile = fileURLToPath(new URL('./snapshot-worker.ts', import.meta.url));
  const generation = (_snapshotWorkerGeneration[idx] ?? 0) + 1;
  _snapshotWorkerGeneration[idx] = generation;
  const w = new Worker(workerFile);
  _snapshotWorkerPool[idx] = w;
  _snapshotTaskMaps[idx] ??= new Map();

  w.on('message', (msg: any) => {
    if (_snapshotWorkerGeneration[idx] !== generation) return;
    const taskId = msg?.taskId ?? 0;
    const entry = _snapshotTaskMaps[idx]?.get(taskId);
    if (entry) {
      _snapshotTaskMaps[idx].delete(taskId);
      clearTimeout(entry.timer);
      entry.resolve(msg);
    }
  });

  w.on('error', (err: any) => {
    if (_snapshotWorkerGeneration[idx] !== generation) return;
    const taskMap = _snapshotTaskMaps[idx];
    if (taskMap) {
      for (const [, entry] of taskMap) {
        clearTimeout(entry.timer);
        try { entry.resolve(null); } catch {}
      }
      taskMap.clear();
    }
    console.warn(`[snapshot-pool] worker ${idx} error; render snapshots will be dropped:`, err?.message || err);
  });

  w.on('exit', (code: number) => {
    if (_snapshotWorkerGeneration[idx] !== generation) return;
    const taskMap = _snapshotTaskMaps[idx];
    if (taskMap) {
      for (const [, entry] of taskMap) {
        clearTimeout(entry.timer);
        try { entry.resolve(null); } catch {}
      }
      taskMap.clear();
    }
    if (code !== 0 && SNAPSHOT_WORKERS_COUNT > 0) {
      console.warn(`[snapshot-pool] worker ${idx} exited with code ${code}; replacing worker`);
      setTimeout(() => {
        if (_snapshotWorkerGeneration[idx] === generation) spawnSnapshotWorker(idx);
      }, 10);
    }
  });
}

function restartSnapshotWorker(idx: number): void {
  if (idx < 0 || idx >= SNAPSHOT_WORKERS_COUNT) return;
  const taskMap = _snapshotTaskMaps[idx];
  if (taskMap) {
    for (const [, entry] of taskMap) {
      clearTimeout(entry.timer);
      try { entry.resolve(null); } catch {}
    }
    taskMap.clear();
  }
  const old = _snapshotWorkerPool[idx];
  _snapshotWorkerGeneration[idx] = (_snapshotWorkerGeneration[idx] ?? 0) + 1;
  try { old?.terminate(); } catch {}
  spawnSnapshotWorker(idx);
  console.warn(`[snapshot-pool] worker ${idx} timed out; worker replaced`);
}

function initSnapshotWorkerPool(): void {
  if (SNAPSHOT_WORKERS_COUNT === 0) return;
  if (_snapshotWorkerPool.length > 0) return;
  for (let i = 0; i < SNAPSHOT_WORKERS_COUNT; i++) {
    _snapshotTaskMaps[i] = new Map();
    _snapshotWorkerGeneration[i] = 0;
    spawnSnapshotWorker(i);
  }
  console.log(`[GameServer] Snapshot worker pool initialized: ${SNAPSHOT_WORKERS_COUNT} workers (timeout=${SNAPSHOT_WORKER_TIMEOUT_MS}ms, latest-snapshot-wins)`);
}

function postToSnapshotWorker(idx: number, task: any): Promise<any> {
  const taskMap = _snapshotTaskMaps[idx];
  if (!taskMap || taskMap.size > 0) return Promise.resolve(null);

  const taskId = ++_snapshotTaskIdCounter;
  const taskWithId = { ...task, taskId };

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
      restartSnapshotWorker(idx);
    }, SNAPSHOT_WORKER_TIMEOUT_MS);

    _snapshotTaskMaps[idx].set(taskId, {
      resolve: (val: any) => {
        clearTimeout(timer);
        _snapshotTaskMaps[idx]?.delete(taskId);
        if (settled) return;
        settled = true;
        resolve(val);
      },
      reject: (_err: any) => {
        clearTimeout(timer);
        _snapshotTaskMaps[idx]?.delete(taskId);
        if (settled) return;
        settled = true;
        resolve(null);
      },
      timer,
    });

    try {
      _snapshotWorkerPool[idx].postMessage(taskWithId);
    } catch {
      clearTimeout(timer);
      _snapshotTaskMaps[idx]?.delete(taskId);
      if (settled) return;
      settled = true;
      resolve(null);
    }
  });
}

/**
 * Stable round-robin partition key for a connection ID. Uses FNV-1a 32-bit
 * so the same connId maps to the same worker every tick → minimizes worker
 * cache thrash (each worker sees the same set of string tables over time).
 */
function hashConnId(connId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < connId.length; i++) {
    h ^= connId.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

// Initialize the pool at module load (no-op when SNAPSHOT_WORKERS=0).
initSnapshotWorkerPool();

// P1-SESSION-SECURITY PART A: banned-player mid-match re-check.
// The WS-open path (handleAuth → /api/match/verify) only checks the `banned`
// flag ONCE at socket-open time. A player banned mid-match used to keep
// playing for up to 1h (the game-token JWT lifetime). This periodic re-check
// closes the gap: every BANNED_RECHECK_INTERVAL_MS (default 60s), each live
// connection re-fetches the player's banned flag from the main server's
// /api/auth/check-banned endpoint and kicks the player on a positive result.
//
// Perf: per-connection, NOT per-tick. At 500 players that's ~8 checks/sec —
// each a single-column SELECT on Player by primary key (cheap, indexed).
// The interval itself acts as the natural 60s cache (no extra memo layer).
const BANNED_RECHECK_INTERVAL_MS = Math.max(10_000, parseInt(process.env.BANNED_RECHECK_INTERVAL_MS || '60000', 10));
const SESSION_REFRESH_INTERVAL_MS = 5_000;

// ─── Scalability & Validation Constants ─────────────────────────────────
// Entity cap comes from ONLINE_ARENA_PLAYER_CAP (500) in snake/config.ts.
//
// ARENA_SCALING_THRESHOLD: when aliveReal >= this, the arena enters the
// "buffer zone" — a sibling shard spawns, and new players are routed to the
// sibling UNLESS they explicitly choose to join this crowded arena.
//
// Design (from isInBufferZone comment): buffer zone is 450-500 real players.
// At 450, the sibling spawns. The first arena keeps 50 spots (450→500) as
// buffer — players who explicitly choose "Join Active Crowded Arena" can
// still join it until it hits the 500 hard cap. Auto-routing sends new
// players to the sibling instead.
//
// Default 450 (production). Override via env ARENA_SCALING_THRESHOLD for
// testing (e.g. set to 2 to see sibling sharding with just a few players).
const ARENA_SCALING_THRESHOLD = parseInt(process.env.ARENA_SCALING_THRESHOLD || '450', 10);
// When aliveReal >= ARENA_SCALING_THRESHOLD, a new arena/shard is
// spawned so new players are routed to the fresh arena. The existing arena
// stays online + accepting connections ONLY for players who explicitly
// choose to join it (the "Join Active Crowded Arena" option in the UI).
// Player 501 is rejected with the existing "Arena is full" opcode.
const INPUT_MIN_INTERVAL_MS = 8;         // ~125Hz max input rate (server processes at 60Hz)
// Audit GAME-03 fix: removed dead MAX_ANGLE_DELTA constant (declared with an
// 'anti-teleport' comment but never referenced — the actual turn-rate cap is
// enforced inside moveSnake via maxTurn). Also removed the unused lastAngle
// field on ConnectedPlayer below. moveSnake is the real anti-teleport defense.
const SNAKE_VIS_RANGE = 4000;             // Snake visibility radius — widened from 2600 so more bots are visible on screen (the 29000px-radius map spreads 200 bots thin; 2600px only showed 1-3 snakes near spawn)
// PHANTOM-DEATH FIX (RC1): snapshot query radius extended by the largest body
// length we must cover. A snake's body trails up to bl × SEGMENT_SPACING px
// behind its head; the per-snake filter (SNAKE_VIS_RANGE + that snake's bl ×
// SEGMENT_SPACING) is exact, but the HASH QUERY must return far-head giants
// first. 3500px covers a 10M-score body (bl=428 → 3424px) with margin.
const SNAKE_VIS_MAX_BODY_PX = 3500;
const SNAKE_VIS_QUERY_RANGE = SNAKE_VIS_RANGE + SNAKE_VIS_MAX_BODY_PX;
const FOOD_VIS_RANGE = 1400;              // Food visibility radius (covers full HD/4K viewport + margin)
const FOOD_VIS_RANGE_SQ = FOOD_VIS_RANGE * FOOD_VIS_RANGE;
// CAMERA-BOUNDED SNAPSHOT FIX (2026-10-06):
// The snapshot query radius is now a FIXED constant (FOOD_SNAPSHOT_RADIUS) instead
// of computeFoodVisRadius(score) which scaled from 1400→9000px as the player grew.
//
// Why: the score-scaling radius queried up to 169 spatial-hash cells at high scores
// (~10,000 orbs), then the FOOD_SNAPSHOT_CAP truncated to 250 with a non-deterministic
// cutoff (spatial-hash iteration order changes every tick due to swap-remove on eats
// and append on spawns). The same physical orb was in the snapshot one tick, out the
// next, in again the third — visible as food "flickering". Death drops spawned at the
// body (4000+px behind the head at high scores) were past the 1400px "priority"
// threshold and got capped out — invisible to the dropper.
//
// Fix: query a FIXED camera-bounded radius (1500px ≈ viewport + margin). The spatial
// hash (cell=FOOD_VIS_RANGE=1400) returns a deterministic 3×3 cell block regardless
// of score. No flicker — the same orb at the same position is sent every tick until
// eaten. Death drops spawn within camera bounds. Server CPU is O(camera area) not
// O(score). Slither.io uses the same model: camera-bounded, no count cap.
const FOOD_SNAPSHOT_RADIUS = 1500;        // Fixed camera-bounded query radius (viewport + 100px margin)
const FOOD_SNAPSHOT_RADIUS_SQ = FOOD_SNAPSHOT_RADIUS * FOOD_SNAPSHOT_RADIUS;
// Safety net only — never binds for camera-bounded queries (typical visible food
// ~233 orbs at full density). Kept high to defend against spawn bursts.
const FOOD_SNAPSHOT_CAP = 1000;           // Per-snapshot orb safety net (camera-bounded queries never hit this)

// Task 35 Fix 2: one eaten orb → one replacement spawned AT the eaten location
type FoodEatEvent = { x: number; y: number; byPlayer: boolean };
const ARENA_EMPTY_TIMEOUT_MS = 75_000;    // 75s — must be > hibernate grace period (60s) so the arena stays alive for instant respawn through ad gate + reconnection

// ─── O(1) Socket → Arena lookup ────────────────────────────────────────
const socketToArena: Map<string, string> = new Map(); // socketId → arenaId

// Path buffer stores one head position per tick at BASE_SPEED spacing.
const SPACING_RATIO = SEGMENT_SPACING / BASE_SPEED;

// Snake palettes (from engine.ts)
const SNAKE_PALETTES: [string, string][] = [
  ['#ef4444', '#f87171'], ['#f97316', '#fb923c'],
  ['#eab308', '#facc15'], ['#22c55e', '#4ade80'],
  ['#06b6d4', '#22d3ee'], ['#8b5cf6', '#a78bfa'],
  ['#ec4899', '#f472b6'], ['#f43f5e', '#fb7185'],
  ['#14b8a6', '#2dd4bf'], ['#a855f7', '#c084fc'],
];

const FOOD_SIZES: Array<FoodSize> = ['small', 'medium', 'large'];

const MAGNET_ZONE_WIDTH = Math.max(1, FOOD_MAGNET_PULL_RADIUS - FOOD_MAGNET_DEATH_RADIUS);
const MAGNET_CONE_LIMIT = (FOOD_MAGNET_CONE_DEG * Math.PI) / 180;

// ─── Star Chip Constants ───────────────────────────────────────────────
const STAR_COLLECT_RADIUS = 40;  // px — player must be within this to collect
const STAR_COLLECT_RADIUS_SQ = STAR_COLLECT_RADIUS * STAR_COLLECT_RADIUS;
const STAR_VIS_RANGE = 30000;  // px — covers the full 24000px map diameter so ALL stars are visible to ALL players on the minimap (owner request: stars should be globally visible, not just to the nearest player). Main-view rendering still culls off-screen stars client-side, so no visual clutter in the play view.
const STAR_VIS_RANGE_SQ = STAR_VIS_RANGE * STAR_VIS_RANGE;
const STARS_PER_DEATH = 10;  // always 10 stars when a real player dies
// Safety cap on stars sent per player per snapshot. The server sends ALL stars
// within STAR_VIS_RANGE; this cap only triggers in extreme combat zones (many
// simultaneous deaths). When it does, stars are sorted closest-first so the
// nearest loot is kept. 500 is generous — ~50 deaths within view to reach it.
const MAX_STARS_PER_SNAPSHOT = 500;
// FIX O6: how long a disconnected player's snake survives before a natural
const DISCONNECT_GRACE_MS = Math.max(1000, parseInt(process.env.DISCONNECT_GRACE_MS || '12000', 10));

// ─── Visible-star collection (per-player, per-snapshot) ─────────────────────
// Module-level scratch for zero-allocation star collection + closest-first sort.
type _VisStar = { x: number; y: number; value: number; id: number; radius: number; dSq: number };
const _visStarsScratch: _VisStar[] = [];

/** Collect stars visible to a player (within STAR_VIS_RANGE), sorted closest-
 *  first and safety-capped at MAX_STARS_PER_SNAPSHOT. Writes the flat
 *  [x, y, value, id, radius, ...] array into `out`. When the visible count is
 *  under the cap, ALL visible stars are sent in spawn order (no sort cost). */
function collectVisibleStars(state: GameState, px: number, py: number, out: number[]): void {
  const scratch = _visStarsScratch;
  const stars = state.stars;
  let n = 0;
  for (let i = 0; i < stars.length; i++) {
    const star = stars[i];
    const dx = star.x - px;
    const dy = star.y - py;
    const dSq = dx * dx + dy * dy;
    if (dSq < STAR_VIS_RANGE_SQ) {
      let s = scratch[n];
      if (!s) { s = { x: 0, y: 0, value: 0, id: 0, radius: 0, dSq: 0 }; scratch[n] = s; }
      s.x = star.x; s.y = star.y; s.value = star.value; s.id = star.id; s.radius = star.radius; s.dSq = dSq;
      n++;
    }
  }
  scratch.length = n; // trim to valid entries so the sort never sees stale data
  // Sort closest-first only when we exceed the cap (nearest loot prioritized).
  if (n > MAX_STARS_PER_SNAPSHOT) {
    scratch.sort((a, b) => a.dSq - b.dSq);
  }
  const limit = n > MAX_STARS_PER_SNAPSHOT ? MAX_STARS_PER_SNAPSHOT : n;
  for (let i = 0; i < limit; i++) {
    const s = scratch[i];
    out.push(s.x, s.y, s.value, s.id, s.radius);
  }
}

// ─── Online Arena Config — smaller map for denser bot population ───────────
// Owner 2026-12-04 round 3: arena radius shrunk 8000 → 6000. 500 bots on a
// 12000×12000 arena are densely packed — players see bots immediately on
// joining without needing to travel. All other settings (food, bot mix, AI)
// match practice-easy for parity.
const ONLINE_ARENA_CONFIG: ArenaConfig = (() => {
  const base = ARENA_CONFIGS['practice-easy'];
  const spawnRadius = 6000;
  const foodDespawnRadius = 13000;
  return {
    ...base,
    spawnRadius,
    foodDespawnRadius,
    initialSpawnRadius: spawnRadius,
    mapHalf: spawnRadius,
    mapRadiusSq: spawnRadius * spawnRadius,
    despawnRadiusSq: foodDespawnRadius * foodDespawnRadius,
  };
})();

// Module-level scratch objects (avoid per-tick allocation)
const _magnetizedIds: number[] = [];
const _eatenIdsSet = new Set<number>();
const _snapshotDedupSet = new Set<number>();
const _gridCounts = new Int32Array(144); // For largest possible grid
const _priorityFoodSnaps: any[] = [];
const _ambientFoodSnaps: any[] = [];

// FIX RESPAWN-1 (Task 29 audit Fix 3): rotating scan cursor — each
// maintainMapFood call starts its deficit sweep at a different cell so the
// spawn budget is spread across the whole map instead of always being
// consumed by the same first cells in row-major order (which starved every
// region far from the top-left: "food never respawns in the cleared area").
let _mapFoodScanOffset = 0;

// FIX E (approved instrumentation): 5s food-supply telemetry accumulators.
// Module-level = shared across arenas; acceptable for a diagnostic.
let _statHungryCells = 0;
let _statSweepSpawned = 0;
let _statPumpSpawned = 0;
let _statReplacedSpawned = 0; // Task 35 Fix 2 telemetry
// FIX RESPAWN-3: dedupe set for density counting — an orb on a spatial-cell
// boundary is inserted into 2+ hash cells, so query() returns it several
// times; counting duplicates inflated nearbyCount and made the density pump
// under-spawn around players.
const _densityDedupIds = new Set<number>();
// FIX RESPAWN-4: redistribution eviction guard — ambient orbs are worth 1-5;
// anything above this is a stacked corpse drop. Never evict corpse orbs to
// make room at the food cap (kill payouts must survive redistribution).
const CORPSE_VALUE_GUARD = 100;

// ─── Spatial Anchor Grid for O(1) Freeze Distance Resolution ────────────────
class AnchorGrid {
  private cellSize = 2500;
  private cells = new Map<number, FreezeAnchor[]>();

  private getKey(x: number, y: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    return (cx * 73856093) ^ (cy * 19349663);
  }

  build(anchors: FreezeAnchor[]): void {
    this.cells.clear();
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const k = this.getKey(a.x, a.y);
      let list = this.cells.get(k);
      if (!list) {
        list = [];
        this.cells.set(k, list);
      }
      list.push(a);
    }
  }

  findNearest(x: number, y: number, out: { x: number; y: number }): number {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    let bestDistSq = Infinity;
    let bx = 0, by = 0;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const k = ((cx + dx) * 73856093) ^ ((cy + dy) * 19349663);
        const list = this.cells.get(k);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          const adx = a.x - x;
          const ady = a.y - y;
          const dSq = adx * adx + ady * ady;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bx = a.x;
            by = a.y;
          }
        }
      }
    }

    if (Number.isFinite(bestDistSq)) {
      out.x = bx;
      out.y = by;
    }
    return bestDistSq;
  }
}

// ============================================================================
// Server-side reimplemented engine functions
// ============================================================================

// ─── Move Context ───────────────────────────────────────────────────────────

interface MoveContext {
  foods: FoodOrb[];
  nextFoodId: { value: number };
  mapHalf: number;
  boundaryRadius: number;
  foodHash: SpatialHash; // for incremental boost-drop insertion
  foodVisHash?: SpatialHash; // visibility hash for snapshot queries
  foodById?: Map<number, FoodOrb>;
  foodValueCache?: Map<number, number>;
}

// ─── Snake Creation ──────────────────────────────────────────────────────────

function createSnake(
  id: string, name: string, startScore: number,
  posX: number, posY: number, now: number,
  color?: string, headColor?: string,
  skinId?: string, rarity?: SkinRarity,
  botType?: BotType,
): Snake {
  const targetLength = computeBodyLength(startScore);
  const angle = 0;

  const pathTarget = Math.max(Math.ceil(targetLength * SPACING_RATIO), 10);
  const path = new PathBuffer(Math.max(pathTarget * 2, 100));
  path.resetTo(posX, posY);
  for (let i = 1; i < pathTarget; i++) {
    const x = posX - Math.cos(angle) * i * BASE_SPEED;
    const y = posY - Math.sin(angle) * i * BASE_SPEED;
    path.appendTail(x, y);
  }

  // Use provided colors or type-specific or random
  let snakeColor: string;
  let snakeHeadColor: string;
  if (color && headColor) {
    snakeColor = color;
    snakeHeadColor = headColor;
  } else if (botType && BOT_TYPE_COLORS[botType]) {
    [snakeColor, snakeHeadColor] = BOT_TYPE_COLORS[botType];
  } else {
    const palette = SNAKE_PALETTES[Math.floor(Math.random() * SNAKE_PALETTES.length)];
    snakeColor = palette[0];
    snakeHeadColor = palette[1];
  }

  return {
    id, name, path, angle, prevAngle: angle,
    speed: BASE_SPEED, score: startScore,
    boosting: false, alive: true, isBot: !!botType, isPlayer: !botType,
    spawnTime: now, color: snakeColor, headColor: snakeHeadColor,
    lastBoostDrop: 0, targetAngle: angle,
    bodyRadius: computeBodyRadius(startScore),
    cachedBodyLength: computeBodyLength(startScore),
    cachedBodyScore: startScore,
    cachedVisualTailIdx: 0,
    skinId: skinId || 'skin-default',
    rarity: rarity || 'common',
    prevHeadX: posX, prevHeadY: posY, smoothBrakeFactor: 1.0,
    carriedChips: 0,
  };
}

// ─── Safe Spawn ──────────────────────────────────────────────────────────────

function findSafeSpawn(
  snakes: Map<string, Snake>,
  nearX: number, nearY: number,
  spawnRadius: number = SPAWN_RADIUS,
  safeDist: number = SAFE_SPAWN_DIST,
  attempts: number = SAFE_SPAWN_ATTEMPTS,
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
      // FIX OFF-3 (ported from engine.ts): body-aware safety. Head-only checks
      // were never enough — a big snake's body extends 900-1500px BEHIND its
      // head, so respawns materialized inside coils and died on protection end.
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

/** Count ALIVE snakes only — corpses/spectator leftovers don't occupy slots. */
function countAliveSnakes(snakes: Map<string, Snake>): number {
  let n = 0;
  for (const [, s] of snakes) { if (s.alive) n++; }
  return n;
}

// Task 38 Phase 2: sample a ring [minDist, maxDist] around an anchor point
// (a live real player), clamp the candidate into the playable disc, and
// require a larger safety distance than the legacy random spawn. Returns
// null when no safe spot is found — caller falls back to the legacy spawn.
function findAnchoredSpawn(
  snakes: Map<string, Snake>,
  anchorX: number, anchorY: number,
  minDist: number, maxDist: number,
  safeDist: number,
  attempts: number,
  clampRadius: number,
): { x: number; y: number } | null {
  const safeDistSq = safeDist * safeDist;
  const clampSq = clampRadius * clampRadius;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = minDist + Math.random() * (maxDist - minDist);
    let x = anchorX + Math.cos(a) * d;
    let y = anchorY + Math.sin(a) * d;
    // Anti-edge clamp: keep the candidate inside the playable disc. When the
    // anchor itself sits near the boundary, clamping pulls the point toward
    // map center (possibly closer than minDist to the anchor — acceptable,
    // the safety check below still governs).
    const rSq = x * x + y * y;
    if (rSq > clampSq) {
      const scale = clampRadius / Math.sqrt(rSq);
      x *= scale;
      y *= scale;
    }
    let safe = true;
    for (const [, snake] of snakes) {
      if (!snake.alive) continue;
      const dx = snake.path.headX - x;
      const dy = snake.path.headY - y;
      if (dx * dx + dy * dy < safeDistSq) { safe = false; break; }
      // FIX OFF-3 (ported from findSafeSpawn): body-aware safety — a big
      // snake's body extends behind its head, so head-only checks let
      // respawns materialize inside coils.
      const bodyLen = Math.min(snake.path.length, snake.cachedBodyLength || snake.path.length);
      if (bodyLen > 2) {
        const bodySafeDist = Math.max(40, snake.bodyRadius * 4 + 20);
        const bodySafeDistSq = bodySafeDist * bodySafeDist;
        const step = Math.max(2, Math.floor(bodyLen / 40));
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
  return null;
}

// ─── Food Creation ────────────────────────────────────────────────────────────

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
  // COLOR IS NOW RANDOM — decoupled from size. A small orb can be any of the
  // 10 palette colors, same for medium/large. The renderer buckets by color
  // string and draws a darker border for each, giving the slither.io look.
  const color = randomFoodColor();
  return {
    id: nextId.value++, x, y,
    size: FOOD_SIZES[sizeIndex], value: FOOD_VALUES[sizeIndex],
    radius: FOOD_RADII[sizeIndex], color,
    glowColor: FOOD_GLOW_COLORS[sizeIndex], magnetized: false,
    origX: x, origY: y,
  };
}

function spawnFoodBatch(nextId: { value: number }, foods: FoodOrb[], count: number, cx: number, cy: number, radius: number, fh?: SpatialHash, fhVis?: SpatialHash): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * radius; // area-uniform distribution
    const f = makeFood(nextId, cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    foods.push(f);
    if (fh) foodHashInsert(fh, f, fhVis);
  }
}

// ─── Snake Movement ──────────────────────────────────────────────────────────

function moveSnake(snake: Snake, targetAngle: number, wantBoost: boolean, now: number, ctx: MoveContext): boolean {
  snake.targetAngle = targetAngle;
  snake.prevAngle = snake.angle;

  let diff = targetAngle - snake.angle;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));

  const canBoost = wantBoost && snake.score >= BOOST_MIN_SCORE;
  const currentSpeed = canBoost ? BOOST_SPEED : BASE_SPEED;
  // Classic .io-arena min turn radius: the cap is a RADIUS, not a rate.
  // Floor grows with body size so big snakes coil visibly, but is CAPPED at
  // MAX_TURN_RADIUS so even the biggest snakes can still steer (was unbounded).
  // (spiral assist removed — turn radius is now fixed by snake size, not
  // sharpened over time by holding a turn.)
  // SMOOTH-TURN MODEL (friend spec 2026-12-04): on top of the fixed radius,
  //   (a) a turn-in RAMP gives a fresh turn 35% → 100% authority over 0.3s,
  //   (b) sustained hard turns tighten the coil up to 45% toward the absolute
  //   floor over 1.2s and relax in 0.5s. Forward speed is NEVER touched.
  const absoluteMinRadius = Math.max(7, snake.bodyRadius * 0.7);
  const minTurnRadius = Math.min(
    Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * snake.bodyRadius),
    MAX_TURN_RADIUS,
  );
  const effMinRadius = Math.max(absoluteMinRadius, minTurnRadius);

  // ── Per-snake smooth-turn state (undefined = 0: fresh spawns start at rest) ──
  const dt = 1 / TICK_RATE; // 0.05s at the 20Hz server tick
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

  // Coil tightening: slide the effective radius toward the absolute floor.
  // absoluteMinRadius ≤ effMinRadius always, so the result stays inside
  // [absoluteMinRadius, effMinRadius] — never a hairpin.
  const coilRadius = effMinRadius + (absoluteMinRadius - effMinRadius) * (coil * COIL_TIGHTEN_MAX);

  const speedRadiusMult = canBoost ? 1.35 : 1.0;
  const maxTurn = currentSpeed / (coilRadius * speedRadiusMult);
  // Turn-in ramp: scale the per-tick cap — never the speed.
  const rampedMaxTurn = maxTurn * (TURN_RAMP_START + (1 - TURN_RAMP_START) * ramp);

  const clampedTurn = Math.max(-rampedMaxTurn, Math.min(rampedMaxTurn, diff));
  snake.angle += clampedTurn;
  if (snake.angle > Math.PI) snake.angle -= 2 * Math.PI;
  else if (snake.angle < -Math.PI) snake.angle += 2 * Math.PI;

  // Detect boost transition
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
  snake.prevHeadX = snake.path.headX;
  snake.prevHeadY = snake.path.headY;
  snake.renderPrevAngle = snake.angle;

  const newHeadX = snake.path.getX(0) + Math.cos(snake.angle) * snake.speed;
  const newHeadY = snake.path.getY(0) + Math.sin(snake.angle) * snake.speed;

  // Arena boundary — DEATH on touch
  const distFromCenter = Math.sqrt(newHeadX * newHeadX + newHeadY * newHeadY);
  const bRadius = ctx.boundaryRadius;
  if (distFromCenter >= bRadius) {
    return true; // caller must kill this snake
  }

  snake.path.prepend(newHeadX, newHeadY);

  // Growth / Shrink — cached body length
  const prevBodyScore = snake.cachedBodyScore;
  const scoreChanged = snake.score !== prevBodyScore;
  if (scoreChanged) {
    snake.cachedBodyLength = computeBodyLength(snake.score);
    snake.bodyRadius = computeBodyRadius(snake.score);
    snake.cachedBodyScore = snake.score;
    snake.cachedVisualTailIdx = -1;
  }
  const logicalLen = snake.cachedBodyLength;
  const targetLength = Math.ceil(logicalLen * SPACING_RATIO);

  // Boost food drop
  const shouldDrop = canBoost && (boostJustStarted || now - snake.lastBoostDrop >= BOOST_DROP_INTERVAL);
  if (shouldDrop) {
    snake.lastBoostDrop = now;
    const pathLen = snake.path.length;
    const dropCount = Math.min(BOOST_DROP_COUNT, Math.max(1, pathLen - 1));
    if (dropCount > 0) {
      // T52 BOOST-DROP FIX: arc-based indexing (see src/lib/snake/path-arc.ts
      // for the full root-cause; kept in lockstep with engine.ts). The old
      // 0.8 × pathLen index was a FRACTION OF POINT COUNT — the buffer stores
      // one point per tick, so under boost each point spans 4px of arc and the
      // index landed far beyond the VISUAL tail (overshoot ≈ 4.8 × bodyLen px,
      // scaling with size — the exact reported bug). Drops now land AT the
      // visual tail tip: logicalLen × SEGMENT_SPACING px of real travel from
      // the head — the bound the renderer and collision getVisualTailIdx use.
      const tailArc = logicalLen * SEGMENT_SPACING;
      const dropGap = Math.max(4, snake.bodyRadius);
      for (let d = 0; d < dropCount; d++) {
        const p = pathPointAtArc(snake.path, tailArc + d * dropGap);
        const dropX = p.x;
        const dropY = p.y;
        const f: FoodOrb = {
          id: ctx.nextFoodId.value++, x: dropX, y: dropY,
          size: 'small', value: 1, radius: FOOD_RADII[0],
          color: randomFoodColor(), glowColor: FOOD_GLOW_COLORS[0], magnetized: false,
          origX: dropX, origY: dropY,
        };
        ctx.foods.push(f);
        foodHashInsert(ctx.foodHash, f, ctx.foodVisHash); // INCREMENTAL: insert boost drop into both hashes
        if (ctx.foodById) ctx.foodById.set(f.id, f);
        if (ctx.foodValueCache) ctx.foodValueCache.set(f.id, f.value);
      }
    }
  }
  if (!canBoost) {
    snake.lastBoostDrop = 0;
  }

  // Boost score cost
  if (canBoost) {
    snake.boostCostAccum = (snake.boostCostAccum ?? 0) + SPEED_SCALE;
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

  // Path buffer trimming
  const pathCeil = Math.ceil(targetLength * 1.1) + 20;
  snake.path.trimTo(pathCeil);
  return false; // survived
}

// ─── Death & Food Distribution ──────────────────────────────────────────────

function killSnake(snake: Snake, nextFoodId: { value: number }, foods: FoodOrb[], ac: ArenaConfig, fh?: SpatialHash, fhVis?: SpatialHash): void {
  snake.alive = false;
  const dropValue = Math.max(1, snake.score);
  const segLen = snake.path.length;
  // FIX OFF-6 (kept in lockstep with engine.ts): the old distribution computed
  // orb COUNTS from value but capped every tier by path length — an 8K corpse
  // dropped ~18% of its value and a 50K corpse ~5%. Now a fixed slot mix
  // (capped by path length) carries the FULL value as stacked per-orb value.
  const maxFood = Math.max(1, segLen);
  // FIX RESPAWN-4 (soft cap — throttle corpse drops first, lockstep with
  // engine.ts): when the map is at/near foodMaxCount, shrink the orb COUNT
  // instead of pushing the count past the cap (which used to halt both food
  // maintainers — "food stopped respawning after a while"). Per-orb value
  // grows to keep the full payout. A minimum of 3 orbs keeps every kill
  // worth something.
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
  // buffer point indices — kept in lockstep with engine.ts. A corpse that was
  // boosting has a boost-stretched buffer up to ~2× its visual arc; the old
  // index spread scattered loot in a dotted line beyond the tail.
  const visualArc = Math.max(1, snake.cachedBodyLength * SEGMENT_SPACING);
  const arcPer = totalFood > 1 ? visualArc / (totalFood - 1) : 0;
  const perOrb = Math.floor(dropValue / totalFood);
  let leftover = dropValue - perOrb * totalFood;
  for (let i = 0; i < sizes.length; i++) {
    const p = pathPointAtArc(snake.path, i * arcPer);
    const sizeIdx = sizes[i];
    let value = perOrb;
    if (leftover > 0) { value++; leftover--; }
    if (value < 1) value = 1;
    const dropX = p.x;
    const dropY = p.y;
    const f: FoodOrb = {
      id: nextFoodId.value++, x: dropX, y: dropY,
      size: FOOD_SIZES[sizeIdx], value, radius: FOOD_RADII[sizeIdx],
      color: randomFoodColor(), glowColor: FOOD_GLOW_COLORS[sizeIdx], magnetized: false,
      origX: dropX, origY: dropY,
    };
    foods.push(f);
    if (fh) foodHashInsert(fh, f, fhVis);
  }
}

// ─── Food Eating (Magnet + Vacuum) ──────────────────────────────────────────

function checkFoodEating(
  snakes: Iterable<Snake>, foods: FoodOrb[],
  fh: SpatialHash, fvc: Map<number, number>, now: number,
  foodById: Map<number, FoodOrb>,
  // G1 (Tier-2): when provided, frozen bots skip eating/magnet queries.
  freezeAnchors?: FreezeAnchor[],
  // FIX MAGNET-1: visibility hash kept in lockstep with the game hash.
  fhVis?: SpatialHash,
  // Task 35 Fix 2: when provided, filled with {x, y, byPlayer} for every orb
  // eaten this tick. The caller converts these into same-tick replacements at
  // the eaten location via processFoodReplacements().
  eatLog?: FoodEatEvent[],
  // PERF (2026-10-07): tick count for bot food-eating cadence. Bots process
  // food-eating at 10Hz (every 2nd tick) instead of 20Hz — this halves the
  // foodEat cost (was 22ms P95 = 40% of tick). Real players always get 20Hz.
  tickCount?: number,
): Set<number> {
  // Reset only magnetized food flags (using the passed-in lookup)
  for (let i = 0; i < _magnetizedIds.length; i++) {
    const f = foodById.get(_magnetizedIds[i]);
    if (f) f.magnetized = false;
  }
  _magnetizedIds.length = 0;

  // INCREMENTAL FOOD HASH: No periodic rebuild.
  // Food is inserted into the hash when spawned and removed when eaten.
  // FIX MAGNET-1: magnet pulls used to leave the hash entry at the orb's
  // original spawn point — cumulative pull drift (up to ~40px) eventually made
  // orbs invisible to the hash query: rendered but never collectable again.
  // checkFoodEating now re-anchors every pulled orb's hash entry to its live
  // position at the end of the tick (foodHashRelocate), so the hash always
  // mirrors true positions. Eaten food: removed individually by the caller
  // via foodHashRemove().

  const eatenIds = _eatenIdsSet;
  eatenIds.clear();
  const speedRange = FOOD_MAGNET_MAX_SPEED - FOOD_MAGNET_MIN_SPEED;

  for (const snake of snakes) {
    if (!snake.alive) continue;
    // PERF: bots process food-eating at 10Hz (every 2nd tick). Real players
    // always get 20Hz (they notice lag; bots don't). This halves the per-tick
    // foodEat cost from ~22ms to ~11ms — foodEat was 40% of the tick budget.
    // The eat-log still records bot eats on their active ticks so replacements
    // spawn correctly. Bots simply eat slightly less smoothly (10Hz vs 20Hz)
    // which is imperceptible since they move at the same speed as players.
    if (snake.isBot && tickCount !== undefined && (tickCount & 1) === 1) continue;
    const hx = snake.path.headX;
    const hy = snake.path.headY;
    // FIX OFF-4: protected snakes can now EAT. Spawn protection exists to stop
    // them being KILLED, not to lock them out of food — the old skip made every
    // spawn/respawn start with 2s of driving through the food-rich start ring
    // unable to eat anything (both modes shared this bug).
    // G1: frozen bots don't eat and don't pull food (they don't move).
    if (snake.isBot && ((snake as any).isFrozen ?? false)) continue;

    // FIX MAGNET-2: scale both magnet boundaries with the head's LIVE radius.
    const headR = snake.bodyRadius;
    const pullDist = headR + FOOD_MAGNET_PULL_RADIUS;
    const deathDist = headR + FOOD_MAGNET_DEATH_RADIUS;
    const pullDistSq = pullDist * pullDist;
    const deathDistSq = deathDist * deathDist;

    const queryDist = Math.max(pullDist, deathDist);
    const nearby = fh.query(hx, hy, queryDist);
    for (let i = 0; i < nearby.length; i++) {
      const entity = nearby[i];
      const fid = entity.id as number;
      if (eatenIds.has(fid)) continue;
      const food = foodById.get(fid);
      if (!food) continue;

      // Use ACTUAL food position for all checks (accurate physics).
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

  // FIX MAGNET-1: re-anchor hash entries for every orb the pull moved this
  // tick (game + visibility hashes) so lookups always find true positions.
  for (let i = 0; i < _magnetizedIds.length; i++) {
    const fid = _magnetizedIds[i];
    if (eatenIds.has(fid)) continue; // eaten orbs are removed by the caller
    const f = foodById.get(fid);
    if (f) foodHashRelocate(fh, f, fhVis);
  }
  return eatenIds;
}

// ─── Task 35 Fix 2: Eat-Location Replacement ────────────────────────────────

/** Owner directive: "collected food must respawn quickly in the collected area
 *  so the area does not feel empty".
 *
 *  Every orb a REAL player eats spawns an immediate replacement 200-1000px
 *  around WHERE IT WAS EATEN — not near the head, not random on the map — so
 *  the freshly grazed patch refills before the next snapshot goes out.
 *  Bot-eaten orbs replace at 25% so distant bot regions stay lively.
 *
 *  Net food delta per event is ≤ +1 and spawn volume tracks consumption
 *  1:1, so totals stay bounded; the foodMaxCount guard is kept as a
 *  belt-and-braces check (1M safety net — never binds in practice).
 *  Returns the number of replacements spawned. */
function processFoodReplacements(
  eatLog: FoodEatEvent[], foods: FoodOrb[], arenaConfig: ArenaConfig,
  nextIdRef: { value: number }, fh: SpatialHash, fhVis?: SpatialHash,
  foodById?: Map<number, FoodOrb>, valueCache?: Map<number, number>,
): number {
  let spawned = 0;
  const radiusSq = arenaConfig.mapRadiusSq;
  for (let i = 0; i < eatLog.length; i++) {
    const e = eatLog[i];
    if (!e.byPlayer && Math.random() >= 0.25) continue;
    if (foods.length >= arenaConfig.foodMaxCount) break;
    let px = 0, py = 0, ok = false;
    for (let t = 0; t < 4 && !ok; t++) {
      const a = Math.random() * Math.PI * 2;
      // Tightened from 200-1000px to 50-350px so replacement orbs land INSIDE
      // the player's visible viewport (FOOD_SNAPSHOT_RADIUS=1500px) and stay
      // on-screen. The old 200-1000px range could spawn outside the camera in
      // thin viewports, leaving the collected patch looking blank for 2-3
      // pump cycles before the sweeper refilled it.
      const d = 50 + Math.random() * 300; // 50-350px around the eat point
      px = e.x + Math.cos(a) * d;
      py = e.y + Math.sin(a) * d;
      ok = px * px + py * py < radiusSq;
    }
    if (!ok) continue; // eaten at the very edge — sweeper owns that zone
    const f = makeFood(nextIdRef, px, py);
    foods.push(f);
    foodHashInsert(fh, f, fhVis);
    if (foodById) foodById.set(f.id, f);
    if (valueCache) valueCache.set(f.id, f.value);
    spawned++;
  }
  eatLog.length = 0;
  _statReplacedSpawned += spawned;
  return spawned;
}

// ─── Food Management ─────────────────────────────────────────────────────────

let _playerFoodScanOffset = 0;

function maintainFoodAroundPlayer(
  snakes: Map<string, Snake>, foods: FoodOrb[],
  arenaConfig: ArenaConfig,
  nextIdRef: { value: number }, fh: SpatialHash, fhVis?: SpatialHash,
): void {
  // FIX O10: maintain density around every REAL player. The old code picked
  // "the first alive snake" — always a bot (the configured bot population is inserted before any
  // player) — so human-visited space stayed food-starved online while the
  // maintainer fussed over a frozen bot nobody was near.
  const refs: Snake[] = [];
  for (const [, s] of snakes) {
    if (s.alive && s.path.length > 0 && s.isPlayer) refs.push(s);
  }
  if (refs.length === 0) {
    // No humans connected — fall back to the first alive snake so the map
    // still regenerates while empty.
    for (const [, s] of snakes) {
      if (s.alive && s.path.length > 0) { refs.push(s); break; }
    }
  }
  // Batch at most 6 players per tick in round-robin fashion to bound per-tick CPU
  const batchSize = Math.min(6, refs.length);
  if (refs.length > 0) {
    const startIdx = (_playerFoodScanOffset = (_playerFoodScanOffset + batchSize) % refs.length);
    for (let r = 0; r < batchSize; r++) {
      const idx = (startIdx + r) % refs.length;
      maintainFoodAroundRef(refs[idx], foods, arenaConfig, nextIdRef, fh, fhVis);
    }
  }
}

// Density maintenance around one reference snake (called per real player)
function maintainFoodAroundRef(
  refSnake: Snake, foods: FoodOrb[],
  arenaConfig: ArenaConfig,
  nextIdRef: { value: number }, fh: SpatialHash, fhVis?: SpatialHash,
): void {
  const ac = arenaConfig;
  const hx = refSnake.path.headX;
  const hy = refSnake.path.headY;
  const angle = refSnake.angle;
  const visibleR = ac.foodVisibleRadius;
  const visibleRSq = ac.visibleRadiusSq;

  // Count nearby food via spatial hash
  // FIX RESPAWN-3: dedupe by id — boundary orbs appear in multiple hash cells
  // and were counted once per cell, inflating density and under-spawning.
  // Task 35 Fix 3: ALSO count the guaranteed-on-screen close ring (≤800px) in
  // the same pass — the pump must defend the visible screen against bot
  // grazing even when the big 4000px disc sits at its density target.
  let nearbyCount = 0;
  let closeNearby = 0;
  const closeMaxSq = FOOD_PUMP_CLOSE_MAX * FOOD_PUMP_CLOSE_MAX;
  const nearby = fh.query(hx, hy, visibleR);
  const seenIds = _densityDedupIds;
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

  // Fix RESPAWN-5 evolution: balanced distribution across viewport
  // 15% close (100-800px), 50% ahead cone (driving path), 35% ambient ring
  const closeShare = Math.ceil(bigBatch * 0.15);
  const aheadCount = Math.ceil(bigBatch * 0.50);
  const uniformCount = Math.max(0, bigBatch - closeShare - aheadCount);
  const closeCount = closeShare + closeBatch;

  for (let i = 0; i < closeCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = FOOD_PUMP_CLOSE_MIN + Math.random() * (FOOD_PUMP_CLOSE_MAX - FOOD_PUMP_CLOSE_MIN);
    const f = makeFood(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist);
    foods.push(f);
    foodHashInsert(fh, f, fhVis);
  }
  for (let i = 0; i < aheadCount; i++) {
    const spread = (Math.random() - 0.5) * Math.PI * 0.8;
    const dist = 300 + Math.random() * (visR - 300);
    const a = angle + spread;
    const f = makeFood(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist);
    foods.push(f);
    foodHashInsert(fh, f, fhVis);
  }
  for (let i = 0; i < uniformCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = 200 + Math.random() * (visR - 200);
    const f = makeFood(nextIdRef, hx + Math.cos(a) * dist, hy + Math.sin(a) * dist);
    foods.push(f);
    foodHashInsert(fh, f, fhVis);
  }
  _statPumpSpawned += closeCount + aheadCount + uniformCount; // FIX E telemetry
}

function maintainMapFood(
  foods: FoodOrb[], arenaConfig: ArenaConfig, nextIdRef: { value: number },
  fh: SpatialHash, fhVis?: SpatialHash,
  cachedById?: Map<number, FoodOrb>,
  valueCache?: Map<number, number>,
): void {
  const ac = arenaConfig;
  const cellSize = ac.mapFoodGridSize;
  const halfMap = ac.mapHalf;
  const cols = ac.mapGridCols;
  const rows = ac.mapGridRows;
  const radiusSq = ac.mapRadiusSq;
  const despawnRSq = ac.despawnRadiusSq;
  const targetPerCell = ac.mapFoodTargetPerCell;
  const spawnPerCell = ac.mapFoodSpawnPerCell;
  const maxFood = ac.foodMaxCount;

  // Despawn out-of-bounds food + count per cell
  // INCREMENTAL: remove despawned food from hash before compacting
  const counts = _gridCounts;
  counts.fill(0);
  let writeIdx = 0;
  for (let i = 0; i < foods.length; i++) {
    const f = foods[i];
    if (f.x * f.x + f.y * f.y > despawnRSq) {
      foodHashRemove(fh, f, fhVis); // remove from incremental hashes
      if (cachedById) cachedById.delete(f.id);
      if (valueCache) valueCache.delete(f.id);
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

  // FIX RESPAWN-1: rotate the sweep start so every call covers new ground
  // (lockstep with engine.ts — old row-major order spent the whole batch on
  // the same top-left cells, so cleared areas never refilled).
  const totalCells = rows * cols;
  _mapFoodScanOffset = (_mapFoodScanOffset + 1) % totalCells;
  const scanStart = _mapFoodScanOffset;

  // FIX E telemetry: map-wide hungry cells (below refill target, cell centers
  // inside the playable radius — corner cells outside never spawn).
  let hungry = 0;
  for (let i = 0; i < totalCells; i++) {
    if (counts[i] >= targetPerCell) continue;
    const c = i % cols;
    const r = (i - c) / cols;
    const ccx = c * cellSize + cellSize / 2 - halfMap;
    const ccy = r * cellSize + cellSize / 2 - halfMap;
    if (ccx * ccx + ccy * ccy <= radiusSq) hungry++;
  }
  _statHungryCells = hungry;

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
  // order), so the longest-unclaimed orbs recycle first. Stacked corpse orbs
  // (value > CORPSE_VALUE_GUARD) are never evicted — kill payouts survive.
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
            foodHashRemove(fh, f, fhVis); // keep both hashes in sync
            if (cachedById) cachedById.delete(f.id);
            if (valueCache) valueCache.delete(f.id);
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
        const f = makeFood(nextIdRef, x, y);
        foods.push(f);
        foodHashInsert(fh, f, fhVis); // INCREMENTAL: insert new food into both hashes
        if (cachedById) cachedById.set(f.id, f);
        if (valueCache) valueCache.set(f.id, f.value);
        totalSpawned++;
      }
    }
  }
  _statSweepSpawned += totalSpawned; // FIX E telemetry
}

// ─── Seed Initial Food (incremental, call until returns false) ──────────────

function seedInitialFood(
  foods: FoodOrb[], nextFoodId: { value: number },
  arenaConfig: ArenaConfig, target: number,
  fh: SpatialHash, fhVis?: SpatialHash,
): boolean {
  if (foods.length >= target) return false;
  const BATCH = 2000;
  spawnFoodBatch(nextFoodId, foods, BATCH, 0, 0, arenaConfig.initialSpawnRadius, fh, fhVis);
  return foods.length < target;
}

// ─── Bot Snake Factory ──────────────────────────────────────────────────────

function createBotSnakeFactory(
  id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType,
): Snake {
  // Use real preset skin overrides (matches offline engine's BOT_SKIN_POOL)
  const skin = getRandomBotSkinOverride();
  return createSnake(id, name, score, x, y, now, skin.bodyColor, skin.headColor, skin.skinId, 'common', botType);
}

// ─── Map tier ID → ArenaConfig ───────────────────────────────────────────────

function resolveArenaConfig(arenaId: string): ArenaConfig {
  const baseId = arenaId.includes(':') ? arenaId.split(':')[0] : arenaId;
  // Online competitive tiers use the SAME config as offline practice-easy
  // configured arena population for feature parity.
  if (baseId.startsWith('tier-')) {
    return ONLINE_ARENA_CONFIG;
  }

  // Practice arenas use their configured botMix population
  const direct = ARENA_CONFIGS[baseId];
  if (direct) return direct;

  // Fallback
  return getArenaConfig();
}

// ─── Map tier ID → bot mix (using tier's botsCount) ─────────────────────────

function resolveBotMix(arenaId: string): BotSpawnConfig {
  const baseId = arenaId.includes(':') ? arenaId.split(':')[0] : arenaId;
  // Prefer the arena config's built-in botMix for practice arenas (exact counts)
  const direct = ARENA_CONFIGS[baseId];
  if (direct?.botMix) {
    const bm = direct.botMix;
    return {
      predator: bm.predator,
      coiler: bm.coiler,
      baiter: bm.baiter,
      interceptor: bm.interceptor,
      grazer: bm.grazer,
      trapper: bm.trapper,
      ranked: bm.ranked,
    };
  }

  // Online competitive tiers use the launch-safe bot target from game-config; real joins displace bots 1:1
  const tier = getArenaById(baseId);
  const botsCount = tier?.botsCount ?? ONLINE_ARENA_PLAYER_CAP;

  // OWNER RULE (2026-12-05): ONLINE arenas have NO leaderboard ("ranked")
  // bots — all bots are normal bots with normal 50-450 start scores. The 10
  // celebrity identities (Apex / Titan / Phantom X …) with their huge
  // rankedScores always owned the top of the in-game board; real players
  // never got to see their own name there. OFFLINE practice keeps the 10
  // ranked bots (client config botMix unchanged — owner directive).
  const ranked = 0;
  const remaining = botsCount - ranked;
  const predator = Math.round(remaining * 0.245);
  const coiler = Math.round(remaining * 0.122);
  const baiter = Math.round(remaining * 0.092);
  const interceptor = Math.round(remaining * 0.173);
  const grazer = Math.round(remaining * 0.184);
  const trapper = remaining - predator - coiler - baiter - interceptor - grazer;

  return { predator, coiler, baiter, interceptor, grazer, trapper, ranked };
}

// ─── T49: Coarse trail-spine extraction (anti-phantom-tail) ─────────────────
// Walks the snake's real path from the HEAD and emits arc-spaced sample
// points (flat [x0,y0,x1,y1,...], quantized to integers for the wire).
// Spacing is adaptive: fine (32 px) for the first 24 points — the gameplay-
// critical region near the head where fights happen — then coarse, sized to
// cover the remaining visual body length within a hard 40-point budget.
// Chord error on the coarse far-tail is cosmetically negligible and vastly
// better than the previous alternative (a fabricated straight phantom tail
// of FULL visual length — the actual bug). The walk stops at visualLen
// because both the renderer and collision.ts bound the body there
// (getVisualTailIdx mirrors the renderer).
const SPINE_MAX_POINTS = 40;
const SPINE_FINE_COUNT = 24;   // points (incl. head) in the fine 32px zone
const SPINE_FINE_STEP = 32;    // px between fine points

function buildSpinePoints(path: IPathBuffer, visualLen: number): number[] {
  const n = path.length;
  if (n < 2 || visualLen <= 0) return [];
  const out: number[] = [Math.round(path.getX(0)), Math.round(path.getY(0))];
  let emitted = 1;
  let arc = 0;
  let nextEmit = SPINE_FINE_STEP;
  let coarseStep = 0;
  for (let i = 1; i < n && emitted < SPINE_MAX_POINTS; i++) {
    const dx = path.getX(i) - path.getX(i - 1);
    const dy = path.getY(i) - path.getY(i - 1);
    arc += Math.sqrt(dx * dx + dy * dy);
    if (arc >= visualLen) break;
    if (arc >= nextEmit) {
      out.push(Math.round(path.getX(i)), Math.round(path.getY(i)));
      emitted++;
      if (emitted === SPINE_FINE_COUNT) {
        // Leaving the fine zone: size the coarse step so the remaining
        // budget covers the rest of the visual body exactly.
        const remaining = visualLen - arc;
        coarseStep = Math.max(SPINE_FINE_STEP, remaining / (SPINE_MAX_POINTS - SPINE_FINE_COUNT));
        nextEmit = arc + coarseStep;
      } else if (emitted > SPINE_FINE_COUNT) {
        nextEmit = arc + coarseStep;
      } else {
        nextEmit = arc + SPINE_FINE_STEP;
      }
    }
  }
  return out;
}

// ============================================================================
// ArenaInstance — per-arena game state + loop
// ============================================================================

interface ConnectedPlayer {
  socket: WSPlayerConnection;
  snakeId: string;
  userTag: string;
  playerId: string;
  name: string;
  input: { angle: number; boost: boolean };
  joinTime: number;
  kills: number;
  color: string;
  // T49 COLLISION FIX: per-connection "spine already sent" registry keyed by
  // snake id → snake.spawnTime stamp. The stamp re-arms automatically when a
  // RECYCLED id (FIX H9) respawns as a new snake (new spawnTime), so no death
  // bookkeeping is needed. Lazily initialized in the broadcast loops.
  spineSent?: Map<string, number>;
  // ISSUE-3: sequence number of the last death entry this connection received
  // in a snapshot death list. Lazily initialized to the arena's current seq
  // on the connection's first snapshot (old deaths are never replayed).
  lastDeathSeq?: number;
  // Locked spec 2026-09-04: this join consumed a Virtual Ticket (free Jade
  // Corridor entry). Carried stake was never deducted → death must not
  // inflate totalLost (match/result reads this flag from the result body).
  ticketJoin?: boolean;
  matchId?: string;
  secondaryColor: string;
  skinId: string;
  rarity: string;
  pattern?: string;
  country?: string;
  level: number;
  clanTag?: string;
  customSkinData?: { id: string; colors: string[]; bodyStyle: string; taperStyle: string; glow: boolean } | null;
  // ── Input validation state ──
  lastInputTime: number;
  lastInputSeq: number;   // monotonically increasing, detects replay attacks
  // ── Anti-cheat tracking ──
  scoreAtJoin: number;
  foodEatenCount: number;
  killCount: number;
  joinTimestamp: number;
  violations: number;
  lastPosCheckTime: number;
  lastPosCheckX: number;
  lastPosCheckY: number;
  // ── Extraction steady-course validation (FIX E2-v2) ──
  // Flat [angle0,boost0,angle1,boost1,...] ring sampled every tick; kept at
  // EXTRACT_SAMPLE_CAPACITY numbers (= 3s of history at 60Hz).
  extractSamples: number[];
  extractProgress: number; // 0-1, broadcast to other players for ring visibility
  storedDeathDetails?: { score: number; kills: number; durationSeconds: number; reason: string; killerTag: string | null; killerIsBot: boolean; chipsLost: number; killerName: string | null };
  lastBroadcastProgress: number; // last value we broadcast (avoid spamming)
  // FIX O6: disconnect grace — 0 = connected; Date.now() when the socket
  // closed mid-game. The snake stays alive for DISCONNECT_GRACE_MS so a
  // transient drop resumes without losing the run or re-charging the buy-in.
  disconnectedAt: number;
  // ── Spectator mode (after death) ──
  deadAt: number;           // 0 = alive, >0 = Date.now() of death
  spectatorHx: number;      // last head X before death (for snapshot camera)
  spectatorHy: number;      // last head Y before death (for snapshot camera)
  carriedChips: number;     // player's carried star chips
  connHash?: number;        // Deterministic connection hash for 5-frame interleaved scheduling
}

function getConnHash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

class ArenaInstance {
  arenaId: string;
  arenaConfig: ArenaConfig;
  botMix: BotSpawnConfig;
  state: GameState;
  players: Map<string, ConnectedPlayer>; // socketId → player
  snakeToSocket: Map<string, string>;   // snakeId → socketId
  foodHash: SpatialHash;
  foodVisHash: SpatialHash; // Visibility hash (cell=FOOD_VIS_RANGE): 4-cell query vs 6400-cell on foodHash
  bodyHash: SpatialHash;
  headHash: SpatialHash;
  // PHANTOM-DEATH FIX (RC4): per-arena head-to-body hit streak map for the
  // 2-tick persistence gate in checkCollisions. Keyed by attacker snake id;
  // entries carry spawnTime so recycled bot ids (H9) never inherit a stale
  // streak from the snake that used the id before them.
  _h2bStreaks: Map<string, import('../lib/snake/collision').H2BHitStreak> = new Map();
  headVisHash: SpatialHash; // Visibility hash (cell=1200): 4-9 cells per query vs 3600 cells on headHash
  foodValueCache: Map<number, number>;
  // INCREMENTAL: Per-arena food-by-ID lookup (populated on spawn, cleaned on eat)
  _cachedFoodById: Map<number, FoodOrb>;
  // Track food array length between ticks for incremental lookup map updates
  _lastFoodLen: number = 0;
  // FIX MULTI-2: the per-arena shared StringTable was removed — it was dead
  // code (never passed to any WSPlayerConnection) and its promised per-
  // connection delta semantics were unimplementable via per-encode diffs.
  // Connections own private tables; protocol.ts sends cumulative per-
  // connection cursor deltas (correct for late joins + reconnects).
  tickInterval: ReturnType<typeof setTimeout> | null = null;
  // FIX NET-1: generation token — a tick() that calls stop() mid-run must not
  // let the pacing loop re-arm itself after being cancelled.
  private tickGen = 0;
  private nextTickAt = 0;
  playerCount = 0;
  lastSeed = false;
  lastPlayerLeaveTime = 0;  // For arena cleanup timeout
  emptyTimeout: ReturnType<typeof setTimeout> | null = null;
  // Task 38 Phase 1: population accounting for 1:1 bot eviction + telemetry
  _botMixTotal = 0;        // static botMix total (max bot population)
  _evictedBots = 0;        // lifetime bots displaced by real joins
  _rejectedJoins = 0;      // lifetime joins rejected (arena truly full)
  lastTickDurationMs: number = 0; // last tick execution duration in ms
  _recentTickDurations: number[] = [];
  isHibernating: boolean = false; // Empty-arena hibernation flag
  private pendingJoinReservations = 0;
  // Grace period timer: when the last real player dies/leaves, wait 30s before
  // hibernating. This makes respawn INSTANT — the arena stays alive (bots
  // moving, food maintained) so when the player respawns they don't have to
  // wait for arena recreation + 100K food seeding + 500 bot spawning (which
  // took 5-22 seconds, causing the "frozen screen after death" lag).
  private hibernateTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly HIBERNATE_GRACE_MS = 60_000; // 60 seconds — covers death screen (5s) + ad gate + reconnection

  hibernate(): void {
    if (this.isHibernating) return;
    if (this.aliveRealCount() > 0) return; // Never hibernate while real players are active
    // Don't hibernate immediately — schedule a grace period. If a player
    // rejoins (respawn) before the timer fires, cancelHibernation() cancels it.
    if (this.hibernateTimer) return; // already scheduled
    console.log(`[Arena ${this.arenaId}] Scheduling hibernation in ${ArenaInstance.HIBERNATE_GRACE_MS / 1000}s (grace period for instant respawn)`);
    this.hibernateTimer = setTimeout(() => {
      this.hibernateTimer = null;
      if (this.aliveRealCount() > 0 || this.playerCount > 0) return; // someone rejoined
      this.isHibernating = true;
      this.tickGen++;
      if (this.tickInterval) {
        clearTimeout(this.tickInterval);
        this.tickInterval = null;
      }
      console.log(`[Arena ${this.arenaId}] Entered hibernation mode (0 real players; bot and food simulation suspended)`);
    }, ArenaInstance.HIBERNATE_GRACE_MS);
  }

  /** Cancel a pending hibernation (called when a player joins/respawns). */
  cancelHibernation(): void {
    if (this.hibernateTimer) {
      clearTimeout(this.hibernateTimer);
      this.hibernateTimer = null;
      console.log(`[Arena ${this.arenaId}] Hibernation canceled (player rejoined — instant respawn)`);
    }
  }

  resume(): void {
    // Cancel any pending grace-period hibernation (player rejoined within 30s)
    this.cancelHibernation();
    if (!this.isHibernating) return;
    this.isHibernating = false;
    console.log(`[Arena ${this.arenaId}] Resumed from hibernation (real player joined)`);
    this._startLoop();
  }

  _anchorGrid: AnchorGrid = new AnchorGrid();
  _arenaHashOffset: number = 0;
  _recentBreakdowns: Array<{
    botAI: number;
    botMove: number;
    playerMove: number;
    foodEat: number;
    collisions: number;
    foodMaint: number;
    snapshots: number;
  }> = [];

  getBreakdownPercentiles(): Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }> {
    const keys = ['botAI', 'botMove', 'playerMove', 'foodEat', 'collisions', 'foodMaint', 'snapshots'] as const;
    const res: Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }> = {};
    if (this._recentBreakdowns.length === 0) {
      for (const k of keys) res[k] = { p50: 0, p95: 0, p99: 0, max: 0, avg: 0 };
      return res;
    }
    const n = this._recentBreakdowns.length;
    for (const k of keys) {
      const vals = this._recentBreakdowns.map(b => b[k]).sort((a, b) => a - b);
      const p50 = vals[Math.floor(n * 0.50)] ?? 0;
      const p95 = vals[Math.floor(n * 0.95)] ?? 0;
      const p99 = vals[Math.floor(n * 0.99)] ?? 0;
      const max = vals[n - 1] ?? 0;
      const avg = vals.reduce((s, v) => s + v, 0) / n;
      res[k] = {
        p50: +p50.toFixed(2),
        p95: +p95.toFixed(2),
        p99: +p99.toFixed(2),
        max: +max.toFixed(2),
        avg: +avg.toFixed(2),
      };
    }
    return res;
  }

  getTickPercentiles(): { p50: number; p95: number; p99: number; max: number; avg: number } {
    if (this._recentTickDurations.length === 0) {
      return { p50: 0, p95: 0, p99: 0, max: 0, avg: 0 };
    }
    const sorted = [...this._recentTickDurations].sort((a, b) => a - b);
    const n = sorted.length;
    const p50 = sorted[Math.floor(n * 0.50)] ?? 0;
    const p95 = sorted[Math.floor(n * 0.95)] ?? 0;
    const p99 = sorted[Math.floor(n * 0.99)] ?? 0;
    const max = sorted[n - 1] ?? 0;
    const avg = sorted.reduce((sum, v) => sum + v, 0) / n;
    return { p50, p95, p99, max, avg };
  }

  constructor(arenaId: string) {
    this.arenaId = arenaId;
    this.arenaConfig = resolveArenaConfig(arenaId);
    this.botMix = resolveBotMix(arenaId);
    this._botMixTotal = this.botMix.predator + this.botMix.coiler + this.botMix.baiter
      + this.botMix.interceptor + this.botMix.grazer + this.botMix.trapper + this.botMix.ranked;

    // Create initial game state (no player yet — player added on join)
    const ac = this.arenaConfig;
    this.state = {
      snakes: new Map(),
      foods: [],
      player: null,
      nextFoodId: 0,
      showControls: false,
      tickCount: 0,
      botsEnabled: true, // Server always has bots enabled
      arenaConfig: ac,
      boundaryRadius: ac.mapHalf,
      stars: [],
      nextStarId: 0,
    };

    this.players = new Map();
    this.snakeToSocket = new Map();
    this.foodHash = new SpatialHash();
    this.foodVisHash = new SpatialHash(FOOD_VIS_RANGE); // Visibility hash (cell=FOOD_VIS_RANGE): 4-cell query vs 6400-cell on foodHash
    this.bodyHash = new SpatialHash();
    this.headHash = new SpatialHash();
    this.headVisHash = new SpatialHash(1200); // Fast 9-cell visibility queries
    this.foodValueCache = new Map<number, number>();
    this._cachedFoodById = new Map<number, FoodOrb>();
    this._arenaHashOffset = Math.abs(this.arenaId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)) % 20;

    // Seed initial food INTO the hash (one-time bulk insert)
    this.seedFood();
  }

  seedFood(): void {
    // Seed a small ring around origin
    const nextIdRef = { value: 0 };
    spawnFoodBatch(nextIdRef, this.state.foods, 200, 0, 0, 2000, this.foodHash, this.foodVisHash);
    this.state.nextFoodId = nextIdRef.value;

    // Seed larger area incrementally (passes foodHash for incremental insert)
    const ac = this.arenaConfig;
    while (seedInitialFood(this.state.foods, { value: this.state.nextFoodId }, ac, ac.initialFoodTarget, this.foodHash, this.foodVisHash)) {
      // Keep seeding until target reached
    }
    // Populate the food-by-ID lookup and value cache from seeded food
    for (let i = 0; i < this.state.foods.length; i++) {
      const f = this.state.foods[i];
      this._cachedFoodById.set(f.id, f);
      this.foodValueCache.set(f.id, f.value);
    }
    console.log(`[Arena ${this.arenaId}] Seeded ${this.state.foods.length} food (incremental hash)`);
  }

  start(): void {
    if (this.aliveRealCount() === 0 && this.playerCount === 0) {
      this.isHibernating = true;
      console.log(`[Arena ${this.arenaId}] Initialized in hibernation mode (0 real players; 500 bots suspended)`);
      return;
    }
    this._startLoop();
  }

  private _startLoop(): void {
    if (this.tickInterval) {
      clearTimeout(this.tickInterval);
      this.tickInterval = null;
    }
    this.isHibernating = false;
    console.log(`[Arena ${this.arenaId}] Starting game loop (${TICK_RATE} ticks/sec, snapshots at ${Math.floor(TICK_RATE / SNAPSHOT_INTERVAL)}Hz)`);
    // FIXED-TIMESTEP ACCUMULATOR: locks tick rate to 20.0 ticks/sec and snapshots to 20.0 Hz.
    // On Windows, setTimeout(..., 1) has ~15.6ms granularity and drift would otherwise
    // degrade simulation. The accumulator captures real elapsed wall-clock time and
    // executes the exact number of 50ms ticks needed, ensuring full-speed snake movement (120 px/s)
    // and rock-solid 50ms snapshot delivery with zero bot jitter.
    const gen = ++this.tickGen;
    let accum = 0;
    let lastTime = performance.now();
    const maxAccum = TICK_MS * 5; // up to 250ms catch-up (5 ticks at 50ms)

    const loop = () => {
      if (gen !== this.tickGen) return; // stop() won the race
      if (this.aliveRealCount() === 0 && this.playerCount === 0) {
        // Schedule hibernation (30s grace period). The arena stays alive
        // (loop running, bots moving) during the grace period so respawn
        // is instant. Only actually hibernate (stop the loop) when the
        // timer fires AND no player has rejoined.
        this.hibernate();
        // If hibernate() actually hibernated (isHibernating=true), stop the
        // loop. Otherwise (grace period pending), keep running so the arena
        // stays alive for instant respawn.
        if (this.isHibernating) return;
      }
      const now = performance.now();
      const elapsed = Math.min(Math.max(now - lastTime, 0), maxAccum);
      lastTime = now;
      accum += elapsed;
      if (accum > maxAccum) accum = maxAccum;

      let ticksRun = 0;
      while (accum >= TICK_MS && ticksRun < 5) {
        try {
          this.tick();
        } catch (err) {
          console.error(`[Arena ${this.arenaId}] Tick error:`, err);
          dbg(`[Arena ${this.arenaId}] Tick error: ${err}`);
        }
        accum -= TICK_MS;
        ticksRun++;
      }

      this.tickInterval = setTimeout(loop, 1);
    };
    this.tickInterval = setTimeout(loop, 1);
  }

  stop(): void {
    this.tickGen++; // invalidates a loop that is mid-tick() right now
    if (this.tickInterval) {
      clearTimeout(this.tickInterval);
      this.tickInterval = null;
    }
    if (this.hibernateTimer) {
      clearTimeout(this.hibernateTimer);
      this.hibernateTimer = null;
    }
    console.log(`[Arena ${this.arenaId}] Game loop stopped`);
  }

  spawnPlayer(playerInfo: ConnectedPlayer): Snake {
    const now = performance.now();
    const ac = this.arenaConfig;
    // Spawn the player at a safe location using the legacy safe-spawn from
    // center. Then TELEPORT the nearest aggressive bot to right next to the
    // player so they have immediate action. The previous "anchored spawn"
    // approach (findAnchoredSpawn near a bot) kept failing the safety check
    // because 200-500 densely-packed bots made every candidate point within
    // 150px of the anchor fail the body-proximity scan → pos=null → player
    // spawned at a random empty spot. Teleporting a bot TO the player is
    // guaranteed to work because we pick a spot that's safe relative to the
    // player (who just spawned there safely).
    let pos = findSafeSpawn(this.state.snakes, 0, 0, ac.spawnRadius * 0.85, 600, ac.safeSpawnAttempts);

    const snake = createSnake(
      `player-${playerInfo.userTag}`,
      playerInfo.name,
      0, // starter score 0 (parity with offline mode)
      pos.x, pos.y,
      now,
      playerInfo.color,
      playerInfo.secondaryColor,
      playerInfo.skinId,
      playerInfo.rarity as SkinRarity,
    );

    snake.isPlayer = true;
    snake.isBot = false;
    this.state.snakes.set(snake.id, snake);
    this.state.player = snake; // Set as reference for food management

    // TELEPORT the nearest aggressive bot to within ~100px of the new player.
    // This guarantees the player sees an aggressive bot immediately on join.
    // The bot's hunter AI will detect the player and attack within seconds.
    this.teleportAggressiveBotNearPlayer(snake);

    return snake;
  }

  /**
   * Find the nearest alive aggressive bot (predator, coiler, interceptor,
   * ranked) and teleport it to within ~100px of the given player. This
   * guarantees the player has immediate action when they join an online
   * arena — no more spawning in an empty area with no bots visible.
   * If no aggressive bot exists, falls back to any alive bot.
   * If the arena has no bots at all (fresh), does nothing (bots will spawn
   * via the normal spawnBots/respawnDeadBots cycle).
   */
  private teleportAggressiveBotNearPlayer(playerSnake: Snake): void {
    const aggressiveTypes = new Set(['predator', 'coiler', 'interceptor', 'ranked']);
    let nearestAggressive: Snake | null = null;
    let nearestAggressiveDistSq = Infinity;
    let nearestAny: Snake | null = null;
    let nearestAnyDistSq = Infinity;
    for (const [, s] of this.state.snakes) {
      if (!s.alive || !s.isBot || s === playerSnake) continue;
      const dx = s.path.headX - playerSnake.path.headX;
      const dy = s.path.headY - playerSnake.path.headY;
      const dSq = dx * dx + dy * dy;
      if (dSq < nearestAnyDistSq) {
        nearestAnyDistSq = dSq;
        nearestAny = s;
      }
      const data = getBotData(s.id);
      if (data && aggressiveTypes.has(data.type) && dSq < nearestAggressiveDistSq) {
        nearestAggressiveDistSq = dSq;
        nearestAggressive = s;
      }
    }
    const target = nearestAggressive || nearestAny;
    if (!target) return; // no bots at all
    // Place the bot 80-120px from the player at a random angle. This is
    // within SNAKE_VIS_RANGE (4000px) so the player sees it immediately,
    // and close enough that the bot's hunter AI detects the player fast.
    const angle = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * 40; // 80-120px
    const newX = playerSnake.path.headX + Math.cos(angle) * dist;
    const newY = playerSnake.path.headY + Math.sin(angle) * dist;
    // Teleport the bot: reset its path to the new position so its whole
    // body collapses to the new head position (no stretched body across
    // the map). The bot will continue growing its body from here.
    // Teleport the bot: reset its path to the new position so its whole
    // body collapses to the new head position (no stretched body across
    // the map). Cast to access resetTo (defined on PathBuffer, not IPathBuffer).
    (target.path as unknown as { resetTo: (x: number, y: number) => void }).resetTo(newX, newY);
    console.log(`[Arena ${this.arenaId}] TELEPORTED bot ${target.id} to (${newX.toFixed(0)}, ${newY.toFixed(0)}) — ${dist.toFixed(0)}px from player ${playerSnake.name}`);
  }

  /**
   * Task 38 Phase 2: pick a random alive real player to anchor a new joiner's
   * spawn near. Skips the joiner themself, spectators, disconnecting players
   * (about to be swept) and boosting snakes (mid-chase — unfair drop zone).
   * Returns null when no candidate exists → caller uses the legacy spawn.
   */
  private pickSpawnAnchor(excludeUserTag: string): { x: number; y: number } | null {
    const candidates: Array<{ x: number; y: number }> = [];
    for (const [, p] of this.players) {
      if (p.userTag === excludeUserTag) continue;
      if (p.deadAt > 0) continue;          // spectating — not in the action
      if (p.disconnectedAt > 0) continue;  // grace window — may never return
      const s = this.state.snakes.get(p.snakeId);
      if (!s || !s.alive) continue;
      if (s.boosting) continue;            // hunting or fleeing — skip
      candidates.push({ x: s.path.headX, y: s.path.headY });
    }
    if (candidates.length > 0) {
      return candidates[(Math.random() * candidates.length) | 0];
    }
    // No real players to anchor near → pick a random AGGRESSIVE bot
    // (predator, coiler, interceptor, ranked). These bots actively hunt
    // players, so spawning near one means action starts immediately — the
    // bot will detect the new player and give chase within seconds.
    // The player spawns very close (findAnchoredSpawn uses 1500-3000px by
    // default, but the bot's hunter AI has a long detection range and will
    // path toward the player as soon as it sees them).
    const aggressiveTypes = new Set(['predator', 'coiler', 'interceptor', 'ranked']);
    const aggressiveBots: Array<{ x: number; y: number }> = [];
    for (const [, s] of this.state.snakes) {
      if (!s.alive || !s.isBot) continue;
      const data = getBotData(s.id);
      if (data && aggressiveTypes.has(data.type)) {
        aggressiveBots.push({ x: s.path.headX, y: s.path.headY });
      }
    }
    if (aggressiveBots.length > 0) {
      return aggressiveBots[(Math.random() * aggressiveBots.length) | 0];
    }
    // No aggressive bots alive → fall back to any alive bot
    const anyBots: Array<{ x: number; y: number }> = [];
    for (const [, s] of this.state.snakes) {
      if (!s.alive || !s.isBot) continue;
      anyBots.push({ x: s.path.headX, y: s.path.headY });
    }
    if (anyBots.length > 0) {
      return anyBots[(Math.random() * anyBots.length) | 0];
    }
    return null;
  }

  /**
   * Task 38 Phase 1: is there room for one more real player? The arena is
   * full only when ALIVE snakes >= ONLINE_ARENA_PLAYER_CAP and there is no
   * alive bot left to displace. Spectators and dead snakes don't count.
   */
  hasJoinSlot(): boolean {
    let aliveReal = 0;
    for (const [, s] of this.state.snakes) {
      if (s.alive && s.isPlayer) aliveReal++;
    }
    // Real-player capacity is the authoritative admission limit. Bots are
    // disposable filler and may be evicted 1:1 when a real player arrives.
    return aliveReal + this.pendingJoinReservations < ONLINE_ARENA_PLAYER_CAP;
  }

  reserveJoinSlot(): boolean {
    if (!this.hasJoinSlot()) return false;
    this.pendingJoinReservations++;
    return true;
  }

  releaseJoinSlot(): void {
    if (this.pendingJoinReservations > 0) this.pendingJoinReservations--;
  }

  /**
   * Dynamic Arena Scaling: count alive REAL players (not bots). Used to
   * determine if the arena has crossed the scaling threshold (450 real
   * players → spawn a new arena).
   */
  aliveRealCount(): number {
    let count = 0;
    for (const [, s] of this.state.snakes) {
      if (s.alive && s.isPlayer) count++;
    }
    return count;
  }

  aliveBotCount(): number {
    let count = 0;
    for (const [, s] of this.state.snakes) {
      if (s.alive && s.isBot) count++;
    }
    return count;
  }

  /**
   * Dynamic Arena Scaling: is this arena in the buffer zone (450-500 real
   * players)? When true, the arena stays online + accepting connections,
   * but new players should be routed to a fresh arena unless they
   * explicitly choose to join this crowded one.
   */
  isInBufferZone(): boolean {
    return this.shouldScaleArena();
  }

  /**
   * Dynamic Arena Scaling (Performance-Based Sharding):
   * Scales when real-player count reaches 200, OR if real players >= 50
   * and authoritative tick duration degrades (tick P95 >= 35.0ms).
   * Spawns sibling shards to ensure rock-solid <= 35ms tick latency.
   */
  shouldScaleArena(): boolean {
    const realCount = this.aliveRealCount();
    if (realCount >= ARENA_SCALING_THRESHOLD) return true;
    if (realCount >= 25) {
      const pct = this.getTickPercentiles();
      if (pct.p95 >= 35.0) return true;
    }
    return false;
  }

  /**
   * Fast Bot Eviction (Phase 1 Optimization):
   * Replaces nested O(B * P) full-table distance sweeps with a single-pass
   * O(N log N) distance scan using player head sampling. Farthest bots from
   * player heads are evicted in a single pass.
   */
  private displaceBots(count: number, reason: string): number {
    if (count <= 0) return 0;

    // Sample player heads (up to 20 representative heads evenly across player list)
    const allPlayerHeads: Array<{ x: number; y: number }> = [];
    for (const [, s] of this.state.snakes) {
      if (s.isPlayer && s.alive) {
        allPlayerHeads.push({ x: s.path.headX, y: s.path.headY });
      }
    }

    const sampledHeads: Array<{ x: number; y: number }> = [];
    if (allPlayerHeads.length <= 20) {
      for (let i = 0; i < allPlayerHeads.length; i++) sampledHeads.push(allPlayerHeads[i]);
    } else {
      const step = Math.floor(allPlayerHeads.length / 20);
      for (let i = 0; i < allPlayerHeads.length && sampledHeads.length < 20; i += step) {
        sampledHeads.push(allPlayerHeads[i]);
      }
    }

    // Single-pass distance scan for all alive bots
    const botCandidates: Array<{ id: string; distSq: number }> = [];
    for (const [id, s] of this.state.snakes) {
      if (!s.isBot || !s.alive) continue;
      let minD = Infinity;
      if (sampledHeads.length === 0) {
        minD = s.path.headX * s.path.headX + s.path.headY * s.path.headY;
      } else {
        for (let j = 0; j < sampledHeads.length; j++) {
          const h = sampledHeads[j];
          const dx = s.path.headX - h.x;
          const dy = s.path.headY - h.y;
          const d = dx * dx + dy * dy;
          if (d < minD) minD = d;
        }
      }
      botCandidates.push({ id, distSq: minD });
    }

    // Single-pass sort: farthest from players first (O(N log N))
    botCandidates.sort((a, b) => b.distSq - a.distSq);

    const victims = botCandidates.slice(0, count);
    let displaced = 0;
    for (let i = 0; i < victims.length; i++) {
      const v = victims[i];
      removeBot(v.id);
      this.state.snakes.delete(v.id);
      this._evictedBots++;
      displaced++;
      console.log(`[Arena ${this.arenaId}] BOT DISPLACED (${reason}) id=${v.id} evicted=${this._evictedBots}`);
    }

    return displaced;
  }

  addPlayer(socketId: string, playerInfo: ConnectedPlayer, snake: Snake): void {
    if (this.emptyTimeout) {
      clearTimeout(this.emptyTimeout);
      this.emptyTimeout = null;
    }

    // Cancel any pending grace-period hibernation — the player is (re)joining,
    // so the arena must stay alive for instant respawn.
    this.cancelHibernation();

    // Task 38 Phase 1: 1:1 bot eviction — every real join displaces one bot
    // so the ALIVE population stays at ONLINE_ARENA_PLAYER_CAP. The
    // joiner is already in state.snakes at this point (spawnPlayer ran), so
    // this count includes them. Old behavior only evicted at the 1000 hard
    // cap, with real joins displacing bots 1:1.
    if (countAliveSnakes(this.state.snakes) >= ONLINE_ARENA_PLAYER_CAP) {
      this.displaceBots(1, '1:1 real join');
    }

    this.players.set(socketId, playerInfo);
    this.snakeToSocket.set(snake.id, socketId);
    this.playerCount = this.players.size;
    playerInfo.snakeId = snake.id;

    if (this.isHibernating) {
      this.resume();
    }

    // Scaling trigger: auto-spawn numbered sibling shard when population reaches threshold
    if (this.shouldScaleArena()) {
      checkAndSpawnSiblingShard(this.arenaId, this);
    }
  }

  removePlayer(socketId: string): ConnectedPlayer | undefined {
    const player = this.players.get(socketId);
    if (!player) return undefined;

    // Remove snake from state
    const snake = this.state.snakes.get(player.snakeId);
    if (snake) {
      snake.alive = false;
      this.state.snakes.delete(snake.id);
    }
    this.snakeToSocket.delete(player.snakeId);
    this.players.delete(socketId);
    this.playerCount = this.players.size;

    // If this was the reference player, pick another
    if (this.state.player === snake) {
      this.state.player = [...this.state.snakes.values()].find(s => s.isPlayer && s.alive) || null;
    }

    if (this.playerCount === 0) {
      this.hibernate();
    }

    return player;
  }

  // FIX O6: socket closed mid-game. Instead of deleting the snake instantly
  // (which made the reconnect-resume path almost unreachable — any clean
  // disconnect killed the run and re-charged the buy-in on auto-rejoin), keep
  // the snake alive for DISCONNECT_GRACE_MS. A reconnecting client resumes
  // via the duplicate-JOIN migration with score/chips intact; if the player
  // never returns, the grace sweep kills the snake through the NORMAL death
  // pipeline (corpse drops food, result reported) instead of a silent delete.
  markPlayerDisconnected(socketId: string): void {
    const player = this.players.get(socketId);
    if (!player) return;
    if (player.deadAt > 0) {
      // Spectator / already dead — nothing to preserve, clean up immediately
      this.removePlayer(socketId);
      return;
    }
    player.disconnectedAt = Date.now();
    // AFK drift safety: keep the snake moving straight but stop boost drain
    player.input.boost = false;
    console.log(`[Arena ${this.arenaId}] DISCONNECT GRACE started for ${player.name} (${DISCONNECT_GRACE_MS / 1000}s to reconnect)`);
  }

  // ─── Anti-Cheat: Statistical anomaly detection ───────────────────────
  // Runs every 5 seconds (300 ticks at 60Hz) per player.
  // Detects: impossible score acceleration, teleport, speed hacks.
  private runAntiCheat(): void {
    const now = Date.now();
    const CHECK_INTERVAL_MS = 5000;
    const MAX_SCORE_ACCEL_PER_SEC = 500; // reasonable max score gain rate
    const MAX_MOVE_SPEED = BOOST_SPEED * 1.5; // 50% tolerance above max speed

    for (const [socketId, player] of this.players) {
      if (now - player.lastPosCheckTime < CHECK_INTERVAL_MS) continue;

      const snake = this.state.snakes.get(player.snakeId);
      if (!snake || !snake.alive) continue;

      const dt = (now - player.lastPosCheckTime) / 1000;
      player.lastPosCheckTime = now;

      // Check 1: Score acceleration
      // Max possible food value per second ≈ 15 (eating large food constantly)
      // With kills, could be higher, so 500/s is generous
      const scoreGained = snake.score - player.scoreAtJoin;
      const scoreRate = scoreGained / Math.max(dt, 1);
      if (scoreRate > MAX_SCORE_ACCEL_PER_SEC && scoreGained > 100) {
        player.violations++;
        console.warn(`[AntiCheat] ${player.name}: Suspicious score rate ${scoreRate.toFixed(0)}/s (${player.violations} violations)`);
      }
      player.scoreAtJoin = snake.score; // Reset baseline

      // Check 2: Position/teleport detection
      const dx = snake.path.headX - player.lastPosCheckX;
      const dy = snake.path.headY - player.lastPosCheckY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      // FIX: MAX_MOVE_SPEED is px/tick, multiply by TICK_RATE to get px/sec
      const maxDist = MAX_MOVE_SPEED * TICK_RATE * dt;
      if (dist > maxDist * 1.2 && dist > 100) {
        // 20% tolerance for accumulated error
        player.violations++;
        console.warn(`[AntiCheat] ${player.name}: Moved ${dist.toFixed(0)}px in ${dt.toFixed(1)}s (max: ${(maxDist * 1.2).toFixed(0)}px) (${player.violations} violations)`);
      }
      player.lastPosCheckX = snake.path.headX;
      player.lastPosCheckY = snake.path.headY;

      // Check 3: Auto-kick on 10+ violations
      if (player.violations >= 10) {
        console.warn(`[AntiCheat] KICKING ${player.name} — ${player.violations} violations`);
        try { player.socket.emit('error', { message: 'Kicked: suspicious activity detected' }); } catch {}
        try { player.socket.disconnect(); } catch {}
        this.removePlayer(socketId);
      }
    }
  }

  // ─── ISSUE-3: explicit death log ───
  // Every snapshot carries the deaths the connection has not seen yet (ids
  // already in its string table), so the client deletes the corpse the SAME
  // frame the corpse food ships instead of holding it frozen for the 600ms
  // vanish grace ON TOP of the food (that overlay was the perceived ~1s
  // death-to-food conversion delay the owner reported).
  private _deathLog: Array<{ seq: number; id: string }> = [];
  private _deathSeq = 0;
  private _deadIdsScratch: string[] = [];

  /** Deaths this connection has not received yet (ids filtered to snakes the
   *  connection's string table already knows — far-away corpses the client
   *  never saw are skipped; zero string-table growth). Returns undefined when
   *  there is nothing to send (the common tick). */
  private collectDeathsFor(player: ConnectedPlayer): string[] | undefined {
    if (player.lastDeathSeq === undefined) {
      // First snapshot of this connection — never replay old deaths.
      player.lastDeathSeq = this._deathSeq;
      return undefined;
    }
    if (this._deathLog.length === 0 || this._deathLog[this._deathLog.length - 1]!.seq <= player.lastDeathSeq) {
      return undefined;
    }
    const table = player.socket.stringTable;
    const out: string[] = [];
    for (let i = 0; i < this._deathLog.length; i++) {
      const d = this._deathLog[i]!;
      if (d.seq <= player.lastDeathSeq) continue;
      if (!table.has(d.id)) continue; // client never saw this snake
      out.push(d.id);
    }
    if (out.length === 0) {
      // everything new was filtered (far deaths) — advance the cursor anyway
      player.lastDeathSeq = this._deathSeq;
      return undefined;
    }
    player.lastDeathSeq = this._deathSeq;
    return out;
  }

  private tick(): void {
    const state = this.state;
    const ac = this.arenaConfig;
    state.tickCount++;
    const now = performance.now();
    const foodIdRef = { value: state.nextFoodId };

    // ISSUE-3: per-tick death id collection (both death sites append).
    this._deadIdsScratch.length = 0;

    // ── Pulsing boundary: 30s shrink, 30s grow ──
    const PULSE_CYCLE_TICKS = 60 * TICK_RATE;
    const PULSE_AMPLITUDE = 0.08;
    const phase = (state.tickCount % PULSE_CYCLE_TICKS) / PULSE_CYCLE_TICKS;
    const pulseOffset = PULSE_AMPLITUDE * 0.5 * (1 - Math.cos(phase * 2 * Math.PI));
    const boundaryRadius = ac.mapHalf * (1 - pulseOffset);
    state.boundaryRadius = boundaryRadius;

    const moveCtx: MoveContext = {
      foods: state.foods,
      nextFoodId: foodIdRef,
      mapHalf: ac.mapHalf,
      boundaryRadius,
      foodHash: this.foodHash,
      foodVisHash: this.foodVisHash,
      foodById: this._cachedFoodById,
      foodValueCache: this.foodValueCache,
    };

    // ── PER-PLAYER STALKER SWEEP (owner 2026-12-03) ──
    // Exactly ONE bot per real player is dedicated to approaching that
    // player (within ~1s of spawn — the owner budget is 15s). Must run
    // BEFORE the freeze precompute below so newly assigned stalkers are
    // wake-exempt from this same tick (getBotIsHunter exempts them).
    if (state.tickCount % 20 === 0) {
      updatePlayerStalkers(state);
    }

    // ── Step 0: Precompute freeze anchors & O(1) bot freeze metrics ──
    // G1 (Tier-2): freeze anchors — every alive real player. Bots beyond
    // BOT_FREEZE_DIST of ALL of them are frozen (no movement, no eating).
    // Precomputing once per tick eliminates millions of duplicate distance loops.
    const freezeAnchors = collectFreezeAnchors(state.snakes);
    const nowWall = Date.now();
    for (const [, p] of this.players) {
      if (p.deadAt === 0) continue;
      if (nowWall - p.deadAt > DEATH_SCREEN_DELAY + 4000) continue; // grace past disconnect
      if (!Number.isFinite(p.spectatorHx) || !Number.isFinite(p.spectatorHy)) continue;
      freezeAnchors.push({ x: p.spectatorHx, y: p.spectatorHy });
    }
    const freezeBoundarySq = boundaryRadius * boundaryRadius;
    const hasAnchors = freezeAnchors.length > 0;
    if (hasAnchors && freezeAnchors.length > 16) {
      this._anchorGrid.build(freezeAnchors);
    }
    const tempAnchorOut = { x: 0, y: 0 };
    for (const [id, snake] of state.snakes) {
      if (!snake.isBot || !snake.alive) continue;
      const isHunter = getBotIsHunter(id);
      let distSq = Infinity;
      let ax = NaN, ay = NaN;
      if (hasAnchors) {
        if (freezeAnchors.length <= 16) {
          distSq = nearestAnchor(freezeAnchors, snake.path.headX, snake.path.headY, tempAnchorOut);
          ax = tempAnchorOut.x; ay = tempAnchorOut.y;
        } else {
          distSq = this._anchorGrid.findNearest(snake.path.headX, snake.path.headY, tempAnchorOut);
          if (Number.isFinite(distSq)) {
            ax = tempAnchorOut.x; ay = tempAnchorOut.y;
          } else if (isHunter) {
            // Hunters need true nearest player anywhere on map
            distSq = nearestAnchor(freezeAnchors, snake.path.headX, snake.path.headY, tempAnchorOut);
            ax = tempAnchorOut.x; ay = tempAnchorOut.y;
          }
        }
      }
      const isFrozen = !isHunter && !botWalkInActive(id) && isFreezeDistSq(distSq);
      (snake as any).isFrozen = isFrozen;
      (snake as any)._anchorDistSq = distSq;
      (snake as any)._anchorX = ax;
      (snake as any)._anchorY = ay;
    }

    // 1. Update bot AI (throttled)
    // V3 BOT BRAIN: also pass this.bodyHash (built during LAST tick's
    // checkCollisions — every body segment near every player) so bot survival
    // probes see real killer geometry (coiled bodies with far-away heads were
    // invisible to the old head-hash scan — bots kept ramming into coils).
    const tBotAI_start = performance.now();
    if (state.tickCount % ac.aiTickThrottle === 0) {
      updateAllBotAI(state, this.foodHash, this.bodyHash);
    }
    // V5 BOT BRAIN: EVERY-TICK emergency survival — reflex layer between the
    // throttled full-AI decisions. At 20Hz with aiTickThrottle 2-6 a bot
    // crosses 10-90px of unsampled space between AI ticks and can face-plant
    // into heads/bodies it never saw. Pure reflex: head repulsion + intercept
    // prediction + body probe + lateral body guard + immediate boost cut.
    //
    // PERF FIX (2026-12-09, 500-bot lag): the reflex layer ran on ALL bots
    // EVERY tick (500 bots × ~20 hash queries/tick = ~10k spatial-hash queries
    // per tick = ~200k/sec). Each query also rebuilds _aiHeadHash from scratch
    // (buildAIHeadHash is called inside). Throttle to every 2nd tick — bots
    // already stagger their reflex fire internally (id-parity bit), so a
    // per-tick parity gate here halves the cost with ZERO behavior change for
    // any single bot (it still fires on its own id-parity slot, just every
    // 100ms instead of every 50ms — well within the 150-250ms reaction window
    // the reflexes were tuned for). In-flight panic escapes (panicTicks>0)
    // still continue every tick via the internal check.
    if (state.tickCount % 2 === 0) {
      updateBotEmergencySurvival(state, this.bodyHash, freezeAnchors);
    }
    const durBotAI = performance.now() - tBotAI_start;

    // 2. Spawn bots on first tick
    if (state.tickCount === 1) {
      const botTotal = this.botMix.predator + this.botMix.coiler + this.botMix.baiter + this.botMix.interceptor + this.botMix.grazer + this.botMix.trapper + this.botMix.ranked;
      console.log(`[Arena ${this.arenaId}] Bot mix: ${JSON.stringify(this.botMix)} (total: ${botTotal}), mapHalf: ${ac.mapHalf}`);
      spawnBots(state, this.botMix as any, createBotSnakeFactory);
      console.log(`[Arena ${this.arenaId}] Spawned ${state.snakes.size - this.playerCount} bots`);
    }

    // 3. Move all snakes
    const boundaryDead: string[] = [];

    // Move connected players (skip spectators)
    const tPlayer_start = performance.now();
    for (const [socketId, player] of this.players) {
      if (player.deadAt > 0) continue; // spectator — no movement
      const snake = state.snakes.get(player.snakeId);
      if (!snake || !snake.alive) continue;
      const hitWall = moveSnake(snake, player.input.angle, player.input.boost, now, moveCtx);
      // Save head position for potential spectator mode
      player.spectatorHx = snake.path.headX;
      player.spectatorHy = snake.path.headY;
      // FIX E2-v2: sample the snake's ACTUAL heading each tick for extraction
      // steady-course validation (3s window at 20Hz = 60 pairs = 120 entries).
      // Keep up to 6s (240 entries) in circular buffer.
      player.extractSamples.push(snake.angle, player.input.boost ? 1 : 0);
      if (player.extractSamples.length > 240) {
        player.extractSamples.splice(0, player.extractSamples.length - 240);
      }
      if (hitWall) boundaryDead.push(snake.id);
    }
    const durPlayerMove = performance.now() - tPlayer_start;

    // Move bots
    const tBotMove_start = performance.now();
    for (const [id, snake] of state.snakes) {
      if (!snake.isBot || !snake.alive) continue;
      // G1: frozen — skip movement entirely in O(1); boundary can still swallow them
      if ((snake as any).isFrozen) {
        const fhx = snake.path.headX;
        const fhy = snake.path.headY;
        if (fhx * fhx + fhy * fhy >= freezeBoundarySq) boundaryDead.push(id);
        continue;
      }
      const botBoost = getBotBoost(id);
      const hitWall = moveSnake(snake, snake.targetAngle, botBoost, now, moveCtx);
      if (hitWall) boundaryDead.push(id);
    }
    const durBotMove = performance.now() - tBotMove_start;

    // 3b. Register boost-drop food in lookup maps (already inserted into hash by moveSnake)
    // (boost drops append to state.foods via ctx.foods reference — they're already in the hash)
    // We need to register them in the lookup maps for the food eating system.
    // Only process newly added food since last tick.
    // Track via nextFoodId changes
    const boostFoodStart = this._lastFoodLen ?? 0;
    if (state.foods.length > boostFoodStart) {
      for (let i = boostFoodStart; i < state.foods.length; i++) {
        const f = state.foods[i];
        if (!this._cachedFoodById.has(f.id)) {
          this._cachedFoodById.set(f.id, f);
          this.foodValueCache.set(f.id, f.value);
        }
      }
    }
    this._lastFoodLen = state.foods.length;

    // 4. Kill boundary-hit snakes (no food drop for boundary deaths)
    const playersToKill: { snakeId: string; socketId: string; reason: string; killerId?: string; killerTag?: string; killerIsBot?: boolean }[] = [];
    for (const deadId of boundaryDead) {
      const deadSnake = state.snakes.get(deadId);
      if (deadSnake && deadSnake.alive) {
        deadSnake.alive = false;
        this._deadIdsScratch.push(deadId); // ISSUE-3: explicit death entry
        if (deadSnake.isBot) {
          removeBot(deadId);
          state.snakes.delete(deadId);
        } else {
          const socketId = this.snakeToSocket.get(deadId);
          if (socketId) {
            playersToKill.push({ snakeId: deadId, socketId, reason: 'boundary' });
          }
        }
      }
    }

    // 5. Check food eating — INCREMENTAL: no hash rebuild, eaten food removed individually
    const tFoodEat_start = performance.now();
    const eatenIds = checkFoodEating(
      state.snakes.values(), state.foods,
      this.foodHash, this.foodValueCache, now, this._cachedFoodById,
      freezeAnchors, this.foodVisHash, this._eatLogScratch,
      state.tickCount, // PERF: pass tickCount so bots eat at 10Hz
    );
    // INCREMENTAL: Remove eaten food from hash + lookup + compact array
    if (eatenIds.size > 0) {
      let writeIdx = 0;
      for (let i = 0; i < state.foods.length; i++) {
        const f = state.foods[i];
        if (eatenIds.has(f.id)) {
          foodHashRemove(this.foodHash, f, this.foodVisHash); // remove from incremental hashes
          this._cachedFoodById.delete(f.id);
          this.foodValueCache.delete(f.id);
        } else {
          if (writeIdx !== i) state.foods[writeIdx] = f;
          writeIdx++;
        }
      }
      state.foods.length = writeIdx;
    }

    // Task 35 Fix 2: same-tick replacement of eaten orbs AT the eaten location
    // (1:1 for players, 25% for bots) — the freshly cleared patch refills
    // before the next snapshot goes out.
    if (this._eatLogScratch.length > 0) {
      processFoodReplacements(
        this._eatLogScratch, state.foods, ac, foodIdRef,
        this.foodHash, this.foodVisHash, this._cachedFoodById, this.foodValueCache,
      );
    }

    // 5b. Star collection (players only — bots cannot collect stars)
    // Use Set-based dedup: collect all IDs first, then filter once.
    // This guarantees no star is shared between two players.
    const _collectedStarIds = new Set<number>();
    for (const [, player] of this.players) {
      if (player.deadAt > 0) continue; // spectator
      const snake = state.snakes.get(player.snakeId);
      if (!snake || !snake.alive) continue;

      const hx = snake.path.headX;
      const hy = snake.path.headY;
      // Touch-based collection: snake body radius + star visual radius (5px).
      // Was a fixed 40px magnet (STAR_COLLECT_RADIUS) — stars were collected
      // from far away without touching. Now only on actual physical contact.
      const collectRSq = (snake.bodyRadius + 5) * (snake.bodyRadius + 5);
      for (let i = 0; i < state.stars.length; i++) {
        const star = state.stars[i];
        if (_collectedStarIds.has(star.id)) continue;
        const dx = star.x - hx;
        const dy = star.y - hy;
        if (dx * dx + dy * dy < collectRSq) {
          // Collect!
          snake.carriedChips += star.value;
          player.carriedChips = snake.carriedChips;
          _collectedStarIds.add(star.id);
        }
      }
    }
    // Remove collected stars in one pass; also expire stale stars every second
    // (FIX O12: uncollected death-stars accumulated FOREVER on long-running
    // servers — every snapshot's star scan and memory grew unbounded)
    const STAR_MAX_AGE_MS = 900_000; // 15 minutes to travel to a dropped star
    if (_collectedStarIds.size > 0 || state.tickCount % 60 === 0) {
      const nowMs = Date.now();
      let writeIdx = 0;
      for (let i = 0; i < state.stars.length; i++) {
        const s = state.stars[i];
        if (_collectedStarIds.has(s.id)) continue;
        if (nowMs - s.spawnTime > STAR_MAX_AGE_MS) continue;
        state.stars[writeIdx++] = s;
      }
      state.stars.length = writeIdx;
    }

    // DISCONNECT GRACE REMOVED: disconnected snakes keep moving on their
    // last trajectory until they collide with something (wall, snake, etc).
    // The player can reconnect at any time + resume control.
    // If the snake dies while disconnected, the death is processed normally
    // (handlePlayerDeath) and the player will see the elimination screen on reconnect.
    // Arena cleanup for fully-empty arenas is handled by handleClose + the
    // existing emptyArena timeout in markPlayerDisconnected.
    const durFoodEat = performance.now() - tFoodEat_start;

    // 6. Food management (incremental: new food inserted into hash immediately)
    const tFoodMaint_start = performance.now();
    const arenaOffset = this._arenaHashOffset;
    if ((state.tickCount + arenaOffset) % ac.playerFoodInterval === 0) {
      const prevLen = state.foods.length;
      maintainFoodAroundPlayer(state.snakes, state.foods, ac, foodIdRef, this.foodHash, this.foodVisHash);
      // Register newly spawned food in the lookup maps
      for (let i = prevLen; i < state.foods.length; i++) {
        const f = state.foods[i];
        this._cachedFoodById.set(f.id, f);
        this.foodValueCache.set(f.id, f.value);
      }
    }
    if ((state.tickCount + arenaOffset) % ac.mapFoodInterval === 0) {
      maintainMapFood(state.foods, ac, foodIdRef, this.foodHash, this.foodVisHash, this._cachedFoodById, this.foodValueCache);
    }
    const durFoodMaint = performance.now() - tFoodMaint_start;

    // FIX E (approved instrumentation): 5s food-supply telemetry — proves the
    // respawn equilibrium live (total food, hungry cells, spawn throughput).
    if (state.tickCount % 300 === 0) {
      console.log(`[Arena ${this.arenaId}] FOODSTAT total=${state.foods.length} hungryCells=${_statHungryCells} sweep5s=${_statSweepSpawned} pump5s=${_statPumpSpawned} replaced5s=${_statReplacedSpawned}`);
      // Task 38 Phase 1: population telemetry — proves 1:1 eviction and the
      // derived bot target live (aliveReal slots displace bots 1:1, total
      // stays pinned at ONLINE_ARENA_PLAYER_CAP).
      {
        let popReal = 0;
        let popBots = 0;
        for (const [, s] of state.snakes) {
          if (!s.alive) continue;
          if (s.isPlayer) popReal++;
          else if (s.isBot) popBots++;
        }
        const popTarget = Math.max(0, Math.min(this._botMixTotal, ONLINE_ARENA_PLAYER_CAP - popReal));
        console.log(`[Arena ${this.arenaId}] POPSTAT snakes=${state.snakes.size} aliveReal=${popReal} aliveBots=${popBots} botTarget=${popTarget} evicted=${this._evictedBots} rejected=${this._rejectedJoins}`);
      }
      _statSweepSpawned = 0;
      _statPumpSpawned = 0;
      _statReplacedSpawned = 0;
    }

    // 7. Check collisions — pass player position for viewport culling (same as offline)
    // Without this, the full configured bot population's body segments go into the hash (~50K inserts)
    // and ALL bot-vs-bot pairs are checked, starving the game loop.
    const tColl_start = performance.now();
    let playerHx: number | undefined;
    let playerHy: number | undefined;
    for (const [, player] of this.players) {
      const ps = state.snakes.get(player.snakeId);
      if (ps && ps.alive) { playerHx = ps.path.headX; playerHy = ps.path.headY; break; }
    }
    const collisionResult = checkCollisions(
      state.snakes, this.bodyHash, this.headHash, now,
      playerHx, playerHy,
      freezeAnchors, // T3: nearest-of-all-players culling (multiplayer-safe)
      this._h2bStreaks, // PHANTOM-DEATH FIX RC4: 2-tick persistence gate
    );

    // 8. Process collision deaths — drop food for collision kills
    let deathCount = 0;
    const deathFoodStartIdx = state.foods.length; // track where death food starts
    for (const deadId of collisionResult.deadIds) {
      const deadSnake = state.snakes.get(deadId);
      if (!deadSnake) continue;

      killSnake(deadSnake, foodIdRef, state.foods, ac, this.foodHash, this.foodVisHash);
      this._deadIdsScratch.push(deadId); // ISSUE-3: explicit death entry
      deathCount++;

      if (deadSnake.isBot) {
        // Credit player kills against bots so in-match kill counter and kill SFX trigger
        const killEvent = collisionResult.killEvents.find(e => e.victimId === deadId);
        if (killEvent) {
          const killerSocketId = this.snakeToSocket.get(killEvent.killerId);
          if (killerSocketId) {
            const killerPlayer = this.players.get(killerSocketId);
            if (killerPlayer) {
              killerPlayer.kills++;
            }
          }
        }
        removeBot(deadId);
        state.snakes.delete(deadId);
      } else {
        // Check if already marked for boundary death
        if (!playersToKill.find(p => p.snakeId === deadId)) {
          const socketId = this.snakeToSocket.get(deadId);
          if (socketId) {
            // Find killer info from kill events
            const killEvent = collisionResult.killEvents.find(e => e.victimId === deadId);
            // Look up killer's snakeId (E6: exact highlight match), userTag and isBot status
            let killerId: string | undefined;
            let killerTag: string | undefined;
            let killerIsBot: boolean | undefined;
            if (killEvent) {
              killerId = killEvent.killerId;
              const killerSnake = state.snakes.get(killEvent.killerId);
              if (killerSnake) {
                killerIsBot = killerSnake.isBot;
                if (!killerSnake.isBot) {
                  const killerSocketId = this.snakeToSocket.get(killEvent.killerId);
                  if (killerSocketId) {
                    const killerPlayer = this.players.get(killerSocketId);
                    if (killerPlayer) {
                      killerTag = killerPlayer.userTag;
                      // KILLS POLICY (user directive): real-player-vs-real-player
                      // kill — this is the ONLY kill that counts toward stats.
                      killerPlayer.kills++;
                    }
                  }
                }
              }
            }
            playersToKill.push({
              snakeId: deadId,
              socketId,
              reason: killEvent ? `killed by ${killEvent.killerName}` : 'collision',
              killerId,
              killerTag,
              killerIsBot,
            });
          }
        }
      }
    }

    // 8b. Register death food in lookup maps (already inserted into hash by killSnake)
    if (deathCount > 0) {
      for (let i = deathFoodStartIdx; i < state.foods.length; i++) {
        const f = state.foods[i];
        this._cachedFoodById.set(f.id, f);
        this.foodValueCache.set(f.id, f.value);
      }
    }

    // 9. Respawn dead bots — Task 38 Phase 1: toward a DERIVED target of
    // (ONLINE_ARENA_PLAYER_CAP − alive real players), so bots displaced by
    // real joins stay gone while the slots are held, and refill gradually
    // (60s respawn queue) as real players die/leave. Clamped to the botMix
    // total. The ONLINE_ARENA_PLAYER_CAP check stays as a hard backstop.
    {
      let aliveRealNow = 0;
      let aliveBotsNow = 0;
      for (const [, s] of state.snakes) {
        if (!s.alive) continue;
        if (s.isPlayer) aliveRealNow++;
        else if (s.isBot) aliveBotsNow++;
      }
      const effectiveBotTarget = Math.max(0, Math.min(this._botMixTotal, ONLINE_ARENA_PLAYER_CAP - aliveRealNow));
      if (aliveBotsNow > effectiveBotTarget) {
        // Fresh-arena race: the tick-1 initial bot seed filled to botMix
        // total AFTER an early real join already claimed a slot — trim the
        // excess so aliveReal + aliveBots stays pinned at the cap.
        this.displaceBots(aliveBotsNow - effectiveBotTarget, 'population trim');
      } else if (state.snakes.size < ONLINE_ARENA_PLAYER_CAP && aliveBotsNow < effectiveBotTarget) {
        for (let r = 0; r < ac.respawnPerTick; r++) {
          respawnDeadBots(state, this.botMix as any, createBotSnakeFactory, effectiveBotTarget);
        }
      }
    }

    state.nextFoodId = foodIdRef.value;

    // 10. Handle player deaths — emit events, call API, enter spectator mode
    for (const toKill of playersToKill) {
      this.handlePlayerDeath(toKill.snakeId, toKill.socketId, toKill.reason, toKill.killerTag, toKill.killerIsBot, toKill.killerId);
    }
    const durCollisions = performance.now() - tColl_start;

    // ISSUE-3: commit this tick's deaths to the log (before the broadcast —
    // same-tick deaths ship with the same-tick snapshot). Log is pruned to a
    // bounded window; connections advance their own seq cursor per snapshot.
    if (this._deadIdsScratch.length > 0) {
      for (const id of this._deadIdsScratch) {
        this._deathLog.push({ seq: ++this._deathSeq, id });
      }
      if (this._deathLog.length > 240) {
        this._deathLog.splice(0, this._deathLog.length - 240);
      }
    }

    // Auto-scale snapshot mode based on player count
    this.autoScaleSnapshotMode();

    // 11. Broadcast snapshots every N ticks (full or head-only mode)
    // #3: Adaptive — also send an early snapshot if any snake is turning hard
    // (smoother client interpolation during curves, no extra bandwidth when straight)
    const tSnap_start = performance.now();
    const isRegularSnap = state.tickCount % SNAPSHOT_INTERVAL === 0;
    const isEarlySnap = !isRegularSnap && !this._earlySnapSent && this._anySnakeTurningHard(state);
    if (isRegularSnap) this._earlySnapSent = false;
    if (isEarlySnap) this._earlySnapSent = true;
    if (isRegularSnap || isEarlySnap) {
      if (this.snapshotMode === 'head-only') {
        this.broadcastHeadOnlySnapshots();
      } else {
        this.broadcastSnapshots();
      }
    }
    const durSnapshots = performance.now() - tSnap_start;

    // 12. Anti-cheat check every 5 seconds
    if (state.tickCount % (5 * TICK_RATE) === 0) {
      this.runAntiCheat();
    }

    // 13. Phase 1 Optimization: server-authoritative global leaderboard staggered to tickCount % 60 === 30
    if (state.tickCount % 60 === 30) {
      this.sendLeaderboards();
    }

    const totalMs = performance.now() - now;
    this.lastTickDurationMs = totalMs;
    this._recentTickDurations.push(totalMs);
    if (this._recentTickDurations.length > 200) {
      this._recentTickDurations.shift();
    }
    this._recentBreakdowns.push({
      botAI: durBotAI,
      botMove: durBotMove,
      playerMove: durPlayerMove,
      foodEat: durFoodEat,
      collisions: durCollisions,
      foodMaint: durFoodMaint,
      snapshots: durSnapshots,
    });
    if (this._recentBreakdowns.length > 200) {
      this._recentBreakdowns.shift();
    }
    if (totalMs > 15 && state.tickCount % TICK_RATE === 0) {
      console.log(`[Arena ${this.arenaId}] Tick #${state.tickCount} took ${totalMs.toFixed(1)}ms (snakes: ${state.snakes.size}, players: ${this.playerCount})`);
    }
  }

  /**
   * FIX O8 / Phase 1: compute global top-10 (score + chips) and per-player self rank.
   * Pre-encodes the shared binary packet bundle once to eliminate lockstep sorting spikes.
   *
   * P0-GAMESERVER Part 5 (AUDIT-BOT-PLAYER-COEXIST Finding 6): bots spawn
   * at 8K-50K score (see bot-ai spawnBots). With the prior logic the entire
   * top-10 was bots whenever bots were alive, which is always — the
   * leaderboard was unfair to real players AND uninteresting (no human
   * ever appeared in it). Fix: when ≥1 real player is alive, EXCLUDE bots
   * from the top-10 sent to clients (show only real players). When ZERO
   * real players are alive (lobby/demo state with only bots), keep bots
   * in the list so the leaderboard isn't empty.
   */
  private sendLeaderboards(): void {
    const alive: Snake[] = [];
    let aliveRealPlayers = 0;
    for (const [, s] of this.state.snakes) {
      if (!s.alive) continue;
      alive.push(s);
      if (s.isPlayer) aliveRealPlayers++;
    }
    if (alive.length === 0) return;
    const totalAlive = alive.length;

    // P0-GAMESERVER Part 5: when ≥1 real player is alive, filter bots out
    // of the leaderboard pool so they can't dominate the top-10. When 0
    // real players are alive (empty arena, only bots — lobby/demo view),
    // use the full list (bots included) so the leaderboard isn't blank.
    const pool = aliveRealPlayers > 0
      ? alive.filter(s => s.isPlayer)
      : alive;
    // Edge case: aliveRealPlayers > 0 but pool ended up empty (e.g. all
    // "isPlayer" snakes died between the count and the filter — shouldn't
    // happen but be defensive) → fall back to the full alive list so the
    // leaderboard still renders.
    const poolForRank = pool.length > 0 ? pool : alive;

    const byScore = [...poolForRank].sort((a, b) => b.score - a.score).slice(0, 10);
    const byChips = [...poolForRank].sort((a, b) => b.carriedChips - a.carriedChips).slice(0, 10);

    // Pre-build score and chips entries ONCE (avoid per-player allocation)
    const scoreEntries = byScore.map(s => ({
      id: s.id,
      name: s.name,
      score: Math.floor(s.score),
      chips: Math.floor(s.carriedChips),
      isBot: s.isBot,
    }));
    const chipsEntries = byChips.map(s => ({
      id: s.id,
      name: s.name,
      score: Math.floor(s.score),
      chips: Math.floor(s.carriedChips),
      isBot: s.isBot,
    }));

    // AUDIT FIX 2026-09-14 #6: precompute self-rank into a Map (was per-player
    // findIndex → O(N²) at 970 players = 1.88M ops/sec → now O(N) build + O(1) lookup)
    const scoreRankMap = new Map<string, number>();
    const chipsRankMap = new Map<string, number>();
    for (let i = 0; i < byScore.length; i++) scoreRankMap.set(byScore[i].id, i + 1);
    for (let i = 0; i < byChips.length; i++) chipsRankMap.set(byChips[i].id, i + 1);

    // Phase 1: Pre-encode the global binary packet bundle once per room
    const preEncodedBundle = preEncodeLeaderboardBundle(scoreEntries, chipsEntries, totalAlive);

    for (const [socketId, player] of this.players) {
      if (player.disconnectedAt > 0) continue;
      const selfSnake = this.state.snakes.get(player.snakeId);
      let selfRankScore = 0;
      let selfRankChips = 0;
      if (selfSnake && selfSnake.alive) {
        // O(1) Map lookup instead of O(N) findIndex
        selfRankScore = scoreRankMap.get(selfSnake.id) ?? Math.min(totalAlive, 11);
        selfRankChips = chipsRankMap.get(selfSnake.id) ?? Math.min(totalAlive, 11);
      }
      try {
        player.socket.sendLeaderboardPreEncoded(preEncodedBundle, selfRankScore, selfRankChips);
      } catch {}
    }
  }

  private handlePlayerDeath(snakeId: string, socketId: string, reason: string, killerTag?: string, killerIsBot?: boolean, killerId?: string): void {
    const player = this.players.get(socketId);
    const snake = this.state.snakes.get(snakeId);
    if (!player || !snake) {
      console.log(`[Arena ${this.arenaId}] handlePlayerDeath: missing player=${!player} snake=${!snake} snakeId=${snakeId} socketId=${socketId}`);
      return;
    }

    const durationSeconds = Math.floor((Date.now() - player.joinTime) / 1000);
    const score = snake.score;
    const kills = player.kills;

    console.log(`[Arena ${this.arenaId}] DEATH ${player.name} score=${score} kills=${kills} player.cc=${player.carriedChips} snake.cc=${snake.carriedChips} reason=${reason}`);

    // Save spectator camera position (before snake is deleted)
    player.spectatorHx = snake.path.headX;
    player.spectatorHy = snake.path.headY;

    // Spawn star chips along dead snake's body trail (before snake is deleted)
    const chips = snake.carriedChips;
    if (chips > 0) {
      const starRadius = snake.bodyRadius;
      const baseValue = Math.floor(chips / STARS_PER_DEATH);
      const remainder = chips - baseValue * (STARS_PER_DEATH - 1);
      // Stars 1-9: baseValue each. Star 10: remainder (guarantees integer total)
      const now = Date.now();
      // T52 CORPSE-STAR FIX: sample along the VISUAL body arc
      // (cachedBodyLength × SEGMENT_SPACING px of real travel) instead of
      // buffer point indices — same root cause as the boost-drop/corpse fix
      // (see path-arc.ts): a snake that was boosting carries a stretched
      // buffer, so index sampling scattered stars beyond the visual tail.
      const starVisualArc = Math.max(1, snake.cachedBodyLength * SEGMENT_SPACING);
      const starArcPer = starVisualArc / (STARS_PER_DEATH - 1);
      for (let i = 0; i < STARS_PER_DEATH; i++) {
        // Sample position along body trail (head=0, tail=visual arc)
        const p = pathPointAtArc(snake.path, i * starArcPer);
        const star: StarOrb = {
          id: this.state.nextStarId++,
          x: p.x,
          y: p.y,
          value: i < STARS_PER_DEATH - 1 ? baseValue : remainder,
          radius: starRadius,
          spawnTime: now,
        };
        // Only push stars with value > 0 (e.g., 7 chips: 9 stars of 0 + 1 star of 7)
        if (star.value > 0) {
          this.state.stars.push(star);
        }
      }
    }

    // Enter spectator mode — keep in this.players so snapshots continue
    player.deadAt = Date.now();

    // Delete the dead snake from game state (but keep player connected)
    this.state.snakes.delete(snakeId);
    this.snakeToSocket.delete(snakeId);

    // If this was the reference player, pick another
    if (this.state.player === snake) {
      this.state.player = [...this.state.snakes.values()].find(s => s.isPlayer && s.alive) || null;
    }

    // Use buyIn as minimum chipsLost (carriedChips may be 0 in edge cases)
    const arenaBuyIn = getArenaById(this.arenaId)?.buyIn ?? 0;
    const chipsLost = Math.max(snake.carriedChips, player.carriedChips, arenaBuyIn);
    console.log(`[Arena ${this.arenaId}] EMIT matchEnd to ${player.name} chipsLost=${chipsLost} (snake.cc=${snake.carriedChips} player.cc=${player.carriedChips} buyIn=${arenaBuyIn})`);

    // Emit killed event + matchEnd to client. If player is DISCONNECTED,
    // store the death details so they can be delivered on reconnect.
    const killerMatch = reason.match(/^killed by (.+)$/);
    const killerNameStr = killerMatch ? killerMatch[1] : null;
    const deathDetails = {
      score, kills, durationSeconds, reason,
      killerTag: killerTag || null,
      killerIsBot: killerIsBot ?? true,
      chipsLost,
      killerName: killerNameStr,
    };
    if (player.disconnectedAt > 0) {
      // Player is disconnected — store details for delivery on reconnect
      player.storedDeathDetails = deathDetails;
      console.log(`[Arena ${this.arenaId}] STORED death for disconnected ${player.name} (score=${score})`);
    } else {
      // Player is connected — emit immediately
      try {
        if (killerMatch) {
          player.socket.emit('killed', {
            killerName: killerMatch[1],
            killerId: killerId || null,
            killerTag: killerTag || null,
            killerIsBot: killerIsBot ?? true,
          });
        }
        player.socket.emit('matchEnd', {
          outcome: 'death',
          score, kills, durationSeconds, reason,
          killerTag: killerTag || null,
          killerIsBot: killerIsBot ?? true,
          chipsLost,
        });
      } catch {}
    }

    // Report result to main server (fire and forget)
    // FIX KILL-1: forward killer identity (tag + bot flag + display name) to
    // the main server so MatchHistory rows carry who killed the player.
    // killerName is parsed from the same "killed by X" reason the killed-event
    // emitter uses — single source of truth.
    const killerNameFromReason = reason.match(/^killed by (.+)$/);
    releaseMatchSession(player, socketId);

    this.reportMatchResult(
      player, 'death', chipsLost, kills, durationSeconds, score,
      undefined, killerTag, killerIsBot, killerNameFromReason?.[1],
    ).catch(err => console.error(`[Arena ${this.arenaId}] Failed to report match result:`, err));

    // Schedule disconnect AFTER death screen period
    // During this time, the player stays in this.players as a spectator,
    // receiving snapshots so they can see death food + elimination effects.
    // FIX: If player is DISCONNECTED, do NOT remove them — keep them in the
    // arena with storedDeathDetails until they reconnect. The JOIN handler
    // will deliver the death notification + then remove them.
    if (player.disconnectedAt === 0) {
      try {
        setTimeout(() => {
          this.removePlayer(socketId);
          try { player.socket.disconnect(); } catch {}
        }, DEATH_SCREEN_DELAY);
      } catch {}
    }
  }

  // ── Extraction Handler ─────────────────────────────────────────────────
  // Called when a client completes the 3-second extraction ring.
  // Validates, calculates commission, credits chips, and emits matchEnd.
  handlePlayerExtraction(socketId: string): void {
    const player = this.players.get(socketId);
    if (!player) return;
    if (player.deadAt > 0) return; // already dead/spectating

    const snake = this.state.snakes.get(player.snakeId);
    if (!snake || !snake.alive) return;

    // ── FIX E2-v2: server-side extraction validation ──
    // OP.EXTRACT is no longer fully client-trusted: a modified client could
    // send the 1-byte packet mid-chase and bank chips instantly.
    // The client ring (extraction.ts) requires holding E for 3s while keeping
    // the TARGET ANGLE steady (±0.05 rad) — the snake keeps MOVING in a straight
    // line. The previous server check demanded physical stationarity (all head
    // positions within 50px), which is impossible for a moving snake — a live
    // snake is always ≥3px/tick, so the 2s-old samples were already ~540px away
    // and EVERY extraction failed (CRITICAL audit fix).
    // Server mirror of the client rule: sample (targetAngle, boost) each tick;
    // a valid extract = full 3s window with zero boosted ticks and every angle
    // within tolerance of the window's first angle (steady-course vulnerability
    // window preserved server-side).
    const durationSeconds0 = Math.floor((Date.now() - player.joinTime) / 1000);
    if (durationSeconds0 < 3) {
      try { player.socket.emit('extractFailed', { reason: 'Stay in the arena a bit longer before extracting.' }); } catch {}
      return;
    }
    const samples = player.extractSamples; // [angle, boost] pairs at 20Hz (2 entries per tick)
    // Server validation for 3-second hold:
    // Server ticks at TICK_RATE (20Hz). Each tick pushes [angle, boost] (2 entries).
    // 3 seconds = 3 * TICK_RATE = 60 ticks = 120 entries.
    // Client ring completes in 3.0s. Allowing slight network / frame-time latency margin:
    // inspect the last 54 ticks (~2.7s = 108 entries).
    const HOLD_TICKS = Math.min(54, Math.floor(samples.length / 2));
    const HOLD_ENTRIES = HOLD_TICKS * 2;
    if (HOLD_TICKS < 40) {
      // Need at least ~2.0s of samples
      try { player.socket.emit('extractFailed', { reason: 'Hold your course steady for 3 seconds to extract.' }); } catch {}
      return;
    }
    const start = samples.length - HOLD_ENTRIES;
    const finalAngle = samples[samples.length - 2];
    const EXTRACT_ANGLE_TOLERANCE = 0.35; // ~20 degrees (allows normal mouse/touch hand tremor while catching intentional turns/dodges)
    for (let i = start; i < samples.length; i += 2) {
      if (samples[i + 1] !== 0) {
        console.log(`[Arena ${this.arenaId}] EXTRACT REJECTED ${player.name}: boosted during hold window`);
        try { player.socket.emit('extractFailed', { reason: 'You cannot boost while extracting.' }); } catch {}
        return;
      }
      const d = Math.abs(samples[i] - finalAngle);
      const wrapped = Math.min(d, Math.PI * 2 - d);
      if (wrapped > EXTRACT_ANGLE_TOLERANCE) {
        console.log(`[Arena ${this.arenaId}] EXTRACT REJECTED ${player.name}: steered during hold window (wrapped=${wrapped.toFixed(3)} > ${EXTRACT_ANGLE_TOLERANCE})`);
        try { player.socket.emit('extractFailed', { reason: 'Hold your course steady for 3 seconds to extract.' }); } catch {}
        return;
      }
    }

    const collectedChips = Math.max(player.carriedChips, snake.carriedChips);

    // Player always extracts at least their buy-in (arena entry fee)
    const arenaBuyIn = getArenaById(this.arenaId)?.buyIn ?? 0;
    const effectiveChips = Math.max(collectedChips, arenaBuyIn);

    const durationSeconds = Math.floor((Date.now() - player.joinTime) / 1000);
    const score = snake.score;
    const kills = player.kills;

    // Commission: 20% if ≥4 real players; 0% below that (small/solo arenas
    // extract commission-free by design). Reduced 35%→20% per owner request.
    const realPlayerCount = this.playerCount;
    const commissionRate = realPlayerCount >= 4 ? 0.20 : 0;
    const commission = Math.floor(effectiveChips * commissionRate);
    const bankedAmount = effectiveChips - commission;

    console.log(`[Arena ${this.arenaId}] EXTRACT ${player.name} collected=${collectedChips} buyIn=${arenaBuyIn} effective=${effectiveChips} commission=${commission} (${commissionRate * 100}%) banked=${bankedAmount} players=${realPlayerCount} score=${score} kills=${kills}`);

    // Remove snake from arena (peaceful — no star chip drop)
    this.state.snakes.delete(player.snakeId);
    this.snakeToSocket.delete(player.snakeId);
    if (this.state.player === snake) {
      this.state.player = [...this.state.snakes.values()].find(s => s.isPlayer && s.alive) || null;
    }

    // Emit extraction success to client
    try {
      player.socket.emit('matchEnd', {
        outcome: 'extract',
        score,
        kills,
        durationSeconds,
        carriedChips: effectiveChips,
        commission,
        bankedAmount,
        chipsEarned: bankedAmount,
      });
    } catch {}

    // End the distributed single-session lock as soon as the match ends.
    releaseMatchSession(player, socketId);

    // Report result to main server
    this.reportMatchResult(player, 'extract', effectiveChips, kills, durationSeconds, score, bankedAmount)
      .catch(err => console.error(`[Arena ${this.arenaId}] Failed to report extract result:`, err));

    // Mark as dead (spectator) and schedule disconnect
    player.deadAt = Date.now();
    player.spectatorHx = snake.path.headX;
    player.spectatorHy = snake.path.headY;

    try {
      setTimeout(() => {
        this.removePlayer(socketId);
        try { player.socket.disconnect(); } catch {}
      }, DEATH_SCREEN_DELAY);
    } catch {}
  }

  private async reportMatchResult(
    player: ConnectedPlayer,
    outcome: 'death' | 'extract',
    carriedChips: number,
    kills: number,
    durationSeconds: number,
    score: number,
    bankedAmount?: number,
    // FIX KILL-1: forward killer identity so /api/match/result can store it in
    // MatchHistory. Previously these fields were known here (handlePlayerDeath)
    // but dropped on the floor — the social panel had no way to show "killed
    // by <real player>" on the last-5 matches list.
    killerTag?: string,
    killerIsBot?: boolean,
    killerName?: string,
  ): Promise<void> {
    if (player.userTag.startsWith('LOAD_') || player.userTag.startsWith('LOAD-')) return;

    // GAME-02: build the result body ONCE so the durable pending write and
    // the live processing call send byte-identical payloads (the
    // content-signature must match for the pending-row → done-row transition).
    const resultBody = JSON.stringify({
      userTag: player.userTag,
      arenaId: this.arenaId,
      outcome,
      carriedChips,
      kills,
      durationSeconds,
      score,
      timestamp: Date.now(),
      matchId: player.matchId,
      // Locked spec: ticket joins never inflate totalLost on death.
      ticketJoin: !!player.ticketJoin,
      ...(outcome === 'extract' && bankedAmount !== undefined ? { bankedAmount } : {}),
      // FIX KILL-1b: bot killers have NO tag (bots are tag-less), so the
      // original `killerTag ?` gate silently dropped bot-killer identity
      // entirely. Send whenever we know ANY part of the killer identity;
      // killerTag is only included for real players.
      ...(outcome === 'death' && (killerTag || killerName)
        ? {
            ...(killerTag ? { killerTag } : {}),
            killerIsBot: killerIsBot ?? !killerTag,
            killerName: killerName || '',
          }
        : {}),
    });

    // GAME-02: DURABLE WRITE FIRST. Persist the result to PendingMatchResult
    // BEFORE the processing call so a crash between this point and the chip
    // credit commit can be replayed by the reaper. Best-effort: a failure
    // here is logged but does NOT block the live processing call — the worst
    // case is "no durable safety net for THIS result", which is no worse than
    // the pre-GAME-02 fire-and-forget behavior.
    let pendingId: string | undefined;
    try {
      // PERF FIX: fire-and-forget — don't block the game thread
      const pres = await fetch(`${MAIN_SERVER}/api/match/result/pending`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': INTERNAL_SECRET,
        },
        body: resultBody,
      });
      if (pres.ok) {
        const pjson = await pres.json().catch(() => ({})) as { pendingId?: string; status?: string };
        pendingId = pjson.pendingId;
        // If the pending row is already `done` the credit already happened
        // (idempotent replay) — skip the live processing call entirely.
        if (pjson.status === 'done') {
          console.log(`[Arena ${this.arenaId}] Match result ${pendingId} already done (idempotent replay), skipping live call`);
          return;
        }
      } else {
        const text = await pres.text().catch(() => '');
        console.warn(`[Arena ${this.arenaId}] Pending write non-OK: ${pres.status} ${text} — continuing without durable safety net`);
      }
    } catch (err) {
      console.warn(`[Arena ${this.arenaId}] Pending write fetch failed:`, err, '— continuing without durable safety net');
    }

    // Live processing call. Forward pendingId so the route can mark the row
    // done on success (preferred lookup) — falls back to signature otherwise.
    // AUDIT FIX 2026-09-14: add HMAC-SHA256 over the result body to prevent
    // chip forgery even if INTERNAL_SECRET leaks (the HMAC key is derived
    // from INTERNAL_SECRET + a static pepper, so a raw secret leak alone
    // cannot mint chips without computing the correct HMAC).
    try {
      const finalBody = pendingId
        ? JSON.stringify({ ...JSON.parse(resultBody), pendingId })
        : resultBody;
      const hmac = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(INTERNAL_SECRET + ':result-hmac-pepper'),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
      ).then(key =>
        crypto.subtle.sign('HMAC', key, new TextEncoder().encode(finalBody))
      ).then(buf =>
        Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
      );
      // PERF FIX: fire-and-forget — don't block the game thread on DB writes
    const res = await fetch(`${MAIN_SERVER}/api/match/result`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': INTERNAL_SECRET,
          'x-result-hmac': hmac,
        },
        body: finalBody,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.error(`[Arena ${this.arenaId}] Match result API error: ${res.status} ${text}`);
      }
    } catch (err) {
      console.error(`[Arena ${this.arenaId}] Match result API fetch error:`, err);
    }
  }

  // ─── Snapshot Broadcasting (spatial-hash-accelerated) ──────────────────

  // Pre-allocated scratch for head hash inserts (avoids per-tick allocation)
  private _headScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: '' };

  // AUDIT FIX 2026-09-14 #7: pooled food candidates array — reused across
  // players within the same snapshot tick instead of allocating per-player.
  private _foodCandidatesScratch: any[] = [];
  private _eatLogScratch: FoodEatEvent[] = []; // Task 35 Fix 2

  // #3: Adaptive snapshot — tracks if an early (turn-triggered) snapshot was sent
  // since the last regular interval. Only 1 early-snap per interval to avoid flooding.
  private _earlySnapSent = false;

  /** #3: Check if any alive snake turned >8.5° (0.15 rad) this tick → send an early snapshot */
  private _anySnakeTurningHard(state: GameState): boolean {
    // PERF FIX (2026-12-09, 500-bot lag): previously iterated ALL 500 snakes
    // every tick. With 500 bots, at least one is ALWAYS turning (>0.15 rad),
    // so the early-snapshot path fired every single tick — effectively
    // doubling snapshot broadcasts from 20Hz to ~40Hz. Early snapshots only
    // exist to smooth the PLAYER's own turning curves; bot turning is handled
    // by the client's Hermite interpolation. Check ONLY real players (and
    // the player's own recent input angle if available).
    for (const [, p] of this.players) {
      if (p.deadAt > 0) continue;
      const s = state.snakes.get(p.snakeId);
      if (!s || !s.alive) continue;
      const turn = Math.abs(s.angle - s.prevAngle);
      if (turn > 0.15) return true;
    }
    return false;
  }

  // Reusable snapshot buffer (avoids per-player allocation)
  private _snapBuf: {
    tick: number;
    boundaryRadius: number;
    snakes: any[];
    foods: any[];
    ps: number;  // playerScore
    pk: number;  // playerKills
    st: number[]; // nearby stars: flat [x, y, value, id, radius, ...]
    pc: number;  // playerCarriedChips
    m: number[]; // minimap dots: flat [x, y, score, isBot, ...] for ALL bots
  } = { tick: 0, boundaryRadius: 0, snakes: [], foods: [], ps: 0, pk: 0, st: [], pc: 0, m: [] };

  // Pre-allocated snapshot data structures (avoid GC from Map/Set creation every 3 ticks)
  private _snakeLookup = new Map<string, any>();
  private _foodColorMap = new Map<number, string>();
  private _foodMagSet = new Set<number>();

  private broadcastSnapshots(): void {
    const state = this.state;
    const tick = state.tickCount;
    const boundaryRadius = state.boundaryRadius;

    // ── Step 1: Use INCREMENTAL food hash directly (NO rebuild!) ──
    // Food was inserted into this.foodHash when spawned and removed when eaten.
    // Just query it for visibility — the positions are close enough for the
    // FOOD_VIS_RANGE (4000px) query radius. Magnet drift is ~10px max.
    const fh = this.foodVisHash; // Visibility hash (cell=FOOD_VIS_RANGE): 4-cell query vs 6400-cell on foodHash

    // Build color/magnetized lookup for visible food from the by-ID map
    const foodColorMap = this._foodColorMap;
    const foodMagMap = this._foodMagSet;
    foodColorMap.clear();
    foodMagMap.clear();
    // Only populate for food in the hash (avoids iterating all 50K)
    // — we populate lazily per-query below instead

    // ── Step 2: Build head spatial hash for O(K) visibility queries ──
    const hh = this.headVisHash;
    hh.clear();
    const headScratch = this._headScratch;
    for (const [, snake] of state.snakes) {
      if (!snake.alive) continue;
      headScratch.x = snake.path.headX;
      headScratch.y = snake.path.headY;
      headScratch.radius = 0;
      headScratch.id = snake.id;
      hh.insert(headScratch);
    }

    // ── Step 3: Pre-build snake snapshot lookup map (reuse pre-allocated Map) ──
    const snakeLookup = this._snakeLookup;
    snakeLookup.clear();
    for (const [, snake] of state.snakes) {
      if (!snake.alive) continue;
      let entry = snakeLookup.get(snake.id);
      if (!entry) {
        entry = { id: snake.id };
        snakeLookup.set(snake.id, entry);
      }
      entry.name = snake.name;
      entry.hx = snake.path.headX;
      entry.hy = snake.path.headY;
      entry.angle = snake.angle;
      entry.score = snake.score;
      entry.color = snake.color;
      entry.sc = snake.headColor;
      entry.ip = snake.isPlayer;
      entry.ib = snake.isBot;
      entry.bl = snake.cachedBodyLength;
      entry.br = snake.bodyRadius;
      entry.bo = snake.boosting;
      entry.cc = snake.carriedChips || 0;
      entry.si = snake.skinId;
      entry.ra = snake.rarity;
      // SPAWN SHIELD: remaining ms — REAL PLAYERS ONLY (bots never shielded).
      // spawnTime is performance.now()-based server-wide.
      entry.ss = snake.isBot ? 0 : Math.max(0, SPAWN_PROTECTION_MS - (performance.now() - snake.spawnTime));
    }

    // ── Step 3.5: Build minimap dots — every 4th snapshot only (5Hz) ──
    // FIX O11: full-map dots for ~1000 snakes cost ~7KB per snapshot
    // (≈140KB/s of mobile data was JUST minimap) yet the dots barely move at
    // that granularity. 5Hz rebuild + client-side hold is visually identical
    // and saves ~3/4 of minimap bandwidth AND server rebuild CPU.
    const minimapDots = this._snapBuf.m;
    if (tick % 4 === 0) {
      minimapDots.length = 0;
      for (const [, snake] of state.snakes) {
        if (!snake.alive) continue;
        minimapDots.push(snake.path.headX, snake.path.headY, snake.score, snake.isBot ? 1 : 0);
      }
    } else {
      minimapDots.length = 0; // client keeps its previous dots
    }

    // ── Step 4: Send personalized snapshot to each player (including spectators) ──
    this._snapBuf.tick = tick;
    this._snapBuf.boundaryRadius = boundaryRadius;

    // P0-GAMESERVER Part 1: collect per-client snapshot payloads into an
    // array and dispatch through the worker pool when SNAPSHOT_WORKERS>0,
    // or synchronously emit when SNAPSHOT_WORKERS=0 (the unchanged
    // existing path — no behavior change). Per-client culling (head hash
    // query, food hash query, star collection, spine attachment) still
    // runs on the main thread because it reads shared per-arena state
    // (headVisHash, foodVisHash, _snakeLookup, _cachedFoodById, players
    // Map) that is too expensive to structured-clone to workers per tick.
    // Only the byte-packing step is offloaded; wire bytes are identical.
    const snapshotItems: Array<{ connId: string; player: ConnectedPlayer; data: any }> = [];

    for (const [socketId, player] of this.players) {
      // FIX O6: disconnected mid-game — their socket is gone, skip sending
      // (the snake itself stays alive during the grace period)
      if (player.disconnectedAt > 0) continue;
      const isSpectator = player.deadAt > 0;

      // Delta-compression: reduce snapshot rate for spectators (dead players).
      // Dead players don't need 30Hz updates — 10Hz (every 6th game tick =
      // every 3rd snapshot tick) is sufficient for watching the action.
      // This cuts ~30% of per-client encoding + sending work at the configured arena population
      // (assuming ~30% are dead/spectating at any given time in a battle royale).
      if (isSpectator && tick % 2 !== 0) continue; // 10Hz for spectators (every alternate 20Hz tick)

      const playerSnake = isSpectator ? null : state.snakes.get(player.snakeId);

      let phx: number, phy: number;
      let playerScore: number, playerKills: number;

      if (isSpectator) {
        phx = player.spectatorHx;
        phy = player.spectatorHy;
        playerScore = 0;
        playerKills = player.kills;
      } else {
        if (!playerSnake || !playerSnake.alive) continue;
        phx = playerSnake.path.headX;
        phy = playerSnake.path.headY;
        playerScore = playerSnake.score;
        playerKills = player.kills;
      }

      // O(K) spatial hash query for visible snakes
      // AUDIT FIX 2026-09-14: sort visible snakes by distance so the NEAREST
      // 40 are always shown (not random 40 from spatial hash order). This
      // prevents players from dying to unseen snakes that are closer than
      // ones they CAN see. At 970 players this is critical — dense clusters
      // of 40+ snakes happen naturally around food/star spawns.
      // PHANTOM-DEATH FIX 2026-12-01 (RC1 "the vanish bug", full-snapshot path):
      // same body-aware visibility as the head-only path below — a snake
      // remains visible while its BODY can still reach the player (head dist
      // < SNAKE_VIS_RANGE + bl × SEGMENT_SPACING). Without this, a big
      // snake's head crossing the range boundary removed its whole body from
      // the client while the hitbox stayed — invisible-body deaths.
      const nearbyHeads = hh.query(phx, phy, SNAKE_VIS_QUERY_RANGE);
      const visibleSnakes: any[] = [];
      for (let i = 0; i < nearbyHeads.length; i++) {
        const sid = nearbyHeads[i].id as string;
        const snap = snakeLookup.get(sid);
        if (!snap) continue;
        const dx = snap.hx - phx;
        const dy = snap.hy - phy;
        const distSq = dx * dx + dy * dy;
        const bodyVisR = SNAKE_VIS_RANGE + snap.bl * SEGMENT_SPACING;
        if (distSq < bodyVisR * bodyVisR) {
          (snap as any)._visDistSq = distSq;
          visibleSnakes.push(snap);
        }
      }
      // Sort by distance — nearest first. Prioritize giant snakes (score >= 2000)
      // whose long bodies present widespread collision hazards across the arena.
      if (visibleSnakes.length > 35) {
        visibleSnakes.sort((a, b) => {
          const aBig = (a.score >= 2000 ? 1 : 0);
          const bBig = (b.score >= 2000 ? 1 : 0);
          if (aBig !== bBig) return bBig - aBig;
          return (a as any)._visDistSq - (b as any)._visDistSq;
        });
        visibleSnakes.length = 35; // keep up to 35 nearest snakes
      }

      // CAMERA-BOUNDED SNAPSHOT: query a FIXED radius (FOOD_SNAPSHOT_RADIUS=1500px)
      // instead of the old score-scaling radius. This returns a deterministic 3×3
      // cell block from the visibility hash (cell=FOOD_VIS_RANGE=1400), so the same
      // physical orb at the same position is sent every food-update until eaten.
      // No flicker, no cap-saturation, no missing death drops. See the comment
      // block near the FOOD_SNAPSHOT_RADIUS constant definition for full context.
      const foodSnaps: any[] = [];
      const connHash = player.connHash ??= getConnHash(socketId);
      // Food update cadence: every 3 ticks (~7Hz at 20Hz tick). Sending food
      // every tick (20Hz) at ~12KB/snapshot = 244KB/s, which exceeds the
      // WebSocket backpressure threshold (64KB) on slow/proxied connections
      // and causes snapshots to be DROPPED entirely → blank screen.
      // 7Hz is fast enough for smooth food (the client retains food between
      // updates), and the +200px query margin below prevents edge-flicker.
      const foodUpdate = (tick + connHash) % 3 === 0;
      if (foodUpdate) {
        // Query radius has a +200px MARGIN beyond the snapshot radius. This
        // prevents edge-flicker: an orb at exactly 1500px would flip in/out
        // between updates as the player moves 6px/tick. With a 200px margin,
        // the query covers 1700px so orbs near the viewport edge stay in the
        // snapshot set across multiple updates — no appear/disappear flicker.
        // The client still only renders what's on-screen (it culls by viewport).
        const foodVisR = FOOD_SNAPSHOT_RADIUS + 200;
        const foodVisRSq = foodVisR * foodVisR;
        const nearbyFood = fh.query(phx, phy, foodVisR);
        const seenFoodIds = _snapshotDedupSet;
        seenFoodIds.clear();
        _priorityFoodSnaps.length = 0;
        _ambientFoodSnaps.length = 0;
        // Priority threshold: all food within 1400px (client screen) OR corpse/high-value food
        const closeDistSq = 1400 * 1400;

        for (let i = 0; i < nearbyFood.length; i++) {
          const f = nearbyFood[i];
          const fid = f.id as number;
          if (seenFoodIds.has(fid)) continue;
          seenFoodIds.add(fid);
          const dx = f.x - phx;
          const dy = f.y - phy;
          const distSq = dx * dx + dy * dy;
          if (distSq > foodVisRSq) continue;

          const foodObj = this._cachedFoodById.get(fid);
          if (!foodObj) {
            fh.remove(f); // prune ghost food from visibility hash
            continue;
          }
          const fcolor = foodObj.color || '#ffffff';
          const mag = foodObj.magnetized ? 1 : 0;
          if (f.radius > 1.5 || (foodObj.value && foodObj.value > 1) || distSq <= closeDistSq) {
            _priorityFoodSnaps.push(foodObj.x, foodObj.y, f.radius, fcolor, mag);
          } else {
            _ambientFoodSnaps.push(foodObj.x, foodObj.y, f.radius, fcolor, mag);
          }
        }

        // Send ALL food from the query — NO CAP TRUNCATION. The camera-bounded
        // query radius (FOOD_SNAPSHOT_RADIUS + 200px margin) already bounds the
        // count naturally (~400-600 orbs typical). The old FOOD_SNAPSHOT_CAP
        // truncation was THE source of flicker: when the query returned >1000
        // orbs, it picked a different 1000 each update (spatial-hash iteration
        // order changes every tick due to swap-remove on eats + append on
        // spawns), so the same physical orb was in snapshot N, out in N+1,
        // in again in N+2 = visible "appear/disappear" flicker.
        //
        // Priority first (corpse food + viewport center), then all ambient.
        // No truncation = deterministic: every orb in the query area is sent.
        for (let j = 0; j < _priorityFoodSnaps.length; j++) {
          foodSnaps.push(_priorityFoodSnaps[j]);
        }
        for (let j = 0; j < _ambientFoodSnaps.length; j++) {
          foodSnaps.push(_ambientFoodSnaps[j]);
        }
      }

      // Build nearby star snaps (flat: x, y, value, id, radius, ...).
      const starSnaps: number[] = [];
      collectVisibleStars(state, phx, phy, starSnaps);

      const playerCarriedChips = isSpectator ? 0 : player.carriedChips;

      // ISSUE-3: deaths this connection has not seen yet (ids its string
      // table already knows) — the client deletes those corpses immediately.
      const dd = this.collectDeathsFor(player);

      // T49 COLLISION FIX: embed the real-trail spine for snakes this player
      // is seeing for the FIRST time (both snapshot modes encode identically,
      // so the client always needs the seed — see snapshot-encoder.ts).
      const spineSnakes = this.attachFirstSightSpines(player, visibleSnakes, state, tick);

      snapshotItems.push({
        connId: socketId,
        player,
        data: {
          t: tick,
          ts: Date.now(),
          br: boundaryRadius,
          s: spineSnakes,
          f: foodSnaps,
          fu: foodUpdate,
          ps: playerScore,
          pk: playerKills,
          st: starSnaps,
          pc: playerCarriedChips,
          m: minimapDots, // minimap dots (all snakes, full map)
          dd,
        },
      });
    }

    // P0-GAMESERVER Part 1: dispatch through the strictly non-blocking worker pool.
    this._dispatchSnapshotItems(snapshotItems);
  }

  // ─── Head-Only Snapshot Broadcasting (prepared for future use) ─────────────
  // This method sends ONLY head coordinates, angle, body length, and visual
  // properties — NO path/p segment data. The client reconstructs body trails
  // locally using its FIXED_DT interpolation loop.
  //
  // Head-only is now the DEFAULT snapshot mode for maximum bandwidth efficiency.
  // The client-side RemoteSnakeManager already supports head-only mode via
  // its history-based path reconstruction (see remote-snake-manager.ts).
  //
  // Bandwidth savings: With 50 visible snakes × avg 200 segments × 8 bytes/seg,
  // full mode sends ~80KB/snake snapshot. Head-only sends ~80 bytes/snake.
  // At 20Hz: 160KB/s → 160KB/s (99.8% reduction in snake payload).

  // Snapshot mode controls — default head-only for 99.8% payload reduction
  snapshotMode: 'full' | 'head-only' = 'head-only';
  private _headOnlyAutoThreshold = 30; // auto-switch to head-only above this player count
  private _headOnlyForced = false;      // admin override

  // ─── T49 COLLISION FIX: first-sight spine (anti-phantom-tail) ──────────────
  // Root cause of "crossed a clear path and still died": head-only snapshots
  // carry no trail, so the client fabricated a straight full-length tail for
  // every freshly-visible snake (up to ~18-29 s to flush at base speed for a
  // 10K-50K bot) while the server hitbox followed the TRUE trail — the real
  // old-trail region rendered empty and crossing it killed the player.
  // Fix: the FIRST snapshot in which a snake is visible to a player embeds a
  // coarse arc-spaced sample of the snake's real path ("spine"). The client
  // seeds its PathBuffer from it, so the rendered body matches the hitbox
  // from the very first frame. Spine cache is built at most once per tick.
  private _spineCache = new Map<string, { tick: number; pts: number[] }>();

  private getSpineFor(snake: Snake, tick: number): number[] | null {
    const cached = this._spineCache.get(snake.id);
    if (cached && cached.tick === tick) return cached.pts;
    const pts = buildSpinePoints(snake.path, snake.cachedBodyLength * SEGMENT_SPACING);
    if (pts.length < 4) return null; // tiny/young snake — nothing worth sending
    if (this._spineCache.size > 800) this._spineCache.clear(); // bounded (ids churn with respawns)
    this._spineCache.set(snake.id, { tick, pts });
    return pts;
  }

  /**
   * Return the visible-snakes array with per-player first-sight spines attached.
   * Shared snakeLookup entries must NOT be mutated (all players read them in
   * the same tick), so snakes needing a spine are shallow-copied with `sp`.
   * Only first-sight ticks allocate; steady-state returns the input array.
   */
  private attachFirstSightSpines(player: ConnectedPlayer, visibleSnakes: any[], state: GameState, tick: number): any[] {
    let spineSent = player.spineSent;
    if (!spineSent) spineSent = player.spineSent = new Map<string, number>();
    const targets = new Map<any, number[]>();
    const currentVisIds = new Set<string>();

    for (const entry of visibleSnakes) {
      const sid = entry.id as string;
      currentVisIds.add(sid);
      const serverSnake = state.snakes.get(sid);
      if (!serverSnake || !serverSnake.alive) continue;
      const stamp = serverSnake.spawnTime;
      const isFirstSight = !spineSent.has(sid) || spineSent.get(sid) !== stamp;

      const fullPts = this.getSpineFor(serverSnake, tick);
      if (fullPts && fullPts.length >= 4 && isFirstSight) {
        // First sight: send the COMPLETE full-body spine (up to 40 points)
        // covering the snake's entire true length so the client renders 100% of the body.
        targets.set(entry, fullPts);
        spineSent.set(sid, stamp);
      }
    }

    // Clean up snakes that left visibility so if they re-enter, they get the full spine again
    for (const sid of spineSent.keys()) {
      if (!currentVisIds.has(sid)) spineSent.delete(sid);
    }
    if (spineSent.size > 4096) spineSent.clear();

    if (targets.size === 0) return visibleSnakes;
    return visibleSnakes.map(e => {
      const pts = targets.get(e);
      return pts ? { ...e, sp: pts } : e;
    });
  }

  private broadcastHeadOnlySnapshots(): void {
    const state = this.state;
    const tick = state.tickCount;
    const boundaryRadius = state.boundaryRadius;
    const fh = this.foodVisHash; // Visibility hash (cell=FOOD_VIS_RANGE): 4-cell query vs 6400-cell on foodHash

    // Build head spatial hash and pre-build snake snapshot lookup map (zero allocation per player!)
    const hh = this.headVisHash;
    hh.clear();
    const headScratch = this._headScratch;
    const snakeLookup = this._snakeLookup;
    snakeLookup.clear();

    for (const [, snake] of state.snakes) {
      if (!snake.alive) continue;
      headScratch.x = snake.path.headX;
      headScratch.y = snake.path.headY;
      headScratch.radius = 0;
      headScratch.id = snake.id;
      hh.insert(headScratch);

      let entry = snakeLookup.get(snake.id);
      if (!entry) {
        entry = { id: snake.id };
        snakeLookup.set(snake.id, entry);
      }
      entry.name = snake.name;
      entry.hx = snake.path.headX;
      entry.hy = snake.path.headY;
      entry.angle = snake.angle;
      entry.score = snake.score;
      entry.color = snake.color;
      entry.sc = snake.headColor;
      entry.ip = snake.isPlayer;
      entry.ib = snake.isBot;
      entry.bl = snake.cachedBodyLength;
      entry.br = snake.bodyRadius;
      entry.bo = snake.boosting;
      entry.cc = snake.carriedChips || 0;
      entry.si = snake.skinId;
      entry.ra = snake.rarity;
      // SPAWN SHIELD: remaining ms — REAL PLAYERS ONLY (bots never shielded).
      entry.ss = snake.isBot ? 0 : Math.max(0, SPAWN_PROTECTION_MS - (performance.now() - snake.spawnTime));
      entry.ho = 1;
    }

    // Minimap dots — throttled to ~5Hz (every 12 ticks) for huge CPU/bandwidth savings
    const minimapDots = this._snapBuf.m;
    minimapDots.length = 0;
    if (tick % 12 === 0) {
      for (const [, snake] of state.snakes) {
        if (!snake.alive) continue;
        minimapDots.push(snake.path.headX, snake.path.headY, snake.score, snake.isBot ? 1 : 0);
      }
    }

    this._snapBuf.tick = tick;
    this._snapBuf.boundaryRadius = boundaryRadius;

    // P0-GAMESERVER Part 1: collect per-client payloads and dispatch through
    // the worker pool when SNAPSHOT_WORKERS>0, or synchronously emit when =0
    // (the unchanged existing path — no behavior change). Same pattern as the
    // full-snapshot path above; per-client culling stays on the main thread.
    const snapshotItems: Array<{ connId: string; player: ConnectedPlayer; data: any }> = [];

    for (const [socketId, player] of this.players) {
      // FIX O6: disconnected mid-game — their socket is gone, skip sending
      // (the snake itself stays alive during the grace period)
      if (player.disconnectedAt > 0) continue;
      const isSpectator = player.deadAt > 0;
      const playerSnake = isSpectator ? null : state.snakes.get(player.snakeId);

      let phx: number, phy: number;
      let playerScore: number, playerKills: number;

      if (isSpectator) {
        phx = player.spectatorHx;
        phy = player.spectatorHy;
        playerScore = 0;
        playerKills = player.kills;
      } else {
        if (!playerSnake || !playerSnake.alive) continue;
        phx = playerSnake.path.headX;
        phy = playerSnake.path.headY;
        playerScore = playerSnake.score;
        playerKills = player.kills;
      }

      // Visible snakes — HEAD ONLY: no path segments (reusing pre-allocated snakeLookup entry)
      // AUDIT FIX 2026-09-14: sort by distance, keep nearest 40 (same fix as first path)
      // PHANTOM-DEATH FIX 2026-12-01 (RC1 "the vanish bug"): visibility was
      // measured from the snake's HEAD only. A big snake whose head crossed
      // SNAKE_VIS_RANGE (4000px) disappeared from this player's snapshot —
      // the client deleted the whole tracked snake — while its TAIL was still
      // physically near the player and its server hitbox still lethal. The
      // player watched the snake "pass completely" (tail vanished mid-screen),
      // drove into the now visually-empty space, and died on the invisible
      // body. Fix: a snake stays visible while ANY part of its body can still
      // reach the player — head distance < SNAKE_VIS_RANGE + its visual body
      // length (bl × SEGMENT_SPACING, the exact hitbox bound collision.ts
      // walks). Triangle inequality guarantees correctness: if any body point
      // is within SNAKE_VIS_RANGE of the player, the head is within
      // SNAKE_VIS_RANGE + bodyLen — so this filter can never hide a lethal
      // body. The query radius is extended by the max possible body length so
      // far-head-but-near-body giants are actually returned by the hash.
      const nearbyHeads = hh.query(phx, phy, SNAKE_VIS_QUERY_RANGE);
      const visibleSnakes: any[] = [];
      for (let i = 0; i < nearbyHeads.length; i++) {
        const sid = nearbyHeads[i].id as string;
        const cached = snakeLookup.get(sid);
        if (!cached) continue;
        const dx = cached.hx - phx;
        const dy = cached.hy - phy;
        const distSq = dx * dx + dy * dy;
        const bodyVisR = SNAKE_VIS_RANGE + cached.bl * SEGMENT_SPACING;
        if (distSq > bodyVisR * bodyVisR) continue;
        (cached as any)._visDistSq = distSq;
        visibleSnakes.push(cached);
      }
      // Sort by distance — nearest first. Prioritize giant snakes (score >= 2000)
      // whose long bodies present widespread collision hazards across the arena.
      if (visibleSnakes.length > 35) {
        visibleSnakes.sort((a, b) => {
          const aBig = (a.score >= 2000 ? 1 : 0);
          const bBig = (b.score >= 2000 ? 1 : 0);
          if (aBig !== bBig) return bBig - aBig;
          return (a as any)._visDistSq - (b as any)._visDistSq;
        });
        visibleSnakes.length = 35; // keep up to 35 nearest snakes
      }

      // CAMERA-BOUNDED SNAPSHOT: query a FIXED radius (FOOD_SNAPSHOT_RADIUS=1500px)
      // instead of the old score-scaling radius. This returns a deterministic 3×3
      // cell block from the visibility hash (cell=FOOD_VIS_RANGE=1400), so the same
      // physical orb at the same position is sent every food-update until eaten.
      // No flicker, no cap-saturation, no missing death drops. See the comment
      // block near the FOOD_SNAPSHOT_RADIUS constant definition for full context.
      const foodSnaps: any[] = [];
      const connHash = player.connHash ??= getConnHash(socketId);
      // Food update cadence: every 3 ticks (~7Hz at 20Hz tick). Sending food
      // every tick (20Hz) at ~12KB/snapshot = 244KB/s, which exceeds the
      // WebSocket backpressure threshold (64KB) on slow/proxied connections
      // and causes snapshots to be DROPPED entirely → blank screen.
      // 7Hz is fast enough for smooth food (the client retains food between
      // updates), and the +200px query margin below prevents edge-flicker.
      const foodUpdate = (tick + connHash) % 3 === 0;
      if (foodUpdate) {
        // Query radius has a +200px MARGIN beyond the snapshot radius. This
        // prevents edge-flicker: an orb at exactly 1500px would flip in/out
        // between updates as the player moves 6px/tick. With a 200px margin,
        // the query covers 1700px so orbs near the viewport edge stay in the
        // snapshot set across multiple updates — no appear/disappear flicker.
        // The client still only renders what's on-screen (it culls by viewport).
        const foodVisR = FOOD_SNAPSHOT_RADIUS + 200;
        const foodVisRSq = foodVisR * foodVisR;
        const nearbyFood = fh.query(phx, phy, foodVisR);
        const seenFoodIds = _snapshotDedupSet;
        seenFoodIds.clear();
        _priorityFoodSnaps.length = 0;
        _ambientFoodSnaps.length = 0;
        // Priority threshold: all food within 1400px (client screen) OR corpse/high-value food
        const closeDistSq = 1400 * 1400;

        for (let i = 0; i < nearbyFood.length; i++) {
          const f = nearbyFood[i];
          const fid = f.id as number;
          if (seenFoodIds.has(fid)) continue;
          seenFoodIds.add(fid);
          const dx = f.x - phx;
          const dy = f.y - phy;
          const distSq = dx * dx + dy * dy;
          if (distSq > foodVisRSq) continue;

          const foodObj = this._cachedFoodById.get(fid);
          if (!foodObj) {
            fh.remove(f);
            continue;
          }
          const fcolor = foodObj.color || '#ffffff';
          const mag = foodObj.magnetized ? 1 : 0;
          if (f.radius > 1.5 || (foodObj.value && foodObj.value > 1) || distSq <= closeDistSq) {
            _priorityFoodSnaps.push(foodObj.x, foodObj.y, f.radius, fcolor, mag);
          } else {
            _ambientFoodSnaps.push(foodObj.x, foodObj.y, f.radius, fcolor, mag);
          }
        }

        // Send ALL food from the query — NO CAP TRUNCATION (same fix as the
        // full-snapshot site above). The camera-bounded query radius already
        // bounds the count naturally. The old FOOD_SNAPSHOT_CAP truncation
        // caused flicker due to non-deterministic spatial-hash iteration order.
        for (let j = 0; j < _priorityFoodSnaps.length; j++) {
          foodSnaps.push(_priorityFoodSnaps[j]);
        }
        for (let j = 0; j < _ambientFoodSnaps.length; j++) {
          foodSnaps.push(_ambientFoodSnaps[j]);
        }
      }

      // Stars — ALL visible (within STAR_VIS_RANGE), sorted closest-first,
      // safety-capped at MAX_STARS_PER_SNAPSHOT. See collectVisibleStars.
      const starSnaps: number[] = [];
      collectVisibleStars(state, phx, phy, starSnaps);

      const playerCarriedChips = isSpectator ? 0 : player.carriedChips;

      // ISSUE-3: deaths this connection has not seen yet (ids its string
      // table already knows) — the client deletes those corpses immediately.
      const dd = this.collectDeathsFor(player);

      // T49 COLLISION FIX: embed the real-trail spine for snakes this player
      // is seeing for the FIRST time (see attachFirstSightSpines above).
      const spineSnakes = this.attachFirstSightSpines(player, visibleSnakes, state, tick);

      snapshotItems.push({
        connId: socketId,
        player,
        data: {
          t: tick,
          br: boundaryRadius,
          s: spineSnakes,
          f: foodSnaps,
          fu: foodUpdate,
          ps: playerScore,
          pk: playerKills,
          st: starSnaps,
          pc: playerCarriedChips,
          m: minimapDots,
          mode: 'head-only', // signals client to use interpolation path
          dd,
        },
      });
    }

    // P0-GAMESERVER Part 1: dispatch via worker pool if enabled, else sync emit.
    this._dispatchSnapshotItems(snapshotItems);
  }

  /**
   * Dispatch render snapshots without ever synchronously encoding them on the
   * authoritative game loop. The worker path is deliberately lossy under
   * overload: stale snapshots may be dropped, while physics, input, AI and
   * collision processing continue at the 20 Hz cadence.
   *
   * Wire-format guarantee: when a worker result is accepted, it uses the same
   * encodeSnapshot path and live string-table ordering as the synchronous path.
   * If the per-connection table changed while the worker was encoding, the
   * result is discarded because sending it could reference stale string
   * indices.
   */
  private _dispatchSnapshotItems(items: Array<{ connId: string; player: ConnectedPlayer; data: any }>): void {
    if (items.length === 0) return;

    // Strict non-blocking path: every render snapshot is encoded off the
    // authoritative loop. If workers are saturated or fail, the render batch
    // is dropped and the next snapshot wins.
    // Partition round-robin by connId hash → STABLE worker assignment
    // every tick (same connId → same worker) → minimizes worker string-table
    // cache thrash, and a worker never needs to encode the same conn's
    // snapshot twice in parallel.
    const N = SNAPSHOT_WORKERS_COUNT;
    const groups: Array<Array<{ connId: string; player: ConnectedPlayer; data: any; expectedLen: number }>> = new Array(N);
    for (let i = 0; i < N; i++) groups[i] = [];
    for (const item of items) {
      const expectedLen = item.player.socket.stringTable.strings.length;
      groups[hashConnId(item.connId) % N].push({
        connId: item.connId,
        player: item.player,
        data: item.data,
        expectedLen,
      });
    }

    // Fire-and-forget: the tick loop does NOT await this. The next tick's
    // AI/movement/collision work runs immediately while workers encode in
    // parallel. Results come back asynchronously and are sent to sockets
    // when ready. If the next tick's broadcast reaches a busy worker, that
    // render batch is dropped rather than blocking or synchronously encoding.
    Promise.all(groups.map((group, i) => {
      if (group.length === 0) return Promise.resolve(null);
      // Snapshot the per-conn string arrays AT POST TIME. structuredClone
      // is implicit in postMessage — the worker receives its own copy.
      const taskItems = group.map(it => ({
        connId: it.connId,
        data: it.data,
        strings: it.player.socket.stringTable.strings,
      }));
      return postToSnapshotWorker(i, { items: taskItems }).catch(err => {
        // Worker error/timeout: drop this render batch. Never synchronously
        // encode on the authoritative game-loop thread.
        console.error(`[snapshot-pool] worker ${i} failed (n=${group.length}); dropping render batch:`, err);
        return null;
      });
    })).then(allResults => {
      for (let i = 0; i < allResults.length; i++) {
        const group = groups[i];
        const result = allResults[i];
        if (!result || !result.results) {
          _snapshotBatchesDropped++;
          _snapshotSnapshotsDropped += group.length;
          // Worker failed, timed out, or was busy. Drop this stale render
          // batch. The next successful snapshot carries the latest state.
          continue;
        }
        // Map results by connId for O(1) lookup (round-robin partition means
        // a worker's results cover exactly this group's clients, but a
        // defensive map handles any ordering surprise from the worker).
        const byId = new Map<string, any>();
        for (const r of result.results) byId.set(r.connId, r);
        for (const it of group) {
          const r = byId.get(it.connId);
          const actualLen = it.player.socket.stringTable.strings.length;
          if (!r || !r.buf || actualLen !== it.expectedLen) {
            _snapshotSnapshotsDropped++;
            // Race: the live string table changed while the worker encoded.
            // Discard the stale result rather than risking invalid indices or
            // blocking the game loop with synchronous encoding.
            continue;
          }
          try {
            it.player.socket.sendEncodedSnapshot(r.buf, r.newStrings);
          } catch (e) {
            _snapshotSnapshotsDropped++;
            console.error('[snapshot-pool] send failed; dropping render snapshot:', e);
          }
        }
      }
    }).catch(err => {
      // Promise.all shouldn't reject (each .catch above converts to null),
      // but be defensive — never let an unhandled rejection kill the server.
      console.error('[snapshot-pool] dispatch unexpected error:', err);
    });
  }

  /** Toggle snapshot mode manually (e.g., via admin API) */
  setSnapshotMode(mode: 'full' | 'head-only' | 'auto'): void {
    if (mode === 'auto') {
      this._headOnlyForced = false;
      this.snapshotMode = this.playerCount >= this._headOnlyAutoThreshold ? 'head-only' : 'full';
    } else {
      this._headOnlyForced = true;
      this.snapshotMode = mode;
    }
  }

  /** Set the auto-scaling threshold for head-only mode */
  setHeadOnlyThreshold(threshold: number): void {
    this._headOnlyAutoThreshold = threshold;
  }

  /** Auto-scale snapshot mode based on current player count */
  private autoScaleSnapshotMode(): void {
    if (!this._headOnlyForced) {
      const newMode = this.playerCount >= this._headOnlyAutoThreshold ? 'head-only' : 'full';
      if (newMode !== this.snapshotMode) {
        this.snapshotMode = newMode;
        dbg(`[Arena ${this.arenaId}] Auto-scaled snapshot → ${newMode} (players: ${this.playerCount})`);
      }
    }
  }
}

// ============================================================================
// Arena Manager — creates/reuses ArenaInstances
// ============================================================================

const arenas: Map<string, ArenaInstance> = new Map();

function getActiveSimulationArenaCount(): number {
  let count = 0;
  for (const arena of arenas.values()) {
    if (!arena.isHibernating && arena.aliveRealCount() > 0) count++;
  }
  return count;
}

/**
 * Dynamic Arena Scaling: auto-spawn a numbered sibling shard (e.g. tier-1:DEFAULT:2)
 * when an arena crosses the launch-safe scaling threshold (100 real players).
 */
async function checkAndSpawnSiblingShard(arenaId: string, arena: ArenaInstance): Promise<string | null> {
  if (!arena.shouldScaleArena()) return null;
  if (getActiveSimulationArenaCount() >= MAX_ACTIVE_SIMULATION_ARENAS) return null;

  const parts = arenaId.split(':');
  const baseKey = `${parts[0]}:${parts[1] || SERVER_REGION}`;

  // CRITICAL FIX: only spawn ONE sibling at a time. The old code spawned a
  // new sibling EVERY tick while the parent was above the threshold — so
  // the first arena at 450 players would spawn sibling 2, 3, 4, 5, 6, 7, 8...
  // in rapid succession. Now: only spawn if NO sibling exists yet for this
  // base key. The next sibling (3) only spawns when sibling 2 ALSO hits the
  // threshold (450 players) — because sibling 2 is now the arena that calls
  // checkAndSpawnSiblingShard, and its sibling (3) doesn't exist yet.
  for (const sId of arenas.keys()) {
    if (sId.startsWith(`${baseKey}:`) && sId !== arenaId) {
      // A sibling already exists for this base key — don't spawn another.
      // The sibling will spawn ITS OWN sibling when IT hits the threshold.
      return null;
    }
  }

  let nextShardNum = 2;
  if (parts.length > 2) {
    const currentShard = parseInt(parts[2], 10);
    if (!isNaN(currentShard)) nextShardNum = currentShard + 1;
  }
  while (arenas.has(`${baseKey}:${nextShardNum}`)) nextShardNum++;
  const siblingShardId = `${baseKey}:${nextShardNum}`;
  const claimed = await serverRegistry.claimArenaOwnership(siblingShardId, SERVER_ID);
  if (!claimed) return null;
  const siblingArena = new ArenaInstance(siblingShardId);
  siblingArena.start();
  arenas.set(siblingShardId, siblingArena);
  console.log(`[GameManager] Scaling trigger: auto-spawned sibling arena shard ${siblingShardId} (parent ${arenaId} reached ${arena.aliveRealCount()} real players)`);
  return siblingShardId;
}

async function getOrCreateArena(arenaId: string): Promise<ArenaInstance | null> {
  let targetId = arenaId;
  let arena = arenas.get(targetId);

  if (arena && arena.shouldScaleArena()) {
    const parts = targetId.split(':');
    const baseKey = `${parts[0]}:${parts[1] || SERVER_REGION}`;
    let bestArena: ArenaInstance | null = null;
    let minPlayers = Number.POSITIVE_INFINITY;

    // Prefer an existing sibling that still has both a slot and latency headroom.
    for (const [sId, sArena] of arenas) {
      if (!sId.startsWith(baseKey) || !sArena.hasJoinSlot()) continue;
      if (sArena.shouldScaleArena()) continue;
      const count = sArena.aliveRealCount();
      if (count < minPlayers) {
        minPlayers = count;
        targetId = sId;
        bestArena = sArena;
      }
    }

    if (bestArena) {
      arena = bestArena;
    } else {
      // No healthy sibling exists: create one only if this process has CPU
      // simulation budget. Otherwise reject this host so the fleet allocator
      // can send the player to another healthy server.
      const siblingId = await checkAndSpawnSiblingShard(targetId, arena);
      if (!siblingId) return null;
      const siblingArena = arenas.get(siblingId);
      if (!siblingArena || !siblingArena.hasJoinSlot()) return null;
      targetId = siblingId;
      arena = siblingArena;
    }
  }

  if (!arena) {
    if (getActiveSimulationArenaCount() >= MAX_ACTIVE_SIMULATION_ARENAS) return null;
    const claimed = await serverRegistry.claimArenaOwnership(targetId, SERVER_ID);
    if (!claimed) return null;
    arena = new ArenaInstance(targetId);
    arena.start();
    arenas.set(targetId, arena);
    console.log(`[GameManager] Created new arena: ${targetId}`);
  }

  if (!arena.hasJoinSlot()) {
    arena._rejectedJoins++;
    return null;
  }
  return arena;
}
// ============================================================================
// Stats
// ============================================================================

function getStats(): Record<string, {
  players: number;
  realPlayers: number;
  bots: number;
  totalAlive: number;
  maxPlayers: number;
  tickMs: number;
  tickP50: number;
  tickP95: number;
  tickP99: number;
  tickMax: number;
  tickAvg: number;
  isHibernating: boolean;
  breakdown: Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }>;
}> {
  const stats: Record<string, {
    players: number;
    realPlayers: number;
    bots: number;
    totalAlive: number;
    maxPlayers: number;
    tickMs: number;
    tickP50: number;
    tickP95: number;
    tickP99: number;
    tickMax: number;
    tickAvg: number;
    isHibernating: boolean;
    breakdown: Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }>;
  }> = {};
  for (const [arenaId, arena] of arenas) {
    const baseId = arenaId.includes(':') ? arenaId.split(':')[0] : arenaId;
    const tier = getArenaById(baseId);
    const maxPlayers = tier?.botsCount ?? ONLINE_ARENA_PLAYER_CAP;
    const pct = arena.getTickPercentiles();
    stats[arenaId] = {
      players: arena.playerCount,
      realPlayers: arena.aliveRealCount(),
      bots: arena.aliveBotCount(),
      totalAlive: arena.aliveRealCount() + arena.aliveBotCount(),
      maxPlayers,
      tickMs: +(arena.lastTickDurationMs?.toFixed(2) ?? 0),
      tickP50: +(pct.p50.toFixed(2)),
      tickP95: +(pct.p95.toFixed(2)),
      tickP99: +(pct.p99.toFixed(2)),
      tickMax: +(pct.max.toFixed(2)),
      tickAvg: +(pct.avg.toFixed(2)),
      isHibernating: arena.isHibernating,
      breakdown: arena.getBreakdownPercentiles(),
    };
  }
  return stats;
}

function getPrometheusMetrics(): string {
  const mem = process.memoryUsage();
  let totalReal = 0;
  let totalBots = 0;
  const totalConn = connections.size;
  const lines: string[] = [
    '# HELP naagmoney_active_connections Total WebSocket connections on host',
    '# TYPE naagmoney_active_connections gauge',
    `naagmoney_active_connections{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${totalConn}`,
    '# HELP naagmoney_ws_backpressure_drops Snapshot/control sends dropped by application backpressure guard',
    '# TYPE naagmoney_ws_backpressure_drops counter',
    `naagmoney_ws_backpressure_drops{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${WSPlayerConnection.backpressureDrops}`,
    '# HELP naagmoney_ws_backpressure_queued WebSocket sends accepted while Bun reported backpressure',
    '# TYPE naagmoney_ws_backpressure_queued counter',
    `naagmoney_ws_backpressure_queued{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${WSPlayerConnection.backpressureQueued}`,
    '# HELP naagmoney_server_draining Draining state of game server',
    '# TYPE naagmoney_server_draining gauge',
    `naagmoney_server_draining{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${isDraining ? 1 : 0}`,
    '# HELP naagmoney_memory_rss_bytes Resident set size memory in bytes',
    '# TYPE naagmoney_memory_rss_bytes gauge',
    `naagmoney_memory_rss_bytes{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${mem.rss}`,
    '# HELP naagmoney_memory_heap_used_bytes Heap used in bytes',
    '# TYPE naagmoney_memory_heap_used_bytes gauge',
    `naagmoney_memory_heap_used_bytes{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${mem.heapUsed}`,
    '# HELP naagmoney_active_arenas Total active arenas on host',
    '# TYPE naagmoney_active_arenas gauge',
    `naagmoney_active_arenas{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${arenas.size}`,
    '# HELP naagmoney_arena_players Real player count per arena',
    '# TYPE naagmoney_arena_players gauge',
    '# HELP naagmoney_arena_bots Bot count per arena',
    '# TYPE naagmoney_arena_bots gauge',
    '# HELP naagmoney_arena_tick_duration_ms Last physics tick duration in ms',
    '# TYPE naagmoney_arena_tick_duration_ms gauge',
    '# HELP naagmoney_arena_tick_p50_ms P50 physics tick duration in ms',
    '# TYPE naagmoney_arena_tick_p50_ms gauge',
    '# HELP naagmoney_arena_tick_p95_ms P95 physics tick duration in ms',
    '# TYPE naagmoney_arena_tick_p95_ms gauge',
    '# HELP naagmoney_arena_tick_p99_ms P99 physics tick duration in ms',
    '# TYPE naagmoney_arena_tick_p99_ms gauge',
  ];

  for (const [arenaId, arena] of arenas) {
    const real = arena.aliveRealCount();
    const bots = arena.aliveBotCount();
    const tickMs = +(arena.lastTickDurationMs?.toFixed(2) ?? 0);
    const pct = arena.getTickPercentiles();
    totalReal += real;
    totalBots += bots;
    lines.push(`naagmoney_arena_players{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${real}`);
    lines.push(`naagmoney_arena_bots{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${bots}`);
    lines.push(`naagmoney_arena_tick_duration_ms{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${tickMs}`);
    lines.push(`naagmoney_arena_tick_p50_ms{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${pct.p50.toFixed(2)}`);
    lines.push(`naagmoney_arena_tick_p95_ms{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${pct.p95.toFixed(2)}`);
    lines.push(`naagmoney_arena_tick_p99_ms{server_id="${SERVER_ID}",arena_id="${arenaId}"} ${pct.p99.toFixed(2)}`);
  }

  lines.push('# HELP naagmoney_event_loop_lag_p95_ms Event-loop scheduling lag P95 over recent samples');
  lines.push('# TYPE naagmoney_event_loop_lag_p95_ms gauge');
  lines.push(`naagmoney_event_loop_lag_p95_ms{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${_eventLoopLagP95.toFixed(2)}`);
  lines.push('# HELP naagmoney_event_loop_lag_max_ms Maximum recent event-loop scheduling lag');
  lines.push('# TYPE naagmoney_event_loop_lag_max_ms gauge');
  lines.push(`naagmoney_event_loop_lag_max_ms{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${_eventLoopLagMax.toFixed(2)}`);
  lines.push('# HELP naagmoney_snapshot_batches_dropped Total snapshot worker batches dropped instead of blocking simulation');
  lines.push('# TYPE naagmoney_snapshot_batches_dropped counter');
  lines.push(`naagmoney_snapshot_batches_dropped{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${_snapshotBatchesDropped}`);
  lines.push('# HELP naagmoney_snapshot_snapshots_dropped Total individual render snapshots dropped');
  lines.push('# TYPE naagmoney_snapshot_snapshots_dropped counter');
  lines.push(`naagmoney_snapshot_snapshots_dropped{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${_snapshotSnapshotsDropped}`);
  lines.push('# HELP naagmoney_max_active_simulation_arenas Configured active arena budget');
  lines.push('# TYPE naagmoney_max_active_simulation_arenas gauge');
  lines.push(`naagmoney_max_active_simulation_arenas{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${MAX_ACTIVE_SIMULATION_ARENAS}`);

  lines.push('# HELP naagmoney_active_players Total active real players on host');
  lines.push('# TYPE naagmoney_active_players gauge');
  lines.push(`naagmoney_active_players{server_id="${SERVER_ID}",region="${SERVER_REGION}"} ${totalReal}`);

  return lines.join('\n') + '\n';
}


// ============================================================================
// Native WebSocket Server (Bun.serve)
// ============================================================================

// ── Per-connection state (keyed by Bun WebSocket object) ───────────────────

interface ConnState {
  conn: WSPlayerConnection;
  connId: string;
  playerData: any;
  arenaId: string | null;
  arena: ArenaInstance | null;
  authenticated: boolean;
  // FIX H5: last time this socket sent ANY packet (input/ping/auth/join).
  // Backgrounded mobile clients stop sending → swept as ghosts after 30s.
  lastActiveAt: number;
  // P1-SESSION-SECURITY PART A: per-connection periodic banned re-check timer.
  // Started in handleAuth after AUTH_OK; cleared in handleClose. Uses the
  // module-level BANNED_RECHECK_INTERVAL_MS (env-tunable, default 60s).
  bannedCheckInterval: ReturnType<typeof setInterval> | null;
  sessionRefreshInterval: ReturnType<typeof setInterval> | null;
}

const connections = new Map<any, ConnState>();

function releaseMatchSession(player: ConnectedPlayer, socketId: string): void {
  stopSessionRefreshForConnId(socketId);
  if (player.playerId) {
    serverRegistry.releaseSessionLock(player.playerId, socketId).catch(() => {});
  }
}

// ── FIX H5: idle-socket sweep (ghost-player cleanup) ─────────────────────────
// Backgrounded phones stop sending input but keep the TCP socket half-open.
// Without this sweep the dead player's snake stays in the arena forever
// (visible, killable, holding leaderboard rank). Foreground clients send
// input at 60Hz and are never touched. The sweep ONLY closes the socket —
// handleClose() then runs the full arena/player cleanup.
const IDLE_SOCKET_TIMEOUT_MS = 30_000;
setInterval(() => {
  const now = Date.now();
  for (const [ws, state] of connections) {
    if (now - state.lastActiveAt <= IDLE_SOCKET_TIMEOUT_MS) continue;
    dbg(`[Venom WS] Idle timeout (${IDLE_SOCKET_TIMEOUT_MS / 1000}s silent) — closing ${state.connId}`);
    try { state.conn.close(); } catch { /* ignore */ }
  }
}, 10_000).unref?.();

// ── Unique connection ID generator ─────────────────────────────────────────
let _connIdCounter = 0;
function generateConnId(): string {
  return `ws-${++_connIdCounter}-${Date.now().toString(36)}`;
}

// ── Binary message dispatcher ─────────────────────────────────────────────

/** Convert a Bun WS message (Buffer | string | ArrayBuffer) to ArrayBuffer. */
function toAB(msg: any): ArrayBuffer {
  if (msg instanceof ArrayBuffer) return msg;
  if (ArrayBuffer.isView(msg)) {
    const u8: Uint8Array = msg instanceof Uint8Array ? msg : new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength);
    // FIX (hotfix-1.5b): TS lib types u8.buffer as ArrayBufferLike — the
    // runtime object here is always a plain ArrayBuffer (Bun WS payloads),
    // so cast instead of leaking SharedArrayBuffer into the type.
    return u8.buffer.byteLength === u8.byteLength && u8.byteOffset === 0
      ? u8.buffer as ArrayBuffer
      : u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
  }
  if (typeof msg === 'string') return new TextEncoder().encode(msg).buffer;
  return new Uint8Array(msg).buffer;
}

/** Max incoming packet size — AUTH/JOIN/INPUT are all tiny (≤ a few hundred bytes). */
const MAX_PACKET_BYTES = 8192;

function handleMySkin(ws: any, buf: ArrayBuffer): void {
  const state = connections.get(ws);
  if (!state || !state.arena || !state.playerData) return;
  try {
    const view = new DataView(buf);
    let offset = 1;
    const skinIdLen = view.getUint8(offset); offset += 1;
    const skinId = new TextDecoder().decode(new Uint8Array(buf, offset, skinIdLen));
    offset += skinIdLen;
    const jsonLen = view.getUint16(offset, true); offset += 2;
    const jsonStr = new TextDecoder().decode(new Uint8Array(buf, offset, jsonLen));
    const skinData = JSON.parse(jsonStr);
    const arena = state.arena;
    const playerInfo = arena.players.get(state.connId);
    if (!playerInfo) return;
    playerInfo.skinId = skinId;
    playerInfo.customSkinData = skinData;
    if (skinData?.colors?.length > 0) {
      playerInfo.color = skinData.colors[0];
      playerInfo.secondaryColor = skinData.colors[1] ?? skinData.colors[0];
      const snake = arena.state.snakes.get(playerInfo.snakeId);
      if (snake) {
        snake.color = skinData.colors[0];
        snake.headColor = skinData.colors[0];
      }
    }
    for (const [otherConnId, otherPlayer] of arena.players) {
      if (otherConnId === state.connId) continue;
      try {
        otherPlayer.socket.emit('customSkin', { snakeId: playerInfo.snakeId, skinId, data: skinData });
      } catch {}
    }
  } catch (e) {
    console.warn('[Venom WS] Failed to handle OP_MY_SKIN:', e);
  }
}

function handleMessage(ws: any, msg: any): void {
  // SECURITY: a malformed packet must never crash the whole server.
  // Everything below is guarded: size checks BEFORE every read + try/catch around all parsing.
  let buf: ArrayBuffer;
  try {
    buf = toAB(msg);
  } catch {
    return; // not binary / unreadable — drop it
  }

  const state = connections.get(ws);
  if (!state) return;

  // FIX H5: any packet counts as activity (input, ping, auth, join).
  state.lastActiveAt = Date.now();

  if (buf.byteLength < 1 || buf.byteLength > MAX_PACKET_BYTES) {
    dbg(`[Venom WS] Dropped malformed packet (${buf.byteLength} bytes) from ${state.connId}`);
    return;
  }

  const view = new DataView(buf);
  let offset = 0;
  let opcode = -1;
  try {
    opcode = view.getUint8(offset); offset += 1;

    switch (opcode) {
      case OP.AUTH: {
        if (buf.byteLength < 3) return; // 1 opcode + 2 length
        const tokenLen = view.getUint16(offset, true); offset += 2;
        if (buf.byteLength < offset + tokenLen) return;
        const token = new TextDecoder().decode(new Uint8Array(buf, offset, tokenLen));
        handleAuth(ws, token);
        break;
      }
      case OP.JOIN: {
        if (buf.byteLength < 2) return; // 1 opcode + 1 length
        const arenaIdLen = view.getUint8(offset); offset += 1;
        if (buf.byteLength < offset + arenaIdLen) return;
        const arenaId = new TextDecoder().decode(new Uint8Array(buf, offset, arenaIdLen));
        offset += arenaIdLen;
        // Optional flag byte (locked spec 2026-09-04): 0x01 = redeem a
        // Virtual Ticket for this join (free Jade Corridor entry). Older
        // clients don't send the byte — defaults to false.
        const useTicket = offset < buf.byteLength && view.getUint8(offset) === 0x01;
        handleJoin(ws, arenaId, useTicket);
        break;
      }
      case OP.INPUT: {
        if (buf.byteLength < 10) return; // 1 opcode + 4 angle + 1 flags + 4 seq
        const angle = view.getFloat32(offset, true); offset += 4;
        const flags = view.getUint8(offset); offset += 1;
        const seq = view.getUint32(offset, true); offset += 4;
        const extractProgress = buf.byteLength >= 11 ? view.getUint8(offset) / 255 : 0;
        handleInput(ws, angle, (flags & 1) === 1, seq, extractProgress);
        break;
      }
      case OP.EXTRACT: handleExtract(ws); break;
      case OP.MY_SKIN: {
        handleMySkin(ws, buf);
        break;
      }
      case OP.SPINE_REQ: {
        // INVISIBLE-TAIL FIX (2026-12-02): the client missed a first-sight
        // spine (snapshot dropped under backpressure) — its rendered body is
        // a short stub while the hitbox is FULL length. Clear the spineSent
        // stamp for the requested ids so attachFirstSightSpines() re-embeds
        // the real trail in the very next snapshot. Format:
        //   [u8 op][u8 count][count × (u8 idLen + utf8 id)]
        // Guardrails: only for the sender's own connection, ids capped at 20,
        // and the stamp is only cleared for snakes that exist in the arena.
        if (buf.byteLength < 2) break;
        const count = view.getUint8(offset); offset += 1;
        const arenaP = state.arena || (state.arenaId ? arenas.get(state.arenaId) : null);
        if (!arenaP) break;
        const playerP = arenaP.players.get(state.connId);
        if (!playerP || !playerP.spineSent) break;
        for (let i = 0; i < count && i < 20; i++) {
          if (buf.byteLength < offset + 1) break;
          const idLen = view.getUint8(offset); offset += 1;
          if (buf.byteLength < offset + idLen) break;
          const sid = new TextDecoder().decode(new Uint8Array(buf, offset, idLen));
          offset += idLen;
          // Only meaningful for live snakes the player can see next tick;
          // attachFirstSightSpines() re-checks visibility, so clearing the
          // stamp for a stale/dead id is a harmless no-op.
          if (arenaP.state.snakes.get(sid)) playerP.spineSent.delete(sid);
        }
        break;
      }
      case OP.STATS_REQ: handleStats(ws); break;
      case OP.PING: {
        // FIX H5: heartbeat reply — 1-byte PONG. Also refreshes liveness
        // for clients waiting in menus (no input flow there).
        try {
          const pong = new ArrayBuffer(1);
          new DataView(pong).setUint8(0, OP.PONG);
          state.conn.send(pong);
        } catch { /* ignore */ }
        break;
      }
      default:
        dbg(`[Venom WS] Unknown opcode: 0x${opcode.toString(16)}`);
    }
  } catch (err) {
    // Never let a bad packet kill the server — log and drop.
    console.warn(`[Venom WS] Bad packet (opcode 0x${opcode >= 0 ? opcode.toString(16) : '?'} ) from ${state.connId}:`, err);
  }
}

// ── P1-SESSION-SECURITY PART A: banned-player mid-match re-check ──────────
// stopBannedRecheck is called from handleClose (clean/error close) and from
// kickBannedPlayer (after the kick fires, so the interval can't double-fire
// on a slow-close socket). Idempotent — safe to call twice.
function stopBannedRecheck(state: ConnState): void {
  if (state.bannedCheckInterval) {
    clearInterval(state.bannedCheckInterval);
    state.bannedCheckInterval = null;
  }
}

function stopSessionRefreshForConnId(connId: string): void {
  for (const state of connections.values()) {
    if (state.connId === connId) {
      stopSessionRefresh(state);
      return;
    }
  }
}

function stopSessionRefresh(state: ConnState): void {
  if (state.sessionRefreshInterval) {
    clearInterval(state.sessionRefreshInterval);
    state.sessionRefreshInterval = null;
  }
}

function startSessionRefresh(state: ConnState): void {
  stopSessionRefresh(state);
  state.sessionRefreshInterval = setInterval(async () => {
    if (!state.conn.alive) {
      stopSessionRefresh(state);
      return;
    }
    const playerId: string | undefined = state.playerData?.id;
    if (!playerId) return;
    try {
      const refreshed = await serverRegistry.refreshSessionLock(playerId, state.connId);
      if (refreshed) return;
      // The distributed lock disappeared or could not be refreshed. In
      // production this is fail-closed: do not allow a player to continue
      // without an enforceable single-session lock.
      if (process.env.NODE_ENV === 'production' || process.env.REQUIRE_DISTRIBUTED_REGISTRY === 'true') {
        console.error(`[SessionLock] Lost distributed lock for ${playerId}; closing connection ${state.connId}`);
        stopSessionRefresh(state);
        try { state.conn.close(); } catch {}
      }
    } catch (err) {
      if (process.env.NODE_ENV === 'production' || process.env.REQUIRE_DISTRIBUTED_REGISTRY === 'true') {
        console.error(`[SessionLock] Refresh failed for ${playerId}; closing connection:`, err);
        stopSessionRefresh(state);
        try { state.conn.close(); } catch {}
      }
    }
  }, SESSION_REFRESH_INTERVAL_MS);
  (state.sessionRefreshInterval as any)?.unref?.();
}

// startBannedRecheck arms a per-connection setInterval that re-fetches the
// player's `banned` flag every BANNED_RECHECK_INTERVAL_MS (default 60s, env-
// tunable via BANNED_RECHECK_INTERVAL_MS). On a positive result, it kicks the
// player (OP_ERROR 'banned' so the client suppresses auto-reconnect + shows
// the "Your account has been banned" overlay), removes their snake from the
// arena via the existing removePlayer path, and clears the interval.
//
// The check uses the dedicated /api/auth/check-banned endpoint (single-column
// SELECT on Player by id, returns {banned: boolean, tokenVersion: number}).
// It's NOT the heavier /api/match/verify (which re-resolves the full spawn-
// safe profile every call). The interval itself is the 60s cache — no extra
// memo layer is needed (one HTTP call per interval per connection).
//
// Perf: per-connection, NOT per-tick. 500 players × 1 call / 60s = ~8 calls/s
// total, each a primary-key SELECT — negligible DB load.
function startBannedRecheck(state: ConnState): void {
  // Defensive: never arm two intervals on the same connection.
  stopBannedRecheck(state);
  state.bannedCheckInterval = setInterval(async () => {
    // Bail if the connection is already gone (handleClose clears this, but a
    // race between the interval firing and the close handler is possible).
    if (!state.conn.alive) {
      stopBannedRecheck(state);
      return;
    }
    const playerId: string | undefined = state.playerData?.id;
    if (!playerId) return; // not authed — shouldn't happen, interval is post-auth

    try {
      const res = await fetch(
        `${MAIN_SERVER}/api/auth/check-banned?playerId=${encodeURIComponent(playerId)}`,
        { headers: { 'x-internal-secret': INTERNAL_SECRET } },
      );
      if (!res.ok) return; // transient main-server issue — try again next interval
      const data = await res.json().catch(() => ({})) as { banned?: boolean };
      if (data.banned === true) {
        console.log(`[BannedRecheck] Kicking ${state.playerData?.name || playerId} (${state.playerData?.userTag || '?'}) — banned flag detected mid-match`);
        kickBannedPlayer(state);
      }
    } catch (err) {
      // Network blip / main server restart — don't kick on transient failure,
      // just log and try again next interval. Kicking on fetch error would
      // mass-disconnect every player if the main server hiccups.
      dbg(`[BannedRecheck] check failed for ${playerId}:`, err);
    }
  }, BANNED_RECHECK_INTERVAL_MS);
  // .unref() so the interval doesn't keep the process alive on shutdown.
  // Bun supports this on setInterval returns; node does too.
  (state.bannedCheckInterval as any)?.unref?.();
}

// kickBannedPlayer: emit OP_ERROR 'banned' (client treats this as terminal —
// suppresses auto-reconnect and shows "Your account has been banned"),
// remove the snake from the arena via the existing removePlayer path so
// no ghost snake / leaderboard entry / star chip persists, then close the
// socket. Idempotent.
function kickBannedPlayer(state: ConnState): void {
  if (!state.conn.alive) return;
  stopBannedRecheck(state);
  try { state.conn.emit('error', { message: 'banned' }); } catch {}
  // Clean up the snake from any arena so it doesn't leave a ghost.
  const arena = state.arena || (state.arenaId ? arenas.get(state.arenaId) : null);
  if (arena) {
    try { arena.removePlayer(state.connId); } catch {}
    socketToArena.delete(state.connId);
    if (arena.playerCount === 0) {
      arena.lastPlayerLeaveTime = Date.now();
      const arenaKey = state.arenaId || arena.arenaId;
      arena.emptyTimeout = setTimeout(() => {
        if (arena.playerCount === 0) {
          arena.stop();
          arenas.delete(arenaKey);
          console.log(`[GameManager] Cleaned up empty arena: ${arenaKey}`);
        }
      }, ARENA_EMPTY_TIMEOUT_MS);
    }
  }
  try { state.conn.close(); } catch {}
}

// ── AUTH handler ──────────────────────────────────────────────────────────

async function handleAuth(ws: any, token: string): Promise<void> {
  const state = connections.get(ws);
  if (!state || state.authenticated) return;

  // Load testing fast-path: tokens starting with LOAD_ skip Next.js HTTP verify.
  // SECURITY FIX (audit GAME-01): previously this was unconditionally enabled —
  // anyone reaching the WS port could authenticate as any userTag. Now gated
  // behind an explicit env flag that must be set ONLY in isolated test runs.
  if (process.env.LOAD_TEST_MODE === 'true' && token.startsWith('LOAD_')) {
    const parts = token.split(':');
    const userTag = parts[0];
    const name = parts[1] || userTag;
    state.playerData = {
      id: userTag,
      userTag,
      name,
      country: parts[2] || 'US',
      region: 'DEFAULT',
      level: 1,
      bankedChips: 1000000,
      currentSkin: 'skin-default',
    };
    state.authenticated = true;
    let mapHalf = 6000;
    if (arenas.size > 0) {
      const firstArena = arenas.values().next().value;
      if (firstArena) mapHalf = firstArena.arenaConfig.mapHalf;
    }
    const wb = new WriteBuffer(64);
    wb.writeU8(OP.AUTH_OK);
    wb.writeF32(mapHalf);
    state.conn.send(wb.toBuffer());
    return;
  }

  try {
    const res = await fetch(`${MAIN_SERVER}/api/match/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({ token }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const reason = data.reason || 'Verification failed';
        const wb = new WriteBuffer(64);
      wb.writeU8(OP.AUTH_FAIL);
      wb.writeStringWithLen(reason);
      state.conn.send(wb.toBuffer());
      state.conn.close();
      return;
    }

    const data = await res.json();
    if (!data.ok || !data.player) {
      const reason = data.reason || 'Invalid token';
        const wb = new WriteBuffer(64);
      wb.writeU8(OP.AUTH_FAIL);
      wb.writeStringWithLen(reason);
      state.conn.send(wb.toBuffer());
      state.conn.close();
      return;
    }

    state.playerData = data.player;
    state.authenticated = true;

    // Acquire distributed session lock (P0 / Phase 9)
    const sessionRes = await serverRegistry.acquireSessionLock(
      data.player.id,
      state.connId,
      SERVER_ID,
      'pending'
    );
    if (!sessionRes.acquired) {
      // FIX: instead of rejecting, force-release the old lock + acquire a new one.
      // This handles the race condition where the player extracts/dies + rejoins
      // before the old lock is fully released.
      console.warn(`[Auth] Force-taking over session for player ${data.player.userTag} - was active on ${sessionRes.existingSession?.serverId}`);
      if (sessionRes.existingSession) {
        await serverRegistry.releaseSessionLock(data.player.id, sessionRes.existingSession.sessionId).catch(() => {});
      }
      const retryRes = await serverRegistry.acquireSessionLock(
        data.player.id,
        state.connId,
        SERVER_ID,
        'pending'
      );
      if (!retryRes.acquired) {
        // Still locked after force-release — reject with a friendly message
        const wb = new WriteBuffer(64);
        wb.writeU8(OP.AUTH_FAIL);
        wb.writeStringWithLen('active_session_exists');
        state.conn.send(wb.toBuffer());
        state.conn.close();
        return;
      }
    }

    dbg(`[Auth] Player verified: ${data.player.name} (${data.player.userTag})`);

    // Send AUTH_OK with mapHalf from any arena or default 6000
    let mapHalf = 6000;
    if (arenas.size > 0) {
      const firstArena = arenas.values().next().value;
      if (firstArena) mapHalf = firstArena.arenaConfig.mapHalf;
    }
    const wb = new WriteBuffer(64);
    wb.writeU8(OP.AUTH_OK);
    wb.writeF32(mapHalf);
    state.conn.send(wb.toBuffer());

    // P1-SESSION-SECURITY PART A: arm the periodic banned re-check. The
    // WS-open check above only verifies banned at this single moment; an
    // admin who bans a player mid-match would otherwise leave them playing
    // for up to 1h (game-token JWT lifetime). The interval re-fetches the
    // banned flag every BANNED_RECHECK_INTERVAL_MS and kicks on positive.
    // Skip in LOAD_TEST_MODE (fake userTags don't exist in the DB → would
    // always look up null and could falsely trip the not-found safety net).
    if (process.env.LOAD_TEST_MODE !== 'true') {
      startBannedRecheck(state);
    }

  } catch (err) {
    console.error('[Auth] Error verifying token:', err);
    const wb = new WriteBuffer(64);
    wb.writeU8(OP.AUTH_FAIL);
    wb.writeStringWithLen('Authentication error');
    state.conn.send(wb.toBuffer());
    state.conn.close();
  }
}

// ── JOIN handler ──────────────────────────────────────────────────────────

async function handleJoin(ws: any, arenaId: string, useTicket = false): Promise<void> {
  const state = connections.get(ws);
  if (!state || !state.authenticated) return;
  let reservedArena: ArenaInstance | null = null;
  let joinReserved = false;

  try {
    if (!arenaId) {
      state.conn.emit('error', { message: 'No arenaId provided' });
      return;
    }

    // Extract base arena ID (strip any trailing :REGION if present)
    const baseArenaId = arenaId.includes(':') ? arenaId.split(':')[0] : arenaId;

    // Verify arena exists
    const tier = getArenaById(baseArenaId);
    if (!tier) {
      state.conn.emit('error', { message: 'Invalid arena ID' });
      return;
    }

    // Determine regional isolation & shard room key:
    // If the arenaId explicitly had a region/shard (e.g. 'tier-1:SA' or 'tier-1:DEFAULT:2'), honor it.
    // Otherwise determine region from player's country (e.g., India -> 'SA', US -> 'NA', Europe -> 'EU').
    const parts = arenaId.split(':');
    const playerRegion = parts.length > 1
      ? parts[1].toUpperCase()
      : (state.playerData?.country ? regionOf(state.playerData.country) : SERVER_REGION);
    const shardSuffix = parts.length > 2 ? `:${parts[2]}` : '';

    // Form isolated regional room key (preserves shard suffix if requested):
    const regionalArenaId = `${baseArenaId}:${playerRegion}${shardSuffix}`;

    // ── Duplicate-join guard: never charge buy-in twice ──────────────────
    // The client auto-sends JOIN after every reconnect, so a duplicate JOIN
    // must resume the existing snake instead of charging again.
    const existingArena = arenas.get(regionalArenaId);
    if (existingArena) {
      for (const [oldConnId, existingPlayer] of existingArena.players) {
        if (existingPlayer.userTag !== state.playerData.userTag) continue;
        if (existingPlayer.deadAt > 0) {
          // Player's snake died while they were disconnected. Deliver the stored
          // death notification so they see the elimination screen (not a fresh snake).
          if (existingPlayer.storedDeathDetails) {
            console.log(`[Arena ${regionalArenaId}] DELIVERING stored death to ${existingPlayer.name} on reconnect`);
            try {
              if (existingPlayer.storedDeathDetails.killerName) {
                state.conn.emit('killed', {
                  killerName: existingPlayer.storedDeathDetails.killerName,
                  killerId: null,
                  killerTag: existingPlayer.storedDeathDetails.killerTag,
                  killerIsBot: existingPlayer.storedDeathDetails.killerIsBot,
                });
              }
              state.conn.emit('matchEnd', {
                outcome: 'death',
                score: existingPlayer.storedDeathDetails.score,
                kills: existingPlayer.storedDeathDetails.kills,
                durationSeconds: existingPlayer.storedDeathDetails.durationSeconds,
                reason: existingPlayer.storedDeathDetails.reason,
                killerTag: existingPlayer.storedDeathDetails.killerTag,
                killerIsBot: existingPlayer.storedDeathDetails.killerIsBot,
                chipsLost: existingPlayer.storedDeathDetails.chipsLost,
              });
            } catch {}
            // Clear stored details + remove the dead player
            existingPlayer.storedDeathDetails = undefined;
            existingArena.players.delete(oldConnId);
            existingArena.playerCount = existingArena.players.size;
          }
          // FIX: Close the connection after delivering death notification.
          // This prevents the client's onClose (500ms delay) from triggering
          // a second reconnect → second JOIN → fresh snake.
          // The client already received the matchEnd event (elimination screen).
          try { state.conn.close(); } catch {}
          return;
        }

        const mapHalf = existingArena.arenaConfig.mapHalf;

        if (oldConnId === state.connId) {
          // Same connection re-sent JOIN — just re-confirm, no charge.
          state.conn.emit('joined', { snakeId: existingPlayer.snakeId, arenaId: regionalArenaId, config: { mapHalf } });
          return;
        }

        // FIX MULTI-3: same userTag whose old connection is STILL LIVE (no
        // disconnect grace) = a second simultaneous session (another device
        // or tab), NOT a reconnect. Newest session wins: notify the old
        // client (it suppresses auto-reconnect and returns to the lobby),
        // close its socket, then migrate the snake below. Without this, the
        // two live connections silently orphan each other's snapshot/input
        // flow — the cross-client "switching / controls dead" corruption.
        if (existingPlayer.disconnectedAt === 0) {
          // FIX: Silently close the old socket WITHOUT sending SESSION_TAKEN_OVER.
          // The session lock (force-takeover) already handles security.
          // Sending SESSION_TAKEN_OVER to the old socket causes the client to
          // go back to the lobby on mobile (the old socket resumes on screen-on
          // and receives the error, even though the new connection is the one
          // the player is actually using).
          console.log(`[Arena ${regionalArenaId}] SILENT TAKEOVER ${existingPlayer.name} — live session ${oldConnId} displaced by ${state.connId}`);
          try { existingPlayer.socket.close(); } catch {}
        }

        // Reconnect case: same userTag still alive in this arena.
        // Migrate the player record to the NEW connection (keeps snake, score, chips).
        existingArena.players.delete(oldConnId);
        socketToArena.delete(oldConnId);
        existingPlayer.socket = state.conn; // snapshots now flow to the new socket
        existingPlayer.disconnectedAt = 0; // FIX O6: grace cleared — fully resumed
        existingPlayer.lastInputSeq = 0; // Fresh socket resets sequence counter to 0
        existingPlayer.lastInputTime = 0; // Reset rate-limiting timer
        existingArena.players.set(state.connId, existingPlayer);
        existingArena.snakeToSocket.set(existingPlayer.snakeId, state.connId);

        state.arenaId = regionalArenaId;
        state.arena = existingArena;
        socketToArena.set(state.connId, regionalArenaId);

        if (existingArena.emptyTimeout) {
          clearTimeout(existingArena.emptyTimeout);
          existingArena.emptyTimeout = null;
        }

        dbg(`[Arena ${regionalArenaId}] RECONNECT ${existingPlayer.name} — resumed snake ${existingPlayer.snakeId} (no double charge)`);
        state.conn.emit('joined', { snakeId: existingPlayer.snakeId, arenaId: regionalArenaId, config: { mapHalf } });
        return;
      }
    }

    // P0-GAMESERVER Part 4 (AUDIT-BOT-PLAYER-COEXIST Finding 1): move the
    // arena slot-availability check BEFORE the buy-in fetch. The 501st player
    // used to be charged 10 chips THEN rejected with "Arena is full",
    // silently losing their buy-in (the /api/match/join fetch debited chips
    // server-side; the subsequent getOrCreateArena() === null emitted the
    // error and returned without refunding).
    //
    // Order is now:
    //   1. getOrCreateArena() — checks hasJoinSlot() (counts alive snakes
    //      + bot-displace capacity, see ArenaInstance.hasJoinSlot). If null,
    //      emit 'Arena is full' and return BEFORE charging buy-in. No chip
    //      deduction has happened on this path.
    //   2. /api/match/join fetch — charges the 10-chip buy-in. If it fails
    //      (e.g. insufficient chips, invalid ticket), emit its error and
    //      return. The slot was CHECKED but not RESERVED — getOrCreateArena
    //      is a pure check (it doesn't increment a slot counter), so there
    //      is no slot reservation to release. addPlayer (which actually
    //      consumes a slot) is only called AFTER the buy-in succeeds, so a
    //      failed buy-in cannot leak a slot.
    //
    // NOTE on the rare race: between step 1's hasJoinSlot() check and step
    // 2's awaited fetch (~50-100 ms), another player could join and fill
    // the last slot. If that happens, addPlayer at the end would push the
    // arena to N+1 alive snakes (one over the cap). The next tick's
    // respawn-trim (ArenaInstance.tick, "population trim" path) immediately
    // evicts a bot 1:1 to restore the cap. This race is pre-existing (it
    // existed in the original code too, between the buy-in fetch and the
    // arena-full check). Part 4 does NOT address it — it only fixes the
    // buy-in theft on the common rejection path.
    const arena = await getOrCreateArena(regionalArenaId);
    if (!arena) {
      state.conn.emit('error', { message: 'Arena is full' });
      return; // No buy-in charged — slot was checked before the fetch.
    }
    if (!arena.reserveJoinSlot()) {
      state.conn.emit('error', { message: 'Arena is full' });
      return;
    }
    reservedArena = arena;
    joinReserved = true;

    // For load test bots, bypass DB buy-in deduction to avoid SQLite file locks
    let joinData: any = { ok: true };
    if (!state.playerData.userTag.startsWith('LOAD_') && !state.playerData.userTag.startsWith('LOAD-')) {
      const joinRes = await fetch(`${MAIN_SERVER}/api/match/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': INTERNAL_SECRET,
        },
        body: JSON.stringify({
          userTag: state.playerData.userTag,
          arenaId: baseArenaId,
          serverId: SERVER_ID,
          useTicket,
        }),
      }).catch(() => null);

      if (!joinRes) {
        arena.releaseJoinSlot();
        joinReserved = false;
        state.conn.emit('error', { message: 'Failed to reach match service' });
        return;
      }

      if (!joinRes.ok) {
        // P0-GAMESERVER Part 4: buy-in fetch failed AFTER a slot was
        // confirmed available. No slot was RESERVED (getOrCreateArena is a
        // pure check), so nothing to release — addPlayer (which would
        // actually consume a slot) is never called on this path. Just emit
        // the error and return. The buy-in itself was rejected by the API
        // (insufficient chips / invalid ticket), so no chip deduction
        // occurred — the player's chip balance is unchanged.
        const errData = await joinRes.json().catch(() => ({}));
        arena.releaseJoinSlot();
        joinReserved = false;
        state.conn.emit('error', { message: errData.reason || 'Failed to join arena' });
        return;
      }

      joinData = await joinRes.json();
      if (!joinData.ok) {
        // Same as above — no slot reservation to release.
        arena.releaseJoinSlot();
        joinReserved = false;
        state.conn.emit('error', { message: joinData.reason || 'Failed to join arena' });
        return;
      }
    }

    // Slot confirmed + buy-in charged — proceed to spawn the player.
    // (Falls through to the original spawnPlayer + addPlayer code below.)

    const connId = state.connId;
    const playerData = state.playerData;

    // Create player info
    const playerInfo: ConnectedPlayer = {
      socket: state.conn,
      snakeId: '',
      userTag: playerData.userTag,
      playerId: playerData.id,
      name: playerData.name,
      matchId: joinData.matchId || '',
      input: { angle: 0, boost: false },
      joinTime: Date.now(),
      kills: 0,
      color: playerData.color || '#22c55e',
      secondaryColor: playerData.secondaryColor || '#4ade80',
      skinId: playerData.skinId || 'skin-default',
      rarity: playerData.rarity || 'common',
      pattern: playerData.pattern,
      country: playerData.country,
      level: playerData.level || 1,
      clanTag: playerData.clanTag,
      customSkinData: playerData.customSkinData || null,
      // Validation state
      lastInputTime: 0,
      lastInputSeq: 0,
      // Anti-cheat state
      scoreAtJoin: 0,
      foodEatenCount: 0,
      killCount: 0,
      joinTimestamp: Date.now(),
      violations: 0,
      lastPosCheckTime: Date.now(),
      lastPosCheckX: NaN,
      lastPosCheckY: NaN,
      extractSamples: [],
    extractProgress: 0,
    lastBroadcastProgress: -1,
      // FIX O6: disconnect grace
      disconnectedAt: 0,
      // Spectator mode
      deadAt: 0,
      spectatorHx: 0,
      spectatorHy: 0,
      carriedChips: 0,
    };

    // Set buy-in as carried chips
    const buyIn = getArenaById(baseArenaId)?.buyIn ?? 0;
    playerInfo.carriedChips = buyIn;
    playerInfo.ticketJoin = !!joinData.ticketJoin;
    console.log(`[Arena ${regionalArenaId}] JOIN ${playerData.name} (Region: ${playerRegion}) buyIn=${buyIn}${playerInfo.ticketJoin ? ' (ticket)' : ''}`);

    // Spawn player in arena
    const snake = arena.spawnPlayer(playerInfo);
    snake.carriedChips = playerInfo.carriedChips;
    // FIX: Initialize anti-cheat position to actual spawn position
    playerInfo.lastPosCheckX = snake.path.headX;
    playerInfo.lastPosCheckY = snake.path.headY;
    arena.addPlayer(connId, playerInfo, snake);
    if (joinReserved) {
      arena.releaseJoinSlot();
      joinReserved = false;
      reservedArena = null;
    }
    if (process.env.LOAD_TEST_MODE !== 'true') startSessionRefresh(state);

    dbg(`[Arena ${regionalArenaId}] Player joined: ${playerData.name} — snake: ${snake.id}, total players: ${arena.playerCount}`);

    // Emit joined confirmation
    state.conn.emit('joined', {
      snakeId: snake.id,
      arenaId: regionalArenaId,
      config: {
        mapHalf: arena.arenaConfig.mapHalf,
      },
    });

    // Broadcast custom skin data to other players
    if (playerInfo.customSkinData) {
      for (const [otherConnId, otherPlayer] of arena.players) {
        if (otherConnId === connId) continue;
        try {
          otherPlayer.socket.emit('customSkin', {
            snakeId: snake.id,
            skinId: playerInfo.skinId,
            data: playerInfo.customSkinData,
          });
        } catch {}
      }
    }

    // REVERSE BROADCAST: send ALL existing players' custom skins to the newcomer
    // (without this, the second joiner never sees the first joiner's skin data
    // because the first joiner's broadcast happened before the second joined)
    // NOTE: arena.players is Map<socketId, ConnectedPlayer> — access props directly
    for (const [otherConnId, otherPlayer] of arena.players) {
      if (otherConnId === connId) continue;
      if (otherPlayer?.customSkinData && otherPlayer?.snakeId) {
        try {
          state.conn.emit('customSkin', {
            snakeId: otherPlayer.snakeId,
            skinId: otherPlayer.skinId,
            data: otherPlayer.customSkinData,
          });
        } catch {}
      }
    }

    // Store arena reference in ConnState
    state.arenaId = regionalArenaId;
    state.arena = arena;

    // Register O(1) connId → arenaId lookup
    socketToArena.set(connId, regionalArenaId);

    // Cancel any pending empty timeout (player rejoining)
    if (arena.emptyTimeout) {
      clearTimeout(arena.emptyTimeout);
      arena.emptyTimeout = null;
    }
  } catch (err) {
    if (joinReserved && reservedArena) {
      reservedArena.releaseJoinSlot();
      joinReserved = false;
      reservedArena = null;
    }
    console.error(`[Venom WS] Join error:`, err);
    state.conn.emit('error', { message: 'Server error joining arena' });
  }
}

// ── INPUT handler ─────────────────────────────────────────────────────────

function handleInput(ws: any, angle: number, boost: boolean, seq: number, extractProgress: number = 0): void {
  const state = connections.get(ws);
  if (!state) return;

  const arena = state.arena || (state.arenaId ? arenas.get(state.arenaId) : null);
  if (!arena) return;

  const player = arena.players.get(state.connId);
  if (!player) return;
  if (player.deadAt > 0) return; // spectator — ignore input

  const now = performance.now();

  // ── Rate limiting: reject inputs faster than INPUT_MIN_INTERVAL_MS ──
  if (now - player.lastInputTime < INPUT_MIN_INTERVAL_MS) return;
  player.lastInputTime = now;
  player.extractProgress = extractProgress;
  // Broadcast to other players if progress changed significantly (>5%)
  if (Math.abs(extractProgress - player.lastBroadcastProgress) >= 0.05 || (extractProgress === 0 && player.lastBroadcastProgress > 0)) {
    player.lastBroadcastProgress = extractProgress;
    const snake = arena.state.snakes.get(player.snakeId);
    if (snake) {
      for (const [, otherPlayer] of arena.players) {
        if (otherPlayer !== player && otherPlayer.deadAt === 0) {
          try {
            otherPlayer.socket.emit('extractProgress', { snakeId: player.snakeId, progress: extractProgress });
          } catch (e: any) { console.log('[EXTRACT-EMIT] ERROR:', e.message); }
        }
      }
    }
  }

  // ── Sequence number validation (anti-replay) ──
  // Audit GAME-04 fix: the previous logic was broken — when a packet arrived
  // with seq < lastInputSeq, it reset lastInputSeq to 0, then the next check
  // was skipped (because lastInputSeq === 0), so the stale/lower-seq input was
  // accepted. An attacker could replay any prior seq by sending it twice.
  // Now: reject any seq <= lastInputSeq unconditionally (the rate limiter
  // above already prevents flood). The reconnect path (handleJoin) already
  // resets lastInputSeq = 0 for genuine new connections.
  if (seq <= player.lastInputSeq) return; // stale or replayed — reject
  player.lastInputSeq = seq;

  // ── Angle validation ──
  if (!isFinite(angle)) return;

  // ── Update input ──
  player.input.angle = angle;
  player.input.boost = boost;
}

// ── EXTRACT handler ───────────────────────────────────────────────────────

function handleExtract(ws: any): void {
  const state = connections.get(ws);
  if (!state) return;

  const arena = state.arena || (state.arenaId ? arenas.get(state.arenaId) : null);
  if (!arena) return;
  arena.handlePlayerExtraction(state.connId);
}

// ── STATS handler ─────────────────────────────────────────────────────────

async function handleStats(ws: any): Promise<void> {
  const state = connections.get(ws);
  if (!state) return;

  const stats = getStats();

  // Encode stats as binary STATS_RESP
  const arenaIds = Object.keys(stats);
  const wb = new WriteBuffer(64 + arenaIds.length * 256);
  wb.writeU8(OP.STATS_RESP);
  wb.writeU16(arenaIds.length);
  for (const arenaId of arenaIds) {
    const s = stats[arenaId];
    wb.writeStringWithLen(arenaId);
    wb.writeU16(s.players);
    wb.writeU16(s.maxPlayers);
  }
  state.conn.send(wb.toBuffer());
}

// ── CLOSE handler ─────────────────────────────────────────────────────────

function handleClose(ws: any): void {
  const state = connections.get(ws);
  if (!state) return;

  const connId = state.connId;
  dbg(`[Venom WS] Disconnected: ${state.playerData?.name || 'unauth'} (${state.playerData?.userTag || '?'} [${connId}]`);

  // P1-SESSION-SECURITY PART A: stop the per-connection banned re-check so the
  // interval can't fire on a closing/gone socket (interval leak / DB hammer).
  stopBannedRecheck(state);
  stopSessionRefresh(state);

  connections.delete(ws);

  // Release distributed session lock (P0 / Phase 9)
  if (state.playerData?.id) {
    serverRegistry.releaseSessionLock(state.playerData.id, connId).catch(() => {});
  }

  const arena = state.arena || (state.arenaId ? arenas.get(state.arenaId) : null);
  if (arena) {
    socketToArena.delete(connId);
    // FIX O6: keep the snake alive for a grace period instead of deleting
    // it instantly — transient drops (wifi blip, phone call) resume with
    // score/chips intact and no double buy-in charge.
    arena.markPlayerDisconnected(connId);
    // Schedule arena cleanup when no players remain
    if (arena.playerCount === 0) {
      arena.lastPlayerLeaveTime = Date.now();
      const arenaKey = state.arenaId || arena.arenaId;
      arena.emptyTimeout = setTimeout(() => {
        if (arena.playerCount === 0) {
          arena.stop();
          arenas.delete(arenaKey);
          serverRegistry.releaseArenaOwnership(arenaKey, SERVER_ID).catch(() => {});
          console.log(`[GameManager] Cleaned up empty arena: ${arenaKey}`);
        }
      }, ARENA_EMPTY_TIMEOUT_MS);
    }
  } else {
    socketToArena.delete(connId);
  }
}

// ── Bun.serve ─────────────────────────────────────────────────────────────

const server: any = Bun.serve({
  port: PORT,
  fetch(req: any, server: any) {
    const url = new URL(req.url);
    if (url.pathname === '/health') {
      let activeReal = 0;
      for (const [, arena] of arenas) activeReal += arena.aliveRealCount();
      return new Response(JSON.stringify({
        status: 'ok',
        serverId: SERVER_ID,
        region: SERVER_REGION,
        port: PORT,
        uptimeSec: Math.floor((Date.now() - SERVER_START_TIME) / 1000),
        activePlayers: activeReal,
        draining: isDraining,
        time: Date.now(),
      }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/ready') {
      if (isDraining) {
        return new Response(JSON.stringify({ status: 'draining', serverId: SERVER_ID }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (!serverRegistry.isReady()) {
        return new Response(JSON.stringify({
          status: 'not_ready',
          serverId: SERVER_ID,
          reason: 'distributed_registry_unavailable',
        }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ status: 'ready', serverId: SERVER_ID }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/metrics') {
      return new Response(getPrometheusMetrics(), {
        headers: { 'Content-Type': 'text/plain; version=0.0.4' },
      });
    }
    if (url.pathname === '/drain' && req.method === 'POST') {
      const secret = req.headers.get('x-internal-secret');
      if (secret !== INTERNAL_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      isDraining = true;
      serverRegistry.setDraining(SERVER_ID, true).catch(() => {});
      console.log(`[GameServer] Manual drain initiated for ${SERVER_ID}`);
      return new Response(JSON.stringify({ status: 'draining', serverId: SERVER_ID }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/stats') {
      return new Response(JSON.stringify(getStats()), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (isDraining) {
      return new Response('Server is draining', { status: 503 });
    }

    // Handle WebSocket upgrade requests
    // AUDIT FIX 2026-09-14: validate Origin to prevent cross-origin WS abuse.
    // In dev (DEFAULT region) allow exact localhost/127.0.0.1; in prod require
    // the MAIN_SERVER origin. FIX C3: use strict hostname matching via URL —
    // the old startsWith('http://localhost') allowed http://localhost.evil.com.
    //
    // PRODUCTION FIX 2026-10-16: when running behind a reverse proxy (Caddy)
    // with PUBLIC_HOST set (e.g. 'naagmoney.com'), also allow the public
    // origin (https://naagmoney.com). Without this, browsers connecting from
    // https://naagmoney.com were rejected with 403 Forbidden because the
    // only allowed origins were localhost (MAIN_SERVER default) and
    // space-z.ai (preview sandbox).
    const origin = req.headers.get('origin') || '';
    const isDev = SERVER_REGION === 'DEFAULT';
    const mainOrigin = MAIN_SERVER.replace(/\/$/, '');
    const isLocalOrigin = (() => {
      try {
        const u = new URL(origin);
        return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      } catch { return false; }
    })();
    const isAllowedLocal = isDev && isLocalOrigin;
    // DEV: allow any origin so the preview proxy (preview-xxx.space-z.ai)
    // can connect. In production, isDev=false and only mainOrigin is allowed.
    const isPreviewOrigin = isDev && origin.includes('space-z.ai');
    // PROD: allow the configured PUBLIC_HOST origin (https://naagmoney.com)
    // when running behind a reverse proxy. PUBLIC_HOST is set in .env.
    //
    // LIVE-TEST FIX 2026-11-22: accept BOTH the apex and the www form.
    // The site is reachable at https://naagmoney.com AND
    // https://www.naagmoney.com, so real browsers send Origin
    // https://www.naagmoney.com even when PUBLIC_HOST is the apex form.
    // Exact-match against apex-only 403'd every real browser -> "Game server
    // unreachable" -> online multiplayer was unreachable for all users
    // (verified live: WS upgrade with Origin https://www.naagmoney.com -> 403;
    // without Origin -> 426; with https://naagmoney.com -> 426).
    const publicOrigins: string[] = [];
    if (PUBLIC_HOST && PUBLIC_HOST !== '127.0.0.1' && PUBLIC_HOST !== 'localhost') {
      const cleanHost = PUBLIC_HOST.replace(/^www\./i, '');
      publicOrigins.push(`https://${cleanHost}`);
      publicOrigins.push(`https://www.${cleanHost}`);
      publicOrigins.push(`http://${cleanHost}`);
      publicOrigins.push(`http://www.${cleanHost}`);
    }
    const isPublicOrigin = publicOrigins.includes(origin);
    if (origin && origin !== mainOrigin && !isAllowedLocal && !isPreviewOrigin && !isPublicOrigin) {
      return new Response('Forbidden origin', { status: 403 });
    }
    const upgrade = server.upgrade(req);
    if (!upgrade) {
      return new Response('Upgrade required', { status: 426 });
    }
    return; // upgraded successfully
  },
  websocket: {
    backpressureLimit: 256 * 1024,
    closeOnBackpressureLimit: false,
    idleTimeout: 60,
    open(ws: any) {
      const connId = generateConnId();
      const conn = new WSPlayerConnection(ws, connId);
      connections.set(ws, {
        conn,
        connId,
        playerData: null,
        arenaId: null,
        arena: null,
        authenticated: false,
        lastActiveAt: Date.now(), // FIX H5
        bannedCheckInterval: null, // P1-SESSION-SECURITY PART A
        sessionRefreshInterval: null,
      });
      console.log(`[Venom WS] Connected [${ws.remoteAddress}] connId=${connId}`);
    },
    message(ws: any, message: any) {
      handleMessage(ws, message);
    },
    close(ws: any, code: any, reason: any) {
      handleClose(ws);
    },
  },
});

console.log(`[NaagMoney Game Server] Running serverId=${SERVER_ID} region=${SERVER_REGION} on port ${PORT}`);

// Initial fleet registration & heartbeat loop
serverRegistry.registerServer({
  serverId: SERVER_ID,
  region: SERVER_REGION,
  host: PUBLIC_HOST,
  port: PUBLIC_PORT,
  wsUrl: PUBLIC_WS_URL,
  status: 'healthy',
  capacity: SERVER_CAPACITY,
  activePlayers: 0,
  activeArenas: [],
  cpu: 0,
  memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
  lastHeartbeat: Date.now(),
  version: '1.0.0',
  draining: false,
  startedAt: SERVER_START_TIME,
}).catch((err) => console.warn('[GameServer] Initial fleet registration deferred:', err.message));

setInterval(async () => {
  let activeReal = 0;
  for (const [, arena] of arenas) activeReal += arena.aliveRealCount();
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const tickP95Ms = Math.max(0, ...Array.from(arenas.values())
    .filter((arena) => !arena.isHibernating && arena.aliveRealCount() > 0)
    .map((arena) => arena.getTickPercentiles().p95));

  await serverRegistry.registerServer({
    serverId: SERVER_ID,
    region: SERVER_REGION,
    host: PUBLIC_HOST,
    port: PUBLIC_PORT,
    wsUrl: PUBLIC_WS_URL,
    status: isDraining ? 'draining' : 'healthy',
    capacity: SERVER_CAPACITY,
    activePlayers: activeReal,
    activeArenas: Array.from(arenas.entries()).filter(([, arena]) => !arena.isHibernating && arena.aliveRealCount() > 0).map(([id]) => id),
    cpu: getProcessCpuPercent(),
    memoryMb: memMb,
    memoryLimitMb: SERVER_MEMORY_LIMIT_MB,
    tickP95Ms: +tickP95Ms.toFixed(2),
    lastHeartbeat: Date.now(),
    version: '1.0.0',
    draining: isDraining,
    startedAt: SERVER_START_TIME,
  }).catch(() => {});
}, 5000);

// Graceful shutdown
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled rejection:', reason);
  process.exit(1);
});

async function gracefulShutdown(signal: string) {
  if (isDraining) return;
  isDraining = true;
  console.log(`\n[NaagMoney Game Server] Received ${signal} — initiating graceful drain...`);
  await serverRegistry.setDraining(SERVER_ID, true).catch(() => {});

  // Wait up to 10s for active players to finish
  const maxWait = 10000;
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    let alive = 0;
    for (const [, arena] of arenas) {
      alive += arena.aliveRealCount();
    }
    if (alive === 0) break;
    await new Promise((r) => setTimeout(r, 1000));
  }

  for (const [arenaId, arena] of arenas) {
    arena.stop();
    await serverRegistry.releaseArenaOwnership(arenaId, SERVER_ID).catch(() => {});
  }
  await serverRegistry.unregisterServer(SERVER_ID, SERVER_REGION).catch(() => {});

  // Trigger automatic buy-in refund recovery for any players who were still active
  try {
    await fetch(`${MAIN_SERVER}/api/match/recovery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        serverId: SERVER_ID,
        reason: 'ADMIN_ABORT',
      }),
    });
  } catch {}

  for (let i = 0; i < _snapshotWorkerPool.length; i++) {
    _snapshotWorkerGeneration[i] = (_snapshotWorkerGeneration[i] ?? 0) + 1;
    try { _snapshotWorkerPool[i].terminate(); } catch {}
  }
  server.stop();
  console.log('[NaagMoney Game Server] Clean shutdown complete.');
  process.exit(0);
}

process.on('SIGINT', () => { gracefulShutdown('SIGINT'); });
process.on('SIGTERM', () => { gracefulShutdown('SIGTERM'); });
