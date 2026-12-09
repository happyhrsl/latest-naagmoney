// ============================================================================
// CalendarTab.tsx — native port of web rewards/calendar-tab.tsx
// ============================================================================
// Monthly UTC claim calendar (GET /api/player/claims/calendar → { claimedDates:
// string[] }), stats row, month grid + legend, and the Refer & Earn card with
// expo-clipboard copy (the web uses navigator.clipboard + toast).
//
// CLAIMS AUDIT 2026-11-25 (live 390×844): root gap 16 (space-y-4), stat cards
// p-12 radius-14 with an 18/28 mono-black value, day boxes radius 6 (web
// rounded-sm), 9/13.5 numerals, referral card radius 14 gold/20-bronzeDark/10
// surfaces, code box radius 10 h-38, Copy CTA radius 10 pv-8 ph-12 h-32.

import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { apiJson } from '@/lib/api';
import { theme, MicroLabel, toast, getThemeMode, useStyles } from '@/components/ui';
import { UsersIcon } from '@/lib/icons';
import { monoFamily } from '@/lib/fonts';
import { haptic } from '@/lib/haptics';
import type { PlayerProfile } from '@/state/AuthProvider';

interface CalendarDay {
  date: string;
  dayNum: number;
  claimed: boolean;
  isFuture: boolean;
}

interface CalendarTabProps {
  player: PlayerProfile;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function CalendarTab({ player }: CalendarTabProps) {
  const styles = useStyles(makeStyles);
  const [claimedDates, setClaimedDates] = useState<Set<string>>(new Set());
  const [calendarLoading, setCalendarLoading] = useState(true);

  // FIX CLAIMS-CAL (web): the server records claim days as UTC dates (daily
  // rewards reset at 00:00 UTC), so the grid is built in UTC too. Local time
  // put IST evening claims on the wrong calendar cell.
  const now = useMemo(() => new Date(), []);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth(); // 0-indexed
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const today = now.getUTCDate();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await apiJson<Record<string, unknown>>('/api/player/claims/calendar');
        if (!cancelled && data && Array.isArray(data['claimedDates'])) {
          setClaimedDates(
            new Set(
              (data['claimedDates'] as unknown[]).filter((d): d is string => typeof d === 'string'),
            ),
          );
        }
      } catch {
        /* silent — matches the web's calendar fetch */
      }
      if (!cancelled) setCalendarLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Build days array for the current month.
  const calendarDays: CalendarDay[] = useMemo(() => {
    const days: CalendarDay[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        date: ds,
        dayNum: d,
        claimed: claimedDates.has(ds),
        isFuture: d > today,
      });
    }
    return days;
  }, [year, month, daysInMonth, today, claimedDates]);

  const claimedCount = calendarDays.filter((d) => d.claimed && !d.isFuture).length;

  const copyReferral = async () => {
    if (!player.referralCode) return;
    try {
      await Clipboard.setStringAsync(player.referralCode);
      haptic('tickOn');
      // web parity: notify('Referral code copied!', 'success') → sonner toast
      toast.success('Referral code copied!');
    } catch {
      /* clipboard unavailable — the web silently ignores */
    }
  };

  // Local stat card (web: text-center p-3 rounded-xl bg-slate-950/60 border-slate-800)
  const renderStat = (label: string, value: string, tone: string) => (
    <View key={label} style={styles.statCard}>
      <View style={styles.statLabelWrap}>
        <MicroLabel>{label}</MicroLabel>
      </View>
      <Text style={[styles.statValue, { color: tone }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );

  return (
    <View style={{ gap: 16 }}>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          <Text style={styles.bannerStrong}>
            {MONTH_NAMES[month].toUpperCase()} {year} — CLAIM CALENDAR{'\n'}
          </Text>
          This month's daily claims. Green = claimed, dark = missed, dimmed = upcoming. Days follow the UTC
          clock — daily rewards reset at <Text style={styles.bannerStrong}>00:00 UTC</Text> (05:30 AM IST).
        </Text>
      </View>

      {/* Stats row — web grid-cols-3 gap-3 */}
      <View style={styles.statsRow}>
        {renderStat('Current Streak', `${player.dailyStreak}d`, theme.amber400)}
        {renderStat('Freezes Held', String(player.streakFreezes), theme.reward)}
        {renderStat('This Month', `${claimedCount}/${today}`, theme.emerald400)}
      </View>

      {/* Monthly grid */}
      <View style={styles.gridWrap}>
        {calendarLoading ? (
          // web: py-6 text-[11px] text-slate-500 — plain text, no spinner
          <View style={styles.loadingRow}>
            <Text style={styles.loadingText}>Loading calendar...</Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {calendarDays.map((d) => (
              <View key={d.date} style={styles.cell}>
                <View
                  style={[
                    styles.dayBox,
                    d.claimed && styles.dayBoxClaimed,
                    !d.claimed && d.isFuture && styles.dayBoxFuture,
                    !d.claimed && !d.isFuture && styles.dayBoxMissed,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNum,
                      d.claimed && styles.dayNumClaimed,
                      !d.claimed && d.isFuture && styles.dayNumFuture,
                    ]}
                  >
                    {d.dayNum}
                  </Text>
                </View>
                <Text style={styles.cellLabel} numberOfLines={1}>
                  {MONTH_NAMES[month].slice(0, 3)} {d.dayNum}
                </Text>
              </View>
            ))}
          </View>
        )}
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: '#10B981' }]} />
            <Text style={styles.legendText}>Claimed</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: getThemeMode() === 'light' ? '#F8FAFC' : '#1E293B' }]} />
            <Text style={styles.legendText}>Missed</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: getThemeMode() === 'light' ? 'rgba(255,255,255,0.4)' : 'rgba(15,23,42,0.4)' }]} />
            <Text style={styles.legendText}>Upcoming</Text>
          </View>
        </View>
      </View>

      {/* Referral section */}
      <View style={styles.referralCard}>
        <View style={styles.refTitleRow}>
          {/* R5 (web calendar-tab.tsx:129): lucide Users text-gold — replaces 👥 */}
          <UsersIcon size={16} color={theme.gold} />
          <Text style={styles.refTitle}>Refer &amp; Earn</Text>
        </View>
        <Text style={styles.refBody}>
          Share your referral code. When your friend plays 5 matches, you both get{' '}
          <Text style={styles.refReward}>2,500c</Text>!
        </Text>
        {player.referralCode ? (
          <View style={styles.codeRow}>
            <View style={styles.codeBox}>
              <Text style={styles.codeText}>{player.referralCode}</Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
              onPress={() => void copyReferral()}
            >
              <Text style={styles.copyBtnText}>Copy</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.genText}>Generating your referral code...</Text>
        )}
      </View>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web: rounded-xl border-slate-800 bg-slate-950/60 p-4 text-[11px] text-slate-300
  banner: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 16,
  },
  bannerText: { color: theme.slate300, fontSize: 11, lineHeight: 17.9, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  bannerStrong: { color: theme.slate300, fontWeight: '700' },
  // web: grid-cols-3 gap-3 (12px)
  statsRow: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  // web stat: text-center p-3 rounded-xl bg-slate-950/60 border-slate-800 (radius 14)
  statCard: {
    flex: 1,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    paddingTop: 19, // 12 padding + 7 label offset (live-measured label top +20)
    paddingBottom: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  statLabelWrap: { marginBottom: 15 },
  // web value: text-lg font-mono font-black mt-1 (18/28)
  statValue: {
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '900',
    fontFamily: monoFamily('900'),
    fontVariant: ['tabular-nums'],
  },
  gridWrap: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 16,
  },
  loadingRow: { paddingVertical: 24, alignItems: 'center' },
  loadingText: { color: theme.slate500, fontSize: 11, lineHeight: 16.5 },
  // web: grid-cols-7 gap-x-1 gap-y-0.5 (col gap 4, row gap 2 — no cell padding)
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 4, rowGap: 2 },
  cell: { width: '13.26%', alignItems: 'center' },
  // web: w-full h-4 rounded-sm (radius sm = 6 on the web scale)
  dayBox: {
    width: '100%',
    height: 16,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBoxClaimed: { backgroundColor: '#10B981' }, // bg-emerald-500 NOT remapped in light (live probe)
  dayBoxFuture: { backgroundColor: getThemeMode() === 'light' ? 'rgba(255,255,255,0.4)' : 'rgba(15,23,42,0.4)' },
  dayBoxMissed: { backgroundColor: getThemeMode() === 'light' ? '#F8FAFC' : 'rgba(30,41,59,0.6)' },
  // web num: text-[9px] font-mono font-bold (lh 13.5)
  dayNum: {
    color: theme.slate500,
    fontSize: 9,
    lineHeight: 13.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  dayNumClaimed: { color: theme.foreground }, // text-white: light → #0f172a (live probe)
  dayNumFuture: { color: theme.slate600 }, // text-slate-600: light → #334155
  // web label: text-[7px] font-mono text-slate-500 mt-px leading-none (lh 7)
  cellLabel: {
    color: theme.slate500,
    fontSize: 7,
    lineHeight: 7,
    fontFamily: monoFamily('400'),
    marginTop: 1,
    textAlign: 'center',
  },
  legendRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendSwatch: { width: 12, height: 12, borderRadius: 2 },
  legendText: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  // web: rounded-xl border-gold/20 bg-bronze-dark/10 p-4 (radius 14)
  referralCard: {
    backgroundColor: theme.bronzeDarkBg10,
    borderWidth: 1,
    borderColor: theme.goldBorder20,
    borderRadius: 14,
    padding: 16,
    gap: 8,
  },
  refTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  refTitle: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  // web body: text-[11px] text-slate-400 mb-3 (12px before the code row; gap 8 + mb 4)
  refBody: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginBottom: 4, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  refReward: { color: theme.emerald400, fontWeight: '700' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web code: bg-slate-950 border-slate-800 rounded-lg px-3 py-2 text-sm (radius 10, h 38)
  codeBox: {
    flex: 1,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : '#020617',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  codeText: {
    color: theme.goldBright,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web Copy: px-3 py-2 rounded-lg text-xs uppercase tracking-wider (h 32)
  copyBtn: {
    backgroundColor: theme.primary,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyBtnText: {
    color: theme.primaryForeground,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  pressed: { opacity: 0.85 },
  genText: { color: theme.slate500, fontSize: 11 },
  });
}

export default CalendarTab;
