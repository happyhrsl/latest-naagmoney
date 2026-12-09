'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Wifi, WifiOff, Trophy, Coins, UserPlus, Swords, LogOut, Skull, Eye, ShieldCheck, Ban, KeyRound, AlertTriangle, PlayCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/auth-provider';
import { createGameSocket, type GameSnapshot, type ConnectionStatus, type ServerLeaderboard, type LiveLeaderboardEntry } from '@/lib/game-socket';
import { RemoteSnakeManager } from '@/lib/remote-snake-manager';
import { createCamera, updateCameraInterpolated, getViewport } from '@/lib/snake/camera';
import { SkinAtlasManager, DEFAULT_SKINS } from '@/lib/snake/atlas';
import { getPlayerSkinAsset, registerSkinAsset, registerDefaultSkins } from '@/lib/snake/skin-registry';
import { getArenaConfig, SEGMENT_SPACING, BOOST_MIN_SCORE, SERVER_TICK_MS } from '@/lib/snake/config';
import { getArenaById } from '@/lib/game-config';
import type { Snake, Camera, Viewport } from '@/lib/snake/types';
import { renderSnakeAtlas, renderSnakeFallback, beginRenderFrameWithDpr, clearAllSmoothedSegs, computeBodyWalkMirror } from './render-snake-atlas';
import { renderBackground, renderHUD, resetMinimapZoom, handleMinimapClick } from './hud';

// ISSUE-5: reusable HUD state objects (see the HUD block below — per-frame
// spread allocations removed). renderHUD consumes them synchronously.
type _HudGameState = ReturnType<RemoteSnakeManager['buildGameState']>;
const _hudStateScratch = {} as _HudGameState;
const _hudPlayerScratch = {} as NonNullable<_HudGameState['player']>;
import { initSafeAreaTracking } from './safe-area';
import { drawEliminatedBanner } from './renderer';
import { createExtractionState, updateExtractionProgress, drawExtractRing } from '@/lib/snake/extraction';
import { InputHandler } from './input';
import { TouchControls } from './TouchControls';
import { useAndroidBackExit } from './use-android-back';
import { useLandscapeRotation } from './use-landscape-rotation';
import { useWakeLock } from './use-wake-lock';
import { playSfx, setBoostActive, unlockAudio } from '@/lib/audio';
import { haptic, HAPTIC } from '@/lib/haptics';
import { renderDpr, getSettings, subscribeSettings } from '@/lib/settings';

// ─── Star Chip Renderer ─────────────────────────────────────────────────
// Draws a golden 5-pointed star that rotates and pulses.
// Size is based on the dead player's bodyRadius.
function drawStarChip(
  ctx: CanvasRenderingContext2D,
  sx: number, sy: number,
  zoom: number,
  now: number,
  value: number,
  radius: number,
): void {
  if (value <= 0) return;
  // Star size based on body radius of dead player, clamped to min 8
  const size = Math.max(8, radius * zoom * 1.2);
  const pulse = 0.85 + 0.15 * Math.sin(now * 0.004);
  const rot = (now * 0.001) % (Math.PI * 2);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rot);
  ctx.scale(pulse, pulse);

  // Fast outer glow (layered passes instead of expensive ctx.shadowBlur)
  ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = (i % 2 === 0 ? size : size * 0.45) * 1.35;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  // Star shape
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? size : size * 0.45;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  // Inner highlight
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? size * 0.5 : size * 0.22;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Value label below star (only if zoom is high enough)
  if (zoom >= 0.3) {
    ctx.fillStyle = 'rgba(251, 191, 36, 0.8)';
    ctx.font = `bold ${Math.max(7, Math.floor(8 * zoom))}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(formatChips(value) , sx, sy + size + 3);
  }
}

// ─── Chip Amount Formatter ───────────────────────────────────────────────
// 50 → "50c", 750000 → "750kc", 1500000 → "1.5Mc"
function formatChips(chips: number): string {
  if (chips >= 1_000_000) {
    const m = chips / 1_000_000;
    return (m === Math.floor(m) ? m : m.toFixed(1)) + 'Mc';
  }
  if (chips >= 1_000) {
    const k = chips / 1_000;
    return (k === Math.floor(k) ? k : k.toFixed(1)) + 'kc';
  }
  return chips + 'c';
}

// ─── Join-error formatter ────────────────────────────────────────────────────
// Maps server-side join-failure reason codes to user-friendly title + hint.
// Reasons come from:
//   - /api/match/join (ad_required, insufficient_chips, no_tickets,
//     ticket_invalid_arena) — returned when the HTTP join API rejects
//   - game-server handleJoin (Arena is full, Failed to reach match service,
//     Failed to join arena) — emitted as OP.ERROR binary messages
//
// Without this mapping, the canvas would show the raw machine code
// (e.g. "ad_required") which is meaningless to the player. The
// `isKnown` flag is used by the canvas error block to decide whether
// the error is a join-level error (tap-to-go-back) vs a connection
// error (retry). `isAdRequired` flips the overlay's primary button
// from "Back to Arenas" to "Watch Ad to Continue" so the player has
// a one-tap path back into the arena.
function formatJoinError(reason: string | null): {
  title: string;
  hint: string;
  isKnown: boolean;
  isAdRequired: boolean;
} {
  switch (reason) {
    case 'ad_required':
      return {
        title: 'Ad Required to Enter',
        hint: 'Your ad-free window has expired. Watch an ad or use an AdFree Pass to rejoin this arena.',
        isKnown: true,
        isAdRequired: true,
      };
    case 'insufficient_chips':
      return {
        title: 'Not Enough Chips',
        hint: 'This arena requires more chips than you currently have. Try a lower-stakes arena.',
        isKnown: true,
        isAdRequired: false,
      };
    case 'no_tickets':
      return {
        title: 'No Jade Corridor Tickets',
        hint: 'You have no Virtual Tickets left for Jade Corridor. Earn more or use chips to enter.',
        isKnown: true,
        isAdRequired: false,
      };
    case 'ticket_invalid_arena':
      return {
        title: 'Ticket Not Valid Here',
        hint: 'Virtual Tickets only work in the Jade Corridor arena.',
        isKnown: true,
        isAdRequired: false,
      };
    case 'Arena is full':
      return {
        title: 'Arena is Full',
        hint: 'This arena is at capacity. Try a different arena or wait for a slot to open.',
        isKnown: true,
        isAdRequired: false,
      };
    case 'Failed to reach match service':
    case 'Failed to join arena':
      return {
        title: 'Join Failed',
        hint: 'Could not complete the join. Please try again in a moment.',
        isKnown: true,
        isAdRequired: false,
      };
    default:
      return {
        title: reason || 'Connection Failed',
        hint: 'Tap to go back and pick a different arena.',
        isKnown: false,
        isAdRequired: false,
      };
  }
}

// ─── Props ───────────────────────────────────────────────────────────────────

interface OnlineSnakeGameProps {
  onExit?: () => void;
  /** Called when the player clicks "Play Again" — opens the ad gate for the same arena. */
  onPlayAgain?: (arenaId: string) => void;
  arenaId?: string;
  /** Locked spec 2026-09-04: join via Virtual Ticket redemption (free Jade Corridor entry). */
  useTicket?: boolean;
}

// ─── Leaderboard entry ───────────────────────────────────────────────────────

interface LBEntry {
  name: string;
  score: number;
  carriedChips: number;
  isPlayer: boolean;
  isBot: boolean;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function OnlineSnakeGame({ onExit, onPlayAgain, arenaId, useTicket }: OnlineSnakeGameProps) {
  const { player: authPlayer, refresh: refreshAuth, setPlayer: setAuthPlayer } = useAuth();

  // ── Stabilized auth refs ──
  const authSkinRef = useRef(authPlayer?.currentSkin ?? 'n');
  const authNameRef = useRef(authPlayer?.name || 'Player');
  useEffect(() => {
    if (authPlayer?.currentSkin) authSkinRef.current = authPlayer.currentSkin;
    if (authPlayer?.name) authNameRef.current = authPlayer.name;
  });

  // ── Canvas + rendering refs ──
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<InputHandler | null>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1.0 });
  const animRef = useRef(0);
  const atlasRef = useRef<SkinAtlasManager | null>(null);
  const externalBoostRef = useRef(false);
  // FIX (port of 3ffb5d0 from offline GameCanvas): onExit + handleRespawn are
  // captured via refs so the render-loop useEffect below does NOT re-run when
  // the parent passes a new inline-arrow identity. page.tsx passes
  // onExit={() => handleExitGame()} and onPlayAgain={(arenaId) => {...}} —
  // both are fresh arrows every parent re-render. Previously they were in the
  // effect's dep array, so every parent re-render (auth refresh, leaderboard
  // setState, etc.) tore down the entire RAF + canvas + built a NEW
  // SkinAtlasManager + rebuilt every OffscreenCanvas skin atlas. The old
  // OffscreenCanvas backing stores leaked (no explicit dispose, slow GC on
  // mobile) → mobile Chrome renderer OOM ("Aw, Snap!"). handleRespawnRef is
  // assigned after handleRespawn is defined below.
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const handleRespawnRef = useRef<() => void>(() => {});
  // Mobile control scheme — read from settings + live-update if the user
  // changes it in Settings while a match is running (rare, but supported).
  const [controlScheme, setControlScheme] = useState(() => getSettings().controlScheme);
  const controlSchemeRef = useRef(controlScheme);
  controlSchemeRef.current = controlScheme;

  // Android hardware Back button → exit the arena (no-op on web/iOS).
  useAndroidBackExit(onExit);

  // Landscape-in-match: CSS-rotation fallback (works on desktop preview +
  // mobile browsers where the native orientation lock doesn't engage). The
  // hook also tries native lock + fullscreen, and sets input.rotated so
  // touch/mouse coords are translated through the rotation.
  const landscapeRotate = useLandscapeRotation(inputRef);

  // FIX #5: keep the screen awake during gameplay (prevents the phone from
  // sleeping while the user is playing — like YouTube/other games do).
  useWakeLock(true);
  const fpsRef = useRef({ frames: 0, lastTime: 0, fps: 60 });

  // ── Socket + server state (all refs for render loop) ──
  const sockRef = useRef<ReturnType<typeof createGameSocket> | null>(null);
  const snapRef = useRef<GameSnapshot | null>(null);
  // NEW: ref for extraction progress map (from hook state, not snapshot)
  const extractProgressMapRef = useRef<Map<string, number>>(new Map());
  const statusRef = useRef<ConnectionStatus>('disconnected');
  const errorRef = useRef<string | null>(null);
  const managerRef = useRef<RemoteSnakeManager | null>(null);
  const serverMapHalfRef = useRef<number | null>(null);
  // FIX E4: real frame-time tracking for the extraction ring
  const lastFrameMsRef = useRef<number>(0);
  // Input rate-limiting / delta-checking
  const lastSentAngleRef = useRef<number>(0);
  const lastSentBoostRef = useRef<boolean>(false);
  const lastSentTimeRef = useRef<number>(0);

  // ── Game state refs ──
  const isDeadRef = useRef(false);
  // FIX O2: distinguishes a REAL match end (death/extract processed) from a
  // disconnect-latched dead-state so reconnects can safely un-latch
  const matchEndedRef = useRef(false);
  const deathTimeRef = useRef<number>(0);
  // Audit U6: auto-return once we've actually been in the arena and then dropped
  const wasConnectedRef = useRef(false);
  const autoReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // P0-CONN-TIMEOUT: marks the moment the user pressed Play so the canvas can
  // show a "Taking longer than usual…" hint after ~8s of "Connecting to server…"
  // (secondary UX — the real fix is the 20s hard cap surfacing the overlay).
  const connectStartedAtRef = useRef<number>(0);
  // P0-CONN-TIMEOUT: full-screen "Game server unreachable" overlay toggle.
  // Set true by the socket-state callback when firstConnectFailed fires; set
  // false the moment a fresh attempt (Retry) emits status='connecting' or
  // status='connected'. Bumping retryNonce re-runs the connect useEffect.
  // The ref mirrors the state so the socket-state callback (a long-lived
  // closure) can read the latest value without a stale-capture bug.
  const [showFirstConnectError, setShowFirstConnectError] = useState(false);
  const showFirstConnectErrorRef = useRef(false);
  const [retryNonce, setRetryNonce] = useState(0);
  // P1-SESSION-SECURITY PART A: full-screen "Your account has been banned"
  // overlay. Toggled ON when the game-server's periodic banned re-check
  // fires and emits OP_ERROR 'banned' (the client game-socket handleError
  // sets state.error === 'banned' AND intentionalDisconnect=true so the
  // auto-reconnect loop is suppressed). The ref mirrors the state for the
  // long-lived socket-state callback.
  const [showBannedOverlay, setShowBannedOverlay] = useState(false);
  const showBannedOverlayRef = useRef(false);
  // P1-SESSION-SECURITY PART B: token refresh state.
  // tokenExpiresAtRef — ms-epoch expiry of the current game-token JWT (from
  // /api/auth/game-token's `expiresAt` field). Set on initial fetch and on
  // every successful refresh.
  // refreshTokenTimerRef — setTimeout handle for the pre-emptive refresh
  // (fires at expiresAt - 5min). Cleared on unmount + on disconnect.
  // sessionExpiredRef — set true when a refresh fetch returns 401 (the
  // session cookie itself is expired). Surfaces a "Session expired — please
  // log in again" overlay so the player knows to re-login instead of staring
  // at a frozen loading screen.
  const tokenExpiresAtRef = useRef<number>(0);
  const refreshTokenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const sessionExpiredRef = useRef(false);
  const killerNameRef = useRef<string | null>(null);
  // Audit E6: killer's snakeId — exact highlight match (names can collide)
  const killerIdRef = useRef<string | null>(null);
  // FIX O17: true while a join-level error (arena full / failed join) is shown
  // — a canvas click then returns to the lobby instead of doing nothing
  const joinErrorBackRef = useRef(false);
  // JOIN-ERROR-FIX: full-screen "Join error" overlay (ad_required /
  // insufficient_chips / no_tickets / Arena is full / etc.). Toggled ON by
  // the socket-state callback when state.error is a recognized join-failure
  // reason. Toggled OFF when the player taps "Back to Arenas" / "Watch Ad"
  // or when a fresh attempt emits status='connecting'/'connected'. The ref
  // mirrors the state for the long-lived socket-state callback. Without
  // this overlay the player was stuck on a canvas error screen with no
  // visible button — only an invisible "tap to go back" hint.
  const [showJoinErrorOverlay, setShowJoinErrorOverlay] = useState(false);
  const showJoinErrorOverlayRef = useRef(false);
  // JOIN-ERROR-FIX: stash the formatted error info so the overlay can render
  // the friendly title/hint without re-running formatJoinError.
  const [joinErrorInfo, setJoinErrorInfo] = useState<{ title: string; hint: string; isAdRequired: boolean } | null>(null);
  const highScoreRef = useRef(0);
  const playerScoreRef = useRef(0);
  const playerKillsRef = useRef(0);
  //  the only reader, and that hint was removed as unnecessary clutter.)
  const leaderboardTimerRef = useRef(0);
  const extractionRef = useRef(createExtractionState());
  const extractDataRef = useRef<{
    score: number; kills: number; durationSeconds: number;
    carriedChips: number; commission: number; bankedAmount: number; chipsEarned: number;
  } | null>(null);

  // ── React state (ONLY for JSX) ──
  const [displayStatus, setDisplayStatus] = useState<ConnectionStatus>('disconnected');
  const [displayError, setDisplayError] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<LBEntry[]>([]);
  // FIX O8: server-authoritative global top-10 (updated by game-socket state)
  const serverLbRef = useRef<ServerLeaderboard | null>(null);
  const lastAppliedLbRef = useRef<ServerLeaderboard | null>(null);
  const lastAppliedLbModeRef = useRef<'score' | 'chips'>('chips');
  const [lbMode, setLbMode] = useState<'score' | 'chips'>('chips');
  const [displayHighScore, setDisplayHighScore] = useState(0);
  const [isDead, setIsDead] = useState(false);

  // ── Death screen data ──
  const [deathData, setDeathData] = useState<{
    killerName: string | null;
    killerTag: string | null;
    killerIsBot: boolean;
    score: number;
    kills: number;
    durationSeconds: number;
    chipsLost: number;
    reason: string;
  } | null>(null);

  // ── Extraction success screen data ──
  const [extractData, setExtractData] = useState<{
    score: number;
    kills: number;
    durationSeconds: number;
    carriedChips: number;
    commission: number;
    bankedAmount: number;
    chipsEarned: number;
  } | null>(null);
  const [showExtractScreen, setShowExtractScreen] = useState(false);
  const [friendStatus, setFriendStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [rivalStatus, setRivalStatus] = useState<'idle' | 'adding' | 'added' | 'error'>('idle');
  const showDeathScreenRef = useRef(false);
  const [showDeathScreen, setShowDeathScreen] = useState(false);
  const showExtractScreenRef = useRef(false);
  useEffect(() => {
    if (!isDead || !deathData) {
      showDeathScreenRef.current = false;
      return;
    }
    if (showDeathScreenRef.current) return;
    const elapsed = performance.now() - deathTimeRef.current;
    const delay = Math.max(0, 5000 - elapsed);
    const t = setTimeout(() => {
      showDeathScreenRef.current = true;
      setShowDeathScreen(true);
    }, delay);
    return () => clearTimeout(t);
  }, [isDead, deathData]);
  useEffect(() => {
    if (!extractData || showExtractScreenRef.current) return;
    showExtractScreenRef.current = true;
    const t = setTimeout(() => setShowExtractScreen(true), 800);
    return () => clearTimeout(t);
  }, [extractData]);

  // ── Stable leaderboard callback ──
  const lbModeRef = useRef(lbMode);
  useEffect(() => { lbModeRef.current = lbMode; });
  const updateLeaderboardRef = useRef((snakes: Map<string, Snake>, player: Snake | null) => {
    // FIX O8: prefer the server's global top-10 — the old visible-snakes
    // ranking was "biggest snake within 15km" and never showed the real
    // leaders roaming outside view.
    const slb = serverLbRef.current;
    if (slb) {
      // Only rebuild the list when the server data (2Hz) or the mode changes —
      // calling setLeaderboard with a fresh array every frame would re-render
      // the HUD 60×/s for nothing.
      if (slb !== lastAppliedLbRef.current || lbModeRef.current !== lastAppliedLbModeRef.current) {
        lastAppliedLbRef.current = slb;
        lastAppliedLbModeRef.current = lbModeRef.current;
        const mapEntry = (e: LiveLeaderboardEntry): LBEntry => ({
          name: e.name,
          score: e.score,
          carriedChips: e.chips,
          isPlayer: !e.isBot,
          isBot: e.isBot,
        });
        if (lbModeRef.current === 'chips') {
          setLeaderboard(slb.chips.filter(e => !e.isBot || e.chips > 0).map(mapEntry));
        } else {
          setLeaderboard(slb.score.map(mapEntry));
        }
      }
      return;
    }
    const entries: LBEntry[] = [];
    for (const [, s] of snakes) {
      if (!s.alive) continue;
      entries.push({
        name: s.name,
        score: Math.floor(s.score),
        carriedChips: Math.floor(s.carriedChips),
        isPlayer: !!s.isPlayer,
        isBot: !!s.isBot,
      });
    }
    if (lbModeRef.current === 'chips') {
      // Chips mode: only real players, sorted by carriedChips
      const real = entries.filter(e => !e.isBot);
      real.sort((a, b) => b.carriedChips - a.carriedChips);
      setLeaderboard(real.slice(0, 10));
    } else {
      entries.sort((a, b) => b.score - a.score);
      setLeaderboard(entries.slice(0, 10));
    }
  });

  // ── Connect to game server ──
  // P0-CONN-TIMEOUT: retryNonce is bumped by the "Game server unreachable"
  // overlay's Retry button. The cleanup tears down the old socket (which
  // stops its 20s first-connect timer) and the new run creates a fresh
  // socket → fresh 20s budget → fresh firstConnectFailed emit if it fails
  // again.
  useEffect(() => {
    if (!arenaId) return;
    let cancelled = false;
    // P0-CONN-TIMEOUT: anchor for the "Taking longer than usual…" hint at 8s.
    connectStartedAtRef.current = performance.now();

    // P1-SESSION-SECURITY PART A+B: reset overlay flags on a fresh attempt.
    // Retry / re-Play-again re-runs this effect — a stale 'banned' overlay
    // (set by the PREVIOUS session's banned-recheck kick) must not survive
    // into the new attempt. (The banned flag is itself re-checked on every
    // WS-open via match/verify, so if the account is still banned the new
    // attempt surfaces the error via the token-fetch 401 path below.)
    if (showBannedOverlayRef.current) {
      showBannedOverlayRef.current = false;
      setShowBannedOverlay(false);
    }
    if (sessionExpiredRef.current) {
      sessionExpiredRef.current = false;
      setSessionExpired(false);
    }
    // P1-SESSION-SECURITY PART B: reset token-refresh state for the new
    // session. tokenExpiresAtRef is re-populated from the fresh game-token
    // fetch below; refreshTokenTimerRef is re-armed via armRefreshTimer().
    tokenExpiresAtRef.current = 0;
    if (refreshTokenTimerRef.current) {
      clearTimeout(refreshTokenTimerRef.current);
      refreshTokenTimerRef.current = null;
    }

    // P1-SESSION-SECURITY PART B: pre-emptive game-token refresh.
    //
    // armRefreshTimer schedules a setTimeout that fires at (expiresAt - 5min).
    // On fire, it re-fetches /api/auth/game-token (the session cookie is
    // valid 7-30d, far longer than the 1h game token, so the refresh succeeds
    // even after the WS has been silently down for an hour). The fresh token
    // is pushed into the game-socket via sock.updateToken() so the NEXT WS
    // reconnect (which reads savedToken from buildAuthMsg in onOpen) uses
    // the fresh token, not the stale 1h JWT that would fail match/verify
    // with `exp` expired → 'Session expired' overlay.
    //
    // If the refresh fetch returns 401 (session cookie itself expired), we
    // surface a 'Session expired — please log in again' overlay and tear
    // down the socket so the reconnect loop stops hitting a dead session.
    //
    // The timer is cleared on unmount (cleanup below) and on disconnect.
    const REFRESH_LEAD_MS = 5 * 60 * 1000; // refresh 5min before expiry
    const armRefreshTimer = () => {
      if (refreshTokenTimerRef.current) {
        clearTimeout(refreshTokenTimerRef.current);
        refreshTokenTimerRef.current = null;
      }
      const expiresAt = tokenExpiresAtRef.current;
      if (!expiresAt) return;
      const delay = expiresAt - Date.now() - REFRESH_LEAD_MS;
      // If we're already inside the refresh window (e.g. tab was backgrounded
      // past the 55min mark), refresh immediately (delay=0). Min 5s so we
      // don't tight-loop if expiresAt is in the past.
      const safeDelay = Math.max(0, Math.min(delay, 60 * 60 * 1000));
      refreshTokenTimerRef.current = setTimeout(() => {
        if (cancelled) return;
        refreshToken().catch(() => { /* logged inside */ });
      }, safeDelay);
    };

    // refreshToken: shared by the pre-emptive timer AND the game-socket's
    // pre-reconnect refresh path (setTokenRefreshFn below). Returns the new
    // token string on success, or null on 401 (session cookie expired) so
    // the caller can surface the 'Session expired' state instead of looping.
    const refreshToken = async (): Promise<string | null> => {
      if (cancelled) return null;
      try {
        const res = await fetch('/api/auth/game-token');
        if (!res.ok) {
          // 401 = session cookie itself is expired. Surface re-login state
          // and tear down the socket so the reconnect loop stops.
          if (!cancelled) {
            sessionExpiredRef.current = true;
            setSessionExpired(true);
            // Stop the socket — intentionalDisconnect prevents reconnect.
            sockRef.current?.disconnect();
          }
          return null;
        }
        const data = await res.json().catch(() => ({})) as { token?: string; expiresAt?: number };
        if (!data.token || cancelled) return null;
        // Stash the fresh token in the game-socket so the next reconnect
        // attempt (buildAuthMsg in onOpen) uses it. Also update our local
        // expiresAt tracker + re-arm the pre-emptive timer for the new JWT.
        tokenExpiresAtRef.current = data.expiresAt ?? (Date.now() + 60 * 60 * 1000);
        sockRef.current?.updateToken(data.token, tokenExpiresAtRef.current);
        armRefreshTimer();
        return data.token;
      } catch (err) {
        console.warn('[OnlineSnakeGame] Token refresh fetch failed:', err);
        return null;
      }
    };

    (async () => {
      const tokenRes = await fetch('/api/auth/game-token');
      if (!tokenRes.ok || cancelled) {
        // Audit UX fix: a 401 here (expired/banned session) used to silently
        // abort the connect and leave the player on the loading screen forever.
        if (!cancelled) {
          const errData = (await tokenRes.json().catch(() => ({}))) as { error?: string };
          errorRef.current = errData.error === 'banned'
            ? 'Account banned'
            : 'Session expired — please sign in again';
          statusRef.current = 'error';
          // P1-SESSION-SECURITY PART A: if the session itself reports banned
          // (via /api/auth/me's banned gate in getSession), surface the same
          // banned overlay the mid-match re-check uses so the UX is uniform.
          if (errData.error === 'banned') {
            showBannedOverlayRef.current = true;
            setShowBannedOverlay(true);
          } else {
            sessionExpiredRef.current = true;
            setSessionExpired(true);
          }
        }
        return;
      }
      const tokenData = await tokenRes.json().catch(() => ({})) as { token?: string; expiresAt?: number };
      const token = tokenData.token;
      if (!token || cancelled) return;
      // P1-SESSION-SECURITY PART B: stash the JWT's expiry so the refresh
      // timer knows when to fire. Falls back to Date.now()+1h if the route
      // response is malformed (older server, partial outage).
      tokenExpiresAtRef.current = tokenData.expiresAt ?? (Date.now() + 60 * 60 * 1000);

      clearAllSmoothedSegs();

      const sock = createGameSocket((state) => {
        if (cancelled) return;
        // DIAGNOSTIC: stamp each snapshot with receive time so the render loop
        // can measure snapshot age (delay from server → client).
        if (state.snapshot) {
          (state.snapshot as any)._recvTime = performance.now();
        }
        snapRef.current = state.snapshot;
        // NEW: update extraction progress map from hook state
        if (state.extractProgressMap) {
          extractProgressMapRef.current = state.extractProgressMap;
        }
        statusRef.current = state.status;
        errorRef.current = state.error;
        // P0-CONN-TIMEOUT: first-connection timeout fired (game server
        // unreachable for ~20s on the very first connect attempt). Flip the
        // overlay ON. It is flipped OFF the moment a fresh attempt (Retry)
        // emits status='connecting' or status='connected' below — so the
        // overlay correctly persists through the cleanup-then-reconnect gap
        // (status='disconnected' from the old socket does NOT hide it,
        // because that emit is also suppressed by the `cancelled` guard).
        if (state.firstConnectFailed) {
          if (!showFirstConnectErrorRef.current) {
            showFirstConnectErrorRef.current = true;
            setShowFirstConnectError(true);
          }
        } else if (state.status === 'connecting' || state.status === 'connected') {
          if (showFirstConnectErrorRef.current) {
            showFirstConnectErrorRef.current = false;
            setShowFirstConnectError(false);
          }
        }
        // P1-SESSION-SECURITY PART A: the game server's periodic banned
        // re-check (startBannedRecheck in mini-services/game-server/index.ts)
        // fired and emitted OP_ERROR 'banned'. The client game-socket's
        // handleError sets intentionalDisconnect=true so the auto-reconnect
        // loop is suppressed — surface the dedicated 'Your account has been
        // banned' overlay here so the player understands why they were
        // kicked (not just 'disconnected'). Auto-return to the lobby after
        // 5s, same pattern as the SESSION_TAKEN_OVER path.
        if (state.error === 'banned' && !showBannedOverlayRef.current) {
          showBannedOverlayRef.current = true;
          setShowBannedOverlay(true);
          snapRef.current = null;
          setBoostActive(false);
          if (!autoReturnTimerRef.current) {
            autoReturnTimerRef.current = setTimeout(() => {
              autoReturnTimerRef.current = null;
              if (onExit) onExit();
              else window.location.reload();
            }, 5000);
          }
        }
        // JOIN-ERROR-FIX: ANY error gets the "Back to Arenas" overlay. The
        // player must NEVER be stuck on an error screen with no way out.
        // SESSION_TAKEN_OVER and 'banned' have their own dedicated overlays
        // (with auto-return) so skip them here to avoid double overlays.
        if (
          state.status === 'error'
          && state.error
          && state.error !== 'SESSION_TAKEN_OVER'
          && state.error !== 'banned'
        ) {
          const joinErr = formatJoinError(state.error);
          if (!showJoinErrorOverlayRef.current) {
            showJoinErrorOverlayRef.current = true;
            setJoinErrorInfo({
              title: joinErr.title,
              hint: joinErr.hint,
              isAdRequired: joinErr.isAdRequired,
            });
            setShowJoinErrorOverlay(true);
            snapRef.current = null;
            setBoostActive(false);
          }
        }
        // JOIN-ERROR-FIX: hide the overlay the moment a fresh attempt emits
        // status='connecting' or 'status=connected' (e.g. after the player
        // taps "Watch Ad to Continue" → onPlayAgain opens the ad gate →
        // rejoins → status='connecting').
        if (state.status === 'connecting' || state.status === 'connected') {
          if (showJoinErrorOverlayRef.current) {
            showJoinErrorOverlayRef.current = false;
            setShowJoinErrorOverlay(false);
            setJoinErrorInfo(null);
          }
        }
        if (state.serverMapHalf) {
          serverMapHalfRef.current = state.serverMapHalf;
          const mh = state.serverMapHalf;
          if (managerRef.current && managerRef.current.getMapHalf() !== mh) {
            managerRef.current = new RemoteSnakeManager(mh);
          }
        }
        // FIX MULTI-1: keep the manager's self identity in sync with the
        // server's JOINED message (also re-applied after manager recreation
        // above). "Me" is matched by exact snake id downstream — never by
        // the isPlayer flag, which every real player carries.
        if (managerRef.current) {
          managerRef.current.setSelfSnakeId(state.selfSnakeId);
        }
        // FIX MULTI-3: another session of this account took over our snake.
        // Force the error overlay (the loop renders it only when snap is
        // null — the client suppresses reconnect, so this is terminal) and
        // auto-return to the lobby.
        if (state.error === 'SESSION_TAKEN_OVER') {
          snapRef.current = null;
          setBoostActive(false);
          if (!autoReturnTimerRef.current) {
            autoReturnTimerRef.current = setTimeout(() => {
              autoReturnTimerRef.current = null;
              if (onExit) onExit();
            }, 4000);
          }
        }
        if (state.killerName && !killerNameRef.current) {
          killerNameRef.current = state.killerName;
        }
        if (state.killerId && !killerIdRef.current) {
          killerIdRef.current = state.killerId;
        }
        // Death detection
        if (state.matchEnd && !isDeadRef.current) {
          console.log('[GameEnd] matchEnd data:', JSON.stringify(state.matchEnd));
          isDeadRef.current = true;
          matchEndedRef.current = true; // FIX O2: real end — never un-latch
          deathTimeRef.current = performance.now();
          setIsDead(true);
          setBoostActive(false); // AUDIO-BOOST: death kills the boost voice
          clearAllSmoothedSegs();

          // WALLET FIX: the game server POSTs the match result to
          // /api/match/result AFTER sending the matchEnd WS event. The DB
          // transaction (Nuremberg → Supabase Tokyo) takes ~3-5s to commit.
          //
          // We refresh at 4s and 10s. No optimistic update — the local
          // authPlayer.bankedChips doesn't reliably reflect the Arena Entry
          // deduction (it was deducted server-side at /api/match/join but
          // the client state may or may not have refreshed since). An
          // optimistic update based on stale local state causes the wallet
          // to flicker between wrong values before settling. Better to
          // just wait 4s for the correct DB value.
          setTimeout(() => { void refreshAuth(); }, 4000);
          setTimeout(() => { void refreshAuth(); }, 10000);

          if (state.matchEnd.outcome === 'extract') {
            // Extraction success — no 5s elimination banner
            playSfx('cash');
            haptic(HAPTIC.cash);
            const ed = {
              score: state.matchEnd.score,
              kills: state.matchEnd.kills || 0,
              durationSeconds: state.matchEnd.durationSeconds || 0,
              carriedChips: state.matchEnd.carriedChips ?? 0,
              commission: state.matchEnd.commission ?? 0,
              bankedAmount: state.matchEnd.bankedAmount ?? 0,
              chipsEarned: state.matchEnd.chipsEarned ?? 0,
            };
            extractDataRef.current = ed;
            setExtractData(ed);
          } else {
            // Death — 5s elimination banner then death screen
            playSfx('death');
            haptic(HAPTIC.death);
            setDeathData({
              killerName: state.killerName,
              killerTag: state.killerTag,
              killerIsBot: state.killerIsBot,
              score: state.matchEnd.score,
              kills: state.matchEnd.kills || 0,
              durationSeconds: state.matchEnd.durationSeconds || 0,
              chipsLost: state.matchEnd.chipsLost ?? 0,
              reason: state.matchEnd.reason || '',
            });
          }
        }
        // Extract failed — reset extraction so player can retry
        if (state.extractFailed && !extractData) {
          const reason = state.extractFailed;
          // Reset the completed guard so player can try extracting again
          extractionRef.current.completed = false;
          extractionRef.current.active = false;
          extractionRef.current.progress = 0;
          if (reason === 'no_chips') {
            toast.error('No chips to extract! Collect star chips from eliminated players first.');
          } else {
            toast.error('Extraction failed: ' + reason);
          }
        }
        // FIX O8: capture server leaderboard (identity-guarded re-render in updateLeaderboardRef)
        if (state.leaderboard) {
          serverLbRef.current = state.leaderboard;
        }
        if (state.status === 'connected') {
          wasConnectedRef.current = true;
          // Socket is back — cancel the U6 auto-return timer; if this was a
          // real death the death screen keeps its own flow, otherwise the
          // JOINED resume check below un-latches the dead-state.
          if (autoReturnTimerRef.current) {
            clearTimeout(autoReturnTimerRef.current);
            autoReturnTimerRef.current = null;
          }
        }
        // FIX O2: transient reconnect resume. A socket drop used to latch
        // isDead FOREVER — fake "ELIMINATED" banner, boost button disabled,
        // extraction dead — even though the server kept the snake alive and
        // the re-join migrated it back with score/chips intact. Un-latch when
        // JOINED is re-confirmed and no real matchEnd was processed.
        if (state.joinedInGame && isDeadRef.current && !matchEndedRef.current && !deathData) {
          isDeadRef.current = false;
          setIsDead(false);
          killerNameRef.current = null;
          killerIdRef.current = null;
          extractionRef.current.active = false;
          extractionRef.current.progress = 0;
          console.log('[GameResume] Reconnected with live snake — dead-state un-latched');
        }
        if (state.status === 'disconnected' || state.status === 'error') {
          if (!isDeadRef.current) {
            isDeadRef.current = true;
            deathTimeRef.current = performance.now();
            setIsDead(true);
          }
          // Audit U6: 'Disconnected — You will be returned to the arena' used to
          // dead-end forever. Deliver on the promise: 5s after a REAL disconnect
          // (i.e. we were connected), go back to the lobby via onExit, or reload
          // to rejoin when standalone. Connecting state never triggers this.
          if (state.status === 'disconnected' && wasConnectedRef.current && !autoReturnTimerRef.current) {
            autoReturnTimerRef.current = setTimeout(() => {
              autoReturnTimerRef.current = null;
              if (onExit) onExit();
              else window.location.reload();
            }, 5000);
          }
        } else if (autoReturnTimerRef.current && state.status === 'connecting') {
          // Socket is retrying on its own — cancel the scheduled return
          clearTimeout(autoReturnTimerRef.current);
          autoReturnTimerRef.current = null;
        }
        setDisplayStatus(state.status);
        setDisplayError(state.error);
      });
      sockRef.current = sock;
      // P1-SESSION-SECURITY PART B: wire the pre-reconnect token refresh
      // callback so the game-socket can refresh BEFORE the next reconnect
      // attempt if the saved token is within 5min of expiry (long-match
      // >1h reconnect race). The callback returns the new token string
      // (already stashed into the socket via updateToken inside) or null
      // on 401 (session cookie expired) so the socket can surface the
      // 'Session expired' state instead of silently looping.
      sock.setTokenRefreshFn(refreshToken);
      sock.connect(token, arenaId, { useTicket: useTicket === true });
      // P1-SESSION-SECURITY PART B: arm the pre-emptive refresh timer
      // (fires at expiresAt - 5min). Cleared on unmount + on disconnect.
      armRefreshTimer();
    })();

    return () => {
      cancelled = true;
      sockRef.current?.disconnect();
      if (autoReturnTimerRef.current) {
        clearTimeout(autoReturnTimerRef.current);
        autoReturnTimerRef.current = null;
      }
      // P1-SESSION-SECURITY PART B: clear the pre-emptive refresh timer so
      // it doesn't fire after unmount (would call sockRef.current?.updateToken
      // on a torn-down socket — harmless, but also a setState-after-unmount
      // hazard if the refresh fetch resolved with the component gone).
      if (refreshTokenTimerRef.current) {
        clearTimeout(refreshTokenTimerRef.current);
        refreshTokenTimerRef.current = null;
      }
    };
  }, [arenaId, retryNonce]);

  // ── P0-CONN-TIMEOUT: Retry handler ──
  // Bumping retryNonce re-runs the connect useEffect above: the cleanup
  // tears down the old socket (cancelling its pending 20s first-connect
  // timer + setting intentionalDisconnect so its onClose no-ops) and the
  // new run fetches a fresh token + creates a fresh socket → fresh 20s
  // budget. The overlay is hidden by the state callback once the new
  // socket emits status='connecting' (within milliseconds).
  const handleRetryConnection = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  // ── Respawn handler (online: call onPlayAgain to show ad gate) ──
  const handleRespawn = useCallback(() => {
    if (arenaId) {
      if (onPlayAgain) {
        // Direct callback: parent opens the ad gate, no page reload needed.
        onPlayAgain(arenaId);
      } else {
        // Fallback: save to sessionStorage and reload (legacy path).
        sessionStorage.setItem('venom:rejoin-arena', arenaId);
        window.location.reload();
      }
    }
  }, [arenaId, onPlayAgain]);
  handleRespawnRef.current = handleRespawn;

  // ── Canvas setup + render loop ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // ── Sizing ──
    let _cachedW = 0;
    let _cachedH = 0;
    const resize = () => {
      const dpr = renderDpr(); // cap 2x, 1x in Performance Mode (settings)
      _cachedW = parent.clientWidth;
      _cachedH = parent.clientHeight;
      canvas.width = _cachedW * dpr;
      canvas.height = _cachedH * dpr;
      canvas.style.width = _cachedW + 'px';
      canvas.style.height = _cachedH + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (inputRef.current) inputRef.current.updateRect();
    };
    resize();
    window.addEventListener('resize', resize);
    // FIX #3: ResizeObserver fires when the parent's CSS dimensions change
    // (e.g., the landscape-in-match CSS rotation swaps width↔height). Without
    // this, the canvas bitmap stays at the old portrait dimensions while the
    // CSS rotates it to landscape → the camera renders at the wrong aspect
    // ratio + the player ends up off-frame.
    const ro = new ResizeObserver(resize);
    ro.observe(parent);

    // ── Input handler (same as offline) ──
    const input = new InputHandler(canvas);
    inputRef.current = input;
    input.setControlScheme(controlSchemeRef.current);
    input.attach();
    canvas.focus();

    // Live-update the scheme if the user changes it in Settings mid-match.
    const unsubSettings = subscribeSettings((s) => {
      setControlScheme(s.controlScheme);
      inputRef.current?.setControlScheme(s.controlScheme);
    });
    // Landscape-in-match is handled by the useLandscapeRotation hook (native
    // lock + fullscreen + CSS-rotation fallback + input.rotated flag).

    // ── Build atlas manager (ONCE per component lifetime) ──
    // Reusing across arenaId changes is safe: the atlas is keyed by skin
    // assets, not arena. The previous unguarded `new SkinAtlasManager()` on
    // every effect re-run leaked OffscreenCanvas backing stores (see the
    // onExitRef/handleRespawnRef note above).
    let atlasManager = atlasRef.current;
    if (!atlasManager) {
      atlasManager = new SkinAtlasManager();
      atlasRef.current = atlasManager;
      registerDefaultSkins(DEFAULT_SKINS);
      for (const skin of DEFAULT_SKINS) {
        atlasManager.buildAtlas(skin);
      }
    }
    const playerSkinAsset = getPlayerSkinAsset(authSkinRef.current);
    if (!atlasManager.getAtlas(playerSkinAsset.id)) {
      atlasManager.buildAtlas(playerSkinAsset);
      registerSkinAsset(playerSkinAsset);
    }

    // ── Init camera + remote snake manager ──
    const ac = getArenaConfig(arenaId);
    const camera = createCamera(0, 0);
    cameraRef.current = camera;
    if (!managerRef.current) {
      const mapHalf = serverMapHalfRef.current ?? ac.mapHalf;
      managerRef.current = new RemoteSnakeManager(mapHalf);
    }
    resetMinimapZoom();

    // T4-M5: track notch/home-indicator insets for the canvas HUD
    const cleanupSafeArea = initSafeAreaTracking();

    // ── High score ──
    const highScoreKey = `venom-high-score-online-${arenaId || 'default'}`;
    try { highScoreRef.current = parseInt(localStorage.getItem(highScoreKey) || '0', 10); setDisplayHighScore(highScoreRef.current); } catch {}

    // ── Minimap click handler — FIX: use pointerup (not click) because
    //    the InputHandler's onTouchStart calls preventDefault() which blocks
    //    synthetic click events. pointerup is NOT blocked by preventDefault. ──
    const onCanvasClick = (e: PointerEvent) => {
      // Use toInternalPublic so the minimap click works in landscape CSS-rotation
      // mode. Without this, clicks on the minimap in landscape mode miss the
      // zoom button because the coordinates aren't rotated to canvas-internal space.
      const { x, y } = inputRef.current?.toInternalPublic(e.clientX, e.clientY) ?? { x: e.clientX - canvas.getBoundingClientRect().left, y: e.clientY - canvas.getBoundingClientRect().top };
      handleMinimapClick(x, y);
      // FIX O17: join-level errors (arena full / failed join) — click returns
      // to the arena list instead of a dead-end screen
      if (joinErrorBackRef.current) {
        onExitRef.current?.();
        return;
      }
      // Death overlay: click to respawn (after 5s)
      if (isDeadRef.current && performance.now() - deathTimeRef.current >= 5000) {
        handleRespawnRef.current();
      }
    };
    canvas.addEventListener('pointerup', onCanvasClick);

    // ── Death overlay: Space/Enter to respawn (after 5s) ──
    const onRespawnKey = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && isDeadRef.current && performance.now() - deathTimeRef.current >= 5000) {
        e.preventDefault();
        handleRespawnRef.current();
      }
    };
    window.addEventListener('keydown', onRespawnKey);

    // ── Render loop ──
    let _lastFrameTime = 0;
    let _lastPaintAt = -1; // ISSUE-5: 60fps paint cap
    const loop = () => {
      animRef.current = requestAnimationFrame(loop);
      const _t0 = performance.now();
      const _frameDelta = _lastFrameTime > 0 ? _t0 - _lastFrameTime : 16;
      _lastFrameTime = _t0;

      const dpr = renderDpr(); // cap 2x, 1x in Performance Mode (settings)
      const w = _cachedW || parent.clientWidth;
      const h = _cachedH || parent.clientHeight;
      if (w === 0 || h === 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = snapRef.current;
      const status = statusRef.current;
      const error = errorRef.current;
      const now = performance.now();
      const fc = fpsRef.current;
      fc.frames++;
      if (now - fc.lastTime >= 1000) { fc.fps = fc.frames; fc.frames = 0; fc.lastTime = now; }
      const inputState = input.getState();

      // ── External boost from UI button ──
      input.externalBoost = externalBoostRef.current;

      // ══════════════════════════════════════════════════════════════════
      // LOADING / ERROR / DISCONNECTED SCREENS
      // ══════════════════════════════════════════════════════════════════
      if (!snap) {
        // No gameplay snapshot (connecting/error/disconnected) → no boost SFX.
        setBoostActive(false);
        ctx.fillStyle = '#161c22'; // Neon Serpents default floor base
        ctx.fillRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (status === 'connecting') {
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 18px sans-serif';
          ctx.fillText('Connecting to server...', w / 2, h / 2 - 20);
          ctx.fillStyle = '#ffffff40';
          ctx.font = '14px sans-serif';
          ctx.fillText('Joining arena', w / 2, h / 2 + 15);
          // Spinning loader
          ctx.save();
          ctx.translate(w / 2, h / 2 + 50);
          ctx.rotate((now / 800) % (Math.PI * 2));
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0, Math.PI * 1.5);
          ctx.stroke();
          ctx.restore();
          // P0-CONN-TIMEOUT: secondary UX hint after ~8s of connecting on the
          // FIRST attempt (wasConnectedRef still false). The 20s hard cap on
          // the socket is the real fix; this just keeps the user informed.
          if (
            connectStartedAtRef.current
            && now - connectStartedAtRef.current > 8000
            && !wasConnectedRef.current
          ) {
            ctx.fillStyle = '#fbbf24a0'; // amber, faded
            ctx.font = '12px sans-serif';
            ctx.fillText('Taking longer than usual…', w / 2, h / 2 + 85);
          }
        } else if (status === 'error') {
          // FIX MULTI-3: takeover reason is a machine code — show a friendly line
          const isTakeover = error === 'SESSION_TAKEN_OVER';
          // P1-SESSION-SECURITY PART A: banned reason is also a machine code —
          // the dedicated overlay (showBannedOverlay below) renders the real
          // copy; on the canvas just show a short banned banner so the player
          // sees SOMETHING before the React overlay paints.
          const isBanned = error === 'banned';
          // JOIN-ERROR-FIX: map machine codes (ad_required, insufficient_chips,
          // no_tickets, ticket_invalid_arena, Arena is full, etc.) to friendly
          // user-facing text. Without this, the canvas would show the raw
          // reason string ("ad_required") which is meaningless to the player.
          const joinErr = formatJoinError(error);
          // JOIN-ERROR-FIX: a recognized join error is also tap-to-go-back
          // (the previous regex only matched /full|join|arena|session|active/,
          // so 'ad_required' / 'insufficient_chips' / 'no_tickets' fell through
          // to "Check your connection" with no back button → player stuck).
          const isActiveSession = (error || '').includes('active_session');
          const isJoinError = isTakeover || isBanned || joinErr.isKnown || isActiveSession || /full|join|arena|session|active/i.test(error || '');
          ctx.fillStyle = '#ef4444';
          ctx.font = 'bold 18px sans-serif';
          // FIX O17 + JOIN-ERROR-FIX: show the FRIENDLY title (not the raw
          // machine code) for known join errors.
          ctx.fillText(
            isTakeover
              ? 'Signed in on another device'
              : isBanned
                ? 'Account banned'
                : joinErr.title,
            w / 2, h / 2,
          );
          ctx.fillStyle = '#ffffff40';
          ctx.font = '13px sans-serif';
          // Join-level errors (arena full / failed join / ad required) are
          // not connection problems — don't tell the player to "check your
          // connection". The React overlay (showJoinErrorOverlay below)
          // renders a visible "Back to Arenas" / "Watch Ad to Continue"
          // button so the player has an explicit way out (not just "tap
          // to go back" which is invisible on mobile).
          ctx.fillText(
            isTakeover
              ? 'This session was taken over — returning…'
              : isBanned
                ? 'Your account has been banned — returning…'
                : isActiveSession
                  ? 'Your previous session is still active — tap to retry'
                  : isJoinError
                    ? joinErr.hint
                    : 'Check your connection and try again',
            w / 2, h / 2 + 30,
          );
          // Canvas tap handler: for join errors a click goes back to the lobby
          joinErrorBackRef.current = isJoinError;
        } else if (status === 'connected') {
          // Connected (AUTH_OK received) but first snapshot hasn't arrived
          // yet. The game server is spawning the snake + building the initial
          // viewport. Show a loading indicator so the player doesn't stare at
          // a blank dark screen for 4-5 seconds.
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 18px sans-serif';
          ctx.fillText('Joining arena...', w / 2, h / 2 - 20);
          ctx.fillStyle = '#ffffff40';
          ctx.font = '14px sans-serif';
          ctx.fillText('Spawning your snake', w / 2, h / 2 + 15);
          // Spinning loader (same style as the connecting state)
          ctx.save();
          ctx.translate(w / 2, h / 2 + 50);
          ctx.rotate((now / 800) % (Math.PI * 2));
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0, Math.PI * 1.5);
          ctx.stroke();
          ctx.restore();
        } else if (status === 'disconnected') {
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 18px sans-serif';
          ctx.fillText('Disconnected', w / 2, h / 2);
          ctx.fillStyle = '#ffffff40';
          ctx.font = '13px sans-serif';
          ctx.fillText('You will be returned to the arena', w / 2, h / 2 + 30);
        }
        return;
      }

      // ══════════════════════════════════════════════════════════════════
      // UPDATE REMOTE SNAKE MANAGER
      // ══════════════════════════════════════════════════════════════════
      const mgr = managerRef.current;
      if (!mgr) return;
      const didUpdate = mgr.updateSnapshot(snap);

      // INVISIBLE-TAIL FIX (root cause B): forward queued spine re-requests
      // (snakes whose first-sight spine never arrived — rendered body still a
      // stub while the server hitbox is full length). Server re-attaches the
      // real trail in the next snapshot. One drain per processed snapshot.
      const spineIds = mgr.consumeSpineRequests();
      if (spineIds.length > 0) {
        sockRef.current?.sendSpineReq(spineIds);
      }

      // ── Update cached player state from snapshot ──
      // AUDIO-EAT & AUDIO-KILL: one numeric compare per frame, zero allocations.
      if (snap.playerScore > playerScoreRef.current) playSfx('eat');
      if (snap.playerKills > playerKillsRef.current) playSfx('kill');
      playerScoreRef.current = snap.playerScore;
      playerKillsRef.current = snap.playerKills;

      // Dismiss controls on first input

      // ── Send input to server (delta-checked & rate-limited to avoid socket flooding) ──
      const isBoosting = inputState.boosting;
      const currentScore = snap.playerScore ?? playerScoreRef.current ?? 0;
      const canBoost = isBoosting && (currentScore >= BOOST_MIN_SCORE);
      // AUDIO-BOOST: mirror the same server-gated boost state the local snake
      // renders with (score gate + death latch). Edge-triggered in audio.ts —
      // this per-frame call costs one boolean compare.
      setBoostActive(canBoost && !isDeadRef.current && !matchEndedRef.current);
      const angleDiff = Math.abs(inputState.targetAngle - lastSentAngleRef.current);
      const timeSinceLastInput = now - lastSentTimeRef.current;
      if (angleDiff > 0.015 || canBoost !== lastSentBoostRef.current || timeSinceLastInput >= SERVER_TICK_MS) {
        sockRef.current?.sendInput(inputState.targetAngle, canBoost, extractionRef.current.active ? extractionRef.current.progress : 0);
        lastSentAngleRef.current = inputState.targetAngle;
        lastSentBoostRef.current = canBoost;
        lastSentTimeRef.current = now;
      }

      // ── Build synthetic GameState for shared renderers ──
      const _t1 = performance.now();
      const gameState = mgr.buildGameState(snap, ac);
      const _t2 = performance.now();

      // ── Extraction progress (client-side, same as offline) ──
      // When ring completes, emit 'extract' to server instead of calling onExit
      // FIX E4: use REAL frame time — the hardcoded 16ms made the "3-second"
      // extraction ring framerate-dependent (≈1.6s at 120Hz, ≈6s at 30fps).
      // Same capped-elapsed pattern as the offline loop in GameCanvas.tsx.
      // FIX EXTRACT-JITTER: measure the SERVER-SMOOTHED heading (the adapter's
      // snapshot angle, BEFORE the render-only heading echo below) instead of
      // the raw mouse target angle. The camera-lag wobble of a stationary
      // mouse kept resetting the ring ("moving front and back"); the server's
      // snake.angle has the turn-rate limiter baked in, so client ring and
      // server validation now measure the identical physical signal.
      const nowMs = performance.now();
      const frameElapsed = Math.min(Math.max(nowMs - lastFrameMsRef.current, 0), 100);
      lastFrameMsRef.current = nowMs;
      updateExtractionProgress(
        extractionRef.current,
        input.isExtracting() && !isBoosting, isDeadRef.current,
        gameState.player?.alive ? gameState.player.angle : inputState.targetAngle,
        frameElapsed,
        () => { sockRef.current?.sendExtract(); },
      );

      // FIX O3-lite: heading echo — the head sprite aims where you point
      // RIGHT NOW instead of waiting for the next snapshot to rotate the
      // server angle. Render-only (adapter object, server truth untouched);
      // the body path catches up when the snapshot arrives. Responsive lerp keeps
      // steering instantaneous without neck kinks or lag.
      const playerAdapter = gameState.player;
      if (playerAdapter && playerAdapter.alive) {
        let ad = inputState.targetAngle - playerAdapter.angle;
        ad = Math.atan2(Math.sin(ad), Math.cos(ad));
        playerAdapter.angle = playerAdapter.angle + ad * 0.5;
      }



      // ── Camera: follow player (smooth snapshot interpolation matching offline pattern) ──
      const playerSnake = gameState.player;
      if (playerSnake && playerSnake.alive) {
        // Use the server-based alpha (time since last snapshot)
        const alpha = mgr.getPlayerAlpha();
        // Set prevHeadX/Y for camera interpolation (same as offline pattern)
        if (Number.isFinite(playerSnake.path.headX) && Number.isFinite(playerSnake.path.headY)) {
          playerSnake.prevHeadX = Number.isFinite(playerSnake.prevHeadX)
            ? playerSnake.prevHeadX : playerSnake.path.headX;
          playerSnake.prevHeadY = Number.isFinite(playerSnake.prevHeadY)
            ? playerSnake.prevHeadY : playerSnake.path.headY;
          // Camera directly matches interpolated head position (player head locked firmly at screen center)
          updateCameraInterpolated(camera, playerSnake, w, h, alpha);
        }
      }

      // Final NaN guard on camera
      if (!Number.isFinite(camera.x)) camera.x = 0;
      if (!Number.isFinite(camera.y)) camera.y = 0;

      const viewport: Viewport = getViewport(camera, w, h);

      // ══════════════════════════════════════════════════════════════════
      // RENDER (same pipeline as offline)
      // ══════════════════════════════════════════════════════════════════

      // ISSUE-5: 60fps paint cap — on 90/120Hz phones the full repaint ran
      // up to 2x beyond visual benefit. Simulation/interpolation state
      // updates above run EVERY frame; only the canvas paint is capped.
      // (State updates never retain paint-only objects, so skipping is
      // lossless — the next paint interpolates from current state.)
      const shouldPaint = now - _lastPaintAt >= 15.5;
      if (shouldPaint) _lastPaintAt = now;
      if (shouldPaint) {
      beginRenderFrameWithDpr(dpr);
      // Tier-2: pass foodsOverride explicitly (audit gap) — mirrors the
      // offline call shape; the array is the manager's reused buffer.
      renderBackground(ctx, gameState, camera, viewport, fc.fps, now, gameState.foods);

      // ── Render star chips (golden stars from dead players) ──
      if (snap.stars?.length) {
        const zoom = camera.zoom;
        for (const star of snap.stars) {
          if (star.value <= 0) continue;
          const sx = (star.x - camera.x) * zoom + w / 2;
          const sy = (star.y - camera.y) * zoom + h / 2;
          // Cull off-screen
          if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;
          drawStarChip(ctx, sx, sy, zoom, now, star.value, star.radius || 6);
        }
      }

      // ── Render snakes: bots use fallback, player uses atlas (same as offline) ──
      // Also renders carried chips label above real players' heads.
      const baseMargin = 500;
      const camX = camera.x;
      const camY = camera.y;
      const zoom = camera.zoom;
      // FIX MULTI-1: exact id of THIS device's snake — the render/HUD self
      // path below must never trigger for the other real player's snake.
      const selfId = mgr.getPlayerSnakeId();
      for (const [id, snake] of gameState.snakes) {
        if (!snake.alive) continue;
        if (snake.path.length < 2) continue;
        const headWx = snake.path.headX;
        const headWy = snake.path.headY;
        if (!Number.isFinite(headWx) || !Number.isFinite(headWy)) continue;
        const margin = snake.cachedBodyLength * SEGMENT_SPACING + baseMargin;
        if (headWx < viewport.left - margin || headWx > viewport.right + margin ||
            headWy < viewport.top - margin || headWy > viewport.bottom + margin) continue;
        if (id === selfId && selfId) {
          // Self: atlas renderer with local skin (FIX MULTI-1: exact id — the
          // old isPlayer check also captured the OTHER real player's snake
          // and rendered it with this device's skin/boost/steering visuals)
          if (playerSkinAsset) {
            (snake as any).skinId = playerSkinAsset.id;
            (snake as any).rarity = playerSkinAsset.rarity;
            (snake as any).color = playerSkinAsset.bodyColor;
            (snake as any).headColor = playerSkinAsset.headColor;
          }
          const playerCanBoost = isBoosting && ((snake.score ?? currentScore) >= BOOST_MIN_SCORE);
          (snake as any).boosting = playerCanBoost;
          // COIL DISTORTION REMOVED (user directive: all coiling work reverted).
          const mousePos = input.getMousePos();
          const alpha = mgr.getPlayerAlpha();
          try {
            renderSnakeAtlas(ctx, snake, camera, viewport, atlasManager, now, mousePos?.x, mousePos?.y, undefined, alpha, selfId);
          } catch (e: any) { console.error('[Online] player render:', e.message); }
        } else {
          // Remote snake (bot or another real player): fallback renderer
          const dx = headWx - camX;
          const dy = headWy - camY;
          const lodFar = dx * dx + dy * dy > 1500 * 1500 ? 1 : 0;
          // FIX H3: pass the snapshot alpha (was hardcoded 1). Remote adapters
          // now carry the true previous-snapshot head (FIX H1), so renderOff
          // glides each snake smoothly between 20Hz snapshots instead of
          // stepping ~9px at the snapshot rate against the interpolated camera.
          try {
            renderSnakeFallback(ctx, snake, camera, viewport, now, undefined, undefined, true, mgr.getPlayerAlpha(), lodFar, selfId ?? undefined);
          } catch (e: any) { console.error('[Online] bot render:', id, e.message); }
        }

        // ── Extraction ring for OTHER players (visible to everyone) ──
        if (id !== selfId) {
          const ep = extractProgressMapRef.current.get(id) ?? 0;
          if (ep > 0) {
          }
          if (ep > 0 && !snake.isBot) {
            try {
              const a = mgr.getPlayerAlpha();
              const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : headWx;
              const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : headWy;
              const interpX = safePrevX + (headWx - safePrevX) * a;
              const interpY = safePrevY + (headWy - safePrevY) * a;
              const sx = (interpX - camX) * zoom + w / 2;
              const sy = (interpY - camY) * zoom + h / 2;
              const ringRadius = ((snake.bodyRadius ?? snake.br ?? 1.2) + 10) * zoom;
              const progress = Math.max(0, Math.min(1, ep));

              ctx.beginPath();
              ctx.arc(sx, sy, ringRadius, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
              ctx.lineWidth = 4 * zoom;
              ctx.stroke();

              ctx.beginPath();
              ctx.arc(sx, sy, ringRadius, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
              ctx.lineWidth = 2.5 * zoom;
              ctx.stroke();

              ctx.beginPath();
              ctx.arc(sx, sy, ringRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
              ctx.strokeStyle = '#22c55e';
              ctx.lineWidth = 3 * zoom;
              ctx.lineCap = 'round';
              ctx.stroke();

              ctx.font = 'bold ' + Math.max(9, Math.floor(10 * zoom)) + 'px monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
              ctx.fillText('EXTRACTING ' + Math.round(progress * 100) + '%', sx + 1, sy - ringRadius - 4 + 1);
              ctx.fillStyle = '#22c55e';
              ctx.fillText('EXTRACTING ' + Math.round(progress * 100) + '%', sx, sy - ringRadius - 4);
            } catch {}
          }
        }

        // ── Carried chips label above player head (real players only) ──
        const cc = (snake as any).carriedChips as number | undefined;
        if (cc && cc > 0 && !snake.isBot) {
          const a = mgr.getPlayerAlpha();
          const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : headWx;
          const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : headWy;
          const interpX = safePrevX + (headWx - safePrevX) * a;
          const interpY = safePrevY + (headWy - safePrevY) * a;
          const headSx = (interpX - camX) * zoom + w / 2;
          const headSy = (interpY - camY) * zoom + h / 2;
          const fontSize = Math.max(9, Math.min(13, Math.floor(11 * zoom)));
          const label = formatChips(cc);
          ctx.save();
          ctx.font = `bold ${fontSize}px monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          // Dark background pill
          const tw = ctx.measureText(label).width;
          const px = 4;
          const py = 2;
          const pillY = headSy - snake.bodyRadius * zoom - 12;
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.beginPath();
          const pillR = 4;
          const pillL = headSx - tw / 2 - px;
          const pillT = pillY - fontSize - py;
          const pillW = tw + px * 2;
          const pillH = fontSize + py * 2;
          ctx.roundRect(pillL, pillT, pillW, pillH, pillR);
          ctx.fill();
          // Gold text
          ctx.fillStyle = '#fbbf24';
          ctx.fillText(label, headSx, pillY);
          ctx.restore();
        }
      }

      // ── Extraction progress ring (same as offline) ──
      if (extractionRef.current.active && extractionRef.current.progress > 0 && gameState.player && gameState.player.alive) {
        // FIX EXTRACT-SHAKE: same render alpha as the body interpolation, so the
        // ring pins to the visible head instead of the raw 20Hz snapshot point.
        drawExtractRing(ctx, gameState.player, camera, viewport, extractionRef.current.progress, { alpha: mgr.getPlayerAlpha() });
      }

      // ── HUD (same as offline) ──
      // ISSUE-5: the per-frame spread allocated 2 objects EVERY frame
      // (90-120Hz phones: ~240 allocs/sec of GC churn). renderHUD reads the
      // state synchronously and never retains it, so reused scratch objects
      // are safe (Object.assign keeps the shape monomorphic — no hidden
      // class churn).
      Object.assign(_hudStateScratch, gameState);
      if (gameState.player) {
        Object.assign(_hudPlayerScratch, gameState.player);
        _hudPlayerScratch.score = playerScoreRef.current;
        _hudStateScratch.player = _hudPlayerScratch;
      } else {
        _hudStateScratch.player = null;
      }
      const hudState = _hudStateScratch;
      const buyIn = arenaId ? (getArenaById(arenaId)?.buyIn) : undefined;
      renderHUD(ctx, hudState, camera, viewport, fc.fps, now, playerKillsRef.current, highScoreRef.current, snap.minimapDots, buyIn, snap.playerCarriedChips, snap.stars);

      // ── Classic-mode touch joystick viz (port from GameCanvas) ──
      // Shows the drag origin + finger so drag-to-steer has visual feedback.
      // No-op in joystick/arrow modes (getTouchJoystick returns null there —
      // those modes render their own DOM overlays via <TouchControls>).
      if (gameState.player && gameState.player.alive) {
        const js = inputRef.current?.getTouchJoystick();
        if (js) {
          ctx.save();
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(js.ox, js.oy, 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 0.3;
          ctx.strokeStyle = js.boost ? '#22d3ee' : '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(js.ox, js.oy);
          ctx.lineTo(js.cx, js.cy);
          ctx.stroke();
          ctx.globalAlpha = 0.8;
          ctx.fillStyle = js.boost ? '#22d3ee' : '#ffffff';
          ctx.beginPath();
          ctx.arc(js.cx, js.cy, 12, 0, Math.PI * 2);
          ctx.fill();
          if (js.boost) {
            ctx.fillStyle = '#22d3ee';
            ctx.font = 'bold 10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText('BOOST', js.cx, js.cy - 20);
          }
          ctx.restore();
        }
      }

      // ── Killer highlight: pulsing red glow (same as offline) ──
      if (isDeadRef.current && killerNameRef.current) {
        const deathElapsed = now - deathTimeRef.current;
        if (deathElapsed < 5000) {
          for (const [sid, s] of gameState.snakes) {
            // Audit E6: match the killer by snakeId when known (exact); fall
            // back to name matching only for payloads without an id.
            const isKiller = killerIdRef.current
              ? sid === killerIdRef.current
              : s.name === killerNameRef.current;
            if (!s.alive || !isKiller) continue;
            // T53 ELIMINATION-TAIL FIX (structural — replaces the T52 arc-walk):
            // the halo is drawn from the EXACT body walk the renderer used
            // THIS frame (computeBodyWalkMirror replays the renderer's step,
            // smoothed segment count and interp/extrap offset read-only), so
            // the red stroke + glow circles are pixel-glued to the visible
            // body and END at the visual tail tip — no line beyond the tail at
            // any size or boost speed. When the killer's body was culled this
            // frame (swam off-screen), no halo is drawn at all — the old code
            // stroked the raw PathBuffer as a floating red line.
            const mirror = computeBodyWalkMirror(s, camera, viewport, mgr.getPlayerAlpha());
            if (!mirror || mirror.count < 2) continue;
            const pulse = 0.4 + 0.6 * Math.abs(Math.sin(deathElapsed * 0.005));
            const glowR = (s.bodyRadius + 6) * camera.zoom;
            const dotStep = Math.max(1, Math.floor(8 / (s.bodyRadius * 2 + 1)));
            ctx.save();
            ctx.globalAlpha = pulse;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            // Outer wider stroke for soft glow (zero shadowBlur cost)
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
            ctx.lineWidth = 7;
            ctx.beginPath();
            ctx.moveTo(mirror.sxs[0], mirror.sys[0]);
            for (let k = 1; k < mirror.count; k++) {
              ctx.lineTo(mirror.sxs[k], mirror.sys[k]);
            }
            ctx.stroke();

            // Inner crisp red stroke
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 3;
            ctx.stroke();

            // Red glow circles along body (same mirrored walk)
            ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
            for (let k = 0; k < mirror.count; k += dotStep) {
              ctx.beginPath();
              ctx.arc(mirror.sxs[k], mirror.sys[k], glowR, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.globalAlpha = Math.min(1, deathElapsed / 300);
            ctx.fillStyle = '#ef4444';
            ctx.font = 'bold 14px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(killerNameRef.current!, mirror.headSX, mirror.headSY - glowR - 8);
            ctx.restore();
            break;
          }
        }
      }

      // ── Death overlay (elimination banner for death; extraction skips this) ──
      if (isDeadRef.current && !extractDataRef.current) {
        const deathElapsed = now - deathTimeRef.current;
        if (deathElapsed < 5000) {
          drawEliminatedBanner(ctx, viewport, deathElapsed);
        }
      }

      } // ── end shouldPaint (60fps render cap)

      // ── Update leaderboard every ~0.5s ──
      if (didUpdate) {
        leaderboardTimerRef.current++;
        if (leaderboardTimerRef.current >= 10) {
          leaderboardTimerRef.current = 0;
          updateLeaderboardRef.current(gameState.snakes, gameState.player);
          if (gameState.player) {
            try {
              const hs = Math.floor(gameState.player.score);
              if (hs > highScoreRef.current) {
                highScoreRef.current = hs;
                setDisplayHighScore(hs);
                localStorage.setItem(highScoreKey, String(hs));
              }
            } catch { /* ignore */ }
          }
        }
      }

      // DIAGNOSTIC: log frames >100ms with phase breakdown (dev only — gated
      // behind NODE_ENV so production never pays the template-string +
      // console-I/O cost on the exact slow frames that triggered it, which
      // compounded the spiral).
      const _t3 = performance.now();
      if (_frameDelta > 100 && process.env.NODE_ENV !== 'production') {
        const _snapAge = snap ? (now - ((snap as any)._recvTime ?? now)).toFixed(0) : '?';
        const _preProc = (_t1 - _t0).toFixed(1);
        const _buildGS = (_t2 - _t1).toFixed(1);
        const _render = (_t3 - _t2).toFixed(1);
        console.warn(`[DIAG-ONLINE] SLOW: ${_frameDelta.toFixed(0)}ms | pre=${_preProc} gs=${_buildGS} render=${_render} | fps=${fc.fps} snapAge=${_snapAge} snakes=${gameState.snakes?.size ?? '?'} foods=${gameState.foods?.length ?? '?'}`);
      }
    };

    animRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(animRef.current);
      input.detach();
      unsubSettings();
      ro.disconnect();
      // AUDIO-BOOST: leaving the match kills the boost voice.
      setBoostActive(false);
      // Landscape-in-match restore is handled by the useLandscapeRotation
      // hook's own cleanup (native orientation restore + fullscreen exit).
      cleanupSafeArea();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerup', onCanvasClick);
      window.removeEventListener('keydown', onRespawnKey);
    };
  // NOTE: onExit + handleRespawn are intentionally NOT in the dependency
  // array — they're captured via refs (onExitRef / handleRespawnRef) so the
  // latest value is read at event-fire time without tearing down + rebuilding
  // the canvas/RAF/atlas on every parent re-render. Only arenaId genuinely
  // requires a restart (joining a different arena). Mirrors the offline
  // GameCanvas fix (commit 3ffb5d0).
  }, [arenaId]);

  // ── Death screen actions ──
  const handleAddFriend = useCallback(async () => {
    if (!deathData?.killerTag) return;
    setFriendStatus('sending');
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: deathData.killerTag }),
      });
      if (res.ok) setFriendStatus('sent');
      else setFriendStatus('error');
    } catch { setFriendStatus('error'); }
  }, [deathData]);

  const handleAddRival = useCallback(async () => {
    if (!deathData?.killerTag || !deathData.killerName) return;
    setRivalStatus('adding');
    try {
      const res = await fetch('/api/rivals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: deathData.killerTag, name: deathData.killerName, action: 'add' }),
      });
      if (res.ok) setRivalStatus('added');
      else setRivalStatus('error');
    } catch { setRivalStatus('error'); }
  }, [deathData]);

  const handleViewProfile = useCallback(() => {
    if (!deathData?.killerTag) return;
    onExit?.();
    window.dispatchEvent(new CustomEvent('venom:view-profile', { detail: { tag: deathData.killerTag } }));
  }, [deathData, onExit]);

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const getDeathCauseText = () => {
    if (!deathData) return '';
    if (deathData.reason === 'boundary') return 'Hit the arena boundary';
    if (deathData.killerName) return `Killed by ${deathData.killerName}`;
    return 'Collision';
  };

  // ── Render (JSX) — NO stale death overlay, only UI controls ──
  return (
    <div
      className={`bg-[#161c22] overflow-hidden ${landscapeRotate ? '' : 'relative w-full h-full'}`}
      style={landscapeRotate ? {
        position: 'absolute',
        top: '50%',
        left: '50%',
        width: '100vh',
        height: '100vw',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
      } : undefined}
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        onPointerDown={() => {
          canvasRef.current?.focus();
          unlockAudio();
        }}
        className="block outline-none"
        style={{ touchAction: 'none', cursor: 'crosshair' }}
      />

      {/* Exit button — 44px tap target (Apple HIG minimum) */}
      {/* REMOVED the in-game X exit button — the user requested no direct
          exit-to-arena button during gameplay. Players exit via the death
          screen modal (after elimination) or the connection-error overlay.
          onExit() is still called from those flows. */}

      {/* Connection status badge (online-only) — hidden during the
          elimination banner so it doesn't overlap the canvas "ELIMINATED" text. */}
      {!(isDead && !showDeathScreen) && (
      <div className="absolute top-3 left-16 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 backdrop-blur-sm pointer-events-none select-none">
        {displayStatus === 'connected' ? (
          <Wifi className="w-3 h-3 text-green-400" />
        ) : (
          <WifiOff className="w-3 h-3 text-red-400" />
        )}
        <span className={`text-[10px] font-mono ${displayStatus === 'connected' ? 'text-green-400' : 'text-red-400'}`}>
          {displayStatus === 'connected' ? 'LIVE' : displayStatus.toUpperCase()}
        </span>
      </div>
      )}

      {/* Right: Best Ever + Leaderboard — hidden during the elimination
          banner (irrelevant when dead, removes overlap with ELIMINATED text).
          Fully transparent (no backdrop-blur so food/players are VISIBLE
          behind). bg-black/10 for text readability.
          LEADERBOARD TOUCH FIX (2026-12-03, owner field report): the old
          `pointer-events-auto` container turned the board into a DEAD ZONE —
          touches on it never reached the canvas, so second-finger boost and
          drag-steering died over the whole board area. In LANDSCAPE the board
          (top-right, ~300px tall of a ~390px screen) covered nearly the whole
          right half → "boost only works on the left side" (classic + joystick
          alike). Owner spec: boost must work on the ENTIRE screen except the
          minimap and the Boost/Extract buttons. The container is now
          pointer-events-none (touch-transparent — the canvas receives the
          touch below it); ONLY the two Score/Chips toggle buttons keep
          pointer-events-auto so switching still works. */}
      {!(isDead && !showDeathScreen) && (
      <div className="absolute top-3 right-3 w-32 sm:w-44 pointer-events-none select-none flex flex-col gap-1.5 z-20">
        <div className="bg-black/10 rounded-lg px-2 py-1">
          <div className="text-[8px] text-amber-400/80 font-mono text-center">Best Ever</div>
          <div className="text-[9px] text-amber-400 font-bold font-mono text-center leading-tight">{displayHighScore.toLocaleString()} <span className="font-normal opacity-60">score</span></div>
        </div>
        <div className="bg-black/10 rounded-lg p-1.5 max-h-60 sm:max-h-72 overflow-y-auto scrollbar-thin">
          {/* Toggle: Score / Chips */}
          <div className="flex items-center justify-center gap-1 mb-1">
            <button
              onClick={() => setLbMode('chips')}
              className={`pointer-events-auto flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono transition-colors cursor-pointer ${lbMode === 'chips' ? 'bg-amber-500/20 text-amber-400' : 'text-white/40 hover:text-white/60'}`}
            >
              <Coins className="w-2.5 h-2.5" />Chips
            </button>
            <span className="text-white/20 text-[8px]">|</span>
            <button
              onClick={() => setLbMode('score')}
              className={`pointer-events-auto flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono transition-colors cursor-pointer ${lbMode === 'score' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'}`}
            >
              <Trophy className="w-2.5 h-2.5" />Score
            </button>
          </div>
          {leaderboard.length === 0 && (
            <div className="text-[9px] text-white/30 font-mono text-center py-2">{lbMode === 'chips' ? 'No chip holders yet' : 'Waiting...'}</div>
          )}
          {/* FIX #6: differentiate colors — name in white/green, value in amber/chips.
              Player's own row stays green-tinted for emphasis. */}
          {leaderboard.map((entry, i) => (
            <div
              key={i}
              className={`flex justify-between text-[9px] font-mono px-1 py-0 rounded ${
                entry.isPlayer ? 'bg-green-500/10' : ''
              }`}
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
            >
              <span className={entry.isPlayer ? 'text-green-400 font-bold' : 'text-white/80'}>{i + 1}. {i === 0 && (leaderboard.length < 2 || (lbMode === 'chips' ? entry.carriedChips > leaderboard[1].carriedChips : entry.score > leaderboard[1].score)) && '\u{1F451}'}{entry.name}</span>
              <span className={lbMode === 'chips' ? 'text-amber-400 font-bold' : 'text-info font-bold'}>{lbMode === 'chips' ? Math.floor(entry.carriedChips) : Math.floor(entry.score)}{lbMode === 'chips' ? 'c' : ''}</span>
            </div>
          ))}
        </div>
      </div>
      )}

      {/* Mobile + desktop touch controls — scheme-aware (classic | joystick |
          arrow). Renders Boost/Extract (always), plus a fixed-base virtual
          joystick (joystick mode) or D-pad (arrow mode) on the left. Classic
          mode leaves the canvas free for drag-to-steer. */}
      <TouchControls
        scheme={controlScheme}
        inputRef={inputRef}
        externalBoostRef={externalBoostRef}
        isDead={isDead}
      />

      {/* ── Online Death Screen Overlay (after 5s elimination) ──
          FIX SPECT-2: the old overlay blanketed the screen with
          bg-black/70 + backdrop-blur, hiding the live arena the server
          keeps streaming during spectator mode. The card now floats over
      {/* ── Immediate Exit on Death (during 5s elimination banner before modal) ──
          REMOVED the full-text "Back to Arenas" button — it was ~128px wide
          (icon + text) at top-4 left-4 z-50, overlapping the centered
          "ELIMINATED" text on the canvas. The small X icon button above
          (top-3 left-3, ~44px, calls the same onExit()) is sufficient —
          it's small enough to not overlap the ELIMINATED text. */}

      {showDeathScreen && deathData && (
        <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
          {/* FIX: inline style for maxHeight (Tailwind's max-h-[88vw] class
              wasn't generating CSS reliably). In landscape (rotated), the
              container is 100vw tall, so 85vw = ~319px on a 375px viewport. */}
          <div
            className="va-death-modal w-[300px] max-w-[92vw] overflow-y-auto scrollbar-thin bg-[#111118]/90 border border-white/10 rounded-2xl p-2 flex flex-col items-center gap-1.5 shadow-2xl pointer-events-auto"
            style={{ maxHeight: '90dvh' }}
          >
            {/* Title */}
            <div className="flex items-center gap-1.5">
              <Skull className="w-4 h-4 text-red-500" />
              <span className="text-sm font-bold text-red-500 tracking-wide">ELIMINATED</span>
            </div>

            {/* Death cause / Killer info */}
            {deathData.killerName && deathData.killerName !== 'collision' && deathData.reason !== 'boundary' ? (
              <div className="w-full bg-white/5 rounded-xl p-2 flex flex-col items-center gap-1">
                <span className="text-[11px] text-white/50 font-mono uppercase tracking-wider">Killed by</span>
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
                    <span className="text-lg">{deathData.killerIsBot ? '🤖' : '🐍'}</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-white">{deathData.killerName}</span>
                    {deathData.killerTag && (
                      <span className="text-[10px] text-white/40 font-mono">{deathData.killerTag}</span>
                    )}
                  </div>
                </div>

                {/* Action buttons (only for real players) */}
                {!deathData.killerIsBot && deathData.killerTag && (
                  <div className="flex gap-2 mt-1 w-full">
                    <button
                      onClick={handleViewProfile}
                      className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white text-[11px] font-mono transition-colors cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />Profile
                    </button>
                    <button
                      onClick={handleAddFriend}
                      disabled={friendStatus === 'sending' || friendStatus === 'sent'}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                        friendStatus === 'sent'
                          ? 'bg-green-500/15 border-green-500/30 text-green-400 cursor-default'
                          : friendStatus === 'error'
                            ? 'bg-red-500/15 border-red-500/30 text-red-400'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/70 hover:text-white'
                      }`}
                    >
                      <UserPlus className="w-3 h-3" />{friendStatus === 'sent' ? 'Sent' : friendStatus === 'sending' ? '...' : 'Friend'}
                    </button>
                    <button
                      onClick={handleAddRival}
                      disabled={rivalStatus === 'adding' || rivalStatus === 'added'}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                        rivalStatus === 'added'
                          ? 'bg-red-500/15 border-red-500/30 text-red-400 cursor-default'
                          : rivalStatus === 'error'
                            ? 'bg-red-500/15 border-red-500/30 text-red-400'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/70 hover:text-white'
                      }`}
                    >
                      <Swords className="w-3 h-3" />{rivalStatus === 'added' ? 'Rival' : rivalStatus === 'adding' ? '...' : 'Rival'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full bg-white/5 rounded-xl p-2 text-center">
                <span className="text-sm text-white/60">{getDeathCauseText()}</span>
              </div>
            )}

            {/* Match stats */}
            <div className="w-full grid grid-cols-2 gap-1.5">
              <div className="bg-white/5 rounded-lg px-2 py-1.5 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Score</div>
                <div className="text-sm font-bold text-white font-mono">{Math.floor(deathData.score).toLocaleString()}</div>
              </div>
              <div className="bg-white/5 rounded-lg px-2 py-1.5 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Kills</div>
                <div className="text-sm font-bold text-white font-mono">{deathData.kills}</div>
              </div>
              <div className="bg-white/5 rounded-lg px-2 py-1.5 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Chips Lost</div>
                <div className="text-sm font-bold text-red-400 font-mono">{deathData.chipsLost.toLocaleString()}c</div>
              </div>
              <div className="bg-white/5 rounded-lg px-2 py-1.5 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Survived</div>
                <div className="text-sm font-bold text-white font-mono">{formatDuration(deathData.durationSeconds)}</div>
              </div>
            </div>

            {/* Actions */}
            <div className="w-full flex flex-col gap-2 mt-1">
              <button
                onClick={handleRespawn}
                className="w-full py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors cursor-pointer active:scale-[0.98]"
              >
                Play Again
              </button>
              {onExit && (
                <button
                  onClick={onExit}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />Exit to Arena
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* ── Online Extraction Success Screen ── */}
      {showExtractScreen && extractData && (
        <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
          {/* FIX #3: compact padding/gaps + scrollbar-thin so the modal fits
              landscape viewports (short height) without clipping Play Again. */}
          <div
            className="va-extract-modal w-[300px] max-w-[92vw] overflow-y-auto scrollbar-thin bg-[#111118]/90 border border-amber-500/20 rounded-2xl p-2.5 flex flex-col items-center gap-2 shadow-2xl shadow-amber-500/5 pointer-events-auto"
            style={{ maxHeight: '95vw' }}
          >
            {/* Title */}
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-bold text-amber-400 tracking-wide">EXTRACTION SUCCESSFUL</span>
            </div>

            {/* Chips extracted — big gold number */}
            <div className="w-full bg-amber-500/5 border border-amber-500/15 rounded-xl p-2.5 text-center">
              <div className="text-[10px] text-amber-400/60 font-mono uppercase tracking-wider mb-0.5">Chips Extracted</div>
              <div className="text-xl font-bold text-amber-400 font-mono">{extractData.carriedChips.toLocaleString()}c</div>
            </div>

            {/* Commission + Banked */}
            {extractData.commission > 0 ? (
              <div className="w-full flex flex-col gap-1.5">
                <div className="flex justify-between items-center px-1">
                  <span className="text-xs text-white/50 font-mono">Commission (20%)</span>
                  <span className="text-sm font-bold text-red-400 font-mono">-{extractData.commission.toLocaleString()}c</span>
                </div>
                <div className="w-full h-px bg-white/5" />
                <div className="flex justify-between items-center px-1">
                  <span className="text-xs text-white/50 font-mono">You Banked</span>
                  <span className="text-sm font-bold text-green-400 font-mono">+{extractData.bankedAmount.toLocaleString()}c</span>
                </div>
              </div>
            ) : (
              <div className="w-full flex justify-between items-center px-1 bg-green-500/5 rounded-lg py-2">
                <span className="text-xs text-green-400/70 font-mono">You Banked (no commission)</span>
                <span className="text-sm font-bold text-green-400 font-mono">+{extractData.bankedAmount.toLocaleString()}c</span>
              </div>
            )}

            {/* Match stats */}
            <div className="w-full grid grid-cols-3 gap-2">
              <div className="bg-white/5 rounded-lg px-2 py-2 text-center">
                <div className="text-[9px] text-white/40 font-mono uppercase">Score</div>
                <div className="text-sm font-bold text-white font-mono">{Math.floor(extractData.score).toLocaleString()}</div>
              </div>
              <div className="bg-white/5 rounded-lg px-2 py-2 text-center">
                <div className="text-[9px] text-white/40 font-mono uppercase">Kills</div>
                <div className="text-sm font-bold text-white font-mono">{extractData.kills}</div>
              </div>
              <div className="bg-white/5 rounded-lg px-2 py-2 text-center">
                <div className="text-[9px] text-white/40 font-mono uppercase">Time</div>
                <div className="text-sm font-bold text-white font-mono">{formatDuration(extractData.durationSeconds)}</div>
              </div>
            </div>

            {/* Actions */}
            <div className="w-full flex flex-col gap-2 mt-1">
              <button
                onClick={handleRespawn}
                className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition-colors cursor-pointer active:scale-[0.98]"
              >
                Play Again
              </button>
              {onExit && (
                <button
                  onClick={onExit}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />Back to Arenas
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── P0-CONN-TIMEOUT: "Game server unreachable" full-screen overlay ──
          Mirrors the death/extract screen card style (bg-[#111118]/90 card,
          border accent, two stacked action buttons). The bg-black/80 +
          backdrop-blur-sm parent covers the canvas's "error" status text so
          the user sees a single clear message instead of canvas text + DOM
          text fighting each other. Only renders on FIRST-connection failure
          — mid-match reconnects keep using the existing exponential backoff
          (up to MAX_RECONNECT) per the rationale in game-socket.ts. */}
      {showFirstConnectError && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm pointer-events-auto">
          <div className="va-conn-error-modal w-[300px] max-w-[92vw] bg-[#111118]/95 border border-red-500/30 rounded-2xl p-3 flex flex-col items-center gap-2.5 shadow-2xl shadow-red-500/10">
            {/* Title */}
            <div className="flex items-center gap-1.5">
              <WifiOff className="w-4 h-4 text-red-500" />
              <span className="text-sm font-bold text-red-500 tracking-wide">CONNECTION FAILED</span>
            </div>

            {/* Message */}
            <div className="w-full text-center bg-white/5 rounded-xl p-2.5 flex flex-col gap-1">
              <span className="text-sm text-white/85 font-mono">Game server unreachable.</span>
              <span className="text-[10px] text-white/40 font-mono leading-relaxed">
                The server may be restarting or down for maintenance. Please retry in a moment.
              </span>
            </div>

            {/* Actions */}
            <div className="w-full flex flex-col gap-2 mt-0.5">
              <button
                onClick={handleRetryConnection}
                className="w-full py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors cursor-pointer active:scale-[0.98]"
              >
                Retry
              </button>
              {onExit && (
                <button
                  onClick={() => onExit()}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />Back to Lobby
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* P1-SESSION-SECURITY PART A: full-screen "Your account has been banned"
          overlay. Toggled ON by the socket-state callback when the game server's
          periodic banned re-check (startBannedRecheck in mini-services/game-
          server/index.ts) emits OP_ERROR 'banned' mid-match. Also toggled ON
          when the initial game-token fetch returns 401 with error='banned'
          (the session cookie itself reports banned via /api/auth/me's banned
          gate). Auto-returns to the lobby after 5s (the socket-state callback
          schedules the timer). No Retry button here — banned is terminal until
          an admin reverses it; the player needs to leave. */}
      {showBannedOverlay && (
        <div className="absolute inset-0 z-[65] flex items-center justify-center bg-black/85 backdrop-blur-sm pointer-events-auto">
          <div className="w-[320px] max-w-[92vw] bg-[#111118]/95 border border-red-500/40 rounded-2xl p-4 flex flex-col items-center gap-3 shadow-2xl shadow-red-500/20">
            <div className="flex items-center gap-1.5">
              <Ban className="w-4 h-4 text-red-500" />
              <span className="text-sm font-bold text-red-500 tracking-wide">ACCOUNT BANNED</span>
            </div>
            <div className="w-full text-center bg-white/5 rounded-xl p-3 flex flex-col gap-1.5">
              <span className="text-sm text-white/85 font-mono">Your account has been banned.</span>
              <span className="text-[10px] text-white/40 font-mono leading-relaxed">
                You are being returned to the lobby. Contact support if you believe this is a mistake.
              </span>
            </div>
            {onExit && (
              <button
                onClick={() => onExit()}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />Back to Lobby
              </button>
            )}
          </div>
        </div>
      )}

      {/* P1-SESSION-SECURITY PART B: full-screen "Session expired — please log
          in again" overlay. Toggled ON when the pre-emptive token refresh fetch
          (or the pre-reconnect refresh inside game-socket.ts) returns 401 —
          the session cookie itself has expired (7-30d after login). Without
          this overlay the player would stare at a frozen loading screen
          forever; with it they know to re-login. The WS reconnect loop is
          stopped (the socket-state callback / disconnect path) so no silent
          retry storm. */}
      {sessionExpired && (
        <div className="absolute inset-0 z-[65] flex items-center justify-center bg-black/85 backdrop-blur-sm pointer-events-auto">
          <div className="w-[320px] max-w-[92vw] bg-[#111118]/95 border border-amber-500/40 rounded-2xl p-4 flex flex-col items-center gap-3 shadow-2xl shadow-amber-500/20">
            <div className="flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-bold text-amber-500 tracking-wide">SESSION EXPIRED</span>
            </div>
            <div className="w-full text-center bg-white/5 rounded-xl p-3 flex flex-col gap-1.5">
              <span className="text-sm text-white/85 font-mono">Session expired — please log in again.</span>
              <span className="text-[10px] text-white/40 font-mono leading-relaxed">
                Your login session has expired. Please return to the lobby and sign in to resume playing.
              </span>
            </div>
            {onExit && (
              <button
                onClick={() => onExit()}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />Back to Lobby
              </button>
            )}
          </div>
        </div>
      )}

      {/* JOIN-ERROR-FIX: full-screen "Join error" overlay for ad_required,
          insufficient_chips, no_tickets, ticket_invalid_arena, Arena is full,
          Failed to join arena, etc. Mirrors the banned/session-expired overlay
          card style. The primary button is "Watch Ad to Continue" (calls
          onPlayAgain → re-opens ad gate for the same arena) when the error
          is ad_required; otherwise the primary button is "Back to Arenas"
          (calls onExit → returns to the arena list). This replaces the
          previous invisible "tap to go back" hint which left mobile players
          stranded on a dead canvas error screen. */}
      {showJoinErrorOverlay && joinErrorInfo && (
        <div className="absolute inset-0 z-[65] flex items-center justify-center bg-black/85 backdrop-blur-sm pointer-events-auto">
          <div className="w-[320px] max-w-[92vw] bg-[#111118]/95 border border-amber-500/40 rounded-2xl p-4 flex flex-col items-center gap-3 shadow-2xl shadow-amber-500/20">
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-bold text-amber-500 tracking-wide">JOIN FAILED</span>
            </div>
            <div className="w-full text-center bg-white/5 rounded-xl p-3 flex flex-col gap-1.5">
              <span className="text-sm text-white/85 font-mono">{joinErrorInfo.title}</span>
              <span className="text-[10px] text-white/40 font-mono leading-relaxed">
                {joinErrorInfo.hint}
              </span>
            </div>
            <div className="w-full flex flex-col gap-2 mt-0.5">
              {joinErrorInfo.isAdRequired && onPlayAgain && arenaId && (
                <button
                  onClick={() => {
                    // Clear the overlay first so the player sees fresh state
                    showJoinErrorOverlayRef.current = false;
                    setShowJoinErrorOverlay(false);
                    setJoinErrorInfo(null);
                    // Re-open the ad gate for the same arena (same path as
                    // "Play Again" from the death screen).
                    onPlayAgain(arenaId);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition-colors cursor-pointer active:scale-[0.98]"
                >
                  <PlayCircle className="w-4 h-4" />Watch Ad to Continue
                </button>
              )}
              {onExit && (
                <button
                  onClick={() => {
                    showJoinErrorOverlayRef.current = false;
                    setShowJoinErrorOverlay(false);
                    setJoinErrorInfo(null);
                    onExit();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 hover:text-white text-sm font-mono transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />Back to Arenas
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
