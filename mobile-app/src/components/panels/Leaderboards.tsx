// ============================================================================
// Leaderboards.tsx — Official World Tournament Leaderboards (1:1 web port)
// ============================================================================
// Port of venom-arena-client/src/components/panels/leaderboards.tsx.
//
// Tabs (same order/labels/colors as web): Summit | Global | National |
// Regional | Tiers. Board fetch:
//   GET /api/leaderboard?type=chips&view=world_summit|global|national|regional
//       &limit=<pageSize>&offset=<page-1*pageSize>&country=<cc>&region=<R>
//       &milestone=<tierId>
// Rank card ("Find Me"): GET /api/leaderboard/my-rank — silent fetch on mount
// (same as web) plus the per-tab Find Me button.
// Live ticker: GET /api/stats/live every 30s while a board is loaded.
//
// Native adaptations (everything else is 1:1 with the web panel):
//  • The preserved native polling pattern (20s interval + aliveRef guard)
//    drives the board auto-refresh (web auto-refreshes every 30 min — native
//    simply refreshes more often; the header badge keeps the web string).
//  • Web toasts (notify/onToast) → optional onToast prop, else an inline
//    auto-clearing notice with the same strings.
//  • Web uses `.toLocaleString()`+'c' for chips everywhere in this panel
//    (full grouped numbers, NOT chipShort) → fmtNum() below (deterministic
//    en-US grouping, Intl-free for Hermes).
//  • Theme mapping (web-true slate palette): slate-950 → theme.slate950,
//    slate-900 → theme.slate900, slate-800 → theme.border, slate-400/500 →
//    theme.mutedForeground/theme.slate500, emerald-400 → theme.emerald400,
//    amber-300/400 → #FCD34D/theme.amber400, rose-300/500 → #FDA4AF +
//    rgba(244,63,94,…), pink-300/400 → #F9A8D4/#F472B6, bronze → theme.bronze,
//    yellow-400/500 → theme.yellow400/theme.yellow500. Web tab accents kept
//    verbatim (leaderboards TabBtn uses raw hexes, not PanelTabBtn):
//    summit #f59e0b, global #06b6d4, national #8b5cf6, regional #ec4899,
//    tiers #eab308.
//  • Rows use the web's MOBILE card layout (tap to expand), since native is
//    a phone UI; the desktop-only "Move" grid column is omitted exactly as
//    the web's mobile layout omits it.
//  • STN-12 UI-parity patch (2026-11-24): lucide icon positions (Trophy/
//    Crown/Globe/MapPin/Users/Medal/Crosshair), pulsing Radio LIVE badge,
//    wrapping tab strip + SearchIcon input, YOU pill text-[10px], regional
//    active pink-300, podium avatar slate-700→slate-800 gradient, Find Me
//    auto-scroll plumbing (graceful no-op until an in-file scroller exists).
//  • STN-14 UI-parity patch (2026-11-24): per-tab spinner accents (web :815/
//    :917/:1033/:1143/:1256), 🏅 → Award 12 yellow-400 (:832/:866), Zap LIVE
//    badge (:737), RefreshCw glyph (:760), Info tab-description glyph (:361),
//    Inbox board empty state (:152-158), rose-300 Radio (:263), gap-1 tab
//    strip, national YOU font-bold (:1051), 11px last-sync label (:748),
//    hardcoded hexes → theme tokens, native-only LEADERBOARDS SectionTitle
//    removed (the panel header carries the title).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  EmptyState,
  GhostButton,
  useStyles,
  getThemeMode,
} from '@/components/ui';
import {
  COUNTRIES,
  MILESTONE_TIERS,
  countryFlag,
  countryName,
  milestoneTierForChips,
  regionOf,
  REGIONS,
  searchCountries,
  championshipYear,
} from '@/lib/game-config';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { monoFamily } from '@/lib/fonts';
import {
  AwardIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrosshairIcon,
  CrownIcon,
  EyeIcon,
  GlobeIcon,
  InboxIcon,
  InfoIcon,
  MapPinIcon,
  MedalIcon,
  RadioIcon,
  RefreshCwIcon,
  SearchIcon,
  TrophyIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
  type IconProps,
} from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';

// ── Types ────────────────────────────────────────────────────────────────────

type TopTab = 'summit' | 'global' | 'national' | 'regional' | 'tiers';

type ToastTone = 'success' | 'error' | 'info';
type ToastFn = (msg: string, tone?: ToastTone) => void;

interface LeaderboardsProps {
  /** Web-parity toast hook (HomeScreen renders the panel without it — an inline notice is used then). */
  onToast?: ToastFn;
  /** Optional player dossier opener — receives the tapped player's userTag
   *  (HomeScreen's PublicDossierModal refetches the full profile from it). */
  onInspectPlayer?: (tag: string) => void;
}

interface ChampionshipPrize {
  label: string;
  short: string;
  color: string;
}

interface EnrichedEntry {
  userTag: string;
  name: string;
  country: string;
  region: string;
  bankedChips: number;
  level: number;
  rank: number;
  isPlayer: boolean;
  isHOF: boolean;
  clanTag: string | null;
  milestoneBadge?: string;
  milestoneColor?: string;
  createdAt?: string;
  championshipPrize: ChampionshipPrize | null;
  rankChange: number;
  tieBreakReason?: 'level' | 'joinDate';
}

interface MilestoneRecord {
  tier: string;
  badge: string;
  color: string;
  chips: number;
  achievedAt: string;
}

interface MyRankData {
  globalRank: number;
  nationalRank: number;
  regionalRank: number;
  region: string;
  regionName: string;
  country: string;
  bankedChips: number;
  level: number;
  clanTag: string | null;
  tier: string;
  tierName: string;
  totalGlobal: number;
  totalNational: number;
  totalRegional: number;
  milestones: MilestoneRecord[];
}

type MyRankResponse = Partial<MyRankData> & { error?: string };

interface RawBoardEntry {
  userTag?: string;
  name?: string;
  country?: string;
  region?: string;
  bankedChips?: number;
  level?: number;
  rank?: number;
  isHOF?: boolean;
  clanTag?: string | null;
  milestoneBadge?: string;
  milestoneColor?: string;
  createdAt?: string;
}

interface BoardResponse {
  entries?: RawBoardEntry[];
  total?: number;
  error?: string;
}

interface TickerMessage {
  id: string;
  ts: string;
  text: string;
}

interface TickerResponse {
  today?: { totalMatches?: number; extractions?: number; chipsEarned?: number; kills?: number };
  totalPlayers?: number;
}

// ── Constants (verbatim from the web panel) ──────────────────────────────────

const RANK_MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };

// Spec-locked podium/prize colors (match the web leaderboards.tsx and the
// HallOfFamePanel precedent: gold / silver / bronze hexes from data).
const PRIZE_GOLD = '#fbbf24'; // amber-400
const PRIZE_SILVER = '#cbd5e1'; // slate-300
const PRIZE_BRONZE = '#b45309'; // amber-700

// ── Championship prize tier for a given rank (Rules Section 13 naming) ──────
function championshipPrizeForRank(rank: number): ChampionshipPrize | null {
  if (rank === 1) return { label: '👑 World Champion', short: '👑 Champion', color: PRIZE_GOLD };
  if (rank <= 10) return { label: '🥈 Elite 10', short: '🥈 Elite 10', color: PRIZE_SILVER };
  if (rank <= 50) return { label: '🥉 Masters 50', short: '🥉 Masters 50', color: PRIZE_BRONZE };
  if (rank <= 100) return { label: '🛡️ Qualifier 100', short: '🛡️ Qualifier 100', color: '#64748b' }; // web passes the JS literal '#64748b'
  return null;
}

// ── Extended milestone tiers including the "All" chip ───────────────────────
const ALL_MILESTONE_TIERS = [
  { id: 'all', name: 'All Tiers', minChips: 0, badge: '⭐ All', color: '#94a3b8' },
  ...MILESTONE_TIERS.filter((t) => t.id !== 'all'),
];

// ── Tab descriptions (strings verbatim) ─────────────────────────────────────
const TAB_DESCRIPTIONS: Record<TopTab, { title: string; desc: string; scope: string }> = {
  summit: {
    title: 'World Cup Summit',
    desc: 'Only the #1 ranked player from each country appears here. Think of it as the Olympics — one champion per nation, ranked by banked chips.',
    scope: '1 player per country → top 100 ranked by banked chips',
  },
  global: {
    title: 'Global Rankings',
    desc: 'Every single player in the world, ranked #1 to N by total banked chips. This is the main leaderboard — all players, one unified ranking.',
    scope: 'All players worldwide → ranked #1 to N (fetches the top 1000)',
  },
  national: {
    title: 'National Rankings',
    desc: 'Players from your selected country only, ranked against each other. See who dominates your home turf.',
    scope: 'Players from 1 country → top 100 by banked chips',
  },
  regional: {
    title: 'Regional Rankings',
    desc: 'Players grouped by world region (8 regions covering all countries). See how you stack up against your geographic neighbors.',
    scope: 'Players from 1 region → top 100 by banked chips',
  },
  tiers: {
    title: 'Milestone Tiers',
    desc: 'Players whose current Milestone Badge matches the selected tier. Badges are exclusive — a player holds exactly one — so each board never overlaps another (e.g. Gold holds players from 1M up to 2.5M banked chips).',
    scope: 'Players currently holding the selected badge → top 100',
  },
};

// ── Tabs meta (icon + accent; raw web hexes — leaderboards.tsx TabBtn) ──────
const TABS: Array<{ id: TopTab; icon: React.ComponentType<IconProps>; label: string; color: string }> = [
  { id: 'summit', icon: CrownIcon, label: 'Summit', color: '#F59E0B' }, // amber-500 (lucide Crown on web)
  { id: 'global', icon: GlobeIcon, label: 'Global', color: '#06B6D4' }, // cyan-500 (lucide Globe)
  { id: 'national', icon: MapPinIcon, label: 'National', color: '#8B5CF6' }, // violet-500 (lucide MapPin)
  { id: 'regional', icon: UsersIcon, label: 'Regional', color: '#EC4899' }, // pink-500 (lucide Users)
  { id: 'tiers', icon: MedalIcon, label: 'Tiers', color: '#EAB308' }, // web TabBtn passes the literal '#eab308' (inline style — no light remap)
];

const ACCENT: Record<TopTab, string> = {
  summit: '#F59E0B',
  global: '#06B6D4',
  national: '#8B5CF6',
  regional: '#EC4899',
  tiers: '#EAB308',
};

// isMe row tint per tab (web: bg-amber-500/10 / bg-bronze/10 / bg-pink-500/10 /
// bg-yellow-500/10 with a 2px left border in the base color). Ranks audit
// 2026-11-25: the v4 palette renders amber-500 #FE9A00, pink-500 #F6339A,
// yellow-500 #F0B100 (canvas probed) — NOT the v3 hexes.
const ME_TINT: Record<TopTab, string> = {
  summit: '#FE9A00',
  global: '#FE9A00',
  national: theme.bronze,
  regional: '#F6339A',
  tiers: theme.yellow500,
};

// YOU badge colors per tab (web: bg-amber-500 text-slate-950 / bg-bronze
// text-white / bg-pink-500 text-slate-950 / bg-yellow-500 text-slate-950).
// D15: the national pill is font-bold (web :1051/:1086) — every other tab is
// font-black. Ranks audit 2026-11-25: the pill label is text-slate-950, which
// html.light remaps to #0f172a (globals.css:370) — youOnAccent token. The
// mobile font size differs per tab: summit/global text-[10px] (:834/:939),
// national/regional/tiers text-[11px] (:1051/:1161/:1275).
const YOU_BADGE: Record<TopTab, { backgroundColor: string; color: string; fontWeight: '700' | '900'; fontSize: number; lineHeight: number }> = {
  summit: { backgroundColor: '#FE9A00', color: theme.youOnAccent, fontWeight: '900', fontSize: 10, lineHeight: 15 },
  global: { backgroundColor: '#FE9A00', color: theme.youOnAccent, fontWeight: '900', fontSize: 10, lineHeight: 15 },
  national: { backgroundColor: theme.bronze, color: '#FFFFFF', fontWeight: '700', fontSize: 11, lineHeight: 16.5 },
  regional: { backgroundColor: '#F6339A', color: theme.youOnAccent, fontWeight: '900', fontSize: 11, lineHeight: 16.5 },
  tiers: { backgroundColor: theme.yellow500, color: theme.youOnAccent, fontWeight: '900', fontSize: 11, lineHeight: 16.5 },
};

const LOADING_LABEL: Record<TopTab, string> = {
  summit: 'Loading summit data…',
  global: 'Loading global ranks…',
  national: 'Loading national ranks…',
  regional: 'Loading regional ranks…',
  tiers: 'Loading tier data…',
};

// D7 — per-tab spinner accent (web leaderboards.tsx:815/917/1033/1143/1256):
// summit + global amber-400, national info, regional pink-400, tiers
// yellow-400. Read from theme at render time so light mode follows the
// website's class remaps.
function spinnerColorFor(tab: TopTab): string {
  switch (tab) {
    case 'summit':
    case 'global':
      return theme.amber400;
    case 'national':
      return theme.info;
    case 'regional':
      return theme.pink400;
    case 'tiers':
      return theme.yellow400;
  }
}

const PAGE_SIZES = [25, 50, 100, 250];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ── Formatting helpers (deterministic, Hermes/Intl-free) ─────────────────────

/** en-US thousands grouping — same output as the web's `.toLocaleString()`. */
function fmtNum(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** en-IN (Indian) grouping — same output as the web ticker's `toLocaleString('en-IN')`. */
function fmtIN(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

/** HH:MM:SS in UTC — same output as `toLocaleTimeString('en-US', { hour12: false, timeZone: 'UTC' })`. */
function fmtClock(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** 'Aug 12, 2025, 14:30 UTC' — same output as the web milestone formatter. */
function fmtDateUTC(iso: string): string {
  const d = new Date(iso);
  if (!isFinite(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

function numOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

// D7 — per-tab loading row (web :815/:917/:1033/:1143/:1256): each board
// renders its own `p-4 text-xs text-slate-500` row with a tab-accent spinner.
function TabLoading({ label, color }: { label: string; color: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.loadingRow}>
      <ActivityIndicator size="small" color={color} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

// D12 — board empty state (web leaderboards.tsx:152-158): Inbox glyph 40px
// over `text-sm font-medium` slate-500 copy, py-16.
function BoardEmpty({ message }: { message: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.boardEmpty}>
      <InboxIcon size={40} color={theme.slate600} /> {/* text-slate-600 (#475569) */}
      <Text style={styles.boardEmptyText}>{message}</Text>
    </View>
  );
}

// ── Normalizers ──────────────────────────────────────────────────────────────

function normalizeEntry(e: RawBoardEntry, playerTag: string | undefined, prevRank: number | undefined): EnrichedEntry {
  const country = typeof e.country === 'string' ? e.country : '';
  const rank = numOr(e.rank, 0);
  return {
    userTag: typeof e.userTag === 'string' ? e.userTag : '',
    name: typeof e.name === 'string' && e.name.length > 0 ? e.name : 'Operator',
    country,
    region: typeof e.region === 'string' && e.region.length > 0 ? e.region : regionOf(country),
    bankedChips: numOr(e.bankedChips, 0),
    level: numOr(e.level, 0),
    rank,
    isPlayer: e.userTag === playerTag,
    isHOF: !!e.isHOF,
    clanTag: typeof e.clanTag === 'string' && e.clanTag.length > 0 ? e.clanTag : null,
    milestoneBadge: typeof e.milestoneBadge === 'string' ? e.milestoneBadge : undefined,
    milestoneColor: typeof e.milestoneColor === 'string' ? e.milestoneColor : undefined,
    createdAt: typeof e.createdAt === 'string' ? e.createdAt : undefined,
    championshipPrize: championshipPrizeForRank(rank),
    rankChange: prevRank !== undefined ? prevRank - rank : 0,
  };
}

function normalizeMilestones(list: unknown): MilestoneRecord[] {
  if (!Array.isArray(list)) return [];
  return list.map((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    return {
      tier: typeof o['tier'] === 'string' ? o['tier'] : '',
      badge: typeof o['badge'] === 'string' ? o['badge'] : '',
      color: typeof o['color'] === 'string' ? o['color'] : '#94a3b8',
      chips: numOr(o['chips'], 0),
      achievedAt: typeof o['achievedAt'] === 'string' ? o['achievedAt'] : '',
    };
  });
}

function normalizeMyRank(d: MyRankResponse): MyRankData {
  return {
    globalRank: numOr(d.globalRank, 0),
    nationalRank: numOr(d.nationalRank, 0),
    regionalRank: numOr(d.regionalRank, 0),
    region: typeof d.region === 'string' ? d.region : '',
    regionName: typeof d.regionName === 'string' ? d.regionName : '',
    country: typeof d.country === 'string' ? d.country : '',
    bankedChips: numOr(d.bankedChips, 0),
    level: numOr(d.level, 0),
    clanTag: typeof d.clanTag === 'string' && d.clanTag.length > 0 ? d.clanTag : null,
    tier: typeof d.tier === 'string' ? d.tier : '',
    tierName: typeof d.tierName === 'string' ? d.tierName : '',
    totalGlobal: numOr(d.totalGlobal, 0),
    totalNational: numOr(d.totalNational, 0),
    totalRegional: numOr(d.totalRegional, 0),
    milestones: normalizeMilestones(d.milestones),
  };
}

// ── Sub-components ───────────────────────────────────────────────────────────

// Tab description banner (Info + title + desc + Scope pill) — web :356-372:
// the Info icon sits LEFT of a column holding title/desc/scope (items-start),
// so all copy aligns at icon+16+gap-2, not at the box padding edge.
function TabDescription({ tab }: { tab: TopTab }) {
  const styles = useStyles(makeStyles);
  const info = TAB_DESCRIPTIONS[tab];
  return (
    <View style={styles.descBox}>
      <View style={styles.descOuter}>
        {/* D11 (web :361): <Info className="w-4 h-4 text-slate-400 mt-0.5" /> */}
        <View style={styles.descIconWrap}>
          <InfoIcon size={16} color={theme.slate400} />
        </View>
        <View style={styles.descCol}>
          <Text style={styles.descTitle}>{info.title}</Text>
          <Text style={styles.descText}>{info.desc}</Text>
          <View style={styles.scopePill}>
            <Text style={styles.scopePillText}>
              <Text style={styles.scopeLabel}>Scope:</Text> {info.scope}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

// Per-tab toolbar: honest count label + tie-break info + Find Me button
function TabToolbar({ countLabel, tabColor, onFindMe }: { countLabel: string; tabColor: string; onFindMe: () => void }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.toolbar}>
      <Text style={styles.toolbarCount}>{countLabel}</Text>
      <View style={styles.toolbarRight}>
        <Text style={styles.toolbarTie}>Tie-break: chips → level → join date</Text>
        <Pressable
          onPress={onFindMe}
          style={({ pressed }) => [
            styles.findMeBtn,
            { borderColor: `${tabColor}40`, backgroundColor: `${tabColor}15` },
            pressed && styles.pressed,
          ]}
        >
          {/* web: <Crosshair className="w-3 h-3" /> Find Me */}
          <CrosshairIcon size={12} color={tabColor} />
          <Text style={[styles.findMeBtnText, { color: tabColor }]}>Find Me</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Live ticker mini-bar (rotates messages every 4s, same as web)
function LiveTicker({ messages }: { messages: TickerMessage[] }) {
  const styles = useStyles(makeStyles);
  const [index, setIndex] = useState(0);
  const messageCount = messages.length;
  useEffect(() => {
    if (messageCount <= 1) return;
    const id = setInterval(() => setIndex((prev) => (prev + 1) % messageCount), 4000);
    return () => {
      clearInterval(id);
    };
  }, [ messageCount ]);
  // Spec STN-12 §2: pulsing Radio icon (web `animate-pulse` on <Radio>) —
  // opacity loop 1 → 0.4 → 1, ~1.5s per cycle.
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.4, duration: 750, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);
  if (messages.length === 0) return null;
  const msg = messages[Math.min(index, messages.length - 1)];
  return (
    <View style={styles.ticker}>
      <View style={styles.livePill}>
        <Animated.View style={{ opacity: pulse }}>
          {/* D13 (web :263-264): the Radio glyph inherits the rose-300 label color */}
          <RadioIcon size={10} color={theme.rose300} />
        </Animated.View>
        <Text style={styles.livePillText}>LIVE</Text>
      </View>
      {/* NO numberOfLines — the web ticker has no line clamp, so all five
          live stats stay visible (the old clamp-2 cut off the eliminations
          and registered-agents parts at 390px = "incomplete live info" bug) */}
      <Text style={styles.tickerText}>{msg.text}</Text>
      <Text style={styles.tickerTs}>{msg.ts}</Text>
    </View>
  );
}

// Find Me rank card ("Your Rank Summary") — contextual rank per active tab
function FindMeCard({ myRank, activeTab, onClose }: { myRank: MyRankData; activeTab: TopTab; onClose: () => void }) {
  const styles = useStyles(makeStyles);
  const contextual = (() => {
    switch (activeTab) {
      // Always the player's OWN country — viewing a foreign national board
      // must not label your home-country rank with the viewed country name.
      case 'summit':
        return { label: 'National (your country)', rank: myRank.nationalRank, total: myRank.totalNational, color: theme.amber400 }; // text-amber-400
      case 'global':
        return { label: 'Global', rank: myRank.globalRank, total: myRank.totalGlobal, color: theme.amber400 }; // text-amber-400
      case 'national':
        return {
          label: `National (${myRank.country ? countryName(myRank.country) : 'your country'})`,
          rank: myRank.nationalRank,
          total: myRank.totalNational,
          color: theme.bronze,
        };
      case 'regional':
        return { label: `Regional (${myRank.regionName})`, rank: myRank.regionalRank, total: myRank.totalRegional, color: theme.pink400 }; // text-pink-400
      case 'tiers':
        return { label: 'Global (tier boards keep global order)', rank: myRank.globalRank, total: myRank.totalGlobal, color: theme.yellow400 }; // text-yellow-400
    }
  })();
  const currentTier = milestoneTierForChips(myRank.bankedChips);

  return (
    <View
      style={[
        styles.findMeCard,
        // web :327-334: the meta row carries mb-2 before the card's p-2.5
        // bottom padding; block margins vanish with no milestones after it
        { paddingBottom: myRank.milestones.length > 0 ? 10 : 18 },
      ]}
    >
      <Pressable onPress={onClose} style={styles.findMeClose} hitSlop={10}>
        {/* web :300: <X className="w-3.5 h-3.5 text-slate-500" /> */}
        <XIcon size={14} color={theme.slate500} />
      </Pressable>
      <View style={styles.findMeHeader}>
        {/* web: <Crosshair className="w-4 h-4 text-amber-400" /> */}
        <CrosshairIcon size={16} color={theme.amber400} />
        {/* web :303: DOM text is mixed case; the uppercase comes from CSS */}
        <Text style={styles.findMeTitle}>Your Rank Summary</Text>
      </View>

      <View style={styles.findMeInner}>
        <MicroLabel style={styles.trackingWider}>Your rank in this view</MicroLabel>
        <Text style={[styles.findMeRank, { color: contextual.color }]}>
          #{contextual.rank}
          <Text style={[styles.findMeTotal, styles.findMeTotalLg]}>/ {contextual.total}</Text>
        </Text>
        <Text style={styles.findMeLabel}>{contextual.label}</Text>
      </View>

      <View style={styles.findMeGrid}>
        <View style={styles.findMeCell}>
          <MicroLabel style={styles.trackingWider}>Global</MicroLabel>
          <Text style={[styles.findMeCellRank, { color: theme.amber400 }]}>
            #{myRank.globalRank}
            <Text style={styles.findMeTotal}>/ {myRank.totalGlobal}</Text>
          </Text>
        </View>
        <View style={styles.findMeCell}>
          <MicroLabel style={styles.trackingWider}>National</MicroLabel>
          <Text style={[styles.findMeCellRank, { color: theme.emerald400 }]}>
            #{myRank.nationalRank}
            <Text style={styles.findMeTotal}>/ {myRank.totalNational}</Text>
          </Text>
        </View>
        <View style={styles.findMeCell}>
          <MicroLabel style={styles.trackingWider}>Regional</MicroLabel>
          <Text style={[styles.findMeCellRank, { color: theme.pink400 }]}>
            #{myRank.regionalRank}
            <Text style={styles.findMeTotal}>/ {myRank.totalRegional}</Text>
          </Text>
        </View>
      </View>

      {/* web :327-334: flex row gap-2 of mono segments with '·' separators */}
      <View style={styles.findMeMetaRow}>
        <Text style={styles.findMeMeta}>
          {'Chips: '}
          <Text style={styles.findMeMetaChips}>{fmtNum(myRank.bankedChips)}c</Text>
        </Text>
        <Text style={styles.findMeMeta}>·</Text>
        <Text style={styles.findMeMeta}>
          {'Level: '}
          <Text style={styles.findMeMetaLevel}>{myRank.level}</Text>
        </Text>
        <Text style={styles.findMeMeta}>·</Text>
        <Text style={styles.findMeMeta}>
          {'Badge: '}
          <Text style={{ color: currentTier.color, fontWeight: '700' }}>{myRank.tier}</Text>
        </Text>
        {myRank.clanTag ? (
          <>
            <Text style={styles.findMeMeta}>·</Text>
            <Text style={styles.findMeMeta}>
              {'Clan: '}
              <Text style={styles.findMeMetaClan}>[{myRank.clanTag}]</Text>
            </Text>
          </>
        ) : null}
      </View>

      {myRank.milestones.length > 0 ? (
        <View style={styles.findMeMilestones}>
          <MicroLabel style={styles.trackingWider}>Milestone History</MicroLabel>
          <View style={styles.milestoneWrap}>
            {myRank.milestones.map((m) => (
              <View key={m.tier} style={styles.milestoneCard}>
                <Text style={[styles.milestoneBadge, { color: m.color }]}>{m.badge}</Text>
                <Text style={styles.milestoneChips}>{fmtNum(m.chips)}c</Text>
                <Text style={styles.milestoneDate}>{fmtDateUTC(m.achievedAt)}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

// Top 3 podium for the Global tab (order 2-1-3, heights 112/144/88)
function GlobalPodium({ entries, onInspect }: { entries: EnrichedEntry[]; onInspect: (e: EnrichedEntry) => void }) {
  const styles = useStyles(makeStyles);
  if (entries.length < 3) return null;
  const top3 = entries.slice(0, 3);
  const order = [top3[1], top3[0], top3[2]];
  const medalSizes = [16, 24, 14];
  const medalLineHeights = [24, 32, 20]; // text-base lh-24 / text-2xl lh-32 / text-sm lh-20 (LIVE-DOM)
  // Web GlobalPodium live render (2026-11-25 ranks probe): the h-28/h-36/h-22
  // height classes DO NOT constrain the boxes — content height wins and all
  // three cells render 131.5px tall. Chips slate-300 / amber-400 / amber-600
  // render #CAD5E2 / #FFB900 / #E17100; borders #62748E/40 / #FD9900/60 /
  // #BC4D00/40; avatar gradient #314158 → #1D293D.
  const chipColors = [theme.slate300, theme.amber400, '#E17100'];
  const borderColors = ['rgba(98,116,142,0.4)', 'rgba(253,153,0,0.6)', 'rgba(188,77,0,0.4)'];

  return (
    <View style={styles.podiumRow}>
      {order.map((p, i) => (
        <Pressable
          key={p.userTag}
          onPress={() => onInspect(p)}
          style={[styles.podiumCell, { borderColor: borderColors[i] }]}
        >
          <Text style={[styles.podiumMedal, { fontSize: medalSizes[i], lineHeight: medalLineHeights[i] }]}>{RANK_MEDALS[p.rank]}</Text>
          <View style={[styles.podiumFlagWrap, { borderColor: borderColors[i] }]}>
            {/* web: rounded-full bg-gradient-to-br from-slate-700 to-slate-800 (v4: #314158 → #1D293D) */}
            <LinearGradient
              colors={['#314158', '#1D293D']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.podiumFlagGrad}
            >
              <Text style={styles.podiumFlagText}>{countryFlag(p.country)}</Text>
            </LinearGradient>
          </View>
          {/* NO numberOfLines — the web podium name has no clamp (max-w-full
              wraps); with a long player name the web cell grows taller, so the
              app must wrap too. All current names fit one line. */}
          <Text style={styles.podiumName}>
            {p.name}
          </Text>
          <Text style={styles.podiumTag}>{p.userTag}</Text>
          <Text style={[styles.podiumChips, { color: chipColors[i] }]}>{fmtNum(p.bankedChips)}c</Text>
          {p.clanTag ? <Text style={styles.podiumClan}>[{p.clanTag}]</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

// Leaderboard row — the web's MOBILE card layout, per-tab fields (tap = expand)
function BoardRow({
  e,
  tab,
  tierId,
  isMe,
  expanded,
  highlighted,
  last,
  onToggle,
  onInspect,
  onMeLayout,
}: {
  e: EnrichedEntry;
  tab: TopTab;
  tierId: string;
  isMe: boolean;
  expanded: boolean;
  highlighted: boolean;
  /** Last row drops the divide-y border (web divide-y = between rows only). */
  last?: boolean;
  onToggle: () => void;
  onInspect: () => void;
  /** Reported when the YOU row lays out — feeds the Find Me auto-scroll y. */
  onMeLayout?: (y: number) => void;
}) {
  const styles = useStyles(makeStyles);
  const medal = RANK_MEDALS[e.rank];
  const tint = ME_TINT[tab];
  const clan = e.clanTag ? <Text style={styles.clanText}>[{e.clanTag}]</Text> : null;
  // web :842/:842 etc: <span className="flex items-center gap-1">flag + name —
  // two inline spans, 4px gap, NO literal space between them.
  const countryLabel = (
    <View style={styles.countryCell}>
      <Text style={styles.rowFlag}>{countryFlag(e.country)}</Text>
      <Text style={styles.rowMetaText}>{countryName(e.country)}</Text>
    </View>
  );
  const levelLine = (
    <Text style={styles.rowMetaText}>
      Level: <Text style={styles.levelText}>{e.level}</Text>
    </Text>
  );
  // Global rows: API badge when present, else tier derived from chips (web logic)
  const tier =
    e.milestoneBadge && e.milestoneColor
      ? { badge: e.milestoneBadge, color: e.milestoneColor }
      : milestoneTierForChips(e.bankedChips);
  const tierPill = (
    <View style={styles.tierPill}>
      <Text style={[styles.tierPillText, { color: tier.color }]}>{tier.badge}</Text>
    </View>
  );
  const showFirst = tab === 'tiers' && e.rank === 1 && tierId !== 'all' && tierId !== 'rookie';

  return (
    <View
      style={[
        styles.rowCard,
        last ? { borderBottomWidth: 0 } : null,
        isMe ? { backgroundColor: `${tint}1A`, borderLeftWidth: 2, borderLeftColor: tint } : null,
        highlighted ? styles.rowHighlight : null,
      ]}
      onLayout={isMe && onMeLayout ? (ev) => onMeLayout(ev.nativeEvent.layout.y) : undefined}
    >
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [
          styles.rowInner,
          tab === 'summit' ? styles.rowInnerSummit : null,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.rowTop}>
          <View style={styles.rowLeft}>
            {/* web summit medal = text-sm (14px, :831) / other tabs text-base (16px) */}
            {medal ? <Text style={tab === 'summit' ? styles.rowMedalSummit : styles.rowMedal}>{medal}</Text> : <Text style={styles.rowRankNum}>#{e.rank}</Text>}
            {showFirst ? <Text style={styles.firstBadge}>👑 FIRST</Text> : null}
            {e.isHOF ? (
              <View accessibilityLabel="Hall of Fame inductee">
                {/* D8 (web :832/:866): <Award className="w-3 h-3 text-yellow-400" /> */}
                <AwardIcon size={12} color={theme.yellow400} />
              </View>
            ) : null}
            {/* NO numberOfLines — the web row name span has no truncate; a long
                name wraps and grows the row on the web (min-w-0 flex child). */}
            <Text style={styles.rowName}>
              {e.name}
            </Text>
            {isMe ? <Text style={[styles.youBadge, YOU_BADGE[tab]]}>YOU</Text> : null}
          </View>
          <Text style={styles.rowChips}>{fmtNum(e.bankedChips)}c</Text>
        </View>

        <View style={styles.rowMeta}>
          <Text style={styles.rowTag}>{e.userTag}</Text>
          {clan}
          {tab === 'summit' || tab === 'regional' || tab === 'tiers' ? countryLabel : null}
          {tab === 'global' ? tierPill : null}
          {tab === 'national' ? levelLine : null}
        </View>

        {expanded ? (
          <View style={styles.rowExpanded}>
            <View style={styles.expandedMeta}>
              {countryLabel}
              {clan}
              {tab === 'global' ? tierPill : null}
              {tab !== 'summit' ? levelLine : null}
              {tab !== 'tiers' && e.championshipPrize ? (
                <Text style={[styles.prizeText, { color: e.championshipPrize.color }]}>{e.championshipPrize.label}</Text>
              ) : null}
            </View>
            <Pressable
              onPress={onInspect}
              style={({ pressed }) => [styles.viewProfileBtn, pressed && styles.pressed]}
            >
              {/* web :852/:959: <Eye className="w-2.5 h-2.5" /> View Profile */}
              <EyeIcon size={10} color={theme.primary} />
              <Text style={styles.viewProfileText}>View Profile</Text>
            </Pressable>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

// Gmail-style pagination — prev/next + jump-to-page input + page size pills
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
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);
  const [pageInput, setPageInput] = useState(String(safePage));
  const [menuOpen, setMenuOpen] = useState(false);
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
        {/* web ui/pagination.tsx: a native <select> showing the current value
            only (53x21 box) — trigger + dropdown menu replaces the old pills */}
        <View style={styles.pagSelectWrap}>
          <Pressable
            onPress={() => setMenuOpen((o) => !o)}
            accessibilityLabel="Rows per page"
            style={({ pressed }) => [styles.pagSelect, pressed && styles.pressed]}
          >
            <Text style={styles.pagSelectValue}>{pageSize}</Text>
            <Text style={styles.pagSelectCaret}>▼</Text>
          </Pressable>
          {menuOpen ? (
            <View style={styles.pagMenu}>
              {PAGE_SIZES.map((opt) => (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setMenuOpen(false);
                    if (opt !== pageSize) {
                      playSfx('click');
                      haptic('tickOn');
                      onPageSizeChange(opt);
                    }
                  }}
                  style={({ pressed }) => [styles.pagOption, pageSize === opt ? styles.pagOptionActive : null, pressed && styles.pressed]}
                >
                  <Text style={[styles.pagOptionText, pageSize === opt ? styles.pagOptionTextActive : null]}>{opt}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.pagRight}>
        <Pressable
          onPress={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          accessibilityLabel="Previous page"
          style={({ pressed }) => [styles.pagNav, safePage <= 1 ? styles.pagDisabled : null, pressed && styles.pressed]}
        >
          {/* web :96/:127: lucide chevron 12px; the 'Prev'/'Next' spans are
              hidden sm:inline → chevron-only at phone width */}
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
    </View>
  );
}

// Searchable country picker modal (web CountryPicker: full list + ranked search)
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
  const results = searchCountries(search);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.cpmWrap}>
        <MicroLabel>SELECT COUNTRY</MicroLabel>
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
              <Text style={styles.cpmName}>{item.name}</Text>
              {selected === item.code ? <Text style={styles.cpmCheck}>✓</Text> : null}
            </Pressable>
          )}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.cpmEmpty}>No country matches "{search}"</Text>}
        />
        <Text style={styles.cpmFooter}>
          {search
            ? `${results.length} match${results.length === 1 ? '' : 'es'} · ${COUNTRIES.length} countries total`
            : `All ${COUNTRIES.length} countries · scroll or type to search`}
        </Text>
        <GhostButton label="CLOSE" onPress={onClose} />
      </View>
    </Modal>
  );
}

// Board container — web :812/:914/:1030/:1140/:1253: the <ol> is capped at
// max-h-[55vh] with overflow-y-auto (va-scroll): the card clips at 55% of the
// viewport height and the rank list scrolls inside it.
function BoardBox({ children }: { children: React.ReactNode }) {
  const { height } = useWindowDimensions();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.boardBox}>
      <ScrollView style={[styles.boardScroll, { maxHeight: height * 0.55 }]} showsVerticalScrollIndicator={false} bounces={false}>
        {children}
      </ScrollView>
    </View>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

export function Leaderboards({ onToast, onInspectPlayer }: LeaderboardsProps) {
  const styles = useStyles(makeStyles);
  const { player } = useAuth();
  const [activeTab, setActiveTab] = useState<TopTab>('summit');
  const [selectedCountry, setSelectedCountry] = useState<string>(player?.country || 'IN');
  const [selectedRegion, setSelectedRegion] = useState<string>('APAC');
  const [selectedTierId, setSelectedTierId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [entries, setEntries] = useState<EnrichedEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [tickerMessages, setTickerMessages] = useState<TickerMessage[]>([]);
  const [showFindMe, setShowFindMe] = useState(true);
  const [myRankData, setMyRankData] = useState<MyRankData | null>(null);
  const [isRealData, setIsRealData] = useState(false);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [highlightTag, setHighlightTag] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ msg: string; tone: ToastTone } | null>(null);
  // Pagination state — page 1, 25 per page default (web parity)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const aliveRef = useRef(true);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // userTag -> rank from the previous successful fetch of the SAME board
  // (for Move deltas). boardSignatureRef guards against cross-tab bleed.
  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const boardSignatureRef = useRef<string>('');
  // Find Me auto-scroll (web: myRow.scrollIntoView block:'center'): the YOU
  // row reports its content y via onLayout; scrollTo runs against the board
  // scroller ref. That scroller currently lives OUTSIDE this file — HomeScreen
  // owns the panel ScrollView and its ref is not passable here without touching
  // other files — so boardScrollRef stays null and the call is a graceful
  // no-op (highlight + toast still fire). Attach a scroller ref in-file and
  // the auto-scroll activates unchanged.
  const boardScrollRef = useRef<{ scrollTo: (opts: { y: number; animated?: boolean }) => void } | null>(null);
  const meRowYRef = useRef<number | null>(null);

  const playerTag = player?.userTag;

  useEffect(() => {
    return () => {
      aliveRef.current = false;
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // Inline notice (native stand-in for the web's auto-dismissing toasts)
  const notify = useCallback(
    (msg: string, tone: ToastTone = 'success') => {
      if (onToast) {
        onToast(msg, tone);
        return;
      }
      setNotice({ msg, tone });
    },
    [onToast],
  );

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => {
      if (aliveRef.current) setNotice(null);
    }, 3200);
    return () => clearTimeout(t);
  }, [notice]);

  // Fetch board data from the API based on the active tab (web parity)
  // SECOND-AUDIT FIX #17: monotonic sequence token — a stale tab/page response
  // (slow network) used to overwrite the NEW tab's rows and pollute the rank
  // Move deltas (boardSignatureRef/prevRanksRef). Stale responses now
  // self-discard before touching any state.
  const fetchSeqRef = useRef(0);
  const fetchBoard = useCallback(async () => {
    if (!aliveRef.current) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const offset = (page - 1) * pageSize;
      const qp: string[] = ['type=chips'];
      switch (activeTab) {
        case 'summit':
          qp.push('view=world_summit', `limit=${pageSize}`, `offset=${offset}`);
          break;
        case 'global':
          qp.push('view=global', `limit=${pageSize}`, `offset=${offset}`);
          break;
        case 'national':
          qp.push('view=national', `country=${encodeURIComponent(selectedCountry)}`, `limit=${pageSize}`, `offset=${offset}`);
          break;
        case 'regional':
          qp.push('view=regional', `region=${encodeURIComponent(selectedRegion)}`, `limit=${pageSize}`, `offset=${offset}`);
          break;
        case 'tiers':
          qp.push('view=global', `limit=${pageSize}`, `offset=${offset}`);
          if (selectedTierId !== 'all') qp.push(`milestone=${encodeURIComponent(selectedTierId)}`);
          break;
      }

      const d = await apiJson<BoardResponse>(`/api/leaderboard?${qp.join('&')}`);
      if (seq !== fetchSeqRef.current || !aliveRef.current) return; // stale — drop
      if (typeof d.total === 'number') setTotal(d.total);
      const raw = Array.isArray(d.entries) ? d.entries : [];

      if (raw.length > 0) {
        // Real rank movement: deltas are computed against the PREVIOUS fetch
        // of the SAME board (tab + country/region/tier).
        const signature = `${activeTab}:${selectedCountry}:${selectedRegion}:${selectedTierId}`;
        const sameBoard = boardSignatureRef.current === signature;
        boardSignatureRef.current = signature;
        const prevRanks = sameBoard ? prevRanksRef.current : null;
        const enriched: EnrichedEntry[] = raw.map((e) => {
          const tag = typeof e.userTag === 'string' ? e.userTag : '';
          return normalizeEntry(e, playerTag, prevRanks?.get(tag));
        });
        const currentRanks = new Map<string, number>();
        for (const e of raw) {
          if (typeof e.userTag === 'string') currentRanks.set(e.userTag, numOr(e.rank, 0));
        }
        prevRanksRef.current = currentRanks;

        // Compute tie-break reasons by comparing consecutive entries
        for (let i = 1; i < enriched.length; i++) {
          if (enriched[i].bankedChips === enriched[i - 1].bankedChips) {
            enriched[i].tieBreakReason = enriched[i].level < enriched[i - 1].level ? 'level' : 'joinDate';
          }
        }

        setEntries(enriched);
        setIsRealData(true);
      } else {
        setEntries([]);
        setIsRealData(false);
      }
      setLastUpdated(new Date());
    } catch {
      // Web behavior: board fetch failure degrades to the empty state (no error copy)
      if (seq === fetchSeqRef.current && aliveRef.current) {
        setEntries([]);
        setIsRealData(false);
        setLastUpdated(new Date());
      }
    } finally {
      if (seq === fetchSeqRef.current && aliveRef.current) setLoading(false);
    }
  }, [activeTab, selectedCountry, selectedRegion, selectedTierId, playerTag, page, pageSize]);

  // Silent rank fetch (no toast, no scroll) — used on mount and on refresh
  const handleFindMeSilent = useCallback(async () => {
    try {
      const data = await apiJson<MyRankResponse>('/api/leaderboard/my-rank');
      if (aliveRef.current && !data.error && typeof data.globalRank === 'number') {
        setMyRankData(normalizeMyRank(data));
      }
    } catch {
      /* silent — same as web */
    }
  }, []);

  // Reset to page 1 when tab/country/region/tier changes
  useEffect(() => {
    setPage(1);
  }, [activeTab, selectedCountry, selectedRegion, selectedTierId]);

  // Fetch board when tab/selection/page/pageSize changes
  useEffect(() => {
    void fetchBoard();
  }, [fetchBoard]);

  // Auto-refresh every 30 min (web leaderboards.tsx:540-544 parity — the
  // previous 20s native polling hammered the leaderboard endpoint needlessly)
  useEffect(() => {
    const id = setInterval(() => void fetchBoard(), 30 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchBoard]);

  // Live ticker — REAL aggregate stats from /api/stats/live every 30s (web parity)
  useEffect(() => {
    if (!isRealData) return;
    let cancelled = false;
    async function pollLiveStats() {
      if (!aliveRef.current) return;
      try {
        const d = await apiJson<TickerResponse>('/api/stats/live');
        if (cancelled || !aliveRef.current) return;
        const t = d.today ?? {};
        const parts: string[] = [];
        const matches = numOr(t.totalMatches, 0);
        const extractions = numOr(t.extractions, 0);
        const chipsEarned = numOr(t.chipsEarned, 0);
        const kills = numOr(t.kills, 0);
        const totalPlayers = numOr(d.totalPlayers, 0);
        if (matches > 0) parts.push(`🎮 ${fmtIN(matches)} matches played today`);
        if (extractions > 0) parts.push(`💰 ${fmtIN(extractions)} extractions`);
        if (chipsEarned > 0) parts.push(`${fmtIN(chipsEarned)}c banked`);
        if (kills > 0) parts.push(`💥 ${fmtIN(kills)} eliminations`);
        if (totalPlayers > 0) parts.push(`🌍 ${fmtIN(totalPlayers)} registered agents`);
        if (parts.length === 0) return;
        const ts = `${fmtClock(new Date())} UTC`;
        // SINGLE-space join: the web source also joins with '  ·  ' but its
        // CSS white-space:normal COLLAPSES the run for paint — the painted
        // ticker shows single spaces (3 wrapped lines at 390px). RNW Text
        // paints with white-space:pre-wrap, so the double-space join painted
        // wider (4 lines, 16px taller) and shifted everything below it.
        // Painting the collapsed web output is the ground truth (same policy
        // as the icon-label leading-space revert in the .24 audit).
        setTickerMessages([{ id: `live-${Date.now()}`, ts, text: ' ' + parts.join(' · ') }]);
      } catch {
        // stats endpoint unavailable — ticker simply stays empty (never fake)
      }
    }
    void pollLiveStats();
    const id = setInterval(() => void pollLiveStats(), 30000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [isRealData]);

  // Sync selected country/region with the player's profile when it loads
  useEffect(() => {
    if (player?.country) setSelectedCountry(player.country);
  }, [player?.country]);
  useEffect(() => {
    // Regional tab opens on the player's own world region (APAC default pre-load)
    if (player?.country) setSelectedRegion(regionOf(player.country));
  }, [player?.country]);

  // Fetch milestones + rank summary on mount (web: fetchMilestones + silent rank)
  useEffect(() => {
    void handleFindMeSilent();
  }, [handleFindMeSilent]);

  // Filter by search (name / userTag / clanTag, case-insensitive)
  const filteredEntries = useMemo(() => {
    if (!searchQuery.trim()) return entries;
    const q = searchQuery.toLowerCase();
    return entries.filter((e) => {
      const inName = e.name.toLowerCase().includes(q);
      const inTag = e.userTag.toLowerCase().includes(q);
      const inClan = e.clanTag !== null && e.clanTag.toLowerCase().includes(q);
      return inName || inTag || inClan;
    });
  }, [entries, searchQuery]);

  if (!player) {
    // Web leaderboards.tsx:622 — signed-out renders just the NotSignedIn card
    // (no LEADERBOARDS title — the panel chrome carries it, D18).
    return (
      <Panel>
        <EmptyState title="Not signed in." />
      </Panel>
    );
  }

  function inspectPlayer(e: EnrichedEntry) {
    if (!onInspectPlayer) return;
    // The dossier modal refetches everything from the tag — only it is needed.
    onInspectPlayer(e.userTag);
  }

  // Web Find Me: myRow.scrollIntoView({ behavior: 'smooth', block: 'center' }).
  // Native equivalent: scrollTo(y − 80) once the YOU row's onLayout y is
  // known. No-op while no board scroller ref is reachable (see boardScrollRef).
  function scrollToMeRow() {
    if (meRowYRef.current === null) return;
    boardScrollRef.current?.scrollTo({ y: Math.max(0, meRowYRef.current - 80), animated: true });
  }

  // Per-tab Find Me handler (toast + highlight, same strings as web)
  async function handleFindMe() {
    try {
      const data = await apiJson<MyRankResponse>('/api/leaderboard/my-rank');
      if (data.error || typeof data.globalRank !== 'number') {
        notify('Could not fetch your rank. Try again.', 'error');
        return;
      }
      setMyRankData(normalizeMyRank(data));

      // Try to find the player in the current visible list
      const myRow = filteredEntries.find((e) => e.userTag === playerTag);
      if (myRow) {
        setHighlightTag(myRow.userTag);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          if (aliveRef.current) setHighlightTag(null);
        }, 2000);
        // Auto-scroll the own row into view (graceful no-op until a board
        // scroller ref is reachable — see boardScrollRef note above).
        scrollToMeRow();
        notify('Found you on the leaderboard!', 'success');
      } else {
        setShowFindMe(true);
        notify(`You are #${data.globalRank} globally. See your rank summary below!`, 'info');
      }
    } catch {
      notify('Could not fetch your rank. Check your connection.', 'error');
    }
  }

  function handleRefresh() {
    void fetchBoard();
    void handleFindMeSilent();
    setShowFindMe(false);
    notify('Leaderboard refreshed.', 'info');
  }

  const switchTab = (t: TopTab) => {
    if (t === activeTab) return;
    playSfx('click');
    haptic('tickOn');
    setActiveTab(t);
    setSearchQuery('');
    setShowFindMe(false);
    setExpandedRow(null);
  };

  // Honest count labels: every board except Global is capped at 100 rows
  // (Global at 1000). When a board sits at its cap, say "Top N".
  const activeRegionName = REGIONS.find((r) => r.code === selectedRegion)?.name || selectedRegion;
  const cap100 = entries.length >= 100;
  const cap1000 = entries.length >= 1000;
  const activeTier = ALL_MILESTONE_TIERS.find((t) => t.id === selectedTierId);
  const tierBadge = activeTier?.badge ?? '';
  const tiersCountLabel = !isRealData
    ? 'No players in this tier yet'
    : selectedTierId === 'all'
      ? cap100
        ? 'Top 100 players (all tiers)'
        : `${filteredEntries.length} players (all tiers)`
      : cap100
        ? `Top 100 ${tierBadge} holders`
        : `${filteredEntries.length} ${tierBadge} holders`;

  const renderRow = (e: EnrichedEntry, key: string, last?: boolean) => (
    <BoardRow
      key={key}
      e={e}
      tab={activeTab}
      tierId={selectedTierId}
      isMe={e.userTag === playerTag}
      expanded={expandedRow === e.userTag}
      highlighted={highlightTag === e.userTag}
      last={last}
      onToggle={() => setExpandedRow(expandedRow === e.userTag ? null : e.userTag)}
      onInspect={() => inspectPlayer(e)}
      onMeLayout={e.userTag === playerTag ? (y) => { meRowYRef.current = y; } : undefined}
    />
  );

  const renderBoardBody = () => {
    if (loading) return <TabLoading label={LOADING_LABEL[activeTab]} color={spinnerColorFor(activeTab)} />;
    if (filteredEntries.length === 0) {
      switch (activeTab) {
        case 'summit':
          return <BoardEmpty message="No country champions yet. Be the first!" />;
        case 'global':
          return <BoardEmpty message="No players ranked yet. Play matches to appear here!" />;
        case 'national':
          return <BoardEmpty message={`No players ranked in ${countryName(selectedCountry)} yet`} />;
        case 'regional':
          return <BoardEmpty message={`No players found in ${REGIONS.find((r) => r.code === selectedRegion)?.name || selectedRegion}`} />;
        case 'tiers':
          return <BoardEmpty message="No players in this tier yet" />;
      }
    }
    // Keys mirror the web: summit rows key on country+userTag, others userTag+rank.
    return filteredEntries.map((e, i) =>
      activeTab === 'summit'
        ? renderRow(e, e.country + e.userTag, i === filteredEntries.length - 1)
        : renderRow(e, `${e.userTag}-${e.rank}`, i === filteredEntries.length - 1),
    );
  };

  return (
    <View style={{ gap: 14 }}>
      {/* D18: no in-panel LEADERBOARDS title — the web panel body starts at the
          header badge row (the native panel chrome carries the section title). */}

      {/* web root card border = border-slate-800/80 → dark composite
          rgba(30,41,59,.8) (LIVE-DOM bc rgb(24,34,54)); light remap kills the
          alpha → solid #fde68a = theme.border */}
      <Panel style={{ gap: 10, borderColor: getThemeMode() === 'light' ? theme.border : 'rgba(30,41,59,0.8)' }}>
        {/* ── Header ── (web :730-764: column flow — badges, title, subtitle,
            last sync, then Refresh as its OWN row — all inside pb-2.5 +
            border-b slate-800) ── */}
        <View style={styles.headerBlock}>
          <View style={styles.badgeRow}>
            <View style={styles.seasonBadge}>
              <Text style={styles.seasonBadgeText}>{championshipYear()} CHAMPIONSHIP SEASON</Text>
            </View>
            <View style={styles.liveBadge}>
              {/* D9 (web :736-738): <Zap className="w-3 h-3" /> LIVE · 30min updates */}
              <ZapIcon size={12} color={theme.amber400} />
              <Text style={styles.liveBadgeText}>LIVE · 30min updates</Text>
            </View>
          </View>
          <View style={styles.titleRow}>
            {/* web: <Trophy className="w-4 h-4 text-amber-400" /> */}
            <TrophyIcon size={16} color={theme.amber400} />
            <Text style={styles.title}>Official World Tournament Leaderboards</Text>
          </View>
          <Text style={styles.subtitle}>Live standings, refreshed every 30 minutes. Tap any tab to see its description.</Text>
          {/* D16 (web :748): MicroLabel !text-[11px] — 11px, tracking-widest → 1.1px */}
          {lastUpdated ? (
            <MicroLabel style={styles.syncLabel}>Last sync: {fmtClock(lastUpdated)} UTC</MicroLabel>
          ) : null}
          <Pressable
            onPress={handleRefresh}
            disabled={loading}
            style={({ pressed }) => [styles.refreshBtn, loading ? styles.refreshDisabled : null, pressed && styles.pressed]}
          >
            {loading ? (
              <ActivityIndicator size="small" color={theme.mutedForeground} />
            ) : (
              /* D10 (web :760): <RefreshCw className="w-3 h-3" /> inherits text-slate-300 */
              <RefreshCwIcon size={12} color={theme.slate300} />
            )}
            <Text style={styles.refreshText}>Refresh</Text>
          </Pressable>
        </View>
        {notice ? (
          <Text
            style={[
              styles.notice,
              { color: notice.tone === 'error' ? theme.danger : notice.tone === 'success' ? theme.success : theme.goldBright },
            ]}
          >
            {notice.msg}
          </Text>
        ) : null}

        {/* ── Live ticker ── */}
        {tickerMessages.length > 0 ? <LiveTicker messages={tickerMessages} /> : null}

        {/* ── Find Me card (visible until dismissed; Find Me brings it back) ── */}
        {myRankData && showFindMe ? (
          <FindMeCard myRank={myRankData} activeTab={activeTab} onClose={() => setShowFindMe(false)} />
        ) : null}

        {/* ── Tab description ── */}
        <TabDescription tab={activeTab} />

        {/* ── Tabs + search ── (web :777-793: ONE flex-col gap-2 block —
            strip and search field sit 8px apart, 10px above/below) ── */}
        {/* Spec STN-12 §5: web `flex flex-wrap` strip — wraps onto new rows
            instead of scrolling horizontally. Icons: web TabBtn lucide set. */}
        <View style={styles.tabsSearchBlock}>
          <View style={styles.tabStrip}>
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => switchTab(t.id)}
                  style={({ pressed }) => [
                    styles.tabBtn,
                    active ? { borderColor: t.color, backgroundColor: `${t.color}1A` } : null,
                    pressed && styles.pressed,
                  ]}
                >
                  <t.icon size={14} color={active ? t.color : theme.slate500} />
                  <Text style={[styles.tabText, active ? { color: t.color } : null]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {/* web: relative wrapper with absolute Search icon + pl-7 input */}
          <View style={styles.searchWrap}>
            <SearchIcon size={12} color={theme.slate500} />
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search player, tag, clan..."
              placeholderTextColor={theme.slate600}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
        </View>

        {/* ── SUMMIT TAB ── (web :797 space-y-4 → 16px between blocks) ── */}
        {activeTab === 'summit' ? (
          <View style={{ gap: 16 }}>
            <TabToolbar
              countLabel={
                isRealData
                  ? cap100
                    ? 'Top 100 Country Champions'
                    : `${filteredEntries.length} Country Champions`
                  : 'No country champions yet. Be the first!'
              }
              tabColor={ACCENT.summit}
              onFindMe={() => void handleFindMe()}
            />
            <BoardBox>{renderBoardBody()}</BoardBox>
          </View>
        ) : null}

        {/* ── GLOBAL TAB ── (web :895 space-y-4; podium's own mb-2.5 collapses
            into the space-y margin on the site → plain 16px gap here) ── */}
        {activeTab === 'global' ? (
          <View style={{ gap: 16 }}>
            <TabToolbar
              countLabel={
                isRealData
                  ? cap1000
                    ? 'Top 1000 players worldwide'
                    : `Total Players: ${filteredEntries.length}`
                  : 'No players ranked yet. Play matches to appear here!'
              }
              tabColor={ACCENT.global}
              onFindMe={() => void handleFindMe()}
            />
            {/* Top 3 podium (only for real data with 3+ entries, hidden while searching) */}
            {!searchQuery.trim() && isRealData && entries.length >= 3 ? (
              <GlobalPodium entries={entries} onInspect={inspectPlayer} />
            ) : null}
            <BoardBox>{renderBoardBody()}</BoardBox>
          </View>
        ) : null}

        {/* ── NATIONAL TAB ── (web :1004-1018: country row + toolbar in one
            flex-col gap-3 (12px) block, then 16px to the board) ── */}
        {activeTab === 'national' ? (
          <View style={{ gap: 16 }}>
            <View style={{ gap: 12 }}>
              <View style={styles.countryRow}>
                {/* web: <MapPin className="w-4 h-4 text-info" /> */}
                <MapPinIcon size={16} color={theme.info} />
                <Text style={styles.countryLabel}>Country:</Text>
                <Pressable
                  onPress={() => setCountryPickerOpen(true)}
                  style={({ pressed }) => [styles.countryTrigger, pressed && styles.pressed]}
                >
                  <Text style={styles.countryTriggerFlag}>{countryFlag(selectedCountry)}</Text>
                  <Text style={styles.countryTriggerName} numberOfLines={1}>
                    {countryName(selectedCountry)}
                  </Text>
                </Pressable>
              </View>
              <TabToolbar
                countLabel={
                  isRealData
                    ? cap100
                      ? `Top 100 players from ${countryName(selectedCountry)}`
                      : `${filteredEntries.length} players from ${countryName(selectedCountry)}`
                    : `No players ranked in ${countryName(selectedCountry)} yet`
                }
                tabColor={ACCENT.national}
                onFindMe={() => void handleFindMe()}
              />
            </View>
            <BoardBox>{renderBoardBody()}</BoardBox>
          </View>
        ) : null}

        {/* ── REGIONAL TAB ── (web :1112 pill row is gap-2 = 8px) ── */}
        {activeTab === 'regional' ? (
          <View style={{ gap: 16 }}>
            <View style={styles.pillWrapRegion}>
              {REGIONS.map((r) => {
                const active = selectedRegion === r.code;
                return (
                  <Pressable
                    key={r.code}
                    onPress={() => {
                      if (active) return;
                      playSfx('click');
                      haptic('tickOn');
                      setSelectedRegion(r.code);
                    }}
                    style={({ pressed }) => [
                      styles.regionPill,
                      active ? styles.regionPillActive : null,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.regionPillFlag}>{r.flag}</Text>
                    <Text style={[styles.regionPillText, active ? styles.regionPillTextActive : null]}>{r.name}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TabToolbar
              countLabel={
                isRealData
                  ? cap100
                    ? `Top 100 players in ${activeRegionName}`
                    : `${filteredEntries.length} players in ${activeRegionName}`
                  : `No players in ${activeRegionName} yet`
              }
              tabColor={ACCENT.regional}
              onFindMe={() => void handleFindMe()}
            />
            <BoardBox>{renderBoardBody()}</BoardBox>
          </View>
        ) : null}

        {/* ── TIERS TAB ── (web :1224 chip row is gap-1.5 = 6px) ── */}
        {activeTab === 'tiers' ? (
          <View style={{ gap: 16 }}>
            <View style={styles.pillWrap}>
              {ALL_MILESTONE_TIERS.map((t) => {
                const active = selectedTierId === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => {
                      if (active) return;
                      playSfx('click');
                      haptic('tickOn');
                      setSelectedTierId(t.id);
                    }}
                    accessibilityLabel={t.name}
                    style={({ pressed }) => [
                      styles.tierChip,
                      active ? { borderColor: t.color, backgroundColor: `${t.color}1A` } : styles.tierChipIdle,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.tierChipText, active ? { color: t.color } : null]}>{t.badge}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TabToolbar countLabel={tiersCountLabel} tabColor={ACCENT.tiers} onFindMe={() => void handleFindMe()} />
            <BoardBox>{renderBoardBody()}</BoardBox>
          </View>
        ) : null}

        {/* ── Pagination — rendered on ALL 5 tabs (web parity) ── */}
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
      </Panel>

      {/* Country picker (National tab) */}
      <CountryPickerModal
        visible={countryPickerOpen}
        selected={selectedCountry}
        onSelect={(code) => {
          playSfx('click');
          haptic('tickOn');
          setSelectedCountry(code);
        }}
        onClose={() => setCountryPickerOpen(false)}
      />
    </View>
  );
}

// ── Styles — theme-reactive factory (useStyles rebuilds on light/dark flip) ──
function makeStyles() {
  // html.light remaps (globals.css:380-478): slate-400/500 text → #0f172a/#1e293b
  // at font-weight 700, slate-600 → #334155 w600, rose → #b91c1c w800. The
  // color flips ride the theme tokens; the weight flips are applied here.
  const light = getThemeMode() === 'light';
  const w400: '400' | '700' = light ? '700' : '400'; // slate-400/500 body copy
  const w600: '400' | '600' = light ? '600' : '400'; // slate-600 micro copy
  return StyleSheet.create({
  // ── Header ── (web :730-764: amber-500/10 badges, slate-950 refresh btn,
  // text-base title; column flow with pb-2.5 + border-b slate-800)
  headerBlock: { paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: theme.border },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  seasonBadge: {
    backgroundColor: theme.badgeAmberBg, // bg-amber-500/10
    borderWidth: 1,
    borderColor: theme.badgeAmberBorder, // border-amber-500/30
    borderRadius: 4, // rounded
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
  },
  seasonBadgeText: { color: light ? '#92400E' : theme.amber300, fontSize: 9, fontWeight: '700', letterSpacing: 0.9, lineHeight: 13.5, fontFamily: monoFamily('700') }, // text-amber-300 (light: the bg-amber-500/10 rule paints the label #92400e — globals.css:488)
  liveBadge: {
    flexDirection: 'row', // D9: Zap glyph + label row (web inline-flex gap-1)
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.badgeAmberBg,
    borderWidth: 1,
    borderColor: theme.badgeAmberBorder,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  liveBadgeText: { color: light ? '#92400E' : theme.amber400, fontSize: 9, fontWeight: '700', lineHeight: 13.5, fontFamily: monoFamily('700') }, // text-amber-400 (light: #92400e per the badge rule; no tracking on web)
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6, // gap-1.5
    backgroundColor: getThemeMode() === 'light' ? '#F8FAFC' : theme.slate950, // bg-slate-950: dark #020618; light button picks up #f8fafc via [class*="bg-slate-800"] (hover class, globals.css:226)
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 14, // rounded-xl (site scale: 14px — LIVE-DOM)
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 6, // py-1.5
    marginTop: 10.5, // header gap-2 row + the inline-flex baseline slack (web button sits at +2.5 in its 24px line box)
    alignSelf: 'flex-start',
  },
  refreshDisabled: { opacity: 0.5 },
  refreshText: { color: theme.slate300, fontSize: 11, fontWeight: '700', letterSpacing: 0.55, lineHeight: 16.5, textTransform: 'uppercase' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }, // gap-1.5 + mt-1.5
  title: { color: theme.foreground, fontSize: 16, fontWeight: '900', letterSpacing: -0.4, lineHeight: 24, flexShrink: 1 }, // text-base font-black tracking-tight
  subtitle: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginTop: 4, fontWeight: w400 }, // text-[11px] text-slate-400 mt-1
  syncLabel: { fontSize: 11, letterSpacing: 1.1, lineHeight: 16.5, marginTop: 6 }, // web :748 !text-[11px] tracking-widest mt-1.5
  notice: { fontSize: 12, fontWeight: '700' },

  // ── Per-tab loading row (D7 — web `p-4 text-xs text-slate-500 gap-2`) ──
  loadingRow: { alignItems: 'center', justifyContent: 'center', padding: 16, gap: 8 },
  loadingText: { color: theme.slate500, fontSize: 12, lineHeight: 16, fontWeight: w400 }, // text-xs → lh 16

  // ── Board empty state (D12 — web :152-158 Inbox glyph + text-sm medium) ──
  boardEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64, // py-16 (mobile)
    paddingHorizontal: 16,
    gap: 12, // mb-3 under the glyph
  },
  boardEmptyText: { color: theme.slate500, fontSize: 14, fontWeight: light ? '700' : '500', lineHeight: 21, textAlign: 'center' }, // text-sm font-medium (light: slate-500 → w700)

  // ── Live ticker ── (web: rose-500 pills, rose-200/90 text)
  ticker: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 }, // p-2
  livePill: {
    flexDirection: 'row', // web span: inline-flex items-center gap-1
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.roseLiveBg, // bg-rose-500/15
    borderWidth: 1,
    borderColor: theme.roseLiveBorder, // border-rose-500/30
    borderRadius: 4, // rounded
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
  },
  livePillText: { color: theme.rose300, fontSize: 9, fontWeight: light ? '800' : '700', letterSpacing: 0.9, lineHeight: 13.5, fontFamily: monoFamily('700') }, // text-rose-300 (light fw800) font-mono tracking-widest
  tickerText: { flex: 1, color: getThemeMode() === 'light' ? '#B91C1C' : 'rgba(255,204,210,0.9)', fontSize: 12, lineHeight: 16, fontWeight: getThemeMode() === 'light' ? '800' : '400' }, // text-rose-200/90 (light: .text-rose-* → #b91c1c fw800)
  tickerTs: { color: theme.slate600, fontSize: 9, lineHeight: 13.5, fontWeight: w600, fontFamily: monoFamily('400') }, // text-[9px] font-mono text-slate-600

  // ── Find Me card ── (web :299: border-amber-500/40 bg-amber-950/20
  // rounded-xl p-2.5 — the site's rounded-xl renders 14px, LIVE-DOM)
  findMeCard: {
    borderWidth: 1,
    borderColor: theme.findMeCardBorder, // border-amber-500/40
    backgroundColor: theme.findMeCardBg, // bg-amber-950/20
    borderRadius: 14, // rounded-xl (14px site scale)
    padding: 10, // p-2.5
    gap: 8,
  },
  findMeClose: { position: 'absolute', top: 2, right: 2, padding: 6 }, // web top-2 right-2 (glyph inset via padding)
  findMeHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  findMeTitle: { color: theme.amber300, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, lineHeight: 16, textTransform: 'uppercase', fontFamily: monoFamily('700') }, // text-amber-300 font-mono text-xs uppercase tracking-widest (D17)
  findMeInner: {
    backgroundColor: getThemeMode() === 'light' ? theme.cardAlt : 'rgba(2,6,24,0.6)', // bg-slate-950/60 — alpha dark, solid #FEF8EE light
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 10, // rounded-lg (site scale 10px, LIVE-DOM)
    padding: 8, // p-2
    gap: 0, // web: block flow — the rank's mt-2 (mb-0.5) is the only inner gap
  },
  findMeRank: { fontSize: 20, fontWeight: '900', lineHeight: 28, marginTop: 2, fontVariant: ['tabular-nums'] }, // text-xl font-black tabular-nums mb-0.5
  findMeTotal: { color: theme.slate500, fontSize: 10, fontWeight: w400, marginLeft: 4 }, // web ml-1 // text-[10px] text-slate-500 font-normal
  findMeTotalLg: { lineHeight: 14 }, // web span lh: text-[10px] → 14 — a 28px span descent pushed the rank line box to 32 (28+4)
  findMeLabel: { color: theme.mutedForeground, fontSize: 10, lineHeight: 15, fontWeight: w400 }, // text-[10px] text-slate-400
  trackingWider: { letterSpacing: 0.5 }, // these labels are tracking-wider (0.5px @ 10px), NOT the MicroLabel widest 1px
  findMeGrid: { flexDirection: 'row', gap: 8 },
  findMeCell: { flex: 1, gap: 2 },
  findMeCellRank: { fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] }, // text-xs font-black tabular-nums
  findMeMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }, // web :327 flex items-center gap-2
  findMeMeta: { color: theme.mutedForeground, fontSize: 10, lineHeight: 15, fontWeight: w400, fontFamily: monoFamily('400') }, // text-[10px] font-mono text-slate-400
  findMeMetaChips: { color: theme.emerald400, fontWeight: '700' }, // text-emerald-400 font-bold
  findMeMetaLevel: { color: theme.foreground, fontWeight: '700' }, // text-white font-bold
  findMeMetaClan: { color: theme.bronze, fontWeight: '700' }, // text-bronze font-bold
  findMeMilestones: { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 6, marginTop: 0, gap: 6 }, // border-t pt-1.5 (card gap-8 covers mt — web margins collapse to 8)
  milestoneWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, // gap-2
  milestoneCard: {
    backgroundColor: theme.slate900, // bg-slate-900
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 8, // rounded-md (site scale 8px)
    paddingHorizontal: 8, // px-2
    paddingVertical: 4, // py-1
  },
  milestoneBadge: { fontSize: 10, fontWeight: '700', lineHeight: 15 }, // font-bold text-[10px]
  milestoneChips: { color: theme.mutedForeground, fontSize: 9, lineHeight: 13.5, fontWeight: w400, fontFamily: monoFamily('400') }, // text-[9px] font-mono text-slate-400
  milestoneDate: { color: theme.slate500, fontSize: 8, lineHeight: 12, fontWeight: w400, fontFamily: monoFamily('400') }, // text-[8px] font-mono text-slate-500

  // ── Tab description ── (web :359-371: rounded-xl border-slate-700/50
  // bg-slate-950/40 p-2; Info icon LEFT of the copy column, items-start)
  descBox: {
    borderWidth: 1,
    borderColor: getThemeMode() === 'light' ? theme.border : 'rgba(49,65,88,0.5)', // border-slate-700/50 (v4 #314158); light: #fde68a
    backgroundColor: getThemeMode() === 'light' ? theme.cardAlt : 'rgba(2,6,24,0.4)', // bg-slate-950/40 — alpha dark, solid light
    borderRadius: 14, // rounded-xl (14px site scale)
    padding: 8, // p-2
  },
  descOuter: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, // web flex items-start gap-2
  descIconWrap: { marginTop: 2 }, // icon optical align vs the 16.5px title line
  descCol: { flex: 1 },
  descTitle: { color: theme.foreground, fontSize: 11, fontWeight: '700', lineHeight: 16.5, marginBottom: 4 }, // text-[11px] font-bold text-white mb-1
  descText: { color: theme.mutedForeground, fontSize: 11, lineHeight: 17.875, fontWeight: w400 }, // text-[11px] text-slate-400 leading-relaxed (1.625 × 11)
  scopePill: {
    backgroundColor: theme.slate900, // bg-slate-900
    borderRadius: 4, // rounded
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
    alignSelf: 'flex-start',
    marginTop: 6, // mt-1.5
  },
  scopePillText: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontWeight: w400, fontFamily: monoFamily('400') }, // text-[11px] font-mono text-slate-500
  scopeLabel: { color: theme.mutedForeground, fontWeight: w400 }, // text-slate-400 (dark: unbolded; light remap w700)

  // ── Tabs + search ── (web :778-792: bg-slate-950 p-1 rounded-xl
  // border-slate-800/60 strip; strip + field in ONE gap-2 column)
  tabsSearchBlock: { gap: 8 }, // web flex-col gap-2
  tabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap', // web: flex flex-wrap — wraps, no horizontal scroll
    alignItems: 'center',
    gap: 4, // D14 (web gap-1 mobile)
    backgroundColor: theme.slate950, // bg-slate-950 (tab strip has NO hover:bg-slate-800 class → light stays #fef8ee; LIVE-DOM light probe rgb(254,248,238))
    padding: 4, // p-1
    borderRadius: 14, // rounded-xl (14px site scale, LIVE-DOM)
    borderWidth: 1,
    borderColor: theme.border60, // border-slate-800/60
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4, // gap-1
    paddingHorizontal: 8, // px-2
    paddingVertical: 4, // py-1
    borderRadius: 10, // rounded-lg (10px site scale, LIVE-DOM)
    borderWidth: 1,
    borderColor: 'transparent',
    justifyContent: 'center',
  },
  tabText: { color: theme.slate500, fontSize: 10, fontWeight: '700', lineHeight: 15 }, // text-[10px] font-bold text-slate-500
  // Search row: SearchIcon + input (web: absolute Search icon + pl-7 field)
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.slate950, // bg-slate-950
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 10, // rounded-lg (10px site scale)
    paddingLeft: 7, // icon at left-2 from the border edge (web absolute left-2)
    paddingRight: 10, // pr-2.5
    height: 26.5, // lh 16.5 + py-1 ×2 + border ×2 (web :790)
  },
  searchInput: {
    flex: 1,
    paddingHorizontal: 0,
    paddingVertical: 0,
    color: theme.foreground,
    fontSize: 11, // text-[11px]
  },

  // ── Toolbar ── (web TabToolbar: font-mono count, per-tab Find Me pill)
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  toolbarCount: { color: theme.slate500, fontSize: 10, lineHeight: 15, fontWeight: w400, fontFamily: monoFamily('400'), flexShrink: 1 }, // text-[10px] font-mono text-slate-500
  toolbarRight: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  toolbarTie: { color: theme.slate600, fontSize: 9, lineHeight: 13.5, fontWeight: w600, fontFamily: monoFamily('400') }, // text-[9px] font-mono text-slate-600
  findMeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4, // gap-1
    borderWidth: 1,
    borderRadius: 10, // rounded-lg (10px site scale, LIVE-DOM)
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
  },
  findMeBtnText: { fontSize: 10, fontWeight: '700', lineHeight: 15 }, // text-[10px] font-bold

  // ── Board ── (web: rounded-2xl border-slate-800/60 bg-slate-950/80, divide-slate-900)
  boardBox: {
    borderWidth: 1,
    borderColor: theme.border60, // border-slate-800/60 LIVE-DOM
    backgroundColor: getThemeMode() === 'light' ? theme.cardAlt : 'rgba(2,6,24,0.8)', // bg-slate-950/80 — alpha dark, solid light
    borderRadius: 16,
    overflow: 'hidden',
  },
  boardScroll: { flexGrow: 0 }, // max-h-[55vh] applied inline from window height
  rowCard: { borderBottomWidth: 1, borderBottomColor: getThemeMode() === 'light' ? theme.border : theme.slate900 }, // divide-y divide-slate-900 (light: #fde68a per globals.css:402)
  rowHighlight: { borderWidth: 2, borderColor: 'rgba(255,185,0,0.6)' }, // ring-2 ring-amber-400/60 (v4 amber-400 #FFB900)
  rowInner: { paddingHorizontal: 12, paddingVertical: 8, gap: 0 }, // px-3 py-2 (web: block flow, margins only — no flex gap)
  rowInnerSummit: { paddingHorizontal: 10, paddingVertical: 6 }, // summit: px-2.5 py-1.5
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  rowMedal: { fontSize: 16, lineHeight: 24 }, // text-base lh-24 (global/national/regional/tiers)
  rowMedalSummit: { fontSize: 14, lineHeight: 20 }, // web :831 summit medal is text-sm
  rowRankNum: { color: theme.slate400, fontSize: 16, fontWeight: '700', lineHeight: 24 }, // inherits 16px/24 on mobile
  firstBadge: { color: theme.yellow400, fontSize: 11, fontWeight: '700' }, // text-yellow-400 font-bold
  rowName: { color: theme.foreground, fontSize: 16, fontWeight: '700', lineHeight: 24, flexShrink: 1 }, // inherits text-base font-bold
  youBadge: {
    fontWeight: '900',
    borderRadius: 4, // rounded
    paddingHorizontal: 4, // px-1 (no vertical padding on web)
    overflow: 'hidden',
  },
  rowChips: { color: theme.emerald400, fontSize: 16, fontWeight: '700', lineHeight: 24, fontFamily: monoFamily('700') }, // font-mono font-bold text-emerald-400
  rowMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 2 }, // mt-0.5
  rowTag: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, fontWeight: w400, fontFamily: monoFamily('400') }, // font-mono text-[11px]
  rowMetaText: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, fontWeight: w400 }, // text-[11px] text-slate-400
  rowFlag: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, fontWeight: w400 }, // flag span inside the gap-1 country cell
  countryCell: { flexDirection: 'row', alignItems: 'center', gap: 4 }, // web flex items-center gap-1
  clanText: { color: theme.bronze, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400') }, // font-mono text-bronze
  levelText: { color: theme.amber400, fontWeight: '700', fontFamily: monoFamily('700') }, // text-amber-400 font-bold font-mono
  tierPill: {
    backgroundColor: theme.slate900, // bg-slate-900
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    borderRadius: 99, // rounded-full
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
    alignSelf: 'flex-start',
  },
  tierPillText: { fontSize: 10, fontWeight: '400', fontFamily: monoFamily('400') }, // font-mono (web pill has no bold)
  rowExpanded: { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 4, marginTop: 4 }, // mt-1 pt-1 border-t (meta/prize use own margins)
  expandedMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }, // gap-3
  prizeText: { fontSize: 11, fontWeight: '700', lineHeight: 16.5, fontFamily: monoFamily('700') }, // font-mono font-bold text-[11px]
  viewProfileBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: `${theme.primary}26`, // bg-primary/15
    borderWidth: 1,
    borderColor: `${theme.primary}4D`, // border-primary/30
    borderRadius: 8, // rounded-md (site scale 8px, LIVE-DOM)
    paddingHorizontal: 8, // px-2
    paddingVertical: 2, // py-0.5
    marginTop: 6, // mt-1.5
  },
  viewProfileText: { color: theme.primary, fontSize: 10, fontWeight: '700', lineHeight: 15 }, // text-[10px] font-bold

  // ── Podium ── (web: rounded-2xl bg-slate-950/80 p-2 pb-2.5)
  podiumRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginBottom: -6 }, // LIVE-DOM: grid stretches cells EQUAL height; podium's own mb-2.5 (10px) collapses over the 16px space-y → 10px total
  podiumCell: {
    flex: 1,
    borderRadius: 16, // rounded-2xl
    borderWidth: 1,
    backgroundColor: getThemeMode() === 'light' ? theme.cardAlt : 'rgba(2,6,24,0.8)', // bg-slate-950/80 — alpha dark, solid light
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 8, // p-2 (medal is absolute — content bottom-anchored, natural height ≈131.5 like LIVE-DOM)
    paddingHorizontal: 8, // p-2
    paddingBottom: 10, // pb-2.5
  },
  // zIndex 1: the web paints POSITIONED elements above static siblings, so the
  // medal covers the flag circle in the #1 cell (its content fills the cell,
  // flag lands at the same top:8). RN paints later siblings on top regardless
  // of position — without zIndex the flag circle hid the medal and rank #1
  // showed a flag where the web shows the gold/silver/bronze medal emote.
  podiumMedal: { position: 'absolute', top: 8, left: 0, right: 0, textAlign: 'center', fontWeight: '700', zIndex: 1 }, // top-2 font-bold
  podiumFlagWrap: {
    width: 32, // w-8 h-8
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6, // mb-1.5
  },
  // from-slate-700 → to-slate-800 diagonal fill (web bg-gradient-to-br)
  podiumFlagGrad: {
    width: '100%',
    height: '100%',
    borderRadius: 14, // inset 1px inside the 2px border keeps the fill round
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumFlagText: { fontSize: 14 },
  // lh 16.5: web text-[11px] inherits body lh 1.5 → 16.5px (LIVE-DOM 17px box);
  // without it the #1 cell renders 126.5px vs the web's 131.5px.
  podiumName: { color: theme.foreground, fontSize: 11, lineHeight: 16.5, fontWeight: '700', maxWidth: '100%' }, // text-[11px] font-bold
  podiumTag: { color: theme.slate500, fontSize: 10, lineHeight: 15, fontWeight: w400, fontFamily: monoFamily('400') }, // text-[10px] font-mono text-slate-500
  podiumChips: { fontSize: 11, lineHeight: 16.5, fontWeight: '900', fontFamily: monoFamily('900'), marginTop: 4 }, // font-mono font-black mt-1 (lh 16.5 = web text-[11px] body 1.5)
  podiumClan: {
    color: theme.slate500,
    fontSize: 9,
    lineHeight: 13.5,
    fontWeight: w400,
    fontFamily: monoFamily('400'), // font-mono text-slate-500
    backgroundColor: theme.slate900, // bg-slate-900
    borderRadius: 4,
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
    marginTop: 4, // mt-1
    overflow: 'hidden',
  },

  // ── Country picker trigger (National) ──
  countryRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  countryLabel: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // text-xs font-bold
  countryTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8, // web trigger flex items-center gap-2
    borderWidth: 1,
    borderColor: `${theme.primary}80`, // selected: border-primary/50
    backgroundColor: `${theme.primary}0D`, // selected: bg-primary/5
    borderRadius: 8, // rounded-md (site scale 8px, LIVE-DOM)
    minWidth: 176, // web min-w-[11rem] (LIVE-DOM w=176)
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 6, // py-1.5
  },
  countryTriggerFlag: { fontSize: 16, lineHeight: 24 }, // text-base → lh 24
  countryTriggerName: { color: theme.foreground, fontSize: 12, fontWeight: '500', lineHeight: 16 }, // text-xs font-medium

  // ── Filter pills (Regional / Tiers) ──
  pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, // tiers chips: web gap-1.5
  pillWrapRegion: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, // regional pills: web gap-2
  regionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6, // gap-1.5
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    backgroundColor: theme.slate950, // bg-slate-950
    borderRadius: 10, // rounded-lg (10px site scale, LIVE-DOM)
    paddingHorizontal: 12, // px-3
    paddingVertical: 6, // py-1.5
  },
  regionPillActive: { borderColor: 'rgba(246,51,154,0.4)', backgroundColor: 'rgba(246,51,154,0.15)' }, // border-pink-500/40 bg-pink-500/15 (v4 pink-500 #F6339A)
  regionPillFlag: { fontSize: 12 }, // inline in the text-xs run
  regionPillText: { color: theme.slate500, fontSize: 12, fontWeight: '700', lineHeight: 18 }, // text-xs font-bold text-slate-500
  regionPillTextActive: { color: theme.pink300 }, // text-pink-300 (light → #be185d)
  tierChip: {
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 99, // rounded-full
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
    justifyContent: 'center',
  },
  tierChipIdle: { borderColor: theme.border, backgroundColor: theme.slate950 }, // border-slate-800 bg-slate-950
  tierChipText: { color: theme.slate400, fontSize: 12, fontWeight: '700', lineHeight: 18 }, // text-xs font-bold text-slate-400

  // ── Pagination (web ui/pagination.tsx: border-slate-800/60 bg-slate-950/40,
  // py-2.5 px-4 — sits FLUSH under the board, no gap) ──
  pagWrap: {
    marginTop: -10, // cancels the Panel gap — web pagination touches the board
    borderTopWidth: 1,
    borderTopColor: theme.border60, // border-slate-800/60
    backgroundColor: theme.cardAlt, // bg-slate-950/40 (D17)
    paddingTop: 10, // py-2.5
    paddingBottom: 10,
    paddingHorizontal: 16, // px-4
    gap: 12, // gap-3
  },
  pagLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }, // gap-3
  pagRange: { color: theme.mutedForeground, fontSize: 10, lineHeight: 15, fontWeight: w400, fontFamily: monoFamily('400') }, // font-mono text-[10px] text-slate-400
  pagDiv: { color: '#334155', fontSize: 10, lineHeight: 15 }, // text-slate-700 — NO html.light remap for text-slate-700 → literal both modes
  pagPerPage: {
    color: theme.slate500, // text-slate-500
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5, // tracking-wider
  },
  // web :75-83: native <select> — current value only, 53x21 box
  pagSelectWrap: { position: 'relative' },
  pagSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: theme.slate700, // border-slate-700
    backgroundColor: theme.slate900, // bg-slate-900
    borderRadius: 4, // rounded
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
  },
  pagSelectValue: { color: theme.foreground, fontSize: 10, lineHeight: 15 }, // text-[10px] text-white
  pagSelectCaret: { color: theme.mutedForeground, fontSize: 8 }, // native select arrow stand-in
  pagMenu: {
    position: 'absolute',
    top: 25,
    left: 0,
    zIndex: 20,
    minWidth: 64,
    backgroundColor: theme.card, // panel card surface
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingVertical: 4,
  },
  pagOption: { paddingHorizontal: 12, paddingVertical: 6 },
  pagOptionActive: { backgroundColor: `${theme.primary}1A` },
  pagOptionText: { color: theme.foreground, fontSize: 10, fontWeight: '700' },
  pagOptionTextActive: { color: theme.amber300 },
  pagRight: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }, // gap-2
  pagNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4, // gap-1
    borderWidth: 1,
    borderColor: theme.slate700, // border-slate-700
    borderRadius: 10, // rounded-lg (10px site scale, LIVE-DOM)
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
  },
  pagDisabled: { opacity: 0.3 }, // disabled:opacity-30
  pagPageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // gap-1.5
  pagInput: {
    width: 40, // w-10
    backgroundColor: theme.slate900, // bg-slate-900
    borderWidth: 1,
    borderColor: theme.slate700, // border-slate-700
    borderRadius: 4, // rounded
    color: theme.foreground,
    fontSize: 10, // text-[10px]
    lineHeight: 15, // 1.5 × 10 (web body lh)
    fontFamily: monoFamily('400'), // font-mono
    textAlign: 'center',
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
  },
  pagTotal: { color: theme.foreground, fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') }, // font-mono text-white

  // ── Country picker modal ──
  cpmWrap: { flex: 1, backgroundColor: theme.background, padding: 16, gap: 10 },
  cpmSearch: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8, // rounded-lg
    paddingHorizontal: 12,
    paddingVertical: 6,
    color: theme.foreground,
    fontSize: 12,
  },
  cpmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  cpmRowSelected: { backgroundColor: `${theme.primary}1A` }, // bg-primary/10
  cpmFlag: { fontSize: 14 },
  cpmName: { color: theme.foreground, fontSize: 12, flex: 1 }, // text-[11px]-ish list rows
  cpmCheck: { color: theme.primary, fontSize: 10, fontWeight: '700' },
  cpmEmpty: { color: theme.slate500, fontSize: 11, textAlign: 'center', padding: 16 },
  cpmFooter: { color: theme.slate500, fontSize: 9 }, // text-[9px] text-slate-500,

  // ── Shared ──
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  });
}

export default Leaderboards;
