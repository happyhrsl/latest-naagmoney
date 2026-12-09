import { describe, expect, test } from 'bun:test';
import { encodeSnapshot } from '../src/game-server/snapshot-encoder';
import { OP, StringTable, WSPlayerConnection } from '../src/game-server/protocol';

function header(buffer: ArrayBuffer) {
  const dv = new DataView(buffer);
  return {
    op: dv.getUint8(0),
    tick: dv.getUint32(1, true),
    timestamp: dv.getFloat64(5, true),
    flags: dv.getUint8(27),
    snakeCount: dv.getUint16(28, true),
    foodCount: dv.getUint16(30, true),
  };
}

describe('snapshot protocol', () => {
  test('encodes authoritative timestamp and no-food-update flag', () => {
    const table = new StringTable();
    const encoded = encodeSnapshot({
      t: 42,
      ts: 1700000000123,
      br: 29000,
      s: [],
      f: [],
      fu: false,
      ps: 0,
      pk: 0,
      st: [],
      pc: 0,
      m: [],
    }, table);

    const h = header(encoded.buffer);
    expect(h.op).toBe(OP.SNAPSHOT);
    expect(h.tick).toBe(42);
    expect(h.timestamp).toBe(1700000000123);
    expect(h.flags & 0x04).toBe(0);
    expect(h.foodCount).toBe(0);
  });

  test('marks fresh food viewport updates explicitly', () => {
    const table = new StringTable();
    const encoded = encodeSnapshot({
      t: 43,
      ts: 1700000000173,
      br: 29000,
      s: [],
      f: [10, 20, 1.5, '#fff', 0],
      fu: true,
      ps: 0,
      pk: 0,
      st: [],
      pc: 0,
      m: [],
    }, table);

    const h = header(encoded.buffer);
    expect(h.flags & 0x04).toBe(0x04);
    expect(h.foodCount).toBe(1);
  });
});

describe('websocket backpressure', () => {
  test('drops render sends above application queue threshold', () => {
    const before = WSPlayerConnection.backpressureDrops;
    const ws = { readyState: 1, bufferedAmount: 65537, send: () => 100 };
    const conn = new WSPlayerConnection(ws, 'test-conn');
    expect(conn.send(new ArrayBuffer(8))).toBe(false);
    expect(WSPlayerConnection.backpressureDrops).toBe(before + 1);
  });

  test('allows control sends to bypass render backpressure guard', () => {
    let sends = 0;
    const ws = { readyState: 1, bufferedAmount: 65537, send: () => { sends++; return 8; } };
    const conn = new WSPlayerConnection(ws, 'test-control');
    expect(conn.send(new ArrayBuffer(8), true)).toBe(true);
    expect(sends).toBe(1);
  });
});
