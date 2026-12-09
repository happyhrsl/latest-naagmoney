/**
 * Turn-radius probe — measures the ACTUAL steady-state turn circle the
 * engine's steering math produces, using the REAL config constants.
 *
 * Replicates src/lib/snake/engine.ts moveSnake steering verbatim:
 *   absoluteMinRadius = max(7, bodyRadius * 0.7)
 *   minTurnRadius = min(max(MIN_TURN_RADIUS_BASE, PER_BODY_RADIUS * bodyRadius), MAX_TURN_RADIUS)
 *   effMinRadius = max(absoluteMinRadius, minTurnRadius)
 *   maxTurn = speed / (effMinRadius * speedRadiusMult)   [1.35 if boosting else 1.0]
 *   angle += clamp(diff, -maxTurn, +maxTurn)
 *   head moves speed px per tick along angle
 *
 * (spiral assist removed — turn radius is fixed by snake size, not sharpened
 *  over time by holding a turn.)
 *
 * Sustained hard turn: mouse held at 90° to the heading (typical circling).
 * Radius = half the bounding box of ticks 120..400 (past all transients).
 * Run: bun scripts/turn-radius-probe.ts
 */

import {
  BASE_SPEED, BOOST_SPEED, MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS,
  MAX_TURN_RADIUS,
} from '../src/lib/snake/config';

interface Cfg {
  name: string;
  bodyRadius: number;
}

const CONFIGS: Cfg[] = [
  { name: 'small snake (spawn, bodyRadius 3)', bodyRadius: 3 },
  { name: 'mid snake (score 5K, bodyRadius 9.8)', bodyRadius: 9.8 },
  { name: 'big snake (score 100K, bodyRadius 17.2)', bodyRadius: 17.2 },
  { name: 'giant snake (bodyRadius 50 — tests the 100px cap)', bodyRadius: 50 },
];

function measure(cfg: Cfg, boost: boolean): { radius: number; minTurnRadius: number; effMinRadius: number } {
  const speed = boost ? BOOST_SPEED : BASE_SPEED;
  const absoluteMinRadius = Math.max(7, cfg.bodyRadius * 0.7);
  const minTurnRadius = Math.min(
    Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * cfg.bodyRadius),
    MAX_TURN_RADIUS,
  );
  const effMinRadius = Math.max(absoluteMinRadius, minTurnRadius);
  const speedRadiusMult = boost ? 1.35 : 1.0;
  const maxTurn = speed / (effMinRadius * speedRadiusMult);

  let angle = 0;
  let x = 0, y = 0;
  const diff = Math.PI / 2; // mouse held perpendicular — hard sustained turn

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (let tick = 0; tick < 400; tick++) {
    const clamped = Math.max(-maxTurn, Math.min(maxTurn, diff));
    angle += clamped;
    x += Math.cos(angle) * speed;
    y += Math.sin(angle) * speed;
    if (tick >= 120) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const rx = (maxX - minX) / 2, ry = (maxY - minY) / 2;
  return { radius: (rx + ry) / 2, minTurnRadius, effMinRadius };
}

console.log('Measured steady-state turn circle (mouse held 90° off heading):\n');
for (const cfg of CONFIGS) {
  const base = measure(cfg, false);
  const boost = measure(cfg, true);
  console.log(`${cfg.name}`);
  console.log(`  grown radius: ${base.minTurnRadius.toFixed(1)}px (effMin ${base.effMinRadius.toFixed(1)}, cap ${MAX_TURN_RADIUS})`);
  console.log(`  base speed : ${base.radius.toFixed(1)}px radius  (${(base.radius * 2).toFixed(0)}px circle)`);
  console.log(`  boost speed: ${boost.radius.toFixed(1)}px radius  (${(boost.radius * 2).toFixed(0)}px circle) — 1.35× wider while boosting`);
}
console.log(`\nRadius = min(max(${MIN_TURN_RADIUS_BASE}, ${MIN_TURN_RADIUS_PER_BODY_RADIUS} × bodyRadius), ${MAX_TURN_RADIUS}).`);
console.log(`Small snakes get the tight ${MIN_TURN_RADIUS_BASE}px base; giant snakes cap at ${MAX_TURN_RADIUS}px so they can still steer.`);
