// ============================================================================
// ShopSnakePreview — live, game-accurate roaming snake preview.
// 1:1 port of the website's GameSnakePreview (venom-arena-client
// src/components/panels/cosmetics/game-snake-preview.tsx) to RN Skia, in the
// economy mode the website's shop cards use (flat bg, no shadows, draw every
// 2nd frame). Same seeded per-instance movement, pre-simulated buffer,
// fixed-step body walk (step = segR * 1.35), radial-gradient segments, spine
// line, head + eyes — so the shop previews look like the website.
// ============================================================================

import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { SkiaPictureView } from '@shopify/react-native-skia';
import {
  Skia,
  PaintStyle,
  TileMode,
  type SkPicture,
  type SkCanvas,
  type SkPaint,
  type SkPath,
} from '@shopify/react-native-skia';

import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/game/config';
import { swapPictureOnSurface } from '@/lib/game/touch-input';
import type { PreviewVisibilityHandle } from '@/components/preview-visibility';
import {
  lightenHex,
  darkenHex,
  skColor,
  fillPaint,
  strokePaint,
} from '@/lib/game/snake-paints';

// ─── Seeded random for deterministic per-instance behavior (web exact) ───────

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return h;
}

function seededRandom(seed: number): () => number {
  let s = Math.abs(seed) || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ─── Game rendering constants (web G, game-parity 2026-09-05) ────────────────

const G = {
  // SNAKE_RADIUS(3) * CAMERA_BASE_ZOOM(2.1) — the same radius the game draws at.
  segRBase: SNAKE_RADIUS * CAMERA_BASE_ZOOM, // 6.3
  // Game fallback/atlas paths draw the head at 1.05 × body radius (1.0 for
  // uniform taper).
  headScale: 1.05,
  stepRatio: 1.35,
  lighten: 0.35,
  lightenStop: 0.55,
  darken: 0.35,
  eyeR: 0.38,
  eyeOff: 0.42,
  eyeFwd: 0.32,
  pupR: 0.52,
  highlight: 0.8,
};

// ─── Cached gradient paints (radial 3-stop, keyed by color|r) ────────────────

const _gradCache = new Map<string, SkPaint>();
const GRAD_CAP = 320;

function gradPaintFor(
  color: string,
  r: number,
  lighten = G.lighten,
  lightenStop = G.lightenStop,
  darken = G.darken,
  rMul = 1,
): SkPaint {
  const rr = Math.max(1, r * rMul);
  const key = `${color}|${Math.round(rr)}|${lighten}|${lightenStop}|${darken}`;
  let p = _gradCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: -rr * 0.3, y: -rr * 0.3 },
        rr,
        [skColor(lightenHex(color, lighten)), skColor(color), skColor(darkenHex(color, darken))],
        [0, lightenStop, 1],
        TileMode.Clamp,
      ),
    );
    if (_gradCache.size >= GRAD_CAP) {
      const first = _gradCache.keys().next().value;
      if (first !== undefined) _gradCache.delete(first);
    }
    _gradCache.set(key, p);
  }
  return p;
}

// PaintStyle is imported directly from @shopify/react-native-skia above.

// ─── Segment shapes (web drawSegmentShape vertex vocabulary) ─────────────────

type SegShape =
  | 'circle'
  | 'spike'
  | 'square'
  | 'diamond'
  | 'star'
  | 'hexagon'
  | 'triangle'
  | 'ring';

function resolveShapeStyle(shapeStyle: string, index: number): SegShape {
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

function computeTaperRadius(index: number, total: number, taper: string): number {
  const t = index / total;
  switch (taper) {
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

/** Shape path around LOCAL origin, vertices rotated by `angle` (web exact). */
function shapePath(shape: SegShape, x: number, y: number, r: number, angle: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  const perp = angle + Math.PI / 2;
  const back = angle + Math.PI;
  switch (shape) {
    case 'circle':
    case 'ring': {
      builder.addOval({ x: x - r, y: y - r, width: r * 2, height: r * 2 }, false, 0);
      break;
    }
    case 'spike': {
      builder.moveTo(x + Math.cos(angle) * r * 1.6, y + Math.sin(angle) * r * 1.6);
      builder.lineTo(x + Math.cos(perp) * r * 1.0, y + Math.sin(perp) * r * 1.0);
      builder.lineTo(x + Math.cos(back) * r * 0.3, y + Math.sin(back) * r * 0.3);
      builder.lineTo(x + Math.cos(perp + Math.PI) * r * 1.0, y + Math.sin(perp + Math.PI) * r * 1.0);
      builder.close();
      break;
    }
    case 'square': {
      const fwd = r * 1.15;
      const side = r * 0.85;
      builder.moveTo(x + Math.cos(angle) * fwd, y + Math.sin(angle) * fwd);
      builder.lineTo(x + Math.cos(perp) * side, y + Math.sin(perp) * side);
      builder.lineTo(x + Math.cos(back) * fwd * 0.85, y + Math.sin(back) * fwd * 0.85);
      builder.lineTo(x + Math.cos(perp + Math.PI) * side, y + Math.sin(perp + Math.PI) * side);
      builder.close();
      break;
    }
    case 'diamond': {
      const fwd = r * 1.4;
      const side = r * 0.8;
      builder.moveTo(x + Math.cos(angle) * fwd, y + Math.sin(angle) * fwd);
      builder.lineTo(x + Math.cos(perp) * side, y + Math.sin(perp) * side);
      builder.lineTo(x + Math.cos(back) * fwd * 0.6, y + Math.sin(back) * fwd * 0.6);
      builder.lineTo(x + Math.cos(perp + Math.PI) * side, y + Math.sin(perp + Math.PI) * side);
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
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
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
        const px = x + Math.cos(a) * hr;
        const py = y + Math.sin(a) * hr;
        if (i === 0) builder.moveTo(px, py);
        else builder.lineTo(px, py);
      }
      builder.close();
      break;
    }
    case 'triangle': {
      builder.moveTo(x + Math.cos(angle) * r * 1.5, y + Math.sin(angle) * r * 1.5);
      builder.lineTo(x + Math.cos(perp) * r * 0.9, y + Math.sin(perp) * r * 0.9);
      builder.lineTo(x + Math.cos(perp + Math.PI) * r * 0.9, y + Math.sin(perp + Math.PI) * r * 0.9);
      builder.close();
      break;
    }
  }
  return builder.build();
}

/** Non-circle segment fill (web drawSegmentShape gradient: 0.3 / 0.6 stops). */
function drawSegmentShape(
  canvas: SkCanvas,
  x: number,
  y: number,
  radius: number,
  angle: number,
  shape: SegShape,
  color: string,
): void {
  const r = Math.max(radius, 1);
  // CRITICAL gradient-anchor fix: the cached gradient shader is anchored at
  // LOCAL (-r*0.3, -r*0.3) (web createRadialGradient per segment at
  // (px - r*0.3, py - r*0.3)). Drawing at absolute (x, y) without a
  // translate rendered every segment beyond one radius of the canvas origin
  // as the clamped final stop — flat dark circles. Translate to the segment
  // first, draw around the local origin.
  canvas.save();
  canvas.translate(x, y);
  if (shape === 'ring') {
    // Semi-transparent gradient fill + color stroke ring (web exact).
    const path = shapePath('ring', 0, 0, r, angle);
    const grad = Skia.Paint();
    grad.setStyle(PaintStyle.Fill);
    grad.setAntiAlias(true);
    grad.setAlphaf(0.35);
    grad.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: -r * 0.3, y: -r * 0.3 },
        r * 1.1,
        [skColor(lightenHex(color, 0.3)), skColor(color), skColor(darkenHex(color, 0.3))],
        [0, 0.6, 1],
        TileMode.Clamp,
      ),
    );
    canvas.drawPath(path, grad);
    canvas.drawPath(path, strokePaint(color, r * 0.25, 1, true));
    canvas.restore();
    return;
  }
  canvas.drawPath(shapePath(shape, 0, 0, r, angle), gradPaintFor(color, r, 0.3, 0.6, 0.3, 1.1));
  canvas.restore();
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ShopSnakePreview({
  colors,
  bodyStyle = 'smooth',
  taperStyle = 'natural',
  segments = 18,
  speed = 1.2,
  scale = 0.8,
  seed,
  canvasW,
  canvasH,
  visEntry,
}: {
  /** per-segment color cycle (web preset.colors / vis.colors) */
  colors: string[];
  bodyStyle?: string;
  taperStyle?: string;
  segments?: number;
  speed?: number;
  scale?: number;
  /** seed source (skinId) — unique per-instance movement like the website */
  seed?: string;
  /** Canvas attribute size — web-only (native Skia sizes from onLayout). */
  canvasW?: number;
  canvasH?: number;
  /** SHOP-PERF FIX (2026-12-02): web-parity visibility gate — when the host
   *  card scrolls off-screen the loop keeps ALIVE but skips ALL sim + draw
   *  work (web game-snake-preview.tsx:394 "pause rAF when off-screen — huge
   *  perf win with 20+ cards"). ~199 gallery previews at 60fps was the
   *  "skins previews lag / stuck" field report. */
  visEntry?: PreviewVisibilityHandle;
}) {
  const surfaceRef = useRef<SkiaPictureView | null>(null);
  const pictureRef = useRef<SkPicture | null>(null);
  const rafRef = useRef(0);
  const frameRef = useRef(0);
  // HIGH-REFRESH FIX (2026-12-03): real-time accumulator for the fixed-step
  // sim below — keeps the web-tuned 60Hz movement speed on 90/120Hz screens.
  const lastTsRef = useRef(0);
  const accRef = useRef(0);
  const runningRef = useRef(true);
  // Live visibility handle (read every frame, never a dependency — the
  // handle object is stable and its `visible` flag is mutated in place).
  const visRef = useRef<PreviewVisibilityHandle | null>(visEntry ?? null);
  visRef.current = visEntry ?? null;

  const posRef = useRef<SnakePosState | null>(null);
  const bufRef = useRef<{ bx: Float64Array; by: Float64Array } | null>(null);
  const prevSegRef = useRef(segments);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const colorList = colors.length > 0 ? colors : ['#22c55e'];
  const colorKey = colorList.join('|');
  const instanceSeed = hashString(seed ?? colorKey);

  // Pre-compute lighten/darken per unique color (web labColorMap).
  const labColorMap = new Map<string, { light: string; dark: string }>();
  {
    const seen = new Set<string>();
    for (const c of colorList) {
      if (!seen.has(c)) {
        seen.add(c);
        labColorMap.set(c, { light: lightenHex(c, G.lighten), dark: darkenHex(c, G.darken) });
      }
    }
  }

  // Pre-compute taper radii (web precomputedTaper).
  const precomputedTaper = new Float64Array(segments);
  for (let i = 0; i < segments; i++) {
    precomputedTaper[i] = computeTaperRadius(i, segments, taperStyle);
  }

  useEffect(() => {
    runningRef.current = true;
    posRef.current = null;

    // ── Movement: exactly ONE virtual web-frame (fixed-step) ────────────────
    // The web sim is FRAME-based, tuned for 60Hz (+speed px per frame,
    // turnTimer += 16ms per frame). The loop below accumulates REAL elapsed
    // time and runs this step once per 16.667ms virtual frame — identical
    // speed on 60/90/120Hz displays (HIGH-REFRESH FIX 2026-12-03).
    const moveStep = (): void => {
      const w = sizeRef.current.width;
      const h = sizeRef.current.height;
      const buf = bufRef.current;
      const st = posRef.current;
      if (w < 2 || h < 2 || !buf || !st) return;

      const segR = G.segRBase * scale;
      const wallM = Math.max(segR + 5, Math.min(w, h) * 0.3);

      const { bx, by } = buf;
      const bufLen = bx.length;
      let headX = st.headX;
      let headY = st.headY;
      let angle = st.angle;
      let targetAngle = st.targetAngle;
      let turnTimer = st.turnTimer;
      let nextTurn = st.nextTurn;
      let bufCount = st.bufCount;

      // ── Movement (always simulate, even on skip frames — web exact) ──
      turnTimer += 16;
      if (turnTimer > nextTurn) {
        targetAngle = angle + (Math.random() - 0.5) * 1.8;
        turnTimer = 0;
        nextTurn = 1500 + Math.random() * 2000;
      }
      let diff = targetAngle - angle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      angle += diff * 0.04;

      headX += Math.cos(angle) * speed;
      headY += Math.sin(angle) * speed;

      if (headX < wallM) {
        targetAngle = 0;
        headX = wallM;
      }
      if (headX > w - wallM) {
        targetAngle = Math.PI;
        headX = w - wallM;
      }
      if (headY < wallM) {
        targetAngle = Math.PI / 2;
        headY = wallM;
      }
      if (headY > h - wallM) {
        targetAngle = -Math.PI / 2;
        headY = h - wallM;
      }

      st.headX = headX;
      st.headY = headY;
      st.angle = angle;
      st.targetAngle = targetAngle;
      st.turnTimer = turnTimer;
      st.nextTurn = nextTurn;

      // Buffer shift (web exact).
      for (let i = Math.min(bufCount, bufLen - 1); i > 0; i--) {
        bx[i] = bx[i - 1]!;
        by[i] = by[i - 1]!;
      }
      bx[0] = headX;
      by[0] = headY;
      bufCount = Math.min(bufCount + 1, bufLen);
      st.bufCount = bufCount;
    };

    // ── Draw: segment walk + Skia picture record (economy visuals) ──────────
    const draw = (): void => {
      const w = sizeRef.current.width;
      const h = sizeRef.current.height;
      const buf = bufRef.current;
      const st = posRef.current;
      if (w < 2 || h < 2 || !buf || !st) return;

      const segR = G.segRBase * scale;
      const localStep = segR * G.stepRatio;

      const { bx, by } = buf;
      const headX = st.headX;
      const headY = st.headY;
      const angle = st.angle;
      const bufCount = st.bufCount;

      // ── Segment walk (web game-parity: seg 0 one step behind head, angles
      //    tail-ward — exactly where walkPathFixedStep places walked[0]). ──
      let segCount = 0;
      let cx = headX;
      let cy = headY;
      let srcIdx = 0;
      const advance = (dist: number): void => {
        let rem = dist;
        while (rem > 0 && srcIdx < bufCount - 1) {
          const dx = bx[srcIdx + 1]! - bx[srcIdx]!;
          const dy = by[srcIdx + 1]! - by[srcIdx]!;
          const len = Math.sqrt(dx * dx + dy * dy);
          if (len < 0.5) {
            srcIdx++;
            continue;
          }
          if (len >= rem) {
            cx = bx[srcIdx]! + (dx / len) * rem;
            cy = by[srcIdx]! + (dy / len) * rem;
            bx[srcIdx] = cx;
            by[srcIdx] = cy;
            rem = 0;
          } else {
            cx = bx[srcIdx + 1]!;
            cy = by[srcIdx + 1]!;
            rem -= len;
            srcIdx++;
          }
        }
      };

      advance(localStep);
      segsX[0] = cx;
      segsY[0] = cy;
      segsA[0] = Math.atan2(cy - headY, cx - headX);
      segCount = 1;
      for (let s = 1; s < segments && srcIdx < bufCount - 1; s++) {
        advance(localStep);
        segsX[s] = cx;
        segsY[s] = cy;
        segsA[s] = Math.atan2(cy - segsY[s - 1]!, cx - segsX[s - 1]!);
        segCount++;
      }

      // ── Record the Skia picture (economy mode — web exact visuals) ──
      const recorder = Skia.PictureRecorder();
      const canvas: SkCanvas = recorder.beginRecording(Skia.XYWHRect(0, 0, w, h));

      // Flat background (economy — no gradient/grid).
      canvas.drawPaint(fillPaint('#0e0e14'));

      // Body spine line (game renderer parity: 1.6× width, 0.85 alpha).
      if (segCount > 1) {
        const spine = Skia.PathBuilder.Make();
        spine.moveTo(headX, headY);
        for (let i = 0; i < segCount; i++) {
          spine.lineTo(segsX[i]!, segsY[i]!);
        }
        canvas.drawPath(spine.build(), strokePaint(colorList[0]!, segR * 1.6, 0.85, true));
      }

      // Body segments back-to-front.
      for (let i = segCount - 1; i >= 0; i--) {
        const px = segsX[i]!;
        const py = segsY[i]!;
        const segColor = colorList[i % colorList.length]!;
        const rMul = precomputedTaper[i]!;
        const r = segR * rMul;
        const segShape = resolveShapeStyle(bodyStyle, i);
        if (segShape === 'circle') {
          // Gradient-anchor fix: draw through a translate so the cached
          // local-space gradient lands on THIS segment (web per-segment
          // createRadialGradient parity). Without it every segment rendered
          // the clamped dark stop — solid color circles.
          canvas.save();
          canvas.translate(px, py);
          canvas.drawCircle(0, 0, r, gradPaintFor(segColor, r));
          canvas.restore();
        } else {
          drawSegmentShape(canvas, px, py, r, segsA[i]!, segShape, segColor);
        }
      }

      // Head (uniform taper → 1.0 scale, else 1.05 — game parity).
      const effectiveHeadScale = taperStyle === 'uniform' ? 1.0 : G.headScale;
      const hr = segR * effectiveHeadScale;
      const headCol = colorList[0]!;
      // Gradient-anchor fix (same as the body segments above)
      canvas.save();
      canvas.translate(headX, headY);
      canvas.drawCircle(0, 0, hr, gradPaintFor(headCol, hr));
      canvas.restore();

      // Eyes — no mouse on touch, so pupils sit centered (same as web when
      // the cursor never enters the canvas: lookDir = angle, shift = 0).
      const eyeOff = hr * G.eyeOff;
      const eyeR = hr * G.eyeR;
      const pupR = eyeR * G.pupR;
      const fwd = hr * G.eyeFwd;
      const perp = angle + Math.PI / 2;
      for (const side of [-1, 1]) {
        const ex = headX + Math.cos(angle) * fwd + Math.cos(perp) * eyeOff * side;
        const ey = headY + Math.sin(angle) * fwd + Math.sin(perp) * eyeOff * side;
        canvas.drawCircle(ex, ey, eyeR, fillPaint('#ffffff'));
        canvas.drawCircle(ex, ey, pupR, fillPaint('#111111'));
        canvas.drawCircle(
          ex - pupR * 0.3,
          ey - pupR * 0.35,
          pupR * 0.3,
          fillPaint('#ffffff', G.highlight),
        );
      }

      const pic = recorder.finishRecordingAsPicture();
      if (swapPictureOnSurface(surfaceRef.current, pic)) {
        const prev = pictureRef.current;
        pictureRef.current = pic;
        if (prev && prev !== pic) (prev as { dispose?: () => void }).dispose?.();
      } else {
        (pic as { dispose?: () => void }).dispose?.();
      }
    };

    // Init + pre-simulate buffer (web exact — fully formed snake on frame 1).
    const ensureInit = (): void => {
      const w = sizeRef.current.width;
      const h = sizeRef.current.height;
      if (w < 2 || h < 2) return;

      const segR = G.segRBase * scale;
      const localStep = segR * G.stepRatio;
      const wallM = Math.max(segR + 5, Math.min(w, h) * 0.3);
      const entriesPerSeg = Math.ceil(localStep / speed) + 2;
      const headPad = entriesPerSeg + 2;
      const bufLen = segments * Math.min(entriesPerSeg * 2, 24) + headPad;

      if (!bufRef.current || prevSegRef.current !== segments) {
        bufRef.current = { bx: new Float64Array(bufLen), by: new Float64Array(bufLen) };
        posRef.current = null;
        prevSegRef.current = segments;
      }

      if (!posRef.current || !posRef.current.initialized) {
        const rng = seededRandom(instanceSeed);
        const initAngle = rng() * Math.PI * 2;
        const offsetX = (rng() - 0.5) * w * 0.4;
        const offsetY = (rng() - 0.5) * h * 0.4;
        const startX = Math.max(wallM, Math.min(w - wallM, w * 0.5 + offsetX));
        const startY = Math.max(wallM, Math.min(h - wallM, h * 0.5 + offsetY));

        posRef.current = {
          headX: startX,
          headY: startY,
          angle: initAngle,
          targetAngle: initAngle + (rng() - 0.5) * 1.5,
          turnTimer: rng() * 1500,
          nextTurn: 1500 + rng() * 2000,
          bufCount: 0,
          initialized: true,
        };

        const { bx, by } = bufRef.current!;
        const preRng = seededRandom(instanceSeed + 7919);
        let sx = startX;
        let sy = startY;
        let sa = initAngle;
        let sta = posRef.current.targetAngle;
        let stTimer = posRef.current.turnTimer;
        let stNext = posRef.current.nextTurn;
        for (let f = 0; f < bufLen; f++) {
          stTimer += 16;
          if (stTimer > stNext) {
            sta = sa + (preRng() - 0.5) * 1.8;
            stTimer = 0;
            stNext = 1500 + preRng() * 2000;
          }
          let d = sta - sa;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          sa += d * 0.04;
          sx += Math.cos(sa) * speed;
          sy += Math.sin(sa) * speed;
          if (sx < wallM) {
            sta = 0;
            sx = wallM;
          }
          if (sx > w - wallM) {
            sta = Math.PI;
            sx = w - wallM;
          }
          if (sy < wallM) {
            sta = Math.PI / 2;
            sy = wallM;
          }
          if (sy > h - wallM) {
            sta = -Math.PI / 2;
            sy = h - wallM;
          }
          bx[f] = sx;
          by[f] = sy;
        }
        posRef.current.headX = sx;
        posRef.current.headY = sy;
        posRef.current.angle = sa;
        posRef.current.targetAngle = sta;
        posRef.current.turnTimer = stTimer;
        posRef.current.nextTurn = stNext;
        posRef.current.bufCount = bufLen;
      }
    };

    // Fixed-step 60Hz loop — time-correct at ANY display refresh rate.
    // HIGH-REFRESH FIX (2026-12-03): the movement above is FRAME-based (web
    // code tuned for 60Hz). On 90/120Hz devices rAF fires 1.5-2× more often
    // → the snake moved 1.5-2× too fast ("skins/lab previews too fast, while
    // premium shop is perfect" — premium cards use the time-based
    // DemoShopPreview). Fix: accumulate the REAL elapsed time and run the
    // exact web per-frame movement as fixed 16.667ms virtual steps.
    // 60Hz behavior unchanged; GPU load unchanged (draw parity = every 2nd
    // virtual frame, the web economy mode; skipped ticks draw nothing).
    const STEP_MS = 1000 / 60;
    const loop = (ts: number): void => {
      if (!runningRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      const last = lastTsRef.current;
      lastTsRef.current = ts;
      // SHOP-PERF FIX: off-screen → skip entirely (no movement sim, no draw,
      // no picture record) — web IntersectionObserver parity. The rAF chain
      // stays alive so the card animates again the moment it scrolls in.
      const vis = visRef.current;
      if (vis && !vis.visible) {
        accRef.current = 0; // fresh accumulation on resume — no catch-up burst
        return;
      }
      ensureInit();
      if (!bufRef.current || !posRef.current) return;
      let dtMs = last ? ts - last : STEP_MS;
      if (dtMs < 0) dtMs = 0;
      if (dtMs > 50) dtMs = 50; // jank clamp → max ~3 catch-up steps
      accRef.current += dtMs;
      let steps = 0;
      while (accRef.current >= STEP_MS && steps < 4) {
        accRef.current -= STEP_MS;
        frameRef.current++;
        moveStep();
        steps++;
      }
      accRef.current = Math.min(accRef.current, STEP_MS); // drop backlog beyond the cap
      if (steps > 0 && frameRef.current % 2 === 0) draw();
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      runningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      const prev = pictureRef.current;
      pictureRef.current = null;
      prev?.dispose?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorKey, bodyStyle, taperStyle, segments, speed, scale, instanceSeed]);

  return (
    <View style={styles.fill} pointerEvents="none">
      <SkiaPictureView
        ref={surfaceRef}
        style={StyleSheet.absoluteFill}
        onLayout={(e) => {
          sizeRef.current = {
            width: e.nativeEvent.layout.width,
            height: e.nativeEvent.layout.height,
          };
        }}
      />
    </View>
  );
}

interface SnakePosState {
  headX: number;
  headY: number;
  angle: number;
  targetAngle: number;
  turnTimer: number;
  nextTurn: number;
  bufCount: number;
  initialized: boolean;
}

// Reusable per-frame segment buffers (web _segs pattern — no hot-loop allocs).
const _MAX_PREVIEW_SEGS = 64;
const segsX = new Float64Array(_MAX_PREVIEW_SEGS);
const segsY = new Float64Array(_MAX_PREVIEW_SEGS);
const segsA = new Float64Array(_MAX_PREVIEW_SEGS);

// setPicture / SkiaViewApi swap — the SAME shared helper the game screens
// use (touch-input.ts swapPictureOnSurface), so the surface behaves
// identically on web and native.

const styles = StyleSheet.create({
  fill: { alignSelf: 'stretch', height: '100%', width: '100%', overflow: 'hidden' },
});
