// ============================================================================
// RulesModal.tsx — NAAGMONEY OFFICIAL GUIDE & RULES (host)
// Native port of venom-arena-client/src/components/modals/game-rules-modal.tsx.
// ============================================================================
// Hero intro, tap-to-jump TOC, single-open accordion over all 23 registered
// sections, verbatim footer. The web's DOM scroll/flash dance (scrollIntoView +
// .rules-jump-flash keyframes) is replaced by onLayout-measured positions and
// bounded scrollTo retries; every string is byte-identical to the web host.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  type ScrollViewInstance,
} from 'react-native';
import { Text } from '@/components/AppText';
import { LinearGradient } from 'expo-linear-gradient';
import { theme, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { Section00_Accounts } from './rules/Section00_Accounts';
import { Section01_Controls } from './rules/Section01_Controls';
import { Section02_Modes } from './rules/Section02_Modes';
import { Section02_AdFree } from './rules/Section02_AdFree';
import { Section03_Food } from './rules/Section03_Food';
import { Section04_Boost } from './rules/Section04_Boost';
import { Section05_Collision } from './rules/Section05_Collision';
import { Section06_BotAI } from './rules/Section06_BotAI';
import { Section07_Map } from './rules/Section07_Map';
import { Section08_Extraction } from './rules/Section08_Extraction';
import { Section09_HUD } from './rules/Section09_HUD';
import { Section10_Challenges } from './rules/Section10_Challenges';
import { Section11_Death } from './rules/Section11_Death';
import { Section12_Leaderboards } from './rules/Section12_Leaderboards';
import { Section13_Championships } from './rules/Section13_Championships';
import { Section14_HOF } from './rules/Section14_HOF';
import { Section15_Syndicates } from './rules/Section15_Syndicates';
import { Section16_Profile } from './rules/Section16_Profile';
import { Section17_ShopLab } from './rules/Section17_ShopLab';
import { Section18_Social } from './rules/Section18_Social';
import { Section19_CyberPass } from './rules/Section19_CyberPass';
import { Section20_Highlights } from './rules/Section20_Highlights';
import { Section21_FAQ } from './rules/Section21_FAQ';

// Clickable table of contents — every rules section gets a wrapper id below,
// so players can jump straight to a topic (e.g. Ad-Free Pass & Tickets)
// instead of scrolling blind through all 22 sections.
const RULES_TOC: { id: string; label: string }[] = [
  { id: 'rules-sec-0', label: '0 · Accounts & Referrals' },
  { id: 'rules-sec-1', label: '1 · Controls' },
  { id: 'rules-sec-2', label: '2 · Modes & Arena Tiers' },
  { id: 'rules-adfree', label: '🛡️ Ad-Free Pass & Tickets' },
  { id: 'rules-sec-3', label: '3 · Food' },
  { id: 'rules-sec-4', label: '4 · Boost' },
  { id: 'rules-sec-5', label: '5 · Collision' },
  { id: 'rules-sec-6', label: '6 · Bot AI' },
  { id: 'rules-sec-7', label: '7 · Map' },
  { id: 'rules-sec-8', label: '8 · Extraction' },
  { id: 'rules-sec-9', label: '9 · HUD' },
  { id: 'rules-sec-10', label: '10 · Challenges' },
  { id: 'rules-sec-11', label: '11 · Death & Stars' },
  { id: 'rules-sec-12', label: '12 · Leaderboards' },
  { id: 'rules-sec-13', label: '13 · Championships' },
  { id: 'rules-sec-14', label: '14 · Hall of Fame' },
  { id: 'rules-sec-15', label: '15 · Syndicates' },
  { id: 'rules-sec-16', label: '16 · Profile' },
  { id: 'rules-sec-17', label: '17 · Shop & Lab' },
  { id: 'rules-sec-18', label: '18 · Social' },
  { id: 'rules-sec-19', label: '19 · Cyber Pass' },
  { id: 'rules-sec-20', label: '20 · Highlights' },
  { id: 'rules-sec-21', label: '21 · FAQ' },
];

// Collapsible rule sections — rendered as dropdowns (one open at a time) so
// players tap a topic and read exactly that, instead of scrolling for miles.
// NOTE: the web comment above says 22 sections but 23 entries are registered
// (the standalone Ad-Free section shares slot "2"); all 23 are ported.
const RULE_SECTIONS: { id: string; label: string; Component: React.ComponentType }[] = [
  { id: 'rules-sec-0', label: '0 · Accounts & Referrals', Component: Section00_Accounts },
  { id: 'rules-sec-1', label: '1 · Controls', Component: Section01_Controls },
  { id: 'rules-sec-2', label: '2 · Modes & Arena Tiers', Component: Section02_Modes },
  { id: 'rules-adfree', label: '🛡️ Ad-Free Pass & Tickets', Component: Section02_AdFree },
  { id: 'rules-sec-3', label: '3 · Food', Component: Section03_Food },
  { id: 'rules-sec-4', label: '4 · Boost', Component: Section04_Boost },
  { id: 'rules-sec-5', label: '5 · Collision', Component: Section05_Collision },
  { id: 'rules-sec-6', label: '6 · Bot AI', Component: Section06_BotAI },
  { id: 'rules-sec-7', label: '7 · Map', Component: Section07_Map },
  { id: 'rules-sec-8', label: '8 · Extraction', Component: Section08_Extraction },
  { id: 'rules-sec-9', label: '9 · HUD', Component: Section09_HUD },
  { id: 'rules-sec-10', label: '10 · Challenges', Component: Section10_Challenges },
  { id: 'rules-sec-11', label: '11 · Death & Stars', Component: Section11_Death },
  { id: 'rules-sec-12', label: '12 · Leaderboards', Component: Section12_Leaderboards },
  { id: 'rules-sec-13', label: '13 · Championships', Component: Section13_Championships },
  { id: 'rules-sec-14', label: '14 · Hall of Fame', Component: Section14_HOF },
  { id: 'rules-sec-15', label: '15 · Syndicates', Component: Section15_Syndicates },
  { id: 'rules-sec-16', label: '16 · Profile', Component: Section16_Profile },
  { id: 'rules-sec-17', label: '17 · Shop & Lab', Component: Section17_ShopLab },
  { id: 'rules-sec-18', label: '18 · Social', Component: Section18_Social },
  { id: 'rules-sec-19', label: '19 · Cyber Pass', Component: Section19_CyberPass },
  { id: 'rules-sec-20', label: '20 · Highlights', Component: Section20_Highlights },
  { id: 'rules-sec-21', label: '21 · FAQ', Component: Section21_FAQ },
];

function RulesSection({ id, label, open, onToggle, onMeasure, children }: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  onMeasure: (id: string, y: number) => void;
  children: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View
      style={styles.sectionWrap}
      onLayout={(e) => onMeasure(id, e.nativeEvent.layout.y)}
    >
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.sectionHeader, pressed && styles.sectionHeaderPressed]}
      >
        <Text style={styles.sectionLabel}>{label}</Text>
        <View style={[styles.chev, open && styles.chevOpen]}>
          <View style={styles.chevGlyph} />
        </View>
      </Pressable>
      {open ? <View style={styles.sectionBody}>{children}</View> : null}
    </View>
  );
}

function RulesContents({ onJump }: { onJump: (id: string) => void }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.tocCard}>
      <View style={styles.tocHead}>
        <View style={styles.listGlyph}>
          <View style={styles.listBar} />
          <View style={styles.listBar} />
          <View style={styles.listBar} />
        </View>
        <Text style={styles.tocLabel}>Contents — tap to jump</Text>
      </View>
      <View style={styles.chipWrap}>
        {RULES_TOC.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => onJump(t.id)}
            hitSlop={4}
            style={({ pressed }) => [
              styles.chip,
              t.id === 'rules-adfree' ? styles.chipAccent : styles.chipPlain,
              pressed && styles.chipPressed,
            ]}
          >
            <Text style={[styles.chipText, t.id === 'rules-adfree' ? styles.chipTextAccent : null]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// Decorative glyphs drawn with plain Views (no icon library in this project).
function BookGlyph() {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.bookBox}>
      <View style={styles.bookPage} />
      <View style={styles.bookPage} />
    </View>
  );
}

export function RulesModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles(makeStyles);
  // Single-open accordion: expanding one section collapses the previous one.
  const [openSection, setOpenSection] = useState<string | null>(null);
  // RU5: the hero gradient is a light-conditional (web html.light remaps the
  // slate→emerald dark gradient to a white→cream→amber radiant card).
  const light = getThemeMode() === 'light';

  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const positions = useRef<Record<string, number>>({});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((t) => clearTimeout(t));
    };
  }, []);

  // Fresh open starts at the top (the web dialog remounts its scroll area).
  useEffect(() => {
    if (visible) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [visible]);

  const measure = useCallback((id: string, y: number) => {
    positions.current[id] = y;
  }, []);

  const scrollToSection = useCallback((id: string) => {
    const y = positions.current[id];
    if (y === undefined) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: false });
  }, []);

  // TOC jump: open the target section (collapsing the previous one), then
  // scroll to it once it has rendered. Bounded retries for mount timing —
  // the accordion content mounts and reflows below/above the target.
  const jumpTo = useCallback(
    (id: string) => {
      setOpenSection(id);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollToSection(id));
      });
      const t1 = setTimeout(() => scrollToSection(id), 260);
      const t2 = setTimeout(() => scrollToSection(id), 520);
      timers.current.push(t1, t2);
    },
    [scrollToSection],
  );

  const toggleSection = useCallback((id: string) => {
    setOpenSection((prev) => (prev === id ? null : id));
  }, []);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close rules" />
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <BookGlyph />
              <Text style={styles.title}>NAAGMONEY — OFFICIAL GUIDE & RULES</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close rules" style={styles.closeBtn}>
              <View style={[styles.closeBar, styles.closeBarA]} />
              <View style={[styles.closeBar, styles.closeBarB]} />
            </Pressable>
          </View>

          {/* Scrollable body — hero, contents, 23 accordion sections, footer */}
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {/* HERO — the intro question, content directly below */}
            <LinearGradient
              colors={
                light
                  ? ['#FFFFFF', '#FFFDF5', '#FEF3C7'] // html.light from-slate-900 remap (globals.css:299-308)
                  : ['#0F172A', 'rgba(2,44,34,0.5)'] // from-slate-900 to-emerald-950/50
              }
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={[styles.hero, light ? styles.heroLight : null]}
            >
              <Text style={styles.heroTitle}>What is NaagMoney?</Text>
              <Text style={styles.heroP}>
                NaagMoney is a global, year-long championship built around multiplayer snake battles played for virtual chips.
              </Text>
              <Text style={styles.heroP}>
                Buy into an arena, harvest chips from rival snakes, and extract alive to bank your haul — only banked
                chips count. When the season ends on December 31, the player with the highest banked balance is crowned
                World NaagMoney Champion, taking chip prizes, exclusive cosmetics and a permanent place in the Hall of Fame.
              </Text>
              <Text style={styles.heroP}>
                All year long, climb the live global, country and region leaderboards, claim daily rewards, level up the
                Season Pass, and lead Syndicates into clan wars. Add friends, follow top players, track your rivals, and
                showcase your best runs on Highlights.
              </Text>
            </LinearGradient>

            <RulesContents onJump={jumpTo} />

            {RULE_SECTIONS.map(({ id, label, Component }) => (
              <RulesSection
                key={id}
                id={id}
                label={label}
                open={openSection === id}
                onToggle={() => toggleSection(id)}
                onMeasure={measure}
              >
                <Component />
              </RulesSection>
            ))}

            {/* FOOTER */}
            <View style={styles.footerNote}>
              <Text style={styles.footerNoteText}>
                Play responsibly · Chips have no real-world value · Stores-safe edition
              </Text>
            </View>
          </ScrollView>

          {/* Footer bar — RU1: emerald-600 CTA (web :266-272), not GoldButton */}
          <View style={styles.footerBar}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [styles.footerBtn, pressed && styles.footerBtnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Understood and ready to play"
            >
              <Text style={styles.footerBtnText}>Understood & Ready to Play</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// Theme-reactive stylesheet — rebuilt only when the theme flips (useStyles),
// so the token-backed values below follow light mode on native too.
const makeStyles = () =>
  StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)', // shadcn DialogOverlay bg-black/80
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },
  card: {
    width: '100%',
    maxHeight: '88%',
    backgroundColor: theme.cardAlt, // DialogContent bg-slate-950 (RU4)
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800 (RU4)
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 20, // p-5
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: theme.border, // border-slate-800/80 → token (RU4)
    backgroundColor: theme.slate900, // bg-slate-900/50 → token (RU4)
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  // w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20
  bookBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
    backgroundColor: 'rgba(16,185,129,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  bookPage: {
    width: 8,
    height: 16,
    borderWidth: 1.5,
    borderColor: theme.emerald400, // BookOpen icon text-emerald-400
    borderRadius: 2,
  },
  title: { flexShrink: 1, color: theme.foreground, fontSize: 16, fontWeight: '900', letterSpacing: -0.4 }, // tracking-tight
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.secondary, // bg-slate-800 close button
  },
  closeBar: {
    position: 'absolute',
    width: 13,
    height: 1.6,
    borderRadius: 1,
    backgroundColor: theme.mutedForeground,
  },
  closeBarA: { transform: [{ rotate: '45deg' }] },
  closeBarB: { transform: [{ rotate: '-45deg' }] },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 24, paddingVertical: 20, gap: 16 }, // px-6 py-5 gap-4
  hero: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)', // border-emerald-500/20
    padding: 16,
    gap: 8,
  },
  // RU5: html.light hero remap — border #f5a33e over the white→cream gradient.
  heroLight: { borderColor: '#F5A33E' },
  heroTitle: { color: theme.foreground, fontSize: 16, fontWeight: '900' },
  heroP: { color: theme.slate300, fontSize: 12, lineHeight: 20 }, // text-xs text-slate-300 leading-relaxed
  tocCard: {
    backgroundColor: 'rgba(15,23,42,0.6)', // bg-slate-900/60
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    gap: 10,
  },
  tocHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  listGlyph: { gap: 2 },
  listBar: { width: 10, height: 2, borderRadius: 1, backgroundColor: theme.emerald400 }, // List icon text-emerald-400
  tocLabel: {
    color: theme.mutedForeground,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1, // tracking-widest = 0.1em × 10px
    textTransform: 'uppercase',
    fontFamily: monoFamily('700'), // web font-mono
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipPlain: {
    backgroundColor: theme.cardAlt, // bg-slate-950/60 → token (RU4)
    borderColor: theme.slate700, // border-slate-700/70 → token (RU4)
  },
  chipAccent: {
    backgroundColor: 'rgba(16,185,129,0.1)', // bg-emerald-500/10
    borderColor: 'rgba(16,185,129,0.4)', // border-emerald-500/40
  },
  chipPressed: { opacity: 0.75 },
  chipText: { fontSize: 10, fontWeight: '700', color: theme.slate300 }, // text-slate-300
  chipTextAccent: { color: theme.emerald300 }, // text-emerald-300
  sectionWrap: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/70 → token (RU4)
    backgroundColor: 'rgba(15,23,42,0.4)', // bg-slate-900/40
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sectionHeaderPressed: { backgroundColor: 'rgba(30,41,59,0.4)' }, // hover:bg-slate-800/40
  sectionLabel: { flexShrink: 1, color: theme.foreground, fontSize: 12, fontWeight: '900' },
  chev: { padding: 2 },
  chevOpen: { transform: [{ rotate: '180deg' }] },
  chevGlyph: {
    width: 9,
    height: 9,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: theme.emerald400, // ChevronDown text-emerald-400
    transform: [{ rotate: '45deg' }],
    marginTop: -3,
  },
  sectionBody: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: theme.border, // border-slate-800/50 → token (RU4)
    gap: 8,
  },
  footerNote: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.border, // border-slate-800/60 → token (RU4)
    alignItems: 'center',
  },
  footerNoteText: {
    color: theme.info, // text-slate-500
    fontSize: 10,
    letterSpacing: 1, // tracking-widest × 10px
    textTransform: 'uppercase',
    textAlign: 'center',
    lineHeight: 15,
    fontFamily: monoFamily('400'), // web font-mono
  },
  footerBar: {
    padding: 16, // p-4
    borderTopWidth: 1,
    borderTopColor: theme.border, // border-slate-800/80 → token (RU4)
    backgroundColor: theme.slate900, // bg-slate-900/50 → token (RU4)
    alignItems: 'flex-end',
  },
  // RU1 — web :266-272: px-5 py-2 bg-emerald-600 text-white font-bold text-xs
  // rounded-xl (shadow-emerald-600/30 dropped — RN shadows don't tint).
  footerBtn: {
    backgroundColor: '#059669',
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  footerBtnPressed: { opacity: 0.9 },
  footerBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
