// ============================================================================
// GameScreen.tsx — full-screen multiplayer match (1:1 flows with the web)
// ============================================================================
// Lifecycle: game-token → fleet route → WS AUTH → auto-JOIN → snapshots.
// Overlays match the web client exactly: connecting (+8s hint), join-error
// (with Watch-Ad), death modal, extract success, banned, taken-over,
// first-connect-unreachable, session-expired.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import {
  View,
  BackHandler,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Platform,
  Animated,
  useWindowDimensions,
  type HostInstance,
} from 'react-native';
import { Text } from '@/components/AppText';
import type { ViewStyle } from 'react-native';
import { SkiaPictureView } from '@shopify/react-native-skia';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as KeepAwake from 'expo-keep-awake';

import { createGameSocket, type GameSocket, type GameSocketState } from '@/lib/game/game-socket';
import { useGameLoop, type GameLoopInput } from '@/game/useGameLoop';
import { nowMs } from '@/lib/offline/now';
import { apiJson, apiFetch } from '@/lib/api';
import { useAuth } from '@/state/AuthProvider';
import { getSettings } from '@/lib/settings';
import { lockForMatch, unlockAfterMatch } from '@/lib/orientation';
import { haptic } from '@/lib/haptics';
import { unlockAudio, playSfx, setBoostActive } from '@/lib/audio';
import { chipShort } from '@/lib/format-chips';
import { getArenaById, ALL_ARENAS, JADE_CORRIDOR_TIER_ID } from '@/lib/game-config';
import type { LastMatchResult } from '@/components/panels/DashboardPanel';
import { createExtractionState, updateExtractionProgress, type ExtractionState } from '@/lib/offline/extraction';
import { resetMinimapZoom, setMinimapOriginInsets, type SkiaWorldRenderer } from '@/game/SkiaWorldRenderer';
import { useSkiaSurfaceWatchdog } from '@/game/skia-web-watchdog';
import {
  TouchRouter,
  actionButtonRects,
  installWebGameViewport,
  joystickRect,
  type JoystickHandle,
} from '@/lib/game/touch-input';
import { storage } from '@/lib/storage';
import { monoFamily } from '@/lib/fonts';
import {
  CircleDotIcon,
  ZapIcon,
  ShieldCheckIcon,
  SkullIcon,
  EyeIcon,
  UserPlusIcon,
  SwordsIcon,
  LogOutIcon,
  CoinsIcon,
  TrophyIcon,
} from '@/lib/icons';
import PublicDossierModal from '@/components/modals/PublicDossierModal';
import { theme, useThemeVersion, getThemeMode } from '@/components/ui';

export interface GameScreenProps {
  arenaId: string;
  useTicket?: boolean;
  /** Web handleExitGame(result?) parity (page.tsx:474-489): when the match
   *  ends (death/extract), every exit path hands the parent the finished
   *  match's LastMatchResult so the dashboard can show the 🏆/💀 "last match"
   *  banner + fire the toast. Mid-match exits (disconnect, banned, back
   *  button) pass undefined — no banner. */
  onExit: (result?: LastMatchResult) => void;
  onDeath?: () => void;
  /** Web parity: death-screen "Play Again" — closes the match and re-opens
   *  the ad gate for the same arena. */
  onPlayAgain?: () => void;
}

type OverlayKind =
  | null
  | 'connecting'
  | 'join-error'
  | 'first-connect-failed'
  | 'banned'
  | 'taken-over'
  | 'session-expired'
  | 'disconnected';

const CONNECT_HINT_AFTER_MS = 8000;

/** Boost is only SENT at score >= 1 (web OnlineSnakeGame.tsx:1189-1199
 *  canBoost = isBoosting && score >= BOOST_MIN_SCORE; web config.ts:233). */
const BOOST_MIN_SCORE = 1;

/** react-native-web honors touch-action via style; native ignores it. */
const WEB_TOUCH_NONE = (
  Platform.OS === 'web' ? { touchAction: 'none' } : {}
) as unknown as ViewStyle;

// U1: the web HUD is font-mono (Geist Mono via next/font) — same family here.
const MONO_FONT = 'GeistMono_400Regular';

/** No-op default for the router's blocked-rect list (stable identity). */
const EMPTY_BLOCKED: never[] = [];

// ─── Join-error formatter (byte-exact port of web OnlineSnakeGame.tsx:128-186) ─
// Maps server-side join-failure reason codes to user-friendly title + hint.
// Reasons come from /api/match/join (ad_required, insufficient_chips,
// no_tickets, ticket_invalid_arena) and game-server handleJoin (Arena is
// full, Failed to reach match service, Failed to join arena).
interface JoinErrorInfo {
  title: string;
  hint: string;
  isKnown: boolean;
  isAdRequired: boolean;
}

function formatJoinError(reason: string | null): JoinErrorInfo {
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

export function GameScreen({ arenaId, useTicket, onExit, onDeath, onPlayAgain }: GameScreenProps) {
  const { player, refresh } = useAuth();
  const insets = useSafeAreaInsets();
  // U8: web leaderboard is w-32 (128px) → sm:w-44 (176px) at ≥640px viewports.
  const { width: windowWidth } = useWindowDimensions();
  const settings = getSettings();
  // Light-mode parity (web globals.css html.light): the styles above are baked
  // dark at module scope, so light mode patches them per-key via lightStyles.
  // themeVersion subscribes the component to live theme flips.
  const themeVersion = useThemeVersion();
  const isLight = getThemeMode() === 'light';
  const S = useMemo(() => {
    if (!isLight) return styles;
    // PER-KEY merge — each light entry patches the dark entry ({...styles,
    // ...lightStyles} would REPLACE whole entries and drop the dark layout
    // props — the light patches are partial by design).
    const merged = { ...styles } as unknown as Record<string, Record<string, unknown>>;
    for (const [k, v] of Object.entries(lightStyles)) {
      merged[k] = { ...(merged[k] || {}), ...(v as Record<string, unknown>) };
    }
    return merged as unknown as typeof styles;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLight, themeVersion]);

  const socketRef = useRef<GameSocket | null>(null);
  const [state, setState] = useState<GameSocketState | null>(null);
  // ── Render-commit gate (perf): the socket emits on EVERY snapshot (~20Hz),
  // but the match view renders only the fields keyed below — the world itself
  // is drawn imperatively from socket.snapshot inside the rAF loop (zero
  // React). Snapshot-only emits skip the React commit entirely; score / kills
  // / leaderboard flow through the throttled pushHud / signature-gated board.
  const renderKeyRef = useRef('');
  const lastMatchEndRef = useRef<GameSocketState['matchEnd']>(null);
  const [overlay, setOverlay] = useState<OverlayKind>(null);
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const [connectStartedAt] = useState(() => Date.now());
  const [showHint, setShowHint] = useState(false);
  // Minimap zoom LEVEL (web hud.ts: 0=CLOSE, 1=WIDE, 2=FULL — default CLOSE;
  // resetMinimapZoom() re-anchors it on match start). The animated radius +
  // fading label live inside SkiaWorldRenderer (web hud.ts module-state parity).
  const [minimapZoomLevel, setMinimapZoomLevel] = useState(0);
  const [hud, setHud] = useState({ score: 0, kills: 0, chips: 0, rank: 0, alive: 0 });
  // HUD push throttle (perf): compare + at most one React commit per 150ms —
  // socket state messages were re-rendering the whole screen at snapshot rate.
  const hudMirrorRef = useRef({ score: 0, kills: 0, chips: 0, rank: 0, alive: 0 });
  const hudLastPushAtRef = useRef(0);
  const hudPendingRef = useRef<typeof hud | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushHud = useCallback((next: typeof hud) => {
    const prev = hudMirrorRef.current;
    if (
      next.score === prev.score &&
      next.kills === prev.kills &&
      next.chips === prev.chips &&
      next.rank === prev.rank &&
      next.alive === prev.alive
    ) {
      return; // unchanged — no render
    }
    const now = Date.now();
    const since = now - hudLastPushAtRef.current;
    if (since >= 150) {
      hudLastPushAtRef.current = now;
      hudMirrorRef.current = next;
      setHud(next);
      return;
    }
    hudPendingRef.current = next;
    if (!hudTimerRef.current) {
      hudTimerRef.current = setTimeout(() => {
        hudTimerRef.current = null;
        if (hudPendingRef.current) {
          hudLastPushAtRef.current = Date.now();
          hudMirrorRef.current = hudPendingRef.current;
          setHud(hudPendingRef.current);
          hudPendingRef.current = null;
        }
      }, 150 - since);
    }
  }, []);
  // In-match top-10 board (web OnlineSnakeGame renders one during matches)
  const [board, setBoard] = useState<Array<{ name: string; score: number; isSelf: boolean }>>([]);
  const [ended, setEnded] = useState<'death' | 'extract' | null>(null);
  // Dedicated ONE-TIME capture of the server's matchEnd payload (web parity —
  // OnlineSnakeGame.tsx:749-777 stores extractData/deathData once, and the
  // death/extract cards render FROM that captured state, never from a live
  // snapshot gate). The previous build rendered the card only when
  // `ended && state?.matchEnd`: any commit race or reconnect (onOpen resets
  // matchEndData → game-socket) left `ended` set with no card → blank/white
  // screen after extraction (user report + React #300 crash).
  const [matchEndData, setMatchEndData] = useState<GameSocketState['matchEnd']>(null);
  // Live extract-progress map mirror — the socket MUTATES this Map in place
  // (web parity), so the ref is always fresh without React commits. Read by
  // the rAF loop via getExtractProgressMap.
  const extractMapRef = useRef<Map<string, number> | undefined>(undefined);
  // Boost/Extract press feedback (web TouchControls active:scale-95 + hover
  // bg parity). Polled in onFrame — only setStates on press/release edges.
  const [boostPressed, setBoostPressed] = useState(false);
  const [extractPressed, setExtractPressed] = useState(false);
  const pressedMirrorRef = useRef({ boost: false, extract: false });
  const [eliminated, setEliminated] = useState<{
    killerName: string;
    isBot: boolean;
    killerTag: string | null;
  } | null>(null);
  // D10: Score/Chips leaderboard toggle (web OnlineSnakeGame.tsx:1707-1722)
  const [lbMode, setLbMode] = useState<'chips' | 'score'>('chips');
  // Board content signature — avoids a React commit for every duplicate
  // leaderboard message (perf).
  const boardSigRef = useRef('');
  // PHASE-2 I/O FIX: batched online high-score persistence (≤1 write/sec).
  const onlineHighScorePendingRef = useRef<{ value: number; at: number } | null>(null);
  const [displayHighScore, setDisplayHighScore] = useState(0);
  const [joinErrorInfo, setJoinErrorInfo] = useState<JoinErrorInfo | null>(null);
  // D3: extraction-failure notice (web toast.error parity)
  const [extractFailNotice, setExtractFailNotice] = useState<string | null>(null);
  // D10: death-card Profile / Friend / Rival actions (web 1797-1833)
  const [friendStatus, setFriendStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [rivalStatus, setRivalStatus] = useState<'idle' | 'adding' | 'added' | 'error'>('idle');
  const [dossierTag, setDossierTag] = useState<string | null>(null);

  const controlRef = useRef<GameLoopInput>({ angle: 0, boost: false, extractProgress: 0 });
  const tokenRef = useRef<{ token: string; expiresAt: number } | null>(null);
  // SECOND-AUDIT FIX #15: pre-emptive game-token refresh timer handle. Armed
  // inside the mount effect AFTER the token arrives (the old code read
  // tokenRef before the fetch resolved — dead code, long matches hit
  // AUTH_FAIL). Ref instead of local so the effect cleanup can clear it.
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // SECOND-AUDIT FIX #18: post-match wallet refresh handles (4s/10s after
  // match end) — cleared on unmount so leaving the death card early doesn't
  // fire redundant refresh() calls into a dead screen.
  const walletTimerRefs = useRef<ReturnType<typeof setTimeout>[]>([]);
  // ── D4: the ported web extraction state machine (src/lib/offline/ ──
  //    extraction.ts — byte-identical with the web's extraction.ts).
  const extractionRef = useRef<ExtractionState>(createExtractionState());
  // ── Touch router (web input.ts architecture port — src/lib/game/
  //    touch-input.ts): ONE responder owns steering, two-finger boost, the
  //    Boost/Extract buttons (rect hit-tests), the minimap zoom hit and the
  //    leaderboard toggle. Sibling Pressables can never steal the lock again
  //    (the "stopped when trying to boost" freeze). ──
  const windowSize = useRef({ width: 390, height: 844 }).current;
  const joystickRef = useRef<JoystickHandle | null>(null);
  // Desktop phone-frame: the game view can be OFFSET from the page origin
  // (web preview renders the app in a centered 430px column). Rects and
  // windowSize are view-local, touches/mouse report page/client coords —
  // hand the router the live view origin (measure() works on native AND on
  // RN-web, which attaches it to the host DOM node).
  const viewOriginRef = useRef({ x: 0, y: 0 });
  const gameRootRef = useRef<HostInstance | null>(null);
  const refreshViewOrigin = useCallback(() => {
    const node = gameRootRef.current;
    if (node && typeof node.measure === 'function') {
      node.measure((_x, _y, _w, _h, pageX, pageY) => {
        viewOriginRef.current = { x: pageX || 0, y: pageY || 0 };
      });
    }
  }, []);
  // Re-measure on viewport resizes (web only — native never resizes).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    refreshViewOrigin();
    window.addEventListener('resize', refreshViewOrigin);
    return () => window.removeEventListener('resize', refreshViewOrigin);
  }, [refreshViewOrigin]);
  const router = useMemo(
    () =>
      new TouchRouter({
        scheme: settings.controlScheme,
        windowSize,
        getViewOrigin: () => viewOriginRef.current,
        rects: {
          boost: null,
          extract: null,
          minimapZoom: null,
          minimapBlock: null,
          boardToggleChips: null,
          boardToggleScore: null,
          joystick: null,
          blocked: EMPTY_BLOCKED,
        },
        actions: {
          onUnlockAudio: unlockAudio,
          onMinimapZoomTap: () => {
            setMinimapZoomLevel((z) => (z + 1) % 3);
            haptic('tickOn');
          },
          onLeaderboardToggle: (mode) => {
            setLbMode(mode);
            haptic('tickOn');
          },
          onJoystickKnob: (x, y, active) => {
            joystickRef.current?.setKnob(x, y, active);
          },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  /** Latest snapshot score — gates BOOST sending at BOOST_MIN_SCORE (web
   *  OnlineSnakeGame.tsx:1189-1199). */
  const scoreRef = useRef(0);
  // Eat/kill sfx delta trackers (web OnlineSnakeGame.tsx:1180-1184)
  const lastScoreSfxRef = useRef(0);
  const lastKillsSfxRef = useRef(0);
  /** Real capped frame time for the extraction machine (web FIX E4). */
  const lastFrameMsRef = useRef(0);
  /** World renderer bridge for the D4 killer hint (set by OP_KILLED). */
  const killerHintRef = useRef<SkiaWorldRenderer | null>(null);
  /** Server-smoothed heading of our snake, updated by the render loop. */
  const playerAngleRef = useRef({ angle: 0, alive: false });
  /** True once the match ended — freezes the extraction machine. */
  const deadRef = useRef(false);
  /** D2: pending force-exit timer after a mid-match disconnect. */
  const discTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True while mounted — the socket's disconnect() emits status
   *  'disconnected' SYNCHRONOUSLY (game-socket.ts emit), which re-runs
   *  handleState after unmount; without this gate it would re-arm the 5s
   *  exit timer and kill a NEW match entered within 5s (orphan-timer fix). */
  const mountedRef = useRef(true);
  /** Sentinel auto-return timers (web autoReturnTimerRef parity): banned
   *  (5s) and SESSION_TAKEN_OVER (4s) — tracked + cancellable so they can't
   *  fire after unmount or fight a reconnect. */
  const bannedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const takenOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True once the socket reached 'connected' (web Audit U6 auto-return gate). */
  const wasConnectedRef = useRef(false);
  /** Killer name from OP_KILLED (matchEnd carries only killerTag). */
  const killerNameRef = useRef<string | null>(null);
  // D11: presentation timers (cancellable — exit still works during banner)
  const deathTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extractModalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extractFailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highScoreRef = useRef(0);
  const lbModeRef = useRef<'chips' | 'score'>('chips');
  lbModeRef.current = lbMode;
  const endedRef = useRef(false);
  // Stable-callback mirrors: the socket captures handleState exactly once,
  // so callbacks must be read through refs at event-fire time (same pattern
  // as the web's onExitRef / handleRespawnRef).
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onDeathRef = useRef(onDeath);
  onDeathRef.current = onDeath;
  // Finished-match result (built once at matchEnd capture) — every exit path
  // after the match ends hands this to the parent for the dashboard banner.
  const matchResultRef = useRef<LastMatchResult | undefined>(undefined);

  // BUG A-1 (chips display): online joins append a region suffix
  // ("tier-8:EU" — ArenaSelector.tsx:263-266). ALL_ARENAS.find missed the
  // suffix and silently fell back to ALL_ARENAS[0] = tier-1 (buyIn 10), so
  // the minimap CARRIED CHIPS box showed "10 Arena Entry + N stars" for every
  // regional join. getArenaById is suffix-tolerant — web parity
  // (OnlineSnakeGame.tsx:1436 uses getArenaById for exactly this reason).
  const arena = useMemo(
    () => getArenaById(arenaId) ?? ALL_ARENAS[0]!,
    [arenaId],
  );

  // ── Socket lifecycle ──────────────────────────────────────────────────────

  const clearDisconnectTimer = useCallback(() => {
    if (discTimerRef.current) {
      clearTimeout(discTimerRef.current);
      discTimerRef.current = null;
    }
  }, []);

  const handleState = useCallback(
    (s: GameSocketState) => {
      // ── Render-commit decision (perf): the socket emits on EVERY snapshot
      // (~20Hz), but the match view renders only the fields keyed below — the
      // world is drawn imperatively from socket.snapshot inside the rAF loop
      // (zero React). Snapshot-only emits skip the React COMMIT at the end of
      // this handler; every side-effect below still runs on every emit
      // (killer capture, extract-fail reset, match-end timers, HUD/board).
      //
      // Extract-progress broadcasts MUTATE the map in place + bump
      // extractProgressVersion (game-socket.ts) — the world reads it via
      // getExtractProgressMap() every frame, so NO React commit happens for
      // them. The old per-broadcast identity check committed at broadcast
      // rate AND recreated the whole rAF loop (useGameLoop dep) → render
      // storm around extraction → React #300 / white screen. ──
      const matchEndChanged = s.matchEnd !== lastMatchEndRef.current;
      let commitState: boolean;
      if (matchEndChanged) {
        renderKeyRef.current = ''; // structural change — re-arm the plain key
        commitState = true;
      } else {
        const key = `${s.status}|${s.joinedInGame ? 1 : 0}|${s.selfSnakeId ?? ''}|${s.serverMapHalf ?? 0}`;
        commitState = key !== renderKeyRef.current;
        renderKeyRef.current = key;
      }
      if (matchEndChanged) lastMatchEndRef.current = s.matchEnd;

      // D2 (web OnlineSnakeGame.tsx:802-805 + 838-842): a scheduled disconnect
      // auto-return is CANCELLED the moment the socket retries on its own
      // ('connecting') or reconnects ('connected'). The banned /
      // SESSION_TAKEN_OVER sentinel timers are cleared at the same points
      // (web clears its shared autoReturnTimerRef there too) so a sentinel
      // timer can never fight a live reconnect.
      if (s.status === 'connecting' || s.status === 'connected') {
        clearDisconnectTimer();
        if (bannedTimerRef.current) {
          clearTimeout(bannedTimerRef.current);
          bannedTimerRef.current = null;
        }
        if (takenOverTimerRef.current) {
          clearTimeout(takenOverTimerRef.current);
          takenOverTimerRef.current = null;
        }
      }
      if (s.status === 'connected') {
        wasConnectedRef.current = true;
      }

      // Map errors/overlays exactly like the web client
      if (s.firstConnectFailed) {
        setOverlay('first-connect-failed');
      } else if (s.error === 'banned') {
        setOverlay('banned');
        // Sentinel auto-return (web OnlineSnakeGame.tsx:644-656): one-shot 5s,
        // tracked in a ref (cleared on unmount + on connecting/connected) and
        // the ref is nulled before firing so the guard stays exact.
        if (mountedRef.current && !bannedTimerRef.current) {
          bannedTimerRef.current = setTimeout(() => {
            bannedTimerRef.current = null;
            onExitRef.current(matchResultRef.current);
          }, 5000);
        }
      } else if (s.error === 'SESSION_TAKEN_OVER') {
        setOverlay('taken-over');
        // Sentinel auto-return (web OnlineSnakeGame.tsx:709-718): one-shot 4s.
        if (mountedRef.current && !takenOverTimerRef.current) {
          takenOverTimerRef.current = setTimeout(() => {
            takenOverTimerRef.current = null;
            onExitRef.current(matchResultRef.current);
          }, 4000);
        }
      } else if (s.error === 'Session expired — please log in again') {
        setOverlay('session-expired');
      } else if (
        s.status === 'error' &&
        s.error &&
        s.error !== 'Game server unreachable'
      ) {
        // D13: friendly title/hint per machine code (web formatJoinError)
        setJoinErrorInfo(formatJoinError(s.error));
        setOverlay('join-error');
      } else if (s.status === 'connecting') {
        // WEB PARITY (OnlineSnakeGame.tsx:795-830): once the match has ended
        // (death banner / extract modal owns the screen), a reconnecting
        // socket must NEVER paint the full-screen connecting overlay — the
        // server disconnects spectating clients ~6s post-death and the
        // auto-reconnect used to blank the 5s ELIMINATED banner + spectate
        // (the user-visible "death screen comes fast / no spectate" report).
        if (!endedRef.current) setOverlay('connecting');
      } else if (s.status === 'connected' && !s.joinedInGame && !s.matchEnd) {
        if (!endedRef.current) setOverlay('connecting');
      } else if (s.status === 'connected' && s.joinedInGame) {
        setOverlay(null);
      } else if (
        s.status === 'disconnected' &&
        !s.matchEnd &&
        !endedRef.current &&
        wasConnectedRef.current
      ) {
        // D2: 5s force-exit, CANCELLED on connecting/connected (see above).
        // mountedRef gate: the cleanup's socket.disconnect() emits this status
        // synchronously AFTER unmount — never re-arm the timer then.
        setOverlay('disconnected');
        if (mountedRef.current && !discTimerRef.current) {
          discTimerRef.current = setTimeout(() => {
            discTimerRef.current = null;
            onExitRef.current(matchResultRef.current);
          }, 5000);
        }
      }

      // Killer name arrives with OP_KILLED (matchEnd carries only killerTag)
      if (s.killerName && !killerNameRef.current) {
        killerNameRef.current = s.killerName;
      }

      // D3 — Extract failed (web OnlineSnakeGame.tsx:781-792): reset the
      // local extraction state machine so the player can retry, and surface
      // the failure message. The web sends EXTRACT exactly once per completed
      // hold via the one-shot 'completed' guard — no re-arm resend loop.
      if (s.extractFailed && !endedRef.current) {
        const reason = s.extractFailed;
        const es = extractionRef.current;
        es.completed = false;
        es.active = false;
        es.progress = 0;
        es.resetPendingSince = undefined;
        controlRef.current.extractProgress = 0;
        setExtractFailNotice(
          reason === 'no_chips'
            ? 'No chips to extract! Collect star chips from eliminated players first.'
            : `Extraction failed: ${reason}`,
        );
        if (extractFailTimerRef.current) clearTimeout(extractFailTimerRef.current);
        extractFailTimerRef.current = setTimeout(() => setExtractFailNotice(null), 3800);
      }

      // Death/extract events — D11 (web OnlineSnakeGame.tsx:726-778 + the
      // showDeathScreen / showExtractScreen effects at 390-412): on death,
      // the 5s elimination banner plays FIRST (socket stays open, snapshots
      // keep rendering = spectate); only after 5s does the death modal show.
      // On extraction the modal appears after 800ms. Both timers are plain
      // timeouts — user actions (exit) work throughout the banner window.
      if (s.matchEnd && !endedRef.current) {
        endedRef.current = true;
        deadRef.current = true;
        // Death/extract owns the screen from here on — drop any leftover
        // overlay (e.g. a mid-reconnect 'connecting') so the 5s banner +
        // spectate render exactly like the web (overlay gate above).
        setOverlay(null);
        // Capture the payload ONCE (web extractData/deathData parity — see
        // the matchEndData state note). The ended card renders from THIS,
        // never from the live snapshot gate.
        setMatchEndData(s.matchEnd);
        // ── Last-match banner result (web handleExitGame(result?) intent,
        //    page.tsx:474-489 + MatchResult comment in lib/types.ts:86-104):
        //    build the dashboard banner payload once at match end so EVERY
        //    later exit path carries it. Field mapping:
        //    · chipsExtracted = carriedChips on extract (the web extract
        //      card's big "Chips Extracted" number, OnlineSnakeGame:1903-1908)
        //      / chipsLost on death ("chips taken out or lost").
        //    · xpGained = web server formula (match-result-processor.ts:281)
        //      floor((score*0.5 + kills*10) * arena.rewardMultiplier) —
        //      extract only, 0 on death.
        const m0 = s.matchEnd;
        matchResultRef.current = {
          outcome: m0.outcome === 'extract' ? 'extract' : 'eliminated',
          arenaName: arena?.name ?? arenaId,
          chipsExtracted: Math.round(m0.outcome === 'extract' ? (m0.carriedChips ?? 0) : (m0.chipsLost ?? 0)),
          kills: m0.kills,
          xpGained:
            m0.outcome === 'extract'
              ? Math.floor((m0.score * 0.5 + m0.kills * 10) * (arena?.rewardMultiplier ?? 1))
              : 0,
        };
        setBoostActive(false);
        // Stuck-hold guard (offline death-guard parity): a press can outlive
        // its visual disabled state mid-hold — clear every hold source so
        // boost/extract don't latch into the death screen.
        router.resetHolds();
        // D4: killer hint for the red-glow render (Task 2-a renderer API —
        // guarded so the call compiles/runs either way).
        const killerTarget = killerHintRef.current as (SkiaWorldRenderer & {
          setKillerHint?: (killerId: string | null, killerTag: string | null, killerName: string | null) => void;
        }) | null;
        if (killerTarget && typeof killerTarget.setKillerHint === 'function') {
          if (s.matchEnd.outcome === 'extract') {
            killerTarget.setKillerHint(null, null, null);
          } else {
            // Exact server killerId first (OP_KILLED), tag-shape + name fallback
            killerTarget.setKillerHint(
              s.killerId ?? null,
              s.matchEnd.killerTag ?? s.killerTag ?? null,
              killerNameRef.current,
            );
          }
        }
        if (s.matchEnd.outcome === 'extract') {
          haptic('cash');
          playSfx('cash');
          extractModalTimerRef.current = setTimeout(() => setEnded('extract'), 800);
        } else {
          haptic('death');
          playSfx('death');
          setEliminated({
            killerName: killerNameRef.current ?? s.matchEnd.reason ?? 'The arena',
            isBot: s.killerIsBot,
            killerTag: s.matchEnd.killerTag ?? s.killerTag ?? null,
          });
          deathTimerRef.current = setTimeout(() => setEnded('death'), 5000);
        }
        // Refresh auth after the game server commits the match result
        // (handles kept — cleared on unmount, see walletTimerRefs above)
        walletTimerRefs.current.push(setTimeout(() => void refresh(), 4000));
        walletTimerRefs.current.push(setTimeout(() => void refresh(), 10000));
        onDeathRef.current?.();
      }

      // Live extract-progress map mirror — always fresh (in-place mutation).
      extractMapRef.current = s.extractProgressMap;

      // HUD snapshot values (throttled + change-gated — perf). FROZEN after
      // match end: the socket stays open for spectate, and continued HUD/
      // board commits re-rendered the ended card tree at socket rate (web
      // renders its card once — the canvas spectates outside React).
      if (!endedRef.current && s.snapshot) {
        // Eat/kill sfx on deltas (web OnlineSnakeGame.tsx:1180-1184 — checked
        // every snapshot the same way the web checks every frame).
        if (s.snapshot.playerScore > lastScoreSfxRef.current) {
          playSfx('eat');
          lastScoreSfxRef.current = s.snapshot.playerScore;
        }
        if (s.snapshot.playerKills > lastKillsSfxRef.current) {
          playSfx('kill');
          lastKillsSfxRef.current = s.snapshot.playerKills;
        }
        scoreRef.current = s.snapshot.playerScore;
        pushHud({
          score: Math.floor(s.snapshot.playerScore),
          kills: s.snapshot.playerKills,
          chips: s.snapshot.playerCarriedChips,
          rank: s.leaderboard?.selfRankScore ?? 0,
          alive: s.leaderboard?.totalAlive ?? 0,
        });
        // Best Ever (web OnlineSnakeGame.tsx:1552-1560, per-arena high score)
        // PHASE-2 I/O FIX: batched — score rises on nearly every snapshot
        // during a food run, so the old code hit the AsyncStorage bridge up
        // to 20×/sec. The write now happens at most once per second (the
        // pending value is flushed on the snapshot cadence below).
        const hs = Math.floor(s.snapshot.playerScore);
        if (hs > highScoreRef.current) {
          highScoreRef.current = hs;
          if (!endedRef.current) {
            onlineHighScorePendingRef.current = { value: hs, at: nowMs() };
            setDisplayHighScore(hs);
          }
        }
        // PHASE-2: flush the batched online high-score write (≤1/sec).
        const pend = onlineHighScorePendingRef.current;
        if (pend !== null && nowMs() - pend.at >= 1000) {
          storage.setItem(`venom-high-score-online-${arenaId}`, String(pend.value));
          onlineHighScorePendingRef.current = null;
        }
      }
      // Live top-10 leaderboard — Score/Chips toggle (web OnlineSnakeGame.tsx:417-460).
      // Web parity: chips mode filters 0-chip bots (OnlineSnakeGame.tsx:436-437)
      // and EVERY real human is highlighted green (isPlayer = !e.isBot, :433).
      // FROZEN after match end (see the HUD block above).
      if (!endedRef.current && s.leaderboard) {
        const raw = lbModeRef.current === 'chips' ? s.leaderboard.chips : s.leaderboard.score;
        const list = lbModeRef.current === 'chips'
          ? raw.filter((e) => !e.isBot || e.chips > 0)
          : raw;
        if (list.length) {
          const next = list.slice(0, 10).map((e) => ({
            name: e.name,
            score: Math.floor(lbModeRef.current === 'chips' ? e.chips : e.score),
            isSelf: e.isSelf === true || e.isBot === false,
          }));
          // Signature-compare — skip the React commit for duplicate messages.
          let sig = `${lbModeRef.current}#${next.length}`;
          for (const e of next) sig += `|${e.name}:${e.score}:${e.isSelf ? 1 : 0}`;
          if (sig !== boardSigRef.current) {
            boardSigRef.current = sig;
            setBoard(next);
          }
        }
      }

      // Gated commit (decided at the top of this handler) — snapshot-only
      // emits never re-render the match view.
      if (commitState) setState(s);
    },
    [arenaId, clearDisconnectTimer, refresh],
  );

  const socket = useMemo(() => {
    if (!socketRef.current) {
      socketRef.current = createGameSocket(handleState);
    }
    return socketRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loop = useGameLoop({
    socket,
    arenaId,
    mapHalf: state?.serverMapHalf ?? 12000,
    selfSnakeId: state?.selfSnakeId ?? null,
    // The map mutates in place in the socket; the ref mirror is always
    // current — read per frame, NO effect dep (render-storm fix).
    getExtractProgressMap: () => extractMapRef.current,
    buyIn: arena.buyIn,
    minimapZoom: minimapZoomLevel,
    controlRef,
    getSteerViz: () => router.getSteerViz(),
    onFrame: (info) => {
      // D4: the extraction machine measures the SERVER-SMOOTHED heading
      // (web OnlineSnakeGame.tsx:1225-1232 measures gameState.player.angle),
      // never the raw touch angle.
      playerAngleRef.current.angle = info.playerAngle;
      playerAngleRef.current.alive = info.playerAlive;

      // ── Steering: router composite angle (web updateAngle order —
      //    keyboard > touch/lastTouchAngle or joystick > mouse hover) ──
      const angle = router.steerAngle();
      if (angle !== null) {
        controlRef.current.angle = angle;
      }

      // ── Boost: OR-merge of every independent source, then the web's score
      //    gate (OnlineSnakeGame.tsx:1189-1199 — canBoost = boosting &&
      //    score >= BOOST_MIN_SCORE). No source may clobber another.
      //    boostPulse() = FIX BOOST-PULSE: a quick tap that lands AND lifts
      //    between two frames still reaches this poll. ──
      const rawBoost =
        router.touchBoost() ||
        router.buttonBoost() ||
        router.mouseBoost() ||
        router.keyboardBoost() ||
        router.boostPulse();
      controlRef.current.boost = rawBoost && scoreRef.current >= BOOST_MIN_SCORE;

      // Boost/Extract press feedback — edge-detected state updates (web
      // TouchControls active:scale-95 parity). Zero setStates while idle.
      const bPressed = router.buttonBoost();
      const ePressed = router.extractHeld();
      const pm = pressedMirrorRef.current;
      if (pm.boost !== bPressed) {
        pm.boost = bPressed;
        setBoostPressed(bPressed);
      }
      if (pm.extract !== ePressed) {
        pm.extract = ePressed;
        setExtractPressed(ePressed);
      }

      // ── Extraction machine — folded into THIS rAF (was a second parallel
      //    RAF; the website runs everything in one loop). Real capped frame
      //    time (web FIX E4). EXTRACT sources: button hold OR E/right-mouse.
      //    The hold is gated on the RAW boost (web OnlineSnakeGame.tsx:1226
      //    `input.isExtracting() && !isBoosting` — isBoosting is the ungated
      //    OR-merge, NOT the score-gated canBoost), so boosting at score 0
      //    still blocks the ring exactly like the site. ──
      const nowFrame = Date.now();
      const frameElapsed = Math.min(Math.max(nowFrame - lastFrameMsRef.current, 0), 100);
      lastFrameMsRef.current = nowFrame;
      const pa = playerAngleRef.current;
      updateExtractionProgress(
        extractionRef.current,
        (router.extractHeld() || router.keyboardExtract()) && !rawBoost,
        deadRef.current,
        pa.alive ? pa.angle : controlRef.current.angle,
        frameElapsed,
        () => {
          socket.sendExtract();
        },
      );
      // Web sends progress only while the ring is active (OnlineSnakeGame.tsx:1199)
      controlRef.current.extractProgress = extractionRef.current.active
        ? extractionRef.current.progress
        : 0;
    },
    onInput: (input) => {
      // Continuous boost audio + haptics (edge-triggered)
      setBoostActive(input.boost);
    },
  });

  // World renderer bridge — handleState (defined before the loop) reads this
  // ref to drive the D4 killer hint.
  killerHintRef.current = loop.rendererRef.current;

  // ── Web build hardening: overscroll lock + DPR cap + desktop input layer ─
  // (web globals.css:855 overscroll, settings.ts:176 renderDpr cap, and the
  // InputHandler mouse/keyboard layer: hover steering, hold-mouse boost,
  // Space/Shift/B boost, WASD/arrow steering, E/right-mouse extract.)
  useEffect(() => {
    const removeViewport = installWebGameViewport();
    const detachInput = router.attachWebInput();
    return () => {
      removeViewport();
      detachInput();
    };
  }, [router]);

  // Desktop input ignores keys/mouse while a modal/overlay is open (web
  // parity — input handlers stay attached but the game gates them).
  // resetHolds when the gate CLOSES: a Boost/Extract hold that was mid-press
  // when an overlay appeared would otherwise latch forever (no release event
  // reaches the router once capture is off).
  useEffect(() => {
    const gated = overlay !== null || ended !== null;
    if (gated) router.resetHolds();
    router.setWebInputBlocked(gated);
    router.captureEnabled = !gated;
  }, [router, overlay, ended]);

  // Best Ever (web OnlineSnakeGame.tsx:988-989 — persisted per-arena high score)
  useEffect(() => {
    const v = parseInt(storage.getItem(`venom-high-score-online-${arenaId}`) || '0', 10);
    if (Number.isFinite(v) && v > 0) {
      highScoreRef.current = v;
      setDisplayHighScore(v);
    }
  }, [arenaId]);

  // Minimap panel origin insets (web hud.ts minimapOrigin() → getSafeInsets
  // parity — keeps the 120px panel + 44px zoom hit area in the notch-safe area)
  useEffect(() => {
    setMinimapOriginInsets(insets.left, insets.top);
  }, [insets.left, insets.top]);

  // ── Extract logic (D4): the ported web state machine (src/lib/offline/
  // extraction.ts — threshold 0.12 rad, 250ms reset debounce, one-shot
  // 'completed' guard) now runs INSIDE the main render loop — folded into
  // useGameLoop's onFrame above. The second parallel RAF is gone (web
  // parity: ONE rAF drives everything).

  // Connect once on mount
  useEffect(() => {
    let cancelled = false;
    // Fresh minimap zoom per match (web OnlineSnakeGame.tsx:982 —
    // resetMinimapZoom on match start)
    resetMinimapZoom();
    void (async () => {
      lockForMatch();
      try {
        const t = await apiJson<{ token: string; expiresAt: number }>('/api/auth/game-token');
        if (cancelled) return;
        tokenRef.current = t;
        socket.setTokenRefreshFn(async () => {
          try {
            const fresh = await apiJson<{ token: string; expiresAt: number }>(
              '/api/auth/game-token',
            );
            tokenRef.current = fresh;
            socket.updateToken(fresh.token, fresh.expiresAt);
            return fresh.token;
          } catch {
            return null;
          }
        });
        // Pre-emptive token refresh at expiresAt − 5min (long matches).
        // Armed here — after `t` actually arrived — not in the effect body.
        const lead = t.expiresAt - Date.now() - 5 * 60 * 1000;
        if (lead > 0) {
          refreshTimerRef.current = setTimeout(() => {
            void (async () => {
              try {
                const fresh = await apiJson<{ token: string; expiresAt: number }>(
                  '/api/auth/game-token',
                );
                tokenRef.current = fresh;
                socket.updateToken(fresh.token, fresh.expiresAt);
              } catch {
                /* reconnect path handles refresh */
              }
            })();
          }, lead);
        }
        await socket.connect(t.token, arenaId, { useTicket, expiresAt: t.expiresAt });
      } catch {
        setOverlayError('Could not get a game token — try again');
        setOverlay('join-error');
      }
    })();
    const hintTimer = setTimeout(() => setShowHint(true), CONNECT_HINT_AFTER_MS);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      clearTimeout(hintTimer);
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      for (const wt of walletTimerRefs.current) clearTimeout(wt);
      walletTimerRefs.current = [];
      // Orphan-timer fix — ORDER MATTERS: disconnect() synchronously emits
      // status 'disconnected' (game-socket.ts:907-912 emit()) which re-runs
      // handleState. mountedRef=false (above) stops it RE-ARMING the 5s exit
      // timer; the timer is cleared AFTER disconnect so nothing scheduled by
      // that final emit can survive the unmount and kill a re-entered match.
      socket.disconnect();
      clearDisconnectTimer();
      if (bannedTimerRef.current) clearTimeout(bannedTimerRef.current);
      if (takenOverTimerRef.current) clearTimeout(takenOverTimerRef.current);
      if (deathTimerRef.current) clearTimeout(deathTimerRef.current);
      if (extractModalTimerRef.current) clearTimeout(extractModalTimerRef.current);
      if (extractFailTimerRef.current) clearTimeout(extractFailTimerRef.current);
      // Stray-timer fix: the HUD throttle timer can fire setHud after unmount
      // (post-match update anomaly class — clear it like the rest).
      if (hudTimerRef.current) {
        clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
      setBoostActive(false);
      unlockAfterMatch();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // ── Touch steering lives entirely in the TouchRouter (src/lib/game/
  // touch-input.ts) attached to the ROOT game view below with
  // onStartShouldSetPanResponderCapture: () => true — no sibling can
  // steal the responder lock mid-drag (the boost-freeze fix), and the
  // Boost/Extract/minimap/leaderboard HUD is hit-tested BY RECT.

  // ── Android back button exits the arena (use-android-back parity) ─────────

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      socket.disconnect();
      setBoostActive(false);
      onExit(matchResultRef.current);
      return true;
    });
    return () => sub.remove();
  }, [socket, onExit]);

  // Keep the screen awake during the match
  KeepAwake.useKeepAwake();

  // ── Overlays ───────────────────────────────────────────────────────────────

  const connecting = state?.status === 'connecting' || overlay === 'connecting';
  const showConnectingOverlay =
    !ended && (overlay === 'connecting' || connecting) && !state?.joinedInGame;

  // ── Death / extract result screens (web death/extract modal parity) ──────

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const getDeathCauseText = () => {
    const m = state?.matchEnd;
    if (!m) return '';
    if (m.reason === 'boundary') return 'Hit the arena boundary';
    if (killerNameRef.current) return `Killed by ${killerNameRef.current}`;
    return 'Collision';
  };

  // D10: death-card Friend action (web OnlineSnakeGame.tsx:1604-1615)
  const handleAddFriend = async () => {
    const tag = eliminated?.killerTag;
    if (!tag) return;
    setFriendStatus('sending');
    try {
      const res = await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ userTag: tag }),
      });
      setFriendStatus(res.ok ? 'sent' : 'error');
    } catch {
      setFriendStatus('error');
    }
  };

  // D10: death-card Rival action (web OnlineSnakeGame.tsx:1617-1628)
  const handleAddRival = async () => {
    const tag = eliminated?.killerTag;
    const name = eliminated?.killerName;
    if (!tag || !name) return;
    setRivalStatus('adding');
    try {
      const res = await apiFetch('/api/rivals', {
        method: 'POST',
        body: JSON.stringify({ tag, name, action: 'add' }),
      });
      setRivalStatus(res.ok ? 'added' : 'error');
    } catch {
      setRivalStatus('error');
    }
  };

  // ── Death / extract result card — rendered as an OVERLAY above the
  // still-mounted match view (web parity: OnlineSnakeGame.tsx:1766-1957 —
  // the canvas keeps spectating behind the card, pointer-events-none
  // backdrop). Built from the CAPTURED matchEndData (never the live
  // snapshot gate — white-screen fix). ──
  const m = matchEndData;
  const endedCard =
    ended && m ? (
    (() => {
    const killerName = killerNameRef.current ?? eliminated?.killerName ?? '';
    const killerTag = eliminated?.killerTag ?? m.killerTag ?? null;
    const killerIsBot = m.killerIsBot ?? eliminated?.isBot ?? false;
    const isExtract = m.outcome === 'extract';
    const showKillerCard = !isExtract && !!killerName && killerName !== 'collision' && m.reason !== 'boundary';
    // Web OnlineSnakeGame.tsx:1766-1957 — a centered 300px card, NOT a
    // full-screen list. The backdrop does NOT dim (pointer-events-none
    // parent); the card scrolls internally when content is tall.
    const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');
    return (
      <View style={S.endedBackdrop} pointerEvents="box-none">
        <ScrollView
            style={S.endedCardScroll}
            contentContainerStyle={isExtract ? S.endedCardExtract : S.endedCardDeath}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
          >
            {/* Title (Skull/ShieldCheck 16px + 14px bold) */}
            <View style={S.endedTitleRow}>
              {isExtract ? (
                <ShieldCheckIcon size={16} color="#fbbf24" />
              ) : (
                <SkullIcon size={16} color="#ef4444" />
              )}
              <Text style={isExtract ? S.extractTitle : S.deathTitle}>
                {isExtract ? 'EXTRACTION SUCCESSFUL' : 'ELIMINATED'}
              </Text>
            </View>

            {isExtract ? (
              <>
                {/* Chips extracted — big gold number (web :1903-1908) */}
                <View style={S.extractChipsBox}>
                  <Text style={S.extractChipsLabel}>Chips Extracted</Text>
                  <Text style={S.extractChipsValue}>{fmt(m.carriedChips ?? 0)}c</Text>
                </View>
                {/* Commission hidden at 0 — "You Banked (no commission)" row */}
                {(m.commission ?? 0) > 0 ? (
                  <View style={S.extractCommissionBlock}>
                    <View style={S.extractRow}>
                      <Text style={S.extractRowLabel}>Commission (20%)</Text>
                      <Text style={S.extractRowRed}>-{fmt(m.commission ?? 0)}c</Text>
                    </View>
                    <View style={S.extractHairline} />
                    <View style={S.extractRow}>
                      <Text style={S.extractRowLabel}>You Banked</Text>
                      <Text style={S.extractRowGreen}>+{fmt(m.bankedAmount ?? 0)}c</Text>
                    </View>
                  </View>
                ) : (
                  <View style={S.extractNoCommissionRow}>
                    <Text style={S.extractNoCommissionLabel}>You Banked (no commission)</Text>
                    <Text style={S.extractRowGreen}>+{fmt(m.bankedAmount ?? 0)}c</Text>
                  </View>
                )}
                {/* 3-col stats (Score/Kills/Time) */}
                <View style={S.statsGrid3}>
                  <View style={S.statCell3}>
                    <Text style={S.statLabel9}>Score</Text>
                    <Text style={S.statValue14}>{fmt(m.score)}</Text>
                  </View>
                  <View style={S.statCell3}>
                    <Text style={S.statLabel9}>Kills</Text>
                    <Text style={S.statValue14}>{m.kills}</Text>
                  </View>
                  <View style={S.statCell3}>
                    <Text style={S.statLabel9}>Time</Text>
                    <Text style={S.statValue14}>{formatDuration(m.durationSeconds ?? 0)}</Text>
                  </View>
                </View>
              </>
            ) : (
              <>
                {showKillerCard ? (
                  <View style={S.killerCard}>
                    <Text style={S.killerLabel}>Killed by</Text>
                    <View style={S.killerRow}>
                      <View style={S.killerAvatar}>
                        <Text style={{ fontSize: 18, lineHeight: 28 }}>{killerIsBot ? '🤖' : '🐍'}</Text>
                      </View>
                      <View style={S.killerMeta}>
                        <Text style={S.killerNameText} numberOfLines={1}>{killerName}</Text>
                        {killerTag ? <Text style={S.killerTag}>{killerTag}</Text> : null}
                      </View>
                    </View>
                    {/* Action buttons (only for real players) — web 1797-1833 */}
                    {!killerIsBot && killerTag ? (
                      <View style={S.killerActions}>
                        <Pressable style={S.killerBtn} onPress={() => setDossierTag(killerTag)}>
                          <EyeIcon size={12} color="rgba(255,255,255,0.7)" />
                          <Text style={S.killerBtnText}>Profile</Text>
                        </Pressable>
                        <Pressable
                          style={[
                            S.killerBtn,
                            friendStatus === 'sent' ? S.killerBtnSent : null,
                            friendStatus === 'error' ? S.killerBtnError : null,
                          ]}
                          disabled={friendStatus === 'sending' || friendStatus === 'sent'}
                          onPress={() => void handleAddFriend()}
                        >
                          <UserPlusIcon size={12} color={friendStatus === 'sent' ? '#4ade80' : friendStatus === 'error' ? '#f87171' : 'rgba(255,255,255,0.7)'} />
                          <Text
                            style={[
                              S.killerBtnText,
                              friendStatus === 'sent' ? { color: '#4ade80' } : null,
                              friendStatus === 'error' ? { color: '#f87171' } : null,
                            ]}
                          >
                            {friendStatus === 'sent' ? 'Sent' : friendStatus === 'sending' ? '...' : 'Friend'}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={[
                            S.killerBtn,
                            rivalStatus === 'added' ? S.killerBtnRival : null,
                            rivalStatus === 'error' ? S.killerBtnError : null,
                          ]}
                          disabled={rivalStatus === 'adding' || rivalStatus === 'added'}
                          onPress={() => void handleAddRival()}
                        >
                          <SwordsIcon size={12} color={rivalStatus === 'added' || rivalStatus === 'error' ? '#f87171' : 'rgba(255,255,255,0.7)'} />
                          <Text
                            style={[
                              S.killerBtnText,
                              rivalStatus === 'added' || rivalStatus === 'error' ? { color: '#f87171' } : null,
                            ]}
                          >
                            {rivalStatus === 'added' ? 'Rival' : rivalStatus === 'adding' ? '...' : 'Rival'}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View style={S.causeCard}>
                    <Text style={S.causeText}>{getDeathCauseText()}</Text>
                  </View>
                )}
                {/* 2-col stats (web :1835-1858) — Chips Lost in red-400 */}
                <View style={S.statsGrid2}>
                  <View style={S.statCell2}>
                    <Text style={S.statLabel10}>Score</Text>
                    <Text style={S.statValue14}>{fmt(m.score)}</Text>
                  </View>
                  <View style={S.statCell2}>
                    <Text style={S.statLabel10}>Kills</Text>
                    <Text style={S.statValue14}>{m.kills}</Text>
                  </View>
                  <View style={S.statCell2}>
                    <Text style={S.statLabel10}>Chips Lost</Text>
                    <Text style={[S.statValue14, S.statValueRed]}>{fmt(m.chipsLost ?? 0)}c</Text>
                  </View>
                  <View style={S.statCell2}>
                    <Text style={S.statLabel10}>Survived</Text>
                    <Text style={S.statValue14}>{formatDuration(m.durationSeconds ?? 0)}</Text>
                  </View>
                </View>
              </>
            )}

            {/* Actions (web 1861-1877 + 1938-1954): sentence-case buttons */}
            <View style={S.endedActions}>
              {onPlayAgain ? (
                <Pressable
                  style={({ pressed }) => [
                    S.playAgainBtn,
                    isExtract ? S.playAgainAmber : S.playAgainRed,
                    pressed && S.pressedScale,
                  ]}
                  onPress={() => {
                    haptic('tickOn');
                    playSfx('click');
                    onPlayAgain();
                  }}
                >
                  <Text style={S.playAgainText}>Play Again</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={({ pressed }) => [S.exitBtn, pressed && S.pressedScale]}
                onPress={() => onExit(matchResultRef.current)}
              >
                <LogOutIcon size={14} color={isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.6)'} />
                <Text style={S.exitBtnText}>{isExtract ? 'Back to Arenas' : 'Exit to Arena'}</Text>
              </Pressable>
            </View>
          </ScrollView>
      </View>
    );
    })()
    ) : null;

  // ── Match view ─────────────────────────────────────────────────────────────

  // Router rects (page coordinates — the root view is fullscreen at 0,0).
  // Recomputed every render; the TouchRouter reads them at EVENT time.
  const btnRects = actionButtonRects(windowSize.height, insets);
  router.config.scheme = settings.controlScheme;
  router.captureEnabled = !ended && overlay === null;
  router.config.rects.boost = btnRects.boost;
  router.config.rects.extract = btnRects.extract;
  // Minimap zoom hit — web hud.ts handleMinimapClick geometry: the 18px
  // visual button sits at the panel's bottom-right corner (center mx+108,
  // my+108); the hit area is a 44px circle around that center. A 44px square
  // rect on the same center is the native hit-test.
  // Web hud.ts:59-78 — the 44px tap circle is centered ON the 18px button
  // at (mx+108, my+108) from the panel origin (mx = 12+inset), i.e.
  // inset+120 — not inset+108 (which drops the 12px MAP_PAD).
  router.config.rects.minimapZoom = { x: insets.left + 98, y: insets.top + 98, w: 44, h: 44 };
  router.config.rects.minimapBlock = { x: insets.left + 12, y: insets.top + 12, w: 120, h: 120 };
  router.config.rects.joystick =
    settings.controlScheme === 'joystick'
      ? joystickRect(settings.joystickSide, windowSize.width, windowSize.height, insets)
      : null;
  // Web renders the board immediately with empty states ("Waiting..." /
  // "No chip holders yet") — no board.length gate (A-3 parity fix).
  // ── LEADERBOARD TOGGLE FIX (2026-12-02) ────────────────────────────────
  // The board VISUAL is pinned at top: insets.top + 12 (was hardcoded 12 —
  // under the Android edge-to-edge status bar the visible Chips/Score row
  // sat ~24-59px ABOVE the tap rects, so taps landed in the blocked band
  // and the toggle never switched). Rects are now derived from the SAME
  // geometry the JSX renders (boardWrap top + the measured toggle row
  // band) and split the row into two equal tap halves, so taps hit what
  // you see on every device / width.
  const boardVisible = !ended && !eliminated;
  // ── LEADERBOARD BLOCK FIX (2026-12-03, owner field report) ──────────────
  // The old 312px-tall `blocked` rect swallowed EVERY touch over the board's
  // zone: no steering, no two-finger boost, no joystick grab. In LANDSCAPE
  // (window ~852×393) that rect covered the right ~176px of the screen from
  // y≈48 down to y≈360 — the bottom-RIGHT joystick rect (y≈209-289) sat FULLY
  // inside it ("right side joystick does not work at all") and every boost
  // tap on the right half died ("boost only works on the left side"). Owner
  // spec: boost must work on the ENTIRE screen except the minimap and the
  // Boost/Extract buttons. The board body is now touch-transparent; the
  // Score/Chips toggle halves keep their own dedicated rects (checked FIRST
  // in the router, before boost classification), so the toggle still works.
  const boardW = windowWidth >= 640 ? 176 : 128;
  const boardX = windowSize.width - 12 - boardW;
  // Toggle row band (from S.bestEver 31.25 + marginBottom 6 + board
  // padding 6 below boardWrap top → row top ≈ +55; row height ≈ 17.5):
  // a generous 30px-tall band centered on it, split into left/right halves.
  const toggleRectY = insets.top + 50;
  router.config.rects.boardToggleChips = boardVisible
    ? { x: boardX + 2, y: toggleRectY, w: boardW / 2 - 4, h: 32 }
    : null;
  router.config.rects.boardToggleScore = boardVisible
    ? { x: boardX + boardW / 2, y: toggleRectY, w: boardW / 2 - 2, h: 32 }
    : null;
  // LEADERBOARD BLOCK FIX: the board body no longer swallows touches.
  // Owner spec 2026-12-03: second-finger boost must work on the ENTIRE screen
  // except the minimap and the Boost/Extract buttons — "it does not work on
  // entire screen only works on left side … does not work in landscape mode,
  // joystick mode and even classic mode". The old blocked rect also covered
  // the bottom-right joystick rect in landscape (right joystick dead).
  // The toggle halves above still fire the Score/Chips switch.
  router.config.rects.blocked = EMPTY_BLOCKED;

  // Connection pill (web OnlineSnakeGame.tsx:1680-1693): LIVE green under the
  // minimap top-left, raw status red otherwise; hidden during the elim banner.
  const connected = state?.status === 'connected';
  const connLabel = connected ? 'LIVE' : (state?.status ?? 'OFFLINE').toUpperCase();
  const showConnPill = !(eliminated && !ended);

  // WEB PREVIEW self-healing: remount the Skia surface when the browser drops
  // the WebGL context (no-op on native).
  const skiaRemountKey = useSkiaSurfaceWatchdog({
    surfaceRef: loop.surfaceRef as MutableRefObject<unknown>,
    enabled: true,
  });

  return (
    <View
      ref={gameRootRef}
      style={[S.fill, WEB_TOUCH_NONE]}
      onLayout={(e) => {
        windowSize.width = e.nativeEvent.layout.width;
        windowSize.height = e.nativeEvent.layout.height;
        refreshViewOrigin();
      }}
      {...router.panHandlers()}
    >
      {/* GPU world — imperative <SkiaPictureView>: the render loop swaps
          pictures with ZERO React re-renders (web parity: one rAF, no state).
          Web-only: the key remounts the surface when the browser drops the
          WebGL context (software-GL / background tabs) — self-heals in ~1s. */}
      <SkiaPictureView
        key={`world-${skiaRemountKey}`}
        ref={loop.surfaceRef}
        style={StyleSheet.absoluteFill}
        onLayout={(e) => loop.setSize(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
      />

      {/* Connection status pill — top-left (web OnlineSnakeGame.tsx:1680-1693:
          Wifi/WifiOff icon + 10px mono label, px-2.5 py-1 rounded-lg bg-black/50) */}
      {showConnPill ? (
        <View style={[S.connPill, { left: 64, top: 12 }]} pointerEvents="none">
          {connected ? (
            <WifiIcon size={12} color="#4ade80" />
          ) : (
            <WifiOffIcon size={12} color="#f87171" />
          )}
          <Text style={[S.connText, { color: connected ? '#4ade80' : (isLight ? 'rgb(185,28,28)' : '#f87171') }]}>
            {connLabel}
          </Text>
        </View>
      ) : null}

      {/* PRACTICE pill (practice arenas only) */}
      {arena.isPractice ? (
        <View style={[S.practicePill, { top: insets.top + 8 }]} pointerEvents="none">
          <Text style={S.practicePillText}>PRACTICE</Text>
        </View>
      ) : null}

      {/* Boost / Extract — VISUAL HUD only (web TouchControls.tsx:197-253,
          283-295: 52px rounded squares stacked vertically bottom-LEFT, Boost
          orange above Extract amber; lucide Zap / CircleDot icons at w-4 h-4
          = 16px — U9 replaces the old emoji glyphs). Every touch on them is
          hit-tested by the TouchRouter with press-and-hold per identifier. */}
      <View
        style={[S.actionButtons, { left: 12 + insets.left, bottom: 32 + insets.bottom }]}
        pointerEvents="none"
      >
        <View
          style={[
            S.boostBtn,
            (ended || eliminated) ? S.actionBtnDead : null,
            boostPressed && !(ended || eliminated) ? S.boostBtnPressed : null,
          ]}
        >
          <ZapIcon size={16} color={(ended || eliminated) ? (isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.2)') : (isLight ? 'rgb(180,83,9)' : '#fb923c')} />
          <Text style={[S.boostBtnText, (ended || eliminated) ? { color: isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.2)' } : null]}>Boost</Text>
        </View>
        <View
          style={[
            S.extractBtn,
            (ended || eliminated) ? S.actionBtnDead : null,
            extractPressed && !(ended || eliminated) ? S.extractBtnPressed : null,
          ]}
        >
          <CircleDotIcon size={16} color={(ended || eliminated) ? (isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.2)') : (isLight ? 'rgb(180,83,9)' : '#fbbf24')} />
          <Text style={[S.extractBtnText, (ended || eliminated) ? { color: isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.2)' } : null]}>Extract</Text>
        </View>
      </View>

      {/* Virtual joystick visual (joystick mode) — the TouchRouter drives it */}
      {settings.controlScheme === 'joystick' ? (
        <JoystickSide ref={joystickRef} side={settings.joystickSide} insets={insets} />
      ) : null}

      {/* Score box bottom-center (web hud.ts:212-225) — web parity: renderHUD
          returns when state.player is null, so the Score pill VANISHES at
          death (w-modal reference screenshot: only Boost/Extract remain). */}
      {!(eliminated || ended) ? (
      <View
        style={[S.scoreBox, { bottom: 12 + Math.max(insets.bottom, 28) }]}
        pointerEvents="none"
      >
        <View style={S.scoreBoxInner}>
          <Text style={S.scoreBoxText}>Score {hud.score.toLocaleString()}</Text>
        </View>
      </View>
      ) : null}

      {/* Kills box bottom-right (web hud.ts:229-242 — the box spans
          ch-krBottom-34…ch-krBottom-6, i.e. its BOTTOM edge sits 18px above
          the 12px inset line → bottom = 18 + max(inset, 28). U8 raise +6.
          Web parity: hidden at death (renderHUD player-null gate). */}
      {!(eliminated || ended) ? (
      <View
        style={[S.killsBox, { right: 12 + insets.right, bottom: 18 + Math.max(insets.bottom, 28) }]}
        pointerEvents="none"
      >
        <Text style={S.killsBoxLabel}>Kills</Text>
        <Text style={S.killsBoxValue}>{hud.kills}</Text>
      </View>
      ) : null}
      {/* Best Ever + top-10 leaderboard with Score/Chips toggle (web parity,
          OnlineSnakeGame.tsx:1700-1742) — hidden during the elimination banner.
          Fully non-interactive: the TouchRouter hit-tests the toggle halves by
          rect and CONSUMES touches over the board body (web
          pointer-events-auto parity — no accidental two-finger boost here). */}
      {boardVisible ? (
        <View
          style={[
            S.boardWrap,
            // TOGGLE FIX: same insets.top offset the tap rects use — keeps
            // the board below the edge-to-edge status bar AND aligned with
            // the hit rects (OfflineGameScreen.tsx parity).
            { top: insets.top + 12, width: windowWidth >= 640 ? 176 : 128 },
          ]}
          pointerEvents="none"
        >
          <View style={S.bestEver}>
            <Text style={S.bestEverLabel}>Best Ever</Text>
            <Text style={S.bestEverValue}>
              {displayHighScore.toLocaleString('en-US')}{' '}
              <Text style={S.bestEverUnit}>score</Text>
            </Text>
          </View>
          <View style={S.board}>
            {/* Toggle: Score / Chips (web OnlineSnakeGame.tsx:1707-1722) —
                taps land on the TouchRouter's boardToggle* rects */}
            <View style={S.boardToggle}>
              <View style={[S.boardToggleBtn, lbMode === 'chips' ? S.boardToggleChipsOn : null]}>
                <CoinsIcon size={10} color={lbMode === 'chips' ? (isLight ? 'rgb(180,83,9)' : '#fbbf24') : (isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.4)')} />
                <Text style={[S.boardToggleText, lbMode === 'chips' ? { color: isLight ? 'rgb(180,83,9)' : '#fbbf24', fontWeight: '700' } : null]}>
                  Chips
                </Text>
              </View>
              <Text style={S.boardToggleSep}>|</Text>
              <View style={[S.boardToggleBtn, lbMode === 'score' ? S.boardToggleScoreOn : null]}>
                <TrophyIcon size={10} color={lbMode === 'score' ? (isLight ? 'rgb(15,23,42)' : '#ffffff') : (isLight ? 'rgb(51,68,85)' : 'rgba(255,255,255,0.4)')} />
                <Text style={[S.boardToggleText, lbMode === 'score' ? { color: isLight ? 'rgb(15,23,42)' : '#ffffff', fontWeight: '700' } : null]}>
                  Score
                </Text>
              </View>
            </View>
            {board.length === 0 ? (
              <Text style={S.boardEmpty}>
                {lbMode === 'chips' ? 'No chip holders yet' : 'Waiting...'}
              </Text>
            ) : null}
            {board.map((entry, i) => (
              <View key={`${entry.name}-${i}`} style={[S.boardRow, entry.isSelf && S.boardRowSelf]}>
                <Text style={[S.boardName, entry.isSelf && S.boardNameSelf]} numberOfLines={1}>
                  {i + 1}. {i === 0 && (board.length < 2 || entry.score > board[1]!.score) ? '👑' : ''}
                  {entry.name}
                </Text>
                <Text style={lbMode === 'chips' ? S.boardScoreChips : S.boardScore}>
                  {entry.score}{lbMode === 'chips' ? 'c' : ''}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Extraction failed notice (web toast.error parity — D3). Web renders
          a sonner toast at the BOTTOM (default position), popover bg/border. */}
      {extractFailNotice && !ended ? (
        <View
          style={[S.extractFailBanner, { bottom: Math.max(insets.bottom, 28) + 96 }]}
          pointerEvents="none"
        >
          <Text style={S.extractFailText}>{extractFailNotice}</Text>
        </View>
      ) : null}

      {/* Connecting overlay */}
      {showConnectingOverlay ? (
        // Web canvas connecting screen (OnlineSnakeGame.tsx:1058-1086):
        // solid #0a0a0f canvas, 'Connecting to server...' bold 18px white,
        // 'Joining arena' 14px white/25, a slow green arc spinner (r12,
        // 270°, one turn per ~5s) and an amber 12px hint after 8s.
        <View style={S.connectOverlay}>
          <Text style={S.connectTitle}>Connecting to server...</Text>
          <Text style={S.connectSub}>Joining arena</Text>
          <View style={S.connectSpinnerWrap}>
            <RotatingArc />
          </View>
          {showHint ? (
            <Text style={S.connectHint}>Taking longer than usual…</Text>
          ) : null}
        </View>
      ) : null}

      {/* First-connect failed — web copy parity (OnlineSnakeGame.tsx:1967-2003):
          red-titled "CONNECTION FAILED" card + body box + Retry / Back to Lobby */}
      {overlay === 'first-connect-failed' ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={[S.overlayTitle, { color: '#ef4444' }]}>CONNECTION FAILED</Text>
          <Text style={S.overlayHint}>Game server unreachable.</Text>
          <Text style={S.overlayHint}>
            The server may be restarting or down for maintenance. Please retry in a moment.
          </Text>
          <Pressable
            style={S.primaryBtn}
            onPress={() => {
              setOverlay(null);
              void (async () => {
                const t = await apiJson<{ token: string; expiresAt: number }>(
                  '/api/auth/game-token',
                ).catch(() => null);
                if (t) socket.connect(t.token, arenaId, { useTicket, expiresAt: t.expiresAt });
              })();
            }}
          >
            <Text style={S.primaryBtnText}>RETRY</Text>
          </Pressable>
          <Pressable style={S.secondaryBtn} onPress={() => onExit()}>
            <Text style={S.secondaryBtnText}>BACK TO LOBBY</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Join error (insufficient_chips / ad_required / arena full …) —
          D13: friendly title + hint per machine code (web formatJoinError).
          Web parity (OnlineSnakeGame.tsx join-error overlay ~2072-2135):
          amber-titled "JOIN FAILED" header, then the friendly title/hint in
          a body box; ad_required → primary "Watch Ad to Continue" calls
          onPlayAgain which re-opens the ad gate for the same arena. */}
      {overlay === 'join-error' ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={[S.overlayTitle, { color: '#f59e0b' }]}>JOIN FAILED</Text>
          <Text style={S.overlayHint}>{joinErrorInfo?.title ?? 'Cannot join this arena'}</Text>
          {joinErrorInfo ? (
            <Text style={S.overlayHint}>{joinErrorInfo.hint}</Text>
          ) : null}
          {!joinErrorInfo ? <Text style={S.overlayError}>{overlayError}</Text> : null}
          {(overlayError === 'ad_required' || joinErrorInfo?.isAdRequired) && onPlayAgain ? (
            <Pressable
              style={S.primaryBtn}
              onPress={() => {
                setOverlay(null);
                onPlayAgain();
              }}
            >
              <Text style={S.primaryBtnText}>WATCH AD TO CONTINUE</Text>
            </Pressable>
          ) : null}
          <Pressable style={S.secondaryBtn} onPress={() => onExit()}>
            <Text style={S.secondaryBtnText}>BACK TO ARENAS</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Banned */}
      {overlay === 'banned' ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={[S.overlayTitle, { color: theme.danger }]}>ACCOUNT BANNED</Text>
          <Text style={S.overlayHint}>
            Your account has been banned. Returning to the lobby…
          </Text>
        </View>
      ) : null}

      {/* Taken over */}
      {overlay === 'taken-over' ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={S.overlayTitle}>SESSION TAKEN OVER</Text>
          <Text style={S.overlayHint}>
            This account just joined from another device. Returning to the lobby…
          </Text>
        </View>
      ) : null}

      {/* Session expired */}
      {overlay === 'session-expired' ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={S.overlayTitle}>SESSION EXPIRED</Text>
          <Text style={S.overlayHint}>Please log in again to continue playing.</Text>
          <Pressable style={S.primaryBtn} onPress={() => onExit()}>
            <Text style={S.primaryBtnText}>Back to Lobby</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Disconnected mid-match (auto-return) */}
      {overlay === 'disconnected' && !ended ? (
        <View style={[S.overlay, S.overlayDark]}>
          <Text style={S.overlayTitle}>DISCONNECTED</Text>
          <Text style={S.overlayHint}>Connection lost. Returning to the lobby…</Text>
        </View>
      ) : null}

      {/* Eliminated banner — 5s spectate window before the death modal (D11).
          Web renderer.ts:184-229 drawEliminatedBanner port: full-screen pulsing
          red wash (alpha 0.15 * pulse), 56px dark top bar rgba(5,8,17,0.88),
          3px red accent line, 'ELIMINATED' bold 20px sans-serif red with a
          0.6-red glow, all fading in over 200ms. */}
      {eliminated && !ended ? <EliminatedBanner /> : null}

      {/* Death / extract card — OVERLAY above the live world (web parity:
          the canvas spectates behind the card; pointer-events box-none
          backdrop lets the world keep rendering). PublicDossierModal is the
          native equivalent of the web card's Profile action. */}
      {endedCard}
      <PublicDossierModal
        visible={dossierTag !== null}
        userTag={dossierTag}
        onClose={() => setDossierTag(null)}
      />
    </View>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────


// ── Connection pill icons (web OnlineSnakeGame.tsx:1684-1688 — lucide
//    Wifi / WifiOff, w-3 h-3, strokeWidth 2; same geometry icons.tsx wraps). ──
function WifiIcon({ size = 12, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 20h.01" />
      <Path d="M2 8.82a15 15 0 0 1 20 0" />
      <Path d="M5 12.859a10 10 0 0 1 14 0" />
      <Path d="M8.5 16.429a5 5 0 0 1 7 0" />
    </Svg>
  );
}

function WifiOffIcon({ size = 12, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 20h.01" />
      <Path d="M8.5 16.429a5 5 0 0 1 7 0" />
      <Path d="M5 12.859a10 10 0 0 1 14 0" />
      <Path d="M2 8.82a15 15 0 0 1 20 0" />
      <Path d="m2 2 20 20" />
    </Svg>
  );
}

// ─── Virtual joystick — VISUAL ONLY (web TouchControls.tsx:130-173 parity) ───
// Fixed 80px base (radius 40), 32px knob (radius 16). ALL touch handling is
// done by the TouchRouter (joystick rect hit-test, 40px clamp, 6px dead zone,
// angle set ON START); this component only renders the knob via an imperative
// handle — no second responder, zero parent re-renders.
// Knob colors (web): idle white, active cyan #22d3ee with a cyan glow; base
// ring border rgba(255,255,255,0.18).

const JOYSTICK_KNOB_ACTIVE_BG = '#22d3ee';

// U10: the web base is a radial gradient — rgba(0,0,0,0.35) core 60% →
// rgba(0,0,0,0.55) edge — and the idle knob a white 0.85 → rgb(200,200,200)
// 0.7 radial; active adds a 24px cyan glow ring. Approximated exactly with
// react-native-svg RadialGradients (sizes/positions unchanged: 80px base,
// 32px knob, left 72 / bottom 32+inset, right side bottom 80+inset).

function JoystickBaseGradient() {
  return (
    <Svg width={80} height={80} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id="nmJoyBase" cx="50%" cy="50%" r="50%">
          <Stop offset="0.6" stopColor="rgba(0,0,0,0.35)" />
          <Stop offset="1" stopColor="rgba(0,0,0,0.55)" />
        </RadialGradient>
      </Defs>
      <Circle cx={40} cy={40} r={40} fill="url(#nmJoyBase)" />
    </Svg>
  );
}

function JoystickKnobGradient() {
  return (
    <Svg width={32} height={32} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id="nmJoyKnob" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="rgba(255,255,255,0.85)" />
          <Stop offset="1" stopColor="rgba(200,200,200,0.7)" />
        </RadialGradient>
      </Defs>
      <Circle cx={16} cy={16} r={16} fill="url(#nmJoyKnob)" />
    </Svg>
  );
}

// Web TouchControls.tsx:155-157 — active knob is a radial #22d3ee → #0891b2.
function JoystickKnobGradientActive() {
  return (
    <Svg width={32} height={32} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id="nmJoyKnobActive" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#22d3ee" />
          <Stop offset="1" stopColor="#0891b2" />
        </RadialGradient>
      </Defs>
      <Circle cx={16} cy={16} r={16} fill="url(#nmJoyKnobActive)" />
    </Svg>
  );
}

const JoystickSide = React.forwardRef<JoystickHandle, {
  side: 'left' | 'right';
  insets: { left: number; right: number; bottom: number };
}>(function JoystickSide({ side, insets }, ref) {
  // Web TouchControls.tsx:158 — the knob returns to center with a 0.12s
  // ease-out CSS transition on release; drag movement is instant.
  const knobAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const [active, setActive] = useState(false);
  const retAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  React.useImperativeHandle(
    ref,
    () => ({
      setKnob: (x: number, y: number, a: boolean) => {
        if (retAnimRef.current) {
          retAnimRef.current.stop();
          retAnimRef.current = null;
        }
        if (a) {
          knobAnim.setValue({ x, y });
          setActive(true);
        } else {
          setActive(false);
          const ret = Animated.timing(knobAnim, {
            toValue: { x: 0, y: 0 },
            duration: 120,
            easing: (t) => 1 - (1 - t) * (1 - t), // ease-out
            useNativeDriver: Platform.OS !== 'web',
          });
          retAnimRef.current = ret;
          ret.start();
        }
      },
    }),
    [knobAnim],
  );

  return (
    <View
      style={[
        styles.joystickWrap,
        side === 'left'
          ? // left: 12px inset + 52px button + 8px gap (web LEFT_JOYSTICK_OFFSET)
            { left: 72 + insets.left, bottom: 32 + insets.bottom }
          : // right: 12px inset, lifted to 5rem so it clears the kills info
            { right: 12 + insets.right, bottom: 80 + insets.bottom },
      ]}
      pointerEvents="none"
    >
      <View style={[styles.joystickBase, active ? styles.joystickBaseActive : null]}>
        <JoystickBaseGradient />
        <Animated.View
          style={[
            styles.joystickKnob,
            { transform: knobAnim.getTranslateTransform() },
          ]}
        >
          {!active ? <JoystickKnobGradient /> : <JoystickKnobGradientActive />}
        </Animated.View>
      </View>
    </View>
  );
});

// Web OnlineSnakeGame.tsx:1065-1070 spinner: 270° arc r=12, #22c55e, 2px,
// rotation = (now/800) rad — a slow, graceful ~5s-per-turn spin.
function RotatingArc() {
  const rot = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(rot, {
        toValue: 1,
        duration: Math.round(Math.PI * 2 * 800),
        easing: (t) => t,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [rot]);
  return (
    <Animated.View style={{ transform: [{ rotate: Animated.multiply(rot, Math.PI * 2) }] }}>
      <Svg width={28} height={28} viewBox="0 0 28 28">
        <Path
          d="M 14 2 A 12 12 0 1 1 2.02 17.5"
          stroke="#22c55e"
          strokeWidth={2}
          fill="none"
          strokeLinecap="butt"
        />
      </Svg>
    </Animated.View>
  );
}

// Web renderer.ts:184-229 drawEliminatedBanner — canvas banner as RN views.
// pulse = 0.5 + 0.5 * sin(elapsed * 0.006) → period 2π/0.006 ≈ 1047ms.
function EliminatedBanner() {
  const fade = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 523, easing: (t) => Math.sin(t * Math.PI), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 0, duration: 523, easing: (t) => Math.sin(t * Math.PI), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [fade, pulse]);
  const washOpacity = Animated.multiply(fade, Animated.multiply(pulse, 0.15));
  return (
    <Animated.View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* pulsing red wash */}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#ef4444', opacity: washOpacity }]} />
      {/* dark top bar (56px — the web's mobile width<600 branch) */}
      <Animated.View
        style={[styles.elimBar, { opacity: Animated.multiply(fade, 0.88) }]}
      >
        <Text style={styles.elimText}>ELIMINATED</Text>
      </Animated.View>
      {/* red accent line */}
      <Animated.View style={[styles.elimAccent, { opacity: fade }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.gameBg },
  // ── Death / extract result cards (web OnlineSnakeGame.tsx:1766-1957) ──
  // The web backdrop does NOT dim: `absolute inset-0 flex items-center
  // justify-center pointer-events-none` with an interactive 300px card.
  endedBackdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  endedCardScroll: { flexGrow: 0, flexShrink: 1, width: 300, maxWidth: 358 }, // web w-[300px]; % maxWidth would resolve vs parent
  endedCardDeath: {
    width: 300,
    maxWidth: 358, // web max-w-[92vw] @390
    backgroundColor: 'rgba(17,17,24,0.9)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 8,
    gap: 6,
    alignItems: 'center',
    // web shadow-2xl
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  endedCardExtract: {
    width: 300,
    maxWidth: 358,
    backgroundColor: 'rgba(17,17,24,0.9)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)',
    padding: 10,
    gap: 8,
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  endedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  extractTitle: { fontSize: 14, fontWeight: '700', color: '#fbbf24', letterSpacing: 0.5, lineHeight: 20 },
  deathTitle: { fontSize: 14, fontWeight: '700', color: '#ef4444', letterSpacing: 0.5, lineHeight: 20 }, // web text-sm
  // Extract chips box: bg-amber-500/5 border-amber-500/15 rounded-xl p-2.5
  extractChipsBox: {
    width: '100%',
    backgroundColor: 'rgba(245,158,11,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.15)',
    borderRadius: 14, // web rounded-xl
    padding: 10,
    alignItems: 'center',
    gap: 2,
  },
  extractChipsLabel: { fontSize: 10, lineHeight: 15, color: 'rgba(251,191,36,0.6)', fontFamily: MONO_FONT, textTransform: 'uppercase', letterSpacing: 0.8 },
  extractChipsValue: { fontSize: 20, lineHeight: 28, fontWeight: '700', color: '#fbbf24', fontFamily: monoFamily('700') },
  extractCommissionBlock: { width: '100%', gap: 6 },
  extractRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  extractRowLabel: { fontSize: 12, lineHeight: 18, color: 'rgba(255,255,255,0.5)', fontFamily: MONO_FONT },
  extractRowRed: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: '#f87171', fontFamily: monoFamily('700') },
  extractRowGreen: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: '#4ade80', fontFamily: monoFamily('700') },
  extractHairline: { width: '100%', height: 1, backgroundColor: 'rgba(255,255,255,0.05)' },
  extractNoCommissionRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    backgroundColor: 'rgba(34,197,94,0.05)',
    borderRadius: 8,
    paddingVertical: 8,
  },
  extractNoCommissionLabel: { fontSize: 12, lineHeight: 18, color: 'rgba(74,222,128,0.7)', fontFamily: MONO_FONT },
  // Stats grids (web: death 2-col gap-1.5, extract 3-col gap-2)
  statsGrid2: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  statCell2: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 10, // web rounded-lg
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  statsGrid3: { width: '100%', flexDirection: 'row', gap: 8 },
  statCell3: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 10, // web rounded-lg
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  statLabel10: { fontSize: 10, lineHeight: 15, color: 'rgba(255,255,255,0.4)', fontFamily: MONO_FONT, textTransform: 'uppercase' },
  statLabel9: { fontSize: 9, lineHeight: 13.5, color: 'rgba(255,255,255,0.4)', fontFamily: MONO_FONT, textTransform: 'uppercase' },
  statValue14: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: '#ffffff', fontFamily: monoFamily('700') }, // web text-sm
  statValueRed: { color: '#f87171' },
  endedActions: { width: '100%', gap: 8, marginTop: 4 },
  playAgainBtn: {
    width: '100%',
    paddingVertical: 8,
    borderRadius: 14, // web rounded-xl
    alignItems: 'center',
  },
  playAgainRed: { backgroundColor: '#dc2626' },
  playAgainAmber: { backgroundColor: '#d97706' },
  playAgainText: { color: '#ffffff', fontWeight: '700', fontSize: 14, lineHeight: 20 },
  exitBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 14, // web rounded-xl
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  exitBtnText: { color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20, fontFamily: MONO_FONT },
  pressedScale: { transform: [{ scale: 0.98 }] },
  // Error-overlay buttons (first-connect / banned / taken-over / expired —
  // web cards use the same stacked button pattern)
  primaryBtn: {
    backgroundColor: theme.primary,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 12,
    minWidth: 220,
    alignItems: 'center',
  },
  primaryBtnText: { color: theme.primaryForeground, fontWeight: '800', letterSpacing: 1 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: theme.mutedForeground, fontWeight: '600' },
  // Connection pill (web OnlineSnakeGame.tsx:1680-1693 — px-2.5 py-1 rounded-lg bg-black/50)
  connPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 10, // web rounded-lg
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  connDot: { width: 6, height: 6, borderRadius: 3 },
  connText: { fontSize: 10, lineHeight: 15, fontFamily: MONO_FONT },
  // PRACTICE pill (practice arenas — native-only nicety, top-center)
  practicePill: {
    position: 'absolute',
    alignSelf: 'center',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  practicePillText: {
    backgroundColor: 'rgba(10,10,15,0.72)',
    color: theme.foreground,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    overflow: 'hidden',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: theme.border,
  },
  // Boost / Extract — web TouchControls.tsx:197-253 parity (52px rounded-lg
  // squares, orange Boost / amber Extract, stacked bottom-LEFT, 8px gap)
  actionButtons: { position: 'absolute', flexDirection: 'column', gap: 8 },
  boostBtn: {
    width: 52,
    height: 52,
    borderRadius: 10, // web rounded-lg
    backgroundColor: 'rgba(249,115,22,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 0,
  },
  extractBtn: {
    width: 52,
    height: 52,
    borderRadius: 10, // web rounded-lg
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 0,
  },
  boostBtnText: { color: '#fb923c', fontSize: 10, fontWeight: '700', lineHeight: 10 }, // web leading-none
  actionBtnDead: { backgroundColor: 'rgba(255,255,255,0.05)', borderColor: 'rgba(255,255,255,0.1)' },
  // Press feedback (web TouchControls.tsx active:scale-95 + hover bg/border
  // 25%/40% parity — C3-1 fix: the buttons previously never reacted to press)
  boostBtnPressed: {
    transform: [{ scale: 0.95 }],
    backgroundColor: 'rgba(249,115,22,0.25)',
    borderColor: 'rgba(249,115,22,0.4)',
  },
  extractBtnPressed: {
    transform: [{ scale: 0.95 }],
    backgroundColor: 'rgba(245,158,11,0.25)',
    borderColor: 'rgba(245,158,11,0.4)',
  },
  extractBtnText: { color: '#fbbf24', fontSize: 10, fontWeight: '700', lineHeight: 10 },
  // Score box bottom-center (web hud.ts:212-225 — rgba(0,0,0,0.35), 32px tall,
  // min 120px wide, radius 8, `Score N` bold 10px mono white)
  scoreBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  scoreBoxInner: {
    minWidth: 120,
    height: 32,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    // web canvas: textBaseline='bottom' at scoreBottom+26 → glyph bottom 6px
    // above the box bottom (hud.ts:215-225)
    justifyContent: 'flex-end',
    paddingBottom: 6,
    paddingHorizontal: 14,
  },
  scoreBoxText: {
    color: '#ffffff',
    fontSize: 10, // web hud.ts:216 — bold 10px monospace
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // Kills box bottom-right (web hud.ts:229-242 — 100x28, radius 6,
  // rgba(0,0,0,0.4), `Kills` 9px mono #a0a0a0 + count bold 10px mono #f87171)
  killsBox: {
    position: 'absolute',
    width: 100,
    height: 28,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
  },
  killsBoxLabel: { color: '#a0a0a0', fontSize: 9, fontFamily: MONO_FONT },
  killsBoxValue: { color: '#f87171', fontSize: 10, fontWeight: '700', fontFamily: monoFamily('700') },
  // U8: web top-3 right-3 w-32 (12/12/128px; 176px ≥640 screens) — top/width
  // are injected at render with the safe-area inset.
  boardWrap: { position: 'absolute', right: 12 },
  bestEver: {
    backgroundColor: 'rgba(0,0,0,0.1)',
    borderRadius: 10, // web rounded-lg
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  bestEverLabel: { color: 'rgba(251,191,36,0.8)', fontSize: 8, lineHeight: 12, textAlign: 'center', fontFamily: MONO_FONT },
  bestEverValue: { color: '#fbbf24', fontSize: 9, lineHeight: 11.25, fontWeight: '700', textAlign: 'center', fontFamily: monoFamily('700') },
  bestEverUnit: { color: 'rgba(251,191,36,0.6)', fontWeight: '400', fontSize: 9, lineHeight: 11.25, fontFamily: MONO_FONT },
  board: {
    backgroundColor: 'rgba(0,0,0,0.1)',
    borderRadius: 10, // web rounded-lg
    padding: 6,
    maxHeight: 240,
    overflow: 'hidden',
  },
  boardEmpty: { color: 'rgba(255,255,255,0.3)', fontSize: 9, lineHeight: 13.5, fontFamily: MONO_FONT, textAlign: 'center', paddingVertical: 8 },
  boardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 0,
    borderRadius: 4,
    gap: 6,
  },
  boardRowSelf: { backgroundColor: 'rgba(34,197,94,0.1)' },
  // Web rows are text-[9px] font-mono (OnlineSnakeGame.tsx:1731-1733).
  boardName: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 9,
    lineHeight: 13.5,
    flex: 1,
    fontFamily: MONO_FONT,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  boardNameSelf: { color: '#4ade80', fontWeight: '700' },
  boardScore: { color: '#64748B', fontSize: 9, lineHeight: 13.5, fontWeight: '700', fontFamily: monoFamily('700') },
  boardScoreChips: { color: '#fbbf24', fontSize: 9, lineHeight: 13.5, fontWeight: '700', fontFamily: monoFamily('700') },
  boardToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: 4,
  },
  boardToggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }, // web: icon LEFT of label
  // chips-active = bg-amber-500/20 (web OnlineSnakeGame.tsx:1712).
  boardToggleChipsOn: { backgroundColor: 'rgba(245,158,11,0.2)' },
  boardToggleScoreOn: { backgroundColor: 'rgba(255,255,255,0.1)' },
  boardToggleText: { color: 'rgba(255,255,255,0.4)', fontSize: 9, lineHeight: 13.5, fontFamily: MONO_FONT },
  boardToggleSep: { color: 'rgba(255,255,255,0.2)', fontSize: 8, lineHeight: 12 },
  // Sonner toast look (dark popover card): bg var(--popover) #1A1A1D,
  // border #2A2A2E, ~8px radius, 14px text.
  extractFailBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#1A1A1D',
    borderWidth: 1,
    borderColor: '#2A2A2E',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  extractFailText: { color: '#F5F5F0', fontSize: 13, textAlign: 'center' },
  killerCard: {
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 14, // web rounded-xl
    padding: 8,
    gap: 4,
    alignItems: 'center',
  },
  killerLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 11, lineHeight: 16.5, fontFamily: MONO_FONT, textTransform: 'uppercase', letterSpacing: 0.55 }, // web tracking-wider
  causeCard: {
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 14, // web rounded-xl
    // web measured 40px tall (inline span line box adds 4 over p-2's 36)
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  causeText: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.6)', textAlign: 'center' },
  killerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // web gap-2
  killerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  killerMeta: { alignItems: 'flex-start', flexShrink: 1 },
  killerNameText: { color: '#ffffff', fontSize: 14, lineHeight: 20, fontWeight: '700' },
  killerTag: { color: 'rgba(255,255,255,0.4)', fontSize: 10, lineHeight: 15, fontFamily: MONO_FONT },
  killerCause: { color: 'rgba(255,255,255,0.6)', fontSize: 14 },
  killerActions: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 4 },
  killerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 7,
    borderRadius: 10, // web rounded-lg
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  killerBtnText: { color: 'rgba(255,255,255,0.7)', fontSize: 11, lineHeight: 16.5, fontFamily: MONO_FONT },
  killerBtnSent: { backgroundColor: 'rgba(34,197,94,0.15)', borderColor: 'rgba(34,197,94,0.3)' },
  killerBtnError: { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: 'rgba(239,68,68,0.3)' },
  killerBtnRival: { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: 'rgba(239,68,68,0.3)' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  // Web connecting screen (canvas): solid #0a0a0f, texts at h/2-20 / h/2+15
  connectOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#0a0a0f',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  connectTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
  connectSub: { color: 'rgba(255,255,255,0.25)', fontSize: 14 },
  connectSpinnerWrap: { height: 28, marginTop: 12 },
  connectHint: { color: 'rgba(251,191,36,0.63)', fontSize: 12 },
  overlayDark: { backgroundColor: 'rgba(5,5,8,0.88)' },
  overlayTitle: { color: theme.foreground, fontSize: 20, fontWeight: '800', letterSpacing: 2, textAlign: 'center' },
  overlaySub: { color: theme.mutedForeground, fontSize: 14 },
  overlayHint: { color: theme.mutedForeground, fontSize: 13, textAlign: 'center' },
  overlayError: { color: theme.danger, fontSize: 14, textAlign: 'center' },
  // drawEliminatedBanner geometry (renderer.ts:200-229): 56px #050811 bar,
  // 3px accent, text bold 20px sans-serif #ef4444 centered at barH/2 with a
  // 0.6-red 8px glow (textShadowColor rgba(239,68,68,0.6)).
  elimBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 56,
    backgroundColor: 'rgba(5,8,17,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  elimText: {
    color: '#ef4444',
    fontSize: 20,
    fontWeight: '700',
    textShadowColor: 'rgba(239,68,68,0.6)',
    textShadowRadius: 8,
  },
  elimAccent: {
    position: 'absolute',
    top: 56,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: '#ef4444',
  },
  // Virtual joystick — web TouchControls.tsx:130-173: radial base (SVG layer
  // rendered by JoystickBaseGradient), 2px rgba(255,255,255,0.18) ring,
  // active = cyan glow 0 0 24px rgba(34,211,238,0.35) + cyan ring border.
  // Base 80px, knob 32px. Idle knob fill = JoystickKnobGradient SVG layer.
  joystickWrap: { position: 'absolute' },
  joystickBase: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  joystickBaseActive: {
    // Web keeps the white/0.18 border in the active state too — only the
    // glow changes (TouchControls.tsx:145-148).
    shadowColor: '#22d3ee',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  joystickKnob: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderColor: 'rgba(255,255,255,0.4)',
    borderWidth: 2,
    overflow: 'hidden',
    left: 24,
    top: 24,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  joystickKnobActive: {
    // Web: radial #22d3ee→#0891b2 fill (SVG overlay) + the same 0 2px 8px
    // black shadow as idle — no cyan glow on the knob (TouchControls.tsx:159).
  },
});


// ============================================================================
// LIGHT-MODE PATCH — web globals.css html.light parity for the match screen
// (2026-11-27 live-measured on the web at 390x844). Colors use rgb() notation
// so the ui.tsx var()-rewrite (which maps token-exact hexes to CSS vars) never
// binds them to the WRONG theme variable. The canvas-drawn HUD (minimap, rank,
// carried chips, Score/Kills pills) uses JS constants on BOTH platforms and
// never flips — untouched. Each entry patches the dark style per-key.
// ============================================================================
const lightStyles = StyleSheet.create({
  // Top-right board
  bestEverLabel: { color: 'rgb(180,83,9)', fontWeight: '700' },
  bestEverValue: { color: 'rgb(180,83,9)' },
  bestEverUnit: { color: 'rgba(180,83,9,0.6)' },
  boardEmpty: { color: 'rgb(51,68,85)' },
  boardToggleText: { color: 'rgb(51,68,85)' },
  boardToggleSep: { color: 'rgb(51,68,85)' },
  boardToggleChipsOn: { backgroundColor: 'rgb(254,243,199)' },
  boardName: { color: 'rgb(51,68,85)' },
  boardScore: { color: 'rgb(3,105,161)' },
  boardScoreChips: { color: 'rgb(180,83,9)' },
  // Touch buttons — Boost keeps the orange bg (no light rule for /orange-500/15)
  boostBtnText: { color: 'rgb(180,83,9)' },
  extractBtn: { backgroundColor: 'rgb(254,243,199)', borderColor: 'rgb(252,211,77)' },
  extractBtnText: { color: 'rgb(180,83,9)' },
  // Death modal (html.light .va-death-modal rules, globals.css 679-710)
  endedCardDeath: {
    backgroundColor: 'rgb(255,255,255)',
    borderColor: 'rgb(252,165,165)',
    shadowColor: 'rgb(220,38,38)',
    shadowOpacity: 0.25,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 20 },
    elevation: 12,
  },
  deathTitle: { color: 'rgb(185,28,28)', fontWeight: '800' },
  killerCard: { backgroundColor: 'rgb(254,242,242)', borderWidth: 1, borderColor: 'rgb(254,226,226)' },
  killerLabel: { color: 'rgb(71,85,105)', fontWeight: '600' },
  killerAvatar: { backgroundColor: 'rgb(254,226,226)' },
  killerNameText: { color: 'rgb(15,23,42)' },
  killerTag: { color: 'rgb(71,85,105)', fontWeight: '600' },
  causeCard: { backgroundColor: 'rgb(254,242,242)', borderWidth: 1, borderColor: 'rgb(254,226,226)' },
  causeText: { color: 'rgb(71,85,105)', fontWeight: '600' },
  killerBtn: { backgroundColor: 'rgb(248,250,252)', borderColor: 'rgb(203,213,225)' },
  killerBtnText: { color: 'rgb(51,68,85)', fontWeight: '600' },
  statCell2: { backgroundColor: 'rgb(254,242,242)', borderWidth: 1, borderColor: 'rgb(254,226,226)' },
  statLabel10: { color: 'rgb(71,85,105)', fontWeight: '600' },
  statValue14: { color: 'rgb(15,23,42)' },
  statValueRed: { color: 'rgb(185,28,28)', fontWeight: '800' },
  playAgainText: { color: 'rgb(15,23,42)' }, // web text-white → #0f172a on the red button
  exitBtn: { backgroundColor: 'rgb(248,250,252)', borderColor: 'rgb(203,213,225)' },
  exitBtnText: { color: 'rgb(51,68,85)', fontWeight: '600' },
  // Extract modal (html.light .va-extract-modal rules, globals.css 713-756)
  endedCardExtract: {
    backgroundColor: 'rgb(255,255,255)',
    borderColor: 'rgb(245,163,62)',
    shadowColor: 'rgb(180,83,9)',
    shadowOpacity: 0.25,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 20 },
    elevation: 12,
  },
  extractChipsBox: { backgroundColor: 'rgb(255,251,235)', borderColor: 'rgb(252,211,77)' },
  extractChipsLabel: { color: 'rgb(146,64,14)', fontWeight: '700' },
  extractChipsValue: { color: 'rgb(180,83,9)' },
  extractRowLabel: { color: 'rgb(120,53,15)', fontWeight: '600' },
  extractRowRed: { color: 'rgb(185,28,28)', fontWeight: '800' },
  extractHairline: { backgroundColor: 'rgb(254,248,238)' },
  statCell3: { backgroundColor: 'rgb(254,248,238)', borderWidth: 1, borderColor: 'rgb(253,230,138)' },
  statLabel9: { color: 'rgb(120,53,15)', fontWeight: '600' },
  playAgainAmber: { backgroundColor: 'rgb(245,163,62)', borderColor: 'rgb(215,119,6)', borderWidth: 1 },
});

export default GameScreen;
