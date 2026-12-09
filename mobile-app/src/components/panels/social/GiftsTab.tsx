// ============================================================================
// GiftsTab.tsx — native port of web social/gifts-tab.tsx.
// GET /api/friends/history?type=all|sent|received&limit=30 → { entries }.
//
// Web-exact pass 2026-11-26 (LIVE-DOM 390x844, dark + light):
//   · filter strip = FULL-WIDTH bar (bg-slate-950 p-1 rounded-xl
//     border-slate-800/60, gap-1.5) — the old alignSelf:flex-start made it
//     content-sized while the web strip spans the panel (368x39 measured).
//   · filter buttons: px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase
//     tracking-wider (0.5px @10px); active = bg-gold/20 border-gold/40
//     text-gold-bright (dark) / amber CTA solid (light).
//   · empty state = web's boxed empty state (rounded-xl border-slate-800
//     bg-slate-950/60 p-6, Clock icon 32 slate-600 mb-2, text-sm title,
//     text-xs hint mt-1) + <Pagination> (web gifts-tab.tsx:71-78 — always).
// ============================================================================

import React, { useState } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { Loading, useStyles, getThemeMode } from '@/components/ui';
import { ClockIcon } from '@/lib/icons';
import { timeAgo, type GiftEntry } from './_types';
import { monoFamily } from '@/lib/fonts';
import { PaginationStrip, SocialEmptyBox, SkeletonCards, V4, L, R } from './_bits';

export type GiftFilter = 'all' | 'sent' | 'received';

interface GiftsTabProps {
  giftHistory: GiftEntry[];
  giftHistoryLoading: boolean;
  giftHistoryFilter: GiftFilter;
  onFilterChange: (t: GiftFilter) => void;
}

const FILTERS: Array<{ id: GiftFilter; label: string }> = [
  { id: 'all', label: 'Show All' },
  { id: 'sent', label: '📤 Sent' },
  { id: 'received', label: '📥 Received' },
];

export function GiftsTab({ giftHistory, giftHistoryLoading, giftHistoryFilter, onFilterChange }: GiftsTabProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  // Gift history pagination (web page/pageSize state, gifts-tab.tsx:10-11)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const total = giftHistory.length;
  const paged = giftHistory.slice((page - 1) * pageSize, page * pageSize);

  return (
    <View style={{ gap: 12 }}>
      {/* Filter pills — web copy: Show All / 📤 Sent / 📥 Received (uppercased
          via CSS on the web — S8). */}
      <View style={[styles.filterStrip, light ? styles.filterStripLight : styles.filterStripDark]}>
        {FILTERS.map((t) => {
          const active = giftHistoryFilter === t.id;
          return (
            <Pressable
              key={t.id}
              style={({ pressed }) => [
                styles.filterBtn,
                active ? (light ? styles.filterBtnActiveLight : styles.filterBtnActiveDark) : null,
                pressed && styles.pressed,
              ]}
              onPress={() => onFilterChange(t.id)}
            >
              <Text style={[styles.filterText, light ? styles.filterTextLight : styles.filterTextDark, active && (light ? styles.filterTextActiveLight : styles.filterTextActiveDark)]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {giftHistoryLoading ? (
        <SkeletonCards count={5} />
      ) : giftHistory.length === 0 ? (
        <SocialEmptyBox
          big
          icon={<ClockIcon size={32} color={light ? '#334155' : V4.slate600} />}
          title="No Gift History"
          hint="Send gifts to your friends from the Friends tab. They will appear here."
        />
      ) : (
        <View style={[styles.list, light ? styles.listLight : styles.listDark]}>
          {paged.map((g, idx) => (
            <View key={g.id} style={[styles.row, idx > 0 && styles.rowDivider]}>
              <Text style={styles.icon}>{g.direction === 'sent' ? '📤' : '📥'}</Text>
              <View style={{ flexShrink: 1, gap: 0 }}>
                <View style={styles.lineWrap}>
                  <Text style={[styles.line, light ? styles.lineLight : styles.lineDark]} numberOfLines={1}>
                    {g.direction === 'sent' ? 'To' : 'From'}: {g.player.name}
                  </Text>
                  <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>  #{g.player.userTag}</Text>
                </View>
                <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>{timeAgo(g.createdAt)}</Text>
              </View>
              <Text style={[styles.amount, { color: g.direction === 'sent' ? (light ? L.redText : V4.rose400) : light ? L.emeraldText : V4.emerald400 }]}>
                {g.direction === 'sent' ? '-' : '+'}{g.amount}c
              </Text>
            </View>
          ))}
        </View>
      )}
      {/* Web ALWAYS renders Pagination (gifts-tab.tsx:71-78). */}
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
  pressed: { opacity: 0.85 },
  // Filter strip (web :35) — bg-slate-950 p-1 rounded-xl border-slate-800/60
  // gap-1.5; FULL width (web block div, no alignSelf).
  filterStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6, // web gap-1.5
    padding: 4, // web p-1
    borderRadius: R.xl, // web rounded-xl = 14
    borderWidth: 1,
  },
  filterStripDark: { backgroundColor: V4.slate950, borderColor: 'rgba(29,41,61,0.6)' },
  filterStripLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  // Filter button (web :39) — px-3 py-1.5 rounded-lg text-[10px] font-bold
  // uppercase tracking-wider; measured 82x29 (dark) / h29.
  filterBtn: {
    paddingHorizontal: 12, // web px-3
    paddingVertical: 6, // web py-1.5
    borderRadius: R.lg, // web rounded-lg = 10
    borderWidth: 1,
    borderColor: 'transparent',
  },
  filterBtnActiveDark: { backgroundColor: 'rgba(165,129,0,0.2)', borderColor: 'rgba(165,129,0,0.4)' }, // bg-gold/20 border-gold/40 (gold #A58100)
  filterBtnActiveLight: { backgroundColor: L.amber500, borderColor: L.amber600 }, // light → amber CTA
  filterText: {
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.5, // web tracking-wider @10px = 0.5
    textTransform: 'uppercase',
  },
  filterTextDark: { color: V4.slate500 },
  filterTextLight: { color: L.slate600 },
  filterTextActiveDark: { color: V4.goldBright }, // web text-gold-bright
  filterTextActiveLight: { color: L.ink, fontWeight: '800' },
  // History list (web :57) — rounded-2xl border-slate-800/60 bg-slate-950/80
  list: {
    borderWidth: 1,
    borderRadius: R.xxl, // web rounded-2xl = 16
    overflow: 'hidden',
  },
  listDark: { backgroundColor: 'rgba(2,6,24,0.8)', borderColor: 'rgba(29,41,61,0.6)' },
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
  icon: { fontSize: 16 }, // web text-base
  lineWrap: { flexDirection: 'row', alignItems: 'center', height: 16 },
  line: { fontSize: 12, lineHeight: 16, fontWeight: '700', flexShrink: 1 }, // web text-xs font-bold text-white
  lineDark: { color: '#FFFFFF' },
  lineLight: { color: L.ink },
  tag: { fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') }, // web text-[10px] font-mono text-slate-500
  tagDark: { color: V4.slate500 },
  tagLight: { color: L.ink2, fontWeight: '700' },
  amount: { fontSize: 12, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web text-xs font-bold font-mono
  });
}

export default GiftsTab;
