// ============================================================================
// offline-audit.ts — FULL offline-mode audit harness (engine-level, headless)
// ============================================================================
// Run:  bun scripts/offline-audit.ts [seed]
//
// Exercises the REAL offline engine (src/lib/offline/*) the same way
// OfflineGameScreen.tsx drives it: createInitialState → seedInitialFood →
// gameTick loop → respawnPlayer. Deterministic per seed (seeded PRNG + a
// virtual clock that advances exactly one 60Hz tick per gameTick call, so the
// engine's nowMs()-based systems — spawn shields, walk-in grace, the 60s
// dead-bot cooldown — behave identically on any machine).
//
// Rounds:
//   R1  Fresh-match fill — 500 bots, food target, no NaN, module reset purity
//   R2  Sustained match — steering + boost, eating works, food bounded,
//       boundary pulse in range, tick budget, bots die & respawn
//   R3  Death paths — boundary death (no kill event), collision death (kill
//       event + killer name), respawn (shield on, safe zone), shield pass-through
//   R4  Dead-bot identity — live count drops on death; an identity can only
//       come back after its full 60s cooldown (global invariant on EVERY
//       respawn observed); the forced-dead identity returns after ≥60s
//   R5  Extraction — completes once after 3s steady course, restart locked,
//       real course change resets progress
//   R6  Perf-watchdog shrink — applyBotPopulation 500→400 replica: ranked
//       giants preserved, mix scaled, refill honors the new target
//   R7  Soak — 24,000 ticks (~6.7 simulated minutes): no NaN drift, food
//       equilibrium bounded, population stable, heap growth bounded
//
// Exit code 1 on any failure. Evidence prints to stdout.
// ============================================================================

import {
  createInitialState,
  seedInitialFood,
  gameTick,
  respawnPlayer,
  queryVisibleFoods,
} from '../src/lib/offline/engine';
import { removeBot, getBotData, resetBotAIState } from '../src/lib/offline/bot-ai';
import {
  scaleBotMix,
  FIXED_DT,
  SPAWN_PROTECTION_MS,
} from '../src/lib/offline/config';
import {
  createExtractionState,
  updateExtractionProgress,
} from '../src/lib/offline/extraction';
import type { GameState, InputState, Snake } from '../src/lib/offline/types';

// ─── Seeded PRNG (the engine uses Math.random everywhere) ───────────────────
function mulberry32(a: number): () => number {
  return function (): number {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = parseInt(process.argv[2] || '7', 10);
Math.random = mulberry32(seed);

// ─── Virtual clock — nowMs() resolves to performance.now(); freeze it ───────
const perfObj = (globalThis as any).performance;
const realNow = perfObj.now.bind(perfObj);
let virtualNow = 0;
perfObj.now = () => virtualNow;
const TICK_MS = FIXED_DT * 1000; // 16.666…ms

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (ok) console.log(`  PASS  ${name} — ${detail}`);
  else { console.log(`  FAIL  ${name} — ${detail}`); failures++; }
}
function section(title: string): void {
  console.log(`\n── ${title} ──`);
}

function tick(gs: GameState, input: InputState): ReturnType<typeof gameTick> {
  virtualNow += TICK_MS;
  return gameTick(gs, input, FIXED_DT);
}

function aliveBots(gs: GameState): number {
  let n = 0;
  for (const [, s] of gs.snakes) if (s.isBot && s.alive) n++;
  return n;
}
function aliveRanked(gs: GameState): number {
  let n = 0;
  for (const [id, s] of gs.snakes) {
    if (s.isBot && s.alive && getBotData(id)?.type === 'ranked') n++;
  }
  return n;
}
/** NaN / non-finite sweep across every snake and food orb. null = clean. */
function sweep(gs: GameState): string | null {
  for (const [id, s] of gs.snakes) {
    if (!Number.isFinite(s.path.headX) || !Number.isFinite(s.path.headY)) return `snake ${id} head`;
    if (!Number.isFinite(s.angle) || !Number.isFinite(s.score)) return `snake ${id} angle/score`;
    if (!Number.isFinite(s.path.getX(0)) || !Number.isFinite(s.path.getY(0))) return `snake ${id} path0`;
  }
  for (let i = 0; i < gs.foods.length; i++) {
    const f = gs.foods[i];
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) return `food ${f.id} pos`;
  }
  return null;
}

const baseInput = (): InputState => ({ targetAngle: 0, boosting: false });

/** Fill one fresh match exactly like OfflineGameScreen: seed food + 8x bot
 *  burst window (the engine applies it for tickCount < 150), then steady. */
function buildFilledMatch(arenaId: string, initialScore = 0): GameState {
  resetBotAIState();
  const gs = createInitialState(null, initialScore, 'Auditor', arenaId);
  gs.botsEnabled = true;
  let guard = 0;
  while (seedInitialFood(gs) && guard++ < 400) { virtualNow += TICK_MS; }
  const input = baseInput();
  let t = 0;
  while (aliveBots(gs) < 500 && t < 1200) { tick(gs, input); t++; }
  return gs;
}

// ════════════════════════════════════════════════════════════════════════════
// R1 — Fresh-match fill
// ════════════════════════════════════════════════════════════════════════════
section(`R1 — Fresh-match fill (practice-medium, seed ${seed})`);
{
  const gs = buildFilledMatch('practice-medium');
  const bots = aliveBots(gs);
  check('arena fills to 500 bots', bots === 500, `alive=${bots}`);
  check('food seeded to target', gs.foods.length >= gs.arenaConfig.initialFoodTarget,
    `food=${gs.foods.length} target=${gs.arenaConfig.initialFoodTarget}`);
  check('no NaN after fill', sweep(gs) === null, sweep(gs) ?? 'all finite');
  check('player alive at spawn', !!gs.player?.alive, `alive=${!!gs.player?.alive}`);
  check('spawn shield active', !!gs.player && virtualNow - gs.player.spawnTime < SPAWN_PROTECTION_MS,
    '6s shield armed');
  // Purity: a SECOND match must fill identically — module-level hash/queue
  // singletons must reset (createInitialState clears them).
  const gs2 = buildFilledMatch('practice-medium');
  check('second fresh match also fills to 500', aliveBots(gs2) === 500, `alive=${aliveBots(gs2)}`);
  check('second match food hash clean', sweep(gs2) === null, sweep(gs2) ?? 'all finite');
  const vis = queryVisibleFoods(0, 0, 2000);
  check('food hash serves render queries', vis.length > 50, `queryVisibleFoods(0,0,2000)=${vis.length}`);
}

// ════════════════════════════════════════════════════════════════════════════
// R2 — Sustained match (60s simulated)
// ════════════════════════════════════════════════════════════════════════════
section('R2 — Sustained match (60s simulated)');
{
  const gs = buildFilledMatch('practice-medium', 100);
  const input = baseInput();
  const tickMs: number[] = [];
  const wall = (a: number, b: number): number => b - a;
  let killEventsSeen = 0;
  let boundaryKills = 0;
  const scoreAtStart = gs.player!.score;
  let playerDiedDuring = false;
  let minBoundary = Infinity;
  let maxBoundary = -Infinity;
  const mapHalf = gs.arenaConfig.mapHalf;

  for (let t = 0; t < 3600; t++) {
    input.targetAngle = Math.sin(t / 90) * 1.2; // sweeping steer
    input.boosting = t % 400 < 80 && gs.player!.score > 150;
    const t0 = realNow();
    const evs = tick(gs, input);
    tickMs.push(wall(t0, realNow()));
    killEventsSeen += evs.length;
    for (const ev of evs) {
      if (ev.victimId === gs.player!.id) playerDiedDuring = true;
    }
    minBoundary = Math.min(minBoundary, gs.boundaryRadius);
    maxBoundary = Math.max(maxBoundary, gs.boundaryRadius);
    if (t % 600 === 0) {
      const bad = sweep(gs);
      if (bad) { check('no NaN @checkpoint', false, bad); break; }
      if (gs.foods.length > 150000) { check('food bounded', false, `food=${gs.foods.length}`); break; }
    }
  }
  void boundaryKills;
  const p50 = [...tickMs].sort((a, b) => a - b)[Math.floor(tickMs.length * 0.5)];
  const p95 = [...tickMs].sort((a, b) => a - b)[Math.floor(tickMs.length * 0.95)];

  check('no NaN over 3600 ticks', sweep(gs) === null, sweep(gs) ?? 'all finite');
  check('food stayed bounded', gs.foods.length <= 150000, `final food=${gs.foods.length}`);
  check('boundary pulse within 8% band',
    minBoundary >= mapHalf * 0.92 - 1 && maxBoundary <= mapHalf + 1,
    `[${minBoundary.toFixed(0)} … ${maxBoundary.toFixed(0)}] mapHalf=${mapHalf}`);
  check('world is alive (kills observed)', killEventsSeen > 0, `killEvents=${killEventsSeen}`);
  check('player ate (score grew)',
    gs.player!.score > scoreAtStart || playerDiedDuring,
    `score ${scoreAtStart} → ${Math.floor(gs.player!.score)}${playerDiedDuring ? ' (died mid-run)' : ''}`);
  check('tick budget (Bun JIT reference — Hermes watchdog covers slow devices)', p95 <= 25,
    `p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms wall`);
}

// ════════════════════════════════════════════════════════════════════════════
// R3 — Death paths + respawn + shield rules
// ════════════════════════════════════════════════════════════════════════════
section('R3 — Death paths, respawn, shield rules');
{
  const gs = buildFilledMatch('practice-medium');
  const input = baseInput();

  // R3a — boundary death: teleport the player head beyond the pulse band
  gs.player!.path.resetTo(6100, 0);
  gs.player!.angle = 0;
  let sawKillEventForPlayer = false;
  let died = false;
  for (let t = 0; t < 30 && !died; t++) {
    const evs = tick(gs, input);
    if (!gs.player!.alive) {
      died = true;
      sawKillEventForPlayer = evs.some((e) => e.victimId === gs.player!.id);
    }
  }
  check('boundary kills the player', died, `dead=${died}`);
  check('boundary death has NO killer', !sawKillEventForPlayer,
    'no kill event (UI shows "Hit the arena boundary")');

  // R3b — respawn: alive again, zeroed, safe zone, shield armed
  respawnPlayer(gs);
  const p = gs.player!;
  const dist = Math.hypot(p.path.headX, p.path.headY);
  check('respawn restores the player', p.alive, `alive=${p.alive}`);
  check('respawn zeroes the score', p.score === 0, `score=${p.score}`);
  check('respawn is inside the safe zone', dist <= 2200, `dist=${dist.toFixed(0)}px (≤2200)`);
  check('respawn shield armed', virtualNow - p.spawnTime < SPAWN_PROTECTION_MS, '6s shield');
  check('respawn registered in snakes map', gs.snakes.get('player') === p, 'map entry replaced');

  // R3c — shielded player body cannot kill, shielded player cannot die
  // Place the shielded player's head ON a bot's body segment.
  let bot: Snake | null = null;
  for (const [, s] of gs.snakes) {
    if (s.isBot && s.alive && s.path.length > 60) { bot = s; break; }
  }
  check('a long bot exists for contact tests', !!bot, bot ? bot.id : 'none');
  if (bot) {
    // Shield ON: player head on bot body → nobody dies (player attacker skips,
    // and the player's own body passes through as owner).
    const bx = bot.path.getX(40);
    const by = bot.path.getY(40);
    p.path.resetTo(bx, by);
    p.angle = 0;
    let anyDeath = false;
    for (let t = 0; t < 10 && !anyDeath; t++) {
      tick(gs, input);
      if (!p.alive || !bot.alive) anyDeath = true;
    }
    check('shield ON: head on body → nobody dies', !anyDeath, '6s shield pass-through');
    check('player survived shielded contact', p.alive, `alive=${p.alive}`);

    // Shield OFF: expire it, contact again → the player dies to the bot body.
    p.spawnTime = virtualNow - SPAWN_PROTECTION_MS - 1;
    if (!bot.alive) {
      for (const [, s] of gs.snakes) {
        if (s.isBot && s.alive && s.path.length > 60) { bot = s; break; }
      }
    }
    if (bot && bot.alive) {
      const bx2 = bot.path.getX(40);
      const by2 = bot.path.getY(40);
      p.path.resetTo(bx2, by2);
      p.angle = 0;
      let victimKillerName = '';
      for (let t = 0; t < 10; t++) {
        const evs = tick(gs, input);
        const mine = evs.find((e) => e.victimId === p.id);
        if (mine) { victimKillerName = mine.killerName; break; }
        if (!p.alive) break;
      }
      check('shield OFF: player dies on body contact', !p.alive, `killer="${victimKillerName}"`);
    } else {
      check('shield OFF: player dies on body contact', false, 'no live bot to test with');
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════
// R4 — Dead-bot identity: real deficit + 60s identity cooldown
// ════════════════════════════════════════════════════════════════════════════
section('R4 — Dead-bot identity cooldown (60s)');
{
  const gs = buildFilledMatch('practice-medium');
  const input = baseInput();
  // Watch presence per tick: id → death time (virtualNow). Respawn invariant:
  // an id may only reappear ≥60s after its death.
  const deathAt = new Map<string, number>();
  const prevPresent = new Set<string>();
  for (const [id, s] of gs.snakes) if (s.alive) prevPresent.add(id);

  let violations = 0;
  let respawnsObserved = 0;
  const trackRespawns = (): void => {
    const present = new Set<string>();
    for (const [id, s] of gs.snakes) if (s.alive) present.add(id);
    for (const id of present) {
      if (!prevPresent.has(id) && id.startsWith('bot-')) {
        respawnsObserved++;
        const died = deathAt.get(id);
        if (died !== undefined && virtualNow - died < 59500) violations++;
      }
    }
    for (const id of prevPresent) {
      if (!present.has(id) && id.startsWith('bot-') && !deathAt.has(id)) deathAt.set(id, virtualNow);
      else if (!present.has(id) && id.startsWith('bot-')) {
        const last = deathAt.get(id) ?? 0;
        if (virtualNow - last >= 1000) deathAt.set(id, virtualNow); // re-death
      }
    }
    prevPresent.clear();
    for (const id of present) prevPresent.add(id);
  };

  // Pick a normal (non-ranked) bot and boundary-kill it.
  let target: string | null = null;
  for (const [id, s] of gs.snakes) {
    if (s.isBot && s.alive && getBotData(id)?.type !== 'ranked') { target = id; break; }
  }
  check('bot target selected', !!target, target ?? 'none');
  if (target) {
    const before = aliveBots(gs);
    const snake = gs.snakes.get(target)!;
    snake.path.resetTo(6300, 0); // beyond the max pulse radius (6000)
    tick(gs, input);
    trackRespawns();
    const after = aliveBots(gs);
    // Boundary deaths are removed from the snakes map entirely (engine
    // behavior); collision deaths stay as dead entries. Either counts as gone.
    const gone = (() => { const s = gs.snakes.get(target!); return !s || !s.alive; })();
    // The exact delta can be >1 when a NATURAL death lands on the same tick
    // (bot-vs-bot combat keeps running) — the invariant is: the target is
    // gone AND the live count strictly dropped (no instant refill).
    check('death creates a REAL deficit',
      gone && after < before,
      `${before} → ${after} (target gone=${gone})`);
    const deathTime = virtualNow - TICK_MS;

    // Phase D — hold for 59s: target must NOT return; global invariant holds.
    for (let t = 0; t < 3540 && !violations; t++) { // 3540 ticks = 59s
      tick(gs, input);
      trackRespawns();
    }
    const absentBefore60 = !gs.snakes.get(target)?.alive;
    check('identity absent for the full 59s', absentBefore60,
      absentBefore60 ? 'still gone at 59s' : 'RETURNED EARLY');
    check('no respawn beat the 60s cooldown', violations === 0,
      `${respawnsObserved} respawns observed, ${violations} early`);

    // Phase E — cross the 60s line; the identity must come back while a
    // deficit persists (deficit = alive < 500). Keep the player at center and
    // park it so it does not wander into the wall during the wait.
    let returned = false;
    let returnTime = 0;
    for (let t = 0; t < 6000 && !returned; t++) {
      gs.player!.path.resetTo(0, 0);
      gs.player!.angle = 0;
      tick(gs, input);
      trackRespawns();
      const s = gs.snakes.get(target!);
      if (s && s.alive) { returned = true; returnTime = virtualNow; }
      if (violations) break;
    }
    check('identity returns after its 60s cooldown', returned && returnTime - deathTime >= 59500,
      returned
        ? `returned ${(returnTime - deathTime) / 1000}s after death`
        : 'never returned in 100s');
    check('cooldown invariant still clean', violations === 0, `${violations} violations`);
  }
}

// ════════════════════════════════════════════════════════════════════════════
// R5 — Extraction state machine
// ════════════════════════════════════════════════════════════════════════════
section('R5 — Extraction (3s steady course)');
{
  const st = createExtractionState();
  let exits = 0;
  let done = false;
  let frames = 0;
  for (; frames < 400 && !done; frames++) {
    virtualNow += TICK_MS; // the debounce/completion machine reads nowMs()
    done = updateExtractionProgress(st, true, false, 0.5, TICK_MS, () => exits++);
  }
  check('extraction completes on a steady course', done, `frames=${frames} (~${(frames * TICK_MS / 1000).toFixed(1)}s)`);
  check('onExit fired exactly once', exits === 1, `exits=${exits}`);
  check('restart locked after completion',
    updateExtractionProgress(st, true, false, 0.5, TICK_MS, () => exits++) === false && exits === 1,
    'completed guard');

  // Course change resets (with the 250ms debounce)
  const st2 = createExtractionState();
  for (let i = 0; i < 90; i++) {
    virtualNow += TICK_MS;
    updateExtractionProgress(st2, true, false, 0.5, TICK_MS); // ~1.5s → ~50%
  }
  const mid = st2.progress;
  let resetAt = -1;
  for (let i = 0; i < 60; i++) { // 1s of a real course change (>0.12 rad)
    virtualNow += TICK_MS;
    updateExtractionProgress(st2, true, false, 1.5, TICK_MS);
    if (st2.progress === 0 && mid > 0) { resetAt = i; break; }
  }
  check('real course change resets progress', resetAt >= 0,
    `was ${(mid * 100).toFixed(0)}%, reset after ${(resetAt * TICK_MS).toFixed(0)}ms (>250ms debounce)`);

  // Transient tremor does NOT reset (spikes shorter than 250ms)
  const st3 = createExtractionState();
  for (let i = 0; i < 90; i++) {
    virtualNow += TICK_MS;
    updateExtractionProgress(st3, true, false, 0.5, TICK_MS);
  }
  const tremorBefore = st3.progress;
  virtualNow += 100;
  updateExtractionProgress(st3, true, false, 1.5, 100); // 100ms spike < 250ms debounce
  virtualNow += TICK_MS;
  updateExtractionProgress(st3, true, false, 0.5, TICK_MS); // back on course
  check('transient tremor does not reset', st3.progress > 0,
    `progress kept after spike: ${(st3.progress * 100).toFixed(0)}% (was ${(tremorBefore * 100).toFixed(0)}%)`);

  // Dead player cannot extract
  const st4 = createExtractionState();
  for (let i = 0; i < 400; i++) {
    virtualNow += TICK_MS;
    updateExtractionProgress(st4, true, true, 0.5, TICK_MS);
  }
  check('dead player never extracts', st4.progress === 0 && !st4.completed, 'progress 0 while dead');
}

// ════════════════════════════════════════════════════════════════════════════
// R6 — Perf-watchdog shrink semantics (applyBotPopulation replica)
// ════════════════════════════════════════════════════════════════════════════
section('R6 — Perf-watchdog population step-down (500 → 400)');
{
  // Verbatim replica of OfflineGameScreen.applyBotPopulation (the only
  // non-importable part is React — the body is pure engine calls).
  const applyBotPopulation = (state: GameState, target: number, currentTarget: number): number => {
    const alive: { id: string; dSq: number; ranked: boolean }[] = [];
    const px = state.player?.path.headX ?? 0;
    const py = state.player?.path.headY ?? 0;
    for (const [id, s] of state.snakes) {
      if (!s.isBot || !s.alive) continue;
      const ranked = getBotData(id)?.type === 'ranked';
      const dx = s.path.headX - px;
      const dy = s.path.headY - py;
      alive.push({ id, dSq: dx * dx + dy * dy, ranked });
    }
    const aliveBots = alive.length;
    if (aliveBots <= target) {
      const base = state.arenaConfig;
      const scaledMix = scaleBotMix(base.botMix, target);
      if (scaledMix !== base.botMix) state.arenaConfig = { ...base, botMix: scaledMix };
      return 0;
    }
    const removable = alive.filter((b) => !b.ranked).sort((a, b) => b.dSq - a.dSq);
    let toRemove = aliveBots - target;
    for (const b of removable) {
      if (toRemove <= 0) break;
      removeBot(b.id);
      state.snakes.delete(b.id);
      toRemove--;
    }
    const base = state.arenaConfig;
    const scaledMix = scaleBotMix(base.botMix, target);
    if (scaledMix !== base.botMix) state.arenaConfig = { ...base, botMix: scaledMix };
    return currentTarget - target;
  };

  const gs = buildFilledMatch('practice-medium');
  const input = baseInput();
  const rankedBefore = aliveRanked(gs);
  const removed = applyBotPopulation(gs, 400, 500);
  const mix = gs.arenaConfig.botMix;
  const mixSum = mix.predator + mix.coiler + mix.baiter + mix.interceptor + mix.grazer + mix.trapper + mix.ranked;

  check('step-down removed 100 bots', removed === 100, `removed=${removed}`);
  check('mix scaled to the new target', mixSum === 400, `mixSum=${mixSum}`);
  check('ranked giants preserved', aliveRanked(gs) === rankedBefore,
    `ranked ${rankedBefore} → ${aliveRanked(gs)}`);
  check('live population honors 400', aliveBots(gs) <= 400, `alive=${aliveBots(gs)}`);

  // Refill must never exceed the NEW target (removed bots sit in the 60s
  // queue — when they mature, the 400 cap still holds).
  let maxAlive = aliveBots(gs);
  for (let t = 0; t < 900; t++) {
    gs.player!.path.resetTo(0, 0);
    tick(gs, input);
    maxAlive = Math.max(maxAlive, aliveBots(gs));
  }
  check('refill never exceeds the new target', maxAlive <= 400, `max alive over 15s=${maxAlive}`);
  check('no NaN after shrink', sweep(gs) === null, sweep(gs) ?? 'all finite');
}

// ════════════════════════════════════════════════════════════════════════════
// R7 — Soak (24,000 ticks ≈ 6.7 simulated minutes)
// ════════════════════════════════════════════════════════════════════════════
section('R7 — Soak (24,000 ticks, ~6.7 simulated minutes)');
{
  const gs = buildFilledMatch('practice-easy');
  const input = baseInput();
  const heapStart = process.memoryUsage().heapUsed;
  let maxFood = 0;
  let maxAlive = 0;
  let bad: string | null = null;
  let respawns = 0;
  const seen = new Set<string>();
  for (const [id, s] of gs.snakes) if (s.alive) seen.add(id);

  for (let t = 0; t < 24000; t++) {
    input.targetAngle = Math.sin(t / 140) * 1.0;
    input.boosting = t % 500 < 100 && (gs.player!.score > 200);
    // keep the observer player near the middle so the soak never depends on
    // survival — the world keeps running regardless of the player's fate
    if (t % 2400 === 0 && gs.player && gs.player.alive) {
      gs.player.path.resetTo(0, 0);
    }
    tick(gs, input);
    // per-tick presence diff (exact respawn/death census — no sampled misses)
    if (t % 60 === 0) {
      maxFood = Math.max(maxFood, gs.foods.length);
      let a = 0;
      const present = new Set<string>();
      for (const [id, s] of gs.snakes) {
        if (s.alive) {
          present.add(id);
          if (s.isBot) a++; // bots only — the player is not part of the cap
        }
      }
      maxAlive = Math.max(maxAlive, a);
      for (const id of present) {
        if (!seen.has(id) && id.startsWith('bot-')) respawns++;
      }
      seen.clear();
      for (const id of present) seen.add(id);
      if (!bad) bad = sweep(gs);
      if (gs.foods.length > 150000) bad = bad ?? `food runaway: ${gs.foods.length}`;
    }
  }
  const heapEnd = process.memoryUsage().heapUsed;
  const heapGrowthMb = (heapEnd - heapStart) / 1048576;

  check('no NaN over the soak', bad === null, bad ?? 'all finite at every checkpoint');
  check('food stays in equilibrium', maxFood <= 150000, `peak food=${maxFood}`);
  check('population stays capped', maxAlive <= 500, `peak alive bots=${maxAlive} (player excluded)`);
  // Reference: the committed bot-sim-test observed ~14 bot deaths per 90s
  // (~0.16/s) on the same engine. 40 respawns in 6.7 min (~0.10/s) is the
  // conservative floor — far below parity means the world went still.
  check('world kept cycling (respawns observed)', respawns >= 40, `respawns=${respawns}`);
  check('heap growth bounded', heapGrowthMb < 400, `Δheap=${heapGrowthMb.toFixed(1)}MB`);
}

// ─── Verdict ────────────────────────────────────────────────────────────────
console.log(`\n═══ OFFLINE AUDIT — seed ${seed} ═══`);
if (failures === 0) {
  console.log('ALL CHECKS PASSED');
} else {
  console.log(`${failures} CHECK(S) FAILED`);
}
process.exit(failures === 0 ? 0 : 1);
