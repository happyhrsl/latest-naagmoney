// ============================================================================
// Remote Snake Manager — Reconstructs body trails from 20Hz head snapshots
// ============================================================================
// The server sends head positions at 20Hz (every 3 ticks at 60Hz server).
// Each snapshot moves ~6px (BASE_SPEED=2.0 * 3 ticks). The offline renderer
// needs a PathBuffer with ~2px spacing (per-tick density).
//
// Strategy:
// 1. Store head position history (only on new ticks — never duplicate)
// 2. On new snapshot: rebuild dense PathBuffer by CATMULL-ROM smoothing between
//    entries (FIX NET-3 — linear chords rendered turns as "V" polylines)
// 3. Between snapshots: playout-clock alpha (FIX NET-2 — EMA-smoothed snapshot
//    interval + bounded overshoot; raw elapsed/50ms froze on late snapshots)
// 4. The renderer's built-in renderOffX/Y shifts the whole snake smoothly

import { PathBuffer } from '@/lib/snake/pool';
import type { Snake, FoodOrb, SkinRarity } from '@/lib/snake/types';
import type { RemoteFood, GameSnapshot } from './game-socket';
import { SEGMENT_SPACING, BASE_SPEED, FOOD_COLORS, FOOD_GLOW_COLORS, lerpAngle, SPAWN_PROTECTION_MS } from '@/lib/snake/config';
import { clearSmoothedSegs } from '@/components/game/render-snake-atlas';

// ─── History entry per snapshot ──────────────────────────────────────────────

interface PosEntry {
  x: number;
  y: number;
  angle: number;
  tick: number;
}

// ─── Tracked remote snake ────────────────────────────────────────────────────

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
  // Head position history (newest first). Only unique ticks.
  history: PosEntry[];
  // Reusable PathBuffer for renderer (rebuilt on each new snapshot)
  path: PathBuffer;
  // Previous head position and angle (for render-time interpolation)
  prevHeadX: number;
  prevHeadY: number;
  prevAngle: number;
  // Timestamp when the last snapshot was received (for time-based alpha)
  lastSnapTime: number;
  // Whether the path has been initialized with at least 2 points
  pathReady: boolean;
  // Target head position and angle from the latest server snapshot
  targetHeadX: number;
  targetHeadY: number;
  targetAngle: number;
  // FIX O4: dead reckoning — velocity from the last two snapshots (px/ms)
  velX: number;
  velY: number;
  // Forward offset currently applied at render time (world px). On a fresh
  // snapshot it is decayed back to 0 over ~100ms instead of snapping to zero.
  extrapX: number;
  extrapY: number;
  decayFromX: number;
  decayFromY: number;
  decayStart: number;
  // Online bot turn smoothing: arc distance between latest 2 snapshots
  snapDist: number;
  // FIX NET-4: smoothed self-lead offset (player only) — chases the
  // vel*SELF_LEAD_MS target per frame so direction changes are continuous.
  leadX: number;
  leadY: number;
  lastLeadAt: number;
  // T49 ANTI-PHANTOM-TAIL: real-trail spine from the server (first sighting
  // only). Consumed by rebuildPath() to seed the PathBuffer with the TRUE
  // path instead of fabricating a straight full-length tail.
  pendingSpine: number[] | null;
  // INVISIBLE-TAIL FIX (2026-12-02, root cause B): true when this sighting
  // was seeded WITHOUT the server spine (first-sight snapshot dropped by WS
  // backpressure / worker saturation — spineSent was already stamped, so the
  // server never re-attaches on its own). The rendered body then starts as a
  // 120px stub and grows at real speed while the server hitbox is FULL
  // length — up to 5-15s of invisible lethal body for a big snake. The
  // manager queues OP_SPINE_REQ re-requests for these snakes (consume via
  // consumeSpineRequests(); the game screen sends them to the server, which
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
  // PHANTOM-DEATH FIX (RC1 defense-in-depth): performance.now() deadline until
  // which a snake missing from snapshots is HELD (frozen) instead of deleted.
  // 0 = not fading. See VANISH_GRACE_MS below.
  fadingUntil: number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_HISTORY = 600; // 30 seconds at 20Hz — enough for longest snakes
const SNAPSHOT_INTERVAL_MS = 50; // 1000/20 = 50ms between snapshots
const DENSE_STEP = BASE_SPEED; // ~2px between path points (matches offline per-tick density)
// FIX O4 + jitter tuning: dead-reckoning caps — extrapolate a remote snake's
// head along its last velocity for at most 150ms when a snapshot is late, so
// snakes GLIDE through packet loss instead of freeze-then-teleport.
// FIX (jitter): MAX_EXTRAP_PX reduced from 40→15 — the old 40px cap let bots
// overshoot far past their actual position when a snapshot was slightly late,
// then snap back on the next snapshot → visible vibration. 15px is gentler.
const MAX_EXTRAP_MS = 150;
const MAX_EXTRAP_PX = 15;
// FIX O3: constant forward lead for the PLAYER's own snake (world px cap).
// Renders own snake slightly ahead of server truth to cancel a big chunk of
// interpolation+RTT input lag. Constant offset = no oscillation; server keeps
// all collision authority (visual lead ≤30px vs body radius 8-25px).
const SELF_LEAD_MS = 0; // FIX DESYNC: was 75 — gave local snake 18px artificial forward lead that caused screen-to-screen offset + unfair collisions. Now 0 = both screens match.
const MAX_SELF_LEAD_PX = 30;
// FIX (jitter): EXTRAP_DECAY_MS increased from 100→150 — slower decay of the
// extrapolation offset when a fresh snapshot arrives = smoother transition
// (less snap-back vibration).
const EXTRAP_DECAY_MS = 150;
// FIX (jitter): ALPHA_OVERSHOOT reduced from 1.35→1.1 — the old 1.35 let the
// interpolation alpha overshoot 35% past the current snapshot, extrapolating
// bots too far + snapping back → vibration. 1.1 is gentler (10% overshoot max).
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
// FIX NET-4: the self-lead vector used to be recomputed from scratch every
// frame as vel * SELF_LEAD_MS — and vel only updates at the snapshot rate.
// During a turn its DIRECTION stepped at 20Hz, so the whole snake (and the
// camera, which includes the offset) popped sideways up to 30px between
// snapshots — the "connected/disconnected" desync feel. The applied offset now
// chases the target continuously (frame-rate-independent exponential smoothing).
const LEAD_SMOOTH_MS = 90; // time constant (~95% converge in 270ms)
// FIX NET-2: playout clock — when a snapshot is late, alpha may overshoot 1.0
// (extrapolate along the last snapshot step) up to ALPHA_OVERSHOOT instead
// of hard-freezing at the clamp, eliminating the start-stop / braking stutter.
// (ALPHA_OVERSHOOT is declared above with the jitter-tuning comment.)

// T49 ANTI-PHANTOM-TAIL (P0-B defense-in-depth): when no spine arrived (e.g.
// a snapshot dropped for a slow consumer), the old code fabricated a
// SYNTHETIC tail of FULL visual length opposite the heading — up to ~6000 px
// of phantom body for a 1M-score snake, while the server hitbox followed the
// true trail. Players died crossing a region that rendered empty, and the
// elimination banner drew the phantom "tail extended very big". Cap the
// fabricated portion to a small grace stub: the body then GROWS along the
// real path as true history accumulates (honest comet-trail rendering).
const SYNTHETIC_TAIL_MAX_POINTS = 60; // 60 × DENSE_STEP(2px) = 120 px grace

// PHANTOM-DEATH FIX (RC1 defense-in-depth, 2026-12-01): the old removal loop
// deleted a tracked snake the FIRST snapshot that omitted it. Snapshot omissions
// are routine: the server drops render batches under load (worker saturation),
// WS backpressure drops whole snapshots, and the >35 visible-snake cap culls
// by head distance. Each omission made a LIVE snake's body vanish from screen
// while the server hitbox stayed lethal — the player drove into visually clear
// space and died on the invisible body. Now a missing snake is HELD (path
// frozen — safe direction: the hitbox can only move away from a frozen
// drawing) for VANISH_GRACE_MS before deletion. The server-side body-aware
// visibility fix (game-server RC1) is the primary repair; this covers the
// remaining drop paths. 600ms ≈ 12 missed snapshots — far beyond any burst
// drop, short enough that genuinely gone snakes fade quickly.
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
  private lastArrivalAt = 0;

  // ── Tier-2: zero-allocation per-frame reuse ──
  // buildGameState() previously allocated a NEW Map, a NEW adapter object per
  // snake, a NEW array + FoodOrb per food, and a NEW state object EVERY FRAME
  // (~60K objects/sec at 60fps with ~1000 foods) — constant GC churn.
  // All of it is now cached and mutated in place. Consumers use the results
  // within the frame only (renderers never retain across frames).
  private _adapterCache = new Map<string, Snake>();   // stable adapter per snake id
  private _snakeMap = new Map<string, Snake>();       // reused snake map
  private _foodPool: FoodOrb[] = [];                  // FoodOrb free pool (max-ever size)
  private _foodArray: FoodOrb[] = [];                 // reused food array
  private _state: any = null;                         // reused state object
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
   * Called once per frame by the game screen; non-empty results are sent to
   * the server as OP_SPINE_REQ (server clears its spineSent stamp for those
   * ids and re-attaches the real trail in the next snapshot).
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

  /** Update with a new server snapshot. ONLY processes if tick changed. */
  updateSnapshot(snap: GameSnapshot): boolean {
    // Only process if this is a new tick
    if (snap.tick <= this.lastProcessedTick && this.lastProcessedTick > 0) return false;
    this.lastProcessedTick = snap.tick;

    const now = performance.now();

    // FIX NET-2: track the real snapshot arrival gap (clamped to ignore
    // pathological outliers — a single 500ms WiFi hiccup must not drag the
    // playout clock; the overshoot bound covers transient lateness).
    if (this.lastArrivalAt > 0) {
      const gap = Math.min(Math.max(now - this.lastArrivalAt, SNAPSHOT_INTERVAL_MS * 0.5), SNAPSHOT_INTERVAL_MS * 3);
      // FIX (jitter): EMA factor reduced from 0.15→0.08 — a faster EMA let the
      // interval estimate oscillate when snapshots arrived at irregular gaps
      // (30ms, 70ms, 30ms...), making the interpolation alpha wrong → jitter.
      // 0.08 is slower = more stable interval = smoother alpha.
      this.playIv += (gap - this.playIv) * 0.08;
    }
    this.lastArrivalAt = now;

    // Mark all current snakes as unseen (for removal).
    // PERF FIX (2026-12-09, 500-bot lag): reuse a class-level Set instead of
    // allocating a 500-entry Set every frame (20x/sec) — eliminates GC jank.
    this.seen.clear();

    for (const rs of snap.snakes) {
      this.seen.add(rs.id);
      let tracked = this.snakes.get(rs.id);

      if (!tracked) {
        // New snake — initialize
        const pathCap = Math.max(Math.ceil(rs.bl * 3), 300);
        tracked = {
          id: rs.id,
          name: rs.name,
          color: rs.color,
          headColor: rs.sc,  // compact: secondaryColor → sc
          isBot: rs.ib,       // compact: isBot → ib
          isPlayer: rs.ip,    // compact: isPlayer → ip
          skinId: rs.si || 'skin-default',
          rarity: (rs.ra as SkinRarity) || 'common',
          bodyLen: rs.bl,      // compact: bodyLen → bl
          bodyRadius: rs.br,  // compact: bodyRadius → br
          score: rs.score,
          carriedChips: rs.cc || 0,
          boosting: rs.bo,     // compact: boosting → bo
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
          velX: 0, velY: 0,
          extrapX: 0, extrapY: 0,
          decayFromX: 0, decayFromY: 0,
          decayStart: now,
          snapDist: 0,
          leadX: 0, leadY: 0,
          lastLeadAt: now,
          pendingSpine: rs.sp && rs.sp.length >= 4 ? rs.sp : null,
          spineMissing: false,
          lastSpineReqAt: -100000, // IMMEDIATE first request (performance.now() starts at 0)
          spineReqCount: 0,
          segU0: 0,
          lastBlendX: rs.hx,
          lastBlendY: rs.hy,
          lastBlendAngle: rs.angle,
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

        // FIX (turn-jitter): if the bot's direction changed significantly between
        // snapshots, DON'T decay the old extrapolation — snap to 0 instead.
        // The old decay caused a "swing" from the old direction to the new
        // position during turns, repeating every 50ms → visible vibration.
        // Only decay when the directions are similar (smooth continuation).
        // (This only affects bots — the player snake uses the SELF_LEAD path,
        // not the decay path, in buildSnakeAdapter.)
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
              // Direction changed >72° — snap to 0 (no decay swing)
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

      // FIX (bot jitter): INCREMENTAL path update instead of full rebuild.
      // The old code called rebuildPath() every 50ms — the Catmull-Rom spline
      // near the head SWUNG during turns, causing 20Hz body vibration.
      // Now: if the path is already initialized, prepend new head segments
      // (linear interpolation from old head to new head) + trim the tail.
      // The existing body trail is PRESERVED — only the head grows + tail shrinks.
      // This is how the offline engine works (60Hz incremental trail).
      this.updatePathHead(tracked, rs.hx, rs.hy);
    }

    // Remove snakes not in snapshot — with a 600ms VANISH GRACE (RC1).
    // A single omitted snapshot no longer pops a live body out of existence:
    // the snake is held frozen for the grace window (safe direction — the
    // real hitbox can only move AWAY from a frozen drawing), then removed if
    // it stays missing. A snake that reappears clears its fade timer.
    const nowMs = performance.now();
    for (const [id, t] of this.snakes) {
      if (this.seen.has(id)) {
        t.fadingUntil = 0;
        continue;
      }
      if (!t.fadingUntil) {
        // First missed snapshot — start the fade window, keep rendering.
        t.fadingUntil = nowMs + VANISH_GRACE_MS;
        continue;
      }
      if (nowMs >= t.fadingUntil) {
        clearSmoothedSegs(id);
        this.snakes.delete(id);
        // FIX E1: prune the adapter cache too — bot ids are RECYCLED (H9),
        // and a stale cached adapter still references the dead snake's
        // frozen PathBuffer, so a reused id would render a frozen body.
        this._adapterCache.delete(id);
      }
    }

    // ISSUE-3 (owner 2026-12-05: "death converts to food with ~1s delay"):
    // the server now appends an explicit death list to every snapshot. A
    // dead snake is deleted HERE — the same frame its corpse food arrives —
    // instead of sitting out the 600ms grace frozen at full opacity, drawn
    // OVER the corpse food (that overlay was the perceived ~1s conversion).
    // The grace above still covers absent-WITHOUT-death-entry snakes (the
    // packet-loss safety it was built for); a real death never waits for it.
    if (snap.deadIds && snap.deadIds.length > 0) {
      for (const deadId of snap.deadIds) {
        const t = this.snakes.get(deadId);
        if (!t) continue; // already gone (or never visible here)
        clearSmoothedSegs(deadId);
        this.snakes.delete(deadId);
        // FIX E1 (same reason as above): recycled ids must never inherit a
        // stale cached adapter from the corpse they replaced.
        this._adapterCache.delete(deadId);
      }
    }

    // INVISIBLE-TAIL FIX (root cause B): queue spine re-requests for
    // spine-less snakes still visible. Throttle: one request per snake per
    // 2s, max 5 per sighting (≈10s of retrying — after that the organic
    // history is expected to have filled the gap; a snake older than that
    // is rare and self-heals). Requests ride the NEXT consumeSpineRequests()
    // call from the game screen's frame loop.
    for (const [id, t] of this.snakes) {
      if (!this.seen.has(id) || !t.spineMissing || t.spineReqCount >= 5) continue;
      if (now - t.lastSpineReqAt < 2000) continue;
      t.lastSpineReqAt = now;
      t.spineReqCount++;
      this._spineRequests.push(id);
    }

    return true;
  }

  /**
   * FIX (bot jitter): Store the target head position from the latest snapshot.
   * The actual path prepend happens PER RENDER FRAME (60fps) in buildSnakeAdapter,
   * NOT here at 20Hz. This makes the body shape change at 60fps (invisible, same
   * as offline) instead of 20Hz (visible vibration during turns).
   *
   * On the first snapshot (path not ready): do a full rebuild (Catmull-Rom).
   * On subsequent snapshots: just store the target — buildSnakeAdapter will
   * prepend 1 segment (2px) per frame toward this target.
   */
  private updatePathHead(tracked: TrackedSnake, newHeadX: number, newHeadY: number): void {
    // If path isn't ready, do a full rebuild (first time or after corruption)
    if (!tracked.pathReady || tracked.path.length < 2) {
      this.rebuildPath(tracked);
      tracked.targetHeadX = newHeadX;
      tracked.targetHeadY = newHeadY;
      return;
    }
    // Just store the target — the per-frame prepend in buildSnakeAdapter
    // will move the path head toward this target at 60fps (2px per frame).
    tracked.targetHeadX = newHeadX;
    tracked.targetHeadY = newHeadY;
  }

  /** Rebuild a dense PathBuffer from a snake's history */
  private rebuildPath(tracked: TrackedSnake): void {
    // T49 ANTI-PHANTOM-TAIL: consume the server spine FIRST — seed the path
    // with the snake's REAL trail so the rendered body matches the server
    // hitbox from the very first frame. Only falls through to the (capped)
    // synthetic reconstruction when no spine was delivered.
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
    // How many history entries we need to cover the visual body length
    // Each entry is ~6px apart (3 ticks * 2px/tick at base speed)
    const pxPerEntry = BASE_SPEED * 3; // ~6px
    const neededEntries = Math.ceil(visualLen / pxPerEntry) + 5;
    const entries = history.slice(0, Math.min(neededEntries, history.length));

    // Sanity check: ensure PathBuffer has valid data before writing
    if (!tracked.path.data || tracked.path.data.length === 0 || tracked.path.capacity === 0) {
      const safeCap = Math.max(Math.ceil(tracked.bodyLen * 3), 300);
      tracked.path = new PathBuffer(safeCap);
    }

    if (entries.length === 1) {
      // Only one entry — create a synthetic trail behind the head based on angle.
      // T49 P0-B: capped at a 120px grace stub (was FULL visual length — the
      // phantom-tail root cause; see SYNTHETIC_TAIL_MAX_POINTS above).
      const head = entries[0];
      const pathLen = Math.min(
        Math.max(Math.ceil(visualLen / DENSE_STEP) + 5, 10),
        SYNTHETIC_TAIL_MAX_POINTS,
      );
      if (tracked.path.capacity < pathLen) {
        tracked.path = new PathBuffer(pathLen + 50);
      }
      tracked.path.resetTo(head.x, head.y);
      // Append trail behind head
      const backAngle = head.angle + Math.PI; // opposite of heading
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

    // Multiple entries — interpolate between consecutive entries for dense path
    // First, compute total path length from entries
    let totalEntryDist = 0;
    for (let i = 0; i < entries.length - 1; i++) {
      const dx = entries[i + 1].x - entries[i].x;
      const dy = entries[i + 1].y - entries[i].y;
      totalEntryDist += Math.sqrt(dx * dx + dy * dy);
    }

    // Build dense path by CATMULL-ROM smoothing between consecutive entries
    // FIX NET-3: linear chords between 20Hz heads (~9px apart) rendered every
    // turn as a polygon — a hard semicircle came out as a "V" with visible
    // corners, and the head-facing direction (last 5px of path) clicked
    // between chord directions at the snapshot rate. Uniform Catmull-Rom
    // through the same points (endpoints clamped to the first/last segment
    // tangents) yields a smooth arc per pair at the same ~3px density with
    // zero allocations.
    const estimatedPoints = Math.max(Math.ceil(totalEntryDist / DENSE_STEP) + 10, 20);
    if (tracked.path.capacity < estimatedPoints) {
      tracked.path = new PathBuffer(estimatedPoints + 50);
    }

    // Start with head position
    tracked.path.resetTo(entries[0].x, entries[0].y);

    let firstStepCount = 0;
    for (let i = 0; i < entries.length - 1; i++) {
      const p1 = entries[i];
      const p2 = entries[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 0.01) continue; // Skip zero-distance entries

      // FIX BOT-TURN-JITTER: align initial Catmull-Rom tangent with actual head angle
      const p1Angle = typeof p1.angle === 'number' && Number.isFinite(p1.angle) ? p1.angle : 0;
      const p0 = i > 0
        ? entries[i - 1]
        : { x: p1.x + Math.cos(p1Angle) * dist, y: p1.y + Math.sin(p1Angle) * dist, angle: p1Angle, tick: p1.tick };
      const p3 = i + 2 < entries.length ? entries[i + 2] : p2;

      // How many intermediate points to insert between these two entries
      // Distance is ~9px at base speed, step is ~3px, so ~3 points
      const numSteps = Math.max(1, Math.round(dist / DENSE_STEP));
      if (i === 0) firstStepCount = numSteps;

      for (let s = 1; s <= numSteps; s++) {
        const t = s / numSteps;
        const t2 = t * t;
        const t3 = t2 * t;
        // Uniform Catmull-Rom basis (tangent continuity across segments)
        tracked.path.appendTail(
          0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t
            + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2
            + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t
            + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2
            + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        );
      }
    }

    // Compute exact arc distance along spline between latest snapshot (head) and previous snapshot
    let snapDist = 0;
    let prevX = tracked.path.getX(0);
    let prevY = tracked.path.getY(0);
    for (let k = 1; k <= firstStepCount; k++) {
      const kx = tracked.path.getX(k);
      const ky = tracked.path.getY(k);
      snapDist += Math.hypot(kx - prevX, ky - prevY);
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
      // When tailDist is near zero, point opposite of heading (lastEntry.angle + PI), NEVER forward
      const tailAngle = tailDist > 0.01 ? Math.atan2(tailDy, tailDx) : (lastEntry.angle + Math.PI);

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

    // Trim to not exceed visual body length by too much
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

  /**
   * T49 ANTI-PHANTOM-TAIL: seed the PathBuffer from the server's first-sight
   * spine (the snake's REAL trail, head → tail). Dense-resampled to
   * DENSE_STEP so downstream consumers (renderer walk, trim, per-frame
   * prepend) behave exactly as with an organically accumulated path.
   *
   * The seed covers the snake's true body; NO synthetic extension is added —
   * if the snake is young and its real trail is shorter than its visual
   * length, the body simply grows along true head movement from here (the
   * same way a locally-simulated snake grows), so the rendered body can never
   * occupy space the server hitbox doesn't.
   */
  private seedPathFromSpine(tracked: TrackedSnake, spine: number[]): void {
    const visualLen = tracked.bodyLen * SEGMENT_SPACING;
    const estPoints = Math.ceil(visualLen / DENSE_STEP) + 16;
    if (!tracked.path.data || tracked.path.data.length === 0 || tracked.path.capacity === 0 || tracked.path.capacity < estPoints) {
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

  /** T49: append a dense (DENSE_STEP-spaced) resample of one spine chord. */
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

  /** Get time-based interpolation alpha (0..1) for the player snake.
   *  FIX NET-2: divisor is the EMA-smoothed snapshot interval (playout clock)
   *  instead of the hardcoded 50ms, and alpha may overshoot up to
   *  ALPHA_OVERSHOOT when a snapshot is late — the renderer extrapolates along
   *  the last snapshot step (glide) instead of freezing at the clamp.
   *  The overshoot carry is folded into the smoothed lead on the next
   *  snapshot arrival, so there is no snap-back either. */
  getPlayerAlpha(): number {
    if (this.lastArrivalAt === 0) return 1;
    const elapsed = performance.now() - this.lastArrivalAt;
    return Math.min(ALPHA_OVERSHOOT, Math.max(0, elapsed / this.playIv));
  }

  /** Build a Snake adapter for a remote snake (for the shared renderer).
   *  Tier-2: adapters are CACHED per snake id and mutated in place — the old
   *  code allocated a fresh ~30-field object per snake per frame. */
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

    // Ensure headX/headY are valid numbers (PathBuffer getter can return undefined
    // if headSegIdx gets corrupted or data array is out of bounds)
    const rawHeadX = t.path.headX;
    const rawHeadY = t.path.headY;
    const headX = typeof rawHeadX === 'number' && isFinite(rawHeadX) ? rawHeadX : t.prevHeadX;
    const headY = typeof rawHeadY === 'number' && isFinite(rawHeadY) ? rawHeadY : t.prevHeadY;
    const safeHeadX = typeof headX === 'number' && isFinite(headX) ? headX : 0;
    const safeHeadY = typeof headY === 'number' && isFinite(headY) ? headY : 0;

    // FIX H1: prevHeadX/Y must be the PREVIOUS snapshot's head (t.prevHeadX),
    // NOT the current head. The old code set prevHeadX = current head, which made
    // the render-time interpolation a no-op: renderOff = (prev + (cur-prev)*a) - cur = 0.
    // That caused the camera AND every remote snake to move in discrete 20Hz
    // steps (~9px jumps) instead of gliding smoothly between snapshots.
    // The manager already tracks the true previous head in t.prevHeadX/Y —
    // it just was never wired into the adapter (the phantom _prevHx/_prevHy
    // fields were written but never read anywhere, and were TS errors).
    const safePrevX = typeof t.prevHeadX === 'number' && isFinite(t.prevHeadX) ? t.prevHeadX : safeHeadX;
    const safePrevY = typeof t.prevHeadY === 'number' && isFinite(t.prevHeadY) ? t.prevHeadY : safeHeadY;

    // Build (or reuse) the Snake adapter object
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
    // Three changes kill the online turn/coil micro-stutter (all render-only
    // — server collision authority untouched):
    // 1. PLAYOUT CLOCK phase (EMA-smoothed snapshot interval + bounded
    //    HEAD_OVERSHOOT) instead of the raw elapsed/50ms hard clamp. The
    //    clamp froze the head at the last target whenever a snapshot arrived
    //    late (normal network jitter) — the "stuck for a micro second" feel.
    // 2. HERMITE CURVE instead of the straight chord. The server moves at
    //    20Hz — at the tightest coil radius (10px) the heading changes up to
    //    ~27° per 4.8px snapshot step, so rendering straight chords between
    //    snapshot heads produced a visible polygon on every turn/coil, and
    //    the head sprite (rotated by the last-5px path direction) snapped at
    //    20Hz. The Hermite through both snapshot heads with heading tangents
    //    reproduces the server's circular arc almost exactly: for a circular
    //    arc the ideal cubic tangent magnitude is 4R·tan(Δ/4), which equals
    //    the chord length within ~1.5% at server-legal turn rates (≤~40°
    //    per tick; ≤58° while boosting). Straight segments are traced at
    //    constant speed. Opposing headings (dot ≤ 0 — glitch/teleport only)
    //    fall back to the linear chord.
    // 3. PHASE HANDOVER: u continues from segU0 (derived at each arrival by
    //    projecting the rendered head onto the new snapshot chord — see
    //    updateSnapshot) — position continuous across arrivals regardless of
    //    network jitter or burst deliveries.
    const nowMs = performance.now();
    const elapsed = nowMs - t.lastSnapTime;
    const u = Math.min(HEAD_OVERSHOOT, t.segU0 + (elapsed / this.playIv) * (1 - t.segU0));
    const blendedAngle = lerpAngle(t.prevAngle, t.targetAngle, Math.min(u, 1));
    const chordDx = t.targetHeadX - t.prevHeadX;
    const chordDy = t.targetHeadY - t.prevHeadY;
    const chordLenSq = chordDx * chordDx + chordDy * chordDy;
    let blendedHeadX: number;
    let blendedHeadY: number;
    const snapTurn = Math.atan2(Math.sin(t.targetAngle - t.prevAngle), Math.cos(t.targetAngle - t.prevAngle));
    if (chordLenSq > 0.0001 && Math.cos(snapTurn) > 0) {
      // Curved interpolation (Hermite, heading tangents, magnitude = chord).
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
        const maxSegs = Math.ceil(t.bodyLen * SEGMENT_SPACING / DENSE_STEP) + 5;
        t.path.trimTo(maxSegs);
      } else if (dist > 0.001) {
        t.path.headX = blendedHeadX;
        t.path.headY = blendedHeadY;
      }
    }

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
    // FIX O3/O4: compute this frame's render-time extrapolation offset.
    // FIX MULTI-1: the self-lead path applies ONLY to THIS device's snake
    // (exact id). Other real players are remote snakes — they take the
    // interpolation/dead-reckoning path like bots.
    if (id === this.playerSnakeId) {
      // Own snake: constant forward lead along last velocity (input-lag cancel).
      // FIX NET-4: the APPLIED offset chases the target with frame-rate-
      // independent exponential smoothing — vel only updates at the snapshot
      // rate, so the old recompute-from-scratch made the lead direction step
      // at 20Hz during turns (whole-snake/camera sideways pops). The lead is
      // also the carrier for the playout-clock overshoot carry (FIX NET-2),
      // which decays smoothly through the same smoothing.
      let ex = t.velX * SELF_LEAD_MS;
      let ey = t.velY * SELF_LEAD_MS;
      const magSq = ex * ex + ey * ey;
      if (magSq > MAX_SELF_LEAD_PX * MAX_SELF_LEAD_PX) {
        const s = MAX_SELF_LEAD_PX / Math.sqrt(magSq);
        ex *= s; ey *= s;
      }
      const dtLead = Math.min(Math.max(nowMs - t.lastLeadAt, 1), 100);
      t.lastLeadAt = nowMs;
      const k = 1 - Math.exp(-dtLead / LEAD_SMOOTH_MS);
      t.leadX += (ex - t.leadX) * k;
      t.leadY += (ey - t.leadY) * k;
      t.extrapX = t.leadX;
      t.extrapY = t.leadY;
    } else if (elapsed <= SNAPSHOT_INTERVAL_MS) {
      // Fresh snapshot — decay the previously-applied offset back to 0
      const k = Math.max(0, 1 - (nowMs - t.decayStart) / EXTRAP_DECAY_MS);
      t.extrapX = t.decayFromX * k;
      t.extrapY = t.decayFromY * k;
    } else {
      // FIX SHAKE: NO extrapolation — hold position instead of guessing forward
      t.extrapX = 0;
      t.extrapY = 0;
    }
    a.extrapY = t.extrapY;
    return a;
  }

  /** Clear all tracked snakes and their smoothed segment caches. */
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

  /** Convert remote foods to FoodOrb[] for the shared renderer.
   *  Tier-2: reuses a pre-allocated array + FoodOrb pool. The old code
   *  allocated a new array AND a new FoodOrb object per food PER FRAME
   *  (~60K objects/sec at 60fps with 1000 foods) — constant GC churn.
   *  Pool grows to max-ever food count once, then reuses. */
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
      // Map server radius to size: FOOD_RADII = [1.5, 2, 3]
      // Small: 1.5, Medium: 2.0, Large: 3.0 — matches offline exactly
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

  /** Build a synthetic GameState for the shared HUD renderer.
   *  Tier-2: reuses the snake Map and the state object (mutated in place).
   *  Consumers render within the frame — nothing retains these objects. */
  buildGameState(snap: GameSnapshot, arenaConfig: any): any {
    const snakeMap = this._snakeMap;
    snakeMap.clear();
    let playerSnake: Snake | null = null;

    // Tier-2: refresh reused food array/pool from this snapshot
    this.buildFoodArray(snap.foods);

    // Iterate keys directly (getSnakeIds() spread-allocates an array)
    for (const id of this.snakes.keys()) {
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
