// ============================================================================
// remote-snake-manager.ts — 1:1 port of the web client's interpolation engine
// ============================================================================
// Reconstructs dense body trails from 20Hz head-only snapshots:
//  • per-snake head history (600 entries @20Hz)
//  • JITTER BUFFER (web 474213f, "online mode lags a lot"): a server-time
//    playout clock — the fastest-seen tick→local arrival offset drives
//    renderTick(), played D ms behind it (D adapts to the measured lateness
//    spread, 30-250ms); buildSnakeAdapter picks the two HISTORY snapshots
//    that bracket the playout tick and blends between them
//  • SMOOTH-TURN curved head interpolation (Hermite with inscribed-circle
//    tangents, bounded overshoot, phase handover on arrival) + sub-step path
//    advance (≤8 × DENSE_STEP per frame, coil tightening, arc tail trim via
//    ./path-arc)
//  • explicit server death-list consumption (same-frame corpse removal,
//    ACCUMULATE protocol — the manager clears snap.deadIds after applying)
//    + 600ms vanish grace for absent-WITHOUT-death-entry snakes
//  • Catmull-Rom rebuild on first sight (seeded by server spine — T49)
//  • the SELF snake renders from the same snapshot-interpolation path as
//    every other snake — the web DELETED own-snake prediction
//    (own-snake-predict.ts removed in 474213f; no client-side stepping).
// Render-side per-snake state (smoothed segments/offsets, pupils, particles)
// is owned by snake-render-core and pruned via clearSnakeRenderState —
// the web's clearSmoothedSegs call pattern (render-snake-atlas.tsx:130-139).

import { PathBuffer } from './pool';
import type { Snake, FoodOrb, SkinRarity, ArenaConfigLike } from './types';
import type { RemoteFood, GameSnapshot } from './protocol';
import {
  SEGMENT_SPACING_ONLINE,
  BASE_SPEED,
  FOOD_COLORS,
  FOOD_GLOW_COLORS,
  lerpAngle,
  SPAWN_PROTECTION_MS,
  computeVisualBodyPx,
} from './config';
import { trimPathByArc, tightenPathCoils } from './path-arc';
import type { FoodOrbWithOrigin } from './online-food-predict';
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
  // Sub-step path advance: countdown of advanced steps until the next
  // trimPathByArc call (web:1020-1027 — the arc walk is O(path length), so it
  // runs every ~12 advanced steps, not every frame).
  _trimCountdown: number;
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
// FIX O4 + jitter tuning (web): dead-reckoning caps — kept as documented
// tuning history; the live extrapolation uses the decay/hold scheme in
// buildSnakeAdapter (extrapolate-then-decay, no blind forward guessing).
const MAX_EXTRAP_MS = 150;
const MAX_EXTRAP_PX = 15;
// FIX (jitter, web): EXTRAP_DECAY_MS — slower decay of the extrapolation
// offset when a fresh snapshot arrives = smoother transition (less snap-back
// vibration).
const EXTRAP_DECAY_MS = 150;
// FIX (jitter, web): ALPHA_OVERSHOOT — when a snapshot is late, alpha may
// overshoot 1.0 (extrapolate along the last snapshot step) up to 1.1 instead
// of hard-freezing at the clamp (start-stop / braking stutter).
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
  // PERF FIX (2026-12-09, 500-bot lag): reusable Set for updateSnapshot's
  // seen-id tracking — avoids a 500-entry Set allocation + GC every frame.
  private seen = new Set<string>();
  private playerSnakeId: string | null = null;
  // FIX MULTI-1: authoritative self identity from the server's JOINED message.
  // The isPlayer flag is NOT a self marker — the server sets it on EVERY real
  // player, so with 2+ humans in view the old flag-based selection hijacked
  // the OTHER player's snake (cross-client control corruption). "Me" is now
  // selected ONLY by exact snake-id match against this value.
  private selfSnakeId: string | null = null;
  private lastProcessedTick = 0;
  private mapHalf: number;

  // FIX NET-2: playout clock. The old alpha was elapsed / 50ms (hardcoded) —
  // whenever a snapshot arrived late the render froze at the clamp, then
  // caught up early (rubber-band); when it arrived early the render jumped
  // forward. An EMA of the real arrival gaps drives the alpha divisor, so a
  // consistently slower/faster stream is tracked within ~7 snapshots.
  private playIv = SNAPSHOT_INTERVAL_MS;
  /** Snake ids reported dead in the last 3 s (diagnostics). */
  recentDeaths = new Map<string, number>();
  // JITTER BUFFER (web 474213f): the fastest-seen tick→local arrival sample
  // is the clock offset; the baseline creeps up slowly for drift/route
  // changes, and the delay D tracks the measured lateness spread.
  private _clockInit = false;
  private _clockOffset = 0;
  private _latePeak = 0;
  private _playoutDelay = 60;
  /** Current server tick being DRAWN (fractional), behind the newest by the playout delay. */
  private renderTick(nowMsV: number): number {
    return (nowMsV - this._clockOffset - this._playoutDelay) / SNAPSHOT_INTERVAL_MS;
  }
  /** Playout delay currently applied (ms) — exposed for diagnostics. */
  getPlayoutDelayMs(): number { return this._playoutDelay; }
  private lastArrivalAt = 0;

  // ── Tier-2: zero-allocation per-frame reuse ──
  // buildGameState() reuses a snake Map, a cached adapter object per snake id,
  // and a pooled FoodOrb array — consumers use the results within the frame
  // only (renderers never retain across frames).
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

    // FIX NET-2: track the real snapshot arrival gap (clamped to ignore
    // pathological outliers — a single 500ms WiFi hiccup must not drag the
    // playout clock; the overshoot bound covers transient lateness).
    if (this.lastArrivalAt > 0) {
      const gap = Math.min(
        Math.max(now - this.lastArrivalAt, SNAPSHOT_INTERVAL_MS * 0.5),
        SNAPSHOT_INTERVAL_MS * 3,
      );
      // FIX (jitter): EMA factor reduced from 0.15→0.08 — a faster EMA let the
      // interval estimate oscillate when snapshots arrived at irregular gaps
      // (30ms, 70ms, 30ms...), making the interpolation alpha wrong → jitter.
      // 0.08 is slower = more stable interval = smoother alpha.
      this.playIv += (gap - this.playIv) * 0.08;
    }
    this.lastArrivalAt = now;

    // JITTER BUFFER (2026-12-14, web 474213f, owner: "online mode lags a lot"):
    // measured with 80 ms network jitter, the arrival-synchronised playout
    // stalled on 7% of frames and jumped on 13% (snapshots arrive in bursts on
    // real mobile/long-distance links). Snakes are now drawn at a steady
    // SERVER-TIME clock: tick → local time via the fastest-seen arrival
    // (offset), played D ms behind it, where D adapts to the measured
    // lateness spread (≈30 ms on a steady link, up to 200 ms on a bad one).
    {
      const sample = now - snap.tick * SNAPSHOT_INTERVAL_MS;
      if (!this._clockInit || sample < this._clockOffset) {
        this._clockOffset = sample;
        this._clockInit = true;
      } else {
        // let the baseline creep up slowly (clock drift / route change)
        this._clockOffset += (sample - this._clockOffset) * 0.002;
      }
      const lateness = sample - this._clockOffset;
      this._latePeak = Math.max(lateness, this._latePeak * 0.997);
      this._playoutDelay = Math.min(250, Math.max(30, this._latePeak + 25));
    }

    // PERF FIX (2026-12-09, 500-bot lag): reuse the class-level Set instead of
    // allocating a 500-entry Set every frame (20x/sec) — eliminates GC jank.
    this.seen.clear();

    for (const rs of snap.snakes) {
      this.seen.add(rs.id);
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
          segU0: 0,
          lastBlendX: rs.hx,
          lastBlendY: rs.hy,
          lastBlendAngle: rs.angle,
          _trimCountdown: 0,
          fadingUntil: 0,
        };
        this.snakes.set(rs.id, tracked);
        // FIX MULTI-1: claim selfhood ONLY by exact id match. rs.ip is true
        // for every real player — the old `if (rs.ip)` here made this client
        // adopt the other real player's snake the moment it entered view.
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
          // Handover factor 0.65 (web:416): the phase only carries 65% of the
          // projection correction — the residual damps out over the next
          // snapshots and the head never accelerates past server truth.
          tracked.segU0 = Math.max(-0.5, Math.min(0.5, 0.65 * ((uReached - 1) * chordOld) / chordNew));
        } else {
          tracked.segU0 = 0;
        }
        tracked.lastSnapTime = now;
        // FIX O4: capture the currently-applied extrapolation so it DECAYS on
        // the fresh snapshot instead of snapping back (continuity), and update
        // velocity from the last two snapshot heads (px per ms).
        tracked.decayFromX = tracked.extrapX;
        tracked.decayFromY = tracked.extrapY;
        tracked.decayStart = now;
        if (tracked.history.length > 0) {
          const dtMs = Math.max(1, (snap.tick - tracked.history[0].tick) * SNAPSHOT_INTERVAL_MS);
          tracked.velX = (rs.hx - tracked.history[0].x) / dtMs;
          tracked.velY = (rs.hy - tracked.history[0].y) / dtMs;
        }

        // FIX (turn-jitter): if the bot's direction changed significantly
        // between snapshots (>72°), snap the old extrapolation to 0 instead of
        // decaying — the decay caused a "swing" from the old direction to the
        // new position during turns, repeating every 50ms → visible vibration.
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

        // Update metadata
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

      // Push new head position to history (only once per tick)
      tracked.history.unshift({ x: rs.hx, y: rs.hy, angle: rs.angle, tick: snap.tick });
      if (tracked.history.length > MAX_HISTORY) {
        tracked.history.length = MAX_HISTORY;
      }

      // FIX (bot jitter): INCREMENTAL path update — on the first snapshot do a
      // full rebuild (Catmull-Rom / spine seed); afterwards just store the
      // target head and let buildSnakeAdapter advance the path per render
      // frame (body shape changes at display rate, not 20Hz).
      this.updatePathHead(tracked, rs.hx, rs.hy);
    }

    // Remove snakes not in snapshot — with a 600ms VANISH GRACE (RC1).
    // A single omitted snapshot no longer pops a live body out of existence:
    // the snake is held frozen for the grace window (safe direction — the
    // real hitbox can only move AWAY from a frozen drawing), then removed if
    // it stays missing. A snake that reappears clears its fade timer.
    for (const [id, t] of this.snakes) {
      if (this.seen.has(id)) {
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
        // FIX E1: prune the adapter cache too — bot ids are RECYCLED (H9),
        // and a stale cached adapter still references the dead snake's
        // frozen PathBuffer, so a reused id would render a frozen body.
        this._adapterCache.delete(id);
      }
    }

    // ISSUE-3 (owner 2026-12-05: "death converts to food with ~1s delay"):
    // the server now appends an explicit death list to every snapshot
    // (header flag 0x08, parsed + ACCUMULATED in protocol.ts). A dead snake
    // is deleted HERE — the same frame its corpse food arrives — instead of
    // sitting out the 600ms grace frozen at full opacity, drawn OVER the
    // corpse food (that overlay was the perceived ~1s conversion). The
    // grace above still covers absent-WITHOUT-death-entry snakes (the
    // packet-loss safety it was built for); a real death never waits for it.
    if (snap.deadIds && snap.deadIds.length > 0) {
      for (const deadId of snap.deadIds) this.recentDeaths.set(deadId, now);
      // 3 s diagnostic retention.
      for (const [d, at] of this.recentDeaths) if (now - at > 3000) this.recentDeaths.delete(d);
      for (const deadId of snap.deadIds) {
        const t = this.snakes.get(deadId);
        if (!t) continue; // already gone (or never visible here)
        // Respawn-reuse guard (web:538-540): a death from an EARLIER
        // (coalesced) snapshot whose id is already back in THIS snapshot =
        // a respawn reusing the id — keep it (never delete a snake the same
        // frame it respawns under a recycled id).
        if (this.seen.has(deadId) && t.lastSnapTime === now) continue;
        clearSmoothedSegs(deadId);
        this.snakes.delete(deadId);
        // FIX E1 (same reason as above): recycled ids must never inherit a
        // stale cached adapter from the corpse they replaced.
        this._adapterCache.delete(deadId);
      }
      // Consumed — protocol.ts ACCUMULATES dead ids across parses until the
      // manager clears the list here (web:547). Without this the same corpse
      // would be re-deleted on the next snapshot parse.
      snap.deadIds.length = 0;
    }

    // INVISIBLE-TAIL FIX (root cause B): queue spine re-requests for
    // spine-less snakes still visible. Throttle: one request per snake per
    // 2s, max 5 per sighting (≈10s of retrying — after that the organic
    // history is expected to have filled the gap; a snake older than that
    // is rare and self-heals). Requests ride the NEXT consumeSpineRequests()
    // call from GameScreen's frame loop.
    for (const [id, t] of this.snakes) {
      if (!this.seen.has(id) || !t.spineMissing || t.spineReqCount >= 5) continue;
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

    // Web parity (web:609): the visual length follows the Neon Serpents
    // score formula, NOT bodyLen × spacing (bodyLen counts server segments;
    // their real spacing grows with body radius, so bodyLen × spacing
    // underestimates the drawn body for every grown snake).
    const visualLen = computeVisualBodyPx(tracked.score);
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

      // FIX BOT-TURN-JITTER: align initial Catmull-Rom tangent with actual head angle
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
        // Uniform Catmull-Rom basis (tangent continuity across segments)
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

    // Compute exact arc distance along spline between latest snapshot (head)
    // and previous snapshot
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

    // Extend trail if path is shorter than visual body length
    // T49 P0-B: the fabricated extension is capped to the same 120px grace —
    // a temporarily short body is always better than a phantom one.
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
    const visualLen = tracked.bodyLen * SEGMENT_SPACING_ONLINE;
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

  /** Documented web tuning caps (kept for reference — see MAX_EXTRAP_* above). */
  static readonly DEAD_RECKONING = { MAX_EXTRAP_MS, MAX_EXTRAP_PX };

  /** Time-based interpolation alpha for the player snake (playout clock). */
  getPlayerAlpha(): number {
    if (this.lastArrivalAt === 0) return 1;
    const elapsed = nowMs() - this.lastArrivalAt;
    return Math.min(ALPHA_OVERSHOOT, Math.max(0, elapsed / this.playIv));
  }

  /** Build (or refresh) the renderer adapter for a remote snake.
   *  Tier-2: adapters are CACHED per snake id and mutated in place. The SELF
   *  snake goes through the exact same snapshot-interpolation path as every
   *  other snake (web deleted own-snake prediction in 474213f). */
  buildSnakeAdapter(id: string): Snake | null {
    const t = this.snakes.get(id);
    if (!t || !t.pathReady) return null;

    // Safety: if PathBuffer data is empty or corrupted, replace it
    if (!t.path.data || t.path.data.length === 0 || t.path.length === 0) {
      const newCap = Math.max(Math.ceil(t.bodyLen * 3), 300);
      t.path = new PathBuffer(newCap);
      this.rebuildPath(t);
      if (!t.path.data || t.path.data.length === 0 || t.path.length < 2) return null;
    }

    // Ensure headX/headY are valid numbers (PathBuffer getter can return 0
    // if headSegIdx gets corrupted or data array is out of bounds)
    const rawHeadX = t.path.headX;
    const rawHeadY = t.path.headY;
    const headX = typeof rawHeadX === 'number' && isFinite(rawHeadX) ? rawHeadX : t.prevHeadX;
    const headY = typeof rawHeadY === 'number' && isFinite(rawHeadY) ? rawHeadY : t.prevHeadY;
    const safeHeadX = typeof headX === 'number' && isFinite(headX) ? headX : 0;
    const safeHeadY = typeof headY === 'number' && isFinite(headY) ? headY : 0;

    // FIX H1: prevHeadX/Y must be the PREVIOUS snapshot's head, NOT the
    // current head — otherwise the render-time interpolation is a no-op and
    // the camera (and every snake) moves in discrete 20Hz steps.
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
    // FIX E1: refresh the path reference EVERY update — rebuildPath() REPLACES
    // tracked.path with a new PathBuffer whenever capacity is insufficient, so
    // an adapter created earlier still points at the old (frozen) buffer.
    a.path = t.path;

    // ── SMOOTH-TURN (2026-11-29): curved head interpolation ──────────────
    // 1. PLAYOUT CLOCK phase (EMA-smoothed snapshot interval + bounded
    //    HEAD_OVERSHOOT) instead of the raw elapsed/50ms hard clamp.
    // 2. HERMITE CURVE instead of the straight chord — reproduces the
    //    server's circular arc between snapshot heads; opposing headings
    //    fall back to the linear chord.
    // 3. PHASE HANDOVER: u continues from segU0 (see updateSnapshot).
    // JITTER BUFFER (web 474213f): pick the two HISTORY snapshots that
    // bracket the playout time (renderTick) instead of arrival-synchronised
    // elapsed blending — snakes are drawn on a steady server-time clock.
    const nowMsV = nowMs();
    const elapsed = nowMsV - t.lastSnapTime;
    let pHX = t.prevHeadX, pHY = t.prevHeadY, pA = t.prevAngle;
    let tHX = t.targetHeadX, tHY = t.targetHeadY, tA = t.targetAngle;
    let uRaw = t.segU0 + (elapsed / this.playIv) * (1 - t.segU0);
    const h = t.history;
    if (this._clockInit && h.length >= 2) {
      const rt = this.renderTick(nowMsV);
      let i = 0;
      while (i + 1 < h.length && h[i + 1].tick > rt) i++;
      if (i + 1 >= h.length) {
        // older than everything we have — hold the oldest point
        i = h.length - 2;
        uRaw = 0;
      } else {
        const span = Math.max(1, h[i].tick - h[i + 1].tick);
        uRaw = (rt - h[i + 1].tick) / span;
      }
      pHX = h[i + 1].x; pHY = h[i + 1].y; pA = h[i + 1].angle;
      tHX = h[i].x; tHY = h[i].y; tA = h[i].angle;
    }
    const u = Math.min(HEAD_OVERSHOOT, Math.max(0, uRaw));
    const uHermite = Math.min(1, u);
    const uExtra = u - uHermite;
    const blendedAngle = lerpAngle(pA, tA, uHermite);
    const chordDx = tHX - pHX;
    const chordDy = tHY - pHY;
    const chordLenSq = chordDx * chordDx + chordDy * chordDy;
    let blendedHeadX: number;
    let blendedHeadY: number;
    const snapTurn = Math.atan2(Math.sin(tA - pA), Math.cos(tA - pA));
    if (chordLenSq > 0.0001 && Math.cos(snapTurn) > 0) {
      // Inscribed-circle tangents (web:940-956): because server step k moves
      // along targetAngle (angle_k), the circumscribed circle's tangent at
      // vertex k-1 is prevAngle + snapTurn*0.5 and at vertex k is targetAngle
      // + snapTurn*0.5 (whose average equals the chord angle targetAngle).
      const chordLen = Math.sqrt(chordLenSq);
      const t2 = uHermite * uHermite;
      const t3 = t2 * uHermite;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + uHermite;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const v0Ang = pA + snapTurn * 0.5;
      const v1Ang = tA + snapTurn * 0.5;
      const m0x = Math.cos(v0Ang) * chordLen;
      const m0y = Math.sin(v0Ang) * chordLen;
      const m1x = Math.cos(v1Ang) * chordLen;
      const m1y = Math.sin(v1Ang) * chordLen;
      blendedHeadX = h00 * pHX + h10 * m0x + h01 * tHX + h11 * m1x;
      blendedHeadY = h00 * pHY + h10 * m0y + h01 * tHY + h11 * m1y;
      if (uExtra > 0) {
        // Overshoot extension (web:959-963): when u > 1 continue along the
        // circle past the target vertex — NEVER evaluate the Hermite beyond
        // t=1 (the old code fed u up to 1.2 into h00..h11, which curls back).
        const extAng = lerpAngle(v1Ang, v1Ang + snapTurn, uExtra);
        blendedHeadX += Math.cos(extAng) * chordLen * uExtra;
        blendedHeadY += Math.sin(extAng) * chordLen * uExtra;
      }
    } else {
      blendedHeadX = pHX + chordDx * u;
      blendedHeadY = pHY + chordDy * u;
    }
    // Remember where this snake was rendered this frame — updateSnapshot()
    // projects THIS position onto the next snapshot chord (phase handover).
    t.lastBlendX = blendedHeadX;
    t.lastBlendY = blendedHeadY;
    t.lastBlendAngle = blendedAngle;

    // Smooth per-frame path advance at uniform DENSE_STEP along a C1 Hermite
    // arc (web:977-1032) so multi-step frames (30fps / boost / snapshot
    // catch-up) never stamp straight polygonal chords into coils. steps is
    // span-based (capped at 8), so 120Hz displays simply advance fewer
    // sub-steps per frame — no per-frame-distance special-casing needed.
    if (t.pathReady && t.path.length >= 2) {
      const anchorX = t.path.getX(1);
      const anchorY = t.path.getY(1);
      const adx = blendedHeadX - anchorX;
      const ady = blendedHeadY - anchorY;
      const span = Math.sqrt(adx * adx + ady * ady);
      if (span >= DENSE_STEP) {
        const steps = Math.min(8, Math.floor(span / DENSE_STEP));
        // Incoming anchor tangent (from path[2] -> path[1]) & outgoing blendedAngle
        let t0x = adx, t0y = ady;
        if (t.path.length >= 3) {
          const prevX = anchorX - t.path.getX(2);
          const prevY = anchorY - t.path.getY(2);
          const pLen = Math.sqrt(prevX * prevX + prevY * prevY);
          if (pLen > 0.001) {
            t0x = (prevX / pLen) * span;
            t0y = (prevY / pLen) * span;
          }
        }
        const t1x = Math.cos(blendedAngle) * span;
        const t1y = Math.sin(blendedAngle) * span;
        const evalSub = (f: number): [number, number] => {
          const f2 = f * f;
          const f3 = f2 * f;
          const c00 = 2 * f3 - 3 * f2 + 1;
          const c10 = f3 - 2 * f2 + f;
          const c01 = -2 * f3 + 3 * f2;
          const c11 = f3 - f2;
          return [
            c00 * anchorX + c10 * t0x + c01 * blendedHeadX + c11 * t1x,
            c00 * anchorY + c10 * t0y + c01 * blendedHeadY + c11 * t1y,
          ];
        };
        const [x1, y1] = evalSub(DENSE_STEP / span);
        t.path.headX = x1;
        t.path.headY = y1;
        tightenPathCoils(t.path, t.bodyRadius, t.boosting, 10);
        for (let s = 2; s <= steps; s++) {
          const [xs, ys] = evalSub((s * DENSE_STEP) / span);
          t.path.prepend(xs, ys);
          tightenPathCoils(t.path, t.bodyRadius, t.boosting, 10);
        }
        t.path.prepend(blendedHeadX, blendedHeadY);
        const trimCd = (t._trimCountdown ?? 0) - steps;
        if (trimCd <= 0) {
          const visualPx = computeVisualBodyPx(t.score);
          trimPathByArc(t.path, visualPx, 100);
          t._trimCountdown = 12;
        } else {
          t._trimCountdown = trimCd;
        }
      } else if (span > 0.001) {
        t.path.headX = blendedHeadX;
        t.path.headY = blendedHeadY;
      }
    }

    // a.angle carries the per-frame continuous render angle and
    // renderPrevAngle equals it — computeRenderAngle's playout-alpha lerp is
    // a no-op for remote snakes (the self snake included).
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

    // Extrapolation (web:1076-1085, all snakes — the web's player-only
    // SELF_LEAD branch is a net zero with SELF_LEAD_MS=0 and was dropped):
    // fresh snapshot → decay the previously-applied offset back to 0 over
    // EXTRAP_DECAY_MS; stale (snapshot late/missing) → hold position instead
    // of guessing forward (FIX SHAKE).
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

  /** Clear all tracked snakes and their render-side per-snake state. */
  clearAll() {
    for (const id of this.snakes.keys()) {
      clearSmoothedSegs(id);
    }
    this.snakes.clear();
    this._adapterCache.clear(); // Tier-2: adapters reference tracked paths — drop them too
  }

  /** Get all tracked snake IDs */
  getSnakeIds(): string[] {
    return [...this.snakes.keys()];
  }

  /** Get the player's snake ID (FIX MULTI-1: strictly THIS device's snake) */
  getPlayerSnakeId(): string | null {
    return this.playerSnakeId;
  }

  /** FIX MULTI-1: set the authoritative self snake id (from the JOINED
   *  message). Must be called before/at the first snapshot; snapshots are
   *  only sent to joined players, so this always precedes first use. */
  setSelfSnakeId(id: string | null): void {
    this.selfSnakeId = id;
    if (id === null) this.playerSnakeId = null;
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

  /** Remote foods → FoodOrb[] (pooled, zero-alloc).
   *  Tier-2: reuses a pre-allocated array + FoodOrb pool. */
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
      const o = pool[i] as FoodOrbWithOrigin;
      // Map server radius to size: FOOD_RADII = [2.8, 3.8, 5.0] + larger corpse orbs
      o.size = f.r >= 4.4 ? 'large' : f.r >= 3.2 ? 'medium' : 'small';
      o.value = f.r >= 4.4 ? 5 : f.r >= 3.2 ? 3 : 1;
      o.id = i;
      o.x = f.x;
      o.y = f.y;
      // Server position, kept so OnlineFoodPredictor can animate the magnet
      // pull from it and match the orb across food refreshes.
      o.origX = f.x;
      o.origY = f.y;
      o.radius = f.r;
      o.color = f.color;
      o.glowColor = glowMap.get(f.color) || f.color;
      o.magnetized = f.m;
      arr[i] = o;
    }
    return arr;
  }

  /** Build a synthetic GameState for the shared renderer.
   *  Tier-2: reuses the snake Map and the state object (mutated in place).
   *  Consumers render within the frame — nothing retains these objects.
   *
   *  VIEWPORT CULL (web:1173-1215, 2026-12-13 perf fix): building the
   *  Hermite adapter for ALL tracked snakes (up to 500) on EVERY rAF frame
   *  while the render loop culled 90% of them one line later was ~30k
   *  curve evals/sec. Pass cull bounds to skip adapter math for snakes
   *  whose head is well outside the viewport. The player's own adapter is
   *  ALWAYS built (camera + HUD need it every frame). Culling is a
   *  superset of the render cull (bigger margin), so nothing that would
   *  render is skipped; a snake that re-enters view catches its path up on
   *  the next snapshot (the adapter advance is span-based and self-healing
   *  via trimPathByArc). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildGameState(
    snap: GameSnapshot,
    arenaConfig: ArenaConfigLike,
    cull?: { left: number; right: number; top: number; bottom: number } | null,
  ): any {
    const snakeMap = this._snakeMap;
    snakeMap.clear();
    let playerSnake: Snake | null = null;

    // Rebuild the pooled food array from the latest server list every frame
    // (native protocol has no foodSeq gate — web's skip-rebuild is a pure
    // optimization; this also resets predictor-mutated x/y to server truth).
    this.buildFoodArray(snap.foods);

    // Iterate keys directly (getSnakeIds() spread-allocates an array)
    for (const id of this.snakes.keys()) {
      if (cull && id !== this.playerSnakeId) {
        const t = this.snakes.get(id);
        if (t) {
          // body length in px + 800px headway; capped so a giant snake's
          // margin alone can never cover the whole map at high zoom.
          const m = Math.min((t.bodyLen || 0) + 800, 6000);
          if (t.targetHeadX < cull.left - m || t.targetHeadX > cull.right + m ||
              t.targetHeadY < cull.top - m || t.targetHeadY > cull.bottom + m) {
            continue;
          }
        }
      }
      const snake = this.buildSnakeAdapter(id);
      if (snake) {
        snakeMap.set(id, snake);
        // FIX MULTI-1: st.player is THIS device's snake by exact id — the old
        // last-isPlayer-wins scan adopted the other real player's snake as
        // soon as it was tracked after ours (camera/HUD/controls hijack).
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
