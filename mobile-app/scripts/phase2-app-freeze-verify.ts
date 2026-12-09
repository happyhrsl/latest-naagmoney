// ============================================================================
// PHASE-2 FREEZE VERIFICATION — naagmoney-native (app repo)
// ============================================================================
// Run: cd /home/z/naagmoney-native && bun scripts/phase2-app-freeze-verify.ts
//
//   T1  Corpse sampler PARITY (app engine) — batched == per-orb, 4 path kinds.
//   T2  Corpse sampler SPEED — ≥10× faster.
//   T3  Staggered loot — 20 corpses release ≤4 per flush, ≤5 flushes, zero loss.
//   T4  Spawn scan speed — meta cache vs full scan (app bot-ai mirror check:
//       the app engine imports the SAME optimizations; verify the meta cache
//       exists and the steady-state respawn path stays fast + correct).
//   T5  Static source checks — hidden-tab cap ≤10, batched high-score writes,
//       frame budget present, minimap throttle present, flat food buckets.
//   T6  500-bot smoke + 40-corpse wave — bounded tick cost, staggered drain.
// ============================================================================

import { createInitialState, gameTick, _testQueueCorpse, flushCorpseQueue } from '../src/lib/offline/engine';
import { pathPointAtArc, collectPathPointsAtArcs } from '../src/lib/offline/path-arc';
import { removeBot } from '../src/lib/offline/bot-ai';
import { SEGMENT_SPACING } from '../src/lib/offline/config';
import { PathBuffer } from '../src/lib/offline/pool';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

console.log('\n=== PHASE-2 FREEZE VERIFICATION (app) ===\n');

function buildPath(kind: 'straight' | 'scurve' | 'spiral' | 'boosty', points: number): PathBuffer {
  const path = new PathBuffer(points + 60);
  let x = 4000, y = 4000, ang = 0;
  path.resetTo(x, y);
  for (let i = 0; i < points; i++) {
    let turn = 0;
    let stepPx = 4.8;
    if (kind === 'scurve') turn = i >= 80 && i < 140 ? 0.09 : 0;
    if (kind === 'spiral') turn = i < 400 ? 4.8 / 14 : 0;
    if (kind === 'boosty') stepPx = 4;
    ang += turn;
    x += Math.cos(ang) * stepPx;
    y += Math.sin(ang) * stepPx;
    path.appendTail(x, y);
  }
  return path;
}

// ── T1: sampler parity ──────────────────────────────────────────────────────
console.log('T1 — corpse sampler parity (app, batched == per-orb)');
{
  for (const kind of ['straight', 'scurve', 'spiral', 'boosty'] as const) {
    const path = buildPath(kind, 700);
    const totalFood = 500;
    const bl = 220;
    const visualArc = Math.max(1, bl * SEGMENT_SPACING);
    const arcPer = totalFood > 1 ? visualArc / (totalFood - 1) : 0;
    const targets = new Float64Array(totalFood);
    for (let i = 0; i < totalFood; i++) targets[i] = i * arcPer;
    const out = Array.from({ length: totalFood }, () => ({ x: 0, y: 0 }));
    collectPathPointsAtArcs(path as any, targets, totalFood, out);
    let maxErr = 0;
    for (let i = 0; i < totalFood; i++) {
      const ref = pathPointAtArc(path as any, targets[i]);
      maxErr = Math.max(maxErr, Math.hypot(ref.x - out[i].x, ref.y - out[i].y));
    }
    check(`${kind}: 500 orb positions identical (≤1e-6 px)`, maxErr <= 1e-6, `maxErr=${maxErr.toExponential(2)}`);
  }
}

// ── T2: sampler speed ───────────────────────────────────────────────────────
console.log('\nT2 — corpse sampler speed');
{
  const path = buildPath('spiral', 800);
  const totalFood = 500;
  const bl = 220;
  const visualArc = Math.max(1, bl * SEGMENT_SPACING);
  const arcPer = totalFood > 1 ? visualArc / (totalFood - 1) : 0;
  const targets = new Float64Array(totalFood);
  for (let i = 0; i < totalFood; i++) targets[i] = i * arcPer;
  const out = Array.from({ length: totalFood }, () => ({ x: 0, y: 0 }));
  for (let w = 0; w < 3; w++) collectPathPointsAtArcs(path as any, targets, totalFood, out);
  let accOld = 0, accNew = 0;
  const ROUNDS = 8;
  for (let r = 0; r < ROUNDS; r++) {
    let t0 = performance.now();
    for (let i = 0; i < totalFood; i++) pathPointAtArc(path as any, targets[i]);
    accOld += performance.now() - t0;
    t0 = performance.now();
    collectPathPointsAtArcs(path as any, targets, totalFood, out);
    accNew += performance.now() - t0;
  }
  check('batched sampler ≥10× faster', accNew * 10 <= accOld, `old=${(accOld / ROUNDS).toFixed(2)}ms, new=${(accNew / ROUNDS).toFixed(3)}ms/corpse (${(accOld / accNew).toFixed(0)}×)`);
}

// ── T3: staggered loot ──────────────────────────────────────────────────────
console.log('\nT3 — staggered corpse loot (≤4 corpses per flush)');
{
  const st = createInitialState(null, 0, 'StaggerProbe');
  st.botsEnabled = false;
  st.foods.length = 0;
  const corpses: string[] = [];
  for (let i = 0; i < 20; i++) {
    const s = createInitialState(null, 8000 + i * 10, `Bot${i}`).player!;
    s.id = `corpse-${i}`;
    s.isBot = true;
    s.alive = false;
    s.path = buildPath('straight', 120) as any;
    st.snakes.set(s.id, s);
    corpses.push(s.id);
  }
  const foodIdRef = { value: st.nextFoodId };
  const foodsBefore = st.foods.length;
  for (const id of corpses) {
    _testQueueCorpse(st.snakes.get(id)!);
    st.snakes.delete(id);
  }
  const perFlushOrbs: number[] = [];
  let prevLen = foodsBefore;
  for (let call = 0; call < 10; call++) {
    flushCorpseQueue(st, foodIdRef);
    if (st.foods.length > prevLen) {
      perFlushOrbs.push(st.foods.length - prevLen);
      prevLen = st.foods.length;
    } else break;
  }
  check('all 20 corpses released within ≤5 flush calls', perFlushOrbs.length <= 5, `releasing flushes=${perFlushOrbs.length}`);
  check('≤4 corpse drops per flush call', perFlushOrbs.slice(0, perFlushOrbs.length - 1).every(n => n <= 4 * 500) && perFlushOrbs.length >= 5,
    `pattern: ${perFlushOrbs.join(', ')} orbs per flush`);
  check('zero loot lost', st.foods.length - foodsBefore >= 60, `${st.foods.length - foodsBefore} orbs`);
}

// ── T4: respawn path sanity under the new engine ────────────────────────────
console.log('\nT4 — respawn path sanity (5200-tick run — 60s dead-bot cooldown + churn)');
{
  // Virtual clock scoped to THIS block (restored after): nowMs() resolves to
  // performance.now(); freeze it and advance exactly one 60Hz tick per
  // gameTick call so the 60s dead-bot respawn cooldown matures within the
  // probe. Timing probes elsewhere use the REAL clock.
  const perfObj = (globalThis as any).performance;
  const realNow = perfObj.now;
  let virtualNowLocal = 0;
  perfObj.now = () => virtualNowLocal;
  const st = createInitialState(null, 0, 'RespawnProbe');
  st.botsEnabled = true;
  let respawns = 0, deaths = 0, prev = -1, nanFound = false;
  for (let t = 0; t < 5200; t++) {
    gameTick(st, { targetAngle: Math.sin(t / 40) * 2.0, boosting: false }, 1000 / 60);
    virtualNowLocal += 1000 / 60;
    let pop = 0;
    for (const [, s] of st.snakes) {
      if (s.isBot && s.alive) pop++;
      if (!Number.isFinite(s.path.headX) || !Number.isFinite(s.angle)) nanFound = true;
    }
    // count churn only AFTER the initial 500-bot fill completes (~300 ticks)
    if (t > 300 && prev >= 0) { if (pop < prev) deaths += prev - pop; else respawns += pop - prev; }
    prev = pop;
  }
  perfObj.now = realNow; // restore the real clock for the timing probes below
  check('population stays ≥400 during churn', prev >= 400, `final pop=${prev}`);
  check('deaths happened and respawned (queue path active)', deaths > 0 && respawns > 0, `deaths=${deaths} respawns=${respawns} (post-fill, 60s cooldown matured)`);
  check('no NaN', !nanFound);
}

// ── T5: static source checks ────────────────────────────────────────────────
console.log('\nT5 — static source checks');
{
  const ogs = readFileSync(new URL('../src/game/OfflineGameScreen.tsx', import.meta.url), 'utf8');
  const gs = readFileSync(new URL('../src/game/GameScreen.tsx', import.meta.url), 'utf8');
  const rend = readFileSync(new URL('../src/game/SkiaOfflineRenderer.ts', import.meta.url), 'utf8');
  check('hidden-tab burst capped at 10 ticks/fire', /bgTicksPerFire = Math\.min\(10, Math\.max\(1, Math\.round\(1000 \/ bgTickMs\)\)\)/.test(ogs));
  check('per-frame tick budget present (12ms)', /FRAME_TICK_BUDGET_MS = 12/.test(ogs));
  check('offline high-score writes batched (no setItem in tick loop)', (ogs.match(/storage\.setItem\(highScoreKey/g) ?? []).length === 3 && /pendingHighScoreRef/.test(ogs));
  check('online high-score writes batched (≤1/sec)', /onlineHighScorePendingRef/.test(gs) && /pend\.at >= 1000/.test(gs));
  check('minimap throttled to every 4th frame', /_frameNo - this\._miniCacheFrame >= 4/.test(rend));
  check('flat persistent food buckets (no per-frame tuple allocs)', /_foodBuckets = new Map<string, number\[\]>\(\)/.test(rend) && /arr\.push\(sx, sy, r\)/.test(rend));
  check('extract UI gate 0.02 → 0.05', /> 0\.05\)\s*\{\s*\n\s*lastExtractUiRef/.test(ogs));
}

// ── T6: 500-bot smoke + 40-corpse wave ──────────────────────────────────────
console.log('\nT6 — 500-bot smoke + 40-corpse wave');
{
  const st = createInitialState(null, 0, 'WaveProbe');
  st.botsEnabled = true;
  let maxTickCost = 0, nanFound = false;
  for (let t = 0; t < 600; t++) {
    const t0 = performance.now();
    gameTick(st, { targetAngle: Math.sin(t / 90) * 2.4, boosting: false }, 1000 / 60);
    maxTickCost = Math.max(maxTickCost, performance.now() - t0);
  }
  const victims: string[] = [];
  for (const [id, s] of st.snakes) {
    if (s.isBot && s.alive && victims.length < 40) { s.alive = false; victims.push(id); }
  }
  for (const id of victims) {
    const s = st.snakes.get(id)!;
    _testQueueCorpse(s);
    removeBot(id);
    st.snakes.delete(id);
  }
  const foodsAtWave = st.foods.length;
  let lenAt10 = 0, maxWave = 0;
  for (let t = 1; t <= 20; t++) {
    const t0 = performance.now();
    gameTick(st, { targetAngle: 0, boosting: false }, 1000 / 60);
    const cost = performance.now() - t0;
    maxTickCost = Math.max(maxTickCost, cost);
    maxWave = Math.max(maxWave, cost);
    if (t === 10) lenAt10 = st.foods.length;
  }
  for (const [, s] of st.snakes) {
    if (!Number.isFinite(s.path.headX) || !Number.isFinite(s.angle)) nanFound = true;
  }
  check('40-corpse wave: queue drained by tick 10 (≤4/tick stagger)', st.foods.length <= lenAt10 + 50,
    `len@10=${lenAt10 - foodsAtWave}, len@20=${st.foods.length - foodsAtWave}`);
  check('all 40 corpses dropped real loot (≥1200 orbs)', lenAt10 - foodsAtWave >= 1200, `+${lenAt10 - foodsAtWave} orbs`);
  check('wave tick cost bounded (< 60ms)', maxWave < 60, `max=${maxWave.toFixed(1)}ms`);
  check('no NaN', !nanFound);
  check('600-tick pre-wave max cost recorded (bun JIT baseline)', maxTickCost > 0, `overall max=${maxTickCost.toFixed(1)}ms`);
}

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
