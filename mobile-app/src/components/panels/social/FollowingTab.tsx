// ============================================================================
// FollowingTab.tsx — native port of web social/following-tab.tsx.
// GET /api/player/follow?type=following rows; Unfollow → POST
// /api/player/follow { tag } (the endpoint toggles — identical to web).
//
// Web-exact pass 2026-11-26 (LIVE-DOM 390x844, dark + light):
//   · empty state = web's boxed empty state (rounded-xl border-slate-800
//     bg-slate-950/60 p-6, UserMinus icon 32 slate-600 mb-2, text-sm title,
//     text-xs hint mt-1) + the web ALWAYS renders <Pagination> below it
//     (following-tab.tsx:57-64 — outside the empty/list conditional).
//   · "Unfollow": px-3 py-1.5 rounded-lg text-[10px] bg-rose-600/10
//     border-rose-500/30 text-rose-300 + UserMinus 12 (web :51).
// ============================================================================

import React, { useState } from 'react';
import { ScrollView, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { useStyles, getThemeMode } from '@/components/ui';
import { countryFlag } from '@/lib/game-config';
import { monoFamily } from '@/lib/fonts';
import { UserMinusIcon } from '@/lib/icons';
import { PaginationStrip, SocialEmptyBox, MiniGhostButton, SkeletonCards, V4, L, R } from './_bits';
import type { FollowItem } from './_types';

interface FollowingTabProps {
  following: FollowItem[];
  followingLoading: boolean;
  onUnfollow: (tag: string, name: string) => void;
}

export function FollowingTab({ following, followingLoading, onUnfollow }: FollowingTabProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  // Following list pagination (web page/pageSize state, following-tab.tsx:9-10)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const total = following.length;
  const paged = following.slice((page - 1) * pageSize, page * pageSize);

  if (followingLoading) return <SkeletonCards count={4} />;

  return (
    // Web root is a plain <div> (NO space-y) — the Pagination strip sits
    // flush under the list/empty box (measured: box ends y415, strip y415).
    <View style={{ gap: 0 }}>
      {paged.length === 0 ? (
        <SocialEmptyBox
          big
          icon={<UserMinusIcon size={32} color={light ? '#334155' : V4.slate600} />}
          title="Not Following Anyone Yet"
          hint="Search for players + click Follow to see them here."
        />
      ) : (
        <ScrollView
          style={styles.scroll} // web max-h-[55vh] ≈ 420 on mobile
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.list, light ? styles.listLight : styles.listDark]}>
            {paged.map((f, idx) => {
              const tag = f.userTag ?? f.followingUserTag ?? '';
              const name = f.name ?? f.followingName ?? '';
              const country = f.country ?? f.followingCountry ?? '';
              return (
                <View key={f.followingId ?? tag} style={[styles.row, idx > 0 && styles.rowDivider]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
                    <Text style={[styles.flag, light ? styles.flagLight : styles.flagDark]}>{countryFlag(country)}</Text>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={[styles.name, light ? styles.nameLight : styles.nameDark]} numberOfLines={1}>{name}</Text>
                      <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>#{tag}</Text>
                    </View>
                  </View>
                  {/* S6 — "Unfollow" sentence-case, rose-300 tone (web :51). */}
                  <MiniGhostButton
                    label="Unfollow"
                    icon={<UserMinusIcon size={12} color={light ? L.redText : V4.rose300} />}
                    textStyle={[light ? styles.unfollowTextLight : styles.unfollowTextDark]}
                    style={[styles.unfollowBtn, light ? styles.unfollowBtnLight : styles.unfollowBtnDark]}
                    onPress={() => onUnfollow(tag, name)}
                  />
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      {/* Web ALWAYS renders Pagination (following-tab.tsx:57-64). */}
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
  // Web :51 — Unfollow (px-3 py-1.5 rounded-lg bg-rose-600/10)
  unfollowBtn: {
    paddingHorizontal: 12, // web px-3
    paddingVertical: 6, // web py-1.5
    minHeight: 28,
  },
  unfollowBtnDark: { backgroundColor: 'rgba(237,0,62,0.1)', borderColor: 'rgba(255,32,86,0.3)' }, // bg-rose-600/10 border-rose-500/30
  unfollowBtnLight: { backgroundColor: 'rgba(190,25,31,0.1)', borderColor: 'rgba(210,27,48,0.3)' },
  unfollowTextDark: { color: V4.rose300 },
  unfollowTextLight: { color: L.redText, fontWeight: '800' },
  });
}

export default FollowingTab;
