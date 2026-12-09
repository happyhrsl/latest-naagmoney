// ============================================================================
// clan/ClanStats.tsx — native port of web clan/clan-stats.tsx.
// Aggregate combat stats across all clan members (values formatted exactly as
// web: wealth/earned in `X.YK c`, K/D as string, level prefixed `Lvl`).
// ============================================================================

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, Panel, MicroLabel, Stat, Loading, useStyles } from '@/components/ui';
import type { ClanStats as ClanStatsData } from './_types';

interface ClanStatsViewProps {
  clanStats: ClanStatsData | null;
  statsLoading: boolean;
}

export function ClanStatsView({ clanStats, statsLoading }: ClanStatsViewProps) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 12 }}>
      <Panel>
        <Text style={styles.title}>📈 Syndicate Combat Statistics</Text>
        <Text style={styles.sub}>Aggregate combat stats across all clan members.</Text>
      </Panel>
      {statsLoading ? (
        <Loading label="LOADING STATS…" />
      ) : clanStats ? (
        <View style={{ gap: 10 }}>
          {/* Combat stats */}
          <View style={styles.grid4}>
            {/* C8 — raw hex swept to theme tokens (web tones: rose-400,
                slate-400, amber-400, emerald-400). */}
            <Stat label="TOTAL KILLS" value={clanStats.totalKills.toLocaleString()} tone={theme.rose400} />
            <Stat label="TOTAL DEATHS" value={clanStats.totalDeaths.toLocaleString()} tone={theme.slate400} />
            <Stat label="K/D RATIO" value={clanStats.kdRatio} tone={theme.amber400} />
            <Stat label="TOTAL EXTRACTS" value={clanStats.totalExtracts.toLocaleString()} tone={theme.emerald400} />
          </View>
          {/* Wealth & level stats */}
          <View style={styles.grid4}>
            <Stat label="COMBINED WEALTH" value={`${(clanStats.totalChips / 1000).toFixed(1)}K c`} tone={theme.emerald400} />
            <Stat label="TOTAL EARNED" value={`${(clanStats.totalEarned / 1000).toFixed(1)}K c`} tone={theme.emerald300} />
            <Stat label="HIGHEST LEVEL" value={`Lvl ${clanStats.highestLevel}`} tone={theme.amber400} />
            <Stat label="BEST STREAK" value={clanStats.bestStreak.toLocaleString()} tone={theme.amber300} />
          </View>
          {/* Member summary */}
          <View style={styles.grid3}>
            <Stat label="TOTAL MEMBERS" value={String(clanStats.totalMembers)} />
            <Stat label="AVG LEVEL" value={String(clanStats.avgLevel)} />
            <Stat label="RICHEST MEMBER" value={`${clanStats.richestChips.toLocaleString()}c`} tone={theme.emerald400} />
          </View>
        </View>
      ) : (
        <Panel>
          <Text style={styles.empty}>Stats will load when your clan has members.</Text>
        </Panel>
      )}
    </View>
  );
}

// Foundations: module-scope StyleSheet.create became the themed makeStyles()
// factory + the useStyles hook (first line of the component).
function makeStyles() {
  return StyleSheet.create({
  title: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  sub: { color: theme.slate500, fontSize: 11 }, // web text-[11px] text-slate-500
  grid4: { flexDirection: 'row', gap: 8 },
  grid3: { flexDirection: 'row', gap: 8 },
  empty: { color: theme.slate500, fontSize: 11, textAlign: 'center', paddingVertical: 12 }, // web text-xs lg:text-[11px] text-slate-500
  });
}

export default ClanStatsView;
