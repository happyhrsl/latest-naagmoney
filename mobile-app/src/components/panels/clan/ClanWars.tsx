// ============================================================================
// clan/ClanWars.tsx — native port of web clan/clan-wars.tsx.
// Wars UI: red explainer + 3-step lifecycle strip + plain-words collapsible
// (worked example + FAQ), active-war score card, or the Leader-only declare
// panel (target search + wager). Numbers identical: first to 50 kills wins,
// min wager 1,000c, pot = wager × 2, War Shield blocks 7 days.
// ============================================================================

import React, { useState } from 'react';
import { Pressable, TextInput, View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { theme, Panel, MicroLabel, GhostButton, Loading, EmptyState, useStyles } from '@/components/ui';
import { storage } from '@/lib/storage';
import { timeAgo, WAR_KILL_TARGET, WAR_MIN_WAGER, type ClanInfo, type WarInfo } from './_types';
import { monoFamily } from '@/lib/fonts';
import { LockIcon, SwordsIcon } from '@/lib/icons';

interface ClanWarsProps {
  playerClanTag: string;
  isLeader: boolean;
  clans: ClanInfo[];
  activeWar: WarInfo | null;
  warLoading: boolean;
  warSearch: string;
  warWager: string;
  actionBusy: string;
  onWarSearchChange: (v: string) => void;
  onWarWagerChange: (v: string) => void;
  onDeclareWar: (targetTag: string) => void;
}

const FAQ: Array<{ q: string; a: string }> = [
  { q: 'Do I need to join a special war match?', a: 'No. Play any match as usual — while the war is on, your real-player kills count automatically.' },
  { q: 'Can the other clan say no?', a: 'No. The war starts the moment our Leader declares. The only protection is a War Shield (Clan Shop — blocks declarations for 7 days).' },
  { q: 'Who can declare a war?', a: 'Only the clan Leader. Co-Leaders and members cannot.' },
  { q: 'What if nobody reaches 50?', a: 'The war just stays open until someone does — there is no timer. If a clan disbands mid-war, both wagers are refunded in full.' },
  { q: 'Where do the winnings go?', a: "Into the winning clan's Treasury — never personal wallets. Leaders can then pay members from it." },
  { q: 'Do bot kills count?', a: 'No — only eliminations of real players score points.' },
];

const EXAMPLE_STEPS: string[] = [
  "VTX's Leader declares war on VTZ with a 1,000c wager → 1,000c leaves each treasury → locked pot = 2,000c.",
  'VTZ cannot refuse — the war is live immediately. (A War Shield would have blocked the declaration.)',
  'Both clans play normal matches — nothing to join. Every real-player kill scores +1 for that killer\u2019s clan. Bot kills score nothing.',
  'VTX reaches 50 first (say 50–37) → the war ends automatically.',
  "VTX's Treasury receives the full 2,000c pot. Personal wallets are never touched by wars.",
];

function ScoreBar({ label, score, colors }: { label: string; score: number; colors: [string, string] }) {
  const styles = useStyles(makeStyles);
  const pct = Math.min(100, (score / WAR_KILL_TARGET) * 100);
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.scoreHead}>
        <Text style={styles.scoreLabel}>{label}</Text>
        <Text style={[styles.scoreNum, { color: theme.amber400 }]}>{score} / {WAR_KILL_TARGET}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]}>
          {/* Web fill: bg-gradient-to-r — declarer rose-600→rose-400, target
              amber-500→amber-400 (LinearGradient underlay). */}
          <LinearGradient
            style={StyleSheet.absoluteFill}
            colors={colors}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
          />
        </View>
      </View>
    </View>
  );
}

export function ClanWars({
  playerClanTag, isLeader, clans, activeWar, warLoading,
  warSearch, warWager, actionBusy,
  onWarSearchChange, onWarWagerChange, onDeclareWar,
}: ClanWarsProps) {
  const styles = useStyles(makeStyles);
  // Web persists the collapsed choice in localStorage ('va-war-explainer') so
  // regulars who hid it don't see it re-open on every visit — native mirrors
  // that via the storage shim (AsyncStorage-backed, survives remounts).
  const [explainerOpen, setExplainerOpen] = useState(() => storage.getItem('va-war-explainer') !== 'closed');
  const toggleExplainer = () => setExplainerOpen((v) => {
    const next = !v;
    storage.setItem('va-war-explainer', next ? 'open' : 'closed');
    return next;
  });

  const q = warSearch.trim();
  const targets = clans.filter(
    (c) => c.tag !== playerClanTag && (c.name.toLowerCase().includes(q.toLowerCase()) || c.tag.includes(q)),
  );
  const selectedClan = clans.find((c) => c.tag === q);
  const wagerNum = Math.floor(Number(warWager) || 0);
  const canDeclare = !selectedClan || wagerNum < WAR_MIN_WAGER || actionBusy === 'war';

  return (
    <View style={{ gap: 12 }}>
      {/* Red explainer */}
      <View style={styles.redPanel}>
        <Text style={styles.redTitle}>☠️ Clan Wars</Text>
        <Text style={styles.redBody}>
          Wager treasury chips against rival clans. First to 50 real-player kills wins the pot (bot kills
          don&apos;t count). Declaring is <Text style={{ color: theme.rose300, fontWeight: '700' }}>instant</Text> —
          the target clan does not get to accept or refuse.{' '}
          {isLeader ? 'You can declare war on other clans.' : 'Only the Leader can declare wars.'}
        </Text>
      </View>

      {/* Lifecycle strip */}
      <View style={{ gap: 8 }}>
        {[
          { title: '1 · Declare & Escrow', body: 'Leader picks a rival and a wager (min 1,000c). Both treasuries pay in immediately — winner takes the whole pot.' },
          { title: '2 · Fight in Normal Matches', body: 'No special lobby. Every real-player kill by any member of either clan scores 1 point (bots don\u2019t count).' },
          { title: '3 · First to 50 Wins', body: 'The war ends automatically and the winning clan\u2019s treasury receives the entire pot (wager × 2). Buy a War Shield to block declarations for 7 days.' },
        ].map((s) => (
          <View key={s.title} style={styles.stepCard}>
            <Text style={styles.stepCardTitle}>{s.title}</Text>
            <Text style={styles.stepCardBody}>{s.body}</Text>
          </View>
        ))}
      </View>

      {/* Plain-words explainer — open by default, collapsible */}
      <View style={styles.explainerWrap}>
        <Pressable style={styles.explainerHead} onPress={toggleExplainer}>
          <Text style={styles.explainerTitle}>ℹ️ Wars in plain words — with an example</Text>
          <Text style={styles.explainerChevron}>{explainerOpen ? '▲' : '▼'}</Text>
        </Pressable>
        {explainerOpen ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.explainerIntro}>
              A clan war is a <Text style={{ color: theme.rose300, fontWeight: '700' }}>kill race with a money pot</Text>.
              Two clans put chips into a pot, members keep playing normal matches, and the first clan to{' '}
              <Text style={{ color: theme.rose300, fontWeight: '700' }}>50 real-player kills</Text> takes everything.
            </Text>
            <View style={styles.exampleBox}>
              <MicroLabel>EXAMPLE — VTX VS VTZ, 1,000C WAGER</MicroLabel>
              {EXAMPLE_STEPS.map((step, i) => (
                <View key={i} style={styles.exampleRow}>
                  <Text style={styles.exampleNum}>{i + 1}</Text>
                  <Text style={styles.exampleText}>{step}</Text>
                </View>
              ))}
            </View>
            <View style={{ gap: 6 }}>
              {FAQ.map((f) => (
                <View key={f.q} style={styles.faqCard}>
                  <Text style={styles.faqQ}>{f.q}</Text>
                  <Text style={styles.faqA}>{f.a}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {warLoading ? (
        <Loading label="LOADING WAR…" />
      ) : activeWar ? (
        // ─── Active war ──────────────────────────────────────────────────────
        <View style={styles.warPanel}>
          <View style={styles.warHead}>
            <Text style={styles.warTitle}>☠️ ACTIVE WAR</Text>
            <Text style={styles.warStarted}>Started {timeAgo(new Date(activeWar.startedAt))}</Text>
          </View>
          <View style={styles.vsRow}>
            <View style={styles.vsSide}>
              <Text style={[styles.vsName, { color: activeWar.declarerTag === playerClanTag ? theme.success : theme.danger }]}>
                {activeWar.declarerName}
              </Text>
              <Text style={styles.vsTag}>[{activeWar.declarerTag}]</Text>
            </View>
            <Text style={styles.vs}>VS</Text>
            <View style={styles.vsSide}>
              <Text style={[styles.vsName, { color: activeWar.targetTag === playerClanTag ? theme.success : theme.danger }]}>
                {activeWar.targetName}
              </Text>
              <Text style={styles.vsTag}>[{activeWar.targetTag}]</Text>
            </View>
          </View>
          <View style={{ gap: 10 }}>
            {/* Web score fills: declarer = gradient rose-600→rose-400
                (#E11D48→#FB7185); target = amber-500→amber-400
                (#F59E0B→#FBBF24) — LinearGradient underlay. */}
            <ScoreBar label={activeWar.declarerName} score={activeWar.declarerScore} colors={['#E11D48', theme.rose400]} />
            <ScoreBar label={activeWar.targetName} score={activeWar.targetScore} colors={['#F59E0B', theme.amber400]} />
          </View>
          <View style={styles.potPanel}>
            <MicroLabel style={{ color: 'rgba(252,211,77,0.75)' }}>TOTAL POT</MicroLabel>
            <Text style={styles.potValue}>{activeWar.totalPot.toLocaleString()}c</Text>
            <Text style={styles.potNote}>Each clan wagered {activeWar.wager.toLocaleString()}c - Winner takes all</Text>
          </View>
          <View style={styles.howCard}>
            <Text style={styles.howText}>
              <Text style={{ color: theme.foreground, fontWeight: '700' }}>How it works: </Text>
              Play matches normally. Every <Text style={{ color: theme.warning, fontWeight: '700' }}>real-player kill</Text> by
              any clan member counts toward your side score (bot eliminations don&apos;t count). First clan to reach{' '}
              <Text style={{ color: theme.warning, fontWeight: '700' }}>50 kills</Text> wins the entire pot. The war ends
              automatically.
            </Text>
          </View>
        </View>
      ) : (
        // ─── No active war ───────────────────────────────────────────────────
        <View style={{ gap: 12 }}>
          <Panel>
            <EmptyState title="No Active War" hint="Your clan is not currently at war. Declare one below!" />
          </Panel>
          {isLeader ? (
            <View style={styles.declarePanel}>
              {/* C5 — web clan-wars.tsx:170 header is a Swords icon (rose-400)
                  + plain "Declare War" text — no ⚔️ emoji. */}
              <View style={styles.declareTitleRow}>
                <SwordsIcon size={13} color={theme.rose400} />
                <Text style={styles.declareTitle}>Declare War</Text>
              </View>
              <MicroLabel>TARGET CLAN</MicroLabel>
              <TextInput
                style={styles.input}
                value={warSearch}
                onChangeText={onWarSearchChange}
                placeholder="Search by name or tag..."
                placeholderTextColor={theme.slate600}
                autoCapitalize="none"
              />
              {warSearch ? (
                <View style={styles.targetList}>
                  {targets.length === 0 ? (
                    <Text style={styles.noTargets}>No clans found.</Text>
                  ) : (
                    targets.map((c) => (
                      <Pressable
                        key={c.tag}
                        style={({ pressed }) => [styles.targetRow, warSearch === c.tag && styles.targetRowActive, pressed && styles.pressed]}
                        onPress={() => onWarSearchChange(c.tag)}
                      >
                        <Text style={styles.targetEmoji}>{c.emblem || '🐍'}</Text>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.targetName} numberOfLines={1}>{c.name}</Text>
                          <Text style={styles.targetMeta}>[{c.tag}] · Lvl {c.level} · {c.memberCount} members</Text>
                        </View>
                        <Text style={styles.targetChips}>{c.bankedChips.toLocaleString()}c</Text>
                      </Pressable>
                    ))
                  )}
                </View>
              ) : null}
              {selectedClan ? (
                <View style={styles.selectedCard}>
                  <Text style={styles.selectedEmoji}>{selectedClan.emblem || '🐍'}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selectedName} numberOfLines={1}>
                      {selectedClan.name} [{q}]
                    </Text>
                    <Text style={styles.selectedMeta}>
                      Treasury: {selectedClan.bankedChips.toLocaleString()}c · {selectedClan.memberCount} members
                    </Text>
                  </View>
                  <Pressable style={styles.clearBtn} onPress={() => onWarSearchChange('')}>
                    <Text style={styles.clearBtnText}>✕</Text>
                  </Pressable>
                </View>
              ) : null}
              <MicroLabel>WAGER (MIN 1,000C PER CLAN)</MicroLabel>
              <TextInput
                style={styles.input}
                value={warWager}
                onChangeText={onWarWagerChange}
                placeholder="Enter wager amount..."
                placeholderTextColor={theme.slate600}
                keyboardType="number-pad"
              />
              <Text style={styles.wagerNote}>Both clans must have this amount in treasury. Total pot = wager x 2.</Text>
              <GhostButton
                // C5 — web clan-wars.tsx:214 label is plain "Declare War" (bg stays rose-600).
                label={actionBusy === 'war' ? 'DECLARING…' : 'Declare War'}
                style={styles.declareBtn}
                disabled={canDeclare}
                onPress={() => onDeclareWar(q)}
              />
            </View>
          ) : (
            // C7 — web :218-221: Lock icon + the single "Only the Leader can
            // declare clan wars." line (the "🔒 Leader only" title is dropped).
            <Panel style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
              <LockIcon size={22} color={theme.slate500} />
              <Text style={styles.leaderOnlyText}>
                {'Only the '}
                <Text style={styles.leaderOnlyStrong}>Leader</Text>
                {' can declare clan wars.'}
              </Text>
            </Panel>
          )}
        </View>
      )}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  redPanel: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.2)', // web border-rose-500/20
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 6,
  },
  redTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  redBody: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16 }, // web text-[11px] text-slate-400
  // C7 — web :220 text-slate-500 with the amber-300 <strong>Leader</strong>.
  leaderOnlyText: { color: theme.slate500, fontSize: 11, textAlign: 'center' },
  leaderOnlyStrong: { color: theme.amber300, fontWeight: '700' },
  stepCard: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.2)', // web border-rose-500/20
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderRadius: 12, // web rounded-xl
    padding: 10, // web p-2.5
    gap: 3,
  },
  stepCardTitle: { color: theme.rose300, fontSize: 10, fontWeight: '700' }, // web text-[10px] font-bold text-rose-300
  stepCardBody: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14 }, // web text-[10px] text-slate-400
  explainerWrap: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.2)', // web border-rose-500/20
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderRadius: theme.radius, // web rounded-2xl
    overflow: 'hidden',
  },
  explainerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
  },
  explainerTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700', flex: 1 }, // web text-sm font-bold
  explainerChevron: { color: theme.mutedForeground, fontSize: 12 },
  explainerIntro: { color: theme.slate300, fontSize: 11, lineHeight: 16, paddingHorizontal: 12 }, // web text-slate-300
  exampleBox: {
    marginHorizontal: 12,
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/80
    borderRadius: 12, // web rounded-xl
    padding: 10,
    gap: 7,
  },
  exampleRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  exampleNum: {
    width: 16, // web w-4 h-4
    height: 16,
    borderRadius: 999, // web rounded-full
    backgroundColor: 'rgba(244,63,94,0.15)', // web bg-rose-500/15
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)', // web border-rose-500/30
    color: theme.rose300, // web text-rose-300
    fontSize: 9, // web text-[9px]
    fontWeight: '700',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  exampleText: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14, flex: 1 }, // web text-[10px] text-slate-400
  faqCard: {
    marginHorizontal: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderRadius: 12, // web rounded-xl
    padding: 10, // web p-2.5
    gap: 2,
  },
  faqQ: { color: theme.foreground, fontSize: 11, fontWeight: '700' }, // web text-[11px] font-bold
  faqA: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14 }, // web text-[10px] text-slate-400
  warPanel: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.4)', // web border-rose-500/40
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 12,
  },
  warHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  warTitle: { color: theme.rose300, fontSize: 14, fontWeight: '700' }, // web text-rose-300 font-bold text-sm
  warStarted: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  vsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  vsSide: { flex: 1, alignItems: 'center', minWidth: 0 },
  vsName: { fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  vsTag: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  vs: { color: theme.rose400, fontWeight: '900', fontSize: 18 }, // web text-rose-400 font-black text-lg
  scoreHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scoreLabel: { color: theme.foreground, fontSize: 10, fontWeight: '700' }, // web text-[10px] font-bold
  scoreNum: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web font-mono text-amber-400
  track: {
    height: 12, // web h-3 (mobile)
    borderRadius: 999, // web rounded-full
    backgroundColor: theme.slate900, // web bg-slate-900
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 999, overflow: 'hidden' },
  potPanel: {
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)', // web border-amber-500/30
    backgroundColor: 'rgba(245,158,11,0.1)', // web bg-amber-500/10
    borderRadius: 12, // web rounded-xl
    padding: 10,
    alignItems: 'center',
    gap: 3,
  },
  potValue: { color: theme.amber300, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'], fontFamily: monoFamily('900') }, // web text-amber-300 font-black
  potNote: { color: theme.mutedForeground, fontSize: 11 },
  howCard: {
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderRadius: 12, // web rounded-xl
    padding: 10,
  },
  howText: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16 },
  declarePanel: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.2)', // web border-rose-500/20
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  declareTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // web flex items-center gap-2
  declareTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  declareBtn: {
    backgroundColor: '#E11D48', // web bg-rose-600
    borderColor: 'transparent',
    paddingVertical: 10,
    minHeight: 44,
    borderRadius: 8,
  },
  input: {
    backgroundColor: theme.cardAlt, // web bg-slate-950
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 8, // web rounded-lg
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
    color: theme.foreground,
    fontSize: 12, // web text-xs
    fontFamily: monoFamily('400'), // web font-mono
  },
  targetList: {
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/90
    borderRadius: 8, // web rounded-lg
    maxHeight: 220,
  },
  noTargets: { color: theme.slate500, fontSize: 12, textAlign: 'center', padding: 12 },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: theme.slate900, // web border-slate-900
  },
  targetRowActive: { backgroundColor: 'rgba(244,63,94,0.1)' }, // web hover:bg-rose-500/10
  targetEmoji: { fontSize: 16 },
  targetName: { color: theme.foreground, fontSize: 12, fontWeight: '700' },
  targetMeta: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') },
  targetChips: { color: theme.emerald400, fontSize: 11, fontWeight: '700', fontFamily: monoFamily('700') }, // web text-emerald-400 font-mono
  selectedCard: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)', // web border-rose-500/30
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: 8, // web rounded-lg
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectedEmoji: { fontSize: 16 },
  selectedName: { color: theme.foreground, fontSize: 12, fontWeight: '700' },
  selectedMeta: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') },
  clearBtn: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.cardAlt },
  clearBtnText: { color: theme.mutedForeground, fontSize: 13 },
  wagerNote: { color: theme.slate500, fontSize: 10 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  });
}

export default ClanWars;
