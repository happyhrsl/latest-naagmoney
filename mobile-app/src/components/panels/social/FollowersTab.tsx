// ============================================================================
// FollowersTab.tsx — native port of web social/followers-tab.tsx.
// GET /api/player/follow?type=followers rows; Follow Back → POST
// /api/player/follow { tag }; already-followed-back shows a Following badge.
//
// Web-exact pass 2026-11-26 (LIVE-DOM 390x844, dark + light):
//   · empty state = web's boxed empty state (rounded-xl border-slate-800
//     bg-slate-950/60 p-6, UserCheck icon 32 slate-600 mb-2, text-sm title,
//     text-xs hint mt-1) + the web ALWAYS renders <Pagination> below it
//     (followers-tab.tsx:68-75 — outside the empty/list conditional).
//   · rows: px-4 py-3 gap-3, flag chip 32 rounded-lg(10) bg-slate-800/60
//     border-slate-700/60, name text-sm lh20, tag mono 10px lh14.3,
//     dividers BETWEEN rows only (divide-y), list max-h 55vh.
//   · "Following" pill: rounded-full px-2.5 py-1 text-[10px] + Check 12.
//   · "Follow Back": px-3 py-1.5 rounded-lg text-[10px] bg-bronze/20
//     border-bronze/40 text-bronze + UserPlus 12 (web followers-tab.tsx:58).
// ============================================================================

import React, { useState } from 'react';
import { ScrollView, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { useStyles, getThemeMode } from '@/components/ui';
import { countryFlag } from '@/lib/game-config';
import { monoFamily } from '@/lib/fonts';
import { CheckIcon, UserPlusIcon } from '@/lib/icons';
import { PaginationStrip, SocialEmptyBox, MiniGhostButton, SkeletonCards, V4, L, R } from './_bits';
import type { FollowItem } from './_types';

interface FollowersTabProps {
  followers: FollowItem[];
  followersLoading: boolean;
  followedBackTags: Set<string>;
  onFollowBack: (tag: string, name: string) => void;
}

export function FollowersTab({ followers, followersLoading, followedBackTags, onFollowBack }: FollowersTabProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  // Followers list pagination (web page/pageSize state, followers-tab.tsx:9-10)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const total = followers.length;
  const paged = followers.slice((page - 1) * pageSize, page * pageSize);

  if (followersLoading) return <SkeletonCards count={4} />;

  return (
    // Web root is a plain <div> (NO space-y) — the Pagination strip sits
    // flush under the list/empty box (measured: box ends y415, strip y415).
    <View style={{ gap: 0 }}>
      {paged.length === 0 ? (
        <SocialEmptyBox
          big
          icon={<UserPlusIcon size={32} color={light ? '#334155' : V4.slate600} />}
          title="No Followers Yet"
          hint="When other players follow you, they will appear here."
        />
      ) : (
        <ScrollView
          style={styles.scroll} // web max-h-[55vh] ≈ 420 on mobile
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.list, light ? styles.listLight : styles.listDark]}>
            {paged.map((f, idx) => {
              const tag = f.userTag ?? f.followerUserTag ?? '';
              const name = f.name ?? f.followerName ?? '';
              const country = f.country ?? f.followerCountry ?? '';
              const alreadyFollowing = followedBackTags.has(tag);
              return (
                <View key={f.followerId ?? tag} style={[styles.row, idx > 0 && styles.rowDivider]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
                    <Text style={[styles.flag, light ? styles.flagLight : styles.flagDark]}>{countryFlag(country)}</Text>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={[styles.name, light ? styles.nameLight : styles.nameDark]} numberOfLines={1}>{name}</Text>
                      <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>#{tag}</Text>
                    </View>
                  </View>
                  {alreadyFollowing ? (
                    // Web :49 — Following pill: text-[10px] font-bold
                    // text-emerald-400 bg-emerald-500/10 border-emerald-500/30
                    // px-2.5 py-1 rounded-full + Check 12.
                    <View style={[styles.followingPill, light ? styles.followingPillLight : styles.followingPillDark]}>
                      <CheckIcon size={12} color={light ? L.emeraldText : V4.emerald400} />
                      <Text style={[styles.followingPillText, light ? styles.followingPillTextLight : styles.followingPillTextDark]}>Following</Text>
                    </View>
                  ) : (
                    // Web :58 — Follow Back: px-3 py-1.5 rounded-lg text-[10px]
                    // bg-bronze/20 border-bronze/40 text-bronze + UserPlus 12.
                    <MiniGhostButton
                      label="Follow Back"
                      icon={<UserPlusIcon size={12} color={light ? L.ink : V4.bronze} />}
                      textStyle={[light ? styles.followBackTextLight : styles.followBackTextDark]}
                      style={[styles.followBtn, light ? styles.followBtnLight : styles.followBtnDark]}
                      onPress={() => onFollowBack(tag, name)}
                    />
                  )}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      {/* Web ALWAYS renders Pagination (followers-tab.tsx:68-75). */}
      <PaginationStrip
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  scroll: { maxHeight: 420 }, // web max-h-[55vh] ≈ 420 on mobile
  list: {
    borderWidth: 1,
    borderRadius: R.xxl, // web rounded-2xl = 16
    overflow: 'hidden',
  },
  listDark: { backgroundColor: 'rgba(2,6,24,0.8)', borderColor: 'rgba(29,41,61,0.6)' }, // bg-slate-950/80 border-slate-800/60
  listLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12, // web gap-3
    paddingHorizontal: 16, // web px-4
    paddingVertical: 12, // web py-3
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: V4.slate900 }, // web divide-slate-900
  // Flag chip (web :41) — w-8 h-8 rounded-lg bg-slate-800/60 border-slate-700/60
  flag: {
    fontSize: 16,
    width: 32,
    height: 32,
    lineHeight: 30,
    textAlign: 'center',
    textAlignVertical: 'center',
    borderRadius: R.lg, // web rounded-lg = 10
    overflow: 'hidden',
  },
  flagDark: { backgroundColor: 'rgba(29,41,61,0.6)', borderWidth: 1, borderColor: 'rgba(49,65,88,0.6)' },
  flagLight: { backgroundColor: L.slate50, borderWidth: 1, borderColor: L.flagBc },
  name: { fontWeight: '700', fontSize: 14, lineHeight: 20 }, // web text-sm font-bold
  nameDark: { color: '#FFFFFF' },
  nameLight: { color: L.gold },
  tag: { fontSize: 10, lineHeight: 15, fontFamily: monoFamily('700') }, // web text-[10px] font-mono text-slate-500
  tagDark: { color: V4.slate500 },
  tagLight: { color: L.ink2, fontWeight: '700' },
  // Web :49 — Following pill (rounded-full px-2.5 py-1)
  followingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4, // web gap-1
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10, // web px-2.5
    paddingVertical: 4, // web py-1
    alignSelf: 'flex-start',
  },
  followingPillDark: { borderColor: 'rgba(0,188,125,0.3)', backgroundColor: 'rgba(0,188,125,0.1)' }, // border-emerald-500/30 bg-emerald-500/10
  followingPillLight: { borderColor: L.emerald100Bc, backgroundColor: L.emerald50 },
  followingPillText: { fontSize: 10, lineHeight: 14.3, fontWeight: '700' },
  followingPillTextDark: { color: V4.emerald400 },
  followingPillTextLight: { color: L.emeraldText },
  // Web :58 — Follow Back (px-3 py-1.5 rounded-lg)
  followBtn: {
    paddingHorizontal: 12, // web px-3
    paddingVertical: 6, // web py-1.5
    minHeight: 28,
  },
  followBtnDark: { backgroundColor: 'rgba(94,68,32,0.2)', borderColor: 'rgba(94,68,32,0.4)' }, // bg-bronze/20 border-bronze/40
  followBtnLight: { backgroundColor: L.amber500, borderColor: L.amber600 },
  followBackTextDark: { color: V4.bronze },
  followBackTextLight: { color: L.ink, fontWeight: '800' },
  });
}

export default FollowersTab;
