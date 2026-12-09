// ============================================================================
// BackgroundSwatchPreview.tsx — WYSIWYG arena-background swatch (Skia)
// ============================================================================
// 1:1 port of the website's shop swatch painter (venom-arena-client
// src/lib/snake/backgrounds.ts: drawBackgroundSample → drawBackgroundBase +
// drawBackgroundPattern at a fixed fake camera {x:0,y:0,zoom:0.4}).
// The web draws with Canvas2D; the same geometry is emitted here as Skia
// rects/lines/circles/hexes with identical spacing, alpha and DPR-normalized
// stroke widths — the card shows exactly what the arena renders.
//
// Theme specs (base gradient + pattern type/rgb/opacity/size) live in
// web-theme-specs.ts, parsed VERBATIM from the website source so all 58
// themes render their true gameplay texture.
// ============================================================================

import React, { useEffect, useMemo, useRef } from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import {
  Skia,
  SkiaPictureView,
  PaintStyle,
  TileMode,
  type SkCanvas,
  type SkPicture,
  type SkPaint,
  type SkPath,
} from '@shopify/react-native-skia';
import { swapPictureOnSurface } from '@/lib/game/touch-input';

// ─── Web theme spec (verbatim from venom-arena-client backgrounds.ts) ────────

export interface WebPatternSpec {
  type: 'grid' | 'pinstripe' | 'dunes' | 'dots' | 'hex' | 'stars' | 'none';
  rgb?: string;
  opacity?: number;
  glowRgb?: string;
  glowOpacity?: number;
  size?: number;
  /** NEON SERPENTS hex tiles: cell fill tint 'r,g,b' (drawn UNDER the stroke) */
  fillRgb?: string;
  fillOpacity?: number;
}

export interface WebThemeSpec {
  id: string;
  name: string;
  category: 'light' | 'dark' | 'vibrant';
  baseType: 'solid' | 'linear' | 'radial';
  baseColors: string[];
  pattern: WebPatternSpec;
  accentRgb: string;
}

// Web globals.css heritage: the classic gameplay grid is 100 world px.
const ARENA_GRID_SIZE = 100;
/** Web drawBackgroundSample fixed fake camera (backgrounds.ts:868). */
const SAMPLE_ZOOM = 0.4;

function dpr(): number {
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
}

/** Deterministic 0..1 hash for star jitter (backgrounds.ts:hash2). */
function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function skColor(cssColor: string) {
  return Skia.Color(cssColor);
}

function buildBasePaint(theme: WebThemeSpec, w: number, h: number) {
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Fill);
  const colors = theme.baseColors;
  if (theme.baseType === 'solid' || colors.length < 2) {
    paint.setColor(skColor(colors[0] ?? '#0a0a0f'));
    return paint;
  }
  if (theme.baseType === 'linear') {
    // web: createLinearGradient(0,0,0,h) — vertical c0 → c1
    paint.setShader(
      Skia.Shader.MakeLinearGradient(
        { x: 0, y: 0 },
        { x: 0, y: h },
        [skColor(colors[0]), skColor(colors[1])],
        [0, 1],
        TileMode.Clamp,
      ),
    );
    return paint;
  }
  // radial — web: createRadialGradient(w/2,h/2,0, w/2,h/2, diag/2)
  const r = Math.sqrt(w * w + h * h) / 2;
  paint.setShader(
    Skia.Shader.MakeRadialGradient(
      { x: w / 2, y: h / 2 },
      r,
      [skColor(colors[0]), skColor(colors[1])],
      [0, 1],
      TileMode.Clamp,
    ),
  );
  return paint;
}

interface StrokePath {
  path: SkPath;
  color: string;
  width: number;
}
interface FillPath {
  path: SkPath;
  color: string;
}

function buildSwatchPaths(theme: WebThemeSpec, w: number, h: number) {
  const zoom = SAMPLE_ZOOM;
  const dp = dpr();
  const p = theme.pattern;
  const patternStyle = p.rgb ? `rgba(${p.rgb},${p.opacity ?? 0.08})` : '';
  const glowStyle = p.glowRgb
    ? `rgba(${p.glowRgb},${p.glowOpacity ?? (p.opacity ?? 0.08) * 0.6})`
    : undefined;
  const lines: StrokePath[] = [];
  const fills: FillPath[] = [];

  // world→screen (camera 0,0): s = v/2 + wx*zoom (backgrounds.ts withWorldTransform)
  const sx = (wx: number) => w / 2 + wx * zoom;
  const sy = (wy: number) => h / 2 + wy * zoom;
  const world = {
    left: -w / (2 * zoom),
    right: w / (2 * zoom),
    top: -h / (2 * zoom),
    bottom: h / (2 * zoom),
  };

  // drawLinesPattern (backgrounds.ts:631): world-locked square/vertical lines,
  // pixel-snapped to device pixels; optional wide+faint neon glow pass.
  const addLines = (
    spacingWorld: number,
    style: string,
    verticalOnly: boolean,
    glow?: string,
  ) => {
    const zoomed = spacingWorld * zoom;
    if (zoomed < (verticalOnly ? 14 : 4)) return;
    const mk = (glowPass: boolean) => {
      const path = Skia.PathBuilder.Make();
      let offsetX = (w / 2) % zoomed;
      if (offsetX < 0) offsetX += zoomed;
      for (let x = offsetX; x < w; x += zoomed) {
        const ix = Math.round(x + 0.5);
        path.moveTo(ix, 0);
        path.lineTo(ix, h);
      }
      if (!glowPass && !verticalOnly) {
        let offsetY = (h / 2) % zoomed;
        if (offsetY < 0) offsetY += zoomed;
        for (let y = offsetY; y < h; y += zoomed) {
          const iy = Math.round(y + 0.5);
          path.moveTo(0, iy);
          path.lineTo(w, iy);
        }
      }
      return path.build();
    };
    if (glow) lines.push({ path: mk(true), color: glow, width: 3 / dp });
    lines.push({ path: mk(false), color: style, width: 1 / dp });
  };

  switch (p.type) {
    case 'grid':
      addLines(p.size ?? ARENA_GRID_SIZE, patternStyle, false, glowStyle);
      break;
    case 'pinstripe':
      addLines(p.size ?? ARENA_GRID_SIZE, patternStyle, true);
      break;
    case 'dots': {
      const size = p.size ?? 90;
      if (size * zoom >= 14) {
        const path = Skia.PathBuilder.Make();
        const r = 1.4 / zoom; // ≈1.4 screen px regardless of zoom
        for (let ix = Math.floor(world.left / size); ix <= Math.floor(world.right / size); ix++) {
          for (let iy = Math.floor(world.top / size); iy <= Math.floor(world.bottom / size); iy++) {
            const cx = sx(ix * size);
            const cy = sy(iy * size);
            path.addOval({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 }, false, 0);
          }
        }
        fills.push({ path: path.build(), color: patternStyle });
      }
      break;
    }
    case 'hex': {
      const R = (p.size ?? 120) / 2;
      const wStep = R * Math.sqrt(3);
      const hStep = R * 1.5;
      if (wStep * zoom >= 12) {
        const path = Skia.PathBuilder.Make();
        for (let row = Math.floor(world.top / hStep); row <= Math.floor(world.bottom / hStep); row++) {
          const cy = row * hStep;
          const offset = row & 1 ? wStep / 2 : 0;
          const col0 = Math.floor((world.left - offset) / wStep);
          const col1 = Math.floor((world.right - offset) / wStep);
          for (let col = col0; col <= col1; col++) {
            const cx = col * wStep + offset;
            for (let v = 0; v < 6; v++) {
              const a = (Math.PI / 3) * v;
              const vx = sx(cx + R * Math.cos(a));
              const vy = sy(cy + R * Math.sin(a));
              if (v === 0) path.moveTo(vx, vy);
              else path.lineTo(vx, vy);
            }
            path.close();
          }
        }
        // NEON SERPENTS: cell fill under the bevel stroke (WYSIWYG parity
        // with the live bg-neon-hex floor).
        const skPath = path.build();
        if (p.fillRgb) {
          fills.push({
            path: skPath,
            color: `rgba(${p.fillRgb},${p.fillOpacity ?? 1})`,
          });
        }
        lines.push({ path: skPath, color: patternStyle, width: 1 / dp / zoom });
      }
      break;
    }
    case 'dunes': {
      const size = p.size ?? 150;
      if (size * zoom >= 26) {
        const path = Skia.PathBuilder.Make();
        const lambda = size * 1.9;
        const amp = size * 0.22;
        const stepX = size / 6;
        for (let row = Math.floor(world.top / size); row <= Math.floor(world.bottom / size); row++) {
          const baseY = row * size;
          const startX = Math.floor(world.left / stepX) * stepX;
          for (let x = startX; x <= world.right + stepX; x += stepX) {
            const y = baseY + Math.sin(x / lambda + row * 1.7) * amp;
            const px = sx(x);
            const py = sy(y);
            if (x === startX) path.moveTo(px, py);
            else path.lineTo(px, py);
          }
        }
        lines.push({ path: path.build(), color: patternStyle, width: 2 / dp / zoom });
      }
      break;
    }
    case 'stars': {
      const baseSize = p.size ?? 170;
      const passes = [
        { size: baseSize, rgb: p.rgb!, alpha: p.opacity ?? 0.3, rBase: 0.9 },
        {
          size: baseSize * 2.1,
          rgb: p.glowRgb ?? p.rgb!,
          alpha: p.glowOpacity ?? (p.opacity ?? 0.3) * 0.7,
          rBase: 0.6,
        },
      ];
      for (const pass of passes) {
        const cols = Math.ceil((world.right - world.left) / pass.size) + 1;
        const rows = Math.ceil((world.bottom - world.top) / pass.size) + 1;
        if (cols * rows > 600) continue;
        const path = Skia.PathBuilder.Make();
        for (let ix = Math.floor(world.left / pass.size); ix <= Math.floor(world.right / pass.size); ix++) {
          for (let iy = Math.floor(world.top / pass.size); iy <= Math.floor(world.bottom / pass.size); iy++) {
            const wx = (ix + hash2(ix, iy)) * pass.size;
            const wy = (iy + hash2(iy * 7 + 13, ix * 5 + 3)) * pass.size;
            const px = sx(wx);
            const py = sy(wy);
            if (px < -2 || px > w + 2 || py < -2 || py > h + 2) continue;
            const r = pass.rBase + hash2(ix + 31, iy + 17) * 0.9;
            path.addOval({ x: px - r, y: py - r, width: r * 2, height: r * 2 }, false, 0);
          }
        }
        fills.push({ path: path.build(), color: `rgba(${pass.rgb},${pass.alpha})` });
      }
      break;
    }
    case 'none':
    default:
      break;
  }
  return { lines, fills };
}

function buildPicture(theme: WebThemeSpec, w: number, h: number): SkPicture {
  const recorder = Skia.PictureRecorder();
  const canvas: SkCanvas = recorder.beginRecording(Skia.XYWHRect(0, 0, w, h));

  // Base (web drawBackgroundBase): solid / vertical linear / centered radial.
  canvas.drawPaint(buildBasePaint(theme, w, h));

  const { lines, fills } = buildSwatchPaths(theme, w, h);
  for (const f of fills) {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setColor(Skia.Color(f.color));
    canvas.drawPath(f.path, p);
  }
  for (const l of lines) {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeWidth(l.width);
    p.setColor(Skia.Color(l.color));
    canvas.drawPath(l.path, p);
  }
  const pic = recorder.finishRecordingAsPicture();
  return pic;
}

export function BackgroundSwatchPreview({
  theme,
  width,
  height,
  style,
}: {
  theme: WebThemeSpec;
  width: number;
  height: number;
  style?: ViewStyle;
}) {
  // The web swatch is fully static — record once per (theme, w, h) and swap
  // it onto the surface imperatively (the same shared helper the game
  // screens / snake previews use; the `picture` prop does not repaint the
  // web preview surface reliably).
  const surfaceRef = useRef<SkiaPictureView | null>(null);
  const picture = useMemo(
    () => buildPicture(theme, width, height),
    [theme, width, height],
  );

  return (
    <View style={[{ width, height }, style]}>
      {/* __destroyWebGLContextAfterRender → StaticWebGLRenderer: the swatch
          renders ONCE and releases its WebGL context. 58 live contexts would
          blow the browser's per-page WebGL cap (contexts die → white cards). */}
      <SkiaPictureView
        ref={surfaceRef}
        style={StyleSheet.absoluteFill}
        __destroyWebGLContextAfterRender={true}
        picture={picture}
      />
    </View>
  );
}

export default BackgroundSwatchPreview;
