// ============================================================================
// SearchTab.tsx — native port of web social/search-tab.tsx.
// GET /api/players/search?query=&country=&limit=&offset= with country options
// from GET /api/players/countries. Relation badges mirror the web exactly:
// You / Connected / Sent / Accept / Connect.
//
// Web-exact pass 2026-11-26 (LIVE-DOM 390x844, dark + light):
//   · the query input carries the web's absolute Search icon (w-3.5 = 14px at
//     left-3, pl-9 = 36 left padding) — the old plain input is gone.
//   · the country filter is the web's NATIVE <select> (closed box 36px tall,
//     rounded-xl, px-3 py-2, font-mono text-xs, width = widest option label —
//     measured 162x36 empty / 198x36 with countries), NOT a pill strip. Press
//     opens the picker modal (closed-state geometry is what must match).
//   · rows: px-4 py-3 gap-3, flag chip 32 rounded-lg(10) bg-slate-800/60
//     border-slate-700/60, name text-sm lh20, tag/stat mono 10px lh14.3
//     fw600/fw700, dividers BETWEEN rows only (divide-y), list max 55vh.
//   · the web has NO "Load more" button (onLoadMore is a dead prop in
//     search-tab.tsx) — it paginates; the app's extra LOAD MORE row is gone.
//   · Pagination lives INSIDE the results box (web search-tab.tsx:124-130).
// ============================================================================

import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, TextInput, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { useStyles, getThemeMode } from '@/components/ui';
import { CheckIcon, ClockIcon, SearchIcon, UserPlusIcon } from '@/lib/icons';
import { countryFlag } from '@/lib/game-config';
import { monoFamily } from '@/lib/fonts';
import { PaginationStrip, MiniGhostButton, V4, L, R } from './_bits';
import type { CountryOption, SearchPlayer } from './_types';

export const SEARCH_PAGE_SIZE = 25;

interface SearchTabProps {
  searchQuery: string;
  searchCountry: string; // 'ALL' or ISO code
  countries: CountryOption[];
  searchResults: SearchPlayer[];
  searchTotal: number;
  searchLoading: boolean;
  playerUserTag: string;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onSearchQueryChange: (v: string) => void;
  onSearchCountryChange: (v: string) => void;
  onSendFriend: (p: SearchPlayer) => void;
  onSubmit: () => void;
  /** Open the public dossier for a searched player (web search-tab.tsx:83). */
  onInspect?: (tag: string) => void;
}

export function SearchTab({
  searchQuery, searchCountry, countries, searchResults, searchTotal,
  searchLoading, playerUserTag, page, pageSize, onPageChange, onPageSizeChange,
  onSearchQueryChange, onSearchCountryChange, onSendFriend, onSubmit, onInspect,
}: SearchTabProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const hasFilter = searchQuery.trim().length > 0 || searchCountry !== 'ALL';
  // Country <select> picker (web native dropdown — closed box below).
  const [pickerOpen, setPickerOpen] = useState(false);
  const countryLabel = (c?: CountryOption) => (c ? `${countryFlag(c.code)} ${c.name} (${c.count})` : '🌐 All Countries');
  const selected = countries.find((c) => c.code === searchCountry);
  // The web <select> sizes itself to its widest option — mirror with a hidden
  // measuring stack of every option label. Floor = 198 (web measured width with
  // the full country list; RNW emoji metrics run narrower than the web's).
  const [maxOptionWidth, setMaxOptionWidth] = useState(136);
  const optionLabels = ['🌐 All Countries', ...countries.map(countryLabel)];

  return (
    <View style={{ gap: 12 }}>
      {/* Query + country filter (web: flex-wrap gap-2 — the select wraps under
          the input at 390px because min-w-[200px] + select > 368). */}
      <View style={{ gap: 8 }}>
        <View style={styles.inputWrap}>
          {/* web :37 — absolute Search icon w-3.5 h-3.5 left-3 (dark slate-400) */}
          <View style={styles.searchIconBox}>
            <SearchIcon size={14} color={light ? '#334155' : V4.slate400} />
          </View>
          <TextInput
            style={[styles.searchInput, light ? styles.searchInputLight : styles.searchInputDark]}
            value={searchQuery}
            onChangeText={onSearchQueryChange}
            placeholder="Search by Name or Tag..."
            placeholderTextColor={V4.slate500} // web placeholder:text-slate-500
            autoCapitalize="none"
            onSubmitEditing={onSubmit}
            returnKeyType="search"
          />
        </View>
        {/* Closed <select> — bg-slate-950 border-slate-800 rounded-xl px-3 py-2
            font-mono text-xs; light → ivory / amber-200 / ink fw700. */}
        <Pressable
          onPress={() => setPickerOpen(true)}
          accessibilityLabel={`Country filter: ${selected ? selected.name : 'All Countries'}`}
          style={({ pressed }) => [styles.countryBox, light ? styles.countryBoxLight : styles.countryBoxDark, pressed && styles.pressed, { width: Math.max(198, maxOptionWidth + 26) }]}
        >
          <Text style={[styles.countryText, light ? styles.countryTextLight : styles.countryTextDark]} numberOfLines={1}>
            {countryLabel(selected)}
          </Text>
        </Pressable>
        {/* hidden measuring stack — widest option label drives the box width */}
        <View style={styles.measureStack} aria-hidden>
          {optionLabels.map((label) => (
            <Text
              key={label}
              style={[styles.countryText, light ? styles.countryTextLight : styles.countryTextDark]}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > maxOptionWidth) setMaxOptionWidth(Math.ceil(w));
              }}
            >
              {label}
            </Text>
          ))}
        </View>
      </View>

      {/* Results — web :58 rounded-2xl border-slate-800/60 bg-slate-950/80 */}
      {searchLoading && searchResults.length === 0 ? (
        <View style={styles.results}>
          {/* web :60 — py-12 gap-2 text-sm font-bold text-slate-400 + amber
              Loader2 16 */}
          <View style={styles.searchingWrap}>
            <ActivityIndicator size="small" color={light ? L.gold : V4.amber600} />
            <Text style={[styles.searchingText, light ? styles.searchingTextLight : styles.searchingTextDark]}>Searching players…</Text>
          </View>
          <PaginationStrip page={page} pageSize={pageSize} total={searchTotal} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />
        </View>
      ) : (
        <View style={[styles.results, light ? styles.resultsLight : styles.resultsDark]}>
          {searchResults.length === 0 ? (
            <View style={styles.noResults}>
              <Text style={[styles.noResultsText, light ? styles.noResultsTextLight : styles.noResultsTextDark]}>
                {hasFilter ? 'No players match your search.' : 'Type a name or tag to search players.'}
              </Text>
            </View>
          ) : (
            searchResults.map((p, idx) => {
              const isSelf = p.userTag === playerUserTag;
              const rel = p.relation;
              return (
                <View key={p.userTag} style={[styles.row, idx > 0 && styles.rowDivider]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
                    {/* web :76 — flag chip w-8 h-8 rounded-lg bg-slate-800/60
                        border-slate-700/60 (light → bg-slate-50 border-amber-200) */}
                    <Text style={[styles.flag, light ? styles.flagLight : styles.flagDark]}>{countryFlag(p.country)}</Text>
                    <View style={{ flexShrink: 1 }}>
                      <View style={styles.nameRow}>
                        {/* Player name → dossier (web search-tab.tsx:83) */}
                        {onInspect ? (
                          <Pressable
                            onPress={() => onInspect(p.userTag)}
                            accessibilityLabel="Inspect profile"
                            style={({ pressed }) => [styles.inspectNameWrap, pressed && styles.pressed]}
                          >
                            <Text style={[styles.name, light ? styles.nameLight : styles.nameDark]} numberOfLines={1}>{p.name}</Text>
                            <Text style={[styles.extIconText, light ? styles.extIconLight : styles.extIconDark]}>⤢</Text>
                          </Pressable>
                        ) : (
                          <Text style={[styles.name, light ? styles.nameLight : styles.nameDark]} numberOfLines={1}>{p.name}</Text>
                        )}
                        {p.online ? <View style={styles.onlineDot} /> : null}
                        <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]} numberOfLines={1}>#{p.userTag}</Text>
                      </View>
                      <View style={styles.statRow}>
                        {/* S3 — bronze [CLAN] pill (web :92) */}
                        {p.clanTag ? (
                          <View style={[styles.clanPill, light ? styles.clanPillLight : styles.clanPillDark]}>
                            <Text style={[styles.clanPillText, light ? styles.clanPillTextLight : styles.clanPillTextDark]}>[{p.clanTag}]</Text>
                          </View>
                        ) : null}
                        <Text style={[styles.statLine, light ? styles.statLineLight : styles.statLineDark]}>
                          🪙 {(p.bankedChips / 1000).toFixed(1)}k · Lvl {p.level}
                        </Text>
                      </View>
                    </View>
                  </View>
                  {isSelf ? (
                    // S4 — "You" pill: bg-slate-800 text-slate-400 (light →
                    // bg-slate-200 text-ink2).
                    <View style={[styles.youPill, light ? styles.youPillLight : styles.youPillDark]}>
                      <Text style={[styles.pillText, light ? styles.youPillTextLight : styles.youPillTextDark]}>You</Text>
                    </View>
                  ) : rel === 'friend' ? (
                    // S4 — "Connected" pill: emerald-400 on emerald-500/10 (web
                    // Check 12; light → bg-emerald-100 border-emerald-300
                    // text-emerald-800).
                    <View style={[styles.relationPill, light ? styles.connectedPillLight : styles.connectedPillDark]}>
                      <CheckIcon size={12} color={light ? '#006045' : V4.emerald400} />
                      <Text style={[styles.pillText, light ? styles.connectedPillTextLight : styles.connectedPillTextDark]}>Connected</Text>
                    </View>
                  ) : rel === 'pending_sent' ? (
                    /* STN-13 fix 16 — Sent pill with Clock icon (web amber pill;
                       light → bg-amber-100 border-amber-300 text-amber-900... the
                       web light measured #92400E text / #FEF3C7 bg / #FCD34D bd) */
                    <View style={[styles.relationPill, light ? styles.sentPillLight : styles.sentPillDark]}>
                      <ClockIcon size={12} color={light ? L.amberBadgeText : V4.amber400} />
                      <Text style={[styles.pillText, light ? styles.sentPillTextLight : styles.sentPillTextDark]}>Sent</Text>
                    </View>
                  ) : rel === 'pending_received' ? (
                    /* Web renders Accept as a static pill — accepting happens
                       on the Friends tab (kept as-is per audit fix 16). */
                    // S4 — "Accept" pill: text-info on info/10 (light → #0369A1).
                    <View style={[styles.relationPill, light ? styles.acceptPillLight : styles.acceptPillDark]}>
                      <Text style={[styles.pillText, light ? styles.acceptPillTextLight : styles.acceptPillTextDark]}>Accept</Text>
                    </View>
                  ) : (
                    /* Web :114 — Connect: px-3 py-1.5 rounded-lg text-[10px]
                        font-bold; dark bg-bronze/20 border-bronze/40 text-bronze
                        + UserPlus 12; light bg-amber-500 border-amber-600 ink. */
                    <MiniGhostButton
                      label="Connect"
                      icon={<UserPlusIcon size={12} color={light ? L.ink : V4.bronze} />}
                      textStyle={[light ? styles.connectTextLight : styles.connectTextDark]}
                      style={[styles.connectBtn, light ? styles.connectBtnLight : styles.connectBtnDark]}
                      onPress={() => onSendFriend(p)}
                    />
                  )}
                </View>
              );
            })
          )}
          {searchLoading && searchResults.length > 0 ? <ActivityIndicator size="small" color={light ? L.gold : V4.amber600} style={{ paddingVertical: 8 }} /> : null}
          {/* Web search-tab.tsx has NO load-more row — Pagination only. */}
          <PaginationStrip page={page} pageSize={pageSize} total={searchTotal} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />
        </View>
      )}

      {/* Country <select> dropdown — modal picker (closed-state parity above). */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.pickerBackdrop} onPress={() => setPickerOpen(false)}>
          <View style={[styles.pickerCard, light ? styles.pickerCardLight : styles.pickerCardDark]} onStartShouldSetResponder={() => true}>
            <ScrollView style={styles.pickerScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
              <Pressable
                style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed, searchCountry === 'ALL' && styles.pickerRowActive]}
                onPress={() => { setPickerOpen(false); onSearchCountryChange('ALL'); }}
              >
                <Text style={[styles.pickerRowText, light ? styles.pickerRowTextLight : styles.pickerRowTextDark]}>🌐 All Countries</Text>
                {searchCountry === 'ALL' ? <CheckIcon size={12} color={light ? L.gold : V4.amber300} /> : null}
              </Pressable>
              {countries.map((c) => (
                <Pressable
                  key={c.code}
                  style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed, searchCountry === c.code && styles.pickerRowActive]}
                  onPress={() => { setPickerOpen(false); onSearchCountryChange(c.code); }}
                >
                  <Text style={[styles.pickerRowText, light ? styles.pickerRowTextLight : styles.pickerRowTextDark]} numberOfLines={1}>
                    {countryFlag(c.code)} {c.name} ({c.count})
                  </Text>
                  {searchCountry === c.code ? <CheckIcon size={12} color={light ? L.gold : V4.amber300} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  pressed: { opacity: 0.85 },
  inputWrap: { position: 'relative' },
  searchIconBox: {
    position: 'absolute',
    left: 12, // web left-3
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  // web :43 — bg-slate-950 border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs
  searchInput: {
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    paddingLeft: 36, // web pl-9
    paddingRight: 12, // web pr-3
    paddingTop: 8, // web py-2
    paddingBottom: 8,
    fontSize: 12, // web text-xs
    lineHeight: 16,
  },
  searchInputDark: { backgroundColor: V4.slate950, borderColor: V4.slate800, color: '#FFFFFF' },
  searchInputLight: { backgroundColor: L.ivory, borderColor: L.amberBc, color: L.ink, fontWeight: '700' },
  // Closed <select> (web :46-49) — px-3 py-2 rounded-xl font-mono text-xs
  countryBox: {
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
    alignSelf: 'flex-start',
    height: 36,
    justifyContent: 'center',
  },
  countryBoxDark: { backgroundColor: V4.slate950, borderColor: V4.slate800 },
  countryBoxLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  countryText: { fontSize: 12, lineHeight: 16, fontFamily: monoFamily('400'), fontVariant: ['tabular-nums'] },
  countryTextDark: { color: '#FFFFFF' },
  countryTextLight: { color: L.ink, fontWeight: '700' },
  measureStack: {
    position: 'absolute',
    left: -9999,
    top: 0,
    opacity: 0,
    flexDirection: 'column',
    alignItems: 'flex-start', // natural text widths (not stretched to max)
  },
  // Results box (web :58) — rounded-2xl border-slate-800/60 bg-slate-950/80
  results: {
    borderRadius: R.xxl, // web rounded-2xl = 16
    borderWidth: 1,
    overflow: 'hidden',
  },
  resultsDark: { backgroundColor: 'rgba(2,6,24,0.8)', borderColor: 'rgba(29,41,61,0.6)' },
  resultsLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  // web :60 — searching: py-12 (48px vertical pad) text-sm font-bold
  searchingWrap: { paddingVertical: 48, alignItems: 'center', justifyContent: 'center', gap: 8 },
  // web :60 — text-sm font-bold text-slate-400
  searchingText: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  searchingTextDark: { color: V4.slate400 },
  searchingTextLight: { color: L.slate600 },
  noResults: { padding: 24, alignItems: 'center' }, // web p-6 text-center
  // web :66 — text-xs text-slate-500 font-medium
  noResultsText: { fontSize: 12, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
  noResultsTextDark: { color: V4.slate500 },
  noResultsTextLight: { color: L.slate700 },
  // Row (web :74) — px-4 py-3 text-sm gap-3; divide-y BETWEEN rows only
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12, // web gap-3
    paddingHorizontal: 16, // web px-4
    paddingVertical: 12, // web py-3
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: V4.slate900 }, // web divide-slate-900 (light: divide-amber-100 → #FEF3C6)
  // Flag chip (web :76) — w-8 h-8 rounded-lg bg-slate-800/60 border-slate-700/60
  flag: {
    fontSize: 16, // web text-base
    width: 32,
    height: 32,
    lineHeight: 30,
    textAlign: 'center',
    textAlignVertical: 'center',
    borderRadius: R.lg, // web rounded-lg = 10
    overflow: 'hidden',
  },
  flagDark: { backgroundColor: 'rgba(29,41,61,0.6)', borderWidth: 1, borderColor: 'rgba(49,65,88,0.6)' }, // bg-slate-800/60 border-slate-700/60
  flagLight: { backgroundColor: L.slate50, borderWidth: 1, borderColor: L.flagBc },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 20 }, // web gap-1.5, name lh20
  // Inspectable player-name buttons (web: name <button> + ExternalLink icon)
  inspectNameWrap: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, maxWidth: '100%' },
  inspectGlyph: { color: light ? L.ink2 : V4.slate500, fontSize: 11 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 14.3 },
  name: { fontWeight: '700', fontSize: 14, lineHeight: 20 }, // web text-sm font-bold
  nameDark: { color: '#FFFFFF' },
  nameLight: { color: L.gold },
  extIconText: { fontSize: 10 },
  extIconDark: { color: V4.slate500 },
  extIconLight: { color: L.ink2 },
  // web :91 — text-[10px] font-mono text-slate-400 font-semibold (lh 14.2857)
  tag: { color: V4.slate400, fontSize: 10, lineHeight: 14.3, fontFamily: monoFamily('600') },
  tagDark: { color: V4.slate400 },
  tagLight: { color: '#334155' },
  onlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: V4.emerald500 }, // web bg-emerald-500 → #00BC7D
  // web :92 — [CLAN] pill: text-[9px] font-bold text-bronze bg-bronze/10
  // border-bronze/30 px-1.5 rounded-full; light → amber-800/amber-100/amber-300.
  clanPill: {
    borderRadius: 999,
    paddingHorizontal: 6, // web px-1.5
    paddingVertical: 0,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  clanPillDark: { backgroundColor: 'rgba(94,68,32,0.1)', borderColor: 'rgba(94,68,32,0.3)' },
  clanPillLight: { backgroundColor: L.amberBadgeBg, borderColor: L.amberBadgeBc },
  clanPillText: { fontSize: 9, lineHeight: 13, fontWeight: '700' },
  clanPillTextDark: { color: V4.bronze },
  clanPillTextLight: { color: L.amberBadgeText },
  // web :94 — text-[10px] font-mono font-bold text-slate-400
  statLine: { fontSize: 10, lineHeight: 14.3, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') },
  statLineDark: { color: V4.slate400 },
  statLineLight: { color: L.slate700 },
  // Relation pills (web :100-112) — inline-flex gap-1 text-[10px] font-bold
  // px-2 py-1 rounded-full
  relationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4, // web gap-1
    borderRadius: 999,
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
    alignSelf: 'center', // web li items-center — pill centers vertically (measured y395)
  },
  pillText: { fontSize: 10, lineHeight: 14.3, fontWeight: '700' },
  youPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, alignSelf: 'center' },
  youPillDark: { backgroundColor: V4.slate800 }, // web bg-slate-800
  youPillLight: { backgroundColor: L.slate200 }, // light bg-slate-200
  youPillTextDark: { color: V4.slate400 },
  youPillTextLight: { color: L.ink2 },
  connectedPillDark: { backgroundColor: 'rgba(0,188,125,0.1)', borderWidth: 1, borderColor: 'rgba(0,188,125,0.3)' }, // bg-emerald-500/10 border-emerald-500/30
  connectedPillLight: { backgroundColor: L.emerald50, borderWidth: 1, borderColor: L.emerald100Bc },
  connectedPillTextDark: { color: V4.emerald400 },
  connectedPillTextLight: { color: '#006045' },
  sentPillDark: { backgroundColor: 'rgba(254,154,0,0.1)', borderWidth: 1, borderColor: 'rgba(254,154,0,0.3)' }, // bg-amber-500/10 border-amber-500/30
  sentPillLight: { backgroundColor: L.amberBadgeBg, borderWidth: 1, borderColor: L.amberBadgeBc },
  sentPillTextDark: { color: V4.amber400 },
  sentPillTextLight: { color: L.amberBadgeText },
  acceptPillDark: { backgroundColor: 'rgba(71,87,109,0.1)', borderWidth: 1, borderColor: 'rgba(71,87,109,0.3)' }, // bg-info/10 border-info/30
  acceptPillLight: { backgroundColor: 'rgba(3,105,161,0.1)', borderWidth: 1, borderColor: 'rgba(3,105,161,0.3)' },
  acceptPillTextDark: { color: V4.info },
  acceptPillTextLight: { color: L.info },
  // Connect (web :114) — px-3 py-1.5 rounded-lg text-[10px] font-bold
  connectBtn: {
    paddingHorizontal: 12, // web px-3
    paddingVertical: 6, // web py-1.5
    minHeight: 28,
  },
  connectBtnDark: { backgroundColor: 'rgba(94,68,32,0.2)', borderColor: 'rgba(94,68,32,0.4)' }, // bg-bronze/20 border-bronze/40
  connectBtnLight: { backgroundColor: L.amber500, borderColor: L.amber600 },
  connectTextDark: { color: V4.bronze },
  connectTextLight: { color: L.ink, fontWeight: '800' },
  // Country picker modal
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  pickerCard: {
    borderWidth: 1,
    borderRadius: R.xl,
    overflow: 'hidden',
    maxHeight: 420,
    minWidth: 220,
  },
  pickerCardDark: { backgroundColor: V4.slate900, borderColor: V4.slate800 },
  pickerCardLight: { backgroundColor: L.white, borderColor: L.amberBc },
  pickerScroll: { flexGrow: 0 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickerRowActive: { backgroundColor: light ? L.amberBadgeBg : 'rgba(165,129,0,0.2)' },
  pickerRowText: { fontSize: 12, lineHeight: 16, flexShrink: 1 },
  pickerRowTextDark: { color: '#FFFFFF' },
  pickerRowTextLight: { color: L.ink },
  });
}

export default SearchTab;
