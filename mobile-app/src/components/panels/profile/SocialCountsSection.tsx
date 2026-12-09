// ============================================================================
// SocialCountsSection.tsx — native port of the web profile's 4 social stat
// cards that close the stats grid (registered players only — the caller gates
// on player.email, matching the web's player.email gate).
//   GET /api/player/social-counts →
//     { friendsCount, followersCount, followingCount, rivalsCount }
// Web labels/sublabels (player-profile.tsx :1376-1403): Friends ("Accepted
// Allies"), Followers ("Tracking You"), Following ("You Track"), Rivals
// ("Nemesis List") — values show "…" while loading, exactly like the web
// cards. The web renders these cards INSIDE the same grid-cols-2 flow (they
// are plain <StatCard/> siblings at :1376-1405), so this component emits the
// four cards as a fragment — NO nested grid wrapper — and reuses the same
// stat-card.tsx mobile geometry as ProfilePanel's ProfileStatCard (p-2 r14,
// 11px labels on the 16.5 line, 14px mono values, 24px strut sub-labels,
// 16px lucide icons: Users/UserPlus/UserMinus info + Swords rose-400).
// ============================================================================

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { SwordsIcon, UserMinusIcon, UserPlusIcon, UsersIcon } from '@/lib/icons';

interface SocialCounts {
  friendsCount: number;
  followersCount: number;
  followingCount: number;
  rivalsCount: number;
}

/** Web StatCard (stat-card.tsx) mobile geometry — identical to ProfilePanel. */
function SocialStatCard({
  label,
  subLabel,
  value,
  tone,
  icon,
}: {
  label: string;
  subLabel: string;
  value: string;
  tone?: string;
  icon?: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.card}>
      <View style={styles.cardLabelRow}>
        <Text style={styles.cardLabel} numberOfLines={1}>
          {label}
        </Text>
        {icon}
      </View>
      <View>
        <Text style={[styles.cardValue, tone ? { color: tone } : null]} numberOfLines={1}>
          {value}
        </Text>
        <Text style={styles.cardSub}>{subLabel}</Text>
      </View>
    </View>
  );
}

export function SocialCountsSection() {
  const [counts, setCounts] = useState<SocialCounts | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiJson<Partial<SocialCounts>>('/api/player/social-counts')
      .then((d) => {
        if (cancelled) return;
        setCounts({
          friendsCount: Math.max(0, Number(d?.friendsCount ?? 0)),
          followersCount: Math.max(0, Number(d?.followersCount ?? 0)),
          followingCount: Math.max(0, Number(d?.followingCount ?? 0)),
          rivalsCount: Math.max(0, Number(d?.rivalsCount ?? 0)),
        });
      })
      .catch(() => {
        // Web silently ignores failures — fall back to zeros.
        if (!cancelled) {
          setCounts({ friendsCount: 0, followersCount: 0, followingCount: 0, rivalsCount: 0 });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fragment: the four cards join ProfilePanel's grid-cols-2 flow directly.
  return (
    <>
      {/* P6 — title-case labels per web :1377-1401. */}
      <SocialStatCard
        label="Friends"
        subLabel="Accepted Allies"
        value={counts ? String(counts.friendsCount) : '…'}
        tone={theme.info}
        icon={<UsersIcon size={16} color={theme.info} />}
      />
      <SocialStatCard
        label="Followers"
        subLabel="Tracking You"
        value={counts ? String(counts.followersCount) : '…'}
        tone={theme.info}
        icon={<UserPlusIcon size={16} color={theme.info} />}
      />
      <SocialStatCard
        label="Following"
        subLabel="You Track"
        value={counts ? String(counts.followingCount) : '…'}
        tone={theme.info}
        icon={<UserMinusIcon size={16} color={theme.info} />}
      />
      <SocialStatCard
        label="Rivals"
        subLabel="Nemesis List"
        value={counts ? String(counts.rivalsCount) : '…'}
        tone={theme.rose400}
        icon={<SwordsIcon size={16} color={theme.rose400} />}
      />
    </>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  const slate900Border = light ? '#FDE68A' : '#0F172A'; // border-slate-900
  const card950Bg = light ? '#FEF8EE' : 'rgba(2,6,23,0.4)'; // bg-slate-950/40
  const mutedWeight = light ? '700' : '400';

  return StyleSheet.create({
  // web stat-card.tsx — bg-slate-950/40 border-slate-900 rounded-xl p-2
  card: {
    flexGrow: 1,
    flexBasis: '47%', // 2 per row (gap 10)
    backgroundColor: card950Bg,
    borderWidth: 1,
    borderColor: slate900Border,
    borderRadius: 14,
    padding: 8,
    justifyContent: 'space-between',
  },
  // web :18-20 — label row with the per-card icon at the far end (P15)
  cardLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: 4,
  },
  cardLabel: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: mutedWeight as '400' | '700',
    flexShrink: 1,
  },
  // web :24 — font-mono font-bold value (P16: 14px, lh 20)
  cardValue: {
    color: theme.foreground,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: -0.35,
  },
  // web :28 — text-[11px] font-mono uppercase text-slate-500 tracking-wider
  // (24px strut line boxes — same rationale as ProfilePanel.statCardSub)
  cardSub: {
    color: theme.slate500,
    fontSize: 11,
    lineHeight: 24,
    letterSpacing: 0.55,
    textTransform: 'uppercase',
    fontFamily: monoFamily(light ? '700' : '400'),
    fontWeight: mutedWeight as '400' | '700',
    alignSelf: 'flex-start',
  },
  });
}

export default SocialCountsSection;
