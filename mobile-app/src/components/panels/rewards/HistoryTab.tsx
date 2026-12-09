// ============================================================================
// HistoryTab.tsx — native port of web rewards/history-tab.tsx
// ============================================================================
// Last-7-days claim ledger: GET /api/player/claims/history → { entries, total }
// where entries are { id, type, reward, detail, createdAt }. Type icons, the
// detail strings and the DD MMM date format mirror the web exactly.

import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, getThemeMode, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { fmtChipsIndian } from '@/lib/format-chips';

interface HistoryEntry {
  id: string;
  type: string;
  reward: number;
  detail: string;
  createdAt: string;
}

interface HistoryTabProps {
  history: HistoryEntry[];
  historyLoading: boolean;
  /** Surfaced when the history fetch fails (web P2-FETCH-ERRORS). */
  historyError?: string | null;
  onRetryHistory?: () => void;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const typeIcon = (t: string): string =>
  t === 'daily' ? '📅' : t === 'hourly' ? '⏰' : t === 'streak_milestone' ? '🏆' : t === 'promo' ? '🎟️' : '📺';

/** Web renders toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }). */
function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function HistoryTab({ history, historyLoading, historyError, onRetryHistory }: HistoryTabProps) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          <Text style={styles.bannerStrong}>LAST 7 DAYS{'\n'}</Text>
          {/* R4 (web history-tab.tsx:28): web copy verbatim. */}
          All your rewards from the past week — daily, hourly, streak milestones, promos, and video ads.
        </Text>
      </View>

      {/* Inline error banner — only this tab is affected (web P2-FETCH-ERRORS). */}
      {historyError ? (
        <View style={styles.errRow}>
          <Text style={styles.errText}>{historyError}</Text>
          <Pressable
            style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            onPress={onRetryHistory}
          >
            <Text style={styles.retryText}>↻ Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {historyLoading ? (
        // web: py-8 Loader2 w-6 text-slate-500 — spinner only, no label
        <View style={styles.loadingRow}>
          <ActivityIndicator color={theme.slate500} />
        </View>
      ) : history.length === 0 ? (
        // web empty state: text-center py-8 text-xs text-slate-500 — ONE line,
        // regular weight, no icon/title split
        <Text style={styles.emptyText}>
          No claim history in the last 7 days. Start claiming daily rewards!
        </Text>
      ) : (
        <View style={styles.table}>
          <View style={styles.thead}>
            <Text style={[styles.th, styles.colNum]}>#</Text>
            <Text style={[styles.th, styles.colType]}>Type</Text>
            <Text style={[styles.th, styles.colDetail]}>Detail</Text>
            <Text style={[styles.th, styles.colReward, styles.right]}>Reward</Text>
            <Text style={[styles.th, styles.colDate, styles.right]}>Date</Text>
          </View>
          <ScrollView style={styles.tbody} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {history.map((e, i) => (
              <View key={e.id} style={styles.tr}>
                <Text style={[styles.td, styles.colNum, styles.tdMuted]}>{i + 1}</Text>
                <View style={styles.colType}>
                  <Text style={styles.tdIcon}>{typeIcon(e.type)}</Text>
                  <Text style={[styles.td, styles.tdType]} numberOfLines={1}>
                    {e.type.replace('_', ' ')}
                  </Text>
                </View>
                <Text style={[styles.td, styles.colDetail]} numberOfLines={2}>
                  {e.detail}
                </Text>
                <Text style={[styles.td, styles.colReward, styles.right, styles.tdReward]}>
                  +{fmtChipsIndian(e.reward)}c
                </Text>
                <Text style={[styles.td, styles.colDate, styles.right, styles.tdMuted]}>
                  {formatDay(e.createdAt)}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  banner: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14, // web rounded-xl = 14 (claims audit 2026-11-25)
    padding: 10,
  },
  bannerText: { color: theme.slate300, fontSize: 11, lineHeight: 18, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  bannerStrong: { color: theme.slate300, fontWeight: '700' },
  errRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: 'rgba(30,41,59,0.6)',
    borderRadius: 10, // web rounded-lg = 10
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errText: { color: theme.slate500, fontSize: 12, flexShrink: 1 },
  retryBtn: {
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#0F172A',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pressed: { opacity: 0.85 },
  retryText: { color: theme.slate400, fontSize: 11, fontWeight: '700' },
  // web loading: flex items-center justify-center py-8
  loadingRow: { paddingVertical: 32, alignItems: 'center', justifyContent: 'center' },
  // web empty: text-center py-8 text-xs text-slate-500 (12/16 regular)
  emptyText: {
    color: theme.slate500,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    paddingVertical: 32,
    fontWeight: getThemeMode() === 'light' ? '700' : '400',
  },
  table: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(30,41,59,0.6)',
    borderRadius: 16,
    overflow: 'hidden',
  },
  thead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : '#020617',
  },
  th: {
    color: theme.slate500,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  tbody: { maxHeight: 384 },
  tr: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#0F172A',
  },
  td: { color: theme.foreground, fontSize: 12 },
  tdMuted: { color: theme.slate500 },
  tdType: { color: theme.slate300, fontWeight: '700', textTransform: 'uppercase', fontSize: 11, flexShrink: 1 },
  tdIcon: { fontSize: 12 },
  tdReward: {
    color: theme.emerald400,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  right: { textAlign: 'right' },
  colNum: { flex: 1 },
  colType: { flex: 3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  colDetail: { flex: 4, color: theme.mutedForeground },
  colReward: { flex: 2 },
  colDate: { flex: 2 },
  });
}

export default HistoryTab;
