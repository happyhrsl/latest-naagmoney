// World activity probe: are bots still moving, eating, growing, hunting?
import { createInitialState, seedInitialFood, gameTick } from '../src/lib/offline/engine';
import type { GameState, InputState } from '../src/lib/offline/types';

function mulberry32(a: number): () => number {
  return function (): number {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 14), 1 | t)) >>> 0;
    return t / 4294967296;
  };
}
Math.random = mulberry32(7);
const state: GameState = createInitialState(null, 0, 'Tester', 'practice-easy');
state.botsEnabled = true;
let more = true;
while (more) more = seedInitialFood(state);
const input: InputState = { targetAngle: 0, boosting: false };

let lastFood = state.foods.length;
let totalEaten = 0;
let playerDeaths = 0;
const samples: string[] = [];
for (let t = 1; t <= 60 * 60; t++) { // 60 seconds
  input.targetAngle = Math.sin(t * 0.003) * 2.5;
  const wasAlive = state.player?.alive ?? false;
  gameTick(state, input, 1 / 60);
  const eaten = lastFood - state.foods.length + (state.foods.length - lastFood === 0 ? 0 : 0);
  if (!wasAlive && (state.player?.alive ?? false)) playerDeaths++;
  if (!state.player?.alive) playerDeaths = playerDeaths; // dead stays dead in this harness
  totalEaten += Math.max(0, lastFood - state.foods.length);
  lastFood = state.foods.length;
  if (t % 60 * 10 === 0 || t === 600 || t === 1800 || t === 3600) {
    let alive = 0, score = 0, moving = 0;
    let px = 0, py = 0;
    if (state.player) { px = state.player.path.headX; py = state.player.path.headY; }
    for (const s of state.snakes.values()) {
      if (!s.isBot || !s.alive) continue;
      alive++;
      score += s.score;
      const d = Math.hypot(s.path.headX - px, s.path.headY - py);
      if (d < 4500) moving++; // bots near player are the awake ones
    }
    samples.push(`t=${t}s? tick=${t} aliveBots=${alive} avgScore=${(score / Math.max(1, alive)).toFixed(0)} foodOnMap=${state.foods.length} foodEatenByAll=${totalEaten} playerAlive=${state.player?.alive ?? false} botsNearPlayer=${moving}`);
  }
}
console.log(samples.join('\n'));
