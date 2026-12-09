import { describe, test, expect } from 'bun:test';
import { loginAdmin, BASE, type AdminSession } from './_helpers';

// Integration tests for the cosmetic equip API.
// Tests the bug we diagnosed: re-equipping an already-equipped skin is
// idempotent (the API succeeds silently — no "already equipped" error).

const TEST_SKIN_ID = 'skin-molten-core'; // cost: 2800 — admin can afford it

let up = false;
try {
  const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
  up = r.ok;
} catch {}
const t = test.if(up);

let session: AdminSession | null = null;
if (up) {
  try {
    session = await loginAdmin();
    // Buy the test skin (ignore ALREADY_OWNED on subsequent runs — the skin
    // is still available for the equip tests either way).
    await fetch(`${BASE}/api/player/cosmetic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session.cookie, 'x-csrf-token': session.csrfToken },
      body: JSON.stringify({ action: 'buy', skinId: TEST_SKIN_ID }),
    });
  } catch {}
}

describe('integration: cosmetic equip API', () => {
  t('equip → 200 + currentSkin set', async () => {
    const res = await fetch(`${BASE}/api/player/cosmetic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session!.cookie, 'x-csrf-token': session!.csrfToken },
      body: JSON.stringify({ action: 'equip', skinId: TEST_SKIN_ID }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).player.currentSkin).toBe(TEST_SKIN_ID);
  });

  t('re-equip the same skin → 200 (idempotent, no error)', async () => {
    // This is the idempotent behavior that causes duplicate toasts without the
    // client-side guard. The API succeeds; the FIX is client-side (skip if active).
    const res = await fetch(`${BASE}/api/player/cosmetic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session!.cookie, 'x-csrf-token': session!.csrfToken },
      body: JSON.stringify({ action: 'equip', skinId: TEST_SKIN_ID }),
    });
    expect(res.status).toBe(200); // idempotent — no 409/400 for "already equipped"
  });

  t('equip a nonexistent skin → 404', async () => {
    const res = await fetch(`${BASE}/api/player/cosmetic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session!.cookie, 'x-csrf-token': session!.csrfToken },
      body: JSON.stringify({ action: 'equip', skinId: 'nonexistent-skin' }),
    });
    expect(res.status).toBe(404);
  });

  t('POST without auth → 403 (CSRF middleware fires before auth)', async () => {
    const res = await fetch(`${BASE}/api/player/cosmetic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'equip', skinId: TEST_SKIN_ID }),
    });
    expect(res.status).toBe(403);
  });
});
