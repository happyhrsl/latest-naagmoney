// ============================================================================
// remote-snake-manager.ts — 1:1 port of the web client's interpolation engine
// ============================================================================
// Reconstructs dense body trails from 20Hz head-only snapshots:
//  • per-snake head history (600 entries @20Hz)
//  • incremental path prepend at render rate (2px/frame toward target)
//  • Catmull-Rom rebuild on first sight (seeded by server spine — T49)
//  • playout clock (EMA-smoothed snapshot interval, bounded overshoot)
//  • dead reckoning with gentle caps (150ms / 15px)
//  • self-lead exponential smoothing (NET-4)
// Render-side per-snake state (smoothed segments/offsets, pupils, particles)
// is owned by snake-render-core and pruned via clearSnakeRenderState —
// the web's clearSmoothedSegs call pattern (render-snake-atlas.tsx:130-139).

import { PathBuffer } from './pool';
import type { Snake, FoodOrb, SkinRarity, ArenaConfigLike } from './types';
import type { RemoteFood, GameSnapshot } from './protocol';
import {
  SEGMENT_SPACING,
  BASE_SPEED,
  BOOST_SPEED,
  FOOD_COLORS,
  FOOD_GLOW_COLORS,
  lerpAngle,
  SPAWN_PROTECTION_MS,
} from './config';
import { SelfPredictor } from './self-predictor';
import { nowMs } from './protocol';
// Render-side per-snake state (smoothed segs/offsets, pupil lerp, echo angle,
// particle pools) lives in the shared Skia pipeline — clean it up exactly
// like the web's clearSmoothedSegs calls (render-snake-atlas.tsx:130-139).
import { clearSnakeRenderState } from './snake-render-core';

function clearSmoothedSegs(id: string): void {
  clearSnakeRenderState(id);
}

interface PosEntry {
  x: number;
  y: number;
  angle: number;
  tick: number;
}

interface TrackedSnake {
  id: string;
  name: string;
  color: string;
  headColor: string;
  isBot: boolean;
  isPlayer: boolean;
  skinId: string;
  rarity: SkinRarity;
  bodyLen: number;
  bodyRadius: number;
  score: number;
  carriedChips: number;
  boosting: boolean;
  spawnTime: number;
  alive: boolean;
  history: PosEntry[];
  path: PathBuffer;
  prevHeadX: number;
  prevHeadY: number;
  prevAngle: number;
  lastSnapTime: number;
  pathReady: boolean;
  targetHeadX: number;
  targetHeadY: number;
  targetAngle: number;
  velX: number;
  velY: number;
  extrapX: number;
  extrapY: number;
  decayFromX: number;
  decayFromY: number;
  decayStart: number;
  snapDist: number;
  leadX: number;
  leadY: number;
  lastLeadAt: number;
  pendingSpine: number[] | null;
  // INVISIBLE-TAIL FIX (2026-12-02, root cause B): true when this sighting
  // was seeded WITHOUT the server spine (first-sight snapshot dropped by WS
  // backpressure / worker saturation — spineSent was already stamped, so the
  // server never re-attaches on its own). The rendered body then starts as a
  // 120px stub and grows at real speed while the server hitbox is FULL
  // length — up to 5-15s of invisible lethal body for a big snake. The
  // manager queues OP_SPINE_REQ re-requests for these snakes (consume via
  // consumeSpineRequests(); GameScreen sends them to the server, which
  // clears its spineSent stamp and re-attaches the spine next snapshot).
  spineMissing: boolean;
  lastSpineReqAt: number;
  spineReqCount: number;
  // RETIRED (self-prediction): the old EMA turn-rate field drove the PHASE-4
  // angle lead. Kept as a field for structure stability; no longer updated.
  turnRate: number;
  // SMOOTH-TURN (2026-11-29): phase (u) of the CURRENT interpolation segment
  // plus the last RENDERED head position/angle. updateSnapshot() projects the
  // rendered position onto the new snapshot chord to derive the new segment's
  // start phase — position-continuous for ANY arrival timing (late, early,
  // or two snapshots arriving in the same render frame): no jumps, no stalls,
  // no backward zigzag.
  segU0: number;
  lastBlendX: number;
  lastBlendY: number;
  lastBlendAngle: number;
  // PHANTOM-DEATH FIX (RC1 defense-in-depth): nowMs() deadline until which a
  // snake missing from snapshots is HELD (frozen) instead of deleted.
  // 0 = not fading. See VANISH_GRACE_MS below.
  fadingUntil: number;
}

// ─── Constants (identical to web) ────────────────────────────────────────────

const MAX_HISTORY = 600;
// A5-14 field diagnostics: when a snapshot snake arrives WITHOUT a skin
// string (si missing — e.g. a string-table miss after reconnect), every
// remote snake renders as uniform 'skin-default' green while self keeps its
// skin — the exact "skins not applied to bots" field report. Warn once per
// session so the console carries evidence without spamming at 20Hz.
let warnedMissingSi = false;
const SNAPSHOT_INTERVAL_MS = 50;
const DENSE_STEP = BASE_SPEED;
const MAX_EXTRAP_MS = 150;
const MAX_EXTRAP_PX = 15;
// SELF-PREDICTION (app port of web 473acd38): the old self-compensation stack
// (SELF_LEAD_MS position lead, MAX_SELF_ANGLE_LEAD_RAD angle lead,
// LEAD_SMOOTH_MS / TURN_RATE_EMA chasers, the render-core lean) is RETIRED —
// retroactive offsets on top of the 90-220ms delayed snapshot pipeline could
// never restore responsiveness. The self snake renders from SelfPredictor.
const EXTRAP_DECAY_MS = 150;
const ALPHA_OVERSHOOT = 1.1;
// SMOOTH-TURN (2026-11-29): bounded overshoot for the per-frame HEAD blend
// parameter u (buildSnakeAdapter). The old head blend used a HARD clamp at
// alpha=1.0 — every snapshot that arrived even 1ms late froze the snake (and
// camera) at the last target until the next snapshot: the "stuck for a micro
// second" feel while turning/coiling. With the playout clock divisor (playIv
// EMA) a steady 55-65ms arrival stream reaches u=1.0 exactly at arrival, and
// an isolated late snapshot glides up to 20% of ONE snapshot step (~1px at
// base speed, ~2px boosting) along the curve instead of freezing. The phase
// handover on arrival (segU0) keeps position continuous, so overshoot can
// never accumulate — deviation from server truth is bounded by one step ×
// (HEAD_OVERSHOOT−1) ≈ 1px.
const HEAD_OVERSHOOT = 1.2;
const SYNTHETIC_TAIL_MAX_POINTS = 60;

// PHANTOM-DEATH FIX (RC1 defense-in-depth, 2026-12-01): the old removal loop
// deleted a tracked snake the FIRST snapshot that omitted it. Snapshot
// omissions are routine: the server drops render batches under load (worker
// saturation), WS backpressure drops whole snapshots, and the >35
// visible-snake cap culls by head distance. Each omission made a LIVE
// snake's body vanish from screen while the server hitbox stayed lethal —
// the player drove into visually clear space and died on the invisible body.
// Now a missing snake is HELD (path frozen — safe direction: the hitbox can
// only move away from a frozen drawing) for VANISH_GRACE_MS before
// deletion. The server-side body-aware visibility fix (game-server RC1) is
// the primary repair; this covers the remaining drop paths.
const VANISH_GRACE_MS = 600;

// ─── Manager ─────────────────────────────────────────────────────────────────

export class RemoteSnakeManager {
  private snakes = new Map<string, TrackedSnake>();
  private playerSnakeId: string | null = null;
  // SELF-PREDICTION (app port of web 473acd38): client-side 60Hz prediction
  // of the own snake — the definitive online-turn fix. Seeded from the first
  // self snapshot; reconciled with every new server anchor; stepped each
  // frame from useGameLoop via stepSelf().
  private selfPredictor = new SelfPredictor();
  // nowMs() of the last snapshot that contained the self entry — stepSelf()
  // freezes the prediction while the self snake is absent (death/despawn).
  private selfSeenAtMs = 0;
  private selfSnakeId: string | null = null;
  private lastProcessedTick = 0;
  private mapHalf: number;

  private playIv = SNAPSHOT_INTERVAL_MS;
  private lastArrivalAt = 0;

  private _adapterCache = new Map<string, Snake>();
  private _snakeMap = new Map<string, Snake>();
  private _foodPool: FoodOrb[] = [];
  private _foodArray: FoodOrb[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _state: any = null;
  // INVISIBLE-TAIL FIX (root cause B): ids of tracked snakes whose rendered
  // body is far shorter than their hitbox because the first-sight spine was
  // dropped. Drained by consumeSpineRequests() and sent as OP_SPINE_REQ.
  private _spineRequests: string[] = [];
  private static readonly _EMPTY_REQUESTS: string[] = [];

  constructor(mapHalf: number) {
    this.mapHalf = mapHalf;
  }

  /**
   * INVISIBLE-TAIL FIX (root cause B): drain queued spine re-request ids.
   * Called once per frame by GameScreen; non-empty results are sent to the
   * server as OP_SPINE_REQ (server clears its spineSent stamp for those ids
   * and re-attaches the real trail in the next snapshot).
   */
  consumeSpineRequests(): string[] {
    if (this._spineRequests.length === 0) return RemoteSnakeManager._EMPTY_REQUESTS;
    const out = this._spineRequests;
    this._spineRequests = [];
    return out;
  }

  getMapHalf(): number {
    return this.mapHalf;
  }

  updateSnapshot(snap: GameSnapshot): boolean {
    if (snap.tick <= this.lastProcessedTick && this.lastProcessedTick > 0) return false;
    this.lastProcessedTick = snap.tick;

    const now = nowMs();

    // Playout clock: EMA of the real arrival gap (clamped to ignore outliers)
    if (this.lastArrivalAt > 0) {
      const gap = Math.min(
        Math.max(now - this.lastArrivalAt, SNAPSHOT_INTERVAL_MS * 0.5),
        SNAPSHOT_INTERVAL_MS * 3,
      );
      this.playIv += (gap - this.playIv) * 0.08;
    }
    this.lastArrivalAt = now;

    const seen = new Set<string>();

    for (const rs of snap.snakes) {
      seen.add(rs.id);
      let tracked = this.snakes.get(rs.id);

      if (!tracked) {
        const pathCap = Math.max(Math.ceil(rs.bl * 3), 300);
        if (!rs.si && !warnedMissingSi) {
          warnedMissingSi = true;
          console.warn(
            `[RemoteSnake] snapshot snake "${rs.name}" arrived with NO skin string (si missing) — ` +
              'remote snakes may render as default green. Check server string-table sync.',
          );
        }
        tracked = {
          id: rs.id,
          name: rs.name,
          color: rs.color,
          headColor: rs.sc,
          isBot: rs.ib,
          isPlayer: rs.ip,
          skinId: rs.si || 'skin-default',
          rarity: (rs.ra as SkinRarity) || 'common',
          bodyLen: rs.bl,
          bodyRadius: rs.br,
          score: rs.score,
          carriedChips: rs.cc || 0,
          boosting: rs.bo,
          // SPAWN SHIELD (V3): arm from the server's real remaining-ms —
          // bots (ss=0) never show a shield; a real player seen mid-shield
          // shows exactly the time the server still protects.
          spawnTime: rs.ss && rs.ss > 0
            ? now - (SPAWN_PROTECTION_MS - rs.ss)
            : now - SPAWN_PROTECTION_MS,
          alive: true,
          history: [],
          path: new PathBuffer(pathCap),
          prevHeadX: rs.hx,
          prevHeadY: rs.hy,
          prevAngle: rs.angle,
          lastSnapTime: now,
          pathReady: false,
          targetHeadX: rs.hx,
          targetHeadY: rs.hy,
          targetAngle: rs.angle,
          velX: 0,
          velY: 0,
          extrapX: 0,
          extrapY: 0,
          decayFromX: 0,
          decayFromY: 0,
          decayStart: now,
          snapDist: 0,
          leadX: 0,
          leadY: 0,
          lastLeadAt: now,
          pendingSpine: rs.sp && rs.sp.length >= 4 ? rs.sp : null,
          spineMissing: false,
          lastSpineReqAt: -100000, // IMMEDIATE first request (nowMs() starts at 0)
          spineReqCount: 0,
          turnRate: 0,
          segU0: 0,
          lastBlendX: rs.hx,
          lastBlendY: rs.hy,
          lastBlendAngle: rs.angle,
          fadingUntil: 0,
        };
        this.snakes.set(rs.id, tracked);
        if (rs.id === this.selfSnakeId) this.playerSnakeId = rs.id;
      } else {
        // ── SMOOTH-TURN (2026-11-29): segment phase handover ───────────────
        // Time-based arc bookkeeping: because the server moves at CONSTANT
        // speed, the interpolation parameter u IS arc distance × (gap/interval).
        // uReached = how far along the OLD segment the head had rendered when
        // this snapshot arrived; (uReached − 1) = how far (in old-chord units)
        // the rendered head sits from P_{N-1} — converted to the new chord via
        // the chord-length ratio. The new segment then starts from EXACTLY
        // where the head was (± the small cubic-arc approximation error):
        //   steady 50ms gap → uReached = 1.0 → segU0 = 0 (uniform speed);
        //   late gap → uReached capped at HEAD_OVERSHOOT → segU0 > 0 (the new
        //     segment covers the remaining arc — brief deceleration instead of
        //     freeze-then-snap: the "stuck for a micro second" fix);
        //   early gap → segU0 < 0 (the head covers the missed arc — brief
        //     acceleration instead of a forward burst);
        //   two snapshots in one render frame → elapsed ≈ 0 → the phase chains
        //     through with a bounded forward correction (never backward).
        // segU0 is clamped to ±0.5 so no single handover can change the head
        // speed by more than ±50% — speed stays visually smooth even under
        // harsh jitter. prevHead stays the RAW previous snapshot head (it
        // anchors the Hermite pair); continuity comes from the phase.
        const uReached = Math.min(
          HEAD_OVERSHOOT,
          tracked.segU0 + ((now - tracked.lastSnapTime) / this.playIv) * (1 - tracked.segU0),
        );
        const prevRawX = tracked.history.length > 0 ? tracked.history[0].x : rs.hx;
        const prevRawY = tracked.history.length > 0 ? tracked.history[0].y : rs.hy;
        const prevRawA = tracked.history.length > 0 ? tracked.history[0].angle : rs.angle;
        tracked.prevHeadX = prevRawX;
        tracked.prevHeadY = prevRawY;
        tracked.prevAngle = prevRawA;
        tracked.targetHeadX = rs.hx;
        tracked.targetHeadY = rs.hy;
        tracked.targetAngle = rs.angle;
        const chordNewX = rs.hx - prevRawX;
        const chordNewY = rs.hy - prevRawY;
        const chordNewSq = chordNewX * chordNewX + chordNewY * chordNewY;
        if (chordNewSq > 0.0001 && tracked.history.length >= 2) {
          const chordOld = Math.hypot(
            tracked.history[0].x - tracked.history[1].x,
            tracked.history[0].y - tracked.history[1].y,
          );
          const chordNew = Math.sqrt(chordNewSq);
          tracked.segU0 = Math.max(-0.5, Math.min(0.5, 0.5 * ((uReached - 1) * chordOld) / chordNew));
        } else {
          tracked.segU0 = 0;
        }
        tracked.lastSnapTime = now;
        tracked.decayFromX = tracked.extrapX;
        tracked.decayFromY = tracked.extrapY;
        tracked.decayStart = now;
        if (tracked.history.length > 0) {
          const dtMs = Math.max(1, (snap.tick - tracked.history[0].tick) * SNAPSHOT_INTERVAL_MS);
          tracked.velX = (rs.hx - tracked.history[0].x) / dtMs;
          tracked.velY = (rs.hy - tracked.history[0].y) / dtMs;
          // RETIRED (self-prediction): the turn-rate EMA fed the PHASE-4 self
          // angle lead, which is gone. The predictor derives heading from the
          // live-input local simulation instead.
        }

        // Turn-jitter: direction changed >72° → snap extrapolation to 0
        const oldMag = tracked.extrapX * tracked.extrapX + tracked.extrapY * tracked.extrapY;
        if (oldMag > 1) {
          const oldLen = Math.sqrt(oldMag);
          const oldDirX = tracked.extrapX / oldLen;
          const oldDirY = tracked.extrapY / oldLen;
          const newMag = tracked.velX * tracked.velX + tracked.velY * tracked.velY;
          if (newMag > 0.0001) {
            const newLen = Math.sqrt(newMag);
            const newDirX = tracked.velX / newLen;
            const newDirY = tracked.velY / newLen;
            const dot = oldDirX * newDirX + oldDirY * newDirY;
            if (dot < 0.3) {
              tracked.decayFromX = 0;
              tracked.decayFromY = 0;
            }
          }
        }

        tracked.bodyLen = rs.bl;
        tracked.bodyRadius = rs.br;
        tracked.score = rs.score;
        tracked.carriedChips = rs.cc || 0;
        tracked.boosting = rs.bo;
        tracked.color = rs.color;
        tracked.headColor = rs.sc;
        tracked.alive = true;
        tracked.lastSnapTime = now;
        if (rs.si) tracked.skinId = rs.si;
        if (rs.ra) tracked.rarity = rs.ra as SkinRarity;

        // INVISIBLE-TAIL FIX (root cause B): the server re-attaches a spine
        // for a snake we flagged spine-missing (OP_SPINE_REQ → spineSent
        // cleared → `sp` embedded in this snapshot). Consume it NOW by
        // forcing a rebuild — rebuildPath() prefers pendingSpine and seeds
        // the REAL full trail, replacing the stub.
        if (rs.sp && rs.sp.length >= 4 && tracked.spineMissing && !tracked.pendingSpine) {
          tracked.pendingSpine = rs.sp;
          tracked.pathReady = false;
        }
      }

      tracked.history.unshift({ x: rs.hx, y: rs.hy, angle: rs.angle, tick: snap.tick });
      if (tracked.history.length > MAX_HISTORY) {
        tracked.history.length = MAX_HISTORY;
      }

      this.updatePathHead(tracked, rs.hx, rs.hy);

      // ── SELF-PREDICTION (app port of web 473acd38) ── Feed the server
      // anchor into the own snake's local 60Hz predictor. The predictor, not
      // this snapshot-interpolation path, now renders the self snake.
      if (rs.id === this.selfSnakeId) {
        this.selfSeenAtMs = now;
        this.playerSnakeId = rs.id;
        this.selfPredictor.onServerAnchor(
          rs.hx, rs.hy, rs.angle, rs.bl, rs.br, rs.score,
          rs.sp && rs.sp.length >= 4 ? rs.sp : null,
        );
      }
    }

    // Remove snakes not in snapshot — with a 600ms VANISH GRACE (RC1).
    // A single omitted snapshot no longer pops a live body out of existence:
    // the snake is held frozen for the grace window (safe direction — the
    // real hitbox can only move AWAY from a frozen drawing), then removed if
    // it stays missing. A snake that reappears clears its fade timer.
    for (const [id, t] of this.snakes) {
      if (seen.has(id)) {
        t.fadingUntil = 0;
        continue;
      }
      if (!t.fadingUntil) {
        t.fadingUntil = now + VANISH_GRACE_MS;
        continue;
      }
      if (now >= t.fadingUntil) {
        clearSmoothedSegs(id);
        this.snakes.delete(id);
        this._adapterCache.delete(id);
      }
    }

    // ISSUE-3 (owner 2026-12-05: "death converts to food with ~1s delay"):
    // the server now appends an explicit death list to every snapshot
    // (header flag 0x08, parsed in protocol.ts). A dead snake is deleted
    // HERE — the same frame its corpse food arrives — instead of sitting
    // out the 600ms grace frozen at full opacity, drawn OVER the corpse
    // food (that overlay was the perceived ~1s conversion). The grace
    // above still covers absent-WITHOUT-death-entry snakes (packet-loss
    // safety); a real death never waits for it.
    if (snap.deadIds && snap.deadIds.length > 0) {
      for (const deadId of snap.deadIds) {
        const t = this.snakes.get(deadId);
        if (!t) continue; // already gone (or never visible here)
        clearSmoothedSegs(deadId);
        this.snakes.delete(deadId);
        // recycled ids must never inherit a stale cached adapter from the
        // corpse they replaced (FIX E1 parity)
        this._adapterCache.delete(deadId);
      }
    }

    // INVISIBLE-TAIL FIX (root cause B): queue spine re-requests for
    // spine-less snakes still visible. Throttle: one request per snake per
    // 2s, max 5 per sighting (≈10s of retrying — after that the organic
    // history is expected to have filled the gap; a snake older than that
    // is rare and self-heals). Requests ride the NEXT consumeSpineRequests()
    // call from GameScreen's frame loop.
    for (const [id, t] of this.snakes) {
      if (!seen.has(id) || !t.spineMissing || t.spineReqCount >= 5) continue;
      if (now - t.lastSpineReqAt < 2000) continue;
      t.lastSpineReqAt = now;
      t.spineReqCount++;
      this._spineRequests.push(id);
    }

    return true;
  }

  private updatePathHead(tracked: TrackedSnake, newHeadX: number, newHeadY: number): void {
    if (!tracked.pathReady || tracked.path.length < 2) {
      this.rebuildPath(tracked);
      tracked.targetHeadX = newHeadX;
      tracked.targetHeadY = newHeadY;
      return;
    }
    tracked.targetHeadX = newHeadX;
    tracked.targetHeadY = newHeadY;
  }

  private rebuildPath(tracked: TrackedSnake): void {
    // T49: consume the server spine FIRST (real trail, anti-phantom-tail)
    if (tracked.pendingSpine) {
      const spine = tracked.pendingSpine;
      tracked.pendingSpine = null;
      if (spine.length >= 4) {
        this.seedPathFromSpine(tracked, spine);
        return;
      }
    }

    const history = tracked.history;
    if (history.length === 0) return;

    const visualLen = tracked.bodyLen * SEGMENT_SPACING;
    const pxPerEntry = BASE_SPEED * 3;
    const neededEntries = Math.ceil(visualLen / pxPerEntry) + 5;
    const entries = history.slice(0, Math.min(neededEntries, history.length));

    if (!tracked.path.data || tracked.path.data.length === 0 || tracked.path.capacity === 0) {
      const safeCap = Math.max(Math.ceil(tracked.bodyLen * 3), 300);
      tracked.path = new PathBuffer(safeCap);
    }

    if (entries.length === 1) {
      const head = entries[0];
      const pathLen = Math.min(
        Math.max(Math.ceil(visualLen / DENSE_STEP) + 5, 10),
        SYNTHETIC_TAIL_MAX_POINTS,
      );
      if (tracked.path.capacity < pathLen) {
        tracked.path = new PathBuffer(pathLen + 50);
      }
      tracked.path.resetTo(head.x, head.y);
      const backAngle = head.angle + Math.PI;
      for (let i = 1; i < pathLen; i++) {
        tracked.path.appendTail(
          head.x + Math.cos(backAngle) * DENSE_STEP * i,
          head.y + Math.sin(backAngle) * DENSE_STEP * i,
        );
      }
      tracked.pathReady = true;
      tracked.snapDist = 0;
      // INVISIBLE-TAIL FIX (root cause B): this sighting was seeded from a
      // stub, not the server spine — flag it so updateSnapshot() queues
      // OP_SPINE_REQ re-requests until the real trail arrives.
      tracked.spineMissing = visualLen > SYNTHETIC_TAIL_MAX_POINTS * DENSE_STEP + 300;
      return;
    }

    let totalEntryDist = 0;
    for (let i = 0; i < entries.length - 1; i++) {
      const dx = entries[i + 1].x - entries[i].x;
      const dy = entries[i + 1].y - entries[i].y;
      totalEntryDist += Math.sqrt(dx * dx + dy * dy);
    }

    const estimatedPoints = Math.max(Math.ceil(totalEntryDist / DENSE_STEP) + 10, 20);
    if (tracked.path.capacity < estimatedPoints) {
      tracked.path = new PathBuffer(estimatedPoints + 50);
    }

    tracked.path.resetTo(entries[0].x, entries[0].y);

    let firstStepCount = 0;
    for (let i = 0; i < entries.length - 1; i++) {
      const p1 = entries[i];
      const p2 = entries[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 0.01) continue;

      const p1Angle =
        typeof p1.angle === 'number' && Number.isFinite(p1.angle) ? p1.angle : 0;
      const p0 =
        i > 0
          ? entries[i - 1]
          : {
              x: p1.x + Math.cos(p1Angle) * dist,
              y: p1.y + Math.sin(p1Angle) * dist,
              angle: p1Angle,
              tick: p1.tick,
            };
      const p3 = i + 2 < entries.length ? entries[i + 2] : p2;

      const numSteps = Math.max(1, Math.round(dist / DENSE_STEP));
      if (i === 0) firstStepCount = numSteps;

      for (let s = 1; s <= numSteps; s++) {
        const t = s / numSteps;
        const t2 = t * t;
        const t3 = t2 * t;
        tracked.path.appendTail(
          0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 *
            (2 * p1.y +
              (-p0.y + p2.y) * t +
              (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
              (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        );
      }
    }

    let snapDist = 0;
    let prevX = tracked.path.getX(0);
    let prevY = tracked.path.getY(0);
    for (let k = 1; k <= firstStepCount; k++) {
      const kx = tracked.path.getX(k);
      const ky = tracked.path.getY(k);
      snapDist += Math.sqrt((kx - prevX) * (kx - prevX) + (ky - prevY) * (ky - prevY));
      prevX = kx;
      prevY = ky;
    }
    tracked.snapDist = snapDist;

    const currentPathLen = (tracked.path.length - 1) * DENSE_STEP;
    if (currentPathLen < visualLen && entries.length >= 2) {
      const lastEntry = entries[entries.length - 1];
      const prevEntry = entries[entries.length - 2];
      const tailDx = lastEntry.x - prevEntry.x;
      const tailDy = lastEntry.y - prevEntry.y;
      const tailDist = Math.sqrt(tailDx * tailDx + tailDy * tailDy);
      const tailAngle =
        tailDist > 0.01 ? Math.atan2(tailDy, tailDx) : lastEntry.angle + Math.PI;

      const neededExtra = Math.min(
        Math.ceil((visualLen - currentPathLen) / DENSE_STEP),
        SYNTHETIC_TAIL_MAX_POINTS,
      );
      for (let i = 0; i < neededExtra; i++) {
        tracked.path.appendTail(
          lastEntry.x + Math.cos(tailAngle) * DENSE_STEP * (i + 1),
          lastEntry.y + Math.sin(tailAngle) * DENSE_STEP * (i + 1),
        );
      }
    }

    const maxPoints = Math.ceil(visualLen / DENSE_STEP) + 10;
    if (tracked.path.length > maxPoints) {
      tracked.path.trimTo(maxPoints);
    }

    tracked.pathReady = tracked.path.length >= 2;
    // INVISIBLE-TAIL FIX (root cause B): organic-history rebuild without a
    // spine — if the accumulated trail is far short of the visual length,
    // the server hitbox extends beyond what we can render yet. Flag for
    // spine re-request (the history will ALSO fill the gap over time, so
    // this is a speedup, not the only repair path).
    const grownLen = (tracked.path.length - 1) * DENSE_STEP;
    tracked.spineMissing = grownLen < visualLen - 300;
  }

  private seedPathFromSpine(tracked: TrackedSnake, spine: number[]): void {
    const visualLen = tracked.bodyLen * SEGMENT_SPACING;
    const estPoints = Math.ceil(visualLen / DENSE_STEP) + 16;
    if (
      !tracked.path.data ||
      tracked.path.data.length === 0 ||
      tracked.path.capacity === 0 ||
      tracked.path.capacity < estPoints
    ) {
      tracked.path = new PathBuffer(estPoints + 50);
    }
    tracked.path.resetTo(spine[0], spine[1]);
    for (let i = 2; i + 1 < spine.length; i += 2) {
      this.appendDenseChord(tracked.path, spine[i], spine[i + 1]);
    }
    tracked.snapDist = 0;
    tracked.pathReady = tracked.path.length >= 2;
    // INVISIBLE-TAIL FIX (root cause B): the REAL trail arrived — stop
    // queueing spine re-requests for this sighting.
    tracked.spineMissing = false;
  }

  private appendDenseChord(path: PathBuffer, tx: number, ty: number): void {
    const n = path.length;
    if (n < 1) return;
    const px = path.getX(n - 1);
    const py = path.getY(n - 1);
    const dx = tx - px;
    const dy = ty - py;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 0.01) return;
    const steps = Math.max(1, Math.round(dist / DENSE_STEP));
    for (let s = 1; s <= steps; s++) {
      path.appendTail(px + (dx * s) / steps, py + (dy * s) / steps);
    }
  }

  /** Dead-reckoning caps for late snapshots (kept for future use by renderer). */
  static readonly DEAD_RECKONING = { MAX_EXTRAP_MS, MAX_EXTRAP_PX };

  /** Time-based interpolation alpha for the player snake (playout clock). */
  getPlayerAlpha(): number {
    if (this.lastArrivalAt === 0) return 1;
    const elapsed = nowMs() - this.lastArrivalAt;
    return Math.min(ALPHA_OVERSHOOT, Math.max(0, elapsed / this.playIv));
  }

  /** Build (or refresh) the renderer adapter for a remote snake. */
  buildSnakeAdapter(id: string): Snake | null {
    // ── SELF-PREDICTION branch (app port of web 473acd38, definitive
    // online-turn fix) ── The own snake renders from the local 60Hz predictor
    // (live input applied instantly — offline-identical), NOT from snapshot
    // interpolation. The old self compensators (position lead, angle lead,
    // Hermite blending, playout clock) are retired for this branch.
    if (id === this.playerSnakeId && this.selfPredictor.ready) {
      const p = this.selfPredictor;
      const t = this.snakes.get(id);
      let a = this._adapterCache.get(id);
      if (!a) {
        a = {
          id, name: t?.name ?? 'Player', path: p.trail, angle: p.angle, prevAngle: p.angle,
          renderPrevAngle: p.angle, speed: BASE_SPEED, score: t?.score ?? 0, carriedChips: t?.carriedChips ?? 0,
          boosting: p.boosting, alive: true, isBot: t?.isBot ?? false, isPlayer: true,
          spawnTime: t?.spawnTime ?? 0, color: t?.color ?? '#22c55e', headColor: t?.headColor ?? '#22c55e',
          lastBoostDrop: 0, targetAngle: p.lastInputAngle,
          bodyRadius: p.bodyRadius, cachedBodyLength: p.bodyLen,
          cachedBodyScore: t?.score ?? 0, cachedVisualTailIdx: 0,
          prevHeadX: p.x, prevHeadY: p.y,
          smoothBrakeFactor: 1.0, skinId: t?.skinId ?? 'skin-default', rarity: (t?.rarity ?? 'common') as SkinRarity,
        };
        this._adapterCache.set(id, a);
      }
      a.name = t?.name ?? a.name;
      // The predictor may REPLACE its PathBuffer on capacity growth (reset) —
      // re-read the reference every frame.
      a.path = p.trail;
      a.angle = p.angle;
      a.prevAngle = p.angle;
      a.renderPrevAngle = p.angle;
      // prevHead == head → renderer interp offset 0, camera locks onto the
      // predicted head (offline-identical follow).
      a.prevHeadX = p.x;
      a.prevHeadY = p.y;
      a.extrapX = 0;
      a.extrapY = 0;
      a.speed = p.boosting ? BOOST_SPEED : BASE_SPEED;
      a.boosting = p.boosting;
      a.score = t?.score ?? p.score;
      a.carriedChips = t?.carriedChips ?? a.carriedChips;
      a.spawnTime = t?.spawnTime ?? a.spawnTime;
      a.targetAngle = p.lastInputAngle;
      a.bodyRadius = p.bodyRadius;
      a.cachedBodyLength = p.bodyLen;
      a.cachedBodyScore = t?.score ?? a.cachedBodyScore;
      a.snapDist = 0;
      if (t) {
        a.skinId = t.skinId;
        a.rarity = t.rarity;
        a.color = t.color;
        a.headColor = t.headColor;
      }
      return a;
    }

    const t = this.snakes.get(id);
    if (!t || !t.pathReady) return null;

    if (!t.path.data || t.path.data.length === 0 || t.path.length === 0) {
      const newCap = Math.max(Math.ceil(t.bodyLen * 3), 300);
      t.path = new PathBuffer(newCap);
      this.rebuildPath(t);
      if (!t.path.data || t.path.data.length === 0 || t.path.length < 2) return null;
    }

    const rawHeadX = t.path.headX;
    const rawHeadY = t.path.headY;
    const headX = typeof rawHeadX === 'number' && isFinite(rawHeadX) ? rawHeadX : t.prevHeadX;
    const headY = typeof rawHeadY === 'number' && isFinite(rawHeadY) ? rawHeadY : t.prevHeadY;
    const safeHeadX = typeof headX === 'number' && isFinite(headX) ? headX : 0;
    const safeHeadY = typeof headY === 'number' && isFinite(headY) ? headY : 0;

    const safePrevX = typeof t.prevHeadX === 'number' && isFinite(t.prevHeadX) ? t.prevHeadX : safeHeadX;
    const safePrevY = typeof t.prevHeadY === 'number' && isFinite(t.prevHeadY) ? t.prevHeadY : safeHeadY;

    let a = this._adapterCache.get(id);
    if (!a) {
      a = {
        id: t.id, name: t.name, path: t.path, angle: 0, prevAngle: 0,
        renderPrevAngle: 0, speed: BASE_SPEED, score: 0, carriedChips: 0,
        boosting: false, alive: true, isBot: t.isBot, isPlayer: t.isPlayer,
        spawnTime: t.spawnTime, color: t.color, headColor: t.headColor,
        lastBoostDrop: 0, targetAngle: 0,
        bodyRadius: t.bodyRadius, cachedBodyLength: t.bodyLen,
        cachedBodyScore: t.score, cachedVisualTailIdx: 0,
        prevHeadX: safePrevX, prevHeadY: safePrevY,
        smoothBrakeFactor: 1.0, skinId: t.skinId, rarity: t.rarity,
      };
      this._adapterCache.set(id, a);
    }
    a.name = t.name;
    // Refresh path ref EVERY update — rebuildPath() can replace the buffer
    a.path = t.path;

    const nowMsV = nowMs();
    // ── SMOOTH-TURN (2026-11-29): curved head interpolation (web parity) ─
    // 1. PLAYOUT CLOCK phase (EMA-smoothed snapshot interval + bounded
    //    HEAD_OVERSHOOT) instead of the raw elapsed/50ms hard clamp — the
    //    clamp froze the head at the last target whenever a snapshot arrived
    //    late (the "stuck for a micro second" feel while turning/coiling).
    // 2. HERMITE CURVE instead of the straight chord — the server moves at
    //    20Hz (up to ~27° heading change per 4.8px snapshot step at the
    //    tightest coil radius), so linear chords rendered every turn as a
    //    visible polygon and the head sprite (last-5px path facing) snapped
    //    at 20Hz. Heading-tangent Hermite reproduces the server's circular
    //    arc almost exactly; opposing headings fall back to the chord.
    // 3. PHASE HANDOVER: u continues from segU0 (derived at each arrival by
    //    projecting the rendered head onto the new snapshot chord — see
    //    updateSnapshot) — position continuous across arrivals regardless of
    //    network jitter or burst deliveries.
    const elapsed = nowMsV - t.lastSnapTime;
    const u = Math.min(HEAD_OVERSHOOT, t.segU0 + (elapsed / this.playIv) * (1 - t.segU0));
    const blendedAngle = lerpAngle(t.prevAngle, t.targetAngle, Math.min(u, 1));
    const chordDx = t.targetHeadX - t.prevHeadX;
    const chordDy = t.targetHeadY - t.prevHeadY;
    const chordLenSq = chordDx * chordDx + chordDy * chordDy;
    let blendedHeadX: number;
    let blendedHeadY: number;
    const snapTurn = Math.atan2(Math.sin(t.targetAngle - t.prevAngle), Math.cos(t.targetAngle - t.prevAngle));
    if (chordLenSq > 0.0001 && Math.cos(snapTurn) > 0) {
      const t2 = u * u;
      const t3 = t2 * u;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + u;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const m0x = Math.cos(t.prevAngle) * Math.sqrt(chordLenSq);
      const m0y = Math.sin(t.prevAngle) * Math.sqrt(chordLenSq);
      const m1x = Math.cos(t.targetAngle) * Math.sqrt(chordLenSq);
      const m1y = Math.sin(t.targetAngle) * Math.sqrt(chordLenSq);
      blendedHeadX = h00 * t.prevHeadX + h10 * m0x + h01 * t.targetHeadX + h11 * m1x;
      blendedHeadY = h00 * t.prevHeadY + h10 * m0y + h01 * t.targetHeadY + h11 * m1y;
    } else {
      blendedHeadX = t.prevHeadX + chordDx * u;
      blendedHeadY = t.prevHeadY + chordDy * u;
    }
    // Remember where this snake was rendered this frame — updateSnapshot()
    // projects THIS position onto the next snapshot chord (phase handover).
    t.lastBlendX = blendedHeadX;
    t.lastBlendY = blendedHeadY;
    t.lastBlendAngle = blendedAngle;

    // Smooth per-frame path advance (ANY refresh rate): append a new path
    // point whenever the head point has traveled one DENSE_STEP (≈1.6px) from
    // the last written point; otherwise slide the head point toward the
    // blended position. The old rule (prepend when dist ≥ 1px per frame)
    // never fired at 120Hz displays — the head point slid forever and the
    // body trail stopped growing (straight-line body artifact on
    // high-refresh phones).
    if (t.pathReady && t.path.length >= 2) {
      const curX = t.path.headX;
      const curY = t.path.headY;
      const dx = blendedHeadX - curX;
      const dy = blendedHeadY - curY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const segLen = Math.hypot(curX - t.path.getX(1), curY - t.path.getY(1));
      if (segLen >= DENSE_STEP) {
        t.path.prepend(blendedHeadX, blendedHeadY);
        const maxSegs = Math.ceil((t.bodyLen * SEGMENT_SPACING) / DENSE_STEP) + 5;
        t.path.trimTo(maxSegs);
      } else if (dist > 0.001) {
        t.path.headX = blendedHeadX;
        t.path.headY = blendedHeadY;
      }
    }

    // SELF-PREDICTION: a.angle carries the per-frame continuous render angle
    // and renderPrevAngle equals it — computeRenderAngle's playout-alpha lerp
    // is a no-op for remote snakes (the self snake no longer comes through
    // this path — it renders from the predictor).
    a.angle = blendedAngle;
    a.prevAngle = t.prevAngle;
    a.renderPrevAngle = a.angle;
    a.score = t.score;
    a.carriedChips = t.carriedChips;
    a.boosting = t.boosting;
    a.spawnTime = t.spawnTime;
    a.targetAngle = t.targetAngle;
    a.bodyRadius = t.bodyRadius;
    a.cachedBodyLength = t.bodyLen;
    a.cachedBodyScore = t.score;
    a.prevHeadX = blendedHeadX;
    a.prevHeadY = blendedHeadY;
    a.skinId = t.skinId;
    a.rarity = t.rarity;
    a.snapDist = t.snapDist;

    // Extrapolation (remote snakes only — the self snake renders from the
    // predictor with no offset).
    if (elapsed <= SNAPSHOT_INTERVAL_MS) {
      const k = Math.max(0, 1 - (nowMsV - t.decayStart) / EXTRAP_DECAY_MS);
      t.extrapX = t.decayFromX * k;
      t.extrapY = t.decayFromY * k;
    } else {
      t.extrapX = 0;
      t.extrapY = 0;
    }
    a.extrapY = t.extrapY;
    a.extrapX = t.extrapX;
    return a;
  }

  clearAll() {
    for (const id of this.snakes.keys()) {
      clearSmoothedSegs(id);
    }
    this.snakes.clear();
    this._adapterCache.clear();
  }

  getSnakeIds(): string[] {
    return [...this.snakes.keys()];
  }

  getPlayerSnakeId(): string | null {
    return this.playerSnakeId;
  }

  setSelfSnakeId(id: string | null): void {
    if (id !== this.selfSnakeId) {
      // New identity (join / respawn / rejoin) — the old prediction belongs
      // to the previous snake; re-seed from the next self snapshot.
      this.selfPredictor.invalidate();
      this.selfSeenAtMs = 0;
    }
    this.selfSnakeId = id;
    if (id === null) this.playerSnakeId = null;
  }

  /**
   * SELF-PREDICTION: advance the own snake's local 60Hz simulation with LIVE
   * input (app port of web stepSelf). Called once per render frame from
   * useGameLoop BEFORE updateSnapshot, so the reconcile measures the
   * prediction error against the fully-stepped current state. Input is
   * applied THIS frame — the offline-identical instant steer that removes
   * the 90-220ms online delay.
   */
  stepSelf(nowMsV: number, targetAngle: number, wantBoost: boolean, dtMs: number): void {
    if (this.playerSnakeId === null) return;
    // Freeze while the self snake is missing from snapshots (death / despawn
    // / vanish grace) — a prediction running blind would drift into garbage.
    if (this.selfSeenAtMs <= 0 || nowMsV - this.selfSeenAtMs > 200) {
      this.selfPredictor.freeze();
      return;
    }
    this.selfPredictor.step(nowMsV, targetAngle, wantBoost, dtMs);
  }

  // Color → glowColor reverse lookup (built once)
  private static _glowMap: Map<string, string> | null = null;
  private static getGlowMap(): Map<string, string> {
    if (!RemoteSnakeManager._glowMap) {
      const m = new Map<string, string>();
      for (let i = 0; i < FOOD_COLORS.length; i++) {
        m.set(FOOD_COLORS[i], FOOD_GLOW_COLORS[i]);
      }
      RemoteSnakeManager._glowMap = m;
    }
    return RemoteSnakeManager._glowMap;
  }

  /** Remote foods → FoodOrb[] (pooled, zero-alloc). */
  buildFoodArray(foods: RemoteFood[]): FoodOrb[] {
    const glowMap = RemoteSnakeManager.getGlowMap();
    const arr = this._foodArray;
    arr.length = foods.length;
    const pool = this._foodPool;
    while (pool.length < foods.length) {
      pool.push({
        id: 0, x: 0, y: 0, size: 'small', value: 0, radius: 0,
        color: '', glowColor: '', magnetized: false,
      });
    }
    for (let i = 0; i < foods.length; i++) {
      const f = foods[i];
      const o = pool[i];
      o.size = f.r >= 2.5 ? 'large' : f.r >= 1.75 ? 'medium' : 'small';
      o.value = f.r >= 2.5 ? 50 : f.r >= 1.75 ? 15 : 5;
      o.id = i;
      o.x = f.x;
      o.y = f.y;
      o.radius = f.r;
      o.color = f.color;
      o.glowColor = glowMap.get(f.color) || f.color;
      o.magnetized = f.m;
      arr[i] = o;
    }
    return arr;
  }

  /** Synthetic GameState for the shared renderer (pooled, mutated in place). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildGameState(snap: GameSnapshot, arenaConfig: ArenaConfigLike): any {
    const snakeMap = this._snakeMap;
    snakeMap.clear();
    let playerSnake: Snake | null = null;

    this.buildFoodArray(snap.foods);

    for (const id of this.snakes.keys()) {
      const snake = this.buildSnakeAdapter(id);
      if (snake) {
        snakeMap.set(id, snake);
        if (this.playerSnakeId !== null && id === this.playerSnakeId) playerSnake = snake;
      }
    }

    let st = this._state;
    if (!st) {
      st = {
        snakes: snakeMap, foods: this._foodArray, player: null,
        nextFoodId: 0, showControls: false, tickCount: 0, botsEnabled: true,
        arenaConfig, boundaryRadius: 0,
      };
      this._state = st;
    }
    st.player = playerSnake;
    st.tickCount = snap.tick;
    st.arenaConfig = arenaConfig;
    st.boundaryRadius = snap.boundaryRadius;
    return st;
  }
}
