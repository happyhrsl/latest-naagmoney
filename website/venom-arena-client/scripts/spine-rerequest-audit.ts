// ============================================================================
// SPINE RE-REQUEST AUDIT — proves the "invisible stub body" repair loop.
// ============================================================================
// Run: bun scripts/spine-rerequest-audit.ts
//
// ROOT CAUSE B (2026-12-02): the server attaches the first-sight trail spine
// ONCE per snake per sighting (spineSent stamp). The first-sight snapshot
// can be dropped server-side (WS backpressure / worker saturation —
// WSPlayerConnection.send drops at >64KB buffered). When that happens the
// client NEVER gets the spine: the rendered body starts as a 120px stub and
// grows at real speed while the server hitbox is FULL length — up to 5-15s
// of invisible lethal body for a big snake, EVERY sighting where the first
// snapshot was dropped.
//
// Fix: RemoteSnakeManager flags spine-less snakes, queues re-requests
// (throttled 2s, max 5/sighting), the game screen sends OP_SPINE_REQ, and
// the server clears the stamp so the next snapshot re-embeds the REAL trail.
//
// This audit drives the REAL RemoteSnakeManager through that exact cycle:
//   1. big snake sighted WITHOUT spine  → body stays a stub, request queued
//   2. throttle respected               → no duplicate requests inside 2s
//   3. snapshot arrives WITH spine      → path re-seeded from the REAL trail
//                                         (requesting stops, body == hitbox)
// Exit code 1 on any failure.
// ============================================================================

import { RemoteSnakeManager } from '@/lib/remote-snake-manager';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const TICK = 1000;

function snap(opts: {
  tick: number; hx: number; hy: number; bl: number; br: number;
  sp?: number[];
}): any {
  return {
    tick: opts.tick,
    snakes: [{
      id: 'bot-big', name: 'BigBot', color: '#fff', sc: '#fff',
      ib: true, ip: false, si: 'skin-default', ra: 'common',
      bl: opts.bl, br: opts.br, score: Math.round(opts.bl * 60),
      cc: 0, bo: false, ss: 0, hx: opts.hx, hy: opts.hy, angle: Math.PI,
      sp: opts.sp,
    }],
    foods: [], minimapDots: [], leaderboard: { score: [], chips: [] },
    totalAlive: 1, selfRankScore: 0, selfRankChips: 0,
    playerScore: 0, playerKills: 0, tick_server_time: TICK * opts.tick,
  };
}

const bl = 220;            // ~220 segments × 8 = 1760px body (100K-score class)
(async () => {
const mgr = new RemoteSnakeManager(2000);

// 1. Sighted with NO spine (the dropped first-sight snapshot)
let queued = 0;
let t = 0;
for (t = 1; t <= 60; t++) {           // 60 snapshots ≈ 3s of server ticks
  mgr.updateSnapshot(snap({ tick: t, hx: 1000 + t * 4.8, hy: 1000, bl, br: 11.6 }));
}
const drained1 = mgr.consumeSpineRequests();
queued = drained1.length;
check('spine-less sighting queues a re-request', queued === 1, `queued=${queued}`);

const drained2 = mgr.consumeSpineRequests();
check('requests drain once (no queue leak)', drained2.length === 0);

// 2. Throttle: snapshots again over the next ~1.5s of ticks — max 1 req / 2s
for (; t <= 90; t++) {
  mgr.updateSnapshot(snap({ tick: t, hx: 1000 + t * 4.8, hy: 1000, bl, br: 11.6 }));
}
const drained3 = mgr.consumeSpineRequests();
check('re-requests are throttled to one per 2s', drained3.length === 0,
  `extra requests in the 1.5s window: ${drained3.length}`);

// 3. Retry arrives after the 2s window — then the server re-attaches the
//    spine and the body must become the REAL trail (requesting stops).
//    The throttle runs on the REAL clock (performance.now), so wait it out.
for (; t <= 120; t++) {
  mgr.updateSnapshot(snap({ tick: t, hx: 1000 + t * 4.8, hy: 1000, bl, br: 11.6 }));
}
await new Promise((r) => setTimeout(r, 2100));
// Snapshots keep flowing while we wait (server keeps ticking)
for (; t <= 126; t++) {
  mgr.updateSnapshot(snap({ tick: t, hx: 1000 + t * 4.8, hy: 1000, bl, br: 11.6 }));
}
const retries = mgr.consumeSpineRequests();
check('a retry is queued after the throttle window', retries.length === 1,
  `retries=${retries.length}`);

// The server's reply: same snapshot stream but now WITH the real trail spine
// (head → tail, 40-point coarse spine covering the full 1760px body).
const spinePts: number[] = [];
const headX = 1000 + 120 * 4.8;
for (let i = 0; i < 40; i++) {
  spinePts.push(Math.round(headX - i * 45), Math.round(1000)); // 45px steps × 40 ≈ 1760px
}
mgr.updateSnapshot(snap({ tick: t + 1, hx: headX + 4.8, hy: 1000, bl, br: 11.6, sp: spinePts }));

const adapter = mgr.buildSnakeAdapter('bot-big');
check('spine reply re-seeds the path (adapter exists)', adapter !== null);
if (adapter) {
  // Walk the adapter path: covered arc must be ≈ full visualLen now.
  let arc = 0;
  let px = adapter.path.getX(0), py = adapter.path.getY(0);
  for (let i = 1; i < adapter.path.length; i++) {
    const nx = adapter.path.getX(i), ny = adapter.path.getY(i);
    arc += Math.hypot(nx - px, ny - py);
    px = nx; py = ny;
  }
  const visualLen = bl * 8;
  check('repaired body covers ≈ the FULL hitbox length', Math.abs(arc - visualLen) < 90,
    `body arc ${arc.toFixed(0)}px vs hitbox ${visualLen}px`);
}

const drained4 = mgr.consumeSpineRequests();
check('no further requests after repair', drained4.length === 0);

console.log(`\n${fail === 0 ? 'ALL CHECKS PASSED' : 'FAILURES PRESENT'}: ${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
})();
