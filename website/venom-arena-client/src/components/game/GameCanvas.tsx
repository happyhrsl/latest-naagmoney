'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Skull, LogOut } from 'lucide-react';
import { createExtractionState, updateExtractionProgress, drawExtractRing } from '@/lib/snake/extraction';
import { createInitialState, gameTick, respawnPlayer, seedInitialFood, queryVisibleFoods, type PlayerSkinOverride } from '@/lib/snake/engine';
import { createCamera, updateCameraInterpolated, getViewport } from '@/lib/snake/camera';
import { SkinAtlasManager, DEFAULT_SKINS } from '@/lib/snake/atlas';
import { getPlayerSkinAsset, registerSkinAsset, registerDefaultSkins } from '@/lib/snake/skin-registry';
import { type GameState, type Camera, type Viewport } from '@/lib/snake/types';
import { FIXED_DT, resolveOfflineBotTarget, scaleBotMix } from '@/lib/snake/config';
import { drawEliminatedBanner } from './renderer';
import { renderSnakeAtlas, renderSnakeFallback, beginRenderFrameWithDpr, computeBodyWalkMirror } from './render-snake-atlas';
import { cleanupDeadSnakeParticles, renderBackground, renderHUD, handleMinimapClick, resetMinimapZoom } from './hud';
import { initSafeAreaTracking } from './safe-area';
import { InputHandler } from './input';
import { TouchControls } from './TouchControls';
import { useAndroidBackExit } from './use-android-back';
import { useLandscapeRotation } from './use-landscape-rotation';
import { useWakeLock } from './use-wake-lock';
import { SEGMENT_SPACING } from '@/lib/snake/config';
import { useAuth } from '@/components/providers/auth-provider';
import { renderDpr, getSettings, subscribeSettings } from '@/lib/settings';
import { playSfx, unlockAudio, setBoostActive } from '@/lib/audio';


// ─── Props ───────────────────────────────────────────────────────────────────

interface GameCanvasProps {
  onExit?: () => void;
  arenaId?: string;
  mode: 'offline' | 'online';
  playerName?: string;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function GameCanvas({
  onExit,
  arenaId,
  mode,
  playerName,
}: GameCanvasProps) {
  // ── Player skin (read from auth + localStorage) ──
  const { player: authPlayer } = useAuth();

  // P0 FIX: Stabilize auth values as refs so the game useEffect doesn't
  // re-initialize (resetting the entire game) when authPlayer reference changes.
  // Previously, any auth refresh during gameplay killed the game.
  const authSkinRef = useRef(authPlayer?.currentSkin ?? 'skin-viper-green');
  const authNameRef = useRef(authPlayer?.name || 'Player');
  // Note: ref sync moved to useEffect to avoid lint "ref-during-render" rule
  useEffect(() => {
    if (authPlayer?.currentSkin) authSkinRef.current = authPlayer.currentSkin;
    if (authPlayer?.name) authNameRef.current = authPlayer.name;
  });
  const gameStateRef = useRef<GameState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1.0 });
  const inputRef = useRef<InputHandler | null>(null);
  const animFrameRef = useRef<number>(0);
  // Refs for props that change identity/value on every render but should NOT
  // re-trigger the game loop useEffect. onExit is a new arrow function every
  // render (page.tsx: onExit={() => handleExitGame()}). playerName comes from
  // auth player which refreshes periodically. Without refs, the useEffect
  // re-runs → game resets to score 0 mid-play. Same pattern as authPlayer
  // (line 47-49 comment: "Adding it here caused the game to reset").
  const onExitRef = useRef(onExit);
  const playerNameRef = useRef(playerName);
  onExitRef.current = onExit;
  playerNameRef.current = playerName;
  const lastTimeRef = useRef<number>(0);
  // ISSUE-5: last paint timestamp for the 60fps render cap (-1 = uninitialized)
  const lastPaintAtRef = useRef<number>(-1);
  const accumulatorRef = useRef<number>(0);
  const fpsCounterRef = useRef<{ frames: number; lastTime: number; fps: number }>({
    frames: 0,
    lastTime: 0,
    fps: 60,
  });

  // State
  const [isDead, setIsDead] = useState(false);
  const [showDeathScreen, setShowDeathScreen] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [leaderboard, setLeaderboard] = useState<{ name: string; score: number; isPlayer: boolean }[]>([]);
  const isDeadRef = useRef(false);
  const showDeathScreenRef = useRef(false);
  const deathTimeRef = useRef(0);
  //  the only reader, and that hint was removed as unnecessary clutter.)
  const leaderboardTimerRef = useRef(0);
  const killsRef = useRef(0);
  const killedByRef = useRef('');
  const killerIdRef = useRef('');
  const lastScoreRef = useRef(0);
  const highScoreRef = useRef(0);
  const [displayHighScore, setDisplayHighScore] = useState(0);

  // ── Death screen timer (5s elimination banner, then interactive modal) ──
  useEffect(() => {
    if (!isDead) {
      showDeathScreenRef.current = false;
      setShowDeathScreen(false);
      return;
    }
    if (showDeathScreenRef.current) return;
    const elapsed = performance.now() - deathTimeRef.current;
    const remaining = Math.max(0, 5000 - elapsed);
    const timer = setTimeout(() => {
      showDeathScreenRef.current = true;
      setShowDeathScreen(true);
    }, remaining);
    return () => clearTimeout(timer);
  }, [isDead]);

  // Atlas manager
  const atlasManagerRef = useRef<SkinAtlasManager | null>(null);

  // External boost state (from UI button)
  const externalBoostRef = useRef(false);
  // Mobile control scheme — read from settings + live-update on change.
  const [controlScheme, setControlScheme] = useState(() => getSettings().controlScheme);
  const controlSchemeRef = useRef(controlScheme);
  controlSchemeRef.current = controlScheme;

  // Android hardware Back button → exit the arena (no-op on web/iOS).
  useAndroidBackExit(onExit);

  // Landscape-in-match: CSS-rotation fallback (desktop preview + mobile web
  // where the native lock fails). Hook also tries native lock + fullscreen +
  // sets input.rotated so touch/mouse coords are translated through rotation.
  const landscapeRotate = useLandscapeRotation(inputRef);

  // FIX #5: keep the screen awake during gameplay (prevents phone sleep).
  useWakeLock(true);

  // Extraction progress tracking (shared logic)
  const extractionRef = useRef(createExtractionState());


  // ── Leaderboard updater ──

  const playerSnakeIdRef = useRef('');

  // Pre-allocated leaderboard buffer — reuses objects across updates (Issue #12)
  const lbBuf = useRef<{ name: string; score: number; isPlayer: boolean }[]>([]);
  const updateLeaderboard = useCallback((state: GameState) => {
    playerSnakeIdRef.current = state.player?.id ?? '';
    const buf = lbBuf.current;
    let count = 0;
    for (const [, snake] of state.snakes) {
      if (!snake.alive) continue;
      if (count < buf.length) {
        buf[count].name = snake.name;
        buf[count].score = Math.floor(snake.score);
        buf[count].isPlayer = snake.isPlayer;
      } else {
        buf.push({ name: snake.name, score: Math.floor(snake.score), isPlayer: snake.isPlayer });
      }
      count++;
    }
    // Sort top entries (only need top 10, but partial sort is complex)
    buf.length = count;
    buf.sort((a, b) => b.score - a.score);
    setLeaderboard(buf.slice(0, 10));
  }, []);

  // ── Respawn handler ──

  const handleRespawn = useCallback(() => {
    if (!gameStateRef.current) return;
    respawnPlayer(gameStateRef.current);
    isDeadRef.current = false;
    showDeathScreenRef.current = false;
    setShowDeathScreen(false);
    deathTimeRef.current = 0;
    killedByRef.current = '';
    killerIdRef.current = '';
    lastScoreRef.current = 0;
    setIsDead(false);
    setFinalScore(0);
  }, []);

  // ── Main effect: game loop ──

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Cache the 2D context once — getContext('2d') returns the same object
    // for the same canvas + type, but the function call itself has overhead at 60fps.
    const ctx = canvas.getContext('2d');

    // PERF: Cache parent dimensions — reading clientWidth/clientHeight
    // every frame forces a synchronous layout reflow.
    let _cachedW = 0;
    let _cachedH = 0;
    // Size canvas to fill parent
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      // FIX (mobile perf): cap DPR at 2 — raw devicePixelRatio (3.0 on many
      // phones) quadruples fill-rate for marginal visual gain.
      const dpr = renderDpr(); // shared cap; 1x in Performance Mode (settings)
      _cachedW = parent.clientWidth;
      _cachedH = parent.clientHeight;
      canvas.width = _cachedW * dpr;
      canvas.height = _cachedH * dpr;
      canvas.style.width = _cachedW + 'px';
      canvas.style.height = _cachedH + 'px';
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (inputRef.current) inputRef.current.updateRect();
    };

    resize();
    window.addEventListener('resize', resize);
    // FIX #3: ResizeObserver fires when the parent's CSS dimensions change
    // (landscape-in-match CSS rotation swaps width↔height). Without this the
    // canvas bitmap stays at portrait dims while CSS rotates it → player off-frame.
    const ro = new ResizeObserver(resize);
    const resizeTarget = canvas.parentElement;
    if (resizeTarget) ro.observe(resizeTarget);

    // ── Build atlas manager & pre-build default skins ──
    const atlasManager = new SkinAtlasManager();
    atlasManagerRef.current = atlasManager;
    for (const skin of DEFAULT_SKINS) {
      atlasManager.buildAtlas(skin);
    }
    // Register default skins in the skin registry so getSkinAsset() finds them
    registerDefaultSkins(DEFAULT_SKINS);

    // ── Resolve player's selected skin (from stabilized ref) ──
    const serverSkinId = authSkinRef.current;
    const playerSkinAsset = getPlayerSkinAsset(serverSkinId);

    // Build atlas for player's skin if it's not already a DEFAULT_SKIN
    if (!atlasManager.getAtlas(playerSkinAsset.id)) {
      atlasManager.buildAtlas(playerSkinAsset);
      registerSkinAsset(playerSkinAsset);
    }

    const skinOverride: PlayerSkinOverride = {
      skinId: playerSkinAsset.id,
      bodyColor: playerSkinAsset.bodyColor,
      headColor: playerSkinAsset.headColor,
      accentColor: playerSkinAsset.accentColor ?? '',
      pattern: playerSkinAsset.pattern,
      animation: playerSkinAsset.animation,
      rarity: playerSkinAsset.rarity,
    };

    // ── Init game state with player skin + real profile name (from stabilized ref) ──
    const resolvedName = playerNameRef.current || authNameRef.current || 'Player';
    gameStateRef.current = createInitialState(skinOverride, undefined, resolvedName, arenaId);
    // ── Enable bots (offline mode only — online will have its own bot system) ──
    // Bots are NOT spawned synchronously here (that blocked the main thread
    // for 500ms+ with 999 bots → blank screen). Instead, respawnDeadBots in
    // gameTick fills them in gradually at 8/tick ≈ 480/sec → full in ~2s.
    if (mode === 'offline') {
      gameStateRef.current.botsEnabled = true;
      // FIX BOT-SCALE (999→500 bots, owner directive: resolve the
      // population from a localStorage override (venom:bot-count) or a device
      // heuristic, then scale this session's arenaConfig botMix proportionally.
      // respawnDeadBots derives its target from the mix sum, so this is the
      // single lever for spawn + respawn + steady-state population. Desktop
      // with 8+ cores keeps the full 500; phones get 350.
      try {
        const { count } = resolveOfflineBotTarget();
        const base = gameStateRef.current.arenaConfig;
        const scaledMix = scaleBotMix(base.botMix as { predator: number; coiler: number; baiter: number; interceptor: number; grazer: number; trapper: number; ranked: number }, count);
        if (scaledMix !== base.botMix) {
          gameStateRef.current.arenaConfig = { ...base, botMix: scaledMix as typeof base.botMix };
        }
      } catch { /* heuristic unavailable — keep full mix */ }
    }
    cameraRef.current = createCamera(0, 0);
    isDeadRef.current = false;
    deathTimeRef.current = 0;
    leaderboardTimerRef.current = 0;
    killsRef.current = 0;
    extractionRef.current = createExtractionState();

    // Load highest ever score from localStorage (per arena, mode-specific key)
    const highScoreKey = `venom-high-score${mode === 'online' ? '-online' : ''}-${arenaId || 'default'}`;
    try {
      highScoreRef.current = parseInt(localStorage.getItem(highScoreKey) || '0', 10);
      setDisplayHighScore(highScoreRef.current);
    } catch { highScoreRef.current = 0; }

    // Input handler
    const input = new InputHandler(canvas);
    inputRef.current = input;
    input.setControlScheme(controlSchemeRef.current);

    // FIX OFF-18: offline pause — Escape (or P) freezes the simulation. The
    // rAF loop keeps rendering (so resize/orientation stays correct) but the
    // tick loop is skipped, so nothing moves, eats, or drains boost.
    const pausedRef = { current: false };
    const canPause = mode === 'offline';
    const onPauseKey = (e: KeyboardEvent) => {
      unlockAudio();
      if (!canPause) return;
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        pausedRef.current = !pausedRef.current;
      }
    };
    window.addEventListener('keydown', onPauseKey);

    input.attach();
    canvas.focus();

    // Live-update the scheme if the user changes it in Settings mid-match.
    const unsubSettings = subscribeSettings((s) => {
      setControlScheme(s.controlScheme);
      inputRef.current?.setControlScheme(s.controlScheme);
    });
    // Landscape-in-match is handled by the useLandscapeRotation hook.

    // Minimap zoom tap handler — FIX M4: 'click' never fires on touch because
    // input.ts preventDefault()s touchstart (kills the synthetic click).
    // 'pointerup' fires for BOTH mouse and touch.
    const onCanvasClick = (e: PointerEvent) => {
      unlockAudio();
      // Use toInternalPublic so the minimap click works in landscape CSS-rotation
      // mode. Without this, clicks on the minimap in landscape mode miss the
      // zoom button because the coordinates aren't rotated to canvas-internal space.
      const { x, y } = inputRef.current?.toInternalPublic(e.clientX, e.clientY) ?? { x: e.clientX - canvas.getBoundingClientRect().left, y: e.clientY - canvas.getBoundingClientRect().top };
      handleMinimapClick(x, y);
    };
    canvas.addEventListener('pointerup', onCanvasClick);

    // Reset minimap zoom on new game
    resetMinimapZoom();

    // T4-M5: track notch/home-indicator insets for the canvas HUD
    const cleanupSafeArea = initSafeAreaTracking();

    // ── Game loop ──
    let running = true;

    // ── FIX TAB-1: keep the offline simulation alive in background tabs ──
    // Browsers suspend requestAnimationFrame when the tab is hidden, which
    // froze the entire arena the moment the player switched tabs; the world
    // only resumed on return, which players read as a bug — a live .io arena
    // should keep running. A 1s setInterval (the hard minimum browsers allow
    // for hidden tabs) advances the same fixed-step simulation in real time
    // while hidden. Rendering is pointless while hidden (nothing paints), so
    // the interval runs ticks only and replicates the RAF loop's per-tick
    // bookkeeping (kills, death detection, high score) so the state is
    // consistent when the player comes back. Online mode is untouched — the
    // authoritative server keeps simulating regardless of tab visibility.
    const bgTickMs = FIXED_DT * 1000;
    const bgTicksPerFire = Math.max(1, Math.round(1000 / bgTickMs)); // ~60 ticks = 1s of sim
    let bgInterval: ReturnType<typeof setInterval> | null = null;
    const runBackgroundTicks = () => {
      if (pausedRef.current || !running) return;
      const gs = gameStateRef.current;
      if (!gs) return;
      // Player cannot steer or boost while the tab is hidden — the snake
      // continues on its last course at normal speed (matches online mode,
      // where your snake keeps moving with the last input during a drop).
      const hiddenInput = { ...input.getState(), boosting: false };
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
            try { localStorage.setItem(highScoreKey, String(highScoreRef.current)); } catch { /* ignore */ }
            setDisplayHighScore(highScoreRef.current);
          }
          if (!gs.player.alive && !isDeadRef.current) {
            isDeadRef.current = true;
            deathTimeRef.current = performance.now();
            setIsDead(true);
            setFinalScore(gs.player.score);
          }
        }
        if (gs.foods.length < gs.arenaConfig.initialFoodTarget) seedInitialFood(gs);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (mode === 'offline' && !bgInterval) bgInterval = setInterval(runBackgroundTicks, 1000);
      } else {
        // Back in the foreground: hand control back to the RAF loop cleanly.
        // Reset the clock so the loop doesn't try to catch up the time spent
        // hidden (the interval already simulated that time in real time).
        if (bgInterval) { clearInterval(bgInterval); bgInterval = null; }
        lastTimeRef.current = performance.now();
        accumulatorRef.current = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.hidden && mode === 'offline') bgInterval = setInterval(runBackgroundTicks, 1000);

    // ── Game loop ──
    const loop = (timestamp: number) => {
      if (!running) return;

      try {
      // FPS counter
      const fc = fpsCounterRef.current;
      fc.frames++;
      if (timestamp - fc.lastTime >= 1000) {
        fc.fps = fc.frames;
        fc.frames = 0;
        fc.lastTime = timestamp;
      }

      if (!ctx) {
        animFrameRef.current = requestAnimationFrame(loop);
        return;
      }

      const w = _cachedW || (canvas.parentElement ? canvas.parentElement.clientWidth : canvas.width);
      const h = _cachedH || (canvas.parentElement ? canvas.parentElement.clientHeight : canvas.height);
      const now = performance.now();
      const inputState = input.getState();

      // ── Frame elapsed (for extraction progress) ──
      const prevFrameTime = lastTimeRef.current || timestamp;
      const frameElapsed = Math.min(timestamp - prevFrameTime, 100);

      // ── External boost: wire UI button into input handler ──
      input.externalBoost = externalBoostRef.current;

      // ── Guard: game state must exist ──
      const gameState = gameStateRef.current;
      if (!gameState) {
        animFrameRef.current = requestAnimationFrame(loop);
        return;
      }

      // ── Extraction progress tracking (shared) ──
      // FIX EXTRACT-JITTER: measure the snake's ACTUAL smoothed heading
      // (post-turn-rate), not the raw mouse-derived target angle. A stationary
      // mouse near the screen center wobbles the raw angle past the reset
      // threshold whenever the camera catches up after a frame drop — the ring
      // kept snapping back to 0% ("moving front and back"). The smoothed
      // heading only changes when the snake PHYSICALLY turns, and it is the
      // same signal the online server validates against.
      updateExtractionProgress(
        extractionRef.current, input.isExtracting(), isDeadRef.current,
        gameState.player?.alive ? gameState.player.angle : inputState.targetAngle,
        frameElapsed, () => {
          playSfx('cash');
          onExitRef.current?.();
        },
      );

      // Dismiss controls on first input

      // ────────────────────────────────────────────────────────────────────
      // GAME LOOP — full local simulation with P0 render interpolation
      // ────────────────────────────────────────────────────────────────────

      // PERF FIX: Raised max ticks from 2→6 and accumulator cap from 2→6.
      // The old cap of 2 directly coupled snake speed to framerate:
      // 45fps = 75% speed, 30fps = 50% speed. Now the snake catches up
      // after frame drops. 6 ticks max = 100ms of physics = 6px movement,
      // which is visually indistinguishable from normal (no noticeable jump).
      if (lastPaintAtRef.current < 0) lastPaintAtRef.current = timestamp;
      if (lastTimeRef.current === 0) {
        lastTimeRef.current = timestamp;
      }
      const elapsed = Math.min(timestamp - lastTimeRef.current, 100);
      lastTimeRef.current = timestamp;
      accumulatorRef.current += elapsed;

      const tickMs = FIXED_DT * 1000;
      const maxAccum = tickMs * 6;
      if (accumulatorRef.current > maxAccum) accumulatorRef.current = maxAccum;

      let ticksThisFrame = 0;
      const maxTicks = 6;
      // FIX OFF-18: paused — hold simulation (accumulator capped, nothing ticks)
      while (!pausedRef.current && accumulatorRef.current >= tickMs && ticksThisFrame < maxTicks) {
        const killEvents = gameTick(gameState, inputState, FIXED_DT);
        accumulatorRef.current -= tickMs;

        // Track player kills + detect who killed the player
        if (gameState.player) {
          if (gameState.player.score > lastScoreRef.current) {
            playSfx('eat');
          }
          lastScoreRef.current = gameState.player.score;

          for (const ev of killEvents) {
            if (ev.killerId === gameState.player.id) {
              killsRef.current++;
              playSfx('kill');
            }
            if (ev.victimId === gameState.player.id) {
              killedByRef.current = ev.killerName;
              killerIdRef.current = ev.killerId;
            }
          }
          // Track high score (per arena, mode-specific key)
          if (gameState.player.score > highScoreRef.current) {
            highScoreRef.current = Math.floor(gameState.player.score);
            try { localStorage.setItem(highScoreKey, String(highScoreRef.current)); } catch { /* ignore */ }
            setDisplayHighScore(highScoreRef.current);
          }
        }

        // Check player death
        if (gameState.player && !gameState.player.alive && !isDeadRef.current) {
          isDeadRef.current = true;
          deathTimeRef.current = performance.now();
          setIsDead(true);
          setFinalScore(gameState.player.score);
          playSfx('death');
          for (const [sid, s] of gameState.snakes) {
            if (!s.alive) cleanupDeadSnakeParticles(sid);
          }
        }
        ticksThisFrame++;
      }

      // AUDIO-BOOST: the continuous boost SFX follows the local snake's
      // EFFECTIVE boosting state (the engine applies the score gate, so
      // player.boosting is exactly what the renderer shows). setBoostActive
      // is edge-triggered — this per-frame call costs one boolean compare.
      const boostPlayer = gameState.player;
      setBoostActive(
        !pausedRef.current && !!boostPlayer?.alive && boostPlayer.boosting === true,
      );

      // P0 FIX: Incrementally seed food across the map.
      // Prevents initial food spawn from blocking the main thread.
      if (gameState.foods.length < gameState.arenaConfig.initialFoodTarget) {
        seedInitialFood(gameState);
      }

      // Camera interpolation — only valid when player is alive
      // alpha = how far we are toward the next tick (0 to 1).
      const alpha = Math.max(0, Math.min(accumulatorRef.current / tickMs, 1.0));
      const player = gameState.player;
      if (player && player.alive) {
        updateCameraInterpolated(cameraRef.current, player, w, h, alpha);
      }

      const viewport: Viewport = getViewport(cameraRef.current, w, h);

      // Mouse position for eye tracking
      const mousePos = input.getMousePos();
      const mouseSX = mousePos?.x;
      const mouseSY = mousePos?.y;

      // ── Render: background ──
      // ISSUE-5 (owner 2026-12-05: "slight lag"): 60fps render cap. On
      // 90/120Hz phones the full canvas repaint + per-snake body walks ran
      // 2x per second beyond any visual benefit — the render alpha is
      // recomputed from the tick accumulator on every paint, so a skipped
      // paint loses nothing (the next paint interpolates from the CURRENT
      // accumulator). Simulation ticks are NOT gated.
      const shouldPaint = timestamp - lastPaintAtRef.current >= 15.5;
      if (shouldPaint) lastPaintAtRef.current = timestamp;
      if (shouldPaint) {
      const dpr = renderDpr(); // shared cap; 1x in Performance Mode (settings)
      beginRenderFrameWithDpr(dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // FIX G2: cull food via the spatial hash before drawing. The old path
      // iterated ALL food (up to 20K orbs) every frame with per-item bounds
      // checks — 1.2M+ iterations/sec of which ~400 were visible.
      const viewRadius = Math.hypot(w, h) / (2 * cameraRef.current.zoom) + 120;
      const visibleFoods = queryVisibleFoods(cameraRef.current.x, cameraRef.current.y, viewRadius);
      renderBackground(ctx, gameState, cameraRef.current, viewport, fc.fps, now, visibleFoods);

      // ── Render snakes: bots use fallback, player uses atlas ──
      // Culling: use body-aware margin so long snakes don't pop in/out.
      // The body extends BEHIND the head, so the cull box must cover head
      // (forward) + body length (behind). A fixed 500px head-only margin
      // caused long snakes to vanish when only the head left the viewport.
      const baseMargin = 500;
      const camX = cameraRef.current.x;
      const camY = cameraRef.current.y;
      for (const [, s] of gameState.snakes) {
        if (s.alive && !s.isPlayer) {
          const bodyLen = s.cachedBodyLength * SEGMENT_SPACING;
          const margin = bodyLen + baseMargin;
          // Body-aware cull: the snake is off-screen if BOTH its head (front)
          // and the end of its body (behind head) are outside the viewport.
          // We approximate: head must be within margin on the forward side,
          // and within bodyLen+margin on the trailing side. Since we don't
          // know heading per-axis, use the full margin in all directions.
          if (s.path.headX < viewport.left - margin || s.path.headX > viewport.right + margin ||
              s.path.headY < viewport.top - margin || s.path.headY > viewport.bottom + margin) continue;
          // FIX H3: bots get the SAME alpha as the camera. renderOff is applied
          // to head AND body identically inside the renderer (rigid shift), so
          // there is no head-body separation risk — but now bots glide in sync
          // with the camera instead of stepping 3px/tick against it.
          const dx = s.path.headX - camX;
          const dy = s.path.headY - camY;
          const lodFar = dx * dx + dy * dy > 1500 * 1500 ? 1 : 0;
          renderSnakeFallback(ctx, s, cameraRef.current, viewport, now, undefined, undefined, true, alpha, lodFar);
        }
      }
      if (gameState.player && gameState.player.alive) {
        // COIL DISTORTION REMOVED (user directive: all coiling work reverted).
        renderSnakeAtlas(ctx, gameState.player, cameraRef.current, viewport, atlasManager, now, mouseSX, mouseSY, undefined, alpha);
      }

      // Extraction progress ring on snake head (shared)
      // FIX EXTRACT-SHAKE: pass the same render alpha the body renderer uses so
      // the ring rides the INTERPOLATED head instead of the raw tick position.
      if (extractionRef.current.active && extractionRef.current.progress > 0 && gameState.player && gameState.player.alive) {
        drawExtractRing(ctx, gameState.player, cameraRef.current, viewport, extractionRef.current.progress, { alpha });
      }

      // HUD
      renderHUD(ctx, gameState, cameraRef.current, viewport, fc.fps, now, killsRef.current, highScoreRef.current);

      // Classic-mode touch joystick visualization — shows the drag origin +
      // current finger so the "drag-to-steer" gesture has visual feedback.
      // (The boost threshold ring was removed when drag-distance boost was
      // removed for genre parity. Boost is now the dedicated button or
      // double-tap-and-hold — the knob turns cyan when a boost-hold is active.)
      // Joystick/arrow modes render their own DOM overlays (TouchControls.tsx)
      // and getTouchJoystick() returns null, so this block is a no-op there.
      {
        const js = input.getTouchJoystick();
        if (js) {
          ctx.save();
          // Origin ring
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(js.ox, js.oy, 14, 0, Math.PI * 2);
          ctx.stroke();
          // Drag line from origin to finger
          ctx.globalAlpha = 0.3;
          ctx.strokeStyle = js.boost ? '#22d3ee' : '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(js.ox, js.oy);
          ctx.lineTo(js.cx, js.cy);
          ctx.stroke();
          // Knob at finger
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

      // FIX OFF-18: pause overlay
      if (pausedRef.current) {
        ctx.save();
        ctx.fillStyle = 'rgba(5, 8, 15, 0.55)';
        ctx.fillRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('PAUSED', w / 2, h / 2 - 10);
        ctx.fillStyle = '#ffffff60';
        ctx.font = '13px sans-serif';
        ctx.fillText('Press Esc to resume', w / 2, h / 2 + 24);
        ctx.restore();
      }

      // ── Killer highlight: pulsing red glow on the bot that killed you ──
      // Renders for 5s after death so you can SEE what killed you.
      if (isDeadRef.current && killerIdRef.current) {
        const deathElapsed = performance.now() - deathTimeRef.current;
        if (deathElapsed < 5000) {
          const killerSnake = gameState.snakes.get(killerIdRef.current);
          if (killerSnake && killerSnake.alive) {
            // T53 ELIMINATION-TAIL FIX (structural — mirrors the online fix in
            // OnlineSnakeGame): the halo is drawn from the EXACT body walk the
            // fallback renderer used THIS frame (computeBodyWalkMirror replays
            // the renderer's step, smoothed segment count and interp/extrap
            // offset read-only), so the red stroke + glow circles are
            // pixel-glued to the visible body and END at the visual tail tip —
            // no line beyond the tail at any size or boost speed. When the
            // killer's body was culled this frame, no halo is drawn at all
            // (the old code stroked the raw PathBuffer as a floating line).
            const mirror = computeBodyWalkMirror(killerSnake, cameraRef.current, viewport, alpha);
            if (mirror && mirror.count >= 2) {
              const cam = cameraRef.current;
              const pulse = 0.4 + 0.6 * Math.abs(Math.sin(deathElapsed * 0.005));
              const glowR = (killerSnake.bodyRadius + 6) * cam.zoom;
              const dotStep = Math.max(1, Math.floor(8 / (killerSnake.bodyRadius * 2 + 1)));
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
              // Killer name label above head
              ctx.globalAlpha = Math.min(1, deathElapsed / 300);
              ctx.fillStyle = '#ef4444';
              ctx.font = 'bold 14px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.fillText(killedByRef.current, mirror.headSX, mirror.headSY - glowR - 8);
              ctx.restore();
            }
          }
        }
      }

      if (isDeadRef.current) {
        const deathElapsed = performance.now() - deathTimeRef.current;
        if (deathElapsed < 5000) {
          drawEliminatedBanner(ctx, viewport, deathElapsed);
        }
      }
      } // ── end shouldPaint (60fps render cap)

      // Update leaderboard every ~1s (time-based — was 30 FRAMES, which at
      // 120Hz re-sorted 500 snakes + re-rendered the React HUD 4x/second)
      leaderboardTimerRef.current += elapsed;
      if (leaderboardTimerRef.current >= 1000) {
        leaderboardTimerRef.current = 0;
        updateLeaderboard(gameState);
      }

      animFrameRef.current = requestAnimationFrame(loop);
      } catch (err) {
        console.error('[GameCanvas] Game loop error:', err);
        // Try to continue the loop even after an error
        animFrameRef.current = requestAnimationFrame(loop);
      }
    };

    // ── Death overlay: Space/click to respawn (only after 5s elimination) ──
    const canRespawn = () => {
      if (isDeadRef.current) return performance.now() - deathTimeRef.current >= 5000;
      return false;
    };
    const onRespawnKey = (e: KeyboardEvent) => {
      unlockAudio();
      if (e.key === 'Escape' && isDeadRef.current && onExitRef.current) {
        e.preventDefault();
        onExitRef.current();
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        if (canRespawn()) {
          e.preventDefault();
          handleRespawn();
        }
      }
    };
    // FIX M4: pointerup instead of click so tap-to-respawn works on touch
    const onRespawnClick = () => {
      unlockAudio();
      if (canRespawn() && !showDeathScreenRef.current) handleRespawn();
    };
    window.addEventListener('keydown', onRespawnKey);
    canvas.addEventListener('pointerup', onRespawnClick);

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      running = false;
      cancelAnimationFrame(animFrameRef.current);
      input.detach();
      unsubSettings();
      ro.disconnect();
      // AUDIO-BOOST: leaving the match kills the boost voice.
      setBoostActive(false);
      // Landscape-in-match restore is handled by the useLandscapeRotation hook.
      // FIX TAB-1: stop the background simulation + listener
      if (bgInterval) { clearInterval(bgInterval); bgInterval = null; }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onPauseKey);
      cleanupSafeArea();
      canvas.removeEventListener('pointerup', onCanvasClick);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onRespawnKey);
      canvas.removeEventListener('pointerup', onRespawnClick);
    };
  // NOTE: authPlayer, onExit, and playerName are NOT in the dependency array —
  // they're captured via refs. Adding them here caused the game to reset every
  // time auth refreshed or the parent re-rendered (onExit is a new arrow
  // function every render). Only arenaId and mode genuinely require a restart.
  }, [arenaId, mode, handleRespawn, updateLeaderboard]);

  // ── Render ──


  return (
    <div
      className={`bg-[#0a0a0f] overflow-hidden ${landscapeRotate ? '' : 'relative w-full h-full'}`}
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

      {/* REMOVED the in-game X exit button — user requested no direct
          exit-to-arena button during gameplay. Players exit via the death
          screen modal (after elimination). onExit() is still called from
          the death screen + Escape key + Android back button. */}

      {/* LEADERBOARD TOUCH FIX (2026-12-03, owner field report — same root
          cause as OnlineSnakeGame): the old `pointer-events-auto` container
          turned the board into a DEAD ZONE — touches on it never reached the
          canvas, so second-finger boost and drag-steering died over the whole
          board area. In LANDSCAPE the board (top-right, ~300px tall of a
          ~390px screen) covered nearly the whole right half → "boost only
          works on the left side" (classic + joystick alike). Owner spec:
          boost must work on the ENTIRE screen except the minimap and the
          Boost/Extract buttons. The container is now pointer-events-none
          (touch-transparent — the canvas receives the touch below it). */}
      {!(isDead && !showDeathScreen) && (
      <div className="absolute top-3 right-3 w-32 sm:w-44 pointer-events-none select-none flex flex-col gap-1.5 z-20">
        {/* Best Ever */}
        <div className="bg-black/10 rounded-lg px-2 py-1">
          <div className="text-[8px] text-amber-400/80 font-mono text-center">Best Ever</div>
          <div className="text-[9px] text-amber-400 font-bold font-mono text-center leading-tight">{displayHighScore.toLocaleString()} <span className="font-normal opacity-60">score</span></div>
        </div>
        {/* Leaderboard */}
        <div className="bg-black/10 rounded-lg p-1.5 max-h-60 sm:max-h-72 overflow-y-auto scrollbar-thin">
          <div className="text-[9px] text-white/60 font-mono mb-1 text-center">Leaderboard</div>
          {/* FIX #6: differentiate colors — name in white/green, value in sky-blue. */}
          {leaderboard.map((entry, i) => (
            <div
              key={i}
              className={`flex justify-between text-[9px] font-mono px-1 py-0 rounded ${
                entry.isPlayer ? 'bg-green-500/10' : ''
              }`}
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
            >
              <span className={entry.isPlayer ? 'text-green-400 font-bold' : 'text-white/80'}>{i + 1}. {i === 0 && (leaderboard.length < 2 || entry.score > leaderboard[1].score) && '\u{1F451}'}{entry.name}</span>
              <span className="text-sky-300 font-bold">{Math.floor(entry.score)}</span>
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

      {/* REMOVED the full-text 'Back to Arena' button during the elimination
          banner — same overlap issue as the X button. Players exit via the
          death screen modal after the 5s banner. */}

      {/* ── Offline Death Screen Overlay (after 5s elimination banner) ── */}
      {showDeathScreen && isDead && (
        <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
          {/* FIX: inline style for maxHeight (reliable, no Tailwind JIT dependency).
              In landscape (rotated), container is 100vw tall → 85vw fits. */}
          <div
            className="va-death-modal w-[300px] max-w-[92vw] overflow-y-auto scrollbar-thin bg-[#111118]/95 border border-white/10 rounded-2xl p-2.5 flex flex-col items-center gap-2 shadow-2xl pointer-events-auto backdrop-blur-md"
            style={{ maxHeight: '95vw' }}
          >
            {/* Title */}
            <div className="flex items-center gap-1.5">
              <Skull className="w-4 h-4 text-red-500" />
              <span className="text-sm font-bold text-red-500 tracking-wide">ELIMINATED</span>
            </div>

            {/* Killer info / cause */}
            {killedByRef.current ? (
              <div className="w-full bg-white/5 rounded-xl p-3 flex flex-col items-center gap-1.5">
                <span className="text-[11px] text-white/50 font-mono uppercase tracking-wider">Killed by</span>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
                    <span className="text-base">🤖</span>
                  </div>
                  <span className="text-sm font-bold text-white">{killedByRef.current}</span>
                </div>
              </div>
            ) : (
              <div className="w-full bg-white/5 rounded-xl p-3 text-center">
                <span className="text-sm text-white/60">Hit the arena boundary</span>
              </div>
            )}

            {/* Match stats */}
            <div className="w-full grid grid-cols-2 gap-2">
              <div className="bg-white/5 rounded-lg px-3 py-2 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Score</div>
                <div className="text-base font-bold text-white font-mono">{Math.floor(finalScore || gameStateRef.current?.player?.score || 0).toLocaleString()}</div>
              </div>
              <div className="bg-white/5 rounded-lg px-3 py-2 text-center">
                <div className="text-[10px] text-white/40 font-mono uppercase">Kills</div>
                <div className="text-base font-bold text-white font-mono">{killsRef.current}</div>
              </div>
            </div>

            {/* Actions */}
            <div className="w-full flex flex-col gap-2 mt-1">
              <button
                onClick={handleRespawn}
                className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors cursor-pointer active:scale-[0.98] flex items-center justify-center gap-2 shadow-lg shadow-red-600/20"
              >
                Play Again
              </button>
              {onExit && (
                <button
                  onClick={() => onExit()}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white text-sm font-mono transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />Back to Arena
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
