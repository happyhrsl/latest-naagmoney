'use client';

import { Clock, Gift, Loader2, RefreshCw } from 'lucide-react';
import { HOURLY_REWARD_MIN, HOURLY_REWARD_MAX, levelRewardMultiplier } from '@/lib/game-config';
import { timeLabel } from './_time-helpers';

interface HourlyTabProps {
  hourlyCanClaim: boolean;
  hourlyTimeLeft: number;
  hourlyBusy: boolean;
  onHourlyClaim: () => void;
  /** Player level — drives the reward multiplier shown in the UI.
   *  FIX CLAIMS-RANGE: the tab previously displayed only the BASE 10–150c
   *  range while the API multiplies the roll by the level bonus (up to 4×),
   *  so a level-31+ player saw "10–150" but received e.g. 456c and reported
   *  it as wrong. The displayed range is now the REAL effective range. */
  level: number;
  /** P2-FETCH-ERRORS: when the hourly status fetch fails, surface it here
   *  instead of silently rendering "ready to claim". */
  hourlyError?: string | null;
  onRetryHourly?: () => void;
}

// timeLabel is imported from ./_time-helpers (canonical — shared with daily-streak-tab.tsx).

export function HourlyTab({
  hourlyCanClaim,
  hourlyTimeLeft,
  hourlyBusy,
  onHourlyClaim,
  level,
  hourlyError,
  onRetryHourly,
}: HourlyTabProps) {
  const mult = levelRewardMultiplier(level);
  const effMin = Math.floor(HOURLY_REWARD_MIN * mult);
  const effMax = Math.floor(HOURLY_REWARD_MAX * mult);
  return (
    <div className="space-y-3 sm:space-y-4 lg:space-y-1">
      <div className="rounded-xl border border-info/20 bg-info/10 p-2.5 sm:p-4 lg:p-1 text-[11px] text-info leading-relaxed">
        <strong>HOURLY MICRO-CLAIMS</strong><br />
        Claim {effMin}–{effMax} chips every hour. Small but steady — keeps your wallet alive between matches!
        {mult > 1 && (
          <> Base roll is {HOURLY_REWARD_MIN}–{HOURLY_REWARD_MAX}c, multiplied ×{mult} by your <strong>Level {level}</strong> bonus.</>
        )}
      </div>

      {/* P2-FETCH-ERRORS: inline error banner — only the hourly section is
          affected; the rest of the panel keeps working. */}
      {hourlyError && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/60 bg-slate-950/60 px-3 py-2">
          <span className="text-xs text-slate-500">{hourlyError}</span>
          <button
            type="button"
            onClick={onRetryHourly}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 hover:border-slate-500/60 hover:text-slate-300 text-slate-400 text-[11px] font-bold transition"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      <div className="bg-slate-950/40 rounded-2xl border border-slate-800 p-4 sm:p-6 lg:p-2 flex flex-col items-center gap-4 lg:gap-1">
        <div className="w-14 h-14 sm:w-20 sm:h-20 lg:w-10 lg:h-10 rounded-full bg-reward/10 border-2 border-reward/30 flex items-center justify-center">
          <Clock className={`w-8 h-8 lg:w-5 lg:h-5 ${hourlyCanClaim ? 'text-reward' : 'text-slate-500'}`} />
        </div>
        {hourlyCanClaim ? (
          <>
            <p className="text-sm lg:text-[11px] text-reward font-bold">Micro-claim is ready!</p>
            <button type="button" onClick={onHourlyClaim} disabled={hourlyBusy}
              className="inline-flex items-center gap-2 lg:gap-1 px-4 py-2 sm:px-6 sm:py-3 lg:px-2 lg:py-1 bg-gradient-to-r from-gold to-bronze hover:from-gold-bright hover:to-bronze text-primary-foreground font-bold rounded-xl text-[11px] sm:text-sm lg:text-[11px] uppercase tracking-wider transition-all shadow-lg shadow-gold-dark/40 disabled:opacity-50">
              {hourlyBusy ? <Loader2 className="w-5 h-5 lg:w-3 lg:h-3 animate-spin" /> : <Gift className="w-5 h-5 lg:w-3 lg:h-3" />} Claim {effMin}–{effMax}c
            </button>
          </>
        ) : (
          <>
            <p className="text-sm lg:text-[11px] text-slate-400">Next claim in:</p>
            <span className="text-xl sm:text-3xl lg:text-xl font-mono font-black text-white tabular-nums">{timeLabel(hourlyTimeLeft)}</span>
            <button type="button" disabled className="inline-flex items-center gap-2 lg:gap-1 px-4 py-2 sm:px-6 sm:py-3 lg:px-2 lg:py-1 bg-slate-800 border border-slate-700 text-slate-500 font-bold rounded-xl text-[11px] sm:text-sm lg:text-[11px] uppercase tracking-wider cursor-not-allowed">
              <Clock className="w-5 h-5 lg:w-3 lg:h-3" /> Cooling Down
            </button>
          </>
        )}
      </div>
    </div>
  );
}
