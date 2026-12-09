import { describe, test, expect } from 'bun:test';
import { BASE, loginTestPlayer, TEST_PLAYER_EMAIL } from './_helpers';

// Integration tests — these hit a RUNNING dev server over HTTP (the API routes
// use Next.js cookies()/headers which can't be invoked directly in a unit test,
// so we test them via real HTTP requests). Run with the dev server up:
//   bash start-dev-daemon.sh   # in another shell
//   bun test tests/integration/
// If the server is down, every test here is skipped (not failed).
//
// IMPORTANT: the login -> me -> logout round-trip uses a DEDICATED test player
// (NOT the admin account) because /api/auth/logout bumps tokenVersion, which
// would invalidate the developer's browser session and break online-mode
// (HTTP 401 on /api/auth/game-token). See _helpers.ts for the full rationale.

// Probe the server at module load (top-level await) so test.if() can decide
// run-vs-skip at registration time.
let serverUp = false;
try {
  const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
  serverUp = r.ok;
} catch {
  serverUp = false;
}
const t = test.if(serverUp); // skip all if the dev server isn't reachable

describe('integration: API (requires the dev server on :3000)', () => {
  t('GET /api/health returns 200 + ok:true', async () => {
    const r = await fetch(`${BASE}/api/health`);
    expect(r.status).toBe(200);
    expect((await r.json()).ok).toBe(true);
  });

  t('player login round-trips: login -> me -> logout (uses dedicated test player, not admin)', async () => {
    // 1. login as the test player (NOT admin — logout bumps tokenVersion,
    //    which would invalidate the developer's browser session)
    const { cookie, csrfToken } = await loginTestPlayer();

    // 2. /api/auth/me (GET — session cookie only) -> 200 + the test player email
    const meRes = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.player).toBeDefined();
    expect(meData.player.email).toBe(TEST_PLAYER_EMAIL);

    // 3. logout (POST — needs the csrf token header + both cookies).
    //    This bumps the TEST player's tokenVersion, not the admin's, so the
    //    developer's browser session is unaffected.
    const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie, 'x-csrf-token': csrfToken },
    });
    expect(logoutRes.status).toBe(200);
  });

  t('login with a wrong password returns 401', async () => {
    const r = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_PLAYER_EMAIL, password: 'definitely-not-the-password' }),
    });
    expect(r.status).toBe(401);
  });

  t('GET /api/auth/me without a session returns 200 + player:null', async () => {
    const r = await fetch(`${BASE}/api/auth/me`);
    expect(r.status).toBe(200);
    expect((await r.json()).player).toBeNull();
  });
});
