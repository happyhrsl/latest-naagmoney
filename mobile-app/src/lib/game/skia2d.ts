// ============================================================================
// skia2d.ts — Canvas2D drop-in replacement for @shopify/react-native-skia
// ============================================================================
// WEB PREVIEW ONLY (resolved via the platform==='web' alias in
// metro.config.js — native builds still load the real react-native-skia).
//
// WHY THIS EXISTS: react-native-skia on web renders through CanvasKit which
// requires a WEBGL context (SkiaPictureView.web.tsx literally throws
// "Could not create a WebGL context" when CanvasKit.GetWebGLContext fails).
// On locked-down / GPU-less / hardware-acceleration-off browsers that call
// FAILS and the whole app dies behind the boot error boundary ("Something
// went wrong — Could not create a WebGL context"). Canvas 2D never fails:
// every browser ships a software rasterizer fallback for it — this is also
// exactly what the original website renders with, so preview performance now
// matches the site instead of fighting the GPU.
//
// WHAT THIS IMPLEMENTS: the exact imperative API surface this repo uses
// (measured across snake-paints.ts / snake-render-core.ts / skia-ctx.ts /
// SkiaWorldRenderer.ts / SkiaOfflineRenderer.ts / background-themes.ts /
// BackgroundSwatchPreview.tsx / DemoShopPreview.tsx / BloomBackdrop.tsx):
//   • Skia.Paint/Color/XYWHRect/RRectXY/Font/FontMgr/PathBuilder/PictureRecorder
//   • Skia.MaskFilter.MakeBlur  → ctx.filter blur (shadow-trick fallback)
//   • Skia.PathEffect.MakeDash  → ctx.setLineDash
//   • Skia.Shader.Make{Linear,Radial,TwoPointConical}Gradient → CanvasGradient
//     (two-point conical IS ctx.createRadialGradient(x0,y0,r0,x1,y1,r1))
//   • Skia.Data.fromBytes + Typeface.MakeFreeTypeFaceFromData → FontFace API
//     (the same Geist/GeistMono TTFs render in the 2D canvas)
//   • Skia.Image.MakeImage → offscreen 2D canvas backed SkImage
//   • SkCanvas draw ops (recorded as closures, replayed per frame):
//     save/restore/translate/scale/rotate(°)/drawCircle/drawOval/drawRect/
//     drawRRect/drawPath/drawLine/drawText/drawArc/clipPath/clipRect/clipRRect/
//     clear/drawImageRect/drawImage
//   • SkiaPictureView (imperative setPicture + `picture` prop, replayed on a
//     DPR-scaled 2D canvas in one rAF)
//   • Declarative Canvas/Circle/RadialGradient/vec subset (BloomBackdrop)
// ============================================================================

/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

// ─── Enums (values opaque — only compared against themselves) ────────────────

export const PaintStyle = { Fill: 0, Stroke: 1 } as const;
export const StrokeCap = { Butt: 0, Round: 1, Square: 2 } as const;
export const StrokeJoin = { Miter: 0, Round: 1, Bevel: 2 } as const;
export const BlendMode = {
  Clear: 'clear',
  Src: 'copy',
  SrcOver: 'source-over',
  DstOver: 'destination-over',
  DstIn: 'destination-in',
  DstOut: 'destination-out',
  SrcIn: 'source-in',
  SrcOut: 'source-out',
  Plus: 'lighter',
  Multiply: 'multiply',
  Screen: 'screen',
  Overlay: 'overlay',
  Darken: 'darken',
  Lighten: 'lighten',
} as const;
export const BlurStyle = { Normal: 0 } as const;
export const TileMode = { Clamp: 0, Repeat: 1, Mirror: 2, Decal: 3 } as const;
export const ClipOp = { Difference: 0, Intersect: 1 } as const;
export const ColorType = { RGBA_8888: 0 } as const;
export const AlphaType = { Unpremul: 0, Premul: 1, Opaque: 2 } as const;
export const FillType = { Winding: 'nonzero', EvenOdd: 'evenodd' } as const;
export const FontWeight = { Normal: 400, Bold: 700 } as const;
export const FontStyle = {
  Normal: { weight: 400, slant: 'upright' },
  Bold: { weight: 700, slant: 'upright' },
  Italic: { weight: 400, slant: 'italic' },
  BoldItalic: { weight: 700, slant: 'italic' },
} as const;

// ─── Public type shapes ──────────────────────────────────────────────────────

export type SkColor = string;
export interface SkRect { x: number; y: number; width: number; height: number; }
export interface SkRRect { rect: SkRect; rx: number; ry: number; }
export interface NMShader2D {
  kind: 'linear' | 'radial' | 'twopoint';
  x0: number; y0: number; r0: number;
  x1: number; y1: number; r1: number;
  colors: string[];
  positions: number[] | null;
}
export interface SkShader { __nm2dShader: NMShader2D; }
export interface SkMaskFilter { __nm2dSigma: number; }
export interface SkPathEffect { __nm2dDash: number[]; __nm2dPhase: number; }
export interface SkPath {
  __nm2dPath: Path2D;
  __nm2dBounds: SkRect;
  fillType: 'nonzero' | 'evenodd';
  getBounds(): SkRect;
}
export interface NMTypeface { family: string; weight: number; italic: boolean; }
export type SkTypeface = NMTypeface;
export interface SkFont {
  face: NMTypeface | undefined;
  px: number;
  getSize(): number;
  setSize(px: number): void;
  measureText(text: string): { width: number; height: number };
  getMetrics(): { ascent: number; descent: number; leading: number; xMin?: number; xMax?: number };
}
export interface SkImage { el: CanvasImageSource; w: number; h: number; width(): number; height(): number; }
export interface SkPicture { ops: Op[]; width: number; height: number; dispose(): void; }
export type Op = (ctx: CanvasRenderingContext2D) => void;
export interface SkCanvas { recordOnly: true; }
export interface SkData { bytes: Uint8Array; }

export interface SkPaint {
  color: SkColor;
  alpha: number;
  style: number;
  aa: boolean;
  strokeWidth: number;
  cap: number;
  join: number;
  blend: string;
  mask: SkMaskFilter | null;
  dash: SkPathEffect | null;
  shader: SkShader | null;
  setColor(c: SkColor): void;
  setAlphaf(a: number): void;
  getAlphaf(): number;
  setStyle(s: number): void;
  setAntiAlias(b: boolean): void;
  setStrokeWidth(w: number): void;
  getStrokeWidth(): number;
  setStrokeCap(c: number): void;
  setStrokeJoin(j: number): void;
  setBlendMode(b: string): void;
  setMaskFilter(m: SkMaskFilter | null): void;
  setShader(s: SkShader | null): void;
  setPathEffect(e: SkPathEffect | null): void;
  copy(): SkPaint;
}

// ─── Color helpers ───────────────────────────────────────────────────────────

const _rgbCache = new Map<string, [number, number, number] | null>();

/** Parse any CSS color the game emits (#hex / rgba() / rgb()) → [r,g,b,a?]. */
function parseColor(color: string): { r: number; g: number; b: number; a: number } | null {
  const hit = _rgbCache.get(color);
  if (hit !== undefined) {
    return hit ? { r: hit[0], g: hit[1], b: hit[2], a: 1 } : null;
  }
  let out: [number, number, number] | null = null;
  const c = color.trim();
  let m = /^#([0-9a-fA-F]{6})$/.exec(c);
  if (m) {
    const n = parseInt(m[1], 16);
    out = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  } else if ((m = /^rgba?\(([^)]*)\)$/i.exec(c))) {
    const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
    if (parts.length >= 3 && parts.every((v) => Number.isFinite(v))) {
      out = [parts[0], parts[1], parts[2]];
    }
  }
  if (_rgbCache.size > 512) _rgbCache.clear();
  _rgbCache.set(color, out);
  return out ? { r: out[0], g: out[1], b: out[2], a: 1 } : null;
}

const _composeCache = new Map<string, string>();

/** CSS color × extra alpha (Skia setAlphaf semantics — REPLACES paint alpha,
 *  which is why snake-paints.ts pre-multiplies the string alpha itself). */
function composeAlpha(color: string, alpha: number): string {
  if (alpha >= 1) return color;
  const key = `${color}|${Math.round(alpha * 255)}`;
  const hit = _composeCache.get(key);
  if (hit) return hit;
  let out = color;
  const parsed = parseColor(color);
  if (parsed) {
    const rgba = /^rgba?\(/i.test(color.trim());
    if (rgba) {
      const m = /^rgba?\(([^)]*)\)$/i.exec(color.trim());
      if (m) {
        const parts = m[1].split(',');
        const baseA = parts.length >= 4 ? Math.max(0, Math.min(1, parseFloat(parts[3]) || 0)) : 1;
        out = `rgba(${parts[0].trim()},${parts[1].trim()},${parts[2].trim()},${(baseA * alpha).toFixed(3)})`;
      }
    } else {
      out = `rgba(${parsed.r},${parsed.g},${parsed.b},${alpha.toFixed(3)})`;
    }
  }
  if (_composeCache.size > 1024) _composeCache.clear();
  _composeCache.set(key, out);
  return out;
}

// ─── Blur support probe (ctx.filter needs Chrome 52+/FF 49+/Safari 18+) ──────

let _filterOk: boolean | null = null;
function filterSupported(ctx: CanvasRenderingContext2D): boolean {
  if (_filterOk === null) _filterOk = typeof ctx.filter === 'string';
  return _filterOk;
}

const CAP_CSS = ['butt', 'round', 'square'];
const JOIN_CSS = ['miter', 'round', 'bevel'];

// ─── Paint ───────────────────────────────────────────────────────────────────

class NM2DPaint implements SkPaint {
  color: SkColor = '#000000';
  alpha = 1;
  style: number = PaintStyle.Fill;
  aa = true;
  strokeWidth = 1;
  cap: number = StrokeCap.Butt;
  join: number = StrokeJoin.Miter;
  blend: string = BlendMode.SrcOver;
  mask: SkMaskFilter | null = null;
  dash: SkPathEffect | null = null;
  shader: SkShader | null = null;

  setColor(c: SkColor): void { this.color = c; }
  setAlphaf(a: number): void { this.alpha = Math.max(0, Math.min(1, a)); }
  getAlphaf(): number { return this.alpha; }
  setStyle(s: number): void { this.style = s; }
  setAntiAlias(b: boolean): void { this.aa = !!b; }
  setStrokeWidth(w: number): void { this.strokeWidth = w; }
  getStrokeWidth(): number { return this.strokeWidth; }
  setStrokeCap(c: number): void { this.cap = c; }
  setStrokeJoin(j: number): void { this.join = j; }
  setBlendMode(b: string): void { this.blend = b; }
  setMaskFilter(m: SkMaskFilter | null): void { this.mask = m; }
  setShader(s: SkShader | null): void { this.shader = s; }
  setPathEffect(e: SkPathEffect | null): void { this.dash = e; }
  copy(): SkPaint {
    const p = new NM2DPaint();
    p.color = this.color; p.alpha = this.alpha; p.style = this.style;
    p.aa = this.aa; p.strokeWidth = this.strokeWidth; p.cap = this.cap;
    p.join = this.join; p.blend = this.blend; p.mask = this.mask;
    p.dash = this.dash; p.shader = this.shader;
    return p;
  }
}

/** Apply paint state to a 2D context (before a path is drawn). */
function applyPaint(ctx: CanvasRenderingContext2D, p: SkPaint): void {
  ctx.globalAlpha = p.alpha;
  ctx.globalCompositeOperation = (p.blend as GlobalCompositeOperation) ?? 'source-over';
  ctx.lineWidth = Math.max(0.1, p.strokeWidth);
  ctx.lineCap = (CAP_CSS[p.cap] ?? 'butt') as CanvasLineCap;
  ctx.lineJoin = (JOIN_CSS[p.join] ?? 'miter') as CanvasLineJoin;
  ctx.setLineDash(p.dash ? p.dash.__nm2dDash : EMPTY_DASH);
  ctx.lineDashOffset = p.dash ? p.dash.__nm2dPhase : 0;
  if (p.mask) {
    const sigma = Math.max(0.5, p.mask.__nm2dSigma);
    if (filterSupported(ctx)) {
      ctx.filter = `blur(${sigma.toFixed(2)}px)`;
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    } else {
      // Legacy browsers: shadow-trick blur (draw only the blurred shadow).
      ctx.filter = 'none';
      ctx.shadowColor = p.shader ? composeAlpha(p.color, p.alpha) : p.color;
      ctx.shadowBlur = sigma * 2;
    }
  } else {
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
}

/** Resolve the paint's fillStyle (shader → gradient, else color × alpha). */
function resolveFill(ctx: CanvasRenderingContext2D, p: SkPaint): string | CanvasGradient {
  if (p.shader) {
    const s = p.shader.__nm2dShader;
    let g: CanvasGradient;
    if (s.kind === 'linear') {
      g = ctx.createLinearGradient(s.x0, s.y0, s.x1, s.y1);
    } else {
      g = ctx.createRadialGradient(s.x0, s.y0, Math.max(0, s.r0), s.x1, s.y1, Math.max(0.01, s.r1));
    }
    const n = s.colors.length;
    for (let i = 0; i < n; i++) {
      g.addColorStop(Math.max(0, Math.min(1, s.positions && s.positions[i] !== undefined ? s.positions[i] : i / Math.max(1, n - 1))), s.colors[i]);
    }
    return g;
  }
  return composeAlpha(p.color, p.alpha);
}

const EMPTY_DASH: number[] = [];

// Shadow-trick blur state shared by one draw op (legacy-browser fallback).
interface BlurFallback { on: boolean }

function beginPaint(ctx: CanvasRenderingContext2D, p: SkPaint, fb: BlurFallback): void {
  applyPaint(ctx, p);
  fb.on = !filterSupported(ctx) && p.mask != null;
  if (fb.on) {
    // Shadow-only draw: shift the shape far down, let its shadow land here.
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 20000;
    ctx.translate(0, -20000);
  }
}

function endPaint(ctx: CanvasRenderingContext2D, fb: BlurFallback): void {
  if (fb.on) ctx.translate(0, 20000);
  ctx.filter = 'none';
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.setLineDash(EMPTY_DASH);
  ctx.lineDashOffset = 0;
  ctx.globalCompositeOperation = 'source-over';
}

function fillStrokePath(ctx: CanvasRenderingContext2D, p: SkPaint, fillRule: 'nonzero' | 'evenodd'): void {
  const fb: BlurFallback = { on: false };
  beginPaint(ctx, p, fb);
  if (p.style === PaintStyle.Fill) {
    ctx.fillStyle = resolveFill(ctx, p);
    ctx.fill(fillRule);
  } else {
    ctx.strokeStyle = resolveFill(ctx, p);
    ctx.stroke();
  }
  endPaint(ctx, fb);
}

function fillStrokePath2D(ctx: CanvasRenderingContext2D, p: SkPaint, path2d: Path2D, fillRule: 'nonzero' | 'evenodd'): void {
  const fb: BlurFallback = { on: false };
  beginPaint(ctx, p, fb);
  if (p.style === PaintStyle.Fill) {
    ctx.fillStyle = resolveFill(ctx, p);
    ctx.fill(path2d, fillRule);
  } else {
    ctx.strokeStyle = resolveFill(ctx, p);
    ctx.stroke(path2d);
  }
  endPaint(ctx, fb);
}

// ─── Path builder ────────────────────────────────────────────────────────────

class NM2DPathBuilder {
  private p = new Path2D();
  private minx = Infinity; private miny = Infinity;
  private maxx = -Infinity; private maxy = -Infinity;
  private fillType: 'nonzero' | 'evenodd' = 'nonzero';

  private track(x: number, y: number): void {
    if (x < this.minx) this.minx = x;
    if (y < this.miny) this.miny = y;
    if (x > this.maxx) this.maxx = x;
    if (y > this.maxy) this.maxy = y;
  }

  moveTo(x: number, y: number): this { this.p.moveTo(x, y); this.track(x, y); return this; }
  lineTo(x: number, y: number): this { this.p.lineTo(x, y); this.track(x, y); return this; }
  quadTo(cpx: number, cpy: number, x: number, y: number): this {
    this.p.quadraticCurveTo(cpx, cpy, x, y); this.track(cpx, cpy); this.track(x, y); return this;
  }
  cubicTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): this {
    this.p.bezierCurveTo(c1x, c1y, c2x, c2y, x, y);
    this.track(c1x, c1y); this.track(c2x, c2y); this.track(x, y);
    return this;
  }
  addArc(rect: SkRect, startDeg: number, sweepDeg: number): this {
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    const start = (startDeg * Math.PI) / 180;
    const end = ((startDeg + sweepDeg) * Math.PI) / 180;
    this.p.ellipse(cx, cy, Math.max(0.01, rect.width / 2), Math.max(0.01, rect.height / 2), 0, start, end, sweepDeg < 0);
    this.track(rect.x, rect.y);
    this.track(rect.x + rect.width, rect.y + rect.height);
    return this;
  }
  addRect(rect: SkRect, _dir?: unknown): this {
    this.p.rect(rect.x, rect.y, rect.width, rect.height);
    this.track(rect.x, rect.y);
    this.track(rect.x + rect.width, rect.y + rect.height);
    return this;
  }
  addRRect(rr: SkRRect, _dir?: unknown): this {
    this.p.roundRect(rr.rect.x, rr.rect.y, rr.rect.width, rr.rect.height, [rr.rx, rr.ry]);
    this.track(rr.rect.x, rr.rect.y);
    this.track(rr.rect.x + rr.rect.width, rr.rect.y + rr.rect.height);
    return this;
  }
  // RN Skia parity: Skia.PathBuilder.Make().addPoly(points, close) — used by
  // SkiaWorldRenderer (:1042) for polygonal world shapes. Points are SkPoint
  // ({x, y}) objects, exactly like the native API.
  addPoly(points: Array<{ x: number; y: number }>, closePath: boolean): this {
    if (!points || points.length === 0) return this;
    this.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) this.lineTo(points[i].x, points[i].y);
    if (closePath) this.close();
    return this;
  }
  addOval(rect: SkRect, _dir?: unknown): this {
    this.p.ellipse(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
      Math.max(0.01, rect.width / 2),
      Math.max(0.01, rect.height / 2),
      0,
      0,
      Math.PI * 2,
    );
    this.track(rect.x, rect.y);
    this.track(rect.x + rect.width, rect.y + rect.height);
    return this;
  }
  close(): this { this.p.closePath(); return this; }
  reset(): this { this.p = new Path2D(); this.fillType = 'nonzero'; this.minx = Infinity; this.miny = Infinity; this.maxx = -Infinity; this.maxy = -Infinity; return this; }
  setFillType(t: 'nonzero' | 'evenodd'): this { this.fillType = t; return this; }
  build(): SkPath {
    const out = new Path2D();
    try { out.addPath(this.p); } catch { /* empty path */ }
    const bounds: SkRect = {
      x: Number.isFinite(this.minx) ? this.minx : 0,
      y: Number.isFinite(this.miny) ? this.miny : 0,
      width: Number.isFinite(this.maxx) ? Math.max(0, this.maxx - this.minx) : 0,
      height: Number.isFinite(this.maxy) ? Math.max(0, this.maxy - this.miny) : 0,
    };
    return {
      __nm2dPath: out,
      __nm2dBounds: bounds,
      fillType: this.fillType,
      getBounds() { return bounds; },
    };
  }
}

// ─── Fonts ───────────────────────────────────────────────────────────────────

let _measureCtx: CanvasRenderingContext2D | null = null;
function measureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!_measureCtx) {
    const el = document.createElement('canvas');
    el.width = 8; el.height = 8;
    _measureCtx = el.getContext('2d');
  }
  return _measureCtx;
}

function cssFont(f: SkFont): string {
  const w = f.face ? f.face.weight : 400;
  const it = f.face && f.face.italic ? 'italic ' : '';
  const fam = f.face ? f.face.family : 'sans-serif';
  return `${it}${w} ${Math.max(1, Math.round(f.px))}px ${fam}`;
}

function makeFont(face: NMTypeface | undefined, size: number): SkFont {
  const font: SkFont = {
    face,
    px: size,
    getSize() { return font.px; },
    setSize(px: number) { font.px = px; },
    measureText(text: string) {
      const c = measureCtx();
      if (!c) return { width: 0, height: font.px };
      c.font = cssFont(font);
      const m = c.measureText(text);
      return { width: m.width, height: font.px };
    },
    getMetrics() {
      // Skia convention: ascent is NEGATIVE (above baseline), descent positive.
      const c = measureCtx();
      if (!c) return { ascent: -font.px * 0.8, descent: font.px * 0.2, leading: 0 };
      c.font = cssFont(font);
      const m = c.measureText('Mgym');
      const asc = (m as TextMetrics & { fontBoundingBoxAscent?: number }).fontBoundingBoxAscent
        ?? m.actualBoundingBoxAscent ?? font.px * 0.8;
      const desc = (m as TextMetrics & { fontBoundingBoxDescent?: number }).fontBoundingBoxDescent
        ?? m.actualBoundingBoxDescent ?? font.px * 0.2;
      return { ascent: -asc, descent: desc, leading: 0 };
    },
  };
  return font;
}

function mapFamily(family: string): string {
  const f = (family ?? '').toLowerCase();
  if (f.includes('mono')) return 'monospace';
  if (f.includes('sans') || f === 'system' || f === '') return 'sans-serif';
  return family;
}

const fontMgr = {
  matchFamilyStyle(family: string, style?: { weight?: number; slant?: string }): NMTypeface {
    return {
      family: mapFamily(family),
      weight: style && typeof style.weight === 'number' ? style.weight : 400,
      italic: style ? style.slant === 'italic' : false,
    };
  },
};

// ─── Data / typefaces (FontFace API) ─────────────────────────────────────────

let _typefaceSeq = 0;

function makeFreeTypeFaceFromData(data: SkData): NMTypeface | null {
  if (typeof document === 'undefined' || !data || !data.bytes) return null;
  try {
    const family = `NMSkia${++_typefaceSeq}`;
    const ff = new FontFace(family, data.bytes as unknown as BufferSource);
    document.fonts.add(ff);
    ff.load().catch(() => { /* falls back to a generic face until ready */ });
    return { family, weight: 400, italic: false };
  } catch {
    return null;
  }
}

// ─── Images ──────────────────────────────────────────────────────────────────

function makeImage(info: { width: number; height: number }, data: SkData, _rowBytes: number): SkImage | null {
  if (typeof document === 'undefined' || !data || !data.bytes) return null;
  try {
    const el = document.createElement('canvas');
    el.width = info.width;
    el.height = info.height;
    const c2d = el.getContext('2d');
    if (!c2d) return null;
    const clamped = new Uint8ClampedArray(data.bytes.buffer, data.bytes.byteOffset, data.bytes.byteLength);
    c2d.putImageData(new ImageData(clamped as unknown as Uint8ClampedArray<ArrayBuffer>, info.width, info.height), 0, 0);
    return {
      el,
      w: info.width,
      h: info.height,
      width() { return info.width; },
      height() { return info.height; },
    };
  } catch {
    return null;
  }
}

// ─── Recording canvas ────────────────────────────────────────────────────────

class NM2DRecordingCanvas {
  ops: Op[] = [];
  width = 0;
  height = 0;

  private op(fn: Op): void { this.ops.push(fn); }

  save(): void { this.op((c) => c.save()); }
  restore(): void { this.op((c) => c.restore()); }
  translate(x: number, y: number): void { this.op((c) => c.translate(x, y)); }
  scale(x: number, y: number): void { this.op((c) => c.scale(x, y)); }
  rotate(deg: number, px = 0, py = 0): void {
    const rad = (deg * Math.PI) / 180;
    if (px === 0 && py === 0) this.op((c) => c.rotate(rad));
    else this.op((c) => { c.translate(px, py); c.rotate(rad); c.translate(-px, -py); });
  }

  drawCircle(x: number, y: number, r: number, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.beginPath();
      c.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
      fillStrokePath(c, p, 'nonzero');
    });
  }

  drawOval(rect: SkRect, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.beginPath();
      c.ellipse(rect.x + rect.width / 2, rect.y + rect.height / 2, Math.max(0, rect.width / 2), Math.max(0, rect.height / 2), 0, 0, Math.PI * 2);
      fillStrokePath(c, p, 'nonzero');
    });
  }

  drawRect(rect: SkRect, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.beginPath();
      c.rect(rect.x, rect.y, rect.width, rect.height);
      fillStrokePath(c, p, 'nonzero');
    });
  }

  drawRRect(rr: SkRRect, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.beginPath();
      if (typeof c.roundRect === 'function') c.roundRect(rr.rect.x, rr.rect.y, rr.rect.width, rr.rect.height, [rr.rx, rr.ry]);
      else c.rect(rr.rect.x, rr.rect.y, rr.rect.width, rr.rect.height);
      fillStrokePath(c, p, 'nonzero');
    });
  }

  drawPath(path: SkPath, p: SkPaint): void {
    this.op((c) => {
      fillStrokePath2D(c, p, path.__nm2dPath, path.fillType);
    });
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      if (p.mask != null && !filterSupported(c)) {
        // Legacy shadow-trick: stroke far away, shadow lands on target.
        c.shadowOffsetY = 20000;
        c.translate(0, -20000);
        c.stroke();
        c.translate(0, 20000);
        c.shadowColor = 'transparent';
        c.shadowBlur = 0;
        c.shadowOffsetY = 0;
      } else {
        c.stroke();
      }
      c.filter = 'none';
      c.setLineDash(EMPTY_DASH);
    });
  }

  drawText(text: string, x: number, y: number, p: SkPaint, font: SkFont): void {
    this.op((c) => {
      applyPaint(c, p);
      c.font = cssFont(font);
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      if (p.style === PaintStyle.Fill) {
        c.fillStyle = resolveFill(c, p);
        c.fillText(text, x, y);
      } else {
        c.strokeStyle = resolveFill(c, p);
        c.strokeText(text, x, y);
      }
      c.filter = 'none';
    });
  }

  drawArc(rect: SkRect, startDeg: number, sweepDeg: number, useCenter: boolean, p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      const r = Math.max(0, Math.min(rect.width, rect.height) / 2);
      const start = (startDeg * Math.PI) / 180;
      const end = ((startDeg + sweepDeg) * Math.PI) / 180;
      c.beginPath();
      if (useCenter) c.moveTo(cx, cy);
      c.arc(cx, cy, r, start, end, sweepDeg < 0);
      if (useCenter) c.closePath();
      fillStrokePath(c, p, 'nonzero');
    });
  }

  clipPath(path: SkPath, op: number, _aa?: boolean): void {
    if (op === ClipOp.Difference) return; // not used by the game pipeline
    const p2d = path.__nm2dPath;
    this.op((c) => { c.clip(p2d, path.fillType); });
  }

  clipRect(rect: SkRect, op: number, _aa?: boolean): void {
    if (op === ClipOp.Difference) return;
    this.op((c) => { c.beginPath(); c.rect(rect.x, rect.y, rect.width, rect.height); c.clip(); });
  }

  clipRRect(rr: SkRRect, op: number, _aa?: boolean): void {
    if (op === ClipOp.Difference) return;
    this.op((c) => {
      c.beginPath();
      if (typeof c.roundRect === 'function') c.roundRect(rr.rect.x, rr.rect.y, rr.rect.width, rr.rect.height, [rr.rx, rr.ry]);
      else c.rect(rr.rect.x, rr.rect.y, rr.rect.width, rr.rect.height);
      c.clip();
    });
  }

  /** Fill the whole clip with the paint (shaders included). */
  drawPaint(p: SkPaint): void {
    this.op((c) => {
      applyPaint(c, p);
      c.fillStyle = resolveFill(c, p);
      c.fillRect(-4096, -4096, 8192, 8192);
      c.filter = 'none';
      c.shadowColor = 'transparent';
      c.shadowBlur = 0;
      c.setLineDash(EMPTY_DASH);
    });
  }

  clear(color?: string): void {
    const col = color ?? 'rgba(0,0,0,0)';
    const w = this.width;
    const h = this.height;
    this.op((c) => {
      if (col === 'rgba(0,0,0,0)' || col === 'transparent') c.clearRect(0, 0, w, h);
      else { c.fillStyle = col; c.fillRect(0, 0, w, h); }
    });
  }

  drawImageRect(img: SkImage, src: SkRect, dst: SkRect, p?: SkPaint): void {
    this.op((c) => {
      if (p) {
        c.save();
        c.globalAlpha = p.alpha;
        c.globalCompositeOperation = (p.blend as GlobalCompositeOperation) ?? 'source-over';
      }
      try {
        c.drawImage(img.el as CanvasImageSource, src.x, src.y, src.width, src.height, dst.x, dst.y, dst.width, dst.height);
      } catch { /* detached image — skip frame */ }
      if (p) c.restore();
    });
  }

  drawImage(img: SkImage, dx: number, dy: number, p?: SkPaint): void {
    this.op((c) => {
      if (p) {
        c.save();
        c.globalAlpha = p.alpha;
        c.globalCompositeOperation = (p.blend as GlobalCompositeOperation) ?? 'source-over';
      }
      try {
        c.drawImage(img.el as CanvasImageSource, dx, dy, img.w, img.h);
      } catch { /* skip */ }
      if (p) c.restore();
    });
  }
}

// ─── Skia factory ────────────────────────────────────────────────────────────

export const Skia = {
  Paint(): SkPaint { return new NM2DPaint(); },
  Color(c: SkColor): SkColor { return c; },
  XYWHRect(x: number, y: number, width: number, height: number): SkRect {
    return { x, y, width, height };
  },
  RRectXY(rect: SkRect, rx: number, ry: number): SkRRect {
    return { rect, rx, ry };
  },
  Font(face: NMTypeface | undefined, size: number): SkFont { return makeFont(face, size); },
  FontMgr: { System() { return fontMgr; } },
  PathBuilder: { Make() { return new NM2DPathBuilder(); } },
  PictureRecorder() {
    // SkiaWorldRenderer reuses ONE recorder per frame
    // (beginRecording → finishRecordingAsPicture) — snapshot the op list.
    let last: NM2DRecordingCanvas | null = null;
    return {
      beginRecording(rect: SkRect): NM2DRecordingCanvas {
        last = new NM2DRecordingCanvas();
        last.width = rect.width;
        last.height = rect.height;
        last.ops.length = 0;
        return last;
      },
      finishRecordingAsPicture(): SkPicture {
        const ops = last ? last.ops.slice() : [];
        return {
          ops,
          width: last ? last.width : 0,
          height: last ? last.height : 0,
          dispose() { ops.length = 0; last = null; },
        };
      },
    };
  },
  MaskFilter: {
    MakeBlur(_style: number, sigma: number, _respectCTM?: boolean): SkMaskFilter {
      return { __nm2dSigma: Math.max(0.1, sigma) };
    },
  },
  PathEffect: {
    MakeDash(intervals: number[], phase = 0): SkPathEffect {
      return { __nm2dDash: intervals, __nm2dPhase: phase };
    },
  },
  Shader: {
    MakeLinearGradient(
      start: { x: number; y: number }, end: { x: number; y: number },
      colors: string[], positions: number[] | null, _tile?: number,
    ): SkShader {
      return { __nm2dShader: { kind: 'linear', x0: start.x, y0: start.y, r0: 0, x1: end.x, y1: end.y, r1: 0, colors, positions } };
    },
    MakeRadialGradient(
      center: { x: number; y: number }, r: number,
      colors: string[], positions: number[] | null, _tile?: number,
    ): SkShader {
      return { __nm2dShader: { kind: 'radial', x0: center.x, y0: center.y, r0: 0, x1: center.x, y1: center.y, r1: r, colors, positions } };
    },
    MakeTwoPointConicalGradient(
      start: { x: number; y: number }, startR: number,
      end: { x: number; y: number }, endR: number,
      colors: string[], positions: number[] | null, _tile?: number,
    ): SkShader {
      return { __nm2dShader: { kind: 'twopoint', x0: start.x, y0: start.y, r0: startR, x1: end.x, y1: end.y, r1: endR, colors, positions } };
    },
  },
  Data: { fromBytes(bytes: Uint8Array): SkData { return { bytes }; } },
  Typeface: { MakeFreeTypeFaceFromData(data: SkData): NMTypeface | null { return makeFreeTypeFaceFromData(data); } },
  Image: {
    MakeImage(
      info: { width: number; height: number; colorType?: number; alphaType?: number },
      data: SkData, rowBytes: number,
    ): SkImage | null { return makeImage(info, data, rowBytes); },
  },
};

// ─── Replay helper ───────────────────────────────────────────────────────────

export function replayOps(ctx: CanvasRenderingContext2D, ops: Op[]): void {
  const n = ops.length;
  for (let i = 0; i < n; i++) ops[i](ctx);
}

// ─── SkiaPictureView (imperative picture surface, Canvas 2D backed) ─────────

export interface NM2DPictureViewHandle { setPicture(pic: SkPicture | null): void; }

function dprCap(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(window.devicePixelRatio || 1, 2);
}

function paintCanvas(
  canvas: HTMLCanvasElement | null,
  w: number,
  h: number,
  pic: SkPicture | null,
): void {
  if (!canvas || w <= 0 || h <= 0) return;
  const dpr = dprCap();
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (pic && pic.ops && pic.ops.length) {
    try { replayOps(ctx, pic.ops); } catch { /* a bad op never kills the app */ }
  }
}

const CANVAS_CSS: React.CSSProperties = {
  width: '100%',
  height: '100%',
  display: 'block',
  touchAction: 'none',
};

export interface NM2DPictureViewProps {
  style?: StyleProp<ViewStyle>;
  onLayout?: (e: LayoutChangeEvent) => void;
  picture?: SkPicture | null;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  children?: React.ReactNode;
  nativeID?: string;
}

export const SkiaPictureView = React.forwardRef<NM2DPictureViewHandle, NM2DPictureViewProps>(
  function SkiaPictureView2D(props, ref) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const sizeRef = React.useRef({ w: 0, h: 0 });
    const picRef = React.useRef<SkPicture | null>(props.picture ?? null);
    const rafRef = React.useRef(0);

    const schedule = React.useCallback(() => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        paintCanvas(canvasRef.current, sizeRef.current.w, sizeRef.current.h, picRef.current);
      });
    }, []);

    React.useImperativeHandle(ref, () => ({
      setPicture(pic: SkPicture | null) {
        picRef.current = pic;
        schedule();
      },
    }), [schedule]);

    React.useEffect(() => {
      if (props.picture) {
        picRef.current = props.picture;
        schedule();
      }
    }, [props.picture, schedule]);

    React.useEffect(() => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }, []);

    const onLayout = (e: LayoutChangeEvent) => {
      sizeRef.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      schedule();
      props.onLayout?.(e);
    };

    return React.createElement(
      View,
      { style: props.style, onLayout, pointerEvents: props.pointerEvents ?? 'none', nativeID: props.nativeID },
      React.createElement('canvas', { ref: canvasRef, style: CANVAS_CSS }),
      props.children ?? null,
    );
  },
);

// ─── Declarative subset (Canvas / Circle / RadialGradient / vec) ─────────────
// Covers BloomBackdrop's <Canvas><Circle c r><RadialGradient c r colors
// positions/></Circle></Canvas> — the only declarative usage in the web
// bundle (ShopSnakePreview.tsx is replaced by its .web variant on web).

interface GradSpec {
  c: { x: number; y: number };
  r: number;
  colors: string[];
  positions: number[] | null;
}

interface CircleOpSpec {
  kind: 'circle';
  c: { x: number; y: number };
  r: number;
  grad: GradSpec | null;
  opacity: number;
}

interface OpsRegistry {
  ops: Map<string, CircleOpSpec>;
  ver: number;
  bump(): void;
}

const OpsCtx = React.createContext<OpsRegistry | null>(null);

function drawCircleOps(
  canvas: HTMLCanvasElement | null,
  w: number,
  h: number,
  ops: Map<string, CircleOpSpec>,
): void {
  if (!canvas || w <= 0 || h <= 0) return;
  const dpr = dprCap();
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ops.forEach((spec) => {
    ctx.globalAlpha = spec.opacity;
    ctx.beginPath();
    ctx.arc(spec.c.x, spec.c.y, Math.max(0, spec.r), 0, Math.PI * 2);
    if (spec.grad) {
      const g = ctx.createRadialGradient(spec.grad.c.x, spec.grad.c.y, 0, spec.grad.c.x, spec.grad.c.y, Math.max(0.01, spec.grad.r));
      const n = spec.grad.colors.length;
      for (let i = 0; i < n; i++) {
        g.addColorStop(spec.grad.positions && spec.grad.positions[i] !== undefined ? spec.grad.positions[i] : i / Math.max(1, n - 1), spec.grad.colors[i]);
      }
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = '#000';
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

let _circleSeq = 0;

export function Circle(props: {
  c: { x: number; y: number };
  r: number;
  opacity?: number;
  children?: React.ReactNode;
  key?: string | number;
}): null {
  const reg = React.useContext(OpsCtx);
  const id = React.useRef(`circle-${++_circleSeq}`).current;
  // RadialGradient (or other paint children) is read straight off the child
  // ELEMENT — RadialGradient itself renders null.
  const gradHolder = { grad: null as GradSpec | null };
  React.Children.forEach(props.children, (child) => {
    if (React.isValidElement(child) && (child.type as { displayName?: string })?.displayName === 'NMRadialGradient') {
      const p = child.props as {
        c?: { x: number; y: number }; r?: number; colors?: string[]; positions?: number[] | null;
      };
      if (p && p.colors) {
        gradHolder.grad = { c: p.c ?? props.c, r: p.r ?? props.r, colors: p.colors, positions: p.positions ?? null };
      }
    }
  });
  const grad = gradHolder.grad;
  const gradKey = grad ? `${grad.c.x}|${grad.c.y}|${grad.r}|${grad.colors.join(',')}|${(grad.positions ?? []).join(',')}` : 'none';
  React.useEffect(() => {
    if (!reg) return;
    reg.ops.set(id, { kind: 'circle', c: props.c, r: props.r, grad: gradHolder.grad, opacity: props.opacity ?? 1 });
    reg.bump();
    return () => {
      reg.ops.delete(id);
    };
  }, [reg, id, props.c.x, props.c.y, props.r, props.opacity, gradKey]);
  return null;
}

export const RadialGradient = function NMRadialGradient(_props: Record<string, unknown>): null {
  return null;
};

export function vec(x: number, y: number): { x: number; y: number } {
  return { x, y };
}

export function Canvas(props: {
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  children?: React.ReactNode;
}): React.ReactElement {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const sizeRef = React.useRef({ w: 0, h: 0 });
  const rafRef = React.useRef(0);
  const regRef = React.useRef<OpsRegistry | null>(null);
  if (!regRef.current) {
    regRef.current = {
      ops: new Map(),
      ver: 0,
      bump() {
        regRef.current!.ver++;
        force();
      },
    };
  }

  React.useEffect(() => {
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        drawCircleOps(canvasRef.current, sizeRef.current.w, sizeRef.current.h, regRef.current!.ops);
      });
    }
  }, [regRef.current!.ver]);

  React.useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    sizeRef.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
    force();
  };

  return React.createElement(
    View,
    { style: props.style, onLayout, pointerEvents: props.pointerEvents ?? 'none' },
    React.createElement(
      OpsCtx.Provider,
      { value: regRef.current },
      React.createElement('canvas', { ref: canvasRef, style: CANVAS_CSS }),
      props.children ?? null,
    ),
  );
}

// Native-only declarative bits — present so imports never crash if a file
// leaks into the web bundle (ShopSnakePreview.tsx uses Image on native).
export const Image = function NM2DImage(_props: Record<string, unknown>): null {
  return null;
};
export type SkiaImage = SkImage;
export type SkSurface = { width: number; height: number };
export type GrDirectContext = unknown;

export default Skia;

