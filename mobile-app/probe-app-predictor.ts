// ============================================================================
// APP SelfPredictor VERIFICATION — mirrors the web probe battery.
// Validates the app port (src/lib/game/self-predictor.ts) against the exact
// server replica: instant steering + bounded gap + no limit cycles.
// Run: bun probe-app-predictor.ts
// ============================================================================

import { SelfPredictor } from './src/lib/game/self-predictor';
import { BASE_SPEED as BASE_60, BOOST_SPEED as BOOST_60 } from './src/lib/game/config';

const TICK_RATE = 20;
const SPEED_SCALE = 60 / TICK_RATE;
const BASE_20 = BASE_60 * SPEED_SCALE;
const BOOST_20 = BOOST_60 * SPEED_SCALE;

const TURN_RAMP_TIME = 0.3, TURN_RAMP_START = 1.0, TURN_RAMP_DROP = 0.12;
const COIL_TIGHTEN_TIME = 0.6, COIL_TIGHTEN_MAX = 0.18, COIL_RELEASE_TIME = 0.5;
const TURN_RAMP_DEADZONE_RAD = 0.05, COIL_HOLD_DEADZONE_RAD = 0.6;
// SERVER-authoritative values (the app predictor must mirror these):
const MIN_TURN_RADIUS_BASE = 10, MIN_TURN_RADIUS_PER_BODY_RADIUS = 1.2, MAX_TURN_RADIUS = 60;
const BOOST_TURN_RADIUS_MULT = 1.0;

function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

interface ServerSnake { x: number; y: number; angle: number; turnRamp: number; coilHold: number; bodyRadius: number; }

function serverTick(s: ServerSnake, targetAngle: number, wantBoost: boolean): void {
  let diff = wrap(targetAngle - s.angle);
  const currentSpeed = wantBoost ? BOOST_20 : BASE_20;
  const absoluteMinRadius = Math.max(7, s.bodyRadius * 0.7);
  const minTurnRadius = Math.min(
    Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * s.bodyRadius),
    MAX_TURN_RADIUS,
  );
  const effMinRadius = Math.max(absoluteMinRadius, minTurnRadius);
  const dt = 1 / TICK_RATE;
  const absDiff = Math.abs(diff);
  s.turnRamp = absDiff > TURN_RAMP_DEADZONE_RAD
    ? Math.min(1, s.turnRamp + dt / TURN_RAMP_TIME)
    : Math.max(0, s.turnRamp - dt / TURN_RAMP_DROP);
  s.coilHold = absDiff > COIL_HOLD_DEADZONE_RAD
    ? Math.min(1, s.coilHold + dt / COIL_TIGHTEN_TIME)
    : Math.max(0, s.coilHold - dt / COIL_RELEASE_TIME);
  const coilRadius = effMinRadius + (absoluteMinRadius - effMinRadius) * (s.coilHold * COIL_TIGHTEN_MAX);
  const speedRadiusMult = wantBoost ? BOOST_TURN_RADIUS_MULT : 1.0;
  const maxTurn = currentSpeed / (coilRadius * speedRadiusMult);
  const clampedTurn = Math.max(-maxTurn, Math.min(maxTurn, diff));
  s.angle += clampedTurn;
  if (s.angle > Math.PI) s.angle -= 2 * Math.PI;
  else if (s.angle < -Math.PI) s.angle += 2 * Math.PI;
  s.x += Math.cos(s.angle) * currentSpeed;
  s.y += Math.sin(s.angle) * currentSpeed;
}

function run(name: string, durationMs: number, rttMs: number, jitterMs: number, inputAt: (t: number) => { angle: number; boost: boolean }, frameMs = 1000 / 60, snapLoss = 0): { pass: boolean; detail: string } {
  const FRAME = frameMs;
  const TICK = 1000 / TICK_RATE;
  let rngState = 24680;
  const rng = () => { rngState = (rngState * 1103515245 + 12345) % 2147483648; return rngState / 2147483648; };

  const server: ServerSnake = { x: 0, y: 0, angle: 0, turnRamp: 0, coilHold: 0, bodyRadius: 10 };
  const predictor = new SelfPredictor();

  interface InputMsg { t: number; angle: number; boost: boolean; }
  const inputQueue: InputMsg[] = [];
  interface SnapMsg { t: number; x: number; y: number; a: number; }
  const snapQueue: SnapMsg[] = [];

  const errs: number[] = [];
  let inputStepAt = -1;
  let prevInp = 0;
  let firstAnchor = false;
  let latencyMs = -1;
  let resets0 = -1;

  let frame = 0;
  for (let tMs = 0; tMs <= durationMs; frame++, tMs = Math.round(frame * FRAME)) {
    const inp = inputAt(tMs);
    if (inputStepAt < 0 && Math.abs(wrap(inp.angle - prevInp)) > 0.4) inputStepAt = tMs;
    prevInp = inp.angle;

    predictor.step(tMs, inp.angle, inp.boost, FRAME);

    while (snapQueue.length > 0 && snapQueue[0].t <= tMs) {
      const s = snapQueue.shift()!;
      if (!firstAnchor) {
        firstAnchor = true;
        predictor.reset(s.x, s.y, s.a, 5, server.bodyRadius, 100, null);
      } else {
        predictor.onServerAnchor(s.x, s.y, s.a, 5, server.bodyRadius, 100, null);
      }
    }
    if (firstAnchor && resets0 < 0) resets0 = predictor.resetCount;
    if (latencyMs < 0 && inputStepAt >= 0 && tMs > inputStepAt && Math.abs(wrap(predictor.angle)) >= 0.02) {
      latencyMs = tMs - inputStepAt;
    }
    errs.push(Math.hypot(predictor.x - server.x, predictor.y - server.y));

    const jUp = (rng() * 2 - 1) * jitterMs;
    inputQueue.push({ t: tMs + rttMs / 2 + jUp, angle: inp.angle, boost: inp.boost });

    const tickNow = Math.floor(tMs / TICK);
    const tickPrev = Math.floor((tMs - FRAME) / TICK);
    for (let tk = tickPrev + 1; tk <= tickNow; tk++) {
      const serverNow = tk * TICK;
      let latest: InputMsg | null = null;
      for (const m of inputQueue) if (m.t <= serverNow && (!latest || m.t > latest.t)) latest = m;
      serverTick(server, latest ? latest.angle : 0, latest ? latest.boost : false);
      const jDn = (rng() * 2 - 1) * jitterMs;
      if (rng() >= snapLoss) {
        snapQueue.push({ t: serverNow + rttMs / 2 + jDn, x: server.x, y: server.y, a: server.angle });
      }
    }
  }

  const steady = errs.slice(Math.floor(errs.length * 0.5));
  const steadyMax = Math.max(...steady);
  const resets = predictor.resetCount - Math.max(resets0, 0);
  const latencyOk = inputStepAt < 0 || (latencyMs >= 0 && latencyMs <= FRAME + 1);
  const pass = steadyMax < 22 && resets <= 6 && latencyOk;
  const detail = `latency ${latencyMs}ms steady-max ${steadyMax.toFixed(1)}px resets ${resets}`;
  return { pass, detail };
}

const OMEGA = 1.2;
const cases: { name: string; r: { pass: boolean; detail: string } }[] = [];
cases.push({ name: 'A1 STRAIGHT+90TURN rtt=80', r: run('A1', 5000, 80, 0, (t) => ({ angle: t < 1800 ? 0 : Math.PI / 2, boost: false })) });
cases.push({ name: 'A2 CIRCLE rtt=80', r: run('A2', 5000, 80, 0, (t) => ({ angle: t < 1500 ? 0 : (t - 1500) * 0.001 * OMEGA, boost: false })) });
cases.push({ name: 'A3 BOOST CIRCLE rtt=80', r: run('A3', 5000, 80, 0, (t) => ({ angle: t < 1500 ? 0 : (t - 1500) * 0.001 * OMEGA, boost: t >= 1500 })) });
cases.push({ name: 'A4 JITTER ±40ms rtt=80', r: run('A4', 5000, 80, 40, (t) => ({ angle: t < 1800 ? 0 : Math.PI / 2, boost: false })) });
cases.push({ name: 'A5 HIGH RTT 200ms', r: run('A5', 5000, 200, 0, (t) => ({ angle: t < 1800 ? 0 : Math.PI / 2, boost: false })) });
cases.push({ name: 'A6 SNAP LOSS 35% rtt=80', r: run('A6', 6000, 80, 10, (t) => ({ angle: t < 2000 ? 0 : (t - 2000) * 0.001 * OMEGA, boost: false }), 1000 / 60, 0.35) });
cases.push({ name: 'A7 30FPS rtt=80', r: run('A7', 5000, 80, 0, (t) => ({ angle: t < 1800 ? 0 : Math.PI / 2, boost: false }), 1000 / 30) });

console.log('\n════════ APP PREDICTOR VERIFICATION ════════');
let failed = 0;
for (const c of cases) {
  console.log(`${c.r.pass ? 'PASS' : 'FAIL'}  ${c.name}  (${c.r.detail})`);
  if (!c.r.pass) failed++;
}
console.log(failed === 0 ? '\nALL APP PREDICTOR ASSERTIONS PASSED\n' : `\n${failed} APP SCENARIOS FAILED\n`);
process.exit(failed === 0 ? 0 : 1);
