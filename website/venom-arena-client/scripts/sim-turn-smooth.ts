// ============================================================================
// sim-turn-smooth.ts — SMOOTH-TURN verification harness (read-only vs prod code)
// ============================================================================
// Feeds synthetic 20Hz head snapshots through the REAL RemoteSnakeManager
// (the exact code the online client runs) and measures the three symptoms of
// the online turn/coil stutter:
//   1. STUCK FRAMES  — render frames where the rendered head freezes while the
//      server head keeps moving (the "stuck for a micro second" feel).
//   2. CORNER SHARPNESS — direction change between consecutive written path
//      points (~1.6px apart). The head sprite is rotated by the last-5px path
//      direction, so sharp corners = visible head snapping during turns.
//   3. FRAME JUMPS — largest single-frame head movement (burst motion).
// plus the rendered-vs-server-truth position error (fairness guard).
//
// Usage: bun scripts/sim-turn-smooth.ts <scenario> [seed]
// Scenarios: coil | coil-jitter | coil-harsh | straight-harsh | boost-coil |
//            coil-30fps | coil-120fps | all
// ============================================================================

import { RemoteSnakeManager } from '@/lib/remote-snake-manager';

// ── Virtual clock (the manager reads performance.now() everywhere) ──────────
let simNow = 0;
(globalThis as any).performance = { now: () => simNow };

// ── Constants mirroring the server (venom-arena-server TICK_RATE=20) ────────
const TICK_MS = 50;
const SPEED_SCALE = 3; // server: 60 / TICK_RATE
const BASE_SPEED = 1.6 * SPEED_SCALE; // 4.8 px per tick
const BOOST_SPEED = 3.2 * SPEED_SCALE; // 9.6 px per tick
const MIN_TURN_RADIUS = 10; // config MIN_TURN_RADIUS_BASE

// Seeded RNG so runs are reproducible
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface TickState { x: number; y: number; a: number; }

// Server movement model — identical to venom-arena-server moveSnake:
// heading += clamped turn, then head += dir * speed. One entry per tick.
function simulateServer(boost: boolean, turnPerTick: number, ticks: number, seedAngle: number): TickState[] {
  const v = boost ? BOOST_SPEED : BASE_SPEED;
  const out: TickState[] = [];
  let x = 0, y = -2000, a = seedAngle;
  for (let i = 0; i < ticks; i++) {
    a += turnPerTick;
    if (a > Math.PI) a -= 2 * Math.PI;
    else if (a < -Math.PI) a += 2 * Math.PI;
    x += Math.cos(a) * v;
    y += Math.sin(a) * v;
    out.push({ x, y, a });
  }
  return out;
}

interface SimResult {
  scenario: string;
  seed: number;
  frames: number;
  stuckFrames: number;
  stuckPct: number;
  maxJumpPx: number;
  maxCornerDeg: number;
  p95CornerDeg: number;
  errMeanPx: number;
  errMaxPx: number;
}

function runScenario(name: string, opts: {
  boost: boolean; turnPerTick: number; ticks: number;
  jitter: number; outlierEvery: number; outlierMax: number;
  frameMs: number; seed: number;
}): SimResult {
  const rng = mulberry32(opts.seed);
  const truth = simulateServer(opts.boost, opts.turnPerTick, opts.ticks, Math.PI / 2);

  // Snapshot delivery times: tick T simulated at server time T*TICK_MS,
  // arrives at T*TICK_MS + jitter; occasional big outlier (network hiccup).
  // Scenario "real": replays the arrival timeline RECORDED from the live
  // server (record-snap-gaps.ts) — genuine network cadence, not synthetic.
  const realArrivals: number[] | null =
    (opts as any).realTimeline ?? null;
  const arrivals: number[] = [];
  if (realArrivals) {
    for (let t = 0; t < opts.ticks; t++) {
      arrivals.push(t < realArrivals.length ? realArrivals[t] : t * TICK_MS);
    }
  } else {
    for (let t = 0; t < opts.ticks; t++) {
      let d = rng() * 2 * opts.jitter - opts.jitter;
      if (opts.outlierEvery > 0 && t > 0 && t % opts.outlierEvery === 0) {
        d += 40 + rng() * opts.outlierMax;
      }
      arrivals.push(t * TICK_MS + Math.max(0, d));
    }
  }

  const mgr = new RemoteSnakeManager(6000);
  mgr.setSelfSnakeId('me');

  const frames: { t: number; hx: number; hy: number }[] = [];
  const frameMs = opts.frameMs;
  // End the sim shortly after the LAST snapshot — a long dead window with no
  // data would pollute the stuck/error metrics with artificial freezes.
  const lastArrival = arrivals[opts.ticks - 1];
  const totalMs = lastArrival + 80;

  let nextTick = 0;
  let prevHx: number | null = null;
  let prevHy: number | null = null;
  let stuckFrames = 0;
  let maxJump = 0;
  let stuckWindowPx = (BASE_SPEED * frameMs) / TICK_MS * 0.5; // half a frame of true motion

  for (let f = 1; simNow < totalMs; f++) {
    simNow += frameMs;
    // deliver every snapshot scheduled before this frame
    while (nextTick < opts.ticks && arrivals[nextTick] <= simNow) {
      const s = truth[nextTick];
      mgr.updateSnapshot({
        tick: nextTick + 1,
        boundaryRadius: 6000,
        playerScore: 1000,
        playerKills: 0,
        playerCarriedChips: 0,
        snakes: [{
          id: 'me', name: 'P', color: '#88ff88', sc: '#ffffff',
          ib: false, ip: true, si: 'skin-default', ra: 'common',
          bl: 93, br: 1.2, score: 1000, cc: 0, bo: opts.boost,
          hx: s.x, hy: s.y, angle: s.a, ss: 0,
        }],
        foods: [],
        stars: [],
      } as any);
      nextTick++;
    }
    const a = mgr.buildSnakeAdapter('me');
    if (!a) continue;
    const hx = a.prevHeadX, hy = a.prevHeadY;
    if (prevHx !== null && simNow > 500) { // skip warmup (synthetic tail seed)
      const step = Math.hypot(hx - prevHx, hy - prevHy);
      if (step > maxJump) maxJump = step;
      // STUCK: rendered head basically frozen while server moved ≥ 0.8px
      const trueStep = (BASE_SPEED * frameMs) / TICK_MS;
      if (step < 0.05 && trueStep > 0.8) stuckFrames++;
    }
    prevHx = hx; prevHy = hy;
    frames.push({ t: simNow, hx, hy });
  }
  simNow = 0;

  // Position error vs server truth. Snapshot interpolation inherently renders
  // ~1 snapshot interval (50ms) behind server wall-clock (true for the OLD
  // code too), so compare against the truth DELAYED by TICK_MS — the metric
  // then measures real rendering error (jitter/freeze), not the fixed delay.
  let errSum = 0, errMax = 0, errN = 0;
  for (const f of frames) {
    if (f.t < 500 || f.t > lastArrival) continue;
    const tf = (f.t - TICK_MS) / TICK_MS;
    const i = Math.min(Math.max(Math.floor(tf), 0), opts.ticks - 2);
    const frac = Math.min(Math.max(tf - i, 0), 1);
    const s0 = truth[i], s1 = truth[i + 1];
    const tx = s0.x + (s1.x - s0.x) * frac;
    const ty = s0.y + (s1.y - s0.y) * frac;
    const e = Math.hypot(f.hx - tx, f.hy - ty);
    errSum += e; errN++;
    if (e > errMax) errMax = e;
  }

  // Corner sharpness: direction change between consecutive path points in the
  // head region (first 120 points — fresh per-frame prepends, past the seed
  // stub which sits at the tail).
  const ad = mgr.buildSnakeAdapter('me')!;
  const corners: { i: number; ang: number; d: number }[] = [];
  let px = ad.path.headX, py = ad.path.headY;
  let pdx = 0, pdy = 0, havePrev = false, pidx = 0;
  for (let i = 0; i < Math.min(ad.path.length, 120); i++) {
    const qx = ad.path.getX(i), qy = ad.path.getY(i);
    const dx = qx - px, dy = qy - py;
    const d = Math.hypot(dx, dy);
    if (d > 0.001) {
      if (havePrev) {
        const dot = (pdx * dx + pdy * dy) / (Math.hypot(pdx, pdy) * d);
        const ang = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
        corners.push({ i: pidx, ang, d });
      }
      pdx = dx; pdy = dy; havePrev = true; pidx = i;
    }
    px = qx; py = qy;
  }
  corners.sort((x, y) => x.ang - y.ang);
  const maxCorner = corners.length ? corners[corners.length - 1].ang : 0;
  const p95 = corners.length ? corners[Math.floor(corners.length * 0.95)].ang : 0;
  if (maxCorner > 60) {
    console.log(`  [debug] ${name}: worst corners:`,
      corners.slice(-4).map((c) => `idx${c.i} ${c.ang.toFixed(0)}deg d=${c.d.toFixed(2)}`).join(' | '));
  }

  return {
    scenario: name,
    seed: opts.seed,
    frames: frames.length,
    stuckFrames,
    stuckPct: (stuckFrames / Math.max(1, frames.length)) * 100,
    maxJumpPx: maxJump,
    maxCornerDeg: maxCorner,
    p95CornerDeg: p95,
    errMeanPx: errN ? errSum / errN : 0,
    errMaxPx: errMax,
  };
}

const COIL_TURN = BASE_SPEED / MIN_TURN_RADIUS; // 0.48 rad/tick — tightest coil
const BOOST_COIL_TURN = BOOST_SPEED / (MIN_TURN_RADIUS * 1.35); // boost radius mult

function main() {
  const which = process.argv[2] ?? 'all';
  const seed = process.argv[3] ? parseInt(process.argv[3], 10) : 7;
  // "real" scenario: replay the arrival timeline recorded from the LIVE game
  // server (scripts/record-snap-gaps.ts → /tmp/snap-gaps.json). Skips silently
  // (with a note) when no recording exists.
  let realTimeline: number[] | null = null;
  try {
    const raw = require('fs').readFileSync('/tmp/snap-gaps.json', 'utf8');
    realTimeline = JSON.parse(raw).arrivals;
  } catch { realTimeline = null; }
  const defs: Record<string, any> = {
    'coil': { boost: false, turnPerTick: COIL_TURN, ticks: 400, jitter: 0, outlierEvery: 0, outlierMax: 0, frameMs: 16.667 },
    'coil-jitter': { boost: false, turnPerTick: COIL_TURN, ticks: 400, jitter: 12, outlierEvery: 0, outlierMax: 0, frameMs: 16.667 },
    'coil-harsh': { boost: false, turnPerTick: COIL_TURN, ticks: 400, jitter: 25, outlierEvery: 37, outlierMax: 60, frameMs: 16.667 },
    'straight-harsh': { boost: false, turnPerTick: 0, ticks: 400, jitter: 25, outlierEvery: 37, outlierMax: 60, frameMs: 16.667 },
    'boost-coil': { boost: true, turnPerTick: BOOST_COIL_TURN, ticks: 400, jitter: 12, outlierEvery: 0, outlierMax: 0, frameMs: 16.667 },
    'coil-30fps': { boost: false, turnPerTick: COIL_TURN, ticks: 400, jitter: 12, outlierEvery: 0, outlierMax: 0, frameMs: 33.333 },
    'coil-120fps': { boost: false, turnPerTick: COIL_TURN, ticks: 400, jitter: 12, outlierEvery: 0, outlierMax: 0, frameMs: 8.333 },
    'real-coil': { boost: false, turnPerTick: COIL_TURN, ticks: Math.min(realTimeline ? realTimeline.length : 400, 1500), jitter: 0, outlierEvery: 0, outlierMax: 0, frameMs: 16.667, realTimeline },
    'real-straight': { boost: false, turnPerTick: 0, ticks: Math.min(realTimeline ? realTimeline.length : 400, 1500), jitter: 0, outlierEvery: 0, outlierMax: 0, frameMs: 16.667, realTimeline },
  };
  const list = which === 'all'
    ? Object.keys(defs).filter((k) => !k.startsWith('real-') || realTimeline)
    : [which];
  console.log('== SMOOTH-TURN SIM (real RemoteSnakeManager code) ==');
  if (realTimeline) console.log(`[real] replaying ${realTimeline.length} recorded snapshot arrivals from /tmp/snap-gaps.json`);
  console.log('scenario,seed,frames,stuckFrames,stuckPct,maxJumpPx,maxCornerDeg,p95CornerDeg,errMeanPx,errMaxPx');
  for (const key of list) {
    const r = runScenario(key, { ...defs[key], seed });
    console.log(`${r.scenario},${r.seed},${r.frames},${r.stuckFrames},${r.stuckPct.toFixed(1)},${r.maxJumpPx.toFixed(2)},${r.maxCornerDeg.toFixed(1)},${r.p95CornerDeg.toFixed(1)},${r.errMeanPx.toFixed(2)},${r.errMaxPx.toFixed(2)}`);
  }
}

main();
