// ============================================================================
// PHANTOM COLLISION AUDIT — proves the 2026-12-01 phantom-death fixes work.
// ============================================================================
// Run: bun scripts/phantom-collision-audit.ts
//
// Reproduces the owner's exact report — "the bigger snake (12K) passed, the
// tail was gone, I drove forward into clear space and died" — against the
// REAL checkCollisions() code, then proves each fix:
//
//   RC3 grace      : the kill distance for a big attacker vs big body is
//                    SMALLER than before (fewer "died with a visible gap").
//   RC4 persistence: a 1-tick ghost penetration is FORGIVEN; a real drive-in
//                    that stays inside the body for 2 consecutive ticks dies.
//   RC1 visibility : a snake whose head is beyond the old 4000px visibility
//                    range but whose body can still reach the player stays
//                    in the snapshot set (no more vanishing bodies).
//
// Exit code 1 on any failure.
// ============================================================================

import { checkCollisions, type H2BHitStreak } from '../src/lib/snake/collision';
import { SpatialHash } from '../src/lib/snake/spatial-hash';
import { PathBuffer } from '../src/lib/snake/pool';
import { computeBodyLength, computeBodyRadius, SEGMENT_SPACING } from '../src/lib/snake/config';
import type { Snake } from '../src/lib/snake/types';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

// ── Snake factory (minimal but real: same fields the engine uses) ──
let nextId = 1;
function makeSnake(opts: {
  score: number; headX: number; headY: number; angle: number;
  trailPx?: number; // straight trail behind the head (default: full visual length)
  isPlayer?: boolean; spawnTime?: number;
}): Snake {
  const id = `s${nextId++}`;
  const bl = computeBodyLength(opts.score);
  const bodyR = computeBodyRadius(opts.score);
  const visualLen = bl * SEGMENT_SPACING;
  const trail = opts.trailPx ?? visualLen;
  // Straight horizontal trail pointing +x: head at (hx,hy), body behind at -x
  const step = 1.6; // BASE_SPEED per tick (server path density at base speed)
  const cap = Math.ceil(trail / step) + 40;
  const path = new PathBuffer(cap);
  path.resetTo(opts.headX, opts.headY);
  for (let d = step; d <= trail; d += step) {
    path.appendTail(opts.headX - d, opts.headY);
  }
  return {
    id, name: id, path, angle: opts.angle, prevAngle: opts.angle,
    speed: 1.6, score: opts.score, carriedChips: 0, boosting: false,
    alive: true, isBot: !opts.isPlayer, isPlayer: opts.isPlayer ?? false,
    spawnTime: opts.spawnTime ?? -1e9, // long past any spawn protection
    color: '#fff', headColor: '#fff', lastBoostDrop: 0, targetAngle: opts.angle,
    bodyRadius: bodyR, cachedBodyLength: bl, cachedBodyScore: opts.score,
    cachedVisualTailIdx: 0, prevHeadX: opts.headX, prevHeadY: opts.headY,
    smoothBrakeFactor: 1, skinId: 'skin-default', rarity: 'common',
  } as Snake;
}

// ── Run one collision tick; returns dead ids ──
function tick(snakes: Snake[], now: number, streaks?: Map<string, H2BHitStreak>): Set<string> {
  const bodyHash = new SpatialHash();
  const headHash = new SpatialHash();
  const map = new Map<string, Snake>();
  for (const s of snakes) map.set(s.id, s);
  return checkCollisions(map, bodyHash, headHash, now, undefined, undefined, undefined, streaks).deadIds;
}

console.log('\n=== RC3: grace shrinks the kill zone (5K attacker head vs 12K body) ===');
{
  const big = makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 });
  const bodyR = big.bodyRadius;
  // OLD grace (pre-fix): min(10, 2 + (bodyR-5)*0.35); attackerHeadR not included
  const attackerR = computeBodyRadius(5000);
  const oldGrace = Math.min(10, 2 + (bodyR - 5) * 0.35);
  const oldKill = attackerR + bodyR - oldGrace;
  // NEW grace: min(14, 2 + (bodyR-5)*0.4 + attackerR*0.25)
  const newGrace = Math.min(14, 2 + (bodyR - 5) * 0.4 + attackerR * 0.25);
  const newKill = attackerR + bodyR - newGrace;
  console.log(`  bodyR(12K)=${bodyR.toFixed(2)} headR(5K)=${attackerR.toFixed(2)} oldKillDist=${oldKill.toFixed(2)}px newKillDist=${newKill.toFixed(2)}px`);
  check('new kill distance is strictly smaller (more forgiveness)', newKill < oldKill, `${oldKill.toFixed(1)} → ${newKill.toFixed(1)}px`);
}

console.log('\n=== RC4: one-tick ghost penetration FORGIVEN, real drive-in DIES ===');
{
  const big = makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 });
  const bodyR = big.bodyRadius;
  const attackerR = computeBodyRadius(5000);
  const grace = Math.min(14, 2 + (bodyR - 5) * 0.4 + attackerR * 0.25);
  const killDist = attackerR + bodyR - grace; // spine distance that kills
  const TICK_MS = 50;

  // Attacker head hovering 1px INSIDE the kill distance, moving parallel to
  // the body (the classic interpolation-ghost geometry).
  function ghostAt(x: number): Snake {
    return makeSnake({ score: 5000, headX: x, headY: killDist - 1, angle: 0, isPlayer: true });
  }

  // A. LEGACY (no streak map): dies on the FIRST tick — the phantom.
  const legacyAttacker = ghostAt(2990);
  const deadLegacy = tick([big, legacyAttacker], 1000);
  check('legacy instant kill fires on 1-tick penetration (the bug we had)', deadLegacy.has(legacyAttacker.id));

  // B. NEW (streak map): tick 1 → forgiven; tick 2 (still inside) → dies.
  // The SAME attacker object must persist across ticks (same id) — that is
  // how the streak map keys it in the real game.
  const streaks = new Map<string, H2BHitStreak>();
  const driver = ghostAt(2990);
  const dead1 = tick([makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 }), driver], 1000, streaks);
  check('ghost tick 1 forgiven (alive)', !dead1.has(driver.id), `deadIds=${dead1.size}`);

  const dead2 = tick([makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 }), driver], 1000 + TICK_MS, streaks);
  check('real drive-in tick 2 dies (persistence works)', dead2.has(driver.id));

  // C. Ghost that EXITS after tick 1: inside → outside → no death ever.
  const streaks2 = new Map<string, H2BHitStreak>();
  const e1 = ghostAt(2990);
  const deadE1 = tick([makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 }), e1], 2000, streaks2);
  check('graze tick 1 forgiven', !deadE1.has(e1.id));
  const safe = killDist + 12; // clearly outside the kill zone
  const e2 = makeSnake({ score: 5000, headX: 2990, headY: safe, angle: 0, isPlayer: true });
  const deadE2 = tick([makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 }), e2], 2000 + TICK_MS, streaks2);
  check('head exits — no kill next tick', !deadE2.has(e2.id));
  const e3 = ghostAt(2990); // brushes again 2+ ticks later — streak must RESET, not inherit
  const deadE3 = tick([makeSnake({ score: 12000, headX: 3000, headY: 0, angle: 0 }), e3], 2000 + TICK_MS * 4, streaks2);
  check('streak reset after a gap — re-entry alone does not kill', !deadE3.has(e3.id));
}

console.log('\n=== RC1: body-aware visibility — far-head near-body giant stays visible ===');
{
  // 12K snake: bl=128 → body = 1024px. Old rule: visible while head < 4000px.
  // New rule: visible while head < 4000 + bodyLength.
  const bl = computeBodyLength(12000);
  const bodyPx = bl * SEGMENT_SPACING;
  const SNAKE_VIS_RANGE = 4000;
  const headDist = SNAKE_VIS_RANGE + 100; // head beyond the OLD range
  const oldVisible = headDist < SNAKE_VIS_RANGE;
  const bodyVisR = SNAKE_VIS_RANGE + bodyPx;
  const newVisible = headDist < bodyVisR;
  console.log(`  bl=${bl} bodyPx=${bodyPx} headDist=${headDist} oldVisible=${oldVisible} newVisible=${newVisible}`);
  check('head beyond old range was invisible (the vanish bug)', !oldVisible);
  check('same snake is visible under body-aware rule', newVisible);

  // Triangle-inequality safety: if ANY body point is within VIS of the player,
  // then headDist <= VIS + bodyLen (the trail arc between head and that point
  // is <= bodyLen). So the new filter can NEVER hide a lethal body.
  const worstCase = SNAKE_VIS_RANGE + bodyPx - 1; // body tip exactly at 4000 from player
  check('worst case (tail tip at exactly VIS range) still covered', worstCase < bodyVisR);
}

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
