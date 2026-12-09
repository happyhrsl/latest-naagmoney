// ============================================================================
// DailyRewards.tsx — Claims & Rewards Center (web-identical 5-tab panel)
// ============================================================================
// Native port of venom-arena-client panels/daily-rewards.tsx. Tabs (exact web
// labels + order): Daily Streak | Hourly | Calendar | Bonus | History.
//
// Daily state derives from the player profile exactly like the web host — the
// web server's /api/player/daily is POST-only (claim), there is no status GET.
// Hourly status: GET /api/player/hourly → { canClaim, timeLeftMs } with a 1s
// countdown that refetches at zero. Claims fire haptic('cash') +
// playSfx('cash'); chip changes refresh the player. Freeze purchase fires
// directly from the Buy button (web parity — no confirm modal).
//
// NOTE: the web's Tactical Challenges UI is NOT part of this panel — on the web
// it renders on the home/dashboard page (app/(home)/page.tsx), so the challenges
// card that used to live here was removed for parity. Porting it into
// DashboardPanel is a separate task (outside this file's scope).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Animated, Pressable, StyleSheet, Platform } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, Panel, GradientCTA, GlowBlob, EmptyState, toast, getThemeMode, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { fmtChipsIndian } from '@/lib/format-chips';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { seasonalBonusFor } from '@/lib/game-config';
import { FlameIcon, GiftIcon, SnowflakeIcon } from '@/lib/icons';
import { DailyStreakTab } from './rewards/DailyStreakTab';
import { HourlyTab } from './rewards/HourlyTab';
import { CalendarTab } from './rewards/CalendarTab';
import { BonusTab } from './rewards/BonusTab';
import { HistoryTab } from './rewards/HistoryTab';

// ── Types ──

type ClaimTab = 'daily' | 'hourly' | 'calendar' | 'bonus' | 'history';

interface HistoryEntry {
  id: string;
  type: string;
  reward: number;
  detail: string;
  createdAt: string;
}

/* R1 (web daily-rewards.tsx:55-61 quirk verbatim): FlameIcon on
   daily/hourly/calendar/history, GiftIcon on bonus ONLY. */
const TABS: Array<{ id: ClaimTab; label: string; icon: React.ComponentType<{ size: number; color: string }> }> = [
  { id: 'daily', label: 'Daily Streak', icon: FlameIcon },
  { id: 'hourly', label: 'Hourly', icon: FlameIcon },
  { id: 'calendar', label: 'Calendar', icon: FlameIcon },
  { id: 'bonus', label: 'Bonus', icon: GiftIcon },
  { id: 'history', label: 'History', icon: FlameIcon },
];

// ── Helpers ──

const DAY_MS = 86_400_000;

const asNum = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function utcTodayStr(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function normalizeHistory(raw: unknown): HistoryEntry[] {
  if (!raw || typeof raw !== 'object') return [];
  const entries = (raw as Record<string, unknown>)['entries'];
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((e): HistoryEntry[] => {
    if (!e || typeof e !== 'object') return [];
    const o = e as Record<string, unknown>;
    if (typeof o['id'] !== 'string' || typeof o['type'] !== 'string') return [];
    return [
      {
        id: o['id'],
        type: o['type'],
        reward: asNum(o['reward']),
        detail: typeof o['detail'] === 'string' ? o['detail'] : '',
        createdAt: typeof o['createdAt'] === 'string' ? o['createdAt'] : '',
      },
    ];
  });
}

/** Web RewardFly port — a floating "+X CHIPS — Chips Earned!" burst on claims. */
function RewardFly({ amount, onDone }: { amount: number; onDone: () => void }) {
  const styles = useStyles(makeStyles);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const job = Animated.timing(anim, { toValue: 1, duration: 2000, useNativeDriver: Platform.OS !== 'web' });
    job.start(({ finished }) => {
      if (finished) onDone();
    });
    return () => job.stop();
  }, [anim, onDone]);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -120] });
  const opacity = anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] });
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] });
  return (
    <Animated.View pointerEvents="none" style={[styles.flyWrap, { opacity, transform: [{ translateY }, { scale }] }]}>
      <Text style={styles.flyAmount}>+{fmtChipsIndian(amount)}c</Text>
      <Text style={styles.flyLabel}>Chips Earned!</Text>
    </Animated.View>
  );
}

// ── Main Component ──

export function DailyRewards() {
  const isLight = getThemeMode() === 'light';
  const styles = useStyles(makeStyles);
  const { player, refresh, status } = useAuth();
  const [tab, setTab] = useState<ClaimTab>('daily');
  const [now, setNow] = useState(Date.now());
  const [flyReward, setFlyReward] = useState<number | null>(null);

  // Daily claim state
  const [busy, setBusy] = useState<string | null>(null);

  // Hourly state (GET /api/player/hourly → { canClaim, timeLeftMs, nextReward })
  const [hourly, setHourly] = useState<{ canClaim: boolean; timeLeftMs: number } | null>(null);
  // P2-FETCH-ERRORS: surface fetch failures instead of silently rendering
  // "hourly claim available". Cleared on a successful refetch.
  const [hourlyError, setHourlyError] = useState<string | null>(null);

  // Freeze purchase fires directly from the Buy button (web parity — no modal).

  // History state (GET /api/player/claims/history → { entries, total })
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // P2-FETCH-ERRORS: surface history fetch failures instead of an empty
  // list that looks identical to "no claims in the last 7 days".
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Streak milestone claimed state (ephemeral, mirrors the web host)
  const [claimedMilestones, setClaimedMilestones] = useState<Set<number>>(new Set());

  const aliveRef = useRef(true);
  const hourlyTargetRef = useRef<number | null>(null);
  const [hourlyLeft, setHourlyLeft] = useState<number | null>(null);
  const clearFly = useCallback(() => setFlyReward(null), []);

  // 🎁 gentle bounce (web: header Gift icon animate-bounce).
  const giftBounce = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const job = Animated.loop(
      Animated.sequence([
        Animated.timing(giftBounce, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(giftBounce, { toValue: 0, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    job.start();
    return () => job.stop();
  }, [giftBounce]);
  const giftY = giftBounce.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -3, 0] });

  // Loading skeleton pulse (web: animate-pulse h-64 skeleton).
  const skeletonPulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (status !== 'loading') return;
    const job = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonPulse, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(skeletonPulse, { toValue: 0, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    job.start();
    return () => job.stop();
  }, [skeletonPulse, status]);
  const skeletonOpacity = skeletonPulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] });

  useEffect(() => () => { aliveRef.current = false; }, []);

  // Fetch hourly status — surface fetch errors so the user can tell an
  // API hiccup apart from "nothing to claim right now". (P2-FETCH-ERRORS)
  const fetchHourly = useCallback(async () => {
    try {
      const raw = ((await apiJson<Record<string, unknown>>('/api/player/hourly')) ?? {}) as Record<string, unknown>;
      if (!aliveRef.current) return;
      const canClaim = raw['canClaim'] === true;
      const timeLeftMs = Math.max(0, asNum(raw['timeLeftMs']));
      setHourly({ canClaim, timeLeftMs });
      if (canClaim) {
        hourlyTargetRef.current = null;
        setHourlyLeft(null);
      } else {
        hourlyTargetRef.current = Date.now() + timeLeftMs;
        setHourlyLeft(timeLeftMs);
      }
      setHourlyError(null);
    } catch {
      if (aliveRef.current) setHourlyError("Couldn't load — tap to retry");
    }
  }, []);

  // Fetch history (last 7 days) — surface fetch errors so the empty list
  // state isn't indistinguishable from a failed fetch. (P2-FETCH-ERRORS)
  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const raw = await apiJson<unknown>('/api/player/claims/history');
      if (aliveRef.current) {
        setHistory(normalizeHistory(raw));
        setHistoryError(null);
      }
    } catch {
      if (aliveRef.current) setHistoryError("Couldn't load — tap to retry");
    } finally {
      if (aliveRef.current) setHistoryLoading(false);
    }
  }, []);

  const pid = player?.id ?? null;

  // Initial fetches (hourly on mount; history when the History tab opens —
  // same trigger conditions as the web host).
  useEffect(() => {
    if (pid === null) return;
    void fetchHourly();
  }, [fetchHourly, pid]);

  useEffect(() => {
    if (tab === 'history' && pid !== null) void fetchHistory();
  }, [tab, fetchHistory, pid]);

  // 1s ticker: drives the next-daily-claim countdown and the hourly cooldown
  // (which refetches the moment it hits zero — preserved native behavior).
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      const target = hourlyTargetRef.current;
      if (target !== null) {
        const rem = Math.max(0, target - Date.now());
        setHourlyLeft(rem);
        if (rem <= 0) {
          hourlyTargetRef.current = null;
          void fetchHourly();
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [fetchHourly]);

  /** Shared POST helper: busy-lock, sfx/haptics, sonner toast (web notify parity), reload. */
  const mutate = async (
    key: string,
    path: string,
    body: Record<string, unknown> | null,
    success: (res: Record<string, unknown>) => string,
    celebrate: boolean,
    opts: { after?: () => Promise<void> | void; fallback?: string; fly?: boolean } = {},
  ) => {
    if (busy) return;
    setBusy(key);
    playSfx('click');
    try {
      const res = ((await apiJson<Record<string, unknown>>(path, {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      })) ?? {}) as Record<string, unknown>;
      if (celebrate) {
        haptic('cash');
        playSfx('cash');
      }
      toast.success(success(res));
      if (opts.fly) {
        const reward = asNum(res['reward']);
        if (reward > 0) setFlyReward(reward); // web RewardFly burst
      }
      await refresh();
      if (opts.after) await opts.after();
    } catch (e) {
      // Server rejections carry the web's exact copy via ApiError.message;
      // network failures map to the web's catch copy ('Network error.').
      const m = (e as Error).message ?? '';
      toast.error(m.includes('Network request failed') ? 'Network error.' : m || (opts.fallback ?? 'Network error.'));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  // ── Daily Claim (POST /api/player/daily) ──
  const claimDaily = () => {
    void mutate('daily', '/api/player/daily', null, (res) => {
      const reward = asNum(res['reward']);
      const streak = asNum(res['streak']);
      let m = `+${fmtChipsIndian(reward)} CHIPS! Streak: ${streak} days`;
      const seasonalBonus = res['seasonalBonus'] as { label?: string } | null | undefined;
      if (seasonalBonus && typeof seasonalBonus.label === 'string') m += ` | ${seasonalBonus.label}`;
      if (res['freezeUsed'] === true) m += ' | 🛡️ Streak Freeze consumed — streak protected!';
      const milestone = res['streakMilestone'] as
        | { milestone?: number; reward?: number; title?: string; emoji?: string }
        | null
        | undefined;
      const milestoneNum = milestone?.milestone;
      if (typeof milestoneNum === 'number') {
        m += ` | ${milestone?.emoji ?? ''} ${milestone?.title ?? ''} bonus: +${fmtChipsIndian(asNum(milestone?.reward))}c!`;
        setClaimedMilestones((prev) => new Set([...prev, milestoneNum]));
      }
      return m;
    }, true, { fly: true, fallback: 'Claim failed.' });
  };

  // ── Hourly Claim (POST /api/player/hourly) ──
  const claimHourly = () => {
    void mutate('hourly', '/api/player/hourly', null, (res) => {
      const reward = asNum(res['reward']);
      const levelMultiplier = asNum(res['levelMultiplier'], 1);
      // FIX CLAIMS-RANGE (web): show the multiplier breakdown so the paid
      // amount is never a surprise vs the displayed base range.
      return levelMultiplier > 1
        ? `Hourly micro-claim: +${fmtChipsIndian(reward)} CHIPS (includes ×${levelMultiplier} level bonus)!`
        : `Hourly micro-claim: +${fmtChipsIndian(reward)} CHIPS!`;
    }, true, { fly: true, after: () => fetchHourly(), fallback: 'Hourly claim failed.' });
  };

  // ── Freeze (POST /api/player/streak/freeze) — direct purchase, no modal ──
  const buyFreeze = () => {
    void mutate(
      'freeze',
      '/api/player/streak/freeze',
      null,
      () => '🛡️ Streak Freeze purchased! Your streak is now protected for 1 missed day.',
      false,
      { fallback: 'Failed to buy freeze.' },
    );
  };

  const switchTab = (t: ClaimTab) => {
    if (t === tab) return;
    playSfx('click');
    haptic('tickOn');
    setTab(t);
  };

  // Loading skeleton (web: animate-pulse h-64) + not-signed-in card.
  if (status === 'loading') {
    return (
      <Panel>
        <Animated.View style={[styles.skeleton, { opacity: skeletonOpacity }]}>
          <View style={[styles.skeletonBar, { width: '62%' }]} />
          <View style={[styles.skeletonBar, { width: '84%' }]} />
          <View style={[styles.skeletonBar, { width: '45%' }]} />
        </Animated.View>
      </Panel>
    );
  }
  if (!player) {
    return (
      <Panel>
        <EmptyState title="Not signed in." />
      </Panel>
    );
  }

  // ── Derived (verbatim from the web host) ──
  const today = utcTodayStr();
  const alreadyClaimed = player.lastDailyClaim === today;
  const currentDayIndex = alreadyClaimed ? (player.dailyStreak - 1 + 7) % 7 : player.dailyStreak % 7;
  const claimedCount = alreadyClaimed
    ? ((player.dailyStreak - 1) % 7) + 1
    : player.dailyStreak === 0
      ? 0
      : ((player.dailyStreak - 1) % 7) + 1;
  const nextDailyTime = player.lastDailyClaim
    ? Date.parse(`${player.lastDailyClaim}T00:00:00Z`) + DAY_MS - now
    : 0;
  const seasonal = seasonalBonusFor(today); // year-agnostic — repeats every year

  // ── RENDER ──
  return (
    <View style={{ gap: 14 }}>
      <Panel style={{ gap: 10 }}>
        {/* Decorative emerald glow blob (web: -top-12 -right-12 w-56 h-56 bg-emerald-500/10) */}
        <View pointerEvents="none" style={styles.blobClip}>
          <GlowBlob color="rgba(16,185,129,0.1)" size={224} style={{ top: -48, right: -48 }} />
        </View>

        {/* Header — web page.tsx renders flex-col at 390px: title block, then pills row */}
        <View style={styles.headRow}>
          <View style={styles.titleBlock}>
            <View style={styles.titleRow}>
              <Animated.Text style={{ transform: [{ translateY: giftY }] }}>
                <GiftIcon size={16} color={theme.emerald400} />
              </Animated.Text>
              <Text style={styles.title}>Claims & Rewards Center</Text>
            </View>
            <Text style={styles.sub}>
              Daily streaks, hourly micro-claims, and more. Never miss a reward!
            </Text>
          </View>
          <View style={styles.badgeRow}>
            <View style={styles.streakPill}>
              {/* web: Flame w-3.5 text-amber-500 fill-amber-500 */}
              <FlameIcon size={14} color={isLight ? theme.amber400 : theme.warning} fill={isLight ? theme.amber400 : theme.warning} />
              <Text style={styles.pillVal}>{player.dailyStreak}d</Text>
            </View>
            {player.streakFreezes > 0 && (
              <View style={styles.freezePill}>
                <SnowflakeIcon size={14} color={theme.reward} />
                <Text style={styles.pillValReward}>{player.streakFreezes}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Seasonal Banner */}
        {seasonal && (
          <View style={styles.seasonalBanner}>
            <FlameIcon size={12} color="#FBBF24" style={{ flexShrink: 0 }} />
            <Text style={styles.seasonalText}>
              {seasonal.label} ({seasonal.multiplier}× all rewards today!)
            </Text>
          </View>
        )}

        {/* Tabs */}
        <View style={styles.tabStrip}>
          {TABS.map((t) => {
            const active = tab === t.id;
            const TabIcon = t.icon;
            return (
              <Pressable
                key={t.id}
                style={({ pressed }) => [styles.tabBtn, active && styles.tabBtnActive, pressed && styles.pressed]}
                onPress={() => switchTab(t.id)}
              >
                <View style={styles.tabBtnInner}>
                  <TabIcon size={12} color={active ? theme.emerald300 : theme.slate500} />
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* ═══════ TAB: Daily Streak ═══════ */}
        {tab === 'daily' && (
          <DailyStreakTab
            player={player}
            alreadyClaimed={alreadyClaimed}
            currentDayIndex={currentDayIndex}
            claimedCount={claimedCount}
            dailyBusy={busy === 'daily'}
            freezeBusy={busy === 'freeze'}
            nextDailyTime={nextDailyTime}
            claimedMilestones={claimedMilestones}
            onDailyClaim={claimDaily}
            onBuyFreeze={buyFreeze}
          />
        )}

        {/* ═══════ TAB: Hourly ═══════ */}
        {tab === 'hourly' && (
          <HourlyTab
            hourlyCanClaim={hourly?.canClaim ?? false}
            hourlyTimeLeft={hourlyLeft ?? 0}
            hourlyBusy={busy === 'hourly'}
            onHourlyClaim={claimHourly}
            level={player.level}
            hourlyError={hourlyError}
            onRetryHourly={() => void fetchHourly()}
          />
        )}

        {/* ═══════ TAB: Calendar ═══════ */}
        {tab === 'calendar' && <CalendarTab player={player} />}

        {/* ═══════ TAB: Bonus (promo codes — moved from the web's Ad-Free panel) ═══════ */}
        {tab === 'bonus' && <BonusTab />}

        {/* ═══════ TAB: History ═══════ */}
        {tab === 'history' && (
          <HistoryTab
            history={history}
            historyLoading={historyLoading}
            historyError={historyError}
            onRetryHistory={() => void fetchHistory()}
          />
        )}
      </Panel>

      {flyReward !== null && <RewardFly amount={flyReward} onDone={clearFly} />}
    </View>
  );
}

// rgba values derived from theme tokens (no overlay tokens exist).
function makeStyles() {
  return StyleSheet.create({
  // z -1: the blob must paint ABOVE the panel background but BELOW the static
  // section content (web: the header/tabs are `relative` so they paint over the
  // absolute blob container — claims audit 2026-11-25).
  blobClip: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', borderRadius: theme.radius, zIndex: -1 },
  // web header at 390px: flex-col gap-2.5 pb-2.5 mb-2.5 border-b border-slate-800
  // (the mb-2.5 spacing is provided by the Panel's gap 10 — no marginBottom here)
  headRow: {
    flexDirection: 'column',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingBottom: 10,
  },
  titleBlock: { gap: 0 },
  // h2: text-base font-black tracking-tight flex items-center gap-1.5
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: {
    color: theme.foreground,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  // p: text-[11px] text-slate-400 mt-1 (web lh 16.5)
  // web light bolds text-slate-400 (globals.css [class*="text-slate-"] 700 !important)
  sub: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginTop: 4, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  badgeRow: { flexDirection: 'row', gap: 8 },
  // pill: px-2 py-1 rounded-xl border-amber-500/30 gap-1.5 (radius xl = 14 on the web scale)
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: getThemeMode() === 'light' ? '#FCD34D' : 'rgba(245,158,11,0.30)', // border-amber-500/30: light → #fcd34d
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  freezePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.rewardBorder30,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pillVal: {
    color: theme.foreground,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  pillValReward: {
    color: theme.reward,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  seasonalBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(69,26,3,0.20)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.40)',
    borderRadius: 14,
    padding: 10,
  },
  seasonalText: { color: '#FDE68A', fontSize: 11, lineHeight: 16.5, fontWeight: '700', flexShrink: 1 },
  // tab strip: p-1 rounded-xl border-slate-800/60 gap-1 (radius xl = 14)
  tabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: theme.cardAlt,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: getThemeMode() === 'light' ? '#FDE68A' : 'rgba(30,41,59,0.6)', // border-slate-800/60: light → #fde68a
    padding: 4,
    gap: 4,
  },
  // tab btn: px-2 py-1 rounded-lg (radius lg = 10) — NATURAL width (web tabs wrap:
  // History drops to row 2 at 390px), no flex:1
  tabBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
  },
  tabBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // active tab: dark emerald/20-40 · light bg-emerald-500/20 → #d1fae5, border → #34d399
  tabBtnActive: getThemeMode() === 'light'
    ? { backgroundColor: '#D1FAE5', borderColor: '#34D399' }
    : { backgroundColor: 'rgba(16,185,129,0.20)', borderColor: 'rgba(16,185,129,0.40)' },
  tabText: { color: theme.slate500, fontSize: 10, lineHeight: 15, fontWeight: '700' },
  tabTextActive: { color: theme.emerald300 },
  pressed: { opacity: 0.85 },
  skeleton: {
    height: 256, // web h-64 animate-pulse skeleton
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(30,41,59,0.8)',
    backgroundColor: 'rgba(15,23,42,0.6)',
    padding: 20,
    gap: 16,
    justifyContent: 'center',
  },
  skeletonBar: {
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(30,41,59,0.4)', // slate-800/40
  },
  flyWrap: {
    position: 'absolute',
    top: '33%',
    alignSelf: 'center',
    zIndex: 20,
    backgroundColor: 'rgba(16,185,129,0.20)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.40)',
    borderRadius: 16,
    paddingHorizontal: 24,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 4,
  },
  flyAmount: {
    color: theme.emerald300,
    fontSize: 24,
    fontWeight: '900',
    fontFamily: monoFamily('900'),
    fontVariant: ['tabular-nums'],
  },
  flyLabel: {
    color: theme.emerald400,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  });
}

export default DailyRewards;
