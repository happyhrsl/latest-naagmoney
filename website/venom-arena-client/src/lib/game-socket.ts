// ============================================================================
// Game Socket — Raw WebSocket client with binary protocol for online multiplayer
// Connects to the player's regional game server for optimal latency.
// ============================================================================

import { registerCustomSkinData , clearCustomSkinCache } from '@/lib/snake/skin-registry';
import { generateCustomSegments } from '@/components/panels/cosmetics/cosmetics-utils';
import { apiUrl } from '@/lib/api-base';

// ─── Snapshot Types (compact format — shortened keys for bandwidth) ────────

interface RemoteSnake {
  ss?: number;      // SPAWN SHIELD: remaining ms (real players only, 0/absent = none)
  id: string;
  name: string;
  hx: number;
  hy: number;
  angle: number;
  score: number;
  color: string;
  sc: string;        // secondaryColor (shortened)
  ip: boolean;       // isPlayer
  ib: boolean;       // isBot
  bl: number;        // bodyLen
  br: number;        // bodyRadius
  bo: boolean;       // boosting
  cc: number;        // carriedChips (only > 0 for real players)
  si?: string;       // skinId
  ra?: string;       // rarity
  sp?: number[];     // T49: first-sight trail spine [x0,y0,x1,y1,...] (head → tail)
}

export interface RemoteFood {
  x: number;
  y: number;
  r: number;
  color: string;
  m: boolean;  // magnetized
}

export interface MinimapDot {
  x: number;
  y: number;
  score: number;
  isBot: boolean;
}

interface RemoteStar {
  x: number;
  y: number;
  value: number;
  id: number;
  radius: number;   // visual radius (matches dead player's body width)
}

// FIX O8: server-authoritative global leaderboard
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
  mode?: 'full' | 'head-only'; // snapshot mode from server
  extractProgressMap?: Map<string, number>; // NEW: extraction progress for OTHER players
  // ISSUE-3 (death-to-food ~1s delay): snake ids the server reports as dead
  // since our last snapshot. The remote manager deletes these corpses the
  // same frame the corpse food arrives instead of holding them for the
  // 600ms vanish grace ON TOP of the food.
  deadIds?: string[];
}

// ─── Hook State ─────────────────────────────────────────────────────────────

export type ConnectionStatus = 'connecting' | 'connected' | 'error' | 'disconnected';

interface GameSocketState {
  status: ConnectionStatus;
  snapshot: GameSnapshot | null;
  error: string | null;
  extractFailed: string | null;
  extractProgressMap?: Map<string, number>;
  /** P0-CONN-TIMEOUT: one-shot signal that the FIRST connection of the
   *  session failed to reach AUTH_OK within FIRST_CONNECT_TIMEOUT_MS.
   *  Consumer must show a "Game server unreachable" overlay with Retry /
   *  Back-to-Lobby. Distinct from reconnect failures (those use the existing
   *  exponential backoff up to MAX_RECONNECT and never set this flag). */
  firstConnectFailed: boolean;
  matchEnd: {
    outcome: string; score: number; kills: number; durationSeconds?: number; reason?: string;
    killerTag?: string | null; killerIsBot?: boolean; chipsLost?: number;
    carriedChips?: number; commission?: number; bankedAmount?: number; chipsEarned?: number;
  } | null;
  killerName: string | null;
  killerId: string | null;
  killerTag: string | null;
  killerIsBot: boolean;
  serverMapHalf: number | null;
  /** FIX O2: true once JOINED confirmed and a live snake exists on the server —
   *  lets the UI un-latch a disconnect-induced dead-state on resume. */
  joinedInGame: boolean;
  /** FIX MULTI-1: this device's snake id from the server's JOINED message.
   *  The ONLY authoritative self marker — the snapshot isPlayer flag is set
   *  on every real player and must never be used to pick "me". */
  selfSnakeId: string | null;
  /** FIX O8: server-authoritative global leaderboard (null until first message) */
  leaderboard: ServerLeaderboard | null;
  /** Network/gameplay telemetry: latest server snapshot age and inter-snapshot gap. */
  snapshotAgeMs: number;
  /** Client-observed arrival gap between snapshots. */
  snapshotGapMs: number;
  /** Server-side cadence inferred from authoritative timestamps. */
  serverSnapshotGapMs: number;
}

// ─── Binary Opcodes ─────────────────────────────────────────────────────────

const OP_AUTH       = 0x01;
const OP_AUTH_OK    = 0x02;
const OP_AUTH_FAIL  = 0x03;
const OP_JOIN       = 0x10;
const OP_JOINED     = 0x11;
const OP_JOIN_ERROR = 0x12;
const OP_INPUT      = 0x20;
const OP_SNAPSHOT   = 0x21;
const OP_EXTRACT    = 0x30;
const OP_KILLED     = 0x31;
const OP_MATCH_END  = 0x32;
const OP_EXTRACT_FAIL = 0x33;
const OP_EXTRACT_PROGRESS = 0x35; // NEW: extraction ring progress broadcast
const OP_ERROR      = 0x34;
const OP_CUSTOM_SKIN = 0x40;
const OP_MY_SKIN    = 0x52; // client -> server: fresh skin data on join (0x50 was taken by STATS_REQ)
const OP_SPINE_REQ  = 0x53; // client -> server: re-send first-sight trail spines for these snake ids
const OP_STRING_TABLE = 0x41;
const OP_LEADERBOARD = 0x42; // FIX O8: server-authoritative global leaderboard
// FIX H5: heartbeat — client pings every 10s, server pongs. Detects half-dead
// mobile connections that keep readyState OPEN after backgrounding.
const OP_PING       = 0x60;
const OP_PONG       = 0x61;

// ─── Heartbeat / lifecycle tuning (FIX H5) ─────────────────────────────────

const HEARTBEAT_INTERVAL_MS = 10000;      // client ping cadence
const PONG_TIMEOUT_MS = 30000;            // no pong for 30s → zombie socket
const MAX_SNAPSHOT_STALENESS_MS = 2500;   // snapshots stopped → force reconnect on resume

// P0-CONN-TIMEOUT: hard cap for the FIRST connection of a session. If the
// socket hasn't reached AUTH_OK within this window, ABORT the reconnect loop
// and surface a 'firstConnectFailed' one-shot so the UI can show a "Game
// server unreachable" overlay with Retry / Back-to-Lobby. Mid-match reconnects
// (after a successful first connection) are NOT capped — they keep the
// existing exponential backoff up to MAX_RECONNECT, since the player has
// invested game state and deserves more patience.
const FIRST_CONNECT_TIMEOUT_MS = 20000;

// ─── Binary Reader Helper ───────────────────────────────────────────────────

class BinReader {
  private dv: DataView;
  private u8: Uint8Array;
  private pos = 0;

  constructor(buf: ArrayBuffer) {
    this.dv = new DataView(buf);
    this.u8 = new Uint8Array(buf);
  }

  get offset() { return this.pos; }
  get remaining() { return this.u8.length - this.pos; }

  /** FIX H4: bounds-check EVERY read. A truncated snapshot (mobile network
   *  handoff, proxy hiccup) used to read undefined bytes silently or throw a
   *  raw RangeError deep inside parse code — the exact crash class fixed on
   *  the server. Now it throws immediately with context, and the message
   *  dispatcher catches + drops it. */
  private _need(n: number): void {
    if (this.pos + n > this.u8.length) {
      throw new RangeError(`BinReader OOB: need ${n} byte(s) at offset ${this.pos}, buffer is ${this.u8.length}`);
    }
  }

  u8v(): number { this._need(1); const v = this.u8[this.pos]; this.pos += 1; return v; }
  i8v(): number { this._need(1); const v = this.dv.getInt8(this.pos); this.pos += 1; return v; }
  u16v(): number { this._need(2); const v = this.dv.getUint16(this.pos, true); this.pos += 2; return v; }
  i16v(): number { this._need(2); const v = this.dv.getInt16(this.pos, true); this.pos += 2; return v; }
  u32v(): number { this._need(4); const v = this.dv.getUint32(this.pos, true); this.pos += 4; return v; }
  f32v(): number { this._need(4); const v = this.dv.getFloat32(this.pos, true); this.pos += 4; return v; }
  f64v(): number { this._need(8); const v = this.dv.getFloat64(this.pos, true); this.pos += 8; return v; }

  utf8(len: number): string {
    this._need(len);
    const bytes = this.u8.slice(this.pos, this.pos + len);
    this.pos += len;
    return new TextDecoder().decode(bytes);
  }
}

// ─── Binary Writer Helpers ──────────────────────────────────────────────────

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

function buildJoinMsg(arenaId: string, useTicket = false): ArrayBuffer {
  const enc = new TextEncoder();
  const idBytes = enc.encode(arenaId);
  // Optional trailing flag byte (locked spec 2026-09-04): 0x01 = redeem a
  // Virtual Ticket for this join (free Jade Corridor entry). Older servers
  // ignore trailing bytes; the server reads it only when present.
  const buf = new ArrayBuffer(1 + 1 + idBytes.length + (useTicket ? 1 : 0));
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint8(0, OP_JOIN);
  dv.setUint8(1, idBytes.length);
  u8.set(idBytes, 2);
  if (useTicket) dv.setUint8(2 + idBytes.length, 0x01);
  return buf;
}

function buildInputMsg(angle: number, boost: boolean, seq: number, extractProgress: number = 0): ArrayBuffer {
  const buf = new ArrayBuffer(1 + 4 + 1 + 4 + 1);
  const dv = new DataView(buf);
  dv.setUint8(0, OP_INPUT);
  dv.setFloat32(1, angle, true);
  dv.setUint8(5, boost ? 1 : 0);
  dv.setUint32(6, seq, true);
  dv.setUint8(10, Math.min(255, Math.max(0, Math.round(extractProgress * 255))));
  return buf;
}

function buildExtractMsg(): ArrayBuffer {
  const buf = new ArrayBuffer(1);
  new DataView(buf).setUint8(0, OP_EXTRACT);
  return buf;
}

/** FIX H5: 1-byte heartbeat ping. */
function buildPingMsg(): ArrayBuffer {
  const buf = new ArrayBuffer(1);
  new DataView(buf).setUint8(0, OP_PING);
  return buf;
}

/**
 * INVISIBLE-TAIL FIX (2026-12-02): build OP_SPINE_REQ — asks the server to
 * re-attach the first-sight trail spine for the given snake ids (the client
 * missed them: first-sight snapshot dropped under WS backpressure). Wire
 * format: [u8 op][u8 count][count × (u8 idLen + utf8 id)].
 */
function buildSpineReqMsg(ids: string[]): ArrayBuffer {
  const enc = new TextEncoder();
  const idBytes = ids.map((id) => enc.encode(id));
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

/**
 * Build OP_MY_SKIN message (client -> server).
 * Sent right after 'joined' so the server always has fresh skin data from
 * localStorage (just-edited, current device state). The server broadcasts
 * this to all other players in the arena. No DB read needed for rendering.
 *
 * Binary format:
 *   [1 opcode][1 skinIdLen][skinId][2 jsonLen][json]
 * where json = { colors: string[], bodyStyle, taperStyle, glow }
 */
function buildMySkinMsg(skinId: string, skinData: { colors: string[]; bodyStyle: string; taperStyle: string; glow: boolean }): ArrayBuffer {
  const enc = new TextEncoder();
  const idBytes = enc.encode(skinId);
  const jsonStr = JSON.stringify(skinData);
  const jsonBytes = enc.encode(jsonStr);
  const buf = new ArrayBuffer(1 + 1 + idBytes.length + 2 + jsonBytes.length);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let off = 0;
  dv.setUint8(off, OP_MY_SKIN); off += 1;
  dv.setUint8(off, idBytes.length); off += 1;
  u8.set(idBytes, off); off += idBytes.length;
  dv.setUint16(off, jsonBytes.length, true); off += 2;
  u8.set(jsonBytes, off);
  return buf;
}

// ─── Connection Manager ────────────────────────────────────────────────────

export function createGameSocket(onStateChange: (state: GameSocketState) => void) {
  let ws: WebSocket | null = null;
  let currentSnapshot: GameSnapshot | null = null;
  let currentStatus: ConnectionStatus = 'disconnected';
  let currentError: string | null = null;
  let matchEndData: {
    outcome: string; score: number; kills: number; durationSeconds?: number; reason?: string;
    killerTag?: string | null; killerIsBot?: boolean; chipsLost?: number;
    carriedChips?: number; commission?: number; bankedAmount?: number; chipsEarned?: number;
  } | null = null;
  let extractFailedReason: string | null = null;
// NEW: Map<snakeId, progress 0-1> — extraction progress for OTHER players
let extractProgressMap = new Map<string, number>();
  let killerName: string | null = null;
  let killerId: string | null = null;
  let killerTag: string | null = null;
  let killerIsBot = true;
  let serverMapHalf: number | null = null;
  let inputSeq = 0;

  // String table for server string references
  const stringTable: string[] = [];

  // Reconnection state
  // FIX H5: exponential backoff with jitter instead of 5 fixed 1s retries.
  // A 10-second phone call used to burn all 5 attempts in 5 seconds while
  // backgrounded, leaving the game permanently stuck in 'error'.
  let reconnectAttempts = 0;
  let currentWsId = 0;
  let closedWsId = 0; // FIX: captures the wsId at socket creation time for onClose comparison // FIX: unique ID per WebSocket — onClose only reconnects if the closed socket is the current one
  let isReconnecting = false; // FIX: prevent double-connect on screen resume
  const MAX_RECONNECT = 50;
  let savedToken = '';
  let savedArenaId = '';
  let savedUseTicket = false;
  let savedGamePort = 3001;
  let savedWsUrl: string | null = null;
  let intentionalDisconnect = false;

  // P1-SESSION-SECURITY PART B: game-token refresh for long matches (>1h).
  // The 1-hour game-token JWT expires mid-match; on WS reconnect after 1h
  // match/verify rejects with `exp` expired → 'Session expired' overlay.
  // savedTokenExpiresAt tracks the JWT's exp (Date.now()-ms) so attemptReconnect
  // can pre-emptively refresh the token via refreshTokenFn (provided by the
  // OnlineSnakeGame component, which holds the session cookie) BEFORE the
  // reconnect attempt builds the AUTH message. The OnlineSnakeGame ALSO arms
  // a pre-emptive setTimeout at (expiresAt - 5min) so the common case
  // (still-connected, token about to expire) refreshes without a disconnect;
  // the pre-reconnect refresh here only fires in the race where the player
  // was disconnected when the timer would have fired.
  let savedTokenExpiresAt = 0;
  let refreshTokenFn: (() => Promise<string | null>) | null = null;
  // Refresh lead time: if the token would expire within this window, refresh
  // before reconnecting. 5min matches the OnlineSnakeGame pre-emptive timer
  // window — leaves comfortable headroom for the fetch round-trip.
  const TOKEN_REFRESH_LEAD_MS = 5 * 60 * 1000;

  // P0-CONN-TIMEOUT: FIRST-connection hard cap state. The timer starts in
  // connect() and is cancelled on the first AUTH_OK (handleAuthOk). If it
  // fires while !everConnected, we ABORT the reconnect loop and emit a
  // one-shot 'firstConnectFailed' so the UI shows "Game server unreachable".
  let firstConnectTimer: ReturnType<typeof setTimeout> | null = null;
  let firstConnectFailed = false;

  // FIX (hotfix-1.3): auto-JOIN guard state.
  // everConnected — this session completed AUTH_OK at least once.
  // joinedInGame  — the server currently holds a LIVE snake for us:
  //   set true on JOINED, cleared on KILLED / MATCH_END / disconnect.
  // Used by handleAuthOk: a reconnect after death/extract must NOT silently
  // auto-join a fresh snake (that re-charged the Arena Entry without the player
  // pressing Play). A reconnect while alive mid-match SHOULD re-join — the
  // server migrates the live snake to the new socket without charging.
  let everConnected = false;
  let joinedInGame = false;
  // FIX MULTI-1: snake id assigned by the server on JOINED — the authoritative
  // self identity for snapshot matching (exposed to consumers via emit()).
  let selfSnakeId: string | null = null;

  // FIX H5: heartbeat + lifecycle state
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastPongAt = 0;
  let lastSnapshotAt = 0;
  let lastSnapshotReceiveAtMs = 0;
  let lastServerSnapshotTimestampMs = 0;
  let snapshotAgeMs = 0;
  let snapshotGapMs = 0;
  let serverSnapshotGapMs = 0;
  let visibilityHandler: (() => void) | null = null;
  let serverLeaderboard: ServerLeaderboard | null = null; // FIX O8

  // Pre-allocated parse buffers (avoid GC from array creation every 50ms)
  const _parseFoods: RemoteFood[] = [];
  const _parseMinimap: MinimapDot[] = [];
  const _minimapPool: MinimapDot[] = []; // FIX O11: pooled dot objects
  const _parseStars: RemoteStar[] = [];
  // ISSUE-3: reused death-id buffer (consumed synchronously by the manager
  // before the next snapshot parse, so reuse is safe — same pattern as above)
  const _parseDeadIds: string[] = [];

  // Pre-allocated snake array for snapshots
  let _parseSnakes: RemoteSnake[] = [];

  // FIX OOM: object pools for snakes/foods/stars — mirrors _minimapPool.
  // Without these, parseBinarySnapshot allocated up to ~4096 snake + ~8192
  // food + ~4096 star objects per snapshot (20 Hz) ≈ 200K short-lived
  // objects/sec → mobile Chrome GC churn → renderer OOM ("Aw, Snap!").
  // Downstream (RemoteSnakeManager) copies every field off these objects
  // (verified), so mutating in place is safe. Snake `sp` (spine) is retained
  // by ref as pendingSpine until rebuildPath consumes it — cleared at the
  // start of each parse iteration to prevent stale-spine aliasing.
  const _snakePool: RemoteSnake[] = [];
  const _foodPool: RemoteFood[] = [];
  const _starPool: RemoteStar[] = [];

  function st(idx: number): string {
    return stringTable[idx] ?? '';
  }

  function emit() {
    onStateChange({
      status: currentStatus,
      snapshot: currentSnapshot,
      error: currentError,
      extractFailed: extractFailedReason,
      extractProgressMap,
      firstConnectFailed,
      matchEnd: matchEndData,
      killerName,
      killerId,
      killerTag,
      killerIsBot,
      serverMapHalf,
      joinedInGame,
      selfSnakeId,
      leaderboard: serverLeaderboard,
      snapshotAgeMs,
      snapshotGapMs,
      serverSnapshotGapMs,
    });
    // One-shot: clear after emitting so consumer only sees it once
    extractFailedReason = null;
    // NOTE: do NOT clear extractProgressMap here — it needs to persist between snapshots
    firstConnectFailed = false;
  }

  // FIX O8: parse the server leaderboard message
  function handleLeaderboard(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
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
    serverLeaderboard = { score, chips, totalAlive, selfRankScore, selfRankChips };
    emit();
  }

  // ── Binary message handlers ──────────────────────────────────────────────

  function handleStringTable(r: BinReader) {
    const count = r.u16v();
    for (let i = 0; i < count; i++) {
      const idx = r.u16v();
      const len = r.u8v();
      const str = r.utf8(len);
      stringTable[idx] = str;
    }
  }

  function handleAuthOk(r: BinReader) {
    isReconnecting = false; // FIX: connection succeeded — clear the reconnecting flag
    const mapHalf = r.f32v();
    serverMapHalf = mapHalf;
    currentStatus = 'connected';
    reconnectAttempts = 0;
    const firstAuth = !everConnected;
    everConnected = true;
    // P0-CONN-TIMEOUT: first connection reached AUTH_OK — cancel the 20s hard
    // cap. From here on, mid-match disconnects use the existing exponential
    // backoff up to MAX_RECONNECT (no hard timeout — the player has invested
    // game state and deserves more patience than a first-time connector).
    if (firstAuth) stopFirstConnectTimer();
    emit();
    // FIX (hotfix-1.3): auto-JOIN policy.
    //  - First AUTH_OK of the session: JOIN immediately (player pressed Play).
    //  - Reconnect while still alive mid-match (joinedInGame): JOIN again —
    //    the server migrates the live snake to this socket WITHOUT charging
    //    the Arena Entry a second time.
    //  - Reconnect after death/extract (!joinedInGame): DO NOT join. The old
    //    behavior auto-joined a fresh snake here and silently re-charged the
    //    Arena Entry whenever the socket dropped after death or app backgrounding.
    //    The death/match-end screen stays up; the player rejoins manually.
    if (ws && ws.readyState === WebSocket.OPEN && (firstAuth || joinedInGame)) {
      ws.send(buildJoinMsg(savedArenaId, savedUseTicket));
    } else if (!firstAuth && !joinedInGame) {
      console.log('[GameSocket] Reconnected after match end — auto-JOIN skipped (Arena Entry guard)');
    }
  }

  function handleAuthFail(r: BinReader) {
    const len = r.u8v();
    const reason = r.utf8(len);
    currentError = reason;
    currentStatus = 'error';
    emit();
  }

  function handleJoined(r: BinReader) {
    const snakeIdLen = r.u8v();
    const snakeId = r.utf8(snakeIdLen);
    const mapHalf = r.f32v();
    console.log('[GameSocket] Joined arena as', snakeId, 'mapHalf:', mapHalf);
    serverMapHalf = mapHalf;
    joinedInGame = true; // FIX (hotfix-1.3): live snake exists on the server
    selfSnakeId = snakeId; // FIX MULTI-1: authoritative self identity
    emit();

    // Send fresh skin data from localStorage to the server.
    // This ensures other players always see the CURRENT skin (just-edited,
    // current device state) — no stale DB reads, no defaults.
    // The server broadcasts it to all other players in the arena.
    try {
      const raw = localStorage.getItem('venom_custom_skin_state');
      if (raw) {
        const state = JSON.parse(raw);
        if (state.useCustomSkin && state.currentSkin && state.customSkinSegments?.length) {
          // Reconstruct skin data from localStorage segments
          const colors = state.customSkinSegments.map((s: any) => s.color);
          // Derive bodyStyle/taperStyle/glow from segments (defaults if not stored)
          const shapes = new Set(state.customSkinSegments.map((s: any) => s.shape));
          let bodyStyle = 'smooth';
          if (shapes.has('spike')) bodyStyle = 'spike';
          else if (shapes.has('diamond')) bodyStyle = 'diamond';
          else if (shapes.has('square')) bodyStyle = 'square';
          const hasGlow = state.customSkinSegments.some((s: any) => s.glow);
          const segments = state.customSkinSegments.map((s: any) => ({ color: s.color, shape: s.shape, glow: !!s.glow, sizeScale: s.sizeScale ?? 1.0 }));
          const skinData = { colors, segments, bodyStyle, taperStyle: 'natural', glow: hasGlow };
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(buildMySkinMsg(state.currentSkin, skinData));
          }
        }
      }
    } catch (e) {
      console.warn('[GameSocket] Failed to send OP_MY_SKIN:', e);
    }
  }

  function handleJoinError(r: BinReader) {
    const len = r.u8v();
    const reason = r.utf8(len);
    currentError = reason;
    currentStatus = 'error';
    emit();
  }

  function parseBinarySnapshot(r: BinReader): GameSnapshot {
    const tick = r.u32v();
    const serverTimestampMs = r.f64v();
    const boundaryRadius = r.f32v();
    const playerScore = r.f32v();
    const playerKills = r.u16v();
    const playerCarriedChips = r.f32v();
    const flags = r.u8v();
    // bit 0: isSpectator (reserved), bit 1: head-only mode
    const isHeadOnly = (flags & 0x02) !== 0;
    const hasFoodUpdate = (flags & 0x04) !== 0;
    // ISSUE-3: bit 3 = trailing death-list present (u16 count + u16 indices)
    const hasDeathList = (flags & 0x08) !== 0;

    const snakeCount = Math.min(r.u16v(), 4096);
    const foodCount = Math.min(r.u16v(), 8192);
    const starCount = Math.min(r.u16v(), 4096);
    const minimapCount = Math.min(r.u16v(), 4096);
    // FIX H4: caps above are cheap insurance — a corrupted count byte can no
    // longer drive a huge parse loop even before the bounds checker fires.

    // ── Parse snakes ──
    // Reuse array if possible, otherwise allocate new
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
      const bodyRadiusRaw = r.u8v();
      const sFlags = r.u8v();
      const skinIdx = r.u16v();
      const rarityIdx = r.u16v();
      // SPAWN SHIELD (V3): bit 5 = remaining shield ms follows (u16).
      // Server writes it between rarityIdx and carriedChips — read order MUST
      // match snapshot-encoder.ts exactly.
      const hasShieldRemain = (sFlags & 0x20) !== 0;
      const shieldRemain = hasShieldRemain ? r.u16v() : 0;
      const hasCarriedChips = (sFlags & 0x08) !== 0;
      const carriedChips = hasCarriedChips ? r.f32v() : 0;

      // FIX OOM: reuse a pooled snake object instead of allocating a fresh
      // one every snapshot. RemoteSnakeManager copies every field off this
      // object, so mutating in place is safe. `sp` is cleared first because
      // pendingSpine retains the array by ref until rebuildPath consumes it.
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
      snake.br = bodyRadiusRaw / 10;
      snake.bo = (sFlags & 0x04) !== 0;
      snake.ss = shieldRemain;
      snake.cc = carriedChips;
      // Clear optional skin/rarity fields when absent so a previous snake
      // reusing this pool slot can't leak its skin id into a different snake.
      // Downstream reads `rs.si || 'skin-default'` / `rs.ra || 'common'`, so
      // undefined is equivalent to the original "field absent" behavior.
      snake.si = skinIdx !== 0xFFFF ? st(skinIdx) : undefined;
      snake.ra = rarityIdx !== 0xFFFF ? st(rarityIdx) : undefined;
      // T49 ANTI-PHANTOM-TAIL: first-sight spine of the snake's REAL trail.
      // Without it the client fabricated a straight full-length tail opposite
      // the heading — the server hitbox followed the true trail meanwhile, so
      // players died crossing a region that rendered empty ("way was clear
      // still I died") and the elimination banner drew a giant phantom tail.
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

      // Debug log for first snake — DEV ONLY (FIX O16: this logged at 20 Hz
      // in production builds, spamming consoles and costing frame time)
      if (i === 0 && process.env.NODE_ENV !== 'production') {
        console.log('[GameSocket] First snake:', snake.name, 'bodyLen:', bodyLen, 'bodyRadiusRaw:', bodyRadiusRaw, 'sFlags:', sFlags.toString(16), 'score:', score);
      }
    }

    // ── Parse foods (12 bytes each) ──
    const foods = _parseFoods;
    // Food is viewport-streamed at 5Hz and intentionally omitted from the
    // other snapshots. Only replace the retained food set when the server
    // explicitly marks this snapshot as a fresh food update. This preserves
    // the optimization without making food blink/disappear between updates.
    if (hasFoodUpdate) {
      foods.length = 0;
      for (let i = 0; i < foodCount; i++) {
        const x = r.f32v();
        const y = r.f32v();
        const radiusIdx = r.u8v();
        const colorIdx = r.u16v();
        const fFlags = r.u8v();
        let radius: number;
        // NEON SERPENTS: chunky orbs — MUST match server FOOD_RADII_LOOKUP
        // (venom-arena-server/src/game-server/protocol.ts) and FOOD_RADII.
        if (radiusIdx === 0) radius = 2.0;
        else if (radiusIdx === 1) radius = 3.0;
        else radius = 4.0;
        // FIX OOM: reuse pooled food objects (RemoteSnakeManager.buildFoodArray
        // copies every field off, so mutating in place is safe).
        let f = _foodPool[i];
        if (!f) { f = { x: 0, y: 0, r: 0, color: '', m: false }; _foodPool[i] = f; }
        f.x = x;
        f.y = y;
        f.r = radius;
        f.color = st(colorIdx);
        f.m = (fFlags & 0x01) !== 0;
        foods.push(f);
      }
    }

    // ── Parse stars (15 bytes each) ──
    const stars = _parseStars;
    stars.length = 0;
    for (let i = 0; i < starCount; i++) {
      const x = r.f32v();
      const y = r.f32v();
      // FIX O14: f32 value (was u16 — high-value stars displayed clamped)
      const value = r.f32v();
      const id = r.u16v();
      const radius = r.u8v();
      // FIX OOM: reuse pooled star objects (consumed read-only by drawStarChip
      // within the render frame, never retained).
      let s = _starPool[i];
      if (!s) { s = { x: 0, y: 0, value: 0, id: 0, radius: 0 }; _starPool[i] = s; }
      s.x = x;
      s.y = y;
      s.value = value;
      s.id = id;
      s.radius = radius;
      stars.push(s);
    }

    // ── Parse minimap dots (7 bytes each) ──
    // FIX O11: the server only rebuilds minimap dots every 4th snapshot (5Hz)
    // and sends an EMPTY dot list otherwise — keep the previous dots so the
    // minimap holds steady instead of blinking empty. Objects are POOLED:
    // re-allocating ~1000 dots per snapshot was 20K objects/sec of GC churn.
    const minimapDots = _parseMinimap;
    if (minimapCount > 0) {
      minimapDots.length = 0;
      for (let i = 0; i < minimapCount; i++) {
        const xRaw = r.i16v();
        const yRaw = r.i16v();
        const score = r.u16v();
        const mFlags = r.u8v();
        // Decompress: val / 32767 * boundaryRadius
        const x = (xRaw / 32767) * boundaryRadius;
        const y = (yRaw / 32767) * boundaryRadius;
        let dot = _minimapPool[i];
        if (!dot) { dot = { x: 0, y: 0, score: 0, isBot: false }; _minimapPool[i] = dot; }
        dot.x = x;
        dot.y = y;
        dot.score = score;
        dot.isBot = (mFlags & 0x01) !== 0;
        minimapDots.push(dot);
      }
    }

    // ── ISSUE-3: parse the trailing death list (flag 0x08, written LAST) ──
    // Every index resolves through the string table to a snake id we have
    // already seen. Legacy servers never set the flag → zero cost.
    let deadIds: string[] | undefined;
    if (hasDeathList) {
      const deadCount = Math.min(r.u16v(), 2048);
      if (deadCount > 0) {
        deadIds = _parseDeadIds;
        deadIds.length = 0;
        for (let i = 0; i < deadCount; i++) {
          deadIds.push(st(r.u16v()));
        }
      } else {
        deadIds = _parseDeadIds;
        deadIds.length = 0;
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

  function handleSnapshot(data: ArrayBuffer) {
    const r = new BinReader(data);
    // Skip opcode byte
    r.u8v();
    currentSnapshot = parseBinarySnapshot(r);
    const receiveNow = Date.now();
    snapshotAgeMs = Math.max(0, receiveNow - currentSnapshot.serverTimestampMs);
    snapshotGapMs = lastSnapshotReceiveAtMs > 0
      ? Math.max(0, receiveNow - lastSnapshotReceiveAtMs)
      : 0;
    serverSnapshotGapMs = lastServerSnapshotTimestampMs > 0
      ? Math.max(0, currentSnapshot.serverTimestampMs - lastServerSnapshotTimestampMs)
      : 0;
    lastSnapshotReceiveAtMs = receiveNow;
    lastServerSnapshotTimestampMs = currentSnapshot.serverTimestampMs;
    lastSnapshotAt = performance.now(); // FIX H5: staleness tracking
    emit();
  }

  function handleKilled(data: ArrayBuffer) {
    joinedInGame = false; // FIX (hotfix-1.3): snake no longer live
      clearCustomSkinCache(); // FIX: prevent cache memory leak on death/extract
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const killerNameLen = r.u8v();
    killerName = r.utf8(killerNameLen);
    // E6: killer snakeId — exact highlight match on the death screen
    const killerIdLen = r.u8v();
    killerId = killerIdLen > 0 ? r.utf8(killerIdLen) : null;
    const killerTagLen = r.u8v();
    killerTag = killerTagLen > 0 ? r.utf8(killerTagLen) : null;
    const kFlags = r.u8v();
    killerIsBot = (kFlags & 0x01) !== 0;
    emit();
  }

  function handleMatchEnd(data: ArrayBuffer) {
    joinedInGame = false; // FIX (hotfix-1.3): match over — no live snake
      clearCustomSkinCache(); // FIX: prevent cache memory leak on match end
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const outcome = r.u8v();

    if (outcome === 0) {
      // Death outcome
      const score = r.u32v();
      const kills = r.u16v();
      const duration = r.u32v();
      const reasonLen = r.u8v();
      const reason = r.utf8(reasonLen);
      const kTagLen = r.u8v();
      const kTag = kTagLen > 0 ? r.utf8(kTagLen) : null;
      const mFlags = r.u8v();
      const kIsBot = (mFlags & 0x01) !== 0;
      const chipsLost = r.f32v();

      matchEndData = {
        outcome: 'death',
        score,
        kills,
        durationSeconds: duration,
        reason,
        killerTag: kTag,
        killerIsBot: kIsBot,
        chipsLost,
      };
    } else if (outcome === 1) {
      // Extract outcome
      const score = r.u32v();
      const kills = r.u16v();
      const duration = r.u32v();
      const carriedChips = r.f32v();
      const commission = r.f32v();
      const bankedAmount = r.f32v();
      const chipsEarned = r.f32v();

      matchEndData = {
        outcome: 'extract',
        score,
        kills,
        durationSeconds: duration,
        carriedChips,
        commission,
        bankedAmount,
        chipsEarned,
      };
    }
    emit();
  }

  function handleExtractFail(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const len = r.u8v();
    extractFailedReason = r.utf8(len);
    emit();
  }

  // NEW: handle extraction progress broadcast from other players
  function handleExtractProgress(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const len = r.u8v();
    const snakeId = r.utf8(len);
    const progress = r.u8v() / 255;
    // Create a NEW Map so React detects the change (mutations to the same Map are invisible to React)
    const newMap = new Map(extractProgressMap);
    if (progress > 0) {
      newMap.set(snakeId, progress);
    } else {
      newMap.delete(snakeId);
    }
    extractProgressMap = newMap;
    emit();
  }

  function handleError(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const len = r.u8v();
    const reason = r.utf8(len);
    currentError = reason;
    currentStatus = 'error';
    // FIX MULTI-3: the server took this session over (the same account joined
    // from another device/tab) and is about to close this socket. Auto-
    // reconnecting would re-JOIN and steal the snake BACK from the new
    // session, restarting a cross-device control war — suppress it and let
    // the UI show the message and return to the lobby.
    if (reason === 'SESSION_TAKEN_OVER') {
      intentionalDisconnect = true;
      joinedInGame = false;
      selfSnakeId = null;
      stopHeartbeat();
      detachVisibility();
      clearCustomSkinCache(); // FIX: prevent cache memory leak on disconnect
    }
    // P1-SESSION-SECURITY PART A: the game server's periodic banned re-check
    // (startBannedRecheck in mini-services/game-server/index.ts) fired and
    // detected a positive banned flag mid-match. The server emits OP_ERROR
    // with the literal sentinel 'banned' so we can recognize it here. Suppress
    // auto-reconnect (an admin just banned this account — reconnecting would
    // re-auth and immediately get kicked again, in a tight loop) and let the
    // UI render the dedicated 'Your account has been banned' overlay (see
    // OnlineSnakeGame.tsx — it maps state.error === 'banned' to the overlay).
    if (reason === 'banned') {
      intentionalDisconnect = true;
      joinedInGame = false;
      selfSnakeId = null;
      stopHeartbeat();
      detachVisibility();
      stopFirstConnectTimer(); // P0-CONN-TIMEOUT: don't leave the 20s timer armed
    }
    emit();
  }

  // FIX CROSS-ACCOUNT: when the player switches accounts, clear the runtime
  // customSkinSegmentsCache so the old account's skins don't bleed into the
  // new account's game. This prevents "I have admin's skin" + lag/hangs.
  if (typeof window !== 'undefined') {
    window.addEventListener('naagmoney:account-switch', () => {
      clearCustomSkinCache();
      // Also clear the current snapshot so stale snakes don't render
      currentSnapshot = null;
    });
  }

  function handleCustomSkin(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const snakeIdLen = r.u8v();
    const snakeId = r.utf8(snakeIdLen);
    const skinIdLen = r.u8v();
    const skinId = r.utf8(skinIdLen);
    const jsonLen = r.u16v();
    const jsonStr = r.utf8(jsonLen);

    try {
      const skinData = JSON.parse(jsonStr);
      // Use full segment data if provided (OP_MY_SKIN sends exact segments
      // with shape + sizeScale per segment). Fall back to regenerate for
      // older clients that only send colors + bodyStyle/taperStyle.
      const segments = (skinData.segments && skinData.segments.length > 0)
        ? skinData.segments
        : generateCustomSegments(
            skinData.colors,
            skinData.bodyStyle as any,
            skinData.taperStyle as any,
            skinData.glow,
          );
      registerCustomSkinData(snakeId, skinData.colors, segments);
    } catch (e) {
      console.warn('[GameSocket] Failed to register remote custom skin:', e);
    }
  }

  // ── WebSocket message dispatcher ─────────────────────────────────────────

  function onMessage(event: MessageEvent) {
    if (!(event.data instanceof ArrayBuffer)) return;
    const u8 = new Uint8Array(event.data);
    if (u8.length < 1) return;
    const opcode = u8[0];

    // FIX H4: wrap the whole dispatch. Any malformed server message now gets
    // logged and dropped instead of throwing inside the WS event chain.
    try {
      switch (opcode) {
        case OP_PONG:
          lastPongAt = performance.now(); // FIX H5: heartbeat liveness
          break;
        case OP_STRING_TABLE: {
          const r = new BinReader(event.data);
          r.u8v(); // skip opcode
          handleStringTable(r);
          break;
        }
        case OP_AUTH_OK: {
          const r = new BinReader(event.data);
          r.u8v();
          handleAuthOk(r);
          break;
        }
        case OP_AUTH_FAIL: {
          const r = new BinReader(event.data);
          r.u8v();
          handleAuthFail(r);
          break;
        }
        case OP_JOINED: {
          const r = new BinReader(event.data);
          r.u8v();
          handleJoined(r);
          break;
        }
        case OP_JOIN_ERROR: {
          const r = new BinReader(event.data);
          r.u8v();
          handleJoinError(r);
          break;
        }
        case OP_SNAPSHOT:
          handleSnapshot(event.data);
          break;
        case OP_KILLED:
          handleKilled(event.data);
          break;
        case OP_MATCH_END:
          handleMatchEnd(event.data);
          break;
        case OP_EXTRACT_FAIL:
          handleExtractFail(event.data);
          break;
        case OP_EXTRACT_PROGRESS:
          handleExtractProgress(event.data);
          break;
        case OP_ERROR:
          handleError(event.data);
          break;
        case OP_CUSTOM_SKIN:
          handleCustomSkin(event.data);
          break;
        case OP_LEADERBOARD:
          handleLeaderboard(event.data);
          break;
      }
    } catch (err) {
      console.warn(`[GameSocket] Dropped malformed message (opcode 0x${opcode.toString(16)}):`, err);
    }
  }

  function onOpen() {
    // FIX H9: reset the string table on EVERY socket open (including
    // reconnects). The server keeps a FRESH per-connection table and resends
    // every string the client needs as deltas on the first snapshot, so a
    // stale table (server restarted mid-session → indices shifted) can only
    // produce wrong names/colors. Clearing is always safe here.
    stringTable.length = 0;
    // Send AUTH immediately on connect
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(buildAuthMsg(savedToken));
    }
  }

  function onClose() {
    stopHeartbeat();
    if (intentionalDisconnect) return;
    // FIX: Delay the reconnect decision by 500ms. During SILENT TAKEOVER,
    // the server closes the old socket. The client's onClose fires immediately.
    // But the visibility handler (or another reconnect path) may have ALREADY
    // started creating a new socket. By delaying 500ms, we give the new socket
    // time to be created + increment currentWsId. Then we check if the closed
    // socket's ID is stale.
    const closedId = closedWsId;
    console.log('[GameSocket] WebSocket closed, waiting 500ms before reconnect decision...');
    setTimeout(() => {
      if (intentionalDisconnect) return;
      if (closedId !== currentWsId) {
        console.log('[GameSocket] Ignoring close — new socket already active (id=' + currentWsId + ')');
        return;
      }
      // Check if a new socket was already created + is open
      if (ws && ws.readyState === WebSocket.OPEN) {
        console.log('[GameSocket] Ignoring close — new socket already OPEN');
        return;
      }
      console.log('[GameSocket] No new socket active, attempting reconnect...');
      attemptReconnect();
    }, 500);
  }

  /** FIX H5: exponential backoff with jitter — 1s, 2s, 4s … capped at 15s. */
  function reconnectDelayMs(attempt: number): number {
    const base = Math.min(1000 * Math.pow(2, Math.max(0, attempt - 1)), 15000);
    return Math.floor(base + Math.random() * 300);
  }

  async function refreshFleetRouteForReconnect(): Promise<void> {
    try {
      const regionRes = await fetch(apiUrl('/api/player/region-server'), {
        cache: 'no-store',
      });
      if (!regionRes.ok) return;
      const data = await regionRes.json();
      const server = data?.server;
      if (!server) return;

      const gamePort = Number(server.port || 3001);
      const serverHost = String(server.host || '');
      const serverWsUrl = server.wsUrl ? String(server.wsUrl) : '';
      const serverTls = server.tls === true;
      if (serverWsUrl) {
        savedWsUrl = serverWsUrl;
      } else if (serverHost) {
        const browserHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
        const isLocal = serverHost === 'localhost' || serverHost === '127.0.0.1';
        const proto = (serverTls || (browserHttps && !isLocal)) ? 'wss:' : 'ws:';
        savedWsUrl = (gamePort === 80 || gamePort === 443)
          ? `${proto}//${serverHost}`
          : `${proto}//${serverHost}:${gamePort}`;
      }
      if (server.port) savedGamePort = gamePort;
      // SANDBOX/LOOPBACK GUARD (same as the connect() flow): on a loopback
      // browser the allocator's gateway URL cannot work — use the direct
      // ws://127.0.0.1:<port> dev branch instead. On an http: page, downgrade
      // a same-host wss: URL to ws:.
      if (typeof window !== 'undefined') {
        const pageHost = window.location.hostname;
        const browserIsLoopback = pageHost === 'localhost' || pageHost === '127.0.0.1';
        if (browserIsLoopback) {
          savedWsUrl = '';
        } else if (window.location.protocol === 'http:' && savedWsUrl.startsWith('wss:')) {
          try {
            const u = new URL(savedWsUrl);
            if (u.hostname === pageHost) savedWsUrl = `ws:${savedWsUrl.slice(4)}`;
          } catch { /* keep original */ }
        }
      }
      console.log(`[GameSocket] Reconnect fleet refresh -> ${savedWsUrl || 'unchanged'}`);
    } catch {
      // Keep the last known route; the subsequent connection attempt can still
      // succeed if the previous host recovered.
    }
  }

  async function attemptReconnect() {
    if (reconnectAttempts >= MAX_RECONNECT) {
      console.error('[GameSocket] All reconnection attempts exhausted');
      currentError = 'Unable to connect to game server';
      currentStatus = 'error';
      emit();
      return;
    }

    reconnectAttempts++;
    const delay = reconnectDelayMs(reconnectAttempts);
    console.log(`[GameSocket] Reconnect attempt ${reconnectAttempts}/${MAX_RECONNECT} in ${delay}ms`);

    setTimeout(async () => {
      if (intentionalDisconnect) return;

      // A saved WS endpoint is useful for fast reconnects, but it must not
      // become a permanent pin to a failed host. After two failed attempts,
      // re-run fleet allocation so host crashes/drains can fail over.
      if (reconnectAttempts >= 2) {
        await refreshFleetRouteForReconnect();
      }
      // P1-SESSION-SECURITY PART B: pre-reconnect token refresh.
      // If the saved token is within TOKEN_REFRESH_LEAD_MS of expiry (or
      // already expired), refresh it BEFORE building the AUTH message so a
      // long-match (>1h) reconnect uses a fresh token, not the stale one.
      // The session cookie is valid for 7-30d (far longer than the 1h game-
      // token), so the refresh fetch succeeds even when the WS itself was
      // down for hours. If the refresh fails (session cookie expired), stop
      // the reconnect loop and surface 'Session expired — please log in
      // again' so the UI can prompt re-login instead of silently looping.
      if (
        refreshTokenFn &&
        savedTokenExpiresAt > 0 &&
        savedTokenExpiresAt - Date.now() < TOKEN_REFRESH_LEAD_MS
      ) {
        try {
          const fresh = await refreshTokenFn();
          if (!fresh) {
            intentionalDisconnect = true;
            reconnectAttempts = MAX_RECONNECT;
            stopHeartbeat();
            detachVisibility();
            stopFirstConnectTimer();
            currentError = 'Session expired — please log in again';
            currentStatus = 'error';
            emit();
            return;
          }
          // refreshTokenFn updated savedToken + savedTokenExpiresAt via
          // updateToken() (the OnlineSnakeGame refresh path calls it).
        } catch (err) {
          console.warn('[GameSocket] Pre-reconnect token refresh failed:', err);
          // Fall through — try reconnecting with the existing token. If it
          // really is expired, the server's AUTH_FAIL will surface 'invalid_token'
          // and the OnlineSnakeGame will route the player to re-login.
        }
      }
      currentStatus = 'connecting';
      emit();
      createWsConnection();
    }, delay);
  }

  // ── FIX H5: heartbeat + visibility lifecycle ────────────────────────────

  function startHeartbeat(): void {
    stopHeartbeat();
    lastPongAt = performance.now();
    heartbeatTimer = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      if (now - lastPongAt > PONG_TIMEOUT_MS) {
        // Zombie socket: readyState OPEN but no pong for 30s (typical after
        // mobile network handoff). Force close — onClose triggers reconnect.
        console.warn('[GameSocket] Heartbeat timeout (no pong for 30s) — forcing reconnect');
        try { ws.close(); } catch { /* ignore */ }
        return;
      }
      try { ws.send(buildPingMsg()); } catch { /* ignore — onClose will handle */ }
    }, HEARTBEAT_INTERVAL_MS);
  }

  function stopHeartbeat(): void {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  // ── P0-CONN-TIMEOUT: FIRST-connection hard cap ───────────────────────────
  // startFirstConnectTimer is called once at the top of connect() to begin a
  // 20s budget. It is cancelled in handleAuthOk the moment the first
  // AUTH_OK arrives. If it fires while everConnected is still false, the
  // server is unreachable for a first-time connector — ABORT the reconnect
  // loop entirely (set intentionalDisconnect so onClose can't re-arm it,
  // pin reconnectAttempts at MAX_RECONNECT so attemptReconnect is a no-op)
  // and emit a one-shot firstConnectFailed so the UI flips to the
  // "Game server unreachable" overlay with Retry / Back-to-Lobby.
  function startFirstConnectTimer(): void {
    stopFirstConnectTimer();
    firstConnectTimer = setTimeout(() => {
      firstConnectTimer = null;
      if (everConnected) return; // safety — already connected mid-window
      console.error(
        `[GameSocket] First-connection timeout (${FIRST_CONNECT_TIMEOUT_MS}ms) — aborting reconnect loop`,
      );
      // Stop further retries from this socket.
      intentionalDisconnect = true;
      reconnectAttempts = MAX_RECONNECT;
      stopHeartbeat();
      detachVisibility();
      // Tear down the pending WS (if any). onClose will see
      // intentionalDisconnect=true and no-op instead of scheduling another
      // reconnect.
      if (ws) {
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.onopen = null;
          ws.onmessage = null;
          ws.close();
        } catch { /* ignore — best-effort teardown */ }
        ws = null;
      }
      currentError = 'Game server unreachable';
      currentStatus = 'error';
      firstConnectFailed = true;
      emit();
    }, FIRST_CONNECT_TIMEOUT_MS);
  }

  function stopFirstConnectTimer(): void {
    if (firstConnectTimer !== null) {
      clearTimeout(firstConnectTimer);
      firstConnectTimer = null;
    }
  }

  /** FIX H5: when the app returns to the foreground (phone call ended, app
   *  switched back), verify the socket is actually usable instead of staring
   *  at a frozen world:
   *  - socket dead → reconnect immediately (attempts reset — user is watching)
   *  - socket "open" but snapshots stale > 2.5s → force fresh reconnect */
  function handleVisibilityChange(): void {
    if (typeof document === 'undefined') return;
    if (document.visibilityState !== 'visible') return; // hidden: rAF pauses naturally
    if (intentionalDisconnect) return;
    if (isReconnecting) return; // FIX: already reconnecting — don't create a second connection

    const readyState = ws ? ws.readyState : WebSocket.CLOSED;
    if (readyState !== WebSocket.OPEN) {
      // FIX: Close the old socket BEFORE creating a new one.
      // When the screen turns back on, the OS may briefly suspend the WS
      // (readyState = CONNECTING/CLOSING). The old socket is NOT dead — it
      // may resume. If we create a second connection without closing the
      // first, BOTH connections will be alive → SESSION_TAKEN_OVER → snake dies.
      if (ws) {
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.onopen = null;
          ws.onmessage = null;
          ws.close();
        } catch { /* ignore */ }
        ws = null;
      }
      reconnectAttempts = 0;
      currentStatus = 'connecting';
      emit();
      stopHeartbeat();
      isReconnecting = true;
      createWsConnection();
      return;
    }

    if (currentStatus === 'connected'
        && lastSnapshotAt > 0
        && performance.now() - lastSnapshotAt > MAX_SNAPSHOT_STALENESS_MS) {
      console.warn('[GameSocket] Stale snapshots on resume — forcing reconnect');
      isReconnecting = true;
      try { ws!.close(); } catch { /* ignore */ }
    }
  }

  function attachVisibility(): void {
    if (visibilityHandler || typeof document === 'undefined') return;
    visibilityHandler = handleVisibilityChange;
    document.addEventListener('visibilitychange', visibilityHandler);
  }

  function detachVisibility(): void {
    if (visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', visibilityHandler);
    }
    visibilityHandler = null;
  }

  function createWsConnection() {
    try {
      // T3 (static-export readiness): the WS URL is now configurable via
      // NEXT_PUBLIC_GAME_WS_URL. The default keeps the historical platform
      // behavior (same-origin relative URL + XTransformPort port routing),
      // which also works in the z preview proxy. For a static export
      // (Capacitor shell / CDN-hosted client), set the env var to the
      // On local dev without an Nginx reverse proxy, connect directly to ws://localhost:PORT
      let defaultWsUrl = `/?XTransformPort=${savedGamePort}`;
      if (typeof window !== 'undefined') {
        const hostname = window.location.hostname;
        if (hostname === 'localhost' || hostname === '127.0.0.1') {
          defaultWsUrl = `ws://${hostname}:${savedGamePort}`;
        }
      }
      let envWsUrl = process.env.NEXT_PUBLIC_WS_URL || process.env.NEXT_PUBLIC_GAME_WS_URL;
      if (!envWsUrl && process.env.NEXT_PUBLIC_GAME_SERVER_URL) {
        envWsUrl = process.env.NEXT_PUBLIC_GAME_SERVER_URL.replace(/^http/, 'ws');
      }
      const wsUrl = savedWsUrl || envWsUrl || defaultWsUrl;
      console.log('[GameSocket] Connecting to WS:', wsUrl);
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      ws.onopen = onOpen;
      ws.onmessage = onMessage;
      closedWsId = ++currentWsId;
      ws.onclose = onClose;
      ws.onerror = () => {
        // onclose will fire after this and handle reconnect
      };
      startHeartbeat(); // FIX H5
    } catch (err: any) {
      console.warn('[GameSocket] Failed to create WebSocket:', err.message);
      attemptReconnect();
    }
  }

  return {
    get snapshot() { return currentSnapshot; },
    get status() { return currentStatus; },

    async connect(token: string, arenaId: string, opts?: { useTicket?: boolean }) {
      currentStatus = 'connecting';
      currentError = null;
      matchEndData = null;
      extractFailedReason = null;
      // P0-CONN-TIMEOUT: reset the one-shot failure flag for this attempt —
      // a previous connect() on this same socket (Retry path) would have
      // set it true if it failed.
      firstConnectFailed = false;
      killerName = null;
      killerTag = null;
      killerIsBot = true;
      currentSnapshot = null;
      serverMapHalf = null;
      inputSeq = 0;
      reconnectAttempts = 0;
      intentionalDisconnect = false;
      everConnected = false;   // FIX (hotfix-1.3): fresh session — first AUTH_OK joins again
      joinedInGame = false;    // FIX (hotfix-1.3)
      savedToken = token;
      savedArenaId = arenaId;
      savedUseTicket = opts?.useTicket === true;
      // P1-SESSION-SECURITY PART B: callers SHOULD pass expiresAt via
      // updateToken() before/after connect(); if they don't, default to
      // Date.now()+60min so the pre-reconnect refresh path can still fire
      // (worst case: a redundant refresh on first reconnect — harmless).
      if (savedTokenExpiresAt === 0) savedTokenExpiresAt = Date.now() + 60 * 60 * 1000;
      stringTable.length = 0;
      lastSnapshotAt = 0;
      lastSnapshotReceiveAtMs = 0;
      lastServerSnapshotTimestampMs = 0;
      snapshotAgeMs = 0;
      snapshotGapMs = 0;
      serverSnapshotGapMs = 0; // FIX H5
      attachVisibility(); // FIX H5: resume health-check while connected
      // P0-CONN-TIMEOUT: arm the 20s FIRST-connection budget. This covers the
      // region-server / ensure / game-server-init awaits BELOW + the WS
      // handshake + AUTH_OK round-trip. Cancelled in handleAuthOk on first
      // AUTH_OK; aborted here if the catch below fires.
      startFirstConnectTimer();
      emit();

      try {
        // 1. Fetch the player's regional game server endpoint from fleet allocator
        let gamePort = 3001; // fallback to default
        let playerRegion = 'UNKNOWN';
        let serverHost = '127.0.0.1';
        let serverWsUrl: string | undefined = undefined;
        let serverTls = false;

        if (process.env.NEXT_PUBLIC_WS_URL) {
          try {
            const parsed = new URL(process.env.NEXT_PUBLIC_WS_URL);
            if (parsed.port) gamePort = parseInt(parsed.port, 10);
            if (parsed.hostname) serverHost = parsed.hostname;
          } catch {}
        } else if (process.env.NEXT_PUBLIC_GAME_SERVER_URL) {
          try {
            const parsed = new URL(process.env.NEXT_PUBLIC_GAME_SERVER_URL);
            if (parsed.port) gamePort = parseInt(parsed.port, 10);
            if (parsed.hostname) serverHost = parsed.hostname;
          } catch {}
        }

        try {
          const regionRes = await fetch(apiUrl('/api/player/region-server'));
          if (regionRes.ok) {
            const data = await regionRes.json();
            if (data?.server) {
              if (data.server.port) gamePort = data.server.port;
              if (data.server.host) serverHost = data.server.host;
              if (data.server.wsUrl) serverWsUrl = data.server.wsUrl;
              if (data.server.tls !== undefined) serverTls = data.server.tls;
            }
            if (data?.region) playerRegion = data.region;
          }
        } catch {
          console.warn('[GameSocket] Failed to fetch region-server, using default port 3001');
        }

        savedGamePort = gamePort;

        // Authoritative Multi-Host WebSocket Endpoint Resolution (Phase 7 Fix)
        const envOverride = process.env.NEXT_PUBLIC_WS_URL || process.env.NEXT_PUBLIC_GAME_WS_URL;
        if (envOverride) {
          savedWsUrl = envOverride;
        } else if (serverWsUrl) {
          savedWsUrl = serverWsUrl;
        } else if (process.env.NEXT_PUBLIC_GAME_SERVER_URL) {
          savedWsUrl = process.env.NEXT_PUBLIC_GAME_SERVER_URL.replace(/^http/, 'ws');
        } else {
          // Preview/proxy detection: if the serverHost resolved to a loopback
          // address (the dev default) BUT the browser is loading the page
          // from a non-localhost origin (e.g. https://preview-xxx.space-z.ai),
          // the browser CANNOT reach ws://127.0.0.1:3001 — that address from
          // the user's machine refers to THEIR laptop, not this sandbox.
          // Browsers also block `ws://` from `https://` origins (mixed content).
          // In that case, fall through with savedWsUrl unset so that
          // createWsConnection() uses its defaultWsUrl which is the same-origin
          // relative path "/?XTransformPort=PORT" — the preview proxy routes
          // that to the right backend.
          const browserIsNonLocal =
            typeof window !== 'undefined' &&
            window.location.hostname !== 'localhost' &&
            window.location.hostname !== '127.0.0.1';
          const isLocal = serverHost === 'localhost' || serverHost === '127.0.0.1';
          if (browserIsNonLocal && isLocal) {
            // Same-origin XTransformPort path — handled by createWsConnection().
            // DEV SANDBOX FIX: the Caddy gateway only routes XTransformPort=3001,
            // 3002, 3003 to the game server. The fleet allocator returns per-
            // region ports (3013 for NA, 3015 for EU, etc.) which Caddy doesn't
            // have routes for, causing the WS upgrade to fail. Force port 3001
            // (the only running game server in dev) so Caddy's @game_server_1
            // route handles the upgrade and proxies directly to :3001.
            savedGamePort = 3001;
            savedWsUrl = '';
          } else {
            const isBrowserHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
            const useTls = serverTls || (isBrowserHttps && !isLocal);
            const proto = useTls ? 'wss:' : 'ws:';
            if ((useTls && gamePort === 443) || (!useTls && gamePort === 80)) {
              savedWsUrl = `${proto}//${serverHost}`;
            } else {
              savedWsUrl = `${proto}//${serverHost}:${gamePort}`;
            }
          }
        }

        console.log(`[GameSocket] Fleet routing: region=${playerRegion} host=${serverHost} port=${gamePort} -> WS: ${savedWsUrl}`);

        // SANDBOX/LOOPBACK GUARD (Neon merge 2026-12-10): the fleet allocator
        // returns a same-origin XTransformPort URL with the wss: scheme
        // (tls:true) because the production/preview gateway serves HTTPS.
        // When the BROWSER itself is on loopback (true local dev inside the
        // dev sandbox), that URL cannot work — the sandbox has no internal
        // gateway routing and the page is plain HTTP — so clear savedWsUrl
        // and let createWsConnection() fall back to its ws://127.0.0.1:PORT
        // direct branch. When the page is served over http: (dev), also
        // downgrade a same-host wss: URL to ws: (mixed-scheme guard).
        // Production (https page, https gateway) is untouched.
        if (typeof window !== 'undefined' && savedWsUrl) {
          const pageHost = window.location.hostname;
          const browserIsLoopback = pageHost === 'localhost' || pageHost === '127.0.0.1';
          if (browserIsLoopback) {
            savedWsUrl = ''; // direct ws://127.0.0.1:<port> branch in createWsConnection
            console.log('[GameSocket] Loopback browser — using direct dev WS endpoint');
          } else if (window.location.protocol === 'http:' && savedWsUrl.startsWith('wss:')) {
            try {
              const u = new URL(savedWsUrl);
              if (u.hostname === pageHost) savedWsUrl = `ws:${savedWsUrl.slice(4)}`;
            } catch { /* keep original */ }
          }
        }

        // 2. Ensure local development server is running if on loopback
        let serverJustStarted = false;
        const isLocalHost = serverHost === 'localhost' || serverHost === '127.0.0.1';
        // Only call ensure when the BROWSER itself is on loopback (true local
        // dev). /api/game-server/ensure is admin-only by design (SEC-11 — it
        // spawns processes), so in production this call ALWAYS 403'd for every
        // player on every connect: two wasted round-trips + console noise.
        // The game never depended on it in prod (systemd runs the server on
        // :3001 and the WS falls back to the same-origin proxy route).
        const browserIsLocal =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        if (isLocalHost && browserIsLocal && !process.env.NEXT_PUBLIC_WS_URL) {
          try {
            const ensureRes = await fetch(apiUrl(`/api/game-server/ensure?region=${playerRegion}`));
            if (ensureRes.ok) {
              const ensureData = await ensureRes.json();
              if (ensureData.started) serverJustStarted = true;
            }
          } catch {
            // Non-blocking in dev
          }
        }

        // 2b. If server was just spawned, wait for it to fully initialize
        if (serverJustStarted) {
          console.log('[GameSocket] Server just started, waiting 2s for init...');
          await new Promise(r => setTimeout(r, 2000));
        }

        // 3. Create raw WebSocket connection
        createWsConnection();
      } catch (err: any) {
        // P0-CONN-TIMEOUT: connect() threw before WS handshake (e.g. token
        // fetch rejected, region-server fetch hard-failed). Treat the same as
        // the 20s timer firing — surface the unreachable overlay to the UI.
        stopFirstConnectTimer();
        if (!everConnected) firstConnectFailed = true;
        currentError = err.message || 'Failed to connect';
        currentStatus = 'error';
        emit();
      }
    },

    sendInput(angle: number, boost: boolean, extractProgress: number = 0) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        inputSeq++;
        ws.send(buildInputMsg(angle, boost, inputSeq, extractProgress));
      }
    },

    sendExtract() {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(buildExtractMsg());
      }
    },

    // INVISIBLE-TAIL FIX (root cause B): forward spine re-requests from the
    // RemoteSnakeManager to the server (best-effort — silently dropped when
    // the socket is not open; the manager re-queues on its own throttle).
    sendSpineReq(ids: string[]) {
      if (ids.length === 0) return;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(buildSpineReqMsg(ids)); } catch { /* ignore */ }
      }
    },

    disconnect() {
      intentionalDisconnect = true;
      reconnectAttempts = MAX_RECONNECT; // prevent auto-reconnect
      stopHeartbeat(); // FIX H5
      detachVisibility(); // FIX H5
      stopFirstConnectTimer(); // P0-CONN-TIMEOUT: user cancelled (Exit / Retry)
      if (ws) {
        ws.onclose = null; // prevent onClose from triggering reconnect
        ws.close();
        ws = null;
      }
      currentStatus = 'disconnected';
      currentSnapshot = null;
      joinedInGame = false; // FIX (hotfix-1.3)
      selfSnakeId = null; // FIX MULTI-1
      // P1-SESSION-SECURITY PART B: clear token state so a future connect()
      // call on this same socket instance (Retry path) starts fresh — the
      // caller re-fetches a token via /api/auth/game-token and supplies it
      // to connect() again, which re-arms savedTokenExpiresAt.
      savedTokenExpiresAt = 0;
      emit();
    },

    // P1-SESSION-SECURITY PART B: refresh-related methods.
    //
    // updateToken(newToken, expiresAt?) — called by the OnlineSnakeGame
    // component's pre-emptive refresh timer (fires at expiresAt - 5min) and
    // by refreshTokenFn inside this same module (the pre-reconnect refresh
    // path). Replaces savedToken so the NEXT WS reconnect attempt (which
    // reads savedToken via buildAuthMsg in onOpen) uses the fresh token, not
    // the stale 1h JWT that would fail match/verify with `exp` expired.
    //
    // setTokenRefreshFn(fn) — installs the refresh callback. OnlineSnakeGame
    // passes a function that calls /api/auth/game-token (the session cookie
    // is valid 7-30d, far longer than the 1h game token, so the refresh
    // succeeds even when the WS itself has been down for hours). Returns the
    // new token string, or null on 401 (session cookie expired) so the
    // pre-reconnect path can surface 'Session expired — please log in
    // again' instead of silently looping.
    updateToken(newToken: string, expiresAt?: number) {
      savedToken = newToken;
      if (expiresAt && expiresAt > 0) savedTokenExpiresAt = expiresAt;
    },

    setTokenRefreshFn(fn: (() => Promise<string | null>) | null) {
      refreshTokenFn = fn;
    },
  };
}
