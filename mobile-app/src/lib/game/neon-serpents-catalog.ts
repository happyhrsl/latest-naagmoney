// @ts-nocheck
/* eslint-disable */
// ============================================================================
// Neon Serpents skin catalog — NATIVE PORT of the website's CURRENT catalog
// (venom-arena-client/src/lib/snake/neon-serpents-catalog.js @ HEAD, the 924-skin
// set). Skin definitions + draw code are verbatim from the website; the only
// changes are the Skia seam: the canvas sprite factory (createElement/getContext
// -> getNMSpriteFactory().createSurface; return canvas -> return surface.finish()),
// 9-arg drawImage -> blitSprite, measureText -> textWidthOf. skTex's tail
// self-copy runs on a 2nd surface (finished NMSprite is immutable). Heads draw
// inline on the live ctx (no sprite). Regenerate by re-running the seam transform
// on the website catalog; do not hand-edit skin art.
// ============================================================================
import { getNMSpriteFactory } from './neon-ctx';
import type { NMGfxCtx, NMSprite } from './neon-ctx';

const ALL_500_SKINS = (() => {
// ============================================================================
// Neon Serpents 500 Bespoke Craft Engine
// Provides anatomical animal heads, continuous tube patterns, multi-role
// convoys, articulated limbs/wings, and expressive animated eyes/tails.
// ============================================================================
const TAU = Math.PI * 2;
const PI = Math.PI;
const BX = -0.32;

function hsh(a) {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function tri(x) {
  x = x - Math.floor(x);
  return x < 0.5 ? x * 2 : 2 - x * 2;
}

function pm(n, m) {
  return ((n % m) + m) % m;
}

function rgbOf(h) {
  if (!h || h[0] !== '#') return [200, 200, 220];
  let hex = h.slice(1);
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(h, t, f) {
  const a = rgbOf(h);
  const b = t === 'w' ? [255, 255, 255] : [0, 0, 0];
  return 'rgb(' +
    Math.round(a[0] + (b[0] - a[0]) * f) + ',' +
    Math.round(a[1] + (b[1] - a[1]) * f) + ',' +
    Math.round(a[2] + (b[2] - a[2]) * f) + ')';
}

function lerpC(a, b, t) {
  const x = rgbOf(a), y = rgbOf(b);
  return 'rgb(' +
    Math.round(x[0] + (y[0] - x[0]) * t) + ',' +
    Math.round(x[1] + (y[1] - x[1]) * t) + ',' +
    Math.round(x[2] + (y[2] - x[2]) * t) + ')';
}

function C(g, x, y, r, f, s, lw) {
  g.beginPath();
  g.arc(x, y, Math.max(0.008, r), 0, TAU);
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.055; g.stroke(); }
}

function E(g, x, y, rx, ry, rot, f, s, lw) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.008, rx), Math.max(0.008, ry), rot || 0, 0, TAU);
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.055; g.stroke(); }
}

function RR(g, x, y, w, h, rad, f, s, lw) {
  const x0 = x - w / 2, y0 = y - h / 2;
  const r = Math.min(rad || 0, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  g.moveTo(x0 + r, y0);
  g.lineTo(x0 + w - r, y0);
  g.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  g.lineTo(x0 + w, y0 + h - r);
  g.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  g.lineTo(x0 + r, y0 + h);
  g.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  g.lineTo(x0, y0 + r);
  g.quadraticCurveTo(x0, y0, x0 + r, y0);
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.055; g.stroke(); }
}

function P(g, pts, f, s, lw) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.055; g.lineJoin = 'round'; g.stroke(); }
}

function L(g, pts, s, lw) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.strokeStyle = s;
  g.lineWidth = lw || 0.07;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}

function STAR(g, x, y, n, ro, ri, rot, f, s, lw) {
  g.beginPath();
  for (let k = 0; k < n * 2; k++) {
    const a = (rot || 0) + (k * PI) / n;
    const r = k % 2 ? ri : ro;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.05; g.lineJoin = 'round'; g.stroke(); }
}

function POLY(g, x, y, n, r, rot, f, s, lw) {
  g.beginPath();
  for (let k = 0; k < n; k++) {
    const a = (rot || 0) + (k * TAU) / n;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = lw || 0.055; g.lineJoin = 'round'; g.stroke(); }
}

function heartP(g, x, y, sc, rot, f, s, lw) {
  g.save();
  g.translate(x, y);
  g.rotate(rot || 0);
  g.scale(sc, sc);
  g.beginPath();
  g.moveTo(0, 0.9);
  g.bezierCurveTo(-1.3, 0.1, -0.9, -0.9, 0, -0.35);
  g.bezierCurveTo(0.9, -0.9, 1.3, 0.1, 0, 0.9);
  g.closePath();
  if (f) { g.fillStyle = f; g.fill(); }
  if (s) { g.strokeStyle = s; g.lineWidth = (lw || 0.08) / Math.max(0.2, sc); g.stroke(); }
  g.restore();
}

function star4(g, x, y, sz, f) {
  if (f) g.fillStyle = f;
  g.beginPath();
  g.moveTo(x, y - sz);
  g.quadraticCurveTo(x, y, x + sz, y);
  g.quadraticCurveTo(x, y, x, y + sz);
  g.quadraticCurveTo(x, y, x - sz, y);
  g.quadraticCurveTo(x, y, x, y - sz);
  g.fill();
}

function SH(g, x, y, w, h) {
  g.fillStyle = 'rgba(255,255,255,0.20)';
  g.fillRect(x - w / 2, y - h / 2, w, h * 0.34);
  g.fillStyle = 'rgba(0,0,0,0.24)';
  g.fillRect(x - w / 2, y + h * 0.18, w, h * 0.32);
}

function sheen(g, x, y, rx, ry, a) {
  E(g, x, y, rx, ry, -0.35, 'rgba(255,255,255,' + (a || 0.25) + ')');
}

function perOv(g, c, p, ph, cb) {
  const sp = c.sp || 0.55;
  const lo = c.i * sp - 0.1, hi = c.i * sp + 0.75;
  for (let j = Math.floor((lo - ph) / p); j <= Math.ceil((hi - ph) / p); j++) {
    const a = j * p + ph, x = c.i * sp - a;
    if (x > -0.72 && x < 0.12) cb(g, x, j, a);
  }
}

/* ============================================================================
 * CONTINUOUS TUBE SEGMENT PAINTER
 * Draws seamless body columns (scales, stripes, fur, circuits, water, wood...)
 * ============================================================================ */
function tubeSeg(g, c, W, baseCol, drawPattern, opts) {
  opts = opts || {};
  const f = c.n > 8 ? c.i / c.n : 0;
  const taper = f > 0.78 ? Math.max(0.36, 1 - ((f - 0.78) / 0.22) * 0.64) : 1;
  const w = (W || 0.9) * taper;
  const x0 = -0.66, xw = 0.70;
  if (opts.back) opts.back(g, c, w);

  g.save();
  g.beginPath();
  g.rect(x0, -w, xw, w * 2);
  g.clip();
  g.fillStyle = baseCol;
  g.fillRect(x0, -w, xw, w * 2);
  if (drawPattern) drawPattern(g, c, w, x0, xw);
  // Cylindrical depth shading
  g.fillStyle = 'rgba(255,255,255,' + (opts.topGl ?? 0.22) + ')';
  g.fillRect(x0, -w, xw, w * 0.48);
  g.fillStyle = 'rgba(0,0,0,' + (opts.botSh ?? 0.26) + ')';
  g.fillRect(x0, w * 0.44, xw, w * 0.56);
  g.restore();

  // Crisp top & bottom body contour lines
  g.fillStyle = opts.edgeCol || 'rgba(0,0,0,0.44)';
  g.fillRect(x0, -w - 0.03, xw, 0.06);
  g.fillRect(x0, w - 0.03, xw, 0.06);

  if (opts.front) opts.front(g, c, w);
}

/* ============================================================================
 * EXPRESSIVE EYE PAIR PAINTER (tracks c.look, blinks/animates on c.t)
 * ============================================================================ */
function eyePair(g, c, style, opts) {
  opts = opts || {};
  const t = c.t || 0, seed = c.seed || 0.5;
  const ex = opts.ex ?? 0.28, ey = opts.ey ?? 0.44, er = opts.er ?? 0.28;
  const look = c.look || 0, cl = Math.cos(look * 1.1), sl = Math.sin(look * 1.1);
  const col = opts.col || '#fbbf24';
  const blink = !opts.noBlink && Math.sin(t * 2.1 + seed * 11) > 0.94;

  for (let sd = -1; sd <= 1; sd += 2) {
    const px = ex, py = ey * sd;
    if (blink) {
      L(g, [px - er * 0.65, py, px + er * 0.65, py], '#111827', er * 0.36);
      continue;
    }
    if (style === 'slit' || style === 'cat' || style === 'reptile') {
      C(g, px, py, er * 1.08, '#111827');
      C(g, px, py, er * 0.92, col);
      E(g, px + cl * er * 0.24, py + sl * er * 0.24, er * 0.24, er * 0.78, 0, '#09090b');
      C(g, px - er * 0.28, py - er * 0.28, er * 0.22, 'rgba(255,255,255,0.9)');
    } else if (style === 'fierce') {
      C(g, px, py, er * 1.05, '#fff', '#111827', 0.06);
      C(g, px + cl * er * 0.28, py + sl * er * 0.28, er * 0.62, col);
      C(g, px + cl * er * 0.32, py + sl * er * 0.32, er * 0.32, '#09090b');
      C(g, px - er * 0.22, py - er * 0.26, er * 0.2, '#fff');
      L(g, [px - er * 0.6, py - sd * er * 0.85, px + er * 0.85, py - sd * er * 0.25], '#111827', er * 0.34);
    } else if (style === 'glow') {
      const pu = 0.78 + 0.22 * Math.sin(t * 6 + sd);
      C(g, px, py, er * 1.25, 'rgba(0,0,0,0.65)');
      C(g, px, py, er * 0.95 * pu, col);
      C(g, px + cl * er * 0.22, py + sl * er * 0.22, er * 0.42, '#fff');
    } else if (style === 'owl') {
      C(g, px, py, er * 1.22, opts.ring || '#fef3c7', '#111827', 0.06);
      C(g, px, py, er * 0.92, col);
      C(g, px + cl * er * 0.22, py + sl * er * 0.22, er * 0.48, '#09090b');
      C(g, px - er * 0.24, py - er * 0.28, er * 0.24, '#fff');
    } else if (style === 'bug') {
      E(g, px, py, er * 1.15, er * 0.82, sd * 0.35, col, '#111827', 0.06);
      for (let q = -1; q <= 1; q++) C(g, px + q * er * 0.28, py - sd * er * 0.15, er * 0.16, 'rgba(255,255,255,0.45)');
    } else if (style === 'kawaii') {
      C(g, px, py, er * 1.05, '#0f172a');
      C(g, px + cl * er * 0.2, py + sl * er * 0.2 - er * 0.15, er * 0.4, '#fff');
      C(g, px - er * 0.25, py + er * 0.28, er * 0.18, 'rgba(255,255,255,0.85)');
      C(g, px - 0.1, py + sd * (er * 1.35), er * 0.55, 'rgba(255,110,150,0.45)');
    } else if (style === 'robot') {
      RR(g, px, py, er * 1.6, er * 1.4, er * 0.35, '#090d16', col, 0.06);
      C(g, px + cl * er * 0.25, py + sl * er * 0.25, er * 0.46, col);
      C(g, px + cl * er * 0.25, py + sl * er * 0.25, er * 0.2, '#fff');
    } else if (style === 'socket') {
      C(g, px, py, er * 1.05, '#09090b');
      C(g, px + cl * er * 0.3, py + sl * er * 0.3, er * 0.36, col);
    } else if (style === 'happy') {
      g.beginPath();
      g.arc(px, py, er * 0.72, -1.1, 1.1);
      g.lineWidth = er * 0.34;
      g.strokeStyle = opts.col || '#18181b';
      g.lineCap = 'round';
      g.stroke();
    } else if (style === 'star') {
      C(g, px, py, er * 1.05, '#111827');
      STAR(g, px, py, 5, er * 0.92, er * 0.42, t * 1.4 * sd, col, '#fff', 0.03);
    } else if (style === 'heart') {
      heartP(g, px, py, er * 0.9, -PI / 2, col, '#111827', 0.06);
    } else if (style === 'spiral') {
      C(g, px, py, er * 1.05, '#fff', '#18181b', 0.05);
      g.save();
      g.translate(px, py);
      g.rotate(t * 5 * sd);
      const pts = [];
      for (let k = 0; k < 18; k++) {
        const a = k * 0.55, r = (k / 18) * er * 0.85;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      L(g, pts, col, 0.055);
      g.restore();
    } else if (style === 'sunglass') {
      RR(g, px, py, er * 1.9, er * 1.7, er * 0.35, '#09090b', col, 0.06);
      L(g, [px - er * 0.4, py - er * 0.45, px + er * 0.45, py + er * 0.35], 'rgba(255,255,255,0.55)', 0.06);
    } else {
      // 'round' expressive iris + pupil
      C(g, px, py, er * 1.05, '#fff', '#111827', 0.065);
      C(g, px + cl * er * 0.28, py + sl * er * 0.28, er * 0.6, col);
      C(g, px + cl * er * 0.32, py + sl * er * 0.32, er * 0.34, '#09090b');
      C(g, px - er * 0.22, py - er * 0.26, er * 0.22, 'rgba(255,255,255,0.92)');
    }
  }
}

/* ============================================================================
 * REAL ANIMAL & CREATURE ANATOMICAL HEAD PAINTER
 * Draws true ears, horns, antlers, muzzles, snouts, noses, whiskers, fangs, beaks
 * ============================================================================ */
function beastHead(g, c, cfg) {
  const t = c.t || 0, dk = cfg.dk || mix(cfg.col, 'k', 0.48), earW = Math.sin(t * 4.2 + (c.seed || 0)) * 0.04;
  const sdArr = [-1, 1];

  // 1. Back ears / antlers / horns / mane / crests (drawn behind cranium)
  if (cfg.mane) {
    const sway = Math.sin(t * 3.2) * 0.06;
    STAR(g, -0.18, 0, cfg.maneN || 14, cfg.maneR || 1.56, 1.05, sway, cfg.mane, dk, 0.05);
  }
  if (cfg.frill) {
    const fl = 1 + 0.08 * Math.sin(t * 5);
    E(g, -0.28, 0, 0.78, 1.45 * fl, 0, cfg.frill, dk, 0.06);
    if (cfg.frillIn) E(g, -0.25, 0, 0.55, 1.15 * fl, 0, cfg.frillIn);
  }

  for (const sd of sdArr) {
    const ec = cfg.earCol || cfg.col, ei = cfg.earIn || '#fda4af';
    if (cfg.ears === 'cat') {
      P(g, [-0.15, sd * 0.55, -0.68 + earW, sd * 1.18, 0.28, sd * 0.88], ec, dk, 0.06);
      P(g, [-0.12, sd * 0.66, -0.48 + earW, sd * 1.02, 0.16, sd * 0.84], ei);
    } else if (cfg.ears === 'lynx') {
      P(g, [-0.15, sd * 0.55, -0.78 + earW, sd * 1.24, 0.25, sd * 0.88], ec, dk, 0.06);
      P(g, [-0.15, sd * 0.68, -0.56 + earW, sd * 1.04, 0.14, sd * 0.84], ei);
      L(g, [-0.78 + earW, sd * 1.24, -1.1 + earW, sd * 1.48], cfg.tuftCol || '#18181b', 0.09);
    } else if (cfg.ears === 'caracal') {
      P(g, [-0.1, sd * 0.55, -0.82 + earW, sd * 1.28, 0.22, sd * 0.85], ec, dk, 0.06);
      P(g, [-0.5, sd * 1.0, -1.25 + earW, sd * 1.68, -0.28, sd * 1.22], '#18181b');
    } else if (cfg.ears === 'wolf') {
      P(g, [-0.25, sd * 0.58, -0.95 + earW, sd * 1.26, 0.18, sd * 0.82], ec, dk, 0.06);
      P(g, [-0.24, sd * 0.68, -0.74 + earW, sd * 1.08, 0.08, sd * 0.80], ei);
    } else if (cfg.ears === 'fox') {
      P(g, [-0.18, sd * 0.52, -0.92 + earW, sd * 1.32, 0.26, sd * 0.86], ec, dk, 0.06);
      P(g, [-0.45, sd * 0.92, -0.92 + earW, sd * 1.32, -0.22, sd * 1.12], '#18181b');
      P(g, [-0.18, sd * 0.65, -0.64 + earW, sd * 1.08, 0.14, sd * 0.82], ei);
    } else if (cfg.ears === 'bear') {
      C(g, -0.22 + earW, sd * 0.92, 0.34, ec, dk, 0.06);
      C(g, -0.18 + earW, sd * 0.92, 0.17, ei);
    } else if (cfg.ears === 'hyena') {
      E(g, -0.28 + earW, sd * 0.98, 0.36, 0.28, sd * 0.35, ec, dk, 0.06);
      E(g, -0.22 + earW, sd * 0.96, 0.2, 0.15, sd * 0.35, '#27272a');
    } else if (cfg.ears === 'rabbit') {
      E(g, -0.92, sd * 0.42, 0.88, 0.22, sd * (0.16 + earW), ec, dk, 0.05);
      E(g, -0.92, sd * 0.42, 0.64, 0.11, sd * (0.16 + earW), ei);
    } else if (cfg.ears === 'bat') {
      P(g, [-0.1, sd * 0.5, -1.05, sd * 1.35, -0.5, sd * 0.72, 0.18, sd * 0.85], ec, dk, 0.06);
    } else if (cfg.ears === 'moose') {
      P(g, [-0.1, sd * 0.7, -0.55, sd * 1.35, -0.25, sd * 1.65, 0.25, sd * 1.55, 0.45, sd * 1.25, 0.1, sd * 0.85], cfg.hornCol || '#d6d3d1', dk, 0.05);
      E(g, -0.25, sd * 0.82, 0.28, 0.14, sd * 0.3, ec, dk, 0.04);
    } else if (cfg.ears === 'stag') {
      L(g, [-0.15, sd * 0.65, -0.65, sd * 1.25, -1.05, sd * 1.55], cfg.hornCol || '#fef3c7', 0.1);
      L(g, [-0.45, sd * 1.0, -0.2, sd * 1.42], cfg.hornCol || '#fef3c7', 0.07);
      L(g, [-0.75, sd * 1.32, -0.55, sd * 1.68], cfg.hornCol || '#fef3c7', 0.06);
    }

    // Horns (on head sides/forehead)
    if (cfg.horns === 'bull') {
      g.beginPath();
      g.moveTo(0.05, sd * 0.72);
      g.quadraticCurveTo(0.45, sd * 1.52, 1.15, sd * 1.12);
      g.quadraticCurveTo(0.45, sd * 1.08, -0.15, sd * 0.6);
      g.closePath();
      g.fillStyle = cfg.hornCol || '#fef3c7'; g.fill();
      g.strokeStyle = dk; g.lineWidth = 0.055; g.stroke();
    } else if (cfg.horns === 'dragon') {
      g.beginPath();
      g.moveTo(-0.1, sd * 0.55);
      g.quadraticCurveTo(-0.95, sd * 1.28, -1.55, sd * 0.95);
      g.quadraticCurveTo(-0.95, sd * 0.85, -0.45, sd * 0.38);
      g.closePath();
      g.fillStyle = cfg.hornCol || '#fef3c7'; g.fill();
      g.strokeStyle = dk; g.lineWidth = 0.05; g.stroke();
    } else if (cfg.horns === 'ram') {
      E(g, -0.25, sd * 0.95, 0.48, 0.38, sd * 0.3, cfg.hornCol || '#d97706', dk, 0.06);
      C(g, -0.25, sd * 0.98, 0.16, dk);
    } else if (cfg.horns === 'hercules') {
      // Giant beetle mandibles/pincers
      g.beginPath();
      g.moveTo(0.55, sd * 0.42);
      g.quadraticCurveTo(1.55, sd * 0.68, 1.85, sd * 0.12);
      g.quadraticCurveTo(1.35, sd * 0.35, 0.65, sd * 0.18);
      g.closePath();
      g.fillStyle = cfg.hornCol || '#18181b'; g.fill();
    }
  }

  // 2. Cranium shape
  const cType = cfg.cranium || 'feline';
  if (cType === 'feline' || cType === 'bear') {
    E(g, 0.02, 0, 1.04, 1.0, 0, cfg.col, dk, 0.07);
  } else if (cType === 'canine' || cType === 'fox') {
    P(g, [-0.95, -0.68, 0.15, -0.92, 1.28, -0.24, 1.28, 0.24, 0.15, 0.92, -0.95, 0.68], cfg.col, dk, 0.07);
  } else if (cType === 'rhino') {
    RR(g, 0.12, 0, 2.25, 1.56, 0.48, cfg.col, dk, 0.07);
    // Ear cups
    for (const sd of sdArr) E(g, -0.58, sd * 0.85, 0.26, 0.16, sd * 0.4, cfg.col, dk, 0.05);
  } else if (cType === 'boar' || cType === 'bovine') {
    P(g, [-0.92, -0.78, 0.35, -0.88, 1.32, -0.44, 1.32, 0.44, 0.35, 0.88, -0.92, 0.78], cfg.col, dk, 0.07);
  } else if (cType === 'bird') {
    E(g, -0.05, 0, 0.95, 0.88, 0, cfg.col, dk, 0.07);
    if (cfg.crestCol) {
      for (let k = 0; k < 3; k++) P(g, [-0.45 - k * 0.18, (k - 1) * 0.18, -1.18 - k * 0.1, (k - 1) * 0.36, -0.45, (k - 1) * 0.06], cfg.crestCol);
    }
  } else if (cType === 'croc') {
    P(g, [-0.95, -0.65, 0.15, -0.82, 1.52, -0.32, 1.62, 0, 1.52, 0.32, 0.15, 0.82, -0.95, 0.65], cfg.col, dk, 0.07);
    for (let k = 0; k < 4; k++) {
      const tx = 0.55 + k * 0.24;
      P(g, [tx, -0.55 + k * 0.07, tx + 0.12, -0.72 + k * 0.06, tx + 0.2, -0.5 + k * 0.07], '#fef3c7');
      P(g, [tx, 0.55 - k * 0.07, tx + 0.12, 0.72 - k * 0.06, tx + 0.2, 0.5 - k * 0.07], '#fef3c7');
    }
  } else if (cType === 'lizard' || cType === 'dragon') {
    P(g, [-1.05, -0.58, -0.1, -0.95, 1.35, -0.28, 1.48, 0, 1.35, 0.28, -0.1, 0.95, -1.05, 0.58], cfg.col, dk, 0.07);
  } else if (cType === 'shark') {
    P(g, [-0.95, -0.76, 0.25, -0.88, 1.55, 0, 0.25, 0.88, -0.95, 0.76], cfg.col, dk, 0.07);
    for (const sd of sdArr) {
      for (let k = 0; k < 3; k++) L(g, [-0.3 - k * 0.16, sd * 0.55, -0.42 - k * 0.16, sd * 0.78], dk, 0.05);
    }
  } else if (cType === 'whale') {
    E(g, 0.12, 0, 1.28, 0.96, 0, cfg.col, dk, 0.07);
  } else if (cType === 'mantis') {
    P(g, [-0.72, 0, 0.08, -1.02, 1.15, -0.34, 1.15, 0.34, 0.08, 1.02], cfg.col, dk, 0.07);
  } else if (cType === 'beetle') {
    E(g, -0.05, 0, 1.05, 0.94, 0, cfg.col, dk, 0.07);
    if (cfg.rhinoHorn) {
      P(g, [0.55, -0.22, 1.72, 0, 0.55, 0.22], cfg.hornCol || '#18181b', dk, 0.05);
    }
  } else {
    C(g, 0, 0, 1.02, cfg.col, dk, 0.07);
  }

  // 3. Facial coat markings (before eyes/muzzle)
  const mk = cfg.markings;
  if (mk === 'tiger_stripes') {
    for (const sd of sdArr) {
      L(g, [-0.35, sd * 0.32, 0.05, sd * 0.55], cfg.markCol || '#18181b', 0.09);
      L(g, [-0.52, sd * 0.52, -0.1, sd * 0.78], cfg.markCol || '#18181b', 0.08);
      L(g, [0.4, sd * 0.78, 0.65, sd * 0.58], cfg.markCol || '#18181b', 0.07);
    }
    L(g, [-0.55, 0, -0.1, 0], cfg.markCol || '#18181b', 0.09);
  } else if (mk === 'cheetah_tears') {
    for (const sd of sdArr) {
      L(g, [0.35, sd * 0.44, 0.92, sd * 0.16], '#18181b', 0.11);
      C(g, -0.25, sd * 0.3, 0.09, '#18181b');
      C(g, -0.45, sd * 0.55, 0.08, '#18181b');
    }
  } else if (mk === 'leopard_spots') {
    for (const sd of sdArr) {
      C(g, -0.25, sd * 0.25, 0.11, null, cfg.markCol || '#334155', 0.06);
      C(g, -0.48, sd * 0.55, 0.1, cfg.markCol || '#334155');
      C(g, 0.05, sd * 0.78, 0.09, cfg.markCol || '#334155');
    }
  } else if (mk === 'badger_stripe') {
    RR(g, 0.05, 0, 1.85, 0.46, 0.2, '#f8fafc');
    for (const sd of sdArr) L(g, [-0.55, sd * 0.42, 0.85, sd * 0.26], '#18181b', 0.22);
  } else if (mk === 'fox_cheeks') {
    E(g, 0.68, 0, 0.52, 0.46, 0, cfg.markCol || '#f8fafc');
    for (const sd of sdArr) C(g, 0.36, sd * 0.66, 0.28, cfg.markCol || '#f8fafc');
  } else if (mk === 'orca_patch') {
    for (const sd of sdArr) E(g, 0.12, sd * 0.55, 0.36, 0.16, sd * 0.25, '#f8fafc');
  } else if (mk === 'wolverine_mask') {
    for (const sd of sdArr) P(g, [-0.2, sd * 0.2, 0.65, sd * 0.72, 0.85, sd * 0.35], cfg.markCol || '#d97706');
  } else if (mk === 'clown_bands') {
    RR(g, 0.1, 0, 0.34, 1.88, 0.1, '#f8fafc', '#18181b', 0.06);
  }

  // 4. Muzzle, snout, beaks, tusks, fangs, whiskers
  const mz = cfg.muzzle;
  const mzCol = cfg.muzCol || '#fef3c7';
  if (mz === 'feline' || mz === 'bear') {
    E(g, 0.72, 0, 0.36, 0.42, 0, mzCol);
    for (const sd of sdArr) C(g, 0.76, sd * 0.18, 0.17, mzCol);
    if (mz === 'feline') {
      P(g, [0.92, -0.13, 0.92, 0.13, 1.08, 0], cfg.noseCol || '#fb7185');
    } else {
      E(g, 1.0, 0, 0.13, 0.17, 0, cfg.noseCol || '#18181b');
    }
    L(g, [0.92, 0, 0.82, -0.14], '#27272a', 0.045);
    L(g, [0.92, 0, 0.82, 0.14], '#27272a', 0.045);
  } else if (mz === 'canine') {
    E(g, 0.82, 0, 0.44, 0.3, 0, mzCol);
    C(g, 1.24, 0, 0.13, cfg.noseCol || '#18181b');
  } else if (mz === 'rhino') {
    // Signature front nasal horn + smaller rear horn on snout!
    P(g, [0.95, -0.18, 1.82, 0, 0.95, 0.18], cfg.hornCol || '#e2e8f0', dk, 0.05);
    P(g, [0.5, -0.13, 1.02, 0, 0.5, 0.13], cfg.hornCol || '#cbd5e1', dk, 0.04);
    for (const sd of sdArr) C(g, 1.05, sd * 0.25, 0.05, '#1e293b');
  } else if (mz === 'tusk_jaw') {
    E(g, 0.92, 0, 0.4, 0.38, 0, cfg.muzCol || '#d97706', dk, 0.05);
    C(g, 1.15, -0.12, 0.05, '#18181b');
    C(g, 1.15, 0.12, 0.05, '#18181b');
    for (const sd of sdArr) {
      g.beginPath();
      g.moveTo(0.85, sd * 0.34);
      g.quadraticCurveTo(1.42, sd * 0.72, 1.55, sd * 0.24);
      g.quadraticCurveTo(1.22, sd * 0.42, 0.95, sd * 0.2);
      g.closePath();
      g.fillStyle = '#fef3c7'; g.fill(); g.strokeStyle = dk; g.lineWidth = 0.04; g.stroke();
    }
  } else if (mz === 'raptor_beak') {
    P(g, [0.65, -0.34, 1.58, 0, 0.65, 0.34], cfg.beakCol || '#f59e0b', dk, 0.055);
    P(g, [1.22, -0.11, 1.62, 0, 1.22, 0.11], mix(cfg.beakCol || '#f59e0b', 'k', 0.35));
  } else if (mz === 'dagger_beak') {
    P(g, [0.62, -0.22, 1.85, 0, 0.62, 0.22], cfg.beakCol || '#18181b', dk, 0.045);
  } else if (mz === 'salmon_jaw') {
    // Bear holding an animated wriggling pink salmon in jaws!
    E(g, 0.72, 0, 0.38, 0.42, 0, mzCol);
    const wr = Math.sin(t * 7) * 0.14;
    g.save();
    g.translate(1.06, 0);
    g.rotate(wr);
    E(g, 0, 0, 0.26, 0.72, 0, '#fb7185', '#9f1239', 0.04);
    P(g, [-0.15, 0.68, 0.15, 0.68, 0, 0.96], '#f43f5e');
    C(g, 0.05, -0.48, 0.06, '#111');
    g.restore();
    E(g, 0.96, 0, 0.13, 0.17, 0, '#18181b');
  } else if (mz === 'fang_jaw') {
    for (const sd of sdArr) {
      P(g, [0.85, sd * 0.28, 1.32, sd * 0.18, 0.85, sd * 0.08], '#fef3c7', dk, 0.035);
    }
  } else if (mz === 'narwhal_horn') {
    P(g, [0.9, -0.14, 2.35, 0, 0.9, 0.14], '#fef3c7', '#b45309', 0.04);
    for (let k = 0; k < 5; k++) L(g, [1.1 + k * 0.22, -0.07 + k * 0.01, 1.18 + k * 0.22, 0.07 - k * 0.01], '#d97706', 0.03);
  } else if (mz === 'swordfish_bill') {
    P(g, [0.7, -0.15, 2.3, 0, 0.7, 0.15], cfg.beakCol || '#1e3a8a', '#e0f2fe', 0.04);
  }

  // Whiskers
  if (cfg.whiskers) {
    for (const sd of sdArr) {
      const wt = Math.sin(t * 5 + sd) * 0.035;
      L(g, [0.82, sd * 0.22, 1.35, sd * 0.44 + wt], cfg.whiskerCol || 'rgba(255,255,255,0.85)', 0.028);
      L(g, [0.82, sd * 0.12, 1.38, sd * 0.18 + wt], cfg.whiskerCol || 'rgba(255,255,255,0.85)', 0.028);
    }
  }

  // Forked tongue animation for reptiles/dragons
  if (cfg.tongue) {
    const p = ((t * 1.1 + (c.seed || 0)) % 1);
    if (p < 0.38) {
      const e = Math.sin((p / 0.38) * PI), len = e * 0.85;
      L(g, [1.35, 0, 1.35 + len * 0.7, 0], cfg.tongue, 0.065);
      L(g, [1.35 + len * 0.7, 0, 1.35 + len, -0.15 * e], cfg.tongue, 0.05);
      L(g, [1.35 + len * 0.7, 0, 1.35 + len, 0.15 * e], cfg.tongue, 0.05);
    }
  }

  // 5. Eyes
  eyePair(g, c, cfg.eyeStyle || 'round', {
    ex: cfg.ex ?? 0.32,
    ey: cfg.ey ?? 0.44,
    er: cfg.er ?? 0.25,
    col: cfg.eyeCol || '#fbbf24',
    ring: cfg.eyeRing,
    noBlink: cfg.noBlink
  });
}

/* ============================================================================
 * TAIL TIP PAINTER (cleanly finishes the last body segment)
 * ============================================================================ */
function tailTip(g, c, style, colA, colB) {
  const t = c.t || 0, sway = Math.sin(t * 7 + c.i) * 0.22;
  const c0 = colA || '#94a3b8', c1 = colB || mix(c0, 'k', 0.45);
  if (style === 'fluke') {
    P(g, [0.4, 0, -0.5, -1.05 + sway, -0.25, 0, -0.5, 1.05 + sway], c0, c1, 0.05);
  } else if (style === 'bushy') {
    E(g, -0.25, sway * 0.5, 0.92, 0.52, sway * 0.3, c0, c1, 0.05);
    P(g, [-0.55, sway * 0.4 - 0.3, -1.18, sway * 0.6, -0.55, sway * 0.4 + 0.3], c1);
  } else if (style === 'nine_tail') {
    for (let k = -2; k <= 2; k++) {
      g.save();
      g.rotate(k * 0.26 + Math.sin(t * 4 + k) * 0.08);
      E(g, -0.55, 0, 0.65, 0.18, 0, c0, c1, 0.04);
      C(g, -1.05, 0, 0.14, c1);
      g.restore();
    }
  } else if (style === 'stinger') {
    P(g, [0.35, -0.28, -0.65, sway, 0.35, 0.28], c0, c1, 0.05);
    P(g, [-0.45, sway - 0.14, -1.25, sway * 1.4, -0.45, sway + 0.14], c1);
    C(g, -1.25, sway * 1.4, 0.09, '#fff');
  } else if (style === 'feather_fan') {
    for (let k = -2; k <= 2; k++) {
      g.save();
      g.rotate(k * 0.24 + sway * 0.3);
      E(g, -0.5, 0, 0.62, 0.16, 0, k % 2 ? c1 : c0, mix(c0, 'k', 0.4), 0.03);
      g.restore();
    }
  } else if (style === 'rattle') {
    for (let k = 0; k < 4; k++) RR(g, 0.2 - k * 0.32, sway * k * 0.2, 0.34, 0.48 - k * 0.07, 0.12, k % 2 ? c1 : c0, '#111827', 0.04);
  } else if (style === 'flame') {
    for (let k = -1; k <= 1; k++) {
      const len = 0.85 + Math.sin(t * 11 + k * 2) * 0.25;
      P(g, [0.25, k * 0.24 - 0.18, -len, k * 0.25 + sway, 0.25, k * 0.24 + 0.18], c0);
      P(g, [0.25, k * 0.24 - 0.09, -len * 0.65, k * 0.25 + sway, 0.25, k * 0.24 + 0.09], c1);
    }
  } else if (style === 'plug') {
    RR(g, -0.1, 0, 0.65, 0.72, 0.12, c0, c1, 0.05);
    L(g, [-0.4, -0.2, -0.88, -0.2], '#e2e8f0', 0.09);
    L(g, [-0.4, 0.2, -0.88, 0.2], '#e2e8f0', 0.09);
  } else if (style === 'ribbon') {
    L(g, [0.3, -0.25, -0.4, -0.3 + sway, -1.1, -0.4 - sway], c0, 0.12);
    L(g, [0.3, 0.25, -0.4, 0.3 - sway, -1.1, 0.4 + sway], c1, 0.12);
  } else if (style === 'spade') {
    L(g, [0.4, 0, -0.45, sway], c0, 0.14);
    P(g, [-0.35, sway, -0.85, sway - 0.48, -1.2, sway, -0.85, sway + 0.48], c1, '#111827', 0.05);
  } else if (style === 'fin') {
    P(g, [0.35, 0, -0.85, -0.85 + sway, -0.5, 0, -0.85, 0.85 + sway], c0, c1, 0.05);
  } else {
    // Clean tapered snake tip
    P(g, [0.4, -0.42, -0.95, sway * 0.5, 0.4, 0.42], c0, c1, 0.05);
  }
}

function buildSkin(def) {
  const c = def.c || ['#38bdf8', '#a855f7'];
  return {
    name: def.name,
    prem: 1,
    st: 1,
    swatch: 'linear-gradient(135deg,' + c.join(',') + (c.length < 2 ? ',' + c[0] : '') + ')',
    nextGen: true,
    anim: true,
    cat: def.cat,
    c,
    fx: def.fx ? (Array.isArray(def.fx) ? def.fx : [def.fx]) : undefined,
    eyes: false,
    head: def.head,
    seg: def.seg,
    tail: def.tail
  };
}

const REALMS_01_02 = (() => {

const R1 = 'Mythic Beasts';
const R2 = 'Cyberpunk Mecha';

const SPECS = [
  // ===================== REALM 1: MYTHIC BEASTS (25) =====================
  {
    name: 'Cerberus Triple-Fang', cat: R1, c: ['#7f1d1d', '#dc2626', '#fbbf24'], fx: 'ember',
    head(g, c) {
      const sn = Math.sin(c.t * 7) * 0.08;
      // Left & right flanking hound heads + central alpha wolf head
      for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.22, sd * 0.78); g.rotate(sd * (0.28 + sn * 0.4)); g.scale(0.58, 0.58);
        beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#991b1b', earIn: '#fca5a5', muzzle: 'canine', muzCol: '#450a0a', noseCol: '#fbbf24', eyeStyle: 'glow', eyeCol: '#fbbf24' });
        g.restore();
      }
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#dc2626', earCol: '#7f1d1d', earIn: '#fbbf24', muzzle: 'fang_jaw', eyeStyle: 'fierce', eyeCol: '#fde047' });
      RR(g, -0.55, 0, 0.24, 1.35, 0.08, '#fbbf24', '#450a0a', 0.05);
      for (let k = -2; k <= 2; k++) P(g, [-0.55, k * 0.28 - 0.07, -0.82, k * 0.28, -0.55, k * 0.28 + 0.07], '#e2e8f0');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#7f1d1d', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x) => {
          RR(g, x, 0, 0.16, w * 1.9, 0.04, '#fbbf24');
          C(g, x, -w * 0.55, 0.08, '#ef4444'); C(g, x, w * 0.55, 0.08, '#ef4444');
        });
      }, { back(g, c, w) { if (c.i % 3 === 0) for (const sd of [-1, 1]) P(g, [-0.5, sd * w, -0.1, sd * w, -0.3, sd * (w + 0.55)], '#dc2626', '#450a0a', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fbbf24')
  },
  {
    name: 'Griffin Sky-Claw', cat: R1, c: ['#d97706', '#fef3c7', '#f59e0b'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', ears: 'lynx', earCol: '#fef3c7', earIn: '#f59e0b', tuftCol: '#d97706', col: '#fef3c7', crestCol: '#f59e0b', muzzle: 'raptor_beak', beakCol: '#f59e0b', eyeStyle: 'fierce', eyeCol: '#fbbf24' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.35;
      if (c.i % 4 === 1) {
        for (const sd of [-1, 1]) {
          g.save(); g.translate(-0.2, sd * 0.72); g.rotate(sd * (0.25 + fl));
          for (let k = 0; k < 3; k++) E(g, -k * 0.14, sd * (0.65 - k * 0.1), 0.28, 0.65, sd * k * 0.16, k % 2 ? '#fef3c7' : '#d97706', '#78350f', 0.04);
          g.restore();
        }
      }
      tubeSeg(g, c, 0.9, c.i < (c.n >> 1) ? '#fef3c7' : '#d97706', (g, c, w) => {
        perOv(g, c, 0.48, 0, (g, x) => {
          g.strokeStyle = '#92400e'; g.lineWidth = 0.05;
          g.beginPath(); g.arc(x, 0, w * 0.7, -1.1, 1.1); g.stroke();
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fef3c7', '#d97706')
  },
  {
    name: 'Kitsune Nine-Tail', cat: R1, c: ['#f8fafc', '#ef4444', '#fbbf24'], fx: 'petals',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'fox', col: '#f8fafc', earCol: '#f8fafc', earIn: '#fda4af', muzzle: 'canine', muzCol: '#ffffff', noseCol: '#dc2626', whiskers: true, whiskerCol: '#ef4444', eyeStyle: 'slit', eyeCol: '#ef4444' });
      // Crimson kitsune spirit brow markings + glowing foxfire orb ahead
      for (const sd of [-1, 1]) L(g, [0.1, sd * 0.16, -0.35, sd * 0.38], '#ef4444', 0.08);
      const pu = 0.7 + 0.3 * Math.sin(c.t * 6);
      C(g, 1.52, 0, 0.18 * pu, '#38bdf8', '#fff', 0.03);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        perOv(g, c, 0.75, 0, (g, x, j) => {
          P(g, [x - 0.2, 0, x, -w * 0.65, x + 0.2, 0, x, w * 0.65], j % 2 ? '#ef4444' : '#fbbf24');
        });
      }, { back(g, c, w) { if (c.i % 6 === 3) for (const sd of [-1, 1]) E(g, -0.3, sd * (w + 0.35), 0.45, 0.18, sd * 0.4, '#f8fafc', '#ef4444', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#f8fafc', '#ef4444')
  },
  {
    name: 'Kraken Ink-Lord', cat: R1, c: ['#1e1b4b', '#4338ca', '#22d3ee'], fx: 'ink',
    head(g, c) {
      const sw = Math.sin(c.t * 5) * 0.18;
      for (let k = -2; k <= 2; k++) L(g, [0.5, k * 0.24, 1.45, k * 0.32 + sw * (k % 2 ? 1 : -1)], '#4338ca', 0.14);
      E(g, -0.25, 0, 1.25, 0.92, 0, '#1e1b4b', '#22d3ee', 0.06);
      P(g, [-1.1, -0.45, -1.68, -0.82, -1.35, 0, -1.68, 0.82, -1.1, 0.45], '#312e81', '#22d3ee', 0.05);
      eyePair(g, c, 'slit', { ex: 0.32, ey: 0.48, er: 0.26, col: '#22d3ee' });
    },
    seg(g, c) {
      const wv = Math.sin(c.t * 5 - c.i * 0.5) * 0.25;
      if (c.i % 2 === 0) for (const sd of [-1, 1]) {
        L(g, [-0.3, sd * 0.65, -0.35 + wv, sd * 1.45], '#312e81', 0.18);
        C(g, -0.35 + wv, sd * 1.45, 0.11, '#22d3ee');
      }
      tubeSeg(g, c, 0.82, '#1e1b4b', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x, j) => C(g, x, j % 2 ? 0.38 : -0.38, 0.14, '#22d3ee', '#312e81', 0.04));
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#4338ca', '#22d3ee')
  },
  {
    name: 'Minotaur Bronze', cat: R1, c: ['#78350f', '#b45309', '#fcd34d'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'bovine', horns: 'bull', hornCol: '#fef3c7', col: '#92400e', muzzle: 'bear', muzCol: '#b45309', noseCol: '#292524', eyeStyle: 'fierce', eyeCol: '#ef4444' });
      // Signature bronze nose-ring
      C(g, 1.28, 0, 0.22, null, '#fcd34d', 0.08);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.96, '#78350f', (g, c, w) => {
        perOv(g, c, 0.72, 0, (g, x) => {
          g.strokeStyle = '#fcd34d'; g.lineWidth = 0.07;
          g.strokeRect(x - 0.22, -w * 0.68, 0.44, w * 1.36);
          g.fillStyle = '#b45309'; g.fillRect(x - 0.1, -w * 0.34, 0.2, w * 0.68);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#78350f', '#1c1917')
  },
  {
    name: 'Chimera Triad', cat: R1, c: ['#991b1b', '#ca8a04', '#4ade80'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', mane: '#991b1b', ears: 'cat', col: '#d97706', earIn: '#fef3c7', muzzle: 'feline', muzCol: '#fef3c7', noseCol: '#7f1d1d', whiskers: true, eyeStyle: 'fierce', eyeCol: '#fde047' });
      // Goat horns emerging behind lion mane
      for (const sd of [-1, 1]) L(g, [-0.45, sd * 0.65, -1.2, sd * 1.05], '#1c1917', 0.12);
    },
    seg(g, c) {
      // Cycles lion fur -> goat fleece -> green dragon scales along the body!
      const role = Math.floor(c.i / 4) % 3;
      if (role === 0) tubeSeg(g, c, 0.92, '#ca8a04', (g, c, w) => perOv(g, c, 0.4, 0, (g, x) => L(g, [x, -w * 0.6, x - 0.2, 0, x, w * 0.6], '#92400e', 0.06)));
      else if (role === 1) tubeSeg(g, c, 0.92, '#78350f', (g, c, w) => perOv(g, c, 0.38, 0, (g, x, j) => C(g, x, j % 2 ? 0.35 : -0.35, 0.25, '#a8a29e')));
      else tubeSeg(g, c, 0.88, '#15803d', (g, c, w) => perOv(g, c, 0.4, 0, (g, x) => { C(g, x, 0, 0.32, '#4ade80', '#064e3b', 0.04); }));
    },
    tail: (g, c) => {
      // Living serpent head as Chimera's tail!
      g.save(); g.rotate(PI);
      beastHead(g, c, { cranium: 'dragon', col: '#16a34a', muzzle: 'fang_jaw', tongue: '#ef4444', eyeStyle: 'slit', eyeCol: '#fde047' });
      g.restore();
    }
  },
  {
    name: 'Pegasus Cloud-Mane', cat: R1, c: ['#f8fafc', '#bae6fd', '#fde047'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, { cranium: 'equine', ears: 'wolf', earCol: '#f8fafc', earIn: '#bae6fd', col: '#ffffff', muzzle: 'canine', muzCol: '#e0f2fe', noseCol: '#94a3b8', eyeStyle: 'round', eyeCol: '#38bdf8' });
      for (let k = -2; k <= 1; k++) C(g, -0.35 + k * 0.18, -0.78 + Math.sin(c.t * 4 + k) * 0.06, 0.28, '#bae6fd');
    },
    seg(g, c) {
      const flap = Math.sin(c.t * 5 - c.i * 0.3) * 0.32;
      if (c.i % 4 === 2) for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.2, sd * 0.72); g.rotate(sd * (0.3 + flap));
        E(g, 0, sd * 0.75, 0.45, 0.95, 0, '#ffffff', '#bae6fd', 0.05);
        E(g, -0.05, sd * 0.55, 0.25, 0.65, 0, '#e0f2fe');
        g.restore();
      }
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => C(g, x, Math.sin(c.t * 3 + x) * 0.2, 0.28, '#bae6fd'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ffffff', '#bae6fd')
  },
  {
    name: 'Gorgon Petrifier', cat: R1, c: ['#064e3b', '#10b981', '#a3e635'], fx: 'runes',
    head(g, c) {
      // Hair of writhing mini-serpents!
      for (let k = 0; k < 6; k++) {
        const a = PI * 0.65 + (k / 5) * PI * 0.7, w = Math.sin(c.t * 6 + k) * 0.2;
        const sx = Math.cos(a) * 1.45, sy = Math.sin(a) * 1.45 + w;
        L(g, [Math.cos(a) * 0.7, Math.sin(a) * 0.7, sx, sy], '#10b981', 0.14);
        C(g, sx, sy, 0.13, '#a3e635', '#064e3b', 0.03);
      }
      beastHead(g, c, { cranium: 'round', col: '#065f46', muzzle: 'none', tongue: '#bef264', eyeStyle: 'spiral', eyeCol: '#a3e635' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#064e3b', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x, j) => {
          C(g, x, 0, 0.36, '#10b981', '#022c22', 0.04);
          C(g, x, 0, 0.14, j % 2 ? '#a3e635' : '#e2e8f0');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'rattle', '#10b981', '#a3e635')
  },
  {
    name: 'Basilisk Crown', cat: R1, c: ['#14532d', '#16a34a', '#fde047'], fx: 'spores',
    head(g, c) {
      // Iconic three-pronged golden basilisk crest!
      P(g, [-0.35, -0.75, -1.15, -0.95, -0.75, -0.3, -1.35, 0, -0.75, 0.3, -1.15, 0.95, -0.35, 0.75], '#fde047', '#713f12', 0.05);
      beastHead(g, c, { cranium: 'lizard', col: '#15803d', muzzle: 'fang_jaw', tongue: '#a3e635', eyeStyle: 'slit', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#14532d', (g, c, w) => {
        perOv(g, c, 0.42, 0, (g, x) => {
          P(g, [x - 0.2, 0, x, -w * 0.7, x + 0.2, 0, x, w * 0.7], '#16a34a', '#052e16', 0.03);
        });
      }, { front(g, c, w) { P(g, [-0.55, 0, -0.2, -0.22, 0.05, 0, -0.2, 0.22], '#fde047'); } });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#16a34a', '#fde047')
  },
  {
    name: 'Banshee Wail', cat: R1, c: ['#312e81', '#818cf8', '#a5f3fc'], fx: 'mist',
    head(g, c) {
      const w = Math.sin(c.t * 8) * 0.08;
      for (let k = -2; k <= 2; k++) L(g, [-0.2, k * 0.35, -1.45, k * 0.45 + w], 'rgba(165,243,252,0.55)', 0.16);
      C(g, 0, 0, 1.0, '#1e1b4b', '#818cf8', 0.06);
      eyePair(g, c, 'glow', { ex: 0.25, ey: 0.42, er: 0.24, col: '#a5f3fc' });
      // Wailing open ghostly mouth
      E(g, 0.68, 0, 0.2 + Math.sin(c.t * 9) * 0.06, 0.3, 0, '#020617', '#a5f3fc', 0.05);
    },
    seg(g, c) {
      const a0 = g.globalAlpha;
      g.globalAlpha = a0 * (0.55 + 0.35 * Math.sin(c.t * 4 - c.i * 0.4));
      tubeSeg(g, c, 0.85, '#312e81', (g, c, w) => {
        L(g, [-0.6, Math.sin(c.t * 5 + c.i) * 0.4, 0, -Math.sin(c.t * 5 + c.i) * 0.4], '#a5f3fc', 0.12);
      });
      g.globalAlpha = a0;
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#818cf8', '#a5f3fc')
  },
  {
    name: 'Sphinx Riddle', cat: R1, c: ['#b45309', '#f59e0b', '#38bdf8'], fx: 'sand',
    head(g, c) {
      // Nemes striped golden headdress + Pharaoh cobra + serene sphinx feline face
      P(g, [-0.75, -1.28, 0.25, -1.05, 0.25, 1.05, -0.75, 1.28, -1.1, 0], '#f59e0b', '#78350f', 0.06);
      for (let y = -0.9; y <= 0.9; y += 0.34) L(g, [-0.88, y, 0.18, y * 0.82], '#1e3a8a', 0.09);
      beastHead(g, c, { cranium: 'feline', ears: 'none', col: '#d97706', muzzle: 'feline', muzCol: '#fef3c7', noseCol: '#78350f', eyeStyle: 'cat', eyeCol: '#38bdf8' });
      P(g, [0.42, 0, 0.72, -0.14, 1.02, 0, 0.72, 0.14], '#fbbf24');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#b45309', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x, j) => {
          g.fillStyle = j % 2 ? '#1e3a8a' : '#fbbf24';
          g.fillRect(x - 0.14, -w, 0.28, w * 2);
          C(g, x, 0, 0.16, '#38bdf8');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#f59e0b', '#38bdf8')
  },
  {
    name: 'Garuda Sun-Wing', cat: R1, c: ['#dc2626', '#f97316', '#fde047'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', col: '#dc2626', crestCol: '#fde047', muzzle: 'raptor_beak', beakCol: '#fde047', eyeStyle: 'glow', eyeCol: '#fef08a' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 7 - c.i * 0.45) * 0.38;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.2, sd * 0.72); g.rotate(sd * (0.28 + fl));
        P(g, [0.3, 0, 0.15, sd * 1.45, -0.35, sd * 1.15, -0.6, 0], '#f97316', '#7c2d12', 0.04);
        P(g, [0.15, sd * 0.2, 0.05, sd * 1.1, -0.25, sd * 0.85], '#fde047');
        g.restore();
      }
      tubeSeg(g, c, 0.86, '#b91c1c', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => STAR(g, x, 0, 4, 0.28, 0.1, c.t * 2, '#fde047'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Fenrir Frost-Bite', cat: R1, c: ['#1e3a8a', '#60a5fa', '#e0f2fe'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#1e3a8a', earCol: '#334155', earIn: '#bae6fd', muzzle: 'canine', muzCol: '#e0f2fe', noseCol: '#0f172a', whiskers: true, eyeStyle: 'fierce', eyeCol: '#7dd3fc' });
      for (const sd of [-1, 1]) P(g, [0.8, sd * 0.28, 1.28, sd * 0.16, 0.82, sd * 0.08], '#e0f2fe');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#1e3a8a', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x) => {
          P(g, [x - 0.18, -w, x + 0.18, -w, x, -w * 0.35], '#e0f2fe');
          P(g, [x - 0.18, w, x + 0.18, w, x, w * 0.35], '#e0f2fe');
          L(g, [x - 0.3, 0, x + 0.3, 0], '#60a5fa', 0.1);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#1e3a8a', '#e0f2fe')
  },
  {
    name: 'Behemoth Earth-Shaker', cat: R1, c: ['#44403c', '#78716c', '#fb923c'], fx: 'shockwave',
    head(g, c) {
      POLY(g, 0, 0, 7, 1.18, 0.15, '#57534e', '#1c1917', 0.08);
      for (const sd of [-1, 1]) P(g, [0.4, sd * 0.72, 1.35, sd * 0.92, 0.65, sd * 0.42], '#d6d3d1', '#292524', 0.05);
      L(g, [-0.5, -0.4, 0.1, -0.1, 0.7, -0.55], '#fb923c', 0.09);
      L(g, [-0.4, 0.5, 0.1, 0.1, 0.65, 0.55], '#fb923c', 0.09);
      eyePair(g, c, 'glow', { ex: 0.45, ey: 0.42, er: 0.22, col: '#fb923c' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      const sc = 0.85 + hsh(c.i) * 0.25;
      POLY(g, 0, 0, 7, sc, hsh(c.i * 3) * 0.6, '#57534e', '#1c1917', 0.07);
      L(g, [-0.35, -0.2, 0.1, 0.1, 0.4, -0.25], '#fb923c', 0.08);
    },
    tail: (g, c) => { POLY(g, -0.2, 0, 6, 0.95, 0.3, '#44403c', '#fb923c', 0.08); }
  },
  {
    name: 'Leviathan Abyss', cat: R1, c: ['#0f172a', '#0284c7', '#2dd4bf'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'whale', col: '#0f172a', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#2dd4bf' });
      for (const sd of [-1, 1]) {
        P(g, [-0.2, sd * 0.88, -0.95, sd * 1.4, -0.65, sd * 0.72], '#0284c7', '#2dd4bf', 0.04);
      }
      C(g, 0.2, 0, 0.22, '#2dd4bf');
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 4 - c.i * 0.4) * 0.25;
      if (c.i % 4 === 2) for (const sd of [-1, 1]) P(g, [-0.3, sd * 0.8, -0.75 + sw, sd * 1.65, -0.1, sd * 0.85], '#0284c7', '#2dd4bf', 0.04);
      tubeSeg(g, c, 0.92, '#0f172a', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          C(g, x, -w * 0.5, 0.1, '#2dd4bf'); C(g, x, w * 0.5, 0.1, '#2dd4bf');
          L(g, [x - 0.15, 0, x + 0.15, 0], '#0284c7', 0.14);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#0284c7', '#2dd4bf')
  },
  {
    name: 'Anubis Jackal-Gold', cat: R1, c: ['#18181b', '#eab308', '#38bdf8'], fx: 'runes',
    head(g, c) {
      // Tall sharp obsidian jackal ears + gold collar + long slender snout
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#18181b', earCol: '#18181b', earIn: '#eab308', muzzle: 'canine', muzCol: '#27272a', noseCol: '#eab308', eyeStyle: 'glow', eyeCol: '#38bdf8' });
      RR(g, -0.6, 0, 0.34, 1.48, 0.1, '#eab308', '#18181b', 0.05);
      C(g, -0.6, 0, 0.16, '#38bdf8');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x, j) => {
          g.fillStyle = '#eab308'; g.fillRect(x - 0.08, -w, 0.16, w * 2);
          if (j % 2) C(g, x, 0, 0.16, '#38bdf8');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#18181b', '#eab308')
  },
  {
    name: 'Valkyrie Wing-Helm', cat: R1, c: ['#cbd5e1', '#38bdf8', '#fde047'], fx: 'glints',
    head(g, c) {
      const fl = Math.sin(c.t * 5) * 0.12;
      for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.15, sd * 0.82); g.rotate(sd * fl);
        P(g, [0.35, 0, -0.95, sd * 0.95, -0.65, sd * 0.25, -1.1, sd * 0.45, -0.45, 0], '#f8fafc', '#64748b', 0.05);
        g.restore();
      }
      P(g, [-0.8, -0.82, 0.65, -0.85, 1.32, 0, 0.65, 0.85, -0.8, 0.82], '#cbd5e1', '#334155', 0.07);
      L(g, [-0.7, 0, 1.2, 0], '#fde047', 0.14);
      eyePair(g, c, 'fierce', { ex: 0.42, ey: 0.42, er: 0.22, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#cbd5e1', (g, c, w) => {
        perOv(g, c, 0.48, 0, (g, x) => {
          C(g, x, 0, 0.36, '#94a3b8', '#fde047', 0.05);
          C(g, x, 0, 0.12, '#38bdf8');
        });
      });
    },
    tail: (g, c) => { P(g, [0.4, -0.3, -1.1, 0, 0.4, 0.3], '#fde047', '#334155', 0.05); }
  },
  {
    name: 'Hydra Acid-Crest', cat: R1, c: ['#166534', '#22c55e', '#bef264'], fx: 'bubble',
    head(g, c) {
      // Twin side serpent buds + center venomous horned dragon head
      for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.35, sd * 0.82); g.rotate(sd * 0.35); g.scale(0.5, 0.5);
        beastHead(g, c, { cranium: 'dragon', col: '#22c55e', muzzle: 'fang_jaw', eyeStyle: 'slit', eyeCol: '#bef264' });
        g.restore();
      }
      beastHead(g, c, { cranium: 'dragon', horns: 'dragon', hornCol: '#bef264', col: '#166534', muzzle: 'fang_jaw', tongue: '#bef264', eyeStyle: 'slit', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#166534', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x, j) => {
          C(g, x, j % 2 ? 0.35 : -0.35, 0.18 + 0.05 * Math.sin(c.t * 6 + j), '#bef264');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#22c55e', '#bef264')
  },
  {
    name: 'Manticore Stinger', cat: R1, c: ['#9f1239', '#e11d48', '#fbbf24'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', mane: '#9f1239', ears: 'bat', col: '#e11d48', earCol: '#4c0519', muzzle: 'fang_jaw', whiskers: true, eyeStyle: 'fierce', eyeCol: '#fbbf24' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.35) * 0.35;
      if (c.i % 4 === 2) for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.2, sd * 0.72); g.rotate(sd * fl);
        P(g, [0.4, 0, 0.25, sd * 1.4, -0.25, sd * 1.1, -0.65, sd * 1.35, -0.5, 0], '#881337', '#18181b', 0.05);
        g.restore();
      }
      tubeSeg(g, c, 0.9, '#be123c', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => L(g, [x - 0.1, -w, x + 0.1, w], '#fbbf24', 0.08));
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#e11d48', '#fbbf24')
  },
  {
    name: 'Wendigo Antler', cat: R1, c: ['#1e293b', '#94a3b8', '#7dd3fc'], fx: 'snow',
    head(g, c) {
      // Bleached stag skull head + antlers + glowing frost sockets
      beastHead(g, c, { cranium: 'canine', ears: 'stag', hornCol: '#e2e8f0', col: '#cbd5e1', muzzle: 'fang_jaw', eyeStyle: 'socket', eyeCol: '#7dd3fc' });
      P(g, [0.85, 0, 1.05, -0.1, 1.05, 0.1], '#1e293b');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1e293b', (g, c, w) => {
        perOv(g, c, 0.58, 0, (g, x) => {
          RR(g, x, 0, 0.18, w * 1.7, 0.05, '#e2e8f0', '#0f172a', 0.04);
          C(g, x, 0, 0.12, '#7dd3fc');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#334155', '#7dd3fc')
  },
  {
    name: 'Quetzalcoatl Plume', cat: R1, c: ['#047857', '#10b981', '#facc15'], fx: 'confetti',
    head(g, c) {
      for (let k = -2; k <= 2; k++) E(g, -0.65, k * 0.36, 0.65, 0.18, k * 0.25, k % 2 ? '#facc15' : '#10b981', '#064e3b', 0.04);
      beastHead(g, c, { cranium: 'dragon', col: '#047857', muzzle: 'none', tongue: '#ef4444', eyeStyle: 'kawaii', eyeCol: '#facc15' });
      P(g, [0.2, 0, 0.85, -0.25, 1.25, 0, 0.85, 0.25], '#facc15');
    },
    seg(g, c) {
      if (c.i % 3 === 0) for (const sd of [-1, 1]) E(g, -0.25, sd * 1.15, 0.24, 0.6, sd * 0.35, (c.i / 3 | 0) % 2 ? '#facc15' : '#ef4444', '#064e3b', 0.04);
      tubeSeg(g, c, 0.9, '#047857', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => {
          P(g, [x - 0.18, 0, x, -w * 0.7, x + 0.18, 0, x, w * 0.7], '#10b981', '#facc15', 0.04);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#10b981', '#facc15')
  },
  {
    name: 'Naga Temple-Guardian', cat: R1, c: ['#92400e', '#f59e0b', '#ef4444'], fx: 'smoke',
    head(g, c) {
      // Flaring golden cobra hood + ornate temple crown
      beastHead(g, c, { cranium: 'dragon', frill: '#b45309', frillIn: '#fde047', col: '#f59e0b', muzzle: 'none', tongue: '#ef4444', eyeStyle: 'slit', eyeCol: '#ef4444' });
      STAR(g, -0.2, 0, 5, 0.36, 0.18, 0, '#ef4444', '#fef3c7', 0.04);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#92400e', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          C(g, x, 0, w * 0.72, null, '#fbbf24', 0.08);
          C(g, x, 0, 0.16, '#ef4444');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'rattle', '#fbbf24', '#ef4444')
  },
  {
    name: 'Ifrit Ash-Crown', cat: R1, c: ['#292524', '#ea580c', '#fde047'], fx: 'ember',
    head(g, c) {
      for (let k = -1; k <= 1; k++) P(g, [-0.2, k * 0.4 - 0.2, -1.2 - Math.sin(c.t * 10 + k) * 0.25, k * 0.45, -0.2, k * 0.4 + 0.2], '#ea580c');
      beastHead(g, c, { cranium: 'bovine', horns: 'ram', hornCol: '#1c1917', col: '#292524', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#1c1917', (g, c, w) => {
        const pu = 0.5 + 0.5 * Math.sin(c.t * 6 - c.i * 0.5);
        L(g, [-0.6, -0.4, -0.2, 0.2, 0, -0.3], 'rgba(234,88,12,' + (0.5 + pu * 0.5) + ')', 0.11);
        L(g, [-0.5, 0.45, -0.1, -0.15], 'rgba(253,224,71,' + (0.4 + pu * 0.5) + ')', 0.06);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#fde047')
  },
  {
    name: 'Oni Kabuto', cat: R1, c: ['#991b1b', '#dc2626', '#fbbf24'], fx: 'petals',
    head(g, c) {
      // Japanese Oni demon mask with crescent kabuto crest + curved tusks!
      P(g, [-0.85, -1.15, 0.15, -0.95, 0.15, 0.95, -0.85, 1.15], '#1c1917', '#fbbf24', 0.06);
      beastHead(g, c, { cranium: 'boar', horns: 'bull', hornCol: '#fbbf24', col: '#dc2626', muzzle: 'tusk_jaw', muzCol: '#991b1b', eyeStyle: 'fierce', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#18181b', (g, c, w) => {
        perOv(g, c, 0.52, 0, (g, x) => {
          RR(g, x, 0, 0.36, w * 1.75, 0.06, '#dc2626', '#fbbf24', 0.04);
          L(g, [x - 0.06, -w * 0.6, x + 0.06, w * 0.6], '#fbbf24', 0.05);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fbbf24')
  },
  {
    name: 'Golem Runestone', cat: R1, c: ['#334155', '#64748b', '#c084fc'], fx: 'runes',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.12, 0, '#475569', '#0f172a', 0.08);
      POLY(g, 0, 0, 6, 0.72, c.t * 0.5, null, '#c084fc', 0.05);
      eyePair(g, c, 'glow', { ex: 0.42, ey: 0.38, er: 0.22, col: '#c084fc' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      POLY(g, 0, 0, 6, 0.88, (c.i % 4 ? 0.5 : 0), '#475569', '#1e293b', 0.07);
      const pu = 0.5 + 0.5 * Math.sin(c.t * 4 - c.i);
      g.globalAlpha *= (0.4 + pu * 0.6);
      STAR(g, 0, 0, 4, 0.45, 0.14, 0, '#c084fc');
      g.globalAlpha = 1;
    },
    tail: (g, c) => { POLY(g, -0.1, 0, 6, 0.75, c.t, '#334155', '#c084fc', 0.07); }
  },

  // ===================== REALM 2: CYBERPUNK MECHA (25) =====================
  {
    name: 'Neon Samurai Visor', cat: R2, c: ['#1e1b4b', '#ec4899', '#22d3ee'], fx: 'lasers',
    head(g, c) {
      P(g, [-0.85, -1.2, 0.2, -1.0, 0.2, 1.0, -0.85, 1.2], '#1e1b4b', '#22d3ee', 0.06);
      P(g, [0.35, -0.95, 1.15, -1.25, 0.72, -0.35, 0.72, 0.35, 1.15, 1.25, 0.35, 0.95], '#ec4899', '#fff', 0.04);
      C(g, 0.05, 0, 0.92, '#0f172a', '#22d3ee', 0.06);
      RR(g, 0.42, 0, 0.52, 1.38, 0.14, '#020617', '#ec4899', 0.05);
      const sc = Math.sin(c.t * 8) * 0.45;
      C(g, 0.42, sc, 0.14, '#22d3ee');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#1e1b4b', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => {
          RR(g, x, 0, 0.32, w * 1.75, 0.06, '#312e81', '#ec4899', 0.04);
          L(g, [x, -w * 0.5, x, w * 0.5], '#22d3ee', 0.06);
        });
      });
    },
    tail: (g, c) => { P(g, [0.4, -0.2, -1.35, 0, 0.4, 0.2], '#e2e8f0', '#ec4899', 0.05); }
  },
  {
    name: 'Railgun Serpent', cat: R2, c: ['#334155', '#0ea5e9', '#fde047'], fx: 'electric',
    head(g, c) {
      const ch = 0.5 + 0.5 * Math.sin(c.t * 10);
      RR(g, 0.45, -0.42, 1.85, 0.36, 0.06, '#475569', '#0ea5e9', 0.05);
      RR(g, 0.45, 0.42, 1.85, 0.36, 0.06, '#475569', '#0ea5e9', 0.05);
      RR(g, -0.3, 0, 1.2, 1.55, 0.22, '#1e293b', '#94a3b8', 0.06);
      L(g, [0.2, 0, 1.35, 0], '#38bdf8', 0.12 + ch * 0.08);
      C(g, 1.35, 0, 0.18 + ch * 0.1, '#fde047');
      eyePair(g, c, 'robot', { ex: -0.1, ey: 0.42, er: 0.2, col: '#0ea5e9' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#1e293b', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x) => {
          RR(g, x, 0, 0.14, w * 1.9, 0.03, '#b45309', '#fde047', 0.03);
          C(g, x, 0, 0.1, '#38bdf8');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#334155', '#0ea5e9')
  },
  {
    name: 'Quantum Core', cat: R2, c: ['#0f172a', '#6366f1', '#22d3ee'], fx: 'plasma_rings',
    head(g, c) {
      C(g, 0, 0, 1.05, '#0f172a', '#6366f1', 0.07);
      for (let k = 0; k < 3; k++) E(g, 0, 0, 0.95, 0.34, c.t * 2.5 + k * PI / 3, null, '#22d3ee', 0.05);
      C(g, 0, 0, 0.36 + 0.06 * Math.sin(c.t * 8), '#22d3ee', '#fff', 0.04);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.38, er: 0.16, col: '#fff' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.82, '#0f172a', '#6366f1', 0.06);
      E(g, 0, 0, 0.72, 0.25, c.t * 3 + c.i, null, '#22d3ee', 0.045);
      C(g, 0, 0, 0.22, '#6366f1');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#6366f1', '#22d3ee')
  },
  {
    name: 'Nanobot Swarm', cat: R2, c: ['#1e293b', '#94a3b8', '#38bdf8'], fx: 'neon_dots',
    head(g, c) {
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6 + c.t * 0.8;
        POLY(g, Math.cos(a) * 0.65, Math.sin(a) * 0.65, 6, 0.34, a, '#334155', '#38bdf8', 0.04);
      }
      POLY(g, 0, 0, 6, 0.65, 0, '#0f172a', '#94a3b8', 0.06);
      eyePair(g, c, 'robot', { ex: 0.2, ey: 0.32, er: 0.18, col: '#38bdf8' });
    },
    seg(g, c) {
      for (let k = -1; k <= 1; k++) {
        const dy = Math.sin(c.t * 6 + c.i + k * 2) * 0.22;
        POLY(g, (hsh(c.i + k) - 0.5) * 0.4, k * 0.55 + dy, 6, 0.32, c.t * k, '#334155', '#38bdf8', 0.04);
      }
    },
    tail: (g, c) => { for (let k = 0; k < 4; k++) POLY(g, -k * 0.25, Math.sin(c.t * 6 + k) * 0.3, 6, 0.22, k, '#38bdf8'); }
  },
  {
    name: 'Holo-Mantis', cat: R2, c: ['#022c22', '#10b981', '#34d399'], fx: 'binary',
    head(g, c) {
      const sw = Math.sin(c.t * 6) * 0.15;
      for (const sd of [-1, 1]) {
        L(g, [0.4, sd * 0.55, 1.35, sd * (0.85 + sw)], '#34d399', 0.07);
        P(g, [0.75, sd * 0.22, 1.48, sd * 0.34, 1.25, sd * 0.04], '#10b981', '#ecfdf5', 0.04);
      }
      P(g, [-0.85, 0, 0.05, -0.98, 1.08, -0.3, 1.08, 0.3, 0.05, 0.98], 'rgba(16,185,129,0.55)', '#34d399', 0.07);
      eyePair(g, c, 'bug', { ex: 0.32, ey: 0.54, er: 0.24, col: '#34d399' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.85, 'rgba(2,44,34,0.85)', (g, c, w) => {
        g.strokeStyle = '#34d399'; g.lineWidth = 0.045;
        g.strokeRect(-0.58, -w * 0.78, 0.5, w * 1.56);
        L(g, [-0.58, -w * 0.78, -0.08, w * 0.78], '#10b981', 0.03);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#10b981', '#34d399')
  },
  {
    name: 'Cryo Android', cat: R2, c: ['#e2e8f0', '#38bdf8', '#22d3ee'], fx: 'snow',
    head(g, c) {
      RR(g, 0, 0, 1.9, 1.68, 0.45, '#e2e8f0', '#475569', 0.07);
      RR(g, 0.38, 0, 0.65, 1.35, 0.18, '#0f172a', '#38bdf8', 0.05);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.36, er: 0.2, col: '#22d3ee' });
      C(g, -0.45, 0, 0.25, '#38bdf8', '#fff', 0.04);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#cbd5e1', (g, c, w) => {
        perOv(g, c, 0.6, 0, (g, x) => {
          RR(g, x, 0, 0.28, w * 1.6, 0.08, '#0f172a', '#38bdf8', 0.04);
          C(g, x, 0, 0.1 + 0.03 * Math.sin(c.t * 4), '#22d3ee');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#cbd5e1', '#38bdf8')
  },
  {
    name: 'EMP Disruptor', cat: R2, c: ['#172554', '#2563eb', '#93c5fd'], fx: 'electric',
    head(g, c) {
      C(g, 0, 0, 1.05, '#172554', '#93c5fd', 0.07);
      const ang = c.t * 4;
      for (let k = 0; k < 4; k++) {
        const a = ang + k * PI / 2;
        L(g, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, Math.cos(a) * 1.35, Math.sin(a) * 1.35], '#93c5fd', 0.08);
        C(g, Math.cos(a) * 1.35, Math.sin(a) * 1.35, 0.14, '#fff');
      }
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.4, er: 0.2, col: '#93c5fd' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#172554', (g, c, w) => {
        const j = Math.sin(c.t * 14 + c.i * 2) * 0.45;
        L(g, [-0.62, j, -0.3, -j, 0, j], '#93c5fd', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#2563eb', '#93c5fd')
  },
  {
    name: 'Orbital Laser', cat: R2, c: ['#1e293b', '#475569', '#f43f5e'], fx: 'lasers',
    head(g, c) {
      C(g, 0, 0, 1.12, '#334155', '#0f172a', 0.07);
      for (const sd of [-1, 1]) RR(g, -0.1, sd * 1.25, 1.2, 0.42, 0.06, '#1e3a8a', '#94a3b8', 0.04);
      C(g, 0.3, 0, 0.45, '#0f172a', '#f43f5e', 0.06);
      C(g, 0.3, 0, 0.22 + 0.06 * Math.sin(c.t * 9), '#f43f5e');
      L(g, [0.75, 0, 1.85, 0], 'rgba(244,63,94,0.8)', 0.1);
    },
    seg(g, c) {
      if (c.i % 3 === 1) for (const sd of [-1, 1]) RR(g, -0.25, sd * 1.2, 0.6, 0.55, 0.05, '#1e3a8a', '#64748b', 0.04);
      tubeSeg(g, c, 0.78, '#334155', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => C(g, x, 0, 0.15, '#f43f5e'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f43f5e', '#fda4af')
  },
  {
    name: 'Stealth Bomber', cat: R2, c: ['#09090b', '#27272a', '#f59e0b'], fx: 'smoke',
    head(g, c) {
      // B-2 flying-wing stealth bomber head
      P(g, [-0.95, -1.35, -0.1, -0.95, 1.6, 0, -0.1, 0.95, -0.95, 1.35, -0.55, 0], '#18181b', '#f59e0b', 0.06);
      P(g, [0.1, -0.35, 0.85, 0, 0.1, 0.35], '#0f172a', '#f59e0b', 0.04);
      eyePair(g, c, 'visored' in {} ? 'robot' : 'robot', { ex: 0.35, ey: 0.25, er: 0.14, col: '#f59e0b' });
    },
    seg(g, c) {
      if (c.i % 3 === 0) for (const sd of [-1, 1]) P(g, [-0.2, sd * 0.75, -0.85, sd * 1.45, -0.65, sd * 0.75], '#18181b', '#f59e0b', 0.04);
      tubeSeg(g, c, 0.85, '#09090b', (g, c, w) => {
        L(g, [-0.6, 0, 0, 0], '#f59e0b', 0.06);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f59e0b', '#fef08a')
  },
  {
    name: 'Synthwave Sunset-Grid', cat: R2, c: ['#581c87', '#ec4899', '#facc15'], fx: 'neon_dots',
    head(g, c) {
      C(g, 0, 0, 1.05, '#ec4899', '#facc15', 0.06);
      // Striped synthwave sun slices
      g.save(); g.beginPath(); g.arc(0, 0, 1.0, 0, TAU); g.clip();
      g.fillStyle = '#facc15'; g.fillRect(-1.1, -1.1, 2.2, 0.7);
      g.fillStyle = '#3b0764';
      for (let y = 0.05; y <= 0.8; y += 0.24) g.fillRect(-1.1, y, 2.2, 0.1);
      g.restore();
      eyePair(g, c, 'sunglass', { ex: 0.32, ey: 0.44, er: 0.24, col: '#22d3ee' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#2e1065', (g, c, w) => {
        g.strokeStyle = '#ec4899'; g.lineWidth = 0.04;
        g.beginPath();
        for (let y = -0.6; y <= 0.61; y += 0.3) { g.moveTo(-0.66, y); g.lineTo(0.04, y); }
        g.stroke();
        perOv(g, c, 0.45, 0, (g, x) => L(g, [x, -w, x, w], '#22d3ee', 0.04));
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#facc15')
  },
  {
    name: 'Cyber Wolf-HUD', cat: R2, c: ['#0f172a', '#0284c7', '#f43f5e'], fx: 'lasers',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#1e293b', earCol: '#0f172a', earIn: '#0284c7', muzzle: 'canine', muzCol: '#334155', noseCol: '#f43f5e', eyeStyle: 'robot', eyeCol: '#f43f5e' });
      RR(g, 0.35, 0, 0.42, 1.25, 0.1, null, '#0284c7', 0.05);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#0f172a', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          P(g, [x - 0.15, -w * 0.7, x + 0.15, 0, x - 0.15, w * 0.7], '#0284c7');
          C(g, x + 0.15, 0, 0.09, '#f43f5e');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#0f172a', '#0284c7')
  },
  {
    name: 'Data Glitch Hydra', cat: R2, c: ['#18181b', '#22d3ee', '#f43f5e'], fx: 'binary',
    head(g, c) {
      const jit = Math.sin(c.t * 25) > 0.78 ? 0.14 : 0;
      g.save(); g.translate(jit, -jit * 0.5);
      beastHead(g, c, { cranium: 'dragon', col: '#18181b', muzzle: 'fang_jaw', eyeStyle: 'robot', eyeCol: '#22d3ee' });
      g.fillStyle = '#f43f5e'; g.fillRect(-0.6, -0.35, 0.7, 0.12);
      g.fillStyle = '#22d3ee'; g.fillRect(-0.3, 0.25, 0.8, 0.12);
      g.restore();
    },
    seg(g, c) {
      const jit = Math.sin(c.t * 18 + c.i * 3) > 0.72 ? 0.16 : 0;
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => {
        for (let k = -1; k <= 1; k++) {
          g.fillStyle = (c.i + k) % 2 ? '#22d3ee' : '#f43f5e';
          g.fillRect(-0.55 + jit, k * 0.45 - 0.12, 0.45, 0.24);
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#22d3ee', '#f43f5e')
  },
  {
    name: 'Plasma Reactor', cat: R2, c: ['#0c4a6e', '#06b6d4', '#e879f9'], fx: 'plasma_rings',
    head(g, c) {
      RR(g, 0, 0, 1.95, 1.75, 0.35, '#0c4a6e', '#06b6d4', 0.07);
      const pu = 0.65 + 0.35 * Math.sin(c.t * 8);
      C(g, 0, 0, 0.55 * pu, '#e879f9', '#fff', 0.05);
      eyePair(g, c, 'glow', { ex: 0.48, ey: 0.52, er: 0.18, col: '#06b6d4' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#0c4a6e', (g, c, w) => {
        const pu = 0.5 + 0.5 * Math.sin(c.t * 7 - c.i * 0.6);
        RR(g, -0.32, 0, 0.42, w * 1.4, 0.14, lerpC('#06b6d4', '#e879f9', pu));
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#06b6d4', '#e879f9')
  },
  {
    name: 'Mech Scorpion', cat: R2, c: ['#3f3f46', '#f59e0b', '#ef4444'], fx: 'electric',
    head(g, c) {
      const pinch = Math.sin(c.t * 5) * 0.15;
      for (const sd of [-1, 1]) {
        L(g, [0.3, sd * 0.6, 1.15, sd * (1.0 + pinch)], '#f59e0b', 0.14);
        P(g, [1.05, sd * (0.9 + pinch), 1.65, sd * (0.55 + pinch), 1.3, sd * (1.15 + pinch)], '#3f3f46', '#f59e0b', 0.05);
      }
      RR(g, -0.1, 0, 1.5, 1.35, 0.35, '#27272a', '#f59e0b', 0.06);
      eyePair(g, c, 'robot', { ex: 0.35, ey: 0.35, er: 0.18, col: '#ef4444' });
    },
    seg(g, c) {
      if (c.i % 2 === 0) for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.8, -0.3, sd * 1.45, -0.5, sd * 1.75], '#f59e0b', 0.11);
      tubeSeg(g, c, 0.88, '#3f3f46', (g, c, w) => {
        perOv(g, c, 0.48, 0, (g, x) => RR(g, x, 0, 0.25, w * 1.6, 0.06, '#52525b', '#f59e0b', 0.04));
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#f59e0b', '#ef4444')
  },
  {
    name: 'Hover Jet-Pod', cat: R2, c: ['#e2e8f0', '#2563eb', '#f97316'], fx: 'smoke',
    head(g, c) {
      P(g, [-0.95, -0.8, 0.3, -0.78, 1.6, 0, 0.3, 0.78, -0.95, 0.8], '#f8fafc', '#2563eb', 0.06);
      E(g, 0.28, 0, 0.58, 0.36, 0, '#0f172a', '#38bdf8', 0.05);
      for (const sd of [-1, 1]) RR(g, -0.6, sd * 0.95, 0.65, 0.3, 0.08, '#2563eb', '#0f172a', 0.04);
      eyePair(g, c, 'visored' in {} ? 'robot' : 'glow', { ex: 0.35, ey: 0.22, er: 0.12, col: '#38bdf8' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) for (const sd of [-1, 1]) {
        RR(g, -0.25, sd * 1.05, 0.55, 0.34, 0.08, '#2563eb', '#0f172a', 0.04);
        C(g, -0.62, sd * 1.05, 0.14 + 0.06 * Math.sin(c.t * 14), '#f97316');
      }
      tubeSeg(g, c, 0.84, '#e2e8f0', (g, c, w) => { g.fillStyle = '#2563eb'; g.fillRect(-0.66, -0.15, 0.7, 0.3); });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Chrome Viper-X', cat: R2, c: ['#94a3b8', '#e2e8f0', '#84cc16'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', col: '#cbd5e1', muzzle: 'fang_jaw', tongue: '#84cc16', eyeStyle: 'robot', eyeCol: '#84cc16' });
      sheen(g, -0.2, -0.35, 0.5, 0.2, 0.45);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#94a3b8', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x) => {
          P(g, [x - 0.18, -w, x + 0.12, 0, x - 0.18, w], '#e2e8f0', '#475569', 0.04);
          L(g, [x, -w * 0.4, x + 0.14, 0, x, w * 0.4], '#84cc16', 0.05);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#cbd5e1', '#84cc16')
  },
  {
    name: 'Hyperloop Maglev', cat: R2, c: ['#0f172a', '#38bdf8', '#f8fafc'], fx: 'shockwave',
    head(g, c) {
      // Aerodynamic bullet-train maglev nose
      P(g, [-0.95, -0.82, 0.15, -0.82, 1.55, -0.18, 1.55, 0.18, 0.15, 0.82, -0.95, 0.82], '#f8fafc', '#0f172a', 0.06);
      RR(g, 0.3, 0, 0.72, 1.15, 0.2, '#0f172a', '#38bdf8', 0.05);
      L(g, [-0.85, 0, 1.3, 0], '#38bdf8', 0.1);
      eyePair(g, c, 'glow', { ex: 0.42, ey: 0.34, er: 0.14, col: '#38bdf8' });
    },
    seg(g, c) {
      // Maglev passenger pod train cars!
      const role = c.i % 4;
      tubeSeg(g, c, 0.86, '#f8fafc', (g, c, w) => {
        if (role === 0) { g.fillStyle = '#0f172a'; g.fillRect(-0.4, -w, 0.14, w * 2); }
        else { RR(g, -0.3, -w * 0.56, 0.4, 0.32, 0.06, '#0f172a', '#38bdf8', 0.03); RR(g, -0.3, w * 0.56, 0.4, 0.32, 0.06, '#0f172a', '#38bdf8', 0.03); }
        g.fillStyle = '#38bdf8'; g.fillRect(-0.66, -0.07, 0.7, 0.14);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#38bdf8', '#f8fafc')
  },
  {
    name: 'Voxel Pixel-Bot', cat: R2, c: ['#3b82f6', '#ec4899', '#facc15'], fx: 'confetti',
    head(g, c) {
      const pu = Math.sin(c.t * 8) * 0.12;
      RR(g, 0, 0, 1.9, 1.85, 0.12, '#3b82f6', '#1e3a8a', 0.07);
      RR(g, 0, 0, 1.45, 1.4, 0.08, '#0f172a');
      for (const sd of [-1, 1]) {
        g.fillStyle = '#facc15'; g.fillRect(0.15, sd * 0.35 - 0.14 + pu * 0.4, 0.28, 0.28);
      }
      g.fillStyle = '#ec4899'; g.fillRect(0.65, -0.25, 0.14, 0.5 + pu);
    },
    seg(g, c) {
      if (c.i % 2) return;
      const cols = ['#3b82f6', '#ec4899', '#facc15', '#22c55e'];
      const col = cols[((c.i >> 1) + Math.floor(c.t * 3)) % 4];
      const sc = 1 + 0.08 * Math.sin(c.t * 7 - c.i);
      RR(g, 0, 0, 1.65 * sc, 1.65 * sc, 0.1, col, '#0f172a', 0.06);
      RR(g, -0.2, -0.2, 0.65, 0.65, 0.04, 'rgba(255,255,255,0.35)');
    },
    tail: (g, c) => { RR(g, -0.1, Math.sin(c.t * 9) * 0.15, 0.85, 0.85, 0.08, '#facc15', '#0f172a', 0.06); }
  },
  {
    name: 'Bio-Cyborg Spine', cat: R2, c: ['#1e293b', '#64748b', '#ef4444'], fx: 'electric',
    head(g, c) {
      // Half mechanical / half skeletal cybernetic skull!
      C(g, -0.05, 0, 1.0, '#cbd5e1', '#1e293b', 0.07);
      g.fillStyle = '#1e293b'; g.fillRect(-1.0, 0, 2.0, 1.0);
      RR(g, 0.72, 0, 0.68, 0.86, 0.15, '#e2e8f0', '#1e293b', 0.05);
      eyePair(g, c, 'socket', { ex: 0.32, ey: -0.4, er: 0.26, col: '#ef4444' });
      RR(g, 0.32, 0.4, 0.5, 0.45, 0.08, '#0f172a', '#ef4444', 0.05);
      C(g, 0.32, 0.4, 0.12, '#ef4444');
    },
    seg(g, c) {
      if (c.i % 2) return;
      for (const sd of [-1, 1]) L(g, [0, sd * 0.35, -0.25, sd * 1.15], '#cbd5e1', 0.13);
      RR(g, 0, 0, 0.95, 0.85, 0.18, '#334155', '#ef4444', 0.05);
      C(g, 0, 0, 0.16, '#ef4444');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#cbd5e1', '#ef4444')
  },
  {
    name: 'Firewall Sentinel', cat: R2, c: ['#450a0a', '#dc2626', '#fbbf24'], fx: 'ember',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.12, 0, '#7f1d1d', '#fbbf24', 0.07);
      P(g, [0.3, -0.55, 0.95, 0, 0.3, 0.55, -0.3, 0], '#dc2626', '#fbbf24', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.25, ey: 0.4, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#450a0a', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          RR(g, x, 0, 0.3, w * 1.6, 0.05, '#dc2626', '#fbbf24', 0.04);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#fbbf24')
  },
  {
    name: 'Laser Turret', cat: R2, c: ['#1e293b', '#64748b', '#22c55e'], fx: 'lasers',
    head(g, c) {
      const aim = Math.sin(c.t * 3) * 0.22;
      C(g, -0.1, 0, 1.0, '#334155', '#0f172a', 0.07);
      g.save(); g.rotate(aim);
      RR(g, 0.65, -0.28, 1.4, 0.22, 0.04, '#64748b', '#0f172a', 0.04);
      RR(g, 0.65, 0.28, 1.4, 0.22, 0.04, '#64748b', '#0f172a', 0.04);
      C(g, 1.4, -0.28, 0.1, '#22c55e'); C(g, 1.4, 0.28, 0.1, '#22c55e');
      g.restore();
      C(g, -0.1, 0, 0.42, '#0f172a', '#22c55e', 0.05);
      C(g, -0.1, 0, 0.18, '#22c55e');
    },
    seg(g, c) {
      if (c.i % 3 === 1) {
        C(g, -0.3, 0, 0.72, '#475569', '#0f172a', 0.05);
        RR(g, 0.15, 0, 0.8, 0.26, 0.04, '#22c55e');
      } else tubeSeg(g, c, 0.8, '#1e293b', null);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#334155', '#22c55e')
  },
  {
    name: 'Photon Weaver', cat: R2, c: ['#f8fafc', '#38bdf8', '#f472b6'], fx: 'neon_dots',
    head(g, c) {
      C(g, 0, 0, 0.98, '#f8fafc', '#38bdf8', 0.06);
      eyePair(g, c, 'sunglass', { ex: 0.34, ey: 0.42, er: 0.24, col: '#f472b6' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.85, '#0f172a', (g, c, w) => {
        for (let s = 0; s < 3; s++) {
          const pts = [];
          for (let x = -0.66; x <= 0.04; x += 0.11) pts.push(x, Math.sin((c.i * (c.sp || 0.55) - x) * 2.2 + s * 2.1 + c.t * 4) * w * 0.65);
          L(g, pts, ['#38bdf8', '#f472b6', '#f8fafc'][s], 0.11);
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#38bdf8', '#f472b6')
  },
  {
    name: 'Arc Welder Mech', cat: R2, c: ['#334155', '#f59e0b', '#38bdf8'], fx: 'electric',
    head(g, c) {
      // Heavy welding mask helmet with glowing arc spark slit!
      RR(g, 0.05, 0, 1.9, 1.65, 0.35, '#475569', '#1e293b', 0.07);
      RR(g, 0.48, 0, 0.44, 1.3, 0.1, '#090d16', '#f59e0b', 0.05);
      const sp = Math.sin(c.t * 16) > 0;
      L(g, [0.48, -0.5, 0.48, 0.5], sp ? '#38bdf8' : '#f59e0b', 0.12);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#334155', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => {
          C(g, x, -w * 0.6, 0.09, '#f59e0b'); C(g, x, w * 0.6, 0.09, '#f59e0b');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#f59e0b', '#38bdf8')
  },
  {
    name: 'Neural Link', cat: R2, c: ['#312e81', '#a855f7', '#2dd4bf'], fx: 'spores',
    head(g, c) {
      // Glowing brain-synapse dome head!
      E(g, 0, 0, 1.12, 0.98, 0, '#1e1b4b', '#a855f7', 0.06);
      for (let k = -2; k <= 2; k++) {
        const y = k * 0.32;
        L(g, [-0.7, y, -0.1, y + Math.sin(c.t * 4 + k) * 0.12, 0.5, y * 0.7], '#2dd4bf', 0.06);
        C(g, -0.1, y + Math.sin(c.t * 4 + k) * 0.12, 0.09, '#a855f7');
      }
      eyePair(g, c, 'glow', { ex: 0.45, ey: 0.42, er: 0.18, col: '#2dd4bf' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.85, '#1e1b4b', (g, c, w) => {
        const pu = (c.t * 1.5 - c.i * 0.15) % 1;
        L(g, [-0.66, 0, 0.04, 0], '#a855f7', 0.08);
        if (pu < 0.35) C(g, -0.32, 0, 0.18, '#2dd4bf');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#a855f7', '#2dd4bf')
  },
  {
    name: 'Mecha Mantis-Blade', cat: R2, c: ['#064e3b', '#10b981', '#f97316'], fx: 'lasers',
    head(g, c) {
      const sw = Math.sin(c.t * 7) * 0.18;
      for (const sd of [-1, 1]) P(g, [0.4, sd * 0.45, 1.65, sd * (0.35 + sw), 0.7, sd * 0.1], '#f97316', '#064e3b', 0.05);
      beastHead(g, c, { cranium: 'mantis', col: '#065f46', muzzle: 'none', eyeStyle: 'robot', eyeCol: '#f97316' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.1, sd * 0.8, -0.75, sd * 1.65, -0.5, sd * 0.8], '#f97316', '#022c22', 0.04);
      tubeSeg(g, c, 0.86, '#064e3b', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => P(g, [x - 0.15, -w * 0.7, x + 0.15, 0, x - 0.15, w * 0.7], '#10b981'));
      });
    },
    tail: (g, c) => { for (const sd of [-1, 1]) P(g, [0.3, sd * 0.25, -1.15, sd * 0.65, -0.3, 0], '#f97316', '#064e3b', 0.04); }
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_03_04 = (() => {

const R3 = 'Cosmic Deep Space';
const R4 = 'Elemental Spirits';

const SPECS = [
  // ===================== REALM 3: COSMIC DEEP SPACE (25) =====================
  {
    name: 'Quasar Beam', cat: R3, c: ['#1e1b4b', '#818cf8', '#fef08a'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.0, '#090821', '#818cf8', 0.07);
      // Relativistic polar jets!
      const pu = 0.75 + 0.25 * Math.sin(c.t * 10);
      L(g, [0, -1.5 * pu, 0, 1.5 * pu], '#fef08a', 0.2);
      C(g, 0, 0, 0.55, '#fef08a', '#fff', 0.04);
      eyePair(g, c, 'star', { ex: 0.35, ey: 0.38, er: 0.18, col: '#818cf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.85, '#1e1b4b', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#fef08a', 0.22);
        perOv(g, c, 0.5, 0, (g, x) => C(g, x, 0, 0.14, '#fff'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#818cf8', '#fef08a')
  },
  {
    name: 'Supernova Crown', cat: R3, c: ['#7c2d12', '#f97316', '#fef08a'], fx: 'ember',
    head(g, c) {
      STAR(g, 0, 0, 10, 1.48, 0.85, c.t * 0.9, '#f97316', '#7c2d12', 0.05);
      C(g, 0, 0, 0.86, '#fef08a');
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.38, er: 0.22, col: '#ea580c' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      const pu = 0.9 + 0.15 * Math.sin(c.t * 6 + c.i);
      STAR(g, 0, 0, 8, 0.92 * pu, 0.45, c.t * 1.2 * (c.i % 4 ? 1 : -1), '#f97316', '#7c2d12', 0.04);
      C(g, 0, 0, 0.4, '#fef08a');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fef08a')
  },
  {
    name: 'Eclipse Corona', cat: R3, c: ['#09090b', '#1e1b4b', '#fbbf24'], fx: 'stars',
    head(g, c) {
      const pu = 1 + 0.08 * Math.sin(c.t * 5);
      C(g, 0, 0, 1.18 * pu, '#fbbf24');
      C(g, 0.12, 0, 0.92, '#09090b', '#fbbf24', 0.05);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.4, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.92, '#fbbf24');
      C(g, Math.cos(c.t * 2 + c.i * 0.2) * 0.14, Math.sin(c.t * 2 + c.i * 0.2) * 0.14, 0.74, '#09090b');
    },
    tail: (g, c) => { C(g, -0.1, 0, 0.75, '#fbbf24'); C(g, 0.15, 0, 0.65, '#09090b'); }
  },
  {
    name: 'Dark Nebula', cat: R3, c: ['#3b0764', '#9333ea', '#f472b6'], fx: 'spores',
    head(g, c) {
      for (let k = 0; k < 5; k++) {
        const a = k * TAU / 5 + c.t * 0.4;
        C(g, Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0.62, k % 2 ? '#9333ea' : '#f472b6');
      }
      C(g, 0, 0, 0.75, '#3b0764');
      eyePair(g, c, 'star', { ex: 0.28, ey: 0.38, er: 0.2, col: '#f472b6' });
    },
    seg(g, c) {
      const a0 = g.globalAlpha;
      C(g, 0, Math.sin(c.t * 3 + c.i * 0.5) * 0.25, 0.92, '#3b0764');
      g.globalAlpha = a0 * 0.65;
      C(g, -0.2, 0.2, 0.55, '#9333ea');
      C(g, -0.35, -0.25, 0.42, '#f472b6');
      g.globalAlpha = a0;
      if (c.i % 3 === 0) star4(g, -0.3, (c.i % 2 ? 0.4 : -0.4), 0.18, '#fff');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#9333ea', '#f472b6')
  },
  {
    name: 'Asteroid Miner', cat: R3, c: ['#44403c', '#78716c', '#38bdf8'], fx: 'glints',
    head(g, c) {
      // Mining drill ship chewing through space rock!
      RR(g, -0.35, 0, 1.35, 1.5, 0.25, '#f59e0b', '#44403c', 0.06);
      P(g, [0.35, -0.58, 1.72, 0, 0.35, 0.58], '#94a3b8', '#1e293b', 0.05);
      const sp = (c.t * 3) % 1;
      for (let k = -1; k <= 1; k++) L(g, [0.55 + sp * 0.4, -0.35 + k * 0.12, 0.95 + sp * 0.4, 0.35 - k * 0.12], '#475569', 0.06);
      eyePair(g, c, 'robot', { ex: -0.15, ey: 0.42, er: 0.18, col: '#38bdf8' });
    },
    seg(g, c) {
      if (c.i % 3 === 0) { POLY(g, 0, 0, 7, 0.9, c.i, '#57534e', '#1c1917', 0.06); C(g, 0.1, -0.1, 0.2, '#38bdf8'); }
      else tubeSeg(g, c, 0.72, '#44403c', (g, c, w) => { L(g, [-0.66, 0, 0.04, 0], '#f59e0b', 0.12); });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#38bdf8', '#e0f2fe')
  },
  {
    name: 'Wormhole Portal', cat: R3, c: ['#0f172a', '#6366f1', '#22d3ee'], fx: 'plasma_rings',
    head(g, c) {
      for (let r = 4; r >= 1; r--) C(g, 0, 0, r * 0.26, r % 2 ? '#0f172a' : '#6366f1', '#22d3ee', 0.04);
      eyePair(g, c, 'spiral', { ex: 0.3, ey: 0.42, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      const sc = 0.65 + 0.3 * Math.sin(c.t * 5 - c.i * 0.6);
      C(g, 0, 0, 0.92 * sc, null, '#6366f1', 0.18);
      C(g, 0, 0, 0.62 * sc, null, '#22d3ee', 0.1);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#6366f1', '#22d3ee')
  },
  {
    name: 'Comet Ice-Tail', cat: R3, c: ['#0c4a6e', '#38bdf8', '#e0f2fe'], fx: 'crystals',
    head(g, c) {
      P(g, [-1.1, -0.75, 0.1, -0.95, 1.35, 0, 0.1, 0.95, -1.1, 0.75], '#e0f2fe', '#0284c7', 0.06);
      P(g, [-0.5, -0.5, 0.2, -0.6, 0.9, 0, 0.2, 0.6, -0.5, 0.5], '#38bdf8');
      eyePair(g, c, 'kawaii', { ex: 0.3, ey: 0.38, er: 0.2, col: '#0c4a6e' });
    },
    seg(g, c) {
      const f = 1 - (c.i / Math.max(12, c.n)) * 0.45;
      tubeSeg(g, c, 0.88 * f, '#0284c7', (g, c, w) => {
        L(g, [-0.66, -w * 0.4, 0.04, -w * 0.2], '#e0f2fe', 0.16);
        L(g, [-0.66, w * 0.35, 0.04, w * 0.15], '#bae6fd', 0.12);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#38bdf8', '#e0f2fe')
  },
  {
    name: 'Magnetar Pulse', cat: R3, c: ['#1e3a8a', '#3b82f6', '#e0f2fe'], fx: 'shockwave',
    head(g, c) {
      C(g, 0, 0, 1.0, '#1e3a8a', '#e0f2fe', 0.07);
      // Magnetic dipole field loops!
      for (const sd of [-1, 1]) E(g, 0, sd * 0.85, 0.85, 0.55, 0, null, '#60a5fa', 0.06);
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.36, er: 0.2, col: '#e0f2fe' });
    },
    seg(g, c) {
      const pu = 0.5 + 0.5 * Math.sin(c.t * 8 - c.i * 0.7);
      tubeSeg(g, c, 0.84, '#1e3a8a', (g, c, w) => {
        C(g, -0.32, 0, 0.22 + pu * 0.22, null, '#e0f2fe', 0.06);
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#3b82f6', '#e0f2fe')
  },
  {
    name: 'White Dwarf', cat: R3, c: ['#e0f2fe', '#bae6fd', '#ffffff'], fx: 'sparkle',
    head(g, c) {
      C(g, 0, 0, 1.15, 'rgba(186,230,253,0.45)');
      C(g, 0, 0, 0.92, '#ffffff', '#7dd3fc', 0.05);
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.4, er: 0.22, col: '#0284c7' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.88, '#ffffff', '#bae6fd', 0.06);
      star4(g, 0, 0, 0.5 + 0.15 * Math.sin(c.t * 5 + c.i), '#e0f2fe');
    },
    tail: (g, c) => star4(g, -0.3, 0, 0.8, '#ffffff')
  },
  {
    name: 'Red Giant Flare', cat: R3, c: ['#7f1d1d', '#ef4444', '#fbbf24'], fx: 'ember',
    head(g, c) {
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6 + c.t * 0.7;
        E(g, Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0.45, 0.22, a, null, '#fbbf24', 0.08);
      }
      C(g, 0, 0, 1.04, '#dc2626', '#7f1d1d', 0.07);
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.4, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#991b1b', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => C(g, x, Math.sin(c.t * 4 + x) * 0.3, 0.32, '#ef4444', '#fbbf24', 0.04));
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ef4444', '#fbbf24')
  },
  {
    name: 'Ringed Titan', cat: R3, c: ['#78350f', '#d97706', '#fde68a'], fx: 'stars',
    head(g, c) {
      E(g, 0, 0, 1.5, 0.48, -0.35, null, '#fde68a', 0.14);
      C(g, 0, 0, 0.92, '#d97706', '#78350f', 0.06);
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.38, er: 0.2, col: '#78350f' });
    },
    seg(g, c) {
      if (c.i % 3 === 0) {
        C(g, 0, 0, 0.85, '#d97706', '#78350f', 0.05);
        E(g, 0, 0, 1.45, 0.38, 0.3 + Math.sin(c.t + c.i) * 0.15, null, '#fde68a', 0.1);
      } else tubeSeg(g, c, 0.72, '#b45309', (g, c, w) => { g.fillStyle = '#fde68a'; g.fillRect(-0.66, -0.18, 0.7, 0.36); });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#d97706', '#fde68a')
  },
  {
    name: 'Cosmic Jelly', cat: R3, c: ['#312e81', '#a855f7', '#2dd4bf'], fx: 'spores',
    head(g, c) {
      // Translucent celestial jellyfish bell head!
      const pu = 1 + 0.08 * Math.sin(c.t * 5);
      g.beginPath(); g.arc(0.1, 0, 1.05 * pu, -PI / 2, PI / 2); g.closePath();
      g.fillStyle = 'rgba(168,85,247,0.75)'; g.fill();
      g.strokeStyle = '#2dd4bf'; g.lineWidth = 0.07; g.stroke();
      C(g, 0.35, 0, 0.35, '#2dd4bf');
      eyePair(g, c, 'kawaii', { ex: 0.48, ey: 0.44, er: 0.18, col: '#fff' });
    },
    seg(g, c) {
      // Flowing starlit tentacles!
      for (let k = -2; k <= 2; k++) {
        const y = k * 0.32 + Math.sin(c.t * 5 - c.i * 0.4 + k) * 0.18;
        L(g, [-0.66, y, 0.04, y * 0.9], k % 2 ? '#2dd4bf' : '#a855f7', 0.09);
      }
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#a855f7', '#2dd4bf')
  },
  {
    name: 'Starlight Whale', cat: R3, c: ['#0f172a', '#1d4ed8', '#fef08a'], fx: 'stars',
    head(g, c) {
      beastHead(g, c, { cranium: 'whale', col: '#0f172a', eyeStyle: 'round', eyeCol: '#fef08a' });
      // Star constellations painted onto whale brow
      L(g, [-0.6, -0.4, 0, -0.2, 0.5, -0.5, 0.9, 0], '#fef08a', 0.035);
      C(g, -0.6, -0.4, 0.08, '#fef08a'); C(g, 0.5, -0.5, 0.09, '#fef08a');
    },
    seg(g, c) {
      if (c.i % 5 === 2) for (const sd of [-1, 1]) P(g, [-0.2, sd * 0.85, -0.8, sd * 1.65, -0.1, sd * 0.95], '#1d4ed8', '#fef08a', 0.04);
      tubeSeg(g, c, 0.92, '#0f172a', (g, c, w) => {
        perOv(g, c, 0.6, 0, (g, x, j) => {
          const y = (hsh(j * 5) - 0.5) * w * 1.4;
          L(g, [x - 0.2, y, x + 0.2, -y * 0.6], '#fef08a', 0.03);
          C(g, x, y, 0.08, '#fef08a');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#1d4ed8', '#fef08a')
  },
  {
    name: 'Alien Mothership', cat: R3, c: ['#14532d', '#4ade80', '#a855f7'], fx: 'neon_dots',
    head(g, c) {
      C(g, 0, 0, 1.25, '#334155', '#4ade80', 0.07);
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8 + c.t * 2;
        C(g, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0.1, k % 2 ? '#4ade80' : '#a855f7');
      }
      C(g, 0.1, 0, 0.65, '#4ade80', '#052e16', 0.05);
      eyePair(g, c, 'kawaii', { ex: 0.25, ey: 0.28, er: 0.16, col: '#052e16' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.9, '#334155', '#4ade80', 0.05);
      C(g, 0, 0, 0.45, Math.sin(c.t * 6 + c.i) > 0 ? '#4ade80' : '#a855f7');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#4ade80', '#a855f7')
  },
  {
    name: 'Galactic Compass', cat: R3, c: ['#1e293b', '#d97706', '#fef08a'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.08, '#1e293b', '#d97706', 0.09);
      STAR(g, 0, 0, 4, 0.95, 0.22, Math.sin(c.t * 1.8) * 0.4, '#fef08a', '#b45309', 0.04);
      C(g, 0, 0, 0.24, '#ef4444');
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.85, '#1e293b', '#d97706', 0.07);
      E(g, 0, 0, 0.65, 0.25, c.t * 2 + c.i, null, '#fef08a', 0.04);
      C(g, 0, 0, 0.18, '#fef08a');
    },
    tail: (g, c) => { P(g, [0.4, -0.25, -1.1, 0, 0.4, 0.25], '#d97706', '#fef08a', 0.05); }
  },
  {
    name: 'Binary Twin-Star', cat: R3, c: ['#1d4ed8', '#f97316', '#ffffff'], fx: 'sparkle',
    head(g, c) {
      const a = c.t * 3;
      C(g, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.62, '#38bdf8', '#fff', 0.05);
      C(g, -Math.cos(a) * 0.45, -Math.sin(a) * 0.45, 0.62, '#f97316', '#fff', 0.05);
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.35, er: 0.16, col: '#fff' });
    },
    seg(g, c) {
      const a = c.t * 4 - c.i * 0.4;
      const y1 = Math.sin(a) * 0.62, y2 = -y1;
      L(g, [-0.5, y1, -0.1, y2], 'rgba(255,255,255,0.4)', 0.05);
      C(g, -0.32, y1, 0.32, '#38bdf8', '#fff', 0.03);
      C(g, -0.32, y2, 0.32, '#f97316', '#fff', 0.03);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#38bdf8', '#f97316')
  },
  {
    name: 'Solar Wind Sail', cat: R3, c: ['#92400e', '#f59e0b', '#fef08a'], fx: 'glints',
    head(g, c) {
      // Golden diamond solar sail wings!
      for (const sd of [-1, 1]) P(g, [0.2, 0, -0.45, sd * 1.45, -1.05, sd * 0.2], '#fef08a', '#b45309', 0.05);
      P(g, [-0.5, -0.35, 1.35, 0, -0.5, 0.35], '#f59e0b', '#78350f', 0.06);
      eyePair(g, c, 'sunglass', { ex: 0.3, ey: 0.28, er: 0.16, col: '#fde047' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.1, sd * 0.2, -0.3, sd * 1.35, -0.7, sd * 0.2], '#fef08a', '#b45309', 0.04);
      tubeSeg(g, c, 0.65, '#b45309', (g, c, w) => { g.fillStyle = '#fef08a'; g.fillRect(-0.66, -0.1, 0.7, 0.2); });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f59e0b', '#fef08a')
  },
  {
    name: 'Moonlit Wolf-Star', cat: R3, c: ['#1e293b', '#94a3b8', '#e0f2fe'], fx: 'stars',
    head(g, c) {
      C(g, -0.15, 0, 1.25, '#fef08a', '#0f172a', 0.04);
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#1e293b', earCol: '#334155', earIn: '#e0f2fe', muzzle: 'canine', muzCol: '#94a3b8', noseCol: '#09090b', eyeStyle: 'glow', eyeCol: '#e0f2fe' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#0f172a', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x, j) => {
          C(g, x, 0, 0.28, '#fef08a');
          C(g, x + 0.1, 0, 0.24, '#0f172a');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#334155', '#e0f2fe')
  },
  {
    name: 'Constellation Stag', cat: R3, c: ['#090821', '#312e81', '#fef08a'], fx: 'stars',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'stag', hornCol: '#fef08a', col: '#090821', muzzle: 'canine', muzCol: '#312e81', noseCol: '#fef08a', eyeStyle: 'star', eyeCol: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#090821', (g, c, w) => {
        perOv(g, c, 0.6, 0, (g, x, j) => {
          const y1 = (j % 2 ? 0.45 : -0.45);
          L(g, [x - 0.3, -y1, x, y1, x + 0.3, -y1 * 0.5], '#fef08a', 0.03);
          star4(g, x, y1, 0.18, '#fef08a');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#312e81', '#fef08a')
  },
  {
    name: 'Meteor Iron-Core', cat: R3, c: ['#292524', '#ea580c', '#fde047'], fx: 'ember',
    head(g, c) {
      // Flaming atmospheric entry shock bow ahead of iron meteorite!
      P(g, [0.4, -1.35, 1.55, 0, 0.4, 1.35], '#ea580c');
      POLY(g, -0.1, 0, 7, 1.0, 0.2, '#44403c', '#1c1917', 0.07);
      L(g, [-0.4, -0.3, 0.2, 0.1, 0.5, -0.3], '#fde047', 0.08);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.38, er: 0.2, col: '#fde047' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      POLY(g, 0, 0, 6, 0.86, c.i, '#292524', '#ea580c', 0.06);
      C(g, 0.1, 0, 0.22, '#fde047');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#fde047')
  },
  {
    name: 'Nebula Butterfly', cat: R3, c: ['#4c1d95', '#ec4899', '#38bdf8'], fx: 'spores',
    head(g, c) {
      for (const sd of [-1, 1]) L(g, [0.5, sd * 0.3, 1.35, sd * 0.85], '#38bdf8', 0.06);
      E(g, 0, 0, 0.95, 0.85, 0, '#4c1d95', '#ec4899', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 7 - c.i * 0.4) * 0.35;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.2, sd * 0.6); g.rotate(sd * fl);
        E(g, 0.1, sd * 0.78, 0.55, 0.78, sd * 0.2, '#ec4899', '#4c1d95', 0.05);
        C(g, 0.1, sd * 0.85, 0.22, '#38bdf8');
        g.restore();
      }
      tubeSeg(g, c, 0.72, '#4c1d95', (g, c, w) => { C(g, -0.3, 0, 0.18, '#38bdf8'); });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#38bdf8')
  },
  {
    name: 'Pluto Heart-Explorer', cat: R3, c: ['#94a3b8', '#e2e8f0', '#fda4af'], fx: 'heart',
    head(g, c) {
      C(g, 0, 0, 1.0, '#cbd5e1', '#475569', 0.06);
      heartP(g, -0.15, 0, 0.52, -PI / 2, '#fda4af', '#be185d', 0.05);
      eyePair(g, c, 'kawaii', { ex: 0.42, ey: 0.38, er: 0.2, col: '#1e293b' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.88, '#e2e8f0', '#64748b', 0.06);
      heartP(g, 0, 0, 0.36 + 0.06 * Math.sin(c.t * 5 + c.i), -PI / 2, '#fda4af');
    },
    tail: (g, c) => heartP(g, -0.2, 0, 0.65, -PI / 2, '#fda4af', '#be185d', 0.05)
  },
  {
    name: 'Gravity Lens', cat: R3, c: ['#020617', '#4f46e5', '#a5f3fc'], fx: 'plasma_rings',
    head(g, c) {
      C(g, 0, 0, 1.08, '#020617', '#a5f3fc', 0.08);
      E(g, 0, 0, 0.9, 0.55, c.t * 2, null, '#4f46e5', 0.06);
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.38, er: 0.2, col: '#a5f3fc' });
    },
    seg(g, c) {
      const pu = 1 + 0.14 * Math.sin(c.t * 5 - c.i * 0.45);
      tubeSeg(g, c, 0.86 * pu, '#020617', (g, c, w) => {
        perOv(g, c, 0.42, 0, (g, x) => {
          g.strokeStyle = '#a5f3fc'; g.lineWidth = 0.05;
          g.beginPath(); g.arc(x, 0, w * 0.85, -1.2, 1.2); g.stroke();
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#020617', '#a5f3fc')
  },
  {
    name: 'Sun-Eater Serpent', cat: R3, c: ['#18181b', '#b91c1c', '#facc15'], fx: 'ember',
    head(g, c) {
      // Dragon jaws devouring a golden sun!
      C(g, 1.25, 0, 0.46, '#facc15', '#ea580c', 0.05);
      beastHead(g, c, { cranium: 'dragon', horns: 'dragon', hornCol: '#facc15', col: '#18181b', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#18181b', (g, c, w) => {
        perOv(g, c, 0.6, 0, (g, x) => {
          C(g, x, 0, 0.34, '#b91c1c', '#facc15', 0.05);
          C(g, x, 0, 0.14, '#facc15');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#b91c1c', '#facc15')
  },
  {
    name: 'Chrono Orrery', cat: R3, c: ['#78350f', '#fbbf24', '#38bdf8'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.04, '#1e293b', '#fbbf24', 0.09);
      for (let k = 1; k <= 2; k++) {
        const a = c.t * (3 - k) + k * 2;
        C(g, 0, 0, k * 0.42, null, '#d97706', 0.035);
        C(g, Math.cos(a) * k * 0.42, Math.sin(a) * k * 0.42, 0.14, k === 1 ? '#fbbf24' : '#38bdf8');
      }
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.4, er: 0.18, col: '#fbbf24' });
    },
    seg(g, c) {
      if (c.i % 3 !== 0) { tubeSeg(g, c, 0.45, '#b45309', null); return; }
      C(g, 0, 0, 0.85, '#1e293b', '#fbbf24', 0.07);
      const a = c.t * 3 + c.i;
      C(g, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.18, '#38bdf8');
      C(g, 0, 0, 0.22, '#fbbf24');
    },
    tail: (g, c) => { C(g, -0.2, 0, 0.55, '#fbbf24', '#78350f', 0.06); }
  },

  // ===================== REALM 4: ELEMENTAL SPIRITS (25) =====================
  {
    name: 'Typhoon Vortex', cat: R4, c: ['#0f172a', '#0284c7', '#e0f2fe'], fx: 'waves',
    head(g, c) {
      C(g, 0, 0, 1.04, '#0f172a', '#38bdf8', 0.06);
      g.save(); g.rotate(c.t * 4);
      for (let k = 0; k < 4; k++) { g.rotate(PI / 2); g.beginPath(); g.arc(0.35, 0, 0.55, 0, PI); g.strokeStyle = '#e0f2fe'; g.lineWidth = 0.12; g.stroke(); }
      g.restore();
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.18, col: '#38bdf8' });
    },
    seg(g, c) {
      const f = 1 - (c.i / Math.max(12, c.n)) * 0.45;
      tubeSeg(g, c, 0.92 * f, '#0284c7', (g, c, w) => {
        perOv(g, c, 0.45, c.t * 2, (g, x) => L(g, [x - 0.15, -w, x + 0.15, w], '#e0f2fe', 0.09));
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#0284c7', '#e0f2fe')
  },
  {
    name: 'Pyroclasm Ash', cat: R4, c: ['#1c1917', '#57534e', '#ef4444'], fx: 'smoke',
    head(g, c) {
      POLY(g, 0, 0, 8, 1.08, 0.2, '#292524', '#0c0a09', 0.07);
      L(g, [-0.5, -0.5, 0.1, -0.1, 0.8, -0.4], '#ef4444', 0.1);
      L(g, [-0.4, 0.4, 0.2, 0.1, 0.7, 0.45], '#f97316', 0.08);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.36, er: 0.2, col: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#292524', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x, j) => {
          C(g, x, j % 2 ? 0.35 : -0.35, 0.24, '#57534e');
          L(g, [x - 0.18, -0.2, x + 0.18, 0.2], '#ef4444', 0.07);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ef4444', '#fb923c')
  },
  {
    name: 'Glacier Shatter', cat: R4, c: ['#0369a1', '#7dd3fc', '#f0f9ff'], fx: 'crystals',
    head(g, c) {
      const sh = 0.5 + 0.5 * Math.sin(c.t * 4.2);
      P(g, [-1.05, -0.6, -0.2, -1.05, 1.48, 0, -0.2, 1.05, -1.05, 0.6], '#7dd3fc', '#0369a1', 0.06);
      P(g, [-0.4, 0, 0.3, -0.65, 1.2, 0, 0.3, 0.65], lerpC('#e0f2fe', '#ffffff', sh));
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.38, er: 0.18, col: '#0284c7' });
    },
    seg(g, c) {
      const sp = 1 + 0.14 * Math.sin(c.t * 5 - c.i * 0.5);
      if (c.i % 3 === 0) for (const sd of [-1, 1]) P(g, [-0.45, sd * 0.8, 0.05, sd * 0.8, -0.2, sd * 1.45 * sp], '#f0f9ff', '#0284c7', 0.04);
      tubeSeg(g, c, 0.88, '#0284c7', (g, c, w) => {
        perOv(g, c, 0.48, c.t * 1.3, (g, x) => P(g, [x - 0.2, 0, x, -w * 0.8, x + 0.2, 0, x, w * 0.8], '#bae6fd'));
      });
    },
    tail: (g, c) => P(g, [0.4, -0.4, -1.25 - 0.12 * Math.sin(c.t * 5), 0, 0.4, 0.4], '#e0f2fe', '#0284c7', 0.05)
  },
  {
    name: 'Monsoon Spirit', cat: R4, c: ['#0f766e', '#2dd4bf', '#e0f2fe'], fx: 'bubble',
    head(g, c) {
      E(g, 0.05, 0, 1.05, 0.92, 0, '#0f766e', '#e0f2fe', 0.06);
      for (const sd of [-1, 1]) P(g, [-0.1, sd * 0.7, -0.9, sd * 1.25, -0.5, sd * 0.45], '#2dd4bf');
      eyePair(g, c, 'kawaii', { ex: 0.32, ey: 0.42, er: 0.2, col: '#fff' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#0f766e', (g, c, w) => {
        perOv(g, c, 0.48, c.t * 1.8, (g, x, j) => {
          L(g, [x - 0.15, -w * 0.6, x + 0.15, -w * 0.3], '#e0f2fe', 0.06);
          L(g, [x - 0.15, w * 0.3, x + 0.15, w * 0.6], '#2dd4bf', 0.06);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#2dd4bf', '#0f766e')
  },
  {
    name: 'Sandstorm Djinn', cat: R4, c: ['#78350f', '#d97706', '#fde68a'], fx: 'sand',
    head(g, c) {
      // Swirling desert turban & golden djinn crown!
      C(g, -0.1, 0, 1.05, '#fef3c7', '#b45309', 0.06);
      L(g, [-0.8, -0.5, 0.3, -0.7, -0.6, 0.4, 0.4, 0.6], '#d97706', 0.1);
      C(g, 0.05, 0, 0.22, '#38bdf8', '#fbbf24', 0.05);
      eyePair(g, c, 'glow', { ex: 0.44, ey: 0.36, er: 0.2, col: '#fde68a' });
    },
    seg(g, c) {
      const f = 1 - (c.i / Math.max(12, c.n)) * 0.5;
      tubeSeg(g, c, 0.9 * f, '#b45309', (g, c, w) => {
        perOv(g, c, 0.45, c.t * 2, (g, x) => L(g, [x - 0.2, -w, x + 0.2, w], '#fde68a', 0.1));
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#d97706', '#fde68a')
  },
  {
    name: 'Seismic Fault', cat: R4, c: ['#44403c', '#a8a29e', '#f97316'], fx: 'shockwave',
    head(g, c) {
      RR(g, 0, 0, 1.9, 1.75, 0.22, '#57534e', '#1c1917', 0.07);
      // Glowing tectonic fault line split down head center!
      L(g, [-0.85, 0, -0.3, -0.25, 0.25, 0.22, 0.9, 0], '#f97316', 0.14);
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.48, er: 0.2, col: '#f97316' });
    },
    seg(g, c) {
      const j = (c.i % 4 < 2 ? 0.12 : -0.12);
      tubeSeg(g, c, 0.9, '#44403c', (g, c, w) => {
        L(g, [-0.66, j, 0.04, -j], '#f97316', 0.16);
        g.fillStyle = '#a8a29e'; g.fillRect(-0.5, -w * 0.78, 0.38, w * 0.42);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#57534e', '#f97316')
  },
  {
    name: 'Ball Lightning', cat: R4, c: ['#1e3a8a', '#38bdf8', '#ffffff'], fx: 'electric',
    head(g, c) {
      C(g, 0, 0, 1.05, '#1e3a8a', '#38bdf8', 0.07);
      for (let k = 0; k < 5; k++) {
        const a = c.t * 8 + k * TAU / 5;
        L(g, [0, 0, Math.cos(a) * 0.7, Math.sin(a) * 0.7, Math.cos(a + 0.3) * 1.15, Math.sin(a + 0.3) * 1.15], '#fff', 0.06);
      }
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.2, col: '#fff' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.85, '#1e3a8a', '#38bdf8', 0.07);
      const a = c.t * 10 + c.i;
      L(g, [Math.cos(a) * 0.7, Math.sin(a) * 0.7, -Math.cos(a) * 0.7, -Math.sin(a) * 0.7], '#fff', 0.08);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#38bdf8', '#ffffff')
  },
  {
    name: 'Aurora Borealis', cat: R4, c: ['#064e3b', '#34d399', '#c084fc'], fx: 'sparkle',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'fox', col: '#064e3b', earCol: '#34d399', earIn: '#c084fc', muzzle: 'canine', muzCol: '#a7f3d0', noseCol: '#0f172a', whiskers: true, eyeStyle: 'glow', eyeCol: '#34d399' });
    },
    seg(g, c) {
      const sh = 0.5 + 0.5 * Math.sin(c.t * 2.5 - c.i * 0.25);
      tubeSeg(g, c, 0.9, lerpC('#064e3b', '#4c1d95', sh), (g, c, w) => {
        L(g, [-0.66, -w * 0.4, 0.04, -w * 0.4 + Math.sin(c.t * 4 + c.i) * 0.25], '#34d399', 0.2);
        L(g, [-0.66, w * 0.35, 0.04, w * 0.35 - Math.sin(c.t * 4 + c.i) * 0.25], '#c084fc', 0.16);
      });
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#34d399', '#c084fc')
  },
  {
    name: 'Obsidian Magma', cat: R4, c: ['#09090b', '#ea580c', '#fde047'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', horns: 'dragon', hornCol: '#09090b', col: '#18181b', muzzle: 'fang_jaw', tongue: '#ea580c', eyeStyle: 'glow', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#09090b', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => {
          P(g, [x - 0.18, -w, x, -0.1, x + 0.18, -w], '#ea580c');
          P(g, [x - 0.18, w, x, 0.1, x + 0.18, w], '#fde047');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#fde047')
  },
  {
    name: 'Dewdrop Morning', cat: R4, c: ['#bbf7d0', '#4ade80', '#e0f2fe'], fx: 'bubble',
    head(g, c) {
      // Clear water drop head resting on bright green leaf collar!
      for (const sd of [-1, 1]) E(g, -0.55, sd * 0.6, 0.6, 0.24, sd * 0.5, '#4ade80', '#166534', 0.04);
      C(g, 0.08, 0, 0.95, '#bae6fd', '#0284c7', 0.05);
      sheen(g, -0.25, -0.35, 0.35, 0.18, 0.65);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.19, col: '#0369a1' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      C(g, 0, 0, 0.88, '#e0f2fe', '#38bdf8', 0.05);
      C(g, -0.25, -0.28, 0.22, '#fff');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#4ade80', '#bbf7d0')
  },
  {
    name: 'Steam Geyser', cat: R4, c: ['#475569', '#38bdf8', '#f8fafc'], fx: 'smoke',
    head(g, c) {
      // Brass pressure valve nozzle head shooting steam puffs!
      RR(g, -0.2, 0, 1.4, 1.5, 0.28, '#475569', '#1e293b', 0.06);
      RR(g, 0.72, 0, 0.55, 0.85, 0.12, '#b45309', '#451a03', 0.05);
      const u = (c.t * 1.8) % 1;
      C(g, 1.1 + u * 0.7, Math.sin(u * 5) * 0.15, 0.22 + u * 0.2, 'rgba(248,250,252,' + (1 - u) + ')');
      eyePair(g, c, 'robot', { ex: 0.1, ey: 0.4, er: 0.18, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#475569', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          RR(g, x, 0, 0.18, w * 1.8, 0.04, '#b45309');
          C(g, x, 0, 0.14, '#38bdf8');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f8fafc', '#38bdf8')
  },
  {
    name: 'Whirlpool Current', cat: R4, c: ['#1e3a8a', '#06b6d4', '#f8fafc'], fx: 'waves',
    head(g, c) {
      C(g, 0, 0, 1.02, '#1e3a8a', '#06b6d4', 0.07);
      eyePair(g, c, 'spiral', { ex: 0.32, ey: 0.42, er: 0.24, col: '#06b6d4' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#1e3a8a', (g, c, w) => {
        const y = Math.sin(c.t * 5 - c.i * 0.55) * w * 0.55;
        L(g, [-0.66, y, 0.04, -y], '#06b6d4', 0.22);
        L(g, [-0.66, -y * 0.6, 0.04, y * 0.6], '#f8fafc', 0.09);
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#06b6d4', '#f8fafc')
  },
  {
    name: 'Solar Mirage', cat: R4, c: ['#9a3412', '#f59e0b', '#fef08a'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', frill: '#f59e0b', frillIn: '#fef08a', col: '#9a3412', muzzle: 'none', tongue: '#fef08a', eyeStyle: 'sunglass', eyeCol: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#9a3412', (g, c, w) => {
        const y = Math.sin(c.t * 4 + c.i * 0.5) * 0.2;
        g.fillStyle = '#f59e0b'; g.fillRect(-0.66, -w * 0.45 + y, 0.7, w * 0.4);
        g.fillStyle = '#fef08a'; g.fillRect(-0.66, w * 0.1 + y, 0.7, w * 0.28);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#f59e0b', '#fef08a')
  },
  {
    name: 'Frostbite Crystal', cat: R4, c: ['#1d4ed8', '#bae6fd', '#ffffff'], fx: 'snow',
    head(g, c) {
      // 6-point icy snowflake crown head!
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6 + c.t * 0.35;
        L(g, [0, 0, Math.cos(a) * 1.32, Math.sin(a) * 1.32], '#bae6fd', 0.1);
      }
      POLY(g, 0, 0, 6, 0.92, 0, '#1d4ed8', '#ffffff', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.3, ey: 0.38, er: 0.2, col: '#ffffff' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      g.save(); g.rotate(c.t * 1.1 * (c.i % 4 ? 1 : -1));
      for (let k = 0; k < 3; k++) { g.rotate(PI / 3); L(g, [-0.88, 0, 0.88, 0], '#bae6fd', 0.09); }
      C(g, 0, 0, 0.38, '#ffffff', '#1d4ed8', 0.05);
      g.restore();
    },
    tail: (g, c) => star4(g, -0.2, 0, 0.75, '#bae6fd')
  },
  {
    name: 'Amber Resin', cat: R4, c: ['#92400e', '#f59e0b', '#fef3c7'], fx: 'glints',
    head(g, c) {
      E(g, 0, 0, 1.12, 0.95, 0, '#f59e0b', '#78350f', 0.07);
      sheen(g, -0.25, -0.35, 0.45, 0.2, 0.55);
      eyePair(g, c, 'round', { ex: 0.35, ey: 0.4, er: 0.2, col: '#78350f' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      E(g, 0, 0, 0.92, 0.84, 0, '#f59e0b', '#92400e', 0.06);
      // Fossilized insect silhouette suspended inside translucent golden amber!
      if (c.i % 4 === 0) {
        C(g, 0, 0, 0.16, '#451a03');
        L(g, [-0.25, -0.25, 0.25, 0.25], '#451a03', 0.04);
        L(g, [-0.25, 0.25, 0.25, -0.25], '#451a03', 0.04);
      }
      sheen(g, -0.2, -0.3, 0.35, 0.15, 0.45);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#f59e0b', '#92400e')
  },
  {
    name: 'Tectonic Basalt', cat: R4, c: ['#27272a', '#52525b', '#fb923c'], fx: 'smoke',
    head(g, c) {
      for (let k = -1; k <= 1; k++) POLY(g, k * 0.25, k * 0.3, 6, 0.72, 0, '#3f3f46', '#fb923c', 0.05);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.38, er: 0.18, col: '#fb923c' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      POLY(g, 0, -0.35, 6, 0.56, 0, '#3f3f46', '#18181b', 0.05);
      POLY(g, 0, 0.35, 6, 0.56, 0, '#52525b', '#18181b', 0.05);
      C(g, 0, 0, 0.14, '#fb923c');
    },
    tail: (g, c) => { POLY(g, -0.1, 0, 6, 0.65, 0, '#27272a', '#fb923c', 0.06); }
  },
  {
    name: 'Hailstorm Spike', cat: R4, c: ['#334155', '#93c5fd', '#f8fafc'], fx: 'snow',
    head(g, c) {
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8;
        P(g, [Math.cos(a - 0.15) * 0.8, Math.sin(a - 0.15) * 0.8, Math.cos(a) * 1.45, Math.sin(a) * 1.45, Math.cos(a + 0.15) * 0.8, Math.sin(a + 0.15) * 0.8], '#f8fafc', '#334155', 0.04);
      }
      C(g, 0, 0, 0.88, '#334155', '#93c5fd', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.28, ey: 0.36, er: 0.18, col: '#93c5fd' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#334155', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x, j) => C(g, x, (j % 2 ? 0.35 : -0.35), 0.22, '#f8fafc', '#93c5fd', 0.04));
      }, { back(g, c, w) { if (c.i % 2 === 0) for (const sd of [-1, 1]) P(g, [-0.45, sd * w, -0.1, sd * w, -0.25, sd * (w + 0.5)], '#bae6fd', '#334155', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#bae6fd', '#334155')
  },
  {
    name: 'Cloudburst Nimbus', cat: R4, c: ['#334155', '#64748b', '#fde047'], fx: 'electric',
    head(g, c) {
      C(g, -0.3, -0.45, 0.65, '#64748b', '#1e293b', 0.05);
      C(g, -0.3, 0.45, 0.65, '#64748b', '#1e293b', 0.05);
      C(g, 0.25, 0, 0.85, '#475569', '#1e293b', 0.06);
      if (Math.sin(c.t * 10) > 0.2) P(g, [0.85, -0.1, 1.45, 0.15, 1.05, 0.15, 1.35, 0.55], '#fde047');
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.38, er: 0.18, col: '#fde047' });
    },
    seg(g, c) {
      const sh = Math.sin(c.t * 12 + c.i) > 0.7;
      C(g, -0.2, 0.42, 0.62, sh ? '#94a3b8' : '#475569', '#1e293b', 0.04);
      C(g, -0.2, -0.42, 0.62, sh ? '#94a3b8' : '#475569', '#1e293b', 0.04);
      if (sh) L(g, [-0.4, -0.2, 0.1, 0.2], '#fde047', 0.1);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#64748b', '#fde047')
  },
  {
    name: 'Wildfire Spark', cat: R4, c: ['#7f1d1d', '#f97316', '#fde047'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'fox', col: '#dc2626', earCol: '#f97316', earIn: '#fde047', muzzle: 'canine', muzCol: '#fde047', noseCol: '#7f1d1d', eyeStyle: 'glow', eyeCol: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#991b1b', (g, c, w) => {
        const fl = Math.sin(c.t * 10 - c.i) * 0.2;
        P(g, [-0.66, 0, -0.3, -w * 0.7 + fl, 0.04, 0, -0.3, w * 0.7 + fl], '#f97316');
        C(g, -0.3, fl, 0.18, '#fde047');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Acid Rain-Viper', cat: R4, c: ['#14532d', '#84cc16', '#bef264'], fx: 'spores',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', col: '#14532d', muzzle: 'fang_jaw', tongue: '#bef264', eyeStyle: 'slit', eyeCol: '#bef264' });
      // Dripping toxic venom droplets from fangs
      const dr = (c.t * 1.4) % 1;
      C(g, 1.32, 0.25 + dr * 0.5, 0.12 * (1 - dr * 0.5), '#bef264');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#14532d', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x) => {
          C(g, x, -w * 0.4, 0.15, '#84cc16'); C(g, x + 0.18, w * 0.4, 0.13, '#bef264');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#84cc16', '#bef264')
  },
  {
    name: 'Prism Refraction', cat: R4, c: ['#ec4899', '#38bdf8', '#facc15'], fx: 'crystals',
    head(g, c) {
      P(g, [-0.95, -1.05, 1.5, 0, -0.95, 1.05], '#e0f2fe', '#0f172a', 0.06);
      // Rainbow spectral beam splitting out behind the glass prism!
      const rb = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
      for (let k = 0; k < 6; k++) L(g, [-0.95, (k - 2.5) * 0.3, -1.65, (k - 2.5) * 0.42], rb[k], 0.11);
      eyePair(g, c, 'round', { ex: 0.25, ey: 0.35, er: 0.18, col: '#ec4899' });
    },
    seg(g, c) {
      if (c.i % 2) return;
      const rb = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
      P(g, [-0.7, -0.82, 0.95, 0, -0.7, 0.82], rb[(c.i >> 1) % 6], '#ffffff', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#38bdf8')
  },
  {
    name: 'Magnetic North', cat: R4, c: ['#dc2626', '#cbd5e1', '#2563eb'], fx: 'glints',
    head(g, c) {
      // Classic U-shaped horseshoe magnet head with pulsing flux arcs!
      g.lineWidth = 0.44; g.lineCap = 'butt';
      g.beginPath(); g.arc(-0.2, 0, 0.72, PI / 2, PI * 1.5); g.strokeStyle = '#dc2626'; g.stroke();
      g.fillStyle = '#dc2626'; g.fillRect(-0.2, -0.94, 1.15, 0.44);
      g.fillStyle = '#2563eb'; g.fillRect(-0.2, 0.5, 1.15, 0.44);
      g.fillStyle = '#e2e8f0'; g.fillRect(0.65, -0.94, 0.4, 0.44); g.fillRect(0.65, 0.5, 0.4, 0.44);
      const fl = Math.sin(c.t * 14) * 0.18;
      L(g, [0.95, -0.68, 1.32 + fl, 0, 0.95, 0.68], '#fef08a', 0.07);
      eyePair(g, c, 'round', { ex: -0.25, ey: 0.35, er: 0.17, col: '#0f172a' });
    },
    seg(g, c) {
      const nPole = (Math.floor(c.i / 2) % 2) === 0;
      tubeSeg(g, c, 0.86, nPole ? '#dc2626' : '#2563eb', (g, c, w) => {
        if (c.i % 2 === 0) { g.fillStyle = '#e2e8f0'; g.fillRect(-0.42, -w, 0.2, w * 2); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#2563eb', '#dc2626')
  },
  {
    name: 'Static Discharge', cat: R4, c: ['#4c1d95', '#a855f7', '#fef08a'], fx: 'electric',
    head(g, c) {
      C(g, 0, 0, 1.0, '#4c1d95', '#fef08a', 0.06);
      for (let k = 0; k < 10; k++) {
        const a = k * TAU / 10 + Math.sin(c.t * 14 + k) * 0.2;
        L(g, [Math.cos(a) * 0.9, Math.sin(a) * 0.9, Math.cos(a) * 1.38, Math.sin(a) * 1.38], '#fef08a', 0.06);
      }
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.38, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#4c1d95', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x) => L(g, [x - 0.12, -w * 0.7, x + 0.08, 0, x - 0.12, w * 0.7], '#fef08a', 0.08));
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#a855f7', '#fef08a')
  },
  {
    name: 'Mudslide Golem', cat: R4, c: ['#451a03', '#78350f', '#a16207'], fx: 'ink',
    head(g, c) {
      for (let k = -1; k <= 1; k++) C(g, 0.2, k * 0.45, 0.68, '#78350f', '#451a03', 0.05);
      C(g, 0, 0, 0.96, '#78350f', '#451a03', 0.06);
      eyePair(g, c, 'happy', { ex: 0.36, ey: 0.38, er: 0.22, col: '#fef3c7' });
    },
    seg(g, c) {
      const bob = Math.sin(c.t * 4 + c.i) * 0.12;
      C(g, -0.1, bob, 0.9, '#78350f', '#451a03', 0.05);
      if (c.i % 3 === 0) C(g, -0.25, (c.i % 2 ? 0.55 : -0.55) + bob, 0.25, '#a16207');
    },
    tail: (g, c) => { C(g, -0.1, 0, 0.65, '#78350f', '#451a03', 0.05); }
  },
  {
    name: 'Void Vacuum', cat: R4, c: ['#020617', '#1e1b4b', '#e2e8f0'], fx: 'mist',
    head(g, c) {
      C(g, 0, 0, 1.06, '#000000', '#4f46e5', 0.08);
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.4, er: 0.2, col: '#ffffff' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#000000', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => C(g, x, 0, 0.2, null, '#4f46e5', 0.04));
      }, { topGl: 0.05, edgeCol: '#312e81' });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#000000', '#4f46e5')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_05_06 = (() => {

const R5 = 'Deep Sea Abyss';
const R6 = 'Wild Predators';

const SPECS = [
  // ===================== REALM 5: DEEP SEA ABYSS (25) =====================
  {
    name: 'Angler Lantern', cat: R5, c: ['#1e1b4b', '#4c1d95', '#22d3ee'], fx: 'spores',
    head(g, c) {
      const sw = Math.sin(c.t * 4) * 0.16;
      // Glowing esca fishing lure arcing in front of toothy abyssal jaw
      g.beginPath(); g.moveTo(0.1, -0.15); g.quadraticCurveTo(1.2, -1.25 + sw, 1.85, -0.15 + sw * 1.4);
      g.strokeStyle = '#67e8f9'; g.lineWidth = 0.08; g.stroke();
      const pu = 0.78 + 0.22 * Math.sin(c.t * 9);
      C(g, 1.85, -0.15 + sw * 1.4, 0.42 * pu, 'rgba(34,211,238,0.3)');
      C(g, 1.85, -0.15 + sw * 1.4, 0.22 * pu, '#a5f3fc', '#fff', 0.04);
      E(g, -0.05, 0, 1.1, 0.96, 0, '#1e1b4b', '#090d16', 0.07);
      // Translucent needle teeth along wide jaw
      for (let k = -3; k <= 3; k++) P(g, [0.92, k * 0.22 - 0.06, 1.38, k * 0.18, 0.92, k * 0.22 + 0.06], '#e0f2fe');
      eyePair(g, c, 'glow', { ex: 0.25, ey: 0.56, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#1e1b4b', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x) => {
          C(g, x, -w * 0.55, 0.11, '#22d3ee'); C(g, x, w * 0.55, 0.11, '#22d3ee');
          L(g, [x - 0.15, 0, x + 0.15, 0], '#4c1d95', 0.08);
        });
      }, { back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.5, sd * w, -0.1, sd * w, -0.4, sd * (w + 0.52)], '#4c1d95', '#22d3ee', 0.03); } });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#4c1d95', '#22d3ee')
  },
  {
    name: 'Nautilus Spiral', cat: R5, c: ['#9a3412', '#fb923c', '#fef3c7'], fx: 'bubble',
    head(g, c) {
      E(g, -0.18, 0, 1.08, 0.96, 0, '#fef3c7', '#9a3412', 0.07);
      for (let k = -2; k <= 2; k++) L(g, [-0.7, k * 0.24, 0.2, k * 0.18], '#c2410c', 0.12);
      // Hood + wiggling cirri tentacles
      for (let k = -3; k <= 3; k++) {
        const w = Math.sin(c.t * 5 + k) * 0.15;
        L(g, [0.75, k * 0.14, 1.52, k * 0.22 + w], '#fb923c', 0.09);
      }
      P(g, [-0.1, -0.78, 0.92, -0.45, 0.92, 0.45, -0.1, 0.78], '#9a3412', '#431407', 0.05);
      eyePair(g, c, 'round', { ex: 0.4, ey: 0.48, er: 0.24, col: '#18181b' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        const rot = c.t * 1.4 + c.i * 0.5;
        C(g, -0.3, 0, 0.78, '#fef3c7', '#9a3412', 0.06);
        g.save(); g.translate(-0.3, 0); g.rotate(rot);
        for (let k = 0; k < 6; k++) {
          const a = (k * TAU) / 6;
          L(g, [0, 0, Math.cos(a) * 0.72, Math.sin(a) * 0.72], '#c2410c', 0.07);
        }
        C(g, 0, 0, 0.22, '#9a3412');
        g.restore();
      } else {
        tubeSeg(g, c, 0.72, '#fb923c');
      }
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fb923c', '#fef3c7')
  },
  {
    name: 'Manta Glider', cat: R5, c: ['#0f172a', '#1e293b', '#7dd3fc'], fx: 'waves',
    head(g, c) {
      // Wide cephalic lobes framing plankton mouth + wing-like pectoral body
      P(g, [-0.6, -1.25, 0.45, -0.95, 1.1, -0.42, 0.85, 0, 1.1, 0.42, 0.45, 0.95, -0.6, 1.25], '#0f172a', '#7dd3fc', 0.06);
      for (const sd of [-1, 1]) {
        P(g, [0.85, sd * 0.3, 1.55, sd * 0.55, 1.25, sd * 0.16], '#1e293b', '#7dd3fc', 0.04);
        C(g, 0.1, sd * 0.45, 0.24, '#7dd3fc');
      }
      RR(g, 0.88, 0, 0.22, 0.44, 0.08, '#38bdf8');
      eyePair(g, c, 'round', { ex: 0.48, ey: 0.75, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 4.5 - c.i * 0.42) * 0.3;
      const wSpan = 0.8 + Math.max(0, 1 - c.i / 9) * 1.1;
      for (const sd of [-1, 1]) {
        P(g, [-0.55, sd * 0.4, 0.1, sd * 0.4, -0.25, sd * (wSpan + fl)], '#0f172a', '#7dd3fc', 0.04);
        P(g, [-0.4, sd * 0.45, -0.05, sd * 0.45, -0.25, sd * (wSpan * 0.72 + fl)], '#e0f2fe');
      }
      tubeSeg(g, c, 0.78, '#1e293b', (g, c, w) => {
        L(g, [-0.65, 0, 0.04, 0], '#7dd3fc', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#0f172a', '#7dd3fc')
  },
  {
    name: 'Siphonophore Glow', cat: R5, c: ['#083344', '#06b6d4', '#f472b6'], fx: 'neon_dots',
    head(g, c) {
      // Translucent gas-filled pneumatophore bell + trailing stinging zooids
      const pu = 1 + 0.08 * Math.sin(c.t * 6);
      E(g, 0.15, 0, 1.15 * pu, 0.85 / pu, 0, 'rgba(6,182,212,0.55)', '#67e8f9', 0.06);
      E(g, 0.35, 0, 0.65, 0.42, 0, '#f472b6');
      C(g, 0.55, -0.15, 0.16, '#fff');
      eyePair(g, c, 'glow', { ex: 0.15, ey: 0.38, er: 0.2, col: '#f472b6' });
    },
    seg(g, c) {
      const pu = 0.85 + 0.15 * Math.sin(c.t * 7 - c.i * 0.6);
      E(g, -0.3, 0, 0.42 * pu, 0.68 * pu, 0, 'rgba(8,51,68,0.72)', '#22d3ee', 0.05);
      C(g, -0.3, 0, 0.24 * pu, c.i % 2 ? '#f472b6' : '#22d3ee');
      for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.62, -0.78, sd * (0.9 + Math.sin(c.t * 6 + c.i) * 0.15)], '#f472b6', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#22d3ee', '#f472b6')
  },
  {
    name: 'Lionfish Venom-Fin', cat: R5, c: ['#7f1d1d', '#f8fafc', '#f97316'], fx: 'bubble',
    head(g, c) {
      // Venomous dorsal fan quills behind zebra-banded reef fish head
      for (let k = -4; k <= 4; k++) {
        const a = k * 0.3 + Math.sin(c.t * 5 + k) * 0.06;
        L(g, [-0.15, 0, Math.cos(a + PI) * 1.55, Math.sin(a + PI) * 1.55], k % 2 ? '#f8fafc' : '#7f1d1d', 0.09);
      }
      E(g, 0.18, 0, 0.96, 0.86, 0, '#f8fafc', '#7f1d1d', 0.06);
      RR(g, 0.28, 0, 0.34, 1.55, 0.08, '#991b1b');
      RR(g, -0.18, 0, 0.26, 1.48, 0.08, '#f97316');
      eyePair(g, c, 'fierce', { ex: 0.42, ey: 0.42, er: 0.24, col: '#f97316' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x, j) => RR(g, x, 0, 0.24, w * 2, 0.04, j % 2 ? '#7f1d1d' : '#f97316'));
      }, {
        back(g, c, w) {
          const sw = Math.sin(c.t * 6 - c.i * 0.4) * 0.14;
          for (const sd of [-1, 1]) {
            L(g, [-0.45, sd * w, -0.68, sd * (w + 0.72 + sw)], '#f8fafc', 0.06);
            L(g, [-0.18, sd * w, -0.35, sd * (w + 0.78 - sw)], '#dc2626', 0.06);
          }
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#dc2626')
  },
  {
    name: 'Hammerhead Steel', cat: R5, c: ['#334155', '#64748b', '#e2e8f0'], fx: 'waves',
    head(g, c) {
      // Unmistakable T-shaped cephalofoil hammerhead with eyes at outer tips!
      E(g, -0.18, 0, 0.88, 0.76, 0, '#475569', '#0f172a', 0.07);
      RR(g, 0.78, 0, 0.62, 2.38, 0.26, '#64748b', '#0f172a', 0.07);
      for (const sd of [-1, 1]) {
        for (let k = 0; k < 3; k++) L(g, [-0.25 - k * 0.16, sd * 0.48, -0.36 - k * 0.16, sd * 0.7], '#0f172a', 0.05);
        // Eyes perched right on the ends of the hammer!
        C(g, 0.88, sd * 1.05, 0.22, '#0f172a');
        C(g, 0.92, sd * 1.05, 0.14, '#e2e8f0');
        C(g, 0.95, sd * 1.05, 0.07, '#09090b');
      }
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#475569', (g, c, w) => {
        L(g, [-0.65, 0, 0.04, 0], '#94a3b8', 0.14);
        E(g, -0.3, w * 0.72, 0.35, 0.2, 0, '#e2e8f0');
      }, { back(g, c, w) { if (c.i === 3) P(g, [-0.55, -w, 0.1, -w, -0.45, -w - 0.82], '#334155', '#0f172a', 0.05); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#475569', '#94a3b8')
  },
  {
    name: 'Narwhal Ivory-Horn', cat: R5, c: ['#475569', '#cbd5e1', '#fef3c7'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, { cranium: 'whale', col: '#64748b', muzzle: 'narwhal_horn', eyeStyle: 'kawaii', ex: 0.35, ey: 0.56, er: 0.24 });
      for (const sd of [-1, 1]) {
        C(g, -0.25, sd * 0.48, 0.12, '#cbd5e1');
        C(g, -0.52, sd * 0.22, 0.14, '#334155');
      }
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#64748b', (g, c, w) => {
        perOv(g, c, 0.68, 0, (g, x, j) => {
          C(g, x, -w * 0.45, 0.14, j % 2 ? '#e2e8f0' : '#334155');
          C(g, x - 0.18, w * 0.42, 0.12, '#cbd5e1');
        });
      }, { back(g, c, w) { if (c.i === 3) for (const sd of [-1, 1]) E(g, -0.35, sd * (w + 0.36), 0.35, 0.22, sd * 0.5, '#64748b', '#1e293b', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#64748b', '#cbd5e1')
  },
  {
    name: 'Swordfish Blade', cat: R5, c: ['#1e3a8a', '#3b82f6', '#e0f2fe'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'shark', col: '#1e3a8a', muzzle: 'swordfish_bill', beakCol: '#0f172a', eyeStyle: 'fierce', ex: 0.35, ey: 0.46, er: 0.24, eyeCol: '#38bdf8' });
      P(g, [-0.55, -0.78, 0.15, -0.82, -0.4, -1.55], '#2563eb', '#0f172a', 0.05);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1e3a8a', (g, c, w) => {
        g.fillStyle = '#e0f2fe'; g.fillRect(-0.66, w * 0.1, 0.7, w * 0.9);
        L(g, [-0.65, 0, 0.04, 0], '#60a5fa', 0.08);
      }, { back(g, c, w) { if (c.i === 2) P(g, [-0.5, -w, 0.1, -w, -0.45, -w - 0.88], '#1d4ed8', '#0f172a', 0.05); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#1e3a8a', '#38bdf8')
  },
  {
    name: 'Sea Horse Coral', cat: R5, c: ['#be123c', '#fb7185', '#fde047'], fx: 'bubble',
    head(g, c) {
      // Long tubular seahorse snout + spiny coronet crown
      P(g, [0.4, -0.22, 1.52, -0.12, 1.52, 0.12, 0.4, 0.22], '#fb7185', '#881337', 0.05);
      E(g, 1.52, 0, 0.09, 0.18, 0, '#be123c', '#881337', 0.04);
      E(g, 0.05, 0, 0.88, 0.82, 0, '#fb7185', '#881337', 0.06);
      STAR(g, -0.45, 0, 5, 0.52, 0.24, 0, '#fde047', '#be123c', 0.04);
      eyePair(g, c, 'round', { ex: 0.28, ey: 0.42, er: 0.24, col: '#fde047' });
    },
    seg(g, c) {
      // Segmented bony seahorse armor rings + fluttering dorsal fin
      const fl = Math.sin(c.t * 14 + c.i) * 0.22;
      if (c.i % 3 === 1) P(g, [-0.4, -0.82, -0.1, -0.82, -0.25 + fl, -1.38], '#fde047', '#be123c', 0.04);
      tubeSeg(g, c, 0.84, '#be123c', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => {
          RR(g, x, 0, 0.28, w * 1.95, 0.08, '#fb7185', '#881337', 0.04);
          P(g, [x, -w, x + 0.1, -w - 0.18, x + 0.2, -w], '#fde047');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fb7185', '#fde047')
  },
  {
    name: 'Vampire Squid', cat: R5, c: ['#450a0a', '#991b1b', '#38bdf8'], fx: 'ink',
    head(g, c) {
      // Pointed mantle + ear-like paddle fins + glowing blue bioluminescent spots
      P(g, [-1.18, 0, -0.3, -0.92, 0.72, -0.82, 1.15, 0, 0.72, 0.82, -0.3, 0.92], '#450a0a', '#991b1b', 0.07);
      const fl = Math.sin(c.t * 5) * 0.18;
      for (const sd of [-1, 1]) {
        E(g, -0.68, sd * 0.78, 0.38, 0.2, sd * (0.4 + fl), '#991b1b', '#fca5a5', 0.04);
        L(g, [0.95, sd * 0.35, 1.48, sd * 0.5], '#fca5a5', 0.09);
      }
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.44, er: 0.28, col: '#38bdf8' });
    },
    seg(g, c) {
      const pu = 1 + 0.12 * Math.sin(c.t * 5 - c.i * 0.5);
      for (const sd of [-1, 1]) {
        P(g, [-0.55, sd * 0.35, 0.05, sd * 0.35, -0.35, sd * 1.15 * pu], '#450a0a', '#991b1b', 0.04);
        C(g, -0.3, sd * 0.75 * pu, 0.1, '#38bdf8');
      }
      tubeSeg(g, c, 0.76, '#7f1d1d', (g, c, w) => C(g, -0.3, 0, 0.14, '#38bdf8'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#991b1b', '#38bdf8')
  },
  {
    name: 'Orca Tide', cat: R5, c: ['#09090b', '#f8fafc', '#38bdf8'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'whale', col: '#09090b', markings: 'orca_patch', eyeStyle: 'fierce', ex: 0.45, ey: 0.52, er: 0.22, eyeCol: '#38bdf8' });
      E(g, 0.1, 0, 0.75, 0.25, 0, '#18181b');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#09090b', (g, c, w) => {
        g.fillStyle = '#f8fafc'; g.fillRect(-0.66, w * 0.28, 0.7, w * 0.72);
        if (c.i === 4) E(g, -0.3, -w * 0.3, 0.32, 0.28, 0.3, '#cbd5e1');
      }, { back(g, c, w) { if (c.i === 3) P(g, [-0.5, -w, 0.05, -w, -0.48, -w - 0.95], '#09090b', '#38bdf8', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#09090b', '#f8fafc')
  },
  {
    name: 'Beluga Frost', cat: R5, c: ['#e2e8f0', '#f8fafc', '#7dd3fc'], fx: 'snow',
    head(g, c) {
      // Bulbous melon forehead + friendly curved beluga smile
      E(g, 0.28, 0, 1.15, 0.92, 0, '#f8fafc', '#64748b', 0.06);
      E(g, 1.18, 0, 0.36, 0.38, 0, '#f8fafc', '#64748b', 0.05);
      E(g, 0.65, 0, 0.44, 0.48, 0, '#e0f2fe');
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.56, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#f8fafc', (g, c, w) => {
        perOv(g, c, 0.85, 0, (g, x) => sheen(g, x, -w * 0.35, 0.25, 0.18, 0.5));
      }, { back(g, c, w) { if (c.i === 3) for (const sd of [-1, 1]) E(g, -0.35, sd * (w + 0.3), 0.35, 0.2, sd * 0.45, '#f8fafc', '#64748b', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#f8fafc', '#7dd3fc')
  },
  {
    name: 'Moray Cave-Fang', cat: R5, c: ['#14532d', '#4d7c0f', '#fde047'], fx: 'bubble',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#14532d', muzzle: 'fang_jaw', eyeStyle: 'slit', ex: 0.25, ey: 0.44, er: 0.25, eyeCol: '#fde047' });
      // Pharyngeal inner glowing gullet + tall ribbon dorsal crest
      P(g, [-0.95, -0.18, -0.1, -0.12, -0.1, 0.12, -0.95, 0.18], '#84cc16');
      E(g, 0.92, 0, 0.22, 0.3, 0, '#dc2626');
    },
    seg(g, c) {
      const wave = Math.sin(c.t * 6 - c.i * 0.5) * 0.18;
      tubeSeg(g, c, 0.86, '#14532d', (g, c, w) => {
        perOv(g, c, 0.52, 0, (g, x, j) => C(g, x, (j % 2 ? -1 : 1) * w * 0.35, 0.16, '#4d7c0f'));
      }, { back(g, c, w) { RR(g, -0.3, -w - 0.12 + wave, 0.7, 0.26, 0.08, '#84cc16', '#14532d', 0.03); } });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#4d7c0f', '#fde047')
  },
  {
    name: 'Jelly Bell-Pulse', cat: R5, c: ['#831843', '#f472b6', '#f9a8d4'], fx: 'spores',
    head(g, c) {
      const pu = 1 + 0.14 * Math.sin(c.t * 6);
      g.beginPath();
      g.arc(0, 0, 1.05 * pu, -PI / 2, PI / 2);
      g.quadraticCurveTo(-0.3, 0, 0, -1.05 * pu);
      g.fillStyle = 'rgba(244,114,182,0.72)'; g.fill();
      g.strokeStyle = '#fbcfe8'; g.lineWidth = 0.06; g.stroke();
      E(g, 0.25, 0, 0.55 * pu, 0.65 * pu, 0, 'rgba(255,255,255,0.28)');
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.38, er: 0.22, col: '#fef08a' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 5 - c.i * 0.6) * 0.24;
      for (const sd of [-1, 1]) {
        L(g, [0.1, sd * 0.45, -0.3, sd * (0.45 + sw), -0.68, sd * (0.45 - sw)], '#f472b6', 0.13);
        L(g, [0.1, sd * 0.16, -0.68, sd * (0.16 + sw * 0.7)], '#fbcfe8', 0.08);
      }
      C(g, -0.3, sw * 0.5, 0.22, '#831843', '#f9a8d4', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f472b6', '#fbcfe8')
  },
  {
    name: 'Mantis Shrimp-Punch', cat: R5, c: ['#047857', '#f43f5e', '#38bdf8'], fx: 'shockwave',
    head(g, c) {
      // Stalked rainbow eyes + smashing club raptorial forearms!
      for (const sd of [-1, 1]) {
        L(g, [0.55, sd * 0.35, 1.05, sd * 0.65], '#047857', 0.12);
        C(g, 1.12, sd * 0.68, 0.26, '#f43f5e', '#fff', 0.05);
        L(g, [0.95, sd * 0.68, 1.3, sd * 0.68], '#09090b', 0.09);
        const punch = Math.max(0, Math.sin(c.t * 7 + sd)) * 0.35;
        RR(g, 0.65 + punch, sd * 0.92, 0.72, 0.34, 0.16, '#38bdf8', '#0f172a', 0.05);
      }
      E(g, 0, 0, 0.95, 0.78, 0, '#047857', '#022c22', 0.07);
      for (let k = -2; k <= 2; k++) L(g, [-0.45, k * 0.22, 0.35, k * 0.18], '#f43f5e', 0.06);
    },
    seg(g, c) {
      const cols = ['#047857', '#f43f5e', '#38bdf8', '#eab308'];
      tubeSeg(g, c, 0.88, cols[c.i % 4], (g, c, w) => {
        RR(g, -0.32, 0, 0.38, w * 1.9, 0.1, cols[(c.i + 1) % 4], '#0f172a', 0.04);
      }, { back(g, c, w) { for (const sd of [-1, 1]) L(g, [-0.25, sd * w, -0.45, sd * (w + 0.32)], '#38bdf8', 0.07); } });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f43f5e', '#38bdf8')
  },
  {
    name: 'Flying Fish-Wing', cat: R5, c: ['#0369a1', '#38bdf8', '#f0f9ff'], fx: 'waves',
    head(g, c) {
      E(g, 0.1, 0, 1.02, 0.74, 0, '#0369a1', '#0c4a6e', 0.06);
      E(g, 0.25, 0, 0.7, 0.4, 0, '#f0f9ff');
      eyePair(g, c, 'star', { ex: 0.42, ey: 0.42, er: 0.24, col: '#38bdf8' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 9 - c.i * 0.4) * 0.28;
      if (c.i === 2 || c.i === 3) {
        for (const sd of [-1, 1]) {
          P(g, [-0.5, sd * 0.5, 0.08, sd * 0.5, -0.45, sd * (2.05 + fl)], '#38bdf8', '#f0f9ff', 0.04);
          for (let r = 1; r <= 3; r++) L(g, [-0.15 - r * 0.1, sd * 0.55, -0.4, sd * (0.9 + r * 0.35 + fl)], '#f0f9ff', 0.03);
        }
      }
      tubeSeg(g, c, 0.84, '#0369a1', (g, c, w) => {
        g.fillStyle = '#e0f2fe'; g.fillRect(-0.66, w * 0.15, 0.7, w * 0.85);
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#38bdf8', '#f0f9ff')
  },
  {
    name: 'Clownfish Anemone', cat: R5, c: ['#ea580c', '#f8fafc', '#18181b'], fx: 'bubble',
    head(g, c) {
      beastHead(g, c, { cranium: 'whale', col: '#ea580c', markings: 'clown_bands', eyeStyle: 'round', ex: 0.42, ey: 0.46, er: 0.25, eyeCol: '#f59e0b' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 8 - c.i * 0.5) * 0.15;
      tubeSeg(g, c, 0.88, '#ea580c', (g, c, w) => {
        if (c.i % 3 === 1) RR(g, -0.32, 0, 0.36, w * 1.98, 0.06, '#f8fafc', '#18181b', 0.06);
      }, { back(g, c, w) { if (c.i % 4 === 2) for (const sd of [-1, 1]) E(g, -0.3, sd * (w + 0.28 + sw), 0.32, 0.22, sd * 0.3, '#ea580c', '#18181b', 0.05); } });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#ea580c', '#f8fafc')
  },
  {
    name: 'Cuttlefish Strobe', cat: R5, c: ['#312e81', '#ec4899', '#22d3ee'], fx: 'neon_dots',
    head(g, c) {
      E(g, -0.08, 0, 1.08, 0.88, 0, '#312e81', '#22d3ee', 0.06);
      for (let k = -2; k <= 2; k++) {
        const sw = Math.sin(c.t * 7 + k) * 0.16;
        L(g, [0.85, k * 0.18, 1.55, k * 0.26 + sw], '#ec4899', 0.11);
      }
      // Classic W-shaped cuttlefish pupils!
      for (const sd of [-1, 1]) {
        C(g, 0.25, sd * 0.48, 0.24, '#f8fafc', '#09090b', 0.05);
        L(g, [0.16, sd * 0.35, 0.28, sd * 0.42, 0.18, sd * 0.48, 0.28, sd * 0.55, 0.16, sd * 0.62], '#09090b', 0.06);
      }
    },
    seg(g, c) {
      const wave = Math.sin(c.t * 10 - c.i * 0.7) * 0.5 + 0.5;
      const band = lerpC('#ec4899', '#22d3ee', wave);
      tubeSeg(g, c, 0.86, '#312e81', (g, c, w) => {
        RR(g, -0.32, 0, 0.34, w * 1.9, 0.06, band);
      }, { back(g, c, w) { for (const sd of [-1, 1]) RR(g, -0.3, sd * (w + 0.12), 0.72, 0.24, 0.08, band); } });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#ec4899', '#22d3ee')
  },
  {
    name: 'Stingray Whip', cat: R5, c: ['#334155', '#0284c7', '#bae6fd'], fx: 'sand',
    head(g, c) {
      P(g, [-0.7, -1.15, 0.55, -0.95, 1.25, 0, 0.55, 0.95, -0.7, 1.15], '#334155', '#bae6fd', 0.06);
      for (const sd of [-1, 1]) C(g, 0.05, sd * 0.42, 0.16, '#0284c7');
      eyePair(g, c, 'round', { ex: 0.45, ey: 0.38, er: 0.22, col: '#bae6fd' });
    },
    seg(g, c) {
      const f = Math.max(0, 1 - c.i / 10);
      const fl = Math.sin(c.t * 5 - c.i * 0.45) * 0.22;
      if (f > 0.05) {
        for (const sd of [-1, 1]) P(g, [-0.55, sd * 0.4, 0.05, sd * 0.4, -0.25, sd * (0.5 + f * 1.15 + fl)], '#0284c7', '#bae6fd', 0.04);
      }
      tubeSeg(g, c, 0.72, '#334155', (g, c, w) => C(g, -0.3, 0, 0.14, '#bae6fd'));
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#334155', '#bae6fd')
  },
  {
    name: 'Blue Tang Reef', cat: R5, c: ['#1d4ed8', '#0f172a', '#facc15'], fx: 'bubble',
    head(g, c) {
      E(g, 0.1, 0, 1.0, 0.92, 0, '#1d4ed8', '#0f172a', 0.07);
      P(g, [-0.65, -0.55, 0.2, -0.22, -0.65, 0.55], '#0f172a');
      eyePair(g, c, 'kawaii', { ex: 0.45, ey: 0.42, er: 0.25 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1d4ed8', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#0f172a', w * 0.65);
        C(g, -0.32, 0, 0.16, '#facc15');
      }, { back(g, c, w) { if (c.i % 4 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (w + 0.26), 0.34, 0.2, sd * 0.3, '#facc15', '#0f172a', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#facc15', '#0f172a')
  },
  {
    name: 'Coelacanth Fossil', cat: R5, c: ['#1e293b', '#3b82f6', '#94a3b8'], fx: 'spores',
    head(g, c) {
      E(g, 0, 0, 1.08, 0.9, 0, '#1e293b', '#94a3b8', 0.07);
      for (const sd of [-1, 1]) P(g, [-0.35, sd * 0.45, 0.25, sd * 0.72, -0.1, sd * 0.22], '#334155', '#94a3b8', 0.04);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.45, er: 0.24, col: '#3b82f6' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 4.5 - c.i * 0.5) * 0.24;
      tubeSeg(g, c, 0.9, '#1e293b', (g, c, w) => {
        perOv(g, c, 0.42, 0, (g, x, j) => C(g, x, (j % 2 ? -0.35 : 0.35) * w, 0.16, '#94a3b8', '#0f172a', 0.04));
      }, { back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.35, sd * (w + 0.38 + fl * sd), 0.36, 0.2, sd * 0.5, '#3b82f6', '#94a3b8', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#1e293b', '#94a3b8')
  },
  {
    name: 'Sea Angel Wing', cat: R5, c: ['#bae6fd', '#f9a8d4', '#fef08a'], fx: 'heart',
    head(g, c) {
      // Translucent clione shell-less snail with tiny horn-ears & glowing orange heart core
      for (const sd of [-1, 1]) E(g, -0.15, sd * 0.78, 0.42, 0.2, sd * 0.45, '#f9a8d4', '#fff', 0.04);
      E(g, 0.1, 0, 0.88, 0.78, 0, 'rgba(186,230,253,0.75)', '#fff', 0.05);
      heartP(g, -0.05, 0, 0.35, -PI / 2, '#f43f5e');
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 8 - c.i * 0.5) * 0.38;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (0.95 + fl * 0.4), 0.42, 0.55, sd * fl, 'rgba(249,168,212,0.68)', '#fff', 0.04);
      tubeSeg(g, c, 0.72, 'rgba(186,230,253,0.72)', (g, c, w) => C(g, -0.3, 0, 0.18, '#fef08a'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#bae6fd', '#f9a8d4')
  },
  {
    name: 'Leafy Seadragon', cat: R5, c: ['#15803d', '#84cc16', '#fde047'], fx: 'leaves',
    head(g, c) {
      P(g, [0.4, -0.18, 1.58, -0.1, 1.58, 0.1, 0.4, 0.18], '#84cc16', '#14532d', 0.04);
      E(g, 0, 0, 0.86, 0.78, 0, '#15803d', '#14532d', 0.06);
      for (const sd of [-1, 1]) {
        E(g, -0.55, sd * 0.95, 0.48, 0.22, sd * 0.6, '#84cc16', '#14532d', 0.04);
        E(g, -0.1, sd * 1.05, 0.36, 0.18, sd * 0.2, '#fde047', '#14532d', 0.03);
      }
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.42, er: 0.22, col: '#fde047' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 4 - c.i * 0.5) * 0.22;
      tubeSeg(g, c, 0.8, '#15803d', (g, c, w) => {
        L(g, [-0.65, 0, 0.04, 0], '#fde047', 0.08);
      }, { back(g, c, w) { for (const sd of [-1, 1]) E(g, -0.32, sd * (w + 0.42), 0.38, 0.18, sd * (0.5 + sw), '#84cc16', '#14532d', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#84cc16', '#fde047')
  },
  {
    name: 'Dumbo Octopus', cat: R5, c: ['#fda4af', '#fbcfe8', '#ffffff'], fx: 'heart',
    head(g, c) {
      const fl = Math.sin(c.t * 6) * 0.32;
      for (const sd of [-1, 1]) E(g, -0.15, sd * 1.08, 0.38, 0.55, sd * (-0.3 + fl), '#fbcfe8', '#be185d', 0.05);
      E(g, 0, 0, 0.95, 0.88, 0, '#fda4af', '#be185d', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.42, er: 0.25 });
    },
    seg(g, c) {
      const pu = 0.85 + 0.15 * Math.sin(c.t * 5 - c.i * 0.5);
      tubeSeg(g, c, 0.82 * pu, '#fbcfe8', (g, c, w) => C(g, -0.3, 0, 0.16, '#fff'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fda4af', '#fff')
  },
  {
    name: 'Krill Biolume', cat: R5, c: ['#0c4a6e', '#22d3ee', '#f472b6'], fx: 'spores',
    head(g, c) {
      for (const sd of [-1, 1]) {
        const sw = Math.sin(c.t * 9 + sd) * 0.2;
        L(g, [0.75, sd * 0.22, 1.85, sd * (0.78 + sw)], '#22d3ee', 0.045);
        L(g, [0.75, sd * 0.12, 1.65, sd * (0.42 - sw)], '#f472b6', 0.035);
      }
      P(g, [-0.8, -0.62, 0.2, -0.7, 1.25, 0, 0.2, 0.7, -0.8, 0.62], '#0c4a6e', '#22d3ee', 0.06);
      eyePair(g, c, 'bug', { ex: 0.48, ey: 0.42, er: 0.22, col: '#f472b6' });
    },
    seg(g, c) {
      const leg = Math.sin(c.t * 14 - c.i * 0.8) * 0.24;
      tubeSeg(g, c, 0.8, 'rgba(12,74,110,0.85)', (g, c, w) => {
        C(g, -0.32, 0, 0.16, '#22d3ee');
      }, { back(g, c, w) { for (const sd of [-1, 1]) L(g, [-0.3, sd * w, -0.45 + leg, sd * (w + 0.48)], '#f472b6', 0.06); } });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#22d3ee', '#f472b6')
  },

  // ===================== REALM 6: WILD PREDATORS (25) =====================
  {
    name: 'Snow Leopard', cat: R6, c: ['#e2e8f0', '#94a3b8', '#38bdf8'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#e2e8f0', earCol: '#cbd5e1', earIn: '#fda4af',
        markings: 'leopard_spots', markCol: '#475569', muzzle: 'feline', muzCol: '#ffffff',
        noseCol: '#fb7185', whiskers: true, eyeStyle: 'cat', eyeCol: '#38bdf8'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#e2e8f0', (g, c, w) => {
        perOv(g, c, 0.6, 0, (g, x, j) => {
          C(g, x, (j % 2 ? -0.42 : 0.42) * w, 0.18, null, '#475569', 0.07);
          C(g, x - 0.2, (j % 2 ? 0.35 : -0.35) * w, 0.12, '#64748b');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#e2e8f0', '#475569')
  },
  {
    name: 'Black Panther', cat: R6, c: ['#09090b', '#27272a', '#10b981'], fx: 'mist',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#18181b', earCol: '#18181b', earIn: '#3f3f46',
        muzzle: 'feline', muzCol: '#27272a', noseCol: '#09090b', whiskers: true, whiskerCol: '#94a3b8',
        eyeStyle: 'cat', eyeCol: '#10b981', er: 0.27
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#18181b', (g, c, w) => {
        // Subtle ghost rosettes that catch emerald moonlight!
        perOv(g, c, 0.65, 0, (g, x, j) => C(g, x, (j % 2 ? -0.35 : 0.35) * w, 0.18, null, '#27272a', 0.06));
        sheen(g, -0.3, -w * 0.45, 0.25, 0.14, 0.16);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#18181b', '#10b981')
  },
  {
    name: 'Cheetah Sprint', cat: R6, c: ['#f59e0b', '#18181b', '#fef3c7'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#fbbf24', earCol: '#18181b', earIn: '#fef3c7',
        markings: 'cheetah_tears', muzzle: 'feline', muzCol: '#fef3c7', noseCol: '#18181b',
        whiskers: true, whiskerCol: '#18181b', eyeStyle: 'fierce', eyeCol: '#d97706'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#fbbf24', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x, j) => {
          C(g, x, (j % 2 ? -0.45 : 0.45) * w, 0.11, '#18181b');
          C(g, x + 0.18, 0, 0.09, '#18181b');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#fbbf24', '#18181b')
  },
  {
    name: 'Bengal Royal', cat: R6, c: ['#ea580c', '#18181b', '#fef3c7'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#f97316', earCol: '#18181b', earIn: '#fef3c7',
        markings: 'tiger_stripes', muzzle: 'feline', muzCol: '#fef3c7', noseCol: '#fb7185',
        whiskers: true, eyeStyle: 'fierce', eyeCol: '#fbbf24', er: 0.27
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.96, '#f97316', (g, c, w) => {
        perOv(g, c, 0.48, 0, (g, x) => P(g, [x - 0.12, -w, x + 0.1, -w, x, -0.05, x - 0.04, -w * 0.2], '#18181b'));
        perOv(g, c, 0.48, 0.24, (g, x) => P(g, [x - 0.12, w, x + 0.1, w, x, 0.05], '#18181b'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#f97316', '#18181b')
  },
  {
    name: 'Arctic Fox', cat: R6, c: ['#f8fafc', '#e2e8f0', '#38bdf8'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'fox', ears: 'fox', col: '#f8fafc', earCol: '#f8fafc', earIn: '#cbd5e1',
        markings: 'fox_cheeks', markCol: '#ffffff', muzzle: 'canine', muzCol: '#ffffff',
        noseCol: '#09090b', whiskers: true, whiskerCol: '#94a3b8', eyeStyle: 'kawaii', eyeCol: '#38bdf8'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        perOv(g, c, 0.72, 0, (g, x) => L(g, [x - 0.15, -w * 0.4, x + 0.12, 0, x - 0.15, w * 0.4], '#cbd5e1', 0.05));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#f8fafc', '#e2e8f0')
  },
  {
    name: 'Timber Wolf', cat: R6, c: ['#475569', '#94a3b8', '#fde047'], fx: 'mist',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'canine', ears: 'wolf', col: '#64748b', earCol: '#475569', earIn: '#cbd5e1',
        markings: 'fox_cheeks', markCol: '#e2e8f0', muzzle: 'canine', muzCol: '#cbd5e1',
        noseCol: '#09090b', eyeStyle: 'fierce', eyeCol: '#fde047'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#64748b', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#334155', 0.34);
        perOv(g, c, 0.5, 0, (g, x) => L(g, [x, -w * 0.65, x - 0.15, -w * 0.3], '#cbd5e1', 0.06));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#475569', '#e2e8f0')
  },
  {
    name: 'Golden Grizzly', cat: R6, c: ['#78350f', '#b45309', '#fde68a'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bear', ears: 'bear', col: '#92400e', earCol: '#78350f', earIn: '#fde68a',
        muzzle: 'bear', muzCol: '#d97706', noseCol: '#18181b', eyeStyle: 'fierce', eyeCol: '#fbbf24'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.98, '#78350f', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x) => L(g, [x - 0.1, -w * 0.5, x + 0.1, 0, x - 0.1, w * 0.5], '#b45309', 0.08));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#92400e', '#fde68a')
  },
  {
    name: 'Crowned Falcon', cat: R6, c: ['#334155', '#f8fafc', '#f59e0b'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bird', col: '#334155', crestCol: '#f59e0b', muzzle: 'raptor_beak',
        beakCol: '#f59e0b', eyeStyle: 'fierce', ex: 0.35, ey: 0.42, er: 0.25, eyeCol: '#fbbf24'
      });
      for (const sd of [-1, 1]) P(g, [0.35, sd * 0.45, 0.72, sd * 0.55, 0.45, sd * 0.8], '#18181b');
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 8 - c.i * 0.4) * 0.34;
      if (c.i % 4 === 1) for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.65, 0.05, sd * 0.65, -0.45, sd * (1.72 + fl)], '#475569', '#f8fafc', 0.04);
      tubeSeg(g, c, 0.88, '#334155', (g, c, w) => {
        perOv(g, c, 0.46, 0, (g, x) => { g.strokeStyle = '#f8fafc'; g.lineWidth = 0.05; g.beginPath(); g.arc(x, 0, w * 0.65, -1, 1); g.stroke(); });
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#334155', '#f8fafc')
  },
  {
    name: 'Horned Rhino', cat: R6, c: ['#475569', '#64748b', '#e2e8f0'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'rhino', col: '#64748b', muzzle: 'rhino', hornCol: '#fef3c7',
        eyeStyle: 'fierce', ex: 0.28, ey: 0.58, er: 0.2, eyeCol: '#e2e8f0'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.98, '#64748b', (g, c, w) => {
        // Armoured rhino skin folds & rivets
        perOv(g, c, 0.72, 0, (g, x) => {
          RR(g, x, 0, 0.22, w * 1.98, 0.05, '#475569', '#1e293b', 0.05);
          C(g, x, -w * 0.5, 0.06, '#94a3b8'); C(g, x, w * 0.5, 0.06, '#94a3b8');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#475569', '#e2e8f0')
  },
  {
    name: 'Tusked Boar', cat: R6, c: ['#451a03', '#78350f', '#fef3c7'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'boar', ears: 'wolf', col: '#78350f', earCol: '#451a03', earIn: '#d97706',
        muzzle: 'tusk_jaw', muzCol: '#b45309', eyeStyle: 'fierce', ex: 0.2, ey: 0.5, er: 0.22, eyeCol: '#f97316'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#78350f', (g, c, w) => {
        L(g, [-0.65, 0, 0.04, 0], '#451a03', 0.3);
        perOv(g, c, 0.45, 0, (g, x) => L(g, [x, -w * 0.7, x - 0.15, w * 0.7], '#92400e', 0.06));
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#451a03', '#fef3c7')
  },
  {
    name: 'Honey Badger', cat: R6, c: ['#18181b', '#e2e8f0', '#fbbf24'], fx: 'fireflies',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bear', ears: 'bear', col: '#18181b', earCol: '#18181b', earIn: '#3f3f46',
        markings: 'badger_stripe', muzzle: 'canine', muzCol: '#27272a', noseCol: '#09090b',
        eyeStyle: 'fierce', ex: 0.35, ey: 0.5, er: 0.22, eyeCol: '#fbbf24'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#18181b', (g, c, w) => {
        g.fillStyle = '#f8fafc'; g.fillRect(-0.66, -w * 0.42, 0.7, w * 0.84);
      }, { back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) L(g, [-0.2, sd * w, 0.1, sd * (w + 0.35)], '#cbd5e1', 0.08); } });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#18181b', '#f8fafc')
  },
  {
    name: 'Wolverine Claw', cat: R6, c: ['#451a03', '#d97706', '#f8fafc'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bear', ears: 'bear', col: '#451a03', earCol: '#451a03', earIn: '#d97706',
        markings: 'wolverine_mask', markCol: '#d97706', muzzle: 'bear', muzCol: '#78350f',
        eyeStyle: 'fierce', eyeCol: '#fde047'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#451a03', (g, c, w) => {
        L(g, [-0.66, -w * 0.5, 0.04, -w * 0.5], '#d97706', 0.22);
        L(g, [-0.66, w * 0.5, 0.04, w * 0.5], '#d97706', 0.22);
      }, {
        back(g, c, w) {
          if (c.i % 4 === 2) for (const sd of [-1, 1]) {
            for (let k = -1; k <= 1; k++) L(g, [-0.3 + k * 0.12, sd * w, -0.15 + k * 0.12, sd * (w + 0.55)], '#f8fafc', 0.07);
          }
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#451a03', '#f8fafc')
  },
  {
    name: 'Lynx Ear-Tuft', cat: R6, c: ['#a8a29e', '#57534e', '#84cc16'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'lynx', col: '#d6d3d1', earCol: '#a8a29e', earIn: '#fda4af',
        tuftCol: '#18181b', markings: 'leopard_spots', markCol: '#57534e', muzzle: 'feline',
        muzCol: '#f5f5f4', whiskers: true, eyeStyle: 'cat', eyeCol: '#84cc16'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#d6d3d1', (g, c, w) => {
        perOv(g, c, 0.52, 0, (g, x, j) => C(g, x, (j % 2 ? -0.35 : 0.35) * w, 0.13, '#57534e'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#d6d3d1', '#18181b')
  },
  {
    name: 'Hyena Laugh', cat: R6, c: ['#78716c', '#292524', '#facc15'], fx: 'smoke',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'canine', ears: 'hyena', col: '#a8a29e', earCol: '#78716c',
        markings: 'leopard_spots', markCol: '#292524', muzzle: 'fang_jaw',
        eyeStyle: 'fierce', eyeCol: '#facc15'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#a8a29e', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#292524', 0.25);
        perOv(g, c, 0.5, 0, (g, x, j) => C(g, x, (j % 2 ? -0.45 : 0.45) * w, 0.14, '#292524'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#78716c', '#292524')
  },
  {
    name: 'Jaguar Night', cat: R6, c: ['#d97706', '#1c1917', '#fbbf24'], fx: 'fireflies',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#d97706', earCol: '#1c1917', earIn: '#fde68a',
        markings: 'leopard_spots', markCol: '#1c1917', muzzle: 'feline', muzCol: '#fef3c7',
        whiskers: true, eyeStyle: 'star', eyeCol: '#fbbf24'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#d97706', (g, c, w) => {
        perOv(g, c, 0.58, 0, (g, x, j) => {
          C(g, x, (j % 2 ? -0.4 : 0.4) * w, 0.19, null, '#1c1917', 0.06);
          C(g, x, (j % 2 ? -0.4 : 0.4) * w, 0.06, '#1c1917');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#d97706', '#1c1917')
  },
  {
    name: 'Kodiak Salmon', cat: R6, c: ['#78350f', '#f43f5e', '#38bdf8'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bear', ears: 'bear', col: '#78350f', earCol: '#78350f', earIn: '#fde68a',
        muzzle: 'salmon_jaw', muzCol: '#b45309', eyeStyle: 'happy', eyeCol: '#18181b'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.96, '#78350f', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x) => C(g, x, 0, 0.12, '#38bdf8'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#fb7185', '#78350f')
  },
  {
    name: 'Caracal Ear-Plume', cat: R6, c: ['#b45309', '#f59e0b', '#18181b'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'caracal', col: '#d97706', earCol: '#b45309',
        markings: 'fox_cheeks', markCol: '#fef3c7', muzzle: 'feline', muzCol: '#fef3c7',
        whiskers: true, eyeStyle: 'cat', eyeCol: '#fbbf24'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#d97706', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#b45309', 0.22);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#d97706', '#18181b')
  },
  {
    name: 'Moose Antler', cat: R6, c: ['#451a03', '#78350f', '#d97706'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bovine', ears: 'moose', col: '#78350f', earCol: '#78350f', hornCol: '#fef3c7',
        muzzle: 'bear', muzCol: '#451a03', noseCol: '#18181b', eyeStyle: 'round', ex: 0.36, ey: 0.46, er: 0.22, eyeCol: '#d97706'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.96, '#451a03', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x) => L(g, [x, -w * 0.7, x - 0.15, w * 0.7], '#78350f', 0.09));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#451a03', '#78350f')
  },
  {
    name: 'Bison Stampede', cat: R6, c: ['#451a03', '#92400e', '#fef3c7'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bovine', mane: '#451a03', maneN: 16, maneR: 1.5, horns: 'bull', hornCol: '#fef3c7',
        col: '#78350f', muzzle: 'bear', muzCol: '#292524', eyeStyle: 'fierce', eyeCol: '#f97316'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.98, '#78350f', (g, c, w) => {
        RR(g, -0.32, 0, 0.68, w * 1.4, 0.1, c.i < 5 ? '#451a03' : '#92400e');
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#451a03', '#fef3c7')
  },
  {
    name: 'Kingfisher Dive', cat: R6, c: ['#0284c7', '#f97316', '#38bdf8'], fx: 'bubble',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bird', col: '#0284c7', crestCol: '#38bdf8', muzzle: 'dagger_beak',
        beakCol: '#18181b', eyeStyle: 'round', ex: 0.35, ey: 0.42, er: 0.24, eyeCol: '#f97316'
      });
      for (const sd of [-1, 1]) E(g, 0, sd * 0.56, 0.28, 0.16, 0, '#f97316');
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 10 - c.i * 0.4) * 0.35;
      if (c.i % 4 === 1) for (const sd of [-1, 1]) P(g, [-0.45, sd * 0.65, 0.05, sd * 0.65, -0.45, sd * (1.68 + fl)], '#0284c7', '#38bdf8', 0.04);
      tubeSeg(g, c, 0.84, '#0284c7', (g, c, w) => {
        g.fillStyle = '#f97316'; g.fillRect(-0.66, w * 0.18, 0.7, w * 0.82);
        L(g, [-0.66, 0, 0.04, 0], '#38bdf8', 0.16);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#0284c7', '#f97316')
  },
  {
    name: 'Komodo Venom', cat: R6, c: ['#3f3f46', '#65a30d', '#bef264'], fx: 'spores',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', col: '#52525b', tongue: '#bef264', eyeStyle: 'reptile', eyeCol: '#a3e635' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#3f3f46', (g, c, w) => {
        perOv(g, c, 0.44, 0, (g, x, j) => POLY(g, x, (j % 2 ? -0.35 : 0.35) * w, 6, 0.2, 0, '#52525b', '#a3e635', 0.03));
      }, { back(g, c, w) { if (c.i % 4 === 2) for (const sd of [-1, 1]) P(g, [-0.4, sd * w, -0.1, sd * w, -0.3, sd * (w + 0.45)], '#65a30d', '#18181b', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#3f3f46', '#bef264')
  },
  {
    name: 'Nile Crocodile', cat: R6, c: ['#14532d', '#4d7c0f', '#facc15'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#14532d', eyeStyle: 'reptile', ex: 0.15, ey: 0.48, er: 0.24, eyeCol: '#facc15' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#14532d', (g, c, w) => {
        perOv(g, c, 0.48, 0, (g, x) => {
          RR(g, x, -w * 0.4, 0.3, 0.32, 0.06, '#365314', '#052e16', 0.04);
          RR(g, x, w * 0.4, 0.3, 0.32, 0.06, '#365314', '#052e16', 0.04);
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#14532d', '#4d7c0f')
  },
  {
    name: 'Gila Monster', cat: R6, c: ['#18181b', '#f97316', '#fde047'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', col: '#18181b', tongue: '#f97316', eyeStyle: 'slit', eyeCol: '#fde047' });
      RR(g, -0.25, 0, 0.55, 1.35, 0.2, '#f97316');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#18181b', (g, c, w) => {
        perOv(g, c, 0.55, 0, (g, x, j) => {
          RR(g, x, 0, 0.3, w * 1.9, 0.08, j % 2 ? '#f97316' : '#18181b');
          C(g, x, 0, 0.12, j % 2 ? '#18181b' : '#fde047');
        });
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#f97316', '#18181b')
  },
  {
    name: 'Ocelot Spot', cat: R6, c: ['#ca8a04', '#451a03', '#fef08a'], fx: 'fireflies',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'feline', ears: 'cat', col: '#eab308', earCol: '#18181b', earIn: '#fef08a',
        markings: 'leopard_spots', markCol: '#451a03', muzzle: 'feline', muzCol: '#fef9c3',
        whiskers: true, eyeStyle: 'kawaii', eyeCol: '#ca8a04'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#eab308', (g, c, w) => {
        perOv(g, c, 0.65, 0, (g, x, j) => E(g, x, (j % 2 ? -0.35 : 0.35) * w, 0.24, 0.14, 0, '#78350f', '#18181b', 0.04));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#eab308', '#451a03')
  },
  {
    name: 'Sun Bear', cat: R6, c: ['#18181b', '#fbbf24', '#fef3c7'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, {
        cranium: 'bear', ears: 'bear', col: '#18181b', earCol: '#18181b', earIn: '#fbbf24',
        muzzle: 'bear', muzCol: '#fbbf24', noseCol: '#09090b', eyeStyle: 'happy', eyeCol: '#fef3c7'
      });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#18181b', (g, c, w) => {
        if (c.i === 2 || c.i === 3) E(g, -0.3, 0, 0.25, w * 0.72, 0, '#fbbf24');
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#18181b', '#fbbf24')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_07_08 = (() => {

const R7 = 'Insects Micro';
const R8 = 'Botanical Flora';

const SPECS = [
  // ===================== REALM 7: INSECTS MICRO (25) =====================
  {
    name: 'Orchid Mantis', cat: R7, c: ['#fbcfe8', '#f472b6', '#ffffff'], fx: 'petals',
    head(g, c) {
      beastHead(g, c, { cranium: 'mantis', col: '#fbcfe8', dk: '#be185d', eyeStyle: 'bug', ex: 0.25, ey: 0.62, er: 0.24, eyeCol: '#f472b6' });
      for (const sd of [-1, 1]) {
        L(g, [0.75, sd * 0.25, 1.48, sd * (0.62 + Math.sin(c.t * 6 + sd) * 0.14)], '#f472b6', 0.045);
        E(g, -0.25, sd * 1.15, 0.36, 0.52, sd * 0.2, '#fbcfe8', '#be185d', 0.04);
      }
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.5) * 0.16;
      if (c.i % 2 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (0.98 + fl * sd), 0.34, 0.45, sd * 0.2, '#fbcfe8', '#f472b6', 0.04);
      tubeSeg(g, c, 0.78, '#ffffff', (g, c, w) => C(g, -0.32, 0, 0.18, '#f472b6'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fbcfe8', '#f472b6')
  },
  {
    name: 'Hercules Beetle', cat: R7, c: ['#d97706', '#18181b', '#fef08a'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'beetle', rhinoHorn: true, horns: 'hercules', hornCol: '#18181b', col: '#18181b', eyeStyle: 'bug', ex: 0.25, ey: 0.6, er: 0.22, eyeCol: '#fef08a' });
    },
    seg(g, c) {
      // Split glossy wing elytra shells
      const open = Math.max(0, Math.sin(c.t * 4 - c.i * 0.3)) * 0.26;
      RR(g, -0.3, -0.44 - open, 0.66, 0.74, 0.22, '#d97706', '#18181b', 0.05);
      RR(g, -0.3, 0.44 + open, 0.66, 0.74, 0.22, '#d97706', '#18181b', 0.05);
      C(g, -0.25, -0.45 - open, 0.1, '#18181b');
      C(g, -0.4, 0.45 + open, 0.1, '#18181b');
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#18181b', '#d97706')
  },
  {
    name: 'Atlas Moth', cat: R7, c: ['#9a3412', '#f97316', '#fef3c7'], fx: 'spores',
    head(g, c) {
      for (const sd of [-1, 1]) {
        E(g, 0.62, sd * 0.75, 0.52, 0.22, sd * 0.65, '#f97316', '#7c2d12', 0.04);
      }
      E(g, 0, 0, 0.9, 0.85, 0, '#9a3412', '#431407', 0.06);
      eyePair(g, c, 'bug', { ex: 0.38, ey: 0.42, er: 0.24, col: '#fef3c7' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.35) * 0.36;
      if (c.i % 3 === 1) {
        for (const sd of [-1, 1]) {
          P(g, [-0.5, sd * 0.5, 0.15, sd * 0.5, -0.45, sd * (1.85 + fl), -0.8, sd * (1.1 + fl)], '#f97316', '#7c2d12', 0.05);
          P(g, [-0.45, sd * 0.9, -0.2, sd * 0.9, -0.35, sd * (1.35 + fl)], '#fef3c7', '#9a3412', 0.03);
        }
      }
      tubeSeg(g, c, 0.86, '#9a3412', (g, c, w) => RR(g, -0.32, 0, 0.32, w * 1.8, 0.08, '#fef3c7'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f97316', '#fef3c7')
  },
  {
    name: 'Jewel Scarab', cat: R7, c: ['#059669', '#10b981', '#fbbf24'], fx: 'crystals',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.0, 0, '#059669', '#fbbf24', 0.07);
      POLY(g, 0.2, 0, 6, 0.52, 0, '#10b981');
      eyePair(g, c, 'glow', { ex: 0.45, ey: 0.42, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      const sh = lerpC('#059669', '#38bdf8', 0.5 + 0.5 * Math.sin(c.t * 5 - c.i));
      POLY(g, -0.3, 0, 6, 0.88, 0, sh, '#fbbf24', 0.06);
      L(g, [-0.95, 0, 0.35, 0], '#fbbf24', 0.06);
      sheen(g, -0.3, -0.32, 0.34, 0.14, 0.5);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#059669', '#fbbf24')
  },
  {
    name: 'Blue Morpho', cat: R7, c: ['#1d4ed8', '#38bdf8', '#0f172a'], fx: 'glints',
    head(g, c) {
      for (const sd of [-1, 1]) L(g, [0.55, sd * 0.2, 1.48, sd * (0.58 + Math.sin(c.t * 6 + sd) * 0.1)], '#0f172a', 0.05);
      E(g, 0, 0, 0.88, 0.78, 0, '#0f172a', '#38bdf8', 0.06);
      eyePair(g, c, 'star', { ex: 0.35, ey: 0.38, er: 0.22, col: '#38bdf8' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.35) * 0.4;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.25, sd * (1.28 + fl * 0.3), 0.55, 0.72, sd * 0.2, '#2563eb', '#0f172a', 0.08);
      if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.25, sd * (1.2 + fl * 0.3), 0.34, 0.45, sd * 0.2, '#38bdf8');
      tubeSeg(g, c, 0.76, '#0f172a', (g, c, w) => C(g, -0.3, 0, 0.14, '#38bdf8'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#38bdf8', '#0f172a')
  },
  {
    name: 'Hornet Sting', cat: R7, c: ['#eab308', '#18181b', '#facc15'], fx: 'electric',
    head(g, c) {
      beastHead(g, c, { cranium: 'mantis', col: '#eab308', muzzle: 'fang_jaw', eyeStyle: 'bug', ex: 0.22, ey: 0.56, er: 0.25, eyeCol: '#18181b' });
      L(g, [-0.2, -0.28, 0.25, -0.15], '#18181b', 0.09);
      L(g, [-0.2, 0.28, 0.25, 0.15], '#18181b', 0.09);
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 24 + c.i) * 0.2;
      if (c.i === 2) for (const sd of [-1, 1]) E(g, -0.45, sd * (1.15 + fl), 0.65, 0.26, sd * 0.5, 'rgba(255,255,255,0.68)', '#94a3b8', 0.04);
      tubeSeg(g, c, 0.9, c.i % 2 ? '#18181b' : '#eab308', (g, c, w) => {
        RR(g, -0.32, 0, 0.28, w * 1.95, 0.04, c.i % 2 ? '#eab308' : '#18181b');
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#18181b', '#facc15')
  },
  {
    name: 'Firefly Lantern', cat: R7, c: ['#1e293b', '#475569', '#bef264'], fx: 'fireflies',
    head(g, c) {
      E(g, 0, 0, 0.92, 0.82, 0, '#1e293b', '#475569', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.42, er: 0.25 });
    },
    seg(g, c) {
      const pu = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(c.t * 5 - c.i * 0.7));
      const lit = c.i > (c.n >> 1);
      tubeSeg(g, c, 0.86, lit ? lerpC('#365314', '#bef264', pu) : '#1e293b', (g, c, w) => {
        if (lit) C(g, -0.3, 0, 0.3 * pu, '#fef08a');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#bef264', '#fef08a')
  },
  {
    name: 'Cicada Wing', cat: R7, c: ['#14532d', '#84cc16', '#ef4444'], fx: 'shockwave',
    head(g, c) {
      RR(g, 0, 0, 1.85, 1.72, 0.55, '#14532d', '#052e16', 0.07);
      for (const sd of [-1, 1]) C(g, 0.28, sd * 0.78, 0.3, '#ef4444', '#18181b', 0.05);
      for (let k = -1; k <= 1; k++) C(g, 0.45, k * 0.18, 0.08, '#facc15');
    },
    seg(g, c) {
      const buzz = Math.sin(c.t * 22) * 0.14;
      tubeSeg(g, c, 0.88, '#14532d', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => RR(g, x, 0, 0.24, w * 1.9, 0.04, '#84cc16'));
      }, { back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.45, sd * (w + 0.45 + buzz), 0.7, 0.26, sd * 0.35, 'rgba(255,255,255,0.45)', '#84cc16', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#14532d', '#84cc16')
  },
  {
    name: 'Tarantula Silk', cat: R7, c: ['#1e3a8a', '#1e293b', '#38bdf8'], fx: 'mist',
    head(g, c) {
      E(g, -0.05, 0, 0.98, 0.92, 0, '#1e293b', '#38bdf8', 0.06);
      for (const sd of [-1, 1]) {
        P(g, [0.75, sd * 0.18, 1.38, sd * 0.14, 0.8, sd * 0.42], '#0f172a', '#38bdf8', 0.04);
      }
      // 4 pairs of glossy arachnid eyes!
      eyePair(g, c, 'glow', { ex: 0.46, ey: 0.32, er: 0.2, col: '#38bdf8' });
      eyePair(g, c, 'glow', { ex: 0.22, ey: 0.56, er: 0.13, col: '#38bdf8' });
    },
    seg(g, c) {
      const step = Math.sin(c.t * 10 + c.i * 1.5) * 0.22;
      for (const sd of [-1, 1]) {
        L(g, [-0.25, sd * 0.55, -0.1 + step, sd * 1.25, -0.45 + step * 1.3, sd * 1.58], '#1e3a8a', 0.11);
      }
      E(g, -0.3, 0, 0.52, 0.65, 0, '#1e293b', '#38bdf8', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#1e293b', '#38bdf8')
  },
  {
    name: 'Emperor Scorpion', cat: R7, c: ['#0f172a', '#4c1d95', '#a855f7'], fx: 'plasma_rings',
    head(g, c) {
      E(g, -0.1, 0, 0.95, 0.85, 0, '#0f172a', '#a855f7', 0.06);
      for (const sd of [-1, 1]) {
        const snap = Math.sin(c.t * 6 + sd) * 0.16;
        L(g, [0.4, sd * 0.55, 1.05, sd * 1.1, 1.5, sd * 0.8], '#4c1d95', 0.14);
        P(g, [1.3, sd * 0.85, 1.88, sd * (0.62 - snap), 1.52, sd * 0.68], '#a855f7');
        P(g, [1.3, sd * 0.85, 1.88, sd * (1.08 + snap), 1.52, sd * 0.96], '#a855f7');
      }
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.2, col: '#a855f7' });
    },
    seg(g, c) {
      const step = Math.sin(c.t * 9 + c.i) * 0.18;
      if (c.i < 8) for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.6, -0.4 + step, sd * 1.28], '#4c1d95', 0.09);
      RR(g, -0.32, 0, 0.62, c.i < 8 ? 1.38 : 0.78, 0.16, '#0f172a', '#a855f7', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#4c1d95', '#f59e0b')
  },
  {
    name: 'Stag Beetle', cat: R7, c: ['#7c2d12', '#451a03', '#f59e0b'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, { cranium: 'beetle', horns: 'hercules', hornCol: '#7c2d12', col: '#451a03', eyeStyle: 'bug', ex: 0.2, ey: 0.58, er: 0.22, eyeCol: '#f59e0b' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.64, 1.48, 0.22, '#7c2d12', '#451a03', 0.06);
      L(g, [-0.64, 0, 0, 0], '#451a03', 0.08);
      sheen(g, -0.32, -0.35, 0.24, 0.12, 0.45);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#7c2d12', '#f59e0b')
  },
  {
    name: 'Luna Wing-Trail', cat: R7, c: ['#bbf7d0', '#4ade80', '#fef08a'], fx: 'stars',
    head(g, c) {
      for (const sd of [-1, 1]) E(g, 0.62, sd * 0.68, 0.45, 0.18, sd * 0.6, '#fef08a', '#16a34a', 0.04);
      E(g, 0, 0, 0.85, 0.78, 0, '#f8fafc', '#4ade80', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.36, er: 0.22 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.35) * 0.38;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) {
        P(g, [-0.45, sd * 0.45, 0.1, sd * 0.45, -0.45, sd * (1.78 + fl), -0.95, sd * (1.42 + fl)], '#bbf7d0', '#16a34a', 0.04);
        C(g, -0.35, sd * (1.1 + fl * 0.5), 0.16, '#fef08a', '#16a34a', 0.04);
      }
      tubeSeg(g, c, 0.72, '#f8fafc');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#bbf7d0', '#fef08a')
  },
  {
    name: 'Leafcutter Ant', cat: R7, c: ['#991b1b', '#22c55e', '#f97316'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, { cranium: 'beetle', col: '#991b1b', muzzle: 'fang_jaw', eyeStyle: 'bug', ex: 0.25, ey: 0.56, er: 0.2, eyeCol: '#18181b' });
      // Giant carried green leaf canopy held overhead!
      E(g, 0.6, -0.82, 0.78, 0.42, -0.35 + Math.sin(c.t * 5) * 0.08, '#22c55e', '#14532d', 0.05);
      L(g, [0.1, -0.82, 1.15, -0.82], '#86efac', 0.04);
    },
    seg(g, c) {
      const walk = Math.sin(c.t * 10 + c.i * 1.4) * 0.2;
      for (const sd of [-1, 1]) L(g, [-0.25, sd * 0.45, -0.3 + walk, sd * 1.15], '#7f1d1d', 0.08);
      E(g, -0.3, 0, c.i % 2 ? 0.44 : 0.34, c.i % 2 ? 0.55 : 0.38, 0, '#991b1b', '#450a0a', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#991b1b', '#f97316')
  },
  {
    name: 'Peacock Spider', cat: R7, c: ['#0284c7', '#f43f5e', '#facc15'], fx: 'confetti',
    head(g, c) {
      E(g, 0, 0, 0.9, 0.85, 0, '#0f172a', '#0284c7', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.45, ey: 0.32, er: 0.26 });
      eyePair(g, c, 'glow', { ex: 0.2, ey: 0.6, er: 0.14, col: '#facc15' });
    },
    seg(g, c) {
      const d = Math.sin(c.t * 8 + c.i) * 0.25;
      if (c.i % 2 === 1) {
        E(g, -0.3, 0, 0.55, 0.72, 0, '#0284c7', '#facc15', 0.06);
        C(g, -0.3, -0.25, 0.16, '#f43f5e'); C(g, -0.3, 0.25, 0.16, '#f43f5e');
        for (const sd of [-1, 1]) L(g, [-0.2, sd * 0.65, -0.25, sd * (1.35 + d)], '#facc15', 0.09);
      } else {
        tubeSeg(g, c, 0.58, '#0f172a');
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#0284c7', '#f43f5e')
  },
  {
    name: 'Bombardier Beetle', cat: R7, c: ['#1e3a8a', '#ea580c', '#fde047'], fx: 'smoke',
    head(g, c) {
      E(g, 0, 0, 0.92, 0.86, 0, '#ea580c', '#7c2d12', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.44, er: 0.22, col: '#fde047' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.64, 1.44, 0.22, '#1e3a8a', '#0f172a', 0.06);
      L(g, [-0.64, 0, 0, 0], '#fde047', 0.07);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#fde047')
  },
  {
    name: 'Glasswing Ghost', cat: R7, c: ['#cbd5e1', '#f8fafc', '#94a3b8'], fx: 'crystals',
    head(g, c) {
      E(g, 0, 0, 0.86, 0.78, 0, '#1e293b', '#f8fafc', 0.06);
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.22, col: '#e2e8f0' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.35) * 0.32;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (1.2 + fl * 0.3), 0.55, 0.68, sd * 0.2, 'rgba(248,250,252,0.28)', '#64748b', 0.08);
      tubeSeg(g, c, 0.64, 'rgba(203,213,225,0.55)');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#e2e8f0', '#94a3b8')
  },
  {
    name: 'Goliath Millipede', cat: R7, c: ['#18181b', '#dc2626', '#f97316'], fx: 'leaves',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.72, 0.65, '#18181b', '#dc2626', 0.07);
      for (const sd of [-1, 1]) L(g, [0.7, sd * 0.3, 1.38, sd * (0.62 + Math.sin(c.t * 8 + sd) * 0.12)], '#f97316', 0.07);
      eyePair(g, c, 'bug', { ex: 0.35, ey: 0.5, er: 0.2, col: '#dc2626' });
    },
    seg(g, c) {
      const wv = Math.sin(c.t * 14 - c.i * 0.9) * 0.25;
      for (const sd of [-1, 1]) {
        L(g, [-0.42, sd * 0.78, -0.45 + wv, sd * 1.28], '#f97316', 0.08);
        L(g, [-0.15, sd * 0.78, -0.18 - wv, sd * 1.28], '#dc2626', 0.08);
      }
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => RR(g, -0.32, 0, 0.22, w * 1.98, 0.04, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#18181b', '#dc2626')
  },
  {
    name: 'Bumble Velvet', cat: R7, c: ['#facc15', '#18181b', '#fef9c3'], fx: 'fireflies',
    head(g, c) {
      E(g, 0, 0, 0.96, 0.94, 0, '#18181b', '#facc15', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.42, er: 0.26 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 24 + c.i) * 0.25;
      if (c.i === 2) for (const sd of [-1, 1]) E(g, -0.45, sd * (1.2 + fl), 0.55, 0.3, sd * 0.4, 'rgba(255,255,255,0.72)', '#cbd5e1', 0.04);
      tubeSeg(g, c, 0.96, c.i % 2 ? '#facc15' : '#18181b');
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#18181b', '#facc15')
  },
  {
    name: 'Dragonfly Emerald', cat: R7, c: ['#059669', '#2dd4bf', '#a7f3d0'], fx: 'waves',
    head(g, c) {
      E(g, 0.1, 0, 0.85, 0.88, 0, '#059669', '#022c22', 0.06);
      eyePair(g, c, 'bug', { ex: 0.38, ey: 0.46, er: 0.35, col: '#2dd4bf' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 20 - c.i) * 0.25;
      if (c.i === 2 || c.i === 4) for (const sd of [-1, 1]) E(g, -0.4, sd * (1.42 + fl), 0.28, 0.95, sd * -0.15, 'rgba(167,243,208,0.58)', '#059669', 0.04);
      tubeSeg(g, c, 0.68, '#059669', (g, c, w) => RR(g, -0.32, 0, 0.22, w * 1.9, 0.04, '#2dd4bf'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#059669', '#a7f3d0')
  },
  {
    name: 'Praying Assassin', cat: R7, c: ['#4d7c0f', '#84cc16', '#bef264'], fx: 'lasers',
    head(g, c) {
      beastHead(g, c, { cranium: 'mantis', col: '#84cc16', dk: '#1a2e05', eyeStyle: 'fierce', ex: 0.25, ey: 0.62, er: 0.24, eyeCol: '#bef264' });
      for (const sd of [-1, 1]) L(g, [0.45, sd * 0.55, 1.35, sd * 0.88, 1.05, sd * 0.25], '#4d7c0f', 0.11);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.78, '#4d7c0f', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#bef264', 0.1));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#4d7c0f', '#bef264')
  },
  {
    name: 'Tiger Swallowtail', cat: R7, c: ['#facc15', '#18181b', '#38bdf8'], fx: 'petals',
    head(g, c) {
      E(g, 0, 0, 0.85, 0.78, 0, '#18181b', '#facc15', 0.06);
      eyePair(g, c, 'star', { ex: 0.35, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.35) * 0.36;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) {
        P(g, [-0.5, sd * 0.45, 0.1, sd * 0.45, -0.45, sd * (1.8 + fl), -0.95, sd * (1.35 + fl)], '#facc15', '#18181b', 0.08);
        L(g, [-0.25, sd * 0.55, -0.45, sd * (1.5 + fl)], '#18181b', 0.09);
        C(g, -0.75, sd * (1.35 + fl), 0.12, '#38bdf8');
      }
      tubeSeg(g, c, 0.74, '#18181b', (g, c, w) => L(g, [-0.65, 0, 0.04, 0], '#facc15', 0.12));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#facc15', '#18181b')
  },
  {
    name: 'Stick Camo-Bug', cat: R7, c: ['#78350f', '#65a30d', '#a16207'], fx: 'leaves',
    head(g, c) {
      RR(g, 0.2, 0, 1.85, 0.78, 0.28, '#78350f', '#451a03', 0.06);
      for (const sd of [-1, 1]) L(g, [0.95, sd * 0.2, 1.68, sd * 0.35], '#65a30d', 0.05);
      eyePair(g, c, 'round', { ex: 0.6, ey: 0.3, er: 0.18, col: '#a3e635' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 7 + c.i) * 0.16;
      for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.35, -0.15 + sw, sd * 1.15, -0.45 + sw, sd * 1.48], '#65a30d', 0.07);
      tubeSeg(g, c, 0.52, '#78350f', (g, c, w) => C(g, -0.32, 0, 0.14, '#a16207'));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#78350f', '#65a30d')
  },
  {
    name: 'Weevil Acorn-Nose', cat: R7, c: ['#92400e', '#f59e0b', '#fef3c7'], fx: 'glints',
    head(g, c) {
      E(g, -0.1, 0, 0.88, 0.82, 0, '#92400e', '#451a03', 0.06);
      // Long curved weevil rostrum snout with elbowed antennae!
      RR(g, 0.92, 0, 1.15, 0.22, 0.08, '#78350f', '#451a03', 0.04);
      for (const sd of [-1, 1]) L(g, [1.1, sd * 0.1, 1.25, sd * 0.55, 1.55, sd * 0.72], '#f59e0b', 0.05);
      eyePair(g, c, 'kawaii', { ex: 0.32, ey: 0.4, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#92400e', (g, c, w) => perOv(g, c, 0.5, 0, (g, x) => C(g, x, 0, 0.14, '#f59e0b')));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#92400e', '#fef3c7')
  },
  {
    name: 'Water Strider', cat: R7, c: ['#0369a1', '#38bdf8', '#e0f2fe'], fx: 'waves',
    head(g, c) {
      E(g, 0.15, 0, 0.92, 0.65, 0, '#0369a1', '#e0f2fe', 0.05);
      eyePair(g, c, 'bug', { ex: 0.45, ey: 0.36, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const rp = (c.t * 1.4 + c.i * 0.3) % 1;
      if (c.i % 3 === 1) {
        for (const sd of [-1, 1]) {
          L(g, [-0.3, sd * 0.42, 0.15, sd * 1.35, -0.45, sd * 1.78], '#0369a1', 0.06);
          C(g, -0.45, sd * 1.78, 0.08 + rp * 0.35, null, 'rgba(224,242,254,' + (1 - rp) + ')', 0.04);
        }
      }
      tubeSeg(g, c, 0.62, '#0c4a6e', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#38bdf8', 0.1));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#38bdf8', '#e0f2fe')
  },
  {
    name: 'Velvet Mite', cat: R7, c: ['#dc2626', '#ef4444', '#fca5a5'], fx: 'heart',
    head(g, c) {
      E(g, 0, 0, 0.96, 0.96, 0, '#dc2626', '#7f1d1d', 0.06);
      eyePair(g, c, 'heart', { ex: 0.4, ey: 0.42, er: 0.24, col: '#fca5a5' });
    },
    seg(g, c) {
      const sc = 0.82 + 0.16 * Math.sin(c.t * 6 - c.i);
      E(g, -0.3, 0, 0.56 * sc, 0.72 * sc, 0, '#ef4444', '#7f1d1d', 0.05);
      for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.65, -0.42, sd * 1.15], '#dc2626', 0.08);
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#ef4444', '#fca5a5')
  },

  // ===================== REALM 8: BOTANICAL FLORA (25) =====================
  {
    name: 'Sakura Blossom', cat: R8, c: ['#be185d', '#f9a8d4', '#fdf2f8'], fx: 'petals',
    head(g, c) {
      const rot = Math.sin(c.t * 3) * 0.12;
      for (let k = 0; k < 5; k++) {
        const a = rot + (k * TAU) / 5;
        E(g, Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0.52, 0.42, a, '#fdf2f8', '#be185d', 0.05);
      }
      C(g, 0, 0, 0.45, '#be185d');
      eyePair(g, c, 'kawaii', { ex: 0.22, ey: 0.34, er: 0.22 });
    },
    seg(g, c) {
      if (c.i % 3 === 1) {
        g.save(); g.translate(-0.3, 0); g.rotate(c.t * 1.2 + c.i);
        for (let k = 0; k < 5; k++) { const a = (k * TAU) / 5; E(g, Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0.36, 0.28, a, '#f9a8d4', '#be185d', 0.04); }
        C(g, 0, 0, 0.22, '#fef08a');
        g.restore();
      } else {
        tubeSeg(g, c, 0.65, '#78350f', (g, c, w) => C(g, -0.32, 0, 0.16, '#f9a8d4'));
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f9a8d4', '#be185d')
  },
  {
    name: 'Venus Flytrap', cat: R8, c: ['#15803d', '#dc2626', '#bef264'], fx: 'fireflies',
    head(g, c) {
      const snap = Math.max(0, Math.sin(c.t * 5)) * 0.28;
      // Snapping spiked red/green leaf trap jaws!
      for (const sd of [-1, 1]) {
        g.save(); g.rotate(sd * snap);
        P(g, [-0.65, 0, 0.15, sd * 1.1, 1.35, sd * 0.62, 1.15, 0], '#15803d', '#052e16', 0.06);
        P(g, [-0.35, 0, 0.18, sd * 0.85, 1.05, sd * 0.48, 0.9, 0], '#dc2626');
        for (let k = 0; k < 4; k++) L(g, [0.2 + k * 0.25, sd * 0.85, 0.3 + k * 0.25, sd * 1.22], '#bef264', 0.06);
        g.restore();
      }
      eyePair(g, c, 'fierce', { ex: 0.18, ey: 0.42, er: 0.22, col: '#bef264' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#15803d', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#bef264', 0.12);
      }, { back(g, c, w) { if (c.i % 2 === 1) for (const sd of [-1, 1]) P(g, [-0.4, sd * w, -0.1, sd * w, -0.25, sd * (w + 0.42)], '#dc2626', '#052e16', 0.03); } });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#15803d', '#dc2626')
  },
  {
    name: 'Bonsai Pine', cat: R8, c: ['#166534', '#78350f', '#84cc16'], fx: 'leaves',
    head(g, c) {
      E(g, -0.1, 0, 0.96, 0.92, 0, '#166534', '#052e16', 0.06);
      for (const sd of [-1, 1]) C(g, -0.45, sd * 0.58, 0.42, '#84cc16', '#166534', 0.04);
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.36, er: 0.22, col: '#fef3c7' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) {
        for (const sd of [-1, 1]) E(g, -0.32, sd * 0.92, 0.52, 0.34, 0, '#166534', '#84cc16', 0.05);
      }
      tubeSeg(g, c, 0.72, '#78350f', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#451a03', 0.1));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#166534', '#84cc16')
  },
  {
    name: 'Lotus Ripple', cat: R8, c: ['#ec4899', '#fbcfe8', '#fde047'], fx: 'waves',
    head(g, c) {
      for (let k = -3; k <= 3; k++) {
        g.save(); g.rotate(k * 0.38 + Math.sin(c.t * 4 + k) * 0.05);
        E(g, 0.45, 0, 0.72, 0.3, 0, k % 2 ? '#fbcfe8' : '#ec4899', '#9d174d', 0.04);
        g.restore();
      }
      C(g, 0, 0, 0.55, '#fde047', '#ca8a04', 0.05);
      eyePair(g, c, 'kawaii', { ex: 0.2, ey: 0.32, er: 0.2 });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        C(g, -0.3, 0, 0.85, '#15803d', '#052e16', 0.05);
        P(g, [-0.3, 0, -0.95, -0.35, -0.95, 0.35], '#0284c7');
        C(g, -0.25, 0, 0.32, '#fbcfe8');
      } else {
        tubeSeg(g, c, 0.62, '#16a34a');
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ec4899', '#fbcfe8')
  },
  {
    name: 'Sunflower Bloom', cat: R8, c: ['#facc15', '#78350f', '#4ade80'], fx: 'glints',
    head(g, c) {
      const rot = c.t * 0.9;
      for (let k = 0; k < 12; k++) {
        const a = rot + (k * TAU) / 12;
        E(g, Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0.48, 0.22, a, '#facc15', '#ca8a04', 0.04);
      }
      C(g, 0, 0, 0.72, '#78350f', '#451a03', 0.06);
      eyePair(g, c, 'happy', { ex: 0.22, ey: 0.32, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.8, '#16a34a', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#4ade80', 0.14), {
        back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (w + 0.38), 0.36, 0.2, sd * 0.5, '#4ade80', '#166534', 0.04); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#facc15', '#4ade80')
  },
  {
    name: 'Rose Thorn-Queen', cat: R8, c: ['#9f1239', '#e11d48', '#4ade80'], fx: 'petals',
    head(g, c) {
      C(g, 0, 0, 0.98, '#9f1239', '#4c0519', 0.06);
      for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + c.t; C(g, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.42, '#e11d48', '#881337', 0.04); }
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.38, er: 0.22, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, '#15803d', (g, c, w) => C(g, -0.32, 0, 0.2, '#e11d48'), {
        back(g, c, w) { for (const sd of [-1, 1]) P(g, [-0.45, sd * w, -0.15, sd * w, -0.3, sd * (w + 0.42)], '#881337'); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#e11d48', '#15803d')
  },
  {
    name: 'Prickly Pear Cactus', cat: R8, c: ['#15803d', '#4ade80', '#ec4899'], fx: 'glints',
    head(g, c) {
      E(g, 0, 0, 0.98, 0.92, 0, '#15803d', '#052e16', 0.06);
      // Pink prickly-pear blossom atop cactus pad!
      STAR(g, -0.25, -0.92, 6, 0.42, 0.2, c.t, '#ec4899', '#9d174d', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      E(g, -0.32, 0, 0.56, 0.72, 0, '#4ade80', '#15803d', 0.06);
      for (const sd of [-1, 1]) {
        L(g, [-0.32, sd * 0.7, -0.32, sd * 1.05], '#fef3c7', 0.05);
        L(g, [-0.15, sd * 0.4, -0.05, sd * 0.65], '#fef3c7', 0.04);
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ec4899', '#4ade80')
  },
  {
    name: 'Autumn Maple', cat: R8, c: ['#b91c1c', '#f97316', '#facc15'], fx: 'leaves',
    head(g, c) {
      STAR(g, 0, 0, 7, 1.15, 0.58, Math.sin(c.t * 3) * 0.08, '#f97316', '#7c2d12', 0.06);
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.34, er: 0.2, col: '#7c2d12' });
    },
    seg(g, c) {
      const cols = ['#b91c1c', '#f97316', '#facc15'];
      if (c.i % 2 === 1) STAR(g, -0.3, 0, 5, 0.85, 0.42, c.i + Math.sin(c.t * 4), cols[c.i % 3], '#7c2d12', 0.05);
      else tubeSeg(g, c, 0.64, '#78350f');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#b91c1c', '#facc15')
  },
  {
    name: 'Biolume Mushroom', cat: R8, c: ['#0f766e', '#2dd4bf', '#a5f3fc'], fx: 'spores',
    head(g, c) {
      // Domed mushroom cap with glowing cyan spore gills!
      g.beginPath(); g.arc(0.15, 0, 1.02, -PI / 2, PI / 2); g.closePath();
      g.fillStyle = '#0f766e'; g.fill(); g.strokeStyle = '#a5f3fc'; g.lineWidth = 0.06; g.stroke();
      RR(g, -0.32, 0, 0.65, 0.88, 0.2, '#a5f3fc', '#0f766e', 0.05);
      C(g, 0.52, -0.45, 0.16, '#2dd4bf'); C(g, 0.68, 0.32, 0.18, '#a5f3fc');
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.34, er: 0.2, col: '#a5f3fc' });
    },
    seg(g, c) {
      const pu = 0.78 + 0.22 * Math.sin(c.t * 5 - c.i * 0.6);
      tubeSeg(g, c, 0.84, '#0f766e', (g, c, w) => C(g, -0.3, 0, 0.22 * pu, '#2dd4bf'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#2dd4bf', '#a5f3fc')
  },
  {
    name: 'Pitcher Nectar', cat: R8, c: ['#65a30d', '#dc2626', '#fde047'], fx: 'bubble',
    head(g, c) {
      RR(g, 0.05, 0, 1.75, 1.48, 0.55, '#65a30d', '#365314', 0.06);
      E(g, 0.85, 0, 0.28, 0.58, 0, '#dc2626', '#fde047', 0.05);
      eyePair(g, c, 'spiral', { ex: 0.3, ey: 0.44, er: 0.2, col: '#dc2626' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#65a30d', (g, c, w) => C(g, -0.32, 0, 0.18, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#65a30d', '#fde047')
  },
  {
    name: 'Dandelion Puff', cat: R8, c: ['#f8fafc', '#fef9c3', '#84cc16'], fx: 'snow',
    head(g, c) {
      const pu = 1 + 0.06 * Math.sin(c.t * 4);
      STAR(g, 0, 0, 14, 1.25 * pu, 0.78 * pu, c.t * 0.4, '#f8fafc', '#cbd5e1', 0.04);
      C(g, 0, 0, 0.72, '#fef9c3');
      eyePair(g, c, 'kawaii', { ex: 0.32, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      if (c.i % 2 === 1) STAR(g, -0.3, 0, 10, 0.82, 0.5, c.t + c.i, '#f8fafc', '#cbd5e1', 0.04);
      else tubeSeg(g, c, 0.62, '#84cc16');
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#f8fafc', '#84cc16')
  },
  {
    name: 'Snapdragon Jaw', cat: R8, c: ['#db2777', '#facc15', '#4ade80'], fx: 'petals',
    head(g, c) {
      const ch = Math.max(0, Math.sin(c.t * 6)) * 0.2;
      for (const sd of [-1, 1]) {
        g.save(); g.rotate(sd * ch);
        E(g, 0.2, sd * 0.38, 0.92, 0.46, 0, '#db2777', '#831843', 0.05);
        g.restore();
      }
      C(g, 0.85, 0, 0.25, '#facc15');
      eyePair(g, c, 'happy', { ex: 0.15, ey: 0.45, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, '#4ade80', (g, c, w) => C(g, -0.3, 0, 0.22, '#db2777'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#db2777', '#4ade80')
  },
  {
    name: 'Wisteria Vine', cat: R8, c: ['#6d28d9', '#c4b5fd', '#f5f3ff'], fx: 'petals',
    head(g, c) {
      for (let k = -2; k <= 2; k++) C(g, 0.2 - Math.abs(k) * 0.2, k * 0.35, 0.42, k % 2 ? '#c4b5fd' : '#6d28d9', '#4c1d95', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      for (const sd of [-1, 1]) C(g, -0.32, sd * 0.58, 0.3, c.i % 2 ? '#c4b5fd' : '#f5f3ff', '#6d28d9', 0.04);
      tubeSeg(g, c, 0.7, '#6d28d9');
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#c4b5fd', '#6d28d9')
  },
  {
    name: 'Fern Unfurl', cat: R8, c: ['#166534', '#22c55e', '#bbf7d0'], fx: 'spores',
    head(g, c) {
      // Curled fiddlehead spiral fern!
      C(g, 0, 0, 0.94, '#166534', '#bbf7d0', 0.06);
      g.beginPath();
      for (let k = 0; k < 24; k++) {
        const a = k * 0.42 + c.t * 2, r = (k / 24) * 0.78;
        const px = Math.cos(a) * r, py = Math.sin(a) * r;
        if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.strokeStyle = '#bbf7d0'; g.lineWidth = 0.09; g.stroke();
      eyePair(g, c, 'happy', { ex: 0.35, ey: 0.38, er: 0.2, col: '#bbf7d0' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 4 - c.i * 0.4) * 0.14;
      for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.4, 0.05, sd * 0.4, -0.3, sd * (1.2 + fl)], '#22c55e', '#166534', 0.04);
      tubeSeg(g, c, 0.76, '#166534');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#22c55e', '#bbf7d0')
  },
  {
    name: 'Thistle Violet', cat: R8, c: ['#7e22ce', '#c084fc', '#65a30d'], fx: 'spores',
    head(g, c) {
      STAR(g, 0, 0, 10, 1.12, 0.72, 0, '#65a30d', '#365314', 0.05);
      C(g, 0.1, 0, 0.75, '#7e22ce');
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.36, er: 0.2, col: '#c084fc' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#65a30d', (g, c, w) => C(g, -0.32, 0, 0.22, '#c084fc'), {
        back(g, c, w) { for (const sd of [-1, 1]) P(g, [-0.4, sd * w, -0.15, sd * w, -0.28, sd * (w + 0.42)], '#c084fc'); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#7e22ce', '#c084fc')
  },
  {
    name: 'Pinecone Scale', cat: R8, c: ['#78350f', '#92400e', '#fbbf24'], fx: 'leaves',
    head(g, c) {
      P(g, [-0.8, -0.75, 0.15, -0.88, 1.15, 0, 0.15, 0.88, -0.8, 0.75], '#78350f', '#451a03', 0.07);
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      for (const sd of [-1, 1]) P(g, [-0.6, sd * 0.2, 0.05, sd * 0.2, -0.4, sd * 0.95], '#92400e', '#fbbf24', 0.04);
      tubeSeg(g, c, 0.82, '#78350f');
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#92400e', '#78350f')
  },
  {
    name: 'Acorn Oak', cat: R8, c: ['#92400e', '#d97706', '#65a30d'], fx: 'leaves',
    head(g, c) {
      // Textured acorn cap + warm amber nut face!
      E(g, 0.15, 0, 0.98, 0.88, 0, '#d97706', '#78350f', 0.06);
      P(g, [-0.9, -0.82, -0.1, -0.96, -0.1, 0.96, -0.9, 0.82], '#78350f', '#451a03', 0.06);
      RR(g, -0.95, 0, 0.35, 0.22, 0.08, '#451a03');
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      if (c.i % 2 === 1) E(g, -0.32, 0, 0.45, 0.65, 0, '#d97706', '#78350f', 0.06);
      else tubeSeg(g, c, 0.68, '#65a30d');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#65a30d', '#d97706')
  },
  {
    name: 'Chili Pepper-Hot', cat: R8, c: ['#dc2626', '#f97316', '#22c55e'], fx: 'ember',
    head(g, c) {
      // Green stem cap + fiery glossy red chili head
      E(g, 0.12, 0, 1.05, 0.82, 0, '#dc2626', '#7f1d1d', 0.06);
      RR(g, -0.78, 0, 0.42, 0.95, 0.15, '#22c55e', '#14532d', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, c.i % 3 === 0 ? '#f97316' : '#dc2626', (g, c, w) => sheen(g, -0.32, -w * 0.4, 0.25, 0.14, 0.4));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#facc15')
  },
  {
    name: 'Poppy Scarlet', cat: R8, c: ['#dc2626', '#18181b', '#4ade80'], fx: 'petals',
    head(g, c) {
      for (let k = 0; k < 4; k++) { const a = k * PI / 2 + Math.sin(c.t * 3) * 0.1; E(g, Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.58, 0.52, a, '#dc2626', '#7f1d1d', 0.05); }
      C(g, 0, 0, 0.44, '#18181b');
      eyePair(g, c, 'kawaii', { ex: 0.2, ey: 0.32, er: 0.18 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.72, '#4ade80', (g, c, w) => C(g, -0.3, 0, 0.18, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#dc2626', '#18181b')
  },
  {
    name: 'Clover Lucky-4', cat: R8, c: ['#16a34a', '#4ade80', '#facc15'], fx: 'glints',
    head(g, c) {
      const r = Math.sin(c.t * 3) * 0.12;
      for (let k = 0; k < 4; k++) heartP(g, Math.cos(r + k * PI / 2) * 0.65, Math.sin(r + k * PI / 2) * 0.65, 0.48, r + k * PI / 2 - PI / 2, '#16a34a', '#052e16', 0.05);
      eyePair(g, c, 'star', { ex: 0.25, ey: 0.32, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        for (let k = 0; k < 4; k++) C(g, -0.3 + Math.cos(k * PI / 2) * 0.38, Math.sin(k * PI / 2) * 0.38, 0.32, '#4ade80', '#166534', 0.04);
      } else {
        tubeSeg(g, c, 0.62, '#16a34a');
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#4ade80', '#facc15')
  },
  {
    name: 'Mandrake Root', cat: R8, c: ['#92400e', '#a16207', '#22c55e'], fx: 'sand',
    head(g, c) {
      E(g, 0, 0, 0.94, 0.88, 0, '#92400e', '#451a03', 0.06);
      for (let k = -1; k <= 1; k++) E(g, -0.78, k * 0.35, 0.45, 0.2, k * 0.3, '#22c55e', '#14532d', 0.04);
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.4, er: 0.24, col: '#fde047' });
    },
    seg(g, c) {
      const twist = Math.sin(c.t * 4 + c.i) * 0.16;
      tubeSeg(g, c, 0.82, '#92400e', (g, c, w) => L(g, [-0.65, -w * 0.5 + twist, 0.04, w * 0.5 - twist], '#451a03', 0.1));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#92400e', '#22c55e')
  },
  {
    name: 'Coral Vine', cat: R8, c: ['#f43f5e', '#fda4af', '#4ade80'], fx: 'heart',
    head(g, c) {
      C(g, 0, 0, 0.92, '#f43f5e', '#9f1239', 0.06);
      for (const sd of [-1, 1]) heartP(g, -0.25, sd * 0.88, 0.34, sd * 0.3, '#fda4af');
      eyePair(g, c, 'heart', { ex: 0.35, ey: 0.38, er: 0.22, col: '#fda4af' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.78, '#4ade80', (g, c, w) => { if (c.i % 2 === 1) heartP(g, -0.32, 0, 0.34, -PI / 2, '#f43f5e'); });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f43f5e', '#4ade80')
  },
  {
    name: 'Aloe Gel-Crown', cat: R8, c: ['#059669', '#6ee7b7', '#ecfdf5'], fx: 'bubble',
    head(g, c) {
      for (let k = -2; k <= 2; k++) P(g, [-0.45, k * 0.25, 1.35 - Math.abs(k) * 0.2, k * 0.35, -0.45, k * 0.25 + 0.18], '#059669', '#ecfdf5', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.3, ey: 0.36, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#059669', (g, c, w) => C(g, -0.32, 0, 0.16, '#ecfdf5'), {
        back(g, c, w) { for (const sd of [-1, 1]) P(g, [-0.45, sd * w, -0.15, sd * w, -0.3, sd * (w + 0.35)], '#6ee7b7'); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#059669', '#6ee7b7')
  },
  {
    name: 'Weeping Willow', cat: R8, c: ['#3f6212', '#84cc16', '#bef264'], fx: 'fireflies',
    head(g, c) {
      E(g, 0, 0, 0.94, 0.88, 0, '#3f6212', '#1a2e05', 0.06);
      for (let k = -3; k <= 3; k++) L(g, [-0.3, k * 0.24, -1.25, k * 0.28 + Math.sin(c.t * 4 + k) * 0.12], '#84cc16', 0.09);
      eyePair(g, c, 'happy', { ex: 0.35, ey: 0.38, er: 0.2, col: '#bef264' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 3 - c.i * 0.4) * 0.18;
      tubeSeg(g, c, 0.82, '#3f6212', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#84cc16', 0.12), {
        back(g, c, w) { for (const sd of [-1, 1]) L(g, [-0.3, sd * w, -0.65, sd * (w + 0.55 + sw)], '#bef264', 0.07); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#84cc16', '#bef264')
  },
  {
    name: 'Nightshade Glow', cat: R8, c: ['#312e81', '#7c3aed', '#f472b6'], fx: 'mist',
    head(g, c) {
      STAR(g, 0, 0, 5, 1.15, 0.62, c.t * 0.8, '#7c3aed', '#f472b6', 0.05);
      C(g, 0, 0, 0.55, '#312e81');
      eyePair(g, c, 'glow', { ex: 0.28, ey: 0.34, er: 0.22, col: '#f472b6' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, '#312e81', (g, c, w) => C(g, -0.32, 0, 0.2, '#f472b6'));
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#7c3aed', '#f472b6')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_09_10 = (() => {

const R9 = 'Arcade & Games';
const R10 = 'Culinary Treats';

const SPECS = [
  // ===================== REALM 9: ARCADE & GAMES (25) =====================
  {
    name: 'Pinball Bumper', cat: R9, c: ['#ef4444', '#38bdf8', '#facc15'], fx: 'confetti',
    head(g, c) {
      const pu = 1 + 0.14 * Math.max(0, Math.sin(c.t * 9));
      C(g, 0, 0, 1.05 * pu, '#ef4444', '#facc15', 0.09);
      STAR(g, 0, 0, 6, 0.72 * pu, 0.38 * pu, c.t * 2, '#facc15', '#ffffff', 0.04);
      // Chrome pinball flippers below
      for (const sd of [-1, 1]) L(g, [0.45, sd * 0.78, 1.35, sd * (0.28 + Math.sin(c.t * 8 + sd) * 0.2)], '#38bdf8', 0.2);
      eyePair(g, c, 'star', { ex: 0.25, ey: 0.36, er: 0.22, col: '#38bdf8' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) {
        C(g, -0.3, 0, 0.74, '#ef4444', '#facc15', 0.08);
        C(g, -0.3, 0, 0.38, '#ffffff');
      } else {
        // Glossy chrome steel pinball rolling behind bumper!
        C(g, -0.3, 0, 0.56, '#94a3b8', '#334155', 0.05);
        sheen(g, -0.18, -0.22, 0.2, 0.12, 0.85);
      }
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#ef4444', '#facc15')
  },
  {
    name: 'Pac-Chomper Neon', cat: R9, c: ['#facc15', '#2563eb', '#f43f5e'], fx: 'neon_dots',
    head(g, c) {
      const bite = Math.abs(Math.sin(c.t * 9)) * 0.65;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 1.08, bite, TAU - bite); g.closePath();
      g.fillStyle = '#facc15'; g.fill(); g.strokeStyle = '#ca8a04'; g.lineWidth = 0.06; g.stroke();
      C(g, 0.1, -0.52, 0.18, '#09090b');
    },
    seg(g, c) {
      // Alternating neon glowing pellets and colorful arcade ghosts!
      if (c.i % 3 === 0) {
        const gCol = ['#f43f5e', '#38bdf8', '#fb923c', '#f472b6'][Math.floor(c.i / 3) % 4];
        const fl = Math.sin(c.t * 8 + c.i) * 0.14;
        g.beginPath(); g.arc(-0.22, 0, 0.62, -PI / 2, PI / 2);
        g.lineTo(-0.78, 0.62); g.lineTo(-0.62, 0.3 + fl); g.lineTo(-0.78, 0); g.lineTo(-0.62, -0.3 - fl); g.lineTo(-0.78, -0.62); g.closePath();
        g.fillStyle = gCol; g.fill();
        C(g, 0, -0.24, 0.16, '#fff'); C(g, 0, 0.24, 0.16, '#fff');
        C(g, 0.05, -0.24, 0.08, '#1d4ed8'); C(g, 0.05, 0.24, 0.08, '#1d4ed8');
      } else {
        C(g, -0.3, 0, 0.28 + 0.06 * Math.sin(c.t * 8 + c.i), '#fef08a', '#facc15', 0.04);
      }
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#2563eb', '#facc15')
  },
  {
    name: 'Tetris Poly-Block', cat: R9, c: ['#06b6d4', '#a855f7', '#f97316'], fx: 'confetti',
    head(g, c) {
      // Classic T-tetromino crown head!
      const cols = ['#a855f7', '#06b6d4', '#facc15', '#22c55e'];
      RR(g, -0.25, -0.62, 0.6, 0.6, 0.08, cols[0], '#fff', 0.05);
      RR(g, -0.25, 0, 0.6, 0.6, 0.08, cols[0], '#fff', 0.05);
      RR(g, -0.25, 0.62, 0.6, 0.6, 0.08, cols[0], '#fff', 0.05);
      RR(g, 0.36, 0, 0.6, 0.6, 0.08, cols[1], '#fff', 0.05);
      eyePair(g, c, 'robot', { ex: 0.34, ey: 0.42, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#06b6d4', '#a855f7', '#f97316', '#22c55e', '#ef4444', '#facc15'];
      const col = cols[(c.i + Math.floor(c.t * 2)) % cols.length];
      RR(g, -0.3, -0.45, 0.54, 0.54, 0.08, col, '#0f172a', 0.05);
      RR(g, -0.3, 0.45, 0.54, 0.54, 0.08, cols[(c.i + 2) % cols.length], '#0f172a', 0.05);
      RR(g, -0.3, 0, 0.54, 0.54, 0.08, col, '#fff', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#06b6d4', '#f97316')
  },
  {
    name: 'Chess Knight-Ivory', cat: R9, c: ['#f8fafc', '#18181b', '#fbbf24'], fx: 'glints',
    head(g, c) {
      // Sculpted ivory knight profile with golden mane notches
      P(g, [-0.85, -0.65, -0.2, -0.92, 0.55, -0.68, 1.35, -0.18, 1.15, 0.28, 0.45, 0.15, 0.25, 0.65, -0.85, 0.65], '#f8fafc', '#18181b', 0.07);
      for (let k = -1; k <= 1; k++) P(g, [-0.55, -0.78 + k * 0.18, -0.95, -0.88 + k * 0.22, -0.55, -0.55 + k * 0.18], '#fbbf24');
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.34, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, c.i % 2 ? '#f8fafc' : '#18181b', (g, c, w) => {
        RR(g, -0.32, -w * 0.5, 0.64, w, 0, c.i % 2 ? '#18181b' : '#f8fafc');
        if (c.i % 3 === 1) STAR(g, -0.32, 0, 4, 0.28, 0.12, 0, '#fbbf24');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#18181b')
  },
  {
    name: 'Domino Ivory-Pip', cat: R9, c: ['#f8fafc', '#09090b', '#e2e8f0'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.85, 1.5, 0.22, '#f8fafc', '#09090b', 0.08);
      L(g, [0, -0.7, 0, 0.7], '#09090b', 0.07);
      C(g, -0.45, -0.36, 0.14, '#09090b'); C(g, -0.45, 0.36, 0.14, '#09090b');
      eyePair(g, c, 'round', { ex: 0.45, ey: 0.36, er: 0.22, col: '#18181b' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        RR(g, -0.32, 0, 0.62, 1.38, 0.14, '#f8fafc', '#09090b', 0.06);
        L(g, [-0.62, 0, 0, 0], '#09090b', 0.05);
        const pips = ((c.i >> 1) % 5) + 1;
        for (let k = 0; k < pips; k++) C(g, -0.48 + (k % 2) * 0.3, -0.38 + Math.floor(k / 2) * 0.28, 0.09, '#09090b');
      } else {
        tubeSeg(g, c, 0.5, '#09090b');
      }
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#f8fafc', '#09090b')
  },
  {
    name: 'Mahjong Dragon', cat: R9, c: ['#fef3c7', '#16a34a', '#dc2626'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.22, '#fef3c7', '#16a34a', 0.08);
      L(g, [0.3, -0.4, 0.3, 0.4], '#dc2626', 0.12);
      RR(g, 0.3, 0, 0.5, 0.58, 0.08, null, '#16a34a', 0.07);
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.46, er: 0.2, col: '#16a34a' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.42, 0.14, '#fef3c7', '#16a34a', 0.06);
      if (c.i % 2) C(g, -0.32, 0, 0.34, '#16a34a', '#dc2626', 0.06);
      else STAR(g, -0.32, 0, 4, 0.32, 0.14, 0, '#dc2626');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#dc2626', '#16a34a')
  },
  {
    name: 'Roulette Wheel', cat: R9, c: ['#dc2626', '#18181b', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 1.06, '#78350f', '#fbbf24', 0.08);
      g.save(); g.rotate(c.t * 2.5);
      for (let k = 0; k < 12; k++) {
        const a = (k * TAU) / 12;
        L(g, [Math.cos(a) * 0.45, Math.sin(a) * 0.45, Math.cos(a) * 0.94, Math.sin(a) * 0.94], k % 2 ? '#dc2626' : '#18181b', 0.24);
      }
      STAR(g, 0, 0, 4, 0.55, 0.14, 0, '#fbbf24');
      g.restore();
      eyePair(g, c, 'star', { ex: 0.28, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        // Stacked casino chips + spinning roulette ball!
        C(g, -0.3, 0, 0.72, c.i % 4 === 1 ? '#dc2626' : '#18181b', '#fbbf24', 0.08);
        C(g, -0.3, 0, 0.45, null, '#ffffff', 0.06);
        C(g, -0.3 + Math.cos(c.t * 5 + c.i) * 0.55, Math.sin(c.t * 5 + c.i) * 0.55, 0.13, '#ffffff');
      } else {
        tubeSeg(g, c, 0.62, '#fbbf24');
      }
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fbbf24')
  },
  {
    name: 'Slot Jackpot-777', cat: R9, c: ['#eab308', '#ef4444', '#ffffff'], fx: 'gold_coins',
    head(g, c) {
      RR(g, 0, 0, 1.75, 1.65, 0.26, '#eab308', '#78350f', 0.08);
      for (let k = -1; k <= 1; k++) {
        RR(g, 0.05, k * 0.46, 1.15, 0.38, 0.06, '#ffffff', '#18181b', 0.04);
        L(g, [-0.35, k * 0.46 - 0.1, 0.45, k * 0.46 - 0.1, -0.15, k * 0.46 + 0.12], '#ef4444', 0.08);
      }
      // Lever arm on top!
      L(g, [-0.15, -0.82, -0.35, -1.28], '#cbd5e1', 0.1);
      C(g, -0.35, -1.28, 0.2, '#ef4444');
    },
    seg(g, c) {
      const sp = (c.t * 3 + c.i) % 3;
      RR(g, -0.32, 0, 0.6, 1.38, 0.12, '#ffffff', '#eab308', 0.07);
      if (sp < 1) STAR(g, -0.32, 0, 5, 0.4, 0.18, c.t, '#eab308');
      else if (sp < 2) heartP(g, -0.32, 0, 0.4, -PI / 2, '#ef4444');
      else C(g, -0.32, 0, 0.32, '#22c55e');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#eab308', '#ef4444')
  },
  {
    name: 'Retro Cartridge', cat: R9, c: ['#94a3b8', '#475569', '#ef4444'], fx: 'music',
    head(g, c) {
      RR(g, 0, 0, 1.78, 1.62, 0.14, '#94a3b8', '#334155', 0.07);
      RR(g, -0.1, 0, 1.15, 1.05, 0.08, '#ef4444', '#18181b', 0.05);
      C(g, -0.65, -0.55, 0.12 + 0.04 * Math.sin(c.t * 8), '#4ade80');
      eyePair(g, c, 'robot', { ex: 0.2, ey: 0.38, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const glow = Math.sin(c.t * 6 - c.i * 0.7) > 0;
      RR(g, -0.32, 0, 0.62, 1.44, 0.1, '#475569', '#1e293b', 0.05);
      for (let k = -2; k <= 2; k++) RR(g, -0.32, k * 0.22, 0.4, 0.1, 0.02, glow ? '#fef08a' : '#fbbf24');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#94a3b8', '#fbbf24')
  },
  {
    name: 'Rubik Cube-Spin', cat: R9, c: ['#ef4444', '#22c55e', '#2563eb'], fx: 'confetti',
    head(g, c) {
      const cols = ['#ef4444', '#22c55e', '#2563eb', '#facc15', '#f97316', '#ffffff'];
      RR(g, 0, 0, 1.66, 1.66, 0.14, '#09090b', '#09090b', 0.06);
      for (let r = -1; r <= 1; r++) for (let cl = -1; cl <= 1; cl++) {
        RR(g, r * 0.48, cl * 0.48, 0.4, 0.4, 0.05, cols[(r + 1 + (cl + 1) * 3 + Math.floor(c.t * 2)) % 6]);
      }
      eyePair(g, c, 'kawaii', { ex: 0.32, ey: 0.42, er: 0.2 });
    },
    seg(g, c) {
      const cols = ['#ef4444', '#22c55e', '#2563eb', '#facc15', '#f97316', '#ffffff'];
      const sh = Math.floor(c.t * 3 + c.i);
      RR(g, -0.32, 0, 0.62, 1.46, 0.1, '#09090b');
      for (let k = -1; k <= 1; k++) RR(g, -0.32, k * 0.44, 0.48, 0.38, 0.05, cols[(c.i + k + 3 + sh) % 6]);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#ef4444', '#22c55e')
  },
  {
    name: 'Bumper Car-Neon', cat: R9, c: ['#ec4899', '#22d3ee', '#facc15'], fx: 'electric',
    head(g, c) {
      RR(g, 0, 0, 1.85, 1.56, 0.62, '#ec4899', '#09090b', 0.1);
      RR(g, 0.05, 0, 1.25, 1.05, 0.4, '#22d3ee');
      // Sparking trolley pole behind seat
      L(g, [-0.55, 0, -1.25, Math.sin(c.t * 18) * 0.25], '#facc15', 0.08);
      STAR(g, -1.25, Math.sin(c.t * 18) * 0.25, 4, 0.32, 0.1, c.t * 9, '#facc15');
      eyePair(g, c, 'sunglass', { ex: 0.42, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#ec4899', '#22d3ee', '#facc15'];
      RR(g, -0.32, 0, 0.64, 1.46, 0.32, '#09090b', cols[c.i % 3], 0.09);
      C(g, -0.32, 0, 0.24, cols[(c.i + 1) % 3]);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#ec4899', '#facc15')
  },
  {
    name: 'Crane Claw-Machine', cat: R9, c: ['#f472b6', '#38bdf8', '#fde047'], fx: 'sparkle',
    head(g, c) {
      const open = 0.25 + 0.18 * Math.sin(c.t * 5);
      // Giant articulated mechanical prize-grabber claw in front!
      for (const sd of [-1, 1]) {
        L(g, [0.5, sd * 0.25, 1.25, sd * (0.88 * open + 0.45), 1.75, sd * 0.22], '#94a3b8', 0.14);
      }
      RR(g, -0.1, 0, 1.45, 1.45, 0.28, '#f472b6', '#38bdf8', 0.07);
      eyePair(g, c, 'kawaii', { ex: 0.25, ey: 0.4, er: 0.24 });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        // Prize plushie capsule!
        C(g, -0.32, 0, 0.68, 'rgba(255,255,255,0.45)', '#38bdf8', 0.06);
        P(g, [-0.95, 0, -0.32, -0.68, -0.32, 0.68], c.i % 4 === 1 ? '#f472b6' : '#fde047');
      } else {
        tubeSeg(g, c, 0.48, '#94a3b8');
      }
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#38bdf8', '#f472b6')
  },
  {
    name: 'Foosball Striker', cat: R9, c: ['#16a34a', '#ef4444', '#ffffff'], fx: 'shockwave',
    head(g, c) {
      C(g, 0, 0, 0.98, '#ef4444', '#ffffff', 0.08);
      RR(g, 0, 0, 0.35, 1.85, 0.08, '#94a3b8');
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.4, er: 0.22, col: '#16a34a' });
    },
    seg(g, c) {
      const kick = Math.sin(c.t * 8 + c.i) * 0.28;
      L(g, [-0.32, -1.25, -0.32, 1.25], '#cbd5e1', 0.1);
      RR(g, -0.32 + kick, 0, 0.62, 0.85, 0.18, c.i % 2 ? '#ef4444' : '#2563eb', '#fff', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#16a34a', '#ffffff')
  },
  {
    name: 'Air Hockey Puck', cat: R9, c: ['#0f172a', '#22d3ee', '#f43f5e'], fx: 'lasers',
    head(g, c) {
      // Glowing arcade striker mallet
      C(g, 0, 0, 1.04, '#f43f5e', '#22d3ee', 0.08);
      C(g, 0, 0, 0.44, '#0f172a', '#ffffff', 0.05);
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.42, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#0f172a', c.i % 2 ? '#22d3ee' : '#f43f5e', 0.09);
      C(g, -0.32, 0, 0.24, c.i % 2 ? '#22d3ee' : '#f43f5e');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#22d3ee', '#f43f5e')
  },
  {
    name: 'Pixel Invader', cat: R9, c: ['#4ade80', '#18181b', '#a855f7'], fx: 'binary',
    head(g, c) {
      const arms = Math.sin(c.t * 7) * 0.35;
      RR(g, 0, 0, 1.38, 1.56, 0.05, '#4ade80', '#18181b', 0.06);
      for (const sd of [-1, 1]) {
        RR(g, -0.1, sd * 1.02, 0.36, 0.36, 0.04, '#4ade80');
        RR(g, 0.35 + arms, sd * 0.95, 0.34, 0.34, 0.04, '#a855f7');
      }
      eyePair(g, c, 'robot', { ex: 0.28, ey: 0.42, er: 0.22, col: '#a855f7' });
    },
    seg(g, c) {
      const step = Math.sin(c.t * 8 + c.i) * 0.18;
      RR(g, -0.32, step, 0.56, 1.15, 0.04, c.i % 2 ? '#4ade80' : '#a855f7', '#18181b', 0.05);
      RR(g, -0.32, -step * 1.5, 0.25, 0.25, 0.02, '#18181b');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#4ade80', '#a855f7')
  },
  {
    name: 'Backgammon Wedge', cat: R9, c: ['#78350f', '#fef3c7', '#dc2626'], fx: 'glints',
    head(g, c) {
      P(g, [-0.9, -0.95, 1.35, 0, -0.9, 0.95], '#78350f', '#fef3c7', 0.07);
      eyePair(g, c, 'round', { ex: 0.05, ey: 0.4, er: 0.22, col: '#dc2626' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#78350f', (g, c, w) => {
        for (const sd of [-1, 1]) P(g, [-0.55, sd * w, -0.1, sd * w, -0.32, 0], sd < 0 ? '#dc2626' : '#fef3c7');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fef3c7')
  },
  {
    name: 'VR Headset-Glow', cat: R9, c: ['#1e1b4b', '#38bdf8', '#e879f9'], fx: 'neon_dots',
    head(g, c) {
      RR(g, 0.1, 0, 1.72, 1.62, 0.36, '#1e1b4b', '#38bdf8', 0.07);
      // Glowing curved neon visor visor bar!
      RR(g, 0.55, 0, 0.54, 1.48, 0.2, '#09090b', '#e879f9', 0.05);
      const sw = Math.sin(c.t * 6) * 0.5;
      L(g, [0.55, -0.58, 0.55, 0.58], '#38bdf8', 0.12);
      C(g, 0.55, sw, 0.16, '#fff');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1e1b4b', (g, c, w) => {
        L(g, [-0.66, -w * 0.45, 0.04, -w * 0.45], '#38bdf8', 0.08);
        L(g, [-0.66, w * 0.45, 0.04, w * 0.45], '#e879f9', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#38bdf8', '#e879f9')
  },
  {
    name: 'Tarot Arcana', cat: R9, c: ['#312e81', '#fbbf24', '#c084fc'], fx: 'runes',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.88, 0.18, '#312e81', '#fbbf24', 0.08);
      STAR(g, 0, 0, 8, 0.72, 0.3, c.t * 0.8, '#fbbf24');
      eyePair(g, c, 'glow', { ex: 0.25, ey: 0.4, er: 0.22, col: '#c084fc' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.46, 0.1, '#312e81', '#fbbf24', 0.06);
      if (c.i % 2) STAR(g, -0.32, 0, 4, 0.36, 0.14, 0, '#fbbf24');
      else C(g, -0.32, 0, 0.28, '#c084fc');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#312e81', '#fbbf24')
  },
  {
    name: 'Bingo Cage', cat: R9, c: ['#e2e8f0', '#ef4444', '#3b82f6'], fx: 'confetti',
    head(g, c) {
      C(g, 0, 0, 1.02, 'rgba(226,232,240,0.35)', '#94a3b8', 0.08);
      g.save(); g.rotate(c.t * 3);
      for (let k = 0; k < 4; k++) { const a = k * PI / 2; C(g, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.26, k % 2 ? '#ef4444' : '#3b82f6', '#fff', 0.04); }
      g.restore();
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.36, er: 0.2, col: '#18181b' });
    },
    seg(g, c) {
      const cols = ['#ef4444', '#3b82f6', '#22c55e', '#facc15', '#ec4899'];
      C(g, -0.32, 0, 0.62, cols[c.i % cols.length], '#ffffff', 0.06);
      C(g, -0.32, 0, 0.28, '#ffffff');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ef4444', '#3b82f6')
  },
  {
    name: 'Joystick Pro', cat: R9, c: ['#18181b', '#ef4444', '#facc15'], fx: 'neon_dots',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.65, 0.22, '#18181b', '#facc15', 0.07);
      const tilt = Math.sin(c.t * 6) * 0.28;
      L(g, [0, 0, 0.2, tilt], '#cbd5e1', 0.14);
      C(g, 0.2, tilt, 0.46, '#ef4444', '#fff', 0.05);
      eyePair(g, c, 'robot', { ex: 0.45, ey: 0.48, er: 0.18, col: '#facc15' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.4, 0.12, '#18181b', '#475569', 0.06);
      C(g, -0.32, -0.36, 0.22, c.i % 2 ? '#ef4444' : '#22c55e');
      C(g, -0.32, 0.36, 0.22, c.i % 2 ? '#3b82f6' : '#facc15');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#18181b', '#ef4444')
  },
  {
    name: 'Pinwheel Spin', cat: R9, c: ['#f43f5e', '#facc15', '#38bdf8'], fx: 'confetti',
    head(g, c) {
      const cols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80'];
      g.save(); g.rotate(c.t * 5);
      for (let k = 0; k < 4; k++) {
        g.rotate(PI / 2);
        P(g, [0, 0, 0.95, 0.1, 0.72, 0.85, 0.15, 0.45], cols[k], '#18181b', 0.04);
      }
      g.restore();
      C(g, 0, 0, 0.32, '#ffffff', '#18181b', 0.05);
    },
    seg(g, c) {
      const cols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80'];
      if (c.i % 2 === 1) {
        g.save(); g.translate(-0.3, 0); g.rotate(c.t * 4 * (c.i % 4 === 1 ? 1 : -1));
        for (let k = 0; k < 4; k++) { g.rotate(PI / 2); P(g, [0, 0, 0.68, 0.05, 0.5, 0.55], cols[(k + c.i) % 4]); }
        g.restore();
      } else {
        tubeSeg(g, c, 0.48, '#e2e8f0');
      }
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f43f5e', '#38bdf8')
  },
  {
    name: 'Laser Tag-Vest', cat: R9, c: ['#0f172a', '#3b82f6', '#ef4444'], fx: 'lasers',
    head(g, c) {
      RR(g, 0, 0, 1.75, 1.62, 0.32, '#0f172a', '#3b82f6', 0.07);
      C(g, 0.25, 0, 0.48, '#ef4444', '#fff', 0.05);
      eyePair(g, c, 'robot', { ex: 0.48, ey: 0.44, er: 0.2, col: '#3b82f6' });
    },
    seg(g, c) {
      const pu = Math.sin(c.t * 8 + c.i) > 0 ? '#3b82f6' : '#ef4444';
      tubeSeg(g, c, 0.88, '#0f172a', (g, c, w) => {
        L(g, [-0.55, -w * 0.6, 0, 0, -0.55, w * 0.6], pu, 0.12);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#3b82f6', '#ef4444')
  },
  {
    name: '8-Bit Dungeon', cat: R9, c: ['#475569', '#dc2626', '#facc15'], fx: 'ember',
    head(g, c) {
      RR(g, 0, 0, 1.68, 1.68, 0.08, '#475569', '#1e293b', 0.08);
      for (const sd of [-1, 1]) P(g, [-0.4, sd * 0.72, -1.1, sd * 1.15, -0.1, sd * 0.88], '#facc15');
      eyePair(g, c, 'robot', { ex: 0.35, ey: 0.4, er: 0.22, col: '#dc2626' });
    },
    seg(g, c) {
      // Dungeon stone brick wall + flickering wall torch!
      RR(g, -0.32, 0, 0.64, 1.46, 0.04, '#475569', '#1e293b', 0.07);
      if (c.i % 3 === 1) {
        const fl = 0.8 + 0.3 * Math.sin(c.t * 14 + c.i);
        C(g, -0.32, 0, 0.28 * fl, '#f97316'); C(g, -0.32, 0, 0.14 * fl, '#facc15');
      }
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#facc15')
  },
  {
    name: 'Monopoly Tophat', cat: R9, c: ['#18181b', '#22c55e', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      RR(g, 0, 0, 1.55, 1.5, 0.22, '#18181b', '#fbbf24', 0.07);
      RR(g, -0.32, 0, 0.34, 1.98, 0.1, '#18181b', '#fbbf24', 0.05);
      RR(g, -0.1, 0, 0.22, 1.48, 0.04, '#dc2626');
      eyePair(g, c, 'happy', { ex: 0.42, ey: 0.38, er: 0.2, col: '#fbbf24' });
      // White handlebar mustache!
      for (const sd of [-1, 1]) E(g, 0.82, sd * 0.32, 0.22, 0.38, sd * 0.4, '#f8fafc', '#18181b', 0.04);
    },
    seg(g, c) {
      // Crisp green cash bills & golden dice!
      if (c.i % 2 === 1) {
        RR(g, -0.32, 0, 0.64, 1.46, 0.08, '#22c55e', '#14532d', 0.05);
        C(g, -0.32, 0, 0.28, '#bbf7d0', '#15803d', 0.04);
      } else {
        C(g, -0.32, 0, 0.46, '#fbbf24', '#78350f', 0.05);
      }
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#22c55e', '#fbbf24')
  },
  {
    name: 'Dice Poly-D20', cat: R9, c: ['#7c3aed', '#e879f9', '#fef08a'], fx: 'runes',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.06, c.t * 0.4, '#7c3aed', '#fef08a', 0.07);
      POLY(g, 0, 0, 3, 0.72, c.t * 0.4, '#a855f7', '#e879f9', 0.05);
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.38, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 6, 0.78, c.t * 0.6 + c.i, c.i % 2 ? '#7c3aed' : '#4c1d95', '#e879f9', 0.06);
      POLY(g, -0.32, 0, 3, 0.46, c.t * 0.6 + c.i, null, '#fef08a', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#7c3aed', '#fef08a')
  },

  // ===================== REALM 10: CULINARY TREATS (25) =====================
  {
    name: 'Ramen Noodle-Bowl', cat: R10, c: ['#f8fafc', '#f59e0b', '#ef4444'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 1.04, '#f8fafc', '#ef4444', 0.08);
      C(g, 0, 0, 0.84, '#f59e0b');
      // Soft-boiled egg, naruto fishcake swirl & chopsticks!
      E(g, -0.22, -0.4, 0.32, 0.24, 0.4, '#fff'); C(g, -0.22, -0.4, 0.14, '#f97316');
      C(g, -0.2, 0.42, 0.22, '#fff', '#f43f5e', 0.04);
      L(g, [-0.95, -0.75, 0.95, -1.05], '#78350f', 0.09);
      L(g, [-0.95, -0.5, 0.95, -0.8], '#92400e', 0.09);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.35, er: 0.2 });
    },
    seg(g, c) {
      const wv = Math.sin(c.t * 6 + c.i) * 0.16;
      tubeSeg(g, c, 0.86, '#fde68a', (g, c, w) => {
        L(g, [-0.66, -w * 0.4, -0.3, -w * 0.1 + wv, 0.04, -w * 0.4], '#f59e0b', 0.1);
        L(g, [-0.66, w * 0.4, -0.3, w * 0.1 - wv, 0.04, w * 0.4], '#f59e0b', 0.1);
        if (c.i % 3 === 1) C(g, -0.32, 0, 0.22, '#22c55e');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fde68a', '#f59e0b')
  },
  {
    name: 'Taco Fiesta', cat: R10, c: ['#facc15', '#ef4444', '#22c55e'], fx: 'confetti',
    head(g, c) {
      E(g, 0, 0, 1.05, 0.88, 0, '#facc15', '#b45309', 0.07);
      // Lettuce ruffles & salsa tomatoes peeking along rim!
      for (let k = -2; k <= 2; k++) C(g, 0.45 - Math.abs(k) * 0.1, k * 0.35, 0.22, k % 2 ? '#22c55e' : '#ef4444');
      eyePair(g, c, 'happy', { ex: 0.3, ey: 0.38, er: 0.22, col: '#78350f' });
    },
    seg(g, c) {
      const cols = ['#ef4444', '#22c55e', '#facc15', '#92400e'];
      E(g, -0.32, 0, 0.52, 0.78, 0, '#facc15', '#b45309', 0.05);
      C(g, -0.32, -0.32, 0.2, cols[c.i % 4]);
      C(g, -0.32, 0.32, 0.2, cols[(c.i + 1) % 4]);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#facc15', '#ef4444')
  },
  {
    name: 'Croissant Flake', cat: R10, c: ['#d97706', '#fbbf24', '#fef3c7'], fx: 'glints',
    head(g, c) {
      E(g, 0.1, 0, 1.04, 0.96, 0, '#d97706', '#78350f', 0.06);
      for (let k = -1; k <= 1; k++) E(g, k * 0.28, 0, 0.32, 0.78, 0, '#fbbf24', '#92400e', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      E(g, -0.32, 0, 0.46, 0.78 - (c.i / c.n) * 0.28, 0, c.i % 2 ? '#fbbf24' : '#d97706', '#78350f', 0.05);
      sheen(g, -0.32, -0.28, 0.2, 0.14, 0.4);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#fbbf24', '#92400e')
  },
  {
    name: 'Pizza Pepperoni', cat: R10, c: ['#fde047', '#dc2626', '#22c55e'], fx: 'ember',
    head(g, c) {
      P(g, [-0.92, -1.08, 1.48, 0, -0.92, 1.08], '#fde047', '#b45309', 0.07);
      RR(g, -0.82, 0, 0.32, 2.08, 0.12, '#d97706', '#78350f', 0.05);
      C(g, 0.2, -0.3, 0.22, '#dc2626'); C(g, -0.25, 0.35, 0.2, '#dc2626');
      eyePair(g, c, 'happy', { ex: 0.25, ey: 0.34, er: 0.2, col: '#78350f' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#fde047', (g, c, w) => {
        C(g, -0.32, (c.i % 2 ? -0.35 : 0.35) * w, 0.24, '#dc2626', '#7f1d1d', 0.04);
        if (c.i % 3 === 0) E(g, -0.32, (c.i % 2 ? 0.38 : -0.38) * w, 0.16, 0.09, 0.4, '#22c55e');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fde047', '#dc2626')
  },
  {
    name: 'Boba Pearl-Tea', cat: R10, c: ['#d97706', '#fef3c7', '#18181b'], fx: 'bubble',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.45, 0.36, '#fef3c7', '#b45309', 0.07);
      RR(g, 0.72, 0, 0.42, 1.56, 0.12, '#f8fafc', '#18181b', 0.05);
      // Giant diagonal boba straw sticking out!
      L(g, [0.85, -0.2, 1.55, -0.88], '#ef4444', 0.18);
      eyePair(g, c, 'kawaii', { ex: 0.12, ey: 0.4, er: 0.22 });
    },
    seg(g, c) {
      const bob = Math.sin(c.t * 6 + c.i) * 0.15;
      tubeSeg(g, c, 0.88, '#f59e0b', (g, c, w) => {
        C(g, -0.32, -0.34 + bob, 0.18, '#18181b');
        C(g, -0.18, 0.32 - bob, 0.18, '#18181b');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fef3c7', '#18181b')
  },
  {
    name: 'Matcha Swirl', cat: R10, c: ['#16a34a', '#bbf7d0', '#fef9c3'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 0.98, '#16a34a', '#052e16', 0.06);
      C(g, 0, 0, 0.62, '#bbf7d0');
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.36, er: 0.2, col: '#052e16' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#16a34a', (g, c, w) => {
        L(g, [-0.66, Math.sin(c.i + c.t * 4) * w * 0.5, 0.04, -Math.sin(c.i + c.t * 4) * w * 0.5], '#bbf7d0', 0.26);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#16a34a', '#bbf7d0')
  },
  {
    name: 'Cinnamon Roll', cat: R10, c: ['#b45309', '#fef3c7', '#f59e0b'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 0.98, '#f59e0b', '#78350f', 0.07);
      g.beginPath();
      for (let k = 0; k < 22; k++) { const a = k * 0.45, r = (k / 22) * 0.82; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (k === 0) g.moveTo(px, py); else g.lineTo(px, py); }
      g.strokeStyle = '#78350f'; g.lineWidth = 0.12; g.stroke();
      C(g, 0.25, -0.35, 0.28, '#fef3c7');
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.64, '#d97706', '#78350f', 0.07);
      C(g, -0.32, 0, 0.34, null, '#fef3c7', 0.09);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fef3c7', '#b45309')
  },
  {
    name: 'Pretzel Salted', cat: R10, c: ['#92400e', '#d97706', '#ffffff'], fx: 'glints',
    head(g, c) {
      C(g, -0.2, -0.45, 0.58, null, '#b45309', 0.28);
      C(g, -0.2, 0.45, 0.58, null, '#b45309', 0.28);
      C(g, 0.42, 0, 0.48, '#b45309');
      // Coarse white salt crystals!
      RR(g, 0, -0.62, 0.14, 0.14, 0.02, '#fff'); RR(g, -0.4, 0.52, 0.14, 0.14, 0.02, '#fff');
      eyePair(g, c, 'happy', { ex: 0.42, ey: 0.34, er: 0.18, col: '#fff' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.8, '#b45309', (g, c, w) => {
        L(g, [-0.66, -w * 0.4, 0.04, w * 0.4], '#78350f', 0.12);
        RR(g, -0.32, c.i % 2 ? -0.3 : 0.3, 0.14, 0.14, 0.02, '#fff');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#b45309', '#fff')
  },
  {
    name: 'Waffle Syrup', cat: R10, c: ['#d97706', '#fbbf24', '#78350f'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.72, 0.32, '#fbbf24', '#92400e', 0.07);
      for (let r = -1; r <= 1; r++) for (let cl = -1; cl <= 1; cl++) RR(g, r * 0.46, cl * 0.46, 0.34, 0.34, 0.06, '#d97706');
      // Melting butter pat on top!
      RR(g, -0.15, 0, 0.52, 0.52, 0.08, '#fef08a', '#ca8a04', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.4, ey: 0.42, er: 0.22 });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.44, 0.14, '#fbbf24', '#92400e', 0.06);
      for (let k = -1; k <= 1; k++) RR(g, -0.32, k * 0.42, 0.42, 0.32, 0.04, '#78350f');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#78350f')
  },
  {
    name: 'Smores Campfire', cat: R10, c: ['#78350f', '#f8fafc', '#f97316'], fx: 'ember',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.65, 0.24, '#d97706', '#78350f', 0.07);
      RR(g, 0.1, 0, 1.25, 1.32, 0.35, '#f8fafc', '#cbd5e1', 0.05);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      const cols = ['#d97706', '#451a03', '#f8fafc'];
      RR(g, -0.32, 0, 0.6, 1.44, 0.14, cols[c.i % 3], '#78350f', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Churro Sugar', cat: R10, c: ['#b45309', '#f59e0b', '#fef3c7'], fx: 'glints',
    head(g, c) {
      STAR(g, 0, 0, 8, 1.05, 0.72, 0, '#d97706', '#78350f', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.34, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#d97706', (g, c, w) => {
        L(g, [-0.66, -w * 0.45, 0.04, -w * 0.45], '#fef3c7', 0.08);
        L(g, [-0.66, 0, 0.04, 0], '#78350f', 0.1);
        L(g, [-0.66, w * 0.45, 0.04, w * 0.45], '#fef3c7', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#d97706', '#fef3c7')
  },
  {
    name: 'Dim Sum Basket', cat: R10, c: ['#d97706', '#f8fafc', '#ef4444'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 1.02, '#d97706', '#78350f', 0.08);
      C(g, 0, 0, 0.82, '#fef3c7');
      // Pleated baozi dumpling inside steamer!
      C(g, 0.05, 0, 0.62, '#f8fafc', '#cbd5e1', 0.04);
      eyePair(g, c, 'happy', { ex: 0.3, ey: 0.3, er: 0.18, col: '#18181b' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        C(g, -0.32, 0, 0.68, '#f8fafc', '#cbd5e1', 0.06);
        for (let k = 0; k < 6; k++) L(g, [-0.32, 0, -0.32 + Math.cos(k * TAU / 6) * 0.45, Math.sin(k * TAU / 6) * 0.45], '#cbd5e1', 0.04);
      } else {
        RR(g, -0.32, 0, 0.56, 1.24, 0.16, '#d97706', '#78350f', 0.05);
      }
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#d97706', '#f8fafc')
  },
  {
    name: 'Gelato Pistachio', cat: R10, c: ['#4ade80', '#bbf7d0', '#d97706'], fx: 'snow',
    head(g, c) {
      // Waffle cone snout + triple gelato scoops!
      P(g, [0.2, -0.75, 1.55, 0, 0.2, 0.75], '#d97706', '#78350f', 0.06);
      C(g, -0.15, 0, 0.88, '#4ade80', '#16a34a', 0.05);
      C(g, -0.55, -0.45, 0.45, '#bbf7d0'); C(g, -0.55, 0.45, 0.45, '#bbf7d0');
      eyePair(g, c, 'kawaii', { ex: 0.1, ey: 0.36, er: 0.22 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, c.i % 2 ? '#4ade80' : '#bbf7d0', '#16a34a', 0.05);
      sheen(g, -0.2, -0.25, 0.22, 0.12, 0.6);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#4ade80')
  },
  {
    name: 'Tempura Crunch', cat: R10, c: ['#f59e0b', '#fef08a', '#ea580c'], fx: 'glints',
    head(g, c) {
      E(g, 0.05, 0, 1.05, 0.82, 0, '#f59e0b', '#b45309', 0.06);
      // Crispy tail-fin coral fan at front!
      P(g, [0.95, 0, 1.48, -0.55, 1.3, 0, 1.48, 0.55], '#ea580c', '#9a3412', 0.04);
      eyePair(g, c, 'happy', { ex: 0.3, ey: 0.38, er: 0.2, col: '#78350f' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#f59e0b', (g, c, w) => {
        perOv(g, c, 0.45, 0, (g, x, j) => C(g, x, (j % 2 ? -0.35 : 0.35) * w, 0.16, '#fef08a'));
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#ea580c', '#fef08a')
  },
  {
    name: 'Creme Brulee', cat: R10, c: ['#fef08a', '#92400e', '#f97316'], fx: 'ember',
    head(g, c) {
      C(g, 0, 0, 1.0, '#f8fafc', '#cbd5e1', 0.07);
      C(g, 0, 0, 0.78, '#92400e', '#fef08a', 0.06);
      // Caramelized sugar crackle lines!
      L(g, [-0.5, -0.3, 0.2, 0.1, 0.6, -0.2], '#fef08a', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.38, er: 0.2, col: '#f97316' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#fef08a', (g, c, w) => {
        RR(g, -0.32, -w * 0.45, 0.64, w * 0.45, 0.06, '#92400e');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fef08a')
  },
  {
    name: 'Avocado Toast', cat: R10, c: ['#65a30d', '#a3e635', '#92400e'], fx: 'leaves',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.28, '#92400e', '#451a03', 0.08);
      E(g, 0.05, 0, 0.68, 0.6, 0, '#a3e635', '#365314', 0.05);
      C(g, -0.15, 0, 0.3, '#78350f');
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.18, col: '#365314' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.4, 0.14, '#92400e', '#451a03', 0.05);
      E(g, -0.32, 0, 0.4, 0.56, 0, '#a3e635', '#65a30d', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#a3e635', '#65a30d')
  },
  {
    name: 'Chili Lime-Mango', cat: R10, c: ['#facc15', '#ef4444', '#84cc16'], fx: 'ember',
    head(g, c) {
      E(g, 0.08, 0, 1.05, 0.88, 0, '#facc15', '#ea580c', 0.06);
      E(g, -0.42, 0, 0.52, 0.72, 0, '#ef4444');
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.38, er: 0.22, col: '#84cc16' });
    },
    seg(g, c) {
      const cols = ['#facc15', '#ef4444', '#84cc16'];
      tubeSeg(g, c, 0.86, cols[c.i % 3], (g, c, w) => C(g, -0.32, 0, 0.2, cols[(c.i + 1) % 3]));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ef4444', '#facc15')
  },
  {
    name: 'Bubble Tea-Taro', cat: R10, c: ['#a855f7', '#e9d5ff', '#18181b'], fx: 'bubble',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.45, 0.36, '#e9d5ff', '#6b21a8', 0.07);
      L(g, [0.85, -0.2, 1.55, -0.88], '#a855f7', 0.18);
      eyePair(g, c, 'kawaii', { ex: 0.25, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#a855f7', (g, c, w) => {
        C(g, -0.32, -0.32, 0.17, '#18181b');
        C(g, -0.18, 0.32, 0.17, '#18181b');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#e9d5ff', '#a855f7')
  },
  {
    name: 'Caramel Apple', cat: R10, c: ['#dc2626', '#d97706', '#84cc16'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 0.98, '#dc2626', '#7f1d1d', 0.06);
      // Dripping golden caramel coat + wooden stick!
      E(g, 0.15, 0, 0.8, 0.84, 0, '#d97706');
      RR(g, -0.95, 0, 0.65, 0.16, 0.04, '#fef3c7', '#78350f', 0.04);
      eyePair(g, c, 'heart', { ex: 0.36, ey: 0.38, er: 0.22, col: '#84cc16' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, c.i % 2 ? '#dc2626' : '#d97706', '#78350f', 0.05);
      sheen(g, -0.2, -0.25, 0.24, 0.12, 0.5);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#84cc16', '#d97706')
  },
  {
    name: 'Espresso Crema', cat: R10, c: ['#451a03', '#92400e', '#fef3c7'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 1.0, '#f8fafc', '#451a03', 0.07);
      C(g, 0, 0, 0.78, '#451a03');
      // Latte-art rosetta heart in crema foam!
      heartP(g, 0, 0, 0.48, -PI / 2, '#fef3c7');
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.38, er: 0.18, col: '#451a03' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#451a03', (g, c, w) => {
        E(g, -0.32, 0, 0.32, w * 0.6, 0, '#fef3c7');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#92400e', '#fef3c7')
  },
  {
    name: 'Gingerbread Man', cat: R10, c: ['#92400e', '#f8fafc', '#ef4444'], fx: 'snow',
    head(g, c) {
      C(g, 0, 0, 0.96, '#92400e', '#451a03', 0.06);
      // Frosting squiggle hairline + rosy cheeks
      L(g, [-0.5, -0.5, -0.3, -0.2, -0.5, 0, -0.3, 0.2, -0.5, 0.5], '#f8fafc', 0.1);
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#92400e', (g, c, w) => C(g, -0.32, 0, 0.22, c.i % 2 ? '#ef4444' : '#22c55e', '#f8fafc', 0.04), {
        back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.32, sd * (w + 0.32), 0.24, 0.36, 0, '#92400e', '#f8fafc', 0.04); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#92400e', '#f8fafc')
  },
  {
    name: 'Gummy Shark', cat: R10, c: ['#0284c7', '#38bdf8', '#f8fafc'], fx: 'bubble',
    head(g, c) {
      beastHead(g, c, { cranium: 'shark', col: '#38bdf8', dk: '#0369a1', eyeStyle: 'kawaii', ex: 0.42, ey: 0.42, er: 0.22 });
      E(g, -0.1, 0, 0.65, 0.45, 0, 'rgba(255,255,255,0.45)');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#38bdf8', (g, c, w) => {
        g.fillStyle = '#f8fafc'; g.fillRect(-0.66, w * 0.2, 0.7, w * 0.8);
        sheen(g, -0.3, -w * 0.4, 0.25, 0.12, 0.5);
      }, { back(g, c, w) { if (c.i === 3) P(g, [-0.5, -w, 0.1, -w, -0.45, -w - 0.72], '#0284c7', '#e0f2fe', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#38bdf8', '#f8fafc')
  },
  {
    name: 'Truffle Gold', cat: R10, c: ['#451a03', '#1c1917', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 0.98, '#451a03', '#fbbf24', 0.07);
      STAR(g, -0.1, 0, 5, 0.55, 0.24, c.t, '#fbbf24');
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, c.i % 2 ? '#451a03' : '#1c1917', '#fbbf24', 0.05);
      L(g, [-0.7, -0.3, -0.1, 0.3], '#fbbf24', 0.07);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#451a03')
  },
  {
    name: 'Lemon Meringue', cat: R10, c: ['#fef08a', '#f8fafc', '#eab308'], fx: 'glints',
    head(g, c) {
      STAR(g, 0, 0, 9, 1.05, 0.78, Math.sin(c.t * 3) * 0.1, '#f8fafc', '#eab308', 0.06);
      C(g, 0.1, 0, 0.62, '#fef08a');
      eyePair(g, c, 'happy', { ex: 0.3, ey: 0.34, er: 0.2, col: '#ca8a04' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#eab308', (g, c, w) => E(g, -0.32, 0, 0.45, w * 0.7, 0, '#f8fafc'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#fef08a')
  },
  {
    name: 'Pancake Berry', cat: R10, c: ['#d97706', '#3b82f6', '#f43f5e'], fx: 'heart',
    head(g, c) {
      C(g, 0, 0, 1.02, '#d97706', '#78350f', 0.07);
      // Butter pat + strawberry + blueberry!
      RR(g, -0.15, 0, 0.45, 0.45, 0.06, '#fef08a');
      C(g, -0.45, -0.42, 0.22, '#3b82f6');
      heartP(g, -0.42, 0.42, 0.26, -PI / 2, '#f43f5e');
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.56, 1.44, 0.22, '#d97706', '#78350f', 0.05);
      C(g, -0.32, (c.i % 2 ? -0.35 : 0.35), 0.18, c.i % 2 ? '#3b82f6' : '#f43f5e');
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#d97706', '#f43f5e')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_11_12 = (() => {

const R11 = 'Fine Arts';
const R12 = 'Music Culture';

const SPECS = [
  // ===================== REALM 11: FINE ARTS (25) =====================
  {
    name: 'Stained Glass-Cathedral', cat: R11, c: ['#2563eb', '#dc2626', '#facc15'], fx: 'crystals',
    head(g, c) {
      // Gothic pointed rose-window arch led with black lead cames
      P(g, [-0.95, -0.95, 0.35, -0.95, 1.25, 0, 0.35, 0.95, -0.95, 0.95], '#18181b', '#facc15', 0.08);
      P(g, [-0.8, -0.78, 0.25, -0.78, 0.98, 0, 0.25, 0.78, -0.8, 0.78], '#2563eb');
      P(g, [-0.8, 0, 0.25, -0.78, 0.25, 0.78], '#dc2626');
      C(g, -0.1, 0, 0.38, '#facc15', '#18181b', 0.06);
      eyePair(g, c, 'glow', { ex: 0.42, ey: 0.36, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#2563eb', '#dc2626', '#facc15', '#10b981', '#a855f7'];
      tubeSeg(g, c, 0.9, '#18181b', (g, c, w) => {
        P(g, [-0.6, -w * 0.85, -0.02, -w * 0.85, -0.31, 0], cols[c.i % 5], '#09090b', 0.06);
        P(g, [-0.6, w * 0.85, -0.02, w * 0.85, -0.31, 0], cols[(c.i + 2) % 5], '#09090b', 0.06);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#2563eb', '#facc15')
  },
  {
    name: 'Origami Crane', cat: R11, c: ['#f8fafc', '#e2e8f0', '#ef4444'], fx: 'confetti',
    head(g, c) {
      P(g, [-0.85, -0.68, 0.2, -0.45, 1.55, 0, 0.2, 0.45, -0.85, 0.68], '#f8fafc', '#475569', 0.06);
      L(g, [-0.85, 0, 1.55, 0], '#cbd5e1', 0.05);
      P(g, [0.9, -0.14, 1.58, 0, 0.9, 0.14], '#ef4444');
      eyePair(g, c, 'round', { ex: 0.35, ey: 0.28, er: 0.16, col: '#ef4444' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.4) * 0.34;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.55, sd * 0.5, 0.05, sd * 0.5, -0.32, sd * (1.72 + fl)], '#f8fafc', '#64748b', 0.05);
      P(g, [-0.68, -0.62, 0.05, 0, -0.68, 0.62], c.i % 2 ? '#f8fafc' : '#e2e8f0', '#64748b', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#ef4444')
  },
  {
    name: 'Kintsugi Gold-Crack', cat: R11, c: ['#0f172a', '#1e293b', '#fbbf24'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 0.98, '#0f172a', '#fbbf24', 0.06);
      L(g, [-0.85, -0.35, -0.2, 0.1, 0.45, -0.45, 0.85, 0.15], '#fbbf24', 0.09);
      L(g, [-0.45, 0.72, 0.15, 0.18, 0.75, 0.45], '#fbbf24', 0.07);
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.4, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#0f172a', (g, c, w) => {
        const j = Math.sin(c.i * 2.1) * w * 0.5;
        L(g, [-0.66, -j, -0.32, j * 0.6, 0.04, -j * 0.4], '#fbbf24', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#0f172a', '#fbbf24')
  },
  {
    name: 'Calligraphy Ink', cat: R11, c: ['#f5f5f4', '#1c1917', '#dc2626'], fx: 'ink',
    head(g, c) {
      E(g, 0, 0, 1.02, 0.88, 0, '#f5f5f4', '#1c1917', 0.07);
      // Red Hanko artist chop seal!
      RR(g, -0.42, -0.42, 0.4, 0.4, 0.04, '#dc2626');
      L(g, [-0.55, -0.42, -0.28, -0.42], '#f5f5f4', 0.05);
      // Brush nib nose
      P(g, [0.85, -0.26, 1.48, 0, 0.85, 0.26], '#1c1917');
      eyePair(g, c, 'happy', { ex: 0.32, ey: 0.4, er: 0.2, col: '#1c1917' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#f5f5f4', (g, c, w) => {
        L(g, [-0.66, Math.sin(c.i * 1.4) * w * 0.5, 0.04, Math.cos(c.i * 1.1) * w * 0.5], '#1c1917', 0.22);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#1c1917', '#f5f5f4')
  },
  {
    name: 'Watercolor Wash', cat: R11, c: ['#fbcfe8', '#93c5fd', '#fde047'], fx: 'petals',
    head(g, c) {
      C(g, -0.1, 0, 0.96, '#93c5fd');
      C(g, 0.25, -0.3, 0.65, 'rgba(251,207,232,0.75)');
      C(g, 0.2, 0.35, 0.58, 'rgba(253,224,71,0.7)');
      eyePair(g, c, 'kawaii', { ex: 0.35, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      const col = lerpC('#93c5fd', '#fbcfe8', 0.5 + 0.5 * Math.sin(c.t * 3 + c.i * 0.4));
      tubeSeg(g, c, 0.86, col, (g, c, w) => C(g, -0.32, Math.sin(c.i) * 0.3, 0.36, 'rgba(253,224,71,0.5)'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fbcfe8', '#93c5fd')
  },
  {
    name: 'Mosaic Byzantine', cat: R11, c: ['#1e3a8a', '#fbbf24', '#dc2626'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fbbf24', '#1e3a8a', 0.08);
      for (let k = 0; k < 8; k++) { const a = k * PI / 4; RR(g, Math.cos(a) * 0.65, Math.sin(a) * 0.65, 0.28, 0.28, 0.03, k % 2 ? '#1e3a8a' : '#dc2626'); }
      eyePair(g, c, 'fierce', { ex: 0.36, ey: 0.38, er: 0.2, col: '#1e3a8a' });
    },
    seg(g, c) {
      const cols = ['#fbbf24', '#1e3a8a', '#dc2626'];
      tubeSeg(g, c, 0.88, '#78350f', (g, c, w) => {
        for (let r = -1; r <= 1; r++) RR(g, -0.32, r * w * 0.55, 0.52, w * 0.44, 0.03, cols[(c.i + r + 3) % 3]);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#1e3a8a')
  },
  {
    name: 'Oil Impasto', cat: R11, c: ['#1d4ed8', '#eab308', '#f8fafc'], fx: 'stars',
    head(g, c) {
      // Swirled Starry-Night brushstroke head + wooden painter palette!
      E(g, 0, 0, 1.02, 0.92, 0, '#1d4ed8', '#eab308', 0.07);
      for (let k = 0; k < 3; k++) C(g, -0.3, (k - 1) * 0.42, 0.22, ['#eab308', '#f8fafc', '#ef4444'][k]);
      eyePair(g, c, 'star', { ex: 0.35, ey: 0.38, er: 0.22, col: '#eab308' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1d4ed8', (g, c, w) => {
        L(g, [-0.66, -w * 0.4, 0.04, -w * 0.2], '#eab308', 0.2);
        L(g, [-0.66, w * 0.35, 0.04, w * 0.45], '#f8fafc', 0.16);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#1d4ed8', '#eab308')
  },
  {
    name: 'Neon Graffiti', cat: R11, c: ['#ec4899', '#22d3ee', '#a3e635'], fx: 'neon_dots',
    head(g, c) {
      // Spray-paint aerosol can head spraying neon mist!
      RR(g, -0.1, 0, 1.56, 1.48, 0.26, '#ec4899', '#09090b', 0.08);
      RR(g, 0.72, 0, 0.42, 0.65, 0.1, '#f8fafc', '#09090b', 0.05);
      const sp = Math.sin(c.t * 10) * 0.22;
      C(g, 1.25, sp, 0.2, 'rgba(34,211,238,0.65)');
      C(g, 1.5, -sp, 0.14, 'rgba(163,230,53,0.75)');
      eyePair(g, c, 'sunglass', { ex: 0.1, ey: 0.4, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      const cols = ['#ec4899', '#22d3ee', '#a3e635'];
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => {
        C(g, -0.32, Math.sin(c.i) * 0.35, 0.34, cols[c.i % 3]);
        L(g, [-0.6, -w * 0.6, 0, w * 0.6], cols[(c.i + 1) % 3], 0.14);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ec4899', '#22d3ee')
  },
  {
    name: 'Marble Sculpture', cat: R11, c: ['#f8fafc', '#cbd5e1', '#94a3b8'], fx: 'mist',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.56, 0.42, '#f8fafc', '#94a3b8', 0.07);
      // Classical marble laurel crown & stone curls
      for (const sd of [-1, 1]) E(g, -0.35, sd * 0.88, 0.42, 0.22, sd * 0.4, '#cbd5e1', '#64748b', 0.04);
      eyePair(g, c, 'socket', { ex: 0.38, ey: 0.38, er: 0.22, col: '#94a3b8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#f8fafc', (g, c, w) => {
        L(g, [-0.66, -w * 0.5, 0.04, w * 0.3], '#cbd5e1', 0.07);
        for (const sd of [-1, 1]) L(g, [-0.32, sd * w, -0.32, sd * 0.6], '#94a3b8', 0.05);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#f8fafc', '#94a3b8')
  },
  {
    name: 'Blueprint Drafting', cat: R11, c: ['#1e3a8a', '#3b82f6', '#ffffff'], fx: 'binary',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.12, '#1e3a8a', '#ffffff', 0.07);
      C(g, 0, 0, 0.68, null, '#ffffff', 0.04);
      L(g, [-0.8, 0, 0.8, 0], 'rgba(255,255,255,0.4)', 0.03);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.42, er: 0.2, col: '#ffffff' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#1e3a8a', (g, c, w) => {
        RR(g, -0.32, 0, 0.56, w * 1.7, 0.04, null, '#ffffff', 0.04);
        L(g, [-0.62, -w * 0.5, 0.02, w * 0.5], 'rgba(255,255,255,0.45)', 0.03);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#3b82f6', '#ffffff')
  },
  {
    name: 'Art Deco-Gatsby', cat: R11, c: ['#18181b', '#eab308', '#fef3c7'], fx: 'glints',
    head(g, c) {
      P(g, [-0.95, -0.78, 0.35, -0.95, 1.15, 0, 0.35, 0.95, -0.95, 0.78], '#18181b', '#eab308', 0.07);
      for (let k = -2; k <= 2; k++) L(g, [-0.75, 0, 0.45, k * 0.34], '#eab308', 0.05);
      eyePair(g, c, 'sunglass', { ex: 0.38, ey: 0.38, er: 0.2, col: '#eab308' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => {
        P(g, [-0.62, -w * 0.85, -0.02, 0, -0.62, w * 0.85], null, '#eab308', 0.07);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#eab308', '#18181b')
  },
  {
    name: 'Bauhaus Primary', cat: R11, c: ['#dc2626', '#2563eb', '#facc15'], fx: 'confetti',
    head(g, c) {
      RR(g, -0.35, 0, 0.85, 1.65, 0.04, '#2563eb', '#18181b', 0.05);
      C(g, 0.35, -0.42, 0.42, '#dc2626', '#18181b', 0.05);
      P(g, [0.05, 0.1, 0.95, 0.45, 0.05, 0.85], '#facc15', '#18181b', 0.05);
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.4, er: 0.18, col: '#18181b' });
    },
    seg(g, c) {
      const m = c.i % 3;
      if (m === 0) C(g, -0.32, 0, 0.68, '#dc2626', '#18181b', 0.05);
      else if (m === 1) RR(g, -0.32, 0, 0.62, 1.32, 0.04, '#2563eb', '#18181b', 0.05);
      else P(g, [-0.66, -0.68, 0.18, 0, -0.66, 0.68], '#facc15', '#18181b', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#facc15')
  },
  {
    name: 'Pop Art-Halftone', cat: R11, c: ['#06b6d4', '#ec4899', '#facc15'], fx: 'confetti',
    head(g, c) {
      STAR(g, 0, 0, 10, 1.15, 0.72, 0, '#facc15', '#18181b', 0.07);
      C(g, 0, 0, 0.62, '#ec4899');
      eyePair(g, c, 'star', { ex: 0.34, ey: 0.38, er: 0.22, col: '#06b6d4' });
    },
    seg(g, c) {
      const cols = ['#06b6d4', '#ec4899', '#facc15'];
      tubeSeg(g, c, 0.88, cols[c.i % 3], (g, c, w) => {
        for (let k = -1; k <= 1; k++) C(g, -0.32, k * 0.45, 0.16, cols[(c.i + 1) % 3]);
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ec4899', '#facc15')
  },
  {
    name: 'Porcelain Delft', cat: R11, c: ['#f8fafc', '#1d4ed8', '#93c5fd'], fx: 'glints',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.92, 0, '#f8fafc', '#1d4ed8', 0.08);
      for (let k = -2; k <= 2; k++) E(g, -0.45, k * 0.25, 0.3, 0.12, k * 0.3, '#1d4ed8');
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        C(g, -0.32, 0, 0.26, '#1d4ed8');
        for (let k = 0; k < 4; k++) C(g, -0.32 + Math.cos(k * PI / 2) * 0.36, Math.sin(k * PI / 2) * 0.36, 0.12, '#93c5fd');
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#1d4ed8')
  },
  {
    name: 'Clockwork Filigree', cat: R11, c: ['#b45309', '#fbbf24', '#dc2626'], fx: 'glints',
    head(g, c) {
      STAR(g, 0, 0, 8, 1.05, 0.82, c.t, '#b45309', '#451a03', 0.06);
      C(g, 0, 0, 0.72, '#fbbf24', '#78350f', 0.05);
      eyePair(g, c, 'spiral', { ex: 0.3, ey: 0.38, er: 0.2, col: '#dc2626' });
    },
    seg(g, c) {
      g.save(); g.translate(-0.32, 0); g.rotate(c.t * 2 * (c.i % 2 ? 1 : -1));
      STAR(g, 0, 0, 8, 0.72, 0.54, 0, '#fbbf24', '#78350f', 0.05);
      C(g, 0, 0, 0.24, '#dc2626');
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#78350f')
  },
  {
    name: 'Gothic Gargoyle', cat: R11, c: ['#334155', '#64748b', '#f59e0b'], fx: 'mist',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', ears: 'bat', horns: 'ram', hornCol: '#475569', col: '#64748b', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#f59e0b' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 4 - c.i * 0.5) * 0.22;
      if (c.i === 2 || c.i === 3) for (const sd of [-1, 1]) P(g, [-0.4, sd * 0.6, 0.1, sd * 0.6, -0.5, sd * (1.82 + fl), -0.9, sd * (1.1 + fl)], '#475569', '#1e293b', 0.05);
      tubeSeg(g, c, 0.88, '#475569', (g, c, w) => RR(g, -0.32, 0, 0.24, w * 1.9, 0.05, '#334155'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#475569', '#f59e0b')
  },
  {
    name: 'Paper Quilling', cat: R11, c: ['#f43f5e', '#facc15', '#22d3ee'], fx: 'confetti',
    head(g, c) {
      C(g, 0, 0, 0.96, '#f43f5e', '#fff', 0.06);
      C(g, 0, 0, 0.66, null, '#facc15', 0.12);
      C(g, 0, 0, 0.36, null, '#22d3ee', 0.1);
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      const cols = ['#f43f5e', '#facc15', '#22d3ee'];
      E(g, -0.32, 0, 0.45, 0.72, 0, '#f8fafc', cols[c.i % 3], 0.12);
      C(g, -0.32, 0, 0.22, cols[(c.i + 1) % 3]);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f43f5e', '#22d3ee')
  },
  {
    name: 'Sand Mandala', cat: R11, c: ['#d97706', '#2563eb', '#dc2626'], fx: 'sand',
    head(g, c) {
      C(g, 0, 0, 1.0, '#d97706', '#2563eb', 0.08);
      STAR(g, 0, 0, 8, 0.85, 0.5, c.t * 0.5, '#dc2626', '#fef3c7', 0.04);
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.36, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      const rot = c.t * 0.8 + c.i;
      POLY(g, -0.32, 0, 8, 0.72, rot, '#2563eb', '#d97706', 0.06);
      STAR(g, -0.32, 0, 4, 0.45, 0.18, -rot, '#dc2626');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#d97706', '#2563eb')
  },
  {
    name: 'Chalkboard Sketch', cat: R11, c: ['#1e293b', '#f8fafc', '#fde047'], fx: 'snow',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.14, '#1e293b', '#92400e', 0.09);
      L(g, [-0.55, -0.45, -0.25, 0.45], '#fde047', 0.07);
      eyePair(g, c, 'happy', { ex: 0.36, ey: 0.38, er: 0.22, col: '#f8fafc' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#1e293b', (g, c, w) => {
        L(g, [-0.55, -0.35, -0.1, 0.35], '#f8fafc', 0.06);
        if (c.i % 2) STAR(g, -0.32, 0, 5, 0.32, 0.14, c.t, null, '#fde047', 0.04);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f8fafc', '#fde047')
  },
  {
    name: 'Embroidery Stitch', cat: R11, c: ['#fef3c7', '#e11d48', '#16a34a'], fx: 'heart',
    head(g, c) {
      C(g, 0, 0, 0.98, '#fef3c7', '#78350f', 0.1);
      heartP(g, -0.25, 0, 0.38, -PI / 2, '#e11d48');
      eyePair(g, c, 'heart', { ex: 0.38, ey: 0.38, er: 0.2, col: '#e11d48' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#fef3c7', (g, c, w) => {
        L(g, [-0.55, -w * 0.5, -0.1, w * 0.5], '#e11d48', 0.1);
        L(g, [-0.55, w * 0.5, -0.1, -w * 0.5], '#16a34a', 0.1);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#cbd5e1', '#e11d48')
  },
  {
    name: 'Woodcut Print', cat: R11, c: ['#fef3c7', '#292524', '#78350f'], fx: 'ink',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.12, '#fef3c7', '#292524', 0.1);
      for (let k = -2; k <= 2; k++) L(g, [-0.7, k * 0.24, -0.15, k * 0.24], '#292524', 0.08);
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.38, er: 0.22, col: '#78350f' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#fef3c7', (g, c, w) => {
        for (let k = -2; k <= 2; k++) L(g, [-0.62, k * 0.28, -0.02, k * 0.28], '#292524', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#292524', '#fef3c7')
  },
  {
    name: 'Terracotta Warrior', cat: R11, c: ['#9a3412', '#c2410c', '#78350f'], fx: 'sand',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.48, 0.28, '#c2410c', '#78350f', 0.08);
      // Topknot bun & armored clay brow
      C(g, -0.58, -0.45, 0.36, '#9a3412', '#451a03', 0.06);
      L(g, [0.42, -0.45, 0.42, 0.45], '#78350f', 0.12);
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.38, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#c2410c', (g, c, w) => {
        for (let k = -1; k <= 1; k++) RR(g, -0.32, k * w * 0.58, 0.54, w * 0.48, 0.06, '#9a3412', '#451a03', 0.04);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#9a3412', '#c2410c')
  },
  {
    name: 'Raku Glaze', cat: R11, c: ['#18181b', '#b45309', '#2dd4bf'], fx: 'ember',
    head(g, c) {
      C(g, 0, 0, 0.98, '#18181b', '#2dd4bf', 0.07);
      E(g, -0.15, 0, 0.65, 0.65, 0, '#b45309');
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.38, er: 0.22, col: '#2dd4bf' });
    },
    seg(g, c) {
      const sh = lerpC('#b45309', '#2dd4bf', 0.5 + 0.5 * Math.sin(c.t * 4 + c.i));
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => E(g, -0.32, 0, 0.4, w * 0.72, 0, sh));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#2dd4bf', '#b45309')
  },
  {
    name: 'Fresco Gold-Leaf', cat: R11, c: ['#93c5fd', '#fde047', '#f472b6'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 1.0, '#93c5fd', '#fde047', 0.09);
      STAR(g, -0.25, 0, 6, 0.75, 0.45, c.t * 0.5, '#fde047');
      eyePair(g, c, 'kawaii', { ex: 0.34, ey: 0.36, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#93c5fd', (g, c, w) => {
        RR(g, -0.32, 0, 0.38, w * 1.4, 0.06, c.i % 2 ? '#fde047' : '#f472b6');
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fde047', '#f472b6')
  },
  {
    name: 'Tapestry Loom', cat: R11, c: ['#7f1d1d', '#1e3a8a', '#fbbf24'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.65, 0.16, '#7f1d1d', '#fbbf24', 0.08);
      P(g, [-0.55, 0, 0, -0.55, 0.55, 0, 0, 0.55], '#1e3a8a', '#fbbf24', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.4, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#7f1d1d', (g, c, w) => {
        P(g, [-0.6, 0, -0.32, -w * 0.75, -0.04, 0, -0.32, w * 0.75], c.i % 2 ? '#1e3a8a' : '#fbbf24');
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fbbf24', '#7f1d1d')
  },

  // ===================== REALM 12: MUSIC CULTURE (25) =====================
  {
    name: 'Grand Piano-Lacquered', cat: R12, c: ['#09090b', '#f8fafc', '#eab308'], fx: 'music',
    head(g, c) {
      E(g, -0.1, 0, 1.05, 0.94, 0, '#09090b', '#eab308', 0.07);
      // Curved grand piano rim + lid strut
      L(g, [-0.5, -0.5, 0.75, -0.68], '#eab308', 0.09);
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.22, col: '#f8fafc' });
    },
    seg(g, c) {
      // Alternating ivory white & ebony black piano keys!
      const press = Math.sin(c.t * 10 - c.i * 0.7) > 0.7;
      RR(g, -0.32, 0, 0.62, 1.48, 0.06, press ? '#fef08a' : '#f8fafc', '#09090b', 0.06);
      if (c.i % 7 !== 0 && c.i % 7 !== 3) RR(g, -0.18, -0.42, 0.36, 0.56, 0.04, '#09090b');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#09090b', '#eab308')
  },
  {
    name: 'Electric Shredder', cat: R12, c: ['#dc2626', '#f59e0b', '#fef08a'], fx: 'electric',
    head(g, c) {
      // Pointy Flying-V electric guitar headstock!
      P(g, [-0.95, -0.95, 0.3, -0.55, 1.38, 0, 0.3, 0.55, -0.95, 0.95, -0.3, 0], '#dc2626', '#18181b', 0.07);
      for (const sd of [-1, 1]) C(g, 0.25, sd * 0.58, 0.1, '#fef08a');
      eyePair(g, c, 'sunglass', { ex: 0.22, ey: 0.34, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      const vib = Math.sin(c.t * 24 + c.i) * 0.07;
      tubeSeg(g, c, 0.76, '#18181b', (g, c, w) => {
        for (let k = -2; k <= 2; k++) L(g, [-0.66, k * 0.22 + vib, 0.04, k * 0.22 - vib], '#fef08a', 0.035);
        if (c.i % 3 === 1) RR(g, -0.32, 0, 0.14, w * 1.9, 0.02, '#94a3b8');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#fef08a')
  },
  {
    name: 'Turntable Vinyl-DJ', cat: R12, c: ['#18181b', '#22d3ee', '#ec4899'], fx: 'neon_dots',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.72, 0.18, '#18181b', '#22d3ee', 0.07);
      C(g, 0, 0, 0.68, '#09090b', '#ec4899', 0.05);
      // Tonearm
      L(g, [-0.6, -0.6, 0.15, -0.2], '#cbd5e1', 0.09);
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.18, col: '#22d3ee' });
    },
    seg(g, c) {
      g.save(); g.translate(-0.32, 0); g.rotate(c.t * 4);
      C(g, 0, 0, 0.74, '#09090b', '#334155', 0.06);
      C(g, 0, 0, 0.5, null, '#22d3ee', 0.03);
      C(g, 0, 0, 0.28, c.i % 2 ? '#ec4899' : '#22d3ee');
      L(g, [0, 0, 0.68, 0], 'rgba(255,255,255,0.45)', 0.04);
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#22d3ee', '#ec4899')
  },
  {
    name: 'Synth Modular-Patch', cat: R12, c: ['#334155', '#f97316', '#22d3ee'], fx: 'plasma_rings',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.65, 0.16, '#334155', '#f97316', 0.07);
      for (const sd of [-1, 1]) C(g, -0.4, sd * 0.45, 0.2, '#f97316', '#fff', 0.04);
      eyePair(g, c, 'robot', { ex: 0.34, ey: 0.4, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      const h = 0.3 + 0.5 * Math.abs(Math.sin(c.t * 8 - c.i * 0.5));
      RR(g, -0.32, 0, 0.6, 1.44, 0.1, '#1e293b', '#475569', 0.05);
      RR(g, -0.32, 0, 0.26, 1.2 * h, 0.05, c.i % 2 ? '#22d3ee' : '#f97316');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#f97316', '#22d3ee')
  },
  {
    name: 'Bass Woofer-Thump', cat: R12, c: ['#0f172a', '#2563eb', '#38bdf8'], fx: 'shockwave',
    head(g, c) {
      const th = 1 + 0.14 * Math.max(0, Math.sin(c.t * 10));
      C(g, 0, 0, 1.02 * th, '#0f172a', '#38bdf8', 0.08);
      C(g, 0, 0, 0.65 * th, '#1e293b', '#2563eb', 0.06);
      C(g, 0, 0, 0.3 * th, '#38bdf8');
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const th = 0.85 + 0.22 * Math.max(0, Math.sin(c.t * 10 - c.i * 0.5));
      C(g, -0.32, 0, 0.7 * th, '#0f172a', '#2563eb', 0.07);
      C(g, -0.32, 0, 0.32 * th, '#38bdf8');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#2563eb', '#38bdf8')
  },
  {
    name: 'Jazz Brass-Horn', cat: R12, c: ['#b45309', '#fbbf24', '#fef3c7'], fx: 'music',
    head(g, c) {
      // Flared brass trumpet/sax bell snout!
      P(g, [-0.5, -0.35, 0.85, -0.35, 1.48, -0.92, 1.48, 0.92, 0.85, 0.35, -0.5, 0.35], '#fbbf24', '#78350f', 0.06);
      E(g, 1.48, 0, 0.22, 0.92, 0, '#78350f', '#fbbf24', 0.05);
      eyePair(g, c, 'sunglass', { ex: 0.15, ey: 0.4, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, '#fbbf24', (g, c, w) => {
        if (c.i % 3 === 1) C(g, -0.32, 0, 0.22, '#fef3c7', '#78350f', 0.05);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#b45309')
  },
  {
    name: 'Opera Mask-Gold', cat: R12, c: ['#991b1b', '#fbbf24', '#f8fafc'], fx: 'sparkle',
    head(g, c) {
      E(g, 0, 0, 0.94, 1.04, 0, '#f8fafc', '#fbbf24', 0.08);
      for (const sd of [-1, 1]) P(g, [-0.1, sd * 0.72, -0.75, sd * 1.15, 0.2, sd * 0.95], '#fbbf24');
      eyePair(g, c, 'fierce', { ex: 0.34, ey: 0.4, er: 0.22, col: '#991b1b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#991b1b', (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#991b1b', '#fbbf24')
  },
  {
    name: 'Metronome Tick', cat: R12, c: ['#78350f', '#d97706', '#fef3c7'], fx: 'glints',
    head(g, c) {
      P(g, [-0.85, -0.92, 1.35, 0, -0.85, 0.92], '#78350f', '#d97706', 0.08);
      const sw = Math.sin(c.t * 4) * 0.65;
      L(g, [-0.35, 0, 0.85, sw], '#fef3c7', 0.08);
      C(g, 0.45, sw * 0.6, 0.16, '#fbbf24');
      eyePair(g, c, 'round', { ex: 0.05, ey: 0.38, er: 0.18, col: '#fef3c7' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#78350f', (g, c, w) => RR(g, -0.32, Math.sin(c.t * 4 + c.i) * 0.35, 0.22, 0.5, 0.06, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#fef3c7')
  },
  {
    name: 'Chiptune Wave', cat: R12, c: ['#14532d', '#4ade80', '#bbf7d0'], fx: 'music',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.18, '#4ade80', '#14532d', 0.08);
      RR(g, -0.1, 0, 1.0, 1.0, 0.08, '#052e16');
      eyePair(g, c, 'robot', { ex: 0.15, ey: 0.34, er: 0.2, col: '#bbf7d0' });
    },
    seg(g, c) {
      const sq = Math.sin(c.t * 8 - c.i * 0.8) * 0.48;
      tubeSeg(g, c, 0.84, '#14532d', (g, c, w) => {
        L(g, [-0.66, sq, -0.32, sq, -0.32, -sq, 0.04, -sq], '#4ade80', 0.12);
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#4ade80', '#14532d')
  },
  {
    name: 'Boombox 80s', cat: R12, c: ['#475569', '#ec4899', '#22d3ee'], fx: 'music',
    head(g, c) {
      RR(g, 0, 0, 1.48, 2.02, 0.16, '#475569', '#0f172a', 0.07);
      // Giant stereo speaker cones top & bottom + cassette deck center!
      const th = 1 + 0.12 * Math.sin(c.t * 10);
      for (const sd of [-1, 1]) { C(g, 0, sd * 0.62, 0.36 * th, '#09090b', '#22d3ee', 0.06); C(g, 0, sd * 0.62, 0.14, '#ec4899'); }
      RR(g, 0, 0, 0.56, 0.45, 0.05, '#09090b', '#ec4899', 0.04);
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.48, 0.08, '#334155', '#0f172a', 0.05);
      RR(g, -0.32, 0, 0.36, 0.9, 0.04, c.i % 2 ? '#ec4899' : '#22d3ee');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#22d3ee', '#ec4899')
  },
  {
    name: 'Laser Harp', cat: R12, c: ['#eab308', '#22c55e', '#a7f3d0'], fx: 'lasers',
    head(g, c) {
      P(g, [-0.85, -0.95, 1.15, -0.5, 0.3, 0, 1.15, 0.5, -0.85, 0.95], '#eab308', '#78350f', 0.06);
      for (let k = -2; k <= 2; k++) L(g, [-0.6, k * 0.3, 0.9, k * 0.18], '#22c55e', 0.05);
      eyePair(g, c, 'glow', { ex: 0.25, ey: 0.42, er: 0.18, col: '#a7f3d0' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#052e16', (g, c, w) => {
        L(g, [-0.66, -w * 0.45, 0.04, -w * 0.45], '#22c55e', 0.07);
        L(g, [-0.66, 0, 0.04, 0], '#a7f3d0', 0.07);
        L(g, [-0.66, w * 0.45, 0.04, w * 0.45], '#22c55e', 0.07);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#22c55e', '#eab308')
  },
  {
    name: 'Taiko Thunder-Drum', cat: R12, c: ['#991b1b', '#fef3c7', '#fbbf24'], fx: 'shockwave',
    head(g, c) {
      C(g, 0, 0, 1.02, '#991b1b', '#fbbf24', 0.08);
      C(g, 0, 0, 0.78, '#fef3c7');
      // Drumsticks (bachi) beating the drum!
      const hit = Math.sin(c.t * 11) * 0.25;
      L(g, [-0.8, -0.9, 0.25, -0.35 + hit], '#d97706', 0.1);
      L(g, [-0.8, 0.9, 0.25, 0.35 - hit], '#d97706', 0.1);
      eyePair(g, c, 'fierce', { ex: 0.3, ey: 0.34, er: 0.2, col: '#991b1b' });
    },
    seg(g, c) {
      const pu = 1 + 0.12 * Math.sin(c.t * 11 - c.i * 0.5);
      RR(g, -0.32, 0, 0.62, 1.46 * pu, 0.18, '#991b1b', '#fbbf24', 0.06);
      C(g, -0.32, 0, 0.28, '#fef3c7');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#991b1b', '#fbbf24')
  },
  {
    name: 'Pipe Organ-Brass', cat: R12, c: ['#92400e', '#f59e0b', '#e2e8f0'], fx: 'smoke',
    head(g, c) {
      for (let k = -2; k <= 2; k++) RR(g, -0.1, k * 0.32, 1.75 - Math.abs(k) * 0.28, 0.26, 0.06, '#e2e8f0', '#92400e', 0.04);
      RR(g, -0.5, 0, 0.6, 1.62, 0.12, '#92400e', '#f59e0b', 0.06);
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.42, er: 0.18, col: '#f59e0b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#92400e', (g, c, w) => RR(g, -0.32, 0, 0.28, w * 1.9, 0.04, '#e2e8f0', '#f59e0b', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#e2e8f0', '#f59e0b')
  },
  {
    name: 'Cello Bow-Amber', cat: R12, c: ['#7c2d12', '#d97706', '#fef3c7'], fx: 'music',
    head(g, c) {
      E(g, 0, 0, 1.05, 0.92, 0, '#d97706', '#7c2d12', 0.07);
      // Scroll volute + twin f-holes
      C(g, 1.15, 0, 0.28, '#9a3412', '#431407', 0.05);
      for (const sd of [-1, 1]) L(g, [-0.4, sd * 0.45, 0.2, sd * 0.45], '#18181b', 0.08);
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      const bow = Math.sin(c.t * 6) * 0.45;
      tubeSeg(g, c, 0.82, '#9a3412', (g, c, w) => {
        for (let k = -1; k <= 1; k++) L(g, [-0.66, k * 0.25, 0.04, k * 0.25], '#fef3c7', 0.03);
        if (c.i === 3) L(g, [-0.32 + bow * 0.2, -1.25, -0.32 + bow * 0.2, 1.25], '#fef3c7', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#d97706', '#fef3c7')
  },
  {
    name: 'Drumkit Chrome', cat: R12, c: ['#dc2626', '#e2e8f0', '#fbbf24'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#dc2626', '#e2e8f0', 0.1);
      C(g, 0, 0, 0.65, '#f8fafc');
      eyePair(g, c, 'star', { ex: 0.3, ey: 0.38, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) C(g, -0.32, 0, 0.78, '#fbbf24', '#b45309', 0.06); // brass crash cymbal
      else RR(g, -0.32, 0, 0.6, 1.4, 0.12, '#dc2626', '#e2e8f0', 0.07);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#e2e8f0', '#fbbf24')
  },
  {
    name: 'Bagpipe Tartan', cat: R12, c: ['#b91c1c', '#15803d', '#fbbf24'], fx: 'music',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.9, 0, '#b91c1c', '#15803d', 0.08);
      for (let k = -1; k <= 1; k++) L(g, [-0.3, k * 0.3, -1.35, k * 0.55], '#78350f', 0.11);
      eyePair(g, c, 'happy', { ex: 0.35, ey: 0.36, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#b91c1c', (g, c, w) => {
        RR(g, -0.32, 0, 0.34, w * 1.9, 0, '#15803d');
        L(g, [-0.66, 0, 0.04, 0], '#fbbf24', 0.07);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#b91c1c', '#15803d')
  },
  {
    name: 'Steelpan Tropical', cat: R12, c: ['#94a3b8', '#22d3ee', '#facc15'], fx: 'confetti',
    head(g, c) {
      C(g, 0, 0, 1.0, '#cbd5e1', '#475569', 0.08);
      for (let k = 0; k < 6; k++) { const a = k * TAU / 6; C(g, Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.22, k % 2 ? '#22d3ee' : '#facc15', '#475569', 0.04); }
      eyePair(g, c, 'sunglass', { ex: 0.3, ey: 0.36, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#cbd5e1', '#475569', 0.06);
      C(g, -0.32, 0, 0.36, c.i % 2 ? '#22d3ee' : '#facc15');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#22d3ee', '#facc15')
  },
  {
    name: 'Harmonica Blues', cat: R12, c: ['#1e3a8a', '#94a3b8', '#60a5fa'], fx: 'smoke',
    head(g, c) {
      RR(g, 0, 0, 1.48, 1.88, 0.2, '#cbd5e1', '#1e3a8a', 0.08);
      for (let k = -2; k <= 2; k++) RR(g, 0.55, k * 0.3, 0.24, 0.2, 0.03, Math.sin(c.t * 8 - k) > 0.3 ? '#60a5fa' : '#1e3a8a');
      eyePair(g, c, 'sunglass', { ex: 0.05, ey: 0.45, er: 0.2, col: '#60a5fa' });
    },
    seg(g, c) {
      const lit = Math.sin(c.t * 7 - c.i * 0.6) > 0;
      RR(g, -0.32, 0, 0.6, 1.44, 0.1, '#cbd5e1', '#1e3a8a', 0.06);
      RR(g, -0.32, 0, 0.28, 0.45, 0.04, lit ? '#60a5fa' : '#1e3a8a');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#94a3b8', '#60a5fa')
  },
  {
    name: 'Theremin Field', cat: R12, c: ['#78350f', '#22d3ee', '#a5f3fc'], fx: 'waves',
    head(g, c) {
      RR(g, -0.1, 0, 1.45, 1.45, 0.18, '#78350f', '#451a03', 0.07);
      L(g, [0.45, 0, 1.45, 0], '#cbd5e1', 0.1);
      const r = 0.25 + ((c.t * 0.9) % 1) * 0.75;
      C(g, 1.45, 0, r, null, 'rgba(34,211,238,' + (1 - r * 0.8) + ')', 0.05);
      eyePair(g, c, 'spiral', { ex: 0.1, ey: 0.4, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      const wv = Math.sin(c.t * 9 - c.i * 0.6) * 0.52;
      tubeSeg(g, c, 0.78, '#0f172a', (g, c, w) => C(g, -0.32, wv, 0.2, '#22d3ee'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#22d3ee', '#a5f3fc')
  },
  {
    name: 'Gramophone Horn', cat: R12, c: ['#78350f', '#eab308', '#fef3c7'], fx: 'music',
    head(g, c) {
      C(g, -0.1, 0, 0.95, '#eab308', '#78350f', 0.08);
      for (let k = 0; k < 8; k++) { const a = k * PI / 4; L(g, [0, 0, Math.cos(a) * 0.92, Math.sin(a) * 0.92], '#78350f', 0.05); }
      C(g, 0.1, 0, 0.45, '#451a03');
      eyePair(g, c, 'kawaii', { ex: 0.3, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, '#09090b', '#eab308', 0.06);
      RR(g, -0.32, 0, 0.3, 0.3, 0.15, '#fef3c7');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#eab308', '#78350f')
  },
  {
    name: 'Bell Carillon', cat: R12, c: ['#b45309', '#fbbf24', '#fef08a'], fx: 'glints',
    head(g, c) {
      const sw = Math.sin(c.t * 6) * 0.12;
      g.save(); g.rotate(sw);
      P(g, [-0.85, -0.82, 0.2, -0.78, 1.15, 0, 0.2, 0.78, -0.85, 0.82], '#fbbf24', '#78350f', 0.07);
      C(g, -0.92, 0, 0.22, '#78350f');
      g.restore();
      eyePair(g, c, 'star', { ex: 0.25, ey: 0.36, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.62, '#fbbf24', '#b45309', 0.06);
      C(g, -0.32, 0, 0.22, '#fef08a');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#78350f')
  },
  {
    name: 'Karaoke Disco-Mic', cat: R12, c: ['#cbd5e1', '#ec4899', '#38bdf8'], fx: 'stars',
    head(g, c) {
      C(g, 0.25, 0, 0.82, '#cbd5e1', '#475569', 0.07);
      RR(g, -0.68, 0, 0.72, 0.65, 0.16, '#18181b', '#ec4899', 0.06);
      for (let k = -2; k <= 2; k++) L(g, [-0.1, k * 0.24, 0.7, k * 0.24], '#475569', 0.04);
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.34, er: 0.2, col: '#ec4899' });
    },
    seg(g, c) {
      const col = c.i % 2 ? '#ec4899' : '#38bdf8';
      tubeSeg(g, c, 0.78, '#18181b', (g, c, w) => STAR(g, -0.32, 0, 4, 0.34, 0.14, c.t * 2 + c.i, col));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ec4899', '#38bdf8')
  },
  {
    name: 'Acoustic Wood-Grain', cat: R12, c: ['#92400e', '#d97706', '#fde68a'], fx: 'music',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.94, 0, '#d97706', '#78350f', 0.07);
      C(g, -0.25, 0, 0.42, '#451a03', '#fde68a', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.42, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#b45309', (g, c, w) => {
        for (let k = -1; k <= 1; k++) L(g, [-0.66, k * 0.26, 0.04, k * 0.26], '#fde68a', 0.035);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#d97706', '#fde68a')
  },
  {
    name: 'Rock Amp-Stack', cat: R12, c: ['#18181b', '#f97316', '#fbbf24'], fx: 'electric',
    head(g, c) {
      const th = 1 + 0.14 * Math.sin(c.t * 12);
      RR(g, 0, 0, 1.65, 1.72, 0.14, '#18181b', '#fbbf24', 0.08);
      for (const sd of [-1, 1]) C(g, 0, sd * 0.42, 0.32 * th, '#27272a', '#f97316', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.42, ey: 0.4, er: 0.2, col: '#f97316' });
    },
    seg(g, c) {
      const th = 1 + 0.15 * Math.sin(c.t * 12 - c.i * 0.5);
      RR(g, -0.32, 0, 0.62, 1.46, 0.08, '#18181b', '#fbbf24', 0.05);
      C(g, -0.32, 0, 0.34 * th, '#27272a', '#f97316', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#f97316', '#fbbf24')
  },
  {
    name: 'Cassette Neon-Mix', cat: R12, c: ['#ea580c', '#ec4899', '#22d3ee'], fx: 'music',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.88, 0.16, '#ea580c', '#18181b', 0.07);
      RR(g, 0.1, 0, 0.9, 1.44, 0.08, '#f8fafc');
      for (const sd of [-1, 1]) C(g, 0.1, sd * 0.44, 0.24, '#18181b', '#22d3ee', 0.05);
      eyePair(g, c, 'happy', { ex: 0.56, ey: 0.4, er: 0.18, col: '#ec4899' });
    },
    seg(g, c) {
      // Unspooled glowing magnetic cassette tape ribbon!
      const wv = Math.sin(c.t * 8 - c.i * 0.6) * 0.38;
      tubeSeg(g, c, 0.55, '#18181b', (g, c, w) => L(g, [-0.66, wv, 0.04, -wv], c.i % 2 ? '#ec4899' : '#22d3ee', 0.14));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#22d3ee')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_13_14 = (() => {

const R13 = 'Dark Fantasy';
const R14 = 'Prehistoric Fossils';

const SPECS = [
  // ===================== REALM 13: DARK FANTASY (25) =====================
  {
    name: 'Vampire Count-Cape', cat: R13, c: ['#18181b', '#991b1b', '#f8fafc'], fx: 'bats',
    head(g, c) {
      // High flared Dracula collar + slicked widow's peak + crimson fangs!
      P(g, [-0.3, -0.5, -1.15, -1.35, 0.25, -0.95], '#18181b', '#991b1b', 0.06);
      P(g, [-0.3, 0.5, -1.15, 1.35, 0.25, 0.95], '#18181b', '#991b1b', 0.06);
      E(g, 0.08, 0, 0.96, 0.88, 0, '#f8fafc', '#18181b', 0.07);
      P(g, [-0.9, -0.7, -0.35, -0.82, 0.05, 0, -0.35, 0.82, -0.9, 0.7], '#18181b');
      for (const sd of [-1, 1]) P(g, [0.85, sd * 0.25, 1.32, sd * 0.16, 0.85, sd * 0.08], '#f8fafc', '#991b1b', 0.03);
      eyePair(g, c, 'fierce', { ex: 0.32, ey: 0.4, er: 0.22, col: '#dc2626' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.4) * 0.24;
      for (const sd of [-1, 1]) P(g, [-0.6, sd * 0.55, 0.05, sd * 0.55, -0.42, sd * (1.25 + fl)], '#18181b', '#991b1b', 0.05);
      tubeSeg(g, c, 0.82, '#991b1b', (g, c, w) => C(g, -0.32, 0, 0.18, '#f8fafc'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#991b1b', '#18181b')
  },
  {
    name: 'Werewolf Full-Moon', cat: R13, c: ['#334155', '#94a3b8', '#fde047'], fx: 'mist',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#475569', earCol: '#334155', earIn: '#fca5a5', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#fde047' });
      // Glowing silver full-moon halo behind howling wolf!
      C(g, -0.45, 0, 1.32, null, 'rgba(253,224,71,0.45)', 0.08);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#334155', (g, c, w) => {
        perOv(g, c, 0.5, 0, (g, x) => L(g, [x - 0.1, -w * 0.6, x + 0.15, 0, x - 0.1, w * 0.6], '#94a3b8', 0.08));
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#334155', '#94a3b8')
  },
  {
    name: 'Lich Crown-Soul', cat: R13, c: ['#1e293b', '#10b981', '#a7f3d0'], fx: 'runes',
    head(g, c) {
      // Jagged iron necromancer crown + hollow skull + soul flame eyes
      for (let k = -2; k <= 2; k++) P(g, [-0.4, k * 0.25 - 0.1, -1.28, k * 0.35, -0.4, k * 0.25 + 0.1], '#1e293b', '#10b981', 0.04);
      E(g, 0.1, 0, 0.96, 0.85, 0, '#cbd5e1', '#1e293b', 0.07);
      RR(g, 0.9, 0, 0.36, 0.58, 0.08, '#94a3b8', '#1e293b', 0.04);
      eyePair(g, c, 'socket', { ex: 0.32, ey: 0.42, er: 0.25, col: '#10b981' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#1e293b', (g, c, w) => {
        const pu = 0.75 + 0.25 * Math.sin(c.t * 6 - c.i);
        C(g, -0.32, 0, 0.22 * pu, '#10b981');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#10b981', '#a7f3d0')
  },
  {
    name: 'Phantasm Lantern', cat: R13, c: ['#0f172a', '#38bdf8', '#a5f3fc'], fx: 'fireflies',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.48, 0.22, '#0f172a', '#38bdf8', 0.08);
      const fl = 0.8 + 0.22 * Math.sin(c.t * 9);
      C(g, 0, 0, 0.58 * fl, '#a5f3fc');
      eyePair(g, c, 'socket', { ex: 0.25, ey: 0.36, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      if (c.i % 2 === 1) {
        RR(g, -0.32, 0, 0.62, 1.25, 0.14, '#0f172a', '#38bdf8', 0.06);
        C(g, -0.32, 0, 0.28, '#a5f3fc');
      } else {
        tubeSeg(g, c, 0.52, '#38bdf8');
      }
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#38bdf8', '#a5f3fc')
  },
  {
    name: 'Plague Doctor-Beak', cat: R13, c: ['#18181b', '#4d7c0f', '#bef264'], fx: 'spores',
    head(g, c) {
      // Wide-brimmed dark leather hat + iconic curved white plague mask beak!
      E(g, -0.25, 0, 0.82, 1.38, 0, '#18181b', '#4d7c0f', 0.06);
      P(g, [0.1, -0.42, 1.85, 0, 0.1, 0.42], '#fef3c7', '#18181b', 0.06);
      eyePair(g, c, 'glow', { ex: 0.25, ey: 0.44, er: 0.22, col: '#bef264' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#18181b', (g, c, w) => C(g, -0.32, 0, 0.18, '#bef264'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#4d7c0f', '#bef264')
  },
  {
    name: 'Cursed Grimoire', cat: R13, c: ['#451a03', '#7c3aed', '#fde047'], fx: 'runes',
    head(g, c) {
      RR(g, 0, 0, 1.68, 1.85, 0.14, '#451a03', '#fde047', 0.09);
      // Giant central blinking cyclops monster eye on book cover!
      const look = Math.sin(c.t * 3) * 0.2;
      C(g, 0.1, 0, 0.48, '#fde047', '#18181b', 0.06);
      E(g, 0.1 + look, 0, 0.14, 0.36, 0, '#7c3aed');
      C(g, 0.1 + look, 0, 0.08, '#09090b');
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.5) * 0.2;
      RR(g, -0.32, 0, 0.58, 1.4, 0.08, '#f8fafc', '#451a03', 0.06);
      L(g, [-0.45, -0.4 + fl, -0.15, 0.4 + fl], '#7c3aed', 0.08);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#7c3aed', '#fde047')
  },
  {
    name: 'Bone Reaper-Scythe', cat: R13, c: ['#09090b', '#e2e8f0', '#38bdf8'], fx: 'mist',
    head(g, c) {
      E(g, -0.05, 0, 0.96, 0.9, 0, '#09090b', '#38bdf8', 0.06);
      E(g, 0.15, 0, 0.65, 0.62, 0, '#e2e8f0');
      eyePair(g, c, 'socket', { ex: 0.3, ey: 0.34, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.78, '#09090b', (g, c, w) => RR(g, -0.32, 0, 0.3, w * 1.6, 0.08, '#e2e8f0'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#38bdf8', '#e2e8f0')
  },
  {
    name: 'Shadow Mimic', cat: R13, c: ['#451a03', '#7e22ce', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      RR(g, 0, 0, 1.68, 1.62, 0.18, '#78350f', '#fbbf24', 0.09);
      // Giant serrated treasure-chest teeth & curling purple tongue!
      for (let k = -2; k <= 2; k++) P(g, [0.78, k * 0.26 - 0.08, 1.15, k * 0.24, 0.78, k * 0.26 + 0.08], '#f8fafc');
      L(g, [0.95, 0, 1.65, Math.sin(c.t * 8) * 0.3], '#7e22ce', 0.14);
      eyePair(g, c, 'glow', { ex: 0.15, ey: 0.44, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#451a03', (g, c, w) => {
        RR(g, -0.32, 0, 0.2, w * 1.9, 0.04, '#fbbf24');
        C(g, -0.32, 0, 0.18, '#7e22ce');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#7e22ce', '#fbbf24')
  },
  {
    name: 'Blight Mushroom', cat: R13, c: ['#4c1d95', '#a855f7', '#bef264'], fx: 'spores',
    head(g, c) {
      E(g, 0, 0, 0.96, 1.05, 0, '#4c1d95', '#bef264', 0.06);
      C(g, -0.25, -0.45, 0.24, '#bef264'); C(g, -0.35, 0.42, 0.2, '#a855f7');
      eyePair(g, c, 'socket', { ex: 0.35, ey: 0.38, er: 0.22, col: '#bef264' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#4c1d95', (g, c, w) => C(g, -0.32, (c.i % 2 ? -0.3 : 0.3) * w, 0.2, '#bef264'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#a855f7', '#bef264')
  },
  {
    name: 'Cursed Mirror', cat: R13, c: ['#312e81', '#cbd5e1', '#a855f7'], fx: 'crystals',
    head(g, c) {
      E(g, 0, 0, 1.08, 0.92, 0, '#a855f7', '#fbbf24', 0.1);
      E(g, 0, 0, 0.82, 0.68, 0, '#cbd5e1');
      L(g, [-0.5, -0.4, 0.2, 0.2, -0.2, 0.5], '#1e1b4b', 0.06);
      eyePair(g, c, 'spiral', { ex: 0.25, ey: 0.34, er: 0.2, col: '#7c3aed' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.6, 1.4, 0.1, '#cbd5e1', '#a855f7', 0.07);
      L(g, [-0.55, -0.4, -0.1, 0.4], '#312e81', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#cbd5e1', '#a855f7')
  },
  {
    name: 'Haunted Candelabra', cat: R13, c: ['#18181b', '#f8fafc', '#38bdf8'], fx: 'ember',
    head(g, c) {
      // Three flickering ghost-blue candle flames atop iron candelabra!
      for (let k = -1; k <= 1; k++) {
        RR(g, 0.15, k * 0.55, 0.95, 0.28, 0.06, '#f8fafc', '#18181b', 0.04);
        const fl = 1 + 0.22 * Math.sin(c.t * 14 + k);
        P(g, [0.62, k * 0.55 - 0.14, 1.25 * fl, k * 0.55, 0.62, k * 0.55 + 0.14], '#38bdf8');
      }
      RR(g, -0.45, 0, 0.45, 1.42, 0.12, '#18181b', '#64748b', 0.05);
      eyePair(g, c, 'glow', { ex: 0.12, ey: 0.32, er: 0.18, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#18181b', (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, '#f8fafc'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#38bdf8', '#f8fafc')
  },
  {
    name: 'Crypt Wraith', cat: R13, c: ['#1e1b4b', '#60a5fa', '#e0f2fe'], fx: 'mist',
    head(g, c) {
      P(g, [-0.95, -0.9, 0.45, -0.82, 1.15, 0, 0.45, 0.82, -0.95, 0.9], '#1e1b4b', '#60a5fa', 0.06);
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.38, er: 0.24, col: '#e0f2fe' });
    },
    seg(g, c) {
      const dr = Math.sin(c.t * 4 - c.i * 0.4) * 0.22;
      tubeSeg(g, c, 0.82, 'rgba(30,27,75,0.72)', (g, c, w) => L(g, [-0.66, dr, 0.04, -dr], '#60a5fa', 0.12));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#60a5fa', '#e0f2fe')
  },
  {
    name: 'Dullahan Headless', cat: R13, c: ['#0f172a', '#f97316', '#fde047'], fx: 'ember',
    head(g, c) {
      // Glowing carved Jack-o'-lantern head held aloft on spectral collar!
      C(g, 0.1, 0, 0.98, '#f97316', '#7c2d12', 0.07);
      for (let k = -1; k <= 1; k++) L(g, [-0.7, k * 0.35, 0.7, k * 0.35], '#c2410c', 0.06);
      eyePair(g, c, 'flame', { ex: 0.34, ey: 0.38, er: 0.24, col: '#fde047' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#0f172a', (g, c, w) => RR(g, -0.32, 0, 0.3, w * 1.9, 0.06, '#475569', '#f97316', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Bloody Baron', cat: R13, c: ['#450a0a', '#dc2626', '#94a3b8'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'boar', horns: 'bull', hornCol: '#94a3b8', col: '#450a0a', muzzle: 'fang_jaw', eyeStyle: 'fierce', eyeCol: '#dc2626' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#450a0a', (g, c, w) => RR(g, -0.32, 0, 0.38, w * 1.95, 0.06, '#94a3b8', '#dc2626', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#450a0a')
  },
  {
    name: 'Raven Omen-Eye', cat: R13, c: ['#09090b', '#334155', '#ef4444'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', col: '#09090b', crestCol: '#334155', muzzle: 'dagger_beak', beakCol: '#18181b', eyeStyle: 'glow', ex: 0.35, ey: 0.42, er: 0.24, eyeCol: '#ef4444' });
      C(g, -0.1, 0, 0.22, '#ef4444', '#fff', 0.03); // Omen third eye!
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.35;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.6, 0.05, sd * 0.6, -0.45, sd * (1.72 + fl)], '#09090b', '#334155', 0.05);
      tubeSeg(g, c, 0.86, '#09090b', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#ef4444', 0.08));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#09090b', '#ef4444')
  },
  {
    name: 'Wicked Scarecrow', cat: R13, c: ['#78350f', '#f97316', '#fde047'], fx: 'bats',
    head(g, c) {
      // Burlap sack head + crooked witch/farm hat + stitched X eyes!
      E(g, 0, 0, 0.96, 0.9, 0, '#d97706', '#78350f', 0.07);
      P(g, [-0.45, -1.25, -0.45, 1.25, -1.15, 0], '#78350f', '#451a03', 0.06);
      for (const sd of [-1, 1]) { L(g, [0.2, sd * 0.24, 0.55, sd * 0.52], '#fde047', 0.09); L(g, [0.55, sd * 0.24, 0.2, sd * 0.52], '#fde047', 0.09); }
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#d97706', (g, c, w) => {
        L(g, [-0.66, -w * 0.4, 0.04, w * 0.4], '#78350f', 0.09);
        for (const sd of [-1, 1]) L(g, [-0.32, sd * w, -0.45, sd * (w + 0.35)], '#fde047', 0.07);
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#fde047', '#78350f')
  },
  {
    name: 'Swamp Bog-Monster', cat: R13, c: ['#14532d', '#3f6212', '#facc15'], fx: 'bubble',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#3f6212', muzzle: 'fang_jaw', eyeStyle: 'glow', ex: 0.25, ey: 0.48, er: 0.24, eyeCol: '#facc15' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#14532d', (g, c, w) => {
        C(g, -0.32, Math.sin(c.i) * 0.35, 0.24, '#3f6212');
        C(g, -0.2, -0.3, 0.14, '#facc15');
      });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#14532d', '#3f6212')
  },
  {
    name: 'Nether Imp-Grin', cat: R13, c: ['#991b1b', '#ef4444', '#facc15'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', ears: 'bat', horns: 'bull', hornCol: '#18181b', col: '#dc2626', muzzle: 'fang_jaw', eyeStyle: 'fierce', eyeCol: '#facc15' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, '#991b1b', (g, c, w) => P(g, [-0.5, 0, -0.2, -w * 0.5, 0, 0, -0.2, w * 0.5], '#facc15'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#facc15')
  },
  {
    name: 'Clockwork Doll', cat: R13, c: ['#f8fafc', '#4c1d95', '#fbbf24'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 0.96, '#f8fafc', '#4c1d95', 0.07);
      // Cracked porcelain cheek + golden wind-up key!
      L(g, [-0.1, 0.2, 0.4, 0.55], '#18181b', 0.05);
      RR(g, -1.05, 0, 0.42, 0.22, 0.05, '#fbbf24', '#78350f', 0.04);
      eyePair(g, c, 'spiral', { ex: 0.35, ey: 0.38, er: 0.24, col: '#4c1d95' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#4c1d95', (g, c, w) => C(g, -0.32, 0, 0.24, '#f8fafc', '#fbbf24', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f8fafc', '#fbbf24')
  },
  {
    name: 'Spectral Knight', cat: R13, c: ['#0f766e', '#5eead4', '#f0fdfa'], fx: 'mist',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.54, 0.26, 'rgba(15,118,110,0.8)', '#5eead4', 0.07);
      // Knight T-visor slit glowing ghostly teal!
      RR(g, 0.45, 0, 0.24, 1.05, 0.06, '#5eead4');
      RR(g, 0.2, 0, 0.65, 0.22, 0.06, '#5eead4');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, 'rgba(15,118,110,0.75)', (g, c, w) => RR(g, -0.32, 0, 0.38, w * 1.85, 0.08, 'rgba(94,234,212,0.5)'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#5eead4', '#0f766e')
  },
  {
    name: 'Voodoo Pin-Doll', cat: R13, c: ['#78350f', '#a855f7', '#f43f5e'], fx: 'runes',
    head(g, c) {
      C(g, 0, 0, 0.96, '#d97706', '#78350f', 0.07);
      // Mismatched button eye + X-stitch eye!
      C(g, 0.35, -0.38, 0.26, '#a855f7', '#fff', 0.04);
      L(g, [0.18, 0.22, 0.52, 0.54], '#f43f5e', 0.1); L(g, [0.52, 0.22, 0.18, 0.54], '#f43f5e', 0.1);
      // Pins sticking out!
      for (const sd of [-1, 1]) { L(g, [-0.5, sd * 0.7, -0.95, sd * 1.15], '#cbd5e1', 0.06); C(g, -0.95, sd * 1.15, 0.12, '#f43f5e'); }
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#d97706', (g, c, w) => heartP(g, -0.32, 0, 0.3, -PI / 2, '#f43f5e'), {
        back(g, c, w) { if (c.i % 3 === 1) { L(g, [-0.3, w, -0.3, w + 0.48], '#cbd5e1', 0.05); C(g, -0.3, w + 0.48, 0.12, '#a855f7'); } }
      });
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#78350f', '#f43f5e')
  },
  {
    name: 'Witch Broom-Hex', cat: R13, c: ['#312e81', '#22c55e', '#facc15'], fx: 'stars',
    head(g, c) {
      // Pointed witch hat + glowing green witch face!
      C(g, 0.15, 0, 0.88, '#22c55e', '#14532d', 0.06);
      P(g, [-0.35, -1.25, -0.35, 1.25, -1.25, 0], '#312e81', '#facc15', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.36, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.58, '#78350f', (g, c, w) => STAR(g, -0.32, 0, 5, 0.24, 0.1, c.t, '#facc15'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#d97706', '#facc15')
  },
  {
    name: 'Spider Queen-Web', cat: R13, c: ['#09090b', '#dc2626', '#e2e8f0'], fx: 'bats',
    head(g, c) {
      E(g, 0, 0, 0.96, 0.88, 0, '#09090b', '#dc2626', 0.07);
      // Red hourglass emblem!
      P(g, [-0.45, -0.25, -0.1, 0, -0.45, 0.25], '#dc2626'); P(g, [0.15, -0.25, -0.1, 0, 0.15, 0.25], '#dc2626');
      eyePair(g, c, 'glow', { ex: 0.45, ey: 0.32, er: 0.22, col: '#dc2626' });
      eyePair(g, c, 'glow', { ex: 0.22, ey: 0.56, er: 0.12, col: '#dc2626' });
    },
    seg(g, c) {
      const step = Math.sin(c.t * 10 + c.i) * 0.22;
      for (const sd of [-1, 1]) L(g, [-0.3, sd * 0.55, -0.1 + step, sd * 1.38], '#09090b', 0.1);
      C(g, -0.32, 0, 0.58, '#09090b', '#e2e8f0', 0.05);
      C(g, -0.32, 0, 0.2, '#dc2626');
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#09090b', '#dc2626')
  },
  {
    name: 'Gargoyle Blood-Moon', cat: R13, c: ['#27272a', '#dc2626', '#f87171'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', ears: 'bat', horns: 'dragon', hornCol: '#dc2626', col: '#27272a', muzzle: 'fang_jaw', eyeStyle: 'glow', eyeCol: '#f87171' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#27272a', (g, c, w) => L(g, [-0.6, -w * 0.4, -0.1, 0, -0.5, w * 0.5], '#dc2626', 0.09));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#27272a')
  },
  {
    name: 'Phantom Train-Ghost', cat: R13, c: ['#0f172a', '#22d3ee', '#e0f2fe'], fx: 'smoke',
    head(g, c) {
      // Spectral locomotive cowcatcher + glowing cyan headlamp!
      P(g, [-0.85, -0.82, 0.65, -0.78, 1.48, 0, 0.65, 0.78, -0.85, 0.82], '#0f172a', '#22d3ee', 0.07);
      C(g, 0.85, 0, 0.32, '#e0f2fe', '#22d3ee', 0.05);
      eyePair(g, c, 'glow', { ex: 0.15, ey: 0.48, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.64, 1.38, 0.12, 'rgba(15,23,42,0.85)', '#22d3ee', 0.06);
      RR(g, -0.32, 0, 0.36, 0.88, 0.06, '#e0f2fe');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#22d3ee', '#e0f2fe')
  },

  // ===================== REALM 14: PREHISTORIC FOSSILS (25) =====================
  {
    name: 'T-Rex Jaw-Bone', cat: R14, c: ['#fef3c7', '#d6d3d1', '#f59e0b'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#fef3c7', dk: '#78350f', eyeStyle: 'socket', ex: 0.15, ey: 0.48, er: 0.24, eyeCol: '#f59e0b' });
    },
    seg(g, c) {
      // Fossilized ivory vertebrae spine & ribs!
      L(g, [-0.66, 0, 0.04, 0], '#fef3c7', 0.26);
      if (c.i % 2 === 1) for (const sd of [-1, 1]) L(g, [-0.32, 0, -0.45, sd * 0.92], '#fef3c7', 0.12);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#fef3c7', '#78350f')
  },
  {
    name: 'Triceratops Frill', cat: R14, c: ['#57534e', '#78716c', '#fbbf24'], fx: 'sand',
    head(g, c) {
      // Bony neck frill shield + 3 unmistakable brow/nasal horns!
      E(g, -0.42, 0, 0.65, 1.38, 0, '#78716c', '#fbbf24', 0.07);
      P(g, [-0.3, -0.68, 0.85, -0.58, 1.38, 0, 0.85, 0.58, -0.3, 0.68], '#57534e', '#292524', 0.06);
      for (const sd of [-1, 1]) P(g, [0.35, sd * 0.42, 1.55, sd * 0.58, 0.45, sd * 0.2], '#fef3c7', '#78350f', 0.04);
      P(g, [1.1, -0.12, 1.75, 0, 1.1, 0.12], '#fef3c7', '#78350f', 0.04);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.4, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#57534e', (g, c, w) => RR(g, -0.32, 0, 0.34, w * 1.9, 0.08, '#78716c', '#fbbf24', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#57534e', '#fbbf24')
  },
  {
    name: 'Stegosaurus Plate', cat: R14, c: ['#3f6212', '#dc2626', '#a3e635'], fx: 'leaves',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', col: '#3f6212', eyeStyle: 'round', ex: 0.35, ey: 0.42, er: 0.2, eyeCol: '#a3e635' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#3f6212', (g, c, w) => {
        // Large diamond dorsal stegosaurus plates along back!
        P(g, [-0.55, 0, -0.32, -0.78, -0.08, 0, -0.32, 0.78], c.i % 2 ? '#dc2626' : '#a3e635', '#1a2e05', 0.05);
      });
    },
    tail: (g, c) => {
      // Classic 4-spike thagomizer!
      for (const sd of [-1, 1]) {
        P(g, [0.1, sd * 0.2, -0.45, sd * 1.05, -0.15, sd * 0.1], '#fef3c7', '#3f6212', 0.04);
        P(g, [-0.35, sd * 0.2, -0.95, sd * 0.95, -0.55, sd * 0.1], '#fef3c7', '#3f6212', 0.04);
      }
      tailTip(g, c, 'taper', '#3f6212', '#dc2626');
    }
  },
  {
    name: 'Velociraptor Feather', cat: R14, c: ['#9a3412', '#f97316', '#fde047'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#9a3412', crestCol: '#f97316', eyeStyle: 'slit', eyeCol: '#fde047' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 8 - c.i * 0.5) * 0.24;
      tubeSeg(g, c, 0.86, '#9a3412', (g, c, w) => RR(g, -0.32, 0, 0.28, w * 1.8, 0.05, '#f97316'), {
        back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.45, sd * w, 0.05, sd * w, -0.4, sd * (w + 0.58 + fl)], '#fde047', '#9a3412', 0.04); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f97316', '#fde047')
  },
  {
    name: 'Ankylosaur Club', cat: R14, c: ['#44403c', '#a8a29e', '#f59e0b'], fx: 'shockwave',
    head(g, c) {
      RR(g, 0.05, 0, 1.75, 1.62, 0.36, '#44403c', '#f59e0b', 0.08);
      for (const sd of [-1, 1]) P(g, [-0.4, sd * 0.72, -1.05, sd * 1.15, -0.1, sd * 0.88], '#a8a29e');
      eyePair(g, c, 'fierce', { ex: 0.42, ey: 0.46, er: 0.2, col: '#f59e0b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#44403c', (g, c, w) => RR(g, -0.32, 0, 0.48, w * 1.9, 0.1, '#a8a29e', '#1c1917', 0.05));
    },
    tail(g, c) {
      const sw = Math.sin(c.t * 6) * 0.25;
      L(g, [0.4, 0, -0.45, sw], '#44403c', 0.22);
      E(g, -0.78, sw * 1.2, 0.55, 0.65, sw, '#a8a29e', '#f59e0b', 0.07);
    }
  },
  {
    name: 'Pterodactyl Wing', cat: R14, c: ['#78350f', '#d97706', '#fef3c7'], fx: 'feathers',
    head(g, c) {
      // Swept-back cranial crest + long pointed pterosaur beak!
      P(g, [-1.45, -0.12, -0.1, -0.68, 1.68, 0, -0.1, 0.68, -0.65, 0.35], '#d97706', '#78350f', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.25, ey: 0.36, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.36;
      if (c.i === 2 || c.i === 3) for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.5, 0.1, sd * 0.5, -0.4, sd * (2.05 + fl)], '#d97706', '#78350f', 0.05);
      tubeSeg(g, c, 0.78, '#78350f');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#fef3c7')
  },
  {
    name: 'Sabretooth Fang', cat: R14, c: ['#b45309', '#fef3c7', '#38bdf8'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', ears: 'cat', col: '#b45309', muzzle: 'tusk_jaw', muzCol: '#fef3c7', eyeStyle: 'fierce', eyeCol: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#b45309', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#fef3c7', 0.18));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#b45309', '#fef3c7')
  },
  {
    name: 'Woolly Mammoth', cat: R14, c: ['#78350f', '#fef3c7', '#e0f2fe'], fx: 'snow',
    head(g, c) {
      E(g, 0, 0, 1.06, 0.98, 0, '#78350f', '#451a03', 0.07);
      // Curved ivory tusks + swinging trunk!
      for (const sd of [-1, 1]) {
        g.beginPath(); g.moveTo(0.45, sd * 0.55); g.quadraticCurveTo(1.55, sd * 1.1, 1.85, sd * 0.35);
        g.strokeStyle = '#fef3c7'; g.lineWidth = 0.2; g.lineCap = 'round'; g.stroke();
      }
      L(g, [0.75, 0, 1.45, Math.sin(c.t * 4) * 0.28], '#78350f', 0.26);
      eyePair(g, c, 'happy', { ex: 0.35, ey: 0.42, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.98, '#78350f', (g, c, w) => L(g, [-0.55, -w * 0.7, -0.1, w * 0.7], '#92400e', 0.14));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#78350f', '#e0f2fe')
  },
  {
    name: 'Ammonite Gold-Shell', cat: R14, c: ['#92400e', '#fbbf24', '#fef3c7'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fbbf24', '#78350f', 0.07);
      for (let k = 0; k < 8; k++) { const a = k * PI / 4 + c.t; L(g, [0, 0, Math.cos(a) * 0.92, Math.sin(a) * 0.92], '#92400e', 0.06); }
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.72, '#fbbf24', '#78350f', 0.06);
      C(g, -0.32, 0, 0.4, null, '#fef3c7', 0.07);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fbbf24', '#92400e')
  },
  {
    name: 'Trilobite Slate', cat: R14, c: ['#334155', '#64748b', '#94a3b8'], fx: 'bubble',
    head(g, c) {
      g.beginPath(); g.arc(0.1, 0, 1.02, -PI / 2, PI / 2); g.closePath();
      g.fillStyle = '#334155'; g.fill(); g.strokeStyle = '#94a3b8'; g.lineWidth = 0.07; g.stroke();
      E(g, 0.1, 0, 0.52, 0.34, 0, '#64748b');
      eyePair(g, c, 'bug', { ex: 0.3, ey: 0.56, er: 0.2, col: '#94a3b8' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.48, 0.16, '#334155', '#94a3b8', 0.05);
      RR(g, -0.32, 0, 0.42, 0.52, 0.08, '#64748b');
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#334155', '#94a3b8')
  },
  {
    name: 'Spinosaurus Sail', cat: R14, c: ['#0f766e', '#f97316', '#fde047'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#0f766e', eyeStyle: 'fierce', eyeCol: '#fde047' });
    },
    seg(g, c) {
      const sail = Math.sin((c.i / c.n) * PI) * 0.72;
      tubeSeg(g, c, 0.88, '#0f766e', (g, c, w) => C(g, -0.32, 0, 0.2, '#fde047'), {
        back(g, c, w) { if (sail > 0.1) RR(g, -0.32, -w - sail * 0.4, 0.68, sail, 0.1, '#f97316', '#042f2e', 0.04); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#f97316', '#0f766e')
  },
  {
    name: 'Parasaurolophus Crest', cat: R14, c: ['#0284c7', '#2dd4bf', '#fef08a'], fx: 'shockwave',
    head(g, c) {
      // Iconic sweeping tubular acoustic crest extending far back!
      P(g, [-1.58, -0.22, -0.1, -0.58, 1.25, -0.2, 1.25, 0.2, -0.1, 0.58], '#0284c7', '#0c4a6e', 0.06);
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.38, er: 0.22, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#0284c7', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#2dd4bf', 0.2));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#0284c7', '#2dd4bf')
  },
  {
    name: 'Mosasaurus Deep', cat: R14, c: ['#1e3a8a', '#0284c7', '#a5f3fc'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', col: '#1e3a8a', eyeStyle: 'fierce', eyeCol: '#a5f3fc' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.26;
      tubeSeg(g, c, 0.9, '#1e3a8a', (g, c, w) => {
        g.fillStyle = '#a5f3fc'; g.fillRect(-0.66, w * 0.25, 0.7, w * 0.75);
      }, { back(g, c, w) { if (c.i === 2 || c.i === 6) for (const sd of [-1, 1]) E(g, -0.35, sd * (w + 0.45 + fl), 0.35, 0.24, sd * 0.5, '#0284c7', '#0f172a', 0.04); } });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#1e3a8a', '#a5f3fc')
  },
  {
    name: 'Plesiosaur Longneck', cat: R14, c: ['#0369a1', '#38bdf8', '#e0f2fe'], fx: 'bubble',
    head(g, c) {
      E(g, 0.1, 0, 0.95, 0.72, 0, '#0369a1', '#e0f2fe', 0.06);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.36, er: 0.22 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 5 - c.i * 0.3) * 0.32;
      if (c.i === 5 || c.i === 10) for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.45, 0.1, sd * 0.45, -0.4, sd * (1.75 + fl)], '#38bdf8', '#0369a1', 0.05);
      tubeSeg(g, c, c.i < 5 ? 0.62 : 0.92, '#0369a1', (g, c, w) => C(g, -0.32, 0, 0.16, '#e0f2fe'));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#0369a1', '#38bdf8')
  },
  {
    name: 'Archaeopteryx Plume', cat: R14, c: ['#1e293b', '#2563eb', '#facc15'], fx: 'feathers',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', col: '#1e293b', crestCol: '#facc15', muzzle: 'dagger_beak', beakCol: '#facc15', eyeStyle: 'fierce', eyeCol: '#38bdf8' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 7 - c.i * 0.4) * 0.34;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) E(g, -0.3, sd * (1.15 + fl * 0.4), 0.34, 0.62, sd * 0.2, '#2563eb', '#facc15', 0.04);
      tubeSeg(g, c, 0.82, '#1e293b');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#2563eb', '#facc15')
  },
  {
    name: 'Dilophosaur Frill', cat: R14, c: ['#15803d', '#bef264', '#ef4444'], fx: 'spores',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', frill: '#ef4444', frillIn: '#bef264', col: '#15803d', tongue: '#bef264', eyeStyle: 'fierce', eyeCol: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#15803d', (g, c, w) => C(g, -0.32, 0, 0.22, '#ef4444', '#bef264', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#15803d', '#ef4444')
  },
  {
    name: 'Dunkleosteus Armor', cat: R14, c: ['#334155', '#94a3b8', '#fbbf24'], fx: 'sand',
    head(g, c) {
      // Heavy bone-plated Devonian armored predator head!
      RR(g, 0.05, 0, 1.85, 1.56, 0.32, '#334155', '#fbbf24', 0.08);
      for (const sd of [-1, 1]) P(g, [0.85, sd * 0.15, 1.35, sd * 0.38, 0.85, sd * 0.55], '#fef3c7');
      eyePair(g, c, 'fierce', { ex: 0.42, ey: 0.44, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#334155', (g, c, w) => RR(g, -0.32, 0, 0.4, w * 1.9, 0.08, '#94a3b8'));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#334155', '#fbbf24')
  },
  {
    name: 'Tar Pit-Bubbler', cat: R14, c: ['#09090b', '#27272a', '#f97316'], fx: 'ink',
    head(g, c) {
      C(g, 0, 0, 0.98, '#09090b', '#f97316', 0.07);
      const b = 0.2 + ((c.t * 1.3) % 1) * 0.55;
      C(g, -0.2, 0, b, null, '#f97316', 0.05);
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.38, er: 0.22, col: '#f97316' });
    },
    seg(g, c) {
      const pu = 0.85 + 0.18 * Math.sin(c.t * 6 + c.i);
      tubeSeg(g, c, 0.88 * pu, '#09090b', (g, c, w) => C(g, -0.32, Math.sin(c.i) * 0.28, 0.2, '#27272a', '#f97316', 0.03));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#09090b', '#f97316')
  },
  {
    name: 'Amber Mosquito', cat: R14, c: ['#d97706', '#fbbf24', '#fef3c7'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fbbf24', '#92400e', 0.07);
      // Fossilized mosquito silhouette trapped inside glowing amber dome!
      E(g, 0, 0, 0.42, 0.18, 0.4, '#18181b');
      L(g, [0, 0, 0.65, 0.35], '#18181b', 0.04);
      sheen(g, -0.25, -0.35, 0.36, 0.16, 0.55);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, '#fbbf24', '#b45309', 0.06);
      if (c.i % 2) C(g, -0.32, 0, 0.22, '#18181b');
      sheen(g, -0.2, -0.25, 0.22, 0.12, 0.55);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#92400e')
  },
  {
    name: 'Fossil Ribcage', cat: R14, c: ['#f5f5f4', '#292524', '#a8a29e'], fx: 'mist',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.88, 0, '#f5f5f4', '#292524', 0.08);
      eyePair(g, c, 'socket', { ex: 0.35, ey: 0.4, er: 0.25, col: '#f5f5f4' });
    },
    seg(g, c) {
      for (const sd of [-1, 1]) E(g, -0.32, sd * 0.45, 0.22, 0.42, sd * 0.25, '#f5f5f4', '#292524', 0.05);
      L(g, [-0.66, 0, 0.04, 0], '#a8a29e', 0.18);
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#f5f5f4', '#292524')
  },
  {
    name: 'Brachiosaur Canopy', cat: R14, c: ['#3f6212', '#65a30d', '#bef264'], fx: 'leaves',
    head(g, c) {
      E(g, 0.08, 0, 1.0, 0.85, 0, '#65a30d', '#1a2e05', 0.06);
      E(g, -0.1, -0.55, 0.55, 0.32, -0.2, '#3f6212');
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.22, col: '#bef264' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#65a30d', (g, c, w) => C(g, -0.32, (c.i % 2 ? -0.35 : 0.35) * w, 0.24, '#3f6212'));
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#65a30d', '#bef264')
  },
  {
    name: 'Carnotaurus Horn', cat: R14, c: ['#991b1b', '#dc2626', '#fbbf24'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'croc', horns: 'bull', hornCol: '#fbbf24', col: '#991b1b', eyeStyle: 'fierce', eyeCol: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#991b1b', (g, c, w) => RR(g, -0.32, 0, 0.28, w * 1.9, 0.04, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fbbf24')
  },
  {
    name: 'Dimetrodon Fin', cat: R14, c: ['#b91c1c', '#f59e0b', '#fef08a'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'lizard', col: '#b91c1c', muzzle: 'fang_jaw', eyeStyle: 'fierce', eyeCol: '#fef08a' });
    },
    seg(g, c) {
      const sail = Math.sin((c.i / c.n) * PI) * 0.65;
      tubeSeg(g, c, 0.88, '#b91c1c', (g, c, w) => {
        if (sail > 0.1) L(g, [-0.32, -w, -0.32, -w - sail], '#fef08a', 0.12);
      }, { back(g, c, w) { if (sail > 0.1) RR(g, -0.32, -w - sail * 0.4, 0.68, sail, 0.08, '#f59e0b'); } });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#b91c1c', '#f59e0b')
  },
  {
    name: 'Cave Painting-Ochre', cat: R14, c: ['#d6d3d1', '#9a3412', '#1c1917'], fx: 'ember',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.92, 0, '#d6d3d1', '#9a3412', 0.08);
      L(g, [-0.5, -0.4, 0.2, 0.4], '#9a3412', 0.1);
      eyePair(g, c, 'round', { ex: 0.36, ey: 0.38, er: 0.2, col: '#1c1917' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#d6d3d1', (g, c, w) => {
        if (c.i % 2) E(g, -0.32, 0, 0.32, w * 0.45, 0, '#9a3412');
        else L(g, [-0.5, -w * 0.5, -0.1, w * 0.5], '#1c1917', 0.09);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#9a3412', '#d6d3d1')
  },
  {
    name: 'Ice Age Glacier-Tooth', cat: R14, c: ['#0ea5e9', '#bae6fd', '#ffffff'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', ears: 'cat', col: '#bae6fd', muzzle: 'tusk_jaw', muzCol: '#ffffff', eyeStyle: 'glow', eyeCol: '#0ea5e9' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#bae6fd', (g, c, w) => P(g, [-0.55, 0, -0.32, -w * 0.6, -0.08, 0, -0.32, w * 0.6], '#ffffff', '#0ea5e9', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#bae6fd', '#0ea5e9')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_15_16 = (() => {

const R15 = 'Steampunk Clockwork';
const R16 = 'Gemstones Alchemy';

const SPECS = [
  // ===================== REALM 15: STEAMPUNK CLOCKWORK (25) =====================
  {
    name: 'Brass Automaton', cat: R15, c: ['#b45309', '#f59e0b', '#fef3c7'], fx: 'smoke',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.58, 0.26, '#b45309', '#451a03', 0.08);
      // Riveted brass plates + monocle gear lens!
      C(g, 0.32, -0.4, 0.36, '#09090b', '#f59e0b', 0.07);
      STAR(g, -0.35, 0.42, 6, 0.38, 0.25, c.t * 2, '#f59e0b');
      eyePair(g, c, 'robot', { ex: 0.34, ey: 0.4, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      const rot = c.t * 2.5 * (c.i % 2 ? 1 : -1);
      RR(g, -0.32, 0, 0.62, 1.44, 0.14, '#b45309', '#451a03', 0.06);
      g.save(); g.translate(-0.32, 0); g.rotate(rot);
      STAR(g, 0, 0, 6, 0.42, 0.28, 0, '#f59e0b', '#451a03', 0.04);
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#b45309', '#fef3c7')
  },
  {
    name: 'Pocket Watch-Gear', cat: R15, c: ['#d97706', '#fef3c7', '#dc2626'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fef3c7', '#d97706', 0.1);
      RR(g, -1.08, 0, 0.34, 0.36, 0.08, '#d97706');
      L(g, [0, 0, Math.cos(c.t * 2) * 0.65, Math.sin(c.t * 2) * 0.65], '#18181b', 0.07);
      L(g, [0, 0, Math.cos(c.t * 10) * 0.78, Math.sin(c.t * 10) * 0.78], '#dc2626', 0.04);
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.38, er: 0.16, col: '#d97706' });
    },
    seg(g, c) {
      g.save(); g.translate(-0.32, 0); g.rotate(c.t * 3 * (c.i % 2 ? 1 : -1));
      STAR(g, 0, 0, 8, 0.7, 0.54, 0, '#d97706', '#78350f', 0.05);
      C(g, 0, 0, 0.25, '#fef3c7');
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#fef3c7')
  },
  {
    name: 'Zeppelin Dirigible', cat: R15, c: ['#94a3b8', '#b45309', '#e2e8f0'], fx: 'mist',
    head(g, c) {
      E(g, 0.1, 0, 1.18, 0.88, 0, '#94a3b8', '#334155', 0.07);
      for (let k = -1; k <= 1; k++) L(g, [-0.7, k * 0.3, 0.9, k * 0.22], '#b45309', 0.07);
      eyePair(g, c, 'sunglass', { ex: 0.42, ey: 0.36, er: 0.2, col: '#b45309' });
    },
    seg(g, c) {
      const rot = Math.sin(c.t * 16 + c.i) * 0.5;
      tubeSeg(g, c, 0.88, '#94a3b8', (g, c, w) => RR(g, -0.32, 0, 0.22, w * 1.9, 0.04, '#b45309'), {
        back(g, c, w) { if (c.i % 4 === 1) for (const sd of [-1, 1]) L(g, [-0.32, sd * w, -0.32, sd * (w + 0.55 * rot)], '#e2e8f0', 0.1); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#b45309', '#e2e8f0')
  },
  {
    name: 'Aether Alembic', cat: R15, c: ['#b45309', '#10b981', '#a7f3d0'], fx: 'bubble',
    head(g, c) {
      C(g, 0, 0, 0.98, 'rgba(16,185,129,0.55)', '#b45309', 0.09);
      C(g, 0, 0, 0.55, '#a7f3d0');
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.2, col: '#a7f3d0' });
    },
    seg(g, c) {
      const bob = Math.sin(c.t * 7 + c.i) * 0.25;
      tubeSeg(g, c, 0.84, 'rgba(16,185,129,0.65)', (g, c, w) => C(g, -0.32, bob, 0.18, '#a7f3d0'), { edgeCol: '#b45309' });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#10b981', '#a7f3d0')
  },
  {
    name: 'Steam Boiler-Valve', cat: R15, c: ['#78350f', '#dc2626', '#f59e0b'], fx: 'smoke',
    head(g, c) {
      RR(g, 0, 0, 1.68, 1.56, 0.22, '#78350f', '#f59e0b', 0.08);
      // Red pressure valve wheel on top!
      C(g, -0.2, -0.82, 0.38, null, '#dc2626', 0.1);
      eyePair(g, c, 'fierce', { ex: 0.4, ey: 0.38, er: 0.2, col: '#f59e0b' });
    },
    seg(g, c) {
      const pu = 1 + 0.08 * Math.sin(c.t * 8 + c.i);
      tubeSeg(g, c, 0.88 * pu, '#78350f', (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#f59e0b')
  },
  {
    name: 'Monocle Inventor', cat: R15, c: ['#78350f', '#d97706', '#38bdf8'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.58, 1.48, 0.24, '#78350f', '#d97706', 0.08);
      RR(g, -0.25, 0, 0.34, 1.92, 0.08, '#451a03', '#d97706', 0.05);
      // Brass magnifying monocle over right eye!
      C(g, 0.4, -0.4, 0.36, 'rgba(56,189,248,0.45)', '#fbbf24', 0.07);
      eyePair(g, c, 'round', { ex: 0.4, ey: 0.4, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#78350f', (g, c, w) => C(g, -0.32, 0, 0.22, '#38bdf8', '#d97706', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#38bdf8')
  },
  {
    name: 'Clocktower Pendulum', cat: R15, c: ['#451a03', '#fbbf24', '#fef3c7'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fef3c7', '#451a03', 0.1);
      for (let k = 0; k < 12; k++) { const a = k * TAU / 12; L(g, [Math.cos(a) * 0.72, Math.sin(a) * 0.72, Math.cos(a) * 0.9, Math.sin(a) * 0.9], '#451a03', 0.05); }
      eyePair(g, c, 'spiral', { ex: 0.28, ey: 0.36, er: 0.2, col: '#451a03' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 3.5 + c.i * 0.3) * 0.52;
      tubeSeg(g, c, 0.82, '#451a03', (g, c, w) => C(g, -0.32, sw, 0.26, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#451a03')
  },
  {
    name: 'Tesla Brass-Arc', cat: R15, c: ['#b45309', '#f59e0b', '#38bdf8'], fx: 'electric',
    head(g, c) {
      C(g, 0, 0, 0.94, '#b45309', '#38bdf8', 0.08);
      for (let k = -1; k <= 1; k++) L(g, [0.5, k * 0.25, 1.45, k * 0.45 + Math.sin(c.t * 22 + k) * 0.2], '#38bdf8', 0.08);
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#b45309', (g, c, w) => RR(g, -0.32, 0, 0.22, w * 1.9, 0.04, '#38bdf8'));
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#38bdf8', '#f59e0b')
  },
  {
    name: 'Mechanical Owl', cat: R15, c: ['#92400e', '#cbd5e1', '#f59e0b'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', ears: 'lynx', earCol: '#92400e', tuftCol: '#f59e0b', col: '#92400e', muzzle: 'raptor_beak', beakCol: '#cbd5e1', eyeStyle: 'owl', eyeCol: '#f59e0b', eyeRing: '#cbd5e1', er: 0.3 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.32;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.5, sd * 0.6, 0.05, sd * 0.6, -0.42, sd * (1.68 + fl)], '#cbd5e1', '#78350f', 0.05);
      tubeSeg(g, c, 0.86, '#92400e', (g, c, w) => C(g, -0.32, 0, 0.2, '#f59e0b'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#cbd5e1', '#92400e')
  },
  {
    name: 'Compass Astrolabe', cat: R15, c: ['#b45309', '#1e3a8a', '#fbbf24'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.0, '#1e3a8a', '#fbbf24', 0.09);
      STAR(g, 0, 0, 4, 0.85, 0.22, c.t, '#fbbf24');
      eyePair(g, c, 'star', { ex: 0.3, ey: 0.36, er: 0.18, col: '#fbbf24' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#1e3a8a', '#fbbf24', 0.07);
      L(g, [-0.32, -0.45, -0.32, 0.45], '#fbbf24', 0.07);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#1e3a8a')
  },
  {
    name: 'Piston Engine', cat: R15, c: ['#475569', '#b45309', '#f97316'], fx: 'smoke',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.18, '#475569', '#b45309', 0.08);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.4, er: 0.22, col: '#f97316' });
    },
    seg(g, c) {
      const p = Math.sin(c.t * 14 + c.i) * 0.34;
      for (const sd of [-1, 1]) RR(g, -0.32, sd * (0.85 + p), 0.36, 0.56, 0.06, '#b45309', '#1e293b', 0.04);
      tubeSeg(g, c, 0.78, '#475569');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#475569')
  },
  {
    name: 'Copper Submarine', cat: R15, c: ['#9a3412', '#d97706', '#fde047'], fx: 'bubble',
    head(g, c) {
      E(g, 0.05, 0, 1.15, 0.9, 0, '#9a3412', '#d97706', 0.07);
      // Glowing porthole cyclops diving helmet lens!
      C(g, 0.45, 0, 0.48, '#fde047', '#d97706', 0.08);
      C(g, 0.55, 0, 0.22, '#fff');
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#9a3412', (g, c, w) => C(g, -0.32, 0, 0.24, '#fde047', '#d97706', 0.06));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#d97706', '#9a3412')
  },
  {
    name: 'Typewriter Key', cat: R15, c: ['#1c1917', '#fef3c7', '#d97706'], fx: 'confetti',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.56, 0.22, '#1c1917', '#d97706', 0.08);
      eyePair(g, c, 'round', { ex: 0.35, ey: 0.38, er: 0.22, col: '#fef3c7' });
    },
    seg(g, c) {
      const tap = Math.sin(c.t * 14 - c.i * 1.1) > 0.75 ? 0.14 : 0;
      C(g, -0.32 + tap, 0, 0.64, '#fef3c7', '#d97706', 0.09);
      C(g, -0.32 + tap, 0, 0.26, '#1c1917');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#d97706', '#fef3c7')
  },
  {
    name: 'Telescope Brass', cat: R15, c: ['#b45309', '#1e1b4b', '#fde047'], fx: 'stars',
    head(g, c) {
      P(g, [-0.85, -0.62, 1.35, -0.92, 1.35, 0.92, -0.85, 0.62], '#b45309', '#451a03', 0.07);
      E(g, 1.35, 0, 0.2, 0.92, 0, '#1e1b4b', '#fde047', 0.05);
      STAR(g, 1.35, 0, 4, 0.42, 0.14, c.t, '#fde047');
    },
    seg(g, c) {
      const sc = 1 - (c.i % 3) * 0.12;
      RR(g, -0.32, 0, 0.64, 1.35 * sc, 0.1, '#b45309', '#78350f', 0.05);
      RR(g, -0.32, 0, 0.2, 1.35 * sc, 0.04, '#fde047');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#b45309', '#fde047')
  },
  {
    name: 'Music Box-Key', cat: R15, c: ['#78350f', '#fbbf24', '#f472b6'], fx: 'music',
    head(g, c) {
      RR(g, 0, 0, 1.58, 1.58, 0.2, '#78350f', '#fbbf24', 0.08);
      STAR(g, -0.25, 0, 5, 0.45, 0.2, c.t * 2, '#f472b6');
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#fbbf24', (g, c, w) => C(g, -0.32, (c.i % 3 - 1) * 0.38, 0.14, '#78350f'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f472b6', '#fbbf24')
  },
  {
    name: 'Lantern Goggles', cat: R15, c: ['#451a03', '#f59e0b', '#fef08a'], fx: 'fireflies',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.5, 0.35, '#451a03', '#f59e0b', 0.07);
      eyePair(g, c, 'glow', { ex: 0.42, ey: 0.44, er: 0.28, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#451a03', (g, c, w) => C(g, -0.32, 0, 0.24, '#fef08a', '#f59e0b', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f59e0b', '#fef08a')
  },
  {
    name: 'Pressure Gauge', cat: R15, c: ['#fef3c7', '#b45309', '#dc2626'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fef3c7', '#b45309', 0.12);
      const a = Math.sin(c.t * 5) * 1.4;
      L(g, [0, 0, Math.cos(a) * 0.72, Math.sin(a) * 0.72], '#dc2626', 0.08);
      eyePair(g, c, 'round', { ex: 0.3, ey: 0.36, er: 0.16, col: '#b45309' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, '#fef3c7', '#b45309', 0.08);
      L(g, [-0.32, 0, -0.32 + Math.cos(c.t * 4 + c.i) * 0.45, Math.sin(c.t * 4 + c.i) * 0.45], '#dc2626', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#b45309')
  },
  {
    name: 'Wind-up Mouse', cat: R15, c: ['#94a3b8', '#d97706', '#f43f5e'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'bear', col: '#94a3b8', earCol: '#64748b', earIn: '#fda4af', muzzle: 'canine', muzCol: '#cbd5e1', noseCol: '#f43f5e', whiskers: true, eyeStyle: 'kawaii' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#94a3b8', (g, c, w) => RR(g, -0.32, 0, 0.22, w * 1.9, 0.04, '#d97706'), {
        back(g, c, w) { if (c.i === 3) { g.save(); g.rotate(c.t * 4); RR(g, -0.32, 0, 0.22, w * 2.8, 0.08, '#d97706'); g.restore(); } }
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#d97706', '#f43f5e')
  },
  {
    name: 'Alchemy Vial', cat: R15, c: ['#a855f7', '#fbbf24', '#f472b6'], fx: 'bubble',
    head(g, c) {
      C(g, 0.1, 0, 0.94, '#a855f7', '#fbbf24', 0.08);
      RR(g, -0.85, 0, 0.42, 0.56, 0.08, '#78350f', '#fbbf24', 0.04);
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.36, er: 0.2, col: '#f472b6' });
    },
    seg(g, c) {
      const col = lerpC('#a855f7', '#f472b6', 0.5 + 0.5 * Math.sin(c.t * 5 - c.i));
      C(g, -0.32, 0, 0.64, col, '#fbbf24', 0.06);
      C(g, -0.2, -0.2, 0.14, '#fff');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#a855f7', '#fbbf24')
  },
  {
    name: 'Riveted Armor', cat: R15, c: ['#475569', '#9a3412', '#f97316'], fx: 'ember',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.24, '#475569', '#9a3412', 0.09);
      eyePair(g, c, 'fierce', { ex: 0.4, ey: 0.38, er: 0.2, col: '#f97316' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#475569', (g, c, w) => {
        RR(g, -0.32, 0, 0.4, w * 1.9, 0.06, '#9a3412');
        C(g, -0.32, -w * 0.6, 0.08, '#cbd5e1'); C(g, -0.32, w * 0.6, 0.08, '#cbd5e1');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#9a3412', '#f97316')
  },
  {
    name: 'Steam Locomotive-Brass', cat: R15, c: ['#18181b', '#b45309', '#dc2626'], fx: 'smoke',
    head(g, c) {
      RR(g, 0.1, 0, 1.72, 1.48, 0.18, '#18181b', '#b45309', 0.08);
      P(g, [0.95, -0.72, 1.58, 0, 0.95, 0.72], '#dc2626', '#b45309', 0.05);
      C(g, 0.45, 0, 0.34 + 0.06 * Math.sin(c.t * 8), '#fef08a');
    },
    seg(g, c) {
      const rod = Math.sin(c.t * 10 + c.i) * 0.22;
      RR(g, -0.32, 0, 0.64, 1.4, 0.1, '#18181b', '#b45309', 0.06);
      for (const sd of [-1, 1]) C(g, -0.32 + rod * 0.4, sd * 0.78, 0.22, '#dc2626', '#b45309', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#b45309', '#dc2626')
  },
  {
    name: 'Gilded Pendulum', cat: R15, c: ['#78350f', '#fbbf24', '#ffffff'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#fbbf24', '#78350f', 0.08);
      STAR(g, 0, 0, 6, 0.72, 0.35, c.t, '#ffffff');
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.36, er: 0.2, col: '#78350f' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#78350f', (g, c, w) => C(g, -0.32, Math.sin(c.t * 4 + c.i) * 0.4, 0.26, '#fbbf24', '#fff', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#ffffff')
  },
  {
    name: 'Cogwheel Hydra', cat: R15, c: ['#44403c', '#d97706', '#fbbf24'], fx: 'ember',
    head(g, c) {
      for (const sd of [-1, 1]) {
        g.save(); g.translate(-0.2, sd * 0.82); g.rotate(sd * 0.28); g.scale(0.55, 0.55);
        STAR(g, 0, 0, 8, 1.0, 0.75, c.t * 2, '#d97706', '#44403c', 0.06);
        eyePair(g, c, 'glow', { ex: 0.25, ey: 0.36, er: 0.22, col: '#fbbf24' });
        g.restore();
      }
      STAR(g, 0.1, 0, 8, 1.05, 0.78, -c.t * 2, '#fbbf24', '#44403c', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.38, er: 0.22, col: '#dc2626' });
    },
    seg(g, c) {
      g.save(); g.translate(-0.32, 0); g.rotate(c.t * 3 * (c.i % 2 ? 1 : -1));
      STAR(g, 0, 0, 8, 0.75, 0.56, 0, '#44403c', '#fbbf24', 0.05);
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#d97706', '#fbbf24')
  },
  {
    name: 'Balloonist Basket', cat: R15, c: ['#dc2626', '#facc15', '#2563eb'], fx: 'smoke',
    head(g, c) {
      C(g, 0, 0, 1.04, '#dc2626', '#facc15', 0.07);
      for (let k = -1; k <= 1; k++) E(g, 0, k * 0.36, 0.92, 0.24, 0, k === 0 ? '#facc15' : '#2563eb');
      eyePair(g, c, 'sunglass', { ex: 0.36, ey: 0.38, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#dc2626', '#facc15', '#2563eb'];
      C(g, -0.32, 0, 0.68, cols[c.i % 3], '#78350f', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#facc15', '#dc2626')
  },
  {
    name: 'Chronometer Ship', cat: R15, c: ['#78350f', '#fbbf24', '#38bdf8'], fx: 'waves',
    head(g, c) {
      P(g, [-0.85, -0.82, 0.5, -0.82, 1.48, 0, 0.5, 0.82, -0.85, 0.82], '#78350f', '#fbbf24', 0.07);
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.4, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#78350f', (g, c, w) => C(g, -0.32, 0, 0.26, '#38bdf8', '#fbbf24', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#fbbf24', '#38bdf8')
  },

  // ===================== REALM 16: GEMSTONES ALCHEMY (25) =====================
  {
    name: 'Diamond Prism-Cut', cat: R16, c: ['#e0f2fe', '#ffffff', '#38bdf8'], fx: 'crystals',
    head(g, c) {
      P(g, [-0.8, -0.85, 0.2, -1.0, 1.35, 0, 0.2, 1.0, -0.8, 0.85], '#e0f2fe', '#38bdf8', 0.07);
      P(g, [-0.4, -0.45, 0.2, -0.5, 0.8, 0, 0.2, 0.5, -0.4, 0.45], '#ffffff');
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.36, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 6, 0.72, 0, '#e0f2fe', '#38bdf8', 0.06);
      POLY(g, -0.32, 0, 4, 0.4, c.t * 0.5, '#ffffff');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#ffffff', '#38bdf8')
  },
  {
    name: 'Ruby Heart-Facet', cat: R16, c: ['#991b1b', '#ef4444', '#fda4af'], fx: 'heart',
    head(g, c) {
      heartP(g, 0.05, 0, 1.15, -PI / 2, '#ef4444', '#991b1b', 0.08);
      eyePair(g, c, 'heart', { ex: 0.3, ey: 0.38, er: 0.2, col: '#fda4af' });
    },
    seg(g, c) {
      heartP(g, -0.32, 0, 0.72, -PI / 2, c.i % 2 ? '#ef4444' : '#991b1b', '#fda4af', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#ef4444', '#fda4af')
  },
  {
    name: 'Sapphire Crown-Cut', cat: R16, c: ['#1e3a8a', '#2563eb', '#93c5fd'], fx: 'stars',
    head(g, c) {
      POLY(g, 0, 0, 8, 1.02, 0, '#2563eb', '#93c5fd', 0.07);
      POLY(g, 0, 0, 8, 0.62, PI / 8, '#1e3a8a', '#ffffff', 0.04);
      eyePair(g, c, 'star', { ex: 0.34, ey: 0.38, er: 0.2, col: '#93c5fd' });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 8, 0.72, c.i * 0.2, '#2563eb', '#93c5fd', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#2563eb', '#93c5fd')
  },
  {
    name: 'Emerald Step-Cut', cat: R16, c: ['#064e3b', '#10b981', '#a7f3d0'], fx: 'crystals',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.48, 0.26, '#10b981', '#064e3b', 0.08);
      RR(g, 0, 0, 1.15, 0.92, 0.14, '#064e3b', '#a7f3d0', 0.05);
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.36, er: 0.2, col: '#a7f3d0' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.38, 0.14, '#10b981', '#a7f3d0', 0.05);
      RR(g, -0.32, 0, 0.32, 0.78, 0.06, '#064e3b');
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#10b981', '#a7f3d0')
  },
  {
    name: 'Opal Fire-Flash', cat: R16, c: ['#f8fafc', '#f472b6', '#22d3ee'], fx: 'confetti',
    head(g, c) {
      C(g, 0, 0, 1.0, '#f8fafc', '#cbd5e1', 0.07);
      const fl = Math.sin(c.t * 4) * 0.5 + 0.5;
      C(g, -0.2, 0, 0.62, lerpC('#f472b6', '#22d3ee', fl));
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 4 - c.i * 0.6) * 0.5 + 0.5;
      C(g, -0.32, 0, 0.68, '#f8fafc', lerpC('#f472b6', '#22d3ee', fl), 0.08);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f472b6', '#22d3ee')
  },
  {
    name: 'Alexandrite Shift', cat: R16, c: ['#0f766e', '#a855f7', '#5eead4'], fx: 'crystals',
    head(g, c) {
      const sh = lerpC('#0f766e', '#a855f7', 0.5 + 0.5 * Math.sin(c.t * 2.5));
      POLY(g, 0, 0, 6, 1.02, 0, sh, '#5eead4', 0.07);
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.22, col: '#5eead4' });
    },
    seg(g, c) {
      const sh = lerpC('#0f766e', '#a855f7', 0.5 + 0.5 * Math.sin(c.t * 2.5 - c.i * 0.35));
      POLY(g, -0.32, 0, 6, 0.7, 0, sh, '#5eead4', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#a855f7', '#5eead4')
  },
  {
    name: 'Bismuth Hopper-Stair', cat: R16, c: ['#a855f7', '#22d3ee', '#facc15'], fx: 'glints',
    head(g, c) {
      const cols = ['#a855f7', '#22d3ee', '#facc15'];
      const sh = Math.floor(c.t * 3) % 3;
      const p = 0.06 * Math.sin(c.t * 4.5);
      for (let k = 0; k < 3; k++) RR(g, 0, 0, 1.72 - k * 0.42 + (k === 2 ? p : 0), 1.72 - k * 0.42 + (k === 2 ? p : 0), 0.04, cols[(k + sh) % 3], '#09090b', 0.05);
      eyePair(g, c, 'robot', { ex: 0.34, ey: 0.38, er: 0.18, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#a855f7', '#22d3ee', '#facc15'];
      const w = 0.5 + 0.5 * Math.sin(c.t * 4 - c.i * 0.55);
      RR(g, -0.32, 0, 0.62, 1.44, 0.04, cols[c.i % 3], '#09090b', 0.05);
      RR(g, -0.32, 0, 0.3 + 0.12 * w, 0.76 + 0.16 * w, 0.04, lerpC(cols[(c.i + 1) % 3], cols[(c.i + 2) % 3], w));
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#a855f7', '#facc15')
  },
  {
    name: 'Labradorite Sheen', cat: R16, c: ['#1e293b', '#0284c7', '#2dd4bf'], fx: 'crystals',
    head(g, c) {
      P(g, [-0.9, -0.78, 0.2, -0.95, 1.25, 0, 0.2, 0.95, -0.9, 0.78], '#1e293b', '#2dd4bf', 0.07);
      E(g, 0, 0, 0.65, 0.42, 0, lerpC('#0284c7', '#2dd4bf', 0.5 + 0.5 * Math.sin(c.t * 4)));
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.38, er: 0.2, col: '#2dd4bf' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1e293b', (g, c, w) => C(g, -0.32, 0, 0.28, lerpC('#0284c7', '#2dd4bf', 0.5 + 0.5 * Math.sin(c.t * 4 - c.i))));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#0284c7', '#2dd4bf')
  },
  {
    name: 'Moonstone Adularia', cat: R16, c: ['#f1f5f9', '#bae6fd', '#e0f2fe'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.0, '#f1f5f9', '#bae6fd', 0.08);
      sheen(g, -0.25, -0.32, 0.45, 0.22, 0.75);
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#f1f5f9', '#bae6fd', 0.06);
      sheen(g, -0.22, -0.22, 0.25, 0.14, 0.7);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#bae6fd', '#ffffff')
  },
  {
    name: 'Amethyst Geode-Cave', cat: R16, c: ['#4c1d95', '#a855f7', '#e9d5ff'], fx: 'crystals',
    head(g, c) {
      POLY(g, 0, 0, 7, 1.02, 0, '#475569', '#1e293b', 0.08);
      POLY(g, 0.1, 0, 7, 0.74, 0.2, '#4c1d95', '#e9d5ff', 0.05);
      eyePair(g, c, 'glow', { ex: 0.32, ey: 0.38, er: 0.2, col: '#e9d5ff' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#4c1d95', (g, c, w) => P(g, [-0.5, 0, -0.32, -w * 0.7, -0.14, 0, -0.32, w * 0.7], '#a855f7', '#e9d5ff', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#a855f7', '#e9d5ff')
  },
  {
    name: 'Lapis Lazuli-Gold', cat: R16, c: ['#1e3a8a', '#2563eb', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      E(g, 0, 0, 1.02, 0.92, 0, '#1e3a8a', '#fbbf24', 0.09);
      STAR(g, -0.2, 0, 4, 0.42, 0.14, c.t, '#fbbf24');
      eyePair(g, c, 'fierce', { ex: 0.36, ey: 0.38, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#1e3a8a', (g, c, w) => {
        C(g, -0.32, (c.i % 2 ? -0.32 : 0.32) * w, 0.12, '#fbbf24');
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#1e3a8a', '#fbbf24')
  },
  {
    name: 'Malachite Swirl', cat: R16, c: ['#064e3b', '#10b981', '#6ee7b7'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 1.0, '#10b981', '#064e3b', 0.08);
      C(g, -0.15, 0, 0.65, null, '#064e3b', 0.08);
      C(g, -0.15, 0, 0.34, '#6ee7b7');
      eyePair(g, c, 'spiral', { ex: 0.36, ey: 0.38, er: 0.2, col: '#064e3b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#10b981', (g, c, w) => {
        C(g, -0.32, 0, 0.38, null, '#064e3b', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#10b981', '#6ee7b7')
  },
  {
    name: 'Obsidian Mirror', cat: R16, c: ['#09090b', '#27272a', '#e2e8f0'], fx: 'glints',
    head(g, c) {
      P(g, [-0.85, -0.82, 0.2, -0.95, 1.38, 0, 0.2, 0.95, -0.85, 0.82], '#09090b', '#e2e8f0', 0.07);
      L(g, [-0.5, -0.5, 0.6, 0.4], 'rgba(255,255,255,0.45)', 0.12);
      eyePair(g, c, 'slit', { ex: 0.36, ey: 0.38, er: 0.22, col: '#e2e8f0' });
    },
    seg(g, c) {
      P(g, [-0.65, -0.68, 0.05, 0, -0.65, 0.68], '#09090b', '#94a3b8', 0.05);
      sheen(g, -0.35, -0.2, 0.22, 0.08, 0.45);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#09090b', '#e2e8f0')
  },
  {
    name: 'Tourmaline Watermelon', cat: R16, c: ['#ec4899', '#f8fafc', '#22c55e'], fx: 'crystals',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.02, 0, '#22c55e', '#14532d', 0.06);
      POLY(g, 0, 0, 6, 0.78, 0, '#f8fafc');
      POLY(g, 0, 0, 6, 0.58, 0, '#ec4899');
      eyePair(g, c, 'kawaii', { ex: 0.3, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#22c55e', (g, c, w) => {
        RR(g, -0.32, 0, 0.68, w * 1.4, 0, '#f8fafc');
        RR(g, -0.32, 0, 0.68, w * 1.0, 0, '#ec4899');
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ec4899', '#22c55e')
  },
  {
    name: 'Turquoise Matrix', cat: R16, c: ['#06b6d4', '#67e8f9', '#78350f'], fx: 'sand',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.9, 0, '#06b6d4', '#78350f', 0.08);
      L(g, [-0.6, -0.4, 0, 0.1, 0.5, -0.3], '#78350f', 0.07);
      eyePair(g, c, 'round', { ex: 0.36, ey: 0.38, er: 0.2, col: '#67e8f9' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#06b6d4', (g, c, w) => L(g, [-0.66, -0.3, 0.04, 0.4], '#78350f', 0.07));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#06b6d4', '#78350f')
  },
  {
    name: 'Tanzanite Violet', cat: R16, c: ['#312e81', '#6366f1', '#c084fc'], fx: 'stars',
    head(g, c) {
      POLY(g, 0, 0, 5, 1.04, 0, '#6366f1', '#c084fc', 0.07);
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.38, er: 0.22, col: '#c084fc' });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 5, 0.72, c.i * 0.3, c.i % 2 ? '#6366f1' : '#312e81', '#c084fc', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#6366f1', '#c084fc')
  },
  {
    name: 'Citrine Sunburst', cat: R16, c: ['#d97706', '#fbbf24', '#fef08a'], fx: 'ember',
    head(g, c) {
      STAR(g, 0, 0, 8, 1.08, 0.72, c.t * 0.8, '#fbbf24', '#d97706', 0.06);
      eyePair(g, c, 'happy', { ex: 0.3, ey: 0.36, er: 0.2, col: '#92400e' });
    },
    seg(g, c) {
      STAR(g, -0.32, 0, 6, 0.74, 0.48, c.t + c.i, '#fbbf24', '#fef08a', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#fbbf24', '#fef08a')
  },
  {
    name: 'Peridot Olive-Facet', cat: R16, c: ['#4d7c0f', '#84cc16', '#ecfccb'], fx: 'crystals',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.0, 0, '#84cc16', '#4d7c0f', 0.07);
      POLY(g, 0, 0, 6, 0.55, 0, '#ecfccb');
      eyePair(g, c, 'kawaii', { ex: 0.32, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 6, 0.68, 0, '#84cc16', '#ecfccb', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#84cc16', '#ecfccb')
  },
  {
    name: 'Aquamarine Sea', cat: R16, c: ['#0284c7', '#67e8f9', '#ecfeff'], fx: 'bubble',
    head(g, c) {
      E(g, 0, 0, 1.05, 0.88, 0, '#67e8f9', '#0284c7', 0.07);
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#67e8f9', (g, c, w) => C(g, -0.32, 0, 0.22, '#ecfeff'));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#67e8f9', '#0284c7')
  },
  {
    name: 'Morganite Peach', cat: R16, c: ['#fda4af', '#fecdd3', '#fbbf24'], fx: 'petals',
    head(g, c) {
      C(g, 0, 0, 0.98, '#fda4af', '#fbbf24', 0.07);
      eyePair(g, c, 'heart', { ex: 0.36, ey: 0.38, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      E(g, -0.32, 0, 0.56, 0.7, 0, '#fecdd3', '#fbbf24', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fda4af', '#fbbf24')
  },
  {
    name: 'Pyrite Fool-Gold', cat: R16, c: ['#b45309', '#fbbf24', '#fef08a'], fx: 'gold_coins',
    head(g, c) {
      const gl = 0.5 + 0.5 * Math.sin(c.t * 4.5);
      RR(g, 0, 0, 1.62, 1.62, 0.08, lerpC('#fbbf24', '#fef08a', gl * 0.45), '#b45309', 0.08);
      RR(g, -0.2 + gl * 0.08, 0.2 - gl * 0.08, 0.88, 0.88, 0.06, '#d97706');
      eyePair(g, c, 'robot', { ex: 0.34, ey: 0.38, er: 0.2, col: '#fef08a' });
    },
    seg(g, c) {
      const gl = 0.5 + 0.5 * Math.sin(c.t * 4.5 - c.i * 0.55);
      RR(g, -0.32, 0, 0.62, 1.38, 0.05, lerpC(c.i % 2 ? '#fbbf24' : '#d97706', '#fef08a', gl * 0.45), '#78350f', 0.06);
      L(g, [-0.42, -0.45 + gl * 0.9, -0.22, -0.45 + gl * 0.9], '#fef9c3', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#fbbf24', '#78350f')
  },
  {
    name: 'Fluorite Rainbow-Band', cat: R16, c: ['#7c3aed', '#10b981', '#22d3ee'], fx: 'plasma_rings',
    head(g, c) {
      POLY(g, 0, 0, 8, 1.02, 0, '#7c3aed', '#22d3ee', 0.07);
      POLY(g, 0, 0, 8, 0.62, 0, '#10b981');
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      const cols = ['#7c3aed', '#10b981', '#22d3ee'];
      tubeSeg(g, c, 0.88, cols[c.i % 3], (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, cols[(c.i + 1) % 3]));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#7c3aed', '#10b981')
  },
  {
    name: 'Agate Geode-Slice', cat: R16, c: ['#f97316', '#fef3c7', '#be185d'], fx: 'crystals',
    head(g, c) {
      C(g, 0, 0, 1.0, '#be185d', '#f97316', 0.1);
      C(g, 0, 0, 0.65, '#f97316', '#fef3c7', 0.08);
      C(g, 0, 0, 0.32, '#fef3c7');
      eyePair(g, c, 'round', { ex: 0.35, ey: 0.38, er: 0.18, col: '#be185d' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#f97316', '#be185d', 0.08);
      C(g, -0.32, 0, 0.36, '#fef3c7');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#be185d', '#f97316')
  },
  {
    name: 'Jade Imperial-Carve', cat: R16, c: ['#059669', '#34d399', '#fbbf24'], fx: 'glints',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', horns: 'dragon', hornCol: '#fbbf24', col: '#059669', dk: '#022c22', eyeStyle: 'slit', eyeCol: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#059669', (g, c, w) => C(g, -0.32, 0, 0.24, '#34d399', '#fbbf24', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#34d399', '#fbbf24')
  },
  {
    name: 'Philosopher Stone', cat: R16, c: ['#991b1b', '#ef4444', '#fbbf24'], fx: 'runes',
    head(g, c) {
      const pu = 1 + 0.08 * Math.sin(c.t * 6);
      C(g, 0, 0, 1.0 * pu, '#991b1b', '#fbbf24', 0.08);
      POLY(g, 0, 0, 3, 0.72, c.t, null, '#fbbf24', 0.06);
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.36, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#991b1b', (g, c, w) => STAR(g, -0.32, 0, 4, 0.34, 0.14, c.t + c.i, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ef4444', '#fbbf24')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_17_18 = (() => {

const R17 = 'World Heritage';
const R18 = 'Extreme Sports';

const SPECS = [
  // ===================== REALM 17: WORLD HERITAGE (25) =====================
  {
    name: 'Kitsune Kabuki', cat: R17, c: ['#f8fafc', '#dc2626', '#18181b'], fx: 'petals',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'fox', col: '#f8fafc', earCol: '#f8fafc', earIn: '#dc2626', muzzle: 'canine', muzCol: '#ffffff', noseCol: '#dc2626', eyeStyle: 'slit', eyeCol: '#dc2626' });
      for (const sd of [-1, 1]) L(g, [-0.1, sd * 0.25, 0.35, sd * 0.65], '#dc2626', 0.12);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => {
        RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, c.i % 2 ? '#dc2626' : '#18181b');
      });
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#f8fafc', '#dc2626')
  },
  {
    name: 'Lucha Libre Mask', cat: R17, c: ['#dc2626', '#2563eb', '#facc15'], fx: 'confetti',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.96, 0, '#dc2626', '#facc15', 0.08);
      for (const sd of [-1, 1]) P(g, [-0.3, sd * 0.25, 0.4, sd * 0.72, 0.85, sd * 0.3], '#facc15', '#2563eb', 0.04);
      STAR(g, -0.45, 0, 5, 0.35, 0.16, 0, '#facc15');
      eyePair(g, c, 'fierce', { ex: 0.36, ey: 0.4, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#dc2626', '#2563eb', '#facc15'];
      tubeSeg(g, c, 0.88, cols[c.i % 3], (g, c, w) => L(g, [-0.66, -w * 0.5, 0.04, w * 0.5], cols[(c.i + 1) % 3], 0.14));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#dc2626', '#facc15')
  },
  {
    name: 'Viking Longboat-Shield', cat: R17, c: ['#78350f', '#dc2626', '#cbd5e1'], fx: 'waves',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', horns: 'bull', hornCol: '#fef3c7', col: '#78350f', eyeStyle: 'fierce', eyeCol: '#38bdf8' });
    },
    seg(g, c) {
      const row = Math.sin(c.t * 6 + c.i) * 0.25;
      tubeSeg(g, c, 0.88, '#78350f', (g, c, w) => RR(g, -0.32, 0, 0.3, w * 1.9, 0.04, '#92400e'), {
        back(g, c, w) {
          for (const sd of [-1, 1]) {
            C(g, -0.32, sd * w, 0.28, c.i % 2 ? '#dc2626' : '#fef3c7', '#451a03', 0.04);
            L(g, [-0.32, sd * w, -0.5 + row, sd * (w + 0.65)], '#cbd5e1', 0.06);
          }
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#78350f', '#dc2626')
  },
  {
    name: 'Egyptian Pharaoh-Cobra', cat: R17, c: ['#eab308', '#1e3a8a', '#22d3ee'], fx: 'sand',
    head(g, c) {
      P(g, [-0.85, -1.18, 0.25, -1.05, 1.05, 0, 0.25, 1.05, -0.85, 1.18], '#1e3a8a', '#eab308', 0.08);
      for (const sd of [-1, 1]) L(g, [-0.6, sd * 0.85, 0.3, sd * 0.72], '#eab308', 0.12);
      C(g, 0.2, 0, 0.72, '#eab308');
      eyePair(g, c, 'slit', { ex: 0.42, ey: 0.38, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      const cols = ['#eab308', '#1e3a8a', '#22d3ee'];
      tubeSeg(g, c, 0.88, cols[c.i % 3], (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, cols[(c.i + 1) % 3]));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#eab308', '#22d3ee')
  },
  {
    name: 'Aztec Sun-Stone', cat: R17, c: ['#78350f', '#10b981', '#fbbf24'], fx: 'gold_coins',
    head(g, c) {
      C(g, 0, 0, 1.02, '#78350f', '#fbbf24', 0.08);
      STAR(g, 0, 0, 8, 0.92, 0.62, c.t * 0.4, '#fbbf24', '#10b981', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.38, er: 0.2, col: '#10b981' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#78350f', (g, c, w) => RR(g, -0.32, 0, 0.38, w * 1.8, 0.06, c.i % 2 ? '#10b981' : '#fbbf24', '#451a03', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#10b981', '#fbbf24')
  },
  {
    name: 'Celtic Knotwork', cat: R17, c: ['#14532d', '#22c55e', '#fbbf24'], fx: 'glints',
    head(g, c) {
      C(g, 0, 0, 0.98, '#14532d', '#fbbf24', 0.08);
      POLY(g, 0, 0, 3, 0.72, 0, null, '#22c55e', 0.12);
      POLY(g, 0, 0, 3, 0.72, PI, null, '#fbbf24', 0.08);
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#14532d', (g, c, w) => {
        L(g, [-0.66, -w * 0.5, 0.04, w * 0.5], '#fbbf24', 0.1);
        L(g, [-0.66, w * 0.5, 0.04, -w * 0.5], '#22c55e', 0.1);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#22c55e', '#fbbf24')
  },
  {
    name: 'Maori Tiki-Carve', cat: R17, c: ['#451a03', '#2dd4bf', '#f8fafc'], fx: 'waves',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.68, 0.34, '#451a03', '#2dd4bf', 0.08);
      // Carved koru spirals + bold protruding tongue!
      L(g, [0.85, 0, 1.48, 0], '#f8fafc', 0.26);
      eyePair(g, c, 'spiral', { ex: 0.32, ey: 0.42, er: 0.24, col: '#2dd4bf' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#451a03', (g, c, w) => C(g, -0.32, 0, 0.3, null, '#2dd4bf', 0.08));
    },
    tail: (g, c) => tailTip(g, c, 'fin', '#451a03', '#2dd4bf')
  },
  {
    name: 'Venetian Carnival', cat: R17, c: ['#7e22ce', '#fbbf24', '#f8fafc'], fx: 'confetti',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', col: '#f8fafc', crestCol: '#7e22ce', muzzle: 'dagger_beak', beakCol: '#fbbf24', eyeStyle: 'fierce', eyeCol: '#7e22ce' });
      RR(g, 0.35, 0, 0.45, 1.38, 0.18, null, '#fbbf24', 0.08);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#7e22ce', (g, c, w) => P(g, [-0.55, 0, -0.32, -w * 0.7, -0.08, 0, -0.32, w * 0.7], '#fbbf24', '#f8fafc', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#7e22ce', '#fbbf24')
  },
  {
    name: 'Samurai Lacquer', cat: R17, c: ['#18181b', '#dc2626', '#fbbf24'], fx: 'leaves',
    head(g, c) {
      // Kabuto helmet with sweeping golden crescent kuwagata horns + crimson menpo mask!
      E(g, -0.1, 0, 0.96, 1.15, 0, '#18181b', '#dc2626', 0.07);
      for (const sd of [-1, 1]) P(g, [0.35, sd * 0.3, 1.35, sd * 1.18, 0.55, sd * 0.55], '#fbbf24', '#78350f', 0.04);
      eyePair(g, c, 'fierce', { ex: 0.4, ey: 0.38, er: 0.22, col: '#dc2626' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.92, '#18181b', (g, c, w) => {
        for (let k = -1; k <= 1; k++) RR(g, -0.32, k * w * 0.55, 0.52, w * 0.44, 0.05, '#dc2626', '#fbbf24', 0.04);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#dc2626', '#fbbf24')
  },
  {
    name: 'Persian Carpet-Weave', cat: R17, c: ['#7f1d1d', '#1e3a8a', '#fbbf24'], fx: 'glints',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.65, 0.22, '#7f1d1d', '#fbbf24', 0.09);
      STAR(g, 0, 0, 8, 0.65, 0.38, 0, '#1e3a8a', '#fbbf24', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#7f1d1d', (g, c, w) => {
        STAR(g, -0.32, 0, 4, 0.45, 0.22, 0, '#1e3a8a', '#fbbf24', 0.05);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fbbf24', '#7f1d1d')
  },
  {
    name: 'Greek Meander-Vase', cat: R17, c: ['#c2410c', '#1c1917', '#fde68a'], fx: 'leaves',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.92, 0, '#c2410c', '#1c1917', 0.08);
      for (const sd of [-1, 1]) E(g, -0.3, sd * 0.88, 0.38, 0.16, sd * 0.4, '#1c1917');
      eyePair(g, c, 'round', { ex: 0.36, ey: 0.38, er: 0.2, col: '#1c1917' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#c2410c', (g, c, w) => {
        L(g, [-0.62, -w * 0.6, -0.1, -w * 0.6, -0.1, 0, -0.45, 0, -0.45, -w * 0.3], '#1c1917', 0.08);
        L(g, [-0.62, w * 0.6, -0.1, w * 0.6], '#1c1917', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#c2410c', '#1c1917')
  },
  {
    name: 'Norse Runestone', cat: R17, c: ['#475569', '#94a3b8', '#38bdf8'], fx: 'runes',
    head(g, c) {
      P(g, [-0.85, -0.82, 0.2, -0.95, 1.25, 0, 0.2, 0.95, -0.85, 0.82], '#475569', '#38bdf8', 0.07);
      L(g, [-0.3, -0.45, -0.3, 0.45, 0.1, 0], '#38bdf8', 0.08);
      eyePair(g, c, 'glow', { ex: 0.4, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#475569', (g, c, w) => {
        L(g, [-0.48, -w * 0.45, -0.16, w * 0.45], '#38bdf8', 0.07);
        L(g, [-0.16, -w * 0.45, -0.48, w * 0.45], '#38bdf8', 0.07);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#475569', '#38bdf8')
  },
  {
    name: 'Indian Henna-Gold', cat: R17, c: ['#9a3412', '#f97316', '#fbbf24'], fx: 'petals',
    head(g, c) {
      C(g, 0, 0, 0.98, '#9a3412', '#fbbf24', 0.08);
      STAR(g, -0.15, 0, 12, 0.72, 0.48, 0, null, '#fbbf24', 0.04);
      C(g, 0.15, 0, 0.12, '#fbbf24');
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#9a3412', (g, c, w) => {
        E(g, -0.32, 0, 0.36, w * 0.65, 0, null, '#fbbf24', 0.06);
        C(g, -0.32, 0, 0.12, '#f97316');
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f97316', '#fbbf24')
  },
  {
    name: 'Matryoshka Folk', cat: R17, c: ['#dc2626', '#facc15', '#2563eb'], fx: 'petals',
    head(g, c) {
      C(g, 0, 0, 1.0, '#dc2626', '#facc15', 0.07);
      // Warm wooden doll face peek inside painted headscarf!
      C(g, 0.22, 0, 0.66, '#fef3c7', '#b45309', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.32, er: 0.18 });
    },
    seg(g, c) {
      const sc = Math.max(0.45, 1 - c.i / (c.n * 1.15));
      C(g, -0.32, 0, 0.72 * sc, c.i % 2 ? '#dc2626' : '#2563eb', '#facc15', 0.06);
      C(g, -0.32, 0, 0.25 * sc, '#facc15');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#dc2626', '#facc15')
  },
  {
    name: 'Scottish Thistle-Plaid', cat: R17, c: ['#b91c1c', '#15803d', '#a855f7'], fx: 'mist',
    head(g, c) {
      C(g, 0, 0, 0.98, '#15803d', '#a855f7', 0.08);
      STAR(g, -0.4, 0, 6, 0.45, 0.24, c.t, '#a855f7');
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.38, er: 0.2, col: '#a855f7' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#15803d', (g, c, w) => {
        RR(g, -0.32, 0, 0.28, w * 1.9, 0, '#b91c1c');
        L(g, [-0.66, -w * 0.4, 0.04, -w * 0.4], '#fbbf24', 0.05);
        L(g, [-0.66, w * 0.4, 0.04, w * 0.4], '#fbbf24', 0.05);
      });
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#a855f7', '#15803d')
  },
  {
    name: 'Dragon Dance-Silk', cat: R17, c: ['#dc2626', '#facc15', '#22c55e'], fx: 'confetti',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', horns: 'dragon', hornCol: '#facc15', col: '#dc2626', mane: '#22c55e', maneN: 12, maneR: 1.48, eyeStyle: 'fierce', eyeCol: '#facc15' });
    },
    seg(g, c) {
      const sw = Math.sin(c.t * 8 - c.i * 0.6) * 0.22;
      tubeSeg(g, c, 0.9, c.i % 2 ? '#dc2626' : '#facc15', (g, c, w) => {
        for (const sd of [-1, 1]) L(g, [-0.6, sd * w, -0.05, sd * (w + 0.25 + sw)], '#22c55e', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#dc2626', '#facc15')
  },
  {
    name: 'Pinata Fiesta-Ribbon', cat: R17, c: ['#ec4899', '#facc15', '#22d3ee'], fx: 'confetti',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'rabbit', horns: 'bull', hornCol: '#facc15', col: '#ec4899', earCol: '#22d3ee', earIn: '#facc15', eyeStyle: 'happy', eyeCol: '#fff' });
    },
    seg(g, c) {
      const cols = ['#ec4899', '#facc15', '#22d3ee', '#22c55e'];
      tubeSeg(g, c, 0.88, cols[c.i % 4], (g, c, w) => {
        for (const sd of [-1, 1]) P(g, [-0.55, sd * w, -0.05, sd * w, -0.3, sd * (w + 0.35)], cols[(c.i + 1) % 4]);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#facc15')
  },
  {
    name: 'Totem Thunderbird', cat: R17, c: ['#9a3412', '#18181b', '#2dd4bf'], fx: 'smoke',
    head(g, c) {
      beastHead(g, c, { cranium: 'bird', col: '#9a3412', crestCol: '#2dd4bf', muzzle: 'raptor_beak', beakCol: '#fbbf24', eyeStyle: 'fierce', eyeCol: '#2dd4bf' });
      for (const sd of [-1, 1]) RR(g, -0.1, sd * 0.85, 0.6, 0.24, 0.06, '#18181b', '#2dd4bf', 0.04);
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.28;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) RR(g, -0.32, sd * (1.1 + fl * 0.3), 0.56, 0.95, 0.08, '#18181b', '#2dd4bf', 0.05);
      tubeSeg(g, c, 0.88, '#9a3412', (g, c, w) => RR(g, -0.32, 0, 0.34, w * 1.9, 0.04, '#2dd4bf'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#9a3412', '#2dd4bf')
  },
  {
    name: 'Kente Loom-Gold', cat: R17, c: ['#eab308', '#16a34a', '#dc2626'], fx: 'gold_coins',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.58, 0.2, '#eab308', '#18181b', 0.08);
      RR(g, -0.2, 0, 0.65, 1.4, 0.04, '#16a34a');
      eyePair(g, c, 'star', { ex: 0.4, ey: 0.38, er: 0.2, col: '#dc2626' });
    },
    seg(g, c) {
      const cols = ['#eab308', '#16a34a', '#dc2626', '#18181b'];
      tubeSeg(g, c, 0.88, cols[c.i % 4], (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0, cols[(c.i + 1) % 4]));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#eab308', '#16a34a')
  },
  {
    name: 'Alhambra Tile-Star', cat: R17, c: ['#1d4ed8', '#059669', '#d97706'], fx: 'waves',
    head(g, c) {
      STAR(g, 0, 0, 8, 1.08, 0.68, c.t * 0.4, '#1d4ed8', '#f8fafc', 0.06);
      STAR(g, 0, 0, 8, 0.65, 0.35, -c.t * 0.4, '#d97706');
      eyePair(g, c, 'round', { ex: 0.32, ey: 0.36, er: 0.18, col: '#059669' });
    },
    seg(g, c) {
      STAR(g, -0.32, 0, 8, 0.74, 0.46, c.i * 0.2, c.i % 2 ? '#1d4ed8' : '#059669', '#f8fafc', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#1d4ed8', '#d97706')
  },
  {
    name: 'Spartan Corinthian-Crest', cat: R17, c: ['#b45309', '#991b1b', '#fbbf24'], fx: 'ember',
    head(g, c) {
      // Sweeping crimson horsehair helmet crest!
      RR(g, -0.35, 0, 1.15, 0.46, 0.16, '#991b1b', '#450a0a', 0.05);
      RR(g, 0.1, 0, 1.62, 1.48, 0.38, '#fbbf24', '#78350f', 0.07);
      // Black Corinthian T-opening
      RR(g, 0.45, 0, 0.56, 0.24, 0.04, '#09090b');
      eyePair(g, c, 'fierce', { ex: 0.4, ey: 0.4, er: 0.2, col: '#991b1b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#b45309', (g, c, w) => RR(g, -0.32, 0, 0.32, w * 1.9, 0.06, '#fbbf24', '#78350f', 0.04));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#991b1b', '#fbbf24')
  },
  {
    name: 'Tibetan Prayer-Wheel', cat: R17, c: ['#d97706', '#22d3ee', '#dc2626'], fx: 'confetti',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.68, 0.24, '#d97706', '#78350f', 0.08);
      RR(g, 0, 0, 0.85, 1.58, 0.08, '#dc2626');
      eyePair(g, c, 'happy', { ex: 0.36, ey: 0.38, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      const cols = ['#2563eb', '#f8fafc', '#dc2626', '#22c55e', '#facc15'];
      RR(g, -0.32, 0, 0.62, 1.38, 0.08, cols[c.i % 5], '#78350f', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#22d3ee', '#dc2626')
  },
  {
    name: 'Moroccan Lantern-Brass', cat: R17, c: ['#b45309', '#f97316', '#38bdf8'], fx: 'fireflies',
    head(g, c) {
      POLY(g, 0, 0, 6, 1.02, 0, '#b45309', '#f97316', 0.08);
      POLY(g, 0, 0, 6, 0.65, 0, '#f97316');
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      POLY(g, -0.32, 0, 6, 0.72, 0, '#b45309', '#f97316', 0.06);
      C(g, -0.32, 0, 0.24, c.i % 2 ? '#f97316' : '#38bdf8');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#38bdf8')
  },
  {
    name: 'Hawaiian Tiki-Torch', cat: R17, c: ['#78350f', '#f97316', '#f43f5e'], fx: 'ember',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.56, 0.26, '#78350f', '#451a03', 0.08);
      // Hibiscus flower lei + carved flaming eyes!
      STAR(g, -0.45, -0.68, 5, 0.42, 0.18, c.t, '#f43f5e');
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.4, er: 0.24, col: '#f97316' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#78350f', (g, c, w) => STAR(g, -0.32, 0, 5, 0.34, 0.14, c.i, c.i % 2 ? '#f43f5e' : '#facc15'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Matador Gold-Suit', cat: R17, c: ['#18181b', '#dc2626', '#fbbf24'], fx: 'glints',
    head(g, c) {
      // Classic two-horned black montera bullfighter hat!
      E(g, 0, 0, 0.96, 1.32, 0, '#18181b', '#fbbf24', 0.07);
      E(g, 0.2, 0, 0.72, 0.72, 0, '#fef3c7');
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.34, er: 0.2, col: '#dc2626' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.25;
      tubeSeg(g, c, 0.86, '#18181b', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#fbbf24', 0.14), {
        back(g, c, w) { if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.5, sd * w, 0.05, sd * w, -0.45, sd * (w + 0.65 + fl)], '#dc2626'); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#dc2626', '#fbbf24')
  },

  // ===================== REALM 18: EXTREME SPORTS (25) =====================
  {
    name: 'Formula Drift-Carbon', cat: R18, c: ['#18181b', '#dc2626', '#facc15'], fx: 'smoke',
    head(g, c) {
      // Aerodynamic F1 front wing + pointed nosecone + cockpit!
      RR(g, 1.15, 0, 0.36, 1.98, 0.06, '#dc2626', '#18181b', 0.05);
      P(g, [-0.85, -0.75, 0.4, -0.65, 1.45, 0, 0.4, 0.65, -0.85, 0.75], '#18181b', '#dc2626', 0.07);
      C(g, -0.1, 0, 0.34, '#facc15', '#09090b', 0.05);
    },
    seg(g, c) {
      const spin = c.t * 14;
      RR(g, -0.32, 0, 0.64, 1.24, 0.12, '#18181b', '#dc2626', 0.05);
      if (c.i === 2 || c.i === 8) for (const sd of [-1, 1]) RR(g, -0.32, sd * 0.78, 0.56, 0.32, 0.06, '#09090b', Math.sin(spin) > 0 ? '#facc15' : '#94a3b8', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#facc15')
  },
  {
    name: 'Motocross Mud-Tire', cat: R18, c: ['#ea580c', '#18181b', '#a3e635'], fx: 'sand',
    head(g, c) {
      RR(g, 0, 0, 1.72, 1.56, 0.42, '#ea580c', '#18181b', 0.08);
      eyePair(g, c, 'sunglass', { ex: 0.42, ey: 0.4, er: 0.24, col: '#a3e635' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#18181b', (g, c, w) => RR(g, -0.32, (c.i % 2 ? -0.3 : 0.3), 0.36, 0.34, 0.05, '#a3e635'), {
        back(g, c, w) { for (const sd of [-1, 1]) RR(g, -0.32, sd * (w + 0.14), 0.28, 0.24, 0.04, '#18181b'); }
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#a3e635')
  },
  {
    name: 'Snowboard Halfpipe', cat: R18, c: ['#0284c7', '#f8fafc', '#ec4899'], fx: 'snow',
    head(g, c) {
      RR(g, 0.05, 0, 1.78, 1.48, 0.62, '#0284c7', '#f8fafc', 0.07);
      eyePair(g, c, 'sunglass', { ex: 0.45, ey: 0.4, er: 0.24, col: '#ec4899' });
    },
    seg(g, c) {
      const crv = Math.sin(c.t * 5 - c.i * 0.4) * 0.25;
      RR(g, -0.32, crv, 0.64, 1.38, 0.32, c.i % 2 ? '#ec4899' : '#0284c7', '#f8fafc', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f8fafc', '#ec4899')
  },
  {
    name: 'Surfboard Wax-Wave', cat: R18, c: ['#06b6d4', '#f8fafc', '#facc15'], fx: 'waves',
    head(g, c) {
      P(g, [-0.85, -0.82, 0.45, -0.78, 1.55, 0, 0.45, 0.78, -0.85, 0.82], '#f8fafc', '#06b6d4', 0.07);
      L(g, [-0.7, 0, 1.35, 0], '#facc15', 0.16);
      eyePair(g, c, 'sunglass', { ex: 0.36, ey: 0.38, er: 0.2, col: '#06b6d4' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#06b6d4', (g, c, w) => L(g, [-0.66, Math.sin(c.t * 8 + c.i) * 0.3, 0.04, 0], '#f8fafc', 0.2));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#06b6d4', '#facc15')
  },
  {
    name: 'Skateboard Grip-Art', cat: R18, c: ['#18181b', '#ec4899', '#22d3ee'], fx: 'sparkle',
    head(g, c) {
      RR(g, 0.1, 0, 1.85, 1.48, 0.68, '#18181b', '#ec4899', 0.08);
      eyePair(g, c, 'star', { ex: 0.38, ey: 0.38, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.38, 0.18, '#18181b', '#22d3ee', 0.05);
      if (c.i % 3 === 1) for (const sd of [-1, 1]) RR(g, -0.32, sd * 0.85, 0.36, 0.24, 0.08, '#ec4899');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ec4899', '#22d3ee')
  },
  {
    name: 'Archery Quiver-Arrow', cat: R18, c: ['#166534', '#d97706', '#f8fafc'], fx: 'feathers',
    head(g, c) {
      // Sharp broadhead steel arrowhead!
      P(g, [-0.65, -0.22, 0.2, -0.22, 0, -0.95, 1.65, 0, 0, 0.95, 0.2, 0.22, -0.65, 0.22], '#cbd5e1', '#18181b', 0.06);
      eyePair(g, c, 'fierce', { ex: 0.3, ey: 0.34, er: 0.18, col: '#166534' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.64, '#d97706', (g, c, w) => RR(g, -0.32, 0, 0.16, w * 1.9, 0.04, '#166534'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#dc2626')
  },
  {
    name: 'Fencing Foil-Mask', cat: R18, c: ['#f8fafc', '#94a3b8', '#ef4444'], fx: 'electric',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.9, 0, '#f8fafc', '#18181b', 0.08);
      for (let k = -2; k <= 2; k++) L(g, [-0.4, k * 0.24, 0.8, k * 0.24], '#94a3b8', 0.04);
      // Rapier foil extending ahead!
      L(g, [0.95, 0, 2.05, 0], '#cbd5e1', 0.07);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.36, er: 0.18, col: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#f8fafc', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#ef4444', 0.09));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#cbd5e1', '#ef4444')
  },
  {
    name: 'Karate Blackbelt', cat: R18, c: ['#f8fafc', '#18181b', '#dc2626'], fx: 'shockwave',
    head(g, c) {
      C(g, 0, 0, 0.98, '#f8fafc', '#18181b', 0.07);
      // Red hachimaki headband with trailing knots!
      RR(g, -0.3, 0, 0.32, 1.9, 0.06, '#dc2626');
      eyePair(g, c, 'fierce', { ex: 0.36, ey: 0.38, er: 0.22, col: '#18181b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => RR(g, -0.32, 0, 0.28, w * 1.95, 0.04, '#18181b'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#18181b', '#dc2626')
  },
  {
    name: 'Boxing Champion-Belt', cat: R18, c: ['#dc2626', '#fbbf24', '#18181b'], fx: 'glints',
    head(g, c) {
      // Padded crimson boxing glove head!
      E(g, 0.1, 0, 1.08, 0.96, 0, '#dc2626', '#7f1d1d', 0.08);
      RR(g, -0.78, 0, 0.45, 1.38, 0.1, '#f8fafc', '#18181b', 0.05);
      eyePair(g, c, 'fierce', { ex: 0.38, ey: 0.4, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => C(g, -0.32, 0, 0.32, '#fbbf24', '#78350f', 0.06));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#dc2626')
  },
  {
    name: 'Ice Hockey-Puck-Trail', cat: R18, c: ['#f8fafc', '#18181b', '#ef4444'], fx: 'snow',
    head(g, c) {
      C(g, 0, 0, 0.98, '#18181b', '#ef4444', 0.08);
      eyePair(g, c, 'fierce', { ex: 0.36, ey: 0.38, er: 0.22, col: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#f8fafc', (g, c, w) => C(g, -0.32, 0, 0.28, '#18181b'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#18181b', '#ef4444')
  },
  {
    name: 'Skydiver Parachute', cat: R18, c: ['#2563eb', '#facc15', '#ef4444'], fx: 'mist',
    head(g, c) {
      g.beginPath(); g.arc(0, 0, 1.08, -PI * 0.65, PI * 0.65); g.closePath();
      g.fillStyle = '#2563eb'; g.fill(); g.strokeStyle = '#facc15'; g.lineWidth = 0.07; g.stroke();
      eyePair(g, c, 'sunglass', { ex: 0.42, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#2563eb', '#facc15', '#ef4444'];
      C(g, -0.32, 0, 0.68, cols[c.i % 3], '#ffffff', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#2563eb', '#ef4444')
  },
  {
    name: 'Rock Climber-Chalk', cat: R18, c: ['#475569', '#f97316', '#f8fafc'], fx: 'smoke',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.44, '#f97316', '#7c2d12', 0.07);
      eyePair(g, c, 'round', { ex: 0.38, ey: 0.38, er: 0.2, col: '#475569' });
    },
    seg(g, c) {
      // Climbing carabiner rope links!
      RR(g, -0.32, 0, 0.62, 1.15, 0.28, null, c.i % 2 ? '#f97316' : '#475569', 0.22);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#475569', '#f97316')
  },
  {
    name: 'Parkour Neon-Vault', cat: R18, c: ['#0f172a', '#22d3ee', '#f43f5e'], fx: 'neon_dots',
    head(g, c) {
      P(g, [-0.85, -0.78, 0.45, -0.78, 1.38, 0, 0.45, 0.78, -0.85, 0.78], '#0f172a', '#22d3ee', 0.07);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.36, er: 0.2, col: '#f43f5e' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#0f172a', (g, c, w) => L(g, [-0.66, -w * 0.5, 0.04, w * 0.5], c.i % 2 ? '#22d3ee' : '#f43f5e', 0.14));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#22d3ee', '#f43f5e')
  },
  {
    name: 'Kitesurf Wind-Wing', cat: R18, c: ['#0284c7', '#22d3ee', '#facc15'], fx: 'waves',
    head(g, c) {
      P(g, [-0.45, -1.25, 0.85, -0.75, 1.25, 0, 0.85, 0.75, -0.45, 1.25], '#22d3ee', '#0284c7', 0.07);
      eyePair(g, c, 'sunglass', { ex: 0.4, ey: 0.38, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const fl = Math.sin(c.t * 6 - c.i * 0.4) * 0.28;
      if (c.i % 3 === 1) for (const sd of [-1, 1]) P(g, [-0.4, sd * 0.5, 0.1, sd * 0.5, -0.3, sd * (1.55 + fl)], '#facc15');
      tubeSeg(g, c, 0.8, '#0284c7');
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#22d3ee', '#facc15')
  },
  {
    name: 'Rowing Scull-Gold', cat: R18, c: ['#1e3a8a', '#fbbf24', '#f8fafc'], fx: 'waves',
    head(g, c) {
      P(g, [-0.95, -0.68, 0.3, -0.65, 1.65, 0, 0.3, 0.65, -0.95, 0.68], '#1e3a8a', '#fbbf24', 0.07);
      eyePair(g, c, 'fierce', { ex: 0.35, ey: 0.32, er: 0.18, col: '#fbbf24' });
    },
    seg(g, c) {
      const row = Math.sin(c.t * 6 + c.i * 0.2) * 0.38;
      if (c.i % 2 === 1) for (const sd of [-1, 1]) L(g, [-0.32, sd * 0.5, -0.32 + row, sd * 1.48], '#fbbf24', 0.09);
      tubeSeg(g, c, 0.72, '#1e3a8a', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#f8fafc', 0.08));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#fbbf24', '#1e3a8a')
  },
  {
    name: 'Weightlifter Barbell', cat: R18, c: ['#334155', '#dc2626', '#2563eb'], fx: 'smoke',
    head(g, c) {
      const lift = Math.sin(c.t * 6) * 0.16;
      RR(g, lift, 0, 1.25, 1.98, 0.2, '#334155', '#09090b', 0.07);
      for (const sd of [-1, 1]) RR(g, lift, sd * 0.85, 0.85, 0.36, 0.08, '#dc2626');
      eyePair(g, c, 'fierce', { ex: 0.28 + lift, ey: 0.38, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      const lift = Math.sin(c.t * 6 - c.i * 0.4) * 0.16;
      if (c.i % 2 === 1) RR(g, -0.32 + lift, 0, 0.52, 1.56, 0.14, c.i % 4 === 1 ? '#dc2626' : '#2563eb', '#09090b', 0.06);
      else tubeSeg(g, c, 0.5, '#94a3b8');
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#334155', '#dc2626')
  },
  {
    name: 'Bowling Strike-Pin', cat: R18, c: ['#1e1b4b', '#f8fafc', '#ef4444'], fx: 'stars',
    head(g, c) {
      // Glossy black bowling ball with 3 finger holes!
      C(g, 0, 0, 1.02, '#1e1b4b', '#ef4444', 0.07);
      C(g, -0.45, -0.22, 0.14, '#09090b'); C(g, -0.45, 0.22, 0.14, '#09090b'); C(g, -0.2, 0, 0.14, '#09090b');
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.38, er: 0.22, col: '#f8fafc' });
    },
    seg(g, c) {
      const wob = Math.sin(c.t * 8 + c.i) * 0.15;
      E(g, -0.32, wob, 0.48, 0.72, wob * 0.5, '#f8fafc', '#18181b', 0.05);
      RR(g, -0.1, wob, 0.16, 0.72, 0.03, '#ef4444');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ef4444', '#f8fafc')
  },
  {
    name: 'Rodeo Bull-Horn', cat: R18, c: ['#78350f', '#d97706', '#dc2626'], fx: 'sand',
    head(g, c) {
      beastHead(g, c, { cranium: 'bovine', horns: 'bull', hornCol: '#fef3c7', col: '#78350f', muzzle: 'bear', muzCol: '#451a03', eyeStyle: 'fierce', eyeCol: '#dc2626' });
      // Brass nose ring!
      C(g, 1.18, 0, 0.24, null, '#fbbf24', 0.08);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.94, '#78350f', (g, c, w) => RR(g, -0.32, 0, 0.3, w * 1.9, 0.04, '#dc2626'));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#78350f', '#fef3c7')
  },
  {
    name: 'BMX Stunt-Peg', cat: R18, c: ['#cbd5e1', '#18181b', '#a3e635'], fx: 'electric',
    head(g, c) {
      g.save(); g.rotate(c.t * 4);
      C(g, 0, 0, 0.98, null, '#18181b', 0.18);
      for (let k = 0; k < 6; k++) L(g, [0, 0, Math.cos(k * TAU / 6) * 0.92, Math.sin(k * TAU / 6) * 0.92], '#cbd5e1', 0.05);
      g.restore();
      C(g, 0, 0, 0.42, '#a3e635');
      eyePair(g, c, 'sunglass', { ex: 0.34, ey: 0.38, er: 0.18, col: '#a3e635' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.72, '#18181b', (g, c, w) => C(g, -0.32, 0, 0.2, '#a3e635'));
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#a3e635', '#18181b')
  },
  {
    name: 'Karate Nunchaku', cat: R18, c: ['#78350f', '#d97706', '#facc15'], fx: 'shockwave',
    head(g, c) {
      RR(g, 0.1, 0, 1.72, 1.15, 0.24, '#78350f', '#facc15', 0.07);
      eyePair(g, c, 'fierce', { ex: 0.45, ey: 0.34, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      if (c.i % 3 === 1) RR(g, -0.32, 0, 0.62, 1.05, 0.18, '#78350f', '#facc15', 0.06);
      else C(g, -0.32, 0, 0.24, null, '#cbd5e1', 0.1);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#d97706', '#facc15')
  },
  {
    name: 'Lacrosse Net-Stick', cat: R18, c: ['#1e3a8a', '#22d3ee', '#f8fafc'], fx: 'lasers',
    head(g, c) {
      E(g, 0.15, 0, 1.08, 0.88, 0, '#1e3a8a', '#22d3ee', 0.09);
      for (let k = -2; k <= 2; k++) L(g, [-0.5, k * 0.28, 0.8, k * 0.24], '#f8fafc', 0.04);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.38, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.78, '#1e3a8a', (g, c, w) => C(g, -0.32, 0, 0.22, '#f8fafc', '#22d3ee', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#22d3ee', '#f8fafc')
  },
  {
    name: 'Track Hurdle-Sprint', cat: R18, c: ['#dc2626', '#f8fafc', '#38bdf8'], fx: 'confetti',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.48, 0.42, '#dc2626', '#f8fafc', 0.08);
      eyePair(g, c, 'fierce', { ex: 0.4, ey: 0.38, er: 0.22, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#dc2626', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#f8fafc', 0.22));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#38bdf8')
  },
  {
    name: 'Gymnast Ribbon-Swirl', cat: R18, c: ['#ec4899', '#facc15', '#a855f7'], fx: 'sparkle',
    head(g, c) {
      C(g, 0, 0, 0.94, '#ec4899', '#facc15', 0.07);
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const wv = Math.sin(c.t * 8 - c.i * 0.55) * 0.62;
      const col = lerpC('#ec4899', '#a855f7', 0.5 + 0.5 * Math.sin(c.i * 0.5));
      L(g, [-0.68, wv * 0.8, 0.04, -wv * 0.8], col, 0.42);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#facc15')
  },
  {
    name: 'Ping-Pong Spin-Pro', cat: R18, c: ['#dc2626', '#18181b', '#f8fafc'], fx: 'neon_dots',
    head(g, c) {
      C(g, 0.15, 0, 0.98, '#dc2626', '#18181b', 0.08);
      RR(g, -0.95, 0, 0.65, 0.36, 0.08, '#d97706', '#78350f', 0.05);
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.2, col: '#f8fafc' });
    },
    seg(g, c) {
      const b = Math.abs(Math.sin(c.t * 9 - c.i * 0.5)) * 0.42;
      C(g, -0.32, (c.i % 2 ? -1 : 1) * b, 0.54, '#f8fafc', '#dc2626', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#dc2626', '#f8fafc')
  },
  {
    name: 'Cycling Peloton', cat: R18, c: ['#eab308', '#18181b', '#ef4444'], fx: 'neon_dots',
    head(g, c) {
      // Aerodynamic teardrop time-trial cycling helmet!
      P(g, [-1.25, -0.38, 0.1, -0.82, 1.38, 0, 0.1, 0.82, -1.25, 0.38], '#eab308', '#18181b', 0.07);
      eyePair(g, c, 'sunglass', { ex: 0.48, ey: 0.36, er: 0.2, col: '#ef4444' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#eab308', (g, c, w) => RR(g, -0.32, 0, 0.32, w * 1.9, 0.04, c.i % 2 ? '#18181b' : '#ef4444'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#eab308', '#18181b')
  }
];

return SPECS.map(buildSkin);

})();
const REALMS_19_20 = (() => {

const R19 = 'Holiday Celebration';
const R20 = 'Optical Illusions';

const SPECS = [
  // ===================== REALM 19: HOLIDAY CELEBRATION (25) =====================
  {
    name: 'Firework Grand-Finale', cat: R19, c: ['#0f172a', '#f43f5e', '#facc15'], fx: 'stars',
    head(g, c) {
      const pu = 0.85 + 0.22 * Math.sin(c.t * 8);
      STAR(g, 0, 0, 10, 1.18 * pu, 0.48, c.t, '#facc15', '#f43f5e', 0.05);
      eyePair(g, c, 'star', { ex: 0.3, ey: 0.36, er: 0.2, col: '#f43f5e' });
    },
    seg(g, c) {
      const cols = ['#f43f5e', '#facc15', '#38bdf8', '#a855f7'];
      STAR(g, -0.32, 0, 8, 0.74, 0.3, c.t * 2 + c.i, cols[c.i % 4]);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f43f5e', '#facc15')
  },
  {
    name: 'New Year-Champagne', cat: R19, c: ['#fbbf24', '#fef3c7', '#ffffff'], fx: 'gold_coins',
    head(g, c) {
      RR(g, -0.1, 0, 1.56, 1.25, 0.22, '#166534', '#fbbf24', 0.07);
      // Popping gold cork & fizzing bubbles!
      C(g, 1.15 + Math.sin(c.t * 8) * 0.14, 0, 0.28, '#d97706', '#78350f', 0.05);
      eyePair(g, c, 'star', { ex: 0.28, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#fbbf24', (g, c, w) => C(g, -0.32, Math.sin(c.t * 9 + c.i) * 0.35, 0.2, '#ffffff'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fef3c7', '#fbbf24')
  },
  {
    name: 'Lantern Festival-Sky', cat: R19, c: ['#dc2626', '#f97316', '#fde047'], fx: 'fireflies',
    head(g, c) {
      E(g, 0, 0, 1.0, 0.95, 0, '#dc2626', '#fde047', 0.07);
      for (let k = -1; k <= 1; k++) L(g, [-0.8, k * 0.3, 0.8, k * 0.3], '#f97316', 0.08);
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.22, col: '#fde047' });
    },
    seg(g, c) {
      const pu = 0.85 + 0.15 * Math.sin(c.t * 5 - c.i * 0.5);
      E(g, -0.32, 0, 0.54 * pu, 0.72 * pu, 0, '#f97316', '#fde047', 0.06);
      C(g, -0.32, 0, 0.25 * pu, '#fef08a');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Halloween Jack-O-Lantern', cat: R19, c: ['#ea580c', '#18181b', '#fde047'], fx: 'bats',
    head(g, c) {
      C(g, 0, 0, 1.02, '#ea580c', '#7c2d12', 0.07);
      RR(g, -0.95, 0, 0.38, 0.26, 0.06, '#15803d');
      // Jagged glowing pumpkin smile!
      P(g, [0.55, -0.45, 0.78, -0.2, 0.58, 0, 0.78, 0.2, 0.55, 0.45], '#fde047');
      eyePair(g, c, 'fierce', { ex: 0.28, ey: 0.4, er: 0.24, col: '#fde047' });
    },
    seg(g, c) {
      E(g, -0.32, 0, 0.52, 0.72, 0, c.i % 2 ? '#ea580c' : '#18181b', '#fde047', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ea580c', '#fde047')
  },
  {
    name: 'Carnival Confetti-Cannon', cat: R19, c: ['#ec4899', '#facc15', '#22d3ee'], fx: 'confetti',
    head(g, c) {
      P(g, [-0.85, -0.62, 1.15, -0.98, 1.15, 0.98, -0.85, 0.62], '#ec4899', '#facc15', 0.07);
      eyePair(g, c, 'star', { ex: 0.25, ey: 0.4, er: 0.22, col: '#22d3ee' });
    },
    seg(g, c) {
      const cols = ['#ec4899', '#facc15', '#22d3ee', '#4ade80'];
      tubeSeg(g, c, 0.86, cols[c.i % 4], (g, c, w) => STAR(g, -0.32, 0, 4, 0.36, 0.14, c.t * 3 + c.i, cols[(c.i + 2) % 4]));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ec4899', '#22d3ee')
  },
  {
    name: 'Birthday Sparkler-Cake', cat: R19, c: ['#f472b6', '#fef3c7', '#fbbf24'], fx: 'sparkle',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.68, 0.22, '#fef3c7', '#f472b6', 0.09);
      RR(g, 0.15, 0, 0.65, 1.56, 0.16, '#f472b6');
      // Lit birthday candle!
      RR(g, -0.95, 0, 0.56, 0.2, 0.04, '#38bdf8');
      C(g, -1.32, 0, 0.22 + 0.06 * Math.sin(c.t * 14), '#fbbf24');
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      const cols = ['#f472b6', '#fef3c7', '#38bdf8'];
      RR(g, -0.32, 0, 0.6, 1.4, 0.14, cols[c.i % 3], '#f472b6', 0.05);
      C(g, -0.32, (c.i % 2 ? -0.3 : 0.3), 0.14, '#fbbf24');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#fbbf24', '#f472b6')
  },
  {
    name: 'Diwali Rangoli-Glow', cat: R19, c: ['#f97316', '#ec4899', '#facc15'], fx: 'ember',
    head(g, c) {
      STAR(g, 0, 0, 8, 1.08, 0.68, c.t * 0.5, '#f97316', '#facc15', 0.06);
      STAR(g, 0, 0, 8, 0.65, 0.35, -c.t * 0.5, '#ec4899');
      eyePair(g, c, 'glow', { ex: 0.3, ey: 0.34, er: 0.2, col: '#facc15' });
    },
    seg(g, c) {
      STAR(g, -0.32, 0, 6, 0.72, 0.42, c.i * 0.4, c.i % 2 ? '#ec4899' : '#f97316', '#facc15', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#facc15')
  },
  {
    name: 'Winter Sleigh-Bell', cat: R19, c: ['#dc2626', '#f8fafc', '#fbbf24'], fx: 'snow',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'stag', hornCol: '#fbbf24', col: '#92400e', muzzle: 'canine', muzCol: '#fef3c7', noseCol: '#dc2626', eyeStyle: 'kawaii' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#dc2626', (g, c, w) => C(g, -0.32, 0, 0.24, '#fbbf24', '#78350f', 0.05));
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#dc2626', '#f8fafc')
  },
  {
    name: 'Valentine Cupid-Arrow', cat: R19, c: ['#e11d48', '#fda4af', '#fef08a'], fx: 'heart',
    head(g, c) {
      heartP(g, 0.1, 0, 1.12, -PI / 2, '#e11d48', '#881337', 0.07);
      eyePair(g, c, 'heart', { ex: 0.28, ey: 0.38, er: 0.22, col: '#fda4af' });
    },
    seg(g, c) {
      heartP(g, -0.32, 0, 0.72, -PI / 2, c.i % 2 ? '#fda4af' : '#e11d48', '#fef08a', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#fda4af', '#e11d48')
  },
  {
    name: 'St. Patrick Gold-Pot', cat: R19, c: ['#16a34a', '#fbbf24', '#bbf7d0'], fx: 'gold_coins',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.56, 0.24, '#16a34a', '#fbbf24', 0.08);
      RR(g, -0.3, 0, 0.32, 1.92, 0.08, '#15803d', '#fbbf24', 0.05);
      eyePair(g, c, 'star', { ex: 0.38, ey: 0.38, er: 0.2, col: '#fbbf24' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.62, '#fbbf24', '#b45309', 0.07);
      C(g, -0.32, 0, 0.34, null, '#fef08a', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#16a34a', '#fbbf24')
  },
  {
    name: 'Easter Painted-Egg', cat: R19, c: ['#f472b6', '#67e8f9', '#fde047'], fx: 'petals',
    head(g, c) {
      beastHead(g, c, { cranium: 'feline', ears: 'rabbit', col: '#f472b6', earCol: '#fde047', earIn: '#f472b6', muzzle: 'feline', noseCol: '#f43f5e', whiskers: true, eyeStyle: 'kawaii' });
    },
    seg(g, c) {
      const cols = ['#f472b6', '#67e8f9', '#fde047'];
      E(g, -0.32, 0, 0.56, 0.7, 0, cols[c.i % 3], '#ffffff', 0.06);
      L(g, [-0.32, -0.58, -0.32, 0.58], '#ffffff', 0.08);
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#f472b6', '#fde047')
  },
  {
    name: 'Mardi Gras-Beads', cat: R19, c: ['#7e22ce', '#16a34a', '#fbbf24'], fx: 'confetti',
    head(g, c) {
      E(g, 0, 0, 0.94, 1.15, 0, '#7e22ce', '#fbbf24', 0.08);
      eyePair(g, c, 'fierce', { ex: 0.34, ey: 0.42, er: 0.22, col: '#fbbf24' });
    },
    seg(g, c) {
      const cols = ['#7e22ce', '#16a34a', '#fbbf24'];
      C(g, -0.32, 0, 0.56, cols[c.i % 3], '#ffffff', 0.05);
      sheen(g, -0.22, -0.2, 0.18, 0.1, 0.7);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#7e22ce', '#fbbf24')
  },
  {
    name: 'Lunar Dragon-Pearl', cat: R19, c: ['#dc2626', '#fbbf24', '#22c55e'], fx: 'ember',
    head(g, c) {
      beastHead(g, c, { cranium: 'dragon', horns: 'dragon', hornCol: '#fbbf24', col: '#dc2626', mane: '#fbbf24', maneN: 12, maneR: 1.5, eyeStyle: 'glow', eyeCol: '#fbbf24' });
      C(g, 1.65, 0, 0.22, '#fef08a', '#fbbf24', 0.04);
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#dc2626', (g, c, w) => C(g, -0.32, 0, 0.22, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#dc2626', '#fbbf24')
  },
  {
    name: 'Summer Beach-Umbrella', cat: R19, c: ['#f43f5e', '#facc15', '#38bdf8'], fx: 'waves',
    head(g, c) {
      const cols = ['#f43f5e', '#f8fafc', '#facc15', '#38bdf8'];
      g.save(); g.rotate(c.t * 1.4);
      for (let k = 0; k < 8; k++) {
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 1.04, (k * TAU) / 8, ((k + 1) * TAU) / 8); g.closePath();
        g.fillStyle = cols[k % 4]; g.fill();
      }
      g.restore();
      C(g, 0, 0, 0.25, '#ffffff');
    },
    seg(g, c) {
      const cols = ['#f43f5e', '#facc15', '#38bdf8'];
      tubeSeg(g, c, 0.86, cols[c.i % 3], (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#f8fafc', 0.14));
    },
    tail: (g, c) => tailTip(g, c, 'fluke', '#38bdf8', '#facc15')
  },
  {
    name: 'Snowglobe Shaker', cat: R19, c: ['#bae6fd', '#f8fafc', '#dc2626'], fx: 'snow',
    head(g, c) {
      C(g, 0, 0, 1.0, '#bae6fd', '#dc2626', 0.08);
      for (let k = 0; k < 4; k++) C(g, Math.cos(c.t * 4 + k * 1.5) * 0.55, Math.sin(c.t * 3 + k * 2) * 0.55, 0.1, '#ffffff');
      eyePair(g, c, 'kawaii', { ex: 0.34, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, '#bae6fd', '#f8fafc', 0.07);
      C(g, -0.32, Math.sin(c.t * 5 + c.i) * 0.3, 0.14, '#ffffff');
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#f8fafc', '#dc2626')
  },
  {
    name: 'Ribbon Gift-Box', cat: R19, c: ['#dc2626', '#fbbf24', '#16a34a'], fx: 'sparkle',
    head(g, c) {
      RR(g, 0, 0, 1.62, 1.62, 0.16, '#dc2626', '#fbbf24', 0.07);
      RR(g, 0, 0, 1.62, 0.34, 0.04, '#fbbf24');
      RR(g, 0, 0, 0.34, 1.62, 0.04, '#fbbf24');
      eyePair(g, c, 'kawaii', { ex: 0.4, ey: 0.42, er: 0.2 });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.6, 1.4, 0.1, c.i % 2 ? '#dc2626' : '#16a34a', '#fbbf24', 0.06);
      RR(g, -0.32, 0, 0.6, 0.26, 0.03, '#fbbf24');
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#fbbf24', '#dc2626')
  },
  {
    name: 'Party Blower-Horn', cat: R19, c: ['#2563eb', '#facc15', '#ec4899'], fx: 'confetti',
    head(g, c) {
      P(g, [-0.85, -0.5, 1.25, -0.95, 1.25, 0.95, -0.85, 0.5], '#2563eb', '#facc15', 0.07);
      eyePair(g, c, 'happy', { ex: 0.25, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const cols = ['#2563eb', '#facc15', '#ec4899'];
      tubeSeg(g, c, 0.82, cols[c.i % 3], (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, '#ffffff'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#ec4899', '#facc15')
  },
  {
    name: 'Trophy Championship', cat: R19, c: ['#eab308', '#fef08a', '#78350f'], fx: 'gold_coins',
    head(g, c) {
      // Gold cup + twin victory handles + glowing star!
      for (const sd of [-1, 1]) C(g, -0.1, sd * 0.88, 0.38, null, '#eab308', 0.14);
      P(g, [-0.75, -0.5, 0.95, -0.85, 0.95, 0.85, -0.75, 0.5], '#eab308', '#78350f', 0.07);
      eyePair(g, c, 'star', { ex: 0.32, ey: 0.36, er: 0.22, col: '#fef08a' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#eab308', (g, c, w) => STAR(g, -0.32, 0, 5, 0.3, 0.14, c.t, '#fef08a'));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#eab308', '#fef08a')
  },
  {
    name: 'Harvest Cornucopia', cat: R19, c: ['#b45309', '#ea580c', '#65a30d'], fx: 'leaves',
    head(g, c) {
      E(g, 0, 0, 1.05, 0.92, 0, '#b45309', '#78350f', 0.07);
      C(g, 0.65, -0.35, 0.3, '#ea580c'); C(g, 0.65, 0.35, 0.3, '#65a30d');
      eyePair(g, c, 'happy', { ex: 0.25, ey: 0.38, er: 0.2, col: '#fef3c7' });
    },
    seg(g, c) {
      const cols = ['#b45309', '#ea580c', '#65a30d', '#facc15'];
      E(g, -0.32, 0, 0.54, 0.68, 0, cols[c.i % 4], '#78350f', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ea580c', '#65a30d')
  },
  {
    name: 'Midnight Countdown', cat: R19, c: ['#1e1b4b', '#e2e8f0', '#fbbf24'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.02, '#1e1b4b', '#fbbf24', 0.09);
      L(g, [0, 0, Math.cos(c.t * 3) * 0.78, Math.sin(c.t * 3) * 0.78], '#fbbf24', 0.08);
      eyePair(g, c, 'star', { ex: 0.34, ey: 0.36, er: 0.2, col: '#e2e8f0' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#1e1b4b', (g, c, w) => STAR(g, -0.32, 0, 4, 0.36, 0.14, c.t * 2 + c.i, '#fbbf24'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#fbbf24', '#e2e8f0')
  },
  {
    name: 'Oktoberfest Pretzel', cat: R19, c: ['#2563eb', '#f8fafc', '#d97706'], fx: 'bubble',
    head(g, c) {
      C(g, 0, 0, 0.98, '#d97706', '#78350f', 0.08);
      RR(g, -0.2, 0, 0.45, 1.56, 0.1, '#2563eb');
      eyePair(g, c, 'happy', { ex: 0.38, ey: 0.38, er: 0.2, col: '#f8fafc' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, c.i % 2 ? '#2563eb' : '#f8fafc', (g, c, w) => RR(g, -0.32, 0, 0.26, w * 1.9, 0.04, c.i % 2 ? '#f8fafc' : '#2563eb'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#2563eb', '#f8fafc')
  },
  {
    name: 'Candy Cane-Peppermint', cat: R19, c: ['#dc2626', '#f8fafc', '#4ade80'], fx: 'snow',
    head(g, c) {
      C(g, 0, 0, 0.98, '#f8fafc', '#dc2626', 0.09);
      for (let k = 0; k < 6; k++) L(g, [0, 0, Math.cos(k * TAU / 6 + c.t) * 0.88, Math.sin(k * TAU / 6 + c.t) * 0.88], '#dc2626', 0.16);
      eyePair(g, c, 'kawaii', { ex: 0.36, ey: 0.36, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#f8fafc', (g, c, w) => L(g, [-0.6, -w, 0.0, w], '#dc2626', 0.28));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#dc2626', '#f8fafc')
  },
  {
    name: 'Spring Cherry-Picnic', cat: R19, c: ['#ef4444', '#f8fafc', '#84cc16'], fx: 'petals',
    head(g, c) {
      C(g, 0.15, -0.42, 0.56, '#ef4444', '#991b1b', 0.06);
      C(g, 0.15, 0.42, 0.56, '#ef4444', '#991b1b', 0.06);
      L(g, [-0.85, 0, 0.15, -0.42], '#84cc16', 0.1);
      L(g, [-0.85, 0, 0.15, 0.42], '#84cc16', 0.1);
      eyePair(g, c, 'kawaii', { ex: 0.25, ey: 0.42, er: 0.2 });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#f8fafc', (g, c, w) => RR(g, -0.32, c.i % 2 ? -w * 0.45 : w * 0.45, 0.62, w * 0.85, 0, '#ef4444'));
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#84cc16', '#ef4444')
  },
  {
    name: 'Bonfire Marshmallow', cat: R19, c: ['#78350f', '#f8fafc', '#f97316'], fx: 'ember',
    head(g, c) {
      RR(g, 0, 0, 1.56, 1.48, 0.36, '#f8fafc', '#92400e', 0.08);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      RR(g, -0.32, 0, 0.62, 1.38, 0.22, c.i % 2 ? '#f8fafc' : '#f97316', '#78350f', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fde047')
  },
  {
    name: 'Disco Ball-Countdown', cat: R19, c: ['#cbd5e1', '#f8fafc', '#a855f7'], fx: 'lasers',
    head(g, c) {
      C(g, 0, 0, 1.0, '#cbd5e1', '#475569', 0.07);
      for (let r = -1; r <= 1; r++) for (let cl = -1; cl <= 1; cl++) {
        RR(g, r * 0.42, cl * 0.42, 0.32, 0.32, 0.03, (r + cl + Math.floor(c.t * 4)) % 2 ? '#f8fafc' : '#a855f7');
      }
      eyePair(g, c, 'sunglass', { ex: 0.36, ey: 0.38, er: 0.2, col: '#a855f7' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.66, '#cbd5e1', '#475569', 0.06);
      STAR(g, -0.32, 0, 4, 0.38, 0.14, c.t * 3 + c.i, '#f8fafc');
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#a855f7', '#f8fafc')
  },

  // ===================== REALM 20: OPTICAL ILLUSIONS (25) =====================
  {
    name: 'Escher Impossible-Stairs', cat: R20, c: ['#e2e8f0', '#475569', '#0f172a'], fx: 'glints',
    head(g, c) {
      // Penrose impossible triangle!
      P(g, [-0.85, -0.95, 1.4, 0, -0.85, 0.95], '#e2e8f0', '#0f172a', 0.08);
      P(g, [-0.45, -0.45, 0.65, 0, -0.45, 0.45], '#475569', '#0f172a', 0.05);
      eyePair(g, c, 'spiral', { ex: 0.15, ey: 0.4, er: 0.2, col: '#0f172a' });
    },
    seg(g, c) {
      const sh = c.i % 3;
      RR(g, -0.32, 0, 0.62, 1.42, 0.04, sh === 0 ? '#e2e8f0' : sh === 1 ? '#64748b' : '#0f172a', '#0f172a', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#475569', '#e2e8f0')
  },
  {
    name: 'Hypnotic Black-White', cat: R20, c: ['#09090b', '#ffffff', '#64748b'], fx: 'shockwave',
    head(g, c) {
      C(g, 0, 0, 1.0, '#ffffff', '#09090b', 0.08);
      g.save(); g.rotate(c.t * 6);
      for (let k = 0; k < 6; k++) L(g, [0, 0, Math.cos(k * TAU / 6) * 0.95, Math.sin(k * TAU / 6) * 0.95], '#09090b', 0.24);
      g.restore();
      eyePair(g, c, 'spiral', { ex: 0.32, ey: 0.38, er: 0.24, col: '#09090b' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.9, '#ffffff', (g, c, w) => RR(g, -0.32, 0, 0.34, w * 1.98, 0, '#09090b'));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#09090b', '#ffffff')
  },
  {
    name: 'Kaleidoscope Mirror', cat: R20, c: ['#ec4899', '#22d3ee', '#facc15'], fx: 'crystals',
    head(g, c) {
      g.save(); g.rotate(c.t * 1.5);
      for (let k = 0; k < 6; k++) { g.rotate(TAU / 6); P(g, [0, 0, 0.95, -0.28, 0.95, 0.28], k % 2 ? '#ec4899' : '#22d3ee', '#facc15', 0.04); }
      g.restore();
      C(g, 0, 0, 0.35, '#facc15');
    },
    seg(g, c) {
      g.save(); g.translate(-0.32, 0); g.rotate(c.t * 2 + c.i * 0.5);
      STAR(g, 0, 0, 6, 0.72, 0.35, 0, c.i % 2 ? '#ec4899' : '#22d3ee', '#facc15', 0.05);
      g.restore();
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ec4899', '#22d3ee')
  },
  {
    name: 'Moire Interference', cat: R20, c: ['#f8fafc', '#18181b', '#38bdf8'], fx: 'waves',
    head(g, c) {
      C(g, 0, 0, 1.0, '#18181b', '#38bdf8', 0.06);
      for (let r = 0.25; r <= 0.9; r += 0.2) C(g, Math.sin(c.t * 3) * 0.14, 0, r, null, '#f8fafc', 0.05);
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#18181b', (g, c, w) => {
        for (let k = -2; k <= 2; k++) L(g, [-0.66, k * 0.28 + Math.sin(c.t * 6 + c.i) * 0.1, 0.04, k * 0.28], '#f8fafc', 0.06);
      });
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f8fafc', '#38bdf8')
  },
  {
    name: 'Chromatic Aberration', cat: R20, c: ['#22d3ee', '#ec4899', '#facc15'], fx: 'neon_dots',
    head(g, c) {
      const sh = 0.14 + 0.08 * Math.sin(c.t * 11);
      C(g, -sh, -sh, 0.94, '#22d3ee');
      C(g, sh, sh, 0.94, '#ec4899');
      C(g, 0, 0, 0.92, '#09090b', '#ffffff', 0.06);
      eyePair(g, c, 'robot', { ex: 0.36, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const sh = 0.14 * Math.sin(c.t * 9 + c.i);
      C(g, -0.32 - sh, -sh, 0.64, '#22d3ee');
      C(g, -0.32 + sh, sh, 0.64, '#ec4899');
      C(g, -0.32, 0, 0.56, '#09090b', '#ffffff', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#22d3ee', '#ec4899')
  },
  {
    name: 'Thermal Infrared-Cam', cat: R20, c: ['#1e1b4b', '#f97316', '#fef08a'], fx: 'plasma_rings',
    head(g, c) {
      E(g, 0, 0, 1.04, 0.94, 0, '#1e1b4b', '#f97316', 0.06);
      E(g, 0.05, 0, 0.72, 0.64, 0, '#dc2626');
      E(g, 0.1, 0, 0.42, 0.36, 0, '#fef08a');
      eyePair(g, c, 'glow', { ex: 0.36, ey: 0.38, er: 0.2, col: '#ffffff' });
    },
    seg(g, c) {
      const h = 0.5 + 0.5 * Math.sin(c.t * 4 - c.i * 0.4);
      tubeSeg(g, c, 0.88, lerpC('#1e1b4b', '#f97316', h), (g, c, w) => C(g, -0.32, 0, 0.24, '#fef08a'));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#f97316', '#fef08a')
  },
  {
    name: 'X-Ray Skeleton-Scan', cat: R20, c: ['#0f172a', '#22d3ee', '#e0f2fe'], fx: 'lasers',
    head(g, c) {
      E(g, 0, 0, 1.02, 0.92, 0, 'rgba(15,23,42,0.85)', '#22d3ee', 0.07);
      E(g, 0.1, 0, 0.72, 0.65, 0, null, '#e0f2fe', 0.08);
      eyePair(g, c, 'socket', { ex: 0.34, ey: 0.38, er: 0.24, col: '#22d3ee' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, 'rgba(15,23,42,0.8)', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#e0f2fe', 0.16);
        for (const sd of [-1, 1]) L(g, [-0.32, 0, -0.45, sd * w * 0.75], '#22d3ee', 0.09);
      });
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#22d3ee', '#e0f2fe')
  },
  {
    name: 'Hologram Foil-Tilt', cat: R20, c: ['#94a3b8', '#22d3ee', '#e879f9'], fx: 'glints',
    head(g, c) {
      const sh = lerpC('#22d3ee', '#e879f9', 0.5 + 0.5 * Math.sin(c.t * 5));
      POLY(g, 0, 0, 6, 1.02, 0, sh, '#ffffff', 0.07);
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.2, col: '#ffffff' });
    },
    seg(g, c) {
      const sh = lerpC('#22d3ee', '#e879f9', 0.5 + 0.5 * Math.sin(c.t * 5 - c.i * 0.4));
      tubeSeg(g, c, 0.86, sh, (g, c, w) => sheen(g, -0.32, -w * 0.3, 0.26, 0.16, 0.65));
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#22d3ee', '#e879f9')
  },
  {
    name: 'Oil-on-Water Iridescence', cat: R20, c: ['#09090b', '#a855f7', '#2dd4bf'], fx: 'bubble',
    head(g, c) {
      C(g, 0, 0, 1.0, '#09090b', '#2dd4bf', 0.07);
      C(g, -0.1, 0, 0.64, lerpC('#a855f7', '#2dd4bf', 0.5 + 0.5 * Math.sin(c.t * 3)));
      eyePair(g, c, 'spiral', { ex: 0.36, ey: 0.38, er: 0.22, col: '#facc15' });
    },
    seg(g, c) {
      const sh = lerpC('#a855f7', '#2dd4bf', 0.5 + 0.5 * Math.sin(c.t * 4 - c.i * 0.5));
      tubeSeg(g, c, 0.88, '#09090b', (g, c, w) => C(g, -0.32, Math.sin(c.i + c.t) * 0.25, 0.32, sh));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#a855f7', '#2dd4bf')
  },
  {
    name: 'CRT Scanline-VHS', cat: R20, c: ['#1e293b', '#4ade80', '#ec4899'], fx: 'binary',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.28, '#1e293b', '#4ade80', 0.08);
      const scan = Math.sin(c.t * 6) * 0.55;
      L(g, [-0.65, scan, 0.65, scan], 'rgba(74,222,128,0.6)', 0.12);
      for (let k = -2; k <= 2; k++) L(g, [-0.6, k * 0.26, 0.6, k * 0.26], 'rgba(255,255,255,0.2)', 0.04);
      eyePair(g, c, 'robot', { ex: 0.38, ey: 0.38, er: 0.22, col: '#ec4899' });
    },
    seg(g, c) {
      const jit = Math.sin(c.t * 14 + c.i) * 0.12;
      tubeSeg(g, c, 0.86, '#1e293b', (g, c, w) => {
        L(g, [-0.66, -w * 0.5 + jit, 0.04, -w * 0.5 + jit], '#4ade80', 0.08);
        L(g, [-0.66, w * 0.5 - jit, 0.04, w * 0.5 - jit], '#ec4899', 0.08);
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#4ade80', '#ec4899')
  },
  {
    name: 'ASCII Terminal-Green', cat: R20, c: ['#052e16', '#22c55e', '#86efac'], fx: 'binary',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.14, '#052e16', '#22c55e', 0.08);
      eyePair(g, c, 'robot', { ex: 0.36, ey: 0.38, er: 0.22, col: '#86efac' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#052e16', (g, c, w) => {
        L(g, [-0.45, -0.35, -0.2, 0, -0.45, 0.35], '#22c55e', 0.1);
        if (Math.sin(c.t * 8 + c.i) > 0) RR(g, -0.1, 0, 0.12, 0.45, 0.02, '#86efac');
      });
    },
    tail: (g, c) => tailTip(g, c, 'plug', '#22c55e', '#86efac')
  },
  {
    name: 'Voronoi Stained-Cell', cat: R20, c: ['#0ea5e9', '#10b981', '#fde047'], fx: 'spores',
    head(g, c) {
      POLY(g, 0, 0, 7, 1.0, 0, '#0ea5e9', '#fde047', 0.08);
      POLY(g, -0.2, -0.2, 5, 0.48, 0, '#10b981', '#0f172a', 0.05);
      eyePair(g, c, 'bug', { ex: 0.36, ey: 0.38, er: 0.22, col: '#fde047' });
    },
    seg(g, c) {
      const cols = ['#0ea5e9', '#10b981', '#fde047'];
      POLY(g, -0.32, 0, 6, 0.72, c.i * 0.3, cols[c.i % 3], '#0f172a', 0.06);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#10b981', '#fde047')
  },
  {
    name: 'Liquid Mercury-Chrome', cat: R20, c: ['#cbd5e1', '#f8fafc', '#38bdf8'], fx: 'glints',
    head(g, c) {
      const w = 1 + 0.08 * Math.sin(c.t * 6);
      E(g, 0.05, 0, 1.05 * w, 0.9 / w, 0, '#cbd5e1', '#475569', 0.07);
      sheen(g, -0.2, -0.35, 0.48, 0.18, 0.85);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const pu = 0.85 + 0.15 * Math.sin(c.t * 6 - c.i * 0.5);
      C(g, -0.32, 0, 0.68 * pu, '#cbd5e1', '#475569', 0.05);
      sheen(g, -0.2, -0.22, 0.24, 0.12, 0.85);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f8fafc', '#38bdf8')
  },
  {
    name: 'Ferrofluid Spike-Magnet', cat: R20, c: ['#09090b', '#334155', '#38bdf8'], fx: 'electric',
    head(g, c) {
      const sp = 0.2 + 0.16 * Math.sin(c.t * 8);
      STAR(g, 0, 0, 10, 1.2 + sp, 0.72, c.t * 0.5, '#09090b', '#38bdf8', 0.05);
      eyePair(g, c, 'glow', { ex: 0.34, ey: 0.38, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      const sp = 0.15 * Math.sin(c.t * 9 - c.i * 0.6);
      STAR(g, -0.32, 0, 8, 0.88 + sp, 0.52, c.i * 0.3, '#09090b', '#38bdf8', 0.04);
    },
    tail: (g, c) => tailTip(g, c, 'stinger', '#09090b', '#38bdf8')
  },
  {
    name: 'Vantablack Void-Eyes', cat: R20, c: ['#000000', '#09090b', '#ffffff'], fx: 'stars',
    head(g, c) {
      C(g, 0, 0, 1.0, '#000000', '#18181b', 0.05);
      eyePair(g, c, 'glow', { ex: 0.35, ey: 0.38, er: 0.25, col: '#ffffff' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, '#000000');
      if (Math.sin(c.t * 5 + c.i * 2) > 0.7) C(g, -0.32, 0, 0.09, '#ffffff');
    },
    tail: (g, c) => tailTip(g, c, 'taper', '#000000', '#ffffff')
  },
  {
    name: 'Glowstick Ultraviolet', cat: R20, c: ['#1e1b4b', '#a3e635', '#ec4899'], fx: 'neon_dots',
    head(g, c) {
      RR(g, 0, 0, 1.68, 1.38, 0.45, '#a3e635', '#ffffff', 0.06);
      eyePair(g, c, 'glow', { ex: 0.38, ey: 0.36, er: 0.22, col: '#ec4899' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.82, c.i % 2 ? '#a3e635' : '#ec4899', (g, c, w) => L(g, [-0.66, 0, 0.04, 0], '#ffffff', 0.16));
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#a3e635', '#ec4899')
  },
  {
    name: 'Laser Grid-80s', cat: R20, c: ['#3b0764', '#ec4899', '#22d3ee'], fx: 'lasers',
    head(g, c) {
      P(g, [-0.85, -0.82, 0.4, -0.78, 1.38, 0, 0.4, 0.78, -0.85, 0.82], '#3b0764', '#22d3ee', 0.07);
      // Synthwave striped sun disc!
      C(g, -0.15, 0, 0.48, '#ec4899');
      eyePair(g, c, 'sunglass', { ex: 0.42, ey: 0.36, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#3b0764', (g, c, w) => {
        L(g, [-0.66, 0, 0.04, 0], '#22d3ee', 0.06);
        RR(g, -0.32, 0, 0.16, w * 1.9, 0, '#ec4899');
      });
    },
    tail: (g, c) => tailTip(g, c, 'flame', '#ec4899', '#22d3ee')
  },
  {
    name: 'Fractal Mandelbrot', cat: R20, c: ['#312e81', '#f59e0b', '#22d3ee'], fx: 'plasma_rings',
    head(g, c) {
      C(g, 0, 0, 0.92, '#312e81', '#22d3ee', 0.06);
      for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + c.t; C(g, Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.34, '#f59e0b', '#22d3ee', 0.04); }
      eyePair(g, c, 'spiral', { ex: 0.32, ey: 0.36, er: 0.2, col: '#22d3ee' });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.62, '#312e81', '#f59e0b', 0.06);
      for (const sd of [-1, 1]) C(g, -0.32, sd * 0.72, 0.26, '#22d3ee');
    },
    tail: (g, c) => tailTip(g, c, 'nine_tail', '#f59e0b', '#22d3ee')
  },
  {
    name: 'Doodle Notebook-Pen', cat: R20, c: ['#f8fafc', '#2563eb', '#ef4444'], fx: 'ink',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.16, '#f8fafc', '#2563eb', 0.08);
      L(g, [-0.55, -0.78, -0.55, 0.78], '#ef4444', 0.06);
      eyePair(g, c, 'happy', { ex: 0.36, ey: 0.38, er: 0.22, col: '#2563eb' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.86, '#f8fafc', (g, c, w) => {
        L(g, [-0.66, -w * 0.35, 0.04, -w * 0.35], '#93c5fd', 0.04);
        L(g, [-0.66, w * 0.35, 0.04, w * 0.35], '#93c5fd', 0.04);
        STAR(g, -0.32, 0, 5, 0.28, 0.12, c.i, null, '#2563eb', 0.05);
      });
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#2563eb', '#ef4444')
  },
  {
    name: 'Low-Poly Geometric', cat: R20, c: ['#0284c7', '#22d3ee', '#e0f2fe'], fx: 'crystals',
    head(g, c) {
      beastHead(g, c, { cranium: 'canine', ears: 'wolf', col: '#0284c7', earCol: '#22d3ee', earIn: '#e0f2fe', eyeStyle: 'robot', eyeCol: '#e0f2fe' });
    },
    seg(g, c) {
      P(g, [-0.66, -0.72, 0.06, 0, -0.66, 0.72], c.i % 2 ? '#0284c7' : '#22d3ee', '#e0f2fe', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'spade', '#22d3ee', '#0284c7')
  },
  {
    name: 'Claymation Fingerprint', cat: R20, c: ['#ea580c', '#2dd4bf', '#fef3c7'], fx: 'sand',
    head(g, c) {
      C(g, 0, 0, 0.98, '#ea580c', '#9a3412', 0.07);
      // Clay thumbprint ridges!
      for (let r = 0.25; r <= 0.75; r += 0.22) C(g, -0.1, 0, r, null, '#fef3c7', 0.04);
      eyePair(g, c, 'kawaii', { ex: 0.38, ey: 0.38, er: 0.22 });
    },
    seg(g, c) {
      C(g, -0.32, 0, 0.68, c.i % 2 ? '#ea580c' : '#2dd4bf', '#fef3c7', 0.05);
    },
    tail: (g, c) => tailTip(g, c, 'bushy', '#ea580c', '#2dd4bf')
  },
  {
    name: 'Bubble Soap-Film', cat: R20, c: ['#f8fafc', '#f472b6', '#22d3ee'], fx: 'bubble',
    head(g, c) {
      const pu = 1 + 0.08 * Math.sin(c.t * 5);
      C(g, 0, 0, 1.0 * pu, 'rgba(255,255,255,0.28)', lerpC('#f472b6', '#22d3ee', 0.5 + 0.5 * Math.sin(c.t * 4)), 0.08);
      sheen(g, -0.25, -0.35, 0.35, 0.16, 0.8);
      eyePair(g, c, 'kawaii', { ex: 0.34, ey: 0.38, er: 0.2 });
    },
    seg(g, c) {
      const pu = 0.9 + 0.1 * Math.sin(c.t * 6 - c.i);
      C(g, -0.32, 0, 0.66 * pu, 'rgba(255,255,255,0.22)', c.i % 2 ? '#f472b6' : '#22d3ee', 0.07);
      sheen(g, -0.22, -0.24, 0.2, 0.1, 0.75);
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f472b6', '#22d3ee')
  },
  {
    name: 'Neon Chalk-Board', cat: R20, c: ['#0f172a', '#f472b6', '#38bdf8'], fx: 'neon_dots',
    head(g, c) {
      RR(g, 0, 0, 1.65, 1.56, 0.18, '#0f172a', '#38bdf8', 0.08);
      eyePair(g, c, 'star', { ex: 0.36, ey: 0.38, er: 0.22, col: '#f472b6' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.84, '#0f172a', (g, c, w) => heartP(g, -0.32, 0, 0.34, -PI / 2, null, c.i % 2 ? '#f472b6' : '#38bdf8', 0.09));
    },
    tail: (g, c) => tailTip(g, c, 'ribbon', '#f472b6', '#38bdf8')
  },
  {
    name: 'Double-Exposure Forest', cat: R20, c: ['#f8fafc', '#065f46', '#6ee7b7'], fx: 'mist',
    head(g, c) {
      beastHead(g, c, { cranium: 'fox', ears: 'stag', hornCol: '#6ee7b7', col: '#f8fafc', earCol: '#065f46', muzzle: 'canine', muzCol: '#e2e8f0', eyeStyle: 'glow', eyeCol: '#6ee7b7' });
    },
    seg(g, c) {
      tubeSeg(g, c, 0.88, '#065f46', (g, c, w) => {
        P(g, [-0.5, w, -0.32, -w * 0.65, -0.14, w], '#6ee7b7');
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#065f46', '#6ee7b7')
  },
  {
    name: 'Prism Split-Beam', cat: R20, c: ['#ffffff', '#ef4444', '#38bdf8'], fx: 'confetti',
    head(g, c) {
      P(g, [-0.85, -0.95, 1.45, 0, -0.85, 0.95], 'rgba(255,255,255,0.45)', '#ffffff', 0.08);
      eyePair(g, c, 'glow', { ex: 0.15, ey: 0.34, er: 0.2, col: '#38bdf8' });
    },
    seg(g, c) {
      // Full rainbow spectrum splitting along the beam!
      const rainbow = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
      tubeSeg(g, c, 0.84, '#09090b', (g, c, w) => {
        for (let k = 0; k < 6; k++) {
          g.fillStyle = rainbow[k];
          g.fillRect(-0.66, -w + (k * 2 * w) / 6, 0.7, (2 * w) / 6);
        }
      });
    },
    tail: (g, c) => tailTip(g, c, 'feather_fan', '#ef4444', '#38bdf8')
  }
];

return SPECS.map(buildSkin);

})();
return [].concat(REALMS_01_02, REALMS_03_04, REALMS_05_06, REALMS_07_08, REALMS_09_10, REALMS_11_12, REALMS_13_14, REALMS_15_16, REALMS_17_18, REALMS_19_20);
})();


export function buildNeonCatalog(__drawSphere) {
  function blitSprite(g,spr,sx,sy,sw,sh,dx,dy,dw,dh){ if(!spr||sw<=0||sh<=0||dw<=0||dh<=0)return; g.drawSprite(spr,dx,dy,dw,dh,sx,sy,sw,sh); }
  function textWidthOf(X,s){ try{ if(X&&typeof X.measureText==='function') return X.measureText(s).width; }catch(e){} return String(s).length*0.6*60; }
'use strict';
/* ---------- tuning ---------- */
var __gen=0;
'use strict';
/* ---------- tuning ---------- */
var R=4800, TAU=Math.PI*2, BOTS=30, BASE_SPEED=3.0, BOOST_MULT=2.3;
var STEP=1000/60;
var ORB_COLORS=['#ff4d6d','#ff9f1c','#ffe14a','#7bff4d','#2affb0','#2ad4ff','#4d7cff','#a05cff','#ff5cf0','#ff7b4d','#c6ff4d','#ffffff'];
var LB_COLORS=['#ffe14a','#ffb347','#ff8fa3','#7bff9a','#6fd8ff','#a9b8ff','#d6a0ff','#ff9ff3','#c6ff6a','#ffffff'];
var WORD_COLORS=['#7fe9ff','#8dff9a','#7fa8ff','#ffc89a','#fff08a','#ff9bd0','#c9a2ff'];
var NAMES=['Captain Wiggles','Slinky','Noodle','Glitchy','Pixel Python','Mamba Jamba','Coil Spring','Viper Vibes','Zigzag','Hissy Elliott','Sir Slidesalot','Orbivore','Night Crawler','Rattle Me','Ouroboros','Boa Constrictor','Lil Fang','Tail Chaser','Sneky Pete','Cobra Kai','Wormhole','Slither Sam','Anaconda','Flicker','Moss','Bubbles','Taipan','Kaa','Sidewinder','Basilisk','Jormungandr','Nagini','Python Pete','Scales','Zippy','Rico','Mr Noodle','Dune','Ember','Twist'];

/* ---------- colour helpers and 3D sphere sprites ---------- */
function rgbOf(h){var n=parseInt(h.slice(1),16);return [n>>16,(n>>8)&255,n&255];}
function mix(h,t,f){var a=rgbOf(h),b=t==='w'?[255,255,255]:[0,0,0];return 'rgb('+a.map(function(v,i){return Math.round(v+(b[i]-v)*f);}).join(',')+')';}
var sprCache={},__sprKeys=[];
function makeLRU(cap,destroyFn){
  var list=[];
  return {
    touch:function(item){
      var idx=list.indexOf(item);
      if(idx>=0)list.splice(idx,1);
      list.push(item);
      while(list.length>cap){
        var old=list.shift();
        if(old)destroyFn(old);
      }
    },
    clear:function(){
      while(list.length){
        var old=list.shift();
        if(old)destroyFn(old);
      }
    }
  };
}
var texLRU=makeLRU(42,function(o){if(o.tex){o.tex.width=0;o.tex.height=0;o.tex=null;}o.__gt=-1;});
var headLRU=makeLRU(42,function(o){if(o.hsp&&o.hsp.cv){o.hsp.cv.width=0;o.hsp.cv.height=0;}o.hsp=null;o.__gh=-1;});
var flagLRU=makeLRU(42,function(d){if(d.img){d.img.width=0;d.img.height=0;d.img=null;}d.__gi=-1;});
var coinLRU=makeLRU(36,function(d){if(d.sp){d.sp.width=0;d.sp.height=0;d.sp=null;}d.__gs=-1;});
function sphere(hex){
  if(sprCache[hex]&&sprCache[hex].width>0)return sprCache[hex];
  var S=256,fct=getNMSpriteFactory();if(!fct)return null;
  var sf=fct.createSurface(S,S),g=sf.ctx,h=S/2;
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  g.fillStyle=mix(hex,'k',.62);g.beginPath();g.arc(h,h,h,0,TAU);g.fill();
  var gr=g.createRadialGradient(h*.68,h*.6,h*.04,h,h,h*.95);
  gr.addColorStop(0,mix(hex,'w',.62));gr.addColorStop(.28,mix(hex,'w',.2));gr.addColorStop(.62,hex);gr.addColorStop(1,mix(hex,'k',.5));
  g.fillStyle=gr;g.beginPath();g.arc(h,h,h*.94,0,TAU);g.fill();
  g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=h*.07;g.beginPath();g.arc(h,h,h*.8,.12*Math.PI,.62*Math.PI);g.stroke();
  var sp=g.createRadialGradient(h*.64,h*.56,0,h*.64,h*.56,h*.3);
  sp.addColorStop(0,'rgba(255,255,255,.85)');sp.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=sp;g.beginPath();g.arc(h*.64,h*.56,h*.3,0,TAU);g.fill();
  __sprKeys.push(hex);
  if(__sprKeys.length>96){var oldk=__sprKeys.shift();if(oldk&&sprCache[oldk]){sprCache[oldk].width=0;sprCache[oldk].height=0;delete sprCache[oldk];}}
  sprCache[hex]=sf.finish();return sprCache[hex];
}

/* ---------- face drawing helpers (unit coordinates, +x is forward) ---------- */
function C(g,x,y,r,f,s,lw){g.beginPath();g.arc(x,y,r,0,TAU);if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.05;g.strokeStyle=s;g.stroke();}}
function E(g,x,y,rx,ry,rot,f,s,lw){g.beginPath();g.ellipse(x,y,rx,ry,rot||0,0,TAU);if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.05;g.strokeStyle=s;g.stroke();}}
function P(g,p,f,s,lw){g.beginPath();g.moveTo(p[0],p[1]);for(var i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);g.closePath();if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.05;g.strokeStyle=s;g.lineJoin='round';g.stroke();}}
function L(g,p,s,lw){g.beginPath();g.moveTo(p[0],p[1]);for(var i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);g.lineWidth=lw||.06;g.strokeStyle=s;g.lineCap='round';g.lineJoin='round';g.stroke();}
var SIDES=[1,-1];
var FACES={
 panda:{back:function(g,t){t=t||0;var w=Math.sin(t*4)*.04;SIDES.forEach(function(s){C(g,-.1+w,.82*s,.34,'#1b1b1b');C(g,-.08+w,.82*s,.15,'#4a4a4a');});},
  front:function(g,t){t=t||0;E(g,.3,.46,.36,.46,.55,'#1b1b1b');E(g,.3,-.46,.36,.46,-.55,'#1b1b1b');E(g,.88,0,.15+.02*Math.sin(t*5),.1,0,'#111');L(g,[.8,.02,.7,.14],'#222',.05);L(g,[.8,-.02,.7,-.14],'#222',.05);},
  eyes:{x:.3,y:.46,r:.28,st:'std'}},
 tiger:{back:function(g,t){t=t||0;var w=Math.sin(t*4.5)*.05;SIDES.forEach(function(s){C(g,-.15+w,.82*s,.3,'#f58a12');C(g,-.12+w,.82*s,.14,'#ffd9b0');});},
  front:function(g,t){t=t||0;SIDES.forEach(function(s){L(g,[0,.3*s,.28,.52*s],'#1a1208',.09);L(g,[-.15,.45*s,.12,.7*s],'#1a1208',.09);L(g,[.5,.88*s,.7,.7*s],'#1a1208',.07);C(g,.62,.62*s,.2,'#fff7e8');L(g,[.8,.25*s,1.3,.32*s+Math.sin(t*6+s)*.04],'rgba(255,255,255,.7)',.025);});P(g,[.84,.11,.84,-.11,1,0],'#ff8fa0');},
  eyes:{x:.3,y:.44,r:.3,st:'cat'}},
 fox:{back:function(g,t){t=t||0;var w=Math.sin(t*5)*.05;SIDES.forEach(function(s){P(g,[-.05,.45*s,-.6+w,1*s,.25,.95*s],'#e8691a');P(g,[-.2,.6*s,-.5+w,.93*s,0,.88*s],'#2a1408');});},
  front:function(g,t){t=t||0;E(g,.7,0,.5,.34,0,'#fff7ef');SIDES.forEach(function(s){C(g,.45,.66*s,.24,'#fff7ef');});C(g,1.02+.02*Math.sin(t*5),0,.1,'#111');},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 frog:{back:function(g,t){t=t||0;var p=.5+.04*Math.sin(t*4);SIDES.forEach(function(s){C(g,.1,.7*s,p,'#3fb83a','#1f6e1c',.06);});},
  front:function(g,t){t=t||0;var ch=Math.max(0,Math.sin(t*2.5))*.14;if(ch>.02)E(g,.55,0,.35+ch,.45+ch,0,'rgba(180,255,150,.45)');L(g,[1,-.5,.88,-.25,.84,0,.88,.25,1,.5],'#1f5e1c',.07);C(g,.95,.12,.04,'#1f5e1c');C(g,.95,-.12,.04,'#1f5e1c');},
  eyes:{x:.1,y:.7,r:.36,st:'std'}},
 cat:{back:function(g,t){t=t||0;var w=Math.sin(t*4.2)*.05;SIDES.forEach(function(s){P(g,[-.05,.5*s,-.5+w,1*s,.3,.95*s],'#8b94a3');P(g,[-.08,.62*s,-.35+w,.9*s,.15,.88*s],'#ffb3c1');});},
  front:function(g,t){t=t||0;var wt=Math.sin(t*5)*.05;L(g,[-.1,-.25,0,-.05,.1,-.25],'#4a505c',.07);L(g,[-.1,.25,0,.05,.1,.25],'#4a505c',.07);P(g,[.88,.1,.88,-.1,1,0],'#ff8fa6');SIDES.forEach(function(s){L(g,[.85,.22*s,1.4,.4*s+wt*s],'rgba(255,255,255,.85)',.03);L(g,[.85,.12*s,1.45,.15*s+wt*s],'rgba(255,255,255,.85)',.03);});},
  eyes:{x:.3,y:.44,r:.3,st:'cat'}},
 dog:{back:function(g,t){t=t||0;SIDES.forEach(function(s){E(g,-.05+Math.sin(t*5+s)*.05,.98*s,.26,.5,.25*s,'#5e3416');});},
  front:function(g,t){t=t||0;E(g,.74,0,.36,.3,0,'#f0d6b0');C(g,1,0,.12,'#151515');E(g,.9,.1+.03*Math.sin(t*7),.1,.06,.5,'#ff8fa6');},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 cow:{back:function(g,t){t=t||0;var w=Math.sin(t*3.8)*.05;SIDES.forEach(function(s){E(g,-.2+w,.95*s,.3,.17,.25*s,'#f7f7f7','#aaa',.04);E(g,-.2+w,.95*s,.18,.09,.25*s,'#ffb3c1');E(g,-.02,.62*s,.1,.26,.3*s,'#e9d8a6','#a89560',.03);});},
  front:function(g,t){t=t||0;C(g,.3,.5,.4,'#161616');E(g,.8,0,.4,.36+.02*Math.sin(t*3),.0,'#f6b6c4','#d98a9d',.04);C(g,.92,.15,.05,'#8a2a45');C(g,.92,-.15,.05,'#8a2a45');},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 pig:{back:function(g,t){t=t||0;var w=Math.sin(t*4.5)*.05;SIDES.forEach(function(s){P(g,[-.1,.55*s,-.55+w,1*s,.3,1*s],'#f2789a','#c85a7e',.04);});},
  front:function(g,t){t=t||0;var sn=Math.sin(t*6)*.04;E(g,.84,sn,.3,.28,0,'#ff7ea0','#d95a7e',.05);C(g,.9,.1+sn,.05,'#8a2a45');C(g,.9,-.1+sn,.05,'#8a2a45');},
  eyes:{x:.28,y:.46,r:.3,st:'std'}},
 lion:{back:function(g,t){t=t||0;var p=.05*Math.sin(t*3);C(g,-.2,0,1.62+p,'#7a3f14');C(g,-.2,0,1.42+p*.6,'#9a5520');C(g,-.2,0,1.2,'#b86a2a');SIDES.forEach(function(s){C(g,0,.88*s,.24,'#e8a23a','#9a6a22',.04);});},
  front:function(g){E(g,.74,0,.4,.34,0,'#ffe9bd');P(g,[.88,.1,.88,-.1,1.02,0],'#3a2012');L(g,[1,0,.9,.18],'#3a2012',.04);L(g,[1,0,.9,-.18],'#3a2012',.04);},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 bear:{back:function(g,t){t=t||0;var w=Math.sin(t*3.6)*.04;SIDES.forEach(function(s){C(g,-.05+w,.84*s,.32,'#7a4d22');C(g,-.02+w,.84*s,.16,'#d2a273');});},
  front:function(g){E(g,.74,0,.36,.3,0,'#dcb88a');C(g,.98,0,.12,'#151515');L(g,[.9,0,.8,-.1],'#5a3a1a',.04);},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 bunny:{back:function(g,t){t=t||0;SIDES.forEach(function(s){var fl=Math.sin(t*4+s*.5)*.08;E(g,-.85,.4*s,.8,.2,(.14+fl)*s,'#f4f4f4','#c9c9c9',.04);E(g,-.85,.4*s,.62,.1,(.14+fl)*s,'#ffb7c8');});},
  front:function(g,t){t=t||0;var wt=Math.sin(t*6)*.03;E(g,.74,0,.3,.24,0,'#fff');C(g,.96,wt,.09,'#ff7a9a');SIDES.forEach(function(s){L(g,[.9,.1*s,1.4,.3*s+wt],'rgba(120,120,120,.8)',.025);L(g,[.9,.04*s,1.45,.06*s+wt],'rgba(120,120,120,.8)',.025);});},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 dragon:{back:function(g,t){t=t||0;SIDES.forEach(function(s){P(g,[-.15,.5*s,-1.05,.95*s,-.55,.3*s],'#efe0b0','#a89560',.04);});for(var k=0;k<3;k++)P(g,[-.3-k*.22,.18+Math.sin(t*4+k)*.03,-.5-k*.22,0,-.3-k*.22,-.18+Math.sin(t*4+k)*.03],'#8e1414');},
  front:function(g,t){t=t||0;L(g,[.12,.12,.55,.62],'#6e0f0f',.08);L(g,[.12,-.12,.55,-.62],'#6e0f0f',.08);var em=.5+.5*Math.sin(t*8);C(g,.96,.13,.06,'rgba(255,140,40,'+(.4+.5*em)+')');C(g,.96,-.13,.06,'rgba(255,140,40,'+(.4+.5*em)+')');},
  eyes:{x:.3,y:.46,r:.28,st:'slit'}},
 unicorn:{back:function(g,t){t=t||0;var w=Math.sin(t*3)*.06;C(g,-.55,.3+w,.38,'#ff7bd3');C(g,-.55,-.3-w,.38,'#7bd3ff');C(g,-.78+w,0,.36,'#ffe27b');C(g,-.4,0,.3,'#9bff9b');SIDES.forEach(function(s){P(g,[-.05,.55*s,-.2,.98*s,.3,.9*s],'#fff','#d0c0e0',.04);});},
  front:function(g,t){t=t||0;P(g,[.6,.15,1.85,0,.6,-.15],'#ffd84a','#b8860b',.04);L(g,[.9,.1,.95,-.1],'#b8860b',.04);L(g,[1.15,.08,1.2,-.08],'#b8860b',.04);L(g,[1.4,.05,1.45,-.05],'#b8860b',.04);if(Math.sin(t*5)>.4){g.fillStyle='#fff';star4(g,1.85,0,.22);}C(g,.85,.2,.05,'#ffb3d0');C(g,.85,-.2,.05,'#ffb3d0');},
  eyes:{x:.3,y:.44,r:.3,st:'std'}},
 robot:{back:function(g,t){t=t||0;L(g,[-.1,0,-.6,0],'#8a93a3',.07);C(g,-.66,0,.13,Math.sin(t*8)>0?'#ff4d4d':'#7a1818');if(Math.sin(t*8)>0){C(g,-.66,0,.26,'rgba(255,77,77,.35)');}SIDES.forEach(function(s){C(g,-.1,.9*s,.1,'#6e7686');});},
  front:function(g,t){t=t||0;E(g,.38,0,.4,.64,0,'#1b2230');L(g,[.82,-.22,.82,.22],'#6e7686',.05);L(g,[.9,-.15,.9,.15],Math.sin(t*6)>0?'#27e0ff':'#6e7686',.04);},
  eyes:{x:.38,y:.3,r:.2,st:'robot'}},
 alien:{back:function(g,t){t=t||0;var w=Math.sin(t*4)*.08;SIDES.forEach(function(s){L(g,[-.1,.4*s,-.5+w,.7*s],'#5cc24f',.05);C(g,-.55+w,.74*s,.1+.03*Math.sin(t*7+s),'#c8ff7a');});},
  front:function(g){C(g,.95,.06,.025,'#2a6e22');C(g,.95,-.06,.025,'#2a6e22');L(g,[.82,-.14,.88,0,.82,.14],'#2a6e22',.04);},
  eyes:{x:.3,y:.5,r:.38,st:'alien'}},
 ghost:{front:function(g,t){t=t||0;E(g,.82,0,.1,.15+.03*Math.sin(t*5),0,'#10121c');SIDES.forEach(function(s){C(g,.52,.7*s,.14,'rgba(255,140,170,'+(.45+.2*Math.sin(t*4))+')');});},
  eyes:{x:.3,y:.42,r:.3,st:'ghost'}},
 pumpkin:{back:function(g,t){t=t||0;E(g,-.8,0,.3,.13,Math.sin(t*3)*.1,'#3c8a2e','#25601c',.04);},
  front:function(g,t){t=t||0;L(g,[0,-.95,.18,0,0,.95],'rgba(160,60,0,.55)',.06);L(g,[.5,-.8,.6,0,.5,.8],'rgba(160,60,0,.45)',.05);var gl=.5+.5*Math.sin(t*12);L(g,[.7,-.34,.78,-.17,.7,0,.78,.17,.7,.34],gl>.5?'#ffae2a':'#2a1000',.07);},
  eyes:{x:.35,y:.42,r:.26,st:'pump'}},
 skull:{front:function(g,t){t=t||0;P(g,[.64,0,.8,.1,.8,-.1],'#1a1a1a');L(g,[.98,-.3,.98,.3],'#2a2a2a',.05);[-.2,-.1,0,.1,.2].forEach(function(y){L(g,[.9,y,1,y],'#2a2a2a',.03);});L(g,[0,-.5,.1,-.3,0,-.15],'rgba(0,0,0,.4)',.025);if(Math.sin(t*6)>.4)SIDES.forEach(function(s){C(g,.3,.42*s,.22,'rgba(255,70,70,.35)');});},
  eyes:{x:.3,y:.42,r:.3,st:'socket'}},
 shark:{front:function(g,t){t=t||0;var sw=Math.sin(t*4)*.08;P(g,[.05,0,-.75,.2+sw,-.75,-.2+sw],'#46647a','#34505f',.04);SIDES.forEach(function(s){[0,1,2].forEach(function(k){L(g,[.05-k*.12,.75*s,-.1-k*.12,.55*s],'rgba(20,40,55,.6)',.04);});});L(g,[.9,-.42,1,-.28,.92,-.14,1.02,0,.92,.14,1,.28,.9,.42],'#fff',.08);},
  eyes:{x:.5,y:.6,r:.2,st:'std'}},
 monkey:{back:function(g,t){t=t||0;var w=Math.sin(t*4.5)*.05;SIDES.forEach(function(s){C(g,w,.98*s,.3,'#7a4a28');C(g,.04+w,.98*s,.16,'#e0b48a');});},
  front:function(g){C(g,.56,.3,.36,'#ecc9a0');C(g,.56,-.3,.36,'#ecc9a0');E(g,.8,0,.36,.3,0,'#ecc9a0');C(g,.94,.07,.035,'#3a2412');C(g,.94,-.07,.035,'#3a2412');L(g,[.8,-.2,.88,-.1,.8,0,.88,.1,.8,.2],'#8a5a36',.03);},
  eyes:{x:.3,y:.4,r:.3,st:'std'}}
};
var _f=FACES;
_f.flame={back:function(g,t){t=t||0;[-1,0,1].forEach(function(k){var len=1.05+Math.sin(t*9+k*2)*.15;P(g,[-.25,k*.45+.28,-len,k*.45+Math.sin(t*7+k)*.1,-.25,k*.45-.28],'#ff6a12');P(g,[-.25,k*.45+.16,-len*.7,k*.45,-.25,k*.45-.16],'#ffd84a');});}};
_f.icy={back:function(g,t){t=t||0;SIDES.forEach(function(s){P(g,[-.2,.55*s,-.95,.8*s,-.45,.35*s],'#bfeaff','#ffffff',.04);P(g,[-.1,.9*s,-.55,1.25*s,-.5,.7*s],'#9fd8ff','#ffffff',.04);});P(g,[-.3,.12,-1,0,-.3,-.12],'#dff5ff','#ffffff',.04);if(Math.sin(t*5)>.4){g.fillStyle='#fff';star4(g,-.75,.5,.2);star4(g,-.6,-.55,.18);}}};
_f.bolt={front:function(g,t){t=t||0;var fl=Math.sin(t*14)>.2;P(g,[.55,0,.2,.14,.32,.02,-.05,.2,.25,-.1,.12,-.02],fl?'#ffffff':'#ffe83a','#fff4a0',.03);}};
_f.crown={front:function(g,t){t=t||0;C(g,-.1,0,.58,null,'#ffd34a',.1);for(var k=0;k<7;k++){var a=k/7*TAU;C(g,-.1+Math.cos(a)*.58,Math.sin(a)*.58,.1,'#ffd34a');}C(g,-.1,0,.12,'#ff3b5c');if(Math.sin(t*5)>.3){g.fillStyle='#fff';star4(g,-.1,0,.25);}}};
_f.halo={front:function(g,t){t=t||0;var pa=g.globalAlpha;g.globalAlpha=pa*(.6+.25*Math.sin(t*3));C(g,0,0,1.18,null,'#fff1a0',.09);g.globalAlpha=pa;}};
_f.horns={back:function(g,t){t=t||0;SIDES.forEach(function(s){P(g,[-.1,.45*s,-.9,.9*s,-.55,.3*s],'#a00f1f','#400000',.04);if(Math.sin(t*6+s)>.3)C(g,-.9,.9*s,.09,'#ff7a2a');});}};
function drawEyes(g,f,look,over){
  var e=over||(f&&f.eyes)||{x:.28,y:.44,r:.36,st:'std'};
  var la=look*1.15,cl=Math.cos(la),sl=Math.sin(la);
  for(var i=0;i<2;i++){
    var side=i?-1:1,ex=e.x,ey=e.y*side,er=e.r,st=e.st;
    if(st==='glow'){C(g,ex,ey,er,'#101018');C(g,ex,ey,er*.82,e.col||'#fff');C(g,ex+cl*er*.28,ey+sl*er*.28,er*.3,'#101018');C(g,ex-er*.25,ey-er*.25,er*.18,'rgba(255,255,255,.9)');continue;}
    if(st==='robot'){C(g,ex,ey,er,'#0a1a2a');C(g,ex,ey,er*.82,'#27e0ff');C(g,ex+cl*er*.3,ey+sl*er*.3,er*.35,'#eaffff');continue;}
    if(st==='alien'){E(g,ex,ey,er,er*.64,side*.55,'#07070d');E(g,ex+cl*.1-.07,ey+sl*.1-.07,.09,.05,side*.55,'rgba(255,255,255,.8)');continue;}
    if(st==='ghost'){E(g,ex,ey,.2,.28,0,'#10121c');C(g,ex+cl*.06-.05,ey+sl*.08-.08,.06,'rgba(255,255,255,.85)');continue;}
    if(st==='pump'){P(g,[ex+.3,ey,ex-.2,ey-.27,ex-.2,ey+.27],'#2a1000');P(g,[ex+.2+cl*.05,ey+sl*.05,ex-.1,ey-.15,ex-.1,ey+.15],'#ffd23a');continue;}
    if(st==='socket'){C(g,ex,ey,er,'#0c0c10');C(g,ex+cl*er*.35,ey+sl*er*.35,er*.28,'#ff4a4a');continue;}
    C(g,ex,ey,er,'#fff','rgba(0,0,0,.55)',.07);
    g.beginPath();g.arc(ex,ey,er*.86,Math.PI*1.05,Math.PI*1.95);g.lineWidth=.06;g.strokeStyle='rgba(0,0,0,.13)';g.stroke();
    var pr=er*.52,po=er*.44;
    if(st==='slit'||st==='cat'){
      C(g,ex,ey,er*.86,st==='cat'?'#d8f05a':'#ffd23a');
      E(g,ex+cl*po*.5,ey+sl*po*.5,pr*.36,pr*1.05,0,'#0d0d12');
    }else{
      C(g,ex+cl*po,ey+sl*po,pr,'#0d0d12');
      C(g,ex+cl*po-pr*.3,ey+sl*po-pr*.3,pr*.28,'rgba(255,255,255,.85)');
    }
  }
}

/* ---------- premium skins: every body slice and the head are drawn in code ---------- */
/* Drawing space: +x is the direction of travel, the body is 1 unit half-width. Each slice is painted over by the slice nearer the head,
   so only its rear half (x from -.6 to -.05) stays visible; details are placed there (BX is the middle of that strip). */
var PCX={i:0,n:0,r:1,t:0,odo:0,look:0,hi:true};
var BX=-.32;
function RR(g,x,y,w,h,rd,f,s,lw){
  var x0=x-w/2,y0=y-h/2,rr=Math.min(rd,w/2,h/2);
  g.beginPath();g.moveTo(x0+rr,y0);g.lineTo(x0+w-rr,y0);g.quadraticCurveTo(x0+w,y0,x0+w,y0+rr);g.lineTo(x0+w,y0+h-rr);g.quadraticCurveTo(x0+w,y0+h,x0+w-rr,y0+h);
  g.lineTo(x0+rr,y0+h);g.quadraticCurveTo(x0,y0+h,x0,y0+h-rr);g.lineTo(x0,y0+rr);g.quadraticCurveTo(x0,y0,x0+rr,y0);g.closePath();
  if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.05;g.strokeStyle=s;g.stroke();}
}
function SH(g,x,y,w,h){g.fillStyle='rgba(255,255,255,.2)';g.fillRect(x-w/2,y-h/2,w,h*.34);g.fillStyle='rgba(0,0,0,.24)';g.fillRect(x-w/2,y+h*.18,w,h*.32);}
function STAR(g,x,y,ro,ri,rot,f,s,lw){
  g.beginPath();for(var k=0;k<10;k++){var a=rot+k*Math.PI/5-Math.PI/2,rr=k%2?ri:ro;g.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}g.closePath();
  if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.05;g.strokeStyle=s;g.lineJoin='round';g.stroke();}
}
function polyP(g,n,rad,f,s,lw,rot){
  g.beginPath();for(var k=0;k<n;k++){var an=(rot||0)+k*TAU/n;g.lineTo(Math.cos(an)*rad,Math.sin(an)*rad);}g.closePath();
  if(f){g.fillStyle=f;g.fill();}if(s){g.lineWidth=lw||.04;g.strokeStyle=s;g.lineJoin='round';g.stroke();}
}
function lerpC(a,b,t){var x=rgbOf(a),y=rgbOf(b);return 'rgb('+Math.round(x[0]+(y[0]-x[0])*t)+','+Math.round(x[1]+(y[1]-x[1])*t)+','+Math.round(x[2]+(y[2]-x[2])*t)+')';}
function segAng(sg,i,n){var a=sg[i-1],b=i<n-1?sg[i+1]:sg[i];return Math.atan2(a.y-b.y,a.x-b.x);}

/* ----- vehicles: a convoy of cars; tyres and tracks roll with the distance travelled ----- */
function wheel(g,c,x,y,len,wid,col){
  RR(g,x,y,len,wid,.1,col||'#15151a');
  var sp=.3,ph=(c.odo/c.r)%sp;g.strokeStyle='rgba(255,255,255,.24)';g.lineWidth=.07;g.beginPath();
  for(var k=-len/2+ph;k<len/2-.03;k+=sp){g.moveTo(x+k,y-wid/2+.05);g.lineTo(x+k,y+wid/2-.05);}g.stroke();
  g.fillStyle='rgba(255,255,255,.14)';g.fillRect(x-len/2+.03,y-wid/2+.02,len-.06,wid*.22);
}
function track(g,c,x,y,len){
  RR(g,x,y,len,.5,.14,'#18181c');
  var sp=.24,ph=(c.odo/c.r)%sp;g.strokeStyle='rgba(255,255,255,.22)';g.lineWidth=.06;g.beginPath();
  for(var k=-len/2+ph;k<len/2-.03;k+=sp){g.moveTo(x+k,y-.2);g.lineTo(x+k,y+.2);}g.stroke();
  g.fillStyle='#3a3a42';for(var q=-len/2+.22;q<len/2;q+=.6){g.beginPath();g.arc(x+q,y,.13,0,TAU);g.fill();}
}
function bar(g,c,w,f,x){ /* flashing light bar */
  RR(g,x,0,.34,w*1.5,.05,'#1b1b22');
  RR(g,x,-w*.37,.26,w*.65,.04,f?'#ff4040':'#6a1515');
  RR(g,x,w*.37,.26,w*.65,.04,f?'#1c2f77':'#4d80ff');
  if(c.hi){g.save();g.globalCompositeOperation='lighter';g.fillStyle=f?'rgba(255,50,50,.4)':'rgba(70,120,255,.4)';g.beginPath();g.arc(x,f?-w*.37:w*.37,.8,0,TAU);g.fill();g.restore();}
}
function carSeg(g,c,Q){
  var gn=Q.gn,role=(c.i-1)%gn,gi=((c.i-1)/gn)|0,w=Q.w,k,e,ww=(role===0||role===gn-1)?w*.92:w;
  if(Q.tracks){track(g,c,BX,Q.wy,1.2);track(g,c,BX,-Q.wy,1.2);}
  else for(k=0;k<Q.wh.length;k++){e=Q.wh[k];if(e[0]===role){wheel(g,c,BX,e[3],e[1]*2,e[2],Q.wc);wheel(g,c,BX,-e[3],e[1]*2,e[2],Q.wc);}}
  var col=Q.slab?Q.slab(role,gi):Q.body;
  RR(g,0,0,1.22,ww*2,.06,col);SH(g,0,0,1.15,ww*1.9);
  g.fillStyle='rgba(0,0,0,.3)';g.fillRect(-.63,-ww,.05,ww*2);
  if(Q.cab.indexOf(role)>=0){
    RR(g,BX,0,.52,w*1.5,.12,Q.roof||col);SH(g,BX,0,.5,w*1.4);
    if(role===Q.cab[0])RR(g,-.12,0,.2,w*1.35,.05,Q.glass);
    if(role===Q.cab[Q.cab.length-1])RR(g,-.52,0,.16,w*1.35,.05,Q.glass);
  }
  if(role===0){RR(g,-.1,0,.1,w*1.7,.03,Q.trim);C(g,-.13,w*.6,.1,'#fff3b8');C(g,-.13,-w*.6,.1,'#fff3b8');}
  if(role===gn-1){RR(g,-.58,w*.66,.1,.2,.02,'#ff3030');RR(g,-.58,-w*.66,.1,.2,.02,'#ff3030');}
  var d=DECO[Q.deco];if(d)d(g,c,Q,role,gi);
}
function carHead(g,c,Q){
  var w=Q.w,f0=Q.wh[0],f1=Q.wh[Q.wh.length-1],hc=Q.slab?Q.slab(0,0):Q.body;
  if(Q.tracks){track(g,c,.1,Q.wy,2.2);track(g,c,.1,-Q.wy,2.2);}
  else{wheel(g,c,.65,f0[3],f0[1]*2,f0[2],Q.wc);wheel(g,c,.65,-f0[3],f0[1]*2,f0[2],Q.wc);wheel(g,c,-.45,f1[3],f1[1]*2,f1[2],Q.wc);wheel(g,c,-.45,-f1[3],f1[1]*2,f1[2],Q.wc);}
  RR(g,.15,0,2.1,w*2,.3,hc);SH(g,.15,0,1.9,w*1.9);
  RR(g,.55,0,.8,w*1.2,.12,'rgba(0,0,0,.08)');
  RR(g,-.2,0,.9,w*1.5,.14,Q.roof||hc);SH(g,-.2,0,.85,w*1.4);
  RR(g,.32,0,.26,w*1.35,.06,Q.glass);
  if(Q.cab.length)RR(g,-.62,0,.18,w*1.35,.05,Q.glass);
  RR(g,1.12,0,.12,w*1.8,.05,Q.trim);
  C(g,1.0,w*.62,.14,'#fff6c8','#8a8460',.03);C(g,1.0,-w*.62,.14,'#fff6c8','#8a8460',.03);
  if(Q.deco&&DECO[Q.deco]&&DECO[Q.deco].head)DECO[Q.deco].head(g,c,Q);
}
var DECO={};
DECO.police=function(g,c,Q,role,gi){var w=Q.w;g.fillStyle='#1c4fd8';g.fillRect(-.62,-w+.03,1.22,.14);g.fillRect(-.62,w-.17,1.22,.14);if(role===2)bar(g,c,w,(Math.floor(c.t*7)+gi)%2,BX);};
DECO.police.head=function(g,c,Q){bar(g,c,Q.w,Math.floor(c.t*7)%2,-.2);};
DECO.ambulance=function(g,c,Q,role,gi){var w=Q.w;g.fillStyle='#e3262d';g.fillRect(-.62,-w+.03,1.22,.13);g.fillRect(-.62,w-.16,1.22,.13);
  if(role===3){RR(g,BX,0,.42,.13,.02,'#e3262d');RR(g,BX,0,.13,.42,.02,'#e3262d');}
  if(role===2)C(g,BX,0,.13,(Math.floor(c.t*6)+gi)%2?'#ff4040':'#7a1818');};
DECO.ambulance.head=function(g,c,Q){RR(g,-.2,0,.42,.13,.02,'#e3262d');RR(g,-.2,0,.13,.42,.02,'#e3262d');C(g,-.52,0,.12,Math.floor(c.t*6)%2?'#ff4040':'#7a1818');};
DECO.fire=function(g,c,Q,role){g.fillStyle='#ffd23a';g.fillRect(-.62,-.045,1.22,.09);
  if(role>=2){g.strokeStyle='#e8e8ee';g.lineWidth=.07;g.beginPath();g.moveTo(-.62,-.26);g.lineTo(.6,-.26);g.moveTo(-.62,.26);g.lineTo(.6,.26);g.stroke();g.lineWidth=.06;g.beginPath();g.moveTo(BX,-.26);g.lineTo(BX,.26);g.stroke();}
  if(role===Q.gn-1)C(g,BX,0,.2,'#9aa0aa','#555',.05);};
DECO.fire.head=function(g,c,Q){var f=Math.floor(c.t*7)%2;RR(g,-.2,-.28,.3,.4,.05,f?'#ff4040':'#7a1818');RR(g,-.2,.28,.3,.4,.05,f?'#e8e8ee':'#8a8f99');};
DECO.taxi=function(g,c,Q,role){var w=Q.w;for(var sd=-1;sd<=1;sd+=2)for(var k=0;k<3;k++){g.fillStyle=((c.i+k)%2)?'#15151a':'#fff';g.fillRect(-.6+k*.18,sd*w*.8-.07,.16,.14);}
  if(role===2)RR(g,BX,0,.38,.5,.06,'#fff7b0','#222',.04);};
DECO.taxi.head=function(g,c,Q){RR(g,-.2,0,.38,.5,.06,'#fff7b0','#222',.04);};
DECO.bus=function(g,c,Q,role){var w=Q.w;for(var sd=-1;sd<=1;sd+=2)RR(g,BX,sd*w*.72,.4,.24,.05,Q.glass);g.fillStyle='rgba(0,0,0,.5)';g.fillRect(-.62,-.03,1.22,.06);if(role===3)RR(g,BX,0,.4,.4,.05,'#e8c24a');};
DECO.tank=function(g,c,Q,role){
  if(role===3){C(g,BX,0,.5,'#4a5a30','#2f3a22',.05);C(g,BX-.08,.1,.15,'#3a4628','#222',.04);}
  if(role<3)RR(g,BX,0,1.22,.2,.05,'#2f3a22');
  if(role===0)RR(g,-.12,0,.16,.32,.03,'#1a1a1a');
  if(role>3){g.fillStyle='rgba(0,0,0,.22)';for(var k=0;k<3;k++)g.fillRect(-.55+k*.16,-.4,.07,.8);}};
DECO.train=function(g,c,Q,role,gi){var w=Q.w;g.fillStyle='rgba(255,255,255,.2)';g.fillRect(-.62,-.04,1.22,.08);g.fillStyle='rgba(0,0,0,.22)';g.fillRect(BX,-w,.04,w*2);
  if(role===0||role===Q.gn-1)RR(g,role===0?-.1:-.6,0,.12,.34,.03,'#555');
  if(gi%4===3)for(var k=0;k<3;k++)C(g,BX+(hsh(c.i+k)-.5)*.4,(hsh(c.i*3+k)-.5)*w*1.4,.14,'#505058');};
DECO.f1=function(g,c,Q,role){var gn=Q.gn;
  g.fillStyle=Q.accent;g.fillRect(-.62,-.05,1.22,.1);
  if(role===3||role===4){RR(g,BX,.5,.5,.3,.1,Q.body);RR(g,BX,-.5,.5,.3,.1,Q.body);}
  if(role===2)RR(g,BX,0,.4,.3,.12,'#111');
  if(role===3){C(g,BX,0,.24,Q.accent,'#fff',.04);}
  if(role===0){RR(g,-.12,0,.2,1.9,.04,'#eeeeee');}
  if(role===gn-1){RR(g,-.5,0,.26,1.7,.04,'#eeeeee');RR(g,-.5,.85,.3,.08,.02,'#333');RR(g,-.5,-.85,.3,.08,.02,'#333');}};
DECO.monster=function(g,c,Q){for(var sd=-1;sd<=1;sd+=2){P(g,[-.62,sd*Q.w,-.32,sd*Q.w*.35,-.04,sd*Q.w],'#ffb02a');P(g,[-.55,sd*Q.w,-.32,sd*Q.w*.65,-.14,sd*Q.w],'#fff1a0');}};
DECO.rally=function(g,c,Q,role){g.fillStyle=Q.accent;g.fillRect(-.62,-.24,1.22,.1);g.fillRect(-.62,.14,1.22,.1);if(role===2){C(g,BX,0,.2,'#fff');C(g,BX,0,.1,'#222');}};
DECO.garbage=function(g,c,Q,role){var w=Q.w;
  if(role>=3){g.fillStyle='rgba(0,0,0,.18)';g.fillRect(-.36,-w,.04,w*2);g.fillStyle='rgba(255,255,255,.12)';g.fillRect(-.62,-w*.6,1.22,.06);g.fillRect(-.62,w*.54,1.22,.06);}
  if(role===Q.gn-1)RR(g,-.5,0,.14,w*1.5,.03,'#16301e');};
DECO.dozer=function(g,c,Q,role){var w=Q.w;
  if(role===0)RR(g,-.08,0,.2,w*2.9,.05,'#caa100','#6b5600',.05);
  if(role===1||role===2){g.fillStyle='rgba(0,0,0,.28)';for(var k=0;k<3;k++)g.fillRect(-.55+k*.16,-w*.7,.07,w*1.4);}
  if(role===4){C(g,BX,w*.3,.1,'#222');C(g,BX,w*.3,.05,'#777');}};
DECO.icecream=function(g,c,Q,role){var w=Q.w;g.fillStyle=(c.i%2)?'rgba(255,255,255,.55)':'rgba(255,95,160,.55)';g.fillRect(-.62,-w*.78,1.22,w*1.56);
  if(role===2){C(g,BX,0,.26,'#fff0f6','#ff5fa0',.05);C(g,BX+.1,-.08,.07,'#d6262d');}};
DECO.pickup=function(g,c,Q,role,gi){var w=Q.w;
  if(role>=2){RR(g,BX,0,.56,w*1.45,.04,'#26262c');if(role%2===0)RR(g,BX,(gi%2)?.22:-.22,.3,.3,.03,'#b88a4a','#6b4a1a',.04);g.fillStyle='rgba(255,255,255,.14)';g.fillRect(-.6,-w*.73,.55,.05);}};
DECO.hotrod=function(g,c,Q,role){var w=Q.w;
  for(var sd=-1;sd<=1;sd+=2){P(g,[-.62,sd*w,-.34,sd*w*.42,-.04,sd*w],'#ff7a18');P(g,[-.55,sd*w,-.34,sd*w*.68,-.14,sd*w],'#ffd23a');}
  g.fillStyle='rgba(255,255,255,.5)';g.fillRect(-.62,-.03,1.22,.06);
  if(role===1)RR(g,BX,0,.36,.5,.1,'#c9ced6','#6a7080',.04);};
DECO.tractor=function(g,c,Q,role){var w=Q.w;if(role===1)C(g,BX,w*.35,.09,'#222','#777',.03);
  if(role<3){g.fillStyle='rgba(0,0,0,.2)';g.fillRect(-.55,-w*.6,.07,w*1.2);g.fillRect(-.4,-w*.6,.07,w*1.2);}};
DECO.mixer=function(g,c,Q,role){var w=Q.w;
  if(role>=2){
    RR(g,0,0,1.22,w*1.9,.3,'#f28c1d');
    g.save();g.beginPath();g.rect(-.62,-w*.95,1.24,w*1.9);g.clip();
    var xs=(((c.t*.7-c.i*.55)%1.1)+1.1)%1.1-.62;
    for(var k=-1;k<=1;k++){var x0=xs+k*1.1;P(g,[x0,-w*.95,x0+.28,-w*.95,x0+.58,w*.95,x0+.3,w*.95],'#fff3d6');}
    g.restore();SH(g,0,0,1.15,w*1.8);
  }};
DECO.truck=function(g,c,Q,role){var w=Q.w;
  if(role>=2){g.fillStyle=Q.accent;g.fillRect(-.62,-.16,1.22,.32);g.fillStyle='rgba(0,0,0,.14)';g.fillRect(-.36,-w,.04,w*2);
    if(role===Q.gn-1){g.fillStyle='rgba(0,0,0,.25)';g.fillRect(-.6,-w,.03,w*2);g.fillRect(-.58,-.03,.05,.06);}}};
function trainHead(g,c,Q){
  wheel(g,c,.7,.95,.9,.34,'#b52b2b');wheel(g,c,.7,-.95,.9,.34,'#b52b2b');wheel(g,c,-.45,.95,.9,.34,'#b52b2b');wheel(g,c,-.45,-.95,.9,.34,'#b52b2b');
  RR(g,.35,0,1.9,1.35,.5,'#26262c');SH(g,.35,0,1.7,1.3);
  RR(g,.0,0,.12,1.35,.02,'#c89b3c');RR(g,.55,0,.12,1.35,.02,'#c89b3c');
  RR(g,-.62,0,.9,1.6,.1,'#8a2020');SH(g,-.62,0,.85,1.5);RR(g,-.62,0,.4,1.2,.05,'#6a1818');
  C(g,.85,0,.36,'#15151a','#c89b3c',.08);C(g,.85,-.08,.14,'rgba(255,255,255,.2)');C(g,.25,0,.22,'#c89b3c','#8a6a1c',.04);
  C(g,1.25,0,.17,'#fff3b8','#8a8460',.03);P(g,[1.3,.5,1.65,0,1.3,-.5],'#4a4a52','#222',.04);
}
function f1Head(g,c,Q){
  wheel(g,c,.75,.98,.9,.5);wheel(g,c,.75,-.98,.9,.5);wheel(g,c,-.55,.98,1.0,.55);wheel(g,c,-.55,-.98,1.0,.55);
  P(g,[1.75,0,.7,.2,.7,-.2],Q.body,'#8a1414',.03);
  RR(g,-.1,0,1.7,.75,.3,Q.body);SH(g,-.1,0,1.5,.7);RR(g,-.35,.55,.9,.34,.12,Q.body);RR(g,-.35,-.55,.9,.34,.12,Q.body);
  g.fillStyle=Q.accent;g.fillRect(-.9,-.05,2.5,.1);
  RR(g,1.4,0,.24,1.95,.04,'#eeeeee');RR(g,1.4,.9,.3,.07,.02,'#333');RR(g,1.4,-.9,.3,.07,.02,'#333');
  RR(g,-1.0,0,.28,1.8,.04,'#eeeeee');
  RR(g,.1,0,.5,.34,.14,'#111');C(g,.12,0,.24,Q.accent,'#fff',.04);C(g,.08,-.06,.08,'rgba(255,255,255,.5)');
}
function tankHead(g,c,Q){
  track(g,c,.1,Q.wy,2.2);track(g,c,.1,-Q.wy,2.2);
  RR(g,.1,0,2.2,Q.w*2,.12,Q.body);SH(g,.1,0,2.0,Q.w*1.9);
  RR(g,1.15,0,1.6,.22,.05,'#2f3a22');RR(g,1.95,0,.2,.34,.04,'#1a1a1a');
  C(g,-.1,0,.62,'#4a5a30','#2f3a22',.06);C(g,-.1,0,.62,null,'rgba(255,255,255,.18)',.03);C(g,-.2,.15,.17,'#3a4628','#222',.04);
}
function car(name,cols,Q){
  Q.cab=Q.cab||[];Q.gn=Q.gn||6;Q.glass=Q.glass||'#16222e';Q.trim=Q.trim||'#d8d8e0';
  if(!Q.wh){var wy=Q.wy||Q.w+.13;Q.wh=[[1,.4,.34,wy],[Q.gn-2,.4,.34,wy]];}
  return {name:name,prem:1,cat:'Vehicles',c:cols,eyes:false,seg:function(g,c){carSeg(g,c,Q);},head:function(g,c){(Q.headFn||carHead)(g,c,Q);}};
}

/* ----- bead and slab skins ----- */
var BEAD={};
function slabBase(g,col,w){w=w||1.9;RR(g,0,0,1.22,w,.06,col);SH(g,0,0,1.15,w*.95);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(-.63,-w/2,.05,w);}
var GEMC=['#ff3b5c','#3bb0ff','#34d17a','#b46bff','#ffd23a'];
BEAD.coin=function(g,c,hd){var k=hd?1:.45+.55*Math.abs(Math.cos(c.t*2.4+c.i*.5));g.save();g.scale(k,1);
  C(g,0,0,.95,'#9c6a00');C(g,0,0,.87,'#ffc933');C(g,0,0,.68,'#ffe27a','#d49a12',.06);STAR(g,0,0,.46,.2,0,'#e8a91a','#b87c00',.03);
  g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=.07;g.beginPath();g.arc(0,0,.78,3.6,4.5);g.stroke();g.restore();};
BEAD.gem=function(g,c){var col=GEMC[((c.i/3)|0)%5];g.save();g.rotate((c.i*.31)%1.05);polyP(g,6,.95,mix(col,'k',.45));polyP(g,6,.8,col);polyP(g,6,.5,mix(col,'w',.4));
  g.strokeStyle='rgba(255,255,255,.45)';g.lineWidth=.04;g.beginPath();for(var k=0;k<6;k++){var an=k*Math.PI/3;g.moveTo(Math.cos(an)*.5,Math.sin(an)*.5);g.lineTo(Math.cos(an)*.8,Math.sin(an)*.8);}g.stroke();
  P(g,[-.25,-.35,.1,-.5,0,-.15],'rgba(255,255,255,.7)');g.restore();
  var tw=Math.sin(c.t*3+c.i*1.3);if(tw>.85){g.fillStyle='#fff';star4(g,.35,-.3,(tw-.7)*1.1);}};
BEAD.pearl=function(g){__drawSphere(g,'#f6eef3',-.95,-.95,1.9,1.9);g.fillStyle='rgba(255,180,230,.18)';g.beginPath();g.arc(.15,.2,.55,0,TAU);g.fill();g.fillStyle='rgba(180,220,255,.16)';g.beginPath();g.arc(-.25,-.1,.4,0,TAU);g.fill();};
BEAD.bar=function(g,c){g.rotate((c.i%2?1:-1)*.1);RR(g,0,0,1.5,1.75,.16,'#a8740c');RR(g,0,0,1.38,1.6,.14,'#f2b51d');RR(g,0,0,1.0,1.2,.1,'#ffd75a');RR(g,0,-.2,.55,.12,.04,'#d79a10');RR(g,0,.12,.4,.1,.04,'#d79a10');g.fillStyle='rgba(255,255,255,.4)';g.fillRect(-.6,-.78,1.2,.12);};
BEAD.link=function(g,c,hd){
  if(hd){C(g,0,0,.95,'#6c7585');C(g,0,0,.82,'#cfd5e0');C(g,-.2,-.25,.4,'rgba(255,255,255,.4)');C(g,0,0,.2,'#6c7585');return;}
  if(c.i%2!==0)return;
  g.translate(.45,0);
  if(((c.i/2)|0)%2===0){E(g,0,0,.95,.78,0,null,'#7d8594',.34);E(g,0,0,.95,.78,0,null,'#cfd5e0',.22);E(g,-.1,-.12,.8,.62,0,null,'rgba(255,255,255,.55)',.05);}
  else{RR(g,0,0,1.9,.34,.17,'#7d8594');RR(g,0,-.03,1.8,.2,.1,'#dfe4ee');}};
var CHIPC=['#d6262f','#2b59d6','#1f9d55','#2a2a32'];
BEAD.chip=function(g,c){var col=CHIPC[((c.i/4)|0)%4],rot=c.t*.35*(c.i%2?1:-1);C(g,0,0,.95,mix(col,'k',.35));C(g,0,0,.88,col);
  g.save();g.rotate(rot);for(var k=0;k<8;k++){g.rotate(Math.PI/4);RR(g,.76,0,.3,.22,.03,'#f6f6f6');}g.restore();
  C(g,0,0,.55,null,'#f6f6f6',.07);C(g,0,0,.5,mix(col,'w',.12));STAR(g,0,0,.28,.12,rot,'#f6f6f6');};
var PIPS=[[],[[0,0]],[[-1,-1],[1,1]],[[-1,-1],[0,0],[1,1]],[[-1,-1],[1,-1],[-1,1],[1,1]],[[-1,-1],[1,-1],[0,0],[-1,1],[1,1]],[[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]]];
BEAD.dice=function(g,c){g.rotate((c.i%2?1:-1)*.14);RR(g,0,0,1.6,1.6,.3,'#cfcfc6');RR(g,0,0,1.5,1.5,.27,'#f7f7f2');SH(g,0,0,1.3,1.3);
  var v=((c.i/3)|0)%6+1,pp=PIPS[v];for(var k=0;k<pp.length;k++)C(g,pp[k][0]*.38,pp[k][1]*.38,.14,v===1?'#d6262f':'#1a1a22');};
BEAD.diamond=function(g,c){g.save();g.rotate((c.i*.5)%1);var col=(c.i%2)?'#bfe9ff':'#e6f6ff';polyP(g,8,.95,'#7fb8e0');polyP(g,8,.82,col);polyP(g,8,.5,'#ffffff','#9fd0f0',.03);
  g.strokeStyle='rgba(120,180,230,.7)';g.lineWidth=.04;g.beginPath();for(var k=0;k<8;k++){var an=k*Math.PI/4;g.moveTo(Math.cos(an)*.5,Math.sin(an)*.5);g.lineTo(Math.cos(an)*.82,Math.sin(an)*.82);}g.stroke();g.restore();
  var tw=Math.sin(c.t*3.2+c.i*1.7);if(tw>.8){g.fillStyle='#fff';star4(g,.4,-.35,(tw-.6)*.9);}};
BEAD.burger=function(g,c){var r6=c.i%6,k;
  if(r6===0){C(g,0,0,.95,'#b86f1f');C(g,0,0,.86,'#e0a458');C(g,-.2,-.25,.5,'rgba(255,255,255,.18)');for(k=0;k<7;k++)E(g,(hsh(c.i+k)-.5)*1.1,(hsh(c.i*2+k+9)-.5)*1.1,.1,.06,hsh(k)*3,'#fff2cc');}
  else if(r6===1){C(g,0,0,.9,'#4f9a35');for(k=0;k<10;k++)C(g,Math.cos(k*.628)*.78,Math.sin(k*.628)*.78,.2,'#6cc24a');C(g,0,0,.62,'#79d155');}
  else if(r6===2){g.rotate(.8);RR(g,0,0,1.4,1.4,.06,'#ffcf3a','#d9a400',.05);}
  else if(r6===3){C(g,0,0,.9,'#c82a22');C(g,0,0,.72,'#e8473b');C(g,-.2,-.2,.25,'rgba(255,255,255,.3)');}
  else if(r6===4){C(g,0,0,.95,'#4a2610');C(g,0,0,.84,'#6b3a1e');for(k=0;k<6;k++)C(g,(hsh(c.i+k)-.5)*1.3,(hsh(c.i*3+k)-.5)*1.3,.08,'#3a1c0a');}
  else{C(g,0,0,.95,'#b86f1f');C(g,0,0,.86,'#d9954a');}};
var ICING=['#ff7eb6','#6b3a22','#7ae0c0','#ffe066'],SPRK=['#fff','#ffd23a','#4dd0ff','#ff4f8b','#7bff7b'];
BEAD.donut=function(g,c){var ic=ICING[((c.i/3)|0)%4];g.beginPath();g.arc(0,0,.62,0,TAU);g.lineWidth=.74;g.strokeStyle='#b97a34';g.stroke();g.lineWidth=.6;g.strokeStyle='#e0a35a';g.stroke();g.lineWidth=.5;g.strokeStyle=ic;g.stroke();
  g.lineWidth=.08;g.strokeStyle='rgba(255,255,255,.35)';g.beginPath();g.arc(0,0,.7,3.5,4.6);g.stroke();
  for(var k=0;k<7;k++){var a=hsh(c.i*.7+k)*TAU;g.save();g.translate(Math.cos(a)*.62,Math.sin(a)*.62);g.rotate(a+k);RR(g,0,0,.17,.06,.03,SPRK[(k+c.i)%5]);g.restore();}};
var SUSHI=['#ff7f5e','#79c36a','#d6385a'];
BEAD.sushi=function(g,c){var f=SUSHI[((c.i/3)|0)%3];C(g,0,0,.95,'#16201b');C(g,0,0,.8,'#f7f5ec');C(g,0,0,.78,null,'#e6e2d2',.04);
  for(var k=0;k<9;k++)E(g,Math.cos(k*.7+c.i)*.62,Math.sin(k*.7+c.i)*.62,.07,.04,k,'#dcd8c8');C(g,0,0,.38,mix(f,'k',.3));C(g,0,0,.32,f);C(g,-.1,-.1,.1,'rgba(255,255,255,.5)');};
BEAD.pancake=function(g,c){C(g,0,0,.95,'#a96a28');C(g,0,0,.88,'#e7b560');C(g,0,0,.7,'#f0c777');C(g,-.15,-.2,.4,'rgba(255,255,255,.14)');C(g,.1,.05,.6,'rgba(120,60,10,.32)');
  if(c.i%6===0){g.rotate(.4);RR(g,0,0,.55,.45,.08,'#fff0a0','#e0c24a',.04);RR(g,-.08,-.08,.2,.1,.04,'rgba(255,255,255,.7)');}};
BEAD.corn=function(g){C(g,0,0,.95,'#c99a00');for(var gy=-.7;gy<=.71;gy+=.35)for(var gx=-.7;gx<=.71;gx+=.35){var x=gx+(Math.round((gy+.7)/.35)%2)*.17-.08;if(x*x+gy*gy<.8){C(g,x,gy,.17,'#ffd93a');C(g,x-.04,gy-.05,.06,'rgba(255,255,255,.55)');}}};
BEAD.sausage=function(g,c){var pin=c.i%3===0,s=pin?.7:1;g.save();g.scale(s,s);__drawSphere(g,'#c24b2c',-.95,-.95,1.9,1.9);g.restore();
  if(pin)C(g,0,0,.2,'#e9d9b5');g.fillStyle='rgba(255,255,255,.25)';g.beginPath();g.ellipse(-.2,-.35,.4,.14,-.4,0,TAU);g.fill();};
BEAD.melon=function(g,c){C(g,0,0,.95,'#16591f');C(g,0,0,.86,'#52b04a');C(g,0,0,.74,'#eaf6d4');C(g,0,0,.66,'#ff4a5a');C(g,-.15,-.15,.35,'rgba(255,255,255,.13)');
  for(var k=0;k<3;k++){var a=c.i*1.7+k*2.1;E(g,Math.cos(a)*.35,Math.sin(a)*.35,.09,.05,a,'#1a1014');}};
var MAC=['#ff9ec4','#9fe0c0','#ffd88a','#b9a6ff','#8fd0ff'];
BEAD.macaron=function(g,c){var col=MAC[((c.i/3)|0)%5];C(g,0,0,.95,mix(col,'k',.18));C(g,0,0,.84,col);g.setLineDash([.1,.1]);C(g,0,0,.9,null,'rgba(255,255,255,.7)',.06);g.setLineDash([]);C(g,-.2,-.2,.4,'rgba(255,255,255,.28)');};
BEAD.cane=function(g){C(g,0,0,.95,'#fdfdfd');g.save();g.beginPath();g.arc(0,0,.95,0,TAU);g.clip();g.rotate(.75);g.fillStyle='#e0243a';g.fillRect(-1.3,-.78,2.6,.42);g.fillRect(-1.3,.12,2.6,.42);g.restore();
  C(g,0,0,.95,null,'rgba(0,0,0,.15)',.06);C(g,-.3,-.3,.3,'rgba(255,255,255,.55)');};
BEAD.cookie=function(g,c){C(g,0,0,.95,'#a8692b');for(var k=0;k<10;k++)C(g,Math.cos(k*.628+c.i)*.82,Math.sin(k*.628+c.i)*.82,.17,'#c98d4b');C(g,0,0,.84,'#c98d4b');C(g,-.15,-.2,.45,'rgba(255,255,255,.12)');
  for(var q=0;q<5;q++)C(g,(hsh(c.i+q*3)-.5)*1.2,(hsh(c.i*2+q*5)-.5)*1.2,.14,'#4a2a16');};
BEAD.gear=function(g,c){var rot=(c.i%2?1:-1)*c.odo/c.r*.7+c.i*.26,col=((c.i>>1)%2)?'#c9a24a':'#aeb6c4';g.save();g.rotate(rot);
  g.beginPath();for(var k=0;k<12;k++){var a0=k*TAU/12;g.lineTo(Math.cos(a0-.15)*.74,Math.sin(a0-.15)*.74);g.lineTo(Math.cos(a0-.09)*.97,Math.sin(a0-.09)*.97);g.lineTo(Math.cos(a0+.09)*.97,Math.sin(a0+.09)*.97);g.lineTo(Math.cos(a0+.15)*.74,Math.sin(a0+.15)*.74);}
  g.closePath();g.fillStyle=mix(col,'k',.3);g.fill();g.save();g.scale(.93,.93);g.fillStyle=col;g.fill();g.restore();
  C(g,0,0,.56,mix(col,'k',.25));C(g,0,0,.46,col);C(g,0,0,.16,'#22262e');for(var s=0;s<3;s++){g.rotate(TAU/3);C(g,.3,0,.08,'#22262e');}g.restore();
  C(g,-.25,-.3,.25,'rgba(255,255,255,.22)');};
BEAD.pcb=function(g,c,hd){
  if(hd){C(g,0,0,1,'#0b4f2b');C(g,0,0,.9,'#0f6a3a');g.strokeStyle='#d9a441';g.lineWidth=.07;g.beginPath();g.moveTo(-.9,-.3);g.lineTo(-.55,-.3);g.lineTo(-.4,-.55);g.moveTo(-.9,.35);g.lineTo(-.5,.35);g.lineTo(-.3,.6);g.stroke();RR(g,-.1,0,.55,.55,.05,'#15151a');C(g,.55,0,.1,Math.sin(c.t*5)>0?'#ff4a4a':'#4a1a1a');return;}
  slabBase(g,'#0f6a3a');g.strokeStyle='#d9a441';g.lineWidth=.07;g.lineJoin='round';var o=(c.i%3)*.3-.3;g.beginPath();
  g.moveTo(-.6,-.55+o*.3);g.lineTo(-.3,-.55+o*.3);g.lineTo(-.15,-.3);g.lineTo(-.05,-.3);g.moveTo(-.6,.45);g.lineTo(-.4,.45);g.lineTo(-.25,.7);g.lineTo(-.05,.7);g.moveTo(-.6,o*.2);g.lineTo(-.05,o*.2);g.stroke();
  C(g,-.3,-.55+o*.3,.07,'#e8c070');C(g,-.4,.45,.07,'#e8c070');
  if(c.i%5===0){RR(g,BX,0,.4,.7,.04,'#15151a');g.fillStyle='#aab';for(var k=0;k<4;k++){g.fillRect(BX-.22,-.28+k*.18,.05,.08);g.fillRect(BX+.17,-.28+k*.18,.05,.08);}}
  if(c.i%7===0)C(g,-.3,.75,.08,Math.sin(c.t*5+c.i)>0?'#ff4a4a':'#4a1a1a');};
BEAD.server=function(g,c,hd){var LED=['#37ff7a','#37b6ff','#ff9a2e'];
  if(hd){RR(g,0,0,1.95,1.95,.35,'#232833');RR(g,0,0,1.5,1.5,.1,'#2f3644');for(var r=0;r<3;r++)for(var k=0;k<3;k++)C(g,-.4+k*.4,-.5+r*.5,.09,hsh(r*7+k+Math.floor(c.t*(3+r)))>.5?LED[r]:'#1b2a22');return;}
  slabBase(g,'#232833');RR(g,BX,0,.5,1.55,.04,'#2f3644');
  for(var r2=0;r2<3;r2++){var y=-.55+r2*.55;for(var k2=0;k2<3;k2++)C(g,BX-.15+k2*.15,y,.05,hsh(c.i*3+r2*7+k2+Math.floor(c.t*(3+r2)))>.5?LED[r2]:'#1b2a22');}
  g.fillStyle='rgba(255,255,255,.12)';g.fillRect(BX-.22,-.78,.44,.04);};
var FRC=['#6aa6ff','#ffb76a','#7be3a0','#ff7aa8'];
BEAD.film=function(g,c,hd){var col=FRC[((c.i/2)|0)%4];
  if(hd){C(g,0,0,1,'#101014');for(var k=0;k<10;k++){g.save();g.rotate(k*TAU/10);RR(g,.86,0,.16,.2,.03,'#e8e8ee');g.restore();}C(g,0,0,.7,mix(col,'k',.45));C(g,0,0,.64,col);return;}
  slabBase(g,'#101014',2.0);RR(g,BX,0,.5,1.2,.04,mix(col,'k',.45));RR(g,BX,0,.44,1.1,.03,col);g.fillStyle='rgba(255,255,255,.25)';g.fillRect(BX-.2,-.5,.4,.3);
  for(var sd=-1;sd<=1;sd+=2){RR(g,-.5,sd*.86,.14,.2,.03,'#e8e8ee');RR(g,-.2,sd*.86,.14,.2,.03,'#e8e8ee');}};
BEAD.piano=function(g,c,hd){var pr=Math.sin(c.t*3-c.i*.4)>.72,p7=c.i%7,blk=(p7===0||p7===1||p7===3||p7===4||p7===5);
  if(hd){RR(g,0,0,2.0,1.95,.4,'#f7f7f4','#222',.05);RR(g,.5,-.5,.5,.55,.06,'#14141a');RR(g,.5,.5,.5,.55,.06,'#14141a');return;}
  slabBase(g,pr?'#d6d6cf':'#f7f7f4');if(blk)RR(g,-.34,.4,.3,1.0,.05,pr?'#2d2d36':'#14141a');};
BEAD.battery=function(g,c,hd){var lv=(Math.sin(c.t*2-c.i*.3)+1)/2,col=lerpC('#ffd23a','#35d46b',lv);
  if(hd){RR(g,0,0,2.0,1.95,.45,'#22262e');RR(g,0,0,1.8,1.75,.38,col);SH(g,0,0,1.6,1.6);P(g,[-.1,-.6,-.5,.1,-.2,.1,-.35,.65,.35,-.15,0,-.15],'#fff');return;}
  RR(g,0,0,1.22,1.8,.18,'#22262e');RR(g,0,0,1.14,1.62,.15,col);SH(g,0,0,1.05,1.5);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(-.63,-.9,.05,1.8);
  if(c.i%6===0)P(g,[-.2,-.45,-.45,.05,-.3,.05,-.4,.45,-.1,-.1,-.25,-.1],'#fff');};
var BLK=['#e63946','#ffd23a','#2a7de1','#2fb36a'];
BEAD.blocks=function(g,c,hd){var col=BLK[((c.i/3)|0)%4];
  if(hd){RR(g,0,0,1.95,1.95,.3,mix(col,'k',.3));RR(g,0,0,1.85,1.85,.27,col);SH(g,0,0,1.7,1.7);for(var a=-1;a<=1;a+=2)for(var b=-1;b<=1;b+=2){C(g,a*.5,b*.5,.26,mix(col,'k',.25));C(g,a*.5,b*.5,.22,mix(col,'w',.12));}return;}
  RR(g,0,0,1.22,1.9,.1,mix(col,'k',.3));RR(g,0,0,1.14,1.82,.09,col);SH(g,0,0,1.05,1.7);
  for(var sd=-1;sd<=1;sd+=2){C(g,BX,sd*.5,.25,mix(col,'k',.25));C(g,BX,sd*.5,.21,mix(col,'w',.12));C(g,BX-.06,sd*.5-.06,.07,'rgba(255,255,255,.5)');}};
BEAD.disco=function(g,c){__drawSphere(g,'#c9ccd6',-.95,-.95,1.9,1.9);g.save();g.beginPath();g.arc(0,0,.95,0,TAU);g.clip();g.strokeStyle='rgba(0,0,0,.28)';g.lineWidth=.04;g.beginPath();
  for(var k=-3;k<=3;k++){g.moveTo(k*.3,-1);g.lineTo(k*.3,1);g.moveTo(-1,k*.3);g.lineTo(1,k*.3);}g.stroke();
  for(var q=0;q<4;q++){var h=hsh(c.i*5+q+Math.floor(c.t*6)),x=((hsh(c.i+q*11)*6|0)-3)*.3,y=((hsh(c.i*3+q*7)*6|0)-3)*.3;g.fillStyle='hsl('+((h*360)|0)+',90%,65%)';g.fillRect(x-.14,y-.14,.28,.28);}g.restore();};
BEAD.centi=function(g,c,hd){
  if(hd){C(g,0,0,1,'#5e2a14');C(g,0,0,.9,'#8a2d14');C(g,-.2,-.25,.45,'rgba(255,255,255,.14)');g.strokeStyle='#ff8a2a';g.lineWidth=.1;g.lineCap='round';g.beginPath();
    for(var sd=-1;sd<=1;sd+=2){g.moveTo(.6,sd*.55);g.quadraticCurveTo(1.3,sd*1.2,1.8,sd*.9);g.moveTo(.9,sd*.3);g.quadraticCurveTo(1.35,sd*.25,1.25,0);}g.stroke();C(g,1.8,.9,.1,'#ffb02a');C(g,1.8,-.9,.1,'#ffb02a');return;}
  var sw=Math.sin(c.odo/c.r*1.4+c.i*.8)*.5;g.strokeStyle='#ff8a2a';g.lineWidth=.13;g.lineCap='round';g.lineJoin='round';g.beginPath();
  for(var s2=-1;s2<=1;s2+=2){var q=sw*s2;g.moveTo(0,s2*.8);g.lineTo(q*.4-.1,s2*1.4);g.lineTo(q,s2*1.85);}g.stroke();
  C(g,0,0,.9,'#5e2a14');E(g,0,0,.62,.88,0,'#b5562a');E(g,0,0,.2,.84,0,'#7a3a1a');E(g,-.1,-.3,.3,.4,0,'rgba(255,255,255,.12)');};
BEAD.cater=function(g,c,hd){var col=(c.i%4<2)?'#6fd04a':'#9be86e';
  if(hd){__drawSphere(g,'#ff7a3a',-.95,-.95,1.9,1.9);g.strokeStyle='#5a2a14';g.lineWidth=.09;g.lineCap='round';g.beginPath();for(var sd=-1;sd<=1;sd+=2){g.moveTo(.55,sd*.5);g.quadraticCurveTo(1.1,sd*.9,1.5,sd*1.1);}g.stroke();C(g,1.5,1.1,.12,'#ffe14a');C(g,1.5,-1.1,.12,'#ffe14a');return;}
  var bob=Math.sin(c.odo/c.r*2+c.i*.9)*.14;C(g,bob,.98,.16,'#ffb02a');C(g,-bob,-.98,.16,'#ffb02a');
  __drawSphere(g,col,-.95,-.95,1.9,1.9);if(c.i%4===0){P(g,[-.15,.8,.15,.8,0,1.25],'#ff8a2a');P(g,[-.15,-.8,.15,-.8,0,-1.25],'#ff8a2a');}};
BEAD.dino=function(g,c,hd){__drawSphere(g,'#58b04e',-.95,-.95,1.9,1.9);
  if(hd){E(g,.7,0,.5,.55,0,'#58b04e');C(g,1.05,.2,.07,'#2f6a2a');C(g,1.05,-.2,.07,'#2f6a2a');return;}
  var s=.45+.3*Math.sin(c.i*.3),off=(c.i%2?.16:-.16);P(g,[-.35,off,0,off-s*.8,.35,off,0,off+s*.8],'#e8782a','#a8501a',.04);};
BEAD.bamboo=function(g,c,hd){
  if(hd){C(g,0,0,1,'#4d8a2a');C(g,0,0,.92,'#7bc043');g.fillStyle='rgba(255,255,255,.25)';g.fillRect(-.5,-.4,1.2,.14);C(g,-.4,0,.12,'#4d8a2a');E(g,-.2,1.05,.55,.2,.6,'#5fae3a','#3b7a22',.04);E(g,-.2,-1.05,.55,.2,-.6,'#5fae3a','#3b7a22',.04);return;}
  slabBase(g,'#7bc043');g.fillStyle='rgba(0,0,0,.22)';g.fillRect(-.6,-.95,1.22,.32);g.fillRect(-.6,.63,1.22,.32);g.fillStyle='rgba(255,255,255,.28)';g.fillRect(-.6,-.38,1.22,.14);
  if(c.i%8===0){RR(g,-.5,0,.18,2.0,.05,'#4d8a2a');g.fillStyle='rgba(255,255,255,.3)';g.fillRect(-.57,-.9,.04,1.8);}
  if(c.i%24===0){E(g,BX,1.1,.5,.2,.6,'#5fae3a','#3b7a22',.04);E(g,BX,-1.1,.5,.2,-.6,'#5fae3a','#3b7a22',.04);}};
BEAD.log=function(g,c,hd){
  if(hd){C(g,0,0,1,'#6b4423');C(g,0,0,.9,'#d6a766');for(var r=1;r<=4;r++)C(g,0,0,.9-r*.18,null,'#a9763a',.05);return;}
  slabBase(g,'#8a5a2b');g.strokeStyle='rgba(0,0,0,.3)';g.lineWidth=.05;g.beginPath();
  for(var k=0;k<3;k++){var y=-.6+k*.6+(hsh(c.i+k)-.5)*.15;g.moveTo(-.6,y);g.lineTo(-.1+hsh(c.i*3+k)*.5,y);}g.stroke();
  g.fillStyle='rgba(255,255,255,.12)';g.fillRect(-.6,-.45,1.22,.12);g.fillStyle='rgba(0,0,0,.2)';g.fillRect(-.6,.65,1.22,.3);
  if(c.i%11===0){C(g,BX,.3,.28,'#4d2e12');C(g,BX,.3,.18,null,'#8a5a2b',.04);}};
var PET=['#ff7aa8','#ffffff','#b78cff','#ff9a52','#ffe14a'];
BEAD.flower=function(g,c){var col=PET[((c.i/4)|0)%5],sp=c.t*.5*(c.i%2?1:-1);
  for(var k=0;k<6;k++){var a=sp+k*Math.PI/3;E(g,Math.cos(a)*.52,Math.sin(a)*.52,.46,.28,a,col,mix(col,'k',.25),.03);}C(g,0,0,.3,'#ffcc33','#c98a00',.04);C(g,-.07,-.07,.08,'rgba(255,255,255,.6)');};
BEAD.fish=function(g,c,hd){
  if(hd){E(g,0,0,1.15,.92,0,'#0f3d4c');E(g,0,0,1.05,.82,0,'#e9f3f2');C(g,.3,.42,.34,'#0b2530');C(g,.3,-.42,.34,'#0b2530');for(var k=-3;k<=3;k++)RR(g,1.0,k*.13,.12,.08,.02,'#0b2530');return;}
  RR(g,0,0,1.22,1.5,.1,'#124a5a');SH(g,0,0,1.1,1.4);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(-.63,-.75,.05,1.5);RR(g,0,0,1.22,.2,.08,'#e9f3f2');
  g.strokeStyle='#e9f3f2';g.lineWidth=.1;g.lineCap='round';g.beginPath();for(var sd=-1;sd<=1;sd+=2){g.moveTo(BX+.12,sd*.12);g.quadraticCurveTo(BX-.1,sd*.5,BX-.28,sd*.7);}g.stroke();};
BEAD.lady=function(g,c,hd){
  if(hd){__drawSphere(g,'#1c1c24',-.95,-.95,1.9,1.9);C(g,.6,.4,.2,'#f4f4f4');C(g,.6,-.4,.2,'#f4f4f4');return;}
  __drawSphere(g,'#e8262d',-.95,-.95,1.9,1.9);g.fillStyle='rgba(0,0,0,.65)';g.fillRect(-.9,-.025,1.8,.05);var sd=c.i%2?1:-1;C(g,.1,sd*.5,.2,'#15151a');if(c.i%3===0)C(g,-.35,-sd*.45,.15,'#15151a');};
BEAD.cactus=function(g,c,hd){__drawSphere(g,'#3f9a4a',-.95,-.95,1.9,1.9);g.strokeStyle='rgba(0,50,10,.35)';g.lineWidth=.05;g.beginPath();for(var k=-1;k<=1;k++){g.moveTo(-.85,k*.4);g.lineTo(.85,k*.4);}g.stroke();
  g.fillStyle='#fff6c8';for(var q=0;q<7;q++)g.fillRect((hsh(c.i+q)-.5)*1.5,(hsh(c.i*2+q+4)-.5)*1.5,.05,.05);
  if(hd||c.i%9===0){for(var f=0;f<5;f++){var a=f*1.2566;C(g,Math.cos(a)*.22,Math.sin(a)*.22,.15,'#ff5fa0');}C(g,0,0,.1,'#ffe14a');}};
BEAD.honey=function(g,c,hd){
  polyP(g,6,.97,'#a86a0a',null,0,Math.PI/6);polyP(g,6,.86,'#f2b01e',null,0,Math.PI/6);polyP(g,6,.62,'#ffcf4a','#d98e08',.04,Math.PI/6);C(g,-.15,-.2,.22,'rgba(255,255,255,.35)');
  if(hd){g.save();g.beginPath();g.arc(0,0,.95,0,TAU);g.clip();g.fillStyle='rgba(30,20,0,.6)';g.fillRect(-.55,-1,.22,2);g.fillRect(-.1,-1,.22,2);g.fillRect(.35,-1,.22,2);g.restore();}};
BEAD.ufo=function(g,c){C(g,0,0,.95,'#5a6275');C(g,0,0,.84,'#aeb6c7');C(g,0,0,.84,null,'#d6dce8',.05);
  for(var k=0;k<8;k++){var a=k*Math.PI/4+c.t*.8,on=(Math.floor(c.t*5)+k)%3===0;C(g,Math.cos(a)*.7,Math.sin(a)*.7,.09,on?'#ffe24a':'#4a4a3a');}
  C(g,0,0,.46,'#2a7f86');C(g,0,0,.4,'#6ff0e0');C(g,-.12,-.12,.14,'rgba(255,255,255,.7)');};
var PLC=['#2f7fd6','#d6532f','#d9a26a','#e5c88a','#3a5be0'];
BEAD.planet=function(g,c){var ty=((c.i/4)|0)%5;__drawSphere(g,PLC[ty],-.95,-.95,1.9,1.9);g.save();g.beginPath();g.arc(0,0,.93,0,TAU);g.clip();
  if(ty===0){E(g,-.2,-.1,.4,.3,.5,'#3fae5a');E(g,.4,.35,.25,.18,0,'#3fae5a');g.fillStyle='rgba(255,255,255,.35)';g.fillRect(-1,-.8,2,.1);}
  else if(ty===1){C(g,-.3,.2,.18,'rgba(0,0,0,.25)');C(g,.3,-.25,.12,'rgba(0,0,0,.25)');}
  else if(ty===2){g.fillStyle='rgba(140,70,30,.5)';g.fillRect(-1,-.45,2,.2);g.fillRect(-1,.05,2,.25);g.fillStyle='rgba(255,230,200,.35)';g.fillRect(-1,.45,2,.15);}
  else if(ty===4){g.strokeStyle='rgba(255,255,255,.3)';g.lineWidth=.08;g.beginPath();g.arc(-.4,.2,.6,-1,1);g.stroke();}
  g.restore();if(ty===3)E(g,0,0,1.3,.38,-.45,null,'rgba(235,210,150,.9)',.12);};
BEAD.ice=function(g,c){g.save();g.rotate((c.i*.37)%1.05);polyP(g,6,.95,'#6fb7e8');polyP(g,6,.82,'#bfe8ff');polyP(g,6,.5,'#eaf9ff','#8fcdf2',.03);
  g.strokeStyle='rgba(255,255,255,.7)';g.lineWidth=.04;g.beginPath();for(var k=0;k<6;k++){var an=k*Math.PI/3;g.moveTo(Math.cos(an)*.5,Math.sin(an)*.5);g.lineTo(Math.cos(an)*.82,Math.sin(an)*.82);}g.stroke();g.restore();
  var tw=Math.sin(c.t*2.6+c.i*1.9);if(tw>.8){g.fillStyle='#fff';star4(g,.4,-.35,.3);}};
BEAD.lava=function(g,c){g.beginPath();for(var k=0;k<9;k++){var a=k*TAU/9,rr=.72+hsh(c.i*.31+k)*.25;g.lineTo(Math.cos(a)*rr,Math.sin(a)*rr);}g.closePath();g.fillStyle='#2b2326';g.fill();g.lineWidth=.06;g.strokeStyle='#4a3a3c';g.stroke();
  var pu=.55+.45*Math.sin(c.t*3+c.i*.7);g.strokeStyle='rgba(255,'+((110+pu*70)|0)+',20,'+(.6+pu*.4)+')';g.lineWidth=.09;g.beginPath();
  for(var q=0;q<3;q++){var a2=hsh(c.i+q*9)*TAU;g.moveTo(0,0);g.lineTo(Math.cos(a2+.4)*.4,Math.sin(a2+.4)*.4);g.lineTo(Math.cos(a2)*.8,Math.sin(a2)*.8);}g.stroke();
  C(g,0,0,.12,'rgba(255,170,40,'+(.5+pu*.5)+')');};
BEAD.bone=function(g,c,hd){
  if(hd){C(g,0,0,1,'#cbbf9f');C(g,0,0,.92,'#efe6d2');RR(g,.75,0,.5,.7,.1,'#e2d8bf');for(var k=-2;k<=2;k++)RR(g,1.0,k*.13,.12,.07,.02,'#fff');return;}
  g.strokeStyle='#e9dfc9';g.lineWidth=.12;g.lineCap='round';g.beginPath();
  if(c.i%3===0)for(var sd=-1;sd<=1;sd+=2){g.moveTo(BX+.05,sd*.4);g.quadraticCurveTo(BX-.1,sd*1.1,BX-.5,sd*1.2);}
  g.stroke();for(var s2=-1;s2<=1;s2+=2)RR(g,BX-.08,s2*.62,.22,.36,.08,'#efe6d2','#cbbf9f',.03);
  __drawSphere(g,'#efe6d2',BX-.5,-.5,1,1);};
BEAD.star=function(g,c){var rot=c.t*.8*(c.i%2?1:-1)+c.i;STAR(g,0,0,.98,.44,rot,'#ffd23a','#c98a00',.05);STAR(g,0,0,.72,.32,rot,'#ffe98a');C(g,-.1,-.1,.14,'rgba(255,255,255,.6)');
  var tw=Math.sin(c.t*3+c.i*2.1);if(tw>.85){g.fillStyle='#fff';star4(g,.5,-.5,.28);}};
function bead(name,cat,cols,key,opt){
  opt=opt||{};var fn=BEAD[key];
  return {name:name,prem:1,cat:cat,c:cols,
    seg:function(g,c){if(!opt.slab)g.translate(BX,0);fn(g,c,false);},
    head:function(g,c){g.scale(1.12,1.12);fn(g,c,true);},
    eyes:opt.eyes||{x:.3,y:.46,r:.34,st:'std'}};
}
var SLAB={slab:1};
var PREM_DEFS=[
 car('F1 Racer',['#d72828','#f2f2f2'],{w:.42,gn:6,body:'#d72828',accent:'#ffd23a',deco:'f1',headFn:f1Head,wh:[[1,.5,.5,.88],[4,.5,.5,.88]]}),
 car('Police Van',['#f2f4f8','#1c4fd8'],{w:.88,cab:[2,3],body:'#f2f4f8',roof:'#e4e8ee',glass:'#1a2a40',deco:'police'}),
 car('Cargo Truck',['#2a6fd6','#f1f3f5'],{w:.85,gn:8,cab:[1],slab:function(r){return r<2?'#2a6fd6':'#f1f3f5';},roof:'#245cb0',accent:'#2a6fd6',deco:'truck',wh:[[1,.4,.34,.98],[4,.4,.34,.98],[6,.4,.34,.98]]}),
 car('Ambulance',['#fafafa','#e3262d'],{w:.88,cab:[2,3],body:'#fafafa',roof:'#eceff3',glass:'#1a2a40',deco:'ambulance'}),
 car('Fire Truck',['#d6262d','#ffd23a'],{w:.88,gn:7,cab:[1],body:'#d6262d',roof:'#b81e24',deco:'fire',wh:[[1,.4,.34,1.0],[5,.4,.34,1.0]]}),
 car('Taxi',['#ffc61a','#15151a'],{w:.85,cab:[2,3],body:'#ffc61a',roof:'#ffd84a',deco:'taxi'}),
 car('School Bus',['#ffbf00','#222222'],{w:.9,gn:8,cab:[],body:'#ffbf00',glass:'#2a3a4a',deco:'bus',wh:[[1,.42,.34,1.02],[6,.42,.34,1.02]]}),
 car('Army Tank',['#56683a','#2f3a22'],{w:.62,wy:.93,gn:6,cab:[],tracks:true,body:'#56683a',deco:'tank',headFn:tankHead}),
 car('Steam Train',['#b03a2e','#26262c'],{w:.85,gn:7,cab:[],slab:function(r,gi){return ['#b03a2e','#2e6db0','#2e9b5a','#2a2a2f'][gi%4];},wc:'#b52b2b',deco:'train',headFn:trainHead,wh:[[1,.4,.34,.98],[5,.4,.34,.98]]}),
 car('Monster Truck',['#2f80ed','#ffb02a'],{w:.72,gn:6,cab:[2],body:'#2f80ed',roof:'#2672d6',deco:'monster',wh:[[1,.72,.62,1.05],[4,.72,.62,1.05]]}),
 car('Rally Car',['#2a5bd7','#ffd23a'],{w:.82,cab:[2,3],body:'#2a5bd7',roof:'#244fba',accent:'#ffd23a',deco:'rally'}),
 car('Garbage Truck',['#2fae5a','#1f7a3e'],{w:.9,gn:7,cab:[1],slab:function(r){return r<3?'#2fae5a':'#1f7a3e';},roof:'#278f4a',deco:'garbage',wh:[[1,.4,.34,1.02],[4,.4,.34,1.02],[6,.4,.34,1.02]]}),
 car('Bulldozer',['#f5c400','#caa100'],{w:.7,wy:.98,gn:6,cab:[3],tracks:true,body:'#f5c400',roof:'#d9ab00',deco:'dozer'}),
 car('Ice-Cream Van',['#ff9ec7','#ffffff'],{w:.85,cab:[2,3],body:'#ff9ec7',roof:'#fff0f6',deco:'icecream'}),
 car('Pickup Truck',['#e8590c','#26262c'],{w:.8,gn:6,cab:[1],body:'#e8590c',roof:'#cc4c08',deco:'pickup'}),
 car('Hot Rod',['#17171c','#ff7a18'],{w:.8,cab:[3],body:'#17171c',roof:'#101014',accent:'#ff7a18',deco:'hotrod'}),
 car('Tractor',['#2fa84a','#ffd23a'],{w:.6,gn:6,cab:[3,4],body:'#2fa84a',roof:'#ffd23a',deco:'tractor',wh:[[1,.35,.3,.78],[4,.8,.62,1.08]]}),
 car('Cement Mixer',['#f28c1d','#f2c200'],{w:.88,gn:7,cab:[1],slab:function(r){return r<2?'#f2c200':'#f28c1d';},roof:'#d9ab00',deco:'mixer',wh:[[1,.4,.34,1.02],[4,.4,.34,1.02],[6,.4,.34,1.02]]}),
 bead('Coin Chain','Treasure',['#ffc933','#9c6a00'],'coin'),
 bead('Gem Chain','Treasure',['#ff3b5c','#3bb0ff','#34d17a'],'gem'),
 bead('Pearl Strand','Treasure',['#f6eef3','#d8c8d4'],'pearl'),
 bead('Gold Bars','Treasure',['#f2b51d','#a8740c'],'bar'),
 bead('Silver Chain','Treasure',['#cfd5e0','#7d8594'],'link',SLAB),
 bead('Casino Chips','Treasure',['#d6262f','#2b59d6','#1f9d55'],'chip'),
 bead('Dice Roll','Treasure',['#f7f7f2','#1a1a22'],'dice'),
 bead('Diamond Strand','Treasure',['#e6f6ff','#7fb8e0'],'diamond'),
 bead('Burger Stack','Food',['#e0a458','#6b3a1e','#6cc24a'],'burger'),
 bead('Donut Chain','Food',['#ff7eb6','#e0a35a'],'donut'),
 bead('Sushi Roll','Food',['#f7f5ec','#16201b','#ff7f5e'],'sushi'),
 bead('Pancake Stack','Food',['#e7b560','#a96a28'],'pancake'),
 bead('Corn Cob','Food',['#ffd93a','#c99a00'],'corn'),
 bead('Sausage Links','Food',['#c24b2c','#7a2a14'],'sausage'),
 bead('Watermelon','Food',['#ff4a5a','#52b04a'],'melon'),
 bead('Macarons','Food',['#ff9ec4','#9fe0c0','#b9a6ff'],'macaron'),
 bead('Candy Cane','Food',['#e0243a','#fdfdfd'],'cane'),
 bead('Cookie Chain','Food',['#c98d4b','#4a2a16'],'cookie'),
 bead('Gear Chain','Tech',['#aeb6c4','#c9a24a'],'gear'),
 bead('Circuit Board','Tech',['#0f6a3a','#d9a441'],'pcb',SLAB),
 bead('Server Rack','Tech',['#232833','#37ff7a'],'server',SLAB),
 bead('Film Strip','Tech',['#101014','#6aa6ff','#ffb76a'],'film',SLAB),
 bead('Piano Keys','Tech',['#f7f7f4','#14141a'],'piano',SLAB),
 bead('Battery Pack','Tech',['#35d46b','#ffd23a'],'battery',SLAB),
 bead('Toy Blocks','Tech',['#e63946','#ffd23a','#2a7de1'],'blocks',SLAB),
 bead('Disco Balls','Tech',['#c9ccd6','#ff4fd8'],'disco'),
 bead('Centipede','Nature',['#b5562a','#5e2a14'],'centi',{eyes:{x:.34,y:.46,r:.3,st:'std'}}),
 bead('Caterpillar','Nature',['#6fd04a','#ff7a3a'],'cater'),
 bead('Dino Plates','Nature',['#58b04e','#e8782a'],'dino'),
 bead('Bamboo','Nature',['#7bc043','#4d8a2a'],'bamboo',SLAB),
 bead('Wood Log','Nature',['#8a5a2b','#d6a766'],'log',SLAB),
 bead('Flower Chain','Nature',['#ff7aa8','#ffe14a','#b78cff'],'flower'),
 bead('Fish Bones','Nature',['#124a5a','#e9f3f2'],'fish',{slab:1,eyes:{x:.3,y:.42,r:.26,st:'socket'}}),
 bead('Ladybugs','Nature',['#e8262d','#15151a'],'lady'),
 bead('Cactus','Nature',['#3f9a4a','#ff5fa0'],'cactus'),
 bead('Honeycomb','Nature',['#f2b01e','#a86a0a'],'honey'),
 bead('UFO Chain','Fantasy',['#aeb6c7','#6ff0e0'],'ufo',{eyes:{x:.3,y:.46,r:.3,st:'alien'}}),
 bead('Planets','Fantasy',['#2f7fd6','#d6532f','#e5c88a'],'planet'),
 bead('Ice Crystals','Fantasy',['#bfe8ff','#6fb7e8'],'ice'),
 bead('Lava Rocks','Fantasy',['#2b2326','#ff6a1a'],'lava',{eyes:{x:.3,y:.46,r:.3,st:'glow',col:'#ffb02a'}}),
 bead('Spine Bones','Fantasy',['#efe6d2','#cbbf9f'],'bone',{eyes:{x:.3,y:.42,r:.3,st:'socket'}}),
 bead('Star Chain','Fantasy',['#ffd23a','#c98a00'],'star')
];

/* ---------- premium set 2: shape, motif, pattern and limb engine ---------- */
var PI=Math.PI;
function rrP(g,x,y,w,h,r){g.moveTo(x+r,y);g.lineTo(x+w-r,y);g.quadraticCurveTo(x+w,y,x+w,y+r);g.lineTo(x+w,y+h-r);g.quadraticCurveTo(x+w,y+h,x+w-r,y+h);g.lineTo(x+r,y+h);g.quadraticCurveTo(x,y+h,x,y+h-r);g.lineTo(x,y+r);g.quadraticCurveTo(x,y,x+r,y);g.closePath();}
function ngonP(g,n,r,rot){for(var k=0;k<n;k++){var a=rot+k*TAU/n;g.lineTo(Math.cos(a)*r,Math.sin(a)*r);}g.closePath();}
function starP(g,n,ro,ri,rot){for(var k=0;k<n*2;k++){var a=(rot||0)+k*PI/n,rr=k%2?ri:ro;g.lineTo(Math.cos(a)*rr,Math.sin(a)*rr);}g.closePath();}
function heartP(g,r){g.moveTo(0,.9*r);g.bezierCurveTo(-1.3*r,.1*r,-.9*r,-.9*r,0,-.35*r);g.bezierCurveTo(.9*r,-.9*r,1.3*r,.1*r,0,.9*r);g.closePath();}
function shapeP(g,k,r){
  var q,a,b;
  g.beginPath();
  switch(k){
    case 'square':rrP(g,-r*.85,-r*.85,r*1.7,r*1.7,r*.28);break;
    case 'pill':rrP(g,-r*1.0,-r*.62,r*2,r*1.24,r*.62);break;
    case 'diamond':g.moveTo(r*1.1,0);g.lineTo(0,r*.85);g.lineTo(-r*1.1,0);g.lineTo(0,-r*.85);g.closePath();break;
    case 'tri':ngonP(g,3,r*1.15,0);break;
    case 'pent':ngonP(g,5,r,0);break;
    case 'hex':ngonP(g,6,r,0);break;
    case 'oct':ngonP(g,8,r,PI/8);break;
    case 'star4':starP(g,4,r*1.1,r*.38,0);break;
    case 'star5':starP(g,5,r*1.1,r*.5,0);break;
    case 'star8':starP(g,8,r*1.05,r*.66,0);break;
    case 'burst':starP(g,12,r*1.05,r*.8,0);break;
    case 'heart':g.save();g.rotate(-PI/2);heartP(g,r);g.restore();break;
    case 'drop':g.save();g.rotate(PI/2);g.moveTo(0,-r*1.1);g.bezierCurveTo(r*.4,-r*.5,r*.9,0,r*.9,r*.3);g.arc(0,r*.3,r*.9,0,PI);g.bezierCurveTo(-r*.9,0,-r*.4,-r*.5,0,-r*1.1);g.closePath();g.restore();break;
    case 'cross':a=r*.34;b=r;g.moveTo(-a,-b);g.lineTo(a,-b);g.lineTo(a,-a);g.lineTo(b,-a);g.lineTo(b,a);g.lineTo(a,a);g.lineTo(a,b);g.lineTo(-a,b);g.lineTo(-a,a);g.lineTo(-b,a);g.lineTo(-b,-a);g.lineTo(-a,-a);g.closePath();break;
    case 'clover':for(q=0;q<4;q++){a=Math.cos(q*PI/2)*r*.45;b=Math.sin(q*PI/2)*r*.45;g.moveTo(a+r*.5,b);g.arc(a,b,r*.5,0,TAU);}break;
    case 'crescent':g.arc(0,0,r,.896,TAU-.896);g.arc(.45*r,0,.8*r,-1.35,1.35,true);g.closePath();break;
    case 'leaf':g.moveTo(-r,0);g.quadraticCurveTo(0,-r*1.15,r,0);g.quadraticCurveTo(0,r*1.15,-r,0);break;
    case 'shield':g.moveTo(-r*.9,-r*.85);g.lineTo(r*.15,-r*.85);g.quadraticCurveTo(r*.9,-r*.7,r*1.05,0);g.quadraticCurveTo(r*.9,r*.7,r*.15,r*.85);g.lineTo(-r*.9,r*.85);g.closePath();break;
    case 'ring':g.arc(0,0,r,0,TAU);g.moveTo(r*.55,0);g.arc(0,0,r*.55,0,TAU,true);break;
    case 'cog':for(q=0;q<8;q++){a=q*TAU/8;g.lineTo(Math.cos(a-.2)*r*.78,Math.sin(a-.2)*r*.78);g.lineTo(Math.cos(a-.1)*r,Math.sin(a-.1)*r);g.lineTo(Math.cos(a+.1)*r,Math.sin(a+.1)*r);g.lineTo(Math.cos(a+.2)*r*.78,Math.sin(a+.2)*r*.78);}g.closePath();break;
    case 'cloud':g.moveTo(.2*r+.5*r,-.5*r);g.arc(.2*r,-.5*r,.5*r,0,TAU);g.moveTo(-.2*r+.66*r,0);g.arc(-.2*r,0,.66*r,0,TAU);g.moveTo(.15*r+.5*r,.5*r);g.arc(.15*r,.5*r,.5*r,0,TAU);rrP(g,-.6*r,-.8*r,.9*r,1.6*r,.4*r);break;
    case 'bolt':g.save();g.rotate(PI/2);g.moveTo(.2*r,-r);g.lineTo(-.55*r,.1*r);g.lineTo(-.05*r,.1*r);g.lineTo(-.25*r,r);g.lineTo(.55*r,-.15*r);g.lineTo(.05*r,-.15*r);g.closePath();g.restore();break;
    case 'chevron':g.moveTo(-r*.9,-r*.9);g.lineTo(r*.1,-r*.9);g.lineTo(r*.95,0);g.lineTo(r*.1,r*.9);g.lineTo(-r*.9,r*.9);g.lineTo(-r*.05,0);g.closePath();break;
    case 'lens':g.moveTo(-r*1.05,0);g.quadraticCurveTo(0,-r,r*1.05,0);g.quadraticCurveTo(0,r,-r*1.05,0);break;
    case 'spade':g.save();g.rotate(PI/2);g.scale(1,-1);heartP(g,r);g.moveTo(0,-.2*r);g.lineTo(-.3*r,-.95*r);g.lineTo(.3*r,-.95*r);g.closePath();g.restore();break;
    case 'club':g.save();g.rotate(PI/2);g.moveTo(.45*r,-.5*r);g.arc(0,-.5*r,.45*r,0,TAU);g.moveTo(-.05*r,.2*r);g.arc(-.5*r,.2*r,.45*r,0,TAU);g.moveTo(.95*r,.2*r);g.arc(.5*r,.2*r,.45*r,0,TAU);g.moveTo(0,0);g.lineTo(-.3*r,.95*r);g.lineTo(.3*r,.95*r);g.closePath();g.restore();break;
    default:g.arc(0,0,r,0,TAU);
  }
}
function bev(g,k,r,col,dk){
  shapeP(g,k,r);g.fillStyle=dk;g.fill();
  shapeP(g,k,r*.88);g.fillStyle=col;g.fill();
  g.save();g.translate(-r*.1,-r*.12);shapeP(g,k,r*.5);g.fillStyle='rgba(255,255,255,.26)';g.fill();g.restore();
}
function tri(x){x=x-Math.floor(x);return x<.5?x*2:2-x*2;}
function Ex(g,x,y,rx,ry,rot,f){g.beginPath();g.ellipse(x,y,rx,ry,rot,0,TAU);g.fillStyle=f;g.fill();}

/* ----- motifs drawn on top of a bead (bead radius is about 0.9) ----- */
var M={};
M.dot=function(g,m){C(g,0,0,.22,m);};
M.ring=function(g,m){C(g,0,0,.46,null,m,.1);};
M.dots3=function(g,m){C(g,0,-.42,.13,m);C(g,0,0,.13,m);C(g,0,.42,.13,m);};
M.dots6=function(g,m){for(var k=0;k<6;k++)C(g,Math.cos(k*1.0472)*.5,Math.sin(k*1.0472)*.5,.11,m);};
M.plus=function(g,m){RR(g,0,0,.2,.9,.05,m);RR(g,0,0,.9,.2,.05,m);};
M.x=function(g,m){g.save();g.rotate(PI/4);M.plus(g,m);g.restore();};
M.star=function(g,m){g.beginPath();starP(g,5,.5,.22,-PI/2);g.fillStyle=m;g.fill();};
M.spark=function(g,m,c){g.fillStyle=m;star4(g,0,0,.5+.15*Math.sin(c.t*4+c.i));};
M.eye=function(g,m){E(g,0,0,.55,.34,0,'#fff');C(g,.05,0,.2,m);C(g,.1,-.05,.06,'#fff');};
M.spiral=function(g,m){var p=[];for(var k=0;k<36;k++){var a=k*.4,r=k*.017;p.push(Math.cos(a)*r,Math.sin(a)*r);}L(g,p,m,.09);};
M.swirl=function(g,m){L(g,[-.5,.15,-.3,-.2,-.05,.05,.2,.3,.5,-.1],m,.11);};
M.bolt=function(g,m){P(g,[.1,-.5,-.3,.05,0,.05,-.1,.5,.3,-.05,0,-.05],m);};
M.moon=function(g,m){g.save();g.scale(.5,.5);shapeP(g,'crescent',1);g.fillStyle=m;g.fill();g.restore();};
M.check=function(g,m){L(g,[-.4,0,-.1,.3,.4,-.3],m,.14);};
M.zig=function(g,m){L(g,[-.3,-.45,.3,-.15,-.3,.15,.3,.45],m,.1);};
M.wave=function(g,m){var p=[];for(var k=-4;k<=4;k++)p.push(Math.sin(k*1.2)*.2,k*.12);L(g,p,m,.1);};
M.heart=function(g,m){g.save();g.scale(.5,.5);shapeP(g,'heart',1);g.fillStyle=m;g.fill();g.restore();};
M.stripe=function(g,m){RR(g,0,0,.2,1.3,.04,m);};
M.hstripe=function(g,m){RR(g,0,0,1.3,.2,.04,m);};
M.dstripe=function(g,m){g.save();g.rotate(PI/4);RR(g,0,0,.2,1.5,.04,m);g.restore();};
M.grid=function(g,m){g.strokeStyle=m;g.lineWidth=.07;g.beginPath();for(var k=-1;k<=1;k++){g.moveTo(k*.4,-.7);g.lineTo(k*.4,.7);g.moveTo(-.7,k*.4);g.lineTo(.7,k*.4);}g.stroke();};
M.target=function(g,m){C(g,0,0,.55,null,m,.08);C(g,0,0,.27,null,m,.08);C(g,0,0,.07,m);};
M.checker=function(g,m){g.fillStyle=m;g.fillRect(-.5,-.5,.5,.5);g.fillRect(0,0,.5,.5);};
M.facet=function(g,m){var a0=g.globalAlpha;g.globalAlpha=a0*.6;g.strokeStyle=m;g.lineWidth=.06;g.beginPath();for(var k=0;k<6;k++){var a=k*1.0472;g.moveTo(Math.cos(a)*.18,Math.sin(a)*.18);g.lineTo(Math.cos(a)*.75,Math.sin(a)*.75);}g.stroke();g.globalAlpha=a0;};
M.vein=function(g,m){L(g,[-.7,0,.7,0],m,.07);L(g,[-.3,0,0,-.35,-.1,0,.1,.35],m,.06);L(g,[.0,0,.3,-.32],m,.06);L(g,[.0,0,.3,.32],m,.06);};
M.scale=function(g,m){g.strokeStyle=m;g.lineWidth=.07;g.beginPath();for(var r=0;r<3;r++)for(var k=0;k<2;k++){g.moveTo(-.1+r*.3-.12,(k-.5)*.55+.28);g.arc(-.1+r*.3-.4,(k-.5)*.55,.28,-.9,.9);}g.stroke();};
M.smile=function(g,m){g.beginPath();g.arc(0,0,.4,.2,PI-.2);g.lineWidth=.1;g.strokeStyle=m;g.lineCap='round';g.stroke();};
M.snow=function(g,m){g.strokeStyle=m;g.lineWidth=.08;g.lineCap='round';g.beginPath();for(var k=0;k<3;k++){var a=k*1.0472;g.moveTo(Math.cos(a)*.6,Math.sin(a)*.6);g.lineTo(-Math.cos(a)*.6,-Math.sin(a)*.6);}g.stroke();};
M.eq=function(g,m,c){g.fillStyle=m;for(var k=-1;k<=1;k++){var h=.25+.4*Math.abs(Math.sin(c.t*4+k*1.7+c.i));g.fillRect(-.12,k*.36-.1,h*1.3,.2);}};
M.sun=function(g,m){C(g,0,0,.26,m);g.strokeStyle=m;g.lineWidth=.08;g.beginPath();for(var k=0;k<8;k++){var a=k*PI/4;g.moveTo(Math.cos(a)*.4,Math.sin(a)*.4);g.lineTo(Math.cos(a)*.62,Math.sin(a)*.62);}g.stroke();};
M.pent=function(g,m){g.beginPath();ngonP(g,5,.42,0);g.fillStyle=m;g.fill();};
M.ribs=function(g,m){g.strokeStyle=m;g.lineWidth=.07;g.beginPath();g.moveTo(-.85,0);g.lineTo(.85,0);g.moveTo(0,-.85);g.lineTo(0,.85);g.moveTo(-.5,-.7);g.quadraticCurveTo(-.15,0,-.5,.7);g.moveTo(.5,-.7);g.quadraticCurveTo(.15,0,.5,.7);g.stroke();};
M.swoosh=function(g,m){g.strokeStyle=m;g.lineWidth=.09;g.beginPath();g.arc(-.95,0,.8,-.75,.75);g.moveTo(.95+.5,0);g.arc(.95,0,.8,PI-.75,PI+.75);g.stroke();};
M.stitch=function(g,m){g.strokeStyle=m;g.lineWidth=.07;g.beginPath();g.arc(-1.0,0,.8,-.7,.7);g.moveTo(1.0-.55,-.55);g.arc(1.0,0,.8,PI-.7,PI+.7);for(var k=-2;k<=2;k++){g.moveTo(-.45,k*.24);g.lineTo(-.28,k*.24);g.moveTo(.45,k*.24);g.lineTo(.28,k*.24);}g.stroke();};
M.craters=function(g,m){var a0=g.globalAlpha;g.globalAlpha=a0*.5;C(g,-.3,-.25,.22,m);C(g,.3,.1,.17,m);C(g,-.1,.4,.12,m);g.globalAlpha=a0;};
M.pixel=function(g,m){g.fillStyle=m;g.fillRect(-.5,-.5,.33,.33);g.fillRect(.17,-.5,.33,.33);g.fillRect(-.17,-.17,.33,.33);g.fillRect(-.5,.17,.33,.33);g.fillRect(.17,.17,.33,.33);};
M.pip=function(g,m){C(g,0,0,.4,m);C(g,0,0,.22,'#222');};
M.shine=function(g,m){C(g,-.28,-.3,.16,m);};
M.hole=function(g,m){C(g,-.1,-.28,.12,'#10101a');C(g,-.1,.1,.12,'#10101a');C(g,.2,-.09,.12,'#10101a');};
M.petal=function(g,m){for(var k=0;k<5;k++){var a=k*1.2566;E(g,Math.cos(a)*.32,Math.sin(a)*.32,.2,.12,a,m);}};
M.flame=function(g,m,c){var f=Math.sin(c.t*9+c.i*2)*.08;g.beginPath();g.moveTo(.5+f,0);g.quadraticCurveTo(0,-.4,-.4,0);g.quadraticCurveTo(0,.4,.5+f,0);g.fillStyle=m;g.fill();};
M.cross=function(g,m){g.save();g.scale(.55,.55);shapeP(g,'cross',1);g.fillStyle=m;g.fill();g.restore();};
M.tick=function(g,m){g.strokeStyle=m;g.lineWidth=.07;g.beginPath();for(var k=0;k<8;k++){var a=k*PI/4;g.moveTo(Math.cos(a)*.55,Math.sin(a)*.55);g.lineTo(Math.cos(a)*.72,Math.sin(a)*.72);}g.stroke();};
M.pulse=function(g,m,c){var s=.35+.2*Math.sin(c.t*5+c.i*.8);C(g,0,0,s,null,m,.08);};

/* ----- links between beads ----- */
function linkDraw(g,c,o){
  var lc=o.lc||'#3b3b46';
  if(o.lk==='rod'){RR(g,0,0,1.3,.46,.2,lc);g.fillStyle='rgba(255,255,255,.22)';g.fillRect(-.6,-.2,1.2,.1);}
  else if(o.lk==='wire'){L(g,[-.7,0,.7,0],lc,.08);}
  else if(o.lk==='ribbon'){RR(g,0,0,1.3,.95,.1,lc);g.fillStyle='rgba(255,255,255,.2)';g.fillRect(-.62,-.45,1.24,.18);g.fillStyle='rgba(0,0,0,.2)';g.fillRect(-.62,.18,1.24,.27);}
  else if(o.lk==='chain'){var s=(c.i%2)?.5:.3;E(g,0,0,.5,s*.55,0,null,lc,.1);}
  else if(o.lk==='spine'){L(g,[-.7,0,.7,0],lc,.12);if(c.i%2)C(g,0,0,.22,lc);}
  else if(o.lk==='dash'){g.fillStyle=lc;if(c.i%2)g.fillRect(-.25,-.07,.5,.14);}
}
/* ----- head accessories ----- */
var ACC={};
ACC.crown=function(g,o){g.save();g.translate(-.3,0);g.beginPath();starP(g,6,.82,.55,0);g.fillStyle='#ffd23a';g.fill();g.lineWidth=.06;g.strokeStyle='#a87000';g.stroke();C(g,0,0,.2,'#e63946');g.restore();};
ACC.horns=function(g,o){for(var s=-1;s<=1;s+=2){g.beginPath();g.moveTo(0,s*.7);g.quadraticCurveTo(.15,s*1.45,.95,s*1.55);g.quadraticCurveTo(.55,s*1.0,.45,s*.62);g.closePath();g.fillStyle=o.hc||'#f2e6c9';g.fill();g.lineWidth=.04;g.strokeStyle='rgba(0,0,0,.4)';g.stroke();}};
ACC.ears=function(g,o){for(var s=-1;s<=1;s+=2){C(g,-.5,s*.9,.4,o.pal[0],'rgba(0,0,0,.35)',.05);C(g,-.5,s*.9,.22,o.hc||'#ffb3c6');}};
ACC.bunny=function(g,o){for(var s=-1;s<=1;s+=2){E(g,-.95,s*.5,.85,.24,s*.3,o.pal[0]);E(g,-.95,s*.5,.6,.11,s*.3,o.hc||'#ffb3c6');}};
ACC.antenna=function(g,o){for(var s=-1;s<=1;s+=2){L(g,[.5,s*.4,1.0,s*.9,1.45,s*.95],o.hc||'#222',.07);C(g,1.5,s*.95,.14,o.hc||'#222');}};
ACC.halo=function(g,o,c){if(c.hi){var a0=g.globalAlpha;g.save();g.globalCompositeOperation='lighter';g.globalAlpha=a0*.35;C(g,-.15,0,1.05,null,'#ffe27a',.3);g.restore();g.globalAlpha=a0;}C(g,-.15,0,.82,null,'#ffe27a',.13);};
ACC.tophat=function(g,o){C(g,-.2,0,.98,'#15151a');C(g,-.2,0,.62,'#2a2a33');C(g,-.2,0,.62,null,o.hc||'#c0392b',.12);};
ACC.wizard=function(g,o){C(g,-.3,0,.95,'#2a1f55');P(g,[.35,-.55,.35,.55,-1.45,.05],o.hc||'#5b3fd0','#1c1440',.05);STAR(g,-.1,0,.22,.1,0,'#ffe27a');};
ACC.mohawk=function(g,o){RR(g,-.2,0,1.55,.34,.17,o.hc||'#ff3d6a');g.fillStyle='rgba(255,255,255,.3)';g.fillRect(-.9,-.12,1.4,.07);};
ACC.bow=function(g,o){P(g,[-.5,0,-.98,.5,-.98,-.5],o.hc||'#ff4f9a','rgba(0,0,0,.3)',.04);P(g,[-.5,0,-.02,.5,-.02,-.5],o.hc||'#ff4f9a','rgba(0,0,0,.3)',.04);C(g,-.5,0,.15,'#fff');};
ACC.sprout=function(g,o){for(var s=-1;s<=1;s+=2)E(g,-.35,s*.35,.52,.2,s*.8,o.hc||'#4fc04a');};
ACC.flame=function(g,o,c){for(var k=0;k<3;k++){var w=Math.sin(c.t*9+k*2)*.18;P(g,[-.1,-.3+k*.0,-1.1-k*.25+w,0,-.1,.3],k===0?'#ff8a1a':(k===1?'#ffb52e':'#ffe27a'));}};
ACC.cone=function(g,o){P(g,[.25,-.55,.25,.55,-.95,0],o.hc||'#ff4fa0','rgba(0,0,0,.3)',.04);C(g,-.95,0,.16,'#ffe27a');};
ACC.spikes=function(g,o){g.fillStyle=o.hc||'#c9c9d4';for(var k=0;k<8;k++){g.save();g.rotate(k*PI/4+.2);g.beginPath();g.moveTo(.9,-.2);g.lineTo(.9,.2);g.lineTo(1.5,0);g.fill();g.restore();}};
ACC.viking=function(g,o){ACC.horns(g,{hc:'#f4efe0'});g.beginPath();g.arc(0,0,.95,PI*.62,PI*1.38);g.lineWidth=.2;g.strokeStyle='#8a8f9c';g.stroke();};
ACC.leaves=function(g,o){for(var k=0;k<6;k++){var a=k*TAU/6+.3;E(g,Math.cos(a)*.95,Math.sin(a)*.95,.34,.15,a,o.hc||'#4fc04a');}};
ACC.beak=function(g,o){P(g,[.9,-.3,1.55,0,.9,.3],o.hc||'#ffb02a','rgba(0,0,0,.35)',.04);};
ACC.mane=function(g,o){g.fillStyle=o.hc||'#d9831f';for(var k=0;k<10;k++){g.save();g.rotate(k*TAU/10);g.beginPath();g.moveTo(.8,-.3);g.lineTo(.8,.3);g.lineTo(1.45,0);g.fill();g.restore();}};
ACC.comb=function(g,o){for(var k=0;k<3;k++)C(g,-.3-k*.0,(k-1)*.34,.26,o.hc||'#e63946');};
ACC.tiara=function(g,o){g.beginPath();g.arc(-.1,0,.9,PI*.55,PI*1.45);g.lineWidth=.12;g.strokeStyle='#ffd23a';g.stroke();C(g,-.9,0,.15,'#7ad0ff');C(g,-.55,.7,.1,'#ff7aa8');C(g,-.55,-.7,.1,'#ff7aa8');};
ACC.visor=function(g,o){RR(g,.42,0,.34,1.65,.12,o.hc||'#1b2230');g.fillStyle='rgba(120,220,255,.55)';g.fillRect(.3,-.7,.1,1.4);};
ACC.none=function(){};

/* ----- generic definition builders ----- */
function eyesOf(o){return o.ey==='none'?false:{x:.32,y:.46,r:.3,st:o.ey||'std',col:o.ec};}
function mkBead(name,cat,shape,pal,o){
  o=o||{};o.pal=pal;var np=pal.length,shapes=Array.isArray(shape)?shape:[shape];o.dk=pal.map(function(c){var q=rgbOf(c);return (q[0]+q[1]+q[2])<190?mix(c,'w',.38):mix(c,'k',.42);});
  var hs=o.hs||'circle';
  function draw(g,c,hd){
    var k=hd?0:(c.i>>1),gi=o.alt?k:((k/(o.grp||2))|0),pi=gi%np,sh=hd?hs:shapes[gi%shapes.length],t=c.t;
    var sc=(o.sz||.82)*(hd?1.36:1),ang=hd?0:(o.rot||0)+(o.tilt?(k%2?o.tilt:-o.tilt):0),oy=0,a0=g.globalAlpha;
    if(o.big&&!hd&&k%o.big===0)sc*=1.22;
    if(o.anim==='spin'&&!hd)ang+=t*1.6*(k%2?1:-1)+k;
    else if(o.anim==='pulse')sc*=1+.14*Math.sin(t*4+k*.7);
    else if(o.anim==='bob'&&!hd)oy=Math.sin(t*3+k*.9)*.2;
    g.save();g.translate(0,oy);g.rotate(ang);g.scale(sc,sc);
    bev(g,sh,1,pal[pi],o.dk[pi]);
    if(o.anim==='wave'){g.globalAlpha=a0*(.5+.5*Math.sin(t*3-k*.7))*.55;shapeP(g,sh,.9);g.fillStyle='#fff';g.fill();g.globalAlpha=a0;}
    if(o.mo&&(o.anim!=='blink'||Math.sin(t*5+k*1.3)>-.2)&&(!hd||o.hmo))M[o.mo](g,o.mc||'#fff',c);
    g.restore();
  }
  return {name:name,prem:1,cat:cat,c:pal,eyes:eyesOf(o),
    seg:function(g,c){if(o.lk)linkDraw(g,c,o);if(c.i%2===0)draw(g,c,false);},
    head:function(g,c){draw(g,c,true);(ACC[o.hd||'none'])(g,o,c);}};
}
/* patterns: coloured columns along the body, with arc-length continuity */
var PAT={},OV={};
function perOv(g,c,p,ph,cb){var lo=c.i*c.sp-.1,hi=c.i*c.sp+.75;for(var j=Math.floor((lo-ph)/p);j<=Math.ceil((hi-ph)/p);j++){var a=j*p+ph,x=c.i*c.sp-a;if(x>-.72&&x<.12)cb(g,x,j);}}
function mkTube(name,cat,pal,o){
  o=o||{};o.pal=pal;var W=o.w||.92,rows=o.rows||1,np=pal.length,fn=PAT[o.pat],ov=OV[o.ov];
  if(o.pat==='flow'&&!o.ramp)o.ramp=rampOf(pal,24,true);
  function tube(g,c){
    var x,r,x0=-.64,step=.13,rh=2*W/rows;
    for(x=x0;x<.0;x+=step){
      var a=c.i*c.sp-(x+step/2);
      for(r=0;r<rows;r++){var col=fn?fn(a,rows>1?(r+.5)/rows*2-1:0,o,c,r):pal[0];g.fillStyle=col;g.fillRect(x,-W+r*rh,step+.025,rh+.02);}
    }
    if(ov)ov(g,c,o);
    g.fillStyle='rgba(255,255,255,.2)';g.fillRect(x0,-W,.66,W*.5);g.fillStyle='rgba(0,0,0,.26)';g.fillRect(x0,W*.42,.66,W*.58);
    g.fillStyle='rgba(0,0,0,.4)';g.fillRect(x0,-W-.03,.66,.06);g.fillRect(x0,W-.03,.66,.06);
  }
  return {tube:tube,W:W};
}
function mkPat(name,cat,pal,o){
  var T=mkTube(name,cat,pal,o),hd=o.hd||'none',hp=o.hpal||pal;
  return {name:name,prem:1,cat:cat,c:pal,eyes:eyesOf(o),
    seg:function(g,c){T.tube(g,c);},
    head:function(g,c){var a=hp[0],d=mix(a,'k',.42);shapeP(g,o.hs||'circle',1.12);g.fillStyle=d;g.fill();shapeP(g,o.hs||'circle',1.0);g.fillStyle=a;g.fill();
      if(hp[1]){var a0=g.globalAlpha;shapeP(g,o.hs||'circle',.55);g.fillStyle=hp[1];g.globalAlpha=a0*.4;g.fill();g.globalAlpha=a0;}
      g.save();g.translate(-.1,-.15);shapeP(g,'circle',.5);g.fillStyle='rgba(255,255,255,.22)';g.fill();g.restore();(ACC[hd])(g,o,c);}};
}
/* creatures: a tube body with limbs on each side */
var AP={};
function limbCol(o,k){return o.lp[k%o.lp.length];}
AP.wings=function(g,c,o,s){if(c.i%3)return;var sw=Math.sin(c.t*6-c.i*.35)*.45;g.save();g.translate(-.3,s*.8);g.rotate(s*(.3+sw));E(g,0,s*.8,.4,1.05,0,o.lp[0]);E(g,0,s*.8,.2,.8,0,o.lp[1]);g.restore();};
AP.bat=function(g,c,o,s){if(c.i%3)return;var sw=Math.sin(c.t*5-c.i*.3)*.35;g.save();g.translate(-.3,s*.8);g.rotate(s*sw);P(g,[0,0,.7,s*.9,.25,s*1.35,-.1,s*1.1,-.45,s*1.5,-.5,s*.6],o.lp[0],o.lp[1],.05);g.restore();};
AP.fairy=function(g,c,o,s){if(c.i%2)return;var sw=Math.sin(c.t*9-c.i*.5)*.3,a0=g.globalAlpha;g.globalAlpha=a0*.75;g.save();g.translate(-.3,s*.8);g.rotate(s*(.5+sw));E(g,0,s*.55,.3,.62,0,o.lp[0],o.lp[1],.04);g.restore();g.globalAlpha=a0;};
AP.feather=function(g,c,o,s){if(c.i%2)return;var sw=Math.sin(c.t*4-c.i*.4)*.25;g.save();g.translate(-.3,s*.85);for(var k=-1;k<=1;k++){g.save();g.rotate(s*(.3+sw)+k*.35*s);L(g,[0,0,0,s*1.5],o.lp[(k+1)%o.lp.length],.16);g.restore();}g.restore();};
AP.rotor=function(g,c,o,s){if(c.i%4||s<0)return;g.save();g.translate(-.3,0);g.rotate(c.t*14+c.i);L(g,[-1.9,0,1.9,0],o.lp[0],.12);g.restore();C(g,-.3,0,.18,o.lp[1]);};
AP.fins=function(g,c,o,s){if(c.i%2)return;var sw=Math.sin(c.t*5-c.i*.4)*.35;P(g,[-.55,s*.85,.05,s*.85,-.35+sw,s*1.7],o.lp[0],o.lp[1],.04);};
AP.spikes=function(g,c,o,s){if(c.i%2)return;P(g,[-.55,s*.85,.05,s*.85,-.25,s*1.55],o.lp[0],o.lp[1],.03);};
AP.oars=function(g,c,o,s){if(c.i%3)return;var sw=Math.sin(c.odo/c.r*.9+c.i*.6)*.7;g.save();g.translate(-.3,s*.8);L(g,[0,0,sw,s*1.3,sw*1.4,s*2.1],o.lp[0],.1);E(g,sw*1.5,s*2.2,.38,.2,s*.4,o.lp[1]);g.restore();};
AP.legs=function(g,c,o,s){if(c.i%2)return;var sw=Math.sin(c.odo/c.r*1.1+c.i*.9+(s>0?0:PI))*.5;L(g,[-.3,s*.8,-.3+sw*.4,s*1.4,-.15+sw,s*2.0],o.lp[0],.11);C(g,-.15+sw,s*2.0,.08,o.lp[1]);};
AP.tentacle=function(g,c,o,s){if(c.i%2)return;var w=Math.sin(c.t*4-c.i*.5);g.beginPath();g.moveTo(-.3,s*.8);g.quadraticCurveTo(-.3-w*.6,s*1.5,-.3+w*.4,s*2.2);g.lineWidth=.16;g.lineCap='round';g.strokeStyle=o.lp[0];g.stroke();C(g,-.3+w*.4,s*2.2,.1,o.lp[1]);};
AP.petals=function(g,c,o,s){if(c.i%2)return;E(g,-.3,s*1.2,.3,.5,s*.2*Math.sin(c.t*2+c.i),o.lp[(c.i>>1)%o.lp.length]);};
AP.thorns=function(g,c,o,s){if(c.i%2)return;P(g,[-.55,s*.8,-.05,s*.8,-.1,s*1.45],o.lp[0]);};
AP.icicles=function(g,c,o,s){if(c.i%2)return;var l=1.2+.6*Math.sin(c.i*1.7);P(g,[-.5,s*.85,-.1,s*.85,-.3,s*(.85+l)],o.lp[0],o.lp[1],.03);};
AP.branches=function(g,c,o,s){if(c.i%3)return;L(g,[-.3,s*.85,-.1,s*1.4,.25,s*1.9],o.lp[0],.12);L(g,[-.1,s*1.4,-.5,s*1.8],o.lp[0],.09);C(g,.25,s*1.9,.13,o.lp[1]);};
AP.flaps=function(g,c,o,s){var o2=Math.max(0,Math.sin(c.t*3));g.save();g.translate(-.3,s*.6);g.rotate(s*o2*.4);RR(g,0,s*.35,.9,.7,.2,o.lp[0]);g.restore();};
AP.ribbons=function(g,c,o,s){if(c.i%2)return;var w=Math.sin(c.t*5-c.i*.4);L(g,[-.3,s*.9,-1.0,s*(1.2+w*.2),-1.8,s*(1.0+w*.3)],o.lp[(c.i>>1)%o.lp.length],.13);};
function mkCrit(name,cat,pal,limb,o){
  o=o||{};o.lp=o.lp||[pal[1],pal[0]];var T=mkTube(name,cat,pal,o),ap=AP[limb],hd=o.hd||'none',hp=o.hpal||pal;
  return {name:name,prem:1,cat:cat,c:pal,eyes:eyesOf(o),
    seg:function(g,c){ap(g,c,o,1);ap(g,c,o,-1);T.tube(g,c);},
    head:function(g,c){var a=hp[0],d=mix(a,'k',.42);shapeP(g,o.hs||'circle',1.14);g.fillStyle=d;g.fill();shapeP(g,o.hs||'circle',1.02);g.fillStyle=a;g.fill();
      g.save();g.translate(-.1,-.15);shapeP(g,'circle',.5);g.fillStyle='rgba(255,255,255,.22)';g.fill();g.restore();(ACC[hd])(g,o,c);}};
}

/* ----- column patterns ----- */
function pm(n,m){return ((n%m)+m)%m;}
PAT.solid=function(a,y,o){return o.pal[0];};
PAT.stripes=function(a,y,o){return o.pal[pm(Math.floor(a/(o.p||.5)),2)];};
PAT.bands=function(a,y,o){return o.pal[pm(Math.floor(a/(o.p||.7)),o.pal.length)];};
PAT.diag=function(a,y,o){return o.pal[pm(Math.floor((a+y*(o.sl||.5))/(o.p||.4)),o.pal.length)];};
PAT.checker=function(a,y,o,c,r){return o.pal[(Math.floor(a/(o.p||.4))+r)&1];};
PAT.hound=function(a,y,o,c,r){return pm(Math.floor(a/.18)+r,4)<2?o.pal[0]:o.pal[1];};
PAT.plaid=function(a,y,o,c,r){var v=pm(Math.floor(a/.3),4),h=r%4;return(v===0||h===0)?o.pal[2]:((v+h)%2?o.pal[0]:o.pal[1]);};
PAT.zig=function(a,y,o){return y<(tri(a/(o.p||.5))*2-1)*.8?o.pal[0]:o.pal[1];};
PAT.chev=function(a,y,o){return tri(a/(o.p||.6)+Math.abs(y)*.4)<.5?o.pal[0]:o.pal[1];};
PAT.wavy=function(a,y,o){return o.pal[y<Math.sin(a*(o.f||3))*.5?0:1];};
PAT.across=function(a,y,o){return o.pal[Math.min(o.pal.length-1,Math.floor((y*.5+.5)*o.pal.length))];};
PAT.flow=function(a,y,o,c){return o.ramp[pm(Math.floor(a*(o.fs||1.2)+c.t*(o.ft||3)),24)];};
PAT.camo=function(a,y,o,c,r){return o.pal[Math.floor(hsh(Math.floor(a/.28)*7.3+r*13.7)*o.pal.length)%o.pal.length];};
PAT.barcode=function(a,y,o){return hsh(Math.floor(a/.1)*1.7)>.5?o.pal[0]:o.pal[1];};
PAT.zebra=function(a,y,o){return pm(Math.floor(a/.4+Math.sin(a*1.3)*.4+y*.3),2)?o.pal[0]:o.pal[1];};
PAT.tiger=function(a,y,o){var u=a/.6+Math.abs(y)*.5+hsh(Math.floor(a/.6))*.3;return (u-Math.floor(u))<.35?o.pal[1]:o.pal[0];};
PAT.matrix=function(a,y,o,c,r){var q=Math.floor(a/.2);return hsh(q*13.1+r*7.7+Math.floor(c.t*7+q*3.3))>.62?o.pal[1]:o.pal[0];};
PAT.brick=function(a,y,o,c,r){return hsh(Math.floor((a+r*.4)/.8)*3.1+r)>.5?o.pal[0]:o.pal[1];};
PAT.planks=function(a,y,o,c,r){return o.pal[(r+(hsh(Math.floor(a/1.4)+r*3)>.5?1:0))%o.pal.length];};
PAT.tiles=function(a,y,o,c,r){return o.pal[(Math.floor(a/.6)+r)&1];};
/* ----- overlays ----- */
OV.dots=function(g,c,o){perOv(g,c,o.p||.55,0,function(g,x,j){C(g,x,(j%2?.38:-.38),.17,o.pal[1]);});};
OV.diamonds=function(g,c,o){var W=.92,p=o.p||.9;perOv(g,c,p,0,function(g,x){P(g,[x-p/2,0,x,-W,x+p/2,0,x,W],o.pal[1],o.pal[2],.05);});};
OV.scales=function(g,c,o){perOv(g,c,.55,0,function(g,x,j){for(var r=-1;r<=1;r++){var y=r*.65+(j%2?.33:0);C(g,x,y,.38,null,o.pal[1],.06);}});};
OV.rosettes=function(g,c,o){perOv(g,c,.62,0,function(g,x,j){var y=(hsh(j*3.1)-.5)*1.3;C(g,x,y,.22,null,o.pal[1],.1);C(g,x,y,.07,o.pal[1]);});};
OV.blobs=function(g,c,o){perOv(g,c,.45,0,function(g,x,j){C(g,x,(hsh(j*5.3)-.5)*1.4,.1+.14*hsh(j*1.9),o.pal[1]);});};
OV.patches=function(g,c,o){perOv(g,c,.7,0,function(g,x,j){E(g,x,(hsh(j*4.7)-.5)*1.0,.3,.28,hsh(j)*3,o.pal[1],o.pal[2],.06);});};
OV.chain=function(g,c,o){perOv(g,c,.9,0,function(g,x,j){P(g,[x-.4,0,x,-.5,x+.4,0,x,.5],o.pal[1],o.pal[2],.05);C(g,x+.45,.7,.1,o.pal[1]);C(g,x+.45,-.7,.1,o.pal[1]);});};
OV.blotch=function(g,c,o){perOv(g,c,.6,0,function(g,x,j){E(g,x,j%2?.4:-.4,.28,.22,0,o.pal[1]);E(g,x,j%2?.4:-.4,.13,.1,0,o.pal[2]);});};
OV.bolts=function(g,c,o){perOv(g,c,1.1,0,function(g,x){P(g,[x+.2,-.9,x-.25,.05,x,.05,x-.2,.9,x+.3,-.1,x+.05,-.1],o.pal[1]);});};
OV.mosaic=function(g,c,o){perOv(g,c,.45,0,function(g,x,j){var up=j%2;P(g,up?[x-.22,.92,x+.22,.92,x,-.1]:[x-.22,-.92,x+.22,-.92,x,.1],o.pal[1+(j%(o.pal.length-1))],'rgba(0,0,0,.25)',.03);});};
OV.grout=function(g,c,o){g.fillStyle='rgba(0,0,0,.5)';g.fillRect(-.64,-.32,.66,.04);g.fillRect(-.64,.28,.66,.04);perOv(g,c,.6,0,function(g,x){g.fillRect(x-.025,-.92,.05,1.84);});};
OV.mortar=function(g,c,o){g.fillStyle='rgba(0,0,0,.45)';g.fillRect(-.64,-.32,.66,.05);g.fillRect(-.64,.28,.66,.05);perOv(g,c,.8,0,function(g,x){g.fillRect(x-.025,-.92,.05,.6);g.fillRect(x+.4-.025,-.3,.05,.6);g.fillRect(x-.025,.3,.05,.6);});};
OV.joints=function(g,c,o){g.fillStyle='rgba(0,0,0,.4)';g.fillRect(-.64,-.32,.66,.05);g.fillRect(-.64,.28,.66,.05);perOv(g,c,1.4,0,function(g,x,j){var r=pm(j,3);g.fillRect(x-.02,-.92+r*.613,.05,.613);});};
OV.dna=function(g,c,o){g.fillStyle=o.pal[0];for(var x=-.62;x<0;x+=.09){var a=c.i*c.sp-x,y=Math.sin(a*2.6+c.t*2)*.62;C(g,x,y,.1,o.pal[1]);C(g,x,-y,.1,o.pal[2]);if(Math.abs(y)<.58&&Math.floor(a/.09)%3===0){g.fillStyle='rgba(255,255,255,.35)';g.fillRect(x-.012,-y,.025,y*2);}}};
OV.eqbars=function(g,c,o){perOv(g,c,.3,0,function(g,x,j){var h=.2+.8*Math.abs(Math.sin(c.t*5+j*1.3));g.fillStyle=h>.7?o.pal[2]:o.pal[1];g.fillRect(x-.1,.92-1.84*h,.2,1.84*h);});};
OV.ecg=function(g,c,o){var p=[];for(var x=-.62;x<0;x+=.06){var a=c.i*c.sp-x,u=pm(a-c.t*2.2,2.4),y=0;if(u<.15)y=-(u/.15)*.9;else if(u<.3)y=-.9+(u-.15)/.15*1.6;else if(u<.4)y=.7-(u-.3)/.1*.7;p.push(x,y*.8);}L(g,p,o.pal[1],.09);};
OV.coil=function(g,c,o){perOv(g,c,.28,0,function(g,x){L(g,[x-.12,-.92,x+.12,.92],o.pal[1],.13);L(g,[x-.12,-.92,x+.12,.92],'rgba(255,255,255,.35)',.04);});};
OV.starry=function(g,c,o){perOv(g,c,.5,0,function(g,x,j){var y=(hsh(j*2.3)-.5)*1.5,a0=g.globalAlpha;g.globalAlpha=a0*(.5+.5*Math.sin(c.t*3+j*2));g.beginPath();starP(g,4,.14+.06*hsh(j),.04,0);g.save();g.translate(x,y);g.restore();g.fillStyle=o.pal[1];STAR(g,x,y,.15+.07*hsh(j),.05,0,o.pal[1]);g.globalAlpha=a0;});};
OV.hearts=function(g,c,o){perOv(g,c,.6,0,function(g,x,j){g.save();g.translate(x,j%2?.4:-.4);g.scale(.3,.3);shapeP(g,'heart',1);g.fillStyle=o.pal[1];g.fill();g.restore();});};
OV.denim=function(g,c,o){g.fillStyle='#f2c14e';perOv(g,c,.22,0,function(g,x){g.fillRect(x-.06,-.72,.12,.05);g.fillRect(x-.06,.67,.12,.05);});};
OV.lace=function(g,c,o){perOv(g,c,.34,0,function(g,x){C(g,x,-.92,.17,o.pal[1]);C(g,x,.92,.17,o.pal[1]);C(g,x,0,.12,null,o.pal[1],.05);});};
OV.zipper=function(g,c,o){g.fillStyle='rgba(0,0,0,.35)';g.fillRect(-.64,-.04,.66,.08);g.fillStyle=o.pal[1];perOv(g,c,.2,0,function(g,x,j){g.fillRect(x-.07,j%2?0:-.3,.14,.3);});};
OV.cross=function(g,c,o){perOv(g,c,1.0,0,function(g,x){RR(g,x,0,.2,.7,.04,o.pal[1]);RR(g,x,0,.7,.2,.04,o.pal[1]);});};
OV.ticks=function(g,c,o){g.fillStyle='#222';perOv(g,c,.1,0,function(g,x,j){g.fillRect(x-.012,-.92,.025,pm(j,10)===0?.55:(pm(j,5)===0?.38:.22));});};
OV.gift=function(g,c,o){g.fillStyle=o.pal[1];g.fillRect(-.64,-.2,.66,.4);perOv(g,c,2.2,0,function(g,x){P(g,[x,0,x-.5,.6,x-.5,-.6],o.pal[1],'rgba(0,0,0,.3)',.04);P(g,[x,0,x+.5,.6,x+.5,-.6],o.pal[1],'rgba(0,0,0,.3)',.04);C(g,x,0,.14,o.pal[2]);});};
OV.quilt=function(g,c,o){g.fillStyle='rgba(255,255,255,.6)';perOv(g,c,.4,0,function(g,x){for(var y=-.8;y<=.8;y+=.18)g.fillRect(x-.01,y,.025,.08);});for(var y=-.46;y<=.5;y+=.46)for(var x=-.62;x<0;x+=.2)g.fillRect(x,y,.1,.025);};
OV.knit=function(g,c,o){g.strokeStyle='rgba(255,255,255,.4)';g.lineWidth=.06;g.beginPath();perOv(g,c,.26,0,function(g,x,j){for(var y=-.7;y<=.8;y+=.45){g.moveTo(x-.1,y-.14);g.lineTo(x,y+.12);g.lineTo(x+.1,y-.14);}});g.stroke();};
OV.stitches=function(g,c,o){g.fillStyle=o.pal[2]||'#fff';perOv(g,c,.5,0,function(g,x){g.fillRect(x-.01,-.92,.025,1.84);});};

/* ----- the 200 designs ----- */
function B(n,c,s,p,o){return mkBead(n,c,s,p,o);}
function Tp(n,c,p,o){return mkPat(n,c,p,o);}
function Kr(n,c,p,l,o){return mkCrit(n,c,p,l,o);}
var PREM2=[
/* Jewels (20) */
 B('Ruby Hearts','Jewels','heart',['#d9143a','#ff6b87'],{mo:'shine',mc:'#ffe0e6',anim:'wave',hd:'crown'}),
 B('Sapphire Facets','Jewels','square',['#1c4fd8','#5b8cff'],{mo:'facet',mc:'#cfe0ff',rot:.785,hd:'halo'}),
 B('Emerald Cut','Jewels','oct',['#0f9d58','#53d99a'],{mo:'target',mc:'#c6ffe3',hd:'none'}),
 B('Amethyst Drops','Jewels','drop',['#8a3ffc','#c49bff'],{mo:'spark',mc:'#fff',rot:PI,hd:'tiara'}),
 B('Topaz Kites','Jewels','diamond',['#ff9d1a','#ffd27a'],{mo:'dot',mc:'#fff2cc',tilt:.4,hd:'antenna',hc:'#ff9d1a'}),
 B('Opal Orbs','Jewels','circle',['#e9f1ff','#ffd6f5','#c6f5ff','#fff1c9'],{mo:'swirl',mc:'rgba(120,100,200,.6)',grp:1,anim:'wave',hd:'bow',hc:'#ffb3e6'}),
 B('Garnet Clovers','Jewels','clover',['#8f1b2c','#d94a5c'],{mo:'dot',mc:'#ffd0d6',anim:'spin',hd:'leaves',hc:'#2fa84a'}),
 B('Jade Rings','Jewels','ring',['#2fbf8a','#0e7a58'],{lk:'rod',lc:'#0e7a58',hd:'none'}),
 B('Aqua Lenses','Jewels','lens',['#19c7d9','#8af0f7'],{mo:'dot',mc:'#06444c',hd:'none'}),
 B('Onyx Shields','Jewels','shield',['#2b2b33','#6a6a7a'],{mo:'plus',mc:'#c8c8d6',hd:'spikes',hc:'#8a8a99'}),
 B('Rose Quartz','Jewels','pent',['#ffb5c8','#ffdbe5'],{mo:'star',mc:'#fff',anim:'pulse',hd:'mohawk',hc:'#ff7aa8'}),
 B('Citrine Suns','Jewels','burst',['#ffd21a','#ffb000'],{mo:'sun',mc:'#a56a00',anim:'spin',hd:'flame'}),
 B('Moonstones','Jewels','crescent',['#cfd8ff','#9fb0ff'],{tilt:.5,anim:'bob',hd:'wizard',hc:'#4a5ad0'}),
 B('Peridot Leaves','Jewels','leaf',['#a8d82a','#6fa012'],{mo:'vein',mc:'#f1ffc0',hd:'sprout'}),
 B('Tanzanite Stars','Jewels','star8',['#4b3fe0','#9a8cff'],{mo:'dot',mc:'#fff',anim:'spin',hd:'crown'}),
 B('Obsidian Bolts','Jewels','bolt',['#262633','#4a4a66'],{mo:'dot',mc:'#9a6bff',anim:'blink',hd:'horns',hc:'#4a3a6a'}),
 B('Coral Crosses','Jewels','cross',['#ff6f61','#ffb3a8'],{mo:'dot',mc:'#fff',lk:'dash',lc:'#ff6f61',hd:'none'}),
 B('Turquoise Clouds','Jewels','cloud',['#2bd1c0','#8ff0e4'],{mo:'dots3',mc:'#fff',anim:'bob',hd:'none'}),
 B('Amber Capsules','Jewels','pill',['#e58a00','#ffc24a'],{mo:'stripe',mc:'#7a4a00',tilt:.3,hd:'visor',hc:'#7a4a00'}),
 B('Crystal Chevrons','Jewels','chevron',['#bfe6ff','#7fb4ff'],{lk:'wire',lc:'#7fb4ff',anim:'wave',hd:'halo'}),
/* Sweets (16) */
 B('Jelly Beans','Sweets','pill',['#ff4f81','#ffd23a','#4fd86b','#4fa3ff'],{grp:1,tilt:.5,mo:'shine',mc:'rgba(255,255,255,.8)',hd:'none'}),
 B('Gummy Drops','Sweets','drop',['#ff3d5a','#ff9a2e','#a6e22e','#3dc0ff'],{grp:1,rot:PI,mo:'shine',mc:'rgba(255,255,255,.8)',hd:'sprout'}),
 B('Marshmallows','Sweets','square',['#fff4f8','#ffd6e6'],{tilt:.25,mo:'smile',mc:'#d89ab0',ey:'std',hd:'none'}),
 B('Candy Corn','Sweets','tri',['#ffd23a','#ff8a1a','#ffffff'],{grp:1,hd:'cone',hc:'#ff8a1a'}),
 B('Swirl Pops','Sweets','circle',['#ff4fa0','#8a4fff'],{mo:'spiral',mc:'#fff',anim:'spin',lk:'rod',lc:'#f3ece0',hd:'bow'}),
 B('Mint Drops','Sweets','star5',['#7ff0d0','#bfffe9'],{mo:'dot',mc:'#2bb89a',hd:'none'}),
 B('Chocolate Bars','Sweets','square',['#5a3320','#7a4a2c'],{mo:'grid',mc:'rgba(0,0,0,.35)',hd:'none'}),
 B('Berry Bubbles','Sweets','circle',['#8a1fa8','#c850e8'],{mo:'dots3',mc:'#f1c8ff',anim:'pulse',hd:'leaves',hc:'#3fa04a'}),
 B('Taffy Twists','Sweets','pill',['#ff7ab0','#ffffff'],{mo:'dstripe',mc:'#ff7ab0',alt:1,hd:'bow',hc:'#ff7ab0'}),
 B('Rock Candy','Sweets','pent',['#a0e8ff','#e8fbff'],{mo:'facet',mc:'#5ab8e0',lk:'rod',lc:'#d9c28a',hd:'none'}),
 B('Ice Pops','Sweets','pill',['#2f9aff','#ff8a2f'],{grp:2,mo:'stripe',mc:'rgba(255,255,255,.55)',hd:'none'}),
 B('Caramel Cubes','Sweets','square',['#d98a2a','#f2b25a'],{tilt:.3,mo:'dot',mc:'#fff1cc',hd:'none'}),
 B('Cotton Clouds','Sweets','cloud',['#ffb3dd','#b3e5ff'],{alt:1,anim:'bob',hd:'none'}),
 B('Mint Wheels','Sweets','circle',['#ffffff','#1fa85a'],{mo:'pinwheel',alt:1,hd:'none'}),
 B('Licorice Knots','Sweets','ring',['#1c1c22','#c0142c'],{alt:1,lk:'dash',lc:'#1c1c22',hd:'none'}),
 B('Bubble Gum','Sweets','circle',['#ff6fc8','#ff9ee0'],{mo:'spark',mc:'#fff',anim:'pulse',hd:'none'}),
/* Space (16) */
 B('Comet Heads','Space','drop',['#bfe8ff','#5fa8ff'],{rot:PI,anim:'bob',mo:'dot',mc:'#fff',hd:'flame'}),
 B('Nebula Clouds','Space','cloud',['#7b3fe4','#e44fd0','#3f7be4'],{grp:1,anim:'wave',hd:'none'}),
 B('Meteor Rocks','Space','pent',['#6b5a4a','#9a8470'],{mo:'craters',mc:'#2a2018',tilt:.3,hd:'none'}),
 B('Event Horizon','Space','ring',['#12082a','#6a2fd0'],{anim:'spin',lk:'wire',lc:'#6a2fd0',hd:'halo'}),
 B('Solar Flares','Space','burst',['#ffb300','#ff6a00'],{mo:'dot',mc:'#fff4c0',anim:'spin',hd:'flame'}),
 B('Moon Phases','Space','circle',['#f1ecd0','#c8c19a'],{mo:'craters',mc:'#8a845a',hd:'none'}),
 B('Satellite Pods','Space','square',['#c9d2e0','#3a6fd8'],{mo:'plus',mc:'#1c3a80',lk:'rod',lc:'#3a6fd8',hd:'antenna',hc:'#c9d2e0'}),
 B('Rocket Fins','Space','chevron',['#e8e8ee','#e63946'],{lk:'rod',lc:'#e63946',alt:1,hd:'cone',hc:'#e63946'}),
 B('Alien Pods','Space','lens',['#6cff6c','#1f9d3a'],{mo:'dot',mc:'#06330f',anim:'pulse',hd:'antenna',hc:'#6cff6c',ey:'alien'}),
 B('Aurora Orbs','Space','circle',['#35f0a0','#35a0f0','#a035f0'],{grp:1,anim:'wave',hd:'halo'}),
 B('Galaxy Swirls','Space','circle',['#1a1040','#6a3fd0'],{mo:'spiral',mc:'#fff',anim:'spin',hd:'none'}),
 B('Stardust','Space','star4',['#cfe8ff','#9fc4ff'],{anim:'pulse',mo:'dot',mc:'#fff',hd:'none'}),
 B('Supernova','Space','burst',['#ff4a4a','#ffd23a'],{grp:1,anim:'pulse',mo:'ring',mc:'#fff',hd:'spikes',hc:'#ffd23a'}),
 B('Pulsar Beacons','Space','cross',['#6fe3ff','#2b8cff'],{mo:'pulse',mc:'#fff',anim:'spin',hd:'none'}),
 B('Dark Matter','Space','hex',['#0e0e1a','#2b2b50'],{mo:'dots6',mc:'#7a7aff',anim:'blink',hd:'none'}),
 B('Lunar Rovers','Space','oct',['#cfd2d8','#8a8f9a'],{mo:'hole',lk:'rod',lc:'#555',hd:'visor',hc:'#2a3a5a'}),
/* Sea (16) */
 B('Scallop Shells','Sea','star8',['#ffd9c7','#ff9a8a'],{mo:'facet',mc:'#c06a5a',hd:'none'}),
 B('Jellyfish Bells','Sea','circle',['#ff8ad8','#c9a3ff'],{mo:'dots6',mc:'#fff',anim:'bob',hd:'none'}),
 B('Starfish','Sea','star5',['#ff7a3a','#ffb27a'],{mo:'dots3',mc:'#fff1d6',tilt:.5,hd:'none'}),
 B('Sea Urchins','Sea','burst',['#3a1f5e','#8a5ad0'],{mo:'dot',mc:'#b78cff',hd:'spikes',hc:'#8a5ad0'}),
 B('Bubble Strand','Sea','circle',['#aee8ff','#e6f9ff'],{mo:'shine',mc:'#fff',anim:'bob',lk:'wire',lc:'#aee8ff',hd:'none'}),
 B('Coral Branches','Sea','cross',['#ff6b81','#ffa3b1'],{tilt:.35,lk:'spine',lc:'#ff6b81',hd:'none'}),
 B('Kelp Blades','Sea','leaf',['#2f8f4a','#1f6a35'],{mo:'vein',mc:'#9fe0a8',anim:'bob',hd:'none'}),
 B('Pufferfish','Sea','circle',['#e8d27a','#b8a24a'],{mo:'dots6',mc:'#7a6a20',anim:'pulse',hd:'spikes',hc:'#b8a24a'}),
 B('Angelfish','Sea','diamond',['#ffd23a','#1f6fd8'],{mo:'stripe',mc:'#1f6fd8',grp:1,hd:'none'}),
 B('Anchor Chain','Sea','ring',['#6a7a8a','#3a4a5a'],{lk:'chain',lc:'#8a9aaa',hd:'none'}),
 B('Water Drops','Sea','drop',['#3fa9ff','#8fd3ff'],{rot:PI,anim:'bob',mo:'shine',mc:'#fff',hd:'none'}),
 B('Barnacles','Sea','circle',['#b8b0a0','#8a8274'],{mo:'dots6',mc:'#5a5446',hd:'none'}),
 B('Whale Spouts','Sea','cloud',['#5fb4e8','#ffffff'],{alt:1,anim:'bob',hd:'none'}),
 B('Wave Crests','Sea','crescent',['#2f80ed','#a8d8ff'],{anim:'bob',mo:'wave',mc:'#fff',hd:'none'}),
 B('Turtle Shells','Sea','hex',['#4a8a3a','#8ab84a'],{mo:'facet',mc:'#2a4a1a',hd:'none'}),
 B('Manta Wings','Sea','chevron',['#1f3a5e','#4a7aae'],{anim:'bob',mo:'dot',mc:'#9ad0ff',hd:'none'}),
/* Mythic (16) */
 B('Dragon Scales','Mythic','shield',['#c42a2a','#ff7a3a'],{mo:'scale',mc:'rgba(255,255,255,.45)',hd:'horns',hc:'#f2e6c9'}),
 B('Phoenix Feathers','Mythic','leaf',['#ff6a00','#ffd23a','#ff2a2a'],{grp:1,anim:'wave',mo:'vein',mc:'#fff2b0',hd:'flame'}),
 B('Unicorn Dust','Mythic','star4',['#ffb3e6','#b3d9ff','#e6c3ff'],{grp:1,anim:'pulse',hd:'cone',hc:'#fff0a8'}),
 B('Frost Runes','Mythic','diamond',['#9fd8ff','#e8f6ff'],{mo:'snow',mc:'#3a8ad0',rot:PI/2,hd:'spikes',hc:'#bfe8ff'}),
 B('Shadow Wisps','Mythic','drop',['#2a1a4a','#6a3fb0'],{rot:PI,anim:'bob',mo:'dot',mc:'#d0a0ff',hd:'flame',ey:'glow',ec:'#d0a0ff'}),
 B('Golden Scarabs','Mythic','circle',['#1f8a6a','#e8c84a'],{mo:'ring',mc:'#e8c84a',alt:1,hd:'antenna',hc:'#e8c84a'}),
 B('Rune Stones','Mythic','oct',['#6a6a7a','#9a9aaa'],{mo:'bolt',mc:'#7ad0ff',anim:'blink',hd:'none'}),
 B('Mermaid Scales','Mythic','circle',['#19c6b7','#7be8dc','#a58cff'],{grp:1,mo:'scale',mc:'rgba(255,255,255,.5)',anim:'wave',hd:'tiara'}),
 B('Thunder Bolts','Mythic','bolt',['#ffe14a','#6a8cff'],{alt:1,anim:'blink',hd:'none'}),
 B('Witch Cauldrons','Mythic','circle',['#2a2a30','#4fdc4f'],{mo:'dots6',mc:'#4fdc4f',anim:'pulse',hd:'wizard',hc:'#4a2a7a'}),
 B('Fairy Blossoms','Mythic','clover',['#ffb3d9','#fff1a8'],{mo:'dot',mc:'#ffd23a',anim:'spin',hd:'sprout',hc:'#7ad86a'}),
 B('Goblin Eyes','Mythic','pent',['#5ca02a','#3a6a14'],{mo:'eye',mc:'#c0142c',hd:'ears',hc:'#ffb3a0'}),
 B('Ghost Wisps','Mythic','cloud',['#e8f0ff','#b8c8ff'],{anim:'bob',hd:'none',ey:'ghost'}),
 B('Vampire Hearts','Mythic','heart',['#5a0a1a','#a01232'],{mo:'shine',mc:'#ff8aa0',hd:'horns',hc:'#2a0a12'}),
 B('Gargoyle Stones','Mythic','shield',['#5a5f6a','#8a909c'],{mo:'craters',mc:'#2a2d33',hd:'horns',hc:'#3a3e46'}),
 B('Elven Crescents','Mythic','crescent',['#8cf0c0','#2fbf8a'],{tilt:.6,anim:'bob',hd:'tiara'}),
/* Games & Toys (16) */
 B('Soccer Balls','Games','circle',['#ffffff','#e8e8ee'],{mo:'pent',mc:'#1a1a1a',hd:'none'}),
 B('Basketballs','Games','circle',['#e8731f','#c85a10'],{mo:'ribs',mc:'#3a1a08',hd:'none'}),
 B('Tennis Balls','Games','circle',['#d5f03a','#a8c41a'],{mo:'swoosh',mc:'#fff',hd:'none'}),
 B('Baseballs','Games','circle',['#ffffff','#f0f0f0'],{mo:'stitch',mc:'#d62828',hd:'cap'}),
 B('Beach Balls','Games','circle',['#ff4a4a','#ffd23a','#4a9aff','#ffffff'],{grp:1,anim:'spin',hd:'none'}),
 B('Bowling Balls','Games','circle',['#2a4ad8','#14247a'],{mo:'hole',hd:'none'}),
 B('Pool Balls','Games','circle',['#ffd23a','#2a4ad8','#e63946','#6a2fa8','#ff8a1a','#1f9d55'],{grp:1,mo:'pip',mc:'#fff',hd:'none'}),
 B('Yo-Yos','Games','ring',['#ff3d6a','#3d9aff'],{alt:1,anim:'spin',lk:'wire',lc:'#eee',hd:'none'}),
 B('Spinning Tops','Games','diamond',['#ffd23a','#e63946'],{alt:1,anim:'spin',mo:'dot',mc:'#fff',hd:'none'}),
 B('Jacks','Games','star8',['#c0c8d8','#8a94a8'],{anim:'spin',mo:'dot',mc:'#fff',hd:'none'}),
 B('Card Suits','Games',['heart','spade','diamond','club'],['#e63946','#1a1a22','#e63946','#1a1a22'],{grp:1,mo:'shine',mc:'rgba(255,255,255,.5)',hd:'tophat',hc:'#e63946'}),
 B('Checker Pieces','Games','circle',['#c0392b','#2a2a30'],{alt:1,mo:'ring',mc:'rgba(255,255,255,.5)',hd:'crown'}),
 B('Chess Squares','Games','square',['#f0e0c0','#6a4a2a'],{alt:1,hd:'none'}),
 B('Puzzle Pieces','Games','clover',['#ff8a1a','#2fa84a','#3a7aff','#ffd23a'],{grp:1,hd:'none'}),
 B('Paper Planes','Games','tri',['#ffffff','#bfd8ff'],{alt:1,mo:'hstripe',mc:'#9ab8e8',hd:'none'}),
 B('Balloons','Games','drop',['#ff4f6f','#4fc0ff','#ffd23a','#6fe86f'],{grp:1,rot:PI,anim:'bob',mo:'shine',mc:'#fff',lk:'wire',lc:'#cfcfcf',hd:'none'}),
/* Elements (16) */
 B('Raindrops','Elements','drop',['#4fa8ff','#a6d4ff'],{rot:PI/2,mo:'shine',mc:'#fff',anim:'bob',hd:'none'}),
 B('Snowflakes','Elements','circle',['#e6f4ff','#bfe0ff'],{mo:'snow',mc:'#3a8ad0',anim:'spin',hd:'none'}),
 B('Storm Clouds','Elements','cloud',['#4a5368','#2a3040'],{mo:'bolt',mc:'#ffe14a',anim:'blink',hd:'none'}),
 B('Fire Embers','Elements','drop',['#ff5a1a','#ffb52e'],{rot:PI,mo:'flame',mc:'#fff2b0',anim:'pulse',hd:'flame'}),
 B('Water Ripples','Elements','ring',['#2f9aff','#8fd0ff'],{anim:'pulse',alt:1,hd:'none'}),
 B('Sand Dunes','Elements','crescent',['#e6c27a','#c9a05a'],{tilt:.4,hd:'none'}),
 B('Rainbow Arcs','Elements','crescent',['#ff4d4d','#ff9f40','#ffe14a','#4dff6a','#4db8ff','#9b5cff'],{grp:1,rot:PI/2,hd:'none'}),
 B('Sunbeams','Elements','burst',['#fff2a8','#ffd23a'],{mo:'sun',mc:'#e89a00',anim:'spin',hd:'none'}),
 B('Wind Swirls','Elements','circle',['#d6f0ff','#9fd0f0'],{mo:'spiral',mc:'#fff',anim:'spin',hd:'none'}),
 B('Smoke Puffs','Elements','cloud',['#9aa0aa','#6a707a'],{alt:1,anim:'bob',hd:'none'}),
 B('Earth Clods','Elements','pent',['#7a5238','#a07650'],{mo:'dots3',mc:'#3a2616',tilt:.5,hd:'none'}),
 B('Moss Stones','Elements','oct',['#6a7a6a','#4a8a4a'],{mo:'craters',mc:'#2a4a2a',hd:'sprout',hc:'#4fc04a'}),
 B('Frozen Glass','Elements','hex',['#cfeaff','#8fcaf0'],{mo:'facet',mc:'#fff',anim:'wave',hd:'none'}),
 B('Magnet Pairs','Elements','chevron',['#e63946','#d8d8e2'],{alt:1,hd:'none'}),
 B('Prism Beams','Elements','tri',['#ff6a6a','#ffe66a','#6aff8a','#6ab8ff','#b06aff'],{grp:1,anim:'wave',hd:'none'}),
 B('Lightning Orbs','Elements','circle',['#3a4aa8','#6a8cff'],{mo:'bolt',mc:'#ffe14a',anim:'blink',hd:'none'}),
/* Neon (10) */
 B('Neon Rings','Neon','ring',['#ff2a9a','#2aeaff'],{alt:1,anim:'pulse',hd:'none',ey:'glow',ec:'#2aeaff'}),
 B('Pixel Blocks','Neon','square',['#2aff6a','#0f7a33'],{mo:'pixel',mc:'#b6ffcf',hd:'none',ey:'robot'}),
 B('Laser Chevrons','Neon','chevron',['#ff2a2a','#ff8a8a'],{anim:'wave',lk:'wire',lc:'#ff2a2a',hd:'visor',hc:'#2a0000',ey:'glow',ec:'#ff2a2a'}),
 B('Synth Suns','Neon','circle',['#ff2a8a','#ffb52e'],{mo:'hstripe',mc:'#2a0a3a',hd:'none'}),
 B('Hologram Hex','Neon','hex',['#2affd0','#2a9aff'],{mo:'facet',mc:'#fff',anim:'wave',hd:'none',ey:'robot'}),
 B('Vapor Cubes','Neon','square',['#ff9ad8','#9ae8ff'],{alt:1,rot:.785,mo:'grid',mc:'rgba(255,255,255,.7)',hd:'none'}),
 B('Glitch Squares','Neon','square',['#ff2a6a','#2affe0','#ffe62a'],{grp:1,anim:'blink',mo:'checker',mc:'#111',hd:'none'}),
 B('Plasma Orbs','Neon','circle',['#b02aff','#2ab0ff'],{alt:1,anim:'pulse',mo:'swirl',mc:'#fff',hd:'none',ey:'glow',ec:'#fff'}),
 B('LED Dots','Neon','circle',['#ffffff','#2a2a30'],{alt:1,anim:'blink',mo:'dot',mc:'#ff2a2a',hd:'none',ey:'robot'}),
 B('Cyber Links','Neon','pill',['#2a2f45','#2affd0'],{alt:1,lk:'wire',lc:'#2affd0',mo:'hstripe',mc:'#2affd0',hd:'antenna',hc:'#2affd0',ey:'robot'}),
/* Textiles (20) */
 Tp('Barber Pole','Textiles',['#e63946','#ffffff','#2a6fd6'],{pat:'diag',rows:5,p:.34,sl:1.2,hd:'none'}),
 Tp('Tartan Plaid','Textiles',['#1f4a2a','#2a2f6a','#c8b060'],{pat:'plaid',rows:6,hd:'tophat',hc:'#c8b060'}),
 Tp('Argyle Socks','Textiles',['#2a3a6a','#c8d8ff','#e8c84a'],{pat:'solid',ov:'diamonds',hd:'none'}),
 Tp('Houndstooth','Textiles',['#f2f2f2','#2a2a30'],{pat:'hound',rows:4,hd:'tophat',hc:'#d62828'}),
 Tp('Zigzag Knit','Textiles',['#ff7a3a','#fff1d6'],{pat:'zig',rows:7,p:.45,hd:'none'}),
 Tp('Chevron Sash','Textiles',['#1f9d8a','#f2e6c9'],{pat:'chev',rows:7,hd:'none'}),
 Tp('Polka Dots','Textiles',['#d6262f','#ffffff'],{pat:'solid',ov:'dots',hd:'bow',hc:'#d6262f'}),
 Tp('Rope Twist','Textiles',['#c9a46a','#8a6a38'],{pat:'diag',rows:5,p:.3,sl:1.6,hd:'none'}),
 Tp('Braided Cord','Textiles',['#7a2a8a','#d89ae8'],{pat:'chev',rows:7,p:.4,hd:'none'}),
 Tp('Knitted Sweater','Textiles',['#c0392b','#e8a090'],{pat:'solid',ov:'knit',hd:'none'}),
 Tp('Zipper Seam','Textiles',['#2a2a30','#c8c8d6'],{pat:'solid',ov:'zipper',hd:'none',ey:'robot'}),
 Tp('Bandage Wrap','Textiles',['#f4e6d0','#d6262f'],{pat:'solid',ov:'cross',hd:'none'}),
 Tp('Caution Tape','Textiles',['#ffd23a','#1a1a22'],{pat:'diag',rows:5,p:.32,sl:1.0,hd:'none'}),
 Tp('Tape Measure','Textiles',['#ffd23a','#222222'],{pat:'solid',ov:'ticks',hd:'none'}),
 Tp('Gift Ribbon','Textiles',['#2a8a4a','#e63946','#ffd23a'],{pat:'solid',ov:'gift',hd:'bow',hc:'#e63946'}),
 Tp('Denim Stitch','Textiles',['#2a4a8a','#3a5aa0'],{pat:'solid',ov:'denim',hd:'none'}),
 Tp('Lace Doily','Textiles',['#f4eef2','#c8b8c4'],{pat:'solid',ov:'lace',hd:'none'}),
 Tp('Quilt Squares','Textiles',['#e8a0c0','#a0d8e8'],{pat:'checker',rows:4,p:.42,ov:'quilt',hd:'none'}),
 Tp('Batik Waves','Textiles',['#1f3a6a','#e8c870'],{pat:'wavy',rows:7,f:4,hd:'none'}),
 Tp('Rainbow Sash','Textiles',['#ff4d4d','#ff9f40','#ffe14a','#4dff6a','#4db8ff','#9b5cff'],{pat:'across',rows:6,hd:'none'}),
/* Prints (20) */
 Tp('Leopard Print','Prints',['#e2b04a','#3a2410'],{pat:'solid',ov:'rosettes',hd:'ears',hc:'#3a2410'}),
 Tp('Tiger Stripes','Prints',['#f08a1a','#1a1208'],{pat:'tiger',rows:5,hd:'ears',hc:'#fff1d6'}),
 Tp('Zebra Hide','Prints',['#f6f6f6','#1a1a1a'],{pat:'zebra',rows:4,hd:'mohawk',hc:'#1a1a1a'}),
 Tp('Giraffe Patches','Prints',['#f0c870','#8a4a1a','#e8b050'],{pat:'solid',ov:'patches',hd:'antenna',hc:'#8a4a1a'}),
 Tp('Diamondback','Prints',['#c8a060','#5a3a1a','#f0d890'],{pat:'solid',ov:'chain',hd:'none',ey:'slit'}),
 Tp('Python Blotch','Prints',['#6a8a3a','#3a2a14','#e8d890'],{pat:'solid',ov:'blotch',hd:'none',ey:'slit'}),
 Tp('Jungle Camo','Prints',['#4a6a2a','#2a3a18','#8a9a5a','#1a2210'],{pat:'camo',rows:4,hd:'none'}),
 Tp('Dalmatian','Prints',['#f8f8f8','#1a1a1a'],{pat:'solid',ov:'blobs',hd:'ears',hc:'#1a1a1a'}),
 Tp('Brick Wall','Prints',['#b0452a','#c8603a'],{pat:'brick',rows:3,ov:'mortar',hd:'none'}),
 Tp('Wood Planks','Prints',['#a8723a','#8a5a28','#c08a4a'],{pat:'planks',rows:3,ov:'joints',hd:'none'}),
 Tp('Floor Tiles','Prints',['#e8e2d4','#3a6a8a'],{pat:'tiles',rows:3,ov:'grout',hd:'none'}),
 Tp('Lightning Strike','Prints',['#1a1a3a','#ffe14a'],{pat:'solid',ov:'bolts',hd:'none',ey:'glow',ec:'#ffe14a'}),
 Tp('Triangle Mosaic','Prints',['#2a2f6a','#e8566a','#ffb52e','#2ab8a0'],{pat:'solid',ov:'mosaic',hd:'none'}),
 Tp('Scale Armor','Prints',['#3a4a5a','#8aa0b8'],{pat:'solid',ov:'scales',hd:'spikes',hc:'#8aa0b8'}),
 Tp('Aurora Ribbon','Prints',['#35f0a0','#35a0f0','#a035f0'],{pat:'flow',rows:1,fs:1.1,ft:2.5,hd:'halo'}),
 Tp('Sunset Gradient','Prints',['#ff4a2a','#ff9a2e','#ffd24a','#ff4a8a','#6a3aa0'],{pat:'flow',rows:1,fs:.7,ft:1.5,hd:'none'}),
 Tp('DNA Helix','Prints',['#10182a','#ff4a8a','#4ae8ff'],{pat:'solid',ov:'dna',hd:'none',ey:'robot'}),
 Tp('Matrix Rain','Prints',['#02100a','#3aff7a'],{pat:'matrix',rows:6,hd:'none',ey:'robot'}),
 Tp('Equalizer','Prints',['#12121c','#3aff7a','#ff4a4a'],{pat:'solid',ov:'eqbars',hd:'none',ey:'robot'}),
 Tp('Pulse Line','Prints',['#10141c','#ff3a5a'],{pat:'solid',ov:'ecg',hd:'none',ey:'glow',ec:'#ff3a5a'}),
/* Winged (15) */
 Kr('Dragonfly','Winged',['#2ab8a0','#8af0e0'],'rotor',{pat:'stripes',lp:['#bfefff','#2ab8a0'],hd:'antenna',hc:'#2ab8a0'}),
 Kr('Monarch Butterfly','Winged',['#ff8a1a','#1a1208'],'wings',{pat:'solid',lp:['#ff8a1a','#1a1208'],hd:'antenna',hc:'#1a1208'}),
 Kr('Bat Swarm','Winged',['#3a2a4a','#6a4a8a'],'bat',{pat:'solid',lp:['#2a1a3a','#6a4a8a'],hd:'ears',hc:'#d0a0ff'}),
 Kr('Angel Ribbon','Winged',['#fafafa','#ffe9a8'],'feather',{pat:'solid',lp:['#ffffff','#e8f0ff'],hd:'halo'}),
 Kr('Honeybee','Winged',['#ffd23a','#1a1208'],'fairy',{pat:'stripes',p:.34,lp:['#d8f4ff','#8ac8e8'],hd:'antenna',hc:'#1a1208'}),
 Kr('Hummingbird','Winged',['#2fbf6a','#c8186a'],'fairy',{pat:'wavy',rows:5,lp:['#bfffd8','#2fbf6a'],hd:'beak',hc:'#3a3a3a'}),
 Kr('Luna Moth','Winged',['#c8f0c0','#7ab888'],'wings',{pat:'solid',lp:['#d8f8d0','#9ad8a8'],hd:'antenna',hc:'#7ab888'}),
 Kr('Garden Fairy','Winged',['#ff8ad0','#fff1a8'],'fairy',{pat:'stripes',lp:['#ffd8f4','#ff8ad0'],hd:'tiara'}),
 Kr('Golden Eagle','Winged',['#8a5a2a','#e8c880'],'feather',{pat:'bands',p:.5,lp:['#6a4220','#c8a060','#8a5a2a'],hd:'beak',hc:'#ffb02a'}),
 Kr('Parrot Wings','Winged',['#e63946','#2a6fd6','#ffd23a'],'feather',{pat:'bands',p:.4,lp:['#e63946','#ffd23a','#2a6fd6'],hd:'beak',hc:'#3a3a3a'}),
 Kr('Pegasus','Winged',['#f6f6fa','#c8d0e8'],'wings',{pat:'solid',lp:['#ffffff','#b8c8f0'],hd:'mane',hc:'#9ab0f0'}),
 Kr('Imp Wings','Winged',['#c42a2a','#5a0a0a'],'bat',{pat:'solid',lp:['#9a1a1a','#3a0808'],hd:'horns',hc:'#2a0a0a'}),
 Kr('Peacock Plume','Winged',['#1a6a9a','#2ac8a0'],'feather',{pat:'wavy',rows:5,lp:['#1a9a8a','#2a6ad0','#2ac860'],hd:'comb',hc:'#2a6ad0'}),
 Kr('Owl Feathers','Winged',['#8a6a4a','#d8c8a8'],'feather',{pat:'chev',rows:6,lp:['#6a4a2a','#a88a68'],hd:'ears',hc:'#d8c8a8',ey:'cat'}),
 Kr('Raven','Winged',['#1c1c26','#4a4a66'],'feather',{pat:'solid',lp:['#14141c','#3a3a52'],hd:'beak',hc:'#6a6a80',ey:'glow',ec:'#c8a0ff'}),
 Kr('Flamingo','Winged',['#ff8fb0','#ffd0de'],'feather',{pat:'stripes',p:.5,lp:['#ff6f9a','#ffb3c8'],hd:'beak',hc:'#2a2a30'}),
 Kr('Helicopter','Winged',['#4a6a3a','#2a3a22'],'rotor',{pat:'solid',lp:['#c8c8d0','#e63946'],hd:'visor',hc:'#1b2230'}),
/* Creatures (15) */
 Kr('Arachnid','Creatures',['#1a1a22','#c0142c'],'legs',{pat:'solid',lp:['#2a2a33','#c0142c'],hd:'none',ey:'socket'}),
 Kr('Shark Fins','Creatures',['#6a7a8a','#e8eef2'],'fins',{pat:'across',rows:4,lp:['#4a5a6a','#6a7a8a'],hd:'spikes',hc:'#e8eef2'}),
 Kr('Octopus','Creatures',['#c0428a','#ff9ad0'],'tentacle',{pat:'solid',lp:['#c0428a','#ff9ad0'],hd:'none'}),
 Kr('Lionfish','Creatures',['#c8503a','#f6e6d0'],'spikes',{pat:'stripes',p:.3,lp:['#f6e6d0','#c8503a'],hd:'spikes',hc:'#f6e6d0'}),
 Kr('Hedgehog','Creatures',['#8a6a4a','#d8b890'],'thorns',{pat:'solid',lp:['#5a4028','#2a1a10'],hd:'ears',hc:'#d8b890'}),
 Kr('Galley Ship','Creatures',['#8a5a2a','#d6a766'],'oars',{pat:'planks',rows:3,lp:['#5a3a1a','#d6a766'],hd:'viking',ov:'joints'}),
 Kr('Rowing Eight','Creatures',['#f2f2f2','#2a5ad8'],'oars',{pat:'stripes',p:.6,lp:['#2a5ad8','#f2f2f2'],hd:'none'}),
 Kr('Ice Spirit','Creatures',['#bfe8ff','#6fb7e8'],'icicles',{pat:'solid',lp:['#e8f8ff','#6fb7e8'],hd:'spikes',hc:'#e8f8ff',ey:'ghost'}),
 Kr('Treant','Creatures',['#6a4a2a','#4a8a3a'],'branches',{pat:'planks',rows:3,lp:['#5a3a1a','#4fc04a'],hd:'leaves',hc:'#4fc04a'}),
 Kr('Ladybird Beetle','Creatures',['#1a1a22','#e8262d'],'flaps',{pat:'solid',lp:['#e8262d','#1a1a22'],hd:'antenna',hc:'#1a1a22'}),
 Kr('Wildflower','Creatures',['#3a9a3a','#2a7a2a'],'petals',{pat:'solid',lp:['#ff7aa8','#ffe14a','#b78cff','#ffffff'],hd:'sprout',hc:'#ff7aa8'}),
 Kr('Fire Drake','Creatures',['#a82a1a','#ffb52e'],'spikes',{pat:'across',rows:4,lp:['#ffb52e','#a82a1a'],hd:'horns',hc:'#f2e6c9'}),
 Kr('Streamer Kite','Creatures',['#ffd23a','#2a8ae8'],'ribbons',{pat:'diag',rows:4,p:.35,lp:['#ff4a6a','#2ae8a0','#ffd23a'],hd:'none'}),
 Kr('Thistle','Creatures',['#7a9a5a','#b868c8'],'thorns',{pat:'solid',lp:['#4a7a3a','#7a9a5a'],hd:'mohawk',hc:'#b868c8'}),
 Kr('Crab','Creatures',['#e8502a','#ffb090'],'legs',{pat:'bands',p:.45,lp:['#c83a1a','#ffb090'],hd:'antenna',hc:'#c83a1a'}),
 Kr('Armadillo','Creatures',['#8a8a98','#c8c8d4'],'thorns',{pat:'bands',p:.3,lp:['#6a6a78','#b0b0c0'],hd:'ears',hc:'#b0b0c0'}),
 Kr('Sea Dragon','Creatures',['#1a8a8a','#e8c84a'],'fins',{pat:'across',rows:4,lp:['#e8c84a','#1a8a8a'],hd:'horns',hc:'#e8c84a'})
];
M.pinwheel=function(g,m){for(var k=0;k<3;k++){g.save();g.rotate(k*TAU/3);g.beginPath();g.moveTo(0,0);g.arc(0,0,.8,0,.9);g.closePath();g.fillStyle=m;g.globalAlpha*=1;g.fill();g.restore();}};
ACC.cap=function(g,o){g.beginPath();g.arc(-.2,0,.85,0,TAU);g.fillStyle=o.hc||'#2a4ad8';g.fill();RR(g,.75,0,.5,1.2,.2,o.hc||'#2a4ad8');};
PREM_DEFS=PREM_DEFS.concat(PREM2);

/* ---------- realistic snakes: pre-rendered scale textures and detailed heads ---------- */
var SK_TS=32,SK_L=12,SK_H=64,SK_M=64,HSZ=40,SK_SCALE=3;
function skRnd(seed){var s=(seed>>>0)||1;return function(){s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
function skSeed(n){var h=7;for(var i=0;i<n.length;i++)h=(h*31+n.charCodeAt(i))>>>0;return h;}
function skEll(t,x,y,rx,ry,f,s,lw){t.beginPath();t.ellipse(x,y,Math.max(.1,rx),Math.max(.1,ry),0,0,TAU);if(f){t.fillStyle=f;t.fill();}if(s){t.lineWidth=lw||2;t.strokeStyle=s;t.stroke();}}
function skPoly(t,p,f,s,lw){t.beginPath();t.moveTo(p[0],p[1]);for(var i=2;i<p.length;i+=2)t.lineTo(p[i],p[i+1]);t.closePath();if(f){t.fillStyle=f;t.fill();}if(s){t.lineWidth=lw||2;t.lineJoin='round';t.strokeStyle=s;t.stroke();}}
var PTN={};
PTN.solid=function(){};
PTN.saddle=function(t,o,Lp,H,pp,R){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,pp*.3,H*.34,c[1],c[2]||mix(c[1],'k',.5),2.5);skEll(t,x+pp/2,H*.1,pp*.1,H*.1,c[1]);skEll(t,x+pp/2,H*.9,pp*.1,H*.1,c[1]);}};
PTN.blotch=function(t,o,Lp,H,pp,R){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,pp*.34+2,H*.36+2,c[2]||'#222');skEll(t,x,H/2,pp*.31,H*.33,c[1]);skEll(t,x+pp/2,H*.1,4,4,c[2]||'#222');skEll(t,x+pp/2,H*.9,4,4,c[2]||'#222');}};
PTN.diamond=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skPoly(t,[x-pp*.48,H/2,x,H*.06,x+pp*.48,H/2,x,H*.94],c[1],c[2],3);skPoly(t,[x-pp*.24,H/2,x,H*.3,x+pp*.24,H/2,x,H*.7],c[3]||mix(c[1],'k',.3));}};
PTN.bands=function(t,o,Lp,H,pp){var c=o.c,sq=o.sq||[[.2,.5,1]],m=Lp/pp,k,j;for(k=-1;k<m+1;k++)for(j=0;j<sq.length;j++){t.fillStyle=c[sq[j][2]];t.fillRect(k*pp+sq[j][0]*pp,0,sq[j][1]*pp,H);}};
PTN.coral=function(t,o,Lp,H,pp,R){o.sq=o.sq||[[.38,.12,1],[.5,.14,2],[.64,.12,1]];PTN.bands(t,o,Lp,H,pp,R);};
PTN.stripes=function(t,o,Lp,H){var c=o.c,ys=o.ys||[[.5,.18,1]],j;for(j=0;j<ys.length;j++){t.fillStyle=c[ys[j][2]];t.fillRect(0,H*ys[j][0]-H*ys[j][1]/2,Lp+SK_M,H*ys[j][1]);}};
PTN.reticulated=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,r,k,x,y;for(r=0;r<3;r++){y=H*(.2+.3*r);for(k=-1;k<m+1;k++){x=(k+.5)*pp+((r&1)?pp/2:0);skPoly(t,[x-pp*.42,y,x,y-H*.2,x+pp*.42,y,x,y+H*.2],c[1],c[2],2.5);skEll(t,x,y,3,3,c[3]||c[0]);}}};
PTN.rosette=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,pp*.34,H*.34,c[2]);skEll(t,x,H/2,pp*.27,H*.27,c[1]);skEll(t,x,H/2,pp*.15,H*.15,mix(c[0],'k',.1));skEll(t,x+pp/2,H*.1,pp*.12,H*.1,c[2]);skEll(t,x+pp/2,H*.9,pp*.12,H*.1,c[2]);}};
PTN.zigzag=function(t,o,Lp,H,pp){var c=o.c,x,n,pts=[];for(x=-pp,n=0;x<Lp+pp*2;x+=pp/2,n++)pts.push(x,H/2+((n&1)?-1:1)*H*.2);for(var pass=0;pass<2;pass++){t.beginPath();t.moveTo(pts[0],pts[1]);for(var i=2;i<pts.length;i+=2)t.lineTo(pts[i],pts[i+1]);t.lineJoin='round';t.lineWidth=pass?H*.12:H*.22;t.strokeStyle=pass?c[1]:(c[2]||'#111');t.stroke();}};
PTN.chevron=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skPoly(t,[x-pp*.42,H/2,x,H*.1,x+pp*.42,H/2,x,H*.9],c[1],c[2],2);skPoly(t,[x-pp*.2,H/2,x,H*.3,x+pp*.2,H/2,x,H*.7],c[3]||c[0]);skPoly(t,[x+pp*.5-7,0,x+pp*.5+7,0,x+pp*.5,H*.22],c[2]);skPoly(t,[x+pp*.5-7,H,x+pp*.5+7,H,x+pp*.5,H*.78],c[2]);}};
PTN.cross=function(t,o,Lp,H,pp,R){var c=o.c,m=Lp/pp,k,x,j;for(k=0;k<m;k++){x=k*pp+pp*.3;j=(R()-.5)*5;skPoly(t,[x,0,x+pp*.36,0,x+pp*.42+j,H,x+pp*.04+j,H],c[1],c[2],2);skPoly(t,[x+pp*.12,H*.2,x+pp*.24,H*.2,x+pp*.26,H*.8,x+pp*.1,H*.8],c[3]||mix(c[1],'k',.3));}};
PTN.hourglass=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skPoly(t,[x-pp*.36,0,x+pp*.36,0,x+pp*.1,H*.5,x+pp*.36,H,x-pp*.36,H,x-pp*.1,H*.5],c[1],c[2],2);}};
PTN.speckle=function(t,o,Lp,H,pp,R){var c=o.c,n=Lp*H/38,i;for(i=0;i<n;i++){t.globalAlpha=.5+R()*.5;skEll(t,R()*Lp,R()*H,.8+R()*1.6,.8+R()*1.6,R()<.8?c[1]:(c[2]||c[1]));}t.globalAlpha=1;};
PTN.patch=function(t,o,Lp,H,pp,R){var c=o.c,i,x,y,rx,ry;for(i=0;i<7;i++){x=R()*Lp;y=R()*H;rx=30+R()*45;ry=14+R()*18;skEll(t,x,y,rx,ry,c[1]);skEll(t,x-Lp,y,rx,ry,c[1]);skEll(t,x+Lp,y,rx,ry,c[1]);}};
PTN.ladder=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k;t.fillStyle=c[1];t.fillRect(0,H*.16,Lp+SK_M,H*.1);t.fillRect(0,H*.74,Lp+SK_M,H*.1);for(k=-1;k<m+1;k++)t.fillRect(k*pp+pp*.35,H*.16,pp*.16,H*.68);};
PTN.dotsw=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,H*.09,H*.09,c[1]);t.globalAlpha=.8;skEll(t,x+pp/2,H*.2,H*.05,H*.05,c[1]);skEll(t,x+pp/2,H*.8,H*.05,H*.05,c[1]);t.globalAlpha=1;}};
PTN.spots=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H*.32,H*.11,H*.11,c[1],c[2],2);skEll(t,x+pp/2,H*.68,H*.11,H*.11,c[1],c[2],2);}};
PTN.mosaic=function(){};
PTN.wave=function(t,o,Lp,H,pp){var c=o.c,r,x,y0;for(r=0;r<3;r++){y0=H*(.25+r*.25);t.beginPath();for(x=0;x<=Lp+SK_M;x+=3)t.lineTo(x,y0+Math.sin(x/pp*TAU)*H*.08);t.lineWidth=H*.1;t.strokeStyle=c[1+(r&1)];t.stroke();}};
PTN.checker=function(t,o,Lp,H){var c=o.c,s=Lp/Math.round(Lp/(H/4)),ix,iy;for(ix=0;ix<Lp/s+3;ix++)for(iy=0;iy<4;iy++){t.fillStyle=((ix+iy)&1)?c[1]:c[0];t.fillRect(ix*s,iy*s,s+.5,s+.5);}};
PTN.polka=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,r;for(k=-1;k<m+1;k++)for(r=0;r<2;r++)skEll(t,(k+.5)*pp+r*pp/2,H*(.28+.44*r),H*.12,H*.12,c[1]);};
PTN.candy=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=-3;k<m+1;k++){x=k*pp;skPoly(t,[x,0,x+pp*.5,0,x+pp*.5+H*.6,H,x+H*.6,H],c[1]);}};
PTN.hearts=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;t.save();t.translate(x,H*(k&1?.62:.38));t.scale(H*.16,H*.16);t.beginPath();t.moveTo(0,.9);t.bezierCurveTo(-1.3,.1,-.9,-.9,0,-.35);t.bezierCurveTo(.9,-.9,1.3,.1,0,.9);t.fillStyle=c[1];t.fill();t.restore();}};
PTN.stars=function(t,o,Lp,H,pp,R){var c=o.c,i,x,y,g;for(i=0;i<9;i++){x=R()*Lp;y=R()*H;g=t.createRadialGradient(x,y,1,x,y,26);g.addColorStop(0,c[1]);g.addColorStop(1,'rgba(0,0,0,0)');t.globalAlpha=.4;t.fillStyle=g;t.fillRect(x-26,y-26,52,52);}t.globalAlpha=1;for(i=0;i<70;i++){t.globalAlpha=.4+R()*.6;skEll(t,R()*Lp,R()*H,.7+R()*1.2,.7+R()*1.2,'#fff');}t.globalAlpha=1;for(i=0;i<8;i++){x=R()*Lp;y=R()*H;t.fillStyle=c[2]||'#fff';t.beginPath();t.moveTo(x,y-5);t.lineTo(x+1.5,y-1.5);t.lineTo(x+5,y);t.lineTo(x+1.5,y+1.5);t.lineTo(x,y+5);t.lineTo(x-1.5,y+1.5);t.lineTo(x-5,y);t.lineTo(x-1.5,y-1.5);t.fill();}};
PTN.flame=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x,pass;for(pass=0;pass<2;pass++)for(k=-1;k<m+1;k++){x=k*pp+(pass?pp*.1:0);t.beginPath();t.moveTo(x,H);t.quadraticCurveTo(x+pp*.1,H*.5,x+pp*.35,H*(pass?.38:.18));t.quadraticCurveTo(x+pp*.5,H*.55,x+pp*(pass?.6:.7),H);t.closePath();t.fillStyle=pass?c[2]:c[1];t.fill();}};
PTN.lava=function(t,o,Lp,H,pp,R){var c=o.c,i,j,x,y,pts;for(i=0;i<16;i++){x=R()*Lp;y=R()*H;pts=[x,y];for(j=0;j<5;j++){x+=8+R()*18;y+=(R()-.5)*20;pts.push(x,y);}for(var pass=0;pass<2;pass++){t.beginPath();t.moveTo(pts[0],pts[1]);for(j=2;j<pts.length;j+=2)t.lineTo(pts[j],pts[j+1]);t.lineWidth=pass?1.4:3.5;t.strokeStyle=pass?c[2]:c[1];t.shadowColor=c[1];t.shadowBlur=pass?0:8;t.stroke();t.shadowBlur=0;}}};
PTN.electric=function(t,o,Lp,H,pp,R){var c=o.c,i,j,x,y;for(i=0;i<6;i++){y=H*(.12+.76*R());x=0;t.beginPath();t.moveTo(0,y);while(x<Lp+SK_M){x+=8+R()*14;y=Math.max(4,Math.min(H-4,y+(R()-.5)*18));t.lineTo(x,y);}t.lineWidth=2.6;t.strokeStyle=c[1];t.shadowColor=c[1];t.shadowBlur=10;t.stroke();t.shadowBlur=0;t.lineWidth=1;t.strokeStyle=c[2]||'#fff';t.stroke();}};
PTN.rainbow=function(t,o,Lp,H){var g=t.createLinearGradient(0,0,Lp,0),i;for(i=0;i<=8;i++)g.addColorStop(i/8,'hsl('+((i%8)*45)+',90%,58%)');t.fillStyle=g;t.fillRect(0,0,Lp+SK_M,H);};
PTN.circuit=function(t,o,Lp,H,pp,R){var c=o.c,i,j,x,y,d;t.lineWidth=2;t.strokeStyle=c[1];t.fillStyle=c[2]||c[1];for(i=0;i<14;i++){x=R()*Lp;y=R()*H;t.beginPath();t.moveTo(x,y);for(j=0;j<4;j++){d=R()<.5;if(d)x+=10+R()*20;else y+=(R()<.5?-1:1)*(8+R()*10);y=Math.max(4,Math.min(H-4,y));t.lineTo(x,y);}t.stroke();skEll(t,x,y,3,3,c[2]||c[1]);}};
PTN.ice=function(t,o,Lp,H,pp,R){var c=o.c,i,x,y;for(i=0;i<70;i++){x=R()*Lp;y=R()*H;skPoly(t,[x,y,x+8+R()*16,y+(R()-.5)*14,x+(R()-.5)*14,y+8+R()*12],R()<.5?'rgba(255,255,255,.18)':'rgba(110,170,230,.22)');}};
PTN.gold=function(t,o,Lp,H){var x;for(x=0;x<Lp+SK_M;x+=14){t.fillStyle='rgba(255,255,255,.12)';t.fillRect(x,0,5,H);}};
PTN.bones=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,pp*.2,H*.16,c[1],c[2],2);t.strokeStyle=c[1];t.lineWidth=3.5;t.lineCap='round';t.beginPath();t.moveTo(x,H/2);t.quadraticCurveTo(x+4,H*.2,x+pp*.18,H*.03);t.moveTo(x,H/2);t.quadraticCurveTo(x+4,H*.8,x+pp*.18,H*.97);t.stroke();}};
PTN.pixel=function(t,o,Lp,H,pp,R){var c=o.c,s=H/8,ix,iy;for(ix=0;ix<Lp/s+3;ix++)for(iy=0;iy<8;iy++){t.fillStyle=((ix+iy)&1)?c[0]:c[1];t.fillRect(ix*s,iy*s,s+.5,s+.5);}t.fillStyle=c[2]||'rgba(0,0,0,.4)';for(ix=0;ix<Lp/(s*4);ix++)t.fillRect(ix*s*4,H*.4,s,s*2);};
PTN.blobs=function(t,o,Lp,H,pp,R){var c=o.c,i,x,y,r;for(i=0;i<16;i++){x=R()*Lp;y=R()*H;r=5+R()*12;t.globalAlpha=.85;skEll(t,x,y,r,r,c[1+(i&1)]);skEll(t,x-Lp,y,r,r,c[1+(i&1)]);skEll(t,x+Lp,y,r,r,c[1+(i&1)]);}t.globalAlpha=1;};
PTN.chain=function(t,o,Lp,H,pp){var c=o.c,m=Lp/pp,k,x;for(k=0;k<m;k++){x=(k+.5)*pp;skEll(t,x,H/2,pp*.46,H*.3,null,c[1],4);skEll(t,x+pp/2,H*.14,pp*.2,H*.12,c[1]);skEll(t,x+pp/2,H*.86,pp*.2,H*.12,c[1]);}};

function skScales(t,o,Lp,H,R){
  var ty=o.sc||'keel',sz=o.ss||6,j,x,cx,cy,v,rows,mos=o.pat==='mosaic';
  if(ty==='none')return;
  rows=Math.ceil(H/(sz*.8))+1;
  for(j=0;j<rows;j++){cy=j*sz*.8;for(x=-sz+((j&1)?sz/2:0);x<Lp+SK_M;x+=sz){cx=x+sz/2;v=R();
    if(mos)t.fillStyle=o.c[1+Math.floor(R()*(o.c.length-1))];else t.fillStyle=v<.5?'rgba(255,255,255,'+(v*.16)+')':'rgba(0,0,0,'+((v-.5)*.24)+')';
    t.beginPath();
    if(ty==='gran')t.arc(cx,cy,sz*.45,0,TAU);
    else if(ty==='plate')t.rect(x+.5,cy-sz*.42,sz-1,sz*.84);
    else if(ty==='mesh'){t.moveTo(cx-sz*.5,cy);t.lineTo(cx-sz*.25,cy-sz*.45);t.lineTo(cx+sz*.25,cy-sz*.45);t.lineTo(cx+sz*.5,cy);t.lineTo(cx+sz*.25,cy+sz*.45);t.lineTo(cx-sz*.25,cy+sz*.45);t.closePath();}
    else{t.moveTo(cx-sz*.55,cy);t.lineTo(cx,cy-sz*.5);t.lineTo(cx+sz*.55,cy);t.lineTo(cx,cy+sz*.5);t.closePath();}
    t.fill();t.strokeStyle='rgba(0,0,0,'+(ty==='large'||ty==='mesh'?.3:.2)+')';t.lineWidth=ty==='large'||ty==='mesh'?1.3:.8;t.stroke();
    if(ty==='keel'){t.strokeStyle='rgba(255,255,255,.22)';t.beginPath();t.moveTo(cx-sz*.4,cy);t.lineTo(cx+sz*.4,cy);t.stroke();}
    else if(ty==='large'||ty==='mesh'){t.strokeStyle='rgba(255,255,255,.18)';t.beginPath();t.arc(cx,cy,sz*.28,3.6,4.9);t.stroke();}
  }}
}
function skTex(o){
  var Lp=SK_L*SK_TS,Wt=Lp+SK_M,H=SK_H,fct=getNMSpriteFactory(),R=skRnd(skSeed(o.name)),b=o.c[0],fl=o.fl||mix(b,'k',.22),gr,pp,m;
  if(!fct)return null;
  var A=fct.createSurface(Math.round(Wt*SK_SCALE),Math.round(H*SK_SCALE)),t=A.ctx;t.scale(SK_SCALE,SK_SCALE);
  gr=t.createLinearGradient(0,0,0,H);gr.addColorStop(0,fl);gr.addColorStop(.2,b);gr.addColorStop(.8,b);gr.addColorStop(1,fl);t.fillStyle=gr;t.fillRect(0,0,Wt,H);
  m=Math.max(1,Math.round(SK_L/(o.per||1.4)));pp=Lp/m;
  (PTN[o.pat]||PTN.solid)(t,o,Lp,H,pp,R);
  skScales(t,o,Lp,H,R);
  if(o.ir){gr=t.createLinearGradient(0,0,Lp,0);for(var i=0;i<=8;i++)gr.addColorStop(i/8,'hsl('+(((o.ir*40)+(i%8)*45)%360)+',85%,55%)');t.globalCompositeOperation='overlay';t.globalAlpha=o.pat==='rainbow'?.7:.2;t.fillStyle=gr;t.fillRect(0,0,Wt,H);t.globalAlpha=1;t.globalCompositeOperation='source-over';}
  gr=t.createLinearGradient(0,0,0,H);gr.addColorStop(0,'rgba(0,0,0,.42)');gr.addColorStop(.16,'rgba(0,0,0,.14)');gr.addColorStop(.36,'rgba(255,255,255,'+(o.gl||.2)+')');gr.addColorStop(.52,'rgba(255,255,255,0)');gr.addColorStop(.82,'rgba(0,0,0,.16)');gr.addColorStop(1,'rgba(0,0,0,.46)');
  t.fillStyle=gr;t.fillRect(0,0,Wt,H);
  var base=A.finish();
  var B=fct.createSurface(Math.round(Wt*SK_SCALE),Math.round(H*SK_SCALE)),tb=B.ctx;tb.scale(SK_SCALE,SK_SCALE);
  tb.drawSprite(base,0,0,Wt,H);
  blitSprite(tb,base,0,0,SK_M*SK_SCALE,H*SK_SCALE,Lp,0,SK_M,H);
  return B.finish();
}
/* ----- heads ----- */
var HP={};
function mir(g,pts){for(var i=pts.length-1;i>=0;i--){var q=pts[i];g.bezierCurveTo(q[0],-q[1],q[2],-q[3],q[4],-q[5]);}}
HP.oval=function(g){g.beginPath();g.moveTo(-1,-.8);g.bezierCurveTo(-.2,-1.05,.9,-.75,1.55,-.12);g.quadraticCurveTo(1.72,0,1.55,.12);g.bezierCurveTo(.9,.75,-.2,1.05,-1,.8);g.closePath();};
HP.viper=function(g){g.beginPath();g.moveTo(-1,-.7);g.bezierCurveTo(-.8,-1.3,0,-1.3,.45,-.9);g.bezierCurveTo(.9,-.55,1.2,-.4,1.45,-.3);g.quadraticCurveTo(1.64,0,1.45,.3);g.bezierCurveTo(1.2,.4,.9,.55,.45,.9);g.bezierCurveTo(0,1.3,-.8,1.3,-1,.7);g.closePath();};
HP.python=function(g){g.beginPath();g.moveTo(-1,-.8);g.bezierCurveTo(-.3,-1.05,.7,-1,1.5,-.42);g.quadraticCurveTo(1.9,0,1.5,.42);g.bezierCurveTo(.7,1,-.3,1.05,-1,.8);g.closePath();};
HP.blunt=function(g){g.beginPath();g.moveTo(-1,-.8);g.bezierCurveTo(-.3,-1.1,.8,-.95,1.3,-.4);g.quadraticCurveTo(1.52,0,1.3,.4);g.bezierCurveTo(.8,.95,-.3,1.1,-1,.8);g.closePath();};
HP.narrow=function(g){g.beginPath();g.moveTo(-1,-.5);g.bezierCurveTo(-.3,-.66,.9,-.42,2.1,-.09);g.lineTo(2.18,0);g.lineTo(2.1,.09);g.bezierCurveTo(.9,.42,-.3,.66,-1,.5);g.closePath();};
HP.hog=function(g){g.beginPath();g.moveTo(-1,-.85);g.bezierCurveTo(-.2,-1.1,.9,-.8,1.4,-.2);g.lineTo(1.7,-.05);g.lineTo(1.7,.05);g.lineTo(1.4,.2);g.bezierCurveTo(.9,.8,-.2,1.1,-1,.85);g.closePath();};
HP.round=function(g){g.beginPath();g.arc(.2,0,1.22,0,TAU);};
HP.sea=function(g){g.beginPath();g.moveTo(-1,-.6);g.bezierCurveTo(-.2,-.8,.9,-.6,1.35,-.15);g.quadraticCurveTo(1.5,0,1.35,.15);g.bezierCurveTo(.9,.6,-.2,.8,-1,.6);g.closePath();};
HP.cobra=HP.oval;
var HD={oval:{ex:.62,ey:.52,er:.21,nx:1.55},viper:{ex:.64,ey:.72,er:.23,nx:1.5},python:{ex:.88,ey:.56,er:.2,nx:1.85},blunt:{ex:.6,ey:.58,er:.22,nx:1.4},narrow:{ex:1.2,ey:.28,er:.16,nx:2.15},hog:{ex:.6,ey:.55,er:.19,nx:1.65},round:{ex:.5,ey:.6,er:.44,nx:1.35},cobra:{ex:.6,ey:.5,er:.2,nx:1.6},sea:{ex:.6,ey:.4,er:.17,nx:1.4}};
var HM={};
HM.stripe=function(g,o){g.strokeStyle=o.hmc||o.c[1];g.lineWidth=.2;g.lineCap='round';for(var s=-1;s<=1;s+=2){g.beginPath();g.moveTo(1.5,s*.12);g.lineTo(.8,s*.5);g.lineTo(-.2,s*.62);g.lineTo(-.9,s*.7);g.stroke();}};
HM.v=function(g,o){g.strokeStyle=o.hmc||o.c[1];g.lineWidth=.22;g.lineCap='round';g.lineJoin='round';g.beginPath();g.moveTo(.5,-.6);g.lineTo(-.3,0);g.lineTo(.5,.6);g.moveTo(-.1,-.62);g.lineTo(-.8,0);g.lineTo(-.1,.62);g.stroke();};
HM.cap=function(g,o){g.fillStyle=o.hmc||o.c[1];g.beginPath();g.ellipse(.15,0,1.0,.6,0,0,TAU);g.fill();};
HM.band=function(g,o){g.fillStyle=o.hmc||o.c[1];g.fillRect(.3,-1.5,.35,3);};
HM.mask=function(g,o){g.fillStyle=o.hmc||o.c[1];g.beginPath();g.moveTo(.3,-1.2);g.lineTo(1.05,-1.2);g.lineTo(1.05,1.2);g.lineTo(.3,1.2);g.closePath();g.fill();};
HM.nose=function(g,o){g.fillStyle=o.hmc||o.c[2]||'#f2e6c8';g.beginPath();g.ellipse(1.3,0,.45,.42,0,0,TAU);g.fill();};
HM.arrow=function(g,o){g.fillStyle=o.hmc||o.c[1];g.beginPath();g.moveTo(-.7,0);g.lineTo(.1,-.5);g.lineTo(1.0,0);g.lineTo(.1,.5);g.closePath();g.fill();};
HM.spots=function(g,o){g.fillStyle=o.hmc||o.c[1];for(var k=0;k<3;k++){g.beginPath();g.arc(-.2+k*.5,(k%2?.3:-.3),.14,0,TAU);g.fill();}};
HM.collar=function(g,o){g.fillStyle=o.hmc||'#f2d65a';g.fillRect(-.95,-1.4,.34,2.8);g.fillStyle='rgba(0,0,0,.55)';g.fillRect(-.61,-1.4,.2,2.8);};
HM.smile=function(g,o){g.strokeStyle='rgba(60,20,20,.85)';g.lineWidth=.1;g.lineCap='round';g.beginPath();g.arc(.8,0,.5,PI*.62,PI*1.38,true);g.stroke();g.fillStyle='rgba(255,90,120,.35)';g.beginPath();g.arc(.25,.85,.2,0,TAU);g.arc(.25,-.85,.2,0,TAU);g.fill();};
HM.none=function(){};HM.spec=HM.none;
function drawSkHeadVec(g,o){
  var hc=o.hc||o.c[0],hd=o.hd||'oval',k,s,gr;
  if(o.hood){
    g.beginPath();g.ellipse(-.75,0,1.05,1.75,0,0,TAU);g.fillStyle=o.hoc||hc;g.fill();
    gr=g.createRadialGradient(-.6,-.5,.2,-.75,0,1.9);gr.addColorStop(0,'rgba(255,255,255,.2)');gr.addColorStop(1,'rgba(0,0,0,.42)');g.fillStyle=gr;g.fill();
    g.lineWidth=.05;g.strokeStyle='rgba(0,0,0,.4)';g.stroke();
    if(o.hm==='spec'){g.strokeStyle=o.hmc||'#f4efe0';g.lineWidth=.16;g.lineCap='round';g.beginPath();g.arc(-.7,-.5,.35,-PI*.1,PI*1.1);g.moveTo(-.35,.5);g.arc(-.7,.5,.35,-PI*1.1,PI*.1);g.stroke();g.beginPath();g.moveTo(-.7,-.15);g.lineTo(-.7,.15);g.stroke();}
    g.save();g.beginPath();g.ellipse(-.75,0,1.0,1.7,0,0,TAU);g.clip();g.strokeStyle='rgba(0,0,0,.16)';g.lineWidth=.04;for(k=-8;k<=8;k++){g.beginPath();g.moveTo(-1.75,k*.2);g.lineTo(.3,k*.2);g.stroke();}g.restore();
  }
  HP[hd](g);g.fillStyle=hc;g.fill();
  g.save();HP[hd](g);g.clip();
  if(o.hs!==false){g.strokeStyle='rgba(0,0,0,.22)';g.lineWidth=.035;g.beginPath();
    g.moveTo(.95,0);g.lineTo(.5,-.3);g.lineTo(-.1,-.2);g.lineTo(-.1,.2);g.lineTo(.5,.3);g.lineTo(.95,0);
    g.moveTo(.5,-.3);g.lineTo(.7,-.52);g.moveTo(.5,.3);g.lineTo(.7,.52);g.moveTo(-.1,-.2);g.lineTo(-.8,-.45);g.moveTo(-.1,.2);g.lineTo(-.8,.45);
    g.moveTo(1.2,-.05);g.lineTo(.95,0);g.lineTo(1.2,.05);g.moveTo(.95,0);g.lineTo(1.0,-.3);g.moveTo(.95,0);g.lineTo(1.0,.3);
    g.moveTo(.3,-.52);g.lineTo(.9,-.4);g.moveTo(.3,.52);g.lineTo(.9,.4);
    for(k=0;k<6;k++){g.moveTo(1.2-k*.35,-.55-k*.04);g.lineTo(1.1-k*.35,-.85-k*.04);g.moveTo(1.2-k*.35,.55+k*.04);g.lineTo(1.1-k*.35,.85+k*.04);}
    g.stroke();}
  (HM[o.hm||'none'])(g,o);
  gr=g.createRadialGradient(.35,-.35,.1,.15,0,1.9);gr.addColorStop(0,'rgba(255,255,255,.32)');gr.addColorStop(.45,'rgba(255,255,255,0)');gr.addColorStop(1,'rgba(0,0,0,.42)');g.fillStyle=gr;g.fillRect(-2,-2,5,4);
  g.restore();
  HP[hd](g);g.lineWidth=.045;g.strokeStyle='rgba(0,0,0,.42)';g.stroke();
  var hdm=HD[hd];g.fillStyle='rgba(0,0,0,.7)';for(s=-1;s<=1;s+=2){g.beginPath();g.ellipse(hdm.nx-.16,s*.12,.05,.035,s*.5,0,TAU);g.fill();}
  if(o.horns){for(s=-1;s<=1;s+=2){g.beginPath();g.moveTo(.45,s*.5);g.lineTo(.75,s*.95);g.lineTo(.25,s*.72);g.closePath();g.fillStyle=o.horns;g.fill();g.lineWidth=.04;g.strokeStyle='rgba(0,0,0,.5)';g.stroke();}}
  if(hd==='hog'){g.beginPath();g.moveTo(1.55,-.12);g.lineTo(1.95,0);g.lineTo(1.55,.12);g.closePath();g.fillStyle=hc;g.fill();g.lineWidth=.04;g.strokeStyle='rgba(0,0,0,.5)';g.stroke();}
  if(hd==='viper'&&o.hm!=='none'||o.pits){g.fillStyle='rgba(0,0,0,.6)';for(s=-1;s<=1;s+=2){g.beginPath();g.arc(1.2,s*.35,.05,0,TAU);g.fill();}}
}
function skEyes(g,o,c,seed){
  var d=HD[o.hd||'oval'],look=c.look||0,s,ex=d.ex,ey=d.ey,er=d.er,px=Math.cos(look)*er*.18,py=Math.sin(look)*er*.3;
  var blink=Math.sin((c.t||0)*1.9+(seed||0)*9)>.95;
  for(s=-1;s<=1;s+=2){
    if(blink){L(g,[ex-er*.45,s*ey,ex+er*.45,s*ey],'#14141c',er*.42);continue;}
    if(o.pu==='toon'){C(g,ex,s*ey,er,'#fff','rgba(0,0,0,.65)',.07);C(g,ex+px*2.2,s*ey+py*2.2,er*.5,'#14141c');C(g,ex+px*2.2-er*.16,s*ey+py*2.2-er*.18,er*.17,'#fff');continue;}
    if(o.pu==='glow'){C(g,ex,s*ey,er*1.5,'rgba(0,0,0,.45)');C(g,ex,s*ey,er*1.05,o.ey);C(g,ex,s*ey,er*.45,'#fff');continue;}
    C(g,ex,s*ey,er*1.18,'rgba(0,0,0,.5)');C(g,ex,s*ey,er,o.ey);C(g,ex+er*.12,s*ey,er*.55,mix(o.ey,'w',.3));
    g.save();g.translate(ex+px,s*ey+py);
    if(o.pu==='slit')E(g,0,0,er*.17,er*.9,.15*s,'#0a0a0e');
    else if(o.pu==='oval')E(g,0,0,er*.85,er*.22,0,'#0a0a0e');
    else C(g,0,0,er*.5,'#0a0a0e');
    g.restore();
    C(g,ex-er*.28,s*ey-er*.32,er*.2,'rgba(255,255,255,.9)');
  }
}
function skTongue(g,o,c,seed){
  var d=HD[o.hd||'oval'],p=((c.t*1.05+seed)%1),e,len,nx=d.nx-.1;
  if(p>.38)return;e=Math.sin(p/.38*PI);len=e*1.15;
  g.strokeStyle=o.tg||'#c42032';g.lineWidth=.07;g.lineCap='round';g.beginPath();g.moveTo(nx,0);g.lineTo(nx+len*.7,0);g.moveTo(nx+len*.7,0);g.lineTo(nx+len,-.17*e);g.moveTo(nx+len*.7,0);g.lineTo(nx+len,.17*e);g.stroke();
}
function mkSnake(name,cat,pat,cols,o){
  o=o||{};o.name=name;o.pat=pat;o.c=cols;o.hd=o.hd||'oval';o.ey=o.ey||'#c8a030';o.pu=o.pu||'round';
  var seed=(skSeed(name)%100)/100;
  if(o.hood&&!o.hm)o.hm='spec';
  return {name:name,prem:1,snake:1,cat:cat,c:cols,eyes:false,anim:true,
    seg:function(g,c){
      var tex;
      if(o.tex&&o.__gt===__gen&&o.tex.width>0){texLRU.touch(o);tex=o.tex;}
      else{tex=skTex(o);if(tex){o.__gt=__gen;o.tex=tex;texLRU.touch(o);}}
      var sp=c.sp,w=sp+.14,xl=-sp-.06,f=c.i/c.n,ws=1,sx;
      if(f>.72)ws=Math.max(.3,1-(f-.72)/.28*.7);if(c.i<6)ws=Math.min(ws,.8+.2*c.i/6);
      if(tex&&tex.width>0){sx=pm(xl-c.i*sp-(o.an?c.t*o.an:0),SK_L)*SK_TS;var psx=Math.max(0,sx*SK_SCALE),psw=Math.min(tex.width-psx,w*SK_TS*SK_SCALE);if(psw>0.5)blitSprite(g,tex,psx,0,psw,tex.height,xl,-ws,w,2*ws);}
      else{g.fillStyle=cols[0]||'#4a5568';g.fillRect(xl,-ws,w,2*ws);}
      var shim=Math.sin(c.t*3.2-c.i*.45+seed*6);
      if(shim>.72){g.fillStyle='rgba(255,255,255,'+((shim-.72)*.42)+')';g.fillRect(xl,-ws*.65,w,ws*.5);}
      if(o.spk&&c.hi&&hsh(c.i*7.1+Math.floor(c.t*4))>.92){g.fillStyle='#fff';star4(g,(hsh(c.i*3.3)-.5)*.5-.3,(hsh(c.i*5.1+1)-.5)*1.2,.22);}
    },
    head:function(g,c){
      skTongue(g,o,c,seed);
      g.save();
      drawSkHeadVec(g,o);
      g.restore();
      skEyes(g,o,c,seed);
      if(o.acc)(ACC[o.acc])(g,{pal:cols,hc:o.ac},c);
    }};
}
function Sn(name,cat,pat,cols,o){return mkSnake(name,cat,pat,cols,o);}

var SNAKES=[
/* Pythons (24) */
 Sn('Ball Python','Pythons','rosette',['#2b1d10','#d4a050','#6b4a1c'],{sc:'keel',ss:5,hd:'python',ey:'#3a2a14',hm:'stripe',hmc:'#d4a050',per:1.3}),
 Sn('Burmese Python','Pythons','blotch',['#c9a766','#5d3b1c','#2a1a0a'],{sc:'keel',ss:6,hd:'python',ey:'#b8860b',pu:'slit',hm:'arrow',hmc:'#7a4a22',per:1.5}),
 Sn('Reticulated Python','Pythons','reticulated',['#b9924a','#4a3418','#1a1208'],{sc:'keel',ss:4,hd:'python',ey:'#a06a20',pu:'slit',hm:'stripe',hmc:'#1a1208',ir:1,per:1.1}),
 Sn('Green Tree Python','Pythons','dotsw',['#2e9a3a','#f6f6ea','#1b6a27'],{sc:'gran',ss:4,hd:'python',ey:'#e0d030',pu:'slit',per:.8,tg:'#e0607a'}),
 Sn('Carpet Python','Pythons','saddle',['#9b7a3c','#33240f','#d8b86e'],{sc:'keel',ss:6,hd:'python',ey:'#a07830',pu:'slit',hm:'v',hmc:'#33240f'}),
 Sn('Blood Python','Pythons','speckle',['#a8301a','#5a1408','#e8a070'],{sc:'keel',ss:7,hd:'blunt',ey:'#8a2010',hm:'cap',hmc:'#6a1a0c'}),
 Sn('Rock Python','Pythons','blotch',['#8a7a4a','#3a3018','#c8b878'],{sc:'large',ss:9,hd:'python',ey:'#6a5020',pu:'slit',hm:'arrow',hmc:'#3a3018',per:1.7}),
 Sn('Olive Python','Pythons','solid',['#5a5a28','#8a8a48'],{sc:'smooth',ss:5,hd:'narrow',ey:'#8a7a30',ir:2,gl:.24}),
 Sn('Amethystine Python','Pythons','ladder',['#8a6a3a','#3a2a14','#d8c088'],{sc:'keel',ss:6,hd:'python',pu:'slit',ey:'#b89a40',per:1.2}),
 Sn('Childrens Python','Pythons','speckle',['#7a5a3a','#2a1a0a','#c8a070'],{sc:'gran',ss:4,hd:'oval',ey:'#6a4a20'}),
 Sn('Spotted Python','Pythons','spots',['#c88a50','#3a1a0a','#f0d0a0'],{sc:'smooth',ss:5,hd:'oval',ey:'#c06a20',hm:'cap',hmc:'#3a1a0a'}),
 Sn('Woma Python','Pythons','bands',['#c8a05a','#5a3a1a'],{sc:'large',ss:8,hd:'blunt',ey:'#a06a20',sq:[[.1,.22,1]],per:1.3,pu:'slit'}),
 Sn('Black-headed Python','Pythons','bands',['#c8a46a','#8a5a2a'],{sc:'smooth',ss:5,hd:'python',hc:'#14100a',ey:'#d8b040',sq:[[.15,.3,1]],per:1.2,pu:'slit',gl:.22}),
 Sn('Ghost Ball Python','Pythons','rosette',['#8a7a5a','#d8c08a','#4a3a2a'],{sc:'keel',ss:5,hd:'python',ey:'#4a3a2a',hm:'stripe',hmc:'#d8c08a',per:1.3}),
 Sn('Banana Ball Python','Pythons','patch',['#f0d030','#7a6a20','#fff2a0'],{sc:'smooth',ss:5,hd:'python',ey:'#4a3a10',hm:'spots',hmc:'#7a6a20'}),
 Sn('Pastel Ball Python','Pythons','blotch',['#d8b050','#6a4a1c','#fff0b8'],{sc:'keel',ss:5,hd:'python',ey:'#8a6a20',hm:'stripe',hmc:'#6a4a1c',per:1.4}),
 Sn('Pied Ball Python','Pythons','patch',['#2b1d10','#f6f0e4','#6b4a1c'],{sc:'smooth',ss:5,hd:'python',ey:'#3a2a14',gl:.2,hm:'nose'}),
 Sn('Albino Burmese','Pythons','blotch',['#f4e8a8','#e8a040','#fff8d8'],{sc:'keel',ss:6,hd:'python',ey:'#e03040',pu:'slit',hm:'arrow',hmc:'#e8a040',per:1.5,tg:'#e8708a'}),
 Sn('Albino Reticulated','Pythons','reticulated',['#f6e070','#e89a28','#fff8c0'],{sc:'keel',ss:4,hd:'python',ey:'#e04050',pu:'slit',per:1.1}),
 Sn('Black Pastel Python','Pythons','speckle',['#1a1612','#3a2e24','#5a4a3a'],{sc:'smooth',ss:5,hd:'python',ey:'#4a3a24',ir:3,gl:.2}),
 Sn('Calico Python','Pythons','mosaic',['#2b1d10','#d4a050','#f6e4c0','#6b4a1c'],{sc:'large',ss:8,hd:'python',ey:'#3a2a14'}),
 Sn('Desert Python','Pythons','zigzag',['#d8b070','#8a5a28','#f4d8a0'],{sc:'keel',ss:6,hd:'blunt',ey:'#b88830',pu:'slit',per:1.3}),
 Sn('Timor Python','Pythons','saddle',['#6a4a30','#caa876','#2a1c10'],{sc:'smooth',ss:5,hd:'python',ey:'#8a6030',hm:'cap',hmc:'#2a1c10'}),
 Sn('Borneo Short-tail','Pythons','speckle',['#7a2a1a','#c85a3a','#3a1208'],{sc:'keel',ss:7,hd:'blunt',ey:'#7a3a18',ir:1}),
/* Boas (20) */
 Sn('Boa Constrictor','Boas','saddle',['#8a6a42','#4a2a14','#c89a62'],{sc:'keel',ss:6,hd:'python',ey:'#b8842a',pu:'slit',hm:'stripe',hmc:'#3a1c0c',per:1.5}),
 Sn('Rainbow Boa','Boas','rosette',['#8a3a1c','#d8803a','#3a1408'],{sc:'smooth',ss:4,hd:'blunt',ey:'#3a2410',ir:1,gl:.26,per:1.2}),
 Sn('Emerald Tree Boa','Boas','chevron',['#2fb04a','#f4f4e8','#1a7a30'],{sc:'gran',ss:4,hd:'python',ey:'#e0d030',pu:'slit',per:1.2}),
 Sn('Rosy Boa','Boas','stripes',['#c8c0b0','#d85a2a','#40444a'],{sc:'smooth',ss:4,hd:'blunt',ey:'#2a2a2a',ys:[[.3,.14,1],[.5,.14,1],[.7,.14,1]]}),
 Sn('Sand Boa','Boas','speckle',['#d8b878','#8a5a28','#f2e0b0'],{sc:'gran',ss:4,hd:'blunt',ey:'#2a2218',hm:'nose',hmc:'#f2e0b0'}),
 Sn('Kenyan Sand Boa','Boas','blotch',['#e6a040','#8a4a1a','#c86a28'],{sc:'keel',ss:5,hd:'blunt',ey:'#2a2218',per:1.3}),
 Sn('Green Anaconda','Boas','blotch',['#5a6a2a','#1a2208','#2a3410'],{sc:'keel',ss:6,hd:'python',ey:'#c8a028',hm:'stripe',hmc:'#d8d890',per:1.5}),
 Sn('Yellow Anaconda','Boas','patch',['#d8b84a','#5a3a14','#f4e090'],{sc:'keel',ss:6,hd:'python',ey:'#a07828',hm:'stripe',hmc:'#3a2410'}),
 Sn('Dumerils Boa','Boas','saddle',['#c8a878','#5a3a1c','#e8d0a0'],{sc:'keel',ss:6,hd:'blunt',ey:'#8a5a20',pu:'slit',per:1.4}),
 Sn('Madagascar Tree Boa','Boas','speckle',['#8a7a4a','#4a3a18','#c8b878'],{sc:'keel',ss:6,hd:'python',ey:'#c8982a',pu:'slit'}),
 Sn('Cuban Boa','Boas','blotch',['#a8843a','#3a2410','#e0c070'],{sc:'keel',ss:6,hd:'python',ey:'#9a7020',per:1.4}),
 Sn('Argentine Boa','Boas','diamond',['#9a7a4a','#3a2812','#d8b878'],{sc:'keel',ss:6,hd:'blunt',ey:'#7a5a28',per:1.3}),
 Sn('Hog Island Boa','Boas','saddle',['#e8b898','#c85a2a','#f8d8b8'],{sc:'smooth',ss:5,hd:'blunt',ey:'#6a3a1c',ir:2,gl:.22}),
 Sn('Salmon Boa','Boas','solid',['#e8806a','#f8b8a0'],{sc:'smooth',ss:5,hd:'blunt',ey:'#4a2818',gl:.24}),
 Sn('Albino Boa','Boas','saddle',['#f6ecc0','#e8782a','#fff6d8'],{sc:'keel',ss:6,hd:'blunt',ey:'#e03040',per:1.4}),
 Sn('Sunbeam Snake','Boas','solid',['#2a1c14','#5a3a24'],{sc:'smooth',ss:3,hd:'oval',ey:'#14100a',ir:4,gl:.3}),
 Sn('Pacific Rubber Boa','Boas','solid',['#6a5a3a','#9a8a62'],{sc:'gran',ss:4,hd:'blunt',ey:'#1a1612',gl:.18}),
 Sn('Anery Boa','Boas','saddle',['#8a8c90','#33363c','#b8bcc4'],{sc:'keel',ss:6,hd:'python',ey:'#8a8a8a',per:1.5}),
 Sn('Red-tail Boa','Boas','saddle',['#a8785a','#5a2410','#d8a888'],{sc:'keel',ss:6,hd:'python',ey:'#a86a28',hm:'v',hmc:'#4a1e0c',per:1.3}),
 Sn('Jungle Boa','Boas','chain',['#a08a62','#3a2a14','#e0cfa0'],{sc:'keel',ss:5,hd:'blunt',ey:'#7a6030',per:1.3}),
/* Vipers (26) */
 Sn('Gaboon Viper','Vipers','chevron',['#b89a78','#5a3a2a','#2a1a12','#d8c0a0'],{sc:'keel',ss:7,hd:'viper',ey:'#a89a58',pu:'slit',hm:'arrow',hmc:'#4a3226',horns:'#d8c0a0',per:1.6}),
 Sn('Rhinoceros Viper','Vipers','chevron',['#6a7a8a','#2a4a8a','#1a2a3a','#5aa0d8'],{sc:'keel',ss:7,hd:'viper',ey:'#c89a28',pu:'slit',horns:'#7a8a9a',per:1.5}),
 Sn('Eastern Diamondback','Vipers','diamond',['#6a5a2a','#2a2208','#e8dca0'],{sc:'keel',ss:6,hd:'viper',ey:'#b89a20',pu:'slit',hm:'stripe',hmc:'#14100a',per:1.5}),
 Sn('Western Diamondback','Vipers','diamond',['#b8a07a','#6a5232','#f0e4c0'],{sc:'keel',ss:6,hd:'viper',ey:'#c8a038',pu:'slit',hm:'stripe',hmc:'#4a3a24',per:1.4}),
 Sn('Timber Rattlesnake','Vipers','cross',['#c8a85a','#2a2210','#14100a'],{sc:'keel',ss:7,hd:'viper',ey:'#a08828',pu:'slit',hm:'cap',hmc:'#3a2c12',per:1.2}),
 Sn('Sidewinder','Vipers','saddle',['#e0cfa0','#a88a50','#f4ead0'],{sc:'keel',ss:5,hd:'viper',ey:'#c8a838',pu:'slit',horns:'#d0b880',per:1.3}),
 Sn('Copperhead','Vipers','hourglass',['#c88a50','#7a3a1a','#5a2a10'],{sc:'keel',ss:6,hd:'viper',ey:'#c88a28',pu:'slit',hm:'cap',hmc:'#a85a28',per:1.1}),
 Sn('Cottonmouth','Vipers','cross',['#3a3220','#8a7a50','#14100a'],{sc:'keel',ss:7,hd:'viper',ey:'#8a8040',pu:'slit',hm:'mask',hmc:'#14100a',per:1.3}),
 Sn('Puff Adder','Vipers','chevron',['#c8a868','#4a3a1c','#8a6a30'],{sc:'large',ss:9,hd:'viper',ey:'#a89040',pu:'slit',hm:'arrow',hmc:'#4a3a1c',per:1.2}),
 Sn('European Adder','Vipers','zigzag',['#9a9a92','#14140f','#d8d8c8'],{sc:'keel',ss:5,hd:'viper',ey:'#c82820',pu:'slit',hm:'v',hmc:'#14140f',per:1.1}),
 Sn('Horned Viper','Vipers','saddle',['#d8c090','#8a6a38','#f0e0b8'],{sc:'keel',ss:5,hd:'viper',ey:'#c8a028',pu:'slit',horns:'#c8aa70',per:1.2}),
 Sn('Bushmaster','Vipers','diamond',['#b89a6a','#3a2410','#d8c090'],{sc:'large',ss:9,hd:'viper',ey:'#8a6a20',pu:'slit',hm:'stripe',hmc:'#2a1608',per:1.4}),
 Sn('Fer-de-Lance','Vipers','blotch',['#a8946a','#4a3a20','#2a2010'],{sc:'keel',ss:6,hd:'viper',ey:'#a88a30',pu:'slit',hm:'stripe',hmc:'#3a2c18',per:1.3}),
 Sn('Eyelash Viper','Vipers','speckle',['#f0d020','#c89a10','#a88008'],{sc:'keel',ss:6,hd:'viper',ey:'#d8b030',pu:'slit',gl:.22}),
 Sn('Green Pit Viper','Vipers','solid',['#4ab838','#8ae860'],{sc:'keel',ss:5,hd:'viper',ey:'#e8a020',pu:'slit',hm:'stripe',hmc:'#f4f4d0',gl:.24}),
 Sn('Bush Viper','Vipers','speckle',['#7ab030','#e8e060','#2a6a18'],{sc:'large',ss:9,hd:'viper',ey:'#d8c030',pu:'slit',per:1.3}),
 Sn('Saw-scaled Viper','Vipers','zigzag',['#b8a888','#5a4a30','#e8dcc0'],{sc:'large',ss:8,hd:'viper',ey:'#c8a028',pu:'slit',hm:'v',hmc:'#4a3a24',per:1.0}),
 Sn('Russells Viper','Vipers','chain',['#a8803a','#2a1c0a','#e0c878'],{sc:'keel',ss:6,hd:'viper',ey:'#c89020',pu:'slit',hm:'arrow',hmc:'#2a1c0a',per:1.3}),
 Sn('Mojave Rattlesnake','Vipers','diamond',['#8aa070','#3a4a2a','#e8f0c8'],{sc:'keel',ss:6,hd:'viper',ey:'#9aa830',pu:'slit',hm:'stripe',hmc:'#2a3820',per:1.4}),
 Sn('Red Diamond Rattler','Vipers','diamond',['#c8704a','#6a2a14','#f2d0a8'],{sc:'keel',ss:6,hd:'viper',ey:'#c89038',pu:'slit',hm:'stripe',hmc:'#3a1a0c',per:1.4}),
 Sn('Black-tailed Rattler','Vipers','saddle',['#b8a850','#3a3410','#e0d880'],{sc:'keel',ss:6,hd:'viper',ey:'#b89820',pu:'slit',hm:'mask',hmc:'#14120a',per:1.3}),
 Sn('Pygmy Rattlesnake','Vipers','spots',['#8a8a8a','#2a2a2a','#c8c8c8'],{sc:'keel',ss:5,hd:'viper',ey:'#d8c040',pu:'slit',hm:'stripe',hmc:'#4a3a2a'}),
 Sn('Lancehead','Vipers','blotch',['#9a8858','#3a2c14','#d8c890'],{sc:'keel',ss:6,hd:'viper',ey:'#a88820',pu:'slit',hm:'stripe',hmc:'#3a2c14',per:1.3}),
 Sn('Temple Viper','Vipers','bands',['#2a8a3a','#14140f','#e8e880'],{sc:'keel',ss:5,hd:'viper',ey:'#e0c030',pu:'slit',sq:[[.1,.28,1],[.45,.08,2]],per:1.0}),
 Sn('Sharp-nosed Viper','Vipers','zigzag',['#c8b890','#6a5a3a','#f0e8d0'],{sc:'keel',ss:6,hd:'narrow',ey:'#d8b030',pu:'slit',hm:'stripe',hmc:'#5a4a2e',per:1.2}),
 Sn('Palm Pit Viper','Vipers','speckle',['#e8c038','#a87808','#fff0a0'],{sc:'keel',ss:5,hd:'viper',ey:'#e87820',pu:'slit',hm:'stripe',hmc:'#fff0a0',gl:.22}),
/* Cobras & Elapids (24) */
 Sn('King Cobra','Elapids','bands',['#6a6a38','#2a2a14','#c8c890'],{sc:'large',ss:7,hd:'oval',ey:'#3a3010',hood:1,hoc:'#6a6a38',hm:'spec',hmc:'#d8d8a8',sq:[[.1,.16,1]],per:1.2,tg:'#222'}),
 Sn('Indian Cobra','Elapids','solid',['#7a5a30','#c8a870'],{sc:'smooth',ss:5,hd:'oval',ey:'#3a2810',hood:1,hoc:'#8a6a38',hm:'spec',hmc:'#f4efe0',tg:'#222'}),
 Sn('Egyptian Cobra','Elapids','solid',['#6a5a3a','#9a8860'],{sc:'smooth',ss:5,hd:'oval',ey:'#6a4a20',hood:1,hoc:'#7a6840',hm:'band',hmc:'#2a2010',gl:.22}),
 Sn('Black Spitting Cobra','Elapids','solid',['#15151a','#32323a'],{sc:'smooth',ss:5,hd:'oval',ey:'#c82020',hood:1,hoc:'#1a1a20',gl:.28,tg:'#601010'}),
 Sn('Forest Cobra','Elapids','bands',['#1c1a14','#caa868'],{sc:'smooth',ss:5,hd:'oval',ey:'#8a6a20',hood:1,hoc:'#2a261c',sq:[[.55,.35,1]],gl:.22,per:1.4}),
 Sn('Monocled Cobra','Elapids','solid',['#7a8a5a','#aab888'],{sc:'smooth',ss:5,hd:'oval',ey:'#4a4a20',hood:1,hoc:'#8a9a68',hm:'spec',hmc:'#f4f4d8'}),
 Sn('Rinkhals','Elapids','bands',['#3a3228','#e0d8c0'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2010',hood:1,hoc:'#3a3228',sq:[[.7,.12,1],[.2,.06,1]],per:1.2}),
 Sn('Black Mamba','Elapids','solid',['#6a6e72','#9aa0a6'],{sc:'smooth',ss:5,hd:'narrow',ey:'#4a4a4a',hm:'none',gl:.3,tg:'#222'}),
 Sn('Green Mamba','Elapids','solid',['#3aa83a','#80d870'],{sc:'smooth',ss:5,hd:'narrow',ey:'#c8a030',gl:.28}),
 Sn('Inland Taipan','Elapids','solid',['#a89060','#c8b078'],{sc:'smooth',ss:5,hd:'oval',ey:'#2a2218',hc:'#3a2a18',gl:.24}),
 Sn('Coastal Taipan','Elapids','solid',['#7a6a4a','#b89a68'],{sc:'smooth',ss:5,hd:'oval',ey:'#6a4a20',hm:'nose',hmc:'#e0c898'}),
 Sn('Tiger Snake','Elapids','bands',['#6a6a30','#14140a'],{sc:'smooth',ss:5,hd:'blunt',ey:'#3a3010',sq:[[.15,.38,1]],per:1.0}),
 Sn('Eastern Brown Snake','Elapids','solid',['#8a5a34','#b88a58'],{sc:'smooth',ss:5,hd:'oval',ey:'#4a3018',hm:'cap',hmc:'#4a2a14'}),
 Sn('Death Adder','Elapids','bands',['#a86a3a','#5a3418','#d8a068'],{sc:'keel',ss:7,hd:'viper',ey:'#c89a30',pu:'slit',sq:[[.1,.3,1]],per:1.1}),
 Sn('Eastern Coral Snake','Elapids','coral',['#d6262f','#14141a','#f4d83a'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',hc:'#14141a',per:1.2,gl:.28}),
 Sn('Sonoran Coral Snake','Elapids','coral',['#e03a2a','#101014','#f6f0c8'],{sc:'smooth',ss:4,hd:'oval',ey:'#101014',hc:'#101014',per:1.1,gl:.28}),
 Sn('Banded Krait','Elapids','bands',['#14141a','#f2d838'],{sc:'smooth',ss:5,hd:'oval',ey:'#14141a',sq:[[.5,.5,1]],per:1.0}),
 Sn('Blue Krait','Elapids','bands',['#1c2430','#e8ecf0'],{sc:'smooth',ss:4,hd:'oval',ey:'#101418',sq:[[.55,.25,1]],per:1.1,gl:.28}),
 Sn('Mulga Snake','Elapids','speckle',['#5a4a34','#8a7852','#2a2014'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2218'}),
 Sn('Red-bellied Black','Elapids','stripes',['#16161c','#c82a28','#7a1010'],{sc:'smooth',ss:5,hd:'oval',ey:'#14141a',fl:'#c82a28',gl:.3,ys:[]}),
 Sn('Cape Coral Cobra','Elapids','bands',['#d8785a','#2a1a14'],{sc:'smooth',ss:5,hd:'oval',ey:'#2a1a14',hood:1,hoc:'#d8785a',sq:[[.6,.12,1]],per:1.0}),
 Sn('Philippine Cobra','Elapids','solid',['#8a7a4a','#b8a870'],{sc:'smooth',ss:5,hd:'oval',ey:'#5a4a20',hood:1,hoc:'#9a8a58',hm:'spec',hmc:'#fff4d0'}),
 Sn('Western Coral Snake','Elapids','coral',['#d8382a','#12121a','#f0e87a'],{sc:'smooth',ss:4,hd:'oval',ey:'#12121a',hc:'#12121a',per:.95,gl:.3}),
 Sn('Banded Sea Krait','Elapids','bands',['#7a98b8','#1c2230'],{sc:'smooth',ss:4,hd:'sea',ey:'#14181c',sq:[[.45,.4,1]],per:1.1,gl:.26}),
/* Colubrids & Kings (26) */
 Sn('California Kingsnake','Colubrids','bands',['#1c1814','#f2ecd8'],{sc:'smooth',ss:4,hd:'oval',ey:'#14100a',sq:[[.55,.28,1]],per:1.0,gl:.32}),
 Sn('Speckled Kingsnake','Colubrids','speckle',['#14120e','#e6d680','#f4ecb0'],{sc:'smooth',ss:4,hd:'oval',ey:'#14100a',gl:.34}),
 Sn('Milk Snake','Colubrids','coral',['#d6402a','#14141a','#f2e8c0'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',hc:'#d6402a',hm:'cap',hmc:'#14141a',gl:.26}),
 Sn('Scarlet Kingsnake','Colubrids','coral',['#d03a30','#14141a','#f6e068'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',hm:'nose',hmc:'#14141a',per:1.0,gl:.28}),
 Sn('Gray-banded Kingsnake','Colubrids','bands',['#8a8a8e','#e0702a','#14141a'],{sc:'smooth',ss:4,hd:'oval',ey:'#2a2a2a',sq:[[.3,.18,1],[.15,.04,2],[.48,.04,2]],per:1.2}),
 Sn('Mexican Black Kingsnake','Colubrids','solid',['#14141a','#30303a'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',gl:.4}),
 Sn('Prairie Kingsnake','Colubrids','blotch',['#a89a78','#5a4a30','#3a2e1a'],{sc:'smooth',ss:5,hd:'oval',ey:'#3a2e1a',hm:'stripe',hmc:'#3a2e1a'}),
 Sn('Mole Kingsnake','Colubrids','speckle',['#7a6a4a','#c8b888','#3a2e1a'],{sc:'smooth',ss:5,hd:'oval',ey:'#2a2010'}),
 Sn('Eastern Indigo','Colubrids','solid',['#181826','#30304a'],{sc:'smooth',ss:4,hd:'blunt',ey:'#14141a',hc:'#a83a28',ir:5,gl:.4}),
 Sn('Gopher Snake','Colubrids','saddle',['#c8aa68','#5a4220','#e8d49a'],{sc:'keel',ss:6,hd:'oval',ey:'#7a5a20',hm:'stripe',hmc:'#4a3418',per:1.3}),
 Sn('Bullsnake','Colubrids','saddle',['#d8c078','#7a5018','#f2e2a8'],{sc:'keel',ss:6,hd:'blunt',ey:'#9a7a20',hm:'v',hmc:'#5a3a10',per:1.4}),
 Sn('Pine Snake','Colubrids','blotch',['#d8d0b8','#4a3a2a','#8a7a60'],{sc:'keel',ss:6,hd:'hog',ey:'#4a3a24',per:1.4}),
 Sn('Black Rat Snake','Colubrids','blotch',['#1a1a20','#4a4a54','#2a2a32'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2a2a',hm:'nose',hmc:'#e8e8e0',gl:.3,per:1.3}),
 Sn('Texas Rat Snake','Colubrids','blotch',['#d8b068','#5a3a1c','#8a5a28'],{sc:'keel',ss:6,hd:'oval',ey:'#8a6020',hm:'stripe',hmc:'#4a2e12',per:1.3}),
 Sn('Everglades Rat Snake','Colubrids','stripes',['#e8802a','#6a2a10','#f2b868'],{sc:'keel',ss:5,hd:'oval',ey:'#8a4a18',ys:[[.5,.12,1],[.3,.08,1],[.7,.08,1]]}),
 Sn('Yellow Rat Snake','Colubrids','stripes',['#d8c038','#5a4a18','#f2e48a'],{sc:'keel',ss:5,hd:'oval',ey:'#8a7a20',ys:[[.3,.1,1],[.7,.1,1]]}),
 Sn('Fox Snake','Colubrids','blotch',['#c8a45a','#5a3a1a','#8a5a28'],{sc:'keel',ss:6,hd:'oval',ey:'#7a5a20',hc:'#b8683a',per:1.4}),
 Sn('Western Hognose','Colubrids','blotch',['#c8a868','#5a4a30','#8a7048'],{sc:'keel',ss:6,hd:'hog',ey:'#4a3a24',hm:'band',hmc:'#4a3a28',per:1.3}),
 Sn('Eastern Hognose','Colubrids','blotch',['#a8803a','#3a2410','#d8b868'],{sc:'keel',ss:6,hd:'hog',ey:'#5a3a18',hm:'v',hmc:'#3a2410',per:1.3}),
 Sn('Black Racer','Colubrids','solid',['#14161a','#30343c'],{sc:'smooth',ss:4,hd:'oval',ey:'#14161a',hm:'collar',hmc:'#f4f4f0',gl:.36}),
 Sn('Coachwhip','Colubrids','ladder',['#6a4a30','#c8a070','#2a1a10'],{sc:'smooth',ss:4,hd:'narrow',ey:'#4a3018',per:.8,hc:'#3a2616'}),
 Sn('Boomslang','Colubrids','solid',['#5aa830','#a8d860'],{sc:'keel',ss:5,hd:'blunt',ey:'#4ac038',gl:.26,hm:'none'}),
 Sn('Green Vine Snake','Colubrids','solid',['#6ab038','#a8d868'],{sc:'smooth',ss:4,hd:'narrow',ey:'#d8b830',pu:'oval',gl:.24}),
 Sn('Twig Snake','Colubrids','solid',['#8a7a5a','#b8a888'],{sc:'smooth',ss:3,hd:'narrow',ey:'#c8a828',pu:'oval',hm:'stripe',hmc:'#4a3a24'}),
 Sn('Mangrove Snake','Colubrids','bands',['#14141a','#e8c838'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',sq:[[.5,.2,1]],per:.9,gl:.34}),
 Sn('Golden Flying Snake','Colubrids','ladder',['#2a8a3a','#14140f','#e0a838'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',per:.9,fl:'#e0a838',gl:.3}),
/* Corn Snakes (24) */
 Sn('Classic Corn','Corn Snakes','blotch',['#e8802a','#c82a1a','#14120e'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',hm:'v',hmc:'#c82a1a',per:1.2}),
 Sn('Amelanistic Corn','Corn Snakes','blotch',['#f2a838','#e83a2a','#f8d8a0'],{sc:'keel',ss:5,hd:'oval',ey:'#d8303a',hm:'v',hmc:'#e83a2a',per:1.2}),
 Sn('Snow Corn','Corn Snakes','blotch',['#f6f0f0','#f4b8c0','#ffd8dc'],{sc:'smooth',ss:5,hd:'oval',ey:'#e03a48',per:1.2,tg:'#f090a0'}),
 Sn('Anerythristic Corn','Corn Snakes','blotch',['#8a8a8c','#3a3a40','#14141a'],{sc:'keel',ss:5,hd:'oval',ey:'#c8a030',hm:'v',hmc:'#14141a',per:1.2}),
 Sn('Lavender Corn','Corn Snakes','blotch',['#b8a8c0','#7a5a8a','#4a3858'],{sc:'keel',ss:5,hd:'oval',ey:'#8a5a6a',per:1.2}),
 Sn('Okeetee Corn','Corn Snakes','blotch',['#e8762a','#c0281a','#101010'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',hm:'v',hmc:'#c0281a',per:1.1}),
 Sn('Miami Corn','Corn Snakes','blotch',['#a8a8a8','#d83a28','#3a3a3a'],{sc:'keel',ss:5,hd:'oval',ey:'#3a2a1a',hm:'v',hmc:'#d83a28',per:1.2}),
 Sn('Candy Cane Corn','Corn Snakes','bands',['#f6f2ee','#e83a38'],{sc:'smooth',ss:5,hd:'oval',ey:'#e03a48',sq:[[.1,.3,1]],per:.9}),
 Sn('Motley Corn','Corn Snakes','stripes',['#e8802a','#c82a1a','#f2b868'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',ys:[[.3,.14,1],[.5,.1,2],[.7,.14,1]]}),
 Sn('Striped Corn','Corn Snakes','stripes',['#d8761a','#6a2a0c','#f4a858'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',ys:[[.5,.26,1]]}),
 Sn('Ghost Corn','Corn Snakes','blotch',['#c8b8b0','#a8788a','#8a6a7a'],{sc:'keel',ss:5,hd:'oval',ey:'#6a4050',per:1.2}),
 Sn('Butter Corn','Corn Snakes','blotch',['#f0d058','#e89a28','#fff0a0'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',per:1.2}),
 Sn('Opal Corn','Corn Snakes','blotch',['#e8c0d0','#b8909e','#f4dce4'],{sc:'keel',ss:5,hd:'oval',ey:'#7a4a58',per:1.2}),
 Sn('Sunkissed Corn','Corn Snakes','speckle',['#f0a030','#c8501a','#ffd070'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',gl:.24}),
 Sn('Lava Corn','Corn Snakes','blotch',['#d84a28','#7a1a0c','#f08a50'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',per:1.2,gl:.22}),
 Sn('Blizzard Corn','Corn Snakes','solid',['#f6f6fa','#e8e8f0'],{sc:'smooth',ss:5,hd:'oval',ey:'#2a2a3a',gl:.3,tg:'#f090a0'}),
 Sn('Charcoal Corn','Corn Snakes','blotch',['#6a6a6e','#2a2a2e','#4a4a50'],{sc:'keel',ss:5,hd:'oval',ey:'#6a5a30',per:1.2}),
 Sn('Caramel Corn','Corn Snakes','blotch',['#d8a050','#a8601c','#f0c880'],{sc:'keel',ss:5,hd:'oval',ey:'#3a2410',per:1.2}),
 Sn('Creamsicle Corn','Corn Snakes','bands',['#f6d0a0','#f08a38'],{sc:'smooth',ss:5,hd:'oval',ey:'#e03a48',sq:[[.2,.4,1]],per:1.1}),
 Sn('Diffused Corn','Corn Snakes','solid',['#c8782a','#e8a050'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10'}),
 Sn('Hypo Corn','Corn Snakes','blotch',['#e8b898','#d86a50','#f4d8c0'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',per:1.2}),
 Sn('Kisatchie Corn','Corn Snakes','blotch',['#c8b8a0','#8a6a48','#3a2a1a'],{sc:'keel',ss:5,hd:'oval',ey:'#4a3a24',per:1.3}),
 Sn('Pewter Corn','Corn Snakes','blotch',['#9a9ea6','#5a5e68','#2e3038'],{sc:'keel',ss:5,hd:'oval',ey:'#4a4a4a',per:1.2}),
 Sn('Tessera Corn','Corn Snakes','ladder',['#d8802a','#4a2a14','#f0b068'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',per:1.0}),
/* Garter & Water (18) */
 Sn('Common Garter','Water Snakes','stripes',['#2a3a22','#e8d838','#8aa850'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2218',ys:[[.5,.12,1],[.2,.07,1],[.8,.07,1]]}),
 Sn('Red-sided Garter','Water Snakes','stripes',['#2a2a1e','#e8c838','#d83a28'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2218',ys:[[.5,.1,1],[.3,.12,2],[.7,.12,2]]}),
 Sn('Checkered Garter','Water Snakes','checker',['#6a6a50','#2a2a22'],{sc:'keel',ss:5,hd:'oval',ey:'#3a3020',hm:'stripe',hmc:'#d8d8a0'}),
 Sn('Ribbon Snake','Water Snakes','stripes',['#1c1c1a','#e8e0a0','#c8c070'],{sc:'smooth',ss:4,hd:'narrow',ey:'#2a2218',ys:[[.18,.1,1],[.82,.1,1]],per:1.2}),
 Sn('Plains Garter','Water Snakes','stripes',['#5a5a3a','#e8c038','#d8d8a8'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2218',ys:[[.5,.1,1],[.2,.08,2],[.8,.08,2]]}),
 Sn('Blue-striped Garter','Water Snakes','stripes',['#16161a','#4aa8e8','#f2d84a'],{sc:'keel',ss:5,hd:'oval',ey:'#14141a',ys:[[.3,.12,1],[.7,.12,1],[.5,.06,2]]}),
 Sn('San Francisco Garter','Water Snakes','stripes',['#1a1a1e','#d83a28','#3a98d8'],{sc:'smooth',ss:5,hd:'oval',ey:'#14141a',ys:[[.5,.2,1],[.25,.14,2],[.75,.14,2]],gl:.3}),
 Sn('Butlers Garter','Water Snakes','stripes',['#2a2a22','#e8d848','#b8b090'],{sc:'keel',ss:5,hd:'blunt',ey:'#2a2218',ys:[[.5,.1,1]]}),
 Sn('Northern Water Snake','Water Snakes','cross',['#8a7a58','#3a2a18','#2a2010'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2218',per:1.1}),
 Sn('Diamondback Water Snake','Water Snakes','chain',['#8a7a44','#2a2208','#c8b878'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2218',per:1.2}),
 Sn('Banded Water Snake','Water Snakes','bands',['#8a5a2a','#3a2410'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2218',sq:[[.2,.3,1]],per:1.1}),
 Sn('Brown Water Snake','Water Snakes','blotch',['#7a5a3a','#3a2a18','#2a1c10'],{sc:'keel',ss:6,hd:'blunt',ey:'#2a2218',per:1.2}),
 Sn('Queen Snake','Water Snakes','stripes',['#5a5a3a','#e8e8b0','#c0c088'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2218',ys:[[.82,.16,1],[.5,.05,2]]}),
 Sn('Dice Snake','Water Snakes','checker',['#7a8a6a','#2a3a22'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2a20',hm:'v',hmc:'#2a3a22'}),
 Sn('Grass Snake','Water Snakes','solid',['#5a7a3a','#8aaa5a'],{sc:'keel',ss:5,hd:'oval',ey:'#c8a028',hm:'collar',hmc:'#f2e068'}),
 Sn('Smooth Snake','Water Snakes','spots',['#9a8a6a','#4a3a24','#c8b890'],{sc:'smooth',ss:4,hd:'oval',ey:'#c88a30',hm:'mask',hmc:'#3a2a18'}),
 Sn('Viperine Snake','Water Snakes','zigzag',['#8a8a70','#2a2a1e','#d0d0b0'],{sc:'keel',ss:6,hd:'viper',ey:'#c8a838',hm:'v',hmc:'#2a2a1e',per:1.0}),
 Sn('Tentacled Snake','Water Snakes','speckle',['#8a7a5a','#3a2e1a','#c0b080'],{sc:'keel',ss:6,hd:'sea',ey:'#2a2218',hm:'stripe',hmc:'#3a2e1a'}),
/* Sea & Exotic (18) */
 Sn('Yellow-bellied Sea Snake','Sea & Exotic','bands',['#1c1c22','#f2d838'],{sc:'smooth',ss:4,hd:'sea',ey:'#14141a',sq:[[0,.5,1]],fl:'#f2d838',per:2.4,gl:.28}),
 Sn('Turtle-headed Sea Snake','Sea & Exotic','bands',['#c8d4d8','#1c2a34'],{sc:'smooth',ss:4,hd:'sea',ey:'#14181c',sq:[[.3,.32,1]],per:.9}),
 Sn('Olive Sea Snake','Sea & Exotic','solid',['#6a7a44','#98a868'],{sc:'smooth',ss:4,hd:'sea',ey:'#2a2a18',gl:.26}),
 Sn('Elephant Trunk Snake','Sea & Exotic','solid',['#6a6a70','#9a9aa2'],{sc:'large',ss:10,hd:'blunt',ey:'#2a2a2e',hs:false}),
 Sn('File Snake','Sea & Exotic','mosaic',['#8a8a82','#b8b8aa','#6a6a60','#a0a090'],{sc:'mesh',ss:9,hd:'blunt',ey:'#2a2a20'}),
 Sn('Rough Green Snake','Sea & Exotic','solid',['#68b838','#a0d870'],{sc:'keel',ss:4,hd:'narrow',ey:'#c8a028',pu:'round',gl:.2}),
 Sn('Ringneck Snake','Sea & Exotic','solid',['#4a4e56','#6a6e78'],{sc:'smooth',ss:4,hd:'oval',ey:'#14141a',hm:'collar',hmc:'#f0c838',fl:'#e8a030',gl:.3}),
 Sn('Shield-tail Snake','Sea & Exotic','speckle',['#5a3a2a','#c89a68','#2a1a10'],{sc:'gran',ss:4,hd:'blunt',ey:'#14100a'}),
 Sn('Pipe Snake','Sea & Exotic','bands',['#c8301c','#14141a'],{sc:'smooth',ss:4,hd:'blunt',ey:'#14141a',sq:[[.55,.2,1]],per:1.2,gl:.3}),
 Sn('Wolf Snake','Sea & Exotic','bands',['#3a2e22','#e8dcc0'],{sc:'smooth',ss:4,hd:'oval',ey:'#14100a',sq:[[.7,.14,1]],per:.8}),
 Sn('Asian Vine Snake','Sea & Exotic','stripes',['#a8c858','#f4f0c0','#5a8a28'],{sc:'smooth',ss:4,hd:'narrow',ey:'#e0c030',pu:'oval',ys:[[.15,.1,1],[.85,.1,1]]}),
 Sn('Blind Snake','Sea & Exotic','solid',['#4a3a34','#6a5a50'],{sc:'gran',ss:3,hd:'round',ey:'#14100a',pu:'round',hs:false,gl:.26}),
 Sn('Emerald Sea Krait','Sea & Exotic','bands',['#2aa88a','#14202a'],{sc:'smooth',ss:4,hd:'sea',ey:'#101418',sq:[[.4,.3,1]],per:1.0}),
 Sn('Bluff Pipe Snake','Sea & Exotic','speckle',['#3a2e28','#8a6a50','#14100a'],{sc:'plate',ss:6,hd:'blunt',ey:'#14100a'}),
 Sn('Keeled Slug Eater','Sea & Exotic','spots',['#c8a878','#3a2a18','#f0dcb0'],{sc:'keel',ss:5,hd:'round',ey:'#2a1a10',hs:false}),
 Sn('Egg-eating Snake','Sea & Exotic','chevron',['#a89870','#4a3a22','#e0d0a0'],{sc:'keel',ss:5,hd:'oval',ey:'#2a2018',per:1.0}),
 Sn('Sharp-nosed Snake','Sea & Exotic','stripes',['#b8c8a8','#d84a28','#3a4a2a'],{sc:'smooth',ss:4,hd:'narrow',ey:'#c8c040',pu:'oval',ys:[[.5,.12,1]]}),
 Sn('Tree Boa Scarlet','Sea & Exotic','speckle',['#d8402a','#f8a888','#7a1a0c'],{sc:'gran',ss:4,hd:'python',ey:'#e8d030',pu:'slit',gl:.24}),
/* Rare Morphs (20) */
 Sn('Leucistic Rat Snake','Rare Morphs','solid',['#f6f6f8','#e8e8ee'],{sc:'keel',ss:5,hd:'oval',ey:'#4a7ac8',gl:.3,tg:'#f090a0'}),
 Sn('Melanistic Garter','Rare Morphs','solid',['#101012','#24242a'],{sc:'keel',ss:5,hd:'oval',ey:'#4a3a18',gl:.34}),
 Sn('Axanthic Corn','Rare Morphs','blotch',['#8a8e96','#c8ccd4','#3a3e46'],{sc:'keel',ss:5,hd:'oval',ey:'#3a3a3a',per:1.2}),
 Sn('Piebald King','Rare Morphs','patch',['#e8e2d8','#2a1e14','#c8b890'],{sc:'smooth',ss:4,hd:'oval',ey:'#2a1e14',gl:.26}),
 Sn('Albino Cobra','Rare Morphs','solid',['#f6ecc8','#e8d8a0'],{sc:'smooth',ss:5,hd:'oval',ey:'#e03a48',hood:1,hoc:'#f6ecc8',hm:'spec',hmc:'#e8b0a0',tg:'#f090a0'}),
 Sn('Platinum Python','Rare Morphs','rosette',['#d0d4dc','#8a90a0','#f4f6fa'],{sc:'smooth',ss:5,hd:'python',ey:'#8a90a0',ir:2,per:1.3}),
 Sn('Golden Anaconda','Rare Morphs','blotch',['#f0c438','#a86a08','#fff0a0'],{sc:'keel',ss:6,hd:'python',ey:'#d86a20',per:1.5,gl:.24}),
 Sn('Blue Indigo','Rare Morphs','solid',['#1a2a6a','#4a64b8'],{sc:'smooth',ss:4,hd:'blunt',ey:'#101428',ir:5,gl:.4}),
 Sn('Paradox Corn','Rare Morphs','patch',['#e88a2a','#f6f0e4','#c82a1a'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10'}),
 Sn('Chocolate Python','Rare Morphs','rosette',['#4a2a18','#8a5a38','#2a1408'],{sc:'smooth',ss:5,hd:'python',ey:'#5a3a20',per:1.3}),
 Sn('Bloodred Python','Rare Morphs','solid',['#a82418','#d8503a'],{sc:'keel',ss:6,hd:'blunt',ey:'#e0402a',gl:.28}),
 Sn('Ivory Boa','Rare Morphs','solid',['#f2ead0','#e6dcb8'],{sc:'keel',ss:6,hd:'python',ey:'#3a3a3a',gl:.22}),
 Sn('Sable Python','Rare Morphs','solid',['#2a1a12','#4a3224'],{sc:'smooth',ss:5,hd:'python',ey:'#4a3018',gl:.3}),
 Sn('Super Pastel Corn','Rare Morphs','blotch',['#f2c860','#f0782a','#fff0b0'],{sc:'keel',ss:5,hd:'oval',ey:'#2a1a10',per:1.2}),
 Sn('Mojave Python','Rare Morphs','rosette',['#8a7a38','#d8c060','#4a3e18'],{sc:'smooth',ss:5,hd:'python',ey:'#4a4018',per:1.3}),
 Sn('Spider Ball Python','Rare Morphs','rosette',['#6a4a28','#d89a48','#2a1a0a'],{sc:'gran',ss:4,hd:'python',ey:'#4a3018',per:1.0,hm:'stripe',hmc:'#d89a48'}),
 Sn('Clown Ball Python','Rare Morphs','patch',['#d89a48','#2a1a0a','#f4d090'],{sc:'smooth',ss:5,hd:'python',ey:'#4a3018'}),
 Sn('Sunglow Boa','Rare Morphs','saddle',['#f2c070','#e8602a','#ffe4a8'],{sc:'smooth',ss:5,hd:'blunt',ey:'#e03a28',ir:2,gl:.26}),
 Sn('Lavender Albino Python','Rare Morphs','blotch',['#d8b8e0','#a07ab0','#f0dff4'],{sc:'keel',ss:6,hd:'python',ey:'#d83a60',per:1.5}),
 Sn('Zebra Boa','Rare Morphs','bands',['#f2f2f0','#14141a'],{sc:'smooth',ss:5,hd:'blunt',ey:'#2a2a2a',sq:[[.1,.3,1]],per:.8,gl:.3}),
/* Cartoon (20) */
 Sn('Sunny Smile','Cartoon','solid',['#ffd23a','#fff2a0'],{sc:'none',hd:'round',pu:'toon',ey:'#fff',hm:'smile',gl:.34,fl:'#f0a018'}),
 Sn('Bubblegum Pal','Cartoon','polka',['#ff8ac8','#ffd0ea'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:.9,gl:.3,fl:'#e060a8'}),
 Sn('Candy Cane Snake','Cartoon','candy',['#ffffff','#ff3d6a'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:.8,gl:.3}),
 Sn('Rainbow Pal','Cartoon','rainbow',['#ff4d4d'],{sc:'none',hd:'round',pu:'toon',hm:'smile',an:.5,gl:.26,hc:'#ffb040'}),
 Sn('Checkers','Cartoon','checker',['#ffffff','#2a2a34'],{sc:'none',hd:'round',pu:'toon',hm:'smile',hc:'#ffffff',gl:.2}),
 Sn('Lovely Hearts','Cartoon','hearts',['#ff9ab8','#e02a5a'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:.9,gl:.3}),
 Sn('Starlight Pal','Cartoon','stars',['#2a2a7a','#6a8aff','#ffe27a'],{sc:'none',hd:'round',pu:'toon',hm:'smile',hc:'#3a3a9a',spk:1}),
 Sn('Minty','Cartoon','stripes',['#a8f0d0','#ffffff','#5ad8a8'],{sc:'none',hd:'round',pu:'toon',hm:'smile',ys:[[.3,.14,1],[.7,.14,1]],gl:.3}),
 Sn('Grape Soda','Cartoon','wave',['#8a4ad8','#b88af0','#6a2ab8'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:1.0,gl:.3}),
 Sn('Pumpkin Patch','Cartoon','bands',['#f08a1a','#8a4a08'],{sc:'none',hd:'round',pu:'toon',hm:'smile',sq:[[.45,.1,1]],per:.8,acc:'sprout',ac:'#4fc04a',gl:.3}),
 Sn('Cow Print','Cartoon','patch',['#fafafa','#1a1a1e'],{sc:'none',hd:'round',pu:'toon',hm:'smile',acc:'ears',ac:'#ffb3c6',gl:.2}),
 Sn('Panda Pal','Cartoon','bands',['#fafafa','#1a1a1e'],{sc:'none',hd:'round',pu:'toon',hm:'smile',sq:[[.5,.5,1]],per:1.6,acc:'ears',ac:'#1a1a1e',gl:.24}),
 Sn('Froggy','Cartoon','dotsw',['#4ac838','#c8f070','#2a8a1c'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:.8,gl:.3}),
 Sn('Bumble Snake','Cartoon','bands',['#ffd23a','#1a1a1e'],{sc:'none',hd:'round',pu:'toon',hm:'smile',sq:[[.5,.5,1]],per:.9,acc:'antenna',ac:'#1a1a1e'}),
 Sn('Watermelon Slice','Cartoon','stripes',['#ff4a5a','#2a9a3a','#fff0c0'],{sc:'none',hd:'round',pu:'toon',hm:'smile',ys:[[.08,.2,1],[.92,.2,1]],gl:.28}),
 Sn('Lava Lamp','Cartoon','blobs',['#ff4a8a','#ffb02a','#ff6ad0'],{sc:'none',hd:'round',pu:'toon',hm:'smile',gl:.3}),
 Sn('Cotton Candy','Cartoon','wave',['#ffb3dd','#b3e5ff','#fff'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:1.2,gl:.3}),
 Sn('Birthday Bash','Cartoon','polka',['#4a9aff','#ffd23a'],{sc:'none',hd:'round',pu:'toon',hm:'smile',per:.8,acc:'cone',ac:'#ff4fa0'}),
 Sn('Snowman Snake','Cartoon','bands',['#f4faff','#2a6ad0'],{sc:'none',hd:'round',pu:'toon',hm:'smile',sq:[[.7,.2,1]],per:1.2,hc:'#f4faff',acc:'tophat',ac:'#2a6ad0'}),
 Sn('Sleepy Ghost','Cartoon','solid',['#eef2ff','#c8d4ff'],{sc:'none',hd:'round',pu:'toon',hm:'smile',gl:.4,hc:'#f4f6ff'}),
/* Fantasy & Animated (30) */
 Sn('Lava Serpent','Fantasy','lava',['#1a0a08','#ff6a1a','#ffe27a'],{sc:'large',ss:8,hd:'viper',ey:'#ffb02a',pu:'glow',an:.6,horns:'#3a1a10',spk:1,tg:'#ff8a1a'}),
 Sn('Storm Eel','Fantasy','electric',['#0c1a3a','#4ad0ff','#ffffff'],{sc:'smooth',ss:5,hd:'oval',ey:'#8ae8ff',pu:'glow',an:1.2,spk:1}),
 Sn('Ice Wyrm','Fantasy','ice',['#bfe6ff','#6fb0e8'],{sc:'mesh',ss:9,hd:'viper',ey:'#e8faff',pu:'glow',horns:'#e8f8ff',tg:'#8ad0ff',spk:1}),
 Sn('Galaxy Serpent','Fantasy','stars',['#140a38','#7a3ad8','#ffe27a'],{sc:'none',hd:'oval',ey:'#c8a0ff',pu:'glow',an:.3,spk:1,acc:'halo'}),
 Sn('Rainbow Wyrm','Fantasy','rainbow',['#ff4d4d'],{sc:'mesh',ss:9,hd:'python',ey:'#ffffff',pu:'glow',an:.9,spk:1,acc:'crown'}),
 Sn('Gold Basilisk','Fantasy','solid',['#d8a018','#ffe27a'],{sc:'mesh',ss:9,hd:'viper',ey:'#e03a28',pu:'slit',gl:.4,acc:'crown',tg:'#8a1a10'}),
 Sn('Jade Dragon','Fantasy','mosaic',['#1a7a4a','#2ac878','#0e5a34','#4ae8a0'],{sc:'large',ss:9,hd:'python',ey:'#ffd23a',pu:'slit',horns:'#e8f4d8'}),
 Sn('Crystal Python','Fantasy','ice',['#e8c8ff','#a870e0'],{sc:'mesh',ss:10,hd:'python',ey:'#fff',pu:'glow',spk:1,ir:3}),
 Sn('Shadow Viper','Fantasy','solid',['#1a1030','#3a2a6a'],{sc:'keel',ss:6,hd:'viper',ey:'#d070ff',pu:'glow',gl:.3,tg:'#a040e0',acc:'flame',ac:'#7a3ad8'}),
 Sn('Neon Cobra','Fantasy','stripes',['#10101a','#2aff9a','#ff2aa0'],{sc:'smooth',ss:5,hd:'oval',ey:'#2aff9a',pu:'glow',hood:1,hoc:'#10101a',hm:'spec',hmc:'#2aff9a',ys:[[.5,.1,1],[.22,.06,2],[.78,.06,2]]}),
 Sn('Cyber Snake','Fantasy','circuit',['#0a1420','#2ae8ff','#ff2a8a'],{sc:'plate',ss:7,hd:'oval',ey:'#2ae8ff',pu:'glow',an:.5,spk:1,acc:'antenna',ac:'#2ae8ff'}),
 Sn('Toxic Slime','Fantasy','blobs',['#2a5a10','#8aff2a','#c8ff6a'],{sc:'gran',ss:5,hd:'oval',ey:'#c8ff2a',pu:'glow',an:.4,tg:'#8aff2a'}),
 Sn('Blood Moon Adder','Fantasy','zigzag',['#2a0a14','#c01a3a','#ff6a8a'],{sc:'keel',ss:6,hd:'viper',ey:'#ff2a4a',pu:'slit',horns:'#e8d0c8',per:1.0}),
 Sn('Thunder Mamba','Fantasy','electric',['#2a2a3a','#ffe14a','#ffffff'],{sc:'smooth',ss:5,hd:'narrow',ey:'#ffe14a',pu:'glow',an:1.4,spk:1}),
 Sn('Aurora Serpent','Fantasy','rainbow',['#35f0a0'],{sc:'smooth',ss:5,hd:'oval',ey:'#c8fff0',pu:'glow',an:.4,ir:2,spk:1,acc:'halo',gl:.3}),
 Sn('Magma Boa','Fantasy','lava',['#2a1008','#ff4a0a','#ffd24a'],{sc:'large',ss:9,hd:'blunt',ey:'#ffd24a',pu:'glow',an:.5,tg:'#ff6a1a'}),
 Sn('Phantom Wyrm','Fantasy','wave',['#c8d4ff','#e8f0ff','#8a9ae0'],{sc:'smooth',ss:5,hd:'oval',ey:'#6a8aff',pu:'glow',gl:.4,spk:1,acc:'halo',per:1.5}),
 Sn('Obsidian Fang','Fantasy','solid',['#0a0a10','#2a2a3a'],{sc:'mesh',ss:9,hd:'viper',ey:'#ff3a3a',pu:'slit',gl:.46,horns:'#3a3a4a'}),
 Sn('Solar Flare Cobra','Fantasy','flame',['#a81a08','#ff7a1a','#ffe27a'],{sc:'smooth',ss:5,hd:'oval',ey:'#fff2a0',pu:'glow',hood:1,hoc:'#ff7a1a',hm:'spec',hmc:'#ffe27a',per:.9,acc:'flame'}),
 Sn('Frost Cobra','Fantasy','ice',['#d0ecff','#80b8e8'],{sc:'smooth',ss:5,hd:'oval',ey:'#2a6ae8',pu:'glow',hood:1,hoc:'#a8d4f4',hm:'spec',hmc:'#ffffff',spk:1}),
 Sn('Vaporwave Viper','Fantasy','checker',['#ff7ad0','#7ae8ff'],{sc:'none',hd:'viper',ey:'#2a1a5a',pu:'slit',hc:'#ff7ad0',gl:.3}),
 Sn('Dragon Wyrm','Fantasy','mosaic',['#8a1a1a','#d83a28','#5a0a0a','#ff7a3a'],{sc:'large',ss:9,hd:'python',ey:'#ffd23a',pu:'slit',horns:'#e8d8b0',acc:'spikes',ac:'#f2e6c9',tg:'#ff6a1a'}),
 Sn('Bone Serpent','Fantasy','bones',['#1a1814','#efe6d2','#8a8470'],{sc:'none',hd:'oval',ey:'#7aff8a',pu:'glow',hc:'#efe6d2',hm:'stripe',hmc:'#8a8470',hs:false,per:.6}),
 Sn('Steampunk Brass','Fantasy','gold',['#9a6a28','#d8a850'],{sc:'plate',ss:8,hd:'blunt',ey:'#ffd24a',pu:'glow',gl:.34,acc:'visor',ac:'#3a2a14'}),
 Sn('Pixel Snake','Fantasy','pixel',['#3aa83a','#2a8a2a','#14501a'],{sc:'none',hd:'round',pu:'toon',hc:'#3aa83a',hs:false,hm:'none'}),
 Sn('Holo Foil','Fantasy','rainbow',['#ff4d4d'],{sc:'mesh',ss:8,hd:'viper',ey:'#ffffff',pu:'glow',an:1.0,ir:1,gl:.4,spk:1}),
 Sn('Starforged','Fantasy','stars',['#2a1a08','#ffb02a','#fff2a0'],{sc:'mesh',ss:9,hd:'python',ey:'#fff2a0',pu:'glow',spk:1,acc:'crown'}),
 Sn('Venom Spitter','Fantasy','blobs',['#14081e','#a02aff','#e08aff'],{sc:'keel',ss:6,hd:'viper',ey:'#e08aff',pu:'glow',an:.3,tg:'#a02aff',acc:'mohawk',ac:'#a02aff'}),
 Sn('Sandstorm Serpent','Fantasy','wave',['#e8c070','#c89a48','#f6e0a0'],{sc:'gran',ss:5,hd:'oval',ey:'#6a3a10',pu:'slit',per:1.2,an:.7,acc:'tiara'}),
 Sn('Ember Drake','Fantasy','flame',['#2a1208','#ff5a1a','#ffc23a'],{sc:'large',ss:8,hd:'viper',ey:'#ffc23a',pu:'slit',per:1.0,horns:'#2a1208',acc:'flame',tg:'#ff6a1a'})
];
PREM_DEFS=PREM_DEFS.concat(SNAKES);

/* ---------- skins ---------- */
/*NEW400-BEGIN*/
/* ================= NEW 400: country flags (130) ================= */
var FW=300,FH=200;
var cK='#141414',cW='#ffffff',cR='#d52b2b',cB='#1f4fb8',cG='#1e9a4a',cY='#f6c928',cO='#f08a1c',cLB='#59b4e8',cDG='#0b7a3a',cNB='#12285e',cMR='#7a1530';
function fcCres(X,cx,cy,r,c,bg,k){X.fillStyle=c;X.beginPath();X.arc(cx,cy,r,0,TAU);X.fill();X.fillStyle=bg;X.beginPath();X.arc(cx+r*(k||.3),cy,r*.8,0,TAU);X.fill();}
function fcStar(X,cx,cy,r,c,n){n=n||5;X.fillStyle=c;X.beginPath();for(var k=0;k<n*2;k++){var a=-Math.PI/2+k*Math.PI/n,rr=k%2?r*(n===5?.382:.52):r;X.lineTo(cx+Math.cos(a)*rr,cy+Math.sin(a)*rr);}X.closePath();X.fill();}
function fcPoly(X,p,c){X.fillStyle=c;X.beginPath();X.moveTo(p[0]*FW,p[1]*FH);for(var k=2;k<p.length;k+=2)X.lineTo(p[k]*FW,p[k+1]*FH);X.closePath();X.fill();}
function fcUJ(X,x,y,w,h){X.save();X.beginPath();X.rect(x,y,w,h);X.clip();X.translate(x,y);X.fillStyle='#012169';X.fillRect(0,0,w,h);
  function ln(c,t){X.strokeStyle=c;X.lineWidth=t;X.beginPath();X.moveTo(0,0);X.lineTo(w,h);X.moveTo(w,0);X.lineTo(0,h);X.stroke();}
  ln('#fff',h*.2);ln('#c8102e',h*.08);X.fillStyle='#fff';X.fillRect(w*.5-h*.165,0,h*.33,h);X.fillRect(0,h*.5-h*.165,w,h*.33);
  X.fillStyle='#c8102e';X.fillRect(w*.5-h*.1,0,h*.2,h);X.fillRect(0,h*.5-h*.1,w,h*.2);X.restore();}
var FOPS={
 h:function(X,a){var n=a.length,k;for(k=0;k<n;k++){X.fillStyle=a[k];X.fillRect(0,k*FH/n,FW,FH/n+.5);}},
 v:function(X,a){var n=a.length,k;for(k=0;k<n;k++){X.fillStyle=a[k];X.fillRect(k*FW/n,0,FW/n+.5,FH);}},
 hw:function(X,w,c){var t=0,s=0,k;for(k=0;k<w.length;k++)s+=w[k];for(k=0;k<w.length;k++){var hh=w[k]/s*FH;X.fillStyle=c[k];X.fillRect(0,t,FW,hh+.5);t+=hh;}},
 vw:function(X,w,c){var t=0,s=0,k;for(k=0;k<w.length;k++)s+=w[k];for(k=0;k<w.length;k++){var ww=w[k]/s*FW;X.fillStyle=c[k];X.fillRect(t,0,ww+.5,FH);t+=ww;}},
 bg:function(X,c){X.fillStyle=c;X.fillRect(0,0,FW,FH);},
 rect:function(X,x,y,w,h,c){X.fillStyle=c;X.fillRect(x*FW,y*FH,w*FW,h*FH);},
 disc:function(X,cx,cy,r,c){X.fillStyle=c;X.beginPath();X.arc(cx*FW,cy*FH,r*FH,0,TAU);X.fill();},
 ring:function(X,cx,cy,r,c,t){X.strokeStyle=c;X.lineWidth=t*FH;X.beginPath();X.arc(cx*FW,cy*FH,r*FH,0,TAU);X.stroke();},
 star:function(X,cx,cy,r,c,n){fcStar(X,cx*FW,cy*FH,r*FH,c,n);},
 hollowStar:function(X,cx,cy,r,c,t){cx*=FW;cy*=FH;r*=FH;X.strokeStyle=c;X.lineWidth=(t||.03)*FH;X.lineJoin='miter';X.beginPath();for(var k=0;k<6;k++){var i=(k*2)%5,a=-Math.PI/2+i*TAU/5;if(k===0)X.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);else X.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);}X.closePath();X.stroke();},
 david:function(X,cx,cy,r,c,t){cx*=FW;cy*=FH;r*=FH;X.strokeStyle=c;X.lineWidth=(t||.032)*FH;X.lineJoin='miter';for(var pass=0;pass<2;pass++){X.beginPath();for(var k=0;k<3;k++){var a=-Math.PI/2+pass*Math.PI+k*TAU/3;if(k===0)X.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);else X.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);}X.closePath();X.stroke();}},
 cres:function(X,cx,cy,r,c,bg,k){fcCres(X,cx*FW,cy*FH,r*FH,c,bg,k);},
 tri:function(X,c,w){fcPoly(X,[0,0,w,.5,0,1],c);},
 cross:function(X,c,cx,t){X.fillStyle=c;X.fillRect(cx*FW-t*FH/2,0,t*FH,FH);X.fillRect(0,FH/2-t*FH/2,FW,t*FH);},
 sal:function(X,c,t){X.strokeStyle=c;X.lineWidth=t*FH;X.beginPath();X.moveTo(0,0);X.lineTo(FW,FH);X.moveTo(FW,0);X.lineTo(0,FH);X.stroke();},
 uj:function(X,x,y,w,h){fcUJ(X,x*FW,y*FH,w*FW,h*FH);},
 poly:function(X,p,c){fcPoly(X,p,c);},
 line:function(X,x1,y1,x2,y2,c,t){X.strokeStyle=c;X.lineWidth=t*FH;X.lineCap='butt';X.beginPath();X.moveTo(x1*FW,y1*FH);X.lineTo(x2*FW,y2*FH);X.stroke();},
 sun:function(X,cx,cy,r,c,n){X.fillStyle=c;X.strokeStyle=c;X.lineWidth=r*FH*.12;X.beginPath();X.arc(cx*FW,cy*FH,r*FH*.52,0,TAU);X.fill();X.beginPath();for(var k=0;k<n;k++){var a=k*TAU/n;X.moveTo(cx*FW+Math.cos(a)*r*FH*.64,cy*FH+Math.sin(a)*r*FH*.64);X.lineTo(cx*FW+Math.cos(a)*r*FH,cy*FH+Math.sin(a)*r*FH);}X.stroke();},
 chakra:function(X,cx,cy,r,c){cx*=FW;cy*=FH;r*=FH;X.strokeStyle=c;X.fillStyle=c;X.lineWidth=r*.13;X.beginPath();X.arc(cx,cy,r*.92,0,TAU);X.stroke();X.beginPath();X.arc(cx,cy,r*.2,0,TAU);X.fill();X.lineWidth=Math.max(1.2,r*.045);X.beginPath();for(var k=0;k<24;k++){var a=k*TAU/24;X.moveTo(cx,cy);X.lineTo(cx+Math.cos(a)*r*.9,cy+Math.sin(a)*r*.9);}X.stroke();for(var k=0;k<24;k++){var a2=(k+.5)*TAU/24;X.beginPath();X.arc(cx+Math.cos(a2)*r*.84,cy+Math.sin(a2)*r*.84,r*.038,0,TAU);X.fill();}},
 grid:function(X,cx,cy,w,h,c,nx,ny,r){for(var i=0;i<ny;i++)for(var j=0;j<nx;j++)fcStar(X,(cx+(j+.5)*w/nx)*FW,(cy+(i+.5)*h/ny)*FH,r*FH,c,5);},
 usstars:function(X,cx,cy,w,h,c){for(var row=0;row<9;row++){var cnt=row%2===0?6:5,yy=(cy+(row+1)*h/10)*FH;for(var j=0;j<cnt;j++){var xx=(cx+(row%2===0?(j+.7):(j+1.2))*w/6.4)*FW;fcStar(X,xx,yy,.026*FH,c,5);}}},
 stripes:function(X,n,c1,c2,x,y,w,h){for(var k=0;k<n;k++){X.fillStyle=k%2?c2:c1;X.fillRect(x*FW,(y+k*h/n)*FH,w*FW,h/n*FH+.5);}},
 shield:function(X,cx,cy,w,h,c,c2){X.fillStyle=c;X.beginPath();X.moveTo((cx-w/2)*FW,(cy-h/2)*FH);X.lineTo((cx+w/2)*FW,(cy-h/2)*FH);X.lineTo((cx+w/2)*FW,cy*FH);X.quadraticCurveTo((cx+w/2)*FW,(cy+h/2)*FH,cx*FW,(cy+h/2)*FH);X.quadraticCurveTo((cx-w/2)*FW,(cy+h/2)*FH,(cx-w/2)*FW,cy*FH);X.closePath();X.fill();if(c2){X.strokeStyle=c2;X.lineWidth=FH*.02;X.stroke();}},
 maple:function(X,cx,cy,r,c){X.save();X.translate(cx*FW,cy*FH);var s=r*FH/1.05;X.scale(s,s);X.fillStyle=c;X.beginPath();var pts=[0,-1.05,-.14,-.65,-.36,-.74,-.28,-.32,-.66,-.58,-.62,-.36,-.98,-.26,-.82,-.04,-.96,.12,-.42,.26,-.48,.48,-.04,.44,-.04,.98,.04,.98,.04,.44,.48,.48,.42,.26,.96,.12,.82,-.04,.98,-.26,.62,-.36,.66,-.58,.28,-.32,.36,-.74,.14,-.65];X.moveTo(pts[0],pts[1]);for(var k=2;k<pts.length;k+=2)X.lineTo(pts[k],pts[k+1]);X.closePath();X.fill();X.restore();},
 chk:function(X,x,y,w,h,c1,c2,n){var s=w*FW/n,k,j;for(k=0;k<n;k++)for(j=0;j<n;j++){X.fillStyle=(k+j)%2?c1:c2;X.fillRect(x*FW+k*s,y*FH+j*s,s+.3,s+.3);}},
 za:function(X){X.fillStyle='#d5322b';X.fillRect(0,0,FW,FH/2);X.fillStyle='#1b3fa0';X.fillRect(0,FH/2,FW,FH/2);
  function y(c,t){X.strokeStyle=c;X.lineWidth=t;X.lineJoin='miter';X.beginPath();X.moveTo(-10,-10);X.lineTo(FW*.4,FH/2);X.lineTo(FW,FH/2);X.moveTo(-10,FH+10);X.lineTo(FW*.4,FH/2);X.stroke();}
  y('#fff',82);y('#1e9a4a',54);fcPoly(X,[0,.19,.28,.5,0,.81],'#f6c928');fcPoly(X,[0,.27,.2,.5,0,.73],cK);},
 tae:function(X,cx,cy,r){var x0=cx*FW,y0=cy*FH,rr=r*FH;X.save();X.translate(x0,y0);X.rotate(.58);X.fillStyle='#cd2e3a';X.beginPath();X.arc(0,0,rr,Math.PI,0);X.fill();X.fillStyle='#0047a0';X.beginPath();X.arc(0,0,rr,0,Math.PI);X.fill();X.fillStyle='#cd2e3a';X.beginPath();X.arc(-rr/2,0,rr/2,0,TAU);X.fill();X.fillStyle='#0047a0';X.beginPath();X.arc(rr/2,0,rr/2,0,TAU);X.fill();X.restore();
  function triBar(ang,bars){X.save();X.translate(x0,y0);X.rotate(ang);X.fillStyle=cK;var bw=rr*1.05,bh=rr*.12,gap=rr*.09;for(var b=0;b<3;b++){var yy=-rr*1.32-b*(bh+gap);if(bars[b]){X.fillRect(-bw/2,yy,bw,bh);}else{X.fillRect(-bw/2,yy,bw*.44,bh);X.fillRect(bw*.06,yy,bw*.44,bh);}}X.restore();}
  triBar(-.98,[1,1,1]);triBar(.98,[0,1,0]);triBar(Math.PI-.98,[0,0,0]);triBar(-Math.PI+.98,[1,0,1]);},
 dband:function(X,c,t,dir){X.strokeStyle=c;X.lineWidth=t*FH;X.beginPath();if(dir){X.moveTo(0,FH);X.lineTo(FW,0);}else{X.moveTo(0,0);X.lineTo(FW,FH);}X.stroke();},
 es:function(X){var cx=.26*FW,cy=.5*FH,s=FH*.17;X.save();X.translate(cx,cy);X.fillStyle='#c8a014';X.fillRect(-s*1.25,-s*.75,s*.24,s*1.55);X.fillRect(s*1.01,-s*.75,s*.24,s*1.55);X.fillStyle='#ad1519';X.beginPath();X.roundRect(-s*.85,-s*.9,s*1.7,s*1.85,s*.4);X.fill();X.fillStyle='#fabd00';X.fillRect(-s*.68,-s*.72,s*.65,s*.72);X.fillRect(0,0,s*.68,s*.72);X.fillStyle='#0039a6';X.beginPath();X.arc(0,0,s*.28,0,TAU);X.fill();X.fillStyle='#c8a014';X.beginPath();X.ellipse(0,-s*1.12,s*.72,s*.32,0,0,TAU);X.fill();X.restore();},
 pt:function(X){var cx=.4*FW,cy=.5*FH,r=.21*FH;X.save();X.translate(cx,cy);X.strokeStyle='#ffd100';X.lineWidth=r*.12;X.beginPath();X.arc(0,0,r,0,TAU);X.stroke();X.beginPath();X.moveTo(-r,0);X.lineTo(r,0);X.moveTo(0,-r);X.lineTo(0,r);X.stroke();X.restore();FOPS.shield(X,.4,.5,.11,.24,'#da291c',cW);FOPS.shield(X,.4,.5,.075,.16,cW);for(var k=0;k<5;k++){var dx=k===1?-.018:(k===2?.018:0),dy=k===3?-.035:(k===4?.035:0);X.fillStyle='#003399';X.beginPath();X.arc(cx+dx*FH,cy+dy*FH,r*.11,0,TAU);X.fill();}},
 br:function(X){FOPS.bg(X,'#009c3b');fcPoly(X,[.5,.11,.88,.5,.5,.89,.12,.5],'#ffdf00');FOPS.disc(X,.5,.5,.24,'#002776');X.save();X.beginPath();X.arc(.5*FW,.5*FH,.24*FH,0,TAU);X.clip();X.strokeStyle='#ffffff';X.lineWidth=.038*FH;X.beginPath();X.arc(.44*FW,.85*FH,.42*FH,-Math.PI*.72,-Math.PI*.28);X.stroke();X.restore();},
 mx:function(X){FOPS.v(X,['#006847',cW,'#ce1126']);X.save();X.translate(.5*FW,.5*FH);X.strokeStyle='#006847';X.lineWidth=.026*FH;X.beginPath();X.arc(0,.03*FH,.15*FH,.2,Math.PI-.2);X.stroke();X.fillStyle='#7a4a24';X.beginPath();X.ellipse(0,-.02*FH,.09*FH,.11*FH,-.2,0,TAU);X.fill();X.fillStyle='#3c8a2e';X.beginPath();X.ellipse(0,.1*FH,.05*FH,.06*FH,0,0,TAU);X.fill();X.restore();},
 sa:function(X){FOPS.bg(X,'#006c35');X.strokeStyle=cW;X.lineCap='round';X.lineWidth=.042*FH;X.beginPath();X.moveTo(.22*FW,.36*FH);X.bezierCurveTo(.36*FW,.26*FH,.56*FW,.42*FH,.78*FW,.34*FH);X.moveTo(.28*FW,.48*FH);X.lineTo(.74*FW,.48*FH);X.stroke();X.lineWidth=.028*FH;X.beginPath();X.moveTo(.24*FW,.68*FH);X.quadraticCurveTo(.5*FW,.74*FH,.78*FW,.64*FH);X.stroke();X.fillStyle=cW;X.fillRect(.74*FW,.61*FH,.02*FH,.09*FH);}
};
var FLAGDEFS=[];
function FD(n,cat,cols,ops){FLAGDEFS.push({n:n,cat:cat,cols:cols,ops:ops});}
var EU='Flags Europe',AS='Flags Asia',AF='Flags Africa',AM='Flags Americas',OC='Flags Oceania';
/* Europe */
FD('France',EU,[cB,cW,cR],[['v',[cB,cW,cR]]]);
FD('Germany',EU,[cK,cR,cY],[['h',[cK,cR,cY]]]);
FD('Italy',EU,[cG,cW,cR],[['v',[cG,cW,cR]]]);
FD('Ireland',EU,[cG,cW,cO],[['v',[cG,cW,cO]]]);
FD('Belgium',EU,[cK,cY,cR],[['v',[cK,cY,cR]]]);
FD('Netherlands',EU,[cR,cW,cB],[['h',[cR,cW,'#21468b']]]);
FD('Luxembourg',EU,[cR,cW,cLB],[['h',[cR,cW,cLB]]]);
FD('Spain',EU,[cR,cY],[['hw',[1,2,1],[cR,cY,cR]],['es']]);
FD('Portugal',EU,[cG,cR,cY],[['vw',[.4,.6],[cDG,cR]],['pt']]);
FD('United Kingdom',EU,[cNB,cR,cW],[['uj',0,0,1,1]]);
FD('Switzerland',EU,[cR,cW],[['bg',cR],['rect',.4,.17,.2,.66,cW],['rect',.29,.4,.42,.2,cW]]);
FD('Austria',EU,[cR,cW],[['h',[cR,cW,cR]]]);
FD('Poland',EU,[cW,cR],[['h',[cW,'#dc143c']]]);
FD('Ukraine',EU,[cB,cY],[['h',['#0057b7','#ffd700']]]);
FD('Russia',EU,[cW,cB,cR],[['h',[cW,'#0039a6','#d52b1e']]]);
FD('Sweden',EU,[cB,cY],[['bg','#006aa7'],['cross','#fecc00',.37,.2]]);
FD('Norway',EU,[cR,cW,cB],[['bg','#ba0c2f'],['cross',cW,.37,.26],['cross','#00205b',.37,.13]]);
FD('Denmark',EU,[cR,cW],[['bg','#c8102e'],['cross',cW,.37,.15]]);
FD('Finland',EU,[cW,cB],[['bg',cW],['cross','#003580',.37,.2]]);
FD('Iceland',EU,[cB,cR,cW],[['bg','#02529c'],['cross',cW,.37,.26],['cross','#dc1e35',.37,.13]]);
FD('Greece',EU,[cB,cW],[['stripes',9,'#0d5eaf',cW,0,0,1,1],['rect',0,0,.37,.5556,'#0d5eaf'],['rect',.15,0,.07,.5556,cW],['rect',0,.24,.37,.08,cW]]);
FD('Romania',EU,[cB,cY,cR],[['v',['#002b7f','#fcd116','#ce1126']]]);
FD('Bulgaria',EU,[cW,cG,cR],[['h',[cW,'#00966e','#d62612']]]);
FD('Hungary',EU,[cR,cW,cG],[['h',['#cd2a3e',cW,'#436f4d']]]);
FD('Czechia',EU,[cW,cR,cB],[['h',[cW,'#d7141a']],['tri','#11457e',.5]]);
FD('Slovakia',EU,[cW,cB,cR],[['h',[cW,'#0b4ea2','#ee1c25']],['shield',.33,.5,.2,.45,'#ee1c25',cW],['rect',.325,.34,.012,.25,cW],['rect',.29,.43,.08,.012,cW]]);
FD('Slovenia',EU,[cW,cB,cR],[['h',[cW,'#005da4','#ed1c24']],['shield',.2,.28,.14,.3,'#005da4',cW],['poly',[.14,.3,.17,.22,.2,.28,.23,.22,.26,.3],cW]]);
FD('Croatia',EU,[cR,cW,cB],[['h',['#ff0000',cW,'#171796']],['shield',.5,.5,.2,.38,cW,'#ff0000'],['chk',.4,.34,.2,.4,'#ff0000',cW,5]]);
FD('Serbia',EU,[cR,cB,cW],[['h',['#c6363c','#0c4076',cW]],['shield',.3,.5,.18,.4,'#c6363c',cY]]);
FD('Lithuania',EU,[cY,cG,cR],[['h',['#fdb913','#006a44','#c1272d']]]);
FD('Latvia',EU,[cMR,cW],[['hw',[2,1,2],['#9e3039',cW,'#9e3039']]]);
FD('Estonia',EU,[cB,cK,cW],[['h',['#0072ce',cK,cW]]]);
FD('Bosnia',EU,[cB,cY],[['bg','#002395'],['poly',[.25,0,.78,0,.78,1],'#fecb00'],['star',.2,.08,.07,cW],['star',.3,.26,.07,cW],['star',.4,.44,.07,cW],['star',.5,.62,.07,cW],['star',.6,.8,.07,cW]]);
FD('North Macedonia',EU,[cR,cY],[['bg','#d20000'],['sun',.5,.5,.46,'#ffe600',8],['disc',.5,.5,.2,'#ffe600'],['ring',.5,.5,.22,'#d20000',.04]]);
FD('Georgia',EU,[cW,cR],[['bg',cW],['cross','#ff0000',.5,.14],['rect',.2,.18,.07,.07,'#ff0000'],['rect',.73,.18,.07,.07,'#ff0000'],['rect',.2,.75,.07,.07,'#ff0000'],['rect',.73,.75,.07,.07,'#ff0000']]);
FD('Armenia',EU,[cR,cB,cO],[['h',['#d90012','#0033a0','#f2a800']]]);
FD('Monaco',EU,[cR,cW],[['h',['#ce1126',cW]]]);
FD('Malta',EU,[cW,cR],[['v',[cW,'#cf142b']],['rect',.07,.07,.1,.1,'#9aa0a8']]);
/* Asia */
FD('Japan',AS,[cW,cR],[['bg',cW],['disc',.5,.5,.3,'#bc002d']]);
FD('China',AS,[cR,cY],[['bg','#de2910'],['star',.17,.27,.15,'#ffde00'],['star',.34,.1,.05,'#ffde00'],['star',.4,.2,.05,'#ffde00'],['star',.4,.33,.05,'#ffde00'],['star',.34,.43,.05,'#ffde00']]);
FD('India',AS,[cO,cW,cG],[['h',['#ff9933',cW,'#138808']],['chakra',.5,.5,.14,'#000080']]);
FD('Pakistan',AS,[cDG,cW],[['bg','#01411c'],['rect',0,0,.25,1,cW],['cres',.62,.5,.28,cW,'#01411c',.3],['star',.7,.34,.1,cW]]);
FD('Bangladesh',AS,[cDG,cR],[['bg','#006a4e'],['disc',.45,.5,.3,'#f42a41']]);
FD('South Korea',AS,[cW,cR,cB],[['bg',cW],['tae',.5,.5,.24]]);
FD('North Korea',AS,[cB,cR,cW],[['hw',[.16,.03,.62,.03,.16],['#024fa2',cW,'#ed1c27',cW,'#024fa2']],['disc',.34,.5,.2,cW],['star',.34,.5,.16,'#ed1c27']]);
FD('Vietnam',AS,[cR,cY],[['bg','#da251d'],['star',.5,.5,.3,'#ffff00']]);
FD('Thailand',AS,[cR,cW,cB],[['hw',[1,1,2,1,1],['#a51931',cW,'#2d2a4a',cW,'#a51931']]]);
FD('Malaysia',AS,[cR,cB,cY],[['stripes',14,'#cc0001',cW,0,0,1,1],['rect',0,0,.5,.5714,'#010066'],['cres',.2,.29,.2,cY,'#010066',.3],['star',.34,.29,.12,cY,14]]);
FD('Singapore',AS,[cR,cW],[['h',['#ef3340',cW]],['cres',.17,.25,.2,cW,'#ef3340',.3],['star',.3,.12,.03,cW],['star',.35,.2,.03,cW],['star',.3,.28,.03,cW],['star',.24,.28,.03,cW],['star',.22,.2,.03,cW]]);
FD('Indonesia',AS,[cR,cW],[['h',['#ce1126',cW]]]);
FD('Philippines',AS,[cB,cR,cY],[['h',['#0038a8','#ce1126']],['tri',cW,.43],['sun',.15,.5,.17,'#fcd116',8],['star',.02,.15,.07,'#fcd116'],['star',.02,.85,.07,'#fcd116'],['star',.4,.5,.07,'#fcd116']]);
FD('Mongolia',AS,[cR,cB,cY],[['v',['#c4272f','#015197','#c4272f']],['disc',.17,.3,.06,'#f9cf02'],['rect',.14,.4,.06,.3,'#f9cf02']]);
FD('Kazakhstan',AS,[cLB,cY],[['bg','#00afca'],['sun',.5,.45,.22,'#fec50c',18],['rect',.05,.1,.04,.8,'#fec50c']]);
FD('Turkey',AS,[cR,cW],[['bg','#e30a17'],['cres',.38,.5,.25,cW,'#e30a17',.3],['star',.57,.5,.1,cW]]);
FD('Iran',AS,[cG,cW,cR],[['h',['#239f40',cW,'#da0000']],['ring',.5,.5,.1,'#da0000',.04]]);
FD('Iraq',AS,[cR,cW,cK],[['h',['#ce1126',cW,cK]],['rect',.3,.45,.1,.1,'#007a3d'],['rect',.6,.45,.1,.1,'#007a3d']]);
FD('Saudi Arabia',AS,[cDG,cW],[['sa']]);
FD('United Arab Emirates',AS,[cR,cG,cW,cK],[['h',['#00732f',cW,cK]],['rect',0,0,.25,1,'#ff0000']]);
FD('Israel',AS,[cW,cB],[['bg',cW],['rect',0,.1,1,.14,'#0038b8'],['rect',0,.76,1,.14,'#0038b8'],['david',.5,.5,.21,'#0038b8',.032]]);
FD('Lebanon',AS,[cR,cW,cG],[['hw',[1,2,1],['#ed1c24',cW,'#ed1c24']],['poly',[.5,.25,.58,.6,.5,.52,.42,.6],'#00a651'],['rect',.49,.55,.02,.14,'#8a5a2b']]);
FD('Qatar',AS,[cMR,cW],[['bg','#8a1538'],['poly',[0,0,.26,0,.3,.08,.26,.16,.3,.24,.26,.32,.3,.4,.26,.48,.3,.56,.26,.64,.3,.72,.26,.8,.3,.88,.26,1,0,1],cW]]);
FD('Taiwan',AS,[cR,cB,cW],[['bg','#fe0000'],['rect',0,0,.5,.5,'#000095'],['sun',.25,.25,.2,cW,12],['disc',.25,.25,.1,'#000095'],['disc',.25,.25,.08,cW]]);
FD('Cambodia',AS,[cB,cR,cW],[['hw',[1,2,1],['#032ea1','#e00025','#032ea1']],['poly',[.35,.68,.37,.45,.42,.45,.44,.32,.5,.25,.56,.32,.58,.45,.63,.45,.65,.68],cW]]);
FD('Myanmar',AS,[cY,cG,cR],[['h',['#fecb00','#34b233','#ea2839']],['star',.5,.52,.4,cW]]);
FD('Syria',AS,[cR,cW,cK],[['h',['#ce1126',cW,cK]],['star',.35,.5,.08,'#007a3d'],['star',.65,.5,.08,'#007a3d']]);
FD('Palestine',AS,[cK,cW,cG],[['h',[cK,cW,'#007a3d']],['tri','#ce1126',.33]]);
FD('Jordan',AS,[cK,cW,cG],[['h',[cK,cW,'#007a3d']],['tri','#ce1126',.5],['star',.15,.5,.07,cW]]);
FD('Kuwait',AS,[cG,cW,cR],[['h',['#007a3d',cW,'#ce1126']],['poly',[0,0,.22,.33,.22,.67,0,1],cK]]);
FD('Laos',AS,[cR,cB,cW],[['hw',[1,2,1],['#ce1126','#002868','#ce1126']],['disc',.5,.5,.2,cW]]);
FD('Azerbaijan',AS,[cLB,cR,cG],[['h',['#00b5e2','#ef3340','#509e2f']],['cres',.48,.5,.16,cW,'#ef3340',.3],['star',.6,.5,.06,cW,8]]);
FD('Afghanistan',AS,[cK,cR,cG],[['v',[cK,'#be0000','#007a36']],['disc',.5,.5,.16,cW],['ring',.5,.5,.1,cK,.03]]);
/* Africa */
FD('Nigeria',AF,[cG,cW],[['v',['#008751',cW,'#008751']]]);
FD('South Africa',AF,[cR,cB,cG,cY],[['za']]);
FD('Egypt',AF,[cR,cW,cK],[['h',['#ce1126',cW,cK]],['disc',.5,.5,.09,'#c09300']]);
FD('Kenya',AF,[cK,cR,cG],[['hw',[8,1,8,1,8],[cK,cW,'#bb0000',cW,'#006600']],['shield',.5,.5,.12,.5,'#bb0000',cW],['line',.4,.18,.6,.82,cW,.015],['line',.6,.18,.4,.82,cW,.015]]);
FD('Ethiopia',AF,[cG,cY,cR],[['h',['#078930','#fcdd09','#da121a']],['disc',.5,.5,.22,'#0f47af'],['star',.5,.5,.18,'#fcdd09']]);
FD('Ghana',AF,[cR,cY,cG],[['h',['#ce1126','#fcd116','#006b3f']],['star',.5,.5,.18,cK]]);
FD('Morocco',AF,[cR,cG],[['bg','#c1272d'],['hollowStar',.5,.5,.24,'#006233',.032]]);
FD('Algeria',AF,[cG,cW,cR],[['v',['#006233',cW]],['cres',.5,.5,.22,'#d21034',cW,.3],['star',.56,.5,.08,'#d21034']]);
FD('Tunisia',AF,[cR,cW],[['bg','#e70013'],['disc',.5,.5,.3,cW],['cres',.5,.5,.2,'#e70013',cW,.2],['star',.52,.5,.07,'#e70013']]);
FD('Libya',AF,[cR,cK,cG],[['hw',[1,2,1],['#e70013',cK,'#239e46']],['cres',.48,.5,.16,cW,cK,.3],['star',.58,.5,.06,cW]]);
FD('Senegal',AF,[cG,cY,cR],[['v',['#00853f','#fdef42','#e31b23']],['star',.5,.5,.2,'#00853f']]);
FD('Ivory Coast',AF,[cO,cW,cG],[['v',['#f77f00',cW,'#009e60']]]);
FD('Mali',AF,[cG,cY,cR],[['v',['#14b53a','#fcd116','#ce1126']]]);
FD('Cameroon',AF,[cG,cR,cY],[['v',['#007a5e','#ce1126','#fcd116']],['star',.5,.5,.16,'#fcd116']]);
FD('Uganda',AF,[cK,cY,cR],[['h',[cK,'#fcdc04','#d90000',cK,'#fcdc04','#d90000']],['disc',.5,.5,.2,cW],['disc',.5,.5,.1,'#555']]);
FD('Tanzania',AF,[cG,cB,cY],[['bg','#1eb53a'],['poly',[1,0,1,1,0,1],'#00a3dd'],['line',0,1,1,0,'#fcd116',.42],['line',0,1,1,0,cK,.3]]);
FD('Zimbabwe',AF,[cG,cY,cR],[['h',['#319208','#ffd200','#de2010',cK,'#de2010','#ffd200','#319208']],['poly',[0,0,.38,.5,0,1],cW],['poly',[0,.1,.28,.5,0,.9],cK],['star',.1,.5,.09,'#de2010']]);
FD('Zambia',AF,[cG,cO,cR],[['bg','#198a00'],['rect',.72,.5,.09,.5,'#de2010'],['rect',.81,.5,.09,.5,cK],['rect',.9,.5,.1,.5,'#ef7d00'],['poly',[.8,.1,.86,.3,.74,.3],'#ef7d00']]);
FD('Angola',AF,[cR,cK,cY],[['h',['#cc092f',cK]],['cres',.5,.5,.28,'#ffcb00','#cc092f',.45],['star',.5,.5,.1,'#ffcb00']]);
FD('Mozambique',AF,[cG,cK,cY],[['hw',[3,.25,3,.25,3],['#007168',cW,cK,cW,'#fce100']],['poly',[0,0,.45,.5,0,1],'#d21034'],['star',.14,.5,.12,'#fce100']]);
FD('DR Congo',AF,[cLB,cR,cY],[['bg','#007fff'],['line',0,1,1,0,'#f7d618',.3],['line',0,1,1,0,'#ce1021',.2],['star',.1,.15,.1,'#f7d618']]);
FD('Rwanda',AF,[cLB,cY,cG],[['hw',[2,1,1],['#00a1de','#fad201','#20603d']],['sun',.8,.25,.18,'#e5be01',24]]);
FD('Madagascar',AF,[cW,cR,cG],[['bg',cW],['rect',.33,0,.67,.5,'#fc3d32'],['rect',.33,.5,.67,.5,'#007e3a']]);
FD('Namibia',AF,[cB,cR,cG],[['bg','#009543'],['poly',[0,0,1,0,0,1],'#003580'],['line',0,1,1,0,cW,.4],['line',0,1,1,0,'#d21034',.28],['sun',.17,.2,.14,'#ffce00',12]]);
FD('Botswana',AF,[cLB,cK],[['bg','#75aadb'],['rect',0,.36,1,.28,cW],['rect',0,.4,1,.2,cK]]);
FD('Sudan',AF,[cR,cW,cK],[['h',['#d21034',cW,cK]],['tri','#007229',.35]]);
FD('Somalia',AF,[cLB,cW],[['bg','#4189dd'],['star',.5,.5,.28,cW]]);
/* Americas */
FD('United States',AM,[cR,cW,cB],[['stripes',13,'#b22234',cW,0,0,1,1],['rect',0,0,.4,.5385,'#3c3b6e'],['usstars',0,0,.4,.5385,cW]]);
FD('Canada',AM,[cR,cW],[['vw',[1,2,1],['#d80621',cW,'#d80621']],['maple',.5,.5,.29,'#d80621']]);
FD('Mexico',AM,[cG,cW,cR],[['mx']]);
FD('Brazil',AM,[cG,cY,cB],[['br']]);
FD('Argentina',AM,[cLB,cW,cY],[['h',['#74acdf',cW,'#74acdf']],['sun',.5,.5,.16,'#f6b40e',16]]);
FD('Chile',AM,[cW,cR,cB],[['h',[cW,'#d52b1e']],['rect',0,0,.33,.5,'#0039a6'],['star',.165,.25,.15,cW]]);
FD('Colombia',AM,[cY,cB,cR],[['hw',[2,1,1],['#fcd116','#003893','#ce1126']]]);
FD('Peru',AM,[cR,cW],[['v',['#d91023',cW,'#d91023']]]);
FD('Venezuela',AM,[cY,cB,cR],[['h',['#ffcc00','#00247d','#cf142b']],['star',.3,.5,.035,cW],['star',.38,.46,.035,cW],['star',.46,.43,.035,cW],['star',.54,.43,.035,cW],['star',.62,.46,.035,cW],['star',.7,.5,.035,cW]]);
FD('Cuba',AM,[cB,cW,cR],[['stripes',5,'#002a8f',cW,0,0,1,1],['tri','#cf142b',.43],['star',.14,.5,.14,cW]]);
FD('Jamaica',AM,[cG,cY,cK],[['bg','#009b3a'],['poly',[0,0,.5,.5,0,1],cK],['poly',[1,0,.5,.5,1,1],cK],['sal',cY,.17]]);
FD('Bolivia',AM,[cR,cY,cG],[['h',['#d52b1e','#f9e300','#007934']],['disc',.5,.5,.08,'#8a5a2b']]);
FD('Ecuador',AM,[cY,cB,cR],[['hw',[2,1,1],['#ffdd00','#034ea2','#ed1c24']],['disc',.5,.5,.14,'#6a8fb0'],['ring',.5,.5,.14,'#8a5a2b',.03]]);
FD('Uruguay',AM,[cW,cB,cY],[['stripes',9,cW,'#0038a8',0,0,1,1],['rect',0,0,.33,.5556,cW],['sun',.165,.28,.14,'#fcd116',16]]);
FD('Paraguay',AM,[cR,cW,cB],[['h',['#d52b1e',cW,'#0038a8']],['ring',.5,.5,.1,'#007a3d',.03]]);
FD('Panama',AM,[cW,cR,cB],[['bg',cW],['rect',.5,0,.5,.5,'#d21034'],['rect',0,.5,.5,.5,'#005293'],['star',.25,.25,.12,'#005293'],['star',.75,.75,.12,'#d21034']]);
FD('Costa Rica',AM,[cB,cW,cR],[['hw',[1,1,2,1,1],['#002b7f',cW,'#ce1126',cW,'#002b7f']]]);
FD('Haiti',AM,[cB,cR],[['h',['#00209f','#d21034']],['rect',.35,.3,.3,.4,cW],['rect',.44,.4,.12,.2,'#16a34a']]);
FD('Dominican Republic',AM,[cB,cR,cW],[['bg',cW],['rect',0,0,.4,.4,'#002d62'],['rect',.6,0,.4,.4,'#ce1126'],['rect',0,.6,.4,.4,'#ce1126'],['rect',.6,.6,.4,.4,'#002d62'],['disc',.5,.5,.07,'#16a34a']]);
FD('Guatemala',AM,[cLB,cW],[['v',['#4997d0',cW,'#4997d0']],['disc',.5,.5,.14,'#4a8a3a'],['ring',.5,.5,.14,'#c9a227',.03]]);
FD('Honduras',AM,[cB,cW],[['h',['#0073cf',cW,'#0073cf']],['star',.5,.5,.06,'#0073cf'],['star',.38,.42,.06,'#0073cf'],['star',.62,.42,.06,'#0073cf'],['star',.38,.58,.06,'#0073cf'],['star',.62,.58,.06,'#0073cf']]);
FD('Puerto Rico',AM,[cR,cW,cB],[['stripes',5,'#ed0000',cW,0,0,1,1],['tri','#0050f0',.43],['star',.14,.5,.14,cW]]);
FD('Bahamas',AM,[cLB,cY,cK],[['h',['#00abc9','#fae042','#00abc9']],['poly',[0,0,.42,.5,0,1],cK]]);
FD('Trinidad and Tobago',AM,[cR,cK,cW],[['bg','#ce1126'],['line',0,0,1,1,cW,.42],['line',0,0,1,1,cK,.3]]);
FD('Barbados',AM,[cB,cY,cK],[['v',['#00267f','#ffc726','#00267f']],['rect',.49,.25,.02,.5,cK],['rect',.44,.25,.02,.2,cK],['rect',.54,.25,.02,.2,cK]]);
FD('Nicaragua',AM,[cB,cW],[['h',['#0067c6',cW,'#0067c6']],['poly',[.5,.3,.58,.65,.42,.65],'#9ad0e8']]);
/* Oceania */
FD('Australia',OC,[cB,cR,cW],[['bg','#012169'],['uj',0,0,.5,.5],['star',.25,.76,.14,cW],['star',.75,.2,.05,cW],['star',.62,.45,.05,cW],['star',.88,.4,.05,cW],['star',.75,.8,.05,cW]]);
FD('New Zealand',OC,[cB,cR,cW],[['bg','#012169'],['uj',0,0,.5,.5],['star',.75,.25,.075,'#cc142b'],['star',.63,.5,.075,'#cc142b'],['star',.87,.45,.075,'#cc142b'],['star',.75,.8,.075,'#cc142b']]);
FD('Fiji',OC,[cLB,cR,cW],[['bg','#68bfe5'],['uj',0,0,.5,.5],['shield',.75,.5,.2,.45,cW,'#d21034']]);
FD('Papua New Guinea',OC,[cK,cR,cY],[['bg',cK],['poly',[0,0,1,0,1,1],'#ce1126'],['star',.2,.78,.07,cW],['star',.32,.85,.04,cW],['star',.14,.88,.04,cW],['star',.26,.7,.04,cW],['disc',.73,.3,.12,'#fcd116']]);
FD('Samoa',OC,[cR,cB,cW],[['bg','#ce1126'],['rect',0,0,.5,.5,'#002b7f'],['star',.25,.12,.06,cW],['star',.13,.25,.06,cW],['star',.37,.25,.06,cW],['star',.2,.38,.06,cW],['star',.31,.38,.06,cW]]);
FD('Tonga',OC,[cR,cW],[['bg','#c10000'],['rect',0,0,.4,.5,cW],['rect',.17,.05,.06,.4,'#c10000'],['rect',.06,.2,.28,.1,'#c10000']]);
var FLAG_CACHE={};
var FLG_SCALE=4;
function drawFlagOps(X,d){
  d.ops.forEach(function(op){var f=FOPS[op[0]];if(f)f.apply(null,[X].concat(op.slice(1)));});
}
function flagImg(d){
  if(d.img&&d.__gi===__gen&&d.img.width>0&&d.img.height>0){flagLRU.touch(d);return d.img;}
  var fct=getNMSpriteFactory();if(!fct)return null;
  var sf=fct.createSurface(Math.round(FW*FLG_SCALE),Math.round(FH*FLG_SCALE)),X=sf.ctx;
  X.save();X.scale(FLG_SCALE,FLG_SCALE);
  try{drawFlagOps(X,d);}
  catch(_){X.restore();return null;}
  X.restore();
  d.__gi=__gen;d.img=sf.finish();flagLRU.touch(d);return d.img;
}
var FLG_P=2.76;
function mkFlag(d){
  var W=.92;
  return {name:d.n,prem:1,cat:d.cat,c:d.cols,eyes:false,
    seg:function(g,c){
      var img=flagImg(d),lo=c.i*c.sp-.02,hi=c.i*c.sp+.66,j0=Math.floor(lo/FLG_P),j1=Math.floor(hi/FLG_P),j;
      g.save();
      g.beginPath();g.arc(0,0,W,-Math.PI/2,Math.PI/2);g.lineTo(-.66,W);g.quadraticCurveTo(-.82,0,-.66,-W);g.closePath();g.clip();
      if(img&&img.width>0){
        for(j=j0;j<=j1;j++){
          var a1=Math.max(lo,j*FLG_P),a2=Math.min(hi,(j+1)*FLG_P);if(a2<=a1)continue;
          var sx=((j+1)*FLG_P-a2)/FLG_P*FW,sw=(a2-a1)/FLG_P*FW,x1=c.i*c.sp-a2,x2=c.i*c.sp-a1;
          if(sw<.5)continue;
          var psx=Math.max(0,sx*FLG_SCALE),psw=Math.min(img.width-psx,sw*FLG_SCALE);
          if(psw<.5)continue;
          blitSprite(g,img,psx,0,psw,img.height,x1,-W,x2-x1,W*2);
        }
      }else{
        g.fillStyle=(d.cols&&d.cols[0])||'#2563eb';g.fillRect(-.82,-W,.84+W,W*2);
      }
      var wave=Math.sin(c.i*c.sp*2.2-c.t*3.4);
      if(Math.abs(wave)>.02){g.fillStyle=wave>0?'rgba(255,255,255,'+(wave*.07)+')':'rgba(0,0,0,'+(-wave*.09)+')';g.fillRect(-.82,-W,.84+W,W*2);}
      var fg=g.createLinearGradient(0,-W,0,W);
      fg.addColorStop(0,'rgba(0,0,0,.16)');fg.addColorStop(.28,'rgba(255,255,255,.11)');fg.addColorStop(.65,'rgba(0,0,0,0)');fg.addColorStop(1,'rgba(0,0,0,.2)');
      g.fillStyle=fg;g.fillRect(-.82,-W,.84+W,W*2);
      g.restore();
      g.beginPath();g.moveTo(-.66,-W);g.lineTo(0,-W);g.moveTo(-.66,W);g.lineTo(0,W);g.strokeStyle='rgba(0,0,0,.32)';g.lineWidth=.04;g.stroke();
    },
    head:function(g,c){
      C(g,0,0,1.14,'#222632');
      g.save();g.beginPath();g.arc(0,0,1.02,0,TAU);g.clip();
      g.save();g.translate(-1.44,-.96);g.scale(2.88/FW,1.92/FH);
      try{drawFlagOps(g,d);}catch(_){g.fillStyle=(d.cols&&d.cols[0])||'#2563eb';g.fillRect(0,0,FW,FH);}
      g.restore();
      var w=Math.sin(c.t*3);
      var sh=g.createLinearGradient(-1.02,-1.02,1.02,1.02);
      sh.addColorStop(0,'rgba(255,255,255,'+(.14+.05*w)+')');sh.addColorStop(.5,'rgba(255,255,255,0)');sh.addColorStop(1,'rgba(0,0,0,.22)');
      g.fillStyle=sh;g.fillRect(-1.05,-1.05,2.1,2.1);
      g.restore();
      C(g,0,0,1.02,null,'rgba(255,255,255,.42)',.05);
      g.save();g.translate(-.18,-.34);g.beginPath();g.ellipse(0,0,.48,.22,-.45,0,TAU);g.fillStyle='rgba(255,255,255,.24)';g.fill();g.restore();
    }};
}
var NEWS=FLAGDEFS.map(mkFlag);

/* ================= NEW 400: world currency coins (60) ================= */
var MET={
 ag:['#8e98a8','#d8dde5','#2f3747'],au:['#a87408','#f3c84e','#5e3f00'],cu:['#7a3c1a','#d4814c','#3e1a06'],
 br:['#8a6a1a','#e0b34a','#4a3300'],ni:['#6d7480','#bcc3cf','#262d3a'],gn:['#1d6b45','#46b87c','#04301c'],
 bl:['#27418a','#6b8be0','#0c1a4a'],rd:['#8a1d2a','#e0566a','#3c0610'],bk:['#1c1c24','#4a4a5a','#e8e8f0']
};
function coinPath(X,sh,cx,cy,r){
  X.beginPath();
  if(sh==='r'||sh==='h'||sh==='sq'||sh==='b'){X.arc(cx,cy,r,0,TAU);return;}
  var n=sh==='p7'?7:sh==='p12'?12:sh==='p10'?10:sh==='o8'?8:sh==='p11'?11:0;
  if(n){for(var k=0;k<n;k++){var a=-Math.PI/2+k*TAU/n;X.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);}X.closePath();return;}
  /* scalloped */
  for(var k=0;k<=96;k++){var a=k*TAU/96,rr=r*(.94+.06*Math.cos(a*12));X.lineTo(cx+Math.cos(a)*rr,cy+Math.sin(a)*rr);}X.closePath();
}
function renderCoinBaseToCtx(X,d,c,R0){
  var m=d.m,m2=d.m2||d.m;
  var rim=m[0],face=m[1],rim2=m2[0],face2=m2[1];
  var sc=R0/60;
  X.fillStyle=rim;coinPath(X,d.sh,c,c,R0);X.fill();
  coinPath(X,d.sh,c,c,R0);X.lineWidth=3.2*sc;X.strokeStyle=mix(rim,'k',.45);X.stroke();
  /* rim decoration */
  var rs=d.rs||'plain',k;
  X.save();X.fillStyle=mix(rim,'k',.28);X.strokeStyle=mix(rim,'k',.3);
  if(rs==='reed'){X.lineWidth=2.2*sc;X.beginPath();for(k=0;k<44;k++){var a=k*TAU/44;X.moveTo(c+Math.cos(a)*53.5*sc,c+Math.sin(a)*53.5*sc);X.lineTo(c+Math.cos(a)*(R0-sc),c+Math.sin(a)*(R0-sc));}X.stroke();}
  else if(rs==='dots'){for(k=0;k<24;k++){var a=k*TAU/24;X.beginPath();X.arc(c+Math.cos(a)*55.5*sc,c+Math.sin(a)*55.5*sc,2.5*sc,0,TAU);X.fill();}}
  else if(rs==='stars'){for(k=0;k<12;k++){var a=k*TAU/12;fcStar(X,c+Math.cos(a)*55*sc,c+Math.sin(a)*55*sc,4.6*sc,mix(rim,'w',.45));}}
  else if(rs==='dbl'){X.lineWidth=2.2*sc;X.beginPath();X.arc(c,c,56*sc,0,TAU);X.stroke();X.beginPath();X.arc(c,c,52*sc,0,TAU);X.stroke();}
  else if(rs==='wave'){X.lineWidth=2.5*sc;X.beginPath();for(k=0;k<=96;k++){var a=k*TAU/96,rr=(55+2*Math.sin(a*16))*sc;X.lineTo(c+Math.cos(a)*rr,c+Math.sin(a)*rr);}X.stroke();}
  X.restore();
  var fr=(d.sh==='b'?42:50)*sc;
  if(d.sh==='b'){X.fillStyle=face;X.beginPath();X.arc(c,c,fr+8*sc,0,TAU);X.fill();X.fillStyle=face2;X.beginPath();X.arc(c,c,fr,0,TAU);X.fill();X.lineWidth=2.2*sc;X.strokeStyle=mix(rim2,'k',.35);X.stroke();}
  else{X.beginPath();coinPath(X,d.sh,c,c,fr);X.fillStyle=face;X.fill();X.lineWidth=2.2*sc;X.strokeStyle=mix(rim,'k',.3);X.stroke();}
  /* subtle metallic sheen placed behind typography */
  X.fillStyle='rgba(255,255,255,.14)';X.beginPath();X.ellipse(c-14*sc,c-26*sc,32*sc,12*sc,-.5,0,TAU);X.fill();
}
function drawCoinText(g,d,rad){
  var m=d.m,m2=d.m2||d.m,tink=d.sh==='b'?m2[2]:m[2];
  var sc=rad/60;
  g.save();g.scale(sc,sc);
  g.fillStyle=tink;g.textAlign='center';g.textBaseline='middle';
  var ff='"Segoe UI Symbol","Noto Sans","DejaVu Sans",Arial,sans-serif';
  g.font='bold 60px '+ff;
  var w=textWidthOf(g,d.sym),sz=60;
  if(w>68){sz=Math.floor(60*68/w);g.font='bold '+sz+'px '+ff;}
  var hasCode=!!d.code;
  g.fillText(d.sym,0,hasCode?-11:1);
  if(hasCode){
    g.font='800 22px Arial,sans-serif';
    g.fillText(d.code,0,28);
  }
  g.restore();
}
function drawCoinVec(g,d,rad){
  g.save();
  renderCoinBaseToCtx(g,d,0,rad*.94);
  drawCoinText(g,d,rad*.94);
  g.restore();
}
function coinSprite(d){
  if(d.sp&&d.__gs===__gen&&d.sp.width>0&&d.sp.height>0){coinLRU.touch(d);return d.sp;}
  var S=256,fct=getNMSpriteFactory();if(!fct)return null;
  var sf=fct.createSurface(S,S),X=sf.ctx;
  try{
    renderCoinBaseToCtx(X,d,S/2,120);
    if(d.sh==='h'||d.sh==='sq'){X.globalCompositeOperation='destination-out';X.beginPath();if(d.sh==='h')X.arc(S/2,S/2,16,0,TAU);else X.rect(S/2-16,S/2-16,32,32);X.fill();X.globalCompositeOperation='source-over';}
  }catch(_){return null;}
  d.__gs=__gen;d.sp=sf.finish();coinLRU.touch(d);return d.sp;
}
var CD=[];
function CN(name,sym,code,sh,rs,m,m2){CD.push({name:name,sym:sym,code:code,sh:sh,rs:rs,m:MET[m],m2:m2?MET[m2]:null});}
CN('US Dollar','$','USD','r','reed','ag');
CN('Euro','€','EUR','b','plain','ag','au');
CN('British Pound','£','GBP','p12','plain','au','ag');
CN('Japanese Yen','¥','JPY','h','plain','au');
CN('Chinese Yuan','¥','CNY','sq','dots','br');
CN('Indian Rupee','₹','INR','b','dots','au','ag');
CN('South Korean Won','₩','KRW','r','reed','ni');
CN('Russian Ruble','₽','RUB','b','plain','au','ag');
CN('Turkish Lira','₺','TRY','b','stars','ag','au');
CN('Israeli Shekel','₪','ILS','p10','plain','ni');
CN('Nigerian Naira','₦','NGN','r','dbl','ag');
CN('Philippine Peso','₱','PHP','b','reed','ag','br');
CN('Vietnamese Dong','₫','VND','p12','plain','br');
CN('Thai Baht','฿','THB','b','plain','au','ag');
CN('Ukrainian Hryvnia','₴','UAH','r','wave','br');
CN('Kazakh Tenge','₸','KZT','p7','plain','ni');
CN('Azerbaijani Manat','₼','AZN','r','dots','ag');
CN('Georgian Lari','₾','GEL','b','dots','ag','br');
CN('Armenian Dram','֏','AMD','r','stars','br');
CN('Costa Rican Colon','₡','CRC','o8','plain','au');
CN('Paraguayan Guarani','₲','PYG','r','dbl','cu');
CN('Lao Kip','₭','LAK','p12','plain','ni');
CN('Mongolian Tugrik','₮','MNT','r','reed','ag');
CN('Pakistani Rupee','₨','PKR','p7','plain','ag');
CN('Saudi Riyal','﷼','SAR','r','dbl','ni');
CN('Ghanaian Cedi','₵','GHS','p7','dots','br');
CN('Afghan Afghani','؋','AFN','r','wave','ag');
CN('Swiss Franc','Fr','CHF','r','reed','ni');
CN('Swedish Krona','kr','SEK','s','plain','ni');
CN('Norwegian Krone','kr','NOK','h','dbl','ni');
CN('Polish Zloty','zł','PLN','b','plain','ag','br');
CN('Czech Koruna','Kč','CZK','r','stars','ni');
CN('Hungarian Forint','Ft','HUF','b','plain','ni','br');
CN('Romanian Leu','lei','RON','p10','wave','ni');
CN('Bulgarian Lev','лв','BGN','r','dots','br');
CN('Australian Dollar','A$','AUD','s','reed','br');
CN('Canadian Loonie','C$','CAD','p11','plain','au');
CN('New Zealand Dollar','NZ$','NZD','p12','dots','ag');
CN('Mexican Peso','Mex$','MXN','b','plain','ag','au');
CN('Brazilian Real','R$','BRL','b','reed','au','ag');
CN('Argentine Peso','$','ARS','r','stars','ni');
CN('Peruvian Sol','S/','PEN','b','dbl','au','ag');
CN('South African Rand','R','ZAR','r','reed','ni');
CN('Egyptian Pound','E£','EGP','b','dots','ag','au');
CN('Kenyan Shilling','KSh','KES','b','plain','ag','au');
CN('Moroccan Dirham','DH','MAD','b','stars','au','ag');
CN('Emirati Dirham','Dh','AED','s','plain','ag');
CN('Qatari Riyal','QR','QAR','p12','wave','ni');
CN('Kuwaiti Dinar','KD','KWD','p7','plain','ag');
CN('Indonesian Rupiah','Rp','IDR','b','dots','au','ag');
CN('Malaysian Ringgit','RM','MYR','p12','dbl','ni');
CN('Singapore Dollar','S$','SGD','s','plain','au');
CN('Hong Kong Dollar','HK$','HKD','s','reed','ag');
CN('Bangladeshi Taka','৳','BDT','r','dots','ni');
CN('Sri Lankan Rupee','Rs','LKR','p7','plain','br');
CN('Bitcoin','₿','BTC','r','dbl','au');
CN('Ethereum','Ξ','ETH','o8','plain','bk');
CN('Dogecoin','Ð','DOGE','r','reed','au');
CN('Litecoin','Ł','LTC','r','dots','ag');
CD[CD.length-4].m=['#c76d0a','#f7931a','#ffffff'];
CD[CD.length-3].m=['#3a3d5c','#5a5f8a','#eef0ff'];
CD[CD.length-2].m=['#a07a1a','#e4be4a','#4a3500'];
CD[CD.length-1].m=['#5c6b88','#b9c4dc','#26304a'];
var COIN_BY_NAME={};
for(var __ci=0;__ci<CD.length;__ci++)COIN_BY_NAME[CD[__ci].name]=CD[__ci];
function mkCoin(d){
  var pal=[d.m[1],d.m[0]];
  return {name:d.name,prem:1,cat:'World Coins',c:pal,eyes:false,
    seg:function(g,c){
      if(c.i%2)return;
      var k=.45+.55*Math.abs(Math.cos(c.t*2.4+c.i*.5)),sp=coinSprite(d);
      g.save();g.scale(k,1);g.rotate(Math.PI/2);
      if(sp&&sp.width>0){g.drawSprite(sp,-.95,-.95,1.9,1.9);drawCoinText(g,d,.89);}
      else drawCoinVec(g,d,.95);
      g.restore();
      if(c.i%6===0){g.fillStyle='rgba(0,0,0,.18)';g.fillRect(-.64,-.04,.66,.08);}
    },
    head:function(g,c){
      var sp=coinSprite(d),k=.45+.55*Math.abs(Math.cos(c.t*2.4+c.i*.5));
      g.save();g.rotate(Math.PI/2);g.scale(k,1);
      if(sp&&sp.width>0){g.drawSprite(sp,-1.3,-1.3,2.6,2.6);drawCoinText(g,d,1.22);}
      else drawCoinVec(g,d,1.3);
      g.restore();
    }};
}
NEWS=NEWS.concat(CD.map(mkCoin));

/* ================= NEW 400: machines part A (helicopters, drills, aircraft) ================= */
function slab(g,col,w){RR(g,0,0,1.22,w*2,.06,col);SH(g,0,0,1.15,w*1.9);g.fillStyle='rgba(0,0,0,.15)';g.fillRect(-.63,-w,.04,w*2);}
function MV(name,cat,cols,seg,head){return {name:name,prem:1,cat:cat,c:cols,eyes:false,seg:seg,head:head};}
function rotor(g,c,x,y,len,n,col,spd,ph){g.fillStyle='rgba(255,255,255,.12)';g.beginPath();g.arc(x,y,len,0,TAU);g.fill();g.save();g.translate(x,y);g.rotate(c.t*spd+(ph||0));g.strokeStyle=col;g.lineWidth=.09;g.lineCap='round';g.beginPath();for(var k=0;k<n;k++){var a=k*TAU/n;g.moveTo(0,0);g.lineTo(Math.cos(a)*len,Math.sin(a)*len);}g.stroke();g.restore();C(g,x,y,.13,'#2a2a30');}
function flame(g,c,x,len,w,c1,c2){var f=.8+.3*Math.sin(c.t*40+c.i);P(g,[x,-w,x-len*f,0,x,w],c1);P(g,[x,-w*.55,x-len*f*.6,0,x,w*.55],c2);}
/* ---- helicopters ---- */
function heli(name,o){
  var w=o.w||.55;
  return MV(name,'Helicopters',[o.b,o.a],function(g,c){
    slab(g,o.b,w);g.fillStyle=o.a;g.fillRect(-.62,-.05,1.22,.1);
    if(c.i%3===0)RR(g,-.3,0,.3,w*1.15,.08,o.gl||'#1a2a3a');
    if(o.wings&&c.i%5===2){RR(g,-.3,0,.5,2.9,.06,o.b,'rgba(0,0,0,.4)',.03);C(g,-.3,1.15,.15,'#222');C(g,-.3,-1.15,.15,'#222');RR(g,-.1,1.15,.5,.12,.05,o.a);RR(g,-.1,-1.15,.5,.12,.05,o.a);}
    if(o.quad&&c.i%5===1){L(g,[-.3,-1.15,-.3,1.15],'#222',.12);rotor(g,c,-.3,1.2,.6,2,'#333',30);rotor(g,c,-.3,-1.2,.6,2,'#333',-30);C(g,-.3,0,.16,o.a);}
    if(o.tw&&c.i===c.n-3){rotor(g,c,-.3,0,1.9,3,'#2a2a30',11);}
    if(o.light&&c.i%4===0){C(g,-.5,0,.07,Math.floor(c.t*5+c.i)%2?'#ff3030':'#702020');}
    if(o.bucket&&c.i%3===1){var dy=Math.sin(c.t*3+c.i)*.08;C(g,-.3,dy,.12,'#7ad0ff');C(g,-.3,dy,.06,'#d8f4ff');}
    if(c.i===c.n-1)rotor(g,c,-.3,0,.55,2,'#222',18);
  },function(g,c){
    if(o.quad){L(g,[-.6,-1.3,.6,1.3],'#222',.14);L(g,[-.6,1.3,.6,-1.3],'#222',.14);rotor(g,c,.9,1.2,.7,2,'#333',26);rotor(g,c,.9,-1.2,.7,2,'#333',-26);rotor(g,c,-.9,1.2,.7,2,'#333',-26);rotor(g,c,-.9,-1.2,.7,2,'#333',26);E(g,0,0,.8,.6,0,o.b);C(g,.55,0,.25,'#111','#9ad',.05);C(g,.55,0,.08,'#7df');return;}
    if(o.gyro){L(g,[-1.1,0,.9,0],'#6a4a2a',.16);E(g,0,0,.55,.4,0,o.b);C(g,.3,0,.2,'#e8c9a0');L(g,[0,-.85,0,.85],'#5a3a1a',.12);rotor(g,c,-.1,0,2.4,2,'#3a2a1a',13);return;}
    if(o.spot){g.save();g.globalAlpha=.28+.12*Math.sin(c.t*6);P(g,[.6,-.1,4.2,-1.3,4.2,1.3,.6,.1],'#fff6b0');g.restore();}
    P(g,[-.9,-.55,-.9,.55,-1.9,.15,-1.9,-.15],o.b);
    E(g,-.05,0,1.2,o.hw||.85,0,o.b);SH(g,-.05,0,2.0,1.4);
    if(o.wings){RR(g,-.2,0,.5,2.7,.06,o.b,'rgba(0,0,0,.4)',.03);P(g,[.9,-.2,1.9,-.06,1.9,.06,.9,.2],'#444');}
    E(g,.55,0,.55,.5,0,o.gl||'#1a2a3a');E(g,.62,-.12,.25,.14,-.3,'rgba(255,255,255,.4)');
    if(o.cross){RR(g,-.4,0,.5,.14,.02,'#e3262d');RR(g,-.4,0,.14,.5,.02,'#e3262d');}
    if(o.dome){C(g,.25,0,.28,'#d8d8e0','#555',.04);C(g,.3,0,.12,'#222');}
    if(o.bucket){L(g,[-.2,.3,-.2,1.3],'#555',.04);}
    if(o.tw)rotor(g,c,.9,0,1.9,3,'#2a2a30',11);
    rotor(g,c,-.15,0,o.rl||2.2,o.rn||2,'#2a2a30',o.tw?-11:12);
    if(!o.quad)L(g,[-.1,-.8,.5,-.8],o.a,.1),L(g,[-.1,.8,.5,.8],o.a,.1);
  });
}
var HELIS=[
 heli('Rescue Helicopter',{b:'#e8eaf0',a:'#e3262d',cross:1,light:1}),
 heli('Attack Gunship',{b:'#4d5a3a',a:'#2a331c',gl:'#2a3a2a',wings:1,hw:.6,rn:4,rl:2.3}),
 heli('Tandem Cargo Heli',{b:'#6e7a4a',a:'#d8c070',tw:1,w:.75,rl:2.0,hw:.8}),
 heli('Police Chopper',{b:'#1f3f8a',a:'#f4f6fa',spot:1,light:1,rn:3}),
 heli('Quadcopter Drone',{b:'#2b2f3a',a:'#42e0ff',quad:1,w:.3,light:1}),
 heli('Gyrocopter',{b:'#b88a4a',a:'#5a3a1a',gyro:1,w:.25}),
 heli('Water Bomber',{b:'#f06a1a',a:'#fff',bucket:1,rn:3,w:.5}),
 heli('News Chopper',{b:'#2a6fd6',a:'#ffd23a',dome:1,rn:4,rl:2.0})
];
/* ---- drilling machines ---- */
function drill(name,cols,seg,head){return MV(name,'Drilling Machines',cols,seg,head);}
var DRILLS=[
 drill('Auger Drill',['#b8bfca','#7a8290'],function(g,c){slab(g,'#9aa3b0',.8);g.save();g.beginPath();g.rect(-.64,-.8,.68,1.6);g.clip();perOv(g,c,.34,c.t*1.1,function(g,x){L(g,[x-.2,-.8,x+.2,.8],'#e9eef6',.14);L(g,[x-.2,-.8,x+.2,.8],'#59616f',.04);});g.restore();},
  function(g,c){var ph=(c.t*2.4)%.4;P(g,[-.4,-.95,-.4,.95,2.3,0],'#c9d0db','#59616f',.05);g.save();g.beginPath();g.moveTo(-.4,-.95);g.lineTo(-.4,.95);g.lineTo(2.3,0);g.closePath();g.clip();for(var k=-1;k<7;k++)L(g,[-.2+k*.4+ph-.2,-1,-.2+k*.4+ph+.2,1],'#59616f',.1);g.restore();C(g,-.5,0,.5,'#f2c230','#a07a00',.05);}),
 drill('Tunnel Borer',['#e0a21c','#5a5f68'],function(g,c){slab(g,'#c9c5bb',.92);g.fillStyle='rgba(0,0,0,.35)';g.fillRect(-.64,-.9,.04,1.8);perOv(g,c,1.2,0,function(g,x){RR(g,x,0,.1,1.8,.02,'#8f8a7e');for(var q=-3;q<=3;q++)C(g,x,q*.26,.04,'#555');});},
  function(g,c){RR(g,-.2,0,1.6,1.9,.2,'#e0a21c');SH(g,-.2,0,1.4,1.8);RR(g,.9,0,.4,2.1,.1,'#5a5f68');for(var k=0;k<9;k++){var y=Math.sin(c.t*8+k*.7)*.88*((k%2)?1:-1)*0+(-.95+k*.24);var wob=Math.sin(c.t*14+k)*.05;P(g,[1.2,y-.1,1.55+wob,y,1.2,y+.1],'#c9ced8');}L(g,[.2,-.7,.2,.7],'#222',.1);C(g,-.2,0,.4,'#444','#e0a21c',.06);}),
 drill('Oil Drill Bit',['#3a3f4a','#d9dde4'],function(g,c){slab(g,'#6c7584',.62);perOv(g,c,1.3,0,function(g,x){RR(g,x,0,.2,1.5,.05,'#2b2f38');RR(g,x+.14,0,.06,1.3,.02,'#d9dde4');});g.fillStyle='rgba(255,255,255,.25)';g.fillRect(-.64,-.4,.66,.1);},
  function(g,c){C(g,0,0,.85,'#2b2f38');for(var k=0;k<3;k++){var a=k*TAU/3+c.t*5;g.save();g.translate(Math.cos(a)*.36,Math.sin(a)*.36);g.rotate(a);P(g,[-.35,-.38,-.35,.38,.55,0],'#c9ced8','#555',.04);for(var q=-1;q<=1;q++)C(g,.1,q*.2,.06,'#555');g.restore();}C(g,0,0,.2,'#ffb02a');}),
 drill('Jackhammer',['#f2a21c','#2a2a30'],function(g,c){slab(g,'#f2a21c',.78);var z=[];for(var x=-.6;x<0;x+=.12)z.push(x,Math.sin((c.i*c.sp-x)*14+c.t*40)*.22);L(g,z,'#2a2a30',.09);g.fillStyle='rgba(0,0,0,.4)';g.fillRect(-.64,-.78,.66,.05);g.fillRect(-.64,.73,.66,.05);},
  function(g,c){var v=Math.sin(c.t*50)*.07;RR(g,-.2,0,1.6,1.4,.2,'#f2a21c');SH(g,-.2,0,1.4,1.3);RR(g,-.9,0,.3,1.9,.1,'#2a2a30');RR(g,1.0+v,0,.7,.4,.1,'#8a8f99');P(g,[1.3+v,-.1,2.1+v,0,1.3+v,.1],'#d9dde4');for(var k=0;k<4;k++){var a=hsh(k+Math.floor(c.t*18))*2.4-1.2;C(g,2.0+hsh(k*3.1+Math.floor(c.t*18))*.4,a*.6,.05,'#d6b27a');}}),
 drill('Rock Drill Rig',['#d8a12a','#4a4f58'],function(g,c){track(g,c,-.32,.92,1.2);track(g,c,-.32,-.92,1.2);slab(g,'#d8a12a',.72);L(g,[-.64,0,.0,0],'#4a4f58',.1);if(c.i%4===0)C(g,-.3,0,.16,'#4a4f58','#222',.03);},
  function(g,c){track(g,c,.1,.95,2.2);track(g,c,.1,-.95,2.2);RR(g,.1,0,2.0,1.45,.2,'#d8a12a');SH(g,.1,0,1.8,1.35);RR(g,-.35,0,.7,.8,.12,'#2a4a6a');var ex=1.1+Math.sin(c.t*20)*.03;L(g,[.6,0,ex+.9,0],'#4a4f58',.2);P(g,[ex+.9,-.15,ex+1.5,0,ex+.9,.15],'#e6e9ef');for(var k=0;k<3;k++)C(g,ex+1.6+hsh(k+Math.floor(c.t*20))*.3,(hsh(k*2.2+Math.floor(c.t*20))-.5)*.6,.05,'#ffb02a');}),
 drill('Laser Drill',['#19e0ff','#1a2740'],function(g,c){slab(g,'#1a2740',.8);var z=[];for(var x=-.62;x<0;x+=.06){var a=c.i*c.sp-x;z.push(x,Math.sin(a*5-c.t*8)*.25);}L(g,z,'#19e0ff',.09);L(g,[-.62,0,0,0],'rgba(25,224,255,.35)',.2);},
  function(g,c){RR(g,-.2,0,1.6,1.5,.3,'#1a2740');SH(g,-.2,0,1.4,1.4);C(g,.8,0,.5,'#0b1426','#19e0ff',.07);C(g,.8,0,.28+.06*Math.sin(c.t*9),'#8cf4ff');g.save();g.globalCompositeOperation='lighter';g.globalAlpha=.55+.2*Math.sin(c.t*30);P(g,[1.2,-.12,4,-.03,4,.03,1.2,.12],'#19e0ff');g.restore();C(g,3.9,0,.12+.05*Math.sin(c.t*30),'#fff');})
];
/* ---- aircraft ---- */
function air(name,cols,seg,head){return MV(name,'Aircraft',cols,seg,head);}
var AIRS=[
 air('Jumbo Jet',['#f2f4f8','#2a5fc0'],function(g,c){slab(g,'#f2f4f8',.62);g.fillStyle='#2a5fc0';g.fillRect(-.62,-.06,1.22,.12);for(var q=-1;q<=1;q+=2)for(var k=0;k<2;k++)C(g,-.2-k*.28,q*.34,.06,'#25405e');
    if(c.i%6===3){P(g,[-.2,-.5,.35,-.5,-.9,-2.4,-1.15,-2.4],'#dfe3ea','#9aa3b0',.03);P(g,[-.2,.5,.35,.5,-.9,2.4,-1.15,2.4],'#dfe3ea','#9aa3b0',.03);RR(g,-.35,1.25,.6,.3,.1,'#8a93a3');RR(g,-.35,-1.25,.6,.3,.1,'#8a93a3');}
    if(c.i===c.n-1){P(g,[-.2,-.4,.3,-.4,-.7,-1.5,-.95,-1.5],'#dfe3ea');P(g,[-.2,.4,.3,.4,-.7,1.5,-.95,1.5],'#dfe3ea');L(g,[-.2,0,.4,0],'#2a5fc0',.3);}},
  function(g,c){E(g,.2,0,1.5,.68,0,'#f2f4f8');SH(g,.2,0,2.6,1.2);P(g,[.7,-.35,1.15,-.1,1.15,.1,.7,.35],'#16222e');L(g,[.9,-.36,.9,.36],'#4a5a70',.03);C(g,1.55,0,.14,'#e0e4ea');g.fillStyle='#2a5fc0';g.fillRect(-.9,-.05,1.2,.1);}),
 air('Fighter Jet',['#6a7480','#d2342a'],function(g,c){slab(g,'#6a7480',.5);var h=hsh(Math.floor((c.i*c.sp)/.5)*2.3);C(g,-.3,(h-.5)*.5,.15,'#59626d');g.fillStyle='#4a525c';g.fillRect(-.62,-.04,1.22,.08);
    if(c.i%6===3){P(g,[.2,-.4,-.9,-.4,-.5,-2.0],'#7a8490','#444',.03);P(g,[.2,.4,-.9,.4,-.5,2.0],'#7a8490','#444',.03);C(g,-.5,1.5,.06,'#d2342a');C(g,-.5,-1.5,.06,'#d2342a');}
    if(c.i===c.n-1){P(g,[0,-.25,-.9,-1.0,-1.0,-.2],'#6a7480');P(g,[0,.25,-.9,1.0,-1.0,.2],'#6a7480');L(g,[-.3,0,0,0],'#222',.3);flame(g,c,-.55,1.6,.24,'#ff8a1a','#fff2a0');}},
  function(g,c){P(g,[-.8,-.6,-.8,.6,2.1,0],'#6a7480','#3a4048',.04);P(g,[-.6,-.5,-.6,.5,-1.6,.8,-1.6,-.8],'#7a8490');E(g,.5,0,.7,.3,0,'#1a2a3a');E(g,.62,-.07,.3,.1,0,'rgba(255,255,255,.35)');C(g,1.9,0,.07,'#222');}),
 air('Biplane',['#e8c84a','#c0392b'],function(g,c){slab(g,'#e8c84a',.42);for(var y=-.3;y<=.3;y+=.6)L(g,[-.6,y,0,y],'rgba(0,0,0,.25)',.03);
    if(c.i%5===2){RR(g,-.2,0,.55,3.0,.08,'#c0392b','#7a1a12',.03);RR(g,-.2,0,.55,2.4,.08,'rgba(255,255,255,.2)');L(g,[-.2,-1.0,-.2,1.0],'#3a2a1a',.04);C(g,-.2,1.25,.12,'#f2f2f2','#c0392b',.03);C(g,-.2,-1.25,.12,'#f2f2f2','#c0392b',.03);}
    if(c.i===c.n-1){RR(g,-.4,0,.4,1.7,.06,'#c0392b');RR(g,-.62,0,.12,.55,.04,'#c0392b');}},
  function(g,c){E(g,-.1,0,1.3,.52,0,'#e8c84a');SH(g,-.1,0,2.2,.9);C(g,.9,0,.5,'#8a8f99','#444',.05);g.save();g.translate(1.4,0);g.rotate(c.t*35);g.fillStyle='rgba(60,60,70,.35)';g.fillRect(-.06,-1.3,.12,2.6);g.restore();C(g,1.4,0,.1,'#222');E(g,.0,0,.3,.22,0,'#16222e');}),
 air('Blimp',['#c9ced8','#e8352e'],function(g,c){RR(g,0,0,1.22,1.9,.3,'#c9ced8');var gr=g.createLinearGradient(0,-.95,0,.95);gr.addColorStop(0,'rgba(255,255,255,.55)');gr.addColorStop(.5,'rgba(255,255,255,0)');gr.addColorStop(1,'rgba(0,0,0,.4)');g.fillStyle=gr;g.fillRect(-.63,-.95,1.22,1.9);g.fillStyle='rgba(0,0,0,.28)';g.fillRect(-.63,-.95,.05,1.9);g.fillStyle='#e8352e';g.fillRect(-.45,-.95,.14,1.9);if(c.i%6===3){RR(g,-.3,0,.6,.5,.12,'#555');}if(c.i===c.n-1){P(g,[0,-.9,-.9,-1.6,-.9,-.5],'#e8352e');P(g,[0,.9,-.9,1.6,-.9,.5],'#e8352e');}},
  function(g,c){E(g,0,0,1.5,1.0,0,'#c9ced8');var gr=g.createRadialGradient(-.3,-.4,.1,0,0,1.5);gr.addColorStop(0,'rgba(255,255,255,.6)');gr.addColorStop(1,'rgba(0,0,0,.25)');g.fillStyle=gr;g.beginPath();g.ellipse(0,0,1.5,1.0,0,0,TAU);g.fill();E(g,.8,0,.3,.22,0,'#16222e');g.fillStyle='#e8352e';g.fillRect(-.5,-1.0,.16,2.0);}),
 air('Balloon Fleet',['#ff6b3d','#2a9df4','#ffd23a'],function(g,c){if(c.i%2)return;var k=(c.i>>1)%3,col=['#ff6b3d','#2a9df4','#ffd23a'][k],bob=Math.sin(c.t*2+c.i)*.06;C(g,0,bob,.9,mix(col,'k',.3));for(var q=-3;q<=3;q++){g.save();g.translate(0,bob);g.rotate(q*.28);E(g,0,0,.88,.18,0,(q%2)?col:mix(col,'w',.5));g.restore();}__drawSphere(g,col,-.9,bob-.9,1.8,1.8);for(var q=-1;q<=1;q+=2)L(g,[0,bob,0,bob],'#000',.01);RR(g,0,bob,.25,.2,.03,'#6a4a2a');},
  function(g,c){C(g,0,0,1.1,'#d83a2a');for(var q=-3;q<=3;q++){g.save();g.rotate(q*.28);E(g,0,0,1.06,.22,0,(q%2)?'#d83a2a':'#ffe0a0');g.restore();}C(g,-.3,-.35,.5,'rgba(255,255,255,.2)');var f=.8+.3*Math.sin(c.t*20);P(g,[0,-.12,-.9*f,0,0,.12],'#ffb02a');}),
 air('Space Shuttle',['#f2f4f8','#14161c'],function(g,c){slab(g,'#f2f4f8',.7);g.fillStyle='#14161c';g.fillRect(-.62,-.7,1.22,.1);g.fillRect(-.62,.6,1.22,.1);g.fillStyle='rgba(60,60,70,.22)';for(var k=0;k<4;k++)g.fillRect(-.6+k*.3,-.5,.04,1.0);
    if(c.i%6===3){P(g,[.3,-.6,-.9,-.6,-.6,-2.4],'#14161c');P(g,[.3,.6,-.9,.6,-.6,2.4],'#14161c');P(g,[.25,-.6,-.85,-.6,-.6,-2.2],'#f2f4f8');P(g,[.25,.6,-.85,.6,-.6,2.2],'#f2f4f8');}
    if(c.i===c.n-1){for(var q=-1;q<=1;q++){C(g,-.5,q*.35,.17,'#3a3d46');flame(g,c,-.6,1.4,.13,'#7aa8ff','#fff');}}},
  function(g,c){P(g,[-.8,-.7,-.8,.7,1.7,.0],'#14161c');P(g,[-.8,-.6,-.8,.6,1.3,0],'#f2f4f8');P(g,[.3,-.3,.8,-.1,.8,.1,.3,.3],'#16222e');L(g,[-.8,0,1.7,0],'rgba(0,0,0,.2)',.03);}),
 air('V2 Rocket',['#f2f4f8','#14161c'],function(g,c){slab(g,((c.i/3)|0)%2?'#14161c':'#f2f4f8',.6);g.fillStyle='rgba(255,255,255,.2)';g.fillRect(-.62,-.6,1.2,.2);
    if(c.i%8===0){P(g,[.4,-.5,-.8,-.5,-.8,-1.8],'#d2342a','#7a1a12',.03);P(g,[.4,.5,-.8,.5,-.8,1.8],'#d2342a','#7a1a12',.03);}
    if(c.i===c.n-1){flame(g,c,-.6,2.6,.3,'#ff6a1a','#ffe38a');}},
  function(g,c){P(g,[-.8,-.62,-.8,.62,2.0,0],'#d2342a','#7a1a12',.04);L(g,[-.8,0,2.0,0],'rgba(255,255,255,.25)',.05);C(g,.2,0,.2,'#16222e','#cfd5df',.05);}),
 air('Paper Plane',['#ffffff','#c8d3e6'],function(g,c){slab(g,'#fdfdff',.78);g.fillStyle='#d6dfef';g.fillRect(-.62,-.78,1.22,.34);g.fillStyle='#e6ecf7';g.fillRect(-.62,.44,1.22,.34);L(g,[-.64,0,.0,0],'#9aa8c4',.04);var j=Math.floor(c.i*c.sp/.8);L(g,[-.6,-.78,-.1,-.45],'rgba(120,140,180,.5)',.03);},
  function(g,c){P(g,[-.9,-.9,-.9,.9,2.3,0],'#f4f7ff','#9aa8c4',.04);P(g,[-.9,-.9,-.9,0,2.3,0],'#d6dfef');P(g,[-.9,.9,-.9,0,2.3,0],'#e8eef9');L(g,[-.9,0,2.3,0],'#9aa8c4',.05);}),
 air('Glider',['#f7fbff','#3a7bd5'],function(g,c){slab(g,'#f7fbff',.3);L(g,[-.62,0,0,0],'#3a7bd5',.1);if(c.i%3===1){RR(g,-.3,0,.38,4.4,.14,'#f7fbff','#9aa8c4',.03);RR(g,-.3,0,.38,.12,.02,'#3a7bd5');RR(g,-.3,1.7,.38,.6,.1,'#3a7bd5');RR(g,-.3,-1.7,.38,.6,.1,'#3a7bd5');}if(c.i===c.n-1){RR(g,-.4,0,.36,1.5,.08,'#f7fbff','#9aa8c4',.03);}},
  function(g,c){E(g,0,0,1.5,.38,0,'#f7fbff');E(g,.4,0,.55,.28,0,'#7ac0ff');E(g,.5,-.08,.25,.1,0,'rgba(255,255,255,.55)');L(g,[-1.2,0,-1.9,0],'#3a7bd5',.12);})
];
NEWS=NEWS.concat(HELIS,DRILLS,AIRS);

/* ================= NEW 400: machines part B (ships, rails, construction, space, rides) ================= */
function wake(g,c,x,w){g.strokeStyle='rgba(255,255,255,.5)';g.lineWidth=.06;g.beginPath();for(var s=-1;s<=1;s+=2){var a=c.i*c.sp-x;g.moveTo(x,s*(w+.05));g.lineTo(x-.5,s*(w+.15+Math.sin(a*3-c.t*6)*.06));}g.stroke();}
function planks(g,c,w,c1,c2){g.fillStyle=c1;g.fillRect(-.64,-w,1.24,w*2);g.fillStyle=c2;for(var y=-w+.22;y<w;y+=.28)g.fillRect(-.64,y,1.24,.025);perOv(g,c,1.1,0,function(g,x,j){g.fillRect(x-.01,-w+.28*(j%3),.025,.28);});}
var SHIPS=[
 MV('Pirate Ship','Ships & Boats',['#7a4a22','#f2e8c8'],function(g,c){RR(g,0,0,1.24,1.9,.12,'#5a3414');planks(g,c,.8,'#8a5a2a','rgba(0,0,0,.35)');g.fillStyle='rgba(255,255,255,.14)';g.fillRect(-.64,-.8,1.24,.25);
    if(c.i%5===2){RR(g,-.3,0,.18,2.7,.04,'#efe5c4','#b8aa80',.03);C(g,-.3,0,.16,'#4a2a10');if((c.i/5|0)%2){C(g,-.3,0,.0,'#000');C(g,-.3,-.45,.1,'#222');C(g,-.3,.45,.1,'#222');}}
    if(c.i===c.n-1){RR(g,-.5,0,.3,1.7,.1,'#5a3414');C(g,-.45,0,.12,'#ffd23a');}},
  function(g,c){P(g,[-.9,-1.0,-.2,-1.0,1.4,-.35,2.1,0,1.4,.35,-.2,1.0,-.9,1.0],'#5a3414','#2e1a08',.05);P(g,[-.7,-.8,0,-.8,1.3,-.25,1.9,0,1.3,.25,0,.8,-.7,.8],'#8a5a2a');L(g,[2.1,0,2.5,-.2],'#c9a227',.1);C(g,2.5,-.2,.1,'#c9a227');RR(g,-.2,0,.16,2.4,.05,'#efe5c4');var w=Math.sin(c.t*4)*.15;P(g,[-.2,-.05,-1.4,-.4+w,-1.4,.3+w],'#222');C(g,-.9,w*.4-.05,.12,'#fff');}),
 MV('Viking Longship','Ships & Boats',['#b8793a','#c0392b'],function(g,c){RR(g,0,0,1.24,1.5,.3,'#6a3f1c');planks(g,c,.7,'#a86a30','rgba(0,0,0,.3)');if(c.i%2===0){C(g,-.3,.82,.3,(c.i>>1)%2?'#c0392b':'#f2c230','#4a2a10',.04);C(g,-.3,-.82,.3,(c.i>>1)%2?'#f2c230':'#c0392b','#4a2a10',.04);C(g,-.3,.82,.08,'#aaa');C(g,-.3,-.82,.08,'#aaa');}
    if(c.i%6===0){var sw=Math.sin(c.odo/c.r*.9+c.i*.6)*.6;L(g,[-.3,.9,-.3+sw,1.8],'#6a3f1c',.08);L(g,[-.3,-.9,-.3+sw,-1.8],'#6a3f1c',.08);}},
  function(g,c){P(g,[-.9,-.95,.5,-.9,2.0,-.2,2.0,.2,.5,.9,-.9,.95],'#6a3f1c','#2e1a08',.04);P(g,[-.7,-.75,.5,-.7,1.7,-.12,1.7,.12,.5,.7,-.7,.75],'#a86a30');L(g,[2.0,-.2,2.35,-.7,2.1,-1.1],'#6a3f1c',.16);L(g,[2.0,.2,2.35,.7,2.1,1.1],'#6a3f1c',.16);C(g,2.1,-1.1,.1,'#e8dcc0');C(g,2.1,1.1,.1,'#e8dcc0');RR(g,0,0,.8,.5,.1,'#c0392b','#f2c230',.05);}),
 MV('Submarine','Ships & Boats',['#f2c230','#2a2f3a'],function(g,c){RR(g,0,0,1.24,1.7,.5,'#f2c230');SH(g,0,0,1.1,1.6);if(c.i%3===0){C(g,-.3,0,.2,'#2a2f3a');C(g,-.3,0,.14,'#7ad0ff');C(g,-.34,-.04,.04,'#fff');}if(c.i%9===4){RR(g,-.3,0,.55,.7,.2,'#d9a820');C(g,-.3,0,.12,'#444');}
    if(c.i%5===1){var b=(c.t*.8+c.i*.37)%1;C(g,.1,(b-.5)*1.6,.05,null,'rgba(255,255,255,.6)',.025);}if(c.i===c.n-1){L(g,[-.5,-.2,-.5,.2],'#2a2f3a',.16);rotor(g,c,-.6,0,.55,3,'#2a2f3a',16);}},
  function(g,c){E(g,.2,0,1.5,.88,0,'#f2c230');SH(g,.2,0,2.6,1.5);C(g,.5,0,.28,'#d9a820');C(g,.5,0,.14,'#2a2f3a');L(g,[.5,0,1.1,0],'#444',.07);C(g,1.1,0,.07,'#444');C(g,1.1,0,.05,'#7ad0ff');E(g,1.0,-.28,.3,.1,.2,'rgba(255,255,255,.3)');}),
 MV('Speedboat','Ships & Boats',['#ffffff','#1ea0ff'],function(g,c){wake(g,c,-.6,.6);RR(g,0,0,1.24,1.2,.3,'#ffffff');g.fillStyle='#1ea0ff';g.fillRect(-.64,-.12,1.24,.24);SH(g,0,0,1.1,1.1);if(c.i%5===0){RR(g,-.3,0,.3,.7,.1,'#1a2a3a');}if(c.i===c.n-1){RR(g,-.5,0,.3,.5,.06,'#222');var f=Math.sin(c.t*30);C(g,-.9,0,.25+f*.03,'rgba(255,255,255,.7)');}},
  function(g,c){wake(g,c,-.5,.7);P(g,[-.9,-.75,.5,-.7,2.1,0,.5,.7,-.9,.75],'#ffffff','#9aa8c4',.04);P(g,[-.9,-.12,1.9,-.02,1.9,.02,-.9,.12],'#1ea0ff');E(g,.4,0,.45,.4,0,'#1a2a3a');E(g,.5,-.1,.2,.1,0,'rgba(255,255,255,.4)');C(g,-.5,0,.14,'#c0392b');}),
 MV('Aircraft Carrier','Ships & Boats',['#7a8290','#f2c230'],function(g,c){RR(g,0,0,1.24,2.0,.05,'#5f6772');g.fillStyle='#4a5260';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='#f2f4f8';g.fillRect(-.64,-.03,1.24,.06);perOv(g,c,1.0,0,function(g,x){g.fillRect(x-.2,-.03,.4,.06);});g.fillStyle='#f2c230';g.fillRect(-.64,.85,1.24,.04);if(c.i%7===3){P(g,[-.1,0,-.5,-.2,-.5,.2],'#8a93a3');P(g,[-.3,-.5,-.3,.5,-.45,0],'#8a93a3');}},
  function(g,c){RR(g,.1,0,2.2,2.0,.4,'#5f6772');RR(g,-.2,.7,.9,.55,.08,'#8a93a3');C(g,-.2,.7,.2,'#2a2f3a');L(g,[-.2,.7,-.2+Math.cos(c.t*3)*.4,.7+Math.sin(c.t*3)*.4],'#fff',.05);g.fillStyle='#f2f4f8';g.fillRect(.3,-.03,1.6,.06);P(g,[.4,-.4,.4,-.7,.6,-.55],'#c0c6d0');}),
 MV('Cruise Liner','Ships & Boats',['#f7f9fc','#d6453a'],function(g,c){RR(g,0,0,1.24,1.8,.3,'#f7f9fc');g.fillStyle='#d6453a';g.fillRect(-.64,-.9,1.24,.1);g.fillRect(-.64,.8,1.24,.1);g.fillStyle='#2a6fb0';for(var k=0;k<4;k++){g.fillRect(-.6+k*.3,-.62,.2,.14);g.fillRect(-.6+k*.3,.48,.2,.14);}if(c.i%7===0){RR(g,-.3,0,.5,.8,.1,'#d6453a');C(g,-.3,0,.25,'#2a2f3a');}if(c.i%7===4){RR(g,-.3,0,.8,.5,.2,'#4fc3f7');}},
  function(g,c){P(g,[-.9,-.9,.4,-.85,2.0,-.25,2.0,.25,.4,.85,-.9,.9],'#f7f9fc','#9aa8c4',.04);RR(g,0,0,.9,.9,.2,'#d6453a');RR(g,.1,0,.6,.5,.1,'#2a6fb0');C(g,-.2,0,.2,'#2a2f3a');}),
 MV('Paddle Steamer','Ships & Boats',['#f0e0b0','#c0392b'],function(g,c){RR(g,0,0,1.24,1.5,.1,'#f0e0b0');g.fillStyle='rgba(120,80,30,.25)';for(var k=0;k<5;k++)g.fillRect(-.6,-.7+k*.3,1.2,.03);if(c.i%6===1){for(var s=-1;s<=1;s+=2){var a=c.t*4;RR(g,-.3,s*1.05,.7,.4,.05,'#c0392b');for(var q=0;q<5;q++)L(g,[-.3+Math.cos(a+q*1.26)*.28,s*1.05+Math.sin(a+q*1.26)*.18,-.3,s*1.05],'#f0e0b0',.05);}}if(c.i%6===4){C(g,-.3,0,.3,'#2a2f3a');}},
  function(g,c){RR(g,.1,0,2.2,1.6,.4,'#f0e0b0','#9a8a50',.04);RR(g,-.1,0,1.0,1.0,.1,'#c0392b');RR(g,.1,0,.5,.6,.1,'#f2f4f8');C(g,.9,0,.2,'#2a2f3a');var sm=(c.t*1.2)%1;C(g,.9-sm*1.2,0,.15+sm*.3,'rgba(220,220,230,'+(.5-sm*.45)+')');}),
 MV('Canoe Paddlers','Ships & Boats',['#c88a4a','#2a7a4a'],function(g,c){E(g,0,0,.9,.62,0,'#c88a4a','#7a4a1a',.05);E(g,0,0,.6,.34,0,'#a87038');if(c.i%3===0){C(g,-.2,0,.22,'#e0b080');C(g,-.2,0,.15,(c.i/3|0)%2?'#2a7a4a':'#c0392b');var sw=Math.sin(c.t*4+c.i);L(g,[-.2,.2,-.2+sw*.3,1.2],'#6a4a1a',.07);E(g,-.2+sw*.3,1.25,.07,.28,0,'#6a4a1a');}},
  function(g,c){P(g,[-.9,-.7,.5,-.7,2.2,0,.5,.7,-.9,.7],'#c88a4a','#7a4a1a',.05);P(g,[-.7,-.45,.4,-.45,1.7,0,.4,.45,-.7,.45],'#a87038');C(g,.1,0,.3,'#e0b080');C(g,.1,0,.22,'#2a7a4a');for(var s=-1;s<=1;s+=2){var sw=Math.sin(c.t*4+s);L(g,[.1,s*.3,.1+sw*.4,s*1.3],'#6a4a1a',.08);E(g,.1+sw*.4,s*1.35,.08,.3,0,'#6a4a1a');}})
];
/* ---- trains and rails ---- */
function rail(name,cols,seg,head){return MV(name,'Trains & Rails',cols,seg,head);}
var RAILS=[
 rail('Bullet Train',['#f4f6fa','#1d5fd1'],function(g,c){RR(g,0,0,1.24,1.7,.4,'#f4f6fa');SH(g,0,0,1.15,1.6);g.fillStyle='#1d5fd1';g.fillRect(-.64,-.12,1.24,.24);g.fillStyle='#2a3a52';for(var k=0;k<3;k++){g.fillRect(-.55+k*.4,-.6,.28,.2);g.fillRect(-.55+k*.4,.4,.28,.2);}},
  function(g,c){P(g,[-.8,-.85,.4,-.8,1.5,-.4,2.5,0,1.5,.4,.4,.8,-.8,.85],'#f4f6fa','#9aa8c4',.04);P(g,[.4,-.38,1.2,-.2,1.2,.2,.4,.38],'#1a2a3a');g.fillStyle='#1d5fd1';g.fillRect(-.8,-.1,1.5,.2);C(g,2.1,0,.08,'#fff6a0');}),
 rail('Monorail',['#c9ced8','#ff8a1a'],function(g,c){RR(g,0,0,1.24,1.3,.5,'#c9ced8');SH(g,0,0,1.15,1.2);RR(g,0,0,1.24,.3,.1,'#ff8a1a');g.fillStyle='#1a2a3a';for(var k=0;k<2;k++){g.fillRect(-.5+k*.5,-.55,.35,.18);g.fillRect(-.5+k*.5,.37,.35,.18);}if(c.i%5===0){RR(g,.0,0,.12,1.5,.02,'#555');}},
  function(g,c){E(g,.3,0,1.6,.75,0,'#c9ced8');SH(g,.3,0,2.8,1.3);E(g,.8,0,.7,.45,0,'#1a2a3a');E(g,.85,-.1,.3,.12,0,'rgba(255,255,255,.4)');g.fillStyle='#ff8a1a';g.fillRect(-.9,-.1,1.4,.2);}),
 rail('City Tram',['#f2c230','#c0392b'],function(g,c){RR(g,0,0,1.24,1.7,.1,'#f2c230');SH(g,0,0,1.15,1.6);g.fillStyle='#2a3a52';for(var k=0;k<2;k++){g.fillRect(-.55+k*.5,-.7,.38,.2);g.fillRect(-.55+k*.5,.5,.38,.2);}RR(g,-.2,0,.4,.1,.02,'#7a1a12');if(c.i%4===1){L(g,[-.4,-.4,-.1,0,-.4,.4,-.7,0,-.4,-.4],'#333',.05);C(g,-.4,0,.06,'#333');}},
  function(g,c){RR(g,.1,0,2.1,1.7,.2,'#f2c230','#a07a00',.04);RR(g,.9,0,.5,1.3,.1,'#1a2a3a');RR(g,.5,0,.4,.7,.05,'#f2f4f8','#555',.03);C(g,1.5,.6,.1,'#fff6a0');C(g,1.5,-.6,.1,'#fff6a0');RR(g,-.4,0,.5,.9,.06,'#c0392b');}),
 rail('Roller Coaster',['#e8352e','#2a9df4'],function(g,c){var col=['#e8352e','#2a9df4','#ffd23a'][((c.i/4)|0)%3];L(g,[-.64,-.5,.0,-.5],'#555',.07);L(g,[-.64,.5,.0,.5],'#555',.07);RR(g,0,0,1.0,1.3,.25,col);SH(g,0,0,.9,1.2);if(c.i%4===1){C(g,-.3,-.35,.18,'#f0c8a0');C(g,-.3,.35,.18,'#f0c8a0');var a=Math.sin(c.t*6+c.i);L(g,[-.3,-.35,-.1,-.75+a*.15],'#f0c8a0',.07);L(g,[-.3,.35,-.1,.75-a*.15],'#f0c8a0',.07);C(g,-.3,-.35,.19,null,'#222',.04);}RR(g,.25,0,.08,1.3,.02,'#444');},
  function(g,c){RR(g,.1,0,2.2,1.5,.5,'#e8352e');SH(g,.1,0,2.0,1.4);P(g,[1.2,-.5,2.1,-.2,2.1,.2,1.2,.5],'#1a2a3a');C(g,1.8,.35,.12,'#fff6a0');C(g,1.8,-.35,.12,'#fff6a0');L(g,[.3,-.7,.3,.7],'#444',.1);}),
 rail('Cable Car',['#e0e6ee','#d83a2a'],function(g,c){L(g,[-.64,0,.0,0],'#222',.06);if(c.i%3===0){RR(g,-.3,0,.9,1.2,.25,'#d83a2a');RR(g,-.3,0,.7,.9,.2,'#cfe8f5');L(g,[-.3,-.45,-.3,.45],'#d83a2a',.05);C(g,-.3,0,.07,'#444');var sw=Math.sin(c.t*2+c.i)*.05;C(g,-.3+sw,0,.0,'#000');}},
  function(g,c){C(g,0,0,.95,'#444');C(g,0,0,.8,'#8a93a3');g.save();g.rotate(c.t*3);L(g,[-.7,0,.7,0],'#444',.08);L(g,[0,-.7,0,.7],'#444',.08);g.restore();C(g,0,0,.15,'#222');L(g,[-1.5,0,1.8,0],'#222',.06);}),
 rail('Freight Train',['#c0502d','#2f6fb0','#d9a82a'],function(g,c){var cl=['#c0502d','#2f6fb0','#d9a82a','#3a8a5a','#7a4a9a'][((c.i/6)|0)%5];RR(g,0,0,1.24,1.7,.04,cl);g.fillStyle='rgba(0,0,0,.28)';for(var k=0;k<5;k++)g.fillRect(-.6+k*.24,-.85,.07,1.7);g.fillStyle='rgba(255,255,255,.18)';g.fillRect(-.64,-.85,1.24,.18);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(-.64,.5,1.24,.35);},
  function(g,c){RR(g,.1,0,2.2,1.6,.15,'#2a3a52');RR(g,.0,0,1.2,1.5,.1,'#e8a21c');RR(g,-.35,0,.6,.9,.08,'#1a2a3a');RR(g,.6,0,.3,1.3,.05,'#555');C(g,1.2,.55,.12,'#fff6a0');C(g,1.2,-.55,.12,'#fff6a0');g.fillStyle='#c0392b';g.fillRect(.15,-.75,.2,1.5);}),
 rail('Subway Train',['#c9ced8','#19a65a'],function(g,c){RR(g,0,0,1.24,1.7,.12,'#c9ced8');g.fillStyle='rgba(60,70,85,.28)';for(var k=0;k<9;k++)g.fillRect(-.62+k*.14,-.85,.04,1.7);g.fillStyle='#19a65a';g.fillRect(-.64,-.62,1.24,.1);g.fillRect(-.64,.52,1.24,.1);g.fillStyle='#2a3a52';if(c.i%4<2){g.fillRect(-.4,-.45,.5,.3);g.fillRect(-.4,.15,.5,.3);}},
  function(g,c){RR(g,.1,0,2.1,1.7,.2,'#c9ced8','#7a8290',.04);RR(g,.9,0,.5,1.3,.1,'#1a2a3a');for(var k=0;k<7;k++)L(g,[-.7+k*.14,-.8,-.7+k*.14,.8],'rgba(60,70,85,.3)',.03);g.fillStyle='#19a65a';g.fillRect(-.7,-.15,1.6,.1);C(g,1.5,.5,.1,'#fff6a0');C(g,1.5,-.5,.1,'#fff6a0');})
];
/* ---- construction ---- */
function cons(name,cols,seg,head){return MV(name,'Construction',cols,seg,head);}
var CONS=[
 cons('Excavator',['#f2b21c','#3a3f48'],function(g,c){track(g,c,-.32,.92,1.2);track(g,c,-.32,-.92,1.2);RR(g,0,0,1.22,1.5,.1,'#f2b21c');SH(g,0,0,1.15,1.4);if(c.i%6===2){RR(g,-.3,0,.8,1.0,.15,'#f2b21c','#a07a00',.04);RR(g,-.3,0,.5,.7,.1,'#2a4a6a');C(g,-.3,.55,.08,'#ff8a1a');}},
  function(g,c){track(g,c,.1,.95,2.2);track(g,c,.1,-.95,2.2);RR(g,.1,0,1.8,1.5,.2,'#f2b21c');SH(g,.1,0,1.6,1.4);RR(g,-.2,0,.7,.9,.12,'#2a4a6a');var a=Math.sin(c.t*1.6)*.35;g.save();g.translate(.7,0);L(g,[0,0,1.3,a*.3],'#d89a10',.22);L(g,[1.3,a*.3,2.0,a*.9],'#d89a10',.18);g.translate(2.0,a*.9);g.rotate(a*.8);P(g,[0,-.4,.5,-.2,.5,.3,0,.45],'#8a8f99','#444',.04);g.restore();}),
 cons('Tower Crane',['#f4a21c','#f2f2f2'],function(g,c){RR(g,0,0,1.24,.7,.03,'#f4a21c');g.strokeStyle='#fff';g.lineWidth=.07;g.beginPath();var o=(c.i%2)?1:0;g.moveTo(-.62,-.35);g.lineTo(-.02,.35);g.moveTo(-.02,-.35);g.lineTo(-.62,.35);g.moveTo(-.62,-.33);g.lineTo(.0,-.33);g.moveTo(-.62,.33);g.lineTo(.0,.33);g.stroke();if(c.i===c.n-3){RR(g,-.3,0,.8,1.6,.05,'#8a8f99');}if(c.i%9===4){var sw=Math.sin(c.t*2+c.i)*.05;L(g,[-.3,.0,-.3+sw,.9],'#222',.03);RR(g,-.3+sw,.95,.2,.2,.04,'#c0392b');}},
  function(g,c){RR(g,.1,0,1.8,1.3,.1,'#f4a21c');RR(g,-.2,0,.7,.9,.1,'#2a4a6a');C(g,.7,0,.4,'#8a8f99','#444',.05);g.save();g.rotate(Math.sin(c.t*.8)*.12);L(g,[-.8,0,2.6,0],'#f4a21c',.2);g.strokeStyle='#fff';g.lineWidth=.05;g.beginPath();for(var k=0;k<7;k++){g.moveTo(-.8+k*.5,-.1);g.lineTo(-.55+k*.5,.1);g.lineTo(-.3+k*.5,-.1);}g.stroke();var hx=1.8+Math.sin(c.t*1.3)*.3;L(g,[hx,0,hx,0],'#222',.03);C(g,hx,.0,.12,'#444');g.restore();}),
 cons('Forklift Convoy',['#e8a21c','#6a4a2a'],function(g,c){RR(g,0,0,1.22,1.8,.04,'#8a8f99');g.fillStyle='#6a4a2a';g.fillRect(-.6,-.85,1.18,.14);g.fillRect(-.6,-.1,1.18,.14);g.fillRect(-.6,.65,1.18,.14);if(c.i%3===0){RR(g,-.3,0,.8,.9,.04,'#c8964a','#8a5a1a',.03);L(g,[-.7,-.45,.1,.45],'#8a5a1a',.04);L(g,[-.7,.45,.1,-.45],'#8a5a1a',.04);}},
  function(g,c){wheel(g,c,.5,.95,.7,.4);wheel(g,c,.5,-.95,.7,.4);wheel(g,c,-.6,.9,.8,.5);wheel(g,c,-.6,-.9,.8,.5);RR(g,-.1,0,1.7,1.5,.3,'#e8a21c');SH(g,-.1,0,1.5,1.4);g.strokeStyle='#222';g.lineWidth=.07;g.strokeRect(-.5,-.55,.8,1.1);RR(g,.2,0,.2,1.2,.04,'#555');var u=Math.sin(c.t*1.2)*.08;RR(g,1.5+u,.45,1.2,.16,.04,'#8a8f99');RR(g,1.5+u,-.45,1.2,.16,.04,'#8a8f99');C(g,-.6,0,.12,'#ff3030');}),
 cons('Steamroller',['#f2b21c','#555b66'],function(g,c){g.fillStyle='#2b2d33';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='#f2c230';perOv(g,c,.9,0,function(g,x){g.fillRect(x-.2,-.04,.4,.08);});g.fillStyle='rgba(255,255,255,.06)';for(var k=0;k<18;k++)g.fillRect(-.6+hsh(k+c.i*2.3)*1.1,-.9+hsh(k*3.1+c.i)*1.8,.04,.04);},
  function(g,c){RR(g,.9,0,.9,2.0,.1,'#8a909c','#555b66',.04);var ph=(c.odo/c.r*.4)%.3;g.strokeStyle='rgba(0,0,0,.25)';g.lineWidth=.05;g.beginPath();for(var k=-3;k<3;k++){g.moveTo(.55+k*.3+ph,-1.0);g.lineTo(.55+k*.3+ph,1.0);}g.save();g.beginPath();g.rect(.45,-1,.9,2);g.clip();g.stroke();g.restore();RR(g,-.4,0,1.5,1.4,.2,'#f2b21c');SH(g,-.4,0,1.3,1.3);RR(g,-.3,0,.6,.8,.1,'#2a4a6a');RR(g,-.9,0,.7,1.9,.1,'#8a909c');}),
 cons('Dump Truck',['#f2b21c','#6a6a72'],function(g,c){wheel(g,c,-.32,.98,.9,.45);wheel(g,c,-.32,-.98,.9,.45);RR(g,0,0,1.22,1.6,.08,'#f2b21c');SH(g,0,0,1.15,1.5);for(var k=0;k<7;k++){var hx=hsh(c.i*3.7+k)*1.0-.5,hy=hsh(c.i*1.3+k*5)*1.1-.55;C(g,hx-.05,hy,.14+hsh(k+c.i)*.1,'#7c7468');C(g,hx-.08,hy-.04,.06,'#a29a8c');}},
  function(g,c){wheel(g,c,.7,1.0,.9,.45);wheel(g,c,.7,-1.0,.9,.45);RR(g,.4,0,1.9,1.6,.2,'#f2b21c');SH(g,.4,0,1.7,1.5);RR(g,.9,0,.6,1.3,.1,'#2a4a6a');RR(g,1.5,0,.12,1.5,.04,'#555');C(g,1.6,.6,.1,'#fff6a0');C(g,1.6,-.6,.1,'#fff6a0');RR(g,-.1,0,.5,1.5,.05,'#d89a10');}),
 cons('Tow Truck',['#e03a2a','#f2f2f2'],function(g,c){var cl=['#2a9df4','#f2c230','#3a8a5a','#c9ced8','#9a4ac0'][((c.i/3)|0)%5];RR(g,0,0,1.14,1.5,.25,cl);SH(g,0,0,1.05,1.4);RR(g,-.2,0,.4,1.1,.1,'rgba(20,30,40,.7)');L(g,[-.6,0,.0,0],'rgba(0,0,0,.2)',.04);},
  function(g,c){wheel(g,c,.6,.98,.8,.4);wheel(g,c,.6,-.98,.8,.4);wheel(g,c,-.5,.98,.8,.4);wheel(g,c,-.5,-.98,.8,.4);RR(g,.2,0,2.0,1.6,.3,'#e03a2a');SH(g,.2,0,1.8,1.5);RR(g,.6,0,.6,1.2,.1,'#1a2a3a');RR(g,-.5,0,1.0,1.4,.06,'#f2f2f2');L(g,[-.2,0,-1.6,0],'#444',.12);C(g,-1.6,0,.1,'#222');var f=Math.floor(c.t*6)%2;C(g,.1,.55,.12,f?'#ffb02a':'#6a4a10');C(g,.1,-.55,.12,f?'#6a4a10':'#ffb02a');}),
 cons('Wrecking Crane',['#d8a21c','#444a55'],function(g,c){RR(g,0,0,1.22,.8,.02,'#6a707c');g.strokeStyle='#d8a21c';g.lineWidth=.1;g.beginPath();g.moveTo(-.62,-.4);g.lineTo(-.02,.4);g.moveTo(-.02,-.4);g.lineTo(-.62,.4);g.stroke();g.strokeStyle='#2a2d33';g.lineWidth=.06;g.strokeRect(-.6,-.4,.58,.8);},
  function(g,c){track(g,c,.1,.95,2.2);track(g,c,.1,-.95,2.2);RR(g,.1,0,1.8,1.5,.2,'#d8a21c');RR(g,-.2,0,.6,.9,.1,'#2a4a6a');var a=Math.sin(c.t*2.2);L(g,[.7,0,2.3,a*1.1],'#222',.07);L(g,[.5,0,.7,0],'#d8a21c',.3);C(g,2.3,a*1.1,.55,'#3a3d46','#15151a',.05);C(g,2.15,a*1.1-.15,.15,'rgba(255,255,255,.3)');}),
 cons('Street Sweeper',['#2a9a5a','#f2f2f2'],function(g,c){g.fillStyle='#3a3d46';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(255,255,255,.12)';for(var k=0;k<5;k++)g.fillRect(-.6,-.8+k*.38,1.2,.06);RR(g,-.3,0,.9,1.0,.1,'#2a9a5a','#1a6a3a',.04);C(g,-.3,0,.2,'#ffb02a');},
  function(g,c){wheel(g,c,.6,.98,.8,.4);wheel(g,c,.6,-.98,.8,.4);RR(g,.2,0,2.0,1.5,.3,'#2a9a5a');SH(g,.2,0,1.8,1.4);RR(g,.7,0,.6,1.1,.1,'#1a2a3a');for(var s=-1;s<=1;s+=2){g.save();g.translate(1.4,s*1.0);g.rotate(c.t*10*s);g.fillStyle='#d8a050';for(var k=0;k<8;k++){g.rotate(TAU/8);g.fillRect(0,-.04,.4,.08);}g.restore();C(g,1.4,s*1.0,.1,'#333');}C(g,-.3,0,.18,'#ffb02a');})
];
/* ---- space ---- */
function spc(name,cols,seg,head){return MV(name,'Space Craft',cols,seg,head);}
var SPACES=[
 spc('Lunar Rover',['#d9b84a','#8a8f99'],function(g,c){RR(g,0,0,1.22,1.3,.1,'#d9b84a');g.fillStyle='rgba(120,90,20,.35)';for(var k=0;k<6;k++)g.fillRect(-.6+k*.2,-.6,.1,1.2);if(c.i%3===1){for(var s=-1;s<=1;s+=2){C(g,-.3,s*1.05,.4,'#555b66');C(g,-.3,s*1.05,.28,'#8a8f99');g.save();g.translate(-.3,s*1.05);g.rotate(c.odo/c.r*.9);for(var k=0;k<6;k++){g.rotate(TAU/6);L(g,[0,0,.28,0],'#333',.04);}g.restore();}}},
  function(g,c){RR(g,.1,0,1.9,1.4,.2,'#d9b84a');for(var s=-1;s<=1;s+=2){C(g,.9,s*1.0,.45,'#555b66');C(g,.9,s*1.0,.3,'#8a8f99');C(g,-.4,s*1.0,.45,'#555b66');C(g,-.4,s*1.0,.3,'#8a8f99');}C(g,.8,0,.4,'#f2f2f2','#888',.04);C(g,.8,0,.2,'#e8a21c');L(g,[-.5,.3,-1.2,.7],'#ccc',.04);C(g,-1.2,.7,.2,null,'#ccc',.04);}),
 spc('Mars Rover',['#d98a5a','#f2f2f2'],function(g,c){RR(g,0,0,1.22,1.1,.08,'#2a3a6a');g.fillStyle='#4a6ab0';for(var k=0;k<3;k++)g.fillRect(-.6+k*.4,-.5,.3,1.0);for(var s=-1;s<=1;s+=2){if(c.i%2===0){RR(g,-.3,s*1.0,.55,.42,.1,'#2a2a30');g.fillStyle='#777';var ph=(c.odo/c.r*.5)%.18;for(var k=-1;k<2;k++)g.fillRect(-.45+k*.18+ph,s*1.0-.2,.05,.4);}}},
  function(g,c){RR(g,.0,0,1.7,1.3,.15,'#f2f2f2','#aaa',.04);RR(g,.2,0,1.0,.9,.08,'#2a3a6a');L(g,[.6,0,.6,0],'#222',.02);C(g,.3,0,.15,'#222');C(g,.3,0,.07,'#7df');L(g,[1.0,0,1.8,.3],'#ccc',.06);C(g,1.8,.3,.12,'#888');for(var s=-1;s<=1;s+=2)for(var x=-.7;x<=.9;x+=.8){RR(g,x,s*1.05,.55,.42,.1,'#2a2a30');}}),
 spc('Satellite',['#f0c840','#2a4a9a'],function(g,c){RR(g,0,0,1.24,.8,.04,'#e0b030');SH(g,0,0,1.15,.7);g.fillStyle='rgba(90,60,0,.3)';g.fillRect(-.6,-.3,1.2,.03);g.fillRect(-.6,.27,1.2,.03);if(c.i%3===1){RR(g,-.3,0,.6,3.3,.03,'#2a4a9a','#9ab',.03);g.strokeStyle='rgba(180,210,255,.5)';g.lineWidth=.03;g.beginPath();for(var y=-1.5;y<=1.6;y+=.4){g.moveTo(-.55,y);g.lineTo(-.05,y);}g.moveTo(-.3,-1.6);g.lineTo(-.3,1.6);g.stroke();}},
  function(g,c){RR(g,.1,0,1.4,1.3,.1,'#e0b030');SH(g,.1,0,1.3,1.2);g.save();g.translate(.9,0);g.rotate(c.t*1.2);E(g,0,0,.6,.28,0,'#e8e8f0','#888',.04);L(g,[0,0,.5,0],'#555',.05);C(g,.5,0,.07,'#ff4040');g.restore();L(g,[-.6,0,-1.2,0],'#999',.05);C(g,-1.2,0,.07,'#7df');}),
 spc('Space Station',['#eef1f6','#d9b84a'],function(g,c){var m=c.i%6;RR(g,0,0,1.22,m<3?1.0:1.4,.2,m<3?'#eef1f6':'#d9b84a');SH(g,0,0,1.1,1.2);g.fillStyle='#2a3a52';if(m<3)g.fillRect(-.4,-.15,.4,.3);if(m===3){RR(g,-.3,0,.7,3.6,.04,'#2a4a9a','#9ab',.03);L(g,[-.3,-1.7,-.3,1.7],'rgba(180,210,255,.6)',.03);}C(g,-.3,0,.07,Math.floor(c.t*2+c.i)%2?'#ff4040':'#702020');},
  function(g,c){C(g,0,0,.9,'#eef1f6','#9aa8c4',.05);C(g,0,0,.5,'#2a3a52');C(g,0,0,.3,'#4a6ab0');g.save();g.rotate(c.t*.5);for(var k=0;k<4;k++){g.rotate(Math.PI/2);L(g,[.5,0,.85,0],'#9aa8c4',.06);}g.restore();RR(g,-.5,0,.4,2.6,.04,'#2a4a9a');})
];
/* ---- more rides ---- */
function ride(name,cols,seg,head){return MV(name,'More Rides',cols,seg,head);}
var RIDES=[
 ride('Motorbike Gang',['#2a2a30','#e8352e'],function(g,c){if(c.i%3)return;var col=['#e8352e','#2a9df4','#f2c230'][(c.i/3|0)%3];wheel(g,c,-.1,0,.7,.2,'#111');RR(g,-.3,0,.7,.28,.1,col);RR(g,-.5,0,.25,.5,.08,'#222');C(g,-.2,0,.2,'#d8d8e0','#222',.04);L(g,[-.1,-.25,.1,-.6],'#aaa',.05);L(g,[-.1,.25,.1,.6],'#aaa',.05);},
  function(g,c){wheel(g,c,.7,0,.9,.25,'#111');wheel(g,c,-.7,0,.9,.25,'#111');RR(g,0,0,1.5,.4,.15,'#2a2a30');RR(g,-.3,0,.7,.32,.1,'#e8352e');C(g,-.1,0,.34,'#f2f2f2','#222',.05);C(g,.0,0,.2,'#2a2f3a');L(g,[.5,-.9,.5,.9],'#aaa',.08);C(g,1.3,0,.1,'#fff6a0');}),
 ride('Bicycle Chain',['#c9ced8','#e8352e'],function(g,c){var a=c.i*c.sp;if(c.i%2===0){RR(g,-.3,0,.6,.28,.14,'#444','#aaa',.05);C(g,-.3,0,.07,'#222');}L(g,[-.64,.28,.0,.28],'#222',.03);L(g,[-.64,-.28,.0,-.28],'#222',.03);if(c.i%8===0){C(g,-.3,0,.4,'#555');g.save();g.translate(-.3,0);g.rotate(c.t*3);for(var k=0;k<10;k++){g.rotate(TAU/10);L(g,[.3,0,.4,0],'#bbb',.05);}g.restore();C(g,-.3,0,.12,'#999');}},
  function(g,c){wheel(g,c,.9,0,1.2,.22,'#222');wheel(g,c,-.7,0,1.2,.22,'#222');L(g,[-.7,0,.9,0],'#e8352e',.14);L(g,[.5,-.8,.5,.8],'#aaa',.09);C(g,.5,-.8,.1,'#222');C(g,.5,.8,.1,'#222');C(g,-.1,0,.3,'#f0c8a0');C(g,-.1,0,.22,'#2a9df4');var p=c.t*6;L(g,[-.05,0,-.05+Math.cos(p)*.3,Math.sin(p)*.3+.3],'#444',.07);}),
 ride('Dune Buggies',['#e8a21c','#2a2a30'],function(g,c){if(c.i%2)return;L(g,[-.5,-.5,-.1,-.5,-.1,.5,-.5,.5],'#c0392b',.09);L(g,[-.5,-.5,-.5,.5],'#c0392b',.09);if((c.i>>1)%2){wheel(g,c,-.3,.98,.7,.45,'#1a1a1a');wheel(g,c,-.3,-.98,.7,.45,'#1a1a1a');}RR(g,-.3,0,.6,.8,.1,'#e8a21c');C(g,-.3,0,.18,'#f0c8a0');},
  function(g,c){wheel(g,c,.8,1.05,.9,.5,'#1a1a1a');wheel(g,c,.8,-1.05,.9,.5,'#1a1a1a');wheel(g,c,-.7,1.05,1.0,.55,'#1a1a1a');wheel(g,c,-.7,-1.05,1.0,.55,'#1a1a1a');RR(g,0,0,1.8,1.1,.25,'#e8a21c');SH(g,0,0,1.6,1.0);L(g,[-.6,-.5,.2,-.5,.2,.5,-.6,.5],'#c0392b',.09);C(g,-.1,0,.25,'#f0c8a0');C(g,-.1,0,.18,'#2a2f3a');C(g,1.0,.4,.1,'#fff6a0');C(g,1.0,-.4,.1,'#fff6a0');}),
 ride('Snowmobiles',['#e8eef7','#2a9df4'],function(g,c){g.fillStyle='rgba(255,255,255,.9)';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(150,190,230,.5)';g.fillRect(-.64,-.55,1.24,.12);g.fillRect(-.64,.43,1.24,.12);for(var k=0;k<4;k++){var hx=hsh(c.i*2.1+k)*1.1-.6,hy=hsh(c.i*4.3+k*7)*1.5-.75;C(g,hx,hy,.05,'rgba(160,190,230,.7)');}if(c.i%5===0){RR(g,-.3,0,.8,.6,.2,'#2a9df4');C(g,-.3,0,.18,'#f2f2f2');}},
  function(g,c){RR(g,-.5,.55,1.8,.28,.12,'#3a3f48');RR(g,-.5,-.55,1.8,.28,.12,'#3a3f48');RR(g,0,0,1.8,1.1,.4,'#2a9df4');SH(g,0,0,1.6,1.0);RR(g,.6,0,.3,1.3,.1,'#222');C(g,-.4,0,.28,'#f0c8a0');C(g,-.4,0,.2,'#f2f2f2');P(g,[1.0,-.3,1.7,0,1.0,.3],'#e8eef7','#9aa8c4',.04);C(g,1.5,.15,.08,'#fff6a0');}),
 ride('Hovercraft',['#f2f4f8','#e8352e'],function(g,c){RR(g,0,0,1.24,1.9,.3,'#2a2f3a');RR(g,0,0,1.2,1.62,.25,'#f2f4f8');g.fillStyle='#e8352e';g.fillRect(-.64,-.1,1.24,.2);g.fillStyle='rgba(180,220,255,'+(.25+.15*Math.sin(c.t*8+c.i))+')';g.fillRect(-.64,-.95,1.24,.12);g.fillRect(-.64,.83,1.24,.12);},
  function(g,c){RR(g,.1,0,2.3,2.0,.5,'#2a2f3a');RR(g,.1,0,2.1,1.7,.45,'#f2f4f8');RR(g,.6,0,.7,.9,.2,'#1a2a3a');rotor(g,c,-.4,0,.8,4,'#444',24);RR(g,-.4,0,.12,1.4,.04,'#e8352e');}),
 ride('Santa Sleigh',['#d62828','#ffd23a'],function(g,c){RR(g,0,0,1.22,1.5,.25,'#d62828');SH(g,0,0,1.1,1.4);if(c.i%3===0){var col=['#2a9df4','#2fb05a','#ffd23a','#fff'][(c.i/3|0)%4];RR(g,-.3,(c.i%2?.3:-.3),.4,.4,.05,col);L(g,[-.3,(c.i%2?.3:-.3)-.2,-.3,(c.i%2?.3:-.3)+.2],'#d62828',.05);}L(g,[-.64,.85,.0,.85],'#ffd23a',.1);L(g,[-.64,-.85,.0,-.85],'#ffd23a',.1);},
  function(g,c){L(g,[-.6,.85,1.2,.85],'#ffd23a',.12);L(g,[-.6,-.85,1.2,-.85],'#ffd23a',.12);RR(g,-.2,0,1.6,1.4,.3,'#d62828');SH(g,-.2,0,1.4,1.3);C(g,.3,0,.4,'#e8c8a0');C(g,.3,0,.3,'#fff');C(g,.3,0,.12,'#d62828');P(g,[.55,-.2,1.5,0,.55,.2],'#8a5a2b');C(g,1.5,0,.14,'#ff3030');L(g,[1.0,-.2,1.4,-.7,1.2,-.9],'#6a4a22',.07);L(g,[1.0,.2,1.4,.7,1.2,.9],'#6a4a22',.07);}),
 ride('Covered Wagons',['#f4ecd8','#8a5a2a'],function(g,c){RR(g,0,0,1.22,1.5,.05,'#8a5a2a');RR(g,0,0,1.0,1.3,.4,'#f4ecd8');g.strokeStyle='rgba(120,90,50,.5)';g.lineWidth=.04;g.beginPath();g.moveTo(-.6,0);g.lineTo(.6,0);g.stroke();perOv(g,c,.5,0,function(g,x){L(g,[x,-.65,x,.65],'rgba(120,90,50,.55)',.04);});if(c.i%4===1){for(var s=-1;s<=1;s+=2){RR(g,-.3,s*.92,.7,.2,.08,'#4a2a10');g.save();g.translate(-.3,s*.92);g.rotate(c.odo/c.r*.7);L(g,[-.3,0,.3,0],'#c89a5a',.05);L(g,[0,-.1,0,.1],'#c89a5a',.05);g.restore();}}},
  function(g,c){var sw=Math.sin(c.odo/c.r*1.0)*.2;E(g,.5,0,1.0,.55,0,'#8a5a2b','#4a2a10',.04);E(g,1.1,0,.55,.4,0,'#a06a35');C(g,1.7,-.15,.1,'#222');C(g,1.7,.15,.1,'#222');L(g,[1.5,-.3,1.8,-.55],'#f2e8d0',.07);L(g,[1.5,.3,1.8,.55],'#f2e8d0',.07);L(g,[.0,.4,-.5,.4],'#4a2a10',.05);}),
 ride('Tuk Tuks',['#35c46b','#ffd23a'],function(g,c){RR(g,0,0,1.22,1.4,.3,(c.i/2|0)%2?'#35c46b':'#ffd23a');SH(g,0,0,1.1,1.3);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(-.6,-.04,1.2,.08);if(c.i%4===1){g.fillStyle='#fff';g.fillRect(-.35,-.55,.3,.2);g.fillRect(-.35,.35,.3,.2);}},
  function(g,c){wheel(g,c,.9,0,.8,.35,'#111');wheel(g,c,-.6,.95,.8,.4,'#111');wheel(g,c,-.6,-.95,.8,.4,'#111');RR(g,0,0,1.9,1.5,.5,'#35c46b');SH(g,0,0,1.7,1.4);RR(g,-.2,0,1.0,1.1,.3,'#ffd23a');L(g,[.6,-.5,.6,.5],'#222',.07);C(g,1.0,0,.12,'#fff6a0');}),
 ride('Lawn Mowers',['#3aa84a','#e8352e'],function(g,c){var k=Math.floor((c.i*c.sp)/.6);g.fillStyle=(k%2)?'#4fc260':'#3aa84a';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(0,0,0,.08)';for(var q=-.8;q<.9;q+=.3)g.fillRect(-.64,q,1.24,.03);if(c.i%5===0){RR(g,-.3,0,.8,.7,.2,'#e8352e');C(g,-.2,0,.15,'#222');}},
  function(g,c){RR(g,.2,0,1.8,1.7,.3,'#e8352e');SH(g,.2,0,1.6,1.6);g.save();g.translate(.9,0);g.rotate(c.t*12);L(g,[-.6,0,.6,0],'rgba(220,220,230,.7)',.1);L(g,[0,-.6,0,.6],'rgba(220,220,230,.5)',.08);g.restore();C(g,-.4,0,.3,'#2a2f3a');L(g,[-.7,-.5,-1.3,-.5,-1.3,.5,-.7,.5],'#222',.07);for(var k=0;k<4;k++)C(g,-.1+hsh(k+Math.floor(c.t*10))*.2-1.2*0+.0,(hsh(k*2.1+Math.floor(c.t*10))-.5)*1.4,.04,'#7ad07a');}),
 ride('Ice Resurfacer',['#7ac0e8','#f2f4f8'],function(g,c){g.fillStyle='#d8eefb';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(255,255,255,.7)';g.fillRect(-.64,-.7,1.24,.1);g.fillRect(-.64,.1,1.24,.1);g.fillRect(-.64,.6,1.24,.1);g.fillStyle='rgba(122,192,232,.35)';var sh=(c.t*.6+c.i*.2)%1;g.fillRect(-.64,-.95+sh*1.8,1.24,.2);if(c.i%5===0){RR(g,-.3,0,.8,.7,.2,'#7ac0e8');}},
  function(g,c){wheel(g,c,.7,1.0,.8,.4,'#111');wheel(g,c,.7,-1.0,.8,.4,'#111');RR(g,.2,0,2.0,1.7,.3,'#f2f4f8','#9aa8c4',.04);SH(g,.2,0,1.8,1.6);RR(g,.7,0,.6,1.1,.1,'#1a2a3a');RR(g,-.5,0,1.0,1.4,.2,'#7ac0e8');C(g,-.5,0,.3,'#2a6fb0');var f=Math.floor(c.t*6)%2;C(g,1.2,.65,.08,f?'#ffb02a':'#6a4a10');}),
 ride('Combine Harvester',['#3aa84a','#f2c230'],function(g,c){g.fillStyle='#e8c860';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(150,110,30,.5)';for(var q=-.8;q<.9;q+=.22)g.fillRect(-.64,q,1.24,.05);if(c.i%5===0){RR(g,-.3,0,.8,1.0,.1,'#3aa84a');RR(g,-.3,0,.5,.6,.1,'#c8a050');}},
  function(g,c){wheel(g,c,.0,1.15,1.3,.55,'#1a1a1a');wheel(g,c,.0,-1.15,1.3,.55,'#1a1a1a');RR(g,-.1,0,1.9,1.9,.2,'#3aa84a');SH(g,-.1,0,1.7,1.8);RR(g,-.3,0,.8,.9,.1,'#2a4a6a');RR(g,1.35,0,.5,2.8,.1,'#555b66');g.save();g.beginPath();g.rect(.9,-1.4,1.0,2.8);g.clip();for(var k=0;k<4;k++){var a=c.t*5+k*1.57;g.fillStyle='#f2c230';g.fillRect(1.35+Math.cos(a)*.35-.07,-1.3,.14,2.6);}g.restore();}),
 ride('Snowplows',['#f2a21c','#c9ced8'],function(g,c){g.fillStyle='#4a4f58';g.fillRect(-.64,-.95,1.24,1.9);g.fillStyle='rgba(255,255,255,.55)';for(var k=0;k<7;k++){C(g,-.6+hsh(c.i*3+k)*1.2,(hsh(c.i*5+k*2)-.5)*1.7,.05+hsh(k)*.04,'rgba(255,255,255,.7)');}g.fillStyle='#f2a21c';g.fillRect(-.64,.8,1.24,.1);g.fillRect(-.64,-.9,1.24,.1);if(c.i%6===0){P(g,[-.3,-.4,.1,0,-.3,.4],'#f2a21c');}},
  function(g,c){wheel(g,c,.5,1.0,.9,.45,'#111');wheel(g,c,.5,-1.0,.9,.45,'#111');wheel(g,c,-.6,1.0,.9,.45,'#111');wheel(g,c,-.6,-1.0,.9,.45,'#111');RR(g,-.1,0,1.9,1.6,.3,'#f2a21c');SH(g,-.1,0,1.7,1.5);RR(g,.3,0,.6,1.1,.1,'#1a2a3a');P(g,[1.2,-1.6,2.0,-1.5,1.6,0,2.0,1.5,1.2,1.6,1.0,0],'#c9ced8','#7a8290',.05);C(g,-.5,0,.12,Math.floor(c.t*5)%2?'#ffb02a':'#6a4a10');}),
 ride('Skate Squad',['#e8352e','#2a9df4'],function(g,c){if(c.i%2)return;var col=['#e8352e','#2a9df4','#ffd23a','#9a4ac0','#2fb05a'][(c.i>>1)%5];RR(g,-.3,0,.9,.6,.3,col);RR(g,-.3,0,.8,.45,.2,'#222');for(var s=-1;s<=1;s+=2){C(g,-.55,s*.25,.1,'#eee');C(g,-.05,s*.25,.1,'#eee');}},
  function(g,c){RR(g,0,0,2.2,.8,.4,'#2a9df4');RR(g,0,0,2.0,.6,.3,'#222');for(var s=-1;s<=1;s+=2){C(g,-.8,s*.3,.12,'#eee');C(g,.8,s*.3,.12,'#eee');}C(g,.0,0,.42,'#f0c8a0');C(g,.0,0,.3,'#e8352e');L(g,[-.1,-.3,.4,-.9],'#f0c8a0',.12);L(g,[-.1,.3,.4,.9],'#f0c8a0',.12);}),
 ride('Go-Kart Grid',['#f2f2f2','#222'],function(g,c){var k=(c.i/2|0)%2;RR(g,0,0,1.22,1.6,.15,k?'#f2f2f2':'#222');g.fillStyle=k?'#222':'#f2f2f2';for(var a=0;a<3;a++)for(var b=0;b<3;b++)if((a+b)%2===0)g.fillRect(-.62+a*.41,-.8+b*.54,.41,.54);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(-.64,.5,1.24,.3);if(c.i%5===0){C(g,-.3,0,.22,'#e8352e');C(g,-.3,0,.14,'#222');}},
  function(g,c){wheel(g,c,.7,1.0,.7,.45,'#111');wheel(g,c,.7,-1.0,.7,.45,'#111');wheel(g,c,-.6,1.0,.8,.5,'#111');wheel(g,c,-.6,-1.0,.8,.5,'#111');RR(g,.0,0,1.9,1.3,.4,'#e8352e');SH(g,0,0,1.7,1.2);C(g,-.1,0,.34,'#f0c8a0');C(g,-.1,0,.26,'#222');C(g,-.1,0,.26,null,'#fff',.05);P(g,[1.0,-.5,1.5,-.2,1.5,.2,1.0,.5],'#222');})
];
NEWS=NEWS.concat(SHIPS,RAILS,CONS,SPACES,RIDES);

/* ================= NEW 400: fire and energy, animated (40) ================= */
var FXC='Fire & Energy';
function rp(o){return o.rmp||(o.rmp=rampOf(o.pal,16,false));}
function rim(g,W){g.fillStyle='rgba(255,255,255,.12)';g.fillRect(-.64,-W,.66,W*.4);g.fillStyle='rgba(0,0,0,.28)';g.fillRect(-.64,W*.45,.66,W*.55);g.fillStyle='rgba(0,0,0,.4)';g.fillRect(-.64,-W-.03,.66,.06);g.fillRect(-.64,W-.03,.66,.06);}
function glo(g,c,x,y,r,col,al){if(!c.hi)return;g.save();g.globalCompositeOperation='lighter';g.globalAlpha=al;C(g,x,y,r,col);g.restore();}
var BF={},TF={},HF={};
BF.fire=function(g,c,o){var r=rp(o),W=.92;for(var x=-.64;x<0;x+=.13){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var v=.5+.5*Math.sin(a*(o.fs||2.2)+k*1.3-c.t*(o.ft||6)+Math.sin(a*.9+k)*1.4);v*=1-Math.abs(k-2.5)/5*.55;g.fillStyle=r[Math.max(0,Math.min(15,(v*15)|0))];g.fillRect(x,-W+k*W/3,.14,W/3+.02);}}rim(g,W);};
BF.flow=function(g,c,o){var r=rp(o),W=.92;for(var x=-.64;x<0;x+=.1){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var v=.5+.5*Math.sin(a*(o.fs||1.6)-c.t*(o.ft||2.4)+Math.sin(k*1.1+a*.7)*1.2);g.fillStyle=r[Math.max(0,Math.min(15,(v*15)|0))];g.fillRect(x,-W+k*W/3,.11,W/3+.02);}}rim(g,W);};
BF.crack=function(g,c,o){var W=.92;g.fillStyle=o.pal[0];g.fillRect(-.64,-W,.66,W*2);var gl=.6+.4*Math.sin(c.t*2.5+c.i*.3);perOv(g,c,.5,0,function(g,x,j){var y0=(hsh(j*3.7)-.5)*1.2,p=[x,y0,x+.1,y0+.35*(hsh(j)-.3),x-.08,y0+.6,x+.1,y0+.9];g.globalAlpha=gl;L(g,p,o.pal[1],.14);L(g,p,o.pal[2],.06);g.globalAlpha=1;});rim(g,W);};
BF.ember=function(g,c,o){var W=.92;g.fillStyle=o.pal[0];g.fillRect(-.64,-W,.66,W*2);for(var k=0;k<8;k++){var u=(c.t*.5+hsh(c.i*7.1+k)*3)%1,x=-.6+hsh(c.i*2.3+k*5)*.6,y=W-u*1.84;g.globalAlpha=Math.sin(u*PI);C(g,x,y,.07+.06*hsh(k+c.i),o.pal[1+(k%3)]);g.globalAlpha=1;}rim(g,W);};
BF.log=function(g,c,o){var W=.85;g.fillStyle='#4a2a14';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#6a3e1e';g.fillRect(-.64,-W+.08,.66,W*2-.16);g.strokeStyle='rgba(30,12,4,.55)';g.lineWidth=.04;g.beginPath();for(var y=-.6;y<=.6;y+=.3){g.moveTo(-.64,y+(hsh(c.i+y)-.5)*.1);g.lineTo(0,y);}g.stroke();var gl=.5+.5*Math.sin(c.t*4+c.i);g.fillStyle='rgba(255,120,20,'+(.25*gl)+')';g.fillRect(-.64,-W,.66,.2);rim(g,W);};
BF.wax=function(g,c,o){var W=.85;g.fillStyle=o.pal[1];g.fillRect(-.64,-W,.66,W*2);g.fillStyle='rgba(255,255,255,.5)';perOv(g,c,.7,0,function(g,x,j){var l=.3+.5*hsh(j*2.1);RR(g,x,j%2?-W+l/2:W-l/2,.14,l,.07,'#fff6e8');});rim(g,W);};
BF.dyn=function(g,c,o){var W=.9;g.fillStyle='#c0261f';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#e8d8b0';g.fillRect(-.64,-.3,.66,.6);g.fillStyle='#222';if(c.i%3===0){g.font='';}perOv(g,c,.4,0,function(g,x){g.fillStyle='rgba(0,0,0,.45)';g.fillRect(x-.02,-.3,.04,.6);});g.fillStyle='#e8d8b0';g.fillRect(-.64,-W,.66,.07);g.fillRect(-.64,W-.07,.66,.07);rim(g,W);};
BF.rock=function(g,c,o){var W=.9;g.fillStyle=o.pal[0];g.fillRect(-.64,-W,.66,W*2);for(var k=0;k<6;k++){C(g,-.6+hsh(c.i*3+k)*.6,(hsh(c.i*5+k*3)-.5)*1.6,.1+.12*hsh(k+c.i),mix(o.pal[0],'w',.14));}var h=Math.max(0,1-(c.i/Math.max(8,c.n))*1);g.fillStyle='rgba(255,120,20,'+(.45*h+.1*Math.sin(c.t*5+c.i))+')';g.fillRect(-.64,-W,.66,.3);g.fillRect(-.64,W-.3,.66,.3);rim(g,W);};
BF.ice=function(g,c,o){var W=.9;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#eaffff');gr.addColorStop(.5,'#9ad8ff');gr.addColorStop(1,'#3a8ad0');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);g.strokeStyle='rgba(255,255,255,.7)';g.lineWidth=.04;g.beginPath();perOv(g,c,.45,0,function(g,x,j){g.moveTo(x,-W);g.lineTo(x+.15,(hsh(j)-.5)*.8);g.lineTo(x-.05,W);});g.stroke();var tw=Math.sin(c.t*6+c.i*2);if(tw>.7)star4(g,-.3,(hsh(c.i)-.5)*1.2,(tw-.55)*.5);rim(g,W);};
BF.steel=function(g,c,o){var W=.72;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#e4e8ee');gr.addColorStop(.5,'#8d96a4');gr.addColorStop(1,'#3a414c');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);if(o.sparks){for(var k=0;k<5;k++){var u=(c.t*2+hsh(c.i+k*3.3)*2)%1,a=hsh(k*9+c.i)*TAU;g.globalAlpha=1-u;L(g,[0,0,0,0],'#fff',.01);C(g,-.3+Math.cos(a)*u*.9,Math.sin(a)*u*1.3,.045,k%2?'#ffd27a':'#fff6c8');g.globalAlpha=1;}}g.fillStyle='rgba(0,0,0,.25)';perOv(g,c,1.0,0,function(g,x){g.fillRect(x-.02,-W,.04,W*2);});};
BF.coil=function(g,c,o){var W=.62;g.fillStyle='#3a3f48';g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.22,0,function(g,x){RR(g,x,0,.12,W*2,.05,'#d8884a');RR(g,x-.02,-.06,.04,W*1.6,.02,'#f4b888');});rim(g,W);};
BF.cloud=function(g,c,o){var W=.85;perOv(g,c,.4,0,function(g,x,j){for(var k=0;k<3;k++)C(g,x,(k-1)*.55+(hsh(j+k)-.5)*.2,.4+.1*hsh(j*2+k),k%2?'#8a93a8':'#5c6580');});perOv(g,c,.4,0,function(g,x,j){C(g,x,(hsh(j*3)-.5)*1.0-.15,.28,'#aab3c8');});var fl=Math.sin(c.t*7+c.i*1.9);if(fl>.85){g.fillStyle='rgba(255,255,200,.45)';g.fillRect(-.64,-W,.66,W*2);}};
BF.swirl=function(g,c,o){var W=.92,r=rp(o);for(var x=-.64;x<0;x+=.1){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var v=.5+.5*Math.sin(a*3+k*1.05*(k%2?1:-1)-c.t*5);g.fillStyle=r[(v*15)|0];g.fillRect(x,-W+k*W/3,.11,W/3+.02);}}rim(g,W);};
BF.smoke=function(g,c,o){var W=.9;g.fillStyle='#2a2d33';g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.35,0,function(g,x,j){var u=(c.t*.4+hsh(j*3.3))%1;var a=.55*(1-u*.8);g.fillStyle='rgba(190,195,205,'+a+')';g.beginPath();g.arc(x,(hsh(j*7)-.5)*1.1,.3+u*.35,0,TAU);g.fill();});};
BF.hazard=function(g,c,o){var W=.9,r=rp(o);g.fillStyle='#16161a';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#ffd400';perOv(g,c,.45,c.t*.4,function(g,x){g.beginPath();g.moveTo(x-.12,-W);g.lineTo(x+.12,-W);g.lineTo(x+.12+.5,W);g.lineTo(x-.12+.5,W);g.fill();});var p=.5+.5*Math.sin(c.t*3);g.fillStyle='rgba(170,255,40,'+(.12+.12*p)+')';g.fillRect(-.64,-W,.66,W*2);rim(g,W);};
BF.coals=function(g,c,o){var W=.9;for(var k=0;k<4;k++)for(var q=0;q<2;q++){var gl=.5+.5*Math.sin(c.t*3+c.i*.9+k*1.7+q*2.3);g.fillStyle=lerpC('#2a1410','#ff6a1a',gl*.8);g.fillRect(-.64+q*.34,-W+k*.45,.33,.44);}g.strokeStyle='#0a0a0c';g.lineWidth=.05;g.beginPath();g.moveTo(-.64,0);g.lineTo(0,0);g.moveTo(-.3,-W);g.lineTo(-.3,W);g.stroke();rim(g,W);};
BF.gold=function(g,c,o){var W=.9;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#fff0a0');gr.addColorStop(.4,'#e8b020');gr.addColorStop(1,'#8a5a00');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);g.strokeStyle='rgba(90,50,0,.5)';g.lineWidth=.05;g.strokeRect(-.6,-W+.06,.58,W*2-.12);var s=((c.t*.5+c.i*.07)%1);g.fillStyle='rgba(255,255,255,.5)';g.fillRect(-.64,-W+s*W*2,.66,.12);rim(g,W);};
BF.scales=function(g,c,o){var W=.92;g.fillStyle=o.pal[0];g.fillRect(-.64,-W,.66,W*2);for(var r=0;r<3;r++)for(var k=0;k<3;k++){var cx=-.5+r*.3+(k%2?.15:0),cy=-.7+k*.7*0+ (r%2?.0:0)-.6+k*.6;C(g,cx,cy,.3,o.pal[1],o.pal[0],.05);}g.fillStyle='rgba(255,120,20,'+(.2+.15*Math.sin(c.t*4+c.i))+')';g.fillRect(-.64,-W,.66,W*2);rim(g,W);};
BF.bolt=function(g,c,o){var W=.9;g.fillStyle='#10142a';g.fillRect(-.64,-W,.66,W*2);var fl=.4+.6*Math.max(0,Math.sin(c.t*9+c.i*1.3));if(fl>.5){var p=[],y=-W;for(var x=-.6;x<0;x+=.12){p.push(x,(hsh(Math.floor(c.t*14)+x*7+c.i)-.5)*1.5);}g.globalAlpha=fl;L(g,p,'#7ad8ff',.16);L(g,p,'#fff',.06);g.globalAlpha=1;}rim(g,W);};
BF.plasma=function(g,c,o){var W=.9;g.fillStyle='#120420';g.fillRect(-.64,-W,.66,W*2);for(var k=0;k<4;k++){var p=[];for(var x=-.62;x<0;x+=.07){var a=c.i*c.sp-x;p.push(x,Math.sin(a*(3+k)+c.t*(5+k)+k*2)*.6*(k%2?1:-1)*(.5+.5*Math.sin(a+k)));}L(g,p,k%2?'#ff5af0':'#9a6aff',.08);}rim(g,W);};
BF.burst=function(g,c,o){var W=.92;g.fillStyle='#0c1030';g.fillRect(-.64,-W,.66,W*2);var cols=['#ff4a6a','#ffd23a','#4adfff','#7aff6a','#d06aff'];perOv(g,c,.9,0,function(g,x,j){var u=(c.t*.7+hsh(j*2.3))%1,col=cols[j%5];g.globalAlpha=1-u;for(var k=0;k<8;k++){var a=k*TAU/8;C(g,x+Math.cos(a)*u*.5,(hsh(j)-.5)*.8+Math.sin(a)*u*.6,.05,col);}g.globalAlpha=1;});};
BF.neon=function(g,c,o){var W=.92;g.fillStyle='#07070f';g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.6,0,function(g,x,j){var h=.5+.3*Math.sin(c.t*6+j);g.beginPath();g.moveTo(x-.2,W);g.quadraticCurveTo(x-.15,0,x,-h);g.quadraticCurveTo(x+.1,0,x+.2,W);g.lineWidth=.1;g.strokeStyle=o.pal[1];g.globalAlpha=.4;g.stroke();g.globalAlpha=1;g.lineWidth=.045;g.strokeStyle=o.pal[3];g.stroke();});};
BF.slime=function(g,c,o){var W=.9;g.fillStyle='#2a6a10';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#7aff2a';g.fillRect(-.64,-W+.05,.66,W*2-.1);g.fillStyle='rgba(30,90,10,.5)';g.fillRect(-.64,.1,.66,W);perOv(g,c,.6,0,function(g,x,j){var u=(c.t*.5+hsh(j*5))%1,l=.2+u*.7;RR(g,x,W-.1+l/2-.1,.14,l,.07,'#b6ff5a');C(g,x,W+l-.05,.1,'#b6ff5a');});rim(g,W);};
BF.oil=function(g,c,o){var W=.92;g.fillStyle='#0a0a10';g.fillRect(-.64,-W,.66,W*2);for(var x=-.64;x<0;x+=.1){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var h=(a*.5+k*.12+Math.sin(a*2+k)*.2-c.t*.3)%1;g.fillStyle='hsla('+Math.floor(h*360)+',90%,55%,.5)';g.fillRect(x,-W+k*W/3,.11,W/3+.02);}}rim(g,W);};
BF.sun=function(g,c,o){var W=.92,r=rp(o);for(var x=-.64;x<0;x+=.12){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var v=.55+.3*Math.sin(a*2+k-c.t*1.5);g.fillStyle=r[(v*15)|0];g.fillRect(x,-W+k*W/3,.13,W/3+.02);}}perOv(g,c,1.0,0,function(g,x,j){C(g,x,(hsh(j*3)-.5)*1.2,.16,'#3a1400');});rim(g,W);};
BF.nova=function(g,c,o){var W=.92;g.fillStyle='#08051a';g.fillRect(-.64,-W,.66,W*2);var p=.5+.5*Math.sin(c.t*3+c.i*.5);perOv(g,c,.55,0,function(g,x,j){g.fillStyle=j%2?'#ffe27a':'#a8d8ff';var y=(hsh(j*3)-.5)*1.4;star4(g,x,y,.12+.28*p*hsh(j+1));});};
BF.hole=function(g,c,o){var W=.92;g.fillStyle='#030308';g.fillRect(-.64,-W,.66,W*2);for(var x=-.64;x<0;x+=.1){var a=c.i*c.sp-x;for(var k=0;k<6;k++){var v=.5+.5*Math.sin(a*4-c.t*6+k*(.5+Math.abs(k-2.5)*.4));if(v>.6){g.fillStyle='rgba(255,'+Math.floor(120+v*100)+',40,'+(v-.5)+')';g.fillRect(x,-W+k*W/3,.11,W/3+.02);}}}};
BF.lantern=function(g,c,o){var W=.92;g.fillStyle='#1a0a0a';g.fillRect(-.64,-W,.66,W*2);if(c.i%2)return;var f=.8+.2*Math.sin(c.t*7+c.i);glo(g,c,-.3,0,1.3,'#ffb02a',.3*f);E(g,-.3,0,.6,.82,0,'#e8352e','#7a1a12',.04);E(g,-.3,0,.35,.74,0,'#ff6a3a');E(g,-.3,0,.15,.6,0,'#ffd27a');RR(g,-.3,-.82,.5,.1,.03,'#d8a020');RR(g,-.3,.82,.5,.1,.03,'#d8a020');};
BF.fog=function(g,c,o){var W=.9;g.fillStyle='#bfe4f7';g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.4,0,function(g,x,j){var u=(c.t*.3+hsh(j*3.1))%1;g.fillStyle='rgba(255,255,255,'+(.5-u*.4)+')';g.beginPath();g.arc(x,(hsh(j*4)-.5)*1.4,.3+u*.3,0,TAU);g.fill();});rim(g,W);};
BF.skulls=function(g,c,o){var W=.8;g.fillStyle='#1a1214';g.fillRect(-.64,-W,.66,W*2);if(c.i%2===0){C(g,-.3,0,.7,'#efe6d2');C(g,-.3,0,.7,null,'#a89c80',.05);C(g,-.5,.26,.2,'#1a1214');C(g,-.5,-.26,.2,'#1a1214');var f=.7+.3*Math.sin(c.t*8+c.i);C(g,-.5,.26,.1*f,'#ff8a1a');C(g,-.5,-.26,.1*f,'#ff8a1a');}};
BF.wheel=function(g,c,o){var W=.9;if(c.i%2)return;g.save();g.translate(-.3,0);g.rotate(c.t*4*(c.i%4?1:-1));C(g,0,0,.9,'#2a1a10');for(var k=0;k<8;k++){g.save();g.rotate(k*TAU/8);P(g,[.2,-.12,.95,-.04,.95+.2*Math.sin(c.t*9+k),0,.95,.04,.2,.12],k%2?'#ff9a1a':'#ffd23a');g.restore();}C(g,0,0,.3,'#ff6a1a');C(g,0,0,.15,'#fff2a0');g.restore();};
BF.volc=function(g,c,o){if(c.i%2)return;var W=.9;C(g,-.3,0,.92,'#4a3a34');C(g,-.3,0,.7,'#6a554a');C(g,-.3,0,.4,'#2a1a14');var gl=.6+.4*Math.sin(c.t*3+c.i);C(g,-.3,0,.3,mix('#ff6a1a','w',.1*gl));C(g,-.3,0,.16,'#ffe27a');var u=(c.t*.8+c.i*.37)%1;g.globalAlpha=1-u;C(g,-.3+(hsh(c.i)-.5)*.4,-u*1.0,.1+.1*u,'#ff9a2a');g.globalAlpha=1;};
BF.pipe=function(g,c,o){var W=.7;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#c0c6d0');gr.addColorStop(.5,'#6c7584');gr.addColorStop(1,'#2e343e');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);perOv(g,c,1.1,0,function(g,x){RR(g,x,0,.16,W*2+.2,.04,'#4a515c');});if(c.i%2===0){var u=(c.t*.7+c.i*.3)%1;g.fillStyle='rgba(255,255,255,'+(.6-u*.5)+')';g.beginPath();g.arc(-.3,-W-u*.5,.15+u*.3,0,TAU);g.fill();g.beginPath();g.arc(-.3,W+u*.5,.15+u*.3,0,TAU);g.fill();}};
BF.spark=function(g,c,o){var W=.3;g.fillStyle='#8a8f99';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#c0c6d0';g.fillRect(-.64,-W,.66,.1);for(var k=0;k<7;k++){var u=(c.t*2.2+hsh(c.i*3+k)*3)%1,a=hsh(k*5+c.i*2)*TAU;g.globalAlpha=1-u;STAR(g,-.3+Math.cos(a)*(.2+u*1.1),Math.sin(a)*(.2+u*1.1),.12,.04,a,k%2?'#ffe27a':'#fff');g.globalAlpha=1;}};
/* tongues, sides s=+-1 */
TF.lick=function(g,c,s,o){if(c.i%2)return;var f=Math.sin(c.t*9+c.i*1.3+s*1.7),L0=1.0+.4*f,cols=[o.pal[1],o.pal[2],o.pal[3]];for(var k=0;k<3;k++){var sc=1-k*.28,tx=-.7-.5*sc*L0,ty=s*(.8+1.1*sc*L0);P(g,[-.62,s*.8,-.05,s*.8,-.3,s*(.8+.6*sc*L0),tx,ty,-.75,s*(.8+.5*sc*L0)],cols[k]);}};
TF.spike=function(g,c,s,o){var cols=[o.pal[1],o.pal[2]];for(var q=-1;q<=1;q++){var h=.5+.45*Math.sin(c.t*11+c.i*2+q*2.1+s);var x=-.3+q*.22;P(g,[x-.12,s*.85,x+.12,s*.85,x-.06,s*(.85+h*1.3)],cols[(q+1)%2]);}};
TF.drop=function(g,c,s,o){if(c.i%2)return;for(var k=0;k<2;k++){var u=(c.t*.9+hsh(c.i*3.1+k+s)*2)%1;g.globalAlpha=1-u;C(g,-.3+(hsh(c.i+k*7)-.5)*.5-u*.4,s*(.9+u*1.5),.13*(1-u*.6),o.pal[2+(k%2)]);g.globalAlpha=1;}};
TF.wisp=function(g,c,s,o){if(c.i%2)return;var p=[];for(var k=0;k<=6;k++){p.push(-.5-k*.12,s*(.85+k*.2)+Math.sin(c.t*6-k*1.1+c.i)*.12);}L(g,p,o.pal[1],.12);L(g,p,o.pal[3],.05);};
TF.orbit=function(g,c,s,o){if(c.i%4||s<0)return;var a=c.t*3+c.i;var x=-.3+Math.cos(a)*.3,y=Math.sin(a)*1.5;glo(g,c,x,y,.55,o.pal[1],.35);C(g,x,y,.3,o.pal[1]);C(g,x,y,.2,o.pal[2]);C(g,x,y,.1,o.pal[3]);};
TF.arc=function(g,c,s,o){if(c.i%2)return;var u=Math.floor(c.t*12+c.i*3+s);var p=[-.3,s*.8];for(var k=1;k<=4;k++)p.push(-.3+(hsh(u*3+k)-.5)*.5,s*(.8+k*.3));L(g,p,o.pal[1],.12);L(g,p,o.pal[3],.04);};
TF.rain=function(g,c,s,o){if(s<0||c.i%2)return;for(var k=0;k<3;k++){var u=(c.t*1.5+hsh(c.i+k*3)*2)%1;g.globalAlpha=1-u;L(g,[-.3+(k-1)*.3,.9+u*1.2,-.34+(k-1)*.3,1.1+u*1.2],'#7ab8ff',.05);g.globalAlpha=1;}};
TF.feather=function(g,c,s,o){if(c.i%2)return;var sw=Math.sin(c.t*4-c.i*.4)*.25;g.save();g.translate(-.3,s*.85);for(var k=-1;k<=1;k++){g.save();g.rotate(s*(.3+sw)+k*.35*s);L(g,[0,0,0,s*1.6],o.pal[1+((k+1)%3)],.17);L(g,[0,0,0,s*1.2],o.pal[3],.05);g.restore();}g.restore();};
TF.glitter=function(g,c,s,o){if(c.i%2||s<0)return;for(var k=0;k<4;k++){var u=(c.t*.8+hsh(c.i*2+k))%1;g.globalAlpha=1-u;STAR(g,-.3-u*1.4,(hsh(c.i+k*4)-.5)*1.6,.1,.04,u,'#fff');g.globalAlpha=1;}};
TF.none=function(){};
/* heads */
function hbase(g,col,r){var d=mix(col,'k',.45);C(g,0,0,(r||1)+.12,d);C(g,0,0,r||1,col);g.save();g.translate(-.1,-.15);C(g,0,0,.5*(r||1),'rgba(255,255,255,.2)');g.restore();}
HF.flame=function(g,c,o){glo(g,c,0,0,1.6,o.pal[1],.3);hbase(g,o.pal[0]==='#000'?'#222':mix(o.pal[1],'k',.45),1.0);C(g,.1,0,.55,o.pal[2]);C(g,.15,0,.3,o.pal[3]);ACC.flame(g,{hc:o.pal[2]},c);};
HF.skull=function(g,c,o){glo(g,c,0,0,1.7,o.pal[2],.3);hbase(g,'#e8e2d0',1.0);C(g,.3,.35,.26,'#101018');C(g,.3,-.35,.26,'#101018');var f=.7+.3*Math.sin(c.t*9);C(g,.3,.35,.15*f,o.pal[2]);C(g,.3,-.35,.15*f,o.pal[2]);P(g,[.7,-.08,.9,0,.7,.08],'#101018');ACC.flame(g,{hc:o.pal[2]},c);};
HF.horn=function(g,c,o){glo(g,c,0,0,1.6,o.pal[2],.3);ACC.horns(g,{hc:'#2a1a24'});hbase(g,o.pal[0],1.0);C(g,.3,.35,.2,o.pal[3]);C(g,.3,-.35,.2,o.pal[3]);C(g,.3,.35,.08,'#000');C(g,.3,-.35,.08,'#000');P(g,[.7,-.2,.95,0,.7,.2],o.pal[1]);};
HF.orb=function(g,c,o){glo(g,c,0,0,2.0,o.pal[2],.35+.1*Math.sin(c.t*5));C(g,0,0,1.0,o.pal[1]);C(g,0,0,.78,o.pal[2]);C(g,0,0,.5,o.pal[3]);for(var k=0;k<8;k++){var a=k*TAU/8+c.t*.8;P(g,[Math.cos(a)*1.0,Math.sin(a)*1.0,Math.cos(a+.2)*1.0,Math.sin(a+.2)*1.0,Math.cos(a+.1)*(1.35+.15*Math.sin(c.t*8+k)),Math.sin(a+.1)*(1.35+.15*Math.sin(c.t*8+k))],o.pal[2]);}};
HF.rockhead=function(g,c,o){glo(g,c,0,0,1.5,o.pal[1],.3);hbase(g,'#3a2e2a',1.0);for(var k=0;k<4;k++){var p=[];var y=-.5+k*.3;L(g,[-.4,y,-.1,y+.15,.2,y-.05,.5,y+.12],o.pal[2],.07);}C(g,.5,.3,.14,o.pal[3]);C(g,.5,-.3,.14,o.pal[3]);};
HF.coal=function(g,c,o){glo(g,c,0,0,1.5,o.pal[2],.25);hbase(g,'#2a1c18',1.0);var gl=.5+.5*Math.sin(c.t*3);C(g,.0,0,.55,mix('#2a1c18','#ff6a1a',.5+.4*gl));C(g,.05,0,.3,o.pal[3]);C(g,.5,.3,.1,o.pal[3]);C(g,.5,-.3,.1,o.pal[3]);};
HF.wick=function(g,c,o){hbase(g,'#fff1d8',1.0);C(g,.1,0,.14,'#3a2a1a');var w=Math.sin(c.t*9)*.06;g.save();g.translate(.1,0);P(g,[-.1,0,.25+w,.0,-.9+w,0],'rgba(0,0,0,0)');g.restore();glo(g,c,.1,0,1.2,'#ffb02a',.3);P(g,[.1,-.36,.1,.36,-1.0+w,0],'#ff9a1a');P(g,[.1,-.24,.1,.24,-.75+w,0],'#ffd23a');P(g,[.1,-.12,.1,.12,-.45+w,0],'#fff6c0');C(g,.15,0,.1,'#3a6adf');};
HF.bomb=function(g,c,o){hbase(g,'#1c1c24',1.0);C(g,.5,0,.2,'#55555f');L(g,[.7,0,1.2,-.35,1.55,-.2],'#c8a050',.07);var f=Math.sin(c.t*20);glo(g,c,1.55,-.2,.6,'#ffb02a',.5);STAR(g,1.55,-.2,.3+.08*f,.1,c.t*6,'#ffe27a');STAR(g,1.55,-.2,.16,.06,0,'#fff');C(g,-.2,-.2,.3,'rgba(255,255,255,.2)');};
HF.torch=function(g,c,o){RR(g,-.1,0,1.3,.5,.12,'#6a4a2a');RR(g,.4,0,.3,.75,.05,'#c8a050');var w=Math.sin(c.t*9)*.1;glo(g,c,-.9,0,1.5,'#ff9a1a',.3);P(g,[.2,-.5,.2,.5,-1.4+w,0],'#ff7a1a');P(g,[.2,-.36,.2,.36,-1.1+w,0],'#ffb02a');P(g,[.2,-.2,.2,.2,-.8+w,0],'#fff2a0');};
HF.meteor=function(g,c,o){glo(g,c,0,0,1.9,'#ff7a1a',.35);var w=Math.sin(c.t*14)*.15;P(g,[-.2,-.9,-.2,.9,-2.4+w,0],'rgba(255,120,20,.55)');P(g,[-.2,-.6,-.2,.6,-1.8+w,0],'rgba(255,200,80,.7)');hbase(g,'#4a3e3a',1.0);C(g,.3,.3,.18,'#2e2622');C(g,-.2,-.35,.22,'#2e2622');C(g,.55,-.2,.12,'#2e2622');};
HF.comet=function(g,c,o){glo(g,c,0,0,2,'#9ad8ff',.35);hbase(g,'#d8f4ff',1.0);C(g,.1,0,.5,'#fff');P(g,[-.2,-.8,-.2,.8,-2.6,0],'rgba(154,216,255,.4)');};
HF.dragon=function(g,c,o){var f=.8+.3*Math.sin(c.t*30);glo(g,c,2.2,0,1.5,'#ff8a1a',.3);P(g,[1.0,-.25,3.2*f,-.9*f,3.6*f,0,3.2*f,.9*f,1.0,.25],'#ff7a1a');P(g,[1.0,-.14,2.6*f,-.5*f,2.9*f,0,2.6*f,.5*f,1.0,.14],'#ffd23a');ACC.horns(g,{hc:'#f2e6c9'});hbase(g,o.pal[1],1.0);P(g,[.4,-.55,1.2,-.3,1.2,.3,.4,.55],o.pal[1],mix(o.pal[1],'k',.4),.04);C(g,.6,.3,.14,'#ffd23a');C(g,.6,-.3,.14,'#ffd23a');};
HF.phoenix=function(g,c,o){glo(g,c,0,0,1.8,o.pal[2],.35);for(var k=-2;k<=2;k++){var w=Math.sin(c.t*7+k);P(g,[-.3,k*.15,-1.2-Math.abs(k)*.2+w*.2,k*.4,-.4,k*.15+.1],o.pal[1+(Math.abs(k)%3)]);}hbase(g,o.pal[1],1.0);P(g,[.7,-.25,1.5,0,.7,.25],'#ffd23a','#a86a00',.04);C(g,.35,.35,.14,'#fff');C(g,.35,-.35,.14,'#fff');C(g,.4,.35,.07,'#000');C(g,.4,-.35,.07,'#000');};
HF.volc=function(g,c,o){C(g,0,0,1.1,'#4a3a34');C(g,0,0,.85,'#6a554a');C(g,0,0,.5,'#2a1a14');glo(g,c,0,0,1.6,'#ff6a1a',.35);C(g,0,0,.4,'#ff6a1a');C(g,0,0,.22,'#ffe27a');for(var k=0;k<3;k++){var u=(c.t*.9+k*.33)%1;g.globalAlpha=1-u;C(g,.2+k*.1,-u*1.4+(k-1)*.3,.12,'#ff9a2a');g.globalAlpha=1;}};
HF.bolt=function(g,c,o){glo(g,c,0,0,1.9,'#7ad8ff',.4);hbase(g,'#10142a',1.0);P(g,[.5,-.9,-.5,.1,0,.1,-.3,.9,.8,-.2,.1,-.2],'#ffe83a','#fff',.04);};
HF.coil=function(g,c,o){C(g,0,0,.85,'#3a3f48');C(g,0,0,.85,null,'#d8884a',.1);glo(g,c,0,0,1.8,'#9a6aff',.35);C(g,0,0,.45,'#e8d0ff');for(var k=0;k<4;k++){var u=Math.floor(c.t*10)+k*3,a=hsh(u)*TAU,p=[0,0];for(var q=1;q<=4;q++)p.push(Math.cos(a+(hsh(u*3+q)-.5))*q*.4,Math.sin(a+(hsh(u*3+q)-.5))*q*.4);L(g,p,'#c9a0ff',.09);L(g,p,'#fff',.03);}};
HF.cloud=function(g,c,o){for(var k=0;k<5;k++){var a=k*TAU/5;C(g,Math.cos(a)*.6,Math.sin(a)*.6,.55,'#6c7590');}C(g,0,0,.75,'#8a93a8');if(Math.sin(c.t*7)>.8){P(g,[.4,-.7,-.3,.1,.05,.1,-.3,.8,.7,-.1,.2,-.1],'#fff6a0');}C(g,.4,.3,.1,'#222');C(g,.4,-.3,.1,'#222');};
HF.swirl=function(g,c,o){g.save();g.rotate(c.t*4);for(var k=0;k<5;k++){var r=1.0-k*.17;E(g,0,0,r,r*.45,k*.5,null,k%2?'#8a93a8':'#d8deea',.12);}g.restore();C(g,0,0,.2,'#4a5160');};
HF.smoke=function(g,c,o){for(var k=0;k<5;k++){var u=(c.t*.5+k*.2)%1;g.fillStyle='rgba(190,195,205,'+(.7-u*.5)+')';g.beginPath();g.arc(-u*1.4+.3,(k-2)*.25*(1+u),.45+u*.35,0,TAU);g.fill();}hbase(g,'#4a4f58',.9);C(g,.35,.3,.1,'#ffb02a');C(g,.35,-.3,.1,'#ffb02a');};
HF.valve=function(g,c,o){hbase(g,'#8d96a4',1.0);g.save();g.rotate(c.t*1.5);for(var k=0;k<3;k++){g.rotate(TAU/3);L(g,[0,0,.8,0],'#c0392b',.14);C(g,.8,0,.12,'#c0392b');}g.restore();C(g,0,0,.2,'#444');var u=(c.t*1.2)%1;g.fillStyle='rgba(255,255,255,'+(.6-u*.5)+')';g.beginPath();g.arc(1.0+u*.8,0,.2+u*.4,0,TAU);g.fill();};
HF.weld=function(g,c,o){hbase(g,'#3a414c',1.0);RR(g,.7,0,.9,.3,.1,'#8d96a4');for(var k=0;k<9;k++){var u=(c.t*3+hsh(k*3.3))%1,a=(hsh(k*7)-.5)*2.6;g.globalAlpha=1-u;C(g,1.2+Math.cos(a)*u*1.6,Math.sin(a)*u*1.6,.06,k%2?'#fff':'#ffd27a');g.globalAlpha=1;}glo(g,c,1.2,0,.9,'#cfe8ff',.6);C(g,1.2,0,.2,'#fff');};
HF.sparkler=function(g,c,o){L(g,[-.3,0,1.2,0],'#8a8f99',.1);glo(g,c,1.2,0,1.3,'#ffd27a',.35);for(var k=0;k<14;k++){var a=k*TAU/14+c.t*2,l=.5+.5*hsh(k+Math.floor(c.t*12));L(g,[1.2,0,1.2+Math.cos(a)*l,Math.sin(a)*l],k%2?'#fff':'#ffd27a',.045);}C(g,1.2,0,.15,'#fff');hbase(g,'#3a3f48',.7);};
HF.burst=function(g,c,o){var cols=['#ff4a6a','#ffd23a','#4adfff','#7aff6a','#d06aff'];var p=.5+.5*Math.sin(c.t*3);for(var k=0;k<16;k++){var a=k*TAU/16;L(g,[0,0,Math.cos(a)*(.7+.7*p),Math.sin(a)*(.7+.7*p)],cols[k%5],.1);C(g,Math.cos(a)*(.7+.7*p),Math.sin(a)*(.7+.7*p),.09,cols[k%5]);}C(g,0,0,.3,'#fff');};
HF.neon=function(g,c,o){C(g,0,0,.95,'#07070f');var h=.7+.2*Math.sin(c.t*6);g.beginPath();g.moveTo(-.6,.5);g.quadraticCurveTo(-.5,0,.0,-h);g.quadraticCurveTo(.5,-.05,.6,.5);g.quadraticCurveTo(.0,.9,-.6,.5);g.lineWidth=.14;g.strokeStyle=o.pal[1];g.globalAlpha=.5;g.stroke();g.globalAlpha=1;g.lineWidth=.06;g.strokeStyle=o.pal[3];g.stroke();};
HF.slime=function(g,c,o){C(g,0,0,1.0,'#2a6a10');C(g,0,0,.9,'#7aff2a');for(var k=0;k<3;k++)C(g,-.4+k*.4,.9+.1*Math.sin(c.t*3+k),.18,'#7aff2a');C(g,.35,.3,.22,'#fff');C(g,.35,-.3,.22,'#fff');C(g,.4,.3,.1,'#102a00');C(g,.4,-.3,.1,'#102a00');};
HF.oil=function(g,c,o){C(g,0,0,1.0,'#08080e');for(var k=0;k<5;k++){g.strokeStyle='hsla('+Math.floor(((c.t*.3+k*.2)%1)*360)+',90%,60%,.6)';g.lineWidth=.09;g.beginPath();g.arc(0,0,.25+k*.14,0,TAU);g.stroke();}C(g,-.3,-.35,.25,'rgba(255,255,255,.18)');};
HF.sun=function(g,c,o){glo(g,c,0,0,2.3,'#ffa02a',.4);for(var k=0;k<14;k++){var a=k*TAU/14+c.t*.4,l=1.35+.35*Math.sin(c.t*4+k*2);P(g,[Math.cos(a-.12)*.95,Math.sin(a-.12)*.95,Math.cos(a)*l,Math.sin(a)*l,Math.cos(a+.12)*.95,Math.sin(a+.12)*.95],'#ff8a1a');}C(g,0,0,1.0,'#ffb02a');C(g,0,0,.8,'#ffd23a');C(g,.2,.2,.14,'#a04a00');C(g,-.3,-.25,.2,'#a04a00');};
HF.nova=function(g,c,o){var p=.5+.5*Math.sin(c.t*3);glo(g,c,0,0,2.4,'#a8d8ff',.35);for(var k=0;k<8;k++){var a=k*TAU/8;P(g,[Math.cos(a-.15)*.3,Math.sin(a-.15)*.3,Math.cos(a)*(1.3+.6*p),Math.sin(a)*(1.3+.6*p),Math.cos(a+.15)*.3,Math.sin(a+.15)*.3],k%2?'#ffe27a':'#a8d8ff');}C(g,0,0,.5,'#fff');};
HF.hole=function(g,c,o){g.save();g.rotate(c.t*1.5);for(var k=0;k<4;k++){g.rotate(Math.PI/2);g.beginPath();g.arc(0,0,1.2,0,1.2);g.lineWidth=.35-k*.03;g.strokeStyle='rgba(255,'+(110+k*30)+',40,.7)';g.stroke();}g.restore();C(g,0,0,.7,'#000');C(g,0,0,.7,null,'#ffb02a',.04);};
HF.trefoil=function(g,c,o){C(g,0,0,1.0,'#ffd400','#16161a',.08);glo(g,c,0,0,1.8,'#aaff28',.3);g.save();g.rotate(c.t*1.2);for(var k=0;k<3;k++){g.rotate(TAU/3);g.beginPath();g.arc(0,0,.7,-.5,.5);g.arc(0,0,.18,.5,-.5,true);g.closePath();g.fillStyle='#16161a';g.fill();}g.restore();C(g,0,0,.16,'#16161a');};
HF.lantern=function(g,c,o){var f=.8+.2*Math.sin(c.t*7);glo(g,c,0,0,2.2,'#ffb02a',.35*f);E(g,0,0,1.0,1.1,0,'#e8352e','#7a1a12',.05);E(g,0,0,.6,1.0,0,'#ff6a3a');E(g,0,0,.3,.8,0,'#ffd27a');RR(g,0,-1.05,.7,.14,.04,'#d8a020');RR(g,0,1.05,.7,.14,.04,'#d8a020');L(g,[0,-1.1,0,-1.6],'#d8a020',.05);P(g,[-.1,1.1,.1,1.1,.14,1.7,-.14,1.7],'#d8a020');};
HF.frost=function(g,c,o){hbase(g,'#d8f4ff',1.0);g.save();g.rotate(c.t*.5);g.strokeStyle='#fff';g.lineWidth=.07;g.beginPath();for(var k=0;k<6;k++){var a=k*Math.PI/3;g.moveTo(0,0);g.lineTo(Math.cos(a)*.8,Math.sin(a)*.8);}g.stroke();g.restore();for(var k=0;k<4;k++){var u=(c.t*.4+k*.25)%1;g.fillStyle='rgba(255,255,255,'+(.5-u*.45)+')';g.beginPath();g.arc(-u*1.2,(k-1.5)*.35,.3+u*.3,0,TAU);g.fill();}};
HF.skullflame=function(g,c,o){HF.skull(g,c,o);};
HF.wheel=function(g,c,o){g.save();g.rotate(c.t*4);C(g,0,0,1.0,'#2a1a10');for(var k=0;k<8;k++){g.save();g.rotate(k*TAU/8);P(g,[.2,-.12,.95,-.04,1.15+.2*Math.sin(c.t*9+k),0,.95,.04,.2,.12],k%2?'#ff9a1a':'#ffd23a');g.restore();}C(g,0,0,.4,'#ff6a1a');C(g,0,0,.2,'#fff2a0');g.restore();};
function FX(name,pal,body,tong,head,opts){
  var o=opts||{};o.pal=pal;var W=o.W||.92,b=BF[body],t=TF[tong],h=HF[head];
  return {name:name,prem:1,cat:FXC,c:[pal[1],pal[2],pal[3]],eyes:false,
    seg:function(g,c){if(t){t(g,c,1,o);t(g,c,-1,o);}b(g,c,o);},
    head:function(g,c){h(g,c,o);}};
}
var FXS=[
 FX('Blazing Serpent',['#2a0600','#e03a00','#ff9a1a','#fff0a0'],'fire','lick','flame'),
 FX('Blue Flame',['#00061a','#1a4fe0','#3ad0ff','#eaffff'],'fire','spike','skull',{fs:3.4,ft:9}),
 FX('Green Hellfire',['#041a06','#1f9a2a','#6aff4a','#f2ffd0'],'crack','spike','horn'),
 FX('Violet Inferno',['#14041f','#7a1fd0','#d06aff','#fbe6ff'],'flow','wisp','flame'),
 FX('White Hot',['#3a1a00','#ffa01a','#ffe27a','#ffffff'],'fire','lick','orb',{fs:1.3,ft:4}),
 FX('Lava Veins',['#1a1012','#e0400a','#ff9a2a','#ffe27a'],'crack','drop','rockhead'),
 FX('Magma Stream',['#2a0a00','#c02a00','#ff7a00','#ffd060'],'flow','none','coal'),
 FX('Molten Gold',['#4a3000','#d09a10','#ffd23a','#fff6b0'],'gold','glitter','orb'),
 FX('Ember Trail',['#14100e','#6a2a10','#ff6a1a','#ffd27a'],'ember','drop','coal'),
 FX('Campfire',['#2a0600','#e03a00','#ff9a1a','#fff0a0'],'log','lick','flame'),
 FX('Birthday Candle',['#fff1d8','#ff8ac0','#ffb02a','#fff6c0'],'wax','none','wick'),
 FX('Dynamite Fuse',['#2a0600','#c0261f','#ffb02a','#fff6c0'],'dyn','none','bomb'),
 FX('Olympic Torch',['#4a3000','#d09a10','#ff9a1a','#fff6c0'],'gold','none','torch'),
 FX('Meteor Streak',['#2a1e1a','#ff7a1a','#ffc84a','#fff2a0'],'rock','lick','meteor'),
 FX('Ice Comet',['#10304a','#5ab8ff','#bfe8ff','#ffffff'],'ice','glitter','comet'),
 FX('Fireball Orbit',['#2a2d33','#ff5a0a','#ffb02a','#fff2a0'],'steel','orbit','orb'),
 FX('Dragon Flamethrower',['#4a0a0a','#c02a2a','#ff9a1a','#ffe27a'],'scales','none','dragon'),
 FX('Phoenix Plume',['#3a0800','#e8480a','#ffa01a','#ffe27a'],'fire','feather','phoenix',{fs:1.6,ft:4}),
 FX('Volcano Chain',['#2a1a14','#c02a00','#ff7a00','#ffd060'],'volc','none','volc'),
 FX('Lightning Bolt',['#10142a','#3a7aff','#7ad8ff','#ffffff'],'bolt','arc','bolt'),
 FX('Plasma Arc',['#120420','#9a6aff','#ff5af0','#ffffff'],'plasma','arc','coil'),
 FX('Tesla Coil',['#3a3f48','#d8884a','#9a6aff','#ffffff'],'coil','arc','coil'),
 FX('Storm Cloud',['#5c6580','#8a93a8','#7ab8ff','#fff6a0'],'cloud','rain','cloud'),
 FX('Tornado',['#2a3040','#6a7388','#aab3c8','#e6ebf5'],'swirl','none','swirl'),
 FX('Smoke Trail',['#2a2d33','#6a7080','#aab3c8','#e6ebf5'],'smoke','none','smoke'),
 FX('Steam Pipes',['#6c7584','#c0c6d0','#fff','#fff'],'pipe','none','valve'),
 FX('Welding Sparks',['#3a414c','#8d96a4','#ffd27a','#fff'],'steel','none','weld',{sparks:1}),
 FX('Sparkler',['#8a8f99','#c0c6d0','#ffd27a','#fff'],'spark','none','sparkler'),
 FX('Fireworks',['#0c1030','#ff4a6a','#ffd23a','#fff'],'burst','none','burst'),
 FX('Neon Flame',['#07070f','#ff2bd6','#ff8ae8','#ffffff'],'neon','none','neon'),
 FX('Acid Drip',['#2a6a10','#7aff2a','#b6ff5a','#fff'],'slime','none','slime'),
 FX('Oil Slick',['#08080e','#6a3aff','#3aff9a','#fff'],'oil','none','oil'),
 FX('Sunspot',['#7a2a00','#e8480a','#ff9a1a','#ffe27a'],'sun','none','sun'),
 FX('Nova Burst',['#08051a','#a8d8ff','#ffe27a','#fff'],'nova','glitter','nova'),
 FX('Black Hole',['#030308','#ff7a1a','#ffb02a','#fff'],'hole','none','hole'),
 FX('Radioactive',['#16161a','#ffd400','#aaff28','#fff'],'hazard','none','trefoil'),
 FX('Paper Lanterns',['#3a0a0a','#e8352e','#ffb02a','#fff2a0'],'lantern','none','lantern'),
 FX('Hot Coals',['#2a1410','#c02a00','#ff6a1a','#ffd27a'],'coals','drop','coal'),
 FX('Flame Wheels',['#2a1a10','#ff9a1a','#ffd23a','#fff2a0'],'wheel','none','wheel'),
 FX('Flaming Skulls',['#1a1214','#ff8a1a','#ffd23a','#fff2a0'],'skulls','lick','skullflame')
];
NEWS=NEWS.concat(FXS);

/* ================= NEW 400: object chains (planets, zodiac, tools) ================= */
function OBJ(name,cat,pal,fn,o){o=o||{};
  return {name:name,prem:1,cat:cat,c:pal,eyes:false,
    seg:function(g,c){if(c.i%(o.every||2))return;var k=(c.i/(o.every||2))|0;g.save();if(o.tilt)g.rotate((k%2?1:-1)*o.tilt);fn(g,c,k,false);g.restore();},
    head:function(g,c){g.save();g.scale(o.hs||1.3,o.hs||1.3);fn(g,c,0,true);g.restore();}};
}
function pln(g,c,k,base,feat,ring){
  if(ring&&ring.back)ring.back(g,c);
  __drawSphere(g,base,-.95,-.95,1.9,1.9);
  g.save();g.beginPath();g.arc(0,0,.93,0,TAU);g.clip();var ph=(c.t*.22+k*.37)%1;feat(g,c,k,ph);g.restore();
  var gr=g.createRadialGradient(-.35,-.4,.2,0,0,1.0);gr.addColorStop(0,'rgba(255,255,255,.18)');gr.addColorStop(.6,'rgba(0,0,0,0)');gr.addColorStop(1,'rgba(0,0,0,.5)');g.fillStyle=gr;g.beginPath();g.arc(0,0,.95,0,TAU);g.fill();
  if(ring&&ring.front)ring.front(g,c);
}
function wrapX(ph,x0){var x=((x0+ph*2)%2+2)%2-1;return x*1.15;}
function crat(g,col,n,seed,ph){for(var q=0;q<n;q++){var x=wrapX(ph,hsh(seed+q*3.1)*2-1),y=(hsh(seed+q*7.7)-.5)*1.5,r=.1+.14*hsh(seed+q*2.3);C(g,x,y,r,col);C(g,x-r*.2,y-r*.2,r*.7,'rgba(255,255,255,.12)');}}
function bandsF(cols,wob){return function(g,c,k,ph){for(var q=0;q<cols.length;q++){g.fillStyle=cols[q];var y=-.95+q*1.9/cols.length;g.beginPath();g.moveTo(-1,y);for(var x=-1;x<=1.01;x+=.2)g.lineTo(x,y+Math.sin(x*3+ph*TAU+q)*wob);g.lineTo(1,y+1.9/cols.length+.02);g.lineTo(-1,y+1.9/cols.length+.02);g.closePath();g.fill();}};}
var PLN='Planets & Moons';
var PLANETS=[
 OBJ('Mercury Rocks',PLN,['#9a948c','#5a554f'],function(g,c,k){pln(g,c,k,'#9a948c',function(g,c,k,ph){crat(g,'rgba(70,65,60,.7)',8,k*5.1,ph);});}),
 OBJ('Venus Clouds',PLN,['#e8c070','#c08a30'],function(g,c,k){pln(g,c,k,'#e8c070',function(g,c,k,ph){for(var q=0;q<5;q++){var p=[];for(var x=-1;x<=1.01;x+=.2)p.push(x,-.8+q*.4+Math.sin(x*3+ph*TAU*1+q*1.7)*.12);L(g,p,'rgba(190,120,30,.45)',.14);}});}),
 OBJ('Earth Spin',PLN,['#2a6ad0','#3aa84a'],function(g,c,k){pln(g,c,k,'#2a6ad0',function(g,c,k,ph){for(var q=0;q<4;q++){var x=wrapX(ph,hsh(q*2.7)*2-1),y=(hsh(q*5.3)-.5)*1.2;E(g,x,y,.35+.15*hsh(q),.25+.1*hsh(q+3),hsh(q)*3,'#3aa84a');}E(g,0,-.88,.7,.14,0,'#fff');E(g,0,.9,.7,.12,0,'#fff');for(var q=0;q<3;q++)E(g,wrapX(ph*1.3,hsh(q*9.1)*2-1),(hsh(q*4.1)-.5)*1.4,.3,.07,0,'rgba(255,255,255,.6)');});}),
 OBJ('Mars Dust',PLN,['#c0502a','#e8d8c8'],function(g,c,k){pln(g,c,k,'#c0502a',function(g,c,k,ph){crat(g,'rgba(90,30,15,.5)',5,k*3.3,ph);E(g,0,-.88,.5,.16,0,'#f4eee6');L(g,[wrapX(ph,-.5),.1,wrapX(ph,.1),.15],'rgba(80,25,10,.6)',.12);});}),
 OBJ('Jupiter Storm',PLN,['#d8a878','#a85a30'],function(g,c,k){pln(g,c,k,'#e8d0a8',function(g,c,k,ph){bandsF(['#d8a878','#f0e0c0','#b8784a','#f0e0c0','#c8905a','#f0e0c0','#a86a40'],.05)(g,c,k,ph);E(g,wrapX(ph*1.3,0),.35,.3,.18,0,'#c0402a');E(g,wrapX(ph*1.3,0),.35,.15,.08,0,'#e8806a');});}),
 OBJ('Saturn Rings',PLN,['#e8d098','#b89a60'],function(g,c,k){pln(g,c,k,'#e8d098',bandsF(['#d8bc84','#f4e4b8','#c8a870','#f0dca8'],.03),{back:function(g){g.save();g.rotate(-.35);E(g,0,0,1.75,.55,0,null,'#b8a070',.2);g.restore();},front:function(g){g.save();g.rotate(-.35);g.beginPath();g.ellipse(0,0,1.75,.55,0,0,PI);g.lineWidth=.2;g.strokeStyle='#d8c090';g.stroke();g.beginPath();g.ellipse(0,0,1.45,.45,0,0,PI);g.lineWidth=.06;g.strokeStyle='#8a7448';g.stroke();g.restore();}});}),
 OBJ('Uranus Ice',PLN,['#8ae0e8','#d8fbff'],function(g,c,k){pln(g,c,k,'#8ae0e8',function(g,c,k,ph){g.fillStyle='rgba(255,255,255,.18)';g.fillRect(-1,-.2,2,.3);},{front:function(g){g.save();g.rotate(1.35);g.beginPath();g.ellipse(0,0,1.3,.3,0,0,PI);g.lineWidth=.05;g.strokeStyle='rgba(220,250,255,.8)';g.stroke();g.restore();}});}),
 OBJ('Neptune Winds',PLN,['#2a4ae0','#8ab0ff'],function(g,c,k){pln(g,c,k,'#2a4ae0',function(g,c,k,ph){L(g,[wrapX(ph,-.6),-.3,wrapX(ph,-.2),-.25,wrapX(ph,.2),-.35],'rgba(220,235,255,.8)',.07);L(g,[wrapX(ph,-.3),.4,wrapX(ph,.4),.35],'rgba(220,235,255,.6)',.05);E(g,wrapX(ph*1.2,.2),.05,.28,.17,0,'#12288a');});}),
 OBJ('Pluto Heart',PLN,['#c8a890','#f0e4d8'],function(g,c,k){pln(g,c,k,'#c8a890',function(g,c,k,ph){crat(g,'rgba(120,80,60,.4)',4,k*2.2,ph);g.save();g.translate(wrapX(ph,.1),.0);g.scale(.45,.45);g.beginPath();heartP(g,1);g.fillStyle='#f4ece4';g.fill();g.restore();});}),
 OBJ('Full Moon',PLN,['#d0d0d4','#9a9aa4'],function(g,c,k){pln(g,c,k,'#dcdce0',function(g,c,k,ph){E(g,-.35,-.2,.4,.3,.5,'rgba(110,110,125,.45)');E(g,.35,.2,.35,.25,0,'rgba(110,110,125,.4)');crat(g,'rgba(110,110,125,.5)',6,k*1.7,0);});}),
 OBJ('Io Volcanoes',PLN,['#e8d040','#d85a10'],function(g,c,k){pln(g,c,k,'#e8d040',function(g,c,k,ph){for(var q=0;q<5;q++){var x=wrapX(ph,hsh(q*3.3)*2-1),y=(hsh(q*6.1)-.5)*1.5;C(g,x,y,.14,'#3a2a14');C(g,x,y,.07,Math.floor(c.t*4+q)%2?'#ff7a1a':'#c0400a');}});}),
 OBJ('Europa Cracks',PLN,['#e8e4d8','#a8603a'],function(g,c,k){pln(g,c,k,'#ece8dc',function(g,c,k,ph){for(var q=0;q<6;q++){var x=wrapX(ph,hsh(q*2.9)*2-1);L(g,[x,-.9,x+.3*(hsh(q)-.5),-.2,x-.2,.3,x+.3,.9],'#a8603a',.05);}});}),
 OBJ('Meteor Shower',PLN,['#ff8a3a','#2a2f4a'],function(g,c,k){C(g,0,0,.95,'#0c1030');for(var q=0;q<5;q++){var u=(c.t*.9+q*.2+k*.13)%1,x=.9-u*2.0+(q-2)*.05,y=-.9+u*1.8-(q%2)*.1;g.globalAlpha=1-u*.6;L(g,[x,y,x+.5,y-.5],'rgba(255,170,80,.7)',.09);C(g,x,y,.09,'#fff2a0');g.globalAlpha=1;}for(var q=0;q<5;q++)C(g,-.7+hsh(q+k)*1.4,-.7+hsh(q*3+k)*1.4,.03,'#fff');}),
 OBJ('Asteroid Belt',PLN,['#8a8278','#5a544c'],function(g,c,k){g.save();g.rotate(k*1.7+c.t*.4);var p=[];for(var q=0;q<9;q++){var a=q*TAU/9,r=.75+.2*hsh(k*3+q*1.7);p.push(Math.cos(a)*r,Math.sin(a)*r);}P(g,p,'#8a8278','#4a443c',.05);C(g,-.2,-.2,.2,'#6a645a');C(g,.25,.25,.14,'#6a645a');C(g,.25,-.3,.1,'#a29a8e');g.restore();}),
 OBJ('Nebula Pearls',PLN,['#d08aff','#ff8ad0'],function(g,c,k){var gr=g.createRadialGradient(-.2,-.2,.05,0,0,.95);gr.addColorStop(0,'#fff');gr.addColorStop(.3,'#e0a8ff');gr.addColorStop(.7,'#9a5ae0');gr.addColorStop(1,'#3a1a7a');g.fillStyle=gr;g.beginPath();g.arc(0,0,.95,0,TAU);g.fill();g.save();g.beginPath();g.arc(0,0,.93,0,TAU);g.clip();for(var q=0;q<12;q++){var a=q*2.4+c.t*.5+k;STAR(g,Math.cos(a)*.6*hsh(q+k),Math.sin(a)*.6*hsh(q*2+k),.09,.03,a,'#fff');}g.restore();}),
 OBJ('Galaxy Disc',PLN,['#5a3aff','#ffd8ff'],function(g,c,k){C(g,0,0,.95,'#0a0620');g.save();g.rotate(c.t*.6+k);for(var a=0;a<2;a++){g.rotate(PI);var p=[];for(var q=0;q<20;q++){var t=q*.2;p.push(Math.cos(t*1.5)*t*.2,Math.sin(t*1.5)*t*.2);}L(g,p,'rgba(150,110,255,.8)',.18);L(g,p,'rgba(255,230,255,.8)',.06);}g.restore();C(g,0,0,.2,'#fff3c0');}),
 OBJ('Lava Exoplanet',PLN,['#1a1214','#ff6a1a'],function(g,c,k){pln(g,c,k,'#2a1c1c',function(g,c,k,ph){for(var q=0;q<6;q++){var x=wrapX(ph,hsh(q*2.9)*2-1);L(g,[x,-.9,x+.3*(hsh(q)-.5),-.2,x-.2,.3,x+.3,.9],'#ff6a1a',.07);}});}),
 OBJ('Teal Gas Giant',PLN,['#2ac0b0','#8a4ae0'],function(g,c,k){pln(g,c,k,'#2ac0b0',bandsF(['#1a9a90','#7ae8d8','#8a4ae0','#5ad0c0','#1a8a80'],.06));})
];
/* ---- zodiac coins ---- */
var ZOD=[['Aries','♈','#e8352e','tri'],['Taurus','♉','#3aa84a','sq'],['Gemini','♊','#ffd23a','hex'],['Cancer','♋','#2a9df4','drop'],['Leo','♌','#ff8a1a','tri'],['Virgo','♍','#8a6a3a','sq'],['Libra','♎','#ff8ac0','hex'],['Scorpio','♏','#2a4ab0','drop'],['Sagittarius','♐','#9a4ac0','tri'],['Capricorn','♑','#4a6a4a','sq'],['Aquarius','♒','#4adfff','hex'],['Pisces','♓','#7a5ae0','drop']];
function zshape(g,t,r){g.beginPath();if(t==='tri'){ngonP(g,3,r*1.1,-PI/2);}else if(t==='sq'){rrP(g,-r*.85,-r*.85,r*1.7,r*1.7,r*.2);}else if(t==='hex'){ngonP(g,6,r,0);}else{g.save();g.rotate(PI/2);shapeP(g,'drop',r);g.restore();}}
var ZODS=ZOD.map(function(z,zi){return OBJ(z[0]+' Sign','Zodiac',[z[2],'#fff'],function(g,c,k,hd){g.save();g.rotate(Math.PI/2);var pulse=1+.04*Math.sin(c.t*3.2+k+zi);g.scale(pulse,pulse);zshape(g,z[3],.95);g.fillStyle=mix(z[2],'k',.5);g.fill();zshape(g,z[3],.85);g.fillStyle=z[2];g.fill();zshape(g,z[3],.85);g.lineWidth=.05;g.strokeStyle='rgba(255,255,255,.55)';g.stroke();var gl=g.createLinearGradient(0,-.8,0,.8);gl.addColorStop(0,'rgba(255,255,255,.35)');gl.addColorStop(1,'rgba(0,0,0,.22)');g.fillStyle=gl;zshape(g,z[3],.85);g.fill();var orbA=c.t*2.4+k*.9;C(g,Math.cos(orbA)*.72,Math.sin(orbA)*.72,.08,'rgba(255,255,255,.85)');g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';g.save();g.scale(.02,.02);g.font='bold 56px "Segoe UI Symbol","Noto Sans Symbols","DejaVu Sans",sans-serif';g.fillText(z[1]+'︎',0,4);g.restore();if(Math.sin(c.t*3+k*2)>.7){g.fillStyle='#fff';star4(g,.5,-.5,.26);}g.restore();},{every:2});});
/* ---- tools ---- */
var TL='Tools';
function hand(g,col,x0,x1,w){RR(g,(x0+x1)/2,0,x1-x0,w,w*.45,col);g.fillStyle='rgba(255,255,255,.25)';g.fillRect(x0+.05,-w*.4,x1-x0-.1,w*.18);}
var TOOLS=[
 OBJ('Claw Hammers',TL,['#8a5a2b','#8d96a4'],function(g,c,k){var sw=Math.sin(c.t*4+k)*.15;g.rotate(sw);hand(g,'#a86a30',-.9,.5,.24);RR(g,.62,0,.34,.8,.06,'#8d96a4','#3a414c',.04);P(g,[.45,-.18,.9,-.18,.9,-.5,.62,-.45],'rgba(0,0,0,0)');RR(g,.62,.0,.12,.8,.03,'rgba(255,255,255,.35)');P(g,[.78,-.25,1.05,-.48,1.05,-.28,.82,-.15],'#8d96a4');},{tilt:.5}),
 OBJ('Wrenches',TL,['#c0c6d0','#5a6270'],function(g,c,k){hand(g,'#9aa3b0',-.85,.5,.24);C(g,.72,0,.34,'#9aa3b0','#3a414c',.04);RR(g,.9,0,.4,.28,.05,'#161a2a');C(g,-.9,0,.18,'#9aa3b0');C(g,-.9,0,.08,'#161a2a');},{tilt:.45}),
 OBJ('Screwdrivers',TL,['#2a9df4','#c0c6d0'],function(g,c,k){RR(g,-.5,0,.8,.4,.18,['#2a9df4','#e8352e','#f2c230'][k%3]);g.fillStyle='rgba(0,0,0,.25)';for(var q=-.8;q<=-.2;q+=.16)g.fillRect(-.9+(q+.8)*.0+q*.0,-.15,.04,.3);L(g,[-.1,0,.95,0],'#c0c6d0',.1);P(g,[.95,-.1,1.15,-.06,1.15,.06,.95,.1],'#8d96a4');},{tilt:.4}),
 OBJ('Circular Saws',TL,['#c0c6d0','#e8352e'],function(g,c,k){g.save();g.rotate(c.t*10*(k%2?1:-1));C(g,0,0,.8,'#c0c6d0');for(var q=0;q<14;q++){g.rotate(TAU/14);P(g,[.78,-.1,1.0,0,.78,.1],'#c0c6d0');}C(g,0,0,.55,null,'#8d96a4',.04);C(g,0,0,.2,'#2a2d33');g.restore();g.fillStyle='rgba(255,255,255,.25)';g.beginPath();g.ellipse(-.3,-.35,.4,.18,-.5,0,TAU);g.fill();}),
 OBJ('Pliers',TL,['#e8352e','#8d96a4'],function(g,c,k){var o=.18+.1*Math.sin(c.t*3+k);for(var s=-1;s<=1;s+=2){g.save();g.rotate(s*o);L(g,[-.9,0,.2,0],'#e8352e',.22);P(g,[.2,-.05*s,.95,-.02*s,.9,.14*s,.2,.16*s],'#8d96a4');g.restore();}C(g,.15,0,.12,'#444');},{tilt:.3}),
 OBJ('Paintbrushes',TL,['#ff8a1a','#2a9df4'],function(g,c,k){var col=['#e8352e','#2a9df4','#f2c230','#3aa84a','#9a4ac0'][(k+Math.floor(c.t*.7))%5];L(g,[-.95,0,.3,0],'#a86a30',.2);RR(g,.4,0,.3,.26,.04,'#c0c6d0');P(g,[.55,-.18,1.1,-.05,1.15,.0,1.1,.05,.55,.18],col);},{tilt:.45}),
 OBJ('Scissors',TL,['#c0c6d0','#e8352e'],function(g,c,k){var o=.12+.22*Math.abs(Math.sin(c.t*3+k));for(var s=-1;s<=1;s+=2){g.save();g.rotate(s*o);P(g,[-.2,0,1.05,-.04*s,1.05,.0,-.2,.12*s],'#c0c6d0','#6a7280',.03);g.restore();C(g,-.55,s*.28,.26,null,'#e8352e',.1);}C(g,-.1,0,.07,'#444');},{tilt:.3}),
 OBJ('Tape Measures',TL,['#f2c230','#222'],function(g,c,k){RR(g,-.35,0,.9,.9,.2,'#f2c230','#a07a00',.05);C(g,-.35,0,.25,'#222');var l=.6+.3*Math.sin(c.t*2+k);RR(g,.85+l/2-.3,0,l,.18,.02,'#fff3a0','#888',.02);g.strokeStyle='#222';g.lineWidth=.03;g.beginPath();for(var q=0;q<8;q++){g.moveTo(.55+q*.1,-.08);g.lineTo(.55+q*.1,.08);}g.stroke();},{tilt:.25}),
 OBJ('Pickaxes',TL,['#8d96a4','#8a5a2b'],function(g,c,k){L(g,[-.9,0,.9,0],'#a86a30',.16);g.save();g.translate(.6,0);P(g,[-.15,-.1,-.15,.1,-.0,.12,.2,.8,.55,.5,.1,0,.55,-.5,.2,-.8,.0,-.12],'#8d96a4','#3a414c',.04);g.restore();},{tilt:.5}),
 OBJ('Hatchets',TL,['#c0392b','#8a5a2b'],function(g,c,k){L(g,[-.9,0,.7,0],'#a86a30',.17);P(g,[.4,-.12,.4,.12,.65,.9,1.0,.7,1.0,-.7,.65,-.9],'#aeb6c4','#3a414c',.04);g.fillStyle='rgba(255,255,255,.3)';g.fillRect(.5,-.1,.45,.04);},{tilt:.5}),
 OBJ('Shovels',TL,['#8d96a4','#8a5a2b'],function(g,c,k){L(g,[-.95,0,.3,0],'#a86a30',.15);RR(g,-.95,0,.2,.45,.06,'#a86a30');P(g,[.3,-.1,.3,.1,.55,.52,1.0,.2,1.0,-.2,.55,-.52],'#8d96a4','#3a414c',.04);},{tilt:.45}),
 OBJ('Nails',TL,['#aeb6c4','#555'],function(g,c,k){for(var q=-1;q<=1;q++){g.save();g.translate(0,q*.5);g.rotate(q*.2);L(g,[-.7,0,.7,0],'#aeb6c4',.07);RR(g,-.75,0,.12,.4,.04,'#c0c6d0');g.restore();}},{tilt:.6}),
 OBJ('Hex Nuts',TL,['#c0c6d0','#5a6270'],function(g,c,k){g.save();g.rotate(c.t*(k%2?1:-1)*1.2);polyP(g,6,.92,'#6a7280');polyP(g,6,.82,'#c0c6d0');C(g,0,0,.4,'#2a2d33');C(g,0,0,.4,null,'#8d96a4',.06);g.restore();g.fillStyle='rgba(255,255,255,.3)';g.fillRect(-.6,-.75,.8,.1);}),
 OBJ('Wood Screws',TL,['#d9b84a','#7a5a10'],function(g,c,k){RR(g,-.8,0,.3,.7,.1,'#d9b84a','#7a5a10',.03);L(g,[-.8,-.25,-.8,.25],'#7a5a10',.05);L(g,[-.6,0,1.0,0],'#d9b84a',.12);for(var q=0;q<9;q++){L(g,[-.5+q*.17,-.12,-.4+q*.17,.12],'#7a5a10',.04);}},{tilt:.5}),
 OBJ('Ratchets',TL,['#8d96a4','#e8352e'],function(g,c,k){hand(g,'#8d96a4',-.9,.2,.26);C(g,.45,0,.42,'#6a7280');g.save();g.translate(.45,0);g.rotate(c.t*2+k);polyP(g,6,.3,'#c0c6d0','#222',.04);g.restore();C(g,-.9,0,.15,'#e8352e');},{tilt:.4}),
 OBJ('Spirit Levels',TL,['#f2c230','#7ad07a'],function(g,c,k){RR(g,0,0,2.0,.5,.1,'#f2c230','#a07a00',.04);RR(g,0,0,.7,.26,.12,'#e8ffd0','#555',.03);var b=Math.sin(c.t*2+k)*.18;C(g,b,0,.1,'#7ad07a','#2a6a2a',.02);L(g,[-.2,-.13,-.2,.13],'#555',.02);L(g,[.2,-.13,.2,.13],'#555',.02);},{tilt:.3}),
 OBJ('Chisels',TL,['#c0c6d0','#a86a30'],function(g,c,k){RR(g,-.6,0,.9,.36,.14,'#a86a30');g.fillStyle='rgba(0,0,0,.2)';g.fillRect(-.6,-.18,.9,.04);P(g,[-.1,-.14,1.0,-.2,1.0,.2,-.1,.14],'#c0c6d0','#6a7280',.03);P(g,[.8,-.2,1.0,-.2,1.0,.2,.8,.2],'#e8ecf2');},{tilt:.4}),
 OBJ('Paint Rollers',TL,['#e8352e','#c0c6d0'],function(g,c,k){var col=['#e8352e','#2a9df4','#f2c230'][k%3];RR(g,0,-.2,1.6,.5,.2,col);g.fillStyle='rgba(255,255,255,.25)';g.fillRect(-.7,-.36,1.4,.1);L(g,[.8,-.2,1.0,-.2,1.0,.35,-.3,.35,-.3,.7],'#8d96a4',.06);RR(g,-.3,.75,.15,.5,.06,'#a86a30');},{tilt:.2})
];
NEWS=NEWS.concat(PLANETS,ZODS,TOOLS);

/* ================= NEW 400: instruments, sports, emoji, weather ================= */
var IN='Instruments';
function tubeOf(name,cat,cols,bodyFn,headFn){return MV(name,cat,cols,bodyFn,headFn);}
var INSTR=[
 tubeOf('Guitar Strings',IN,['#c0752e','#e8d8a0'],function(g,c){var W=.8;g.fillStyle='#c0752e';g.fillRect(-.64,-W,.66,W*2);g.fillStyle='#7a4a1a';g.fillRect(-.64,-W,.66,.06);for(var s=0;s<6;s++){var y=-.6+s*.24,a=c.i*c.sp;var p=[];for(var x=-.62;x<0;x+=.1)p.push(x,y+Math.sin((a-x)*9+c.t*30+s)*.02*(1+Math.sin(c.t*3+s)));L(g,p,'#ece4c8',.025+s*.003);}g.fillStyle='#e8d8a0';perOv(g,c,.9,0,function(g,x){g.fillRect(x-.02,-W,.04,W*2);});},
  function(g,c){E(g,0,0,1.2,.9,0,'#c0752e','#6a3a10',.05);E(g,.1,0,.8,.55,0,'#8a4e1a');C(g,.1,0,.28,'#1a0e06');RR(g,.5,0,.7,.2,.05,'#4a2a10');for(var k=0;k<6;k++)L(g,[-.3,-.3+k*.12,1.5,-.3+k*.12],'#ece4c8',.025);RR(g,1.55,0,.5,.34,.08,'#4a2a10');for(var k=0;k<3;k++){C(g,1.4+k*.15,.22,.05,'#ccc');C(g,1.4+k*.15,-.22,.05,'#ccc');}}),
 tubeOf('Xylophone',IN,['#e8352e','#2a9df4'],function(g,c){var W=.92,cols=['#e8352e','#ff8a1a','#f2c230','#3aa84a','#2a9df4','#9a4ac0'];var k=Math.floor(c.i*c.sp/.34),col=cols[pm(k,6)];var h=W*(.5+.5*pm(k,6)/5);g.fillStyle='#6a4a2a';g.fillRect(-.64,-W,.66,W*2);g.fillStyle=col;g.fillRect(-.55,-h,.5,h*2);g.fillStyle='rgba(255,255,255,.35)';g.fillRect(-.55,-h,.5,.1);C(g,-.3,-h+.15,.05,'#222');C(g,-.3,h-.15,.05,'#222');},
  function(g,c){var a=Math.sin(c.t*6);L(g,[-.6,.6,.9,-.2+a*.2],'#d8b878',.1);C(g,.9,-.2+a*.2,.2,'#e8352e');L(g,[-.6,-.6,.9,.2-a*.2],'#d8b878',.1);C(g,.9,.2-a*.2,.2,'#2a9df4');C(g,-.5,0,.55,'#6a4a2a');}),
 tubeOf('Snare Drums',IN,['#e8352e','#e8e8f0'],function(g,c){if(c.i%2)return;C(g,0,0,.94,'#aeb6c4');C(g,0,0,.84,'#e8e8f0');C(g,0,0,.84,null,'#bbb',.03);g.save();g.rotate(k0(c));P(g,[0,0,0,0],'#000');g.restore();for(var q=0;q<10;q++){var a=q*TAU/10;RR(g,Math.cos(a)*.9,Math.sin(a)*.9,.1,.16,.02,'#c0c6d0');}var h=Math.max(0,Math.sin(c.t*8+c.i));C(g,0,0,.2+.1*h,'rgba(0,0,0,.12)');},
  function(g,c){C(g,0,0,1.0,'#e8352e');C(g,0,0,.82,'#e8e8f0');for(var s=-1;s<=1;s+=2){var a=Math.sin(c.t*10+(s>0?0:PI));L(g,[-.6,s*.7,.3+a*.2,s*.2],'#d8b878',.09);C(g,.3+a*.2,s*.2,.07,'#d8b878');}}),
 tubeOf('Brass Trumpet',IN,['#e8b82a','#fff3a0'],function(g,c){var W=.4;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#fff3a0');gr.addColorStop(.4,'#e8b82a');gr.addColorStop(1,'#8a5a00');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);if(c.i%5===0){for(var q=-1;q<=1;q++){var p=Math.max(0,Math.sin(c.t*7+q*2));RR(g,-.3,q*.32,.12,.2,.04,'#fff3a0');L(g,[-.3,q*.32-.1-p*.1,-.3,q*.32-.4],'#c89a1a',.06);}}if(c.i%9===4){g.strokeStyle='#e8b82a';g.lineWidth=.12;g.beginPath();g.arc(-.3,0,.8,-.9,.9);g.stroke();}},
  function(g,c){P(g,[-.3,-.35,-.3,.35,1.3,1.2,1.3,-1.2],'#e8b82a','#8a5a00',.05);E(g,1.3,0,.2,1.2,0,'#fff3a0','#8a5a00',.05);E(g,1.3,0,.1,.7,0,'#3a2a00');}),
 tubeOf('Violins',IN,['#a8501c','#e8c070'],function(g,c){if(c.i%3)return;g.save();g.rotate(PI/2);E(g,0,-.35,.4,.35,0,'#a8501c','#5a2a08',.04);E(g,0,.4,.5,.42,0,'#a8501c','#5a2a08',.04);RR(g,0,.0,.5,.4,.1,'#a8501c');g.restore();L(g,[-.1,-.55,-.1,.55],'#ece4c8',.02);RR(g,.0,0,.12,.5,.03,'#2a1608');L(g,[-.5,-.2,-.4,-.3],'#2a1608',.04);L(g,[-.5,.2,-.4,.3],'#2a1608',.04);},
  function(g,c){var b=Math.sin(c.t*5);E(g,0,0,1.0,.8,0,'#a8501c','#5a2a08',.05);E(g,.05,0,.6,.5,0,'#8a3a10');L(g,[-.2,-.3,-.2,.3],'#2a1608',.08);L(g,[-.5,-.9,.6+b*.1,.9],'#d8b878',.05);L(g,[-.5,-.9,.6+b*.1,.9],'#fff',.015);RR(g,1.3,0,.9,.18,.04,'#2a1608');}),
 tubeOf('Maracas',IN,['#e8352e','#f2c230'],function(g,c){if(c.i%2)return;var sw=Math.sin(c.t*14+c.i)*.25;g.save();g.rotate(sw);L(g,[-.9,0,-.2,0],'#c8a050',.14);var col=['#e8352e','#2a9df4','#f2c230','#3aa84a'][(c.i>>1)%4];E(g,.3,0,.6,.55,0,col,'#222',.04);for(var q=0;q<5;q++)C(g,.1+q*.12,(q%2?.2:-.2),.06,'#fff');g.restore();},
  function(g,c){var sw=Math.sin(c.t*14)*.3;for(var s=-1;s<=1;s+=2){g.save();g.rotate(s*.35+sw*s);L(g,[-.5,0,.5,0],'#c8a050',.14);E(g,1.0,0,.55,.5,0,s>0?'#e8352e':'#2a9df4','#222',.04);g.restore();}}),
 tubeOf('Tambourines',IN,['#f2c230','#c0c6d0'],function(g,c){if(c.i%2)return;g.save();g.rotate(c.t*(c.i%4?3:-3));C(g,0,0,.9,'#c8a050');C(g,0,0,.7,'#f4ecd8');for(var q=0;q<8;q++){var a=q*TAU/8;C(g,Math.cos(a)*.8,Math.sin(a)*.8,.14,'#c0c6d0','#6a7280',.03);}g.restore();},
  function(g,c){g.save();g.rotate(Math.sin(c.t*12)*.15);C(g,0,0,1.0,'#c8a050');C(g,0,0,.8,'#f4ecd8');for(var q=0;q<10;q++){var a=q*TAU/10;C(g,Math.cos(a)*.9,Math.sin(a)*.9,.14,'#c0c6d0','#6a7280',.03);}g.restore();}),
 tubeOf('Cymbals',IN,['#e8c040','#fff3a0'],function(g,c){if(c.i%2)return;var s=1+.06*Math.sin(c.t*20+c.i);g.save();g.scale(s,s);C(g,0,0,.95,'#e8c040');C(g,0,0,.72,null,'#a87a10',.03);C(g,0,0,.5,null,'#a87a10',.03);C(g,0,0,.2,'#8a6a10');g.fillStyle='rgba(255,255,255,'+(.25+.2*Math.sin(c.t*5+c.i))+')';g.beginPath();g.ellipse(-.3,-.35,.5,.18,-.5,0,TAU);g.fill();g.restore();},
  function(g,c){var o=Math.abs(Math.sin(c.t*5))*.4;g.save();g.translate(0,-o);C(g,0,0,.9,'#e8c040');C(g,0,0,.55,null,'#a87a10',.03);C(g,0,0,.2,'#8a6a10');g.restore();g.save();g.translate(0,o);C(g,0,0,.9,'#c8a030');C(g,0,0,.55,null,'#a87a10',.03);g.restore();}),
 tubeOf('Accordion',IN,['#c0392b','#f4ecd8'],function(g,c){var W=.8,ex=.5+.5*Math.sin(c.t*2+c.i*.15);g.fillStyle='#c0392b';g.fillRect(-.64,-W,.66,W*2);g.strokeStyle='#4a0f08';g.lineWidth=.06;var sp=.12+.1*ex;g.beginPath();for(var x=-.64+((c.i*c.sp)%sp);x<0;x+=sp){g.moveTo(x,-W);g.lineTo(x,W);}g.stroke();g.fillStyle='rgba(255,255,255,.2)';g.fillRect(-.64,-W,.66,.15);},
  function(g,c){RR(g,0,0,1.2,1.9,.15,'#2a2f3a');for(var q=0;q<4;q++)for(var r=0;r<3;r++)C(g,-.3+q*.3,-.5+r*.5,.12,'#f4ecd8');RR(g,.6,0,.2,1.8,.04,'#c0c6d0');}),
 tubeOf('Silver Flute',IN,['#d8dee8','#8d96a4'],function(g,c){var W=.34;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#fff');gr.addColorStop(.5,'#c0c6d0');gr.addColorStop(1,'#6a7280');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.4,0,function(g,x,j){C(g,x,0,.1,'#2a2d33');if(j%3===0)C(g,x,0,.14,null,'#8d96a4',.03);});},
  function(g,c){RR(g,.2,0,1.8,.7,.3,'#c0c6d0','#6a7280',.04);E(g,.9,0,.25,.16,0,'#2a2d33');for(var k=0;k<3;k++){var u=(c.t*.8+k*.33)%1;g.globalAlpha=1-u;STAR(g,1.4+u*.6,(k-1)*.4,.12,.05,u,'#7ad8ff');g.globalAlpha=1;}}),
 tubeOf('Vinyl Records',IN,['#111','#e8352e'],function(g,c){if(c.i%2)return;g.save();g.rotate(c.t*(c.i%4?2:-2));C(g,0,0,.95,'#111');for(var q=0;q<4;q++)C(g,0,0,.55+q*.1,null,'rgba(255,255,255,.1)',.02);C(g,0,0,.3,['#e8352e','#2a9df4','#f2c230'][(c.i>>1)%3]);C(g,0,0,.06,'#111');g.restore();g.fillStyle='rgba(255,255,255,.18)';g.beginPath();g.ellipse(-.3,-.4,.5,.15,-.5,0,TAU);g.fill();},
  function(g,c){g.save();g.rotate(c.t*3);C(g,0,0,1.0,'#111');for(var q=0;q<5;q++)C(g,0,0,.5+q*.1,null,'rgba(255,255,255,.1)',.02);C(g,0,0,.32,'#e8352e');C(g,0,0,.06,'#111');g.restore();L(g,[-.9,-.9,.1,-.1],'#c0c6d0',.07);}),
 tubeOf('Cassette Tapes',IN,['#2a9df4','#f2f2f2'],function(g,c){if(c.i%2)return;var col=['#2a9df4','#e8352e','#3aa84a','#f2c230'][(c.i>>1)%4];RR(g,0,0,1.8,1.2,.1,col,'#222',.04);RR(g,0,0,1.4,.6,.1,'#f2f2f2');for(var s=-1;s<=1;s+=2){g.save();g.translate(s*.4,0);g.rotate(c.t*3*s);C(g,0,0,.2,'#222');for(var q=0;q<6;q++){g.rotate(TAU/6);L(g,[.1,0,.18,0],'#f2f2f2',.04);}g.restore();}},
  function(g,c){RR(g,0,0,2.0,1.5,.12,'#2a9df4','#222',.05);RR(g,0,0,1.5,.7,.1,'#f2f2f2');for(var s=-1;s<=1;s+=2){g.save();g.translate(s*.45,0);g.rotate(c.t*3*s);C(g,0,0,.22,'#222');for(var q=0;q<6;q++){g.rotate(TAU/6);L(g,[.1,0,.2,0],'#f2f2f2',.04);}g.restore();}}),
 tubeOf('Music Notes',IN,['#7a4ae0','#ffd23a'],function(g,c){if(c.i%2)return;var b=Math.sin(c.t*4+c.i)*.15,col=['#7a4ae0','#e8352e','#2a9df4','#3aa84a'][(c.i>>1)%4];g.save();g.translate(0,b);E(g,-.2,.4,.3,.22,-.4,col);L(g,[.05,.35,.05,-.7],col,.09);if((c.i>>1)%2){E(g,-.2+.7,.55,.3,.22,-.4,col);L(g,[.5,.5,.5,-.6],col,.09);L(g,[.05,-.7,.5,-.6],col,.2);}else{L(g,[.05,-.7,.4,-.4],col,.12);}g.restore();},
  function(g,c){C(g,0,0,1.0,'#7a4ae0');C(g,0,0,.9,null,'#fff',.04);var b=Math.sin(c.t*4)*.08;E(g,-.2,.3+b,.28,.2,-.4,'#fff');L(g,[.03,.25+b,.03,-.6+b],'#fff',.08);L(g,[.03,-.6+b,.4,-.3+b],'#fff',.1);}),
 tubeOf('Bongo Drums',IN,['#c0752e','#f4ecd8'],function(g,c){if(c.i%2)return;for(var s=-1;s<=1;s+=2){C(g,-.1,s*.5,.48,'#a85a1c','#5a2a08',.04);C(g,-.1,s*.5,.38,'#f4ecd8');var h=Math.max(0,Math.sin(c.t*9+c.i*1.4+s));C(g,-.1,s*.5,.12*h,'rgba(0,0,0,.18)');}},
  function(g,c){for(var s=-1;s<=1;s+=2){C(g,0,s*.55,.55,'#a85a1c','#5a2a08',.05);C(g,0,s*.55,.44,'#f4ecd8');C(g,.1,s*.55,.1,'rgba(0,0,0,'+(.15+.1*Math.sin(c.t*9+s))+')');}}),
 tubeOf('Harp Strings',IN,['#e8c070','#fff3c0'],function(g,c){var W=.9;g.fillStyle='#7a4a1a';g.fillRect(-.64,-W,.66,.12);g.fillRect(-.64,W-.12,.66,.12);g.fillStyle='rgba(30,16,6,.9)';g.fillRect(-.64,-W+.12,.66,W*2-.24);for(var q=0;q<7;q++){var y=-.7+q*.23,v=Math.sin(c.t*12+c.i+q)*.03;L(g,[-.64,y,-.3,y+v,0,y],'#fff3c0',.025);}},
  function(g,c){P(g,[-.5,-.9,1.3,-.9,-.5,.9],'#c89a50','#7a4a1a',.05);L(g,[-.3,-.7,1.0,-.7],'#7a4a1a',.1);for(var q=0;q<6;q++){var x=-.2+q*.2;L(g,[x,-.7+q*.0,x-.1,.5-q*.14],'#fff3c0',.03);}}),
 tubeOf('Equalizer Stage',IN,['#19e0ff','#ff2bd6'],function(g,c){var W=.92;g.fillStyle='#10101a';g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.22,0,function(g,x,j){var h=.2+.8*Math.abs(Math.sin(c.t*5+j*1.3+Math.sin(j)));for(var q=0;q<7;q++){if(q/7<h){g.fillStyle=q>4?'#ff2bd6':(q>2?'#ffd23a':'#19e0ff');g.fillRect(x-.08,W-q*.27-.24,.16,.2);}}});},
  function(g,c){RR(g,0,0,1.9,1.7,.2,'#10101a','#19e0ff',.05);for(var q=0;q<5;q++){var h=.2+.8*Math.abs(Math.sin(c.t*6+q*1.3));RR(g,-.6+q*.28,.6-h*.6,.18,h*1.2,.03,q%2?'#ff2bd6':'#19e0ff');}})
];
function k0(c){return 0;}
/* ---- sports ---- */
var SP='Sports Gear';
function ball(name,cols,fn,o){return OBJ(name,SP,cols,function(g,c,k,hd){g.save();g.rotate(c.t*(o&&o.spin||1.2)*(k%2?1:-1)+k);fn(g,c,k);g.restore();var gr=g.createRadialGradient(-.35,-.4,.1,0,0,1.0);gr.addColorStop(0,'rgba(255,255,255,.35)');gr.addColorStop(.5,'rgba(255,255,255,0)');gr.addColorStop(1,'rgba(0,0,0,.35)');g.fillStyle=gr;g.beginPath();g.arc(0,0,.95,0,TAU);g.fill();},o);}
var SPORTS=[
 ball('Gridiron Footballs',['#8a4a1c','#fff'],function(g){E(g,0,0,1.0,.62,0,'#8a4a1c','#4a2408',.04);L(g,[-.2,0,.2,0],'#fff',.06);for(var q=-2;q<=2;q++)L(g,[q*.08,-.12,q*.08,.12],'#fff',.04);L(g,[-.7,-.2,-.7,.2],'#fff',.05);L(g,[.7,-.2,.7,.2],'#fff',.05);},{spin:.6}),
 ball('Golf Balls',['#f8f8f8','#ddd'],function(g){C(g,0,0,.95,'#f8f8f8');for(var r=-3;r<=3;r++)for(var q=-3;q<=3;q++){var x=q*.25+(r%2?.12:0),y=r*.25;if(x*x+y*y<.72)C(g,x,y,.07,'rgba(150,150,160,.45)');}}),
 ball('Billiard Balls',['#e8352e','#222'],function(g,c,k){var cols=['#f2c230','#2a4ab0','#e8352e','#7a1fd0','#ff8a1a','#1f8a5a','#8a1f1f','#111'],col=cols[k%8];C(g,0,0,.95,col);C(g,0,0,.45,'#f8f8f8');g.fillStyle='#111';g.font='bold 40px sans-serif';g.save();g.scale(.02,.02);g.textAlign='center';g.textBaseline='middle';g.rotate(-(c.t*1.2*(k%2?1:-1)+k)*1+Math.PI/2);g.fillText(String(k%8+1),0,2);g.restore();},{spin:.0,every:2}),
 ball('Volleyballs',['#f4e8c0','#2a9df4'],function(g){C(g,0,0,.95,'#f4ecc8');g.lineWidth=.05;g.strokeStyle='#8a7a40';for(var q=0;q<3;q++){g.save();g.rotate(q*TAU/3);g.beginPath();g.arc(-1.1,0,.9,-.6,.6);g.stroke();g.beginPath();g.moveTo(.0,-.95);g.lineTo(.0,.0);g.stroke();g.restore();C(g,0,0,.0,'#fff');}g.fillStyle='rgba(42,157,244,.5)';g.beginPath();g.arc(0,0,.95,.4,1.5);g.lineTo(0,0);g.fill();}),
 OBJ('Hockey Pucks',SP,['#111','#c0c6d0'],function(g,c,k){g.save();g.scale(1,.8);C(g,0,0,.95,'#08080c');C(g,0,0,.8,'#1a1a22');C(g,0,0,.8,null,'#3a3a46',.04);g.restore();g.fillStyle='rgba(255,255,255,.16)';g.beginPath();g.ellipse(-.2,-.3,.5,.1,0,0,TAU);g.fill();L(g,[-.35,.05,.35,.05],'#444',.05);}),
 ball('Cricket Balls',['#c0261f','#f4ecd8'],function(g){C(g,0,0,.95,'#b8201a');L(g,[-.95,0,.95,0],'#f4ecd8',.05);for(var q=-4;q<=4;q++){L(g,[q*.2-.05,-.14,q*.2+.05,-.04],'#f4ecd8',.03);L(g,[q*.2-.05,.04,q*.2+.05,.14],'#f4ecd8',.03);}}),
 OBJ('Shuttlecocks',SP,['#f8f8f8','#e8352e'],function(g,c,k){g.save();g.rotate(PI);P(g,[-.2,-.15,-.2,.15,-1.0,.7,-1.0,-.7],'rgba(248,248,248,.95)','#bbb',.03);for(var q=-3;q<=3;q++)L(g,[-.2,q*.05,-1.0,q*.2],'#ccc',.025);g.restore();C(g,.2,0,.45,'#e8352e','#7a1a12',.04);C(g,.1,-.1,.15,'rgba(255,255,255,.35)');}),
 OBJ('Ping Pong Paddles',SP,['#e8352e','#f2f2f2'],function(g,c,k){var sw=Math.sin(c.t*5+k)*.25;g.rotate(sw);C(g,.2,0,.6,k%2?'#2a4ab0':'#e8352e','#222',.04);RR(g,-.75,0,.55,.2,.08,'#c88a4a');C(g,.2,0,.45,null,'rgba(255,255,255,.25)',.03);C(g,-.5,-.0,.0,'#fff');if(k%2===0)C(g,1.0,-.3+sw,.12,'#f8f8f8','#ccc',.02);}),
 OBJ('Dartboards',SP,['#e8352e','#3aa84a'],function(g,c,k){C(g,0,0,.95,'#111');for(var q=0;q<12;q++){g.save();g.rotate(q*TAU/12+c.t*.5*(k%2?1:-1));g.beginPath();g.moveTo(0,0);g.arc(0,0,.88,0,TAU/12);g.fillStyle=q%2?'#f4ecc8':'#222';g.fill();g.beginPath();g.arc(0,0,.88,0,TAU/12);g.arc(0,0,.78,TAU/12,0,true);g.fillStyle=q%2?'#e8352e':'#3aa84a';g.fill();g.restore();}C(g,0,0,.16,'#3aa84a');C(g,0,0,.07,'#e8352e');}),
 OBJ('Boxing Gloves',SP,['#e8352e','#f2f2f2'],function(g,c,k){var p=Math.sin(c.t*6+k)*.12;E(g,.1+p,0,.8,.62,0,k%2?'#2a4ab0':'#e8352e','#222',.04);E(g,-.5+p,0,.35,.4,0,k%2?'#1a3a90':'#b0201a');E(g,.4+p,-.3,.3,.2,0,'rgba(255,255,255,.3)');RR(g,-.85+p,0,.25,.5,.05,'#f2f2f2','#aaa',.03);},{tilt:.2}),
 OBJ('Gold Medals',SP,['#ffd23a','#e8352e'],function(g,c,k){g.save();g.rotate(-Math.PI/2);P(g,[-.2,-.95,.2,-.95,.15,-.2,-.15,-.2],['#e8352e','#2a4ab0'][k%2]);C(g,0,.1,.75,'#a87a10');C(g,0,.1,.68,['#ffd23a','#c8ced8','#d98a54'][k%3]);C(g,0,.1,.5,null,'rgba(120,80,0,.5)',.04);STAR(g,0,.1,.38,.16,0,'rgba(120,80,0,.55)');if(Math.sin(c.t*3+k)>.8)star4(g,.3,-.2,.3);g.restore();},{every:2}),
 OBJ('Tennis Rackets',SP,['#2a9df4','#f2c230'],function(g,c,k){var s=Math.sin(c.t*4+k)*.2;g.rotate(s);E(g,.35,0,.62,.52,0,null,'#222',.1);E(g,.35,0,.62,.52,0,null,k%2?'#2a9df4':'#e8352e',.05);g.strokeStyle='rgba(255,255,255,.7)';g.lineWidth=.02;g.beginPath();for(var q=-4;q<=4;q++){g.moveTo(.35+q*.12,-.5);g.lineTo(.35+q*.12,.5);g.moveTo(-.2,q*.12);g.lineTo(.9,q*.12);}g.save();g.beginPath();g.ellipse(.35,0,.58,.48,0,0,TAU);g.clip();g.stroke();g.restore();RR(g,-.6,0,.8,.14,.05,'#444');RR(g,-.8,0,.4,.2,.06,'#222');},{tilt:.3})
];
/* ---- emoji faces ---- */
var EM='Emoji Faces';
function face(g,c,hd,col,fn){var gr=g.createRadialGradient(-.3,-.35,.1,0,0,1);gr.addColorStop(0,mix(col,'w',.5));gr.addColorStop(.6,col);gr.addColorStop(1,mix(col,'k',.35));C(g,0,0,.95,gr);C(g,0,0,.95,null,mix(col,'k',.5),.04);fn(g,c);}
function eyeP(g,x,y,r){E(g,x,y,r,r*1.2,0,'#fff');C(g,x+.04,y,r*.55,'#222');}
function emo(name,col,fn){return OBJ(name,EM,[col,'#222'],function(g,c,k,hd){g.save();g.rotate(-Math.PI/2);face(g,c,hd,col,fn);g.restore();},{every:2});}
function blinkY(c,k){return Math.sin(c.t*2.5+k*1.7)>.93?.08:1;}
var EMOJI=[
 emo('Big Grin','#ffd23a',function(g,c){var b=blinkY(c,0);E(g,-.3,-.25,.12,.12*b,0,'#222');E(g,.3,-.25,.12,.12*b,0,'#222');g.beginPath();g.arc(0,.05,.55+.03*Math.sin(c.t*5),.05,PI-.05);g.closePath();g.fillStyle='#4a1a10';g.fill();g.fillStyle='#fff';g.fillRect(-.45,.07,.9,.15);}),
 emo('Cool Shades','#ffd23a',function(g,c){RR(g,0,-.2,1.3,.3,.1,'#111');RR(g,-.3,-.2,.5,.34,.1,'#111');RR(g,.3,-.2,.5,.34,.1,'#111');var gl=((c.t*.9)%1)-.5;L(g,[-.3+gl*.4,-.32,-.15+gl*.4,-.12],'rgba(255,255,255,.75)',.05);L(g,[.25+gl*.4,-.32,.4+gl*.4,-.12],'rgba(255,255,255,.75)',.05);g.beginPath();g.arc(0,.25,.4,.3,PI-.3);g.lineWidth=.08;g.strokeStyle='#4a1a10';g.lineCap='round';g.stroke();}),
 emo('Heart Eyes','#ffd23a',function(g,c){var p=1+.15*Math.sin(c.t*6);for(var s=-1;s<=1;s+=2){g.save();g.translate(s*.35,-.2);g.scale(.3*p,.3*p);g.beginPath();heartP(g,1);g.fillStyle='#e8352e';g.fill();g.restore();}g.beginPath();g.arc(0,.1,.5,.2,PI-.2);g.closePath();g.fillStyle='#4a1a10';g.fill();}),
 emo('Tears of Joy','#ffd23a',function(g,c){L(g,[-.5,-.25,-.25,-.15],'#222',.09);L(g,[.5,-.25,.25,-.15],'#222',.09);for(var s=-1;s<=1;s+=2){var u=(c.t*1.5+(s>0?.5:0))%1;C(g,s*.62,-.1+u*.6,.1*(1-u*.4),'#7ad0ff');}g.beginPath();g.arc(0,.1,.5,.1,PI-.1);g.closePath();g.fillStyle='#4a1a10';g.fill();}),
 emo('Angry Red','#e8452e',function(g,c){var th=Math.sin(c.t*9)*.05;L(g,[-.55,-.45+th,-.15,-.25],'#222',.1);L(g,[.55,-.45+th,.15,-.25],'#222',.1);C(g,-.3,-.1,.1,'#ffd23a');C(g,.3,-.1,.1,'#ffd23a');g.beginPath();g.arc(0,.6,.4,PI+.3,TAU-.3);g.lineWidth=.1;g.strokeStyle='#222';g.lineCap='round';g.stroke();}),
 emo('Screamer','#ffd23a',function(g,c){eyeP(g,-.3,-.25,.2);eyeP(g,.3,-.25,.2);E(g,0,.4,.25,.3+.05*Math.sin(c.t*10),0,'#4a1a10');L(g,[-.6,-.6,-.2,-.5],'#222',.07);L(g,[.6,-.6,.2,-.5],'#222',.07);}),
 emo('Frozen Face','#9ad8ff',function(g,c){var sh=Math.sin(c.t*28)*.03;eyeP(g,-.3+sh,-.2,.15);eyeP(g,.3+sh,-.2,.15);L(g,[-.3+sh,.3,-.1+sh,.4,.1+sh,.3,.3+sh,.4],'#222',.07);for(var q=0;q<4;q++)P(g,[-.8+q*.5,-.9,-.7+q*.5,-.9,-.75+q*.5,-.5],'#e8f8ff');}),
 emo('Seasick','#9ad84a',function(g,c){L(g,[-.5,-.2,-.2,-.3],'#222',.07);L(g,[.5,-.2,.2,-.3],'#222',.07);C(g,-.3,-.15,.1,'#222');C(g,.3,-.15,.1,'#222');var w=Math.sin(c.t*8)*.05;L(g,[-.4,.4,-.2,.45+w,0,.35,.2,.45+w,.4,.4],'#222',.07);}),
 emo('Little Devil','#a04ae0',function(g,c){var w=Math.sin(c.t*5)*.05;P(g,[-.8,-.5,-.5+w,-1.1,-.3,-.7],'#a04ae0','#4a1a70',.04);P(g,[.8,-.5,.5-w,-1.1,.3,-.7],'#a04ae0','#4a1a70',.04);L(g,[-.5,-.35,-.15,-.2],'#222',.08);L(g,[.5,-.35,.15,-.2],'#222',.08);C(g,-.3,-.1,.1+.03*Math.sin(c.t*7),'#ffd23a');C(g,.3,-.1,.1+.03*Math.sin(c.t*7),'#ffd23a');g.beginPath();g.arc(0,.1,.5,.2,PI-.2);g.closePath();g.fillStyle='#222';g.fill();}),
 emo('Party Hat','#ffd23a',function(g,c){C(g,-.3,-.1,.1,'#222');C(g,.3,-.1,.1,'#222');g.beginPath();g.arc(0,.1,.5,.2,PI-.2);g.closePath();g.fillStyle='#4a1a10';g.fill();P(g,[-.35,-.75,.35,-.75,0,-1.5],'#ff4fa0','#fff',.04);C(g,0,-1.5,.12,'#ffd23a');for(var q=0;q<5;q++){var u=(c.t+q*.2)%1;C(g,-.9+q*.45,-.9+u*1.8,.06,['#e8352e','#2a9df4','#3aa84a','#f2c230','#9a4ac0'][q]);}}),
 emo('Sleepy Zzz','#ffd23a',function(g,c){L(g,[-.5,-.15,-.15,-.1],'#222',.08);L(g,[.5,-.15,.15,-.1],'#222',.08);E(g,0,.4,.14,.12+.04*Math.sin(c.t*2.5),0,'#4a1a10');var u=(c.t*.6)%1;g.save();g.translate(.8,-.5-u*.5);g.globalAlpha=1-u;L(g,[-.15,-.15,.15,-.15,-.15,.15,.15,.15],'#fff',.09);g.restore();}),
 emo('Deep Thinker','#ffd23a',function(g,c){var lk=Math.sin(c.t*2)*.05;eyeP(g,-.3+lk,-.2,.15);eyeP(g,.3+lk,-.2,.15);L(g,[-.45,-.5,-.15,-.55+lk],'#222',.06);L(g,[.15,-.6+lk,.45,-.5],'#222',.06);L(g,[-.2,.4,.3,.35],'#222',.07);C(g,.4,.55,.25,'#f0b830');L(g,[.2,.7,.5,.5],'#c88a10',.07);}),
 emo('Wink','#ffd23a',function(g,c){var b=blinkY(c,1);E(g,-.3,-.2,.12,.12*b,0,'#222');L(g,[.15,-.2,.45,-.2],'#222',.09);g.beginPath();g.arc(0,.1,.5,.2,PI-.2);g.lineWidth=.09;g.strokeStyle='#4a1a10';g.lineCap='round';g.stroke();if(Math.sin(c.t*4)>.2){g.fillStyle='#fff';star4(g,.55,-.45,.22);}}),
 emo('Star Struck','#ffd23a',function(g,c){for(var s=-1;s<=1;s+=2)STAR(g,s*.33,-.2,.28+.04*Math.sin(c.t*6),.12,c.t*.5*s,'#e8352e','#fff',.02);g.beginPath();g.arc(0,.1,.5,.2,PI-.2);g.closePath();g.fillStyle='#4a1a10';g.fill();}),
 emo('Money Mouth','#8ae05a',function(g,c){var p=1+.1*Math.sin(c.t*5);L(g,[-.45,-.4,-.15,-.3],'#222',.07);L(g,[.45,-.4,.15,-.3],'#222',.07);g.save();g.scale(.02*p,.02*p);g.fillStyle='#14612a';g.font='bold 50px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('$',-15,-12);g.fillText('$',15,-12);g.restore();g.beginPath();g.arc(0,.1,.55,.1,PI-.1);g.closePath();g.fillStyle='#4a1a10';g.fill();E(g,.1,.55,.2,.25+.04*Math.sin(c.t*6),0,'#ff8ab0');}),
 emo('Clown Nose','#ffe8d0',function(g,c){C(g,-.3,-.25,.14,'#2a4ab0');C(g,.3,-.25,.14,'#2a4ab0');var nr=.22+.03*Math.sin(c.t*7);C(g,0,.05,nr,'#e8352e');C(g,-.07,0,.07,'rgba(255,255,255,.65)');g.beginPath();g.arc(0,.2,.5,.3,PI-.3);g.lineWidth=.1;g.strokeStyle='#e8352e';g.lineCap='round';g.stroke();for(var q=-1;q<=1;q+=2){E(g,q*.85,-.4,.3,.35,q*.5,'#ff5a1a');}}),
 emo('Laser Eye Smiley','#ff7a2a',function(g,c){var b=.5+.5*Math.sin(c.t*12);C(g,-.32,-.2,.16,'#ff1a1a');C(g,.32,-.2,.16,'#ff1a1a');C(g,-.32,-.2,.08,'#fff');C(g,.32,-.2,.08,'#fff');g.strokeStyle='rgba(255,40,40,'+(.4+.6*b)+')';g.lineWidth=.12+.06*b;g.beginPath();g.moveTo(-.32,-.2);g.lineTo(-1.1,-1.1);g.moveTo(.32,-.2);g.lineTo(1.1,-1.1);g.stroke();g.beginPath();g.arc(0,.2,.42,.2,PI-.2);g.lineWidth=.09;g.strokeStyle='#4a1200';g.lineCap='round';g.stroke();}),
 emo('Rainbow Shades DJ','#ffd23a',function(g,c){RR(g,0,-.2,1.35,.32,.1,'#111');var cols=['#ff3b5c','#ff9f1c','#ffe14a','#3bff9a','#38bdf8'];for(var k=0;k<5;k++){var on=((Math.floor(c.t*7)+k)%5)<3;g.fillStyle=on?cols[k]:'rgba(255,255,255,.15)';g.fillRect(-.52+k*.22,-.3,.16,.2);}g.beginPath();g.arc(0,.22,.44,.2,PI-.2);g.closePath();g.fillStyle='#4a1a10';g.fill();}),
 emo('Hypno Spiral Face','#f2c8ff',function(g,c){for(var s=-1;s<=1;s+=2){g.save();g.translate(s*.36,-.2);g.rotate(c.t*6*s);C(g,0,0,.28,'#fff','#222',.04);var p=[];for(var k=0;k<18;k++){var a=k*.5,r=k*.014;p.push(Math.cos(a)*r,Math.sin(a)*r);}L(g,p,'#7a2ae8',.05);g.restore();}E(g,0,.35,.18,.24+.04*Math.sin(c.t*5),0,'#2a1040');}),
 emo('Cyber Glitch Smiley','#0ea5e9',function(g,c){var jit=Math.sin(c.t*23)>.88?.12:0;RR(g,jit,-.22,1.28,.34,.08,'#0f172a');var scan=-.55+((c.t*1.6)%1)*1.1;C(g,scan+jit,-.22,.09,'#ff2bd6');C(g,scan+jit,-.22,.05,'#fff');for(var k=-2;k<=2;k++){g.fillStyle=Math.sin(c.t*10+k)>0?'#22d3ee':'#ff2bd6';g.fillRect(k*.16-.05+jit,.25,.1,.14);}}),
 emo('Halo King Smiley','#ffe066',function(g,c){var bob=Math.sin(c.t*4)*.06;E(g,0,-1.08+bob,.55,.14,0,null,'#fff6a0',.1);E(g,0,-1.08+bob,.55,.14,0,null,'#ffd23a',.04);C(g,-.3,-.15,.12,'#222');C(g,.3,-.15,.12,'#222');C(g,-.52,.1,.13,'rgba(255,100,120,.5)');C(g,.52,.1,.13,'rgba(255,100,120,.5)');g.beginPath();g.arc(0,.15,.36,.2,PI-.2);g.lineWidth=.08;g.strokeStyle='#4a1a10';g.lineCap='round';g.stroke();}),
 emo('Laughing Tears','#ffd23a',function(g,c){g.save();g.rotate(Math.sin(c.t*7)*.18);L(g,[-.5,-.2,-.2,-.3,-.2,-.1],'#222',.08);L(g,[.5,-.2,.2,-.3,.2,-.1],'#222',.08);for(var s=-1;s<=1;s+=2){var u=(c.t*2+(s>0?.5:0))%1;C(g,s*(.55+u*.35),-.15+u*.2,.09*(1-u*.3),'#38bdf8');}g.beginPath();g.arc(0,.05,.55,.05,PI-.05);g.closePath();g.fillStyle='#4a1a10';g.fill();g.fillStyle='#fff';g.fillRect(-.42,.07,.84,.13);g.restore();}),
 emo('Fire Brow Demon','#dc2626',function(g,c){var fl=Math.sin(c.t*11)*.06;P(g,[-.75,-.5,-.55,-1.18,-.3,-.72],'#7f1d1d','#220',.04);P(g,[.75,-.5,.55,-1.18,.3,-.72],'#7f1d1d','#220',.04);L(g,[-.55,-.42+fl,-.15,-.2],'#ffd23a',.11);L(g,[.55,-.42-fl,.15,-.2],'#ffd23a',.11);C(g,-.3,-.08,.11,'#fff');C(g,.3,-.08,.11,'#fff');g.beginPath();g.arc(0,.16,.5,.2,PI-.2);g.closePath();g.fillStyle='#1a0505';g.fill();}),
 emo('Blushing Shy Smiley','#ffb4c8',function(g,c){var bl=.16+.03*Math.sin(c.t*5);C(g,-.52,.08,bl,'rgba(255,60,100,.55)');C(g,.52,.08,bl,'rgba(255,60,100,.55)');eyeP(g,-.28,-.18,.18);eyeP(g,.28,-.18,.18);g.beginPath();g.arc(-.1,.22,.12,0,PI);g.arc(.1,.22,.12,0,PI);g.lineWidth=.07;g.strokeStyle='#4a1020';g.lineCap='round';g.stroke();}),
 emo('Diamond Eyes','#7dd3fc',function(g,c){for(var s=-1;s<=1;s+=2){g.save();g.translate(s*.34,-.2);g.rotate(Math.sin(c.t*4)*0.2);P(g,[0,-.26,.24,0,0,.26,-.24,0],'#ffffff','#0284c7',.04);g.restore();}g.beginPath();g.arc(0,.15,.45,.2,PI-.2);g.closePath();g.fillStyle='#0c4a6e';g.fill();if(Math.sin(c.t*6)>.3){g.fillStyle='#fff';star4(g,.48,-.52,.22);}}),
 emo('Alien Invader Smiley','#4ade80',function(g,c){var sw=Math.sin(c.t*5)*.08;L(g,[-.2,-.88,-.4+sw,-1.28],'#22c55e',.07);C(g,-.4+sw,-1.28,.1,'#bef264');L(g,[.2,-.88,.4-sw,-1.28],'#22c55e',.07);C(g,.4-sw,-1.28,.1,'#bef264');E(g,-.34,-.15,.22,.32,-.3,'#052e16');E(g,.34,-.15,.22,.32,.3,'#052e16');C(g,-.3,-.2,.07,'#fff');C(g,.38,-.2,.07,'#fff');g.beginPath();g.arc(0,.3,.35,.2,PI-.2);g.lineWidth=.07;g.strokeStyle='#052e16';g.stroke();}),
 emo('Ninja Focus Smiley','#334155',function(g,c){var fl=Math.sin(c.t*8)*.12;RR(g,0,-.52,1.9,.26,.08,'#ef4444');L(g,[.85,-.52,1.25,-.62+fl],'#ef4444',.12);L(g,[.85,-.46,1.2,-.32-fl],'#ef4444',.1);E(g,0,-.05,.72,.28,0,'#fde68a');L(g,[-.5,-.15,-.15,-.05],'#111',.09);L(g,[.5,-.15,.15,-.05],'#111',.09);C(g,-.3,-.02,.08,'#111');C(g,.3,-.02,.08,'#111');}),
 emo('Shocked Volt Smiley','#fde047',function(g,c){for(var s=-1;s<=1;s+=2){if(Math.sin(c.t*14+s)>0)L(g,[s*.65,-.1,s*.95,-.25,s*.82,-.45,s*1.08,-.65],'#38bdf8',.08);}eyeP(g,-.3,-.2,.22);eyeP(g,.3,-.2,.22);L(g,[-.3,.32,-.1,.42,.1,.32,.3,.42],'#1e293b',.08);})
];
/* ---- weather ---- */
var WX='Weather';
function wx(name,cols,fn,o){return OBJ(name,WX,cols,fn,o);}
function cloudP(g,col,s){C(g,-.3*s,.1*s,.4*s,col);C(g,.1*s,-.1*s,.5*s,col);C(g,.5*s,.15*s,.35*s,col);RR(g,.1*s,.25*s,1.2*s,.3*s,.15*s,col);}
var WEATHER=[
 wx('Rain Clouds',['#8a93a8','#7ab8ff'],function(g,c,k){cloudP(g,'#8a93a8',.9);cloudP(g,'rgba(255,255,255,.15)',.7);for(var q=0;q<4;q++){var u=(c.t*1.6+q*.25+k*.1)%1;g.globalAlpha=1-u;L(g,[-.4+q*.3,.4+u*.5,-.45+q*.3,.55+u*.5],'#7ab8ff',.06);g.globalAlpha=1;}}),
 wx('Hailstones',['#d8eefb','#8ab8e0'],function(g,c,k){for(var q=0;q<4;q++){var u=(c.t*1.2+q*.25+k*.17)%1;C(g,-.55+q*.37,-.8+u*1.7,.2,'rgba(220,240,255,.95)','#8ab8e0',.04);C(g,-.6+q*.37,-.85+u*1.7,.07,'#fff');}C(g,0,.8,.0,'#fff');}),
 wx('Wind Gusts',['#bfe8f0','#fff'],function(g,c,k){for(var q=0;q<3;q++){var y=-.5+q*.5,ph=c.t*3-q;g.beginPath();g.moveTo(-.9,y);g.bezierCurveTo(-.3,y-.3+Math.sin(ph)*.1,.3,y+.3,.7,y);g.arc(.7,y-.15,.15,PI/2,-PI,true);g.lineWidth=.08;g.strokeStyle=q%2?'#fff':'#bfe8f0';g.lineCap='round';g.stroke();}}),
 wx('Snowmen',['#f8f8ff','#ff8a1a'],function(g,c,k){g.save();g.rotate(Math.sin(c.t*3.2+k)*.12);C(g,-.3,0,.55,'#f4f8ff','#b8c8e0',.04);C(g,.35,0,.4,'#f4f8ff','#b8c8e0',.04);C(g,.35,-.12,.05,'#222');C(g,.35,.12,.05,'#222');P(g,[.55,-.04,.95,0,.55,.04],'#ff8a1a');C(g,-.3,-.1,.07,'#222');C(g,-.3,.15,.07,'#222');g.restore();}),
 wx('Sunshine',['#ffd23a','#ff8a1a'],function(g,c,k){g.save();g.rotate(c.t*.8*(k%2?1:-1));for(var q=0;q<12;q++){g.rotate(TAU/12);P(g,[.65,-.1,.97,0,.65,.1],'#ff9a1a');}g.restore();C(g,0,0,.62,'#ffd23a','#e8a010',.05);C(g,-.2,-.2,.15,'rgba(255,255,255,.4)');}),
 wx('Moon and Stars',['#f4e8a8','#1a2050'],function(g,c,k){C(g,0,0,.95,'#141a48');g.save();g.translate(-.1,0);g.beginPath();g.arc(0,0,.62,.9,TAU-.9);g.arc(.35,0,.5,-1.1,1.1,true);g.closePath();g.fillStyle='#f4e8a8';g.fill();g.restore();for(var q=0;q<4;q++)if(Math.sin(c.t*3+q*2+k)>-.3)star4(g,.2+hsh(q+k)*.5,-.6+q*.3,.1+.06*hsh(q));}),
 wx('Umbrellas',['#e8352e','#2a9df4'],function(g,c,k){var cols=['#e8352e','#f2c230','#2a9df4','#3aa84a'];C(g,0,0,.95,'#444');for(var q=0;q<8;q++){g.save();g.rotate(q*TAU/8+c.t*.3);g.beginPath();g.moveTo(0,0);g.arc(0,0,.92,0,TAU/8);g.fillStyle=q%2?cols[k%4]:'#fff';g.fill();g.restore();}C(g,0,0,.08,'#222');}),
 wx('Puddle Ripples',['#7ab8ff','#fff'],function(g,c,k){C(g,0,0,.95,'#2a5aa0');for(var q=0;q<3;q++){var u=(c.t*.6+q*.33+k*.2)%1;g.globalAlpha=1-u;C(g,0,0,.1+u*.85,null,'#d8ecff',.06);g.globalAlpha=1;}}),
 wx('Frost Fern',['#e8f8ff','#7ab8ff'],function(g,c,k){C(g,0,0,.95,'#2a4a7a');g.save();g.rotate(c.t*.2*(k%2?1:-1));g.strokeStyle='rgba(235,248,255,.9)';g.lineWidth=.05;g.lineCap='round';for(var q=0;q<3;q++){g.save();g.rotate(q*TAU/3+k);g.beginPath();g.moveTo(0,0);g.lineTo(.85,0);for(var r=1;r<6;r++){var x=r*.14,l=(.4-r*.05);g.moveTo(x,0);g.lineTo(x+.18,l);g.moveTo(x,0);g.lineTo(x+.18,-l);}g.stroke();g.restore();}g.restore();if(Math.sin(c.t*4+k*3)>.5){g.fillStyle='#fff';star4(g,.4,-.4,.22);}})
];
NEWS=NEWS.concat(INSTR,SPORTS,EMOJI,WEATHER);

/* ================= NEW 400: replacements for names that already existed ================= */
NEWS=NEWS.concat([
 tubeOf('Brass Saxophone',IN,['#e8b82a','#8a5a00'],function(g,c){var W=.45;var gr=g.createLinearGradient(0,-W,0,W);gr.addColorStop(0,'#fff3a0');gr.addColorStop(.5,'#e8b82a');gr.addColorStop(1,'#7a4a00');g.fillStyle=gr;g.fillRect(-.64,-W,.66,W*2);perOv(g,c,.5,0,function(g,x,j){var p=Math.max(0,Math.sin(c.t*6+j*1.7));C(g,x,0,.14,'#f4e4a0','#7a4a00',.03);C(g,x,0,.05+.04*p,'#2a1a00');});},
  function(g,c){g.beginPath();g.moveTo(-.5,-.4);g.quadraticCurveTo(1.2,-.4,1.2,.5);g.quadraticCurveTo(1.2,1.3,.4,1.3);g.lineWidth=.55;g.strokeStyle='#e8b82a';g.lineCap='round';g.stroke();g.lineWidth=.12;g.strokeStyle='#fff3a0';g.stroke();E(g,.3,1.3,.3,.45,0,'#e8b82a','#7a4a00',.04);E(g,.3,1.3,.15,.28,0,'#2a1a00');L(g,[-.6,-.6,-.9,-.7],'#222',.12);}),
 tubeOf('Banjo Heads',IN,['#f4ecd8','#8a5a2b'],function(g,c){if(c.i%2)return;C(g,0,0,.95,'#c0c6d0');C(g,0,0,.82,'#f4ecd8');for(var q=0;q<12;q++){var a=q*TAU/12;C(g,Math.cos(a)*.88,Math.sin(a)*.88,.05,'#6a7280');}L(g,[-.2,-.5,-.2,.5],'#8a5a2b',.08);for(var s=-2;s<=2;s++)L(g,[-.9,s*.1,.9,s*.1],'rgba(70,50,30,.7)',.02);var v=Math.sin(c.t*20+c.i)*.02;C(g,.3,v,.06,'#8a5a2b');},
  function(g,c){C(g,0,0,1.0,'#c0c6d0');C(g,0,0,.86,'#f4ecd8');RR(g,1.3,0,1.2,.25,.05,'#8a5a2b');for(var s=-2;s<=2;s++)L(g,[-.7,s*.1,2.0,s*.04],'rgba(70,50,30,.8)',.025);for(var k=0;k<4;k++)C(g,2.0,(k-1.5)*.1,.05,'#c0c6d0');}),
 OBJ('Rugby Balls',SP,['#2a6a3a','#f4f4f4'],function(g,c,k){var sw=Math.sin(c.t*2+k)*.3;g.rotate(sw+(k%2?.4:-.4));E(g,0,0,1.0,.58,0,['#2a4a9a','#2a7a3a'][k%2],'#111',.04);L(g,[-.2,0,.2,0],'#f4f4f4',.05);for(var q=-1;q<=1;q++)L(g,[q*.1,-.1,q*.1,.1],'#f4f4f4',.04);g.fillStyle='rgba(255,255,255,.7)';g.fillRect(-.6,-.55,.12,1.1);g.fillRect(.48,-.55,.12,1.1);E(g,-.2,-.25,.5,.12,-.3,'rgba(255,255,255,.2)');}),
 OBJ('Archery Targets',SP,['#e8352e','#f2c230'],function(g,c,k){var cols=['#f4f4f4','#222','#2a9df4','#e8352e','#f2c230'];for(var q=0;q<5;q++)C(g,0,0,.95-q*.18,cols[q],'rgba(0,0,0,.3)',.015);var a=(k%2?1:-1);L(g,[.1,-.05,1.0*a,-.6],'#8a5a2b',.05);P(g,[.1,-.05,.0,-.1,.0,.0],'#e8352e');}),
 OBJ('Curling Stones',SP,['#8a8f99','#e8352e'],function(g,c,k){C(g,0,0,.95,'#5a5f68');C(g,0,0,.8,'#9aa0ab');C(g,0,0,.8,null,'#c0c6d0',.04);var col=k%2?'#e8352e':'#f2c230';RR(g,0,0,.9,.18,.08,col);C(g,0,0,.2,col);E(g,-.3,-.3,.35,.15,-.5,'rgba(255,255,255,.25)');}),
 wx('Sunset Horizon',['#ff6a3a','#7a2a8a'],function(g,c,k){var gr=g.createLinearGradient(0,-.95,0,.95);gr.addColorStop(0,'#3a1a6a');gr.addColorStop(.45,'#e8483a');gr.addColorStop(.7,'#ffb02a');gr.addColorStop(.7,'#14304a');gr.addColorStop(1,'#0a1a30');g.fillStyle=gr;g.beginPath();g.arc(0,0,.95,0,TAU);g.fill();g.save();g.beginPath();g.arc(0,0,.93,0,TAU);g.clip();C(g,0,.12+.05*Math.sin(c.t+k),.35,'#fff0a0');g.fillStyle='#14304a';g.fillRect(-1,.2,2,1);g.fillStyle='rgba(255,200,120,.55)';for(var q=0;q<4;q++)g.fillRect(-.3+Math.sin(c.t*2+q)*.1,.3+q*.14,.6-q*.1,.05);g.restore();}),
 wx('Thermometers',['#e8352e','#e8f4ff'],function(g,c,k){var h=.5+.4*Math.sin(c.t*1.5+k*1.3);RR(g,0,0,1.8,.4,.2,'#e8f4ff','#8aa0b8',.04);RR(g,-.6+(h*1.2)/2-.05,0,.2+h*1.2,.2,.1,'#e8352e');C(g,-.78,0,.3,'#e8352e','#8aa0b8',.04);g.strokeStyle='#445';g.lineWidth=.03;g.beginPath();for(var q=0;q<8;q++){g.moveTo(-.4+q*.18,-.2);g.lineTo(-.4+q*.18,q%2?-.14:-.09);}g.stroke();},{tilt:.25}),
 wx('Compass Roses',['#c9a24a','#e8352e'],function(g,c,k){C(g,0,0,.95,'#c9a24a','#7a5a10',.05);C(g,0,0,.8,'#f4ecd8');for(var q=0;q<4;q++){g.save();g.rotate(q*PI/2);P(g,[0,-.78,.12,0,-.12,0],q===0?'#e8352e':'#222');g.restore();}for(var q=0;q<4;q++){g.save();g.rotate(q*PI/2+PI/4);P(g,[0,-.5,.08,0,-.08,0],'#7a5a10');g.restore();}g.save();g.rotate(Math.sin(c.t*1.5+k)*.5);P(g,[0,-.6,.1,0,-.1,0],'#e8352e');P(g,[0,.6,.1,0,-.1,0],'#222');g.restore();C(g,0,0,.07,'#7a5a10');})
]);

function mkDragon(name,o){
  return {name:name,prem:1,anim:1,cat:'Dragons',c:[o.body,o.wing,o.crest],fx:o.fx,eyes:{x:.34,y:.48,r:.3,st:'glow',col:o.eye},
    seg:function(g,c){
      var t=c.t||0,i=c.i||0,pulse=.5+.5*Math.sin(t*4.5-i*.55);
      // Articulated flapping webbed wings every 5th segment (starting at i=2)
      if(i%5===2){
        var flap=Math.sin(t*5.6-i*.42),wb=1.08+.24*flap;
        for(var sd=-1;sd<=1;sd+=2){
          g.save();g.translate(-.18,sd*.72);g.rotate(sd*(.22+.38*flap));
          // Wing membrane
          g.beginPath();g.moveTo(.42,0);g.quadraticCurveTo(.68,sd*1.15*wb,.18,sd*1.85*wb);
          g.quadraticCurveTo(-.18,sd*1.38*wb,-.42,sd*1.65*wb);g.quadraticCurveTo(-.55,sd*1.05*wb,-.88,sd*1.2*wb);
          g.quadraticCurveTo(-.72,sd*.5,-.52,0);g.closePath();
          g.fillStyle=o.wing;g.globalAlpha=.84;g.fill();
          g.globalAlpha=1;g.lineWidth=.06;g.strokeStyle=o.dk;g.stroke();
          // Bony wing spars & leading claw
          L(g,[.42,0,.18,sd*1.85*wb],o.bone||o.crest,.08);
          L(g,[.22,sd*.4,-.42,sd*1.65*wb],o.bone||o.crest,.055);
          L(g,[.04,sd*.25,-.88,sd*1.2*wb],o.bone||o.crest,.05);
          P(g,[.14,sd*1.8*wb,.32,sd*2.02*wb,.06,sd*1.92*wb],o.horn||'#fef3c7');
          g.restore();
        }
      }
      // Tail taper hint for end segments, main armored scale body
      g.save();
      E(g,0,0,.95,.98,0,o.dk);
      E(g,0,0,.86,.88,0,o.body);
      // Overlapping scale crescent
      g.beginPath();g.arc(.12,0,.78,-1.25,1.25);g.lineWidth=.1;g.strokeStyle=o.belly;g.stroke();
      // Traveling elemental shimmer or pattern
      if(o.style==='bolt'){
        L(g,[-.45,-.35,-.05,0,.35,.32],'rgba(255,255,255,'+(.35+.55*pulse)+')',.07);
      }else if(o.style==='cracks'){
        g.strokeStyle='rgba(255,140,30,'+(.45+.5*pulse)+')';g.lineWidth=.07;g.beginPath();
        g.moveTo(-.4,-.3);g.lineTo(.05,-.05);g.lineTo(.45,-.35);g.moveTo(-.2,.4);g.lineTo(.1,.05);g.lineTo(.4,.42);g.stroke();
      }else if(o.style==='cyber'){
        RR(g,0,0,.44,1.1,.06,o.dk);RR(g,0,0,.22,.92,.04,o.wing);
        C(g,0,0,.12,pulse>.5?o.eye:o.crest);
      }else if(o.style==='stars'){
        for(var k=0;k<3;k++){var sx=(hsh(i*5+k)-.5)*1.1,sy=(hsh(i*9+k)-.5)*1.1;C(g,sx,sy,.055+.03*pulse,'#fff');}
      }else if(o.style==='spots'){
        C(g,-.25,.42,.15,o.wing);C(g,.2,-.42,.13,o.crest);
      }else{
        E(g,.18,0,.36,.52,0,'rgba(255,255,255,'+(.12+.18*pulse)+')');
      }
      // Undulating dorsal ridge fin
      var sw=Math.sin(t*6-i*.6)*.14;
      P(g,[-.58,sw,-.05,sw*.4+.26,.55,sw,0,sw-.26],o.crest,o.dk,.04);
      C(g,0,sw*.4,.13,'rgba(255,255,255,'+(.25+.45*pulse)+')');
      g.restore();
    },
    head:function(g,c){
      var t=c.t||0,pulse=.5+.5*Math.sin(t*6),br=.6+.4*Math.sin(t*8);
      // Swept-back curved horns
      for(var sd=-1;sd<=1;sd+=2){
        g.save();
        g.beginPath();g.moveTo(-.15,sd*.55);g.quadraticCurveTo(-1.0,sd*1.25,-1.65,sd*.95);
        g.quadraticCurveTo(-1.05,sd*.88,-.5,sd*.4);g.closePath();
        g.fillStyle=o.horn||'#fef3c7';g.fill();g.lineWidth=.05;g.strokeStyle=o.dk;g.stroke();
        // Cheek frill / eastern whiskers
        if(o.whisker){
          g.beginPath();g.moveTo(.7,sd*.48);g.quadraticCurveTo(1.2,sd*1.15,.55,sd*1.45);
          g.lineWidth=.08;g.strokeStyle=o.crest;g.lineCap='round';g.stroke();
        }else{
          P(g,[-.2,sd*.8,-.8,sd*1.12,-.55,sd*.62],o.wing,o.dk,.04);
        }
        g.restore();
      }
      // Animated elemental breath plume ahead of snout
      g.save();g.globalAlpha=.45+.4*br;
      for(var q=0;q<3;q++){
        var bx=1.18+q*.32+.1*Math.sin(t*14+q),by=Math.sin(t*12+q*2.1)*.16*(q+1)*.45;
        C(g,bx,by,.22-q*.045,q===0?'#fff':o.breath||o.wing);
      }
      g.restore();
      // Sculpted horned dragon snout
      g.beginPath();g.moveTo(1.32,-.28);g.quadraticCurveTo(1.48,0,1.32,.28);
      g.lineTo(.45,.92);g.quadraticCurveTo(-.55,1.08,-1.05,.55);g.quadraticCurveTo(-1.18,0,-1.05,-.55);
      g.quadraticCurveTo(-.55,-1.08,.45,-.92);g.closePath();
      g.fillStyle=o.dk;g.fill();
      g.save();g.scale(.9,.9);g.fillStyle=o.body;g.fill();g.restore();
      // Snout bridge crest & flaring nostrils
      P(g,[-.75,0,.1,-.24,1.15,0,.1,.24],o.crest);
      C(g,1.08,-.17,.07,o.breath||o.eye);C(g,1.08,.17,.07,o.breath||o.eye);
      E(g,.1,-.32,.42,.18,-.2,'rgba(255,255,255,'+(.18+.15*pulse)+')');
    }
  };
}
var DRAGONS=[
  mkDragon('Crimson Fire Dragon',{body:'#dc2626',dk:'#7f1d1d',belly:'#fca5a5',wing:'#f97316',crest:'#fde047',horn:'#fef3c7',eye:'#fde047',breath:'#fb923c',fx:['ember']}),
  mkDragon('Storm Lightning Dragon',{body:'#1d4ed8',dk:'#1e3a8a',belly:'#93c5fd',wing:'#38bdf8',crest:'#fde047',horn:'#e0f2fe',eye:'#fef08a',breath:'#38bdf8',style:'bolt',fx:['electric']}),
  mkDragon('Frost Wyvern',{body:'#3b82f6',dk:'#1e40af',belly:'#e0f2fe',wing:'#bae6fd',crest:'#f0f9ff',horn:'#e0f2fe',eye:'#a5f3fc',breath:'#e0f2fe',fx:['snow']}),
  mkDragon('Jade Imperial Dragon',{body:'#059669',dk:'#064e3b',belly:'#a7f3d0',wing:'#34d399',crest:'#fbbf24',horn:'#fef08a',eye:'#fde047',breath:'#6ee7b7',whisker:1,fx:['sparkle']}),
  mkDragon('Shadow Void Dragon',{body:'#312e81',dk:'#0f0728',belly:'#a78bfa',wing:'#7c3aed',crest:'#e879f9',horn:'#ddd6fe',eye:'#f472b6',breath:'#c084fc',style:'stars',fx:['stars']}),
  mkDragon('Solar Flare Dragon',{body:'#ea580c',dk:'#7c2d12',belly:'#fde68a',wing:'#facc15',crest:'#fffbeb',horn:'#fef9c3',eye:'#ffffff',breath:'#fde047',fx:['ember']}),
  mkDragon('Cyber Mecha Dragon',{body:'#334155',dk:'#0f172a',belly:'#94a3b8',wing:'#06b6d4',crest:'#22d3ee',horn:'#cbd5e1',eye:'#22d3ee',breath:'#67e8f9',style:'cyber',fx:['electric']}),
  mkDragon('Sakura Wind Dragon',{body:'#db2777',dk:'#831843',belly:'#fbcfe8',wing:'#f9a8d4',crest:'#fdf2f8',horn:'#fce7f3',eye:'#fef08a',breath:'#fbcfe8',whisker:1,fx:['sparkle']}),
  mkDragon('Venom Hydra',{body:'#15803d',dk:'#14532d',belly:'#bef264',wing:'#84cc16',crest:'#d9f99d',horn:'#ecfccb',eye:'#bef264',breath:'#a3e635',style:'spots',fx:['bubble']}),
  mkDragon('Celestial Star Dragon',{body:'#1e1b4b',dk:'#090821',belly:'#c7d2fe',wing:'#6366f1',crest:'#fef08a',horn:'#e0e7ff',eye:'#fef08a',breath:'#a5b4fc',style:'stars',fx:['stars']}),
  mkDragon('Magma Obsidian Dragon',{body:'#292524',dk:'#0c0a09',belly:'#78716c',wing:'#dc2626',crest:'#fb923c',horn:'#44403c',eye:'#fb923c',breath:'#f97316',style:'cracks',fx:['ember']}),
  mkDragon('Aurora Sky Dragon',{body:'#0f766e',dk:'#134e4a',belly:'#99f6e4',wing:'#c084fc',crest:'#2dd4bf',horn:'#ccfbf1',eye:'#5eead4',breath:'#2dd4bf',whisker:1,fx:['sparkle']})
];
NEWS=NEWS.concat(DRAGONS);

PREM_DEFS=PREM_DEFS.concat(NEWS);
/*NEW400-END*/
var SKIN_DEFS=[
 ['Grape',2,'#9a5cf0','#7b3fd0'],['Ocean',2,'#2b7fff','#18b4ff'],['Ice',2,'#d8f3ff','#9fd8ff'],['Lime',2,'#8be32a','#63c71a'],
 ['Lemon',2,'#ffe94a','#f7d21a'],['Tangerine',2,'#ff9a2e','#ff7a12'],['Salmon',2,'#ff8a80','#ff6e66'],['Cherry',2,'#ff2d55','#c71a3d'],
 ['Orchid',2,'#e86bff','#c64ae0'],['Rainbow',2,'#ff4d4d','#ff9f40','#ffe14a','#4dff6a','#4db8ff','#9b5cff'],['Periwinkle',2,'#8c9cff','#6b7df0'],
 ['Coral Reef',3,'#ff6f61','#ffb199','#19c6b7'],['Zebra',3,'#f4f4f4','#262626'],['Bumblebee',3,'#ffd400','#1b1b1b'],['Watermelon',3,'#ff4d6d','#ff4d6d','#2fcf6f'],
 ['Candy',3,'#ff5fa8','#ffffff'],['Toxic',4,'#b6ff2a','#2a2a2a'],['Sunset',3,'#ff5e3a','#ff9a3a','#ffd23a','#ff4f7a'],['Galaxy',3,'#5b3df0','#2a1a7a','#c04bff','#1b1050'],
 ['Mint Choc',3,'#8ff0c8','#5a3a28'],['Ghostly',2,'#f0f4ff','#c8d0ea'],['Charcoal',2,'#4a4f5a','#2f333b'],['Peacock',3,'#12b5a6','#1f5fd6','#4ad66d'],['Lava',3,'#ff3b1a','#ffb000','#3a0f08'],
 {name:'Panda',st:3,c:['#f8f8f8','#f8f8f8','#f8f8f8','#232323'],face:'panda'},
 {name:'Tiger',st:2,c:['#ff9a1f','#ff9a1f','#1a1208'],face:'tiger'},
 {name:'Fox',st:3,c:['#f08a24','#f08a24','#f08a24','#fff3e6'],face:'fox'},
 {name:'Frog',st:2,c:['#4fcf4a','#3fb83a','#8ee68a'],face:'frog'},
 {name:'Cat',st:2,c:['#9aa3b0','#9aa3b0','#6f7886'],face:'cat'},
 {name:'Beagle',st:3,c:['#b9783c','#a5662f','#f0d6b0'],face:'dog'},
 {name:'Cow',st:3,c:['#f7f7f7','#f7f7f7','#161616','#f7f7f7','#f7f7f7','#f7f7f7'],face:'cow'},
 {name:'Piggy',st:2,c:['#ff9ab5','#ff8aa8'],face:'pig'},
 {name:'Lion',st:3,c:['#e8a23a','#d28f2c','#9a5520'],face:'lion'},
 {name:'Teddy Bear',st:2,c:['#8b5a2b','#7a4d22'],face:'bear'},
 {name:'Bunny',st:2,c:['#f4f4f4','#ffd9e4'],face:'bunny'},
 {name:'Dragon',st:2,c:['#d62828','#b01c1c','#d62828','#ff8a3a'],face:'dragon'},
 {name:'Unicorn',st:2,c:['#ffffff','#ffd1f0','#d1ecff','#fff5c2'],face:'unicorn'},
 {name:'Robot',st:2,c:['#cfd5df','#8d97a8','#cfd5df','#4aa8ff'],face:'robot'},
 {name:'Alien',st:2,c:['#7be36a','#5cc24f'],face:'alien'},
 {name:'Ghost',st:2,c:['#f3f6ff','#dfe6ff'],face:'ghost'},
 {name:'Pumpkin',st:2,c:['#ff8a1f','#e06a0a'],face:'pumpkin'},
 {name:'Skull',st:2,c:['#efe6d2','#cfc3a6'],face:'skull'},
 {name:'Shark',st:3,c:['#6b8ca3','#5b7a91','#6b8ca3','#e8f0f4'],face:'shark'},
 {name:'Monkey',st:2,c:['#8a5a36','#74482a'],face:'monkey'},
 {name:'Rainbow Flow',anim:{k:'flow',stops:['#ff3b3b','#ff9f1c','#ffe14a','#4dff6a','#3bb8ff','#9b5cff'],sp:.4,d:1}},
 {name:'Neon Pulse',anim:{k:'pulse',stops:['#00f0ff','#ff2bd6'],sp:3,d:.8}},
 {name:'Inferno',anim:{k:'flow',stops:['#7a0a00','#ff3b00','#ffb000','#ff3b00'],sp:.5,d:1.2},fx:['ember'],face:'flame'},
 {name:'Frostbite',anim:{k:'pulse',stops:['#8fd0ff','#ffffff','#6ab8ff'],sp:1.2,d:.5},fx:['snow'],face:'icy'},
 {name:'Thunder',anim:{k:'chase',stops:['#2a2a4a','#ffe83a','#ffffff'],sp:4,d:1},fx:['electric'],face:'bolt'},
 {name:'Galaxy Swirl',anim:{k:'flow',stops:['#2b0f6a','#7a3cff','#ff4fd8','#3a8cff'],sp:.25,d:1},fx:['stars']},
 {name:'Aurora',anim:{k:'flow',stops:['#16d98a','#2fe6c9','#6a5cff','#d04cff'],sp:.2,d:.6},fx:['sparkle']},
 {name:'Gold Rush',anim:{k:'chase',stops:['#a87a12','#ffd34a','#fff6c0'],sp:2.2,d:1},fx:['sparkle'],face:'crown'},
 {name:'Toxic Bubble',anim:{k:'flow',stops:['#5cff2a','#c8ff2a','#2aa84a'],sp:.6,d:1},fx:['bubble']},
 {name:'Ocean Wave',anim:{k:'pulse',stops:['#0b4fa8','#27b5ff','#c8f1ff'],sp:2,d:.6},fx:['bubble']},
 {name:'Lava Flow',anim:{k:'flow',stops:['#2a0a05','#ff4a0a','#ffb02a','#ff4a0a'],sp:.3,d:1},fx:['ember']},
 {name:'Disco Fever',anim:{k:'flow',stops:['#ff3b8a','#ffe14a','#3bff9a','#3ba8ff','#b03bff'],sp:1.6,d:2},fx:['sparkle']},
 {name:'Cyber Glitch',anim:{k:'glitch',stops:['#00f0ff','#ff2bd6','#1a1a2a'],sp:.8,d:1}},
 {name:'Hologram',anim:{k:'chase',stops:['#0a4a5a','#37e8ff','#d8ffff'],sp:1.4,d:1.2}},
 {name:'Plasma Ball',anim:{k:'pulse',stops:['#6a1bff','#ff3cf0','#ffffff'],sp:3.5,d:1.2},fx:['electric']},
 {name:'Candy Swirl',anim:{k:'flow',stops:['#ff4fa0','#ffffff','#ff4fa0','#ffffff'],sp:1.2,d:2}},
 {name:'Heartbeat',anim:{k:'chase',stops:['#7a0a22','#ff2d55','#ff9ab0'],sp:3,d:.8},fx:['heart']},
 {name:'Snowfall',anim:{k:'pulse',stops:['#dff3ff','#ffffff','#a8d4ff'],sp:.8,d:.7},fx:['snow']},
 {name:'Starry Night',anim:{k:'flow',stops:['#0a1244','#1b2f8a','#0a1244'],sp:.15,d:1},fx:['stars']},
 {name:'Sunrise',anim:{k:'flow',stops:['#ff5e3a','#ff9a3a','#ffd23a','#ff7a7a'],sp:.2,d:1}},
 {name:'Emerald Dragon',anim:{k:'flow',stops:['#0e7a3a','#2fe07a','#b8ffd0','#2fe07a'],sp:.5,d:1},fx:['sparkle'],face:'dragon'},
 {name:'Phoenix',anim:{k:'flow',stops:['#b0140a','#ff6a00','#ffd23a','#ff6a00'],sp:.7,d:1.2},fx:['ember'],face:'flame'},
 {name:'Angel',anim:{k:'pulse',stops:['#fff8dc','#ffffff','#ffe27a'],sp:1.5,d:.6},fx:['sparkle'],face:'halo'},
 {name:'Devil',anim:{k:'pulse',stops:['#3a0010','#d80f2a','#ff5a3a'],sp:2,d:.7},fx:['ember'],face:'horns',eyeCol:'#ffe83a'},
 {name:'Matrix',anim:{k:'chase',stops:['#031a0a','#16c24a','#b8ffc8'],sp:3,d:.7},eyeCol:'#7dffa0'},
 {name:'Prism',anim:{k:'flow',stops:['#ffd6ff','#d6fff0','#fff3c0','#d6e4ff'],sp:1,d:1.5},fx:['sparkle']},
 {name:'Biolume',anim:{k:'pulse',stops:['#031c28','#12e0c0','#9affee'],sp:1.6,d:2.5},fx:['stars'],eyeCol:'#9affee'},
 {name:'Chameleon',anim:{k:'flow',stops:['#4fcf4a','#2fb8d8','#a05cff','#ff9f3a'],sp:.08,d:.15},face:'frog'},
 {name:'Magma Core',anim:{k:'pulse',stops:['#1a0805','#c42a0a','#ffb02a'],sp:1.2,d:.5},fx:['ember']},
 {name:'Cotton Candy',anim:{k:'flow',stops:['#ff9ad8','#a8e8ff','#ffd6f0','#c8b8ff'],sp:.5,d:1},fx:['sparkle']},
 {name:'Plasma Phoenix',anim:{k:'flow',stops:['#7f1d1d','#ef4444','#fb923c','#fde047','#fb923c'],sp:.9,d:1.3},fx:['ember'],face:'flame',eyeCol:'#fff0a0'},
 {name:'Nebula Vortex',anim:{k:'flow',stops:['#0f0728','#4c1d95','#a855f7','#ec4899','#38bdf8'],sp:.45,d:1.1},fx:['stars'],eyeCol:'#a5f3fc'},
 {name:'Cyber Circuitry',anim:{k:'chase',stops:['#042f2e','#06b6d4','#67e8f9','#ecfeff'],sp:2.8,d:1.0},fx:['electric'],face:'robot',eyeCol:'#22d3ee'},
 {name:'Prism Crystal',anim:{k:'flow',stops:['#f472b6','#fbbf24','#34d399','#60a5fa','#c084fc'],sp:1.2,d:1.6},fx:['sparkle'],eyeCol:'#ffffff'},
 {name:'Bio-Neon Jelly',anim:{k:'pulse',stops:['#042f40','#0ea5e9','#2dd4bf','#a5f3fc'],sp:2.2,d:1.4},fx:['bubble'],eyeCol:'#5eead4'},
 {name:'Golden Comet',anim:{k:'chase',stops:['#451a03','#d97706','#fbbf24','#fef9c3'],sp:2.5,d:1.1},fx:['stars'],face:'crown',eyeCol:'#fef08a'}
];
function hexOf(r,g,b){return '#'+[r,g,b].map(function(v){return ('0'+Math.round(v).toString(16)).slice(-2);}).join('');}
function rampOf(stops,N,cyc){
  var out=[];
  for(var i=0;i<N;i++){
    var f=cyc?i/N*stops.length:i/(N-1)*(stops.length-1),k=Math.floor(f),fr=f-k;
    var a=rgbOf(stops[k%stops.length]),b=rgbOf(stops[cyc?(k+1)%stops.length:Math.min(k+1,stops.length-1)]);
    out.push(hexOf(a[0]+(b[0]-a[0])*fr,a[1]+(b[1]-a[1])*fr,a[2]+(b[2]-a[2])*fr));
  }
  return out;
}
var REMOVED={};('Grape|Ocean|Ice|Lime|Rainbow|Coral Reef|Zebra|Candy|Toxic|Sunset|Galaxy|Peacock|Lava|Cherry|Orchid|Periwinkle|Charcoal|Lemon|Tangerine|Salmon|Watermelon|Bumblebee|Mint Choc|Ghostly|Snowfall|Prism|Sunrise|Lava Flow|Plasma Ball|Magma Core|Cotton Candy|Bubblegum Pal|Minty|Ghost Wisps|Jacks|Tennis Balls|Wind Swirls|Unicorn Dust|Bubble Strand|Balloons|Hologram Hex|Luna Moth|Pegasus|Flamingo|Sea Dragon|Rune Stones|Sunbeams|Cactus|Watermelon Slice|Pearl Strand|Gold Bars|Silver Chain|Dice Roll|Burger Stack|Donut Chain|Sushi Roll|Pancake Stack|Corn Cob|Sausage Links|Macarons|Candy Cane|Cookie Chain|Film Strip|Toy Blocks|Dino Plates|Bamboo|Wood Log|Fish Bones|Ladybugs|Honeycomb|Planets|Sapphire Facets|Emerald Cut|Topaz Kites|Jade Rings|Aqua Lenses|Onyx Shields|Peridot Leaves|Coral Crosses|Amber Capsules|Jelly Beans|Gummy Drops|Marshmallows|Candy Corn|Mint Drops|Chocolate Bars|Taffy Twists|Rock Candy|Ice Pops|Caramel Cubes|Mint Wheels|Licorice Knots|Moon Phases|Rocket Fins|Scallop Shells|Starfish|Sea Urchins|Coral Branches|Angelfish|Anchor Chain|Barnacles|Turtle Shells|Dragon Scales|Frost Runes|Golden Scarabs|Thunder Bolts|Goblin Eyes|Vampire Hearts|Gargoyle Stones|Soccer Balls|Basketballs|Baseballs|Bowling Balls|Card Suits|Chess Squares|Puzzle Pieces|Sand Dunes|Earth Clods|Moss Stones|Magnet Pairs|Synth Suns|Vapor Cubes|Cyber Links|Barber Pole|Tartan Plaid|Argyle Socks|Houndstooth|Zigzag Knit|Chevron Sash|Polka Dots|Rope Twist|Braided Cord|Knitted Sweater|Zipper Seam|Bandage Wrap|Caution Tape|Gift Ribbon|Denim Stitch|Lace Doily|Quilt Squares|Batik Waves|Leopard Print|Giraffe Patches|Jungle Camo|Dalmatian|Brick Wall|Wood Planks|Floor Tiles|Triangle Mosaic|Scale Armor|Lionfish|Hedgehog|Ice Spirit|Treant|Fire Drake|Thistle|Armadillo|Jumbo Jet|Fighter Jet|Blimp|Space Shuttle|V2 Rocket|Paper Plane|Glider|Viking Longship|Submarine|Cruise Liner|Bullet Train|Monorail|City Tram|Roller Coaster|Freight Train|Subway Train|Lunar Rover|Snowmobiles|Santa Sleigh|Covered Wagons|Skate Squad|Paper Lanterns|Uranus Ice|Full Moon|Wrenches|Screwdrivers|Pickaxes|Hatchets|Shovels|Nails|Wood Screws|Chisels|Paint Rollers|Brass Trumpet|Hockey Pucks|Shuttlecocks|Archery Targets|Curling Stones|Red-tail Boa|Pacific Rubber Boa|Eastern Brown Snake|Black Mamba|Bloodred Python|Olive Sea Snake|Elephant Trunk Snake|Lavender Albino Python|Sunbeam Snake|Mexican Black Kingsnake|Melanistic Garter|Blue Indigo|Sable Python|Salmon Boa|Sunkissed Corn|Blizzard Corn|Western Hognose|Albino Boa|Sunglow Boa|Mojave Rattlesnake|Red Diamond Rattler|Prairie Kingsnake|Palm Pit Viper|Ice Wyrm|Egyptian Cobra|Philippine Cobra|Monocled Cobra|Albino Cobra|Green Vine Snake|Twig Snake|Rough Green Snake|Boomslang|Diffused Corn|Ringneck Snake|Miami Corn|Amelanistic Corn|Anerythristic Corn|Caramel Corn|Butter Corn|Opal Corn|Leucistic Rat Snake|Ivory Boa|Pewter Corn|Super Pastel Corn|Hypo Corn|Ghost Corn|Lava Corn|Charcoal Corn|Axanthic Corn|Plains Garter|Common Garter|Blue-striped Garter|Frost Cobra|Motley Corn|Yellow Rat Snake|Paper Planes|Pool Balls|Tape Measure|Lunar Rovers|Satellite Pods|Storm Clouds|Meteor Rocks|Snowman Snake|Equalizer|Helicopter|Water Drops|Water Ripples|Checker Pieces|Fire Embers|Lightning Orbs|Lightning Strike|Rainbow Flow|Rainbow Pal|Rainbow Arcs|Rainbow Sash|Galaxy Swirl|Galaxy Swirls|Aurora Orbs|Aurora Ribbon|Panda Pal|Froggy|Cow Print|Tiger Stripes|Zebra Hide|Candy Cane Corn|Candy Cane Snake|Spine Bones|Diamondback|Python Blotch|Lava Rocks|Lava Veins|Pixel Blocks|Glitch Squares|Neon Rings|Matrix Rain|Shark Fins|Diamond Strand|Bubble Gum|Ghost Ball Python|Banana Ball Python|Pastel Ball Python|Black Pastel Python|Calico Python|Albino Reticulated|Timor Python|Kenyan Sand Boa|Anery Boa|Cuban Boa|Argentine Boa|Hog Island Boa|Yellow Anaconda|Western Diamondback|Black-tailed Rattler|Pygmy Rattlesnake|Russells Viper|Sharp-nosed Viper|Coastal Taipan|Sonoran Coral Snake|Western Coral Snake|Cape Coral Cobra|Indian Cobra|Mole Kingsnake|Texas Rat Snake|Everglades Rat Snake|Bullsnake|Pine Snake|Tessera Corn|Kisatchie Corn|Creamsicle Corn|Checkered Garter|Butlers Garter|Banded Water Snake|Brown Water Snake|Turtle-headed Sea Snake|Bluff Pipe Snake|Sharp-nosed Snake|' +
'Crimson Fire Dragon|Frost Wyvern|Jade Imperial Dragon|Shadow Void Dragon|Solar Flare Dragon|Cyber Mecha Dragon|Sakura Wind Dragon|Venom Hydra|Celestial Star Dragon|Magma Obsidian Dragon|Aurora Sky Dragon|' +
'Rain Clouds|Hailstones|Wind Gusts|Snowmen|Moon and Stars|Frost Fern|Sunset Horizon|Compass Roses|' +
'Cool Shades|Tears of Joy|Angry Red|Frozen Face|Seasick|Little Devil|Party Hat|Sleepy Zzz|Deep Thinker|Wink|Star Struck|Money Mouth|Clown Nose|Laser Eye Smiley|Halo King Smiley|Laughing Tears|Fire Brow Demon|Blushing Shy Smiley|Diamond Eyes|Alien Invader Smiley|Shocked Volt Smiley|' +
'Ping Pong Paddles|Tennis Rackets|Rugby Balls|' +
'Guitar Strings|Violins|Tambourines|Accordion|Silver Flute|Vinyl Records|Cassette Tapes|Brass Saxophone|Banjo Heads|' +
'Tape Measures|Ratchets|Spirit Levels|' +
'Aries Sign|Taurus Sign|Gemini Sign|Cancer Sign|Leo Sign|Virgo Sign|Libra Sign|Scorpio Sign|Sagittarius Sign|Capricorn Sign|Aquarius Sign|Pisces Sign|' +
'Meteor Shower|Asteroid Belt|Nebula Pearls|Europa Cracks|Teal Gas Giant|' +
'Magma Stream|Campfire|Birthday Candle|Olympic Torch|Ice Comet|Volcano Chain|Tesla Coil|Welding Sparks|Oil Slick|Hot Coals|Flame Wheels|' +
'Motorbike Gang|Bicycle Chain|Tuk Tuks|Lawn Mowers|Street Sweeper|Cable Car|' +
'Aircraft Carrier|Paddle Steamer|Canoe Paddlers|Biplane|Balloon Fleet|Tunnel Borer|Gyrocopter|Rescue Helicopter|Water Bomber|News Chopper|' +
'Israeli Shekel|Nigerian Naira|Philippine Peso|Vietnamese Dong|Thai Baht|Ukrainian Hryvnia|Kazakh Tenge|Azerbaijani Manat|Georgian Lari|Armenian Dram|Costa Rican Colon|Paraguayan Guarani|Lao Kip|Mongolian Tugrik|Pakistani Rupee|Ghanaian Cedi|Afghan Afghani|Swedish Krona|Norwegian Krone|Polish Zloty|Czech Koruna|Hungarian Forint|Romanian Leu|Bulgarian Lev|Argentine Peso|Peruvian Sol|Egyptian Pound|Kenyan Shilling|Moroccan Dirham|Qatari Riyal|Kuwaiti Dinar|Indonesian Rupiah|Malaysian Ringgit|Bangladeshi Taka|Sri Lankan Rupee|' +
'Sunny Smile|Lovely Hearts|Starlight Pal|Grape Soda|Pumpkin Patch|Bumble Snake|Lava Lamp|Birthday Bash|Sleepy Ghost|' +
'Green Mamba|Olive Python|Dragonfly|Angel Ribbon|Hummingbird|Golden Eagle|Peacock Plume|Owl Feathers|' +
'Raindrops|Snowflakes|Smoke Puffs|Frozen Glass|Prism Beams|Beach Balls|Yo-Yos|' +
'Phoenix Feathers|Shadow Wisps|Mermaid Scales|Fairy Blossoms|Elven Crescents|' +
'Jellyfish Bells|Kelp Blades|Whale Spouts|Wave Crests|Manta Wings|' +
'Comet Heads|Nebula Clouds|Event Horizon|Solar Flares|Alien Pods|Stardust|Supernova|Pulsar Beacons|Dark Matter|' +
'Swirl Pops|Cotton Clouds|Ruby Hearts|Amethyst Drops|Opal Orbs|Garnet Clovers|Rose Quartz|Citrine Suns|Moonstones|Tanzanite Stars|Turquoise Clouds|Crystal Chevrons|' +
'Piano Keys|Battery Pack|Cargo Truck|Taxi|School Bus|Steam Train|Rally Car|Garbage Truck|Bulldozer|Ice-Cream Van|Pickup Truck|Cement Mixer|Cow|Lion|Unicorn|' +
'Luxembourg|Iceland|Romania|Bulgaria|Hungary|Czechia|Slovakia|Slovenia|Croatia|Serbia|Lithuania|Latvia|Estonia|Bosnia|North Macedonia|Georgia|Armenia|Monaco|Malta|' +
'North Korea|Mongolia|Kazakhstan|Iraq|Lebanon|Qatar|Taiwan|Cambodia|Myanmar|Syria|Palestine|Jordan|Kuwait|Laos|Azerbaijan|Afghanistan|' +
'Venezuela|Bolivia|Ecuador|Uruguay|Paraguay|Panama|Costa Rica|Haiti|Dominican Republic|Guatemala|Honduras|Puerto Rico|Bahamas|Trinidad and Tobago|Barbados|Nicaragua|' +
'Fiji|Papua New Guinea|Samoa|Tonga').split('|').forEach(function(n){REMOVED[n]=1;});
function dName(d){return Array.isArray(d)?d[0]:d.name;}
SKIN_DEFS=SKIN_DEFS.filter(function(d){return !REMOVED[dName(d)];});
PREM_DEFS=PREM_DEFS.filter(function(d){return !REMOVED[dName(d)];});
var PREM_START=SKIN_DEFS.length;
var SKINS=SKIN_DEFS.concat(PREM_DEFS).map(function(d){
  var o=Array.isArray(d)?{name:d[0],st:d[1],c:d.slice(2)}:d;
  if(o.prem){o.st=1;o.swatch='linear-gradient(135deg,'+o.c.join(',')+(o.c.length<2?','+o.c[0]:'')+')';}
  else if(o.anim){var cyc=o.anim.k==='flow'||o.anim.k==='glitch';o.ramp=rampOf(o.anim.stops,18,cyc);o.c=o.anim.stops;o.st=1;o.swatch='linear-gradient(135deg,'+o.anim.stops.join(',')+')';}
  else{}
  o.fd=o.face?FACES[o.face]:null;
  if(o.eyeCol)o.eyes={x:.28,y:.44,r:.36,st:'glow',col:o.eyeCol};
  return o;
});
SKINS=SKINS.concat(ALL_500_SKINS);

(function tagUniformBodyGlow(){
  function hexRgb(h){
    if(typeof h!=='string'||h[0]!=='#')return null;
    var s=h.slice(1);
    if(s.length===3)s=s[0]+s[0]+s[1]+s[1]+s[2]+s[2];
    if(s.length<6)return null;
    var n=parseInt(s.slice(0,6),16);
    if(isNaN(n))return null;
    return [n>>16,(n>>8)&255,n&255];
  }
  function liftLum(h){
    var rgb=hexRgb(h);
    if(!rgb)return '#7dd3fc';
    var lum=(0.299*rgb[0]+0.587*rgb[1]+0.114*rgb[2])/255;
    if(lum>=0.32)return h;
    var f=Math.min(0.65,(0.34-lum)*1.8+0.25);
    return 'rgb('+Math.round(rgb[0]+(235-rgb[0])*f)+','+Math.round(rgb[1]+(242-rgb[1])*f)+','+Math.round(rgb[2]+(255-rgb[2])*f)+')';
  }
  function makeProbe(){
    var tx=0,ty=0,rot=0,sx=1,sy=1,st=[];
    var minY=1e9,maxY=-1e9,drew=false,pMinY=1e9,pMaxY=-1e9,pAny=false;
    function pt(x,y){
      drew=true;pAny=true;
      var x1=x*sx,y1=y*sy,gy=ty+x1*Math.sin(rot)+y1*Math.cos(rot);
      if(gy<minY)minY=gy;if(gy>maxY)maxY=gy;
      if(gy<pMinY)pMinY=gy;if(gy>pMaxY)pMaxY=gy;
    }
    var g0={addColorStop:function(){}};
    var c={
      canvas:{width:128,height:128},lineWidth:0.05,fillStyle:'#000',strokeStyle:'#000',globalAlpha:1,
      save:function(){st.push([tx,ty,rot,sx,sy]);},
      restore:function(){var s=st.pop();if(s){tx=s[0];ty=s[1];rot=s[2];sx=s[3];sy=s[4];}},
      translate:function(x,y){var cs=Math.cos(rot),sn=Math.sin(rot);tx+=(x*sx)*cs-(y*sy)*sn;ty+=(x*sx)*sn+(y*sy)*cs;},
      rotate:function(a){rot+=a;},
      scale:function(x,y){sx*=x;sy*=y;},
      beginPath:function(){pMinY=1e9;pMaxY=-1e9;pAny=false;},
      closePath:function(){},
      moveTo:function(x,y){pt(x,y);},
      lineTo:function(x,y){pt(x,y);},
      quadraticCurveTo:function(a,b,d,e){pt(a,b);pt(d,e);},
      bezierCurveTo:function(a,b,d,e,f,h){pt(a,b);pt(d,e);pt(f,h);},
      arc:function(x,y,r){pt(x-r,y-r);pt(x+r,y+r);},
      ellipse:function(x,y,rx,ry){pt(x-rx,y-ry);pt(x+rx,y+ry);},
      rect:function(x,y,w,h){pt(x,y);pt(x+w,y+h);},
      roundRect:function(x,y,w,h){pt(x,y);pt(x+w,y+h);},
      fill:function(){},
      stroke:function(){if(pAny){var pad=(c.lineWidth||0)*0.5*Math.max(Math.abs(sx),Math.abs(sy));if(pMinY-pad<minY)minY=pMinY-pad;if(pMaxY+pad>maxY)maxY=pMaxY+pad;}},
      fillRect:function(x,y,w,h){pt(x,y);pt(x+w,y+h);},
      strokeRect:function(x,y,w,h){var pad=(c.lineWidth||0)*0.5;pt(x-pad,y-pad);pt(x+w+pad,y+h+pad);},
      clearRect:function(){},clip:function(){},
      fillText:function(t,x,y){pt(x,y);},
      strokeText:function(t,x,y){pt(x,y);},
      measureText:function(t){return{width:String(t).length*6};},
      setLineDash:function(){},
      drawImage:function(_im,x,y,w,h){if(w!==undefined){pt(x,y);pt(x+w,y+h);}else pt(0,0);},
      createLinearGradient:function(){return g0;},
      createRadialGradient:function(){return g0;},
      createPattern:function(){return {};},
      _reset:function(){tx=0;ty=0;rot=0;sx=1;sy=1;st.length=0;minY=1e9;maxY=-1e9;drew=false;pAny=false;},
      _res:function(){return{drew:drew,halfH:drew?(maxY-minY)*0.5:0};}
    };
    return c;
  }
  var probe=makeProbe();
  var ctx={i:1,n:14,f:0.1,p:{x:12,y:0},x:12,y:0,r:16,sp:0.72,odo:0,hi:true,look:0,seed:0.5,tailFrac:1,a:0,t:0.5,segs:[],sk:null,col:'#fff'};
  for(var idx=0;idx<SKINS.length;idx++){
    var sk=SKINS[idx];
    if(!sk||!sk.prem||!sk.seg||sk.snake)continue;
    ctx.sk=sk;
    ctx.col=(sk.c&&sk.c[0])||'#fff';
    var flagged=false;
    for(var i=1;i<=5;i++){
      ctx.i=i;ctx.f=i/13;ctx.p.x=i*12;ctx.x=i*12;
      probe._reset();
      try{sk.seg(probe,ctx);}catch(_e){}
      var res=probe._res();
      if(!res.drew||res.halfH<0.72){flagged=true;break;}
    }
    if(flagged){
      sk.bodyGlow=true;
      var base=(sk.c&&sk.c.length)?sk.c:['#38bdf8'];
      var bright=[];
      for(var ci=0;ci<base.length;ci++){
        var rgb=hexRgb(base[ci]);
        var lum=rgb?(0.299*rgb[0]+0.587*rgb[1]+0.114*rgb[2])/255:0.5;
        if(lum>=0.32)bright.push(base[ci]);
      }
      var src=bright.length?bright:base;
      sk.glowCols=src.map(liftLum);
    }
  }
})();

function hsh(a){var x=Math.sin(a*12.9898)*43758.5453;return x-Math.floor(x);}
function star4(g,x,y,sz){g.beginPath();g.moveTo(x,y-sz);g.quadraticCurveTo(x,y,x+sz,y);g.quadraticCurveTo(x,y,x,y+sz);g.quadraticCurveTo(x,y,x-sz,y);g.quadraticCurveTo(x,y,x,y-sz);g.fill();}
return {
  SKINS: SKINS,
  FACES: FACES,
  PREM_START: PREM_START,
  drawEyes: drawEyes,
  invalidate: function(){
    __gen++;
    coinLRU.clear();
    flagLRU.clear();
    texLRU.clear();
    headLRU.clear();
    for(var k in sprCache){
      if(sprCache[k]){sprCache[k].width=0;sprCache[k].height=0;}
      delete sprCache[k];
    }
    __sprKeys.length=0;
  }
};
}
