// ============================================================================
// Pure Neon Serpents Bot AI & Body-Safe Arena Spawner
// ============================================================================
// 100% Neon Serpents `think(s)` behavior across all 500 bots:
//   - 50% aggressive (cuts off nearby smaller/equal targets & boosts) / 50% passive
//   - Smooth random wander + greedy nearby orb seek: (v + 1) / (d + 30)
//   - Boundary steer-in inside (R - 650)
//   - 7-ray forward lookahead checking wall & bodyHash segments
//   - Zero freezing, zero player-stalking/teleporting, zero NaagMoney roles
//   - Body-aware non-overlapping spawn placement (ranked giants + all bots)
// ============================================================================

import type { GameState, Snake, ArenaConfig } from './types';
import { computeBodyRadius, computeVisualBodyPx, ARENA_CONFIGS, SPAWN_PROTECTION_MS } from './config';
import { nowMs } from './now';
import { SpatialHash, type SpatialEntity } from './spatial-hash';
import type { FreezeAnchor } from './freeze';

export type BotType =
  | 'neon'
  | 'predator'
  | 'coiler'
  | 'baiter'
  | 'interceptor'
  | 'grazer'
  | 'trapper'
  | 'ranked';

/** Color palette per bot type: [bodyColor, headColor] */
export const BOT_TYPE_COLORS: Record<BotType, [string, string]> = {
  neon:        ['#38bdf8', '#7dd3fc'],
  predator:    ['#ef4444', '#fca5a5'],
  coiler:      ['#f97316', '#fdba74'],
  baiter:      ['#eab308', '#fde047'],
  interceptor: ['#06b6d4', '#67e8f9'],
  grazer:      ['#22c55e', '#86efac'],
  trapper:     ['#8b5cf6', '#c4b5fd'],
  ranked:      ['#f59e0b', '#fbbf24'],
};

const NEON_NAMES: string[] = [
  'Slinky', 'Noodle', 'Orbivore', 'Sidewinder', 'Basilisk', 'Jormungandr', 'Zigzag', 'Coil',
  'Mamba', 'Viper', 'Serpent', 'Cobra', 'Python', 'Raptor', 'Blitz', 'Flash',
];

const RANKED_NAMES: string[] = [
  'Apex', 'Titan', 'Phantom X', 'Nemesis', 'Warden', 'Oracle', 'Sovereign', 'Sentinel', 'Vanguard', 'Champion',
  'Reaper', 'Juggernaut', 'Colossus', 'Behemoth', 'Warlord', 'Hydra', 'Kraken', 'Leviathan', 'Specter', 'Overlord',
];

const NAME_PREFIXES: string[] = [
  'Crimson', 'Iron', 'Shadow', 'Golden', 'Silent', 'Savage', 'Storm', 'Night',
  'Ember', 'Frost', 'Venom', 'Dread', 'Rapid', 'Wild', 'Ghost', 'Blaze',
  'Thunder', 'Onyx', 'Scarlet', 'Ruby', 'Obsidian', 'Dusk', 'Pyro', 'Vortex',
];

const NAME_GEN_MARKERS: string[] = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function deriveBotName(type: BotType, botId: string): string | null {
  const m = botId.match(/(\d+)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 0) return null;
  if (type === 'ranked') {
    if (n >= 1 && n <= RANKED_NAMES.length) return RANKED_NAMES[n - 1];
    return RANKED_NAMES[n % RANKED_NAMES.length];
  }
  const p = NAME_PREFIXES.length;
  const b = NEON_NAMES.length;
  const gen = Math.floor(n / (p * b));
  const name = `${NAME_PREFIXES[n % p]} ${NEON_NAMES[Math.floor(n / p) % b]}`;
  if (gen <= 0) return name;
  return gen <= NAME_GEN_MARKERS.length
    ? `${name} ${NAME_GEN_MARKERS[gen - 1]}`
    : `${name} ${gen}`;
}

export interface BotSpawnConfig {
  neon?: number;
  predator: number;
  coiler: number;
  baiter: number;
  interceptor: number;
  grazer: number;
  trapper: number;
  ranked: number;
}

const DEFAULT_BOT_MIX: BotSpawnConfig = {
  neon: 490,
  predator: 0,
  coiler: 0,
  baiter: 0,
  interceptor: 0,
  grazer: 0,
  trapper: 0,
  ranked: 10,
};

// Kept for backwards-compat imports
export const BOT_NO_BOOST_FRACTION = 0.5;
export const BOT_CLUMSY_FRACTION = 0.5;

const TWO_PI = Math.PI * 2;
function normalizeAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  else if (r < -Math.PI) r += TWO_PI;
  return r;
}

export interface BotAIData {
  type: BotType;
  targetAngle: number;
  wantBoost: boolean;
  wanderAngle: number;
  aggr: boolean;
  clumsy: boolean;
  isHunter: boolean;
  staggerSlot: number;
  rankedIndex?: number;
}

const botMap = new Map<string, BotAIData>();

interface DeadBotEntry {
  id: string;
  type: BotType;
  rankedIndex?: number;
  readyAt: number;
}

const _deadBotQueue: DeadBotEntry[] = [];
const _recentSpawnPts: Array<{ x: number; y: number; tick: number }> = [];
const BOT_RESPAWN_DELAY_MS = 2_000;
const SPAWN_PAIR_MIN_DIST_SQ = 140 * 140;
const SPAWN_PAIR_MEMORY_TICKS = 90;
const PLAYER_SAFE_RING_PX = 450;
export const PLAYER_CROWD_RADIUS = 1350;
export const CROWD_EXIT_RADIUS = 1750;
export const MAX_BOTS_NEAR_PLAYER = 5;
const PLAYER_CROWD_RADIUS_SQ = PLAYER_CROWD_RADIUS * PLAYER_CROWD_RADIUS;
const CROWD_EXIT_RADIUS_SQ = CROWD_EXIT_RADIUS * CROWD_EXIT_RADIUS;

let _botIdCounter = 0;
let _rankedCounter = 1;
let _foodHash: SpatialHash | null = null;
let _aiBodyHash: SpatialHash | null = null;
const _aiHeadHash = new SpatialHash(400);
const _aiBotHeadHash = new SpatialHash(CROWD_EXIT_RADIUS);
const _aiScratch: SpatialEntity = { id: '', x: 0, y: 0, radius: 0 };

// Per-player proximity cap pools (keep nearest MAX_BOTS_NEAR_PLAYER bots, disperse extras)
const _crowdPlayers: Snake[] = [];
const _crowdExcessPlayers: Snake[] = [];
const _crowdAllowed = new Set<string>();
const _crowdFastExit = new Set<string>();
const _crowdRepelX = new Map<string, number>();
const _crowdRepelY = new Map<string, number>();
const _crowdDisperseAngle = new Map<string, number>();
const _topBotIds = new Array<string>(MAX_BOTS_NEAR_PLAYER);
const _topBotDistSq = new Float64Array(MAX_BOTS_NEAR_PLAYER);

// Body + head spatial hash used ONLY during spawn/respawn placement
const _spawnBodyHash = new SpatialHash(300);
const _spawnScratch: SpatialEntity = { id: '', x: 0, y: 0, radius: 0 };
let _spawnHashTick = -1;

const NEON_RAY_OFFS = [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2];

/**
 * Selects the nearest `MAX_BOTS_NEAR_PLAYER` bots per alive real player and builds
 * outward dispersal vectors for any extra bots inside `CROWD_EXIT_RADIUS`.
 */
function updateCrowdControls(state: GameState, botCount: number): void {
  _crowdDisperseAngle.clear();
  _crowdFastExit.clear();
  if (botCount <= MAX_BOTS_NEAR_PLAYER) return;

  _crowdPlayers.length = 0;
  for (const [, s] of state.snakes) {
    if (s.alive && s.isPlayer) _crowdPlayers.push(s);
  }
  if (_crowdPlayers.length === 0) return;

  _crowdExcessPlayers.length = 0;
  _crowdAllowed.clear();
  _crowdRepelX.clear();
  _crowdRepelY.clear();

  // Pass 1: preserve the closest MAX_BOTS_NEAR_PLAYER bots around each player
  for (let pIdx = 0; pIdx < _crowdPlayers.length; pIdx++) {
    const p = _crowdPlayers[pIdx];
    const px = p.path.headX;
    const py = p.path.headY;
    const nearby = _aiBotHeadHash.query(px, py, CROWD_EXIT_RADIUS);
    if (nearby.length <= MAX_BOTS_NEAR_PLAYER) continue;

    _crowdExcessPlayers.push(p);
    let topCount = 0;
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i];
      const botId = e.id as string;
      const dx = e.x - px;
      const dy = e.y - py;
      const dSq = dx * dx + dy * dy;
      if (dSq > CROWD_EXIT_RADIUS_SQ) continue;

      if (topCount < MAX_BOTS_NEAR_PLAYER) {
        let pos = topCount++;
        while (pos > 0 && _topBotDistSq[pos - 1] > dSq) {
          _topBotIds[pos] = _topBotIds[pos - 1];
          _topBotDistSq[pos] = _topBotDistSq[pos - 1];
          pos--;
        }
        _topBotIds[pos] = botId;
        _topBotDistSq[pos] = dSq;
      } else if (dSq < _topBotDistSq[MAX_BOTS_NEAR_PLAYER - 1]) {
        let pos = MAX_BOTS_NEAR_PLAYER - 1;
        while (pos > 0 && _topBotDistSq[pos - 1] > dSq) {
          _topBotIds[pos] = _topBotIds[pos - 1];
          _topBotDistSq[pos] = _topBotDistSq[pos - 1];
          pos--;
        }
        _topBotIds[pos] = botId;
        _topBotDistSq[pos] = dSq;
      }
    }
    for (let k = 0; k < topCount; k++) {
      _crowdAllowed.add(_topBotIds[k]);
    }
  }

  if (_crowdExcessPlayers.length === 0) return;

  // Pass 2: compute outward repulsion angles ONLY for players with > 5 nearby bots
  for (let pIdx = 0; pIdx < _crowdExcessPlayers.length; pIdx++) {
    const p = _crowdExcessPlayers[pIdx];
    const px = p.path.headX;
    const py = p.path.headY;
    const nearby = _aiBotHeadHash.query(px, py, CROWD_EXIT_RADIUS);
    for (let i = 0; i < nearby.length; i++) {
      const bid = nearby[i].id as string;
      if (_crowdAllowed.has(bid)) continue;
      const bot = state.snakes.get(bid);
      if (!bot || !bot.alive || !bot.isBot) continue;
      const dx = bot.path.headX - px;
      const dy = bot.path.headY - py;
      const dSq = dx * dx + dy * dy;
      if (dSq > CROWD_EXIT_RADIUS_SQ || dSq < 1e-4) continue;
      const dist = Math.sqrt(dSq);
      // Inside exit hysteresis band [1350..1750], only push bots heading inward toward the player
      if (dSq > PLAYER_CROWD_RADIUS_SQ) {
        const inwardDot = Math.cos(bot.angle) * (-dx) + Math.sin(bot.angle) * (-dy);
        if (inwardDot <= dist * 0.25) continue;
      } else {
        _crowdFastExit.add(bid);
      }
      const w = 1 / Math.max(200, dist);
      _crowdRepelX.set(bid, (_crowdRepelX.get(bid) ?? 0) + (dx / dist) * w);
      _crowdRepelY.set(bid, (_crowdRepelY.get(bid) ?? 0) + (dy / dist) * w);
    }
  }

  for (const [bid, rx] of _crowdRepelX) {
    const ry = _crowdRepelY.get(bid) ?? 0;
    if (rx !== 0 || ry !== 0) {
      _crowdDisperseAngle.set(bid, Math.atan2(ry, rx));
    }
  }
}

function acOf(state: GameState): ArenaConfig {
  return state.arenaConfig ?? ARENA_CONFIGS['practice-easy'];
}

export function getBotData(snakeId: string): BotAIData | undefined {
  return botMap.get(snakeId);
}

export function botWalkInActive(_snakeId: string): boolean {
  return false;
}

export function updatePlayerStalkers(_state: GameState): void {
  // Pure Neon Serpents bots do not use player stalkers
}

export function updateBotEmergencySurvival(
  _state: GameState,
  _bodyHash?: SpatialHash,
  _freezeAnchors?: FreezeAnchor[],
): void {
  // Handled directly inside 7-ray Neon Serpents think() loop
}

export function getBotBoost(snakeId: string): boolean {
  const d = botMap.get(snakeId);
  return d ? d.wantBoost : false;
}

export function getBotIsHunter(_snakeId: string): boolean {
  return false;
}

export function getBotAIDebug(snakeId: string): { coiledActive: boolean; isHunter: boolean } | null {
  const d = botMap.get(snakeId);
  if (!d) return null;
  return { coiledActive: false, isHunter: false };
}

function createBotAIData(type: BotType, rankedIndex?: number): BotAIData {
  const effectiveType: BotType = type === 'ranked' ? 'ranked' : 'neon';
  const aggr = Math.random() < 0.5;
  return {
    type: effectiveType,
    targetAngle: Math.random() * TWO_PI - Math.PI,
    wantBoost: false,
    wanderAngle: 0,
    aggr,
    clumsy: !aggr,
    isHunter: false,
    staggerSlot: Math.floor(Math.random() * 3),
    rankedIndex,
  };
}

/**
 * Pure Neon Serpents `think(s)` ray check against `_aiBodyHash` (`media_1796900488100.html:543`):
 * checks whether point `(x, y)` is within `other.radius * 0.75 + selfR * 0.5 + 4` of any
 * foreign snake's body segment.
 */
let _aiMaxBodyRadius = 18;
let _aiTickFlip = false;            // rebuild head hashes every 2nd AI call
let _aiLastBotCount = 0;            // bot count from the last head-hash build
let _aiHasBuiltHashes = false;      // true once the hashes have content
let _probeSnakes: Map<string, Snake> | null = null;
const _getOtherRadius = (id: string): number => _probeSnakes?.get(id)?.bodyRadius || 9;

function probeForeignBody(
  x: number,
  y: number,
  selfId: string,
  selfR: number,
  snakes: Map<string, Snake>,
  pad = 0,
): boolean {
  if (!_aiBodyHash) return false;
  _probeSnakes = snakes;
  const maxQuery = Math.min(85, _aiMaxBodyRadius) * 0.75 + selfR * 0.5 + 8 + pad;
  return _aiBodyHash.hasForeignBody(x, y, maxQuery, selfId, selfR, pad, _getOtherRadius);
}

const GIANT_RAY_OFFS = [0, -0.22, 0.22, -0.46, 0.46, -0.75, 0.75, -1.1, 1.1, -1.5, 1.5] as const;

function thinkNeonBot(snake: Snake, data: BotAIData, state: GameState): void {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const r = snake.bodyRadius || 9;

  // 1. Wander state
  data.wanderAngle = (data.wanderAngle + (Math.random() - 0.5) * 0.25) * 0.9;
  let des = snake.angle + data.wanderAngle;
  let boost = false;

  // 2. Greedy orb scan: (val + 1) / (d + 30) with rear penalty x0.3 (zero-copy hash scan)
  const reach = 330 + r * 3;
  if (_foodHash) {
    const target = _foodHash.findBestFoodTarget(hx, hy, reach, Math.cos(snake.angle), Math.sin(snake.angle));
    if (target.found) des = Math.atan2(target.y - hy, target.x - hx);
  }

  // 3. Aggressive intercept (50% of normal Neon bots, score > 40)
  if (data.aggr && data.type !== 'ranked' && snake.score > 40) {
    const heads = _aiHeadHash.query(hx, hy, 800);
    let bestTarget: Snake | null = null;
    let bestDistSq = 800 * 800;
    for (let i = 0; i < heads.length; i++) {
      const tid = heads[i].id as string;
      if (tid === snake.id) continue;
      const t = state.snakes.get(tid);
      if (!t || !t.alive) continue;
      // FIX SHIELD-AWARENESS (P1): never intercept/boost into a REAL PLAYER
      // still inside its 6s spawn shield. The shield is two-sided pass-through
      // (collision.ts), so bots used to converge on and park their bodies on
      // the freshly spawned player — then the PASS-2 crawl check or a head-on
      // killed the player the instant the shield expired ("died seconds after
      // spawning", every life). Shielded players are simply not targets.
      if (!t.isBot && nowMs() - t.spawnTime < SPAWN_PROTECTION_MS) continue;
      const dx = t.path.headX - hx;
      const dy = t.path.headY - hy;
      const ddSq = dx * dx + dy * dy;
      if (ddSq < bestDistSq && t.score < snake.score * 1.15) {
        bestDistSq = ddSq;
        bestTarget = t;
      }
    }
    if (bestTarget) {
      const lx = bestTarget.path.headX + Math.cos(bestTarget.angle) * 320;
      const ly = bestTarget.path.headY + Math.sin(bestTarget.angle) * 320;
      des = Math.atan2(ly - hy, lx - hx);
      boost = bestDistSq < 620 * 620 && snake.score > 60;
    }
  }

  // 4. Arena boundary steer-in
  const bRad = state.boundaryRadius || acOf(state).mapHalf;
  if (hx * hx + hy * hy > (bRad - 650) * (bRad - 650)) {
    des = Math.atan2(-hy, -hx);
  }

  // 4b. Crowd-cap dispersal: if > MAX_BOTS_NEAR_PLAYER bots are near a real player,
  // excess bots smoothly steer outward until clearing PLAYER_CROWD_RADIUS.
  const crowdEscapeAng = _crowdDisperseAngle.get(snake.id);
  if (crowdEscapeAng !== undefined) {
    const headingDiff = Math.abs(normalizeAngle(snake.angle - crowdEscapeAng));
    if (headingDiff > 0.75) {
      des = crowdEscapeAng;
      boost = false;
    } else {
      des = crowdEscapeAng + Math.sin(state.tickCount * 0.03 + data.staggerSlot) * 0.35;
      boost = _crowdFastExit.has(snake.id) && snake.score > 28;
    }
  }

  // 5. Forward obstacle & wall lookahead (4-depth check incl. close nose probe so bodies can't slip inside d0)
  const isGiant = r > 16;
  if (isGiant) {
    const threatRadius = r + 185;
    const threatSq = threatRadius * threatRadius;
    const nearHeads = _aiHeadHash.query(hx, hy, threatRadius);
    let closestSq = threatSq;
    let fleeAng = des;
    let hasThreat = false;
    for (let i = 0; i < nearHeads.length; i++) {
      const tid = nearHeads[i].id as string;
      if (tid === snake.id) continue;
      const other = state.snakes.get(tid);
      if (!other || !other.alive) continue;
      const px = other.path.headX + Math.cos(other.angle) * 45;
      const py = other.path.headY + Math.sin(other.angle) * 45;
      const dx = px - hx;
      const dy = py - hy;
      const dSq = dx * dx + dy * dy;
      if (dSq >= closestSq) continue;
      const angTo = Math.atan2(dy, dx);
      const diff = normalizeAngle(angTo - snake.angle);
      if (Math.abs(diff) < 1.15) {
        closestSq = dSq;
        fleeAng = normalizeAngle(angTo + (diff >= 0 ? -1.45 : 1.45));
        hasThreat = true;
      }
    }
    if (hasThreat) des = fleeAng;
  }
  const pad = isGiant ? Math.min(48, r * 0.85) : (snake.boosting ? 14 : 6);
  const lookLen = 90 + r * (isGiant ? 5.8 : 3.2) + (snake.boosting ? 75 : 0);
  const safeWallR2 = (bRad - (isGiant ? 180 : 95)) * (bRad - (isGiant ? 180 : 95));
  const rayOffs = isGiant ? GIANT_RAY_OFFS : NEON_RAY_OFFS;
  const dClose = Math.max(r + 22, lookLen * 0.16);
  const d0 = lookLen * 0.42;
  const d1 = lookLen * 0.72;
  const d2 = lookLen;
  let bestAng = des;
  let bestCost = 1e9;
  let dangerAhead = false;
  for (let q = 0; q < rayOffs.length; q++) {
    const an = snake.angle + rayOffs[q];
    const baseCost = Math.abs(normalizeAngle(an - des));
    if (baseCost >= bestCost) continue;
    let dg = 0;
    const ca = Math.cos(an);
    const sa = Math.sin(an);
    if ((hx + ca * dClose) ** 2 + (hy + sa * dClose) ** 2 > safeWallR2 || probeForeignBody(hx + ca * dClose, hy + sa * dClose, snake.id, r, state.snakes, pad)) {
      dg = 4;
    } else if ((hx + ca * d0) ** 2 + (hy + sa * d0) ** 2 > safeWallR2 || probeForeignBody(hx + ca * d0, hy + sa * d0, snake.id, r, state.snakes, pad)) {
      dg = 3;
    } else if ((hx + ca * d1) ** 2 + (hy + sa * d1) ** 2 > safeWallR2 || probeForeignBody(hx + ca * d1, hy + sa * d1, snake.id, r, state.snakes, pad)) {
      dg = 2;
    } else if (isGiant && ((hx + ca * d2) ** 2 + (hy + sa * d2) ** 2 > safeWallR2 || probeForeignBody(hx + ca * d2, hy + sa * d2, snake.id, r, state.snakes, pad))) {
      dg = 1;
    }
    const cost = baseCost + dg * 6;
    if (q === 0) {
      if (dg > 0) dangerAhead = true;
      else if (baseCost < 0.08) {
        bestCost = cost;
        bestAng = an;
        break;
      }
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestAng = an;
    }
  }

  data.targetAngle = bestAng;
  snake.targetAngle = bestAng;
  data.wantBoost = boost && !dangerAhead && snake.score > 20;
}

export function updateAllBotAI(
  state: GameState,
  foodHash?: SpatialHash,
  bodyHash?: SpatialHash,
  staggerMod = 1,
): void {
  _foodHash = foodHash ?? null;
  _aiBodyHash = bodyHash ?? null;

  // PERF (2026-12-11, big-snake tick cost): the two head hashes were rebuilt
  // from 500 inserts EVERY call. Heads move ≤9px/tick while the _aiHeadHash
  // cell size is 400px — a 1-tick-stale head position is ≤9px off, far below
  // every query threshold that uses it (threat radii are 180-800px). Rebuild
  // only on every 2nd call and reuse the stale one otherwise; halves the
  // ~0.6ms hash-build inside phase.botAI with no perceptible AI change.
  if ((_aiTickFlip = !_aiTickFlip) || !_aiHasBuiltHashes) {
    _aiHasBuiltHashes = true;
    _aiHeadHash.clear();
    _aiBotHeadHash.clear();
    let maxR = 9;
    let botCount = 0;
    for (const [id, s] of state.snakes) {
      if (!s.alive) continue;
      const br = s.bodyRadius || 9;
      if (br > maxR) maxR = br;
      _aiScratch.id = id;
      _aiScratch.x = s.path.headX;
      _aiScratch.y = s.path.headY;
      _aiScratch.radius = s.bodyRadius;
      _aiHeadHash.insert(_aiScratch);
      if (s.isBot) {
        botCount++;
        _aiBotHeadHash.insert(_aiScratch);
      }
    }
    _aiMaxBodyRadius = maxR;
    _aiLastBotCount = botCount;
  }
  updateCrowdControls(state, _aiLastBotCount);

  const tick = state.tickCount;
  for (const [id, snake] of state.snakes) {
    if (!snake.isBot || !snake.alive) continue;
    // LAG FIX (2026-12-13 audit): frozen bots (G1 — beyond BOT_FREEZE_DIST of
    // every real player) are static geometry: they don't move, eat or collide,
    // so their AI decision is thrown away. Running thinkNeonBot for them was
    // the largest per-tick cost (food-hash scans + head-hash queries for
    // hundreds of invisible bots). Keep the last targetAngle so they resume
    // on the same heading when a player comes within range.
    if ((snake as any).isFrozen === true) continue;
    let data = botMap.get(id);
    if (!data) {
      data = createBotAIData('neon');
      botMap.set(id, data);
    }
    if (staggerMod > 1) {
      const dispersing = _crowdDisperseAngle.has(id);
      if (data.type === 'ranked') {
        if (!dispersing && ((tick + (data.rankedIndex ?? 0)) & 1) !== 0) {
          snake.targetAngle = data.targetAngle;
          continue;
        }
      } else if (!dispersing && ((tick + data.staggerSlot) % staggerMod) !== 0) {
        snake.targetAngle = data.targetAngle;
        continue;
      }
    }
    thinkNeonBot(snake, data, state);
  }
}

// ─── Body-Aware Non-Overlapping Spawning ─────────────────────────────────────

let _activeSpawnHash: SpatialHash = _spawnBodyHash;

function insertSnakeIntoSpawnHash(snake: Snake): void {
  const len = snake.path.length;
  if (len <= 0) return;
  const r = snake.bodyRadius || 9;
  const stride = Math.max(1, Math.floor(len / 24));
  for (let i = 0; i < len; i += stride) {
    _spawnScratch.id = snake.id;
    _spawnScratch.x = snake.path.getX(i);
    _spawnScratch.y = snake.path.getY(i);
    _spawnScratch.radius = r;
    _spawnBodyHash.insert(_spawnScratch);
  }
}

function ensureSpawnHash(state: GameState, externalBodyHash?: SpatialHash): void {
  const cutoff = state.tickCount - SPAWN_PAIR_MEMORY_TICKS;
  for (let i = _recentSpawnPts.length - 1; i >= 0; i--) {
    if (_recentSpawnPts[i].tick < cutoff) _recentSpawnPts.splice(i, 1);
  }
  if (externalBodyHash) {
    _activeSpawnHash = externalBodyHash;
    return;
  }
  _activeSpawnHash = _spawnBodyHash;
  if (_spawnHashTick === state.tickCount) return;
  _spawnBodyHash.clear();
  for (const [, s] of state.snakes) {
    if (!s.alive) continue;
    insertSnakeIntoSpawnHash(s);
  }
  _spawnHashTick = state.tickCount;
}

function spawnSpotTaken(x: number, y: number): boolean {
  for (let i = 0; i < _recentSpawnPts.length; i++) {
    const p = _recentSpawnPts[i];
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx * dx + dy * dy < SPAWN_PAIR_MIN_DIST_SQ) return true;
  }
  return false;
}

function isFarFromRealPlayers(state: GameState, x: number, y: number, minPx: number): boolean {
  const minSq = minPx * minPx;
  for (const [, s] of state.snakes) {
    if (!s.isPlayer || !s.alive) continue;
    const dx = s.path.headX - x;
    const dy = s.path.headY - y;
    if (dx * dx + dy * dy < minSq) return false;
  }
  return true;
}

function isCrowdClearOfPlayers(state: GameState, x: number, y: number): boolean {
  for (const [, p] of state.snakes) {
    if (!p.isPlayer || !p.alive) continue;
    const dx = p.path.headX - x;
    const dy = p.path.headY - y;
    if (dx * dx + dy * dy >= CROWD_EXIT_RADIUS_SQ) continue;
    let nearbyBots = 0;
    for (const [, b] of state.snakes) {
      if (!b.isBot || !b.alive) continue;
      const bdx = b.path.headX - p.path.headX;
      const bdy = b.path.headY - p.path.headY;
      if (bdx * bdx + bdy * bdy <= CROWD_EXIT_RADIUS_SQ && ++nearbyBots >= MAX_BOTS_NEAR_PLAYER) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Verifies BOTH the proposed spawn head `(x, y)` AND points back along its initial
 * straight tail `[x - visualPx .. x]` are clear of ALL existing snake heads & bodies.
 */
function isBodyClearSpawn(x: number, y: number, selfScore: number, minClearance: number): boolean {
  const visualPx = computeVisualBodyPx(selfScore);
  const checks = Math.max(1, Math.min(8, Math.ceil(visualPx / 260) + 1));
  const selfR = computeBodyRadius(selfScore);
  for (let c = 0; c < checks; c++) {
    const frac = checks === 1 ? 0 : c / (checks - 1);
    const px = x - frac * visualPx;
    const py = y;
    const req = (c === 0 ? minClearance : Math.min(minClearance, Math.max(36, minClearance * 0.7))) + selfR;
    const nearby = _activeSpawnHash.query(px, py, req + 44);
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i];
      const totalReq = req + (e.radius > 0 ? e.radius : 18);
      const dx = e.x - px;
      const dy = e.y - py;
      if (dx * dx + dy * dy < totalReq * totalReq) return false;
    }
  }
  return true;
}

function recordSpawnPoint(state: GameState, x: number, y: number, radius: number): void {
  _recentSpawnPts.push({ x, y, tick: state.tickCount });
  if (_recentSpawnPts.length > 96) _recentSpawnPts.shift();
  if (_activeSpawnHash === _spawnBodyHash) {
    _spawnScratch.id = 'pending';
    _spawnScratch.x = x;
    _spawnScratch.y = y;
    _spawnScratch.radius = radius;
    _spawnBodyHash.insert(_spawnScratch);
  }
}

// OWNER RULE (2026-12-14): every bot (ranked included) is born at score 0.
const BOT_SPAWN_SCORE_MIN = 0;
const BOT_SPAWN_SCORE_MAX = 0;

function generateNormalBotScore(_state: GameState): number {
  return BOT_SPAWN_SCORE_MIN + Math.floor(Math.random() * (BOT_SPAWN_SCORE_MAX - BOT_SPAWN_SCORE_MIN + 1));
}

function getRankedScore(_rank: number, state: GameState): number {
  return generateNormalBotScore(state);
}

function findRankedSpawnPos(
  state: GameState,
  sectorIdx: number,
  totalRanked: number,
  startScore: number,
  externalBodyHash?: SpatialHash,
): { x: number; y: number } {
  const cfg = acOf(state);
  const bRad = state.boundaryRadius || cfg.spawnRadius;
  const maxR = bRad * 0.85;
  const minR = Math.min(bRad * 0.3, cfg.rankedHomeMin ?? bRad * 0.25);
  ensureSpawnHash(state, externalBodyHash);

  const sectorAngle = (sectorIdx / Math.max(1, totalRanked)) * TWO_PI;

  // Pass 1: home sector with generous radius scatter & strict 450px body clearance
  for (let attempt = 0; attempt < 40; attempt++) {
    const a = sectorAngle + (Math.random() - 0.5) * 0.55;
    const r = minR + Math.random() * (maxR - minR);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (spawnSpotTaken(x, y)) continue;
    if (!isFarFromRealPlayers(state, x, y, PLAYER_SAFE_RING_PX)) continue;
    if (!isCrowdClearOfPlayers(state, x, y)) continue;
    if (isBodyClearSpawn(x, y, startScore, 450)) {
      recordSpawnPoint(state, x, y, computeBodyRadius(startScore));
      return { x, y };
    }
  }

  // Pass 2: full arena ring with 240px body clearance (never force onto another snake!)
  for (let attempt = 0; attempt < 80; attempt++) {
    const a = Math.random() * TWO_PI;
    const r = minR + Math.sqrt(Math.random()) * (maxR - minR);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (spawnSpotTaken(x, y)) continue;
    if (!isFarFromRealPlayers(state, x, y, PLAYER_SAFE_RING_PX)) continue;
    if (!isCrowdClearOfPlayers(state, x, y)) continue;
    if (isBodyClearSpawn(x, y, startScore, 240)) {
      recordSpawnPoint(state, x, y, computeBodyRadius(startScore));
      return { x, y };
    }
  }

  // Pass 3: minimum safe distance (120px) away from real players
  for (let attempt = 0; attempt < 40; attempt++) {
    const a = Math.random() * TWO_PI;
    const r = minR + Math.sqrt(Math.random()) * (maxR - minR);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (!isFarFromRealPlayers(state, x, y, PLAYER_SAFE_RING_PX)) continue;
    if (isBodyClearSpawn(x, y, startScore, 120)) {
      recordSpawnPoint(state, x, y, computeBodyRadius(startScore));
      return { x, y };
    }
  }

  const fa = sectorAngle;
  const fr = (minR + maxR) * 0.5;
  const fx = Math.cos(fa) * fr;
  const fy = Math.sin(fa) * fr;
  recordSpawnPoint(state, fx, fy, computeBodyRadius(startScore));
  return { x: fx, y: fy };
}

function findNormalBotSpawnPos(
  state: GameState,
  startScore: number,
  initialMass: boolean,
  externalBodyHash?: SpatialHash,
): { x: number; y: number } | null {
  const cfg = acOf(state);
  const bRad = state.boundaryRadius || cfg.spawnRadius;
  const dMin = cfg.botSpawnInner;
  const dMax = bRad * 0.90;
  ensureSpawnHash(state, externalBodyHash);

  const clearances = initialMass ? [180, 100, 45] : [150, 75];
  for (const clearance of clearances) {
    const tries = initialMass ? 12 : 14;
    for (let attempt = 0; attempt < tries; attempt++) {
      const a = Math.random() * TWO_PI;
      const d = dMin + Math.sqrt(Math.random()) * (dMax - dMin);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      if (spawnSpotTaken(x, y)) continue;
      if (!isFarFromRealPlayers(state, x, y, PLAYER_SAFE_RING_PX)) continue;
      if (!isCrowdClearOfPlayers(state, x, y)) continue;
      if (isBodyClearSpawn(x, y, startScore, clearance)) {
        recordSpawnPoint(state, x, y, computeBodyRadius(startScore));
        return { x, y };
      }
    }
  }
  return null;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function spawnBots(
  state: GameState,
  config: BotSpawnConfig = DEFAULT_BOT_MIX,
  createSnakeFn: (id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType) => Snake,
): void {
  const now = nowMs();
  ensureSpawnHash(state);
  const cfg = acOf(state);
  const bRad = state.boundaryRadius || cfg.spawnRadius;

  // 1. Spawn ranked giant Neon bots FIRST while the arena is empty so they
  //    spread cleanly across all sectors and never overlap each other's bodies.
  const rankedCount = Math.max(0, config.ranked || 0);
  for (let r = 1; r <= rankedCount; r++) {
    const rankNum = _rankedCounter++;
    const startScore = getRankedScore(r, state);
    const pos = findRankedSpawnPos(state, r - 1, rankedCount, startScore);
    const id = `bot-ranked-${rankNum}`;
    const name = deriveBotName('ranked', id) ?? `Titan ${rankNum}`;
    const snake = createSnakeFn(id, name, startScore, pos.x, pos.y, now, 'ranked');
    snake.isBot = true;
    snake.isPlayer = false;
    state.snakes.set(id, snake);
    botMap.set(id, createBotAIData('ranked', r));
    insertSnakeIntoSpawnHash(snake);
  }

  // 2. Spawn all remaining bots as pure Neon Serpents bots using jittered
  //    Vogel (Golden-Angle) spiral so all 490 spread evenly across the map.
  const totalNormal = Math.max(
    0,
    (config.neon ?? 0) + config.predator + config.coiler + config.baiter
      + config.interceptor + config.grazer + config.trapper,
  );
  const dMin = Math.max(cfg.botSpawnInner, PLAYER_SAFE_RING_PX);
  const dMax = bRad * 0.90;
  for (let i = 0; i < totalNormal; i++) {
    const startScore = generateNormalBotScore(state);
    const baseA = i * GOLDEN_ANGLE;
    const baseD = dMin + (dMax - dMin) * Math.sqrt((i + 0.5) / Math.max(1, totalNormal));
    let pos: { x: number; y: number } | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const a = attempt === 0 ? baseA + (Math.random() - 0.5) * 0.14 : Math.random() * TWO_PI;
      const d = attempt === 0 ? baseD : dMin + Math.sqrt(Math.random()) * (dMax - dMin);
      const cx = Math.cos(a) * d;
      const cy = Math.sin(a) * d;
      if (!isFarFromRealPlayers(state, cx, cy, PLAYER_SAFE_RING_PX)) continue;
      if (!isCrowdClearOfPlayers(state, cx, cy)) continue;
      if (isBodyClearSpawn(cx, cy, startScore, attempt < 4 ? 110 : 55)) {
        pos = { x: cx, y: cy };
        break;
      }
    }
    if (!pos) pos = findNormalBotSpawnPos(state, startScore, true);
    if (!pos) continue;
    recordSpawnPoint(state, pos.x, pos.y, computeBodyRadius(startScore));
    const num = _botIdCounter++;
    const id = `bot-neon-${num}`;
    const name = deriveBotName('neon', id) ?? `Neon ${num}`;
    const snake = createSnakeFn(id, name, startScore, pos.x, pos.y, now, 'neon');
    snake.isBot = true;
    snake.isPlayer = false;
    state.snakes.set(id, snake);
    botMap.set(id, createBotAIData('neon'));
    insertSnakeIntoSpawnHash(snake);
  }
}

export function resetBotAIState(): void {
  botMap.clear();
  _deadBotQueue.length = 0;
  _recentSpawnPts.length = 0;
  _botIdCounter = 0;
  _rankedCounter = 1;
  _foodHash = null;
  _aiBodyHash = null;
  _aiHeadHash.clear();
  _aiBotHeadHash.clear();
  _aiHasBuiltHashes = false;
  _aiTickFlip = false;
  _aiLastBotCount = 0;
  _spawnBodyHash.clear();
  _spawnHashTick = -1;
  _crowdPlayers.length = 0;
  _crowdExcessPlayers.length = 0;
  _crowdAllowed.clear();
  _crowdFastExit.clear();
  _crowdRepelX.clear();
  _crowdRepelY.clear();
  _crowdDisperseAngle.clear();
}

export function removeBot(snakeId: string): void {
  const data = botMap.get(snakeId);
  botMap.delete(snakeId);
  if (data) {
    _deadBotQueue.push({
      id: snakeId,
      type: data.type,
      rankedIndex: data.rankedIndex,
      readyAt: nowMs() + BOT_RESPAWN_DELAY_MS,
    });
    if (_deadBotQueue.length > 600) _deadBotQueue.shift();
  }
}

export function respawnDeadBots(
  state: GameState,
  config: BotSpawnConfig,
  createSnakeFn: (id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType) => Snake,
  targetBotsOverride?: number,
  externalBodyHash?: SpatialHash,
): boolean {
  const cfgTotal = Math.max(
    0,
    (config.neon ?? 0) + config.predator + config.coiler + config.baiter
      + config.interceptor + config.grazer + config.trapper + config.ranked,
  );
  const targetTotal = targetBotsOverride !== undefined ? Math.max(0, targetBotsOverride) : cfgTotal;

  let aliveBots = 0;
  let aliveRanked = 0;
  for (const [id, s] of state.snakes) {
    if (!s.alive || !s.isBot) continue;
    aliveBots++;
    if (botMap.get(id)?.type === 'ranked') aliveRanked++;
  }
  if (aliveBots >= targetTotal) return false;

  const now = nowMs();

  // Check eligibility BEFORE building/reusing spawn hash
  const needRanked = aliveRanked < Math.min(config.ranked, targetTotal);
  let rIdx = -1;
  if (needRanked) {
    rIdx = _deadBotQueue.findIndex((e) => e.type === 'ranked' && e.readyAt <= now);
    if (rIdx >= 0 || aliveBots < targetTotal - 20) {
      const rankedEntry = rIdx >= 0 ? _deadBotQueue[rIdx] : undefined;
      const slot = rankedEntry?.rankedIndex ?? ((aliveRanked % Math.max(1, config.ranked)) + 1);
      const startScore = getRankedScore(slot, state);
      const pos = findRankedSpawnPos(state, slot - 1, Math.max(1, config.ranked), startScore, externalBodyHash);
      if (rIdx >= 0) _deadBotQueue.splice(rIdx, 1);
      const num = _rankedCounter++;
      const id = `bot-ranked-${num}`;
      const name = deriveBotName('ranked', id) ?? `Titan ${num}`;
      const snake = createSnakeFn(id, name, startScore, pos.x, pos.y, now, 'ranked');
      snake.isBot = true;
      snake.isPlayer = false;
      state.snakes.set(id, snake);
      botMap.set(id, createBotAIData('ranked', slot));
      if (!externalBodyHash) insertSnakeIntoSpawnHash(snake);
      return true;
    }
  }

  // Respawn matured normal Neon bot or fill deficit up to targetTotal
  const qIdx = _deadBotQueue.findIndex((e) => e.readyAt <= now);
  if (qIdx < 0 && _deadBotQueue.length > 0 && aliveBots > targetTotal - 30) {
    return false;
  }

  const startScore = generateNormalBotScore(state);
  const pos = findNormalBotSpawnPos(state, startScore, aliveBots < targetTotal * 0.8, externalBodyHash);
  if (!pos) return false;
  if (qIdx >= 0) _deadBotQueue.splice(qIdx, 1);

  const num = _botIdCounter++;
  const id = `bot-neon-${num}`;
  const name = deriveBotName('neon', id) ?? `Neon ${num}`;
  const snake = createSnakeFn(id, name, startScore, pos.x, pos.y, now, 'neon');
  snake.isBot = true;
  snake.isPlayer = false;
  state.snakes.set(id, snake);
  botMap.set(id, createBotAIData('neon'));
  if (!externalBodyHash) insertSnakeIntoSpawnHash(snake);
  return true;
}
