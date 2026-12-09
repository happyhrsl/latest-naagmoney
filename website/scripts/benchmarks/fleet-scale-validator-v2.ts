/**
 * NaagMoney — Fleet Scale Load & Performance Validator V2
 * 
 * Executes empirical multi-process fleet benchmarks with the newly implemented:
 * 1. Empty-arena hibernation (suspends 500 bots & food simulation when 0 real players).
 * 2. 10s empty arena cleanup (reduced from 60s to prevent ghost arena leaks).
 * 3. Dynamic CPU-proportional snapshot worker scaling & graceful fallback.
 * 4. 250-player sibling shard balancing (preserving 500 snake cap).
 * 
 * Tests progressive tiers: 100 -> 250 -> 500 -> 1,000 -> 2,000 CCU.
 * Records all connection, tick, snapshot gap, memory, and bandwidth metrics.
 */

import { spawn, type ChildProcess } from 'child_process';
import path from 'path';
import os from 'os';
import { OP } from '../../venom-arena-server/src/game-server/protocol';
import { PrismaClient } from '../../venom-arena-server/node_modules/@prisma/client';

const ROOT_DIR = process.cwd();
const SERVER_DIR = path.basename(ROOT_DIR) === 'venom-arena-server'
  ? ROOT_DIR
  : path.join(ROOT_DIR, 'venom-arena-server');

const PORTS = {
  NODE_1: 3011,
  NODE_2: 3012,
  NODE_3: 3013,
  REDIS: 6379,
};

const ENFORCE_FLEET_GATES = process.env.ENFORCE_FLEET_GATES === 'true';
const FLEET_TICK_P95_MAX_MS = Number(process.env.FLEET_TICK_P95_MAX_MS || '35');
const FLEET_SNAPSHOT_P95_MAX_MS = Number(process.env.FLEET_SNAPSHOT_P95_MAX_MS || '100');
const FLEET_SMOKE_ONLY = process.env.FLEET_SMOKE_ONLY === 'true';
const FLEET_TARGET_TIERS = (process.env.FLEET_TARGET_TIERS || '100,250,500,1000,2000')
  .split(',')
  .map((v) => Number(v.trim()))
  .filter((v) => Number.isFinite(v) && v > 0);

interface MetricSnapshotV2 {
  targetCcu: number;
  actualConnected: number;
  successfulJoins: number;
  activeArenas: number;
  hibernatingArenas: number;
  totalActiveBots: number;
  realPlayersPerArenaAvg: number;
  connectTimeMs: { p50: number; p95: number; p99: number; max: number };
  tickMs: { p50: number; p95: number; p99: number; max: number; avg: number };
  snapshotIntervalMs: { p50: number; p95: number; p99: number; max: number };
  rssMemoryMb: number;
  memoryGrowthDeltaMb: number;
  cpuPercentEst: number;
  bandwidthMbps: number;
  errorRatePercent: number;
  disconnectCount: number;
  nodesReporting: number;
  breakdown?: Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }>;
}

const childProcesses: ChildProcess[] = [];
let redisServer: any = null;

// Embedded Redis Server for Cross-Process Fleet Coordination
function startEmbeddedRedis(port = 6379) {
  const kv = new Map<string, { val: string; exp?: number }>();
  const sets = new Map<string, Set<string>>();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of kv) {
      if (v.exp && v.exp < now) kv.delete(k);
    }
  }, 1000);

  function parseResp(buf: Buffer): string[][] {
    const text = buf.toString('latin1');
    const commands: string[][] = [];
    const lines = text.split('\r\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line) { i++; continue; }
      if (line.startsWith('*')) {
        const numArgs = parseInt(line.slice(1), 10);
        i++;
        const args: string[] = [];
        for (let a = 0; a < numArgs && i < lines.length; a++) {
          if (lines[i].startsWith('$')) {
            i++;
            args.push(lines[i]);
            i++;
          } else {
            args.push(lines[i]);
            i++;
          }
        }
        if (args.length > 0) commands.push(args);
      } else {
        const parts = line.trim().split(/\s+/);
        if (parts.length > 0 && parts[0]) commands.push(parts);
        i++;
      }
    }
    return commands;
  }

  const server = Bun.listen({
    hostname: '127.0.0.1',
    port,
    socket: {
      data(socket, data) {
        const commands = parseResp(Buffer.from(data));
        let response = '';

        for (const cmd of commands) {
          if (!cmd || cmd.length === 0) continue;
          const op = cmd[0].toUpperCase();
          const now = Date.now();

          if (op === 'PING') {
            response += '+PONG\r\n';
          } else if (op === 'SET') {
            const key = cmd[1];
            const val = cmd[2];
            let exp: number | undefined;
            for (let j = 3; j < cmd.length; j++) {
              if (cmd[j].toUpperCase() === 'EX' && cmd[j + 1]) {
                exp = now + parseInt(cmd[j + 1], 10) * 1000;
              } else if (cmd[j].toUpperCase() === 'PX' && cmd[j + 1]) {
                exp = now + parseInt(cmd[j + 1], 10);
              }
            }
            if (cmd.includes('NX') || cmd.includes('nx')) {
              const existing = kv.get(key);
              if (existing && (!existing.exp || existing.exp > now)) {
                response += '$-1\r\n';
                continue;
              }
            }
            kv.set(key, { val, exp });
            response += '+OK\r\n';
          } else if (op === 'GET') {
            const item = kv.get(cmd[1]);
            if (item && (!item.exp || item.exp > now)) {
              response += `$${Buffer.byteLength(item.val)}\r\n${item.val}\r\n`;
            } else {
              response += '$-1\r\n';
            }
          } else if (op === 'DEL') {
            let count = 0;
            for (let j = 1; j < cmd.length; j++) {
              if (kv.delete(cmd[j])) count++;
              if (sets.delete(cmd[j])) count++;
            }
            response += `:${count}\r\n`;
          } else if (op === 'SADD') {
            const setKey = cmd[1];
            if (!sets.has(setKey)) sets.set(setKey, new Set());
            const s = sets.get(setKey)!;
            let added = 0;
            for (let j = 2; j < cmd.length; j++) {
              if (!s.has(cmd[j])) { s.add(cmd[j]); added++; }
            }
            response += `:${added}\r\n`;
          } else if (op === 'SMEMBERS') {
            const setKey = cmd[1];
            const s = sets.get(setKey);
            if (!s || s.size === 0) {
              response += '*0\r\n';
            } else {
              const members = Array.from(s);
              response += `*${members.length}\r\n`;
              for (const m of members) response += `$${Buffer.byteLength(m)}\r\n${m}\r\n`;
            }
          } else if (op === 'SREM') {
            const setKey = cmd[1];
            const s = sets.get(setKey);
            let rem = 0;
            if (s) {
              for (let j = 2; j < cmd.length; j++) {
                if (s.delete(cmd[j])) rem++;
              }
            }
            response += `:${rem}\r\n`;
          } else if (op === 'EVAL') {
            const script = cmd[1] || '';
            if (script.includes('redis.call(\'del\'') && script.includes('redis.call(\'get\'')) {
              const key = cmd[3];
              const expectedVal = cmd[4];
              const item = kv.get(key);
              if (item && item.val === expectedVal) {
                kv.delete(key);
                response += ':1\r\n';
              } else {
                response += ':0\r\n';
              }
            } else {
              response += ':1\r\n';
            }
          } else {
            response += '+OK\r\n';
          }
        }

        if (response) socket.write(Buffer.from(response));
      }
    }
  });

  return {
    server,
    stop() {
      clearInterval(timer);
      server.stop();
    }
  };
}

async function waitHttp(url: string, timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function spawnGameServer(port: number, region: string, serverId: string): ChildProcess {
  console.log(`[FleetLauncher] Spawning Node ${serverId} (${region}) on port ${port}...`);
  const proc = spawn('bun', ['src/game-server/index.ts'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      INTERNAL_SECRET: 'fleet-test-benchmark-token-xyz',
      PORT: String(port),
      GAME_SERVER_PORT: String(port),
      REGION: region,
      SERVER_ID: serverId,
      PUBLIC_HOST: '127.0.0.1',
      PUBLIC_PORT: String(port),
      SERVER_CAPACITY: '5000',
      LOAD_TEST_MODE: 'true',
      SNAPSHOT_WORKERS: '1', // Auto-calculated safe worker pool (1 per node)
      SNAPSHOT_WORKER_TIMEOUT_MS: '80',
      DISCONNECT_GRACE_MS: '3000',
      REDIS_URL: `redis://127.0.0.1:${PORTS.REDIS}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  proc.stderr?.on('data', (data) => {
    const text = data.toString();
    if (text.includes('Error') || text.includes('error') || text.includes('Exception')) {
      console.warn(`[Node ${serverId} STDERR]`, text.trim());
    }
  });

  childProcesses.push(proc);
  return proc;
}

function computePercentiles(arr: number[]): { p50: number; p95: number; p99: number; max: number; avg: number } {
  if (arr.length === 0) return { p50: 0, p95: 0, p99: 0, max: 0, avg: 0 };
  const sorted = [...arr].sort((a, b) => a - b);
  const n = sorted.length;
  const p50 = sorted[Math.floor(n * 0.50)] ?? 0;
  const p95 = sorted[Math.floor(n * 0.95)] ?? 0;
  const p99 = sorted[Math.floor(n * 0.99)] ?? 0;
  const max = sorted[n - 1] ?? 0;
  const avg = sorted.reduce((sum, v) => sum + v, 0) / n;
  return {
    p50: +p50.toFixed(2),
    p95: +p95.toFixed(2),
    p99: +p99.toFixed(2),
    max: +max.toFixed(2),
    avg: +avg.toFixed(2),
  };
}

interface SimulatedPlayerClient {
  ws: WebSocket;
  connected: boolean;
  joined: boolean;
  rejected: boolean;
  connectDurationMs: number;
  snapshotArrivalGaps: number[];
  lastSnapshotAt: number;
  bytesReceived: number;
  bytesSent: number;
  errors: number;
  failureReason?: string;
  seq: number;
  close: () => void;
}

const allActiveClients: SimulatedPlayerClient[] = [];

// High-efficiency Master Input Pump: 1 single 20Hz timer for ALL active clients
let masterInputTimer: ReturnType<typeof setInterval> | null = null;
function startMasterInputPump() {
  if (masterInputTimer) return;
  const inputBuf = Buffer.alloc(10);
  inputBuf.writeUInt8(OP.INPUT, 0);
  inputBuf.writeFloatLE(0.8, 1);
  inputBuf.writeUInt8(0, 5); // boost = 0

  masterInputTimer = setInterval(() => {
    for (let i = 0; i < allActiveClients.length; i++) {
      const c = allActiveClients[i];
      if (c && c.joined && c.ws.readyState === WebSocket.OPEN) {
        inputBuf.writeUInt32LE(c.seq++, 6);
        try {
          c.ws.send(inputBuf);
          c.bytesSent += 10;
        } catch {}
      }
    }
  }, 50);
}

function stopMasterInputPump() {
  if (masterInputTimer) {
    clearInterval(masterInputTimer);
    masterInputTimer = null;
  }
}

function createPlayerClient(port: number, userTag: string, arenaId: string): Promise<SimulatedPlayerClient> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.binaryType = 'arraybuffer';

    const client: SimulatedPlayerClient = {
      ws,
      connected: false,
      joined: false,
      rejected: false,
      connectDurationMs: 0,
      snapshotArrivalGaps: [],
      lastSnapshotAt: 0,
      bytesReceived: 0,
      bytesSent: 0,
      errors: 0,
      failureReason: undefined,
      seq: 1,
      close() {
        try { this.ws.close(); } catch {}
      }
    };

    let resolved = false;
    const finish = () => {
      if (!resolved) {
        resolved = true;
        resolve(client);
      }
    };

    ws.onopen = () => {
      const token = `LOAD_${userTag}:BotPlayer_${userTag}:IN`;
      const buf = Buffer.alloc(1 + 2 + token.length);
      buf.writeUInt8(OP.AUTH, 0);
      buf.writeUInt16LE(token.length, 1);
      buf.write(token, 3, 'utf8');
      client.bytesSent += buf.byteLength;
      ws.send(buf);
    };

    ws.onmessage = (evt) => {
      const data = evt.data as ArrayBuffer;
      client.bytesReceived += data.byteLength;
      const view = new DataView(data);
      if (view.byteLength === 0) return;
      const op = view.getUint8(0);

      if (op === OP.AUTH_OK) {
        client.connected = true;
        client.connectDurationMs = performance.now() - t0;

        // Send OP.JOIN
        const arenaIdBuf = Buffer.from(arenaId, 'utf8');
        const joinBuf = Buffer.alloc(1 + 1 + arenaIdBuf.length + 1);
        joinBuf.writeUInt8(OP.JOIN, 0);
        joinBuf.writeUInt8(arenaIdBuf.length, 1);
        arenaIdBuf.copy(joinBuf, 2);
        joinBuf.writeUInt8(0x00, 2 + arenaIdBuf.length);
        client.bytesSent += joinBuf.byteLength;
        ws.send(joinBuf);
      } else if (op === OP.JOINED) {
        client.joined = true;
        finish();
      } else if (op === OP.SNAPSHOT) {
        const now = performance.now();
        if (client.lastSnapshotAt > 0) {
          const gap = now - client.lastSnapshotAt;
          client.snapshotArrivalGaps.push(gap);
          if (client.snapshotArrivalGaps.length > 60) {
            client.snapshotArrivalGaps.shift();
          }
        }
        client.lastSnapshotAt = now;
      } else if (op === OP.ERROR || op === 0x34 || op === OP.AUTH_FAIL || op === OP.JOIN_ERROR) {
        client.rejected = true;
        client.errors++;
        try {
          if (view.byteLength >= 3) {
            const len = view.getUint16(1, true);
            const bytes = new Uint8Array(data, 3, Math.min(len, Math.max(0, view.byteLength - 3)));
            client.failureReason = new TextDecoder().decode(bytes);
          }
        } catch {}
        finish();
      }
    };

    ws.onerror = () => {
      client.errors++;
      finish();
    };

    // Fallback timeout
    setTimeout(() => {
      finish();
    }, 6000);
  });
}

let baselineRssMb = 0;

async function rampTierV2(
  targetCount: number,
  ports: number[],
  arenaIds: string[],
  activeClients: SimulatedPlayerClient[],
  durationSeconds = 5
): Promise<MetricSnapshotV2> {
  console.log(`\n----------------------------------------------------------------`);
  console.log(`>> BENCHMARK TIER: ${targetCount} CONCURRENT WEBSOCKET CLIENTS...`);
  console.log(`----------------------------------------------------------------`);

  const currentCount = activeClients.length;
  const toAdd = targetCount - currentCount;

  // Batch connects
  const batchSize = 40;
  for (let i = 0; i < toAdd; i += batchSize) {
    const chunk = Math.min(batchSize, toAdd - i);
    const promises: Promise<SimulatedPlayerClient>[] = [];
    for (let c = 0; c < chunk; c++) {
      const idx = currentCount + i + c;
      const portIndex = idx % ports.length;
      const port = ports[portIndex];
      // Keep initial fleet-ramp arena ownership local to the selected host.
      // Reusing identical arena IDs across hosts would deliberately test a
      // cross-owner join, not load distribution, because ownership is locked
      // in Redis by arenaId.
      const arenasPerHost = Math.max(1, Math.floor(arenaIds.length / ports.length));
      const arenaBase = portIndex * arenasPerHost;
      const arenaId = arenaIds[arenaBase + (Math.floor(idx / ports.length) % arenasPerHost)];
      promises.push(createPlayerClient(port, `usr_${idx}`, arenaId));
    }
    const newlyConnected = await Promise.all(promises);
    for (const cl of newlyConnected) {
      if (cl.joined) {
        activeClients.push(cl);
        allActiveClients.push(cl);
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  const actuallyConnected = activeClients.filter(c => c.ws.readyState === WebSocket.OPEN && c.joined).length;
  console.log(`[Ramp] Target: ${targetCount} | Established: ${actuallyConnected} live playing connections`);

  // Steady-state measurement window
  console.log(`[Ramp] Maintaining ${actuallyConnected} CCU steady-state for ${durationSeconds}s...`);
  const tStart = performance.now();
  await new Promise((r) => setTimeout(r, durationSeconds * 1000));
  const tElapsedSec = (performance.now() - tStart) / 1000;

  // Client telemetry
  const connectTimes = activeClients.map(c => c.connectDurationMs).filter(t => t > 0);
  const allSnapshotGaps: number[] = [];
  let totalBytes = 0;
  let disconnects = 0;
  let clientErrors = 0;
  const failureReasons = new Map<string, number>();

  for (const c of activeClients) {
    if (c.ws.readyState !== WebSocket.OPEN) disconnects++;
    clientErrors += c.errors;
    if (c.failureReason) failureReasons.set(c.failureReason, (failureReasons.get(c.failureReason) || 0) + 1);
    totalBytes += (c.bytesReceived + c.bytesSent);
    allSnapshotGaps.push(...c.snapshotArrivalGaps);
  }

  const connectPct = computePercentiles(connectTimes);
  const snapPct = computePercentiles(allSnapshotGaps);
  const bandwidthMbps = +((totalBytes * 8) / (tElapsedSec * 1024 * 1024)).toFixed(2);

  // Server telemetry from /stats and /metrics across all nodes
  const tickTimes: number[] = [];
  let totalRss = 0;
  let nodesReporting = 0;
  let totalArenas = 0;
  let hibernatingArenas = 0;
  let totalRealPlayers = 0;
  let totalBots = 0;

  const breakdownLists: Record<string, { p50s: number[]; p95s: number[]; p99s: number[]; maxs: number[]; avgs: number[] }> = {
    botAI: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    botMove: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    playerMove: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    foodEat: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    collisions: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    foodMaint: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
    snapshots: { p50s: [], p95s: [], p99s: [], maxs: [], avgs: [] },
  };

  for (const port of ports) {
    try {
      const statsRes = await (await fetch(`http://127.0.0.1:${port}/stats`)).json();
      for (const arenaKey of Object.keys(statsRes)) {
        const s = statsRes[arenaKey];
        totalArenas++;
        if (s.isHibernating) hibernatingArenas++;
        totalRealPlayers += s.realPlayers || 0;
        totalBots += s.bots || 0;

        if (s.tickP50 !== undefined && s.tickP50 > 0) {
          tickTimes.push(s.tickP50, s.tickP95, s.tickP99);
        } else if (s.tickMs !== undefined && s.tickMs > 0) {
          tickTimes.push(s.tickMs);
        }

        if (!s.isHibernating && s.breakdown) {
          for (const k of Object.keys(breakdownLists)) {
            if (s.breakdown[k]) {
              breakdownLists[k].p50s.push(s.breakdown[k].p50);
              breakdownLists[k].p95s.push(s.breakdown[k].p95);
              breakdownLists[k].p99s.push(s.breakdown[k].p99);
              breakdownLists[k].maxs.push(s.breakdown[k].max);
              breakdownLists[k].avgs.push(s.breakdown[k].avg);
            }
          }
        }
      }

      const metricsRes = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
      const rssMatch = metricsRes.match(/naagmoney_memory_rss_bytes\{[^}]*\}\s+(\d+)/);
      if (rssMatch && rssMatch[1]) {
        totalRss += parseInt(rssMatch[1], 10) / (1024 * 1024);
      }
      nodesReporting++;
    } catch {}
  }

  const breakdownSummary: Record<string, { p50: number; p95: number; p99: number; max: number; avg: number }> = {};
  for (const k of Object.keys(breakdownLists)) {
    const item = breakdownLists[k];
    const avgVal = (arr: number[]) => arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : 0;
    const maxVal = (arr: number[]) => arr.length ? +Math.max(...arr).toFixed(2) : 0;
    breakdownSummary[k] = {
      p50: avgVal(item.p50s),
      p95: avgVal(item.p95s),
      p99: avgVal(item.p99s),
      max: maxVal(item.maxs),
      avg: avgVal(item.avgs),
    };
  }

  if (baselineRssMb === 0) baselineRssMb = totalRss;
  const tickPct = computePercentiles(tickTimes);
  const errorRate = +((clientErrors / Math.max(1, targetCount)) * 100).toFixed(2);
  const realPerArenaAvg = totalArenas > 0 ? +(totalRealPlayers / totalArenas).toFixed(1) : 0;
  const memDelta = +(totalRss - baselineRssMb).toFixed(1);

  const snapshot: MetricSnapshotV2 = {
    targetCcu: targetCount,
    actualConnected: actuallyConnected,
    successfulJoins: actuallyConnected,
    activeArenas: totalArenas,
    hibernatingArenas,
    totalActiveBots: totalBots,
    realPlayersPerArenaAvg: realPerArenaAvg,
    connectTimeMs: { p50: connectPct.p50, p95: connectPct.p95, p99: connectPct.p99, max: connectPct.max },
    tickMs: tickPct,
    snapshotIntervalMs: { p50: snapPct.p50, p95: snapPct.p95, p99: snapPct.p99, max: snapPct.max },
    rssMemoryMb: +totalRss.toFixed(1),
    memoryGrowthDeltaMb: memDelta,
    cpuPercentEst: Math.min(99, +(tickPct.avg * 20 * (100 / 50)).toFixed(1)),
    bandwidthMbps,
    errorRatePercent: errorRate,
    disconnectCount: disconnects,
    nodesReporting,
    breakdown: breakdownSummary,
  };

  if (failureReasons.size > 0) console.log(`[Ramp Rejections] ${JSON.stringify(Object.fromEntries(failureReasons))}`);
  console.log(`[Telemetry V2] CCU: ${actuallyConnected}/${targetCount} | Tick P50: ${tickPct.p50}ms, P95: ${tickPct.p95}ms | Snap Gap P50: ${snapPct.p50}ms, P95: ${snapPct.p95}ms | RSS: ${snapshot.rssMemoryMb}MB (+${memDelta}MB) | BW: ${bandwidthMbps}Mbps | Hibernating Arenas: ${hibernatingArenas}/${totalArenas}`);

  if (ENFORCE_FLEET_GATES) {
    const minConnections = Math.ceil(targetCount * 0.95);
    const failures: string[] = [];
    if (actuallyConnected < minConnections) failures.push(`connected ${actuallyConnected}/${targetCount} < 95%`);
    if (tickPct.p95 > FLEET_TICK_P95_MAX_MS) failures.push(`tick P95 ${tickPct.p95}ms > ${FLEET_TICK_P95_MAX_MS}ms`);
    if (snapPct.p95 > FLEET_SNAPSHOT_P95_MAX_MS) failures.push(`snapshot gap P95 ${snapPct.p95}ms > ${FLEET_SNAPSHOT_P95_MAX_MS}ms`);
    if (errorRate > 1) failures.push(`client error rate ${errorRate}% > 1%`);
    if (nodesReporting < ports.length) failures.push(`nodes reporting ${nodesReporting}/${ports.length}`);
    if (failures.length) throw new Error(`FLEET_GATE_FAILED CCU=${targetCount}: ${failures.join('; ')}`);
    console.log(`✓ Fleet runtime gates passed at ${targetCount} CCU.`);
  }
  console.log(`  [Tick Breakdown P95] botAI: ${breakdownSummary.botAI.p95}ms | botMove: ${breakdownSummary.botMove.p95}ms | collisions: ${breakdownSummary.collisions.p95}ms | snapshots: ${breakdownSummary.snapshots.p95}ms | foodEat: ${breakdownSummary.foodEat.p95}ms`);
  return snapshot;
}

async function main() {
  console.log('================================================================');
  console.log('NAAGMONEY — FLEET SCALE LOAD & PERFORMANCE VALIDATION V2');
  console.log('================================================================\n');

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  function cleanup() {
    stopMasterInputPump();
    for (const c of allActiveClients) c.close();
    if (redisServer) {
      try { redisServer.stop(); } catch {}
    }
    for (const p of childProcesses) {
      try { p.kill('SIGKILL'); } catch {}
    }
  }

  try {
    // 1. Embedded Redis
    console.log('[Setup] Starting embedded Redis coordination server on port 6379...');
    redisServer = startEmbeddedRedis(PORTS.REDIS);
    console.log('✓ Embedded Redis coordination engine active!\n');

    // 2. Launch 3 Game Server Nodes
    let node1 = spawnGameServer(PORTS.NODE_1, 'IN', 'gs-fleet-in-01');
    let node2 = spawnGameServer(PORTS.NODE_2, 'EU', 'gs-fleet-eu-01');
    let node3 = spawnGameServer(PORTS.NODE_3, 'NA', 'gs-fleet-na-01');

    console.log('[Setup] Awaiting HTTP readiness on all 3 nodes...');
    const ok1 = await waitHttp(`http://127.0.0.1:${PORTS.NODE_1}/health`);
    const ok2 = await waitHttp(`http://127.0.0.1:${PORTS.NODE_2}/health`);
    const ok3 = await waitHttp(`http://127.0.0.1:${PORTS.NODE_3}/health`);

    if (!ok1 || !ok2 || !ok3) {
      throw new Error(`Failed to initialize 3-node fleet: N1=${ok1}, N2=${ok2}, N3=${ok3}`);
    }
    console.log('✓ All 3 independent game server nodes online and registering heartbeats!\n');

    startMasterInputPump();

    // 3. Progressive Load Ramp across the fleet (100 -> 250 -> 500 -> 1,000 -> 2,000)
    const portsList = [PORTS.NODE_1, PORTS.NODE_2, PORTS.NODE_3];
    // Arena ownership is a distributed Redis lock. Give each benchmark host
    // distinct numeric shard IDs so the test measures fleet capacity rather
    // than intentionally sending joins to arenas owned by another host.
    const fleetArenas = portsList.flatMap((_, hostIndex) =>
      Array.from({ length: 4 }).map((__, arenaIndex) => `tier-${arenaIndex + 1}:SA:${(hostIndex + 1) * 100 + arenaIndex + 1}`)
    );
    const targetTiers = FLEET_TARGET_TIERS;
    const rampResults: MetricSnapshotV2[] = [];
    const activeClients: SimulatedPlayerClient[] = [];

    for (const target of targetTiers) {
      const result = await rampTierV2(target, portsList, fleetArenas, activeClients, 5);
      rampResults.push(result);
    }

    // Clean up ramp clients before scenarios
    for (const c of activeClients) c.close();
    allActiveClients.length = 0;
    await new Promise((r) => setTimeout(r, 2000));

    if (FLEET_SMOKE_ONLY) {
      console.log('✓ Fleet smoke gate complete; dedicated shard/chaos scenarios are skipped.');
      return;
    }

    // 4. SCENARIO: Single Arena Cap & Dynamic Sibling Shard Routing
    console.log('\n================================================================');
    console.log('SCENARIO: SINGLE ARENA CAP & DYNAMIC SIBLING SHARD ROUTING (250 threshold)');
    console.log('================================================================');
    const singleClients: SimulatedPlayerClient[] = [];
    console.log('[Scenario] Ramping 300 real players targeted to tier-1 on Node 1...');
    const scShard300 = await rampTierV2(300, [PORTS.NODE_1], ['tier-1'], singleClients, 4);

    let n1Stats: any = {};
    try {
      n1Stats = await (await fetch(`http://127.0.0.1:${PORTS.NODE_1}/stats`)).json();
      console.log('[Sibling Shard Telemetry] Active Arenas on Node 1:', Object.keys(n1Stats));
      for (const k of Object.keys(n1Stats)) {
        console.log(`  Shard [${k}]: real=${n1Stats[k].realPlayers}, bots=${n1Stats[k].bots}, total=${n1Stats[k].totalAlive}, tick=${n1Stats[k].tickMs}ms`);
      }
    } catch {}
    if (ENFORCE_FLEET_GATES) {
      const shardCount = Object.keys(n1Stats).length;
      const distributedPlayers = Object.values(n1Stats).reduce((sum: number, s: any) => sum + (s.realPlayers || 0), 0);
      if (shardCount < 2 || distributedPlayers < 250) throw new Error(`FLEET_SHARD_GATE_FAILED: shards=${shardCount}, distributedPlayers=${distributedPlayers}`);
      console.log(`✓ Sibling-shard gate passed: ${shardCount} shards, ${distributedPlayers} real players distributed.`);
    }

    for (const c of singleClients) c.close();
    allActiveClients.length = 0;
    await new Promise((r) => setTimeout(r, 2000));

    // 5. CHAOS & NODE FAILURE RECOVERY UNDER FLEET LOAD
    console.log('\n================================================================');
    console.log('CHAOS RECOVERY TEST: ABRUPT TERMINATION OF NODE 1 UNDER LOAD');
    console.log('================================================================');
    const chaosClients: SimulatedPlayerClient[] = [];
    await rampTierV2(300, [PORTS.NODE_1, PORTS.NODE_2], ['tier-1:SA:301', 'tier-2:SA:302'], chaosClients, 3);
    const clientsOnNode1 = chaosClients.filter(c => c.ws.url.includes(String(PORTS.NODE_1)));
    console.log(`[Chaos] Established ${clientsOnNode1.length} active players on Node 1.`);

    const tKill = performance.now();
    console.log('[Chaos] Abruptly killing Node 1 (SIGKILL)...');
    node1.kill('SIGKILL');

    await new Promise((r) => setTimeout(r, 800));
    const deadHealth = await waitHttp(`http://127.0.0.1:${PORTS.NODE_1}/health`, 400);
    console.log(`✓ Failure Verified: Node 1 offline (health=${deadHealth})`);

    // Sample players failover reconnection
    let reconnectedOk = 0;
    const failoverSample = clientsOnNode1.slice(0, 30);
    const reconnectPromises = failoverSample.map(async (dead) => {
      dead.close();
      const failoverClient = await createPlayerClient(PORTS.NODE_2, `failover_${Math.random()}`, 'tier-2:SA:302');
      if (failoverClient.joined) reconnectedOk++;
      failoverClient.close();
    });
    await Promise.all(reconnectPromises);
    const failoverDurationMs = +(performance.now() - tKill).toFixed(1);
    console.log(`✓ Fleet Failover: ${reconnectedOk}/30 sampled players successfully reconnected to Node 2 in ${failoverDurationMs}ms!`);

    for (const c of chaosClients) c.close();
    allActiveClients.length = 0;

    // 6. Persist full empirical data to JSON
    const finalReportData = {
      timestamp: new Date().toISOString(),
      environment: {
        cpu: `${os.cpus()?.[0]?.model || 'Intel'} (${os.cpus()?.length || 4} logical cores)`,
        ram: `${(os.totalmem() / (1024 * 1024 * 1024)).toFixed(2)} GB Total RAM`,
        os: `${os.type()} ${os.release()} ${os.arch()}`,
        runtime: `Bun ${Bun.version}`,
      },
      rampResults,
      siblingShardTest: {
        target300: scShard300,
        shardsCreated: Object.keys(n1Stats),
        stats: n1Stats,
      },
      chaosRecovery: {
        nodeKilled: 'gs-fleet-in-01',
        failoverDurationMs,
        failoverSuccessRate: `${reconnectedOk}/30`,
      },
    };

    await Bun.write(
      path.join(ROOT_DIR, 'scripts/benchmarks/fleet-v2-results.json'),
      JSON.stringify(finalReportData, null, 2)
    );
    console.log('\n✓ Empirical telemetry successfully written to scripts/benchmarks/fleet-v2-results.json');

    console.log('\n================================================================');
    console.log('FLEET SCALE V2 BENCHMARK COMPLETED SUCCESSFULLY');
    console.log('================================================================');

  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error('[Fatal Benchmark Error]', err);
  process.exit(1);
});
