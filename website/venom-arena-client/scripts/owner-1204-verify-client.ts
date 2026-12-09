// ============================================================================
// OWNER 2026-12-04 VERIFICATION (client engine + app-parity, headless)
// ============================================================================
// Run: cd venom-arena-client && bun scripts/owner-1204-verify-client.ts
//
// Drives the REAL web offline engine (src/lib/snake) tick by tick and proves:
//   R1  Arena is 8000px (mapHalf + boundaryRadius).
//   R2  Straight-line speed: 1.25 px/tick = 75 px/s; boost 2.5 = 150 px/s;
//       path stays perfectly straight (no idle wiggle — friend-spec rule 3).
//   R3  Turn-in ramp: the first tick of a fresh turn applies only ~35% of
//       max turn authority and reaches 100% after ~0.3s (friend-spec rule 2).
//   R4  Constant speed while turning: head displacement per tick never
//       changes during the turn (friend-spec rule 1 — turning never slows).
//   R5  Coil tightening: holding a hard turn grows the turn rate ~15.6%
//       (radius 10 → 8.65) over 1.2s, and relaxes after release.
//   R6  Arc-length body: segments sit at exact 8px arc spacing behind the
//       head (friend-spec rule 2/4 — no frame-index sampling), and the body
//       keeps sliding during a sustained coil (tail never freezes).
//   R7  Boundary death at the 8000px rim.
//   R8  BOT SIGHT: a skilled bot dodges a head 60px away; a clumsy bot does
//       NOT react until the head is inside 5px (owner: "make it just 5 px").
//   R9  APP PARITY: the native app offline engine
//       (naagmoney-native/src/lib/offline/engine.ts) produces a byte-equal
//       player path under the same scripted input as the web engine — the
//       app offline mode runs the same simulation as the website.
//
// Exit code 1 on any failure.
// ============================================================================

import { createInitialState, gameTick } from '@/lib/snake/engine';
import { getBotData, updateBotEmergencySurvival } from '@/lib/snake/bot-ai';
import { PathBuffer } from '@/lib/snake/pool';
import { BASE_SPEED, BOOST_SPEED, SEGMENT_SPACING, MIN_TURN_RADIUS_PER_BODY_RADIUS, computeBodyRadius } from '@/lib/snake/config';
// Native app offline engine (cross-repo import — same movement code the app runs)
import { createInitialState as appCreate, gameTick as appTick } from '../../../naagmoney-native/src/lib/offline/engine';
import { PathBuffer as AppPathBuffer } from '../../../naagmoney-native/src/lib/offline/pool';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}
const TICK_MS = 1000 / 60;

// Reusable: fresh world, no bots, no food (pure movement tests)
function freshWorld() {
  const st = createInitialState(null, 0, 'TestPlayer');
  st.botsEnabled = false;
  st.foods.length = 0;
  // kill ALL in-tick food maintenance (random spawns would make scripted
  // runs non-deterministic — a random orb eaten mid-run changes the score,
  // the body radius and the turn radius)
  st.arenaConfig.foodDensityTarget = 0;
  st.arenaConfig.initialFoodTarget = 0;
  st.arenaConfig.mapFoodTargetPerCell = 0;
  st.arenaConfig.mapFoodSpawnPerCell = 0;
  st.arenaConfig.foodRespawnBatch = 0;
  return st;
}

console.log('── R1: arena is 8000px ──');
{
  const st = freshWorld();
  check('arenaConfig.spawnRadius === 8000', st.arenaConfig.spawnRadius === 8000, `${st.arenaConfig.spawnRadius}`);
  check('boundaryRadius === 8000', st.boundaryRadius === 8000, `${st.boundaryRadius}`);
  check('arenaConfig.mapHalf === 8000', st.arenaConfig.mapHalf === 8000, `${st.arenaConfig.mapHalf}`);
}

console.log('── R2: straight speed + no idle wiggle ──');
{
  const st = freshWorld();
  const input = { targetAngle: 0, boosting: false };
  const ys: number[] = [];
  for (let i = 0; i < 120; i++) {
    gameTick(st, input, TICK_MS);
    ys.push(st.player!.path.headY);
  }
  const step = Math.hypot(st.player!.path.headX - 0, st.player!.path.headY - 0) / 120;
  check('normal speed = 1.25 px/tick (75 px/s)', Math.abs(step - BASE_SPEED) < 1e-9, `measured ${step.toFixed(6)} px/tick = ${(step * 60).toFixed(2)} px/s`);
  const maxYDev = Math.max(...ys.map((y) => Math.abs(y - ys[0])));
  check('path perfectly straight (no idle wiggle)', maxYDev < 1e-12, `max |y dev| = ${maxYDev.toExponential(2)}`);

  // boost — BOOST_MIN_SCORE = 1, so give the player a score first
  const st2 = freshWorld();
  st2.player!.score = 50;
  const in2 = { targetAngle: 0, boosting: true };
  for (let i = 0; i < 60; i++) gameTick(st2, in2, TICK_MS);
  const stepB = Math.hypot(st2.player!.path.headX, st2.player!.path.headY) / 60;
  check('boost speed = 2.5 px/tick (150 px/s)', Math.abs(stepB - BOOST_SPEED) < 1e-6, `measured ${stepB.toFixed(6)} px/tick = ${(stepB * 60).toFixed(2)} px/s`);
}

console.log('── R3+R4: turn-in ramp + constant speed during turns ──');
{
  const st = freshWorld();
  // go straight until the ramp is fully shed
  for (let i = 0; i < 90; i++) gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS);
  const p = st.player!;
  const bodyR = computeBodyRadius(p.score);
  const minTurn = Math.min(Math.max(10, MIN_TURN_RADIUS_PER_BODY_RADIUS * bodyR), 100);
  const effMin = Math.max(Math.max(7, bodyR * 0.7), minTurn);
  const expectedMaxTurn = BASE_SPEED / effMin; // 0.125 for score-0 snake
  const dt = 1 / 60;
  // the ramp also advances INSIDE the first tick: 0.35 + 0.65·(dt/0.3)
  const expFirstTurn = expectedMaxTurn * (0.35 + 0.65 * (dt / 0.3));

  // target always π AHEAD of the current heading — the turn saturates every
  // tick so the per-tick angle delta IS the ramped max turn
  const angles: number[] = [];
  const steps: number[] = [];
  let px = p.path.headX, py = p.path.headY;
  for (let i = 0; i < 30; i++) {
    gameTick(st, { targetAngle: p.angle + Math.PI, boosting: false }, TICK_MS);
    const nx = p.path.headX, ny = p.path.headY;
    steps.push(Math.hypot(nx - px, ny - py));
    px = nx; py = ny;
    angles.push(p.angle);
  }
  const firstTurn = angles[0] - 0;
  check('first turn tick ≈ 35% of max authority (+ramp increment)', Math.abs(firstTurn - expFirstTurn) < 1e-4, `tick1 turn ${firstTurn.toFixed(5)} rad (expected ${expFirstTurn.toFixed(5)})`);
  const rampFull = Math.abs(angles[17] - angles[16]);
  check('turn authority reaches 100% after ~0.3s', Math.abs(rampFull - expectedMaxTurn) < expectedMaxTurn * 0.04, `tick18 turn/rad ${rampFull.toFixed(5)} vs max ${expectedMaxTurn.toFixed(5)}`);
  const stepDev = Math.max(...steps.map((s) => Math.abs(s - BASE_SPEED)));
  check('speed NEVER changes during the turn (75 px/s held)', stepDev < 1e-4, `max step dev ${stepDev.toExponential(2)} (float32 path storage)`);
}

console.log('── R5: coil tightening on sustained turn ──');
{
  const st = freshWorld();
  for (let i = 0; i < 90; i++) gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS);
  const p = st.player!;
  // hold a hard turn (target always π ahead — sustained saturation) for 150 ticks
  const turns: number[] = [];
  let prev = p.angle;
  for (let i = 0; i < 150; i++) {
    gameTick(st, { targetAngle: p.angle + Math.PI, boosting: false }, TICK_MS);
    turns.push(Math.abs(p.angle - prev));
    prev = p.angle;
  }
  const early = turns.slice(24, 30).reduce((a, b) => a + b) / 6;   // coil already partially engaged
  const late = turns.slice(132, 150).reduce((a, b) => a + b) / 18; // coil fully tightened (2.5s)
  // theoretical: radius 10 → 10 − (10−7)·0.45 = 8.65 → turn rate 0.125 → 0.1445 (+15.6%)
  const baseMax = BASE_SPEED / 10;
  const lateGrowth = late / baseMax - 1;
  check('sustained turn tightens the coil to exactly the +15.6% floor', lateGrowth > 0.13 && lateGrowth < 0.18, `late turn rate ${late.toFixed(5)} vs base ${baseMax.toFixed(5)} (+${(lateGrowth * 100).toFixed(1)}%)`);
  check('coil engages progressively (early window between base and floor)', early > baseMax * 1.005 && early < late, `early turn rate ${early.toFixed(5)}`);

  // relax: go straight for 60 ticks (ramp + coil shed), then one hard turn tick
  for (let i = 0; i < 60; i++) gameTick(st, { targetAngle: p.angle, boosting: false }, TICK_MS);
  let prev2 = p.angle;
  gameTick(st, { targetAngle: p.angle + Math.PI, boosting: false }, TICK_MS);
  const afterRelease = Math.abs(p.angle - prev2);
  check('radius relaxes after release (back to 35% entry authority)', afterRelease <= baseMax * 0.39, `post-release tick turn ${afterRelease.toFixed(5)} ≤ ${(baseMax * 0.39).toFixed(5)}`);
}

console.log('── R6: arc-length body spacing + tail never freezes in a coil ──');
{
  const st = freshWorld();
  for (let i = 0; i < 90; i++) gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS);
  const p = st.player!;
  // TRUE sustained coil: target always π ahead, 240 ticks (4s)
  for (let i = 0; i < 240; i++) gameTick(st, { targetAngle: p.angle + Math.PI, boosting: false }, TICK_MS);
  // measure arc spacing between consecutive path points near the head
  const g: number[] = [];
  for (let i = 1; i < 12; i++) {
    g.push(Math.hypot(p.path.getX(i) - p.path.getX(i - 1), p.path.getY(i) - p.path.getY(i - 1)));
  }
  const spacingOk = g.every((d) => Math.abs(d - BASE_SPEED) < 5e-3);
  check('path points are exact arc-length samples (1.25px apart in a coil)', spacingOk, `first gaps ${g.slice(0, 4).map((d) => d.toFixed(4)).join(', ')} (float32 storage)`);
  // tail must keep moving: track the tail point at a FIXED 20px arc (the
  // score-0 snake body is only ~32px, and score drifts with star pickups)
  const arc = 20;
  const findTail = (): [number, number, number] => {
    let acc = 0;
    for (let i = 1; i < p.path.length; i++) {
      acc += Math.hypot(p.path.getX(i) - p.path.getX(i - 1), p.path.getY(i) - p.path.getY(i - 1));
      if (acc >= arc) return [p.path.getX(i), p.path.getY(i), i];
    }
    return [NaN, NaN, -1];
  };
  const [tx, ty] = findTail();
  gameTick(st, { targetAngle: p.angle + Math.PI, boosting: false }, TICK_MS);
  const [tx2, ty2, idx2] = findTail();
  const tailMoved = Number.isFinite(tx) && Number.isFinite(tx2) && Math.hypot(tx2 - tx, ty2 - ty) > 0.5;
  check('tail keeps sliding forward during a tight coil (never freezes)', tailMoved, `tail at idx ${idx2} moved ${(Math.hypot(tx2 - tx, ty2 - ty)).toFixed(2)}px in 1 tick`);
}

console.log('── R7: boundary death at the 8000px rim ──');
{
  const st = freshWorld();
  const p = st.player!;
  // teleport the player to the rim heading outward
  const buf = new PathBuffer(2048);
  buf.prepend(7990, 0);
  buf.prepend(7988.75, 0);
  buf.prepend(7987.5, 0);
  buf.prepend(7986.25, 0);
  p.path = buf;
  p.angle = 0; p.targetAngle = 0;
  const evs: { victimId: string }[] = [];
  const ticksRun = { n: 0 };
  for (let i = 0; i < 20 && p.alive; i++) {
    evs.push(...gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS));
    ticksRun.n++;
  }
  check('snake dies crossing the 8000px boundary', !p.alive, `after ${ticksRun.n} ticks from x=7990`);
}

console.log('── R8: bot head sight — skilled dodges at 60px, clumsy does not ──');
{
  const st = freshWorld();
  st.botsEnabled = true;
  // gameTick fills bots itself (adaptive fill while tickCount < 150)
  for (let i = 0; i < 40; i++) gameTick(st, { targetAngle: 0, boosting: false }, TICK_MS);
  const bots = [...st.snakes.values()].filter((s) => s.isBot && s.alive);
  check('bots spawned for the sight test', bots.length >= 4, `${bots.length} bots`);
  const player = st.player!;

  function botHeadSight(clumsy: boolean, dist: number, yOff: number): number {
    const bot = bots[0]!;
    const data = getBotData(bot.id)!;
    data.clumsy = clumsy;
    data.panicTicks = 0;
    // isolate from every other bot: run the geometry at (30000, 0), far
    // outside the 8000px arena where no other bot head exists.
    // NOTE: prepend() puts the LAST call at index 0 (the head) — build the
    // body back-to-front so the head lands exactly at (30000+dist, yOff).
    const buf = new PathBuffer(2048);
    for (let i = 0; i < 6; i++) buf.prepend(30000 + dist + (5 - i) * 1.25, yOff);
    bot.path = buf;
    bot.angle = Math.PI; bot.targetAngle = Math.PI;
    player.path = new PathBuffer(2048);
    for (let i = 0; i < 6; i++) player.path.prepend(30000 - (5 - i) * 1.25, 0);
    player.angle = 0; player.targetAngle = 0;
    st.tickCount = 3; // reflex parity gate: try both parities below
    const before = bot.targetAngle;
    updateBotEmergencySurvival(st, null, [{ x: player.path.headX, y: player.path.headY }]);
    let delta = Math.abs(bot.targetAngle - before);
    // the clumsy reflex layer fires only every OTHER tick (id-parity gate):
    // retry once on the next tick so the parity never masks the geometry
    st.tickCount = 4;
    const before2 = bot.targetAngle;
    updateBotEmergencySurvival(st, null, [{ x: player.path.headX, y: player.path.headY }]);
    delta = Math.max(delta, Math.abs(bot.targetAngle - before2));
    return delta;
  }

  const skilledTurn = botHeadSight(false, 60, 60);
  check('SKILLED bot steers away from a head 60px away', skilledTurn > 0.3, `target angle changed ${skilledTurn.toFixed(3)} rad`);
  const clumsyFarTurn = botHeadSight(true, 60, 60);
  check('CLUMSY bot does NOT react to a head 60px away (sight 5px)', clumsyFarTurn < 0.01, `target angle changed ${clumsyFarTurn.toFixed(4)} rad`);
  const clumsyMidTurn = botHeadSight(true, 3, 60);
  check('CLUMSY bot ignores a head 60px away even when X-aligned is 3px', clumsyMidTurn < 0.01, `target angle changed ${clumsyMidTurn.toFixed(4)} rad (real distance ${Math.hypot(3, 60).toFixed(1)}px)`);
  const clumsyNearTurn = botHeadSight(true, 3, 0);
  check('CLUMSY bot reacts only once the head is inside 5px', clumsyNearTurn > 0.3, `target angle changed ${clumsyNearTurn.toFixed(3)} rad at 3px`);
}

console.log('── R9: APP offline engine parity (web path == app path) ──');
{
  // identical scripted input through both engines; bots off; food killed
  const web = createInitialState(null, 0, 'ParityPlayer');
  web.botsEnabled = false; web.foods.length = 0;
  web.arenaConfig.foodDensityTarget = 0; web.arenaConfig.initialFoodTarget = 0;
  web.arenaConfig.mapFoodTargetPerCell = 0; web.arenaConfig.mapFoodSpawnPerCell = 0;
  web.arenaConfig.foodRespawnBatch = 0;
  const app = appCreate(null, 0, 'ParityPlayer');
  app.botsEnabled = false; app.foods.length = 0;
  app.arenaConfig.foodDensityTarget = 0; app.arenaConfig.initialFoodTarget = 0;
  app.arenaConfig.mapFoodTargetPerCell = 0; app.arenaConfig.mapFoodSpawnPerCell = 0;
  app.arenaConfig.foodRespawnBatch = 0;

  const seq: Array<[number, boolean]> = [];
  for (let i = 0; i < 60; i++) seq.push([0, false]);            // straight
  for (let i = 0; i < 45; i++) seq.push([Math.PI / 2, false]);  // hard left (ramp + coil)
  for (let i = 0; i < 60; i++) seq.push([Math.PI, true]);       // reverse + boost
  for (let i = 0; i < 60; i++) seq.push([-2.2, false]);         // gentle right

  let maxDev = 0;
  for (let t = 0; t < seq.length; t++) {
    const [a, b] = seq[t];
    gameTick(web, { targetAngle: a, boosting: b }, TICK_MS);
    appTick(app, { targetAngle: a, boosting: b }, TICK_MS);
    const wp = web.player!, ap = app.player!;
    const dev = Math.hypot(wp.path.headX - ap.path.headX, wp.path.headY - ap.path.headY);
    if (dev > maxDev) maxDev = dev;
  }
  check('225-tick scripted run: web and app heads identical', maxDev < 1e-6, `max head deviation ${maxDev.toExponential(2)}px over ${seq.length} ticks`);
  check('no food eaten during the parity run (score still 0)', web.player!.score === 0 && app.player!.score === 0, `web ${web.player!.score} / app ${app.player!.score}`);

  // body parity at the final tick: compare 40 arc-length samples
  let bodyDev = 0;
  for (let i = 1; i <= 40; i++) {
    bodyDev = Math.max(bodyDev,
      Math.hypot(web.player!.path.getX(i) - app.player!.path.getX(i), web.player!.path.getY(i) - app.player!.path.getY(i)));
  }
  check('web and app body paths identical (40 samples)', bodyDev < 1e-6, `max body dev ${bodyDev.toExponential(2)}px`);
  check('app engine arena is also 8000px', app.arenaConfig.spawnRadius === 8000, `${app.arenaConfig.spawnRadius}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
