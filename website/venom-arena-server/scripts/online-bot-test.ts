// ============================================================================
// ONLINE SERVER BOT TEST — real WebSocket client against the local game server
// ============================================================================
// Run: LOAD_TEST_MODE=true INTERNAL_SECRET=... bun scripts/online-bot-test.ts [port] [arena]
//
// Verifies the two things the owner complained about in ONLINE mode:
//   1. SPAWN SHIELD: the real player must receive a shield broadcast (flag
//      0x20 + u16 remaining ms) on join, counting down from ~6000ms.
//   2. BOT DENSITY: bots must live near the player (avg/min count within
//      1400px sampled every second for 60s) — the arena must not feel empty.
//
// Exit code 1 on any failure.
// ============================================================================

const PORT = parseInt(process.argv[2] || '3003', 10);
const ARENA = process.argv[3] || 'tier-1';

// ── Protocol constants (mirror src/game-server/protocol.ts) ──
const OP_AUTH = 0x01, OP_AUTH_OK = 0x02, OP_JOIN = 0x10, OP_JOINED = 0x11,
  OP_INPUT = 0x20, OP_SNAPSHOT = 0x21, OP_KILLED = 0x31, OP_PING = 0x60, OP_PONG = 0x61,
  OP_STRING_TABLE = 0x41;

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.binaryType = 'arraybuffer';

let myId: string | null = null;
let joined = false;
let shieldSeenMs = 0;           // max shield ms observed on my snake
let shieldSamples = 0;          // snapshots where my snake had a shield
let firstShieldAt = -1;
const botNearSamples: number[] = []; // bots within 1400px of me, sampled 1/s
let totalSnakesSeen = 0;
let killEvents = 0;
let snapshots = 0;
let inputSeq = 1;
let parseErrors = 0;
let myX = NaN, myY = NaN;
let authOk = false;

function sendAuth(): void {
  const token = 'LOAD_tester:WebTester:IN';
  const enc = new TextEncoder();
  const tb = enc.encode(token);
  const buf = new ArrayBuffer(3 + tb.length);
  const v = new DataView(buf);
  v.setUint8(0, OP_AUTH);
  v.setUint16(1, tb.length, true);
  new Uint8Array(buf, 3).set(tb);
  ws.send(buf);
}

function sendJoin(): void {
  const enc = new TextEncoder();
  const ab = enc.encode(ARENA);
  const buf = new ArrayBuffer(2 + ab.length);
  const v = new DataView(buf);
  v.setUint8(0, OP_JOIN);
  v.setUint8(1, ab.length);
  new Uint8Array(buf, 2).set(ab);
  ws.send(buf);
}

function sendInput(angle: number, boosting: boolean): void {
  const buf = new ArrayBuffer(10);
  const v = new DataView(buf);
  v.setUint8(0, OP_INPUT);
  v.setFloat32(1, angle, true);
  v.setUint8(5, boosting ? 1 : 0);
  v.setUint32(6, inputSeq++, true);
  ws.send(buf);
}

/** Parse a snapshot frame — extract my snake's shield + nearby bot count. */
function parseSnapshot(buf: ArrayBuffer): void {
  const v = new DataView(buf);
  let o = 1; // opcode
  o += 4; // tick u32
  o += 8; // timestamp f64
  o += 4; // boundaryRadius f32
  o += 4; // playerScore f32
  o += 2; // playerKills u16
  o += 4; // playerChips f32
  const flags = v.getUint8(o); o += 1;
  const snakeCount = v.getUint16(o, true); o += 2;
  const foodCount = v.getUint16(o, true); o += 2;
  const starCount = v.getUint16(o, true); o += 2;
  const minimapCount = v.getUint16(o, true); o += 2;
  snapshots++;
  totalSnakesSeen = Math.max(totalSnakesSeen, snakeCount);

  let botsNear = 0;
  for (let i = 0; i < snakeCount; i++) {
    if (o + 32 > buf.byteLength) throw new Error(`snake overrun at i=${i}/${snakeCount} o=${o}`);
    // Block: idIdx u16(0) nameIdx u16(2) hx f32(4) hy f32(8) angle f32(12)
    //        score u32(16) colorIdx u16(20) headColIdx u16(22) bodyLen u16(24)
    //        bodyR u8(26) flags u8(27) skinIdx u16(28) rarityIdx u16(30) = 32B
    const snakeFlags = v.getUint8(o + 27);
    const isPlayer = (snakeFlags & 1) !== 0;
    const isBot = (snakeFlags & 2) !== 0;
    const hasShield = (snakeFlags & 0x20) !== 0;
    const hx = v.getFloat32(o + 4, true);
    const hy = v.getFloat32(o + 8, true);
    o += 32; // fixed block = 32 bytes
    let shieldMs = 0;
    if (hasShield) { shieldMs = v.getUint16(o, true); o += 2; }
    // carriedChips f32 (optional) — bit 3 of flags
    if ((snakeFlags & 8) !== 0) o += 4;
    // spine: u8 pairs + 4B each — bit 4
    if ((snakeFlags & 0x10) !== 0) {
      const pairs = v.getUint8(o); o += 1 + pairs * 4;
    }
    if (isPlayer && !isBot) {
      myX = hx; myY = hy;
      if (shieldMs > 0) {
        shieldSamples++;
        if (shieldMs > shieldSeenMs) shieldSeenMs = shieldMs;
        if (firstShieldAt < 0) firstShieldAt = snapshots;
      }
    } else if (isBot && Number.isFinite(myX)) {
      const dx = hx - myX, dy = hy - myY;
      if (dx * dx + dy * dy < 1400 * 1400) botsNear++;
    }
  }
  botNearSamples.push(botsNear);
}

ws.onopen = () => {
  sendAuth();
};

ws.onmessage = (ev) => {
  const buf = ev.data as ArrayBuffer;
  const op = new DataView(buf).getUint8(0);
  if (op === OP_AUTH_OK) {
    authOk = true;
    sendJoin();
  } else if (op === OP_JOINED) {
    joined = true;
  } else if (op === OP_STRING_TABLE) {
    // ignore (ids not needed for these metrics)
  } else if (op === OP_SNAPSHOT) {
    try { parseSnapshot(buf); } catch (e) {
      if (parseErrors++ < 3) console.log('SNAPSHOT PARSE ERROR:', (e as Error).message, 'len=', buf.byteLength, 'snakes=', new DataView(buf).getUint16(28, true));
    }
  } else if (op === OP_KILLED) {
    killEvents++;
  } else if (op === OP_PONG) {
    // noop
  }
};

ws.onerror = () => {
  console.log('WS ERROR — is the server running with LOAD_TEST_MODE=true?');
  process.exit(1);
};

ws.onclose = () => {
  finish();
};

// Sweep the player around the map like a human, sample every 1s.
const SWEEP_TICKS = 60; // 60s
let elapsed = 0;
const sweep = setInterval(() => {
  if (!joined) return;
  elapsed++;
  sendInput(Math.sin(elapsed * 0.35) * 2.4, false);
  if (elapsed % 20 === 0) {
    // heartbeat so the server doesn't drop us
    const p = new ArrayBuffer(1);
    new DataView(p).setUint8(0, OP_PING);
    ws.send(p);
  }
  if (elapsed >= SWEEP_TICKS) {
    clearInterval(sweep);
    try { ws.close(); } catch { finish(); }
  }
}, 1000);

function finish(): void {
  const avgNear = botNearSamples.length
    ? botNearSamples.reduce((a, b) => a + b, 0) / botNearSamples.length : 0;
  const minNear = botNearSamples.length ? Math.min(...botNearSamples) : 0;
  const samplesWith3 = botNearSamples.filter((n) => n >= 3).length;

  console.log(`\n═══ ONLINE SERVER TEST — port ${PORT}, arena ${ARENA} ═══`);
  console.log(`  auth OK: ${authOk}   joined: ${joined}   snapshots: ${snapshots}`);
  console.log(`  snakes on server (max seen): ${totalSnakesSeen}`);
  console.log(`  kill events broadcast: ${killEvents}`);
  console.log(`  SPAWN SHIELD on real player: seen=${shieldSeenMs > 0} maxRemainMs=${shieldSeenMs} snapshotsWithShield=${shieldSamples}`);
  console.log(`  bots within 1400px of player: avg=${avgNear.toFixed(1)} min=${minNear} samples≥3: ${samplesWith3}/${botNearSamples.length}`);

  let fail = 0;
  const check = (name: string, ok: boolean, detail: string): void => {
    if (ok) console.log(`  PASS  ${name} — ${detail}`);
    else { console.log(`  FAIL  ${name} — ${detail}`); fail++; }
  };
  check('authenticated + joined', authOk && joined, 'WS auth + JOIN accepted');
  check('spawn shield broadcast (6s, players only)', shieldSeenMs >= 5000,
    `max remaining shield seen = ${shieldSeenMs}ms (needs ≥5000 on join)`);
  check('bots near player', avgNear >= 6, `avg ${avgNear.toFixed(1)} bots within 1400px (needs ≥6)`);
  check('never empty view', minNear >= 1, `min ${minNear} (needs ≥1)`);
  check('constant action', samplesWith3 / Math.max(1, botNearSamples.length) >= 0.85,
    `${Math.round(100 * samplesWith3 / Math.max(1, botNearSamples.length))}% of samples with ≥3 nearby (needs ≥85%)`);
  if (fail > 0) process.exit(1);
  console.log('\nALL ONLINE CHECKS PASSED');
  process.exit(0);
}
