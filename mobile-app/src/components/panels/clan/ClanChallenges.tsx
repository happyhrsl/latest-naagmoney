// ============================================================================
// clan/ClanChallenges.tsx — native port of web clan/clan-challenges.tsx.
// Weekly syndicate challenges (reset every Monday UTC). Claim button gated to
// Leader/Co-Leader exactly like web (server enforces it too).
// ============================================================================

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, Panel, GhostButton, Loading, useStyles } from '@/components/ui';
import { CHALLENGE_ICONS, type ClanChallenge } from './_types';
import { monoFamily } from '@/lib/fonts';
import { SwordsIcon } from '@/lib/icons';

interface ClanChallengesProps {
  challenges: ClanChallenge[];
  challengesLoading: boolean;
  canManage: boolean;
  actionBusy: string;
  onClaim: (challengeId: string) => void;
}

export function ClanChallenges({ challenges, challengesLoading, canManage, actionBusy, onClaim }: ClanChallengesProps) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.headPanel}>
        <Text style={styles.title}>⚔️ Weekly Syndicate Challenges</Text>
        <Text style={styles.sub}>
          Complete challenges to earn bonus treasury chips! Resets every Monday.{' '}
          {canManage ? 'Leaders/Co-Leaders can claim rewards.' : 'Ask a Leader to claim.'}
        </Text>
      </View>
      {challengesLoading ? (
        <Loading label="LOADING CHALLENGES…" />
      ) : (
        <View style={{ gap: 10 }}>
          {challenges.length === 0 ? (
            // C6 — web :38-40 has NO title here, just the single hint line
            // with a dimmed Swords icon.
            <Panel style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
              <SwordsIcon size={20} color={theme.slate500} />
              <Text style={styles.emptyHint}>{'Challenges will appear when your clan is active.'}</Text>
            </Panel>
          ) : (
            challenges.map((ch) => {
              const pct = Math.min(100, Math.floor((ch.progress / ch.target) * 100));
              const done = ch.progress >= ch.target;
              const icon = CHALLENGE_ICONS[ch.type] || '🎯';
              const cardBorder = ch.claimed
                ? 'rgba(16,185,129,0.3)' // web border-emerald-500/30
                : done
                  ? 'rgba(245,158,11,0.4)' // web border-amber-500/40
                  : theme.border; // web border-slate-800
              const cardBg = ch.claimed
                ? 'rgba(16,185,129,0.05)' // web bg-emerald-500/5
                : done
                  ? 'rgba(245,158,11,0.1)' // web bg-amber-500/10
                  : theme.cardAlt; // web bg-slate-950/60
              const barColor = ch.claimed ? theme.emerald500 : done ? theme.amber400 : 'rgba(217,119,6,0.6)'; // web emerald-500 / amber-400 / amber-600/60
              return (
                <View key={ch.id} style={[styles.card, { borderColor: cardBorder, backgroundColor: cardBg }]}>
                  <View style={styles.cardTop}>
                    <View style={styles.cardLeft}>
                      <View
                        style={[
                          styles.iconBox,
                          { backgroundColor: ch.claimed ? 'rgba(16,185,129,0.2)' : done ? 'rgba(245,158,11,0.2)' : theme.slate900 },
                        ]}
                      >
                        <Text style={styles.icon}>{ch.claimed ? '✅' : icon}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.chTitle}>{ch.title}</Text>
                        <Text style={styles.chDesc}>{ch.description}</Text>
                        <Text style={styles.chMeta}>
                          {ch.progress.toLocaleString()} / {ch.target.toLocaleString()}  ·  +{ch.reward.toLocaleString()}c
                        </Text>
                      </View>
                    </View>
                    <View style={styles.cardRight}>
                      {done && !ch.claimed && canManage ? (
                        // Web claim: bg-amber-600 text-white
                        // C5 — web clan-challenges.tsx:52 label is plain "Claim".
                        <GhostButton
                          label={actionBusy === 'claim' ? '…' : 'Claim'}
                          style={styles.claimBtn}
                          disabled={actionBusy === 'claim'}
                          onPress={() => onClaim(ch.id)}
                        />
                      ) : null}
                      {ch.claimed ? (
                        <View style={styles.claimedBadge}>
                          <Text style={styles.claimedText}>Claimed</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${pct}%`, backgroundColor: barColor }]} />
                  </View>
                  {ch.claimed && ch.claimedBy ? (
                    <Text style={styles.claimedBy}>Claimed by {ch.claimedBy}</Text>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      )}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  headPanel: {
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)', // web border-amber-500/20
    backgroundColor: 'rgba(245,158,11,0.05)', // web bg-amber-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 4,
  },
  title: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  sub: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16 }, // web text-[11px] text-slate-400
  // C6 — single hint line under the dimmed Swords icon (web :28 text-slate-500).
  emptyHint: { color: theme.slate500, fontSize: 11, textAlign: 'center' },
  card: {
    borderWidth: 1,
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  cardLeft: { flexDirection: 'row', gap: 10, flex: 1, minWidth: 0 },
  cardRight: { alignItems: 'flex-end', gap: 6 },
  iconBox: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, // web rounded-xl
  icon: { fontSize: 15 },
  chTitle: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  chDesc: { color: theme.mutedForeground, fontSize: 11, lineHeight: 15, marginTop: 1 }, // web text-[11px] text-slate-400
  chMeta: { color: theme.slate500, fontSize: 10, fontVariant: ['tabular-nums'], marginTop: 6, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  claimBtn: {
    backgroundColor: '#D97706', // web bg-amber-600
    borderColor: 'transparent',
    paddingVertical: 6,
    paddingHorizontal: 12,
    minHeight: 32,
    borderRadius: 8,
  },
  claimedBadge: {
    backgroundColor: 'rgba(16,185,129,0.1)', // web bg-emerald-500/10
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)', // web border-emerald-500/30
    borderRadius: 4, // web rounded
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
  },
  claimedText: { color: theme.emerald400, fontSize: 10, fontWeight: '700' }, // web text-emerald-400
  track: {
    height: 8, // web h-2
    borderRadius: 999, // web rounded-full
    backgroundColor: theme.slate900, // web bg-slate-900
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 999 },
  claimedBy: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web text-slate-500 font-mono
  });
}

export default ClanChallenges;
