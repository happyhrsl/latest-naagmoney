// ============================================================================
// Renderer — SHARED — used by both offline and online modes.
// ============================================================================

import type { Camera, FoodOrb, Viewport } from '@/lib/snake/types';
import { FOOD_COLOR_PALETTE, FOOD_BORDER_PALETTE, borderForFoodColor, FOOD_COLORS, FOOD_GLOW_COLORS, FOOD_COLORS_LIGHT_BG, FOOD_GLOW_COLORS_LIGHT_BG } from '@/lib/snake/config';
import { computeCamTransform, w2sX, w2sY } from '@/lib/snake/camera';

// ==========================================================================
// Food
// ==========================================================================
// (Grid/background pattern painting moved to '@/lib/snake/backgrounds' —
// it now serves the 8 themed arena backgrounds via hud.renderBackground.)

// Pre-allocated food batching buffers (avoid per-frame array allocation).
// Now keyed by COLOR (up to 10 palette colors) instead of by size — the
// renderer draws a fill pass + a border stroke pass for each distinct color.
// Map lookup is by color string; we pre-allocate arrays for every palette
// entry so we never re-allocate during a frame.
const _fBuckets: Map<string, { xs: number[]; ys: number[]; rs: number[] }> = new Map();
for (let i = 0; i < FOOD_COLOR_PALETTE.length; i++) {
  _fBuckets.set(FOOD_COLOR_PALETTE[i]!, { xs: [], ys: [], rs: [] });
}
// Fallback bucket for any food color not in the palette (should never happen
// for food spawned via makeFood, but defensive against malformed snapshots).
const _fFallbackBucket = { xs: [] as number[], ys: [] as number[], rs: [] as number[] };
const _fGlowXs: number[] = [];
const _fGlowYs: number[] = [];
const _fGlowRs: number[] = [];
const _fGlowCI: number[] = [];

// ─── NEON SERPENTS orb sprites (owner 2026-12-10) ─────────────────────────
// Faithful port of the reference build's orbSprites: a 64px canvas per color
// with 3 additive layers (outer halo α.16 r31, mid glow α.34 r21, solid core
// r11) plus a white specular dot — drawn at 6.4× the orb's radius so the
// core lands at 1.1r and the halo reaches 3.1r, exactly like Neon Serpents.
const _ORB_SPRITE_SIZE = 64;
const _orbSpriteCache: Map<string, HTMLCanvasElement> = new Map();
function getOrbSprite(color: string): HTMLCanvasElement {
  let sprite = _orbSpriteCache.get(color);
  if (sprite) return sprite;
  sprite = document.createElement('canvas');
  sprite.width = _ORB_SPRITE_SIZE;
  sprite.height = _ORB_SPRITE_SIZE;
  const g = sprite.getContext('2d');
  if (g) {
    const TAU = Math.PI * 2;
    g.fillStyle = color;
    g.globalAlpha = 0.16;
    g.beginPath(); g.arc(32, 32, 31, 0, TAU); g.fill();
    g.globalAlpha = 0.34;
    g.beginPath(); g.arc(32, 32, 21, 0, TAU); g.fill();
    g.globalAlpha = 1;
    g.beginPath(); g.arc(32, 32, 11, 0, TAU); g.fill();
    g.fillStyle = '#fff';
    g.globalAlpha = 0.85;
    g.beginPath(); g.arc(30, 30, 5, 0, TAU); g.fill();
  }
  _orbSpriteCache.set(color, sprite);
  return sprite;
}

export function drawFood(
  ctx: CanvasRenderingContext2D,
  foods: FoodOrb[],
  camera: Camera,
  viewport: Viewport,
  isLightBg = false,
): void {
  const zoom = camera.zoom;
  const cw = viewport.width;
  const ch = viewport.height;
  const ct = computeCamTransform(camera, cw, ch);

  // Reset all color buckets (palette + fallback).
  for (const bucket of _fBuckets.values()) {
    bucket.xs.length = 0;
    bucket.ys.length = 0;
    bucket.rs.length = 0;
  }
  _fFallbackBucket.xs.length = 0;
  _fFallbackBucket.ys.length = 0;
  _fFallbackBucket.rs.length = 0;
  const glowXs = _fGlowXs; const glowYs = _fGlowYs; const glowRs = _fGlowRs; const glowCI = _fGlowCI;
  glowXs.length = 0; glowYs.length = 0; glowRs.length = 0; glowCI.length = 0;

  for (let i = 0; i < foods.length; i++) {
    const f = foods[i];

    // Cull off-screen (margin covers the 3.1× glow halo of the sprite pass)
    if (f.x < viewport.left - 30 || f.x > viewport.right + 30) continue;
    if (f.y < viewport.top - 30 || f.y > viewport.bottom + 30) continue;

    const sx = w2sX(f.x, ct);
    const sy = w2sY(f.y, ct);
    const baseR = f.radius * zoom;
    let r = baseR;
    if (r < 0.5) continue;

    // BLUR FIX: Snap radius for small orbs (r < 4px CSS).
    if (r < 4) {
      r = Math.round(r * 2) / 2;
    }

    // Bucket by COLOR STRING (up to 10 buckets), NOT by size. Color is
    // decoupled from size now — a small green orb and a large green orb
    // share the same bucket and get drawn in the same batched pass.
    const bucket = _fBuckets.get(f.color) ?? _fFallbackBucket;
    bucket.xs.push(sx);
    bucket.ys.push(sy);
    bucket.rs.push(r);

    // Magnetized glow ring (legacy — still indexed by size bucket for the
    // glow color since glowColor on the orb is size-derived). This only
    // applies when FOOD_MAGNET_PULL_RADIUS > 0; currently dormant.
    if (f.magnetized) {
      const bi = f.size === 'small' ? 0 : f.size === 'medium' ? 1 : 2;
      glowXs.push(sx);
      glowYs.push(sy);
      glowRs.push(r * 1.8);
      glowCI.push(bi);
    }
  }

  const glowColors = isLightBg ? FOOD_GLOW_COLORS_LIGHT_BG : FOOD_GLOW_COLORS;

  // ── NEON SERPENTS glow-sprite pass (additive) ─────────────────────────
  // Every orb ≥ 2 screen-px renders through its cached 3-layer sprite at
  // 6.4× radius with the reference build's gentle breathing pulse. Tiny
  // far-away orbs fall through to the crisp batched fill/border below (LOD).
  {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    ctx.globalCompositeOperation = 'lighter';
    for (let pi = 0; pi < FOOD_COLOR_PALETTE.length; pi++) {
      const fillColor = FOOD_COLOR_PALETTE[pi]!;
      const bucket = _fBuckets.get(fillColor);
      if (!bucket || bucket.xs.length === 0) continue;
      const sprite = getOrbSprite(fillColor);
      for (let j = 0; j < bucket.xs.length; j++) {
        const r = bucket.rs[j]!;
        if (r < 2) continue;
        const sz = r * 6.4 * (1 + 0.07 * Math.sin(now * 0.004 + bucket.xs[j]! * 0.05 + bucket.ys[j]! * 0.03));
        ctx.drawImage(sprite, bucket.xs[j]! - sz / 2, bucket.ys[j]! - sz / 2, sz, sz);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Draw magnetized glow rings first (behind food)
  if (glowXs.length > 0) {
    const dpr = window.devicePixelRatio || 1;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = (1.0 * zoom) / dpr;
    for (let ci = 0; ci < 3; ci++) {
      let hasAny = false;
      for (let j = 0; j < glowXs.length; j++) {
        if (glowCI[j] !== ci) continue;
        if (!hasAny) {
          ctx.strokeStyle = glowColors[ci];
          ctx.beginPath();
          hasAny = true;
        }
        ctx.moveTo(glowXs[j] + glowRs[j], glowYs[j]);
        ctx.arc(glowXs[j], glowYs[j], glowRs[j], 0, Math.PI * 2);
      }
      if (hasAny) ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ── Draw food circles: fill + border stroke for each color bucket ──────
  // Two passes per color: (1) fill all orbs of this color in one batched
  // path, (2) stroke all orbs of this color with the matching darker border.
  // This gives every orb a visible rim against ANY background, including
  // when the orb's color matches the arena background — the slither.io look.
  const dpr = window.devicePixelRatio || 1;
  const borderWidth = Math.max(0.5, 0.6 * zoom / dpr);

  // Palette colors first (deterministic order). Orbs already covered by the
  // Neon sprite pass (r ≥ 2) still get the crisp core + rim on top — the rim
  // keeps every orb readable against matching-color tiles (slither.io look).
  for (let pi = 0; pi < FOOD_COLOR_PALETTE.length; pi++) {
    const fillColor = FOOD_COLOR_PALETTE[pi]!;
    const bucket = _fBuckets.get(fillColor);
    if (!bucket || bucket.xs.length === 0) continue;
    const borderColor = FOOD_BORDER_PALETTE[pi]!;

    // Fill pass
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    for (let j = 0; j < bucket.xs.length; j++) {
      const r = bucket.rs[j]!;
      const coreR = r >= 2 ? r * 1.1 : r; // sprite core lands at 1.1r
      ctx.moveTo(bucket.xs[j]! + coreR, bucket.ys[j]!);
      ctx.arc(bucket.xs[j]!, bucket.ys[j]!, coreR, 0, Math.PI * 2);
    }
    ctx.fill();

    // Border stroke pass (same path, different style)
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.beginPath();
    for (let j = 0; j < bucket.xs.length; j++) {
      ctx.moveTo(bucket.xs[j] + bucket.rs[j], bucket.ys[j]);
      ctx.arc(bucket.xs[j], bucket.ys[j], bucket.rs[j], 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  // Fallback bucket (non-palette colors) — single fill+stroke with derived border
  if (_fFallbackBucket.xs.length > 0) {
    const b = _fFallbackBucket;
    // Group by exact color string since fallback may contain mixed colors
    const groups = new Map<string, { xs: number[]; ys: number[]; rs: number[] }>();
    for (let j = 0; j < b.xs.length; j++) {
      // We don't have the color here in the fallback path; use gray fill + dark border
    }
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath();
    for (let j = 0; j < b.xs.length; j++) {
      ctx.moveTo(b.xs[j] + b.rs[j], b.ys[j]);
      ctx.arc(b.xs[j], b.ys[j], b.rs[j], 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = borderWidth;
    ctx.beginPath();
    for (let j = 0; j < b.xs.length; j++) {
      ctx.moveTo(b.xs[j] + b.rs[j], b.ys[j]);
      ctx.arc(b.xs[j], b.ys[j], b.rs[j], 0, Math.PI * 2);
    }
    ctx.stroke();
  }
}


// ==========================================================================
// Elimination banner (shown for 3s after death, game still visible behind)
// ==========================================================================

export function drawEliminatedBanner(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  elapsed: number, // ms since death
): void {
  const { width, height } = viewport;

  // Fade in over 200ms
  const alpha = Math.min(1, elapsed / 200);

  // Pulsing red glow behind text
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.006);
  ctx.globalAlpha = alpha * 0.15 * pulse;
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  // Dark bar at top — responsive height (taller on wide screens for the
  // larger font, shorter on mobile so it doesn't eat too much viewport).
  const barH = width < 600 ? 56 : 80;
  ctx.globalAlpha = alpha * 0.88;
  ctx.fillStyle = '#050811';
  ctx.fillRect(0, 0, width, barH);
  ctx.globalAlpha = 1;

  // Red accent line
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, barH, width, 3);
  ctx.globalAlpha = 1;

  // ELIMINATED text — responsive font: 20px on mobile (< 600px canvas),
  // 32px on desktop. Positioned at barH/2 (vertically centered in the bar)
  // so it doesn't overlap with the JSX HUD elements that sit at top-3 (~12px).
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(239, 68, 68, 0.6)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#ef4444';
  const fontSize = width < 600 ? 20 : 32;
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.fillText('ELIMINATED', width / 2, barH / 2);
  ctx.restore();
}

// ==========================================================================
// Death overlay (shown after 3s elimination period)
// ==========================================================================
