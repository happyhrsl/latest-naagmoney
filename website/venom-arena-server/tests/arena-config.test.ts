import { describe, expect, test } from 'bun:test';
import { PRACTICE_TIERS } from '../src/lib/game-config';
import { ARENA_TIERS } from '../src/lib/game-config';

describe('online arena configuration', () => {
  test('all competitive tiers use the 500-bot target (owner directive: 500, not 999)', () => {
    expect(ARENA_TIERS.length).toBe(30);
    for (const tier of ARENA_TIERS) {
      expect(tier.botsCount).toBe(500);
    }
  });
});


describe('PRACTICE_TIERS', () => {
  test('keeps the offline practice target at 500 bots', () => {
    expect(PRACTICE_TIERS).toHaveLength(3);
    for (const tier of PRACTICE_TIERS) expect(tier.botsCount).toBe(500);
  });
});
