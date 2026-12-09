// Shared helpers for integration tests — login + server probe.
// Each integration test file should login ONCE (beforeAll) + reuse the session
// to avoid hitting the auth rate limit (10 logins/15min/IP).

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

export const BASE = process.env.BASE_URL || 'http://localhost:3000';
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@naagmoney.com';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ProductionStrongPassword123!@#';

export interface AdminSession {
  cookie: string; // "va_session=...; va_csrf=..."
  csrfToken: string;
}

export async function loginAdmin(): Promise<AdminSession> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, forceTakeover: true }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  const data = await res.json();
  const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie().join('; ') : (res.headers.get('set-cookie') || '');
  const sess = rawCookies.match(/va_session=([^;]+)/);
  const csrf = rawCookies.match(/va_csrf=([^;]+)/);
  if (!sess || !csrf) throw new Error(`missing session/csrf cookies: raw=${rawCookies} body=${JSON.stringify(data)}`);
  return {
    cookie: `va_session=${sess[1]}; va_csrf=${csrf[1]}`,
    csrfToken: (data.csrfToken || csrf[1]) as string,
  };
}

// ─── Dedicated test player (isolated from the admin account) ───────────────
//
// ROOT CAUSE (online-mode HTTP 401 bug): the integration "login -> me -> logout"
// test previously used the admin account. /api/auth/logout bumps the admin's
// tokenVersion, which INVALIDATES the developer's browser session cookie
// (getSession() rejects tokens whose tokenVersion claim ≠ the DB value). So
// every `bun test` run logged the browser out, and the next /api/auth/game-token
// call returned 401 → online arena stuck on the loading screen.
//
// FIX: integration tests that exercise login/logout now use a DEDICATED test
// player, seeded directly in the dev DB. The admin's tokenVersion is never
// touched by tests, so the developer's browser session stays valid across
// test runs. Admin-only tests (admin-dashboard) still use loginAdmin() but
// never call /logout, so they don't bump tokenVersion either.

export const TEST_PLAYER_EMAIL = 'test-bot@venom-arena.local';
export const TEST_PLAYER_PASSWORD = 'TestBot2026!';
const TEST_USER_TAG = 'TEST-BOT-0001';
const DEV_DB_URL =
  process.env.DEV_DATABASE_URL ||
  'postgresql://venom:venom@127.0.0.1:5432/naagmoney?schema=public';

let _testPlayerReady = false;

async function ensureTestPlayer(): Promise<void> {
  if (_testPlayerReady) return;
  // Connect DIRECTLY to the dev DB (NOT the in-memory test DB). tests/setup.ts
  // sets a throwaway DATABASE_URL for unit tests; integration tests hit the
  // live dev server, so the seeded player must live in the same DB the server
  // reads from.
  const db = new PrismaClient({ datasources: { db: { url: DEV_DB_URL } } });
  try {
    const passwordHash = await bcrypt.hash(TEST_PLAYER_PASSWORD, 12);
    await db.player.upsert({
      where: { email: TEST_PLAYER_EMAIL },
      create: {
        email: TEST_PLAYER_EMAIL,
        userTag: TEST_USER_TAG,
        name: 'Test Bot',
        passwordHash,
        emailVerified: true,
        role: 'player',
        bankedChips: 5000,
      },
      update: {
        passwordHash,
        banned: false,
        emailVerified: true,
      },
    });
    _testPlayerReady = true;
  } finally {
    await db.$disconnect();
  }
}

export async function loginTestPlayer(): Promise<AdminSession> {
  await ensureTestPlayer();
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: TEST_PLAYER_EMAIL,
      password: TEST_PLAYER_PASSWORD,
      forceTakeover: true,
    }),
  });
  if (!res.ok) throw new Error(`test player login failed: ${res.status}`);
  const data = await res.json();
  const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie().join('; ') : (res.headers.get('set-cookie') || '');
  const sess = rawCookies.match(/va_session=([^;]+)/);
  const csrf = rawCookies.match(/va_csrf=([^;]+)/);
  if (!sess || !csrf) throw new Error(`missing session/csrf cookies: raw=${rawCookies} body=${JSON.stringify(data)}`);
  return {
    cookie: `va_session=${sess[1]}; va_csrf=${csrf[1]}`,
    csrfToken: (data.csrfToken || csrf[1]) as string,
  };
}

let _serverUp: boolean | null = null;
export async function serverUp(): Promise<boolean> {
  if (_serverUp !== null) return _serverUp;
  try {
    const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
    _serverUp = r.ok;
  } catch {
    _serverUp = false;
  }
  return _serverUp;
}
