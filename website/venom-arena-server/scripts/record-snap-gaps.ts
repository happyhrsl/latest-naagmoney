// RECORD-SNAP-GAPS — joins tier-1 on the local server, receives real 20Hz
// binary snapshots for 40s, and records the CLIENT-SIDE arrival time of every
// snapshot tick. Writes /tmp/snap-gaps.json = [t0, t1, t2, ...] (ms clock).
// sim-turn-smooth.ts scenario "real" replays these genuine arrival gaps.
import { WebSocket } from 'ws';

const PORT = parseInt(process.argv[2] || '3003', 10);
const ARENA = process.argv[3] || 'tier-1';
const DURATION_MS = 40000;
const OP_AUTH = 0x01, OP_JOIN = 0x10, OP_SNAPSHOT = 0x21, OP_INPUT = 0x20;

const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.binaryType = 'arraybuffer';
let authed = false;
let joined = false;
let inputSeq = 1;
const arrivals: number[] = [];
const t0 = performance.now();

function sendAuth(): void {
  const enc = new TextEncoder();
  const tb = enc.encode('LOAD_tester:WebTester:IN');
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
ws.onmessage = (ev: any) => {
  const data: ArrayBuffer = ev.data;
  const v = new DataView(data);
  const op = v.getUint8(0);
  if (op === 0x02) { authed = true; sendJoin(); return; }
  if (op === 0x11) { joined = true; return; }
  if (op === OP_SNAPSHOT && joined) {
    arrivals.push(performance.now() - t0);
    // keep moving so the player snake stays alive & the stream stays realistic
    if (arrivals.length % 3 === 0) {
      const angle = Math.random() * Math.PI * 2;
      const b = new ArrayBuffer(9);
      const bv = new DataView(b);
      bv.setUint8(0, OP_INPUT);
      bv.setFloat32(1, angle, true);
      bv.setUint8(5, 0);
      bv.setUint16(6, inputSeq++, true);
      bv.setUint8(8, 0);
      ws.send(b);
    }
  }
};
setTimeout(async () => {
  const gaps: number[] = [];
  for (let i = 1; i < arrivals.length; i++) gaps.push(arrivals[i] - arrivals[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  console.log(`snapshots: ${arrivals.length}  joined=${joined}`);
  console.log(`gap min=${sorted[0]?.toFixed(1)} p50=${sorted[Math.floor(sorted.length / 2)]?.toFixed(1)} p95=${sorted[Math.floor(sorted.length * 0.95)]?.toFixed(1)} max=${sorted[sorted.length - 1]?.toFixed(1)}`);
  await Bun.write('/tmp/snap-gaps.json', JSON.stringify({ arrivals }));
  process.exit(0);
}, DURATION_MS);
