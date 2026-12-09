#!/usr/bin/env bun
// ============================================================================
// NaagMoney — Load Test Script
// ============================================================================
// Spins up N fake WebSocket clients that authenticate, join an arena, and
// send random input — simulating real players. Measures:
//   - Connection success rate
//   - Auth/Join success rate
//   - Snapshot arrival rate + latency
//   - Server tick time (from /health)
//   - Active arena player count (from /stats)
//
// REQUIREMENTS:
//   1. Game server running on localhost:3001 with LOAD_TEST_MODE=true
//      (set in .env: LOAD_TEST_MODE=true)
//   2. Arena exists (or will be created on first join)
//
// USAGE:
//   bun scripts/load-test-970.ts                          # 970 players, 60s
//   bun scripts/load-test-970.ts --players 300 --duration 30  # 300 players, 30s
//   bun scripts/load-test-970.ts --players 100 --arena tier-1:SA
// ============================================================================

const WS_URL = 'ws://localhost:3001';
const STATS_URL = 'http://localhost:3001/stats';
const HEALTH_URL = 'http://localhost:3001/health';

// ── Parse args ──────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
let playerCount = 970;
let durationSec = 60;
let arenaId = 'tier-1:SA';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--players' && args[i + 1]) { playerCount = parseInt(args[i + 1]); i++; }
  if (args[i] === '--duration' && args[i + 1]) { durationSec = parseInt(args[i + 1]); i++; }
  if (args[i] === '--arena' && args[i + 1]) { arenaId = args[i + 1]; i++; }
}

// ── Protocol constants ─────────────────────────────────────────────────────
const OP_AUTH = 0x01;
const OP_AUTH_OK = 0x02;
const OP_JOIN = 0x10;
const OP_JOINED = 0x11;
const OP_INPUT = 0x20;
const OP_SNAPSHOT = 0x21;

function buildAuthMsg(token: string): ArrayBuffer {
  const enc = new TextEncoder();
  const tokenBytes = enc.encode(token);
  const buf = new ArrayBuffer(1 + 2 + tokenBytes.length);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint8(0, OP_AUTH);
  dv.setUint16(1, tokenBytes.length, true);
  u8.set(tokenBytes, 3);
  return buf;
}

function buildJoinMsg(arena: string): ArrayBuffer {
  const enc = new TextEncoder();
  const idBytes = enc.encode(arena);
  const buf = new ArrayBuffer(1 + 1 + idBytes.length);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint8(0, OP_JOIN);
  dv.setUint8(1, idBytes.length);
  u8.set(idBytes, 2);
  return buf;
}

function buildInputMsg(angle: number, boost: boolean, seq: number): ArrayBuffer {
  const buf = new ArrayBuffer(1 + 4 + 1 + 4);
  const dv = new DataView(buf);
  dv.setUint8(0, OP_INPUT);
  dv.setFloat32(1, angle, true);
  dv.setUint8(5, boost ? 1 : 0);
  dv.setUint32(6, seq, true);
  return buf;
}

// ── Stats tracking ─────────────────────────────────────────────────────────
const stats = {
  connected: 0,
  authed: 0,
  joined: 0,
  snapshotsReceived: 0,
  totalSnapshotBytes: 0,
  snapshotTimestamps: [] as number[],
  errors: 0,
  disconnected: 0,
};

// ── Test client ────────────────────────────────────────────────────────────
class TestClient {
  ws: WebSocket | null = null;
  id: number;
  token: string;
  arena: string;
  authed = false;
  joined = false;
  inputSeq = 0;
  inputInterval: ReturnType<typeof setInterval> | null = null;
  lastSnapshotTime = 0;
  snapshotLatencies: number[] = [];

  constructor(id: number, arena: string) {
    this.id = id;
    this.arena = arena;
    this.token = `LOAD_LOAD-${String(id).padStart(3, '0')}:Bot${id}:US`;
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(`${WS_URL}`);
        this.ws.binaryType = 'arraybuffer';

        this.ws.onopen = () => {
          stats.connected++;
          // Send AUTH immediately
          this.ws!.send(buildAuthMsg(this.token));
          resolve();
        };

        this.ws.onmessage = (event) => {
          const buf = new DataView(event.data as ArrayBuffer);
          const op = buf.getUint8(0);

          if (op === OP_AUTH_OK && !this.authed) {
            this.authed = true;
            stats.authed++;
            // Send JOIN immediately after auth
            this.ws!.send(buildJoinMsg(this.arena));
          } else if (op === OP_JOINED && !this.joined) {
            this.joined = true;
            stats.joined++;
            // Start sending random input at 30Hz
            this.inputInterval = setInterval(() => {
              if (this.ws?.readyState === 1) {
                const angle = Math.random() * Math.PI * 2;
                const boost = Math.random() < 0.1;
                this.ws.send(buildInputMsg(angle, boost, this.inputSeq++));
              }
            }, 33); // ~30Hz
          } else if (op === OP_SNAPSHOT) {
            stats.snapshotsReceived++;
            stats.totalSnapshotBytes += (event.data as ArrayBuffer).byteLength;
            const now = performance.now();
            if (this.lastSnapshotTime > 0) {
              this.snapshotLatencies.push(now - this.lastSnapshotTime);
              if (this.snapshotLatencies.length > 100) this.snapshotLatencies.shift();
            }
            this.lastSnapshotTime = now;
          }
        };

        this.ws.onerror = () => {
          stats.errors++;
          if (!this.authed) reject(new Error('Connection failed'));
        };

        this.ws.onclose = () => {
          stats.disconnected++;
          if (this.inputInterval) clearInterval(this.inputInterval);
        };

        // Timeout if auth doesn't arrive
        setTimeout(() => {
          if (!this.authed) reject(new Error('Auth timeout'));
        }, 5000);
      } catch (err) {
        reject(err);
      }
    });
  }

  disconnect() {
    if (this.inputInterval) clearInterval(this.inputInterval);
    if (this.ws) this.ws.close();
  }
}

// ── Server stats fetcher ──────────────────────────────────────────────────
async function fetchServerStats(): Promise<any> {
  try {
    const [healthRes, statsRes] = await Promise.all([
      fetch(HEALTH_URL, { signal: AbortSignal.timeout(2000) }),
      fetch(STATS_URL, { signal: AbortSignal.timeout(2000) }),
    ]);
    const health = healthRes.ok ? await healthRes.json() : null;
    const stats = statsRes.ok ? await statsRes.json() : null;
    return { health, stats };
  } catch {
    return { health: null, stats: null };
  }
}

// ── Main ───────────────────────────────────────────────────────────────────
console.log('═══════════════════════════════════════════════════════════════');
console.log('  NaagMoney — Load Test');
console.log('═══════════════════════════════════════════════════════════════');
console.log(`  Players:  ${playerCount}`);
console.log(`  Duration: ${durationSec}s`);
console.log(`  Arena:    ${arenaId}`);
console.log(`  WS URL:   ${WS_URL}`);
console.log(`  Make sure LOAD_TEST_MODE=true is set in the game server .env`);
console.log('═══════════════════════════════════════════════════════════════');
console.log('');

// ── Pre-test server check ───────────────────────────────────────────────────
console.log('[pre-check] Probing game server...');
const preCheck = await fetchServerStats();
if (preCheck.health) {
  console.log(`[pre-check] ✅ Game server online: ${JSON.stringify(preCheck.health)}`);
} else {
  console.log('[pre-check] ❌ Game server not reachable on localhost:3001');
  console.log('           Start it with: LOAD_TEST_MODE=true bun mini-services/game-server/index.ts');
  process.exit(1);
}
console.log('');

// ── Connect clients in batches of 50 ───────────────────────────────────────
const clients: TestClient[] = [];
const batchSize = 50;
const batchDelay = 500; // 500ms between batches

console.log(`[connect] Connecting ${playerCount} clients in batches of ${batchSize}...`);

for (let batch = 0; batch < Math.ceil(playerCount / batchSize); batch++) {
  const batchStart = batch * batchSize;
  const batchEnd = Math.min(batchStart + batchSize, playerCount);
  const batchClients: Promise<void>[] = [];

  for (let i = batchStart; i < batchEnd; i++) {
    const client = new TestClient(i + 1, arenaId);
    clients.push(client);
    batchClients.push(client.connect().catch(() => {}));
  }

  await Promise.all(batchClients);
  process.stdout.write(`\r[connect] Batch ${batch + 1}/${Math.ceil(playerCount / batchSize)}: ${stats.connected}/${playerCount} connected, ${stats.authed} authed, ${stats.joined} joined`);

  if (batch + 1 < Math.ceil(playerCount / batchSize)) {
    await new Promise(r => setTimeout(r, batchDelay));
  }
}

console.log('');
console.log(`[connect] Phase complete: ${stats.connected} connected, ${stats.authed} authed, ${stats.joined} joined, ${stats.errors} errors`);
console.log('');

// ── Steady-state monitoring ─────────────────────────────────────────────────
console.log(`[monitor] Running for ${durationSec}s...`);
console.log('');

const monitorInterval = setInterval(async () => {
  const elapsed = Math.round((Date.now() - startTime) / 1000);
  const snapRate = stats.snapshotsReceived / Math.max(1, elapsed);
  const avgSnapSize = stats.snapshotsReceived > 0
    ? Math.round(stats.totalSnapshotBytes / stats.snapshotsReceived)
    : 0;

  // Fetch live server stats
  const serverStats = await fetchServerStats();
  let arenaCount = 0;
  let playerCountLive = 0;
  if (serverStats.stats) {
    for (const [arena, s] of Object.entries(serverStats.stats)) {
      arenaCount++;
      playerCountLive += (s as any).players || 0;
    }
  }

  console.log(`[monitor] t=${elapsed}s | clients: ${stats.connected} connected, ${stats.joined} joined | snapshots: ${stats.snapshotsReceived} (${snapRate.toFixed(0)}/s, ${avgSnapSize}B avg) | server: ${arenaCount} arenas, ${playerCountLive} players | errors: ${stats.errors}`);
}, 5000);

const startTime = Date.now();

// ── Wait for duration ──────────────────────────────────────────────────────
await new Promise(r => setTimeout(r, durationSec * 1000));
clearInterval(monitorInterval);

// ── Final report ───────────────────────────────────────────────────────────
const elapsedSec = (Date.now() - startTime) / 1000;
const snapRate = stats.snapshotsReceived / Math.max(1, elapsedSec);
const avgSnapSize = stats.snapshotsReceived > 0
  ? Math.round(stats.totalSnapshotBytes / stats.snapshotsReceived)
  : 0;

// Calculate snapshot latency stats
let latP50 = 0, latP95 = 0, latP99 = 0;
const allLats = clients.flatMap(c => c.snapshotLatencies).sort((a, b) => a - b);
if (allLats.length > 0) {
  latP50 = allLats[Math.floor(allLats.length * 0.5)];
  latP95 = allLats[Math.floor(allLats.length * 0.95)];
  latP99 = allLats[Math.floor(allLats.length * 0.99)];
}

const bandwidthKBps = (snapRate * avgSnapSize) / 1024;
const bandwidthMbps = (bandwidthKBps * 8) / 1000;

console.log('');
console.log('═══════════════════════════════════════════════════════════════');
console.log('  LOAD TEST RESULTS');
console.log('═══════════════════════════════════════════════════════════════');
console.log('');
console.log('  Connection Stats:');
console.log(`    Target players:     ${playerCount}`);
console.log(`    Connected:          ${stats.connected} (${((stats.connected / playerCount) * 100).toFixed(1)}%)`);
console.log(`    Authenticated:      ${stats.authed} (${((stats.authed / playerCount) * 100).toFixed(1)}%)`);
console.log(`    Joined arena:       ${stats.joined} (${((stats.joined / playerCount) * 100).toFixed(1)}%)`);
console.log(`    Disconnected:       ${stats.disconnected}`);
console.log(`    Errors:             ${stats.errors}`);
console.log('');
console.log('  Snapshot Stats:');
console.log(`    Total snapshots:    ${stats.snapshotsReceived}`);
console.log(`    Rate:               ${snapRate.toFixed(1)}/s (expected: ${stats.joined * 20}/s at 20Hz)`);
console.log(`    Avg size:           ${avgSnapSize} bytes`);
console.log(`    Bandwidth:          ${bandwidthKBps.toFixed(0)} KB/s = ${bandwidthMbps.toFixed(1)} Mbps`);
console.log('');
console.log('  Snapshot Latency (time between consecutive snapshots per client):');
console.log(`    p50:                ${latP50.toFixed(1)}ms (expected: ~50ms at 20Hz)`);
console.log(`    p95:                ${latP95.toFixed(1)}ms`);
console.log(`    p99:                ${latP99.toFixed(1)}ms`);
console.log('');
console.log('  Server Stats (final):');
const finalStats = await fetchServerStats();
if (finalStats.stats) {
  for (const [arena, s] of Object.entries(finalStats.stats)) {
    console.log(`    ${arena}: ${(s as any).players} players / ${(s as any).maxPlayers} max`);
  }
}
console.log('');
console.log('  Verdict:');
const allJoined = stats.joined === playerCount;
const snapRateOK = snapRate >= stats.joined * 15; // at least 15Hz (75% of 20Hz)
const latOK = latP95 <= 100; // p95 under 100ms
const errorsOK = stats.errors < playerCount * 0.05; // <5% error rate

if (allJoined && snapRateOK && latOK && errorsOK) {
  console.log('    ✅ PASS — server handles this player count without degradation');
} else {
  console.log('    ❌ FAIL — issues detected:');
  if (!allJoined) console.log(`       Only ${stats.joined}/${playerCount} players joined`);
  if (!snapRateOK) console.log(`       Snapshot rate ${snapRate.toFixed(1)}/s is below 15Hz threshold`);
  if (!latOK) console.log(`       p95 latency ${latP95.toFixed(1)}ms exceeds 100ms`);
  if (!errorsOK) console.log(`       Error rate ${(stats.errors / playerCount * 100).toFixed(1)}% exceeds 5%`);
}
console.log('');
console.log('═══════════════════════════════════════════════════════════════');

// ── Cleanup ────────────────────────────────────────────────────────────────
console.log('[cleanup] Disconnecting all clients...');
for (const client of clients) {
  client.disconnect();
}
console.log('[cleanup] Done.');
process.exit(0);
