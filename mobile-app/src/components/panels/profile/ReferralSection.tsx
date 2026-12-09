// ============================================================================
// ReferralSection.tsx — native port of the web player-profile Referral
// Program section (collapsible, registered players only — the caller gates on
// player.email).
//   GET /api/player/referral →
//     { referralCode, hasReferrer, referrerName, referrerCode, referrals[] }
// Contains the how-it-works steps, the referral code + copy/share link, the
// "Referred by" row and the referral history (per-friend activation progress:
// status claimed/active/pending + matchesPlayed/REFERRAL_MATCH_THRESHOLD).
// BACKGROUND REFRESH: polls the endpoint every 15 seconds and on app
// foreground (AppState — the web uses window focus). When a referred friend
// completes their 5th match, the referrer's wallet gets REFERRAL_REWARD
// chips; without this poll the referrer wouldn't see the update until a
// manual refresh. The wallet refresh (useAuth refresh) runs alongside so
// "Your Chips" stays in sync. (POST /api/player/referral is 410 Gone — codes
// can only be entered during registration.)
// ============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { apiJson } from '@/lib/api';
import { REFERRAL_MATCH_THRESHOLD, REFERRAL_REWARD } from '@/lib/game-config';
import { ChipBadge, Loading, MicroLabel, theme, useStyles } from '@/components/ui';
import { monoFamily, sansFamily } from '@/lib/fonts';
import { haptic } from '@/lib/haptics';

interface ReferralFriend {
  id: string;
  referredName: string;
  status: string;
  matchesPlayed: number;
  createdAt: string;
}

interface ReferralData {
  referralCode: string;
  hasReferrer: boolean;
  referrerName: string | null;
  referrerCode: string | null;
  referrals: ReferralFriend[];
}

const REFERRAL_LINK_BASE = 'https://naagmoney.com/?ref=';

export function ReferralSection({ refresh }: { refresh: () => Promise<void> }) {
  const styles = useStyles(makeStyles);
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiJson<Partial<ReferralData>>('/api/player/referral');
      const rawReferrals = d?.referrals;
      setData({
        referralCode: typeof d?.referralCode === 'string' ? d.referralCode : '',
        hasReferrer: d?.hasReferrer === true,
        referrerName: typeof d?.referrerName === 'string' ? d.referrerName : null,
        referrerCode: typeof d?.referrerCode === 'string' ? d.referrerCode : null,
        referrals: Array.isArray(rawReferrals)
          ? rawReferrals.map((r) => ({
              id: String(r?.id ?? ''),
              referredName: typeof r?.referredName === 'string' ? r.referredName : 'Player',
              status: typeof r?.status === 'string' ? r.status : 'pending',
              matchesPlayed: Math.max(0, Number(r?.matchesPlayed ?? 0)),
              createdAt: typeof r?.createdAt === 'string' ? r.createdAt : '',
            }))
          : [],
      });
    } catch {
      // Web parity: fetch failures silently clear the section, which then
      // renders "Could not load referral data."
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // BACKGROUND REFRESH: 15s interval + foreground (AppState) refresh, with
  // the wallet refresh riding along (web: Promise.all([fetchReferralData(),
  // onRefresh()])). Guests never mount this section (caller gate).
  useEffect(() => {
    void fetchData();
    const doRefresh = () => {
      void fetchData();
      void refresh();
    };
    const interval = setInterval(doRefresh, 15_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') doRefresh();
    });
    return () => {
      clearInterval(interval);
      appState.remove();
    };
  }, [fetchData, refresh]);

  const copyCode = async () => {
    if (!data?.referralCode) return;
    try {
      await Clipboard.setStringAsync(data.referralCode);
      haptic('tickOn');
      setCopied('code');
    } catch {
      setCopied(null);
    }
  };

  // Web parity: the share button copies the link to the clipboard AND opens
  // the OS share sheet when available (web uses navigator.share).
  const shareLink = async () => {
    if (!data?.referralCode) return;
    const link = `${REFERRAL_LINK_BASE}${data.referralCode}`;
    try {
      await Clipboard.setStringAsync(link);
      setCopied('link');
    } catch {
      /* clipboard unavailable — the share sheet still works */
    }
    try {
      await Share.share({
        title: 'NaagMoney — Free Snake Battle Arena',
        message: `Play NaagMoney with me! ${link}`,
      });
    } catch {
      /* user dismissed the share sheet */
    }
  };

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <View style={styles.headerLeft}>
          <Text style={styles.headerIcon}>🎁</Text>
          <MicroLabel style={styles.headerLabel}>REFERRAL PROGRAM</MicroLabel>
          {!loading && data ? (
            <ChipBadge label={`+${REFERRAL_REWARD.toLocaleString()}c each`} tone="green" />
          ) : null}
        </View>
        <Text style={styles.chevron}>{expanded ? '▾' : '▸'}</Text>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          {loading ? (
            <Loading label="LOADING REFERRALS…" />
          ) : data ? (
            <>
              {/* How it works */}
              <View style={styles.howBox}>
                <Text style={styles.howTitle}>✨ HOW REFERRALS WORK</Text>
                <View style={styles.stepRow}>
                  <Text style={styles.stepNum}>1.</Text>
                  <Text style={styles.stepText}>
                    Share your referral code with friends. They enter it when they join.
                  </Text>
                </View>
                <View style={styles.stepRow}>
                  <Text style={styles.stepNum}>2.</Text>
                  <Text style={styles.stepText}>
                    Your referred friend must play{' '}
                    <Text style={styles.stepAmber}>{REFERRAL_MATCH_THRESHOLD} matches</Text> to
                    activate the reward.
                  </Text>
                </View>
                <View style={styles.stepRow}>
                  <Text style={styles.stepNum}>3.</Text>
                  <Text style={styles.stepText}>
                    Once activated,{' '}
                    <Text style={styles.stepGreen}>
                      both of you earn {REFERRAL_REWARD.toLocaleString()} chips
                    </Text>{' '}
                    automatically!
                  </Text>
                </View>
              </View>

              {/* Referral code + copy + share link */}
              <View style={styles.codeRow}>
                <Text style={styles.codeLabel}>Your Code:</Text>
                <View style={styles.codeBox}>
                  <Text style={styles.codeText}>{data.referralCode}</Text>
                </View>
                <Pressable
                  onPress={() => void copyCode()}
                  style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.linkBtnText}>{copied === 'code' ? 'Copied!' : 'Copy code'}</Text>
                </Pressable>
                <Pressable
                  onPress={() => void shareLink()}
                  style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.linkBtnText}>Share link</Text>
                </Pressable>
              </View>
              <Text style={styles.shareHint}>
                Share your link:{' '}
                <Text style={styles.shareHintLink}>naagmoney.com/?ref={data.referralCode}</Text>
              </Text>
              {copied === 'link' ? (
                <Text style={styles.copiedNote}>Referral link copied!</Text>
              ) : copied === 'code' ? (
                <Text style={styles.copiedNote}>Referral code copied!</Text>
              ) : null}

              {/* Referred by */}
              {data.hasReferrer && data.referrerName ? (
                <Text style={styles.referredBy}>
                  Referred by <Text style={styles.referredByStrong}>{data.referrerName}</Text>
                  {data.referrerCode ? ` (${data.referrerCode})` : ''}
                </Text>
              ) : null}

              {/* Referral history */}
              {data.referrals.length > 0 ? (
                <View style={styles.historyBlock}>
                  <Text style={styles.historyTitle}>
                    REFERRAL HISTORY ({data.referrals.length})
                  </Text>
                  {/* web max-h-32 overflow-y-auto — scrollable list */}
                  <ScrollView style={styles.historyScroll} nestedScrollEnabled>
                    {data.referrals.map((r) => (
                      <View key={r.id} style={styles.historyRow}>
                        <View style={styles.historyLeft}>
                          <Text style={styles.historyName} numberOfLines={1}>
                            {r.referredName}
                          </Text>
                          <Text style={styles.historyMeta}>
                            {r.matchesPlayed}/{REFERRAL_MATCH_THRESHOLD} matches
                          </Text>
                        </View>
                        <ChipBadge
                          label={
                            r.status === 'claimed' ? 'Claimed' : r.status === 'active' ? 'Active' : 'Pending'
                          }
                          tone={r.status === 'claimed' ? 'green' : r.status === 'active' ? 'gold' : 'muted'}
                        />
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ) : (
                <Text style={styles.noReferrals}>
                  No referrals yet. Share your code to start earning!
                </Text>
              )}
            </>
          ) : (
            <Text style={styles.noReferrals}>Could not load referral data.</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web :1410 — rounded-xl border-slate-900 bg-slate-950/40
  wrap: {
    backgroundColor: theme.cardAlt, // web bg-slate-950/40
    borderWidth: 1,
    borderColor: theme.slate900, // border-slate-900
    borderRadius: 12,
    overflow: 'hidden',
  },
  // web :1418 — text-xs font-bold uppercase tracking-wider text-slate-300 (font-sans)
  headerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.slate300,
    letterSpacing: 0.5,
    fontFamily: sansFamily('700'),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  headerIcon: { fontSize: 13 },
  chevron: { color: theme.slate500, fontSize: 14, fontWeight: '700' },
  // web :1433 — px-2.5 pb-2.5 pt-3 border-t border-slate-900 space-y-3
  body: {
    borderTopWidth: 1,
    borderTopColor: theme.slate900,
    paddingHorizontal: 10,
    paddingBottom: 10,
    paddingTop: 12,
    gap: 12,
  },
  // web :1439 — rounded-lg bg-slate-950/60 border-slate-900/60 p-2
  howBox: {
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: theme.slate900, // border-slate-900/60 → theme.slate900
    borderRadius: 8,
    padding: 8,
    gap: 5,
  },
  howTitle: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  stepNum: { color: theme.emerald400, fontSize: 11, fontWeight: '700' }, // web text-emerald-400
  stepText: { color: theme.slate400, fontSize: 11, lineHeight: 16, flexShrink: 1 },
  stepAmber: { color: theme.amber400, fontWeight: '700' }, // web text-amber-400
  stepGreen: { color: theme.emerald400, fontWeight: '700' },
  codeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  codeLabel: { color: theme.slate400, fontSize: 11 },
  // web :1462 — font-mono text-emerald-400 bg-emerald-500/10 border-emerald-500/20 px-2 py-0.5 rounded
  codeBox: {
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  codeText: { color: theme.emerald400, fontSize: 11, fontWeight: '700', letterSpacing: 1, fontFamily: monoFamily('700') },
  linkBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  linkBtnText: { color: theme.slate300, fontSize: 11, fontWeight: '700' },
  shareHint: { color: theme.slate500, fontSize: 10 }, // web text-slate-500
  shareHintLink: { color: theme.slate400, fontWeight: '700', fontFamily: monoFamily('400') }, // web font-mono text-slate-400
  copiedNote: { color: theme.emerald400, fontSize: 10, fontWeight: '700' },
  referredBy: { color: theme.slate500, fontSize: 11 }, // web text-slate-500
  referredByStrong: { color: theme.slate300, fontWeight: '700' }, // web text-slate-300
  historyBlock: { gap: 6 },
  // web :1517 — max-h-32 overflow-y-auto va-scroll (128px scroll viewport)
  historyScroll: { maxHeight: 128 },
  // web :1516 — text-[11px] font-bold text-slate-300 uppercase
  historyTitle: {
    color: theme.slate300,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  // web :1519 — rounded-lg bg-slate-950/40 border-slate-900/40 px-3 py-1.5
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: theme.cardAlt, // web bg-slate-950/40
    borderWidth: 1,
    borderColor: theme.slate900, // border-slate-900/40 → theme.slate900
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  historyLeft: { flexShrink: 1, gap: 1 },
  historyName: { color: theme.slate200, fontSize: 11, fontWeight: '700' }, // web text-slate-200
  historyMeta: { color: theme.slate600, fontSize: 11, fontFamily: monoFamily('400') }, // web text-slate-600 font-mono
  noReferrals: {
    color: theme.slate600, // web text-slate-600
    fontSize: 11,
    textAlign: 'center',
    paddingVertical: 8,
  },
  pressed: { opacity: 0.85 },
  });
}

export default ReferralSection;
