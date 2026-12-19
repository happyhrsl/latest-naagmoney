// ============================================================================
// snake-render-core.ts — shared Skia snake pipeline (web render-snake-atlas.tsx
// + demo-renderer.ts + cosmetics-utils.ts port) used by BOTH the online
// SkiaWorldRenderer and the offline SkiaOfflineRenderer.
// ============================================================================
// Faithful 1:1 port of the web's visual pipeline with the canvas2D → Skia
// mapping documented in snake-paints.ts:
//   • fixed-step path walk (web bodyDrawStep :192-201 — zoom-scaled stride
//     max(r*1.3, 4) with an 8px SCREEN floor + 160-segment screen-space cap)
//   • 10%/frame smoothed maxSegs + 0.2/frame smoothed bot render offsets
//   • walk distance cap viewportDiag/zoom + 500, per-segment culling (±40px)
//   • continuous spine stroke (segRadius*1.6, α0.85)
//   • 3D gradient circle sprites (lighten .3 → color → darken .3)
//   • darker rim stroke (darkenHex 0.4, max(0.8, r*0.13))
//   • boost FX: per-segment soft glow sprite + additive cyan body circles +
//     pulsing head glow + dilated red pupils + steering pointer
//   • responsive eyes (pupil tracking lerp 0.18/0.06, angular-velocity
//     contribution, blink every 9-11s for 120ms, boost red ring)
//   • preset/pattern skins: per-segment color cycling + shape override
//     (dragon→spike, armored→square, crystal→diamond, stellar→star,
//     fortress→hexagon, stingray→triangle, phantom→ring, basilisk→diamond,
//     obsidian→spike) + taper styles (natural/wave/heavy/uniform) +
//     boost-gated cached glow sprites
//   • Genetic-Lab custom segments exactly like web :1667-1735
//   • 10 default atlas-skin patterns (striped/spotted/gradient/spiral/cyber/
//     lava/pulse) as rotated vector overlays
//   • epic/legendary boosting-gated animations (pulse ±8%, hue-flow, glow
//     halo LEGENDARY_GLOW_SIZE=16, lava blur, cyberpulse #00ccff flash) +
//     legendary particles (30/s, speed 40, life .8s, r3, #fbbf24, gravity -30,
//     cap 240/snake)
//   • premium demo skins: palette-gradient LUT body, boost-gated additive
//     glow spine, trail particles (TRAIL_LEN_SCALE 0.125), scale ridges,
//     demo head + crown
//   • remote snakes keep the SERVER's snake.color unless a skin resolves
//     (web OnlineSnakeGame.tsx:1326-1337 parity)

import { Platform } from 'react-native';
import { Skia, PaintStyle, TileMode, BlendMode, StrokeCap, StrokeJoin, ClipOp } from '@shopify/react-native-skia';
import type { SkCanvas, SkPaint, SkTypeface, SkPathBuilder, SkPath } from '@shopify/react-native-skia';
import type { CamTransform } from './camera';
import { w2sX, w2sY } from './camera';
import { computeVisualBodyPx } from './config';
import { effectivePerfMode, getSettings } from '@/lib/settings';
import {
  fillPaint,
  strokePaint,
  additiveFillPaint,
  additiveStrokePaint,
  blurFillPaint,
  boostGlowPaint,
  headGlowPaint,
  gradCirclePaint,
  shapeHaloPaint,
  headShadePaint,
  lightenHex,
  darkenHex,
  skColor,
  labelFont,
  measureTextCached,
  hexToRgb,
} from './snake-paints';
import { DEFAULT_SKINS } from './skins';
import { getCustomSkinData, loadLocalCustomSkinState } from './custom-skins';
import {
  getPresetVisualProps,
  getPatternVisualProps,
} from './preset-visuals';
import type { PresetVisualProps } from './preset-visuals';
import { getDemoSkin } from './demo-skin-data';
import type { DemoSkinDef } from './demo-skin-data';
// ── S2: Neon Serpents platform wiring ──
// getNeonSkin resolves ns-*/nsx-* defs from S1's frozen catalog contract;
// drawNeonSnake renders them through the Skia NMGfxCtx (skia-ctx.ts). The
// neon-runtime import AUTO-INSTALLS the platform sprite factory (Skia on
// native, DOM canvas on web) — required before any neon draw call.
import { getNeonSkin, drawNeonSnake, invalidateNeonSpriteCaches, type NeonSkinDef } from './neon-serpents';
import { invalidatePremiumSpriteCaches } from './neon-serpents-premium';
import { installNeonSpriteFactory, getNeonGfxCtxForSkia } from './neon-runtime';

// Idempotent — neon-runtime auto-installs at import, but an explicit call at
// this module's eval guarantees the sprite factory exists before any neon
// draw (S1's orbSprite/drawSphere lazily hit getNMSpriteFactory()).
installNeonSpriteFactory();

// ─── Constants (web render-snake-atlas.tsx / atlas.ts / config.ts) ──────────

const LEGENDARY_GLOW_SIZE = 16;
// BOT FUN FIX 2 (owner 2026-11-28): spawn shield is 6 seconds and REAL
// PLAYERS ONLY — must be clearly visible the whole time (see drawSpawnShieldSkia).
export const SPAWN_PROTECTION_MS = 6000;
const HEAD_LOOKBACK_PX = 5;
const SMOOTH_SEGS_MAX = 1100;

/** Minimum drawn body radius in SCREEN pixels (≈ 10px thick body) — web
 *  render-snake-atlas.tsx:1243 `MIN_SNAKE_SCREEN_R = 5`. Every snake keeps a
 *  readable on-screen thickness however far the camera zooms out for a giant
 *  (owner: "small snakes should never look like a dotted line"). Visual only
 *  — hitboxes are unchanged. Applied in drawSnakeSkia (:4398 web :1325). */
export const MIN_SNAKE_SCREEN_R = 5;

// ─── Snake structural view (both game/types.Snake and offline/types.Snake) ──

export interface RenderSnakeLike {
  id: string;
  name: string;
  path: {
    length: number;
    headX: number;
    headY: number;
    getX(index: number): number;
    getY(index: number): number;
  };
  angle: number;
  prevAngle: number;
  renderPrevAngle?: number;
  targetAngle: number;
  score: number;
  carriedChips?: number;
  boosting: boolean;
  alive: boolean;
  isBot: boolean;
  isPlayer: boolean;
  spawnTime: number;
  color: string;
  headColor: string;
  bodyRadius: number;
  cachedBodyLength: number;
  prevHeadX: number;
  prevHeadY: number;
  extrapX?: number;
  extrapY?: number;
  skinId: string;
  rarity: string;
}

export interface SnakeRenderEnv {
  canvas: SkCanvas;
  ct: CamTransform;
  width: number;
  height: number;
  dpr: number;
  /** performance.now()-style ms clock (web `time`/`now`) */
  timeMs: number;
  /** snapshot interpolation alpha (web `alpha`) */
  alpha: number;
  /** mono typeface for name labels / carried-chips pill (undefined → default face) */
  labelTypeface?: SkTypeface;
  /** mono BOLD typeface — carried-chips pill (web :1387-1421 bold monospace). */
  labelBoldTypeface?: SkTypeface;
  /** sans-serif typeface for SNAKE NAME LABELS only (web render-snake-atlas
   *  :548 uses `${max(10,12*zoom)}px sans-serif`); chips/minimap keep mono. */
  nameTypeface?: SkTypeface;
  /** exact id of THIS device's snake (web selfId) */
  selfSnakeId: string | null;
  /** raw client steering angle for the eyes / steering pointer / direction
   *  arrow (web inputState parity; the 0.5-blend head echo was reverted) */
  selfInputAngle: number | null;
  /** real frame delta in SECONDS (web demoFrameDt clamps [0.001,0.05]) —
   *  drives demo trail spawn rate + animated pattern cadence. */
  frameDtSec?: number;
}

// ─── Walker (web walkPathFixedStep :590-750) ────────────────────────────────

export interface WalkResult {
  xs: Float64Array;
  ys: Float64Array;
  angles: Float64Array;
  count: number;
}

const _walker = { pIdx: 0, pFrac: 0, pSegLen: 0, pSegDx: 0, pSegDy: 0, prevDx: 0, prevDy: 0 };
const _walkResult: WalkResult = {
  xs: new Float64Array(64),
  ys: new Float64Array(64),
  angles: new Float64Array(64),
  count: 0,
};

/** P7: Compute body draw step based on current radius and zoom — web
 *  render-snake-atlas.tsx:192-201 EXACT (DESKTOP-LAG FIX 2026-12-11).
 *  Ensures segments overlap for solid continuous look at any size/zoom.
 *  ≥8px on screen: full world-space density (identical to the pre-regression
 *  look). <8px: widen the stride so each drawn segment stays ≥8px on screen —
 *  a zoomed-out camera draws ~half the segments, exactly like the original
 *  NMVA's zoom-scaled stride that kept online mode smooth. Viewport culling
 *  limits actual draw count so the extra segments are cheap. */
export function bodyDrawStep(bodyRadius: number, zoom: number): number {
  const world = Math.max(bodyRadius * 1.3, 4);
  const screen = world * zoom;
  if (screen >= 8) return world;
  return 8 / Math.max(zoom, 0.05);
}

export function walkPathFixedStep(
  path: RenderSnakeLike['path'],
  step: number,
  maxSegs: number,
  headAngle: number,
  maxWorldDist?: number,
): WalkResult {
  const pathLen = path.length;
  const w = _walker;

  let xs = _walkResult.xs;
  let ys = _walkResult.ys;
  let angles = _walkResult.angles;
  if (xs.length < maxSegs) {
    const cap = Math.min(maxSegs + 64, 4096);
    xs = new Float64Array(cap);
    ys = new Float64Array(cap);
    angles = new Float64Array(cap);
    _walkResult.xs = xs;
    _walkResult.ys = ys;
    _walkResult.angles = angles;
  }

  if (pathLen < 2) {
    _walkResult.count = 0;
    return _walkResult;
  }

  const headX = path.headX;
  const headY = path.headY;
  const hasDistLimit = maxWorldDist !== undefined && maxWorldDist > 0;
  let cumDist = 0;

  w.pIdx = 0;
  w.pFrac = 0;
  w.pSegDx = path.getX(1) - headX;
  w.pSegDy = path.getY(1) - headY;
  w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
  w.prevDx = w.pSegLen > 0.01 ? w.pSegDx / w.pSegLen : Math.cos(headAngle);
  w.prevDy = w.pSegLen > 0.01 ? w.pSegDy / w.pSegLen : Math.sin(headAngle);

  let count = 0;

  for (let s = 1; s <= maxSegs; s++) {
    let toWalk = step;
    let reachedEnd = false;

    while (toWalk > 0.01) {
      if (w.pSegLen < 0.01) {
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
        continue;
      }

      const avail = w.pSegLen * (1 - w.pFrac);
      if (avail <= 0.01) {
        if (w.pSegLen > 0.01) {
          w.prevDx = w.pSegDx / w.pSegLen;
          w.prevDy = w.pSegDy / w.pSegLen;
        }
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
        continue;
      }

      if (avail <= toWalk) {
        toWalk -= avail;
        if (w.pSegLen > 0.01) {
          w.prevDx = w.pSegDx / w.pSegLen;
          w.prevDy = w.pSegDy / w.pSegLen;
        }
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
      } else {
        w.pFrac += toWalk / w.pSegLen;
        toWalk = 0;
      }
    }

    let wx: number;
    let wy: number;
    if (reachedEnd && w.pIdx < pathLen) {
      wx = path.getX(Math.min(w.pIdx, pathLen - 1));
      wy = path.getY(Math.min(w.pIdx, pathLen - 1));
    } else if (w.pSegLen > 0.01) {
      const sx = path.getX(w.pIdx);
      const sy = path.getY(w.pIdx);
      wx = sx + w.pSegDx * w.pFrac;
      wy = sy + w.pSegDy * w.pFrac;
    } else {
      wx = path.getX(Math.min(w.pIdx, pathLen - 1));
      wy = path.getY(Math.min(w.pIdx, pathLen - 1));
    }

    let segAngle: number;
    if (w.pSegLen > 0.01) {
      segAngle = Math.atan2(w.pSegDy, w.pSegDx);
    } else {
      segAngle = Math.atan2(w.prevDy, w.prevDx);
    }

    xs[count] = wx;
    ys[count] = wy;
    angles[count] = segAngle;
    count++;

    if (hasDistLimit) {
      cumDist += step;
      if (cumDist > (maxWorldDist as number)) break;
    }

    if (reachedEnd) break;
  }

  _walkResult.count = count;
  return _walkResult;
}

// ─── ORGANIC NECK (Phase 1 — slither.io body feel; web port) ────────────────
// Blends the rigid arc-length path walk with an elastic, distance-constrained
// follow-the-leader pass across the first ORGANIC_NECK_SEGS segments:
//   1. TEMPORAL RELAXATION — each neck point eases toward its path-walk target
//      with a convergence factor that ramps 0.50 (adjacent to the head) → 1.0
//      (neck end). The neck gains elastic give, so quick thumb flicks produce
//      an organic neck wiggle / S-curve ripple instead of stiff train-car
//      movement.
//   2. DISTANCE RE-IMPOSITION — every eased point is re-projected to EXACTLY
//      `step` world px from its already-finalized predecessor (chain anchored
//      at walked[0], which stays the exact path-walk point). Segment spacing
//      stays mathematically exact; hitboxes are untouched (collision walks the
//      raw path — render-only effect).
//   3. COIL CINCH (beyond the neck) — sharply-curved segments (local turn per
//      step above COIL_CURVATURE_MIN, i.e. inside coils) get a subtle inward
//      pull toward the inside of the bend (≤ 12% of one step), so coils cinch
//      together organically while uncoiled segments pass through untouched
//      and the tail keeps sliding forward smoothly. Pure function of the
//      current frame's geometry — no temporal state, no accumulation.
// State is per snake id with periodic pruning (bot churn) and a stale-frame
// snap-back so respawn/cull gaps never lerp in from old coordinates.
const ORGANIC_NECK_SEGS = 8;
const COIL_CINCH_MAX_SEGS = 48;   // cinch scan window beyond the neck
const COIL_CURVATURE_MIN = 0.045; // rad per step that counts as "coiled"
const COIL_CINCH_GAIN = 0.9;      // pull = min(0.12*step, curvature*step*gain)
const COIL_CINCH_MAX_FRACTION = 0.12;
const _neckState = new Map<string, Float64Array>();
const _neckFrame = new Map<string, number>();

export function applyOrganicNeck(walked: WalkResult, snakeId: string, step: number, frame: number): void {
  const count = walked.count;
  if (count < 2 || !(step > 0)) return;
  let st = _neckState.get(snakeId);
  const need = (ORGANIC_NECK_SEGS + 1) * 2; // slots for i = 0..ORGANIC_NECK_SEGS
  if (st === undefined || st.length < need) {
    st = new Float64Array(need);
    _neckState.set(snakeId, st);
  }
  const prevFrame = _neckFrame.get(snakeId);
  const stale = prevFrame === undefined || frame - prevFrame > 4;
  _neckFrame.set(snakeId, frame);
  const neckEnd = Math.min(count, ORGANIC_NECK_SEGS + 1);

  // Anchor: walked[0] stays the exact path-walk point (already `step` from head).
  st[0] = walked.xs[0];
  st[1] = walked.ys[0];
  let px = st[0];
  let py = st[1];

  for (let i = 1; i < neckEnd; i++) {
    const ix = i * 2;
    const iy = ix + 1;
    const tx = walked.xs[i];
    const ty = walked.ys[i];
    if (stale) {
      st[ix] = tx;
      st[iy] = ty;
    } else {
      // Temporal relaxation — most elastic right behind the head.
      const k = 0.5 + 0.5 * ((i - 1) / (ORGANIC_NECK_SEGS - 1)); // 0.5 → 1.0
      st[ix] += (tx - st[ix]) * k;
      st[iy] += (ty - st[iy]) * k;
    }
    // Exact spacing vs the finalized predecessor (distance constraint).
    const dx = st[ix] - px;
    const dy = st[iy] - py;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.0001) {
      const r = step / d;
      st[ix] = px + dx * r;
      st[iy] = py + dy * r;
    } else {
      st[ix] = px + Math.cos(walked.angles[i]) * step;
      st[iy] = py + Math.sin(walked.angles[i]) * step;
    }
    walked.xs[i] = st[ix];
    walked.ys[i] = st[iy];
    px = st[ix];
    py = st[iy];
  }

  // Coil cinch beyond the neck — curvature-gated inward pull (render-only).
  const cinchEnd = Math.min(count, COIL_CINCH_MAX_SEGS);
  for (let i = ORGANIC_NECK_SEGS + 1; i < cinchEnd; i++) {
    const turn = walked.angles[i] - walked.angles[i - 1];
    let mag = turn;
    if (mag > Math.PI) mag -= 2 * Math.PI;
    else if (mag < -Math.PI) mag += 2 * Math.PI;
    const a = mag < 0 ? -mag : mag;
    if (a > COIL_CURVATURE_MIN) {
      const pull = Math.min(COIL_CINCH_MAX_FRACTION * step, a * step * COIL_CINCH_GAIN);
      const inward = walked.angles[i] + (mag > 0 ? Math.PI / 2 : -Math.PI / 2);
      walked.xs[i] += Math.cos(inward) * pull;
      walked.ys[i] += Math.sin(inward) * pull;
    }
  }

  // Periodic prune (bot churn keeps the maps growing otherwise).
  if ((frame & 127) === 0 && _neckState.size > 1400) {
    for (const [id, lf] of _neckFrame) {
      if (frame - lf > 128) {
        _neckFrame.delete(id);
        _neckState.delete(id);
      }
    }
  }
}

/** Web computeHeadFacingFromPath — fixed 5px lookback probe (RIGID-HEAD). */
export function computeHeadFacingFromPath(
  path: RenderSnakeLike['path'],
  fallback: number,
): number {
  const hx = path.headX;
  const hy = path.headY;
  let acc = 0;
  let px = hx;
  let py = hy;
  const n = Math.min(path.length, 8);
  for (let i = 1; i < n; i++) {
    const qx = path.getX(i);
    const qy = path.getY(i);
    const dx = qx - px;
    const dy = qy - py;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.001 && acc + d >= HEAD_LOOKBACK_PX) {
      const t = (HEAD_LOOKBACK_PX - acc) / d;
      const prX = px + dx * t;
      const prY = py + dy * t;
      const fx = hx - prX;
      const fy = hy - prY;
      const fl = Math.sqrt(fx * fx + fy * fy);
      return fl > 0.001 ? Math.atan2(fy, fx) : fallback;
    }
    acc += d;
    px = qx;
    py = qy;
  }
  return fallback;
}

/** Web computeRenderAngle — continuous head rotation (renderPrevAngle lerp). */
export function computeRenderAngle(snake: RenderSnakeLike, alpha: number): number {
  if (alpha >= 1) return snake.angle;
  const prev = snake.renderPrevAngle ?? snake.prevAngle;
  if (!Number.isFinite(prev)) return snake.angle;
  return lerpAngle(prev, snake.angle, alpha);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// ─── SELF HEAD LEAN — REMOVED (web reverted with the self-predictor) ────────
// The web retired the PHASE-1/4 head-lean echo together with the online
// SelfPredictor (the manager agent is deleting the native predictor too):
// the rendered self heading is now the server-rate-led interpolated angle
// with NO lean toward live input. headFacing = pathFacing for every snake —
// the steering pointer/eyes/direction arrow still track raw input via
// env.selfInputAngle (instant aiming).

// ─── Smoothing state (web _smoothSegs / _smoothOffsets) ─────────────────────

const _smoothSegs = new Map<string, number>();
const _smoothOffsets = new Map<string, { x: number; y: number }>();
const _bodyWalkFrame = new Map<string, number>();
let _frameCounter = 0;

/** Advance the per-frame counter (call once per built frame). */
export function beginSnakeFrame(): void {
  _frameCounter++;
  // Neon overlap-fade grid is per-frame (web rebuilds it every frame).
  _overlapBuckets.clear();
  if (_neonLookCache.size > 512) _neonLookCache.clear();
  if (_smoothSegs.size > SMOOTH_SEGS_MAX) {
    let toRemove = _smoothSegs.size - SMOOTH_SEGS_MAX;
    for (const key of _smoothSegs.keys()) {
      if (toRemove-- <= 0) break;
      _smoothSegs.delete(key);
    }
  }
  if (_smoothOffsets.size > SMOOTH_SEGS_MAX) _smoothOffsets.clear();
  if (_bodyWalkFrame.size > SMOOTH_SEGS_MAX) _bodyWalkFrame.clear();
}

function getSmoothedMaxSegs(snakeId: string, rawMaxSegs: number): number {
  const prev = _smoothSegs.get(snakeId);
  if (prev === undefined) {
    _smoothSegs.set(snakeId, rawMaxSegs);
    return rawMaxSegs;
  }
  // PHANTOM-DEATH FIX (RC2, 2026-12-01) "the invisible tail after meals":
  // rawMaxSegs tracks the SERVER hitbox length. The old code lerped BOTH
  // directions at 10%/frame, so when a snake ate and its score jumped (a
  // corpse: 5K → 12K in one tick), the server hitbox extended backward
  // INSTANTLY while the drawn body needed ~0.4-1s to catch up — up to a few
  // hundred px of real hitbox body rendered as EMPTY space behind the drawn
  // tail. Crossing that strip looked completely clear and killed the player.
  // GROWTH now snaps immediately (the path buffer already holds the true
  // trail — drawing it is honest); only SHRINKING keeps the 10%/frame lerp
  // (shrink lag leaves the drawn body slightly LONGER than the hitbox = the
  // safe direction, and it absorbs boost-burn jitter).
  if (rawMaxSegs > prev) {
    _smoothSegs.set(snakeId, rawMaxSegs);
    return rawMaxSegs;
  }
  const smoothed = prev + (rawMaxSegs - prev) * 0.1;
  _smoothSegs.set(snakeId, smoothed);
  return Math.round(smoothed);
}

function stampBodyWalkFrame(snakeId: string): void {
  _bodyWalkFrame.set(snakeId, _frameCounter);
}

/** Per-snake render state cleanup (death / disconnect / new match). */
export function clearSnakeRenderState(snakeId: string): void {
  _smoothSegs.delete(snakeId);
  _smoothOffsets.delete(snakeId);
  _bodyWalkFrame.delete(snakeId);
  _neonLookCache.delete(snakeId);
  pupilSmoothMap.delete(snakeId);
  echoAngleMap.delete(snakeId);
  legendaryPools.delete(snakeId);
  renderedLegendaryIds.delete(snakeId);
  demoFxStates.delete(snakeId);
  renderedDemoIds.delete(snakeId);
}

export function clearAllSnakeRenderState(): void {
  _smoothSegs.clear();
  _smoothOffsets.clear();
  _bodyWalkFrame.clear();
  _neonLookCache.clear();
  _overlapBuckets.clear();
  pupilSmoothMap.clear();
  echoAngleMap.clear();
  legendaryPools.clear();
  renderedLegendaryIds.clear();
  demoFxStates.clear();
  renderedDemoIds.clear();
  // S2: neon sprite caches rebuild lazily — drop them with the rest of the
  // per-match render state (the invalidation hook alongside this module's
  // own reset path).
  invalidateNeonRenderCaches();
}

// ─── Body-walk mirror (T53 killer-halo glue — web computeBodyWalkMirror) ────

export interface BodyWalkMirror {
  count: number;
  xs: Float64Array;
  ys: Float64Array;
  headSX: number;
  headSY: number;
}

const _mirror = {
  xs: new Float64Array(64),
  ys: new Float64Array(64),
  count: 0,
  headSX: 0,
  headSY: 0,
};

/** Read-only replay of the EXACT body walk drawn this frame. */
export function computeBodyWalkMirror(
  snake: RenderSnakeLike,
  env: SnakeRenderEnv,
): BodyWalkMirror | null {
  if (_bodyWalkFrame.get(snake.id) !== _frameCounter) return null;
  const smSegs = _smoothSegs.get(snake.id);
  if (smSegs === undefined) return null;
  const maxSegs = Math.round(smSegs);
  if (maxSegs < 2 || snake.path.length < 2) return null;

  const zoom = env.ct.zoom;
  const step = bodyDrawStep(snake.bodyRadius, zoom);
  // INVISIBLE-TAIL FIX (2026-12-02): replay the walk WITHOUT the old
  // screenDiag/zoom+500 truncation so the killer halo covers the same arc
  // the renderer draws after the walk-limit removal.
  const walked = walkPathFixedStep(snake.path, step, maxSegs, snake.angle);
  if (walked.count < 2) return null;

  const { offX, offY } = computeRenderOffset(snake, env, true);
  if (_mirror.xs.length < walked.count) {
    _mirror.xs = new Float64Array(walked.count);
    _mirror.ys = new Float64Array(walked.count);
  }
  for (let i = 0; i < walked.count; i++) {
    _mirror.xs[i] = w2sX(walked.xs[i], env.ct) + offX;
    _mirror.ys[i] = w2sY(walked.ys[i], env.ct) + offY;
  }
  _mirror.count = walked.count;
  _mirror.headSX = w2sX(snake.path.headX, env.ct) + offX;
  _mirror.headSY = w2sY(snake.path.headY, env.ct) + offY;
  return _mirror;
}

/** Web renderOff (FIX 1): interp-head shift + extrapolation, bots smoothed 0.2. */
function computeRenderOffset(
  snake: RenderSnakeLike,
  env: SnakeRenderEnv,
  readOnly: boolean,
): { offX: number; offY: number } {
  const zoom = env.ct.zoom;
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : snake.path.headX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : snake.path.headY;
  const interpX = safePrevX + (snake.path.headX - safePrevX) * env.alpha;
  const interpY = safePrevY + (snake.path.headY - safePrevY) * env.alpha;
  const safeInterpX = Number.isFinite(interpX) ? interpX : snake.path.headX;
  const safeInterpY = Number.isFinite(interpY) ? interpY : snake.path.headY;
  const rawX = (safeInterpX - snake.path.headX) * zoom + (snake.extrapX || 0) * zoom;
  const rawY = (safeInterpY - snake.path.headY) * zoom + (snake.extrapY || 0) * zoom;
  if (snake.isBot && Number.isFinite(rawX) && Number.isFinite(rawY)) {
    if (readOnly) {
      const prev = _smoothOffsets.get(snake.id);
      if (prev !== undefined) return { offX: prev.x, offY: prev.y };
      return { offX: rawX, offY: rawY };
    }
    const prev = _smoothOffsets.get(snake.id);
    if (prev === undefined) {
      _smoothOffsets.set(snake.id, { x: rawX, y: rawY });
    } else {
      const smX = prev.x + (rawX - prev.x) * 0.2;
      const smY = prev.y + (rawY - prev.y) * 0.2;
      _smoothOffsets.set(snake.id, { x: smX, y: smY });
      return { offX: smX, offY: smY };
    }
  }
  return {
    offX: Number.isFinite(rawX) ? rawX : 0,
    offY: Number.isFinite(rawY) ? rawY : 0,
  };
}

// ─── Skin prop caches (per-frame, web cachedGetSkinVisualProps) ─────────────

const _patternVisCache = new Map<string, PresetVisualProps | null>();
const _presetVisCache = new Map<string, PresetVisualProps | null>();
const _demoCache = new Map<string, DemoSkinDef | null>();

function cachedPatternVis(skinId: string): PresetVisualProps | null {
  let v = _patternVisCache.get(skinId);
  if (v === undefined) {
    v = getPatternVisualProps(skinId);
    _patternVisCache.set(skinId, v);
  }
  return v;
}

function cachedPresetVis(skinId: string): PresetVisualProps | null {
  let v = _presetVisCache.get(skinId);
  if (v === undefined) {
    v = getPresetVisualProps(skinId);
    _presetVisCache.set(skinId, v);
  }
  return v;
}

function cachedDemoSkin(skinId: string): DemoSkinDef | null {
  let v = _demoCache.get(skinId);
  if (v === undefined) {
    v = getDemoSkin(skinId);
    _demoCache.set(skinId, v);
  }
  return v;
}

/** The 10 default atlas skins by id (pattern painter inputs). */
const atlasSkinById = new Map(DEFAULT_SKINS.map((s) => [s.id, s] as const));

// ─── NEON SERPENTS (S2) — skin cache / look smoothing / overlap-fade grid ───

/** Resolved Neon Serpents defs by skin id (ns-* / nsx-*). */
const _neonCache = new Map<string, NeonSkinDef | undefined>();

function cachedNeonSkin(skinId: string): NeonSkinDef | undefined {
  let v = _neonCache.get(skinId);
  if (v === undefined) {
    v = getNeonSkin(skinId);
    _neonCache.set(skinId, v);
  }
  return v;
}

/** Drop the cached neon defs + every baked neon sprite (theme change/reset). */
export function invalidateNeonRenderCaches(): void {
  _neonCache.clear();
  invalidateNeonSpriteCaches();
  invalidatePremiumSpriteCaches();
}

/** Per-snake smoothed eye look (web _smoothLookCache — render-snake-atlas). */
const _neonLookCache = new Map<string, number>();

// ── Overlap-fade grid (screen-space, per-frame — web render-snake-atlas
//    :1009-1057 EXACT). Snakes draw in z order (smallest first, self LAST);
//    each self draw queries segments already in the grid (lower z) and fades
//    overlapping parts, then inserts its own visible segments for the next.

const OVERLAP_CELL = 120;
const _overlapBuckets = new Map<number, number[]>();

function overlapKey(cx: number, cy: number): number {
  return ((cx + 4096) << 14) | ((cy + 4096) & 0x3fff);
}

function insertOverlapPoint(sx: number, sy: number, r: number): void {
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(r)) return;
  const k = overlapKey(Math.floor(sx / OVERLAP_CELL), Math.floor(sy / OVERLAP_CELL));
  let b = _overlapBuckets.get(k);
  if (!b) {
    b = [];
    _overlapBuckets.set(k, b);
  }
  b.push(sx, sy, r);
}

/** Web queryOverlapAlpha (:1022-1047): nearest-overlap fade 0.3..1 × base. */
function queryOverlapAlpha(sx: number, sy: number, r: number, baseAlpha = 1): number {
  if (_overlapBuckets.size === 0) return baseAlpha;
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(r)) return baseAlpha;
  const pad = r + 70;
  const cx0 = Math.floor((sx - pad) / OVERLAP_CELL);
  const cx1 = Math.floor((sx + pad) / OVERLAP_CELL);
  const cy0 = Math.floor((sy - pad) / OVERLAP_CELL);
  const cy1 = Math.floor((sy + pad) / OVERLAP_CELL);
  let best = 1;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const b = _overlapBuckets.get(overlapKey(cx, cy));
      if (!b || b.length === 0) continue;
      for (let i = 0; i < b.length; i += 3) {
        const dx = b[i]! - sx;
        const dy = b[i + 1]! - sy;
        const rr = (b[i + 2]! + r) * 0.85;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr) {
          const q = Math.sqrt(d2) / rr;
          if (q < best) best = q;
        }
      }
    }
  }
  return baseAlpha * (0.3 + 0.7 * best);
}

function neonRecordOverlapWalk(
  headSX: number,
  headSY: number,
  walked: WalkResult,
  sxs: Float64Array,
  sys: Float64Array,
  r: number,
  vl: number,
  vr: number,
  vt: number,
  vb: number,
): void {
  insertOverlapPoint(headSX, headSY, r);
  const stride = walked.count > 60 ? 2 : 1;
  for (let i = 0; i < walked.count; i += stride) {
    const wx = walked.xs[i] ?? 0;
    const wy = walked.ys[i] ?? 0;
    if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
    insertOverlapPoint(sxs[i] ?? 0, sys[i] ?? 0, r);
  }
}

// ─── Shape vocabulary (web cosmetics-utils resolveShapeStyle/drawSegmentShape)

export type SegShape =
  | 'circle'
  | 'square'
  | 'diamond'
  | 'spike'
  | 'star'
  | 'hexagon'
  | 'triangle'
  | 'ring';

export function resolveShapeStyle(shapeStyle: string, index: number): SegShape {
  if (shapeStyle === 'dragon') return index % 2 === 1 ? 'spike' : 'circle';
  if (shapeStyle === 'armored') return index % 2 === 1 ? 'square' : 'circle';
  if (shapeStyle === 'crystal') return index % 2 === 1 ? 'diamond' : 'circle';
  if (shapeStyle === 'obsidian') return 'spike';
  if (shapeStyle === 'basilisk') return 'diamond';
  if (shapeStyle === 'stellar') return index % 2 === 1 ? 'star' : 'circle';
  if (shapeStyle === 'fortress') return 'hexagon';
  if (shapeStyle === 'stingray') return 'triangle';
  if (shapeStyle === 'phantom') return 'ring';
  return 'circle';
}

/** Web computeTaperRadius (cosmetics-utils:141-153). */
export function computeTaperRadius(
  index: number,
  totalSegments: number,
  taperStyle: string,
): number {
  const t = index / totalSegments;
  switch (taperStyle) {
    case 'uniform':
      return 1.0;
    case 'natural':
      return Math.max(0.65, 1.25 - t * 0.55);
    case 'wave':
      return 1.0 + Math.sin(index * 0.95) * 0.22;
    case 'heavy':
      return Math.max(0.55, 1.35 - t * 0.8);
    default:
      return 1.0;
  }
}

/** Build a closed segment-shape path in LOCAL (unrotated) space facing +x. */
function segmentShapePath(
  builder: SkPathBuilder,
  r: number,
  shape: SegShape,
): void {
  const angle = 0;
  const perp = Math.PI / 2;
  const back = Math.PI;
  switch (shape) {
    case 'circle':
      builder.addCircle(0, 0, r, false);
      break;
    case 'spike': {
      builder.moveTo(Math.cos(angle) * r * 1.6, Math.sin(angle) * r * 1.6);
      builder.lineTo(Math.cos(perp) * r, Math.sin(perp) * r);
      builder.lineTo(Math.cos(back) * r * 0.3, Math.sin(back) * r * 0.3);
      builder.lineTo(Math.cos(perp + Math.PI) * r, Math.sin(perp + Math.PI) * r);
      builder.close();
      break;
    }
    case 'square': {
      const f = r * 1.15;
      const side = r * 0.85;
      builder.moveTo(Math.cos(angle) * f, Math.sin(angle) * f);
      builder.lineTo(Math.cos(perp) * side, Math.sin(perp) * side);
      builder.lineTo(Math.cos(back) * f * 0.85, Math.sin(back) * f * 0.85);
      builder.lineTo(Math.cos(perp + Math.PI) * side, Math.sin(perp + Math.PI) * side);
      builder.close();
      break;
    }
    case 'diamond': {
      const f = r * 1.4;
      const side = r * 0.8;
      builder.moveTo(Math.cos(angle) * f, Math.sin(angle) * f);
      builder.lineTo(Math.cos(perp) * side, Math.sin(perp) * side);
      builder.lineTo(Math.cos(back) * f * 0.6, Math.sin(back) * f * 0.6);
      builder.lineTo(Math.cos(perp + Math.PI) * side, Math.sin(perp + Math.PI) * side);
      builder.close();
      break;
    }
    case 'star': {
      const or = r * 1.3;
      const ir = r * 0.55;
      const points = 5;
      const step = Math.PI / points;
      for (let i = 0; i < points * 2; i++) {
        const rad = i % 2 === 0 ? or : ir;
        const a = angle + i * step - Math.PI / 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      builder.close();
      break;
    }
    case 'hexagon': {
      const hr = r * 1.3;
      for (let i = 0; i < 6; i++) {
        const a = angle + (Math.PI / 3) * i;
        const px = Math.cos(a) * hr;
        const py = Math.sin(a) * hr;
        if (i === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      builder.close();
      break;
    }
    case 'triangle': {
      builder.moveTo(Math.cos(angle) * r * 1.5, Math.sin(angle) * r * 1.5);
      builder.lineTo(Math.cos(perp) * r * 0.9, Math.sin(perp) * r * 0.9);
      builder.lineTo(Math.cos(perp + Math.PI) * r * 0.9, Math.sin(perp + Math.PI) * r * 0.9);
      builder.close();
      break;
    }
    case 'ring':
      builder.addCircle(0, 0, r, false);
      break;
  }
}

/** B12: segment-shape path with the rotation baked into the vertices so the
 *  fill gradient (screen-space, non-rotating) stays upper-left anchored.
 *  Built around the LOCAL origin — the caller translates the canvas. */
function segmentShapePathRotated(
  builder: SkPathBuilder,
  r: number,
  shape: SegShape,
  angle: number,
): void {
  // Web cosmetics-utils drawSegmentShape (:527-571) computes ALL shape
  // vertices in ABSOLUTE angle space — tip at `angle`, sides at angle+π/2,
  // back at angle+π — with NO extra rotation pass. The old code built each
  // vertex at its absolute angle and THEN rotated it by `angle` again
  // (rot()), double-rotating spike/square/diamond/triangle to 2×angle:
  // shapes visibly pointed off-body as the snake steered ("bot skins look
  // out of body"). Star/hexagon were already absolute and unaffected.
  const perp = angle + Math.PI / 2;
  const back = angle + Math.PI;
  const perp2 = angle + (3 * Math.PI) / 2;
  switch (shape) {
    case 'circle':
      builder.addCircle(0, 0, r, false);
      break;
    case 'spike': {
      builder.moveTo(Math.cos(angle) * r * 1.6, Math.sin(angle) * r * 1.6);
      builder.lineTo(Math.cos(perp) * r, Math.sin(perp) * r);
      builder.lineTo(Math.cos(back) * r * 0.3, Math.sin(back) * r * 0.3);
      builder.lineTo(Math.cos(perp2) * r, Math.sin(perp2) * r);
      builder.close();
      break;
    }
    case 'square': {
      const f = r * 1.15;
      const side = r * 0.85;
      builder.moveTo(Math.cos(angle) * f, Math.sin(angle) * f);
      builder.lineTo(Math.cos(perp) * side, Math.sin(perp) * side);
      builder.lineTo(Math.cos(back) * f * 0.85, Math.sin(back) * f * 0.85);
      builder.lineTo(Math.cos(perp2) * side, Math.sin(perp2) * side);
      builder.close();
      break;
    }
    case 'diamond': {
      const f = r * 1.4;
      const side = r * 0.8;
      builder.moveTo(Math.cos(angle) * f, Math.sin(angle) * f);
      builder.lineTo(Math.cos(perp) * side, Math.sin(perp) * side);
      builder.lineTo(Math.cos(back) * f * 0.6, Math.sin(back) * f * 0.6);
      builder.lineTo(Math.cos(perp2) * side, Math.sin(perp2) * side);
      builder.close();
      break;
    }
    case 'star': {
      const or = r * 1.3;
      const ir = r * 0.55;
      const points = 5;
      const stepA = Math.PI / points;
      for (let i = 0; i < points * 2; i++) {
        const rad = i % 2 === 0 ? or : ir;
        const a = angle + i * stepA - Math.PI / 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      builder.close();
      break;
    }
    case 'hexagon': {
      const hr = r * 1.3;
      for (let i = 0; i < 6; i++) {
        const a = angle + (Math.PI / 3) * i;
        const px = Math.cos(a) * hr;
        const py = Math.sin(a) * hr;
        if (i === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      builder.close();
      break;
    }
    case 'triangle': {
      builder.moveTo(Math.cos(angle) * r * 1.5, Math.sin(angle) * r * 1.5);
      builder.lineTo(Math.cos(perp) * r * 0.9, Math.sin(perp) * r * 0.9);
      builder.lineTo(Math.cos(perp2) * r * 0.9, Math.sin(perp2) * r * 0.9);
      builder.close();
      break;
    }
    case 'ring':
      builder.addCircle(0, 0, r, false);
      break;
  }
}

// B12: cached radial-gradient fill — lighten(0.3) @0 → color @0.6 →
// darken(0.3) @1, center (−0.3r, −0.3r), radius 1.1r (cosmetics-utils :510-517).
const _shapeGradCache = new Map<string, SkPaint>();
const SHAPE_GRAD_CAP = 96;

function shapeGradientPaint(color: string, r: number): SkPaint {
  const key = `${color}|${Math.max(1, Math.round(r))}`;
  let p = _shapeGradCache.get(key);
  if (!p) {
    const rr = Math.max(1, Math.round(r));
    p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: -rr * 0.3, y: -rr * 0.3 },
        rr * 1.1,
        [skColor(lightenHex(color, 0.3)), skColor(color), skColor(darkenHex(color, 0.3))],
        [0, 0.6, 1],
        TileMode.Clamp,
      ),
    );
    if (_shapeGradCache.size >= SHAPE_GRAD_CAP) {
      const first = _shapeGradCache.keys().next().value;
      if (first !== undefined) _shapeGradCache.delete(first);
    }
    _shapeGradCache.set(key, p);
  }
  return p;
}

/**
 * Glow underlay — web getGlowSprite blit (cosmetics-utils :392-445): one
 * sprite holding a soft halo (r*2.8) + 3D gradient body. Drawn directly with
 * cached gradient paints — same pixels, no offscreen surface, no WebGL
 * context (MakeOffscreen contexts die at Chrome's ~16 cap and blit white).
 */
function drawShapeGlowDirect(
  canvas: SkCanvas,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number,
): void {
  const R = Math.max(2, Math.round(r));
  canvas.save();
  canvas.translate(x, y);
  canvas.drawCircle(0, 0, R * 2.8, shapeHaloPaint(color, R, alpha));
  canvas.drawCircle(0, 0, R, gradCirclePaint(color, R, alpha));
  canvas.restore();
}

/**
 * Web drawSegmentShape (cosmetics-utils:451-575) — glow sprite underlay +
 * 3D gradient shape. `angle` is the segment direction (screen radians).
 */
function drawSegmentShapeSkia(
  canvas: SkCanvas,
  x: number,
  y: number,
  radius: number,
  angle: number,
  shape: SegShape,
  color: string,
  glowEnabled: boolean,
): void {
  const r = Math.max(radius, 1);

  if (shape === 'ring') {
    if (glowEnabled) drawShapeGlowDirect(canvas, x, y, r, color, 0.4);
    // 3D gradient body at 0.35 alpha
    canvas.save();
    canvas.translate(x, y);
    canvas.drawCircle(0, 0, r, gradCirclePaint(color, r, 0.35));
    canvas.restore();
    // solid outline ring
    canvas.drawCircle(x, y, r, strokePaint(color, r * 0.25, 1));
    return;
  }

  if (glowEnabled) drawShapeGlowDirect(canvas, x, y, r, color, 1);

  // 3D gradient fill for circles; flat gradient-colored fill for shapes
  if (shape === 'circle') {
    canvas.save();
    canvas.translate(x, y);
    canvas.drawCircle(0, 0, r, gradCirclePaint(color, r));
    canvas.restore();
    return;
  }

  // Non-circle shapes (B12): fill with the web's radial gradient —
  // lighten(0.3) → color @0.6 → darken(0.3), centered at (x−0.3r, y−0.3r)
  // radius r*1.1 (cosmetics-utils.ts:510-517). The gradient must NOT rotate
  // with the shape: vertices are rotated, the canvas is only translated, so
  // the cached gradient paint (center −0.3r,−0.3r in local space) matches the
  // web's screen-space gradient for every segment.
  const builder = Skia.PathBuilder.Make();
  segmentShapePathRotated(builder, r, shape, angle);
  const path = builder.build();
  canvas.save();
  canvas.translate(x, y);
  canvas.drawPath(path, shapeGradientPaint(color, r));
  canvas.restore();
}

// ─── Atlas pattern painter (web atlas.ts renderBodySprite :206-526) ─────────
// The web bakes 8 rotated body sprites per skin (SPRITE_SIZE 64, sprite circle
// radius 30). Skia re-creates the look with a pattern-appropriate base circle
// plus a rotated vector overlay at ANY size (web bakes at any size — B7
// removed the old r<4.5 gate). Sprite-space constants scale by k = r/32.

function paintAtlasPatternOverlay(
  canvas: SkCanvas,
  pattern: string,
  sx: number,
  sy: number,
  r: number,
  segAngle: number,
  bodyColor: string,
  headColor: string,
  accentColor: string,
  segmentIndex: number,
  timeMs: number,
): void {
  const deg = (segAngle * 180) / Math.PI;
  canvas.save();
  canvas.translate(sx, sy);
  canvas.rotate(deg, 0, 0);

  switch (pattern) {
    case 'striped': {
      // 3 accent bands (5 slots, s=0,2,4) spanning the sprite width
      const stripeW = (r * 2) / 5;
      const paint = fillPaint(accentColor);
      for (let s = 0; s < 5; s += 2) {
        const bx = -r + s * stripeW;
        canvas.drawRect(Skia.XYWHRect(bx, -r, stripeW, r * 2), paint);
      }
      break;
    }
    case 'spotted': {
      const spotR = r * 0.18;
      const paint = fillPaint(accentColor);
      const spots: Array<[number, number]> = [
        [-r * 0.4, -r * 0.3],
        [r * 0.3, r * 0.2],
        [-r * 0.1, r * 0.45],
        [r * 0.5, -r * 0.4],
        [-r * 0.5, r * 0.1],
      ];
      for (const [dx, dy] of spots) {
        canvas.drawCircle(dx, dy, spotR, paint);
      }
      break;
    }
    case 'spiral': {
      // B7: 300-point Fibonacci spiral polyline lw2 α0.6 + 12 golden dots r1.5
      // (web atlas.ts :270-303, sprite units × k = r/32).
      const k = r / 32;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      const spiralPaint = strokePaint(accentColor, 2 * k, 0.6);
      const builder = Skia.PathBuilder.Make();
      const spiralOffset = segmentIndex * 0.5;
      const maxSpiralR = 30 * k;
      for (let t = 0; t < 300; t++) {
        const theta = t * 0.1 + spiralOffset;
        const spiralR = (2 + t * 0.08) * k;
        if (spiralR > maxSpiralR) break;
        const px = Math.cos(theta) * spiralR;
        const py = Math.sin(theta) * spiralR;
        if (t === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      canvas.drawPath(builder.build(), spiralPaint);
      const dotPaint = fillPaint(accentColor, 0.4);
      for (let i = 0; i < 12; i++) {
        const a = i * goldenAngle + segmentIndex;
        const dr = Math.sqrt(i / 12) * r * 0.75;
        canvas.drawCircle(Math.cos(a) * dr, Math.sin(a) * dr, 1.5 * k, dotPaint);
      }
      break;
    }
    case 'cyber': {
      // B7: darkened base + 8px grid traces (jogging verticals + horizontals)
      // + 3 nodes r2.5 (web atlas.ts :307-355, sprite units × k).
      const k = r / 32;
      const gridStep = 8 * k;
      const line = strokePaint(accentColor, 1.5 * k, 0.7);
      // jogging vertical traces (web gx loop across the sprite width)
      for (let gx = -r + gridStep; gx < r; gx += gridStep) {
        const jitter = ((segmentIndex * 3 + Math.floor(gx / k)) % 5) * 2 * k;
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(gx, -r * 0.6);
        builder.lineTo(gx, -r * 0.1);
        builder.lineTo(gx + jitter, 0);
        canvas.drawPath(builder.build(), line);
      }
      // horizontal traces
      for (let gy = -r + gridStep; gy < r; gy += gridStep) {
        canvas.drawLine(-r * 0.3, gy, r * 0.5, gy, line);
      }
      // nodes
      const node = fillPaint(accentColor, 0.9);
      const nodeR = 2.5 * k;
      canvas.drawCircle(0, -r * 0.5, nodeR, node);
      canvas.drawCircle(r * 0.4, 0, nodeR, node);
      canvas.drawCircle(-r * 0.2, r * 0.4, nodeR, node);
      break;
    }
    case 'lava': {
      // B7: 6 STATIC radial-gradient blobs over the darkened base (web
      // atlas.ts :357-387) — no pulsing (baked deterministic on web).
      const lavaColors = [bodyColor, accentColor, '#ff4400', '#ffaa00'];
      for (let li = 0; li < 6; li++) {
        const seed = segmentIndex * 7 + li * 13;
        const bx = Math.sin(seed) * r * 0.5;
        const by = Math.cos(seed * 1.3) * r * 0.5;
        const br = r * (0.2 + (li % 3) * 0.1);
        canvas.drawCircle(
          bx,
          by,
          br,
          demoRadialGradientFill(
            bx,
            by,
            br,
            [
              [0, lavaColors[li % lavaColors.length] ?? accentColor],
              [1, 'rgba(0,0,0,0)'],
            ],
            false,
          ),
        );
      }
      break;
    }
    case 'pulse': {
      // web pulse pattern is baked STATIC per segment index (atlas.ts
      // :390-403) — 4 concentric accent rings, no animation.
      const ringPaint = strokePaint(accentColor, Math.max(1, r * 0.06), 0.5);
      const ringCount = 4;
      for (let ri = 1; ri <= ringCount; ri++) {
        canvas.drawCircle(0, 0, (r / (ringCount + 1)) * ri, ringPaint);
      }
      break;
    }
    case 'gradient': {
      // gradient base is a LINEAR body→head diagonal painted by the caller
      // (B7) — no overlay pattern on top.
      break;
    }
    case 'solid':
    default:
      break;
  }

  // 3D linear light overlay (web :753-760) — lighter top-left, darker bottom-right.
  // PERF: the shader geometry is pure local space (−r,−r → r,r) so the paint is
  // cached per rounded-radius bucket instead of rebuilt for every segment
  // (the web bakes this overlay into its atlas sprites — the native equivalent
  // must not allocate a Paint+shader per segment per frame either).
  const overlayPaint = lightOverlayPaint(r);
  canvas.drawCircle(0, 0, r, overlayPaint);
  canvas.restore();
}

const _lightOverlayCache = new Map<number, SkPaint>();
const LIGHT_OVERLAY_CAP = 48;

function lightOverlayPaint(r: number): SkPaint {
  const key = Math.max(1, Math.round(r));
  let p = _lightOverlayCache.get(key);
  if (!p) {
    const rr = key;
    p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setShader(
      Skia.Shader.MakeLinearGradient(
        { x: -rr, y: -rr },
        { x: rr, y: rr },
        [
          skColor('rgba(255,255,255,0.18)'),
          skColor('rgba(255,255,255,0.0)'),
          skColor('rgba(0,0,0,0.0)'),
          skColor('rgba(0,0,0,0.2)'),
        ],
        [0, 0.45, 0.55, 1],
        TileMode.Clamp,
      ),
    );
    if (_lightOverlayCache.size >= LIGHT_OVERLAY_CAP) {
      const first = _lightOverlayCache.keys().next().value;
      if (first !== undefined) _lightOverlayCache.delete(first);
    }
    _lightOverlayCache.set(key, p);
  }
  return p;
}

// B7: cached LINEAR bodyColor→headColor diagonal base paint for 'gradient'
// atlas skins (web atlas.ts :249-258 — createLinearGradient over the region).
const _atlasGradCache = new Map<string, SkPaint>();
const ATLAS_GRAD_CAP = 64;

function atlasGradientPaint(bodyColor: string, headColor: string, r: number): SkPaint {
  const key = `${bodyColor}|${headColor}|${Math.max(1, Math.round(r))}`;
  let p = _atlasGradCache.get(key);
  if (!p) {
    const rr = Math.max(1, Math.round(r));
    p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setShader(
      Skia.Shader.MakeLinearGradient(
        { x: -rr, y: -rr },
        { x: rr, y: rr },
        [skColor(bodyColor), skColor(headColor)],
        [0, 1],
        TileMode.Clamp,
      ),
    );
    if (_atlasGradCache.size >= ATLAS_GRAD_CAP) {
      const first = _atlasGradCache.keys().next().value;
      if (first !== undefined) _atlasGradCache.delete(first);
    }
    _atlasGradCache.set(key, p);
  }
  return p;
}

/** Head color override for custom-lab skins (web getSegmentColorForSnake parity). */
function customHeadColor(segments: Array<{ color: string; shape: string; glow: boolean; sizeScale?: number }>): string | null {
  return segments.length > 0 ? segments[0]!.color : null;
}

// ─── Epic / legendary effects (web atlasManager.applyEpicEffect :771-834) ───

function applyEpicHeadEffect(
  canvas: SkCanvas,
  animation: string,
  timeMs: number,
  sx: number,
  sy: number,
  headDrawSize: number,
  color: string,
  zoom: number,
): void {
  switch (animation) {
    case 'pulse': {
      // scale handled by the caller via pulseScale()
      break;
    }
    case 'flow': {
      // canvas2D hue-rotate → additive tint pulsing with the flow phase
      const shift = Math.sin(timeMs * 2) * 0.5 + 0.5;
      canvas.drawCircle(
        sx,
        sy,
        headDrawSize / 2,
        additiveFillPaint(lightenHex(color, 0.4), 0.08 * shift),
      );
      break;
    }
    case 'glow': {
      const intensity = 0.3 + 0.2 * Math.sin(timeMs * 3);
      const glowR = headDrawSize / 2 + LEGENDARY_GLOW_SIZE * zoom;
      canvas.drawCircle(sx, sy, glowR, additiveFillPaint(color, intensity * 0.5));
      break;
    }
    case 'lava': {
      const cycle = (Math.sin(timeMs * 1.5) + 1) / 2;
      const lr = Math.round(180 + (255 - 180) * cycle);
      const lg = Math.round(40 + (120 - 40) * cycle);
      const lb = Math.round(0 + (20 - 0) * cycle);
      const hex = `#${lr.toString(16).padStart(2, '0')}${lg.toString(16).padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`;
      // shadowBlur 12+cycle*8 → blurred halo
      canvas.drawCircle(sx, sy, headDrawSize / 2 + (12 + cycle * 8) * 0.5, blurFillPaint(hex, (12 + cycle * 8) * 0.5, 0.6));
      break;
    }
    case 'cyberpulse': {
      const flash = Math.sin(timeMs * 8) > 0.7 ? 0.4 : 0;
      if (flash > 0) {
        const s = headDrawSize / 2 + LEGENDARY_GLOW_SIZE * zoom * 0.5;
        canvas.drawCircle(sx, sy, s, additiveFillPaint('#00ccff', flash));
      }
      break;
    }
  }
}

function pulseScale(animation: string, timeMs: number): number {
  return animation === 'pulse' ? 1 + 0.08 * Math.sin(timeMs * 4) : 1;
}

// ─── Legendary particles (web atlas.ts emitter :852-934) ────────────────────

interface LegendParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
}

const LEGENDARY_EMITTER_CONFIG = {
  rate: 30,
  speed: 40,
  lifetime: 0.8,
  radius: 3,
  spread: Math.PI * 0.6,
  gravity: -30,
};

const legendaryPools = new Map<string, LegendParticle[]>();
const renderedLegendaryIds = new Set<string>();
let legendLastEmit = 0;
let legendAccumulator = 0;

function emitLegendaryParticles(snake: RenderSnakeLike, timeMs: number): void {
  const rawDt = timeMs - legendLastEmit;
  legendLastEmit = timeMs;
  if (legendLastEmit === 0 || rawDt <= 0 || snake.path.length === 0) return;
  const dt = Math.min(rawDt, 100);
  legendAccumulator += (dt / 1000) * LEGENDARY_EMITTER_CONFIG.rate;
  const count = Math.floor(legendAccumulator);
  legendAccumulator -= count;
  const capped = Math.min(count, 6);
  if (capped <= 0) return;

  const pool = legendaryPools.get(snake.id) ?? [];
  const backAngle = snake.angle + Math.PI;
  for (let i = 0; i < capped; i++) {
    const spreadAngle = backAngle + (Math.random() - 0.5) * LEGENDARY_EMITTER_CONFIG.spread;
    const speed = LEGENDARY_EMITTER_CONFIG.speed * (0.5 + Math.random() * 0.5);
    pool.push({
      x: snake.path.headX + (Math.random() - 0.5) * 6,
      y: snake.path.headY + (Math.random() - 0.5) * 6,
      vx: Math.cos(spreadAngle) * speed,
      vy: Math.sin(spreadAngle) * speed + LEGENDARY_EMITTER_CONFIG.gravity,
      life: LEGENDARY_EMITTER_CONFIG.lifetime,
      maxLife: LEGENDARY_EMITTER_CONFIG.lifetime,
      radius: LEGENDARY_EMITTER_CONFIG.radius * (0.6 + Math.random() * 0.4),
    });
  }
  if (pool.length > 240) pool.splice(0, pool.length - 240);
  legendaryPools.set(snake.id, pool);
  renderedLegendaryIds.add(snake.id);
}

function updateLegendaryParticles(): void {
  const dt = 1 / 60;
  for (const pool of legendaryPools.values()) {
    for (let i = pool.length - 1; i >= 0; i--) {
      const p = pool[i]!;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) pool.splice(i, 1);
    }
  }
  // Prune pools of snakes that no longer render (web :1003-1008)
  if ((_frameCounter & 127) === 0 && legendaryPools.size > 0) {
    for (const pid of legendaryPools.keys()) {
      if (!renderedLegendaryIds.has(pid)) legendaryPools.delete(pid);
    }
    renderedLegendaryIds.clear();
  }
}

function drawLegendaryParticles(canvas: SkCanvas, snake: RenderSnakeLike, env: SnakeRenderEnv, offX: number, offY: number): void {
  const pool = legendaryPools.get(snake.id);
  if (!pool || pool.length === 0) return;
  const zoom = env.ct.zoom;
  const vl = -40;
  const vr = env.width + 40;
  const vt = -40;
  const vb = env.height + 40;
  for (const p of pool) {
    const px = w2sX(p.x, env.ct) + offX;
    const py = w2sY(p.y, env.ct) + offY;
    if (px < vl || px > vr || py < vt || py > vb) continue;
    const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    canvas.drawCircle(px, py, p.radius * zoom, fillPaint('#fbbf24', alpha * 0.8));
  }
}

// ─── Demo-skin pipeline (web demo-renderer.ts port) ─────────────────────────

const TRAIL_LEN_SCALE = 0.125;
const TAU = Math.PI * 2;

interface DemoPart {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  r: number;
  grow: number;
  life: number;
  max: number;
  color: string;
  shape: string;
  rot: number;
  vr: number;
  a0: number;
  add: boolean;
  hue?: number;
}

export interface DemoFxState {
  parts: DemoPart[];
  trailAcc: number;
}

/** Factory for per-canvas demo fx state (world renderer keys by snake id;
 *  shop previews own one per card). */
export function createDemoFxState(): DemoFxState {
  return { parts: [], trailAcc: 0 };
}

const demoFxStates = new Map<string, DemoFxState>();
const renderedDemoIds = new Set<string>();

// Palette LUT (web lutFor/colAt)
const LUT_N = 40;
const demoLuts = new Map<string, string[]>();

function lutFor(skin: DemoSkinDef): string[] {
  let l = demoLuts.get(skin.id);
  if (l) return l;
  l = [];
  const pal = skin.palette;
  const segs = Math.max(1, pal.length - 1);
  for (let i = 0; i < LUT_N; i++) {
    const f = (i / (LUT_N - 1)) * segs;
    const idx = Math.min(segs - 1, Math.floor(f));
    l.push(mixHex(pal[idx] ?? pal[0] ?? '#22c55e', pal[idx + 1] ?? pal[idx] ?? '#22c55e', f - idx));
  }
  demoLuts.set(skin.id, l);
  return l;
}

function colAt(skin: DemoSkinDef, t: number): string {
  const l = lutFor(skin);
  let i = Math.round(t * (LUT_N - 1));
  if (i < 0) i = 0;
  if (i > LUT_N - 1) i = LUT_N - 1;
  return l[i] ?? skin.palette[0] ?? '#22c55e';
}

function rgbOf(hex: string): [number, number, number] {
  return hexToRgb(hex);
}

function toHex(n: number): string {
  const s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
  return s.length < 2 ? '0' + s : s;
}

function mixHex(a: string, b: string, k: number): string {
  const c1 = rgbOf(a);
  const c2 = rgbOf(b);
  return (
    '#' +
    toHex(c1[0] + (c2[0] - c1[0]) * k) +
    toHex(c1[1] + (c2[1] - c1[1]) * k) +
    toHex(c1[2] + (c2[2] - c1[2]) * k)
  );
}

// hueCycle engine (web rgbToHsl/hslToHex/hueRotated)
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return '#' + toHex((r + m) * 255) + toHex((g + m) * 255) + toHex((b + m) * 255);
}

const HUE_CACHE = new Map<string, string>();

function hueRotated(hex: string, deg: number): string {
  const q = Math.round(deg / 2) * 2;
  const key = hex + '|' + q;
  const hit = HUE_CACHE.get(key);
  if (hit) return hit;
  const [r, g, b] = rgbOf(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const out = hslToHex(h + q, s, l);
  if (HUE_CACHE.size > 512) HUE_CACHE.clear();
  HUE_CACHE.set(key, out);
  return out;
}

function hueCycleDeg(skin: DemoSkinDef, timeSec: number, t: number): number {
  const hc = skin.hueCycle;
  if (!hc) return 0;
  return timeSec * hc.speed + t * (hc.span || 60);
}

function demoHash(i: number, seed: number): number {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function pickColor(arr: string[], r: number): string {
  return arr[Math.floor(r * arr.length) % arr.length] ?? '#ffffff';
}

function withAlphaHex(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  const aa = Math.max(0, Math.min(1, a));
  return `rgba(${r},${g},${b},${aa.toFixed(2)})`;
}

/** spawnDemoTrail (web :2429-2501) — trail particles ×TRAIL_LEN_SCALE 0.125. */
export function spawnDemoTrail(fx: DemoFxState, skin: DemoSkinDef, dt: number, px: number, py: number, pr: number): void {
  const tr = skin.trail;
  if (!tr) return;
  const p = tr.params as {
    rate?: number;
    size?: number;
    life?: number;
    rise?: number;
    drift?: number;
    grow?: number;
    gravity?: number;
    spin?: number;
    colors?: string[];
  };
  fx.trailAcc += (p.rate ?? 10) * dt;
  let guard = 0;
  while (fx.trailAcc >= 1 && guard++ < 6) {
    fx.trailAcc -= 1;
    const rx = px + (Math.random() - 0.5) * pr * 1.7;
    const ry = py + (Math.random() - 0.5) * pr * 1.7;
    const c: string = p.colors ? pickColor(p.colors, Math.random()) : '#ffffff';
    const life = (p.life ?? 1) * TRAIL_LEN_SCALE * (0.7 + Math.random() * 0.6);
    const size = p.size ?? 2;
    switch (tr.type) {
      case 'embers':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 22, vy: -(p.rise ?? 20) * (0.5 + Math.random() * 0.8), g: -14, drag: 0.985, r: size * (0.5 + Math.random() * 0.7), color: c, life, shape: 'dot' });
        break;
      case 'frost':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8), vy: (Math.random() - 0.5) * (p.drift ?? 8), r: size * (0.6 + Math.random() * 0.7), color: c, life, shape: 'cross', rot: Math.random() * TAU, vr: 0.7 });
        break;
      case 'dataPulse':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8), vy: (Math.random() - 0.5) * (p.drift ?? 8), r: size * (0.6 + Math.random() * 0.6), color: c, life, shape: 'square' });
        break;
      case 'nebula':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, r: size * (0.6 + Math.random() * 0.7), grow: p.grow ?? 4, color: c, life, shape: 'blob', a0: 0.28 });
        break;
      case 'flakes':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 26, vy: -8 - Math.random() * 14, g: p.gravity ?? 30, r: size * (0.6 + Math.random() * 0.7), color: c, life, shape: 'shard', rot: Math.random() * TAU, vr: (Math.random() - 0.5) * (p.spin ?? 5), add: false });
        break;
      case 'acid':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 14, vy: Math.random() * 10, g: p.gravity ?? 60, drag: 0.99, r: size * (0.5 + Math.random() * 0.8), color: c, life, shape: 'dot' });
        break;
      case 'artifacts':
        addPart(fx, { x: rx + (Math.random() - 0.5) * 10, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 6), vy: 0, r: size * (0.5 + Math.random()), color: c, life, shape: 'slab' });
        break;
      case 'spectrum':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8), vy: (Math.random() - 0.5) * (p.drift ?? 8), r: size * (0.6 + Math.random() * 0.6), life, shape: 'ring', hue: (performance.now() / 1000 * ((tr.params as { hueSpeed?: number }).hueSpeed ?? 90)) % 360, a0: 0.8 });
        break;
      case 'smoke':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 10, vy: -6 - Math.random() * 8, r: size * (0.5 + Math.random() * 0.6), grow: p.grow ?? 4, color: c, life, shape: 'blob', a0: 0.3, add: false });
        break;
      case 'bubbles':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 12, vy: -(p.rise ?? 20) * (0.4 + Math.random() * 0.7), drag: 0.995, r: size * (0.4 + Math.random() * 0.9), color: c, life, shape: 'bubble', add: false, a0: 0.85 });
        break;
      case 'sparks':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 70, vy: (Math.random() - 0.5) * 70, g: p.gravity ?? 30, drag: 0.94, r: size, color: c, life, shape: 'spark' });
        break;
      case 'goldDust':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8), vy: -(Math.random() * (p.drift ?? 8) * 0.6), r: size * (0.6 + Math.random() * 0.8), color: c, life, shape: 'star', rot: Math.random() * TAU, vr: 1.2 });
        break;
      case 'wisps':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 10, vy: -(p.rise ?? 16) * (0.4 + Math.random() * 0.7), g: -8, drag: 0.99, r: size * (0.5 + Math.random() * 0.6), grow: p.grow ?? 4, color: c, life, shape: 'blob', a0: 0.34 });
        break;
      case 'motes':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 6), vy: (Math.random() - 0.5) * (p.drift ?? 6), drag: 1, r: size * (0.5 + Math.random() * 0.7), color: c, life, shape: 'dot', a0: 0.85 });
        break;
      case 'petals':
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8) - 6, vy: -6 - Math.random() * 8, g: 26, drag: 0.99, r: size * (0.6 + Math.random() * 0.6), color: c, life, shape: 'petal', rot: Math.random() * TAU, vr: 1.6 + Math.random(), add: false, a0: 0.95 });
        break;
      case 'siren': {
        const ph3 = Math.floor(performance.now() / 170) % (p.colors ? p.colors.length : 2);
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift ?? 8), vy: (Math.random() - 0.5) * (p.drift ?? 8), drag: 0.99, r: size * (0.6 + Math.random() * 0.7), color: p.colors ? p.colors[ph3] ?? '#ffffff' : '#ffffff', life, shape: 'dot', a0: 0.95 });
        break;
      }
      default:
        addPart(fx, { x: rx, y: ry, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, r: size * (0.6 + Math.random() * 0.6), color: c, life, shape: 'dot' });
        break;
    }
  }
}

interface PartInit {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  g?: number;
  drag?: number;
  r?: number;
  grow?: number;
  color?: string;
  life: number;
  shape?: string;
  rot?: number;
  vr?: number;
  a0?: number;
  add?: boolean;
  hue?: number;
}

function addPart(s: DemoFxState, o: PartInit): void {
  if (s.parts.length >= 160) return;
  s.parts.push({
    x: o.x,
    y: o.y,
    vx: o.vx || 0,
    vy: o.vy || 0,
    g: o.g || 0,
    drag: o.drag === undefined ? 1 : o.drag,
    r: o.r || 2,
    grow: o.grow || 0,
    life: o.life,
    max: o.life,
    color: o.color || '#ffffff',
    shape: o.shape || 'dot',
    rot: o.rot || 0,
    vr: o.vr || 0,
    a0: o.a0 === undefined ? 1 : o.a0,
    add: o.add !== false,
    hue: o.hue,
  });
}

export function updateDemoParts(s: DemoFxState, dt: number): void {
  const arr = s.parts;
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i]!;
    p.life -= dt;
    if (p.life <= 0) {
      arr[i] = arr[arr.length - 1]!;
      arr.pop();
      continue;
    }
    p.vy += p.g * dt;
    p.vx *= p.drag;
    p.vy *= p.drag;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.r += p.grow * dt;
    p.rot += p.vr * dt;
  }
}

/** demoRadiiArray — UNIFORM body (web :2732-2743). */
export function demoRadiiArray(n: number, baseR: number): Float64Array {
  const out = new Float64Array(n);
  out.fill(baseR);
  return out;
}

/** Web drawGlow — boost-gated additive spine glow (two passes). */
export function demoDrawGlow(
  canvas: SkCanvas,
  skin: DemoSkinDef,
  sxs: Float64Array,
  sys: Float64Array,
  count: number,
  headR: number,
  timeSec: number,
  boosting: boolean,
): void {
  const g = skin.glow;
  if (!g || !boosting) return;
  const pulse = 1 + (g.pulse || 0) * Math.sin(timeSec * 3.1);
  const st = (g.strength || 0.6) * pulse;
  const spine = spinePath(sxs, sys, count);
  canvas.drawPath(spine, additiveStrokePaint(g.color, headR * 4.2, 0.09 * st, true));
  const spine2 = spinePath(sxs, sys, count);
  canvas.drawPath(spine2, additiveStrokePaint(g.color, headR * 2.4, 0.16 * st, true));
}

function spinePath(sxs: Float64Array, sys: Float64Array, count: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(sxs[0] ?? 0, sys[0] ?? 0);
  for (let i = 1; i < count; i++) {
    builder.lineTo(sxs[i] ?? 0, sys[i] ?? 0);
  }
  return builder.build();
}

function demoTangent(sxs: Float64Array, sys: Float64Array, count: number, i: number): [number, number] {
  const a = Math.max(0, i - 1);
  const b = Math.min(count - 1, i + 1);
  const dx = (sxs[a] ?? 0) - (sxs[b] ?? 0);
  const dy = (sys[a] ?? 0) - (sys[b] ?? 0);
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 0.0001) return [1, 0];
  return [dx / d, dy / d];
}

/** Web drawBody — palette-gradient round strokes + scale ridges. */
export function demoDrawBody(
  canvas: SkCanvas,
  skin: DemoSkinDef,
  sxs: Float64Array,
  sys: Float64Array,
  radii: Float64Array,
  count: number,
  timeSec: number,
): void {
  const n = count;
  for (let i = 0; i < n - 1; i++) {
    const base = colAt(skin, i / (n - 1));
    const color = skin.hueCycle ? hueRotated(base, hueCycleDeg(skin, timeSec, i / (n - 1))) : base;
    canvas.drawLine(
      sxs[i] ?? 0,
      sys[i] ?? 0,
      sxs[i + 1] ?? 0,
      sys[i + 1] ?? 0,
      strokePaint(color, (radii[i] ?? 3) + (radii[i + 1] ?? 3), 1, true),
    );
  }
  // scale ridges — what reads as "scales" (web :223-235)
  const ridge = strokePaint('rgba(0,0,0,0.15)', 1, 1);
  const builder = Skia.PathBuilder.Make();
  for (let j = 2; j < n - 1; j += 2) {
    const tg = demoTangent(sxs, sys, n, j);
    const nx = -tg[1];
    const ny = tg[0];
    const r = (radii[j] ?? 3) * 0.9;
    if (r < 1.2) continue;
    const sx = sxs[j] ?? 0;
    const sy = sys[j] ?? 0;
    builder.moveTo(sx - nx * r, sy - ny * r);
    builder.quadTo(sx - tg[0] * r * 0.55, sy - tg[1] * r * 0.55, sx + nx * r, sy + ny * r);
  }
  canvas.drawPath(builder.build(), ridge);
}

/** star4 — 8-point soft star (web :291-304). `additive` mirrors the canvas
 *  globalCompositeOperation='lighter' contexts the web calls it inside. */
function demoStar4(canvas: SkCanvas, x: number, y: number, r: number, color: string, alpha: number, additive = false): void {
  const paint = additive
    ? additiveFillPaint(withAlphaHex(color, alpha))
    : fillPaint(withAlphaHex(color, alpha));
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(x, y - r);
  builder.lineTo(x + r * 0.3, y - r * 0.3);
  builder.lineTo(x + r, y);
  builder.lineTo(x + r * 0.3, y + r * 0.3);
  builder.lineTo(x, y + r);
  builder.lineTo(x - r * 0.3, y + r * 0.3);
  builder.lineTo(x - r, y);
  builder.lineTo(x - r * 0.3, y - r * 0.3);
  builder.close();
  canvas.drawPath(builder.build(), paint);
}

// ─── Canvas-2D → Skia shims for the demo pattern painters ───────────────────
// Web demo-renderer.ts draws ellipses with ctx.ellipse(cx,cy,rx,ry,rot,…) —
// Skia's drawOval is axis-aligned, so rotation goes through save/rotate.
// jagged() and the rotated-rect/gradient cases port 1:1 below.

/** ctx.ellipse(x, y, rx, ry, rot, 0, TAU) fill or stroke via `paint`. */
function demoEllipse(
  canvas: SkCanvas,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rotRad: number,
  paint: SkPaint,
): void {
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate((rotRad * 180) / Math.PI, 0, 0);
  canvas.drawOval(Skia.XYWHRect(-rx, -ry, rx * 2, ry * 2), paint);
  canvas.restore();
}

/** ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI) — HALF ellipse arc, stroked. */
function demoHalfEllipse(
  canvas: SkCanvas,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rotRad: number,
  paint: SkPaint,
): void {
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate((rotRad * 180) / Math.PI, 0, 0);
  const path = Skia.PathBuilder.Make()
    .addArc(Skia.XYWHRect(-rx, -ry, rx * 2, ry * 2), 0, 180)
    .build();
  canvas.drawPath(path, paint);
  canvas.restore();
}

/** ctx.translate(cx,cy) + ctx.rotate(ang) + ctx.fillRect(-w/2,-h/2,w,h). */
function demoRotRect(
  canvas: SkCanvas,
  cx: number,
  cy: number,
  angRad: number,
  w: number,
  h: number,
  paint: SkPaint,
): void {
  canvas.save();
  canvas.translate(cx, cy);
  canvas.rotate((angRad * 180) / Math.PI, 0, 0);
  canvas.drawRect(Skia.XYWHRect(-w / 2, -h / 2, w, h), paint);
  canvas.restore();
}

/** jagged (web :269-289) — 3+ step polyline with deterministic hash jitter.
 *  Every web call site runs inside globalCompositeOperation='lighter' with
 *  lineCap='round' (arcs :594, bolt :772, coralBranches :1609, emberVeins
 *  :1648, lightningField :1823, teslaArcs :1852, iceCliff :2044, field :2349),
 *  so the stroke is additive + round-capped. */
function demoJagged(
  canvas: SkCanvas,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  steps: number,
  amp: number,
  seed: number,
  color: string,
  w: number,
  alpha: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(ax, ay);
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const o = (demoHash(i * 3.7 + seed, 1.9) - 0.5) * 2 * amp;
    builder.lineTo(ax + dx * f + nx * o, ay + dy * f + ny * o);
  }
  builder.lineTo(bx, by);
  canvas.drawPath(builder.build(), additiveStrokePaint(withAlphaHex(color, alpha), w, 1, true));
}

/**
 * ctx.createLinearGradient stroke (fireFlicker tongues / coronaRays spokes).
 * Fresh paint per call — endpoints move every segment/frame exactly like the
 * web's per-segment gradient construction.
 */
function demoLinearGradientStroke(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: Array<[number, string]>,
  width: number,
  additive: boolean,
): SkPaint {
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Stroke);
  paint.setAntiAlias(true);
  paint.setStrokeWidth(width);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  if (additive) paint.setBlendMode(BlendMode.Plus);
  paint.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: x0, y: y0 },
      { x: x1, y: y1 },
      stops.map((s) => skColor(s[1])),
      stops.map((s) => s[0]),
      TileMode.Clamp,
    ),
  );
  return paint;
}

/** ctx.createRadialGradient fill (blackHole core / lavaBlobs / portholes). */
function demoRadialGradientFill(
  cx: number,
  cy: number,
  radius: number,
  stops: Array<[number, string]>,
  additive: boolean,
): SkPaint {
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Fill);
  paint.setAntiAlias(true);
  if (additive) paint.setBlendMode(BlendMode.Plus);
  paint.setShader(
    Skia.Shader.MakeRadialGradient(
      { x: cx, y: cy },
      Math.max(0.01, radius),
      stops.map((s) => skColor(s[1])),
      stops.map((s) => s[0]),
      TileMode.Clamp,
    ),
  );
  return paint;
}

/** Web drawPattern (demo-renderer.ts:307-2223) — ALL 57 pattern types,
 *  1:1 canvas-2D → Skia translation: same geometry, same colors, same alpha,
 *  same blend mode ('lighter' → BlendMode.Plus), same caps, same per-segment
 *  phase math (segment index i, time t, radius r). */
export function demoDrawPattern(
  canvas: SkCanvas,
  skin: DemoSkinDef,
  sxs: Float64Array,
  sys: Float64Array,
  radii: Float64Array,
  count: number,
  timeSec: number,
): void {
  const pat = skin.pattern;
  if (!pat) return;
  const p = pat.params as Record<string, unknown>;
  const num = (k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
  const str = (k: string, d: string) => (typeof p[k] === 'string' ? (p[k] as string) : d);
  const arrOf = (k: string): string[] | undefined => (Array.isArray(p[k]) ? (p[k] as string[]) : undefined);
  const n = count;
  const step = Math.max(1, Math.round(num('step', 1)));
  const PX = (i: number) => sxs[i] ?? 0;
  const PY = (i: number) => sys[i] ?? 0;
  const RR = (i: number) => radii[i] ?? 3;

  switch (pat.type) {
    case 'cracks': {
      const color = str('color', '#ffd25a');
      const width = num('width', 1.5);
      const pulse = num('pulse', 2.4);
      const spread = num('spread', 1.3);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 3.1);
        const pu = 0.3 + 0.7 * Math.abs(Math.sin(timeSec * pulse + i * 0.55));
        const len = r * (0.62 + 0.5 * h1) * spread;
        const mo = (h1 - 0.5) * r * 0.9;
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(PX(i) - nx * len, PY(i) - ny * len);
        builder.lineTo(PX(i) + tg[0] * mo, PY(i) + tg[1] * mo);
        builder.lineTo(PX(i) + nx * len, PY(i) + ny * len);
        canvas.drawPath(builder.build(), additiveStrokePaint(withAlphaHex(color, 0.2 + 0.6 * pu), width, 1, true));
      }
      break;
    }

    case 'facets': {
      const color = str('color', '#ffffff');
      const alpha = num('alpha', 0.35);
      const sparkle = num('sparkle', 1.6);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.4) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 7.7);
        const h2 = demoHash(i, 2.4);
        const off = (h1 - 0.5) * r * 0.8;
        const cx = PX(i) + nx * off;
        const cy = PY(i) + ny * off;
        const wq = r * 0.62 * (0.7 + h2 * 0.6);
        const lq = r * 0.85;
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(cx + tg[0] * lq, cy + tg[1] * lq);
        builder.lineTo(cx + nx * wq, cy + ny * wq);
        builder.lineTo(cx - tg[0] * lq, cy - tg[1] * lq);
        builder.lineTo(cx - nx * wq, cy - ny * wq);
        builder.close();
        canvas.drawPath(builder.build(), fillPaint(withAlphaHex(color, alpha * (0.45 + 0.55 * h2))));
        if (Math.sin(timeSec * sparkle + i * 1.9) > 0.88) {
          demoStar4(canvas, cx, cy, r * 0.5, '#ffffff', 0.9);
        }
      }
      break;
    }

    case 'circuit': {
      const color = str('color', '#22ffd0');
      const dim = str('dim', '#1a9f88');
      const width = num('width', 1.5);
      const pulseSpeed = num('pulseSpeed', 0.35);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 2.3);
        const sd = h1 > 0.5 ? 1 : -1;
        const ex = PX(i) + nx * sd * r * 0.68;
        const ey = PY(i) + ny * sd * r * 0.68;
        canvas.drawLine(PX(i), PY(i), ex, ey, strokePaint(dim, width, 1));
        canvas.drawLine(ex, ey, ex + tg[0] * r * 0.55, ey + tg[1] * r * 0.55, strokePaint(dim, width, 1));
        if (h1 > 0.74) {
          canvas.drawRect(Skia.XYWHRect(ex - 1.1, ey - 1.1, 2.2, 2.2), fillPaint(dim));
        }
      }
      // light pulse racing head→tail under 'lighter' (web :385-401)
      const headPos = ((timeSec * pulseSpeed) % 1.35) - 0.15;
      for (let i = 0; i < n - 1; i++) {
        const tt = i / (n - 1);
        const dd = tt - headPos;
        if (dd < 0 || dd > 0.16) continue;
        const kk = 1 - dd / 0.16;
        canvas.drawLine(
          PX(i),
          PY(i),
          PX(i + 1),
          PY(i + 1),
          additiveStrokePaint(withAlphaHex(color, 0.85 * kk), (RR(i) + RR(i + 1)) * 0.34, 1, true),
        );
      }
      break;
    }

    case 'starfield': {
      // B11 no-op parity: the web reads p.stars / p.twinkle / p.colors — skins
      // whose data provides none of these (density/speed style params) draw
      // NOTHING on web; the loop `k < p.stars` never runs on undefined.
      const stars = p.stars;
      if (typeof stars !== 'number') break;
      const colors = arrOf('colors');
      const twinkle = num('twinkle', 2.8);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < stars; k++) {
          const h1 = demoHash(i * 3 + k, 5.3);
          const h2 = demoHash(i * 3 + k, 9.1);
          const oa = (h1 - 0.5) * 1.7 * r;
          const ob = (h2 - 0.5) * 1.7 * r;
          if (Math.sqrt(oa * oa + ob * ob) > r * 0.8) continue;
          const x = PX(i) + nx * oa + tg[0] * ob;
          const y = PY(i) + ny * oa + tg[1] * ob;
          const tw = 0.25 + 0.75 * Math.abs(Math.sin(timeSec * twinkle + h1 * 9.4));
          const sz = 0.55 + h2 * 1.1;
          canvas.drawRect(
            Skia.XYWHRect(x - sz * 0.5, y - sz * 0.5, sz, sz),
            fillPaint(withAlphaHex(colors ? pickColor(colors, h2) : '#ffffff', tw)),
          );
        }
      }
      break;
    }

    case 'sheen': {
      const color = str('color', '#fffbe6');
      const shade = str('shade', '#5a3c0d');
      const band = num('band', 0.16);
      const speed = num('speed', 0.32);
      for (let i = 0; i < n - 1; i++) {
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        canvas.drawLine(
          PX(i) + nx * RR(i) * 0.42,
          PY(i) + ny * RR(i) * 0.42,
          PX(i + 1) + nx * RR(i + 1) * 0.42,
          PY(i + 1) + ny * RR(i + 1) * 0.42,
          strokePaint(withAlphaHex(shade, 0.4), RR(i) * 0.5, 1, true),
        );
      }
      // highlight band under 'lighter' (web :437)
      const bandPos = ((timeSec * speed) % 1.5) - 0.25;
      for (let i = 0; i < n - 1; i++) {
        const t2 = i / (n - 1);
        const d2 = Math.abs(t2 - bandPos);
        if (d2 > band) continue;
        const k2 = 1 - d2 / band;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        canvas.drawLine(
          PX(i) - nx * RR(i) * 0.3,
          PY(i) - ny * RR(i) * 0.3,
          PX(i + 1) - nx * RR(i + 1) * 0.3,
          PY(i + 1) - ny * RR(i + 1) * 0.3,
          additiveStrokePaint(withAlphaHex(color, 0.75 * k2 * k2), (RR(i) + RR(i + 1)) * 0.5, 1, true),
        );
      }
      break;
    }

    case 'mottle': {
      const color = str('color', '#2c5a0a');
      const alpha = num('alpha', 0.55);
      const size = num('size', 0.55);
      const drips = num('drips', 0.3);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 4.4);
        const h2 = demoHash(i, 8.8);
        const mo2 = (h1 - 0.5) * 1.15 * r;
        const x = PX(i) + nx * mo2;
        const y = PY(i) + ny * mo2;
        const rad = r * size * (0.55 + 0.9 * h2);
        demoEllipse(canvas, x, y, rad * 1.35, rad, Math.atan2(tg[1], tg[0]), fillPaint(withAlphaHex(color, alpha)));
        if (demoHash(i, 6.6) < drips * 0.3) {
          const ph = ((timeSec * 0.55 + demoHash(i, 1.9)) % 1);
          const dr = r * 0.34 * (1 - ph * 0.55);
          canvas.drawCircle(PX(i), PY(i) + r * 0.8 + ph * r * 3.4, dr, fillPaint(withAlphaHex(skin.palette[0] ?? color, 0.8 * (1 - ph))));
        }
      }
      break;
    }

    case 'rgbSplit': {
      const rate = num('rate', 14);
      const offset = num('offset', 2.4);
      const red = str('red', '#ff2f6e');
      const cyan = str('cyan', '#2ff0ff');
      const jb = Math.floor(timeSec * rate);
      const j1 = (demoHash(jb, 1.3) - 0.5) * 2 * offset;
      const j2 = (demoHash(jb, 4.7) - 0.5) * 2 * offset;
      for (let pass = 0; pass < 2; pass++) {
        const sgn = pass ? -1 : 1;
        const cc = pass ? cyan : red;
        for (let i = 0; i < n - 1; i++) {
          canvas.drawLine(
            PX(i) + j1 * sgn,
            PY(i) + j2 * sgn * 0.5,
            PX(i + 1) + j1 * sgn,
            PY(i + 1) + j2 * sgn * 0.5,
            additiveStrokePaint(withAlphaHex(cc, 0.42), (RR(i) + RR(i + 1)) * 0.85, 1, true),
          );
        }
      }
      const slabs = num('slabs', 3);
      for (let sl = 0; sl < slabs; sl++) {
        const h1 = demoHash(jb * 7 + sl, 2.2);
        if (h1 > 0.6) continue;
        const si = Math.floor(demoHash(jb * 7 + sl, 5.5) * (n - 2)) + 1;
        const r = RR(si);
        canvas.drawRect(
          Skia.XYWHRect(PX(si) - r * 1.6 + (h1 - 0.3) * 4, PY(si) - r * 0.55, r * 3.2, r * 1.1),
          fillPaint(withAlphaHex(colAt(skin, si / (n - 1)), 0.85)),
        );
      }
      break;
    }

    case 'interference': {
      const bands = num('bands', 2.2);
      const speed = num('speed', 70);
      const light = num('light', 62);
      const alpha = num('alpha', 0.62);
      for (let i = 0; i < n - 1; i++) {
        const ti = i / (n - 1);
        let hue = (ti * 360 * bands - timeSec * speed) % 360;
        if (hue < 0) hue += 360;
        canvas.drawLine(
          PX(i),
          PY(i),
          PX(i + 1),
          PY(i + 1),
          strokePaint(`hsla(${hue.toFixed(0)},95%,${light}%,${alpha})`, (RR(i) + RR(i + 1)) * 0.92, 1, true),
        );
      }
      for (let i = 0; i < n - 1; i++) {
        const tb = i / (n - 1);
        const wv = Math.sin(tb * 26 - timeSec * 3.4);
        if (wv < 0.82) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        canvas.drawLine(
          PX(i) + nx * RR(i) * 0.35,
          PY(i) + ny * RR(i) * 0.35,
          PX(i + 1) + nx * RR(i + 1) * 0.35,
          PY(i + 1) + ny * RR(i + 1) * 0.35,
          additiveStrokePaint(withAlphaHex('#ffffff', (wv - 0.82) * 4), RR(i) * 0.5, 1, true),
        );
      }
      break;
    }

    case 'edgeLight': {
      const angle = num('angle', 0);
      const lx = Math.cos(angle);
      const ly = Math.sin(angle);
      const color = str('color', '#ffffff');
      const offset = num('offset', 0.55);
      const width = num('width', 0.35);
      for (let i = 0; i < n - 1; i++) {
        canvas.drawLine(
          PX(i) + lx * RR(i) * offset,
          PY(i) + ly * RR(i) * offset,
          PX(i + 1) + lx * RR(i + 1) * offset,
          PY(i + 1) + ly * RR(i + 1) * offset,
          additiveStrokePaint(withAlphaHex(color, 0.8 - 0.5 * (i / n)), Math.max(0.7, RR(i) * width), 1, true),
        );
      }
      for (let i = 2; i < n - 1; i += 3) {
        if (Math.sin(timeSec * 2.2 + i * 1.3) < 0.93) continue;
        demoStar4(canvas, PX(i) + lx * RR(i) * 0.6, PY(i) + ly * RR(i) * 0.6, RR(i) * 0.7, '#ffffff', 0.8, true);
      }
      break;
    }

    case 'spots': {
      const color = str('color', '#1e4d2b');
      const ring = str('ring', '#0a2818');
      const size = num('size', 0.3);
      const breathe = num('breathe', 1.8);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 3.3);
        const h2 = demoHash(i, 6.1);
        const so = (h1 - 0.5) * 1.1 * r;
        const x = PX(i) + nx * so;
        const y = PY(i) + ny * so;
        const br = r * size * (0.7 + 0.7 * h2) * (0.86 + 0.14 * Math.sin(timeSec * breathe + i));
        canvas.drawCircle(x, y, br, fillPaint(withAlphaHex(color, 0.72)));
        canvas.drawCircle(x, y, br, strokePaint(withAlphaHex(ring, 0.45), 0.8, 1));
      }
      break;
    }

    case 'arcs': {
      const color = str('color', '#7df3ff');
      const hot = str('hot', '#ffffff');
      const width = num('width', 1.1);
      const reach = num('reach', 4);
      const chance = num('chance', 0.14);
      const bk = Math.floor(timeSec * 9);
      for (let i = 1; i < n - reach - 1; i += 2) {
        const h1 = demoHash(i * 13 + bk, 2.9);
        if (h1 > chance) continue;
        const ax = PX(i);
        const ay = PY(i);
        const bx = PX(i + reach);
        const by = PY(i + reach);
        demoJagged(canvas, ax, ay, bx, by, 4, RR(i) * 1.5, h1 * 97 + bk, hot, width + 1.4, 0.35);
        demoJagged(canvas, ax, ay, bx, by, 4, RR(i) * 1.5, h1 * 97 + bk, color, width * 0.5, 0.9);
      }
      break;
    }

    case 'ermine': {
      const color = str('color', '#141018');
      const size = num('size', 0.3);
      for (let i = 2; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.6) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const sd2 = i % 4 < 2 ? 1 : -1;
        const ox = PX(i) + nx * r * 0.42 * sd2;
        const oy = PY(i) + ny * r * 0.42 * sd2;
        const sz2 = Math.max(0.8, r * size);
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(ox + tg[0] * sz2 * 1.9, oy + tg[1] * sz2 * 1.9);
        builder.lineTo(ox - nx * sz2 * 0.75, oy - ny * sz2 * 0.75);
        builder.lineTo(ox + nx * sz2 * 0.75, oy + ny * sz2 * 0.75);
        builder.close();
        canvas.drawPath(builder.build(), fillPaint(color));
        for (let d3 = -1; d3 <= 1; d3++) {
          canvas.drawCircle(
            ox - tg[0] * sz2 * 1.5 + nx * sz2 * 1.5 * d3,
            oy - tg[1] * sz2 * 1.5 + ny * sz2 * 1.5 * d3,
            sz2 * 0.52,
            fillPaint(color),
          );
        }
      }
      break;
    }

    case 'rings': {
      // B2 fix — TWO tangent-aligned ellipses per segment + Plus blend
      // (web :633-655); pu = 0.35 + 0.65*|sin(t*pulse + i*0.8)|.
      const color = str('color', '#ffc23d');
      const width = num('width', 1.6);
      const pulse = num('pulse', 2.2);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const rot2 = Math.atan2(tg[1], tg[0]);
        const pu2 = 0.35 + 0.65 * Math.abs(Math.sin(timeSec * pulse + i * 0.8));
        demoEllipse(canvas, PX(i), PY(i), r * 0.34, r * 0.98, rot2, additiveStrokePaint(withAlphaHex(color, 0.5 * pu2), width, 1));
        demoEllipse(canvas, PX(i), PY(i), r * 0.16, r * 0.7, rot2, additiveStrokePaint(withAlphaHex(color, 0.28 * pu2), width * 0.6, 1));
      }
      break;
    }

    case 'waves': {
      // B2 fix — CONTINUOUS sine ribbons as polylines honoring `lines`
      // (web :658-683): phase sin(i*0.55 − t*speed + ln*2.1), alpha 0.75,
      // side offset side*r*0.45, 'lighter'.
      const color = str('color', '#9ff3ff');
      const color2 = p.color2;
      const width = num('width', 1.4);
      const wSpeed = num('speed', 2.6);
      const amp = num('amp', 0.32);
      const lines = typeof p.lines === 'number' ? (p.lines as number) : 1;
      for (let ln = 0; ln < lines; ln++) {
        const side = lines === 1 ? 0 : (ln === 0 ? -1 : 1);
        const stroke = additiveStrokePaint(
          withAlphaHex(ln === 0 ? color : (typeof color2 === 'string' ? color2 : color), 0.75),
          width, 1, true,
        );
        const builder = Skia.PathBuilder.Make();
        let started = false;
        for (let i = 1; i < n - 1; i++) {
          const r = RR(i);
          if (r < 0.8) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const ph = Math.sin(i * 0.55 - timeSec * wSpeed + ln * 2.1);
          const off = side * r * 0.45 + ph * r * amp;
          const x = PX(i) + nx * off;
          const y = PY(i) + ny * off;
          if (!started) {
            builder.moveTo(x, y);
            started = true;
          } else {
            builder.lineTo(x, y);
          }
        }
        canvas.drawPath(builder.build(), stroke);
      }
      break;
    }

    case 'runes': {
      const color = str('color', '#63e6ff');
      for (let i = 2; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.4) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 4.9);
        const h2 = demoHash(i, 8.3);
        const gl = 0.35 + 0.65 * Math.abs(Math.sin(timeSec * 1.6 + h1 * 6.3));
        const paint = additiveStrokePaint(withAlphaHex(color, gl), 1.2, 1, true);
        const cx2 = PX(i) + nx * (h2 - 0.5) * r * 0.7;
        const cy2 = PY(i) + ny * (h2 - 0.5) * r * 0.7;
        const g2 = r * 0.42;
        canvas.drawLine(cx2 - tg[0] * g2, cy2 - tg[1] * g2, cx2 + tg[0] * g2, cy2 + tg[1] * g2, paint);
        const s1 = h1 > 0.5 ? 1 : -1;
        canvas.drawLine(
          cx2 + tg[0] * g2 * 0.2 + nx * g2 * s1,
          cy2 + tg[1] * g2 * 0.2 + ny * g2 * s1,
          cx2 - tg[0] * g2 * 0.5 + nx * g2 * s1 * 0.4,
          cy2 - tg[1] * g2 * 0.5 + ny * g2 * s1 * 0.4,
          paint,
        );
        if (h2 > 0.55) {
          canvas.drawLine(
            cx2 + tg[0] * g2 * 0.1,
            cy2 + tg[1] * g2 * 0.1,
            cx2 + nx * g2 * 0.55 * s1,
            cy2 + ny * g2 * 0.55 * s1,
            paint,
          );
        }
      }
      break;
    }

    case 'chevron': {
      const color = str('color', '#ff3b3b');
      const dim = str('dim', '#2b2f3a');
      const width = num('width', 2);
      const pulse = num('pulse', 2.6);
      let ci = 0;
      for (let i = 2; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.4) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const col2 = (ci++ % 2 === 0) ? color : dim;
        const pu2 = 0.55 + 0.45 * Math.abs(Math.sin(timeSec * pulse + i * 0.7));
        const arm = r * 0.72;
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(PX(i) + nx * arm - tg[0] * arm * 0.7, PY(i) + ny * arm - tg[1] * arm * 0.7);
        builder.lineTo(PX(i), PY(i));
        builder.lineTo(PX(i) - nx * arm - tg[0] * arm * 0.7, PY(i) - ny * arm - tg[1] * arm * 0.7);
        canvas.drawPath(builder.build(), strokePaint(withAlphaHex(col2, pu2), width, 1, true));
      }
      break;
    }

    case 'scales': {
      const color = str('color', '#9ef01a');
      const alpha = num('alpha', 0.5);
      const width = num('width', 1.3);
      const shimmer = num('shimmer', 1.4);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 5.7);
        const sh = 0.35 + 0.5 * Math.abs(Math.sin(timeSec * shimmer + i * 0.9));
        const rot2 = Math.atan2(tg[1], tg[0]);
        for (let sd3 = -1; sd3 <= 1; sd3 += 2) {
          demoHalfEllipse(
            canvas,
            PX(i) + nx * r * 0.42 * sd3,
            PY(i) + ny * r * 0.42 * sd3,
            r * 0.52,
            r * 0.34,
            rot2,
            strokePaint(withAlphaHex(color, alpha * sh * (sd3 > 0 ? 1 : 0.65)), width, 1),
          );
        }
      }
      break;
    }

    case 'bolt': {
      const color = str('color', '#ffe94a');
      const hot = str('hot', '#ffffff');
      const width = num('width', 1.3);
      const reach = num('reach', 5);
      const chance = num('chance', 0.11);
      const bk2 = Math.floor(timeSec * 11);
      for (let i = 1; i < n - reach - 1; i += 2) {
        const h1 = demoHash(i * 17 + bk2, 6.7);
        if (h1 > chance) continue;
        const ax = PX(i);
        const ay = PY(i);
        const bx = PX(i + reach);
        const by = PY(i + reach);
        demoJagged(canvas, ax, ay, bx, by, 4, RR(i) * 1.9, h1 * 131 + bk2, hot, width + 1.6, 0.3);
        demoJagged(canvas, ax, ay, bx, by, 4, RR(i) * 1.9, h1 * 131 + bk2, color, width * 0.5, 0.85);
        if (h1 > chance * 0.45) {
          const mx = (ax + bx) / 2;
          const my = (ay + by) / 2;
          const dang = h1 * TAU;
          demoJagged(canvas, mx, my, mx + Math.cos(dang) * RR(i) * 2.2, my + Math.sin(dang) * RR(i) * 2.2, 3, 3, h1 * 57 + bk2, hot, width * 0.8, 0.6);
        }
      }
      break;
    }

    case 'sirenStrobe': {
      const red = str('red', '#ff2b2b');
      const blue = str('blue', '#2b6bff');
      const badge = str('badge', '#ffd76a');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const ph = Math.floor(i / 2) % 2;
        const strobe = 0.5 + 0.5 * Math.sin(timeSec * 9 + (ph === 0 ? 0 : Math.PI));
        canvas.drawLine(
          PX(i) - tg[0] * r * 0.5,
          PY(i) - tg[1] * r * 0.5,
          PX(i) + tg[0] * r * 0.5,
          PY(i) + tg[1] * r * 0.5,
          strokePaint(withAlphaHex(ph === 0 ? red : blue, 0.4 + 0.6 * strobe), r * 0.6, 1),
        );
        if (i % 5 === 2) {
          const sd = (Math.floor(i / 5) % 2 === 0) ? 1 : -1;
          demoStar4(canvas, PX(i) + nx * r * 0.5 * sd, PY(i) + ny * r * 0.5 * sd, Math.max(1.1, r * 0.32), badge, 0.95);
        }
      }
      break;
    }

    case 'chromaSpots': {
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 3.7);
        const hue = (hueCycleDeg(skin, timeSec, i / (n - 1)) + 20) % 360;
        const cx2 = PX(i) + nx * (h1 - 0.5) * r * 0.8;
        const cy2 = PY(i) + ny * (h1 - 0.5) * r * 0.8;
        canvas.drawCircle(cx2, cy2, Math.max(0.9, r * 0.26 * (0.7 + h1 * 0.6)), fillPaint(`hsla(${hue.toFixed(0)},80%,72%,0.55)`));
        if (demoHash(i, 9.1) > 0.72) {
          canvas.drawCircle(cx2 + tg[0] * r * 0.4, cy2 + tg[1] * r * 0.4, Math.max(0.6, r * 0.14), fillPaint(`hsla(${((hue + 40) % 360).toFixed(0)},85%,82%,0.6)`));
        }
      }
      break;
    }

    case 'honeycomb': {
      const band = str('band', '#181103');
      const cell = str('cell', '#ffc93c');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        if (i % 6 < 2) {
          canvas.drawLine(
            PX(i) - tg[0] * r * 0.55,
            PY(i) - tg[1] * r * 0.55,
            PX(i) + tg[0] * r * 0.55,
            PY(i) + tg[1] * r * 0.55,
            strokePaint(withAlphaHex(band, 0.94), r * 1.96, 1),
          );
        } else {
          const h1 = demoHash(i, 6.1);
          const hx = PX(i) + nx * (h1 - 0.5) * r * 0.8;
          const hy = PY(i) + ny * (h1 - 0.5) * r * 0.8;
          const hs = Math.max(1, r * 0.26);
          const builder = Skia.PathBuilder.Make();
          for (let k = 0; k < 6; k++) {
            const ha = (Math.PI / 3) * k + Math.PI / 6;
            const px2 = hx + Math.cos(ha) * hs;
            const py2 = hy + Math.sin(ha) * hs;
            if (k === 0) builder.moveTo(px2, py2);
            else builder.lineTo(px2, py2);
          }
          builder.close();
          canvas.drawPath(builder.build(), strokePaint(withAlphaHex(cell, 0.85), 1, 1));
        }
      }
      break;
    }

    case 'ladybug': {
      const line = str('line', '#191919');
      const dot = str('dot', '#191919');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        canvas.drawLine(
          PX(i) - tg[0] * r * 0.6,
          PY(i) - tg[1] * r * 0.6,
          PX(i) + tg[0] * r * 0.6,
          PY(i) + tg[1] * r * 0.6,
          strokePaint(withAlphaHex(line, 0.85), Math.max(0.9, r * 0.16), 1, true),
        );
        if (i % 3 === 0) continue;
        const sd = (Math.floor(i / 3) % 2 === 0) ? 1 : -1;
        const h1 = demoHash(i, 4.2);
        canvas.drawCircle(
          PX(i) + nx * r * (0.42 + 0.18 * h1) * sd,
          PY(i) + ny * r * (0.42 + 0.18 * h1) * sd,
          Math.max(0.9, r * 0.3 * (0.75 + 0.5 * h1)),
          fillPaint(withAlphaHex(dot, 0.92)),
        );
      }
      break;
    }

    case 'candyStripe': {
      const stripe = str('stripe', '#e0301e');
      const flow = num('flow', 1.2);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const ph = ((i * 0.9 - timeSec * flow) % 4 + 4) % 4;
        if (ph < 2) {
          const sl = r * 0.5;
          canvas.drawLine(
            PX(i) - tg[0] * r * 0.52 + nx * sl,
            PY(i) - tg[1] * r * 0.52 + ny * sl,
            PX(i) + tg[0] * r * 0.52 - nx * sl,
            PY(i) + tg[1] * r * 0.52 - ny * sl,
            strokePaint(withAlphaHex(stripe, 0.9), r * 1.94, 1),
          );
        }
        canvas.drawLine(
          PX(i) + nx * r * 0.52 - tg[0] * r * 0.4,
          PY(i) + ny * r * 0.52 - tg[1] * r * 0.4,
          PX(i) + nx * r * 0.52 + tg[0] * r * 0.4,
          PY(i) + ny * r * 0.52 + tg[1] * r * 0.4,
          strokePaint('rgba(255,255,255,0.55)', Math.max(0.7, r * 0.14), 1),
        );
      }
      break;
    }

    case 'melonFlesh': {
      const rind = str('rind', '#1f7a1f');
      const inner = str('inner', '#ffffff');
      const seed = str('seed', '#191919');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let sd = -1; sd <= 1; sd += 2) {
          canvas.drawLine(
            PX(i) + nx * r * 0.88 * sd - tg[0] * r * 0.5,
            PY(i) + ny * r * 0.88 * sd - tg[1] * r * 0.5,
            PX(i) + nx * r * 0.88 * sd + tg[0] * r * 0.5,
            PY(i) + ny * r * 0.88 * sd + tg[1] * r * 0.5,
            strokePaint(withAlphaHex(rind, 0.95), Math.max(1, r * 0.3), 1, true),
          );
          canvas.drawLine(
            PX(i) + nx * r * 0.6 * sd - tg[0] * r * 0.5,
            PY(i) + ny * r * 0.6 * sd - tg[1] * r * 0.5,
            PX(i) + nx * r * 0.6 * sd + tg[0] * r * 0.5,
            PY(i) + ny * r * 0.6 * sd + tg[1] * r * 0.5,
            strokePaint(withAlphaHex(inner, 0.8), Math.max(0.7, r * 0.13), 1, true),
          );
        }
        if (i % 2 === 0 && demoHash(i, 8.8) > 0.25) {
          const sd2 = demoHash(i, 2.2) > 0.5 ? 1 : -1;
          const rot2 = Math.atan2(tg[1], tg[0]);
          demoEllipse(
            canvas,
            PX(i) + nx * r * 0.3 * sd2,
            PY(i) + ny * r * 0.3 * sd2,
            Math.max(0.8, r * 0.16),
            Math.max(0.5, r * 0.09),
            rot2,
            fillPaint(withAlphaHex(seed, 0.95)),
          );
        }
      }
      break;
    }

    case 'bandage': {
      const wrap = str('wrap', '#e8dcb8');
      const seam = str('seam', '#a89878');
      const amulet = str('amulet', '#ffd76a');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 5.5);
        const sl = (h1 - 0.5) * r * 0.7;
        canvas.drawLine(
          PX(i) - tg[0] * r * 0.55 + nx * sl,
          PY(i) - tg[1] * r * 0.55 + ny * sl,
          PX(i) + tg[0] * r * 0.55 + nx * sl * 0.3,
          PY(i) + tg[1] * r * 0.55 + ny * sl * 0.3,
          strokePaint(withAlphaHex(wrap, 0.68 + 0.3 * h1), r * (1.25 + 0.55 * h1), 1),
        );
        if (i % 5 === 0) {
          canvas.drawLine(
            PX(i) - tg[0] * r * 0.5,
            PY(i) - tg[1] * r * 0.5,
            PX(i) + tg[0] * r * 0.5,
            PY(i) + tg[1] * r * 0.5,
            strokePaint(withAlphaHex(seam, 0.75), Math.max(0.8, r * 0.18), 1),
          );
        }
        if (i % 7 === 3) {
          demoStar4(canvas, PX(i) + nx * r * 0.34, PY(i) + ny * r * 0.34, Math.max(1, r * 0.26), amulet, 0.9);
        }
      }
      break;
    }

    case 'discoTiles': {
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.2) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 3.3);
        const h2 = demoHash(i, 7.9);
        const fx2 = PX(i) + nx * (h1 - 0.5) * r * 0.7;
        const fy2 = PY(i) + ny * (h1 - 0.5) * r * 0.7;
        const fs = Math.max(1.4, r * 0.5);
        demoRotRect(canvas, fx2, fy2, Math.atan2(tg[1], tg[0]) + (h2 - 0.5) * 0.8, fs, fs, fillPaint(`rgba(240,244,255,${(0.45 + 0.4 * h2).toFixed(2)})`));
        demoRotRect(canvas, fx2, fy2, Math.atan2(tg[1], tg[0]) + (h2 - 0.5) * 0.8, fs, fs, strokePaint('rgba(18,22,38,0.4)', 0.6, 1));
        const glint = Math.sin(timeSec * 2.2 + h1 * 12.6);
        if (glint > 0.72) {
          // web star4 receives an hsla() string which withAlpha() mangles →
          // canvas keeps the last VALID fillStyle, the tile's silver fill.
          demoStar4(canvas, fx2, fy2, fs * 0.8, `rgba(240,244,255,${(0.45 + 0.4 * h2).toFixed(2)})`, 1);
        }
      }
      break;
    }

    case 'camo': {
      const colors = arrOf('colors') ?? ['#3d5228'];
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 2.9);
        const h2 = demoHash(i, 6.4);
        const col = pickColor(colors, h2);
        const bx = PX(i) + nx * (h1 - 0.5) * r * 0.9;
        const by = PY(i) + ny * (h1 - 0.5) * r * 0.9;
        const br = r * (0.28 + 0.34 * h2);
        canvas.drawCircle(bx, by, br, fillPaint(col));
        canvas.drawCircle(bx + tg[0] * br * 0.7, by + tg[1] * br * 0.7, br * 0.68, fillPaint(col));
      }
      break;
    }

    case 'hazard': {
      const dark = str('dark', '#191919');
      const amber = str('amber', '#ffb020');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const darkBand = (i % 4) < 2;
        const sl = r * 0.45;
        canvas.drawLine(
          PX(i) - tg[0] * r * 0.52 + nx * sl,
          PY(i) - tg[1] * r * 0.52 + ny * sl,
          PX(i) + tg[0] * r * 0.52 - nx * sl,
          PY(i) + tg[1] * r * 0.52 - ny * sl,
          strokePaint(withAlphaHex(darkBand ? dark : amber, 0.96), r * 1.94, 1),
        );
        if (demoHash(i, 9.3) > 0.86) {
          canvas.drawLine(
            PX(i) - tg[0] * r * 0.45 + nx * r * 0.4,
            PY(i) - tg[1] * r * 0.45 + ny * r * 0.4,
            PX(i) + tg[0] * r * 0.3 + nx * r * 0.4,
            PY(i) + tg[1] * r * 0.3 + ny * r * 0.4,
            strokePaint('rgba(30,26,18,0.5)', Math.max(0.7, r * 0.14), 1),
          );
        }
      }
      break;
    }

    case 'aurora': {
      const hues = (Array.isArray(p.hues) ? (p.hues as number[]) : [150, 190, 280]);
      const aSpeed = num('speed', 1.1);
      for (let band = 0; band < hues.length; band++) {
        for (let i = 1; i < n - 1; i++) {
          const r = RR(i);
          if (r < 0.8) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const ph = Math.sin(i * 0.5 - timeSec * aSpeed + band * 2.1);
          const off = ph * r * 0.45 + (band - 1) * r * 0.3;
          const hh = (hues[band] ?? 150) + 30 * Math.sin(timeSec * 0.35 + i * 0.12);
          canvas.drawLine(
            PX(i) + nx * off,
            PY(i) + ny * off,
            PX(i + 1) + nx * off,
            PY(i + 1) + ny * off,
            additiveStrokePaint(`hsla(${hh.toFixed(0)},85%,65%,${(0.16 + 0.1 * Math.abs(ph)).toFixed(2)})`, r * 0.5, 1, true),
          );
        }
      }
      break;
    }

    case 'sushiRoll': {
      const nori = str('nori', '#101418');
      const salmon = str('salmon', '#ff7f50');
      for (let i = 1; i < n - 1; i++) {
        const r = RR(i);
        if (r < 1.1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let sd = -1; sd <= 1; sd += 2) {
          canvas.drawLine(
            PX(i) + nx * r * 0.84 * sd - tg[0] * r * 0.5,
            PY(i) + ny * r * 0.84 * sd - tg[1] * r * 0.5,
            PX(i) + nx * r * 0.84 * sd + tg[0] * r * 0.5,
            PY(i) + ny * r * 0.84 * sd + tg[1] * r * 0.5,
            strokePaint(withAlphaHex(nori, 0.96), Math.max(1.1, r * 0.32), 1, true),
          );
        }
        canvas.drawLine(PX(i), PY(i), PX(i + 1), PY(i + 1), strokePaint(withAlphaHex(salmon, 0.95), r * 0.42, 1, true));
        if (demoHash(i, 4.4) > 0.45) {
          const rot2 = Math.atan2(tg[1], tg[0]);
          demoEllipse(
            canvas,
            PX(i) + nx * (demoHash(i, 7.2) - 0.5) * r * 1.1,
            PY(i) + ny * (demoHash(i, 7.2) - 0.5) * r * 1.1,
            Math.max(0.7, r * 0.14),
            Math.max(0.4, r * 0.08),
            rot2,
            fillPaint('rgba(255,255,255,0.75)'),
          );
        }
        if (i % 3 === 1) {
          demoEllipse(
            canvas,
            PX(i) + tg[0] * r * 0.3,
            PY(i) + tg[1] * r * 0.3,
            Math.max(0.5, r * 0.09),
            Math.max(0.3, r * 0.05),
            Math.atan2(tg[1], tg[0]) + 0.7,
            fillPaint('rgba(248,244,214,0.95)'),
          );
        }
      }
      break;
    }

    case 'fireFlicker': {
      const flick = num('speed', 3.2);
      const baseW = num('width', 2.2);
      const hot = str('hot', '#fff3b0');
      const color = str('color', '#ff8c1a');
      const cool = str('cool', '#d9470a');
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 5.7);
        const hgt = r * (0.8 + 0.65 * Math.sin(timeSec * flick + i * 0.7 + h1 * TAU));
        const lean = Math.sin(timeSec * 2.1 + i * 0.4) * 0.35;
        const tipX = PX(i) + nx * hgt + tg[0] * hgt * lean;
        const tipY = PY(i) + ny * hgt + tg[1] * hgt * lean;
        for (let k = 0; k < 2; k++) {
          const off = (k === 0 ? 0.3 : -0.3) * r;
          const sx = PX(i) + nx * off;
          const sy = PY(i) + ny * off;
          const paint = demoLinearGradientStroke(
            sx, sy, tipX + nx * off * 0.4, tipY + ny * off * 0.4,
            [
              [0, withAlphaHex(hot, 0.9)],
              [0.5, withAlphaHex(color, 0.7)],
              [1, withAlphaHex(cool, 0)],
            ],
            Math.max(0.6, r * baseW * (0.6 + h1 * 0.4)),
            true,
          );
          const builder = Skia.PathBuilder.Make();
          builder.moveTo(sx, sy);
          builder.quadTo(
            (sx + tipX) * 0.5 + nx * hgt * 0.25 * (h1 - 0.5),
            (sy + tipY) * 0.5 + ny * hgt * 0.25 * (h1 - 0.5),
            tipX + nx * off * 0.4,
            tipY + ny * off * 0.4,
          );
          canvas.drawPath(builder.build(), paint);
        }
      }
      break;
    }

    case 'currentRings': {
      const color = str('color', '#7dd3fc');
      const ringSpeed = num('speed', 2.2);
      const ringCount = num('rings', 3);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < ringCount; k++) {
          const phase = (timeSec * ringSpeed + i * 0.5 + k / ringCount) % 1;
          const rr = r * (0.5 + phase * 1.1);
          const alpha = (1 - phase) * 0.7;
          if (alpha < 0.04) continue;
          demoEllipse(
            canvas, PX(i), PY(i), rr, rr * 0.34, Math.atan2(ny, nx),
            additiveStrokePaint(withAlphaHex(color, alpha), Math.max(0.8, r * 0.18 * (1 - phase * 0.4)), 1),
          );
        }
      }
      break;
    }

    case 'blackHole': {
      const discColor = str('disc', '#a855f7');
      const coreColor = str('core', '#1e1b4b');
      const dotColor = str('dot', '#f0abfc');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        canvas.drawCircle(
          PX(i), PY(i), r * 1.6,
          demoRadialGradientFill(
            PX(i), PY(i), r * 1.6,
            [[0, withAlphaHex(coreColor, 0.75)], [0.6, withAlphaHex(coreColor, 0.2)], [1, withAlphaHex(coreColor, 0)]],
            true,
          ),
        );
      }
      for (let i = 2; i < n - 1; i += 2) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const rot = Math.atan2(tg[1], tg[0]) + timeSec * 0.4;
        demoEllipse(canvas, PX(i), PY(i), r * 1.2, r * 0.42, rot, additiveStrokePaint(withAlphaHex(discColor, 0.5), Math.max(1.0, r * 0.22), 1));
      }
      const dotCount = num('dots', 2);
      for (let i = 3; i < n - 1; i += 3) {
        const r = RR(i);
        if (r < 1) continue;
        for (let k = 0; k < dotCount; k++) {
          const ang = timeSec * 1.6 + i * 1.1 + k * (TAU / dotCount);
          demoStar4(canvas, PX(i) + Math.cos(ang) * r * 1.1, PY(i) + Math.sin(ang) * r * 0.42, Math.max(1.2, r * 0.34), dotColor, 0.9, true);
        }
      }
      break;
    }

    case 'coronaRays': {
      const hot = str('hot', '#fff7ed');
      const color = str('color', '#fdba74');
      const rayCount = num('rays', 6);
      const raySpeed = num('speed', 1.8);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const baseAng = Math.atan2(ny, nx);
        for (let k = 0; k < rayCount; k++) {
          const ang = baseAng + (k / rayCount) * TAU + timeSec * 0.3;
          const len = r * (0.6 + 0.75 * Math.abs(Math.sin(timeSec * raySpeed + i * 0.5 + k * 1.2)));
          if (len < r * 0.2) continue;
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          const paint = demoLinearGradientStroke(
            PX(i) + dx * r * 0.6, PY(i) + dy * r * 0.6,
            PX(i) + dx * (r + len), PY(i) + dy * (r + len),
            [[0, withAlphaHex(hot, 0.85)], [1, withAlphaHex(color, 0)]],
            Math.max(0.9, r * 0.2),
            true,
          );
          canvas.drawLine(PX(i) + dx * r * 0.6, PY(i) + dy * r * 0.6, PX(i) + dx * (r + len), PY(i) + dy * (r + len), paint);
        }
      }
      break;
    }

    case 'hexGrid': {
      const hexSize = num('size', 0.52);
      const litColor = str('lit', '#86efac');
      const dimColor = str('dim', '#22c55e');
      const litSpeed = num('speed', 4);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const hs = r * hexSize;
        for (let k = -1; k <= 1; k++) {
          const cx = PX(i) + nx * k * hs * 1.6;
          const cy = PY(i) + ny * k * hs * 1.6;
          const rot = Math.atan2(tg[1], tg[0]);
          const lit = demoHash(i * 7 + k * 13, 2.1) > (0.7 - 0.3 * Math.sin(timeSec * litSpeed + i * 0.3 + k * 1.7));
          const builder = Skia.PathBuilder.Make();
          for (let h = 0; h < 6; h++) {
            const a = rot + (h * TAU) / 6;
            const px = cx + Math.cos(a) * hs;
            const py = cy + Math.sin(a) * hs;
            if (h === 0) builder.moveTo(px, py);
            else builder.lineTo(px, py);
          }
          builder.close();
          const path = builder.build();
          if (lit) {
            canvas.drawPath(path, additiveFillPaint(withAlphaHex(litColor, 0.65)));
            canvas.drawPath(path, additiveStrokePaint(withAlphaHex(litColor, 0.95), Math.max(0.6, r * 0.1), 1));
          } else {
            canvas.drawPath(path, additiveStrokePaint(withAlphaHex(dimColor, 0.45), Math.max(0.5, r * 0.08), 1));
          }
        }
      }
      break;
    }

    case 'glyphRain': {
      const fallSpeed = num('speed', 6);
      const glyphColor = str('color', '#10b981');
      const hotColor = str('hot', '#86efac');
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = -1; k <= 1; k += 2) {
          const colX = PX(i) + nx * k * r * 0.45;
          const colY = PY(i) + ny * k * r * 0.45;
          for (let g = 0; g < 3; g++) {
            const phase = (timeSec * fallSpeed + i * 0.6 + k * 2 + g * 1.3) % 3;
            const yy = colY + tg[1] * r * (phase - 1.5) * 0.4;
            const xx = colX + tg[0] * r * (phase - 1.5) * 0.4;
            const alpha = (g === 2 ? 0.9 : 0.5);
            const gh = demoHash(i * 13 + g * 7 + k * 3, 4.1);
            const paint = additiveStrokePaint(withAlphaHex(gh > 0.66 ? hotColor : glyphColor, alpha), Math.max(0.6, r * 0.1), 1, true);
            const s = r * 0.22;
            const builder = Skia.PathBuilder.Make();
            if (gh < 0.33) {
              builder.moveTo(xx, yy - s);
              builder.lineTo(xx, yy + s);
            } else if (gh < 0.66) {
              builder.moveTo(xx - s, yy);
              builder.lineTo(xx + s, yy);
            } else {
              builder.moveTo(xx - s, yy - s);
              builder.lineTo(xx, yy);
              builder.lineTo(xx + s, yy - s);
            }
            canvas.drawPath(builder.build(), paint);
          }
        }
      }
      break;
    }

    case 'helixCoil': {
      const coils = num('coils', 0.6);
      const spinSpeed = num('speed', 2);
      const strand1 = str('color', '#a855f7');
      const strand2 = str('alt', '#06b6d4');
      const hotColor = str('hot', '#fde68a');
      const strandW = Math.max(1, RR(0) * 0.18);
      // Strand 1 (web :1434-1448)
      {
        const builder = Skia.PathBuilder.Make();
        for (let i = 0; i < n; i++) {
          const r = RR(i);
          if (r < 1) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const ang = i * coils + timeSec * spinSpeed;
          const off = Math.cos(ang) * r * 0.7;
          const px = PX(i) + nx * off;
          const py = PY(i) + ny * off;
          if (i === 0) builder.moveTo(px, py);
          else builder.lineTo(px, py);
        }
        canvas.drawPath(builder.build(), additiveStrokePaint(withAlphaHex(strand1, 0.85), strandW, 1, true));
      }
      // Strand 2 (phase-offset by PI)
      {
        const builder = Skia.PathBuilder.Make();
        for (let i = 0; i < n; i++) {
          const r = RR(i);
          if (r < 1) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const ang = i * coils + timeSec * spinSpeed + Math.PI;
          const off = Math.cos(ang) * r * 0.7;
          const px = PX(i) + nx * off;
          const py = PY(i) + ny * off;
          if (i === 0) builder.moveTo(px, py);
          else builder.lineTo(px, py);
        }
        canvas.drawPath(builder.build(), additiveStrokePaint(withAlphaHex(strand2, 0.85), strandW, 1, true));
      }
      // Rung connections between strands (web :1466-1479)
      for (let i = 2; i < n - 1; i += 3) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const ang = i * coils + timeSec * spinSpeed;
        const off1 = Math.cos(ang) * r * 0.7;
        const off2 = Math.cos(ang + Math.PI) * r * 0.7;
        canvas.drawLine(
          PX(i) + nx * off1, PY(i) + ny * off1,
          PX(i) + nx * off2, PY(i) + ny * off2,
          additiveStrokePaint(withAlphaHex(hotColor, 0.6), Math.max(0.6, r * 0.1), 1),
        );
      }
      break;
    }

    case 'quantumDots': {
      const dotColor = str('color', '#818cf8');
      const hotColor = str('hot', '#e0e7ff');
      const flickerSpeed = num('speed', 6);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < 6; k++) {
          const seed = i * 17.3 + k * 5.7;
          const px = PX(i) + nx * (demoHash(i, seed) - 0.5) * r * 1.4;
          const py = PY(i) + ny * (demoHash(i, seed + 1.1) - 0.5) * r * 1.4;
          const flicker = Math.sin(timeSec * flickerSpeed + seed) * 0.5 + 0.5;
          if (flicker < 0.35) continue;
          const sz = Math.max(0.5, r * 0.13 * flicker);
          const isHot = demoHash(i, seed + 2.7) > 0.7;
          demoStar4(canvas, px, py, sz, isHot ? hotColor : dotColor, 0.7 * flicker, true);
        }
      }
      break;
    }

    case 'barkRings': {
      const ringColor = str('color', '#a16207');
      const darkColor = str('dark', '#422006');
      const ringStep = Math.max(1, Math.round(num('step2', 4)));
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        for (let k = 0; k < 4; k++) {
          const rr = r * (0.3 + k * 0.22);
          if (rr < 1) continue;
          demoEllipse(
            canvas, PX(i), PY(i), rr, rr * 0.85, Math.atan2(tg[1], tg[0]),
            strokePaint(withAlphaHex(k % 2 === 0 ? ringColor : darkColor, 0.55 - k * 0.08), Math.max(0.6, r * 0.08), 1),
          );
        }
      }
      for (let i = 0; i < n - 1; i += ringStep) {
        const r = RR(i);
        if (r < 1) continue;
        const h1 = demoHash(i, 9.1);
        const side = h1 > 0.5 ? 1 : -1;
        const tgA = demoTangent(sxs, sys, n, i);
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(PX(i) + -tgA[1] * r * 0.6 * side, PY(i) + tgA[0] * r * 0.6 * side);
        if (i + ringStep < n) {
          const tgB = demoTangent(sxs, sys, n, i + ringStep);
          builder.lineTo(PX(i + ringStep) + -tgB[1] * RR(i + ringStep) * 0.6 * side, PY(i + ringStep) + tgB[0] * RR(i + ringStep) * 0.6 * side);
        }
        canvas.drawPath(builder.build(), additiveStrokePaint(withAlphaHex(ringColor, 0.3), Math.max(0.5, r * 0.05), 1, true));
      }
      break;
    }

    case 'crystalShards': {
      const shardColor = str('color', '#34d399');
      const hotColor = str('hot', '#a7f3d0');
      const facets = num('facets', 3);
      const flashSpeed = num('speed', 3);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < facets; k++) {
          const baseAng = Math.atan2(ny, nx) + (k / facets) * TAU;
          const h1 = demoHash(i * 11 + k * 5, 3.3);
          const len = r * (0.5 + h1 * 0.7);
          const wobble = Math.sin(timeSec * flashSpeed + i * 0.4 + k * 1.2) * 0.15;
          const ang = baseAng + wobble;
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          const tipX = PX(i) + dx * (r + len);
          const tipY = PY(i) + dy * (r + len);
          const perpX = -dy;
          const perpY = dx;
          const halfW = r * 0.22;
          const sx1 = PX(i) + dx * r * 0.7 + perpX * halfW;
          const sy1 = PY(i) + dy * r * 0.7 + perpY * halfW;
          const sx2 = PX(i) + dx * r * 0.7 - perpX * halfW;
          const sy2 = PY(i) + dy * r * 0.7 - perpY * halfW;
          const flash = Math.sin(timeSec * flashSpeed * 1.4 + i * 0.6 + k * 2.1) * 0.5 + 0.5;
          const builder = Skia.PathBuilder.Make();
          builder.moveTo(sx1, sy1);
          builder.lineTo(tipX, tipY);
          builder.lineTo(sx2, sy2);
          builder.close();
          const path = builder.build();
          canvas.drawPath(path, additiveFillPaint(withAlphaHex(flash > 0.7 ? hotColor : shardColor, 0.3 + flash * 0.4)));
          canvas.drawPath(path, additiveStrokePaint(withAlphaHex(hotColor, 0.5 * flash), Math.max(0.4, r * 0.06), 1));
        }
      }
      break;
    }

    case 'coralBranches': {
      const branchColor = str('color', '#f87171');
      const tipColor = str('tip', '#fecaca');
      const branchCount = num('branches', 2);
      const pulseSpeed = num('speed', 2.5);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < branchCount; k++) {
          const baseAng = Math.atan2(ny, nx) + (k - (branchCount - 1) / 2) * 0.8;
          const h1 = demoHash(i * 9.7 + k * 4.3, 2.5);
          const len = r * (0.6 + h1 * 0.5);
          const dx = Math.cos(baseAng);
          const dy = Math.sin(baseAng);
          const midX = PX(i) + dx * len * 0.6;
          const midY = PY(i) + dy * len * 0.6;
          const tipX = PX(i) + dx * len;
          const tipY = PY(i) + dy * len;
          demoJagged(canvas, PX(i) + dx * r * 0.5, PY(i) + dy * r * 0.5, tipX, tipY, 4, r * 0.15, i * 7 + k * 3, branchColor, Math.max(0.7, r * 0.14), 0.6);
          const sideAng = baseAng + (h1 > 0.5 ? 0.7 : -0.7);
          const sdx = Math.cos(sideAng);
          const sdy = Math.sin(sideAng);
          const sideLen = len * 0.5;
          demoJagged(canvas, midX, midY, midX + sdx * sideLen, midY + sdy * sideLen, 3, r * 0.1, i * 5 + k * 9 + 1, branchColor, Math.max(0.5, r * 0.1), 0.45);
          const pulse = 0.5 + 0.5 * Math.sin(timeSec * pulseSpeed + i * 0.7 + k * 1.4);
          demoStar4(canvas, tipX, tipY, Math.max(1, r * 0.28 * (0.7 + pulse * 0.5)), tipColor, 0.5 + pulse * 0.4, true);
        }
      }
      break;
    }

    case 'emberVeins': {
      const veinColor = str('color', '#f59e0b');
      const hotColor = str('hot', '#fef3c7');
      const pulseSpeed = num('speed', 1.8);
      const branchCount = num('branches', 2);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < branchCount; k++) {
          const side = k === 0 ? 1 : -1;
          const h1 = demoHash(i * 14.1 + k * 6.7, 5.5);
          const baseAng = Math.atan2(ny, nx) + side * (0.3 + h1 * 0.4);
          const len = r * (0.7 + h1 * 0.4);
          const dx = Math.cos(baseAng);
          const dy = Math.sin(baseAng);
          const sx = PX(i) + dx * r * 0.4;
          const sy = PY(i) + dy * r * 0.4;
          const ex = PX(i) + dx * (r + len);
          const ey = PY(i) + dy * (r + len);
          const pulse = 0.5 + 0.5 * Math.sin(timeSec * pulseSpeed + i * 0.4 + k * 1.7);
          demoJagged(canvas, sx, sy, ex, ey, 5, r * 0.18, i * 11 + k * 5, hotColor, Math.max(0.7, r * 0.12), 0.4 + pulse * 0.4);
          demoJagged(canvas, sx, sy, ex, ey, 5, r * 0.18, i * 11 + k * 5, veinColor, Math.max(0.5, r * 0.08), 0.6);
        }
      }
      break;
    }

    case 'lightbar': {
      const redColor = str('red', '#ff0000');
      const blueColor = str('blue', '#0000ff');
      const strobeSpeed = num('speed', 4);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const isRed = Math.floor(i / 2) % 2 === 0;
        const strobe = Math.sin(timeSec * strobeSpeed + i * 0.5) > 0;
        if (!strobe) continue;
        const color = isRed ? redColor : blueColor;
        const blockLen = r * 0.9;
        const blockW = r * 1.4;
        const ang = Math.atan2(tg[1], tg[0]);
        demoRotRect(canvas, PX(i), PY(i), ang, blockLen, blockW, additiveFillPaint(withAlphaHex(color, 0.85)));
        demoRotRect(canvas, PX(i), PY(i), ang, blockLen / 2, blockW / 2, additiveFillPaint('rgba(255,255,255,0.4)'));
      }
      break;
    }

    case 'medicCross': {
      const crossColor = str('color', '#dc2626');
      const crossSize = num('size', 0.5);
      for (let i = 1; i < n - 1; i += step * 3) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const cs = r * crossSize;
        const ang = Math.atan2(tg[1], tg[0]);
        canvas.save();
        canvas.translate(PX(i), PY(i));
        canvas.rotate((ang * 180) / Math.PI, 0, 0);
        canvas.drawRect(Skia.XYWHRect(-cs * 0.15, -cs * 0.5, cs * 0.3, cs), additiveFillPaint(withAlphaHex(crossColor, 0.9)));
        canvas.drawRect(Skia.XYWHRect(-cs * 0.5, -cs * 0.15, cs, cs * 0.3), additiveFillPaint(withAlphaHex(crossColor, 0.9)));
        canvas.drawRect(Skia.XYWHRect(-cs * 0.15, -cs * 0.5, cs * 0.3, cs), additiveStrokePaint('rgba(255,255,255,0.6)', Math.max(0.5, r * 0.06), 1));
        canvas.drawRect(Skia.XYWHRect(-cs * 0.5, -cs * 0.15, cs, cs * 0.3), additiveStrokePaint('rgba(255,255,255,0.6)', Math.max(0.5, r * 0.06), 1));
        canvas.restore();
      }
      break;
    }

    case 'fireHose': {
      const checkColor = str('check', '#fbbf24');
      const stripeColor = str('stripe', '#ffffff');
      const checkSize = num('size', 0.35);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const ang = Math.atan2(tg[1], tg[0]);
        const checkerOn = Math.floor(i / 2) % 2 === 0;
        const cs = r * checkSize;
        const offsetY = r * 0.5;
        canvas.save();
        canvas.translate(PX(i), PY(i));
        canvas.rotate((ang * 180) / Math.PI, 0, 0);
        canvas.drawRect(Skia.XYWHRect(-cs / 2, offsetY - cs / 2, cs, cs), additiveFillPaint(withAlphaHex(checkerOn ? checkColor : stripeColor, 0.75)));
        canvas.drawRect(Skia.XYWHRect(-cs / 2, -offsetY - cs / 2, cs, cs), additiveFillPaint(withAlphaHex(checkerOn ? stripeColor : checkColor, 0.75)));
        canvas.restore();
      }
      break;
    }

    case 'biohazard': {
      const trefoilColor = str('color', '#84cc16');
      const dripSpeed = num('speed', 1.5);
      for (let i = 1; i < n - 1; i += step * 3) {
        const r = RR(i);
        if (r < 1) continue;
        const ts = r * 0.55;
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * TAU - Math.PI / 2 + timeSec * dripSpeed * 0.3;
          const dx = Math.cos(ang) * ts * 0.5;
          const dy = Math.sin(ang) * ts * 0.5;
          canvas.drawCircle(PX(i) + dx, PY(i) + dy, ts * 0.3, additiveFillPaint(withAlphaHex(trefoilColor, 0.85)));
        }
        canvas.drawCircle(PX(i), PY(i), ts * 0.25, additiveFillPaint(withAlphaHex(trefoilColor, 0.6)));
        const drip = Math.sin(timeSec * dripSpeed + i * 0.7) * 0.5 + 0.5;
        if (drip > 0.7) {
          canvas.drawCircle(PX(i), PY(i) + r * 0.6 + drip * r * 0.3, ts * 0.12 * drip, additiveFillPaint(withAlphaHex(trefoilColor, 0.6 * drip)));
        }
      }
      break;
    }

    case 'lightningField': {
      const boltColor = str('color', '#7dd3fc');
      const hotColor = str('hot', '#ffffff');
      const flashSpeed = num('speed', 5);
      for (let i = 1; i < n - 2; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 7.3);
        const flash = Math.sin(timeSec * flashSpeed + i * 1.3) * 0.5 + 0.5;
        if (flash < 0.55) continue;
        const side1 = h1 > 0.5 ? 1 : -1;
        const sx = PX(i) + nx * r * 0.8 * side1;
        const sy = PY(i) + ny * r * 0.8 * side1;
        const ex = PX(i + 1) - nx * r * 0.8 * side1;
        const ey = PY(i + 1) - ny * r * 0.8 * side1;
        demoJagged(canvas, sx, sy, ex, ey, 6, r * 0.4, i * 13, hotColor, Math.max(0.8, r * 0.12), 0.7 * flash);
        demoJagged(canvas, sx, sy, ex, ey, 6, r * 0.4, i * 13, boltColor, Math.max(0.5, r * 0.06), 0.5 * flash);
      }
      break;
    }

    case 'teslaArcs': {
      const arcColor = str('arc', '#06b6d4');
      const hotColor = str('hot', '#ffffff');
      const arcSpeed = num('speed', 6);
      const coilColor = str('coil', '#b45309');
      // copper coils — source-over (web resets composite explicitly)
      for (let i = 2; i < n - 1; i += 4) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        demoEllipse(canvas, PX(i), PY(i), r * 0.9, r * 0.35, Math.atan2(tg[1], tg[0]), strokePaint(withAlphaHex(coilColor, 0.8), Math.max(1, r * 0.15), 1));
      }
      // electric arcs — 'lighter'
      for (let i = 4; i < n - 1; i += 4) {
        const r = RR(i);
        if (r < 1) continue;
        const flash = Math.sin(timeSec * arcSpeed + i * 2.1) * 0.5 + 0.5;
        if (flash < 0.5) continue;
        const h1 = demoHash(i, 9.1);
        const ang = h1 * TAU;
        const sx = PX(i) + Math.cos(ang) * r * 0.9;
        const sy = PY(i) + Math.sin(ang) * r * 0.35;
        const ex = PX(i - 4) + Math.cos(ang) * RR(i - 4) * 0.9;
        const ey = PY(i - 4) + Math.sin(ang) * RR(i - 4) * 0.35;
        demoJagged(canvas, sx, sy, ex, ey, 5, r * 0.3, i * 17, hotColor, Math.max(0.6, r * 0.08), 0.8 * flash);
        demoJagged(canvas, sx, sy, ex, ey, 5, r * 0.3, i * 17, arcColor, Math.max(0.4, r * 0.05), 0.5 * flash);
      }
      break;
    }

    case 'lavaBlobs': {
      const blobColor = str('color', '#ff6b00');
      const hotColor = str('hot', '#ffd966');
      const blobSpeed = num('speed', 1.2);
      const blobCount = num('blobs', 3);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < blobCount; k++) {
          const phase = (timeSec * blobSpeed + i * 0.3 + k / blobCount) % 1;
          const blobR = r * (0.3 + 0.25 * Math.sin(phase * TAU));
          const offsetY = r * (0.6 - phase * 1.2);
          const bx = PX(i) + nx * offsetY;
          const by = PY(i) + ny * offsetY;
          const alpha = Math.sin(phase * Math.PI) * 0.8;
          if (alpha < 0.05) continue;
          canvas.drawCircle(
            bx, by, blobR,
            demoRadialGradientFill(
              bx, by, blobR,
              [[0, withAlphaHex(hotColor, alpha)], [0.6, withAlphaHex(blobColor, alpha * 0.7)], [1, withAlphaHex(blobColor, 0)]],
              true,
            ),
          );
        }
      }
      break;
    }

    case 'gemVein': {
      const gemColor = str('color', '#67e8f9');
      const hotColor = str('hot', '#ffffff');
      const sparkleSpeed = num('speed', 4);
      for (let i = 1; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let k = 0; k < 2; k++) {
          const seed = i * 11.3 + k * 5.1;
          const offX = (demoHash(i, seed) - 0.5) * r * 0.8;
          const offY = (demoHash(i, seed + 1.1) - 0.5) * r * 0.8;
          const gx = PX(i) + nx * offX;
          const gy = PY(i) + ny * offY;
          const sz = Math.max(0.8, r * 0.18);
          const sparkle = Math.sin(timeSec * sparkleSpeed + seed) * 0.5 + 0.5;
          if (sparkle < 0.3) continue;
          demoStar4(canvas, gx, gy, sz * (0.7 + sparkle * 0.5), sparkle > 0.7 ? hotColor : gemColor, 0.6 + sparkle * 0.4, true);
        }
      }
      break;
    }

    case 'rivetPlate': {
      const rivetColor = str('rivet', '#475569');
      const plateColor = str('plate', '#64748b');
      const rivetSize = num('size', 0.12);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        canvas.drawLine(
          PX(i) + nx * r * 0.5, PY(i) + ny * r * 0.5,
          PX(i + 1) + nx * RR(i + 1) * 0.5, PY(i + 1) + ny * RR(i + 1) * 0.5,
          strokePaint(withAlphaHex(plateColor, 0.4), Math.max(0.6, r * 0.08), 1),
        );
        canvas.drawLine(
          PX(i) - nx * r * 0.5, PY(i) - ny * r * 0.5,
          PX(i + 1) - nx * RR(i + 1) * 0.5, PY(i + 1) - ny * RR(i + 1) * 0.5,
          strokePaint(withAlphaHex(plateColor, 0.4), Math.max(0.6, r * 0.08), 1),
        );
      }
      for (let i = 2; i < n - 1; i += 3) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        for (let side = -1; side <= 1; side += 2) {
          const rv = r * rivetSize;
          const rx = PX(i) + nx * r * 0.55 * side;
          const ry = PY(i) + ny * r * 0.55 * side;
          canvas.drawCircle(rx, ry, rv, additiveFillPaint(withAlphaHex(rivetColor, 0.8)));
          canvas.drawCircle(rx - rv * 0.3, ry - rv * 0.3, rv * 0.4, additiveFillPaint('rgba(255,255,255,0.3)'));
        }
      }
      break;
    }

    case 'sandSwirl': {
      const sandColor = str('color', '#d4a373');
      const hotColor = str('hot', '#fef3c7');
      const swirlSpeed = num('speed', 2);
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const swirl = Math.sin(timeSec * swirlSpeed + i * 0.4) * r * 0.5;
        const streakLen = r * 0.6;
        const ang = Math.atan2(tg[1], tg[0]);
        const cx = PX(i) + nx * swirl;
        const cy = PY(i) + ny * swirl;
        canvas.drawLine(
          cx + Math.cos(ang) * streakLen, cy + Math.sin(ang) * streakLen,
          cx - Math.cos(ang) * streakLen, cy - Math.sin(ang) * streakLen,
          additiveStrokePaint(withAlphaHex(sandColor, 0.5), Math.max(0.6, r * 0.1), 1),
        );
        const h1 = demoHash(i, 3.7);
        if (h1 > 0.6) {
          canvas.drawCircle(
            cx + nx * h1 * r * 0.7, cy + ny * h1 * r * 0.7,
            Math.max(0.5, r * 0.06),
            additiveFillPaint(withAlphaHex(hotColor, 0.7)),
          );
        }
      }
      break;
    }

    case 'iceCliff': {
      const crackColor = str('color', '#bae6fd');
      const deepColor = str('deep', '#0c4a6e');
      const frostColor = str('frost', '#ffffff');
      for (let i = 0; i < n - 1; i += step) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const h1 = demoHash(i, 6.1);
        if (h1 > 0.4) {
          const sx = PX(i) + nx * r * 0.7;
          const sy = PY(i) + ny * r * 0.7;
          const ex = PX(i) - nx * r * 0.7;
          const ey = PY(i) - ny * r * 0.7;
          demoJagged(canvas, sx, sy, ex, ey, 4, r * 0.2, i * 9, crackColor, Math.max(0.6, r * 0.08), 0.6);
          demoJagged(canvas, sx, sy, ex, ey, 4, r * 0.2, i * 9, deepColor, Math.max(0.4, r * 0.05), 0.4);
        }
        if (h1 > 0.75) {
          demoStar4(canvas, PX(i) + nx * h1 * r * 0.5, PY(i) + ny * h1 * r * 0.5, Math.max(0.8, r * 0.12), frostColor, 0.7, true);
        }
      }
      break;
    }

    case 'racingStripe': {
      const stripeColor = str('color', '#ffffff');
      const stripeW = num('width', 0.2);
      for (let side = -1; side <= 1; side += 2) {
        const builder = Skia.PathBuilder.Make();
        for (let i = 0; i < n; i++) {
          const r = RR(i);
          if (r < 1) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const px = PX(i) + nx * r * stripeW * side;
          const py = PY(i) + ny * r * stripeW * side;
          if (i === 0) builder.moveTo(px, py);
          else builder.lineTo(px, py);
        }
        canvas.drawPath(builder.build(), strokePaint(withAlphaHex(stripeColor, 0.9), Math.max(1, RR(0) * 0.15), 1, true));
      }
      break;
    }

    case 'portholes': {
      const portholeColor = str('color', '#fde047');
      const glowColor = str('glow', '#fef9c3');
      const pSize = num('size', 0.3);
      for (let i = 2; i < n - 1; i += 3) {
        const r = RR(i);
        if (r < 1) continue;
        const pR = r * pSize;
        const cx = PX(i);
        const cy = PY(i);
        canvas.drawCircle(
          cx, cy, pR * 1.8,
          demoRadialGradientFill(
            cx, cy, pR * 1.8,
            [[0, withAlphaHex(glowColor, 0.6)], [0.5, withAlphaHex(portholeColor, 0.3)], [1, withAlphaHex(portholeColor, 0)]],
            true,
          ),
        );
        canvas.drawCircle(cx, cy, pR, additiveStrokePaint('rgba(30,41,59,0.8)', Math.max(0.8, pR * 0.2), 1));
        canvas.drawCircle(cx, cy, pR * 0.7, additiveFillPaint(withAlphaHex(glowColor, 0.85)));
        canvas.drawCircle(cx - pR * 0.2, cy - pR * 0.2, pR * 0.2, additiveFillPaint('rgba(255,255,255,0.5)'));
      }
      break;
    }

    case 'rotorBlades': {
      const bladeColor = str('blade', '#1e293b');
      const tipColor = str('color', '#84cc16');
      const spinSpeed = num('speed', 8);
      for (let i = 1; i < n - 1; i += 2) {
        const r = RR(i);
        if (r < 1) continue;
        const tg = demoTangent(sxs, sys, n, i);
        const nx = -tg[1];
        const ny = tg[0];
        const mastX = PX(i) + nx * r * 0.8;
        const mastY = PY(i) + ny * r * 0.8;
        canvas.drawLine(PX(i) + nx * r * 0.3, PY(i) + ny * r * 0.3, mastX, mastY, additiveStrokePaint(withAlphaHex(bladeColor, 0.7), Math.max(0.8, r * 0.08), 1));
        const ang = timeSec * spinSpeed + i * 0.5;
        const bladeLen = r * 0.9;
        for (let b = 0; b < 2; b++) {
          const ba = ang + b * Math.PI;
          const dx = Math.cos(ba);
          const dy = Math.sin(ba);
          canvas.drawLine(
            mastX - dx * bladeLen, mastY - dy * bladeLen,
            mastX + dx * bladeLen, mastY + dy * bladeLen,
            additiveStrokePaint(withAlphaHex(bladeColor, 0.5), Math.max(0.6, r * 0.06), 1),
          );
          demoStar4(canvas, mastX + dx * bladeLen, mastY + dy * bladeLen, Math.max(0.8, r * 0.1), tipColor, 0.7, true);
        }
      }
      break;
    }

    case 'tankTreads': {
      const treadColor = str('tread', '#1a2e05');
      const plateColor = str('color', '#365314');
      const rollSpeed = num('speed', 3);
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < n - 1; i += step) {
          const r = RR(i);
          if (r < 1) continue;
          const tg = demoTangent(sxs, sys, n, i);
          const nx = -tg[1];
          const ny = tg[0];
          const phase = (i / 2 + timeSec * rollSpeed) % 1;
          if (phase > 0.5) continue;
          const cx = PX(i) + nx * r * 0.85 * side;
          const cy = PY(i) + ny * r * 0.85 * side;
          const ang = Math.atan2(tg[1], tg[0]);
          const bw = r * 0.3;
          const bh = r * 0.25;
          canvas.save();
          canvas.translate(cx, cy);
          canvas.rotate((ang * 180) / Math.PI, 0, 0);
          canvas.drawRect(Skia.XYWHRect(-bw / 2, -bh / 2, bw, bh), fillPaint(withAlphaHex(treadColor, 0.8)));
          canvas.drawRect(Skia.XYWHRect(-bw / 2, -bh / 2, bw, bh * 0.3), fillPaint(withAlphaHex(plateColor, 0.5)));
          canvas.restore();
        }
      }
      break;
    }

    default:
      // remaining pattern types read through the palette gradient + ridges
      break;
  }
}
/** Web drawHead — ellipse head + optional crown (responsive eyes overlaid by caller). */
export function demoDrawHead(
  canvas: SkCanvas,
  skin: DemoSkinDef,
  sxs: Float64Array,
  sys: Float64Array,
  radii: Float64Array,
  timeSec: number,
): void {
  const h = { x: sxs[0] ?? 0, y: sys[0] ?? 0 };
  const tg = demoTangent(sxs, sys, Math.max(1, sxs.length), 0);
  const nx = -tg[1];
  const ny = tg[0];
  const r = (radii[0] ?? 3) * 1.14;
  const base = colAt(skin, 0);
  const color = skin.hueCycle ? hueRotated(base, hueCycleDeg(skin, timeSec, 0)) : base;
  canvas.save();
  canvas.translate(h.x, h.y);
  canvas.rotate((Math.atan2(tg[1], tg[0]) * 180) / Math.PI, 0, 0);
  canvas.drawOval(Skia.XYWHRect(-r * 1.18, -r, r * 2.36, r * 2), fillPaint(color));
  canvas.restore();

  // crown sits behind the eyes (web :2255-2277)
  if (skin.crown) {
    const bx = h.x - tg[0] * r * 1.0;
    const by = h.y - tg[1] * r * 1.0;
    const lift = 1 + 0.08 * Math.sin(timeSec * 2.4);
    const crownPaint = fillPaint(skin.crown);
    const builder = Skia.PathBuilder.Make();
    for (let c = -1; c <= 1; c++) {
      const px = bx + nx * r * 0.58 * c;
      const py = by + ny * r * 0.58 * c;
      builder.moveTo(px - nx * r * 0.25, py - ny * r * 0.25);
      builder.lineTo(px + tg[0] * r * 0.6 * lift, py + tg[1] * r * 0.6 * lift);
      builder.lineTo(px + nx * r * 0.25, py + ny * r * 0.25);
      builder.close();
    }
    canvas.drawPath(builder.build(), crownPaint);
    canvas.drawLine(
      bx + nx * r * 0.8,
      by + ny * r * 0.8,
      bx - nx * r * 0.8,
      by - ny * r * 0.8,
      strokePaint(skin.crown, Math.max(1.1, r * 0.24), 1, true),
    );
  }
}

/** Web drawExtra (demo-renderer.ts:2281-2389) — all 7 extras. Extras run in
 *  the composite the web sets per case ('lighter' → BlendMode.Plus). B11: the
 *  web painter reads SPECIFIC param names — skins whose data provides a
 *  different name (density/r/count instead of size/count/radius) render
 *  NOTHING on web (undefined → NaN geometry), so the native no-ops too. */
export function demoDrawExtra(
  canvas: SkCanvas,
  skin: DemoSkinDef,
  sxs: Float64Array,
  sys: Float64Array,
  radii: Float64Array,
  count: number,
  timeSec: number,
): void {
  if (!skin.extraType) return;
  const p = (skin.extraParams ?? {}) as Record<string, unknown>;
  const num = (k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
  const strC = (k: string, d: string) => (typeof p[k] === 'string' ? (p[k] as string) : d);
  const head = { x: sxs[0] ?? 0, y: sys[0] ?? 0 };
  const countNum = (k: string): number | undefined => (typeof p[k] === 'number' ? (p[k] as number) : undefined);
  switch (skin.extraType) {
    case 'heatShimmer': {
      const rings = countNum('rings');
      if (rings === undefined) break; // web: `i < p.rings` on undefined → no draw
      const speed = num('speed', 1.1);
      const color = strC('color', '#ff7a1a');
      for (let i = 0; i < rings; i++) {
        const ph = ((timeSec * speed + i / rings) % 1);
        canvas.drawCircle(
          head.x,
          head.y,
          (radii[0] ?? 3) * (1.5 + ph * 3.4),
          additiveStrokePaint(withAlphaHex(color, 0.24 * (1 - ph)), 1.4, 1),
        );
      }
      break;
    }
    case 'orbit': {
      const radius = countNum('radius');
      if (radius === undefined) break; // web: NaN positions → no draw (void_halo)
      const speed = num('speed', 2.2);
      const color = strC('color', '#8fd8ff');
      for (let i = 0; i < 6; i++) {
        const a = timeSec * speed - i * 0.12;
        canvas.drawCircle(
          head.x + Math.cos(a) * (radii[0] ?? 3) * radius * 1.7,
          head.y + Math.sin(a) * (radii[0] ?? 3) * radius,
          Math.max(0.7, 1.9 - i * 0.25),
          additiveFillPaint(color, 0.85 - i * 0.13),
        );
      }
      break;
    }
    case 'scanlines': {
      // B4 — outline-clipped horizontal bars (web :2314-2329). gap 5/2.4/2.2,
      // alpha p.alpha*(0.55+0.45*sin(t*flicker)), y-shift (t*22)%gap.
      let x0 = 1e9;
      let y0 = 1e9;
      let x1 = -1e9;
      let y1 = -1e9;
      for (let i = 0; i < count; i++) {
        const rr = radii[i] ?? 3;
        if ((sxs[i] ?? 0) - rr < x0) x0 = (sxs[i] ?? 0) - rr;
        if ((sys[i] ?? 0) - rr < y0) y0 = (sys[i] ?? 0) - rr;
        if ((sxs[i] ?? 0) + rr > x1) x1 = (sxs[i] ?? 0) + rr;
        if ((sys[i] ?? 0) + rr > y1) y1 = (sys[i] ?? 0) + rr;
      }
      const outline = Skia.PathBuilder.Make();
      for (let i = 0; i < count; i++) {
        const tg = demoTangent(sxs, sys, count, i);
        const nx = -tg[1];
        const ny = tg[0];
        const x = (sxs[i] ?? 0) + nx * (radii[i] ?? 3);
        const y = (sys[i] ?? 0) + ny * (radii[i] ?? 3);
        if (i === 0) outline.moveTo(x, y);
        else outline.lineTo(x, y);
      }
      for (let i = count - 1; i >= 0; i--) {
        const tg = demoTangent(sxs, sys, count, i);
        const nx = -tg[1];
        const ny = tg[0];
        outline.lineTo((sxs[i] ?? 0) - nx * (radii[i] ?? 3), (sys[i] ?? 0) - ny * (radii[i] ?? 3));
      }
      outline.close();
      const gap = num('gap', 5);
      const pAlpha = num('alpha', 0.18);
      const flicker = p.flicker;
      canvas.save();
      canvas.clipPath(outline.build(), ClipOp.Intersect, true);
      let barsPaint: SkPaint;
      if (typeof flicker === 'number') {
        const fl = 0.55 + 0.45 * Math.sin(timeSec * flicker);
        barsPaint = fillPaint(withAlphaHex('#9adcff', pAlpha * fl));
      } else {
        // web withAlpha(NaN) → invalid color → canvas keeps the LAST valid
        // fillStyle, which drawHead just set to the head fill color.
        const base = colAt(skin, 0);
        const headFill = skin.hueCycle ? hueRotated(base, hueCycleDeg(skin, timeSec, 0)) : base;
        barsPaint = fillPaint(headFill);
      }
      const shift = (timeSec * 22) % gap;
      for (let y = y0 + shift; y < y1; y += gap) {
        canvas.drawRect(Skia.XYWHRect(x0, y, x1 - x0, 1.2), barsPaint);
      }
      canvas.restore();
      break;
    }
    case 'halo': {
      const width = countNum('width');
      const alpha = countNum('alpha');
      if (width === undefined || alpha === undefined) break;
      const hueSpeed = num('hueSpeed', 60);
      const hue = (((p.hue !== undefined ? (p.hue as number) : 0) + timeSec * hueSpeed) % 360 + 360) % 360;
      const r0 = radii[0] ?? 3;
      canvas.drawPath(spinePath(sxs, sys, count), additiveStrokePaint(`hsla(${hue.toFixed(0)},95%,68%,${alpha})`, r0 * width, 1, true));
      canvas.drawPath(spinePath(sxs, sys, count), additiveStrokePaint(`hsla(${((hue + 140) % 360).toFixed(0)},95%,68%,${alpha})`, r0 * width * 0.6, 1, true));
      break;
    }
    case 'field': {
      // B10 — jagged 3-step polylines amp 4 (web jagged helper :269-289).
      const fieldCount = countNum('count');
      if (fieldCount === undefined) break; // web: `i < p.count` on undefined → no draw
      const reach = num('reach', 22);
      const color = strC('color', '#7fd4ff');
      const bk = Math.floor(timeSec * 7);
      for (let i = 0; i < fieldCount; i++) {
        const h1 = demoHash(bk * 5 + i, 3.7);
        const si = Math.floor(h1 * (count - 2)) + 1;
        const ang = demoHash(bk * 5 + i, 8.2) * TAU;
        const a3x = sxs[si] ?? 0;
        const a3y = sys[si] ?? 0;
        demoJagged(canvas, a3x, a3y, a3x + Math.cos(ang) * reach, a3y + Math.sin(ang) * reach, 3, 4, h1 * 31 + bk, color, 1.1, 0.7);
      }
      break;
    }
    case 'dust': {
      const size = countNum('size');
      if (size === undefined) break; // web: star4 with NaN radius → no draw
      const color = strC('color', '#ffd76a');
      for (let i = 0; i < 10; i++) {
        const si2 = (i * 3 + 1) % count;
        const d1 = demoHash(i, 2.2);
        const d2 = demoHash(i, 7.4);
        const ph2 = ((timeSec * 0.35 + d1) % 1);
        const an2 = d2 * TAU;
        const dd = (radii[si2] ?? 3) * (1.5 + ph2 * 2.4);
        demoStar4(
          canvas,
          (sxs[si2] ?? 0) + Math.cos(an2) * dd,
          (sys[si2] ?? 0) + Math.sin(an2) * dd,
          size,
          color,
          Math.sin(ph2 * Math.PI) * 0.85,
          true,
        );
      }
      break;
    }
    case 'aura': {
      const radius = countNum('radius');
      if (radius === undefined) break; // web: NaN arc radius → no draw (tesla_coil)
      const speed = num('speed', 3);
      const width = num('width', 2);
      const color = strC('color', '#ff2d95');
      const rr = (radii[0] ?? 3) * radius * 1.9;
      const arc = Skia.PathBuilder.Make().addArc(
        Skia.XYWHRect(head.x - rr, head.y - rr, rr * 2, rr * 2),
        ((timeSec * speed * 180) / Math.PI) % 360,
        360 * 0.72,
      ).build();
      const dashPaint = additiveStrokePaint(withAlphaHex(color, 0.75), width, 1, true);
      dashPaint.setPathEffect(Skia.PathEffect.MakeDash([rr * 0.16, rr * 0.09], 0));
      canvas.drawPath(arc, dashPaint);
      break;
    }
    default:
      break;
  }
}

export function drawDemoParts(canvas: SkCanvas, fx: DemoFxState): void {
  const arr = fx.parts;
  if (!arr.length) return;
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i]!;
    let a = (p.life / p.max) * p.a0;
    if (a > 1) a = 1;
    if (a <= 0) continue;
    const col = p.hue !== undefined
      ? `hsla(${p.hue.toFixed(0)},95%,65%,${a.toFixed(2)})`
      : withAlphaHex(p.color || '#ffffff', a);
    const paint = p.add ? additiveFillPaint(p.color || '#ffffff', a) : fillPaint(col);
    switch (p.shape) {
      case 'square':
        canvas.drawRect(Skia.XYWHRect(p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r), paint);
        break;
      case 'slab':
        canvas.drawRect(Skia.XYWHRect(p.x - p.r * 1.6, p.y - p.r * 0.35, p.r * 3.2, p.r * 0.7), paint);
        break;
      case 'cross': {
        canvas.drawLine(p.x - p.r, p.y, p.x + p.r, p.y, strokePaint(col, 1, 1));
        canvas.drawLine(p.x, p.y - p.r, p.x, p.y + p.r, strokePaint(col, 1, 1));
        break;
      }
      case 'shard':
      case 'petal': {
        canvas.save();
        canvas.translate(p.x, p.y);
        canvas.rotate((p.rot * 180) / Math.PI, 0, 0);
        if (p.shape === 'petal') {
          canvas.drawOval(Skia.XYWHRect(-p.r * 0.78, -p.r * 0.4, p.r * 1.56, p.r * 0.8), paint);
        } else {
          const builder = Skia.PathBuilder.Make();
          builder.moveTo(0, -p.r);
          builder.lineTo(p.r * 0.6, p.r * 0.7);
          builder.lineTo(-p.r * 0.5, p.r * 0.4);
          builder.close();
          canvas.drawPath(builder.build(), paint);
        }
        canvas.restore();
        break;
      }
      case 'bubble':
        canvas.drawCircle(p.x, p.y, p.r, strokePaint(col, 1, 1));
        canvas.drawCircle(p.x - p.r * 0.32, p.y - p.r * 0.32, p.r * 0.24, paint);
        break;
      case 'ring':
        canvas.drawCircle(p.x, p.y, p.r, strokePaint(col, 1.3, 1));
        break;
      case 'spark': {
        const sl = Math.sqrt(p.vx * p.vx + p.vy * p.vy) * 0.035;
        canvas.drawLine(
          p.x,
          p.y,
          p.x - p.vx * 0.02 * (1 + sl),
          p.y - p.vy * 0.02 * (1 + sl),
          strokePaint(col, Math.max(0.8, p.r * 0.6), 1, true),
        );
        break;
      }
      case 'star':
        demoStar4(canvas, p.x, p.y, p.r, p.color || '#ffffff', a);
        break;
      case 'blob':
      case 'dot':
      default:
        canvas.drawCircle(p.x, p.y, p.r, paint);
        break;
    }
  }
}

// ─── Eyes (web drawResponsiveEyes :2028-2206) ───────────────────────────────

interface PupilSmooth {
  shiftX: number;
  shiftY: number;
  prevAngle: number;
  angleReady: boolean;
  smoothAngle: number;
  prevSmoothAngle: number;
}

const pupilSmoothMap = new Map<string, PupilSmooth>();

/** Heading-echo per-snake state (web OnlineSnakeGame.tsx:1237-1241). */
const echoAngleMap = new Map<string, number>();

export function drawResponsiveEyesSkia(
  canvas: SkCanvas,
  hx: number,
  hy: number,
  moveAngle: number,
  targetAngle: number,
  headRadius: number,
  boosting: boolean,
  snakeId: string,
  timeMs: number,
  dtSec?: number,
): void {
  const eyeOffset = headRadius * 0.42;
  const eyeRadius = headRadius * 0.38;
  let pupilRadius = eyeRadius * 0.52;
  const maxShift = eyeRadius * 0.85;

  // ── FRAME-RATE-INDEPENDENT SMOOTHING (2026-12-04) ──
  // Every per-frame lerp below was tuned for 60fps. On a device running the
  // offline arena at ~30fps, the same per-frame factor converged ~2x slower
  // in wall time — the exact owner report "eyes keep pointing the old way
  // when I turn". Convert each factor to the REAL frame delta:
  // k_dt = 1-(1-k)^(dt·60). At 60fps every value is bit-identical to before.
  const dtF =
    dtSec !== undefined && Number.isFinite(dtSec) && dtSec > 0
      ? Math.max(1 / 240, Math.min(0.05, dtSec)) * 60
      : 1;
  const kSmooth = 1 - Math.pow(1 - 0.35, dtF);
  const kShiftOut = 1 - Math.pow(1 - 0.18, dtF);
  const kShiftBack = 1 - Math.pow(1 - 0.06, dtF);
  const dampFactor = Math.pow(0.97, dtF);

  let smooth = pupilSmoothMap.get(snakeId);
  if (!smooth) {
    smooth = { shiftX: 0, shiftY: 0, prevAngle: moveAngle, angleReady: false, smoothAngle: moveAngle, prevSmoothAngle: moveAngle };
    pupilSmoothMap.set(snakeId, smooth);
  }
  if (pupilSmoothMap.size > 50) {
    let toRemove = pupilSmoothMap.size - 30;
    for (const key of pupilSmoothMap.keys()) {
      if (toRemove-- <= 0) break;
      pupilSmoothMap.delete(key);
    }
  }

  let angDiff = moveAngle - smooth.smoothAngle;
  while (angDiff > Math.PI) angDiff -= 2 * Math.PI;
  while (angDiff < -Math.PI) angDiff += 2 * Math.PI;
  smooth.smoothAngle += angDiff * kSmooth;
  const smoothMoveAngle = smooth.smoothAngle;
  const perpAngle = smoothMoveAngle + Math.PI / 2;
  const eyeForward = headRadius * 0.32;

  // BLINK SYSTEM (id-hash seeded, 9-11s cycle, 120ms blink)
  let idHash = 0;
  for (let i = 0; i < snakeId.length; i++) idHash = ((idHash << 5) - idHash + snakeId.charCodeAt(i)) | 0;
  const blinkSeed = Math.abs(idHash) % 1000;
  const blinkCycle = 9000 + (blinkSeed % 2000);
  const blinkDuration = 120;
  const blinkPhase = (timeMs + blinkSeed * 3) % blinkCycle;
  const isBlinking = blinkPhase < blinkDuration;

  if (boosting) pupilRadius = eyeRadius * 0.6;

  let angVel = 0;
  if (smooth.angleReady) {
    angVel = smoothMoveAngle - smooth.prevSmoothAngle;
    while (angVel > Math.PI) angVel -= 2 * Math.PI;
    while (angVel < -Math.PI) angVel += 2 * Math.PI;
  }
  smooth.prevSmoothAngle = smoothMoveAngle;
  smooth.angleReady = true;

  let deltaAngle = targetAngle - smoothMoveAngle;
  while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
  while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;
  const absDelta = Math.abs(deltaAngle);
  const absVel = Math.abs(angVel);

  const lookDir = absDelta < 0.06 ? smoothMoveAngle : targetAngle;
  const angVelContrib = Math.min(1, absVel / 0.06);
  const deltaContrib = Math.min(1, absDelta / (Math.PI / 2.5));
  const combinedMag = Math.min(1, Math.max(deltaContrib, angVelContrib * 0.75));

  const DEADZONE = 0.08;
  const shiftRatio = combinedMag < DEADZONE ? 0 : Math.min(1, (combinedMag - DEADZONE) / (1 - DEADZONE));
  const pupilShift = maxShift * shiftRatio;

  const targetShiftX = Math.cos(lookDir) * pupilShift;
  const targetShiftY = Math.sin(lookDir) * pupilShift;

  const targetDist = Math.sqrt(targetShiftX * targetShiftX + targetShiftY * targetShiftY);
  const currentDist = Math.sqrt(smooth.shiftX * smooth.shiftX + smooth.shiftY * smooth.shiftY);
  const isReturning = targetDist < currentDist;
  const LERP_OUT = kShiftOut;
  const LERP_BACK = kShiftBack;
  const lerpSpeed = isReturning ? LERP_BACK : LERP_OUT;
  smooth.shiftX += (targetShiftX - smooth.shiftX) * lerpSpeed;
  smooth.shiftY += (targetShiftY - smooth.shiftY) * lerpSpeed;
  if (shiftRatio === 0 && currentDist > 0.05) {
    smooth.shiftX *= dampFactor;
    smooth.shiftY *= dampFactor;
  }

  const eyeWhite = fillPaint('#ffffff');
  const eyeRim = strokePaint('rgba(0,0,0,0.5)', 1.5, 1);
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side = sideIdx === 0 ? -1 : 1;
    const ex = hx + Math.cos(smoothMoveAngle) * eyeForward + Math.cos(perpAngle) * eyeOffset * side;
    const ey = hy + Math.sin(smoothMoveAngle) * eyeForward + Math.sin(perpAngle) * eyeOffset * side;

    if (isBlinking) {
      const lid = strokePaint('rgba(0,0,0,0.6)', 1, 1, true);
      const lidArc1 = Skia.PathBuilder.Make().addArc(
        Skia.XYWHRect(ex - eyeRadius * 0.75, ey - eyeRadius * 0.75, eyeRadius * 1.5, eyeRadius * 1.5),
        ((smoothMoveAngle - 0.35) * 180) / Math.PI,
        (0.7 * 180) / Math.PI,
      ).build();
      canvas.drawPath(lidArc1, lid);
      const lidArc2 = Skia.PathBuilder.Make().addArc(
        Skia.XYWHRect(ex - eyeRadius * 0.75, ey - eyeRadius * 0.75, eyeRadius * 1.5, eyeRadius * 1.5),
        ((smoothMoveAngle + Math.PI - 0.35) * 180) / Math.PI,
        (0.7 * 180) / Math.PI,
      ).build();
      canvas.drawPath(lidArc2, lid);
      continue;
    }

    canvas.drawCircle(ex, ey, eyeRadius, eyeWhite);
    canvas.drawCircle(ex, ey, eyeRadius, eyeRim);

    const px = ex + smooth.shiftX;
    const py = ey + smooth.shiftY;
    canvas.drawCircle(px, py, pupilRadius, fillPaint(boosting ? '#cc1111' : '#111111'));
    canvas.drawCircle(px - pupilRadius * 0.3, py - pupilRadius * 0.35, pupilRadius * 0.3, fillPaint('rgba(255,255,255,0.8)'));

    if (boosting) {
      canvas.drawCircle(
        ex,
        ey,
        eyeRadius + 2,
        strokePaint('#ff4444', 1.5, 0.3 + 0.2 * Math.sin(timeMs * 0.01)),
      );
    }
  }
}

// ─── Direction pointer (web drawDirectionPointer :1944-2024) ────────────────

export function drawDirectionPointerSkia(
  canvas: SkCanvas,
  hx: number,
  hy: number,
  faceAngle: number,
  steerAngle: number,
  headRadius: number,
  boosting: boolean,
): void {
  let steerDiff = steerAngle - faceAngle;
  while (steerDiff > Math.PI) steerDiff -= 2 * Math.PI;
  while (steerDiff < -Math.PI) steerDiff += 2 * Math.PI;
  const absDiff = Math.abs(steerDiff);
  const boostStretch = boosting ? 1.15 : 1.0;
  const sizeScale = Math.min(1.4, 1.0 + (headRadius - 6) * 0.015);
  const lineLen = headRadius * 6.0 * sizeScale * boostStretch;
  const startDist = headRadius * 1.5;
  const endDist = startDist + lineLen;

  const maxDeflection = Math.PI / 3;
  const clampedDiff = Math.max(-maxDeflection, Math.min(maxDeflection, steerDiff));
  const tipAngle = faceAngle + clampedDiff;
  const ex = hx + Math.cos(tipAngle) * endDist;
  const ey = hy + Math.sin(tipAngle) * endDist;

  const alpha = boosting ? 0.8 : 0.3 + 0.4 * Math.min(absDiff / 0.6, 1.0);
  const arrowLen = headRadius * 1.3 * sizeScale * boostStretch;
  const arrowHalfAngle = 0.4;
  const arrowAlpha = Math.min(alpha * 1.2, 0.9);

  const builder = Skia.PathBuilder.Make();
  builder.moveTo(ex, ey);
  builder.lineTo(
    ex - Math.cos(tipAngle - arrowHalfAngle) * arrowLen,
    ey - Math.sin(tipAngle - arrowHalfAngle) * arrowLen,
  );
  builder.lineTo(
    ex - Math.cos(tipAngle + arrowHalfAngle) * arrowLen,
    ey - Math.sin(tipAngle + arrowHalfAngle) * arrowLen,
  );
  builder.close();
  canvas.drawPath(builder.build(), fillPaint(`rgba(255, 255, 255, ${arrowAlpha.toFixed(2)})`));
}

// ─── Direction arrow (web drawDirectionArrow render-snake-atlas.tsx:637-661;
// ─── drawn ONLY for self — atlas path :750 + fallback path :1205-1209) ─────

/** Settings → "Direction arrow": a translucent arrow in front of your own
 *  head pointing where you are steering (slither.io-style). Gated by the
 *  `directionArrow` setting (default OFF). Skia port: translate/rotate to
 *  the arrow tip, same vertex geometry as the web's canvas2D path. */
export function drawDirectionArrowSkia(
  canvas: SkCanvas,
  hx: number,
  hy: number,
  headR: number,
  angle: number,
): void {
  if (!getSettings().directionArrow || !Number.isFinite(angle)) return;
  const dist = headR * 2.2 + 10;
  const size = Math.max(7, headR * 0.9);
  const cx = hx + Math.cos(angle) * dist;
  const cy = hy + Math.sin(angle) * dist;
  canvas.save();
  canvas.translate(cx, cy);
  canvas.rotate((angle * 180) / Math.PI, 0, 0);
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(size, 0);
  builder.lineTo(-size * 0.7, size * 0.75);
  builder.lineTo(-size * 0.35, 0);
  builder.lineTo(-size * 0.7, -size * 0.75);
  builder.close();
  canvas.drawPath(builder.build(), fillPaint('#ffffff', 0.75));
  // web stroke: globalAlpha 0.75 × strokeStyle rgba(0,0,0,0.45)
  canvas.drawPath(builder.build(), strokePaint('rgba(0, 0, 0, 0.45)', 1.5, 0.75));
  canvas.restore();
}

// ─── Spawn shield (web :940-979 — rotating cyan double hexagon, 2s fade) ────

export function drawSpawnShieldSkia(
  canvas: SkCanvas,
  hx: number,
  hy: number,
  headR: number,
  zoom: number,
  spawnAgeMs: number,
  timeMs: number,
): void {
  if (spawnAgeMs < 0 || spawnAgeMs >= SPAWN_PROTECTION_MS) return;
  // V3 VISIBILITY FIX (owner: "the spawning shield is not at all visible"):
  //  - FULL brightness for the first 4.5s, then a 1.5s fade (was: instant
  //    linear fade from the first frame — the shield was nearly invisible
  //    within 0.5s of spawning).
  //  - Bigger bubble (3.0-3.4× head radius, was 2.2×) with a glowing fill.
  //  - Countdown ring: an arc that shrinks as the shield expires so the
  //    player can read exactly how much protection is left.
  const FADE_START = SPAWN_PROTECTION_MS * 0.75; // 4.5s
  const t = spawnAgeMs / SPAWN_PROTECTION_MS;
  const shieldAlpha = spawnAgeMs < FADE_START ? 1 : Math.max(0, 1 - (spawnAgeMs - FADE_START) / (SPAWN_PROTECTION_MS - FADE_START));
  const pulse = Math.sin(timeMs * 0.006);
  const shieldR = headR * (3.0 + 0.4 * pulse);
  const rot = timeMs * 0.003;
  const sides = 6;

  // Glow disc under the hexes — makes the bubble readable on any background.
  canvas.drawCircle(hx, hy, shieldR * 1.15, fillPaint('#00e5ff', 0.10 * shieldAlpha));

  const hex1 = Skia.PathBuilder.Make();
  for (let i = 0; i <= sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const px = hx + Math.cos(a) * shieldR;
    const py = hy + Math.sin(a) * shieldR;
    if (i === 0) hex1.moveTo(px, py);
    else hex1.lineTo(px, py);
  }
  hex1.close();
  canvas.drawPath(hex1.build(), strokePaint('#00e5ff', 3.5 * zoom, shieldAlpha * 0.9));
  canvas.drawPath(hex1.build(), fillPaint('#00e5ff', shieldAlpha * 0.22));

  const shieldR2 = shieldR * 0.75;
  const hex2 = Skia.PathBuilder.Make();
  for (let i = 0; i <= sides; i++) {
    const a = -rot * 1.5 + (i / sides) * Math.PI * 2 + 0.5;
    const px = hx + Math.cos(a) * shieldR2;
    const py = hy + Math.sin(a) * shieldR2;
    if (i === 0) hex2.moveTo(px, py);
    else hex2.lineTo(px, py);
  }
  hex2.close();
  canvas.drawPath(hex2.build(), strokePaint('#80f0ff', 2 * zoom, shieldAlpha * 0.55));

  // Countdown ring — full circle at spawn, shrinks to zero at 6s. White,
  // thick, unambiguous "time left" read even while the hexes rotate.
  const remain = 1 - t;
  if (remain > 0.02) {
    const ringR = shieldR * 1.35;
    const arcRect = Skia.XYWHRect(hx - ringR, hy - ringR, ringR * 2, ringR * 2);
    canvas.drawArc(arcRect, -90, 360 * remain, false, strokePaint('#ffffff', 3 * zoom, 0.85 * shieldAlpha));
    canvas.drawArc(arcRect, -90, 360 * remain, false, strokePaint('#00e5ff', 6 * zoom, 0.25 * shieldAlpha));
  }
}

// ─── Name label (web :1364-1381) ────────────────────────────────────────────

function drawNameLabel(
  canvas: SkCanvas,
  env: SnakeRenderEnv,
  snake: RenderSnakeLike,
  hsx: number,
  hsy: number,
  aboveY: number,
  segRadius: number,
  isSelf: boolean,
): void {
  if (segRadius <= 3) return;
  let nameAlpha = isSelf ? 0.9 : 0.5;
  if (isSelf) {
    const elapsed = env.timeMs - snake.spawnTime;
    if (elapsed > 3000) {
      nameAlpha = Math.max(0, 0.9 * (1 - (elapsed - 3000) / 1000));
    }
  }
  if (nameAlpha <= 0.01) return;
  const zoom = env.ct.zoom;
  // B5: the web draws name labels with generic sans-serif
  // (render-snake-atlas.tsx:548 `${max(10,12*zoom)}px sans-serif`). Chips
  // pills / minimap / HUD keep the mono typeface.
  const font = labelFont(env.nameTypeface ?? env.labelTypeface, Math.max(10, 12 * zoom));
  const nameX = Math.round(hsx);
  const nameY = Math.round(aboveY);
  // A5-10: the web uses textBaseline='bottom' (render-snake-atlas.tsx:547) —
  // the glyph DESCENT line sits at nameY. Skia drawText uses the alphabetic
  // baseline, so shift up by the descent to land the glyph bottom on nameY.
  let descent = 3;
  try {
    const met = font.getMetrics();
    if (met && Number.isFinite(met.descent)) descent = met.descent;
  } catch {
    /* keep fallback */
  }
  canvas.drawText(snake.name, nameX - measureTextCached(font, snake.name) / 2, nameY - descent, fillPaint('rgba(255, 255, 255, ' + nameAlpha.toFixed(2) + ')'), font);
}

// ─── NEON SERPENTS body (web render-snake-atlas.tsx renderNeonSerpentSnake
//     :1087-1238 — S2 port; the mouse-look branch is omitted because touch
//     devices steer by target angle — the same source the direction pointer
//     and drawResponsiveEyesSkia already use) ──────────────────────────────

const _neonSegX = new Float64Array(512);
const _neonSegY = new Float64Array(512);
let neonSegX = _neonSegX;
let neonSegY = _neonSegY;

/** Grow the module scratch segment buffers once (web :1120-1123 parity). */
function neonSegBuffers(min: number): void {
  if (neonSegX.length >= min) return;
  neonSegX = new Float64Array(min + 64);
  neonSegY = new Float64Array(min + 64);
}

function clampNeon(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function renderNeonSerpentSnake(
  env: SnakeRenderEnv,
  snake: RenderSnakeLike,
  neonSkin: NeonSkinDef,
  walked: WalkResult,
  sxs: Float64Array,
  sys: Float64Array,
  wc: number,
  headSX: number,
  headSY: number,
  headVisible: boolean,
  segRadius: number,
  headFacing: number,
  steerAngle: number,
  isSelf: boolean,
  isFar: boolean,
  zoom: number,
  timeMs: number,
  vl: number,
  vr: number,
  vt: number,
  vb: number,
): void {
  const totalCount = wc + 1;
  neonSegBuffers(totalCount);
  // Sanitize: one non-finite coordinate (glitched snapshot frame / bad
  // interpolation) would poison ALL downstream math — the neon engine's
  // path-length loops terminate only on finite bounds. Web clients never
  // feed Infinity (their inputs are DOM-derived); native guards here.
  let lastX = Number.isFinite(neonSegX[0]) ? neonSegX[0]! : 0;
  let lastY = Number.isFinite(neonSegY[0]) ? neonSegY[0]! : 0;
  if (!Number.isFinite(neonSegX[0]) || !Number.isFinite(neonSegY[0])) {
    neonSegX[0] = lastX;
    neonSegY[0] = lastY;
  }
  for (let i = 0; i < wc; i++) {
    const x = sxs[i] ?? 0;
    const y = sys[i] ?? 0;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      lastX = x;
      lastY = y;
      neonSegX[i + 1] = x;
      neonSegY[i + 1] = y;
    } else {
      neonSegX[i + 1] = lastX;
      neonSegY[i + 1] = lastY;
    }
  }

  // ── Look (web :1131-1164): self steers by the raw input angle; others by
  //    angular velocity, both smoothed per snake id. All inputs sanitized —
  //    an Infinity angle would never terminate the wrap loops below.
  if (!Number.isFinite(headFacing)) headFacing = 0;
  if (!Number.isFinite(steerAngle)) steerAngle = headFacing;
  if (!Number.isFinite(snake.angle)) snake.angle = headFacing;
  if (!Number.isFinite(snake.prevAngle)) snake.prevAngle = snake.angle;
  const frames =
    env.frameDtSec !== undefined && Number.isFinite(env.frameDtSec)
      ? Math.max(1 / 240, Math.min(0.05, env.frameDtSec)) * 60
      : 1;
  let look: number;
  if (isSelf) {
    let tDiff = steerAngle - headFacing;
    let guard = 0;
    while (tDiff > Math.PI && guard++ < 4) tDiff -= Math.PI * 2;
    while (tDiff < -Math.PI && guard++ < 8) tDiff += Math.PI * 2;
    const targetLook = clampNeon(tDiff, -1.35, 1.35);
    const prevLook = _neonLookCache.get(snake.id) ?? targetLook;
    look = prevLook + (targetLook - prevLook) * (1 - Math.pow(0.25, frames));
  } else {
    let turnDiff = snake.angle - snake.prevAngle;
    let guard = 0;
    while (turnDiff > Math.PI && guard++ < 4) turnDiff -= Math.PI * 2;
    while (turnDiff < -Math.PI && guard++ < 8) turnDiff += Math.PI * 2;
    const targetLook = Math.abs(turnDiff) > 0.002 ? clampNeon(turnDiff * 14, -1.35, 1.35) : 0;
    const prevLook = _neonLookCache.get(snake.id) ?? 0;
    look = prevLook + (targetLook - prevLook) * (1 - Math.pow(0.6, frames));
  }
  if (_neonLookCache.size > 512) _neonLookCache.clear();
  _neonLookCache.set(snake.id, look);

  const highQuality = !isFar && !effectivePerfMode(); // AUTO-PERF: watchdog can degrade at runtime
  const phase = timeMs * 0.018 + (snake.id.charCodeAt(0) || 0) * 0.7;

  // ── Spawn shield (web :1348-1356 — BEFORE the body, real players only).
  //    The shieldAlpha fade rides on overlapAlpha's baseAlpha (web :1195).
  const spawnAge = timeMs - snake.spawnTime;
  const shieldAlpha =
    spawnAge < SPAWN_PROTECTION_MS && !snake.isBot
      ? 0.5 + 0.5 * (spawnAge / SPAWN_PROTECTION_MS)
      : 1;
  if (spawnAge < SPAWN_PROTECTION_MS && headVisible && !isFar && !snake.isBot) {
    drawSpawnShieldSkia(env.canvas, headSX, headSY, segRadius, zoom, spawnAge, timeMs);
  }

  const g = getNeonGfxCtxForSkia(env.canvas);
  drawNeonSnake(g, {
    segsX: neonSegX,
    segsY: neonSegY,
    count: totalCount,
    r: segRadius,
    headAngle: headFacing,
    look,
    boosting: snake.boosting,
    phase,
    timeSec: timeMs / 1000,
    highQuality,
    // Screen-space bounds + 60px margin (web :1180 — segments are screen px).
    bounds: { x0: -60, y0: -60, x1: env.width + 60, y1: env.height + 60 },
    skin: neonSkin,
    st: neonSkin.st,
    // PERF (web :1187-1195): fade queries gate to the self snake only; all
    // snakes still RECORD their segments so the player's fade stays exact.
    overlapAlpha:
      isSelf && !isFar
        ? (px: number, py: number, pr: number) => queryOverlapAlpha(px, py, pr, shieldAlpha)
        : undefined,
  });

  // Record this snake's segments so higher-z snakes drawn later fade over it.
  if (!isFar) {
    neonRecordOverlapWalk(headSX, headSY, walked, sxs, sys, segRadius, vl, vr, vt, vb);
  }

  if (!headVisible) return;

  // Direction arrow — self only (web :1205-1209; angle = steering input).
  if (isSelf && !isFar) {
    drawDirectionArrowSkia(env.canvas, headSX, headSY, segRadius * 1.05, steerAngle);
  }

  // Name label (web :1222-1237 — baseline segRadius*1.05 + 8·zoom above head;
  // drawNameLabel owns the segRadius>3 / alpha-fade rules).
  if (!isFar) {
    drawNameLabel(env.canvas, env, snake, headSX, headSY, headSY - segRadius * 1.05 - 8 * zoom, segRadius, isSelf);
  }
}

// ─── MAIN PIPELINE (web renderSnakeAtlas + renderSnakeFallback union) ───────

export function drawSnakeSkia(
  snake: RenderSnakeLike,
  env: SnakeRenderEnv,
): void {
  const path = snake.path;
  const pathLen = path.length;
  if (pathLen < 2) return;

  const isSelf =
    env.selfSnakeId === null ? snake.isPlayer : snake.id === env.selfSnakeId;

  const headWx = path.headX;
  const headWy = path.headY;
  if (!Number.isFinite(headWx) || !Number.isFinite(headWy)) return;

  const zoom = env.ct.zoom;
  const timeMs = env.timeMs;
  const timeSec = timeMs / 1000;

  // ── Skin resolution (web :818-839 + fallback :1438-1465) ──
  const demoSkin = cachedDemoSkin(snake.skinId);
  const presetVis = demoSkin ? null : cachedPresetVis(snake.skinId);
  const patternVis = demoSkin || presetVis ? null : cachedPatternVis(snake.skinId);
  const atlasSkin = demoSkin || presetVis || patternVis ? undefined : atlasSkinById.get(snake.skinId);

  // ── Body length + step + smoothing ──
  // VISUAL LENGTH (web render-snake-atlas.tsx:1311): the drawn body length
  // comes from `computeVisualBodyPx(snake.score)` (`40 + 12·m^0.6`) — the
  // Neon Serpents visual formula the server hitbox walk uses — NOT from
  // cachedBodyLength × SEGMENT_SPACING (the stale old-port product). The
  // offline engine now derives its visuals from the same function, so both
  // renderer paths stay aligned.
  const visualLen = computeVisualBodyPx(snake.score);
  const step = bodyDrawStep(snake.bodyRadius, zoom);
  // Screen-space segment cap (web :1318): bounds the pathological close-zoom
  // giant case — ≤160 *visible* segments no matter how big the body is.
  // Segment OVERLAP is preserved (step ≤ r*1.3), so the body still looks
  // solid — identical visuals, a fraction of the draw calls. Native keeps
  // the shrink-only 10%/frame lerp (web's PHANTOM-DEATH FIX) on the capped
  // target: growth snaps, shrink lags safely, and the T53 killer-halo
  // body-walk mirror (_smoothSegs consumer) keeps its stamp.
  const rawMaxSegs = Math.min(160, Math.max(8, Math.ceil(visualLen / step)));
  const maxSegs = getSmoothedMaxSegs(snake.id, rawMaxSegs);

  // ── Head-visibility cull (web outer cull margin visualLen + 100) ──
  const cullMargin = visualLen + 100;
  const vw = env.width / zoom;
  const vh = env.height / zoom;
  const viewLeft = env.ct.offsetX / zoom;
  const viewTop = env.ct.offsetY / zoom;
  const viewRight = viewLeft + vw;
  const viewBottom = viewTop + vh;
  if (headWx < viewLeft - cullMargin || headWx > viewRight + cullMargin) return;
  if (headWy < viewTop - cullMargin || headWy > viewBottom + cullMargin) return;

  // Every snake keeps a readable on-screen thickness however far the camera
  // zooms out for a giant (owner: "small snakes should never look like a
  // dotted line"). Visual only — hitboxes are unchanged. (web :1322-1325)
  const segRadius = Math.max(snake.bodyRadius * zoom, MIN_SNAKE_SCREEN_R);

  // ── Interpolation offset (renderOff) ──
  const { offX: renderOffX, offY: renderOffY } = computeRenderOffset(snake, env, false);

  const headSX = w2sX(headWx, env.ct) + renderOffX;
  const headSY = w2sY(headWy, env.ct) + renderOffY;
  // Web viewport margins are in WORLD px (viewport.left - 40 …)
  const vl = viewLeft - 40;
  const vr = viewRight + 40;
  const vt = viewTop - 40;
  const vb = viewBottom + 40;

  const headVisible =
    headWx >= viewLeft - 40 &&
    headWx <= viewRight + 40 &&
    headWy >= viewTop - 40 &&
    headWy <= viewBottom + 40;

  // P8 LOD (web GameCanvas.tsx:589-592 / OnlineSnakeGame.tsx:1330): snakes
  // farther than 1500 world px from the camera center skip eyes / name /
  // shield / pointer. The old code drew them for every visible snake — far
  // bots showed floating eyes + names the web never rendered (A5-1).
  // Camera center in world coords — CORRECT inverse of computeCamTransform
  // (offsetX = camera.x*zoom − cw/2  ⇒  camWx = (cw/2 + offsetX)/zoom = camera.x).
  // The old (cw/2 − offsetX)/zoom = cw/zoom − camera.x drifted quadratically
  // with distance from the world origin: ~600px out it pushed every snake past
  // the 1500 LOD radius → eyes / names / shields silently vanished (offline
  // "snake has no eyes" bug report). Web LOD uses the camera center directly
  // (GameCanvas.tsx:587 / OnlineSnakeGame.tsx:1329), so heads near the camera
  // are never "far".
  const camWx = (env.width / 2 + env.ct.offsetX) / zoom;
  const camWy = (env.height / 2 + env.ct.offsetY) / zoom;
  const lodDx = headWx - camWx;
  const lodDy = headWy - camWy;
  const isFar = lodDx * lodDx + lodDy * lodDy > 1500 * 1500;

  // ── Walk ──
  // INVISIBLE-TAIL FIX (2026-12-02, root cause A): the old walk limit
  // (screenDiag/zoom + 500 world px) truncated the DRAWN body while the
  // server/collision hitbox walks the FULL visualLen — big snakes (ranked
  // bots 50K-100K score → 1528-1776px bodies) on phone screens left
  // 150-860px of real, lethal body UNDRAWN behind the visible tail tip
  // ("it died hitting nothing / tail was 400-800px away"). The walk is
  // already bounded by maxSegs (≈120-250 segments), so the limit saved
  // nothing and only broke the drawn==hitbox invariant. No limit from here
  // on.
  const walked = walkPathFixedStep(path, step, maxSegs, snake.angle);
  // ORGANIC NECK (Phase 1): elastic neck blend + coil cinch — render-only,
  // spacing-exact; see the module comment above walkPathFixedStep.
  applyOrganicNeck(walked, snake.id, step, _frameCounter);
  stampBodyWalkFrame(snake.id);

  const renderAngle = computeRenderAngle(snake, env.alpha);
  // ── HEAD FACING (PHASE-3, web parity): smooth per-frame angle interpolation.
  // computeRenderAngle now truly interpolates: the app engine saves the
  // PRE-tick angle (PHASE-3 engine fix) so offline heads glide between tick
  // angles; online adapters carry the snapshot-blended angle. The old
  // RIGID-HEAD path-chord probe updated only at tick rate — visible head-tilt
  // snapping while the body glided (the offline "shaking" report).
  // WEB REVERT (with the self-predictor retirement): the PHASE-1/4 self
  // head-lean echo is GONE — headFacing = pathFacing for self too. See the
  // SELF HEAD LEAN comment block above.
  const pathFacing = renderAngle;
  const headFacing = pathFacing;

  // Steering angle for eyes / pointer / direction arrow = RAW live input
  // (the arrow must point where you steer — web parity:
  // playerAdapter.targetAngle = inputState.targetAngle).
  const steerAngle =
    isSelf && env.selfInputAngle !== null && Number.isFinite(env.selfInputAngle)
      ? (env.selfInputAngle as number)
      : snake.targetAngle;

  // ── Screen-space walked points (reused buffer) ──
  const wc = walked.count;
  if (screenWalk.xs.length < wc) {
    screenWalk.xs = new Float64Array(wc + 128);
    screenWalk.sys = new Float64Array(wc + 128);
  }
  for (let i = 0; i < wc; i++) {
    screenWalk.xs[i] = w2sX(walked.xs[i] ?? 0, env.ct) + renderOffX;
    screenWalk.sys[i] = w2sY(walked.ys[i] ?? 0, env.ct) + renderOffY;
  }

  // ── 1. NEON SERPENTS (web :1367-1377 — resolves FIRST, before demo skins;
  //    ns-*/nsx-* ids dispatch through the ported Neon Serpents pipeline via
  //    the Skia NMGfxCtx — same Skia canvas, no second surface) ──
  // WEB-EXPORT GUARD: on the Expo-web export the renderer runs in software
  // (SwiftShader) — the sustained neon draw (60fps × sphere-sheet blits +
  // glow spines × ~300 snakes) starves the raster process and kills the
  // renderer tab within ~30s, regardless of which snake is gated. The SHOP
  // (static previews) proves the pipeline itself is correct and 1:1.
  // → Native devices (GPU Skia — the actual product): FULL neon parity,
  //   self + bots, exactly like the website.
  // → Web export (dev/test surface): every snake draws the classic gradient
  //   path with the skin's own colors (neon defs feed body/head colors into
  //   the registry), keeping matches stable everywhere.
  const neonSkin =
    Platform.OS === 'web' ? undefined : cachedNeonSkin(snake.skinId);
  if (neonSkin) {
    renderNeonSerpentSnake(
      env, snake, neonSkin, walked, screenWalk.xs, screenWalk.sys, wc,
      headSX, headSY, headVisible, segRadius, headFacing, steerAngle,
      isSelf, isFar, zoom, timeMs, vl, vr, vt, vb,
    );
    // Carried-chips pill is game UI, not skin art — the web online caller
    // draws it for every real player regardless of skin tech.
    drawChipsPill(env, snake, headSX, headSY, headVisible);
    return;
  }

  // ── DEMO SKIN: faithful demo pipeline take-over (web :1028-1060) ──
  if (demoSkin) {
    // BOOST GLOW for premium/demo skins — web :1039-1055 EXACT. Direct
    // cached-gradient paint per segment (SrcOver + pulse alpha). Sprite blits
    // replaced after the web CanvasKit render-target snapshot dropped its
    // alpha channel and the glow painted as a white box at the head.
    if (snake.boosting && wc > 0) {
      const boostColor = demoSkin.glow.color || snake.headColor || snake.color;
      const glowR = segRadius * 2.5;
      const pulse = 0.6 + 0.2 * Math.sin(timeMs * 0.008);
      const gpaint = boostGlowPaint(boostColor, segRadius, pulse);
      for (let i = wc - 1; i >= 0; i--) {
        const wx = walked.xs[i] ?? 0;
        const wy = walked.ys[i] ?? 0;
        if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
        env.canvas.save();
        env.canvas.translate(screenWalk.xs[i] ?? 0, screenWalk.sys[i] ?? 0);
        env.canvas.drawCircle(0, 0, glowR, gpaint);
        env.canvas.restore();
      }
    }
    // Demo body in world space via translate/scale (web drawDemoSnakeWorld)
    const ox = -env.ct.offsetX + renderOffX;
    const oy = -env.ct.offsetY + renderOffY;
    const MAX_DEMO_PTS = 420;
    const n = Math.min(wc + 1, MAX_DEMO_PTS);
    if (demoSegs.x.length < n) {
      demoSegs.x = new Float64Array(n + 128);
      demoSegs.y = new Float64Array(n + 128);
    }
    demoSegs.x[0] = headWx;
    demoSegs.y[0] = headWy;
    for (let i = 1; i < n; i++) {
      demoSegs.x[i] = walked.xs[i - 1] ?? 0;
      demoSegs.y[i] = walked.ys[i - 1] ?? 0;
    }
    const radii = demoRadiiArray(n, snake.bodyRadius);

    let fx = demoFxStates.get(snake.id);
    if (!fx) {
      fx = { parts: [], trailAcc: 0 };
      demoFxStates.set(snake.id, fx);
    }
    if ((_frameCounter & 127) === 0 && demoFxStates.size > 0) {
      for (const pid of demoFxStates.keys()) {
        if (!renderedDemoIds.has(pid)) demoFxStates.delete(pid);
      }
      renderedDemoIds.clear();
    }
    renderedDemoIds.add(snake.id);

    // B8: real frame dt (web demoFrameDt clamps [0.001, 0.05]) — threaded
    // from the render loops; falls back to 60fps cadence when absent.
    const rawDt = env.frameDtSec;
    const dt =
      rawDt !== undefined && Number.isFinite(rawDt)
        ? Math.max(0.001, Math.min(0.05, rawDt))
        : 0.016;

    env.canvas.save();
    env.canvas.translate(ox, oy);
    env.canvas.scale(zoom, zoom);
    // spawn trail at the tail (world coords)
    const tailIdx = n - 1;
    spawnDemoTrail(fx, demoSkin, dt, demoSegs.x[tailIdx] ?? 0, demoSegs.y[tailIdx] ?? 0, radii[radii.length - 1] ?? 2);
    updateDemoParts(fx, dt);
    drawDemoParts(env.canvas, fx);
    demoDrawGlow(env.canvas, demoSkin, demoSegs.x, demoSegs.y, n, snake.bodyRadius, timeSec, snake.boosting);
    demoDrawBody(env.canvas, demoSkin, demoSegs.x, demoSegs.y, radii, n, timeSec);
    demoDrawPattern(env.canvas, demoSkin, demoSegs.x, demoSegs.y, radii, n, timeSec);
    demoDrawHead(env.canvas, demoSkin, demoSegs.x, demoSegs.y, radii, timeSec);
    demoDrawExtra(env.canvas, demoSkin, demoSegs.x, demoSegs.y, radii, n, timeSec);
    env.canvas.restore();

    if (headVisible && !isFar) {
      const headDrawR = segRadius * 1.05;
      drawResponsiveEyesSkia(env.canvas, headSX, headSY, headFacing, steerAngle, headDrawR, snake.boosting, snake.id, timeMs, env.frameDtSec);
      if (isSelf) {
        drawDirectionPointerSkia(env.canvas, headSX, headSY, renderAngle, steerAngle, headDrawR, snake.boosting);
        // Direction arrow — settings toggle, self only (web :750 — drawn
        // right after the eyes in the demo take-over path).
        drawDirectionArrowSkia(env.canvas, headSX, headSY, headDrawR, steerAngle);
      }
      drawNameLabel(env.canvas, env, snake, headSX, headSY, headSY - segRadius * 2 * 1.05 - 8 * zoom, segRadius, isSelf);
    }
    // Carried-chips pill — the demo take-over replaces the body/head but the
    // web caller still draws the pill above ALL real players (OnlineSnakeGame
    // :1387-1421), so it is drawn here too before the early return.
    drawChipsPill(env, snake, headSX, headSY, headVisible);
    return;
  }

  // ── Custom Genetic-Lab segments (web fallback :1633-1695) ──
  let customSegments: Array<{ color: string; shape: string; glow: boolean; sizeScale?: number }> | null = null;
  if (isSelf) {
    const local = loadLocalCustomSkinState();
    if (
      local &&
      local.useCustomSkin &&
      local.currentSkin === snake.skinId &&
      Array.isArray(local.customSkinSegments) &&
      local.customSkinSegments.length > 0
    ) {
      customSegments = local.customSkinSegments;
    }
  }
  if (!customSegments) {
    const remote = getCustomSkinData(snake.id);
    if (remote && remote.segments.length > 0) customSegments = remote.segments;
  }

  // ── BOOST GLOW: per-segment soft glow (web :1062-1078 EXACT — cached
  // gradient paint, SrcOver + pulse alpha; no sprites)
  if (snake.boosting && wc > 0) {
    const glowR = segRadius * 2.5;
    const pulse = 0.6 + 0.2 * Math.sin(timeMs * 0.008);
    const gpaint = boostGlowPaint(snake.color, segRadius, pulse);
    for (let i = wc - 1; i >= 0; i--) {
      const wx = walked.xs[i] ?? 0;
      const wy = walked.ys[i] ?? 0;
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      env.canvas.save();
      env.canvas.translate(screenWalk.xs[i] ?? 0, screenWalk.sys[i] ?? 0);
      env.canvas.drawCircle(0, 0, glowR, gpaint);
      env.canvas.restore();
    }
  }

  // ── Body spine (web :1084-1105) — head-junction filled ──
  if (wc > 0) {
    const spineBuilder = Skia.PathBuilder.Make();
    spineBuilder.moveTo(headSX, headSY);
    for (let i = 0; i < wc; i++) {
      spineBuilder.lineTo(screenWalk.xs[i] ?? 0, screenWalk.sys[i] ?? 0);
    }
    env.canvas.drawPath(spineBuilder.build(), strokePaint(snake.color, segRadius * 1.6, 0.85, true));
  }

  // ── Additive cyan body circles — self only (web :1122-1140) ──
  if (snake.boosting && isSelf && wc > 0) {
    const pulse = 0.7 + 0.3 * Math.sin(timeMs / 80);
    const glowR = segRadius * (1.8 + pulse * 0.3);
    const paint = additiveFillPaint('#22d3ee', 0.18 * pulse);
    for (let i = wc - 1; i >= 0; i--) {
      const wx = walked.xs[i] ?? 0;
      const wy = walked.ys[i] ?? 0;
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      env.canvas.drawCircle(screenWalk.xs[i] ?? 0, screenWalk.sys[i] ?? 0, glowR, paint);
    }
  }

  // ── Epic/legendary animation state ──
  const animation = getAnimationForSkin(snake.skinId);
  const isEpic = snake.rarity === 'epic' || snake.rarity === 'legendary' || snake.rarity === 'mythic' || snake.rarity === 'divine';
  const hasEpicEffect = isEpic && animation !== 'none' && snake.boosting;

  // ── Legendary particles emit/update ──
  if (snake.rarity === 'legendary' && atlasSkin?.hasParticles) {
    emitLegendaryParticles(snake, timeMs);
    updateLegendaryParticles();
  }

  // ── Body segments (tail → head) ──
  if (customSegments) {
    // web :1667-1695 — shapes with taper and boost-glow
    let segs = customSegments;
    let patched0: { color: string; shape: string; glow: boolean; sizeScale?: number } | null = null;
    if (
      segs.length > 1 &&
      Math.abs((segs[0]?.sizeScale ?? 1) - (segs[1]?.sizeScale ?? 1)) > 0.05
    ) {
      let restUniform = true;
      const ref = segs[1]?.sizeScale ?? 1;
      for (let k = 2; k < segs.length; k++) {
        if (Math.abs((segs[k]?.sizeScale ?? 1) - ref) > 0.1) {
          restUniform = false;
          break;
        }
      }
      if (restUniform && segs[0]) {
        patched0 = { ...segs[0], sizeScale: ref };
      }
    }
    for (let i = wc - 1; i >= 0; i--) {
      const wx = walked.xs[i] ?? 0;
      const wy = walked.ys[i] ?? 0;
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const segIdx = i % segs.length;
      const seg = (i === 0 && patched0 ? patched0 : segs[segIdx])!;
      const taperedR = segRadius * (seg.sizeScale ?? 1);
      drawSegmentShapeSkia(
        env.canvas,
        screenWalk.xs[i] ?? 0,
        screenWalk.sys[i] ?? 0,
        taperedR,
        walked.angles[i] ?? 0,
        toSegShape(seg.shape),
        seg.color,
        seg.glow && snake.boosting,
      );
    }
  } else if (patternVis || presetVis) {
    const vis = (patternVis ?? presetVis) as PresetVisualProps;
    const pColors = vis.colors;
    const pGlow = vis.glow && snake.boosting;
    for (let i = wc - 1; i >= 0; i--) {
      const wx = walked.xs[i] ?? 0;
      const wy = walked.ys[i] ?? 0;
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const segColor = pColors[i % pColors.length] ?? snake.color;
      const segShape = resolveShapeStyle(vis.shape, i);
      const taperedR = segRadius * computeTaperRadius(i, wc, vis.taper);
      drawSegmentShapeSkia(
        env.canvas,
        screenWalk.xs[i] ?? 0,
        screenWalk.sys[i] ?? 0,
        taperedR,
        walked.angles[i] ?? 0,
        segShape,
        segColor,
        pGlow,
      );
    }
  } else {
    // ── Default atlas skins + plain server colors ──
    const pattern = atlasSkin?.pattern ?? 'solid';
    const bodyColor = snake.color;
    const headColor = snake.headColor;
    const accentColor = atlasSkin?.accentColor ?? lightenHex(bodyColor, 0.35);
    const bodyLen = 8; // web BODY_SEGMENT_COUNT (config.ts:357) — B6
    const drawSize = segRadius * 2;
    // B7: the web base fill differs per pattern (atlas.ts renderBodySprite):
    //   gradient → LINEAR bodyColor→headColor diagonal
    //   cyber    → flat darken(body, 0.6)
    //   lava     → flat darken(body, 0.5)
    //   others   → (native approximation) 3D radial gradient circle
    const isLinearBase = pattern === 'gradient';
    const isDarkBase = pattern === 'cyber' || pattern === 'lava';
    const useGradBase = !!atlasSkin && !isLinearBase && !isDarkBase;
    const atlasBasePaint = atlasSkin
      ? isLinearBase
        ? atlasGradientPaint(bodyColor, headColor, segRadius)
        : isDarkBase
          ? fillPaint(darkenHex(bodyColor, pattern === 'cyber' ? 0.6 : 0.5))
          : null
      : null;
    // web atlas border: darken 0.4 / max(0.8, r*0.13); web fallback border: darken 0.35 / r*0.15
    const rimPaint = atlasSkin
      ? strokePaint(darkenHex(bodyColor, 0.4), Math.max(0.8, segRadius * 0.13), 1)
      : strokePaint(darkenHex(bodyColor, 0.35), Math.max(0.8, segRadius * 0.15), 1);

    for (let i = wc - 1; i >= 0; i--) {
      const wx = walked.xs[i] ?? 0;
      const wy = walked.ys[i] ?? 0;
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = screenWalk.xs[i] ?? 0;
      const sy = screenWalk.sys[i] ?? 0;
      const segAngle = walked.angles[i] ?? 0;

      // Epic 'pulse' body scale (web atlas.ts:781-787 applyEpicEffect —
      // sprite stamped at ±8% while boosting). Native previously left this
      // a no-op so pulse skins never animated (A5-5).
      const segPulse =
        hasEpicEffect && animation === 'pulse' ? pulseScale('pulse', timeMs) : 1;
      const segR = segRadius * segPulse;

      if (hasEpicEffect && atlasSkin) {
        applyEpicSegmentEffect(env.canvas, animation, timeMs, sx, sy, drawSize, bodyColor, zoom);
      }

      if (useGradBase) {
        // canvas-scale reproduces the web's ±8% epic sprite-stretch exactly
        env.canvas.save();
        env.canvas.translate(sx, sy);
        if (segPulse !== 1) env.canvas.scale(segPulse, segPulse);
        env.canvas.drawCircle(0, 0, segRadius, gradCirclePaint(bodyColor, segRadius));
        env.canvas.restore();
      } else if (atlasBasePaint) {
        // the web gradient/dark base is baked into the sprite → it rotates
        // with the segment, so paint in rotated local space.
        env.canvas.save();
        env.canvas.translate(sx, sy);
        env.canvas.rotate((segAngle * 180) / Math.PI, 0, 0);
        env.canvas.drawCircle(0, 0, segR, atlasBasePaint);
        env.canvas.restore();
      } else {
        env.canvas.drawCircle(sx, sy, segR, fillPaint(bodyColor));
      }

      if (atlasSkin) {
        paintAtlasPatternOverlay(
          env.canvas,
          pattern,
          sx,
          sy,
          segR,
          segAngle,
          bodyColor,
          headColor,
          accentColor,
          i % bodyLen,
          timeMs,
        );
      }

      // darker rim — slither.io border (web :1175-1195 / :1818-1835)
      env.canvas.drawCircle(sx, sy, segR, rimPaint);
    }
  }

  // ── Head ──
  if (headVisible) {
    const uniformTaper = customSegments
      ? customSegments.every((s) => Math.abs((s.sizeScale ?? 1) - 1.0) < 0.01)
      : (patternVis ?? presetVis)?.taper === 'uniform';
    const visProps = patternVis ?? presetVis;
    // atlas: 1.15 - 0.1*log2(1+score/1000) clamped [1.0,1.15]; fallback: uniform?1.0:1.05
    const atlasHeadScale = Math.max(1.0, Math.min(1.15, 1.15 - 0.1 * Math.log2(1 + snake.score / 1000)));
    const headScale = atlasSkin ? atlasHeadScale : uniformTaper ? 1.0 : 1.05;
    const headDrawSize = segRadius * 2 * headScale;
    const headR = headDrawSize / 2;

    // effective head color (custom lab → segment[0], visProps → colors[0])
    let effectiveHeadColor = visProps
      ? (visProps.colors[0] ?? snake.headColor)
      : snake.headColor;
    if (customSegments) {
      const c0 = customHeadColor(customSegments);
      if (c0) effectiveHeadColor = c0;
    }

    // Boost head glow — self only (web :1203-1220 EXACT). Direct radial
    // gradient, additive ('lighter'): rgba(34,211,238) 0.5*pulse @0 →
    // 0.2*pulse @0.4 → 0 @1. The old sprite + Plus-blend white paint painted
    // a solid white box at the head on the web backend (snapshot alpha loss).
    if (snake.boosting && isSelf) {
      const pulse = 0.7 + 0.3 * Math.sin(timeMs / 80);
      const glowR = atlasSkin ? (headDrawSize / 2) * (2.5 + pulse * 0.5) : headR * (2.2 + pulse * 0.4);
      const shimmer = headGlowPaint(
        0,
        glowR,
        [
          { p: 0, c: '#22d3ee', a: 0.5 * pulse },
          { p: 0.4, c: '#22d3ee', a: 0.2 * pulse },
          { p: 1, c: '#22d3ee', a: 0 },
        ],
        true,
      );
      env.canvas.save();
      env.canvas.translate(headSX, headSY);
      env.canvas.drawCircle(0, 0, glowR, shimmer);
      env.canvas.restore();
    }

    // Legendary glow underlay — boosting only (web :1222-1238 EXACT: inner
    // headDrawSize/4, headColor → rgba(251,191,36,0.15) @0.5 → transparent
    // @1, globalAlpha = intensity, SrcOver)
    if (isEpic && snake.boosting && atlasSkin?.rarity === 'legendary') {
      const glowR = headDrawSize / 2 + LEGENDARY_GLOW_SIZE * zoom;
      const intensity = 0.25 + 0.15 * Math.sin(timeMs * 3);
      const underlay = headGlowPaint(
        headDrawSize / 4,
        glowR,
        [
          { p: 0, c: snake.headColor || '#fbbf24', a: 1 },
          { p: 0.5, c: '#fbbf24', a: 0.15 },
          { p: 1, c: '#fbbf24', a: 0 },
        ],
        false,
      );
      underlay.setAlphaf(Math.max(0, Math.min(1, intensity)));
      env.canvas.save();
      env.canvas.translate(headSX, headSY);
      env.canvas.drawCircle(0, 0, glowR, underlay);
      env.canvas.restore();
    }

    // Spawn shield (behind head sprite) — V3: REAL PLAYERS ONLY (owner:
    // "only real player has the shield, not bots") + visible for the whole
    // 6s (big bubble + countdown ring). Bots never draw a shield.
    if (!isFar && snake.isPlayer) {
      drawSpawnShieldSkia(env.canvas, headSX, headSY, segRadius * headScale, zoom, timeMs - snake.spawnTime, timeMs);
    }

    // Epic head effect (behind head sprite)
    if (isEpic && atlasSkin && snake.boosting && animation !== 'none') {
      applyEpicHeadEffect(env.canvas, animation, timeMs, headSX, headSY, headDrawSize * pulseScale(animation, timeMs), snake.headColor, zoom);
    }

    // Head sprite — web :1286-1296: the pulse scale comes from
    // applyEpicEffect ONLY while boosting (legendary gate). The old code
    // applied pulseScale unconditionally → Neon-Pink-style heads pulsed
    // constantly (A5-4).
    const hs = hasEpicEffect ? pulseScale(animation, timeMs) : 1;
    const drawR = headR * hs;
    if (atlasSkin) {
      // flat head + accent ring (web renderHeadSprite :142-167)
      env.canvas.drawCircle(headSX, headSY, drawR, fillPaint(snake.headColor));
      env.canvas.drawCircle(headSX, headSY, drawR, strokePaint(atlasSkin.accentColor, Math.max(1, drawR * 0.06), 1));
    } else if (visProps) {
      // canvas-scale(hs) reproduces the web's epic sprite-stretch exactly
      env.canvas.save();
      env.canvas.translate(headSX, headSY);
      if (hs !== 1) env.canvas.scale(hs, hs);
      env.canvas.drawCircle(0, 0, headR, gradCirclePaint(effectiveHeadColor, headR));
      env.canvas.restore();
    } else {
      env.canvas.drawCircle(headSX, headSY, drawR, fillPaint(effectiveHeadColor));
      env.canvas.drawCircle(
        headSX,
        headSY,
        drawR,
        strokePaint(darkenHex(snake.color, 0.35), Math.max(0.8, drawR * 0.12), 1),
      );
    }

    // Screen-space fixed-light shading (web :1301-1322) — atlas path
    if (atlasSkin) {
      env.canvas.save();
      env.canvas.translate(headSX, headSY);
      if (hs !== 1) env.canvas.scale(hs, hs);
      env.canvas.drawCircle(0, 0, headR, headShadePaint(headR));
      env.canvas.restore();
    }

    // Direction pointer — self only
    if (isSelf) {
      drawDirectionPointerSkia(env.canvas, headSX, headSY, renderAngle, steerAngle, drawR, snake.boosting);
    }

    // Direction arrow — settings toggle, self only, never for far LOD bots
    // (web :1205-1209 — drawn right after the head block, before cosmetics;
    // angle = raw steering input ?? targetAngle, i.e. steerAngle here).
    if (isSelf && !isFar) {
      drawDirectionArrowSkia(env.canvas, headSX, headSY, segRadius * 1.05, steerAngle);
    }

    // Responsive eyes — P8: skipped for far LOD bots (web :1904)
    if (!isFar) {
      drawResponsiveEyesSkia(env.canvas, headSX, headSY, headFacing, steerAngle, drawR, snake.boosting, snake.id, timeMs, env.frameDtSec);
    }

    // Head glow pulse when boosting (web :1344-1359 EXACT — direct radial
    // gradient, inner headDrawSize/3 → headDrawSize*2.2, lighten(headColor,0.5)
    // → transparent, globalAlpha 0.45+0.2·sin(t·0.01), SrcOver)
    if (snake.boosting && segRadius > 3) {
      const hGlowR = headDrawSize * 2.2;
      const glowAlpha = 0.45 + 0.2 * Math.sin(timeMs * 0.01);
      const pulseGlow = headGlowPaint(
        headDrawSize / 3,
        hGlowR,
        [
          { p: 0, c: lightenHex(snake.headColor || snake.color, 0.5), a: 1 },
          { p: 1, c: '#000000', a: 0 },
        ],
        false,
      );
      pulseGlow.setAlphaf(Math.max(0, Math.min(1, glowAlpha)));
      env.canvas.save();
      env.canvas.translate(headSX, headSY);
      env.canvas.drawCircle(0, 0, hGlowR, pulseGlow);
      env.canvas.restore();
    }

    // Name label — P8: skipped for far LOD (web :1920)
    if (!isFar) {
      drawNameLabel(env.canvas, env, snake, headSX, headSY, headSY - headDrawSize / 2 - 8 * zoom, segRadius, isSelf);
    }
  }

  // ── Legendary particles draw ──
  if (snake.rarity === 'legendary' && atlasSkin?.hasParticles) {
    drawLegendaryParticles(env.canvas, snake, env, renderOffX, renderOffY);
  }

  // ── Carried-chips pill (real players — web OnlineSnakeGame :1387-1421) ──
  drawChipsPill(env, snake, headSX, headSY, headVisible);
}

function drawChipsPill(env: SnakeRenderEnv, snake: RenderSnakeLike, headSX: number, headSY: number, headVisible: boolean): void {
  const cc = snake.carriedChips ?? 0;
  if (cc <= 0 || snake.isBot || !headVisible) return;
  const zoom = env.ct.zoom;
  const fontSize = Math.max(9, Math.min(13, Math.floor(11 * zoom)));
  // Web OnlineSnakeGame.tsx:1387-1421 draws the pill text BOLD monospace.
  const font = labelFont(env.labelBoldTypeface ?? env.labelTypeface, fontSize);
  const label = formatChips(cc);
  const tw = measureTextCached(font, label);
  const px = 4;
  const py = 2;
  const pillY = headSY - snake.bodyRadius * zoom - 12;
  const pillL = headSX - tw / 2 - px;
  const pillT = pillY - fontSize - py;
  const pillW = tw + px * 2;
  const pillH = fontSize + py * 2;
  env.canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(pillL, pillT, pillW, pillH), 4, 4), fillPaint('rgba(0,0,0,0.65)'));
  env.canvas.drawText(label, headSX - tw / 2, pillY, fillPaint('#fbbf24'), font);
}

// ─── Scratched shared buffers (zero-alloc hot loop) ─────────────────────────

const screenWalk = { xs: new Float64Array(64), sys: new Float64Array(64) };
const demoSegs = { x: new Float64Array(64), y: new Float64Array(64) };

function toSegShape(shape: string): SegShape {
  switch (shape) {
    case 'spike':
      return 'spike';
    case 'square':
      return 'square';
    case 'diamond':
      return 'diamond';
    case 'star':
      return 'star';
    case 'hexagon':
      return 'hexagon';
    case 'triangle':
      return 'triangle';
    case 'ring':
      return 'ring';
    default:
      return 'circle';
  }
}

/** Web getAnimationForSkin (:2212-2225). */
function getAnimationForSkin(skinId: string): string {
  const map: Record<string, string> = {
    'skin-neon-pink': 'pulse',
    'skin-arctic': 'flow',
    'skin-lava-core': 'lava',
    'skin-cyber-phantom': 'cyberpulse',
    'skin-gold': 'glow',
    'skin-crimson': 'glow',
    'skin-neonglow': 'pulse',
    'skin-rainbow': 'flow',
  };
  return map[skinId] ?? 'none';
}

/** Web formatChips (OnlineSnakeGame :101-111). */
function formatChips(chips: number): string {
  if (chips >= 1_000_000) {
    const m = chips / 1_000_000;
    return (m === Math.floor(m) ? m : m.toFixed(1)) + 'Mc';
  }
  if (chips >= 1_000) {
    const k = chips / 1_000;
    return (k === Math.floor(k) ? k : k.toFixed(1)) + 'kc';
  }
  return Math.floor(chips) + 'c';
}

/** Per-segment epic effect (web applyEpicEffect at body scale). */
function applyEpicSegmentEffect(
  canvas: SkCanvas,
  animation: string,
  timeMs: number,
  sx: number,
  sy: number,
  spriteSize: number,
  color: string,
  zoom: number,
): void {
  switch (animation) {
    case 'pulse': {
      // handled via rim/sprite scaling — approximate with a faint scale ring
      break;
    }
    case 'flow': {
      const shift = Math.sin(timeMs * 2) * 0.5 + 0.5;
      canvas.drawCircle(sx, sy, spriteSize / 2, additiveFillPaint(lightenHex(color, 0.4), 0.06 * shift));
      break;
    }
    case 'glow': {
      const intensity = 0.3 + 0.2 * Math.sin(timeMs * 3);
      const glowR = spriteSize / 2 + LEGENDARY_GLOW_SIZE * zoom;
      canvas.drawCircle(sx, sy, glowR, additiveFillPaint(color, intensity * 0.4));
      break;
    }
    case 'lava': {
      const cycle = (Math.sin(timeMs * 1.5) + 1) / 2;
      const lr = Math.round(180 + 75 * cycle);
      const lg = Math.round(40 + 80 * cycle);
      const lb = Math.round(20 * cycle);
      const hex = `#${lr.toString(16).padStart(2, '0')}${lg.toString(16).padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`;
      const sigma = (12 + cycle * 8) * 0.5;
      canvas.drawCircle(sx, sy, spriteSize / 2 + sigma, blurFillPaint(hex, sigma, 0.5));
      break;
    }
    case 'cyberpulse': {
      const flash = Math.sin(timeMs * 8) > 0.7 ? 0.4 : 0;
      if (flash > 0) {
        const s = spriteSize / 2 + LEGENDARY_GLOW_SIZE * zoom * 0.5;
        canvas.drawCircle(sx, sy, s, additiveFillPaint('#00ccff', flash));
      }
      break;
    }
  }
}
