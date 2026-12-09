// ============================================================================
// Texture Atlas Skin Renderer — SHARED — used by both offline and online modes.
// ============================================================================

import type {
  SkinAsset,
  SkinAtlas,
  AtlasRegion,
  ParticleEmitterConfig,
} from './types';
import {
  SPRITE_SIZE,
  BODY_SEGMENT_COUNT,
  HEAD_SPRITE_SIZE,
  TAIL_SPRITE_SIZE,
  PATTERN_UV_SCALE,
  ATLAS_PADDING,
  LEGENDARY_GLOW_SIZE,
} from './config';
import type { IPathBuffer } from './pool';
import { clamp } from '@/lib/math-utils';
import { hexToRgb } from '@/lib/color-utils';

// ─── Helpers ────────────────────────────────────────────────────────────────

// `clamp` is imported from @/lib/math-utils (canonical).
// `hexToRgb` is imported from @/lib/color-utils (canonical — shared with face-cosmetics.ts).

/** Lerp between two values */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Lighten a hex color by factor (0–1) */
function lighten(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = clamp(factor, 0, 1);
  const nr = Math.round(r + (255 - r) * f);
  const ng = Math.round(g + (255 - g) * f);
  const nb = Math.round(b + (255 - b) * f);
  return `rgb(${nr},${ng},${nb})`;
}

/** Darken a hex color by factor (0–1) */
function darken(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = clamp(factor, 0, 1);
  const nr = Math.round(r * (1 - f));
  const ng = Math.round(g * (1 - f));
  const nb = Math.round(b * (1 - f));
  return `rgb(${nr},${ng},${nb})`;
}

// ─── SkinAtlasManager ───────────────────────────────────────────────────────

export class SkinAtlasManager {
  private atlases: Map<string, SkinAtlas> = new Map();

  /** Retrieve a cached atlas, or undefined */
  getAtlas(skinId: string): SkinAtlas | undefined {
    return this.atlases.get(skinId);
  }

  /** Pre-render and cache a full atlas for a skin asset */
  buildAtlas(asset: SkinAsset): SkinAtlas {
    const existing = this.atlases.get(asset.id);
    if (existing) return existing;

    const accent = asset.accentColor ?? '#ffffff';

    // Atlas layout: [HEAD][pad][BODY×N][pad][TAIL]
    const totalWidth =
      HEAD_SPRITE_SIZE +
      ATLAS_PADDING +
      BODY_SEGMENT_COUNT * (SPRITE_SIZE + ATLAS_PADDING) -
      ATLAS_PADDING +
      ATLAS_PADDING +
      TAIL_SPRITE_SIZE;
    const totalHeight = Math.max(HEAD_SPRITE_SIZE, SPRITE_SIZE, TAIL_SPRITE_SIZE);

    const canvas = new OffscreenCanvas(totalWidth, totalHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get OffscreenCanvas 2d context');

    // ── Head region ──
    const headRegion: AtlasRegion = {
      x: 0,
      y: Math.round((totalHeight - HEAD_SPRITE_SIZE) / 2),
      width: HEAD_SPRITE_SIZE,
      height: HEAD_SPRITE_SIZE,
    };
    this.renderHeadSprite(ctx, headRegion, asset.headColor, accent);

    // ── Body regions ──
    const bodyRegions: AtlasRegion[] = [];
    const bodyStartX = HEAD_SPRITE_SIZE + ATLAS_PADDING;
    for (let i = 0; i < BODY_SEGMENT_COUNT; i++) {
      const region: AtlasRegion = {
        x: bodyStartX + i * (SPRITE_SIZE + ATLAS_PADDING),
        y: Math.round((totalHeight - SPRITE_SIZE) / 2),
        width: SPRITE_SIZE,
        height: SPRITE_SIZE,
      };
      bodyRegions.push(region);
      this.renderBodySprite(
        ctx,
        region,
        asset.bodyColor,
        asset.headColor,
        accent,
        asset.pattern ?? 'solid',
        i,
      );
    }

    // ── Tail region ──
    const tailStartX =
      bodyStartX + BODY_SEGMENT_COUNT * (SPRITE_SIZE + ATLAS_PADDING);
    const tailRegion: AtlasRegion = {
      x: tailStartX + ATLAS_PADDING,
      y: Math.round((totalHeight - TAIL_SPRITE_SIZE) / 2),
      width: TAIL_SPRITE_SIZE,
      height: TAIL_SPRITE_SIZE,
    };
    this.renderTailSprite(ctx, tailRegion, asset.bodyColor, accent);

    const atlas: SkinAtlas = {
      skinId: asset.id,
      canvas,
      rarity: asset.rarity,
      head: headRegion,
      body: bodyRegions,
      tail: tailRegion,
    };

    this.atlases.set(asset.id, atlas);
    return atlas;
  }

  // ── Head sprite ─────────────────────────────────────────────────────────

  private renderHeadSprite(
    ctx: OffscreenCanvasRenderingContext2D,
    region: AtlasRegion,
    color: string,
    accent: string,
  ): void {
    const cx = region.x + region.width / 2;
    const cy = region.y + region.height / 2;
    const r = region.width / 2 - 4;

    // Flat fill — no 3D gradient baked in. The gradient is applied at render time
    // in screen space so it doesn't rotate with the head (fixes tilt illusion).
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Accent ring
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // No baked-in eyes — responsive eyes are drawn at render time in screen space.
  }

  // ── Tail sprite ─────────────────────────────────────────────────────────

  private renderTailSprite(
    ctx: OffscreenCanvasRenderingContext2D,
    region: AtlasRegion,
    color: string,
    accent: string,
  ): void {
    const cx = region.x + region.width / 2;
    const cy = region.y + region.height / 2;
    const r = region.width / 2 - 4;

    // Tapered tail (ellipse)
    const grad = ctx.createRadialGradient(
      cx - r * 0.2, cy - r * 0.2, r * 0.05,
      cx, cy, r,
    );
    grad.addColorStop(0, lighten(color, 0.25));
    grad.addColorStop(0.7, color);
    grad.addColorStop(1, darken(color, 0.3));

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.7, r, 0, 0, Math.PI * 2);
    ctx.fill();

    // Accent tip
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.35, cy, r * 0.15, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ── Body sprite ─────────────────────────────────────────────────────────

  private renderBodySprite(
    ctx: OffscreenCanvasRenderingContext2D,
    region: AtlasRegion,
    bodyColor: string,
    headColor: string,
    accent: string,
    pattern: SkinAsset['pattern'],
    segmentIndex: number,
  ): void {
    const cx = region.x + region.width / 2;
    const cy = region.y + region.height / 2;
    const r = region.width / 2 - 2;

    // Clip to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Base fill depends on pattern
    const p = pattern ?? 'solid';
    switch (p) {
      case 'solid':
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        break;

      case 'striped': {
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const stripeW = (r * 2) / 5;
        ctx.fillStyle = accent;
        for (let s = 0; s < 5; s += 2) {
          const sx = region.x + s * stripeW;
          ctx.fillRect(sx, region.y, stripeW, region.height);
        }
        break;
      }

      case 'spotted': {
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const spotR = r * 0.18;
        const spots = [
          [cx - r * 0.4, cy - r * 0.3],
          [cx + r * 0.3, cy + r * 0.2],
          [cx - r * 0.1, cy + r * 0.45],
          [cx + r * 0.5, cy - r * 0.4],
          [cx - r * 0.5, cy + r * 0.1],
        ];
        ctx.fillStyle = accent;
        for (const [sx, sy] of spots) {
          ctx.beginPath();
          ctx.arc(sx, sy, spotR, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }

      case 'gradient': {
        const grad = ctx.createLinearGradient(region.x, region.y, region.x + region.width, region.y + region.height);
        grad.addColorStop(0, bodyColor);
        grad.addColorStop(1, headColor);
        ctx.fillStyle = grad;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        break;
      }

      case 'spiral': {
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        // Fibonacci golden ratio spiral overlay
        const goldenAngle = Math.PI * (3 - Math.sqrt(5)); // ≈ 2.399 rad
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        const spiralOffset = segmentIndex * 0.5;
        for (let t = 0; t < 300; t++) {
          const theta = t * 0.1 + spiralOffset;
          const spiralR = 2 + t * 0.08;
          if (spiralR > r) break;
          const sx = cx + Math.cos(theta) * spiralR;
          const sy = cy + Math.sin(theta) * spiralR;
          if (t === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        // Golden ratio dots
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.4;
        for (let i = 0; i < 12; i++) {
          const a = i * goldenAngle + segmentIndex;
          const dr = Math.sqrt(i / 12) * r * 0.8;
          const dx = cx + Math.cos(a) * dr;
          const dy = cy + Math.sin(a) * dr;
          ctx.beginPath();
          ctx.arc(dx, dy, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'cyber': {
        ctx.fillStyle = darken(bodyColor, 0.6);
        ctx.fillRect(region.x, region.y, region.width, region.height);
        // Circuit board lines
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.7;
        const gridStep = 8 * PATTERN_UV_SCALE;
        for (let gx = region.x + gridStep; gx < region.x + region.width; gx += gridStep) {
          const jitter = ((segmentIndex * 3 + Math.floor(gx)) % 5) * 2;
          ctx.beginPath();
          ctx.moveTo(gx, cy - r * 0.6);
          ctx.lineTo(gx, cy - r * 0.1);
          ctx.lineTo(gx + jitter, cy);
          ctx.stroke();
        }
        for (let gy = region.y + gridStep; gy < region.y + region.height; gy += gridStep) {
          ctx.beginPath();
          ctx.moveTo(cx - r * 0.3, gy);
          ctx.lineTo(cx + r * 0.5, gy);
          ctx.stroke();
        }
        // Nodes
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.9;
        const nodes = [
          [cx, cy - r * 0.5],
          [cx + r * 0.4, cy],
          [cx - r * 0.2, cy + r * 0.4],
        ];
        for (const [nx, ny] of nodes) {
          ctx.beginPath();
          ctx.arc(nx, ny, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'lava': {
        // Dark base
        ctx.fillStyle = darken(bodyColor, 0.5);
        ctx.fillRect(region.x, region.y, region.width, region.height);
        // Flowing lava blobs
        const lavaColors = [bodyColor, accent, '#ff4400', '#ffaa00'];
        ctx.globalAlpha = 0.6;
        for (let li = 0; li < 6; li++) {
          const seed = segmentIndex * 7 + li * 13;
          const bx = cx + Math.sin(seed) * r * 0.5;
          const by = cy + Math.cos(seed * 1.3) * r * 0.5;
          const br = r * (0.2 + (li % 3) * 0.1);
          const grad2 = ctx.createRadialGradient(bx, by, 0, bx, by, br);
          grad2.addColorStop(0, lavaColors[li % lavaColors.length]);
          grad2.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad2;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'pulse': {
        // Concentric rings
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.5;
        const ringCount = 4;
        for (let ri = 1; ri <= ringCount; ri++) {
          const ringR = (r / (ringCount + 1)) * ri;
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }

      // ─── 2026-09-12 premium restock — 12 demo-registry patterns ─────────
      // Each is deterministic per segmentIndex (stable across bakes/frames),
      // colors derive from (bodyColor, headColor, accent) so the registry
      // palette drives the look. Mirrors skins-demo.trackreels.workers.dev.
      case 'cracks': {
        // Molten Core — cracked basalt with lava light underneath.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const crackRnd = (n: number) => { const x = Math.sin(n * 127.1 + segmentIndex * 311.7) * 43758.5453; return x - Math.floor(x); };
        const lavaLit = lighten(accent, 0.35);
        // Wide dark-orange halo cracks, then thin bright cores on top.
        for (const [w, col, alpha] of [
          [r * 0.14, accent, 0.5],
          [r * 0.05, lavaLit, 0.95],
        ] as const) {
          ctx.strokeStyle = col;
          ctx.lineWidth = w;
          ctx.lineCap = 'round';
          ctx.globalAlpha = alpha;
          const crackCount = 2 + (segmentIndex % 2);
          for (let k = 0; k < crackCount; k++) {
            let px = region.x + crackRnd(k * 3.3) * region.width;
            let py = region.y + crackRnd(k * 7.7) * region.height;
            ctx.beginPath();
            ctx.moveTo(px, py);
            for (let seg = 0; seg < 4; seg++) {
              px += (crackRnd(k * 11 + seg * 5) - 0.5) * r * 0.9;
              py += (crackRnd(k * 13 + seg * 7) - 0.5) * r * 0.9;
              ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'facets': {
        // Deep Freeze — glacial facet plating.
        const facetRnd = (n: number) => { const x = Math.sin(n * 91.3 + segmentIndex * 47.7) * 12543.21; return x - Math.floor(x); };
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const facetCount = 5;
        for (let f = 0; f < facetCount; f++) {
          const fx = cx + (facetRnd(f * 2.1) - 0.5) * r * 1.4;
          const fy = cy + (facetRnd(f * 4.7 + 1) - 0.5) * r * 1.4;
          const fr = r * (0.22 + facetRnd(f * 6.3) * 0.3);
          const rot = facetRnd(f * 8.9) * Math.PI * 2;
          const shade = facetRnd(f * 3.7) > 0.5 ? lighten(bodyColor, 0.35) : darken(bodyColor, 0.25);
          ctx.fillStyle = shade;
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          for (let v = 0; v < 3; v++) {
            const a = rot + (v / 3) * Math.PI * 2;
            const vx = fx + Math.cos(a) * fr;
            const vy = fy + Math.sin(a) * fr;
            if (v === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fill();
          // Glint edge
          ctx.strokeStyle = headColor;
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.7;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'circuit': {
        // Circuit Breaker — live mint traces on smoked-glass PCB.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const traceRnd = (n: number) => { const x = Math.sin(n * 53.7 + segmentIndex * 191.3) * 9876.54; return x - Math.floor(x); };
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'square';
        for (let t = 0; t < 3; t++) {
          let tx = region.x + traceRnd(t * 3.1) * region.width;
          let ty = region.y + traceRnd(t * 5.9) * region.height;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          for (let hop = 0; hop < 3; hop++) {
            if (traceRnd(t * 9 + hop) > 0.5) tx += (traceRnd(hop * 3 + t) - 0.5) * r; // horizontal hop
            else ty += (traceRnd(hop * 7 + t) - 0.5) * r; // vertical hop
            ctx.lineTo(tx, ty);
          }
          ctx.stroke();
          // Solder pad node at trace end
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(tx, ty, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'starfield': {
        // Galaxy Drift — deep space, layered stars, violet nebula glow.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const starRnd = (n: number) => { const x = Math.sin(n * 269.5 + segmentIndex * 77.7) * 43758.5453; return x - Math.floor(x); };
        // Nebula clouds (soft radial glows)
        for (let nb = 0; nb < 2; nb++) {
          const nx = cx + (starRnd(nb * 5.5) - 0.5) * r;
          const ny = cy + (starRnd(nb * 9.1) - 0.5) * r;
          const nr = r * (0.45 + starRnd(nb) * 0.3);
          const ncol = nb === 0 ? accent : lighten(headColor, 0.1);
          const ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
          ng.addColorStop(0, ncol);
          ng.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = ng;
          ctx.beginPath();
          ctx.arc(nx, ny, nr, 0, Math.PI * 2);
          ctx.fill();
        }
        // Stars — two depth layers
        for (let st = 0; st < 14; st++) {
          const sx = region.x + starRnd(st * 3.3) * region.width;
          const sy = region.y + starRnd(st * 7.7 + 2) * region.height;
          const big = st % 5 === 0;
          ctx.globalAlpha = big ? 0.95 : 0.45 + starRnd(st) * 0.35;
          ctx.fillStyle = big ? '#ffffff' : lighten(headColor, 0.3);
          ctx.beginPath();
          ctx.arc(sx, sy, big ? 1.6 : 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'sheen': {
        // Gold Foil — beaten metal with a travelling diagonal sheen band.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const bandPos = ((segmentIndex * 0.35) % 2) - 0.5; // cycles along the body
        const sg = ctx.createLinearGradient(
          region.x, region.y + region.height,
          region.x + region.width, region.y,
        );
        sg.addColorStop(0, 'rgba(0,0,0,0)');
        sg.addColorStop(Math.max(0, bandPos - 0.16), 'rgba(0,0,0,0)');
        sg.addColorStop(Math.min(1, Math.max(0, bandPos)), headColor);
        sg.addColorStop(Math.min(1, Math.max(0, bandPos + 0.16)), 'rgba(0,0,0,0)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = sg;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        // Foil grain: faint darker flecks
        const foilRnd = (n: number) => { const x = Math.sin(n * 37.9 + segmentIndex * 141.1) * 3456.78; return x - Math.floor(x); };
        ctx.fillStyle = darken(bodyColor, 0.3);
        for (let g = 0; g < 6; g++) {
          ctx.globalAlpha = 0.25;
          ctx.beginPath();
          ctx.arc(region.x + foilRnd(g * 3) * region.width, region.y + foilRnd(g * 5 + 1) * region.height, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'mottle': {
        // Venom Drip — toxic blotches over bright acid green.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const motRnd = (n: number) => { const x = Math.sin(n * 71.3 + segmentIndex * 233.1) * 43758.5453; return x - Math.floor(x); };
        // Dark mottled blotches (overlapping soft blobs)
        for (let m = 0; m < 4; m++) {
          const mx = cx + (motRnd(m * 3.7) - 0.5) * r * 1.3;
          const my = cy + (motRnd(m * 7.1 + 3) - 0.5) * r * 1.3;
          const mr = r * (0.18 + motRnd(m * 2.9) * 0.22);
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = darken(bodyColor, 0.55);
          ctx.beginPath();
          ctx.ellipse(mx, my, mr, mr * (0.7 + motRnd(m) * 0.5), motRnd(m * 11) * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
        // Bright venom specks
        ctx.fillStyle = headColor;
        for (let s = 0; s < 3; s++) {
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          ctx.arc(region.x + motRnd(s * 13.3) * region.width, region.y + motRnd(s * 17.7 + 5) * region.height, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'rgbSplit': {
        // Glitch — dropped-frame bands with RGB channel separation.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const glRnd = (n: number) => { const x = Math.sin(n * 113.7 + segmentIndex * 61.3) * 43758.5453; return x - Math.floor(x); };
        const channels = ['rgba(255,47,110,0.75)', 'rgba(58,255,255,0.75)', 'rgba(232,236,242,0.85)'];
        const bandCount = 3 + (segmentIndex % 2);
        for (let b = 0; b < bandCount; b++) {
          const by = region.y + glRnd(b * 5.1) * region.height;
          const bh = 2 + glRnd(b * 3.3) * (region.height * 0.16);
          const off = (glRnd(b * 9.7) - 0.5) * r * 0.5;
          ctx.fillStyle = channels[b % channels.length];
          ctx.fillRect(region.x + off, by, region.width * (0.5 + glRnd(b) * 0.5), bh);
          // Channel ghost slightly offset
          ctx.fillStyle = channels[(b + 1) % channels.length];
          ctx.globalAlpha = 0.4;
          ctx.fillRect(region.x - off * 0.6, by + bh * 0.5, region.width * 0.35, bh * 0.5);
          ctx.globalAlpha = 1;
        }
        break;
      }

      case 'interference': {
        // Holo Prism — spectral interference bands over pearl base.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const hues = [190, 260, 320, 20, 60];
        for (let h = 0; h < hues.length; h++) {
          const bandY = region.y + ((h / hues.length) + ((segmentIndex * 0.13) % (1 / hues.length))) * region.height;
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = `hsl(${hues[h]}, 85%, 72%)`;
          ctx.fillRect(region.x, bandY, region.width, region.height / (hues.length * 2.2));
        }
        // Soft white core light
        const pg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        pg.addColorStop(0, 'rgba(255,255,255,0.55)');
        pg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = pg;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        ctx.globalAlpha = 1;
        break;
      }

      case 'edgeLight': {
        // Obsidian — volcanic glass, violet rim light on one edge.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const edgeSide = segmentIndex % 2 === 0 ? 1 : -1; // alternate lit edge along the body
        const eg = ctx.createLinearGradient(
          cx - edgeSide * r, cy,
          cx + edgeSide * r, cy,
        );
        eg.addColorStop(0, 'rgba(0,0,0,0)');
        eg.addColorStop(0.72, 'rgba(0,0,0,0)');
        eg.addColorStop(1, accent);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = eg;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        // Glass streak highlight
        const glRnd2 = (n: number) => { const x = Math.sin(n * 47.1 + segmentIndex * 89.9) * 1234.567; return x - Math.floor(x); };
        ctx.strokeStyle = lighten(accent, 0.4);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.4;
        ctx.beginPath();
        ctx.moveTo(region.x + glRnd2(1) * region.width, region.y);
        ctx.lineTo(region.x + glRnd2(2) * region.width, region.y + region.height);
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }

      case 'spots': {
        // Coral Reef — warm polka with bubble highlights.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const spRnd = (n: number) => { const x = Math.sin(n * 83.7 + segmentIndex * 151.1) * 43758.5453; return x - Math.floor(x); };
        for (let s = 0; s < 6; s++) {
          const sx = cx + (spRnd(s * 3.3) - 0.5) * r * 1.5;
          const sy = cy + (spRnd(s * 7.7 + 2) - 0.5) * r * 1.5;
          const sr = r * (0.09 + spRnd(s * 1.9) * 0.1);
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = headColor;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fill();
          // Bubble glint
          ctx.globalAlpha = 0.7;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx - sr * 0.35, sy - sr * 0.35, sr * 0.28, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'arcs': {
        // Plasma Arc — electric bolts across storm-blue plates.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const arcRnd = (n: number) => { const x = Math.sin(n * 137.9 + segmentIndex * 271.3) * 43758.5453; return x - Math.floor(x); };
        for (const [w, col, alpha] of [
          [r * 0.1, accent, 0.35],
          [r * 0.035, '#ffffff', 0.95],
        ] as const) {
          ctx.strokeStyle = col;
          ctx.lineWidth = w;
          ctx.lineCap = 'round';
          ctx.globalAlpha = alpha;
          let ax = region.x;
          let ay = region.y + (0.3 + arcRnd(1) * 0.4) * region.height;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          while (ax < region.x + region.width) {
            ax += r * 0.35;
            ay += (arcRnd(ax) - 0.5) * r * 0.7;
            ctx.lineTo(ax, ay);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'ermine': {
        // Royal Serpent — cream regalia with ermine marks and gold trim.
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        const erRnd = (n: number) => { const x = Math.sin(n * 59.3 + segmentIndex * 101.9) * 43758.5453; return x - Math.floor(x); };
        // Ermine marks: dark arrow/diamond with three dots above (heraldic tail)
        const marks = 1 + (segmentIndex % 2);
        for (let m = 0; m < marks; m++) {
          const mx = cx + (erRnd(m * 3.7) - 0.5) * r * 1.1;
          const my = cy + (erRnd(m * 7.3) - 0.5) * r * 1.1;
          const ms = r * 0.16;
          ctx.fillStyle = '#3a2f1a';
          ctx.beginPath();
          ctx.moveTo(mx, my + ms);       // bottom point
          ctx.lineTo(mx + ms * 0.75, my);
          ctx.lineTo(mx, my - ms * 0.6);
          ctx.lineTo(mx - ms * 0.75, my);
          ctx.closePath();
          ctx.fill();
          // Three whisker dots above
          ctx.beginPath();
          for (let d = -1; d <= 1; d++) {
            ctx.moveTo(mx + d * ms * 0.55, my - ms * 1.1);
            ctx.arc(mx + d * ms * 0.55, my - ms * 1.1, ms * 0.22, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        // Gold royal trim on the lit edge
        ctx.strokeStyle = '#ffd76a';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.86, -Math.PI * 0.2, Math.PI * 0.35);
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }

      default:
        ctx.fillStyle = bodyColor;
        ctx.fillRect(region.x, region.y, region.width, region.height);
        break;
    }

    // 3D gradient overlay: lighter top-left, darker bottom-right
    const overlay = ctx.createLinearGradient(region.x, region.y, region.x + region.width, region.y + region.height);
    overlay.addColorStop(0, 'rgba(255,255,255,0.18)');
    overlay.addColorStop(0.45, 'rgba(255,255,255,0)');
    overlay.addColorStop(0.55, 'rgba(0,0,0,0)');
    overlay.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = overlay;
    ctx.fillRect(region.x, region.y, region.width, region.height);

    ctx.restore();
  }

  // ── Epic animation effects (called per frame) ─────────────────────────

  /**
   * Apply an epic animation effect to canvas state before drawing a sprite.
   * Returns cleanup function or void.
   */
  applyEpicEffect(
    ctx: CanvasRenderingContext2D,
    animation: string,
    time: number,
    cx: number,
    cy: number,
    spriteSize: number,
    color: string,
  ): void {
    switch (animation) {
      case 'pulse': {
        const scale = 1 + 0.08 * Math.sin(time * 4);
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);
        break;
      }
      case 'flow': {
        const shift = Math.sin(time * 2) * 0.5 + 0.5;
        ctx.filter = `hue-rotate(${shift * 30}deg) brightness(${1 + shift * 0.15})`;
        break;
      }
      case 'glow': {
        const intensity = 0.3 + 0.2 * Math.sin(time * 3);
        const glowR = spriteSize / 2 + LEGENDARY_GLOW_SIZE;
        const [r, g, b] = hexToRgb(color);
        ctx.save();
        ctx.globalAlpha = intensity;
        const glowGrad = ctx.createRadialGradient(cx, cy, spriteSize / 4, cx, cy, glowR);
        glowGrad.addColorStop(0, `rgba(${r},${g},${b},0.6)`);
        glowGrad.addColorStop(0.5, `rgba(${r},${g},${b},0.2)`);
        glowGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'lava': {
        const cycle = (Math.sin(time * 1.5) + 1) / 2; // 0–1
        const lr = Math.round(lerp(180, 255, cycle));
        const lg = Math.round(lerp(40, 120, cycle));
        const lb = Math.round(lerp(0, 20, cycle));
        ctx.shadowColor = `rgb(${lr},${lg},${lb})`;
        ctx.shadowBlur = 12 + cycle * 8;
        break;
      }
      case 'cyberpulse': {
        const flash = Math.sin(time * 8) > 0.7 ? 0.4 : 0;
        if (flash > 0) {
          ctx.save();
          ctx.globalAlpha = flash;
          ctx.fillStyle = '#00ccff';
          const s = spriteSize / 2 + LEGENDARY_GLOW_SIZE * 0.5;
          ctx.beginPath();
          ctx.arc(cx, cy, s, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        break;
      }
    }
  }

  /** Reset any per-frame canvas state set by applyEpicEffect */
  resetEpicEffect(ctx: CanvasRenderingContext2D): void {
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  // ── Legendary particle emitter ──────────────────────────────────────────

  private lastEmitTime: number = 0;
  private emitAccumulator: number = 0;

  /**
   * Emit trailing particles behind a legendary snake.
   * Returns array of particle descriptors to render.
   */
  emitParticles(
    path: IPathBuffer,
    angle: number,
    time: number,
    config: ParticleEmitterConfig,
  ): Array<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number; radius: number; color: string }> {
    // ── HARDENING (2026-09-05 hotfix) ──
    // This emitter previously had three latent bugs that produced a
    // RangeError "Maximum call stack size exceeded" + permanent lag the first
    // time a legendary skin was worn online (dt was milliseconds-since-page-
    // load on the first call, multiplied by an unclamped rate, then spread
    // into pool.push). None of these are reachable anymore:
    const rawDt = time - this.lastEmitTime;
    this.lastEmitTime = time;
    // (1) First call after mount: lastEmitTime=0, dt = whole page lifetime.
    //     Initialize and skip instead of emitting a page-lifetime burst.
    if (this.lastEmitTime === 0 || rawDt <= 0 || path.length === 0) return [];
    // (2) Clamp dt to at most 100ms (tab background / long frames).
    const dt = Math.min(rawDt, 100);
    // (3) rate is per-SECOND; dt is milliseconds. Convert explicitly.
    this.emitAccumulator += (dt / 1000) * config.rate;
    const count = Math.floor(this.emitAccumulator);
    this.emitAccumulator -= count;
    // (4) Never emit more than a small burst per frame, no matter what.
    const capped = Math.min(count, 6);
    if (capped <= 0) return [];

    const particles: Array<{
      x: number; y: number; vx: number; vy: number;
      life: number; maxLife: number; radius: number; color: string;
    }> = [];

    const headX = path.headX;
    const headY = path.headY;
    const backAngle = angle + Math.PI; // behind the snake

    for (let i = 0; i < capped; i++) {
      const spreadAngle = backAngle + (Math.random() - 0.5) * config.spread;
      const speed = config.speed * (0.5 + Math.random() * 0.5);
      particles.push({
        x: headX + (Math.random() - 0.5) * 6,
        y: headY + (Math.random() - 0.5) * 6,
        vx: Math.cos(spreadAngle) * speed,
        vy: Math.sin(spreadAngle) * speed + config.gravity,
        life: config.lifetime,
        maxLife: config.lifetime,
        radius: config.radius * (0.6 + Math.random() * 0.4),
        color: config.color,
      });
    }

    return particles;
  }

  /** Update and return alive particles from a live particle pool */
  updateParticles(
    liveParticles: Array<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number; radius: number; color: string }>,
    dt: number,
  ): Array<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number; radius: number; color: string }> {
    for (let i = liveParticles.length - 1; i >= 0; i--) {
      const p = liveParticles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        liveParticles.splice(i, 1);
      }
    }
    return liveParticles;
  }
}

// ─── Default particle emitter config per rarity ────────────────────────────

const LEGENDARY_EMITTER_CONFIG: ParticleEmitterConfig = {
  rate: 30,
  speed: 40,
  lifetime: 0.8,
  radius: 3,
  color: '#fbbf24',
  spread: Math.PI * 0.6,
  gravity: -30,
};

export { LEGENDARY_EMITTER_CONFIG };

// ─── 10 Default Skin Assets ─────────────────────────────────────────────────

export const DEFAULT_SKINS: SkinAsset[] = [
  {
    id: 'skin-viper-green',
    name: 'Viper Green',
    rarity: 'common',
    bodyColor: '#22c55e',
    headColor: '#16a34a',
    accentColor: '#4ade80',
    pattern: 'gradient',
    animation: 'none',
  },
  {
    id: 'skin-coral-red',
    name: 'Coral Red',
    rarity: 'common',
    bodyColor: '#ef4444',
    headColor: '#dc2626',
    accentColor: '#fca5a5',
    pattern: 'striped',
    animation: 'none',
  },
  {
    id: 'skin-ocean-blue',
    name: 'Ocean Blue',
    rarity: 'common',
    bodyColor: '#0ea5e9',
    headColor: '#0284c7',
    accentColor: '#7dd3fc',
    pattern: 'spotted',
    animation: 'none',
  },
  {
    id: 'skin-royal-purple',
    name: 'Royal Purple',
    rarity: 'rare',
    bodyColor: '#a855f7',
    headColor: '#9333ea',
    accentColor: '#d8b4fe',
    pattern: 'gradient',
    animation: 'none',
  },
  {
    id: 'skin-golden',
    name: 'Golden',
    rarity: 'rare',
    bodyColor: '#eab308',
    headColor: '#ca8a04',
    accentColor: '#fef08a',
    pattern: 'spiral',
    animation: 'none',
  },
  {
    id: 'skin-shadow',
    name: 'Shadow',
    rarity: 'rare',
    bodyColor: '#374151',
    headColor: '#1f2937',
    accentColor: '#9ca3af',
    pattern: 'striped',
    animation: 'none',
  },
  {
    id: 'skin-neon-pink',
    name: 'Neon Pink',
    rarity: 'epic',
    bodyColor: '#ec4899',
    headColor: '#db2777',
    accentColor: '#f9a8d4',
    pattern: 'pulse',
    animation: 'pulse',
  },
  {
    id: 'skin-arctic',
    name: 'Arctic',
    rarity: 'epic',
    bodyColor: '#67e8f9',
    headColor: '#22d3ee',
    accentColor: '#cffafe',
    pattern: 'gradient',
    animation: 'flow',
  },
  {
    id: 'skin-lava-core',
    name: 'Lava Core',
    rarity: 'epic',
    bodyColor: '#dc2626',
    headColor: '#f97316',
    accentColor: '#fbbf24',
    pattern: 'lava',
    animation: 'lava',
  },
  {
    id: 'skin-cyber-phantom',
    name: 'Cyber Phantom',
    rarity: 'legendary',
    bodyColor: '#06b6d4',
    headColor: '#8b5cf6',
    accentColor: '#22d3ee',
    pattern: 'cyber',
    animation: 'cyberpulse',
    hasParticles: true,
  },
];
