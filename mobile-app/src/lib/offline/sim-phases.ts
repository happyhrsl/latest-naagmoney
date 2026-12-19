// Lightweight ALWAYS-ON sub-phase sampler for the offline sim (gameTick).
// (2026-12-13, dbg3 round 2) The whole-sim heartbeat number is flat
// (~9-11ms avg) yet spikes reach 50-115ms and the GPU context eventually
// dies — the spike's OWNER was invisible because the env-gated perf-ticks
// profiler is compiled to a no-op in production. This sampler costs ~10
// performance.now() calls per tick and reports per-phase avg/max over the
// same 10s window as the [VNM] heartbeat.

interface SimPhaseAcc { ms: number; max: number; n: number; }
const _accs: Record<string, SimPhaseAcc> = {};
// Two plain slots instead of a fresh {name,t} object per call: this runs
// ~10× per tick at 60Hz, and the allocations added avoidable GC churn on the
// very devices (phones) this sampler exists to diagnose.
let _curName: string | null = null;
let _curT = 0;

export function simPhaseEnter(name: string): void {
  _curName = name;
  _curT = performance.now();
}

export function simPhaseExit(name: string): void {
  if (_curName !== name) return;
  const dt = performance.now() - _curT;
  _curName = null;
  let a = _accs[name];
  if (!a) a = _accs[name] = { ms: 0, max: 0, n: 0 };
  a.ms += dt;
  if (dt > a.max) a.max = dt;
  a.n++;
}

/** Top phases by window-max, e.g. `col 4.8/40 move 1.5/9 ai 2.1/8` — the
 *  phase whose max matches the whole-sim max is the spike owner. */
export function simPhasesReport(): string {
  const keys = Object.keys(_accs).filter((k) => _accs[k].n > 0);
  if (!keys.length) return '';
  keys.sort((a, b) => _accs[b].max - _accs[a].max);
  return keys
    .map((k) => `${k} ${(_accs[k].ms / _accs[k].n).toFixed(1)}/${Math.round(_accs[k].max)}`)
    .join(' ');
}

/** Called by the debugger heartbeat after printing — syncs the sampler
 *  window to the heartbeat's own 10s window. */
export function simPhasesReset(): void {
  for (const k of Object.keys(_accs)) {
    _accs[k].ms = 0;
    _accs[k].max = 0;
    _accs[k].n = 0;
  }
}
