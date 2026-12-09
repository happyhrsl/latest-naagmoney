// ============================================================================
// responsive-eyes.ts — VERBATIM copy of the website's drawResponsiveEyes
// (venom-arena-client/src/components/game/render-snake-atlas.tsx:2028-2213
// + the pupilSmoothMap module state at :448). Kept byte-identical so the
// shop previews' blink/pupil behavior matches gameplay exactly.
// DO NOT hand-edit — if the website changes, re-copy.
// ============================================================================

const pupilSmoothMap: Map<string, { shiftX: number; shiftY: number; prevAngle: number; angleReady: boolean; smoothAngle: number; prevSmoothAngle: number }> = new Map();

export function drawResponsiveEyes(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  moveAngle: number,
  targetAngle: number,
  headRadius: number,
  boosting: boolean,
  snakeId: string,
  time?: number,
): void {
  // Eye positioning — on the face of the snake
  const eyeOffset = headRadius * 0.42;
  const eyeRadius = headRadius * 0.38;
  let pupilRadius = eyeRadius * 0.52;
  const maxShift = eyeRadius * 0.85;

  // ── SMOOTHING STATE (per-snake, keyed by snake ID) ──
  let smooth = pupilSmoothMap.get(snakeId);
  if (!smooth) {
    smooth = { shiftX: 0, shiftY: 0, prevAngle: moveAngle, angleReady: false, smoothAngle: moveAngle, prevSmoothAngle: moveAngle };
    pupilSmoothMap.set(snakeId, smooth);
  }

  // FIX 3: Per-frame smoothed angle — eliminates tick-only angle jumps.
  // snake.angle only updates on physics ticks; this lerp gives a continuous
  // angle every render frame so the eyes don't freeze between ticks.
  let angDiff = moveAngle - smooth.smoothAngle;
  while (angDiff > Math.PI) angDiff -= 2 * Math.PI;
  while (angDiff < -Math.PI) angDiff += 2 * Math.PI;
  smooth.smoothAngle += angDiff * 0.35;
  const smoothMoveAngle = smooth.smoothAngle;
  const perpAngle = smoothMoveAngle + Math.PI / 2;
  const eyeForward = headRadius * 0.32;
  // FIX #16: Prune stale entries without array allocation.
  // Iterate and delete first entries until under limit.
  if (pupilSmoothMap.size > 50) {
    let toRemove = pupilSmoothMap.size - 30;
    for (const key of pupilSmoothMap.keys()) {
      if (toRemove-- <= 0) break;
      pupilSmoothMap.delete(key);
    }
  }

  // ── BLINK SYSTEM ──
  // 6 blinks per minute = 1 blink every 10000ms, with ±1000ms randomness
  // Use snakeId for a stable seed (head position changes every frame!)
  let idHash = 0;
  for (let i = 0; i < snakeId.length; i++) idHash = ((idHash << 5) - idHash + snakeId.charCodeAt(i)) | 0;
  const blinkSeed = Math.abs(idHash) % 1000;
  const blinkCycle = 9000 + (blinkSeed % 2000); // 9000-11000ms
  const blinkDuration = 120; // snappy blink
  const blinkPhase = time ? (time + blinkSeed * 3) % blinkCycle : 99999;
  const isBlinking = blinkPhase < blinkDuration;

  // ── BOOST: dilated pupils only — visual effects applied in drawing loop below ──
  if (boosting) {
    pupilRadius = eyeRadius * 0.6;
  }

  // ── PUPIL TRACKING: circular, works for both normal and boost ──
  // Direction: where the snake is steering (full 360°, not just left/right)
  // Magnitude: combo of steering delta + angular velocity for sustained shift
  let angVel = 0;
  if (smooth.angleReady) {
    angVel = smoothMoveAngle - smooth.prevSmoothAngle;
    while (angVel > Math.PI) angVel -= 2 * Math.PI;
    while (angVel < -Math.PI) angVel += 2 * Math.PI;
  }
  smooth.prevSmoothAngle = smoothMoveAngle;
  smooth.angleReady = true;

  // Steering delta for circular DIRECTION (use smoothed angle)
  let deltaAngle = targetAngle - smoothMoveAngle;
  while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
  while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;
  const absDelta = Math.abs(deltaAngle);
  const absVel = Math.abs(angVel);

  // Look direction: use the full target direction (circular!), default to forward when idle
  const lookDir = absDelta < 0.06
    ? smoothMoveAngle    // idle → look forward
    : targetAngle;      // steering → look toward where we're going

  // Magnitude: combine steering delta with angular velocity
  // Angular velocity keeps the shift alive during sustained turns
  // Threshold 0.060 calibrated for BASE_TURN_RATE=0.120 (half the max rate
  // gives ~50% contribution at moderate turns — responsive without saturation).
  const angVelContrib = Math.min(1, absVel / 0.060);
  const deltaContrib = Math.min(1, absDelta / (Math.PI / 2.5));
  const combinedMag = Math.min(1, Math.max(deltaContrib, angVelContrib * 0.75));

  // Deadzone: don't shift for tiny inputs
  const DEADZONE = 0.08;
  const shiftRatio = combinedMag < DEADZONE ? 0
    : Math.min(1, (combinedMag - DEADZONE) / (1 - DEADZONE));
  const pupilShift = maxShift * shiftRatio;

  // Target offset in world space (circular — any angle!)
  const targetShiftX = Math.cos(lookDir) * pupilShift;
  const targetShiftY = Math.sin(lookDir) * pupilShift;

  // ── ASYMMETRIC LERP: fast out, slow return ──
  // Snappier than before to compensate for heavier steering inertia —
  // the eyes should be the responsive counterpoint to the heavy body.
  // Moving outward (toward target): snappy 0.18
  // Returning to center: moderate 0.06
  const targetDist = Math.sqrt(targetShiftX * targetShiftX + targetShiftY * targetShiftY);
  const currentDist = Math.sqrt(smooth.shiftX * smooth.shiftX + smooth.shiftY * smooth.shiftY);
  const isReturning = targetDist < currentDist;
  const LERP_OUT = 0.18;
  const LERP_BACK = 0.06;
  const lerpSpeed = isReturning ? LERP_BACK : LERP_OUT;
  smooth.shiftX += (targetShiftX - smooth.shiftX) * lerpSpeed;
  smooth.shiftY += (targetShiftY - smooth.shiftY) * lerpSpeed;

  // Tiny damping to prevent drift: gently pull toward zero when very close
  if (shiftRatio === 0 && currentDist > 0.05) {
    smooth.shiftX *= 0.97;
    smooth.shiftY *= 0.97;
  }

  for (const side of [-1, 1]) {
    const ex = hx + Math.cos(smoothMoveAngle) * eyeForward + Math.cos(perpAngle) * eyeOffset * side;
    const ey = hy + Math.sin(smoothMoveAngle) * eyeForward + Math.sin(perpAngle) * eyeOffset * side;

    if (isBlinking) {
      // ── BLINK: thin eyelid arcs (top + bottom) closing inward ──
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      // Top eyelid arc
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius * 0.75, smoothMoveAngle - 0.35, smoothMoveAngle + 0.35);
      ctx.stroke();
      // Bottom eyelid arc (slightly offset)
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius * 0.75, smoothMoveAngle + Math.PI - 0.35, smoothMoveAngle + Math.PI + 0.35);
      ctx.stroke();
      continue;
    }

    // Eye white with border
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pupil — smoothly shifted via lerp
    const px = ex + smooth.shiftX;
    const py = ey + smooth.shiftY;

    ctx.fillStyle = boosting ? '#cc1111' : '#111111';
    ctx.beginPath();
    ctx.arc(px, py, pupilRadius, 0, Math.PI * 2);
    ctx.fill();

    // Tiny highlight for life-like look
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(px - pupilRadius * 0.3, py - pupilRadius * 0.35, pupilRadius * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // Boost: pulsing red glow ring
    if (boosting) {
      ctx.save();
      ctx.globalAlpha = 0.3 + 0.2 * Math.sin((time ?? Date.now()) * 0.01);
      ctx.strokeStyle = '#ff4444';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius + 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}
