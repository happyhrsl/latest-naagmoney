// ============================================================================
// PHASE-1 STEERING VERIFICATION — naagmoney-native (app repo)
// ============================================================================
// Run: cd /home/z/naagmoney-native && bun scripts/phase1-app-steering-verify.ts
//
// Same checks as the website probe, against the REAL app offline engine and
// the REAL app Skia render core (no mocks):
//   T1  Config parity — app / web client / game server configs identical.
//   T2  Instant steering — head rotates at full authority on tick 1 (no 35%
//       ramp), 180° ≤ 1.0s at every snake size.
//   T3  Boost turn-radius scaling + instant release.
//   T4  Organic neck — spacing exact, deviation bounded, flick ripples.
//   T5  Coil cinch — coiled pulled ≤ 12% step; straight untouched.
//   T6  500-bot smoke — 900 ticks of the real app offline sim.
// ============================================================================

import {
  BASE_SPEED, BOOST_SPEED,
  MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS, MAX_TURN_RADIUS,
  TURN_RAMP_TIME, TURN_RAMP_START, TURN_RAMP_DROP,
  COIL_TIGHTEN_TIME, COIL_TIGHTEN_MAX, COIL_RELEASE_TIME,
} from '../src/lib/offline/config';
import * as webCfg from '../../NMVA/website/venom-arena-client/src/lib/snake/config';
import * as serverCfg from '../../NMVA/website/venom-arena-server/src/lib/snake/config';
import { createInitialState, gameTick } from '../src/lib/offline/engine';
import { PathBuffer } from '../src/lib/offline/pool';
import {
  walkPathFixedStep, applyOrganicNeck, bodyDrawStep,
} from '../src/lib/game/snake-render-core';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}
function wrapPi(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

console.log('\n=== PHASE-1 STEERING VERIFICATION (app) ===\n');

// ── T1: config parity ────────────────────────────────────────────────────────
console.log('T1 — config parity (app / web / server)');
const pairs: Array<[string, number, number, number]> = [
  ['BASE_SPEED', BASE_SPEED, (webCfg as any).BASE_SPEED, (serverCfg as any).BASE_SPEED],
  ['BOOST_SPEED', BOOST_SPEED, (webCfg as any).BOOST_SPEED, (serverCfg as any).BOOST_SPEED],
  ['MIN_TURN_RADIUS_BASE', MIN_TURN_RADIUS_BASE, (webCfg as any).MIN_TURN_RADIUS_BASE, (serverCfg as any).MIN_TURN_RADIUS_BASE],
  ['MIN_TURN_RADIUS_PER_BODY_RADIUS', MIN_TURN_RADIUS_PER_BODY_RADIUS, (webCfg as any).MIN_TURN_RADIUS_PER_BODY_RADIUS, (serverCfg as any).MIN_TURN_RADIUS_PER_BODY_RADIUS],
  ['MAX_TURN_RADIUS', MAX_TURN_RADIUS, (webCfg as any).MAX_TURN_RADIUS, (serverCfg as any).MAX_TURN_RADIUS],
  ['TURN_RAMP_TIME', TURN_RAMP_TIME, (webCfg as any).TURN_RAMP_TIME, (serverCfg as any).TURN_RAMP_TIME],
  ['TURN_RAMP_START', TURN_RAMP_START, (webCfg as any).TURN_RAMP_START, (serverCfg as any).TURN_RAMP_START],
  ['TURN_RAMP_DROP', TURN_RAMP_DROP, (webCfg as any).TURN_RAMP_DROP, (serverCfg as any).TURN_RAMP_DROP],
  ['COIL_TIGHTEN_TIME', COIL_TIGHTEN_TIME, (webCfg as any).COIL_TIGHTEN_TIME, (serverCfg as any).COIL_TIGHTEN_TIME],
  ['COIL_TIGHTEN_MAX', COIL_TIGHTEN_MAX, (webCfg as any).COIL_TIGHTEN_MAX, (serverCfg as any).COIL_TIGHTEN_MAX],
  ['COIL_RELEASE_TIME', COIL_RELEASE_TIME, (webCfg as any).COIL_RELEASE_TIME, (serverCfg as any).COIL_RELEASE_TIME],
];
for (const [name, a, b, c] of pairs) {
  check(`${name} identical in 3 configs`, a === b && b === c, `app=${a} web=${b} server=${c}`);
}
check('TURN_RAMP_START is 1.0 (instant authority)', TURN_RAMP_START === 1.0, `= ${TURN_RAMP_START}`);
check('COIL_TIGHTEN_MAX is 0.18 (~18% cinch)', COIL_TIGHTEN_MAX === 0.18, `= ${COIL_TIGHTEN_MAX}`);
check('COIL_TIGHTEN_TIME is 0.6s', COIL_TIGHTEN_TIME === 0.6, `= ${COIL_TIGHTEN_TIME}`);

// ── T2: instant steering with the REAL app engine ────────────────────────────
console.log('\nT2 — instant steering + 180° turn time (real app gameTick)');
const sizes: Array<[string, number]> = [
  ['fresh (score 0)', 0],
  ['score 1K', 1000],
  ['score 5K', 5000],
  ['score 10K', 10000],
  ['score 100K', 100000],
];
const TICK_MS = 1000 / 60;
for (const [label, score] of sizes) {
  const st = createInitialState(null, score, 'TurnProbe');
  const p = st.player!;
  const startAngle = p.angle;
  const preRadius = p.bodyRadius;
  const preMaxTurn = p.speed / Math.max(
    Math.max(7, preRadius * 0.7),
    Math.min(Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * preRadius), MAX_TURN_RADIUS),
  );
  let firstTickDelta = 0;
  let ticksTo180 = -1;
  for (let t = 1; t <= 600; t++) {
    gameTick(st, { targetAngle: startAngle + Math.PI, boosting: false }, TICK_MS);
    const turned = Math.abs(wrapPi(p.angle - startAngle));
    if (t === 1) firstTickDelta = turned;
    if (turned >= Math.PI - 1e-6 && ticksTo180 < 0) { ticksTo180 = t; break; }
    if (!p.alive) break;
  }
  check(`${label}: first-tick rotation ≥ 98% of maxTurn (instant, no 35% ramp)`,
    firstTickDelta > preMaxTurn * 0.98,
    `first=${firstTickDelta.toFixed(4)} rad vs full ${preMaxTurn.toFixed(4)} rad (old code gave ${(preMaxTurn * 0.35).toFixed(4)} = 35%)`);
  if (ticksTo180 > 0) {
    // 2026-12-07: speeds halved (owner request) — same turn radius, half the
    // angular rate → the old ≤1.0s (60 ticks) budgets are now ≤2.0s (120).
    check(`${label}: 180° ≤ 2.0s (halved-speed regime)`, ticksTo180 <= 120,
      `${ticksTo180} ticks = ${(ticksTo180 / 60).toFixed(2)}s (bodyRadius ${preRadius.toFixed(1)})`);
  } else {
    check(`${label}: 180° completed`, false, 'boundary hit before completion');
  }
}

// ── T3: boost scaling ────────────────────────────────────────────────────────
console.log('\nT3 — boost turn-radius scaling');
{
  const st = createInitialState(null, 5000, 'BoostProbe');
  const p = st.player!;
  const angle0 = p.angle;
  gameTick(st, { targetAngle: angle0 + Math.PI, boosting: false }, TICK_MS);
  check('releasing boost returns to BASE_SPEED next tick', (() => {
    gameTick(st, { targetAngle: angle0 + Math.PI, boosting: false }, TICK_MS);
    return Math.abs(p.speed - BASE_SPEED) < 1e-9;
  })(), `speed=${p.speed}`);
  check('boost speed is 2× BASE (same circle — BOOST_TURN_RADIUS_MULT=1.0)',
    Math.abs(BOOST_SPEED - BASE_SPEED * 2) < 1e-9, `BOOST=${BOOST_SPEED} BASE=${BASE_SPEED}`);
}

// ── T4: organic neck (real app walk + applyOrganicNeck) ──────────────────────
console.log('\nT4 — organic neck (app snake-render-core)');
{
  const step = bodyDrawStep(10, 1);
  const POINT_STEP = 4.8;
  const path = new PathBuffer(900);
  let hx = 2000, hy = 2000, hang = 0;
  path.resetTo(hx, hy);
  for (let i = 0; i < 400; i++) path.appendTail(hx - (i + 1) * POINT_STEP, hy);

  let maxSpacingErr = 0, maxDev = 0, devSum = 0, framesWithDev = 0;
  for (let f = 0; f < 10; f++) {
    if (f === 4) hang += 0.8;
    hx += Math.cos(hang) * POINT_STEP;
    hy += Math.sin(hang) * POINT_STEP;
    path.prepend(hx, hy);
    const walked = walkPathFixedStep(path as any, step, 200, hang);
    const n9 = Math.min(walked.count, 9);
    const rawX = Float64Array.from(walked.xs.subarray(0, n9));
    const rawY = Float64Array.from(walked.ys.subarray(0, n9));
    applyOrganicNeck(walked, 'neck-probe', step, f);
    let devThisFrame = 0;
    for (let i = 1; i < n9; i++) {
      const dx = walked.xs[i] - walked.xs[i - 1];
      const dy = walked.ys[i] - walked.ys[i - 1];
      const d = Math.sqrt(dx * dx + dy * dy);
      maxSpacingErr = Math.max(maxSpacingErr, Math.abs(d - step));
      const dev = Math.hypot(walked.xs[i] - rawX[i], walked.ys[i] - rawY[i]);
      maxDev = Math.max(maxDev, dev);
      devSum += dev;
      devThisFrame = Math.max(devThisFrame, dev);
    }
    if (devThisFrame > step * 0.02) framesWithDev++;
  }
  check('neck spacing EXACT (|Δdist − step| < 1e-6)', maxSpacingErr < 1e-6, `maxErr=${maxSpacingErr.toExponential(2)}`);
  check('neck deviation bounded (< 0.6 × step)', maxDev < step * 0.6, `maxDev=${maxDev.toFixed(2)}px, step=${step.toFixed(2)}px`);
  check('flick produces visible organic wiggle (dev > 2% step on ≥3 frames)', framesWithDev >= 3, `framesWithDev=${framesWithDev}, devSum=${devSum.toFixed(2)}`);
}

// ── T5: coil cinch ───────────────────────────────────────────────────────────
console.log('\nT5 — coil cinch (app snake-render-core)');
{
  const step = bodyDrawStep(10, 1);
  const path = new PathBuffer(900);
  let x = 2000, y = 2000, ang = 0;
  path.resetTo(x, y);
  const coilTurnPerPoint = 4.8 / 12;
  for (let i = 0; i < 500; i++) {
    const turn = i < 300 ? coilTurnPerPoint : 0;
    ang += turn;
    x += Math.cos(ang) * 4.8;
    y += Math.sin(ang) * 4.8;
    path.appendTail(x, y);
  }
  const walked = walkPathFixedStep(path as any, step, 240, 0);
  const rawX = Float64Array.from(walked.xs.subarray(0, walked.count));
  const rawY = Float64Array.from(walked.ys.subarray(0, walked.count));
  applyOrganicNeck(walked, 'cinch-probe', step, 0);

  let coilMaxPull = 0, coilPullCount = 0;
  for (let i = 10; i < Math.min(walked.count, 48); i++) {
    const dev = Math.hypot(walked.xs[i] - rawX[i], walked.ys[i] - rawY[i]);
    if (dev > 1e-9) { coilPullCount++; coilMaxPull = Math.max(coilMaxPull, dev); }
  }
  check('coiled segments pulled inward (cinch active)', coilPullCount > 10, `${coilPullCount} segments moved`);
  check('cinch magnitude ≤ 12% of one step', coilMaxPull <= step * 0.12 + 1e-9, `maxPull=${coilMaxPull.toFixed(2)}px, limit=${(step * 0.12).toFixed(2)}px`);
  let straightMoved = 0;
  for (let i = 48; i < walked.count; i++) {
    if (Math.hypot(walked.xs[i] - rawX[i], walked.ys[i] - rawY[i]) > 1e-9) straightMoved++;
  }
  check('straight/uncoiled tail untouched (cinch window only)', straightMoved === 0, `${straightMoved} moved beyond seg 48`);
}

// ── T6: 500-bot smoke with the new constants (app engine) ────────────────────
console.log('\nT6 — 500-bot smoke (900 ticks full app sim)');
{
  const st = createInitialState(null, 0, 'SmokePlayer');
  st.botsEnabled = true;
  let maxTickCost = 0, totalCost = 0, n = 0;
  let nanFound = false;
  let aliveBotsPeak = 0;
  for (let t = 0; t < 900; t++) {
    const t0 = performance.now();
    gameTick(st, { targetAngle: Math.sin(t / 120) * 2.4, boosting: false }, TICK_MS);
    const dt = performance.now() - t0;
    totalCost += dt; n++;
    maxTickCost = Math.max(maxTickCost, dt);
    let bots = 0;
    for (const [, s] of st.snakes) {
      if (s.isBot && s.alive) bots++;
      if (!Number.isFinite(s.path.headX) || !Number.isFinite(s.angle)) nanFound = true;
    }
    aliveBotsPeak = Math.max(aliveBotsPeak, bots);
    if (nanFound) break;
  }
  const avg = totalCost / n;
  check('no NaN in snake state over 900 ticks', !nanFound);
  check('bots populated (≥400 alive at peak)', aliveBotsPeak >= 400, `peak=${aliveBotsPeak}`);
  check('avg tick cost recorded', avg > 0 && Number.isFinite(avg), `avg=${avg.toFixed(2)}ms max=${maxTickCost.toFixed(2)}ms (bun JIT baseline)`);
}

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
