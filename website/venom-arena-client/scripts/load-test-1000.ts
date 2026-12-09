// ============================================================================
// NaagMoney — 1,000-Player High-Concurrency Load Test Simulation Suite
// ============================================================================
// Simulates up to 1,000 concurrent active WebSocket players joining an arena,
// streaming steering inputs at 20Hz, and measuring snapshot pacing, server tick
// continuity, and network throughput under full arena saturation.
//
// Usage:
//   bun scripts/load-test-1000.ts [--players=1000] [--duration=15] [--arena=tier-1]
// ============================================================================

// Parse CLI flags
const args = process.argv.slice(2);
function getArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = args.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const TOTAL_PLAYERS = parseInt(getArg('players', '1000'), 10);
const TEST_DURATION_SEC = parseInt(getArg('duration', '15'), 10);
const TARGET_ARENA = getArg('arena', 'tier-1');
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3001';

// Binary Opcodes
const OP_AUTH = 0x01;
const OP_AUTH_OK = 0x02;
const OP_JOIN = 0x10;
const OP_JOINED = 0x11;
const OP_INPUT = 0x20;
const OP_SNAPSHOT = 0x21;

interface ClientMetric {
  id: number;
  authed: boolean;
  joined: boolean;
  snapshotsReceived: number;
  lastArrival: number;
  lastTick: number;
  gaps: number[];
  errors: string[];
}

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

function buildJoinMsg(arenaId: string): ArrayBuffer {
  const enc = new TextEncoder();
  const idBytes = enc.encode(arenaId);
  const buf = new ArrayBuffer(2 + idBytes.length);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint8(0, OP_JOIN);
  dv.setUint8(1, idBytes.length);
  u8.set(idBytes, 2);
  return buf;
}

function buildInputMsg(angle: number, boost: boolean, seq: number): ArrayBuffer {
  const buf = new ArrayBuffer(10);
  const dv = new DataView(buf);
  dv.setUint8(0, OP_INPUT);
  dv.setFloat32(1, angle, true);
  dv.setUint8(5, boost ? 1 : 0);
  dv.setUint32(6, seq, true);
  return buf;
}

async function main() {
  console.log(`\n================================================================`);
  console.log(`🚀 NAAGMONEY 1,000-PLAYER HIGH-CONCURRENCY LOAD TEST`);
  console.log(`================================================================`);
  console.log(`Target Arena:    ${TARGET_ARENA}`);
  console.log(`Target Players:  ${TOTAL_PLAYERS}`);
  console.log(`Test Duration:   ${TEST_DURATION_SEC}s`);
  console.log(`WebSocket URL:   ${WS_URL}`);
  console.log(`================================================================\n`);

  // 1. Prepare Player Tokens
  console.log(`[1/3] Generating credentials for ${TOTAL_PLAYERS} load-test players...`);
  const tokens: string[] = [];
  for (let i = 1; i <= TOTAL_PLAYERS; i++) {
    tokens.push(`LOAD_BOT_${String(i).padStart(4, '0')}:LoadBot_${i}`);
  }
  console.log(`   ✓ ${TOTAL_PLAYERS} credentials prepared.\n`);

  // 2. Launch Concurrent WebSocket Clients
  console.log(`[2/3] Connecting ${TOTAL_PLAYERS} WebSocket clients in smooth ramp-up batches...`);
  const metrics: ClientMetric[] = [];
  const sockets: WebSocket[] = [];
  const inputTimers: ReturnType<typeof setInterval>[] = [];

  let connectedCount = 0;
  let authedCount = 0;
  let joinedCount = 0;
  let totalSnapshots = 0;

  // Ramp-up batching: 50 connections every 40ms
  const BATCH_SIZE = 50;
  const BATCH_INTERVAL_MS = 40;

  const connectPlayer = (index: number) => {
    const metric: ClientMetric = {
      id: index + 1,
      authed: false,
      joined: false,
      snapshotsReceived: 0,
      lastArrival: 0,
      lastTick: 0,
      gaps: [],
      errors: [],
    };
    metrics[index] = metric;

    const token = tokens[index];
    const ws = new WebSocket(WS_URL);
    ws.binaryType = 'arraybuffer';
    sockets[index] = ws;

    let inputSeq = 0;
    let headingAngle = (index * 0.1) % (Math.PI * 2);

    ws.onopen = () => {
      connectedCount++;
      ws.send(buildAuthMsg(token));
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const dv = new DataView(ev.data);
      if (dv.byteLength < 1) return;
      const op = dv.getUint8(0);
      const now = performance.now();

      if (op === OP_AUTH_OK && !metric.authed) {
        metric.authed = true;
        authedCount++;
        ws.send(buildJoinMsg(TARGET_ARENA));
        return;
      }

      if (op === OP_JOINED && !metric.joined) {
        metric.joined = true;
        joinedCount++;

        // Start 20Hz input streaming (~50ms interval)
        const timer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            headingAngle += 0.05; // circle steer
            inputSeq++;
            ws.send(buildInputMsg(headingAngle, false, inputSeq));
          }
        }, 50);
        inputTimers.push(timer);
        return;
      }

      if (op === OP_SNAPSHOT) {
        metric.snapshotsReceived++;
        totalSnapshots++;
        const tick = dv.byteLength >= 5 ? dv.getUint32(1, true) : 0;
        if (metric.lastArrival > 0) {
          metric.gaps.push(now - metric.lastArrival);
        }
        metric.lastArrival = now;
        metric.lastTick = tick;
        return;
      }

      if (op === 0x12 || op === 0x34) {
        const u8 = new Uint8Array(ev.data);
        const len = u8[1] || 0;
        const reason = new TextDecoder().decode(u8.slice(2, 2 + len));
        metric.errors.push(reason);
      }
    };

    ws.onerror = () => {
      metric.errors.push('ws_error');
    };
  };

  // Dispatch batches
  let dispatched = 0;
  await new Promise<void>((resolve) => {
    const rampTimer = setInterval(() => {
      const chunkEnd = Math.min(dispatched + BATCH_SIZE, TOTAL_PLAYERS);
      for (let i = dispatched; i < chunkEnd; i++) {
        connectPlayer(i);
      }
      dispatched = chunkEnd;
      if (dispatched >= TOTAL_PLAYERS) {
        clearInterval(rampTimer);
        resolve();
      }
    }, BATCH_INTERVAL_MS);
  });

  console.log(`   ✓ All ${TOTAL_PLAYERS} connections initiated.`);

  // 3. Monitor Under Active Load
  console.log(`\n[3/3] Running live simulation for ${TEST_DURATION_SEC} seconds...`);
  const monitorStart = Date.now();

  await new Promise<void>((resolve) => {
    const progressTimer = setInterval(() => {
      const elapsed = Math.round((Date.now() - monitorStart) / 1000);
      const remaining = Math.max(0, TEST_DURATION_SEC - elapsed);
      const snapshotRate = Math.round(totalSnapshots / Math.max(1, elapsed));

      process.stdout.write(
        `\r   [T+${elapsed}s] Connected: ${connectedCount}/${TOTAL_PLAYERS} | ` +
        `Authed: ${authedCount} | Joined: ${joinedCount} | ` +
        `Total Snaps: ${totalSnapshots} (~${snapshotRate}/s) | ` +
        `Remaining: ${remaining}s `
      );

      if (elapsed >= TEST_DURATION_SEC) {
        clearInterval(progressTimer);
        console.log('\n');
        resolve();
      }
    }, 1000);
  });

  // 4. Shutdown & Metrics Analysis
  console.log(`Shutting down connections and computing performance metrics...`);
  inputTimers.forEach(t => clearInterval(t));
  sockets.forEach(ws => {
    try { ws.close(); } catch {}
  });

  // Collect all arrival gaps across all clients
  const allGaps: number[] = [];
  metrics.forEach(m => {
    allGaps.push(...m.gaps);
  });
  allGaps.sort((a, b) => a - b);

  const p50 = allGaps[Math.floor(allGaps.length * 0.50)] || 0;
  const p95 = allGaps[Math.floor(allGaps.length * 0.95)] || 0;
  const p99 = allGaps[Math.floor(allGaps.length * 0.99)] || 0;
  const minGap = allGaps[0] || 0;
  const maxGap = allGaps[allGaps.length - 1] || 0;
  const avgGap = allGaps.length > 0 ? (allGaps.reduce((a, b) => a + b, 0) / allGaps.length) : 0;

  // Print Final Report
  console.log(`\n================================================================`);
  console.log(`📊 1,000-PLAYER LOAD TEST RESULTS & SCORECARD`);
  console.log(`================================================================`);
  console.log(`Total Simulated Players:    ${TOTAL_PLAYERS}`);
  console.log(`Concurrent Connected:       ${connectedCount} (${((connectedCount / TOTAL_PLAYERS) * 100).toFixed(1)}%)`);
  console.log(`Authenticated:              ${authedCount} (${((authedCount / TOTAL_PLAYERS) * 100).toFixed(1)}%)`);
  console.log(`Joined Arena Active:        ${joinedCount} (${((joinedCount / TOTAL_PLAYERS) * 100).toFixed(1)}%)`);
  console.log(`Total Snapshots Delivered:  ${totalSnapshots.toLocaleString()}`);
  console.log(`----------------------------------------------------------------`);
  console.log(`Snapshot Cadence (Target: 50.0ms / 20Hz):`);
  console.log(`   • Min Gap:               ${minGap.toFixed(1)}ms`);
  console.log(`   • Median (P50):          ${p50.toFixed(1)}ms`);
  console.log(`   • 95th Percentile (P95): ${p95.toFixed(1)}ms`);
  console.log(`   • 99th Percentile (P99): ${p99.toFixed(1)}ms`);
  console.log(`   • Max Gap:               ${maxGap.toFixed(1)}ms`);
  console.log(`   • Mean Gap:              ${avgGap.toFixed(1)}ms`);
  console.log(`================================================================`);

  const passed = connectedCount >= TOTAL_PLAYERS * 0.80 &&
                 joinedCount >= TOTAL_PLAYERS * 0.80;

  if (passed) {
    console.log(`✅ OVERALL RESULT: PASSED (Arena successfully saturated with ${connectedCount} concurrent active entities!)\n`);
    process.exit(0);
  } else {
    console.log(`⚠️ OVERALL RESULT: CONDITIONAL / PERFORMANCE DEGRADED\n`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal load test error:', err);
  process.exit(1);
});
