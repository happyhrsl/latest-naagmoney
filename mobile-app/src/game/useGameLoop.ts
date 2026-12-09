// ============================================================================
// useGameLoop.ts — 60fps render loop (requestAnimationFrame-driven)
// ============================================================================
// Each frame:
//   1. ingest the latest socket snapshot into the RemoteSnakeManager
//   2. compute playout alpha + interpolated camera
//   3. call opts.onFrame FIRST — the consumer merges control input (steer /
//      boost / extract) and runs its per-frame machines into controlRef
//   4. rebuild the Skia picture (single <Picture> node — no reconciliation)
//      and swap it onto the <SkiaPictureView> IMPERATIVELY — zero React
//      re-renders per frame (the website draws inside ONE rAF with zero
//      re-renders; setPicture/setCameraT state at 60-120Hz was the lag)
//   5. delta-send the 11-byte INPUT frame (angle>0.015 rad, boost change, or
//      ≥50ms — identical to the web's input dedupe; web OnlineSnakeGame.tsx
//      sends at the same gate with no extraction special-case)

import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { SkPicture, SkiaPictureView } from '@shopify/react-native-skia';
import { nowMs } from '@/lib/game/protocol';
import { RemoteSnakeManager } from '@/lib/game/remote-snake-manager';
import { createCamera, updateCameraInterpolated, type CamTransform } from '@/lib/game/camera';
import type { Camera } from '@/lib/game/types';
import type { GameSnapshot, GameSocket, GameSocketState } from '@/lib/game/game-socket';
import { swapPictureOnSurface } from '@/lib/game/touch-input';
import { SkiaWorldRenderer, loadRendererFonts, type RenderFonts } from './SkiaWorldRenderer';
import { ensureSkiaTypefaces, onSkiaTypefacesReady } from './skia-web-typefaces';
import { SERVER_TICK_MS, BOOST_MIN_SCORE } from '@/lib/game/config';

export interface GameLoopInput {
  angle: number;
  boost: boolean;
  extractProgress: number;
}

export interface UseGameLoopOptions {
  socket: GameSocket;
  arenaId: string;
  mapHalf: number;
  selfSnakeId: string | null;
  /** @deprecated legacy identity-based feed — prefer getExtractProgressMap. */
  extractProgressMap?: Map<string, number> | undefined;
  /** Live getter for the OTHER players' extraction rings — read every frame
   *  inside the rAF loop. The map MUTATES in place inside the socket (web
   *  parity), so a getter keeps the loop fresh without putting the Map in
   *  this effect's dep array (identity churn used to cancel + recreate the
   *  whole RAF loop on every opponent progress broadcast). */
  getExtractProgressMap?: () => Map<string, number> | undefined;
  /** Arena buy-in (web renderHUD parity — gates the minimap CARRIED CHIPS box). */
  buyIn?: number;
  onFrame?: (info: {
    camera: Camera;
    transform: CamTransform;
    snapshot: GameSnapshot | null;
    /** Server-smoothed heading of THIS device's snake (adapter angle).
     *  D4 parity: the extraction ring measures THIS, never the raw touch
     *  angle (web OnlineSnakeGame.tsx:1225-1232). */
    playerAngle: number;
    /** False once the server stops streaming our snake (death). */
    playerAlive: boolean;
  }) => void;
  onInput?: (input: GameLoopInput) => void;
  minimapZoom: number;
  /** external control state (updated by touch handlers, read each frame) */
  controlRef: React.MutableRefObject<GameLoopInput>;
  /** Classic drag-steer canvas feedback source (web OnlineSnakeGame.tsx:1439-1473
   *  draws the ring/line/finger-dot from the live touch state each frame). */
  getSteerViz?: () => {
    active: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    boosting: boolean;
  } | undefined;
}

export interface UseGameLoopResult {
  /** Attach to <SkiaPictureView ref={surfaceRef}> — the loop swaps pictures
   *  imperatively through it (web handle setPicture / native SkiaViewApi). */
  surfaceRef: MutableRefObject<SkiaPictureView | null>;
  /** The world renderer — GameScreen uses it for the killer hint (D4). */
  rendererRef: MutableRefObject<SkiaWorldRenderer>;
  setSize: (w: number, h: number) => void;
  size: MutableRefObject<{ width: number; height: number }>;
  manager: MutableRefObject<RemoteSnakeManager | null>;
}

const INPUT_MIN_ANGLE_DELTA = 0.015;
const INPUT_MIN_INTERVAL_MS = 50; // PHASE-1: gate removed from the send path (kept for reference) — input is sent EVERY FRAME now
/** Stable empty stars array — `snap.stars ?? EMPTY_STARS` must not allocate. */
const EMPTY_STARS: NonNullable<GameSnapshot['stars']>[] = [];

function disposePicture(pic: SkPicture | null | undefined): void {
  (pic as { dispose?: () => void } | null | undefined)?.dispose?.();
}

export function useGameLoop(opts: UseGameLoopOptions): UseGameLoopResult {
  const surfaceRef = useRef<SkiaPictureView | null>(null);
  const managerRef = useRef<RemoteSnakeManager | null>(null);
  const cameraRef = useRef<Camera>(createCamera(0, 0));
  const rendererRef = useRef<SkiaWorldRenderer>(new SkiaWorldRenderer());
  const fontsRef = useRef<RenderFonts>(loadRendererFonts());
  const lastInputRef = useRef({ angle: 0, boost: false, seq: 0, at: 0 });
  const rafRef = useRef(0);
  const sizeRef = useRef({ width: 390, height: 844 });
  /** B8: previous frame timestamp for the real demo-FX dt. */
  const lastFrameMsRef = useRef(0);
  // PHASE-3: frame delta for the dt-scaled camera zoom smoothing (updated at
  // the camera call site — independent of the render-dt ref below).
  const lastCamFrameRef = useRef(0);
  /** Latest picture — disposed exactly once, on the frame it is replaced. */
  const pictureRef = useRef<SkPicture | null>(null);
  /** Hoisted CamTransform — mutated in place per frame (ZERO hot-loop allocs). */
  const camTransformRef = useRef<CamTransform>({ zoom: 1, offsetX: 0, offsetY: 0 });
  /** Hoisted per-frame objects — NO allocations in the hot loop. */
  const arenaCfgRef = useRef({ id: opts.arenaId, mapHalf: opts.mapHalf });
  arenaCfgRef.current = { id: opts.arenaId, mapHalf: opts.mapHalf };
  const frameInfoRef = useRef({
    camera: null as unknown as Camera,
    transform: null as unknown as CamTransform,
    snapshot: null as GameSnapshot | null,
    playerAngle: 0,
    playerAlive: false,
  });
  const extrasRef = useRef({
    selfSnakeId: null as string | null,
    extractProgressMap: undefined as Map<string, number> | undefined,
    animSeconds: 0,
    minimapZoom: 0,
    stars: [] as NonNullable<GameSnapshot['stars']>,
    selfExtractProgress: 0,
    minimapDots: undefined as unknown as GameSnapshot['minimapDots'],
    playerCarriedChips: 0,
    buyIn: undefined as number | undefined,
    frameDtSec: 0,
    steerViz: undefined as
      | { active: boolean; startX: number; startY: number; x: number; y: number; boosting: boolean }
      | undefined,
  });

  useEffect(() => {
    managerRef.current = new RemoteSnakeManager(opts.mapHalf);
    cameraRef.current = createCamera(0, 0);
    // The manager must know the SELF snake id — the web feeds it on every
    // state change (OnlineSnakeGame.tsx:703 managerRef.current.setSelfSnakeId
    // (state.selfSnakeId)). Without it playerSnakeId is never matched from
    // the snapshot stream, buildSnakeAdapter never runs for the player, the
    // camera never follows the snake and the world renders empty at the map
    // origin (the "online mode shows only a grid" bug).
    managerRef.current.setSelfSnakeId(opts.selfSnakeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.mapHalf]);

  // Web parity: forward every selfSnakeId change (JOINED / disconnect) into
  // the manager so snapshot matching starts/stop immediately (≤1 tick).
  useEffect(() => {
    managerRef.current?.setSelfSnakeId(opts.selfSnakeId);
  }, [opts.selfSnakeId]);

  useEffect(() => {
    fontsRef.current = loadRendererFonts();
    // WEB: the boot-time call built glyph-less fonts (empty CanvasKit
    // FontMgr) — rebuild once the Geist TTF fetch resolves.
    const off = onSkiaTypefacesReady(() => {
      fontsRef.current = loadRendererFonts();
    });
    void ensureSkiaTypefaces();
    return off;
  }, []);

  // Snapshot ingestion (outside the RAF loop — manager dedupes by tick)
  const lastIngestTickRef = useRef(0);
  // SELF-PREDICTION: last frame's nowMs() for the predictor's real dt.
  const lastStepFrameRef = useRef(0);
  const ingestRef = useRef<(snap: GameSnapshot) => void>(() => {});
  ingestRef.current = (snap: GameSnapshot) => {
    if (!managerRef.current) return;
    if (snap.tick <= lastIngestTickRef.current) return;
    lastIngestTickRef.current = snap.tick;
    managerRef.current.updateSnapshot(snap);
    // INVISIBLE-TAIL FIX (root cause B): forward queued spine re-requests
    // (snakes whose first-sight spine never arrived — rendered body still a
    // stub while the server hitbox is full length). Server re-attaches the
    // real trail in the next snapshot. One drain per ingested snapshot.
    const spineIds = managerRef.current.consumeSpineRequests();
    if (spineIds.length > 0) opts.socket.sendSpineReq(spineIds);
  };

  useEffect(() => {
    const loop = () => {
      const manager = managerRef.current;
      if (manager) {
        const snap = opts.socket.snapshot;
        // ── SELF-PREDICTION STEP (app port of web 473acd38, definitive
        // online-turn fix) — BEFORE ingest so the reconcile measures the
        // prediction against the fully-stepped state. Input is applied THIS
        // frame (offline-identical instant steering). ──
        const stepNowMs = nowMs();
        const stepDtMs = lastStepFrameRef.current > 0
          ? Math.min(Math.max(stepNowMs - lastStepFrameRef.current, 0), 100)
          : 1000 / 60;
        lastStepFrameRef.current = stepNowMs;
        const ctlPre = opts.controlRef.current;
        const boostGate = ctlPre.boost && (snap?.playerScore ?? 0) >= BOOST_MIN_SCORE;
        manager.stepSelf(stepNowMs, ctlPre.angle, boostGate, stepDtMs);
        if (snap) ingestRef.current(snap);

        const alpha = manager.getPlayerAlpha();
        const player = manager.getPlayerSnakeId()
          ? manager.buildSnakeAdapter(manager.getPlayerSnakeId()!)
          : null;

        // Camera follows the player's interpolated head. Web parity
        // (OnlineSnakeGame.tsx:1246-1260): when the player snake is gone
        // (death spectate window) the camera — position AND zoom — freezes.
        if (player) {
          // PHASE-3: real frame delta → dt-scaled zoom smoothing (web parity).
          const camDtMs = lastCamFrameRef.current > 0
            ? Math.min(nowMs() - lastCamFrameRef.current, 100)
            : 1000 / 60;
          lastCamFrameRef.current = nowMs();
          updateCameraInterpolated(
            cameraRef.current,
            player,
            sizeRef.current.width,
            sizeRef.current.height,
            alpha,
            undefined,
            camDtMs,
          );
        }

        // ── 1) Consumer per-frame merge FIRST — controlRef must be final
        //    before the input send below (steer angle, boost OR-merge,
        //    extraction machine all run in the consumer's onFrame). ──
        const control = opts.controlRef.current;
        const info = frameInfoRef.current;
        info.camera = cameraRef.current;
        // computeCamTransform in place (identical math, no allocation)
        const ct = camTransformRef.current;
        ct.zoom = cameraRef.current.zoom;
        ct.offsetX = cameraRef.current.x * ct.zoom - sizeRef.current.width / 2;
        ct.offsetY = cameraRef.current.y * ct.zoom - sizeRef.current.height / 2;
        info.transform = ct;
        info.snapshot = snap;
        info.playerAngle = player ? player.angle : 0;
        info.playerAlive = player != null;
        if (opts.onFrame) {
          opts.onFrame(info);
        }

        // ── 2) GPU picture + imperative swap (no React state, no renders) ──
        if (snap) {
          const renderer = rendererRef.current;
          // D4/O3-lite heading echo — the head sprite aims where you point
          // RIGHT NOW (web OnlineSnakeGame.tsx:1237-1241 lerps the adapter's
          // angle at 0.5/frame; the renderer owns the render-only lerp).
          // Guarded: Task 2-a adds setSelfInputAngle to SkiaWorldRenderer.
          const echoable = renderer as SkiaWorldRenderer & {
            setSelfInputAngle?: (angle: number | null) => void;
          };
          if (typeof echoable.setSelfInputAngle === 'function') {
            echoable.setSelfInputAngle(
              player && player.alive ? control.angle : null,
            );
          }

          const extras = extrasRef.current;
          extras.selfSnakeId = opts.selfSnakeId;
          extras.extractProgressMap = opts.getExtractProgressMap
            ? opts.getExtractProgressMap()
            : opts.extractProgressMap;
          // CLOCK FIX (shield root cause): animSeconds MUST use the same
          // monotonic clock as the engine's snake.spawnTime (nowMs =
          // performance.now). The old Date.now() made spawnAge ≈ 1.7e12 ms
          // → the 6s spawn shield and the self name-label fade NEVER drew
          // (age always ≥ threshold). All uses of timeMs are relative
          // (sin phases, deltas), so the clock base change is safe.
          extras.animSeconds = nowMs() / 1000;
          // B8: real frame dt in seconds (web demoFrameDt clamps [0.001, 0.05]
          // in the render core — feed the raw delta here).
          const nowFrameMs = Date.now();
          extras.frameDtSec = lastFrameMsRef.current > 0
            ? (nowFrameMs - lastFrameMsRef.current) / 1000
            : 0.016;
          lastFrameMsRef.current = nowFrameMs;
          extras.minimapZoom = opts.minimapZoom;
          extras.stars = snap.stars ?? EMPTY_STARS;
          // D5: the server excludes SELF from extractProgressMap broadcasts —
          // the own ring is driven by the local extraction state machine.
          extras.selfExtractProgress = control.extractProgress;
          // D6: web online minimap plots the server's whole-arena dot list
          extras.minimapDots = snap.minimapDots;
          extras.playerCarriedChips = snap.playerCarriedChips;
          extras.buyIn = opts.buyIn;
          extras.steerViz = opts.getSteerViz?.();

          const pic = renderer.buildFrame(
            manager.buildGameState(snap, arenaCfgRef.current),
            snap.boundaryRadius ?? 0,
            cameraRef.current,
            sizeRef.current.width,
            sizeRef.current.height,
            extras,
            fontsRef.current,
          );
          if (swapPictureOnSurface(surfaceRef.current, pic)) {
            const prev = pictureRef.current;
            pictureRef.current = pic;
            if (prev && prev !== pic) disposePicture(prev);
          } else {
            // Surface not attached (first frames) or API missing — drop the
            // picture so nothing leaks; the next frame rebuilds anyway.
            disposePicture(pic);
          }
        }

        // ── 3) Input: sent EVERY FRAME (Phase 1 — zero send-side latency) ──
        // FIX (web OnlineSnakeGame.tsx:1197-1201 parity): the extraction
        // progress is NOT a send trigger — the web's gate is purely
        // angle/boost/50ms. Extraction progress rides along in the byte
        // budget of whatever frame goes out.
        // PHASE-1 (owner: "remove input send throttling"): send EVERY FRAME.
        // The old gate (0.015 rad / 50ms) held direction changes for up to a
        // frame + heartbeat. 60Hz × 11-byte binary frames ≈ 660 B/s per
        // player; the server's 8ms rate-limit still guards flooding.
        const now = nowMs();
        const last = lastInputRef.current;
        opts.socket.sendInput(control.angle, control.boost, control.extractProgress);
        lastInputRef.current = {
          angle: control.angle,
          boost: control.boost,
          seq: last.seq + 1,
          at: now,
        };

        if (opts.onInput) {
          opts.onInput(control);
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafRef.current);
      disposePicture(pictureRef.current);
      pictureRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    opts.socket,
    opts.arenaId,
    opts.mapHalf,
    opts.selfSnakeId,
    opts.minimapZoom,
  ]);

  return {
    surfaceRef,
    rendererRef,
    setSize: (w: number, h: number) => {
      sizeRef.current = { width: w, height: h };
    },
    size: sizeRef,
    manager: managerRef,
  };
}
