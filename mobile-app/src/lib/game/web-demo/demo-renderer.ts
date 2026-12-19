// ============================================================================
// Demo Skin Renderer — FAITHFUL 1:1 TypeScript port of the canvas renderer at
// https://skins-demo.trackreels.workers.dev/ (app.js).
//
// Every skin is a DemoSkinDef (demo-skins.ts). ONE renderer draws all of
// them: additive glow along the spine, palette-gradient body with scale
// ridges, one of 12 animated body patterns, the demo head (ellipse + eyes +
// optional crown), one of 6 extra layers, plus trail/death particle systems.
//
// This is what makes the in-game skins look EXACTLY like the demo — the
// atlas stamp path can only approximate static snapshots of these patterns.
//
// Coordinate spaces:
//  - Preview: CSS-pixel space (the sim lives in the canvas box).
//  - In-game: WORLD space — callers build segs/radii in world units and set
//    a translate+scale transform (see drawDemoSnakeWorld).
// ============================================================================

import type { DemoSkinDef } from './demo-skins';

const TAU = Math.PI * 2;

/**
 * Global trail-length scale (2026-09-12): the user found the demo particle
 * trails too long and asked for 1/8 of the original extent. Trail extent is
 * roughly snake speed × particle life, so we multiply every trail particle's
 * lifetime by this factor in spawnDemoTrail(). 0.125 = 1/8.
 */
const TRAIL_LEN_SCALE = 0.125;

// ─── Color helpers (verbatim port) ──────────────────────────────────────────

const RGB_CACHE: Record<string, [number, number, number]> = {};

function rgbOf(hex: string): [number, number, number] {
  const v = RGB_CACHE[hex];
  if (v) return v;
  let h = hex.charAt(0) === '#' ? hex.slice(1) : hex;
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const out: [number, number, number] = [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
  RGB_CACHE[hex] = out;
  return out;
}

const A_CACHE: Record<string, string> = {};

function withAlpha(hex: string, a: number): string {
  if (a <= 0) return 'rgba(0,0,0,0)';
  if (a > 1) a = 1;
  const q = Math.round(a * 50);
  const key = hex + '|' + q;
  const s = A_CACHE[key];
  if (s) return s;
  const c = rgbOf(hex);
  const out = `rgba(${c[0]},${c[1]},${c[2]},${(q / 50).toFixed(2)})`;
  A_CACHE[key] = out;
  return out;
}

function toHex(n: number): string {
  const s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
  return s.length < 2 ? '0' + s : s;
}

function mixHex(a: string, b: string, k: number): string {
  const c1 = rgbOf(a);
  const c2 = rgbOf(b);
  return (
    '#' +
    toHex(c1[0] + (c2[0] - c1[0]) * k) +
    toHex(c1[1] + (c2[1] - c1[1]) * k) +
    toHex(c1[2] + (c2[2] - c1[2]) * k)
  );
}

const LUTS: Record<string, string[]> = {};
const LUT_N = 40;

function lutFor(skin: DemoSkinDef): string[] {
  let l = LUTS[skin.id];
  if (l) return l;
  l = [];
  const pal = skin.palette;
  const segs = pal.length - 1;
  for (let i = 0; i < LUT_N; i++) {
    const f = (i / (LUT_N - 1)) * segs;
    const idx = Math.min(segs - 1, Math.floor(f));
    l.push(mixHex(pal[idx], pal[idx + 1], f - idx));
  }
  LUTS[skin.id] = l;
  return l;
}

function colAt(skin: DemoSkinDef, t: number): string {
  const l = lutFor(skin);
  let i = Math.round(t * (LUT_N - 1));
  if (i < 0) i = 0;
  if (i > LUT_N - 1) i = LUT_N - 1;
  return l[i];
}

function hash(i: number, seed: number): number {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function pick(arr: string[], r: number): string {
  return arr[Math.floor(r * arr.length) % arr.length];
}

// ─── Set 3 (2026-09-12): hue-cycle engine (Chroma Chameleon) ────────────────

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return '#' + toHex((r + m) * 255) + toHex((g + m) * 255) + toHex((b + m) * 255);
}

const HUE_CACHE: Record<string, string> = {};

/** Rotate a hex color's hue by `deg` degrees (cached on 2° quantization). */
function hueRotated(hex: string, deg: number): string {
  const q = Math.round(deg / 2) * 2;
  const key = hex + '|' + q;
  const hit = HUE_CACHE[key];
  if (hit) return hit;
  const [r, g, b] = rgbOf(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const out = hslToHex(h + q, s, l);
  HUE_CACHE[key] = out;
  return out;
}

/** Hue offset for demo skin hueCycle at body position t∈[0,1]. */
function hueCycleDeg(skin: DemoSkinDef, time: number, t: number): number {
  const hc = skin.hueCycle;
  if (!hc) return 0;
  return time * hc.speed + t * (hc.span || 60);
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Pt {
  x: number;
  y: number;
}

// ─── Drawing (verbatim port) ────────────────────────────────────────────────

function spinePath(ctx: Ctx2D, segs: Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(segs[0].x, segs[0].y);
  for (let i = 1; i < segs.length; i++) ctx.lineTo(segs[i].x, segs[i].y);
}

function drawGlow(ctx: Ctx2D, segs: Pt[], radii: number[], skin: DemoSkinDef, time: number, boosting?: boolean): void {
  if (!boosting) return;
  const g = skin.glow;
  const glowColor = g?.color || (skin.palette && skin.palette[0]) || '#67e8f9';
  const pulse = 1 + (g?.pulse || 0.22) * Math.sin(time * 5.0);
  const st = Math.max(0.7, g?.strength || 0.75) * pulse;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  spinePath(ctx, segs);
  ctx.lineWidth = radii[0] * 3.6;
  ctx.strokeStyle = withAlpha(glowColor, 0.13 * st);
  ctx.stroke();
  spinePath(ctx, segs);
  ctx.lineWidth = radii[0] * 2.2;
  ctx.strokeStyle = withAlpha(glowColor, 0.22 * st);
  ctx.stroke();
  ctx.restore();
}

function drawBody(
  ctx: Ctx2D,
  segs: Pt[],
  radii: number[],
  skin: DemoSkinDef,
  time: number = 0,
  overlapAlpha?: (wx: number, wy: number, wr: number) => number,
): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const n = segs.length;
  let lastAlpha = 1;
  for (let i = 0; i < n - 1; i++) {
    if (overlapAlpha && ((i & 1) === 0 || i <= 4)) {
      lastAlpha = overlapAlpha(segs[i].x, segs[i].y, radii[i]);
    }
    ctx.globalAlpha = lastAlpha;
    ctx.beginPath();
    ctx.moveTo(segs[i].x, segs[i].y);
    ctx.lineTo(segs[i + 1].x, segs[i + 1].y);
    ctx.lineWidth = radii[i] + radii[i + 1];
    /* Set 3: hueCycle skins (Chameleon) rotate the palette hue over time. */
    const base = colAt(skin, i / (n - 1));
    ctx.strokeStyle = skin.hueCycle ? hueRotated(base, hueCycleDeg(skin, time, i / (n - 1))) : base;
    ctx.stroke();
  }
  /* segment ridges, one rule for every skin: this is what reads as scales */
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 1;
  for (let j = 2; j < n - 1; j += 2) {
    if (overlapAlpha) ctx.globalAlpha = overlapAlpha(segs[j].x, segs[j].y, radii[j]);
    const tg = tangent(segs, j);
    const nx = -tg[1];
    const ny = tg[0];
    const r = radii[j] * 0.9;
    if (r < 1.2) continue;
    ctx.beginPath();
    ctx.moveTo(segs[j].x - nx * r, segs[j].y - ny * r);
    ctx.quadraticCurveTo(segs[j].x - tg[0] * r * 0.55, segs[j].y - tg[1] * r * 0.55, segs[j].x + nx * r, segs[j].y + ny * r);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function tangent(segs: Pt[], i: number): [number, number] {
  const a = segs[Math.max(0, i - 1)];
  const b = segs[Math.min(segs.length - 1, i + 1)];
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.0001) return [1, 0];
  return [dx / d, dy / d];
}

function outlinePath(ctx: Ctx2D, segs: Pt[], radii: number[]): void {
  const n = segs.length;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const tg = tangent(segs, i);
    const nx = -tg[1];
    const ny = tg[0];
    const x = segs[i].x + nx * radii[i];
    const y = segs[i].y + ny * radii[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = n - 1; i >= 0; i--) {
    const tg = tangent(segs, i);
    const nx = -tg[1];
    const ny = tg[0];
    ctx.lineTo(segs[i].x - nx * radii[i], segs[i].y - ny * radii[i]);
  }
  ctx.closePath();
}

function jagged(
  ctx: Ctx2D, ax: number, ay: number, bx: number, by: number,
  steps: number, amp: number, seed: number, color: string, w: number, alpha: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const o = (hash(i * 3.7 + seed, 1.9) - 0.5) * 2 * amp;
    ctx.lineTo(ax + dx * f + nx * o, ay + dy * f + ny * o);
  }
  ctx.lineTo(bx, by);
  ctx.strokeStyle = withAlpha(color, alpha);
  ctx.lineWidth = w;
  ctx.stroke();
}

function star4(ctx: Ctx2D, x: number, y: number, r: number, color: string, alpha: number): void {
  ctx.fillStyle = withAlpha(color, alpha);
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.3, y - r * 0.3);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r * 0.3, y + r * 0.3);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.3, y + r * 0.3);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - r * 0.3, y - r * 0.3);
  ctx.closePath();
  ctx.fill();
}

/* one switch, twelve looks */
function drawPattern(ctx: Ctx2D, segs: Pt[], radii: number[], skin: DemoSkinDef, time: number): void {
  const pat = skin.pattern;
  if (!pat) return;
  const p = pat.params || {};
  const n = segs.length;
  let i: number, tg: [number, number], nx: number, ny: number, r: number, h1: number, h2: number, x: number, y: number;
  const step: number = p.step || 1;

  switch (pat.type) {
    case 'cracks': {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineWidth = p.width;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 3.1);
        const pu = 0.3 + 0.7 * Math.abs(Math.sin(time * p.pulse + i * 0.55));
        const len = r * (0.62 + 0.5 * h1) * p.spread;
        const mo = (h1 - 0.5) * r * 0.9;
        ctx.strokeStyle = withAlpha(p.color, 0.2 + 0.6 * pu);
        ctx.beginPath();
        ctx.moveTo(segs[i].x - nx * len, segs[i].y - ny * len);
        ctx.lineTo(segs[i].x + tg[0] * mo, segs[i].y + tg[1] * mo);
        ctx.lineTo(segs[i].x + nx * len, segs[i].y + ny * len);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'facets': {
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.4) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 7.7); h2 = hash(i, 2.4);
        const off = (h1 - 0.5) * r * 0.8;
        const cx = segs[i].x + nx * off, cy = segs[i].y + ny * off;
        const wq = r * 0.62 * (0.7 + h2 * 0.6), lq = r * 0.85;
        ctx.beginPath();
        ctx.moveTo(cx + tg[0] * lq, cy + tg[1] * lq);
        ctx.lineTo(cx + nx * wq, cy + ny * wq);
        ctx.lineTo(cx - tg[0] * lq, cy - tg[1] * lq);
        ctx.lineTo(cx - nx * wq, cy - ny * wq);
        ctx.closePath();
        ctx.fillStyle = withAlpha(p.color, p.alpha * (0.45 + 0.55 * h2));
        ctx.fill();
        if (Math.sin(time * p.sparkle + i * 1.9) > 0.88) {
          star4(ctx, cx, cy, r * 0.5, '#ffffff', 0.9);
        }
      }
      break;
    }

    case 'circuit': {
      ctx.lineCap = 'butt';
      ctx.lineWidth = p.width;
      ctx.strokeStyle = p.dim;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 2.3);
        const sd = h1 > 0.5 ? 1 : -1;
        const ex = segs[i].x + nx * sd * r * 0.68, ey = segs[i].y + ny * sd * r * 0.68;
        ctx.beginPath();
        ctx.moveTo(segs[i].x, segs[i].y);
        ctx.lineTo(ex, ey);
        ctx.lineTo(ex + tg[0] * r * 0.55, ey + tg[1] * r * 0.55);
        ctx.stroke();
        if (h1 > 0.74) {
          ctx.fillStyle = p.dim;
          ctx.fillRect(ex - 1.1, ey - 1.1, 2.2, 2.2);
        }
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const headPos = (time * p.pulseSpeed) % 1.35 - 0.15;
      ctx.lineCap = 'round';
      for (i = 0; i < n - 1; i++) {
        const tt = i / (n - 1);
        const dd = tt - headPos;
        if (dd < 0 || dd > 0.16) continue;
        const kk = 1 - dd / 0.16;
        ctx.beginPath();
        ctx.moveTo(segs[i].x, segs[i].y);
        ctx.lineTo(segs[i + 1].x, segs[i + 1].y);
        ctx.lineWidth = (radii[i] + radii[i + 1]) * 0.34;
        ctx.strokeStyle = withAlpha(p.color, 0.85 * kk);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'starfield': {
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < p.stars; k++) {
          h1 = hash(i * 3 + k, 5.3); h2 = hash(i * 3 + k, 9.1);
          const oa = (h1 - 0.5) * 1.7 * r, ob = (h2 - 0.5) * 1.7 * r;
          if (Math.hypot(oa, ob) > r * 0.8) continue;
          x = segs[i].x + nx * oa + tg[0] * ob;
          y = segs[i].y + ny * oa + tg[1] * ob;
          const tw = 0.25 + 0.75 * Math.abs(Math.sin(time * p.twinkle + h1 * 9.4));
          const sz = 0.55 + h2 * 1.1;
          ctx.fillStyle = withAlpha(pick(p.colors, h2), tw);
          ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
        }
      }
      break;
    }

    case 'sheen': {
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 0; i < n - 1; i++) {
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * radii[i] * 0.42, segs[i].y + ny * radii[i] * 0.42);
        ctx.lineTo(segs[i + 1].x + nx * radii[i + 1] * 0.42, segs[i + 1].y + ny * radii[i + 1] * 0.42);
        ctx.lineWidth = radii[i] * 0.5;
        ctx.strokeStyle = withAlpha(p.shade, 0.4);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'lighter';
      const band = (time * p.speed) % 1.5 - 0.25;
      for (i = 0; i < n - 1; i++) {
        const t2 = i / (n - 1);
        const d2 = Math.abs(t2 - band);
        if (d2 > p.band) continue;
        const k2 = 1 - d2 / p.band;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.beginPath();
        ctx.moveTo(segs[i].x - nx * radii[i] * 0.3, segs[i].y - ny * radii[i] * 0.3);
        ctx.lineTo(segs[i + 1].x - nx * radii[i + 1] * 0.3, segs[i + 1].y - ny * radii[i + 1] * 0.3);
        ctx.lineWidth = (radii[i] + radii[i + 1]) * 0.5;
        ctx.strokeStyle = withAlpha(p.color, 0.75 * k2 * k2);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'mottle': {
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 4.4); h2 = hash(i, 8.8);
        const mo2 = (h1 - 0.5) * 1.15 * r;
        x = segs[i].x + nx * mo2; y = segs[i].y + ny * mo2;
        const rad = r * p.size * (0.55 + 0.9 * h2);
        ctx.beginPath();
        ctx.ellipse(x, y, rad * 1.35, rad, Math.atan2(tg[1], tg[0]), 0, TAU);
        ctx.fillStyle = withAlpha(p.color, p.alpha);
        ctx.fill();
        if (hash(i, 6.6) < p.drips * 0.3) {
          const ph = (time * 0.55 + hash(i, 1.9)) % 1;
          const dr = r * 0.34 * (1 - ph * 0.55);
          ctx.beginPath();
          ctx.arc(segs[i].x, segs[i].y + r * 0.8 + ph * r * 3.4, dr, 0, TAU);
          ctx.fillStyle = withAlpha(skin.palette[0], 0.8 * (1 - ph));
          ctx.fill();
        }
      }
      break;
    }

    case 'rgbSplit': {
      // Defensive fallbacks (2026-09-14): if params are missing, use sensible
      // defaults so the renderer never crashes on withAlpha(undefined).
      const rRate = p.rate || 14;
      const rOffset = p.offset || 2.4;
      const rSlabs = p.slabs || 3;
      const rRed = p.red || '#ff2f6e';
      const rCyan = p.cyan || '#2ff0ff';
      const jb = Math.floor(time * rRate);
      const j1 = (hash(jb, 1.3) - 0.5) * 2 * rOffset;
      const j2 = (hash(jb, 4.7) - 0.5) * 2 * rOffset;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        const sgn = pass ? -1 : 1;
        const cc = pass ? rCyan : rRed;
        ctx.strokeStyle = withAlpha(cc, 0.42);
        for (i = 0; i < n - 1; i++) {
          ctx.beginPath();
          ctx.moveTo(segs[i].x + j1 * sgn, segs[i].y + j2 * sgn * 0.5);
          ctx.lineTo(segs[i + 1].x + j1 * sgn, segs[i + 1].y + j2 * sgn * 0.5);
          ctx.lineWidth = (radii[i] + radii[i + 1]) * 0.85;
          ctx.stroke();
        }
      }
      ctx.restore();
      for (let sl = 0; sl < rSlabs; sl++) {
        h1 = hash(jb * 7 + sl, 2.2);
        if (h1 > 0.6) continue;
        const si = Math.floor(hash(jb * 7 + sl, 5.5) * (n - 2)) + 1;
        r = radii[si];
        ctx.fillStyle = withAlpha(colAt(skin, si / (n - 1)), 0.85);
        ctx.fillRect(segs[si].x - r * 1.6 + (h1 - 0.3) * 4, segs[si].y - r * 0.55, r * 3.2, r * 1.1);
      }
      break;
    }

    case 'interference': {
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 0; i < n - 1; i++) {
        const ti = i / (n - 1);
        let hue = (ti * 360 * p.bands - time * p.speed) % 360;
        if (hue < 0) hue += 360;
        ctx.beginPath();
        ctx.moveTo(segs[i].x, segs[i].y);
        ctx.lineTo(segs[i + 1].x, segs[i + 1].y);
        ctx.lineWidth = (radii[i] + radii[i + 1]) * 0.92;
        ctx.strokeStyle = `hsla(${hue.toFixed(0)},95%,${p.light}%,${p.alpha})`;
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < n - 1; i++) {
        const tb = i / (n - 1);
        const wv = Math.sin(tb * 26 - time * 3.4);
        if (wv < 0.82) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * radii[i] * 0.35, segs[i].y + ny * radii[i] * 0.35);
        ctx.lineTo(segs[i + 1].x + nx * radii[i + 1] * 0.35, segs[i + 1].y + ny * radii[i + 1] * 0.35);
        ctx.lineWidth = radii[i] * 0.5;
        ctx.strokeStyle = withAlpha('#ffffff', (wv - 0.82) * 4);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'edgeLight': {
      const lx = Math.cos(p.angle), ly = Math.sin(p.angle);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (i = 0; i < n - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(segs[i].x + lx * radii[i] * p.offset, segs[i].y + ly * radii[i] * p.offset);
        ctx.lineTo(segs[i + 1].x + lx * radii[i + 1] * p.offset, segs[i + 1].y + ly * radii[i + 1] * p.offset);
        ctx.lineWidth = Math.max(0.7, radii[i] * p.width);
        ctx.strokeStyle = withAlpha(p.color, 0.8 - 0.5 * (i / n));
        ctx.stroke();
      }
      for (i = 2; i < n - 1; i += 3) {
        if (Math.sin(time * 2.2 + i * 1.3) < 0.93) continue;
        star4(ctx, segs[i].x + lx * radii[i] * 0.6, segs[i].y + ly * radii[i] * 0.6, radii[i] * 0.7, '#ffffff', 0.8);
      }
      ctx.restore();
      break;
    }

    case 'spots': {
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 3.3); h2 = hash(i, 6.1);
        const so = (h1 - 0.5) * 1.1 * r;
        x = segs[i].x + nx * so; y = segs[i].y + ny * so;
        const br = r * p.size * (0.7 + 0.7 * h2) * (0.86 + 0.14 * Math.sin(time * p.breathe + i));
        ctx.beginPath();
        ctx.arc(x, y, br, 0, TAU);
        ctx.fillStyle = withAlpha(p.color, 0.72);
        ctx.fill();
        ctx.strokeStyle = withAlpha(p.ring, 0.45);
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      break;
    }

    case 'arcs': {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const bk = Math.floor(time * 9);
      for (i = 1; i < n - p.reach - 1; i += 2) {
        h1 = hash(i * 13 + bk, 2.9);
        if (h1 > p.chance) continue;
        const a2 = segs[i], b2 = segs[i + p.reach];
        jagged(ctx, a2.x, a2.y, b2.x, b2.y, 4, radii[i] * 1.5, h1 * 97 + bk, p.hot, p.width + 1.4, 0.35);
        jagged(ctx, a2.x, a2.y, b2.x, b2.y, 4, radii[i] * 1.5, h1 * 97 + bk, p.color, p.width * 0.5, 0.9);
      }
      ctx.restore();
      break;
    }

    case 'ermine': {
      ctx.fillStyle = p.color;
      for (i = 2; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.6) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const sd2 = i % 4 < 2 ? 1 : -1;
        const ox = segs[i].x + nx * r * 0.42 * sd2, oy = segs[i].y + ny * r * 0.42 * sd2;
        const sz2 = Math.max(0.8, r * p.size);
        ctx.beginPath();
        ctx.moveTo(ox + tg[0] * sz2 * 1.9, oy + tg[1] * sz2 * 1.9);
        ctx.lineTo(ox - nx * sz2 * 0.75, oy - ny * sz2 * 0.75);
        ctx.lineTo(ox + nx * sz2 * 0.75, oy + ny * sz2 * 0.75);
        ctx.closePath();
        ctx.fill();
        for (let d3 = -1; d3 <= 1; d3++) {
          ctx.beginPath();
          ctx.arc(ox - tg[0] * sz2 * 1.5 + nx * sz2 * 1.5 * d3, oy - tg[1] * sz2 * 1.5 + ny * sz2 * 1.5 * d3, sz2 * 0.52, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }

    // ── Set 2 (2026-09-12): pattern renderers for the 12 original skins ──

    case 'rings': {
      /* Corona bands: glowing rings wrapped around the body on a slow pulse. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i);
        const rot2 = Math.atan2(tg[1], tg[0]);
        const pu2 = 0.35 + 0.65 * Math.abs(Math.sin(time * p.pulse + i * 0.8));
        ctx.beginPath();
        ctx.ellipse(segs[i].x, segs[i].y, r * 0.34, r * 0.98, rot2, 0, TAU);
        ctx.strokeStyle = withAlpha(p.color, 0.5 * pu2);
        ctx.lineWidth = p.width;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(segs[i].x, segs[i].y, r * 0.16, r * 0.7, rot2, 0, TAU);
        ctx.strokeStyle = withAlpha(p.color, 0.28 * pu2);
        ctx.lineWidth = p.width * 0.6;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'waves': {
      /* Sine ribbons flowing along the body (bioluminescent side-waves). */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineWidth = p.width;
      const lines: number = p.lines || 1;
      for (let ln = 0; ln < lines; ln++) {
        const side = lines === 1 ? 0 : (ln === 0 ? -1 : 1);
        ctx.strokeStyle = withAlpha(ln === 0 ? p.color : (p.color2 || p.color), 0.75);
        ctx.beginPath();
        let started = false;
        for (i = 1; i < n - 1; i++) {
          r = radii[i];
          if (r < 0.8) continue;
          tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
          const ph = Math.sin(i * 0.55 - time * p.speed + ln * 2.1);
          const off = side * r * 0.45 + ph * r * p.amp;
          x = segs[i].x + nx * off; y = segs[i].y + ny * off;
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'runes': {
      /* Inscribed glyph ticks that glow and fade on a slow cycle. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.2;
      for (i = 2; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.4) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 4.9); h2 = hash(i, 8.3);
        const gl = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.6 + h1 * 6.3));
        ctx.strokeStyle = withAlpha(p.color, gl);
        const cx2 = segs[i].x + nx * (h2 - 0.5) * r * 0.7;
        const cy2 = segs[i].y + ny * (h2 - 0.5) * r * 0.7;
        const g2 = r * 0.42;
        ctx.beginPath();
        ctx.moveTo(cx2 - tg[0] * g2, cy2 - tg[1] * g2);
        ctx.lineTo(cx2 + tg[0] * g2, cy2 + tg[1] * g2);
        ctx.stroke();
        const s1 = h1 > 0.5 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(cx2 + tg[0] * g2 * 0.2 + nx * g2 * s1, cy2 + tg[1] * g2 * 0.2 + ny * g2 * s1);
        ctx.lineTo(cx2 - tg[0] * g2 * 0.5 + nx * g2 * s1 * 0.4, cy2 - tg[1] * g2 * 0.5 + ny * g2 * s1 * 0.4);
        ctx.stroke();
        if (h2 > 0.55) {
          ctx.beginPath();
          ctx.moveTo(cx2 + tg[0] * g2 * 0.1, cy2 + tg[1] * g2 * 0.1);
          ctx.lineTo(cx2 + nx * g2 * 0.55 * s1, cy2 + ny * g2 * 0.55 * s1);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'chevron': {
      /* Harsh V stripes down the body, alternating hot / cold. */
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineWidth = p.width;
      let ci = 0;
      for (i = 2; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.4) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const col2 = (ci++ % 2 === 0) ? p.color : p.dim;
        const pu2 = 0.55 + 0.45 * Math.abs(Math.sin(time * p.pulse + i * 0.7));
        ctx.strokeStyle = withAlpha(col2, pu2);
        const arm = r * 0.72;
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * arm - tg[0] * arm * 0.7, segs[i].y + ny * arm - tg[1] * arm * 0.7);
        ctx.lineTo(segs[i].x, segs[i].y);
        ctx.lineTo(segs[i].x - nx * arm - tg[0] * arm * 0.7, segs[i].y - ny * arm - tg[1] * arm * 0.7);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'scales': {
      /* Overlapping scale domes in two offset rows with a slow shimmer. */
      ctx.lineWidth = p.width;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 5.7);
        const sh = 0.35 + 0.5 * Math.abs(Math.sin(time * p.shimmer + i * 0.9));
        const rot2 = Math.atan2(tg[1], tg[0]);
        for (let sd3 = -1; sd3 <= 1; sd3 += 2) {
          ctx.beginPath();
          ctx.ellipse(
            segs[i].x + nx * r * 0.42 * sd3, segs[i].y + ny * r * 0.42 * sd3,
            r * 0.52, r * 0.34, rot2, 0, Math.PI,
          );
          ctx.strokeStyle = withAlpha(p.color, p.alpha * sh * (sd3 > 0 ? 1 : 0.65));
          ctx.stroke();
        }
      }
      break;
    }

    case 'bolt': {
      /* Lightning that runs ALONG the body with a hot core and offshoots. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const bk2 = Math.floor(time * 11);
      for (i = 1; i < n - p.reach - 1; i += 2) {
        h1 = hash(i * 17 + bk2, 6.7);
        if (h1 > p.chance) continue;
        const a4 = segs[i], b4 = segs[i + p.reach];
        jagged(ctx, a4.x, a4.y, b4.x, b4.y, 4, radii[i] * 1.9, h1 * 131 + bk2, p.hot, p.width + 1.6, 0.3);
        jagged(ctx, a4.x, a4.y, b4.x, b4.y, 4, radii[i] * 1.9, h1 * 131 + bk2, p.color, p.width * 0.5, 0.85);
        if (h1 > p.chance * 0.45) {
          /* short perpendicular offshoot at the midpoint */
          const mx = (a4.x + b4.x) / 2, my = (a4.y + b4.y) / 2;
          const dang = h1 * TAU;
          jagged(ctx, mx, my, mx + Math.cos(dang) * radii[i] * 2.2, my + Math.sin(dang) * radii[i] * 2.2, 3, 3, h1 * 57 + bk2, p.hot, p.width * 0.8, 0.6);
        }
      }
      ctx.restore();
      break;
    }

    // ── Set 3 (2026-09-12): pattern renderers for the 12 themed skins ──

    case 'sirenStrobe': {
      /* Police cruiser: red/blue lightbar strobing down the spine in
         opposite phase, plus gold badge stars on alternating flanks. */
      ctx.save();
      ctx.lineCap = 'butt';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ph = Math.floor(i / 2) % 2;
        const strobe = 0.5 + 0.5 * Math.sin(time * 9 + (ph === 0 ? 0 : Math.PI));
        ctx.strokeStyle = withAlpha(ph === 0 ? p.red : p.blue, 0.4 + 0.6 * strobe);
        ctx.lineWidth = r * 0.6;
        ctx.beginPath();
        ctx.moveTo(segs[i].x - tg[0] * r * 0.5, segs[i].y - tg[1] * r * 0.5);
        ctx.lineTo(segs[i].x + tg[0] * r * 0.5, segs[i].y + tg[1] * r * 0.5);
        ctx.stroke();
        if (i % 5 === 2) {
          const sd = (Math.floor(i / 5) % 2 === 0) ? 1 : -1;
          star4(ctx, segs[i].x + nx * r * 0.5 * sd, segs[i].y + ny * r * 0.5 * sd, Math.max(1.1, r * 0.32), p.badge, 0.95);
        }
      }
      ctx.restore();
      break;
    }

    case 'chromaSpots': {
      /* Chameleon skin cells that ride the same hue cycle as the body
         (drawBody rotates the palette; here lighter cells follow along). */
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 3.7);
        const hue = (hueCycleDeg(skin, time, i / (n - 1)) + 20) % 360;
        const cx2 = segs[i].x + nx * (h1 - 0.5) * r * 0.8;
        const cy2 = segs[i].y + ny * (h1 - 0.5) * r * 0.8;
        ctx.beginPath();
        ctx.arc(cx2, cy2, Math.max(0.9, r * 0.26 * (0.7 + h1 * 0.6)), 0, TAU);
        ctx.fillStyle = `hsla(${hue.toFixed(0)},80%,72%,0.55)`;
        ctx.fill();
        if (hash(i, 9.1) > 0.72) {
          ctx.beginPath();
          ctx.arc(cx2 + tg[0] * r * 0.4, cy2 + tg[1] * r * 0.4, Math.max(0.6, r * 0.14), 0, TAU);
          ctx.fillStyle = `hsla(${((hue + 40) % 360).toFixed(0)},85%,82%,0.6)`;
          ctx.fill();
        }
      }
      break;
    }

    case 'honeycomb': {
      /* Bee: solid black bands every few segments + gold hex cells between. */
      ctx.save();
      ctx.lineCap = 'butt';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        if (i % 6 < 2) {
          ctx.strokeStyle = withAlpha(p.band, 0.94);
          ctx.lineWidth = r * 1.96;
          ctx.beginPath();
          ctx.moveTo(segs[i].x - tg[0] * r * 0.55, segs[i].y - tg[1] * r * 0.55);
          ctx.lineTo(segs[i].x + tg[0] * r * 0.55, segs[i].y + tg[1] * r * 0.55);
          ctx.stroke();
        } else {
          h1 = hash(i, 6.1);
          const hx = segs[i].x + nx * (h1 - 0.5) * r * 0.8;
          const hy = segs[i].y + ny * (h1 - 0.5) * r * 0.8;
          const hs = Math.max(1, r * 0.26);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ha = (Math.PI / 3) * k + Math.PI / 6;
            const px2 = hx + Math.cos(ha) * hs, py2 = hy + Math.sin(ha) * hs;
            if (k === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
          }
          ctx.closePath();
          ctx.strokeStyle = withAlpha(p.cell, 0.85);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'ladybug': {
      /* Ladybug: wing-split line down the spine + big black dots per wing. */
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.strokeStyle = withAlpha(p.line, 0.85);
        ctx.lineWidth = Math.max(0.9, r * 0.16);
        ctx.beginPath();
        ctx.moveTo(segs[i].x - tg[0] * r * 0.6, segs[i].y - tg[1] * r * 0.6);
        ctx.lineTo(segs[i].x + tg[0] * r * 0.6, segs[i].y + tg[1] * r * 0.6);
        ctx.stroke();
        if (i % 3 === 0) continue;
        const sd = (Math.floor(i / 3) % 2 === 0) ? 1 : -1;
        h1 = hash(i, 4.2);
        ctx.beginPath();
        ctx.arc(
          segs[i].x + nx * r * (0.42 + 0.18 * h1) * sd,
          segs[i].y + ny * r * (0.42 + 0.18 * h1) * sd,
          Math.max(0.9, r * 0.3 * (0.75 + 0.5 * h1)), 0, TAU,
        );
        ctx.fillStyle = withAlpha(p.dot, 0.92);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'candyStripe': {
      /* Candy cane: slanted red bands crawling along the body + gloss line. */
      ctx.save();
      ctx.lineCap = 'butt';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ph = ((i * 0.9 - time * (p.flow || 1.2)) % 4 + 4) % 4;
        if (ph < 2) {
          const sl = r * 0.5;
          ctx.strokeStyle = withAlpha(p.stripe, 0.9);
          ctx.lineWidth = r * 1.94;
          ctx.beginPath();
          ctx.moveTo(segs[i].x - tg[0] * r * 0.52 + nx * sl, segs[i].y - tg[1] * r * 0.52 + ny * sl);
          ctx.lineTo(segs[i].x + tg[0] * r * 0.52 - nx * sl, segs[i].y + tg[1] * r * 0.52 - ny * sl);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = Math.max(0.7, r * 0.14);
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * r * 0.52 - tg[0] * r * 0.4, segs[i].y + ny * r * 0.52 - tg[1] * r * 0.4);
        ctx.lineTo(segs[i].x + nx * r * 0.52 + tg[0] * r * 0.4, segs[i].y + ny * r * 0.52 + tg[1] * r * 0.4);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'melonFlesh': {
      /* Watermelon slice: green rind edges, white inner rim, black seeds. */
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let sd = -1; sd <= 1; sd += 2) {
          ctx.strokeStyle = withAlpha(p.rind, 0.95);
          ctx.lineWidth = Math.max(1, r * 0.3);
          ctx.beginPath();
          ctx.moveTo(segs[i].x + nx * r * 0.88 * sd - tg[0] * r * 0.5, segs[i].y + ny * r * 0.88 * sd - tg[1] * r * 0.5);
          ctx.lineTo(segs[i].x + nx * r * 0.88 * sd + tg[0] * r * 0.5, segs[i].y + ny * r * 0.88 * sd + tg[1] * r * 0.5);
          ctx.stroke();
          ctx.strokeStyle = withAlpha(p.inner, 0.8);
          ctx.lineWidth = Math.max(0.7, r * 0.13);
          ctx.beginPath();
          ctx.moveTo(segs[i].x + nx * r * 0.6 * sd - tg[0] * r * 0.5, segs[i].y + ny * r * 0.6 * sd - tg[1] * r * 0.5);
          ctx.lineTo(segs[i].x + nx * r * 0.6 * sd + tg[0] * r * 0.5, segs[i].y + ny * r * 0.6 * sd + tg[1] * r * 0.5);
          ctx.stroke();
        }
        if (i % 2 === 0 && hash(i, 8.8) > 0.25) {
          const sd2 = hash(i, 2.2) > 0.5 ? 1 : -1;
          const rot2 = Math.atan2(tg[1], tg[0]);
          ctx.beginPath();
          ctx.ellipse(
            segs[i].x + nx * r * 0.3 * sd2, segs[i].y + ny * r * 0.3 * sd2,
            Math.max(0.8, r * 0.16), Math.max(0.5, r * 0.09), rot2, 0, TAU,
          );
          ctx.fillStyle = withAlpha(p.seed, 0.95);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'bandage': {
      /* Mummy: overlapping pale wrap strips with dark seams + gold amulets. */
      ctx.save();
      ctx.lineCap = 'butt';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 5.5);
        const sl = (h1 - 0.5) * r * 0.7;
        ctx.strokeStyle = withAlpha(p.wrap, 0.68 + 0.3 * h1);
        ctx.lineWidth = r * (1.25 + 0.55 * h1);
        ctx.beginPath();
        ctx.moveTo(segs[i].x - tg[0] * r * 0.55 + nx * sl, segs[i].y - tg[1] * r * 0.55 + ny * sl);
        ctx.lineTo(segs[i].x + tg[0] * r * 0.55 + nx * sl * 0.3, segs[i].y + tg[1] * r * 0.55 + ny * sl * 0.3);
        ctx.stroke();
        if (i % 5 === 0) {
          ctx.strokeStyle = withAlpha(p.seam, 0.75);
          ctx.lineWidth = Math.max(0.8, r * 0.18);
          ctx.beginPath();
          ctx.moveTo(segs[i].x - tg[0] * r * 0.5, segs[i].y - tg[1] * r * 0.5);
          ctx.lineTo(segs[i].x + tg[0] * r * 0.5, segs[i].y + tg[1] * r * 0.5);
          ctx.stroke();
        }
        if (i % 7 === 3) {
          star4(ctx, segs[i].x + nx * r * 0.34, segs[i].y + ny * r * 0.34, Math.max(1, r * 0.26), p.amulet, 0.9);
        }
      }
      ctx.restore();
      break;
    }

    case 'discoTiles': {
      /* Mirror ball: silver facet squares with roaming colored spotlight glints. */
      ctx.save();
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.2) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 3.3); h2 = hash(i, 7.9);
        const fx2 = segs[i].x + nx * (h1 - 0.5) * r * 0.7;
        const fy2 = segs[i].y + ny * (h1 - 0.5) * r * 0.7;
        const fs = Math.max(1.4, r * 0.5);
        ctx.save();
        ctx.translate(fx2, fy2);
        ctx.rotate(Math.atan2(tg[1], tg[0]) + (h2 - 0.5) * 0.8);
        ctx.fillStyle = `rgba(240,244,255,${(0.45 + 0.4 * h2).toFixed(2)})`;
        ctx.fillRect(-fs / 2, -fs / 2, fs, fs);
        ctx.strokeStyle = 'rgba(18,22,38,0.4)';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(-fs / 2, -fs / 2, fs, fs);
        ctx.restore();
        const glint = Math.sin(time * 2.2 + h1 * 12.6);
        if (glint > 0.72) {
          const hue = (h2 * 360 + time * 40) % 360;
          star4(ctx, fx2, fy2, fs * 0.8, `hsla(${hue.toFixed(0)},95%,72%,${Math.min(1, (glint - 0.72) * 3.4).toFixed(2)})`, 1);
        }
      }
      ctx.restore();
      break;
    }

    case 'camo': {
      /* Jungle camo: deterministic 2-lobe blobs in mixed military tones. */
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 2.9); h2 = hash(i, 6.4);
        const col = pick(p.colors, h2);
        const bx = segs[i].x + nx * (h1 - 0.5) * r * 0.9;
        const by = segs[i].y + ny * (h1 - 0.5) * r * 0.9;
        const br = r * (0.28 + 0.34 * h2);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx + tg[0] * br * 0.7, by + tg[1] * br * 0.7, br * 0.68, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'hazard': {
      /* Construction tape: solid diagonal black/amber bands + wear scuffs. */
      ctx.save();
      ctx.lineCap = 'butt';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const dark = (i % 4) < 2;
        const sl = r * 0.45;
        ctx.strokeStyle = withAlpha(dark ? p.dark : p.amber, 0.96);
        ctx.lineWidth = r * 1.94;
        ctx.beginPath();
        ctx.moveTo(segs[i].x - tg[0] * r * 0.52 + nx * sl, segs[i].y - tg[1] * r * 0.52 + ny * sl);
        ctx.lineTo(segs[i].x + tg[0] * r * 0.52 - nx * sl, segs[i].y + tg[1] * r * 0.52 - ny * sl);
        ctx.stroke();
        if (hash(i, 9.3) > 0.86) {
          ctx.strokeStyle = 'rgba(30,26,18,0.5)';
          ctx.lineWidth = Math.max(0.7, r * 0.14);
          ctx.beginPath();
          ctx.moveTo(segs[i].x - tg[0] * r * 0.45 + nx * r * 0.4, segs[i].y - tg[1] * r * 0.45 + ny * r * 0.4);
          ctx.lineTo(segs[i].x + tg[0] * r * 0.3 + nx * r * 0.4, segs[i].y + tg[1] * r * 0.3 + ny * r * 0.4);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'aurora': {
      /* Northern lights: three additive curtains flowing along the body. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const hues: number[] = p.hues || [150, 190, 280];
      for (let band = 0; band < hues.length; band++) {
        for (i = 1; i < n - 1; i++) {
          r = radii[i];
          if (r < 0.8) continue;
          tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
          const ph = Math.sin(i * 0.5 - time * p.speed + band * 2.1);
          const off = ph * r * 0.45 + (band - 1) * r * 0.3;
          const hh = hues[band] + 30 * Math.sin(time * 0.35 + i * 0.12);
          ctx.strokeStyle = `hsla(${hh.toFixed(0)},85%,65%,${(0.16 + 0.1 * Math.abs(ph)).toFixed(2)})`;
          ctx.lineWidth = r * 0.5;
          ctx.beginPath();
          ctx.moveTo(segs[i].x + nx * off, segs[i].y + ny * off);
          ctx.lineTo(segs[i + 1].x + nx * off, segs[i + 1].y + ny * off);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'sushiRoll': {
      /* Sushi cross-section: nori rim, rice grains, salmon core, sesame. */
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 1; i < n - 1; i++) {
        r = radii[i];
        if (r < 1.1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let sd = -1; sd <= 1; sd += 2) {
          ctx.strokeStyle = withAlpha(p.nori, 0.96);
          ctx.lineWidth = Math.max(1.1, r * 0.32);
          ctx.beginPath();
          ctx.moveTo(segs[i].x + nx * r * 0.84 * sd - tg[0] * r * 0.5, segs[i].y + ny * r * 0.84 * sd - tg[1] * r * 0.5);
          ctx.lineTo(segs[i].x + nx * r * 0.84 * sd + tg[0] * r * 0.5, segs[i].y + ny * r * 0.84 * sd + tg[1] * r * 0.5);
          ctx.stroke();
        }
        ctx.strokeStyle = withAlpha(p.salmon, 0.95);
        ctx.lineWidth = r * 0.42;
        ctx.beginPath();
        ctx.moveTo(segs[i].x, segs[i].y);
        ctx.lineTo(segs[i + 1].x, segs[i + 1].y);
        ctx.stroke();
        if (hash(i, 4.4) > 0.45) {
          const rot2 = Math.atan2(tg[1], tg[0]);
          ctx.beginPath();
          ctx.ellipse(
            segs[i].x + nx * (hash(i, 7.2) - 0.5) * r * 1.1,
            segs[i].y + ny * (hash(i, 7.2) - 0.5) * r * 1.1,
            Math.max(0.7, r * 0.14), Math.max(0.4, r * 0.08), rot2, 0, TAU,
          );
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.fill();
        }
        if (i % 3 === 1) {
          ctx.beginPath();
          ctx.ellipse(
            segs[i].x + tg[0] * r * 0.3, segs[i].y + tg[1] * r * 0.3,
            Math.max(0.5, r * 0.09), Math.max(0.3, r * 0.05), Math.atan2(tg[1], tg[0]) + 0.7, 0, TAU,
          );
          ctx.fillStyle = 'rgba(248,244,214,0.95)';
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    // ── Set 4 (2026-09-14): 12 NEW pattern renderers — each a distinct
    // procedural effect unavailable in Sets 1-3. Same signature + helpers. ──

    case 'fireFlicker': {
      // Inferno Wraith — vertical flame tongues licking up the body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const flick = p.speed || 3.2;
      const baseW = p.width || 2.2;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 5.7);
        // Flame height flickers per segment over time.
        const hgt = r * (0.8 + 0.65 * Math.sin(time * flick + i * 0.7 + h1 * TAU));
        // Flame tongues rise outward (perpendicular) + lean along the spine.
        const lean = Math.sin(time * 2.1 + i * 0.4) * 0.35;
        const tipX = segs[i].x + nx * hgt + tg[0] * hgt * lean;
        const tipY = segs[i].y + ny * hgt + tg[1] * hgt * lean;
        // Two flame tongues per segment for richer texture.
        for (let k = 0; k < 2; k++) {
          const off = (k === 0 ? 0.3 : -0.3) * r;
          const sx = segs[i].x + nx * off;
          const sy = segs[i].y + ny * off;
          const grad = ctx.createLinearGradient(sx, sy, tipX + nx * off * 0.4, tipY + ny * off * 0.4);
          grad.addColorStop(0, withAlpha(p.hot || '#fff3b0', 0.9));
          grad.addColorStop(0.5, withAlpha(p.color || '#ff8c1a', 0.7));
          grad.addColorStop(1, withAlpha(p.cool || '#d9470a', 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = Math.max(0.6, r * baseW * (0.6 + h1 * 0.4));
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(
            (sx + tipX) * 0.5 + nx * hgt * 0.25 * (h1 - 0.5),
            (sy + tipY) * 0.5 + ny * hgt * 0.25 * (h1 - 0.5),
            tipX + nx * off * 0.4, tipY + ny * off * 0.4,
          );
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'currentRings': {
      // Tidal Depths — concentric water ripples expanding perpendicular to spine.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const ringSpeed = p.speed || 2.2;
      const ringCount = p.rings || 3;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < ringCount; k++) {
          // Each ring on a different phase of an expanding sine wave.
          const phase = (time * ringSpeed + i * 0.5 + k / ringCount) % 1;
          const rr = r * (0.5 + phase * 1.1);
          const alpha = (1 - phase) * 0.7;
          if (alpha < 0.04) continue;
          ctx.strokeStyle = withAlpha(p.color || '#7dd3fc', alpha);
          ctx.lineWidth = Math.max(0.8, r * 0.18 * (1 - phase * 0.4));
          ctx.beginPath();
          ctx.ellipse(segs[i].x, segs[i].y, rr, rr * 0.34, Math.atan2(ny, nx), 0, TAU);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'blackHole': {
      // Void Halo — dark accretion disc + orbiting bright dots.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const discColor = p.disc || '#a855f7';
      const coreColor = p.core || '#1e1b4b';
      const dotColor = p.dot || '#f0abfc';
      // Dark core: radial gradient darkening at body center.
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        const grad = ctx.createRadialGradient(segs[i].x, segs[i].y, 0, segs[i].x, segs[i].y, r * 1.6);
        grad.addColorStop(0, withAlpha(coreColor, 0.75));
        grad.addColorStop(0.6, withAlpha(coreColor, 0.2));
        grad.addColorStop(1, withAlpha(coreColor, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(segs[i].x, segs[i].y, r * 1.6, 0, TAU);
        ctx.fill();
      }
      // Accretion disc: ellipse arcs sweeping around the body.
      for (i = 2; i < n - 1; i += 2) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const rot = Math.atan2(tg[1], tg[0]) + time * 0.4;
        ctx.strokeStyle = withAlpha(discColor, 0.5);
        ctx.lineWidth = Math.max(1.0, r * 0.22);
        ctx.beginPath();
        ctx.ellipse(segs[i].x, segs[i].y, r * 1.2, r * 0.42, rot, 0, TAU);
        ctx.stroke();
      }
      // Orbiting bright dots.
      const dotCount = p.dots || 2;
      for (i = 3; i < n - 1; i += 3) {
        r = radii[i];
        if (r < 1) continue;
        for (let k = 0; k < dotCount; k++) {
          const ang = time * 1.6 + i * 1.1 + k * (TAU / dotCount);
          const dx = segs[i].x + Math.cos(ang) * r * 1.1;
          const dy = segs[i].y + Math.sin(ang) * r * 0.42;
          star4(ctx, dx, dy, Math.max(1.2, r * 0.34), dotColor, 0.9);
        }
      }
      ctx.restore();
      break;
    }

    case 'coronaRays': {
      // Solar Flare — radiating light spokes from spine + arcing prominences.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const rayCount = p.rays || 6;
      const raySpeed = p.speed || 1.8;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const baseAng = Math.atan2(ny, nx);
        for (let k = 0; k < rayCount; k++) {
          const ang = baseAng + (k / rayCount) * TAU + time * 0.3;
          // Ray length pulses.
          const len = r * (0.6 + 0.75 * Math.abs(Math.sin(time * raySpeed + i * 0.5 + k * 1.2)));
          if (len < r * 0.2) continue;
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          const grad = ctx.createLinearGradient(
            segs[i].x + dx * r * 0.6, segs[i].y + dy * r * 0.6,
            segs[i].x + dx * (r + len), segs[i].y + dy * (r + len),
          );
          grad.addColorStop(0, withAlpha(p.hot || '#fff7ed', 0.85));
          grad.addColorStop(1, withAlpha(p.color || '#fdba74', 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = Math.max(0.9, r * 0.2);
          ctx.beginPath();
          ctx.moveTo(segs[i].x + dx * r * 0.6, segs[i].y + dy * r * 0.6);
          ctx.lineTo(segs[i].x + dx * (r + len), segs[i].y + dy * (r + len));
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'hexGrid': {
      // Hex Matrix — tessellated hexagon mesh, random hexes light up.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      const hexSize = p.size || 0.52;
      const litColor = p.lit || '#86efac';
      const dimColor = p.dim || '#22c55e';
      const litSpeed = p.speed || 4;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const hs = r * hexSize;
        // Draw 3 hexes per segment (offset perpendicular).
        for (let k = -1; k <= 1; k++) {
          const cx = segs[i].x + nx * k * hs * 1.6;
          const cy = segs[i].y + ny * k * hs * 1.6;
          const rot = Math.atan2(tg[1], tg[0]);
          // Lit state flickers per hex.
          const lit = hash(i * 7 + k * 13, 2.1) > (0.7 - 0.3 * Math.sin(time * litSpeed + i * 0.3 + k * 1.7));
          ctx.beginPath();
          for (let h = 0; h < 6; h++) {
            const a = rot + h * TAU / 6;
            const px = cx + Math.cos(a) * hs;
            const py = cy + Math.sin(a) * hs;
            if (h === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          if (lit) {
            ctx.fillStyle = withAlpha(litColor, 0.65);
            ctx.fill();
            ctx.strokeStyle = withAlpha(litColor, 0.95);
            ctx.lineWidth = Math.max(0.6, r * 0.1);
          } else {
            ctx.strokeStyle = withAlpha(dimColor, 0.45);
            ctx.lineWidth = Math.max(0.5, r * 0.08);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'glyphRain': {
      // Code Stream — falling code glyphs down each segment.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const fallSpeed = p.speed || 6;
      const glyphColor = p.color || '#10b981';
      const hotColor = p.hot || '#86efac';
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // 2 columns of glyphs per segment, one each side.
        for (let k = -1; k <= 1; k += 2) {
          const colX = segs[i].x + nx * k * r * 0.45;
          const colY = segs[i].y + ny * k * r * 0.45;
          // Each column shows a stream of glyphs cycling down.
          for (let g = 0; g < 3; g++) {
            const phase = (time * fallSpeed + i * 0.6 + k * 2 + g * 1.3) % 3;
            const yy = colY + tg[1] * r * (phase - 1.5) * 0.4;
            const xx = colX + tg[0] * r * (phase - 1.5) * 0.4;
            // Brightness: head of the stream is brighter.
            const alpha = (g === 2 ? 0.9 : 0.5);
            // Glyph: a small stroke group (0, 1, or bar).
            const gh = hash(i * 13 + g * 7 + k * 3, 4.1);
            ctx.strokeStyle = withAlpha(gh > 0.66 ? hotColor : glyphColor, alpha);
            ctx.lineWidth = Math.max(0.6, r * 0.1);
            const s = r * 0.22;
            ctx.beginPath();
            if (gh < 0.33) {
              // Vertical bar
              ctx.moveTo(xx, yy - s);
              ctx.lineTo(xx, yy + s);
            } else if (gh < 0.66) {
              // Horizontal bar
              ctx.moveTo(xx - s, yy);
              ctx.lineTo(xx + s, yy);
            } else {
              // L-shape
              ctx.moveTo(xx - s, yy - s);
              ctx.lineTo(xx, yy);
              ctx.lineTo(xx + s, yy - s);
            }
            ctx.stroke();
          }
        }
      }
      ctx.restore();
      break;
    }

    case 'helixCoil': {
      // Plasma Coil — double-helix of two glowing strands spiraling around body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const coils = p.coils || 0.6;
      const spinSpeed = p.speed || 2;
      const strand1 = p.color || '#a855f7';
      const strand2 = p.alt || '#06b6d4';
      const hotColor = p.hot || '#fde68a';
      const n2 = n;
      // Strand 1
      ctx.beginPath();
      for (i = 0; i < n2; i++) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ang = i * coils + time * spinSpeed;
        const off = Math.cos(ang) * r * 0.7;
        const px = segs[i].x + nx * off;
        const py = segs[i].y + ny * off;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = withAlpha(strand1, 0.85);
      ctx.lineWidth = Math.max(1, radii[0] * 0.18);
      ctx.stroke();
      // Strand 2 (phase-offset by PI)
      ctx.beginPath();
      for (i = 0; i < n2; i++) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ang = i * coils + time * spinSpeed + Math.PI;
        const off = Math.cos(ang) * r * 0.7;
        const px = segs[i].x + nx * off;
        const py = segs[i].y + ny * off;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = withAlpha(strand2, 0.85);
      ctx.lineWidth = Math.max(1, radii[0] * 0.18);
      ctx.stroke();
      // Rung connections between strands.
      for (i = 2; i < n2 - 1; i += 3) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ang = i * coils + time * spinSpeed;
        const off1 = Math.cos(ang) * r * 0.7;
        const off2 = Math.cos(ang + Math.PI) * r * 0.7;
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * off1, segs[i].y + ny * off1);
        ctx.lineTo(segs[i].x + nx * off2, segs[i].y + ny * off2);
        ctx.strokeStyle = withAlpha(hotColor || '#fde68a', 0.6);
        ctx.lineWidth = Math.max(0.6, r * 0.1);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'quantumDots': {
      // Quantum Foam — tiny dots flickering in/out of existence across body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const dotColor = p.color || '#818cf8';
      const hotColor = p.hot || '#e0e7ff';
      const flickerSpeed = p.speed || 6;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // Scatter ~6 dots per segment at pseudo-random positions.
        for (let k = 0; k < 6; k++) {
          const seed = i * 17.3 + k * 5.7;
          const px = segs[i].x + nx * (hash(i, seed) - 0.5) * r * 1.4;
          const py = segs[i].y + ny * (hash(i, seed + 1.1) - 0.5) * r * 1.4;
          // Flicker: probability of being visible cycles over time.
          const flicker = Math.sin(time * flickerSpeed + seed) * 0.5 + 0.5;
          if (flicker < 0.35) continue;
          const sz = Math.max(0.5, r * 0.13 * flicker);
          const isHot = hash(i, seed + 2.7) > 0.7;
          star4(ctx, px, py, sz, isHot ? hotColor : dotColor, 0.7 * flicker);
        }
      }
      ctx.restore();
      break;
    }

    case 'barkRings': {
      // Mosswood Ancient — tree-ring growth rings perpendicular to spine.
      ctx.save();
      ctx.lineCap = 'round';
      const ringColor = p.color || '#a16207';
      const darkColor = p.dark || '#422006';
      const ringStep = p.step2 || 4;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // Concentric arcs perpendicular to spine (like wood end-grain).
        for (let k = 0; k < 4; k++) {
          const rr = r * (0.3 + k * 0.22);
          if (rr < 1) continue;
          ctx.strokeStyle = withAlpha(k % 2 === 0 ? ringColor : darkColor, 0.55 - k * 0.08);
          ctx.lineWidth = Math.max(0.6, r * 0.08);
          ctx.beginPath();
          ctx.ellipse(segs[i].x, segs[i].y, rr, rr * 0.85, Math.atan2(tg[1], tg[0]), 0, TAU);
          ctx.stroke();
        }
      }
      // Vertical grain lines along the spine.
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < n - 1; i += ringStep) {
        r = radii[i];
        if (r < 1) continue;
        h1 = hash(i, 9.1);
        const side = h1 > 0.5 ? 1 : -1;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * r * 0.6 * side, segs[i].y + ny * r * 0.6 * side);
        if (i + ringStep < n) {
          tg = tangent(segs, i + ringStep); nx = -tg[1]; ny = tg[0];
          ctx.lineTo(segs[i + ringStep].x + nx * radii[i + ringStep] * 0.6 * side, segs[i + ringStep].y + ny * radii[i + ringStep] * 0.6 * side);
        }
        ctx.strokeStyle = withAlpha(ringColor, 0.3);
        ctx.lineWidth = Math.max(0.5, r * 0.05);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'crystalShards': {
      // Crystal Bloom — jagged crystalline facets growing outward, prismatic flashes.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      const shardColor = p.color || '#34d399';
      const hotColor = p.hot || '#a7f3d0';
      const facets = p.facets || 3;
      const flashSpeed = p.speed || 3;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < facets; k++) {
          const baseAng = Math.atan2(ny, nx) + (k / facets) * TAU;
          h1 = hash(i * 11 + k * 5, 3.3);
          // Shard grows outward from spine at a pseudo-random angle.
          const len = r * (0.5 + h1 * 0.7);
          const wobble = Math.sin(time * flashSpeed + i * 0.4 + k * 1.2) * 0.15;
          const ang = baseAng + wobble;
          const dx = Math.cos(ang), dy = Math.sin(ang);
          const tipX = segs[i].x + dx * (r + len);
          const tipY = segs[i].y + dy * (r + len);
          // Shard is a thin triangle (2 side points + tip).
          const perpX = -dy, perpY = dx;
          const halfW = r * 0.22;
          const sx1 = segs[i].x + dx * r * 0.7 + perpX * halfW;
          const sy1 = segs[i].y + dy * r * 0.7 + perpY * halfW;
          const sx2 = segs[i].x + dx * r * 0.7 - perpX * halfW;
          const sy2 = segs[i].y + dy * r * 0.7 - perpY * halfW;
          // Flash brightness cycles.
          const flash = Math.sin(time * flashSpeed * 1.4 + i * 0.6 + k * 2.1) * 0.5 + 0.5;
          ctx.fillStyle = withAlpha(flash > 0.7 ? hotColor : shardColor, 0.3 + flash * 0.4);
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(sx2, sy2);
          ctx.closePath();
          ctx.fill();
          // Edge highlight.
          ctx.strokeStyle = withAlpha(hotColor, 0.5 * flash);
          ctx.lineWidth = Math.max(0.4, r * 0.06);
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'coralBranches': {
      // Coral Cathedral — branching coral structures with bioluminescent tips.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const branchColor = p.color || '#f87171';
      const tipColor = p.tip || '#fecaca';
      const branchCount = p.branches || 2;
      const pulseSpeed = p.speed || 2.5;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < branchCount; k++) {
          const baseAng = Math.atan2(ny, nx) + (k - (branchCount - 1) / 2) * 0.8;
          h1 = hash(i * 9.7 + k * 4.3, 2.5);
          // Main branch grows outward.
          const len = r * (0.6 + h1 * 0.5);
          const dx = Math.cos(baseAng), dy = Math.sin(baseAng);
          const midX = segs[i].x + dx * len * 0.6;
          const midY = segs[i].y + dy * len * 0.6;
          const tipX = segs[i].x + dx * len;
          const tipY = segs[i].y + dy * len;
          // Jagged main branch.
          jagged(ctx, segs[i].x + dx * r * 0.5, segs[i].y + dy * r * 0.5, tipX, tipY, 4, r * 0.15, i * 7 + k * 3, branchColor, Math.max(0.7, r * 0.14), 0.6);
          // Side branchlets at the midpoint.
          const sideAng = baseAng + (h1 > 0.5 ? 0.7 : -0.7);
          const sdx = Math.cos(sideAng), sdy = Math.sin(sideAng);
          const sideLen = len * 0.5;
          jagged(ctx, midX, midY, midX + sdx * sideLen, midY + sdy * sideLen, 3, r * 0.1, i * 5 + k * 9 + 1, branchColor, Math.max(0.5, r * 0.1), 0.45);
          // Bioluminescent tip — pulses.
          const pulse = 0.5 + 0.5 * Math.sin(time * pulseSpeed + i * 0.7 + k * 1.4);
          star4(ctx, tipX, tipY, Math.max(1, r * 0.28 * (0.7 + pulse * 0.5)), tipColor, 0.5 + pulse * 0.4);
        }
      }
      ctx.restore();
      break;
    }

    case 'emberVeins': {
      // Ashen Wraith — glowing molten veins branching under charred surface.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const veinColor = p.color || '#f59e0b';
      const hotColor = p.hot || '#fef3c7';
      const pulseSpeed = p.speed || 1.8;
      const branchCount = p.branches || 2;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < branchCount; k++) {
          const side = k === 0 ? 1 : -1;
          h1 = hash(i * 14.1 + k * 6.7, 5.5);
          // Vein branches from spine outward in a jagged path.
          const baseAng = Math.atan2(ny, nx) + side * (0.3 + h1 * 0.4);
          const len = r * (0.7 + h1 * 0.4);
          const dx = Math.cos(baseAng), dy = Math.sin(baseAng);
          // Start just outside the body, end at the edge of visibility.
          const sx = segs[i].x + dx * r * 0.4;
          const sy = segs[i].y + dy * r * 0.4;
          const ex = segs[i].x + dx * (r + len);
          const ey = segs[i].y + dy * (r + len);
          // Pulse brightness along the vein.
          const pulse = 0.5 + 0.5 * Math.sin(time * pulseSpeed + i * 0.4 + k * 1.7);
          jagged(ctx, sx, sy, ex, ey, 5, r * 0.18, i * 11 + k * 5, hotColor, Math.max(0.7, r * 0.12), 0.4 + pulse * 0.4);
          jagged(ctx, sx, sy, ex, ey, 5, r * 0.18, i * 11 + k * 5, veinColor, Math.max(0.5, r * 0.08), 0.6);
        }
      }
      ctx.restore();
      break;
    }

    // ── Set 5 (2026-09-14): 12 NEW concept-themed premium skins — each
    // embodies a real-world thing (police, ambulance, fire truck, etc.). ──

    case 'lightbar': {
      // Police Cruiser — alternating red/blue strobing blocks down the spine.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const redColor = p.red || '#ff0000';
      const blueColor = p.blue || '#0000ff';
      const strobeSpeed = p.speed || 4;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // Alternating red/blue blocks — strobe on/off.
        const isRed = Math.floor(i / 2) % 2 === 0;
        const strobe = Math.sin(time * strobeSpeed + i * 0.5) > 0;
        if (!strobe) continue;
        const color = isRed ? redColor : blueColor;
        // Draw a filled block (rectangle) centered on the segment.
        const blockLen = r * 0.9;
        const blockW = r * 1.4;
        ctx.fillStyle = withAlpha(color, 0.85);
        ctx.beginPath();
        const cx = segs[i].x, cy = segs[i].y;
        const ang = Math.atan2(tg[1], tg[0]);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        ctx.fillRect(-blockLen / 2, -blockW / 2, blockLen, blockW);
        // Bright center highlight when strobing.
        ctx.fillStyle = withAlpha('#ffffff', 0.4);
        ctx.fillRect(-blockLen / 4, -blockW / 4, blockLen / 2, blockW / 2);
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case 'medicCross': {
      // Ambulance Rescue — white body with red cross markings.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const crossColor = p.color || '#dc2626';
      const crossSize = p.size || 0.5;
      for (i = 1; i < n - 1; i += step * 3) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const cs = r * crossSize;
        const cx = segs[i].x, cy = segs[i].y;
        const ang = Math.atan2(tg[1], tg[0]);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        // Draw a plus/cross shape (two perpendicular bars).
        ctx.fillStyle = withAlpha(crossColor, 0.9);
        ctx.fillRect(-cs * 0.15, -cs * 0.5, cs * 0.3, cs); // vertical bar
        ctx.fillRect(-cs * 0.5, -cs * 0.15, cs, cs * 0.3); // horizontal bar
        // White border around cross.
        ctx.strokeStyle = withAlpha('#ffffff', 0.6);
        ctx.lineWidth = Math.max(0.5, r * 0.06);
        ctx.strokeRect(-cs * 0.15, -cs * 0.5, cs * 0.3, cs);
        ctx.strokeRect(-cs * 0.5, -cs * 0.15, cs, cs * 0.3);
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case 'fireHose': {
      // Fire Engine — checkered caution stripe + water hose trail.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const checkColor = p.check || '#fbbf24';
      const stripeColor = p.stripe || '#ffffff';
      const checkSize = p.size || 0.35;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const ang = Math.atan2(tg[1], tg[0]);
        const cx = segs[i].x, cy = segs[i].y;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        // Checkered pattern: alternating yellow/white squares along the side.
        const checkerOn = Math.floor(i / 2) % 2 === 0;
        const cs = r * checkSize;
        const offsetY = r * 0.5;
        ctx.fillStyle = withAlpha(checkerOn ? checkColor : stripeColor, 0.75);
        ctx.fillRect(-cs / 2, offsetY - cs / 2, cs, cs);
        ctx.fillStyle = withAlpha(checkerOn ? stripeColor : checkColor, 0.75);
        ctx.fillRect(-cs / 2, -offsetY - cs / 2, cs, cs);
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case 'biohazard': {
      // Toxic Barrel — biohazard trefoil symbol, dripping.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const trefoilColor = p.color || '#84cc16';
      const dripSpeed = p.speed || 1.5;
      for (i = 1; i < n - 1; i += step * 3) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const cx = segs[i].x, cy = segs[i].y;
        const ts = r * 0.55;
        // Draw the biohazard trefoil: 3 circles arranged in a triangle.
        ctx.fillStyle = withAlpha(trefoilColor, 0.85);
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * TAU - Math.PI / 2 + time * dripSpeed * 0.3;
          const dx = Math.cos(ang) * ts * 0.5;
          const dy = Math.sin(ang) * ts * 0.5;
          ctx.beginPath();
          ctx.arc(cx + dx, cy + dy, ts * 0.3, 0, TAU);
          ctx.fill();
        }
        // Center circle.
        ctx.beginPath();
        ctx.arc(cx, cy, ts * 0.25, 0, TAU);
        ctx.fillStyle = withAlpha(trefoilColor, 0.6);
        ctx.fill();
        // Drip drops below (occasional).
        const drip = Math.sin(time * dripSpeed + i * 0.7) * 0.5 + 0.5;
        if (drip > 0.7) {
          ctx.beginPath();
          ctx.arc(cx, cy + r * 0.6 + drip * r * 0.3, ts * 0.12 * drip, 0, TAU);
          ctx.fillStyle = withAlpha(trefoilColor, 0.6 * drip);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'lightningField': {
      // Lightning Storm — lightning bolts arcing across the body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const boltColor = p.color || '#7dd3fc';
      const hotColor = p.hot || '#ffffff';
      const flashSpeed = p.speed || 5;
      for (i = 1; i < n - 2; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 7.3);
        // Flash probability cycles over time.
        const flash = Math.sin(time * flashSpeed + i * 1.3) * 0.5 + 0.5;
        if (flash < 0.55) continue;
        // Lightning bolt arcs from one side to the other.
        const side1 = h1 > 0.5 ? 1 : -1;
        const sx = segs[i].x + nx * r * 0.8 * side1;
        const sy = segs[i].y + ny * r * 0.8 * side1;
        const ex = segs[i + 1].x - nx * r * 0.8 * side1;
        const ey = segs[i + 1].y - ny * r * 0.8 * side1;
        jagged(ctx, sx, sy, ex, ey, 6, r * 0.4, i * 13, hotColor, Math.max(0.8, r * 0.12), 0.7 * flash);
        jagged(ctx, sx, sy, ex, ey, 6, r * 0.4, i * 13, boltColor, Math.max(0.5, r * 0.06), 0.5 * flash);
      }
      ctx.restore();
      break;
    }

    case 'teslaArcs': {
      // Tesla Coil — copper coils with arcing electricity.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const arcColor = p.arc || '#06b6d4';
      const hotColor = p.hot || '#ffffff';
      const arcSpeed = p.speed || 6;
      // Draw copper coil rings perpendicular to spine.
      ctx.globalCompositeOperation = 'source-over';
      const coilColor = p.coil || '#b45309';
      for (i = 2; i < n - 1; i += 4) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        ctx.strokeStyle = withAlpha(coilColor, 0.8);
        ctx.lineWidth = Math.max(1, r * 0.15);
        ctx.beginPath();
        ctx.ellipse(segs[i].x, segs[i].y, r * 0.9, r * 0.35, Math.atan2(tg[1], tg[0]), 0, TAU);
        ctx.stroke();
      }
      // Electric arcs between adjacent coils (flickering).
      ctx.globalCompositeOperation = 'lighter';
      for (i = 4; i < n - 1; i += 4) {
        r = radii[i];
        if (r < 1) continue;
        const flash = Math.sin(time * arcSpeed + i * 2.1) * 0.5 + 0.5;
        if (flash < 0.5) continue;
        h1 = hash(i, 9.1);
        const ang = h1 * TAU;
        const sx = segs[i].x + Math.cos(ang) * r * 0.9;
        const sy = segs[i].y + Math.sin(ang) * r * 0.35;
        const ex = segs[i - 4].x + Math.cos(ang) * radii[i - 4] * 0.9;
        const ey = segs[i - 4].y + Math.sin(ang) * radii[i - 4] * 0.35;
        jagged(ctx, sx, sy, ex, ey, 5, r * 0.3, i * 17, hotColor, Math.max(0.6, r * 0.08), 0.8 * flash);
        jagged(ctx, sx, sy, ex, ey, 5, r * 0.3, i * 17, arcColor, Math.max(0.4, r * 0.05), 0.5 * flash);
      }
      ctx.restore();
      break;
    }

    case 'lavaBlobs': {
      // Lava Lamp — wax blobs rising and falling in a glass body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const blobColor = p.color || '#ff6b00';
      const hotColor = p.hot || '#ffd966';
      const blobSpeed = p.speed || 1.2;
      const blobCount = p.blobs || 3;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let k = 0; k < blobCount; k++) {
          // Each blob rises and falls on its own phase.
          const phase = (time * blobSpeed + i * 0.3 + k / blobCount) % 1;
          const blobR = r * (0.3 + 0.25 * Math.sin(phase * TAU));
          // Position along the perpendicular (rises from bottom to top).
          const offsetY = r * (0.6 - phase * 1.2);
          const bx = segs[i].x + nx * offsetY;
          const by = segs[i].y + ny * offsetY;
          const alpha = Math.sin(phase * Math.PI) * 0.8;
          if (alpha < 0.05) continue;
          const grad = ctx.createRadialGradient(bx, by, 0, bx, by, blobR);
          grad.addColorStop(0, withAlpha(hotColor, alpha));
          grad.addColorStop(0.6, withAlpha(blobColor, alpha * 0.7));
          grad.addColorStop(1, withAlpha(blobColor, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(bx, by, blobR, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'gemVein': {
      // Diamond Mine — dark rock with embedded diamonds sparkling.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const gemColor = p.color || '#67e8f9';
      const hotColor = p.hot || '#ffffff';
      const sparkleSpeed = p.speed || 4;
      for (i = 1; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 4.7);
        // 2 gems per segment at pseudo-random positions.
        for (let k = 0; k < 2; k++) {
          const seed = i * 11.3 + k * 5.1;
          const offX = (hash(i, seed) - 0.5) * r * 0.8;
          const offY = (hash(i, seed + 1.1) - 0.5) * r * 0.8;
          const gx = segs[i].x + nx * offX;
          const gy = segs[i].y + ny * offY;
          const sz = Math.max(0.8, r * 0.18);
          // Sparkle intensity cycles.
          const sparkle = Math.sin(time * sparkleSpeed + seed) * 0.5 + 0.5;
          if (sparkle < 0.3) continue;
          // Diamond shape (4-point star).
          star4(ctx, gx, gy, sz * (0.7 + sparkle * 0.5), sparkle > 0.7 ? hotColor : gemColor, 0.6 + sparkle * 0.4);
        }
      }
      ctx.restore();
      break;
    }

    case 'rivetPlate': {
      // Battleship — naval gray hull with rivets.
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const rivetColor = p.rivet || '#475569';
      const plateColor = p.plate || '#64748b';
      const rivetSize = p.size || 0.12;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // Plate seam lines (horizontal bands).
        ctx.strokeStyle = withAlpha(plateColor, 0.4);
        ctx.lineWidth = Math.max(0.6, r * 0.08);
        ctx.beginPath();
        ctx.moveTo(segs[i].x + nx * r * 0.5, segs[i].y + ny * r * 0.5);
        ctx.lineTo(segs[i + 1].x + nx * radii[i + 1] * 0.5, segs[i + 1].y + ny * radii[i + 1] * 0.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(segs[i].x - nx * r * 0.5, segs[i].y - ny * r * 0.5);
        ctx.lineTo(segs[i + 1].x - nx * radii[i + 1] * 0.5, segs[i + 1].y - ny * radii[i + 1] * 0.5);
        ctx.stroke();
      }
      // Rivets at regular intervals.
      ctx.globalCompositeOperation = 'lighter';
      for (i = 2; i < n - 1; i += 3) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        for (let side = -1; side <= 1; side += 2) {
          const rv = r * rivetSize;
          const rx = segs[i].x + nx * r * 0.55 * side;
          const ry = segs[i].y + ny * r * 0.55 * side;
          ctx.beginPath();
          ctx.arc(rx, ry, rv, 0, TAU);
          ctx.fillStyle = withAlpha(rivetColor, 0.8);
          ctx.fill();
          // Highlight.
          ctx.beginPath();
          ctx.arc(rx - rv * 0.3, ry - rv * 0.3, rv * 0.4, 0, TAU);
          ctx.fillStyle = withAlpha('#ffffff', 0.3);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'sandSwirl': {
      // Sandstorm — swirling tan/orange sand across the body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sandColor = p.color || '#d4a373';
      const hotColor = p.hot || '#fef3c7';
      const swirlSpeed = p.speed || 2;
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        // Swirling sand streaks — sine-wave offset perpendicular to spine.
        const swirl = Math.sin(time * swirlSpeed + i * 0.4) * r * 0.5;
        const streakLen = r * 0.6;
        const ang = Math.atan2(tg[1], tg[0]);
        const cx = segs[i].x + nx * swirl;
        const cy = segs[i].y + ny * swirl;
        ctx.strokeStyle = withAlpha(sandColor, 0.5);
        ctx.lineWidth = Math.max(0.6, r * 0.1);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * streakLen, cy + Math.sin(ang) * streakLen);
        ctx.lineTo(cx - Math.cos(ang) * streakLen, cy - Math.sin(ang) * streakLen);
        ctx.stroke();
        // Bright sand grains (dots).
        h1 = hash(i, 3.7);
        if (h1 > 0.6) {
          ctx.beginPath();
          ctx.arc(cx + nx * h1 * r * 0.7, cy + ny * h1 * r * 0.7, Math.max(0.5, r * 0.06), 0, TAU);
          ctx.fillStyle = withAlpha(hotColor, 0.7);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'iceCliff': {
      // Glacier — blue ice cliff with deep cracks and frost.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const crackColor = p.color || '#bae6fd';
      const deepColor = p.deep || '#0c4a6e';
      const frostColor = p.frost || '#ffffff';
      for (i = 0; i < n - 1; i += step) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        h1 = hash(i, 6.1);
        // Deep cracks — jagged lines running across the body.
        const crackOn = h1 > 0.4;
        if (crackOn) {
          const sx = segs[i].x + nx * r * 0.7;
          const sy = segs[i].y + ny * r * 0.7;
          const ex = segs[i].x - nx * r * 0.7;
          const ey = segs[i].y - ny * r * 0.7;
          jagged(ctx, sx, sy, ex, ey, 4, r * 0.2, i * 9, crackColor, Math.max(0.6, r * 0.08), 0.6);
          jagged(ctx, sx, sy, ex, ey, 4, r * 0.2, i * 9, deepColor, Math.max(0.4, r * 0.05), 0.4);
        }
        // Frost highlights (random sparkles).
        if (h1 > 0.75) {
          star4(ctx, segs[i].x + nx * h1 * r * 0.5, segs[i].y + ny * h1 * r * 0.5, Math.max(0.8, r * 0.12), frostColor, 0.7);
        }
      }
      ctx.restore();
      break;
    }

    // ── Set 6 (2026-09-14): 4 new vehicle-themed pattern renderers. ──

    case 'racingStripe': {
      // Race Car — twin white racing stripes down the center of the body.
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const stripeColor = p.color || '#ffffff';
      const stripeW = p.width || 0.2;
      // Two parallel stripes along the spine, offset perpendicular.
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        for (i = 0; i < n; i++) {
          r = radii[i];
          if (r < 1) continue;
          tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
          const px = segs[i].x + nx * r * stripeW * side;
          const py = segs[i].y + ny * r * stripeW * side;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = withAlpha(stripeColor, 0.9);
        ctx.lineWidth = Math.max(1, radii[0] * 0.15);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'portholes': {
      // Submarine — circular glowing portholes along the body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const portholeColor = p.color || '#fde047';
      const glowColor = p.glow || '#fef9c3';
      const pSize = p.size || 0.3;
      for (i = 2; i < n - 1; i += 3) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const pR = r * pSize;
        const cx = segs[i].x, cy = segs[i].y;
        // Outer glow.
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pR * 1.8);
        grad.addColorStop(0, withAlpha(glowColor, 0.6));
        grad.addColorStop(0.5, withAlpha(portholeColor, 0.3));
        grad.addColorStop(1, withAlpha(portholeColor, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, pR * 1.8, 0, TAU);
        ctx.fill();
        // Porthole ring (dark border).
        ctx.strokeStyle = withAlpha('#1e293b', 0.8);
        ctx.lineWidth = Math.max(0.8, pR * 0.2);
        ctx.beginPath();
        ctx.arc(cx, cy, pR, 0, TAU);
        ctx.stroke();
        // Glowing center.
        ctx.fillStyle = withAlpha(glowColor, 0.85);
        ctx.beginPath();
        ctx.arc(cx, cy, pR * 0.7, 0, TAU);
        ctx.fill();
        // Bright highlight.
        ctx.fillStyle = withAlpha('#ffffff', 0.5);
        ctx.beginPath();
        ctx.arc(cx - pR * 0.2, cy - pR * 0.2, pR * 0.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'rotorBlades': {
      // Helicopter — spinning rotor blades on top of the body.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const bladeColor = p.blade || '#1e293b';
      const tipColor = p.color || '#84cc16';
      const spinSpeed = p.speed || 8;
      for (i = 1; i < n - 1; i += 2) {
        r = radii[i];
        if (r < 1) continue;
        tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
        const cx = segs[i].x, cy = segs[i].y;
        // Rotor mast (small post on top).
        const mastX = cx + nx * r * 0.8;
        const mastY = cy + ny * r * 0.8;
        ctx.strokeStyle = withAlpha(bladeColor, 0.7);
        ctx.lineWidth = Math.max(0.8, r * 0.08);
        ctx.beginPath();
        ctx.moveTo(cx + nx * r * 0.3, cy + ny * r * 0.3);
        ctx.lineTo(mastX, mastY);
        ctx.stroke();
        // Spinning blades — 2 blades rotating fast (motion blur effect).
        const ang = time * spinSpeed + i * 0.5;
        const bladeLen = r * 0.9;
        for (let b = 0; b < 2; b++) {
          const ba = ang + b * Math.PI;
          const dx = Math.cos(ba), dy = Math.sin(ba);
          // Blade line.
          ctx.strokeStyle = withAlpha(bladeColor, 0.5);
          ctx.lineWidth = Math.max(0.6, r * 0.06);
          ctx.beginPath();
          ctx.moveTo(mastX - dx * bladeLen, mastY - dy * bladeLen);
          ctx.lineTo(mastX + dx * bladeLen, mastY + dy * bladeLen);
          ctx.stroke();
          // Bright tip.
          star4(ctx, mastX + dx * bladeLen, mastY + dy * bladeLen, Math.max(0.8, r * 0.1), tipColor, 0.7);
        }
      }
      ctx.restore();
      break;
    }

    case 'tankTreads': {
      // Tank — tread marks rolling along the body.
      ctx.save();
      const treadColor = p.tread || '#1a2e05';
      const plateColor = p.color || '#365314';
      const rollSpeed = p.speed || 3;
      // Rolling tread blocks along both sides of the body.
      for (let side = -1; side <= 1; side += 2) {
        for (i = 0; i < n - 1; i += step) {
          r = radii[i];
          if (r < 1) continue;
          tg = tangent(segs, i); nx = -tg[1]; ny = tg[0];
          // Tread block position — rolls backward over time.
          const phase = (i / 2 + time * rollSpeed) % 1;
          if (phase > 0.5) continue; // Gap between tread blocks.
          const cx = segs[i].x + nx * r * 0.85 * side;
          const cy = segs[i].y + ny * r * 0.85 * side;
          const ang = Math.atan2(tg[1], tg[0]);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ang);
          // Tread block (small rectangle).
          const bw = r * 0.3, bh = r * 0.25;
          ctx.fillStyle = withAlpha(treadColor, 0.8);
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
          // Highlight on top edge.
          ctx.fillStyle = withAlpha(plateColor, 0.5);
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh * 0.3);
          ctx.restore();
        }
      }
      ctx.restore();
      break;
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawHead(
  ctx: Ctx2D,
  segs: Pt[],
  radii: number[],
  skin: DemoSkinDef,
  time: number,
  skipEyes?: boolean,
  overlapAlpha?: (wx: number, wy: number, wr: number) => number,
): void {
  const h = segs[0];
  const tg = tangent(segs, 0);
  const nx = -tg[1], ny = tg[0];
  const r = radii[0] * 1.14;
  ctx.save();
  if (overlapAlpha) ctx.globalAlpha = overlapAlpha(h.x, h.y, radii[0]);
  ctx.beginPath();
  ctx.ellipse(h.x, h.y, r * 1.18, r, Math.atan2(tg[1], tg[0]), 0, TAU);
  ctx.fillStyle = skin.hueCycle ? hueRotated(colAt(skin, 0), hueCycleDeg(skin, time, 0)) : colAt(skin, 0);
  ctx.fill();

  // RESPONSIVE EYES FIX (2026-09-14): when skipEyes is true (in-game path),
  // the caller overlays drawResponsiveEyes (mouse-tracking, blinking, boost-
  // dilated) on top in screen space. Skip the static demo eyes so they don't
  // peek through behind the responsive overlay.
  if (!skipEyes) {
    const ex = h.x + tg[0] * r * 0.32, ey = h.y + tg[1] * r * 0.32;
    const eo = r * 0.5, er = Math.max(1.2, r * 0.3), pr = Math.max(0.6, er * 0.52);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.arc(ex + nx * eo * s, ey + ny * eo * s, er, 0, TAU);
      ctx.fillStyle = '#fbfdff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + nx * eo * s + tg[0] * er * 0.32, ey + ny * eo * s + tg[1] * er * 0.32, pr, 0, TAU);
      ctx.fillStyle = '#0a0d12';
      ctx.fill();
    }
  }

  const pp = skin.pattern && skin.pattern.params ? skin.pattern.params : {};
  if (pp.headMark === 'crown') {
    /* the crown sits behind the eyes so both stay readable */
    const bx = h.x - tg[0] * r * 1.0, by = h.y - tg[1] * r * 1.0;
    const lift = 1 + 0.08 * Math.sin(time * 2.4);
    ctx.fillStyle = pp.crown;
    ctx.beginPath();
    for (let c = -1; c <= 1; c++) {
      const px = bx + nx * r * 0.58 * c, py = by + ny * r * 0.58 * c;
      ctx.moveTo(px - nx * r * 0.25, py - ny * r * 0.25);
      ctx.lineTo(px + tg[0] * r * 0.6 * lift, py + tg[1] * r * 0.6 * lift);
      ctx.lineTo(px + nx * r * 0.25, py + ny * r * 0.25);
      ctx.closePath();
    }
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bx + nx * r * 0.8, by + ny * r * 0.8);
    ctx.lineTo(bx - nx * r * 0.8, by - ny * r * 0.8);
    ctx.strokeStyle = pp.crown;
    ctx.lineWidth = Math.max(1.1, r * 0.24);
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawExtra(ctx: Ctx2D, segs: Pt[], radii: number[], skin: DemoSkinDef, time: number): void {
  const ex = skin.extra;
  if (!ex) return;
  const p = ex.params || {};
  const head = segs[0];
  let i: number, x: number, y: number;
  ctx.save();
  switch (ex.type) {
    case 'heatShimmer': {
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < p.rings; i++) {
        const ph = (time * p.speed + i / p.rings) % 1;
        ctx.beginPath();
        ctx.arc(head.x, head.y, radii[0] * (1.5 + ph * 3.4), 0, TAU);
        ctx.strokeStyle = withAlpha(p.color, 0.24 * (1 - ph));
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      break;
    }
    case 'orbit': {
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < 6; i++) {
        const a = time * p.speed - i * 0.12;
        x = head.x + Math.cos(a) * radii[0] * p.radius * 1.7;
        y = head.y + Math.sin(a) * radii[0] * p.radius;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.7, 1.9 - i * 0.25), 0, TAU);
        ctx.fillStyle = withAlpha(p.color, 0.85 - i * 0.13);
        ctx.fill();
      }
      break;
    }
    case 'scanlines': {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (i = 0; i < segs.length; i++) {
        if (segs[i].x - radii[i] < x0) x0 = segs[i].x - radii[i];
        if (segs[i].y - radii[i] < y0) y0 = segs[i].y - radii[i];
        if (segs[i].x + radii[i] > x1) x1 = segs[i].x + radii[i];
        if (segs[i].y + radii[i] > y1) y1 = segs[i].y + radii[i];
      }
      outlinePath(ctx, segs, radii);
      ctx.clip();
      const fl = 0.55 + 0.45 * Math.sin(time * p.flicker);
      ctx.fillStyle = withAlpha('#9adcff', p.alpha * fl);
      const shift = (time * 22) % p.gap;
      for (y = y0 + shift; y < y1; y += p.gap) ctx.fillRect(x0, y, x1 - x0, 1.2);
      break;
    }
    case 'halo': {
      ctx.globalCompositeOperation = 'lighter';
      /* optional hue base (Set 2): skins can pin the halo color (e.g. amber)
       * instead of starting from red; existing defs are unaffected. */
      const hue = (((p.hue || 0) + time * p.hueSpeed) % 360 + 360) % 360;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      spinePath(ctx, segs);
      ctx.lineWidth = radii[0] * p.width;
      ctx.strokeStyle = `hsla(${hue.toFixed(0)},95%,68%,${p.alpha})`;
      ctx.stroke();
      spinePath(ctx, segs);
      ctx.lineWidth = radii[0] * p.width * 0.6;
      ctx.strokeStyle = `hsla(${((hue + 140) % 360).toFixed(0)},95%,68%,${p.alpha})`;
      ctx.stroke();
      break;
    }
    case 'field': {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const bk = Math.floor(time * 7);
      for (i = 0; i < p.count; i++) {
        const h1 = hash(bk * 5 + i, 3.7);
        const si = Math.floor(h1 * (segs.length - 2)) + 1;
        const ang = hash(bk * 5 + i, 8.2) * TAU;
        const a3 = segs[si];
        jagged(ctx, a3.x, a3.y, a3.x + Math.cos(ang) * p.reach, a3.y + Math.sin(ang) * p.reach, 3, 4, h1 * 31 + bk, p.color, 1.1, 0.7);
      }
      break;
    }
    case 'dust': {
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < 10; i++) {
        const si2 = (i * 3 + 1) % segs.length;
        const d1 = hash(i, 2.2), d2 = hash(i, 7.4);
        const ph2 = (time * 0.35 + d1) % 1;
        const an2 = d2 * TAU;
        const dd = radii[si2] * (1.5 + ph2 * 2.4);
        star4(ctx, segs[si2].x + Math.cos(an2) * dd, segs[si2].y + Math.sin(an2) * dd, p.size, p.color, Math.sin(ph2 * Math.PI) * 0.85);
      }
      break;
    }
    case 'aura': {
      /* Set 2: rotating dashed blade-circle orbiting the head (Neon Ronin). */
      ctx.globalCompositeOperation = 'lighter';
      const rr = radii[0] * p.radius * 1.9;
      ctx.beginPath();
      ctx.arc(head.x, head.y, rr, time * p.speed, time * p.speed + TAU * 0.72);
      ctx.strokeStyle = withAlpha(p.color, 0.75);
      ctx.lineWidth = p.width;
      ctx.setLineDash([rr * 0.16, rr * 0.09]);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
  }
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
}

// ─── Particles (verbatim port) ──────────────────────────────────────────────

interface DemoPart {
  x: number; y: number; vx: number; vy: number; g: number;
  drag: number;
  r: number; grow: number; life: number; max: number;
  color?: string; shape: string;
  rot: number; vr: number; a0: number;
  add: boolean; hue?: number;
}

/** Per-snake/per-sim FX state: trail particles + death flash. */
export interface DemoFxState {
  parts: DemoPart[];
  maxParts: number;
  trailAcc: number;
  flash: number;
  flashR: number;
  flashCol: string;
}

export function createDemoFxState(maxParts = 160): DemoFxState {
  return { parts: [], maxParts, trailAcc: 0, flash: 0, flashR: 0, flashCol: '#ffffff' };
}

function addPart(s: DemoFxState, o: Partial<DemoPart> & { x: number; y: number; life: number }): void {
  if (s.parts.length >= s.maxParts) return;
  s.parts.push({
    x: o.x, y: o.y,
    vx: o.vx || 0, vy: o.vy || 0, g: o.g || 0,
    drag: o.drag === undefined ? 1 : o.drag,
    r: o.r || 2, grow: o.grow || 0, life: o.life, max: o.life,
    color: o.color || '#ffffff', shape: o.shape || 'dot',
    rot: o.rot || 0, vr: o.vr || 0, a0: o.a0 === undefined ? 1 : o.a0,
    add: o.add !== false, hue: o.hue,
  });
}

function spawnDemoTrail(s: DemoFxState, skin: DemoSkinDef, dt: number, pt: Pt, pr: number): void {
  const tr = skin.trail;
  if (!tr) return;
  const p = tr.params;
  s.trailAcc += (p.rate || 10) * dt;
  let guard = 0;
  while (s.trailAcc >= 1 && guard++ < 6) {
    s.trailAcc -= 1;
    const rx = pt.x + (Math.random() - 0.5) * pr * 1.7;
    const ry = pt.y + (Math.random() - 0.5) * pr * 1.7;
    const c: string = p.colors ? pick(p.colors, Math.random()) : '#ffffff';
    /* 2026-09-12 tuning: user wants the trail 1/8 of its original length —
       visual extent = snake speed × particle life, so scale life ×0.125. */
    const life = p.life * TRAIL_LEN_SCALE * (0.7 + Math.random() * 0.6);
    switch (tr.type) {
      case 'embers':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 22, vy: -p.rise * (0.5 + Math.random() * 0.8), g: -14, drag: 0.985, r: p.size * (0.5 + Math.random() * 0.7), color: c, life, shape: 'dot' });
        break;
      case 'frost':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: (Math.random() - 0.5) * p.drift, r: p.size * (0.6 + Math.random() * 0.7), color: c, life, shape: 'cross', rot: Math.random() * TAU, vr: 0.7 });
        break;
      case 'dataPulse':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: (Math.random() - 0.5) * p.drift, r: p.size * (0.6 + Math.random() * 0.6), color: c, life, shape: 'square' });
        break;
      case 'nebula':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, r: p.size * (0.6 + Math.random() * 0.7), grow: p.grow, color: c, life, shape: 'blob', a0: 0.28 });
        break;
      case 'flakes':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 26, vy: -8 - Math.random() * 14, g: p.gravity, r: p.size * (0.6 + Math.random() * 0.7), color: c, life, shape: 'shard', rot: Math.random() * TAU, vr: (Math.random() - 0.5) * p.spin, add: false });
        break;
      case 'acid':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 14, vy: Math.random() * 10, g: p.gravity, drag: 0.99, r: p.size * (0.5 + Math.random() * 0.8), color: c, life, shape: 'dot' });
        break;
      case 'artifacts':
        addPart(s, { x: rx + (Math.random() - 0.5) * 10, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: 0, r: p.size * (0.5 + Math.random()), color: c, life, shape: 'slab' });
        break;
      case 'spectrum':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: (Math.random() - 0.5) * p.drift, r: p.size * (0.6 + Math.random() * 0.6), life, shape: 'ring', hue: (performance.now() / 1000 * p.hueSpeed) % 360, a0: 0.8 });
        break;
      case 'smoke':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 10, vy: -6 - Math.random() * 8, r: p.size * (0.5 + Math.random() * 0.6), grow: p.grow, color: c, life, shape: 'blob', a0: 0.3, add: false });
        break;
      case 'bubbles':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 12, vy: -p.rise * (0.4 + Math.random() * 0.7), drag: 0.995, r: p.size * (0.4 + Math.random() * 0.9), color: c, life, shape: 'bubble', add: false, a0: 0.85 });
        break;
      case 'sparks':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 70, vy: (Math.random() - 0.5) * 70, g: p.gravity, drag: 0.94, r: p.size, color: c, life, shape: 'spark' });
        break;
      case 'goldDust':
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: -(Math.random() * p.drift * 0.6), r: p.size * (0.6 + Math.random() * 0.8), color: c, life, shape: 'star', rot: Math.random() * TAU, vr: 1.2 });
        break;
      // ── Set 2 (2026-09-12): trails for the 12 original skins ──
      case 'wisps':
        /* rising ghost-flame blobs — brighter than smoke, additive */
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * 10, vy: -p.rise * (0.4 + Math.random() * 0.7), g: -8, drag: 0.99, r: p.size * (0.5 + Math.random() * 0.6), grow: p.grow, color: c, life, shape: 'blob', a0: 0.34 });
        break;
      case 'motes':
        /* lazy drifting glow dots — slow ambient sparkle */
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift, vy: (Math.random() - 0.5) * p.drift, drag: 1, r: p.size * (0.5 + Math.random() * 0.7), color: c, life, shape: 'dot', a0: 0.85 });
        break;
      case 'petals':
        /* tumbling petals — sway sideways while drifting down */
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * p.drift - 6, vy: -6 - Math.random() * 8, g: 26, drag: 0.99, r: p.size * (0.6 + Math.random() * 0.6), color: c, life, shape: 'petal', rot: Math.random() * TAU, vr: 1.6 + Math.random(), add: false, a0: 0.95 });
        break;
      // ── Set 3 (2026-09-12): strobing red/blue siren bits ──
      case 'siren': {
        const ph3 = Math.floor(performance.now() / 170) % (p.colors ? p.colors.length : 2);
        addPart(s, { x: rx, y: ry, vx: (Math.random() - 0.5) * (p.drift || 8), vy: (Math.random() - 0.5) * (p.drift || 8), drag: 0.99, r: p.size * (0.6 + Math.random() * 0.7), color: p.colors ? p.colors[ph3] : '#ffffff', life, shape: 'dot', a0: 0.95 });
        break;
      }
    }
  }
}

function updateDemoParts(s: DemoFxState, dt: number): void {
  const arr = s.parts;
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i];
    p.life -= dt;
    if (p.life <= 0) { arr[i] = arr[arr.length - 1]; arr.pop(); continue; }
    p.vy += p.g * dt;
    p.vx *= p.drag; p.vy *= p.drag;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.r += p.grow * dt;
    p.rot += p.vr * dt;
  }
  if (s.flash > 0) {
    s.flash -= dt * 2.2;
    s.flashR += dt * 320;
  }
}

function drawParts(ctx: Ctx2D, s: DemoFxState): void {
  const arr = s.parts;
  if (!arr.length && s.flash <= 0) return;
  let mode = 'source-over';
  ctx.save();
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    const want = p.add ? 'lighter' : 'source-over';
    if (want !== mode) { ctx.globalCompositeOperation = want; mode = want; }
    let a = (p.life / p.max) * p.a0;
    if (a > 1) a = 1;
    const col = p.hue !== undefined
      ? `hsla(${p.hue.toFixed(0)},95%,65%,${a.toFixed(2)})`
      : withAlpha(p.color || '#ffffff', a);
    switch (p.shape) {
      case 'square':
        ctx.fillStyle = col;
        ctx.fillRect(p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
        break;
      case 'slab':
        ctx.fillStyle = col;
        ctx.fillRect(p.x - p.r * 1.6, p.y - p.r * 0.35, p.r * 3.2, p.r * 0.7);
        break;
      case 'cross':
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x - p.r, p.y); ctx.lineTo(p.x + p.r, p.y);
        ctx.moveTo(p.x, p.y - p.r); ctx.lineTo(p.x, p.y + p.r);
        ctx.stroke();
        break;
      case 'shard':
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, -p.r); ctx.lineTo(p.r * 0.6, p.r * 0.7); ctx.lineTo(-p.r * 0.5, p.r * 0.4);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        break;
      case 'coin':
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * Math.abs(Math.cos(p.rot)) + 0.4, p.r, 0, 0, TAU);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
        break;
      case 'bubble':
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x - p.r * 0.32, p.y - p.r * 0.32, p.r * 0.24, 0, TAU);
        ctx.fillStyle = col; ctx.fill();
        break;
      case 'ring':
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        break;
      case 'blob':
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
        break;
      case 'spark': {
        const sl = Math.hypot(p.vx, p.vy) * 0.035;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(0.8, p.r * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.02 * (1 + sl), p.y - p.vy * 0.02 * (1 + sl));
        ctx.stroke();
        break;
      }
      case 'star':
        star4(ctx, p.x, p.y, p.r, p.color || '#ffffff', a);
        break;
      case 'petal':
        /* Set 2: tumbling petal — soft rotated ellipse */
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 0.78, p.r * 0.4, 0, 0, TAU);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
        break;
      default:
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
  }
  if (s.flash > 0) {
    if (mode !== 'lighter') ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = withAlpha(s.flashCol, Math.max(0, s.flash) * 0.5);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc((s as any).deathX || 0, (s as any).deathY || 0, s.flashR, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// ─── Mini simulation (verbatim port of the demo's wander sim) ───────────────

export interface DemoSim {
  w: number; h: number;
  x: number; y: number; ang: number;
  baseR: number; segCount: number; segSpace: number;
  speed: number; turn: number; wigFreq: number; wigAmp: number;
  phase: number; t: number;
  hist: Pt[];
}

export function createDemoSim(
  w: number, h: number,
  cfg?: { baseR?: number; segCount?: number; segSpace?: number; speed?: number; turn?: number; wigFreq?: number; wigAmp?: number },
): DemoSim {
  const s: DemoSim = {
    w, h,
    x: w * 0.5, y: h * 0.5, ang: Math.random() * TAU,
    baseR: cfg?.baseR ?? 5.4,
    segCount: cfg?.segCount ?? 26,
    segSpace: cfg?.segSpace ?? 4.3,
    speed: cfg?.speed ?? 66,
    turn: cfg?.turn ?? 3.4,
    wigFreq: cfg?.wigFreq ?? 6.4,
    wigAmp: cfg?.wigAmp ?? 0.34,
    phase: Math.random() * 10,
    t: 0,
    hist: [],
  };
  for (let i = 0; i < 3; i++) s.hist.push({ x: s.x, y: s.y });
  return s;
}

function needLen(s: DemoSim): number {
  return s.segCount * s.segSpace + 10;
}

export function stepDemoSim(s: DemoSim, dt: number): void {
  s.t += dt;
  const tx = s.w * 0.5 + Math.cos(s.t * 0.85 + s.phase) * s.w * 0.29;
  const ty = s.h * 0.5 + Math.sin(s.t * 1.31 + s.phase * 1.7) * s.h * 0.27;

  const pad = s.baseR * 3.2;
  const cx = Math.max(pad, Math.min(s.w - pad, tx));
  const cy = Math.max(pad, Math.min(s.h - pad, ty));

  const want = Math.atan2(cy - s.y, cx - s.x);
  let diff = want - s.ang;
  while (diff > Math.PI) diff -= TAU;
  while (diff < -Math.PI) diff += TAU;
  const maxTurn = s.turn * dt;
  if (diff > maxTurn) diff = maxTurn;
  if (diff < -maxTurn) diff = -maxTurn;
  s.ang += diff;

  const mv = s.ang + Math.sin(s.t * s.wigFreq + s.phase) * s.wigAmp;
  s.x += Math.cos(mv) * s.speed * dt;
  s.y += Math.sin(mv) * s.speed * dt;

  const b = s.baseR * 1.2;
  if (s.x < b) { s.x = b; s.ang = Math.PI - s.ang; }
  if (s.x > s.w - b) { s.x = s.w - b; s.ang = Math.PI - s.ang; }
  if (s.y < b) { s.y = b; s.ang = -s.ang; }
  if (s.y > s.h - b) { s.y = s.h - b; s.ang = -s.ang; }

  const h = s.hist;
  h.unshift({ x: s.x, y: s.y });
  const want2 = needLen(s);
  let acc = 0;
  for (let k = 1; k < h.length; k++) {
    acc += Math.hypot(h[k].x - h[k - 1].x, h[k].y - h[k - 1].y);
    if (acc > want2) { h.length = k + 1; break; }
  }
  if (h.length > 400) h.length = 400;
}

export function sampleDemoSpine(s: DemoSim): Pt[] {
  const h = s.hist;
  const n = s.segCount;
  const space = s.segSpace;
  const out: Pt[] = [{ x: h[0].x, y: h[0].y }];
  let need = space, acc = 0;
  for (let i = 1; i < h.length && out.length < n; i++) {
    const a = h[i - 1], b = h[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const seg = Math.hypot(dx, dy);
    if (seg <= 0.0001) continue;
    while (acc + seg >= need && out.length < n) {
      const f = (need - acc) / seg;
      out.push({ x: a.x + dx * f, y: a.y + dy * f });
      need += space;
    }
    acc += seg;
  }
  while (out.length < n) {
    const last = out[out.length - 1];
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

function demoRadiiFor(s: DemoSim, n: number): number[] {
  return demoRadiiArray(n, s.baseR);
}

/** Demo body taper: head at baseR → tail at 0.28 × baseR. */
export function demoRadiiArray(n: number, baseR: number): number[] {
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    // UNIFORM BODY (2026-09-14): premium skins had a tapered body (full at
    // head, 28% at tail). User requested uniform body for all premium skins
    // to match free preset skins which draw uniform circle segments. The
    // head (drawHead) still uses radii[0] * 1.14 so the head is slightly
    // larger than the body — normal for a snake.
    out[i] = baseR;
  }
  return out;
}

// ─── Public composite renderers ─────────────────────────────────────────────

/**
 * Full demo pipeline for a preview sim (demo "tile" mode): trail → parts →
 * glow → body → pattern → head → extra. All in the sim's local pixel space.
 */
export function renderDemoSimFrame(
  ctx: Ctx2D, sim: DemoSim, skin: DemoSkinDef, fx: DemoFxState, timeSec: number, dt: number, skipEyes?: boolean,
): void {
  stepDemoSim(sim, dt);
  const segs = sampleDemoSpine(sim);
  const radii = demoRadiiFor(sim, segs.length);
  const tail = segs[segs.length - 2] || segs[0];
  spawnDemoTrail(fx, skin, dt, tail, radii[radii.length - 2] || 2);
  updateDemoParts(fx, dt);
  drawParts(ctx, fx);
  drawGlow(ctx, segs, radii, skin, timeSec, false);
  drawBody(ctx, segs, radii, skin, timeSec);
  drawPattern(ctx, segs, radii, skin, timeSec);
  drawHead(ctx, segs, radii, skin, timeSec, skipEyes);
  drawExtra(ctx, segs, radii, skin, timeSec);
}

/**
 * In-game draw for one demo-skinned snake. Caller supplies the walked spine
 * in WORLD coordinates (segs[0] = head), radii in world units, and the
 * world→screen transform (screen = world*zoom + [ox, oy]). Trail particles
 * live in world space inside `fx` so camera motion never smears them.
 */
export function drawDemoSnakeWorld(
  ctx: CanvasRenderingContext2D,
  skin: DemoSkinDef,
  fx: DemoFxState,
  segs: Pt[],
  radii: number[],
  timeSec: number,
  dt: number,
  zoom: number,
  ox: number,
  oy: number,
  skipEyes?: boolean,
  boosting?: boolean,
  overlapAlpha?: (wx: number, wy: number, wr: number) => number,
): void {
  const tail = segs[segs.length - 1] || segs[0];
  spawnDemoTrail(fx, skin, dt, tail, radii[radii.length - 1] || 2);
  updateDemoParts(fx, dt);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(zoom, zoom);
  drawParts(ctx, fx);
  drawGlow(ctx, segs, radii, skin, timeSec, boosting);
  drawBody(ctx, segs, radii, skin, timeSec, overlapAlpha);
  drawPattern(ctx, segs, radii, skin, timeSec);
  drawHead(ctx, segs, radii, skin, timeSec, skipEyes, overlapAlpha);
  drawExtra(ctx, segs, radii, skin, timeSec);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

