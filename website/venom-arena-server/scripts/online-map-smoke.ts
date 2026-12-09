// ============================================================================
// ONLINE MAP SMOKE TEST (owner round 3, 2026-12-04): joins the local game
// server, reads AUTH_OK's mapHalf and JOINED's config, then samples a few
// snapshots for the boundary radius. Verifies the 6000px arena end-to-end.
// Run: LOAD_TEST_MODE=true INTERNAL_SECRET=... bun scripts/online-map-smoke.ts [port] [arena]
// Exit 1 on failure.
// ============================================================================
const PORT = parseInt(process.argv[2] || '3001', 10);
const ARENA = process.argv[3] || 'tier-1';

const OP_AUTH = 0x01, OP_AUTH_OK = 0x02, OP_JOIN = 0x10, OP_JOINED = 0x11,
  OP_INPUT = 0x20, OP_SNAPSHOT = 0x21, OP_PING = 0x60, OP_PONG = 0x61, OP_STRING_TABLE = 0x41;

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.binaryType = 'arraybuffer';
let authMapHalf = NaN;
let joinedMapHalf = NaN;
let minBoundary = Infinity;
let snapshots = 0;
let inputSeq = 1;
let joined = false;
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

ws.onopen = () => sendAuth();
ws.onmessage = (ev) => {
  const buf = ev.data as ArrayBuffer;
  const v = new DataView(buf);
  const op = v.getUint8(0);
  if (op === OP_AUTH_OK) {
    // AUTH_OK: opcode u8 + ... + mapHalf f32 at the end (writeF32(mapHalf))
    authMapHalf = v.getFloat32(buf.byteLength - 4, true);
    authOk = true;
    sendJoin();
  } else if (op === OP_JOINED) {
    joined = true;
    // JOINED emits config.mapHalf as f32 near the end — scan the last 40 bytes for a plausible 6000
    for (let off = buf.byteLength - 4; off >= Math.max(1, buf.byteLength - 40); off -= 4) {
      const f = v.getFloat32(off, true);
      if (f > 1000 && f < 40000) { joinedMapHalf = f; break; }
    }
  } else if (op === OP_SNAPSHOT) {
    snapshots++;
    // snapshot: op u8 + tick u32 + ts f64 + boundaryRadius f32 @ 13
    const br = v.getFloat32(13, true);
    if (br > 0) minBoundary = Math.min(minBoundary, br);
    // keep sending inputs so the server keeps streaming
    const ib = new ArrayBuffer(10);
    const iv = new DataView(ib);
    iv.setUint8(0, OP_INPUT);
    iv.setFloat32(1, Math.sin(snapshots * 0.3) * 2, true);
    iv.setUint8(5, 0);
    iv.setUint32(6, inputSeq++, true);
    ws.send(ib);
    if (snapshots >= 40) {
      ws.close();
    }
  }
};
ws.onerror = () => { console.log('WS ERROR'); process.exit(1); };
ws.onclose = () => {
  console.log('═══ ONLINE MAP SMOKE — port', PORT, 'arena', ARENA, '═══');
  console.log(`  auth OK: ${authOk}  joined: ${joined}  snapshots: ${snapshots}`);
  console.log(`  AUTH_OK mapHalf: ${authMapHalf}`);
  console.log(`  JOINED config mapHalf (scanned): ${joinedMapHalf}`);
  console.log(`  min snapshot boundaryRadius: ${minBoundary}`);
  let fail = 0;
  const check = (n: string, ok: boolean, d: string) => {
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${n} — ${d}`);
    if (!ok) fail++;
  };
  check('authenticated + joined', authOk && joined, 'WS handshake');
  check('AUTH_OK mapHalf = 6000', authMapHalf === 6000, `got ${authMapHalf}`);
  check('snapshot boundary ≈ 6000 (pulse 5520-6000)', minBoundary >= 5400 && minBoundary <= 6000, `min ${minBoundary}`);
  if (fail) process.exit(1);
  console.log('ONLINE MAP SMOKE PASSED');
  process.exit(0);
};
setTimeout(() => { console.log('TIMEOUT'); try { ws.close(); } catch {}; process.exit(1); }, 30000);
