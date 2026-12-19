// ============================================================================
// Extraction — SHARED extraction ring logic for both offline and online modes.
//
// The extraction ring is a 3-second hold-to-extract mechanic (press E / right click).
// It renders a progress ring on the snake head. Moving during extraction resets it.
// When complete (100%), it calls onExit to leave the arena.
//
// Editing this file changes extraction behavior for BOTH modes at once.
// ============================================================================

import type { Snake, Camera, Viewport } from './types';
import { nowMs } from './now';

// ─── Extraction State ──────────────────────────────────────────────────────

/** Mutable state for extraction progress tracking */
export interface ExtractionState {
  /** Whether extraction is currently active (E held, not dead) */
  active: boolean;
  /** Progress from 0.0 to 1.0 */
  progress: number;
  /** Last target angle when extraction started/last reset */
  lastAngle: number;
  /** Guard: once extraction completes, it can never restart */
  completed: boolean;
  /** FIX EXTRACT-STABLE: timestamp since the angle first exceeded the
   *  threshold (debounce window). undefined = angle is within tolerance. */
  resetPendingSince?: number;
}

/** Create a fresh extraction state */
export function createExtractionState(): ExtractionState {
  return { active: false, progress: 0, lastAngle: 0, completed: false };
}

/** Duration of extraction in milliseconds */
const EXTRACTION_DURATION_MS = 3000;

/** Maximum angle delta (radians) before extraction progress resets.
 *  FIX EXTRACT-STABLE: was 0.05 rad (≈2.9°) — tighter than real input device
 *  noise. Touch-joystick tremor (1-2px at 20-40px radius) and mouse drift
 *  near the screen center exceed 2.9° constantly, so the ring kept snapping
 *  back to 0% and refilling ("moving front and back"). 0.12 keeps normal
 *  input noise from resetting the ring; a real course change (>≈7°) still
 *  resets it. See EXTRACT_SERVER_TOLERANCE below for the server-side window
 *  this must stay compatible with. */
const EXTRACTION_ANGLE_THRESHOLD = 0.12;

/** FIX EXTRACT-TOLERANCE-SYNC (P2): the server (game-server/index.ts
 *  handlePlayerExtraction) validates the hold window against its OWN
 *  EXTRACT_ANGLE_TOLERANCE = 0.35 rad, measured per sample against the
 *  window's FINAL angle. The client's 250ms reset debounce below forgives
 *  sub-250ms course excursions — including flicks FAR beyond 0.35 rad — so
 *  the client ring could complete and the server then REJECT the very same
 *  window ("Extraction failed" after a finished ring). Any excursion beyond
 *  the server tolerance now resets the ring IMMEDIATELY (no debounce); only
 *  the tremor band [0.12, 0.35] keeps the grace window. */
const EXTRACT_SERVER_TOLERANCE = 0.35;

/** FIX EXTRACT-STABLE: the angle must exceed the threshold CONTINUOUSLY for
 *  this long before progress resets. Transient tremor spikes self-cancel in
 *  well under 250ms, so they no longer jerk the ring backwards; an actual
 *  steering change persists and resets immediately after the grace window. */
const EXTRACTION_RESET_DEBOUNCE_MS = 250;

// ─── Extraction Progress Update ───────────────────────────────────────────

/**
 * Update extraction progress based on input state.
 * Returns true when extraction completes (progress reaches 100%).
 *
 * @param state   - Mutable extraction state (typically stored in a ref)
 * @param isExtracting - Whether E/right-click is held
 * @param isDead - Whether the player is dead
 * @param courseAngle - The snake's CURRENT ACTUAL heading (post-turn-rate
 *   smoothing). FIX EXTRACT-JITTER: callers previously passed the raw
 *   mouse-derived target angle. While the camera catches up after frame
 *   drops, a stationary mouse near the screen center wobbles that raw angle
 *   past the threshold, resetting the ring — progress "kept moving front and
 *   back". The smoothed heading absorbs input tremor by construction (the
 *   snake physically cannot turn faster than the turn-rate limit), so the
 *   ring now only resets on a REAL course change, and it measures the same
 *   physical quantity the server validates (its own snake.angle samples).
 * @param frameElapsed - Milliseconds since last frame
 * @param onExit  - Callback when extraction completes (100%)
 * @returns true if extraction just completed this frame
 */
export function updateExtractionProgress(
  state: ExtractionState,
  isExtracting: boolean,
  isDead: boolean,
  courseAngle: number,
  frameElapsed: number,
  onExit?: () => void,
): boolean {
  // Once extraction completes, never allow it to restart
  if (state.completed) return false;

  if (isExtracting && !isDead) {
    if (!state.active) {
      state.active = true;
      state.progress = 0;
      state.lastAngle = courseAngle;
    }
    const angleDelta = Math.abs(courseAngle - state.lastAngle);
    const wrappedDelta = Math.min(angleDelta, Math.PI * 2 - angleDelta);
    if (wrappedDelta > EXTRACTION_ANGLE_THRESHOLD) {
      // Player moved — reset progress (debounced: transient input tremor
      // below EXTRACTION_RESET_DEBOUNCE_MS doesn't jerk the ring backwards).
      // lastAngle re-locks AFTER the debounce confirms a real course change.
      // FIX EXTRACT-TOLERANCE-SYNC: an excursion beyond the SERVER's own
      // tolerance (0.35 rad) resets IMMEDIATELY — the old debounce forgave
      // sub-250ms flicks far past 0.35 rad, so the client ring could complete
      // and the server reject the same window ("Extraction failed" after a
      // finished ring). Only the tremor band [0.12, 0.35] keeps the grace.
      if (wrappedDelta > EXTRACT_SERVER_TOLERANCE) {
        state.progress = 0;
        state.lastAngle = courseAngle;
        state.resetPendingSince = undefined;
      } else if (state.resetPendingSince === undefined) {
        state.resetPendingSince = nowMs();
      } else if (nowMs() - state.resetPendingSince >= EXTRACTION_RESET_DEBOUNCE_MS) {
        state.progress = 0;
        state.lastAngle = courseAngle;
        state.resetPendingSince = undefined;
      }
    } else {
      state.resetPendingSince = undefined;
      // Accumulate progress
      state.progress += frameElapsed / EXTRACTION_DURATION_MS;
      if (state.progress >= 1.0) {
        state.progress = 0;
        state.active = false;
        state.completed = true;
        if (onExit) onExit();
        return true;
      }
    }
  } else {
    // Not extracting — reset
    state.active = false;
    state.progress = 0;
    state.resetPendingSince = undefined;
  }
  return false;
}

// ─── Extraction Ring Renderer ─────────────────────────────────────────────

/**
 * Draw the extraction progress ring on the snake's head.
 * White → Green color transition as progress increases.
 *
 * FIX EXTRACT-SHAKE: the ring previously anchored to the RAW tick head
 * (path.headX/Y) while the snake BODY renders at the interpolated position
 * (prevHead → head lerp + extrapolation, see render-snake-atlas). The ring
 * therefore lagged the visible head by up to one tick (3px+) and wobbled
 * against it on every frame — the "ring shakes / distorted" report. The
 * opts.alpha mirror of the renderer's interpolation pins the ring to the
 * exact visible head position.
 */
/**
 * Shared extraction progress ring + large high-contrast percentage label.
 * Scales ring radius, stroke thickness, and typography with snake size
 * (`bodyRadius * zoom`) while enforcing clear minimum screen sizes so both
 * the extractor and nearby players can read it even when zoomed out.
 *
 * NATIVE NOTE: this is the canvas reference implementation — the Skia
 * renderer ports these exact metrics (ringRadius/ringWidth/color ramp/
 * typography) to drawExtractRing in SkiaOfflineRenderer.
 */
export function drawExtractRingGraphic(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  bodyRadius: number,
  zoom: number,
  progress: number,
  isSelf = true,
): void {
  const safeR = Number.isFinite(bodyRadius) && bodyRadius > 0 ? bodyRadius : 9;
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const headScrR = Math.max(10, safeR * safeZoom);
  const ringRadius = Math.max(28, headScrR * 1.65 + 14);
  const ringWidth = Math.max(6, Math.min(18, headScrR * 0.42 + 4));
  const clampedProgress = Math.max(0, Math.min(1, progress));

  ctx.save();

  // Heavy dark outer backing track for crisp contrast on dark/light backgrounds
  ctx.beginPath();
  ctx.arc(sx, sy, ringRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.lineWidth = ringWidth + 4;
  ctx.stroke();

  // Subtle base ring
  ctx.beginPath();
  ctx.arc(sx, sy, ringRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = ringWidth;
  ctx.stroke();

  // Progress arc: bright cyan-white → vibrant neon emerald as extraction completes
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + clampedProgress * Math.PI * 2;
  const r = Math.round(180 * (1 - clampedProgress) + 34 * clampedProgress);
  const g = Math.round(255 * (1 - clampedProgress) + 235 * clampedProgress);
  const b = Math.round(255 * (1 - clampedProgress) + 110 * clampedProgress);
  const arcColor = `rgb(${r}, ${g}, ${b})`;

  ctx.beginPath();
  ctx.arc(sx, sy, ringRadius, startAngle, endAngle);
  ctx.strokeStyle = arcColor;
  ctx.lineWidth = ringWidth;
  ctx.lineCap = 'round';
  ctx.shadowColor = arcColor;
  ctx.shadowBlur = Math.max(8, ringWidth * 1.4);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineCap = 'butt';

  // Big bold readable percentage number above the ring (never shrinks into oblivion)
  const pct = Math.min(100, Math.max(0, Math.floor(clampedProgress * 100)));
  const fontPx = Math.round(Math.max(20, Math.min(36, 16 + headScrR * 0.55)));
  const label = isSelf ? `${pct}%` : `EXTRACTING ${pct}%`;
  const textY = sy - ringRadius - ringWidth * 0.5 - Math.max(12, fontPx * 0.65);

  ctx.font = `900 ${fontPx}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, Math.round(fontPx * 0.24));
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
  ctx.strokeText(label, sx, textY);
  ctx.fillStyle = isSelf ? '#ffffff' : '#4ade80';
  ctx.fillText(label, sx, textY);

  ctx.restore();
}

export function drawExtractRing(
  ctx: CanvasRenderingContext2D,
  snake: Snake,
  camera: Camera,
  viewport: Viewport,
  progress: number,
  opts?: { alpha?: number },
): void {
  const alpha = opts?.alpha ?? 1;
  const prevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : snake.path.headX;
  const prevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : snake.path.headY;
  const hx = prevX + (snake.path.headX - prevX) * alpha + (snake.extrapX || 0);
  const hy = prevY + (snake.path.headY - prevY) * alpha + (snake.extrapY || 0);
  const sx = (hx - camera.x) * camera.zoom + viewport.width / 2;
  const sy = (hy - camera.y) * camera.zoom + viewport.height / 2;

  drawExtractRingGraphic(ctx, sx, sy, snake.bodyRadius, camera.zoom, progress, true);
}
