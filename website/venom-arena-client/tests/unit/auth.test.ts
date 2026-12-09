import { describe, test, expect } from 'bun:test';
import { signSession, verifySession, hashPassword, verifyPassword } from '@/lib/auth';

// Unit tests for the auth helpers. signSession is async but skips the DB call
// when tokenVersion is provided in the payload, so these tests need no DB.

describe('auth: signSession / verifySession', () => {
  const payload = {
    playerId: 'test-player-id',
    userTag: 'VM-test1',
    role: 'player' as const,
    scope: 'session' as const,
    tokenVersion: 1,
  };

  test('round-trips: verifySession decodes what signSession produced', async () => {
    const token = await signSession(payload);
    expect(typeof token).toBe('string');
    const decoded = verifySession(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.playerId).toBe(payload.playerId);
    expect(decoded?.userTag).toBe(payload.userTag);
    expect(decoded?.role).toBe('player');
    expect(decoded?.scope).toBe('session');
    expect(decoded?.tokenVersion).toBe(1);
  });

  test('returns null for a tampered token', async () => {
    const token = await signSession(payload);
    const tampered = token.slice(0, -3) + 'XXX';
    expect(verifySession(tampered)).toBeNull();
  });

  test('returns null for a totally invalid token', () => {
    expect(verifySession('not-a-jwt')).toBeNull();
    expect(verifySession('')).toBeNull();
  });

  test('returns null for an expired token', async () => {
    const token = await signSession(payload, '1s');
    await new Promise((r) => setTimeout(r, 1100));
    expect(verifySession(token)).toBeNull();
  });

  test('rejects a token signed with a different secret', async () => {
    const token = await signSession(payload);
    const orig = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'a-completely-different-secret-padding-padding';
    expect(verifySession(token)).toBeNull();
    process.env.JWT_SECRET = orig;
  });

  test('admin role + tokenVersion round-trips', async () => {
    const token = await signSession({ ...payload, role: 'admin', tokenVersion: 2 });
    const decoded = verifySession(token);
    expect(decoded?.role).toBe('admin');
    expect(decoded?.tokenVersion).toBe(2);
  });
});

describe('auth: hashPassword / verifyPassword (bcrypt)', () => {
  test('verifies the correct password', async () => {
    const hash = await hashPassword('hunter2');
    expect(typeof hash).toBe('string');
    expect(await verifyPassword('hunter2', hash)).toBe(true);
  }, 15000);

  test('rejects a wrong password', async () => {
    const hash = await hashPassword('hunter2');
    expect(await verifyPassword('nope', hash)).toBe(false);
  }, 15000);

  test('produces different hashes for the same password (salted)', async () => {
    const a = await hashPassword('samepass');
    const b = await hashPassword('samepass');
    expect(a).not.toBe(b);
    expect(await verifyPassword('samepass', a)).toBe(true);
    expect(await verifyPassword('samepass', b)).toBe(true);
  }, 15000);
});
