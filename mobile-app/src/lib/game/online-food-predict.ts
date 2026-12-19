// ============================================================================
// Online food: instant client-side eating (2026-12-13 audit) — 1:1 web port
// ============================================================================
// Source of truth: venom-arena-client/src/lib/online-food-predict.ts.
//
// Measured in a real browser against a local game server (zero network
// latency): after the player's head touched an orb, the orb stayed on screen
// for 200-380 ms (median) and over 1.1 s for 1 in 10 orbs. On a real internet
// connection the round trip adds to that. Causes:
//   - the server eats on its own 20 Hz tick, using its head position, which is
//     behind the head the player sees (the client draws its own snake ahead
//     to hide latency);
//   - the client only learns about the eat from the next server message;
//   - orbs eaten by other snakes only vanish on the 2 Hz food refresh.
//
// Fix: predict it locally, like the offline game does. Every frame, any orb
// inside a visible snake head's magnet ring is pulled into that head over
// PULL_MS and then hidden. Hidden positions stay hidden across server food
// refreshes for HOLD_MS, which is far longer than the server needs to confirm
// the eat; if the server did NOT eat it (rare), the orb simply reappears.
// This changes only what is drawn — score and chips stay server-authoritative.
// ============================================================================

import type { FoodOrb, Snake } from './types';
import { FOOD_MAGNET_PULL_RADIUS, FOOD_MAGNET_DEATH_RADIUS } from './config';

const PULL_MS = 90;      // orb flies into the head over ~5 frames
const HOLD_MS = 1500;    // keep an eaten orb hidden while the server confirms
const MATCH_PX = 18;     // same orb across refreshes (server magnet drift is small)
const MATCH_SQ = MATCH_PX * MATCH_PX;

/** FoodOrb + the server-position fields the remote manager stamps in
 *  buildFoodArray (web snake/types.ts:42-43 — native ./types.ts does not
 *  carry them yet; see port report). */
export type FoodOrbWithOrigin = FoodOrb & { origX?: number; origY?: number };

interface Hidden { x: number; y: number; t: number }
interface Pull { start: number; head: string }

export class OnlineFoodPredictor {
  private hidden: Hidden[] = [];
  private pulls = new Map<string, Pull>();
  private heads: Array<{ id: string; x: number; y: number; pullR: number; eatR: number }> = [];

  reset(): void {
    this.hidden.length = 0;
    this.pulls.clear();
  }

  /** Mutates `foods` in place (drops eaten orbs, moves orbs being pulled).
   *  `foods` is the render array rebuilt from the server list; orbs carry
   *  their server position in origX/origY. */
  apply(foods: FoodOrb[], snakes: Map<string, Snake>, now: number, selfOverride?: Snake | null): void {
    // Expire old hidden entries.
    let w = 0;
    for (let i = 0; i < this.hidden.length; i++) {
      if (now - this.hidden[i].t < HOLD_MS) this.hidden[w++] = this.hidden[i];
    }
    this.hidden.length = w;

    // Heads of the snakes being drawn (already culled to the viewport).
    const heads = this.heads;
    heads.length = 0;
    for (const [id, s0] of snakes) {
      // Your own snake is drawn at its predicted position — eat from there.
      const s = selfOverride && selfOverride.id === s0.id ? selfOverride : s0;
      if (!s.alive || s.path.length === 0) continue;
      const r = s.bodyRadius || 9;
      heads.push({
        id,
        x: s.path.headX + (s.extrapX ?? 0),
        y: s.path.headY + (s.extrapY ?? 0),
        pullR: r + FOOD_MAGNET_PULL_RADIUS,
        eatR: r + FOOD_MAGNET_DEATH_RADIUS,
      });
    }

    let out = 0;
    for (let i = 0; i < foods.length; i++) {
      const f = foods[i];
      const fo = f as FoodOrbWithOrigin;
      const ox = fo.origX ?? f.x;
      const oy = fo.origY ?? f.y;

      if (this.isHidden(ox, oy)) continue;

      const key = `${Math.round(ox)},${Math.round(oy)}`;
      const pull = this.pulls.get(key);
      if (pull) {
        const h = heads.find((hh) => hh.id === pull.head);
        if (!h) {
          // The snake left view or died — stop pulling, show the orb where it is.
          this.pulls.delete(key);
          f.x = ox; f.y = oy;
          foods[out++] = f;
          continue;
        }
        const t = (now - pull.start) / PULL_MS;
        if (t >= 1) {
          this.pulls.delete(key);
          this.hidden.push({ x: ox, y: oy, t: now });
          continue; // eaten
        }
        const e = t * t;
        f.x = ox + (h.x - ox) * e;
        f.y = oy + (h.y - oy) * e;
        foods[out++] = f;
        continue;
      }

      // Not pulled yet: does any head reach it?
      let grabbed = false;
      for (let k = 0; k < heads.length; k++) {
        const h = heads[k];
        const dx = ox - h.x;
        const dy = oy - h.y;
        const dSq = dx * dx + dy * dy;
        if (dSq <= h.eatR * h.eatR) {
          this.hidden.push({ x: ox, y: oy, t: now });
          grabbed = true;
          break;
        }
        if (dSq <= h.pullR * h.pullR) {
          this.pulls.set(key, { start: now, head: h.id });
          break;
        }
      }
      if (grabbed) continue;
      foods[out++] = f;
    }
    foods.length = out;

    // Drop pull entries whose orb vanished from the server list.
    if (this.pulls.size > 256) {
      for (const [k, p] of this.pulls) if (now - p.start > PULL_MS * 4) this.pulls.delete(k);
    }
  }

  private isHidden(x: number, y: number): boolean {
    const h = this.hidden;
    for (let i = 0; i < h.length; i++) {
      const dx = h[i].x - x;
      const dy = h[i].y - y;
      if (dx * dx + dy * dy <= MATCH_SQ) return true;
    }
    return false;
  }
}
