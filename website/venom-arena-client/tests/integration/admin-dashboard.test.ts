import { describe, test, expect } from 'bun:test';
import { loginAdmin, BASE, type AdminSession } from './_helpers';

// Integration tests for the admin dashboard API.
// GET /api/admin/dashboard — comprehensive analytics (requires admin session).

let up = false;
try {
  const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
  up = r.ok;
} catch {}
const t = test.if(up);

let session: AdminSession | null = null;
if (up) { try { session = await loginAdmin(); } catch {} }

describe('integration: admin dashboard API', () => {
  t('GET /api/admin/dashboard as admin → 200 + analytics object', async () => {
    const res = await fetch(`${BASE}/api/admin/dashboard`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(typeof data).toBe('object');
    expect(Object.keys(data).length).toBeGreaterThan(0);
  });

  t('GET /api/admin/dashboard without auth → 401', async () => {
    const res = await fetch(`${BASE}/api/admin/dashboard`);
    expect(res.status).toBe(401);
  });

  t('GET /api/admin/dashboard with invalid token → 401', async () => {
    const res = await fetch(`${BASE}/api/admin/dashboard`, {
      headers: { Cookie: 'va_session=invalid-token' },
    });
    expect(res.status).toBe(401);
  });

  t('GET /api/admin/monitor as admin → 200', async () => {
    const res = await fetch(`${BASE}/api/admin/monitor`, {
      headers: { Cookie: session!.cookie },
    });
    expect(res.status).toBe(200);
  });
});
