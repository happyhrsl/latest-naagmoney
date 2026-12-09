#!/usr/bin/env bun
/** Repository-only production release preflight. Exit 1 on a release blocker. */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
const ROOT = process.cwd();
const checks: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const runCheck = (label: string, script: string[]) => {
  const result = Bun.spawnSync(script, { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
  const stdout = new TextDecoder().decode(result.stdout).trim();
  const stderr = new TextDecoder().decode(result.stderr).trim();
  check(result.exitCode === 0, label, result.exitCode === 0 ? stdout || 'validation passed' : stderr || stdout || `exit code ${result.exitCode}`);
};
const exists = (p: string) => existsSync(join(ROOT, p));

check('Prisma schema exists', exists('prisma/schema.prisma'), 'prisma/schema.prisma');
const migrationsDir = join(ROOT, 'prisma/migrations');
const migrations = exists('prisma/migrations') ? readdirSync(migrationsDir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : [];
check('Reviewed Prisma migration history exists', migrations.length > 0, `${migrations.length} migration director${migrations.length === 1 ? 'y' : 'ies'}`);
check('Migration files are non-empty', migrations.length > 0 && migrations.every(name => { const sql = join(migrationsDir, name, 'migration.sql'); return existsSync(sql) && readFileSync(sql, 'utf8').trim().length > 0; }), 'all migration.sql files present');

const compose = read('docker-compose.yml');
check('Compose uses migration gate', /command:\s*\["bunx",\s*"prisma",\s*"migrate",\s*"deploy"\]/.test(compose), 'migrate service runs prisma migrate deploy');
check('Web depends on migration completion', /migrate:\s*[\s\S]{0,120}condition:\s*service_completed_successfully/.test(compose), 'web waits for migration service');
check('Compose has no db push', !/\bprisma\s+db\s+push\b/.test(compose), 'no production db push');

const deploy = read('scripts/deploy/deploy.sh');
check('VPS deployment uses migrate deploy', /prisma\s+migrate\s+deploy/.test(deploy), 'deployment script applies reviewed migrations');
check('VPS deployment has no db push', !/\bprisma\s+db\s+push\b/.test(deploy), 'no production db push');
const entrypoint = read('docker-entrypoint.sh');
check('Application startup does not mutate schema', !/\bprisma\s+(db\s+push|migrate\s+dev|migrate\s+reset)\b/.test(entrypoint), 'startup is migration-read-only');

const k8sDir = join(ROOT, '../deploy/k8s');
const k8sFiles = readdirSync(k8sDir).filter(f => f.endsWith('.yaml'));
const k8s = k8sFiles.map(f => readFileSync(join(k8sDir, f), 'utf8')).join('\n');
check('Kubernetes has no mutable image tags', !/image:\s*[^\n]+:(latest|dev|main)\b/i.test(k8s), 'no latest/dev/main image tags');
check('Kubernetes migration Job exists', /kind:\s*Job[\s\S]{0,500}prisma migrate deploy/.test(k8s), 'migration Job present');
check('Declarative fleet inventory exists', exists('../deploy/k8s/fleet-slots.json'), 'fleet slot inventory present');
check('Deterministic fleet generator exists', exists('scripts/generate-fleet-slots.ts'), 'fleet slot generator present');
if (exists('scripts/generate-fleet-slots.ts')) {
  const generator = read('scripts/generate-fleet-slots.ts');
  check('Fleet generator supports deterministic check mode', /--check/.test(generator), 'generator exposes --check validation mode');
}
const fleetInventory = JSON.parse(read('../deploy/k8s/fleet-slots.json')) as {
  slots: Array<{ region: string; regionSlug: string; slot: string; publicHost: string }>;
};
const inventorySlots = Array.isArray(fleetInventory.slots) ? fleetInventory.slots : [];
check(
  'Fleet inventory has unique server IDs and hosts',
  inventorySlots.length > 0 &&
    new Set(inventorySlots.map(slot => `game-server-${slot.regionSlug}-${slot.slot}`)).size === inventorySlots.length &&
    new Set(inventorySlots.map(slot => slot.publicHost.toLowerCase())).size === inventorySlots.length,
  'fleet inventory identifiers and public hosts are unique'
);
for (const slot of inventorySlots) {
  const expectedId = `game-server-${slot.regionSlug}-${slot.slot}`;
  const expectedHost = slot.publicHost.toLowerCase();
  check(
    'Fleet inventory matches Kubernetes SERVER_ID ' + expectedId,
    k8s.includes(`SERVER_ID`) && k8s.includes(`value: "${expectedId}"`),
    'inventory SERVER_ID must exist in production manifests'
  );
  check(
    'Fleet inventory matches Kubernetes PUBLIC_HOST ' + expectedHost,
    k8s.includes(`PUBLIC_HOST`) && k8s.includes(`value: "${expectedHost}"`),
    'inventory PUBLIC_HOST must exist in production manifests'
  );
}
check('Fleet template retains required placeholders', ['${REGION}', '${REGION_SLUG}', '${SLOT}', '${RELEASE_TAG}', '${PUBLIC_HOST}'].every(token => read('../deploy/k8s/game-server-slot.yaml.tmpl').includes(token)), 'fleet slot template contains all required generation placeholders');
const packageJson = read('package.json');
check('Fleet slot validator is documented in package scripts', /\"check:fleet-slots\"\s*:\s*\"bun scripts\/generate-fleet-slots\.ts --check\"/.test(packageJson), 'fleet inventory validation command present');
check('Production release script is registered', /\"check:production-release\"\s*:\s*\"bun scripts\/production-release-preflight\.ts\"/.test(packageJson), 'production preflight command present');
if (/check:fleet-slots/.test(packageJson)) runCheck('Fleet inventory/template validation passes', ['bun', 'scripts/generate-fleet-slots.ts', '--check']);
check('Production rollback runbook exists', exists('../deploy/k8s/RELEASE-ROLLBACK.md'), 'immutable-release rollback procedure present');
check('Kubernetes monitoring manifest exists', exists('../deploy/k8s/06-monitoring.yaml'), 'monitoring manifest present');
if (exists('../deploy/k8s/06-monitoring.yaml')) {
  const monitoring = read('../deploy/k8s/06-monitoring.yaml');
  check('Monitoring alerts cover game-server down and readiness', /NaagMoneyGameServerDown/.test(monitoring) && /NaagMoneyGameServerNotReady/.test(monitoring), 'critical fleet availability alerts present');
  check('Monitoring uses production game-server metrics', /naagmoney_active_connections|naagmoney_tick/.test(monitoring), 'alerts reference game-server telemetry');
}
check('Kubernetes hardening manifest exists', exists('../deploy/k8s/05-production-hardening.yaml'), 'HPA/PDB/network policy manifest present');
check('Kubernetes reference Redis is marked non-HA', /single-node|not HA|non-HA/i.test(read('../deploy/k8s/02-redis.yaml') + read('../deploy/k8s/README.md')), 'reference Redis explicitly non-HA');
check('Kubernetes has no plaintext ws endpoint', !/ws:\/\/[\w.-]+/i.test(k8s), 'no plaintext ws:// endpoint');
check('Production game cap remains 200', /ONLINE_ARENA_PLAYER_CAP[^\n]*=\s*200/.test(read('../venom-arena-server/src/game-server/index.ts')), 'launch-safe real-player cap');
check('Distributed session refresh is atomic', /const refreshLua = \`[\\s\\S]*data\.sessionId !== ARGV\[1\][\\s\\S]*redis\.call\("set", KEYS\[1\]/.test(read('../venom-arena-server/src/lib/server-registry.ts')), 'session lock refresh uses atomic exact-session Lua guard');
check('Redis readiness waits for ready event', /this\.redis\.on\('ready', \(\) => \{[\\s\\S]*this\.isRedisConnected = true/.test(read('../venom-arena-server/src/lib/server-registry.ts')), 'fleet readiness is enabled only after Redis ready');

const envExample = read('.env.example');
check('Production example contains placeholders only', !/sk_live_(?!REPLACE)|whsec_(?!REPLACE)/.test(envExample), 'payment secrets are placeholders');
check('Production example requires WSS', /NEXT_PUBLIC_GAME_SERVER_URL=wss:\/\//.test(envExample), 'WSS endpoint required');

console.log('\n━━━ NaagMoney Production Release Preflight ━━━\n');
for (const c of checks) console.log(`  ${c.ok ? '✅' : '❌'}  ${c.name.padEnd(48)} ${c.detail}`);
const failed = checks.filter(c => !c.ok);
console.log(`\n  ${checks.length - failed.length} pass · ${failed.length} fail`);
if (failed.length) { console.log('\n❌ RELEASE BLOCKED — resolve repository gates first.\n'); process.exit(1); }
console.log('\n✅ Repository release gates pass. Cloud infrastructure and real-world validation remain external gates.\n');