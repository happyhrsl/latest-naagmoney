// ============================================================================
// Neon Serpents — Pure TypeScript port of the 74 skins, 20+ character/animal
// faces, 30 animated skin ramps & FX, 3D sphere sprites, glowing orb sprites,
// boost glow, ground shadow, and overlap-fade snake renderer.
//
// SSR-SAFE: No DOM/Canvas calls at module evaluation time. Sprite caches are
// populated lazily inside browser draw calls so server routes (match/verify,
// etc.) can safely import NEON_SKINS / getNeonSkin.
// ============================================================================
//
// NATIVE PORT (Skia-backed): all canvas access goes through the NMGfxCtx /
// NMSpriteFactory seam (./neon-ctx.ts). Sprites are created lazily inside
// draw calls via the platform-installed factory — no DOM types or calls
// anywhere; module evaluation stays 100% canvas-free (Hermes + server safe).

import { getNMSpriteFactory } from './neon-ctx';
import type { NMGfxCtx, NMSprite } from './neon-ctx';

// Web imports venomDbg from '@/lib/game-debug'; the native repo has no such
// module, so the debugger is a local no-op guard (same call shape, silent).
interface VenomDbg {
  (...args: unknown[]): void;
  skin(family: string): void;
}
const venomDbg = ((...args: unknown[]): void => { /* debug off */ }) as VenomDbg;
venomDbg.skin = (): void => { /* debug off */ };

const TAU = Math.PI * 2;

export const NEON_ORB_COLORS: readonly string[] = [
  '#ff4d6d',
  '#ff9f1c',
  '#ffe14a',
  '#7bff4d',
  '#2affb0',
  '#2ad4ff',
  '#4d7cff',
  '#a05cff',
  '#ff5cf0',
  '#ff7b4d',
  '#c6ff4d',
  '#ffffff',
];

export interface NeonAnimDef {
  k: 'flow' | 'pulse' | 'chase' | 'glitch';
  stops: string[];
  sp: number;
  d: number;
}

export type NeonFxKind =
  | 'sparkle'
  | 'stars'
  | 'electric'
  | 'ember'
  | 'bubble'
  | 'snow'
  | 'heart';

export type NeonEyeStyle =
  | 'std'
  | 'cat'
  | 'slit'
  | 'glow'
  | 'robot'
  | 'alien'
  | 'ghost'
  | 'pump'
  | 'socket';

export interface NeonEyeConfig {
  x: number;
  y: number;
  r: number;
  st: NeonEyeStyle;
  col?: string;
}

export interface NeonFaceDef {
  back?: (g: NMGfxCtx, t: number) => void;
  front?: (g: NMGfxCtx, t: number) => void;
  eyes?: NeonEyeConfig;
}

export interface NeonSkinDef {
  id: string;
  name: string;
  st: number;
  c: string[];
  head?: string;
  face?: string;
  anim?: NeonAnimDef;
  fx?: NeonFxKind[];
  eyeCol?: string;
  ramp?: string[];
  swatch: string;
  fd: NeonFaceDef | null;
  eyes?: NeonEyeConfig;
  // ── PREMIUM ENGINE (2026-12-13 port of the Neon Serpents reference file) ──
  // When prem is set, every body slice and the head are drawn by sk.seg /
  // sk.head in UNIT space (1 unit = segment radius r, +x = travel direction);
  // the caller translates/rotates/scales before invoking. When absent the
  // classic sphere pipeline renders the skin.
  prem?: 1;
  cat?: string;
  seg?: (g: NMGfxCtx, c: NeonSegCtx) => void;
  // NOTE: named headDraw — `head` is already the head COLOR string above.
  headDraw?: (g: NMGfxCtx, c: NeonSegCtx) => void;
}

/**
 * Per-segment draw context handed to premium seg/head functions.
 * i = segment index (0 = head), n = segment count, r = segment radius in px,
 * t = time in seconds, odo = snake odometer in px (drives wheels/limbs),
 * sp = arc distance between adjacent segments in UNITS (r-relative),
 * hi = high-quality rendering flag.
 */
export interface NeonSegCtx {
  i: number;
  n: number;
  r: number;
  t: number;
  odo: number;
  sp: number;
  hi: boolean;
  /** Eye look offset (-1..1) — some catalog heads read it. */
  look?: number;
}

// ─── Color helpers ──────────────────────────────────────────────────────────

const RGB_CACHE = new Map<string, [number, number, number]>();

function rgbOf(hex: string): [number, number, number] {
  const safe = typeof hex === 'string' ? hex.trim() : '';
  const cached = RGB_CACHE.get(safe);
  if (cached) return cached;
  let h = safe.startsWith('#') ? safe.slice(1) : safe;
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = h.length === 6 ? parseInt(h, 16) : NaN;
  const out: [number, number, number] = Number.isFinite(n)
    ? [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    : [34, 197, 94];
  RGB_CACHE.set(safe, out);
  return out;
}

function safeCssColor(col: unknown, fallback = '#22c55e'): string {
  if (typeof col !== 'string') return fallback;
  const trimmed = col.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('#')) {
    const body = trimmed.slice(1);
    if (/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(body)) return trimmed;
    return fallback;
  }
  if (trimmed.startsWith('rgb(') || trimmed.startsWith('rgba(') || trimmed.startsWith('hsl(')) {
    return trimmed;
  }
  return fallback;
}

function mixRgb(hex: string, target: 'w' | 'k', f: number): string {
  const a = rgbOf(hex);
  const b = target === 'w' ? 255 : 0;
  return `rgb(${Math.round(a[0] + (b - a[0]) * f)},${Math.round(a[1] + (b - a[1]) * f)},${Math.round(a[2] + (b - a[2]) * f)})`;
}

function hexOf(r: number, g: number, b: number): string {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

function rampOf(stops: string[], n: number, cyc: boolean): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const f = cyc ? (i / n) * stops.length : (i / (n - 1)) * (stops.length - 1);
    const k = Math.floor(f);
    const fr = f - k;
    const a = rgbOf(stops[k % stops.length]);
    const b = rgbOf(stops[cyc ? (k + 1) % stops.length : Math.min(k + 1, stops.length - 1)]);
    out.push(hexOf(a[0] + (b[0] - a[0]) * fr, a[1] + (b[1] - a[1]) * fr, a[2] + (b[2] - a[2]) * fr));
  }
  return out;
}

// ─── Lazy Canvas Sprite Caches ──────────────────────────────────────────────

// CONTEXT-LOSS FIX (2026-12-13 audit, from the owner's live console: sphere
// canvases climbed 116 → 378 before "CANVAS CONTEXT LOST" at fps 8). Every
// sphere colour used to be its OWN 64×64 canvas = its own GPU texture, and
// drawing a frame touched hundreds of them. All spheres now live in ONE
// shared sheet (33×33 slots of 64px): one texture, LRU slot reuse, no canvas
// churn. The map stores slot indexes; the 4 centre slots hold a fixed probe
// sphere so the GPU-cache health probe (which samples the canvas centre)
// keeps working. Sheet = 2048px: the largest size every GPU accepts as one
// texture (some integrated GPUs cap textures at 2048).
const SPHERE_SLOT = 64;
const SPHERE_GRID = 32;
const SPHERE_RESERVED = new Set([15 * 32 + 15, 15 * 32 + 16, 16 * 32 + 15, 16 * 32 + 16]);
const _sphereCache = new Map<string, number>(); // colour key → slot index
// Sprite-surface handle returned by the platform factory. finish() snapshots
// the surface into an immutable NMSprite (native: Skia image; web: canvas).
type NMSurface = { ctx: NMGfxCtx; finish(): NMSprite };
const ORB_SPRITE_SIZE = 48;
let _sphereSheet: NMSurface | null = null;
let _sphereSheetCtx: NMGfxCtx | null = null;
let _sphereFreeSlots: number[] = [];
const _orbCache = new Map<string, NMSprite>();

/**
 * WHITE-FLASH RECOVERY FIX (2026-12-13, offline + online + shop previews):
 * every cached sprite (snake segment spheres, food orbs) is a platform
 * sprite (NMSprite) whose backing store lives in GPU/accelerated memory.
 * When the platform hits texture memory pressure or the GPU process hiccups
 * (the user-visible "white screen flash"), the GPU SILENTLY BLANKS the
 * backing of some cached sprites — drawing a blanked sprite draws
 * nothing, and nothing ever redraws them because the cache hit path returns
 * the same dead canvas forever. Symptom reported by the owner: after a few
 * minutes a white flash, then foods + snake skins render invisible while
 * boost glow (drawn live, not cached) still works — in game AND as blank
 * cards in the skin/lab previews (they share these caches).
 *
 * invalidateNeonSpriteCaches() drops every cached sprite so the next draw
 * call re-rasterizes from code. Call sites (GameCanvas / OnlineSnakeGame /
 * shop preview loop) trigger it on canvas `contextrestored`, on
 * visibilitychange→visible, and on a slow periodic sweep. Cheap: caches
 * rebuild lazily, one sprite per color actually on screen.
 */
let _spriteCacheGeneration = 0;
let _catalogInvalidate: (() => void) | null = null;
export function invalidateNeonSpriteCaches(): void {
  _sphereCache.clear();
  // Drop the sheet itself — after a context loss its backing may be blank.
  _sphereSheet = null;
  _sphereSheetCtx = null;
  _sphereFreeSlots = [];
  // Catalog textures (realistic snakes, flags, coins) are rebuilt lazily.
  _catalogInvalidate?.();
  _orbCache.clear();
  _spriteCacheGeneration++;
}

/** Current sprite-cache generation — bumped by invalidation. */
export function getSpriteCacheGeneration(): number {
  return _spriteCacheGeneration;
}

/** Probe sample for the global GPU-cache health engine (may be null).
 * Web returned the live sheet canvas; the native seam (NMSprite is opaque to
 * the engine) hands back the sprite's pixel size instead. */
export function probeNeonSpriteCache(): { family: string; key: string; size: number } | null {
  if (_sphereSheet && _sphereCache.size > 0) {
    return { family: 'sphere', key: 'sheet', size: (SPHERE_SLOT * SPHERE_GRID) * (SPHERE_SLOT * SPHERE_GRID) };
  }
  for (const [key] of _orbCache) return { family: 'orb', key, size: ORB_SPRITE_SIZE * ORB_SPRITE_SIZE };
  return null;
}

/** DIAG: live entry counts for the neon sprite caches. */
export function getNeonSpriteCacheSizes(): { sphere: number; orb: number } {
  // Canvas count (the GPU-relevant number): all spheres share one sheet.
  return { sphere: _sphereSheet ? 1 : 0, orb: _orbCache.size };
}

// ─── SPHERE-CACHE CARDINALITY FIX (2026-12-13) ─────────────────────────────
// CONTEXT-LOSS ROOT CAUSE: animated bot skins each bake an 18-color interpolated
// ramp (rampOf(..., 18)), so ~900 distinct sphere colors circulate among 500
// bots — but _sphereCache held only 512 entries with FIFO eviction (no touch
// on hit). Evicted colors were immediately re-needed → endless 64×64 canvas
// create/evict churn → Chrome canvas-memory pressure → the recurring
// `context lost` white-outs the owner reported after a few minutes.
// Two-part fix: (1) LRU with touch-on-hit + cap 1024, (2) quantize sphere
// colors to 16 levels/channel when used as a CACHE KEY (≤8/255 per channel of
// drift vs the exact stroke color — invisible), collapsing the working set to
// ~600 keys so it fits comfortably inside the cap.

function quantizeHexKey(hex: string): string {
  // Only quantize real #rrggbb/#rgb hex; rgb()/hsl() strings pass through.
  if (typeof hex !== 'string' || !hex.trim().startsWith('#')) return hex;
  const v = rgbOf(hex);
  return hexOf(Math.round(v[0] / 16) * 16, Math.round(v[1] / 16) * 16, Math.round(v[2] / 16) * 16);
}

function paintSphere(g: NMGfxCtx, ox: number, oy: number, safe: string): void {
  // Painted 2px inside its 64px slot so scaled draws never bleed into a
  // neighbouring slot.
  const S = SPHERE_SLOT - 4;
  const h = S / 2;
  g.save();
  g.clearRect(ox, oy, SPHERE_SLOT, SPHERE_SLOT);
  g.translate(ox + 2, oy + 2);
  g.fillStyle = mixRgb(safe, 'k', 0.62);
  g.beginPath();
  g.arc(h, h, h, 0, TAU);
  g.fill();

  const gr = g.createRadialGradient(h * 0.68, h * 0.6, h * 0.04, h, h, h * 0.95);
  gr.addColorStop(0, mixRgb(safe, 'w', 0.62));
  gr.addColorStop(0.28, mixRgb(safe, 'w', 0.2));
  gr.addColorStop(0.62, safe);
  gr.addColorStop(1, mixRgb(safe, 'k', 0.5));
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
  g.restore();
}

function ensureSphereSheet(): NMGfxCtx | null {
  if (_sphereSheet && _sphereSheetCtx) return _sphereSheetCtx;
  // Native seam: sprites come from the platform factory, installed at boot.
  // Without it (server routes, pre-boot) there is no sheet and drawSphere
  // falls back to painting spheres directly on the target context.
  const f = getNMSpriteFactory();
  if (!f) return null;
  const s = f.createSurface(SPHERE_SLOT * SPHERE_GRID, SPHERE_SLOT * SPHERE_GRID);
  const g = s.ctx;
  _sphereSheet = s;
  _sphereSheetCtx = g;
  _sphereCache.clear();
  _sphereFreeSlots = [];
  for (let i = SPHERE_GRID * SPHERE_GRID - 1; i >= 0; i--) {
    if (!SPHERE_RESERVED.has(i)) _sphereFreeSlots.push(i);
  }
  const mid = (SPHERE_GRID * SPHERE_SLOT) / 2;
  paintSphere(g, mid - SPHERE_SLOT / 2, mid - SPHERE_SLOT / 2, '#22c55e');
  return g;
}

/**
 * Reproduce the web's 9-arg drawImage(sheet, sx, sy, sw, sh, dx, dy, dw, dh)
 * on the frozen NMGfxCtx seam's 9-arg drawSprite (optional source rect): ONE
 * draw call, exactly like the web's 9-arg drawImage.
 */
function blitSpriteRegion(
  g: NMGfxCtx,
  spr: NMSprite,
  sx: number, sy: number, sw: number, sh: number,
  dx: number, dy: number, dw: number, dh: number,
): void {
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
  // Source-rect blit — ONE draw call (web 9-arg drawImage parity).
  g.drawSprite(spr, dx, dy, dw, dh, sx, sy, sw, sh);
}

/** No-factory fallback: paint the identical sphere shading straight into the
 * destination box (no sheet slot, no cache entry). Same recipe as paintSphere. */
function paintSphereDirect(g: NMGfxCtx, safe: string, dx: number, dy: number, dw: number, dh: number): void {
  const S = Math.min(dw, dh);
  const h = S / 2;
  g.save();
  g.translate(dx + (dw - S) / 2, dy + (dh - S) / 2);
  g.fillStyle = mixRgb(safe, 'k', 0.62);
  g.beginPath();
  g.arc(h, h, h, 0, TAU);
  g.fill();
  const gr = g.createRadialGradient(h * 0.68, h * 0.6, h * 0.04, h, h, h * 0.95);
  gr.addColorStop(0, mixRgb(safe, 'w', 0.62));
  gr.addColorStop(0.28, mixRgb(safe, 'w', 0.2));
  gr.addColorStop(0.62, safe);
  gr.addColorStop(1, mixRgb(safe, 'k', 0.5));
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
  g.restore();
}

/** Draw a shaded sphere of colour `hex` into the box (dx, dy, dw, dh). */
export function drawSphere(g: NMGfxCtx, hex: string, dx: number, dy: number, dw: number, dh: number): void {
  const safe = quantizeHexKey(safeCssColor(hex, '#22c55e'));
  const sheetCtx = ensureSphereSheet();
  if (!sheetCtx || !_sphereSheet) {
    paintSphereDirect(g, safe, dx, dy, dw, dh);
    return;
  }
  let slot = _sphereCache.get(safe);
  if (slot !== undefined) {
    // LRU touch: re-insert so recently used colours are evicted last.
    _sphereCache.delete(safe);
    _sphereCache.set(safe, slot);
  } else {
    if (_sphereFreeSlots.length > 0) {
      slot = _sphereFreeSlots.pop()!;
    } else {
      const oldestKey = _sphereCache.keys().next().value as string;
      slot = _sphereCache.get(oldestKey)!;
      _sphereCache.delete(oldestKey);
    }
    paintSphere(sheetCtx, (slot % SPHERE_GRID) * SPHERE_SLOT, Math.floor(slot / SPHERE_GRID) * SPHERE_SLOT, safe);
    _sphereCache.set(safe, slot);
  }
  const sx = (slot % SPHERE_GRID) * SPHERE_SLOT + 2;
  const sy = Math.floor(slot / SPHERE_GRID) * SPHERE_SLOT + 2;
  const sheetSprite = _sphereSheet.finish();
  // Web: g.drawImage(_sphereSheet, sx, sy, 60, 60, dx, dy, dw, dh) — see
  // blitSpriteRegion for the exact 9-arg source-rect reproduction.
  blitSpriteRegion(g, sheetSprite, sx, sy, SPHERE_SLOT - 4, SPHERE_SLOT - 4, dx, dy, dw, dh);
}

export function orbSprite(color: string): NMSprite {
  const safe = safeCssColor(color, '#4ade80');
  const cached = _orbCache.get(safe);
  if (cached) return cached;
  const s = 48;
  const f = getNMSpriteFactory();
  if (!f) {
    // Native seam: no factory installed (server-safe path). Return an opaque
    // placeholder NMSprite; it carries no pixels and is never drawn off-boot.
    const stub: NMSprite = { width: s, height: s };
    _orbCache.set(color, stub);
    return stub;
  }
  const sf = f.createSurface(s, s);
  const g = sf.ctx;
  const c = s / 2;
  g.fillStyle = safe;
  g.globalAlpha = 0.16;
  g.beginPath();
  g.arc(c, c, c - 1, 0, TAU);
  g.fill();
  g.globalAlpha = 0.34;
  g.beginPath();
  g.arc(c, c, c * 0.64, 0, TAU);
  g.fill();
  g.globalAlpha = 1;
  g.beginPath();
  g.arc(c, c, c * 0.34, 0, TAU);
  g.fill();
  g.fillStyle = '#fff';
  g.globalAlpha = 0.85;
  g.beginPath();
  g.arc(c - 1.5, c - 1.5, c * 0.15, 0, TAU);
  g.fill();
  if (_orbCache.size > 128) {
    const oldest = _orbCache.keys().next().value;
    if (oldest) _orbCache.delete(oldest);
  }
  const sprite = sf.finish();
  _orbCache.set(color, sprite);
  return sprite;
}

// ─── Face Drawing Helpers (unit coords, +x = forward) ───────────────────────

function C(
  g: NMGfxCtx,
  x: number,
  y: number,
  r: number,
  f?: string | null,
  s?: string | null,
  lw?: number,
): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (f) {
    g.fillStyle = f;
    g.fill();
  }
  if (s) {
    g.lineWidth = lw || 0.05;
    g.strokeStyle = s;
    g.stroke();
  }
}

function E(
  g: NMGfxCtx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  f?: string | null,
  s?: string | null,
  lw?: number,
): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
  if (f) {
    g.fillStyle = f;
    g.fill();
  }
  if (s) {
    g.lineWidth = lw || 0.05;
    g.strokeStyle = s;
    g.stroke();
  }
}

function P(
  g: NMGfxCtx,
  p: number[],
  f?: string | null,
  s?: string | null,
  lw?: number,
): void {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.closePath();
  if (f) {
    g.fillStyle = f;
    g.fill();
  }
  if (s) {
    g.lineWidth = lw || 0.05;
    g.strokeStyle = s;
    g.lineJoin = 'round';
    g.stroke();
  }
}

function L(g: NMGfxCtx, p: number[], s: string, lw?: number): void {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.lineWidth = lw || 0.06;
  g.strokeStyle = s;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}

const SIDES = [1, -1] as const;

export const NEON_FACES: Record<string, NeonFaceDef> = {
  panda: {
    back(g) {
      for (const s of SIDES) {
        C(g, -0.1, 0.82 * s, 0.34, '#1b1b1b');
        C(g, -0.08, 0.82 * s, 0.15, '#4a4a4a');
      }
    },
    front(g) {
      E(g, 0.3, 0.46, 0.36, 0.46, 0.55, '#1b1b1b');
      E(g, 0.3, -0.46, 0.36, 0.46, -0.55, '#1b1b1b');
      E(g, 0.88, 0, 0.15, 0.1, 0, '#111');
      L(g, [0.8, 0.02, 0.7, 0.14], '#222', 0.05);
      L(g, [0.8, -0.02, 0.7, -0.14], '#222', 0.05);
    },
    eyes: { x: 0.3, y: 0.46, r: 0.28, st: 'std' },
  },
  tiger: {
    back(g) {
      for (const s of SIDES) {
        C(g, -0.15, 0.82 * s, 0.3, '#f58a12');
        C(g, -0.12, 0.82 * s, 0.14, '#ffd9b0');
      }
    },
    front(g) {
      for (const s of SIDES) {
        L(g, [0, 0.3 * s, 0.28, 0.52 * s], '#1a1208', 0.09);
        L(g, [-0.15, 0.45 * s, 0.12, 0.7 * s], '#1a1208', 0.09);
        L(g, [0.5, 0.88 * s, 0.7, 0.7 * s], '#1a1208', 0.07);
        C(g, 0.62, 0.62 * s, 0.2, '#fff7e8');
      }
      P(g, [0.84, 0.11, 0.84, -0.11, 1, 0], '#ff8fa0');
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'cat' },
  },
  fox: {
    back(g) {
      for (const s of SIDES) {
        P(g, [-0.05, 0.45 * s, -0.6, 1 * s, 0.25, 0.95 * s], '#e8691a');
        P(g, [-0.2, 0.6 * s, -0.5, 0.93 * s, 0, 0.88 * s], '#2a1408');
      }
    },
    front(g) {
      E(g, 0.7, 0, 0.5, 0.34, 0, '#fff7ef');
      for (const s of SIDES) C(g, 0.45, 0.66 * s, 0.24, '#fff7ef');
      C(g, 1.02, 0, 0.1, '#111');
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  frog: {
    back(g) {
      for (const s of SIDES) C(g, 0.1, 0.7 * s, 0.5, '#3fb83a', '#1f6e1c', 0.06);
    },
    front(g) {
      L(g, [1, -0.5, 0.88, -0.25, 0.84, 0, 0.88, 0.25, 1, 0.5], '#1f5e1c', 0.07);
      C(g, 0.95, 0.12, 0.04, '#1f5e1c');
      C(g, 0.95, -0.12, 0.04, '#1f5e1c');
    },
    eyes: { x: 0.1, y: 0.7, r: 0.36, st: 'std' },
  },
  cat: {
    back(g) {
      for (const s of SIDES) {
        P(g, [-0.05, 0.5 * s, -0.5, 1 * s, 0.3, 0.95 * s], '#8b94a3');
        P(g, [-0.08, 0.62 * s, -0.35, 0.9 * s, 0.15, 0.88 * s], '#ffb3c1');
      }
    },
    front(g) {
      L(g, [-0.1, -0.25, 0, -0.05, 0.1, -0.25], '#4a505c', 0.07);
      L(g, [-0.1, 0.25, 0, 0.05, 0.1, 0.25], '#4a505c', 0.07);
      P(g, [0.88, 0.1, 0.88, -0.1, 1, 0], '#ff8fa6');
      for (const s of SIDES) {
        L(g, [0.85, 0.22 * s, 1.4, 0.4 * s], 'rgba(255,255,255,.85)', 0.03);
        L(g, [0.85, 0.12 * s, 1.45, 0.15 * s], 'rgba(255,255,255,.85)', 0.03);
      }
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'cat' },
  },
  dog: {
    back(g) {
      for (const s of SIDES) E(g, -0.05, 0.98 * s, 0.26, 0.5, 0.25 * s, '#5e3416');
    },
    front(g) {
      E(g, 0.74, 0, 0.36, 0.3, 0, '#f0d6b0');
      C(g, 1, 0, 0.12, '#151515');
      E(g, 0.9, 0.1, 0.1, 0.06, 0.5, '#ff8fa6');
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  cow: {
    back(g) {
      for (const s of SIDES) {
        E(g, -0.2, 0.95 * s, 0.3, 0.17, 0.25 * s, '#f7f7f7', '#aaa', 0.04);
        E(g, -0.2, 0.95 * s, 0.18, 0.09, 0.25 * s, '#ffb3c1');
        E(g, -0.02, 0.62 * s, 0.1, 0.26, 0.3 * s, '#e9d8a6', '#a89560', 0.03);
      }
    },
    front(g) {
      C(g, 0.3, 0.5, 0.4, '#161616');
      E(g, 0.8, 0, 0.4, 0.36, 0, '#f6b6c4', '#d98a9d', 0.04);
      C(g, 0.92, 0.15, 0.05, '#8a2a45');
      C(g, 0.92, -0.15, 0.05, '#8a2a45');
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  pig: {
    back(g) {
      for (const s of SIDES) P(g, [-0.1, 0.55 * s, -0.55, 1 * s, 0.3, 1 * s], '#f2789a', '#c85a7e', 0.04);
    },
    front(g) {
      E(g, 0.84, 0, 0.3, 0.28, 0, '#ff7ea0', '#d95a7e', 0.05);
      C(g, 0.9, 0.1, 0.05, '#8a2a45');
      C(g, 0.9, -0.1, 0.05, '#8a2a45');
    },
    eyes: { x: 0.28, y: 0.46, r: 0.3, st: 'std' },
  },
  lion: {
    back(g) {
      C(g, -0.2, 0, 1.62, '#7a3f14');
      C(g, -0.2, 0, 1.42, '#9a5520');
      C(g, -0.2, 0, 1.2, '#b86a2a');
      for (const s of SIDES) C(g, 0, 0.88 * s, 0.24, '#e8a23a', '#9a6a22', 0.04);
    },
    front(g) {
      E(g, 0.74, 0, 0.4, 0.34, 0, '#ffe9bd');
      P(g, [0.88, 0.1, 0.88, -0.1, 1.02, 0], '#3a2012');
      L(g, [1, 0, 0.9, 0.18], '#3a2012', 0.04);
      L(g, [1, 0, 0.9, -0.18], '#3a2012', 0.04);
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  bear: {
    back(g) {
      for (const s of SIDES) {
        C(g, -0.05, 0.84 * s, 0.32, '#7a4d22');
        C(g, -0.02, 0.84 * s, 0.16, '#d2a273');
      }
    },
    front(g) {
      E(g, 0.74, 0, 0.36, 0.3, 0, '#dcb88a');
      C(g, 0.98, 0, 0.12, '#151515');
      L(g, [0.9, 0, 0.8, -0.1], '#5a3a1a', 0.04);
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  bunny: {
    back(g) {
      for (const s of SIDES) {
        E(g, -0.85, 0.4 * s, 0.8, 0.2, 0.14 * s, '#f4f4f4', '#c9c9c9', 0.04);
        E(g, -0.85, 0.4 * s, 0.62, 0.1, 0.14 * s, '#ffb7c8');
      }
    },
    front(g) {
      E(g, 0.74, 0, 0.3, 0.24, 0, '#fff');
      C(g, 0.96, 0, 0.09, '#ff7a9a');
      for (const s of SIDES) {
        L(g, [0.9, 0.1 * s, 1.4, 0.3 * s], 'rgba(120,120,120,.8)', 0.025);
        L(g, [0.9, 0.04 * s, 1.45, 0.06 * s], 'rgba(120,120,120,.8)', 0.025);
      }
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  dragon: {
    back(g) {
      for (const s of SIDES) P(g, [-0.15, 0.5 * s, -1.05, 0.95 * s, -0.55, 0.3 * s], '#efe0b0', '#a89560', 0.04);
      for (let k = 0; k < 3; k++) P(g, [-0.3 - k * 0.22, 0.18, -0.5 - k * 0.22, 0, -0.3 - k * 0.22, -0.18], '#8e1414');
    },
    front(g) {
      L(g, [0.12, 0.12, 0.55, 0.62], '#6e0f0f', 0.08);
      L(g, [0.12, -0.12, 0.55, -0.62], '#6e0f0f', 0.08);
      C(g, 0.96, 0.13, 0.05, '#400');
      C(g, 0.96, -0.13, 0.05, '#400');
    },
    eyes: { x: 0.3, y: 0.46, r: 0.28, st: 'slit' },
  },
  unicorn: {
    back(g) {
      C(g, -0.55, 0.3, 0.38, '#ff7bd3');
      C(g, -0.55, -0.3, 0.38, '#7bd3ff');
      C(g, -0.78, 0, 0.36, '#ffe27b');
      C(g, -0.4, 0, 0.3, '#9bff9b');
      for (const s of SIDES) P(g, [-0.05, 0.55 * s, -0.2, 0.98 * s, 0.3, 0.9 * s], '#fff', '#d0c0e0', 0.04);
    },
    front(g) {
      P(g, [0.6, 0.15, 1.85, 0, 0.6, -0.15], '#ffd84a', '#b8860b', 0.04);
      L(g, [0.9, 0.1, 0.95, -0.1], '#b8860b', 0.04);
      L(g, [1.15, 0.08, 1.2, -0.08], '#b8860b', 0.04);
      L(g, [1.4, 0.05, 1.45, -0.05], '#b8860b', 0.04);
      C(g, 0.85, 0.2, 0.05, '#ffb3d0');
      C(g, 0.85, -0.2, 0.05, '#ffb3d0');
    },
    eyes: { x: 0.3, y: 0.44, r: 0.3, st: 'std' },
  },
  robot: {
    back(g) {
      L(g, [-0.1, 0, -0.6, 0], '#8a93a3', 0.07);
      C(g, -0.66, 0, 0.13, '#ff4d4d');
      for (const s of SIDES) C(g, -0.1, 0.9 * s, 0.1, '#6e7686');
    },
    front(g) {
      E(g, 0.38, 0, 0.4, 0.64, 0, '#1b2230');
      L(g, [0.82, -0.22, 0.82, 0.22], '#6e7686', 0.05);
      L(g, [0.9, -0.15, 0.9, 0.15], '#6e7686', 0.04);
    },
    eyes: { x: 0.38, y: 0.3, r: 0.2, st: 'robot' },
  },
  alien: {
    back(g) {
      for (const s of SIDES) {
        L(g, [-0.1, 0.4 * s, -0.5, 0.7 * s], '#5cc24f', 0.05);
        C(g, -0.55, 0.74 * s, 0.1, '#c8ff7a');
      }
    },
    front(g) {
      C(g, 0.95, 0.06, 0.025, '#2a6e22');
      C(g, 0.95, -0.06, 0.025, '#2a6e22');
      L(g, [0.82, -0.14, 0.88, 0, 0.82, 0.14], '#2a6e22', 0.04);
    },
    eyes: { x: 0.3, y: 0.5, r: 0.38, st: 'alien' },
  },
  ghost: {
    front(g) {
      E(g, 0.82, 0, 0.1, 0.15, 0, '#10121c');
      for (const s of SIDES) C(g, 0.52, 0.7 * s, 0.14, 'rgba(255,140,170,.55)');
    },
    eyes: { x: 0.3, y: 0.42, r: 0.3, st: 'ghost' },
  },
  pumpkin: {
    back(g) {
      E(g, -0.8, 0, 0.3, 0.13, 0, '#3c8a2e', '#25601c', 0.04);
    },
    front(g) {
      L(g, [0, -0.95, 0.18, 0, 0, 0.95], 'rgba(160,60,0,.55)', 0.06);
      L(g, [0.5, -0.8, 0.6, 0, 0.5, 0.8], 'rgba(160,60,0,.45)', 0.05);
      L(g, [0.7, -0.34, 0.78, -0.17, 0.7, 0, 0.78, 0.17, 0.7, 0.34], '#2a1000', 0.07);
    },
    eyes: { x: 0.35, y: 0.42, r: 0.26, st: 'pump' },
  },
  skull: {
    front(g) {
      P(g, [0.64, 0, 0.8, 0.1, 0.8, -0.1], '#1a1a1a');
      L(g, [0.98, -0.3, 0.98, 0.3], '#2a2a2a', 0.05);
      for (const y of [-0.2, -0.1, 0, 0.1, 0.2]) L(g, [0.9, y, 1, y], '#2a2a2a', 0.03);
      L(g, [0, -0.5, 0.1, -0.3, 0, -0.15], 'rgba(0,0,0,.4)', 0.025);
    },
    eyes: { x: 0.3, y: 0.42, r: 0.3, st: 'socket' },
  },
  shark: {
    front(g) {
      P(g, [0.05, 0, -0.75, 0.2, -0.75, -0.2], '#46647a', '#34505f', 0.04);
      for (const s of SIDES) {
        for (let k = 0; k < 3; k++) L(g, [0.05 - k * 0.12, 0.75 * s, -0.1 - k * 0.12, 0.55 * s], 'rgba(20,40,55,.6)', 0.04);
      }
      L(g, [0.9, -0.42, 1, -0.28, 0.92, -0.14, 1.02, 0, 0.92, 0.14, 1, 0.28, 0.9, 0.42], '#fff', 0.08);
    },
    eyes: { x: 0.5, y: 0.6, r: 0.2, st: 'std' },
  },
  monkey: {
    back(g) {
      for (const s of SIDES) {
        C(g, 0, 0.98 * s, 0.3, '#7a4a28');
        C(g, 0.04, 0.98 * s, 0.16, '#e0b48a');
      }
    },
    front(g) {
      C(g, 0.56, 0.3, 0.36, '#ecc9a0');
      C(g, 0.56, -0.3, 0.36, '#ecc9a0');
      E(g, 0.8, 0, 0.36, 0.3, 0, '#ecc9a0');
      C(g, 0.94, 0.07, 0.035, '#3a2412');
      C(g, 0.94, -0.07, 0.035, '#3a2412');
      L(g, [0.8, -0.2, 0.88, -0.1, 0.8, 0, 0.88, 0.1, 0.8, 0.2], '#8a5a36', 0.03);
    },
    eyes: { x: 0.3, y: 0.4, r: 0.3, st: 'std' },
  },
  flame: {
    back(g, t) {
      for (const k of [-1, 0, 1]) {
        const len = 1.05 + Math.sin(t * 9 + k * 2) * 0.15;
        P(g, [-0.25, k * 0.45 + 0.28, -len, k * 0.45 + Math.sin(t * 7 + k) * 0.1, -0.25, k * 0.45 - 0.28], '#ff6a12');
        P(g, [-0.25, k * 0.45 + 0.16, -len * 0.7, k * 0.45, -0.25, k * 0.45 - 0.16], '#ffd84a');
      }
    },
  },
  icy: {
    back(g) {
      for (const s of SIDES) {
        P(g, [-0.2, 0.55 * s, -0.95, 0.8 * s, -0.45, 0.35 * s], '#bfeaff', '#ffffff', 0.04);
        P(g, [-0.1, 0.9 * s, -0.55, 1.25 * s, -0.5, 0.7 * s], '#9fd8ff', '#ffffff', 0.04);
      }
      P(g, [-0.3, 0.12, -1, 0, -0.3, -0.12], '#dff5ff', '#ffffff', 0.04);
    },
  },
  bolt: {
    front(g) {
      P(g, [0.55, 0, 0.2, 0.14, 0.32, 0.02, -0.05, 0.2, 0.25, -0.1, 0.12, -0.02], '#ffe83a', '#ffffff', 0.03);
    },
  },
  crown: {
    front(g) {
      C(g, -0.1, 0, 0.58, null, '#ffd34a', 0.1);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * TAU;
        C(g, -0.1 + Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.1, '#ffd34a');
      }
      C(g, -0.1, 0, 0.12, '#ff3b5c');
    },
  },
  halo: {
    front(g, t) {
      const pa = g.globalAlpha;
      g.globalAlpha = pa * (0.6 + 0.25 * Math.sin(t * 3));
      C(g, 0, 0, 1.18, null, '#fff1a0', 0.09);
      g.globalAlpha = pa;
    },
  },
  horns: {
    back(g) {
      for (const s of SIDES) P(g, [-0.1, 0.45 * s, -0.9, 0.9 * s, -0.55, 0.3 * s], '#a00f1f', '#400000', 0.04);
    },
  },
};

export function drawNeonEyes(
  g: NMGfxCtx,
  f: NeonFaceDef | null | undefined,
  look: number,
  over?: NeonEyeConfig,
): void {
  const e: NeonEyeConfig = over || (f && f.eyes) || { x: 0.28, y: 0.44, r: 0.36, st: 'std' };
  const la = look * 1.15;
  const cl = Math.cos(la);
  const sl = Math.sin(la);
  for (let i = 0; i < 2; i++) {
    const side = i ? -1 : 1;
    const ex = e.x;
    const ey = e.y * side;
    const er = e.r;
    const st = e.st;
    if (st === 'glow') {
      C(g, ex, ey, er, '#101018');
      C(g, ex, ey, er * 0.82, e.col || '#fff');
      C(g, ex + cl * er * 0.28, ey + sl * er * 0.28, er * 0.3, '#101018');
      C(g, ex - er * 0.25, ey - er * 0.25, er * 0.18, 'rgba(255,255,255,.9)');
      continue;
    }
    if (st === 'robot') {
      C(g, ex, ey, er, '#0a1a2a');
      C(g, ex, ey, er * 0.82, '#27e0ff');
      C(g, ex + cl * er * 0.3, ey + sl * er * 0.3, er * 0.35, '#eaffff');
      continue;
    }
    if (st === 'alien') {
      E(g, ex, ey, er, er * 0.64, side * 0.55, '#07070d');
      E(g, ex + cl * 0.1 - 0.07, ey + sl * 0.1 - 0.07, 0.09, 0.05, side * 0.55, 'rgba(255,255,255,.8)');
      continue;
    }
    if (st === 'ghost') {
      E(g, ex, ey, 0.2, 0.28, 0, '#10121c');
      C(g, ex + cl * 0.06 - 0.05, ey + sl * 0.08 - 0.08, 0.06, 'rgba(255,255,255,.85)');
      continue;
    }
    if (st === 'pump') {
      P(g, [ex + 0.3, ey, ex - 0.2, ey - 0.27, ex - 0.2, ey + 0.27], '#2a1000');
      P(g, [ex + 0.2 + cl * 0.05, ey + sl * 0.05, ex - 0.1, ey - 0.15, ex - 0.1, ey + 0.15], '#ffd23a');
      continue;
    }
    if (st === 'socket') {
      C(g, ex, ey, er, '#0c0c10');
      C(g, ex + cl * er * 0.35, ey + sl * er * 0.35, er * 0.28, '#ff4a4a');
      continue;
    }
    C(g, ex, ey, er, '#fff', 'rgba(0,0,0,.55)', 0.07);
    g.beginPath();
    g.arc(ex, ey, er * 0.86, Math.PI * 1.05, Math.PI * 1.95);
    g.lineWidth = 0.06;
    g.strokeStyle = 'rgba(0,0,0,.13)';
    g.stroke();
    const pr = er * 0.50;
    const po = er * 0.48;
    if (st === 'slit' || st === 'cat') {
      C(g, ex, ey, er * 0.86, st === 'cat' ? '#d8f05a' : '#ffd23a');
      E(g, ex + cl * po * 0.5, ey + sl * po * 0.5, pr * 0.36, pr * 1.05, 0, '#0d0d12');
    } else {
      C(g, ex + cl * po, ey + sl * po, pr, '#0d0d12');
      C(g, ex + cl * po - pr * 0.3, ey + sl * po - pr * 0.3, pr * 0.28, 'rgba(255,255,255,.85)');
    }
  }
}

// ─── 74 Neon Serpents Skins ──────────────────────────────────────────────────

type RawSkinObject = {
  name: string;
  st?: number;
  c?: string[];
  face?: string;
  anim?: NeonAnimDef;
  fx?: NeonFxKind[];
  eyeCol?: string;
};

type RawSkinEntry = [string, number, ...string[]] | RawSkinObject;

const RAW_SKIN_DEFS: RawSkinEntry[] = [
  ['Grape', 2, '#9a5cf0', '#7b3fd0'],
  ['Ocean', 2, '#2b7fff', '#18b4ff'],
  ['Ice', 2, '#d8f3ff', '#9fd8ff'],
  ['Lime', 2, '#8be32a', '#63c71a'],
  ['Lemon', 2, '#ffe94a', '#f7d21a'],
  ['Tangerine', 2, '#ff9a2e', '#ff7a12'],
  ['Salmon', 2, '#ff8a80', '#ff6e66'],
  ['Cherry', 2, '#ff2d55', '#c71a3d'],
  ['Orchid', 2, '#e86bff', '#c64ae0'],
  ['Rainbow', 2, '#ff4d4d', '#ff9f40', '#ffe14a', '#4dff6a', '#4db8ff', '#9b5cff'],
  ['Periwinkle', 2, '#8c9cff', '#6b7df0'],
  ['Coral Reef', 3, '#ff6f61', '#ffb199', '#19c6b7'],
  ['Zebra', 3, '#f4f4f4', '#262626'],
  ['Bumblebee', 3, '#ffd400', '#1b1b1b'],
  ['Watermelon', 3, '#ff4d6d', '#ff4d6d', '#2fcf6f'],
  ['Candy', 3, '#ff5fa8', '#ffffff'],
  ['Toxic', 4, '#b6ff2a', '#2a2a2a'],
  ['Sunset', 3, '#ff5e3a', '#ff9a3a', '#ffd23a', '#ff4f7a'],
  ['Galaxy', 3, '#5b3df0', '#2a1a7a', '#c04bff', '#1b1050'],
  ['Mint Choc', 3, '#8ff0c8', '#5a3a28'],
  ['Ghostly', 2, '#f0f4ff', '#c8d0ea'],
  ['Charcoal', 2, '#4a4f5a', '#2f333b'],
  ['Peacock', 3, '#12b5a6', '#1f5fd6', '#4ad66d'],
  ['Lava', 3, '#ff3b1a', '#ffb000', '#3a0f08'],
  { name: 'Panda', st: 3, c: ['#f8f8f8', '#f8f8f8', '#f8f8f8', '#232323'], face: 'panda' },
  { name: 'Tiger', st: 2, c: ['#ff9a1f', '#ff9a1f', '#1a1208'], face: 'tiger' },
  { name: 'Fox', st: 3, c: ['#f08a24', '#f08a24', '#f08a24', '#fff3e6'], face: 'fox' },
  { name: 'Frog', st: 2, c: ['#4fcf4a', '#3fb83a', '#8ee68a'], face: 'frog' },
  { name: 'Cat', st: 2, c: ['#9aa3b0', '#9aa3b0', '#6f7886'], face: 'cat' },
  { name: 'Beagle', st: 3, c: ['#b9783c', '#a5662f', '#f0d6b0'], face: 'dog' },
  { name: 'Cow', st: 3, c: ['#f7f7f7', '#f7f7f7', '#161616', '#f7f7f7', '#f7f7f7', '#f7f7f7'], face: 'cow' },
  { name: 'Piggy', st: 2, c: ['#ff9ab5', '#ff8aa8'], face: 'pig' },
  { name: 'Lion', st: 3, c: ['#e8a23a', '#d28f2c', '#9a5520'], face: 'lion' },
  { name: 'Teddy Bear', st: 2, c: ['#8b5a2b', '#7a4d22'], face: 'bear' },
  { name: 'Bunny', st: 2, c: ['#f4f4f4', '#ffd9e4'], face: 'bunny' },
  { name: 'Dragon', st: 2, c: ['#d62828', '#b01c1c', '#d62828', '#ff8a3a'], face: 'dragon' },
  { name: 'Unicorn', st: 2, c: ['#ffffff', '#ffd1f0', '#d1ecff', '#fff5c2'], face: 'unicorn' },
  { name: 'Robot', st: 2, c: ['#cfd5df', '#8d97a8', '#cfd5df', '#4aa8ff'], face: 'robot' },
  { name: 'Alien', st: 2, c: ['#7be36a', '#5cc24f'], face: 'alien' },
  { name: 'Ghost', st: 2, c: ['#f3f6ff', '#dfe6ff'], face: 'ghost' },
  { name: 'Pumpkin', st: 2, c: ['#ff8a1f', '#e06a0a'], face: 'pumpkin' },
  { name: 'Skull', st: 2, c: ['#efe6d2', '#cfc3a6'], face: 'skull' },
  { name: 'Shark', st: 3, c: ['#6b8ca3', '#5b7a91', '#6b8ca3', '#e8f0f4'], face: 'shark' },
  { name: 'Monkey', st: 2, c: ['#8a5a36', '#74482a'], face: 'monkey' },
  { name: 'Rainbow Flow', anim: { k: 'flow', stops: ['#ff3b3b', '#ff9f1c', '#ffe14a', '#4dff6a', '#3bb8ff', '#9b5cff'], sp: 0.4, d: 1 } },
  { name: 'Neon Pulse', anim: { k: 'pulse', stops: ['#00f0ff', '#ff2bd6'], sp: 3, d: 0.8 } },
  { name: 'Inferno', anim: { k: 'flow', stops: ['#7a0a00', '#ff3b00', '#ffb000', '#ff3b00'], sp: 0.5, d: 1.2 }, fx: ['ember'], face: 'flame' },
  { name: 'Frostbite', anim: { k: 'pulse', stops: ['#8fd0ff', '#ffffff', '#6ab8ff'], sp: 1.2, d: 0.5 }, fx: ['snow'], face: 'icy' },
  { name: 'Thunder', anim: { k: 'chase', stops: ['#2a2a4a', '#ffe83a', '#ffffff'], sp: 4, d: 1 }, fx: ['electric'], face: 'bolt' },
  { name: 'Galaxy Swirl', anim: { k: 'flow', stops: ['#2b0f6a', '#7a3cff', '#ff4fd8', '#3a8cff'], sp: 0.25, d: 1 }, fx: ['stars'] },
  { name: 'Aurora', anim: { k: 'flow', stops: ['#16d98a', '#2fe6c9', '#6a5cff', '#d04cff'], sp: 0.2, d: 0.6 }, fx: ['sparkle'] },
  { name: 'Gold Rush', anim: { k: 'chase', stops: ['#a87a12', '#ffd34a', '#fff6c0'], sp: 2.2, d: 1 }, fx: ['sparkle'], face: 'crown' },
  { name: 'Toxic Bubble', anim: { k: 'flow', stops: ['#5cff2a', '#c8ff2a', '#2aa84a'], sp: 0.6, d: 1 }, fx: ['bubble'] },
  { name: 'Ocean Wave', anim: { k: 'pulse', stops: ['#0b4fa8', '#27b5ff', '#c8f1ff'], sp: 2, d: 0.6 }, fx: ['bubble'] },
  { name: 'Lava Flow', anim: { k: 'flow', stops: ['#2a0a05', '#ff4a0a', '#ffb02a', '#ff4a0a'], sp: 0.3, d: 1 }, fx: ['ember'] },
  { name: 'Disco Fever', anim: { k: 'flow', stops: ['#ff3b8a', '#ffe14a', '#3bff9a', '#3ba8ff', '#b03bff'], sp: 1.6, d: 2 }, fx: ['sparkle'] },
  { name: 'Cyber Glitch', anim: { k: 'glitch', stops: ['#00f0ff', '#ff2bd6', '#1a1a2a'], sp: 0.8, d: 1 } },
  { name: 'Hologram', anim: { k: 'chase', stops: ['#0a4a5a', '#37e8ff', '#d8ffff'], sp: 1.4, d: 1.2 } },
  { name: 'Plasma Ball', anim: { k: 'pulse', stops: ['#6a1bff', '#ff3cf0', '#ffffff'], sp: 3.5, d: 1.2 }, fx: ['electric'] },
  { name: 'Candy Swirl', anim: { k: 'flow', stops: ['#ff4fa0', '#ffffff', '#ff4fa0', '#ffffff'], sp: 1.2, d: 2 } },
  { name: 'Heartbeat', anim: { k: 'chase', stops: ['#7a0a22', '#ff2d55', '#ff9ab0'], sp: 3, d: 0.8 }, fx: ['heart'] },
  { name: 'Snowfall', anim: { k: 'pulse', stops: ['#dff3ff', '#ffffff', '#a8d4ff'], sp: 0.8, d: 0.7 }, fx: ['snow'] },
  { name: 'Starry Night', anim: { k: 'flow', stops: ['#0a1244', '#1b2f8a', '#0a1244'], sp: 0.15, d: 1 }, fx: ['stars'] },
  { name: 'Sunrise', anim: { k: 'flow', stops: ['#ff5e3a', '#ff9a3a', '#ffd23a', '#ff7a7a'], sp: 0.2, d: 1 } },
  { name: 'Emerald Dragon', anim: { k: 'flow', stops: ['#0e7a3a', '#2fe07a', '#b8ffd0', '#2fe07a'], sp: 0.5, d: 1 }, fx: ['sparkle'], face: 'dragon' },
  { name: 'Phoenix', anim: { k: 'flow', stops: ['#b0140a', '#ff6a00', '#ffd23a', '#ff6a00'], sp: 0.7, d: 1.2 }, fx: ['ember'], face: 'flame' },
  { name: 'Angel', anim: { k: 'pulse', stops: ['#fff8dc', '#ffffff', '#ffe27a'], sp: 1.5, d: 0.6 }, fx: ['sparkle'], face: 'halo' },
  { name: 'Devil', anim: { k: 'pulse', stops: ['#3a0010', '#d80f2a', '#ff5a3a'], sp: 2, d: 0.7 }, fx: ['ember'], face: 'horns', eyeCol: '#ffe83a' },
  { name: 'Matrix', anim: { k: 'chase', stops: ['#031a0a', '#16c24a', '#b8ffc8'], sp: 3, d: 0.7 }, eyeCol: '#7dffa0' },
  { name: 'Prism', anim: { k: 'flow', stops: ['#ffd6ff', '#d6fff0', '#fff3c0', '#d6e4ff'], sp: 1, d: 1.5 }, fx: ['sparkle'] },
  { name: 'Biolume', anim: { k: 'pulse', stops: ['#031c28', '#12e0c0', '#9affee'], sp: 1.6, d: 2.5 }, fx: ['stars'], eyeCol: '#9affee' },
  { name: 'Chameleon', anim: { k: 'flow', stops: ['#4fcf4a', '#2fb8d8', '#a05cff', '#ff9f3a'], sp: 0.08, d: 0.15 }, face: 'frog' },
  { name: 'Magma Core', anim: { k: 'pulse', stops: ['#1a0805', '#c42a0a', '#ffb02a'], sp: 1.2, d: 0.5 }, fx: ['ember'] },
  { name: 'Cotton Candy', anim: { k: 'flow', stops: ['#ff9ad8', '#a8e8ff', '#ffd6f0', '#c8b8ff'], sp: 0.5, d: 1 }, fx: ['sparkle'] },
];

function slugifyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// LEGACY (pre-2026-12-13 catalog): kept so players who own or equipped a
// skin that the new catalog removed still render correctly. Not shown in the
// shop — the shop lists NEON_SKINS (the catalog) only.
const LEGACY_NEON_SKINS: NeonSkinDef[] = RAW_SKIN_DEFS.map((d) => {
  const base: RawSkinObject = Array.isArray(d)
    ? { name: d[0], st: d[1], c: d.slice(2) as string[] }
    : d;
  const id = `ns-${slugifyName(base.name)}`;
  let ramp: string[] | undefined;
  let c = base.c ?? [];
  let st = base.st ?? 2;
  let swatch: string;
  if (base.anim) {
    const cyc = base.anim.k === 'flow' || base.anim.k === 'glitch';
    ramp = rampOf(base.anim.stops, 18, cyc);
    c = base.anim.stops;
    st = 1;
    swatch = `linear-gradient(135deg,${base.anim.stops.join(',')})`;
  } else {
    swatch = c[0] || '#4ade80';
  }
  const fd = base.face ? NEON_FACES[base.face] ?? null : null;
  const eyes: NeonEyeConfig | undefined = base.eyeCol
    ? { x: 0.28, y: 0.44, r: 0.36, st: 'glow', col: base.eyeCol }
    : undefined;
  return {
    id,
    name: base.name,
    st,
    c,
    face: base.face,
    anim: base.anim,
    fx: base.fx,
    eyeCol: base.eyeCol,
    ramp,
    swatch,
    fd,
    eyes,
  };
});

const NEON_SKIN_MAP = new Map<string, NeonSkinDef>();
for (const sk of LEGACY_NEON_SKINS) {
  NEON_SKIN_MAP.set(sk.id, sk);
}

// ─── PREMIUM COLLECTION MERGE (2026-12-13) ─────────────────────────────────
// The Neon Serpents reference file ships a 210-skin premium catalog (vehicles,
// treasure/food/tech/nature/fantasy bead chains + the set-2 themed engine:
// jewels, sweets, space, sea, mythic, games, elements, neon, textiles, prints,
// winged, creatures). This is the full faithful port. Premium entries carry
// their own code-drawn seg/head renderers (see neon-serpents-premium.ts) and
// are appended AFTER the 74 basics so shop/registry/protocol resolution sees
// one unified NEON_SKINS list. Ids are prefixed `nsx-` so they can never
// collide with the basic `ns-` ids even where names overlap.
import { NEON_PREMIUM_SKINS } from './neon-serpents-premium';

const _premiumMerged: NeonSkinDef[] = [];
for (const p of NEON_PREMIUM_SKINS) {
  if (!p.id || NEON_SKIN_MAP.has(p.id)) continue;
  const swatch = p.c.length > 1
    ? `linear-gradient(135deg,${p.c.join(',')})`
    : (p.c[0] || '#4ade80');
  const merged: NeonSkinDef = {
    id: p.id,
    name: p.name,
    st: 1,
    c: p.c,
    swatch,
    fd: null,
    eyes: p.eyes,
    prem: 1,
    cat: p.cat,
    seg: p.seg,
    headDraw: p.head,
  };
  NEON_SKIN_MAP.set(p.id, merged);
  _premiumMerged.push(merged);
}
LEGACY_NEON_SKINS.push(..._premiumMerged);

// ─── NEON SERPENTS CATALOG (owner's neon-serpents.html, 2026-12-13) ─────────
// The shop's Neon Serpents collection = exactly the skins in the owner's
// reference file (893: 56 basics + 837 premium incl. realistic snakes,
// flags, coins, machines, planets, emoji, weather …), in its order. Drawing
// code comes verbatim from that file (see neon-serpents-catalog.js). Ids keep
// the existing scheme (ns-<name> basics, nsx-<name> premium) so skins players
// already own keep working; catalog entries override legacy ones by id.
import { buildNeonCatalog } from './neon-serpents-catalog';

const _catalog = buildNeonCatalog(drawSphere);
_catalogInvalidate = _catalog.invalidate;
const _catFaces = _catalog.FACES as Record<string, NeonFaceDef>;

export const NEON_SKINS: NeonSkinDef[] = [];
{
  const seen = new Set<string>();
  for (const s of _catalog.SKINS) {
    const isPrem = s.prem === 1;
    const base = `${isPrem ? 'nsx' : 'ns'}-${slugifyName(s.name)}`;
    let id = base;
    for (let k = 2; seen.has(id); k++) id = `${base}-${k}`;
    seen.add(id);
    const c = (s.c || []) as string[];
    const eyes = (s.eyes || undefined) as NeonEyeConfig | undefined;
    let def: NeonSkinDef;
    if (isPrem) {
      def = {
        id, name: s.name, st: 1, c,
        swatch: s.swatch || (c.length > 1 ? `linear-gradient(135deg,${c.join(',')})` : (c[0] || '#4ade80')),
        fd: null, eyes, prem: 1, cat: s.cat,
        seg: s.seg as NeonSkinDef['seg'],
        headDraw: s.head as unknown as NeonSkinDef['headDraw'],
      };
    } else {
      const anim = (s.anim || undefined) as NeonAnimDef | undefined;
      def = {
        id, name: s.name, st: s.st ?? 2, c,
        head: typeof s.head === 'string' ? s.head : undefined,
        face: s.face, anim, fx: s.fx as NeonFxKind[] | undefined, eyeCol: s.eyeCol,
        ramp: anim ? (s.ramp as string[]) : undefined,
        swatch: anim ? `linear-gradient(135deg,${anim.stops.join(',')})` : (c[0] || '#4ade80'),
        fd: s.face ? (_catFaces[s.face] ?? NEON_FACES[s.face] ?? null) : null,
        eyes,
      };
    }
    NEON_SKIN_MAP.set(id, def);
    NEON_SKINS.push(def);
  }
}

/** Catalog + legacy (for resolution/registry; the shop uses NEON_SKINS). */
export const ALL_NEON_SKINS: NeonSkinDef[] = Array.from(NEON_SKIN_MAP.values());

export function isNeonSkinId(id?: string | null): boolean {
  if (!id) return false;
  return NEON_SKIN_MAP.has(id);
}

export function getNeonSkin(id?: string | null): NeonSkinDef | undefined {
  if (!id) return undefined;
  return NEON_SKIN_MAP.get(id);
}

/**
 * Server-safe / bot-pool list of skin ids & colors. Bots intentionally stay on
 * the 74 BASIC `ns-` skins (filter !prem): the premium `nsx-` catalog renders
 * through per-segment code-drawn seg/head functions — far too expensive to
 * draw for 30 offline / 500 online bots every frame. Premium skins are
 * player-cosmetics only.
 */
export function getNeonBotSkinEntries(): Array<{ skinId: string; bodyColor: string; headColor: string }> {
  return NEON_SKINS
    .filter((sk) => !sk.prem)
    .map((sk) => ({
      skinId: sk.id,
      bodyColor: sk.c[0] || '#4ade80',
      headColor: sk.c[1] || sk.c[0] || '#4ade80',
    }));
}

// ─── Animation & FX helpers ─────────────────────────────────────────────────

function hsh(a: number): number {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function neonRampIdx(sk: NeonSkinDef, i: number, t: number): number {
  const a = sk.anim!;
  const N = sk.ramp!.length;
  if (a.k === 'flow' || a.k === 'glitch') {
    let u = i * a.d * 0.04 - t * a.sp;
    u -= Math.floor(u);
    let idx = (u * N) | 0;
    if (a.k === 'glitch' && hsh(i * 3.1 + Math.floor(t * 7) * 13.7) < 0.12) {
      idx = (idx + (N >> 1)) % N;
    }
    return idx;
  }
  if (a.k === 'pulse') {
    const u = (Math.sin(t * a.sp - i * a.d * 0.15) + 1) / 2;
    return (u * (N - 1)) | 0;
  }
  let u = Math.sin(t * a.sp - i * a.d * 0.12);
  u = u > 0 ? u * u * u : 0;
  return (u * (N - 1)) | 0;
}

export function neonSegHex(sk: NeonSkinDef, i: number, t: number): string {
  return sk.anim && sk.ramp
    ? sk.ramp[neonRampIdx(sk, i, t)]
    : sk.c[((i / sk.st) | 0) % sk.c.length];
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

export interface NeonDrawBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function drawNeonFx(
  g: NMGfxCtx,
  segsX: ArrayLike<number>,
  segsY: ArrayLike<number>,
  n: number,
  r: number,
  fx: NeonFxKind[],
  t: number,
  view: NeonDrawBounds,
): void {
  for (let f = 0; f < fx.length; f++) {
    const k = fx[f];
    if (k === 'sparkle' || k === 'stars') {
      const th = k === 'sparkle' ? 0.82 : 0.55;
      const sc = k === 'sparkle' ? 1 : 0.55;
      g.fillStyle = k === 'sparkle' ? '#ffffff' : '#cfe0ff';
      for (let i = 1; i < n; i += 2) {
        const px = segsX[i];
        const py = segsY[i];
        if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
        const a = Math.sin(t * 2.4 + i * 1.7);
        if (a < th) continue;
        g.globalAlpha = Math.min(1, a);
        star4(
          g,
          px + (hsh(i) - 0.5) * r * 1.3,
          py + (hsh(i + 7) - 0.5) * r * 1.3,
          r * (0.2 + 0.35 * a) * sc,
        );
      }
    } else if (k === 'electric') {
      const q = Math.floor(t * 14);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.globalAlpha = 1;
      for (let i = 2; i < n - 4; i += 4) {
        if (hsh(i * 3.7 + q) > 0.38) continue;
        const px = segsX[i];
        const py = segsY[i];
        if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
        const e2x = segsX[i + 4];
        const e2y = segsY[i + 4];
        g.beginPath();
        g.moveTo(px, py);
        for (let j = 1; j <= 3; j++) {
          const f2 = j / 4;
          g.lineTo(
            px + (e2x - px) * f2 + (hsh(i + j * 5 + q) - 0.5) * r * 1.1,
            py + (e2y - py) * f2 + (hsh(i + j * 9 + q) - 0.5) * r * 1.1,
          );
        }
        g.lineTo(e2x, e2y);
        g.strokeStyle = 'rgba(150,210,255,.35)';
        g.lineWidth = r * 0.4;
        g.stroke();
        g.strokeStyle = '#f2fbff';
        g.lineWidth = r * 0.1;
        g.stroke();
      }
    } else {
      for (let i = 1; i < n; i += 3) {
        const px = segsX[i];
        const py = segsY[i];
        if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
        if (k === 'ember') {
          const u = (t * 0.9 + hsh(i)) % 1;
          g.globalAlpha = (1 - u) * 0.9;
          g.fillStyle = u < 0.4 ? '#ffd23a' : '#ff5a1a';
          g.beginPath();
          g.arc(
            px + (hsh(i + 3) - 0.5) * r * 1.4 + Math.sin(u * 9 + i) * r * 0.3,
            py - u * r * 2.6,
            Math.max(0.5, r * 0.2 * (1 - u * 0.7)),
            0,
            TAU,
          );
          g.fill();
        } else if (k === 'bubble') {
          const u = (t * 0.5 + hsh(i)) % 1;
          g.globalAlpha = (1 - u) * 0.8;
          g.strokeStyle = '#d2f5ff';
          g.lineWidth = r * 0.06;
          g.beginPath();
          g.arc(px + (hsh(i + 3) - 0.5) * r * 1.6, py - u * r * 2.2, r * (0.12 + 0.12 * hsh(i + 5)), 0, TAU);
          g.stroke();
        } else if (k === 'snow') {
          const u = (t * 0.45 + hsh(i)) % 1;
          g.globalAlpha = Math.sin(u * Math.PI);
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(
            px + (hsh(i + 3) - 0.5) * r * 2 + Math.sin(u * 6 + i) * r * 0.3,
            py - r * 1.4 + u * r * 2.8,
            r * 0.12,
            0,
            TAU,
          );
          g.fill();
        } else if (k === 'heart') {
          const u = (t * 0.6 + hsh(i)) % 1;
          const hx = px + (hsh(i + 3) - 0.5) * r * 1.4;
          const hy = py - u * r * 2.4;
          const hs = r * 0.2;
          g.globalAlpha = (1 - u) * 0.9;
          g.fillStyle = '#ff5a8a';
          g.beginPath();
          g.arc(hx - hs * 0.5, hy, hs * 0.55, 0, TAU);
          g.fill();
          g.beginPath();
          g.arc(hx + hs * 0.5, hy, hs * 0.55, 0, TAU);
          g.fill();
          g.beginPath();
          g.moveTo(hx - hs, hy + hs * 0.2);
          g.lineTo(hx + hs, hy + hs * 0.2);
          g.lineTo(hx, hy + hs * 1.3);
          g.closePath();
          g.fill();
        }
      }
    }
  }
  g.globalAlpha = 1;
}

// ─── Full Neon Serpents Snake Renderer (World or Screen coordinates) ─────────

export interface CustomSegmentStyle {
  color: string;
  shape?: string;
  sizeScale?: number;
  glow?: boolean;
}

export interface NeonDrawSnakeOpts {
  segsX: ArrayLike<number>;
  segsY: ArrayLike<number>;
  count: number;
  r: number;
  headAngle: number;
  look: number;
  boosting: boolean;
  phase: number;
  timeSec: number;
  highQuality: boolean;
  bounds: NeonDrawBounds;
  skin?: NeonSkinDef;
  fallbackColors?: string[];
  st?: number;
  bodyStyle?: string;
  taperStyle?: string;
  customSegments?: CustomSegmentStyle[];
  /** Optional per-segment alpha [0.3..1] for overlap fade (world coords). */
  overlapAlpha?: (x: number, y: number, r: number) => number;
}

function resolveBodyStyleShape(bodyStyle: string | undefined, idx: number, customSeg?: CustomSegmentStyle): string {
  if (bodyStyle) {
    switch (bodyStyle) {
      case 'dragon': return idx % 2 === 1 ? 'spike' : 'circle';
      case 'armored': return idx % 2 === 1 ? 'square' : 'circle';
      case 'crystal': return idx % 2 === 1 ? 'diamond' : 'circle';
      case 'obsidian': return 'spike';
      case 'basilisk': return 'diamond';
      case 'stellar': return idx % 2 === 1 ? 'star' : 'circle';
      case 'fortress': return 'hexagon';
      case 'stingray': return 'triangle';
      case 'phantom': return 'ring';
      default: return 'circle';
    }
  }
  return customSeg?.shape || 'circle';
}

function resolveTaperScale(
  taperStyle: string | undefined,
  idx: number,
  total: number,
  customSeg?: CustomSegmentStyle,
): number {
  if (taperStyle) {
    const u = total > 1 ? idx / (total - 1) : 0;
    switch (taperStyle) {
      case 'uniform': return 1.0;
      case 'wave': return 1.0 + Math.sin(idx * 0.85) * 0.25;
      case 'heavy': return Math.max(0.45, 1.28 - u * 0.83);
      case 'natural':
      default: return Math.max(0.56, 1.16 - u * 0.60);
    }
  }
  if (customSeg?.sizeScale && Number.isFinite(customSeg.sizeScale)) {
    return customSeg.sizeScale;
  }
  return 1.0;
}

function drawNeonShadedGeometry(
  g: NMGfxCtx,
  shape: string,
  px: number,
  py: number,
  sr: number,
  ang: number,
  hex: string,
): void {
  if (shape === 'circle') {
    drawSphere(g, hex, px - sr, py - sr, sr * 2, sr * 2);
    return;
  }

  if (shape === 'ring') {
    // Phantom ghost segment: semi-transparent glowing halo ring over subtle core
    const prevA = g.globalAlpha;
    g.globalAlpha = prevA * 0.35;
    drawSphere(g, hex, px - sr * 0.85, py - sr * 0.85, sr * 1.7, sr * 1.7);
    g.globalAlpha = prevA * 0.92;
    g.strokeStyle = hex;
    g.lineWidth = Math.max(1.5, sr * 0.28);
    g.beginPath();
    g.arc(px, py, sr * 0.86, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.65)';
    g.lineWidth = Math.max(1, sr * 0.1);
    g.beginPath();
    g.arc(px, py, sr * 0.72, -Math.PI * 0.85, -Math.PI * 0.15);
    g.stroke();
    g.globalAlpha = prevA;
    return;
  }

  g.save();
  g.translate(px, py);
  g.rotate(ang);

  if (shape === 'spike') {
    // Swept dorsal armor fins + 3D Neon sphere core
    const finLen = sr * 1.52;
    const finSpread = sr * 0.58;
    g.fillStyle = hex;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = Math.max(1, sr * 0.08);
    for (const s of SIDES) {
      g.beginPath();
      g.moveTo(sr * 0.25, s * sr * 0.35);
      g.lineTo(-sr * 0.65, s * finLen);
      g.lineTo(-sr * 0.55, s * finSpread * 0.45);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.beginPath();
      g.moveTo(sr * 0.12, s * sr * 0.45);
      g.lineTo(-sr * 0.58, s * (finLen * 0.85));
      g.lineTo(-sr * 0.28, s * (sr * 0.42));
      g.closePath();
      g.fill();
      g.fillStyle = hex;
    }
    g.restore();
    drawSphere(g, hex, px - sr, py - sr, sr * 2, sr * 2);
    return;
  }

  g.beginPath();
  if (shape === 'square') {
    const hs = sr * 0.94;
    const rr = sr * 0.28;
    g.roundRect(-hs, -hs, hs * 2, hs * 2, rr);
  } else if (shape === 'diamond') {
    const rx = sr * 1.18;
    const ry = sr * 0.98;
    g.moveTo(rx, 0);
    g.lineTo(0, ry);
    g.lineTo(-rx, 0);
    g.lineTo(0, -ry);
    g.closePath();
  } else if (shape === 'hexagon') {
    const hr = sr * 1.06;
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k;
      const vx = Math.cos(a) * hr;
      const vy = Math.sin(a) * hr;
      if (k === 0) g.moveTo(vx, vy); else g.lineTo(vx, vy);
    }
    g.closePath();
  } else if (shape === 'triangle') {
    // Forward-pointing hydrofoil blade
    g.moveTo(sr * 1.25, 0);
    g.lineTo(-sr * 0.9, sr * 1.12);
    g.lineTo(-sr * 0.45, 0);
    g.lineTo(-sr * 0.9, -sr * 1.12);
    g.closePath();
  } else if (shape === 'star') {
    const or = sr * 1.18;
    const ir = sr * 0.56;
    for (let k = 0; k < 10; k++) {
      const rad = k % 2 === 0 ? or : ir;
      const a = (k * Math.PI) / 5;
      const vx = Math.cos(a) * rad;
      const vy = Math.sin(a) * rad;
      if (k === 0) g.moveTo(vx, vy); else g.lineTo(vx, vy);
    }
    g.closePath();
  } else {
    g.arc(0, 0, sr, 0, TAU);
  }

  g.fillStyle = hex;
  g.fill();
  // Bottom shadow rim for 3D depth
  g.strokeStyle = 'rgba(0,0,0,0.42)';
  g.lineWidth = Math.max(1, sr * 0.12);
  g.stroke();
  // Top Neon glossy specular highlight
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.beginPath();
  g.ellipse(-sr * 0.18, -sr * 0.28, sr * 0.48, sr * 0.24, -0.35, 0, TAU);
  g.fill();
  g.restore();
}

export function drawNeonSnake(g: NMGfxCtx, opts: NeonDrawSnakeOpts): void {
  const {
    segsX,
    segsY,
    count: n,
    r,
    headAngle,
    look,
    boosting,
    phase,
    timeSec: t,
    highQuality: high,
    bounds: view,
    skin: sk,
    fallbackColors,
    st: stOpt,
    bodyStyle,
    taperStyle,
    customSegments,
    overlapAlpha,
  } = opts;
  if (n <= 0) return;

  const anim = !!(sk && sk.anim && sk.ramp);
  const cols = sk ? sk.c : (fallbackColors && fallbackColors.length > 0 ? fallbackColors : ['#22c55e', '#16a34a']);
  // Default stride = 1 for custom/preset/fallback so 1 color node maps to 1 segment
  const st = stOpt ?? (sk ? sk.st : 1);
  const hasGeometry = !sk && (!!bodyStyle || !!taperStyle || (customSegments && customSegments.length > 0));
  // PREMIUM ENGINE: skins with code-drawn seg/head functions (vehicles, beads,
  // themed sets) render through the ported Neon Serpents premium pipeline.
  const isPrem = !!(sk && sk.prem && sk.seg && sk.headDraw);
  // Debugger (2026-12-13): per-family draw counts answer "do skins cause
  // the crash?" — the [VNM] heartbeat shows how many visible snakes use
  // each tech and how many live canvases each family pins.
  venomDbg.skin(isPrem ? 'premium' : hasGeometry ? 'geometry' : 'base');
  // Reused per-snake premium draw context. odo defaults to time × the offline
  // base speed (180 px/s) — wheels/limbs animate at constant pace, which is
  // visually correct while moving (the only state that matters in-game).
  const premOdo = t * 180;
  const premSp = n > 1
    ? Math.hypot(segsX[0] - segsX[1], segsY[0] - segsY[1]) / Math.max(1, r)
    : 0.55;
  const PCX: NeonSegCtx = { i: 0, n, r, t, odo: premOdo, sp: premSp, hi: high, look };

  // 1. Ground shadow (merged path so segments never stack)
  const so = r * 0.28;
  g.fillStyle = 'rgba(0,0,0,.26)';
  g.beginPath();
  for (let i = 0; i < n; i += 2) {
    const px = segsX[i];
    const py = segsY[i];
    if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
    const sr = hasGeometry && i > 0
      ? r * resolveTaperScale(taperStyle, i, n, customSegments ? customSegments[i % customSegments.length] : undefined)
      : r;
    g.moveTo(px + so + sr, py + so * 1.3);
    g.arc(px + so, py + so * 1.3, sr, 0, TAU);
  }
  g.fill();

  // 2. Boost glow: soft additive tube hugging body in the snake's own colors
  if (high && boosting && n > 1) {
    g.globalCompositeOperation = 'lighter';
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (let c = 0; c < n - 1; c += 4) {
      const px = segsX[c];
      const py = segsY[c];
      if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
      const e = Math.min(c + 4, n - 1);
      const pl = 0.5 + 0.5 * Math.sin(phase - c * 0.3);
      g.beginPath();
      g.moveTo(px, py);
      for (let k = c + 1; k <= e; k++) g.lineTo(segsX[k], segsY[k]);
      g.strokeStyle = sk ? neonSegHex(sk, c, t) : cols[((c / st) | 0) % cols.length];
      g.globalAlpha = 0.11 + 0.06 * pl;
      g.lineWidth = r * 3.0;
      g.stroke();
      g.globalAlpha = 0.16 + 0.08 * pl;
      g.lineWidth = r * 2.3;
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  // 3. Body segments, tail to neck
  let lastAlpha = 1;
  for (let i = n - 1; i >= 1; i--) {
    const px = segsX[i];
    const py = segsY[i];
    if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue;
    if (overlapAlpha) {
      if ((i & 1) === 1 || i <= 4) lastAlpha = overlapAlpha(px, py, r);
      g.globalAlpha = lastAlpha;
    }
    if (isPrem) {
      // Premium slice: unit-space draw (translate → rotate to travel
      // direction → scale so 1 unit = r px), exactly like the reference file.
      // segAng mirrors segAng(sg,i,n): direction from segment i+1 towards i-1.
      const ax = segsX[i - 1];
      const ay = segsY[i - 1];
      const bx = i < n - 1 ? segsX[i + 1] : px;
      const by = i < n - 1 ? segsY[i + 1] : py;
      PCX.i = i;
      PCX.n = n;
      PCX.r = r;
      g.save();
      g.translate(px, py);
      g.rotate(Math.atan2(ay - by, ax - bx));
      g.scale(r, r);
      sk!.seg!(g, PCX);
      g.restore();
      continue;
    }
    const hex = anim && sk
      ? sk.ramp![neonRampIdx(sk, i, t)]
      : cols[((i / st) | 0) % cols.length];
    if (hasGeometry) {
      const customSeg = customSegments ? customSegments[i % customSegments.length] : undefined;
      const sr = r * resolveTaperScale(taperStyle, i, n, customSeg);
      const shape = resolveBodyStyleShape(bodyStyle, i, customSeg);
      const segAng = shape === 'circle'
        ? 0
        : Math.atan2(segsY[i - 1] - py, segsX[i - 1] - px);
      drawNeonShadedGeometry(g, shape, px, py, sr, segAng, hex);
    } else {
      drawSphere(g, hex, px - r, py - r, r * 2, r * 2);
    }
  }
  g.globalAlpha = 1;

  // 4. Special animated FX (ember, bubble, snow, heart, sparkle, stars, electric)
  if (high && sk?.fx && n > 1) {
    drawNeonFx(g, segsX, segsY, n, r, sk.fx, t, view);
  }

  // 5. Head with face + eyes
  const hx = segsX[0];
  const hy = segsY[0];
  const fd = sk?.fd ?? null;
  const headScale = hasGeometry ? Math.max(1.0, resolveTaperScale(taperStyle, 0, n, customSegments?.[0])) : 1.0;
  const hr = r * headScale;
  g.globalAlpha = overlapAlpha ? overlapAlpha(hx, hy, hr) : 1;
  g.save();
  g.translate(hx, hy);
  g.rotate(headAngle);
  g.scale(hr, hr);
  if (isPrem) {
    // Premium head: the skin's own code-drawn head art replaces the sphere.
    // Eyes only when the skin defines them (cars/trains draw windshields
    // instead of eyes — matches the reference file exactly).
    PCX.i = 0;
    PCX.n = n;
    PCX.r = hr;
    sk!.headDraw!(g, PCX);
    if (sk?.eyes) drawNeonEyes(g, null, look, sk.eyes);
    g.restore();
    g.globalAlpha = 1;
    return;
  }
  if (fd?.back) fd.back(g, t);
  const headHex = anim && sk ? sk.ramp![neonRampIdx(sk, 0, t)] : (sk?.head || cols[0]);
  drawSphere(g, headHex, -1.05, -1.05, 2.1, 2.1);
  if (fd?.front) fd.front(g, t);
  drawNeonEyes(g, fd, look, sk?.eyes);
  g.restore();
  g.globalAlpha = 1;
}

// ─── Shop / Profile Live Preview Helper ─────────────────────────────────────

const _previewSegX = new Float64Array(48);
const _previewSegY = new Float64Array(48);

export function drawNeonSnakePreview(
  g: NMGfxCtx,
  skin: NeonSkinDef,
  width: number,
  height: number,
  nowMs: number,
  segmentsCount = 26,
  scale = 1,
): void {
  const n = Math.max(8, Math.min(44, segmentsCount));
  const t = nowMs * 0.004;
  const timeSec = nowMs * 0.001;
  const r = Math.min(height * 0.23, 18) * scale;
  const spanW = width * 0.72;
  const step = spanW / Math.max(1, n - 1);
  const startX = width * 0.5 + spanW * 0.42;
  const cy = height * 0.52;
  const ampBase = Math.min(height * 0.14, 10) * scale;

  for (let i = 0; i < n; i++) {
    _previewSegX[i] = startX - i * step;
    _previewSegY[i] = cy + Math.sin(t - i * 0.32) * (ampBase * (0.45 + i / n));
  }

  const headAngle = Math.cos(t) * 0.25;
  const look = Math.sin(t * 1.4) * 0.85;

  drawNeonSnake(g, {
    segsX: _previewSegX,
    segsY: _previewSegY,
    count: n,
    r,
    headAngle,
    look,
    boosting: false,
    phase: t,
    timeSec,
    highQuality: true,
    bounds: { x0: -width, y0: -height, x1: width * 2, y1: height * 2 },
    skin,
  });
}

// ============================================================================
// Native port (Skia-backed) of venom-arena-client/src/lib/snake/neon-serpents.ts
// @ web commit 474213f — verbatim logic, platform seam: neon-ctx.ts
// ============================================================================
