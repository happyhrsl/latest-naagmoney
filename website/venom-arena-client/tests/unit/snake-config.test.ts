import { describe, test, expect } from 'bun:test';
import {
  BASE_SPEED,
  BOOST_SPEED,
  MIN_TURN_RADIUS_BASE,
  MIN_TURN_RADIUS_PER_BODY_RADIUS,
  SNAKE_RADIUS_MIN,
  START_LENGTH,
  computeBodyLength,
  computeBodyRadius,
  lerpAngle,
} from '@/lib/snake/config';

describe('computeBodyRadius (dual-log growth)', () => {
  test('score 0 = SNAKE_RADIUS_MIN (base)', () => {
    expect(computeBodyRadius(0)).toBeCloseTo(SNAKE_RADIUS_MIN, 5);
  });

  test('monotonic increasing with score', () => {
    expect(computeBodyRadius(1000)).toBeGreaterThan(computeBodyRadius(0));
    expect(computeBodyRadius(10000)).toBeGreaterThan(computeBodyRadius(1000));
    expect(computeBodyRadius(100000)).toBeGreaterThan(computeBodyRadius(10000));
  });
});

describe('computeBodyLength (log growth)', () => {
  test('score 0 = START_LENGTH', () => {
    expect(computeBodyLength(0)).toBe(START_LENGTH);
  });

  test('monotonic increasing with score', () => {
    expect(computeBodyLength(1000)).toBeGreaterThan(computeBodyLength(0));
    expect(computeBodyLength(100000)).toBeGreaterThan(computeBodyLength(1000));
  });
});

describe('lerpAngle (shortest-path interpolation)', () => {
  test('interpolates the short way across 0 (350 -> 10 via 0)', () => {
    expect(Math.abs(lerpAngle(-Math.PI / 18, Math.PI / 18, 0.5))).toBeLessThan(0.001);
  });

  test('avoids the long way (170 -> -170 via 180, not 0)', () => {
    const a = Math.PI - 0.01;
    const b = -Math.PI + 0.01;
    expect(Math.abs(lerpAngle(a, b, 0.5))).toBeGreaterThan(Math.PI / 2);
  });

  test('endpoints: t=0 returns a, t=1 returns b', () => {
    expect(lerpAngle(0.5, 1.0, 0)).toBeCloseTo(0.5, 5);
    expect(lerpAngle(0.5, 1.0, 1)).toBeCloseTo(1.0, 5);
  });
});

describe('turn-radius math (the steering formula)', () => {
  test('small snake (bodyRadius 3) uses the base radius (per-body term is smaller)', () => {
    const grown = MIN_TURN_RADIUS_PER_BODY_RADIUS * 3; // 6.6
    const eff = Math.max(MIN_TURN_RADIUS_BASE, grown);
    expect(eff).toBe(MIN_TURN_RADIUS_BASE); // base (24) > grown (6.6)
  });

  test('large snake uses the grown radius (per-body term dominates)', () => {
    const grown = MIN_TURN_RADIUS_PER_BODY_RADIUS * 50; // 110
    const eff = Math.max(MIN_TURN_RADIUS_BASE, grown);
    expect(eff).toBe(grown);
    expect(grown).toBeGreaterThan(MIN_TURN_RADIUS_BASE);
  });

  test('maxTurn = speed / radius is positive + finite', () => {
    const maxTurn = BASE_SPEED / MIN_TURN_RADIUS_BASE;
    expect(maxTurn).toBeGreaterThan(0);
    expect(Number.isFinite(maxTurn)).toBe(true);
  });

  test('boost (speedRadiusMult=1.35): wider circle, higher angular rate', () => {
    const baseMaxTurn = BASE_SPEED / MIN_TURN_RADIUS_BASE;
    const boostRadius = MIN_TURN_RADIUS_BASE * 1.35;
    const boostMaxTurn = BOOST_SPEED / boostRadius;
    expect(boostRadius).toBeGreaterThan(MIN_TURN_RADIUS_BASE); // wider circle
    expect(boostMaxTurn).toBeGreaterThan(baseMaxTurn); // higher angular rate
  });
});
