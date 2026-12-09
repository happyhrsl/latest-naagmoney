// ============================================================================
// ArenaChoiceModal.tsx — Dynamic Arena Scaling UI ("ARENA BUFFER ZONE")
// Native port of venom-arena-client/src/components/modals/arena-choice-modal.tsx.
// ============================================================================
// Shown when the player tries to join an arena that's in the buffer zone
// (450+ real players — ARENA_SCALING_THRESHOLD). Gives the player a choice:
//   1. "Join Active Crowded Arena" — proceed with the current arena
//      (450-500 players, maximum chaos, high reward density).
//   2. "Join Fresh New Arena Table" — redirect to the least-crowded regional
//      server of the same tier (more room to grow, easier start).
//
// Light mode: html.light .bg-[#111118] remap (web globals.css:625-652) — white
// card + #F5A33E border, h2/p re-colored, amber row #FFFBEB/#FCD34D, emerald
// row #ECFDF5/#6EE7B7. Amber/emerald/slate text routes through theme tokens
// (which already carry the html.light values) so both modes flip correctly.

import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, useStyles, getThemeMode, useThemeVersion } from '@/components/ui';
import { FlameIcon, SparklesIcon, UsersIcon, XIcon } from '@/lib/icons';

interface ArenaChoiceModalProps {
  arenaName: string;
  playerCount: number;
  maxPlayers: number;
  freshRegionName: string;
  freshPlayerCount: number;
  onChooseCrowded: () => void;
  onChooseFresh: () => void;
  onClose: () => void;
}

// Number format parity with web `n.toLocaleString()` (en-US grouping).
const fmt = (n: number): string => n.toLocaleString('en-US');

export function ArenaChoiceModal({
  arenaName,
  playerCount,
  maxPlayers,
  freshRegionName,
  freshPlayerCount,
  onChooseCrowded,
  onChooseFresh,
  onClose,
}: ArenaChoiceModalProps) {
  // Re-render on light/dark flips (modal mounts on demand; tokens are read live).
  useThemeVersion();
  const light = getThemeMode() === 'light';
  const styles = useStyles(makeStyles);

  // Surfaces with explicit light remaps (web globals.css:625-652); text colors
  // ride the theme tokens (amber400/slate400/slate500 carry the light values).
  const C = light
    ? {
        cardBg: '#FFFFFF',
        cardBorder: '#F5A33E',
        crowdedBg: '#FFFBEB',
        crowdedBorder: theme.amber300,
        freshBg: '#ECFDF5',
        freshBorder: theme.emerald300,
        arenaSpan: theme.amber400, // [class*="text-amber-"] → #b45309 in light
      }
    : {
        cardBg: '#111118',
        cardBorder: 'rgba(245,158,11,0.2)', // border-amber-500/20
        crowdedBg: 'rgba(245,158,11,0.1)', // bg-amber-500/10
        crowdedBorder: 'rgba(245,158,11,0.3)', // border-amber-500/30
        freshBg: 'rgba(16,185,129,0.1)', // bg-emerald-500/10
        freshBorder: 'rgba(16,185,129,0.3)', // border-emerald-500/30
        arenaSpan: 'rgba(251,191,36,0.8)', // text-amber-400/80 font-semibold
      };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} visible>
      {/* fixed inset-0 bg-black/80 backdrop-blur px-4 (backdrop tap = close) */}
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close arena choice">
        <View
          style={[styles.card, { backgroundColor: C.cardBg, borderColor: C.cardBorder }]}
          onStartShouldSetResponder={() => true}
        >
          {/* Close — absolute top-3 right-3 X (text-white/30 per web; the
              html.light block does not override it) */}
          <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn} accessibilityLabel="Close">
            <XIcon size={16} color="rgba(255,255,255,0.3)" />
          </Pressable>

          {/* Title — Users icon + "ARENA BUFFER ZONE" */}
          <View style={styles.titleRow}>
            <UsersIcon size={16} color={theme.amber400} />
            <Text style={[styles.title, { color: theme.amber400 }]}>ARENA BUFFER ZONE</Text>
          </View>

          {/* Body — "{arena} has N real players — it's in the high-intensity
              buffer zone (N/M). Choose your experience:" */}
          <Text style={[styles.body, { color: theme.slate400 }]}>
            <Text style={[styles.arenaSpan, { color: C.arenaSpan }]}>{arenaName}</Text>
            {' '}has{' '}
            <Text style={[styles.countStrong, { color: theme.amber400 }]}>{fmt(playerCount)}</Text>
            {' '}real players — it's in the high-intensity buffer zone ({fmt(playerCount)}/{fmt(maxPlayers)}).
            {' '}Choose your experience:
          </Text>

          {/* Choice 1: Crowded */}
          <Pressable
            onPress={onChooseCrowded}
            style={({ pressed }) => [
              styles.choice,
              styles.choiceCrowded,
              { backgroundColor: C.crowdedBg, borderColor: C.crowdedBorder },
              pressed && styles.choicePressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Join Active Crowded Arena"
          >
            <View style={[styles.choiceCircle, styles.choiceCircleCrowded]}>
              <FlameIcon size={20} color={theme.amber400} />
            </View>
            <View style={styles.choiceBody}>
              <Text style={[styles.choiceTitle, { color: theme.amber400 }]}>Join Active Crowded Arena</Text>
              <Text style={[styles.choiceSub, { color: theme.slate400 }]}>
                High intensity · {fmt(playerCount)}/{fmt(maxPlayers)} players · maximum chaos · high reward density
              </Text>
            </View>
          </Pressable>

          {/* Choice 2: Fresh */}
          <Pressable
            onPress={onChooseFresh}
            style={({ pressed }) => [
              styles.choice,
              styles.choiceFresh,
              { backgroundColor: C.freshBg, borderColor: C.freshBorder },
              pressed && styles.choicePressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Join Fresh New Arena Table"
          >
            <View style={[styles.choiceCircle, styles.choiceCircleFresh]}>
              <SparklesIcon size={20} color={theme.emerald400} />
            </View>
            <View style={styles.choiceBody}>
              <Text style={[styles.choiceTitle, { color: theme.emerald400 }]}>Join Fresh New Arena Table</Text>
              <Text style={[styles.choiceSub, { color: theme.slate400 }]}>
                Less crowded · {freshRegionName} server · {fmt(freshPlayerCount)} players · more room to grow · easier start
              </Text>
            </View>
          </Pressable>

          {/* Footer — verbatim web copy */}
          <Text style={[styles.footer, { color: theme.slate500 }]}>
            New arena tables spawn automatically at 450 real players. Player 501 is rejected with
            "Arena is full".
          </Text>
        </View>
      </Pressable>
    </Modal>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.8)', // bg-black/80
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16, // px-4
    },
    // w-[360px] max-w-[92vw] rounded-2xl p-5 (border color is mode-conditional).
    card: {
      width: 360,
      maxWidth: '92%',
      borderRadius: 16, // rounded-2xl
      borderWidth: 1,
      padding: 20, // p-5
      gap: 0,
    },
    // absolute top-3 right-3.
    closeBtn: {
      position: 'absolute',
      top: 12,
      right: 12,
      padding: 4,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }, // gap-2 mb-1
    title: { fontSize: 14, fontWeight: '700', letterSpacing: 0.4 }, // text-sm font-bold tracking-wide
    body: { fontSize: 11, lineHeight: 18, marginBottom: 20, marginTop: 2 }, // text-[11px] leading-relaxed mb-5
    arenaSpan: { fontSize: 11, fontWeight: '600' }, // text-amber-400/80 font-semibold
    countStrong: { fontSize: 11, fontWeight: '700' }, // font-bold text-amber-400
    // w-full p-3.5 rounded-xl border flex items-center gap-3 text-left.
    choice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      borderRadius: 12,
      borderWidth: 1,
      padding: 14,
    },
    choiceCrowded: { marginBottom: 10 }, // mb-2.5
    choiceFresh: { marginBottom: 0 },
    choicePressed: { opacity: 0.85 },
    // w-10 h-10 rounded-full (bg tint is mode-stable: amber/emerald /15).
    choiceCircle: {
      width: 40,
      height: 40,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    choiceCircleCrowded: { backgroundColor: 'rgba(245,158,11,0.15)' },
    choiceCircleFresh: { backgroundColor: 'rgba(16,185,129,0.15)' },
    choiceBody: { flex: 1, minWidth: 0 },
    choiceTitle: { fontSize: 14, fontWeight: '700' }, // text-sm font-bold
    choiceSub: { fontSize: 10, marginTop: 2, lineHeight: 14 }, // text-[10px] mt-0.5
    footer: { fontSize: 10, textAlign: 'center', marginTop: 16 }, // mt-4 text-center text-[10px]
  });

export default ArenaChoiceModal;
