import { PrismaClient } from '@prisma/client';

const BASE = 'http://localhost:3000';
const ADMIN_EMAIL = 'admin@naagmoney.com';
const ADMIN_PASSWORD = 'ProductionStrongPassword123!@#';
const INTERNAL_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

interface ScanResult {
  category: string;
  feature: string;
  endpoint: string;
  method: string;
  status: number;
  durationMs: number;
  passed: boolean;
  notes: string;
  error?: string;
}

const results: ScanResult[] = [];

async function scan(category: string, feature: string, endpoint: string, method: string, options: RequestInit = {}, expectedStatus?: number): Promise<Response> {
  const start = performance.now();
  let status = 0;
  let passed = false;
  let notes = '';
  let errorMsg = '';
  let res: Response | null = null;

  try {
    res = await fetch(`${BASE}${endpoint}`, {
      method,
      ...options,
      headers: {
        'Accept': 'application/json, text/html',
        ...(options.headers || {}),
      },
    });
    status = res.status;
    const durationMs = Math.round(performance.now() - start);

    if (expectedStatus ? status === expectedStatus : res.ok) {
      passed = true;
      notes = `OK (HTTP ${status})`;
    } else {
      passed = false;
      const text = await res.text().catch(() => '');
      notes = `Failed with HTTP ${status}: ${text.slice(0, 150)}`;
      errorMsg = text.slice(0, 200);
    }

    results.push({
      category,
      feature,
      endpoint,
      method,
      status,
      durationMs,
      passed,
      notes,
      error: errorMsg || undefined,
    });
    return res;
  } catch (err: any) {
    const durationMs = Math.round(performance.now() - start);
    results.push({
      category,
      feature,
      endpoint,
      method,
      status: 0,
      durationMs,
      passed: false,
      notes: `Network/Exception: ${err.message}`,
      error: err.message,
    });
    throw err;
  }
}

async function main() {
  console.log('================================================================');
  console.log('🔍 SCANNING ALL NON-GAME FEATURES (NaagMoney)');
  console.log('================================================================\n');

  // 1. CSRF
  const csrfRes = await scan('Auth', 'CSRF Token Retrieval', '/api/auth/csrf', 'GET');
  const csrfData = await csrfRes.json().catch(() => ({}));
  const csrfToken = csrfData.csrfToken || '';

  // 2. Auth: Guest
  console.log('Testing Guest Login...');
  const guestRes = await scan('Auth', 'Guest Account Creation (Age-Gated)', '/api/auth/guest', 'POST', {
    headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
    body: JSON.stringify({ name: 'Guest Explorer', country: 'US', ageConfirmed: true, termsAccepted: true }),
  });

  // 3. Auth: Admin Login
  console.log('Testing Admin Login...');
  const loginRes = await scan('Auth', 'Email/Password Login', '/api/auth/login', 'POST', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, forceTakeover: true }),
  });
  const loginData = await loginRes.json().catch(() => ({}));
  const adminCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie().join('; ') : (loginRes.headers.get('set-cookie') || '');
  const adminCsrf = loginData.csrfToken || csrfToken;

  const authHeaders = {
    'Cookie': adminCookies,
    'x-csrf-token': adminCsrf,
  };

  // 4. Auth: Profile & Me
  const meRes = await scan('Auth', 'Session Verification (/api/auth/me)', '/api/auth/me', 'GET', { headers: { Cookie: adminCookies } });
  const meData = await meRes.json().catch(() => ({}));
  const adminPlayerId = meData.player?.id || '';

  await scan('Auth', 'Game Token Issuance for WS', '/api/auth/game-token', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Auth', 'Check Banned Status (Internal RPC)', `/api/auth/check-banned?playerId=${adminPlayerId}`, 'GET', {
    headers: { 'x-internal-secret': INTERNAL_SECRET },
  });

  // 5. Menus & Navigation
  console.log('Testing Menus & Navigation...');
  await scan('Menus', 'Health Check', '/api/health', 'GET');
  await scan('Menus', 'Arena Stats Overview', '/api/arena-stats', 'GET');
  await scan('Menus', 'Regional Server Routing', '/api/player/region-server', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Menus', 'Leaderboard (Global Chips)', '/api/leaderboard?type=chips', 'GET');
  await scan('Menus', 'Hall of Fame Inductees', '/api/hof/inductees', 'GET');
  await scan('Menus', 'Hall of Fame Stats', '/api/hof/stats', 'GET');
  await scan('Menus', 'Championship Standings', '/api/championship/standings', 'GET');
  await scan('Menus', 'Championship Archives', '/api/championship/archives', 'GET');
  await scan('Menus', 'Community Clips Feed', '/api/clips', 'GET');
  await scan('Menus', 'Player Milestones', '/api/player/milestones', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Menus', 'Player Challenges', '/api/player/challenges', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Menus', 'Match History Ledger', '/api/player/match-history', 'GET', { headers: { Cookie: adminCookies } });

  // 6. Settings
  console.log('Testing Settings & Static Pages...');
  await scan('Settings', 'Control Scheme Preferences', '/api/player/control-scheme', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Settings', 'Save Control Scheme', '/api/player/control-scheme', 'POST', {
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scheme: 'joystick' }),
  });
  await scan('Settings', 'Save Arena Background Preference', '/api/player/background', 'POST', {
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ backgroundId: 'bg-classic-dark' }),
  });
  await scan('Settings', 'Terms of Service Page', '/terms', 'GET');
  await scan('Settings', 'Privacy Policy Page', '/privacy', 'GET');
  await scan('Settings', 'PWA Offline Fallback Page', '/offline', 'GET');

  // 7. Shops & Economy
  console.log('Testing Shops & Monetization...');
  await scan('Shops', 'Active Pass Restoration (/api/store/restore)', '/api/store/restore', 'GET', {
    headers: { Cookie: adminCookies },
  });
  await scan('Shops', 'Hourly Chip Claim', '/api/player/hourly', 'POST', {
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  await scan('Shops', 'Daily Reward Claim', '/api/player/daily', 'POST', {
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  await scan('Shops', 'Daily Claims Calendar', '/api/player/claims/calendar', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Shops', 'Cosmetic Equip (skin-default)', '/api/player/cosmetic', 'POST', {
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'equip', skinId: 'skin-default' }),
  });
  await scan('Shops', 'Custom Skin Storage', '/api/player/custom-skins', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Shops', 'Pre-Join Ad Gate Verification', '/api/ads/gate', 'GET', {
    headers: { Cookie: adminCookies },
  });

  // 8. Profiles & Social
  console.log('Testing Profiles & Social Features...');
  await scan('Profiles', 'Public Profile View', '/api/player/public-profile?tag=VIPER-ADMIN', 'GET');
  await scan('Profiles', 'Social Counts (Friends/Rivals/Clans)', '/api/player/social-counts', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Profiles', 'Referral Code & Stats', '/api/player/referral', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Profiles', 'Clan Directory Listing', '/api/clans/list', 'GET');
  await scan('Profiles', 'Clan Stats Overview', '/api/clans/stats', 'GET');

  // 9. Admin Dashboard
  console.log('Testing Admin Features...');
  await scan('Admin', 'Admin Dashboard Overview', '/api/admin/dashboard', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Admin', 'Admin System Monitor', '/api/admin/monitor', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Admin', 'Admin Economy Metrics', '/api/admin/economy', 'GET', { headers: { Cookie: adminCookies } });
  await scan('Admin', 'Admin Persistent Audit Logs', '/api/admin/audit-logs', 'GET', { headers: { Cookie: adminCookies } });

  // 10. Security Checks (CSRF & Auth enforcement)
  console.log('Testing Security & Error Handling...');
  await scan('Security', 'Mutating Route Without CSRF Rejection (expect 403)', '/api/player/cosmetic', 'POST', {
    headers: { 'Content-Type': 'application/json', 'Cookie': adminCookies },
    body: JSON.stringify({ action: 'equip', skinId: 'skin-default' }),
  }, 403);
  await scan('Security', 'Protected Route Without Auth (expect 401)', '/api/player/match-history', 'GET', {}, 401);

  console.log('\n================================================================');
  console.log('📊 FEATURE TEST SCAN REPORT');
  console.log('================================================================');
  let passCount = 0;
  let failCount = 0;
  for (const r of results) {
    const symbol = r.passed ? '✓' : '✗';
    if (r.passed) passCount++; else failCount++;
    console.log(`${symbol} [${r.category.padEnd(8)}] ${r.feature.padEnd(42)} | ${r.method.padEnd(4)} ${r.endpoint.padEnd(42)} | ${r.status} | ${r.durationMs}ms`);
    if (!r.passed) {
      console.log(`    ↳ Error: ${r.notes}`);
    }
  }
  console.log('----------------------------------------------------------------');
  console.log(`TOTAL SCANNED: ${results.length} | PASSED: ${passCount} | FAILED: ${failCount}\n`);

  await Bun.write('feature-scan-report.json', JSON.stringify(results, null, 2));
}

main().catch(console.error);
