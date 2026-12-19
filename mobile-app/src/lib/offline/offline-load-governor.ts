// ============================================================================
// Offline load governor (2026-12-13 audit)
// ============================================================================
// Offline mode simulates the whole arena (500 bots) on the player's device at
// 60 ticks/s. On phones and low-end laptops that load is more than the main
// thread can carry next to rendering: frames go long, the GPU context is lost
// and the game white-screens or the tab crashes (the "offline crash").
//
// This governor watches the measured simulation cost per tick and lowers the
// bot population in small steps while the device is overloaded, then raises
// it again when there is headroom. Capable devices keep the full population;
// weak ones settle at a count they can actually run. Bots removed are the
// ones farthest from the player, so nothing disappears on screen.
// ============================================================================

import type { GameState } from './types';
import { removeBot } from './bot-ai';
import { scaleBotMix } from './config';

type BotMix = GameState['arenaConfig']['botMix'];

export interface OfflineGovernorOptions {
  /** Sim cost per tick (ms) above which the population is reduced. */
  highTickMs?: number;
  /** Sim cost per tick (ms) below which the population may grow back. */
  lowTickMs?: number;
  /** Never go below this many bots. */
  minBots?: number;
  /** Evaluation window (ms). */
  windowMs?: number;
}

export class OfflineLoadGovernor {
  private readonly baseMix: BotMix;
  private readonly baseCount: number;
  private current: number;
  private simMs = 0;
  private ticks = 0;
  private saturatedFrames = 0;
  private frames = 0;
  private windowStart = -1;
  private readonly hi: number;
  private readonly lo: number;
  private readonly min: number;
  private readonly win: number;

  constructor(baseMix: BotMix, opts: OfflineGovernorOptions = {}) {
    this.baseMix = baseMix;
    this.baseCount = mixTotal(baseMix);
    this.current = this.baseCount;
    this.hi = opts.highTickMs ?? 6;
    this.lo = opts.lowTickMs ?? 3;
    this.min = Math.min(this.baseCount, opts.minBots ?? 150);
    this.win = opts.windowMs ?? 3000;
  }

  get botTarget(): number { return this.current; }

  /** Record one frame: total sim time spent and ticks run in that frame.
   *  Returns the new bot target when it changed, else null. */
  record(now: number, simMs: number, ticksThisFrame: number, maxTicks: number): number | null {
    if (this.windowStart < 0) this.windowStart = now;
    this.frames++;
    if (ticksThisFrame > 0) { this.simMs += simMs; this.ticks += ticksThisFrame; }
    if (ticksThisFrame >= maxTicks) this.saturatedFrames++;
    if (now - this.windowStart < this.win) return null;

    const perTick = this.ticks > 0 ? this.simMs / this.ticks : 0;
    const saturatedShare = this.frames > 0 ? this.saturatedFrames / this.frames : 0;
    this.simMs = 0; this.ticks = 0; this.frames = 0; this.saturatedFrames = 0; this.windowStart = now;

    let next = this.current;
    if (perTick > this.hi || saturatedShare > 0.25) {
      next = Math.max(this.min, Math.floor(this.current * 0.85));
    } else if (perTick > 0 && perTick < this.lo && saturatedShare < 0.05 && this.current < this.baseCount) {
      next = Math.min(this.baseCount, this.current + 25);
    }
    if (next === this.current) return null;
    this.current = next;
    return next;
  }

  /** Apply the current target to the game state: rescale the bot mix (which
   *  drives respawns) and remove surplus bots farthest from the player. */
  apply(state: GameState): void {
    const mix = scaleBotMix(this.baseMix, this.current) as BotMix;
    state.arenaConfig = { ...state.arenaConfig, botMix: mix };
    let alive = 0;
    for (const s of state.snakes.values()) if (s.isBot && s.alive) alive++;
    const surplus = alive - this.current;
    if (surplus <= 0) return;
    const px = state.player?.path.headX ?? 0;
    const py = state.player?.path.headY ?? 0;
    const far: Array<{ id: string; d: number }> = [];
    for (const [id, s] of state.snakes) {
      if (!s.isBot || !s.alive) continue;
      const dx = s.path.headX - px, dy = s.path.headY - py;
      far.push({ id, d: dx * dx + dy * dy });
    }
    far.sort((a, b) => b.d - a.d);
    for (let i = 0; i < surplus && i < far.length; i++) {
      removeBot(far[i].id);
      state.snakes.delete(far[i].id);
    }
  }
}

function mixTotal(m: BotMix): number {
  return (m.neon ?? 0) + m.predator + m.coiler + m.baiter + m.interceptor + m.grazer + m.trapper + m.ranked;
}
