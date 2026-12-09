// ============================================================================
// MilestonesSection.tsx — native port of the web player-profile "Chip
// Milestones" collapsible section (roadmap + achieved list + empty state),
// WEB-EXACT mobile geometry (player-profile.tsx :1550-1656):
//   section: rounded-xl border-slate-900 bg-slate-950/40 (r14)
//   header btn: w-full px-2.5 py-1.5 (10/6) — Award w-4 amber-400 + h3
//     text-xs font-bold uppercase tracking-wider slate-300 + ChevronDown/Up
//     w-4 slate-500 (lucide 16px, NOT a text glyph)
//   body: px-2.5 pb-2.5 pt-3 space-y-3 border-t border-slate-900
//   roadmap box: rounded-xl border-slate-800 bg-slate-950/40 p-2; title
//     text-[10px] bold uppercase tracking-widest slate-500 mb-2 (11.5 lh);
//     rows: badge emoji text-sm w-5 center, name text-[11px] semibold,
//     chips text-[10px] mono, bar h-1 rounded bg-slate-800
//   empty: rounded-xl border-dashed border-slate-800 p-4 center — Trophy w-6
//     slate-600 mb-1, text-xs slate-400, hint text-[11px] slate-600 mt-0.5
//   achieved row: rounded-xl border-slate-800 bg-slate-950/40 px-2.5 py-1.5 —
//     emoji text-lg, name text-xs bold white, meta text-[11px] mono slate-500,
//     share pill rounded-lg bg-amber-500/10 border-amber-500/30 px-2 py-0.5
//     text-[11px] bold amber-300 + Share2 w-3
// ACHIEVED MILESTONE SHARE (web :1640-1648 + milestone-card modal :1988-2030):
// share opens a milestone-card modal with the 3-col Share / Download / Copy
// action row. The web generates a canvas PNG; native uses the OS Share sheet
// (Share.share) + clipboard copy of the same milestone text.
// ============================================================================

import React, { useEffect, useState } from 'react';
import { Modal, Pressable, Share, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { apiJson } from '@/lib/api';
import { MILESTONE_TIERS } from '@/lib/game-config';
import { theme, toast, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { haptic } from '@/lib/haptics';
import { AwardIcon, ChevronDownIcon, ChevronUpIcon, Share2Icon, TrophyIcon, XIcon } from '@/lib/icons';

interface PlayerMilestone {
  id: string;
  tierId: string;
  chipsAtMilestone: number;
  createdAt: string;
}

interface MilestonesResponse {
  milestones?: PlayerMilestone[];
}

type MilestoneTierShape = (typeof MILESTONE_TIERS)[number];

/** Branded milestone text — the payload for Share / Download / Copy PNG. */
function milestoneShareText(ms: PlayerMilestone, tier: MilestoneTierShape): string {
  return (
    `NaagMoney Milestone — ${tier.badge.split(' ')[0]} ${tier.name}\n` +
    `Unlocked at ${ms.chipsAtMilestone.toLocaleString('en-IN')} chips\n` +
    new Date(ms.createdAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  );
}

export function MilestonesSection({ bankedChips }: { bankedChips: number }) {
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  const [milestones, setMilestones] = useState<PlayerMilestone[] | null>(null);
  const [loading, setLoading] = useState(true);

  // Milestone-card modal (web handleGenerateMilestoneCard :880-930 port)
  const [cardTarget, setCardTarget] = useState<{ ms: PlayerMilestone; tier: MilestoneTierShape } | null>(null);
  const [cardCopied, setCardCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<MilestonesResponse>('/api/player/milestones');
        if (!cancelled) setMilestones(Array.isArray(data.milestones) ? data.milestones : []);
      } catch {
        if (!cancelled) setMilestones([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const roadmap = MILESTONE_TIERS.filter((t) => t.id !== 'all' && t.id !== 'rookie').reverse();
  const next = MILESTONE_TIERS.filter((t) => t.id !== 'all' && t.id !== 'rookie').find(
    (t) => bankedChips < t.minChips,
  );
  const achievedCount = milestones?.length ?? 0;

  // web handleMilestoneCardShare (:891-905) — OS share sheet covers the web's
  // navigator.share; works on native and web.
  const shareMilestoneCard = async () => {
    if (!cardTarget) return;
    try {
      await Share.share({ message: milestoneShareText(cardTarget.ms, cardTarget.tier) });
    } catch {
      /* user cancelled */
    }
  };

  // web handleMilestoneCardDownload / Copy (:886-930) — the native adaptation
  // copies the same milestone text to the clipboard + toast feedback.
  const copyMilestoneCard = () => {
    if (!cardTarget) return;
    (async () => {
      try {
        await Clipboard.setStringAsync(milestoneShareText(cardTarget.ms, cardTarget.tier));
        setCardCopied(true);
        toast.success('Copied');
        setTimeout(() => setCardCopied(false), 1600);
      } catch {
        toast.error('Clipboard copy failed');
      }
    })();
  };

  return (
    <View style={styles.section}>
      <Pressable
        style={styles.collapseHeader}
        onPress={() => {
          haptic('tickOn');
          setExpanded((v) => !v);
        }}
        accessibilityLabel="Chip Milestones"
      >
        <View style={styles.collapseLeft}>
          <AwardIcon size={16} color={theme.amber400} />
          <Text style={styles.sectionTitle}>Chip Milestones</Text>
          {!loading && achievedCount > 0 ? (
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{achievedCount}/6 achieved</Text>
            </View>
          ) : null}
        </View>
        {expanded ? (
          <ChevronUpIcon size={16} color={theme.slate500} />
        ) : (
          <ChevronDownIcon size={16} color={theme.slate500} />
        )}
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          {/* Milestone Tiers Roadmap (web :1575-1606) */}
          <View style={styles.roadmapBox}>
            <Text style={styles.roadmapTitle}>Milestone Tiers Roadmap</Text>
            <View style={{ gap: 6 }}>
              {roadmap.map((tier) => {
                const achieved = (milestones ?? []).some((ms) => ms.tierId === tier.id);
                const progress = Math.min(100, (bankedChips / tier.minChips) * 100);
                return (
                  <View key={tier.id} style={styles.roadmapRow}>
                    <Text style={[styles.roadmapEmoji, !achieved && styles.roadmapEmojiDim]}>
                      {tier.badge.split(' ')[0]}
                    </Text>
                    <View style={styles.roadmapMain}>
                      <View style={styles.roadmapTop}>
                        <Text
                          style={[styles.roadmapName, !achieved && styles.roadmapNameDim]}
                          numberOfLines={1}
                        >
                          {tier.name}
                        </Text>
                        <Text style={[styles.roadmapChips, achieved && styles.roadmapChipsHit]}>
                          {tier.minChips.toLocaleString('en-IN')}c {achieved ? '✓' : ''}
                        </Text>
                      </View>
                      <View style={styles.roadmapTrack}>
                        <View
                          style={[
                            styles.roadmapFill,
                            {
                              width: `${Math.min(progress, 100)}%`,
                              backgroundColor: achieved
                                ? theme.emerald500 // web bg-emerald-500
                                : progress > 75
                                  ? 'rgba(245,158,11,0.6)' // web bg-amber-500/60
                                  : 'rgba(71,85,105,0.5)', // web bg-slate-600/50
                            },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {loading ? (
            <Text style={styles.emptyText}>Loading…</Text>
          ) : (milestones ?? []).length === 0 ? (
            // web :1611-1620 — dashed empty box: Trophy w-6 slate-600 mb-1 +
            // text-xs slate-400 + hint text-[11px] slate-600 mt-0.5
            <View style={styles.emptyBox}>
              <TrophyIcon size={24} color={theme.slate600} />
              <Text style={styles.emptyTitle}>No chip milestones achieved yet.</Text>
              <Text style={styles.emptyText}>
                {`Banked: ${bankedChips.toLocaleString()}c — Next: ${
                  next
                    ? `${next.badge.split(' ')[0]} ${next.name} at ${next.minChips.toLocaleString('en-IN')}c`
                    : 'All tiers unlocked!'
                }. Keep extracting!`}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {(milestones ?? []).map((ms) => {
                const tier = MILESTONE_TIERS.find((t) => t.id === ms.tierId);
                if (!tier || tier.id === 'all') return null;
                return (
                  <View key={ms.id} style={styles.milestoneRow}>
                    <Text style={styles.milestoneEmoji}>{tier.badge.split(' ')[0]}</Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.milestoneName}>{tier.name}</Text>
                      <Text style={styles.milestoneMeta}>
                        {ms.chipsAtMilestone.toLocaleString('en-IN')} chips •{' '}
                        {new Date(ms.createdAt).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </Text>
                    </View>
                    {/* web :1640-1648 — achieved milestones render a Share
                        button that opens the milestone-card modal */}
                    <Pressable
                      style={({ pressed }) => [styles.shareBtn, pressed && styles.pressed]}
                      onPress={() => {
                        haptic('tickOn');
                        setCardCopied(false);
                        setCardTarget({ ms, tier });
                      }}
                      accessibilityLabel={`Share ${tier.name} milestone`}
                    >
                      <Share2Icon size={12} color={theme.amber300} />
                      <Text style={styles.shareBtnText}>Share</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* Milestone Card modal (web :1988-2030) */}
      <Modal
        visible={cardTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setCardTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Pressable
              style={styles.modalClose}
              onPress={() => setCardTarget(null)}
              accessibilityLabel="Close milestone card"
            >
              <XIcon size={14} color={theme.slate400} />
            </Pressable>
            {/* web :1996-1998 — amber-400 Trophy + "Milestone Card" header */}
            <View style={styles.modalHeader}>
              <TrophyIcon size={20} color={theme.amber400} />
              <Text style={styles.modalTitleHeading}>Milestone Card</Text>
            </View>
            <Text style={styles.modalHint}>Share your achievement with the world!</Text>
            <View style={styles.modalBody}>
              <Text style={styles.modalBadge}>
                {cardTarget?.tier.badge.split(' ')[0] ?? ''}
              </Text>
              <Text style={styles.modalTitle}>{cardTarget?.tier.name ?? ''}</Text>
              <Text style={styles.modalSubtitle}>
                {cardTarget
                  ? `Unlocked at ${cardTarget.ms.chipsAtMilestone.toLocaleString('en-IN')} chips • ${new Date(
                      cardTarget.ms.createdAt,
                    ).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}`
                  : ''}
              </Text>
            </View>
            <View style={styles.modalActions}>
              <Pressable
                style={({ pressed }) => [styles.modalActionBtn, styles.shareAction, pressed && styles.pressed]}
                onPress={() => void shareMilestoneCard()}
                accessibilityLabel="Share milestone card"
              >
                <Share2Icon size={13} color="#FFFFFF" />
                <Text style={styles.modalActionText}>Share</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.modalActionBtn, styles.downloadAction, pressed && styles.pressed]}
                onPress={copyMilestoneCard}
                accessibilityLabel="Download milestone card"
              >
                <Text style={styles.modalActionText}>Download</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  cardCopied ? styles.copyActionDone : styles.copyAction,
                  pressed && styles.pressed,
                ]}
                onPress={copyMilestoneCard}
                accessibilityLabel="Copy milestone card"
              >
                <Text style={cardCopied ? styles.modalActionTextDone : styles.modalActionText}>
                  {cardCopied ? 'Copied!' : 'Copy'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  // web :1550 — rounded-xl border-slate-900 bg-slate-950/40 overflow-hidden
  section: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate900Border,
    backgroundColor: card950Bg,
    overflow: 'hidden',
  },
  // web :1554 — w-full px-2.5 py-1.5 (10/6); h = 6+16+6 = 28 (+2 border)
  collapseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  collapseLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web :1558 — text-xs font-bold uppercase tracking-wider slate-300 (lh 16)
  sectionTitle: {
    color: theme.slate300,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  // web :1560 — text-[11px] mono amber-400 bg-amber-500/10 border-amber-500/20
  // px-1.5 py-0.5 rounded (light pill: #FEF3C7 / #FCD34D / #92400E)
  countBadge: {
    backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.1)',
    borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.2)',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  countText: {
    color: light ? '#92400E' : theme.amber400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web :1573 — px-2.5 pb-2.5 pt-3 space-y-3 border-t border-slate-900
  body: {
    paddingHorizontal: 10,
    paddingBottom: 10,
    paddingTop: 12,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: slate900Border,
  },
  // web :1575 — rounded-xl border-slate-800 bg-slate-950/40 p-2
  roadmapBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate800Border,
    backgroundColor: card950Bg,
    padding: 8,
    gap: 8,
  },
  // web :1576 — text-[10px] font-bold uppercase tracking-widest slate-500 mb-2
  roadmapTitle: {
    color: theme.slate500,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  roadmapRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roadmapEmoji: { fontSize: 14, lineHeight: 20, width: 20, textAlign: 'center' }, // web text-sm w-5
  roadmapEmojiDim: { opacity: 0.4 },
  roadmapMain: { flex: 1, gap: 2 },
  roadmapTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  // web :1588 — text-[11px] font-semibold (lh 16.5)
  roadmapName: { color: theme.foreground, fontSize: 11, lineHeight: 16.5, fontWeight: '600', flexShrink: 1 },
  roadmapNameDim: { color: theme.slate500 },
  // web :1591 — text-[10px] font-mono (lh 15)
  roadmapChips: { color: light ? '#334155' : theme.slate600, fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400'), marginLeft: 8 },
  roadmapChipsHit: { color: theme.emerald400 },
  // web :1595 — h-1 rounded-full bg-slate-800 (light: #E2E8F0/#CBD5E1 track)
  roadmapTrack: {
    height: 4,
    borderRadius: 999,
    backgroundColor: light ? '#E2E8F0' : '#1E293B',
    overflow: 'hidden',
  },
  roadmapFill: { height: 4, borderRadius: 999 },
  // web :1611 — rounded-xl border-dashed border-slate-800 p-4
  emptyBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: slate800Border,
    padding: 16,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: { color: theme.slate400, fontSize: 12, lineHeight: 16 }, // web text-xs
  // web :1614 — text-[11px] text-slate-600 mt-0.5
  emptyText: {
    color: theme.slate600,
    fontSize: 11,
    lineHeight: 16.5,
    textAlign: 'center',
    marginTop: 2,
    fontWeight: light ? '600' : '400',
  },
  // web :1629 — rounded-xl border-slate-800 bg-slate-950/40 px-2.5 py-1.5
  milestoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate800Border,
    backgroundColor: card950Bg,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  milestoneEmoji: { fontSize: 18, lineHeight: 28 }, // web text-lg
  milestoneName: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  milestoneMeta: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), fontWeight: mutedWeight as '400' | '700' },
  // web :1644 — rounded-lg bg-amber-500/10 border-amber-500/30 px-2 py-0.5
  // text-[11px] bold amber-300 (light pill: #FEF3C7 / #FCD34D)
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.1)',
    borderWidth: 1,
    borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.3)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  shareBtnText: { color: theme.amber300, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  pressed: { opacity: 0.85 },
  // ── Milestone-card modal (web :1988-2030) ──
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: theme.slate900,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
  },
  modalClose: {
    position: 'absolute',
    top: -10,
    right: -10,
    padding: 5,
    borderRadius: 8,
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: theme.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  modalTitleHeading: { color: theme.foreground, fontSize: 16, fontWeight: '700' },
  modalHint: { color: theme.slate400, fontSize: 11, marginBottom: 10 },
  modalBody: {
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  modalBadge: { fontSize: 30 },
  modalTitle: { color: theme.foreground, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  modalSubtitle: { color: theme.slate500, fontSize: 11, fontFamily: monoFamily('400'), textAlign: 'center' },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  modalActionBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  shareAction: { backgroundColor: '#059669' }, // web bg-emerald-600
  downloadAction: { backgroundColor: '#7A5F3A' }, // web bg-bronze
  copyAction: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  copyActionDone: {
    backgroundColor: 'rgba(6,78,59,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.4)',
  },
  modalActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  modalActionTextDone: { color: theme.emerald300, fontSize: 12, fontWeight: '700' },
  });
}

export default MilestonesSection;
