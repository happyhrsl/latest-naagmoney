// ============================================================================
// Headless Bot Behavior Simulation (Bot Brain v3 + Spawn Shield verification)
// ============================================================================
// Run:  bun scripts/bot-sim-test.ts [seed]
//
// Measures the three things the owner complained about (2026-11-28):
//   A. Bot density around the player (bots were far — player saw nothing)
//   B. Coiled bots survive inside a player coil by CURLING (not ramming the wall)
//   C. Spawn shield rules: 6s, players only, can't die / can't kill / pass-through
//
// Exit code 1 on any failure. Deterministic per seed (seeded PRNG).
// ============================================================================

import {
  createInitialState, seedInitialFood, gameTick,
} from '../src/lib/offline/engine';
import { checkCollisions } from '../src/lib/offline/collision';
import { PathBuffer } from '../src/lib/offline/pool';
import { SpatialHash } from '../src/lib/offline/spatial-hash';
import { SEGMENT_SPACING, SNAKE_RADIUS, SPAWN_PROTECTION_MS } from '../src/lib/offline/config';
import { getBotAIDebug } from '../src/lib/offline/bot-ai';
import type { Snake, GameState, InputState } from '../src/lib/offline/types';

// ─── Seeded PRNG (engine uses Math.random everywhere) ───────────────────────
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

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (ok) console.log(`  PASS  ${name} — ${detail}`);
  else { console.log(`  FAIL  ${name} — ${detail}`); failures++; }
}

// ─── Fixture helpers ─────────────────────────────────────────────────────────
function makeSnake(
  id: string,
  pts: Array<[number, number]>,   // pts[0] = head
  opts: { isBot: boolean; isPlayer: boolean; spawnAgeMs: number; score: number; angle?: number },
): Snake {
  const buf = new PathBuffer(pts.length + 8);
  for (let i = pts.length - 1; i >= 0; i--) buf.prepend(pts[i][0], pts[i][1]);
  const now = performance.now();
  return {
    id,
    name: id,
    path: buf,
    angle: opts.angle ?? 0,
    prevAngle: opts.angle ?? 0,
    targetAngle: opts.angle ?? 0,
    speed: 1.6,
    score: opts.score,
    carriedChips: 0,
    boosting: false,
    alive: true,
    isBot: opts.isBot,
    isPlayer: opts.isPlayer,
    spawnTime: now - opts.spawnAgeMs,
    color: '#ffffff',
    headColor: '#dddddd',
    lastBoostDrop: 0,
    bodyRadius: 5,
    cachedBodyLength: pts.length,
    cachedBodyScore: opts.score,
    cachedVisualTailIdx: pts.length - 2,
    prevHeadX: pts[0][0],
    prevHeadY: pts[0][1],
  } as unknown as Snake;
}

/** Static ring of body points around (cx, cy) — a player-style coil wall. */
function makeRing(cx: number, cy: number, radius: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const spacing = 6;
  const count = Math.max(24, Math.floor((2 * Math.PI * radius) / spacing));
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return pts;
}

function minDistToRing(hx: number, hy: number, cx: number, cy: number, radius: number): number {
  // distance from head to the circle line (ring is a perfect circle)
  const d = Math.sqrt((hx - cx) ** 2 + (hy - cy) ** 2);
  return Math.abs(d - radius);
}

// ═══ A. DENSITY TEST — bots must live and fight around the player ═══════════
function densityTest(): void {
  console.log(`\n[A] Density around player (${arenaId}, 90s simulated, seed ${seed})`);
  const state: GameState = createInitialState(null, 0, 'Tester', arenaId);
  state.botsEnabled = true;
  let more = true;
  while (more) more = seedInitialFood(state);

  const ticks = 60 * 90;
  let sampled = 0;
  let sumNear = 0, sumMid = 0;
  let minNear = Infinity;
  let ticksWith3Near = 0;
  let botDeaths = 0;
  const tickMs: number[] = [];

  const input: InputState = { targetAngle: 0, boosting: false };
  const t0 = performance.now();
  for (let t = 1; t <= ticks; t++) {
    input.targetAngle = t * 0.004; // slow sweep — player moves around
    const st = performance.now();
    const kills = gameTick(state, input, 1 / 60);
    tickMs.push(performance.now() - st);
    botDeaths += kills.length;
    if (t % 10 === 0 && state.player && state.player.alive) {
      const px = state.player.path.headX, py = state.player.path.headY;
      let near = 0, mid = 0;
      for (const [, s] of state.snakes) {
        if (!s.isBot || !s.alive) continue;
        const d2 = (s.path.headX - px) ** 2 + (s.path.headY - py) ** 2;
        if (d2 < 1400 * 1400) near++;
        if (d2 < 2000 * 2000) mid++;
      }
      sampled++;
      sumNear += near; sumMid += mid;
      if (near < minNear) minNear = near;
      if (near >= 3) ticksWith3Near++;
    }
  }
  const wallMs = performance.now() - t0;
  tickMs.sort((a, b) => a - b);
  const p50 = tickMs[Math.floor(tickMs.length * 0.5)];
  const p95 = tickMs[Math.floor(tickMs.length * 0.95)];
  const maxTickMs = tickMs[tickMs.length - 1];
  const avgNear = sumNear / Math.max(1, sampled);
  const avgMid = sumMid / Math.max(1, sampled);
  const pct3 = (100 * ticksWith3Near) / Math.max(1, sampled);
  console.log(`  avg bots <1400px: ${avgNear.toFixed(1)}   avg <2000px: ${avgMid.toFixed(1)}   min <1400px: ${minNear}`);
  console.log(`  % of samples with ≥3 bots <1400px: ${pct3.toFixed(0)}%   bot deaths in 90s: ${botDeaths}`);
  console.log(`  tick ms: p50 ${p50.toFixed(2)}  p95 ${p95.toFixed(2)}  max ${maxTickMs.toFixed(2)} (budget 16.7ms)   total ${wallMs.toFixed(0)}ms for ${(ticks / 60).toFixed(0)}s sim`);

  check('bots near player', avgNear >= 6, `avg ${avgNear.toFixed(1)} bots within 1400px (needs ≥6)`);
  check('never empty view', minNear >= 1, `min ${minNear} bots within 1400px (needs ≥1)`);
  check('constant action', pct3 >= 85, `${pct3.toFixed(0)}% samples with ≥3 nearby (needs ≥85%)`);
  check('tick budget p95', p95 < 16.7, `p95 tick ${p95.toFixed(2)}ms (needs <16.7ms)`);
}

// ═══ B. COIL TEST — bot curls inside a coil instead of ramming the wall ═════
function coilTest(): void {
  console.log(`\n[B] Coiled bot survives a player coil (15s, seed ${seed})`);
  const state: GameState = createInitialState(null, 0, 'Tester', arenaId);
  state.botsEnabled = true;
  let more = true;
  while (more) more = seedInitialFood(state);

  // Warm up 60 ticks so bots exist and AI hash builds
  const input: InputState = { targetAngle: 0.7, boosting: false };
  for (let t = 0; t < 60; t++) gameTick(state, input, 1 / 60);

  // Pick an alive bot nearest the player
  let bot: Snake | null = null;
  let bestD = Infinity;
  const px = state.player!.path.headX, py = state.player!.path.headY;
  for (const [, s] of state.snakes) {
    if (!s.isBot || !s.alive) continue;
    const d2 = (s.path.headX - px) ** 2 + (s.path.headY - py) ** 2;
    if (d2 < bestD) { bestD = d2; bot = s; }
  }
  if (!bot) { check('coil: bot found', false, 'no bot alive after warmup'); return; }

  // Build a static coil wall around the bot's CURRENT head position
  const bx = bot.path.headX, by = bot.path.headY;
  const R = 320;
  const wall = makeSnake('wall-coil', makeRing(bx, by, R), {
    isBot: false, isPlayer: false, spawnAgeMs: 60000, score: 20000,
  });
  state.snakes.set(wall.id, wall);

  const ticks = 60 * 15;
  let minWallDist = Infinity;
  let sawCoiled = false;
  let botAlive = true;
  for (let t = 0; t < ticks; t++) {
    gameTick(state, input, 1 / 60);
    const cur = state.snakes.get(bot.id);
    if (!cur || !cur.alive) { botAlive = false; break; }
    const d = minDistToRing(cur.path.headX, cur.path.headY, bx, by, R);
    if (d < minWallDist) minWallDist = d;
    const dbg = getBotAIDebug(bot.id);
    if (dbg?.coiledActive) sawCoiled = true;
  }

  console.log(`  bot alive after 15s: ${botAlive}   min head-to-wall distance: ${minWallDist === Infinity ? 'n/a' : minWallDist.toFixed(1)}px   coiled state observed: ${sawCoiled}`);
  check('coiled bot survives', botAlive, 'bot must stay alive 15s inside the coil');
  check('coiled bot never rams wall', minWallDist >= 12, `min distance ${minWallDist === Infinity ? '∞' : minWallDist.toFixed(1)}px (needs ≥12px)`);
  check('coiled AI state engaged', sawCoiled, 'AI must detect enclosure and curl');
}

// ═══ C. SHIELD RULES — 6s, players only, can't die / can't kill / passes ════
function shieldTests(): void {
  console.log(`\n[C] Spawn shield collision rules (unit-level, seed ${seed})`);
  const now = performance.now();

  // Long straight body passing through the origin area (the "other" snake)
  const bodyPts: Array<[number, number]> = [];
  for (let i = 0; i < 200; i++) bodyPts.push([i * 8 - 400, 0]); // horizontal line y=0

  function runScenario(opts: {
    name: string;
    playerShieldAgeMs: number;
    playerHead: [number, number];   // head starts a 5-point body trailing -x
    botHead: [number, number];      // head starts a 4-point body trailing -x
    expect: 'none' | 'playerDies' | 'botDies';
  }): void {
    const pPts: Array<[number, number]> = [];
    for (let i = 0; i < 5; i++) pPts.push([opts.playerHead[0] - i * 8, opts.playerHead[1]]);
    const bPts: Array<[number, number]> = [];
    for (let i = 0; i < 4; i++) bPts.push([opts.botHead[0] - i * 8, opts.botHead[1]]);
    const player = makeSnake('player-x', pPts, {
      isBot: false, isPlayer: true, spawnAgeMs: opts.playerShieldAgeMs, score: 100, angle: 0,
    });
    const bot = makeSnake('bot-x', bPts, {
      isBot: true, isPlayer: false, spawnAgeMs: 60000, score: 200, angle: 0,
    });
    const wallBody = makeSnake('wall-body', bodyPts, {
      isBot: false, isPlayer: false, spawnAgeMs: 60000, score: 5000, angle: 0,
    });
    const snakes = new Map<string, Snake>([[player.id, player], [bot.id, bot], [wallBody.id, wallBody]]);
    const bodyHash = new SpatialHash();
    const headHash = new SpatialHash();
    const res = checkCollisions(snakes, bodyHash, headHash, now, player.path.headX, player.path.headY, [{ x: player.path.headX, y: player.path.headY }]);
    const deadPlayer = res.deadIds.has('player-x');
    const deadBot = res.deadIds.has('bot-x');
    let ok = false; let detail = '';
    if (opts.expect === 'none') { ok = !deadPlayer && !deadBot; detail = `player dead=${deadPlayer}, bot dead=${deadBot}, expected NO deaths`; }
    if (opts.expect === 'playerDies') { ok = deadPlayer && !deadBot; detail = `player dead=${deadPlayer}, bot dead=${deadBot}, expected player dies`; }
    if (opts.expect === 'botDies') { ok = deadBot && !deadPlayer; detail = `player dead=${deadPlayer}, bot dead=${deadBot}, expected bot dies`; }
    check(opts.name, ok, detail);
  }

  // Shield ON (fresh spawn, <6s)
  runScenario({
    name: `shield ON: player head on body → nobody dies (${(SPAWN_PROTECTION_MS / 1000).toFixed(0)}s shield)`,
    playerShieldAgeMs: 1000,
    playerHead: [0, 0],
    botHead: [-200, -60], // bot head far from the body line — only player is an attacker here
    expect: 'none',
  });
  // Shield OFF (>6s) — same geometry: the player dies (its head touched a body)
  runScenario({
    name: 'shield OFF (6s expired): player head on body → player dies',
    playerShieldAgeMs: SPAWN_PROTECTION_MS + 500,
    playerHead: [0, 0],
    botHead: [-200, -60],
    expect: 'playerDies',
  });
  // Shield ON: BOT head on PLAYER's body → bot passes through (shield can't kill).
  // Bot head sits at player head x−30 — ON the player's body spine; bot body
  // trails further −x so the player's head never touches the bot's body
  // (one-sided hit only — no mutual-kill interference).
  runScenario({
    name: 'shield ON: bot head on player body → nobody dies (can\'t kill)',
    playerShieldAgeMs: 1000,
    playerHead: [-300, -60],
    botHead: [-330, -60],
    expect: 'none',
  });
  // Shield OFF: bot head on player body → bot dies (normal rules)
  runScenario({
    name: 'shield OFF: bot head on player body → bot dies',
    playerShieldAgeMs: SPAWN_PROTECTION_MS + 500,
    playerHead: [-300, -60],
    botHead: [-330, -60],
    expect: 'botDies',
  });
  // Bots never have a shield: fresh bot head on a body dies immediately
  {
    const freshBot = makeSnake('fresh-bot', [[40, 0], [32, 0]], {
      isBot: true, isPlayer: false, spawnAgeMs: 0, score: 100, angle: 0,
    });
    const wallBody = makeSnake('wall-body2', bodyPts, {
      isBot: false, isPlayer: false, spawnAgeMs: 60000, score: 5000, angle: 0,
    });
    const snakes = new Map<string, Snake>([[freshBot.id, freshBot], [wallBody.id, wallBody]]);
    const bodyHash = new SpatialHash();
    const headHash = new SpatialHash();
    const res = checkCollisions(snakes, bodyHash, headHash, now, 0, 0, [{ x: 0, y: 0 }]);
    check('bots have NO spawn shield', res.deadIds.has('fresh-bot'), `fresh bot dead=${res.deadIds.has('fresh-bot')} (must die on body contact immediately)`);
  }
  // Shield geometry sanity: ring radius used in the coil test leaves room
  check('SNAKE_RADIUS sanity', SNAKE_RADIUS === 3, `SNAKE_RADIUS=${SNAKE_RADIUS}`);
  check('SEGMENT_SPACING sanity', SEGMENT_SPACING > 0, `SEGMENT_SPACING=${SEGMENT_SPACING}`);
}

// ═══ RUN ALL ═════════════════════════════════════════════════════════════════
console.log(`═══ BOT SIM TEST — seed ${seed} ═══`);
densityTest();
coilTest();
shieldTests();
console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
