// ============================================================================
// Camera — SHARED — used by both offline and online modes.
// ============================================================================
// Position: INTERPOLATED between physics ticks using tick fraction (alpha).
//   P0: camera.x = prevHead + (currentHead - prevHead) * alpha
//   This makes the camera move smoothly on EVERY render frame, regardless of
//   display refresh rate (60/120/144Hz) or frame timing jitter.
//   Combined with P1 (smoothed brake factor), speed variation is eliminated.
//
// Zoom: FULLY quantized target (score brackets, bodyRadius from quantized score)
//   + fast lerp + deadzone + 0.001 quantization after lerp.
// ============================================================================

import type { Camera, Snake, Viewport } from './types';
import {
  CAMERA_BASE_ZOOM, CAMERA_ZOOM_LERP,
  computeCameraZoomForScore,
} from './config';

// Camera zoom lerp factor imported from config.ts (0.015).
// Previously defined locally as 0.15 (10× too fast), causing visible zoom jitter.
// 0.015 → 90% convergence in ~153 frames (2.55s at 60fps) — smooth zoom transitions.
//
// Task 35 Fix 1: the zoom TARGET formula (score → quantized zoom) now lives in
// config.ts as computeCameraZoomForScore() — shared with the online game server
// so the server can size each player's food snapshot radius to their real
// viewport. The bracket constant (200) also moved to config.ts.

/** Deadzone for zoom snap — eliminates residual sub-pixel drift. */
const ZOOM_DEADZONE = 0.005;

/** P0 + P2: Update camera using interpolated head position.
 *  camera.x/y = prevHead + (currentHead - prevHead) * alpha
 *  This is DIRECT (no lerp) — the interpolation IS the smoothing.
 *  alpha = accumulator / tickMs = how far we are toward the next tick.
 *  Result: camera moves smoothly on every render frame. */
export function updateCameraInterpolated(
  camera: Camera, snake: Snake, canvasWidth: number, canvasHeight: number, alpha: number,
  _smoothFilterMs?: number, _frameElapsedMs?: number,
): void {
  if (snake.path.length === 0) return;

  // P0: Interpolated position — smooth on every render frame
  const curX = snake.path.headX;
  const curY = snake.path.headY;
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : curX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : curY;
  const targetX = safePrevX + (curX - safePrevX) * alpha;
  const targetY = safePrevY + (curY - safePrevY) * alpha;

  // Smooth Neon Serpents camera follow paired with tick interpolation
  camera.x = targetX;
  camera.y = targetY;

  // Neon Serpents viewport-scaled zoom: clamp(min(W,H)/760, 0.55, 1.25) / (1 + sqrt(m)/50)
  const targetZoom = computeCameraZoomForScore(snake.score, canvasWidth, canvasHeight);

  const zoomDelta = targetZoom - camera.zoom;
  if (Math.abs(zoomDelta) < ZOOM_DEADZONE) {
    camera.zoom = targetZoom;
  } else {
    camera.zoom += zoomDelta * CAMERA_ZOOM_LERP;
  }
  camera.zoom = Math.round(camera.zoom * 1000) / 1000;
}

/** Compute the viewport bounds in world coordinates for culling */
export function getViewport(camera: Camera, canvasWidth: number, canvasHeight: number): Viewport {
  const halfW = (canvasWidth / 2) / camera.zoom;
  const halfH = (canvasHeight / 2) / camera.zoom;

  return {
    left: camera.x - halfW,
    top: camera.y - halfH,
    right: camera.x + halfW,
    bottom: camera.y + halfH,
    width: canvasWidth,
    height: canvasHeight,
  };
}

/** Create a new camera at a given position */
export function createCamera(x: number, y: number): Camera {
  return { x, y, zoom: CAMERA_BASE_ZOOM };
}

/** Convert world coordinates to screen coordinates */
export function worldToScreen(
  wx: number, wy: number, camera: Camera, cw: number, ch: number,
): { x: number; y: number } {
  return { x: (wx - camera.x) * camera.zoom + cw / 2, y: (wy - camera.y) * camera.zoom + ch / 2 };
}

// ─── ZERO-ALLOCATION RENDER HELPERS ──────────────────────────────────────
// Pre-computed transform constants for batch rendering.
// Instead of calling worldToScreen() per segment (allocates {x,y} object),
// compute these once per frame and use simple multiply-add inline.
// This eliminates ~5000-7000 object allocations per frame → no GC stutter.

/** Pre-computed camera transform state for inline world-to-screen conversion. */
export interface CamTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

/** Compute transform constants once per frame. */
export function computeCamTransform(camera: Camera, cw: number, ch: number): CamTransform {
  return {
    zoom: camera.zoom,
    offsetX: camera.x * camera.zoom - cw / 2,
    offsetY: camera.y * camera.zoom - ch / 2,
  };
}

/** Inline world→screen X (exact, no allocation). */
export function w2sX(wx: number, ct: CamTransform): number {
  return wx * ct.zoom - ct.offsetX;
}

/** Inline world→screen Y (exact, no allocation). */
export function w2sY(wy: number, ct: CamTransform): number {
  return wy * ct.zoom - ct.offsetY;
}
