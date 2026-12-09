// ============================================================================
// OfflineGameScreen.tsx — full-screen LOCAL bot match (web GameCanvas 1:1)
// ============================================================================
// Runs the exact offline engine the website runs (src/lib/offline/* — a verbatim
// port of the web's src/lib/snake/* simulation): 500 AI bots, 60Hz fixed-step
// simulation, boost drops, star chips, freeze anchors, extraction ring,
// pulsing boundary, kill events. Nothing here talks to a server — this is the
// website's offline/practice mode, on-device.
//
// Web parity checklist (GameCanvas.tsx, offline branch):
//   · fixed-step accumulator loop, max 6 ticks/frame, 100ms clamp
//   · bots filled in gradually by respawnDeadBots (8/tick) after spawn
//   · camera interpolation on the player's smoothed heading
//   · extraction: hold EXTRACT 3s steady (±0.12 rad, boost allowed) → cash + exit
//   · death: 5s ELIMINATED banner → modal (Play Again / Back to Arena)
//   · killer red-glow highlight for 5s after death
//   · high score persisted per arena (venom-high-score-{arenaId})
//   · leaderboard top-10 refreshed every 0.5s
//   · pause when app is backgrounded (web pauses with Esc; mobile uses AppState)

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Animated,
  BackHandler,
  StyleSheet,
  Pressable,
  AppState,
  Platform,
  type HostInstance,
} from 'react-native';
import { Text } from '@/components/AppText';
import type { ViewStyle } from 'react-native';
import { SkiaPictureView } from '@shopify/react-native-skia';
import type { SkPicture } from '@shopify/react-native-skia';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as KeepAwake from 'expo-keep-awake';

import {
  createInitialState,
  gameTick,
  respawnPlayer,
  seedInitialFood,
  type PlayerSkinOverride,
} from '@/lib/offline/engine';
import { removeBot, getBotData } from '@/lib/offline/bot-ai';
import type { KillEvent } from '@/lib/offline/collision';
import { createCamera, updateCameraInterpolated } from '@/lib/offline/camera';
import type { Camera, GameState } from '@/lib/offline/types';
import { FIXED_DT, resolveOfflineBotTarget, scaleBotMix, setSessionAutoBotCount } from '@/lib/offline/config';
// Extraction state machine — byte-identical port of the web's extraction.ts
// (0.12 rad tolerance, 250ms reset debounce, angle-wrap, no boost gate).
import { createExtractionState, updateExtractionProgress, type ExtractionState } from '@/lib/offline/extraction';
import { nowMs } from '@/lib/offline/now';
import { SkiaOfflineRenderer, loadRendererFonts, type OfflineRenderExtras } from './SkiaOfflineRenderer';
import { useSkiaSurfaceWatchdog } from './skia-web-watchdog';
import { ensureSkiaTypefaces, onSkiaTypefacesReady } from './skia-web-typefaces';
import type { MutableRefObject } from 'react';
import { getSettings } from '@/lib/settings';
import {
  TouchRouter,
  installWebGameViewport,
  joystickRect,
  swapPictureOnSurface,
  type JoystickHandle,
} from '@/lib/game/touch-input';
import { getPlayerSkinAsset } from '@/lib/game/skins';
import { useAuth } from '@/state/AuthProvider';
import { lockForMatch, unlockAfterMatch } from '@/lib/orientation';
import { haptic } from '@/lib/haptics';
import { playSfx, setBoostActive, unlockAudio } from '@/lib/audio';
import { storage } from '@/lib/storage';
import { monoFamily, sansFamily } from '@/lib/fonts';
import { CircleDotIcon, ZapIcon, SkullIcon, LogOutIcon } from '@/lib/icons';
import { ALL_ARENAS } from '@/lib/game-config';
import { theme } from '@/components/ui';

export interface OfflineGameScreenProps {
  arenaId: string;
  onExit: () => void;
}

interface LeaderEntry {
  name: string;
  score: number;
  isPlayer: boolean;
}

const DEATH_BANNER_MS = 5000;
const HUD_UPDATE_MS = 100;

// Minimap zoom labels (web hud.ts ZOOM_LABELS — cycles CLOSE → WIDE → FULL)
const MINIMAP_ZOOM_LABELS = ['CLOSE', 'WIDE', 'FULL'] as const;

/** react-native-web honors touch-action via style; native ignores it. */
const WEB_TOUCH_NONE = (
  Platform.OS === 'web' ? { touchAction: 'none' } : {}
) as unknown as ViewStyle;

/** Stable empty blocked-rect list for the TouchRouter. */
const EMPTY_BLOCKED: never[] = [];

// U1: the web HUD is font-mono (Geist Mono) — same family as GameScreen.
const MONO_FONT = 'GeistMono_400Regular';

export function OfflineGameScreen({ arenaId, onExit }: OfflineGameScreenProps) {
  const { player: authPlayer } = useAuth();
  const insets = useSafeAreaInsets();
  const settings = getSettings();
  // NOTE: the old `arena` lookup + `isPractice` flag were only consumed by the
  // removed top-center banner — the web offline branch has no such banner.

  // ── Simulation refs ──────────────────────────────────────────────────────
  const stateRef = useRef<GameState | null>(null);
  const cameraRef = useRef<Camera>(createCamera(0, 0));
  const rendererRef = useRef<SkiaOfflineRenderer>(new SkiaOfflineRenderer());
  const fontsRef = useRef(loadRendererFonts());
  const sizeRef = useRef({ width: 390, height: 844 });
  const lastTimeRef = useRef(0);
  const accumulatorRef = useRef(0);
  const frameRef = useRef(0);
  const pausedRef = useRef(false);
  const runningRef = useRef(true);

  // ── PERF WATCHDOG (app offline lag fix, 2026-12-03) ──
  // Hermes runs the 500-bot sim 3-8x slower than the browser JIT (the same
  // engine holds 60fps on the website). When a device cannot hold ~50Hz the
  // sim advances in 6-tick bursts — the owner's exact "laggy, fast, blurry"
  // offline report. The watchdog measures the average gameTick cost while
  // playing and, after sustained inability (>20ms per tick over a 4s window,
  // ≥400 ticks), steps the bot population down by 100 (floor 200) through the
  // 'venom:bot-count:auto' storage tier — live AND for the next match. A user
  // 'venom:bot-count' override is never touched, capable devices never
  // trigger it, and every step-down is logged.
  const perfWatchRef = useRef({
    tickUsTotal: 0,
    ticksSampled: 0,
    windowStart: 0,
    appliedCount: -1, // resolved at match init (-1 = not yet resolved)
  });
  const botScaleSourceRef = useRef<'override' | 'device' | 'device-auto'>('device');
  // PHASE-4: base target (500 unless user override) + the FULL mix snapshot
  // for the auto-recover step-UP (scaleBotMix never scales up from a reduced
  // mix — it must scale from the original).
  const baseBotTargetRef = useRef(500);
  const baseBotMixRef = useRef<GameState['arenaConfig']['botMix'] | null>(null);

  // Player input (same shape the web InputHandler produces). Hoisted — the
  // loop mutates it per frame with ZERO allocations (web parity: one shared
  // InputState object every frame).
  const controlRef = useRef({ targetAngle: 0 });
  const inputStateRef = useRef({ targetAngle: 0, boosting: false });
  // ── Touch router (web input.ts architecture port — src/lib/game/
  //    touch-input.ts): ONE responder owns steering, two-finger boost, the
  //    Boost/Extract buttons (rect hit-tests), the minimap zoom hit. Sibling
  //    Pressables can never steal the responder lock mid-drag. ──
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
          blocked: [],
        },
        actions: {
          onUnlockAudio: unlockAudio,
          onMinimapZoomTap: () => {
            const next = (minimapZoomLevelRef.current + 1) % 3;
            setMinimapZoomLevel(next);
            minimapLabelRef.current = { time: Date.now() / 1000, text: MINIMAP_ZOOM_LABELS[next] };
            haptic('tickOn');
          },
          onLeaderboardToggle: () => {}, // offline board has no toggle
          onJoystickKnob: (x, y, active) => {
            joystickRef.current?.setKnob(x, y, active);
          },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // Imperative Skia picture surface — the loop swaps pictures with ZERO React
  // re-renders (web parity: one rAF, no state).
  const surfaceRef = useRef<SkiaPictureView | null>(null);
  const pictureRef = useRef<SkPicture | null>(null);
  /** Hoisted per-frame render extras — mutated in place (no hot-loop allocs). */
  const extrasRef = useRef<OfflineRenderExtras>({
    animSeconds: 0,
    minimapZoomLevel: 0,
    minimapInsetX: 0,
    minimapInsetY: 0,
    minimapLabelTime: 0,
    minimapLabelText: 'CLOSE',
    extractProgress: 0,
    killerSnakeId: null,
    deathElapsedMs: 0,
    killerName: '',
    playerSkinId: null,
  });
  // Extraction state machine (port of web extraction.ts — web GameCanvas keeps
  // it in extractionRef and feeds .progress into the renderer every frame)
  const extractStateRef = useRef<ExtractionState>(createExtractionState());
  const extractProgressRef = useRef(0);
  const lastExtractUiRef = useRef(0);
  const isDeadFlagRef = useRef(false);
  const pausedManualRef = useRef(false);

  // Match stats
  const killsRef = useRef(0);
  const killedByRef = useRef('');
  const killerIdRef = useRef('');
  const lastScoreRef = useRef(0);
  const highScoreRef = useRef(0);
  const deathTimeRef = useRef(0);
  const deathBannerDoneRef = useRef(false);

  // ── React state (HUD / overlays) ─────────────────────────────────────────
  const [hud, setHud] = useState({ score: 0, kills: 0 });
  // Change mirror for the throttled HUD push (perf — no commit for repeats).
  const hudMirrorRef = useRef({ score: 0, kills: 0 });
  const [isDead, setIsDead] = useState(false);
  const [showDeathScreen, setShowDeathScreen] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderEntry[]>([]);
  const [displayHighScore, setDisplayHighScore] = useState(0);
  const [extractProgress, setExtractProgress] = useState(0);
  // Boost/Extract press feedback (web TouchControls active:scale-95 parity —
  // edge-detected in the rAF loop; zero setStates while idle).
  const [boostPressed, setBoostPressed] = useState(false);
  const [extractPressed, setExtractPressed] = useState(false);
  const pressedMirrorRef = useRef({ boost: false, extract: false });
  // PHASE-2 I/O FIX: high-score persistence is BATCHED — the tick loop only
  // marks pending + throttles the HUD re-render to 4Hz; the actual async
  // storage write happens at most once per second (and on death/unmount).
  // The old code wrote to the AsyncStorage bridge AND re-rendered the whole
  // screen on EVERY orb eaten while beating the high score (5-20×/sec during
  // a food run) — on the same JS thread as the game loop.
  const pendingHighScoreRef = useRef<number | null>(null);
  const lastHighScoreUiRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [killedByName, setKilledByName] = useState('');
  // Minimap zoom LEVEL (web hud.ts: 0=CLOSE, 1=WIDE, 2=FULL — default CLOSE)
  const [minimapZoomLevel, setMinimapZoomLevel] = useState(0);

  const minimapZoomLevelRef = useRef(minimapZoomLevel);
  minimapZoomLevelRef.current = minimapZoomLevel;
  // Timestamp + text for the fading zoom label (web hud.ts minimapLabelTime)
  const minimapLabelRef = useRef<{ time: number; text: string }>({ time: 0, text: 'CLOSE' });

  const highScoreKey = `venom-high-score-${arenaId || 'default'}`;

  // ── Respawn (web handleRespawn parity) ───────────────────────────────────
  const handleRespawn = useCallback(() => {
    const gs = stateRef.current;
    if (!gs) return;
    respawnPlayer(gs);
    // Web GameCanvas parity: new game resets the minimap zoom (:332) and the
    // renderer's smoothed/animated state (web clears dead-snake particles +
    // smoothed segs at :518-520). resetRenderState() also re-anchors the
    // minimap's animated radius so it doesn't glide from the stale zoom.
    minimapZoomLevelRef.current = 0;
    setMinimapZoomLevel(0);
    rendererRef.current?.resetRenderState();
    isDeadFlagRef.current = false;
    deathBannerDoneRef.current = false;
    killedByRef.current = '';
    killerIdRef.current = '';
    lastScoreRef.current = 0;
    extractStateRef.current = createExtractionState();
    setShowDeathScreen(false);
    setIsDead(false);
    setFinalScore(0);
    setKilledByName('');
    setExtractProgress(0);
    playSfx('click');
  }, []);

  // ── Main effect: fixed-step simulation + render loop ─────────────────────
  useEffect(() => {
    runningRef.current = true;
    lockForMatch();
    // WEB: rebuild the glyph-less boot fonts once the Geist TTF fetch resolves
    // (empty CanvasKit FontMgr — see skia-web-typefaces.ts).
    const fontsOff = onSkiaTypefacesReady(() => {
      fontsRef.current = loadRendererFonts();
    });
    void ensureSkiaTypefaces();

    // ── Player skin override (web GameCanvas lines 230-248) ──
    // Web parity: with no equipped skin the web still resolves
    // 'skin-viper-green' (GameCanvas.tsx:50) — never a random palette.
    const skinAsset = getPlayerSkinAsset(
      'player',
      authPlayer?.currentSkin ?? 'skin-viper-green',
    );
    // Map the native rarity onto the offline engine's 4-tier rarity.
    // Web parity: the web's SkinRarity is exactly these 4 tiers and the
    // atlas glows/animates only 'epic' | 'legendary' (render-snake-atlas
    // .tsx:983-985) — an unrecognized tier must NOT arm the glow, so the
    // fallback is 'common', not 'legendary'.
    const offlineRarity = (
      skinAsset && ['common', 'rare', 'epic', 'legendary'].includes(skinAsset.rarity)
        ? skinAsset.rarity
        : 'common'
    ) as 'common' | 'rare' | 'epic' | 'legendary';
    const skinOverride: PlayerSkinOverride | null = skinAsset
      ? {
          skinId: skinAsset.id,
          bodyColor: skinAsset.bodyColor,
          headColor: skinAsset.headColor,
          accentColor: skinAsset.accentColor,
          pattern: skinAsset.pattern,
          animation: skinAsset.animation,
          rarity: offlineRarity,
        }
      : null;
    const resolvedName = authPlayer?.name || 'Player';

    // ── Init game state (identical to web offline init) ──
    const gs = createInitialState(skinOverride, undefined, resolvedName, arenaId);
    gs.botsEnabled = true;
    // PHASE-4: wipe the LEGACY persisted watchdog tier — the old watchdog
    // wrote 'venom:bot-count:auto' forever, so one laggy match locked the
    // arena to 200 bots on every future launch. The new watchdog is
    // session-only (module memory) and auto-recovers to 500.
    try { storage.removeItem('venom:bot-count:auto'); } catch { /* ignore */ }
    // BOT-SCALE (web parity): resolve the population from the storage bridge
    // (venom:bot-count), the session watchdog tier, or the full-500 default,
    // then scale this session's botMix proportionally. respawnDeadBots
    // derives its target from the mix sum.
    try {
      const { count, source } = resolveOfflineBotTarget();
      botScaleSourceRef.current = source;
      perfWatchRef.current.appliedCount = count;
      baseBotTargetRef.current = source === 'override' ? count : 500;
      baseBotMixRef.current = gs.arenaConfig.botMix;
      const base = gs.arenaConfig;
      const scaledMix = scaleBotMix(base.botMix, count);
      if (scaledMix !== base.botMix) {
        gs.arenaConfig = { ...base, botMix: scaledMix };
      }
    } catch {
      /* heuristic unavailable — keep full mix */
    }
    stateRef.current = gs;
    cameraRef.current = createCamera(0, 0);
    // Fresh extraction state machine per match (web GameCanvas parity)
    extractStateRef.current = createExtractionState();

    // ── High score (per arena, offline key — web parity) ──
    try {
      highScoreRef.current = parseInt(storage.getItem(highScoreKey) || '0', 10);
      setDisplayHighScore(highScoreRef.current);
    } catch {
      highScoreRef.current = 0;
    }

    // ── Background → pause the simulation (web pauses with Esc; the OS
    //    freezes JS when backgrounded, so pause + clock reset is the native
    //    equivalent and prevents a giant catch-up burst on return) ──
    const appSub = AppState.addEventListener('change', (s) => {
      if (s === 'background' || s === 'inactive') {
        pausedRef.current = true;
        setPaused(true);
      } else if (s === 'active') {
        pausedRef.current = pausedManualRef.current;
        setPaused(pausedManualRef.current);
        lastTimeRef.current = 0;
        accumulatorRef.current = 0;
      }
    });

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      setBoostActive(false);
      onExit();
      return true;
    });

    // ── The loop ──
    let lastHudAt = 0;
    let lastBoardAt = 0; // ISSUE-5: time-based 1s leaderboard gate
    let lastPaintAt = -1; // ISSUE-5: 60fps paint cap
    const loop = () => {
      if (!runningRef.current) return;
      const state = stateRef.current;
      if (!state) {
        requestAnimationFrame(loop);
        return;
      }
      const now = nowMs();

      // ── Fixed-step ticks (max 6 per frame — web parity) ──
      if (lastTimeRef.current === 0) lastTimeRef.current = now;
      const elapsed = Math.min(now - lastTimeRef.current, 100);
      lastTimeRef.current = now;
      accumulatorRef.current += elapsed;
      const tickMs = FIXED_DT * 1000;
      const maxAccum = tickMs * 6;
      if (accumulatorRef.current > maxAccum) accumulatorRef.current = maxAccum;

      // PERF WATCHDOG: per-tick timing starts here — only frames that run
      // ticks contribute (paused/short frames never pollute the average).
      let ticksThisFrame = 0;
      // ── Steering: router composite angle (web updateAngle order —
      //    keyboard > touch/lastTouchAngle or joystick > mouse hover) ──
      const steerAngle = router.steerAngle();
      if (steerAngle !== null) controlRef.current.targetAngle = steerAngle;
      // Boost = OR-merge of every independent source (web input.ts parity:
      // second finger || Boost button || mouse hold || keyboard) — no release
      // path can clobber a held button and vice versa. Written into the
      // hoisted per-frame input object (no allocation).
      // boostPulse() = FIX BOOST-PULSE: a quick tap that lands AND lifts
      // between two frames still reaches this poll.
      const inputState = inputStateRef.current;
      inputState.targetAngle = controlRef.current.targetAngle;
      inputState.boosting =
        router.touchBoost() ||
        router.buttonBoost() ||
        router.mouseBoost() ||
        router.keyboardBoost() ||
        router.boostPulse();

      // Press feedback edges (web active:scale-95 parity)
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

      // PHASE-2 FREEZE FIX: per-frame wall-clock budget. The old loop ran up
      // to 6 ticks per frame with NO budget — when a tick costs 25-50ms (the
      // watchdog's own premise: Hermes runs the sim 3-8× slower), a frame
      // stacked 150-300ms of ticks + render = the 4-5s freeze feel. Now the
      // loop stops ticking once the frame is over budget and the leftover
      // accumulator is clamped (the loop below already caps it) — slow-motion
      // instead of multi-second stalls.
      const frameStartMs = nowMs();
      const FRAME_TICK_BUDGET_MS = 12;
      while (!pausedRef.current && accumulatorRef.current >= tickMs && ticksThisFrame < 6) {
        if (ticksThisFrame > 0 && nowMs() - frameStartMs > FRAME_TICK_BUDGET_MS) break;
        const tickT0 = nowMs();
        const killEvents: KillEvent[] = gameTick(state, inputState, FIXED_DT);
        perfWatchRef.current.tickUsTotal += (nowMs() - tickT0) * 1000;
        perfWatchRef.current.ticksSampled++;
        accumulatorRef.current -= tickMs;
        ticksThisFrame++;

        if (state.player) {
          // Eat sfx on score gain (web parity)
          if (state.player.score > lastScoreRef.current) playSfx('eat');
          lastScoreRef.current = state.player.score;

          for (const ev of killEvents) {
            if (ev.killerId === state.player.id) {
              killsRef.current++;
              playSfx('kill');
              haptic('kill');
            }
            if (ev.victimId === state.player.id) {
              killedByRef.current = ev.killerName;
              killerIdRef.current = ev.killerId;
            }
          }

          // High score persistence (per arena) — PHASE-2: batched.
          if (state.player.score > highScoreRef.current) {
            highScoreRef.current = Math.floor(state.player.score);
            pendingHighScoreRef.current = highScoreRef.current;
            const nowUi = nowMs();
            if (nowUi - lastHighScoreUiRef.current >= 250) {
              lastHighScoreUiRef.current = nowUi;
              setDisplayHighScore(highScoreRef.current);
            }
          }

          // Death detection
          if (!state.player.alive && !isDeadFlagRef.current) {
            isDeadFlagRef.current = true;
            deathTimeRef.current = nowMs();
            deathBannerDoneRef.current = false;
            // PHASE-2: flush the batched high-score write on death (rare).
            if (pendingHighScoreRef.current !== null) {
              try { storage.setItem(highScoreKey, String(pendingHighScoreRef.current)); } catch { /* ignore */ }
              pendingHighScoreRef.current = null;
            }
            setIsDead(true);
            setFinalScore(state.player.score);
            setKilledByName(killedByRef.current);
            playSfx('death');
            haptic('death');
            setBoostActive(false);
            // Stuck-hold guard: a press can outlive its visual disabled state
            // mid-hold — clear every hold source on death (router + desktop).
            router.resetHolds();
          }
        }
      }

      // Death banner → modal after 5s (web parity)
      if (isDeadFlagRef.current && !deathBannerDoneRef.current) {
        if (nowMs() - deathTimeRef.current >= DEATH_BANNER_MS) {
          deathBannerDoneRef.current = true;
          setShowDeathScreen(true);
        }
      }

      // ── Incremental food seeding (web parity) ──
      if (state.foods.length < state.arenaConfig.initialFoodTarget) {
        seedInitialFood(state);
      }

      // ── Extraction progress tracking (shared state machine — web GameCanvas
      //    parity). Measures the snake's ACTUAL smoothed heading (player.angle,
      //    post-turn-rate) — NOT the raw joystick targetAngle: 0.12 rad
      //    tolerance with a 250ms reset debounce, angle wrap min(δ, 2π−δ),
      //    progress=0 on every new hold, instant reset on release, and NO
      //    boost gate (progress accrues while boosting exactly like the web). ──
      const extractionDone = updateExtractionProgress(
        extractStateRef.current,
        router.extractHeld() || router.keyboardExtract(),
        isDeadFlagRef.current,
        state.player?.alive ? state.player.angle : inputState.targetAngle,
        elapsed,
        () => {
          playSfx('cash');
          haptic('cash');
          setBoostActive(false);
          runningRef.current = false;
          unlockAfterMatch();
          onExit();
        },
      );
      extractProgressRef.current = extractStateRef.current.progress;
      if (extractionDone) return;
      // PHASE-2 I/O FIX: at most one AsyncStorage write per second.
      if (pendingHighScoreRef.current !== null && nowMs() - lastHighScoreUiRef.current >= 1000) {
        try { storage.setItem(highScoreKey, String(pendingHighScoreRef.current)); } catch { /* ignore */ }
        pendingHighScoreRef.current = null;
        lastHighScoreUiRef.current = nowMs();
      }

      if (Math.abs(extractStateRef.current.progress - lastExtractUiRef.current) > 0.05) {
        lastExtractUiRef.current = extractStateRef.current.progress;
        setExtractProgress(extractStateRef.current.progress);
      }

      // ── Boost audio follows the player's EFFECTIVE boosting state ──
      const boostPlayer = state.player;
      setBoostActive(
        !pausedRef.current && !!boostPlayer?.alive && boostPlayer.boosting === true,
      );

      // ── PERF WATCHDOG (PHASE-4): evaluate every 4s of play — SESSION-ONLY ──
      // Step DOWN by 100 when the device provably cannot hold ~50Hz; step UP
      // by 100 toward the base target (500) when frame times are comfortably
      // fast again. NEVER persisted: the tier lives in module memory for this
      // session only and the storage key is wiped at match start.
      if (
        !pausedRef.current &&
        perfWatchRef.current.ticksSampled >= 400 &&
        botScaleSourceRef.current !== 'override'
      ) {
        const w = perfWatchRef.current;
        const avgTickMs = w.tickUsTotal / w.ticksSampled / 1000;
        if (w.windowStart === 0) w.windowStart = now;
        if (now - w.windowStart >= 4000) {
          const baseTarget = baseBotTargetRef.current;
          if (avgTickMs > 20 && w.appliedCount > 200) {
            const newCount = Math.max(200, w.appliedCount - 100);
            const removed = applyBotPopulation(state, newCount, w.appliedCount);
            w.appliedCount = newCount;
            setSessionAutoBotCount(newCount);
            botScaleSourceRef.current = 'device-auto';
            console.log(
              `[perf-watchdog] avgTick=${avgTickMs.toFixed(1)}ms — bots ${w.appliedCount + removed} → ${newCount} (session-only, auto-recovers)`,
            );
          } else if (avgTickMs < 12 && w.appliedCount < baseTarget && baseBotMixRef.current) {
            // PHASE-4 auto-recover: frame times comfortably fast — grow back
            // toward 500 in +100 steps. scaleBotMix from the ORIGINAL full mix
            // (it never scales up from a reduced mix); the respawn machinery
            // (respawnDeadBots, 6ms/tick budget) fills the deficit gradually.
            const newCount = Math.min(baseTarget, w.appliedCount + 100);
            const base = state.arenaConfig;
            const grownMix = scaleBotMix(baseBotMixRef.current, newCount);
            if (grownMix !== base.botMix) state.arenaConfig = { ...base, botMix: grownMix };
            w.appliedCount = newCount;
            if (newCount >= baseTarget) {
              setSessionAutoBotCount(null);
              botScaleSourceRef.current = 'device';
              console.log(`[perf-watchdog] avgTick=${avgTickMs.toFixed(1)}ms — recovered to ${newCount} bots (full population)`);
            } else {
              setSessionAutoBotCount(newCount);
              botScaleSourceRef.current = 'device-auto';
              console.log(`[perf-watchdog] avgTick=${avgTickMs.toFixed(1)}ms — recovering: bots → ${newCount}`);
            }
          }
          w.tickUsTotal = 0;
          w.ticksSampled = 0;
          w.windowStart = now;
        }
      }

      // ── Camera interpolation (alpha = accumulator fraction) ──
      const alpha = Math.max(0, Math.min(accumulatorRef.current / tickMs, 1));
      const player = state.player;
      if (player && player.alive) {
        // PHASE-3: real frame delta → dt-scaled zoom smoothing (web parity).
        updateCameraInterpolated(
          cameraRef.current,
          player,
          sizeRef.current.width,
          sizeRef.current.height,
          alpha,
          undefined,
          elapsed,
        );
      }

      // ── Rebuild the GPU picture (extras mutated in place — no allocation) ──
      const extras = extrasRef.current;
      // CLOCK FIX (shield root cause): must match the engine's nowMs() clock
      // (performance.now) — snake.spawnTime is performance-based, so a
      // Date.now() animSeconds made spawnAge ≈ 1.7e12 ms and the 6s spawn
      // shield + self name-label fade never drew. All timeMs uses are
      // relative (sin phases, deltas) — safe clock base change.
      extras.animSeconds = nowMs() / 1000;
      // Web parity (GameCanvas.tsx:542,592,597): the loop's accumulator
      // fraction drives BOTH the camera AND the body render interpolation.
      // Without it snakes render at raw post-tick positions (~1.6-3.2px
      // sawtooth jitter against the alpha-interpolated camera).
      extras.playerAlpha = alpha;
      // B8: real frame dt in seconds — the loop already computed `elapsed`
      // (ms delta clamped to 100) for the fixed-step ticks; the render core
      // clamps it again to the web's [0.001, 0.05] demoFrameDt window.
      extras.frameDtSec = elapsed / 1000;
      extras.minimapZoomLevel = minimapZoomLevelRef.current;
      extras.minimapInsetX = insets.left;
      extras.minimapInsetY = insets.top;
      extras.minimapLabelTime = minimapLabelRef.current.time;
      extras.minimapLabelText = minimapLabelRef.current.text;
      extras.extractProgress = extractProgressRef.current;
      extras.killerSnakeId = isDeadFlagRef.current ? killerIdRef.current : null;
      extras.deathElapsedMs = isDeadFlagRef.current ? nowMs() - deathTimeRef.current : 0;
      extras.killerName = killedByRef.current;
      extras.playerSkinId = authPlayer?.currentSkin ?? null;
      // Classic drag-to-steer canvas feedback (web GameCanvas.tsx:617-650)
      extras.steerViz = router.getSteerViz();
      // ISSUE-5 (owner 2026-12-05: "slight lag"): 60fps paint cap — on
      // 90/120Hz displays the full GPU picture rebuild ran up to 2x beyond
      // visual benefit. The render alpha is recomputed from the accumulator
      // on every buildFrame, so a skipped paint loses nothing (the next
      // paint interpolates from the CURRENT accumulator). Sim ticks are NOT
      // gated.
      // FIX (mirror bug): the predicate was INVERTED (`< 15.5`) — shouldPaint
      // was false on the very first frame (lastPaintAt = -1) and stayed false
      // forever, so the offline screen never painted at all. The web original
      // (GameCanvas.tsx, commit 920ba30d) uses `>= 15.5`: paint only when at
      // least 15.5ms have PASSED since the last paint (≤ ~64fps), with a
      // first-frame initialization so the cap can never block the first draw.
      const shouldPaint = lastPaintAt < 0 || nowMs() - lastPaintAt >= 15.5;
      if (shouldPaint) lastPaintAt = nowMs();
      if (shouldPaint) {
      const pic = rendererRef.current.buildFrame(
        state,
        cameraRef.current,
        sizeRef.current.width,
        sizeRef.current.height,
        extras,
        fontsRef.current,
      );
      // Imperative swap — no React state, no re-render (the website draws
      // inside ONE rAF with zero re-renders). Dispose the old picture once.
      if (swapPictureOnSurface(surfaceRef.current, pic)) {
        const prev = pictureRef.current;
        pictureRef.current = pic;
        if (prev && prev !== pic) (prev as { dispose?: () => void }).dispose?.();
      } else {
        // Surface not attached yet (first frames) — drop to avoid a leak.
        (pic as { dispose?: () => void }).dispose?.();
      }
      } // ── end shouldPaint (60fps paint cap)

      // ── Leaderboard every 1s (time-based — was 30 FRAMES, which at 120Hz
      //    re-sorted 500 snakes + committed a React list 4x/second) ──
      // FIX (mirror bug): the commit message said time-based but the code
      // still gated on `frameRef.current % 30` — at 120Hz that is 4 re-sorts
      // per second (the exact cost the web fix, 920ba30d, removed). Gate on
      // elapsed time instead, same as the web GameCanvas.
      frameRef.current++;
      if (now - lastBoardAt >= 1000) {
        lastBoardAt = now;
        const buf: LeaderEntry[] = [];
        for (const [, snake] of state.snakes) {
          if (!snake.alive) continue;
          buf.push({ name: snake.name, score: Math.floor(snake.score), isPlayer: snake.isPlayer });
        }
        buf.sort((a, b) => b.score - a.score);
        setLeaderboard(buf.slice(0, 10));
      }

      // ── Score HUD (throttled + change-gated — commits only when a value
      //    actually changed, mirroring the online screen's pushHud gate) ──
      if (now - lastHudAt >= HUD_UPDATE_MS) {
        const nextScore = Math.floor(state.player?.score ?? 0);
        const nextKills = killsRef.current;
        const mirror = hudMirrorRef.current;
        if (nextScore !== mirror.score || nextKills !== mirror.kills) {
          lastHudAt = now;
          mirror.score = nextScore;
          mirror.kills = nextKills;
          setHud({ score: nextScore, kills: nextKills });
        }
      }

      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    return () => {
      runningRef.current = false;
      appSub.remove();
      backSub.remove();
      fontsOff();
      setBoostActive(false);
      unlockAfterMatch();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arenaId]);

  // ── Touch steering lives entirely in the TouchRouter (src/lib/game/
  //    touch-input.ts) attached to the ROOT game view below with capture:
  //    () => true — the Boost/Extract buttons and the leaderboard are
  //    hit-tested BY RECT, so nothing can steal the responder lock.

  // ── Web build hardening (react-native-web): overscroll lock + DPR cap +
  //    desktop input layer (hover steering, hold-mouse boost, Space/Shift/B,
  //    WASD/arrows, E/right-mouse extract — web InputHandler parity). ──
  useEffect(() => {
    const removeViewport = installWebGameViewport();
    const detachInput = router.attachWebInput();
    return () => {
      removeViewport();
      detachInput();
    };
  }, [router]);

  // Desktop input ignores keys/mouse while the pause overlay or death modal
  // is open; capture is released there so their Pressables work again.
  useEffect(() => {
    const gated = paused || showDeathScreen;
    router.setWebInputBlocked(gated);
    router.captureEnabled = !gated;
  }, [router, paused, showDeathScreen]);

  // ── Web TAB-1 fallback: browsers suspend requestAnimationFrame when the
  //    tab is hidden, which froze the arena on tab switch. A 1s setInterval
  //    advances the same fixed-step simulation in real time while hidden
  //    (web GameCanvas.tsx:341-400 runBackgroundTicks parity). Ticks only —
  //    nothing paints while hidden. ──
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const bgTickMs = FIXED_DT * 1000;
    // PHASE-2 FREEZE FIX: cap the hidden-tab catch-up burst (web parity — the
    // old ~60 synchronous ticks per 1s fire = 0.3-1.5s of blocking JS; ≤10
    // keeps the sim alive at 1/6 speed with bounded cost).
    const bgTicksPerFire = Math.min(10, Math.max(1, Math.round(1000 / bgTickMs)));
    let bgInterval: ReturnType<typeof setInterval> | null = null;
    const runBackgroundTicks = () => {
      if (pausedRef.current || !runningRef.current) return;
      const gs = stateRef.current;
      if (!gs) return;
      // Player cannot steer or boost while hidden — the snake continues on
      // its last course at normal speed (web parity).
      const hiddenInput = { targetAngle: controlRef.current.targetAngle, boosting: false };
      for (let i = 0; i < bgTicksPerFire; i++) {
        const killEvents = gameTick(gs, hiddenInput, FIXED_DT);
        if (gs.player) {
          for (const ev of killEvents) {
            if (ev.killerId === gs.player.id) killsRef.current++;
            if (ev.victimId === gs.player.id) {
              killedByRef.current = ev.killerName;
              killerIdRef.current = ev.killerId;
            }
          }
          if (gs.player.score > highScoreRef.current) {
            highScoreRef.current = Math.floor(gs.player.score);
            pendingHighScoreRef.current = highScoreRef.current; // flushed once per interval fire (below)
          }
          if (!gs.player.alive && !isDeadFlagRef.current) {
            isDeadFlagRef.current = true;
            deathTimeRef.current = nowMs();
            deathBannerDoneRef.current = false;
            setIsDead(true);
            setFinalScore(gs.player.score);
            setKilledByName(killedByRef.current);
            router.resetHolds();
          }
        }
        if (gs.foods.length < gs.arenaConfig.initialFoodTarget) seedInitialFood(gs);
      }
      // PHASE-2 I/O FIX: one storage write per interval fire max (was per tick).
      if (pendingHighScoreRef.current !== null) {
        try { storage.setItem(highScoreKey, String(pendingHighScoreRef.current)); } catch { /* ignore */ }
        pendingHighScoreRef.current = null;
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (!bgInterval) bgInterval = setInterval(runBackgroundTicks, 1000);
      } else {
        // Back in the foreground: hand control back to the RAF loop cleanly.
        if (bgInterval) {
          clearInterval(bgInterval);
          bgInterval = null;
        }
        lastTimeRef.current = 0;
        accumulatorRef.current = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.hidden) bgInterval = setInterval(runBackgroundTicks, 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (bgInterval) clearInterval(bgInterval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, highScoreKey]);

  // Keep the screen awake during the match
  KeepAwake.useKeepAwake();

  // Web light-mode HUD overrides (globals.css html.light — game-screen subset:
  // Extract pill, death modal surfaces/text). The match canvas itself stays
  // dark in both themes on the web (bg-[#0a0a0f] hardcoded) — app mirrors that.
  const lightHUD = settings.theme === 'light';

  // Router rects (page coordinates — the root view is fullscreen at 0,0).
  // Recomputed every render; the TouchRouter reads them at EVENT time.
  router.config.scheme = settings.controlScheme;
  router.captureEnabled = !paused && !showDeathScreen;
  router.config.rects.boost = { x: 12 + insets.left, y: windowSize.height - 32 - insets.bottom - 112, w: 52, h: 52 };
  router.config.rects.extract = { x: 12 + insets.left, y: windowSize.height - 32 - insets.bottom - 52, w: 52, h: 52 };
  // Minimap zoom hit — web hud.ts handleMinimapClick geometry: the 18px
  // visual button sits at the panel's bottom-right corner (center mx+108,
  // my+108); the 44px hit area is a square rect on that same center.
  // Web hud.ts:59-78 — the 44px tap circle is centered ON the 18px button
  // at (mx+108, my+108) from the panel origin (mx = 12+inset), i.e.
  // inset+120 — not inset+108 (which drops the 12px MAP_PAD).
  router.config.rects.minimapZoom = { x: insets.left + 98, y: insets.top + 98, w: 44, h: 44 };
  router.config.rects.minimapBlock = { x: insets.left + 12, y: insets.top + 12, w: 120, h: 120 };
  router.config.rects.joystick =
    settings.controlScheme === 'joystick'
      ? joystickRect(settings.joystickSide, windowSize.width, windowSize.height, insets)
      : null;
  // ── LEADERBOARD BLOCK FIX (2026-12-03, owner field report) ──────────────
  // The old 280px-tall `blocked` rect covered the right ~162px of the screen.
  // In LANDSCAPE (~852×393) it spanned y≈44→324 — the bottom-RIGHT joystick
  // rect (y≈209-289, joystickRect side='right') sat FULLY inside it, so the
  // right joystick was completely dead and every boost tap on the right half
  // was swallowed ("boost only works on left side" — classic + joystick +
  // landscape). Owner spec: boost works on the ENTIRE screen except the
  // minimap and the Boost/Extract buttons. The offline board has no toggle
  // halves (nothing interactive), so the block is removed entirely.
  router.config.rects.blocked = EMPTY_BLOCKED;

  // WEB PREVIEW self-healing: remount the Skia surface when the browser drops
  // the WebGL context (no-op on native).
  const skiaRemountKey = useSkiaSurfaceWatchdog({
    surfaceRef: surfaceRef as MutableRefObject<unknown>,
    enabled: true,
  });

  // ── View ─────────────────────────────────────────────────────────────────
  return (
    <View
      ref={gameRootRef}
      style={[styles.fill, WEB_TOUCH_NONE]}
      onLayout={(e) => {
        windowSize.width = e.nativeEvent.layout.width;
        windowSize.height = e.nativeEvent.layout.height;
        refreshViewOrigin();
      }}
      {...router.panHandlers()}
    >
      {/* GPU world — imperative <SkiaPictureView>: the loop swaps pictures
          with ZERO React re-renders (web parity: one rAF, no state).
          Web-only: the key remounts the surface on WebGL context loss. */}
      <SkiaPictureView
        key={`world-${skiaRemountKey}`}
        ref={surfaceRef}
        style={StyleSheet.absoluteFill}
        onLayout={(e) => {
          sizeRef.current = {
            width: e.nativeEvent.layout.width,
            height: e.nativeEvent.layout.height,
          };
        }}
      />

      {/* Top-right: Best Ever + Leaderboard (web GameCanvas parity) */}
      {!isDead || showDeathScreen ? (
        <View style={[styles.boardWrap, { top: insets.top + 12 }]} pointerEvents="none">
          <View style={styles.bestPill}>
            <Text style={styles.bestLabel}>Best Ever</Text>
            <Text style={styles.bestValue}>
              {displayHighScore.toLocaleString()}
              <Text style={styles.bestValueUnit}> score</Text>
            </Text>
          </View>
          <View style={styles.board}>
            <Text style={styles.boardTitle}>Leaderboard</Text>
            {leaderboard.map((entry, i) => (
              <View key={`${entry.name}-${i}`} style={[styles.boardRow, entry.isPlayer && styles.boardRowSelf]}>
                <Text style={[styles.boardName, entry.isPlayer && styles.boardNameSelf]}>
                  {i + 1}. {i === 0 && (leaderboard.length < 2 || entry.score > leaderboard[1]!.score) ? '👑' : ''}
                  {entry.name}
                </Text>
                <Text style={styles.boardScore}>{entry.score}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* NO top-center arena banner — the web GameCanvas offline branch has
          none (verified live 390x844: web renders no banner element). */}

      {/* Score box bottom-center (web hud.ts:212-225) */}
      <View
        style={[styles.scoreBox, { bottom: 12 + Math.max(insets.bottom, 28) }]}
        pointerEvents="none"
      >
        <View style={styles.scoreBoxInner}>
          <Text style={styles.scoreBoxText}>Score {hud.score.toLocaleString()}</Text>
        </View>
      </View>

      {/* Kills box bottom-right (web hud.ts:229-242 — the canvas HUD
          persists while dead on the web, so no isDead gate here) */}
      <View
        style={[styles.killsBox, { right: 12 + insets.right, bottom: 18 + Math.max(insets.bottom, 28) }]}
        pointerEvents="none"
      >
        <Text style={styles.killsBoxLabel}>Kills</Text>
        <Text style={styles.killsBoxValue}>{hud.kills}</Text>
      </View>

      {/* Controls: joystick scheme (web TouchControls parity — the joystick
          sits right of the buttons when on the left, or bottom-right) */}
      {settings.controlScheme === 'joystick' ? (
        <JoystickSide ref={joystickRef} side={settings.joystickSide} insets={insets} />
      ) : null}

      {/* Boost / Extract buttons — ALWAYS bottom-left, Boost stacked ABOVE
          Extract (web TouchControls.tsx:197-253 parity, 52px rounded squares).
          VISUAL ONLY — every touch is hit-tested by the TouchRouter with
          press-and-hold per identifier (the router checks isDead via
          resetHolds on death, so holds never latch through the banner). */}
      <View
        style={[styles.actionButtons, { left: 12 + insets.left, bottom: 32 + insets.bottom }]}
        pointerEvents="none"
      >
        <View
          style={[
            styles.boostBtn,
            isDead && styles.actionBtnDisabled,
            boostPressed && !isDead ? styles.boostBtnPressed : null,
          ]}
        >
          <ZapIcon size={16} color={isDead ? 'rgba(255,255,255,0.2)' : '#fb923c'} />
          <Text style={[styles.boostBtnText, isDead && styles.actionBtnTextDisabled]}>Boost</Text>
        </View>
        <View
          style={[
            styles.extractBtn,
            isDead && styles.actionBtnDisabled,
            extractPressed && !isDead ? styles.extractBtnPressed : null,
            lightHUD && !isDead ? styles.extractBtnLight : null,
          ]}
        >
          <CircleDotIcon size={16} color={isDead ? 'rgba(255,255,255,0.2)' : lightHUD ? '#92400e' : '#fbbf24'} />
          <Text style={[styles.extractBtnText, isDead && styles.actionBtnTextDisabled, lightHUD && !isDead ? styles.extractBtnTextLight : null]}>
            {extractProgress > 0 ? `${Math.round(extractProgress * 100)}%` : 'Extract'}
          </Text>
        </View>
      </View>

      {/* Minimap zoom hit zone is handled by the TouchRouter rect (44px,
          web hud.ts handleMinimapClick parity) — no Pressable here. */}

      {/* Pause overlay (app backgrounded / manual) */}
      {paused && !isDead ? (
        <Pressable
          style={styles.overlay}
          onPress={() => {
            pausedManualRef.current = false;
            pausedRef.current = false;
            setPaused(false);
            lastTimeRef.current = 0;
            accumulatorRef.current = 0;
          }}
        >
          <Text style={styles.overlayTitle}>PAUSED</Text>
          <Text style={styles.overlayHint}>Tap to resume</Text>
        </Pressable>
      ) : null}

      {/* Eliminated banner (5s) — web GameCanvas renderer.ts:184-229 port:
          pulsing red wash + 56px dark bar + 3px accent + bold 20px text.
          The killer name is NOT in the banner (web shows it as a red label
          glued above the killer snake — the renderer already draws it). */}
      {isDead && !showDeathScreen ? (
        <OfflineEliminatedBanner />
      ) : null}

      {/* Death modal (after 5s banner) — web GameCanvas.tsx:883-948 exact
          card: 300px #111118/95 r16 p-2.5, Skull 16px + 14px title, killer
          box, 2x2 stat grid, sentence-case Play Again (bg-red-600) +
          Back to Arena (bg-white/5 + LogOut icon). */}
      {showDeathScreen && isDead ? (
        <View style={styles.deathBackdrop} pointerEvents="box-none">
          <View style={[styles.deathModal, lightHUD ? styles.deathModalLight : styles.deathModalDarkShadow]}>
            <View style={styles.deathTitleRow}>
              <SkullIcon size={16} color={lightHUD ? '#b91c1c' : '#ef4444'} />
              <Text style={[styles.deathTitle, lightHUD ? styles.deathTitleLight : null]}>ELIMINATED</Text>
            </View>

            {killedByName ? (
              <View style={[styles.killerBox, lightHUD ? styles.killerBoxLight : null]}>
                <Text style={[styles.killerLabel, lightHUD ? styles.killerLabelLight : null]}>Killed by</Text>
                <View style={styles.killerRow}>
                  <View style={[styles.killerAvatar, lightHUD ? styles.killerAvatarLight : null]}>
                    <Text style={{ fontSize: 16 }}>🤖</Text>
                  </View>
                  <Text style={[styles.killerName, lightHUD ? styles.killerNameLight : null]}>{killedByName}</Text>
                </View>
              </View>
            ) : (
              <View style={[styles.killerBox, lightHUD ? styles.killerBoxLight : null]}>
                <Text style={[styles.killerNamePlain, lightHUD ? styles.killerNamePlainLight : null]}>Hit the arena boundary</Text>
              </View>
            )}

            <View style={styles.statsGrid}>
              <View style={[styles.statCell, lightHUD ? styles.statCellLight : null]}>
                <Text style={[styles.statLabel, lightHUD ? styles.statLabelLight : null]}>Score</Text>
                <Text style={[styles.statValue, lightHUD ? styles.statValueLight : null]}>
                  {Math.floor(finalScore || stateRef.current?.player?.score || 0).toLocaleString('en-US')}
                </Text>
              </View>
              <View style={[styles.statCell, lightHUD ? styles.statCellLight : null]}>
                <Text style={[styles.statLabel, lightHUD ? styles.statLabelLight : null]}>Kills</Text>
                <Text style={[styles.statValue, lightHUD ? styles.statValueLight : null]}>{killsRef.current}</Text>
              </View>
            </View>

            <View style={styles.deathActions}>
              <Pressable
                style={({ pressed }) => [styles.playAgainBtn, pressed && styles.pressedScale]}
                onPress={handleRespawn}
              >
                <Text style={styles.playAgainText}>Play Again</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressedScale, lightHUD ? styles.backBtnLight : null]}
                onPress={onExit}
              >
                <LogOutIcon size={14} color={lightHUD ? '#334155' : 'rgba(255,255,255,0.7)'} />
                <Text style={[styles.backBtnText, lightHUD ? styles.backBtnTextLight : null]}>Back to Arena</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

// ─── Virtual joystick (web TouchControls VirtualJoystick parity) ────────────
// Fixed 80px base (radius 40), 32px knob (radius 16), 6px dead zone. The
// angle is set ON TOUCH START (web handleStart → updateKnob) and updated on
// move; releasing resets the knob but keeps the last angle (web sends
// virtualAngle=null → the previous heading persists).

// Knob colors (web TouchControls.tsx:130-173): idle WHITE, active CYAN
// #22d3ee with a cyan glow.
const JOYSTICK_KNOB_IDLE_BG = 'rgba(255,255,255,0.85)';
const JOYSTICK_KNOB_ACTIVE_BG = '#22d3ee';

/** Visual-only joystick — ALL touch handling is done by the TouchRouter
 *  (joystick rect hit-test, 40px clamp, 6px dead zone, angle set ON START);
 *  this component renders the knob via an imperative handle (no second
 *  responder, no parent re-renders). */
const JoystickSide = React.forwardRef<JoystickHandle, {
  side: 'left' | 'right';
  insets: { left: number; right: number; bottom: number };
}>(function JoystickSide({ side, insets }, ref) {
  // Web TouchControls.tsx:158 — 0.12s ease-out return on release.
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
            easing: (t) => 1 - (1 - t) * (1 - t),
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
        <View
          style={[
            styles.joystickKnob,
            active ? styles.joystickKnobActive : null,
            { transform: knobAnim.getTranslateTransform() },
          ]}
        />
      </View>
    </View>
  );
});

/** PERF WATCHDOG live step-down: shrink the arena to `target` bots by
 *  deleting the SURPLUS of non-ranked, farthest-from-player bots (ranked
 *  leaderboard giants and near-field bots stay). Also shrinks arenaConfig
 *  botMix so respawnDeadBots refills to the NEW target only. Returns the
 *  number of bots actually removed. */
function applyBotPopulation(state: GameState, target: number, currentTarget: number): number {
  const alive: { id: string; dSq: number; ranked: boolean }[] = [];
  const px = state.player?.path.headX ?? 0;
  const py = state.player?.path.headY ?? 0;
  for (const [id, s] of state.snakes) {
    if (!s.isBot || !s.alive) continue;
    const ranked = getBotData(id)?.type === 'ranked';
    const dx = s.path.headX - px;
    const dy = s.path.headY - py;
    alive.push({ id, dSq: dx * dx + dy * dy, ranked });
  }
  const aliveBots = alive.length;
  if (aliveBots <= target) {
    // Population already at/below target (bots died recently) — just shrink
    // the mix so respawn fills to the new target only.
    const base = state.arenaConfig;
    const scaledMix = scaleBotMix(base.botMix, target);
    if (scaledMix !== base.botMix) state.arenaConfig = { ...base, botMix: scaledMix };
    return 0;
  }
  const removable = alive.filter((b) => !b.ranked).sort((a, b) => b.dSq - a.dSq);
  let toRemove = aliveBots - target;
  for (const b of removable) {
    if (toRemove <= 0) break;
    removeBot(b.id);
    state.snakes.delete(b.id);
    toRemove--;
  }
  const base = state.arenaConfig;
  const scaledMix = scaleBotMix(base.botMix, target);
  if (scaledMix !== base.botMix) state.arenaConfig = { ...base, botMix: scaledMix };
  return currentTarget - target;
}

// ─── Styles ──────────────────────────────────────────────────────────────────

// Web renderer.ts:184-229 drawEliminatedBanner — identical to the online
// GameScreen banner (offline web uses the same canvas function).
function OfflineEliminatedBanner() {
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
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#ef4444', opacity: washOpacity }]} />
      <Animated.View style={[styles.elimBar, { opacity: Animated.multiply(fade, 0.88) }]}>
        <Text style={styles.elimText}>ELIMINATED</Text>
      </Animated.View>
      <Animated.View style={[styles.elimAccent, { opacity: fade }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.gameBg },
  boardWrap: { position: 'absolute', right: 12, width: 128, gap: 6 }, // web w-32 (128px)
  bestPill: {
    backgroundColor: 'rgba(0,0,0,0.1)', // web bg-black/10
    borderRadius: 8,
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
  }, // web has NO border on the Best Ever pill
  bestLabel: {
    color: 'rgba(251,191,36,0.8)',
    fontSize: 8,
    textAlign: 'center',
    lineHeight: 12,
    fontFamily: monoFamily('400'), // web font-mono
  },
  bestValue: {
    color: '#fbbf24',
    fontSize: 9, // web text-[9px]
    fontWeight: '700', // web font-bold
    textAlign: 'center',
    lineHeight: 11.25, // web leading-tight (1.25 × 9px)
    fontFamily: monoFamily('700'),
  },
  bestValueUnit: {
    color: '#fbbf24',
    fontSize: 9,
    fontWeight: '400', // web font-normal on the unit span
    opacity: 0.6, // web opacity-60
    fontFamily: monoFamily('400'),
  },
  board: {
    backgroundColor: 'rgba(0,0,0,0.1)', // web bg-black/10
    borderRadius: 8, // web rounded-lg
    padding: 6, // web p-1.5
    maxHeight: 240, // web max-h-60
    overflow: 'hidden',
  }, // web has NO border on the leaderboard panel
  boardTitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 9,
    textAlign: 'center',
    marginBottom: 4, // web mb-1
    lineHeight: 13.5, // web text-[9px] default line-height
    fontFamily: monoFamily('400'), // web font-mono
  },
  boardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4, // web px-1
    paddingVertical: 0, // web py-0
    borderRadius: 4, // web rounded
  },
  boardRowSelf: { backgroundColor: 'rgba(34,197,94,0.1)' }, // web bg-green-500/10
  boardName: {
    color: 'rgba(255,255,255,0.8)', // web text-white/80
    fontSize: 9,
    flex: 1,
    fontFamily: MONO_FONT,
    lineHeight: 13.5, // web text-[9px] row line-height
    textShadowColor: 'rgba(0,0,0,0.9)', // web textShadow 0 1px 2px
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  boardNameSelf: { color: '#4ade80', fontWeight: '700' }, // web font-bold
  boardScore: {
    color: '#7dd3fc',
    fontSize: 9,
    fontWeight: '700', // web font-bold
    fontFamily: monoFamily('700'),
    lineHeight: 13.5,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  // Score box bottom-center (web hud.ts:212-225)
  scoreBox: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  scoreBoxInner: {
    minWidth: 120,
    height: 32,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    justifyContent: 'flex-end', // web fillText baseline-bottom at box top+26 → text sits LOW (6px above box bottom)
    paddingBottom: 6,
    paddingHorizontal: 14,
  },
  scoreBoxText: {
    color: '#ffffff',
    fontSize: 10, // web hud.ts:216 — bold 10px monospace
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // Kills box bottom-right (web hud.ts:229-242)
  killsBox: {
    position: 'absolute',
    width: 100,
    height: 28,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  // web hud.ts:239/243 — label RIGHT edge at box left+48 (fillText right-align
  // at cw-krPad-52), value right edge at box right-10; both vertical-middle.
  killsBoxLabel: {
    position: 'absolute',
    right: 52,
    top: 0,
    bottom: 0,
    lineHeight: 28,
    color: '#a0a0a0',
    fontSize: 9,
    fontFamily: MONO_FONT,
  },
  killsBoxValue: {
    position: 'absolute',
    right: 10,
    top: 0,
    bottom: 0,
    lineHeight: 28,
    color: '#f87171',
    fontSize: 10,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  actionButtons: { position: 'absolute', flexDirection: 'column', gap: 8 },
  actionBtnDisabled: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderColor: 'rgba(255,255,255,0.1)',
  },
  // Press feedback (web TouchControls active:scale-95 + hover 25%/40% parity)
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
  actionBtnTextDisabled: { color: 'rgba(255,255,255,0.2)' },
  boostBtn: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: 'rgba(249,115,22,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  extractBtn: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boostBtnText: { color: '#fb923c', fontSize: 10, fontWeight: '700', lineHeight: 10, fontFamily: sansFamily('700') }, // web font-bold (SANS — button has no font-mono), leading-none
  extractBtnText: { color: '#fbbf24', fontSize: 10, fontWeight: '700', lineHeight: 10, fontFamily: sansFamily('700') },
  // Web light theme (globals.css html.light .bg-amber-500\/15): the Extract
  // pill becomes a light badge — Boost (bg-orange-500/15) has NO light rule.
  extractBtnLight: { backgroundColor: '#fef3c7', borderColor: '#fcd34d' },
  extractBtnTextLight: { color: '#92400e' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5,8,15,0.72)',
    gap: 12,
    padding: 24,
  },
  overlayTitle: { color: '#ffffff', fontSize: 26, fontWeight: '900', letterSpacing: 4 },
  overlayHint: { color: 'rgba(255,255,255,0.6)', fontSize: 13 },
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
  // Web GameCanvas.tsx:883-948 death card: 300px, #111118/95, r16, p-2.5
  // (10px), gap-2 (8px), shadow-2xl, no dim backdrop (like the online card).
  deathBackdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  deathModal: {
    width: 300,
    maxWidth: '92%',
    backgroundColor: 'rgba(17,17,24,0.95)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 10,
    gap: 8,
    alignItems: 'center',
  },
  deathTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deathTitle: { color: '#ef4444', fontSize: 14, fontWeight: '700', letterSpacing: 0.35, lineHeight: 20 }, // web text-sm font-bold tracking-wide (lh 20)
  // Web light theme (html.light .va-death-modal block + .text-red-500 rule):
  deathModalDarkShadow: { shadowColor: '#000000', shadowOpacity: 0.25, shadowOffset: { width: 0, height: 25 }, shadowRadius: 50 }, // web shadow-2xl
  deathModalLight: {
    backgroundColor: '#ffffff',
    borderColor: '#fca5a5',
    shadowColor: '#dc2626',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 20 },
    shadowRadius: 45,
  },
  deathTitleLight: { color: '#b91c1c', fontWeight: '800' },
  killerBox: {
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    gap: 6,
  },
  killerLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: monoFamily('400'), textTransform: 'uppercase', letterSpacing: 0.55, lineHeight: 16.5 }, // web tracking-wider 0.05em, lh 16.5
  killerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  killerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  killerName: { color: '#ffffff', fontSize: 14, fontWeight: '700', lineHeight: 20 }, // web text-sm lh 20
  killerNamePlain: { color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20 },
  killerBoxLight: { backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fee2e2' },
  killerLabelLight: { color: '#475569', fontWeight: '600' },
  killerAvatarLight: { backgroundColor: '#fee2e2' },
  killerNameLight: { color: '#0f172a' },
  killerNamePlainLight: { color: '#475569', fontWeight: '600' },
  statsGrid: { width: '100%', flexDirection: 'row', gap: 8 },
  statCell: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  }, // web stat card: block flow — label lh 15 + value lh 24, NO gap
  statLabel: { color: 'rgba(255,255,255,0.4)', fontSize: 10, fontFamily: monoFamily('400'), textTransform: 'uppercase', lineHeight: 15 },
  statValue: { color: '#ffffff', fontSize: 16, fontWeight: '700', fontFamily: monoFamily('700'), lineHeight: 24 },
  statCellLight: { backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fee2e2' },
  statLabelLight: { color: '#475569', fontWeight: '600' },
  statValueLight: { color: '#0f172a' },
  deathActions: { width: '100%', gap: 8, marginTop: 4 },
  playAgainBtn: {
    width: '100%',
    backgroundColor: '#dc2626',
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#dc2626',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  playAgainText: { color: '#ffffff', fontWeight: '700', fontSize: 14, lineHeight: 20 }, // web text-sm lh 20
  backBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8, // web gap-2
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingVertical: 8,
    borderRadius: 12,
  },
  backBtnText: { color: 'rgba(255,255,255,0.7)', fontSize: 14, fontFamily: monoFamily('400'), lineHeight: 20 }, // web font-mono text-sm lh 20
  backBtnLight: { backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }, // html.light .va-death-modal button.bg-white/5
  // NOTE: use rgb() form — '#334155' exactly equals the DARK sheetBorder
  // token, and ui.tsx's theme-var rewrite would turn it into
  // var(--nm-sheetBorder) → #FDE68A in light mode.
  backBtnTextLight: { color: 'rgb(51,65,85)' },
  pressedScale: { transform: [{ scale: 0.98 }] },
  // Virtual joystick — web TouchControls.tsx:130-173 parity: dark base ring,
  // idle knob WHITE, active knob CYAN #22d3ee with a cyan glow.
  joystickWrap: { position: 'absolute' },
  joystickBase: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  joystickBaseActive: {
    // Web keeps the white/0.18 border when active — only the glow changes.
    shadowColor: '#22d3ee',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  joystickKnob: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: JOYSTICK_KNOB_IDLE_BG,
    borderColor: 'rgba(255,255,255,0.4)',
    borderWidth: 2,
    left: 24,
    top: 24,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  joystickKnobActive: {
    // Web active knob: radial #22d3ee→#0891b2 (flat #0891b2-ish midpoint to
    // avoid an extra svg import — the tone shift reads identically at 32px).
    backgroundColor: '#1591ae',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});

export default OfflineGameScreen;
