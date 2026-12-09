// Debug: dump the first snapshot frame's header + first snake block
const PORT = parseInt(process.argv[2] || '3003', 10);
const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.binaryType = 'arraybuffer';
let sentJoin = false;
let dumped = false;

function hex(b: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < Math.min(start + len, b.length); i++) {
    s += b[i].toString(16).padStart(2, '0') + (i % 16 === 15 ? '\n' : ' ');
  }
  return s;
}

ws.onopen = () => {
  const token = 'LOAD_tester:Dbg:IN';
  const enc = new TextEncoder();
  const tb = enc.encode(token);
  const buf = new ArrayBuffer(3 + tb.length);
  const v = new DataView(buf);
  v.setUint8(0, 0x01);
  v.setUint16(1, tb.length, true);
  new Uint8Array(buf, 3).set(tb);
  ws.send(buf);
};

ws.onmessage = (ev) => {
  const buf = ev.data as ArrayBuffer;
  const op = new DataView(buf).getUint8(0);
  if (op === 0x02) {
    // AUTH_OK — read mapHalf then join
    const mapHalf = new DataView(buf).getFloat32(1, true);
    console.log('AUTH_OK mapHalf=', mapHalf);
    const arena = new TextEncoder().encode('tier-1');
    const jb = new ArrayBuffer(2 + arena.length);
    const jv = new DataView(jb);
    jv.setUint8(0, 0x10);
    jv.setUint8(1, arena.length);
    new Uint8Array(jb, 2).set(arena);
    ws.send(jb);
    sentJoin = true;
    return;
  }
  if (op === 0x21 && sentJoin && !dumped && buf.byteLength > 100) {
    dumped = true;
    const b = new Uint8Array(buf);
    const v = new DataView(buf);
    console.log('SNAPSHOT len=', buf.byteLength);
    console.log('header hex (0..40):');
    console.log(hex(b, 0, 40));
    const flags = v.getUint8(27);
    console.log('snapFlags=', flags.toString(16), 'headOnly=', (flags & 2) !== 0, 'foodUpdate=', (flags & 4) !== 0);
    console.log('snakeCount=', v.getUint16(28, true), 'foodCount=', v.getUint16(30, true),
      'starCount=', v.getUint16(32, true), 'minimapCount=', v.getUint16(34, true));
    console.log('first snake block hex (36..76):');
    console.log(hex(b, 36, 40));
    const v2 = v;
    console.log('decode first snake: idIdx=', v2.getUint16(36, true), 'nameIdx=', v2.getUint16(38, true),
      'hx=', v2.getFloat32(40, true).toFixed(1), 'hy=', v2.getFloat32(44, true).toFixed(1),
      'score=', v2.getUint32(52, true), 'flags=', v2.getUint8(63).toString(2));
    ws.close();
    process.exit(0);
  }
};
setTimeout(() => { console.log('timeout'); process.exit(1); }, 15000);
