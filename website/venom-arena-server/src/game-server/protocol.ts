// NaagMoney — Binary WebSocket Protocol Definition

// ── Opcodes (u8) ──────────────────────────────────────────────────────────────

export const OP = {
  AUTH: 0x01,
  AUTH_OK: 0x02,
  AUTH_FAIL: 0x03,

  JOIN: 0x10,
  JOINED: 0x11,
  JOIN_ERROR: 0x12,

  INPUT: 0x20,
  SNAPSHOT: 0x21,

  EXTRACT: 0x30,
  KILLED: 0x31,
  MATCH_END: 0x32,
  EXTRACT_FAIL: 0x33,
  EXTRACT_PROGRESS: 0x35,
  ERROR: 0x34,

  CUSTOM_SKIN: 0x40,
  STRING_TABLE: 0x41,
  // FIX O8: server-authoritative global leaderboard, sent every 500ms
  LEADERBOARD: 0x42,

  STATS_REQ: 0x50,
  STATS_RESP: 0x51,
  MY_SKIN: 0x52, // client -> server: fresh skin data on join
  // INVISIBLE-TAIL FIX (2026-12-02): client -> server — re-attach the
  // first-sight trail spine for these snake ids (the client missed the
  // spine: its first-sight snapshot was dropped under WS backpressure /
  // worker saturation, and spineSent was already stamped). Server clears
  // the stamp so the NEXT snapshot re-embeds the real trail.
  SPINE_REQ: 0x53,

  // FIX H5: heartbeat. Client pings every 10s; server pongs immediately.
  // Lets the server detect ghost (backgrounded) connections via activity
  // timestamps, and lets the client detect zombie sockets (OPEN but dead).
  PING: 0x60,
  PONG: 0x61,
} as const;

let _cachedEncodeSnapshot: any = null;

// ── StringTable ───────────────────────────────────────────────────────────────

/** Maps strings to u16 indices for compact binary encoding. */
export class StringTable {
  strings: string[] = [];
  private _index: Map<string, number> = new Map();

  /** Food radius lookup table: index → actual radius value.
   *  NEON SERPENTS: chunky orbs — MUST match FOOD_RADII in
   *  src/lib/snake/config.ts and the client decoders. */
  static FOOD_RADII_LOOKUP = [2.0, 3.0, 4.0];

  /** Reverse lookup: radius value → index (returns 0 if not found) */
  static RADIUS_TO_INDEX(r: number): number {
    const idx = StringTable.FOOD_RADII_LOOKUP.indexOf(r);
    return idx >= 0 ? idx : 0;
  }

  /** Return existing index for a string, or assign a new one. */
  getOrAdd(str: string): number {
    const existing = this._index.get(str);
    if (existing !== undefined) return existing;
    const idx = this.strings.length;
    this.strings.push(str);
    this._index.set(str, idx);
    return idx;
  }

  /** ISSUE-3: true when this table already knows the string — used to filter
   *  snapshot death lists so a connection only receives deaths of snakes it
   *  has actually seen (no string-table growth for far-away corpses). */
  has(str: string): boolean {
    return this._index.has(str);
  }

  /** Return string at index, or empty string if out of bounds. */
  get(idx: number): string {
    return idx >= 0 && idx < this.strings.length ? this.strings[idx] : '';
  }

  /** Encode a STRING_TABLE delta message containing only the given new indices. */
  encodeDelta(newIndices: number[]): ArrayBuffer {
    const wb = new WriteBuffer(2 + newIndices.length * 3); // OP + count + avg string
    wb.writeU8(OP.STRING_TABLE);
    wb.writeU16(newIndices.length);
    for (const idx of newIndices) {
      wb.writeU16(idx);
      const str = this.strings[idx] ?? '';
      wb.writeStringWithLen(str);
    }
    return wb.toBuffer();
  }
}

// ── WriteBuffer ───────────────────────────────────────────────────────────────

/** Growable binary buffer for building protocol messages. */
export class WriteBuffer {
  private buf: ArrayBuffer;
  private view: DataView;
  private u8: Uint8Array;
  private pos: number;

  constructor(initialCapacity = 256) {
    this.buf = new ArrayBuffer(initialCapacity);
    this.view = new DataView(this.buf);
    this.u8 = new Uint8Array(this.buf);
    this.pos = 0;
  }

  private _ensure(needed: number): void {
    if (this.pos + needed <= this.buf.byteLength) return;
    let newCap = this.buf.byteLength;
    while (newCap < this.pos + needed) newCap *= 2;
    const newBuf = new ArrayBuffer(newCap);
    const newU8 = new Uint8Array(newBuf);
    newU8.set(this.u8);
    this.buf = newBuf;
    this.view = new DataView(newBuf);
    this.u8 = newU8;
  }

  reset(): void {
    this.pos = 0;
  }

  writeU8(v: number): this {
    this._ensure(1);
    this.view.setUint8(this.pos, v & 0xff);
    this.pos += 1;
    return this;
  }

  writeU16(v: number): this {
    this._ensure(2);
    this.view.setUint16(this.pos, v & 0xffff, true); // little-endian
    this.pos += 2;
    return this;
  }

  writeU32(v: number): this {
    this._ensure(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
    return this;
  }

  writeI16(v: number): this {
    this._ensure(2);
    this.view.setInt16(this.pos, v, true);
    this.pos += 2;
    return this;
  }

  writeF32(v: number): this {
    this._ensure(4);
    this.view.setFloat32(this.pos, v, true);
    this.pos += 4;
    return this;
  }

  writeF64(v: number): this {
    this._ensure(8);
    this.view.setFloat64(this.pos, v, true);
    this.pos += 8;
    return this;
  }

  /** Write raw UTF-8 bytes (no length prefix — caller handles length). */
  writeString(str: string): this {
    const bytes = new TextEncoder().encode(str);
    this._ensure(bytes.length);
    this.u8.set(bytes, this.pos);
    this.pos += bytes.length;
    return this;
  }

  /** Write u8 length prefix then UTF-8 bytes. */
  writeStringWithLen(str: string): this {
    const bytes = new TextEncoder().encode(str);
    this._ensure(1 + bytes.length);
    this.view.setUint8(this.pos, bytes.length & 0xff);
    this.pos += 1;
    this.u8.set(bytes, this.pos);
    this.pos += bytes.length;
    return this;
  }

  /** Write raw Uint8Array bytes directly */
  writeBytes(bytes: Uint8Array): this {
    this._ensure(bytes.byteLength);
    this.u8.set(bytes, this.pos);
    this.pos += bytes.byteLength;
    return this;
  }

  toBuffer(): ArrayBuffer {
    return this.buf.slice(0, this.pos);
  }

  byteLength(): number {
    return this.pos;
  }
}

// ── WSPlayerConnection ────────────────────────────────────────────────────────

/**
 * Wraps a Bun WebSocket to provide a `.emit(event, data)` drop-in API.
 * The game server's existing `player.socket.emit('snapshot', data)` calls
 * continue to work, but now encode to binary instead of JSON.
 */
export class WSPlayerConnection {
  ws: any; // Bun WebSocket
  id: string;
  stringTable: StringTable;
  // FIX MULTI-2: per-connection cursor — how many table entries this client
  // has RECEIVED. Deltas are computed from this cursor, so a client that
  // joins late or reconnects (its client-side table is wiped on every socket
  // open) gets the FULL accumulated table before its next snapshot, no
  // matter which connection interned the strings or when.
  private knownStrings = 0;
  private _alive = true;
  static backpressureDrops = 0;
  static backpressureQueued = 0;

  constructor(ws: any, id: string) {
    this.ws = ws;
    this.id = id;
    // FIX MULTI-2: each connection owns a PRIVATE StringTable. (The old
    // optional sharedTable parameter was never wired by any caller, and its
    // comment promised per-connection deltas that the per-encode newStrings
    // computation cannot deliver — removed so the dead hazard cannot be
    // "wired in" later and silently starve late joiners of table entries.)
    this.stringTable = new StringTable();
  }

  get alive(): boolean {
    return this._alive && this.ws.readyState === 1;
  }

  /** Drop-in replacement for socket.io's .emit() */
  emit(event: string, data?: any): void {
    if (!this.alive) return;
    switch (event) {
      case 'snapshot':
        this._sendSnapshot(data);
        break;
      case 'joined':
        this._sendJoined(data);
        break;
      case 'killed':
        this._sendKilled(data);
        break;
      case 'matchEnd':
        this._sendMatchEnd(data);
        break;
      case 'error':
        this._sendError(data);
        break;
      case 'customSkin':
        this._sendCustomSkin(data);
        break;
      case 'extractProgress':
        this._sendExtractProgress(data);
        break;
      case 'extractFailed':
        this._sendExtractFailed(data);
        break;
      case 'leaderboard':
        this._sendLeaderboard(data);
        break;
      default:
        console.warn('[WSConn] Unknown event:', event);
    }
  }

  // ── Private send methods ──────────────────────────────────────────────────

  private _sendSnapshot(data: any): void {
    try {
      if (!_cachedEncodeSnapshot) {
        // Audit GAME-22: investigated and RETAINED the require() pattern.
        // A top-level `import { encodeSnapshot }` causes a circular-dependency
        // TDZ ("Cannot access 'ST' before initialization") because
        // snapshot-encoder.ts imports StringTable + WriteBuffer from THIS file.
        // require() defers resolution until first call, by which point both
        // modules are fully initialized. _sendSnapshot is synchronous so
        // dynamic import() can't be used. This is the correct pattern here.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        _cachedEncodeSnapshot = require('./snapshot-encoder').encodeSnapshot;
      }
      const { buffer } = _cachedEncodeSnapshot(data, this.stringTable);

      // FIX MULTI-2: send EVERYTHING this connection has never received
      // (cursor → current table length) before the snapshot that references
      // those indices. Correct for first join, late join into a populated
      // arena, and post-reconnect tables alike — the delta is cumulative
      // per connection instead of "strings added during this one encode".
      const tableLen = this.stringTable.strings.length;
      if (tableLen > this.knownStrings) {
        const pending: number[] = [];
        for (let i = this.knownStrings; i < tableLen; i++) pending.push(i);
        if (!this.send(this.stringTable.encodeDelta(pending))) return;
        this.knownStrings = tableLen;
      }

      this.send(buffer);
    } catch (e) {
      console.error('[WSConn] Failed to encode snapshot:', e);
    }
  }

  private _sendJoined(data: any): void {
    const snakeId: string = data.snakeId ?? '';
    const mapHalf: number = data.config?.mapHalf ?? 2000;

    // Register strings in the table — the client receives them via the
    // cursor delta that precedes its next snapshot (FIX MULTI-2). The old
    // immediate delta send here is redundant under the cursor model and is
    // removed; the JOINED payload itself carries snakeId as a raw string.
    this.stringTable.getOrAdd(snakeId);
    this.stringTable.getOrAdd(String(mapHalf));

    const wb = new WriteBuffer(64);
    wb.writeU8(OP.JOINED);
    wb.writeStringWithLen(snakeId);
    wb.writeF32(mapHalf);

    this.send(wb.toBuffer(), true);
  }

  private _sendKilled(data: any): void {
    const wb = new WriteBuffer(128);
    const killerName: string = data.killerName ?? '';
    const killerId: string = data.killerId ?? '';
    const killerIsBot: boolean = data.killerIsBot ?? false;
    const killerTag: string = data.killerTag ?? '';

    // flags bit 0: killerIsBot
    const flags: number = killerIsBot ? 0x01 : 0x00;

    // Field order MUST match the client parser (game-socket.ts handleKilled):
    //   killerName → killerId (E6, ALWAYS written, may be empty) → killerTag (ALWAYS written, may be empty) → flags
    wb.writeU8(OP.KILLED);
    wb.writeStringWithLen(killerName);
    wb.writeStringWithLen(killerId);
    wb.writeStringWithLen(killerTag);
    wb.writeU8(flags);

    this.send(wb.toBuffer());
  }

  private _sendMatchEnd(data: any): void {
    const wb = new WriteBuffer(128);
    const outcome: string = data.outcome ?? 'death';
    const score: number = data.score ?? 0;
    const kills: number = data.kills ?? 0;
    const duration: number = data.durationSeconds ?? 0;

    wb.writeU8(OP.MATCH_END);

    if (outcome === 'extract') {
      // Extract outcome
      const carriedChips: number = data.carriedChips ?? 0;
      const commission: number = data.commission ?? 0;
      const bankedAmount: number = data.bankedAmount ?? 0;
      const chipsEarned: number = data.chipsEarned ?? 0;

      wb.writeU8(0x01); // outcome = extract
      wb.writeU32(score);
      wb.writeU16(kills);
      wb.writeU32(duration);
      wb.writeF32(carriedChips);
      wb.writeF32(commission);
      wb.writeF32(bankedAmount);
      wb.writeF32(chipsEarned);
    } else {
      // Death outcome
      const reason: string = data.reason ?? '';
      const killerTag: string = data.killerTag ?? '';
      const killerIsBot: boolean = data.killerIsBot ?? false;
      const chipsLost: number = data.chipsLost ?? 0;

      wb.writeU8(0x00); // outcome = death
      wb.writeU32(score);
      wb.writeU16(kills);
      wb.writeU32(duration);
      wb.writeStringWithLen(reason);
      wb.writeStringWithLen(killerTag);
      // flags bit 0: killerIsBot — MUST reflect the real value (client reads it)
      wb.writeU8(killerIsBot ? 0x01 : 0x00);
      wb.writeF32(chipsLost);
    }

    this.send(wb.toBuffer());
  }

  private _sendError(data: any): void {
    const wb = new WriteBuffer(256);
    const message: string = data.message ?? 'Unknown error';

    wb.writeU8(OP.ERROR);
    wb.writeStringWithLen(message);

    this.send(wb.toBuffer());
  }

  private _sendCustomSkin(data: any): void {
    const wb = new WriteBuffer(1024);
    const snakeId: string = data.snakeId ?? '';
    const skinId: string = data.skinId ?? '';
    const skinData: any = data.data ?? {};

    // Serialize skin data as JSON string
    const jsonStr: string = JSON.stringify(skinData);
    const jsonBytes = new TextEncoder().encode(jsonStr);

    wb.writeU8(OP.CUSTOM_SKIN);
    wb.writeStringWithLen(snakeId);
    wb.writeStringWithLen(skinId);
    wb.writeU16(jsonBytes.length);
    wb.writeString(jsonStr);

    this.send(wb.toBuffer());
  }

  private _sendExtractFailed(data: any): void {
    const wb = new WriteBuffer(256);
    const reason: string = data.reason ?? 'Extraction failed';

    wb.writeU8(OP.EXTRACT_FAIL);
    wb.writeStringWithLen(reason);

    this.send(wb.toBuffer());
  }

  // NEW: broadcast extraction progress to all players in the arena.
  private _sendExtractProgress(data: any): void {
    const wb = new WriteBuffer(128);
    const snakeId: string = data.snakeId ?? '';
    const progress: number = Math.min(255, Math.max(0, Math.round((data.progress ?? 0) * 255)));

    wb.writeU8(OP.EXTRACT_PROGRESS);
    wb.writeStringWithLen(snakeId);
    wb.writeU8(progress);

    this.send(wb.toBuffer());
  }

  // FIX O8: server-authoritative global leaderboard (two top-10 lists + ranks).
  // [u8 op][u8 scoreCount]{entries}[u8 chipsCount]{entries}[u16 totalAlive]
  // [u16 selfRankScore][u16 selfRankChips]
  // entry: [u8 nameLen][utf8][u32 score][u32 chips][u8 flags: bit0=isBot bit1=isSelf]
  private _sendLeaderboard(data: any): void {
    const score: any[] = data.score ?? [];
    const chips: any[] = data.chips ?? [];
    const wb = new WriteBuffer(512 + score.length * 64 + chips.length * 64);

    wb.writeU8(OP.LEADERBOARD);
    wb.writeU8(Math.min(20, score.length));
    for (let i = 0; i < score.length && i < 20; i++) {
      const e = score[i];
      wb.writeStringWithLen(String(e.name ?? '?').slice(0, 24));
      wb.writeU32(Math.max(0, Math.floor(e.score ?? 0)) >>> 0);
      wb.writeU32(Math.max(0, Math.floor(e.chips ?? 0)) >>> 0);
      wb.writeU8((e.isBot ? 1 : 0) | (e.isSelf ? 2 : 0));
    }
    wb.writeU8(Math.min(20, chips.length));
    for (let i = 0; i < chips.length && i < 20; i++) {
      const e = chips[i];
      wb.writeStringWithLen(String(e.name ?? '?').slice(0, 24));
      wb.writeU32(Math.max(0, Math.floor(e.score ?? 0)) >>> 0);
      wb.writeU32(Math.max(0, Math.floor(e.chips ?? 0)) >>> 0);
      wb.writeU8((e.isBot ? 1 : 0) | (e.isSelf ? 2 : 0));
    }
    wb.writeU16((data.totalAlive ?? 0) & 0xffff);
    wb.writeU16((data.selfRankScore ?? 0) & 0xffff);
    wb.writeU16((data.selfRankChips ?? 0) & 0xffff);

    this.send(wb.toBuffer());
  }

  /**
   * Leaderboard Pre-Encoding (Phase 1 Optimization):
   * Sends the pre-encoded leaderboard ranking binary bundle once per second,
   * stamping only the player-specific selfRankScore and selfRankChips.
   */
  sendLeaderboardPreEncoded(prefixBytes: Uint8Array, selfRankScore: number, selfRankChips: number): void {
    const totalLen = prefixBytes.length + 4;
    const buf = new ArrayBuffer(totalLen);
    const u8 = new Uint8Array(buf);
    u8.set(prefixBytes, 0);
    const dv = new DataView(buf);
    dv.setUint16(prefixBytes.length, selfRankScore & 0xffff, true);
    dv.setUint16(prefixBytes.length + 2, selfRankChips & 0xffff, true);
    this.send(buf);
  }

  /**
   * Send raw binary buffer (for STRING_TABLE deltas, etc.).
   * AUDIT FIX 2026-09-14 #5: backpressure check — if the client's send buffer
   * exceeds 256KB (slow consumer), skip the send. The next snapshot will catch
   * up. This prevents slow clients from accumulating unbounded buffers → OOM.
   */
  send(buf: ArrayBuffer, bypassBackpressure = false): boolean {
    if (!this.alive) return false;
    try {
      // Render snapshots are disposable; control/economy messages can bypass
      // this queue guard. This prevents a dropped STRING_TABLE delta from
      // advancing knownStrings and permanently desynchronizing the client.
      if (!bypassBackpressure && this.ws.bufferedAmount && this.ws.bufferedAmount > 65536) {
        WSPlayerConnection.backpressureDrops++;
        return false;
      }
      const result = this.ws.send(buf);
      if (typeof result === 'number') {
        if (result === -1) WSPlayerConnection.backpressureQueued++;
        if (result === 0) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * P0-GAMESERVER Part 1: Send a snapshot buffer that was encoded by a worker
   * thread (snapshot-worker.ts). This is the worker-pool equivalent of the
   * synchronous `_sendSnapshot` path — same wire bytes, same string-table
   * delta handling, same backpressure check.
   *
   * The worker ran `encodeSnapshot(data, localTable)` against a LOCAL copy of
   * the connection's StringTable seeded with `strings` (the snapshot we took
   * at post time). New strings it added during encode are passed back in
   * `newStrings`; we apply them to the LIVE per-connection table here via
   * `getOrAdd` (idempotent for existing strings, appends new ones in the
   * SAME order the worker assigned them → indices in the worker-emitted
   * buffer match the live table exactly).
   *
   * After applying newStrings, we send the cursor→tableLen string-table
   * delta FIRST (so the client knows the strings referenced by the snapshot
   * before parsing it), then the snapshot buffer. Same order as _sendSnapshot.
   *
   * Caller MUST verify `stringTable.strings.length === expectedLen` before
   * calling (i.e. no other code path grew the table between post time and
   * result application). If that invariant doesn't hold, the caller must
   * fall back to the synchronous `emit('snapshot', data)` path instead.
   */
  sendEncodedSnapshot(buffer: ArrayBuffer, newStrings: string[]): void {
    if (!this.alive) return;
    try {
      for (let i = 0; i < newStrings.length; i++) {
        this.stringTable.getOrAdd(newStrings[i]);
      }
      const tableLen = this.stringTable.strings.length;
      if (tableLen > this.knownStrings) {
        const pending: number[] = [];
        for (let i = this.knownStrings; i < tableLen; i++) pending.push(i);
        if (!this.send(this.stringTable.encodeDelta(pending))) return;
        this.knownStrings = tableLen;
      }
      this.send(buffer);
    } catch (e) {
      console.error('[WSConn] Failed to send pre-encoded snapshot:', e);
    }
  }

  // Audit GAME-26 fix: removed the unused `_force` parameter (socket.io API
  // compatibility leftover that was ignored — this.close() is always graceful).
  disconnect(): void {
    this.close();
  }

  close(): void {
    this._alive = false;
    try {
      this.ws.close();
    } catch {}
  }
}

/**
 * Pre-encodes the shared global leaderboard ranking bundle (OP, score list, chips list, totalAlive)
 * once per second across all players, eliminating lockstep per-player allocation and string encoding.
 */
export function preEncodeLeaderboardBundle(scoreEntries: any[], chipsEntries: any[], totalAlive: number): Uint8Array {
  const wb = new WriteBuffer(512 + scoreEntries.length * 64 + chipsEntries.length * 64);
  wb.writeU8(OP.LEADERBOARD);
  wb.writeU8(Math.min(20, scoreEntries.length));
  for (let i = 0; i < scoreEntries.length && i < 20; i++) {
    const e = scoreEntries[i];
    wb.writeStringWithLen(String(e.name ?? '?').slice(0, 24));
    wb.writeU32(Math.max(0, Math.floor(e.score ?? 0)) >>> 0);
    wb.writeU32(Math.max(0, Math.floor(e.chips ?? 0)) >>> 0);
    wb.writeU8(e.isBot ? 1 : 0);
  }
  wb.writeU8(Math.min(20, chipsEntries.length));
  for (let i = 0; i < chipsEntries.length && i < 20; i++) {
    const e = chipsEntries[i];
    wb.writeStringWithLen(String(e.name ?? '?').slice(0, 24));
    wb.writeU32(Math.max(0, Math.floor(e.score ?? 0)) >>> 0);
    wb.writeU32(Math.max(0, Math.floor(e.chips ?? 0)) >>> 0);
    wb.writeU8(e.isBot ? 1 : 0);
  }
  wb.writeU16((totalAlive ?? 0) & 0xffff);
  return new Uint8Array(wb.toBuffer());
}
