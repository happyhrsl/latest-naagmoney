// ============================================================================
// _helpers.tsx — shared primitives for the Rules modal sections.
// Native port of venom-arena-client/src/components/modals/rules/_helpers.tsx.
// ============================================================================
// Web tailwind accent classes are kept VERBATIM as `accent`/`tone` strings and
// mapped onto the native dark-gold theme here, so every section file mirrors
// its web source 1:1 (same strings, same order). Native-only primitives
// (Bullets / NumList / ToneCard / RuleTable / MiniTile) replace the web's
// tailwind <ul>/<ol>/<table>/grid markup while keeping every row and string.
//
// Theme reactivity: every primitive rebuilds its stylesheet via useStyles
// (module-scope StyleSheet.create would bake dark token values forever), and
// the accent/tone maps are functions so theme.* reads happen at render time.

import React from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';

// ── Accent mapping (web tailwind class → TRUE web palette value) ───────────────
// The theme is retokened to the website's real slate palette, so the web's
// emerald/amber/rose/yellow accent hexes are reproduced exactly (dark values).
// Built per call (not module scope) so theme.* tokens stay live for light mode.
function getAccentMap(): Record<string, string> {
  return {
    'text-emerald-400': theme.emerald400, // #34D399
    'text-emerald-300': theme.emerald300, // #6EE7B7
    'text-amber-400': theme.amber400, // #FBBF24
    'text-amber-300': theme.amber300, // #FCD34D
    // Web :95 — the S13 match-cap note is text-amber-400/80 (RU3).
    'text-amber-400/80': 'rgba(251,191,36,0.8)',
    'text-yellow-400': theme.yellow400, // #FACC15
    'text-yellow-300': theme.yellow300, // #FDE047
    'text-rose-400': theme.rose400, // #F87171
    'text-rose-300': theme.rose300, // #FDA4AF
    'text-red-400': theme.red400, // #F87171
    'text-pink-400': theme.pink400, // #F472B6
    'text-pink-300': '#F9A8D9',
    'text-orange-400': theme.orange400, // #FB923C
    'text-orange-300': theme.orange300, // #FDBA74
    'text-teal-300': '#5EEAD4',
    'text-info': theme.info,
    'text-bronze': theme.bronze,
    'text-gold': theme.gold,
    'text-reward': theme.goldBright, // web --reward = #E8C547 — exactly goldBright
    'text-slate-300': theme.slate300,
  };
}

export function accentColor(accent: string): string {
  return getAccentMap()[accent] ?? theme.foreground;
}

// ── Short-form chip formatter for tier tables (1:1 port of web fmtShort) ─────
// Manual thousands grouping keeps output identical to the web's
// `n.toLocaleString()` (en-US) without depending on device locale.

function group(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function shortNum(n: number): string {
  return String(Math.round(n * 10) / 10);
}

export function fmtShort(n: number): string {
  if (n === 0) return 'FREE';
  const full = `${group(n)}c`;
  if (n >= 1_000_000_000) return `${full} (${shortNum(n / 1_000_000_000)}Bc)`;
  if (n >= 1_000_000) return `${full} (${shortNum(n / 1_000_000)}Mc)`;
  if (n >= 1_000) return `${full} (${shortNum(n / 1_000)}Kc)`;
  return full;
}

// ── Inline <strong> — tone = the web tailwind class, mapped like accents ─────
export function S({ children, tone }: { children: React.ReactNode; tone?: string }) {
  const styles = useStyles(makeStyles);
  return <Text style={tone ? [styles.strong, { color: accentColor(tone) }] : styles.strong}>{children}</Text>;
}

// ── Paragraphs ────────────────────────────────────────────────────────────────
// P      = InfoCard body paragraph (web inherits text-slate-400 text-[11px])
// Lead   = section-level paragraph (web inherits text-slate-300 text-xs)
// note   = small print (web text-[10px] text-slate-500)
export function P({ children, note, tone }: { children: React.ReactNode; note?: boolean; tone?: string }) {
  const styles = useStyles(makeStyles);
  const base = note ? styles.pNote : styles.p;
  return <Text style={tone ? [base, { color: accentColor(tone) }] : base}>{children}</Text>;
}

export function Lead({ children, tone }: { children: React.ReactNode; tone?: string }) {
  const styles = useStyles(makeStyles);
  return <Text style={tone ? [styles.lead, { color: accentColor(tone) }] : styles.lead}>{children}</Text>;
}

// ── Lists (web <ul list-disc> / <ol list-decimal>) ────────────────────────────
export function Bullets({ items, gap = 4, tone, indent }: { items: React.ReactNode[]; gap?: number; tone?: string; indent?: boolean }) {
  const styles = useStyles(makeStyles);
  const color = tone ? accentColor(tone) : undefined;
  return (
    <View style={[styles.list, { gap }, indent ? styles.listIndent : null]}>
      {items.map((item, i) => (
        <View key={i} style={styles.liRow}>
          <Text style={[styles.liMark, color ? { color } : undefined]}>{'•'}</Text>
          <Text style={[styles.liText, color ? { color } : undefined]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

export function NumList({ items, gap = 4, tone }: { items: React.ReactNode[]; gap?: number; tone?: string }) {
  const styles = useStyles(makeStyles);
  const color = tone ? accentColor(tone) : undefined;
  return (
    <View style={[styles.list, { gap }]}>
      {items.map((item, i) => (
        <View key={i} style={styles.liRow}>
          <Text style={[styles.liMark, color ? { color } : undefined]}>{`${i + 1}.`}</Text>
          <Text style={[styles.liText, color ? { color } : undefined]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

// ── Section shell (web Section — rounded panel + accent heading) ──────────────
export function Section({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: accentColor(accent) }]}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

// ── InfoCard (web InfoCard — dark inset card with accent title) ───────────────
export function InfoCard({ title, accent, children }: { title: React.ReactNode; accent: string; children: React.ReactNode }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.infoCard}>
      <Text style={[styles.infoTitle, { color: accentColor(accent) }]}>{title}</Text>
      <View style={styles.infoBody}>{children}</View>
    </View>
  );
}

// ── FaqItem (web FaqItem — Q&A card) ──────────────────────────────────────────
export function FaqItem({ q, a }: { q: string; a: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.faqCard}>
      <Text style={styles.faqQ}>
        <Text style={styles.faqMark}>{'Q.'}</Text>
        {q}
      </Text>
      <Text style={styles.faqA}>{a}</Text>
    </View>
  );
}

// ── ToneCard / MiniTile tints (web tinted grid cards) ─────────────────────────
// Values mirror the web tailwind surfaces 1:1 (RU2):
//   emerald     = bg-emerald-950/20 border-emerald-500/30 (Section10 Daily)
//   emeraldDeep = bg-emerald-950/30 border-emerald-500/20 (Section10 Novice)
export type Tone = 'gold' | 'bronze' | 'amber' | 'red' | 'info' | 'slate' | 'emerald' | 'emeraldDeep';

// Built per call so the header tokens stay live for light mode.
function getTones(): Record<Tone, { bg: string; border: string; header: string }> {
  return {
    gold: { bg: 'rgba(212,175,55,0.08)', border: 'rgba(212,175,55,0.30)', header: theme.goldBright },
    bronze: { bg: 'rgba(122,95,58,0.15)', border: 'rgba(122,95,58,0.35)', header: theme.bronze },
    amber: { bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.30)', header: theme.warning },
    red: { bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.25)', header: theme.danger },
    info: { bg: 'rgba(100,116,139,0.10)', border: 'rgba(100,116,139,0.30)', header: theme.info },
    slate: { bg: 'rgba(15,23,42,0.4)', border: theme.border, header: theme.mutedForeground }, // bg-slate-900/40 border-slate-800 (RU4)
    emerald: { bg: 'rgba(2,44,34,0.2)', border: 'rgba(16,185,129,0.3)', header: theme.emerald300 }, // bg-emerald-950/20 border-emerald-500/30
    emeraldDeep: { bg: 'rgba(2,44,34,0.3)', border: 'rgba(16,185,129,0.2)', header: theme.emerald400 }, // bg-emerald-950/30 border-emerald-500/20
  };
}

export function ToneCard({ tone, title, children }: { tone: Tone; title: string; children: React.ReactNode }) {
  const styles = useStyles(makeStyles);
  const t = getTones()[tone];
  return (
    <View style={[styles.toneCard, { backgroundColor: t.bg, borderColor: t.border }]}>
      <Text style={[styles.toneTitle, { color: t.header }]}>{title}</Text>
      <View>{children}</View>
    </View>
  );
}

// ── MiniTile (web centered grid tiles: challenge tiers, perks roadmap) ────────
export function MiniTile({ tone, title, accent, lines, style }: { tone?: Tone; title: string; accent?: string; lines: string[]; style?: ViewStyle }) {
  const styles = useStyles(makeStyles);
  const t = tone ? getTones()[tone] : getTones().slate;
  return (
    <View style={[styles.miniTile, { backgroundColor: t.bg, borderColor: t.border }, style]}>
      <Text style={[styles.miniTitle, { color: accent ? accentColor(accent) : t.header }]}>{title}</Text>
      {lines.map((l, i) => (
        <Text key={i} style={styles.miniLine}>
          {l}
        </Text>
      ))}
    </View>
  );
}

// ── RuleTable (web <table> → row/column Views, every row kept) ────────────────
export function RuleTable({ columns, widths, rows }: { columns: string[]; widths?: number[]; rows: React.ReactNode[][] }) {
  const styles = useStyles(makeStyles);
  const w = (i: number): number => (widths && widths[i] !== undefined ? widths[i] : 1);
  return (
    <View style={styles.table}>
      <View style={[styles.tr, styles.thRow]}>
        {columns.map((c, i) => (
          <View key={i} style={{ flex: w(i) }}>
            <Text style={styles.th}>{c}</Text>
          </View>
        ))}
      </View>
      {rows.map((row, r) => (
        <View key={r} style={[styles.tr, r < rows.length - 1 ? styles.trBorder : null]}>
          {row.map((cell, i) => (
            <View key={i} style={{ flex: w(i) }}>
              {cell}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

// ── Table cell text ───────────────────────────────────────────────────────────
export function TC({ children, c, bold, dim, mono }: { children: React.ReactNode; c?: string; bold?: boolean; dim?: boolean; mono?: boolean }) {
  const styles = useStyles(makeStyles);
  return (
    <Text style={[styles.td, c ? { color: c } : null, bold ? styles.tdBold : null, dim ? styles.tdDim : null, mono ? styles.tdMono : null]}>
      {children}
    </Text>
  );
}

// ── Styles (theme-reactive — rebuilt only when the theme flips) ───────────────
const makeStyles = () =>
  StyleSheet.create({
    strong: { fontWeight: '700' },
    p: { fontSize: 11, lineHeight: 15, color: theme.mutedForeground },
    pNote: { fontSize: 10, lineHeight: 13.5, color: theme.info }, // text-[10px] text-slate-500
    lead: { fontSize: 12, lineHeight: 16.5, color: theme.slate300 }, // text-slate-300 text-xs
    list: {},
    listIndent: { paddingLeft: 14 },
    liRow: { flexDirection: 'row', gap: 6 },
    liMark: { fontSize: 11, lineHeight: 15, color: theme.mutedForeground },
    liText: { flex: 1, fontSize: 11, lineHeight: 15, color: theme.mutedForeground },
    section: {
      backgroundColor: theme.card, // web Section: bg-slate-900/40 (lighter than the slate-950 sheet)
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800
      padding: 16,
      gap: 8,
    },
    sectionTitle: { fontSize: 14, fontWeight: '700' }, // font-bold text-sm
    sectionBody: { gap: 8 },
    // web InfoCard: bg-slate-950/60 rounded-lg border border-slate-800/80 (RU4 tokens)
    infoCard: {
      backgroundColor: theme.cardAlt, // bg-slate-950/60 → token
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800/80 → token
      padding: 12,
      gap: 4,
    },
    infoTitle: { fontSize: 12, fontWeight: '700', lineHeight: 16 },
    infoBody: { gap: 6 },
    // web FaqItem: p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80
    faqCard: {
      backgroundColor: 'rgba(15,23,42,0.6)',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800/80 → token (RU4)
      padding: 14,
    },
    faqQ: { fontSize: 12, fontWeight: '700', color: theme.foreground, lineHeight: 16 },
    faqMark: { color: theme.emerald400, fontWeight: '700', fontFamily: monoFamily('700') }, // text-emerald-400 font-mono
    faqA: { fontSize: 11.5, lineHeight: 16, color: theme.mutedForeground, marginTop: 6, paddingLeft: 20 },
    toneCard: {
      borderRadius: 12,
      borderWidth: 1,
      padding: 12,
      gap: 6,
    },
    toneTitle: { fontSize: 12, fontWeight: '700', lineHeight: 16 },
    miniTile: {
      borderRadius: 8,
      borderWidth: 1,
      padding: 8,
      alignItems: 'center',
      gap: 1,
    },
    miniTitle: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    miniLine: { fontSize: 10, color: theme.mutedForeground },
    table: { marginTop: 4 },
    tr: { flexDirection: 'row', paddingVertical: 4, gap: 6 },
    trBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(30,41,59,0.9)' }, // border-slate-800
    thRow: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
    th: { fontSize: 10, fontWeight: '600', color: theme.mutedForeground, lineHeight: 13 },
    td: { fontSize: 10.5, lineHeight: 14, color: theme.foreground },
    tdBold: { fontWeight: '700' },
    tdDim: { color: theme.mutedForeground },
    tdMono: { fontVariant: ['tabular-nums'], fontFamily: monoFamily('400') }, // web font-mono
  });
