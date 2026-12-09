// ============================================================================
// TournamentGuardrailsSection.tsx — native port of web
// player-profile/tournament-guardrails.tsx (only the "Matches Allowed" card —
// the Annual Buy Cap + Rewarded Ads cards were removed on the web by decision).
//   GET /api/player/tournament-stats → { matchesPlayed, matchesMax, ... }
//
// WEB-EXACT mobile geometry (tournament-guardrails.tsx :43-68, 390px):
//   section: bg-slate-950 border-amber-500/30 rounded-2xl p-5 space-y-4
//     (r16, pad 20, gap 16) — light: bg #FEF8EE border #FCD34D
//   header row: flex-col gap-2 border-b border-slate-900 pb-3 — Shield w-5
//     amber-400 + h3 text-sm bold white uppercase tracking-wider (14/20,
//     ls 0.7); badge BELOW the title (full width): text-[11px] mono bold
//     amber-400 bg-amber-500/10 px-2.5 py-1 rounded-full border-amber-500/20
//   CapCard (stat-card.tsx :56-74): bg-slate-900/80 p-2 rounded-xl
//     border-slate-800 space-y-1 — row1: "Matches Allowed" 11px bold
//     uppercase slate-400 + Swords w-3.5 info | value 11px mono bold
//     slate-300; track h-2 rounded-full bg-slate-950 border-slate-800 (no
//     pad) with gold→bronze fill; row2: "Completed: N" 11px mono slate-500 |
//     "Remaining: N" 11px mono bold emerald-400
// ============================================================================

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, Loading, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { ShieldIcon, SwordsIcon } from '@/lib/icons';

interface TournamentStats {
  matchesPlayed: number;
  matchesMax: number;
}

export function TournamentGuardrailsSection() {
  const styles = useStyles(makeStyles);
  const [stats, setStats] = useState<TournamentStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<TournamentStats>('/api/player/tournament-stats');
        if (!cancelled) setStats(data);
      } catch {
        // silently fall back to defaults (same as the web section)
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <View style={styles.section}>
        <Loading label="LOADING GUARDRAILS…" />
      </View>
    );
  }

  const matchesPlayed = stats?.matchesPlayed ?? 0;
  const matchesMax = stats?.matchesMax ?? 10000;
  const matchPct = matchesMax > 0 ? (matchesPlayed / matchesMax) * 100 : 0;

  return (
    <View style={styles.section}>
      {/* web :44 — flex-col gap-2 border-b border-slate-900 pb-3 */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <ShieldIcon size={20} color={theme.amber400} />
          <Text style={styles.headerTitle}>Tournament Guardrails &amp; Limits</Text>
        </View>
        {/* web :51 — full-width pill below the title on mobile (flex-col
            stretch), px-2.5 py-1 rounded-full */}
        <View style={styles.cycleBadge}>
          <Text style={styles.cycleBadgeText}>1-YEAR CYCLE ACTIVE</Text>
        </View>
      </View>

      {/* web CapCard :56-74 — bg-slate-900/80 p-2 r14 space-y-1 */}
      <View style={styles.capCard}>
        <View style={styles.capRow}>
          <View style={styles.capLabelBox}>
            <SwordsIcon size={14} color={theme.info} />
            <Text style={styles.capLabel}>Matches Allowed</Text>
          </View>
          <Text style={styles.capValue}>
            {matchesPlayed.toLocaleString()} / {matchesMax.toLocaleString()}
          </Text>
        </View>
        <View style={styles.track}>
          {/* web barClass "from-gold to-bronze" (stat-card.tsx CapCard) */}
          <LinearGradient
            colors={[theme.gold, theme.bronze]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[styles.fill, { width: `${Math.min(100, matchPct)}%` }]}
          />
        </View>
        <View style={styles.capRow}>
          <Text style={styles.capSub}>Completed: {matchesPlayed.toLocaleString()}</Text>
          <Text style={styles.capRemaining}>
            Remaining: {(matchesMax - matchesPlayed).toLocaleString()}
          </Text>
        </View>
      </View>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  const slate800Border = light ? '#FDE68A' : '#1E293B'; // border-slate-800
  const slate900Border = light ? '#FDE68A' : '#0F172A'; // border-slate-900
  const mutedWeight = light ? '700' : '400';

  return StyleSheet.create({
  // web :43 — bg-slate-950 border-amber-500/30 rounded-2xl p-5 space-y-4
  // (light: bg-slate-950 → #FEF8EE, border → #FCD34D via globals.css :209)
  section: {
    backgroundColor: light ? '#FEF8EE' : '#020617',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.3)',
    padding: 20,
    gap: 16,
  },
  // web :44 — flex-col gap-2 border-b border-slate-900 pb-3
  headerRow: {
    flexDirection: 'column',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: slate900Border,
    paddingBottom: 12,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web :47 — text-sm font-bold text-white uppercase tracking-wider (14/20)
  headerTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: theme.foreground,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  // web :51 — text-[11px] mono bold amber-400 bg-amber-500/10 px-2.5 py-1
  // rounded-full border-amber-500/20 (light pill #FEF3C7/#FCD34D/#92400E)
  cycleBadge: {
    backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.1)',
    borderWidth: 1,
    borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.2)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'stretch',
  },
  cycleBadgeText: {
    color: light ? '#92400E' : theme.amber400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web CapCard — bg-slate-900/80 p-2 rounded-xl border-slate-800 space-y-1
  capCard: {
    backgroundColor: light ? '#FFFFFF' : 'rgba(15,23,42,0.8)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate800Border,
    padding: 8,
    gap: 4,
  },
  capRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  capLabelBox: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // web :58 — text-slate-400 font-bold uppercase font-sans (11px, lh 16.5)
  capLabel: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  // web :61 — font-mono font-bold text-slate-300 (11px)
  capValue: { color: theme.slate300, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // web CapCard track — h-2 bg-slate-950 rounded-full border-slate-800
  // (light track rule: #E2E8F0 / #CBD5E1)
  track: {
    height: 8,
    backgroundColor: light ? '#E2E8F0' : '#020617',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: light ? '#CBD5E1' : slate800Border,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 999 },
  // web :69 — text-[11px] text-slate-500 font-mono
  capSub: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  // web :70 — text-emerald-400 font-bold font-mono
  capRemaining: { color: theme.emerald400, fontWeight: '700', fontFamily: monoFamily('700'), fontSize: 11, lineHeight: 16.5 },
  });
}

export default TournamentGuardrailsSection;
