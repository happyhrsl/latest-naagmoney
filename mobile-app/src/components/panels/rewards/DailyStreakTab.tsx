// ============================================================================
// DailyStreakTab.tsx — native port of web rewards/daily-streak-tab.tsx
// ============================================================================
// 7-day reward grid + claim action row, Streak Milestones (30/60/90 auto-bonus)
// and the Streak Freeze Shield purchase row. Reward values, streak rules and
// freeze pricing are verbatim from @/lib/game-config (mirror of the web's
// game-config). Grid wrap logic (claimedCount / currentDayIndex) is computed by
// the host exactly like the web's daily-rewards.tsx.
//
// CLAIMS AUDIT 2026-11-25 (live 390×844 vs www.naagmoney.com): every geometry
// matches the web's MOBILE (base/sm) classes — radius scale xl=14/lg=10,
// 4-col grid gap 6, cell p-6, TODAY pill -8, check badge 16 (p-0.5 + w-3),
// ready line 14/20 regular, CLAIM CTA radius 14 pv-8 + Flame 16, milestones
// margins 4/2/4 with a stretch row (cell 3 title wraps → row 121.5), freeze
// icon box radius 14 reward/10-30 with a 20px snowflake, Buy CTA radius 14.

import React, { useEffect, useRef } from 'react';
import { View, Animated, Platform, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, MicroLabel, GradientCTA, getThemeMode, useStyles } from '@/components/ui';
import { CalendarIcon, CheckIcon, FlameIcon, ShieldIcon, SnowflakeIcon, SparklesIcon } from '@/lib/icons';
import { monoFamily } from '@/lib/fonts';
import { fmtChipsIndian } from '@/lib/format-chips';
import {
  DAILY_REWARDS,
  STREAK_MILESTONES,
  STREAK_FREEZE_COST,
  STREAK_FREEZE_MAX,
} from '@/lib/game-config';
import type { PlayerProfile } from '@/state/AuthProvider';
import { timeLabel } from './_time-helpers';

interface DailyStreakTabProps {
  player: PlayerProfile;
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
  player,
  alreadyClaimed,
  currentDayIndex,
  claimedCount,
  dailyBusy,
  freezeBusy,
  nextDailyTime,
  claimedMilestones,
  onDailyClaim,
  onBuyFreeze,
}: DailyStreakTabProps) {
  const isLight = getThemeMode() === 'light';
  const styles = useStyles(makeStyles);
  const freezeMaxed = player.streakFreezes >= STREAK_FREEZE_MAX;
  const freezeUnaffordable = player.bankedChips < STREAK_FREEZE_COST;
  const freezeDisabled = freezeBusy || freezeMaxed || freezeUnaffordable;

  // Spec: grid grid-cols-4 — 4 columns per row, days 5-7 wrap to row 2 (row 2
  // padded with invisible spacer slots to match the web's grid layout).
  const gridRows: Array<Array<number | null>> = [];
  for (let i = 0; i < DAILY_REWARDS.length; i += 4) {
    const row: Array<number | null> = DAILY_REWARDS.slice(i, i + 4).map((_, j) => i + j);
    while (row.length < 4) row.push(null);
    gridRows.push(row);
  }

  // Sparkles pulse before the "ready" line (web <Sparkles animate-spin /> —
  // pulse loop is the native stand-in).
  const sparkle = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const job = Animated.loop(
      Animated.sequence([
        Animated.timing(sparkle, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(sparkle, { toValue: 0, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    job.start();
    return () => job.stop();
  }, [sparkle]);
  const sparkleOpacity = sparkle.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] });

  const renderCell = (idx: number) => {
    const reward = DAILY_REWARDS[idx];
    // Wrap logic (web FIX CLAIMS-GRID): when the streak cycles (day 7 →
    // day 8 plays Day 1 again) the incoming cycle cell shows as "Today",
    // not a stale checkmark from the finished cycle.
    const isToday = idx === currentDayIndex && !alreadyClaimed;
    const isClaimed = idx < claimedCount && !isToday;
    const isFuture = idx > currentDayIndex;
    return (
      <View
        key={idx}
        style={[styles.cell, isToday && styles.cellToday, isClaimed && styles.cellClaimed, isFuture && styles.cellFuture]}
      >
        {isToday && (
          <View style={styles.todayPill}>
            <Text style={styles.todayPillText}>TODAY</Text>
          </View>
        )}
        {isClaimed && (
          <View style={styles.checkBadge}>
            {/* web: Check w-3 h-3 text-slate-950 in a p-0.5 emerald circle */}
            <CheckIcon size={12} color="#020617" />
          </View>
        )}
        <MicroLabel style={isToday ? styles.dayLabelToday : styles.dayLabel}>Day {idx + 1}</MicroLabel>
        {/* R3 (web daily-streak-tab.tsx:56): lucide Calendar tinted per state —
            claimed emerald-500/40 · today emerald-400 · future/missed slate-600. */}
        <CalendarIcon
          size={16}
          color={isClaimed ? 'rgba(16,185,129,0.4)' : isToday ? theme.emerald400 : theme.slate600}
        />
        {/* Value: number + "c" span (web: the c span is ALWAYS text-emerald-400,
            even on the today cell where the number itself is white). */}
        <Text style={[styles.cellValue, isToday && styles.cellValueToday, isClaimed && styles.cellValueClaimed]}>
          {reward}
          <Text style={styles.cellValueC}>c</Text>
        </Text>
      </View>
    );
  };

  return (
    <View style={{ gap: 12 }}>
      {/* 7-day grid */}
      <View style={styles.grid}>
        {gridRows.map((row, r) => (
          <View key={`row-${r}`} style={styles.gridRow}>
            {row.map((idx, c) =>
              idx === null ? <View key={`gap-${c}`} style={styles.gridSpacer} /> : renderCell(idx),
            )}
          </View>
        ))}
      </View>

      {/* Claim actions — spec: flex-col items-center justify-between */}
      <View style={styles.actionRow}>
        <View style={{ alignItems: 'center' }}>
          {alreadyClaimed ? (
            <Text style={styles.actionText}>
              Next daily claim in:{' '}
              <Text style={styles.countdownInline}>{timeLabel(nextDailyTime)}</Text>
            </Text>
          ) : (
            <View style={styles.readyRow}>
              <Animated.View style={{ opacity: sparkleOpacity }}>
                {/* R2 (web daily-streak-tab.tsx:75-76): ready-state sparkle is
                    emerald-400, not amber — 16px (w-4) on the web. */}
                <SparklesIcon size={16} color={theme.emerald400} />
              </Animated.View>
              <Text style={styles.actionReady}>
                Day {currentDayIndex + 1} reward is ready! Claim now.
              </Text>
            </View>
          )}
        </View>
        {alreadyClaimed ? (
          <View style={styles.claimedBtn}>
            <CheckIcon size={16} color={theme.slate500} />
            <Text style={styles.claimedBtnText}>Claimed Today</Text>
          </View>
        ) : (
          <GradientCTA
            label="CLAIM"
            onPress={onDailyClaim}
            disabled={dailyBusy}
            busy={dailyBusy}
            colors={['#10B981', '#14B8A6'] // from-emerald-500 to-teal-500 — NOT remapped in light (live probe)
            }
            textColor={theme.primaryForeground}
            radius={14}
            fontSize={11}
            fontWeight="700"
            icon={<FlameIcon size={16} color={theme.primaryForeground} />}
            letterSpacing={0.55}
            style={[styles.ctaBtn, dailyBusy && styles.ctaDisabled]}
          />
        )}
      </View>

      {/* Streak Milestones */}
      <View style={styles.msCard}>
        <MicroLabel>Streak Milestones</MicroLabel>
        <View style={styles.msRow}>
          {Object.entries(STREAK_MILESTONES).map(([days, info]) => {
            const d = Number(days);
            const hit = player.dailyStreak >= d;
            const claimed = claimedMilestones.has(d);
            return (
              <View key={d} style={[styles.msCell, claimed && styles.msClaimed, hit && !claimed && styles.msHit]}>
                {claimed && (
                  <View style={styles.msCheck}>
                    <CheckIcon size={10} color="#020617" />
                  </View>
                )}
                {hit && !claimed && (
                  <View style={styles.autoPill}>
                    <Text style={styles.autoPillText}>AUTO!</Text>
                  </View>
                )}
                <Text style={styles.msEmoji}>{info.emoji}</Text>
                <Text style={styles.msDays}>{d} Days</Text>
                <Text style={styles.msTitle}>{info.title}</Text>
                <Text style={styles.msReward}>+{fmtChipsIndian(info.reward)}c</Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Streak Freeze */}
      <View style={styles.freezeCard}>
        <View style={styles.freezeLeft}>
          <View style={styles.freezeIconBox}>
            <SnowflakeIcon size={20} color={theme.reward} />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.freezeTitle}>Streak Freeze Shield</Text>
            <Text style={styles.freezeSub}>
              Protects your streak for 1 missed day. You have {player.streakFreezes}/{STREAK_FREEZE_MAX}.
            </Text>
          </View>
        </View>
        <GradientCTA
          label={`BUY (${fmtChipsIndian(STREAK_FREEZE_COST)}C)`}
          onPress={onBuyFreeze}
          disabled={freezeDisabled}
          busy={freezeBusy}
          colors={freezeDisabled
            ? (isLight ? ['#F8FAFC', '#F8FAFC'] : [theme.slate800, theme.slate800])
            : [theme.primary, theme.primary]}
          textColor={freezeDisabled
            ? (isLight ? theme.slate500 : theme.slate500)
            : theme.primaryForeground}
          radius={14}
          fontSize={11}
          fontWeight={isLight ? '800' : '700'} // web light bumps text-primary-foreground to 800 (live probe)
          icon={
            <ShieldIcon
              size={16}
              color={freezeDisabled ? theme.slate500 : theme.primaryForeground}
            />
          }
          letterSpacing={0.55}
          style={[styles.ctaBtn, freezeDisabled && styles.ctaDisabled, styles.freezeBtn]}
        />
      </View>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web: space-y-3 — the tab strip's mb-2.5 provides the top offset, no extra margin here
  grid: { gap: 6 },
  gridRow: { flexDirection: 'row', gap: 6 },
  gridSpacer: { flex: 1 },
  // web cell: p-1.5 rounded-xl border (radius xl = 14 on the web scale)
  cell: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 6,
    paddingHorizontal: 6,
    gap: 4,
  },
  // today: bg-emerald-950/30 border-emerald-400 + ring-1 ring-emerald-500/40
  // (RN: ring via a 1px box-shadow spread; no drop shadow on the live web)
  // today: dark emerald-950/30 + border-emerald-400 · light #ecfdf5 + #34d399 (live probes)
  cellToday: getThemeMode() === 'light'
    ? { backgroundColor: '#ECFDF5', borderColor: '#34D399', boxShadow: '0 0 0 1px rgba(16,185,129,0.4)' }
    : { backgroundColor: 'rgba(2,44,34,0.30)', borderColor: theme.emerald400, boxShadow: '0 0 0 1px rgba(16,185,129,0.4)' },
  cellClaimed: { backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : '#020617', borderColor: 'rgba(16,185,129,0.20)' },
  cellFuture: { opacity: 0.7 },
  // today pill: -top-2 px-2 py-0.5 bg-emerald-500 text-[11px] tracking-wider
  todayPill: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    backgroundColor: '#10B981', // bg-emerald-500 NOT remapped in light (live probe)
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  todayPillText: { color: '#020617', fontSize: 11, lineHeight: 16.5, fontWeight: '700', letterSpacing: 0.55 },
  // claimed check: top-1.5 right-1.5 p-0.5 → 16px circle
  checkBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // MicroLabel renders 10px on the live web (text-[9px] loses the cascade) — lh 15
  dayLabel: { fontSize: 10, lineHeight: 15 },
  dayLabelToday: { fontSize: 10, lineHeight: 15, color: getThemeMode() === 'light' ? 'rgba(4,120,87,0.8)' : 'rgba(110,231,183,0.8)' },
  cellValue: {
    color: theme.emerald400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: -0.275, // web tracking-tight on the reward span
  },
  cellValueToday: { color: theme.foreground },
  cellValueClaimed: { color: theme.slate500 },
  // the "c" suffix is ALWAYS emerald-400 (web span), 2px left margin (ml-0.5)
  cellValueC: { color: theme.emerald400, marginLeft: 2 },
  // milestones card: rounded-xl p-2.5 — MicroLabel mb-3 (12px) before the grid
  msCard: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 10,
    gap: 12,
  },
  msRow: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  // web cell: p-2 rounded-xl border — default/missed bg-slate-900 opacity-60
  msCell: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.slate900, // bg-slate-900: light → #ffffff
    padding: 8,
    alignItems: 'center',
  },
  msHit: { backgroundColor: 'rgba(2,44,34,0.20)', borderColor: 'rgba(16,185,129,0.30)' },
  msClaimed: { backgroundColor: 'rgba(69,26,3,0.20)', borderColor: 'rgba(245,158,11,0.30)' },
  msCheck: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // web: -top-1.5 px-1.5 py-0.5
  autoPill: {
    position: 'absolute',
    top: -6,
    alignSelf: 'center',
    backgroundColor: '#10B981',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  autoPillText: { color: '#020617', fontSize: 11, fontWeight: '700' },
  // web rhythm: emoji text-lg mb-1 (4) → days → title mt-0.5 (2) → reward mt-1 (4)
  msEmoji: { fontSize: 18, lineHeight: 28, marginBottom: 4 },
  msDays: {
    color: theme.foreground,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  msTitle: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginTop: 2 },
  msReward: {
    color: theme.emerald400,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    marginTop: 4,
  },
  // freeze card: rounded-xl p-2.5 flex-col gap-2.5 (web gap-2.5 = 10)
  freezeCard: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 10,
    gap: 10,
  },
  freezeLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // web icon box: w-8 h-8 rounded-xl bg-reward/10 border-reward/30
  freezeIconBox: {
    width: 32,
    height: 32,
    borderRadius: 14,
    backgroundColor: theme.rewardBg10,
    borderWidth: 1,
    borderColor: theme.rewardBorder30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  freezeTitle: { color: theme.foreground, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  freezeSub: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginTop: 0 },
  // web CTA: px-4 py-2 → h = 8+8+max(lh 16.5, icon 16) = 32.5 — no 44px floor,
  // no border (the web gradient buttons render bw 0)
  ctaBtn: {
    minHeight: 32.5, // web: py-8 + lh 16.5 = 32.5 (claims audit 2026-11-25)
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 6,
    borderWidth: 0,
  },
  // web disabled CTA recolors (no opacity dim): disabled:bg-slate-800 disabled:text-slate-500
  ctaDisabled: { opacity: 1 },
  freezeBtn: { alignSelf: 'flex-start' },
  actionRow: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.4)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    padding: 10,
  },
  readyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  actionText: { color: theme.mutedForeground, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  // web ready line: text-sm text-emerald-400 — regular in dark, BOLD in light
  actionReady: { color: theme.emerald400, fontSize: 14, lineHeight: 20, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  countdownInline: {
    color: theme.amber400,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  // claimed CTA: px-4 py-2 bg-slate-950 border-slate-800 text-slate-500 rounded-xl
  claimedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : '#020617',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignSelf: 'center',
    justifyContent: 'center',
  },
  claimedBtnText: {
    color: theme.slate500,
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 16.5,
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  });
}

export default DailyStreakTab;
