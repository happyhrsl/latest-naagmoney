// ============================================================================
// ShopSnakePreview.web.tsx — WEB variant: Canvas-2D live snake preview.
// ============================================================================
// On web the shop renders ~60+ preview canvases; RN Skia's WebGL-backed
// SkiaPictureView would need one WebGL context per card and browsers evict
// contexts beyond ~8-16, leaving white boxes. The website's own shop previews
// use Canvas-2D getContext('2d') for exactly this reason — so this variant is
// a 1:1 port of the website's GameSnakePreview (game-snake-preview.tsx,
// economy mode) with the SAME Canvas-2D drawing commands, giving pixel-ident
// previews. The native variant (ShopSnakePreview.tsx) draws the identical
// visual through RN Skia.
// ============================================================================

import React, { useEffect, useRef } from 'react';
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/game/config';
import { lightenHex, darkenHex } from '@/lib/game/snake-paints';
import { isNeonSkinId, getNeonSkin, type NeonSkinDef } from '@/lib/game/neon-serpents';
import { drawNeonSkinPreviewToCanvas } from '@/lib/game/neon-preview';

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
  segRBase: SNAKE_RADIUS * CAMERA_BASE_ZOOM, // 6.3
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

// ─── Segment shapes (web drawSegmentShape vocabulary) ────────────────────────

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

function starPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  or: number,
  ir: number,
  angle: number,
): void {
  const points = 5;
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? or : ir;
    const a = angle + i * step - Math.PI / 2;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function hexPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  angle: number,
): void {
  for (let i = 0; i < 6; i++) {
    const a = angle + (Math.PI / 3) * i;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Web drawSegmentShape (cosmetics-utils.ts:451-575) — no glow in previews. */
function drawSegmentShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  angle: number,
  shape: SegShape,
  color: string,
): void {
  const r = Math.max(radius, 1);
  if (shape === 'ring') {
    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.1);
    grad.addColorStop(0, lightenHex(color, 0.3));
    grad.addColorStop(0.6, color);
    grad.addColorStop(1, darkenHex(color, 0.3));
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.25;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.1);
  grad.addColorStop(0, lightenHex(color, 0.3));
  grad.addColorStop(0.6, color);
  grad.addColorStop(1, darkenHex(color, 0.3));
  ctx.fillStyle = grad;
  ctx.beginPath();

  const perpAngle = angle + Math.PI / 2;
  const backAngle = angle + Math.PI;
  switch (shape) {
    case 'circle':
      ctx.arc(x, y, r, 0, Math.PI * 2);
      break;
    case 'spike':
      ctx.moveTo(x + Math.cos(angle) * r * 1.6, y + Math.sin(angle) * r * 1.6);
      ctx.lineTo(x + Math.cos(perpAngle) * r * 1.0, y + Math.sin(perpAngle) * r * 1.0);
      ctx.lineTo(x + Math.cos(backAngle) * r * 0.3, y + Math.sin(backAngle) * r * 0.3);
      ctx.lineTo(x + Math.cos(perpAngle + Math.PI) * r * 1.0, y + Math.sin(perpAngle + Math.PI) * r * 1.0);
      ctx.closePath();
      break;
    case 'square': {
      const fwd = r * 1.15;
      const side = r * 0.85;
      ctx.moveTo(x + Math.cos(angle) * fwd, y + Math.sin(angle) * fwd);
      ctx.lineTo(x + Math.cos(perpAngle) * side, y + Math.sin(perpAngle) * side);
      ctx.lineTo(x + Math.cos(backAngle) * fwd * 0.85, y + Math.sin(backAngle) * fwd * 0.85);
      ctx.lineTo(x + Math.cos(perpAngle + Math.PI) * side, y + Math.sin(perpAngle + Math.PI) * side);
      ctx.closePath();
      break;
    }
    case 'diamond': {
      const fwd = r * 1.4;
      const side = r * 0.8;
      ctx.moveTo(x + Math.cos(angle) * fwd, y + Math.sin(angle) * fwd);
      ctx.lineTo(x + Math.cos(perpAngle) * side, y + Math.sin(perpAngle) * side);
      ctx.lineTo(x + Math.cos(backAngle) * fwd * 0.6, y + Math.sin(backAngle) * fwd * 0.6);
      ctx.lineTo(x + Math.cos(perpAngle + Math.PI) * side, y + Math.sin(perpAngle + Math.PI) * side);
      ctx.closePath();
      break;
    }
    case 'star':
      starPath(ctx, x, y, r * 1.3, r * 0.55, angle);
      break;
    case 'hexagon':
      hexPath(ctx, x, y, r * 1.3, angle);
      break;
    case 'triangle':
      ctx.moveTo(x + Math.cos(angle) * r * 1.5, y + Math.sin(angle) * r * 1.5);
      ctx.lineTo(x + Math.cos(perpAngle) * r * 0.9, y + Math.sin(perpAngle) * r * 0.9);
      ctx.lineTo(x + Math.cos(perpAngle + Math.PI) * r * 0.9, y + Math.sin(perpAngle + Math.PI) * r * 0.9);
      ctx.closePath();
      break;
  }
  ctx.fill();
}

// ─── Component ────────────────────────────────────────────────────────────────

export interface ShopSnakePreviewProps {
  colors: string[];
  bodyStyle?: string;
  taperStyle?: string;
  segments?: number;
  speed?: number;
  scale?: number;
  seed?: string;
  /** Canvas attribute size — web lab preview uses 480×100 (LIVE-DOM),
   *  gallery/inventory keep the site's 320×80 space. */
  canvasW?: number;
  canvasH?: number;
  /** Web GameSnakePreview `economy` — flat #0e0e14 bg + dpr 1 (shop card
   *  thumbnails). NeonSkinCard passes true; lab/hero previews omit it. */
  economy?: boolean;
}

/**
 * NEON SERPENTS (2026-12-13, 893 skins): neon catalog ids (ns-* / nsx-*) render
 * through the FAITHFUL neon pipeline — S2's drawNeonSkinPreviewToCanvas (the
 * web GameSnakePreview resolves getNeonSkin(skinId) → drawNeonSnake). Old
 * catalog ids keep the exact Canvas-2D preset renderer below.
 */
export function ShopSnakePreview(props: ShopSnakePreviewProps) {
  const neonSkin =
    props.seed && isNeonSkinId(props.seed) ? getNeonSkin(props.seed) : undefined;
  if (neonSkin) {
    return createElement(NeonSkinPreviewCanvas, {
      skin: neonSkin,
      canvasW: props.canvasW,
      canvasH: props.canvasH,
      economy: props.economy,
      scale: props.scale,
      speed: props.speed,
    });
  }
  return createElement(ClassicSnakePreview, props);
}

/** Web GameSnakePreview economy cadence: shop card thumbnails redraw at
 *  ~18fps (55ms min interval, game-snake-preview.tsx:282). */
const NEON_PREVIEW_MIN_INTERVAL_MS = 55;

// Shared rAF coordinator for ALL neon card previews (website
// game-snake-preview.tsx:83-110 _previewSubs pattern) — N visible cards cost
// ONE rAF loop, and off-screen cards (IO-gated) never tick.
const _neonSubs = new Set<(ts: number) => void>();
let _neonRafId = 0;

function runSharedNeonFrame(ts: number): void {
  _neonRafId = 0;
  if (_neonSubs.size > 0) {
    for (const cb of _neonSubs) cb(ts);
  }
  if (_neonSubs.size > 0) {
    _neonRafId = requestAnimationFrame(runSharedNeonFrame);
  }
}

function subscribeNeonLoop(cb: (ts: number) => void): void {
  _neonSubs.add(cb);
  if (!_neonRafId) {
    _neonRafId = requestAnimationFrame(runSharedNeonFrame);
  }
}

function unsubscribeNeonLoop(cb: (ts: number) => void): void {
  _neonSubs.delete(cb);
  if (_neonSubs.size === 0 && _neonRafId) {
    cancelAnimationFrame(_neonRafId);
    _neonRafId = 0;
  }
}

/**
 * Neon skin canvas (web-export path) — S2's drawNeonSkinPreviewToCanvas
 * paints the full card frame (background + neon snake) straight into the
 * Canvas-2D context each economy tick. Loop pattern matches the classic
 * renderer: rAF chain + IntersectionObserver pause when off-screen.
 * Exported for DemoShopPreview.web (defensive neon routing).
 */
export function NeonSkinPreviewCanvas({
  skin,
  canvasW,
  canvasH,
  economy,
  scale,
  speed,
}: {
  skin: NeonSkinDef;
  canvasW?: number;
  canvasH?: number;
  /** Web GameSnakePreview economy (flat bg + dpr 1) — shop cards pass true. */
  economy?: boolean;
  /** Web GameSnakePreview scale (NeonSkinCard passes 0.8; default 1). */
  scale?: number;
  /** Web GameSnakePreview speed (NeonSkinCard passes 1.2; default 1.2). */
  speed?: number;
}) {
  const W = canvasW ?? 320;
  const H = canvasH ?? 80;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef(0);
  const runningRef = useRef(true);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    runningRef.current = true;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(W * dpr));
    c.height = Math.max(1, Math.round(H * dpr));

    // WEB EXPORT — ANIMATED, IO-GATED (website parity, re-enabled 2026-12-19).
    //
    // The website's GameSnakePreview animates every card through a SHARED rAF
    // loop, gated by IntersectionObserver to visible cards only, at the
    // economy cadence (~18fps / 55ms min interval). The previous port painted
    // ONE static frame per visibility-enter ("software rasterizer" concern);
    // the user report "previews don't move like the website" is exactly that.
    // The shared loop + IO gate + 55ms throttle bounds the cost to the 5-10
    // cards actually on screen — the same bound the website lives with.
    let visible = false;
    let lastDrawMs = 0;
    const drawTick = (ts: number, force = false): void => {
      if (!runningRef.current) return;
      if (!force && ts - lastDrawMs < NEON_PREVIEW_MIN_INTERVAL_MS) return;
      lastDrawMs = ts;
      if (typeof document !== 'undefined' && document.hidden) return;
      drawNeonSkinPreviewToCanvas(c, skin, performance.now(), { economy, scale, speed });
    };
    const tickCb = (ts: number): void => {
      if (visible) drawTick(ts, false);
    };

    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (entries) => {
              const nowVisible = entries.some((e) => e.isIntersecting);
              if (nowVisible === visible) return;
              visible = nowVisible;
              if (visible) {
                drawTick(performance.now(), true);
                subscribeNeonLoop(tickCb);
              } else {
                unsubscribeNeonLoop(tickCb);
              }
            },
            { rootMargin: '80px', threshold: 0.0 },
          )
        : null;
    if (observer) observer.observe(c);
    else {
      // no IO support → animate immediately (draw first frame now)
      drawTick(performance.now(), true);
      subscribeNeonLoop(tickCb);
    }

    return () => {
      runningRef.current = false;
      unsubscribeNeonLoop(tickCb);
      observer?.disconnect();
    };
  }, [skin, W, H]);

  return createElement(
    View,
    { style: styles.fill, pointerEvents: 'none' },
    createElement('canvas', {
      ref: canvasRef,
      style: {
        display: 'block',
        width: '100%',
        height: '100%',
        borderRadius: 10,
      },
    }),
  );
}

function ClassicSnakePreview({
  colors,
  bodyStyle = 'smooth',
  taperStyle = 'natural',
  segments = 18,
  speed = 1.2,
  scale = 0.8,
  seed,
  canvasW,
  canvasH,
}: ShopSnakePreviewProps) {
  // RN-web renders <View> as a div; the raw <canvas> child is handled by the
  // browser directly (this file only ships to the web platform). The sim runs
  // in the website's exact 320×80 coordinate space — the CSS-scaled canvas
  // stretches identically to the website (canvas attrs 320×80, width:100%).
  const W = canvasW ?? 320;
  const H = canvasH ?? 80;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef(0);
  const runningRef = useRef(true);

  const posRef = useRef<SnakePosState | null>(null);
  const bufRef = useRef<{ bx: Float64Array; by: Float64Array } | null>(null);
  const prevSegRef = useRef(segments);

  const colorList = colors.length > 0 ? colors : ['#22c55e'];
  const colorKey = colorList.join('|');
  const instanceSeed = hashString(seed ?? colorKey);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    runningRef.current = true;
    posRef.current = null;

    const dpr = window.devicePixelRatio || 1;
    const width = W;
    const height = H;
    c.width = Math.max(1, Math.round(width * dpr));
    c.height = Math.max(1, Math.round(height * dpr));
    const ctx = c.getContext('2d', { alpha: false }) as CanvasRenderingContext2D | null;
    if (!ctx) return;

    // Segment radius + step (web exact).
    const segR = G.segRBase * scale;
    const localStep = segR * G.stepRatio;
    const entriesPerSeg = Math.ceil(localStep / speed) + 2;
    const headPad = entriesPerSeg + 2;
    const bufLen = segments * Math.min(entriesPerSeg * 2, 24) + headPad;

    // Allocate buffer.
    if (!bufRef.current || prevSegRef.current !== segments) {
      bufRef.current = { bx: new Float64Array(bufLen), by: new Float64Array(bufLen) };
      posRef.current = null as SnakePosState | null;
      prevSegRef.current = segments;
    }
    const { bx, by } = bufRef.current;

    // Init + PRE-SIMULATE the buffer (web exact — fully formed snake frame 1).
    if (!posRef.current || !posRef.current.initialized) {
      const wallM = Math.max(segR + 5, Math.min(width, height) * 0.3);
      const rng = seededRandom(instanceSeed);
      const initAngle = rng() * Math.PI * 2;
      const offsetX = (rng() - 0.5) * width * 0.4;
      const offsetY = (rng() - 0.5) * height * 0.4;
      const startX = Math.max(wallM, Math.min(width - wallM, width * 0.5 + offsetX));
      const startY = Math.max(wallM, Math.min(height - wallM, height * 0.5 + offsetY));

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
        if (sx > width - wallM) {
          sta = Math.PI;
          sx = width - wallM;
        }
        if (sy < wallM) {
          sta = Math.PI / 2;
          sy = wallM;
        }
        if (sy > height - wallM) {
          sta = -Math.PI / 2;
          sy = height - wallM;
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

    // Pre-compute lighten/darken for all unique colors (web labColorMap).
    const labColorMap = new Map<string, { light: string; dark: string }>();
    {
      const seen = new Set<string>();
      for (const col of colorList) {
        if (!seen.has(col)) {
          seen.add(col);
          labColorMap.set(col, { light: lightenHex(col, G.lighten), dark: darkenHex(col, G.darken) });
        }
      }
    }

    // Pre-compute taper radii (web precomputedTaper).
    const precomputedTaper = new Float64Array(segments);
    for (let i = 0; i < segments; i++) {
      precomputedTaper[i] = computeTaperRadius(i, segments, taperStyle);
    }

    const headLightCol = lightenHex(colorList[0]!, G.lighten);
    const headDarkCol = darkenHex(colorList[0]!, G.darken);

    // Taper uniform → head matches body size (web effectiveHeadScale).
    const effectiveHeadScale = taperStyle === 'uniform' ? 1.0 : G.headScale;
    const hr = segR * effectiveHeadScale;

    // Reusable segment arrays (web _segs pattern).
    const segsX = new Float64Array(segments);
    const segsY = new Float64Array(segments);
    const segsA = new Float64Array(segments);

    let frame = 0;
    const loop = (): void => {
      if (!runningRef.current) return;
      const st = posRef.current;
      if (!st) return;
      const width = W;
      const height = H;
      const wallM = Math.max(segR + 5, Math.min(width, height) * 0.3);

      // ── Movement (web exact) ──
      let headX = st.headX;
      let headY = st.headY;
      let angle = st.angle;
      let targetAngle = st.targetAngle;
      let turnTimer = st.turnTimer;
      let nextTurn = st.nextTurn;
      let bufCount = st.bufCount;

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
      if (headX > width - wallM) {
        targetAngle = Math.PI;
        headX = width - wallM;
      }
      if (headY < wallM) {
        targetAngle = Math.PI / 2;
        headY = wallM;
      }
      if (headY > height - wallM) {
        targetAngle = -Math.PI / 2;
        headY = height - wallM;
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

      // Economy frame skip — draw every 2nd frame (web exact).
      frame++;
      const shouldDraw = frame % 2 === 0;
      if (!shouldDraw) {
        animRef.current = requestAnimationFrame(loop);
        return;
      }

      // ── Segment walk (web game-parity — seg 0 one step behind head,
      //    angles tail-ward, exactly like walkPathFixedStep in-game) ──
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

      // ── Draw (economy mode — web exact commands) ──
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0e0e14';
      ctx.fillRect(0, 0, width, height);

      // Body spine line (game renderer parity: 1.6× width, 0.85 alpha).
      if (segCount > 1) {
        ctx.save();
        ctx.strokeStyle = colorList[0]!;
        ctx.lineWidth = segR * 1.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(headX, headY);
        for (let i = 0; i < segCount; i++) {
          ctx.lineTo(segsX[i]!, segsY[i]!);
        }
        ctx.stroke();
        ctx.restore();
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
          const cm = labColorMap.get(segColor);
          const grad = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
          grad.addColorStop(0, cm ? cm.light : lightenHex(segColor, G.lighten));
          grad.addColorStop(G.lightenStop, segColor);
          grad.addColorStop(1, cm ? cm.dark : darkenHex(segColor, G.darken));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          drawSegmentShape(ctx, px, py, r, segsA[i]!, segShape, segColor);
        }
      }

      // Head (web exact gradient).
      {
        const hg = ctx.createRadialGradient(
          headX - hr * 0.3,
          headY - hr * 0.3,
          hr * 0.05,
          headX,
          headY,
          hr,
        );
        hg.addColorStop(0, headLightCol);
        hg.addColorStop(G.lightenStop, colorList[0]!);
        hg.addColorStop(1, headDarkCol);
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(headX, headY, hr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eyes — no cursor on touch, pupils centered (web no-mouse behavior).
      {
        const eyeOff = hr * G.eyeOff;
        const eyeR = hr * G.eyeR;
        const pupR = eyeR * G.pupR;
        const fwd = hr * G.eyeFwd;
        const perp = angle + Math.PI / 2;
        for (const side of [-1, 1]) {
          const ex = headX + Math.cos(angle) * fwd + Math.cos(perp) * eyeOff * side;
          const ey = headY + Math.sin(angle) * fwd + Math.sin(perp) * eyeOff * side;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#111111';
          ctx.beginPath();
          ctx.arc(ex, ey, pupR, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,255,255,${G.highlight})`;
          ctx.beginPath();
          ctx.arc(ex - pupR * 0.3, ey - pupR * 0.35, pupR * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      animRef.current = requestAnimationFrame(loop);
    };

    // Off-screen pause — the website's own IntersectionObserver behavior
    // (game-snake-preview.tsx): cards scrolled out of the viewport stop
    // simulating entirely. Without this, 60+ simultaneous loops wedge
    // low-power devices — the site pauses them for the same reason.
    let isVisible = true;
    let observer: IntersectionObserver | null = null;
    const resumeIfVisible = (): void => {
      if (isVisible && runningRef.current && !animRef.current) {
        animRef.current = requestAnimationFrame(loop);
      }
    };
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        ([entry]) => {
          isVisible = !!entry.isIntersecting;
          if (!isVisible && animRef.current) {
            cancelAnimationFrame(animRef.current);
            animRef.current = 0;
          }
          resumeIfVisible();
        },
        { threshold: 0.0 },
      );
      observer.observe(c);
    }

    animRef.current = requestAnimationFrame(loop);

    return () => {
      runningRef.current = false;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorKey, bodyStyle, taperStyle, segments, speed, scale, instanceSeed]);

  return createElement(
    View,
    { style: styles.fill, pointerEvents: 'none' },
    createElement('canvas', {
      ref: canvasRef,
      style: {
        display: 'block',
        width: '100%',
        height: '100%',
        borderRadius: 10,
      },
    }),
  );
}

const styles = StyleSheet.create({
  fill: { alignSelf: 'stretch', flex: 1, overflow: 'hidden' },
});

// JSX is unused in this file (raw canvas via createElement — RN types don't
// declare the 'canvas' intrinsic element).
export default ShopSnakePreview;
