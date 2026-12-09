'use client';

import { Target } from 'lucide-react';
import { SubHeading, Bullet } from './_helpers';

export function SectionChampionships() {
  return (
    <div className="space-y-1">
      <SubHeading>Annual Tournament System</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Championships run on an <strong className="text-slate-200">annual cycle</strong> — one tournament per year.
        </Bullet>
        <Bullet>
          Players register for the <strong className="text-slate-200">current year's</strong> championship through the in-game UI.
        </Bullet>
        <Bullet>
          Rankings are based on accumulated <strong className="text-amber-400">chip totals</strong> during the tournament period.
        </Bullet>
      </ul>

      <SubHeading>Finalization (Jan 1 close) — AUTOMATIC since the Jan-1 automation fix</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-emerald-400">No admin action needed.</strong> On Jan 1 (IST) the first authenticated request triggers the automatic year-close: it ranks the finished year from PRE-reset chips, writes a permanent final-standings snapshot (GameConfig key <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">championship_final_standings_&lt;year&gt;</code>), zeroes every wallet, pays the top-100 prizes into the fresh wallets, inducts the Hall of Fame, and writes the archive — all in ONE protected transaction (same CAS marker as the wallet reset: <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">wallet_reset_year</code>).
        </Bullet>
        <Bullet>
          Wrong winners are now impossible: standings are always computed from year-end (pre-reset) chips, and prizes are always paid AFTER the reset, so winners start the new year holding exactly their prize chips.
        </Bullet>
        <Bullet>
          If an admin already ran the manual finalize BEFORE the flip, the automatic close does not pay twice — it re-credits the prize chips that the reset zeroed, so winners still keep their prizes.
        </Bullet>
        <Bullet>
          Manual fallback (old years / emergencies): <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/admin/championship/finalize</code> with body <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">{`{ "year": 2025 }`}</code> (defaults to the last completed IST calendar year; admin session required). Same ranking, same snapshot, same idempotency.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Idempotency:</strong> once the archive row says payoutsProcessed, both the automatic close and the manual route refuse a second payout — prizes can never be paid twice. Finalizing the current (unfinished) calendar year requires <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">{`{ "force": true }`}</code> (testing only).
        </Bullet>
        <Bullet>
          The Economy tab <strong className="text-red-400">Force wallet reset</strong> button zeroes wallets WITHOUT crowning/paying the championship — do not use it as a year-close (the Jan 1 automatic close is the safe path).
        </Bullet>
        <Bullet>
          Banned players are excluded automatically (same filter as the standings API), so banned accounts can never occupy a prize spot.
        </Bullet>
        <Bullet>
          Manual fallback (e.g. correcting a single player): <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/admin/modify-chips</code> for prizes and <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/hof/induct</code> with <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">{`{ inductionType: "championship", championshipYear, championshipRank }`}</code> for induction — both are audit-logged.
        </Bullet>
      </ul>

      <SubHeading>Hall of Fame</SubHeading>
      <div className="flex items-center gap-1.5 mb-2">
        <Target className="h-3.5 w-3.5 text-yellow-400" />
        <span className="text-[11px] text-slate-500">Top performers are permanently enshrined.</span>
      </div>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          The <strong className="text-amber-400">Top 100 players</strong> by chip count are inducted into the Hall of Fame upon finalization.
        </Bullet>
        <Bullet>
          Hall of Fame entries are permanent records displayed in the championships UI and archived years remain viewable in the player-facing Past Championship Archives section.
        </Bullet>
      </ul>
    </div>
  );
}