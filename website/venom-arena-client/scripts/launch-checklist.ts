#!/usr/bin/env bun
/**
 * Concrete Launch Readiness Checklist — verifies ACTUAL files, not opinions.
 *
 * Run: `bun run scripts/launch-checklist.ts`
 * Exit 0 = all pass, exit 1 = at least one blocker.
 *
 * Each check is a verifiable pass/fail (file exists, count > 0, etc.) — no
 * subjective "X% ready" estimates. The "force-push reverted my work" class
 * of bug shows up here as a missing file → ❌.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { execSync } from 'child_process';
import { join } from 'path';

const ROOT = process.cwd();
const checks: { name: string; status: '✅' | '❌' | '⚠️'; detail: string }[] = [];

function check(name: string, ok: boolean | null, detail: string) {
  checks.push({ name, status: ok === null ? '⚠️' : ok ? '✅' : '❌', detail });
}

function countPngs(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter(f => f.endsWith('.png')).length;
}

// ─── iOS ──────────────────────────────────────────────────────────────────────
const iosIconDir = join(ROOT, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
const iosSplashDir = join(ROOT, 'ios/App/App/Assets.xcassets/Splash.imageset');
check('iOS app icons (AppIcon PNGs)', countPngs(iosIconDir) > 0, `${countPngs(iosIconDir)} PNG(s)`);
check('iOS splash images (Splash PNGs)', countPngs(iosSplashDir) > 0, `${countPngs(iosSplashDir)} PNG(s)`);
check('iOS Info.plist', existsSync('ios/App/App/Info.plist'), existsSync('ios/App/App/Info.plist') ? 'present' : 'MISSING');
check('iOS Xcode project', existsSync('ios/App/App.xcodeproj/project.pbxproj'), existsSync('ios/App/App.xcodeproj/project.pbxproj') ? 'present' : 'MISSING');

// ─── Android ──────────────────────────────────────────────────────────────────
const mipmapDensities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const androidIcons = mipmapDensities.filter(d => existsSync(`android/app/src/main/res/mipmap-${d}/ic_launcher.png`));
check('Android app icons (5 mipmap densities)', androidIcons.length === 5, `${androidIcons.length}/5 densities`);
check('Android build.gradle', existsSync('android/app/build.gradle'), existsSync('android/app/build.gradle') ? 'present' : 'MISSING');
check('AndroidManifest.xml', existsSync('android/app/src/main/AndroidManifest.xml'), existsSync('android/app/src/main/AndroidManifest.xml') ? 'present' : 'MISSING');
check('Android release keystore', existsSync('android/keystore.properties'), existsSync('android/keystore.properties') ? 'present (release-signed)' : 'MISSING — release builds fall back to debug signing');

// ─── Capacitor / cross-platform ──────────────────────────────────────────────
check('capacitor.config.ts', existsSync('capacitor.config.ts'), 'present');
try {
  const cap = readFileSync('capacitor.config.ts', 'utf8');
  check('Capacitor appId set', /appId:\s*['"][^'"]+['"]/.test(cap), /appId:\s*['"]([^'"]+)['"]/.exec(cap)?.[1] || 'MISSING');
  const serverUrl = process.env.CAPACITOR_SERVER_URL;
  check('CAPACITOR_SERVER_URL (release must be HTTPS)', !!serverUrl && serverUrl.startsWith('https://'), serverUrl ? serverUrl : 'unset — release builds MUST set this to https://');
} catch { check('capacitor.config.ts readable', false, 'cannot read'); }

// ─── Web ──────────────────────────────────────────────────────────────────────
check('next.config.ts', existsSync('next.config.ts'), existsSync('next.config.ts') ? 'present' : 'MISSING');
check('.env (server secrets)', existsSync('.env'), existsSync('.env') ? 'present' : 'MISSING');
check('.env.local (game-server INTERNAL_SECRET)', existsSync('.env.local'), existsSync('.env.local') ? 'present' : 'MISSING');
if (existsSync('.env')) {
  const env = readFileSync('.env', 'utf8');
  check('.env has DATABASE_URL', /^DATABASE_URL=\s*\S+/m.test(env), /^DATABASE_URL=\s*\S+/m.test(env) ? 'present (value redacted)' : 'MISSING');
  check('.env has JWT_SECRET', /^JWT_SECRET=.{16,}$/m.test(env), /^JWT_SECRET=.{16,}$/m.test(env) ? 'present (16+ chars, value redacted)' : 'MISSING/short');
  check('.env has INTERNAL_SECRET', /^INTERNAL_SECRET=.{16,}$/m.test(env), /^INTERNAL_SECRET=.{16,}$/m.test(env) ? 'present (16+ chars, value redacted)' : 'MISSING/short');
  check('.env has ADMIN_EMAIL', /^ADMIN_EMAIL=\s*\S+/m.test(env), /^ADMIN_EMAIL=\s*\S+/m.test(env) ? 'present (value redacted)' : 'MISSING');
}

// ─── DB ───────────────────────────────────────────────────────────────────────
try {
  const out = execSync('ss -tlnp 2>/dev/null | grep -c ":5432 " || true', { encoding: 'utf8' }).trim();
  check('PostgreSQL on :5432', out !== '0', out === '0' ? 'down — run: bash start-dev-postgres.sh' : 'listening');
} catch { check('PostgreSQL on :5432', null, 'cannot check'); }

// ─── Dev/game servers ─────────────────────────────────────────────────────────
function portUp(port: string) {
  try { return execSync(`ss -tlnp 2>/dev/null | grep -c ":${port} " || true`, { encoding: 'utf8' }).trim() !== '0'; }
  catch { return false; }
}
check('Dev server on :3000', portUp('3000'), portUp('3000') ? 'listening' : 'down — run: bash start-dev-server.sh');
check('Game-server on :3001', portUp('3001'), portUp('3001') ? 'listening' : 'down — run: bash start-game-server.sh');

// ─── Git sync (catches force-push divergence) ────────────────────────────────
try {
  execSync('git fetch origin 2>/dev/null', { encoding: 'utf8' });
  const local = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const remote = execSync('git rev-parse origin/main', { encoding: 'utf8' }).trim();
  const inSync = local === remote;
  check('Git: local == remote (force-push detector)', inSync, inSync ? 'in sync' : `DIVERGED — local ${local.slice(0,8)} ≠ remote ${remote.slice(0,8)}. A force-push may have reverted your work. Investigate: git log origin/main..HEAD --oneline`);
  if (!inSync) {
    const behind = execSync('git rev-list --count HEAD..origin/main 2>/dev/null || echo 0', { encoding: 'utf8' }).trim();
    const ahead = execSync('git rev-list --count origin/main..HEAD 2>/dev/null || echo 0', { encoding: 'utf8' }).trim();
    check('  ↳ details', null, `${ahead} unpushed local / ${behind} remote-not-pulled`);
  }
} catch { check('Git sync', null, 'cannot check (not a git repo?)'); }

// ─── Output ───────────────────────────────────────────────────────────────────
console.log('\n━━━ Launch Readiness Checklist ━━━\n');
const pass = checks.filter(c => c.status === '✅').length;
const fail = checks.filter(c => c.status === '❌').length;
const warn = checks.filter(c => c.status === '⚠️').length;
const maxName = Math.max(...checks.map(c => c.name.length));
for (const c of checks) {
  console.log(`  ${c.status}  ${c.name.padEnd(maxName)}  ${c.detail}`);
}
console.log(`\n  ${pass} pass · ${fail} fail · ${warn} warn`);
if (fail > 0) { console.log('\n❌ Launch BLOCKED — fix the ❌ items first.\n'); process.exit(1); }
console.log('\n✅ All concrete checks pass. (Sign-off on signing certs + production deploy target still needed manually.)\n');
process.exit(0);
