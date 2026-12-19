// ============================================================================
// neon-preview.ts — Neon Serpents shop/profile preview renderer (S2)
// ============================================================================
// THE ONLY neon-rendering surface the shop UI (S3) consumes. Thin wrapper
// over S1's drawNeonSnake that reproduces the web GameSnakePreview card math
// 1:1 (venom-arena-client/src/components/panels/cosmetics/
// game-snake-preview.tsx :317-365 — the web NeonSkinCard mounts it with
// width=320 height=80 scale=0.8 economy):
//
//   t        = nowMs·0.004·(speed/1.2) + (|hash(skinId)| % 97)·0.13
//   r        = max(8, min(23, height·(economy ? 0.165 : 0.145)·scale))
//   sp       = r·0.55
//   count    = clamp(14, 44, floor(width·0.72 / sp))
//   headX    = width·0.82;  cy = height·0.5
//   maxAmp   = max(4, min(height·0.24, height·0.5 − r − 4))
//   seg[i]   = (headX − i·sp,  cy + sin(t − i·0.3)·min(maxAmp, r·(0.35+i·0.03)))
//   headAng  = atan2(y0−y1, x0−x1);  look = sin(t·1.4)·0.8
//   bg       = economy ? flat #0e0e14 : radial #111118→#0a0a0f + 40px grid
//
// API:
//   • drawNeonSkinPreviewToSurface(...) — NATIVE (async) → SkImage for
//     <Image image={...}> / <Picture>. On the web export it routes through
//     the DOM sprite factory and converts once to an SkImage (no WebGL
//     context churn — see skia-ctx.ts ensureImageFromWebCanvas).
//   • drawNeonSkinPreviewToCanvas(...)  — WEB EXPORT: draws into a real
//     <canvas> 2D context (mirrors GameSnakePreview's dpr handling).
// ============================================================================

import { Platform } from 'react-native';
import type { SkImage } from '@shopify/react-native-skia';
import type { NMGfxCtx, NMSprite } from './neon-ctx';
import { getNMSpriteFactory } from './neon-ctx';
import { getNeonSkin, drawNeonSnake, type NeonSkinDef } from './neon-serpents';
import { installNeonSpriteFactory, getNeonGfxCtxForSkia, getNeonGfxCtxForDom2d, neonPreviewSpriteToImage } from './neon-runtime';
import { getSkImageFromSprite } from './skia-ctx';

export interface NeonPreviewOpts {
  /** boost visuals (cards pass false — web parity) */
  boosting?: boolean;
  /** eye look override (default: web's sin(t·1.4)·0.8 idle look) */
  look?: number;
  /** head angle override in radians (default: coil tangent) */
  facing?: number;
  /** shop card thumbnail style — flat bg + highQuality:false (web `economy`) */
  economy?: boolean;
  /** web GameSnakePreview `scale` (NeonSkinCard passes 0.8; default 1) */
  scale?: number;
  /** web GameSnakePreview `speed` (NeonSkinCard passes 1.2; default 1.2) */
  speed?: number;
  /** paint the web card background (default true; false → transparent) */
  background?: boolean;
}

// ─── Scratch coil buffers (grown on demand, reused across cards/frames) ──────

let _prevSegX = new Float64Array(64);
let _prevSegY = new Float64Array(64);

/** Last good LOGICAL size per preview canvas (clientWidth can be 0 while the
 *  element awaits layout — falling back to canvas.width would DPR-double
 *  every frame until the tab dies). */
const _logicalSize = new WeakMap<HTMLCanvasElement, { w: number; h: number }>();

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return h;
}

/**
 * Shared renderer: background + synthetic coil + drawNeonSnake.
 * `skin` may be null (unknown id) — the background still paints so unknown
 * shop ids show a proper dark card instead of garbage.
 */
export function renderNeonSkinPreviewInto(
  ctx: NMGfxCtx,
  skin: NeonSkinDef | null,
  width: number,
  height: number,
  nowMs: number,
  opts?: NeonPreviewOpts,
): void {
  const economy = opts?.economy ?? false;
  const scale = opts?.scale ?? 1;
  const speed = opts?.speed ?? 1.2;

  // ── Background (web GameSnakePreview drawFrame :296-315) ──
  ctx.clearRect(0, 0, width, height);
  if (opts?.background !== false) {
    if (economy) {
      ctx.fillStyle = '#0e0e14';
      ctx.fillRect(0, 0, width, height);
    } else {
      const bg = ctx.createRadialGradient(
        width / 2,
        height / 2,
        0,
        width / 2,
        height / 2,
        width * 0.6,
      );
      bg.addColorStop(0, '#111118');
      bg.addColorStop(1, '#0a0a0f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(255,255,255,0.03)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < width; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 0; gy < height; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }
    }
  }

  if (!skin) return;

  // ── Coil (web :317-346) ──
  const seedKey = typeof (skin as { id?: string }).id === 'string' ? (skin.id as string) : 'neon';
  const t = nowMs * 0.004 * (speed / 1.2) + (Math.abs(hashString(seedKey)) % 97) * 0.13;
  const previewR = Math.max(8, Math.min(23, height * (economy ? 0.165 : 0.145) * scale));
  const sp = previewR * 0.55;
  const totalN = Math.min(44, Math.max(14, Math.floor((width * 0.72) / sp)));

  if (_prevSegX.length < totalN) {
    _prevSegX = new Float64Array(totalN + 16);
    _prevSegY = new Float64Array(totalN + 16);
  }

  const waveHeadX = width * 0.82;
  const cy = height * 0.5;
  const maxAmp = Math.max(4, Math.min(height * 0.24, height * 0.5 - previewR - 4));
  for (let i = 0; i < totalN; i++) {
    const amp = Math.min(maxAmp, previewR * (0.35 + i * 0.03));
    _prevSegX[i] = waveHeadX - i * sp;
    _prevSegY[i] = cy + Math.sin(t - i * 0.3) * amp;
  }

  const coilHeadAngle = Math.atan2(
    _prevSegY[0]! - _prevSegY[1]!,
    _prevSegX[0]! - _prevSegX[1]!,
  );

  drawNeonSnake(ctx, {
    segsX: _prevSegX,
    segsY: _prevSegY,
    count: totalN,
    r: previewR,
    headAngle: opts?.facing ?? coilHeadAngle,
    look: opts?.look ?? Math.sin(t * 1.4) * 0.8,
    boosting: opts?.boosting ?? false,
    phase: nowMs * 0.015,
    timeSec: nowMs * 0.001,
    highQuality: !economy,
    bounds: { x0: -40, y0: -40, x1: width + 40, y1: height + 40 },
    skin,
    st: skin.st,
  });
}

// ─── Skin id → def resolution ────────────────────────────────────────────────

function resolveNeonPreviewSkin(skin: string | NeonSkinDef): NeonSkinDef | null {
  if (typeof skin === 'string') return getNeonSkin(skin) ?? null;
  return skin;
}

// ─── Native (and web-export fallback): SkImage snapshot ─────────────────────

/**
 * Render the preview OFFSCREEN and return the SkImage snapshot for
 * <Image image={...}>. Null when the sprite factory is unavailable or the
 * surface allocation failed.
 */
export async function drawNeonSkinPreviewToSurface(
  skin: string | NeonSkinDef,
  width: number,
  height: number,
  t?: number,
  opts?: NeonPreviewOpts,
): Promise<SkImage | null> {
  installNeonSpriteFactory();
  const factory = getNMSpriteFactory();
  if (!factory) return null;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const nowMs = t ?? Date.now();

  if (Platform.OS === 'web') {
    // Web export: DOM-canvas surface (Chrome's ~16 WebGL context cap makes
    // Surface.MakeOffscreen sprites unusable — snake-paints.ts white-box bug).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createWebSpriteFactory } = require('./web-ctx') as {
      createWebSpriteFactory(): { createSurface(w: number, h: number): { ctx: NMGfxCtx; finish(): NMSprite } };
    };
    const surf = createWebSpriteFactory().createSurface(w, h);
    renderNeonSkinPreviewInto(surf.ctx, resolveNeonPreviewSkin(skin), w, h, nowMs, opts);
    const sprite = surf.finish();
    return getSkImageFromSprite(sprite);
  }

  const surf = factory.createSurface(w, h);
  renderNeonSkinPreviewInto(surf.ctx, resolveNeonPreviewSkin(skin), w, h, nowMs, opts);
  const sprite = surf.finish();
  return neonPreviewSpriteToImage(sprite);
}

// ─── Web export: draw into a real <canvas> ───────────────────────────────────

/**
 * Draw the preview onto a DOM <canvas> (web export / sandbox preview).
 * Mirrors GameSnakePreview: economy cards render at dpr 1, hero previews at
 * min(devicePixelRatio, 2), with setTransform-based logical scaling.
 */
export function drawNeonSkinPreviewToCanvas(
  canvas: HTMLCanvasElement,
  skin: string | NeonSkinDef,
  t?: number,
  opts?: NeonPreviewOpts,
): void {
  const width = Math.max(1, Math.round(canvas.clientWidth || canvas.width || 320));
  const height = Math.max(1, Math.round(canvas.clientHeight || canvas.height || 80));
  const economy = opts?.economy ?? false;
  const dpr = economy ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const c2d = canvas.getContext('2d');
  if (!c2d) return;
  c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = getNeonGfxCtxForDom2d(c2d);
  renderNeonSkinPreviewInto(g, resolveNeonPreviewSkin(skin), width, height, t ?? Date.now(), opts);
}

// Re-exports for S3 convenience (single import site).
export { getNeonGfxCtxForSkia };
