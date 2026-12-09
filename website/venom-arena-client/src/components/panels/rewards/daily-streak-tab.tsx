'use client';

import { Check, Calendar, Flame, Loader2, Sparkles, Shield, Snowflake } from 'lucide-react';
import { fmtChipsIndian as fmtChips } from '@/lib/format-chips';
import { DAILY_REWARDS, STREAK_MILESTONES, STREAK_FREEZE_COST, STREAK_FREEZE_MAX } from '@/lib/game-config';
import { MicroLabel } from '../_panel-primitives';
import { timeLabel } from './_time-helpers';

interface DailyStreakTabProps {
  player: {
    dailyStreak: number;
    streakFreezes: number;
    bankedChips: number;
    lastDailyClaim: string | null;
    referralCode?: string | null;
  };
  alreadyClaimed: boolean;
  currentDayIndex: number;
  claimedCount: number;
  dailyBusy: boolean;
  freezeBusy: boolean;
  nextDailyTime: number;
  claimedMilestones: Set<number>;
  onDailyClaim: () => void;
  onBuyFreeze: () => void;
}

export function DailyStreakTab({
  player, alreadyClaimed, currentDayIndex, claimedCount,
  dailyBusy, freezeBusy, nextDailyTime,
  claimedMilestones, onDailyClaim, onBuyFreeze,
}: DailyStreakTabProps) {
  return (
    <div className="space-y-3 sm:space-y-4 lg:space-y-1">
      {/* 7-day grid */}
      <div className="grid grid-cols-4 sm:grid-cols-4 md:grid-cols-7 gap-1.5 sm:gap-2 sm:gap-3 lg:gap-1">
        {DAILY_REWARDS.map((reward, idx) => {
          // FIX CLAIMS-GRID: when the streak wraps (day 7 → day 8 plays Day 1
          // again), the incoming cycle cell must show as "Today" instead of a
          // stale checkmark from the finished cycle.
          const isToday = idx === currentDayIndex && !alreadyClaimed;
          const isClaimed = idx < claimedCount && !isToday;
          const isFuture = idx > currentDayIndex;
          return (
            <div
              key={idx}
              className={`relative flex flex-col items-center justify-between p-1.5 sm:p-2.5 md:p-4 lg:p-1.5 rounded-xl sm:rounded-2xl border transition-all duration-300 ${
                isToday
                  ? 'bg-emerald-950/30 border-emerald-400 text-white shadow-lg shadow-emerald-950/40 ring-1 ring-emerald-500/40'
                  : isClaimed
                    ? 'bg-slate-950 border-emerald-500/20 text-slate-500'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400'
              } ${isFuture ? 'opacity-70' : ''}`}
            >
              <MicroLabel className={`text-[9px] sm:text-[11px] ${isToday ? 'text-emerald-300/80' : ''}`}>Day {idx + 1}</MicroLabel>
              <Calendar className={`w-4 h-4 sm:w-6 sm:h-7 md:w-7 md:h-7 lg:w-4 lg:h-4 my-1 sm:my-2 md:my-3 lg:my-1 transition-colors ${isClaimed ? 'text-emerald-500/40' : isToday ? 'text-emerald-400 animate-pulse' : 'text-slate-600'}`} aria-hidden />
              <span className={`text-[11px] sm:text-sm md:text-base lg:text-[11px] font-bold font-mono tracking-tight ${isToday ? 'text-white' : isClaimed ? 'text-slate-500' : 'text-emerald-400'}`}>
                {reward}<span className="text-[11px] text-emerald-400 ml-0.5">c</span>
              </span>
              {isClaimed && <div className="absolute top-1.5 lg:top-0.5 right-1.5 lg:right-0.5 bg-emerald-500 rounded-full p-0.5 lg:p-px"><Check className="w-3 h-3 lg:w-2.5 lg:h-2.5 text-slate-950" /></div>}
              {isToday && <div className="absolute -top-2 lg:-top-1 left-1/2 -translate-x-1/2 px-2 lg:px-1 py-0.5 lg:py-px rounded-full bg-emerald-500 text-[11px] font-bold text-slate-950 uppercase tracking-wider whitespace-nowrap">Today</div>}
            </div>
          );
        })}
      </div>

      {/* Claim actions */}
      <div className="bg-slate-950/40 rounded-2xl border border-slate-800 p-2.5 sm:p-4 lg:p-1.5 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4 lg:gap-1">
        <div>
          {alreadyClaimed ? (
            <p className="text-sm lg:text-[11px] text-slate-400">
              Next daily claim in: <span className="font-mono font-bold text-amber-400">{timeLabel(nextDailyTime)}</span>
            </p>
          ) : (
            <p className="text-sm lg:text-[11px] text-emerald-400 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 lg:w-3 lg:h-3 animate-spin" />
              Day {currentDayIndex + 1} reward is ready! Claim now.
            </p>
          )}
        </div>
        {alreadyClaimed ? (
          <button type="button" disabled className="inline-flex items-center gap-1.5 px-4 py-2 sm:px-5 sm:py-2.5 lg:px-2 lg:py-1 bg-slate-950 border border-slate-800 text-slate-500 font-bold rounded-xl text-[11px] sm:text-xs lg:text-[11px] uppercase tracking-wider cursor-not-allowed">
            <Check className="w-4 h-4 lg:w-3 lg:h-3" /> Claimed Today
          </button>
        ) : (
          <div className="flex items-center gap-2 lg:gap-1 flex-wrap">
            <button type="button" onClick={onDailyClaim} disabled={dailyBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 sm:px-5 sm:py-2.5 lg:px-2 lg:py-1 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold rounded-xl text-[11px] sm:text-xs lg:text-[11px] uppercase tracking-wider transition-all shadow-md shadow-emerald-950/40 disabled:opacity-50">
              {dailyBusy ? <Loader2 className="w-4 h-4 lg:w-3 lg:h-3 animate-spin" /> : <Flame className="w-4 h-4 lg:w-3 lg:h-3" />} Claim
            </button>
          </div>
        )}
      </div>

      {/* Streak Milestones */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 sm:p-4 lg:p-1.5">
        <MicroLabel className="mb-3 lg:mb-1 block">Streak Milestones</MicroLabel>
        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 sm:gap-3 lg:gap-1">
          {Object.entries(STREAK_MILESTONES).map(([days, info]) => {
            const d = Number(days);
            const hit = player.dailyStreak >= d;
            const claimed = claimedMilestones.has(d);
            return (
              <div key={d} className={`relative flex flex-col items-center p-2 sm:p-3 lg:p-1.5 rounded-xl border transition ${
                claimed ? 'bg-amber-950/20 border-amber-500/30' : hit ? 'bg-emerald-950/20 border-emerald-500/30' : 'bg-slate-900 border-slate-800 opacity-60'
              }`}>
                <span className="text-lg sm:text-2xl lg:text-base mb-1 lg:mb-0">{info.emoji}</span>
                <span className="text-[11px] font-mono font-bold text-white">{d} Days</span>
                <span className="text-[11px] text-slate-400 mt-0.5">{info.title}</span>
                <span className="text-xs lg:text-[11px] font-bold font-mono text-emerald-400 mt-1 lg:mt-0.5">+{fmtChips(info.reward)}c</span>
                {claimed && <div className="absolute top-1 lg:top-0.5 right-1 lg:right-0.5 bg-amber-500 rounded-full p-0.5 lg:p-px"><Check className="w-2.5 h-2.5 lg:w-2 lg:h-2 text-slate-950" /></div>}
                {hit && !claimed && <div className="absolute -top-1.5 lg:-top-1 left-1/2 -translate-x-1/2 px-1.5 lg:px-1 py-0.5 lg:py-px rounded-full bg-emerald-500 text-[11px] font-bold text-slate-950 uppercase">Auto!</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Streak Freeze */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 sm:p-4 lg:p-1.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-3 lg:gap-1">
        <div className="flex items-center gap-2.5 sm:gap-3 lg:gap-1">
          <div className="w-8 h-8 sm:w-10 sm:h-10 lg:w-6 lg:h-6 rounded-xl bg-reward/10 border border-reward/30 flex items-center justify-center">
            <Snowflake className="w-5 h-5 lg:w-3 lg:h-3 text-reward" />
          </div>
          <div>
            <div className="text-sm lg:text-[11px] font-bold text-white">Streak Freeze Shield</div>
            <div className="text-[11px] text-slate-400">Protects your streak for 1 missed day. You have {player.streakFreezes}/{STREAK_FREEZE_MAX}.</div>
          </div>
        </div>
        <button type="button" onClick={onBuyFreeze} disabled={freezeBusy || player.streakFreezes >= STREAK_FREEZE_MAX || player.bankedChips < STREAK_FREEZE_COST}
          className="inline-flex items-center gap-1.5 px-4 py-2 lg:px-2 lg:py-1 bg-primary hover:bg-gold-bright disabled:bg-slate-800 disabled:text-slate-500 text-primary-foreground font-bold rounded-xl text-[11px] sm:text-xs lg:text-[11px] uppercase tracking-wider transition disabled:cursor-not-allowed shrink-0">
          {freezeBusy ? <Loader2 className="w-4 h-4 lg:w-3 lg:h-3 animate-spin" /> : <Shield className="w-4 h-4 lg:w-3 lg:h-3" />}
          Buy ({fmtChips(STREAK_FREEZE_COST)}c)
        </button>
      </div>
    </div>
  );
}

// timeLabel is imported from ./_time-helpers (canonical — shared with hourly-tab.tsx).
