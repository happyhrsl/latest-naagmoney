// ============================================================================
// camera.ts — 1:1 port of the web client's camera (interpolation + zoom)
// ============================================================================
// Position: INTERPOLATED between snapshots using alpha (tick fraction).
// Zoom: PHASE-3 — dt-scaled exponential smoothing (no deadzone snap, no
// 0.001 quantize — both produced device-dependent micro-steps at screen
// scale that read as camera shake).

import type { Camera, Snake, Viewport } from './types';
import { CAMERA_BASE_ZOOM, computeCameraZoomForScore } from './config';

// PHASE-3: exponential smoothing time constant (~63% per 250ms — settles in
// ~0.75s, identical feel at 60/90/120Hz). Lockstep with venom-arena-client
// camera.ts + the app's offline/camera.ts.
const ZOOM_TAU_MS = 250;

export function updateCameraInterpolated(
  camera: Camera,
  snake: Snake,
  _canvasWidth: number,
  _canvasHeight: number,
  alpha: number,
  smoothFilterMs?: number,
  frameElapsedMs?: number,
): void {
  if (snake.path.length === 0) return;

  const curX = snake.path.headX;
  const curY = snake.path.headY;
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : curX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : curY;
  const targetX = safePrevX + (curX - safePrevX) * alpha;
  const targetY = safePrevY + (curY - safePrevY) * alpha;

  camera.x = targetX;
  camera.y = targetY;

  const targetZoom = computeCameraZoomForScore(snake.score);
  const zoomDelta = targetZoom - camera.zoom;
  const dtMs = frameElapsedMs !== undefined && frameElapsedMs > 0 ? Math.min(frameElapsedMs, 100) : 1000 / 60;
  const kZoom = 1 - Math.exp(-dtMs / ZOOM_TAU_MS);
  camera.zoom += zoomDelta * kZoom;
}

export function getViewport(camera: Camera, canvasWidth: number, canvasHeight: number): Viewport {
  const halfW = canvasWidth / 2 / camera.zoom;
  const halfH = canvasHeight / 2 / camera.zoom;
  return {
    left: camera.x - halfW,
    top: camera.y - halfH,
    right: camera.x + halfW,
    bottom: camera.y + halfH,
    width: canvasWidth,
    height: canvasHeight,
  };
}

export function createCamera(x: number, y: number): Camera {
  return { x, y, zoom: CAMERA_BASE_ZOOM };
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: Camera,
  cw: number,
  ch: number,
): { x: number; y: number } {
  return {
    x: ((wx - camera.x) * camera.zoom) + cw / 2,
    y: ((wy - camera.y) * camera.zoom) + ch / 2,
  };
}

// ─── ZERO-ALLOCATION RENDER HELPERS ──────────────────────────────────────────

export interface CamTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export function computeCamTransform(camera: Camera, cw: number, ch: number): CamTransform {
  return {
    zoom: camera.zoom,
    offsetX: camera.x * camera.zoom - cw / 2,
    offsetY: camera.y * camera.zoom - ch / 2,
  };
}

export function w2sX(wx: number, ct: CamTransform): number {
  return wx * ct.zoom - ct.offsetX;
}

export function w2sY(wy: number, ct: CamTransform): number {
  return wy * ct.zoom - ct.offsetY;
}
