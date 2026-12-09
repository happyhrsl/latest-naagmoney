/**
 * Automated Test: Empty-Arena Hibernation and 10s Lifecycle Cleanup
 * 
 * Verifies:
 * 1. Hibernation activation: empty arenas pause 20Hz bot & food loop (isHibernating: true).
 * 2. Instant wake-up: new player join wakes hibernating arena and resumes 20Hz snapshots immediately.
 * 3. Re-hibernation on player disconnect.
 * 4. 10-second empty arena lifecycle cleanup (reduced from 60s to prevent ghost arena memory leak).
 * 5. Reconnect and arena persistence across hibernation cycles.
 */

import { spawn, type ChildProcess } from 'child_process';
import path from 'path';
import { OP } from '../../venom-arena-server/src/game-server/protocol';

const PORT = 3021;
const ROOT_DIR = process.cwd();
const SERVER_DIR = path.join(ROOT_DIR, 'venom-arena-server');

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitHealthy(url: string, timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await sleep(200);
  }
  return false;
}

class TestClient {
  public ws: WebSocket | null = null;
  public connected = false;
  public joined = false;
  public snapshotCount = 0;

  async connect(port: number, userTag: string, arenaId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        const token = `LOAD_${userTag}:BotPlayer_${userTag}:IN`;
        const buf = Buffer.alloc(1 + 2 + token.length);
        buf.writeUInt8(OP.AUTH, 0);
        buf.writeUInt16LE(token.length, 1);
        buf.write(token, 3, 'utf8');
        ws.send(buf);
      };

      ws.onmessage = (evt) => {
        const data = evt.data as ArrayBuffer;
        const view = new DataView(data);
        if (view.byteLength === 0) return;
        const op = view.getUint8(0);

        if (op === OP.AUTH_OK) {
          this.connected = true;
          // Send OP.JOIN
          const arenaIdBuf = Buffer.from(arenaId, 'utf8');
          const joinBuf = Buffer.alloc(1 + 1 + arenaIdBuf.length + 1);
          joinBuf.writeUInt8(OP.JOIN, 0);
          joinBuf.writeUInt8(arenaIdBuf.length, 1);
          arenaIdBuf.copy(joinBuf, 2);
          joinBuf.writeUInt8(0x00, 2 + arenaIdBuf.length);
          ws.send(joinBuf);
        } else if (op === OP.JOINED) {
          this.joined = true;
          resolve();
        } else if (op === OP.SNAPSHOT) {
          this.snapshotCount++;
        }
      };

      ws.onerror = (err) => {
        reject(err);
      };

      setTimeout(() => {
        if (this.joined) resolve();
        else reject(new Error('Connection/join timeout'));
      }, 5000);
    });
  }

  disconnect() {
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
      this.connected = false;
      this.joined = false;
    }
  }
}

async function run() {
  console.log('================================================================');
  console.log('TEST SUITE: EMPTY-ARENA HIBERNATION & 10s CLEANUP VALIDATION');
  console.log('================================================================\n');

  let serverProc: ChildProcess | null = null;

  try {
    console.log(`[Test] Spawning Game Server on port ${PORT}...`);
    serverProc = spawn('bun', ['src/game-server/index.ts'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        INTERNAL_SECRET: 'test-hibernation-secret',
        PORT: String(PORT),
        GAME_SERVER_PORT: String(PORT),
        REGION: 'DEFAULT',
        SERVER_ID: 'gs-hibernation-test-01',
        PUBLIC_HOST: '127.0.0.1',
        PUBLIC_PORT: String(PORT),
        LOAD_TEST_MODE: 'true',
        DISCONNECT_GRACE_MS: '2000',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const isHealthy = await waitHealthy(`http://127.0.0.1:${PORT}/health`);
    if (!isHealthy) {
      throw new Error('Game server failed to start or pass health check');
    }
    console.log('✓ Game server online and healthy.\n');

    // Step 1: Connect player 1 to create and join arena 'tier-1'
    console.log('[Step 1] Connecting Player 1 to arena tier-1...');
    const client1 = new TestClient();
    await client1.connect(PORT, 'TEST_HIB_1', 'tier-1');
    await sleep(600); // Allow snapshots to flow

    // Check /stats
    const stats1 = await (await fetch(`http://127.0.0.1:${PORT}/stats`)).json();
    console.log('  /stats output:', stats1);
    const arenaKey = Object.keys(stats1).find((k) => k.startsWith('tier-1'));
    if (!arenaKey) throw new Error('Arena tier-1 was not created');
    const arena1 = stats1[arenaKey];
    if (arena1.isHibernating !== false) throw new Error(`Expected isHibernating: false with active player, got ${arena1.isHibernating}`);
    if (arena1.realPlayers !== 1) throw new Error(`Expected realPlayers: 1, got ${arena1.realPlayers}`);
    if (client1.snapshotCount === 0) throw new Error('Client did not receive snapshot stream');
    console.log(`✓ Player 1 active: Arena active (key=${arenaKey}, isHibernating=false, realPlayers=1, snapshots=${client1.snapshotCount}).\n`);

    // Step 2: Disconnect player 1
    console.log('[Step 2] Disconnecting Player 1 (arena now has 0 real players)...');
    client1.disconnect();
    
    // Disconnect grace period on server is 2 seconds. Wait 2.5 seconds for grace period to expire.
    console.log('  Waiting 2.5s for disconnect grace period to transition arena to 0 players...');
    await sleep(2500);

    const stats2 = await (await fetch(`http://127.0.0.1:${PORT}/stats`)).json();
    console.log('  /stats output:', stats2);
    const arena2 = stats2[arenaKey];
    if (!arena2) throw new Error('Arena prematurely unloaded before 10s empty timeout');
    if (arena2.realPlayers !== 0) throw new Error(`Expected realPlayers: 0, got ${arena2.realPlayers}`);
    if (arena2.isHibernating !== true) throw new Error(`Expected isHibernating: true when empty, got ${arena2.isHibernating}`);
    console.log('✓ Arena entered hibernation mode: 20Hz loop suspended (isHibernating=true, realPlayers=0).\n');

    // Step 3: Reconnect a player to verify instant wake-up from hibernation
    console.log('[Step 3] Connecting Player 2 to hibernating arena tier-1 (testing resume)...');
    const client2 = new TestClient();
    await client2.connect(PORT, 'TEST_HIB_2', 'tier-1');
    await sleep(600);

    const stats3 = await (await fetch(`http://127.0.0.1:${PORT}/stats`)).json();
    console.log('  /stats output:', stats3);
    const arena3 = stats3[arenaKey];
    if (!arena3) throw new Error('Arena disappeared');
    if (arena3.isHibernating !== false) throw new Error(`Expected isHibernating: false after wake-up, got ${arena3.isHibernating}`);
    if (arena3.realPlayers !== 1) throw new Error(`Expected realPlayers: 1 after wake-up, got ${arena3.realPlayers}`);
    if (client2.snapshotCount === 0) throw new Error('Client 2 did not receive snapshot stream after wake-up');
    console.log(`✓ Hibernation resume verified: arena woke up and resumed 20Hz loop (snapshots=${client2.snapshotCount}).\n`);

    // Step 4: Disconnect player 2 and test 10s empty arena cleanup
    console.log('[Step 4] Disconnecting Player 2 to verify 10s empty arena cleanup (reduced from 60s)...');
    client2.disconnect();
    await sleep(2500); // Wait for grace period -> hibernates

    const stats4 = await (await fetch(`http://127.0.0.1:${PORT}/stats`)).json();
    console.log(`  At t=0s after grace expiry: isHibernating = ${stats4[arenaKey]?.isHibernating}`);
    if (!stats4[arenaKey]?.isHibernating) throw new Error('Arena failed to re-enter hibernation');

    console.log('  Awaiting 11s (ARENA_EMPTY_TIMEOUT_MS = 10_000)...');
    await sleep(11500);

    const stats5 = await (await fetch(`http://127.0.0.1:${PORT}/stats`)).json();
    console.log('  /stats output after 10s timeout:', stats5);
    if (stats5[arenaKey]) {
      throw new Error(`Arena ${arenaKey} still in memory! Expected cleanup after 10s, but arena exists`);
    }
    console.log('✓ Empty arena safely unloaded and cleaned up after 10s (Ghost arena leak prevented).\n');

    console.log('================================================================');
    console.log('ALL ARENA HIBERNATION & CLEANUP TESTS PASSED WITH 100% SUCCESS!');
    console.log('================================================================');
  } finally {
    if (serverProc) {
      serverProc.kill('SIGTERM');
    }
  }
}

run().catch((err) => {
  console.error('[FATAL TEST FAILURE]', err);
  process.exit(1);
});
