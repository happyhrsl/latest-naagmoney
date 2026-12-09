// ============================================================================
// INVISIBLE-TAIL AUDIT — proves the drawn body == collision hitbox invariant.
// ============================================================================
// Run: bun scripts/invisible-tail-audit.ts
//
// Owner field report (2026-12-02, persistent since launch, ≥10 prior fixes):
//   "with leaderboard bots, even though they passed and tail is far away
//    example 400-500px far, then too I am dying with collision by hitting …
//    when they boost the 600-800px far also cause death after their tail
//    passes … something is causing an invisible tail."
//
// ROOT CAUSE A (this audit): the renderer truncated the drawn body at
//   screenDiag/zoom + 500 world px of arc (P2 walk limit, render-snake-atlas
//   :1073/:1534) while collision.ts (server + offline) walks the FULL
//   cachedBodyLength × SEGMENT_SPACING hitbox. Big snakes on small screens
//   rendered a SHORT tail with an INVISIBLE, fully lethal remainder.
//
// The fix removes the distance limit — the walk is already bounded by
// maxSegs = ceil(visualLen / step) ≈ 120-250 segments (cheap). This script
// replays the EXACT exported walk (walkPathFixedStep) + step/maxSegs math
// against straight paths at real score levels, on real screen sizes:
//
//   OLD (limit)  → invisible lethal tail per scenario (documents the bug)
//   NEW (no limit) → drawn arc == hitbox arc (within one draw step)
//
// Exit code 1 on any failure.
// ============================================================================

import { walkPathFixedStep, bodyDrawStep } from '../src/components/game/render-snake-atlas';
import { computeBodyLength, computeBodyRadius, SEGMENT_SPACING } from '@/lib/snake/config';
import { PathBuffer } from '@/lib/snake/pool';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

/** Straight horizontal path: head at (hx,hy), body behind at −x at 4.8px
 *  spacing (server path density at base speed). Covers ≥ visualLen + slack. */
function makePath(score: number, stepPx = 4.8): { path: PathBuffer; visualLen: number; bodyR: number } {
  const bl = computeBodyLength(score);
  const bodyR = computeBodyRadius(score);
  const visualLen = bl * SEGMENT_SPACING;
  const cap = Math.ceil(visualLen / stepPx) + 60;
  const path = new PathBuffer(cap);
  const hx = 2000, hy = 2000;
  path.resetTo(hx, hy);
  for (let d = stepPx; d <= visualLen + 200; d += stepPx) {
    path.appendTail(hx - d, hy);
  }
  return { path, visualLen, bodyR };
}

/** Arc length of arc the walker actually covered = segments × step. */
function drawnArc(
  path: PathBuffer, step: number, maxSegs: number, angle: number, limit?: number,
): number {
  const w = walkPathFixedStep(path, step, maxSegs, angle, limit);
  return w.count * step;
}

console.log('\n=== INVISIBLE-TAIL AUDIT — drawn body vs collision hitbox ===\n');

// Scenarios: (score, screen w×h css px, viewer zoom)
const screens = [
  { name: 'phone landscape 800×360, small viewer (zoom 2.1)', w: 800, h: 360, zoom: 2.1 },
  { name: 'phone landscape 800×360, mid viewer (zoom 1.2)', w: 800, h: 360, zoom: 1.2 },
  { name: 'desktop 1920×1080, mid viewer (zoom 1.0)', w: 1920, h: 1080, zoom: 1.0 },
];
const scores = [12000, 50000, 100000, 300000];

let sawOldBug = false; // the old code MUST produce a real invisible tail on phone screens
let allFixed = true;

for (const sc of screens) {
  console.log(`— ${sc.name}`);
  for (const score of scores) {
    const { path, visualLen, bodyR } = makePath(score);
    const step = bodyDrawStep(bodyR, sc.zoom);
    const maxSegs = Math.ceil(visualLen / step);
    const vpDiag = Math.sqrt(sc.w * sc.w + sc.h * sc.h) / sc.zoom;
    const oldLimit = vpDiag + 500;

    const oldArc = drawnArc(path, step, maxSegs, 0, oldLimit);
    const newArc = drawnArc(path, step, maxSegs, 0); // fixed: no limit

    const oldInvisible = Math.max(0, visualLen - oldArc);
    const newInvisible = Math.max(0, visualLen - newArc);

    const isPhone = sc.name.startsWith('phone');
    if (isPhone && oldInvisible >= 100) sawOldBug = true;
    if (newInvisible > step * 1.5) allFixed = false;

    console.log(
      `   score ${String(score).padStart(6)}  body ${visualLen.toFixed(0).padStart(4)}px` +
      `  drawn(old) ${oldArc.toFixed(0).padStart(4)}px → invisible ${oldInvisible.toFixed(0).padStart(3)}px` +
      `  |  drawn(new) ${newArc.toFixed(0).padStart(4)}px → invisible ${newInvisible.toFixed(0)}px` +
      `  (segs ${maxSegs}, step ${step.toFixed(1)})`,
    );
  }
}

console.log('');
check('OLD renderer left a ≥100px invisible lethal tail on phone screens (bug reproduced)', sawOldBug);
check('NEW renderer draws the FULL hitbox arc on every screen/score (invisible ≤ 1.5 draw step)', allFixed);

// Sanity: the walk stays cheap without the limit (the P2 comment feared
// "10,000+ path points" — the maxSegs cap keeps it ≈120-250 segments).
{
  const { path, visualLen, bodyR } = makePath(1000000); // 1M-score giant
  const step = bodyDrawStep(bodyR, 1.2);
  const maxSegs = Math.ceil(visualLen / step);
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) walkPathFixedStep(path, step, maxSegs, 0);
  const perWalkUs = (performance.now() - t0) * 1000 / 1000;
  check('walk cost without the limit stays bounded', maxSegs <= 400 && perWalkUs < 500,
    `${maxSegs} segments, ${perWalkUs.toFixed(1)}µs per walk`);
}

console.log(`\n${fail === 0 ? 'ALL CHECKS PASSED' : 'FAILURES PRESENT'}: ${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
