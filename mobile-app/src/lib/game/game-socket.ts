// ============================================================================
// game-socket.ts — Raw WebSocket client (BYTE-EXACT port of the web client)
// ============================================================================
// Ported from venom-arena-client/src/lib/game-socket.ts (1,566 lines).
// Native adaptations ONLY (documented inline):
//   • document.visibilityState → AppState (background/foreground)
//   • window.location origin checks → APP_URL / API_BASE_URL env config
//   • localStorage → storage shim
//   • TextEncoder → utf8Encode
// Everything else — opcodes, reconnect/backoff, heartbeat, auto-JOIN guard,
// token refresh, fleet re-route, first-connect timeout — is identical.

import {
  BinReader,
  buildAuthMsg,
  buildExtractMsg,
  buildInputMsg,
  buildJoinMsg,
  buildMySkinMsg,
  buildPingMsg,
  buildSpineReqMsg,
  parseLeaderboard,
  parseBinarySnapshotFactory,
  utf8Decode,
  utf8Encode,
  nowMs,
  OP_AUTH_FAIL,
  OP_AUTH_OK,
  OP_CUSTOM_SKIN,
  OP_ERROR,
  OP_EXTRACT_FAIL,
  OP_EXTRACT_PROGRESS,
  OP_JOINED,
  OP_JOIN_ERROR,
  OP_KILLED,
  OP_LEADERBOARD,
  OP_MATCH_END,
  OP_PONG,
  OP_SNAPSHOT,
  OP_STRING_TABLE,
  type CustomSkinWire,
  type GameSnapshot,
  type ServerLeaderboard,
} from './protocol';
import { registerCustomSkinData, clearCustomSkinCache } from './custom-skins';
import { storage } from '@/lib/storage';
import { apiUrl } from '@/lib/api';
import { WS_OVERRIDE_URL, GAME_SERVER_URL, API_BASE_URL } from '@/config/env';

export type { GameSnapshot, ServerLeaderboard } from './protocol';
export type { RemoteSnake, RemoteFood, MinimapDot, RemoteStar, LiveLeaderboardEntry } from './protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'error' | 'disconnected';

export interface MatchEndData {
  outcome: string;
  score: number;
  kills: number;
  durationSeconds?: number;
  reason?: string;
  killerTag?: string | null;
  killerIsBot?: boolean;
  chipsLost?: number;
  carriedChips?: number;
  commission?: number;
  bankedAmount?: number;
  chipsEarned?: number;
}

export interface GameSocketState {
  status: ConnectionStatus;
  snapshot: GameSnapshot | null;
  error: string | null;
  extractFailed: string | null;
  extractProgressMap?: Map<string, number>;
  /** Bumped on every extractProgressMap mutation — lets consumers detect
   *  changes WITHOUT re-rendering on a new Map object identity (the web draws
   *  this in canvas; native draws it in the rAF loop — a React commit per
   *  opponent progress broadcast recreated the entire RAF loop and caused
   *  render storms around the extraction window). */
  extractProgressVersion: number;
  /** One-shot: FIRST connection failed to reach AUTH_OK within 20s. */
  firstConnectFailed: boolean;
  matchEnd: MatchEndData | null;
  killerName: string | null;
  killerId: string | null;
  killerTag: string | null;
  killerIsBot: boolean;
  serverMapHalf: number | null;
  /** True once JOINED confirmed and a live snake exists on the server. */
  joinedInGame: boolean;
  /** This device's snake id from the server's JOINED message (authoritative). */
  selfSnakeId: string | null;
  leaderboard: ServerLeaderboard | null;
  snapshotAgeMs: number;
  snapshotGapMs: number;
  serverSnapshotGapMs: number;
}

// ─── Heartbeat / lifecycle tuning (identical to web) ─────────────────────────

const HEARTBEAT_INTERVAL_MS = 10000;
const PONG_TIMEOUT_MS = 30000;
const MAX_SNAPSHOT_STALENESS_MS = 2500;
const FIRST_CONNECT_TIMEOUT_MS = 20000;
const TOKEN_REFRESH_LEAD_MS = 5 * 60 * 1000;

// ─── Connection manager ──────────────────────────────────────────────────────

export function createGameSocket(onStateChange: (state: GameSocketState) => void) {
  let ws: WebSocket | null = null;
  let currentSnapshot: GameSnapshot | null = null;
  let currentStatus: ConnectionStatus = 'disconnected';
  let currentError: string | null = null;
  let matchEndData: MatchEndData | null = null;
  let extractFailedReason: string | null = null;
  let extractProgressMap = new Map<string, number>();
  let extractProgressVersion = 0;
  let killerName: string | null = null;
  let killerId: string | null = null;
  let killerTag: string | null = null;
  let killerIsBot = true;
  let serverMapHalf: number | null = null;
  let inputSeq = 0;

  // String table for server string references (reset on every socket open)
  const stringTable: string[] = [];

  // Pooled snapshot parser (zero-alloc — mirrors the web implementation)
  const parseSnapshot = parseBinarySnapshotFactory(stringTable);

  // Reconnection state
  let reconnectAttempts = 0;
  let currentWsId = 0;
  let closedWsId = 0;
  let isReconnecting = false;
  const MAX_RECONNECT = 50;
  let savedToken = '';
  let savedArenaId = '';
  let savedUseTicket = false;
  let savedGamePort = 3001;
  let savedWsUrl: string | null = null;
  let intentionalDisconnect = false;

  // Game-token refresh for long matches (>1h)
  let savedTokenExpiresAt = 0;
  let refreshTokenFn: (() => Promise<string | null>) | null = null;

  // First-connection hard cap state
  let firstConnectTimer: ReturnType<typeof setTimeout> | null = null;
  let firstConnectFailed = false;

  // Auto-JOIN guard (hotfix-1.3)
  let everConnected = false;
  let joinedInGame = false;
  let selfSnakeId: string | null = null;

  // Heartbeat + lifecycle state
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastPongAt = 0;
  let lastSnapshotAt = 0;
  let lastSnapshotReceiveAtMs = 0;
  let lastServerSnapshotTimestampMs = 0;
  let snapshotAgeMs = 0;
  let snapshotGapMs = 0;
  let serverSnapshotGapMs = 0;
  let appStateSub: { remove(): void } | null = null;
  let serverLeaderboard: ServerLeaderboard | null = null;

  function st(idx: number): string {
    const v = stringTable[idx];
    return typeof v === 'string' ? v : '';
  }

  function emit() {
    onStateChange({
      status: currentStatus,
      snapshot: currentSnapshot,
      error: currentError,
      extractFailed: extractFailedReason,
      extractProgressMap,
      extractProgressVersion,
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
    firstConnectFailed = false;
  }

  // ── Binary message handlers ────────────────────────────────────────────────

  function handleStringTable(r: BinReader) {
    const count = r.u16v();
    for (let i = 0; i < count; i++) {
      const idx = r.u16v();
      const len = r.u8v();
      stringTable[idx] = r.utf8(len);
    }
  }

  function handleAuthOk(r: BinReader) {
    isReconnecting = false;
    const mapHalf = r.f32v();
    serverMapHalf = mapHalf;
    currentStatus = 'connected';
    reconnectAttempts = 0;
    const firstAuth = !everConnected;
    everConnected = true;
    if (firstAuth) stopFirstConnectTimer();
    emit();
    // Auto-JOIN policy (hotfix-1.3): first AUTH_OK → JOIN; reconnect while
    // alive → JOIN again (server migrates snake, no second buy-in); reconnect
    // after death/extract → DO NOT join (buy-in guard).
    if (ws && ws.readyState === WebSocket.OPEN && (firstAuth || joinedInGame)) {
      ws.send(buildJoinMsg(savedArenaId, savedUseTicket));
    } else if (!firstAuth && !joinedInGame) {
      console.log('[GameSocket] Reconnected after match end — auto-JOIN skipped (buy-in guard)');
    }
  }

  function handleAuthFail(r: BinReader) {
    const len = r.u8v();
    currentError = r.utf8(len);
    currentStatus = 'error';
    emit();
  }

  function handleJoined(r: BinReader) {
    const snakeIdLen = r.u8v();
    const snakeId = r.utf8(snakeIdLen);
    const mapHalf = r.f32v();
    serverMapHalf = mapHalf;
    joinedInGame = true;
    selfSnakeId = snakeId;
    emit();

    // Send fresh custom skin data from local storage (same as web: the server
    // broadcasts it to all other players; no DB read needed for rendering).
    try {
      const raw = storage.getItem('venom_custom_skin_state');
      if (raw) {
        const state = JSON.parse(raw);
        if (state.useCustomSkin && state.currentSkin && state.customSkinSegments?.length) {
          const colors: string[] = state.customSkinSegments.map((s: { color: string }) => s.color);
          const shapes = new Set(state.customSkinSegments.map((s: { shape: string }) => s.shape));
          let bodyStyle = 'smooth';
          if (shapes.has('spike')) bodyStyle = 'spike';
          else if (shapes.has('diamond')) bodyStyle = 'diamond';
          else if (shapes.has('square')) bodyStyle = 'square';
          const hasGlow = state.customSkinSegments.some((s: { glow: boolean }) => s.glow);
          const segments = state.customSkinSegments.map((s: { color: string; shape: string; glow: boolean; sizeScale?: number }) => ({
            color: s.color,
            shape: s.shape,
            glow: !!s.glow,
            sizeScale: s.sizeScale ?? 1.0,
          }));
          const skinData: CustomSkinWire = {
            colors,
            segments,
            bodyStyle,
            taperStyle: 'natural',
            glow: hasGlow,
          };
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
    currentError = r.utf8(len);
    currentStatus = 'error';
    emit();
  }

  function handleSnapshot(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    currentSnapshot = parseSnapshot(r);
    const receiveNow = Date.now();
    snapshotAgeMs = Math.max(0, receiveNow - currentSnapshot.serverTimestampMs);
    snapshotGapMs =
      lastSnapshotReceiveAtMs > 0 ? Math.max(0, receiveNow - lastSnapshotReceiveAtMs) : 0;
    serverSnapshotGapMs =
      lastServerSnapshotTimestampMs > 0
        ? Math.max(0, currentSnapshot.serverTimestampMs - lastServerSnapshotTimestampMs)
        : 0;
    lastSnapshotReceiveAtMs = receiveNow;
    lastServerSnapshotTimestampMs = currentSnapshot.serverTimestampMs;
    lastSnapshotAt = nowMs();
    emit();
  }

  function handleKilled(data: ArrayBuffer) {
    joinedInGame = false;
    clearCustomSkinCache();
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const killerNameLen = r.u8v();
    killerName = r.utf8(killerNameLen);
    const killerIdLen = r.u8v();
    killerId = killerIdLen > 0 ? r.utf8(killerIdLen) : null;
    const killerTagLen = r.u8v();
    killerTag = killerTagLen > 0 ? r.utf8(killerTagLen) : null;
    const kFlags = r.u8v();
    killerIsBot = (kFlags & 0x01) !== 0;
    emit();
  }

  function handleMatchEnd(data: ArrayBuffer) {
    joinedInGame = false;
    clearCustomSkinCache();
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    const outcome = r.u8v();

    if (outcome === 0) {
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
    r.u8v();
    const len = r.u8v();
    extractFailedReason = r.utf8(len);
    emit();
  }

  function handleExtractProgress(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v();
    const len = r.u8v();
    const snakeId = r.utf8(len);
    const progress = r.u8v() / 255;
    // MUTATE in place (web parity: the web keeps a plain object/Map and never
    // reallocates). A fresh Map per broadcast forced consumers to either
    // re-render at broadcast rate or track object identity — both caused
    // frame storms around extraction (see extractProgressVersion note).
    if (progress > 0) {
      if (!extractProgressMap.has(snakeId)) extractProgressVersion++;
      extractProgressMap.set(snakeId, progress);
    } else if (extractProgressMap.delete(snakeId)) {
      extractProgressVersion++;
    }
    emit();
  }

  function handleError(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v();
    const len = r.u8v();
    const reason = r.utf8(len);
    currentError = reason;
    currentStatus = 'error';
    if (reason === 'SESSION_TAKEN_OVER') {
      intentionalDisconnect = true;
      joinedInGame = false;
      selfSnakeId = null;
      stopHeartbeat();
      detachAppState();
      clearCustomSkinCache();
    }
    if (reason === 'banned') {
      intentionalDisconnect = true;
      joinedInGame = false;
      selfSnakeId = null;
      stopHeartbeat();
      detachAppState();
      stopFirstConnectTimer();
    }
    emit();
  }

  function handleCustomSkin(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v();
    const snakeIdLen = r.u8v();
    const snakeId = r.utf8(snakeIdLen);
    const skinIdLen = r.u8v();
    const skinId = r.utf8(skinIdLen);
    const jsonLen = r.u16v();
    const jsonStr = r.utf8(jsonLen);
    try {
      const skinData = JSON.parse(jsonStr) as CustomSkinWire;
      registerCustomSkinData(snakeId, skinId, skinData);
    } catch (e) {
      console.warn('[GameSocket] Failed to register remote custom skin:', e);
    }
  }

  function handleLeaderboardMsg(data: ArrayBuffer) {
    const r = new BinReader(data);
    r.u8v(); // skip opcode
    serverLeaderboard = parseLeaderboard(r);
    emit();
  }

  // ── WebSocket message dispatcher ───────────────────────────────────────────

  function onMessage(event: WebSocketMessageEvent) {
    const data = event.data;
    if (!(data instanceof ArrayBuffer)) return;
    const u8 = new Uint8Array(data);
    if (u8.length < 1) return;
    const opcode = u8[0];
    try {
      switch (opcode) {
        case OP_PONG:
          lastPongAt = nowMs();
          break;
        case OP_STRING_TABLE: {
          const r = new BinReader(data);
          r.u8v();
          handleStringTable(r);
          break;
        }
        case OP_AUTH_OK: {
          const r = new BinReader(data);
          r.u8v();
          handleAuthOk(r);
          break;
        }
        case OP_AUTH_FAIL: {
          const r = new BinReader(data);
          r.u8v();
          handleAuthFail(r);
          break;
        }
        case OP_JOINED: {
          const r = new BinReader(data);
          r.u8v();
          handleJoined(r);
          break;
        }
        case OP_JOIN_ERROR: {
          const r = new BinReader(data);
          r.u8v();
          handleJoinError(r);
          break;
        }
        case OP_SNAPSHOT:
          handleSnapshot(data);
          break;
        case OP_KILLED:
          handleKilled(data);
          break;
        case OP_MATCH_END:
          handleMatchEnd(data);
          break;
        case OP_EXTRACT_FAIL:
          handleExtractFail(data);
          break;
        case OP_EXTRACT_PROGRESS:
          handleExtractProgress(data);
          break;
        case OP_ERROR:
          handleError(data);
          break;
        case OP_CUSTOM_SKIN:
          handleCustomSkin(data);
          break;
        case OP_LEADERBOARD:
          handleLeaderboardMsg(data);
          break;
      }
    } catch (err) {
      console.warn(`[GameSocket] Dropped malformed message (opcode 0x${opcode.toString(16)}):`, err);
    }
  }

  function onOpen() {
    // Reset the string table on EVERY open (server keeps a fresh table too)
    stringTable.length = 0;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(buildAuthMsg(savedToken));
    }
  }

  function onClose() {
    stopHeartbeat();
    if (intentionalDisconnect) return;
    // 500ms grace — during silent takeover the new socket may already exist
    const closedId = closedWsId;
    setTimeout(() => {
      if (intentionalDisconnect) return;
      if (closedId !== currentWsId) return;
      if (ws && ws.readyState === WebSocket.OPEN) return;
      attemptReconnect();
    }, 500);
  }

  function reconnectDelayMs(attempt: number): number {
    const base = Math.min(1000 * Math.pow(2, Math.max(0, attempt - 1)), 15000);
    return Math.floor(base + Math.random() * 300);
  }

  async function refreshFleetRouteForReconnect(): Promise<void> {
    try {
      const regionRes = await fetch(apiUrl('/api/player/region-server'), { cache: 'no-store' });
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
        // Native app: no browser-https context — trust the allocator's tls flag
        const isLocal = serverHost === 'localhost' || serverHost === '127.0.0.1';
        const proto = serverTls || !isLocal ? 'wss:' : 'ws:';
        savedWsUrl =
          gamePort === 80 || gamePort === 443
            ? `${proto}//${serverHost}`
            : `${proto}//${serverHost}:${gamePort}`;
      }
      if (server.port) savedGamePort = gamePort;
    } catch {
      // Keep the last known route
    }
  }

  async function attemptReconnect() {
    if (reconnectAttempts >= MAX_RECONNECT) {
      currentError = 'Unable to connect to game server';
      currentStatus = 'error';
      emit();
      return;
    }

    reconnectAttempts++;
    const delay = reconnectDelayMs(reconnectAttempts);

    setTimeout(async () => {
      if (intentionalDisconnect) return;
      if (reconnectAttempts >= 2) {
        await refreshFleetRouteForReconnect();
      }
      // Pre-reconnect token refresh (long matches >1h)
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
            detachAppState();
            stopFirstConnectTimer();
            currentError = 'Session expired — please log in again';
            currentStatus = 'error';
            emit();
            return;
          }
        } catch (err) {
          console.warn('[GameSocket] Pre-reconnect token refresh failed:', err);
        }
      }
      currentStatus = 'connecting';
      emit();
      createWsConnection();
    }, delay);
  }

  // ── Heartbeat ───────────────────────────────────────────────────────────────

  function startHeartbeat(): void {
    stopHeartbeat();
    lastPongAt = nowMs();
    heartbeatTimer = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const now = nowMs();
      if (now - lastPongAt > PONG_TIMEOUT_MS) {
        // Zombie socket (typical after mobile network handoff)
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        return;
      }
      try {
        ws.send(buildPingMsg());
      } catch {
        /* ignore — onClose will handle */
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  function stopHeartbeat(): void {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  // ── First-connection hard cap (20s) ────────────────────────────────────────

  function startFirstConnectTimer(): void {
    stopFirstConnectTimer();
    firstConnectTimer = setTimeout(() => {
      firstConnectTimer = null;
      if (everConnected) return;
      intentionalDisconnect = true;
      reconnectAttempts = MAX_RECONNECT;
      stopHeartbeat();
      detachAppState();
      if (ws) {
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.onopen = null;
          ws.onmessage = null;
          ws.close();
        } catch {
          /* ignore */
        }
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

  // ── App-state (foreground resume) health check — RN replacement for the
  //    web visibilitychange handler ───────────────────────────────────────────

  function handleAppStateChange(next: string): void {
    if (next !== 'active') return; // background: the OS pauses the socket
    if (intentionalDisconnect) return;
    if (isReconnecting) return;

    const readyState = ws ? ws.readyState : WebSocket.CLOSED;
    if (readyState !== WebSocket.OPEN) {
      // Close the old socket BEFORE creating a new one (both-alive → takeover)
      if (ws) {
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.onopen = null;
          ws.onmessage = null;
          ws.close();
        } catch {
          /* ignore */
        }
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

    if (
      currentStatus === 'connected' &&
      lastSnapshotAt > 0 &&
      nowMs() - lastSnapshotAt > MAX_SNAPSHOT_STALENESS_MS
    ) {
      isReconnecting = true;
      try {
        ws!.close();
      } catch {
        /* ignore */
      }
    }
  }

  function attachAppState(): void {
    if (appStateSub) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AppState = require('react-native').AppState;
    appStateSub = AppState.addEventListener('change', handleAppStateChange);
  }

  function detachAppState(): void {
    if (appStateSub) {
      appStateSub.remove();
      appStateSub = null;
    }
  }

  // ── WS URL resolution ──────────────────────────────────────────────────────
  // Native: no same-origin XTransformPort proxy. Order:
  //   1. explicit WS_OVERRIDE_URL (EXPO_PUBLIC_WS_URL)
  //   2. fleet allocator wsUrl (or host:port + tls)
  //   3. GAME_SERVER_URL (http→ws swap)
  function resolveWsUrl(serverHost: string, gamePort: number, serverWsUrl?: string, serverTls?: boolean): string {
    if (WS_OVERRIDE_URL) return WS_OVERRIDE_URL;
    if (serverWsUrl) return serverWsUrl;
    if (GAME_SERVER_URL) return GAME_SERVER_URL.replace(/^http/, 'ws');
    const isLocal = serverHost === 'localhost' || serverHost === '127.0.0.1';
    // Production hosts are always TLS (wss). Loopback dev is plain ws.
    const useTls = serverTls === true || (!isLocal && API_BASE_URL.startsWith('https'));
    const proto = useTls ? 'wss:' : 'ws:';
    if ((useTls && gamePort === 443) || (!useTls && gamePort === 80)) {
      return `${proto}//${serverHost}`;
    }
    return `${proto}//${serverHost}:${gamePort}`;
  }

  function createWsConnection() {
    try {
      const wsUrl = savedWsUrl || `wss://127.0.0.1:${savedGamePort}`;
      console.log('[GameSocket] Connecting to WS:', wsUrl);
      ws = new WebSocket(wsUrl);
      (ws as unknown as { binaryType: string }).binaryType = 'arraybuffer';
      ws.onopen = onOpen;
      ws.onmessage = onMessage;
      closedWsId = ++currentWsId;
      ws.onclose = onClose;
      ws.onerror = () => {
        // onclose fires after this and handles reconnect
      };
      startHeartbeat();
    } catch (err) {
      console.warn('[GameSocket] Failed to create WebSocket:', (err as Error).message);
      attemptReconnect();
    }
  }

  // ── Public interface ────────────────────────────────────────────────────────

  return {
    get snapshot() {
      return currentSnapshot;
    },
    get status() {
      return currentStatus;
    },

    async connect(token: string, arenaId: string, opts?: { useTicket?: boolean; expiresAt?: number }) {
      currentStatus = 'connecting';
      currentError = null;
      matchEndData = null;
      extractFailedReason = null;
      firstConnectFailed = false;
      killerName = null;
      killerTag = null;
      killerIsBot = true;
      currentSnapshot = null;
      serverMapHalf = null;
      inputSeq = 0;
      reconnectAttempts = 0;
      intentionalDisconnect = false;
      everConnected = false;
      joinedInGame = false;
      savedToken = token;
      savedArenaId = arenaId;
      savedUseTicket = opts?.useTicket === true;
      // SECOND-AUDIT FIX #15: use the server's real expiresAt (ms epoch) when
      // the caller has it. The old unconditional `Date.now() + 60min` guess
      // drifted whenever the token fetch was slow (proxy latency), so the
      // pre-emptive refresh could arm too late on long matches (AUTH_FAIL
      // mid-game). The guess stays only as a last-resort fallback.
      if (opts?.expiresAt && opts.expiresAt > 0) savedTokenExpiresAt = opts.expiresAt;
      else if (savedTokenExpiresAt === 0) savedTokenExpiresAt = Date.now() + 60 * 60 * 1000;
      stringTable.length = 0;
      lastSnapshotAt = 0;
      lastSnapshotReceiveAtMs = 0;
      lastServerSnapshotTimestampMs = 0;
      snapshotAgeMs = 0;
      snapshotGapMs = 0;
      serverSnapshotGapMs = 0;
      serverLeaderboard = null;
      attachAppState();
      startFirstConnectTimer();
      emit();

      try {
        // 1. Fetch the player's regional game server endpoint from the fleet
        let gamePort = 3001;
        let playerRegion = 'UNKNOWN';
        let serverHost = '127.0.0.1';
        let serverWsUrl: string | undefined = undefined;
        let serverTls = false;
        // Allocator failure flag — when the region-server fetch fails (network
        // hiccup / 5xx), a native device must NOT fall back to loopback
        // (ws://127.0.0.1:3001 is the device itself — always dead). The web
        // client falls back to the gateway-proxied same-origin path
        // (`/?XTransformPort=<port>`); the native equivalent routes through
        // the API origin, so the join still succeeds on the SAME fleet.
        let allocatorFailed = false;

        if (WS_OVERRIDE_URL) {
          try {
            const parsed = new URL(WS_OVERRIDE_URL);
            if (parsed.port) gamePort = parseInt(parsed.port, 10);
            if (parsed.hostname) serverHost = parsed.hostname;
          } catch {
            /* keep defaults */
          }
        } else if (GAME_SERVER_URL) {
          try {
            const parsed = new URL(GAME_SERVER_URL);
            if (parsed.port) gamePort = parseInt(parsed.port, 10);
            if (parsed.hostname) serverHost = parsed.hostname;
          } catch {
            /* keep defaults */
          }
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
          } else {
            allocatorFailed = true;
          }
        } catch {
          allocatorFailed = true;
          console.warn('[GameSocket] Failed to fetch region-server, using default port 3001');
        }

        savedGamePort = gamePort;
        if (
          allocatorFailed &&
          !serverWsUrl &&
          !WS_OVERRIDE_URL &&
          !GAME_SERVER_URL &&
          API_BASE_URL.startsWith('https')
        ) {
          // Gateway-proxied fallback (web parity): same API origin the app
          // already talks to, game port via the XTransformPort query — the
          // identical shape the fleet allocator's static fallback produces.
          savedWsUrl = `${API_BASE_URL.replace(/^http/, 'ws').replace(/\/+$/, '')}/?XTransformPort=${gamePort}`;
          console.warn(`[GameSocket] Allocator unavailable — gateway fallback WS: ${savedWsUrl}`);
        } else {
          savedWsUrl = resolveWsUrl(serverHost, gamePort, serverWsUrl, serverTls);
        }
        console.log(
          `[GameSocket] Fleet routing: region=${playerRegion} host=${serverHost} port=${gamePort} -> WS: ${savedWsUrl}`,
        );

        // 2. Create the raw WebSocket connection
        createWsConnection();
      } catch (err) {
        stopFirstConnectTimer();
        if (!everConnected) firstConnectFailed = true;
        currentError = (err as Error).message || 'Failed to connect';
        currentStatus = 'error';
        emit();
      }
    },

    sendInput(angle: number, boost: boolean, extractProgress = 0) {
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
      reconnectAttempts = MAX_RECONNECT;
      stopHeartbeat();
      detachAppState();
      stopFirstConnectTimer();
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
      currentStatus = 'disconnected';
      currentSnapshot = null;
      joinedInGame = false;
      selfSnakeId = null;
      savedTokenExpiresAt = 0;
      emit();
    },

    updateToken(newToken: string, expiresAt?: number) {
      savedToken = newToken;
      if (expiresAt && expiresAt > 0) savedTokenExpiresAt = expiresAt;
    },

    setTokenRefreshFn(fn: (() => Promise<string | null>) | null) {
      refreshTokenFn = fn;
    },
  };
}

export type GameSocket = ReturnType<typeof createGameSocket>;
