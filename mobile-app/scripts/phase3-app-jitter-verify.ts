// ============================================================================
// PHASE-3 JITTER VERIFICATION — naagmoney-native (app repo)
// ============================================================================
// Run: cd /home/z/naagmoney-native && bun scripts/phase3-app-jitter-verify.ts
//
//   T1  renderPrevAngle saved PRE-turn (app offline engine).
//   T2  Head rotation glides at sub-tick samples (app render core).
//   T3  Zoom smoothing dt-scaled (lib/offline/camera + lib/game/camera).
//   T4  Static checks — ring locked to raw camera, camera dt wiring present.
//   T5  Engine invariant over 900 ticks of the 500-bot app sim.
// ============================================================================

import { createInitialState, gameTick } from '../src/lib/offline/engine';
import { computeRenderAngle } from '../src/lib/game/snake-render-core';
import { updateCameraInterpolated as updateCamOffline, createCamera } from '../src/lib/offline/camera';
import { updateCameraInterpolated as updateCamOnline } from '../src/lib/game/camera';
import { readFileSync } from 'node:fs';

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

console.log('\n=== PHASE-3 JITTER VERIFICATION (app) ===\n');

// ── T1: pre-turn save ────────────────────────────────────────────────────────
console.log('T1 — renderPrevAngle saved PRE-turn (app engine)');
{
  const st = createInitialState(null, 0, 'PrevAngleProbe');
  const p = st.player!;
  const pre = p.angle;
  gameTick(st, { targetAngle: pre + Math.PI, boosting: false }, 1000 / 60);
  check('renderPrevAngle == PRE-turn angle', Math.abs(wrapPi(p.renderPrevAngle - pre)) < 1e-9,
    `pre=${pre.toFixed(4)} saved=${p.renderPrevAngle.toFixed(4)} post=${p.angle.toFixed(4)}`);
  check('angle advanced this tick', Math.abs(wrapPi(p.angle - pre)) > 0.05, `Δ=${wrapPi(p.angle - pre).toFixed(4)} rad`);
  const mid = computeRenderAngle(p as any, 0.5);
  check('interpolation mid-point between saved and current',
    Math.abs(wrapPi(mid - pre)) < Math.abs(wrapPi(p.angle - pre)) && Math.abs(wrapPi(p.angle - mid)) < Math.abs(wrapPi(p.angle - pre)),
    `mid=${mid.toFixed(4)}`);
}

// ── T2: head rotation glides ────────────────────────────────────────────────
console.log('\nT2 — head rotation glides (app render core, no tick-rate snapping)');
{
  const st = createInitialState(null, 5000, 'GlideProbe');
  const p = st.player!;
  let maxStep = 0, repeatedSubTick = 0, prevSample = p.angle;
  const samples: number[] = [];
  for (let t = 0; t < 60; t++) {
    gameTick(st, { targetAngle: p.angle + Math.PI / 2, boosting: false }, 1000 / 60);
    for (const alpha of [0.5, 1.0]) {
      const a = computeRenderAngle(p as any, alpha === 1.0 ? 1 : 0.5);
      samples.push(a);
      maxStep = Math.max(maxStep, Math.abs(wrapPi(a - prevSample)));
      if (Math.abs(wrapPi(a - prevSample)) < 1e-12 && alpha === 0.5 && t > 2) repeatedSubTick++;
      prevSample = a;
    }
  }
  check('max per-sample rotation ≤ half a tick of turning', maxStep <= 0.106 * 0.6, `maxStep=${(maxStep * 180 / Math.PI).toFixed(2)}°`);
  check('no frozen sub-tick samples', repeatedSubTick === 0, `${repeatedSubTick}`);
  let swings = 0;
  for (let i = 2; i < samples.length; i++) {
    const d1 = wrapPi(samples[i] - samples[i - 1]);
    const d2 = wrapPi(samples[i - 1] - samples[i - 2]);
    if (d1 * d2 < 0 && Math.abs(d1) > 1e-6 && Math.abs(d2) > 1e-6) swings++;
  }
  check('rotation monotonic-ish', swings <= 2, `${swings} swings over 120 samples`);
}

// ── T3: zoom smoothing dt-scaled (both app cameras) ──────────────────────────
console.log('\nT3 — zoom smoothing dt-scaled (offline + online camera ports)');
{
  const converge = (updateCam: any, frameMs: number, frames: number): number => {
    const cam = createCamera(0, 0);
    const st = createInitialState(null, 10000, 'ZoomProbe');
    const p = st.player!;
    for (let f = 0; f < frames; f++) updateCam(cam, p, 800, 400, 0.5, undefined, frameMs);
    return cam.zoom;
  };
  for (const [label, fn] of [['offline', updateCamOffline], ['online', updateCamOnline]] as const) {
    const target = (() => {
      const cam = createCamera(0, 0);
      const st = createInitialState(null, 10000, 'ZoomTarget');
      const p = st.player!;
      for (let f = 0; f < 4000; f++) fn(cam, p, 800, 400, 0.5, undefined, 16.7);
      return cam.zoom;
    })();
    const z60 = converge(fn, 16.7, 45);
    const z120 = converge(fn, 8.3, 90);
    check(`${label}: 60/120Hz converge to the same zoom in the same wall time`,
      Math.abs(z60 - z120) < Math.abs(target - z60) * 0.2, `z60=${z60.toFixed(4)} z120=${z120.toFixed(4)}`);
    check(`${label}: no instant snap`, (() => {
      const cam = createCamera(0, 0);
      const st = createInitialState(null, 10000, 'ZoomSnap');
      const p = st.player!;
      const z0 = cam.zoom;
      fn(cam, p, 800, 400, 0.5, undefined, 16.7);
      const moved = Math.abs(cam.zoom - z0) / Math.abs(target - z0);
      return moved > 0.0005 && moved < 0.63;
    })());
    check(`${label}: no 0.001 quantize steps`, (() => {
      const cam = createCamera(0, 0);
      const st = createInitialState(null, 10000, 'ZoomQuant');
      const p = st.player!;
      let nonGrid = 0;
      for (let f = 0; f < 60; f++) {
        fn(cam, p, 800, 400, 0.5, undefined, 16.7);
        if (Math.abs(cam.zoom * 1000 - Math.round(cam.zoom * 1000)) > 1e-9) nonGrid++;
      }
      return nonGrid >= 50;
    })());
  }
}

// ── T4: static checks ────────────────────────────────────────────────────────
console.log('\nT4 — static source checks (app)');
{
  const bt = readFileSync(new URL('../src/lib/game/background-themes.ts', import.meta.url), 'utf8');
  check('boundary ring locked to raw camera (B_LERP = 1.0)', /const B_LERP = 1\.0;/.test(bt));
  const ugl = readFileSync(new URL('../src/game/useGameLoop.ts', import.meta.url), 'utf8');
  check('online camera receives real frame delta', /lastCamFrameRef/.test(ugl));
  const ogs = readFileSync(new URL('../src/game/OfflineGameScreen.tsx', import.meta.url), 'utf8');
  check('offline camera receives real frame delta (elapsed)', /undefined,\s*\n\s*elapsed,/.test(ogs));
  const eng = readFileSync(new URL('../src/lib/offline/engine.ts', import.meta.url), 'utf8');
  check('engine saves renderPrevAngle pre-turn', /snake\.renderPrevAngle = snake\.angle;\s*\n\s*const clampedTurn/.test(eng));
  const rc = readFileSync(new URL('../src/lib/game/snake-render-core.ts', import.meta.url), 'utf8');
  check('head facing switched to lerped angle (no path-chord probe in facing)', /const pathFacing = renderAngle;/.test(rc));
}

// ── T5: engine invariant ─────────────────────────────────────────────────────
console.log('\nT5 — engine invariant (renderPrevAngle trails angle by ≤1 tick)');
{
  const st = createInitialState(null, 0, 'InvProbe');
  st.botsEnabled = true;
  let violations = 0, turning = 0;
  for (let t = 0; t < 900; t++) {
    gameTick(st, { targetAngle: Math.sin(t / 60) * 2.2, boosting: false }, 1000 / 60);
    for (const [, s] of st.snakes) {
      if (!s.alive) continue;
      const d = Math.abs(wrapPi(s.angle - s.renderPrevAngle));
      if (d > 0.001) {
        turning++;
        if (d > 0.3) violations++;
      }
    }
  }
  check('renderPrevAngle trails by ≤1 tick everywhere', violations === 0, `${violations} violations over 900 ticks (${turning} turning samples)`);
}

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
