// ============================================================================
// SelfPredictor — client-side prediction of THIS device's snake (app port).
// ============================================================================
// Web parity of venom-arena-client/src/lib/snake/self-predictor.ts (web commit
// 473acd38, the definitive online-turn fix). Root cause on the app was the
// identical mirror: the app replayed 20Hz server snapshots for the self snake
// (input→server→snapshot→playout ≈ 90-220ms delay) while the steering viz read
// raw input — "arrow moves first, later moves the snake", snap/shake while
// turning, offline perfect. The PHASE-1..4 compensator stack (position lead,
// angle lead, lean) could never restore responsiveness over that pipeline.
//
// THE FIX: run the EXACT server movement model locally at 60Hz (input applied
// the same frame — offline-identical instant steering) and grow the FULL body
// trail locally. Server anchors (20Hz) softly reconcile via threshold-gated
// pulls; 60px desync hard re-seeds. Server authority is UNCHANGED: collisions,
// score, food, death and extraction validation all stay server-side.
//
// ⚠ TURN CONSTANTS BELOW MIRROR venom-arena-server/src/lib/snake/config.ts —
// NOT this app's offline config (src/lib/game/config.ts intentionally differs
// for offline feel: MIN_TURN_RADIUS_PER_BODY_RADIUS 2.2 / MAX_TURN_RADIUS 100).
// Online prediction MUST match the server's 20Hz model (1.2 / 60) or the
// rendered arcs diverge from the authoritative hitbox. Keep in lockstep with
// the server AND the web client's lib/snake/config.ts.
// ============================================================================

import { PathBuffer } from './pool';
import { BASE_SPEED, BOOST_SPEED, SEGMENT_SPACING } from './config';

// ── Server-authoritative movement constants (venom-arena-server mirror) ──
const BOOST_MIN_SCORE = 1;
const BOOST_TURN_RADIUS_MULT = 1.0;
const MIN_TURN_RADIUS_BASE = 10;
const MIN_TURN_RADIUS_PER_BODY_RADIUS = 1.2;
const MAX_TURN_RADIUS = 60;
const TURN_RAMP_TIME = 0.3;
const TURN_RAMP_START = 1.0;
const TURN_RAMP_DROP = 0.12;
const COIL_TIGHTEN_TIME = 0.6;
const COIL_TIGHTEN_MAX = 0.18;
const COIL_RELEASE_TIME = 0.5;
const TURN_RAMP_DEADZONE_RAD = 0.05;
const COIL_HOLD_DEADZONE_RAD = 0.6;

// ─── Tuning (web parity) ─────────────────────────────────────────────────────

// Pipeline lead the prediction naturally carries over server truth
// (~90-190ms of arc). NOT applied explicitly — it emerges from the physics
// parity; documented here because the reconcile gates are sized around it.
const PIPELINE_LEAD_REF_S = 0.20; // gate headroom: gate = speed × this + 4px

// Soft position pull (only above the gate): time constant + per-tick
// magnitude cap as a fraction of the snake's own per-tick speed.
const POS_PULL_TAU_MS = 250;
const POS_PULL_RATE_CAP = 0.5;

// Heading reconciliation. WEAK: always-on τ — keeps long-run alignment after
// dropped inputs without fighting live input (<10% rate distortion during
// hard turns). STRONG: only beyond ANGLE_GATE_RAD of true desync.
const ANGLE_WEAK_TAU_MS = 2000;
const ANGLE_GATE_RAD = 0.35;
const ANGLE_STRONG_TAU_MS = 200;
const ANGLE_STRONG_RATE_CAP = 3.0; // rad/s

// Beyond this gap at a new anchor: spawn / teleport-class desync → hard
// re-seed. 60px ≈ 1.3s of base-speed travel.
const HARD_SNAP_PX = 60;

// Fixed 60Hz simulation step (identical to the offline engine's tick).
const FIXED_DT_MS = 1000 / 60;
const FIXED_DT_S = 1 / 60;
const MAX_STEPS_PER_FRAME = 5; // accumulator cap: hitches fall behind, next snapshot absorbs

// Anchor velocity EMA (20Hz windows).
const ANCHOR_VEL_EMA = 0.3;
// Extrapolation cap for the truth-estimate age (packet-loss bursts degrade
// the estimate — pull harder than this and we'd chase stale data).
const ANCHOR_AGE_CAP_MS = 200;

// Synthetic tail cap on hard reset (matches the manager's synthetic-tail cap).
const RESET_TAIL_MAX_POINTS = 60;

// ─── Pure turn-model helper (mirrors server index.ts moveSnake + web
// engine.ts moveSnake EXACTLY): radius-capped turn (min radius grows with
// bodyRadius, capped MAX_TURN_RADIUS), coil tightening over sustained hard
// turns, TURN_RAMP_START=1.0 (instant authority). Speed is px per 60Hz tick;
// dt is fixed at 1/60 — the 60Hz × 0.75px instance of the server's
// 20Hz × 2.25px model (identical real-time angular velocity and geometry).

interface TurnState { angle: number; turnRamp: number; coilHold: number; bodyRadius: number; }

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function advanceTurn(
  st: TurnState,
  targetAngle: number,
  canBoost: boolean,
): number {
  let diff = targetAngle - st.angle;
  diff = wrapAngle(diff);

  const currentSpeed = canBoost ? BOOST_SPEED : BASE_SPEED;
  const absoluteMinRadius = Math.max(7, st.bodyRadius * 0.7);
  const minTurnRadius = Math.min(
    Math.max(MIN_TURN_RADIUS_BASE, MIN_TURN_RADIUS_PER_BODY_RADIUS * st.bodyRadius),
    MAX_TURN_RADIUS,
  );
  const effMinRadius = Math.max(absoluteMinRadius, minTurnRadius);

  const absDiff = Math.abs(diff);
  st.turnRamp = absDiff > TURN_RAMP_DEADZONE_RAD
    ? Math.min(1, st.turnRamp + FIXED_DT_S / TURN_RAMP_TIME)
    : Math.max(0, st.turnRamp - FIXED_DT_S / TURN_RAMP_DROP);
  st.coilHold = absDiff > COIL_HOLD_DEADZONE_RAD
    ? Math.min(1, st.coilHold + FIXED_DT_S / COIL_TIGHTEN_TIME)
    : Math.max(0, st.coilHold - FIXED_DT_S / COIL_RELEASE_TIME);

  const coilRadius = effMinRadius + (absoluteMinRadius - effMinRadius) * (st.coilHold * COIL_TIGHTEN_MAX);
  const speedRadiusMult = canBoost ? BOOST_TURN_RADIUS_MULT : 1.0;
  const maxTurn = currentSpeed / (coilRadius * speedRadiusMult);
  const rampedMaxTurn = maxTurn * (TURN_RAMP_START + (1 - TURN_RAMP_START) * st.turnRamp);

  const clampedTurn = Math.max(-rampedMaxTurn, Math.min(rampedMaxTurn, diff));
  st.angle += clampedTurn;
  if (st.angle > Math.PI) st.angle -= 2 * Math.PI;
  else if (st.angle < -Math.PI) st.angle += 2 * Math.PI;
  return currentSpeed;
}

// ─── Predictor ───────────────────────────────────────────────────────────────

export class SelfPredictor {
  /** Predicted head position (server world coords). */
  x = 0;
  y = 0;
  angle = 0;
  turnRamp = 0;
  coilHold = 0;
  boosting = false;
  /** Logical body length in segments + body radius — server-authoritative
   *  (snapshot bl/br), drives trail length + turn radius. */
  bodyLen = 5;
  bodyRadius = 10;
  score = 0;
  /** Predicted trail (head = predicted head). Grows 1 point/tick like offline. */
  trail: PathBuffer;
  /** True once seeded from the first server anchor. */
  ready = false;
  /** Latest input (for adapter.targetAngle / steering viz). */
  lastInputAngle = 0;
  /** Diagnostics (probe assertions): number of hard re-seeds. */
  resetCount = 0;

  // Latest server anchor + previous anchor (velocity / turn-rate estimation).
  private ax = 0; private ay = 0; private aAngle = 0; private aAtMs = 0;
  private pxPrev = 0; private pyPrev = 0; private paPrev = 0; private paAtMs = 0;
  private velX = 0; private velY = 0;          // px per ms
  private turnRate = 0;                        // rad per ms
  private hasPrevAnchor = false;

  // Fixed-step accumulator.
  private accMs = 0;
  private lastStepAt = 0;
  // The step() clock — anchor timestamps MUST live on the same base as
  // step()'s nowMs or the age math mixes two clocks. stepSelf() runs before
  // updateSnapshot() every frame, so this is fresh when each anchor arrives.
  private stepNowMs = 0;

  constructor() {
    this.trail = new PathBuffer(600);
  }

  /**
   * Hard-seed the predictor from a server anchor (first sighting / respawn /
   * hard desync). Trail is seeded straight behind the heading (capped grace
   * stub) or from the server spine when available — same policy as the
   * manager's rebuildPath.
   */
  reset(ax: number, ay: number, aangle: number, bodyLen: number, bodyRadius: number, score: number, spine?: number[] | null): void {
    this.x = ax;
    this.y = ay;
    this.angle = aangle;
    this.bodyLen = Math.max(2, bodyLen);
    this.bodyRadius = Math.max(2, bodyRadius);
    this.score = score;
    this.turnRamp = 0;
    this.coilHold = 0;
    this.boosting = false;
    this.accMs = 0;
    this.lastStepAt = 0;
    this.resetCount++;

    // Anchor bookkeeping — the seed IS the freshest anchor.
    this.ax = ax; this.ay = ay; this.aAngle = aangle; this.aAtMs = this.stepNowMs;
    this.hasPrevAnchor = false;
    this.velX = 0; this.velY = 0; this.turnRate = 0;

    const visualLen = this.bodyLen * SEGMENT_SPACING;
    const estPoints = Math.ceil(visualLen / BASE_SPEED) + 16;
    if (this.trail.capacity < estPoints) {
      this.trail = new PathBuffer(estPoints + 50);
    }
    this.trail.resetTo(ax, ay);
    if (spine && spine.length >= 4) {
      // Server's real trail (head → tail). Dense-resample to BASE_SPEED spacing.
      for (let i = 2; i + 1 < spine.length; i += 2) {
        const n = this.trail.length;
        const px = this.trail.getX(n - 1);
        const py = this.trail.getY(n - 1);
        const dx = spine[i] - px;
        const dy = spine[i + 1] - py;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.01) continue;
        const steps = Math.max(1, Math.round(dist / BASE_SPEED));
        for (let s = 1; s <= steps; s++) {
          this.trail.appendTail(px + (dx * s) / steps, py + (dy * s) / steps);
        }
      }
    } else {
      // Synthetic grace stub (capped) — body grows along the real path.
      const pathLen = Math.min(
        Math.max(Math.ceil(visualLen / BASE_SPEED) + 5, 10),
        RESET_TAIL_MAX_POINTS,
      );
      const backAngle = aangle + Math.PI;
      for (let i = 1; i < pathLen; i++) {
        this.trail.appendTail(ax + Math.cos(backAngle) * BASE_SPEED * i, ay + Math.sin(backAngle) * BASE_SPEED * i);
      }
    }
    const targetPoints = Math.max(Math.ceil(visualLen / BASE_SPEED), 10);
    if (this.trail.length > targetPoints) this.trail.trimTo(targetPoints);
    this.ready = true;
  }

  /** Invalidate (disconnect / self id change / death). */
  invalidate(): void {
    this.ready = false;
    this.accMs = 0;
    this.lastStepAt = 0;
    this.hasPrevAnchor = false;
    this.velX = 0; this.velY = 0; this.turnRate = 0;
  }

  /**
   * Reconcile bookkeeping with a fresh server anchor. Called from the
   * manager's updateSnapshot when the SELF entry is processed (20Hz).
   * NO position/trail mutation here (zero discontinuity by design) — the
   * gated per-frame fold happens in step(). Only true desyncs re-seed.
   */
  onServerAnchor(sx: number, sy: number, sangle: number, bodyLen: number, bodyRadius: number, score: number, spine?: number[] | null): void {
    this.bodyLen = Math.max(2, bodyLen);
    this.bodyRadius = Math.max(2, bodyRadius);
    this.score = score;

    if (!this.ready) {
      this.reset(sx, sy, sangle, bodyLen, bodyRadius, score, spine);
      this.ax = sx; this.ay = sy; this.aAngle = sangle; this.aAtMs = this.stepNowMs;
      return;
    }

    const now = this.stepNowMs;

    // ── Velocity / turn-rate estimation from anchor pairs (EMA) ──
    if (this.hasPrevAnchor) {
      const dtMs = Math.max(1, now - this.paAtMs);
      const vx = (sx - this.pxPrev) / dtMs;
      const vy = (sy - this.pyPrev) / dtMs;
      const w = Math.atan2(Math.sin(sangle - this.paPrev), Math.cos(sangle - this.paPrev)) / dtMs;
      this.velX += (vx - this.velX) * ANCHOR_VEL_EMA;
      this.velY += (vy - this.velY) * ANCHOR_VEL_EMA;
      this.turnRate += (w - this.turnRate) * ANCHOR_VEL_EMA;
    }
    this.pxPrev = this.ax; this.pyPrev = this.ay; this.paPrev = this.aAngle; this.paAtMs = this.aAtMs;
    this.ax = sx; this.ay = sy; this.aAngle = sangle; this.aAtMs = now;
    this.hasPrevAnchor = true;

    // ── Hard-desync check: prediction vs truth-estimate now ──
    const ageMs = Math.min(Math.max(now - this.aAtMs, 0), ANCHOR_AGE_CAP_MS);
    const tx = sx + this.velX * ageMs;
    const ty = sy + this.velY * ageMs;
    const dist = Math.sqrt((this.x - tx) * (this.x - tx) + (this.y - ty) * (this.y - ty));
    if (dist > HARD_SNAP_PX) {
      // Teleport-class divergence (respawn / server-side correction) — re-seed
      // onto the anchor. Trail is rebuilt (spine when present, else grace stub).
      this.reset(sx, sy, sangle, bodyLen, bodyRadius, score, spine);
      this.ax = sx; this.ay = sy; this.aAngle = sangle; this.aAtMs = this.stepNowMs;
    }
  }

  /**
   * Advance the local 60Hz fixed-step simulation with LIVE input, then run
   * the threshold-gated reconciliation. Called once per render frame from
   * the game loop (BEFORE updateSnapshot). targetAngle is applied THIS
   * frame — the offline-identical instant steer.
   */
  step(nowMs: number, targetAngle: number, wantBoost: boolean, dtMs: number): void {
    if (!this.ready) return;
    this.lastInputAngle = targetAngle;

    // Reset the accumulator after a long stall (app background) — the next
    // snapshot's reconcile absorbs the gap.
    if (this.lastStepAt > 0 && nowMs - this.lastStepAt > 250) this.accMs = 0;
    this.lastStepAt = nowMs;
    this.stepNowMs = nowMs;

    const dt = Math.min(Math.max(dtMs, 0), 100);
    this.accMs += dt;
    let steps = 0;
    let boostedThisFrame = this.boosting;
    while (this.accMs >= FIXED_DT_MS && steps < MAX_STEPS_PER_FRAME) {
      this.accMs -= FIXED_DT_MS;
      steps++;
      const canBoost = wantBoost && this.score >= BOOST_MIN_SCORE;
      boostedThisFrame = canBoost;
      const speed = advanceTurn(this, targetAngle, canBoost);

      this.x += Math.cos(this.angle) * speed;
      this.y += Math.sin(this.angle) * speed;
      this.trail.prepend(this.x, this.y);

      // Trail length management — offline-identical (engine.ts parity).
      const targetPoints = Math.max(Math.ceil((this.bodyLen * SEGMENT_SPACING) / BASE_SPEED), 10);
      const excess = this.trail.length - targetPoints;
      if (excess > 0) {
        const pops = Math.min(excess, 2);
        for (let i = 0; i < pops; i++) this.trail.pop();
      }
      this.trail.trimTo(Math.ceil(targetPoints * 1.1) + 20);
    }
    if (steps >= MAX_STEPS_PER_FRAME) this.accMs = 0; // drop backlog on hitches
    if (steps > 0) this.boosting = boostedThisFrame;

    this.reconcile(nowMs, dt);
  }

  /**
   * Threshold-gated reconciliation toward the truth-now estimate.
   * Under the gates: hands-off (the bounded pipeline lead is by design).
   * Above the position gate: the gap folds in smoothly (τ=250ms, capped at
   * half the snake's own speed — glide, never snap). Heading: weak always-on
   * convergence + strong pull beyond ANGLE_GATE_RAD.
   */
  private reconcile(nowMs: number, dtMs: number): void {
    if (!this.hasPrevAnchor) return;

    const ageMs = Math.min(Math.max(nowMs - this.aAtMs, 0), ANCHOR_AGE_CAP_MS);
    const tx = this.ax + this.velX * ageMs;
    const ty = this.ay + this.velY * ageMs;
    const ta = this.aAngle + this.turnRate * ageMs;

    // ── Position: gate + smooth fold ──
    const ex = tx - this.x;
    const ey = ty - this.y;
    const dist = Math.sqrt(ex * ex + ey * ey);
    const speedPxS = (this.boosting ? BOOST_SPEED : BASE_SPEED) * 60;
    const gate = speedPxS * PIPELINE_LEAD_REF_S + 4;
    if (dist > gate && dist > 0.001) {
      const k = dtMs > 0 ? (1 - Math.exp(-dtMs / POS_PULL_TAU_MS)) : 0;
      let pull = dist * k;
      const maxPull = speedPxS * POS_PULL_RATE_CAP * (dtMs / 1000) + 0.01;
      if (pull > maxPull) pull = maxPull;
      const inv = pull / dist;
      this.x += ex * inv;
      this.y += ey * inv;
    }

    // ── Heading: weak always-on convergence + strong gated pull ──
    const aErr = wrapAngle(ta - this.angle);
    const absA = Math.abs(aErr);
    if (absA > ANGLE_GATE_RAD) {
      const k = dtMs > 0 ? (1 - Math.exp(-dtMs / ANGLE_STRONG_TAU_MS)) : 0;
      let pull = aErr * k;
      const maxPull = ANGLE_STRONG_RATE_CAP * (Math.max(dtMs, 0) / 1000);
      if (Math.abs(pull) > maxPull) pull = Math.sign(pull) * maxPull;
      this.angle += pull;
    } else {
      const k = dtMs > 0 ? (1 - Math.exp(-dtMs / ANGLE_WEAK_TAU_MS)) : 0;
      this.angle += aErr * k;
    }
    if (this.angle > Math.PI) this.angle -= 2 * Math.PI;
    else if (this.angle < -Math.PI) this.angle += 2 * Math.PI;
  }

  /** Freeze the simulation (death / self missing from snapshots). */
  freeze(): void {
    this.accMs = 0;
    this.lastStepAt = 0;
  }
}
