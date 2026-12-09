// ============================================================================
// snake-paints.ts — module-level cached Skia paints, shaders and sprites
// ============================================================================
// The #1 native performance rule (mirrors the web's _circleCache /
// _boostGlowCache / _glowSpriteCache discipline): NO Skia.Color() hex parsing
// and NO gradient/mask-filter construction inside hot draw loops. Everything
// here is keyed by (color | quantized radius | alpha) and evicted FIFO when a
// cap is hit, so a 60fps frame only ever does cache HITS + recorded draw ops.
//
// Canvas2D → Skia feature mapping used throughout the port:
//   ctx.createRadialGradient fill  → cached SkImage sprite (blitted per segment)
//   ctx.shadowBlur                 → Skia.MaskFilter.MakeBlur (BlurStyle.Normal)
//   ctx.globalCompositeOperation='lighter' → paint.setBlendMode(BlendMode.Plus)

import {
  Skia,
  PaintStyle,
  StrokeCap,
  StrokeJoin,
  BlendMode,
  BlurStyle,
  TileMode,
} from '@shopify/react-native-skia';
import type { SkPaint, SkImage, SkColor, SkTypeface, SkFont, SkRect, SkShader } from '@shopify/react-native-skia';

// ─── Color helpers (all cached — no per-frame parsing) ──────────────────────

const _rgbCache = new Map<string, [number, number, number]>();

/** Parse '#rrggbb' → [r,g,b] (cached). Unknown/invalid → [136,136,136]. */
export function hexToRgb(hex: string): [number, number, number] {
  const hit = _rgbCache.get(hex);
  if (hit) return hit;
  let out: [number, number, number];
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    const n = parseInt(hex.slice(1), 16);
    out = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  } else {
    out = [136, 136, 136];
  }
  if (_rgbCache.size > 512) _rgbCache.clear();
  _rgbCache.set(hex, out);
  return out;
}

const _hexCache = new Map<string, string>();

/** Lighten a hex color by factor 0–1 (web cosmetics-utils lightenHex, cached). */
export function lightenHex(hex: string, factor: number): string {
  const key = `${hex}|${Math.round(factor * 100)}`;
  const hit = _hexCache.get(key);
  if (hit) return hit;
  const [r, g, b] = hexToRgb(hex);
  const f = Math.max(0, Math.min(1, factor));
  const out =
    '#' +
    [r, g, b]
      .map((c) => Math.round(c + (255 - c) * f).toString(16).padStart(2, '0'))
      .join('');
  if (_hexCache.size > 512) _hexCache.clear();
  _hexCache.set(key, out);
  return out;
}

/** Darken a hex color by factor 0–1 (web cosmetics-utils darkenHex, cached). */
export function darkenHex(hex: string, factor: number): string {
  const key = `-${hex}|${Math.round(factor * 100)}`;
  const hit = _hexCache.get(key);
  if (hit) return hit;
  const [r, g, b] = hexToRgb(hex);
  const f = Math.max(0, Math.min(1, factor));
  const out =
    '#' +
    [r, g, b]
      .map((c) => Math.round(c * (1 - f)).toString(16).padStart(2, '0'))
      .join('');
  if (_hexCache.size > 512) _hexCache.clear();
  _hexCache.set(key, out);
  return out;
}

const _skColorCache = new Map<string, SkColor>();

/** Cached Skia.Color() — hex string → SkColor without re-parsing per frame. */
export function skColor(hex: string): SkColor {
  let c = _skColorCache.get(hex);
  if (!c) {
    c = Skia.Color(hex);
    if (_skColorCache.size > 512) _skColorCache.clear();
    _skColorCache.set(hex, c);
  }
  return c;
}

const _alphaOfCache = new Map<string, number>();

/** Alpha baked INTO a CSS color string ('rgba(r,g,b,0.06)' → 0.06; hex → 1).
 *  CRITICAL: the paint helpers multiply this by their `alpha` argument —
 *  setAlphaf() REPLACES the paint alpha, so a bare setAlphaf(1) on an
 *  'rgba(...,0.06)' string painted FULL-OPAQUE (the background grid bug:
 *  web draws a 6% white grid, native drew solid white lines). Web semantics
 *  = CSS color alpha × canvas globalAlpha, so helpers must MULTIPLY. */
export function alphaOfColorString(color: string): number {
  const hit = _alphaOfCache.get(color);
  if (hit !== undefined) return hit;
  let a = 1;
  const m = /^rgba?\(([^)]*)\)$/i.exec(color.trim());
  if (m) {
    const parts = m[1].split(',');
    if (parts.length >= 4) {
      const v = parseFloat(parts[3]);
      if (Number.isFinite(v)) a = Math.max(0, Math.min(1, v));
    }
  }
  if (_alphaOfCache.size > 512) _alphaOfCache.clear();
  _alphaOfCache.set(color, a);
  return a;
}

/** Effective paint alpha for a CSS color string + explicit alpha param:
 *  the string's embedded alpha × the caller's globalAlpha. */
function effectiveAlpha(color: string, alpha: number): number {
  return Math.max(0, Math.min(1, alphaOfColorString(color) * alpha));
}

// ─── Flat fill / stroke paints ──────────────────────────────────────────────

const _fillCache = new Map<string, SkPaint>();
const FILL_CAP = 384;

/** Cached fill paint. Alpha is quantized to 2dp — small palette of keys.
 *  Effective alpha = rgba-string alpha × `alpha` (web globalAlpha semantics). */
export function fillPaint(hex: string, alpha = 1): SkPaint {
  const ea = effectiveAlpha(hex, alpha);
  const key = `${hex}|${Math.round(ea * 100)}`;
  let p = _fillCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setColor(skColor(hex));
    p.setAlphaf(ea);
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    if (_fillCache.size >= FILL_CAP) {
      const first = _fillCache.keys().next().value;
      if (first !== undefined) _fillCache.delete(first);
    }
    _fillCache.set(key, p);
  }
  return p;
}

const _strokeCache = new Map<string, SkPaint>();
const STROKE_CAP = 384;

/**
 * Cached stroke paint. `width` is NOT quantized (line widths vary with zoom) —
 * instead callers should pass already-computed values; the cap evicts stale
 * widths at the same cadence the palette changes.
 */
export function strokePaint(
  hex: string,
  width: number,
  alpha = 1,
  roundCap = false,
): SkPaint {
  const ea = effectiveAlpha(hex, alpha);
  const key = `${hex}|${Math.round(ea * 100)}|${roundCap ? 1 : 0}|${width.toFixed(2)}`;
  let p = _strokeCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setColor(skColor(hex));
    p.setAlphaf(ea);
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeWidth(width);
    p.setStrokeJoin(StrokeJoin.Round);
    if (roundCap) p.setStrokeCap(StrokeCap.Round);
    p.setAntiAlias(true);
    if (_strokeCache.size >= STROKE_CAP) {
      const first = _strokeCache.keys().next().value;
      if (first !== undefined) _strokeCache.delete(first);
    }
    _strokeCache.set(key, p);
  }
  return p;
}

const _additiveCache = new Map<string, SkPaint>();

/** Additive ('lighter') fill paint — the Skia equivalent of globalCompositeOperation='lighter'.
 *  Effective alpha = rgba-string alpha × `alpha` (web globalAlpha semantics). */
export function additiveFillPaint(hex: string, alpha = 1): SkPaint {
  const ea = effectiveAlpha(hex, alpha);
  const key = `${hex}|${Math.round(ea * 100)}`;
  let p = _additiveCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setColor(skColor(hex));
    p.setAlphaf(ea);
    p.setStyle(PaintStyle.Fill);
    p.setBlendMode(BlendMode.Plus);
    p.setAntiAlias(true);
    if (_additiveCache.size >= 128) {
      const first = _additiveCache.keys().next().value;
      if (first !== undefined) _additiveCache.delete(first);
    }
    _additiveCache.set(key, p);
  }
  return p;
}

const _addStrokeCache = new Map<string, SkPaint>();

/** Additive ('lighter') stroke paint — demo-skin glow spine passes.
 *  Effective alpha = rgba-string alpha × `alpha` (web globalAlpha semantics). */
export function additiveStrokePaint(hex: string, width: number, alpha = 1, roundCap = false): SkPaint {
  const ea = effectiveAlpha(hex, alpha);
  const key = `${hex}|${Math.round(ea * 100)}|${roundCap ? 1 : 0}|${width.toFixed(2)}`;
  let p = _addStrokeCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setColor(skColor(hex));
    p.setAlphaf(ea);
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeWidth(width);
    p.setStrokeJoin(StrokeJoin.Round);
    if (roundCap) p.setStrokeCap(StrokeCap.Round);
    p.setBlendMode(BlendMode.Plus);
    p.setAntiAlias(true);
    if (_addStrokeCache.size >= 128) {
      const first = _addStrokeCache.keys().next().value;
      if (first !== undefined) _addStrokeCache.delete(first);
    }
    _addStrokeCache.set(key, p);
  }
  return p;
}

const _blurCache = new Map<string, SkPaint>();

/** Blurred fill paint (shadowBlur equivalent) — lava aura / glow blobs.
 *  Effective alpha = rgba-string alpha × `alpha` (web globalAlpha semantics). */
export function blurFillPaint(hex: string, sigma: number, alpha = 1): SkPaint {
  const ea = effectiveAlpha(hex, alpha);
  const key = `${hex}|${Math.round(sigma * 2)}|${Math.round(ea * 100)}`;
  let p = _blurCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setColor(skColor(hex));
    p.setAlphaf(ea);
    p.setStyle(PaintStyle.Fill);
    p.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, sigma, false));
    p.setAntiAlias(true);
    if (_blurCache.size >= 96) {
      const first = _blurCache.keys().next().value;
      if (first !== undefined) _blurCache.delete(first);
    }
    _blurCache.set(key, p);
  }
  return p;
}

// ─── Direct-draw gradient paints (ZERO offscreen surfaces) ──────────────────
// The web bakes glow/gradient sprites with 2D OffscreenCanvas contexts —
// browsers allow hundreds of those. react-native-skia-web backs EVERY
// Skia.Surface.MakeOffscreen with its own WebGL context; Chrome caps ~16
// active WebGL contexts, kills the oldest ("WARNING: Too many active WebGL
// contexts. Oldest context will be lost."), and every cached sprite blit
// whose backing context died paints as a solid WHITE BOX — the reported
// "white box near the head while boosting". Per-frame cache misses also
// stalled the rAF loop 50-280ms. All former sprites are drawn DIRECTLY with
// cached gradient paints below: identical stops/geometry to the web sprites,
// zero WebGL contexts, zero snapshot churn.

const _directPaintCache = new Map<string, SkPaint>();
const DIRECT_PAINT_CAP = 256;

function bucketR(r: number): number {
  return Math.max(1, Math.round(r));
}

function alphaKey(alpha: number): number {
  return Math.round(Math.max(0, Math.min(1, alpha)) * 100);
}

function cachePaint(key: string, make: () => SkPaint): SkPaint {
  const hit = _directPaintCache.get(key);
  if (hit) return hit;
  const p = make();
  if (_directPaintCache.size >= DIRECT_PAINT_CAP) {
    const first = _directPaintCache.keys().next().value;
    if (first !== undefined) _directPaintCache.delete(first);
  }
  _directPaintCache.set(key, p);
  return p;
}

/**
 * 3D-shaded circle — web getCachedGradientCircle (render-snake-atlas
 * :276-314): radial lighten(0.3) → color → darken(0.3), light offset toward
 * the upper-left (−0.3r, −0.3r). Draw with canvas.translate(x, y) then
 * drawCircle(0, 0, r, paint); canvas.scale(pulse, pulse) reproduces the web's
 * ±8% epic sprite stretch exactly.
 */
export function gradCirclePaint(hex: string, r: number, alpha = 1): SkPaint {
  const R = bucketR(r);
  const a = alphaKey(alpha);
  return cachePaint(`gc|${hex}|${R}|${a}`, () => {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setAlphaf(a / 100);
    p.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: -R * 0.3, y: -R * 0.3 },
        R,
        [skColor(lightenHex(hex, 0.3)), skColor(hex), skColor(darkenHex(hex, 0.3))],
        [0, 0.5, 1],
        TileMode.Clamp,
      ),
    );
    return p;
  });
}

/**
 * Soft halo underlay — web getGlowSprite layer 1 (cosmetics-utils :392-445):
 * radius r*2.8, stops color@0.45 → color@0.15 → transparent @ [0, 0.5, 1].
 * Draw with canvas.translate(x, y) then drawCircle(0, 0, r * 2.8, paint).
 */
export function shapeHaloPaint(hex: string, r: number, alpha = 1): SkPaint {
  const R = bucketR(r);
  const a = alphaKey(alpha);
  return cachePaint(`hl|${hex}|${R}|${a}`, () => {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setAlphaf(a / 100);
    p.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: 0, y: 0 },
        R * 2.8,
        [
          skColorWithAlpha(hex, 0.45),
          skColorWithAlpha(hex, 0.15),
          skColorWithAlpha(hex, 0),
        ],
        [0, 0.5, 1],
        TileMode.Clamp,
      ),
    );
    return p;
  });
}

/**
 * Screen-space fixed-light head shading — web render-snake-atlas :1301-1322:
 * two-point conical white 0.30 → white 0.05 → transparent → black 0.28 rim.
 * The light never rotates with the head (fixes the tilt illusion). Draw with
 * canvas.translate(x, y) then drawCircle(0, 0, r, paint) — the circle itself
 * bounds the fill, so the web's clip is unnecessary.
 */
export function headShadePaint(r: number): SkPaint {
  const R = bucketR(r);
  return cachePaint(`hsh|${R}`, () => {
    const p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(true);
    p.setShader(
      Skia.Shader.MakeTwoPointConicalGradient(
        { x: -R * 0.3, y: -R * 0.3 },
        R * 0.05,
        { x: R * 0.1, y: R * 0.1 },
        R * 1.05,
        [
          skColorWithAlpha('#ffffff', 0.3),
          skColorWithAlpha('#ffffff', 0.05),
          skColorWithAlpha('#000000', 0),
          skColorWithAlpha('#000000', 0.28),
        ],
        [0, 0.45, 0.55, 1],
        TileMode.Clamp,
      ),
    );
    return p;
  });
}

function evict(cache: Map<string, unknown>, cap: number): void {
  if (cache.size >= cap) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
}

const _boostGlowShaderCache = new Map<string, SkShader>();
const BOOST_GLOW_SHADER_CAP = 96;

/**
 * Cached radial-gradient SHADER twin of the web's getCachedBoostGlow sprite
 * (atlas :322-356): glowR = r*2.5, color lighten(color,0.4), inner radius
 * r*0.5, alpha stops 0.5/0.25/0.08/0 at 0/0.4/0.7/1. Centered at local (0,0)
 * — draw via canvas.save/translate/drawCircle so one shader serves every
 * segment. Alpha pulses ride on the PAINT (per-frame), never the shader.
 */
export function boostGlowShader(color: string, r: number): SkShader | null {
  if (!Number.isFinite(r) || r <= 0) r = 3;
  const key = `${color}|${Math.round(r)}`;
  const hit = _boostGlowShaderCache.get(key);
  if (hit) return hit;
  const glowR = r * 2.5;
  const glow = lightenHex(color, 0.4);
  const shader = Skia.Shader.MakeRadialGradient(
    { x: 0, y: 0 },
    glowR,
    [
      skColorWithAlpha(glow, 0.5),
      skColorWithAlpha(glow, 0.25),
      skColorWithAlpha(glow, 0.08),
      skColorWithAlpha(glow, 0),
    ],
    [0, 0.4, 0.7, 1],
    TileMode.Clamp,
  );
  evict(_boostGlowShaderCache, BOOST_GLOW_SHADER_CAP);
  _boostGlowShaderCache.set(key, shader);
  return shader;
}

/**
 * Per-segment boost glow paint (web :1063-1077 & :1039-1054): cached gradient
 * shader + per-frame pulse alpha, SrcOver (the web draws these with plain
 * globalAlpha drawImage — NOT 'lighter').
 */
export function boostGlowPaint(color: string, r: number, alpha: number): SkPaint {
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Fill);
  paint.setAntiAlias(true);
  paint.setAlphaf(Math.max(0, Math.min(1, alpha)));
  const shader = boostGlowShader(color, r);
  if (shader) paint.setShader(shader);
  else paint.setColor(skColorWithAlpha(lightenHex(color, 0.4), 0.5));
  return paint;
}

/**
 * Direct radial-gradient head glow paint — the Skia twin of
 * ctx.createRadialGradient(hsx,hsy,r0,hsx,hsy,r1) + arc.fill. Gradient is
 * centered at local (0,0) from r0→r1 with caller-supplied stops (hex + alpha;
 * hex-only palette so skColorWithAlpha parses them); draw via
 * save/translate(head)/drawCircle. `plus` mirrors the web's
 * globalCompositeOperation='lighter' (BlendMode.Plus), otherwise SrcOver.
 */
export function headGlowPaint(
  r0: number,
  r1: number,
  stops: Array<{ p: number; c: string; a: number }>,
  plus: boolean,
): SkPaint {
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Fill);
  paint.setAntiAlias(true);
  paint.setShader(
    Skia.Shader.MakeRadialGradient(
      { x: 0, y: 0 },
      Math.max(0.001, r1),
      stops.map((s) => skColorWithAlpha(s.c, s.a)),
      stops.map((s) => s.p),
      TileMode.Clamp,
    ),
  );
  if (plus) paint.setBlendMode(BlendMode.Plus);
  return paint;
}

const _rgbaCache = new Map<string, SkColor>();

function skColorWithAlpha(hex: string, alpha: number): SkColor {
  const key = `${hex}|${Math.round(alpha * 100)}`;
  const hit = _rgbaCache.get(key);
  if (hit) return hit;
  const [r, g, b] = hexToRgb(hex);
  const c: SkColor = Skia.Color(`rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`);
  if (_rgbaCache.size > 384) _rgbaCache.clear();
  _rgbaCache.set(key, c);
  return c;
}

// ─── Cached label fonts + measureText ───────────────────────────────────────

const _fontCache = new Map<string, SkFont>();
/** Typeface identity ids — the cache is keyed (face|size) so a frame that
 *  mixes mono (chips/minimap) and sans (name labels, B5) does NOT thrash. */
const _typefaceIds = new Map<SkTypeface, number>();
let _typefaceSeq = 0;

function typefaceId(t: SkTypeface | undefined): string {
  if (t === undefined) return 'default';
  let id = _typefaceIds.get(t);
  if (id === undefined) {
    id = _typefaceSeq++;
    _typefaceIds.set(t, id);
    if (_typefaceIds.size > 64) _typefaceIds.clear();
  }
  return String(id);
}

/** Cached SkFont per (typeface|rounded px size). `typeface` undefined →
 *  Skia.Font falls back to the system default face. */
export function labelFont(typeface: SkTypeface | undefined, sizePx: number): SkFont {
  const px = Math.max(6, Math.round(sizePx));
  const key = `${typefaceId(typeface)}|${px}`;
  let f = _fontCache.get(key);
  if (!f) {
    f = Skia.Font(typeface, px);
    if (_fontCache.size >= 24) {
      const first = _fontCache.keys().next().value;
      if (first !== undefined) _fontCache.delete(first);
    }
    _fontCache.set(key, f);
  }
  return f;
}

const _measureCache = new Map<string, number>();
const MEASURE_CAP = 192;
/** Font-object identity ids — mono and sans fonts of the same px size must
 *  not share measure entries (name labels vs chips pills, B5). */
const _fontObjIds = new WeakMap<SkFont, number>();
let _fontObjSeq = 0;

function fontObjId(font: SkFont): number {
  let id = _fontObjIds.get(font);
  if (id === undefined) {
    id = _fontObjSeq++;
    _fontObjIds.set(font, id);
  }
  return id;
}

/** Cached measureText keyed by (font id|px|text) — label widths repeat every frame. */
export function measureTextCached(font: SkFont, text: string): number {
  const key = `${fontObjId(font)}|${Math.round(font.getSize())}|${text}`;
  const hit = _measureCache.get(key);
  if (hit !== undefined) return hit;
  const w = font.measureText(text).width;
  if (_measureCache.size >= MEASURE_CAP) _measureCache.clear();
  _measureCache.set(key, w);
  return w;
}

/** Convenience: src rect covering a whole sprite. */
export function spriteRect(img: SkImage): SkRect {
  return Skia.XYWHRect(0, 0, img.width(), img.height());
}
