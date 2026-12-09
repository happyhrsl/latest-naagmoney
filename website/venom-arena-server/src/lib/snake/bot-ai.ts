// ============================================================================
// Bot AI v2 — Arena-style intelligent bots
// ============================================================================
// Core principle: Head hits body = death.
//   - Bot head must NEVER touch any body (survival)
//   - Bot body should be placed where other heads will go (kill)
//
// Architecture (3 layers, every tick):
//   Layer 1: Universal Survival — body-ahead scanner, head-on avoid, wall avoid
//   Layer 2: Smooth Steering — per-type lerp, no jitter
//   Layer 3: Type Personality — kill strategy, food priority
//
// PERFORMANCE: food scans use spatial hash when available, falling back to
// random sampling. Body scanner only checks nearby snakes.
// ============================================================================

import type { GameState, Snake, FoodOrb, ArenaConfig } from './types';
import { BASE_SPEED, SPAWN_RADIUS, computeBodyRadius, computeBodyLength, SEGMENT_SPACING, lerpAngle } from './config';
import { nowMs } from './now';
import { SpatialHash, type SpatialEntity } from './spatial-hash';
import { collectFreezeAnchors, nearestAnchor, nearestAnchorDistSq, isFreezeDistSq } from './freeze';
import type { FreezeAnchor } from './freeze';

// PERF: Module-level ref to the engine's food spatial hash.
// Set by updateAllBotAI() so food scanning helpers can use spatial queries
// instead of random sampling from the full 50K food array.
let _foodHash: SpatialHash | null = null;

// ─── Bot Types ──────────────────────────────────────────────────────────────

export type BotType = 'predator' | 'coiler' | 'baiter' | 'interceptor' | 'grazer' | 'trapper' | 'ranked';

/** Color palette per bot type: [bodyColor, headColor] */
export const BOT_TYPE_COLORS: Record<BotType, [string, string]> = {
  predator:    ['#ef4444', '#fca5a5'],
  coiler:      ['#f97316', '#fdba74'],
  baiter:      ['#eab308', '#fde047'],
  interceptor: ['#06b6d4', '#67e8f9'],
  grazer:      ['#22c55e', '#86efac'],
  trapper:     ['#8b5cf6', '#c4b5fd'],
  ranked:      ['#f59e0b', '#fbbf24'],
};

// ─── Bot Names ──────────────────────────────────────────────────────────────

const BOT_NAMES: Record<BotType, string[]> = {
  predator:    ['Viper', 'Cobra', 'Mamba', 'Taipan', 'Adder', 'Krait', 'Fang', 'Striker'],
  coiler:      ['Python', 'Anaconda', 'Constrictor', 'Squeeze', 'Crush', 'Bind', 'Wrap', 'Coil'],
  baiter:      ['Shadow', 'Phantom', 'Lurk', 'Mirage', 'Decoy', 'Trick', 'Lure', 'Snare'],
  interceptor: ['Falcon', 'Hawk', 'Eagle', 'Raptor', 'Strike', 'Blitz', 'Flash', 'Dash'],
  grazer:      ['Nibbles', 'Munch', 'Grazer', 'Harvest', 'Bloom', 'Sprout', 'Clover', 'Meadow'],
  trapper:     ['Web', 'Net', 'Cage', 'Trap', 'Fort', 'Wall', 'Barricade', 'Fence'],
  // T49 NAME FIX: ranked pool expanded 10 → 20. Online tiers spawn
  // round(botsCount × 0.03) = 15 ranked bots (resolveBotMix) and the old
  // 10-name pool issued via `(r - 1) % 10` wrapped at r = 11, putting clean
  // DUPLICATES on the top-10 board ("Titan" ×3, "Warden" ×2 — user report
  // 2026-09-15 with screenshot). 20 slots cover 15 ranked ids 1:1 with zero
  // wrap. First 10 kept identical so existing identities don't shift.
  ranked:      ['Apex', 'Titan', 'Phantom X', 'Nemesis', 'Warden', 'Oracle', 'Sovereign', 'Sentinel', 'Vanguard', 'Champion',
                'Reaper', 'Juggernaut', 'Colossus', 'Behemoth', 'Warlord', 'Hydra', 'Kraken', 'Leviathan', 'Specter', 'Overlord'],
};

// T49 NAME FIX: shared adjective pool for combinatorial bot names.
// Combined with the per-type base pools this yields PREFIXES × BASES unique
// names per generation marker (24 × 8 = 192 for normal types, 24 × 20 = 480
// for ranked) — far more than the largest per-type population (practice
// arenas run 270 grazers). Names are derived DETERMINISTICALLY from the
// bot's stable id number, so a recycled id (FIX H9) keeps its name forever:
// stable identities across respawns, bounded online string table, and NO two
// live bots share a name (the derivation is injective per id number).
const NAME_PREFIXES: string[] = [
  'Crimson', 'Iron', 'Shadow', 'Golden', 'Silent', 'Savage', 'Storm', 'Night',
  'Ember', 'Frost', 'Venom', 'Dread', 'Rapid', 'Wild', 'Ghost', 'Blaze',
  'Thunder', 'Onyx', 'Scarlet', 'Ruby', 'Obsidian', 'Dusk', 'Pyro', 'Vortex',
];

// Generation markers for id numbers beyond one full prefix×base cycle
// (practice arenas: grazer ids 192+). Roman for the first few, numeric after.
const NAME_GEN_MARKERS: string[] = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/**
 * T49 NAME FIX: derive a unique, stable display name from the bot's id.
 * Ids look like "bot-predator-42" / "bot-ranked-3". The trailing number is
 * globally unique per bot slot and recycled verbatim by respawnDeadBots
 * (FIX H9), so the derived name is stable across respawns and needs no
 * module-level counter state (the old nameCounters cycle shared 8 base names
 * across ~160 same-type bots, producing "Viper-0"/"Viper-8"/... spam on
 * leaderboards, and the ranked `(r-1) % 10` wrap produced clean duplicates).
 *
 * Mapping (injective over ALL id numbers):
 *   ranked, n ≤ pool size  → clean pool name ("Nemesis") — celebrity board
 *   otherwise              → "<Prefix> <Base>" (+ " II"/numeric marker when
 *                             the id number exceeds one full 192/480 cycle)
 * Returns null when the id has no trailing number (caller falls back).
 */
function deriveBotName(type: BotType, botId: string): string | null {
  const m = botId.match(/(\d+)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 0) return null;
  const bases = BOT_NAMES[type];
  // Ranked bots: id number r maps 1:1 to the clean pool (initial spawn uses
  // r = 1..config.ranked; respawn recycles the same id → same clean name —
  // no more "Apex-3" degradation). n > pool falls through to the prefix path.
  if (type === 'ranked' && n >= 1 && n <= bases.length) return bases[n - 1];
  const p = NAME_PREFIXES.length;
  const b = bases.length;
  const gen = Math.floor(n / (p * b));
  const name = `${NAME_PREFIXES[n % p]} ${bases[Math.floor(n / p) % b]}`;
  if (gen <= 0) return name;
  return gen <= NAME_GEN_MARKERS.length
    ? `${name} ${NAME_GEN_MARKERS[gen - 1]}`
    : `${name} ${gen}`;
}

// ─── Bot Spawn Mix ──────────────────────────────────────────────────────────

export interface BotSpawnConfig {
  predator: number; coiler: number; baiter: number;
  interceptor: number; grazer: number; trapper: number;
  ranked: number;
}

/** Default mix: 989 regular bots + 10 ranked = 999 bots + 1 player = 1000 entities
 *  Types scaled proportionally: grazers dominate (peaceful), trappers & predators are aggressive minority.
 *  Predator(160) Coiler(80) Baiter(120) Interceptor(120) Grazer(270) Trapper(239) Ranked(10) = 999 */
const DEFAULT_BOT_MIX: BotSpawnConfig = {
  predator: 160, coiler: 80, baiter: 120, interceptor: 120, grazer: 270, trapper: 239, ranked: 10,
};

// ─── Performance Constants ───────────────────────────────────────────────────

const MAX_FOOD_SAMPLE = 120;
const MAX_CLUSTER_SAMPLE = 150;

// ─── Ranges (defaults for easy arena — overridden per-arena via state.arenaConfig) ──

const DEFAULT_SIGHT_RANGE_SQ = 900 * 900;
const DEFAULT_FOOD_SEEK_RANGE_SQ = 1200 * 1200;
const CLUSTER_RANGE = 500;
const DEFAULT_WALL_BOUNDARY = SPAWN_RADIUS;
const DEFAULT_RETARGET_INTERVAL = 60;

// ─── Collision Avoidance Config ────────────────────────────────────────────
/** Personal space range — bots start repelling at this distance */
const PS_RANGE = 300;
/** Strong avoidance range — harder push within this distance */
const PS_STRONG = 120;
const PS_STRONG_SQ = PS_STRONG * PS_STRONG;
/** Default player flee range (overridden per-arena) */
const DEFAULT_PLAYER_FLEE_RANGE_SQ = 350 * 350;

// POPULATION RING (fix "bots are far from players" — owner 2026-11-28):
// lite-AI wander bots farther than BOT_PULL_RING (1700 px) from the nearest
// real player bias their wander HARD toward that player, so the bot crowd
// keeps flowing INTO the player's view instead of drifting at the edge of the
// screen. V2 measured too weak: ring 2500 px @ 0.45 pull left the 0-2500 px
// shell almost empty (respawns landed 1500-4200 px — off-screen). V3: ring
// 1700 px @ 0.8 pull + respawn ring 900-2800 px = bots visibly walk in.
// Bots inside 1700 px keep pure wander — they are already at the player's
// doorstep (personal-space repulsion keeps them from stacking on the head).
const BOT_PULL_RING_SQ = 1700 * 1700;
const BOT_PULL_STRENGTH = 0.55; // V4: was 0.8 — gentler pull = fewer funnel crashes

// ─── BOOST RATIONING (2026-12-03 owner directive: "95% of the bot should
// never boost") ──
// Fraction of bots FORBIDDEN from boosting, rolled once per bot at creation
// and hard-gated in getBotBoost(). NEON SERPENTS FEEL (owner 2026-12-10):
// lowered 0.95 → 0.5 so half the arena sprinters boost like the reference
// build's aggressive bots. The rest keep the cruise-only pacing.
export const BOT_NO_BOOST_FRACTION = 0.5;

// ── CLUMSY TIER (owner directive 2026-12-04 round 3: "bots still do not die
// easily" + "let Clumsy bots barely keep personal space — from 100px to 25px,
// body awareness halved (60px → 20px)") ──
// ~75% of bots roll clumsy=true ONCE at creation (was 50%). Clumsy bots get:
//   • reflexes only every OTHER tick (they react a frame late)
//   • head danger sight cut 130px → 5px (heads are invisible to them until
//     they are practically touching)
//   • NO head-intercept prediction (a crossing head is invisible to them)
//   • personal-space repulsion cut 300px → CLUMSY_PS_RANGE (25px) at half
//     strength — they only register crowding at point-blank (owner: "barely
//     keep personal space")
//   • body avoidance 120px → 20px — bodies register at touching distance
//   • body probe scan ~40px ahead (skilled: 150px+) — they see a body far
//     too late to dodge a cut-off
//   • escape steering half-hearted (lerp 0.4 vs 0.75) — escapes rarely complete
//   • lateral body guard 30px (skilled: 90px) — sideswipes connect
//   • coil-threat break at 30px heads / 15px bodies (skilled: 90/40)
//   • a steering mistake drift (~0.45-1.3 rad off-heading) every 2.3-5s,
//     held ~0.9-1.6s
//   • never picked as permanent hunters (hunters stay fully skilled)
// The other 25% keep the full skill set. Kills on clumsy bots come from
// THEIR OWN mistakes — the owner's "at least some of the bots" feel.
export const BOT_CLUMSY_FRACTION = 0.75;
/** Personal-space range for clumsy bots in runCollisionAvoidance (skilled
 *  bots keep PS_RANGE 300). Owner round 3: 100px → 25px — "barely keep
 *  personal space": they only sidestep at point-blank. */
const CLUMSY_PS_RANGE = 25;
/** Body-awareness range for clumsy bots in runCollisionAvoidance (skilled
 *  bots keep BODY_AVOID_RANGE 120). Owner round 3: 60px → 20px — bodies
 *  register at touching distance. */
const CLUMSY_BODY_RANGE = 20;

// ─── PER-PLAYER STALKER (2026-12-03 owner directive: "1 bot should always
// keep approaching each real player … within 15 sec of his spawning", and
// "not like if only 1 real player all bots should go to that single player —
// arena can handle 500 real players so plan accordingly") ──
// Design:
//   • EXACTLY ONE stalker per alive real player (not all bots → one player).
//   • Assignment sweep runs on the caller's cadence (game-server tick and
//     offline engine both sweep every 20 ticks = 1s at 20Hz — far inside the
//     owner's 15s budget; a player killed/reassigned stalkers gets a NEW one
//     within ~1s so engagement never stops).
//   • The stalker is the nearest FREE bot (aggressive personalities first:
//     predator/interceptor/coiler/baiter — their near-range AI actively
//     engages). Hunters are skipped (they already chase players globally).
//   • Stalkers approach from ANYWHERE on the map at NORMAL speed — they never
//     boost (boostAllowed forced false at assignment) and never hard-freeze
//     (getBotIsHunter() exempts them), so the encounter is constant, visible
//     and KILLABLE — the owner reports bots are currently too hard to kill.
//   • All OTHER bots keep their existing behavior: freeze beyond 4500px of
//     every player, drift within the 1700-4500px shell toward the NEAREST
//     player's orbit. With N players the pull distributes by per-bot nearest
//     player naturally — bots stay near real players without converging on a
//     single one.
const stalkerByPlayer = new Map<string, string>(); // playerSnakeId → botId

/** Personality preference for stalker assignment (near-range engagement). */
const STALKER_TYPE_PREF: BotType[] = ['predator', 'interceptor', 'coiler', 'baiter'];

// ── Stalker approach geometry ──
// ISSUE-2/4 FIX (owner 2026-12-05): the old implementation TELEPORTED the
// assigned stalker into a 350-600px ring around its player — re-anchoring
// EVERY 1s sweep while it stayed beyond 700px, and re-teleporting a fresh
// bot the moment the previous stalker died. That was the real "bot spawns
// next to me within a second of a death" the owner reported: a visible
// pop-in at 350-600px, well inside any viewport. The teleport machinery is
// REMOVED — the dedicated stalker assignment stays, but the bot now WALKS
// in from wherever it is (it never freezes and approaches at normal speed
// via the stalker steering that already exists), so every approach is
// visible, continuous and killable, and no bot ever materializes next to a
// real player. Engagement time is now distance-bound (the cost of the
// no-pop-in rule).
const STALKER_BOOST_FAR_SQ = 300 * 300; // boost only OUTSIDE this radius
// 300px cutoff (not 250) so the T52 anti-flicker release latch (≤12 ticks ≈
// 38px at boost speed) never bleeds boost into the 250px engagement ring.
const STALKER_CONTACT_SQ = 220 * 220; // steer-to-approach cutoff (fight range)

/**
 * [ISSUE-2/4] reanchorStalker REMOVED — it teleported the stalker into a
 * 350-600px ring around its player (a visible pop-in, and an instant
 * "replacement bot" the moment a stalker died — the exact behavior the
 * owner banned). The stalker now always walks its approach.
 */
void 0;

/**
 * Reconcile the per-player stalker registry with the live state.
 * Call every ~20 ticks (1s at 20Hz) BEFORE updateAllBotAI / the movement
 * loop's freeze precompute. Cost: O(bots) per sweep when every player
 * already has a stalker, O(players×bots) only when assignments are missing.
 */
export function updatePlayerStalkers(state: GameState): void {
  // 1) Release stale assignments: player gone/dead, bot gone/dead, or the
  //    bot's data no longer points back (recycled-id respawn safety).
  for (const [playerId, botId] of stalkerByPlayer) {
    const p = state.snakes.get(playerId);
    const b = state.snakes.get(botId);
    const d = b ? botStates.get(botId) : undefined;
    if (!p || !p.alive || p.isBot || !b || !b.alive || !b.isBot || !d || d.stalkerFor !== playerId) {
      if (d && d.stalkerFor === playerId) d.stalkerFor = null;
      stalkerByPlayer.delete(playerId);
    }
  }
  // 2) Assign one stalker for every alive real player without one.
  for (const [pid, p] of state.snakes) {
    if (p.isBot || !p.isPlayer || !p.alive) continue;
    if (stalkerByPlayer.has(pid)) continue;
    const px = p.path.headX;
    const py = p.path.headY;
    // Pass 0: nearest free AGGRESSIVE bot (engaging near-range AI).
    // Pass 1: fallback — any free non-hunter bot (grazer/trapper still
    // approach; the field stays alive even when aggressive bots run out,
    // e.g. 500 players vs 490 regular bots).
    let bestId: string | null = null;
    for (let pass = 0; pass < 2 && bestId === null; pass++) {
      let bestD = Infinity;
      for (const [bid, b] of state.snakes) {
        if (!b.isBot || !b.alive) continue;
        const d = botStates.get(bid);
        if (!d) continue;
        if ((d.stalkerFor !== null && d.stalkerFor !== undefined) || d.isHunter) continue;
        if (pass === 0 && STALKER_TYPE_PREF.indexOf(d.type) === -1) continue;
        const dd = distSq(b.path.headX, b.path.headY, px, py);
        if (dd < bestD) { bestD = dd; bestId = bid; }
      }
    }
    if (bestId) {
      stalkerByPlayer.set(pid, bestId);
      const d = botStates.get(bestId)!;
      d.stalkerFor = pid;
      // ISSUE-2/4: NO re-anchor teleport — the assigned bot walks its
      // approach from wherever it already is (see the stalker geometry
      // note above). Assignment already picks the NEAREST free bot.
    }
  }
  // 3) [ISSUE-2/4] The old every-sweep re-anchor teleport (stalker beyond
  //    700px → teleport into a 350-600px ring) is REMOVED. A stalker that
  //    falls behind simply keeps walking; if it dies, the next sweep
  //    assigns the nearest free bot, which also walks in — no pop-ins.
}

// PLAYER-ANCHORED RESPAWN (same fix): steady-state respawns come back INSIDE
// the action — within [900, 2800] px of a random live player, safe-checked —
// so the bot density around players keeps topping up just off-screen and
// walks in within 1-2 seconds. V2 used [1500, 4200] which landed off-screen.
const ANCHORED_RESPAWN_CHANCE = 0.8;
const ANCHORED_RESPAWN_ATTEMPTS = 25;
const ANCHORED_RESPAWN_MIN = 900;
const ANCHORED_RESPAWN_MAX = 2800;
// Initial mass fill ALSO anchors: ~1/3 of the starting bots spawn in a
// [900, 3200] px ring around the player — the arena looks alive from the
// first second while the majority of the population stays spread/frozen
// across the map (CPU guard: full-AI tier + collision cost scale with the
// near-player crowd, measured 87ms ticks at 55% anchored).
const ANCHORED_INITIAL_CHANCE = 0.32;
const ANCHORED_INITIAL_MIN = 900;
const ANCHORED_INITIAL_MAX = 3200;
/** Body proximity avoidance — steer away from any body segment within this range */
const BODY_AVOID_RANGE = 120;
const BODY_AVOID_RANGE_SQ = BODY_AVOID_RANGE * BODY_AVOID_RANGE;

// ─── Body Scanner Config (defaults — overridden per-arena) ─────────────────

const DEFAULT_BODY_SCAN_DIST = 180;       // px ahead to scan for body threats
const BODY_SCAN_CONE = Math.PI * 0.45; // 81° half-cone
const DEFAULT_HEAD_ON_RANGE = 250;        // px to detect head-on approach

// ─── Active Arena Config (set at the start of updateAllBotAI) ─────────────
// Type updaters and helper functions read from this instead of module constants.
let _ac: ArenaConfig | null = null;
function ac(): ArenaConfig {
  return _ac!;
}
// ─── Per-Type Food Aggression ───────────────────────────────────────────────
/** How aggressively the type chases food vs holds its heading.
 *  0 = pure forward (no food pull), 1 = full food chase */
const FOOD_AGRESSION: Record<BotType, number> = {
  predator: 0.4,
  coiler: 0.3,
  baiter: 0.5,
  interceptor: 0.4,
  grazer: 0.7,
  trapper: 0.3,
  ranked: 0.6,
};

// ─── Bot AI State ────────────────────────────────────────────────────────────

interface PredatorState {
  targetId: string | null;
  phase: 'seek' | 'approach' | 'cut' | 'cooldown';
  phaseTimer: number;
  cutDir: 1 | -1;
}

interface CoilerState {
  targetId: string | null;
  orbitDir: 1 | -1;
  orbitRadius: number;
  ticksOrbiting: number;
}

interface BaiterState {
  chaserId: string | null;
  chaseTicks: number;
  cooldown: number;
}

interface InterceptorState {
  watchId: string | null;
  prevAngle: number;
  angleChange: number;
  watchTicks: number;
  strikeCooldown: number;
}

interface TrapperState {
  centerX: number;
  centerY: number;
  arcAngle: number;
  arcDir: 1 | -1;
  arcRadius: number;
  arcProgress: number;
}

interface RankedState {
  /** This bot's rank (1-10) — determines score tier and spacing */
  rank: number;
  /** Desired home sector angle (radians) — spread bots around the map */
  homeAngle: number;
  /** Home orbit radius from center */
  homeRadius: number;
  /** Wandering within home sector */
  sectorWanderAngle: number;
  sectorWanderTimer: number;
}

interface BodyThreat {
  avoidAngle: number;
  severity: number; // 0 (far) → 1 (touching)
}

// ─── V3 COILED STATE (owner 2026-11-28: "if i coil them they should not hit
// my body — they should keep curling in coil until they die or player die") ─
// When a bot detects it is ENCLOSED by a surrounding body wall (the classic
// player coil), it stops trying to ram through the wall and instead ORBITS:
// a steady tight curl (turn circle ≈ its own minimum turn radius) that keeps
// the head along the inside of the coil — exactly like a skilled player
// circling inside a trap waiting for a gap. It keeps curling until the wall
// opens (escape ray finds a clear channel) or it dies to a tightening coil.
interface CoiledState {
  active: boolean;
  dir: 1 | -1;            // curl direction (side with more open space)
  detectTimer: number;    // ticks until next enclosure re-check
  escapeTimer: number;    // ticks until next escape-channel probe
  /** V5.4: ticks the coil is FORBIDDEN from re-entering after an emergency
   *  break — without it the 12-tick detect cycle re-coiled the bot inside
   *  the same danger zone and it died orbiting blind again. */
  suppressTicks: number;
}

// ─── V3 CROWD OFFSET (natural gathering) ──────────────────────────────────
// Pull-ring bots head to a slowly rotating point AROUND the player (radius
// 500-1400 px) instead of the player's exact head — bots gather like a real
// crowd instead of forming a conga line onto the player.
interface CrowdOffset {
  angle: number;   // orbit angle around the player
  radius: number;  // orbit radius 500-1400 px
  timer: number;   // ticks until the orbit point drifts
}

interface BotAIData {
  type: BotType;
  targetAngle: number;   // smoothed output → snake.targetAngle
  wantBoost: boolean;
  retargetTimer: number;
  wanderAngle: number;
  wanderChangeTimer: number;
  /** Whether this bot permanently hunts the player (rolled on spawn) */
  isHunter: boolean;
  // ── BOOST RATIONING (2026-12-03 owner directive: "95% of the bot should
  // never boost") ──
  // Rolled ONCE at creation. When false, getBotBoost() returns false no
  // matter what any AI layer requested — the bot can never gain boost speed.
  // Only BOT_ALLOWED_BOOST_FRACTION (5%) of bots roll true.
  boostAllowed: boolean;
  // ── CLUMSY TIER (owner 2026-12-03): rolled ONCE at creation ──
  clumsy: boolean;
  /** Ticks left in the current steering-mistake drift (clumsy bots) */
  mistakeTicks?: number;
  /** Heading offset applied during the mistake drift */
  mistakeAngle?: number;
  /** Tick when the next mistake drift may start */
  nextMistakeAt?: number;
  // ── PER-PLAYER STALKER (2026-12-03 owner directive) ──
  // Player snake id this bot is DEDICATED to approaching (null = none).
  // Assigned by updatePlayerStalkers() — exactly one engagement bot per real
  // player, re-verified every sweep. Stalkers approach at NORMAL speed
  // (boostAllowed forced false) and never hard-freeze.
  stalkerFor?: string | null;
  /** Active burst ticks for paced boosting */
  boostBurstTicks?: number;
  /** Cooldown ticks before next boost burst */
  boostCooldownTicks?: number;
  // ── T52 ANTI-FLICKER LATCH (debounced getBotBoost output) ──
  // Live-measured (raw WS harness, practice-hard): a bot's wantBoost flips
  // ON<->OFF every few AI ticks when its decision condition hovers on its
  // threshold (defensive severity > 0.7, guard/hunter re-acquisition…).
  // Speed then alternates 2<->4 px/tick within 100-150ms — server-authoritative
  // start-stop jitter, 4.4× more frequent while turning (9.6% of turn
  // intervals vs 2.2% straight) — the exact "bots jitter/start-stop only when
  // they turn" report. The latch commits a requested switch only after the
  // request has persisted (asymmetric: fast to engage, slower to release),
  // so rapid oscillation never reaches moveSnake while real sustained
  // decisions pass through essentially unchanged.
  /** Currently latched boost phase fed to moveSnake */
  boostPhaseOn?: boolean;
  /** Consecutive ticks the raw request has disagreed with the latched phase */
  boostConfirmLen?: number;
  /** V5: latched "body inside 220px" flag — lite-AI bots sample deep EVERY
   *  tick while hot (a body that slipped between coarse samples gets caught
   *  on the very next tick instead of two ticks later). */
  liteHot?: boolean;
  /** V5.2 PANIC LATCH: ticks remaining where goal steering (food / hunt /
   *  pull-ring) is SUPPRESSED because the emergency reflex is escaping a
   *  body. Without it the personality re-anchored the bot onto the same food
   *  orb next to the threat every AI tick and the escape never completed —
   *  measured: bots circled threats at 0.035 rad/tick (8x below their max
   *  turn rate) while the kill distance closed 37px → 7px. */
  panicTicks?: number;
  /** V5.3 THREAT MEMORY: position of the danger source that triggered the
   *  emergency escape, remembered for ~2s AFTER the panic latch expires.
   *  Without it the personality re-anchored the bot onto the same contested
   *  food cluster the moment the latch expired and the escape spiralled
   *  (death audit: same-age spawn-cluster pairs converging on one orb). */
  threatMemoX?: number;
  threatMemoY?: number;
  threatMemoTick?: number;
  // ── ISSUE-2 WALK-IN GRACE (owner 2026-12-05: "bots should spawn near the
  //  boundary then move toward real players or bots") ──
  //  Boundary-spawned bots sit far beyond BOT_FREEZE_DIST (4500px) of every
  //  player — the freeze would nail them in place at the rim forever. This
  //  stamp exempts them from ALL freeze gates (movement + AI + reflex) for
  //  WALK_IN_GRACE_MS, during which the existing pull-ring steering drives
  //  them inward toward the players. Grace expires well inside the arena.
  walkInUntilMs?: number;
  predator?: PredatorState;
  coiler?: CoilerState;
  baiter?: BaiterState;
  interceptor?: InterceptorState;
  trapper?: TrapperState;
  ranked?: RankedState;
  coiled?: CoiledState;
  crowd?: CrowdOffset;
}

// ─── Module-level State ─────────────────────────────────────────────────────

const botStates = new Map<string, BotAIData>();

export function getBotData(snakeId: string): BotAIData | undefined {
  return botStates.get(snakeId);
}
function setBotData(snakeId: string, data: BotAIData): void {
  botStates.set(snakeId, data);
}

/** ISSUE-2: true while this bot is inside its walk-in grace (boundary spawn
 *  exemption from the freeze gates). Exported for the engine/server movement
 *  loops — the same gates that check getBotIsHunter(). */
export function botWalkInActive(snakeId: string): boolean {
  const d = botStates.get(snakeId);
  return !!d && (d.walkInUntilMs ?? 0) > nowMs();
}

function walkInActive(d: BotAIData): boolean {
  return (d.walkInUntilMs ?? 0) > nowMs();
}
function removeBotData(snakeId: string): void {
  botStates.delete(snakeId);
}

// ─── Utility ─────────────────────────────────────────────────────────────────

function angleTo(x1: number, y1: number, x2: number, y2: number): number {
  return Math.atan2(y2 - y1, x2 - x1);
}

function distSq(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1; const dy = y2 - y1;
  return dx * dx + dy * dy;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Signed shortest angle difference from a to b, in [-PI, PI] */
function angleDiff(a: number, b: number): number {
  return normalizeAngle(b - a);
}

/** V5: trailing-number parity of a snake id — a deterministic per-bot coin.
 *  Used to split dodge sides between a meeting pair so they never
 *  mirror-dodge into each other (classic avoidance collapse). */
function idParity(id: string): number {
  const m = id.match(/(\d+)$/);
  return m ? parseInt(m[1], 10) & 1 : (id.length & 1);
}

// ─── Food Scanning ──────────────────────────────────────────────────────
// PERF: When _foodHash is set, uses spatial queries (O(k) nearby items)
// instead of random sampling from the full 50K array (O(120) random reads).

const _sampleBuf: FoodOrb[] = [];
function sampleFood(foods: FoodOrb[], maxCount: number): FoodOrb[] {
  const len = foods.length;
  if (len <= maxCount) return foods;
  const buf = _sampleBuf;
  if (buf.length < maxCount) {
    for (let i = buf.length; i < maxCount; i++) buf.push(foods[0]);
  }
  for (let i = 0; i < maxCount; i++) {
    buf[i] = foods[(Math.random() * len) | 0];
  }
  return buf;
}

function findNearestFood(
  hx: number, hy: number, foods: FoodOrb[], maxDistSq: number,
): { x: number; y: number; distSq: number } | null {
  // PERF: Use spatial hash when available — instant nearby food lookup.
  if (_foodHash) {
    const maxDist = Math.sqrt(maxDistSq);
    const nearby = _foodHash.query(hx, hy, maxDist);
    let best: { x: number; y: number; distSq: number } | null = null;
    for (let i = 0; i < nearby.length; i++) {
      const s = nearby[i];
      const dSq = (s.x - hx) * (s.x - hx) + (s.y - hy) * (s.y - hy);
      if (dSq < maxDistSq && (!best || dSq < best.distSq)) {
        best = { x: s.x, y: s.y, distSq: dSq };
      }
    }
    return best;
  }
  // Fallback: random sampling (when foodHash not set)
  const sampled = sampleFood(foods, MAX_FOOD_SAMPLE);
  let best: { x: number; y: number; distSq: number } | null = null;
  for (let i = 0; i < sampled.length; i++) {
    const f = sampled[i];
    const dSq = distSq(hx, hy, f.x, f.y);
    if (dSq < maxDistSq && (!best || dSq < best.distSq)) {
      best = { x: f.x, y: f.y, distSq: dSq };
    }
  }
  return best;
}

function findFoodCluster(
  hx: number, hy: number, foods: FoodOrb[], radius: number,
  avoidX?: number, avoidY?: number,
): { x: number; y: number } | null {
  // PERF: Use spatial hash when available.
  if (_foodHash) {
    const nearby = _foodHash.query(hx, hy, radius);
    let sumX = 0, sumY = 0, count = 0;
    for (let i = 0; i < nearby.length; i++) {
      const s = nearby[i];
      const dSq = (s.x - hx) * (s.x - hx) + (s.y - hy) * (s.y - hy);
      if (dSq < radius * radius) {
        // V5.3 THREAT MEMORY: skip orbs inside the remembered danger zone —
        // steering back into the exact area the emergency reflex just fled
        // is what re-created the food-anchor spiral after every escape.
        if (avoidX !== undefined && avoidY !== undefined) {
          const aSq = (s.x - avoidX) * (s.x - avoidX) + (s.y - avoidY) * (s.y - avoidY);
          if (aSq < 260 * 260) continue;
        }
        sumX += s.x; sumY += s.y; count++;
      }
    }
    if (count < 3) return null;
    return { x: sumX / count, y: sumY / count };
  }
  // Fallback: random sampling
  const sampled = sampleFood(foods, MAX_CLUSTER_SAMPLE);
  const rSq = radius * radius;
  let sumX = 0, sumY = 0, count = 0;
  for (let i = 0; i < sampled.length; i++) {
    const f = sampled[i];
    if (distSq(hx, hy, f.x, f.y) < rSq) {
      if (avoidX !== undefined && avoidY !== undefined) {
        const aSq = (f.x - avoidX) * (f.x - avoidX) + (f.y - avoidY) * (f.y - avoidY);
        if (aSq < 260 * 260) continue;
      }
      sumX += f.x; sumY += f.y; count++;
    }
  }
  if (count < 3) return null;
  return { x: sumX / count, y: sumY / count };
}

/** V5.3: active threat-memo position for this bot, or null when expired. */
function activeThreatMemo(data: BotAIData, tickCount: number): { x: number; y: number } | null {
  if (data.threatMemoTick !== undefined && data.threatMemoTick > tickCount &&
      data.threatMemoX !== undefined && data.threatMemoY !== undefined) {
    return { x: data.threatMemoX, y: data.threatMemoY };
  }
  return null;
}

// ─── Snake Scanning ─────────────────────────────────────────────────────────

function findNearestSnake(
  snake: Snake, snakes: Map<string, Snake>, maxDistSq: number, headHash: SpatialHash,
): { id: string; x: number; y: number; score: number; distSq: number; angle: number } | null {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const maxDist = Math.sqrt(maxDistSq);
  const nearby = headHash.query(hx, hy, maxDist);
  let best: { id: string; x: number; y: number; score: number; distSq: number; angle: number } | null = null;
  for (let i = 0; i < nearby.length; i++) {
    const s = nearby[i];
    const id = s.id as string;
    if (id === snake.id) continue;
    const other = snakes.get(id);
    if (!other || !other.alive) continue;
    const dSq = distSq(hx, hy, s.x, s.y);
    if (dSq < maxDistSq && (!best || dSq < best.distSq)) {
      best = { id, x: s.x, y: s.y, score: other.score, distSq: dSq, angle: other.angle };
    }
  }
  return best;
}

// ============================================================================
// SHARED SYSTEM 1: Body-Ahead Scanner
// ============================================================================
// Scans forward along the bot's movement direction for body segments.
// Only checks snakes whose heads are within 2× scan distance (quick reject).
// Checks every 2nd body point for performance.

function scanBodyAhead(
  snake: Snake,
  snakes: Map<string, Snake>,
  headHash: SpatialHash,
  scanDist = DEFAULT_BODY_SCAN_DIST,
  scanCone = BODY_SCAN_CONE,
): BodyThreat | null {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const myAngle = snake.angle;
  const scanDistSq = scanDist * scanDist;
  const headRange = scanDist * 2.5;

  // P1 OPTIMIZATION: Use spatial hash instead of O(n) full snake iteration.
  // With 999 bots on a 58K×58K map, PS_RANGE=300, cell=100px, each query
  // returns ~3-8 neighbors instead of scanning all 999 snakes.
  // Total: 999 × ~6 = 6K iterations instead of 999 × 999 = 1M.
  type SnakeDist = { snake: Snake; distSq: number };
  const nearby: SnakeDist[] = [];
  const heads = headHash.query(hx, hy, headRange);
  for (let hi = 0; hi < heads.length; hi++) {
    const h = heads[hi];
    const otherId = h.id as string;
    if (otherId === snake.id) continue;
    const other = snakes.get(otherId);
    if (!other || !other.alive) continue;
    const dx = h.x - hx;
    const dy = h.y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq <= headRange * headRange) nearby.push({ snake: other, distSq: dSq });
  }
  // Sort by head distance, keep only 3 nearest
  nearby.sort((a, b) => a.distSq - b.distSq);
  const scanList = nearby.length > 3 ? nearby.slice(0, 3) : nearby;

  let closestDist = scanDist + 1;
  let closestFleeAngle = 0;

  for (const { snake: other } of scanList) {
    const len = other.path.length;
    // Check every 2nd body point (6px spacing at BASE_SPEED=3)
    for (let i = 2; i < len; i += 2) {
      const bx = other.path.getX(i);
      const by = other.path.getY(i);
      const dx = bx - hx;
      const dy = by - hy;
      const dSq = dx * dx + dy * dy;

      if (dSq > scanDistSq || dSq < 1) continue;

      // Is this point in my forward cone?
      const angleToPoint = Math.atan2(dy, dx);
      const aDiff = Math.abs(normalizeAngle(angleToPoint - myAngle));
      if (aDiff > scanCone) continue;

      const d = Math.sqrt(dSq);
      if (d < closestDist) {
        closestDist = d;
        // Flee: steer away from the body point
        closestFleeAngle = Math.atan2(-dy, -dx);
      }
    }
  }

  if (closestDist > scanDist) return null;

  return {
    avoidAngle: closestFleeAngle,
    severity: Math.max(0, 1 - closestDist / scanDist),
  };
}

// ============================================================================
// SHARED SYSTEM 2: Head-On Avoidance
// ============================================================================
// Detects heads approaching head-on (both moving toward each other).
// Steers perpendicular to avoid.

function checkHeadOnThreat(
  snake: Snake,
  snakes: Map<string, Snake>,
  headHash: SpatialHash,
): BodyThreat | null {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const myVx = Math.cos(snake.angle) * snake.speed;
  const myVy = Math.sin(snake.angle) * snake.speed;
  const rangeSq = ac().headOnRange * ac().headOnRange;

  let bestThreat: BodyThreat | null = null;

  // P1 OPTIMIZATION: Use spatial hash instead of O(n) full iteration.
  const heads = headHash.query(hx, hy, ac().headOnRange);
  for (let hi = 0; hi < heads.length; hi++) {
    const h = heads[hi];
    const otherId = h.id as string;
    if (otherId === snake.id) continue;
    const other = snakes.get(otherId);
    if (!other || !other.alive) continue;

    const dx = h.x - hx;
    const dy = h.y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq > rangeSq || dSq < 1) continue;

    const d = Math.sqrt(dSq);

    // Are we converging? Check relative velocity toward each other.
    const ovx = Math.cos(other.angle) * other.speed;
    const ovy = Math.sin(other.angle) * other.speed;
    const relVx = myVx - ovx;
    const relVy = myVy - ovy;
    const approachSpeed = (relVx * dx + relVy * dy) / d;
    // V5: 0.5 → 0.35 — slower-converging heads (turning/boost-releasing
    // snakes) were invisible to head-on detection and T-boned victims.
    if (approachSpeed < BASE_SPEED * 0.35) continue; // Not converging fast enough

    // Is the other head roughly ahead of me? (within 60°)
    const angleToThem = Math.atan2(dy, dx);
    const aDiff = Math.abs(normalizeAngle(angleToThem - snake.angle));
    if (aDiff > Math.PI / 3) continue;

    const severity = 1 - (d / ac().headOnRange);
    if (!bestThreat || severity > bestThreat.severity) {
      // V5: pick the side requiring less turn; when both sides are similar,
      // split deterministically by id parity so two bots meeting head-on do
      // NOT mirror-dodge into the same side (classic avoidance collapse).
      const perpLeft = normalizeAngle(angleToThem + Math.PI / 2);
      const perpRight = normalizeAngle(angleToThem - Math.PI / 2);
      const diffL = Math.abs(normalizeAngle(perpLeft - snake.angle));
      const diffR = Math.abs(normalizeAngle(perpRight - snake.angle));
      const goLeft = Math.abs(diffL - diffR) > 0.25
        ? diffL < diffR
        : idParity(snake.id) === 0; // even → left, odd → right
      bestThreat = { avoidAngle: goLeft ? perpLeft : perpRight, severity };
    }
  }

  return bestThreat;
}

// ============================================================================
// SHARED SYSTEM 2b: V5 HEAD-INTERCEPT PREDICTION
// ============================================================================
// The old brain only reacted to where things ARE. Two bots converging on the
// same spot both steered in and rammed — neither saw the collision 0.3-0.5s
// before it happened. This pass projects each nearby foreign head forward
// along ITS heading at ITS speed, projects THIS bot forward along its
// heading, and flags the first future tick where the two cross inside kill
// distance. The dodge is perpendicular to the intercept with a deterministic
// id-parity side split so both bots of a pair break OPPOSITE ways.

const HEAD_INTERCEPT_RANGE = 560;
const HEAD_INTERCEPT_TICKS = [8, 16, 24];

function scanHeadIntercept(snake: Snake, state: GameState): BodyThreat | null {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const heads = _aiHeadHash.query(hx, hy, HEAD_INTERCEPT_RANGE);
  let best: BodyThreat | null = null;
  for (let i = 0; i < heads.length; i++) {
    const oid = heads[i].id as string;
    if (oid === snake.id) continue;
    const other = state.snakes.get(oid);
    if (!other || !other.alive) continue;
    const ohx = heads[i].x;
    const ohy = heads[i].y;
    const dSq = (ohx - hx) * (ohx - hx) + (ohy - hy) * (ohy - hy);
    if (dSq > HEAD_INTERCEPT_RANGE * HEAD_INTERCEPT_RANGE || dSq < 1) continue;
    const mySpeed = snake.speed || BASE_SPEED;
    const gap = computeBodyRadius(other.score) + snake.bodyRadius + 16;
    for (let k = 0; k < HEAD_INTERCEPT_TICKS.length; k++) {
      const K = HEAD_INTERCEPT_TICKS[k];
      // Their future head (straight projection at their current speed)
      const fx = ohx + Math.cos(other.angle) * other.speed * K;
      const fy = ohy + Math.sin(other.angle) * other.speed * K;
      // My future head (straight projection at my current speed)
      const mx = hx + Math.cos(snake.angle) * mySpeed * K;
      const my = hy + Math.sin(snake.angle) * mySpeed * K;
      const ddx = fx - mx;
      const ddy = fy - my;
      if (ddx * ddx + ddy * ddy < gap * gap) {
        // Intercept K ticks ahead — the sooner, the scarier.
        const severity = 0.85 - K * 0.018; // K=8 → 0.71 … K=24 → 0.42
        // Dodge perpendicular to the intercept bearing; side chosen by
        // id-parity XOR so both bots of the pair break opposite ways.
        const away = Math.atan2(hy - fy, hx - fx);
        const perpL = normalizeAngle(away + Math.PI / 2);
        const perpR = normalizeAngle(away - Math.PI / 2);
        const sameParity = idParity(snake.id) === idParity(oid);
        const a = sameParity ? perpL : perpR;
        if (!best || severity > best.severity) best = { avoidAngle: a, severity };
        break; // earliest intercept for this head is enough
      }
    }
  }
  return best;
}

// ============================================================================
// SHARED SYSTEM 3: Wall Avoidance (distance-proportional)
// ============================================================================
// Blend ramps from 5% at 600px margin to 90% at wall edge.
// No more flat 50/50 fighting near boundaries.

// FIX OFF-7/O5: nearest REAL PLAYER within sight range. Replaces the
// unconditional state.player preference (distSq 0) that made bots sense you
// through walls and — in multiplayer arenas — made every predator/coiler/
// interceptor dogpile whoever joined LAST (state.player is overwritten on
// every join) while other humans were never targeted.
function findNearestPlayerSnake(
  snake: Snake, state: GameState, sightRangeSq: number,
): { id: string; x: number; y: number; distSq: number; score: number; angle: number } | null {
  let best: { id: string; x: number; y: number; distSq: number; score: number; angle: number } | null = null;
  let bestSq = sightRangeSq;
  for (const [, s] of state.snakes) {
    if (!s.alive || !s.isPlayer || s.id === snake.id) continue;
    const dx = s.path.headX - snake.path.headX;
    const dy = s.path.headY - snake.path.headY;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestSq) {
      bestSq = dSq;
      best = { id: s.id, x: s.path.headX, y: s.path.headY, distSq: dSq, score: s.score, angle: s.angle };
    }
  }
  return best;
}

function wallAvoidAngle(x: number, y: number, currentAngle: number, boundary: number): number {
  // FIX OFF-2: the old test was AXIS-ALIGNED (x > boundary - margin) but the
  // arena boundary is a CIRCLE — on diagonal headings the wall check fired
  // never or far too late (~58% of headings got zero warning), so bots
  // splatted into the pulsing ring and ringed the map diagonals with
  // corpse food. Radial distance works for every heading.
  const margin = 1500; // larger margin for 29000px map
  const dist = Math.sqrt(x * x + y * y);
  const penetration = (dist - (boundary - margin)) / margin;
  if (penetration <= 0) return currentAngle;
  // Blend: 0.05 at edge of margin → 0.9 at wall, shortest-path angle slerp
  // (FIX OFF-8: numeric angle averaging wrapped the wrong way near ±π,
  // producing sudden U-turns INTO the wall)
  const blend = 0.05 + 0.85 * Math.min(penetration, 1);
  const avoidAngle = Math.atan2(-y, -x);
  return lerpAngle(currentAngle, avoidAngle, blend);
}

// ============================================================================
// SHARED SYSTEM 4: Forward-Biased Steering
// ============================================================================
// No bot-level smoothing — engine steering is direct.
// Blends 60% current heading + 40% desired direction so bots hold their line
// like real players instead of instantly snapping to new targets.

function steerToward(data: BotAIData, desiredAngle: number, bias = 0.6): void {
  // P0 FIX #3: Dampen target angle changes to prevent snap turns.
  // 0.20 (~11.5°) — middle ground: smoother than original 0.26 (15°) but
  // not as sluggish as 0.15 (8.5°) which over-dampened bot turning.
  const MAX_TARGET_CHANGE = 0.20; // ~11.5 degrees
  let newAngle = normalizeAngle(
    data.targetAngle * bias + desiredAngle * (1 - bias),
  );
  let diff = newAngle - data.targetAngle;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // shortest path
   if (Math.abs(diff) > MAX_TARGET_CHANGE) {
    newAngle = data.targetAngle + Math.sign(diff) * MAX_TARGET_CHANGE;
  }
  data.targetAngle = newAngle;
}

/** Same as steerToward but with per-type food aggression bias */
function steerToFoodBias(data: BotAIData, desiredAngle: number, type: BotType): void {
  // P0 FIX #3: Same 11.5° dampening as steerToward (middle ground)
  const MAX_TARGET_CHANGE = 0.20;
  const foodBias = 1.0 - FOOD_AGRESSION[type] * 0.5;
  let newAngle = normalizeAngle(
    data.targetAngle * foodBias + desiredAngle * (1 - foodBias),
  );
  let diff = newAngle - data.targetAngle;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  if (Math.abs(diff) > MAX_TARGET_CHANGE) {
    newAngle = data.targetAngle + Math.sign(diff) * MAX_TARGET_CHANGE;
  }
  data.targetAngle = newAngle;
}

// ─── Shared: Set angle to food or wander ────────────────────────────────────

function steerToFood(snake: Snake, data: BotAIData, state: GameState): void {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const memo = activeThreatMemo(data, state.tickCount);
  const cluster = findFoodCluster(hx, hy, state.foods, CLUSTER_RANGE, memo?.x, memo?.y);
  if (cluster) {
    steerToFoodBias(data, angleTo(hx, hy, cluster.x, cluster.y), data.type);
  } else {
    const food = findNearestFood(hx, hy, state.foods, ac().foodSeekRangeSq);
    steerToFoodBias(data, food ? angleTo(hx, hy, food.x, food.y) : data.wanderAngle, data.type);
  }
  data.wantBoost = false;
}

function steerToWander(data: BotAIData, snake: Snake, biasX?: number, biasY?: number, biasStrength = 0): void {
  if (data.wanderChangeTimer <= 0) {
    // ±0.15 rad (±8.6°) gentle drift — not the old ±0.6 rad jerks
    data.wanderAngle += (Math.random() - 0.5) * 0.3;
    data.wanderChangeTimer = 120 + Math.floor(Math.random() * 240);
  }
  let steerAngle = data.wanderAngle;
  if (biasStrength > 0 && biasX !== undefined && biasY !== undefined &&
      Number.isFinite(biasX) && Number.isFinite(biasY)) {
    const biasAngle = Math.atan2(biasY - snake.path.headY, biasX - snake.path.headX);
    steerAngle = lerpAngle(data.wanderAngle, biasAngle, biasStrength);
  }
  steerToward(data, steerAngle);
  data.wantBoost = false;
}

// ============================================================================
// TYPE 1: PREDATOR — Race ahead, cut across path
// ============================================================================
// Phases: seek → approach → cut → cooldown

function updatePredator(snake: Snake, data: BotAIData, state: GameState): void {
  const ps = data.predator!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // ── COOLDOWN: eat food, don't chase ──
  if (ps.phase === 'cooldown') {
    ps.phaseTimer--;
    if (ps.phaseTimer <= 0) ps.phase = 'seek';
    steerToFood(snake, data, state);
    return;
  }

  // ── SEEK: find a target ──
  if (ps.phase === 'seek') {
    if (data.retargetTimer > 0) { data.retargetTimer--; steerToFood(snake, data, state); return; }
    data.retargetTimer = ac().retargetInterval;
    // FIX OFF-7/O5: nearest real player within SIGHT (was: unconditional
    // state.player preference with distSq 0 — wall-hacks + multiplayer dogpile)
    let target = findNearestPlayerSnake(snake, state, ac().sightRangeSq);
    if (!target) {
      target = findNearestSnake(snake, state.snakes, ac().sightRangeSq, _aiHeadHash);
    }
    if (!target || target.id === snake.id) { steerToFood(snake, data, state); return; }
    ps.targetId = target.id;
    ps.phase = 'approach';
    ps.phaseTimer = 0;
    return;
  }

  // ── APPROACH: get ahead of target's predicted path ──
  if (ps.phase === 'approach') {
    const target = state.snakes.get(ps.targetId!);
    if (!target || !target.alive) { ps.phase = 'seek'; data.retargetTimer = 10; return; }

    // Predict where target will be
    const predictTicks = 45;
    const futureX = target.path.headX + Math.cos(target.angle) * BASE_SPEED * predictTicks;
    const futureY = target.path.headY + Math.sin(target.angle) * BASE_SPEED * predictTicks;
    // Aim well ahead of the predicted position
    const aimX = futureX + Math.cos(target.angle) * 120;
    const aimY = futureY + Math.sin(target.angle) * 120;

    // Am I ahead of the target?
    const toBotX = hx - target.path.headX;
    const toBotY = hy - target.path.headY;
    const tvx = Math.cos(target.angle);
    const tvy = Math.sin(target.angle);
    const aheadness = toBotX * tvx + toBotY * tvy; // positive = ahead
    const perpDist = Math.abs(toBotX * tvy - toBotY * tvx);

    if (aheadness > 30 && perpDist < 200) {
      // Ahead enough — start cutting
      ps.phase = 'cut';
      ps.phaseTimer = 0;
      // Pick cut direction: whichever side requires less turning
      const cutLeft = normalizeAngle(target.angle + Math.PI / 2);
      const cutRight = normalizeAngle(target.angle - Math.PI / 2);
      ps.cutDir = Math.abs(normalizeAngle(cutLeft - snake.angle)) < Math.abs(normalizeAngle(cutRight - snake.angle)) ? 1 : -1;
      return;
    }

    // Steer toward aim point
    steerToward(data, angleTo(hx, hy, aimX, aimY));
    data.wantBoost = aheadness < 0; // boost only if behind
    ps.phaseTimer++;

    // Timeout — give up and cooldown
    if (ps.phaseTimer > 200) { ps.phase = 'cooldown'; ps.phaseTimer = 120; }
    return;
  }

  // ── CUT: turn perpendicular across target's path ──
  if (ps.phase === 'cut') {
    const target = state.snakes.get(ps.targetId!);
    if (!target || !target.alive) { ps.phase = 'cooldown'; ps.phaseTimer = 90; return; }

    const cutAngle = normalizeAngle(target.angle + ps.cutDir * Math.PI * 0.55);
    steerToward(data, cutAngle);
    data.wantBoost = true;
    ps.phaseTimer++;

    if (ps.phaseTimer > 35) { ps.phase = 'cooldown'; ps.phaseTimer = 120; }
    return;
  }
}

// ============================================================================
// TYPE 2: COILER — Circle target, tighten the noose
// ============================================================================

function updateCoiler(snake: Snake, data: BotAIData, state: GameState): void {
  const cs = data.coiler!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // Find or validate target
  if (data.retargetTimer <= 0) {
    data.retargetTimer = ac().retargetInterval * 2;
    // FIX OFF-7/O5: nearest real player within SIGHT (see findNearestPlayerSnake)
    let target = findNearestPlayerSnake(snake, state, ac().sightRangeSq);
    if (!target) target = findNearestSnake(snake, state.snakes, ac().sightRangeSq, _aiHeadHash);
    if (target && target.id !== snake.id) {
      cs.targetId = target.id;
      cs.orbitDir = Math.random() < 0.5 ? 1 : -1;
      cs.orbitRadius = 200 + Math.random() * 100;
      cs.ticksOrbiting = 0;
    } else {
      cs.targetId = null;
    }
  }

  if (!cs.targetId) { steerToFood(snake, data, state); return; }

  const target = state.snakes.get(cs.targetId);
  if (!target || !target.alive) { cs.targetId = null; steerToFood(snake, data, state); return; }

  const tx = target.path.headX;
  const ty = target.path.headY;
  const d = Math.sqrt(distSq(hx, hy, tx, ty));

  // If too far, close in first
  if (d > cs.orbitRadius * 1.5) {
    steerToward(data, angleTo(hx, hy, tx, ty));
    data.wantBoost = d > cs.orbitRadius * 2;
    return;
  }

  // Orbit: steer perpendicular to direction-to-target
  const angleToTarget = angleTo(hx, hy, tx, ty);
  const orbitAngle = normalizeAngle(angleToTarget + cs.orbitDir * Math.PI / 2);
  steerToward(data, orbitAngle);
  data.wantBoost = false;

  cs.ticksOrbiting++;
  // Gradually tighten (reduce radius by 0.5px per tick, min 60px)
  if (cs.orbitRadius > 60) cs.orbitRadius -= 0.5;

  // If target escaped far, reset
  if (d > 500) { cs.targetId = null; }
}

// ============================================================================
// TYPE 3: BAITER — Fake flee, then cut across when chaser commits
// ============================================================================

function updateBaiter(snake: Snake, data: BotAIData, state: GameState): void {
  const bs = data.baiter!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const tailAngle = normalizeAngle(snake.angle + Math.PI); // behind me

  // Cooldown
  if (bs.cooldown > 0) {
    bs.cooldown--;
    bs.chaserId = null;
    bs.chaseTicks = 0;
    steerToFood(snake, data, state);
    return;
  }

  // P1 FIX #4: Use spatial hash instead of iterating ALL snakes (O(N) → O(k)).
  // Only check snakes within 400px — same as the distance filter below.
  let chaserDist = Infinity;
  let chaserId: string | null = null;
  let chaserAngle = 0;
  const nearby = _aiHeadHash.query(hx, hy, 400);
  for (let ni = 0; ni < nearby.length; ni++) {
    const otherId = nearby[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive) continue;

    const dx = nearby[ni].x - hx;
    const dy = nearby[ni].y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq > 400 * 400) continue;

    // Is this snake behind me? (within 60° of my tail direction)
    const angleToOther = Math.atan2(dy, dx);
    const aDiff = Math.abs(normalizeAngle(angleToOther - tailAngle));
    if (aDiff > Math.PI / 3) continue;

    // Is it approaching?
    const relVx = Math.cos(other.angle) * other.speed - Math.cos(snake.angle) * snake.speed;
    const relVy = Math.sin(other.angle) * other.speed - Math.sin(snake.angle) * snake.speed;
    const approachSpeed = (relVx * dx + relVy * dy) / Math.sqrt(dSq);
    if (approachSpeed < BASE_SPEED * 0.3) continue;

    const d = Math.sqrt(dSq);
    if (d < chaserDist) {
      chaserDist = d;
      chaserId = otherId;
      chaserAngle = angleToOther;
    }
  }

  if (chaserId && chaserId === bs.chaserId) {
    bs.chaseTicks++;
  } else if (chaserId) {
    bs.chaserId = chaserId;
    bs.chaseTicks = 0;
  } else {
    bs.chaserId = null;
    bs.chaseTicks = 0;
  }

  // After 120+ ticks of being chased, CUT!
  if (bs.chaseTicks > 120) {
    // Cut across the chaser's path
    // FIX (TS): bs.chaserId is string|null — guard before Map.get
    const chaser = bs.chaserId ? state.snakes.get(bs.chaserId) : null;
    if (chaser && chaser.alive) {
      const cutLeft = normalizeAngle(chaser.angle + Math.PI / 2);
      const cutRight = normalizeAngle(chaser.angle - Math.PI / 2);
      const cutAngle = Math.abs(normalizeAngle(cutLeft - snake.angle)) < Math.abs(normalizeAngle(cutRight - snake.angle))
        ? cutLeft : cutRight;
      steerToward(data, cutAngle);
      data.wantBoost = true;
    } else {
      steerToFood(snake, data, state);
    }
    // After cutting, go to cooldown
    if (bs.chaseTicks > 140) {
      bs.cooldown = 180;
      bs.chaserId = null;
      bs.chaseTicks = 0;
    }
    return;
  }

  // Being chased but not long enough — keep going straight (bait!)
  if (bs.chaserId) {
    // Slight drift toward food but mostly maintain course
    const food = findNearestFood(hx, hy, state.foods, 300 * 300);
    if (food) {
      const foodAngle = angleTo(hx, hy, food.x, food.y);
      // Blend 80% current direction, 20% food
      const blended = normalizeAngle(snake.angle * 0.8 + foodAngle * 0.2);
      steerToward(data, blended);
    } else {
      // Just keep going straight
      steerToward(data, snake.angle);
    }
    data.wantBoost = false;
    return;
  }

  // Not being chased — eat food normally
  steerToFood(snake, data, state);
}

// ============================================================================
// TYPE 4: INTERCEPTOR — Watch for sharp turns, cut inside
// ============================================================================

function updateInterceptor(snake: Snake, data: BotAIData, state: GameState): void {
  const is = data.interceptor!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  if (is.strikeCooldown > 0) {
    is.strikeCooldown--;
    steerToFood(snake, data, state);
    return;
  }

  // Find a snake to watch
  if (data.retargetTimer <= 0) {
    data.retargetTimer = ac().retargetInterval;
    is.watchId = null;
    is.angleChange = 0;
    is.watchTicks = 0;

    // FIX OFF-7/O5: nearest real player within SIGHT (see findNearestPlayerSnake)
    let target = findNearestPlayerSnake(snake, state, ac().sightRangeSq);
    if (!target) target = findNearestSnake(snake, state.snakes, ac().sightRangeSq, _aiHeadHash);
    if (target && target.id !== snake.id && target.distSq < 600 * 600) {
      is.watchId = target.id;
      is.prevAngle = target.angle;
    }
  }

  if (!is.watchId) { steerToFood(snake, data, state); return; }

  const target = state.snakes.get(is.watchId);
  if (!target || !target.alive) { is.watchId = null; steerToFood(snake, data, state); return; }

  is.watchTicks++;

  // Track angle changes
  const aChange = Math.abs(normalizeAngle(target.angle - is.prevAngle));
  is.angleChange += aChange;
  is.prevAngle = target.angle;

  // Decay old change data (window of 30 ticks)
  if (is.watchTicks > 30) {
    is.angleChange *= 0.9;
  }

  // If target made a sharp turn (accumulated > 1.5 rad over 30 ticks), STRIKE
  if (is.angleChange > 1.5 && is.watchTicks > 15) {
    // Predict target's new path
    const predictTicks = 25;
    const futureX = target.path.headX + Math.cos(target.angle) * BASE_SPEED * predictTicks;
    const futureY = target.path.headY + Math.sin(target.angle) * BASE_SPEED * predictTicks;

    // Aim for the inside of their turn
    const turnDir = normalizeAngle(target.angle - snake.angle) > 0 ? 1 : -1;
    const insideX = futureX + Math.cos(target.angle + turnDir * Math.PI / 2) * 80;
    const insideY = futureY + Math.sin(target.angle + turnDir * Math.PI / 2) * 80;

    steerToward(data, angleTo(hx, hy, insideX, insideY));
    data.wantBoost = true;

    // After striking, cooldown
    if (is.angleChange > 2.5) {
      is.strikeCooldown = 150;
      is.watchId = null;
      is.angleChange = 0;
    }
    return;
  }

  // Otherwise, follow at safe distance while watching
  const d = Math.sqrt(distSq(hx, hy, target.path.headX, target.path.headY));
  if (d > 300) {
    // Close in a bit
    steerToward(data, angleTo(hx, hy, target.path.headX, target.path.headY));
    data.wantBoost = false;
  } else {
    // Maintain distance, eat food
    steerToFood(snake, data, state);
  }
}

// ============================================================================
// TYPE 5: GRAZER — Eat food, survive. Arena filler.
// ============================================================================

function updateGrazer(snake: Snake, data: BotAIData, state: GameState): void {
  steerToFood(snake, data, state);
}

// ============================================================================
// TYPE 6: TRAPPER — Wide arcs creating body walls across paths
// ============================================================================

function updateTrapper(snake: Snake, data: BotAIData, state: GameState): void {
  const ts = data.trapper!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // Pick new arc center if needed
  const distToCenter = Math.sqrt(distSq(hx, hy, ts.centerX, ts.centerY));
  if (ts.arcProgress > 0.85 || distToCenter > ts.arcRadius * 1.8) {
    // Pick a new center near a food cluster or random
    const memo = activeThreatMemo(data, state.tickCount);
    const cluster = findFoodCluster(hx, hy, state.foods, CLUSTER_RANGE * 2, memo?.x, memo?.y);
    if (cluster) {
      ts.centerX = cluster.x;
      ts.centerY = cluster.y;
    } else {
      ts.centerX = hx + (Math.random() - 0.5) * 800;
      ts.centerY = hy + (Math.random() - 0.5) * 800;
    }
    ts.arcRadius = 250 + Math.random() * 200;
    ts.arcDir = Math.random() < 0.5 ? 1 : -1;
    ts.arcAngle = angleTo(ts.centerX, ts.centerY, hx, hy);
    ts.arcProgress = 0;
  }

  // Move along the arc
  const arcSpeed = 0.015; // radians per tick along the arc
  ts.arcAngle = normalizeAngle(ts.arcAngle + ts.arcDir * arcSpeed);
  ts.arcProgress += arcSpeed / (2 * Math.PI);

  // Target point on the arc
  const targetX = ts.centerX + Math.cos(ts.arcAngle) * ts.arcRadius;
  const targetY = ts.centerY + Math.sin(ts.arcAngle) * ts.arcRadius;

  steerToward(data, angleTo(hx, hy, targetX, targetY));
  data.wantBoost = false;
}

const RANKED_DANGER_RANGE_SQ = 500 * 500;
const RANKED_PEER_RANGE_SQ = 800 * 800;

// Ranked bots have 3× the body scan range and wider cone for early detection
// (now computed inline in updateAllBotAI from arenaConfig.bodyScanDist)

function updateRanked(snake: Snake, data: BotAIData, state: GameState): void {
  const rs = data.ranked!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // P1 FIX #4: Use spatial hash instead of iterating ALL snakes.
  const dangerRange = Math.sqrt(RANKED_DANGER_RANGE_SQ);
  const nearby = _aiHeadHash.query(hx, hy, dangerRange);
  let fleeX = 0, fleeY = 0;
  let dangerCount = 0;
  let closestDanger = Infinity;
  let closestDangerAngle = 0;

  for (let ni = 0; ni < nearby.length; ni++) {
    const otherId = nearby[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive) continue;

    const dx = nearby[ni].x - hx;
    const dy = nearby[ni].y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq > RANKED_DANGER_RANGE_SQ || dSq < 1) continue;

    const d = Math.sqrt(dSq);
    dangerCount++;
    if (d < closestDanger) {
      closestDanger = d;
      closestDangerAngle = Math.atan2(dy, dx);
    }
    // Accumulate flee vector (stronger when closer)
    const weight = 1 - (d / 500);
    fleeX -= (dx / d) * weight;
    fleeY -= (dy / d) * weight;
  }

  if (dangerCount > 0) {
    // Flee: blend accumulated repulsion with strong forward bias
    const fleeAngle = Math.atan2(fleeY, fleeX);
    const urgency = 1 - (closestDanger / 500);
    const blend = 0.3 + 0.7 * urgency;
    const evaded = lerpAngle(data.targetAngle, fleeAngle, blend);
    steerToward(data, evaded, 0.5);
    // Boost to escape when very close
    data.wantBoost = closestDanger < 200 && snake.score > 10;
    return;
  }

  // P1 FIX #4: Use spatial hash for peer repel instead of iterating ALL snakes.
  const peerRange = Math.sqrt(RANKED_PEER_RANGE_SQ);
  const nearbyPeers = _aiHeadHash.query(hx, hy, peerRange);
  let repelX = 0, repelY = 0;
  for (let ni = 0; ni < nearbyPeers.length; ni++) {
    const otherId = nearbyPeers[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive || !other.isBot) continue;
    const otherData = getBotData(otherId);
    if (!otherData || otherData.type !== 'ranked') continue;
    const dx = nearbyPeers[ni].x - hx;
    const dy = nearbyPeers[ni].y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq > RANKED_PEER_RANGE_SQ || dSq < 1) continue;
    const d = Math.sqrt(dSq);
    const weight = 1 - (d / 800);
    repelX -= (dx / d) * weight * 0.6;
    repelY -= (dy / d) * weight * 0.6;
  }

  // ── Phase 3: Drift toward home sector (gentle pull) ──
  const homeX = Math.cos(rs.homeAngle) * rs.homeRadius;
  const homeY = Math.sin(rs.homeAngle) * rs.homeRadius;
  const toHomeAngle = angleTo(hx, hy, homeX, homeY);
  const homeDist = Math.sqrt(distSq(hx, hy, homeX, homeY));
  // Pull harder when far from home, very gentle when close
  const homePull = Math.min(homeDist / 1000, 0.4);

  // ── Phase 4: Gentle food seeking within sector ──
  const memo = activeThreatMemo(data, state.tickCount);
  const cluster = findFoodCluster(hx, hy, state.foods, CLUSTER_RANGE, memo?.x, memo?.y);
  let foodAngle = rs.sectorWanderAngle;
  if (cluster) {
    foodAngle = angleTo(hx, hy, cluster.x, cluster.y);
  }

  // ── Phase 5: Wander within sector ──
  if (rs.sectorWanderTimer <= 0) {
    rs.sectorWanderAngle += (Math.random() - 0.5) * 0.4;
    rs.sectorWanderTimer = 90 + Math.floor(Math.random() * 180);
  }
  rs.sectorWanderTimer--;

  // ── Combine: repel + home + food ──
  const repelMag = Math.sqrt(repelX * repelX + repelY * repelY);
  let combinedAngle: number;
  if (repelMag > 0.01) {
    const repelAngle = Math.atan2(repelY, repelX);
    // When peer repulsion is active, blend it with food/home
    // FIX OFF-8: weighted-sum angles via VECTORS (numeric angle averaging
    // wrapped the wrong way near ±π and sent ranked bots U-turning into
    // the snakes they were fleeing)
    const rx = Math.cos(repelAngle) * 0.5 + Math.cos(foodAngle) * 0.3 + Math.cos(toHomeAngle) * 0.2;
    const ry = Math.sin(repelAngle) * 0.5 + Math.sin(foodAngle) * 0.3 + Math.sin(toHomeAngle) * 0.2;
    combinedAngle = Math.atan2(ry, rx);
  } else {
    // No peer nearby: mostly food, gentle home pull (shortest-path slerp)
    combinedAngle = lerpAngle(foodAngle, toHomeAngle, homePull);
  }

  steerToward(data, combinedAngle, 0.7); // stronger forward bias = smoother
  data.wantBoost = false;

  // ── Score drift: simulate organic eating / activity ──
  // Ranked bots are far from center where food is sparse, so they rarely
  // eat real food. This drift makes their scores change naturally.
  const drift = (Math.random() < 0.85)
    ? Math.floor(Math.random() * 4) + 1   // 85%: +1 to +4 (eating)
    : -(Math.floor(Math.random() * 3) + 1); // 15%: -1 to -3 (boost / waste)
  snake.score = Math.max(100, snake.score + drift);
}

// ─── Guard System: Normal bots protect nearby ranked bots ─────────────────
// When a non-ranked bot detects a threat (player or big snake) heading toward
// a nearby ranked bot, it steers to get between the threat and the ranked bot.

const GUARD_DETECT_RANGE_SQ = 600 * 600;
const GUARD_INTERCEPT_RANGE_SQ = 400 * 400;

function computeGuardRankedAngle(snake: Snake, state: GameState): number | null {
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // P1 FIX #4: Use spatial hash to find nearest ranked bot instead of iterating ALL.
  const guardRange = Math.sqrt(GUARD_DETECT_RANGE_SQ);
  const nearby = _aiHeadHash.query(hx, hy, guardRange);
  let nearestRanked: { id: string; x: number; y: number; distSq: number } | null = null;
  for (let ni = 0; ni < nearby.length; ni++) {
    const otherId = nearby[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive || !other.isBot) continue;
    const data = getBotData(otherId);
    if (!data || data.type !== 'ranked') continue;
    const dSq = distSq(hx, hy, nearby[ni].x, nearby[ni].y);
    if (dSq < GUARD_DETECT_RANGE_SQ && (!nearestRanked || dSq < nearestRanked.distSq)) {
      nearestRanked = { id: otherId, x: nearby[ni].x, y: nearby[ni].y, distSq: dSq };
    }
  }
  if (!nearestRanked) return null;

  // P1 FIX #4: Use spatial hash to find threats to the ranked bot.
  const threatRange = Math.sqrt(GUARD_DETECT_RANGE_SQ);
  const nearRanked = _aiHeadHash.query(nearestRanked.x, nearestRanked.y, threatRange);
  for (let ni = 0; ni < nearRanked.length; ni++) {
    const otherId = nearRanked[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive) continue;
    const otherData = getBotData(otherId);
    if (otherData && otherData.type === 'ranked') continue;

    const tx = other.path.headX;
    const ty = other.path.headY;
    const dToRanked = Math.sqrt(distSq(tx, ty, nearestRanked.x, nearestRanked.y));
    if (dToRanked > 500) continue; // threat too far from ranked bot

    // Is the threat heading toward the ranked bot? (within 60° of the direction)
    const threatAngle = other.angle;
    const angleToRanked = angleTo(tx, ty, nearestRanked.x, nearestRanked.y);
    const headingDiff = Math.abs(normalizeAngle(angleToRanked - threatAngle));
    if (headingDiff > Math.PI / 3) continue; // not heading toward ranked bot

    // Threat detected! Steer to get between the threat and the ranked bot
    // Target: midpoint between threat and ranked bot, offset perpendicular
    const midX = (tx + nearestRanked.x) / 2;
    const midY = (ty + nearestRanked.y) / 2;
    return angleTo(hx, hy, midX, midY);
  }

  return null;
}

// ─── Main Update Dispatch ────────────────────────────────────────────────────

const BOT_UPDATERS: Record<BotType, (snake: Snake, data: BotAIData, state: GameState) => void> = {
  predator: updatePredator, coiler: updateCoiler, baiter: updateBaiter,
  interceptor: updateInterceptor, grazer: updateGrazer, trapper: updateTrapper,
  ranked: updateRanked,
};

/** Dispatch to type-specific updater (reads arena config from _ac) */
function updateBotPersonality(snake: Snake, data: BotAIData, state: GameState, _ac: ArenaConfig): void {
  BOT_UPDATERS[data.type](snake, data, state);
}

// ─── AI Spatial Hash — reusable head hash for O(n×k) neighbor queries ──
// Built once per AI update, then queried by all bots for personal space.
// Eliminates the O(n²) full-scan loop that cost 5-10ms with 999 bots.

const _aiHeadHash = new SpatialHash();
const _aiScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };

// P2 OPTIMIZATION: Distance-based AI tiering.
// Bots far from player skip expensive body/head scanning.
// Thresholds are per-arena via state.arenaConfig.
// Full AI: scanBodyAhead + checkHeadOnThreat + body proximity (~200μs/bot)
// Lite AI:  personal space (hash query) + wall + wander (~15μs/bot)
const DEFAULT_FAR_BOT_DIST_SQ = 5000 * 5000;
const DEFAULT_RANKED_FAR_DIST_SQ = 8000 * 8000;
// PERF FIX (2026-12-09, 500-bot lag): buildAIHeadHash was called TWICE per
// tick — once in updateAllBotAI and once in updateBotEmergencySurvival — each
// rebuilding a 500-entry spatial hash from scratch. Cache by tickCount so the
// second call in the same tick is a no-op. The hash contents are identical
// (both iterate the same snakes map at the same tick); the only caller that
// could mutate between them is the bot-movement loop, which runs AFTER both.
let _aiHeadHashTick: number = -1;
function buildAIHeadHash(snakes: Map<string, Snake>, tickCount?: number): void {
  if (tickCount !== undefined && tickCount === _aiHeadHashTick) return; // already built this tick
  _aiHeadHash.clear();
  for (const [id, snake] of snakes) {
    if (!snake.alive) continue;
    _aiScratch.x = snake.path.headX;
    _aiScratch.y = snake.path.headY;
    _aiScratch.radius = 0;
    _aiScratch.id = id;
    _aiHeadHash.insert(_aiScratch);
  }
  if (tickCount !== undefined) _aiHeadHashTick = tickCount;
}

// ═══ V3 BODY-AWARE SURVIVAL (owner 2026-11-28) ═══════════════════════════
// THE OLD BLINDNESS: scanBodyAhead found "nearby snakes" through the HEAD
// hash (heads within ~450 px, top 3 snakes only). A big snake COILING around
// a bot has its head thousands of px away — its body was INVISIBLE to the
// bot, so bots kept ramming straight into coils and dying. Same flaw in the
// body-proximity pass (coarse path sampling missed most segments).
//
// THE FIX: the engine already maintains a full BODY spatial hash for
// collision (every visual body segment of every snake near players, rebuilt
// each tick). The engine now passes it here and ALL survival logic probes
// that hash directly — a bot sees EXACTLY the geometry that can kill it,
// regardless of where the other snake's head is.

let _aiBodyHash: SpatialHash | null = null;

/** Probe: is any FOREIGN body segment within `clearance` px of (x, y)?
 *  Self segments are skipped (own body never kills you — collision skips
 *  self too). Returns the distance to the closest hit (Infinity when clear). */
function probeBodyDist(x: number, y: number, selfId: string, clearance: number): number {
  if (!_aiBodyHash) return Infinity;
  const nearby = _aiBodyHash.query(x, y, clearance + 8);
  let best = Infinity;
  for (let i = 0; i < nearby.length; i++) {
    const e = nearby[i];
    const id = e.id as string;
    if (id === selfId) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const dSq = dx * dx + dy * dy;
    // Entity radius is SNAKE_RADIUS (body spine points); clearance already
    // carries the mover's margin, so compare center distance to clearance.
    const d = Math.sqrt(dSq);
    if (d < clearance + 3 && d < best) best = d;
  }
  return best;
}

/** Cast a ray from (x, y) along `angle` up to `len` px with `steps` samples.
 *  Returns the distance to the first foreign-body hit (Infinity when clear). */
function castBodyRay(
  x: number, y: number, angle: number, len: number, steps: number,
  selfId: string, clearance: number,
): number {
  const stepLen = len / steps;
  for (let s = 1; s <= steps; s++) {
    const d = stepLen * s;
    const px = x + Math.cos(angle) * d;
    const py = y + Math.sin(angle) * d;
    const hit = probeBodyDist(px, py, selfId, clearance);
    if (hit < Infinity) return d;
  }
  return Infinity;
}

// ─── V3 scanBodyAheadProbes — replaces the head-hash cone scan ───────────
// Walks the bot's PREDICTED path (current heading blending into the desired
// target angle, exactly how moveSnake steers) and probes the body hash at
// 6 sample points. First hit → threat. The avoid angle is chosen by testing
// candidate escape headings with short rays and picking the clearest one.
const PROBE_SAMPLES = 8;
// V5: escape ladder now includes near-U-turn (3.5) and full reversal (π).
// The old ladder stopped at ±2.8 rad — when a bot met a body wall in a crowd
// every forward candidate scored ~0 and it kept grazing along the wall until
// it died. Turning AWAY (up to full reverse) must always be available.
const PROBE_ESCAPE_CANDIDATES = [0.5, 1.0, 1.6, 2.2, 2.8, 3.5, Math.PI]; // rad to each side
function scanBodyAheadProbes(snake: Snake, data: BotAIData): BodyThreat | null {
  if (!_aiBodyHash) return null;
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  // Scan length scales with speed so boosted bots look further ahead.
  // V4: 220px floor (was 200) — denser crowds need a longer warning distance.
  const scanDist = Math.max(220, snake.speed * 80);
  // Start from the CURRENT heading, blend into the DESIRED target angle over
  // the first 60% of the scan — mirrors moveSnake's steering lag.
  let hitT = -1;
  let hitX = 0, hitY = 0;
  for (let k = 1; k <= PROBE_SAMPLES; k++) {
    const t = k / PROBE_SAMPLES;
    const blend = Math.min(1, t * 1.6);
    const a = lerpAngle(snake.angle, data.targetAngle, blend);
    const d = scanDist * t;
    const px = hx + Math.cos(a) * d;
    const py = hy + Math.sin(a) * d;
    // Clearance grows with distance: near probes are tight (already almost
    // on top of the wall), far probes keep a bigger lead margin.
    // V4: 12 + t*10 (was 11 + t*9) — slightly wider safety margin.
    const clearance = 12 + t * 10;
    if (probeBodyDist(px, py, snake.id, clearance) < Infinity) {
      hitT = t; hitX = px; hitY = py;
      break;
    }
  }
  if (hitT < 0) return null;

  // Pick the escape heading with the most open water: test a few angles to
  // each side of the CURRENT heading with a medium ray; prefer small turns
  // that stay clear. Fallback: steer directly away from the hit point.
  let bestAngle = Math.atan2(hy - hitY, hx - hitX);
  let bestScore = -Infinity;
  for (const cand of PROBE_ESCAPE_CANDIDATES) {
    for (const sign of [1, -1] as const) {
      const a = normalizeAngle(snake.angle + cand * sign);
      // V5: 9 samples over ~187 px (≈21 px spacing) — no wall slips between
      const ray = castBodyRay(hx, hy, a, scanDist * 0.85, 9, snake.id, 13);
      // Score = how far the ray travels (clear = great) minus turn cost.
      // V5: penalty 60→40/rad so a big turn (incl. U-turn) actually WINS
      // when everything ahead is blocked instead of grazing into the wall.
      const score = Math.min(ray, scanDist * 0.85) - cand * 40;
      if (score > bestScore) { bestScore = score; bestAngle = a; }
    }
  }
  return {
    avoidAngle: bestAngle,
    severity: Math.max(0.25, 1 - hitT),
  };
}

// ─── V3 COILED DETECTION + ORBIT ────────────────────────────────────────────
// Enclosure test: cast 12 short rays around the head (2 samples each).
// ≥7 blocked = surrounded by a body wall → COILED. ≤4 blocked = open → exit.
const COIL_RAY_COUNT = 12;
const COIL_RAY_LEN = 420;
const COIL_ENTER_BLOCKED = 7;
const COIL_EXIT_BLOCKED = 4;
const COIL_DETECT_INTERVAL_TICKS = 12;
const COIL_ESCAPE_PROBE_TICKS = 150; // ~2.5s between escape-channel checks

function countBlockedRays(hx: number, hy: number, selfId: string): number {
  // V3.1 (perf + robustness): instead of casting 144 fine ray samples per
  // detection, query the body hash ONCE at enclosure radius and count how
  // many of the 12 direction sectors (30° each) contain at least one foreign
  // segment. A player coil (ring of body around the head) lights up 10-12
  // sectors; a single nearby wall lights 2-4; open water lights 0-2.
  if (!_aiBodyHash) return 0;
  const nearby = _aiBodyHash.query(hx, hy, COIL_RAY_LEN);
  const sectors = new Uint8Array(COIL_RAY_COUNT);
  let blocked = 0;
  for (let i = 0; i < nearby.length; i++) {
    const e = nearby[i];
    const id = e.id as string;
    if (id === selfId) continue;
    const dx = e.x - hx;
    const dy = e.y - hy;
    const dSq = dx * dx + dy * dy;
    if (dSq > COIL_RAY_LEN * COIL_RAY_LEN || dSq < 1) continue;
    const sector = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * COIL_RAY_COUNT) % COIL_RAY_COUNT;
    if (sectors[sector] === 0) { sectors[sector] = 1; blocked++; }
  }
  return blocked;
}

/**
 * V3 coiled-orbit behavior. Runs EVERY tick for non-frozen bots (cheap:
 * detection only every 12 ticks, orbit steering is arithmetic).
 * Returns true when the bot is coiled and this call fully handled its
 * steering (caller must skip personality/food/pull logic).
 */
function updateCoiledOrbit(snake: Snake, data: BotAIData): boolean {
  const cs = data.coiled!;
  const hx = snake.path.headX;
  const hy = snake.path.headY;

  // ── Periodic re-detection ──
  // V5.4: honor the emergency suppress window — a coil that was just broken
  // by an approaching threat must not re-form inside the same danger zone.
  if (cs.suppressTicks > 0) cs.suppressTicks--;
  if (--cs.detectTimer <= 0) {
    cs.detectTimer = COIL_DETECT_INTERVAL_TICKS;
    const blocked = countBlockedRays(hx, hy, snake.id);
    if (!cs.active && cs.suppressTicks <= 0 && blocked >= COIL_ENTER_BLOCKED) {
      cs.active = true;
      // Curl toward the side with more open space (perpendicular rays).
      const leftBlocked = castBodyRay(hx, hy, normalizeAngle(snake.angle + Math.PI / 2), COIL_RAY_LEN * 0.6, 2, snake.id, 14);
      const rightBlocked = castBodyRay(hx, hy, normalizeAngle(snake.angle - Math.PI / 2), COIL_RAY_LEN * 0.6, 2, snake.id, 14);
      cs.dir = leftBlocked >= rightBlocked ? -1 : 1;
      cs.escapeTimer = COIL_ESCAPE_PROBE_TICKS;
      data.wantBoost = false;
    } else if (cs.active && blocked <= COIL_EXIT_BLOCKED) {
      cs.active = false;
    }
  }

  if (!cs.active) return false;

  // ── ORBIT: keep curling in a tight circle inside the coil ──
  // Steady turn rate ≈ 0.16 rad/tick → turn circle radius ≈ speed / 0.16
  // ≈ 10 px at BASE_SPEED — the bot's own minimum turn radius, i.e. the
  // tightest possible curl. The head follows the circle WITHOUT touching the
  // surrounding wall (the wall is ≥ 40-90 px away in a typical player coil).
  // While coiled the bot NEVER boosts (no score waste) and ignores food /
  // personality / pull — pure survival curl until the wall opens or death.
  data.wantBoost = false;
  let turnRate = 0.16;
  // Wall-follow safety: if something is dead ahead, tighten the curl so the
  // head swings away before contact (e.g. the player is tightening the coil).
  // 3 samples over 46 px (≈15 px spacing) — no wall can slip between samples.
  if (castBodyRay(hx, hy, data.targetAngle, 46, 3, snake.id, 13) < Infinity) {
    turnRate = 0.26;
  }
  data.targetAngle = normalizeAngle(data.targetAngle + cs.dir * turnRate);

  // ── Escape check: has the wall opened a channel? ──
  if (--cs.escapeTimer <= 0) {
    cs.escapeTimer = COIL_ESCAPE_PROBE_TICKS;
    // A channel exists when the straight-ahead ray is clear for a long
    // distance AND the enclosure has loosened. 12 samples over 420 px
    // (36 px spacing) — nothing slips between samples.
    const ahead = castBodyRay(hx, hy, data.targetAngle, 420, 12, snake.id, 15);
    const blocked = countBlockedRays(hx, hy, snake.id);
    if (ahead >= 380 && blocked <= COIL_EXIT_BLOCKED + 1) {
      cs.active = false;
      cs.detectTimer = COIL_DETECT_INTERVAL_TICKS;
    }
  }
  return true;
}

// ─── Layer 1.5: Collision Avoidance (shared by staggered and full AI) ────
// PERF: Extracted into a function so staggered bots can run it cheaply
// without duplicating the code. Only the personal-space repulsion and
// player-flee logic — no body proximity scan (that's expensive).
function runCollisionAvoidance(
  snake: Snake, data: BotAIData, state: GameState,
  isFarFromPlayer: boolean, isRanked: boolean, playerFleeRangeSq: number,
  skipBodyProximity = false,
): void {
  const shx = snake.path.headX;
  const shy = snake.path.headY;
  let avX = 0, avY = 0;
  let hasAvoid = false;

  // CLUMSY TIER: personal space 300px → 25px and half strength (owner round
  // 3: "barely keep personal space") — clumsy bots only sidestep at
  // point-blank and happily wander into coils. Skilled bots keep the full range.
  const psRange = data.clumsy ? CLUMSY_PS_RANGE : PS_RANGE;
  const nearby = _aiHeadHash.query(shx, shy, psRange);
  for (let ni = 0; ni < nearby.length; ni++) {
    const otherId = nearby[ni].id as string;
    if (otherId === snake.id) continue;
    const other = state.snakes.get(otherId);
    if (!other || !other.alive) continue;

    const dx = nearby[ni].x - shx;
    const dy = nearby[ni].y - shy;
    const dSq = dx * dx + dy * dy;
    if (dSq < 1) continue;
    const d = Math.sqrt(dSq);

    const isPlayer = other.isPlayer;

    // (A) Passive bots flee from player (range varies per arena, 0 = never flee).
    // AGGRESSIVE types (predator, coiler, interceptor) do NOT flee — they hunt
    // the player. Only grazer, trapper, baiter flee. This fixes the "bots run
    // away from players" issue — aggressive bots now stand their ground and
    // attack, giving players immediate action when they spawn nearby.
    const isAggressiveType = data.type === 'predator' || data.type === 'coiler' || data.type === 'interceptor';
    if (isPlayer && !isRanked && !isAggressiveType && playerFleeRangeSq > 0 && dSq < playerFleeRangeSq) {
      const fleeRange = Math.sqrt(playerFleeRangeSq);
      const fleeUrgency = 1 - (d / fleeRange);
      const fleeWeight = 2.5 * fleeUrgency;
      avX -= (dx / d) * fleeWeight;
      avY -= (dy / d) * fleeWeight;
      hasAvoid = true;
      continue;
    }

    // (B) Personal space repulsion
    let weight: number;
    if (data.clumsy) {
      // clumsy: one weak band at half the strong-zone coefficient — they
      // register crowding late and push gently.
      weight = 0.9 * (1 - d / CLUMSY_PS_RANGE);
    } else if (dSq < PS_STRONG_SQ) {
      const otherR = computeBodyRadius(other.score);
      const sizeFactor = 1 + otherR * 0.15;
      weight = 1.8 * (1 - d / PS_STRONG) * sizeFactor;
    } else {
      weight = 0.5 * (1 - d / PS_RANGE);
    }
    avX -= (dx / d) * weight;
    avY -= (dy / d) * weight;
    hasAvoid = true;
  }

  // (C) Body proximity — V3: probe the ENGINE BODY HASH (real segment
  // positions of ALL nearby snakes — sees coiled bodies whose heads are far
  // away, which the old head-hash + coarse-path-sampling approach missed;
  // that blindness is why bots kept crawling into coils and dying).
  // Now applies to EVERY bot type (survival is universal), and falls back to
  // the old head-hash scan when no body hash is available.
  if (!skipBodyProximity && !isFarFromPlayer) {
    if (_aiBodyHash) {
      // CLUMSY TIER: body awareness 120px → 20px (owner round 3: "body
      // awareness halved (60px → 20px)") — bodies register at touching
      // distance, exactly like their head sight.
      const bodyRange = data.clumsy ? CLUMSY_BODY_RANGE : BODY_AVOID_RANGE;
      const bodyNearby = _aiBodyHash.query(shx, shy, bodyRange);
      for (let ni = 0; ni < bodyNearby.length; ni++) {
        const otherId = bodyNearby[ni].id as string;
        if (otherId === snake.id) continue;
        const bdx = bodyNearby[ni].x - shx;
        const bdy = bodyNearby[ni].y - shy;
        const bSq = bdx * bdx + bdy * bdy;
        if (bSq < bodyRange * bodyRange && bSq > 1) {
          const bd = Math.sqrt(bSq);
          const push = (1 - bd / bodyRange) * 0.5;
          avX += -(bdx / bd) * push;
          avY += -(bdy / bd) * push;
          hasAvoid = true;
        }
      }
    } else {
      const bodyNearby = _aiHeadHash.query(shx, shy, 600);
      for (let ni = 0; ni < bodyNearby.length; ni++) {
        const otherId = bodyNearby[ni].id as string;
        if (otherId === snake.id) continue;
        const other = state.snakes.get(otherId);
        if (!other || !other.alive) continue;
        const pathLen = other.path.length;
        const step = Math.max(4, Math.floor(pathLen / 20));
        for (let i = 4; i < pathLen; i += step) {
          const bx = other.path.getX(i);
          const by = other.path.getY(i);
          const bdx = bx - shx;
          const bdy = by - shy;
          const bSq = bdx * bdx + bdy * bdy;
          if (bSq < BODY_AVOID_RANGE_SQ && bSq > 1) {
            const bd = Math.sqrt(bSq);
            avX += -(bdx / bd) * (1 - bd / BODY_AVOID_RANGE) * 0.4;
            avY += -(bdy / bd) * (1 - bd / BODY_AVOID_RANGE) * 0.4;
            hasAvoid = true;
          }
        }
      }
    }
  }

  if (hasAvoid) {
    const avoidAngle = Math.atan2(avY, avX);
    const avoidMag = Math.sqrt(avX * avX + avY * avY);
    const blend = Math.min(0.75, avoidMag * 0.25);
    data.targetAngle = lerpAngle(data.targetAngle, avoidAngle, blend);
  }
}

// ═══ V4 LITE SURVIVAL — far bots must NOT be blind ═══════════════════════
// THE 98% MASSACRE (death audit 2026-11-28): far bots (beyond aiDistanceTier)
// were steered with ZERO body avoidance — the pull ring funneled hundreds of
// them into the crowd around the player and they crossed each other blind.
// 51 of 54 bot deaths in a 120s run were bot-vs-bot rams. Root causes:
//   1. The engine collision bodyHash only covers 2500px around players, so
//      probeBodyDist/castBodyRay return "clear" for far bots (nothing hashed).
//   2. runCollisionAvoidance was skipped for far bots (old PERF decision that
//      assumed far bots have no neighbors — false once the pull ring exists).
// FIX: liteSurvival probes the AI HEAD hash (built from EVERY alive snake, no
// distance cap) and coarse-samples nearby snakes' path segments to steer away.
// `deep=false` = heads only (cheap); `deep=true` = + segment sampling.
// Returns true when a foreign body/head is dangerously close (<140px) so the
// caller can drop boosts and weaken pulls while converging.
function liteSurvival(snake: Snake, data: BotAIData, state: GameState, deep: boolean): boolean {
  const shx = snake.path.headX;
  const shy = snake.path.headY;
  const near = _aiHeadHash.query(shx, shy, 520);
  if (near.length === 0) { data.liteHot = false; return false; }
  let avX = 0, avY = 0;
  let hasAvoid = false;
  let danger = false;
  let foundHot = false;
  for (let ni = 0; ni < near.length; ni++) {
    const otherId = near[ni].id as string;
    if (otherId === snake.id) continue;
    // (a) head repulsion — cheap, always on
    const hdx = near[ni].x - shx;
    const hdy = near[ni].y - shy;
    const hdSq = hdx * hdx + hdy * hdy;
    if (hdSq < 130 * 130 && hdSq > 1) {
      const hd = Math.sqrt(hdSq);
      const w = 1.6 * (1 - hd / 130);
      avX -= (hdx / hd) * w;
      avY -= (hdy / hd) * w;
      hasAvoid = true;
      if (hd < 100) danger = true;
    }
    if (!deep) continue;
    // (b) foreign body segment sampling — staggered deep pass
    const other = state.snakes.get(otherId);
    if (!other || !other.alive) continue;
    const pathLen = other.path.length;
    if (pathLen < 4) continue;
    // V5: denser sampling (step /22, radius 220px) — the old /14 sampling
    // left ~30-130px gaps that thin bodies slipped straight through.
    const step = Math.max(3, Math.floor(pathLen / 22));
    for (let i = 4; i < pathLen; i += step) {
      const bdx = other.path.getX(i) - shx;
      const bdy = other.path.getY(i) - shy;
      const bSq = bdx * bdx + bdy * bdy;
      if (bSq > 220 * 220 || bSq < 1) continue;
      const bd = Math.sqrt(bSq);
      const w = (1 - bd / 220) * (bd < 110 ? 1.5 : 0.5);
      avX -= (bdx / bd) * w;
      avY -= (bdy / bd) * w;
      hasAvoid = true;
      if (bd < 140) danger = true;
      foundHot = true;
    }
  }
  if (hasAvoid) {
    const avoidAngle = Math.atan2(avY, avX);
    const mag = Math.sqrt(avX * avX + avY * avY);
    const blend = Math.min(0.7, mag * 0.3);
    data.targetAngle = lerpAngle(data.targetAngle, avoidAngle, blend);
  }
  if (danger) {
    // V4: CROWD-SUM CANCEL — in a packed cluster opposing repulsions cancel
    // out and the summed vector steers nowhere (bots mill around until they
    // clip a body). When something is dangerously close, pick the single
    // CLEAREST escape heading instead: score candidates by how far a short
    // ray travels before touching foreign geometry (head-hash sampled).
    let bestA = data.targetAngle;
    let bestScore = -Infinity;
    for (const off of ESCAPE_CANDIDATE_OFFSETS) {
      const a = normalizeAngle(snake.angle + off);
      let blockedAt = 4; // 4 sample points × 36px = 144px window
      for (let s = 1; s <= 4; s++) {
        const d = s * 36;
        const px = shx + Math.cos(a) * d;
        const py = shy + Math.sin(a) * d;
        if (foreignBodyNear(state, px, py, snake.id, 45)) { blockedAt = s - 1; break; }
      }
      const rayLen = blockedAt * 36;
      // V5: turn penalty 12→8/rad — the U-turn must actually WIN when
      // everything ahead is blocked instead of grazing into the wall.
      const score = rayLen - Math.abs(off) * 8;
      if (score > bestScore) { bestScore = score; bestA = a; }
    }
    data.targetAngle = lerpAngle(data.targetAngle, bestA, 0.7);
  }
  // V5: hot latch — while a foreign body sits inside 220px, re-run the deep
  // sampling EVERY tick so a body that slipped between coarse samples is
  // caught on the next tick, not two ticks later. Clears when a deep pass
  // finds nothing.
  if (deep) data.liteHot = foundHot;
  return danger;
}

// V5: candidate escape headings for the crowd-cancel escape (rad offsets).
// Full ladder including U-turn (±π) — the old ladder capped at ±2.8 and left
// boxed-in bots grazing along walls until death.
const ESCAPE_CANDIDATE_OFFSETS = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.2, -2.2, 2.9, -2.9, Math.PI, -Math.PI];

/** V4: does any FOREIGN snake have a body/head segment within `r` px of
 *  (px, py)? Head-hash driven (covers every alive snake, near or far). */
function foreignBodyNear(
  state: GameState, px: number, py: number, selfId: string, r: number,
): boolean {
  const near = _aiHeadHash.query(px, py, r + 24);
  for (let i = 0; i < near.length; i++) {
    const oid = near[i].id as string;
    if (oid === selfId) continue;
    // head itself
    const hdx = near[i].x - px;
    const hdy = near[i].y - py;
    if (hdx * hdx + hdy * hdy < r * r) return true;
    const other = state.snakes.get(oid);
    if (!other || !other.alive) continue;
    const pathLen = other.path.length;
    if (pathLen < 4) continue;
    const step = Math.max(4, Math.floor(pathLen / 12));
    for (let j = 4; j < pathLen; j += step) {
      const dx = other.path.getX(j) - px;
      const dy = other.path.getY(j) - py;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

/** V4 hunter helper: is the straight path toward the prey clear enough to
 *  boost? Samples 4 points along the heading; any foreign body within 55px
 *  of a sample point vetoes the boost. Hunters were suicide-boosting straight
 *  through the converging crowd (owner: "bots keeps dieing by hitting each
 *  other"). Works far from players (AI head hash covers every alive snake). */
function hunterPathClear(snake: Snake, state: GameState): boolean {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const a = snake.angle;
  for (let s = 1; s <= 4; s++) {
    const d = s * 45; // 45..180px ahead
    const px = hx + Math.cos(a) * d;
    const py = hy + Math.sin(a) * d;
    const near = _aiHeadHash.query(px, py, 70);
    for (let i = 0; i < near.length; i++) {
      const oid = near[i].id as string;
      if (oid === snake.id) continue;
      const other = state.snakes.get(oid);
      if (!other || !other.alive) continue;
      const pathLen = other.path.length;
      if (pathLen < 4) continue;
      const step = Math.max(4, Math.floor(pathLen / 10));
      for (let j = 4; j < pathLen; j += step) {
        const dx = other.path.getX(j) - px;
        const dy = other.path.getY(j) - py;
        if (dx * dx + dy * dy < 55 * 55) return false;
      }
    }
  }
  return true;
}

/** V4 BOOST SAFETY GATE: offensive boosts (personality / food / attack) must
 *  not fire with a foreign body right ahead — boost = higher speed = longer
 *  turn radius = guaranteed faceplant into the wall the bot refused to see.
 *  `covered` = bot is inside the engine bodyHash range (near a player) → use
 *  the precise body-hash ray; otherwise fall back to head-hash sampling. */
function boostPathClear(snake: Snake, state: GameState, covered: boolean): boolean {
  const hx = snake.path.headX;
  const hy = snake.path.headY;
  const a = snake.angle;
  if (covered) {
    return castBodyRay(hx, hy, a, 170, 4, snake.id, 12) === Infinity;
  }
  for (let s = 1; s <= 4; s++) {
    const d = s * 42; // 42..168px ahead
    const px = hx + Math.cos(a) * d;
    const py = hy + Math.sin(a) * d;
    const near = _aiHeadHash.query(px, py, 64);
    for (let i = 0; i < near.length; i++) {
      const oid = near[i].id as string;
      if (oid === snake.id) continue;
      const other = state.snakes.get(oid);
      if (!other || !other.alive) continue;
      const pathLen = other.path.length;
      if (pathLen < 4) continue;
      const step = Math.max(4, Math.floor(pathLen / 10));
      for (let j = 4; j < pathLen; j += step) {
        const dx = other.path.getX(j) - px;
        const dy = other.path.getY(j) - py;
        if (dx * dx + dy * dy < 55 * 55) return false;
      }
    }
  }
  return true;
}

// ============================================================================
// MAIN LOOP — Called every tick for all bots
// ============================================================================

// PERF: Stagger FULL AI bots into N groups so they don't all compute
// expensive AI (body scan + head-on + personality) on the same tick.
// Each tick only processes 1/N of the FULL AI bots; others reuse last
// targetAngle. LITE AI (far bots) is cheap and always runs.
const AI_STAGGER_GROUPS = 3;

export function updateAllBotAI(
  state: GameState,
  foodHash?: SpatialHash,
  bodyHash?: SpatialHash,
): void {
  const ac = state.arenaConfig;
  _ac = ac; // Set module-level ref for type updaters and helpers
  _foodHash = foodHash ?? null; // PERF: Set food hash for spatial food queries
  // V3: engine's collision body hash (LAST tick's build — bodies near every
  // player). All survival probes read this instead of head-derived guesses.
  _aiBodyHash = bodyHash ?? null;
  // P0 OPTIMIZATION: Build head hash once for all bots to share.
  buildAIHeadHash(state.snakes, state.tickCount);

  // P2 OPTIMIZATION: Cache player position for distance-based AI tiering.
  // G1 (Tier-2): reference is now the NEAREST ALIVE REAL PLAYER (multiplayer-
  // safe — the online server hosts several players; freezing/tiering relative
  // to one arbitrary player would freeze bots sitting next to another player).
  // Hunters steer toward the nearest player from anywhere on the map.
  const anchors = collectFreezeAnchors(state.snakes);
  const nearestOut = { x: 0, y: 0 };
  const hasAnchor = anchors.length > 0;

  // PERF: AI stagger group — only this group runs FULL AI this tick.
  const staggerSlot = state.tickCount % AI_STAGGER_GROUPS;
  let fullAiCounter = 0;

  // Arena-specific AI params
  const farDistSq = ac.aiDistanceTierSq;
  const rankedFarDistSq = ac.rankedAiDistanceTierSq;
  const bodyScanDist = ac.bodyScanDist;
  const headOnRange = ac.headOnRange;
  const playerFleeRangeSq = ac.playerFleeRangeSq;
  const sightRangeSq = ac.sightRangeSq;
  const foodSeekRangeSq = ac.foodSeekRangeSq;
  const wallBoundary = state.boundaryRadius;
  const retargetInterval = ac.retargetInterval;
  const foodAggMult = ac.foodAggressionMult;
  const botBoostMult = ac.botBoostMult;
  const rankedBodyScanDist = bodyScanDist * 3;
  const rankedBodyScanCone = Math.PI * 0.7;
  // V4: deterministic LITE-survival stagger counter (deep segment sampling on
  // every 2nd tick per bot; emergency head repulsion runs every tick).
  let liteAiCounter = 0;

  for (const [id, snake] of state.snakes) {
    if (!snake.isBot || !snake.alive) continue;
    const data = getBotData(id);
    if (!data) continue;

    // ── G1/P2: Fast freeze check — skip entire AI pipeline if pre-flagged as frozen ──
    // (SERVER OPT preserved from the V3 port: the movement loop pre-computes
    // isFrozen + anchor fields per bot; bots flagged frozen skip ALL AI work.)
    const preFrozen = (snake as any).isFrozen;
    if (preFrozen !== undefined && preFrozen && !data.isHunter && data.stalkerFor == null && !walkInActive(data)) {
      continue;
    }

    // ── G1/P2: nearest player (single pass) — feeds freeze + tiering + hunters ──
    // SERVER OPT: reuse the movement loop's pre-computed anchor values when
    // present; fall back to the anchor scan otherwise.
    let playerX = (snake as any)._anchorX ?? NaN;
    let playerY = (snake as any)._anchorY ?? NaN;
    let nearestSq = (snake as any)._anchorDistSq ?? Infinity;
    if (!Number.isFinite(nearestSq) && hasAnchor) {
      nearestSq = nearestAnchor(anchors, snake.path.headX, snake.path.headY, nearestOut);
      if (Number.isFinite(nearestSq)) {
        playerX = nearestOut.x;
        playerY = nearestOut.y;
      }
    }

    // ── PER-PLAYER STALKER OVERRIDE (owner 2026-12-03) ──
    // A stalker steers toward its ASSIGNED player (not the nearest one), from
    // anywhere on the map. The freeze checks below exempt stalkers via
    // `data.stalkerFor == null` and getBotIsHunter() (engine-side loops), so
    // the approach never stalls. Near-range behavior stays the bot's own
    // aggressive personality (predator cut / coiler orbit / interceptor
    // strike) — engaging, but at NORMAL speed and without boost.
    if (data.stalkerFor) {
      const assigned = state.snakes.get(data.stalkerFor);
      if (!assigned || !assigned.alive || assigned.isBot) {
        data.stalkerFor = null; // released — the sweep reassigns within ~1s
      } else {
        playerX = assigned.path.headX;
        playerY = assigned.path.headY;
        const sdx = snake.path.headX - playerX;
        const sdy = snake.path.headY - playerY;
        nearestSq = sdx * sdx + sdy * sdy;
      }
    }

    // ── G1: HARD FREEZE — bots beyond BOT_FREEZE_DIST of every player ──
    // Skip ALL AI (no timers, no steering, no boost). The bot is a static
    // world object until a player comes within range. Hunters are exempt.
    // (Infinity when no players → frozen; engine/server movement loops apply
    // the SAME check via getBotIsHunter, so frozen bots genuinely never move.)
    if (preFrozen === undefined && !data.isHunter && data.stalkerFor == null && !walkInActive(data) && isFreezeDistSq(nearestSq)) continue;

    data.retargetTimer--;
    data.wanderChangeTimer = Math.max(0, data.wanderChangeTimer - 1);

    // ══ V3 COILED-ORBIT (runs for every non-frozen bot, near or far) ══
    // When enclosed by a surrounding body wall the bot CURLS inside the coil
    // instead of ramming it — handled entirely here (steering + boost off).
    // updateCoiledOrbit returns true when coiled: skip ALL other layers.
    const coiledHandled = updateCoiledOrbit(snake, data);

    // ── P2: Distance-based AI tiering ──
    const isRanked = data.type === 'ranked';
    const farThresholdSq = isRanked ? rankedFarDistSq : farDistSq;
    const dxToPlayer = snake.path.headX - playerX;
    const dyToPlayer = snake.path.headY - playerY;
    const isFarFromPlayer = !Number.isFinite(nearestSq) || (dxToPlayer * dxToPlayer + dyToPlayer * dyToPlayer > farThresholdSq);

    // ── AI Tier ──
    let defensiveBoost = false;
    let ranFullAI = false;
    if (coiledHandled) {
      // pure survival curl — nothing else may steer this bot
    } else if (!isFarFromPlayer) {
      // ── Layer 1: UNIVERSAL SURVIVAL — runs EVERY tick so bots always
      // turn to save themselves.
      // V3: probe the ENGINE BODY HASH (real killer geometry, sees coiled
      // bodies whose heads are far away) with fallback to the old head-hash
      // cone scan when no body hash is available.
      const bodyThreat = _aiBodyHash
        ? scanBodyAheadProbes(snake, data)
        : scanBodyAhead(
            snake, state.snakes, _aiHeadHash,
            isRanked ? rankedBodyScanDist : bodyScanDist,
            isRanked ? rankedBodyScanCone : BODY_SCAN_CONE,
          );
      // V4 FIX — head-on was evaluated ONLY when no body threat existed. In a
      // crowd a body threat almost ALWAYS exists, so two bots meeting
      // head-to-head were both blind to the approach (body hash holds segments
      // from index 1 — an approaching HEAD is invisible to it) and killed each
      // other. checkHeadOnThreat now ALWAYS runs; body geometry wins the
      // blend when both fire.
      const headOnThreat = checkHeadOnThreat(snake, state.snakes, _aiHeadHash);
      // V5: when no immediate body/head-on threat fires, PREDICT crossing
      // heads — dodge the collision 0.15-0.4s BEFORE it happens instead of
      // reacting at the last instant (or never).
      const interceptThreat = (bodyThreat === null && headOnThreat === null)
        ? scanHeadIntercept(snake, state)
        : null;

      const strongBody = bodyThreat !== null && bodyThreat.severity > 0.3;
      if (strongBody || headOnThreat || interceptThreat) {
        let fleeAngle: number;
        let severity: number;
        if (strongBody) {
          fleeAngle = bodyThreat!.avoidAngle;
          severity = headOnThreat ? Math.max(bodyThreat!.severity, 0.6) : bodyThreat!.severity;
        } else if (headOnThreat) {
          fleeAngle = headOnThreat!.avoidAngle;
          severity = 0.6;
        } else {
          fleeAngle = interceptThreat!.avoidAngle;
          severity = interceptThreat!.severity;
        }
        const blend = 0.2 + 0.8 * severity;
        const evaded = lerpAngle(data.targetAngle, fleeAngle, blend);
        steerToward(data, evaded, 0.7);
        // V4: defensive boost ONLY through clear water — boosting at close
        // range inside a crowd is how bots died face-first into the wall
        // they were escaping (boost = longer turn radius).
        data.wantBoost = severity > 0.7 && boostPathClear(snake, state, true);
        defensiveBoost = data.wantBoost;
        ranFullAI = true; // survival already steered; skip personal-space blend below
      } else {
        // ── Layer 3: PERSONALITY / STRATEGY — staggered (expensive food
        // cluster scan + guard logic). Bots NOT in this tick's stagger
        // slot keep their last targetAngle and fall through to wall +
        // collision avoidance + boost pacing, so movement stays smooth.
        if (fullAiCounter++ % AI_STAGGER_GROUPS === staggerSlot) {
          if ((data.panicTicks ?? 0) > 0) {
            // V5.2 PANIC LATCH: the emergency reflex is escaping a body —
            // personality (food / chase / guard targets) must NOT re-anchor
            // this bot onto the very threat it is turning away from.
            // ranFullAI stays false → the shared collision-avoidance pass
            // still runs below (extra protection while panicking).
          } else {
            ranFullAI = true;
            if (!isRanked) {
              const guardAngle = computeGuardRankedAngle(snake, state);
              if (guardAngle !== null) {
                steerToward(data, guardAngle, 0.4);
                data.wantBoost = true;
              } else {
                updateBotPersonality(snake, data, state, ac);
              }
            } else {
              updateBotPersonality(snake, data, state, ac);
            }
          }
        }
        // V4: mild PRE-STEER for far-ahead probe hits (severity ≤ 0.3). The
        // old code IGNORED anything past the strong threshold, so bots walked
        // straight into a body they had SEEN 190px ahead and only reacted
        // when it was close (turn-lag doom in dense areas). Bend the goal
        // slightly toward the escape heading; the staggered goal is kept.
        if (bodyThreat && bodyThreat.severity <= 0.3) {
          data.targetAngle = lerpAngle(data.targetAngle, bodyThreat.avoidAngle, 0.25);
        }
        // else: staggered-skip → ranFullAI stays false → the shared
        // collision-avoidance block below runs (personal-space repulsion +
        // body proximity for aggressive types), a cheap safety net between
        // personality ticks.
      }

      // ── STALKER APPROACH (near tier, owner 2026-12-03): the personality
      // AI (graze/orbit/bait) can stall short of the assigned player — keep
      // closing until the engagement range. Survival above already won the
      // blend; Layer 1.5 collision avoidance runs after this.
      if (data.stalkerFor != null && !isNaN(playerX) && nearestSq > STALKER_CONTACT_SQ) {
        const approachAngle = Math.atan2(playerY - snake.path.headY, playerX - snake.path.headX);
        data.targetAngle = lerpAngle(data.targetAngle, approachAngle, 0.45);
      }
    } else {
      // ── LITE AI: Far from player ──
      // V4: far bots are NOT blind anymore. liteSurvival probes the AI head
      // hash (every alive snake) and steers them away from foreign bodies
      // while they converge on the crowd ring. The old code gave them ZERO
      // avoidance here — the pull ring turned the crowd into a kill funnel
      // (98% of bot deaths were avoidable bot-vs-bot rams, see death audit).
      let liteDanger = false;
      liteAiCounter++;
      // V5: once a bot is "hot" (deep pass found a body inside 220px), sample
      // deep EVERY tick until a deep pass comes back clear — a body that
      // slipped between coarse samples gets caught on the very next tick.
      const deep = data.liteHot === true || (liteAiCounter + state.tickCount) % 2 === 0;
      if ((data.panicTicks ?? 0) > 0) {
        // V5.2 PANIC LATCH: no hunt steer, no pull-ring bias — plain wander
        // only; the emergency reflex below owns the escape.
        steerToWander(data, snake);
      } else if ((data.isHunter || data.stalkerFor != null) && !isNaN(playerX)) {
        // Hunter bots steer toward the player from anywhere on the map.
        // Stalkers (owner 2026-12-03): toward their ASSIGNED player — the
        // override above already aimed playerX/Y at them. Slightly softer
        // pull than hunters (0.5 vs 0.6): a steady visible walk-in.
        const huntAngle = Math.atan2(playerY - snake.path.headY, playerX - snake.path.headX);
        steerToward(data, huntAngle, data.isHunter ? 0.6 : 0.5);
      } else if (Number.isFinite(nearestSq) && nearestSq > BOT_PULL_RING_SQ) {
        // POPULATION RING + CROWD OFFSET: far bots drift back toward the
        // nearest player at an 80% pull — but to a slowly drifting orbit
        // point AROUND the player (500-1400 px), so the crowd gathers
        // naturally instead of conga-lining onto the player's head.
        const cr = data.crowd!;
        if (cr.timer <= 0) {
          cr.angle += (Math.random() - 0.5) * 1.6;
          cr.radius = 500 + Math.random() * 900;
          cr.timer = 480 + Math.floor(Math.random() * 420);
        }
        cr.timer--;
        const tx = playerX + Math.cos(cr.angle) * cr.radius;
        const ty = playerY + Math.sin(cr.angle) * cr.radius;
        steerToWander(data, snake, tx, ty, BOT_PULL_STRENGTH);
      } else {
        steerToWander(data, snake);
      }
      // Survival runs AFTER goal steering so danger always wins the blend.
      liteDanger = liteSurvival(snake, data, state, deep);
      if (data.stalkerFor != null) {
        // Stalkers boost ONLY while far (fast approach), then fight at
        // normal speed inside 250px — the engagement itself stays readable
        // and killable (owner 2026-12-03). The emergency-reflex boost cut
        // still overrides this when a body/head blocks the path.
        data.wantBoost = !liteDanger && nearestSq > STALKER_BOOST_FAR_SQ;
      } else if (data.isHunter && !isNaN(playerX)) {
        // V4: hunters only boost through CLEAR water — they were
        // suicide-boosting straight through the converging crowd.
        data.wantBoost = !liteDanger && hunterPathClear(snake, state);
      } else if (liteDanger) {
        // Never sprint while a foreign body is brushing the head.
        data.wantBoost = false;
      }
    } // close isFarFromPlayer else

    // ── Layer 1.5: Collision Avoidance — SKIP for far bots (PERF FIX).
    // Far bots have no nearby snakes to avoid (PS_RANGE=300px). The
    // _aiHeadHash.query() costs ~700ns/bot × 999 bots = ~700μs/tick.
    // Skipping far bots eliminates ~80% of these queries.
    // Only hunter bots (steering toward player) need it for safety.
    // FULL AI bots already handled body/head-on threats — skip to avoid
    // double-blending their carefully computed avoidance angles.
    // V3: coiled bots skip it too — the orbit curl must not be blended with
    // personal-space repulsion (that would steer the head INTO the wall).
    if (!coiledHandled && (!isFarFromPlayer || data.isHunter) && !ranFullAI) {
      runCollisionAvoidance(snake, data, state, isFarFromPlayer, isRanked, playerFleeRangeSq);
    }

    // ── Wall avoidance ──
    data.targetAngle = wallAvoidAngle(snake.path.headX, snake.path.headY, data.targetAngle, wallBoundary);

    // ── V4 BOOST SAFETY GATE (offensive boosts only) ──
    // Never sprint with a foreign body right ahead: boost = higher speed =
    // longer turn radius = guaranteed faceplant into the wall the bot did
    // not see. Defensive boosts (threat evasion) bypass this gate; coiled
    // bots never boost anyway. The gate is a straight-path probe — cheap.
    if (data.wantBoost && !defensiveBoost && !coiledHandled) {
      const covered = Number.isFinite(nearestSq) && nearestSq < 2300 * 2300;
      if (!boostPathClear(snake, state, covered)) data.wantBoost = false;
    }

    // ── Per-arena offensive boost scaling & burst pacing ──
    // Defensive boosts (body threat evasion) are always honored.
    // Offensive boosts (from personality/hunting) are paced in natural human-like bursts.
    // V3: coiled bots never boost (curl is a no-score survival state).
    if (coiledHandled) {
      data.wantBoost = false;
      if ((data.boostCooldownTicks ?? 0) > 0) {
        data.boostCooldownTicks = (data.boostCooldownTicks ?? 0) - 1;
      }
      data.boostBurstTicks = 0;
    } else if (defensiveBoost) {
      data.wantBoost = true;
    } else if (data.wantBoost) {
      if ((data.boostCooldownTicks ?? 0) > 0) {
        data.boostCooldownTicks = (data.boostCooldownTicks ?? 0) - 1;
        data.wantBoost = false;
      } else {
        data.boostBurstTicks = (data.boostBurstTicks ?? 0) + 1;
        if (data.boostBurstTicks >= 30) {
          data.boostBurstTicks = 0;
          data.boostCooldownTicks = 60 + Math.floor(Math.random() * 60);
          data.wantBoost = false;
        } else {
          data.wantBoost = true;
        }
      }
    } else {
      if ((data.boostCooldownTicks ?? 0) > 0) {
        data.boostCooldownTicks = (data.boostCooldownTicks ?? 0) - 1;
      }
      data.boostBurstTicks = 0;
    }

    // ── STALKER BOOST POLICY (final override, owner 2026-12-03) ──
    // Boost is purely the approach sprint: only while beyond the 250px
    // engagement range, never as a flee, never inside the fight — so the
    // encounter itself stays normal-speed, readable and killable.
    if (data.stalkerFor != null && !coiledHandled) {
      const dxs = snake.path.headX - playerX;
      const dys = snake.path.headY - playerY;
      data.wantBoost = (dxs * dxs + dys * dys) > STALKER_BOOST_FAR_SQ;
    }

    // ── CLUMSY MISTAKE DRIFT (owner 2026-12-03 "easier to kill bots") ──
    // A clumsy bot periodically commits a steering mistake: it holds a
    // heading 0.35-1.1 rad off its real decision for ~0.7-1.25s, then
    // corrects. No new mistake starts while a panic escape is running.
    // This is what makes clumsy bots cut across bodies and miss easy
    // escapes — the kill comes from THEIR error, not from harder hits.
    if (data.clumsy) {
      if ((data.mistakeTicks ?? 0) > 0) {
        data.mistakeTicks = data.mistakeTicks! - 1;
        if ((data.panicTicks ?? 0) <= 0) {
          const raw = data.targetAngle + (data.mistakeAngle ?? 0);
          data.targetAngle = raw;
        }
      } else if (state.tickCount >= (data.nextMistakeAt ?? 0) && (data.panicTicks ?? 0) <= 0) {
        // 2026-12-04 owner round: mistakes more frequent + bigger — clumsy bots
        // drift 0.45-1.3 rad (~26-75°) for ~0.9-1.6s, every 2.3-5s.
        data.mistakeTicks = 55 + Math.floor(Math.random() * 45); // ~0.9-1.6s
        data.mistakeAngle = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.85);
        data.nextMistakeAt = state.tickCount + 140 + Math.floor(Math.random() * 160); // 2.3-5s
        const raw = data.targetAngle + data.mistakeAngle;
        data.targetAngle = raw;
      }
    }

    // ── Output ──
    snake.targetAngle = data.targetAngle;
  }
}

// ═══ V5 EVERY-TICK EMERGENCY SURVIVAL ══════════════════════════════════════
// updateAllBotAI runs on a THROTTLED schedule (aiTickThrottle 2-6 ticks =
// 100-600ms between full decisions). Between decisions a bot crosses 20-90px
// of UNSAMPLED space — enough to brain itself on a body or head it never
// saw. This pass is called by the engine EVERY tick (before movement) and is
// pure reflex, using the fresh per-tick data the engine already has:
//   1. foreign head within 130px → instant steer-away
//   2. predicted head intercept within 24 ticks → dodge NOW (parity split)
//   3. foreign body inside the current heading (engine body hash — the real
//      killer geometry) → clearest-escape blend + IMMEDIATE BOOST CUT
//        (boost = 2x speed + 1.35x turn radius = faceplant)
// It overrides snake.targetAngle directly and mirrors into data.targetAngle
// so the next full-AI tick starts from the corrected heading. Frozen bots
// and coiled bots are skipped (no motion / orbit handles them).
export function updateBotEmergencySurvival(
  state: GameState,
  bodyHash: SpatialHash | null,
  anchors: FreezeAnchor[],
): void {
  // V5: NO early return when anchors are empty — non-hunter bots are frozen
  // anyway (per-bot freeze check below), but HUNTERS never freeze and still
  // die to avoidable rams while roaming without players. They get reflexes.
  _aiBodyHash = bodyHash ?? _aiBodyHash;
  buildAIHeadHash(state.snakes, state.tickCount);
  for (const [id, snake] of state.snakes) {
    if (!snake.isBot || !snake.alive) continue;
    const data = getBotData(id);
    if (!data) continue;
    if (data.coiled?.active) {
      // V5.4 COIL THREAT AWARENESS — DEATH AUDIT PROOF: 10/10 remaining
      // bot-vs-bot victims were COILED at death. The orbit only steers the
      // bot's own curl — it never watches threats, so a coiled bot was a
      // blind, slow-moving target any passing head or body could clip.
      // The coil stays a defense, but an incoming head or a body closing on
      // the orbit BREAKS the coil immediately: the emergency reflexes own
      // the escape from the next tick.
      const cs = data.coiled;
      const chx = snake.path.headX;
      const chy = snake.path.headY;
      let coilThreatX = 0, coilThreatY = 0, coilThreatD = Infinity;
      // CLUMSY TIER round 3: coil-threat awareness dulled (heads 90px → 30px,
      // bodies 40px → 15px) — a coiled clumsy bot registers an incoming head
      // or body almost at contact, so the coil often eats the hit.
      const coilHeadR = data.clumsy ? 30 : 90;
      const coilBodyR = data.clumsy ? 15 : 40;
      const headsC = _aiHeadHash.query(chx, chy, coilHeadR);
      for (let i = 0; i < headsC.length; i++) {
        if (headsC[i].id === id) continue;
        const dd = Math.hypot(headsC[i].x - chx, headsC[i].y - chy);
        if (dd < coilThreatD) { coilThreatD = dd; coilThreatX = headsC[i].x; coilThreatY = headsC[i].y; }
      }
      if (_aiBodyHash && coilThreatD === Infinity) {
        const bodiesC = _aiBodyHash.query(chx, chy, coilBodyR);
        for (let i = 0; i < bodiesC.length; i++) {
          if (bodiesC[i].id === id) continue;
          const dd = Math.hypot(bodiesC[i].x - chx, bodiesC[i].y - chy);
          if (dd < coilThreatD) { coilThreatD = dd; coilThreatX = bodiesC[i].x; coilThreatY = bodiesC[i].y; }
        }
      }
      if (coilThreatD < Infinity) {
        // EMERGENCY COIL BREAK — steer straight away from the threat and
        // forbid re-coiling for ~0.8s (8 detect cycles at the 6-tick AI
        // throttle), otherwise the detect cycle re-coils in the same zone.
        cs.active = false;
        cs.detectTimer = COIL_DETECT_INTERVAL_TICKS;
        cs.suppressTicks = 8;
        data.panicTicks = 15;
        data.wantBoost = false;
        data.boostPhaseOn = false;
        data.boostConfirmLen = 0;
        data.threatMemoX = coilThreatX;
        data.threatMemoY = coilThreatY;
        data.threatMemoTick = state.tickCount + 120;
        const awayA = Math.atan2(chy - coilThreatY, chx - coilThreatX);
        const relAway = normalizeAngle(awayA - snake.angle);
        // near-U-turn: commit to the parity side (same rule as the reflex)
        const breakA = Math.abs(Math.abs(relAway) - Math.PI) < 0.6
          ? normalizeAngle(snake.angle + (idParity(id) === 0 ? 1 : -1) * (Math.PI - 0.5))
          : awayA;
        data.targetAngle = breakA;
        snake.targetAngle = breakA;
      }
      continue;
    }
    if (!data.isHunter && !walkInActive(data) && isFreezeDistSq(nearestAnchorDistSq(anchors, snake.path.headX, snake.path.headY))) continue;

    // CLUMSY TIER: the reflex layer fires only every OTHER tick (id-parity
    // spread so clumsy bots don't all blink on the same tick). An in-flight
    // panic escape (panicTicks > 0) always continues — no suicide from a
    // half-finished dodge. Net effect: clumsy bots react ~1 frame late.
    if (data.clumsy && (data.panicTicks ?? 0) <= 0 && ((state.tickCount + idParity(id)) & 1) === 0) continue;

    const hx = snake.path.headX;
    const hy = snake.path.headY;
    let curAngle = snake.targetAngle;
    let danger = false;

    // (1) head repulsion — V5.3 VECTOR-SUMMED, not sequential-lerp.
    // DEATH AUDIT PROOF (watch trace of dying bots): with two heads in the
    // ring the OLD sequential lerp pulled the target angle in OPPOSITE
    // directions and CANCELLED (repel d=98 -> 0.30 then repel d=122 ->
    // -0.09 — back where it started) so the bot drove straight between the
    // two threats and clipped one. Vector summation steers along the
    // combined away-direction (the bisector for a flanking pair) instead.
    // CLUMSY TIER (owner 2026-12-04: "make it just 5 px"): head danger sight
    // 130px → 5px — a head is invisible to them until it is ON them.
    const repelR = data.clumsy ? 5 : 130;
    const near = _aiHeadHash.query(hx, hy, repelR);
    let repelX = 0, repelY = 0, repelN = 0;
    let threatX = 0, threatY = 0, threatBestD = Infinity;
    for (let i = 0; i < near.length; i++) {
      const oid = near[i].id as string;
      if (oid === snake.id) continue;
      const dx = near[i].x - hx;
      const dy = near[i].y - hy;
      const dSq = dx * dx + dy * dy;
      if (dSq < repelR * repelR && dSq > 1) {
        const d = Math.sqrt(dSq);
        const wgt = 1 - d / repelR; // closer head = stronger push
        repelX += (-dx / d) * wgt;
        repelY += (-dy / d) * wgt;
        repelN++;
        if (d < threatBestD) { threatBestD = d; threatX = near[i].x; threatY = near[i].y; }
      }
    }
    if (repelN > 0) {
      const m = Math.hypot(repelX, repelY);
      if (m > 1e-6) {
        let repelAngle = Math.atan2(repelY, repelX);
        // V5.3 U-TURN COMMITMENT: when the resultant escape points BACKWARD
        // (near ±π from the heading) the shortest-path lerp is numerically
        // ambiguous (the knife-edge wraps either way tick by tick) and the
        // bot jittered instead of turning — a chaser behind ran it down.
        // Commit to a fixed sideway-back escape (~151°) on the bot's
        // id-parity side so paired bots break consistently and the turn
        // always lands.
        const relR = normalizeAngle(repelAngle - snake.angle);
        if (Math.abs(Math.abs(relR) - Math.PI) < 0.6) {
          const side = idParity(snake.id) === 0 ? 1 : -1;
          repelAngle = normalizeAngle(snake.angle + side * (Math.PI - 0.5));
        }
        const w = Math.min(0.8, 0.2 + 0.6 * Math.min(1, m));
        curAngle = lerpAngle(curAngle, repelAngle, w);
        danger = true;
      }
    }

    // (2) head-intercept prediction (only when no head is already in the face)
    // CLUMSY TIER: skipped entirely — a crossing head is invisible to them
    // until it is 65px away, which is exactly why they die to cut-offs.
    if (!danger && !data.clumsy) {
      const intercept = scanHeadIntercept(snake, state);
      if (intercept) {
        curAngle = lerpAngle(curAngle, intercept.avoidAngle, 0.5 + 0.3 * intercept.severity);
        danger = true;
      }
    }

    // (3) body probe along the CURRENT heading — 3 sample points over
    // max(150, speed*45) px. The engine body hash only covers 2500px around
    // players; outside that band the throttled deep sampling in
    // updateAllBotAI (V5 hot latch) still covers the far bot.
    if (_aiBodyHash) {
      // CLUMSY TIER: probe at ~40px — bodies appear "too late" to dodge a
      // cut-off (owner round 3: bots still too hard to kill).
      const scanDist = data.clumsy ? Math.max(40, snake.speed * 10) : Math.max(150, snake.speed * 45);
      let hitDist = Infinity;
      for (let s = 1; s <= 3; s++) {
        const d = (scanDist / 3) * s;
        const px = hx + Math.cos(snake.angle) * d;
        const py = hy + Math.sin(snake.angle) * d;
        if (probeBodyDist(px, py, snake.id, 13) < Infinity) { hitDist = d; break; }
      }
      if (hitDist < Infinity) {
        // clearest of 5 escape headings (2 per side + full reverse)
        let bestA = curAngle;
        let bestRay = -1;
        for (const off of EMERGENCY_ESCAPE_OFFSETS) {
          const a = normalizeAngle(snake.angle + off);
          const ray = castBodyRay(hx, hy, a, scanDist * 0.8, 3, snake.id, 13);
          if (ray > bestRay) { bestRay = ray; bestA = a; }
        }
        // CLUMSY TIER round 3: half-hearted escape (0.4 vs 0.75) — the dodge
        // often fails to complete before impact.
        curAngle = lerpAngle(curAngle, bestA, data.clumsy ? 0.4 : 0.75);
        danger = true;
      }
    }

    // (4) V5.1 LATERAL BODY GUARD — the forward probe (3) only sees threats
    // IN FRONT. The death audit's remaining kills were bots traveling in
    // PARALLEL drifting sideways into a neighbor's body spine (killer head
    // 8-50px from the victim at impact, both at cruise speed) — nothing in
    // the brain watched the SIDES. Query the body hash around the head and
    // steer away from the nearest foreign segment anywhere in the front-side
    // arc (±115°). This also stops bots sideswiping the PLAYER's body.
    if (_aiBodyHash) {
      // CLUMSY TIER round 3: lateral guard dulled 90px → 30px — parallel
      // sideswipes against the player's body connect instead of slipping past.
      const LAT = data.clumsy ? 30 : 90;
      const bodyNear = _aiBodyHash.query(hx, hy, LAT);
      let bestD = Infinity;
      let bestBdx = 0, bestBdy = 0;
      for (let i = 0; i < bodyNear.length; i++) {
        const oid = bodyNear[i].id as string;
        if (oid === snake.id) continue;
        const bdx = bodyNear[i].x - hx;
        const bdy = bodyNear[i].y - hy;
        const bSq = bdx * bdx + bdy * bdy;
        if (bSq < 1 || bSq >= bestD) continue;
        bestD = bSq;
        bestBdx = bdx;
        bestBdy = bdy;
      }
      if (bestD < Infinity) {
        const d = Math.sqrt(bestD);
        const bearing = Math.atan2(bestBdy, bestBdx);
        const rel = normalizeAngle(bearing - snake.angle);
        // Not directly behind me (a body I already passed can't kill my head)
        if (Math.abs(rel) < 2.0) {
          const away = normalizeAngle(bearing + Math.PI);
          const blend = 0.35 + 0.45 * (1 - d / LAT);
          curAngle = lerpAngle(curAngle, away, blend);
          danger = true;
        }
      }
    }

    if (danger) {
      snake.targetAngle = curAngle;
      data.targetAngle = curAngle;
      // V5.3 THREAT MEMORY: remember WHERE the danger was (nearest threat
      // head, or own position when the danger came from a body probe) so
      // goal steering avoids re-anchoring into the contested zone for ~2s
      // after the 15-tick panic latch expires.
      if (threatBestD < Infinity) {
        data.threatMemoX = threatX;
        data.threatMemoY = threatY;
      } else {
        data.threatMemoX = hx;
        data.threatMemoY = hy;
      }
      data.threatMemoTick = state.tickCount + 120;
      // V5.2 PANIC LATCH: silence goal steering for the next 15 ticks
      // (0.25s) so the escape completes instead of being re-anchored onto
      // the food orb sitting next to the threat.
      data.panicTicks = 15;
      // boost cut is IMMEDIATE — the 200ms release debounce of getBotBoost
      // is exactly what killed escaping bots (longer radius at boost speed).
      data.wantBoost = false;
      data.boostPhaseOn = false;
      data.boostConfirmLen = 0;
    } else if ((data.panicTicks ?? 0) > 0) {
      data.panicTicks = data.panicTicks! - 1;
    }
  }
}

// V5: escape ladder for the emergency body probe (2 per side + U-turn).
const EMERGENCY_ESCAPE_OFFSETS = [0.9, -0.9, 1.8, -1.8, Math.PI];

// T52 ANTI-FLICKER: asymmetric debounce (60Hz server ticks, and called exactly
// once per bot per tick by both the game server and the offline engine).
// Engage fast (67ms) so escape boosts still fire in time; release slower
// (200ms) so a threat condition hovering on its threshold cannot strobe the
// speed between BASE_SPEED and BOOST_SPEED.
const BOOST_ON_CONFIRM_TICKS = 4;
const BOOST_OFF_CONFIRM_TICKS = 12;

export function getBotBoost(snakeId: string): boolean {
  const d = getBotData(snakeId);
  if (!d) return false;
  // BOOST RATIONING (owner 2026-12-03: "95% of the bot should never boost"):
  // single hard gate the engine reads. Every AI layer may still REQUEST boost
  // (defensive flee, predator cut, hunter clear-path…) — a bot that rolled
  // into the 95% never gains boost speed. STALKERS are the owner-designated
  // engagement exception (max 1 per real player; they boost only while far
  // from their player — see STALKER BOOST POLICY in updateAllBotAI).
  if (!d.boostAllowed && d.stalkerFor == null) return false;
  const raw = d.wantBoost === true;
  const cur = d.boostPhaseOn === true;
  if (raw === cur) {
    d.boostConfirmLen = 0;
    return cur;
  }
  d.boostConfirmLen = (d.boostConfirmLen ?? 0) + 1;
  const need = cur ? BOOST_OFF_CONFIRM_TICKS : BOOST_ON_CONFIRM_TICKS;
  if (d.boostConfirmLen >= need) {
    d.boostPhaseOn = raw;
    d.boostConfirmLen = 0;
    return raw;
  }
  return cur;
}

/** G1: hunter/stalker status for freeze exemption in engine/server loops.
 *  Hunters (bot-ai isHunter) hunt the nearest player; STALKERS (owner
 *  2026-12-03) are dedicated per-player engagement bots — BOTH must stay
 *  awake far from players, so every freeze check (movement loops, collision
 *  eating skip) exempts them here. The name is kept for call-site stability. */
export function getBotIsHunter(snakeId: string): boolean {
  const d = getBotData(snakeId);
  if (!d) return false;
  return d.isHunter || d.stalkerFor != null;
}

/** V3 telemetry/test hook: read a bot's coiled-orbit state without touching
 *  any production path. Used by scripts/bot-sim-test.ts and live debug tooling. */
export function getBotAIDebug(snakeId: string): { coiledActive: boolean; isHunter: boolean } | null {
  const d = getBotData(snakeId);
  if (!d) return null;
  return { coiledActive: d.coiled?.active ?? false, isHunter: d.isHunter };
}

// ─── Bot Spawning ────────────────────────────────────────────────────────────

const nameCounters: Record<BotType, number> = { predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0, ranked: 0 };

// Monotonic counter for unique bot IDs.
// Previous: Date.now() caused ID collisions when two bots died in the same millisecond.
// Fixed: Monotonic counter guarantees uniqueness.
// FIX H9: IDs are now ALSO recycled via _freeBotIds on death (see removeBot)
// so respawn storms no longer grow the online string table forever.
let _botIdCounter = 0;

/** Free pool of dead bot IDs per type — recycled by respawnDeadBots (FIX H9). */
const _freeBotIds: Record<BotType, string[]> = {
  predator: [], coiler: [], baiter: [], interceptor: [], grazer: [], trapper: [], ranked: [],
};

function pickBotName(type: BotType, botId?: string): string {
  // T49 NAME FIX: deterministic id-derived names (see deriveBotName).
  // Supersedes FIX OFF-12's "Base-<id>" suffix scheme — prefix+base reads
  // like a real player name and is still injective per id, so leaderboards
  // and kill screens never show two live bots with the same name.
  if (botId) {
    const derived = deriveBotName(type, botId);
    if (derived) return derived;
  }
  // Fallback for ids without a trailing number (should not exist — every
  // creation site uses "bot-<type>-<n>"): keep the old counter cycle.
  const names = BOT_NAMES[type];
  const idx = nameCounters[type] % names.length;
  nameCounters[type]++;
  return names[idx];
}

function createBotAIData(type: BotType, rank?: number, state?: GameState): BotAIData {
  const data: BotAIData = {
    type, targetAngle: Math.random() * Math.PI * 2, wantBoost: false,
    retargetTimer: 0, wanderAngle: Math.random() * Math.PI * 2,
    wanderChangeTimer: Math.floor(Math.random() * 30),
    isHunter: false,
    // BOOST RATIONING (owner 2026-12-03): 95% of bots can NEVER boost.
    // getBotBoost() hard-gates on this — no AI layer can override it.
    boostAllowed: Math.random() >= BOT_NO_BOOST_FRACTION,
    // CLUMSY TIER: 35% roll clumsy — see BOT_CLUMSY_FRACTION above.
    clumsy: Math.random() < BOT_CLUMSY_FRACTION,
    mistakeTicks: 0,
    nextMistakeAt: 200 + Math.floor(Math.random() * 300),
    stalkerFor: null,
  };
  if (type === 'predator') data.predator = { targetId: null, phase: 'seek', phaseTimer: 0, cutDir: 1 };
  if (type === 'coiler') data.coiler = { targetId: null, orbitDir: 1, orbitRadius: 220, ticksOrbiting: 0 };
  if (type === 'baiter') data.baiter = { chaserId: null, chaseTicks: 0, cooldown: 0 };
  if (type === 'interceptor') data.interceptor = { watchId: null, prevAngle: 0, angleChange: 0, watchTicks: 0, strikeCooldown: 0 };
  if (type === 'trapper') data.trapper = { centerX: 0, centerY: 0, arcAngle: 0, arcDir: 1, arcRadius: 300, arcProgress: 1 };
  // V3: coiled-orbit survival state + crowd-gathering offset (every bot).
  data.coiled = { active: false, dir: 1, detectTimer: Math.floor(Math.random() * COIL_DETECT_INTERVAL_TICKS), escapeTimer: COIL_ESCAPE_PROBE_TICKS, suppressTicks: 0 };
  data.crowd = { angle: Math.random() * Math.PI * 2, radius: 500 + Math.random() * 900, timer: Math.floor(Math.random() * 600) };

  // Roll hunter status — aggressive types can become permanent player hunters
  const isAggressive = type === 'predator' || type === 'coiler' || type === 'interceptor' || type === 'ranked';
  const hunterFrac = state?.arenaConfig.hunterFraction ?? 0;
  if (isAggressive && hunterFrac > 0 && Math.random() < hunterFrac && !data.clumsy) {
    data.isHunter = true;
  }
  if (type === 'ranked') {
    const r = rank ?? 1;
    const ac = state?.arenaConfig;
    const homeMin = ac?.rankedHomeMin ?? 15000;
    const homeMax = ac?.rankedHomeMax ?? 25000;
    const sectorAngle = ((r - 1) / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
    // ISSUE-2 FIX: the 3 Dec map shrink (12000→8000→6000) never scaled the
    // ranked home rings — rankedHomeMin/Max still span 6000-10000px, which on
    // the 6000px map is OUTSIDE the pulsing wall (min wall 5520px). Every
    // ranked bot spawned outside the arena and died at the boundary within a
    // tick, respawned outside again, died again — a permanent ranked death
    // loop (measured: ~8 ranked ids teleporting 5-15Kpx EVERY tick, ranked
    // id counter reached #499 within 30s, wild top-10 score churn). Scale
    // the ring proportionally into the arena so the home band keeps its
    // [min,max] spread but never exceeds 90% of the arena radius.
    const rankedRingCap = (ac?.spawnRadius ?? 12000) * 0.9;
    const rawHomeRadius = homeMin + Math.random() * (homeMax - homeMin);
    const homeRadius = homeMax > rankedRingCap
      ? rawHomeRadius * (rankedRingCap / homeMax)
      : rawHomeRadius;
    data.ranked = {
      rank: r,
      homeAngle: sectorAngle,
      homeRadius,
      sectorWanderAngle: sectorAngle + (Math.random() - 0.5) * 0.5,
      sectorWanderTimer: Math.floor(Math.random() * 120),
    };
    data.targetAngle = sectorAngle;
    data.wanderAngle = sectorAngle;
  }
  return data;
}

// ─── V5 SPAWN AWARENESS (newborn pairs must never land on each other) ────
// THE OLD HOLE: the initial 500-bot fill and the respawn burst checked
// candidates against `_aiHeadHash` — the AI hash that only rebuilds on
// THROTTLED AI ticks. During the spawn burst (60+ bots/tick for ~8 ticks)
// that hash was stale or EMPTY, so every candidate passed "safety" trivially
// and newborn bots materialized 20-200px apart, killing each other within
// the first seconds (death audit: victims aged 0.0-0.3s at t=4-6 in EVERY
// seed run).
//
// THE FIX: a dedicated spawn hash rebuilt at the FIRST spawn attempt of each
// tick and updated with every placed head immediately (later spawns of the
// same batch see earlier ones), plus a short-term "recent spawn points"
// memory enforcing 480px between any two newborns of the last 1.5 seconds —
// batch pairing becomes impossible by construction.

const _spawnHeadHash = new SpatialHash();
let _spawnHashTick = -1;
const _spawnScratch: SpatialEntity = { x: 0, y: 0, radius: 0, id: 0 };
const _recentSpawnPts: { x: number; y: number; tick: number }[] = [];
const SPAWN_PAIR_MIN_DIST_SQ = 480 * 480;
const SPAWN_PAIR_MEMORY_TICKS = 90;

function ensureSpawnHash(state: GameState): void {
  if (_spawnHashTick === state.tickCount) return;
  _spawnHeadHash.clear();
  for (const [sid, s] of state.snakes) {
    if (!s.alive) continue;
    _spawnScratch.x = s.path.headX;
    _spawnScratch.y = s.path.headY;
    _spawnScratch.radius = 0;
    _spawnScratch.id = sid;
    _spawnHeadHash.insert(_spawnScratch);
  }
  _spawnHashTick = state.tickCount;
  // prune expired recent-spawn memory
  const cutoff = state.tickCount - SPAWN_PAIR_MEMORY_TICKS;
  for (let i = _recentSpawnPts.length - 1; i >= 0; i--) {
    if (_recentSpawnPts[i].tick < cutoff) _recentSpawnPts.splice(i, 1);
  }
}

/** V5: true when (x,y) is inside 480px of another newborn from the last
 *  1.5s — the anti batch-pairing gate. */
function spawnSpotTaken(x: number, y: number): boolean {
  for (let i = 0; i < _recentSpawnPts.length; i++) {
    const p = _recentSpawnPts[i];
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx * dx + dy * dy < SPAWN_PAIR_MIN_DIST_SQ) return true;
  }
  return false;
}

function recordSpawn(state: GameState, x: number, y: number): void {
  _recentSpawnPts.push({ x, y, tick: state.tickCount });
  if (_recentSpawnPts.length > 64) _recentSpawnPts.shift();
  // make this head instantly visible to later spawns of the same batch
  _spawnScratch.x = x;
  _spawnScratch.y = y;
  _spawnScratch.radius = 0;
  _spawnScratch.id = 'spawn';
  _spawnHeadHash.insert(_spawnScratch);
}

/** Fast head-only distance check — O(snakes), no body segment scan.
 *  Used during mass spawn of 989 bots where FULL body checks are too expensive. */
function isSafeSpawnHeadOnly(
  x: number, y: number,
  snakes: Map<string, Snake>,
  minDistSq: number,
  headHash: SpatialHash,
): boolean {
  const minDist = Math.sqrt(minDistSq);
  const nearby = headHash.query(x, y, minDist);
  for (let i = 0; i < nearby.length; i++) {
    const s = nearby[i];
    const dx = s.x - x;
    const dy = s.y - y;
    if (dx * dx + dy * dy < minDistSq) return false;
  }
  return true;
}

/** FIX OFF-3: mass-spawn safety with a CHEAP body check. Mass spawn previously
 *  had ZERO body checks — bots materialized inside coils of bigger snakes and
 *  died instantly. Head check + ~20-sample body check for the few snakes whose
 *  head is within 1200px (near-zero cost when the area is empty). */
function isSafeSpawnMass(
  x: number, y: number,
  snakes: Map<string, Snake>,
  minDistSq: number,
  headHash: SpatialHash,
): boolean {
  const SCAN = 1200;
  const nearby = headHash.query(x, y, SCAN);
  const minDist = Math.sqrt(minDistSq);
  for (let i = 0; i < nearby.length; i++) {
    const s = nearby[i];
    const dx = s.x - x;
    const dy = s.y - y;
    if (dx * dx + dy * dy < minDistSq) return false;
    const snake = snakes.get(s.id as string);
    if (!snake || !snake.alive) continue;
    const bodySafeDist = Math.max(40, computeBodyRadius(snake.score) * 4 + 20);
    const bodySafeDistSq = bodySafeDist * bodySafeDist;
    const bodyLen = Math.min(snake.path.length, snake.cachedBodyLength || snake.path.length);
    const step = Math.max(2, Math.floor(bodyLen / 20)); // ~20 samples — cheap
    for (let j = 0; j < bodyLen; j += step) {
      const bdx = snake.path.getX(j) - x;
      const bdy = snake.path.getY(j) - y;
      if (bdx * bdx + bdy * bdy < bodySafeDistSq) return false;
    }
  }
  return true;
}

function isSafeSpawnPos(
  x: number, y: number,
  snakes: Map<string, Snake>,
  headDistSq: number,
  bodyCheckRange: number,
  maxNeighbors: number,
): boolean {
  let neighborCount = 0;
  const neighborAngles: number[] = [];

  for (const [, s] of snakes) {
    if (!s.alive) continue;
    const hdx = s.path.headX - x;
    const hdy = s.path.headY - y;
    const hdSq = hdx * hdx + hdy * hdy;

    // Dynamic head distance: scale with the other snake's body size
    const otherRadius = computeBodyRadius(s.score);
    const otherLength = computeBodyLength(s.score);
    // Min safe head dist = max(100, bodyRadius * 8, bodyLength * 2)
    const minHeadDist = Math.max(100, otherRadius * 8, otherLength * SEGMENT_SPACING * 0.4);
    if (hdSq < minHeadDist * minHeadDist) return false;

    // Neighbor count (within 800px)
    if (hdSq < 800 * 800) {
      neighborCount++;
      neighborAngles.push(Math.atan2(hdy, hdx));
    }

    // Body segment check — only for snakes within bodyCheckRange of head
    if (hdSq < bodyCheckRange * bodyCheckRange) {
      // Safe distance scales with the other snake's body radius
      const bodySafeDist = Math.max(40, otherRadius * 4 + 20);
      const pathLen = s.path.length;
      const step = Math.max(2, Math.floor(pathLen / 50)); // sample ~50 segments max
      for (let i = 0; i < pathLen; i += step) {
        const bx = s.path.getX(i);
        const by = s.path.getY(i);
        const bdx = bx - x;
        const bdy = by - y;
        if (bdx * bdx + bdy * bdy < bodySafeDist * bodySafeDist) return false;
      }
    }
  }

  // Crowded area check
  if (neighborCount > maxNeighbors) return false;

  // Between-snakes check: reject if we're between two snakes whose heads
  // are on roughly opposite sides (angle diff > 120°) and both within 600px
  if (neighborAngles.length >= 2) {
    for (let i = 0; i < neighborAngles.length; i++) {
      for (let j = i + 1; j < neighborAngles.length; j++) {
        const diff = Math.abs(normalizeAngle(neighborAngles[i] - neighborAngles[j]));
        if (diff > Math.PI * 0.67) return false; // > 120° apart = between them
      }
    }
  }

  return true;
}

/** Find a safe spawn position for normal bots.
 *  Uses arenaConfig for spawn ring dimensions.
 *  Returns null if no safe position found (caller should skip/try later). */
function findBotSpawnPos(state: GameState, massSpawn = true, allowForce = false): { x: number; y: number } | null {
  const ac = state.arenaConfig;
  const minDistSq = ac.safeSpawnDist * ac.safeSpawnDist;
  const dMin = ac.botSpawnInner;
  const dMax = ac.spawnRadius * ac.botSpawnOuterFactor;
  ensureSpawnHash(state); // V5: fresh per-tick spawn hash (fixes stale-AI-hash blindness)

  // PLAYER-ANCHORED RESPAWN: steady-state respawns (not the initial mass
  // fill) try to come back near a live player first — see consts above.
  // V3: the INITIAL mass fill anchors too (55% chance, [900, 3400] ring) so
  // the arena is alive around the player from the very first second.
  if ((Math.random() < (massSpawn ? ANCHORED_INITIAL_CHANCE : ANCHORED_RESPAWN_CHANCE)) && state.tickCount < 200000) {
    const pxs: number[] = [];
    const pys: number[] = [];
    for (const [, s] of state.snakes) {
      if (s.isPlayer && s.alive) { pxs.push(s.path.headX); pys.push(s.path.headY); }
    }
    if (pxs.length > 0) {
      const idx = Math.floor(Math.random() * pxs.length);
      const ax = pxs[idx];
      const ay = pys[idx];
      const outerSq = (ac.spawnRadius - 200) * (ac.spawnRadius - 200);
      const ringMin = massSpawn ? ANCHORED_INITIAL_MIN : ANCHORED_RESPAWN_MIN;
      const ringMax = massSpawn ? ANCHORED_INITIAL_MAX : ANCHORED_RESPAWN_MAX;
      for (let attempt = 0; attempt < ANCHORED_RESPAWN_ATTEMPTS; attempt++) {
        const a = Math.random() * Math.PI * 2;
        const d = ringMin + Math.random() * (ringMax - ringMin);
        const x = ax + Math.cos(a) * d;
        const y = ay + Math.sin(a) * d;
        if (x * x + y * y > outerSq) continue;
        if (spawnSpotTaken(x, y)) continue; // V5: newborn-pair gate
        if (massSpawn
          ? isSafeSpawnMass(x, y, state.snakes, minDistSq, _spawnHeadHash)
          : isSafeSpawnPos(x, y, state.snakes, minDistSq, 2000, 2)) {
          recordSpawn(state, x, y);
          return { x, y };
        }
      }
    }
  }

  for (let attempt = 0; attempt < ac.safeSpawnAttempts; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = dMin + Math.sqrt(Math.random()) * (dMax - dMin);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (spawnSpotTaken(x, y)) continue; // V5: newborn-pair gate
    // ISSUE-2: the random path had NO real-player ring (only the generic
    // 250px head-dist) — fallback respawns could land 200-800px from a live
    // player. Every respawn path now refuses the 800px player ring.
    if (!isFarFromRealPlayers(state, x, y, FORCE_PLAYER_RING_PX)) continue;
    if (massSpawn ? isSafeSpawnMass(x, y, state.snakes, minDistSq, _spawnHeadHash) : isSafeSpawnPos(x, y, state.snakes, 250 * 250, 2000, 2)) {
      recordSpawn(state, x, y);
      return { x, y };
    }
  }
  // Only force-place if explicitly allowed (e.g. initial mass spawn)
  if (!allowForce) return null;
  // ISSUE-1: dense-arena fallback — strict placement saturates past ~300
  // bots on the 6000px map (400px head rings + 480px newborn gate cover more
  // area than the map holds). Force placement still refuses to land ON a
  // real player (800px safety ring — the old force had ZERO checks and was
  // the "bot spawned on top of me" bug), keeps the newborn gate and the
  // arena bounds; the 6s spawn shield covers the residual bot-overlap risk.
  for (let attempt = 0; attempt < 12; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = dMin + Math.random() * (dMax - dMin);
    const fx = Math.cos(a) * d;
    const fy = Math.sin(a) * d;
    if (spawnSpotTaken(fx, fy)) continue;
    if (!isFarFromRealPlayers(state, fx, fy, FORCE_PLAYER_RING_PX)) continue;
    recordSpawn(state, fx, fy);
    return { x: fx, y: fy };
  }
  return null; // next tick retries — nothing is lost
}

/** 800px no-spawn ring around alive REAL players (issue-1 force placement). */
const FORCE_PLAYER_RING_PX = 800;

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

// ─── ISSUE-2 BOUNDARY SPAWN RING (owner 2026-12-05: dead bots must spawn
// near the boundary — never randomly on the map, never on other bots or
// real players — then walk toward the players/bots) ──────────────────────────
// Ring geometry on the 6000px map: the pulsing wall shrinks to 92% of the
// arena radius (PULSE_AMPLITUDE 0.08), i.e. 5520px. The ring [0.78R, 0.87R]
// = [4680, 5220] keeps every spawn ≥300px inside the wall at MAX shrink and
// still visibly at the edge of the arena.
const BOUNDARY_SPAWN_INNER_FACTOR = 0.78;
const BOUNDARY_SPAWN_OUTER_FACTOR = 0.87;
const BOUNDARY_SPAWN_ATTEMPTS = 25;
/** Walk-in grace: boundary bots are beyond the 4500px freeze ring of every
 *  player; without the exemption they would freeze at the rim forever. */
const WALK_IN_GRACE_MS = 30_000;

/** Steady-state respawn placement: the boundary ring. Two strictness tiers
 *  inside the ring (strict respawn stack, then lenient head-only check —
 *  both always keep the newborn-pair gate and the 800px real-player ring,
 *  the 6s spawn shield covers residual proximity), and only a fully crowded
 *  ring falls back to the general path — respawns stay at the rim.
 *  (250px head-dist mirrors the old player-anchored respawn strictness;
 *  400px is unsatisfiable at ring density.) */
function findBoundarySpawnPos(state: GameState): { x: number; y: number } | null {
  const ac = state.arenaConfig;
  const rInner = ac.spawnRadius * BOUNDARY_SPAWN_INNER_FACTOR;
  const rOuter = ac.spawnRadius * BOUNDARY_SPAWN_OUTER_FACTOR;
  ensureSpawnHash(state);
  // Tier 1 — strict: body-clear, ≤2 neighbors within 800px
  for (let attempt = 0; attempt < BOUNDARY_SPAWN_ATTEMPTS; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = rInner + Math.random() * (rOuter - rInner);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (spawnSpotTaken(x, y)) continue; // 480px newborn-pair gate
    if (!isFarFromRealPlayers(state, x, y, FORCE_PLAYER_RING_PX)) continue; // never on a player
    if (!isSafeSpawnPos(x, y, state.snakes, 250 * 250, 2000, 2)) continue; // body-clear + ≤2 neighbors
    recordSpawn(state, x, y);
    return { x, y };
  }
  // Tier 2 — lenient: head-only 120px (spawn shield covers the rest)
  for (let attempt = 0; attempt < BOUNDARY_SPAWN_ATTEMPTS; attempt++) {
    const a = Math.random() * Math.PI * 2;
    const d = rInner + Math.random() * (rOuter - rInner);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (spawnSpotTaken(x, y)) continue;
    if (!isFarFromRealPlayers(state, x, y, FORCE_PLAYER_RING_PX)) continue;
    if (!isSafeSpawnHeadOnly(x, y, state.snakes, 120 * 120, _spawnHeadHash)) continue;
    recordSpawn(state, x, y);
    return { x, y };
  }
  return null;
}

/** Nearest alive real player position, or null when no player is alive.
 *  Used for the walk-in heading so boundary bots start moving toward the
 *  action (players) instead of a random direction. */
function nearestRealPlayerPos(state: GameState): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestSq = Infinity;
  for (const [, s] of state.snakes) {
    if (!s.isPlayer || !s.alive) continue;
    const dx = s.path.headX;
    const dy = s.path.headY;
    const dSq = dx * dx + dy * dy; // distance to arena center as the tiebreaker proxy
    if (dSq < bestSq) { bestSq = dSq; best = { x: dx, y: dy }; }
  }
  return best;
}

/** Spawn a ranked bot in its home sector.
 *  Uses arenaConfig for max radius and jitter. */
function findRankedSpawnPos(state: GameState, homeAngle: number, homeRadius: number, massSpawn = true): { x: number; y: number } {
  const ac = state.arenaConfig;
  const maxR = ac.spawnRadius * 0.92;
  const jitter = ac.rankedHomeJitter;
  ensureSpawnHash(state); // V5
  for (let attempt = 0; attempt < 50; attempt++) {
    const a = homeAngle + (Math.random() - 0.5) * 0.2;
    const rJitter = (Math.random() - 0.5) * jitter;
    const r = Math.min(homeRadius + rJitter, maxR);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    // ISSUE-2: ranked respawns must respect the 800px real-player ring too
    if (spawnSpotTaken(x, y)) continue;
    if (!isFarFromRealPlayers(state, x, y, FORCE_PLAYER_RING_PX)) continue;
    if (massSpawn ? isSafeSpawnHeadOnly(x, y, state.snakes, 600 * 600, _spawnHeadHash) : isSafeSpawnPos(x, y, state.snakes, 600 * 600, 600, 1)) {
      recordSpawn(state, x, y);
      return { x, y };
    }
  }
  // Force fallback — still refuse the 800px real-player ring (try a few
  // home-sector angles first; give up only when the whole sector is close
  // to a player, which practically never happens at 10 ranked homes).
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = homeAngle + (Math.random() - 0.5) * 0.4;
    const r = Math.min(homeRadius, maxR);
    const fx = Math.cos(a) * r;
    const fy = Math.sin(a) * r;
    if (!isFarFromRealPlayers(state, fx, fy, FORCE_PLAYER_RING_PX)) continue;
    recordSpawn(state, fx, fy);
    return { x: fx, y: fy };
  }
  const fx = Math.cos(homeAngle) * Math.min(homeRadius, maxR);
  const fy = Math.sin(homeAngle) * Math.min(homeRadius, maxR);
  recordSpawn(state, fx, fy);
  return { x: fx, y: fy };
}

// ─── Bot Starting Score Generation ──────────────────────────────────────────
// FIX OFF-11: normalBotScoreMax/Exp were dead config — every normal bot
// spawned at exactly min score, opening the match as a wall of identical
// 500-score bots. Roll the full configured range, exp-biased toward min
// (exp > 1 = most bots small, rare big ones) so start variety looks organic.
function generateNormalBotScore(state: GameState): number {
  const acfg = state.arenaConfig;
  const min = acfg.normalBotScoreMin;
  const max = acfg.normalBotScoreMax;
  const exp = acfg.normalBotScoreExp > 0 ? acfg.normalBotScoreExp : 1;
  if (!max || max <= min) return min;
  return Math.floor(min + (max - min) * Math.pow(Math.random(), exp));
}

// Ranked scores are per-arena via state.arenaConfig.rankedScores
// Apply ±12% jitter so scores look organic (e.g. 50000 → 48234), not round figures
function getRankedScore(rank: number, state: GameState): number {
  const base = state.arenaConfig.rankedScores[(rank - 1) % state.arenaConfig.rankedScores.length] ?? 5000;
  const jitter = 0.88 + Math.random() * 0.24; // 88%–112%
  return Math.floor(base * jitter);
}

export function spawnBots(
  state: GameState,
  config: BotSpawnConfig = DEFAULT_BOT_MIX,
  createSnakeFn: (id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType) => Snake,
): void {
  const now = nowMs();
  // ISSUE-4 FIX: ids MUST come from the SAME global counter the respawn
  // path uses. The old local botIndex produced ids like bot-coiler-150 that
  // the counter minted AGAIN later (bot-<type>-<counter> with counter=150
  // and type=coiler collides with spawnBots' global index 150) — the new
  // snake SILENTLY OVERWROTE the live one in state.snakes (identity theft:
  // the audit caught a "0.18s re-entry" that was really this collision).
  // One shared monotonic counter = globally unique ids forever.
  void 0;
  const types: BotType[] = ['predator', 'coiler', 'baiter', 'interceptor', 'grazer', 'trapper'];
  const counts = [config.predator, config.coiler, config.baiter, config.interceptor, config.grazer, config.trapper];
  const totalNormal = counts.reduce((a, b) => a + b, 0);

  // Sector-based spawn: divide map into polar sectors for uniform distribution
  const SECTORS = 36; // 10° per sector
  const sectorAngle = (Math.PI * 2) / SECTORS;
  const ac = state.arenaConfig;
  const dMin = ac.botSpawnInner;
  const dMax = ac.spawnRadius * ac.botSpawnOuterFactor;

  // Pre-compute how many bots go to each sector (round-robin)
  const sectorQueue: number[] = [];
  for (let s = 0; s < SECTORS; s++) sectorQueue.push(s);
  // Shuffle for variety between types
  for (let i = sectorQueue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [sectorQueue[i], sectorQueue[j]] = [sectorQueue[j], sectorQueue[i]];
  }

  // Spawn regular bots — sector-distributed for uniform map coverage
  // V4 FIX: the initial fill placed bots with NO safety check — fresh bots
  // could spawn overlapping existing bodies and die the moment their 700ms
  // protection ended (death audit: instant kills at t=4 with vMoved≈0).
  // Every placement now probes for clear water with retries.
  // V5: candidates check the FRESH per-tick spawn hash + the newborn-pair
  // gate (480px between any two bots of the fill) — the old code checked the
  // stale/empty AI hash, so pairs landed 20-200px apart and head-onned each
  // other within the first second (audit: vAge 0.0-0.3s at t=4-6, every seed).
  ensureSpawnHash(state);
  let sectorIdx = 0;
  for (let t = 0; t < types.length; t++) {
    for (let i = 0; i < counts[t]; i++) {
      const type = types[t];
      const sector = sectorQueue[sectorIdx % SECTORS];
      sectorIdx++;

      // Position within sector: spread across multiple radii using sqrt for uniform area distribution
      const a = sector * sectorAngle + Math.random() * sectorAngle;
      const d = dMin + Math.sqrt(Math.random()) * (dMax - dMin);
      let x = Math.cos(a) * d;
      let y = Math.sin(a) * d;
      const minDistSqSafe = ac.safeSpawnDist * ac.safeSpawnDist;
      if (spawnSpotTaken(x, y) || !isSafeSpawnMass(x, y, state.snakes, minDistSqSafe, _spawnHeadHash)) {
        let placed = false;
        for (let attempt = 0; attempt < 12; attempt++) {
          const aa = Math.random() * Math.PI * 2;
          const dd = dMin + Math.sqrt(Math.random()) * (dMax - dMin);
          const cx = Math.cos(aa) * dd;
          const cy = Math.sin(aa) * dd;
          if (!spawnSpotTaken(cx, cy) && isSafeSpawnMass(cx, cy, state.snakes, minDistSqSafe, _spawnHeadHash)) {
            x = cx; y = cy; placed = true;
            break;
          }
        }
        if (!placed) continue; // skip rather than force a doomed spawn
      }
      recordSpawn(state, x, y);

      const id = `bot-${type}-${_botIdCounter++}`;
      const name = pickBotName(type, id);
      const startScore = generateNormalBotScore(state);
      const snake = createSnakeFn(id, name, startScore, x, y, now, type);
      snake.isBot = true;
      snake.isPlayer = false;
      state.snakes.set(id, snake);
      setBotData(id, createBotAIData(type, undefined, state));
    }
  }

  // Spawn ranked bots — spread across sectors, high scores
  for (let r = 1; r <= config.ranked; r++) {
    const rank = r;
    const startScore = getRankedScore(rank, state);
    const tempData = createBotAIData('ranked', rank, state);
    const homeAngle = tempData.ranked!.homeAngle;
    const homeRadius = tempData.ranked!.homeRadius;
    const pos = findRankedSpawnPos(state, homeAngle, homeRadius, true);
    const id = `bot-ranked-${_botIdCounter++}`;
    // T49 NAME FIX: use the shared id-derived naming instead of `(r-1) % 10`.
    // The old modulo wrapped when a tier spawns >10 ranked bots (online tiers
    // spawn 15), issuing clean duplicate names — the exact top-10 duplication
    // the user reported. Derived names are unique for every r and stable
    // across respawns (recycled ids re-derive the same name).
    const name = pickBotName('ranked', id);
    const snake = createSnakeFn(id, name, startScore, pos.x, pos.y, now, 'ranked');
    snake.isBot = true;
    snake.isPlayer = false;
    state.snakes.set(id, snake);
    setBotData(id, tempData);
  }
}

// ─── Dead Bot Respawn Queue + ALWAYS-FULL POPULATION FILL ───────────────────
// ISSUE-1 FIX (owner 2026-12-05: "make sure it 500 bots for both online and
// offline mode"): a population harness driving the REAL engines
// (scripts/bot-population-audit.ts) reproduced the reported drain and found
// TWO independent mechanisms:
//   (a) The initial fill window closed at tickCount<200. On the 6000px map
//       the 400px head-dist gate + 480px newborn gate make late random
//       placement near-impossible (exclusion rings saturate the map past
//       ~300 bots), so the window closed with ~300 alive and the deficit was
//       PERMANENT — bots that never spawned never die, so they never enter
//       the 60s queue and are never refilled (baseline: stalls at ~303).
//   (b) Steady-state respawns consumed the 60s queue entry with shift()
//       BEFORE placement; when findBotSpawnPos returned null in the dense
//       arena the entry was silently dropped — every placement failure
//       permanently deleted one bot slot (baseline: decays 303 → 266 in 90s).
// THE FIX:
//   • The fill NEVER closes: while alive < target the arena keeps filling —
//     initial phase = biggest type deficit with mass placement; steady
//     phase = matured 60s queue entries first, fresh spawns otherwise.
//   • Queue entries are PEEKed, never consumed before placement succeeds —
//     a failed placement retries next tick and loses nothing.
//   • When strict placement keeps failing (dense 500-bot arena), placement
//     falls back to a SAFE force: ≥800px from every alive real player,
//     inside the arena, best-effort newborn gate; the 6s spawn shield covers
//     the residual overlap risk.
// The 60s respawn rule itself is unchanged (BOT_RESPAWN_DELAY_MS below and
// the steady-state queue branch).
const BOT_RESPAWN_DELAY_MS = 20_000;

interface DeadBotRecord {
  type: BotType;
  // ISSUE-4: the dead bot's OWN id travels with its queue entry — the
  // identity (and its derived name) can only come back through this entry,
  // i.e. ≥60s after death, and only into a real population deficit. Fresh
  // deficit refills mint brand-new ids, so the same name can never pop in
  // seconds after a death.
  id: string;
  respawnAt: number;
}

const _deadBotQueue: DeadBotRecord[] = [];
let _initialFillDone = false;

// Per-tick alive-bot population cache. Callers may invoke respawnDeadBots up
// to respawnPerTick × fillMultiplier times per tick — recounting 500 snakes
// on every call was ~34% of the whole tick on Hermes (2026-12-03 measured).
// Rebuilt on the FIRST call of each tick; deaths all run through removeBot()
// BEFORE the respawn phase, so the first count of a tick is already exact;
// spawns below keep it exact for the remaining calls of the same tick.
let _popCountTick = -1;
let _popCountCached = 0;

export function resetBotAIState(): void {
  _deadBotQueue.length = 0;
  _initialFillDone = false;
  _popCountTick = -1;
  _popCountCached = 0;
  botStates.clear();
  stalkerByPlayer.clear(); // stale assignments must never survive a reset
}

/** Biggest-deficit bot type right now — used for fresh fills when the 60s
 *  queue has nothing matured yet (the arena still must reach its target). */
function biggestDeficitType(config: BotSpawnConfig, state: GameState): BotType | null {
  const types: BotType[] = ['predator', 'coiler', 'baiter', 'interceptor', 'grazer', 'trapper', 'ranked'];
  const counts = [config.predator, config.coiler, config.baiter, config.interceptor, config.grazer, config.trapper, config.ranked];
  const alivePerType: Record<BotType, number> = { predator: 0, coiler: 0, baiter: 0, interceptor: 0, grazer: 0, trapper: 0, ranked: 0 };
  for (const [id, s] of state.snakes) {
    if (s.isBot && s.alive) { const data = getBotData(id); if (data) alivePerType[data.type]++; }
  }
  let best: BotType | null = null;
  let biggestDeficit = 0; // 0, not -Infinity: only a REAL deficit qualifies
  for (let t = 0; t < types.length; t++) {
    const deficit = counts[t] - alivePerType[types[t]];
    if (deficit > biggestDeficit) { biggestDeficit = deficit; best = types[t]; }
  }
  return best;
}

export function respawnDeadBots(
  state: GameState,
  config: BotSpawnConfig = DEFAULT_BOT_MIX,
  createSnakeFn: (id: string, name: string, score: number, x: number, y: number, now: number, botType: BotType) => Snake,
  // Task 38 Phase 1 (online mode only): effective bot population target.
  // The game server passes ONLINE_ARENA_PLAYER_CAP − alive real players so
  // bots displaced by real joins stay gone, and refill as real players
  // leave/die. Optional + clamped to the config total.
  targetCountOverride?: number,
): void {
  const configTotal = config.predator + config.coiler + config.baiter + config.interceptor + config.grazer + config.trapper + config.ranked;
  const targetCount = Math.max(0, Math.min(configTotal, targetCountOverride ?? configTotal));
  if (targetCount <= 0) return;

  let aliveBots: number;
  if (_popCountTick === state.tickCount) {
    aliveBots = _popCountCached;
  } else {
    aliveBots = 0;
    for (const [, s] of state.snakes) { if (s.isBot && s.alive) aliveBots++; }
    _popCountCached = aliveBots;
    _popCountTick = state.tickCount;
  }
  if (aliveBots >= targetCount) {
    _initialFillDone = true;
    return;
  }

  const now = nowMs();
  let bestType: BotType | null = null;
  // PEEKED 60s-queue head — consumed (shifted) ONLY after a successful spawn.
  let entry: DeadBotRecord | null = null;

  if (!_initialFillDone) {
    // ── Initial fill phase — runs until the target is ACTUALLY reached.
    //    The old tickCount<200 hard window was drain (a): it closed with
    //    ~300 alive on the 6000px map and the deficit was permanent. ──
    bestType = biggestDeficitType(config, state);
    if (!bestType) { _initialFillDone = true; return; }
  } else {
    // ── Post-initial steady state ──
    // OWNER RULE (2026-12-05): a dead bot stays dead for its FULL 60s. The
    // old fresh-deficit refill spawned a brand-new bot the same tick a bot
    // died, so the live population NEVER visibly dropped ("always 500") and
    // the 60s timer only gated name reuse. The dip is now real: the count
    // drops on death and recovers ONLY when that bot's own 60s entry matures
    // (respawned at the boundary ring per ISSUE-2).
    if (_deadBotQueue.length > 0) {
      // respawnAt is FIFO-monotonic (entries pushed in death order): if the
      // head is still inside its 60s cooldown, every entry is → wait.
      if (_deadBotQueue[0].respawnAt <= now) {
        // 60s cooldown satisfied — this identity may come back. PEEK only:
        // consuming before placement was drain (b).
        entry = _deadBotQueue[0];
        bestType = entry.type;
      } else {
        return; // the full 60s wait is mandatory — no instant replacement
      }
    } else {
      // Queue EMPTY with a real deficit: no death is pending, so the hole
      // came from a NON-death slot change (real player left an online arena /
      // overflow-recycled identity) — refill fresh immediately, like the old
      // behavior. Identity reuse still never happens inside 60s (ids only
      // recycle via the queue — see removeBot()).
      bestType = biggestDeficitType(config, state);
      if (!bestType) return;
    }
  }

  if (bestType) {
    const massSpawn = _initialFillDone ? aliveBots < targetCount * 0.5 : true;
    // ISSUE-2: post-initial spawns (dead-bot respawns AND deficit refills —
    // anything a player can witness mid-match) use the BOUNDARY ring; the
    // initial arena fill keeps its sector-distributed mass placement.
    const boundarySpawn = _initialFillDone;
    let pos: { x: number; y: number } | null;
    let respawnScore: number;
    if (bestType === 'ranked') {
      const aliveRanked = [...state.snakes.values()].filter(s => s.isBot && s.alive && getBotData(s.id)?.type === 'ranked').length;
      const rank = Math.min(aliveRanked + 1, 10);
      const tempData = createBotAIData('ranked', rank, state);
      pos = findRankedSpawnPos(state, tempData.ranked!.homeAngle, tempData.ranked!.homeRadius, massSpawn);
      respawnScore = getRankedScore(rank, state);
    } else {
      if (boundarySpawn) {
        // Boundary ring with the full safety stack; if the ring itself is
        // crowded, fall back to the general path (which force-places safely)
        // — a respawn is never lost to placement failure (issue 1).
        pos = findBoundarySpawnPos(state);
        if (!pos) pos = findBotSpawnPos(state, massSpawn, true);
      } else {
        // ISSUE-1: force placement is allowed whenever we are refilling a real
        // deficit — strict placement alone cannot satisfy the 400px head-dist
        // gate at 500 bots on the 6000px map (exclusion rings saturate the
        // map). Force still respects the 800px real-player safety ring.
        pos = findBotSpawnPos(state, massSpawn, true);
      }
      if (!pos) return; // retry next tick — nothing was consumed or lost
      respawnScore = generateNormalBotScore(state);
    }
    // ISSUE-4 identity rules:
    //  - A matured 60s-queue entry respawns with its OWN id → same derived
    //    name, always ≥60s after its death, always at the boundary.
    //  - A fresh deficit refill (queue empty / nothing matured yet) mints a
    //    brand-new id — EXCEPT for overflow-recycled ids (_freeBotIds only
    //    receives ids dropped from an over-cap queue, i.e. identities whose
    //    60s cooldown is long past), which keeps the string table bounded
    //    under pathological death floods.
    const id = (!entry && _freeBotIds[bestType].length > 0)
      ? _freeBotIds[bestType].pop()!
      : (entry ? entry.id : `bot-${bestType}-${_botIdCounter++}`);
    const name = pickBotName(bestType, id);
    const snake = createSnakeFn(id, name, respawnScore, pos.x, pos.y, now, bestType);
    snake.isBot = true; snake.isPlayer = false;
    const botData = bestType === 'ranked' ? createBotAIData('ranked', 1, state) : createBotAIData(bestType, undefined, state);
    if (boundarySpawn && bestType !== 'ranked') {
      // Walk-in grace (freeze exemption) + start heading toward the nearest
      // real player — or the arena center when no player is alive — so the
      // bot visibly walks IN from the rim instead of hugging the wall.
      const headingTarget = nearestRealPlayerPos(state);
      const heading = headingTarget
        ? Math.atan2(headingTarget.y - pos.y, headingTarget.x - pos.x)
        : Math.atan2(-pos.y, -pos.x);
      snake.angle = heading;
      snake.prevAngle = heading;
      snake.targetAngle = heading;
      botData.walkInUntilMs = now + WALK_IN_GRACE_MS;
    }
    state.snakes.set(id, snake);
    setBotData(id, botData);
    _popCountCached++; // keep the per-tick population cache exact
    // LIVE-COUNT FIX (audit 2026-12-06): the fill flag must flip the MOMENT
    // the target is reached — not on some later call. The online tick skips
    // respawnDeadBots entirely while the arena sits at cap (its guard), so
    // without this the flag could still be false when the FIRST post-fill
    // death happens — that death then took the initial-fill branch (fresh
    // spawn, deficit masked instantly, count never dipped) instead of the
    // steady-state 60s wait. Harness proof: with the flag flip, a single
    // steady-state death holds its deficit for the full 60s window on both
    // engines; without it the online copy masked the first death 1 run in 8.
    if (_popCountCached >= targetCount) _initialFillDone = true;
    if (entry) _deadBotQueue.shift(); // consume the peeked entry only NOW
  }
}

export function removeBot(snakeId: string): void {
  const data = botStates.get(snakeId);
  if (data) {
    // ISSUE-4: the id lives IN its 60s queue entry now (identity cooldown).
    // _freeBotIds is only fed by queue overflow recycling below — a name can
    // never re-enter the arena before its 60s cooldown has elapsed.
    _deadBotQueue.push({
      type: data.type,
      id: snakeId,
      respawnAt: nowMs() + BOT_RESPAWN_DELAY_MS,
    });
    // Bounded pending queue: under a >640-deaths-per-60s flood the OLDEST
    // entry is dropped and its id joins the recycle pool (used only by
    // overflow-time fresh spawns). Normal operation never reaches this —
    // steady state consumes matured entries on every death-driven deficit.
    if (_deadBotQueue.length > 640) {
      const dropped = _deadBotQueue.shift()!;
      const free = _freeBotIds[dropped.type];
      if (free.length < 512) free.push(dropped.id);
    }
  }
  removeBotData(snakeId);
}
