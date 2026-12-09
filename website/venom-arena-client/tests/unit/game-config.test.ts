import { describe, test, expect } from 'bun:test';
import { ARENA_TIERS, PRACTICE_TIERS, getCosmeticById, MILESTONE_TIERS } from '@/lib/game-config';
import { BASE_SPEED, BOOST_SPEED, FOOD_COLORS, FOOD_RADII, FOOD_VALUES } from '@/lib/snake/config';

describe('ARENA_TIERS', () => {
  test('has exactly 30 competitive tiers', () => {
    expect(ARENA_TIERS.length).toBe(30);
  });

  test('every tier has a string id, name, and positive buyIn', () => {
    for (const t of ARENA_TIERS) {
      expect(typeof t.id).toBe('string');
      expect(typeof t.name).toBe('string');
      expect(t.buyIn).toBeGreaterThan(0);
    }
  });

  test('tier ids are unique', () => {
    expect(new Set(ARENA_TIERS.map((t) => t.id)).size).toBe(ARENA_TIERS.length);
  });

  test('online tiers use the 500-bot target (owner directive: 500, not 999)', () => {
    for (const t of ARENA_TIERS) {
      expect(t.botsCount).toBe(500);
    }
  });

  test('practice tiers retain the 500-bot offline target', () => {
    expect(PRACTICE_TIERS.length).toBe(3);
    for (const t of PRACTICE_TIERS) expect(t.botsCount).toBe(500);
  });

  test('buyIns are ascending (sorted by tier order)', () => {
    const buyIns = ARENA_TIERS.map((t) => t.buyIn);
    for (let i = 1; i < buyIns.length; i++) {
      expect(buyIns[i]).toBeGreaterThanOrEqual(buyIns[i - 1]);
    }
  });
});

describe('getCosmeticById', () => {
  test('returns undefined for an unknown id', () => {
    expect(getCosmeticById('nonexistent-skin-id')).toBeUndefined();
  });
});

describe('MILESTONE_TIERS', () => {
  test('has tiers', () => {
    expect(MILESTONE_TIERS.length).toBeGreaterThan(0);
  });

  test('every non-rookie/non-all milestone tier has minChips > 0', () => {
    for (const t of MILESTONE_TIERS) {
      expect(typeof t.id).toBe('string');
      if (t.id !== 'all' && t.id !== 'rookie') {
        expect(t.minChips).toBeGreaterThan(0);
      }
    }
  });
});

describe('food constants (3-tuples)', () => {
  test('FOOD_VALUES is [1, 3, 5]', () => {
    expect(FOOD_VALUES).toEqual([1, 3, 5]);
  });

  test('FOOD_RADII has 3 ascending radii', () => {
    expect(FOOD_RADII.length).toBe(3);
    expect(FOOD_RADII[1]).toBeGreaterThan(FOOD_RADII[0]);
    expect(FOOD_RADII[2]).toBeGreaterThan(FOOD_RADII[1]);
  });

  test('FOOD_COLORS has 3 hex colors', () => {
    expect(FOOD_COLORS.length).toBe(3);
    for (const c of FOOD_COLORS) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe('speed constants', () => {
  test('BASE_SPEED positive, BOOST_SPEED > BASE_SPEED', () => {
    expect(BASE_SPEED).toBeGreaterThan(0);
    expect(BOOST_SPEED).toBeGreaterThan(BASE_SPEED);
  });
});
