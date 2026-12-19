// ============================================================================
// MatchHistorySection.tsx — native port of the web player-profile history tab
// ("Match Run Records Ledger"), WEB-EXACT mobile geometry
// (player-profile.tsx :1688-1936, 390px):
//   tab wrap: space-y-3 (12px) — provided by ProfilePanel
//   header block: flex-col gap-3 border-b border-slate-900 pb-2 — h3
//     text-sm bold uppercase tracking-wider slate-300 (14/20 ls0.7) with
//     History w-4 (16) text-info gap-2, then "Showing X of Y operations"
//     text-xs mono slate-500 (12/16)
//   chips banner: flex justify-between gap-3 rounded-xl (r14) border-emerald-500/20
//     bg-emerald-500/5 px-2.5 py-1.5 (10/6) — Coins w-4 emerald-400 + "Your
//     Chips" 11px bold uppercase ls0.55 slate-400 | value 16px mono bold lh24
//   filter row: Filter w-3.5 (14) slate-500 + pills px-2.5 py-1 (10/4)
//     rounded-lg (r10) text-[11px] bold; active bg-primary/15 border-primary/30
//     text-primary; inactive bg-slate-950/40 border-slate-800 text-slate-400
//   summary: rounded-lg (r10) border-slate-800 bg-slate-950/40 px-2.5 py-1
//     (10/4) 11px mono, gap-x-4
//   entry card: bg-slate-950/40 border-slate-900 rounded-xl (r14) p-2
//     space-y-1.5 — top: Compass w-3.5 info + arena 12px bold slate-300 +
//     buyIn 11px mono; status pill r8 px-2 py-0.5 11px mono bold (emerald /
//     rose); 2-col grid gap-2: label 11px mono uppercase slate-500 + value
//     mono (16.5 line boxes); time: Clock w-2.5 (10) + 11px mono slate-500
//   Load More: rounded-xl border-slate-700 bg-slate-950/60 px-3 py-1.5
//     text-[11px] bold slate-300 + ChevronDown w-3.5
// Light-mode pairs mirror globals.css (bg-slate-950/40→#FEF8EE,
// border-slate-900→#FDE68A, border-slate-800→#FDE68A, slate-500→#1E293B w700,
// emerald→#047857, rose/red→#B91C1C, primary→#F5A33E).
//   GET /api/player/match-history?limit=25&offset=0[&status=EXTRACTED|COLLIDED]
//     → { entries: [...], total }
// `type: 'ledger'` rows are non-match TransactionLedger flows — the server
// already maps each ledger type into a human-readable arenaName label.
// Views only — no nested vertical ScrollView.
// ============================================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { ARENA_TIERS } from '@/lib/game-config';
import { Loading, theme, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { ChevronDownIcon, ClockIcon, CoinsIcon, CompassIcon, FilterIcon, HistoryIcon } from '@/lib/icons';

type HistoryFilter = 'all' | 'EXTRACTED' | 'COLLIDED';

interface HistoryEntry {
  id: string;
  type: 'match' | 'ledger';
  arenaId: string;
  arenaName: string;
  isOnline: boolean;
  status: 'EXTRACTED' | 'COLLIDED';
  chipsEarned: number;
  chipsLost: number;
  kills: number;
  snakeLength: number;
  durationSec: number;
  createdAt: string;
}

interface MatchHistoryResponse {
  entries: HistoryEntry[];
  total: number;
}

const HISTORY_LIMIT = 25;

// arenaId -> Arena Entry chip cost (ARENA_TIERS is the single source of truth) —
// powers the "Scrap Alley (10c)" inline label, same as the web ledger.
const ARENA_BUYIN: Record<string, number> = Object.fromEntries(
  ARENA_TIERS.map((a) => [a.id, a.buyIn] as const),
);

const FILTERS: ReadonlyArray<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'EXTRACTED', label: 'Extracted' },
  { id: 'COLLIDED', label: 'Collided' },
];

/** "Mar 5, 2025 14:32:07" — web ledger timestamp format. */
function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${date} ${time}`;
}

export function MatchHistorySection({ bankedChips }: { bankedChips: number }) {
  const styles = useStyles(makeStyles);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Web fetchDbMatches port — reset (offset 0) on mount / filter change,
  // append (offset = current length) for "Load 25 More". Stable identity
  // (deps []) so the filter effect does NOT re-fire after an append, which
  // would otherwise reset the just-loaded extra pages.
  // SECOND-AUDIT FIX #16: request-order guard. Switching the filter while a
  // "Load more" was in flight used to append the OLD filter's rows and
  // overwrite the total. A monotonically increasing sequence token makes any
  // stale response self-discard (also covers the append path: if the filter
  // changed mid-flight, the old append is dropped, not merged).
  const fetchSeqRef = React.useRef(0);
  const fetchEntries = useCallback(async (f: HistoryFilter, offset: number, append: boolean) => {
    const seq = ++fetchSeqRef.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      // Query built manually (URLSearchParams is not a guaranteed Hermes global).
      const qs =
        `limit=${HISTORY_LIMIT}&offset=${offset}` + (f !== 'all' ? `&status=${f}` : '');
      const data = await apiJson<MatchHistoryResponse>(`/api/player/match-history?${qs}`);
      const rawEntries = data?.entries;
      const raw = Array.isArray(rawEntries) ? rawEntries : [];
      const mapped: HistoryEntry[] = raw.map((m) => ({
        id: String(m?.id ?? `${m?.createdAt ?? ''}-${m?.arenaId ?? ''}`),
        type: m?.type === 'ledger' ? 'ledger' : 'match',
        arenaId: typeof m?.arenaId === 'string' ? m.arenaId : '',
        arenaName:
          typeof m?.arenaName === 'string' && m.arenaName.length > 0 ? m.arenaName : 'Unknown',
        isOnline: m?.isOnline !== false,
        status: m?.status === 'COLLIDED' ? 'COLLIDED' : 'EXTRACTED',
        chipsEarned: Math.max(0, Number(m?.chipsEarned ?? 0)),
        chipsLost: Math.max(0, Number(m?.chipsLost ?? 0)),
        kills: Math.max(0, Number(m?.kills ?? 0)),
        snakeLength: Math.max(0, Number(m?.snakeLength ?? 0)),
        durationSec: Math.max(0, Number(m?.durationSec ?? 0)),
        createdAt:
          typeof m?.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
      }));
      if (seq !== fetchSeqRef.current) return; // a newer request superseded this one
      setEntries((prev) => (append ? [...prev, ...mapped] : mapped));
      setTotal(Math.max(0, Number(data?.total ?? mapped.length)));
      setError(null);
    } catch (e) {
      if (seq === fetchSeqRef.current) setError((e as Error).message);
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchEntries(filter, 0, false);
  }, [filter, fetchEntries]);

  const loadMore = () => {
    if (loading || loadingMore) return;
    void fetchEntries(filter, entries.length, true);
  };

  // Estimated Balance Before/After — computed BACKWARDS from the player's
  // CURRENT bankedChips (web parity): the newest row's balance-after equals
  // the current wallet; each older row subtracts that row's net chip delta.
  const rows = useMemo(() => {
    let running = bankedChips;
    return entries.map((m) => {
      const net = m.chipsEarned - m.chipsLost;
      const row = {
        entry: m,
        balanceAfter: running,
        balanceBefore: running - net,
        buyIn: ARENA_BUYIN[m.arenaId],
      };
      running -= net;
      return row;
    });
  }, [entries, bankedChips]);

  // FEATURE 4: summary — earned / lost / net across the SHOWN rows only.
  const summary = useMemo(
    () =>
      entries.reduce(
        (acc, m) => ({ earned: acc.earned + m.chipsEarned, lost: acc.lost + m.chipsLost }),
        { earned: 0, lost: 0 },
      ),
    [entries],
  );
  const net = summary.earned - summary.lost;
  const hasMore = entries.length < total;

  return (
    <View>
      {/* web :1690-1698 — header block: title row + counter, border-b pb-2 */}
      <View style={styles.headerBlock}>
        <View style={styles.titleRow}>
          <HistoryIcon size={16} color={theme.info} />
          <Text style={styles.ledgerTitle}>Match Run Records Ledger</Text>
        </View>
        <Text style={styles.showing}>
          Showing {entries.length} of {total || entries.length} operations
        </Text>
      </View>

      {/* FEATURE 2: current chips banner — web :1701-1709 */}
      <View style={styles.chipsBanner}>
        <View style={styles.bannerLeft}>
          <CoinsIcon size={16} color={theme.emerald400} />
          <Text style={styles.chipsBannerLabel}>Your Chips</Text>
        </View>
        <Text style={styles.chipsBannerValue}>{bankedChips.toLocaleString()} c</Text>
      </View>

      {/* Filter tabs — All / Extracted / Collided (web :1712-1728) */}
      <View style={styles.filterRow}>
        <FilterIcon size={14} color={theme.slate500} />
        {FILTERS.map((f) => (
          <Pressable
            key={f.id}
            onPress={() => setFilter(f.id)}
            style={({ pressed }) => [
              styles.filterPill,
              filter === f.id && styles.filterPillActive,
              pressed && styles.pressed,
            ]}
            accessibilityLabel={`${f.label} filter`}
          >
            <Text style={[styles.filterText, filter === f.id && styles.filterTextActive]}>
              {f.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading ? (
        <Loading label="LOADING MATCH HISTORY…" />
      ) : rows.length === 0 ? (
        error ? null : (
          // web :1733-1740 — dashed empty state with two copy lines (P14)
          <View style={styles.emptyBox}>
            <HistoryIcon size={24} color={theme.slate600} />
            <Text style={styles.emptyText}>
              {'No match records found in the ledger.'}
            </Text>
            <Text style={styles.emptyHint}>
              {
                'Play arena matches to log your extraction data here. Future matches will appear automatically.'
              }
            </Text>
          </View>
        )
      ) : (
        <View style={{ gap: 12 }}>
          {/* Summary row — web :1745-1756 (r10, gap-x-4) */}
          <View style={styles.summaryRow}>
            <Text style={styles.summaryMuted}>
              Showing <Text style={styles.summaryStrong}>{rows.length}</Text> matches
            </Text>
            <Text style={styles.summaryDot}>·</Text>
            <Text style={styles.summaryEarned}>+{summary.earned.toLocaleString()}c earned</Text>
            <Text style={styles.summaryLost}>-{summary.lost.toLocaleString()}c lost</Text>
            <Text style={styles.summaryDot}>·</Text>
            <Text style={net >= 0 ? styles.summaryEarned : styles.summaryLost}>
              Net: {net >= 0 ? '+' : '-'}
              {Math.abs(net).toLocaleString()}c
            </Text>
          </View>

          {/* Ledger entries (matches + non-match ledger ops) */}
          {rows.map(({ entry: m, balanceBefore, balanceAfter, buyIn }) => {
            const extract = m.status === 'EXTRACTED';
            return (
              <View key={m.id} style={styles.entryCard}>
                <View style={styles.entryTop}>
                  <View style={styles.entryTitleBox}>
                    {/* web :1851 — Compass w-3.5 text-info */}
                    <CompassIcon size={14} color={theme.info} />
                    <Text style={styles.entryArena} numberOfLines={1}>
                      {m.arenaName}
                    </Text>
                    {m.type === 'match' && typeof buyIn === 'number' ? (
                      <Text style={styles.entryBuyIn}> ({buyIn.toLocaleString()}c)</Text>
                    ) : null}
                  </View>
                  {/* web :1859-1867 — EXTRACTED emerald / COLLIDED rose pill
                      (Badge r8 px-2 py-0.5 text-[11px] mono bold) */}
                  <View style={extract ? styles.extractedBadge : styles.collidedBadge}>
                    <Text style={extract ? styles.extractedBadgeText : styles.collidedBadgeText}>
                      {m.status}
                    </Text>
                  </View>
                </View>
                <View style={styles.entryGrid}>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Chips</Text>
                    <Text
                      style={[
                        styles.cellValue,
                        { color: extract ? theme.emerald400 : theme.rose400 },
                      ]}
                    >
                      {extract
                        ? `+${m.chipsEarned.toLocaleString()}`
                        : `-${m.chipsLost.toLocaleString()}`}{' '}
                      c
                    </Text>
                  </View>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Balance Before</Text>
                    <Text style={styles.cellMuted}>{balanceBefore.toLocaleString()} c</Text>
                  </View>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Balance After</Text>
                    <Text style={styles.cellStrong}>{balanceAfter.toLocaleString()} c</Text>
                  </View>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Kills</Text>
                    <Text style={styles.cellValue}>{m.kills}</Text>
                  </View>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Tail Score</Text>
                    <Text style={[styles.cellValue, styles.cellTail]}>{m.snakeLength || 10}</Text>
                  </View>
                  <View style={styles.entryCell}>
                    <Text style={styles.cellLabel}>Duration</Text>
                    <Text style={styles.cellMuted}>{m.durationSec}s</Text>
                  </View>
                </View>
                {/* web :1899-1906 — Clock w-2.5 + timestamp */}
                <View style={styles.timeRow}>
                  <ClockIcon size={10} color={theme.slate500} />
                  <Text style={styles.entryTime}>{formatTimestamp(m.createdAt)}</Text>
                </View>
              </View>
            );
          })}

          {/* FEATURE 3: Load More pagination — web :1913-1931 (r14 px-3 py-1.5
              text-[11px] bold slate-300 + ChevronDown w-3.5) */}
          {loadingMore ? (
            <Loading label="LOADING…" />
          ) : null}
          {hasMore && !loadingMore ? (
            <View style={{ alignItems: 'center', paddingTop: 8 }}>
              <Pressable
                onPress={loadMore}
                style={({ pressed }) => [styles.loadMoreBtn, pressed && styles.pressed]}
                accessibilityLabel="Load 25 more"
              >
                <ChevronDownIcon size={14} color={theme.slate300} />
                <Text style={styles.loadMoreText}>Load 25 More</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  const slate900Border = light ? '#FDE68A' : '#0F172A'; // border-slate-900
  const slate800Border = light ? '#FDE68A' : '#1E293B'; // border-slate-800
  const card950Bg = light ? '#FEF8EE' : 'rgba(2,6,23,0.4)'; // bg-slate-950/40
  const mutedWeight = light ? '700' : '400';

  return StyleSheet.create({
  // web :1690 — flex-col gap-3 border-b border-slate-900 pb-2
  headerBlock: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: slate900Border,
    paddingBottom: 8,
  },
  // web :1691 — flex items-center gap-2; h3 text-sm bold uppercase slate-300
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ledgerTitle: {
    color: theme.slate300,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  // web :1695 — text-xs text-slate-500 font-mono (12/16)
  showing: { color: theme.slate500, fontSize: 12, lineHeight: 16, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  // web :1701 — rounded-xl border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5
  chipsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
    backgroundColor: 'rgba(16,185,129,0.05)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 12,
  },
  bannerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web :1704 — text-[11px] font-bold uppercase tracking-wider text-slate-400
  chipsBannerLabel: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  // web :1706 — text-base font-mono font-bold text-emerald-400 (16/24)
  chipsBannerValue: { color: theme.emerald400, fontSize: 16, lineHeight: 24, fontWeight: '700', fontFamily: monoFamily('700') },
  // web :1712 — flex items-center gap-2 (8)
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  // web :1719 — px-2.5 py-1 rounded-lg text-[11px] font-bold border (r10)
  filterPill: {
    borderWidth: 1,
    borderColor: light ? '#FDE68A' : '#1E293B', // border-slate-800
    backgroundColor: card950Bg, // bg-slate-950/40
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  filterPillActive: {
    borderColor: 'rgba(212,175,55,0.3)', // web border-primary/30
    backgroundColor: 'rgba(212,175,55,0.15)', // web bg-primary/15
  },
  filterText: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  filterTextActive: { color: theme.primary },
  error: { color: theme.danger, fontSize: 12 },
  // web :1733 — text-center py-6 border-dashed border-slate-900 rounded-2xl
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: slate900Border,
    borderRadius: 16,
    paddingVertical: 24,
    paddingHorizontal: 12,
    alignItems: 'center',
    marginTop: 12,
    gap: 4,
  },
  // web :1735 — text-xs text-slate-400 (12/16)
  emptyText: { color: theme.slate400, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  // web :1738 — text-[11px] text-slate-600 mt-0.5
  emptyHint: {
    color: theme.slate600,
    fontSize: 11,
    lineHeight: 16.5,
    textAlign: 'center',
    marginTop: 2,
    fontWeight: light ? '600' : '400',
  },
  // web :1745 — rounded-lg border-slate-800 bg-slate-950/40 px-2.5 py-1 gap-x-4
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 2,
    borderWidth: 1,
    borderColor: slate800Border,
    backgroundColor: card950Bg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  summaryMuted: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400') },
  summaryStrong: { color: theme.slate200, fontWeight: '700' }, // web text-slate-200
  summaryDot: { color: theme.slate700, fontSize: 11, lineHeight: 16.5 }, // web text-slate-700
  // web :1745 — text-[11px] font-mono: earned / lost / net are mono
  summaryEarned: { color: theme.emerald400, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  summaryLost: { color: theme.rose400, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // web :1847 — bg-slate-950/40 border-slate-900 rounded-xl p-2 space-y-1.5
  entryCard: {
    backgroundColor: card950Bg,
    borderWidth: 1,
    borderColor: slate900Border,
    borderRadius: 14,
    padding: 8,
    gap: 6,
  },
  entryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  entryTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  // web :1852 — text-xs font-bold text-slate-300 font-sans (12/16)
  entryArena: { color: theme.slate300, fontSize: 12, lineHeight: 16, fontWeight: '700', flexShrink: 1 },
  // web :1854 — text-[11px] font-mono text-slate-400
  entryBuyIn: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  entryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // web :1869 — grid grid-cols-2 gap-2 (2 cells per row)
  entryCell: { flexGrow: 1, flexBasis: '48%' },
  // web :1859 Badge — rounded-md (8) px-2 py-0.5 text-[11px] mono bold;
  // EXTRACTED bg-emerald-500/10 border-emerald-500/30 text-emerald-400
  extractedBadge: {
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  extractedBadgeText: { color: theme.emerald400, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // COLLIDED bg-rose-500/10 border-rose-500/30 text-rose-400
  collidedBadge: {
    backgroundColor: 'rgba(244,63,94,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  collidedBadgeText: { color: theme.rose400, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // web :1871 — text-slate-500 text-[11px] font-mono uppercase (block, 16.5)
  cellLabel: {
    color: theme.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontFamily: monoFamily('400'),
    letterSpacing: 0.55,
    textTransform: 'uppercase',
    fontWeight: mutedWeight as '400' | '700',
  },
  // web :1872 — inline value on the same 16.5 line box
  cellValue: { color: theme.foreground, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // web :1892 — text-info font-medium (mono family, weight 500)
  cellTail: { color: theme.info, fontWeight: '500', fontFamily: monoFamily('400') },
  cellMuted: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  cellStrong: { color: theme.slate200, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  // web :1899 — text-[11px] font-mono text-slate-500 flex items-center gap-1
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  entryTime: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  // web :1919 — rounded-xl border-slate-700 bg-slate-950/60 px-3 py-1.5
  // text-[11px] font-bold text-slate-300 gap-2
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.slate700,
    backgroundColor: light ? '#FFFFFF' : 'rgba(2,6,23,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  loadMoreText: { color: theme.slate300, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  pressed: { opacity: 0.85 },
  });
}

export default MatchHistorySection;
