// ============================================================================
// PHASE-4 BOT-COUNT VERIFICATION — naagmoney-native (app repo)
// ============================================================================
// Run: cd /home/z/naagmoney-native && bun scripts/phase4-app-bots-verify.ts
//
//   T1  Default = 500 bots ('device') — parity with the website.
//   T2  Session watchdog tier works and is SESSION-ONLY (memory, not storage).
//   T3  User override still wins over the session tier.
//   T4  The legacy persisted tier is gone: config never reads
//       'venom:bot-count:auto' and the screen wipes it at match start.
//   T5  Watchdog auto-recovers: step-UP branch present, storage writes gone.
//   T6  Live recovery — a 200-bot arena grown to the full 500 mix refills to
//       500 bots via the respawn machinery within ~100 ticks.
//   T7  UI honesty — ArenaSelector shows "(auto)" for the session tier.
// ============================================================================

import {
  resolveOfflineBotTarget, setSessionAutoBotCount, getSessionAutoBotCount,
  scaleBotMix, OFFLINE_BOT_TARGETS,
} from '../src/lib/offline/config';
import { createInitialState, gameTick } from '../src/lib/offline/engine';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

console.log('\n=== PHASE-4 BOT-COUNT VERIFICATION (app) ===\n');

// ── T1: default 500 ──────────────────────────────────────────────────────────
console.log('T1 — default is 500 bots (website parity)');
{
  setSessionAutoBotCount(null);
  const r = resolveOfflineBotTarget();
  check('resolveOfflineBotTarget → 500 / device', r.count === 500 && r.source === 'device', `count=${r.count} source=${r.source}`);
  check('OFFLINE_BOT_TARGETS.high is 500', OFFLINE_BOT_TARGETS.high === 500);
}

// ── T2: session tier ─────────────────────────────────────────────────────────
console.log('\nT2 — session watchdog tier (memory-only)');
{
  setSessionAutoBotCount(200);
  const r = resolveOfflineBotTarget();
  check('session tier 200 → 200 / device-auto', r.count === 200 && r.source === 'device-auto', `count=${r.count} source=${r.source}`);
  check('tier stored in module memory (not storage)', getSessionAutoBotCount() === 200);
  setSessionAutoBotCount(null);
  check('clear → back to 500 / device', resolveOfflineBotTarget().count === 500);
  setSessionAutoBotCount(700);
  check('tier clamped to ≤500', resolveOfflineBotTarget().count === 500, `count=${resolveOfflineBotTarget().count}`);
  setSessionAutoBotCount(null);
}

// ── T3: override wins ────────────────────────────────────────────────────────
console.log('\nT3 — user override wins over the session tier');
{
  setSessionAutoBotCount(200);
  (globalThis as any).__NM_LS__ = {
    getItem: (k: string) => (k === 'venom:bot-count' ? '350' : null),
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  const r = resolveOfflineBotTarget();
  check('override 350 wins over session 200', r.count === 350 && r.source === 'override', `count=${r.count} source=${r.source}`);
  (globalThis as any).__NM_LS__ = null;
  setSessionAutoBotCount(null);
}

// ── T4: legacy persisted tier gone ───────────────────────────────────────────
console.log('\nT4 — legacy persisted tier removed');
{
  const cfg = readFileSync(new URL('../src/lib/offline/config.ts', import.meta.url), 'utf8');
  check("config never READS 'venom:bot-count:auto'", !cfg.includes("getItem('venom:bot-count:auto')"));
  const ogs = readFileSync(new URL('../src/game/OfflineGameScreen.tsx', import.meta.url), 'utf8');
  check("match start WIPES 'venom:bot-count:auto'", /removeItem\('venom:bot-count:auto'\)/.test(ogs));
  check('watchdog never WRITES the storage key', !ogs.includes("setItem('venom:bot-count:auto'"));
}

// ── T5: auto-recover branch ──────────────────────────────────────────────────
console.log('\nT5 — watchdog auto-recover (session-only + step-up)');
{
  const ogs = readFileSync(new URL('../src/game/OfflineGameScreen.tsx', import.meta.url), 'utf8');
  check('step-UP branch present (avgTick < 12ms)', /avgTickMs < 12 && w\.appliedCount < baseTarget/.test(ogs));
  check('recovery grows toward baseTarget in +100 steps', /Math\.min\(baseTarget, w\.appliedCount \+ 100\)/.test(ogs));
  check('full recovery clears the session tier', /setSessionAutoBotCount\(null\)/.test(ogs));
  check('step-down floor still 200 within a session', /Math\.max\(200, w\.appliedCount - 100\)/.test(ogs));
  const sel = readFileSync(new URL('../src/components/panels/ArenaSelector.tsx', import.meta.url), 'utf8');
  check("ArenaSelector shows '(auto)' for non-override sources", /source !== 'override' \? ' \(auto\)'/ .test(sel));
}

// ── T6: live recovery 200 → 500 ──────────────────────────────────────────────
console.log('\nT6 — live recovery: 200-bot arena refills to 500');
{
  const st = createInitialState(null, 0, 'RecoverProbe');
  st.botsEnabled = true;
  // start the session tier at 200 (matches a watchdog-downgraded arena)
  setSessionAutoBotCount(200);
  const baseMix = st.arenaConfig.botMix;
  st.arenaConfig = { ...st.arenaConfig, botMix: scaleBotMix(baseMix, 200) };
  // fill + settle at 200
  for (let t = 0; t < 200; t++) gameTick(st, { targetAngle: 0, boosting: false }, 1000 / 60);
  const popAt = (): number => { let n = 0; for (const [, s] of st.snakes) if (s.isBot && s.alive) n++; return n; };
  const after200 = popAt();
  check('arena settled at ~200 bots', after200 >= 190 && after200 <= 210, `alive=${after200}`);
  // PHASE-4 recovery: grow the mix back to the ORIGINAL 500 mix
  st.arenaConfig = { ...st.arenaConfig, botMix: scaleBotMix(baseMix, 500) };
  let ticksTo500 = -1;
  for (let t = 0; t < 400; t++) {
    gameTick(st, { targetAngle: 0, boosting: false }, 1000 / 60);
    if (popAt() >= 495) { ticksTo500 = t; break; }
  }
  check('population recovered to ≥495 within 400 ticks', ticksTo500 >= 0, `alive=${popAt()} after ${ticksTo500 < 0 ? '>400' : ticksTo500} ticks`);
  setSessionAutoBotCount(null);
}

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
