// ============================================================================
// SkiaOfflineRenderer.ts — GPU renderer for the OFFLINE bot arena (native)
// ============================================================================
// Visual twin of the web's offline GameCanvas pipeline:
//   themed background (base + world-locked pattern) → food (fill + border) →
//   snakes (FULL web render-snake-atlas pipeline via snake-render-core:
//   spine, gradient segments, patterns/shapes, eyes, boost FX, spawn shields,
//   name labels; sorted biggest-BOTTOM/smallest-TOP, player always last) →
//   cyan→emerald extraction ring (web drawExtractRingGraphic spec) → killer
//   red-glow highlight (body-walk mirror) → minimap.
// The offline GameState comes from src/lib/offline/engine.ts (1:1 port of the
// web engine), so every field drawn here is the same value the web draws.

import { Skia, FontStyle, ClipOp } from '@shopify/react-native-skia';
import type { SkPicture, SkCanvas, SkPaint, SkFont, SkTypeface } from '@shopify/react-native-skia';
import { PixelRatio } from 'react-native';
import type { GameState, Camera, Snake } from '@/lib/offline/types';
import { computeCamTransform, w2sX, w2sY, type CamTransform } from '@/lib/offline/camera';
import { borderForFoodColor } from '@/lib/game/config';
// Body-aware snake culling needs the world-px spacing between path samples.
import { SEGMENT_SPACING } from '@/lib/offline/config';
import { getWebTypeface } from '@/game/skia-web-typefaces';
import {
  fillPaint,
  strokePaint,
  labelFont,
  measureTextCached,
} from '@/lib/game/snake-paints';
import {
  beginSnakeFrame,
  drawSnakeSkia,
  computeBodyWalkMirror,
  clearAllSnakeRenderState,
} from '@/lib/game/snake-render-core';
import type { SnakeRenderEnv, RenderSnakeLike } from '@/lib/game/snake-render-core';
import {
  resolveActiveBackgroundTheme,
  getBackgroundById,
  drawBackgroundBaseSkia,
  drawBackgroundPatternSkia,
  drawArenaBoundarySkia,
  resetBoundarySmoothing,
  CLASSIC_DARK,
} from '@/lib/game/background-themes';
import type { BackgroundTheme } from '@/lib/game/background-themes';
// PERF FOOD-CULL: spatial-hash visibility query (web GameCanvas parity — the
// render loop used to iterate the FULL 20K food array every frame).
import { queryVisibleFoods } from '@/lib/offline/engine';

// Reusable snake draw-order scratch (web GameCanvas _offlineOrderScratch
// parity — GameCanvas.tsx:34/:722): cleared per frame, never reallocated in
// the hot loop. Sorted ascending by za = isPlayer ? 1e12 : -score so the
// biggest snakes draw first (bottom), the smallest on top, and the player
// (za = 1e12) is ALWAYS last.
const _offlineDrawOrder: Snake[] = [];

export interface OfflineRenderExtras {
  /** monotonically increasing seconds for animations */
  animSeconds: number;
  /** minimap zoom LEVEL index (0=CLOSE, 1=WIDE, 2=FULL — web hud.ts parity;
   *  the radius is the level's fraction of mapHalf, animated with a 0.12 lerp) */
  minimapZoomLevel: number;
  /** safe-area insets for the minimap origin (web getSafeInsets parity) */
  minimapInsetX: number;
  minimapInsetY: number;
  /** animSeconds timestamp of the last zoom-level change (0 = no label) —
   *  drives the fading CLOSE/WIDE/FULL zoom label */
  minimapLabelTime: number;
  /** zoom label text shown while minimapLabelTime is fresh */
  minimapLabelText: string;
  /** the local player's extraction ring progress (0..1) */
  extractProgress: number;
  /** snake id of the killer (for the 5s red highlight) or null */
  killerSnakeId: string | null;
  /** ms since death (drives the highlight pulse) */
  deathElapsedMs: number;
  /** killer display name (drawn above the highlighted snake) */
  killerName: string;

  /** Classic drag-to-steer canvas feedback (web OnlineSnakeGame.tsx:1439-1473
   *  / GameCanvas.tsx:617-650): origin ring r14 @0.35, line to finger, finger
   *  dot r12 @0.8 (cyan #22d3ee while boosting + bold 10px 'BOOST' label). */
  steerViz?: { active: boolean; startX: number; startY: number; x: number; y: number; boosting: boolean };

  /** player skin override from auth (falls back to snake colors) */
  playerSkinId: string | null;
  /** B8: real frame delta in SECONDS (web demoFrameDt clamps [0.001, 0.05]) */
  frameDtSec?: number;
  // ── OPTIONAL inputs (safe defaults) ──
  /** equipped background theme id (falls back to the persisted player profile
   *  'va_player_cache' → currentBackground, then classic dark). */
  backgroundThemeId?: string;
  /** device pixel ratio (web renderDpr) */
  dpr?: number;
  /** snapshot/tick interpolation alpha for the killer-hint mirror; default 1 */
  playerAlpha?: number;
}

export interface RenderFonts {
  label: SkFont;
  big: SkFont;
  /** 9px mono — minimap 'Rank X / N' pill (web hud.ts) */
  rank: SkFont;
  /** 11px mono bold — carried-chips value / extract % / BOOST label (web bold monospace) */
  labelBold: SkFont;
  /** 10px mono bold — minimap zoom label (CLOSE/WIDE/FULL) */
  zoomLabel: SkFont;
  /** 7px mono bold — minimap zoom button level number */
  zoomNum: SkFont;
  /** mono typeface for chips pills / minimap (core label cache) */
  labelTypeface?: SkTypeface;
  /** mono BOLD typeface (web draws carried-chips pill text bold). */
  boldTypeface?: SkTypeface;
  /** B5: sans-serif typeface for SNAKE NAME LABELS (web parity) */
  nameTypeface?: SkTypeface;
}

const MONO_FAMILY = 'monospace';
const SANS_FAMILY = 'sans-serif';

export function loadRendererFonts(scale = 1): RenderFonts {
  // WEB FIX: CanvasKit system FontMgr is empty (see skia-web-typefaces.ts) —
  // prefer typefaces built from the loaded Geist TTF bytes.
  let typeface: SkTypeface | undefined;
  let boldTypeface: SkTypeface | undefined;
  let sansTypeface: SkTypeface | undefined;
  try {
    typeface =
      getWebTypeface('mono') ??
      Skia.FontMgr.System().matchFamilyStyle(MONO_FAMILY, FontStyle.Normal) ?? undefined;
    boldTypeface =
      getWebTypeface('monoBold') ??
      Skia.FontMgr.System().matchFamilyStyle(MONO_FAMILY, FontStyle.Bold) ?? undefined;
    // B5: snake name labels use generic sans-serif on the web.
    sansTypeface =
      getWebTypeface('sans') ??
      Skia.FontMgr.System().matchFamilyStyle(SANS_FAMILY, FontStyle.Normal) ?? undefined;
  } catch {
    typeface = undefined;
    boldTypeface = undefined;
    sansTypeface = undefined;
  }
  const bold = boldTypeface ?? typeface;
  return {
    label: Skia.Font(typeface, Math.round(11 * scale)),
    big: Skia.Font(typeface, Math.round(16 * scale)),
    rank: Skia.Font(typeface, Math.round(9 * scale)),
    labelBold: Skia.Font(bold, Math.round(11 * scale)),
    zoomLabel: Skia.Font(bold, Math.round(10 * scale)),
    zoomNum: Skia.Font(bold, Math.round(7 * scale)),
    labelTypeface: typeface,
    boldTypeface,
    nameTypeface: sansTypeface,
  };
}

export class SkiaOfflineRenderer {
  private recorder = Skia.PictureRecorder();
  /** Last frame's fonts (the BOOST label needs the bold face). */
  private fonts: RenderFonts | null = null;
  // PHASE-2 GC FIX: persistent flat food buckets (see buildFrame).
  private _foodBuckets = new Map<string, number[]>();
  // PHASE-2 MINIMAP THROTTLE: the minimap dots + rank pill iterate ALL ~500
  // snakes every frame; recompute their caches every 4th frame and reuse the
  // cached screen-space positions on the frames between.
  private _frameNo = 0;
  private _miniCacheFrame = -1;
  private _miniXs = new Float64Array(600);
  private _miniYs = new Float64Array(600);
  private _miniDanger = new Uint8Array(600);
  private _miniCount = 0;
  private _miniRank = 1;
  private _miniTotal = 1;

  /** Reset per-match render state (new game). */
  resetRenderState(): void {
    clearAllSnakeRenderState();
    resetBoundarySmoothing();
    // PHASE-2: invalidate the throttled minimap caches.
    this._miniCacheFrame = -1;
    this._miniCount = 0;
  }

  buildFrame(
    state: GameState,
    camera: Camera,
    width: number,
    height: number,
    extras: OfflineRenderExtras,
    fonts: RenderFonts,
  ): SkPicture {
    this.fonts = fonts;
    this._frameNo++;
    const canvas: SkCanvas = this.recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
    const ct: CamTransform = computeCamTransform(camera, width, height);
    const dpr = extras.dpr ?? PixelRatio.get();
    const timeMs = extras.animSeconds * 1000;

    beginSnakeFrame();

    // ── Background theme (equipped → persisted profile → classic dark) ────
    const theme: BackgroundTheme = extras.backgroundThemeId
      ? getBackgroundById(extras.backgroundThemeId) ?? CLASSIC_DARK
      : resolveActiveBackgroundTheme();
    drawBackgroundBaseSkia(canvas, theme, width, height);
    drawBackgroundPatternSkia(canvas, theme, camera, width, height, dpr);

    // ── Arena boundary (web hud.ts:537-589 — 3 theme-tinted strokes) ───────
    drawArenaBoundarySkia(canvas, camera, width, height, state.boundaryRadius, theme);

    // ── Food (color-bucketed batch + border stroke on EVERY orb — web
    //    renderer.ts drawFood, borderWidth max(0.5, 0.6*zoom/dpr)); spatial-
    //    hash visibility query (web G2 parity) ──────────────────────────────
    const viewRadius = Math.hypot(width, height) / (2 * camera.zoom) + 120;
    const visibleFoods = queryVisibleFoods(camera.x, camera.y, viewRadius);
    const borderWidth = Math.max(0.5, Math.round(((0.6 * ct.zoom) / dpr) * 20) / 20);
    // PHASE-2 GC FIX: persistent flat buckets — the old code allocated a fresh
    // Map + one [sx,sy,r] TUPLE per visible orb per frame (thousands of
    // short-lived arrays/sec at min zoom → Hermes nursery GC pauses). The
    // persistent number[] triples are cleared (length=0) and reused; unused
    // color entries are pruned.
    const buckets = this._foodBuckets;
    for (const arr of buckets.values()) arr.length = 0;
    for (let i = 0; i < visibleFoods.length; i++) {
      const f = visibleFoods[i];
      const sx = w2sX(f.x, ct);
      const sy = w2sY(f.y, ct);
      // B9: web radius math — r = radius*zoom, CULL r<0.5, snap r<4 →
      // round(r*2)/2. No 1.5px floor.
      let r = f.radius * ct.zoom;
      if (r < 0.5) continue;
      if (r < 4) r = Math.round(r * 2) / 2;
      if (sx < -8 || sy < -8 || sx > width + 8 || sy > height + 8) continue;
      let arr = buckets.get(f.color);
      if (!arr) {
        arr = [];
        buckets.set(f.color, arr);
      }
      arr.push(sx, sy, r);
    }
    if (buckets.size > 32) {
      // extreme palette growth guard — keep the 32 most recently used
      let excess = buckets.size - 32;
      for (const k of buckets.keys()) {
        if (excess-- <= 0) break;
        buckets.delete(k);
      }
    }
    for (const [color, arr] of buckets) {
      if (arr.length === 0) continue;
      const paint = fillPaint(color);
      const border = strokePaint(borderForFoodColor(color), borderWidth);
      for (let j = 0; j < arr.length; j += 3) {
        canvas.drawCircle(arr[j], arr[j + 1], arr[j + 2], paint);
        canvas.drawCircle(arr[j], arr[j + 1], arr[j + 2], border);
      }
    }

    // ── Snakes (web GameCanvas.tsx:733-741 draw order — biggest drawn FIRST
    //    (bottom), smaller ones on top, player ALWAYS last; owner fix for
    //    "the snake under another snake is always hidden") ──────────────────
    // PERF SNAKE-CULL (web GameCanvas parity): bots are culled with a
    // body-aware margin so long snakes don't pop in/out at the viewport edge.
    const player = state.player;
    const baseMargin = 500;
    const vpLeft = camera.x - width / (2 * camera.zoom);
    const vpRight = camera.x + width / (2 * camera.zoom);
    const vpTop = camera.y - height / (2 * camera.zoom);
    const vpBottom = camera.y + height / (2 * camera.zoom);
    const env: SnakeRenderEnv = {
      canvas,
      ct,
      width,
      height,
      dpr,
      timeMs,
      alpha: extras.playerAlpha ?? 1,
      labelTypeface: fonts.labelTypeface,
      labelBoldTypeface: fonts.boldTypeface,
      nameTypeface: fonts.nameTypeface,
      selfSnakeId: null, // offline: isPlayer flag is the self marker (web parity)
      selfInputAngle: null, // offline heads steer at 60Hz — no echo needed
      frameDtSec: extras.frameDtSec,
    };
    // Collect the culled snakes into the reusable module scratch (zero
    // hot-loop allocation — web _offlineOrderScratch parity), sort ascending
    // by za = isPlayer ? 1e12 : -score (player lands last at 1e12), draw in
    // order. The player is part of the same pass — no separate self draw.
    _offlineDrawOrder.length = 0;
    for (const s of state.snakes.values()) {
      if (!s.alive) continue;
      if (s !== player) {
        const margin = s.cachedBodyLength * SEGMENT_SPACING + baseMargin;
        if (
          s.path.headX < vpLeft - margin || s.path.headX > vpRight + margin ||
          s.path.headY < vpTop - margin || s.path.headY > vpBottom + margin
        ) {
          continue;
        }
      }
      _offlineDrawOrder.push(s);
    }
    _offlineDrawOrder.sort((a, b) => {
      const za = a.isPlayer ? 1e12 : -a.score;
      const zb = b.isPlayer ? 1e12 : -b.score;
      return za - zb;
    });
    for (let i = 0; i < _offlineDrawOrder.length; i++) {
      // Offline self: the engine's snake carries the local skin id; the core
      // resolves custom-lab segments + preset visuals exactly like the web.
      drawSnakeSkia(_offlineDrawOrder[i] as unknown as RenderSnakeLike, env);
    }

    // NOTE: state.stars is deliberately NOT drawn in-world — the web offline
    // GameCanvas renders no star chips (verified: no star references in
    // GameCanvas/render-snake-atlas). Stars live only in the engine's
    // collection logic, identical on both sides.

    // ── Killer red-glow highlight (5s after death — web :1476-1536 parity,
    //    halo pixel-glued to the visible body via the walk mirror) ──────────
    if (extras.killerSnakeId && extras.deathElapsedMs < 5000) {
      const killer = state.snakes.get(extras.killerSnakeId);
      if (killer && killer.alive) {
        const elapsed = extras.deathElapsedMs;
        const mirror = computeBodyWalkMirror(killer as unknown as RenderSnakeLike, env);
        if (mirror && mirror.count >= 2) {
          const pulse = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 0.005));
          const glowR = (killer.bodyRadius + 6) * ct.zoom;
          const dotStep = Math.max(1, Math.floor(8 / (killer.bodyRadius * 2 + 1)));
          const spine = Skia.PathBuilder.Make();
          spine.moveTo(mirror.xs[0] ?? 0, mirror.ys[0] ?? 0);
          for (let k = 1; k < mirror.count; k++) {
            spine.lineTo(mirror.xs[k] ?? 0, mirror.ys[k] ?? 0);
          }
          const spinePath = spine.build();
          // Outer wider stroke for soft glow (zero shadowBlur cost)
          canvas.drawPath(spinePath, strokePaint('rgba(239, 68, 68, 0.4)', 7, pulse, true));
          // Inner crisp red stroke
          canvas.drawPath(spinePath, strokePaint('#ef4444', 3, pulse, true));
          // Red glow circles along body (same mirrored walk)
          const glowPaint = fillPaint('rgba(239, 68, 68, 0.35)', pulse);
          for (let k = 0; k < mirror.count; k += dotStep) {
            canvas.drawCircle(mirror.xs[k] ?? 0, mirror.ys[k] ?? 0, glowR, glowPaint);
          }
          // Killer name above head
          const nameAlpha = Math.min(1, elapsed / 300);
          const font = labelFont(fonts.labelTypeface, 14);
          canvas.drawText(
            extras.killerName,
            mirror.headSX - measureTextCached(font, extras.killerName) / 2,
            mirror.headSY - glowR - 8,
            fillPaint('#ef4444', nameAlpha),
            font,
          );
        }
      }
    }

    // ── Own extraction ring — Skia port of the NEW web drawExtractRingGraphic
    //    spec (src/lib/offline/extraction.ts NATIVE NOTE names this function
    //    as the porting target; replaces the old white→green ring). ──────────
    if (extras.extractProgress > 0 && player && player.alive) {
      // Web drawExtractRing (:242-258) — pin the ring to the VISIBLE
      // (alpha-interpolated + extrapolated) head, not the raw tick head, so
      // it never wobbles against the rendered body.
      const prevX = Number.isFinite(player.prevHeadX) ? player.prevHeadX : player.path.headX;
      const prevY = Number.isFinite(player.prevHeadY) ? player.prevHeadY : player.path.headY;
      const hx = w2sX(prevX + (player.path.headX - prevX) * env.alpha + (player.extrapX || 0), ct);
      const hy = w2sY(prevY + (player.path.headY - prevY) * env.alpha + (player.extrapY || 0), ct);
      this.drawExtractRingGraphic(
        canvas, fonts, hx, hy, player.bodyRadius, ct.zoom, extras.extractProgress, true,
      );
    }

    // ── Classic drag-to-steer feedback (web GameCanvas.tsx:617-650) ────────
    this.drawSteerViz(canvas, extras);

    // ── Minimap (top-left frosted panel — web hud.ts parity) ───────────────
    this.drawMinimap(canvas, state, extras, fonts);

    return this.recorder.finishRecordingAsPicture();
  }

  // ─── Extraction ring (web lib/snake/extraction.ts drawExtractRingGraphic) ──
  // 1:1 Skia port of the canvas reference implementation — every metric below
  // is web-exact (the extraction.ts NATIVE NOTE lists exactly these: ring
  // radius/width ramp, cyan→emerald arc mix, typography scale).

  private drawExtractRingGraphic(
    canvas: SkCanvas,
    fonts: RenderFonts,
    sx: number,
    sy: number,
    bodyRadius: number,
    zoom: number,
    progress: number,
    isSelf: boolean,
  ): void {
    const safeR = Number.isFinite(bodyRadius) && bodyRadius > 0 ? bodyRadius : 9;
    const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    const headScrR = Math.max(10, safeR * safeZoom);
    const ringRadius = Math.max(28, headScrR * 1.65 + 14);
    const ringWidth = Math.max(6, Math.min(18, headScrR * 0.42 + 4));
    const p = Math.max(0, Math.min(1, progress));

    // Heavy dark outer backing track for crisp contrast on dark/light backgrounds
    canvas.drawCircle(sx, sy, ringRadius, strokePaint('rgba(0, 0, 0, 0.72)', ringWidth + 4));
    // Subtle base ring
    canvas.drawCircle(sx, sy, ringRadius, strokePaint('rgba(255, 255, 255, 0.28)', ringWidth));

    // Progress arc: bright cyan-white → vibrant neon emerald as extraction
    // completes (web rgb mix, 12 o'clock start). Round cap; the canvas
    // shadowBlur glow is mirrored as one wider low-alpha stroke under the
    // crisp arc (the same zero-blur-filter idiom as the killer glow above).
    const r = Math.round(180 * (1 - p) + 34 * p);
    const g = Math.round(255 * (1 - p) + 235 * p);
    const b = Math.round(255 * (1 - p) + 110 * p);
    const arcColor = `rgb(${r}, ${g}, ${b})`;
    const arc = Skia.PathBuilder.Make()
      .addArc(Skia.XYWHRect(sx - ringRadius, sy - ringRadius, ringRadius * 2, ringRadius * 2), -90, 360 * p)
      .build();
    canvas.drawPath(arc, strokePaint(arcColor, ringWidth + Math.max(8, ringWidth * 1.4), 0.28, true));
    canvas.drawPath(arc, strokePaint(arcColor, ringWidth, 1, true));

    // Big bold readable percentage number above the ring (never shrinks into
    // oblivion): clamp(16 + headScrR*0.55, 20, 36)px, weight 900 (native: the
    // bold mono face), heavy dark outline, white for self / emerald for other
    // extractors ('EXTRACTING n%' — the offline screen only draws self, the
    // other-extractor branch mirrors the web for future reuse).
    const pct = Math.min(100, Math.max(0, Math.floor(p * 100)));
    const fontPx = Math.round(Math.max(20, Math.min(36, 16 + headScrR * 0.55)));
    const label = isSelf ? `${pct}%` : `EXTRACTING ${pct}%`;
    const textMidY = sy - ringRadius - ringWidth * 0.5 - Math.max(12, fontPx * 0.65);
    const font = labelFont(fonts.boldTypeface ?? fonts.labelTypeface, fontPx);
    drawCenteredTextMiddle(
      canvas, font, label, sx, textMidY,
      strokePaint('rgba(0, 0, 0, 0.92)', Math.max(4, Math.round(fontPx * 0.24))),
    );
    drawCenteredTextMiddle(canvas, font, label, sx, textMidY, fillPaint(isSelf ? '#ffffff' : '#4ade80'));
  }

  // ─── Classic drag steering viz (web GameCanvas.tsx:617-650 port) ───────────

  private drawSteerViz(canvas: SkCanvas, extras: OfflineRenderExtras): void {
    const v = extras.steerViz;
    if (!v || !v.active) return;
    const boosting = v.boosting;
    const labelBold = this.fonts?.labelBold;
    // Origin ring r=14 @ alpha 0.35
    canvas.drawCircle(v.startX, v.startY, 14, strokePaint('#ffffff', 1, 0.35));
    // Line origin → finger (cyan while boosting)
    const line = Skia.PathBuilder.Make()
      .moveTo(v.startX, v.startY)
      .lineTo(v.x, v.y)
      .build();
    canvas.drawPath(line, strokePaint(boosting ? '#22d3ee' : '#ffffff', 2, 0.8));
    // Finger dot r=12 @ 0.8 (cyan while boosting)
    canvas.drawCircle(v.x, v.y, 12, fillPaint(boosting ? '#22d3ee' : '#ffffff', 0.8));
    // 'BOOST' bold 10px mono above the knob while boosting
    if (boosting && labelBold) {
      const label = 'BOOST';
      const tw = labelBold.measureText(label).width;
      canvas.drawText(label, v.x - tw / 2, v.y - 18, fillPaint('#22d3ee'), labelBold);
    }
  }

  // ─── Minimap (web hud.ts 1:1 port) ─────────────────────────────────────────

  /** Animated zoom radius (fraction of mapHalf) — instance state so the 0.12
   *  lerp advances every frame (web keeps it module-level). */
  private minimapCurrentRadius = MINIMAP_ZOOM_RADII[0];

  private drawMinimap(
    canvas: SkCanvas,
    state: GameState,
    extras: OfflineRenderExtras,
    fonts: RenderFonts,
  ): void {
    const player = state.player;
    const mapHalf = state.arenaConfig.mapHalf;
    const boundaryR = state.boundaryRadius;
    const size = MINIMAP_SIZE;
    const mx = MINIMAP_PAD + extras.minimapInsetX;
    const my = MINIMAP_PAD + extras.minimapInsetY;

    // ── Smooth zoom animation (0.12 lerp per frame, snap when close) ──
    const targetRadius = MINIMAP_ZOOM_RADII[extras.minimapZoomLevel];
    this.minimapCurrentRadius += (targetRadius - this.minimapCurrentRadius) * MINIMAP_ZOOM_LERP;
    if (Math.abs(this.minimapCurrentRadius - targetRadius) < 0.002) {
      this.minimapCurrentRadius = targetRadius;
    }

    const isPlayerCentered = extras.minimapZoomLevel === 0; // CLOSE centers on player
    // FULL: the whole arena fitted in the panel (owner 2026-12-04 round 3:
    // "full map selection does not fit properly in minimap box") — zoom 1.0
    // and the view center PINNED to the map origin so the boundary circle is
    // centered and never clipped by the panel.
    const isFullMap = extras.minimapZoomLevel === 2;
    const visibleWorldRadius = mapHalf * this.minimapCurrentRadius;
    // Consistent 6px padding so the boundary circle fits the panel exactly at FULL
    const scale = (size / 2 - MINIMAP_PADDING) / visibleWorldRadius;

    // Center of the minimap view in world coordinates.
    // FULL pins to the map origin. CLOSE centers on the player. WIDE centers
    // on the map but the view center is CLAMPED toward the player (keeps the
    // player dot inside the panel at the arena rim; stays at the map origin
    // whenever the player is comfortably inside the view).
    let viewCenterX = 0;
    let viewCenterY = 0;
    if (isFullMap) {
      viewCenterX = 0;
      viewCenterY = 0;
    } else if (isPlayerCentered && player && player.alive) {
      viewCenterX = player.path.headX;
      viewCenterY = player.path.headY;
    } else if (player && player.alive) {
      const m = visibleWorldRadius * 0.2;
      const loX = player.path.headX - visibleWorldRadius + m;
      const hiX = player.path.headX + visibleWorldRadius - m;
      viewCenterX = Math.max(loX, Math.min(0, hiX));
      const loY = player.path.headY - visibleWorldRadius + m;
      const hiY = player.path.headY + visibleWorldRadius - m;
      viewCenterY = Math.max(loY, Math.min(0, hiY));
    }

    const cx = mx + size / 2;
    const cy = my + size / 2;
    const toMiniX = (wx: number) => cx + (wx - viewCenterX) * scale;
    const toMiniY = (wy: number) => cy + (wy - viewCenterY) * scale;

    const panelRRect = Skia.RRectXY(Skia.XYWHRect(mx, my, size, size), 6, 6);

    // ── Glow border when zoomed in (not full map) ──
    const zoomGlow = this.minimapCurrentRadius < 0.95 ? (1 - this.minimapCurrentRadius) * 0.5 : 0;
    if (zoomGlow > 0) {
      canvas.drawRRect(
        Skia.RRectXY(Skia.XYWHRect(mx - 1, my - 1, size + 2, size + 2), 7, 7),
        strokePaint(`rgba(59, 130, 246, ${zoomGlow.toFixed(2)})`, 2),
      );
    }

    // ── Soft light frosted glass background ──
    canvas.drawRRect(panelRRect, fillPaint('rgba(160, 175, 195, 0.45)'));

    // Clip to minimap area
    canvas.save();
    canvas.clipRRect(panelRRect, ClipOp.Intersect, true);

    // ── Boundary circle (always vivid high-contrast danger red) ──
    const shrinkPct = 1 - boundaryR / mapHalf;
    const bAlpha = Math.min(0.75 + shrinkPct * 0.25, 1.0);
    canvas.drawCircle(
      toMiniX(0), toMiniY(0), boundaryR * scale,
      strokePaint(`rgba(239, 68, 68, ${(bAlpha * 0.45).toFixed(2)})`, 4),
    );
    canvas.drawCircle(
      toMiniX(0), toMiniY(0), boundaryR * scale,
      strokePaint(`rgba(239, 68, 68, ${bAlpha.toFixed(2)})`, 2),
    );

    // ── Dead player (web hud.ts:340-348 shared dead branch): restore clip,
    // draw the border, and RETURN — panel + boundary only. ──
    if (!player || !player.alive || player.path.length === 0) {
      canvas.restore();
      canvas.drawRRect(panelRRect, strokePaint('rgba(71, 85, 105, 0.35)', 1));
      return;
    }

    if (player && player.alive && player.path.length > 0) {
      const playerX = player.path.headX;
      const playerY = player.path.headY;
      const playerScore = player.score;

      // ── Bots: slate dots; danger-red halo+dot when bigger & within 2000px ──
      // PHASE-2 MINIMAP THROTTLE: the 500-snake scan (head projection + danger
      // math) runs every 4th frame; between refreshes the cached screen-space
      // dots are replayed. Dots move ≤ a few px per frame — visually identical,
      // 75% of the JS cost removed from every frame.
      const refresh = this._frameNo - this._miniCacheFrame >= 4;
      if (refresh) {
        this._miniCacheFrame = this._frameNo;
        let count = 0;
        let rank = 1;
        const cap = this._miniXs.length;
        for (const snake of state.snakes.values()) {
          if (!snake.alive) continue;
          if (snake !== player && snake.score > playerScore) rank++;
          if (snake.isPlayer || snake.path.length === 0) continue;
          const miniSx = toMiniX(snake.path.headX);
          const miniSy = toMiniY(snake.path.headY);
          // Skip if outside minimap bounds (player-centered zooming)
          if (miniSx < mx - 5 || miniSx > mx + size + 5 || miniSy < my - 5 || miniSy > my + size + 5) continue;
          const dx = snake.path.headX - playerX;
          const dy = snake.path.headY - playerY;
          const isDanger = snake.score > playerScore && dx * dx + dy * dy < MINIMAP_DANGER_RANGE_SQ;
          if (count < cap) {
            this._miniXs[count] = miniSx;
            this._miniYs[count] = miniSy;
            this._miniDanger[count] = isDanger ? 1 : 0;
            count++;
          }
        }
        this._miniCount = count;
        this._miniRank = rank;
        this._miniTotal = state.snakes.size;
      }
      const slateDot = fillPaint('rgba(15, 23, 42, 0.85)');
      const dangerHalo = fillPaint('rgba(239, 68, 68, 0.35)');
      const dangerDot = fillPaint('#dc2626');
      for (let i = 0; i < this._miniCount; i++) {
        const miniSx = this._miniXs[i];
        const miniSy = this._miniYs[i];
        const isDanger = this._miniDanger[i] === 1;
        if (isDanger) canvas.drawCircle(miniSx, miniSy, 3.5, dangerHalo);
        canvas.drawRect(Skia.XYWHRect(miniSx - 1, miniSy - 1, 2, 2), isDanger ? dangerDot : slateDot);
      }

      // ── Player dot (vivid emerald green, larger) + direction line ──
      const px = toMiniX(playerX);
      const py = toMiniY(playerY);
      canvas.drawCircle(px, py, 5.5, fillPaint('rgba(22, 163, 74, 0.28)'));
      canvas.drawCircle(px, py, 2.8, fillPaint('#16a34a'));
      const dirLen = 7;
      canvas.drawLine(
        px, py,
        px + Math.cos(player.angle) * dirLen, py + Math.sin(player.angle) * dirLen,
        strokePaint('rgba(22, 163, 74, 0.85)', 1.5),
      );
    }

    // ── Zoom button (bottom-right corner of the panel; 18px visual) ──
    const btnSize = 18;
    const btnX = mx + size - btnSize - 3;
    const btnY = my + size - btnSize - 3;
    canvas.drawCircle(btnX + btnSize / 2, btnY + btnSize / 2, btnSize / 2, fillPaint('rgba(215, 225, 238, 0.85)'));
    canvas.drawCircle(btnX + btnSize / 2, btnY + btnSize / 2, btnSize / 2, strokePaint('rgba(51, 65, 85, 0.35)', 1));
    // Magnifying glass icon
    const icCx = btnX + btnSize / 2 - 1;
    const icCy = btnY + btnSize / 2 - 1;
    canvas.drawCircle(icCx, icCy, 4, strokePaint('rgba(15, 23, 42, 0.85)', 1.5));
    canvas.drawLine(icCx + 2.8, icCy + 2.8, icCx + 6, icCy + 6, strokePaint('rgba(15, 23, 42, 0.85)', 1.5));
    // Zoom level number
    canvas.drawText(
      String(extras.minimapZoomLevel + 1),
      btnX + btnSize - 3 - fonts.zoomNum.measureText(String(extras.minimapZoomLevel + 1)).width,
      btnY + btnSize - 2,
      fillPaint('#0f172a'),
      fonts.zoomNum,
    );

    canvas.restore();

    // ── 'Rank X / N' pill below the panel (offline: state.snakes counts) ──
    if (player) {
      // PHASE-2 MINIMAP THROTTLE: reuse the cached rank/total (recomputed in
      // the 4th-frame dot scan above — no second full 500-snake iteration).
      const rank = this._miniRank;
      const rankY = my + size + 6;
      canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(mx, rankY, size, 24), 6, 6), fillPaint('rgba(0, 0, 0, 0.4)'));
      drawCenteredTextMiddle(canvas, fonts.rank, `Rank ${rank} / ${this._miniTotal}`, mx + size / 2, rankY + 12, fillPaint('#94a3b8'));
    }

    // ── Zoom label (fades out over 1.5s) ──
    if (extras.minimapLabelTime > 0) {
      const elapsedS = extras.animSeconds - extras.minimapLabelTime;
      if (elapsedS >= 0 && elapsedS < MINIMAP_LABEL_FADE_S) {
        const alpha = 1 - elapsedS / MINIMAP_LABEL_FADE_S;
        const labelW = fonts.zoomLabel.measureText(extras.minimapLabelText).width + 16;
        const labelX = mx + (size - labelW) / 2;
        const labelY = my + size / 2 - 8;
        const labelRect = Skia.RRectXY(Skia.XYWHRect(labelX, labelY, labelW, 20), 4, 4);
        canvas.drawRRect(labelRect, fillPaint('rgba(215, 225, 238, 0.95)', alpha));
        canvas.drawRRect(labelRect, strokePaint('rgba(51, 65, 85, 0.25)', 1, alpha));
        drawCenteredTextMiddle(canvas, fonts.zoomLabel, extras.minimapLabelText, mx + size / 2, labelY + 10, fillPaint('#0f172a', alpha));
      }
    }

    // Border (outside clip)
    canvas.drawRRect(panelRRect, strokePaint('rgba(71, 85, 105, 0.35)', 1));
  }
}

// ─── Minimap (web hud.ts 1:1 port) ──────────────────────────────────────────
// Fixed 120px frosted panel at the safe-area-adjusted top-left. Three zoom
// levels (CLOSE/WIDE/FULL = world-radius fractions [0.25, 0.5, 1.0]) animated
// with a 0.12 lerp; CLOSE centers on the player. Bigger snakes within 2000px
// get danger-red dots; the player dot carries a heading direction line; a
// 'Rank X / N' pill sits below the panel; the zoom button (bottom-right,
// 18px visual / 44px hit area in the HUD overlay) cycles levels.

// Owner 2026-12-04: "get closer the minimap, all modes close/wide/full" —
// fractions of mapHalf shrunk 0.25/0.5/1.0 → 0.12/0.3/0.75; WIDE/FULL shift
// the view center toward the player when needed (player dot never leaves the
// panel). Animated with a 0.12 lerp; CLOSE centers on the player.
const MINIMAP_SIZE = 120;
const MINIMAP_PAD = 12;
const MINIMAP_PADDING = 6;
const MINIMAP_DANGER_RANGE_SQ = 2000 * 2000;
const MINIMAP_ZOOM_RADII = [0.12, 0.3, 1.0];
const MINIMAP_ZOOM_LERP = 0.12;
const MINIMAP_LABEL_FADE_S = 1.5;

/** Baseline that visually centers text on a mid-Y (canvas.drawText draws on
 *  the alphabetic baseline; convert a box-middle Y to a baseline Y). */
function drawCenteredTextMiddle(
  canvas: SkCanvas,
  font: SkFont,
  text: string,
  cx: number,
  midY: number,
  paint: SkPaint,
): void {
  const w = font.measureText(text).width;
  const m = font.getMetrics();
  const baseline = midY - (m.ascent + m.descent) / 2;
  canvas.drawText(text, cx - w / 2, baseline, paint, font);
}
