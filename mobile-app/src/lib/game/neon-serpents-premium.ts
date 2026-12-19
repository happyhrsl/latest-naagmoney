// ============================================================================
// Neon Serpents PREMIUM engine — faithful TypeScript port of the premium
// skin machinery from the Neon Serpents reference file (neon-serpents.html):
// vehicles (car/DECO/heads), beads (BEAD/bead/slabBase), and the set-2
// shape/motif/pattern/limb engine (mkBead B, mkPat Tp, mkCrit Kr + PAT/OV/M/
// ACC/AP tables) plus the full 60-entry PREM_DEFS and 160-entry PREM2 lists.
//
// Every body slice and head is drawn in code in UNIT space: +x is the
// direction of travel, the body is ~1 unit half-width, 1 unit = segment
// radius r (the caller sets translate/rotate/scale before calling seg/head).
// Only the rear half (x from -.6 to -.05) of a slice stays visible — the
// slice nearer the head paints over the front half — so details are placed
// in that strip (BX is its middle).
//
// SSR-SAFE / NATIVE-SAFE: no DOM/Canvas calls at module evaluation time —
// sprites are created lazily inside draw calls only.
//
// NATIVE PORT (Skia-backed): all canvas access goes through the NMGfxCtx /
// NMSpriteFactory seam (./neon-ctx.ts). Sprites are created lazily via the
// platform-installed factory — no DOM types or calls anywhere; module
// evaluation stays 100% canvas-free.
// ============================================================================

import type { NeonSegCtx } from './neon-serpents';
import { getNMSpriteFactory } from './neon-ctx';
import type { NMGfxCtx, NMSprite } from './neon-ctx';

const TAU = Math.PI * 2;
const PI = Math.PI;
const SIDES = [1, -1] as const;
// Middle of the visible rear strip (see header comment).
const BX = -0.32;

// ─── Color helpers ──────────────────────────────────────────────────────────

function rgbOf(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(h: string, t: 'w' | 'k', f: number): string {
  const a = rgbOf(h);
  const b = t === 'w' ? [255, 255, 255] : [0, 0, 0];
  return (
    'rgb(' +
    a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',') +
    ')'
  );
}
function lerpC(a: string, b: string, t: number): string {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return (
    'rgb(' +
    Math.round(x[0] + (y[0] - x[0]) * t) +
    ',' +
    Math.round(x[1] + (y[1] - x[1]) * t) +
    ',' +
    Math.round(x[2] + (y[2] - x[2]) * t) +
    ')'
  );
}
function hsh(a: number): number {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
function pm(n: number, m: number): number {
  return ((n % m) + m) % m;
}
function tri(x: number): number {
  x = x - Math.floor(x);
  return x < 0.5 ? x * 2 : 2 - x * 2;
}
function hexOf(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => ('0' + Math.round(v).toString(16)).slice(-2))
      .join('')
  );
}
export function rampOf(stops: string[], N: number, cyc: boolean): string[] {
  const out: string[] = [];
  for (let i = 0; i < N; i++) {
    const f = cyc ? (i / N) * stops.length : (i / (N - 1)) * (stops.length - 1);
    const k = Math.floor(f);
    const fr = f - k;
    const a = rgbOf(stops[k % stops.length]);
    const b = rgbOf(stops[cyc ? (k + 1) % stops.length : Math.min(k + 1, stops.length - 1)]);
    out.push(hexOf(a[0] + (b[0] - a[0]) * fr, a[1] + (b[1] - a[1]) * fr, a[2] + (b[2] - a[2]) * fr));
  }
  return out;
}

// ─── 3D sphere sprite (identical to the reference implementation) ──────────

const _sprCache = new Map<string, NMSprite>();

// ─── PREMIUM SPHERE-CACHE BOUND FIX (2026-12-13) ───────────────────────────
// CONTEXT-LOSS ROOT CAUSE #2 (the one that actually killed the game): unlike
// the base sphere cache (bounded LRU, cap 1024), THIS cache was UNBOUNDED —
// every fixed hex in the ~470-skin premium catalog (BEAD/DECO/PLC palettes,
// ~1-3k distinct colors) minted a live 128×128 GPU-backed canvas that was
// NEVER evicted, even after the owning bot died and its skin never rendered
// again. Offline, bots cycle the whole catalog as they respawn, so the cache
// grew without limit (~64KB GPU memory per entry) — Chrome answers that by
// slowing compositing first (the online "lag") and then killing the 2D
// context ("context lost" white-out) a few minutes in. Bounded LRU with
// touch-on-hit + key quantization, mirroring the base cache fix in
// neon-serpents.ts. Visible working set is small (~40 visible snakes × a
// few colors each), so 512 slots rarely thrash.
const PREMIUM_SPHERE_CACHE_CAP = 512;

function premiumSphereKey(hex: string): string {
  // Only quantize real #rrggbb/#rgb hex; other color strings pass through.
  if (typeof hex !== 'string' || !hex.trim().startsWith('#')) return hex;
  const v = rgbOf(hex);
  // 16 levels/channel (step 17, 15×17 = 255 — no overflow at pure white).
  // ≤8/255 per channel of drift vs the exact color: invisible on screen.
  return hexOf(
    Math.min(255, Math.round(v[0] / 17) * 17),
    Math.min(255, Math.round(v[1] / 17) * 17),
    Math.min(255, Math.round(v[2] / 17) * 17),
  );
}

/**
 * WHITE-FLASH RECOVERY FIX (2026-12-13): the premium sphere sprites cached
 * here are GPU-backed canvases — the same silent browser blanking that
 * kills the base neon sprites kills these too. Symptom: premium (`nsx-*`)
 * and 260-catalog skins render as NOTHING (empty segment slices) after a
 * white flash, in game AND in the skins/shop/lab preview cards, while
 * base-skin sprites recover via invalidateNeonSpriteCaches(). This hook
 * lets the global recovery engine drop the cache so the next draw call
 * re-rasterizes it from code.
 */
let _premiumSpriteGeneration = 0;
export function invalidatePremiumSpriteCaches(): void {
  _sprCache.clear();
  _premiumSpriteGeneration++;
}

/** Current premium sprite-cache generation — bumped by invalidation. */
export function getPremiumSpriteGeneration(): number {
  return _premiumSpriteGeneration;
}

/** Probe sample for the global GPU-cache health engine (may be null).
 * Web returned the live canvas; the native seam (NMSprite is opaque to the
 * engine) hands back the sprite's pixel size instead. */
export function probePremiumSpriteCache(): { family: string; key: string; size: number } | null {
  for (const [key, spr] of _sprCache) return { family: 'premium', key, size: spr.width * spr.height };
  return null;
}

/** DIAG: live entry count for the premium sprite cache. */
export function getPremiumSpriteCacheSize(): number {
  return _sprCache.size;
}

function sphere(hex: string): NMSprite | null {
  const key = premiumSphereKey(hex);
  const cached = _sprCache.get(key);
  if (cached) {
    // LRU touch: re-insert so recently used colors move to the back of the
    // Map and are never the eviction victim (Map preserves insertion order).
    _sprCache.delete(key);
    _sprCache.set(key, cached);
    return cached;
  }
  // Native seam: sprites come from the platform factory (installed at boot).
  // Without it (server routes, pre-boot) return null; call sites skip the
  // sprite draw and keep painting everything else.
  const f = getNMSpriteFactory();
  if (!f) return null;
  const S = 128;
  const s = f.createSurface(S, S);
  const g = s.ctx;
  const h = S / 2;
  g.fillStyle = mix(hex, 'k', 0.62);
  g.beginPath();
  g.arc(h, h, h, 0, TAU);
  g.fill();
  const gr = g.createRadialGradient(h * 0.68, h * 0.6, h * 0.04, h, h, h * 0.95);
  gr.addColorStop(0, mix(hex, 'w', 0.62));
  gr.addColorStop(0.28, mix(hex, 'w', 0.2));
  gr.addColorStop(0.62, hex);
  gr.addColorStop(1, mix(hex, 'k', 0.5));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(h, h, h * 0.94, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.14)';
  g.lineWidth = h * 0.08;
  g.beginPath();
  g.arc(h, h, h * 0.8, 0.12 * Math.PI, 0.62 * Math.PI);
  g.stroke();
  const sp = g.createRadialGradient(h * 0.64, h * 0.56, 0, h * 0.64, h * 0.56, h * 0.3);
  sp.addColorStop(0, 'rgba(255,255,255,.82)');
  sp.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sp;
  g.beginPath();
  g.arc(h * 0.64, h * 0.56, h * 0.3, 0, TAU);
  g.fill();
  const spr = s.finish();
  _sprCache.set(key, spr);
  if (_sprCache.size > PREMIUM_SPHERE_CACHE_CAP) {
    const oldest = _sprCache.keys().next().value;
    if (oldest !== undefined) _sprCache.delete(oldest);
  }
  return spr;
}
function star4(g: NMGfxCtx, x: number, y: number, sz: number): void {
  g.beginPath();
  g.moveTo(x, y - sz);
  g.quadraticCurveTo(x, y, x + sz, y);
  g.quadraticCurveTo(x, y, x, y + sz);
  g.quadraticCurveTo(x, y, x - sz, y);
  g.quadraticCurveTo(x, y, x, y - sz);
  g.fill();
}

// ─── Primitive shape helpers (unit space) ───────────────────────────────────

type G = NMGfxCtx;

function C(g: G, x: number, y: number, r: number, f?: string | null, s?: string | null, lw?: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.05; g.strokeStyle = s; g.stroke(); }
}
function E(g: G, x: number, y: number, rx: number, ry: number, rot?: number, f?: string | null, s?: string | null, lw?: number): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.05; g.strokeStyle = s; g.stroke(); }
}
function P(g: G, p: number[], f?: string | null, s?: string | null, lw?: number): void {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.05; g.strokeStyle = s; g.lineJoin = 'round'; g.stroke(); }
}
function L(g: G, p: number[], s: string, lw?: number): void {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.lineWidth = lw || 0.06;
  g.strokeStyle = s;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}
function RR(g: G, x: number, y: number, w: number, h: number, rd: number, f?: string | null, s?: string | null, lw?: number): void {
  const x0 = x - w / 2;
  const y0 = y - h / 2;
  const rr = Math.min(rd, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x0 + rr, y0);
  g.lineTo(x0 + w - rr, y0);
  g.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + rr);
  g.lineTo(x0 + w, y0 + h - rr);
  g.quadraticCurveTo(x0 + w, y0 + h, x0 + w - rr, y0 + h);
  g.lineTo(x0 + rr, y0 + h);
  g.quadraticCurveTo(x0, y0 + h, x0, y0 + h - rr);
  g.lineTo(x0, y0 + rr);
  g.quadraticCurveTo(x0, y0, x0 + rr, y0);
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.05; g.strokeStyle = s; g.stroke(); }
}
function SH(g: G, x: number, y: number, w: number, h: number): void {
  g.fillStyle = 'rgba(255,255,255,.2)';
  g.fillRect(x - w / 2, y - h / 2, w, h * 0.34);
  g.fillStyle = 'rgba(0,0,0,.24)';
  g.fillRect(x - w / 2, y + h * 0.18, w, h * 0.32);
}
function STAR(g: G, x: number, y: number, ro: number, ri: number, rot: number, f?: string | null, s?: string | null, lw?: number): void {
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = rot + (k * Math.PI) / 5 - Math.PI / 2;
    const rr = k % 2 ? ri : ro;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.05; g.strokeStyle = s; g.lineJoin = 'round'; g.stroke(); }
}
function polyP(g: G, n: number, rad: number, f?: string | null, s?: string | null, lw?: number, rot?: number): void {
  g.beginPath();
  for (let k = 0; k < n; k++) {
    const an = (rot || 0) + (k * TAU) / n;
    g.lineTo(Math.cos(an) * rad, Math.sin(an) * rad);
  }
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.lineWidth = lw || 0.04; g.strokeStyle = s; g.lineJoin = 'round'; g.stroke(); }
}

// ─── Set-2 path engine: ngon/star/heart/rounded-rect + composite shapes ────

function rrP(g: G, x: number, y: number, w: number, h: number, r: number): void {
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function ngonP(g: G, n: number, r: number, rot: number): void {
  for (let k = 0; k < n; k++) {
    const a = rot + (k * TAU) / n;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
}
function starP(g: G, n: number, ro: number, ri: number, rot: number): void {
  for (let k = 0; k < n * 2; k++) {
    const a = (rot || 0) + (k * Math.PI) / n;
    const rr = k % 2 ? ri : ro;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
}
function heartP(g: G, r: number): void {
  g.moveTo(0, 0.9 * r);
  g.bezierCurveTo(-1.3 * r, 0.1 * r, -0.9 * r, -0.9 * r, 0, -0.35 * r);
  g.bezierCurveTo(0.9 * r, -0.9 * r, 1.3 * r, 0.1 * r, 0, 0.9 * r);
  g.closePath();
}

type ShapeKind =
  | 'square' | 'pill' | 'diamond' | 'tri' | 'pent' | 'hex' | 'oct'
  | 'star4' | 'star5' | 'star8' | 'burst' | 'heart' | 'drop' | 'cross'
  | 'clover' | 'crescent' | 'leaf' | 'shield' | 'ring' | 'cog' | 'cloud'
  | 'bolt' | 'chevron' | 'lens' | 'spade' | 'club' | 'circle';

function shapeP(g: G, k: ShapeKind, r: number): void {
  let q: number;
  let a: number;
  let b: number;
  g.beginPath();
  switch (k) {
    case 'square': rrP(g, -r * 0.85, -r * 0.85, r * 1.7, r * 1.7, r * 0.28); break;
    case 'pill': rrP(g, -r * 1.0, -r * 0.62, r * 2, r * 1.24, r * 0.62); break;
    case 'diamond':
      g.moveTo(r * 1.1, 0);
      g.lineTo(0, r * 0.85);
      g.lineTo(-r * 1.1, 0);
      g.lineTo(0, -r * 0.85);
      g.closePath();
      break;
    case 'tri': ngonP(g, 3, r * 1.15, 0); break;
    case 'pent': ngonP(g, 5, r, 0); break;
    case 'hex': ngonP(g, 6, r, 0); break;
    case 'oct': ngonP(g, 8, r, PI / 8); break;
    case 'star4': starP(g, 4, r * 1.1, r * 0.38, 0); break;
    case 'star5': starP(g, 5, r * 1.1, r * 0.5, 0); break;
    case 'star8': starP(g, 8, r * 1.05, r * 0.66, 0); break;
    case 'burst': starP(g, 12, r * 1.05, r * 0.8, 0); break;
    case 'heart':
      g.save();
      g.rotate(-PI / 2);
      heartP(g, r);
      g.restore();
      break;
    case 'drop':
      g.save();
      g.rotate(PI / 2);
      g.moveTo(0, -r * 1.1);
      g.bezierCurveTo(r * 0.4, -r * 0.5, r * 0.9, 0, r * 0.9, r * 0.3);
      g.arc(0, r * 0.3, r * 0.9, 0, PI);
      g.bezierCurveTo(-r * 0.9, 0, -r * 0.4, -r * 0.5, 0, -r * 1.1);
      g.closePath();
      g.restore();
      break;
    case 'cross':
      a = r * 0.34;
      b = r;
      g.moveTo(-a, -b);
      g.lineTo(a, -b);
      g.lineTo(a, -a);
      g.lineTo(b, -a);
      g.lineTo(b, a);
      g.lineTo(a, a);
      g.lineTo(a, b);
      g.lineTo(-a, b);
      g.lineTo(-a, a);
      g.lineTo(-b, a);
      g.lineTo(-b, -a);
      g.lineTo(-a, -a);
      g.closePath();
      break;
    case 'clover':
      for (q = 0; q < 4; q++) {
        a = Math.cos((q * PI) / 2) * r * 0.45;
        b = Math.sin((q * PI) / 2) * r * 0.45;
        g.moveTo(a + r * 0.5, b);
        g.arc(a, b, r * 0.5, 0, TAU);
      }
      break;
    case 'crescent':
      g.arc(0, 0, r, 0.896, TAU - 0.896);
      g.arc(0.45 * r, 0, 0.8 * r, -1.35, 1.35, true);
      g.closePath();
      break;
    case 'leaf':
      g.moveTo(-r, 0);
      g.quadraticCurveTo(0, -r * 1.15, r, 0);
      g.quadraticCurveTo(0, r * 1.15, -r, 0);
      break;
    case 'shield':
      g.moveTo(-r * 0.9, -r * 0.85);
      g.lineTo(r * 0.15, -r * 0.85);
      g.quadraticCurveTo(r * 0.9, -r * 0.7, r * 1.05, 0);
      g.quadraticCurveTo(r * 0.9, r * 0.7, r * 0.15, r * 0.85);
      g.lineTo(-r * 0.9, r * 0.85);
      g.closePath();
      break;
    case 'ring':
      g.arc(0, 0, r, 0, TAU);
      g.moveTo(r * 0.55, 0);
      g.arc(0, 0, r * 0.55, 0, TAU, true);
      break;
    case 'cog':
      for (q = 0; q < 8; q++) {
        a = (q * TAU) / 8;
        g.lineTo(Math.cos(a - 0.2) * r * 0.78, Math.sin(a - 0.2) * r * 0.78);
        g.lineTo(Math.cos(a - 0.1) * r, Math.sin(a - 0.1) * r);
        g.lineTo(Math.cos(a + 0.1) * r, Math.sin(a + 0.1) * r);
        g.lineTo(Math.cos(a + 0.2) * r * 0.78, Math.sin(a + 0.2) * r * 0.78);
      }
      g.closePath();
      break;
    case 'cloud':
      g.moveTo(0.2 * r + 0.5 * r, -0.5 * r);
      g.arc(0.2 * r, -0.5 * r, 0.5 * r, 0, TAU);
      g.moveTo(-0.2 * r + 0.66 * r, 0);
      g.arc(-0.2 * r, 0, 0.66 * r, 0, TAU);
      g.moveTo(0.15 * r + 0.5 * r, 0.5 * r);
      g.arc(0.15 * r, 0.5 * r, 0.5 * r, 0, TAU);
      rrP(g, -0.6 * r, -0.8 * r, 0.9 * r, 1.6 * r, 0.4 * r);
      break;
    case 'bolt':
      g.save();
      g.rotate(PI / 2);
      g.moveTo(0.2 * r, -r);
      g.lineTo(-0.55 * r, 0.1 * r);
      g.lineTo(-0.05 * r, 0.1 * r);
      g.lineTo(-0.25 * r, r);
      g.lineTo(0.55 * r, -0.15 * r);
      g.lineTo(0.05 * r, -0.15 * r);
      g.closePath();
      g.restore();
      break;
    case 'chevron':
      g.moveTo(-r * 0.9, -r * 0.9);
      g.lineTo(r * 0.1, -r * 0.9);
      g.lineTo(r * 0.95, 0);
      g.lineTo(r * 0.1, r * 0.9);
      g.lineTo(-r * 0.9, r * 0.9);
      g.lineTo(-r * 0.05, 0);
      g.closePath();
      break;
    case 'lens':
      g.moveTo(-r * 1.05, 0);
      g.quadraticCurveTo(0, -r, r * 1.05, 0);
      g.quadraticCurveTo(0, r, -r * 1.05, 0);
      break;
    case 'spade':
      g.save();
      g.rotate(PI / 2);
      g.scale(1, -1);
      heartP(g, r);
      g.moveTo(0, -0.2 * r);
      g.lineTo(-0.3 * r, -0.95 * r);
      g.lineTo(0.3 * r, -0.95 * r);
      g.closePath();
      g.restore();
      break;
    case 'club':
      g.save();
      g.rotate(PI / 2);
      g.moveTo(0.45 * r, -0.5 * r);
      g.arc(0, -0.5 * r, 0.45 * r, 0, TAU);
      g.moveTo(-0.05 * r, 0.2 * r);
      g.arc(-0.5 * r, 0.2 * r, 0.45 * r, 0, TAU);
      g.moveTo(0.95 * r, 0.2 * r);
      g.arc(0.5 * r, 0.2 * r, 0.45 * r, 0, TAU);
      g.moveTo(0, 0);
      g.lineTo(-0.3 * r, 0.95 * r);
      g.lineTo(0.3 * r, 0.95 * r);
      g.closePath();
      g.restore();
      break;
    default: g.arc(0, 0, r, 0, TAU);
  }
}
function bev(g: G, k: ShapeKind, r: number, col: string, dk: string): void {
  shapeP(g, k, r);
  g.fillStyle = dk;
  g.fill();
  shapeP(g, k, r * 0.88);
  g.fillStyle = col;
  g.fill();
  g.save();
  g.translate(-r * 0.1, -r * 0.12);
  shapeP(g, k, r * 0.5);
  g.fillStyle = 'rgba(255,255,255,.26)';
  g.fill();
  g.restore();
}

// ─── Premium skin definition shape + shared option bag ──────────────────────

import type { NeonEyeConfig } from './neon-serpents';

export interface NeonPremiumDef {
  id?: string;
  name: string;
  prem: 1;
  cat: string;
  c: string[];
  eyes?: NeonEyeConfig;
  seg: (g: NMGfxCtx, c: NeonSegCtx) => void;
  head: (g: NMGfxCtx, c: NeonSegCtx) => void;
}

type LooseObj = Record<string, unknown>;

// ─── Vehicles: a convoy of cars; tyres/tracks roll with distance travelled ──

function wheel(g: G, c: NeonSegCtx, x: number, y: number, len: number, wid: number, col?: string): void {
  RR(g, x, y, len, wid, 0.1, col || '#15151a');
  const sp = 0.3;
  const ph = (c.odo / c.r) % sp;
  g.strokeStyle = 'rgba(255,255,255,.24)';
  g.lineWidth = 0.07;
  g.beginPath();
  for (let k = -len / 2 + ph; k < len / 2 - 0.03; k += sp) {
    g.moveTo(x + k, y - wid / 2 + 0.05);
    g.lineTo(x + k, y + wid / 2 - 0.05);
  }
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.fillRect(x - len / 2 + 0.03, y - wid / 2 + 0.02, len - 0.06, wid * 0.22);
}
function track(g: G, c: NeonSegCtx, x: number, y: number, len: number): void {
  RR(g, x, y, len, 0.5, 0.14, '#18181c');
  const sp = 0.24;
  const ph = (c.odo / c.r) % sp;
  g.strokeStyle = 'rgba(255,255,255,.22)';
  g.lineWidth = 0.06;
  g.beginPath();
  for (let k = -len / 2 + ph; k < len / 2 - 0.03; k += sp) {
    g.moveTo(x + k, y - 0.2);
    g.lineTo(x + k, y + 0.2);
  }
  g.stroke();
  g.fillStyle = '#3a3a42';
  for (let q = -len / 2 + 0.22; q < len / 2; q += 0.6) {
    g.beginPath();
    g.arc(x + q, y, 0.13, 0, TAU);
    g.fill();
  }
}
function bar(g: G, c: NeonSegCtx, w: number, f: boolean, x: number): void {
  // flashing light bar
  RR(g, x, 0, 0.34, w * 1.5, 0.05, '#1b1b22');
  RR(g, x, -w * 0.37, 0.26, w * 0.65, 0.04, f ? '#ff4040' : '#6a1515');
  RR(g, x, w * 0.37, 0.26, w * 0.65, 0.04, f ? '#1c2f77' : '#4d80ff');
  if (c.hi) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = f ? 'rgba(255,50,50,.4)' : 'rgba(70,120,255,.4)';
    g.beginPath();
    g.arc(x, f ? -w * 0.37 : w * 0.37, 0.8, 0, TAU);
    g.fill();
    g.restore();
  }
}
interface CarQ {
  w: number;
  gn: number;
  body?: string;
  roof?: string;
  glass?: string;
  trim?: string;
  accent?: string;
  cab: number[];
  wh: Array<[number, number, number, number]>;
  wy?: number;
  tracks?: boolean;
  slab?: ((role: number, gi: number) => string) | undefined;
  deco?: string;
  headFn?: ((g: G, c: NeonSegCtx, Q: CarQ) => void) | undefined;
  wc?: string;
}
function carSeg(g: G, c: NeonSegCtx, Q: CarQ): void {
  const gn = Q.gn;
  const role = (c.i - 1) % gn;
  const gi = ((c.i - 1) / gn) | 0;
  const w = Q.w;
  let k: number;
  let e: [number, number, number, number];
  const ww = role === 0 || role === gn - 1 ? w * 0.92 : w;
  if (Q.tracks) {
    track(g, c, BX, Q.wy || w + 0.13, 1.2);
    track(g, c, BX, -(Q.wy || w + 0.13), 1.2);
  } else {
    for (k = 0; k < Q.wh.length; k++) {
      e = Q.wh[k];
      if (e[0] === role) {
        wheel(g, c, BX, e[3], e[1] * 2, e[2], Q.wc);
        wheel(g, c, BX, -e[3], e[1] * 2, e[2], Q.wc);
      }
    }
  }
  const col = Q.slab ? Q.slab(role, gi) : (Q.body as string) || '#4ade80';
  RR(g, 0, 0, 1.22, ww * 2, 0.06, col);
  SH(g, 0, 0, 1.15, ww * 1.9);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(-0.63, -ww, 0.05, ww * 2);
  if (Q.cab.indexOf(role) >= 0) {
    RR(g, BX, 0, 0.52, w * 1.5, 0.12, Q.roof || col);
    SH(g, BX, 0, 0.5, w * 1.4);
    if (role === Q.cab[0]) RR(g, -0.12, 0, 0.2, w * 1.35, 0.05, Q.glass || '#16222e');
    if (role === Q.cab[Q.cab.length - 1]) RR(g, -0.52, 0, 0.16, w * 1.35, 0.05, Q.glass || '#16222e');
  }
  if (role === 0) {
    RR(g, -0.1, 0, 0.1, w * 1.7, 0.03, Q.trim || '#d8d8e0');
    C(g, -0.13, w * 0.6, 0.1, '#fff3b8');
    C(g, -0.13, -w * 0.6, 0.1, '#fff3b8');
  }
  if (role === gn - 1) {
    RR(g, -0.58, w * 0.66, 0.1, 0.2, 0.02, '#ff3030');
    RR(g, -0.58, -w * 0.66, 0.1, 0.2, 0.02, '#ff3030');
  }
  const d = DECO[Q.deco || ''];
  if (d) d(g, c, Q, role, gi);
}
function carHead(g: G, c: NeonSegCtx, Q: CarQ): void {
  const w = Q.w;
  const f0 = Q.wh[0];
  const f1 = Q.wh[Q.wh.length - 1];
  const hc = Q.slab ? Q.slab(0, 0) : (Q.body as string) || '#4ade80';
  if (Q.tracks) {
    track(g, c, 0.1, Q.wy || w + 0.13, 2.2);
    track(g, c, 0.1, -(Q.wy || w + 0.13), 2.2);
  } else {
    wheel(g, c, 0.65, f0[3], f0[1] * 2, f0[2], Q.wc);
    wheel(g, c, 0.65, -f0[3], f0[1] * 2, f0[2], Q.wc);
    wheel(g, c, -0.45, f1[3], f1[1] * 2, f1[2], Q.wc);
    wheel(g, c, -0.45, -f1[3], f1[1] * 2, f1[2], Q.wc);
  }
  RR(g, 0.15, 0, 2.1, w * 2, 0.3, hc);
  SH(g, 0.15, 0, 1.9, w * 1.9);
  RR(g, 0.55, 0, 0.8, w * 1.2, 0.12, 'rgba(0,0,0,.08)');
  RR(g, -0.2, 0, 0.9, w * 1.5, 0.14, Q.roof || hc);
  SH(g, -0.2, 0, 0.85, w * 1.4);
  RR(g, 0.32, 0, 0.26, w * 1.35, 0.06, Q.glass || '#16222e');
  if (Q.cab.length) RR(g, -0.62, 0, 0.18, w * 1.35, 0.05, Q.glass || '#16222e');
  RR(g, 1.12, 0, 0.12, w * 1.8, 0.05, Q.trim || '#d8d8e0');
  C(g, 1.0, w * 0.62, 0.14, '#fff6c8', '#8a8460', 0.03);
  C(g, 1.0, -w * 0.62, 0.14, '#fff6c8', '#8a8460', 0.03);
  const d = Q.deco ? DECO[Q.deco] : undefined;
  if (d && d.head) d.head(g, c, Q);
}

// Vehicle decorations (police lights, ambulance cross, taxi sign, …)
interface DecoFn {
  (g: G, c: NeonSegCtx, Q: CarQ, role: number, gi: number): void;
  head?: (g: G, c: NeonSegCtx, Q: CarQ) => void;
}
const DECO: Record<string, DecoFn> = {};
DECO.police = function (g, c, Q, role, gi) {
  const w = Q.w;
  g.fillStyle = '#1c4fd8';
  g.fillRect(-0.62, -w + 0.03, 1.22, 0.14);
  g.fillRect(-0.62, w - 0.17, 1.22, 0.14);
  if (role === 2) bar(g, c, w, (Math.floor(c.t * 7) + gi) % 2 === 1, BX);
};
DECO.police.head = function (g, c, Q) {
  bar(g, c, Q.w, Math.floor(c.t * 7) % 2 === 1, -0.2);
};
DECO.ambulance = function (g, c, Q, role, gi) {
  const w = Q.w;
  g.fillStyle = '#e3262d';
  g.fillRect(-0.62, -w + 0.03, 1.22, 0.13);
  g.fillRect(-0.62, w - 0.16, 1.22, 0.13);
  if (role === 3) {
    RR(g, BX, 0, 0.42, 0.13, 0.02, '#e3262d');
    RR(g, BX, 0, 0.13, 0.42, 0.02, '#e3262d');
  }
  if (role === 2) C(g, BX, 0, 0.13, (Math.floor(c.t * 6) + gi) % 2 === 1 ? '#ff4040' : '#7a1818');
};
DECO.ambulance.head = function (g, c, Q) {
  RR(g, -0.2, 0, 0.42, 0.13, 0.02, '#e3262d');
  RR(g, -0.2, 0, 0.13, 0.42, 0.02, '#e3262d');
  C(g, -0.52, 0, 0.12, Math.floor(c.t * 6) % 2 === 1 ? '#ff4040' : '#7a1818');
};
DECO.fire = function (g, c, Q, role) {
  g.fillStyle = '#ffd23a';
  g.fillRect(-0.62, -0.045, 1.22, 0.09);
  if (role >= 2) {
    g.strokeStyle = '#e8e8ee';
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-0.62, -0.26);
    g.lineTo(0.6, -0.26);
    g.moveTo(-0.62, 0.26);
    g.lineTo(0.6, 0.26);
    g.stroke();
    g.lineWidth = 0.06;
    g.beginPath();
    g.moveTo(BX, -0.26);
    g.lineTo(BX, 0.26);
    g.stroke();
  }
  if (role === Q.gn - 1) C(g, BX, 0, 0.2, '#9aa0aa', '#555555', 0.05);
};
DECO.fire.head = function (g, c, Q) {
  const f = Math.floor(c.t * 7) % 2 === 1;
  RR(g, -0.2, -0.28, 0.3, 0.4, 0.05, f ? '#ff4040' : '#7a1818');
  RR(g, -0.2, 0.28, 0.3, 0.4, 0.05, f ? '#e8e8ee' : '#8a8f99');
};
DECO.taxi = function (g, c, Q, role) {
  const w = Q.w;
  for (let sd = -1; sd <= 1; sd += 2) {
    for (let k = 0; k < 3; k++) {
      g.fillStyle = (c.i + k) % 2 === 1 ? '#15151a' : '#ffffff';
      g.fillRect(-0.6 + k * 0.18, sd * w * 0.8 - 0.07, 0.16, 0.14);
    }
  }
  if (role === 2) RR(g, BX, 0, 0.38, 0.5, 0.06, '#fff7b0', '#222222', 0.04);
};
DECO.taxi.head = function (g, _c, Q) {
  RR(g, -0.2, 0, 0.38, 0.5, 0.06, '#fff7b0', '#222222', 0.04);
  void Q;
};
DECO.bus = function (g, c, Q, role) {
  const w = Q.w;
  for (let sd = -1; sd <= 1; sd += 2) RR(g, BX, sd * w * 0.72, 0.4, 0.24, 0.05, Q.glass || '#16222e');
  g.fillStyle = 'rgba(0,0,0,.5)';
  g.fillRect(-0.62, -0.03, 1.22, 0.06);
  if (role === 3) RR(g, BX, 0, 0.4, 0.4, 0.05, '#e8c24a');
  void c;
};
DECO.tank = function (g, c, Q, role) {
  if (role === 3) {
    C(g, BX, 0, 0.5, '#4a5a30', '#2f3a22', 0.05);
    C(g, BX - 0.08, 0.1, 0.15, '#3a4628', '#222222', 0.04);
  }
  if (role < 3) RR(g, BX, 0, 1.22, 0.2, 0.05, '#2f3a22');
  if (role === 0) RR(g, -0.12, 0, 0.16, 0.32, 0.03, '#1a1a1a');
  if (role > 3) {
    g.fillStyle = 'rgba(0,0,0,.22)';
    for (let k = 0; k < 3; k++) g.fillRect(-0.55 + k * 0.16, -0.4, 0.07, 0.8);
  }
  void c;
};
DECO.train = function (g, c, Q, role, gi) {
  const w = Q.w;
  g.fillStyle = 'rgba(255,255,255,.2)';
  g.fillRect(-0.62, -0.04, 1.22, 0.08);
  g.fillStyle = 'rgba(0,0,0,.22)';
  g.fillRect(BX, -w, 0.04, w * 2);
  if (role === 0 || role === Q.gn - 1) RR(g, role === 0 ? -0.1 : -0.6, 0, 0.12, 0.34, 0.03, '#555555');
  if (gi % 4 === 3) {
    for (let k = 0; k < 3; k++) {
      C(g, BX + (hsh(c.i + k) - 0.5) * 0.4, (hsh(c.i * 3 + k) - 0.5) * w * 1.4, 0.14, '#505058');
    }
  }
};
DECO.f1 = function (g, c, Q, role) {
  const gn = Q.gn;
  g.fillStyle = Q.accent || '#ffd23a';
  g.fillRect(-0.62, -0.05, 1.22, 0.1);
  if (role === 3 || role === 4) {
    RR(g, BX, 0.5, 0.5, 0.3, 0.1, Q.body);
    RR(g, BX, -0.5, 0.5, 0.3, 0.1, Q.body);
  }
  if (role === 2) RR(g, BX, 0, 0.4, 0.3, 0.12, '#111111');
  if (role === 3) C(g, BX, 0, 0.24, Q.accent || '#ffd23a', '#ffffff', 0.04);
  if (role === 0) RR(g, -0.12, 0, 0.2, 1.9, 0.04, '#eeeeee');
  if (role === gn - 1) {
    RR(g, -0.5, 0, 0.26, 1.7, 0.04, '#eeeeee');
    RR(g, -0.5, 0.85, 0.3, 0.08, 0.02, '#333333');
    RR(g, -0.5, -0.85, 0.3, 0.08, 0.02, '#333333');
  }
  void c;
};
DECO.monster = function (g, c, Q) {
  for (let sd = -1; sd <= 1; sd += 2) {
    P(g, [-0.62, sd * Q.w, -0.32, sd * Q.w * 0.35, -0.04, sd * Q.w], '#ffb02a');
    P(g, [-0.55, sd * Q.w, -0.32, sd * Q.w * 0.65, -0.14, sd * Q.w], '#fff1a0');
  }
  void c;
};
DECO.rally = function (g, c, Q, role) {
  g.fillStyle = Q.accent || '#ffd23a';
  g.fillRect(-0.62, -0.24, 1.22, 0.1);
  g.fillRect(-0.62, 0.14, 1.22, 0.1);
  if (role === 2) {
    C(g, BX, 0, 0.2, '#ffffff');
    C(g, BX, 0, 0.1, '#222222');
  }
  void c;
};
DECO.garbage = function (g, c, Q, role) {
  const w = Q.w;
  if (role >= 3) {
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.fillRect(-0.36, -w, 0.04, w * 2);
    g.fillStyle = 'rgba(255,255,255,.12)';
    g.fillRect(-0.62, -w * 0.6, 1.22, 0.06);
    g.fillRect(-0.62, w * 0.54, 1.22, 0.06);
  }
  if (role === Q.gn - 1) RR(g, -0.5, 0, 0.14, w * 1.5, 0.03, '#16301e');
  void c;
};
DECO.dozer = function (g, c, Q, role) {
  const w = Q.w;
  if (role === 0) RR(g, -0.08, 0, 0.2, w * 2.9, 0.05, '#caa100', '#6b5600', 0.05);
  if (role === 1 || role === 2) {
    g.fillStyle = 'rgba(0,0,0,.28)';
    for (let k = 0; k < 3; k++) g.fillRect(-0.55 + k * 0.16, -w * 0.7, 0.07, w * 1.4);
  }
  if (role === 4) {
    C(g, BX, w * 0.3, 0.1, '#222222');
    C(g, BX, w * 0.3, 0.05, '#777777');
  }
  void c;
};
DECO.icecream = function (g, c, Q, role) {
  const w = Q.w;
  g.fillStyle = c.i % 2 === 1 ? 'rgba(255,255,255,.55)' : 'rgba(255,95,160,.55)';
  g.fillRect(-0.62, -w * 0.78, 1.22, w * 1.56);
  if (role === 2) {
    C(g, BX, 0, 0.26, '#fff0f6', '#ff5fa0', 0.05);
    C(g, BX + 0.1, -0.08, 0.07, '#d6262d');
  }
};
DECO.pickup = function (g, c, Q, role, gi) {
  const w = Q.w;
  if (role >= 2) {
    RR(g, BX, 0, 0.56, w * 1.45, 0.04, '#26262c');
    if (role % 2 === 0) RR(g, BX, gi % 2 === 1 ? 0.22 : -0.22, 0.3, 0.3, 0.03, '#b88a4a', '#6b4a1a', 0.04);
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fillRect(-0.6, -w * 0.73, 0.55, 0.05);
  }
};
DECO.hotrod = function (g, c, Q, role) {
  const w = Q.w;
  for (let sd = -1; sd <= 1; sd += 2) {
    P(g, [-0.62, sd * w, -0.34, sd * w * 0.42, -0.04, sd * w], '#ff7a18');
    P(g, [-0.55, sd * w, -0.34, sd * w * 0.68, -0.14, sd * w], '#ffd23a');
  }
  g.fillStyle = 'rgba(255,255,255,.5)';
  g.fillRect(-0.62, -0.03, 1.22, 0.06);
  if (role === 1) RR(g, BX, 0, 0.36, 0.5, 0.1, '#c9ced6', '#6a7080', 0.04);
};
DECO.tractor = function (g, c, Q, role) {
  const w = Q.w;
  if (role === 1) C(g, BX, w * 0.35, 0.09, '#222222', '#777777', 0.03);
  if (role < 3) {
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.fillRect(-0.55, -w * 0.6, 0.07, w * 1.2);
    g.fillRect(-0.4, -w * 0.6, 0.07, w * 1.2);
  }
  void c;
};
DECO.mixer = function (g, c, Q, role) {
  const w = Q.w;
  if (role >= 2) {
    RR(g, 0, 0, 1.22, w * 1.9, 0.3, '#f28c1d');
    g.save();
    g.beginPath();
    g.rect(-0.62, -w * 0.95, 1.24, w * 1.9);
    g.clip();
    const xs = (((c.t * 0.7 - c.i * 0.55) % 1.1) + 1.1) % 1.1 - 0.62;
    for (let k = -1; k <= 1; k++) {
      const x0 = xs + k * 1.1;
      P(g, [x0, -w * 0.95, x0 + 0.28, -w * 0.95, x0 + 0.58, w * 0.95, x0 + 0.3, w * 0.95], '#fff3d6');
    }
    g.restore();
    SH(g, 0, 0, 1.15, w * 1.8);
  }
};
DECO.truck = function (g, c, Q, role) {
  const w = Q.w;
  if (role >= 2) {
    g.fillStyle = Q.accent || '#2a6fd6';
    g.fillRect(-0.62, -0.16, 1.22, 0.32);
    g.fillStyle = 'rgba(0,0,0,.14)';
    g.fillRect(-0.36, -w, 0.04, w * 2);
    if (role === Q.gn - 1) {
      g.fillStyle = 'rgba(0,0,0,.25)';
      g.fillRect(-0.6, -w, 0.03, w * 2);
      g.fillRect(-0.58, -0.03, 0.05, 0.06);
    }
  }
  void c;
};

// Special vehicle heads (train / F1 / tank)
function trainHead(g: G, c: NeonSegCtx, Q: CarQ): void {
  wheel(g, c, 0.7, 0.95, 0.9, 0.34, '#b52b2b');
  wheel(g, c, 0.7, -0.95, 0.9, 0.34, '#b52b2b');
  wheel(g, c, -0.45, 0.95, 0.9, 0.34, '#b52b2b');
  wheel(g, c, -0.45, -0.95, 0.9, 0.34, '#b52b2b');
  RR(g, 0.35, 0, 1.9, 1.35, 0.5, '#26262c');
  SH(g, 0.35, 0, 1.7, 1.3);
  RR(g, 0.0, 0, 0.12, 1.35, 0.02, '#c89b3c');
  RR(g, 0.55, 0, 0.12, 1.35, 0.02, '#c89b3c');
  RR(g, -0.62, 0, 0.9, 1.6, 0.1, '#8a2020');
  SH(g, -0.62, 0, 0.85, 1.5);
  RR(g, -0.62, 0, 0.4, 1.2, 0.05, '#6a1818');
  C(g, 0.85, 0, 0.36, '#15151a', '#c89b3c', 0.08);
  C(g, 0.85, -0.08, 0.14, 'rgba(255,255,255,.2)');
  C(g, 0.25, 0, 0.22, '#c89b3c', '#8a6a1c', 0.04);
  C(g, 1.25, 0, 0.17, '#fff3b8', '#8a8460', 0.03);
  P(g, [1.3, 0.5, 1.65, 0, 1.3, -0.5], '#4a4a52', '#222222', 0.04);
  void Q;
}
function f1Head(g: G, c: NeonSegCtx, Q: CarQ): void {
  wheel(g, c, 0.75, 0.98, 0.9, 0.5);
  wheel(g, c, 0.75, -0.98, 0.9, 0.5);
  wheel(g, c, -0.55, 0.98, 1.0, 0.55);
  wheel(g, c, -0.55, -0.98, 1.0, 0.55);
  P(g, [1.75, 0, 0.7, 0.2, 0.7, -0.2], Q.body, '#8a1414', 0.03);
  RR(g, -0.1, 0, 1.7, 0.75, 0.3, Q.body);
  SH(g, -0.1, 0, 1.5, 0.7);
  RR(g, -0.35, 0.55, 0.9, 0.34, 0.12, Q.body);
  RR(g, -0.35, -0.55, 0.9, 0.34, 0.12, Q.body);
  g.fillStyle = Q.accent || '#ffd23a';
  g.fillRect(-0.9, -0.05, 2.5, 0.1);
  RR(g, 1.4, 0, 0.24, 1.95, 0.04, '#eeeeee');
  RR(g, 1.4, 0.9, 0.3, 0.07, 0.02, '#333333');
  RR(g, 1.4, -0.9, 0.3, 0.07, 0.02, '#333333');
  RR(g, -1.0, 0, 0.28, 1.8, 0.04, '#eeeeee');
  RR(g, 0.1, 0, 0.5, 0.34, 0.14, '#111111');
  C(g, 0.12, 0, 0.24, Q.accent || '#ffd23a', '#ffffff', 0.04);
  C(g, 0.08, -0.06, 0.08, 'rgba(255,255,255,.5)');
}
function tankHead(g: G, c: NeonSegCtx, Q: CarQ): void {
  track(g, c, 0.1, Q.wy || 0.93, 2.2);
  track(g, c, 0.1, -(Q.wy || 0.93), 2.2);
  RR(g, 0.1, 0, 2.2, Q.w * 2, 0.12, Q.body);
  SH(g, 0.1, 0, 2.0, Q.w * 1.9);
  RR(g, 1.15, 0, 1.6, 0.22, 0.05, '#2f3a22');
  RR(g, 1.95, 0, 0.2, 0.34, 0.04, '#1a1a1a');
  C(g, -0.1, 0, 0.62, '#4a5a30', '#2f3a22', 0.06);
  C(g, -0.1, 0, 0.62, null, 'rgba(255,255,255,.18)', 0.03);
  C(g, -0.2, 0.15, 0.17, '#3a4628', '#222222', 0.04);
}

function car(name: string, cols: string[], Q: Partial<CarQ> & { w: number }): NeonPremiumDef {
  Q.cab = Q.cab || [];
  Q.gn = Q.gn || 6;
  Q.glass = Q.glass || '#16222e';
  Q.trim = Q.trim || '#d8d8e0';
  if (!Q.wh) {
    const wy = Q.wy || Q.w + 0.13;
    Q.wh = [[1, 0.4, 0.34, wy], [Q.gn - 2, 0.4, 0.34, wy]];
  }
  const q = Q as CarQ;
  return {
    name,
    prem: 1,
    cat: 'Vehicles',
    c: cols,
    eyes: undefined,
    seg(g, c) { carSeg(g, c, q); },
    head(g, c) { (q.headFn || carHead)(g, c, q); },
  };
}

// ─── Beads: Treasure / Food / Tech / Nature / Fantasy chains ────────────────

function slabBase(g: G, col: string, w = 1.9): void {
  RR(g, 0, 0, 1.22, w, 0.06, col);
  SH(g, 0, 0, 1.15, w * 0.95);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(-0.63, -w / 2, 0.05, w);
}

const GEMC = ['#ff3b5c', '#3bb0ff', '#34d17a', '#b46bff', '#ffd23a'];
const CHIPC = ['#d6262f', '#2b59d6', '#1f9d55', '#2a2a32'];
const PIPS: number[][][] = [
  [],
  [[0, 0]],
  [[-1, -1], [1, 1]],
  [[-1, -1], [0, 0], [1, 1]],
  [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
];
const ICING = ['#ff7eb6', '#6b3a22', '#7ae0c0', '#ffe066'];
const SPRK = ['#ffffff', '#ffd23a', '#4dd0ff', '#ff4f8b', '#7bff7b'];
const SUSHI = ['#ff7f5e', '#79c36a', '#d6385a'];
const MAC = ['#ff9ec4', '#9fe0c0', '#ffd88a', '#b9a6ff', '#8fd0ff'];
const FRC = ['#6aa6ff', '#ffb76a', '#7be3a0', '#ff7aa8'];
const BLK = ['#e63946', '#ffd23a', '#2a7de1', '#2fb36a'];
const LED = ['#37ff7a', '#37b6ff', '#ff9a2e'];
const PET = ['#ff7aa8', '#ffffff', '#b78cff', '#ff9a52', '#ffe14a'];
const PLC = ['#2f7fd6', '#d6532f', '#d9a26a', '#e5c88a', '#3a5be0'];

type BeadFn = (g: G, c: NeonSegCtx, hd?: boolean) => void;
const BEAD: Record<string, BeadFn> = {};
BEAD.coin = function (g, c, hd) {
  const k = hd ? 1 : 0.45 + 0.55 * Math.abs(Math.cos(c.t * 2.4 + c.i * 0.5));
  g.save();
  g.scale(k, 1);
  C(g, 0, 0, 0.95, '#9c6a00');
  C(g, 0, 0, 0.87, '#ffc933');
  C(g, 0, 0, 0.68, '#ffe27a', '#d49a12', 0.06);
  STAR(g, 0, 0, 0.46, 0.2, 0, '#e8a91a', '#b87c00', 0.03);
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.lineWidth = 0.07;
  g.beginPath();
  g.arc(0, 0, 0.78, 3.6, 4.5);
  g.stroke();
  g.restore();
};
BEAD.gem = function (g, c) {
  const col = GEMC[((c.i / 3) | 0) % 5];
  g.save();
  g.rotate((c.i * 0.31) % 1.05);
  polyP(g, 6, 0.95, mix(col, 'k', 0.45));
  polyP(g, 6, 0.8, col);
  polyP(g, 6, 0.5, mix(col, 'w', 0.4));
  g.strokeStyle = 'rgba(255,255,255,.45)';
  g.lineWidth = 0.04;
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const an = (k * Math.PI) / 3;
    g.moveTo(Math.cos(an) * 0.5, Math.sin(an) * 0.5);
    g.lineTo(Math.cos(an) * 0.8, Math.sin(an) * 0.8);
  }
  g.stroke();
  P(g, [-0.25, -0.35, 0.1, -0.5, 0, -0.15], 'rgba(255,255,255,.7)');
  g.restore();
  const tw = Math.sin(c.t * 3 + c.i * 1.3);
  if (tw > 0.85) {
    g.fillStyle = '#ffffff';
    star4(g, 0.35, -0.3, (tw - 0.7) * 1.1);
  }
};
BEAD.pearl = function (g) {
  { const spr = sphere('#f6eef3'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.fillStyle = 'rgba(255,180,230,.18)';
  g.beginPath();
  g.arc(0.15, 0.2, 0.55, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(180,220,255,.16)';
  g.beginPath();
  g.arc(-0.25, -0.1, 0.4, 0, TAU);
  g.fill();
};
BEAD.bar = function (g, c) {
  g.rotate((c.i % 2 ? 1 : -1) * 0.1);
  RR(g, 0, 0, 1.5, 1.75, 0.16, '#a8740c');
  RR(g, 0, 0, 1.38, 1.6, 0.14, '#f2b51d');
  RR(g, 0, 0, 1.0, 1.2, 0.1, '#ffd75a');
  RR(g, 0, -0.2, 0.55, 0.12, 0.04, '#d79a10');
  RR(g, 0, 0.12, 0.4, 0.1, 0.04, '#d79a10');
  g.fillStyle = 'rgba(255,255,255,.4)';
  g.fillRect(-0.6, -0.78, 1.2, 0.12);
};
BEAD.link = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 0.95, '#6c7585');
    C(g, 0, 0, 0.82, '#cfd5e0');
    C(g, -0.2, -0.25, 0.4, 'rgba(255,255,255,.4)');
    C(g, 0, 0, 0.2, '#6c7585');
    return;
  }
  if (c.i % 2 !== 0) return;
  g.translate(0.45, 0);
  if (((c.i / 2) | 0) % 2 === 0) {
    E(g, 0, 0, 0.95, 0.78, 0, null, '#7d8594', 0.34);
    E(g, 0, 0, 0.95, 0.78, 0, null, '#cfd5e0', 0.22);
    E(g, -0.1, -0.12, 0.8, 0.62, 0, null, 'rgba(255,255,255,.55)', 0.05);
  } else {
    RR(g, 0, 0, 1.9, 0.34, 0.17, '#7d8594');
    RR(g, 0, -0.03, 1.8, 0.2, 0.1, '#dfe4ee');
  }
};
BEAD.chip = function (g, c) {
  const col = CHIPC[((c.i / 4) | 0) % 4];
  const rot = c.t * 0.35 * (c.i % 2 ? 1 : -1);
  C(g, 0, 0, 0.95, mix(col, 'k', 0.35));
  C(g, 0, 0, 0.88, col);
  g.save();
  g.rotate(rot);
  for (let k = 0; k < 8; k++) {
    g.rotate(Math.PI / 4);
    RR(g, 0.76, 0, 0.3, 0.22, 0.03, '#f6f6f6');
  }
  g.restore();
  C(g, 0, 0, 0.55, null, '#f6f6f6', 0.07);
  C(g, 0, 0, 0.5, mix(col, 'w', 0.12));
  STAR(g, 0, 0, 0.28, 0.12, rot, '#f6f6f6');
};
BEAD.dice = function (g, c) {
  g.rotate((c.i % 2 ? 1 : -1) * 0.14);
  RR(g, 0, 0, 1.6, 1.6, 0.3, '#cfcfc6');
  RR(g, 0, 0, 1.5, 1.5, 0.27, '#f7f7f2');
  SH(g, 0, 0, 1.3, 1.3);
  const v = (((c.i / 3) | 0) % 6) + 1;
  const pp = PIPS[v];
  for (let k = 0; k < pp.length; k++) {
    C(g, pp[k][0] * 0.38, pp[k][1] * 0.38, 0.14, v === 1 ? '#d6262f' : '#1a1a22');
  }
};
BEAD.diamond = function (g, c) {
  g.save();
  g.rotate((c.i * 0.5) % 1);
  const col = c.i % 2 === 1 ? '#bfe9ff' : '#e6f6ff';
  polyP(g, 8, 0.95, '#7fb8e0');
  polyP(g, 8, 0.82, col);
  polyP(g, 8, 0.5, '#ffffff', '#9fd0f0', 0.03);
  g.strokeStyle = 'rgba(120,180,230,.7)';
  g.lineWidth = 0.04;
  g.beginPath();
  for (let k = 0; k < 8; k++) {
    const an = (k * Math.PI) / 4;
    g.moveTo(Math.cos(an) * 0.5, Math.sin(an) * 0.5);
    g.lineTo(Math.cos(an) * 0.82, Math.sin(an) * 0.82);
  }
  g.stroke();
  g.restore();
  const tw = Math.sin(c.t * 3.2 + c.i * 1.7);
  if (tw > 0.8) {
    g.fillStyle = '#ffffff';
    star4(g, 0.4, -0.35, (tw - 0.6) * 0.9);
  }
};
BEAD.burger = function (g, c) {
  const r6 = c.i % 6;
  let k: number;
  if (r6 === 0) {
    C(g, 0, 0, 0.95, '#b86f1f');
    C(g, 0, 0, 0.86, '#e0a458');
    C(g, -0.2, -0.25, 0.5, 'rgba(255,255,255,.18)');
    for (k = 0; k < 7; k++) {
      E(g, (hsh(c.i + k) - 0.5) * 1.1, (hsh(c.i * 2 + k + 9) - 0.5) * 1.1, 0.1, 0.06, hsh(k) * 3, '#fff2cc');
    }
  } else if (r6 === 1) {
    C(g, 0, 0, 0.9, '#4f9a35');
    for (k = 0; k < 10; k++) C(g, Math.cos(k * 0.628) * 0.78, Math.sin(k * 0.628) * 0.78, 0.2, '#6cc24a');
    C(g, 0, 0, 0.62, '#79d155');
  } else if (r6 === 2) {
    g.rotate(0.8);
    RR(g, 0, 0, 1.4, 1.4, 0.06, '#ffcf3a', '#d9a400', 0.05);
  } else if (r6 === 3) {
    C(g, 0, 0, 0.9, '#c82a22');
    C(g, 0, 0, 0.72, '#e8473b');
    C(g, -0.2, -0.2, 0.25, 'rgba(255,255,255,.3)');
  } else if (r6 === 4) {
    C(g, 0, 0, 0.95, '#4a2610');
    C(g, 0, 0, 0.84, '#6b3a1e');
    for (k = 0; k < 6; k++) C(g, (hsh(c.i + k) - 0.5) * 1.3, (hsh(c.i * 3 + k) - 0.5) * 1.3, 0.08, '#3a1c0a');
  } else {
    C(g, 0, 0, 0.95, '#b86f1f');
    C(g, 0, 0, 0.86, '#d9954a');
  }
};
BEAD.donut = function (g, c) {
  const ic = ICING[((c.i / 3) | 0) % 4];
  g.beginPath();
  g.arc(0, 0, 0.62, 0, TAU);
  g.lineWidth = 0.74;
  g.strokeStyle = '#b97a34';
  g.stroke();
  g.lineWidth = 0.6;
  g.strokeStyle = '#e0a35a';
  g.stroke();
  g.lineWidth = 0.5;
  g.strokeStyle = ic;
  g.stroke();
  g.lineWidth = 0.08;
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.beginPath();
  g.arc(0, 0, 0.7, 3.5, 4.6);
  g.stroke();
  for (let k = 0; k < 7; k++) {
    const a = hsh(c.i * 0.7 + k) * TAU;
    g.save();
    g.translate(Math.cos(a) * 0.62, Math.sin(a) * 0.62);
    g.rotate(a + k);
    RR(g, 0, 0, 0.17, 0.06, 0.03, SPRK[(k + c.i) % 5]);
    g.restore();
  }
};
BEAD.sushi = function (g, c) {
  const f = SUSHI[((c.i / 3) | 0) % 3];
  C(g, 0, 0, 0.95, '#16201b');
  C(g, 0, 0, 0.8, '#f7f5ec');
  C(g, 0, 0, 0.78, null, '#e6e2d2', 0.04);
  for (let k = 0; k < 9; k++) {
    E(g, Math.cos(k * 0.7 + c.i) * 0.62, Math.sin(k * 0.7 + c.i) * 0.62, 0.07, 0.04, k, '#dcd8c8');
  }
  C(g, 0, 0, 0.38, mix(f, 'k', 0.3));
  C(g, 0, 0, 0.32, f);
  C(g, -0.1, -0.1, 0.1, 'rgba(255,255,255,.5)');
};
BEAD.pancake = function (g, c) {
  C(g, 0, 0, 0.95, '#a96a28');
  C(g, 0, 0, 0.88, '#e7b560');
  C(g, 0, 0, 0.7, '#f0c777');
  C(g, -0.15, -0.2, 0.4, 'rgba(255,255,255,.14)');
  C(g, 0.1, 0.05, 0.6, 'rgba(120,60,10,.32)');
  if (c.i % 6 === 0) {
    g.rotate(0.4);
    RR(g, 0, 0, 0.55, 0.45, 0.08, '#fff0a0', '#e0c24a', 0.04);
    RR(g, -0.08, -0.08, 0.2, 0.1, 0.04, 'rgba(255,255,255,.7)');
  }
};
BEAD.corn = function (g) {
  C(g, 0, 0, 0.95, '#c99a00');
  for (let gy = -0.7; gy <= 0.71; gy += 0.35) {
    for (let gx = -0.7; gx <= 0.71; gx += 0.35) {
      const x = gx + (Math.round((gy + 0.7) / 0.35) % 2) * 0.17 - 0.08;
      if (x * x + gy * gy < 0.8) {
        C(g, x, gy, 0.17, '#ffd93a');
        C(g, x - 0.04, gy - 0.05, 0.06, 'rgba(255,255,255,.55)');
      }
    }
  }
};
BEAD.sausage = function (g, c) {
  const pin = c.i % 3 === 0;
  const s = pin ? 0.7 : 1;
  g.save();
  g.scale(s, s);
  { const spr = sphere('#c24b2c'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.restore();
  if (pin) C(g, 0, 0, 0.2, '#e9d9b5');
  g.fillStyle = 'rgba(255,255,255,.25)';
  g.beginPath();
  g.ellipse(-0.2, -0.35, 0.4, 0.14, -0.4, 0, TAU);
  g.fill();
};
BEAD.melon = function (g, c) {
  C(g, 0, 0, 0.95, '#16591f');
  C(g, 0, 0, 0.86, '#52b04a');
  C(g, 0, 0, 0.74, '#eaf6d4');
  C(g, 0, 0, 0.66, '#ff4a5a');
  C(g, -0.15, -0.15, 0.35, 'rgba(255,255,255,.13)');
  for (let k = 0; k < 3; k++) {
    const a = c.i * 1.7 + k * 2.1;
    E(g, Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0.09, 0.05, a, '#1a1014');
  }
};
BEAD.macaron = function (g, c) {
  const col = MAC[((c.i / 3) | 0) % 5];
  C(g, 0, 0, 0.95, mix(col, 'k', 0.18));
  C(g, 0, 0, 0.84, col);
  g.setLineDash([0.1, 0.1]);
  C(g, 0, 0, 0.9, null, 'rgba(255,255,255,.7)', 0.06);
  g.setLineDash([]);
  C(g, -0.2, -0.2, 0.4, 'rgba(255,255,255,.28)');
};
BEAD.cane = function (g) {
  C(g, 0, 0, 0.95, '#fdfdfd');
  g.save();
  g.beginPath();
  g.arc(0, 0, 0.95, 0, TAU);
  g.clip();
  g.rotate(0.75);
  g.fillStyle = '#e0243a';
  g.fillRect(-1.3, -0.78, 2.6, 0.42);
  g.fillRect(-1.3, 0.12, 2.6, 0.42);
  g.restore();
  C(g, 0, 0, 0.95, null, 'rgba(0,0,0,.15)', 0.06);
  C(g, -0.3, -0.3, 0.3, 'rgba(255,255,255,.55)');
};
BEAD.cookie = function (g, c) {
  C(g, 0, 0, 0.95, '#a8692b');
  for (let k = 0; k < 10; k++) {
    C(g, Math.cos(k * 0.628 + c.i) * 0.82, Math.sin(k * 0.628 + c.i) * 0.82, 0.17, '#c98d4b');
  }
  C(g, 0, 0, 0.84, '#c98d4b');
  C(g, -0.15, -0.2, 0.45, 'rgba(255,255,255,.12)');
  for (let q = 0; q < 5; q++) {
    C(g, (hsh(c.i + q * 3) - 0.5) * 1.2, (hsh(c.i * 2 + q * 5) - 0.5) * 1.2, 0.14, '#4a2a16');
  }
};
BEAD.gear = function (g, c) {
  const rot = (c.i % 2 ? 1 : -1) * ((c.odo / c.r) * 0.7) + c.i * 0.26;
  const col = (c.i >> 1) % 2 === 1 ? '#c9a24a' : '#aeb6c4';
  g.save();
  g.rotate(rot);
  g.beginPath();
  for (let k = 0; k < 12; k++) {
    const a0 = (k * TAU) / 12;
    g.lineTo(Math.cos(a0 - 0.15) * 0.74, Math.sin(a0 - 0.15) * 0.74);
    g.lineTo(Math.cos(a0 - 0.09) * 0.97, Math.sin(a0 - 0.09) * 0.97);
    g.lineTo(Math.cos(a0 + 0.09) * 0.97, Math.sin(a0 + 0.09) * 0.97);
    g.lineTo(Math.cos(a0 + 0.15) * 0.74, Math.sin(a0 + 0.15) * 0.74);
  }
  g.closePath();
  g.fillStyle = mix(col, 'k', 0.3);
  g.fill();
  g.save();
  g.scale(0.93, 0.93);
  g.fillStyle = col;
  g.fill();
  g.restore();
  C(g, 0, 0, 0.56, mix(col, 'k', 0.25));
  C(g, 0, 0, 0.46, col);
  C(g, 0, 0, 0.16, '#22262e');
  for (let s = 0; s < 3; s++) {
    g.rotate(TAU / 3);
    C(g, 0.3, 0, 0.08, '#22262e');
  }
  g.restore();
  C(g, -0.25, -0.3, 0.25, 'rgba(255,255,255,.22)');
};
BEAD.pcb = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 1, '#0b4f2b');
    C(g, 0, 0, 0.9, '#0f6a3a');
    g.strokeStyle = '#d9a441';
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-0.9, -0.3);
    g.lineTo(-0.55, -0.3);
    g.lineTo(-0.4, -0.55);
    g.moveTo(-0.9, 0.35);
    g.lineTo(-0.5, 0.35);
    g.lineTo(-0.3, 0.6);
    g.stroke();
    RR(g, -0.1, 0, 0.55, 0.55, 0.05, '#15151a');
    C(g, 0.55, 0, 0.1, Math.sin(c.t * 5) > 0 ? '#ff4a4a' : '#4a1a1a');
    return;
  }
  slabBase(g, '#0f6a3a');
  g.strokeStyle = '#d9a441';
  g.lineWidth = 0.07;
  g.lineJoin = 'round';
  const o = (c.i % 3) * 0.3 - 0.3;
  g.beginPath();
  g.moveTo(-0.6, -0.55 + o * 0.3);
  g.lineTo(-0.3, -0.55 + o * 0.3);
  g.lineTo(-0.15, -0.3);
  g.lineTo(-0.05, -0.3);
  g.moveTo(-0.6, 0.45);
  g.lineTo(-0.4, 0.45);
  g.lineTo(-0.25, 0.7);
  g.lineTo(-0.05, 0.7);
  g.moveTo(-0.6, o * 0.2);
  g.lineTo(-0.05, o * 0.2);
  g.stroke();
  C(g, -0.3, -0.55 + o * 0.3, 0.07, '#e8c070');
  C(g, -0.4, 0.45, 0.07, '#e8c070');
  if (c.i % 5 === 0) {
    RR(g, BX, 0, 0.4, 0.7, 0.04, '#15151a');
    g.fillStyle = '#aab';
    for (let k = 0; k < 4; k++) {
      g.fillRect(BX - 0.22, -0.28 + k * 0.18, 0.05, 0.08);
      g.fillRect(BX + 0.17, -0.28 + k * 0.18, 0.05, 0.08);
    }
  }
  if (c.i % 7 === 0) C(g, -0.3, 0.75, 0.08, Math.sin(c.t * 5 + c.i) > 0 ? '#ff4a4a' : '#4a1a1a');
};
BEAD.server = function (g, c, hd) {
  if (hd) {
    RR(g, 0, 0, 1.95, 1.95, 0.35, '#232833');
    RR(g, 0, 0, 1.5, 1.5, 0.1, '#2f3644');
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 3; k++) {
        C(g, -0.4 + k * 0.4, -0.5 + r * 0.5, 0.09, hsh(r * 7 + k + Math.floor(c.t * (3 + r))) > 0.5 ? LED[r] : '#1b2a22');
      }
    }
    return;
  }
  slabBase(g, '#232833');
  RR(g, BX, 0, 0.5, 1.55, 0.04, '#2f3644');
  for (let r2 = 0; r2 < 3; r2++) {
    const y = -0.55 + r2 * 0.55;
    for (let k2 = 0; k2 < 3; k2++) {
      C(g, BX - 0.15 + k2 * 0.15, y, 0.05, hsh(c.i * 3 + r2 * 7 + k2 + Math.floor(c.t * (3 + r2))) > 0.5 ? LED[r2] : '#1b2a22');
    }
  }
  g.fillStyle = 'rgba(255,255,255,.12)';
  g.fillRect(BX - 0.22, -0.78, 0.44, 0.04);
};
BEAD.film = function (g, c, hd) {
  const col = FRC[((c.i / 2) | 0) % 4];
  if (hd) {
    C(g, 0, 0, 1, '#101014');
    for (let k = 0; k < 10; k++) {
      g.save();
      g.rotate((k * TAU) / 10);
      RR(g, 0.86, 0, 0.16, 0.2, 0.03, '#e8e8ee');
      g.restore();
    }
    C(g, 0, 0, 0.7, mix(col, 'k', 0.45));
    C(g, 0, 0, 0.64, col);
    return;
  }
  slabBase(g, '#101014', 2.0);
  RR(g, BX, 0, 0.5, 1.2, 0.04, mix(col, 'k', 0.45));
  RR(g, BX, 0, 0.44, 1.1, 0.03, col);
  g.fillStyle = 'rgba(255,255,255,.25)';
  g.fillRect(BX - 0.2, -0.5, 0.4, 0.3);
  for (let sd = -1; sd <= 1; sd += 2) {
    RR(g, -0.5, sd * 0.86, 0.14, 0.2, 0.03, '#e8e8ee');
    RR(g, -0.2, sd * 0.86, 0.14, 0.2, 0.03, '#e8e8ee');
  }
};
BEAD.piano = function (g, c, hd) {
  const pr = Math.sin(c.t * 3 - c.i * 0.4) > 0.72;
  const p7 = c.i % 7;
  const blk = p7 === 0 || p7 === 1 || p7 === 3 || p7 === 4 || p7 === 5;
  if (hd) {
    RR(g, 0, 0, 2.0, 1.95, 0.4, '#f7f7f4', '#222222', 0.05);
    RR(g, 0.5, -0.5, 0.5, 0.55, 0.06, '#14141a');
    RR(g, 0.5, 0.5, 0.5, 0.55, 0.06, '#14141a');
    return;
  }
  slabBase(g, pr ? '#d6d6cf' : '#f7f7f4');
  if (blk) RR(g, -0.34, 0.4, 0.3, 1.0, 0.05, pr ? '#2d2d36' : '#14141a');
};
BEAD.battery = function (g, c, hd) {
  const lv = (Math.sin(c.t * 2 - c.i * 0.3) + 1) / 2;
  const col = lerpC('#ffd23a', '#35d46b', lv);
  if (hd) {
    RR(g, 0, 0, 2.0, 1.95, 0.45, '#22262e');
    RR(g, 0, 0, 1.8, 1.75, 0.38, col);
    SH(g, 0, 0, 1.6, 1.6);
    P(g, [-0.1, -0.6, -0.5, 0.1, -0.2, 0.1, -0.35, 0.65, 0.35, -0.15, 0, -0.15], '#ffffff');
    return;
  }
  RR(g, 0, 0, 1.22, 1.8, 0.18, '#22262e');
  RR(g, 0, 0, 1.14, 1.62, 0.15, col);
  SH(g, 0, 0, 1.05, 1.5);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(-0.63, -0.9, 0.05, 1.8);
  if (c.i % 6 === 0) P(g, [-0.2, -0.45, -0.45, 0.05, -0.3, 0.05, -0.4, 0.45, -0.1, -0.1, -0.25, -0.1], '#ffffff');
};
BEAD.blocks = function (g, c, hd) {
  const col = BLK[((c.i / 3) | 0) % 4];
  if (hd) {
    RR(g, 0, 0, 1.95, 1.95, 0.3, mix(col, 'k', 0.3));
    RR(g, 0, 0, 1.85, 1.85, 0.27, col);
    SH(g, 0, 0, 1.7, 1.7);
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        C(g, a * 0.5, b * 0.5, 0.26, mix(col, 'k', 0.25));
        C(g, a * 0.5, b * 0.5, 0.22, mix(col, 'w', 0.12));
      }
    }
    return;
  }
  RR(g, 0, 0, 1.22, 1.9, 0.1, mix(col, 'k', 0.3));
  RR(g, 0, 0, 1.14, 1.82, 0.09, col);
  SH(g, 0, 0, 1.05, 1.7);
  for (let sd = -1; sd <= 1; sd += 2) {
    C(g, BX, sd * 0.5, 0.25, mix(col, 'k', 0.25));
    C(g, BX, sd * 0.5, 0.21, mix(col, 'w', 0.12));
    C(g, BX - 0.06, sd * 0.5 - 0.06, 0.07, 'rgba(255,255,255,.5)');
  }
};
BEAD.disco = function (g, c) {
  { const spr = sphere('#c9ccd6'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.save();
  g.beginPath();
  g.arc(0, 0, 0.95, 0, TAU);
  g.clip();
  g.strokeStyle = 'rgba(0,0,0,.28)';
  g.lineWidth = 0.04;
  g.beginPath();
  for (let k = -3; k <= 3; k++) {
    g.moveTo(k * 0.3, -1);
    g.lineTo(k * 0.3, 1);
    g.moveTo(-1, k * 0.3);
    g.lineTo(1, k * 0.3);
  }
  g.stroke();
  for (let q = 0; q < 4; q++) {
    const h = hsh(c.i * 5 + q + Math.floor(c.t * 6));
    const x = (((hsh(c.i + q * 11) * 6) | 0) - 3) * 0.3;
    const y = (((hsh(c.i * 3 + q * 7) * 6) | 0) - 3) * 0.3;
    g.fillStyle = 'hsl(' + ((h * 360) | 0) + ',90%,65%)';
    g.fillRect(x - 0.14, y - 0.14, 0.28, 0.28);
  }
  g.restore();
};
BEAD.centi = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 1, '#5e2a14');
    C(g, 0, 0, 0.9, '#8a2d14');
    C(g, -0.2, -0.25, 0.45, 'rgba(255,255,255,.14)');
    g.strokeStyle = '#ff8a2a';
    g.lineWidth = 0.1;
    g.lineCap = 'round';
    g.beginPath();
    for (let sd = -1; sd <= 1; sd += 2) {
      g.moveTo(0.6, sd * 0.55);
      g.quadraticCurveTo(1.3, sd * 1.2, 1.8, sd * 0.9);
      g.moveTo(0.9, sd * 0.3);
      g.quadraticCurveTo(1.35, sd * 0.25, 1.25, 0);
    }
    g.stroke();
    C(g, 1.8, 0.9, 0.1, '#ffb02a');
    C(g, 1.8, -0.9, 0.1, '#ffb02a');
    return;
  }
  const sw = Math.sin((c.odo / c.r) * 1.4 + c.i * 0.8) * 0.5;
  g.strokeStyle = '#ff8a2a';
  g.lineWidth = 0.13;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (let s2 = -1; s2 <= 1; s2 += 2) {
    const q = sw * s2;
    g.moveTo(0, s2 * 0.8);
    g.lineTo(q * 0.4 - 0.1, s2 * 1.4);
    g.lineTo(q, s2 * 1.85);
  }
  g.stroke();
  C(g, 0, 0, 0.9, '#5e2a14');
  E(g, 0, 0, 0.62, 0.88, 0, '#b5562a');
  E(g, 0, 0, 0.2, 0.84, 0, '#7a3a1a');
  E(g, -0.1, -0.3, 0.3, 0.4, 0, 'rgba(255,255,255,.12)');
};
BEAD.cater = function (g, c, hd) {
  const col = c.i % 4 < 2 ? '#6fd04a' : '#9be86e';
  if (hd) {
    { const spr = sphere('#ff7a3a'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
    g.strokeStyle = '#5a2a14';
    g.lineWidth = 0.09;
    g.lineCap = 'round';
    g.beginPath();
    for (let sd = -1; sd <= 1; sd += 2) {
      g.moveTo(0.55, sd * 0.5);
      g.quadraticCurveTo(1.1, sd * 0.9, 1.5, sd * 1.1);
    }
    g.stroke();
    C(g, 1.5, 1.1, 0.12, '#ffe14a');
    C(g, 1.5, -1.1, 0.12, '#ffe14a');
    return;
  }
  const bob = Math.sin((c.odo / c.r) * 2 + c.i * 0.9) * 0.14;
  C(g, bob, 0.98, 0.16, '#ffb02a');
  C(g, -bob, -0.98, 0.16, '#ffb02a');
  { const spr = sphere(col); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  if (c.i % 4 === 0) {
    P(g, [-0.15, 0.8, 0.15, 0.8, 0, 1.25], '#ff8a2a');
    P(g, [-0.15, -0.8, 0.15, -0.8, 0, -1.25], '#ff8a2a');
  }
};
BEAD.dino = function (g, c, hd) {
  { const spr = sphere('#58b04e'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  if (hd) {
    E(g, 0.7, 0, 0.5, 0.55, 0, '#58b04e');
    C(g, 1.05, 0.2, 0.07, '#2f6a2a');
    C(g, 1.05, -0.2, 0.07, '#2f6a2a');
    return;
  }
  const s = 0.45 + 0.3 * Math.sin(c.i * 0.3);
  const off = c.i % 2 === 1 ? 0.16 : -0.16;
  P(g, [-0.35, off, 0, off - s * 0.8, 0.35, off, 0, off + s * 0.8], '#e8782a', '#a8501a', 0.04);
};
BEAD.bamboo = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 1, '#4d8a2a');
    C(g, 0, 0, 0.92, '#7bc043');
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.fillRect(-0.5, -0.4, 1.2, 0.14);
    C(g, -0.4, 0, 0.12, '#4d8a2a');
    E(g, -0.2, 1.05, 0.55, 0.2, 0.6, '#5fae3a', '#3b7a22', 0.04);
    E(g, -0.2, -1.05, 0.55, 0.2, -0.6, '#5fae3a', '#3b7a22', 0.04);
    return;
  }
  slabBase(g, '#7bc043');
  g.fillStyle = 'rgba(0,0,0,.22)';
  g.fillRect(-0.6, -0.95, 1.22, 0.32);
  g.fillRect(-0.6, 0.63, 1.22, 0.32);
  g.fillStyle = 'rgba(255,255,255,.28)';
  g.fillRect(-0.6, -0.38, 1.22, 0.14);
  if (c.i % 8 === 0) {
    RR(g, -0.5, 0, 0.18, 2.0, 0.05, '#4d8a2a');
    g.fillStyle = 'rgba(255,255,255,.3)';
    g.fillRect(-0.57, -0.9, 0.04, 1.8);
  }
  if (c.i % 24 === 0) {
    E(g, BX, 1.1, 0.5, 0.2, 0.6, '#5fae3a', '#3b7a22', 0.04);
    E(g, BX, -1.1, 0.5, 0.2, -0.6, '#5fae3a', '#3b7a22', 0.04);
  }
};
BEAD.log = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 1, '#6b4423');
    C(g, 0, 0, 0.9, '#d6a766');
    for (let r = 1; r <= 4; r++) C(g, 0, 0, 0.9 - r * 0.18, null, '#a9763a', 0.05);
    return;
  }
  slabBase(g, '#8a5a2b');
  g.strokeStyle = 'rgba(0,0,0,.3)';
  g.lineWidth = 0.05;
  g.beginPath();
  for (let k = 0; k < 3; k++) {
    const y = -0.6 + k * 0.6 + (hsh(c.i + k) - 0.5) * 0.15;
    g.moveTo(-0.6, y);
    g.lineTo(-0.1 + hsh(c.i * 3 + k) * 0.5, y);
  }
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,.12)';
  g.fillRect(-0.6, -0.45, 1.22, 0.12);
  g.fillStyle = 'rgba(0,0,0,.2)';
  g.fillRect(-0.6, 0.65, 1.22, 0.3);
  if (c.i % 11 === 0) {
    C(g, BX, 0.3, 0.28, '#4d2e12');
    C(g, BX, 0.3, 0.18, null, '#8a5a2b', 0.04);
  }
};
BEAD.flower = function (g, c) {
  const col = PET[((c.i / 4) | 0) % 5];
  const sp = c.t * 0.5 * (c.i % 2 ? 1 : -1);
  for (let k = 0; k < 6; k++) {
    const a = sp + (k * Math.PI) / 3;
    E(g, Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.46, 0.28, a, col, mix(col, 'k', 0.25), 0.03);
  }
  C(g, 0, 0, 0.3, '#ffcc33', '#c98a00', 0.04);
  C(g, -0.07, -0.07, 0.08, 'rgba(255,255,255,.6)');
};
BEAD.fish = function (g, c, hd) {
  if (hd) {
    E(g, 0, 0, 1.15, 0.92, 0, '#0f3d4c');
    E(g, 0, 0, 1.05, 0.82, 0, '#e9f3f2');
    C(g, 0.3, 0.42, 0.34, '#0b2530');
    C(g, 0.3, -0.42, 0.34, '#0b2530');
    for (let k = -3; k <= 3; k++) RR(g, 1.0, k * 0.13, 0.12, 0.08, 0.02, '#0b2530');
    return;
  }
  RR(g, 0, 0, 1.22, 1.5, 0.1, '#124a5a');
  SH(g, 0, 0, 1.1, 1.4);
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(-0.63, -0.75, 0.05, 1.5);
  RR(g, 0, 0, 1.22, 0.2, 0.08, '#e9f3f2');
  g.strokeStyle = '#e9f3f2';
  g.lineWidth = 0.1;
  g.lineCap = 'round';
  g.beginPath();
  for (let sd = -1; sd <= 1; sd += 2) {
    g.moveTo(BX + 0.12, sd * 0.12);
    g.quadraticCurveTo(BX - 0.1, sd * 0.5, BX - 0.28, sd * 0.7);
  }
  g.stroke();
};
BEAD.lady = function (g, c, hd) {
  if (hd) {
    { const spr = sphere('#1c1c24'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
    C(g, 0.6, 0.4, 0.2, '#f4f4f4');
    C(g, 0.6, -0.4, 0.2, '#f4f4f4');
    return;
  }
  { const spr = sphere('#e8262d'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(-0.9, -0.025, 1.8, 0.05);
  const sd = c.i % 2 ? 1 : -1;
  C(g, 0.1, sd * 0.5, 0.2, '#15151a');
  if (c.i % 3 === 0) C(g, -0.35, -sd * 0.45, 0.15, '#15151a');
};
BEAD.cactus = function (g, c, hd) {
  { const spr = sphere('#3f9a4a'); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.strokeStyle = 'rgba(0,50,10,.35)';
  g.lineWidth = 0.05;
  g.beginPath();
  for (let k = -1; k <= 1; k++) {
    g.moveTo(-0.85, k * 0.4);
    g.lineTo(0.85, k * 0.4);
  }
  g.stroke();
  g.fillStyle = '#fff6c8';
  for (let q = 0; q < 7; q++) {
    g.fillRect((hsh(c.i + q) - 0.5) * 1.5, (hsh(c.i * 2 + q + 4) - 0.5) * 1.5, 0.05, 0.05);
  }
  if (hd || c.i % 9 === 0) {
    for (let f = 0; f < 5; f++) {
      const a = f * 1.2566;
      C(g, Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.15, '#ff5fa0');
    }
    C(g, 0, 0, 0.1, '#ffe14a');
  }
};
BEAD.honey = function (g, c, hd) {
  polyP(g, 6, 0.97, '#a86a0a', null, 0, Math.PI / 6);
  polyP(g, 6, 0.86, '#f2b01e', null, 0, Math.PI / 6);
  polyP(g, 6, 0.62, '#ffcf4a', '#d98e08', 0.04, Math.PI / 6);
  C(g, -0.15, -0.2, 0.22, 'rgba(255,255,255,.35)');
  if (hd) {
    g.save();
    g.beginPath();
    g.arc(0, 0, 0.95, 0, TAU);
    g.clip();
    g.fillStyle = 'rgba(30,20,0,.6)';
    g.fillRect(-0.55, -1, 0.22, 2);
    g.fillRect(-0.1, -1, 0.22, 2);
    g.fillRect(0.35, -1, 0.22, 2);
    g.restore();
  }
};
BEAD.ufo = function (g, c) {
  C(g, 0, 0, 0.95, '#5a6275');
  C(g, 0, 0, 0.84, '#aeb6c7');
  C(g, 0, 0, 0.84, null, '#d6dce8', 0.05);
  for (let k = 0; k < 8; k++) {
    const a = k * (Math.PI / 4) + c.t * 0.8;
    const on = (Math.floor(c.t * 5) + k) % 3 === 0;
    C(g, Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0.09, on ? '#ffe24a' : '#4a4a3a');
  }
  C(g, 0, 0, 0.46, '#2a7f86');
  C(g, 0, 0, 0.4, '#6ff0e0');
  C(g, -0.12, -0.12, 0.14, 'rgba(255,255,255,.7)');
};
BEAD.planet = function (g, c) {
  const ty = ((c.i / 4) | 0) % 5;
  { const spr = sphere(PLC[ty]); if (spr) g.drawSprite(spr, -0.95, -0.95, 1.9, 1.9); }
  g.save();
  g.beginPath();
  g.arc(0, 0, 0.93, 0, TAU);
  g.clip();
  if (ty === 0) {
    E(g, -0.2, -0.1, 0.4, 0.3, 0.5, '#3fae5a');
    E(g, 0.4, 0.35, 0.25, 0.18, 0, '#3fae5a');
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.fillRect(-1, -0.8, 2, 0.1);
  } else if (ty === 1) {
    C(g, -0.3, 0.2, 0.18, 'rgba(0,0,0,.25)');
    C(g, 0.3, -0.25, 0.12, 'rgba(0,0,0,.25)');
  } else if (ty === 2) {
    g.fillStyle = 'rgba(140,70,30,.5)';
    g.fillRect(-1, -0.45, 2, 0.2);
    g.fillRect(-1, 0.05, 2, 0.25);
    g.fillStyle = 'rgba(255,230,200,.35)';
    g.fillRect(-1, 0.45, 2, 0.15);
  } else if (ty === 4) {
    g.strokeStyle = 'rgba(255,255,255,.3)';
    g.lineWidth = 0.08;
    g.beginPath();
    g.arc(-0.4, 0.2, 0.6, -1, 1);
    g.stroke();
  }
  g.restore();
  if (ty === 3) E(g, 0, 0, 1.3, 0.38, -0.45, null, 'rgba(235,210,150,.9)', 0.12);
};
BEAD.ice = function (g, c) {
  g.save();
  g.rotate((c.i * 0.37) % 1.05);
  polyP(g, 6, 0.95, '#6fb7e8');
  polyP(g, 6, 0.82, '#bfe8ff');
  polyP(g, 6, 0.5, '#eaf9ff', '#8fcdf2', 0.03);
  g.strokeStyle = 'rgba(255,255,255,.7)';
  g.lineWidth = 0.04;
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const an = (k * Math.PI) / 3;
    g.moveTo(Math.cos(an) * 0.5, Math.sin(an) * 0.5);
    g.lineTo(Math.cos(an) * 0.82, Math.sin(an) * 0.82);
  }
  g.stroke();
  g.restore();
  const tw = Math.sin(c.t * 2.6 + c.i * 1.9);
  if (tw > 0.8) {
    g.fillStyle = '#ffffff';
    star4(g, 0.4, -0.35, 0.3);
  }
};
BEAD.lava = function (g, c) {
  g.beginPath();
  for (let k = 0; k < 9; k++) {
    const a = (k * TAU) / 9;
    const rr = 0.72 + hsh(c.i * 0.31 + k) * 0.25;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = '#2b2326';
  g.fill();
  g.lineWidth = 0.06;
  g.strokeStyle = '#4a3a3c';
  g.stroke();
  const pu = 0.55 + 0.45 * Math.sin(c.t * 3 + c.i * 0.7);
  g.strokeStyle = 'rgba(255,' + ((110 + pu * 70) | 0) + ',20,' + (0.6 + pu * 0.4) + ')';
  g.lineWidth = 0.09;
  g.beginPath();
  for (let q = 0; q < 3; q++) {
    const a2 = hsh(c.i + q * 9) * TAU;
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a2 + 0.4) * 0.4, Math.sin(a2 + 0.4) * 0.4);
    g.lineTo(Math.cos(a2) * 0.8, Math.sin(a2) * 0.8);
  }
  g.stroke();
  C(g, 0, 0, 0.12, 'rgba(255,170,40,' + (0.5 + pu * 0.5) + ')');
};
BEAD.bone = function (g, c, hd) {
  if (hd) {
    C(g, 0, 0, 1, '#cbbf9f');
    C(g, 0, 0, 0.92, '#efe6d2');
    RR(g, 0.75, 0, 0.5, 0.7, 0.1, '#e2d8bf');
    for (let k = -2; k <= 2; k++) RR(g, 1.0, k * 0.13, 0.12, 0.07, 0.02, '#ffffff');
    return;
  }
  g.strokeStyle = '#e9dfc9';
  g.lineWidth = 0.12;
  g.lineCap = 'round';
  g.beginPath();
  if (c.i % 3 === 0) {
    for (let sd = -1; sd <= 1; sd += 2) {
      g.moveTo(BX + 0.05, sd * 0.4);
      g.quadraticCurveTo(BX - 0.1, sd * 1.1, BX - 0.5, sd * 1.2);
    }
  }
  g.stroke();
  for (let s2 = -1; s2 <= 1; s2 += 2) RR(g, BX - 0.08, s2 * 0.62, 0.22, 0.36, 0.08, '#efe6d2', '#cbbf9f', 0.03);
  { const spr = sphere('#efe6d2'); if (spr) g.drawSprite(spr, BX - 0.5, -0.5, 1, 1); }
};
BEAD.star = function (g, c) {
  const rot = c.t * 0.8 * (c.i % 2 ? 1 : -1) + c.i;
  STAR(g, 0, 0, 0.98, 0.44, rot, '#ffd23a', '#c98a00', 0.05);
  STAR(g, 0, 0, 0.72, 0.32, rot, '#ffe98a');
  C(g, -0.1, -0.1, 0.14, 'rgba(255,255,255,.6)');
  const tw = Math.sin(c.t * 3 + c.i * 2.1);
  if (tw > 0.85) {
    g.fillStyle = '#ffffff';
    star4(g, 0.5, -0.5, 0.28);
  }
};

function bead(name: string, cat: string, cols: string[], key: string, opt?: { slab?: 1; eyes?: NeonPremiumDef['eyes'] }): NeonPremiumDef {
  const fn = BEAD[key];
  const o = opt || {};
  return {
    name,
    prem: 1,
    cat,
    c: cols,
    seg(g, c) {
      if (!o.slab) g.translate(BX, 0);
      fn(g, c, false);
    },
    head(g, c) {
      g.scale(1.12, 1.12);
      fn(g, c, true);
    },
    eyes: o.eyes || { x: 0.3, y: 0.46, r: 0.34, st: 'std' },
  };
}

// ─── Motifs drawn on top of a bead (bead radius ≈ 0.9) ──────────────────────

type MotifFn = (g: G, m: string, c: NeonSegCtx) => void;
const M: Record<string, MotifFn> = {};
M.dot = (g, m) => C(g, 0, 0, 0.22, m);
M.ring = (g, m) => C(g, 0, 0, 0.46, null, m, 0.1);
M.dots3 = (g, m) => { C(g, 0, -0.42, 0.13, m); C(g, 0, 0, 0.13, m); C(g, 0, 0.42, 0.13, m); };
M.dots6 = (g, m) => { for (let k = 0; k < 6; k++) C(g, Math.cos(k * 1.0472) * 0.5, Math.sin(k * 1.0472) * 0.5, 0.11, m); };
M.plus = (g, m) => { RR(g, 0, 0, 0.2, 0.9, 0.05, m); RR(g, 0, 0, 0.9, 0.2, 0.05, m); };
M.x = (g, m) => { g.save(); g.rotate(PI / 4); M.plus(g, m, {} as NeonSegCtx); g.restore(); };
M.star = (g, m) => { g.beginPath(); starP(g, 5, 0.5, 0.22, -PI / 2); g.fillStyle = m; g.fill(); };
M.spark = (g, m, c) => { g.fillStyle = m; star4(g, 0, 0, 0.5 + 0.15 * Math.sin(c.t * 4 + c.i)); };
M.eye = (g, m) => { E(g, 0, 0, 0.55, 0.34, 0, '#ffffff'); C(g, 0.05, 0, 0.2, m); C(g, 0.1, -0.05, 0.06, '#ffffff'); };
M.spiral = (g, m) => { const p: number[] = []; for (let k = 0; k < 36; k++) { const a = k * 0.4; const r = k * 0.017; p.push(Math.cos(a) * r, Math.sin(a) * r); } L(g, p, m, 0.09); };
M.swirl = (g, m) => L(g, [-0.5, 0.15, -0.3, -0.2, -0.05, 0.05, 0.2, 0.3, 0.5, -0.1], m, 0.11);
M.bolt = (g, m) => P(g, [0.1, -0.5, -0.3, 0.05, 0, 0.05, -0.1, 0.5, 0.3, -0.05, 0, -0.05], m);
M.moon = (g, m) => { g.save(); g.scale(0.5, 0.5); shapeP(g, 'crescent', 1); g.fillStyle = m; g.fill(); g.restore(); };
M.check = (g, m) => L(g, [-0.4, 0, -0.1, 0.3, 0.4, -0.3], m, 0.14);
M.zig = (g, m) => L(g, [-0.3, -0.45, 0.3, -0.15, -0.3, 0.15, 0.3, 0.45], m, 0.1);
M.wave = (g, m) => { const p: number[] = []; for (let k = -4; k <= 4; k++) p.push(Math.sin(k * 1.2) * 0.2, k * 0.12); L(g, p, m, 0.1); };
M.heart = (g, m) => { g.save(); g.scale(0.5, 0.5); shapeP(g, 'heart', 1); g.fillStyle = m; g.fill(); g.restore(); };
M.stripe = (g, m) => RR(g, 0, 0, 0.2, 1.3, 0.04, m);
M.hstripe = (g, m) => RR(g, 0, 0, 1.3, 0.2, 0.04, m);
M.dstripe = (g, m) => { g.save(); g.rotate(PI / 4); RR(g, 0, 0, 0.2, 1.5, 0.04, m); g.restore(); };
M.grid = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.07; g.beginPath(); for (let k = -1; k <= 1; k++) { g.moveTo(k * 0.4, -0.7); g.lineTo(k * 0.4, 0.7); g.moveTo(-0.7, k * 0.4); g.lineTo(0.7, k * 0.4); } g.stroke(); };
M.target = (g, m) => { C(g, 0, 0, 0.55, null, m, 0.08); C(g, 0, 0, 0.27, null, m, 0.08); C(g, 0, 0, 0.07, m); };
M.checker = (g, m) => { g.fillStyle = m; g.fillRect(-0.5, -0.5, 0.5, 0.5); g.fillRect(0, 0, 0.5, 0.5); };
M.facet = (g, m) => { const a0 = g.globalAlpha; g.globalAlpha = a0 * 0.6; g.strokeStyle = m; g.lineWidth = 0.06; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * 1.0472; g.moveTo(Math.cos(a) * 0.18, Math.sin(a) * 0.18); g.lineTo(Math.cos(a) * 0.75, Math.sin(a) * 0.75); } g.stroke(); g.globalAlpha = a0; };
M.vein = (g, m) => { L(g, [-0.7, 0, 0.7, 0], m, 0.07); L(g, [-0.3, 0, 0, -0.35, -0.1, 0, 0.1, 0.35], m, 0.06); L(g, [0.0, 0, 0.3, -0.32], m, 0.06); L(g, [0.0, 0, 0.3, 0.32], m, 0.06); };
M.scale = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.07; g.beginPath(); for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) { g.moveTo(-0.1 + r * 0.3 - 0.12, (k - 0.5) * 0.55 + 0.28); g.arc(-0.1 + r * 0.3 - 0.4, (k - 0.5) * 0.55, 0.28, -0.9, 0.9); } g.stroke(); };
M.smile = (g, m) => { g.beginPath(); g.arc(0, 0, 0.4, 0.2, PI - 0.2); g.lineWidth = 0.1; g.strokeStyle = m; g.lineCap = 'round'; g.stroke(); };
M.snow = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.08; g.lineCap = 'round'; g.beginPath(); for (let k = 0; k < 3; k++) { const a = k * 1.0472; g.moveTo(Math.cos(a) * 0.6, Math.sin(a) * 0.6); g.lineTo(-Math.cos(a) * 0.6, -Math.sin(a) * 0.6); } g.stroke(); };
M.eq = (g, m, c) => { g.fillStyle = m; for (let k = -1; k <= 1; k++) { const h = 0.25 + 0.4 * Math.abs(Math.sin(c.t * 4 + k * 1.7 + c.i)); g.fillRect(-0.12, k * 0.36 - 0.1, h * 1.3, 0.2); } };
M.sun = (g, m) => { C(g, 0, 0, 0.26, m); g.strokeStyle = m; g.lineWidth = 0.08; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * PI) / 4; g.moveTo(Math.cos(a) * 0.4, Math.sin(a) * 0.4); g.lineTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62); } g.stroke(); };
M.pent = (g, m) => { g.beginPath(); ngonP(g, 5, 0.42, 0); g.fillStyle = m; g.fill(); };
M.ribs = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.07; g.beginPath(); g.moveTo(-0.85, 0); g.lineTo(0.85, 0); g.moveTo(0, -0.85); g.lineTo(0, 0.85); g.moveTo(-0.5, -0.7); g.quadraticCurveTo(-0.15, 0, -0.5, 0.7); g.moveTo(0.5, -0.7); g.quadraticCurveTo(0.15, 0, 0.5, 0.7); g.stroke(); };
M.swoosh = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.09; g.beginPath(); g.arc(-0.95, 0, 0.8, -0.75, 0.75); g.moveTo(0.95 + 0.5, 0); g.arc(0.95, 0, 0.8, PI - 0.75, PI + 0.75); g.stroke(); };
M.stitch = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.07; g.beginPath(); g.arc(-1.0, 0, 0.8, -0.7, 0.7); g.moveTo(1.0 - 0.55, -0.55); g.arc(1.0, 0, 0.8, PI - 0.7, PI + 0.7); for (let k = -2; k <= 2; k++) { g.moveTo(-0.45, k * 0.24); g.lineTo(-0.28, k * 0.24); g.moveTo(0.45, k * 0.24); g.lineTo(0.28, k * 0.24); } g.stroke(); };
M.craters = (g, m) => { const a0 = g.globalAlpha; g.globalAlpha = a0 * 0.5; C(g, -0.3, -0.25, 0.22, m); C(g, 0.3, 0.1, 0.17, m); C(g, -0.1, 0.4, 0.12, m); g.globalAlpha = a0; };
M.pixel = (g, m) => { g.fillStyle = m; g.fillRect(-0.5, -0.5, 0.33, 0.33); g.fillRect(0.17, -0.5, 0.33, 0.33); g.fillRect(-0.17, -0.17, 0.33, 0.33); g.fillRect(-0.5, 0.17, 0.33, 0.33); g.fillRect(0.17, 0.17, 0.33, 0.33); };
M.pip = (g, m) => { C(g, 0, 0, 0.4, m); C(g, 0, 0, 0.22, '#222222'); };
M.shine = (g, m) => C(g, -0.28, -0.3, 0.16, m);
M.hole = (g, m) => { void m; C(g, -0.1, -0.28, 0.12, '#10101a'); C(g, -0.1, 0.1, 0.12, '#10101a'); C(g, 0.2, -0.09, 0.12, '#10101a'); };
M.petal = (g, m) => { for (let k = 0; k < 5; k++) { const a = k * 1.2566; E(g, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.2, 0.12, a, m); } };
M.flame = (g, m, c) => { const f = Math.sin(c.t * 9 + c.i * 2) * 0.08; g.beginPath(); g.moveTo(0.5 + f, 0); g.quadraticCurveTo(0, -0.4, -0.4, 0); g.quadraticCurveTo(0, 0.4, 0.5 + f, 0); g.fillStyle = m; g.fill(); };
M.cross = (g, m) => { g.save(); g.scale(0.55, 0.55); shapeP(g, 'cross', 1); g.fillStyle = m; g.fill(); g.restore(); };
M.tick = (g, m) => { g.strokeStyle = m; g.lineWidth = 0.07; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * PI) / 4; g.moveTo(Math.cos(a) * 0.55, Math.sin(a) * 0.55); g.lineTo(Math.cos(a) * 0.72, Math.sin(a) * 0.72); } g.stroke(); };
M.pulse = (g, m, c) => { const s = 0.35 + 0.2 * Math.sin(c.t * 5 + c.i * 0.8); C(g, 0, 0, s, null, m, 0.08); };

// ─── Links between beads ────────────────────────────────────────────────────

function linkDraw(g: G, c: NeonSegCtx, o: LooseObj): void {
  const lc = (o.lc as string) || '#3b3b46';
  if (o.lk === 'rod') { RR(g, 0, 0, 1.3, 0.46, 0.2, lc); g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(-0.6, -0.2, 1.2, 0.1); }
  else if (o.lk === 'wire') L(g, [-0.7, 0, 0.7, 0], lc, 0.08);
  else if (o.lk === 'ribbon') { RR(g, 0, 0, 1.3, 0.95, 0.1, lc); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(-0.62, -0.45, 1.24, 0.18); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(-0.62, 0.18, 1.24, 0.27); }
  else if (o.lk === 'chain') { const s = c.i % 2 ? 0.5 : 0.3; E(g, 0, 0, 0.5, s * 0.55, 0, null, lc, 0.1); }
  else if (o.lk === 'spine') { L(g, [-0.7, 0, 0.7, 0], lc, 0.12); if (c.i % 2 === 1) C(g, 0, 0, 0.22, lc); }
  else if (o.lk === 'dash') { g.fillStyle = lc; if (c.i % 2 === 1) g.fillRect(-0.25, -0.07, 0.5, 0.14); }
}

// ─── Head accessories ───────────────────────────────────────────────────────

type AccFn = (g: G, o: LooseObj, c: NeonSegCtx) => void;
const ACC: Record<string, AccFn> = {};
ACC.crown = (g, _o, _c) => { g.save(); g.translate(-0.3, 0); g.beginPath(); starP(g, 6, 0.82, 0.55, 0); g.fillStyle = '#ffd23a'; g.fill(); g.lineWidth = 0.06; g.strokeStyle = '#a87000'; g.stroke(); C(g, 0, 0, 0.2, '#e63946'); g.restore(); };
ACC.horns = (g, o) => { for (let s = -1; s <= 1; s += 2) { g.beginPath(); g.moveTo(0, s * 0.7); g.quadraticCurveTo(0.15, s * 1.45, 0.95, s * 1.55); g.quadraticCurveTo(0.55, s * 1.0, 0.45, s * 0.62); g.closePath(); g.fillStyle = (o.hc as string) || '#f2e6c9'; g.fill(); g.lineWidth = 0.04; g.strokeStyle = 'rgba(0,0,0,.4)'; g.stroke(); } };
ACC.ears = (g, o) => { for (let s = -1; s <= 1; s += 2) { C(g, -0.5, s * 0.9, 0.4, (o.pal as string[])[0], 'rgba(0,0,0,.35)', 0.05); C(g, -0.5, s * 0.9, 0.22, (o.hc as string) || '#ffb3c6'); } };
ACC.bunny = (g, o) => { for (let s = -1; s <= 1; s += 2) { E(g, -0.95, s * 0.5, 0.85, 0.24, s * 0.3, (o.pal as string[])[0]); E(g, -0.95, s * 0.5, 0.6, 0.11, s * 0.3, (o.hc as string) || '#ffb3c6'); } };
ACC.antenna = (g, o) => { for (let s = -1; s <= 1; s += 2) { L(g, [0.5, s * 0.4, 1.0, s * 0.9, 1.45, s * 0.95], (o.hc as string) || '#222222', 0.07); C(g, 1.5, s * 0.95, 0.14, (o.hc as string) || '#222222'); } };
ACC.halo = (g, _o, c) => { if (c.hi) { const a0 = g.globalAlpha; g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = a0 * 0.35; C(g, -0.15, 0, 1.05, null, '#ffe27a', 0.3); g.restore(); g.globalAlpha = a0; } C(g, -0.15, 0, 0.82, null, '#ffe27a', 0.13); };
ACC.tophat = (g, o) => { C(g, -0.2, 0, 0.98, '#15151a'); C(g, -0.2, 0, 0.62, '#2a2a33'); C(g, -0.2, 0, 0.62, null, (o.hc as string) || '#c0392b', 0.12); };
ACC.wizard = (g, o) => { C(g, -0.3, 0, 0.95, '#2a1f55'); P(g, [0.35, -0.55, 0.35, 0.55, -1.45, 0.05], (o.hc as string) || '#5b3fd0', '#1c1440', 0.05); STAR(g, -0.1, 0, 0.22, 0.1, 0, '#ffe27a'); };
ACC.mohawk = (g, o) => { RR(g, -0.2, 0, 1.55, 0.34, 0.17, (o.hc as string) || '#ff3d6a'); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-0.9, -0.12, 1.4, 0.07); };
ACC.bow = (g, o) => { P(g, [-0.5, 0, -0.98, 0.5, -0.98, -0.5], (o.hc as string) || '#ff4f9a', 'rgba(0,0,0,.3)', 0.04); P(g, [-0.5, 0, -0.02, 0.5, -0.02, -0.5], (o.hc as string) || '#ff4f9a', 'rgba(0,0,0,.3)', 0.04); C(g, -0.5, 0, 0.15, '#ffffff'); };
ACC.sprout = (g, o) => { for (let s = -1; s <= 1; s += 2) E(g, -0.35, s * 0.35, 0.52, 0.2, s * 0.8, (o.hc as string) || '#4fc04a'); };
ACC.flame = (g, _o, c) => { for (let k = 0; k < 3; k++) { const w = Math.sin(c.t * 9 + k * 2) * 0.18; P(g, [-0.1, -0.3 + k * 0, -1.1 - k * 0.25 + w, 0, -0.1, 0.3], k === 0 ? '#ff8a1a' : k === 1 ? '#ffb52e' : '#ffe27a'); } };
ACC.cone = (g, o) => { P(g, [0.25, -0.55, 0.25, 0.55, -0.95, 0], (o.hc as string) || '#ff4fa0', 'rgba(0,0,0,.3)', 0.04); C(g, -0.95, 0, 0.16, '#ffe27a'); };
ACC.spikes = (g, o) => { g.fillStyle = (o.hc as string) || '#c9c9d4'; for (let k = 0; k < 8; k++) { g.save(); g.rotate((k * PI) / 4 + 0.2); g.beginPath(); g.moveTo(0.9, -0.2); g.lineTo(0.9, 0.2); g.lineTo(1.5, 0); g.fill(); g.restore(); } };
ACC.viking = (g, _o, c) => { ACC.horns(g, { hc: '#f4efe0' }, c); g.beginPath(); g.arc(0, 0, 0.95, PI * 0.62, PI * 1.38); g.lineWidth = 0.2; g.strokeStyle = '#8a8f9c'; g.stroke(); };
ACC.leaves = (g, o) => { for (let k = 0; k < 6; k++) { const a = (k * TAU) / 6 + 0.3; E(g, Math.cos(a) * 0.95, Math.sin(a) * 0.95, 0.34, 0.15, a, (o.hc as string) || '#4fc04a'); } };
ACC.beak = (g, o) => { P(g, [0.9, -0.3, 1.55, 0, 0.9, 0.3], (o.hc as string) || '#ffb02a', 'rgba(0,0,0,.35)', 0.04); };
ACC.mane = (g, o) => { g.fillStyle = (o.hc as string) || '#d9831f'; for (let k = 0; k < 10; k++) { g.save(); g.rotate((k * TAU) / 10); g.beginPath(); g.moveTo(0.8, -0.3); g.lineTo(0.8, 0.3); g.lineTo(1.45, 0); g.fill(); g.restore(); } };
ACC.comb = (g, o) => { for (let k = 0; k < 3; k++) C(g, -0.3 - k * 0.0, (k - 1) * 0.34, 0.26, (o.hc as string) || '#e63946'); };
ACC.tiara = (g) => { g.beginPath(); g.arc(-0.1, 0, 0.9, PI * 0.55, PI * 1.45); g.lineWidth = 0.12; g.strokeStyle = '#ffd23a'; g.stroke(); C(g, -0.9, 0, 0.15, '#7ad0ff'); C(g, -0.55, 0.7, 0.1, '#ff7aa8'); C(g, -0.55, -0.7, 0.1, '#ff7aa8'); };
ACC.visor = (g, o) => { RR(g, 0.42, 0, 0.34, 1.65, 0.12, (o.hc as string) || '#1b2230'); g.fillStyle = 'rgba(120,220,255,.55)'; g.fillRect(0.3, -0.7, 0.1, 1.4); };
ACC.none = () => { /* no accessory */ };

function eyesOf(o: LooseObj): NeonPremiumDef['eyes'] {
  const ey = o.ey as string | undefined;
  if (ey === 'none') return undefined;
  // Web used a conditional `extends { st: infer S } ? S : never` cast, which
  // resolves to never under strictNullChecks (eyes is optional). NonNullable
  // keeps the identical intent (cast to the eye-style union) strict-safe.
  return { x: 0.32, y: 0.46, r: 0.3, st: (ey || 'std') as NonNullable<NeonPremiumDef['eyes']>['st'], col: o.ec as string | undefined };
}

// ─── mkBead (B) — shape/motif bead chains ───────────────────────────────────

function mkBead(name: string, cat: string, shape: ShapeKind | ShapeKind[], pal: string[], o?: LooseObj): NeonPremiumDef {
  const opt: LooseObj = o ? { ...o } : {};
  opt.pal = pal;
  const np = pal.length;
  const shapes = Array.isArray(shape) ? shape : [shape];
  opt.dk = pal.map((c) => {
    const q = rgbOf(c);
    return q[0] + q[1] + q[2] < 190 ? mix(c, 'w', 0.38) : mix(c, 'k', 0.42);
  });
  const hs = (opt.hs as ShapeKind) || 'circle';
  function draw(g: G, c: NeonSegCtx, hd: boolean): void {
    const k = hd ? 0 : c.i >> 1;
    const gi = opt.alt ? k : Math.floor(k / ((opt.grp as number) || 2));
    const pi = gi % np;
    const sh = hd ? hs : shapes[gi % shapes.length];
    const t = c.t;
    let sc = ((opt.sz as number) || 0.82) * (hd ? 1.36 : 1);
    let ang = hd ? 0 : ((opt.rot as number) || 0) + (opt.tilt ? (k % 2 ? (opt.tilt as number) : -(opt.tilt as number)) : 0);
    let oy = 0;
    const a0 = g.globalAlpha;
    if (opt.big && !hd && k % (opt.big as number) === 0) sc *= 1.22;
    if (opt.anim === 'spin' && !hd) ang += t * 1.6 * (k % 2 ? 1 : -1) + k;
    else if (opt.anim === 'pulse') sc *= 1 + 0.14 * Math.sin(t * 4 + k * 0.7);
    else if (opt.anim === 'bob' && !hd) oy = Math.sin(t * 3 + k * 0.9) * 0.2;
    g.save();
    g.translate(0, oy);
    g.rotate(ang);
    g.scale(sc, sc);
    bev(g, sh, 1, pal[pi], (opt.dk as string[])[pi]);
    if (opt.anim === 'wave') {
      g.globalAlpha = a0 * (0.5 + 0.5 * Math.sin(t * 3 - k * 0.7)) * 0.55;
      shapeP(g, sh, 0.9);
      g.fillStyle = '#ffffff';
      g.fill();
      g.globalAlpha = a0;
    }
    const mo = opt.mo as string | undefined;
    if (mo && (opt.anim !== 'blink' || Math.sin(t * 5 + k * 1.3) > -0.2) && (!hd || opt.hmo)) {
      (M[mo] || M.dot)(g, (opt.mc as string) || '#ffffff', c);
    }
    g.restore();
  }
  return {
    name,
    prem: 1,
    cat,
    c: pal,
    eyes: eyesOf(opt),
    seg(g, c) {
      if (opt.lk) linkDraw(g, c, opt);
      if (c.i % 2 === 0) draw(g, c, false);
    },
    head(g, c) {
      draw(g, c, true);
      (ACC[(opt.hd as string) || 'none'] || ACC.none)(g, opt, c);
    },
  };
}
function B(name: string, cat: string, shape: ShapeKind | ShapeKind[], pal: string[], o?: LooseObj): NeonPremiumDef {
  return mkBead(name, cat, shape, pal, o);
}

// ─── Column patterns (arc-length continuous) ────────────────────────────────

type PatFn = (a: number, y: number, o: LooseObj, c: NeonSegCtx, r: number) => string;
const PAT: Record<string, PatFn> = {};
PAT.solid = (_a, _y, o) => (o.pal as string[])[0];
PAT.stripes = (a, _y, o) => (o.pal as string[])[pm(Math.floor(a / ((o.p as number) || 0.5)), 2)];
PAT.bands = (a, _y, o) => (o.pal as string[])[pm(Math.floor(a / ((o.p as number) || 0.7)), (o.pal as string[]).length)];
PAT.diag = (a, y, o) => (o.pal as string[])[pm(Math.floor((a + y * ((o.sl as number) || 0.5)) / ((o.p as number) || 0.4)), (o.pal as string[]).length)];
PAT.checker = (a, _y, o, _c, r) => (o.pal as string[])[(Math.floor(a / ((o.p as number) || 0.4)) + r) & 1];
PAT.hound = (a, _y, o, _c, r) => (pm(Math.floor(a / 0.18) + r, 4) < 2 ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.plaid = (a, _y, o, _c, r) => { const v = pm(Math.floor(a / 0.3), 4); const h = r % 4; return v === 0 || h === 0 ? (o.pal as string[])[2] : (v + h) % 2 === 1 ? (o.pal as string[])[0] : (o.pal as string[])[1]; };
PAT.zig = (a, y, o) => (y < (tri(a / ((o.p as number) || 0.5)) * 2 - 1) * 0.8 ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.chev = (a, y, o) => (tri(a / ((o.p as number) || 0.6) + Math.abs(y) * 0.4) < 0.5 ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.wavy = (a, y, o) => ((o.pal as string[])[y < Math.sin(a * ((o.f as number) || 3)) * 0.5 ? 0 : 1]);
PAT.across = (a, y, o) => { const pal = o.pal as string[]; return pal[Math.min(pal.length - 1, Math.floor((y * 0.5 + 0.5) * pal.length))]; };
PAT.flow = (a, _y, o, c) => { const ramp = o.ramp as string[]; return ramp[pm(Math.floor(a * ((o.fs as number) || 1.2) + c.t * ((o.ft as number) || 3)), 24)]; };
PAT.camo = (a, _y, o, _c, r) => { const pal = o.pal as string[]; return pal[Math.floor(hsh(Math.floor(a / 0.28) * 7.3 + r * 13.7) * pal.length) % pal.length]; };
PAT.barcode = (a, _y, o) => (hsh(Math.floor(a / 0.1) * 1.7) > 0.5 ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.zebra = (a, y, o) => (pm(Math.floor(a / 0.4 + Math.sin(a * 1.3) * 0.4 + y * 0.3), 2) ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.tiger = (a, y, o) => { const u = a / 0.6 + Math.abs(y) * 0.5 + hsh(Math.floor(a / 0.6)) * 0.3; return u - Math.floor(u) < 0.35 ? (o.pal as string[])[1] : (o.pal as string[])[0]; };
PAT.matrix = (a, _y, o, c, r) => { const q = Math.floor(a / 0.2); return hsh(q * 13.1 + r * 7.7 + Math.floor(c.t * 7 + q * 3.3)) > 0.62 ? (o.pal as string[])[1] : (o.pal as string[])[0]; };
PAT.brick = (a, _y, o, _c, r) => (hsh(Math.floor((a + r * 0.4) / 0.8) * 3.1 + r) > 0.5 ? (o.pal as string[])[0] : (o.pal as string[])[1]);
PAT.planks = (a, _y, o, _c, r) => { const pal = o.pal as string[]; return pal[(r + (hsh(Math.floor(a / 1.4) + r * 3) > 0.5 ? 1 : 0)) % pal.length]; };
PAT.tiles = (a, _y, o, _c, r) => (o.pal as string[])[(Math.floor(a / 0.6) + r) & 1];

// ─── Overlay patterns (details painted on the tube) ─────────────────────────

function perOv(g: G, c: NeonSegCtx, p: number, ph: number, cb: (g: G, x: number, j: number) => void): void {
  const lo = c.i * c.sp - 0.1;
  const hi = c.i * c.sp + 0.75;
  for (let j = Math.floor((lo - ph) / p); j <= Math.ceil((hi - ph) / p); j++) {
    const a = j * p + ph;
    const x = c.i * c.sp - a;
    if (x > -0.72 && x < 0.12) cb(g, x, j);
  }
}
type OvFn = (g: G, c: NeonSegCtx, o: LooseObj) => void;
const OV: Record<string, OvFn> = {};
OV.dots = (g, c, o) => perOv(g, c, (o.p as number) || 0.55, 0, (g2, x, j) => C(g2, x, j % 2 ? 0.38 : -0.38, 0.17, (o.pal as string[])[1]));
OV.diamonds = (g, c, o) => { const W = 0.92; const p = (o.p as number) || 0.9; perOv(g, c, p, 0, (g2, x) => P(g2, [x - p / 2, 0, x, -W, x + p / 2, 0, x, W], (o.pal as string[])[1], (o.pal as string[])[2], 0.05)); };
OV.scales = (g, c, o) => perOv(g, c, 0.55, 0, (g2, x, j) => { for (let r = -1; r <= 1; r++) { const y = r * 0.65 + (j % 2 ? 0.33 : 0); C(g2, x, y, 0.38, null, (o.pal as string[])[1], 0.06); } });
OV.rosettes = (g, c, o) => perOv(g, c, 0.62, 0, (g2, x, j) => { const y = (hsh(j * 3.1) - 0.5) * 1.3; C(g2, x, y, 0.22, null, (o.pal as string[])[1], 0.1); C(g2, x, y, 0.07, (o.pal as string[])[1]); });
OV.blobs = (g, c, o) => perOv(g, c, 0.45, 0, (g2, x, j) => C(g2, x, (hsh(j * 5.3) - 0.5) * 1.4, 0.1 + 0.14 * hsh(j * 1.9), (o.pal as string[])[1]));
OV.patches = (g, c, o) => perOv(g, c, 0.7, 0, (g2, x, j) => E(g2, x, (hsh(j * 4.7) - 0.5) * 1.0, 0.3, 0.28, hsh(j) * 3, (o.pal as string[])[1], (o.pal as string[])[2], 0.06));
OV.chain = (g, c, o) => perOv(g, c, 0.9, 0, (g2, x, j) => { P(g2, [x - 0.4, 0, x, -0.5, x + 0.4, 0, x, 0.5], (o.pal as string[])[1], (o.pal as string[])[2], 0.05); C(g2, x + 0.45, 0.7, 0.1, (o.pal as string[])[1]); C(g2, x + 0.45, -0.7, 0.1, (o.pal as string[])[1]); void j; });
OV.blotch = (g, c, o) => perOv(g, c, 0.6, 0, (g2, x, j) => { E(g2, x, j % 2 ? 0.4 : -0.4, 0.28, 0.22, 0, (o.pal as string[])[1]); E(g2, x, j % 2 ? 0.4 : -0.4, 0.13, 0.1, 0, (o.pal as string[])[2]); });
OV.bolts = (g, c, o) => perOv(g, c, 1.1, 0, (g2, x) => P(g2, [x + 0.2, -0.9, x - 0.25, 0.05, x, 0.05, x - 0.2, 0.9, x + 0.3, -0.1, x + 0.05, -0.1], (o.pal as string[])[1]));
OV.mosaic = (g, c, o) => perOv(g, c, 0.45, 0, (g2, x, j) => { const up = j % 2 === 0; const pal = o.pal as string[]; P(g2, up ? [x - 0.22, 0.92, x + 0.22, 0.92, x, -0.1] : [x - 0.22, -0.92, x + 0.22, -0.92, x, 0.1], pal[1 + (j % (pal.length - 1))], 'rgba(0,0,0,.25)', 0.03); });
OV.grout = (g, c, o) => { g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(-0.64, -0.32, 0.66, 0.04); g.fillRect(-0.64, 0.28, 0.66, 0.04); perOv(g, c, 0.6, 0, (g2, x) => g2.fillRect(x - 0.025, -0.92, 0.05, 1.84)); void o; };
OV.mortar = (g, c, o) => { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(-0.64, -0.32, 0.66, 0.05); g.fillRect(-0.64, 0.28, 0.66, 0.05); perOv(g, c, 0.8, 0, (g2, x) => { g2.fillRect(x - 0.025, -0.92, 0.05, 0.6); g2.fillRect(x + 0.4 - 0.025, -0.3, 0.05, 0.6); g2.fillRect(x - 0.025, 0.3, 0.05, 0.6); }); void o; };
OV.joints = (g, c, o) => { g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(-0.64, -0.32, 0.66, 0.05); g.fillRect(-0.64, 0.28, 0.66, 0.05); perOv(g, c, 1.4, 0, (g2, x, j) => { const r = pm(j, 3); g2.fillRect(x - 0.02, -0.92 + r * 0.613, 0.05, 0.613); }); void o; };
OV.dna = (g, c, o) => { g.fillStyle = (o.pal as string[])[0]; for (let x = -0.62; x < 0; x += 0.09) { const a = c.i * c.sp - x; const y = Math.sin(a * 2.6 + c.t * 2) * 0.62; C(g, x, y, 0.1, (o.pal as string[])[1]); C(g, x, -y, 0.1, (o.pal as string[])[2]); if (Math.abs(y) < 0.58 && Math.floor(a / 0.09) % 3 === 0) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x - 0.012, -y, 0.025, y * 2); } } };
OV.eqbars = (g, c, o) => perOv(g, c, 0.3, 0, (g2, x, j) => { const h = 0.2 + 0.8 * Math.abs(Math.sin(c.t * 5 + j * 1.3)); g2.fillStyle = h > 0.7 ? (o.pal as string[])[2] : (o.pal as string[])[1]; g2.fillRect(x - 0.1, 0.92 - 1.84 * h, 0.2, 1.84 * h); });
OV.ecg = (g, c, o) => { const p: number[] = []; for (let x = -0.62; x < 0; x += 0.06) { const a = c.i * c.sp - x; const u = pm(a - c.t * 2.2, 2.4); let y = 0; if (u < 0.15) y = -(u / 0.15) * 0.9; else if (u < 0.3) y = -0.9 + ((u - 0.15) / 0.15) * 1.6; else if (u < 0.4) y = 0.7 - ((u - 0.3) / 0.1) * 0.7; p.push(x, y * 0.8); } L(g, p, (o.pal as string[])[1], 0.09); };
OV.coil = (g, c, o) => perOv(g, c, 0.28, 0, (g2, x) => { L(g2, [x - 0.12, -0.92, x + 0.12, 0.92], (o.pal as string[])[1], 0.13); L(g2, [x - 0.12, -0.92, x + 0.12, 0.92], 'rgba(255,255,255,.35)', 0.04); });
OV.starry = (g, c, o) => perOv(g, c, 0.5, 0, (g2, x, j) => { const y = (hsh(j * 2.3) - 0.5) * 1.5; const a0 = g.globalAlpha; g.globalAlpha = a0 * (0.5 + 0.5 * Math.sin(c.t * 3 + j * 2)); STAR(g2, x, y, 0.15 + 0.07 * hsh(j), 0.05, 0, (o.pal as string[])[1]); g.globalAlpha = a0; });
OV.hearts = (g, c, o) => perOv(g, c, 0.6, 0, (g2, x, j) => { g2.save(); g2.translate(x, j % 2 ? 0.4 : -0.4); g2.scale(0.3, 0.3); shapeP(g2, 'heart', 1); g2.fillStyle = (o.pal as string[])[1]; g2.fill(); g2.restore(); });
OV.denim = (g, c, o) => { g.fillStyle = '#f2c14e'; perOv(g, c, 0.22, 0, (g2, x) => { g2.fillRect(x - 0.06, -0.72, 0.12, 0.05); g2.fillRect(x - 0.06, 0.67, 0.12, 0.05); }); void o; };
OV.lace = (g, c, o) => perOv(g, c, 0.34, 0, (g2, x) => { C(g2, x, -0.92, 0.17, (o.pal as string[])[1]); C(g2, x, 0.92, 0.17, (o.pal as string[])[1]); C(g2, x, 0, 0.12, null, (o.pal as string[])[1], 0.05); });
OV.zipper = (g, c, o) => { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-0.64, -0.04, 0.66, 0.08); g.fillStyle = (o.pal as string[])[1]; perOv(g, c, 0.2, 0, (g2, x, j) => g2.fillRect(x - 0.07, j % 2 ? 0 : -0.3, 0.14, 0.3)); };
OV.cross = (g, c, o) => perOv(g, c, 1.0, 0, (g2, x) => { RR(g2, x, 0, 0.2, 0.7, 0.04, (o.pal as string[])[1]); RR(g2, x, 0, 0.7, 0.2, 0.04, (o.pal as string[])[1]); });
OV.ticks = (g, c, o) => { g.fillStyle = '#222222'; perOv(g, c, 0.1, 0, (g2, x, j) => g2.fillRect(x - 0.012, -0.92, 0.025, pm(j, 10) === 0 ? 0.55 : pm(j, 5) === 0 ? 0.38 : 0.22)); void o; };
OV.gift = (g, c, o) => { g.fillStyle = (o.pal as string[])[1]; g.fillRect(-0.64, -0.2, 0.66, 0.4); perOv(g, c, 2.2, 0, (g2, x) => { P(g2, [x, 0, x - 0.5, 0.6, x - 0.5, -0.6], (o.pal as string[])[1], 'rgba(0,0,0,.3)', 0.04); P(g2, [x, 0, x + 0.5, 0.6, x + 0.5, -0.6], (o.pal as string[])[1], 'rgba(0,0,0,.3)', 0.04); C(g2, x, 0, 0.14, (o.pal as string[])[2]); }); };
OV.quilt = (g, c, o) => { g.fillStyle = 'rgba(255,255,255,.6)'; perOv(g, c, 0.4, 0, (g2, x) => { for (let y = -0.8; y <= 0.8; y += 0.18) g2.fillRect(x - 0.01, y, 0.025, 0.08); }); for (let y = -0.46; y <= 0.5; y += 0.46) for (let x = -0.62; x < 0; x += 0.2) g.fillRect(x, y, 0.1, 0.025); void o; };
OV.knit = (g, c, o) => { g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 0.06; g.beginPath(); perOv(g, c, 0.26, 0, (g2, x) => { for (let y = -0.7; y <= 0.8; y += 0.45) { g2.moveTo(x - 0.1, y - 0.14); g2.lineTo(x, y + 0.12); g2.lineTo(x + 0.1, y - 0.14); } }); g.stroke(); void o; };
OV.stitches = (g, c, o) => { g.fillStyle = ((o.pal as string[])[2]) || '#ffffff'; perOv(g, c, 0.5, 0, (g2, x) => g2.fillRect(x - 0.01, -0.92, 0.025, 1.84)); };
OV.rope = (g, c, o) => perOv(g, c, 0.5, 0, (g2, x, j) => { E(g2, x, (j % 2 ? 0.3 : -0.3), 0.14, 0.5, (j % 2 ? 0.5 : -0.5), (o.pal as string[])[1], (o.pal as string[])[2], 0.04); });

// ─── mkTube: patterned tube body shared by mkPat/mkCrit ─────────────────────

function mkTube(_name: string, _cat: string, pal: string[], o: LooseObj): { tube: (g: G, c: NeonSegCtx) => void; W: number } {
  const opt = o;
  opt.pal = pal;
  const W = (opt.w as number) || 0.92;
  const rows = (opt.rows as number) || 1;
  const fn = opt.pat ? PAT[opt.pat as string] : undefined;
  const ov = opt.ov ? OV[opt.ov as string] : undefined;
  if (opt.pat === 'flow' && !opt.ramp) {
    opt.ramp = rampOf(pal, 24, true);
  }
  function tube(g: G, c: NeonSegCtx): void {
    let x: number;
    let r: number;
    const x0 = -0.64;
    const step = 0.13;
    const rh = (2 * W) / rows;
    for (x = x0; x < 0.0; x += step) {
      const a = c.i * c.sp - (x + step / 2);
      for (r = 0; r < rows; r++) {
        const col = fn
          ? fn(a, rows > 1 ? ((r + 0.5) / rows) * 2 - 1 : 0, opt, c, r)
          : (opt.pal as string[])[0];
        g.fillStyle = col;
        g.fillRect(x, -W + r * rh, step + 0.025, rh + 0.02);
      }
    }
    if (ov) ov(g, c, opt);
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.fillRect(x0, -W, 0.66, W * 0.5);
    g.fillStyle = 'rgba(0,0,0,.26)';
    g.fillRect(x0, W * 0.42, 0.66, W * 0.58);
    g.fillStyle = 'rgba(0,0,0,.4)';
    g.fillRect(x0, -W - 0.03, 0.66, 0.06);
    g.fillRect(x0, W - 0.03, 0.66, 0.06);
  }
  return { tube, W };
}

function mkPat(name: string, cat: string, pal: string[], o: LooseObj): NeonPremiumDef {
  const T = mkTube(name, cat, pal, o);
  const hd = (o.hd as string) || 'none';
  const hp = (o.hp as string[]) || pal;
  return {
    name,
    prem: 1,
    cat,
    c: pal,
    eyes: eyesOf(o),
    seg(g, c) { T.tube(g, c); },
    head(g, c) {
      const a = hp[0];
      const d = mix(a, 'k', 0.42);
      shapeP(g, (o.hs as ShapeKind) || 'circle', 1.12);
      g.fillStyle = d;
      g.fill();
      shapeP(g, (o.hs as ShapeKind) || 'circle', 1.0);
      g.fillStyle = a;
      g.fill();
      if (hp[1]) {
        const a0 = g.globalAlpha;
        shapeP(g, (o.hs as ShapeKind) || 'circle', 0.55);
        g.fillStyle = hp[1];
        g.globalAlpha = a0 * 0.4;
        g.fill();
        g.globalAlpha = a0;
      }
      g.save();
      g.translate(-0.1, -0.15);
      shapeP(g, 'circle', 0.5);
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.fill();
      g.restore();
      (ACC[hd] || ACC.none)(g, o, c);
    },
  };
}
function Tp(name: string, cat: string, pal: string[], o: LooseObj): NeonPremiumDef {
  return mkPat(name, cat, pal, o);
}

// ─── Limb attachments for creatures ─────────────────────────────────────────

type LimbFn = (g: G, c: NeonSegCtx, o: LooseObj, s: number) => void;
const AP: Record<string, LimbFn> = {};
function limbCol(o: LooseObj, k: number): string {
  return (o.lp as string[])[k % (o.lp as string[]).length];
}
AP.wings = (g, c, o, s) => { if (c.i % 3) return; const sw = Math.sin(c.t * 6 - c.i * 0.35) * 0.45; g.save(); g.translate(-0.3, s * 0.8); g.rotate(s * (0.3 + sw)); E(g, 0, s * 0.8, 0.4, 1.05, 0, limbCol(o, 0)); E(g, 0, s * 0.8, 0.2, 0.8, 0, limbCol(o, 1)); g.restore(); };
AP.bat = (g, c, o, s) => { if (c.i % 3) return; const sw = Math.sin(c.t * 5 - c.i * 0.3) * 0.35; g.save(); g.translate(-0.3, s * 0.8); g.rotate(s * sw); P(g, [0, 0, 0.7, s * 0.9, 0.25, s * 1.35, -0.1, s * 1.1, -0.45, s * 1.5, -0.5, s * 0.6], limbCol(o, 0), limbCol(o, 1), 0.05); g.restore(); };
AP.fairy = (g, c, o, s) => { if (c.i % 2) return; const sw = Math.sin(c.t * 9 - c.i * 0.5) * 0.3; const a0 = g.globalAlpha; g.globalAlpha = a0 * 0.75; g.save(); g.translate(-0.3, s * 0.8); g.rotate(s * (0.5 + sw)); E(g, 0, s * 0.55, 0.3, 0.62, 0, limbCol(o, 0), limbCol(o, 1), 0.04); g.restore(); g.globalAlpha = a0; };
AP.feather = (g, c, o, s) => { if (c.i % 2) return; const sw = Math.sin(c.t * 4 - c.i * 0.4) * 0.25; g.save(); g.translate(-0.3, s * 0.85); for (let k = -1; k <= 1; k++) { g.save(); g.rotate(s * (0.3 + sw) + k * 0.35 * s); L(g, [0, 0, 0, s * 1.5], limbCol(o, k + 1), 0.16); g.restore(); } g.restore(); };
AP.rotor = (g, c, o, s) => { if (c.i % 4 || s < 0) return; g.save(); g.translate(-0.3, 0); g.rotate(c.t * 14 + c.i); L(g, [-1.9, 0, 1.9, 0], limbCol(o, 0), 0.12); g.restore(); C(g, -0.3, 0, 0.18, limbCol(o, 1)); };
AP.fins = (g, c, o, s) => { if (c.i % 2) return; const sw = Math.sin(c.t * 5 - c.i * 0.4) * 0.35; P(g, [-0.55, s * 0.85, 0.05, s * 0.85, -0.35 + sw, s * 1.7], limbCol(o, 0), limbCol(o, 1), 0.04); };
AP.spikes = (g, c, o, s) => { if (c.i % 2) return; P(g, [-0.55, s * 0.85, 0.05, s * 0.85, -0.25, s * 1.55], limbCol(o, 0)); };
AP.oars = (g, c, o, s) => { if (c.i % 3) return; const sw = Math.sin((c.odo / c.r) * 0.9 + c.i * 0.6) * 0.7; g.save(); g.translate(-0.3, s * 0.8); L(g, [0, 0, sw, s * 1.3, sw * 1.4, s * 2.1], limbCol(o, 0), 0.1); E(g, sw * 1.5, s * 2.2, 0.38, 0.2, s * 0.4, limbCol(o, 1)); g.restore(); };
AP.legs = (g, c, o, s) => { if (c.i % 2) return; const sw = Math.sin((c.odo / c.r) * 1.1 + c.i * 0.9 + (s > 0 ? 0 : PI)) * 0.5; L(g, [-0.3, s * 0.8, -0.3 + sw * 0.4, s * 1.4, -0.15 + sw, s * 2.0], limbCol(o, 0), 0.11); C(g, -0.15 + sw, s * 2.0, 0.08, limbCol(o, 1)); };
AP.tentacle = (g, c, o, s) => { if (c.i % 2) return; const w = Math.sin(c.t * 4 - c.i * 0.5); g.beginPath(); g.moveTo(-0.3, s * 0.8); g.quadraticCurveTo(-0.3 - w * 0.6, s * 1.5, -0.3 + w * 0.4, s * 2.2); g.lineWidth = 0.16; g.lineCap = 'round'; g.strokeStyle = limbCol(o, 0); g.stroke(); C(g, -0.3 + w * 0.4, s * 2.2, 0.1, limbCol(o, 1)); };
AP.petals = (g, c, o, s) => { if (c.i % 2) return; E(g, -0.3, s * 1.2, 0.3, 0.5, s * 0.2 * Math.sin(c.t * 2 + c.i), limbCol(o, (c.i >> 1))); };
AP.thorns = (g, c, o, s) => { if (c.i % 2) return; P(g, [-0.55, s * 0.8, -0.05, s * 0.8, -0.1, s * 1.45], limbCol(o, 0)); };
AP.icicles = (g, c, o, s) => { if (c.i % 2) return; const l = 1.2 + 0.6 * Math.sin(c.i * 1.7); P(g, [-0.5, s * 0.85, -0.1, s * 0.85, -0.3, s * (0.85 + l)], limbCol(o, 0), limbCol(o, 1), 0.03); };
AP.branches = (g, c, o, s) => { if (c.i % 3) return; L(g, [-0.3, s * 0.85, -0.1, s * 1.4, 0.25, s * 1.9], limbCol(o, 0), 0.12); L(g, [-0.1, s * 1.4, -0.5, s * 1.8], limbCol(o, 0), 0.09); C(g, 0.25, s * 1.9, 0.13, limbCol(o, 1)); };
AP.flaps = (g, c, o, s) => { const o2 = Math.max(0, Math.sin(c.t * 3)); g.save(); g.translate(-0.3, s * 0.6); g.rotate(s * o2 * 0.4); RR(g, 0, s * 0.35, 0.9, 0.7, 0.2, limbCol(o, 0)); g.restore(); };
AP.ribbons = (g, c, o, s) => { if (c.i % 2) return; const w = Math.sin(c.t * 5 - c.i * 0.4); L(g, [-0.3, s * 0.9, -1.0, s * (1.2 + w * 0.2), -1.8, s * (1.0 + w * 0.3)], limbCol(o, c.i >> 1), 0.13); };

function mkCrit(name: string, cat: string, pal: string[], limb: string, o: LooseObj): NeonPremiumDef {
  const opt = o;
  opt.lp = opt.lp || [pal[1], pal[0]];
  const T = mkTube(name, cat, pal, opt);
  const ap = AP[limb] || AP.spikes;
  const hd = (opt.hd as string) || 'none';
  const hp = (opt.hp as string[]) || pal;
  return {
    name,
    prem: 1,
    cat,
    c: pal,
    eyes: eyesOf(opt),
    seg(g, c) {
      ap(g, c, opt, 1);
      ap(g, c, opt, -1);
      T.tube(g, c);
    },
    head(g, c) {
      const a = hp[0];
      const d = mix(a, 'k', 0.42);
      shapeP(g, (opt.hs as ShapeKind) || 'circle', 1.14);
      g.fillStyle = d;
      g.fill();
      shapeP(g, (opt.hs as ShapeKind) || 'circle', 1.02);
      g.fillStyle = a;
      g.fill();
      g.save();
      g.translate(-0.1, -0.15);
      shapeP(g, 'circle', 0.5);
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.fill();
      g.restore();
      (ACC[hd] || ACC.none)(g, opt, c);
    },
  };
}
function Kr(name: string, cat: string, pal: string[], limb: string, o: LooseObj): NeonPremiumDef {
  return mkCrit(name, cat, pal, limb, o);
}

// ============================================================================
// THE SKIN CATALOG — 60 PREM_DEFS (vehicles + beads) + 160 PREM2 (themed).
// Transcribed 1:1 from the Neon Serpents reference file.
// ============================================================================

const SLAB: { slab: 1 } = { slab: 1 };

const PREM_DEFS: NeonPremiumDef[] = [
  car('F1 Racer', ['#d72828', '#f2f2f2'], { w: 0.42, gn: 6, body: '#d72828', accent: '#ffd23a', deco: 'f1', headFn: f1Head, wh: [[1, 0.5, 0.5, 0.88], [4, 0.5, 0.5, 0.88]] }),
  car('Police Van', ['#f2f4f8', '#1c4fd8'], { w: 0.88, cab: [2, 3], body: '#f2f4f8', roof: '#e4e8ee', glass: '#1a2a40', deco: 'police' }),
  car('Cargo Truck', ['#2a6fd6', '#f1f3f5'], { w: 0.85, gn: 8, cab: [1], slab: (r) => (r < 2 ? '#2a6fd6' : '#f1f3f5'), roof: '#245cb0', accent: '#2a6fd6', deco: 'truck', wh: [[1, 0.4, 0.34, 0.98], [4, 0.4, 0.34, 0.98], [6, 0.4, 0.34, 0.98]] }),
  car('Ambulance', ['#fafafa', '#e3262d'], { w: 0.88, cab: [2, 3], body: '#fafafa', roof: '#eceff3', glass: '#1a2a40', deco: 'ambulance' }),
  car('Fire Truck', ['#d6262d', '#ffd23a'], { w: 0.88, gn: 7, cab: [1], body: '#d6262d', roof: '#b81e24', deco: 'fire', wh: [[1, 0.4, 0.34, 1.0], [5, 0.4, 0.34, 1.0]] }),
  car('Taxi', ['#ffc61a', '#15151a'], { w: 0.85, cab: [2, 3], body: '#ffc61a', roof: '#ffd84a', deco: 'taxi' }),
  car('School Bus', ['#ffbf00', '#222222'], { w: 0.9, gn: 8, cab: [], body: '#ffbf00', glass: '#2a3a4a', deco: 'bus', wh: [[1, 0.42, 0.34, 1.02], [6, 0.42, 0.34, 1.02]] }),
  car('Army Tank', ['#56683a', '#2f3a22'], { w: 0.62, wy: 0.93, gn: 6, cab: [], tracks: true, body: '#56683a', deco: 'tank', headFn: tankHead }),
  car('Steam Train', ['#b03a2e', '#26262c'], { w: 0.85, gn: 7, cab: [], slab: (_r, gi) => ['#b03a2e', '#2e6db0', '#2e9b5a', '#2a2a2f'][gi % 4], wc: '#b52b2b', deco: 'train', headFn: trainHead, wh: [[1, 0.4, 0.34, 0.98], [5, 0.4, 0.34, 0.98]] }),
  car('Monster Truck', ['#2f80ed', '#ffb02a'], { w: 0.72, gn: 6, cab: [2], body: '#2f80ed', roof: '#2672d6', deco: 'monster', wh: [[1, 0.72, 0.62, 1.05], [4, 0.72, 0.62, 1.05]] }),
  car('Rally Car', ['#2a5bd7', '#ffd23a'], { w: 0.82, cab: [2, 3], body: '#2a5bd7', roof: '#244fba', accent: '#ffd23a', deco: 'rally' }),
  car('Garbage Truck', ['#2fae5a', '#1f7a3e'], { w: 0.9, gn: 7, cab: [1], slab: (r) => (r < 3 ? '#2fae5a' : '#1f7a3e'), roof: '#278f4a', deco: 'garbage', wh: [[1, 0.4, 0.34, 1.02], [4, 0.4, 0.34, 1.02], [6, 0.4, 0.34, 1.02]] }),
  car('Bulldozer', ['#f5c400', '#caa100'], { w: 0.7, wy: 0.98, gn: 6, cab: [3], tracks: true, body: '#f5c400', roof: '#d9ab00', deco: 'dozer' }),
  car('Ice-Cream Van', ['#ff9ec7', '#ffffff'], { w: 0.85, cab: [2, 3], body: '#ff9ec7', roof: '#fff0f6', deco: 'icecream' }),
  car('Pickup Truck', ['#e8590c', '#26262c'], { w: 0.8, gn: 6, cab: [1], body: '#e8590c', roof: '#cc4c08', deco: 'pickup' }),
  car('Hot Rod', ['#17171c', '#ff7a18'], { w: 0.8, cab: [3], body: '#17171c', roof: '#101014', accent: '#ff7a18', deco: 'hotrod' }),
  car('Tractor', ['#2fa84a', '#ffd23a'], { w: 0.6, gn: 6, cab: [3, 4], body: '#2fa84a', roof: '#ffd23a', deco: 'tractor', wh: [[1, 0.35, 0.3, 0.78], [4, 0.8, 0.62, 1.08]] }),
  car('Cement Mixer', ['#f28c1d', '#f2c200'], { w: 0.88, gn: 7, cab: [1], slab: (r) => (r < 2 ? '#f2c200' : '#f28c1d'), roof: '#d9ab00', deco: 'mixer', wh: [[1, 0.4, 0.34, 1.02], [4, 0.4, 0.34, 1.02], [6, 0.4, 0.34, 1.02]] }),
  bead('Coin Chain', 'Treasure', ['#ffc933', '#9c6a00'], 'coin'),
  bead('Gem Chain', 'Treasure', ['#ff3b5c', '#3bb0ff', '#34d17a'], 'gem'),
  bead('Pearl Strand', 'Treasure', ['#f6eef3', '#d8c8d4'], 'pearl'),
  bead('Gold Bars', 'Treasure', ['#f2b51d', '#a8740c'], 'bar'),
  bead('Silver Chain', 'Treasure', ['#cfd5e0', '#7d8594'], 'link', SLAB),
  bead('Casino Chips', 'Treasure', ['#d6262f', '#2b59d6', '#1f9d55'], 'chip'),
  bead('Dice Roll', 'Treasure', ['#f7f7f2', '#1a1a22'], 'dice'),
  bead('Diamond Strand', 'Treasure', ['#e6f6ff', '#7fb8e0'], 'diamond'),
  bead('Burger Stack', 'Food', ['#e0a458', '#6b3a1e', '#6cc24a'], 'burger'),
  bead('Donut Chain', 'Food', ['#ff7eb6', '#e0a35a'], 'donut'),
  bead('Sushi Roll', 'Food', ['#f7f5ec', '#16201b', '#ff7f5e'], 'sushi'),
  bead('Pancake Stack', 'Food', ['#e7b560', '#a96a28'], 'pancake'),
  bead('Corn Cob', 'Food', ['#ffd93a', '#c99a00'], 'corn'),
  bead('Sausage Links', 'Food', ['#c24b2c', '#7a2a14'], 'sausage'),
  bead('Watermelon', 'Food', ['#ff4a5a', '#52b04a'], 'melon'),
  bead('Macarons', 'Food', ['#ff9ec4', '#9fe0c0', '#b9a6ff'], 'macaron'),
  bead('Candy Cane', 'Food', ['#e0243a', '#fdfdfd'], 'cane'),
  bead('Cookie Chain', 'Food', ['#c98d4b', '#4a2a16'], 'cookie'),
  bead('Gear Chain', 'Tech', ['#aeb6c4', '#c9a24a'], 'gear'),
  bead('Circuit Board', 'Tech', ['#0f6a3a', '#d9a441'], 'pcb', SLAB),
  bead('Server Rack', 'Tech', ['#232833', '#37ff7a'], 'server', SLAB),
  bead('Film Strip', 'Tech', ['#101014', '#6aa6ff', '#ffb76a'], 'film', SLAB),
  bead('Piano Keys', 'Tech', ['#f7f7f4', '#14141a'], 'piano', SLAB),
  bead('Battery Pack', 'Tech', ['#35d46b', '#ffd23a'], 'battery', SLAB),
  bead('Toy Blocks', 'Tech', ['#e63946', '#ffd23a', '#2a7de1'], 'blocks', SLAB),
  bead('Disco Balls', 'Tech', ['#c9ccd6', '#ff4fd8'], 'disco'),
  bead('Centipede', 'Nature', ['#b5562a', '#5e2a14'], 'centi', { eyes: { x: 0.34, y: 0.46, r: 0.3, st: 'std' } }),
  bead('Caterpillar', 'Nature', ['#6fd04a', '#ff7a3a'], 'cater'),
  bead('Dino Plates', 'Nature', ['#58b04e', '#e8782a'], 'dino'),
  bead('Bamboo', 'Nature', ['#7bc043', '#4d8a2a'], 'bamboo', SLAB),
  bead('Wood Log', 'Nature', ['#8a5a2b', '#d6a766'], 'log', SLAB),
  bead('Flower Chain', 'Nature', ['#ff7aa8', '#ffe14a', '#b78cff'], 'flower'),
  bead('Fish Bones', 'Nature', ['#124a5a', '#e9f3f2'], 'fish', { slab: 1, eyes: { x: 0.3, y: 0.42, r: 0.26, st: 'socket' } }),
  bead('Ladybugs', 'Nature', ['#e8262d', '#15151a'], 'lady'),
  bead('Cactus', 'Nature', ['#3f9a4a', '#ff5fa0'], 'cactus'),
  bead('Honeycomb', 'Nature', ['#f2b01e', '#a86a0a'], 'honey'),
  bead('UFO Chain', 'Fantasy', ['#aeb6c7', '#6ff0e0'], 'ufo', { eyes: { x: 0.3, y: 0.46, r: 0.3, st: 'alien' } }),
  bead('Planets', 'Fantasy', ['#2f7fd6', '#d6532f', '#e5c88a'], 'planet'),
  bead('Ice Crystals', 'Fantasy', ['#bfe8ff', '#6fb7e8'], 'ice'),
  bead('Lava Rocks', 'Fantasy', ['#2b2326', '#ff6a1a'], 'lava', { eyes: { x: 0.3, y: 0.46, r: 0.3, st: 'glow', col: '#ffb02a' } }),
  bead('Spine Bones', 'Fantasy', ['#efe6d2', '#cbbf9f'], 'bone', { eyes: { x: 0.3, y: 0.42, r: 0.3, st: 'socket' } }),
  bead('Star Chain', 'Fantasy', ['#ffd23a', '#c98a00'], 'star'),
];

const PREM2: NeonPremiumDef[] = [
  // Jewels (20)
  B('Ruby Hearts', 'Jewels', 'heart', ['#d9143a', '#ff6b87'], { mo: 'shine', mc: '#ffe0e6', anim: 'wave', hd: 'crown' }),
  B('Sapphire Facets', 'Jewels', 'square', ['#1c4fd8', '#5b8cff'], { mo: 'facet', mc: '#cfe0ff', rot: 0.785, hd: 'halo' }),
  B('Emerald Cut', 'Jewels', 'oct', ['#0f9d58', '#53d99a'], { mo: 'target', mc: '#c6ffe3', hd: 'none' }),
  B('Amethyst Drops', 'Jewels', 'drop', ['#8a3ffc', '#c49bff'], { mo: 'spark', mc: '#ffffff', rot: PI, hd: 'tiara' }),
  B('Topaz Kites', 'Jewels', 'diamond', ['#ff9d1a', '#ffd27a'], { mo: 'dot', mc: '#fff2cc', tilt: 0.4, hd: 'antenna', hc: '#ff9d1a' }),
  B('Opal Orbs', 'Jewels', 'circle', ['#e9f1ff', '#ffd6f5', '#c6f5ff', '#fff1c9'], { mo: 'swirl', mc: 'rgba(120,100,200,.6)', grp: 1, anim: 'wave', hd: 'bow', hc: '#ffb3e6' }),
  B('Garnet Clovers', 'Jewels', 'clover', ['#8f1b2c', '#d94a5c'], { mo: 'dot', mc: '#ffd0d6', anim: 'spin', hd: 'leaves', hc: '#2fa84a' }),
  B('Jade Rings', 'Jewels', 'ring', ['#2fbf8a', '#0e7a58'], { lk: 'rod', lc: '#0e7a58', hd: 'none' }),
  B('Aqua Lenses', 'Jewels', 'lens', ['#19c7d9', '#8af0f7'], { mo: 'dot', mc: '#06444c', hd: 'none' }),
  B('Onyx Shields', 'Jewels', 'shield', ['#2b2b33', '#6a6a7a'], { mo: 'plus', mc: '#c8c8d6', hd: 'spikes', hc: '#8a8a99' }),
  B('Rose Quartz', 'Jewels', 'pent', ['#ffb5c8', '#ffdbe5'], { mo: 'star', mc: '#ffffff', anim: 'pulse', hd: 'mohawk', hc: '#ff7aa8' }),
  B('Citrine Suns', 'Jewels', 'burst', ['#ffd21a', '#ffb000'], { mo: 'sun', mc: '#a56a00', anim: 'spin', hd: 'flame' }),
  B('Moonstones', 'Jewels', 'crescent', ['#cfd8ff', '#9fb0ff'], { tilt: 0.5, anim: 'bob', hd: 'wizard', hc: '#4a5ad0' }),
  B('Peridot Leaves', 'Jewels', 'leaf', ['#a8d82a', '#6fa012'], { mo: 'vein', mc: '#f1ffc0', hd: 'sprout' }),
  B('Tanzanite Stars', 'Jewels', 'star8', ['#4b3fe0', '#9a8cff'], { mo: 'dot', mc: '#ffffff', anim: 'spin', hd: 'crown' }),
  B('Obsidian Bolts', 'Jewels', 'bolt', ['#262633', '#4a4a66'], { mo: 'dot', mc: '#9a6bff', anim: 'blink', hd: 'horns', hc: '#4a3a6a' }),
  B('Coral Crosses', 'Jewels', 'cross', ['#ff6f61', '#ffb3a8'], { mo: 'dot', mc: '#ffffff', lk: 'dash', lc: '#ff6f61', hd: 'none' }),
  B('Turquoise Clouds', 'Jewels', 'cloud', ['#2bd1c0', '#8ff0e4'], { mo: 'dots3', mc: '#ffffff', anim: 'bob', hd: 'none' }),
  B('Amber Capsules', 'Jewels', 'pill', ['#e58a00', '#ffc24a'], { mo: 'stripe', mc: '#7a4a00', tilt: 0.3, hd: 'visor', hc: '#7a4a00' }),
  B('Crystal Chevrons', 'Jewels', 'chevron', ['#bfe6ff', '#7fb4ff'], { lk: 'wire', lc: '#7fb4ff', anim: 'wave', hd: 'halo' }),
  // Sweets (16)
  B('Jelly Beans', 'Sweets', 'pill', ['#ff4f81', '#ffd23a', '#4fd86b', '#4fa3ff'], { grp: 1, tilt: 0.5, mo: 'shine', mc: 'rgba(255,255,255,.8)', hd: 'none' }),
  B('Gummy Drops', 'Sweets', 'drop', ['#ff3d5a', '#ff9a2e', '#a6e22e', '#3dc0ff'], { grp: 1, rot: PI, mo: 'shine', mc: 'rgba(255,255,255,.8)', hd: 'sprout' }),
  B('Marshmallows', 'Sweets', 'square', ['#fff4f8', '#ffd6e6'], { tilt: 0.25, mo: 'smile', mc: '#d89ab0', ey: 'std', hd: 'none' }),
  B('Candy Corn', 'Sweets', 'tri', ['#ffd23a', '#ff8a1a', '#ffffff'], { grp: 1, hd: 'cone', hc: '#ff8a1a' }),
  B('Swirl Pops', 'Sweets', 'circle', ['#ff4fa0', '#8a4fff'], { mo: 'spiral', mc: '#ffffff', anim: 'spin', lk: 'rod', lc: '#f3ece0', hd: 'bow' }),
  B('Mint Drops', 'Sweets', 'star5', ['#7ff0d0', '#bfffe9'], { mo: 'dot', mc: '#2bb89a', hd: 'none' }),
  B('Chocolate Bars', 'Sweets', 'square', ['#5a3320', '#7a4a2c'], { mo: 'grid', mc: 'rgba(0,0,0,.35)', hd: 'none' }),
  B('Berry Bubbles', 'Sweets', 'circle', ['#8a1fa8', '#c850e8'], { mo: 'dots3', mc: '#f1c8ff', anim: 'pulse', hd: 'leaves', hc: '#3fa04a' }),
  B('Taffy Twists', 'Sweets', 'pill', ['#ff7ab0', '#ffffff'], { mo: 'dstripe', mc: '#ff7ab0', alt: 1, hd: 'bow', hc: '#ff7ab0' }),
  B('Rock Candy', 'Sweets', 'pent', ['#a0e8ff', '#e8fbff'], { mo: 'facet', mc: '#5ab8e0', lk: 'rod', lc: '#d9c28a', hd: 'none' }),
  B('Ice Pops', 'Sweets', 'pill', ['#2f9aff', '#ff8a2f'], { grp: 2, mo: 'stripe', mc: 'rgba(255,255,255,.55)', hd: 'none' }),
  B('Caramel Cubes', 'Sweets', 'square', ['#d98a2a', '#f2b25a'], { tilt: 0.3, mo: 'dot', mc: '#fff1cc', hd: 'none' }),
  B('Cotton Clouds', 'Sweets', 'cloud', ['#ffb3dd', '#b3e5ff'], { alt: 1, anim: 'bob', hd: 'none' }),
  B('Mint Wheels', 'Sweets', 'circle', ['#ffffff', '#1fa85a'], { mo: 'pinwheel', alt: 1, hd: 'none' }),
  B('Licorice Knots', 'Sweets', 'ring', ['#1c1c22', '#c0142c'], { alt: 1, lk: 'dash', lc: '#1c1c22', hd: 'none' }),
  B('Bubble Gum', 'Sweets', 'circle', ['#ff6fc8', '#ff9ee0'], { mo: 'spark', mc: '#ffffff', anim: 'pulse', hd: 'none' }),
  // Space (16)
  B('Comet Heads', 'Space', 'drop', ['#bfe8ff', '#5fa8ff'], { rot: PI, anim: 'bob', mo: 'dot', mc: '#ffffff', hd: 'flame' }),
  B('Nebula Clouds', 'Space', 'cloud', ['#7b3fe4', '#e44fd0', '#3f7be4'], { grp: 1, anim: 'wave', hd: 'none' }),
  B('Meteor Rocks', 'Space', 'pent', ['#6b5a4a', '#9a8470'], { mo: 'craters', mc: '#2a2018', tilt: 0.3, hd: 'none' }),
  B('Event Horizon', 'Space', 'ring', ['#12082a', '#6a2fd0'], { anim: 'spin', lk: 'wire', lc: '#6a2fd0', hd: 'halo' }),
  B('Solar Flares', 'Space', 'burst', ['#ffb300', '#ff6a00'], { mo: 'dot', mc: '#fff4c0', anim: 'spin', hd: 'flame' }),
  B('Moon Phases', 'Space', 'circle', ['#f1ecd0', '#c8c19a'], { mo: 'craters', mc: '#8a845a', hd: 'none' }),
  B('Satellite Pods', 'Space', 'square', ['#c9d2e0', '#3a6fd8'], { mo: 'plus', mc: '#1c3a80', lk: 'rod', lc: '#3a6fd8', hd: 'antenna', hc: '#c9d2e0' }),
  B('Rocket Fins', 'Space', 'chevron', ['#e8e8ee', '#e63946'], { lk: 'rod', lc: '#e63946', alt: 1, hd: 'cone', hc: '#e63946' }),
  B('Alien Pods', 'Space', 'lens', ['#6cff6c', '#1f9d3a'], { mo: 'dot', mc: '#06330f', anim: 'pulse', hd: 'antenna', hc: '#6cff6c', ey: 'alien' }),
  B('Aurora Orbs', 'Space', 'circle', ['#35f0a0', '#35a0f0', '#a035f0'], { grp: 1, anim: 'wave', hd: 'halo' }),
  B('Galaxy Swirls', 'Space', 'circle', ['#1a1040', '#6a3fd0'], { mo: 'spiral', mc: '#ffffff', anim: 'spin', hd: 'none' }),
  B('Stardust', 'Space', 'star4', ['#cfe8ff', '#9fc4ff'], { anim: 'pulse', mo: 'dot', mc: '#ffffff', hd: 'none' }),
  B('Supernova', 'Space', 'burst', ['#ff4a4a', '#ffd23a'], { grp: 1, anim: 'pulse', mo: 'ring', mc: '#ffffff', hd: 'spikes', hc: '#ffd23a' }),
  B('Pulsar Beacons', 'Space', 'cross', ['#6fe3ff', '#2b8cff'], { mo: 'pulse', mc: '#ffffff', anim: 'spin', hd: 'none' }),
  B('Dark Matter', 'Space', 'hex', ['#0e0e1a', '#2b2b50'], { mo: 'dots6', mc: '#7a7aff', anim: 'blink', hd: 'none' }),
  B('Lunar Rovers', 'Space', 'oct', ['#cfd2d8', '#8a8f9a'], { mo: 'hole', lk: 'rod', lc: '#555555', hd: 'visor', hc: '#2a3a5a' }),
  // Sea (16)
  B('Scallop Shells', 'Sea', 'star8', ['#ffd9c7', '#ff9a8a'], { mo: 'facet', mc: '#c06a5a', hd: 'none' }),
  B('Jellyfish Bells', 'Sea', 'circle', ['#ff8ad8', '#c9a3ff'], { mo: 'dots6', mc: '#ffffff', anim: 'bob', hd: 'none' }),
  B('Starfish', 'Sea', 'star5', ['#ff7a3a', '#ffb27a'], { mo: 'dots3', mc: '#fff1d6', tilt: 0.5, hd: 'none' }),
  B('Sea Urchins', 'Sea', 'burst', ['#3a1f5e', '#8a5ad0'], { mo: 'dot', mc: '#b78cff', hd: 'spikes', hc: '#8a5ad0' }),
  B('Bubble Strand', 'Sea', 'circle', ['#aee8ff', '#e6f9ff'], { mo: 'shine', mc: '#ffffff', anim: 'bob', lk: 'wire', lc: '#aee8ff', hd: 'none' }),
  B('Coral Branches', 'Sea', 'cross', ['#ff6b81', '#ffa3b1'], { tilt: 0.35, lk: 'spine', lc: '#ff6b81', hd: 'none' }),
  B('Kelp Blades', 'Sea', 'leaf', ['#2f8f4a', '#1f6a35'], { mo: 'vein', mc: '#9fe0a8', anim: 'bob', hd: 'none' }),
  B('Pufferfish', 'Sea', 'circle', ['#e8d27a', '#b8a24a'], { mo: 'dots6', mc: '#7a6a20', anim: 'pulse', hd: 'spikes', hc: '#b8a24a' }),
  B('Angelfish', 'Sea', 'diamond', ['#ffd23a', '#1f6fd8'], { mo: 'stripe', mc: '#1f6fd8', grp: 1, hd: 'none' }),
  B('Anchor Chain', 'Sea', 'ring', ['#6a7a8a', '#3a4a5a'], { lk: 'chain', lc: '#8a9aaa', hd: 'none' }),
  B('Water Drops', 'Sea', 'drop', ['#3fa9ff', '#8fd3ff'], { rot: PI, anim: 'bob', mo: 'shine', mc: '#ffffff', hd: 'none' }),
  B('Barnacles', 'Sea', 'circle', ['#b8b0a0', '#8a8274'], { mo: 'dots6', mc: '#5a5446', hd: 'none' }),
  B('Whale Spouts', 'Sea', 'cloud', ['#5fb4e8', '#ffffff'], { alt: 1, anim: 'bob', hd: 'none' }),
  B('Wave Crests', 'Sea', 'crescent', ['#2f80ed', '#a8d8ff'], { anim: 'bob', mo: 'wave', mc: '#ffffff', hd: 'none' }),
  B('Turtle Shells', 'Sea', 'hex', ['#4a8a3a', '#8ab84a'], { mo: 'facet', mc: '#2a4a1a', hd: 'none' }),
  B('Manta Wings', 'Sea', 'chevron', ['#1f3a5e', '#4a7aae'], { anim: 'bob', mo: 'dot', mc: '#9ad0ff', hd: 'none' }),
  // Mythic (16)
  B('Dragon Scales', 'Mythic', 'shield', ['#c42a2a', '#ff7a3a'], { mo: 'scale', mc: 'rgba(255,255,255,.45)', hd: 'horns', hc: '#f2e6c9' }),
  B('Phoenix Feathers', 'Mythic', 'leaf', ['#ff6a00', '#ffd23a', '#ff2a2a'], { grp: 1, anim: 'wave', mo: 'vein', mc: '#fff2b0', hd: 'flame' }),
  B('Unicorn Dust', 'Mythic', 'star4', ['#ffb3e6', '#b3d9ff', '#e6c3ff'], { grp: 1, anim: 'pulse', hd: 'cone', hc: '#fff0a8' }),
  B('Frost Runes', 'Mythic', 'diamond', ['#9fd8ff', '#e8f6ff'], { mo: 'snow', mc: '#3a8ad0', rot: PI / 2, hd: 'spikes', hc: '#bfe8ff' }),
  B('Shadow Wisps', 'Mythic', 'drop', ['#2a1a4a', '#6a3fb0'], { rot: PI, anim: 'bob', mo: 'dot', mc: '#d0a0ff', hd: 'flame', ey: 'glow', ec: '#d0a0ff' }),
  B('Golden Scarabs', 'Mythic', 'circle', ['#1f8a6a', '#e8c84a'], { mo: 'ring', mc: '#e8c84a', alt: 1, hd: 'antenna', hc: '#e8c84a' }),
  B('Rune Stones', 'Mythic', 'oct', ['#6a6a7a', '#9a9aaa'], { mo: 'bolt', mc: '#7ad0ff', anim: 'blink', hd: 'none' }),
  B('Mermaid Scales', 'Mythic', 'circle', ['#19c6b7', '#7be8dc', '#a58cff'], { grp: 1, mo: 'scale', mc: 'rgba(255,255,255,.5)', anim: 'wave', hd: 'tiara' }),
  B('Thunder Bolts', 'Mythic', 'bolt', ['#ffe14a', '#6a8cff'], { alt: 1, anim: 'blink', hd: 'none' }),
  B('Witch Cauldrons', 'Mythic', 'circle', ['#2a2a30', '#4fdc4f'], { mo: 'dots6', mc: '#4fdc4f', anim: 'pulse', hd: 'wizard', hc: '#4a2a7a' }),
  B('Fairy Blossoms', 'Mythic', 'clover', ['#ffb3d9', '#fff1a8'], { mo: 'dot', mc: '#ffd23a', anim: 'spin', hd: 'sprout', hc: '#7ad86a' }),
  B('Goblin Eyes', 'Mythic', 'pent', ['#5ca02a', '#3a6a14'], { mo: 'eye', mc: '#c0142c', hd: 'ears', hc: '#ffb3a0' }),
  B('Ghost Wisps', 'Mythic', 'cloud', ['#e8f0ff', '#b8c8ff'], { anim: 'bob', hd: 'none', ey: 'ghost' }),
  B('Vampire Hearts', 'Mythic', 'heart', ['#5a0a1a', '#a01232'], { mo: 'shine', mc: '#ff8aa0', hd: 'horns', hc: '#2a0a12' }),
  B('Gargoyle Stones', 'Mythic', 'shield', ['#5a5f6a', '#8a909c'], { mo: 'craters', mc: '#2a2d33', hd: 'horns', hc: '#3a3e46' }),
  B('Elven Crescents', 'Mythic', 'crescent', ['#8cf0c0', '#2fbf8a'], { tilt: 0.6, anim: 'bob', hd: 'tiara' }),
  // Games & Toys (16)
  B('Soccer Balls', 'Games', 'circle', ['#ffffff', '#e8e8ee'], { mo: 'pent', mc: '#1a1a1a', hd: 'none' }),
  B('Basketballs', 'Games', 'circle', ['#e8731f', '#c85a10'], { mo: 'ribs', mc: '#3a1a08', hd: 'none' }),
  B('Tennis Balls', 'Games', 'circle', ['#d5f03a', '#a8c41a'], { mo: 'swoosh', mc: '#ffffff', hd: 'none' }),
  B('Baseballs', 'Games', 'circle', ['#ffffff', '#f0f0f0'], { mo: 'stitch', mc: '#d62828', hd: 'cap' }),
  B('Beach Balls', 'Games', 'circle', ['#ff4a4a', '#ffd23a', '#4a9aff', '#ffffff'], { grp: 1, anim: 'spin', hd: 'none' }),
  B('Bowling Balls', 'Games', 'circle', ['#2a4ad8', '#14247a'], { mo: 'hole', hd: 'none' }),
  B('Pool Balls', 'Games', 'circle', ['#ffd23a', '#2a4ad8', '#e63946', '#6a2fa8', '#ff8a1a', '#1f9d55'], { grp: 1, mo: 'pip', mc: '#ffffff', hd: 'none' }),
  B('Yo-Yos', 'Games', 'ring', ['#ff3d6a', '#3d9aff'], { alt: 1, anim: 'spin', lk: 'wire', lc: '#eeeeee', hd: 'none' }),
  B('Spinning Tops', 'Games', 'diamond', ['#ffd23a', '#e63946'], { alt: 1, anim: 'spin', mo: 'dot', mc: '#ffffff', hd: 'none' }),
  B('Jacks', 'Games', 'star8', ['#c0c8d8', '#8a94a8'], { anim: 'spin', mo: 'dot', mc: '#ffffff', hd: 'none' }),
  B('Card Suits', 'Games', ['heart', 'spade', 'diamond', 'club'] as ShapeKind[], ['#e63946', '#1a1a22', '#e63946', '#1a1a22'], { grp: 1, mo: 'shine', mc: 'rgba(255,255,255,.5)', hd: 'tophat', hc: '#e63946' }),
  B('Checker Pieces', 'Games', 'circle', ['#c0392b', '#2a2a30'], { alt: 1, mo: 'ring', mc: 'rgba(255,255,255,.5)', hd: 'crown' }),
  B('Chess Squares', 'Games', 'square', ['#f0e0c0', '#6a4a2a'], { alt: 1, hd: 'none' }),
  B('Puzzle Pieces', 'Games', 'clover', ['#ff8a1a', '#2fa84a', '#3a7aff', '#ffd23a'], { grp: 1, hd: 'none' }),
  B('Paper Planes', 'Games', 'tri', ['#ffffff', '#bfd8ff'], { alt: 1, mo: 'hstripe', mc: '#9ab8e8', hd: 'none' }),
  B('Balloons', 'Games', 'drop', ['#ff4f6f', '#4fc0ff', '#ffd23a', '#6fe86f'], { grp: 1, rot: PI, anim: 'bob', mo: 'shine', mc: '#ffffff', lk: 'wire', lc: '#cfcfcf', hd: 'none' }),
  // Elements (16)
  B('Raindrops', 'Elements', 'drop', ['#4fa8ff', '#a6d4ff'], { rot: PI / 2, mo: 'shine', mc: '#ffffff', anim: 'bob', hd: 'none' }),
  B('Snowflakes', 'Elements', 'circle', ['#e6f4ff', '#bfe0ff'], { mo: 'snow', mc: '#3a8ad0', anim: 'spin', hd: 'none' }),
  B('Storm Clouds', 'Elements', 'cloud', ['#4a5368', '#2a3040'], { mo: 'bolt', mc: '#ffe14a', anim: 'blink', hd: 'none' }),
  B('Fire Embers', 'Elements', 'drop', ['#ff5a1a', '#ffb52e'], { rot: PI, mo: 'flame', mc: '#fff2b0', anim: 'pulse', hd: 'flame' }),
  B('Water Ripples', 'Elements', 'ring', ['#2f9aff', '#8fd0ff'], { anim: 'pulse', alt: 1, hd: 'none' }),
  B('Sand Dunes', 'Elements', 'crescent', ['#e6c27a', '#c9a05a'], { tilt: 0.4, hd: 'none' }),
  B('Rainbow Arcs', 'Elements', 'crescent', ['#ff4d4d', '#ff9f40', '#ffe14a', '#4dff6a', '#4db8ff', '#9b5cff'], { grp: 1, rot: PI / 2, hd: 'none' }),
  B('Sunbeams', 'Elements', 'burst', ['#fff2a8', '#ffd23a'], { mo: 'sun', mc: '#e89a00', anim: 'spin', hd: 'none' }),
  B('Wind Swirls', 'Elements', 'circle', ['#d6f0ff', '#9fd0f0'], { mo: 'spiral', mc: '#ffffff', anim: 'spin', hd: 'none' }),
  B('Smoke Puffs', 'Elements', 'cloud', ['#9aa0aa', '#6a707a'], { alt: 1, anim: 'bob', hd: 'none' }),
  B('Earth Clods', 'Elements', 'pent', ['#7a5238', '#a07650'], { mo: 'dots3', mc: '#3a2616', tilt: 0.5, hd: 'none' }),
  B('Moss Stones', 'Elements', 'oct', ['#6a7a6a', '#4a8a4a'], { mo: 'craters', mc: '#2a4a2a', hd: 'sprout', hc: '#4fc04a' }),
  B('Frozen Glass', 'Elements', 'hex', ['#cfeaff', '#8fcaf0'], { mo: 'facet', mc: '#ffffff', anim: 'wave', hd: 'none' }),
  B('Magnet Pairs', 'Elements', 'chevron', ['#e63946', '#d8d8e2'], { alt: 1, hd: 'none' }),
  B('Prism Beams', 'Elements', 'tri', ['#ff6a6a', '#ffe66a', '#6aff8a', '#6ab8ff', '#b06aff'], { grp: 1, anim: 'wave', hd: 'none' }),
  B('Lightning Orbs', 'Elements', 'circle', ['#3a4aa8', '#6a8cff'], { mo: 'bolt', mc: '#ffe14a', anim: 'blink', hd: 'none' }),
  // Neon (10)
  B('Neon Rings', 'Neon', 'ring', ['#ff2a9a', '#2aeaff'], { alt: 1, anim: 'pulse', hd: 'none', ey: 'glow', ec: '#2aeaff' }),
  B('Pixel Blocks', 'Neon', 'square', ['#2aff6a', '#0f7a33'], { mo: 'pixel', mc: '#b6ffcf', hd: 'none', ey: 'robot' }),
  B('Laser Chevrons', 'Neon', 'chevron', ['#ff2a2a', '#ff8a8a'], { anim: 'wave', lk: 'wire', lc: '#ff2a2a', hd: 'visor', hc: '#2a0000', ey: 'glow', ec: '#ff2a2a' }),
  B('Synth Suns', 'Neon', 'circle', ['#ff2a8a', '#ffb52e'], { mo: 'hstripe', mc: '#2a0a3a', hd: 'none' }),
  B('Hologram Hex', 'Neon', 'hex', ['#2affd0', '#2a9aff'], { mo: 'facet', mc: '#ffffff', anim: 'wave', hd: 'none', ey: 'robot' }),
  B('Vapor Cubes', 'Neon', 'square', ['#ff9ad8', '#9ae8ff'], { alt: 1, rot: 0.785, mo: 'grid', mc: 'rgba(255,255,255,.7)', hd: 'none' }),
  B('Glitch Squares', 'Neon', 'square', ['#ff2a6a', '#2affe0', '#ffe62a'], { grp: 1, anim: 'blink', mo: 'checker', mc: '#111111', hd: 'none' }),
  B('Plasma Orbs', 'Neon', 'circle', ['#b02aff', '#2ab0ff'], { alt: 1, anim: 'pulse', mo: 'swirl', mc: '#ffffff', hd: 'none', ey: 'glow', ec: '#ffffff' }),
  B('LED Dots', 'Neon', 'circle', ['#ffffff', '#2a2a30'], { alt: 1, anim: 'blink', mo: 'dot', mc: '#ff2a2a', hd: 'none', ey: 'robot' }),
  B('Cyber Links', 'Neon', 'pill', ['#2a2f45', '#2affd0'], { alt: 1, lk: 'wire', lc: '#2affd0', mo: 'hstripe', mc: '#2affd0', hd: 'antenna', hc: '#2affd0', ey: 'robot' }),
  // Textiles (20)
  Tp('Barber Pole', 'Textiles', ['#e63946', '#ffffff', '#2a6fd6'], { pat: 'diag', rows: 5, p: 0.34, sl: 1.2, hd: 'none' }),
  Tp('Tartan Plaid', 'Textiles', ['#1f4a2a', '#2a2f6a', '#c8b060'], { pat: 'plaid', rows: 6, hd: 'tophat', hc: '#c8b060' }),
  Tp('Argyle Socks', 'Textiles', ['#2a3a6a', '#c8d8ff', '#e8c84a'], { pat: 'solid', ov: 'diamonds', hd: 'none' }),
  Tp('Houndstooth', 'Textiles', ['#f2f2f2', '#2a2a30'], { pat: 'hound', rows: 4, hd: 'tophat', hc: '#d62828' }),
  Tp('Zigzag Knit', 'Textiles', ['#ff7a3a', '#fff1d6'], { pat: 'zig', rows: 7, p: 0.45, hd: 'none' }),
  Tp('Chevron Sash', 'Textiles', ['#1f9d8a', '#f2e6c9'], { pat: 'chev', rows: 7, hd: 'none' }),
  Tp('Polka Dots', 'Textiles', ['#d6262f', '#ffffff'], { pat: 'solid', ov: 'dots', hd: 'bow', hc: '#d6262f' }),
  Tp('Rope Twist', 'Textiles', ['#c9a46a', '#8a6a38'], { pat: 'diag', rows: 5, p: 0.3, sl: 1.6, hd: 'none' }),
  Tp('Braided Cord', 'Textiles', ['#7a2a8a', '#d89ae8'], { pat: 'chev', rows: 7, p: 0.4, hd: 'none' }),
  Tp('Knitted Sweater', 'Textiles', ['#c0392b', '#e8a090'], { pat: 'solid', ov: 'knit', hd: 'none' }),
  Tp('Zipper Seam', 'Textiles', ['#2a2a30', '#c8c8d6'], { pat: 'solid', ov: 'zipper', hd: 'none', ey: 'robot' }),
  Tp('Bandage Wrap', 'Textiles', ['#f4e6d0', '#d6262f'], { pat: 'solid', ov: 'cross', hd: 'none' }),
  Tp('Caution Tape', 'Textiles', ['#ffd23a', '#1a1a22'], { pat: 'diag', rows: 5, p: 0.32, sl: 1.0, hd: 'none' }),
  Tp('Tape Measure', 'Textiles', ['#ffd23a', '#222222'], { pat: 'solid', ov: 'ticks', hd: 'none' }),
  Tp('Gift Ribbon', 'Textiles', ['#2a8a4a', '#e63946', '#ffd23a'], { pat: 'solid', ov: 'gift', hd: 'bow', hc: '#e63946' }),
  Tp('Denim Stitch', 'Textiles', ['#2a4a8a', '#3a5aa0'], { pat: 'solid', ov: 'denim', hd: 'none' }),
  Tp('Lace Doily', 'Textiles', ['#f4eef2', '#c8b8c4'], { pat: 'solid', ov: 'lace', hd: 'none' }),
  Tp('Quilt Squares', 'Textiles', ['#e8a0c0', '#a0d8e8'], { pat: 'checker', rows: 4, p: 0.42, ov: 'quilt', hd: 'none' }),
  Tp('Batik Waves', 'Textiles', ['#1f3a6a', '#e8c870'], { pat: 'wavy', rows: 7, f: 4, hd: 'none' }),
  Tp('Rainbow Sash', 'Textiles', ['#ff4d4d', '#ff9f40', '#ffe14a', '#4dff6a', '#4db8ff', '#9b5cff'], { pat: 'across', rows: 6, hd: 'none' }),
  // Prints (20)
  Tp('Leopard Print', 'Prints', ['#e2b04a', '#3a2410'], { pat: 'solid', ov: 'rosettes', hd: 'ears', hc: '#3a2410' }),
  Tp('Tiger Stripes', 'Prints', ['#f08a1a', '#1a1208'], { pat: 'tiger', rows: 5, hd: 'ears', hc: '#fff1d6' }),
  Tp('Zebra Hide', 'Prints', ['#f6f6f6', '#1a1a1a'], { pat: 'zebra', rows: 4, hd: 'mohawk', hc: '#1a1a1a' }),
  Tp('Giraffe Patches', 'Prints', ['#f0c870', '#8a4a1a', '#e8b050'], { pat: 'solid', ov: 'patches', hd: 'antenna', hc: '#8a4a1a' }),
  Tp('Diamondback', 'Prints', ['#c8a060', '#5a3a1a', '#f0d890'], { pat: 'solid', ov: 'chain', hd: 'none', ey: 'slit' }),
  Tp('Python Blotch', 'Prints', ['#6a8a3a', '#3a2a14', '#e8d890'], { pat: 'solid', ov: 'blotch', hd: 'none', ey: 'slit' }),
  Tp('Jungle Camo', 'Prints', ['#4a6a2a', '#2a3a18', '#8a9a5a', '#1a2210'], { pat: 'camo', rows: 4, hd: 'none' }),
  Tp('Dalmatian', 'Prints', ['#f8f8f8', '#1a1a1a'], { pat: 'solid', ov: 'blobs', hd: 'ears', hc: '#1a1a1a' }),
  Tp('Brick Wall', 'Prints', ['#b0452a', '#c8603a'], { pat: 'brick', rows: 3, ov: 'mortar', hd: 'none' }),
  Tp('Wood Planks', 'Prints', ['#a8723a', '#8a5a28', '#c08a4a'], { pat: 'planks', rows: 3, ov: 'joints', hd: 'none' }),
  Tp('Floor Tiles', 'Prints', ['#e8e2d4', '#3a6a8a'], { pat: 'tiles', rows: 3, ov: 'grout', hd: 'none' }),
  Tp('Lightning Strike', 'Prints', ['#1a1a3a', '#ffe14a'], { pat: 'solid', ov: 'bolts', hd: 'none', ey: 'glow', ec: '#ffe14a' }),
  Tp('Triangle Mosaic', 'Prints', ['#2a2f6a', '#e8566a', '#ffb52e', '#2ab8a0'], { pat: 'solid', ov: 'mosaic', hd: 'none' }),
  Tp('Scale Armor', 'Prints', ['#3a4a5a', '#8aa0b8'], { pat: 'solid', ov: 'scales', hd: 'spikes', hc: '#8aa0b8' }),
  Tp('Aurora Ribbon', 'Prints', ['#35f0a0', '#35a0f0', '#a035f0'], { pat: 'flow', rows: 1, fs: 1.1, ft: 2.5, hd: 'halo' }),
  Tp('Sunset Gradient', 'Prints', ['#ff4a2a', '#ff9a2e', '#ffd24a', '#ff4a8a', '#6a3aa0'], { pat: 'flow', rows: 1, fs: 0.7, ft: 1.5, hd: 'none' }),
  Tp('DNA Helix', 'Prints', ['#10182a', '#ff4a8a', '#4ae8ff'], { pat: 'solid', ov: 'dna', hd: 'none', ey: 'robot' }),
  Tp('Matrix Rain', 'Prints', ['#02100a', '#3aff7a'], { pat: 'matrix', rows: 6, hd: 'none', ey: 'robot' }),
  Tp('Equalizer', 'Prints', ['#12121c', '#3aff7a', '#ff4a4a'], { pat: 'solid', ov: 'eqbars', hd: 'none', ey: 'robot' }),
  Tp('Heartbeat Pulse', 'Prints', ['#10141c', '#ff3a5a'], { pat: 'solid', ov: 'ecg', hd: 'none', ey: 'glow', ec: '#ff3a5a' }),
  // Winged (16)
  Kr('Dragonfly', 'Winged', ['#2ab8a0', '#8af0e0'], 'rotor', { pat: 'stripes', lp: ['#bfefff', '#2ab8a0'], hd: 'antenna', hc: '#2ab8a0' }),
  Kr('Monarch Butterfly', 'Winged', ['#ff8a1a', '#1a1208'], 'wings', { pat: 'solid', lp: ['#ff8a1a', '#1a1208'], hd: 'antenna', hc: '#1a1208' }),
  Kr('Bat Swarm', 'Winged', ['#3a2a4a', '#6a4a8a'], 'bat', { pat: 'solid', lp: ['#2a1a3a', '#6a4a8a'], hd: 'ears', hc: '#d0a0ff' }),
  Kr('Angel Ribbon', 'Winged', ['#fafafa', '#ffe9a8'], 'feather', { pat: 'solid', lp: ['#ffffff', '#e8f0ff'], hd: 'halo' }),
  Kr('Honeybee', 'Winged', ['#ffd23a', '#1a1208'], 'fairy', { pat: 'stripes', p: 0.34, lp: ['#d8f4ff', '#8ac8e8'], hd: 'antenna', hc: '#1a1208' }),
  Kr('Hummingbird', 'Winged', ['#2fbf6a', '#c8186a'], 'fairy', { pat: 'wavy', rows: 5, lp: ['#bfffd8', '#2fbf6a'], hd: 'beak', hc: '#3a3a3a' }),
  Kr('Luna Moth', 'Winged', ['#c8f0c0', '#7ab888'], 'wings', { pat: 'solid', lp: ['#d8f8d0', '#9ad8a8'], hd: 'antenna', hc: '#7ab888' }),
  Kr('Garden Fairy', 'Winged', ['#ff8ad0', '#fff1a8'], 'fairy', { pat: 'stripes', lp: ['#ffd8f4', '#ff8ad0'], hd: 'tiara' }),
  Kr('Golden Eagle', 'Winged', ['#8a5a2a', '#e8c880'], 'feather', { pat: 'bands', p: 0.5, lp: ['#6a4220', '#c8a060', '#8a5a2a'], hd: 'beak', hc: '#ffb02a' }),
  Kr('Parrot Wings', 'Winged', ['#e63946', '#2a6fd6', '#ffd23a'], 'feather', { pat: 'bands', p: 0.4, lp: ['#e63946', '#ffd23a', '#2a6fd6'], hd: 'beak', hc: '#3a3a3a' }),
  Kr('Pegasus', 'Winged', ['#f6f6fa', '#c8d0e8'], 'wings', { pat: 'solid', lp: ['#ffffff', '#b8c8f0'], hd: 'mane', hc: '#9ab0f0' }),
  Kr('Imp Wings', 'Winged', ['#c42a2a', '#5a0a0a'], 'bat', { pat: 'solid', lp: ['#9a1a1a', '#3a0808'], hd: 'horns', hc: '#2a0a0a' }),
  Kr('Peacock Feather', 'Winged', ['#1a6a9a', '#2ac8a0'], 'feather', { pat: 'wavy', rows: 5, lp: ['#1a9a8a', '#2a6ad0', '#2ac860'], hd: 'comb', hc: '#2a6ad0' }),
  Kr('Owl Feathers', 'Winged', ['#8a6a4a', '#d8c8a8'], 'feather', { pat: 'chev', rows: 6, lp: ['#6a4a2a', '#a88a68'], hd: 'ears', hc: '#d8c8a8', ey: 'cat' }),
  Kr('Raven', 'Winged', ['#1c1c26', '#4a4a66'], 'feather', { pat: 'solid', lp: ['#14141c', '#3a3a52'], hd: 'beak', hc: '#6a6a80', ey: 'glow', ec: '#c8a0ff' }),
  Kr('Flamingo', 'Winged', ['#ff8fb0', '#ffd0de'], 'feather', { pat: 'stripes', p: 0.5, lp: ['#ff6f9a', '#ffb3c8'], hd: 'beak', hc: '#2a2a30' }),
  Kr('Helicopter', 'Winged', ['#4a6a3a', '#2a3a22'], 'rotor', { pat: 'solid', lp: ['#c8c8d0', '#e63946'], hd: 'visor', hc: '#1b2230' }),
  // Creatures (16)
  Kr('Arachnid', 'Creatures', ['#1a1a22', '#c0142c'], 'legs', { pat: 'solid', lp: ['#2a2a33', '#c0142c'], hd: 'none', ey: 'socket' }),
  Kr('Shark Fin', 'Creatures', ['#6a7a8a', '#e8eef2'], 'fins', { pat: 'across', rows: 4, lp: ['#4a5a6a', '#6a7a8a'], hd: 'spikes', hc: '#e8eef2' }),
  Kr('Octopus', 'Creatures', ['#c0428a', '#ff9ad0'], 'tentacle', { pat: 'solid', lp: ['#c0428a', '#ff9ad0'], hd: 'none' }),
  Kr('Lionfish', 'Creatures', ['#c8503a', '#f6e6d0'], 'spikes', { pat: 'stripes', p: 0.3, lp: ['#f6e6d0', '#c8503a'], hd: 'spikes', hc: '#f6e6d0' }),
  Kr('Hedgehog', 'Creatures', ['#8a6a4a', '#d8b890'], 'thorns', { pat: 'solid', lp: ['#5a4028', '#2a1a10'], hd: 'ears', hc: '#d8b890' }),
  Kr('Galley Ship', 'Creatures', ['#8a5a2a', '#d6a766'], 'oars', { pat: 'planks', rows: 3, lp: ['#5a3a1a', '#d6a766'], hd: 'viking', ov: 'joints' }),
  Kr('Rowing Eight', 'Creatures', ['#f2f2f2', '#2a5ad8'], 'oars', { pat: 'stripes', p: 0.6, lp: ['#2a5ad8', '#f2f2f2'], hd: 'none' }),
  Kr('Ice Spirit', 'Creatures', ['#bfe8ff', '#6fb7e8'], 'icicles', { pat: 'solid', lp: ['#e8f8ff', '#6fb7e8'], hd: 'spikes', hc: '#e8f8ff', ey: 'ghost' }),
  Kr('Treant', 'Creatures', ['#6a4a2a', '#4a8a3a'], 'branches', { pat: 'planks', rows: 3, lp: ['#5a3a1a', '#4fc04a'], hd: 'leaves', hc: '#4fc04a' }),
  Kr('Ladybird Beetle', 'Creatures', ['#1a1a22', '#e8262d'], 'flaps', { pat: 'solid', lp: ['#e8262d', '#1a1a22'], hd: 'antenna', hc: '#1a1a22' }),
  Kr('Wildflower', 'Creatures', ['#3a9a3a', '#2a7a2a'], 'petals', { pat: 'solid', lp: ['#ff7aa8', '#ffe14a', '#b78cff', '#ffffff'], hd: 'sprout', hc: '#ff7aa8' }),
  Kr('Fire Drake', 'Creatures', ['#a82a1a', '#ffb52e'], 'spikes', { pat: 'across', rows: 4, lp: ['#ffb52e', '#a82a1a'], hd: 'horns', hc: '#f2e6c9' }),
  Kr('Streamer Kite', 'Creatures', ['#ffd23a', '#2a8ae8'], 'ribbons', { pat: 'diag', rows: 4, p: 0.35, lp: ['#ff4a6a', '#2ae8a0', '#ffd23a'], hd: 'none' }),
  Kr('Thistle', 'Creatures', ['#7a9a5a', '#b868c8'], 'thorns', { pat: 'solid', lp: ['#4a7a3a', '#7a9a5a'], hd: 'mohawk', hc: '#b868c8' }),
  Kr('Crab', 'Creatures', ['#e8502a', '#ffb090'], 'legs', { pat: 'bands', p: 0.45, lp: ['#c83a1a', '#ffb090'], hd: 'antenna', hc: '#c83a1a' }),
  Kr('Armadillo', 'Creatures', ['#8a8a98', '#c8c8d4'], 'thorns', { pat: 'bands', p: 0.3, lp: ['#6a6a78', '#b0b0c0'], hd: 'ears', hc: '#b0b0c0' }),
  Kr('Sea Dragon', 'Creatures', ['#1a8a8a', '#e8c84a'], 'fins', { pat: 'across', rows: 4, lp: ['#e8c84a', '#1a8a8a'], hd: 'horns', hc: '#e8c84a' }),
];

// ============================================================================
// FINAL EXPORT: build NeonSkinDef-shaped entries. Ids are prefixed `nsx-` to
// guarantee zero collision with the 74 basic `ns-` skins (some names overlap,
// e.g. Watermelon / Heartbeat / Peacock exist in both sets).
// ============================================================================

function slugifyPremium(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const NEON_PREMIUM_SKINS: NeonPremiumDef[] = (() => {
  const all = [...PREM_DEFS, ...PREM2];
  const seen = new Set<string>();
  const out: NeonPremiumDef[] = [];
  for (const d of all) {
    const id = `nsx-${slugifyPremium(d.name)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    (d as NeonPremiumDef & { id?: string }).id = id;
    out.push(d);
  }
  return out;
})();

export function getPremiumSkinById(id: string): NeonPremiumDef | undefined {
  return NEON_PREMIUM_SKINS.find((s) => s.id === id);
}

// ============================================================================
// Native port (Skia-backed) of venom-arena-client/src/lib/snake/neon-serpents-premium.ts
// @ web commit 474213f — verbatim logic, platform seam: neon-ctx.ts
// ============================================================================
