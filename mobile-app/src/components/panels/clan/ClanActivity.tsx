// ============================================================================
// clan/ClanActivity.tsx — native port of web clan/clan-activity.tsx.
// Syndicate activity log: joins, leaves, deposits, promotions, war events…
// Latest 30 entries (server cap), icon per type, relative time.
// ============================================================================

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, Panel, Loading, useStyles } from '@/components/ui';
import { ACTIVITY_ICONS, timeAgo, type ActivityEntry } from './_types';
import { monoFamily } from '@/lib/fonts';

interface ClanActivityProps {
  activities: ActivityEntry[];
  activitiesLoading: boolean;
}

export function ClanActivity({ activities, activitiesLoading }: ClanActivityProps) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.headPanel}>
        <Text style={styles.title}>📜 Syndicate Activity Log</Text>
        <Text style={styles.sub}>
          Track all clan events — joins, leaves, deposits, promotions, and challenge completions.
        </Text>
      </View>
      {activitiesLoading ? (
        <Loading label="LOADING ACTIVITY…" />
      ) : (
        <Panel style={{ gap: 0 }}>
          {activities.length === 0 ? (
            // C6 — web clan-activity.tsx:24 empty state is ONLY "No activity yet.".
            <Text style={styles.emptyText}>No activity yet.</Text>
          ) : (
            activities.map((a, i) => {
              const icon = ACTIVITY_ICONS[a.type] || '•';
              return (
                <View key={a.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                  <Text style={styles.icon}>{icon}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.actorLine} numberOfLines={1}>
                      <Text style={styles.actorName}>{a.actorName}</Text>
                      <Text style={styles.actorTag}> {a.actorTag}</Text>
                      {a.detail ? <Text style={styles.detail}> {a.detail}</Text> : null}
                    </Text>
                  </View>
                  <Text style={styles.time}>{timeAgo(new Date(a.createdAt))}</Text>
                </View>
              );
            })
          )}
        </Panel>
      )}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  headPanel: {
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)', // web border-emerald-500/20
    backgroundColor: 'rgba(16,185,129,0.05)', // web bg-emerald-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 4,
  },
  title: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  sub: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16 }, // web text-[11px] text-slate-400
  // C6 — web :24 empty copy: single slate-500 line.
  emptyText: { color: theme.slate500, fontSize: 11, textAlign: 'center', paddingVertical: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
  rowBorder: { borderTopWidth: 1, borderTopColor: theme.slate900 }, // web divide-slate-900
  icon: { fontSize: 14, width: 24, textAlign: 'center' },
  actorLine: { fontSize: 12, lineHeight: 16 },
  actorName: { color: theme.foreground, fontWeight: '700' }, // web font-bold
  actorTag: { color: theme.slate500, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  detail: { color: theme.mutedForeground },
  time: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  });
}

export default ClanActivity;
