// ============================================================================
// skia-ctx.ts — Skia-backed NMGfxCtx + NMSpriteFactory (S2 platform layer)
// ============================================================================
// Implements the frozen src/lib/game/neon-ctx.ts contract (S1) on top of
// @shopify/react-native-skia 2.14 so S1's Neon Serpents draw code
// (neon-serpents.ts / neon-serpents-premium.ts / neon-serpents-catalog.ts)
// can render onto the SAME SkCanvas the game pipeline already records into
// (snake-render-core.ts / SkiaWorldRenderer.ts) — no second surface per snake.
//
// Canvas2D → Skia mapping used here (mirrors snake-paints.ts conventions):
//   • paths            → one reused Skia.PathBuilder per ctx (reset on beginPath)
//   • fill/stroke      → cached Skia.Paint (Style/Width/Cap/Join/Alphas/BlendMode)
//                        globalCompositeOperation 'lighter' → BlendMode.Plus
//   • gradients        → NMGradient collects stops; Shader.MakeLinearGradient /
//                        MakeRadialGradient / MakeTwoPointConicalGradient built
//                        from the captured geometry, cached by stop-string key
//   • fillStyle=NMSprite (pattern) → clip + tiled drawImageRect (MakeImage
//                        shader does not exist in RN Skia 2.14)
//   • clip             → SkCanvas.clipPath (fill-rule aware)
//   • setLineDash      → Skia.PathEffect.MakeDash (cached per segment key)
//   • fillText         → ctx.font string parsed → cached SkFont via the repo's
//                        labelFont()/getWebTypeface() path; textAlign/textBaseline
//                        mapped manually (Skia draws on the alphabetic baseline)
//   • drawSprite       → SkCanvas.drawImageRect of the wrapped SkImage
//   • save/restore     → SkCanvas.save/restore + an internal state stack
//                        (fillStyle/strokeStyle/lineWidth/alpha/composite/cap/
//                        join/dash/font/textAlign/textBaseline)
//
// SSR/Hermes safety: NO DOM references at module scope. The lazy web-sprite
// bridge (below) only touches canvas pixels inside `typeof document`
// guarded code paths that can never run on native.
// ============================================================================

import { Skia, PaintStyle, TileMode, BlendMode, StrokeCap, StrokeJoin, FillType, ClipOp, ColorType, AlphaType, FontStyle } from '@shopify/react-native-skia';
import type { SkCanvas, SkPaint, SkShader, SkFont, SkTypeface, SkImage, SkPathBuilder, SkPath } from '@shopify/react-native-skia';
import { PixelRatio } from 'react-native';
import type { NMGfxCtx, NMGradient, NMSprite, NMSpriteFactory } from './neon-ctx';
import { labelFont, measureTextCached } from './snake-paints';
import { getWebTypeface } from '@/game/skia-web-typefaces';

const TAU = Math.PI * 2;
const RAD2DEG = 180 / Math.PI;

// ─── CSS color parsing (Skia.Color only accepts hex/rgba() reliably) ─────────

const _cssColorCache = new Map<string, string>();
const CSS_COLOR_CAP = 1024;

/** hsl(h s% l% [a]) → rgba() string. */
function hslToRgbStr(h: number, s: number, l: number, a: number): string {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) { r = c; g = x; }
  else if (hp < 2) { r = x; g = c; }
  else if (hp < 3) { g = c; b = x; }
  else if (hp < 4) { g = x; b = c; }
  else if (hp < 5) { r = x; b = c; }
  else { r = c; b = x; }
  const m = l - c / 2;
  const to255 = (v: number): number => Math.max(0, Math.min(255, Math.round((v + m) * 255)));
  return `rgba(${to255(r)},${to255(g)},${to255(b)},${a.toFixed(3)})`;
}

const NAMED_COLORS: Record<string, string> = {
  transparent: 'rgba(0,0,0,0)',
  white: 'rgba(255,255,255,1)',
  black: 'rgba(0,0,0,1)',
  red: 'rgba(255,0,0,1)',
  green: 'rgba(0,128,0,1)',
  blue: 'rgba(0,0,255,1)',
  yellow: 'rgba(255,255,0,1)',
  orange: 'rgba(255,165,0,1)',
  purple: 'rgba(128,0,128,1)',
  pink: 'rgba(255,192,203,1)',
  gray: 'rgba(128,128,128,1)',
  grey: 'rgba(128,128,128,1)',
  cyan: 'rgba(0,255,255,1)',
  magenta: 'rgba(255,0,255,1)',
  lime: 'rgba(0,255,0,1)',
  silver: 'rgba(192,192,192,1)',
  gold: 'rgba(255,215,0,1)',
};

/**
 * Parse any CSS color the Neon files emit ('#rgb', '#rrggbb', rgb()/rgba(),
 * hsl()/hsla(), a small named-color table) into a normalized rgba() string
 * Skia.Color() parses. Unknown → the web safeCssColor fallback '#22c55e'.
 */
export function parseCssColor(color: unknown): string {
  if (typeof color !== 'string') return 'rgba(34,197,94,1)';
  const trimmed = color.trim();
  const hit = _cssColorCache.get(trimmed);
  if (hit) return hit;
  let out = 'rgba(34,197,94,1)';
  const low = trimmed.toLowerCase();
  if (low.startsWith('#')) {
    const body = low.slice(1);
    if (/^[0-9a-f]{3}$/.test(body)) {
      const r = parseInt(body[0]! + body[0]!, 16);
      const g = parseInt(body[1]! + body[1]!, 16);
      const b = parseInt(body[2]! + body[2]!, 16);
      out = `rgba(${r},${g},${b},1)`;
    } else if (/^[0-9a-f]{6}$/.test(body)) {
      const n = parseInt(body, 16);
      out = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},1)`;
    }
  } else if (low.startsWith('rgba(') || low.startsWith('rgb(')) {
    const parts = low.slice(low.indexOf('(') + 1, low.lastIndexOf(')')).split(',');
    const r = parseInt(parts[0] ?? '34', 10) || 0;
    const g = parseInt(parts[1] ?? '197', 10) || 0;
    const b = parseInt(parts[2] ?? '94', 10) || 0;
    const a = parts.length >= 4 ? Math.max(0, Math.min(1, parseFloat(parts[3] ?? '1') || 0)) : 1;
    out = `rgba(${r},${g},${b},${a.toFixed(3)})`;
  } else if (low.startsWith('hsl(') || low.startsWith('hsla(')) {
    const parts = low.slice(low.indexOf('(') + 1, low.lastIndexOf(')')).split(',');
    const h = parseFloat(parts[0] ?? '0') || 0;
    const s = parseFloat(parts[1] ?? '0') || 0;
    const l = parseFloat(parts[2] ?? '0') || 0;
    const a = parts.length >= 4 ? Math.max(0, Math.min(1, parseFloat(parts[3] ?? '1') || 0)) : 1;
    out = hslToRgbStr(h, s, l, a);
  } else if (NAMED_COLORS[low]) {
    out = NAMED_COLORS[low]!;
  }
  if (_cssColorCache.size >= CSS_COLOR_CAP) _cssColorCache.clear();
  _cssColorCache.set(trimmed, out);
  return out;
}

// ─── Sprite backing registry (SkImage or lazily-converted web canvas) ────────

export interface SkiaSpriteBacking {
  /** Native path: the offscreen surface snapshot. */
  image: SkImage | null;
  /** Web bridge path: the DOM canvas element (converted lazily on first draw). */
  webCanvas: unknown | null;
  /** Backing pixel dimensions (device px). */
  pxW: number;
  pxH: number;
}

const _spriteBackings = new WeakMap<object, SkiaSpriteBacking>();

/** Attach the internal Skia/DOM handle to a finished NMSprite. */
export function registerSkiaSpriteBacking(sprite: object, backing: SkiaSpriteBacking): void {
  _spriteBackings.set(sprite, backing);
}

/** Internal: resolve the backing of a sprite (null = unknown/foreign sprite). */
function spriteBacking(sprite: NMSprite | unknown): SkiaSpriteBacking | null {
  if (!sprite || typeof sprite !== 'object') return null;
  return _spriteBackings.get(sprite as object) ?? null;
}

/**
 * Lazily convert a DOM-canvas-backed sprite (created by web-ctx.ts on the
 * Expo-web export) into a CPU SkImage ONCE, then reuse it for every blit.
 * This is the web-safe replacement for Surface.MakeOffscreen sprites —
 * react-native-skia-web backs every offscreen surface with its own WebGL
 * context and Chrome kills the oldest at ~16 contexts (the documented
 * "white box" bug in snake-paints.ts). DOM 2D canvases have no such cap.
 */
function ensureImageFromWebCanvas(backing: SkiaSpriteBacking): SkImage | null {
  if (backing.image) return backing.image;
  const el = backing.webCanvas as
    | { width: number; height: number; getContext(type: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } | null } | null;
  if (!el || typeof document === 'undefined') return null;
  try {
    const c2d = el.getContext('2d');
    if (!c2d) return null;
    const px = c2d.getImageData(0, 0, backing.pxW, backing.pxH);
    const bytes = new Uint8Array(px.data.buffer, px.data.byteOffset, px.data.byteLength);
    const data = Skia.Data.fromBytes(bytes);
    const img = Skia.Image.MakeImage(
      { width: backing.pxW, height: backing.pxH, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
      data,
      backing.pxW * 4,
    );
    backing.image = img;
    return img;
  } catch {
    return null;
  }
}

// ─── Cached paints / shaders (module-level — no per-frame Maps allocated) ────

const _paintCache = new Map<string, SkPaint>();
const PAINT_CAP = 768;

function cachedPaint(key: string, make: () => SkPaint): SkPaint {
  const hit = _paintCache.get(key);
  if (hit) return hit;
  const p = make();
  if (_paintCache.size >= PAINT_CAP) {
    const first = _paintCache.keys().next().value;
    if (first !== undefined) _paintCache.delete(first);
  }
  _paintCache.set(key, p);
  return p;
}

const _shaderCache = new Map<string, SkShader>();
const SHADER_CAP = 160;

function cachedShader(key: string, make: () => SkShader): SkShader {
  const hit = _shaderCache.get(key);
  if (hit) return hit;
  const s = make();
  if (_shaderCache.size >= SHADER_CAP) {
    const first = _shaderCache.keys().next().value;
    if (first !== undefined) _shaderCache.delete(first);
  }
  _shaderCache.set(key, s);
  return s;
}

const _dashCache = new Map<string, number[] | null>();

function blendModeOf(op: string): BlendMode {
  switch (op) {
    case 'lighter': return BlendMode.Plus;
    case 'multiply': return BlendMode.Multiply;
    case 'screen': return BlendMode.Screen;
    case 'overlay': return BlendMode.Overlay;
    case 'destination-out': return BlendMode.DstOut;
    case 'copy': return BlendMode.Src;
    default: return BlendMode.SrcOver;
  }
}

function strokeCapOf(cap: string): StrokeCap {
  if (cap === 'round') return StrokeCap.Round;
  if (cap === 'square') return StrokeCap.Square;
  return StrokeCap.Butt;
}

function strokeJoinOf(join: string): StrokeJoin {
  if (join === 'round') return StrokeJoin.Round;
  if (join === 'bevel') return StrokeJoin.Bevel;
  return StrokeJoin.Miter;
}

// ─── Font resolution (repo font path: skia-web-typefaces + snake-paints) ─────

interface NeonFontSpec {
  px: number;
  kind: 'sans' | 'sansBold' | 'mono' | 'monoBold';
}

const _fontSpecCache = new Map<string, NeonFontSpec>();
const FONT_SPEC_CAP = 48;

function parseFontSpec(font: string): NeonFontSpec {
  const hit = _fontSpecCache.get(font);
  if (hit) return hit;
  // e.g. 'bold 14px sans-serif', '10px monospace', 'italic 12px sans-serif'
  const m = /^\s*(italic\s+)?(bold\s+)?([\d.]+)px\s*([^\s;].*?)\s*$/.exec(font);
  const px = m ? Math.max(1, Math.round(parseFloat(m[3] ?? '12'))) : 12;
  const bold = !!m && !!m[2];
  const family = (m ? m[4] ?? '' : '').toLowerCase();
  const mono = family.includes('mono');
  const kind: NeonFontSpec['kind'] = mono ? (bold ? 'monoBold' : 'mono') : bold ? 'sansBold' : 'sans';
  const spec: NeonFontSpec = { px, kind };
  if (_fontSpecCache.size >= FONT_SPEC_CAP) _fontSpecCache.clear();
  _fontSpecCache.set(font, spec);
  return spec;
}

const _typefaceCache = new Map<string, SkTypeface | undefined>();

function typefaceForKind(kind: NeonFontSpec['kind']): SkTypeface | undefined {
  const hit = _typefaceCache.get(kind);
  if (hit !== undefined) return hit;
  let tf: SkTypeface | undefined;
  try {
    tf =
      getWebTypeface(kind) ??
      Skia.FontMgr.System().matchFamilyStyle(
        kind === 'mono' || kind === 'monoBold' ? 'monospace' : 'sans-serif',
        kind === 'monoBold' || kind === 'sansBold' ? FontStyle.Bold : FontStyle.Normal,
      ) ?? undefined;
  } catch {
    tf = undefined;
  }
  _typefaceCache.set(kind, tf);
  return tf;
}

const _metricsCache = new Map<string, { ascent: number; descent: number }>();
const METRICS_CAP = 40;

function metricsFor(font: SkFont, spec: NeonFontSpec): { ascent: number; descent: number } {
  const hit = _metricsCache.get(spec.kind + spec.px);
  if (hit) return hit;
  let out = { ascent: -10, descent: 3 };
  try {
    const m = font.getMetrics();
    if (m && Number.isFinite(m.ascent) && Number.isFinite(m.descent)) {
      out = { ascent: m.ascent, descent: m.descent };
    }
  } catch {
    /* keep fallback */
  }
  if (_metricsCache.size >= METRICS_CAP) _metricsCache.clear();
  _metricsCache.set(spec.kind + spec.px, out);
  return out;
}

function fontFor(fontStr: string): SkFont {
  const spec = parseFontSpec(fontStr);
  return labelFont(typefaceForKind(spec.kind), spec.px);
}

// ─── Gradient object (collects stops; Skia shader built lazily + cached) ─────

type GradKind =
  | { t: 'linear'; x0: number; y0: number; x1: number; y1: number }
  | { t: 'radial'; x0: number; y0: number; r0: number; x1: number; y1: number; r1: number };

class SkiaGradient implements NMGradient {
  readonly kind: GradKind;
  private readonly _stops: Array<{ o: number; c: string }> = [];

  constructor(kind: GradKind) {
    this.kind = kind;
  }

  addColorStop(offset: number, color: string): void {
    this._stops.push({ o: Math.max(0, Math.min(1, Number.isFinite(offset) ? offset : 0)), c: parseCssColor(color) });
    // Stops added after a shader was built must bust the derived cache key —
    // the key embeds the stop list, so nothing stale can be resolved.
  }

  stopsKey(): string {
    let k = '';
    for (let i = 0; i < this._stops.length; i++) {
      const s = this._stops[i]!;
      k += `${s.o.toFixed(3)}${s.c};`;
    }
    return k;
  }

  /** Build (or fetch cached) Skia shader for this gradient geometry + stops. */
  shader(): SkShader {
    const stops = this._stops.length > 0 ? this._stops : [{ o: 0, c: 'rgba(34,197,94,1)' }, { o: 1, c: 'rgba(34,197,94,1)' }];
    const colors = stops.map((s) => Skia.Color(s.c));
    const pos = stops.map((s) => s.o);
    const key = this.key();
    return cachedShader(key, () => {
      const k = this.kind;
      if (k.t === 'linear') {
        return Skia.Shader.MakeLinearGradient(
          { x: k.x0, y: k.y0 },
          { x: k.x1, y: k.y1 },
          colors,
          pos,
          TileMode.Clamp,
        );
      }
      if (Math.abs(k.r0) < 0.0001) {
        // Canvas2D radial gradient with r0=0 — Skia's two-point conical with a
        // degenerate inner circle is the exact equivalent.
        return Skia.Shader.MakeTwoPointConicalGradient(
          { x: k.x0, y: k.y0 },
          Math.max(0.0001, k.r0),
          { x: k.x1, y: k.y1 },
          Math.max(0.0001, k.r1),
          colors,
          pos,
          TileMode.Clamp,
        );
      }
      return Skia.Shader.MakeRadialGradient(
        { x: k.x0, y: k.y0 },
        Math.max(0.0001, k.r0),
        colors,
        pos,
        TileMode.Clamp,
      );
    });
  }

  key(): string {
    const k = this.kind;
    return k.t === 'linear'
      ? `L|${k.x0.toFixed(2)},${k.y0.toFixed(2)},${k.x1.toFixed(2)},${k.y1.toFixed(2)}|${this.stopsKey()}`
      : `R|${k.x0.toFixed(2)},${k.y0.toFixed(2)},${k.r0.toFixed(3)},${k.x1.toFixed(2)},${k.y1.toFixed(2)},${k.r1.toFixed(3)}|${this.stopsKey()}`;
  }
}

// ─── NMSprite marker for the fill-as-pattern path ────────────────────────────

function isSpriteStyle(style: unknown): style is NMSprite {
  return (
    !!style &&
    typeof style === 'object' &&
    typeof (style as NMSprite).width === 'number' &&
    typeof (style as NMSprite).height === 'number'
  );
}

// ─── State snapshot (pooled — save/restore is hot in premium faces) ──────────

interface GfxState {
  fillStyle: string | NMGradient | NMSprite;
  strokeStyle: string | NMGradient | NMSprite;
  lineWidth: number;
  globalAlpha: number;
  lineCap: string;
  lineJoin: string;
  composite: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  dash: number[] | null;
}

const _statePool: GfxState[] = [];

function allocState(): GfxState {
  const pooled = _statePool.pop();
  if (pooled) return pooled;
  return {
    fillStyle: 'rgba(0,0,0,1)',
    strokeStyle: 'rgba(0,0,0,1)',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    composite: 'source-over',
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    dash: null,
  };
}

function cloneStateInto(dst: GfxState, src: GfxState): GfxState {
  dst.fillStyle = src.fillStyle;
  dst.strokeStyle = src.strokeStyle;
  dst.lineWidth = src.lineWidth;
  dst.globalAlpha = src.globalAlpha;
  dst.lineCap = src.lineCap;
  dst.lineJoin = src.lineJoin;
  dst.composite = src.composite;
  dst.font = src.font;
  dst.textAlign = src.textAlign;
  dst.textBaseline = src.textBaseline;
  dst.dash = src.dash;
  return dst;
}

// ─── SkiaGfxCtx ──────────────────────────────────────────────────────────────

export class SkiaGfxCtx implements NMGfxCtx {
  private _canvas: SkCanvas;
  private _builder: SkPathBuilder;
  private _state: GfxState = allocState();
  private _stack: GfxState[] = [];
  /** Factory-surfaces only: set by every draw op, cleared by takeSnapshot().
   *  Lets finish() be called repeatedly (S1's drawSphere blits the shared
   *  sheet via finish() PER DRAW) without re-snapshotting the GPU surface
   *  unless new pixels were actually painted. */
  private _dirty = true;

  constructor(canvas: SkCanvas) {
    this._canvas = canvas;
    this._builder = Skia.PathBuilder.Make();
  }

  /** Point this ctx at another SkCanvas (shared-ctx reuse across frames). */
  attach(canvas: SkCanvas): void {
    this._canvas = canvas;
    this.resetState();
  }

  private resetState(): void {
    while (this._stack.length > 0) {
      const s = this._stack.pop();
      if (s) _statePool.push(s);
    }
    this._state = allocState();
    this._builder.reset();
  }

  /** Factory-surface support: has anything been drawn since the last snapshot? */
  isDirty(): boolean {
    return this._dirty;
  }

  markClean(): void {
    this._dirty = false;
  }

  private markDrawn(): void {
    this._dirty = true;
  }

  // ── transform / state stack ──

  save(): void {
    this._canvas.save();
    this._stack.push(cloneStateInto(allocState(), this._state));
  }

  restore(): void {
    if (this._stack.length === 0) return;
    this._canvas.restore();
    const prev = this._stack.pop();
    if (prev) {
      _statePool.push(this._state);
      this._state = prev;
    }
  }

  translate(x: number, y: number): void {
    this._canvas.translate(x, y);
  }

  rotate(a: number): void {
    this._canvas.rotate(a * RAD2DEG, 0, 0);
  }

  scale(x: number, y: number): void {
    this._canvas.scale(x, y);
  }

  // ── path ops ──

  beginPath(): void {
    this._builder.reset();
  }

  closePath(): void {
    this._builder.close();
  }

  moveTo(x: number, y: number): void {
    this._builder.moveTo(x, y);
  }

  lineTo(x: number, y: number): void {
    this._builder.lineTo(x, y);
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this._builder.quadTo(cpx, cpy, x, y);
  }

  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void {
    this._builder.cubicTo(cp1x, cp1y, cp2x, cp2y, x, y);
  }

  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void {
    if (!(r > 0)) return;
    const sweep = normalizeArcSweep(end - start, !!ccw);
    const startX = x + Math.cos(start) * r;
    const startY = y + Math.sin(start) * r;
    const endX = x + Math.cos(start + sweep) * r;
    const endY = y + Math.sin(start + sweep) * r;
    if (this._builder.countPoints() > 0) this._builder.lineTo(startX, startY);
    else this._builder.moveTo(startX, startY);
    appendArc(this._builder, r, r, 0, x, y, endX, endY, sweep);
  }

  ellipse(x: number, y: number, rx: number, ry: number, rot: number, start: number, end: number, ccw?: boolean): void {
    if (!(rx > 0) || !(ry > 0)) return;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const pt = (a: number): [number, number] => [
      x + cosR * rx * Math.cos(a) - sinR * ry * Math.sin(a),
      y + sinR * rx * Math.cos(a) + cosR * ry * Math.sin(a),
    ];
    const sweep = normalizeArcSweep(end - start, !!ccw);
    const [sx, sy] = pt(start);
    const [ex, ey] = pt(start + sweep);
    if (this._builder.countPoints() > 0) this._builder.lineTo(sx, sy);
    else this._builder.moveTo(sx, sy);
    appendArc(this._builder, rx, ry, rot, x, y, ex, ey, sweep);
  }

  rect(x: number, y: number, w: number, h: number): void {
    // Canvas2D rect() starts a NEW closed subpath — SkPathBuilder.addRect does
    // exactly that.
    this._builder.addRect(Skia.XYWHRect(x, y, w, h));
  }

  roundRect(x: number, y: number, w: number, h: number, r: number | number[]): void {
    let rad = typeof r === 'number' ? r : uniformRadiusOf(r);
    if (!(rad > 0)) {
      this._builder.addRect(Skia.XYWHRect(x, y, w, h));
      return;
    }
    rad = Math.min(rad, Math.abs(w) / 2, Math.abs(h) / 2);
    this._builder.addRRect(Skia.RRectXY(Skia.XYWHRect(x, y, w, h), rad, rad));
  }

  // ── paint application ──

  fill(fillRule?: string): void {
    this.markDrawn();
    this.applyFill(fillRule === 'evenodd' ? FillType.EvenOdd : FillType.Winding, 'fill');
  }

  stroke(): void {
    this.markDrawn();
    this.applyStroke('path');
  }

  clip(fillRule?: string): void {
    const path = this.buildCurrentPath(fillRule === 'evenodd' ? FillType.EvenOdd : FillType.Winding);
    if (path) this._canvas.clipPath(path, ClipOp.Intersect, true);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.markDrawn();
    const style = this._state.fillStyle;
    if (isSpriteStyle(style)) {
      this.fillRectWithSprite(style, x, y, w, h);
      return;
    }
    const paint = this.makeFillPaint(style, 'frect');
    if (!paint) return;
    this._canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    this.markDrawn();
    const paint = this.makeStrokePaint('rrect');
    if (!paint) return;
    this._canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint);
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.markDrawn();
    // Canvas2D clearRect is transform-aware — clip in local space, then Src-clear.
    this._canvas.save();
    this._canvas.clipRect(Skia.XYWHRect(x, y, w, h), ClipOp.Intersect, false);
    this._canvas.clear(Skia.Color('rgba(0,0,0,0)'));
    this._canvas.restore();
  }

  // ── factories ──

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): NMGradient {
    return new SkiaGradient({ t: 'linear', x0, y0, x1, y1 });
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): NMGradient {
    return new SkiaGradient({ t: 'radial', x0, y0, r0, x1, y1, r1 });
  }

  setLineDash(segments: number[] | null): void {
    this._state.dash = segments && segments.length > 0 ? segments : null;
  }

  fillText(text: string, x: number, y: number): void {
    this.markDrawn();
    const font = fontFor(this._state.font);
    const spec = parseFontSpec(this._state.font);
    const width = measureTextCached(font, text);
    let tx = x;
    const align = this._state.textAlign;
    if (align === 'center') tx = x - width / 2;
    else if (align === 'right' || align === 'end') tx = x - width;
    // else 'left' | 'start' — draw as-is.
    const met = metricsFor(font, spec);
    const baseline = this._state.textBaseline;
    let ty = y;
    if (baseline === 'top' || baseline === 'hanging') ty = y - met.ascent;
    else if (baseline === 'middle') ty = y - (met.ascent + met.descent) / 2;
    else if (baseline === 'bottom') ty = y - met.descent;
    // else 'alphabetic' — draw as-is.
    const style = this._state.fillStyle;
    const paint = this.makeFillPaint(style, 'text');
    if (!paint) return;
    this._canvas.drawText(text, tx, ty, paint, font);
  }

  drawSprite(sprite: NMSprite, dx: number, dy: number, dw: number, dh: number,
             sx?: number, sy?: number, sw?: number, sh?: number): void {
    this.markDrawn();
    const backing = spriteBacking(sprite);
    if (!backing) return;
    let img = backing.image;
    if (!img && backing.webCanvas) img = ensureImageFromWebCanvas(backing);
    if (!img) return;
    const paint = cachedPaint(
      `img|${Math.round(this._state.globalAlpha * 100)}|${this._state.composite}`,
      () => {
        const p = Skia.Paint();
        p.setStyle(PaintStyle.Fill);
        p.setAntiAlias(false);
        p.setAlphaf(Math.max(0, Math.min(1, this._state.globalAlpha)));
        p.setBlendMode(blendModeOf(this._state.composite));
        return p;
      },
    );
    if (sx !== undefined && sy !== undefined && sw !== undefined && sh !== undefined) {
      // Source-rect blit: sx/sy/sw/sh are in the sprite's LOGICAL units —
      // scale them into the backing pixel size (web 9-arg drawImage parity).
      const kx = backing.pxW / sprite.width;
      const ky = backing.pxH / sprite.height;
      this._canvas.drawImageRect(
        img,
        Skia.XYWHRect(sx * kx, sy * ky, sw * kx, sh * ky),
        Skia.XYWHRect(dx, dy, dw, dh),
        paint,
      );
      return;
    }
    this._canvas.drawImageRect(
      img,
      Skia.XYWHRect(0, 0, backing.pxW, backing.pxH),
      Skia.XYWHRect(dx, dy, dw, dh),
      paint,
    );
  }

  // ── style accessors ──

  get fillStyle(): string | NMGradient | NMSprite {
    return this._state.fillStyle;
  }
  set fillStyle(v: string | NMGradient | NMSprite) {
    this._state.fillStyle = v;
  }
  get strokeStyle(): string | NMGradient | NMSprite {
    return this._state.strokeStyle;
  }
  set strokeStyle(v: string | NMGradient | NMSprite) {
    this._state.strokeStyle = v;
  }
  get lineWidth(): number {
    return this._state.lineWidth;
  }
  set lineWidth(v: number) {
    this._state.lineWidth = Number.isFinite(v) && v > 0 ? v : 1;
  }
  get globalAlpha(): number {
    return this._state.globalAlpha;
  }
  set globalAlpha(v: number) {
    this._state.globalAlpha = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
  }
  get lineCap(): string {
    return this._state.lineCap;
  }
  set lineCap(v: string) {
    this._state.lineCap = v;
  }
  get lineJoin(): string {
    return this._state.lineJoin;
  }
  set lineJoin(v: string) {
    this._state.lineJoin = v;
  }
  get globalCompositeOperation(): string {
    return this._state.composite;
  }
  set globalCompositeOperation(v: string) {
    this._state.composite = v;
  }
  get font(): string {
    return this._state.font;
  }
  set font(v: string) {
    this._state.font = v;
  }
  get textAlign(): string {
    return this._state.textAlign;
  }
  set textAlign(v: string) {
    this._state.textAlign = v;
  }
  get textBaseline(): string {
    return this._state.textBaseline;
  }
  set textBaseline(v: string) {
    this._state.textBaseline = v;
  }

  // ── internals ──

  private buildCurrentPath(fillType: FillType): SkPath | null {
    this._builder.setFillType(fillType);
    const path = this._builder.build();
    return path;
  }

  private dashKey(): string {
    const dash = this._state.dash;
    if (!dash) return '-';
    return dash.map((d) => d.toFixed(2)).join('_');
  }

  private makeFillPaint(style: string | NMGradient | NMSprite, tag: string): SkPaint | null {
    const alpha = Math.round(this._state.globalAlpha * 100) / 100;
    const blend = this._state.composite;
    if (typeof style === 'string') {
      const color = parseCssColor(style);
      return cachedPaint(`F|${tag}|${color}|${alpha}|${blend}`, () => {
        const p = Skia.Paint();
        p.setStyle(PaintStyle.Fill);
        p.setAntiAlias(true);
        p.setColor(Skia.Color(color));
        p.setAlphaf(alpha);
        p.setBlendMode(blendModeOf(blend));
        return p;
      });
    }
    if (isSpriteStyle(style)) {
      // Pattern fills are rare (catalog flags/coins use direct drawSprite) —
      // no paint cache; clip + tile instead.
      return null;
    }
    const grad = style as SkiaGradient;
    const key = `FG|${tag}|${grad.key()}|${alpha}|${blend}`;
    return cachedPaint(key, () => {
      const p = Skia.Paint();
      p.setStyle(PaintStyle.Fill);
      p.setAntiAlias(true);
      p.setShader(grad.shader());
      p.setAlphaf(alpha);
      p.setBlendMode(blendModeOf(blend));
      return p;
    });
  }

  private makeStrokePaint(tag: string): SkPaint | null {
    const state = this._state;
    const alpha = Math.round(state.globalAlpha * 100) / 100;
    const width = state.lineWidth;
    const cap = strokeCapOf(state.lineCap);
    const join = strokeJoinOf(state.lineJoin);
    const blend = state.composite;
    const dash = state.dash;
    const dashPart = dash ? `D${this.dashKey()}` : '-';
    const style = state.strokeStyle;
    if (typeof style === 'string') {
      const color = parseCssColor(style);
      return cachedPaint(
        `S|${tag}|${color}|${alpha}|${blend}|${width.toFixed(2)}|${cap}|${join}|${dashPart}`,
        () => this.buildStrokePaint(color, alpha, blend, width, cap, join, dash),
      );
    }
    const grad = style as SkiaGradient;
    return cachedPaint(
      `SG|${tag}|${grad.key()}|${alpha}|${blend}|${width.toFixed(2)}|${cap}|${join}|${dashPart}`,
      () => {
        const p = this.buildStrokePaint('#000000', alpha, blend, width, cap, join, dash);
        p.setShader(grad.shader());
        return p;
      },
    );
  }

  private buildStrokePaint(
    color: string,
    alpha: number,
    blend: string,
    width: number,
    cap: StrokeCap,
    join: StrokeJoin,
    dash: number[] | null,
  ): SkPaint {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Stroke);
    p.setAntiAlias(true);
    p.setColor(Skia.Color(color));
    p.setAlphaf(alpha);
    p.setStrokeWidth(width);
    p.setStrokeCap(cap);
    p.setStrokeJoin(join);
    p.setBlendMode(blendModeOf(blend));
    if (dash && dash.length > 0) {
      const key = `dash|${dash.map((d) => d.toFixed(2)).join('_')}`;
      let intervals = _dashCache.get(key);
      if (!intervals) {
        intervals = normalizeDash(dash);
        if (_dashCache.size >= 96) _dashCache.clear();
        _dashCache.set(key, intervals);
      }
      if (intervals && intervals.length >= 2) {
        p.setPathEffect(Skia.PathEffect.MakeDash(intervals, 0));
      }
    }
    return p;
  }

  private applyFill(fillType: FillType, tag: string): void {
    const style = this._state.fillStyle;
    if (isSpriteStyle(style)) {
      this.fillPathWithSprite(style, fillType);
      return;
    }
    const path = this.buildCurrentPath(fillType);
    if (!path) return;
    const paint = this.makeFillPaint(style, tag);
    if (!paint) return;
    this._canvas.drawPath(path, paint);
  }

  private applyStroke(tag: string): void {
    const path = this.buildCurrentPath(FillType.Winding);
    if (!path) return;
    const paint = this.makeStrokePaint(tag);
    if (!paint) return;
    this._canvas.drawPath(path, paint);
  }

  /** fillStyle = NMSprite (pattern): clip to the path and tile the sprite. */
  private fillPathWithSprite(sprite: NMSprite, fillType: FillType): void {
    const path = this.buildCurrentPath(fillType);
    if (!path) return;
    const backing = spriteBacking(sprite);
    if (!backing) return;
    let img = backing.image;
    if (!img && backing.webCanvas) img = ensureImageFromWebCanvas(backing);
    if (!img) return;
    const sw = sprite.width;
    const sh = sprite.height;
    if (!(sw > 0) || !(sh > 0)) return; // degenerate sprite → no infinite tile loop
    const bounds = path.getBounds();
    const alpha = Math.max(0, Math.min(1, this._state.globalAlpha));
    const paint = cachedPaint(`pat|${Math.round(alpha * 100)}|${this._state.composite}`, () => {
      const p = Skia.Paint();
      p.setStyle(PaintStyle.Fill);
      p.setAntiAlias(false);
      p.setAlphaf(alpha);
      p.setBlendMode(blendModeOf(this._state.composite));
      return p;
    });
    this._canvas.save();
    this._canvas.clipPath(path, ClipOp.Intersect, true);
    // Iteration cap: a degenerate tile size (or a pathological path bounds ×
    // tiny-tile combination) would otherwise turn one fill into millions of
    // drawImageRects and hang the renderer.
    let tiles = 0;
    const x0 = Math.floor(bounds.x / sw) * sw;
    const y0 = Math.floor(bounds.y / sh) * sh;
    for (let ty = y0; ty < bounds.y + bounds.height; ty += sh) {
      for (let tx = x0; tx < bounds.x + bounds.width; tx += sw) {
        if (++tiles > 4096) { this._canvas.restore(); return; }
        this._canvas.drawImageRect(
          img,
          Skia.XYWHRect(0, 0, backing.pxW, backing.pxH),
          Skia.XYWHRect(tx, ty, sw, sh),
          paint,
        );
      }
    }
    this._canvas.restore();
  }

  /** fillRect with a sprite fillStyle (rare) — clip + tile, path-free. */
  private fillRectWithSprite(sprite: NMSprite, x: number, y: number, w: number, h: number): void {
    const backing = spriteBacking(sprite);
    if (!backing) return;
    let img = backing.image;
    if (!img && backing.webCanvas) img = ensureImageFromWebCanvas(backing);
    if (!img) return;
    const sw = sprite.width;
    const sh = sprite.height;
    if (!(sw > 0) || !(sh > 0)) return;
    const alpha = Math.max(0, Math.min(1, this._state.globalAlpha));
    const paint = cachedPaint(`pat|${Math.round(alpha * 100)}|${this._state.composite}`, () => {
      const p = Skia.Paint();
      p.setStyle(PaintStyle.Fill);
      p.setAntiAlias(false);
      p.setAlphaf(alpha);
      p.setBlendMode(blendModeOf(this._state.composite));
      return p;
    });
    this._canvas.save();
    this._canvas.clipRect(Skia.XYWHRect(x, y, w, h), ClipOp.Intersect, true);
    let tiles2 = 0;
    const x0 = Math.floor(x / sw) * sw;
    const y0 = Math.floor(y / sh) * sh;
    for (let ty = y0; ty < y + h; ty += sh) {
      for (let tx = x0; tx < x + w; tx += sw) {
        if (++tiles2 > 4096) { this._canvas.restore(); return; }
        this._canvas.drawImageRect(
          img,
          Skia.XYWHRect(0, 0, backing.pxW, backing.pxH),
          Skia.XYWHRect(tx, ty, sw, sh),
          paint,
        );
      }
    }
    this._canvas.restore();
  }
}

// ─── arc helpers ─────────────────────────────────────────────────────────────

/** Canvas2D arc sweep normalization (spec: wrap to [0, TAU) / (-TAU, 0]). */
function normalizeArcSweep(raw: number, ccw: boolean): number {
  if (!Number.isFinite(raw)) return 0;
  if (raw >= TAU || raw <= -TAU) return ccw ? -TAU : TAU;
  let sweep = raw % TAU;
  if (ccw) {
    if (sweep > 0) sweep -= TAU;
  } else {
    if (sweep < 0) sweep += TAU;
  }
  return sweep;
}

/**
 * Append a canvas2D-style elliptical arc to the builder. The arc start point
 * is ALREADY the current point. Full circles split into two half arcs (SVG-
 * style arcToRotated drops degenerate start==end arcs) — the antipodal point
 * is derived from the arc CENTER (cx, cy).
 */
function appendArc(
  builder: SkPathBuilder,
  rx: number,
  ry: number,
  xRot: number,
  cx: number,
  cy: number,
  ex: number,
  ey: number,
  sweep: number,
): void {
  const dir = sweep < 0;
  const abs = Math.abs(sweep);
  const rotDeg = xRot * RAD2DEG;
  if (abs >= TAU - 0.0001) {
    // Antipode of the arc start (= arc start of a full loop is the point the
    // caller moved to — the end point returned to it).
    const antiX = 2 * cx - ex;
    const antiY = 2 * cy - ey;
    builder.arcToRotated(rx, ry, rotDeg, false, dir, antiX, antiY);
    builder.arcToRotated(rx, ry, rotDeg, false, dir, ex, ey);
    return;
  }
  builder.arcToRotated(rx, ry, rotDeg, abs <= Math.PI + 0.0001, dir, ex, ey);
}

function uniformRadiusOf(r: number[]): number {
  // Canvas2D roundRect radii array = [tl, tr, br, bl]. A uniform radius that
  // never overshoots any corner = the smallest finite entry (0 → square).
  let min = Infinity;
  for (let i = 0; i < r.length; i++) {
    const v = r[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < min) min = v;
  }
  return Number.isFinite(min) ? min : 0;
}

function normalizeDash(segments: number[]): number[] | null {
  // MakeDash requires an even count ≥ 2 and all-positive values.
  const vals: number[] = [];
  for (const s of segments) {
    if (Number.isFinite(s) && s > 0) vals.push(s);
  }
  if (vals.length === 0) return null;
  if (vals.length % 2 === 1) vals.push(vals[vals.length - 1]!);
  return vals;
}

// ─── Shared ctx (zero-alloc per snake per frame) ─────────────────────────────

let _sharedCtx: SkiaGfxCtx | null = null;
let _sharedCanvas: SkCanvas | null = null;

/**
 * Wrap `canvas` in an NMGfxCtx. Reuses ONE SkiaGfxCtx instance while the
 * canvas stays the same (the recorder canvas is identical for every snake in
 * a built frame), so the per-snake neon dispatch allocates nothing.
 */
export function attachSkiaCanvas(canvas: SkCanvas): NMGfxCtx {
  if (_sharedCtx && _sharedCanvas === canvas) {
    _sharedCtx.attach(canvas);
    return _sharedCtx;
  }
  if (_sharedCtx) {
    _sharedCtx.attach(canvas);
    _sharedCanvas = canvas;
    return _sharedCtx;
  }
  _sharedCtx = new SkiaGfxCtx(canvas);
  _sharedCanvas = canvas;
  return _sharedCtx;
}

// ─── NMSpriteFactory (offscreen surfaces) ────────────────────────────────────

/** Cap the sprite supersample factor — memory guard for large sheet sprites. */
const MAX_SPRITE_DEVICE_PX = 2048;

let _spriteScale = -1;

function spritePixelScale(): number {
  if (_spriteScale < 0) {
    try {
      _spriteScale = Math.max(1, Math.min(PixelRatio.get(), 2));
    } catch {
      _spriteScale = 1;
    }
  }
  return _spriteScale;
}

/** Skia sprite factory — GPU offscreen surfaces, integer device pixels. */
export function createSkiaSpriteFactory(): NMSpriteFactory {
  return {
    createSurface(w: number, h: number): { ctx: NMGfxCtx; finish(): NMSprite } {
      const width = Math.max(1, Math.round(w));
      const height = Math.max(1, Math.round(h));
      // Supersample by the device pixel ratio (capped) and snap to integer
      // pixels; never exceed MAX_SPRITE_DEVICE_PX on a side.
      const dpr = spritePixelScale();
      const scale = Math.min(dpr, MAX_SPRITE_DEVICE_PX / Math.max(width, height));
      const pw = Math.max(1, Math.round(width * scale));
      const ph = Math.max(1, Math.round(height * scale));
      const surface = Skia.Surface.MakeOffscreen(pw, ph) ?? Skia.Surface.Make(pw, ph);
      if (!surface) {
        throw new Error(`[skia-ctx] Surface.MakeOffscreen failed (${pw}x${ph})`);
      }
      const canvas = surface.getCanvas();
      if (scale !== 1) canvas.scale(scale, scale);
      const ctx = new SkiaGfxCtx(canvas);
      // PERF: S1's shared sphere sheet calls finish() on EVERY blit
      // (neon-serpents.ts drawSphere :432). Snapshotting a 2048×2048 GPU
      // surface per blit would stall the frame — cache the SkImage and only
      // re-snapshot when the surface ctx actually drew since the last
      // snapshot (paintSphere paints a new color slot once, then the sheet is
      // blitted dozens of times untouched).
      let cachedImage: SkImage | null = null;
      let cachedSprite: NMSprite | null = null;
      return {
        ctx,
        finish(): NMSprite {
          if (!cachedSprite || ctx.isDirty()) {
            cachedImage = surface.makeImageSnapshot();
            ctx.markClean();
            if (!cachedSprite) {
              cachedSprite = { width, height };
            }
            registerSkiaSpriteBacking(cachedSprite, { image: cachedImage, webCanvas: null, pxW: pw, pxH: ph });
          }
          return cachedSprite;
        },
      };
    },
  };
}

/** Internal: pull the SkImage snapshot out of a finished sprite (previews). */
export function getSkImageFromSprite(sprite: NMSprite | unknown): SkImage | null {
  const backing = spriteBacking(sprite);
  if (!backing) return null;
  if (backing.image) return backing.image;
  if (backing.webCanvas) return ensureImageFromWebCanvas(backing);
  return null;
}
