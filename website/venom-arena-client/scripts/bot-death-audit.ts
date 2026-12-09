// ============================================================================
// Website practice brain — bot death audit (same protocol as the app repo)
// Run: bun scripts/bot-death-audit.ts [seed] [arenaId]
// ============================================================================
import { createInitialState, seedInitialFood, gameTick } from '../src/lib/snake/engine';
import { getBotAIDebug } from '../src/lib/snake/bot-ai';
import type { GameState, InputState } from '../src/lib/snake/types';
import type { KillEvent } from '../src/lib/snake/collision';

function mulberry32(a: number): () => number {
  return function (): number {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 14), 1 | t)) >>> 0;
    return t / 4294967296;
  };
}
const seed = parseInt(process.argv[2] || '1', 10);
const arenaId = process.argv[3] || 'practice-easy';
Math.random = mulberry32(seed);

const state: GameState = createInitialState(null, 0, 'Tester', arenaId);
state.botsEnabled = true;
let more = true;
while (more) more = seedInitialFood(state);

const TICKS = 60 * 120;
const input: InputState = { targetAngle: 0, boosting: false };
const spawnTick = new Map<string, number>();
for (const s of state.snakes.values()) if (s.isBot) spawnTick.set(s.id, 0);

let playerKills = 0, botVsBot = 0, spawnKills = 0, liveBotDeaths = 0;
let deathCount = 0;
for (let t = 1; t <= TICKS; t++) {
  input.targetAngle = Math.sin(t * 0.003) * 2.5;
  const playerAliveNow = state.player?.alive ?? false;
  const before = new Set<string>();
  for (const s of state.snakes.values()) if (s.alive) before.add(s.id);
  const kills: KillEvent[] = gameTick(state, input, 1 / 60);
  for (const s of state.snakes.values()) {
    if (s.isBot && s.alive && !spawnTick.has(s.id)) spawnTick.set(s.id, t);
  }
  for (const k of kills) {
    if (k.victimId === 'player') continue;
    if (!before.has(k.victimId)) continue; // not removed = not a death
    deathCount++;
    if (playerAliveNow) liveBotDeaths++;
    const kS = state.snakes.get(k.killerId);
    if (k.killerId === 'player' || (kS && kS.isPlayer)) { playerKills++; continue; }
    const age = t - (spawnTick.get(k.victimId) ?? t);
    if (age <= 120) spawnKills++; else botVsBot++;
    const dbg = getBotAIDebug(k.victimId);
    console.log(`t=${t} victim=${k.victimId} killer=${k.killerId} age=${(age / 60).toFixed(1)}s coiled=${dbg?.coiledActive ? 1 : 0} hunter=${dbg?.isHunter ? 1 : 0} playerAlive=${playerAliveNow}`);
    spawnTick.delete(k.victimId);
  }
}
console.log(`\n=== WEBSITE PRACTICE AUDIT seed=${seed} arena=${arenaId} 120s ===`);
console.log(`bot deaths by PLAYER (fun kills): ${playerKills}`);
console.log(`bot-vs-bot deaths (avoidable):    ${botVsBot}`);
console.log(`spawn kills (<2s):                ${spawnKills}`);
console.log(`TOTAL bot deaths:                 ${deathCount} (${(deathCount / 2).toFixed(1)}/min)`);
console.log(`user-visible deaths:              ${liveBotDeaths}`);
console.log(deathCount === 0 ? 'PASS  zero avoidable deaths' : botVsBot / Math.max(1, deathCount) <= 0.45 ? 'PASS  avoidable minority' : 'FAIL  avoidable majority');
