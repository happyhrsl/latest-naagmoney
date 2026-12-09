import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..');
const failures: string[] = [];

function read(path: string) {
  return readFileSync(join(root, path), 'utf8');
}
function check(ok: boolean, message: string) {
  if (!ok) failures.push(message);
}

const fleetDir = join(root, 'deploy/k8s');
const fleetFiles = readdirSync(fleetDir).filter((name) => name.endsWith('.yaml'));
const fleet = fleetFiles.map((name) => ({ name, text: read(`deploy/k8s/${name}`) }));
const gameFleet = fleet.find((f) => f.name === '03-game-server-fleet.yaml')?.text ?? '';
const ingress = fleet.find((f) => f.name === '04-gateway-ingress.yaml')?.text ?? '';
const redis = fleet.find((f) => f.name === '02-redis.yaml')?.text ?? '';
const migration = fleet.find((f) => f.name === '07-database-migration-job.yaml')?.text ?? '';

check(fleetFiles.length >= 5, 'Expected the complete Kubernetes manifest set in deploy/k8s.');
check(!!migration, 'Production database migration Job manifest is required.');
check(/kind:\s+Job/.test(migration), 'Database migration manifest must be a Kubernetes Job.');
check(/prisma migrate deploy/.test(migration), 'Database migration Job must use prisma migrate deploy.');
check(/key:\s+database-url/.test(migration), 'Database migration Job must source DATABASE_URL from fleet-secrets.');
check(!/image:\s+[^\n]+:(latest|dev|main)\b/i.test(migration), 'Database migration Job must not use a mutable image tag.');
check(!fleet.some(({ text }) => /image:\s+[^\n]+:(latest|dev|main)\b/i.test(text)), 'Kubernetes manifests must not deploy mutable latest/dev/main image tags.');
check(!fleet.some(({ text }) => /REDIS_URL\s*\n\s*value:\s*/.test(text)), 'REDIS_URL must come from a Kubernetes Secret, not an inline value.');
check(/name:\s+REDIS_URL[\s\S]{0,250}secretKeyRef:[\s\S]{0,120}key:\s+redis-url/.test(gameFleet), 'Game-server Redis URL must be sourced from fleet-secrets/redis-url.');
check(/name:\s+DATABASE_URL[\s\S]{0,250}secretKeyRef:[\s\S]{0,120}key:\s+database-url/.test(ingress), 'Gateway DATABASE_URL must be sourced from fleet-secrets/database-url.');
check(/name:\s+INTERNAL_SECRET[\s\S]{0,250}secretKeyRef:[\s\S]{0,120}key:\s+internal-secret/.test(ingress), 'Gateway INTERNAL_SECRET must be sourced from fleet-secrets/internal-secret.');

const serverIds = [...gameFleet.matchAll(/name:\s+SERVER_ID\n\s+value:\s+"([^"]+)"/g)].map((m) => m[1]);
const wsUrls = [...gameFleet.matchAll(/name:\s+PUBLIC_WS_URL\n\s+value:\s+"([^"]+)"/g)].map((m) => m[1]);
const publicHosts = [...gameFleet.matchAll(/name:\s+PUBLIC_HOST\n\s+value:\s+"([^"]+)"/g)].map((m) => m[1]);
check(serverIds.length >= 2, 'At least two independently addressable game-server slots are required.');
check(serverIds.length === wsUrls.length, `Every SERVER_ID must have exactly one PUBLIC_WS_URL (ids=${serverIds.length}, endpoints=${wsUrls.length}).`);
check(serverIds.length === publicHosts.length, `Every SERVER_ID must have exactly one PUBLIC_HOST (ids=${serverIds.length}, hosts=${publicHosts.length}).`);
check(new Set(serverIds).size === serverIds.length, `Duplicate SERVER_ID values detected: ${serverIds.join(', ')}`);
check(new Set(wsUrls).size === wsUrls.length, `Duplicate PUBLIC_WS_URL values detected: ${wsUrls.join(', ')}`);
check(new Set(publicHosts).size === publicHosts.length, `Duplicate PUBLIC_HOST values detected: ${publicHosts.join(', ')}`);
check(wsUrls.every((url) => url.startsWith('wss://')), 'Every production public game endpoint must use WSS.');
check(wsUrls.every((url) => {
  try { return new URL(url).hostname.length > 0; } catch { return false; }
}), 'Every production public game endpoint must be a valid absolute WSS URL.');
check(publicHosts.every((host) => /^[a-z0-9.-]+$/i.test(host) && host.includes('.')), 'Every PUBLIC_HOST must be a DNS hostname.');

for (const host of publicHosts) {
  const escaped = host.replace(/[.*+?^{}()|[\\]\\]/g, '\\$&');
  check(new RegExp(`host:\\s+${escaped}\\b`).test(ingress), `Ingress must expose game-server PUBLIC_HOST ${host}.`);
}

check(/path:\s+\/health/.test(gameFleet), 'Game-server liveness probe must use /health.');
check(/path:\s+\/ready/.test(gameFleet), 'Game-server readiness probe must use /ready.');
check(/preStop:[\s\S]{0,300}\/drain/.test(gameFleet), 'Game-server deployments must initiate graceful drain before termination.');
check(/proxy-read-timeout:\s+"3600"/.test(ingress), 'Ingress must allow long-lived WebSocket connections.');
check(/websocket-services:[^\n]*game-server-asia-1/.test(ingress), 'Ingress must expose the game-server WebSocket services.');

const serviceNames = [...gameFleet.matchAll(/kind:\s+Service[\s\S]{0,180}?name:\s+(game-server-[^\s]+)/g)].map((m) => m[1]);
for (const service of serviceNames) {
  check(ingress.includes(service), `Ingress must reference game-server service ${service}.`);
}

check(/podAntiAffinity:[\s\S]{0,500}topologyKey:\s+kubernetes.io\/hostname/.test(gameFleet), 'Game-server slots must use node anti-affinity.');
check(/topologySpreadConstraints:[\s\S]{0,500}topologyKey:\s+kubernetes.io\/hostname/.test(ingress), 'Gateway replicas must use topology spreading.');
check(/NOT an HA Redis deployment/i.test(redis), 'Reference Redis manifest must explicitly remain marked non-HA.');

const config = read('venom-arena-server/src/lib/snake/config.ts');
const cap = config.match(/export const ONLINE_ARENA_PLAYER_CAP\s*=\s*(\d+)/)?.[1];
check(cap === '200', `Expected launch-safe ONLINE_ARENA_PLAYER_CAP=200, found ${cap ?? 'missing'}.`);
const index = read('venom-arena-server/src/game-server/index.ts');
check(/if \(realCount >= ARENA_SCALING_THRESHOLD\)/.test(index), 'Performance-based sibling scaling trigger is missing.');
check(/claimArenaOwnership\(siblingShardId, SERVER_ID\)/.test(index), 'Sibling arena ownership must be claimed before simulation starts.');
check(/url\.pathname === '\/ready'/.test(index), 'Game server /ready endpoint is missing.');
check(/url\.pathname === '\/drain' && req\.method === 'POST'/.test(index), 'Authenticated game-server drain endpoint is missing.');

if (failures.length) {
  console.error('PRODUCTION MANIFEST VALIDATION: FAIL');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('PRODUCTION MANIFEST VALIDATION: PASS');
console.log(`- Kubernetes YAML files checked: ${fleetFiles.length}`);
console.log(`- Unique game-server IDs: ${serverIds.length}`);
console.log(`- Unique WSS endpoints: ${wsUrls.length}`);
console.log(`- Independently addressable hosts: ${publicHosts.length}`);
console.log(`- Launch-safe arena cap: ${cap}`);
console.log('- Secrets, probes, graceful drain, WSS, Redis contract, and ownership checks passed.');
