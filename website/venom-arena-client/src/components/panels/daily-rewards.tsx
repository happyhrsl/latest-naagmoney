'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  seasonalBonusFor,
} from '@/lib/game-config';
import {
  GlowBlob,
  NotSignedIn,
  notify,
  type ToastFn,
} from './_panel-primitives';
import {
  Gift,
  Flame,
  Snowflake,
} from 'lucide-react';
import { DailyStreakTab } from './rewards/daily-streak-tab';
import { HourlyTab } from './rewards/hourly-tab';
import { CalendarTab } from './rewards/calendar-tab';
import { HistoryTab } from './rewards/history-tab';
import { BonusTab } from './rewards/bonus-tab';

// ── Types ──

interface ClaimsProps {
  onToast?: ToastFn;
}

type ClaimTab = 'daily' | 'hourly' | 'calendar' | 'bonus' | 'history';

interface HistoryEntry {
  id: string;
  type: string;
  reward: number;
  detail: string;
  createdAt: string;
}

// ── Helpers ──

const DAY_MS = 86_400_000;

function utcTodayStr(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function seasonalToday() {
  // Year-agnostic lookup — the same holiday repeats every year without code edits.
  return seasonalBonusFor(utcTodayStr());
}

const TABS: { id: ClaimTab; label: string; icon: typeof Gift }[] = [
  { id: 'daily', label: 'Daily Streak', icon: Flame },
  { id: 'hourly', label: 'Hourly', icon: Flame },
  { id: 'calendar', label: 'Calendar', icon: Flame },
  { id: 'bonus', label: 'Bonus', icon: Gift },
  { id: 'history', label: 'History', icon: Flame },
];

// ── Reward Fly Animation ──

import { fmtChipsIndian as fmtChips } from '@/lib/format-chips';

function RewardFly({ amount, onDone }: { amount: number; onDone: () => void }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGone(true), 2000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (gone) {
      const t = setTimeout(onDone, 500);
      return () => clearTimeout(t);
    }
  }, [gone, onDone]);

  return (
    <div className={`fixed top-1/3 left-1/2 -translate-x-1/2 z-50 pointer-events-none transition-all duration-[2s] ease-out ${gone ? 'opacity-0 -translate-y-32 scale-150' : 'opacity-100 scale-100'}`}>
      <div className="bg-emerald-500/20 border border-emerald-400/40 backdrop-blur-sm rounded-2xl px-6 py-3 text-center shadow-2xl shadow-emerald-950/60">
        <div className="text-2xl font-black font-mono text-emerald-300">+{fmtChips(amount)}c</div>
        <div className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest mt-1">Chips Earned!</div>
      </div>
    </div>
  );
}

// ── Main Component ──

export function DailyRewards({ onToast }: ClaimsProps) {
  const { player, loading, refresh } = useAuth();
  const [tab, setTab] = useState<ClaimTab>('daily');
  const [now, setNow] = useState(Date.now());
  const [flyReward, setFlyReward] = useState<number | null>(null);

  // Daily claim state
  const [dailyBusy, setDailyBusy] = useState(false);

  // Hourly state
  const [hourlyCanClaim, setHourlyCanClaim] = useState(false);
  const [hourlyTimeLeft, setHourlyTimeLeft] = useState(0);
  const [hourlyBusy, setHourlyBusy] = useState(false);
  // P2-FETCH-ERRORS: surface fetch failures instead of silently rendering
  // "hourly claim available". Cleared on a successful refetch.
  const [hourlyError, setHourlyError] = useState<string | null>(null);

  // Freeze state
  const [freezeBusy, setFreezeBusy] = useState(false);

  // History state
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // P2-FETCH-ERRORS: surface history fetch failures instead of an empty
  // list that looks identical to "no claims in the last 7 days".
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Streak milestone claimed state
  const [claimedMilestones, setClaimedMilestones] = useState<Set<number>>(new Set());

  // Timer tick
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Fetch hourly status — surface fetch errors so the user can tell an
  // API hiccup apart from "nothing to claim right now". (P2-FETCH-ERRORS)
  const fetchHourly = useCallback(async () => {
    try {
      const res = await fetch('/api/player/hourly');
      if (!res.ok) { setHourlyError("Couldn't load — tap to retry"); return; }
      const data = await res.json();
      setHourlyCanClaim(data.canClaim);
      setHourlyTimeLeft(data.timeLeftMs);
      setHourlyError(null);
    } catch {
      setHourlyError("Couldn't load — tap to retry");
    }
  }, []);

  // Fetch history (last 7 days) — surface fetch errors so the empty list
  // state isn't indistinguishable from a failed fetch. (P2-FETCH-ERRORS)
  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/player/claims/history');
      if (!res.ok) { setHistoryError("Couldn't load — tap to retry"); return; }
      const data = await res.json();
      setHistory(data.entries);
      setHistoryError(null);
    } catch {
      setHistoryError("Couldn't load — tap to retry");
    } finally { setHistoryLoading(false); }
  }, []);

  // Initial fetches
  useEffect(() => { fetchHourly(); }, [fetchHourly]);
  useEffect(() => { if (tab === 'history') fetchHistory(); }, [tab, fetchHistory]);

  // ── Daily Claim ──
  async function handleDailyClaim() {
    setDailyBusy(true);
    try {
      const res = await fetch('/api/player/daily', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { notify((data as { error?: string })?.error || 'Claim failed.', 'error', onToast); return; }
      const d = data as { reward?: number; streak?: number; freezeUsed?: boolean; streakMilestone?: { milestone: number; reward: number; title: string; emoji: string } | null; seasonalBonus?: { multiplier: number; label: string } | null };
      setFlyReward(d.reward ?? 0);
      let msg = `+${fmtChips(d.reward ?? 0)} CHIPS! Streak: ${d.streak ?? 0} days`;
      if (d.seasonalBonus) msg += ` | ${d.seasonalBonus.label}`;
      if (d.freezeUsed) msg += ' | 🛡️ Streak Freeze consumed — streak protected!';
      if (d.streakMilestone) {
        msg += ` | ${d.streakMilestone.emoji} ${d.streakMilestone.title} bonus: +${fmtChips(d.streakMilestone.reward)}c!`;
        setClaimedMilestones(prev => new Set([...prev, d.streakMilestone!.milestone]));
      }
      notify(msg, 'success', onToast);
      await refresh();
    } catch { notify('Network error.', 'error', onToast); }
    finally { setDailyBusy(false); }
  }

  // ── Hourly Claim ──
  async function handleHourlyClaim() {
    setHourlyBusy(true);
    try {
      const res = await fetch('/api/player/hourly', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { notify((data as { error?: string })?.error || 'Hourly claim failed.', 'error', onToast); return; }
      const d = data as { reward?: number; levelMultiplier?: number };
      setFlyReward(d.reward ?? 0);
      // FIX CLAIMS-RANGE: show the multiplier breakdown so the paid amount is
      // never a surprise vs the displayed base range (e.g. +456c at L31+ =
      // base 114 × 4× level bonus).
      notify(
        d.levelMultiplier && d.levelMultiplier > 1
          ? `Hourly micro-claim: +${fmtChips(d.reward ?? 0)} CHIPS (includes ×${d.levelMultiplier} level bonus)!`
          : `Hourly micro-claim: +${fmtChips(d.reward ?? 0)} CHIPS!`,
        'success', onToast,
      );
      await refresh();
      fetchHourly();
    } catch { notify('Network error.', 'error', onToast); }
    finally { setHourlyBusy(false); }
  }

  // ── Freeze ──
  async function handleBuyFreeze() {
    setFreezeBusy(true);
    try {
      const res = await fetch('/api/player/streak/freeze', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { notify((data as { error?: string })?.error || 'Failed to buy freeze.', 'error', onToast); return; }
      notify('🛡️ Streak Freeze purchased! Your streak is now protected for 1 missed day.', 'success', onToast);
      await refresh();
    } catch { notify('Network error.', 'error', onToast); }
    finally { setFreezeBusy(false); }
  }

  // ── Derived ──
  const today = utcTodayStr();
  const alreadyClaimed = player?.lastDailyClaim === today;
  const currentDayIndex = player ? (alreadyClaimed ? (player.dailyStreak - 1 + 7) % 7 : player.dailyStreak % 7) : 0;
  const claimedCount = player ? (alreadyClaimed ? ((player.dailyStreak - 1) % 7) + 1 : player.dailyStreak === 0 ? 0 : ((player.dailyStreak - 1) % 7) + 1) : 0;
  const nextDailyTime = player?.lastDailyClaim ? new Date(player.lastDailyClaim + 'T00:00:00Z').getTime() + DAY_MS - now : 0;
  const seasonal = seasonalToday();



  if (loading) return <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 animate-pulse h-64" />;
  if (!player) return <NotSignedIn />;

  // ── Tab button helper ──
  function TabBtn({ id, label, icon: Icon }: { id: ClaimTab; label: string; icon: typeof Gift }) {
    return (
      <button
        type="button"
        onClick={() => setTab(id)}
        className={`px-2 py-1 sm:px-3 sm:py-1.5 lg:px-1 lg:py-0.5 rounded-lg text-[10px] sm:text-xs lg:text-[11px] font-bold flex items-center gap-1 sm:gap-1.5 lg:gap-1 transition border ${
          tab === id
            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
            : 'text-slate-500 hover:text-slate-300 border-transparent'
        }`}
      >
        <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-2.5 lg:h-2.5" /> {label}
      </button>
    );
  }

  // ── RENDER ──
  return (
    <div className="relative rounded-2xl border border-slate-800/80 bg-slate-900/60 shadow-md p-2.5 sm:p-5 md:p-6 lg:p-1.5">
      <div className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none">
        <GlowBlob color="bg-emerald-500/10" className="-top-12 -right-12 w-56 h-56" />
      </div>
      {flyReward !== null && <RewardFly amount={flyReward} onDone={() => setFlyReward(null)} />}

      {/* Header */}
      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 lg:gap-1 mb-2.5 sm:mb-4 lg:mb-1 pb-2.5 sm:pb-4 lg:pb-1 border-b border-slate-800">
        <div>
          <h2 className="text-base sm:text-xl md:text-2xl lg:text-[11px] font-sans font-black text-white tracking-tight flex items-center gap-1.5 sm:gap-2.5 lg:gap-1">
            <Gift className="w-4 h-4 sm:w-5.5 sm:h-5.5 lg:w-3 lg:h-3 text-emerald-400 animate-bounce" />
            Claims & Rewards Center
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-400 mt-1 lg:mt-0 max-w-2xl">
            Daily streaks, hourly micro-claims, and more. Never miss a reward!
          </p>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 lg:gap-1">
          <div className="inline-flex items-center gap-1.5 sm:gap-2 lg:gap-1 bg-slate-950 px-2 py-1 sm:px-3 sm:py-1.5 lg:px-1.5 lg:py-0.5 rounded-xl border border-amber-500/30">
            <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-3 lg:h-3 text-amber-500 fill-amber-500" />
            <span className="text-xs sm:text-sm lg:text-[11px] font-bold font-mono text-white">{player.dailyStreak}d</span>
          </div>
          {player.streakFreezes > 0 && (
            <div className="inline-flex items-center gap-1 sm:gap-1.5 lg:gap-1 bg-slate-950 px-2 py-1 sm:px-3 sm:py-1.5 lg:px-1.5 lg:py-0.5 rounded-xl border border-reward/30">
              <Snowflake className="w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-3 lg:h-3 text-reward" />
              <span className="text-xs sm:text-sm lg:text-[11px] font-bold font-mono text-reward">{player.streakFreezes}</span>
            </div>
          )}
        </div>
      </div>

      {/* Seasonal Banner */}
      {seasonal && (
        <div className="mb-2.5 sm:mb-4 lg:mb-1 rounded-xl border border-amber-500/40 bg-amber-950/20 p-2.5 sm:p-3 lg:p-1 text-[11px] text-amber-200 font-bold flex items-center gap-2 lg:gap-1">
          <Flame className="w-4 h-4 lg:w-3 lg:h-3 text-amber-400 shrink-0" />
          {seasonal.label} ({seasonal.multiplier}× all rewards today!)
        </div>
      )}

      {/* Tabs */}
      <div className="relative flex flex-wrap items-center gap-1 sm:gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800/60 mb-2.5 sm:mb-4 lg:mb-1">
        {TABS.map(t => <TabBtn key={t.id} {...t} />)}
      </div>

      {/* ═══════ TAB: Daily Streak ═══════ */}
      {tab === 'daily' && (
        <DailyStreakTab
          player={player}
          alreadyClaimed={alreadyClaimed}
          currentDayIndex={currentDayIndex}
          claimedCount={claimedCount}
          dailyBusy={dailyBusy}
          freezeBusy={freezeBusy}
          nextDailyTime={nextDailyTime}
          claimedMilestones={claimedMilestones}
          onDailyClaim={() => void handleDailyClaim()}
          onBuyFreeze={() => void handleBuyFreeze()}
        />
      )}

      {/* ═══════ TAB: Hourly ═══════ */}
      {tab === 'hourly' && (
        <HourlyTab
          hourlyCanClaim={hourlyCanClaim}
          hourlyTimeLeft={hourlyTimeLeft}
          hourlyBusy={hourlyBusy}
          onHourlyClaim={() => void handleHourlyClaim()}
          level={player?.level ?? 1}
          hourlyError={hourlyError}
          onRetryHourly={() => void fetchHourly()}
        />
      )}

      {/* ═══════ TAB: Calendar ═══════ */}
      {tab === 'calendar' && (
        <CalendarTab
          player={player}
          onToast={onToast}
        />
      )}

      {/* ═══════ TAB: Bonus (promo codes + reward ads, moved from Ad-Free panel) ═══════ */}
      {tab === 'bonus' && (
        <BonusTab onToast={onToast} />
      )}

      {/* ═══════ TAB: History ═══════ */}
      {tab === 'history' && (
        <HistoryTab
          history={history}
          historyLoading={historyLoading}
          historyError={historyError}
          onRetryHistory={() => void fetchHistory()}
        />
      )}
    </div>
  );
}

