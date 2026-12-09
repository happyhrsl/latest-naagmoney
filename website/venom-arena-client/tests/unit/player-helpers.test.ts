import { describe, test, expect } from 'bun:test';
import { encodeSkins, generateReferralCode, toProfile } from '@/lib/player-helpers';
import type { Player } from '@prisma/client';

describe('encodeSkins', () => {
  test('dedupes + serializes to a JSON array', () => {
    expect(encodeSkins(['a', 'b', 'a', 'c', 'b'])).toBe(JSON.stringify(['a', 'b', 'c']));
  });

  test('empty array -> "[]"', () => {
    expect(encodeSkins([])).toBe('[]');
  });

  test('round-trips via JSON.parse', () => {
    const skins = ['skin-viper-green', 'skin-default', 'trail-none'];
    expect(JSON.parse(encodeSkins(skins))).toEqual(skins);
  });
});

describe('generateReferralCode', () => {
  test('format: VIPER-XXXX (4 alphanumeric uppercase)', () => {
    expect(generateReferralCode()).toMatch(/^VIPER-[A-Z0-9]{4}$/);
  });

  test('1000 codes all match the format', () => {
    for (let i = 0; i < 1000; i++) {
      expect(generateReferralCode()).toMatch(/^VIPER-[A-Z0-9]{4}$/);
    }
  });
});

// Minimal but valid Player mock for toProfile.
function mockPlayer(over: Partial<Player> = {}): Player {
  const base = {
    id: 'p1', userTag: 'VM-abcd1', name: 'Tester', email: 't@t.test',
    passwordHash: 'hash', securityPin: null, country: 'IN', region: 'SA',
    avatar: null, oauthProvider: null, oauthProviderId: null,
    bankedChips: 1000, totalEarned: 5000, totalLost: 2000, level: 5, xp: 1200,
    lifetimeKills: 42, lifetimeDeaths: 10, lifetimeExtracts: 30, bestStreak: 7,
    biggestExtract: 500, dailyStreak: 3, lastDailyClaim: null, lastHourlyClaim: null,
    streakFreezes: 2, referralCode: 'VIPER-ABCD', hasElitePass: false,
    passClaimedFree: '[]', passClaimedElite: '[]', passXp: 100, passXpToday: 50,
    passXpDate: null, adFreeUntil: null, adUnlockUntil: null, tickets: 0,
    unlockedSkins: '["skin-default"]', currentSkin: 'skin-viper-green',
    currentTrail: 'trail-none', currentDeath: 'death-default', currentFlag: null,
    currentBanner: null, currentBackground: 'bg-classic-dark', customSkins: '[]',
    role: 'player', banned: false, tokenVersion: 1, createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-02'), lastSeenAt: new Date('2026-01-03'),
    clanTag: null, clanRank: null, clanDeposited: 0, nameChangedAt: null,
    countryChangedAt: null, controlScheme: null, instagram: null, youtube: null, twitch: null,
    instagramVerified: false, youtubeVerified: false, twitchVerified: false,
    emailVerified: false,
  } as Player;
  return { ...base, ...over };
}

describe('toProfile', () => {
  test('maps core fields', () => {
    const prof = toProfile(mockPlayer({ bankedChips: 9999, role: 'admin', currentSkin: 'skin-x' }));
    expect(prof.id).toBe('p1');
    expect(prof.bankedChips).toBe(9999);
    expect(prof.role).toBe('admin');
    expect(prof.currentSkin).toBe('skin-x');
    expect(prof.referralCode).toBe('VIPER-ABCD');
  });

  test('parses unlockedSkins JSON into an array', () => {
    expect(toProfile(mockPlayer({ unlockedSkins: '["skin-a","skin-b"]' })).unlockedSkins)
      .toEqual(['skin-a', 'skin-b']);
  });

  test('handles invalid unlockedSkins gracefully', () => {
    expect(toProfile(mockPlayer({ unlockedSkins: 'not-json' })).unlockedSkins).toEqual([]);
  });

  test('handles null unlockedSkins', () => {
    expect(toProfile(mockPlayer({ unlockedSkins: null as unknown as string })).unlockedSkins).toEqual([]);
  });
});
