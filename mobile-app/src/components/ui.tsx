// ============================================================================
// ui.tsx — design system (warm dark gold + black — the web's premium theme)
// ============================================================================
// Token values mirror venom-arena-client globals.css:
//   Dark  (:root,  globals.css:65-125):  bg #0C0C0E, card #1A1A1D, foreground
//         #F5F5F0, primary (metallic gold) #D4AF37, gold-bright #E8C547,
//         border #2A2A2E, muted-foreground #8F8A82.
//   Light (html.light, globals.css:128-177): page canvas #f5a33e (golden-amber
//         brand), white cards, crisp #fcd34d borders, deep #0f172a text,
//         gold #b45309 for contrast.
//
// The web theme switches via a class on <html>; native switches by mutating
// the exported `theme` object IN PLACE via setThemeMode() (so every `theme.x`
// read at render time follows automatically) + a version counter surfaced
// through useThemeVersion() for components that need an explicit re-render
// (module-scope StyleSheet.create calls snapshot token values at import time,
// so shell components re-read theme.* during render instead).
//
// Also hosts the sonner-parity toast system (web uses `toast()` from sonner
// for claim rewards / social stubs — same copy, same ~2.5s auto-dismiss).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Animated,
  Platform,
  type ViewProps,
  type TextStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSettings, subscribeSettings, type AppTheme } from '@/lib/settings';
import { SANS, monoFamily } from '@/lib/fonts';

// Geist typefaces (web next/font parity): MONO replaces the old Menlo/monospace
// Platform.select so every HUD/numeric label renders Geist Mono like the site.
export { MONO, SANS } from '@/lib/fonts';

// ─── Theme tokens (mutated in place by setThemeMode) ─────────────────────────

const DARK_TOKENS = {
  // ── TRUE WEBSITE PALETTE (mined from venom-arena-client panels + globals.css).
  // The panels on the mobile site are Tailwind SLATE, not warm-black:
  //   panel card = rounded-2xl border-slate-800/80 bg-slate-900/60
  //   tab strips / stat bars = bg-slate-950 (+/80) with border-slate-800/60
  //   muted text = slate-400 #94A3B8, micro labels = slate-500 #64748B
  //   accents = yellow-400 #FACC15 / emerald-400 #34D399 / amber-400 #FBBF24
  //
  // CLAIMS AUDIT 2026-11-25: the oklch() economy tokens render DARKER than their
  // stale CSS comments claim (live-DOM probed on www.naagmoney.com, dark mode):
  //   --gold/--primary      oklch(0.619 .139 91.1) → lab(56.10 6.49 71.50) = #AB8000
  //   --gold-bright/-reward/-chips/-text-gold
  //                         oklch(0.672 .145 93.2) → lab(62.34 4.59 71.64) = #BB9100
  //   --gold-dark           oklch(0.483 .101 86.6) → lab(40.16 7.14 49.21) = #7B5900
  //   --bronze              oklch(0.408 .063 74.3) → lab(31.29 8.09 26.30) = #614420
  //   --bronze-dark         oklch(0.292 .039 72.3) → lab(17.84 5.24 15.67) = #392815
  //   --info                oklch(0.451 .041 257.4) → lab(36.15 -1.71 -14.74) = #43576C
  //   --primary-foreground  → lab(1.478 …) = #050506
  //   text-slate-300 renders #E2E8F0 (NOT #CBD5E1) on the live dark PWA.
  // Translucent web colors are pre-composited over the body bg #0C0C0E so the
  // baked (opaque) values render identically:
  //   slate-900/60 → #0E131F   slate-800/80 → #1E293B (≈opaque on dark)
  background: '#020616', // root div bg-slate-950 #020617 (±1 — de-collided from slate950 for the var() bridge; LIVE-DOM verified 2026-11-24: root is OPAQUE slate-950 — body blooms are invisible in dark)
  card: 'rgba(15,23,42,0.6)', // panel card = bg-slate-900/60 (exact web rgba, composites over #020617 like the site)
  cardAlt: '#020618', // slate-950 (tab strips, stat bars, inputs)
  foreground: '#FFFFFF', // web headings are text-white
  mutedForeground: '#90A1B9', // slate-400 — subtitles, row meta (canvas 2026-11-25 ranks probe)
  border: '#1D293D', // slate-800 — panel borders (canvas 2026-11-25 ranks probe)
  primary: '#AB8001', // --primary/--gold oklch LIVE (±1 de-collided from gold for the var() bridge; old #D4AF36 came from a stale CSS comment — probed live 2026-11-25)
  primaryForeground: '#050506', // --primary-foreground oklch LIVE
  goldBright: '#BB9100', // --gold-bright/-reward/-chips/-text-gold oklch LIVE
  goldDark: '#7B5900', // --gold-dark oklch LIVE
  bronze: '#5E4420', // --bronze oklch LIVE canvas 2026-11-25 ranks probe (same value in light)
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#47576D', // --info oklch LIVE canvas 2026-11-25 ranks probe
  gameBg: '#0a0a0f',
  radius: 16, // web panels are rounded-2xl
  // ── Web semantic tokens the dark theme defines (globals.css :root) ──
  gold: '#AB8000', // --gold oklch LIVE (= --primary dark, ±1 de-collide)
  secondary: '#1E293B', // --secondary → slate-800 button surface on panels
  muted: '#020617', // --muted → slate-950 muted surface (TabsList)
  goldMuted: '#8B7B3A', // --gold-muted (dusty gold)
  bronzeDark: '#392815', // --bronze-dark oklch LIVE (2026-11-25 probe)
  // ── Chrome surfaces (web slate values — U4/U6) ──
  headerBg: 'rgba(2,6,23,0.8)', // header bg-slate-950/80
  headerBorder: '#0F1729', // header border-b border-slate-900 (±1, de-collided from backBg)
  barBg: 'rgba(2,6,23,0.95)', // tab bar bg-slate-950/95
  barBorder: 'rgba(30,41,59,0.8)', // tab bar border-t border-slate-800/80
  idleText: '#64748C', // tab idle text-slate-500 (±1, de-collided from info)
  sheetBg: 'rgba(15,23,42,0.98)', // more-menu sheet bg-slate-900/98
  sheetBorder: '#334155', // more-menu border-t border-slate-700
  sheetTitle: '#94A3B8', // more-menu title text-slate-400
  closeBg: '#1E293C', // more-menu close bg-slate-800 (±1, de-collided from backBorder)
  closeIcon: '#94A3B8', // more-menu X text-slate-400
  panelBg: 'rgba(2,6,23,0.5)', // panel header bg-slate-950/50
  panelBorder: 'rgba(30,41,59,0.8)', // panel header border-slate-800/80
  backBg: '#0F172A', // panel back button bg-slate-900
  backBorder: '#1E293B', // panel back button border-slate-800
  // ── Web Tailwind accents the panels use DIRECTLY (hall-of-fame,
  //    leaderboards, championships, daily-rewards, season-pass…) ──
  yellow400: '#FDC700', // text-yellow-400 — canvas 2026-11-25 ranks probe (v4 oklch, not #FACC15)
  emerald400: '#00D492', // text-emerald-400 — canvas 2026-11-25 ranks probe (v4 oklch, not #34D399)
  amber400: '#FFB900', // text-amber-400 — canvas 2026-11-25 ranks probe (v4 oklch, not #FBBF24)
  slate300: '#CAD5E2', // text-slate-300 — canvas 2026-11-25 ranks probe (v4 oklch)
  slate400: '#90A1B9', // text-slate-400 — canvas 2026-11-25 ranks probe
  slate500: '#62748E', // text-slate-500 — canvas 2026-11-25 ranks probe
  slate600: '#45556C', // text-slate-600 — canvas 2026-11-25 ranks probe
  slate700: '#314158', // border-slate-700 — canvas 2026-11-25 ranks probe
  slate800: '#1D293D', // border-slate-800 — canvas 2026-11-25 ranks probe
  slate900: '#0F172B', // bg-slate-900 — canvas 2026-11-25 ranks probe
  slate950: '#020618', // bg-slate-950 — canvas 2026-11-25 ranks probe
  emerald500: '#10B981', // emerald-500 (tab color map, pill borders)
  yellow500: '#EAB308', // yellow-500 (PanelTabBtn base, /10 glow blobs)
  // ── Accent hexes panels previously HARDCODED (now tokenized so the web
  //    var() bridge + native light theme can flip them like html.light does) ──
  amber300: '#FFD230', // text-amber-300 — canvas 2026-11-25 ranks probe (light: deep amber #B45309)
  emerald300: '#6EE7B7', // text-emerald-300 (light: #047857)
  yellow300: '#FDE047', // text-yellow-300 (light: #B45309)
  orange300: '#FDBA74', // text-orange-300 (light: #B45309)
  orange400: '#FB923C', // text-orange-400 (light: #B45309)
  rose300: '#FFA1AD', // text-rose-300 — canvas 2026-11-25 ranks probe (light: #B91C1C)
  rose400: '#FB7185', // text-rose-400 (light: #B91C1C)
  red300: '#FCA5A5', // text-red-300 (light: #B91C1C)
  red400: '#F87171', // text-red-400 (light: #B91C1C)
  pink400: '#FB64B6', // text-pink-400 — canvas 2026-11-25 ranks probe (light: #BE185D)
  pink300: '#FDA5D5', // text-pink-300 — canvas 2026-11-25 ranks probe (light: #BE185D)
  slate200: '#E2E8F1', // text-slate-200 (±1 from #E2E8F0 to de-collide from slate300's var() slot; light: #0f172a)
  slate100: '#F1F5F9', // text-slate-100 (light: #0f172a)
  // ── Composite semantic tokens (claims audit 2026-11-25) — the web's
  //    text-info / bg-reward / border-reward / border-gold / bg-bronze-dark
  //    surfaces with the alpha baked in, so light mode flips them exactly
  //    like the html.light overrides (globals.css:471-478) do on the site ──
  infoText: '#47576D', // text-info dark (--info oklch — canvas 2026-11-25 ranks probe)
  infoBg10: 'rgba(71,87,109,0.10)', // bg-info/10 dark
  infoBorder20: 'rgba(71,87,109,0.20)', // border-info/20 dark
  rewardBg10: 'rgba(187,145,0,0.10)', // bg-reward/10 dark
  rewardBorder30: 'rgba(187,145,0,0.30)', // border-reward/30 dark
  goldBorder20: 'rgba(171,128,0,0.20)', // border-gold/20 dark
  bronzeDarkBg10: 'rgba(57,40,21,0.10)', // bg-bronze-dark/10 dark
  // ── Composite semantic tokens (ranks audit 2026-11-25) — alpha-baked
  //    slate/amber/rose surfaces the leaderboards panel uses; light values
  //    are the solid html.light remaps (globals.css:352/398/483/507) ──
  border60: 'rgba(29,41,61,0.6)', // border-slate-800/60 — v4 slate-800 #1D293D (tab strip, board, pagination)
  findMeCardBg: 'rgba(69,26,3,0.2)', // bg-amber-950/20 (Find Me card)
  findMeCardBorder: 'rgba(254,154,0,0.4)', // border-amber-500/40 — v4 amber-500 #FE9A00
  roseLiveBg: 'rgba(255,32,86,0.15)', // bg-rose-500/15 — v4 rose-500 #FF2056 (LIVE ticker pill)
  roseLiveBorder: 'rgba(255,32,86,0.3)', // border-rose-500/30
  badgeAmberBg: 'rgba(254,154,0,0.1)', // bg-amber-500/10 — v4 amber-500 #FE9A00 (season/live badges)
  badgeAmberBorder: 'rgba(254,154,0,0.3)', // border-amber-500/30
  badgeAmberText: '#FFD230', // badge label: text-amber-300, but html.light .bg-amber-500\/10 pill rule wins → #92400e
  youOnAccent: '#020618', // YOU pill text (text-slate-950 — v4 #020618; light remap → #0f172a)
};

// globals.css:128-177 — NaagMoney Golden-Amber #f5a33e light palette.
const LIGHT_TOKENS = {
  background: '#F5A33E',
  card: '#FFFFFF',
  cardAlt: '#FEF8EE', // bg-slate-950 → #fef8ee (challenge cards, banners, tab strips — live rgb(254,248,238))
  foreground: '#0F172A',
  // Panels' muted text = text-slate-400 → html.light #0f172a (globals.css:384).
  mutedForeground: '#0F172A',
  // Panel borders = border-slate-800/80 → html.light #fde68a (globals.css:398).
  border: '#FDE68A',
  primary: '#F5A33E',
  primaryForeground: '#0F172A',
  goldBright: '#D97706',
  goldDark: '#78350F',
  bronze: '#614420', // --bronze not overridden in light — same oklch both modes
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  // MicroLabel/slate-500 semantics: html.light text-slate-500 → #1e293b
  // (globals.css:388). info doubles as slate-500 in the app primitives.
  info: '#0369A1', // text-info light → #0369a1 bold (globals.css:471)
  gameBg: '#0a0a0f', // the match canvas stays dark in both themes
  radius: 16, // web panels keep rounded-2xl (16px) in light — not 10
  // globals.css light economy tokens: chips/gold #b45309, reward #047857,
  // jackpot #b45309.
  chips: '#B45309',
  reward: '#047857',
  jackpot: '#B45309',
  // ── Light re-skins of the chrome (globals.css html.light, 186-213/362-405):
  // header goes white-glass, slate-900 → #ffffff, slate-950 → #fef8ee,
  // slate-800 borders → #fde68a, slate text → deep #0f172a.
  gold: '#B45309', // --gold light (deep amber-gold, was falling through to goldBright #D97706)
  secondary: '#FEF3C7', // --secondary light
  muted: '#FEF3C7', // --muted light
  goldMuted: '#92400E', // --gold-muted light
  bronzeDark: '#392815', // --bronze-dark not overridden in light — same oklch both modes
  headerBg: '#FEF8EE', // header = bg-slate-950/80 → html.light [class*="bg-slate-950"] #fef8ee (LIVE-DOM verified — beats the rgba(255,255,255,.94) `html.light header` rule on specificity)
  headerBorder: '#FDE68A', // border-slate-900 → #fde68a (live rgb(253,230,138))
  barBg: '#FEF8EE', // bg-slate-950 → #fef8ee
  barBorder: '#FDE68A', // border-slate-800 → #fde68a
  idleText: '#1E293B', // text-slate-500 light
  sheetBg: '#FFFFFF', // bg-slate-900 → #ffffff
  sheetBorder: '#FDE68A', // border-slate-700 → #fde68a
  sheetTitle: '#0F172A', // text-slate-400 light
  closeBg: '#F8FAFC', // bg-slate-800 → #f8fafc
  closeIcon: '#0F172A', // text-slate-400 light
  panelBg: '#FEF8EE', // bg-slate-950/50 → #fef8ee
  panelBorder: '#FDE68A', // border-slate-800/80 → #fde68a
  backBg: '#FFFFFF', // bg-slate-900 → #ffffff
  backBorder: '#FDE68A', // border-slate-800 → #fde68a
  // ── Light overrides for the web Tailwind accents (html.light remaps slate
  //    surfaces to warm cream and gold text to deep amber for contrast —
  //    globals.css html.light block, EXACT remap values) ──
  yellow400: '#B45309', // [class*="text-yellow-"] → #b45309 bold
  emerald400: '#047857', // [class*="text-emerald-"] → #047857 bold
  amber400: '#B45309', // [class*="text-amber-"] → #b45309 bold
  slate300: '#1E293B', // text-slate-300 → #1e293b bold
  slate400: '#0F172A', // text-slate-400 → #0f172a bold
  slate500: '#1E293B', // text-slate-500 → #1e293b bold
  slate600: '#334155', // text-slate-600 → #334155 (w600)
  slate700: '#FDE68A', // border-slate-700 → #fde68a
  slate800: '#FDE68A', // border-slate-800 → #fde68a
  slate900: '#FFFFFF', // bg-slate-900 → #ffffff
  slate950: '#FEF8EE', // bg-slate-950 → #fef8ee
  emerald500: '#059669',
  yellow500: '#F0B100', // bg-yellow-500 → v4 oklch (no light override — canvas 2026-11-25)
  amber300: '#B45309',
  emerald300: '#047857',
  yellow300: '#B45309',
  orange300: '#B45309',
  orange400: '#B45309',
  rose300: '#B91C1C', // text-rose-*/red-* → #b91c1c bold
  rose400: '#B91C1C',
  red300: '#B91C1C',
  red400: '#B91C1C',
  pink400: '#BE185D', // text-pink-400 → #be185d bold
  slate200: '#0F172A', // text-slate-100/200 → #0f172a
  slate100: '#0F172A',
  // ── Composite semantic tokens — light (globals.css:471-478 live overrides) ──
  infoText: '#0369A1', // html.light .text-info → #0369a1 !important + bold
  infoBg10: '#F0F9FF', // html.light .bg-info/10 → #f0f9ff (border → #7dd3fc)
  infoBorder20: '#7DD3FC',
  rewardBg10: 'rgba(4,120,87,0.10)', // --reward light #047857
  rewardBorder30: 'rgba(4,120,87,0.30)',
  goldBorder20: 'rgba(180,83,9,0.20)', // --gold light #b45309
  bronzeDarkBg10: 'rgba(57,40,21,0.10)',
  // ── Composite tokens — light (ranks audit 2026-11-25) ──
  border60: '#FDE68A', // border-slate-800/60 → solid #fde68a (globals.css:399)
  findMeCardBg: '#FFFBEF', // bg-amber-950/20 → #fffbef (globals.css:352)
  findMeCardBorder: '#FCD34D', // amber-500/40 → #fcd34d (globals.css:354)
  roseLiveBg: '#FEF2F2', // bg-rose-500/15 → #fef2f2 (globals.css:507)
  roseLiveBorder: '#FCA5A5', // border-rose-500/30 → #fca5a5 (globals.css:508)
  badgeAmberBg: '#FEF3C7', // bg-amber-500/10 → #fef3c7 (globals.css:485)
  badgeAmberBorder: '#FCD34D', // border-amber-500/30 → #fcd34d (globals.css:486)
  badgeAmberText: '#92400E', // pill rule color (globals.css:487) beats text-amber-300's #b45309
  youOnAccent: '#0F172A', // text-slate-950 light (globals.css:370)
  pink300: '#BE185D', // text-pink-300 → #be185d (globals.css:459)
};

/**
 * Theme-reactive stylesheet factory. Panels must NOT create styles via a
 * module-scope `StyleSheet.create` — that bakes the import-time (dark) token
 * values forever, which is exactly why native light mode kept dark panel
 * interiors. Usage:
 *
 *   function makeStyles() { return StyleSheet.create({ x: { color: theme.card } }); }
 *   function MyComponent() {
 *     const styles = useStyles(makeStyles);
 *     ...
 *   }
 *
 * Styles are rebuilt ONLY when the active theme flips (version counter), so
 * there is zero per-render cost.
 */
export function useStyles<T>(make: () => T): T {
  const version = useThemeVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => make(), [version]);
}

export type ThemeMode = AppTheme;

// ============================================================================
// WEB LIVE-THEME BRIDGE — stylesheet var() rewrite (fixes light mode)
// ============================================================================
// THE BUG: module-scope `StyleSheet.create({...theme.card...})` snapshots the
// DARK token values at import time. Switching to Light re-renders subscribed
// components, but every baked stylesheet kept dark colors — the user's
// Settings modal showed dark cards on a white sheet (unreadable). With 30+
// components baking tokens, per-file inline rewrites are not maintainable.
//
// THE FIX (web only): inject the full token set as CSS variables
// (`:root` = dark, `html.light` = light) and rewrite every StyleSheet.create
// value that EXACTLY equals a dark token into its `var(--nm-<token>)`
// reference. CSS variables resolve at PAINT time, so baked styles follow
// theme switches with zero re-renders. `setThemeMode` toggles the html class.
//
// Scope guards:
//  • Native is untouched (patch is web-only; native reads real hex tokens).
//  • Skia/canvas never reads theme tokens for paint colors — no risk of
//    passing 'var()' strings into Skia.
//  • gameBg/chips/reward/jackpot/SANS/radius stay real values (canvas-adjacent
//    / numeric / font identity / economy colors used outside CSS).
//  • Dark values that collided across tokens were de-collided with ±1-level
//    hex deltas (invisible) so each token owns its variable.
// ============================================================================
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const VAR_SKIP = new Set(['gameBg', 'chips', 'reward', 'jackpot', 'SANS', 'radius']);
  const varOf = (token: string): string => `var(--nm-${token})`;

  // value → var() reference (dark values are the baked ones to rewrite)
  const varMap = new Map<string, string>();
  for (const [k, v] of Object.entries(DARK_TOKENS)) {
    if (!VAR_SKIP.has(k) && typeof v === 'string') varMap.set(v, varOf(k));
  }

  const cssLines: string[] = [];
  const pushSet = (tokens: Record<string, string | number>, selector: string) => {
    const decls = Object.entries(tokens)
      .filter(([k, v]) => !VAR_SKIP.has(k) && typeof v === 'string')
      .map(([k, v]) => `--nm-${k}:${String(v).replace(/\s+/g, ' ')}`);
    cssLines.push(`${selector}{${decls.join(';')}}`);
  };
  pushSet(DARK_TOKENS as Record<string, string | number>, ':root,html.dark');
  pushSet(LIGHT_TOKENS as Record<string, string | number>, 'html.light');

  const styleEl = document.createElement('style');
  styleEl.id = 'nm-theme-vars';
  styleEl.textContent = cssLines.join('\n');
  document.head.appendChild(styleEl);

  // Deep-rewrite: strings equal to a dark token → var(); recurse into arrays
  // and nested objects (shadow trees); numbers/booleans pass through.
  const rewrite = (style: unknown): unknown => {
    if (Array.isArray(style)) return style.map((s) => rewrite(s));
    if (!style || typeof style !== 'object') return style;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(style as Record<string, unknown>)) {
      if (typeof v === 'string') {
        const hit = varMap.get(v);
        out[k] = hit !== undefined ? hit : v;
      } else if (v && typeof v === 'object') {
        out[k] = rewrite(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  };

  const originalCreate = StyleSheet.create.bind(StyleSheet);
  const patchedCreate = (obj: Record<string, unknown>): Record<string, unknown> => {
    // CRITICAL MODE GUARD: rewrite ONLY when the create happens in DARK mode.
    // In light mode `theme.*` yields LIGHT values that can legitimately EQUAL a
    // dark token hex (light foreground #0F172A == dark slate900, light slate300
    // #1E293B == dark slate800 …). Rewriting those bound them to the wrong
    // var() — light foreground became var(--nm-slate900) → #FFFFFF, i.e. WHITE
    // text on cream (the "white-on-cream" light-mode bug). Light-created
    // stylesheets are already correct literals; useStyles re-creates them on
    // every flip, so dark↔light stays consistent. Module-scope stylesheets are
    // always created at import (dark-pinned) and keep the var() behavior.
    if (themeMode === 'light') return originalCreate(obj as never);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) out[key] = rewrite(obj[key]);
    return originalCreate(out as never);
  };
  (StyleSheet as { create: typeof patchedCreate }).create = patchedCreate;
}

export const theme = {
  ...DARK_TOKENS,
  chips: '#BB9100', // --chips oklch LIVE (2026-11-25 probe; the stale CSS comment said #E8C547)
  reward: '#BB9100',
  jackpot: '#FFD700',
  /** Default UI typeface (Geist Sans regular) — Geist Mono is MONO. */
  SANS,
};

let themeMode: ThemeMode = 'dark';
// AuthScreen forces DARK while mounted (web AuthGate adds html.dark and
// strips light). While forced, settings-store notifications can't flip it.
let forcedTheme: ThemeMode | null = null;
let themeVersion = 0;
const themeListeners = new Set<() => void>();

function applyTokens(mode: ThemeMode): void {
  const next = mode === 'light' ? LIGHT_TOKENS : DARK_TOKENS;
  Object.assign(theme, next, {
    chips: next === LIGHT_TOKENS ? LIGHT_TOKENS.chips : '#BB9100',
    reward: next === LIGHT_TOKENS ? LIGHT_TOKENS.reward : '#BB9100',
    jackpot: next === LIGHT_TOKENS ? LIGHT_TOKENS.jackpot : '#FFD700',
  });
  // WEB LIVE-THEME BRIDGE: flip the html class so the injected CSS variables
  // (see the stylesheet var() patch below) repaint EVERY baked style instantly
  // — components that never re-render still follow the switch.
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.documentElement.classList.toggle('light', mode === 'light');
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }
}

/** Switch the whole design system (mutates `theme` in place + notifies). */
export function setThemeMode(mode: ThemeMode): void {
  forcedTheme = null;
  if (mode === themeMode) return;
  themeMode = mode;
  applyTokens(mode);
  themeVersion += 1;
  for (const l of themeListeners) l();
}

/** Temporarily pin the theme (auth screen parity: login is ALWAYS dark). */
export function forceThemeMode(mode: ThemeMode): void {
  forcedTheme = mode;
  if (mode === themeMode) return;
  themeMode = mode;
  applyTokens(mode);
  themeVersion += 1;
  for (const l of themeListeners) l();
}

export function getThemeMode(): ThemeMode {
  return themeMode;
}

/**
 * Re-apply the theme from the persisted settings store without persisting
 * anything. Called when the shell mounts (after AsyncStorage has warmed) so
 * a saved Light preference survives app restarts.
 */
export function syncThemeFromSettings(): void {
  forcedTheme = null;
  const persisted = getSettings().theme;
  if (persisted !== themeMode) {
    themeMode = persisted;
    applyTokens(persisted);
    themeVersion += 1;
    for (const l of themeListeners) l();
  }
}

// Keep the design system glued to the settings store (SettingsModal writes
// { theme } through updateSettings → we follow instantly, like html.light).
// A forced mode (auth screen) wins until syncThemeFromSettings clears it.
subscribeSettings((s) => {
  if (forcedTheme) return;
  setThemeMode(s.theme);
});

/** Subscribe components to theme switches (forces a re-render). */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(themeVersion);
  useEffect(() => {
    const notify = () => setVersion(themeVersion);
    themeListeners.add(notify);
    return () => {
      themeListeners.delete(notify);
    };
  }, []);
  return version;
}

// ─── Primitives ───────────────────────────────────────────────────────────────

export function Panel({ children, style, ...rest }: ViewProps) {
  return (
    <View
      style={[
        styles.panel,
        // theme.* re-read at render so light/dark switches apply live.
        { backgroundColor: theme.card, borderColor: theme.border },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

export function MicroLabel({
  children,
  style,
  numberOfLines,
  adjustsFontSizeToFit,
}: {
  children: React.ReactNode;
  style?: TextStyle;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
}) {
  // Web MicroLabel primitive = text-[10px] font-mono uppercase tracking-widest
  // text-slate-500 (see venom-arena-client _panel-primitives.tsx).
  return (
    <Text
      style={[styles.microLabel, { color: theme.slate500, fontWeight: getThemeMode() === 'light' ? '700' : '400' }, style]}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
    >
      {children}
    </Text>
  );
}

export function GoldButton({
  label,
  onPress,
  disabled,
  small,
  style,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  small?: boolean;
  style?: ViewProps['style'];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.goldBtn,
        { backgroundColor: theme.primary },
        small && styles.goldBtnSmall,
        disabled && styles.goldBtnDisabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Text style={[styles.goldBtnText, { color: theme.primaryForeground }, small && styles.goldBtnTextSmall]}>
        {label}
      </Text>
    </Pressable>
  );
}

// Web primary CTAs are gradient buttons in several stations (spec: STN-03
// Deploy `from-emerald-600 to-teal-600`, STN-07 Claim `from-emerald-500
// to-teal-500` + hourly `from-gold to-bronze`, STN-06 Join `from-amber-500
// to-yellow-400`, STN-02 practice `from-amber-500 to-amber-600`). This shared
// primitive renders the same gradient + border + gold-tinted shadow geometry
// (PWA spec rule 6: gold-tinted shadows on primary CTAs).
export function GradientCTA({
  label,
  icon,
  colors,
  textColor = '#FFFFFF',
  borderColor,
  onPress,
  disabled,
  busy,
  small,
  radius = 12,
  fontSize = 12,
  fontWeight = '700',
  /** Web-exact text line-height (e.g. season-pass CTA = text-xs lh 16px). */
  lineHeight,
  /** web `tracking-wider` = 0.55px @ 11px on the claims CTAs (2026-11-25 audit). */
  letterSpacing,
  /**
   * Disabled fade. Web gold CTAs vary per panel: season-pass uses
   * `disabled:opacity-50`, shop/claims use `disabled:opacity-45` — pass the
   * web value per call site; the default keeps the legacy 0.45.
   */
  disabledOpacity = 0.45,
  style,
}: {
  label: string;
  icon?: React.ReactNode;
  colors: [string, string, ...string[]];
  textColor?: string;
  borderColor?: string;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  radius?: number;
  fontSize?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800' | '900';
  lineHeight?: number;
  letterSpacing?: number;
  /** Web-exact `disabled:opacity-*` for the calling panel. */
  disabledOpacity?: number;
  style?: ViewProps['style'];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        {
          borderRadius: radius,
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: small ? 30 : 44,
          paddingVertical: small ? 6 : 10,
          paddingHorizontal: small ? 12 : 16,
          flexDirection: 'row',
          gap: 6,
          borderWidth: 1,
          borderColor: borderColor ?? 'transparent',
        },
        disabled && { opacity: disabledOpacity },
        pressed && styles.pressed,
        style,
      ]}
    >
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: radius,
        }}
      />
      {/* The icon/spinner must be POSITIONED: the absolute-fill gradient paints
          above static content (CSS paint order), which silently hid every CTA
          icon (claims audit 2026-11-25 — the CLAIM flame was invisible). RNW
          Text is position:relative already; raw svg children are static. */}
      <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
        {busy ? (
          <ActivityIndicator size="small" color={textColor} />
        ) : (
          icon
        )}
      </View>
      <Text
        style={{
          color: textColor,
          fontSize,
          fontWeight,
          lineHeight,
          letterSpacing,
          textAlign: 'center',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// Decorative blur-glow blob used by station panel roots on the web
// (`<GlowBlob color="bg-emerald-500/10" />` etc.). Absolutely positioned;
// pointer-events disabled so it never blocks touches.
export function GlowBlob({
  color,
  size = 160,
  style,
}: {
  color: string;
  size?: number;
  style?: ViewProps['style'];
}) {
  return (
    <View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

export function GhostButton({
  label,
  onPress,
  disabled,
  style,
  // Web ghost actions carry semantic text colors (text-amber-300 / text-rose-300 /
  // text-emerald-300 / text-bronze …) — pass the token here; defaults to fg.
  textColor,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  style?: ViewProps['style'];
  textColor?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.ghostBtn,
        { borderColor: theme.border, backgroundColor: theme.cardAlt },
        disabled && styles.goldBtnDisabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Text style={[styles.ghostBtnText, { color: textColor ?? theme.foreground }]}>{label}</Text>
    </Pressable>
  );
}

export function ChipBadge({
  label,
  tone = 'gold',
  bordered,
}: {
  label: string;
  tone?: 'gold' | 'green' | 'red' | 'muted' | 'teal';
  bordered?: boolean;
}) {
  const colors: Record<string, { bg: string; fg: string; border?: string }> = {
    gold: { bg: 'rgba(212,175,55,0.14)', fg: theme.goldBright },
    green: { bg: 'rgba(34,197,94,0.14)', fg: theme.success },
    red: { bg: 'rgba(239,68,68,0.14)', fg: theme.danger },
    muted: { bg: 'rgba(143,138,130,0.12)', fg: theme.mutedForeground },
    // STN-05 background filter chip: text-teal-400 bg-teal-500/10 border-teal-500/30
    teal: { bg: 'rgba(20,184,166,0.1)', fg: '#2DD4BF', border: 'rgba(20,184,166,0.3)' },
  };
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: colors[tone]!.bg },
        colors[tone]!.border && bordered !== false ? { borderWidth: 1, borderColor: colors[tone]!.border } : null,
        bordered === true && !colors[tone]!.border ? { borderWidth: 1, borderColor: colors[tone]!.bg } : null,
      ]}
    >
      <Text style={[styles.badgeText, { color: colors[tone]!.fg }]}>{label}</Text>
    </View>
  );
}

export function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <View style={{ gap: 2, marginBottom: 10 }}>
      <Text style={[styles.sectionTitle, { color: theme.foreground }]}>{children}</Text>
      {sub ? <Text style={[styles.sectionSub, { color: theme.mutedForeground }]}>{sub}</Text> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={theme.primary} />
      {label ? <Text style={[styles.loadingText, { color: theme.mutedForeground }]}>{label}</Text> : null}
    </View>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: theme.foreground }]}>{title}</Text>
      {hint ? <Text style={[styles.emptyHint, { color: theme.mutedForeground }]}>{hint}</Text> : null}
    </View>
  );
}

export function ScreenScroll({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

export function Row({ left, right, style }: { left: React.ReactNode; right: React.ReactNode; style?: ViewProps['style'] }) {
  return (
    <View style={[styles.row, style]}>
      <View style={{ flexShrink: 1 }}>{left}</View>
      <View style={{ alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={[styles.stat, { backgroundColor: theme.cardAlt }]}>
      <Text style={[styles.statLabel, { color: theme.mutedForeground }]}>{label}</Text>
      <Text style={[styles.statValue, { color: theme.foreground }, tone ? { color: tone } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

// ─── Toasts (sonner parity: web `toast.*` on every claim / stub / notice) ────

export type ToastKind = 'info' | 'success' | 'error' | 'warn';

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

const TOAST_MS = 2500; // web sonner default is 4s; the app uses a snappier 2.5s

let toastSeq = 0;
let toastItems: ToastItem[] = [];
const toastListeners = new Set<() => void>();
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

function emitToasts(): void {
  for (const l of toastListeners) l();
}

function pushToast(kind: ToastKind, message: string): number {
  const id = ++toastSeq;
  toastItems = [...toastItems, { id, message, kind }].slice(-3); // cap the stack
  emitToasts();
  const t = setTimeout(() => {
    toastTimers.delete(id);
    toastItems = toastItems.filter((x) => x.id !== id);
    emitToasts();
  }, TOAST_MS);
  toastTimers.set(id, t);
  return id;
}

function dismissToast(id: number): void {
  const t = toastTimers.get(id);
  if (t) clearTimeout(t);
  toastTimers.delete(id);
  toastItems = toastItems.filter((x) => x.id !== id);
  emitToasts();
}

/** sonner-style emitter: toast(msg) · toast.success · toast.error · toast.info */
export const toast = Object.assign((message: string) => pushToast('info', message), {
  success: (message: string) => pushToast('success', message),
  error: (message: string) => pushToast('error', message),
  info: (message: string) => pushToast('info', message),
  warn: (message: string) => pushToast('warn', message),
});

function ToastPill({ item }: { item: ToastItem }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [anim]);
  const dotColor =
    item.kind === 'success' ? theme.success : item.kind === 'error' ? theme.danger : item.kind === 'warn' ? theme.warning : theme.primary;
  return (
    <Animated.View
      style={[
        styles.toastPill,
        { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] },
      ]}
    >
      <View style={[styles.toastDot, { backgroundColor: dotColor }]} />
      <Text style={styles.toastText} numberOfLines={3}>
        {item.message}
      </Text>
    </Animated.View>
  );
}

/** Top-center toast host — mount once per screen (HomeScreen / AuthScreen). */
export function ToastHost({ topInset = 8 }: { topInset?: number }) {
  const [items, setItems] = useState<ToastItem[]>(toastItems);
  useEffect(() => {
    const notify = () => setItems([...toastItems]);
    toastListeners.add(notify);
    return () => {
      toastListeners.delete(notify);
    };
  }, []);
  // Invisible when idle so it never blocks touches.
  if (items.length === 0) return null;
  return (
    <View pointerEvents="none" style={[styles.toastHost, { top: topInset }]}>
      {items.map((item) => (
        <ToastPill key={item.id} item={item} />
      ))}
    </View>
  );
}

// ─── Static sheet (token defaults; live re-reads happen in components) ───────

const styles = StyleSheet.create({
  panel: {
    backgroundColor: theme.card,
    borderRadius: theme.radius, // web rounded-2xl = 16
    borderWidth: 1,
    borderColor: theme.border,
    padding: 10, // web p-2.5 (mobile)
    gap: 8,
  },
  microLabel: {
    color: theme.mutedForeground,
    fontSize: 10,
    // web primitive = text-[10px] font-mono (weight 400) uppercase tracking-widest
    fontWeight: '400',
    // web inherits body line-height 1.5 → 15px box (RNW auto was 13 — claims
    // audit 2026-11-25: PWA MicroLabel box = 15px exactly)
    lineHeight: 15,
    // web tracking-widest = 0.1em = 1px at 10px — 2 wraps every long label
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontFamily: monoFamily('400'), // web HUD labels are font-mono regular
  },
  goldBtn: {
    backgroundColor: theme.primary,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
    // PWA spec rule 6: primary CTA = `border border-gold-dark shadow-lg
    // shadow-gold-dark/40` — gold-tinted shadow, NOT a generic black one.
    borderWidth: 1,
    borderColor: 'rgba(154,123,46,0.55)', // gold-dark/55 (spec border-gold-dark)
    shadowColor: '#9A7B2E',
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  goldBtnSmall: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10 },
  goldBtnDisabled: { opacity: 0.45 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  goldBtnText: { color: theme.primaryForeground, fontWeight: '800', fontSize: 14, letterSpacing: 0.5 },
  goldBtnTextSmall: { fontSize: 12 },
  ghostBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: theme.cardAlt,
    minHeight: 44,
    justifyContent: 'center',
  },
  ghostBtnText: { color: theme.foreground, fontWeight: '600', fontSize: 13 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  sectionTitle: { color: theme.foreground, fontSize: 16, fontWeight: '800', letterSpacing: 1 },
  sectionSub: { color: theme.mutedForeground, fontSize: 12 },
  loading: { alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  loadingText: { color: theme.mutedForeground, fontSize: 13 },
  empty: { alignItems: 'center', padding: 24, gap: 6 },
  emptyTitle: { color: theme.foreground, fontWeight: '700' },
  emptyHint: { color: theme.mutedForeground, fontSize: 12, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stat: { flex: 1, backgroundColor: theme.cardAlt, borderRadius: 8, padding: 10, gap: 2 },
  statLabel: { color: theme.mutedForeground, fontSize: 10, letterSpacing: 1 },
  statValue: { color: theme.foreground, fontSize: 15, fontWeight: '800' },
  toastHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 8,
    zIndex: 999,
    elevation: 999,
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '88%',
    backgroundColor: '#1C1C1F',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  toastDot: { width: 8, height: 8, borderRadius: 4 },
  toastText: { color: '#F5F5F0', fontSize: 12, fontWeight: '700', flexShrink: 1 },
});
