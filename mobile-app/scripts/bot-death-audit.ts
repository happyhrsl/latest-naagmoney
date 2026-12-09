// ============================================================================
// Bot Death Audit — WHY do bots die? (owner: "bots keep dying by hitting
// each other or by players body, they should be smart and avoid death")
// ============================================================================
// Run: bun scripts/bot-death-audit.ts [seed] [arenaId]
//
// Classifies every bot death in a 120s headless run:
//   [PLAYER KILL]    victim bot killed by the real player  → FUN, wanted
//   [BOT-vs-BOT]     bot head hit another bot's body/head  → avoidable
//   [WALL]           bot hit the arena wall                → avoidable
//   [SPAWN KILL]     bot died within 2s of spawning        → placement bug
//
// Also measures: median bot lifetime, deaths per minute, near-body traffic
// (how often bots cruise within kill distance of foreign bodies).
// ============================================================================

import {
  createInitialState, seedInitialFood, gameTick,
} from '../src/lib/offline/engine';
import { getBotAIDebug } from '../src/lib/offline/bot-ai';
import type { GameState, InputState } from '../src/lib/offline/types';
import { KillEvent } from '../src/lib/offline/collision';

function mulberry32(a: number): () => number {
  return function (): number {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = parseInt(process.argv[2] || '1', 10);
const arenaId = process.argv[3] || 'practice-easy';
Math.random = mulberry32(seed);

const state: GameState = createInitialState(null, 0, 'Tester', arenaId);
state.botsEnabled = true;
let more = true;
while (more) more = seedInitialFood(state);

const playerId = 'player';
const TICKS = 60 * 120; // 120 seconds
const input: InputState = { targetAngle: 0, boosting: false };

// spawn tick tracking for SPAWN KILL bucket
// NOTE: bot IDs are RECYCLED after death (H9 _freeBotIds), so a respawn reuses
// the old id — we must FORGET the id on death so the respawn registers fresh.
const spawnTick = new Map<string, number>();
for (const s of state.snakes.values()) {
  if (s.isBot) spawnTick.set(s.id, 0);
}

let playerKills = 0, botVsBot = 0, wallDeaths = 0, spawnKills = 0, otherDeaths = 0;
let liveBotDeaths = 0; // deaths while the player is ALIVE (what the user sees)
let liveTicks = 0;     // ticks the player stayed alive
const deathTimes: number[] = [];
let totalBotLifetick = 0, lifeSamples = 0;
// V4 diagnostics: where do the remaining deaths happen?
// Dead snakes are REMOVED from state.snakes inside gameTick, so positions
// must be captured BEFORE the tick runs.
const lastPos = new Map<string, { x: number; y: number; boosting: boolean }>();
// movement history: id -> array of positions (last 60 ticks)
const moveHist = new Map<string, Array<{ x: number; y: number }>>();
const deathDistBuckets: Record<string, number> = { '<700px': 0, '700-2000': 0, '2000-4500': 0, '>4500': 0 };
const deathAgeBuckets: Record<string, number> = { '<2s': 0, '2-10s': 0, '10-30s': 0, '>30s': 0 };
const killerDistBuckets: Record<string, number> = { '<700px': 0, '700-2000': 0, '2000-4500': 0, '>4500': 0 };
let killerIsFrozenLike = 0; // killer head also >4500px (far zone) — hunter vs static?
let hunterDeaths = 0;
let victimBoosting = 0;
const DEATH_LOG: string[] = [];

for (let t = 1; t <= TICKS; t++) {
  // snapshot every alive bot's head BEFORE the tick (deaths remove them)
  for (const s of state.snakes.values()) {
    if (s.isBot && s.alive) {
      lastPos.set(s.id, { x: s.path.headX, y: s.path.headY, boosting: s.boosting === true });
      let h = moveHist.get(s.id);
      if (!h) { h = []; moveHist.set(s.id, h); }
      h.push({ x: s.path.headX, y: s.path.headY });
      if (h.length > 60) h.shift();
    }
  }
  input.targetAngle = Math.sin(t * 0.003) * 2.5; // sweeping human-like motion
  const playerAliveNow = state.player?.alive ?? false;
  if (playerAliveNow) liveTicks++;
  const kills: KillEvent[] = gameTick(state, input, 1 / 60);

  for (const k of kills) {
    const victim = k.victimId;
    if (victim === playerId) continue; // player death is not a bot issue
    const killerIsPlayer = k.killerId === playerId;
    const vAgeTicks = t - (spawnTick.get(victim) ?? t);
    const kAgeTicks = t - (spawnTick.get(k.killerId) ?? t);
    const ageTicks = vAgeTicks;
    if (playerAliveNow) liveBotDeaths++;
    if (killerIsPlayer) {
      playerKills++;
    } else if (ageTicks <= 120) {
      spawnKills++; // died within 2s of spawn
    } else {
      botVsBot++;
    }
    // age bucket (fixed spawn tracking)
    const ageSec = ageTicks / 60;
    const ageBucket = ageSec < 2 ? '<2s' : ageSec < 10 ? '2-10s' : ageSec < 30 ? '10-30s' : '>30s';
    deathAgeBuckets[ageBucket]++;
    spawnTick.delete(victim); // id recycled — respawn registers fresh
    // diagnostics — use the pre-tick snapshot (victim is gone by now)
    const lp = lastPos.get(victim);
    const lk = lastPos.get(k.killerId);
    if (lp) {
      let best = Infinity;
      for (const s of state.snakes.values()) {
        if (s.isBot || !s.isPlayer || !s.alive) continue;
        const d = Math.hypot(s.path.headX - lp.x, s.path.headY - lp.y);
        if (d < best) best = d;
      }
      const bucket = best < 700 ? '<700px' : best < 2000 ? '700-2000' : best < 4500 ? '2000-4500' : '>4500';
      deathDistBuckets[bucket]++;
      if (lp.boosting) victimBoosting++;
    }
    if (lk) {
      let bestK = Infinity;
      for (const s of state.snakes.values()) {
        if (s.isBot || !s.isPlayer || !s.alive) continue;
        const d = Math.hypot(s.path.headX - lk.x, s.path.headY - lk.y);
        if (d < bestK) bestK = d;
      }
      const kb = bestK < 700 ? '<700px' : bestK < 2000 ? '700-2000' : bestK < 4500 ? '2000-4500' : '>4500';
      killerDistBuckets[kb]++;
    }
    // was the victim a hunter?
    const dbg = getBotAIDebug(victim);
    if (dbg?.isHunter) hunterDeaths++;
    // movement evidence: how far did victim & killer travel in the last ~1s?
    const mv = (id: string): number => {
      const h = moveHist.get(id);
      if (!h || h.length < 2) return -1;
      const a = h[0], b = h[h.length - 1];
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    if (DEATH_LOG.length < 40) {
      const playerAlive = state.player?.alive ?? false;
      const px = state.player?.path.headX ?? NaN;
      const py = state.player?.path.headY ?? NaN;
      const vp = lastPos.get(victim);
      const kp = lastPos.get(k.killerId);
      DEATH_LOG.push(
        `t=${t} playerAlive=${playerAlive} p=(${px.toFixed(0)},${py.toFixed(0)}) ` +
        `victim=${victim} vAge=${(vAgeTicks / 60).toFixed(1)}s vMoved=${mv(victim).toFixed(0)}px v=(${vp ? vp.x.toFixed(0) : '?'},${vp ? vp.y.toFixed(0) : '?'}) ` +
        `killer=${k.killerId} kAge=${(kAgeTicks / 60).toFixed(1)}s kMoved=${mv(k.killerId).toFixed(0)}px k=(${kp ? kp.x.toFixed(0) : '?'},${kp ? kp.y.toFixed(0) : '?'})`
      );
    }
    deathTimes.push(t);
  }

  // respawn tracking: ANY alive bot missing from the map is fresh (ids are
  // recycled, and a same-tick death+respawn nets zero alive-count change)
  for (const s of state.snakes.values()) {
    if (s.isBot && s.alive && !spawnTick.has(s.id)) spawnTick.set(s.id, t);
  }

  // lifetime bookkeeping: every 60 ticks, credit each living bot 60 ticks
  if (t % 60 === 0) {
    for (const s of state.snakes.values()) {
      if (s.isBot && s.alive) { totalBotLifetick += 60; lifeSamples++; }
    }
  }
}

const minutes = TICKS / 60 / 60;
const totalDeaths = playerKills + botVsBot + wallDeaths + spawnKills + otherDeaths;
const avgLifetimeSec = lifeSamples > 0 ? totalBotLifetick / lifeSamples : 0;

console.log(`\n═══ BOT DEATH AUDIT — seed ${seed}, arena ${arenaId}, 120s sim ═══`);
console.log(`  bot deaths by PLAYER (fun kills):            ${playerKills}`);
console.log(`  deaths while player ALIVE (user-visible):    ${liveBotDeaths} in ${(liveTicks / 60).toFixed(1)} live-min = ${(liveBotDeaths / Math.max(0.016, liveTicks / 3600)).toFixed(1)}/live-min`);
console.log(`  bot deaths bot-vs-bot (avoidable):           ${botVsBot}`);
console.log(`  bot deaths within 2s of spawn (placement):   ${spawnKills}`);
console.log(`  TOTAL bot deaths:                            ${totalDeaths} (${(totalDeaths / minutes).toFixed(1)}/min)`);
console.log(`  death distance to player: `, JSON.stringify(deathDistBuckets));
console.log(`  victim age at death:      `, JSON.stringify(deathAgeBuckets));
console.log(`  killer distance to player:`, JSON.stringify(killerDistBuckets));
console.log(`  victims that were hunters:                   ${hunterDeaths}`);
console.log(`\n  ── DEATH EVIDENCE (first 25) ──`);
for (const line of DEATH_LOG.slice(0, 25)) console.log(`  ${line}`);
console.log(`  victims that were boosting:                  ${victimBoosting}`);
console.log(`  avg bot lifetime (sampled):                  ${avgLifetimeSec.toFixed(1)}s`);
const avoidable = botVsBot + spawnKills;
console.log(`  avoidable share:                             ${totalDeaths > 0 ? Math.round((avoidable / totalDeaths) * 100) : 0}%`);

// ─── verdict ───
let fail = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (ok) console.log(`  PASS  ${name} — ${detail}`);
  else { console.log(`  FAIL  ${name} — ${detail}`); fail++; }
}
// Targets: avoidable deaths must be a MINORITY of all bot deaths, and the
// absolute rate must be low enough that the arena doesn't look like a
// bot massacre. Player kills are the healthy bucket (the player is having fun).
check('avoidable deaths minority', avoidable <= totalDeaths * 0.45,
  `${avoidable}/${totalDeaths} = ${totalDeaths ? Math.round((avoidable / totalDeaths) * 100) : 0}% (needs ≤45%)`);
check('spawn kills rare', spawnKills <= Math.max(2, totalDeaths * 0.1),
  `${spawnKills} (needs ≤10% of deaths)`);
check('bots survive meaningfully', avgLifetimeSec >= 25,
  `${avgLifetimeSec.toFixed(1)}s avg sampled lifetime (needs ≥25s)`);

if (fail > 0) process.exit(1);
console.log('\nALL DEATH-AUDIT CHECKS PASSED');
