import { describe, test, expect } from 'bun:test';
import { loginAdmin, BASE, type AdminSession } from './_helpers';

// Integration tests for the match-history ledger API.

let up = false;
try {
  const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
  up = r.ok;
} catch {}
const t = test.if(up);

let session: AdminSession | null = null;
if (up) { try { session = await loginAdmin(); } catch {} }

describe('integration: match-history API', () => {
  t('GET match-history → 200 + {entries, total}', async () => {
    const res = await fetch(`${BASE}/api/player/match-history`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.entries)).toBe(true);
    expect(typeof data.total).toBe('number');
  });

  t('GET with limit=5 → entries length ≤ 5', async () => {
    const res = await fetch(`${BASE}/api/player/match-history?limit=5&offset=0`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).entries.length).toBeLessThanOrEqual(5);
  });

  t('GET with status=EXTRACTED → only extracted matches', async () => {
    const res = await fetch(`${BASE}/api/player/match-history?status=EXTRACTED`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    for (const e of data.entries) expect(e.status).toBe('EXTRACTED');
  });

  t('GET with status=COLLIDED → only collided matches', async () => {
    const res = await fetch(`${BASE}/api/player/match-history?status=COLLIDED`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    for (const e of data.entries) expect(e.status).toBe('COLLIDED');
  });

  t('POST a match record → 200 + {id, ok}', async () => {
    const res = await fetch(`${BASE}/api/player/match-history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session!.cookie, 'x-csrf-token': session!.csrfToken },
      body: JSON.stringify({
        arenaId: 'tier-1', arenaName: 'Scrap Alley', isOnline: true,
        status: 'EXTRACTED', chipsEarned: 50, chipsLost: 0,
        kills: 3, snakeLength: 25, durationSec: 45,
      }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.id).toBeDefined();
    expect(data.ok).toBe(true);
  });

  t('POST with invalid status → 400', async () => {
    const res = await fetch(`${BASE}/api/player/match-history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: session!.cookie, 'x-csrf-token': session!.csrfToken },
      body: JSON.stringify({ arenaId: 'tier-1', arenaName: 'Test', status: 'INVALID' }),
    });
    expect(res.status).toBe(400);
  });

  t('POST without auth → 403 (CSRF middleware fires before auth)', async () => {
    const res = await fetch(`${BASE}/api/player/match-history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ arenaId: 'tier-1', arenaName: 'Test', status: 'EXTRACTED' }),
    });
    expect(res.status).toBe(403);
  });
});
