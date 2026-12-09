// Venom Arena — smoke test (audit LAUNCH-02 fix).
//
// This is a minimal end-to-end smoke test, NOT a unit-test suite. It verifies
// the golden path: the server boots, the health endpoint reports the DB,
// guest login works, admin login works, and the session round-trips via
// /api/auth/me. Run with: `node tests/smoke.mjs` (set BASE_URL + admin creds
// via env, see below).
//
// It does NOT replace a real test framework (Jest/Vitest/Playwright). The
// prior "tier1 5/5 · tier2 34/34 · sprint2 21/21" handoff claims referred to
// manual QA checklists, not automated tests. This file is the first actual
// automated test in the repo. A full framework should be added later.

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@venom-arena.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}

async function main() {
  console.log(`\nVenom Arena smoke test → ${BASE}\n`);

  // 1. Health endpoint
  console.log('1. Health check');
  const healthRes = await fetch(`${BASE}/api/health`);
  assert(healthRes.status === 200, 'GET /api/health returns 200');
  const health = await healthRes.json();
  assert(health.ok === true, 'health.ok === true');
  assert(health.database === 'connected', 'database connected');
  assert(Array.isArray(health.missingTables) && health.missingTables.length === 0,
    'no missing tables');

  // 2. Guest login
  console.log('\n2. Guest login');
  const guestRes = await fetch(`${BASE}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'SmokeTestBot', country: 'US' }),
  });
  assert(guestRes.status === 200, 'POST /api/auth/guest returns 200');
  const guest = await guestRes.json();
  assert(!!guest.player?.userTag, 'guest player has userTag');
  assert(guest.player?.role === 'player', 'guest role is player');
  // Audit SEC-03: login issues a CSRF token (in response body + va_csrf cookie).
  // Mutating calls must send BOTH cookies + the x-csrf-token header.
  assert(!!guest.csrfToken, 'guest login returns csrfToken (SEC-03)');
  // Capture ALL set-cookie headers (va_session + va_csrf) for subsequent requests.
  const setCookies = guestRes.headers.getSetCookie?.() || [guestRes.headers.get('set-cookie')].filter(Boolean);
  const allCookies = setCookies.map(c => c.split(';')[0]).join('; ');
  assert(allCookies.includes('va_session='), 'session cookie set');
  assert(allCookies.includes('va_csrf='), 'CSRF cookie set (SEC-03)');

  // 3. /api/auth/me with guest session
  console.log('\n3. Session round-trip (/api/auth/me)');
  const csrfToken = guest.csrfToken;
  const meRes = await fetch(`${BASE}/api/auth/me`, {
    headers: { Cookie: allCookies },
  });
  assert(meRes.status === 200, 'GET /api/auth/me returns 200 with guest cookie');
  const me = await meRes.json();
  assert(me.player?.userTag === guest.player?.userTag, 'me.userTag matches guest');

  // 4. Admin login (only if creds provided)
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    console.log('\n4. Admin login');
    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    assert(loginRes.status === 200, 'POST /api/auth/login returns 200 for admin');
    const admin = await loginRes.json();
    assert(admin.player?.role === 'admin', 'admin role is admin');
  } else {
    console.log('\n4. Admin login (skipped — set ADMIN_EMAIL + ADMIN_PASSWORD env)');
  }

  // 5. Logout invalidates session (audit SEC-02) + CSRF token required (SEC-03)
  console.log('\n5. Logout invalidates session (SEC-02) + CSRF (SEC-03)');
  if (allCookies && csrfToken) {
    const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: allCookies,
        'x-csrf-token': csrfToken,
      },
    });
    assert(logoutRes.status === 200, 'POST /api/auth/logout returns 200 (with CSRF token)');
    // After logout, tokenVersion is bumped in the DB. getSession() rejects the
    // stale JWT, so /api/auth/me returns { player: null } (HTTP 200, not 401 —
    // this endpoint uses a null-player 200 as its "not authenticated" state).
    const meAfter = await fetch(`${BASE}/api/auth/me`, {
      headers: { Cookie: allCookies },
    });
    const meAfterBody = await meAfter.json();
    assert(meAfterBody.player === null, 'old session rejected after logout (tokenVersion bumped → player: null)');

    // 6. CSRF enforcement — logout WITHOUT token should be rejected (SEC-03)
    console.log('\n6. CSRF enforcement (SEC-03)');
    // Re-login to get a fresh session + CSRF token
    const reloginRes = await fetch(`${BASE}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'SmokeTestBot2', country: 'US' }),
    });
    const relogin = await reloginRes.json();
    // Capture BOTH cookies (va_session + va_csrf) for the double-submit pattern.
    const reloginCookies = (reloginRes.headers.getSetCookie?.() || [])
      .map(c => c.split(';')[0]).join('; ');
    // Try a mutating call (logout) WITHOUT the CSRF header → must be 403
    const noCsrfRes = await fetch(`${BASE}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: reloginCookies },
    });
    assert(noCsrfRes.status === 403, 'mutating POST without CSRF token rejected (403)');
    // With the correct token → should succeed
    const withCsrfRes = await fetch(`${BASE}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: reloginCookies, 'x-csrf-token': relogin.csrfToken },
    });
    assert(withCsrfRes.status === 200, 'mutating POST with correct CSRF token succeeds (200)');
  }

  // Summary
  console.log(`\n──────────────────────────────────`);
  console.log(`  Passed: ${passed}   Failed: ${failed}`);
  console.log(`──────────────────────────────────\n`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error('Smoke test crashed:', e);
  process.exit(1);
});
