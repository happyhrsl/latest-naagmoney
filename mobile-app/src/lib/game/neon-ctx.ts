// ============================================================================
// Neon Serpents — platform seam (FROZEN CONTRACT).
//
// Hermes (React Native) has no DOM: no document, no HTMLCanvasElement, no
// CanvasRenderingContext2D. Every canvas operation in the ported Neon
// Serpents engine (neon-serpents.ts, neon-serpents-premium.ts,
// neon-serpents-catalog.ts) goes through the NMGfxCtx interface below, and
// every sprite is produced by the NMSpriteFactory that the platform layer
// installs at boot (native: Skia surface snapshots; web export: DOM canvas).
//
// The engine never touches this module's platform implementation — it only
// calls getNMSpriteFactory() lazily INSIDE draw calls (never at module
// evaluation) and draws through NMGfxCtx. Do not add API here without
// updating the frozen contract: the surface below is exactly the API the
// ported engine uses (measured from the web source).
// ============================================================================

// Gradient handle (addColorStop like canvas gradients)
export interface NMGradient { addColorStop(offset: number, color: string): void; }
// A sprite created by the platform factory (web: HTMLCanvasElement wrapper; native: Skia surface snapshot). The engine treats it as opaque; platform draws it via ctx.drawSprite.
export interface NMSprite { width: number; height: number; }
// Minimal canvas-2D-like context covering EXACTLY the API surface the engine uses
// (measured from the web source): fillStyle, fillRect, lineTo, beginPath, moveTo,
// save, restore, lineWidth, stroke, strokeStyle, fill, arc, rotate, globalAlpha,
// quadraticCurveTo, closePath, translate, lineCap, scale, bezierCurveTo, ellipse,
// clip, drawImage, lineJoin, createRadialGradient, createLinearGradient,
// globalCompositeOperation, font, rect, setLineDash, fillText, textBaseline,
// textAlign, strokeRect, roundRect, clearRect.
export type NMCompositeOp = 'source-over' | 'lighter' | 'multiply' | 'screen' | 'overlay' | 'destination-out' | string;
export type NMCapJoin = 'butt' | 'round' | 'square' | 'bevel' | 'miter' | string;
export interface NMGfxCtx {
  save(): void; restore(): void;
  translate(x: number, y: number): void; rotate(a: number): void; scale(x: number, y: number): void;
  beginPath(): void; closePath(): void;
  moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  rect(x: number, y: number, w: number, h: number): void;
  roundRect(x: number, y: number, w: number, h: number, r: number | number[]): void;
  fill(fillRule?: string): void; stroke(): void;
  clip(fillRule?: string): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): NMGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): NMGradient;
  setLineDash(segments: number[] | null): void;
  fillText(text: string, x: number, y: number): void;
  drawSprite(sprite: NMSprite, dx: number, dy: number, dw: number, dh: number,
             sx?: number, sy?: number, sw?: number, sh?: number): void;
  // state
  fillStyle: string | NMGradient | NMSprite;
  strokeStyle: string | NMGradient | NMSprite;
  lineWidth: number; globalAlpha: number;
  lineCap: NMCapJoin; lineJoin: NMCapJoin;
  globalCompositeOperation: NMCompositeOp;
  font: string; textAlign: string; textBaseline: string;
}
// Factory the platform layer installs at boot (native: Skia; web export: DOM canvas).
// Engine calls it LAZILY inside draw calls to create sprite canvases (web parity).
export interface NMSpriteFactory {
  createSurface(w: number, h: number): { ctx: NMGfxCtx; finish(): NMSprite };
}
let _factory: NMSpriteFactory | null = null;
export function setNMSpriteFactory(f: NMSpriteFactory | null): void { _factory = f; }
export function getNMSpriteFactory(): NMSpriteFactory | null { return _factory; }
