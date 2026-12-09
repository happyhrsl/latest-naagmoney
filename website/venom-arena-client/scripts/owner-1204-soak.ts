// ============================================================================
// BOT KILL-RATE SOAK — headless offline arena, 60s of simulated play
// ============================================================================
// Run: cd venom-arena-client && bun scripts/owner-1204-soak.ts [ticks]
//
// Measures how many bots actually DIE per minute in the real engine with
// 500 bots + 1 player. Deaths are counted by PER-TICK POPULATION DELTA
// (catches collision kills, boundary kills AND silent deaths — kill events
// alone miss boundary kills, which emit no KillEvent). Used to compare the
// clumsy-tier easing (6f3e8d5e baseline vs the 2026-12-04 owner round).
// ============================================================================

import { createInitialState, gameTick } from '@/lib/snake/engine';

const TICKS = parseInt(process.argv[2] || '3600', 10);
const TICK_MS = 1000 / 60;

let deaths = 0;        // total bot deaths (population drops)
let respawns = 0;      // total bot respawns (population rises)
let killEventDeaths = 0;
let playerKills = 0;
let playerDeaths = 0;

const st = createInitialState(null, 0, 'SoakPlayer');
st.botsEnabled = true;
st.foods.length = 0; // movement-only focus: no orb randomness for the player
st.arenaConfig.foodDensityTarget = 0;
st.arenaConfig.initialFoodTarget = 0;
st.arenaConfig.mapFoodTargetPerCell = 0;
st.arenaConfig.mapFoodSpawnPerCell = 0;
st.arenaConfig.foodRespawnBatch = 0;

function botPop(): number {
  let n = 0;
  for (const [, s] of st.snakes) if (s.isBot && s.alive) n++;
  return n;
}

// fill phase (mirrors the real screen loop: adaptive fill in the first 150 ticks)
for (let t = 0; t < 180; t++) {
  gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS);
}
const startPop = botPop();

// measurement phase — the player drives a slow sweeping circle
let prev = startPop;
for (let t = 0; t < TICKS; t++) {
  const target = Math.sin(t / 240) * 1.2;
  const evs = gameTick(st, { targetAngle: target, boosting: false }, TICK_MS);
  const pop = botPop();
  const d = pop - prev;
  if (d < 0) deaths += -d;
  else respawns += d;
  prev = pop;
  for (const ev of evs) {
    if (ev.victimId === st.player?.id) { playerDeaths++; continue; }
    killEventDeaths++;
    if (ev.killerId === st.player?.id) playerKills++;
  }
}
const endPop = botPop();

const minutes = TICKS / 3600;
console.log(JSON.stringify({
  ticks: TICKS,
  simMinutes: +minutes.toFixed(2),
  deaths,
  botDeathsPerMinute: +(deaths / minutes).toFixed(1),
  botRespawns: respawns,
  killEventDeaths,
  playerKills,
  playerDeaths,
  startPop,
  endPop,
  finalPlayerScore: st.player?.score ?? 0,
  finalPlayerAlive: st.player?.alive ?? false,
}, null, 2));
