// ============================================================================
// ChampionshipsPanel.tsx — 2026 Annual NaagMoney World Championship (web port)
// ============================================================================
// Port of venom-arena-client/src/components/panels/championships.tsx +
// championships/{player-status-card,standings-table,_format}.tsx.
//
// Endpoint matrix (verified against the live server routes):
//   GET  /api/championship/register
//        → { registered, year, maxGames, gamesPlayed, isActive, registeredAt }
//   POST /api/championship/register
//        → { registered: true, year, maxGames, gamesPlayed, registeredAt }
//   GET  /api/championship/standings?scope=global|regional|national
//          [&region=][&country=][&rankFilter=][&search=][&limit=][&offset=]
//        → { view, entries: ApiEntry[], total, offset, limit, hasRealData,
//            playerStatus }
//   GET  /api/championship/standings?clanView=true[&search=][&limit=][&offset=]
//        → { view: 'clan', entries: ClanEntry[], total, offset, limit,
//            hasRealData, myClanStatus }
//   GET  /api/championship/archives
//        → { archives: ArchiveEntry[], currentYear }
//
// FIX-3 notes: the board key is `entries` (the old native build read
// `standings`, which does not exist in the response, so the board was always
// empty and the register banner never cleared). Scope values are sent
// lowercase — the server route compares `scope === 'regional' | 'national'`
// exactly. Registration state now comes from GET /register on mount (web
// parity) instead of being inferred from the board.
//
// Native adaptations (everything else is 1:1 with the web panel):
//  • WEB-PARITY: one page (hero → archives → player status → standings),
//    matching web championships.tsx render order exactly.
//  • Web toasts (notify/onToast) → inline auto-clearing notice, same strings.
//  • Web "Find Me" scroll-into-view → row highlight (the outer shell owns the
//    vertical scroll) + the web's "Your Global Position" card when the row is
//    not on the current page.
//  • Web <select> region/country controls → filter pills + a searchable
//    country modal (same option labels; Leaderboards CountryPicker precedent).
//  • fmtINR → Hermes-safe manual en-IN grouping (same output as
//    toLocaleString('en-IN')).
//  • No nested vertical ScrollView — the outer HomeScreen shell scrolls.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  Platform,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/AppText';
import { LinearGradient } from 'expo-linear-gradient';
import { apiJson, ApiError } from '@/lib/api';
import {
  theme,
  getThemeMode,
  useStyles,
  Panel,
  MicroLabel,
  GradientCTA,
  GlowBlob,
  GhostButton,
  EmptyState,
  Row,
} from '@/components/ui';
import {
  CHAMPIONSHIP_PRIZE_TIERS,
  COUNTRIES,
  countryFlag,
  countryName,
  regionOf,
  championshipYear,
  yearizePrizeTitle,
  nextYearFlipIST,
} from '@/lib/game-config';
import { useAuth } from '@/state/AuthProvider';
import {
  ActivityIcon,
  AwardIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CrosshairIcon,
  EyeIcon,
  FlagIcon,
  GiftIcon,
  GlobeIcon,
  HistoryIcon,
  MapPinIcon,
  SearchIcon,
  SparklesIcon,
  SwordsIcon,
  TimerIcon,
  TrophyIcon,
  UsersIcon,
  XIcon,
} from '@/lib/icons';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { monoFamily } from '@/lib/fonts';

// ============================================================================
// Types (server-exact response shapes, parsed defensively)
// ============================================================================

type Scope = 'GLOBAL' | 'REGIONAL' | 'NATIONAL' | 'CLAN';
type RankFilter = 'all' | 'rank1' | 'rank2_10' | 'rank11_50' | 'rank51_100';

interface PrizeInfo {
  chipsReward: number;
  crownTitle: string;
}

/** Player-view entry — GET /standings (player view) `entries[]`. */
interface ApiEntry {
  rank: number;
  userTag: string;
  name: string;
  country: string;
  region: string;
  bankedChips: number;
  level: number;
  clanTag: string;
  gamesPlayed: number;
  createdAt: string;
  isPlayer: boolean;
  prize: PrizeInfo | null;
  efficiency: number;
  flag: string;
}

/** Clan-view entry — GET /standings?clanView=true `entries[]` (incl. `name`). */
interface ClanEntry {
  rank: number;
  tag: string;
  name: string;
  totalChips: number;
  count: number;
  topChips: number;
  topName: string;
  topCountry: string;
  topTag: string;
  topLevel: number;
  avgChips: number;
}

/** GET /standings (player view) `playerStatus`. */
interface PlayerStatus {
  rank: number;
  bankedChips: number;
  gamesPlayed: number;
  efficiency: number;
  prize: PrizeInfo | null;
  gapAbove: number | null;
  gapBelow: number | null;
  aboveName: string | null;
  belowName: string | null;
}

/** GET /standings?clanView=true `myClanStatus`. */
interface MyClanStatus {
  rank: number;
  tag: string;
  name: string;
  totalChips: number;
}

/** GET /archives `archives[]`. */
interface ArchiveEntry {
  year: number;
  title: string;
  status: string;
  winnerTag: string | null;
  winnerName: string | null;
  winnerCountry: string | null;
  winnerClanTag: string | null;
  winnerChips: number | null;
  totalParticipants: number;
  topClanTag: string | null;
  topClanName: string | null;
  payoutsProcessed: boolean;
  finalizedAt: string | null;
}

/** Subset rendered by the "Your Global Position" card. */
interface FindMeResult {
  rank: number;
  bankedChips: number;
  gamesPlayed: number;
  prize: PrizeInfo | null;
}

interface StandingsApiResponse {
  view?: unknown;
  entries?: unknown;
  total?: unknown;
  offset?: unknown;
  limit?: unknown;
  hasRealData?: unknown;
  playerStatus?: unknown;
  myClanStatus?: unknown;
}

interface RegisterStatusResponse {
  registered?: unknown;
  year?: unknown;
  maxGames?: unknown;
  gamesPlayed?: unknown;
  isActive?: unknown;
  registeredAt?: unknown;
}

interface RegisterPostResponse {
  registered?: unknown;
  year?: unknown;
  maxGames?: unknown;
  gamesPlayed?: unknown;
  registeredAt?: unknown;
}

interface ArchivesResponse {
  archives?: unknown;
  currentYear?: unknown;
}

interface PanelNotice {
  msg: string;
  tone: 'success' | 'error' | 'info';
}

// ============================================================================
// Constants (labels/strings verbatim from the web panel)
// ============================================================================

// Year-proof (Jan-1 automation fix): the countdown target and the year label
// are DERIVED, never hardcoded — on Jan 1 IST the countdown rolls to the next
// flip and every label shows the real current year.
const MAX_GAMES = 10000;
const CURRENT_YEAR_LABEL = String(championshipYear());

// ── LIVE-DOM canvas-verified palette (naagmoney.com, 2026-11-24) ────────────
// The site runs Tailwind v4 whose oklch palette renders DIFFERENT sRGB than
// the Tailwind v3 hex the app previously carried (amber-500 #F59E0B → #FE9A00,
// slate-800 #1E293B → #1D293D, gold #D4AF37 → #A58100 …). Values below were
// read by drawing each token into a canvas and sampling the pixel, so they are
// the exact gamut-mapped colors Chrome renders. This panel pins them locally —
// the shared ui.tsx theme tokens stay untouched for other screens.
const V4 = {
  slate200: '#E2E8F0',
  yellow400: '#FDC700',
  orange400: '#FF8904',
  amber300: '#FFD230',
  amber400: '#FFB900',
  amber500: '#FE9A00',
  amber950: '#461901',
  emerald300: '#5EE9B5',
  emerald400: '#00D492',
  emerald500: '#00BC7D',
  emerald600: '#009966',
  slate300: '#CAD5E2',
  slate400: '#90A1B9',
  slate500: '#62748E',
  slate600: '#45556C',
  slate700: '#314158',
  slate800: '#1D293D',
  slate900: '#0F172B',
  slate950: '#020618',
  red300: '#FFA2A2',
  red400: '#FF6467',
  red500: '#FB2C36',
  red600: '#E7000B',
  orange300: '#FFB86A',
  orange500: '#FF6900',
  orange600: '#F54A00',
  yellow300: '#FFDF20',
  yellow500: '#F0B100',
  gold: '#A58100',
  goldBright: '#B49200',
  bronze: '#5E4420',
  bronzeDark: '#382915',
  info: '#47576D',
} as const;

const SCOPE_TABS: Array<{ id: Scope; label: string }> = [
  { id: 'GLOBAL', label: 'GLOBAL' },
  { id: 'REGIONAL', label: 'REGIONAL' },
  { id: 'NATIONAL', label: 'NATIONAL' },
  { id: 'CLAN', label: 'CLAN' },
];

// Web ScopeTab renders lucide Globe/MapPin/Flag/Users at w-3.5 (14px).
const SCOPE_TAB_ICONS: Record<Scope, React.ComponentType<{ size?: number; color?: string }>> = {
  GLOBAL: GlobeIcon,
  REGIONAL: MapPinIcon,
  NATIONAL: FlagIcon,
  CLAN: UsersIcon,
};

// Server contract: scope=global|regional|national (lowercase); CLAN uses
// clanView=true, so a player-view fetch never needs a scope for it.
const SCOPE_QUERY: Record<Scope, string> = {
  GLOBAL: 'global',
  REGIONAL: 'regional',
  NATIONAL: 'national',
  CLAN: 'global',
};

// Region select options — verbatim from the web standings-table.
const STANDINGS_REGIONS: Array<{ code: string; name: string; flag: string }> = [
  { code: 'ALL', name: 'All Regions', flag: '🌐' },
  { code: 'APAC', name: 'Asia-Pacific (APAC)', flag: '🌏' },
  { code: 'SA', name: 'South Asia (SA)', flag: '🇮🇳' },
  { code: 'MEA', name: 'Middle East & Africa (MEA)', flag: '🌍' },
  { code: 'NA', name: 'North America (NA)', flag: '🌎' },
  { code: 'SA_AM', name: 'South America (SA_AM)', flag: '🌎' },
  { code: 'EU', name: 'Europe (EU)', flag: '🌍' },
  { code: 'CIS', name: 'CIS & Central Asia (CIS)', flag: '🌏' },
  { code: 'OC', name: 'Oceania (OC)', flag: '🏝️' },
];

// Country select options — verbatim: "All Countries" + the full ISO list.
const COUNTRY_OPTIONS: Array<{ code: string; name: string; flag: string }> = [
  { code: 'ALL', name: 'All Countries', flag: '🌐' },
  ...COUNTRIES,
];

const RANK_FILTERS: Array<{ id: RankFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'rank1', label: '👑 #1' },
  { id: 'rank2_10', label: '🥈 2–10' },
  { id: 'rank11_50', label: '🥉 11–50' },
  { id: 'rank51_100', label: '🛡️ 51–100' },
];

const PRIZE_SPOTS: Record<string, string> = {
  RANK_1: '1 Winner',
  RANK_2_10: '9 Spots',
  RANK_11_50: '40 Spots',
  RANK_51_100: '50 Spots',
};

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };

const PAGE_SIZES = [25, 50, 100, 250];

// Spec-locked podium/prize colors — web ChampionshipPodium borders are
// slate-300/30, amber-400/50, orange-600/30 with slate-200/amber-300/orange-300
// accents (see ChampionshipPodium below).

// Spec-locked matches-limit bar gradients (web tailwind from-X to-Y pairs).
const BAR_CRITICAL: [string, string] = ['#E7000B', '#FF6467']; // red-600 → red-400 (v4)
const BAR_DANGER: [string, string] = ['#FF6900', '#FE9A00']; // orange-500 → amber-500 (v4)
const BAR_WARNING: [string, string] = ['#F0B100', '#FFB900']; // yellow-500 → amber-400 (v4)
const BAR_SAFE: [string, string] = ['#009966', '#FE9A00']; // emerald-600 → amber-500 (v4)

// Web ChampionshipPodium per-place card gradients — bg-gradient-to-b
// from-{slate-200/5|amber-950/30|orange-950/15} to-slate-900 (2-1-3 order).
const PODIUM_GRADIENTS: Array<[string, string]> = [
  ['rgba(202,213,226,0.05)', '#0F172B'], // 2nd — from-slate-200/5 (v4 #E2E8F0 → #CAD5E2)
  ['rgba(70,25,1,0.3)', '#0F172B'], // 1st — from-amber-950/30 (v4 #461901)
  ['rgba(67,20,7,0.15)', '#0F172B'], // 3rd — from-orange-950/15 (v4 #431407)
];
// Light mode: globals.css :299-341 REPLACES the dark from-* gradients —
// 2nd → white→#f8fafc→#f1f5f9, 1st → white→#fffdfa→#fef3c7, 3rd → white→#fff7ed→#ffedd5.
const PODIUM_GRADIENTS_LIGHT: Array<[string, string, string]> = [
  ['#FFFFFF', '#F8FAFC', '#F1F5F9'],
  ['#FFFFFF', '#FFFDF5', '#FEF3C7'],
  ['#FFFFFF', '#FFF7ED', '#FFEDD5'],
];
// Corner glow blobs — bg-slate-300/5, bg-amber-400/8, bg-orange-500/5 (~90px).
const PODIUM_GLOWS = ['rgba(202,213,226,0.05)', 'rgba(255,185,0,0.08)', 'rgba(255,105,0,0.05)'];

// ============================================================================
// Helpers
// ============================================================================

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** en-US thousands grouping — same output as the web's `.toLocaleString()`. */
function fmtNum(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** en-IN grouping (fmtINR) — same output as `toLocaleString('en-IN')`. */
function fmtINR(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

function numOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && isFinite(v) ? v : null;
}

function strOr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function fmtDate(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const d = new Date(v);
  return isFinite(d.getTime()) ? d.toLocaleDateString() : '';
}

/** Prize tier for a rank — same mapping as the server + web standings-table. */
function prizeForRank(rank: number): PrizeInfo | null {
  if (rank === 1) return CHAMPIONSHIP_PRIZE_TIERS[0] ?? null;
  if (rank <= 10) return CHAMPIONSHIP_PRIZE_TIERS[1] ?? null;
  if (rank <= 50) return CHAMPIONSHIP_PRIZE_TIERS[2] ?? null;
  if (rank <= 100) return CHAMPIONSHIP_PRIZE_TIERS[3] ?? null;
  return null;
}

/** Web prizeColorForRank: amber-300 / slate-200 / orange-300 / slate-400/600. */
function prizeColorForRank(rank: number): string {
  if (rank === 1) return V4.amber300; // text-amber-300
  if (rank <= 10) return V4.slate200; // text-slate-200
  if (rank <= 50) return V4.orange300; // text-orange-300
  if (rank <= 100) return V4.slate400; // text-slate-400
  return V4.slate600; // text-slate-600
}

/** Prize tier visuals for the Hall of Fame cards (web PRIZE_TIER_VISUAL):
 *  per-tier border/accent + bg (solid or gradient) + corner glow blob.
 *  `light` mirrors the globals.css html.light gradient REPLACEMENTS
 *  (globals.css lines 299-341 - the dark gradient stops become white ramps). */
function prizeVisualForCategory(
  category: string,
  light: boolean,
): {
  accent: string;
  border: string;
  bg: string;
  bgGradient?: [string, string, string];
  glow: string;
} {
  switch (category) {
    case 'RANK_1':
      return {
        accent: V4.amber300, // text-amber-300 (light → #B45309)
        border: 'rgba(255,185,0,0.5)', // border-amber-400/50 (v4 #FFB900)
        bg: light ? '#FEF3C7' : 'rgba(2,6,24,0.8)', // via-slate-950/80 base
        bgGradient: light
          ? ['#FFFFFF', '#FFFDF5', '#FEF3C7'] // html.light from-amber-950 replacement
          : ['rgba(70,25,1,0.3)', 'rgba(2,6,24,0.8)', 'rgba(70,32,1,0.2)'],
        glow: 'rgba(255,185,0,0.1)', // bg-amber-400/10
      };
    case 'RANK_2_10':
      return {
        accent: V4.slate200, // text-slate-200 (v4 #E2E8F0)
        border: 'rgba(202,213,226,0.3)', // border-slate-300/30 (v4 #CAD5E2)
        bg: light ? '#F1F5F9' : 'rgba(2,6,24,0.8)',
        bgGradient: light
          ? ['#FFFFFF', '#F8FAFC', '#F1F5F9'] // html.light from-slate-200/5 replacement
          : ['rgba(202,213,226,0.05)', 'rgba(2,6,24,0.8)', 'rgba(202,213,226,0.05)'],
        glow: 'rgba(202,213,226,0.05)', // bg-slate-300/5
      };
    case 'RANK_11_50':
      return {
        accent: V4.orange300, // text-orange-300 (light → #B45309)
        border: 'rgba(245,74,0,0.25)', // border-orange-600/25 (v4 #F54A00)
        bg: light ? '#FFEDD5' : 'rgba(2,6,24,0.8)',
        bgGradient: light
          ? ['#FFFFFF', '#FFF7ED', '#FFEDD5'] // html.light from-orange-950 replacement
          : ['rgba(67,20,7,0.15)', 'rgba(2,6,24,0.8)', 'rgba(124,45,18,0.1)'],
        glow: 'rgba(255,105,0,0.05)', // bg-orange-500/5 (v4 #FF6900)
      };
    default:
      return {
        accent: light ? '#0F172A' : V4.slate400, // text-slate-400 (light → #0f172a fw700)
        border: light ? '#FDE68A' : 'rgba(69,85,108,0.25)', // border-slate-600/25 (light: bg-slate-950 rule → #fde68a)
        bg: light ? '#FEF8EE' : 'rgba(2,6,24,0.8)', // bg-slate-950/80 (light → #fef8ee)
        glow: '', // web RANK_51_100 card has no glow
      };
  }
}

function matchCapWarning(played: number): {
  level: 'critical' | 'danger' | 'warning' | 'safe';
  color: string;
  bg: string;
  borderColor: string;
  label: string;
  barColors: [string, string];
} {
  // Clamp at 0 — the server stops incrementing at the 10,000 cap, but never
  // let a stale/over-cap value render a negative count. Colors mirror the web
  // player-status-card matchCapWarning (text-red-400/bg-red-500/10 etc.).
  const remaining = Math.max(0, MAX_GAMES - played);
  if (played >= 9900) {
    return {
      level: 'critical',
      color: V4.red400, // text-red-400
      bg: 'rgba(251,44,54,0.1)', // bg-red-500/10 (v4 #FB2C36)
      borderColor: 'rgba(251,44,54,0.3)', // border-red-500/30
      label: `CRITICAL — Only ${remaining} match${remaining !== 1 ? 'es' : ''} left!`,
      barColors: BAR_CRITICAL,
    };
  }
  if (played >= 9500) {
    return {
      level: 'danger',
      color: V4.orange400, // text-orange-400
      bg: 'rgba(255,105,0,0.1)', // bg-orange-500/10 (v4 #FF6900)
      borderColor: 'rgba(255,105,0,0.3)', // border-orange-500/30
      label: `DANGER — ${remaining} matches remaining`,
      barColors: BAR_DANGER,
    };
  }
  if (played >= 9000) {
    return {
      level: 'warning',
      color: V4.yellow400, // text-yellow-400
      bg: 'rgba(240,177,0,0.1)', // bg-yellow-500/10 (v4 #F0B100)
      borderColor: 'rgba(240,177,0,0.3)', // border-yellow-500/30
      label: `CAUTION — ${remaining} matches remaining`,
      barColors: BAR_WARNING,
    };
  }
  return {
    level: 'safe',
    color: V4.slate400, // text-slate-400
    bg: 'transparent',
    borderColor: 'transparent',
    label: `${fmtNum(remaining)} Championship matches remaining this year`,
    barColors: BAR_SAFE,
  };
}

/** Heading suffix for Regional/National scopes — display names, not codes. */
function scopeHeadingSuffix(scope: Scope, region: string, country: string): string {
  if (scope === 'REGIONAL' && region !== 'ALL') {
    const r = STANDINGS_REGIONS.find((x) => x.code === region);
    const name = (r?.name ?? region).replace(/\s*\([A-Z_]+\)$/, '');
    return ` · ${name}`;
  }
  if (scope === 'NATIONAL' && country !== 'ALL') {
    return ` · ${countryName(country)}`;
  }
  return '';
}

// ── Normalizers (defensive parsing of server JSON) ──────────────────────────

function normalizePrize(v: unknown): PrizeInfo | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.chipsReward !== 'number' || typeof o.crownTitle !== 'string') return null;
  return { chipsReward: o.chipsReward, crownTitle: o.crownTitle };
}

function normalizeEntry(e: unknown): ApiEntry | null {
  if (typeof e !== 'object' || e === null) return null;
  const o = e as Record<string, unknown>;
  const country = strOr(o.country);
  const bankedChips = numOr(o.bankedChips, 0);
  const gamesPlayed = numOr(o.gamesPlayed, 0);
  return {
    rank: numOr(o.rank, 0),
    userTag: strOr(o.userTag),
    name: strOr(o.name),
    country,
    region: strOr(o.region) || regionOf(country),
    bankedChips,
    level: numOr(o.level, 0),
    clanTag: strOr(o.clanTag),
    gamesPlayed,
    createdAt: strOr(o.createdAt),
    isPlayer: o.isPlayer === true,
    prize: normalizePrize(o.prize),
    efficiency: numOr(o.efficiency, gamesPlayed > 0 ? Math.round(bankedChips / gamesPlayed) : 0),
    flag: strOr(o.flag) || countryFlag(country),
  };
}

function normalizeClan(e: unknown): ClanEntry | null {
  if (typeof e !== 'object' || e === null) return null;
  const o = e as Record<string, unknown>;
  const totalChips = numOr(o.totalChips, 0);
  const count = numOr(o.count, 0);
  return {
    rank: numOr(o.rank, 0),
    tag: strOr(o.tag),
    name: strOr(o.name),
    totalChips,
    count,
    topChips: numOr(o.topChips, 0),
    topName: strOr(o.topName),
    topCountry: strOr(o.topCountry),
    topTag: strOr(o.topTag),
    topLevel: numOr(o.topLevel, 0),
    avgChips: numOr(o.avgChips, count > 0 ? Math.round(totalChips / count) : 0),
  };
}

function normalizePlayerStatus(v: unknown): PlayerStatus | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.rank !== 'number') return null;
  return {
    rank: o.rank,
    bankedChips: numOr(o.bankedChips, 0),
    gamesPlayed: numOr(o.gamesPlayed, 0),
    efficiency: numOr(o.efficiency, 0),
    prize: normalizePrize(o.prize),
    gapAbove: numOrNull(o.gapAbove),
    gapBelow: numOrNull(o.gapBelow),
    aboveName: strOrNull(o.aboveName),
    belowName: strOrNull(o.belowName),
  };
}

function normalizeMyClanStatus(v: unknown): MyClanStatus | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.tag !== 'string' || typeof o.rank !== 'number') return null;
  return {
    rank: o.rank,
    tag: o.tag,
    name: strOr(o.name) || o.tag,
    totalChips: numOr(o.totalChips, 0),
  };
}

function normalizeArchives(v: unknown): ArchiveEntry[] {
  const raw = Array.isArray(v) ? v : [];
  const out: ArchiveEntry[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    out.push({
      year: numOr(o.year, 0),
      title: strOr(o.title),
      status: strOr(o.status),
      winnerTag: strOrNull(o.winnerTag),
      winnerName: strOrNull(o.winnerName),
      winnerCountry: strOrNull(o.winnerCountry),
      winnerClanTag: strOrNull(o.winnerClanTag),
      winnerChips: numOrNull(o.winnerChips),
      totalParticipants: numOr(o.totalParticipants, 0),
      topClanTag: strOrNull(o.topClanTag),
      topClanName: strOrNull(o.topClanName),
      payoutsProcessed: o.payoutsProcessed === true,
      finalizedAt: strOrNull(o.finalizedAt),
    });
  }
  return out;
}

// ============================================================================
// Sub-components
// ============================================================================

function useCountdown(target: Date) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const diff = Math.max(0, target.getTime() - now);
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff % 86_400_000) / 3_600_000),
    minutes: Math.floor((diff % 3_600_000) / 60_000),
    seconds: Math.floor((diff % 60_000) / 1000),
  };
}

/** Web `animate-pulse` standings loading state (spec Section 9: "Loading
 *  standings..." (pulse) — no spinner). */
function PulsingLabel({ label }: { label: string }) {
  const styles = useStyles(makeStyles);
  const opacity = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(opacity, { toValue: 0.35, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View style={{ opacity }}>
      <Text style={styles.standingsLoading}>{label}</Text>
    </Animated.View>
  );
}

/** Expand-row chevron — ChevronDown 12px slate-500, rotates 180° when the row
 *  is expanded (web `transition-transform rotate-180`). */
function RowChevron({ expanded }: { expanded: boolean }) {
  const spin = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(spin, {
      toValue: expanded ? 1 : 0,
      duration: 180,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [expanded, spin]);
  return (
    <Animated.View
      style={{
        transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
      }}
    >
      <ChevronDownIcon size={12} color={getThemeMode() === 'light' ? '#1E293B' : V4.slate500} />
    </Animated.View>
  );
}

/** Hero banner — Jan 1 payout countdown (web championships.tsx :377-407):
 *  badges row FIRST, then title, description, countdown. */
function CountdownHero() {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const cd = useCountdown(useMemo(() => nextYearFlipIST(), []));
  const cells: Array<{ v: number; l: string }> = [
    { v: cd.days, l: 'Days' },
    { v: cd.hours, l: 'Hours' },
    { v: cd.minutes, l: 'Mins' },
    { v: cd.seconds, l: 'Secs' },
  ];
  return (
    <View style={[styles.hero, light ? styles.heroLight : null]}>
      {/* bg-gradient-to-br from-amber-950/40 via-slate-900 to-bronze-dark/40
          (light: globals.css hero — white → #FFFDF5 → amber-100) */}
      <LinearGradient
        pointerEvents="none"
        colors={light ? ['#FFFFFF', '#FFFDF5', '#FEF3C7'] : ['rgba(70,25,1,0.4)', '#0F172B', 'rgba(56,41,21,0.4)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroGradient}
      />
      {/* Corner glow — bg-amber-500/10 w-72 blur-3xl top-right (web :379) */}
      <GlowBlob color="rgba(254,154,0,0.1)" size={256} style={styles.heroGlow} />
      {/* Badge row FIRST (web :380-389), then title below */}
      <View style={styles.heroBadges}>
        {/* html.light badge pills: bg-amber-500/15 → #fef3c7/#fcd34d text #92400e;
            emerald → #ecfdf5/#6ee7b7 text #047857; gold → amber family */}
        <View style={[styles.heroBadge, { borderColor: light ? '#FCD34D' : `${V4.amber500}66`, backgroundColor: light ? '#FEF3C7' : `${V4.amber500}26` }]}>
          <Text style={[styles.heroBadgeText, { color: light ? '#92400E' : V4.amber300 }]}>OFFICIAL 1-YEAR TOURNAMENT</Text>
        </View>
        <View style={[styles.heroBadge, styles.heroBadgeRow, { borderColor: light ? '#6EE7B7' : `${V4.emerald500}66`, backgroundColor: light ? '#ECFDF5' : `${V4.emerald500}26` }]}>
          <ActivityIcon size={10} color={light ? '#047857' : V4.emerald300} />
          <Text style={[styles.heroBadgeText, { color: light ? '#047857' : V4.emerald300 }]}>DB-BACKED REGISTRATION</Text>
        </View>
        <View style={[styles.heroBadge, styles.heroBadgeRow, { borderColor: light ? '#FCD34D' : `${V4.gold}66`, backgroundColor: light ? '#FEF3C7' : `${V4.gold}26` }]}>
          <SparklesIcon size={10} color={light ? '#B45309' : V4.goldBright} />
          <Text style={[styles.heroBadgeText, { color: light ? '#B45309' : V4.goldBright }]}>JAN 1 HALL OF FAME PAYOUT</Text>
        </View>
      </View>
      <Text style={styles.heroTitle}>{CURRENT_YEAR_LABEL} ANNUAL NAAGMONEY WORLD CHAMPIONSHIP</Text>
      <Text style={styles.heroDesc}>
        Join anytime during the year! Play up to 10,000 ranked games. When the year ends, the
        <Text style={styles.heroDescStrong}> top 100 registered players with the most banked chips </Text>
        share a massive chip prize pool and are permanently inducted into the Hall of Fame on January 1st — track your position across Global, Regional, National, and Clan standings!
      </Text>
      <View style={[styles.countdownBox, light ? styles.countdownBoxLight : null]}>
        {/* One row: timer + label left, payout date right (web :394-396) */}
        <View style={styles.countdownHeader}>
          <View style={styles.countdownLabelRow}>
            <TimerIcon size={12} color={light ? '#B45309' : V4.amber300} />
            <Text style={styles.countdownLabel}>YEAR-END FINALE & JAN 1 PAYOUT IN:</Text>
          </View>
          <Text style={styles.countdownDate}>Payout Date: Midnight UTC, 01 January 2027</Text>
        </View>
        <View style={styles.countdownGrid}>
          {cells.map((t) => (
            <View key={t.l} style={styles.countdownCell}>
              <Text style={styles.countdownValue}>{pad2(t.v)}</Text>
              <Text style={styles.countdownUnit}>{t.l}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

/** Top 3 podium (GLOBAL scope, no filters, no search) — order 2-1-3, web parity. */
function ChampionshipPodium({
  entries,
  onInspect,
}: {
  entries: ApiEntry[];
  /** Web parity: whole card opens the player's profile when wired. */
  onInspect?: (e: ApiEntry) => void;
}) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const top3 = entries.slice(0, 3);
  if (top3.length < 3) return null;
  const order = [top3[1], top3[0], top3[2]];
  const places = ['2ND', '1ST', '3RD'];
  const medals = ['🥈', '🥇', '🥉'];
  // Web ChampionshipPodium: accents slate-200 / amber-300 / orange-300;
  // borders slate-300/30 / amber-400/50 / orange-600/30; per-place bg
  // gradients to-slate-900 + corner glow blobs (PODIUM_GRADIENTS/GLOWS).
  // html.light: podium card borders come from the from-* gradient rules
  // (#94a3b8 / #f5a33e / #ea580c); accents follow the text-* remaps.
  const accents = light ? ['#0F172A', '#B45309', '#B45309'] : [V4.slate200, V4.amber300, V4.orange300];
  const borders = light ? ['#94A3B8', '#F5A33E', '#EA580C'] : ['rgba(202,213,226,0.3)', 'rgba(255,185,0,0.5)', 'rgba(245,74,0,0.3)'];
  return (
    <View style={styles.podiumRow}>
      {order.map((c, i) => (
        <Pressable
          key={c.userTag}
          disabled={!onInspect}
          onPress={onInspect ? () => onInspect(c) : undefined}
          accessibilityLabel={onInspect ? 'View profile' : undefined}
          style={({ pressed }) => [
            styles.podiumCell,
            { borderColor: borders[i] },
            onInspect && pressed ? styles.pressed : null,
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={light ? PODIUM_GRADIENTS_LIGHT[i] : PODIUM_GRADIENTS[i]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={[styles.fillGradient, { borderRadius: 16 }]}
          />
          <GlowBlob color={PODIUM_GLOWS[i]} size={90} style={styles.podiumGlow} />
          <Text style={styles.podiumMedal}>{medals[i]}</Text>
          <Text style={[styles.podiumPlace, { color: accents[i] }]}>{places[i]} PLACE</Text>
          <Text style={styles.podiumName} numberOfLines={1}>
            {c.flag} {c.name}
          </Text>
          <Text style={styles.podiumTag} numberOfLines={1}>
            {c.userTag}
            {c.clanTag ? ` · [${c.clanTag}]` : ''}
          </Text>
          <Text style={styles.podiumChips}>{fmtINR(c.bankedChips)}c</Text>
          <Text style={styles.podiumMeta}>
            {fmtNum(c.gamesPlayed)} games · {c.efficiency > 0 ? fmtINR(c.efficiency) : '—'} c/game
          </Text>
          <View style={styles.podiumHofPill}>
            <AwardIcon size={10} color={light ? '#B45309' : 'rgba(255,223,32,0.8)'} />
            <Text style={styles.podiumHofText}>HOF ELIGIBLE</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Gmail-style pagination (web ui/pagination.tsx) — icon-only prev/next
 *  chevrons (web `hidden sm:inline` labels; the app is mobile-only),
 *  jump-to-page input + a select-style per-page trigger that opens a picker. */
function PaginationBlock({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const styles = useStyles(makeStyles);
  const [pickerOpen, setPickerOpen] = useState(false);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);
  const [pageInput, setPageInput] = useState(String(safePage));
  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  function commitPageInput() {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) onPageChange(n);
    else setPageInput(String(safePage)); // reset to current page on invalid input
  }

  return (
    <View style={styles.pagWrap}>
      <View style={styles.pagLeft}>
        <Text style={styles.pagRange}>
          {total === 0 ? 'No items' : `Showing ${fmtNum(startItem)}–${fmtNum(endItem)} of ${fmtNum(total)}`}
        </Text>
        <Text style={styles.pagDiv}>|</Text>
        <Text style={styles.pagPerPage}>Per page</Text>
        <Pressable
          onPress={() => setPickerOpen(true)}
          accessibilityLabel={`Rows per page: ${pageSize}`}
          style={({ pressed }) => [styles.pagSizeTrigger, pressed && styles.pressed]}
        >
          <Text style={styles.pagSizeText}>{pageSize}</Text>
          <ChevronDownIcon size={10} color={theme.slate400} />
        </Pressable>
      </View>
      <View style={styles.pagRight}>
        <Pressable
          onPress={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          accessibilityLabel="Previous page"
          style={({ pressed }) => [styles.pagNav, safePage <= 1 ? styles.pagDisabled : null, pressed && styles.pressed]}
        >
          <ChevronLeftIcon size={12} color={theme.slate300} />
        </Pressable>
        <View style={styles.pagPageRow}>
          <Text style={styles.pagPerPage}>Page</Text>
          <TextInput
            style={styles.pagInput}
            value={pageInput}
            onChangeText={(t) => setPageInput(t.replace(/[^0-9]/g, ''))}
            onBlur={commitPageInput}
            onSubmitEditing={commitPageInput}
            keyboardType="number-pad"
            returnKeyType="done"
            accessibilityLabel="Jump to page"
          />
          <Text style={styles.pagPerPage}>of</Text>
          <Text style={styles.pagTotal}>{fmtNum(totalPages)}</Text>
        </View>
        <Pressable
          onPress={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          accessibilityLabel="Next page"
          style={({ pressed }) => [styles.pagNav, safePage >= totalPages ? styles.pagDisabled : null, pressed && styles.pressed]}
        >
          <ChevronRightIcon size={12} color={theme.slate300} />
        </Pressable>
      </View>
      {/* Page-size select (web pagination.tsx:73-84 <select>) — Modal picker. */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.pagPickerBackdrop} onPress={() => setPickerOpen(false)}>
          <View style={styles.pagPicker} onStartShouldSetResponder={() => true}>
            {PAGE_SIZES.map((opt) => (
              <Pressable
                key={opt}
                onPress={() => {
                  setPickerOpen(false);
                  if (opt !== pageSize) {
                    playSfx('click');
                    haptic('tickOn');
                    onPageSizeChange(opt);
                  }
                }}
                style={({ pressed }) => [styles.pagPickerRow, pressed && styles.pressed]}
                accessibilityLabel={`${opt} rows per page`}
              >
                <Text style={styles.pagPickerText}>{opt} per page</Text>
                {opt === pageSize ? <CheckIcon size={12} color={theme.amber300} /> : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Searchable country picker (web NATIONAL <select>: All Countries + 197 ISO). */
function CountryPickerModal({
  visible,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selected: string;
  onSelect: (code: string) => void;
  onClose: () => void;
}) {
  const styles = useStyles(makeStyles);
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const results = q
    ? COUNTRY_OPTIONS.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q))
    : COUNTRY_OPTIONS;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.cpmWrap}>
        <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>SELECT COUNTRY</MicroLabel>
        <TextInput
          style={styles.cpmSearch}
          placeholder="Search country..."
          placeholderTextColor={theme.slate600}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoCapitalize="none"
        />
        <FlatList
          data={results}
          keyExtractor={(c) => c.code}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.cpmRow, pressed && styles.pressed, selected === item.code ? styles.cpmRowSelected : null]}
              onPress={() => {
                onSelect(item.code);
                setSearch('');
                onClose();
              }}
            >
              <Text style={styles.cpmFlag}>{item.flag}</Text>
              <Text style={styles.cpmName} numberOfLines={1}>
                {item.name}
              </Text>
              {selected === item.code ? <Text style={styles.cpmCheck}>✓</Text> : null}
            </Pressable>
          )}
          ListEmptyComponent={<EmptyState title="No countries match your search" />}
        />
        <GhostButton label="CLOSE" onPress={onClose} />
      </View>
    </Modal>
  );
}

// ============================================================================
// Panel
// ============================================================================

export function ChampionshipsPanel({ onInspectPlayer }: { onInspectPlayer?: (tag: string) => void }) {
  const styles = useStyles(makeStyles);
  const { player } = useAuth();
  const isAdmin = player?.role === 'admin';
  // Web player-status-card grid: grid-cols-1 md:grid-cols-2 — the wallet/status
  // cells STACK below md (768px), go side-by-side from md up (globals layout).
  const { width: winW, height: winH } = useWindowDimensions();
  const stackDossier = winW < 768;
  // html.light keeps the register CTA gradient amber-500→yellow-400 and remaps
  // text-slate-950 → #0f172a (globals.css:362-373); dark stays slate-950.
  const light = getThemeMode() === 'light';
  const ctaText = light ? '#0F172A' : '#020617';

  // ── Scope + filters (web parity) ──────────────────────────────────────────
  const [scope, setScope] = useState<Scope>('GLOBAL');
  const [region, setRegion] = useState('ALL');
  const [country, setCountry] = useState('ALL');
  const [rankFilter, setRankFilter] = useState<RankFilter>('all');
  const [search, setSearch] = useState('');
  // Debounced search — the standings API is server-side; without this we fire
  // one request per keystroke (web parity: 300ms).
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // ── Pagination — player view (limit/offset) ───────────────────────────────
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  // ── Pagination — clan view (independent from player view, web parity) ─────
  const [clanPage, setClanPage] = useState(1);
  const [clanPageSize, setClanPageSize] = useState(25);
  const [clanTotal, setClanTotal] = useState(0);

  // ── Board data ────────────────────────────────────────────────────────────
  const [entries, setEntries] = useState<ApiEntry[]>([]);
  const [clanEntries, setClanEntries] = useState<ClanEntry[]>([]);
  const [hasRealData, setHasRealData] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus | null>(null);
  const [myClanStatus, setMyClanStatus] = useState<MyClanStatus | null>(null);

  // ── Registration (GET /register on mount + POST, web parity) ──────────────
  const [registered, setRegistered] = useState(false);
  const [regChecked, setRegChecked] = useState(false);
  const [gamesPlayed, setGamesPlayed] = useState(0);
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [archives, setArchives] = useState<ArchiveEntry[] | null>(null);

  // ── Find Me / Find My Clan / UI state ─────────────────────────────────────
  const [findMeHighlight, setFindMeHighlight] = useState(false);
  const [findMeResult, setFindMeResult] = useState<FindMeResult | null>(null);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [expandedClan, setExpandedClan] = useState<string | null>(null);
  // Archives collapsible (web PastChampionships useState(false) — default collapsed).
  const [archivesOpen, setArchivesOpen] = useState(false);
  const [notice, setNotice] = useState<PanelNotice | null>(null);

  // Debounced search (web parity — 300ms).
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  // Reset to page 1 when scope/filters change; clan page resets on search.
  useEffect(() => {
    setPage(1);
  }, [scope, region, country, rankFilter, debouncedSearch]);
  useEffect(() => {
    setClanPage(1);
  }, [debouncedSearch]);

  // Auto-clear the inline notice (web toast parity).
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  // Auto-clear the Find Me row highlight after 3s (web parity).
  useEffect(() => {
    if (!findMeHighlight) return;
    const id = setTimeout(() => setFindMeHighlight(false), 3000);
    return () => clearTimeout(id);
  }, [findMeHighlight]);

  // ── GET /api/championship/register — status + gamesPlayed (web parity) ────
  const fetchRegisterStatus = useCallback(async () => {
    try {
      const reg = await apiJson<RegisterStatusResponse>('/api/championship/register');
      setRegistered(reg.registered === true);
      setGamesPlayed(numOr(reg.gamesPlayed, 0));
    } catch {
      // 401 (guest) or transient failure — treated as unregistered, exactly
      // like the web (regRes not ok → regChecked only).
    } finally {
      setRegChecked(true);
    }
  }, []);

  // ── GET /api/championship/archives (key names verified server-side) ───────
  const fetchArchives = useCallback(async () => {
    try {
      const arc = await apiJson<ArchivesResponse>('/api/championship/archives');
      setArchives(normalizeArchives(arc.archives));
    } catch {
      // The web hides the archives section on failure; native shows the
      // (already existing) empty state instead.
      setArchives([]);
    }
  }, []);

  // ── Player standings — GET /standings with scope/region/country/rankFilter/
  //    search/limit/offset. Response key: `entries` (+ total, hasRealData,
  //    playerStatus). Scope values are lowercase per the server contract.
  const fetchStandings = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params: string[] = [`scope=${SCOPE_QUERY[scope]}`];
        if (scope === 'REGIONAL' && region !== 'ALL') params.push(`region=${encodeURIComponent(region)}`);
        if (scope === 'NATIONAL' && country !== 'ALL') params.push(`country=${encodeURIComponent(country)}`);
        if (rankFilter !== 'all') params.push(`rankFilter=${rankFilter}`);
        if (debouncedSearch.trim()) params.push(`search=${encodeURIComponent(debouncedSearch.trim())}`);
        params.push(`limit=${pageSize}`, `offset=${(page - 1) * pageSize}`);
        const data = await apiJson<StandingsApiResponse>(`/api/championship/standings?${params.join('&')}`);
        setHasRealData(data.hasRealData === true);
        setPlayerStatus(normalizePlayerStatus(data.playerStatus));
        setEntries(
          (Array.isArray(data.entries) ? data.entries : [])
            .map((e) => normalizeEntry(e))
            .filter((e): e is ApiEntry => e !== null),
        );
        if (typeof data.total === 'number') setTotal(data.total);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scope, region, country, rankFilter, debouncedSearch, page, pageSize],
  );

  // ── Clan standings — GET /standings?clanView=true (+search/limit/offset).
  //    Response key: `entries` (+ total, hasRealData, myClanStatus).
  const fetchClans = useCallback(async () => {
    try {
      const params: string[] = ['clanView=true'];
      if (debouncedSearch.trim()) params.push(`search=${encodeURIComponent(debouncedSearch.trim())}`);
      params.push(`limit=${clanPageSize}`, `offset=${(clanPage - 1) * clanPageSize}`);
      const data = await apiJson<StandingsApiResponse>(`/api/championship/standings?${params.join('&')}`);
      setClanEntries(
        (Array.isArray(data.entries) ? data.entries : [])
          .map((e) => normalizeClan(e))
          .filter((e): e is ClanEntry => e !== null),
      );
      if (data.hasRealData === true) setHasRealData(true);
      if (typeof data.total === 'number') setClanTotal(data.total);
      setMyClanStatus(normalizeMyClanStatus(data.myClanStatus));
    } catch {
      /* silent — clan fetch failures never block the board (web parity) */
    }
  }, [debouncedSearch, clanPage, clanPageSize]);

  // Mount: registration status + archives (web parity parallel loads).
  useEffect(() => {
    void fetchRegisterStatus();
    void fetchArchives();
  }, [fetchRegisterStatus, fetchArchives]);

  // Player standings: refetch when scope/filters/page/pageSize change.
  useEffect(() => {
    if (scope === 'CLAN') return;
    void fetchStandings();
  }, [scope, fetchStandings]);

  // Clan standings: fetched on mount (first page) and whenever the clan
  // search/page/pageSize change — keeps myClanStatus live for the CLAN tab.
  useEffect(() => {
    void fetchClans();
  }, [fetchClans]);

  // ── Display entries: real data or empty (web parity) ──────────────────────
  const displayEntries = useMemo<ApiEntry[]>(() => {
    if (hasRealData) return entries;
    return [];
  }, [hasRealData, entries]);

  // ── My Championship Summary (playerStatus, page-neighbor fallback) ────────
  const mySummary = useMemo<PlayerStatus | null>(() => {
    if (!registered || !player) return null;
    if (playerStatus) return playerStatus;
    const me = displayEntries.find((c) => c.isPlayer);
    if (!me) return null;
    const idx = displayEntries.indexOf(me);
    const above = idx > 0 ? displayEntries[idx - 1] : null;
    const below = idx < displayEntries.length - 1 ? displayEntries[idx + 1] : null;
    return {
      rank: me.rank,
      bankedChips: me.bankedChips,
      gamesPlayed: me.gamesPlayed,
      efficiency: me.efficiency,
      prize: me.prize,
      gapAbove: above ? above.bankedChips - me.bankedChips : null,
      gapBelow: below ? me.bankedChips - below.bankedChips : null,
      aboveName: above?.name ?? null,
      belowName: below?.name ?? null,
    };
  }, [registered, player, playerStatus, displayEntries]);

  // Signed out — web championships.tsx:290 returns the _panel-primitives
  // NotSignedIn card (panel + slate-500 "Not signed in."). Same idea inline:
  // the native primitives don't export NotSignedIn.
  if (!player) {
    return (
      <View style={styles.notSignedIn}>
        <Text style={styles.notSignedInText}>Not signed in.</Text>
      </View>
    );
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  function handleScopeChange(s: Scope) {
    if (s === scope) return;
    haptic('tickOn');
    playSfx('click');
    setScope(s);
    setRegion('ALL');
    setCountry('ALL');
    setRankFilter('all');
    setSearch('');
    setFindMeResult(null);
    setExpandedRow(null);
    setExpandedClan(null);
  }

  async function handleRegister() {
    if (registered) {
      setNotice({ msg: `You are already registered for the ${CURRENT_YEAR_LABEL} Championship — play games to climb ranks!`, tone: 'info' });
      return;
    }
    setRegBusy(true);
    setRegError(null);
    playSfx('click');
    try {
      const data = await apiJson<RegisterPostResponse>('/api/championship/register', { method: 'POST' });
      setRegistered(true);
      setGamesPlayed(numOr(data.gamesPlayed, 0));
      haptic('cash');
      playSfx('cash');
      setNotice({ msg: `🏆 REGISTERED FOR THE ${CURRENT_YEAR_LABEL} ANNUAL NAAGMONEY WORLD CHAMPIONSHIP! Match limit: 10,000 — good luck!`, tone: 'success' });
      void fetchStandings(true);
      void fetchClans();
    } catch (e) {
      if (e instanceof ApiError) {
        const payloadMsg = (e.payload as { error?: string } | null)?.error;
        // Web :311 fallback when the body has no `error` field.
        setRegError(payloadMsg || `Registration failed (server error ${e.status}).`);
      } else {
        setRegError('Network error during registration. Check your connection and try again.');
      }
    } finally {
      setRegBusy(false);
    }
  }

  function handleFindMe() {
    setFindMeResult(null);
    if (scope === 'CLAN') {
      setNotice({ msg: 'Find Me tracks your personal rank — switch to Global, Regional, or National tabs.', tone: 'info' });
      return;
    }
    if (!registered || !player) {
      setNotice({ msg: 'Register for the championship first!', tone: 'error' });
      return;
    }
    const me = displayEntries.find((c) => c.isPlayer);
    if (me) {
      // Row is on the current page — highlight it (native stands in for the
      // web's scrollIntoView, since the outer shell owns the scroll).
      setFindMeHighlight(true);
      setNotice({ msg: 'Found you in the standings!', tone: 'success' });
    } else if (playerStatus) {
      // Registered players outside the visible page still get their real
      // rank from the server's playerStatus (web parity).
      setFindMeResult({
        rank: playerStatus.rank,
        bankedChips: playerStatus.bankedChips,
        gamesPlayed: playerStatus.gamesPlayed,
        prize: playerStatus.prize,
      });
      setNotice({ msg: `You're ranked #${playerStatus.rank} globally — your row isn't in the current view.`, tone: 'info' });
    } else {
      setNotice({ msg: 'Could not find your championship entry.', tone: 'error' });
    }
  }

  /** Jump to the clan page containing the player's clan (web parity). */
  function handleFindMyClan() {
    if (!myClanStatus) return;
    const targetPage = Math.floor((myClanStatus.rank - 1) / clanPageSize) + 1;
    setClanPage(targetPage);
  }

  // ── Profile inspection (web inspectEntry / inspectClanTop parity) ─────────
  // The dossier modal refetches the full profile from the tag — only it is
  // needed here (web passes name/rank/chips for the inspector's rank chip;
  // the native dossier derives them server-side).
  function inspectEntry(e: ApiEntry) {
    onInspectPlayer?.(e.userTag);
  }
  function inspectClanTop(c: ClanEntry) {
    if (!c.topTag) return;
    onInspectPlayer?.(c.topTag);
  }

  const retry = () => {
    setError(null);
    setRegError(null);
    setArchives(null);
    void fetchRegisterStatus();
    void fetchArchives();
    void fetchStandings();
    void fetchClans();
  };

  // ── Row renderers ─────────────────────────────────────────────────────────

  const renderPlayerRow = (c: ApiEntry) => {
    const isMe = c.isPlayer;
    const prize = c.prize ?? prizeForRank(c.rank);
    const expanded = expandedRow === c.userTag;
    return (
      <View
        key={`${c.userTag}-${c.rank}`}
        style={[
          styles.standRow,
          isMe ? styles.standRowMe : null,
          isMe && findMeHighlight ? styles.standRowHighlight : null,
        ]}
      >
        <Pressable style={styles.standRowMain} onPress={() => setExpandedRow(expanded ? null : c.userTag)}>
          <Text style={styles.rankCell}>{MEDALS[c.rank] ?? `#${c.rank}`}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.flagText}>{c.flag}</Text>
              <Text style={styles.name} numberOfLines={1}>
                {c.name}
              </Text>
              {isMe ? (
                <View style={styles.youBadge}>
                  <Text style={styles.youBadgeText}>YOU</Text>
                </View>
              ) : null}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.chips}>{fmtINR(c.bankedChips)}c</Text>
          </View>
          <RowChevron expanded={expanded} />
        </Pressable>
        {expanded ? (
          <View style={styles.expandBox}>
            <View style={styles.expandLine}>
              <Text style={styles.subText} numberOfLines={1}>
                {c.userTag}
                {c.clanTag ? ` · [${c.clanTag}]` : ''}
              </Text>
              <Text style={styles.subText}>
                {c.flag} {c.country}
              </Text>
            </View>
            <View style={styles.expandLine}>
              {/* Web :588 — label regular, value mono text-slate-300 */}
              <Text style={styles.subText}>
                Games: <Text style={styles.expandValue}>{fmtNum(c.gamesPlayed)}</Text>
              </Text>
              <Text style={styles.subText}>
                c/game: <Text style={styles.expandEff}>{c.efficiency > 0 ? fmtINR(c.efficiency) : '—'}</Text>
              </Text>
            </View>
            <View style={styles.expandLine}>
              {prize ? (
                <Text style={[styles.expandPrize, { color: prizeColorForRank(c.rank) }]} numberOfLines={1}>
                  +{fmtINR(prize.chipsReward)}c · {prize.crownTitle}
                </Text>
              ) : (
                <Text style={styles.subText}>— Outside Top 100</Text>
              )}
              {onInspectPlayer && !isMe ? (
                <Pressable
                  onPress={() => inspectEntry(c)}
                  accessibilityLabel="View profile"
                  style={({ pressed }) => [styles.inspectBtn, pressed && styles.pressed]}
                >
                  <EyeIcon size={10} color={theme.bronze} />
                  <Text style={styles.inspectBtnText}>Profile</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const renderClanRow = (c: ClanEntry) => {
    const expanded = expandedClan === c.tag;
    return (
      <View key={c.tag} style={styles.standRow}>
        <Pressable style={styles.standRowMain} onPress={() => setExpandedClan(expanded ? null : c.tag)}>
          <Text style={styles.rankCell}>{MEDALS[c.rank] ?? `#${c.rank}`}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            {/* Web :294 — collapsed clan row shows "[TAG]" only */}
            <Text style={styles.name} numberOfLines={1}>
              [{c.tag}]
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.chips}>{fmtINR(c.totalChips)}c</Text>
          </View>
          <RowChevron expanded={expanded} />
        </Pressable>
        {expanded ? (
          <View style={styles.expandBox}>
            <View style={styles.expandLine}>
              <Text style={styles.subText}>Members: {c.count}</Text>
              <Text style={styles.subText}>Avg: {fmtINR(c.avgChips)}c</Text>
            </View>
            <View style={styles.expandLine}>
              <Text style={styles.subText} numberOfLines={1}>
                Top: {countryFlag(c.topCountry)} {c.topName} · {fmtINR(c.topChips)}c
              </Text>
              {onInspectPlayer && c.topTag ? (
                <Pressable
                  onPress={() => inspectClanTop(c)}
                  accessibilityLabel="View top member profile"
                  style={({ pressed }) => [styles.inspectBtn, pressed && styles.pressed]}
                >
                  <EyeIcon size={10} color={theme.bronze} />
                  <Text style={styles.inspectBtnText}>Profile</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  // ── Tab renderers ─────────────────────────────────────────────────────────

  // Clan empty state (web :259-260): Users icon 32px slate-600 over regular
  // 12px slate-500 copy — replaces the shared EmptyState primitive.
  const clanEmptyCard = (
    <View style={styles.clanEmpty}>
      <UsersIcon size={32} color={V4.slate600} />
      <Text style={styles.boardEmpty}>No clan data available yet. Clans appear here once members register for the championship.</Text>
    </View>
  );

const renderStandings = () => (
    <>
      {/* Toolbar — ONE bg-slate-950 p-1 rounded-xl border-slate-800/60 strip:
          scope tabs + (ml-auto) search + Find Me / Find My Clan (web :417-443). */}
      <View style={styles.toolbar}>
        {SCOPE_TABS.map((s) => {
          const active = scope === s.id;
          const ScopeTabIcon = SCOPE_TAB_ICONS[s.id];
          return (
            <Pressable
              key={s.id}
              onPress={() => handleScopeChange(s.id)}
              accessibilityLabel={`Scope: ${s.label}`}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.scopeBtn,
                active ? styles.scopeBtnActive : null,
                pressed && styles.pressed,
              ]}
            >
              <ScopeTabIcon size={14} color={active ? theme.amber300 : theme.slate500} />
              <Text style={[styles.scopeText, active ? styles.scopeTextActive : null]}>{s.label}</Text>
            </Pressable>
          );
        })}
        <View style={styles.toolbarRight}>
          <View style={styles.searchFieldWrap}>
            <SearchIcon size={12} color={light ? '#1E293B' : V4.slate500} style={styles.searchFieldIcon} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder={scope === 'CLAN' ? 'Search clan name/tag' : 'Search player/tag/clan'}
              placeholderTextColor={V4.slate600}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {/* ✕ clear INSIDE the input container (web :427 absolute right) */}
            {search ? (
              <Pressable style={styles.searchClearBtn} onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="Clear search">
                <XIcon size={12} color={theme.slate500} />
              </Pressable>
            ) : null}
          </View>
          {scope !== 'CLAN' ? (
            <Pressable style={({ pressed }) => [styles.findBtn, pressed && styles.pressed]} onPress={handleFindMe}>
              <View style={styles.findBtnRow}>
                <CrosshairIcon size={12} color={theme.amber300} />
                <Text style={styles.findBtnText}>Find Me</Text>
              </View>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleFindMyClan}
              disabled={!myClanStatus}
              accessibilityLabel={myClanStatus ? `Jump to your clan (rank #${myClanStatus.rank})` : 'You are not in a clan — join or create a clan first'}
              style={({ pressed }) => [styles.findBtn, !myClanStatus ? styles.findBtnDisabled : null, pressed && styles.pressed]}
            >
              <View style={styles.findBtnRow}>
                <CrosshairIcon size={12} color={myClanStatus ? theme.amber300 : theme.mutedForeground} />
                <Text style={[styles.findBtnText, !myClanStatus ? styles.findBtnTextDisabled : null]} numberOfLines={1}>
                  {myClanStatus ? `Find My Clan #${myClanStatus.rank}` : 'Find My Clan'}
                </Text>
              </View>
            </Pressable>
          )}
        </View>
      </View>

      {/* Filters row (player scopes only — web parity) */}
      {scope !== 'CLAN' ? (
        <View style={{ gap: 8 }}>
          {scope === 'REGIONAL' ? (
            <View style={styles.pillWrap}>
              {STANDINGS_REGIONS.map((r) => {
                const active = region === r.code;
                return (
                  <Pressable
                    key={r.code}
                    onPress={() => {
                      if (region !== r.code) {
                        haptic('tickOn');
                        playSfx('click');
                        setRegion(r.code);
                      }
                    }}
                    style={({ pressed }) => [styles.filterPill, active ? styles.filterPillActive : null, pressed && styles.pressed]}
                  >
                    <Text style={[styles.filterPillText, active ? styles.filterPillTextActive : null]} numberOfLines={1}>
                      {r.flag} {r.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {scope === 'NATIONAL' ? (
            <View style={styles.countryRow}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>COUNTRY</MicroLabel>
              <Pressable
                onPress={() => setCountryPickerOpen(true)}
                style={({ pressed }) => [styles.countryTrigger, pressed && styles.pressed]}
              >
                <Text style={styles.countryTriggerText} numberOfLines={1}>
                  {country === 'ALL' ? '🌐 All Countries' : `${countryFlag(country)} ${countryName(country)}`}
                </Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.pillWrap}>
            <Text style={styles.rankLabel}>Rank:</Text>
            {RANK_FILTERS.map((f) => {
              const active = rankFilter === f.id;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => {
                    if (rankFilter !== f.id) {
                      haptic('tickOn');
                      playSfx('click');
                      setRankFilter(f.id);
                    }
                  }}
                  style={({ pressed }) => [styles.filterPill, active ? styles.filterPillActive : null, pressed && styles.pressed]}
                >
                  <Text style={[styles.filterPillText, active ? styles.filterPillTextActive : null]}>{f.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Find Me result card ("Your Global Position" — web parity) */}
      {findMeResult ? (
        <Panel style={{ borderColor: `${theme.warning}4D`, backgroundColor: 'rgba(69,26,3,0.15)', gap: 8 }}>
          <Row
            left={
              <View style={styles.titleRow}>
                <CrosshairIcon size={12} color={theme.amber300} />
                <Text style={styles.findResultTitle}>Your Global Position</Text>
              </View>
            }
            right={
              <Pressable onPress={() => setFindMeResult(null)} hitSlop={10} accessibilityLabel="Close">
                <Text style={styles.findResultClose}>✕</Text>
              </Pressable>
            }
          />
          <View style={styles.findResultGrid}>
            <View style={styles.findResultCell}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>GLOBAL RANK</MicroLabel>
              <Text style={styles.findResultValue}>#{findMeResult.rank}</Text>
            </View>
            <View style={styles.findResultCell}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>WALLET CHIPS</MicroLabel>
              {/* Web :476 — no leading "+" on the chips value */}
              <Text style={[styles.findResultValue, { color: theme.emerald400 }]}>{fmtINR(findMeResult.bankedChips)}c</Text>
            </View>
            <View style={styles.findResultCell}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>PROJECTED PRIZE</MicroLabel>
              <Text style={[styles.findResultPrize, { color: prizeColorForRank(findMeResult.rank) }]}>
                {findMeResult.prize ? `+${fmtINR(findMeResult.prize.chipsReward)}c` : '— Outside Top 100'}
              </Text>
            </View>
            <View style={styles.findResultCell}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>GAMES PLAYED</MicroLabel>
              {/* Web :478 — text-slate-300 */}
              <Text style={[styles.findResultValue, styles.findResultGames]}>{fmtNum(findMeResult.gamesPlayed)}</Text>
            </View>
          </View>
        </Panel>
      ) : null}

      {scope === 'CLAN' ? (
        /* ═══ CLAN RANKINGS (clanView=true) ═══ */
        <View style={{ gap: 10 }}>
          <Row
            left={
              <View style={styles.titleRow}>
                {/* Web :491 Users w-4 (16px) on the clan heading */}
                <UsersIcon size={16} color={theme.info} />
                <Text style={[styles.boardTitle, styles.boardTitleLg]}>Clan Championship Rankings</Text>
              </View>
            }
            right={
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                {myClanStatus ? (
                  <Pressable
                    onPress={handleFindMyClan}
                    style={({ pressed }) => [styles.findBtn, pressed && styles.pressed]}
                  >
                    <View style={styles.findBtnRow}>
                      <CrosshairIcon size={12} color={theme.amber300} />
                      <Text style={styles.findBtnText}>Find My Clan #{myClanStatus.rank}</Text>
                    </View>
                  </Pressable>
                ) : null}
                {/* Web :503 — "N clans" text-[11px] font-mono */}
                <Text style={[styles.boardCount, styles.boardCountLg]}>
                  {clanTotal} clan{clanTotal !== 1 ? 's' : ''}
                </Text>
              </View>
            }
          />
          {myClanStatus ? (
            <Panel style={{ borderColor: `${theme.warning}4D`, backgroundColor: 'rgba(69,26,3,0.15)', gap: 4 }}>
              <Row
                left={
                  <View style={styles.titleRow}>
                    <CrosshairIcon size={12} color={theme.amber300} />
                    <Text style={styles.myClanTitle} numberOfLines={1}>
                      Your Clan: [{myClanStatus.tag}] {myClanStatus.name}
                    </Text>
                  </View>
                }
                right={
                  <Text style={styles.myClanMeta}>
                    <Text style={styles.myClanMetaLabel}>Rank: </Text>
                    <Text style={styles.myClanRank}>#{myClanStatus.rank}</Text>
                    {/* Web :514 — separator dot text-slate-600 */}
                    <Text style={styles.myClanDot}> · </Text>
                    <Text style={styles.myClanMetaLabel}>Total: </Text>
                    <Text style={styles.myClanTotal}>{fmtNum(myClanStatus.totalChips)}c</Text>
                  </Text>
                }
              />
            </Panel>
          ) : null}
          <View style={styles.boardBox}>
            {!hasRealData && !isAdmin ? (
              clanEmptyCard
            ) : clanEntries.length === 0 ? (
              clanEmptyCard
            ) : (
              <ScrollView
                style={{ maxHeight: winH * 0.6 }}
                contentContainerStyle={styles.listScrollContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
              >
                {clanEntries.map((c, i) => (
                  <View key={c.tag} style={[styles.rowWrap, i > 0 ? styles.rowWrapDivider : null]}>
                    {renderClanRow(c)}
                  </View>
                ))}
              </ScrollView>
            )}
            {/* Pagination INSIDE the board shell (web :648-656), border-t join */}
            <PaginationBlock
              page={clanPage}
              pageSize={clanPageSize}
              total={clanTotal}
              onPageChange={setClanPage}
              onPageSizeChange={(size) => {
                setClanPageSize(size);
                setClanPage(1);
              }}
            />
          </View>
        </View>
      ) : (
        /* ═══ PLAYER STANDINGS (global / regional / national) ═══ */
        <View style={{ gap: 12 }}>
          {/* Top 3 podium FIRST (web :484 — podium renders ABOVE the heading) */}
          {scope === 'GLOBAL' && rankFilter === 'all' && !search.trim() ? (
            <ChampionshipPodium entries={displayEntries} onInspect={inspectEntry} />
          ) : null}
          <Row
            style={{ gap: 8 }}
            left={
              <Text style={styles.boardTitle}>
                {CURRENT_YEAR_LABEL} Championship Standings{scopeHeadingSuffix(scope, region, country)}
              </Text>
            }
            right={
              <Text style={styles.boardCount}>
                {displayEntries.length} contender{displayEntries.length !== 1 ? 's' : ''}
              </Text>
            }
          />
          <View style={styles.boardBox}>
            {loading ? <PulsingLabel label="Loading standings..." /> : null}
            {!loading && displayEntries.length === 0 ? (
              /* Web :560 — p-6 text-xs text-slate-500 (regular, not white bold) */
              <Text style={styles.boardEmpty}>
                {!hasRealData
                  ? 'No championship contenders yet. Register and play to appear in the standings!'
                  : 'No contenders match the current filters.'}
              </Text>
            ) : null}
            {!loading && displayEntries.length > 0 ? (
              /* Web ol: max-h-[60vh] overflow-y-auto va-scroll + divide-y divide-slate-900 */
              <ScrollView
                style={{ maxHeight: winH * 0.6 }}
                contentContainerStyle={styles.listScrollContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
              >
                {displayEntries.map((c, i) => (
                  <View key={c.userTag + c.rank} style={[styles.rowWrap, i > 0 ? styles.rowWrapDivider : null]}>
                    {renderPlayerRow(c)}
                  </View>
                ))}
              </ScrollView>
            ) : null}
            {/* Pagination INSIDE the board shell (web :648-656), border-t join */}
            <PaginationBlock
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </View>
        </View>
      )}

      <CountryPickerModal
        visible={countryPickerOpen}
        selected={country}
        onSelect={(code) => {
          setCountry(code);
          setCountryPickerOpen(false);
        }}
        onClose={() => setCountryPickerOpen(false)}
      />
    </>
  );

  const renderSeason = () => {
    const warning = matchCapWarning(gamesPlayed);
    return (
      <>
        {/* ═══ MY CHAMPIONSHIP SUMMARY (playerStatus prize card, web parity) ═══
            Web :98 — border-amber-500/20 + gradient from-amber-950/15 to-slate-950/60 */}
        {mySummary ? (
          <View style={styles.summaryCard}>
            <LinearGradient
              pointerEvents="none"
              colors={light ? ['#FFFFFF', '#FFFDF5', '#FEF3C7'] : ['rgba(70,25,1,0.15)', 'rgba(2,6,24,0.6)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.fillGradient, { borderRadius: 16 }]}
            />
            <View style={styles.summaryHeadRow}>
            <Row
              style={{ gap: 6 }}
              left={
                <View style={styles.titleRow}>
                  {/* Web :100 Trophy w-3.5 (14px) */}
                  <TrophyIcon size={14} color={V4.amber400} />
                  <Text style={styles.seasonTitle}>My Championship Summary</Text>
                </View>
              }
              right={
                <View style={styles.globalPill}>
                  <Text style={styles.globalPillText}>Global Ranking</Text>
                </View>
              }
            />
            </View>
            <View style={styles.summaryGrid}>
              <View style={styles.summaryCell}>
                <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>PROJECTED RANK</MicroLabel>
                <Text style={styles.summaryValueGold}>#{mySummary.rank}</Text>
                <Text style={styles.summaryHint}>{mySummary.rank <= 100 ? 'HOF Eligible' : 'Outside Top 100'}</Text>
              </View>
              <View style={styles.summaryCell}>
                <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>PROJECTED PRIZE</MicroLabel>
                {mySummary.prize ? (
                  <>
                    <Text style={styles.summaryValueGreen}>+{fmtINR(mySummary.prize.chipsReward)}c</Text>
                    <Text style={styles.summaryHint} numberOfLines={1}>
                      {mySummary.prize.crownTitle}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.summaryValueMuted}>— None</Text>
                )}
              </View>
              <View style={styles.summaryCell}>
                <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>AVG CHIPS / GAME</MicroLabel>
                <Text style={styles.summaryValueInfo}>{mySummary.efficiency > 0 ? fmtINR(mySummary.efficiency) : '—'}</Text>
                <Text style={styles.summaryHint}>{fmtNum(gamesPlayed)} games played</Text>
              </View>
              {mySummary.gapAbove !== null && mySummary.aboveName ? (
                <View style={[styles.summaryCell, styles.summaryCellAhead]}>
                  <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>▲ PLAYER AHEAD</MicroLabel>
                  <Text style={styles.summaryValue} numberOfLines={1}>
                    {mySummary.aboveName}
                  </Text>
                  <Text style={styles.summaryGapAbove}>+{fmtINR(mySummary.gapAbove)} chips ahead</Text>
                </View>
              ) : (
                <View style={[styles.summaryCell, styles.summaryCellFirst]}>
                  {/* Web :126/:128 — "▲ POSITION" + "Nobody ahead of you" third line */}
                  <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>▲ POSITION</MicroLabel>
                  <Text style={styles.summaryValueGold}>👑 You're #1!</Text>
                  <Text style={styles.summaryHint}>Nobody ahead of you</Text>
                </View>
              )}
              {mySummary.gapBelow !== null && mySummary.belowName ? (
                <View style={[styles.summaryCell, styles.summaryCellBehind]}>
                  <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>▼ PLAYER BEHIND</MicroLabel>
                  <Text style={styles.summaryValue} numberOfLines={1}>
                    {mySummary.belowName}
                  </Text>
                  <Text style={styles.summaryGapBelow}>{mySummary.gapBelow} chips behind you</Text>
                </View>
              ) : (
                <View style={styles.summaryCell}>
                  <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>▼ PLAYER BEHIND</MicroLabel>
                  <Text style={styles.summaryValueMuted}>—</Text>
                  <Text style={styles.summaryHint}>Last in standings</Text>
                </View>
              )}
            </View>
          </View>
        ) : null}

        {/* ═══ PLAYER DOSSIER — matches limit progress + wallet/status/join ═══ */}
        <View style={styles.dossierShell}>
          <View style={styles.dossierHeadRow}>
          <Row
            style={{ gap: 6 }}
            left={
              <View style={styles.titleRow}>
                {/* Web :151 Swords w-3.5 (14px) */}
                <SwordsIcon size={14} color={V4.info} />
                <Text style={styles.seasonTitle}>Matches Limit Progress:</Text>
              </View>
            }
            right={<Text style={styles.limitCount}>{fmtNum(gamesPlayed)} / 10,000 Played</Text>}
          />
          </View>
          <View style={styles.limitTrack}>
            <LinearGradient
              style={[styles.limitFill, { width: `${Math.min(100, (gamesPlayed / MAX_GAMES) * 100)}%` }]}
              colors={warning.barColors}
            />
          </View>
          {warning.level !== 'safe' ? (
            <View style={[styles.limitWarn, { borderColor: warning.borderColor, backgroundColor: warning.bg }]}>
              <Text style={[styles.limitWarnText, { color: warning.color }]}>{warning.label}</Text>
            </View>
          ) : (
            <Text style={styles.limitSafe}>{warning.label}</Text>
          )}
          <View style={[styles.dossierGrid, stackDossier && styles.dossierGridStacked]}>
            <View style={[styles.dossierCell, stackDossier && styles.dossierCellStacked]}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>COMPETING WALLET CHIPS</MicroLabel>
              <Text style={styles.dossierChips}>{fmtINR(numOr(player?.bankedChips, 0))} Chips</Text>
              <Text style={styles.summaryHint}>Max chips at year-end decides rank!</Text>
            </View>
            <View style={[styles.dossierCell, stackDossier && styles.dossierCellStacked]}>
              <MicroLabel style={{ color: V4.slate500, lineHeight: 24 }}>STATUS</MicroLabel>
              <Text style={styles.dossierStatus}>
                {registered ? `✅ Registered & Active in ${CURRENT_YEAR_LABEL} Championship` : 'Free Entry | Join Anytime'}
              </Text>
            </View>
            {/* Web :172-174 — the CTA sits inside a THIRD bordered cell
                (rounded-xl border-slate-800 bg-slate-900/60 p-2 flex center). */}
            <View style={[styles.dossierCell, styles.ctaCell, stackDossier && styles.dossierCellStacked]}>
            <GradientCTA
              icon={<TrophyIcon size={14} color={registered ? V4.slate500 : ctaText} />}
              label={registered ? 'REGISTERED' : `JOIN ${CURRENT_YEAR_LABEL} CHAMPIONSHIP NOW`}
              // Web: unregistered bg-gradient-to-r from-amber-500 to-yellow-400
              // (v4 #FE9A00 → #FDC700; NO html.light remap — fixed hexes);
              // registered bg-slate-800 → light #f8fafc.
              colors={registered ? [light ? '#F8FAFC' : V4.slate800, light ? '#F8FAFC' : V4.slate800] : [V4.amber500, V4.yellow400]}
              textColor={registered ? V4.slate500 : ctaText}
              radius={14}
              fontSize={11}
              fontWeight="900"
              disabled={registered || regBusy}
              busy={regBusy}
              style={[styles.ctaStretch, registered ? styles.ctaRegistered : null]}
              onPress={() => void handleRegister()}
            />
            </View>
          </View>
        </View>

        {/* ═══ PRIZE TIERS — Jan 1st payout + Hall of Fame (web parity) ═══ */}
        <View style={styles.tiersSection}>
          <Row
            left={
              <View style={styles.titleRow}>
                {/* Web :181 Gift w-4 (16px) + text-sm font-black heading */}
                <GiftIcon size={16} color={V4.amber400} />
                <Text style={[styles.seasonTitle, styles.tiersHeading]}>Jan 1st Payout & Hall of Fame Tiers</Text>
              </View>
            }
            right={<Text style={styles.tiersHint}>Awarded automatically on 01 January</Text>}
          />
          {CHAMPIONSHIP_PRIZE_TIERS.map((tier) => {
            const vis = prizeVisualForCategory(tier.category, getThemeMode() === 'light');
            return (
              <Panel key={tier.category} style={{ borderColor: vis.border, backgroundColor: vis.bg, gap: 0, overflow: 'hidden' }}>
                {vis.bgGradient ? (
                  <LinearGradient
                    pointerEvents="none"
                    colors={vis.bgGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.fillGradient, { borderRadius: theme.radius }]}
                  />
                ) : null}
                {vis.glow ? <GlowBlob color={vis.glow} size={96} style={styles.tierGlow} /> : null}
                <View style={{ marginBottom: 4 }}>
                <Row
                  left={<Text style={[styles.tierBadge, { color: vis.accent }]}>{tier.badge}</Text>}
                  right={
                    <View style={[styles.spotsPill, { borderColor: vis.border }]}>
                      <Text style={[styles.spotsText, { color: vis.accent }]}>{PRIZE_SPOTS[tier.category] ?? ''}</Text>
                    </View>
                  }
                />
                </View>
                <Text style={styles.tierTitle}>{tier.title}</Text>
                <Text style={styles.tierChips}>+{fmtINR(tier.chipsReward)} CHIPS</Text>
                <Text style={styles.tierLine}>
                  Crown Title: <Text style={styles.tierCrown}>{yearizePrizeTitle(tier.crownTitle, championshipYear())}</Text>
                </Text>
                <View style={styles.tierLineRow}>
                  <SparklesIcon size={10} color={V4.amber400} />
                  <Text style={styles.tierItemLine}>{tier.itemReward}</Text>
                </View>
                {tier.hallOfFameInduction ? (
                  <View style={styles.tierLineRow}>
                    <AwardIcon size={10} color={V4.yellow300} />
                    <Text style={styles.tierHof}>Permanent Hall of Fame Inscription</Text>
                  </View>
                ) : null}
              </Panel>
            );
          })}
        </View>
      </>
    );
  };

  const renderArchives = () => (
    // Web PastChampionships (:195) renders NOTHING while archives has no rows —
    // no loading spinner, no empty state. Same gate here.
    <>
      {archives !== null && archives.length > 0 ? (
        // Collapsed-by-default header button inside a rounded-2xl
        // border-slate-800 bg-slate-950/60 shell.
        <View style={styles.archShell}>
          <Pressable
            style={({ pressed }) => [styles.archHeaderRow, pressed && styles.pressed]}
            onPress={() => setArchivesOpen((v) => !v)}
            accessibilityLabel={archivesOpen ? 'Collapse past championship archives' : 'Expand past championship archives'}
          >
            <View style={styles.archHeaderLeft}>
              {/* Web :200 History w-4 (16px) */}
              <HistoryIcon size={16} color={theme.slate400} />
              <Text style={styles.archHeader}>Past Championship Archives</Text>
            </View>
            <View style={styles.archHeaderRight}>
              <Text style={styles.archCount}>{archives.length} completed</Text>
              {archivesOpen ? (
                <ChevronUpIcon size={12} color={theme.slate500} />
              ) : (
                <ChevronDownIcon size={12} color={getThemeMode() === 'light' ? '#1E293B' : V4.slate500} />
              )}
            </View>
          </Pressable>
          {archivesOpen ? (
            <View style={styles.archList}>
              {archives.map((a) => (
            <View key={`${a.year}-${a.title}`} style={styles.archRow}>
              <Text style={styles.archYear}>{a.year}</Text>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.archTitle} numberOfLines={1}>
                  {a.title}
                </Text>
                <Text style={styles.archMeta}>
                  {fmtNum(a.totalParticipants)} participants
                  {a.payoutsProcessed ? <Text style={styles.archPayoutOk}> · Payouts Complete</Text> : null}
                  {a.finalizedAt ? ` · Finalized ${fmtDate(a.finalizedAt)}` : ''}
                </Text>
              </View>
              {a.winnerName ? (
                <View style={styles.archWinnerBox}>
                  <Text style={styles.archLabel}>Winner</Text>
                  <Text style={styles.archWinnerName} numberOfLines={1}>
                    🥇 {countryFlag(a.winnerCountry ?? '')} {a.winnerName}
                  </Text>
                  <Text style={styles.archWinnerChips}>{a.winnerChips ? `${fmtINR(a.winnerChips)}c` : '—c'}</Text>
                </View>
              ) : null}
              {a.topClanName ? (
                <View style={styles.archWinnerBox}>
                  <Text style={styles.archLabel}>Top Clan</Text>
                  <Text style={styles.archTopClan} numberOfLines={1}>
                    {a.topClanName}
                  </Text>
                </View>
              ) : null}
            </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  );

  return (
    // Web :374 panel root card: relative rounded-2xl border-slate-800/80
    // bg-slate-900/60 shadow-md p-2.5 overflow-hidden + amber GlowBlob.
    // LIVE-DOM 2026-11-24: root = 390w, p 10, radius 16 — full-bleed container.
    <View style={styles.panelRoot}>
      <GlowBlob color="rgba(254,154,0,0.1)" size={256} style={styles.panelGlow} />
      {/* WEB-PARITY SINGLE PAGE (web championships.tsx order):
          hero → archives → player status + prize tiers → standings.
          The previous native tab split (STANDINGS|MY SEASON|ARCHIVES) is gone. */}

      {/* Inline notice — web toast parity (auto-clears) */}
      {notice ? (
        <Text
          style={[
            styles.notice,
            notice.tone === 'error' ? { color: theme.danger } : notice.tone === 'success' ? { color: theme.success } : { color: theme.goldBright },
          ]}
        >
          {notice.msg}
        </Text>
      ) : null}

      {error ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.error}>{error}</Text>
          <GhostButton label="RETRY" onPress={retry} style={styles.retryBtn} />
        </View>
      ) : null}
      {regError ? <Text style={styles.error}>{regError}</Text> : null}

      {/* 1. Hero banner + Jan 1 payout countdown */}
      <CountdownHero />

      {/* 2. Past championship archives */}
      {renderArchives()}

      {/* 3. Player status + prize tiers (web :413 — nothing until the register
          check completes; regChecked flips true once GET /register resolves) */}
      {regChecked ? renderSeason() : null}

      {/* 4. Standings table */}
      {renderStandings()}
    </View>
  );
}

// ============================================================================
// Styles — theme-reactive factory (useStyles(makeStyles) rebuilds on theme
// flips). Web-true slate palette: slate-950 → slate950/cardAlt, slate-900 →
// slate900/card, slate-800 → border, amber-300 → amber300 (light: #B45309),
// emerald-400 → emerald400 for chip values, bronze → bronze, mono for numbers.
// ============================================================================

function makeStyles() {
  // html.light remaps (globals.css) — values below are the LIVE-DOM measured
  // rendered colors of the championship panel in light mode (2026-11-24).
  const light = getThemeMode() === 'light';
  // Light-mode remap values (globals.css html.light) — read only when light.
  const L = {
    ink: '#0F172A', // text-white / text-slate-100/200/400 → #0f172a fw700
    ink2: '#1E293B', // text-slate-300/500 → #1e293b (500: fw700)
    gold: '#B45309', // text-amber/yellow/orange-* → #b45309 fw700
    emerald: '#047857', // text-emerald-* → #047857 fw700
    red: '#B91C1C', // text-red-* → #b91c1c fw800
    info: '#0369A1',
    white: '#FFFFFF', // bg-slate-900/60 surfaces → #ffffff + #fde68a border
    ivory: '#FEF8EE', // bg-slate-950 surfaces → #fef8ee
    amberBc: '#FDE68A', // border-slate-800/700/900 → #fde68a
    heroBc: '#F5A33E', // hero gradient border
    badgeAmberBg: '#FEF3C7',
    badgeAmberBc: '#FCD34D',
    badgeAmberText: '#92400E',
    badgeEmBg: '#ECFDF5',
    badgeEmBc: '#6EE7B7',
    activeBg: '#FEF3C7', // bg-amber-500/10-20 pills → #fef3c7
    activeBc: '#F59E0B',
    trackBg: '#E2E8F0',
    trackBc: '#CBD5E1',
    inputBc: '#CBD5E1',
  } as const;

  return StyleSheet.create({
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  error: { color: theme.danger, fontSize: 12 },
  retryBtn: { alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10 },
  notice: { fontSize: 12, fontWeight: '700', lineHeight: 17 },

  // Signed-out card (web _panel-primitives NotSignedIn: rounded-2xl
  // border-slate-800/80 bg-slate-900/60 p-8 text-center, text-sm slate-400)
  notSignedIn: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light ? L.amberBc : 'rgba(29,41,61,0.8)',
    backgroundColor: light ? L.white : 'rgba(15,23,43,0.6)',
    padding: 32,
    alignItems: 'center',
  },
  notSignedInText: { color: light ? L.ink : V4.slate400, fontSize: 14, fontWeight: light ? '700' : '400', lineHeight: 20 },

  // Panel root card (web :374 relative rounded-2xl border-slate-800/80
  // bg-slate-900/60 shadow-md p-2.5 overflow-hidden + amber GlowBlob)
  panelRoot: {
    borderRadius: 16, // rounded-2xl
    borderWidth: 1,
    borderColor: light ? L.amberBc : 'rgba(29,41,61,0.8)',
    backgroundColor: light ? L.white : 'rgba(15,23,43,0.6)',
    padding: 10, // p-2.5
    overflow: 'hidden',
  },
  panelGlow: { top: -48, right: -48 }, // web :375 -top-12 -right-12 w-64 h-64

  // Hero (web championships.tsx: rounded-2xl border-amber-500/30 p-2.5;
  // bg = gradient from-amber-950/40 via-slate-900 to-bronze-dark/40).
  // A5 rhythm: badges → title 8, title → desc 6, desc → countdown 12.
  hero: {
    borderWidth: 1,
    borderColor: `${V4.amber500}4D`, // border-amber-500/30 (v4 #FE9A00)
    borderRadius: 16, // rounded-2xl
    padding: 10, // p-2.5
    marginBottom: 12, // web :378 mb-3
    overflow: 'hidden',
  },
  heroLight: { borderColor: '#F5A33E' }, // web light hero border
  heroGlow: { top: -48, right: -48 }, // web :379 -top-12 -right-12 w-64 bg-amber-500/10
  heroGradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16 },
  heroBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }, // gap-1.5 mb-2
  heroBadge: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 2 }, // rounded px-2 py-0.5
  heroBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, // inline-flex items-center gap-1
  // web strut: text-[10px] leading-[15px] — pill renders 21px tall
  heroBadgeText: { fontSize: 10, fontWeight: '700', letterSpacing: 1, lineHeight: 15, fontFamily: monoFamily('700'), textTransform: 'uppercase' },
  heroTitle: { color: light ? L.ink : '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: -0.45, lineHeight: 28, marginBottom: 6 }, // text-lg font-black tracking-tight leading-7
  heroDesc: { color: light ? L.ink2 : V4.slate300, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 17.875, marginBottom: 12 }, // text-slate-300 (light: #1e293b fw700 → wraps 6 lines)
  heroDescStrong: { color: light ? L.gold : V4.amber300, fontWeight: '700' }, // text-amber-300 (light: #b45309)
  // web :393 mt-3 p-2.5 rounded-xl bg-slate-950/70 border-amber-500/30
  countdownBox: {
    backgroundColor: 'rgba(2,6,24,0.7)', // bg-slate-950/70 (v4 #020618)
    borderWidth: 1,
    borderColor: `${V4.amber500}4D`,
    borderRadius: 14, // rounded-xl (site scale: xl = 14)
    padding: 10, // p-2.5
  },
  // Web light bg-amber-950 → #fffbeb, border falls back to the light slate-800
  countdownBoxLight: { backgroundColor: '#FEF8EE', borderColor: '#FCD34D' }, // bg-slate-950/70 → #fef8ee + border-slate-800 → #fcd34d?? measured #fcd34d on this box
  countdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6, // web :394 mb-1.5
  },
  countdownLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, // inline-flex gap-1
  countdownLabel: { color: light ? L.gold : V4.amber300, fontSize: 10, fontWeight: '700', letterSpacing: 1, lineHeight: 15, fontFamily: monoFamily('700'), textTransform: 'uppercase' },
  countdownDate: { color: light ? L.ink2 : V4.slate500, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') },
  countdownGrid: { flexDirection: 'row', gap: 6 }, // gap-1.5
  countdownCell: {
    flex: 1,
    backgroundColor: light ? L.white : V4.slate900, // bg-slate-900 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    borderRadius: 10, // rounded-lg (site scale: lg = 10)
    alignItems: 'center',
    paddingVertical: 6, // py-1.5
    gap: 2,
  },
  countdownValue: { color: light ? L.gold : V4.amber400, fontSize: 18, fontWeight: '900', lineHeight: 28, fontFamily: monoFamily('900'), fontVariant: ['tabular-nums'] }, // text-lg font-black font-mono leading-7
  countdownUnit: { color: light ? L.ink2 : V4.slate500, fontSize: 9, fontWeight: light ? '700' : '400', lineHeight: 13.5, textTransform: 'uppercase', fontFamily: monoFamily('400') }, // text-[9px] font-mono text-slate-500

  // Toolbar (web :417-443 — ONE bg-slate-950 p-1 rounded-xl border-slate-800/60
  // strip; tabs wrap + search/find group ml-auto on the same strip)
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    backgroundColor: light ? L.ivory : V4.slate950, // bg-slate-950 (light → #fef8ee)
    padding: 4, // p-1
    borderRadius: 14, // rounded-xl (site scale: xl = 14)
    borderWidth: 1,
    borderColor: light ? L.amberBc : 'rgba(29,41,61,0.6)', // border-slate-800/60
    marginBottom: 16, // web :417 mb-4
  },
  toolbarRight: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' }, // ml-auto flex
  scopeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6, // gap-1.5
    paddingHorizontal: 12, // px-3
    paddingVertical: 6, // py-1.5
    borderRadius: 10, // rounded-lg (site scale: lg = 10)
    borderWidth: 1,
    borderColor: 'transparent',
  },
  scopeBtnActive: light ? { backgroundColor: L.activeBg, borderColor: L.activeBc } : { backgroundColor: `${V4.amber500}33`, borderColor: `${V4.amber500}66` },
  scopeText: { color: light ? L.ink2 : V4.slate500, fontSize: 12, fontWeight: '700', lineHeight: 16 }, // text-xs font-bold
  scopeTextActive: { color: light ? L.gold : V4.amber300 }, // text-amber-300
  searchFieldWrap: { justifyContent: 'center' },
  searchFieldIcon: { position: 'absolute', left: 8 }, // web Search absolute left-2
  searchInput: {
    width: 112, // web mobile w-28 = 112px
    backgroundColor: light ? L.white : V4.slate900, // bg-slate-900 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    borderRadius: 10, // rounded-lg = 10
    paddingLeft: 28, // pl-7 (12px icon @ left-2 + gutter)
    paddingRight: 28, // pr-7 (✕ clear button inside the field)
    paddingVertical: 6, // py-1.5
    lineHeight: 16.5,
    color: light ? L.ink : '#FFFFFF',
    fontSize: 11, // text-[11px]
    fontFamily: monoFamily('400'), // font-mono
  },
  searchClearBtn: { position: 'absolute', right: 6, top: 0, bottom: 0, justifyContent: 'center' }, // web :427 absolute right-1.5
  findBtn: {
    borderWidth: 1,
    borderColor: light ? L.badgeAmberBc : `${V4.amber500}4D`, // border-amber-500/30 (light: bg-amber-500/10 rule → #fcd34d)
    backgroundColor: light ? L.activeBg : `${V4.amber500}1A`, // bg-amber-500/10
    borderRadius: 10, // rounded-lg = 10
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 6, // py-1.5
    maxWidth: 190,
  },
  findBtnDisabled: { opacity: 0.4 },
  findBtnText: { color: light ? L.gold : V4.amber300, fontSize: 11, fontWeight: '700', lineHeight: 16.5 }, // text-amber-300 font-bold
  findBtnTextDisabled: { color: theme.mutedForeground },

  // Filters (web rank pills: rounded-full px-2.5 py-1 text-[11px] font-bold)
  pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 16 }, // gap-2 mb-4
  filterPill: {
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    backgroundColor: light ? L.ivory : V4.slate950, // bg-slate-950 (light → #fef8ee)
    borderRadius: 999, // rounded-full
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
  },
  filterPillActive: light ? { backgroundColor: L.activeBg, borderColor: L.activeBc } : { backgroundColor: `${V4.amber500}33`, borderColor: `${V4.amber500}66` },
  filterPillText: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: '700', lineHeight: 16.5 }, // text-[11px] font-bold text-slate-500
  filterPillTextActive: { color: light ? L.gold : V4.amber300 }, // text-amber-300
  rankLabel: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', fontFamily: monoFamily('400'), lineHeight: 16.5 }, // text-[11px] font-mono text-slate-500 (sm:ml-auto NOT applied at 390)
  countryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  countryTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.slate950, // bg-slate-950
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 6, // rounded-md
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 6, // py-1.5
  },
  countryTriggerText: { color: theme.foreground, fontSize: 12, fontWeight: '500' }, // text-xs font-medium

  // Find Me result card (web: border-amber-500/30 bg-amber-950/15 rounded-xl)
  findResultTitle: { color: light ? L.gold : V4.amber300, fontSize: 12, fontWeight: '700', lineHeight: 16 }, // text-amber-300
  findResultClose: { color: light ? L.ink2 : V4.slate500, fontWeight: light ? '700' : '400', fontSize: 12 }, // text-slate-500
  findResultGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, // gap-3
  findResultCell: { flexGrow: 1, flexBasis: '45%', gap: 2 },
  findResultValue: { color: light ? L.ink : '#FFFFFF', fontSize: 14, fontWeight: '700', lineHeight: 20, fontFamily: monoFamily('700') }, // text-sm font-bold font-mono
  findResultGames: { color: light ? L.ink2 : V4.slate300 }, // text-slate-300
  findResultPrize: { fontSize: 12, fontWeight: '700', fontFamily: monoFamily('700') }, // text-xs font-bold

  // Board (web: rounded-2xl border-slate-800/60 bg-slate-950/80)
  boardHeadRow: { marginBottom: 12 }, // web :536 mb-3
  boardTitle: { color: light ? L.ink : '#FFFFFF', fontSize: 12, fontWeight: '700', flex: 1, flexShrink: 1, lineHeight: 16 }, // text-xs font-bold text-white leading-4
  boardTitleLg: { fontSize: 14 }, // clan h3: text-sm
  boardCount: { color: light ? L.ink2 : V4.slate500, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // text-[10px] font-mono text-slate-500
  boardCountLg: { fontSize: 11 }, // web :503 clan count text-[11px]
  boardEmpty: { color: light ? L.ink2 : V4.slate500, fontSize: 12, fontWeight: light ? '700' : '400', lineHeight: 18, textAlign: 'center', paddingVertical: 24, paddingHorizontal: 12 }, // web :560 p-6 text-xs text-slate-500
  clanEmpty: { alignItems: 'center', gap: 8, paddingVertical: 24, paddingHorizontal: 12 }, // web :259 Users w-8 + p-6
  // Web ol max-h-[60vh] overflow-y-auto va-scroll — 60% of the window height
  // (passed inline from useWindowDimensions), inner scroll (nestedScrollEnabled).
  // divide-y dividers ride the row wrappers.
  listScrollContent: { paddingBottom: 1 },
  rowWrap: {},
  rowWrapDivider: { borderTopWidth: 1, borderTopColor: light ? L.amberBc : V4.slate900 }, // divide-y divide-slate-900
  boardBox: {
    backgroundColor: light ? L.ivory : 'rgba(2,6,24,0.8)', // bg-slate-950/80 (light → #fef8ee)
    borderWidth: 1,
    borderColor: light ? L.amberBc : 'rgba(29,41,61,0.6)', // border-slate-800/60
    borderRadius: 16, // rounded-2xl
    overflow: 'hidden',
  },
  standRow: {
    backgroundColor: light ? L.white : 'rgba(15,23,43,0.6)', // bg-slate-900/60 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : 'rgba(29,41,61,0.5)', // border-slate-800/50
    borderRadius: 10, // rounded-lg = 10
    padding: 6, // p-1.5
    marginBottom: 4, // mb-1
  },
  standRowMe: light ? { backgroundColor: L.activeBg } : { backgroundColor: `${V4.amber500}1A` }, // bg-amber-500/10
  standRowHighlight: light ? { backgroundColor: L.activeBg, borderColor: L.activeBc } : { backgroundColor: `${V4.amber500}33`, borderColor: 'rgba(255,185,0,0.4)' },
  standRowMain: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // gap-1.5
  rankCell: { width: 28, color: light ? L.ink : V4.slate400, fontSize: 11, fontWeight: '700', lineHeight: 16.5, fontFamily: monoFamily('700') }, // text-slate-400 (light → #0f172a fw700)
  flagText: { fontSize: 12 },
  name: { color: light ? L.ink : '#FFFFFF', fontWeight: '700', fontSize: 11, lineHeight: 16.5, flexShrink: 1 }, // text-[11px] font-bold text-white
  youBadge: light ? { backgroundColor: '#F5A33E', borderWidth: 1, borderColor: '#D97706', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 } : { backgroundColor: V4.amber500, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 }, // bg-amber-500 (light: button rule → #f5a33e/#d97706)
  youBadgeText: { color: light ? L.ink : V4.slate950, fontSize: 9, fontWeight: '900' }, // text-slate-950 font-black
  chips: { color: light ? L.emerald : V4.emerald400, fontWeight: '700', fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('700'), fontVariant: ['tabular-nums'] }, // text-emerald-400 (light → #047857)
  subText: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5 }, // text-[11px] text-slate-500
  expandValue: { color: light ? L.ink2 : V4.slate300, fontWeight: light ? '700' : '400', fontFamily: monoFamily('400') }, // text-slate-300
  expandEff: { color: light ? L.info : V4.info, fontWeight: light ? '700' : '400', fontFamily: monoFamily('400') }, // text-info
  expandBox: {
    borderTopWidth: 1,
    borderTopColor: light ? L.amberBc : 'rgba(29,41,61,0.5)', // border-slate-800/50
    paddingTop: 6, // pt-1.5
    marginTop: 6, // mt-1.5
    paddingBottom: 2,
    gap: 4, // space-y-1
  },
  expandLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  expandPrize: { fontSize: 11, fontWeight: '700', lineHeight: 16.5, fontFamily: monoFamily('700'), flexShrink: 1, textAlign: 'right' }, // font-mono font-bold
  // "👁 Profile" inspect pills (web standings-table: bg-bronze/15 border-bronze/30 text-bronze)
  inspectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 6, // rounded-md
    borderWidth: 1,
    borderColor: `${light ? '#7A5F3A' : V4.bronze}4D`, // border-bronze/30
    backgroundColor: `${light ? '#7A5F3A' : V4.bronze}26`, // bg-bronze/15
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
  },
  inspectBtnText: { color: light ? '#7A5F3A' : V4.bronze, fontSize: 10, fontWeight: '700', lineHeight: 15 }, // text-bronze font-bold

  // Clan board (web: text-amber-300 title, mono rank/total)
  myClanTitle: { color: light ? L.gold : V4.amber300, fontSize: 12, fontWeight: '700', lineHeight: 16, flexShrink: 1 }, // text-amber-300
  myClanMeta: { fontSize: 12, color: light ? L.ink : V4.slate400, fontWeight: light ? '700' : '400', lineHeight: 16.5, fontFamily: monoFamily('400') }, // text-slate-400
  myClanMetaLabel: { color: light ? L.ink : V4.slate400 }, // text-slate-400
  myClanDot: { color: light ? '#334155' : V4.slate600 }, // text-slate-600 (light → #334155 fw600)
  myClanRank: { color: light ? L.gold : V4.amber300, fontWeight: '700', fontFamily: monoFamily('700') }, // text-amber-300 font-bold
  myClanTotal: { color: light ? L.emerald : V4.emerald400, fontWeight: '700', fontFamily: monoFamily('700') }, // text-emerald-400 font-bold

  // Podium (web: rounded-2xl p-3, medal text-3xl leading-9 mb-1, mono place/chips)
  podiumRow: { flexDirection: 'row', gap: 8, marginBottom: 8 }, // web mb-5=20 → 8 here (the parent gap-12 supplies the rest)
  podiumCell: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16, // rounded-2xl
    backgroundColor: light ? L.white : V4.slate900, // to-slate-900 gradient underlay
    alignItems: 'center',
    padding: 12, // p-3
    // web: the HOF pill is inline-flex inside a lh-24 block — its line box
    // leaves ~16.5px descender space below the pill before p-3 ends.
    paddingBottom: 28.5,
    overflow: 'hidden',
  },
  podiumGlow: { top: -24, right: -24 }, // web corner glow blob w-24 blur-2xl
  podiumMedal: { fontSize: 30, lineHeight: 36, marginBottom: 4 }, // text-3xl leading-9 mb-1
  podiumPlace: { fontSize: 11, fontWeight: '700', letterSpacing: 1.1, lineHeight: 16.5, fontFamily: monoFamily('700'), textTransform: 'uppercase' }, // text-[11px] font-mono font-bold tracking-widest (1.1px @11px)
  podiumName: { color: light ? L.ink : '#FFFFFF', fontSize: 12, fontWeight: '700', lineHeight: 16, marginTop: 4, maxWidth: '100%' }, // text-xs font-bold text-white mt-1
  podiumTag: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, marginTop: 2, fontFamily: monoFamily('400') }, // text-[11px] font-mono text-slate-500 mt-0.5
  podiumChips: { color: light ? L.emerald : V4.emerald400, fontSize: 14, fontWeight: '900', lineHeight: 20, fontFamily: monoFamily('900'), marginTop: 8 }, // text-sm font-black font-mono text-emerald-400 mt-2
  podiumMeta: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, marginTop: 2 }, // text-[11px] text-slate-500 mt-0.5
  podiumHofPill: {
    marginTop: 8, // mt-2
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2, // web :182 inline-flex gap-0.5 with Award icon
    backgroundColor: light ? L.activeBg : 'rgba(240,177,0,0.1)', // bg-yellow-500/10 (light → #fef3c7)
    borderWidth: 1,
    borderColor: light ? L.badgeAmberBc : 'rgba(240,177,0,0.2)', // border-yellow-500/20
    borderRadius: 999, // rounded-full
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
  },
  podiumHofText: { color: light ? L.gold : 'rgba(255,223,32,0.8)', fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, fontFamily: monoFamily('400') }, // text-yellow-300/80 (light → #b45309 fw700)

  // Pagination (web ui/pagination.tsx: px-4 py-2.5 border-t border-slate-800/60
  // bg-slate-950/40 — rendered INSIDE the board shell, border joins the list)
  pagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12, // gap-3
    borderTopWidth: 1,
    borderTopColor: light ? L.amberBc : 'rgba(29,41,61,0.6)', // border-slate-800/60
    backgroundColor: light ? L.ivory : 'rgba(2,6,24,0.4)', // bg-slate-950/40 (light → #fef8ee)
    paddingTop: 10, // py-2.5
    paddingBottom: 10,
    paddingHorizontal: 16, // px-4
  },
  pagLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }, // gap-3
  pagRight: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // gap-2
  pagRange: { color: light ? L.ink : V4.slate400, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // text-slate-400 (light → #0f172a fw700)
  pagDiv: { color: V4.slate700, fontSize: 10, lineHeight: 15 }, // text-slate-700
  pagPerPage: { color: light ? L.ink2 : V4.slate500, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 15 }, // font-bold uppercase tracking-wider text-slate-500 (0.5px @10px)
  // Page-size select trigger (web pagination.tsx:73-84 <select> — bordered box
  // + chevron opening the Modal picker below)
  pagSizeTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate700, // border-slate-700 (light → #fde68a)
    borderRadius: 4, // rounded
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
    backgroundColor: light ? L.white : V4.slate900, // bg-slate-900 (light → #ffffff)
  },
  pagSizeText: { color: light ? L.ink : '#FFFFFF', fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // select text-[10px] text-white (light → #0f172a fw700)
  pagPickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  pagPicker: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    overflow: 'hidden',
    minWidth: 180,
  },
  pagPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pagPickerText: { color: theme.foreground, fontSize: 12 },
  pagNav: {
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate700, // border-slate-700 (light → #fde68a)
    borderRadius: 10, // rounded-lg = 10
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pagDisabled: { opacity: 0.3 }, // disabled:opacity-30
  pagPageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // gap-1.5
  pagInput: {
    width: 40, // w-10
    backgroundColor: light ? L.white : V4.slate900, // bg-slate-900 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate700, // border-slate-700 (light → #fde68a)
    borderRadius: 4, // rounded
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
    color: light ? L.ink : '#FFFFFF',
    fontSize: 10, // text-[10px]
    fontWeight: light ? '700' : '400',
    lineHeight: 15,
    fontFamily: monoFamily('400'), // font-mono
    textAlign: 'center',
  },
  pagTotal: { color: light ? L.ink : '#FFFFFF', fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // font-mono text-white

  // MY SEASON — summary card (web player-status-card: p-2 rounded-xl cells;
  // :98 shell = border-amber-500/20 + gradient from-amber-950/15 to-slate-950/60)
  seasonTitle: { color: light ? L.ink : '#FFFFFF', fontSize: 12, fontWeight: '700', lineHeight: 16, flexShrink: 1 }, // text-xs font-bold text-white leading-4
  tiersHeading: { fontSize: 14, fontWeight: '900', lineHeight: 20 }, // web :181 text-sm font-black leading-5
  ctaRegistered: { opacity: 1 }, // registered = solid slate-800 (no gold-disabled dim)
  // Dossier shell (web :149 rounded-2xl border-slate-800 bg-slate-950/60 p-3 mb-3)
  dossierShell: {
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    backgroundColor: light ? L.ivory : 'rgba(2,6,24,0.6)', // bg-slate-950/60 (light → #fef8ee)
    borderRadius: 16, // rounded-2xl
    padding: 12, // p-3
    marginBottom: 12, // mb-3
    overflow: 'hidden',
  },
  dossierHeadRow: { marginBottom: 8 }, // web :150 mb-2
  summaryHeadRow: { marginBottom: 8 }, // web :99 mb-2
  globalPill: {
    backgroundColor: light ? L.activeBg : `${V4.amber500}1A`, // bg-amber-500/10 (light → #fef3c7)
    borderWidth: 1,
    borderColor: light ? L.badgeAmberBc : `${V4.amber500}4D`, // border-amber-500/30 (light → #fcd34d)
    borderRadius: 999, // rounded-full
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
  },
  globalPillText: { color: light ? L.gold : V4.amber300, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // text-[10px] font-mono text-amber-300
  // Summary shell (web :98 rounded-2xl border-amber-500/20 p-3 mb-3 +
  // gradient from-amber-950/15 to-slate-950/60)
  summaryCard: {
    borderWidth: 1,
    borderColor: light ? '#F5A33E' : `${V4.amber500}33`, // border-amber-500/20 (light: from-amber-950 rule → #f5a33e)
    borderRadius: 16, // rounded-2xl
    padding: 12, // p-3
    marginBottom: 12, // mb-3
    overflow: 'hidden',
  },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, // gap-2
  summaryCell: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: light ? L.white : 'rgba(15,23,43,0.6)', // bg-slate-900/60 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    borderRadius: 14, // rounded-xl (site scale: xl = 14)
    padding: 8, // p-2
  },
  summaryCellAhead: light ? { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' } : { borderColor: `${V4.red500}26`, backgroundColor: 'rgba(127,29,29,0.1)' }, // border-red-500/15 bg-red-950/10 (light → #fef2f2/#fca5a5)
  summaryCellFirst: light ? { borderColor: L.badgeAmberBc, backgroundColor: '#FFFBEF' } : { borderColor: `${V4.amber500}26`, backgroundColor: 'rgba(70,25,1,0.1)' }, // border-amber-500/15 (light → bg-amber-950 rule #fffbeb/#fcd34d)
  summaryCellBehind: light ? { borderColor: L.badgeEmBc, backgroundColor: L.badgeEmBg } : { borderColor: `${V4.emerald500}26`, backgroundColor: 'rgba(1,46,35,0.1)' }, // border-emerald-500/15 (light → #ecfdf5/#6ee7b7)
  summaryValue: { color: light ? L.ink : '#FFFFFF', fontSize: 11, fontWeight: '700', lineHeight: 16.5, marginTop: 4 }, // text-[11px] font-bold text-white mt-1
  summaryValueGold: { color: light ? L.gold : V4.amber300, fontSize: 16, fontWeight: '900', lineHeight: 24, marginTop: 4, fontFamily: monoFamily('900') }, // text-base font-black font-mono text-amber-300 mt-1
  summaryValueGreen: { color: light ? L.emerald : V4.emerald400, fontSize: 12, fontWeight: '700', lineHeight: 16, marginTop: 4 }, // text-xs font-bold text-emerald-400 mt-1
  summaryValueInfo: { color: light ? L.info : V4.info, fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 4, fontFamily: monoFamily('700') }, // text-sm font-bold font-mono text-info mt-1
  summaryValueMuted: { color: light ? L.ink2 : V4.slate500, fontSize: 12, fontWeight: '700', lineHeight: 16, marginTop: 4 }, // text-xs font-bold text-slate-500 mt-1
  summaryHint: { color: light ? L.ink2 : V4.slate500, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginTop: 2, fontFamily: monoFamily('400') }, // text-[10px] font-mono text-slate-500 mt-0.5
  summaryGapAbove: { color: light ? L.red : V4.red300, fontSize: 10, fontWeight: light ? '800' : '400', lineHeight: 15, marginTop: 2, fontFamily: monoFamily('400') }, // text-red-300 (light → #b91c1c fw800)
  summaryGapBelow: { color: light ? L.emerald : V4.emerald300, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginTop: 2, fontFamily: monoFamily('400') }, // text-emerald-300 (light → #047857 fw700)

  // MY SEASON — matches limit dossier (web: h-1.5 bar, rounded-lg warn pill)
  limitCount: { color: light ? L.ink2 : V4.slate300, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, fontFamily: monoFamily('400') }, // text-slate-300 (light → #1e293b fw700)
  limitTrack: {
    height: 6, // h-1.5
    backgroundColor: light ? L.trackBg : V4.slate900, // bg-slate-900 rounded-full (light → #e2e8f0)
    borderWidth: 1,
    borderColor: light ? L.trackBc : V4.slate800, // border-slate-800 (light → #cbd5e1)
    borderRadius: 999, // rounded-full
    overflow: 'hidden',
    marginBottom: 8, // web :154 mb-2
  },
  limitFill: { height: '100%', borderRadius: 999 },
  limitWarn: {
    borderWidth: 1,
    borderRadius: 8, // rounded-lg
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 6, // py-1.5
    marginBottom: 8, // web :158 mb-2
  },
  limitWarnText: { fontSize: 10, fontWeight: light ? '800' : '700', lineHeight: 15 }, // text-[10px] font-bold
  limitSafe: { color: light ? L.ink : V4.slate400, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginBottom: 8 }, // text-slate-400 (light → #0f172a fw700)
  dossierGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, // gap-2
  // Web grid-cols-1 md:grid-cols-2 — below md the two cells stack full-width.
  dossierGridStacked: { flexDirection: 'column' },
  dossierCellStacked: { flexBasis: 'auto', width: '100%' },
  dossierCell: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: light ? L.white : 'rgba(15,23,43,0.6)', // bg-slate-900/60 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    borderRadius: 14, // rounded-xl (site scale: xl = 14)
    padding: 8, // p-2
  },
  dossierChips: { color: light ? L.emerald : V4.emerald400, fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 4, fontFamily: monoFamily('700') }, // text-emerald-400 (light → #047857)
  dossierStatus: { color: light ? L.ink : '#FFFFFF', fontSize: 11, fontWeight: '700', lineHeight: 16.5, marginTop: 4 }, // text-[11px] font-bold text-white mt-1
  ctaCell: { flexGrow: 1, flexBasis: '47%', alignItems: 'center', justifyContent: 'center' },
  // Web CTA: w-full px-3 py-2 (12/8) — overrides the GradientCTA default pad
  ctaStretch: { alignSelf: 'stretch', paddingVertical: 8, paddingHorizontal: 12, minHeight: 32 },

  // MY SEASON — prize tiers (web: text-[10px] mono badge, emerald-400 reward)
  tiersSection: { marginBottom: 12, gap: 8 }, // web :179 mb-3 + head mb-2 = gap-2
  tiersHint: { color: light ? L.ink2 : V4.slate500, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400'), textAlign: 'right', maxWidth: 165 }, // text-slate-500 (light → #1e293b fw700)
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }, // inline-flex icon + title
  findBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, // inline-flex items-center gap-1
  fillGradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, // tier card bg-gradient underlay
  tierGlow: { top: -32, right: -32 }, // web corner glow blob (top-0 right-0 blur-3xl)
  tierLineRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, // flex items-center gap-1
  standingsLoading: {
    color: light ? L.ink2 : V4.slate500, // text-slate-500
    fontSize: 12, // web :558 text-xs
    lineHeight: 18,
    textAlign: 'center',
    paddingVertical: 32, // p-8
  },
  tierBadge: { fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400'), flexShrink: 1 }, // text-[10px] font-mono (light fw700 via text-amber rule)
  spotsPill: {
    borderWidth: 1,
    borderRadius: 999, // rounded-full
    backgroundColor: light ? L.ivory : 'rgba(2,6,24,0.5)', // bg-slate-950/50 (light → #fef8ee)
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
  },
  spotsText: { fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, fontFamily: monoFamily('400') }, // text-[10px] font-mono
  tierTitle: { color: light ? L.ink : '#FFFFFF', fontSize: 12, fontWeight: '700', lineHeight: 16 }, // text-xs font-bold text-white
  tierChips: { color: light ? L.emerald : V4.emerald400, fontSize: 14, fontWeight: '900', lineHeight: 20, marginTop: 6, fontFamily: monoFamily('900') }, // text-emerald-400 (light → #047857)
  tierLine: { color: light ? L.ink : V4.slate400, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginTop: 4 }, // text-slate-400 (light → #0f172a fw700)
  tierItemLine: { color: light ? L.ink : V4.slate400, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginTop: 2 }, // text-slate-400 (light → #0f172a fw700)
  tierCrown: { color: light ? L.ink : '#FFFFFF', fontWeight: '700' }, // text-white font-bold
  tierHof: { color: light ? L.gold : V4.yellow300, fontSize: 10, fontWeight: light ? '700' : '400', lineHeight: 15, marginTop: 4 }, // text-yellow-300 (light → #b45309 fw700)

  // Archives (web PastChampionships: border-slate-800 bg-slate-950/60 shell,
  // p-4 header button, px-4 pb-4 space-y-3 border-t border-slate-900 list)
  archShell: {
    borderWidth: 1,
    borderColor: light ? L.amberBc : V4.slate800, // border-slate-800 (light → #fde68a)
    backgroundColor: light ? L.ivory : 'rgba(2,6,24,0.6)', // bg-slate-950/60 (light → #fef8ee)
    borderRadius: 16, // rounded-2xl
    overflow: 'hidden',
    marginBottom: 12, // web :197 mb-6 lg:mb-1 → 12
  },
  archHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 16, // web :198 p-4
  },
  archHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }, // flex items-center gap-2
  archHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // flex items-center gap-2
  archList: {
    borderTopWidth: 1,
    borderTopColor: theme.slate900, // border-t border-slate-900
    paddingHorizontal: 12, // px-4
    paddingBottom: 12, // pb-4
    gap: 12, // web :207 space-y-3
  },
  archHeader: { color: light ? L.ink : '#FFFFFF', fontSize: 14, fontWeight: '700', lineHeight: 20 }, // text-sm font-bold text-white
  archCount: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, fontFamily: monoFamily('400') }, // text-slate-500
  archRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12, // gap-3
    backgroundColor: light ? L.white : theme.card, // bg-slate-900/60 (light → #ffffff)
    borderWidth: 1,
    borderColor: light ? L.amberBc : theme.border, // border-slate-800/50 (light → #fde68a)
    borderRadius: 12, // rounded-xl
    padding: 12, // p-3
  },
  archYear: { color: V4.slate400, fontSize: 18, fontWeight: '900', lineHeight: 28, fontFamily: monoFamily('900'), width: 40 }, // text-lg font-black font-mono text-slate-400 w-14 (lg:w-10 = 40px at mobile)
  archTitle: { color: light ? L.ink : '#FFFFFF', fontSize: 12, fontWeight: '700', lineHeight: 16 }, // text-xs font-bold text-white
  archMeta: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5 }, // text-slate-500
  archPayoutOk: { color: light ? L.emerald : V4.emerald400 }, // text-emerald-400
  archWinnerBox: { alignItems: 'flex-end', gap: 1 },
  archLabel: { color: light ? L.ink2 : V4.slate500, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, textTransform: 'uppercase', fontFamily: monoFamily('400') }, // text-slate-500
  archWinnerName: { color: light ? L.gold : V4.amber300, fontSize: 12, fontWeight: '700', lineHeight: 16, maxWidth: 130 }, // text-amber-300
  archWinnerChips: { color: light ? L.emerald : V4.emerald400, fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5, fontFamily: monoFamily('400') }, // text-emerald-400
  archTopClan: { color: light ? L.ink : V4.slate200, fontSize: 12, fontWeight: '700', lineHeight: 16, maxWidth: 130 }, // text-slate-200 (light → #0f172a)

  // Country picker modal (web ui/country-picker: rounded-md, bg-primary/10 selected)
  cpmWrap: { flex: 1, backgroundColor: theme.background, padding: 16, gap: 10 },
  cpmSearch: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8, // rounded-lg
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: theme.foreground,
    fontSize: 12,
  },
  cpmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 6, // rounded-md
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cpmRowSelected: { borderColor: 'transparent', backgroundColor: `${theme.primary}1A` }, // bg-primary/10 text-primary
  cpmFlag: { fontSize: 14 },
  cpmName: { flex: 1, color: theme.foreground, fontSize: 12, fontWeight: '500' }, // text-[11px] font-medium
  cpmCheck: { color: theme.primary, fontSize: 10, fontWeight: '700' }, // text-primary
  });
}

export default ChampionshipsPanel;
