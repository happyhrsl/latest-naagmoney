// ============================================================================
// HourlyTab.tsx — native port of web rewards/hourly-tab.tsx
// ============================================================================
// Hourly micro-claim: GET /api/player/hourly supplies { canClaim, timeLeftMs }
// (the host owns the 1s countdown + refetch-on-zero). The displayed claim range
// is the REAL effective range: base roll × levelRewardMultiplier(level) —
// web FIX CLAIMS-RANGE, so the paid amount never surprises vs the shown range.
//
// CLAIMS AUDIT 2026-11-25 (live 390×844): info banner uses the --info oklch
// token surfaces (light flips to #0369a1/#f0f9ff/#7dd3fc via globals.css:471),
// clock circle 56px reward/10-30 with a 32px clock, CTA radius 14 pv-8 with a
// 20px Gift icon + gap-8, cooling CTA slate-800/700 with a 20px clock.

import React from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, GradientCTA, getThemeMode, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { ClockIcon, GiftIcon } from '@/lib/icons';
import { HOURLY_REWARD_MIN, HOURLY_REWARD_MAX, levelRewardMultiplier } from '@/lib/game-config';
import { timeLabel } from './_time-helpers';

interface HourlyTabProps {
  hourlyCanClaim: boolean;
  hourlyTimeLeft: number;
  hourlyBusy: boolean;
  onHourlyClaim: () => void;
  /** Player level — drives the reward multiplier shown in the UI. */
  level: number;
  /** Surfaced when the hourly status fetch fails (web P2-FETCH-ERRORS). */
  hourlyError?: string | null;
  onRetryHourly?: () => void;
}

export function HourlyTab({
  hourlyCanClaim,
  hourlyTimeLeft,
  hourlyBusy,
  onHourlyClaim,
  level,
  hourlyError,
  onRetryHourly,
}: HourlyTabProps) {
  const isLight = getThemeMode() === 'light';
  const styles = useStyles(makeStyles);
  const mult = levelRewardMultiplier(level);
  const effMin = Math.floor(HOURLY_REWARD_MIN * mult);
  const effMax = Math.floor(HOURLY_REWARD_MAX * mult);

  return (
    <View style={{ gap: 12 }}>
      {/* web: rounded-xl border-info/20 bg-info/10 p-2.5 text-[11px] text-info leading-relaxed */}
      <View style={styles.infoBanner}>
        <Text style={styles.infoText}>
          <Text style={styles.infoStrong}>HOURLY MICRO-CLAIMS{'\n'}</Text>
          Claim {effMin}–{effMax} chips every hour. Small but steady — keeps your wallet alive between matches!
        </Text>
        {mult > 1 && (
          <Text style={styles.infoText}>
            {'\n'}Base roll is {HOURLY_REWARD_MIN}–{HOURLY_REWARD_MAX}c, multiplied ×{mult} by your{' '}
            <Text style={styles.infoStrong}>Level {level}</Text> bonus.
          </Text>
        )}
      </View>

      {/* Inline error banner — only the hourly section is affected (web P2-FETCH-ERRORS). */}
      {hourlyError ? (
        <View style={styles.errRow}>
          <Text style={styles.errText}>{hourlyError}</Text>
          <Pressable
            style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            onPress={onRetryHourly}
          >
            <Text style={styles.retryText}>↻ Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.centerCard}>
        <View style={styles.clockCircle}>
          {/* web: Clock w-8 h-8 — reward gold when claimable, slate-500 when cooling */}
          <ClockIcon size={32} color={hourlyCanClaim ? theme.reward : theme.slate500} />
        </View>
        {hourlyCanClaim ? (
          <>
            <Text style={styles.readyText}>Micro-claim is ready!</Text>
            <GradientCTA
              label={`CLAIM ${effMin}–${effMax}C`}
              onPress={onHourlyClaim}
              disabled={hourlyBusy}
              busy={hourlyBusy}
              colors={[theme.gold, theme.bronze]}
              textColor={theme.primaryForeground}
              radius={14}
              fontSize={11}
              fontWeight="700"
              icon={<GiftIcon size={20} color={theme.primaryForeground} />}
              letterSpacing={0.55}
              style={[styles.ctaBtn, hourlyBusy && styles.ctaBusy]}
            />
          </>
        ) : (
          <>
            <Text style={styles.nextText}>Next claim in:</Text>
            <Text style={styles.countdown}>{timeLabel(hourlyTimeLeft)}</Text>
            <View style={styles.coolingBtn}>
              <ClockIcon size={20} color={theme.slate500} />
              <Text style={styles.coolingText}>Cooling Down</Text>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web: rounded-xl border-info/20 bg-info/10 p-2.5 — radius xl = 14
  infoBanner: {
    backgroundColor: theme.infoBg10,
    borderWidth: 1,
    borderColor: theme.infoBorder20,
    borderRadius: 14,
    padding: 10,
  },
  // web light .text-info → #0369a1 BOLD (globals.css:471)
  infoText: { color: theme.infoText, fontSize: 11, lineHeight: 17.9, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  infoStrong: { color: theme.infoText, fontWeight: '700' },
  errRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: 'rgba(30,41,59,0.6)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errText: { color: theme.slate500, fontSize: 12, flexShrink: 1 },
  retryBtn: {
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#0F172A',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pressed: { opacity: 0.85 },
  retryText: { color: theme.slate400, fontSize: 11, fontWeight: '700' },
  // web: rounded-2xl border-slate-800 p-4 gap-4
  centerCard: {
    backgroundColor: 'rgba(2,6,23,0.4)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    gap: 16,
  },
  // web: w-14 h-14 rounded-full bg-reward/10 border-2 border-reward/30
  clockCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.rewardBg10,
    borderWidth: 2,
    borderColor: theme.rewardBorder30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyText: { color: theme.reward, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  // web CTA: px-4 py-2 gap-2 with a 20px Gift icon → h 36
  ctaBtn: {
    minHeight: 0,
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 8,
    borderWidth: 0,
    // web: shadow-lg shadow-gold-dark/40 (visible gold glow under the CTA)
    boxShadow: '0 10px 15px -3px rgba(123,89,0,0.4), 0 4px 6px -4px rgba(123,89,0,0.4)',
  },
  ctaBusy: { opacity: 0.5 },
  nextText: { color: theme.mutedForeground, fontSize: 14, lineHeight: 20, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  countdown: {
    color: theme.foreground,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '900',
    fontFamily: monoFamily('900'),
    fontVariant: ['tabular-nums'],
  },
  // web: px-4 py-2 bg-slate-800 border-slate-700 text-slate-500 rounded-xl + 20px Clock
  coolingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.slate700,
    backgroundColor: getThemeMode() === 'light' ? '#F8FAFC' : theme.slate800, // bg-slate-800: light → #f8fafc
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  coolingText: {
    color: getThemeMode() === 'light' ? theme.slate500 : theme.slate500,
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 16.5,
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  });
}

export default HourlyTab;
