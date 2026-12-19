// ============================================================================
// web-ctx.ts — DOM-canvas-backed NMGfxCtx + NMSpriteFactory (Expo-web export)
// ============================================================================
// The Expo-web export / sandbox preview runs in a REAL browser: sprite caches
// should be plain HTMLCanvasElements (the browser allows hundreds of 2D
// canvases) — react-native-skia-web would back every Surface.MakeOffscreen
// with its own WebGL context and Chrome kills the oldest at ~16 (the
// "white box" bug documented in snake-paints.ts). The game still renders on
// the Skia canvas on web; skia-ctx.ts lazily converts these DOM sprites into
// SkImages on first blit (ensureImageFromWebCanvas), so no WebGL contexts are
// burned per sprite.
//
// This module has NO module-scope DOM access — everything runs inside the
// factory/draw functions, so importing it on native is side-effect free.
// It is nonetheless only LOADED on web via the Platform guard in
// neon-runtime.ts.
// ============================================================================

import type { NMGfxCtx, NMGradient, NMSprite, NMSpriteFactory } from './neon-ctx';
import { registerSkiaSpriteBacking } from './skia-ctx';

// ─── Sprite backing (shared registry — skia-ctx reads it on drawSprite) ─────

interface WebSpriteHandle {
  el: HTMLCanvasElement;
  pxW: number;
  pxH: number;
}

const _spriteHandles = new WeakMap<object, WebSpriteHandle>();

function spriteHandle(sprite: NMSprite): WebSpriteHandle | null {
  return _spriteHandles.get(sprite) ?? null;
}

// ─── Thin DOM pass-through ctx ───────────────────────────────────────────────

class DomGfxCtx implements NMGfxCtx {
  constructor(private readonly _c: CanvasRenderingContext2D) {}

  save(): void { this._c.save(); }
  restore(): void { this._c.restore(); }
  translate(x: number, y: number): void { this._c.translate(x, y); }
  rotate(a: number): void { this._c.rotate(a); }
  scale(x: number, y: number): void { this._c.scale(x, y); }

  beginPath(): void { this._c.beginPath(); }
  closePath(): void { this._c.closePath(); }
  moveTo(x: number, y: number): void { this._c.moveTo(x, y); }
  lineTo(x: number, y: number): void { this._c.lineTo(x, y); }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this._c.quadraticCurveTo(cpx, cpy, x, y);
  }
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void {
    this._c.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
  }
  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void {
    this._c.arc(x, y, r, start, end, !!ccw);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, start: number, end: number, ccw?: boolean): void {
    this._c.ellipse(x, y, rx, ry, rot, start, end, !!ccw);
  }
  rect(x: number, y: number, w: number, h: number): void { this._c.rect(x, y, w, h); }
  roundRect(x: number, y: number, w: number, h: number, r: number | number[]): void {
    // Safari/Firefox without roundRect → fallback to rect (cosmetic loss only
    // in preview paths; the game pipeline never draws roundRects on web).
    const anyCtx = this._c as unknown as {
      roundRect?: (x: number, y: number, w: number, h: number, r: number | number[]) => void;
    };
    if (typeof anyCtx.roundRect === 'function') anyCtx.roundRect(x, y, w, h, r);
    else this._c.rect(x, y, w, h);
  }

  fill(fillRule?: string): void {
    if (fillRule) this._c.fill(fillRule as CanvasFillRule);
    else this._c.fill();
  }
  stroke(): void { this._c.stroke(); }
  clip(fillRule?: string): void {
    if (fillRule) this._c.clip(fillRule as CanvasFillRule);
    else this._c.clip();
  }
  fillRect(x: number, y: number, w: number, h: number): void { this._c.fillRect(x, y, w, h); }
  strokeRect(x: number, y: number, w: number, h: number): void { this._c.strokeRect(x, y, w, h); }
  clearRect(x: number, y: number, w: number, h: number): void { this._c.clearRect(x, y, w, h); }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): NMGradient {
    return this._c.createLinearGradient(x0, y0, x1, y1);
  }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): NMGradient {
    return this._c.createRadialGradient(x0, y0, r0, x1, y1, r1);
  }

  setLineDash(segments: number[] | null): void { this._c.setLineDash(segments ?? []); }
  fillText(text: string, x: number, y: number): void { this._c.fillText(text, x, y); }

  drawSprite(sprite: NMSprite, dx: number, dy: number, dw: number, dh: number,
             sx?: number, sy?: number, sw?: number, sh?: number): void {
    const handle = spriteHandle(sprite);
    if (!handle) return;
    if (sx !== undefined && sy !== undefined && sw !== undefined && sh !== undefined) {
      // Source-rect blit (9-arg drawImage, web-parity): sx/sy/sw/sh are in the
      // sprite's LOGICAL units — scale them into the backing pixel size.
      const kx = handle.pxW / sprite.width;
      const ky = handle.pxH / sprite.height;
      this._c.drawImage(handle.el, sx * kx, sy * ky, sw * kx, sh * ky, dx, dy, dw, dh);
      return;
    }
    // Full-backing blit: (pxW×pxH device px) scaled into the logical dw×dh box
    // under the current transform.
    this._c.drawImage(handle.el, 0, 0, handle.pxW, handle.pxH, dx, dy, dw, dh);
  }

  get fillStyle(): string | NMGradient | NMSprite { return this._c.fillStyle as string | CanvasGradient; }
  set fillStyle(v: string | NMGradient | NMSprite) { this._c.fillStyle = v as string | CanvasGradient; }
  get strokeStyle(): string | NMGradient | NMSprite { return this._c.strokeStyle as string | CanvasGradient; }
  set strokeStyle(v: string | NMGradient | NMSprite) { this._c.strokeStyle = v as string | CanvasGradient; }
  get lineWidth(): number { return this._c.lineWidth; }
  set lineWidth(v: number) { this._c.lineWidth = v; }
  get globalAlpha(): number { return this._c.globalAlpha; }
  set globalAlpha(v: number) { this._c.globalAlpha = v; }
  get lineCap(): string { return this._c.lineCap; }
  set lineCap(v: string) { this._c.lineCap = v as CanvasLineCap; }
  get lineJoin(): string { return this._c.lineJoin; }
  set lineJoin(v: string) { this._c.lineJoin = v as CanvasLineJoin; }
  get globalCompositeOperation(): string { return this._c.globalCompositeOperation; }
  set globalCompositeOperation(v: string) { this._c.globalCompositeOperation = v as GlobalCompositeOperation; }
  get font(): string { return this._c.font; }
  set font(v: string) { this._c.font = v; }
  get textAlign(): string { return this._c.textAlign; }
  set textAlign(v: string) { this._c.textAlign = v as CanvasTextAlign; }
  get textBaseline(): string { return this._c.textBaseline; }
  set textBaseline(v: string) { this._c.textBaseline = v as CanvasTextBaseline; }

  // ── Shadows: intentionally swallowed ──
  // The neon engine feature-detects shadows (`'shadowColor' in t`). Defining
  // the properties here keeps that detection happy while NEVER applying them
  // to the real 2D context: in software-rasterized browsers (headless/
  // SwiftShader) hundreds of shadowed strokes per frame per shop card starve
  // the raster process and hang the renderer tab. GPU browsers lose nothing
  // that matters at thumbnail size, and in-game rendering (Skia pipeline)
  // keeps full shadow parity.
  shadowColor: string = 'transparent';
  shadowBlur: number = 0;
}

// ─── Factory ─────────────────────────────────────────────────────────────────

function devicePixelScale(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(window.devicePixelRatio || 1, 2);
}

/** DOM-canvas sprite factory — mirrors the browser preview exactly. */
export function createWebSpriteFactory(): NMSpriteFactory {
  return {
    createSurface(w: number, h: number): { ctx: NMGfxCtx; finish(): NMSprite } {
      const width = Math.max(1, Math.round(w));
      const height = Math.max(1, Math.round(h));
      const scale = devicePixelScale();
      const pw = Math.max(1, Math.round(width * scale));
      const ph = Math.max(1, Math.round(height * scale));
      const el = document.createElement('canvas');
      el.width = pw;
      el.height = ph;
      const c2d = el.getContext('2d');
      if (!c2d) throw new Error('[web-ctx] 2d context unavailable');
      if (scale !== 1) c2d.scale(scale, scale);
      const ctx = new DomGfxCtx(c2d);
      return {
        ctx,
        finish(): NMSprite {
          const sprite: NMSprite = { width, height };
          _spriteHandles.set(sprite, { el, pxW: pw, pxH: ph });
          // Also register in the Skia-side registry so SkiaGfxCtx.drawSprite
          // can lazily convert this sprite into an SkImage on first blit.
          registerSkiaSpriteBacking(sprite, { image: null, webCanvas: el, pxW: pw, pxH: ph });
          return sprite;
        },
      };
    },
  };
}

/** Wrap a real browser 2D context in the NMGfxCtx contract. */
export function createDomGfxCtx(c2d: CanvasRenderingContext2D): NMGfxCtx {
  return new DomGfxCtx(c2d);
}

/** Internal: the DOM canvas behind a web sprite (for preview → SkImage). */
export function getWebSpriteCanvas(sprite: NMSprite): HTMLCanvasElement | null {
  return spriteHandle(sprite)?.el ?? null;
}
