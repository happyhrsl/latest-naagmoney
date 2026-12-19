// ============================================================================
// SkiaWorldRenderer.ts — imperative GPU renderer (visually matches the web)
// ============================================================================
// Draw order mirrors the web's OnlineSnakeGame canvas pipeline:
//   themed background (base + world-locked pattern) → food (fill + border) →
//   snakes (full web render-snake-atlas pipeline via snake-render-core:
//   spine, gradient segments, patterns, eyes, boost FX, spawn shields,
//   name labels, carried-chips pills) → star chips → extraction rings →
//   killer highlight → minimap.
// The picture is REBUILT each frame off the React tree (PictureRecorder) and
// handed to a single <Picture picture={...}/> — zero reconciliation churn.
//
// Cross-agent contract (sibling engineer owns GameScreen.tsx/useGameLoop.ts):
//   setKillerHint(killerId, killerTag, killerName) — 5s red killer highlight
//   setSelfInputAngle(angle | null)       — raw steering for eyes/pointer/arrow
// Both are no-op-safe before wiring.

import { Skia, FontStyle, ClipOp, StrokeCap } from '@shopify/react-native-skia';
import type {
  SkPicture,
  SkCanvas,
  SkPaint,
  SkRect,
  SkImage,
  SkTypeface,
  SkFont,
  SkPath,
} from '@shopify/react-native-skia';
import { PixelRatio } from 'react-native';
import type { GameState, Camera, Snake } from '@/lib/game/types';
import { computeCamTransform, w2sX, w2sY, type CamTransform } from '@/lib/game/camera';
import { borderForFoodColor } from '@/lib/game/config';
import { getPlayerSkinAsset } from '@/lib/game/skins';
import { getDemoSkin } from '@/lib/game/demo-skin-data';
// S2 NEON SERPENTS: the self-skin clobber below skips neon ids; every snake's
// body/head dispatch (neon vs demo vs preset vs fallback) lives in
// snake-render-core.drawSnakeSkia. Importing neon-runtime is NOT needed here —
// snake-render-core already auto-installs the platform sprite factory.
import { getNeonSkin } from '@/lib/game/neon-serpents';
import type { MinimapDot } from '@/lib/game/protocol';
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
import { getWebTypeface, skiaTypefacesReady } from '@/game/skia-web-typefaces';

export interface RenderExtras {
  /** this device's snake id (authoritative self marker) */
  selfSnakeId: string | null;
  /** other players' extraction ring progress (snakeId → 0..1) */
  extractProgressMap: Map<string, number> | undefined;
  /** monotonically increasing seconds for animations */
  animSeconds: number;
  /** minimap zoom LEVEL index (0=CLOSE, 1=WIDE, 2=FULL — web hud.ts parity;
   *  the radius is the level's fraction of mapHalf, animated with a 0.12 lerp).
   *  The level state lives in GameScreen; the animated radius + fading zoom
   *  label live in this module (web hud.ts module-state parity). */
  minimapZoom: number;
  /** star chips (death loot) from the live snapshot */
  stars: Array<{ x: number; y: number; value: number; id: number; radius: number }>;
  /** D5: own extraction ring progress (0 = not extracting). The server
   *  excludes self from extractProgressMap broadcasts (server index.ts:5119),
   *  so the own ring is driven by the LOCAL state machine — same as the web
   *  (OnlineSnakeGame.tsx:1425-1428 drawExtractRing). */
  selfExtractProgress?: number;
  /** Classic drag-to-steer canvas feedback (web OnlineSnakeGame.tsx:1439-1473):
   *  origin ring r14 @0.35, line to finger, finger dot r12 @0.8 (cyan #22d3ee
   *  while boosting + bold 10px 'BOOST' label above). */
  steerViz?: { active: boolean; startX: number; startY: number; x: number; y: number; boosting: boolean };
  /** D6: server's whole-arena minimap dot list (web hud.ts online branch). */
  minimapDots?: MinimapDot[];
  /** D6: snapshot carried chips (minimap CARRIED CHIPS box). */
  playerCarriedChips?: number;
  /** D6: Arena Entry — gates the chips box exactly like web renderHUD. */
  buyIn?: number;
  // ── OPTIONAL cross-agent inputs (safe defaults — sibling may wire later) ──
  /** equipped background theme id (falls back to the persisted player profile
   *  'va_player_cache' → currentBackground, then classic dark). */
  backgroundThemeId?: string;
  /** device pixel ratio (web renderDpr — food border width / pattern snapping) */
  dpr?: number;
  /** snapshot interpolation alpha (web mgr.getPlayerAlpha()) for the
   *  killer-hint body-walk mirror; defaults to 1. */
  playerAlpha?: number;
  /** B8: real frame delta in SECONDS (web demoFrameDt clamps [0.001, 0.05]) —
   *  drives demo trail spawn rates + animated pattern cadence. */
  frameDtSec?: number;
}

export interface RenderFonts {
  label: SkFont;
  big: SkFont;
  /** 8px micro font — minimap rank / carried-chips boxes (web hud.ts). */
  tiny: SkFont;
  /** 10px mono bold — minimap zoom label (CLOSE/WIDE/FULL). */
  zoomLabel: SkFont;
  /** 9px mono regular — minimap rank line (web hud.ts:154-181). */
  rank: SkFont;
  /** 11px mono bold — carried-chips value / extract % (web bold monospace). */
  labelBold: SkFont;
  /** 7px mono bold — minimap zoom button level number. */
  zoomNum: SkFont;
  /** mono typeface for chips pills / minimap / HUD numbers (core label cache). */
  labelTypeface?: SkTypeface;
  /** mono BOLD typeface (web draws these texts bold monospace). */
  boldTypeface?: SkTypeface;
  /** sans-serif BOLD typeface (killer name — web 'bold 14px sans-serif'). */
  sansBoldTypeface?: SkTypeface;
  /** B5: sans-serif typeface for SNAKE NAME LABELS (web render-snake-atlas
   *  :548 draws them with `${max(10,12*zoom)}px sans-serif`). */
  nameTypeface?: SkTypeface;
}

const MONO_FAMILY = 'monospace';
const SANS_FAMILY = 'sans-serif';

// ─── Snake draw-order scratch (web OnlineSnakeGame.tsx:48-57 1:1) ───────────
// B4: module-level scratch array + hoisted comparator — no per-frame closure
// or array allocation (~60/sec of garbage otherwise → GC stutter). Cleared by
// length, never reallocated (single online game per screen at a time).
// Sort: biggest drawn FIRST (bottom), smaller snakes on top, SELF ALWAYS
// LAST (za = isSelf ? 1e12 : -score) — web commit 5a1524c.
const _snakeOrderScratch: Snake[] = [];
let _snakeOrderSelfId: string | null = null;
const _snakeOrderCmp = (a: Snake, b: Snake): number => {
  const za = a.id === _snakeOrderSelfId ? 1e12 : -a.score;
  const zb = b.id === _snakeOrderSelfId ? 1e12 : -b.score;
  return za - zb;
};

export function loadRendererFonts(scale = 1): RenderFonts {
  initWorldRendererSubFonts();
  // WEB FIX: CanvasKit's system FontMgr is EMPTY — matchFamilyStyle returns
  // null and Skia.Font(undefined) renders no glyphs (every Skia text surface
  // — rank pill, CARRIED CHIPS, zoom number, name labels — was invisible in
  // the browser preview). Prefer the Geist/GeistMono typefaces built from the
  // loaded TTF bytes (skia-web-typefaces.ts); fall back to the system
  // FontMgr for native.
  let typeface: SkTypeface | undefined;
  let boldTypeface: SkTypeface | undefined;
  let sansTypeface: SkTypeface | undefined;
  let sansBoldTypeface: SkTypeface | undefined;
  try {
    typeface =
      getWebTypeface('mono') ??
      Skia.FontMgr.System().matchFamilyStyle(MONO_FAMILY, FontStyle.Normal) ?? undefined;
    boldTypeface =
      getWebTypeface('monoBold') ??
      Skia.FontMgr.System().matchFamilyStyle(MONO_FAMILY, FontStyle.Bold) ?? undefined;
    // B5: name labels render with generic sans-serif on the web.
    sansTypeface =
      getWebTypeface('sans') ??
      Skia.FontMgr.System().matchFamilyStyle(SANS_FAMILY, FontStyle.Normal) ?? undefined;
    sansBoldTypeface =
      getWebTypeface('sansBold') ??
      Skia.FontMgr.System().matchFamilyStyle(SANS_FAMILY, FontStyle.Bold) ?? undefined;
  } catch {
    sansBoldTypeface = undefined;
    typeface = undefined;
    boldTypeface = undefined;
    sansTypeface = undefined;
  }
  const bold = boldTypeface ?? typeface;
  return {
    label: Skia.Font(typeface, Math.round(11 * scale)),
    big: Skia.Font(typeface, Math.round(16 * scale)),
    tiny: Skia.Font(typeface, Math.round(8 * scale)),
    zoomLabel: Skia.Font(bold, Math.round(10 * scale)),
    zoomNum: Skia.Font(bold, Math.round(7 * scale)),
    rank: Skia.Font(typeface, Math.round(9 * scale)),
    labelBold: Skia.Font(bold, Math.round(11 * scale)),
    labelTypeface: typeface,
    boldTypeface,
    nameTypeface: sansTypeface,
    sansBoldTypeface,
  };
}

export class SkiaWorldRenderer {
  private recorder = Skia.PictureRecorder();

  // ── Cross-agent render state (set via the contract methods below) ──
  private killerId: string | null = null;
  private killerTag: string | null = null;
  private killerName: string | null = null;
  private killerHintAtMs = 0;
  private selfInputAngle: number | null = null;

  /**
   * Killer hint — 5-second red highlight glued to the killer snake's visible
   * body (web OnlineSnakeGame.tsx:1476-1536, resolved by userTag via the
   * server's `player-<userTag>` snake ids, falling back to name match).
   */
  setKillerHint(killerId: string | null, killerTag: string | null, killerName: string | null): void {
    // Web OnlineSnakeGame.tsx:1479-1485 — match by the server's exact
    // killer snake id first; tag-shape and name are only fallbacks.
    this.killerId = killerId;
    this.killerTag = killerTag;
    this.killerName = killerName;
    this.killerHintAtMs = killerId || killerTag || killerName ? Date.now() : 0;
  }

  /**
   * Raw client steering angle — drives the SELF snake's eyes/steering
   * pointer/direction arrow each frame (web OnlineSnakeGame.tsx inputState
   * parity; the old 0.5-blend head echo was reverted with the
   * self-predictor). Null clears it.
   */
  setSelfInputAngle(angle: number | null): void {
    this.selfInputAngle = angle !== null && Number.isFinite(angle) ? angle : null;
  }

  /** Reset per-match render state (new game / disconnect). */
  resetRenderState(): void {
    this.killerId = null;
    this.killerTag = null;
    this.killerName = null;
    this.killerHintAtMs = 0;
    this.selfInputAngle = null;
    clearAllSnakeRenderState();
    resetBoundarySmoothing();
  }

  buildFrame(
    state: GameState,
    snapshotBoundaryRadius: number,
    camera: Camera,
    width: number,
    height: number,
    extras: RenderExtras,
    fonts: RenderFonts,
  ): SkPicture {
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

    // ── Food (color-bucketed batch + border stroke on EVERY orb — web
    //    renderer.ts drawFood :118-176, borderWidth max(0.5, 0.6*zoom/dpr)) ──
    // B9: web radius math — r = radius*zoom, CULL r<0.5, snap r<4 →
    // round(r*2)/2. No 1.5px floor.
    const foods = state.foods;
    const borderWidth = Math.max(0.5, Math.round(((0.6 * ct.zoom) / dpr) * 20) / 20);
    const buckets = new Map<string, Array<[number, number, number]>>();
    for (let i = 0; i < foods.length; i++) {
      const f = foods[i];
      const sx = w2sX(f.x, ct);
      const sy = w2sY(f.y, ct);
      let r = f.radius * ct.zoom;
      if (r < 0.5) continue; // web cull (renderer.ts:68)
      if (r < 4) r = Math.round(r * 2) / 2; // web blur fix snap (renderer.ts:71-73)
      if (sx < -8 || sy < -8 || sx > width + 8 || sy > height + 8) continue;
      let arr = buckets.get(f.color);
      if (!arr) {
        arr = [];
        buckets.set(f.color, arr);
      }
      arr.push([sx, sy, r]);
    }
    for (const [color, arr] of buckets) {
      const paint = fillPaint(color);
      const border = strokePaint(borderForFoodColor(color), borderWidth);
      for (const [sx, sy, r] of arr) {
        canvas.drawCircle(sx, sy, r, paint);
        canvas.drawCircle(sx, sy, r, border);
      }
    }

    // ── Arena boundary (web renderBackground → drawArenaBoundary hud.ts
    //    :537-589 — 3 theme-tinted strokes 60/20/3 × zoom with camera-lag
    //    B_LERP 0.4 smoothing; drawn on BOTH web modes) ──────────────────────
    drawArenaBoundarySkia(canvas, camera, width, height, snapshotBoundaryRadius, theme);

    // ── Star chips (web OnlineSnakeGame.tsx drawStarChip :32-97 — drawn
    //    right after renderBackground, BEFORE the snakes) ───────────────────
    for (const star of extras.stars) {
      if (star.value <= 0) continue;
      const sx = w2sX(star.x, ct);
      const sy = w2sY(star.y, ct);
      // Cull off-screen (web ±30px)
      if (sx < -30 || sy < -30 || sx > width + 30 || sy > height + 30) continue;
      drawStarChip(canvas, sx, sy, ct.zoom, timeMs, star.value, star.radius || 6, fonts);
    }

    // ── Snakes — DRAW ORDER (web 5a1524c, OnlineSnakeGame.tsx:48-57 +
    //    :1458-1478): visible snakes are collected into a reusable scratch
    //    array and sorted ASCENDING by `za = isSelf ? 1e12 : -score` —
    //    biggest drawn first (bottom), smaller snakes on top, SELF ALWAYS
    //    LAST. The old "one loop in Map insertion order" (and its stale
    //    comment) predates the web's overlap-fade sort.
    const player = state.player;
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
      selfSnakeId: extras.selfSnakeId,
      selfInputAngle: this.selfInputAngle,
      frameDtSec: extras.frameDtSec,
    };
    // B4 parity: module-level scratch array, cleared by length — no per-frame
    // allocation (web _onlineOrderScratch).
    const ordered = _snakeOrderScratch;
    ordered.length = 0;
    for (const s of state.snakes.values()) {
      // Web collection filter (OnlineSnakeGame.tsx:1468-1474): skip dead /
      // too-short snakes; non-finite heads are re-guarded inside the renderer.
      if (!s.alive || s.path.length < 2) continue;
      const headWx = s.path.headX;
      const headWy = s.path.headY;
      if (!Number.isFinite(headWx) || !Number.isFinite(headWy)) continue;
      ordered.push(s);
    }
    // Self-skin resolution BEFORE sorting (web :1486-1491 mutates per entry
    // during draw; hoisted here so the sort order is fully independent of
    // draw-time mutation). Web OnlineSnakeGame.tsx:1312-1317 — the self snake
    // renders with the LOCAL skin registry asset (server never echoes own
    // skin back). B3(b): when the worn skin resolves to a demo-skin asset
    // (103-skin demo catalog: premium + pass skins), the demo pipeline owns
    // the look (palette/pattern/head) — do NOT clobber skinId/color/headColor/
    // rarity with registry fallback colors, or a pass skin would render as
    // the registry's flat colors online.
    if (player) {
      const skin = getPlayerSkinAsset(player.id, player.skinId);
      // S2 NEON SERPENTS: ns-*/nsx-* ids render through drawSnakeSkia's neon
      // branch (drawNeonSnake over the Skia NMGfxCtx) — the neon def IS the
      // render source of truth, so keep the server skinId/color untouched
      // (the registry bodyColor clobber below would be inert anyway, but the
      // early-out documents the dispatch and mirrors the web, where the neon
      // check runs before any asset resolution).
      if (!getNeonSkin(player.skinId) && !getDemoSkin(skin.id)) {
        (player as unknown as Record<string, unknown>).skinId = skin.id;
        (player as unknown as Record<string, unknown>).color = skin.bodyColor;
        (player as unknown as Record<string, unknown>).headColor = skin.headColor;
        (player as unknown as Record<string, unknown>).rarity = skin.rarity;
      }
    }
    _snakeOrderSelfId = extras.selfSnakeId ?? null;
    ordered.sort(_snakeOrderCmp);
    for (const s of ordered) {
      this.drawSnake(env, s as unknown as RenderSnakeLike, s === player);
    }

    // ── Other players' extraction rings (web :1340-1385 — green ring +
    //    EXTRACTING X% label, radius (bodyRadius + 10) * zoom) ─────────────
    const epm = extras.extractProgressMap;
    if (epm && epm.size > 0) {
      for (const [snakeId, rawProgress] of epm) {
        const s = state.snakes.get(snakeId);
        if (!s || s.isBot || !s.path || s.path.length === 0) continue;
        const progress = Math.max(0, Math.min(1, rawProgress));
        if (progress <= 0) continue;
        const hx = w2sX(s.path.headX, ct);
        const hy = w2sY(s.path.headY, ct);
        const rr = ((s.bodyRadius ?? 1.2) + 10) * ct.zoom;
        const z = ct.zoom;
        // Outer backing ring + background ring + green progress arc
        canvas.drawCircle(hx, hy, rr, strokePaint('rgba(0, 0, 0, 0.45)', 4 * z));
        canvas.drawCircle(hx, hy, rr, strokePaint('rgba(255, 255, 255, 0.25)', 2.5 * z));
        const arc = Skia.PathBuilder.Make()
          .addArc(Skia.XYWHRect(hx - rr, hy - rr, rr * 2, rr * 2), -90, 360 * progress)
          .build();
        canvas.drawPath(arc, strokePaint('#22c55e', 3 * z, 1, true));
        // EXTRACTING X% label (shadow copy then green — web :1376-1382)
        const label = 'EXTRACTING ' + Math.round(progress * 100) + '%';
        // Web :1376-1382 draws 'EXTRACTING X%' bold monospace.
        const font = labelFont(fonts.boldTypeface ?? fonts.labelTypeface, Math.max(9, Math.floor(10 * z)));
        const tx = hx - measureTextCached(font, label) / 2;
        const ty = hy - rr - 4;
        canvas.drawText(label, tx + 1, ty + 1, fillPaint('rgba(0, 0, 0, 0.6)'), font);
        canvas.drawText(label, tx, ty, fillPaint('#22c55e'), font);
      }
    }

    // ── Own extraction ring (D5) — web drawExtractRing parity ────────────
    if (extras.selfExtractProgress != null && extras.selfExtractProgress > 0 && player) {
      this.drawOwnExtractRing(canvas, player, ct, extras.selfExtractProgress, fonts);
    }

    // ── Killer highlight (5s red halo — web :1476-1536, body-walk mirror) ──
    if (this.killerHintAtMs > 0) {
      const elapsed = Date.now() - this.killerHintAtMs;
      if (elapsed < 5000) {
        // Web OnlineSnakeGame.tsx:1482-1484 match rule: exact killerId when
        // delivered; name fallback ONLY when no id arrived. The extra
        // tag-shape guess + name-when-id-exists fallbacks could paint the
        // 5s red halo on the WRONG snake (web draws none in that case).
        let killer = null as (import('@/lib/game/types').Snake) | null;
        if (this.killerId) {
          killer = state.snakes.get(this.killerId) ?? null;
        } else if (this.killerName) {
          for (const s of state.snakes.values()) {
            if (s.alive && s.name === this.killerName) {
              killer = s;
              break;
            }
          }
        }
        if (killer && killer.alive) {
          const mirror = computeBodyWalkMirror(killer as unknown as RenderSnakeLike, env);
          if (mirror && mirror.count >= 2) {
            const pulse = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 0.005));
            const glowR = (killer.bodyRadius + 6) * ct.zoom;
            const dotStep = Math.max(1, Math.floor(8 / (killer.bodyRadius * 2 + 1)));
            // Outer wide stroke (soft glow) + inner crisp stroke
            const spine = Skia.PathBuilder.Make();
            spine.moveTo(mirror.xs[0] ?? 0, mirror.ys[0] ?? 0);
            for (let k = 1; k < mirror.count; k++) {
              spine.lineTo(mirror.xs[k] ?? 0, mirror.ys[k] ?? 0);
            }
            const spinePath = spine.build();
            canvas.drawPath(spinePath, strokePaint('rgba(239, 68, 68, 0.4)', 7, pulse, true));
            canvas.drawPath(spinePath, strokePaint('#ef4444', 3, pulse, true));
            // Red glow circles along the body (same mirrored walk)
            const glowPaint = fillPaint('rgba(239, 68, 68, 0.35)', pulse);
            for (let k = 0; k < mirror.count; k += dotStep) {
              canvas.drawCircle(mirror.xs[k] ?? 0, mirror.ys[k] ?? 0, glowR, glowPaint);
            }
            // Killer name above head
            const nameAlpha = Math.min(1, elapsed / 300);
            // Web :1525-1530 — killer name is BOLD 14px sans-serif.
          const font = labelFont(fonts.sansBoldTypeface ?? fonts.nameTypeface ?? fonts.labelTypeface, 14);
            const nm = this.killerName ?? killer.name;
            canvas.drawText(
              nm,
              mirror.headSX - measureTextCached(font, nm) / 2,
              mirror.headSY - glowR - 8,
              fillPaint('#ef4444', nameAlpha),
              font,
            );
          }
        }
      } else {
        this.killerTag = null;
        this.killerName = null;
        this.killerHintAtMs = 0;
      }
    }

    // ── Classic drag-to-steer feedback (web OnlineSnakeGame.tsx:1439-1473) ─
    if (extras.steerViz?.active) {
      const v = extras.steerViz;
      const boosting = v.boosting;
      canvas.drawCircle(v.startX, v.startY, 14, strokePaint('#ffffff', 1, 0.35));
      const line = Skia.PathBuilder.Make()
        .moveTo(v.startX, v.startY)
        .lineTo(v.x, v.y)
        .build();
      canvas.drawPath(line, strokePaint(boosting ? '#22d3ee' : '#ffffff', 2, 0.8));
      canvas.drawCircle(v.x, v.y, 12, fillPaint(boosting ? '#22d3ee' : '#ffffff', 0.8));
      if (boosting) {
        const label = 'BOOST';
        const font = labelFont(fonts.boldTypeface ?? fonts.labelTypeface, 10);
        const tw = measureTextCached(font, label);
        canvas.drawText(label, v.x - tw / 2, v.y - 18, fillPaint('#22d3ee'), font);
      }
    }

    // ── Minimap (top-left frosted panel) ──────────────────────────────────
    // Web parity (hud.ts renderHUD :130-134): `if (!state.player) return;` —
    // the ENTIRE HUD (minimap panel, rank box, carried-chips box, zoom
    // button) vanishes the moment the server stops streaming our snake.
    // The old native code kept the panel visible during the 5s elimination
    // banner, overlapping the ELIMINATED bar the web never shows it under.
    if (state.player) {
      drawMinimap(canvas, state, snapshotBoundaryRadius, extras, fonts);
    }

    return this.recorder.finishRecordingAsPicture();
  }

  // ─── Snake drawing (delegates to the shared web-pipeline core) ─────────────

  private drawSnake(env: SnakeRenderEnv, snake: RenderSnakeLike, _isSelf: boolean): void {
    drawSnakeSkia(snake, env);
  }

  // ─── Own extraction ring (D5 — web drawExtractRing visual parity) ──────────

  /** Web drawExtractRing (extraction.ts:148-207) mirrored in Skia:
   *  outer black backing ring, white background ring, white→green progress
   *  arc (white at 0% → green at 100%), bold monospace % label with dark
   *  outline above the ring. Anchored to the visible head (path.headX/Y —
   *  the same point drawSnake uses, which in the Skia renderer IS the
   *  interpolated head). */
  private drawOwnExtractRing(
    canvas: SkCanvas,
    snake: import('@/lib/game/types').Snake,
    ct: CamTransform,
    rawProgress: number,
    fonts: RenderFonts,
  ): void {
    const progress = Math.max(0, Math.min(1, rawProgress));
    const path = snake.path;
    if (!path || path.length === 0) return;
    const hx = w2sX(path.headX, ct);
    const hy = w2sY(path.headY, ct);
    const zoom = ct.zoom;
    const ringRadius = (snake.bodyRadius + 10) * zoom;

    // Outer backing ring for visibility on light/bright arena backgrounds
    canvas.drawCircle(hx, hy, ringRadius, strokePaint('#000000', 4 * zoom, 0.45));
    // Background ring
    canvas.drawCircle(hx, hy, ringRadius, strokePaint('#ffffff', 2.5 * zoom, 0.25));

    // Progress arc: white → green (web's exact rgb mix)
    const r = Math.round(255 - progress * 150);
    const g = Math.round(255 * progress + 200 * (1 - progress));
    const b = Math.round(255 * (1 - progress));
    const arcPaint = strokePaint(`rgb(${r}, ${g}, ${b})`, 3.5 * zoom);
    arcPaint.setStrokeCap(StrokeCap.Round);
    const arc = Skia.PathBuilder.Make()
      .addArc(Skia.XYWHRect(hx - ringRadius, hy - ringRadius, ringRadius * 2, ringRadius * 2), -90, 360 * progress)
      .build();
    canvas.drawPath(arc, arcPaint);

    // Percentage text with dark outline for contrast on all backgrounds
    const pct = `${Math.floor(progress * 100)}%`;
    canvas.save();
    canvas.translate(hx, hy - ringRadius - 10 * zoom);
    canvas.scale(zoom, zoom);
    const tw = fonts.labelBold.measureText(pct).width;
    const outline = strokePaint('#000000', 3 / zoom, 0.85);
    // Web extraction.ts:198-203 renders the % BOLD monospace.
    canvas.drawText(pct, -tw / 2, 4, outline, fonts.labelBold);
    canvas.drawText(pct, -tw / 2, 4, fillPaint('#ffffff'), fonts.labelBold);
    canvas.restore();
  }
}

// ─── Star chip (web OnlineSnakeGame.tsx drawStarChip :32-97 — exact port) ───

function starChipPath(cx: number, cy: number, size: number, innerRatio: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? size : size * innerRatio;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) builder.moveTo(px, py);
    else builder.lineTo(px, py);
  }
  builder.close();
  return builder.build();
}

function drawStarChip(
  canvas: SkCanvas,
  sx: number,
  sy: number,
  zoom: number,
  nowMs: number,
  value: number,
  radius: number,
  fonts: RenderFonts,
): void {
  if (value <= 0) return;
  // Star size based on body radius of dead player, clamped to min 8
  const size = Math.max(8, radius * zoom * 1.2);
  const pulse = 0.85 + 0.15 * Math.sin(nowMs * 0.004);
  // ONE global rotation (web rot = now*0.001 — every chip spins in sync)
  const rot = (nowMs * 0.001) % (Math.PI * 2);

  canvas.save();
  canvas.translate(sx, sy);
  canvas.rotate((rot * 180) / Math.PI, 0, 0);
  canvas.scale(pulse, pulse);

  // Fast outer glow layer (×1.35, alpha 0.25) — layered passes replace shadowBlur
  canvas.drawPath(starChipGlowPath(size), fillPaint('rgba(251, 191, 36, 0.25)'));
  // Star shape
  canvas.drawPath(starChipPath(0, 0, size, 0.45), fillPaint('#fbbf24'));
  // Inner highlight (outer size*0.5, inner size*0.22 — web pass 3)
  canvas.drawPath(starChipPath(0, 0, size * 0.5, 0.44), fillPaint('rgba(255,255,255,0.45)'));

  canvas.restore();

  // Value label BELOW the star (only when zoom >= 0.3)
  if (zoom >= 0.3) {
    const font = labelFont(fonts.labelTypeface, Math.max(7, Math.floor(8 * zoom)));
    const label = formatChipsWeb(value);
    const w = measureTextCached(font, label);
    canvas.drawText(label, sx - w / 2, sy + size + 3 + Math.max(7, Math.floor(8 * zoom)), fillPaint('rgba(251, 191, 36, 0.8)'), font);
  }
}

/** glow star = outer points at size*1.35, inner at size*0.45*1.35 (web pass 1). */
function starChipGlowPath(size: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  for (let i = 0; i < 10; i++) {
    const r = (i % 2 === 0 ? size : size * 0.45) * 1.35;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) builder.moveTo(px, py);
    else builder.lineTo(px, py);
  }
  builder.close();
  return builder.build();
}

/** Web formatChips (OnlineSnakeGame.tsx:101-111). */
function formatChipsWeb(chips: number): string {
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

// ─── Minimap (web hud.ts 1:1 port — geometry/zoom verified against the
// ─── offline renderer; online dot/star/rank/chips content preserved) ─────────

const MINIMAP_SIZE = 120;
const MINIMAP_PAD = 12;
const MINIMAP_PADDING = 6;
const MINIMAP_DANGER_RANGE_SQ = 2000 * 2000;
const MINIMAP_ZOOM_LABELS = ['CLOSE', 'WIDE', 'FULL'] as const;
/** fraction of mapHalf per zoom level (web hud.ts ZOOM_RADII).
 *  Owner 2026-12-04: "get closer the minimap, all modes" —
 *  0.25/0.5/1.0 → 0.12/0.3/0.75 (web parity). */
const MINIMAP_ZOOM_RADII = [0.12, 0.3, 1.0];
const MINIMAP_ZOOM_LERP = 0.12; // smooth transition speed per frame
const MINIMAP_LABEL_FADE_S = 1.5; // label visible duration

// ── Minimap zoom state (module-level, persists across frames — web hud.ts
//    :25-30 parity). The zoom LEVEL index arrives every frame via
//    extras.minimapZoom; this module owns the animated radius + the fading
//    label timestamp (useGameLoop mediates the render, so the screen cannot
//    pass those through extras). ──
let minimapCurrentRadius = MINIMAP_ZOOM_RADII[0];
let lastMinimapLevel = 0; // label trigger — arms the fade only on real changes
let minimapLabelTime = 0; // animSeconds of the last zoom change (0 = no label)
let minimapLabelText: string = MINIMAP_ZOOM_LABELS[0];
let minimapInsetX = 0; // safe-area insets for the panel origin (web getSafeInsets)
let minimapInsetY = 0;

/** Reset to CLOSE when starting a new match (web hud.ts:48-53 parity —
 *  OnlineSnakeGame.tsx:982 calls it on match start). */
export function resetMinimapZoom(): void {
  minimapCurrentRadius = MINIMAP_ZOOM_RADII[0];
  lastMinimapLevel = 0;
  minimapLabelTime = 0;
  minimapLabelText = MINIMAP_ZOOM_LABELS[0];
}

/** Minimap panel origin insets (web minimapOrigin() → getSafeInsets parity).
 *  Called by GameScreen — the render loop can't pass insets through extras. */
export function setMinimapOriginInsets(left: number, top: number): void {
  minimapInsetX = left;
  minimapInsetY = top;
}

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

function drawMinimap(
  canvas: SkCanvas,
  state: GameState,
  boundaryRadius: number,
  extras: RenderExtras,
  fonts: RenderFonts,
): void {
  // B3-2: the web ALWAYS draws the frosted panel (hud.ts has no boundary
  // gate) — only the boundary rings need a positive radius. The old early
  // return hid the ENTIRE minimap before the first boundary value arrived.
  const player = state.player;
  const mapHalf =
    typeof state.arenaConfig.mapHalf === 'number' && state.arenaConfig.mapHalf > 0
      ? state.arenaConfig.mapHalf
      : boundaryRadius;
  const size = MINIMAP_SIZE;
  const mx = MINIMAP_PAD + minimapInsetX;
  const my = MINIMAP_PAD + minimapInsetY;

  // ── Smooth zoom animation (0.12 lerp per frame, snap when close) ──
  const level = Math.max(0, Math.min(MINIMAP_ZOOM_RADII.length - 1, Math.round(extras.minimapZoom)));
  if (level !== lastMinimapLevel) {
    // Zoom button was tapped — arm the fading CLOSE/WIDE/FULL label
    // (web hud.ts handleMinimapClick parity).
    lastMinimapLevel = level;
    minimapLabelTime = extras.animSeconds;
    minimapLabelText = MINIMAP_ZOOM_LABELS[level];
  }
  const targetRadius = MINIMAP_ZOOM_RADII[level];
  minimapCurrentRadius += (targetRadius - minimapCurrentRadius) * MINIMAP_ZOOM_LERP;
  if (Math.abs(minimapCurrentRadius - targetRadius) < 0.002) {
    minimapCurrentRadius = targetRadius;
  }

  const isPlayerCentered = level === 0; // CLOSE centers on player
  // FULL: the whole arena fitted in the panel (owner 2026-12-04 round 3:
  // "full map selection does not fit properly in minimap box") — zoom 1.0
  // and the view center PINNED to the map origin so the boundary circle is
  // centered and never clipped by the panel.
  const isFullMap = level === 2;
  const visibleWorldRadius = mapHalf * minimapCurrentRadius;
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
  const inPanel = (p: { x: number; y: number }) =>
    p.x >= mx - 5 && p.x <= mx + size + 5 && p.y >= my - 5 && p.y <= my + size + 5;

  const panelRRect = Skia.RRectXY(Skia.XYWHRect(mx, my, size, size), 6, 6);

  // ── Glow border when zoomed in (not full map — web hud.ts:300-308) ──
  const zoomGlow = minimapCurrentRadius < 0.95 ? (1 - minimapCurrentRadius) * 0.5 : 0;
  if (zoomGlow > 0) {
    canvas.drawRRect(
      Skia.RRectXY(Skia.XYWHRect(mx - 1, my - 1, size + 2, size + 2), 7, 7),
      strokePaint(`rgba(59, 130, 246, ${zoomGlow.toFixed(2)})`, 2),
    );
  }

  // ── Soft light frosted glass background (web hud.ts:310-314) ──
  canvas.drawRRect(panelRRect, fillPaint('rgba(160, 175, 195, 0.45)'));

  // Clip to minimap area
  canvas.save();
  canvas.clipRRect(panelRRect, ClipOp.Intersect, true);

  // ── Boundary circle (always vivid high-contrast danger red — web hud.ts:322-338).
  // Skipped only while boundaryRadius is still unknown/zero (web draws a
  // zero-radius point — a degenerate dot — which native avoids). ──
  if (boundaryRadius > 0) {
    const shrinkPct = 1 - boundaryRadius / mapHalf;
    const bAlpha = Math.min(0.75 + shrinkPct * 0.25, 1.0);
    canvas.drawCircle(
      toMiniX(0), toMiniY(0), boundaryRadius * scale,
      strokePaint(`rgba(239, 68, 68, ${(bAlpha * 0.45).toFixed(2)})`, 4),
    );
    canvas.drawCircle(
      toMiniX(0), toMiniY(0), boundaryRadius * scale,
      strokePaint(`rgba(239, 68, 68, ${bAlpha.toFixed(2)})`, 2),
    );
  }

  // ── Dead player (web hud.ts:340-348): restore clip, draw the border, and
  // RETURN — panel + boundary only. The old code kept drawing the full dot
  // swarm (centered at world origin) during the 5s elimination banner — the
  // visible "minimap behaves differently" report. ──
  if (!player || !player.alive || player.path.length === 0) {
    canvas.restore();
    canvas.drawRRect(panelRRect, strokePaint('rgba(71, 85, 105, 0.35)', 1));
    return;
  }

  // ── Snake dots: prefer the server's whole-arena minimapDots for online
  //    play, fall back to visible snakes (web hud.ts:354-420) ──
  const playerX = player.path.headX;
  const playerY = player.path.headY;
  const dots = extras.minimapDots;
  if (dots && dots.length > 0) {
    // Online mode: other real players are gold; bots are plain black dots
    // (never red danger dots online — that is an offline-practice feature).
    // The server's minimap list also contains *your own* snake (isBot=0),
    // which used to show up as a false gold "real player" dot right under
    // your own marker. Skip any non-bot dot sitting on top of you; the list
    // is quantised and can be a few ticks old, hence the 700 px tolerance.
    // (web hud.ts:390-420 EXACT port — owner update 2026-12-14: bots ARE
    // shown online, drawn FIRST so player dots sit on top.)
    const SELF_SKIP_SQ = 700 * 700;
    // Bots: plain black dots 2.5×2.5 (web rgba(2, 6, 23, 0.95))
    const botPaint = fillPaint('rgba(2, 6, 23, 0.95)');
    for (let i = 0; i < dots.length; i++) {
      const dot = dots[i];
      if (!dot.isBot) continue;
      const p = { x: toMiniX(dot.x), y: toMiniY(dot.y) };
      if (!inPanel(p)) continue;
      canvas.drawRect(Skia.XYWHRect(p.x - 1.25, p.y - 1.25, 2.5, 2.5), botPaint);
    }
    // Non-bots: rich amber gold 3×3 squares, self-skipped
    const goldPaint = fillPaint('#d97706');
    for (let i = 0; i < dots.length; i++) {
      const dot = dots[i];
      if (dot.isBot) continue;
      const sdx = dot.x - playerX;
      const sdy = dot.y - playerY;
      if (sdx * sdx + sdy * sdy < SELF_SKIP_SQ) continue;
      const p = { x: toMiniX(dot.x), y: toMiniY(dot.y) };
      if (!inPanel(p)) continue;
      canvas.drawRect(Skia.XYWHRect(p.x - 1.5, p.y - 1.5, 3, 3), goldPaint);
    }
  } else if (player && player.alive && player.path.length > 0) {
    // Offline fallback: visible snakes only (web hud.ts:377-405)
    const playerScore = player.score;
    const dangerHalo = fillPaint('#ef4444', 0.35);
    const dangerPaint = fillPaint('#dc2626');
    const normalPaint = fillPaint('#0f172a', 0.85);
    for (const s of state.snakes.values()) {
      if (s === player || s.isPlayer || !s.alive || s.path.length === 0) continue;
      const p = { x: toMiniX(s.path.headX), y: toMiniY(s.path.headY) };
      if (!inPanel(p)) continue;
      // Danger: bigger snake within 2000px
      const dx = s.path.headX - playerX;
      const dy = s.path.headY - playerY;
      const isDanger = s.score > playerScore && dx * dx + dy * dy < MINIMAP_DANGER_RANGE_SQ;
      if (isDanger) canvas.drawCircle(p.x, p.y, 3.5, dangerHalo);
      canvas.drawRect(Skia.XYWHRect(p.x - 1, p.y - 1, 2, 2), isDanger ? dangerPaint : normalPaint);
    }
  }

  // ── Player dot (vivid emerald + halo + direction line — web hud.ts:407-426) ──
  if (player && player.alive && player.path.length > 0) {
    const px = toMiniX(player.path.headX);
    const py = toMiniY(player.path.headY);
    canvas.drawCircle(px, py, 5.5, fillPaint('rgba(22, 163, 74, 0.28)'));
    canvas.drawCircle(px, py, 2.8, fillPaint('#16a34a'));
    const dirLen = 7;
    canvas.drawLine(
      px, py,
      px + Math.cos(player.angle) * dirLen, py + Math.sin(player.angle) * dirLen,
      strokePaint('rgba(22, 163, 74, 0.85)', 1.5),
    );
  }

  // ── Star chips on minimap (golden 5-point stars — web hud.ts:428-458) ──
  for (const s of extras.stars) {
    if (s.value <= 0) continue;
    const p = { x: toMiniX(s.x), y: toMiniY(s.y) };
    if (!inPanel(p)) continue;
    drawStar(canvas, p.x, p.y, 3, 0, fillPaint('#fbbf24'), strokePaint('#fbbf24', 0.5, 0));
    canvas.drawCircle(p.x, p.y, 0.8, fillPaint('#fef3c7'));
  }

  // ── Zoom button (bottom-right corner of the panel; 18px visual — the 44px
  //    hit area is the GameScreen Pressable, web hud.ts:59-78 / 460-491) ──
  const btnSize = 18;
  const btnX = mx + size - btnSize - 3;
  const btnY = my + size - btnSize - 3;
  canvas.drawCircle(btnX + btnSize / 2, btnY + btnSize / 2, btnSize / 2, fillPaint('rgba(215, 225, 238, 0.85)'));
  canvas.drawCircle(btnX + btnSize / 2, btnY + btnSize / 2, btnSize / 2, strokePaint('rgba(51, 65, 85, 0.35)', 1));
  // Magnifying glass icon (dark for contrast)
  const icCx = btnX + btnSize / 2 - 1;
  const icCy = btnY + btnSize / 2 - 1;
  canvas.drawCircle(icCx, icCy, 4, strokePaint('rgba(15, 23, 42, 0.85)', 1.5));
  canvas.drawLine(icCx + 2.8, icCy + 2.8, icCx + 6, icCy + 6, strokePaint('rgba(15, 23, 42, 0.85)', 1.5));
  // Zoom level number
  const levelNum = String(level + 1);
  canvas.drawText(
    levelNum,
    btnX + btnSize - 3 - fonts.zoomNum.measureText(levelNum).width,
    btnY + btnSize - 2,
    fillPaint('#0f172a'),
    fonts.zoomNum,
  );

  canvas.restore();

  // ── Rank box below the minimap (web hud.ts:154-181) ──
  // Online mode counts from minimapDots (server sends ALL alive snakes).
  // FIX O13 parity: the dot list INCLUDES the player — never +1.
  // Bot dot scores are u16-clamped at 65535 by the encoder; clamp self the
  // same way so big-self doesn't inflate rank vs clamped bots.
  const dotsForRank = extras.minimapDots;
  const aliveSnakes = dotsForRank ? dotsForRank.length : state.snakes.size;
  const myScore = Math.min(player?.score ?? 0, 65535);
  let rank = 1;
  if (dotsForRank) {
    for (let i = 0; i < dotsForRank.length; i++) {
      if (dotsForRank[i].score > myScore) rank++;
    }
  } else {
    for (const s of state.snakes.values()) {
      if (s.alive && s.score > myScore) rank++;
    }
  }
  // FIX RANK-DEAD (web hud.ts:182-187): while DEAD the denominator counts
  // alive snakes only, but the dead player's score was still ranked against
  // them → "Rank 501 / 500". Clamp the rank to the denominator (floor 1) so
  // the pill stays coherent; when alive, max is "501 / 501" — already
  // correct. (Native also early-returns the minimap while dead, so this
  // guards stale-dot edge cases + matches the web clamp verbatim.)
  if (rank > aliveSnakes) rank = Math.max(1, aliveSnakes);
  const rankY = my + size + 6;
  canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(mx, rankY, size, 24), 6, 6), fillPaint('#000000', 0.4));
  drawCenteredTextMiddle(canvas, fonts.rank, `Rank ${rank} / ${aliveSnakes}`, mx + size / 2, rankY + 12, fillPaint('#94a3b8'));

  // ── Carried Chips box below rank (online mode only — web hud.ts:183-206) ──
  if (extras.buyIn !== undefined && extras.playerCarriedChips !== undefined) {
    const carried = Math.max(0, extras.playerCarriedChips);
    const starsCollected = Math.max(0, carried - extras.buyIn);
    const chipY = rankY + 24 + 4;
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(mx, chipY, size, 36), 6, 6), fillPaint('#000000', 0.4));
    // web hud.ts:192-205 — textBaseline TOP: label at +4, value at +16,
    // sub-line BOTTOM at +34. Middle-equivalents for drawCenteredTextMiddle:
    // 8px glyph box ≈ +4..+14.5 (mid 9.25), 11px bold ≈ +16..+28.6 (mid 22.3),
    // 7px bottom-aligned ≈ +24.8..+34 (mid 29.4).
    drawCenteredTextMiddle(canvas, fonts.tiny, 'CARRIED CHIPS', mx + size / 2, chipY + 9, fillPaint('#94a3b8'));
    // Web hud.ts:184-206 — value `${carried.toLocaleString()}c` BOLD 11px,
    // sub-line `${buyIn} Arena Entry + ${stars} stars` at 7px (web copy verbatim).
    drawCenteredTextMiddle(canvas, fonts.labelBold, `${Math.floor(carried).toLocaleString('en-US')}c`, mx + size / 2, chipY + 22, fillPaint('#fbbf24'));
    drawCenteredTextMiddle(
      canvas,
      subFont7 ?? fonts.tiny,
      `${Math.floor(extras.buyIn)} Arena Entry + ${Math.floor(starsCollected).toLocaleString('en-US')} stars`,
      mx + size / 2,
      chipY + 29,
      fillPaint('#ffffff', 0.35),
    );
  }

  // ── Zoom label (fades out over 1.5s — web hud.ts:495-518) ──
  if (minimapLabelTime > 0) {
    const elapsedS = extras.animSeconds - minimapLabelTime;
    if (elapsedS >= 0 && elapsedS < MINIMAP_LABEL_FADE_S) {
      const alpha = 1 - elapsedS / MINIMAP_LABEL_FADE_S;
      const labelW = fonts.zoomLabel.measureText(minimapLabelText).width + 16;
      const labelX = mx + (size - labelW) / 2;
      const labelY = my + size / 2 - 8;
      const labelRect = Skia.RRectXY(Skia.XYWHRect(labelX, labelY, labelW, 20), 4, 4);
      canvas.drawRRect(labelRect, fillPaint('rgba(215, 225, 238, 0.95)', alpha));
      canvas.drawRRect(labelRect, strokePaint('rgba(51, 65, 85, 0.25)', 1, alpha));
      drawCenteredTextMiddle(canvas, fonts.zoomLabel, minimapLabelText, mx + size / 2, labelY + 10, fillPaint('#0f172a', alpha));
    }
  }

  // Border (outside clip — web hud.ts:520-525)
  canvas.drawRRect(panelRRect, strokePaint('rgba(71, 85, 105, 0.35)', 1));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** 7px mono for the carried-chips sub-line (web hud.ts:203 — 7px). */
let subFont7: SkFont | null = null;
let subFont7BuiltAfterReady = false;
export function initWorldRendererSubFonts(): void {
  // Boot-time call builds a placeholder (empty CanvasKit FontMgr on web);
  // rebuild exactly once once the WEB typefaces arrive (skia-web-typefaces).
  if (subFont7 && subFont7BuiltAfterReady) return;
  if (subFont7 && !skiaTypefacesReady()) return;
  let t: SkTypeface | undefined;
  try {
    t = getWebTypeface('mono') ?? Skia.FontMgr.System().matchFamilyStyle(MONO_FAMILY, FontStyle.Normal) ?? undefined;
  } catch {
    t = undefined;
  }
  subFont7 = Skia.Font(t, 7);
  subFont7BuiltAfterReady = skiaTypefacesReady() && t !== undefined;
}

function formatChipsLabel(v: number): string {
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}Bc`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}Mc`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}Kc`;
  return `${Math.floor(v)}c`;
}

function drawStar(
  canvas: SkCanvas,
  cx: number,
  cy: number,
  r: number,
  rotation: number,
  fill: SkPaint,
  border: SkPaint,
): void {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const ang = rotation + (i * Math.PI) / 5 - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    points.push({ x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad });
  }
  const path = Skia.PathBuilder.Make().addPoly(points, true).build();
  canvas.drawPath(path, fill);
  canvas.drawPath(path, border);
}

export type { SkRect, SkImage };
