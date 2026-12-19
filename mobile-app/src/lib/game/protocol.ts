// ============================================================================
// protocol.ts — Binary WebSocket protocol (BYTE-EXACT port of the web client)
// ============================================================================
// Source of truth:
//   • venom-arena-client/src/lib/game-socket.ts (client encoder/parser)
//   • venom-arena-server/src/game-server/protocol.ts (server encoder)
//   • venom-arena-server/src/game-server/snapshot-encoder.ts (snapshot layout)
//
// All integers are LITTLE-ENDIAN. Every message starts with a 1-byte opcode.
// Strings are [u8 len][utf8] except AUTH (u16 len) and skin JSON (u16 len).
// The snapshot layout is documented in parseBinarySnapshot below — keep it
// byte-identical or every snake on the map desyncs.

// ─── Opcodes ────────────────────────────────────────────────────────────────

export const OP_AUTH = 0x01;
export const OP_AUTH_OK = 0x02;
export const OP_AUTH_FAIL = 0x03;
export const OP_JOIN = 0x10;
export const OP_JOINED = 0x11;
export const OP_JOIN_ERROR = 0x12;
export const OP_INPUT = 0x20;
export const OP_SNAPSHOT = 0x21;
export const OP_EXTRACT = 0x30;
export const OP_KILLED = 0x31;
export const OP_MATCH_END = 0x32;
export const OP_EXTRACT_FAIL = 0x33;
export const OP_ERROR = 0x34;
export const OP_EXTRACT_PROGRESS = 0x35;
export const OP_CUSTOM_SKIN = 0x40;
export const OP_STRING_TABLE = 0x41;
export const OP_LEADERBOARD = 0x42;
export const OP_STATS_REQ = 0x50;
export const OP_STATS_RESP = 0x51;
export const OP_MY_SKIN = 0x52;
export const OP_SPINE_REQ = 0x53; // client -> server: re-send first-sight trail spines
export const OP_STARS_STREAM = 0x54; // server → client: full star-list delta on change only (DESKTOP-LAG FIX 2026-12-11)
export const OP_FOOD_EATEN = 0x55; // server → client: positions of orbs the LOCAL player ate this tick (FOOD-EATEN-DELAY FIX 2026-12-12)
export const OP_PING = 0x60;
export const OP_PONG = 0x61;

// ─── Wire types (parsed view of server data) ────────────────────────────────

export interface RemoteSnake {
  id: string;
  name: string;
  hx: number;
  hy: number;
  angle: number;
  score: number;
  color: string;
  /** secondaryColor (head) — wire key `sc` for bandwidth parity with web */
  sc: string;
  ip: boolean; // isPlayer
  ib: boolean; // isBot
  bl: number; // bodyLen
  br: number; // bodyRadius
  bo: boolean; // boosting
  cc: number; // carriedChips
  ss?: number; // SPAWN SHIELD: remaining ms (real players only; 0/absent = none)
  si?: string; // skinId
  ra?: string; // rarity
  sp?: number[]; // first-sight trail spine [x0,y0,x1,y1,...] head→tail
}

export interface RemoteFood {
  x: number;
  y: number;
  r: number;
  color: string;
  m: boolean; // magnetized
}

export interface RemoteStar {
  x: number;
  y: number;
  value: number;
  id: number;
  radius: number;
}

export interface MinimapDot {
  x: number;
  y: number;
  score: number;
  isBot: boolean;
}

export interface LiveLeaderboardEntry {
  name: string;
  score: number;
  chips: number;
  isBot: boolean;
  isSelf: boolean;
}

export interface ServerLeaderboard {
  score: LiveLeaderboardEntry[];
  chips: LiveLeaderboardEntry[];
  totalAlive: number;
  selfRankScore: number;
  selfRankChips: number;
}

export interface GameSnapshot {
  tick: number;
  serverTimestampMs: number;
  boundaryRadius: number;
  snakes: RemoteSnake[];
  foods: RemoteFood[];
  stars: RemoteStar[];
  playerScore: number;
  playerKills: number;
  playerCarriedChips: number;
  minimapDots: MinimapDot[];
  mode?: 'full' | 'head-only';
  extractProgressMap?: Map<string, number>;
  // ISSUE-3 (death-to-food ~1s delay): snake ids the server reports as dead
  // since our last snapshot — the remote manager deletes these corpses the
  // same frame the corpse food arrives instead of holding them for the
  // 600ms vanish grace ON TOP of the food. Legacy servers never set the
  // death-list flag → this stays undefined (wire-compatible both ways).
  // ACCUMULATE (web parity 474213f): ids pile up across snapshot parses until
  // the manager consumes + clears them (snap.deadIds.length = 0).
  deadIds?: string[];
}

// ─── UTF-8 helpers (no TextEncoder/TextDecoder dependency — Hermes-safe) ───

export function utf8Encode(str: string): Uint8Array {
  // Fast path: pure ASCII (tokens, arena ids, most JSON)
  let ascii = true;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 0x7f) {
      ascii = false;
      break;
    }
  }
  if (ascii) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i);
    return out;
  }
  // General UTF-8
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
    } else if (b < 0xe0) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if (b < 0xf0) {
      out += String.fromCharCode(
        ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f),
      );
      i += 3;
    } else {
      const cp =
        ((b & 0x07) << 18) |
        ((bytes[i + 1] & 0x3f) << 12) |
        ((bytes[i + 2] & 0x3f) << 6) |
        (bytes[i + 3] & 0x3f);
      // Surrogate pair
      out += String.fromCharCode(0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff));
      i += 4;
    }
  }
  return out;
}

// ─── Binary Reader (bounds-checked — identical to web BinReader) ────────────

export class BinReader {
  private dv: DataView;
  private u8: Uint8Array;
  private pos = 0;

  constructor(buf: ArrayBuffer) {
    this.dv = new DataView(buf);
    this.u8 = new Uint8Array(buf);
  }

  get offset() {
    return this.pos;
  }
  get remaining() {
    return this.u8.length - this.pos;
  }

  private _need(n: number): void {
    if (this.pos + n > this.u8.length) {
      throw new RangeError(
        `BinReader OOB: need ${n} byte(s) at offset ${this.pos}, buffer is ${this.u8.length}`,
      );
    }
  }

  u8v(): number {
    this._need(1);
    const v = this.u8[this.pos];
    this.pos += 1;
    return v;
  }
  i8v(): number {
    this._need(1);
    const v = this.dv.getInt8(this.pos);
    this.pos += 1;
    return v;
  }
  u16v(): number {
    this._need(2);
    const v = this.dv.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  i16v(): number {
    this._need(2);
    const v = this.dv.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32v(): number {
    this._need(4);
    const v = this.dv.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  f32v(): number {
    this._need(4);
    const v = this.dv.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  f64v(): number {
    this._need(8);
    const v = this.dv.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  utf8(len: number): string {
    this._need(len);
    const bytes = this.u8.subarray(this.pos, this.pos + len);
    this.pos += len;
    return utf8Decode(bytes);
  }
}

// ─── Client → Server message builders ───────────────────────────────────────

export function buildAuthMsg(token: string): ArrayBuffer {
  const tokenBytes = utf8Encode(token);
  const buf = new ArrayBuffer(1 + 2 + tokenBytes.length);
  const dv = new DataView(buf);
  new Uint8Array(buf).set(tokenBytes, 3);
  dv.setUint8(0, OP_AUTH);
  dv.setUint16(1, tokenBytes.length, true);
  return buf;
}

export function buildJoinMsg(arenaId: string, useTicket = false): ArrayBuffer {
  const idBytes = utf8Encode(arenaId);
  const buf = new ArrayBuffer(1 + 1 + idBytes.length + (useTicket ? 1 : 0));
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint8(0, OP_JOIN);
  dv.setUint8(1, idBytes.length);
  u8.set(idBytes, 2);
  if (useTicket) dv.setUint8(2 + idBytes.length, 0x01);
  return buf;
}

export function buildInputMsg(
  angle: number,
  boost: boolean,
  seq: number,
  extractProgress = 0,
): ArrayBuffer {
  const buf = new ArrayBuffer(1 + 4 + 1 + 4 + 1);
  const dv = new DataView(buf);
  dv.setUint8(0, OP_INPUT);
  dv.setFloat32(1, angle, true);
  dv.setUint8(5, boost ? 1 : 0);
  dv.setUint32(6, seq, true);
  dv.setUint8(10, Math.min(255, Math.max(0, Math.round(extractProgress * 255))));
  return buf;
}

export function buildExtractMsg(): ArrayBuffer {
  const buf = new ArrayBuffer(1);
  new DataView(buf).setUint8(0, OP_EXTRACT);
  return buf;
}

export function buildPingMsg(): ArrayBuffer {
  const buf = new ArrayBuffer(1);
  new DataView(buf).setUint8(0, OP_PING);
  return buf;
}

/**
 * INVISIBLE-TAIL FIX (2026-12-02): build OP_SPINE_REQ — asks the server to
 * re-attach the first-sight trail spine for the given snake ids (the client
 * missed them: first-sight snapshot dropped under WS backpressure). Wire
 * format: [u8 op][u8 count][count × (u8 idLen + utf8 id)]. BYTE-EXACT with
 * the web client's buildSpineReqMsg (game-socket.ts).
 */
export function buildSpineReqMsg(ids: string[]): ArrayBuffer {
  const idBytes = ids.map((id) => utf8Encode(id));
  let total = 2;
  for (const b of idBytes) total += 1 + b.length;
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let off = 0;
  dv.setUint8(off, OP_SPINE_REQ); off += 1;
  dv.setUint8(off, Math.min(20, ids.length)); off += 1;
  for (let i = 0; i < ids.length && i < 20; i++) {
    const b = idBytes[i]!;
    dv.setUint8(off, b.length); off += 1;
    u8.set(b, off); off += b.length;
  }
  return buf;
}

export interface CustomSkinWire {
  colors: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  segments?: any[];
  bodyStyle: string;
  taperStyle: string;
  glow: boolean;
}

/** [op 0x52][u8 skinIdLen][skinId][u16 jsonLen][json] */
export function buildMySkinMsg(skinId: string, skinData: CustomSkinWire): ArrayBuffer {
  const idBytes = utf8Encode(skinId);
  const jsonBytes = utf8Encode(JSON.stringify(skinData));
  const buf = new ArrayBuffer(1 + 1 + idBytes.length + 2 + jsonBytes.length);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let off = 0;
  dv.setUint8(off, OP_MY_SKIN);
  off += 1;
  dv.setUint8(off, idBytes.length);
  off += 1;
  u8.set(idBytes, off);
  off += idBytes.length;
  dv.setUint16(off, jsonBytes.length, true);
  off += 2;
  u8.set(jsonBytes, off);
  return buf;
}

// NOTE: the web client has no OP_STATS_REQ request builder (the opcode is
// server→client only) — the dead buildStatsReqMsg was removed (audit item 10).

// ─── Snapshot parsing (byte-exact — see venom-arena-client game-socket.ts) ──
//
// Header (36 bytes):
//   [u8 0x21][u32 tick][f64 serverTimestampMs][f32 boundaryRadius][f32 playerScore]
//   [u16 playerKills][f32 playerCarriedChips][u8 flags]
//   [u16 snakeCount][u16 foodCount][u16 starCount][u16 minimapCount]
// flags: bit1 (0x02) head-only, bit2 (0x04) fresh food update.
//
// Snake record (33B base):
//   [u16 snakeIdIdx][u16 nameIdx][f32 hx][f32 hy][f32 angle][u32 score]
//   [u16 colorIdx][u16 headColIdx][u16 bodyLen][u16 bodyRadius×10][u8 sFlags]
//   [u16 skinIdx][u16 rarityIdx]
//   sFlags: bit0 isPlayer, bit1 isBot, bit2 boosting, bit3 hasChips (→ f32),
//           bit4 hasSpine (→ u8 pairs + pairs×[i16 x][i16 y]).
//   0xFFFF skin/rarity = absent.
//
// Food record (12B, only when fu flag): [f32 x][f32 y][u8 radiusRaw][u16 colorIdx][u8 fFlags]
//   radiusRaw = round(r*10) quantized (server RADIUS_TO_INDEX); legacy index
//   bytes 0/1/2 decode through the [2.8, 3.8, 5.0] lookup.
// Star record (15B): [f32 x][f32 y][f32 value][u16 id][u8 radius]
// Minimap record (7B): [i16 x][i16 y][u16 score][u8 flags] (coords ÷32767×mapHalf —
//   the socket's serverMapHalf when > 0, else the snapshot boundaryRadius)

// Legacy radius-index lookup — mirrors server StringTable.FOOD_RADII_LOOKUP.
// Index bytes 0/1/2 (old encoders / pre-indexed food chunks) decode to the
// CURRENT orb radii; every other byte is round(r*10) → r = raw / 10.
export const FOOD_RADII_LOOKUP = [2.8, 3.8, 5.0] as const;

/** Monotonic monotonic clock — mirrors performance.now() on the web. */
export function nowMs(): number {
  // RN exposes global performance (Hermes + RN 0.74+). Fallback to Date.now.
  // eslint-disable-next-line no-undef
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    // eslint-disable-next-line no-undef
    return performance.now();
  }
  return Date.now();
}

export interface ParsedLeaderboard {
  score: LiveLeaderboardEntry[];
  chips: LiveLeaderboardEntry[];
  totalAlive: number;
  selfRankScore: number;
  selfRankChips: number;
}

export function parseLeaderboard(r: BinReader): ParsedLeaderboard {
  const readList = (): LiveLeaderboardEntry[] => {
    const n = r.u8v();
    const list: LiveLeaderboardEntry[] = [];
    for (let i = 0; i < n; i++) {
      const nameLen = r.u8v();
      const name = r.utf8(nameLen);
      const score = r.u32v();
      const chips = r.u32v();
      const flags = r.u8v();
      list.push({ name, score, chips, isBot: (flags & 0x01) !== 0, isSelf: (flags & 0x02) !== 0 });
    }
    return list;
  };
  const score = readList();
  const chips = readList();
  const totalAlive = r.u16v();
  const selfRankScore = r.u16v();
  const selfRankChips = r.u16v();
  return { score, chips, totalAlive, selfRankScore, selfRankChips };
}

// ─── Pooled snapshot parser (zero-alloc — identical behavior to web) ────────
// Object pools prevent ~200K short-lived objects/sec on mobile → no GC churn,
// no OOM. RemoteSnakeManager copies every field off these objects, so mutating
// in place is safe.

export interface SnapshotParser {
  (r: BinReader): GameSnapshot;
  /** MINIMAP-HALF PLUMB (web game-socket.ts:793 parity): the web parser reads
   *  createGameSocket's closure `serverMapHalf` (the AUTH_OK / JOINED f32)
   *  when decoding minimap dots; this module-level factory cannot see that
   *  closure, so the socket pushes the value in whenever it changes
   *  (0 = unset → the parse falls back to the snapshot boundaryRadius). */
  setServerMapHalf(v: number): void;
}

export function parseBinarySnapshotFactory(stringTable: string[]): SnapshotParser {
  const _snakePool: RemoteSnake[] = [];
  const _foodPool: RemoteFood[] = [];
  const _starPool: RemoteStar[] = [];
  const _minimapPool: MinimapDot[] = [];
  const _parseFoods: RemoteFood[] = [];
  const _parseMinimap: MinimapDot[] = [];
  const _parseStars: RemoteStar[] = [];
  // ISSUE-3: reused death-id buffer — ACCUMULATES across parses until the
  // manager consumes + clears it (safety-reset only when > 1500 entries).
  const _parseDeadIds: string[] = [];
  let _parseSnakes: RemoteSnake[] = [];
  // MINIMAP-HALF PLUMB: serverMapHalf pushed in by the socket (setter below).
  let _serverMapHalf = 0;

  function st(idx: number): string {
    const v = stringTable[idx];
    return typeof v === 'string' ? v : '';
  }

  function parseBinarySnapshot(r: BinReader): GameSnapshot {
    const tick = r.u32v();
    const serverTimestampMs = r.f64v();
    const boundaryRadius = r.f32v();
    const playerScore = r.f32v();
    const playerKills = r.u16v();
    const playerCarriedChips = r.f32v();
    const flags = r.u8v();
    const isHeadOnly = (flags & 0x02) !== 0;
    const hasFoodUpdate = (flags & 0x04) !== 0;
    // ISSUE-3: bit 3 = trailing death-list present (u16 count + u16 indices,
    // written LAST by the server — legacy servers never set it)
    const hasDeathList = (flags & 0x08) !== 0;

    const snakeCount = Math.min(r.u16v(), 4096);
    const foodCount = Math.min(r.u16v(), 8192);
    const starCount = Math.min(r.u16v(), 4096);
    const minimapCount = Math.min(r.u16v(), 4096);

    // ── Snakes ──
    if (_parseSnakes.length !== snakeCount) {
      _parseSnakes = new Array(snakeCount);
    }
    for (let i = 0; i < snakeCount; i++) {
      const snakeIdIdx = r.u16v();
      const nameIdx = r.u16v();
      const headX = r.f32v();
      const headY = r.f32v();
      const angle = r.f32v();
      const score = r.u32v();
      const colorIdx = r.u16v();
      const headColIdx = r.u16v();
      const bodyLen = r.u16v();
      // WIRE FIX (server snapshot-encoder.ts:202): bodyRadius×10 is a U16 —
      // the old u8 read consumed only the low byte and desynced every field
      // after it in the snake record (sFlags/skin/rarity/optional tail).
      const bodyRadiusRaw = r.u16v();
      const sFlags = r.u8v();
      const skinIdx = r.u16v();
      const rarityIdx = r.u16v();
      // SPAWN SHIELD (V3): bit 5 = remaining shield ms (u16) — read order
      // must match the server snapshot-encoder exactly.
      const hasShieldRemain = (sFlags & 0x20) !== 0;
      const shieldRemain = hasShieldRemain ? r.u16v() : 0;
      const hasCarriedChips = (sFlags & 0x08) !== 0;
      const carriedChips = hasCarriedChips ? r.f32v() : 0;

      let snake = _snakePool[i];
      if (!snake) {
        snake = {
          id: '', name: '', hx: 0, hy: 0, angle: 0, score: 0,
          color: '', sc: '', ip: false, ib: false, bl: 0, br: 0,
          bo: false, cc: 0, ss: 0,
        };
        _snakePool[i] = snake;
      }
      snake.sp = undefined;
      snake.id = st(snakeIdIdx);
      snake.name = st(nameIdx);
      snake.hx = headX;
      snake.hy = headY;
      snake.angle = angle;
      snake.score = score;
      snake.color = st(colorIdx);
      snake.sc = st(headColIdx);
      snake.ip = (sFlags & 0x01) !== 0;
      snake.ib = (sFlags & 0x02) !== 0;
      snake.bl = bodyLen;
      snake.br = Math.max(4, bodyRadiusRaw / 10); // render floor (web:705)
      snake.bo = (sFlags & 0x04) !== 0;
      snake.ss = shieldRemain;
      snake.cc = carriedChips;
      snake.si = skinIdx !== 0xffff ? st(skinIdx) : undefined;
      snake.ra = rarityIdx !== 0xffff ? st(rarityIdx) : undefined;
      // T49 ANTI-PHANTOM-TAIL: first-sight spine of the snake's REAL trail
      if ((sFlags & 0x10) !== 0) {
        const spPairs = r.u8v();
        const sp: number[] = new Array(spPairs * 2);
        for (let k = 0; k < spPairs; k++) {
          sp[k * 2] = r.i16v();
          sp[k * 2 + 1] = r.i16v();
        }
        snake.sp = sp;
      }
      _parseSnakes[i] = snake;
    }

    // ── Foods (12 bytes each) — retained between updates; replaced only
    //    when the server marks a fresh food update (fu flag) ──
    const foods = _parseFoods;
    if (hasFoodUpdate) {
      foods.length = 0;
      for (let i = 0; i < foodCount; i++) {
        const x = r.f32v();
        const y = r.f32v();
        const radiusRaw = r.u8v();
        const colorIdx = r.u16v();
        const fFlags = r.u8v();
        // FOOD RADIUS DECODE (web game-socket.ts:747-749): the live server
        // encodes round(r*10) (quantized 0.1px); legacy index bytes 0/1/2
        // decode through the [2.8, 3.8, 5.0] lookup.
        const radius = radiusRaw <= 3 ? ([2.8, 3.8, 5.0][radiusRaw] ?? 2.8) : radiusRaw / 10;
        let f = _foodPool[i];
        if (!f) {
          f = { x: 0, y: 0, r: 0, color: '', m: false };
          _foodPool[i] = f;
        }
        f.x = x;
        f.y = y;
        f.r = radius;
        f.color = st(colorIdx);
        f.m = (fFlags & 0x01) !== 0;
        foods.push(f);
      }
    }

    // ── Stars (15 bytes each) ──
    const stars = _parseStars;
    stars.length = 0;
    for (let i = 0; i < starCount; i++) {
      const x = r.f32v();
      const y = r.f32v();
      const value = r.f32v();
      const id = r.u16v();
      const radius = r.u8v();
      let s = _starPool[i];
      if (!s) {
        s = { x: 0, y: 0, value: 0, id: 0, radius: 0 };
        _starPool[i] = s;
      }
      s.x = x;
      s.y = y;
      s.value = value;
      s.id = id;
      s.radius = radius;
      stars.push(s);
    }

    // ── Minimap dots (7 bytes each) — server sends empty list on most ticks;
    //    keep the previous dots so the minimap holds steady ──
    const minimapDots = _parseMinimap;
    if (minimapCount > 0) {
      minimapDots.length = 0;
      // MINIMAP-HALF (web game-socket.ts:793): prefer the socket's
      // serverMapHalf (AUTH_OK/JOINED); fall back to the snapshot header's
      // boundaryRadius when unset.
      const mmHalf = _serverMapHalf > 0 ? _serverMapHalf : boundaryRadius;
      for (let i = 0; i < minimapCount; i++) {
        const xRaw = r.i16v();
        const yRaw = r.i16v();
        const score = r.u16v();
        const mFlags = r.u8v();
        const x = (xRaw / 32767) * mmHalf;
        const y = (yRaw / 32767) * mmHalf;
        let dot = _minimapPool[i];
        if (!dot) {
          dot = { x: 0, y: 0, score: 0, isBot: false };
          _minimapPool[i] = dot;
        }
        dot.x = x;
        dot.y = y;
        dot.score = score;
        dot.isBot = (mFlags & 0x01) !== 0;
        minimapDots.push(dot);
      }
    }

    // ── ISSUE-3: trailing death list (flag 0x08, written after minimap) ──
    let deadIds: string[] | undefined;
    if (hasDeathList) {
      const deadCount = Math.min(r.u16v(), 2048);
      // ACCUMULATE: manager clears after applying (web parity 474213f).
      // Two snapshots can land within one render frame and only the newest
      // is applied — resetting this list per parse LOST the first snapshot's
      // deaths (web game-socket.ts:818-828).
      deadIds = _parseDeadIds;
      if (deadIds.length > 1500) deadIds.length = 0; // never consumed (safety)
      for (let i = 0; i < deadCount; i++) {
        deadIds.push(st(r.u16v()));
      }
    }

    return {
      tick,
      serverTimestampMs,
      boundaryRadius,
      snakes: _parseSnakes,
      foods,
      stars,
      playerScore,
      playerKills,
      playerCarriedChips,
      minimapDots,
      mode: isHeadOnly ? 'head-only' : 'full',
      deadIds,
    };
  }

  (parseBinarySnapshot as SnapshotParser).setServerMapHalf = (v: number): void => {
    _serverMapHalf = v;
  };
  return parseBinarySnapshot as SnapshotParser;
}
