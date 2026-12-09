// ============================================================================
// HallOfFamePanel.tsx — NaagMoney Hall of Fame & Esports Shrine (1:1 web port)
// ============================================================================
// Port of venom-arena-client/src/components/panels/hall-of-fame.tsx and its
// hof/* sub-modules (champions-tab, milestones-tab, milestones-table,
// my-hof-tab, _types). Induction itself is server-side — this panel is
// read-only.
//
// Tabs (same order/labels as web): My HOF Profile | Champions Wing |
// Milestones Wing. Endpoints (exact server contract):
//   GET /api/hof/inductees?type=championship|milestone&year=<y>
//        &milestoneTier=<tierId>&search=<q>&limit=<pageSize>
//        &offset=<page-1*pageSize>
//       → { entries: [{ id, playerId, playerTag, playerName, country, level,
//           clanTag, inductionType, milestoneTierId, championshipYear,
//           championshipRank, hofBadge, title, chipsAtInduction, inductedAt }],
//           total, limit, offset }
//   GET /api/hof/my-entries
//       → { totalEntries, milestoneEntries, championshipEntries,
//           nextMilestone: { name, badge, chips, chipsNeeded } | null,
//           currentChips }
//   GET /api/hof/stats
//       → { totalInductedPlayers, totalEntries, byType,
//           milestoneFirstAchievers, milestoneCounts, championshipYears }
//
// Native adaptations (everything else is 1:1 with the web panel):
//  • Web toasts (notify/onToast) → optional onToast prop, else an inline
//    auto-clearing notice with the same strings.
//  • Web's Find Me scrollIntoView → highlight ring on the matched row
//    (auto-clears after 2s — same approach as the Leaderboards panel).
//  • The web's inner overflow-y-auto lists render inline (the panel lives
//    inside HomeScreen's outer vertical scroll — no nested ScrollView).
//  • Rows use the web's MOBILE card layout (tap to expand).
//  • Theme mapping (TRUE slate palette, same tokens as the website): slate-950
//    → theme.cardAlt / 'rgba(2,6,23,0.8)', slate-900 → theme.slate900, slate-800
//    → theme.border, slate-400/500 → theme.mutedForeground/info, emerald-400 →
//    theme.emerald400, amber-400 → theme.amber400, yellow-400/500 →
//    theme.yellow400 / '#EAB308xx', white → theme.foreground. Web font-mono
//    text (numbers, chips, dates, tags, pills) uses monoFamily() from fonts.
//  • fmtChips (en-IN grouping) + fmtDate (en-GB 'dd MMM yyyy') are
//    deterministic Hermes/Intl-free ports of the web formatters.
//  • STN-14 UI-parity patch (2026-11-24): MEDALS map corrected to the web's
//    ['','🥇','🥈','🥉'][rank] (rank 2 = 🥈, rank 3 = 🥉), milestone collapsed
//    rows drop the tag line, champions expanded drops the [CLAN] suffix,
//    ✨/🏆 section heads → Sparkles/Trophy glyphs, 'Milestone' title fallback,
//    yellow-500/10 glow blob, gold→bronze next-milestone gradient, reward
//    chips-needed color, per-tab spinner accents, slate-500/11 empty copy,
//    champions p-2 / milestones p-3 rows with 16px chevrons, bronze bold
//    inspect pills, raw {total} count hints, bold "induction order", signed-out
//    renders ONLY the NotSignedIn card, hardcoded hexes → theme tokens.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  GlowBlob,
  getThemeMode,
  useStyles,
} from '@/components/ui';
import { sansFamily, monoFamily } from '@/lib/fonts';
import { HALL_OF_FAME_TIERS, countryFlag } from '@/lib/game-config';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  AwardIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrosshairIcon,
  CrownIcon,
  EyeIcon,
  SearchIcon,
  SparklesIcon,
  StarIcon,
  TargetIcon,
  TrophyIcon,
} from '@/lib/icons';
import { LinearGradient } from 'expo-linear-gradient';

// ── Types (canonical with web hof/_types.ts) ─────────────────────────────────

type HofTab = 'my-hof' | 'champions' | 'milestones';

interface InducteeEntry {
  id: string;
  playerId: string;
  playerTag: string;
  playerName: string;
  country: string;
  level: number;
  clanTag: string | null;
  inductionType: string;
  milestoneTierId: string | null;
  championshipYear: number | null;
  championshipRank: number | null;
  hofBadge: string | null;
  title: string | null;
  chipsAtInduction: number;
  inductedAt: string;
}

interface MyEntry {
  id: string;
  inductionType: string;
  milestoneTierId: string | null;
  championshipYear: number | null;
  championshipRank: number | null;
  hofBadge: string | null;
  title: string | null;
  chipsAtInduction: number;
  inductedAt: string;
}

interface NextMilestone {
  name: string;
  badge: string;
  chips: number;
  chipsNeeded: number;
}

interface HofStats {
  totalInductedPlayers: number;
  totalEntries: number;
  byType: { milestone?: number; championship?: number };
  milestoneFirstAchievers: Record<
    string,
    { playerName: string; userTag: string; country: string; inductedAt: string } | null
  >;
  milestoneCounts: Record<string, number>;
  championshipYears: { year: number; inducteeCount: number }[];
}

type ToastTone = 'success' | 'error' | 'info';
type ToastFn = (msg: string, tone?: ToastTone) => void;

interface HallOfFameProps {
  /** Web-parity toast hook (HomeScreen renders the panel without it — an inline notice is used then). */
  onToast?: ToastFn;
  /** Open the public dossier for an inductee (web hall-of-fame.tsx inspectEntry parity). */
  onInspectPlayer?: (tag: string) => void;
}

// ── Constants ────────────────────────────────────────────────────────────────

const PAGE_SIZES = [25, 50, 100, 250];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// D19 — web rank glyphs (champions-tab.tsx:161/:174 + milestones-table.tsx:90):
// ['', '🥇', '🥈', '🥉'][rank] → rank 2 = 🥈, rank 3 = 🥉 (rank 1 keeps its
// 👑 #1 crown treatment).
const MEDALS: Record<number, string> = { 2: '🥈', 3: '🥉' };

// Milestone tier lookup (id → tier), same as web milestones-table tierMap.
type HofTier = (typeof HALL_OF_FAME_TIERS)[number];
const TIER_MAP: Record<string, HofTier> = (() => {
  const m: Record<string, HofTier> = {};
  for (const t of HALL_OF_FAME_TIERS) m[t.id] = t;
  return m;
})();

// ── Defensive helpers (strict-TS coercion of the API payloads) ───────────────

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string' && v.length > 0) return v;
  if (typeof v === 'number' && isFinite(v)) return String(v);
  return fallback;
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && isFinite(v) ? v : null;
}

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function normalizeInductee(raw: unknown): InducteeEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = asRecord(raw);
  return {
    id: str(e.id),
    playerId: str(e.playerId),
    playerTag: str(e.playerTag),
    playerName: str(e.playerName),
    country: str(e.country),
    level: num(e.level, 0),
    clanTag: strOrNull(e.clanTag),
    inductionType: str(e.inductionType),
    milestoneTierId: strOrNull(e.milestoneTierId),
    championshipYear: numOrNull(e.championshipYear),
    championshipRank: numOrNull(e.championshipRank),
    hofBadge: strOrNull(e.hofBadge),
    title: strOrNull(e.title),
    chipsAtInduction: num(e.chipsAtInduction, 0),
    inductedAt: str(e.inductedAt),
  };
}

function toInductees(v: unknown): InducteeEntry[] {
  if (!Array.isArray(v)) return [];
  return v.map(normalizeInductee).filter((e): e is InducteeEntry => e !== null);
}

function normalizeMyEntry(raw: unknown): MyEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = asRecord(raw);
  return {
    id: str(e.id),
    inductionType: str(e.inductionType),
    milestoneTierId: strOrNull(e.milestoneTierId),
    championshipYear: numOrNull(e.championshipYear),
    championshipRank: numOrNull(e.championshipRank),
    hofBadge: strOrNull(e.hofBadge),
    title: strOrNull(e.title),
    chipsAtInduction: num(e.chipsAtInduction, 0),
    inductedAt: str(e.inductedAt),
  };
}

function toMyEntries(v: unknown): MyEntry[] {
  if (!Array.isArray(v)) return [];
  return v.map(normalizeMyEntry).filter((e): e is MyEntry => e !== null);
}

function toNextMilestone(v: unknown): NextMilestone | null {
  const r = asRecord(v);
  if (typeof r.name !== 'string' || r.name.length === 0) return null;
  return {
    name: r.name,
    badge: str(r.badge),
    chips: num(r.chips, 0),
    chipsNeeded: num(r.chipsNeeded, 0),
  };
}

function normalizeStats(v: unknown): HofStats | null {
  if (typeof v !== 'object' || v === null) return null;
  const s = asRecord(v);

  const firstAchievers: HofStats['milestoneFirstAchievers'] = {};
  if (typeof s.milestoneFirstAchievers === 'object' && s.milestoneFirstAchievers !== null) {
    for (const [tierId, a] of Object.entries(asRecord(s.milestoneFirstAchievers))) {
      if (typeof a !== 'object' || a === null) {
        firstAchievers[tierId] = null;
        continue;
      }
      const r = asRecord(a);
      firstAchievers[tierId] = {
        playerName: str(r.playerName),
        userTag: str(r.userTag),
        country: str(r.country),
        inductedAt: str(r.inductedAt),
      };
    }
  }

  const milestoneCounts: Record<string, number> = {};
  if (typeof s.milestoneCounts === 'object' && s.milestoneCounts !== null) {
    for (const [tierId, c] of Object.entries(asRecord(s.milestoneCounts))) {
      milestoneCounts[tierId] = num(c, 0);
    }
  }

  const championshipYears: HofStats['championshipYears'] = [];
  if (Array.isArray(s.championshipYears)) {
    for (const y of s.championshipYears) {
      if (typeof y !== 'object' || y === null) continue;
      const r = asRecord(y);
      const year = num(r.year, 0);
      if (year > 0) championshipYears.push({ year, inducteeCount: num(r.inducteeCount, 0) });
    }
  }

  const byTypeRaw = asRecord(s.byType);
  return {
    totalInductedPlayers: num(s.totalInductedPlayers, 0),
    totalEntries: num(s.totalEntries, 0),
    byType: {
      milestone: typeof byTypeRaw.milestone === 'number' ? byTypeRaw.milestone : undefined,
      championship: typeof byTypeRaw.championship === 'number' ? byTypeRaw.championship : undefined,
    },
    milestoneFirstAchievers: firstAchievers,
    milestoneCounts,
    championshipYears,
  };
}

// ── Formatting helpers (deterministic ports of web hof/_types.ts) ────────────

/** en-IN (Indian) grouping — port of web fmtChips = toLocaleString('en-IN'). */
function fmtChips(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  const grouped =
    s.length <= 3 ? s : `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
  return n < 0 ? `-${grouped}` : grouped;
}

/** en-US grouping — same output as the web pagination's `.toLocaleString()`. */
function fmtNum(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 'dd MMM yyyy' — port of web fmtDate = toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }). */
function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (!isFinite(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** Web badgeIcon — crown/silver/bronze/contender map to trophy emoji. */
function badgeIcon(badge: string | null | undefined): string {
  if (!badge) return '🏅';
  switch (badge) {
    case 'crown':
      return '👑';
    case 'silver':
      return '🥈';
    case 'bronze':
      return '🥉';
    case 'contender':
      return '🛡️';
    default:
      return badge;
  }
}

/** Web tier-pill short-label transform (verbatim chain of .replace calls). */
function tierShortLabel(name: string): string {
  return name
    .replace(' (10,000,000) LEGENDARY', '')
    .replace(' (1 MILLION)', '')
    .replace(' CHIPS MILESTONE', '');
}

// ── Small shared pieces ──────────────────────────────────────────────────────

// D27 — per-tab loading row (web hof/* loading blocks): spinner 20px +
// `text-xs text-slate-400` label, py-10, gap 8 (ml-2).
function TabLoading({ label, color }: { label: string; color: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.loadingRow}>
      <ActivityIndicator size="small" color={color} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

function HofTabBtn({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  /** Tab glyph — web PanelTabBtn renders a lucide icon that inherits the label color. */
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tabBtn, active ? styles.tabBtnActive : null, pressed && styles.pressed]}
    >
      {icon}
      <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{label}</Text>
    </Pressable>
  );
}

function FilterPill({
  active,
  label,
  onPress,
  tone = 'yellow',
  density = 'tight',
}: {
  active: boolean;
  label: string;
  onPress: () => void;
  /** Active-pill accent — yellow: milestones tier filter (web :121/:135), amber: champions year filter (web champions-tab :81). */
  tone?: 'yellow' | 'amber';
  /** Horizontal padding — HOF audit 2026-11-25: tier pills + All Years = px-2
   *  (8px, web champions-tab :72 / milestones-tab :121/:135); champion YEAR
   *  pills = px-2.5 (10px, web champions-tab :81). Web pill h 22.5 (tight:
   *  py-0.5 2px + 16.5 line + 2px border) / 26.5 (roomy: py-1 4px). */
  density?: 'tight' | 'roomy';
}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={() => {
        playSfx('click');
        haptic('tickOn');
        onPress();
      }}
      style={({ pressed }) => [
        styles.pill,
        styles.pillIdleLight,
        density === 'roomy' ? styles.pillRoomy : null,
        active ? (tone === 'amber' ? styles.pillActiveAmber : styles.pillActive) : null,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.pillText,
          active ? (tone === 'amber' ? styles.pillTextActiveAmber : styles.pillTextActive) : null,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// HOF audit 2026-11-25 — the two tabs render DIFFERENT web search layouts:
//  • Champions (champions-tab.tsx :89-108): transparent flex row (gap-2) with a
//    16px icon OUTSIDE the input; the INPUT itself is the box (px-2.5 py-1
//    rounded-lg border-slate-800 bg-slate-950 → h 26.5).
//  • Milestones (milestones-tab.tsx :63-83): the row is the box (p-1
//    rounded-xl border-slate-800 bg-slate-950/80, h 26.5) containing a bare
//    transparent input (fs 11 mono lh 16.5) + 16px icon.
function SearchRow({
  value,
  onChangeText,
  placeholder,
  variant,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  variant: 'champions' | 'milestones';
}) {
  const styles = useStyles(makeStyles);
  const input = (
    <TextInput
      style={styles.searchInput}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={theme.slate600}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
    />
  );
  const clearBtn = value ? (
    <Pressable
      onPress={() => onChangeText('')}
      accessibilityLabel="Clear search"
      style={({ pressed }) => [styles.searchClear, pressed && styles.pressed]}
    >
      <Text style={styles.searchClearText}>✕</Text>
    </Pressable>
  ) : null;

  if (variant === 'milestones') {
    return (
      <View style={styles.searchPanelBox}>
        {/* web: <Search className="w-4 h-4 lg:w-3 lg:h-3 text-slate-500" /> */}
        <SearchIcon size={16} color={theme.info} />
        {input}
        {clearBtn}
      </View>
    );
  }
  return (
    <View style={styles.searchRowTransparent}>
      <SearchIcon size={16} color={theme.info} />
      <View style={styles.searchInputBox}>
        {input}
        {clearBtn}
      </View>
    </View>
  );
}

// ── Stats bar (GET /api/hof/stats) ───────────────────────────────────────────

function StatsBar({ stats }: { stats: HofStats }) {
  const styles = useStyles(makeStyles);
  // HOF audit 2026-11-25: web stat labels WRAP (grid cell h 72 = 2×24px line
  // boxes + mt-1 4 + value 20) — no shrink; label strut lh 24, tracking 1.1.
  // Light mode: [class*="text-yellow-/emerald-/amber-"] flips the colored
  // values to fw 700 (#b45309 / #047857); the text-white value keeps 900.
  const light = getThemeMode() === 'light';
  const coloredLight = light ? { fontWeight: '700' as const } : null;
  return (
    <View style={styles.statsWrap}>
      <View style={styles.statCell}>
        <MicroLabel style={styles.statLabel}>
          Total Inducted Players
        </MicroLabel>
        <Text style={[styles.statValue, { color: theme.yellow400 }, coloredLight]}>{stats.totalInductedPlayers}</Text>
      </View>
      <View style={styles.statCell}>
        <MicroLabel style={styles.statLabel}>Total Entries</MicroLabel>
        <Text style={styles.statValue}>{stats.totalEntries}</Text>
      </View>
      <View style={styles.statCell}>
        <MicroLabel style={styles.statLabel}>Milestone Inductees</MicroLabel>
        <Text style={[styles.statValue, { color: theme.emerald400 }, coloredLight]}>{stats.byType.milestone ?? 0}</Text>
      </View>
      <View style={styles.statCell}>
        <MicroLabel style={styles.statLabel}>
          Championship Inductees
        </MicroLabel>
        <Text style={[styles.statValue, { color: theme.amber400 }, coloredLight]}>{stats.byType.championship ?? 0}</Text>
      </View>
    </View>
  );
}

// Gmail-style pagination — prev/next + jump-to-page input + page size pills
// (verbatim strings from web components/ui/pagination.tsx).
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
  const [sizeOpen, setSizeOpen] = useState(false);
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
        {/* HOF audit 2026-11-25 (dark AND light, live): the web renders ONE
            native <select> (53x21 — bg slate-900, border slate-700, radius 4,
            px-1.5 py-0.5, sans 10/15, native arrow) — not a pill row. Match
            the closed state pixel-for-pixel; the picker opens as an overlay
            menu above the box (native selects open upward near the screen
            bottom). */}
        <View style={styles.pagSizes}>
          <Pressable
            onPress={() => setSizeOpen((o) => !o)}
            accessibilityLabel="Rows per page"
            style={({ pressed }) => [styles.pagSizeBtn, pressed && styles.pressed]}
          >
            <Text style={styles.pagSizeText}>{pageSize}</Text>
            <ChevronDownIcon size={10} color={theme.mutedForeground} />
          </Pressable>
          {sizeOpen ? (
            <View style={styles.pagSizeMenu}>
              {PAGE_SIZES.map((opt) => (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setSizeOpen(false);
                    if (opt !== pageSize) {
                      playSfx('click');
                      haptic('tickOn');
                      onPageSizeChange(opt);
                    }
                  }}
                  style={({ pressed }) => [styles.pagSizeMenuItem, pageSize === opt ? styles.pagSizeActive : null, pressed && styles.pressed]}
                >
                  <Text style={[styles.pagSizeText, pageSize === opt ? styles.pagSizeTextActive : null]}>{opt}</Text>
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
          {/* web pagination.tsx:96 — ChevronLeft w-3 h-3; the Prev text span is
              `hidden sm:inline` → ICON-ONLY at phone width (web btn 34×22). */}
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

// ── TAB: My HOF Profile (web my-hof-tab.tsx) ─────────────────────────────────

function MyHofTab({
  loading,
  error,
  totalEntries,
  currentChips,
  milestoneEntries,
  championshipEntries,
  nextMilestone,
}: {
  loading: boolean;
  error: boolean;
  totalEntries: number;
  currentChips: number;
  milestoneEntries: MyEntry[];
  championshipEntries: MyEntry[];
  nextMilestone: NextMilestone | null;
}) {
  const styles = useStyles(makeStyles);
  // HOF audit 2026-11-25 (light, live): the [class*="text-…"] light catch-alls
  // recolor the emerald summary card, the target glyph and the badge line.
  const light = getThemeMode() === 'light';
  if (loading) {
    // D27 (web my-hof-tab.tsx:32): text-yellow-400 spinner.
    return <TabLoading label="Loading your HOF profile…" color={theme.yellow400} />;
  }

  if (error) {
    return (
      <Panel>
        <Text style={styles.myErrorText}>Could not load your HOF profile.</Text>
      </Panel>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {/* Summary card (web: border-yellow-500/20 bg-yellow-950/10 + border-emerald-500/20 bg-emerald-950/10).
          HOF audit 2026-11-25: card1 (emerald) flips in light to bg #ECFDF5 /
          border #6EE7B7 ([class*="bg-emerald-950"] catch-all); card0 keeps its
          yellow-950/10 + yellow-500/20 rgba tints in BOTH modes (no light rule). */}
      <View style={styles.summaryGrid}>
        <View style={[styles.summaryCard, { borderColor: 'rgba(234,179,8,0.2)', backgroundColor: 'rgba(66,32,6,0.1)' }]}>
          {/* web label sits in the parent's 24px line box (strut) */}
          <MicroLabel style={styles.cardLabel}>Your HOF Inductions</MicroLabel>
          <Text style={[styles.summaryValue, styles.summaryValueColored, { color: theme.yellow400 }]}>{totalEntries}</Text>
        </View>
        {/* HOF audit 2026-11-25 (light, live): the dark-tint literal must be
            BEFORE summaryCardEmerald — later array entries win, and the
            catch-all light flip (#ECFDF5 / #6EE7B7) never applied when the
            literal came last (card rendered gray-beige instead of mint). */}
        <View style={[styles.summaryCard, { borderColor: 'rgba(16,185,129,0.2)', backgroundColor: 'rgba(2,44,34,0.1)' }, styles.summaryCardEmerald]}>
          <MicroLabel style={styles.cardLabel}>Current Banked Chips</MicroLabel>
          <Text style={[styles.summaryValue, styles.summaryValueColored, { color: theme.emerald400 }]}>{fmtChips(currentChips)}c</Text>
        </View>
      </View>

      {/* Next milestone card */}
      {nextMilestone ? (
        <View style={styles.nextCard}>
          {/* D25 (web my-hof-tab.tsx:63): bg-gradient-to-br from-gold to-bronze */}
          <LinearGradient
            colors={[theme.gold, theme.bronze]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.nextIconBox}
          >
            {/* web :64 text-white → light catch-all flips the glyph to slate-900 */}
            <TargetIcon size={16} color={light ? theme.foreground : '#FFFFFF'} />
          </LinearGradient>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            {/* web mid column: label line box 24 (strut), name mt-0.5 2, badge mt-0.5 2 */}
            <MicroLabel style={styles.cardLabel}>Next Milestone Target</MicroLabel>
            <Text style={styles.nextName} numberOfLines={2}>
              {nextMilestone.name}
            </Text>
            <Text style={[styles.nextBadge, light ? styles.nextBadgeLight : null]} numberOfLines={1}>
              {nextMilestone.badge}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <MicroLabel style={styles.cardLabel}>Chips Needed</MicroLabel>
            <Text style={styles.nextNeeded}>{fmtChips(nextMilestone.chipsNeeded)}c</Text>
          </View>
        </View>
      ) : null}

      {/* Milestone entries */}
      {milestoneEntries.length > 0 ? (
        <View style={{ gap: 6 }}>
          <View style={styles.sectionHead}>
            {/* D22 (web my-hof-tab.tsx:82): <Sparkles className="w-3.5 h-3.5 text-yellow-400" /> */}
            <SparklesIcon size={14} color={theme.yellow400} />
            <Text style={styles.sectionTitleText}>Milestone Inductions</Text>
          </View>
          {milestoneEntries.map((e, i) => {
            const tier = TIER_MAP[e.milestoneTierId ?? ''];
            return (
              <View key={e.id || `mile-${i}`} style={styles.myRow}>
                <Text style={styles.myBadge}>{tier ? tier.badge.split(' ')[0] : '🏅'}</Text>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  {/* D23 (web my-hof-tab.tsx:96): e.title || tier?.name || 'Milestone' */}
                  <Text style={styles.myTitle} numberOfLines={1}>
                    {e.title || tier?.name || 'Milestone'}
                  </Text>
                  <Text style={styles.myMeta} numberOfLines={1}>
                    {fmtChips(e.chipsAtInduction)}c · {fmtDate(e.inductedAt)}
                  </Text>
                </View>
                <View style={styles.inductedPill}>
                  {/* web my-hof-tab.tsx:101: Check icon w-3 h-3 + " Inducted" */}
                  <CheckIcon size={12} color={theme.emerald400} />
                  <Text style={styles.inductedText}>Inducted</Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Championship entries */}
      {championshipEntries.length > 0 ? (
        <View style={{ gap: 6 }}>
          <View style={styles.sectionHead}>
            {/* D22 (web my-hof-tab.tsx:131): <Trophy className="w-3.5 h-3.5 text-amber-400" /> */}
            <TrophyIcon size={14} color={theme.amber400} />
            <Text style={styles.sectionTitleText}>Championship Inductions</Text>
          </View>
          {championshipEntries.map((e, i) => (
            <View key={e.id || `champ-${i}`} style={styles.myRow}>
              <Text style={styles.myBadge}>{badgeIcon(e.hofBadge)}</Text>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.myTitle} numberOfLines={1}>
                  {e.title || `Championship ${e.championshipYear || ''}`}
                </Text>
                <Text style={styles.myMeta} numberOfLines={1}>
                  Rank #{e.championshipRank ?? '?'} · {e.championshipYear || '?'} · {fmtChips(e.chipsAtInduction)}c
                </Text>
              </View>
              <View style={styles.inductedPill}>
                <CheckIcon size={12} color={theme.emerald400} />
                <Text style={styles.inductedText}>Inducted</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* No entries yet */}
      {milestoneEntries.length === 0 && championshipEntries.length === 0 && !nextMilestone ? (
        <View style={styles.emptyBox}>
          {/* web my-hof-tab.tsx:178 — Award icon w-8 h-8 (32px mobile) text-slate-600 mb-3 */}
          <AwardIcon size={32} color={theme.slate600} style={{ marginBottom: 12 }} />
          <Text style={styles.emptyText}>
            You haven&apos;t been inducted yet. Keep playing and banking chips to reach milestone thresholds or
            finish in the top 100 of the Annual Championship!
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// ── TAB: Champions Wing (web champions-tab.tsx) ──────────────────────────────

interface ChampionsTabProps {
  loading: boolean;
  year: number | null;
  years: number[];
  search: string;
  entries: InducteeEntry[];
  total: number;
  onYearChange: (year: number | null) => void;
  onSearchChange: (search: string) => void;
  /** Open the public dossier for an inductee (web ChampionsTab parity). */
  onInspectEntry?: (entry: InducteeEntry) => void;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

function ChampionsTab({
  loading,
  year,
  years,
  search,
  entries,
  total,
  onYearChange,
  onSearchChange,
  onInspectEntry,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: ChampionsTabProps) {
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState<string | null>(null);
  const currentYear = new Date().getFullYear();

  // Client-side search filter (refines the server-narrowed page, web parity)
  const filtered = useMemo(() => {
    if (!search) return entries;
    const q = search.toLowerCase();
    return entries.filter(
      (e) =>
        e.playerName.toLowerCase().includes(q) ||
        e.playerTag.toLowerCase().includes(q) ||
        (e.clanTag !== null && e.clanTag.toLowerCase().includes(q)),
    );
  }, [entries, search]);

  return (
    <View style={{ gap: 12 }}>
      {/* HOF audit 2026-11-25: web intro = ONE text block — <strong>CHAMPIONS WING</strong><br/>body —
          so title and body are consecutive 17.875px lines (leading-relaxed), NO gap. */}
      <View style={[styles.introBox, styles.introAmber]}>
        <Text style={styles.introTitleAmber}>CHAMPIONS WING</Text>
        <Text style={styles.introTextAmber}>
          Players inducted for finishing in the Top 100 of the Annual NaagMoney Championship. Ranks 1–100 earn
          permanent HOF status with unique badges.
        </Text>
      </View>

      {/* Year filter */}
      <View style={styles.filterRow}>
        <Text style={styles.filterLabel}>Year:</Text>
        {/* "All Years" = px-2 py-0.5 (tight); year pills = px-2.5 py-1 mobile (roomy) — web champions-tab.tsx :72/:81 */}
        <FilterPill active={year === null} label="All Years" onPress={() => onYearChange(null)} tone="amber" />
        {years.map((y) => (
          <FilterPill
            key={y}
            active={year === y}
            label={`${y}${y === currentYear ? ' (Current)' : ''}`}
            onPress={() => onYearChange(y)}
            tone="amber"
            density="roomy"
          />
        ))}
      </View>

      {/* Search */}
      <SearchRow value={search} onChangeText={onSearchChange} placeholder="Search name, tag, or clan…" variant="champions" />

      {/* Loading */}
      {loading ? (
        // D27 (web champions-tab.tsx:113): text-amber-400 spinner.
        <TabLoading label="Loading champions…" color={theme.amber400} />
      ) : null}

      {/* Truncation hint (list is capped per fetch) — D31: raw {total}, no grouping */}
      {!loading && total > entries.length ? (
        <Text style={styles.countHint}>
          Showing first {entries.length} of {total} inductees{search ? ' matching your search' : ''}
        </Text>
      ) : null}

      {/* Empty state */}
      {!loading && filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          {/* D28 (web champions-tab.tsx:127): text-[11px] text-slate-500 */}
          <Text style={styles.emptyTextSm}>
            {search.trim()
              ? `No champions found matching "${search}"`
              : year
                ? `No inductees for ${year} yet`
                : 'No championship inductees yet'}
          </Text>
        </View>
      ) : null}

      {/* Table */}
      {!loading && filtered.length > 0 ? (
        <View style={styles.listBox}>
          {filtered.map((entry, idx) => {
            const rank = entry.championshipRank ?? idx + 1;
            const key = entry.id || `${entry.playerTag}-${idx}`;
            const isExpanded = expanded === key;
            return (
              <View key={key} style={styles.rowCard}>
                <Pressable
                  onPress={() => setExpanded(isExpanded ? null : key)}
                  style={({ pressed }) => [styles.rowMainChamp, pressed && styles.pressed]}
                >
                  <Text style={[styles.rowRank, rank === 1 ? styles.rowRankGold : null]} numberOfLines={1}>
                    {rank === 1 ? '👑 #1' : rank === 2 || rank === 3 ? MEDALS[rank] : `#${rank}`}
                  </Text>
                  {/* web champions-tab.tsx:175: flag+name share ONE flex-1 span with gap-1 */}
                  <View style={styles.rowNameFlex}>
                    <Text style={styles.rowFlag}>{countryFlag(entry.country)}</Text>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {entry.playerName}
                    </Text>
                  </View>
                  <Text style={styles.rowBadge}>{badgeIcon(entry.hofBadge)}</Text>
                  <Text style={styles.rowChips}>{fmtChips(entry.chipsAtInduction)}c</Text>
                  <ChevronDownIcon size={16} color={theme.slate500} style={isExpanded ? styles.rowChevronOpen : null} />
                </Pressable>
                {isExpanded ? (
                  <View style={styles.rowExpandedChamp}>
                    <View style={styles.expMetaRow}>
                      {/* D21 (web champions-tab.tsx:188): playerTag only — no [CLAN] suffix */}
                      <Text style={styles.expMeta}>{entry.playerTag}</Text>
                      <Text style={styles.expMeta}>{fmtDate(entry.inductedAt)}</Text>
                    </View>
                    {entry.title ? <Text style={styles.expTitle}>{entry.title}</Text> : null}
                    {/* Inductee → dossier (web champions-tab.tsx:192 "View Profile") */}
                    {onInspectEntry ? (
                      <Pressable
                        onPress={() => onInspectEntry(entry)}
                        accessibilityLabel="View profile"
                        style={({ pressed }) => [styles.inspectBtn, pressed && styles.pressed]}
                      >
                        {/* web :192: <Eye className="w-2.5 h-2.5" /> — 10px icon */}
                        <EyeIcon size={10} color={theme.bronze} />
                        <Text style={styles.inspectBtnText}>View Profile</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Pagination — always show (even when 0 entries, so the UI is consistent + ready for when inductees are added) */}
      <PaginationBlock
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />
    </View>
  );
}

// ── TAB: Milestones Wing (web milestones-tab.tsx + milestones-table.tsx) ─────

interface MilestonesTabProps {
  loading: boolean;
  tierFilter: string;
  search: string;
  entries: InducteeEntry[];
  total: number;
  tierCounts: Record<string, number>;
  firstAchievers: HofStats['milestoneFirstAchievers'];
  myPlayerTag: string | null;
  highlightTag: string | null;
  onTierFilterChange: (filter: string) => void;
  onSearchChange: (search: string) => void;
  onFindMe: () => void;
  /** Open the public dossier for an inductee (web MilestonesTab parity —
   *  entry-based, same shape the web table passes through). */
  onInspectPlayer?: (entry: InducteeEntry) => void;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

function MilestonesTab({
  loading,
  tierFilter,
  search,
  entries,
  total,
  tierCounts,
  firstAchievers,
  myPlayerTag,
  highlightTag,
  onTierFilterChange,
  onSearchChange,
  onFindMe,
  onInspectPlayer,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: MilestonesTabProps) {
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Client-side refinement (server narrows by tier; this filters the loaded page)
  const filtered = useMemo(() => {
    let result = entries;
    if (tierFilter !== 'all') {
      result = result.filter((e) => e.milestoneTierId === tierFilter);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((e) =>
        e.playerName.toLowerCase().includes(q) ||
        e.playerTag.toLowerCase().includes(q) ||
        (e.clanTag !== null && e.clanTag.toLowerCase().includes(q)),
      );
    }
    return result;
  }, [entries, tierFilter, search]);

  return (
    <View style={{ gap: 12 }}>
      {/* HOF audit 2026-11-25: web intro = ONE text block (title <br/> body, with
          a bold "induction order" inside the body) — consecutive 17.875px lines. */}
      <View style={[styles.introBox, styles.introGold]}>
        {/* HOF audit 2026-11-25 (dark, live): the web intro is ONE text block —
            <strong>title</strong><br/> then a single flowing body paragraph
            ('Every player … inducted.' + 'Players are ranked by …' share one
            inline flow, NO forced break between the sentences). Rendering the
            body as two RN Texts forced an extra line box (intro h 111.4 vs
            web 93.5). One Text + nested bold spans replicates the web wrap
            exactly (title + 3 body lines). */}
        <Text style={styles.introTextGold}>
          <Text style={styles.introTitleGold}>PERMANENT MILESTONE IMMORTALITY</Text>
          {'\nEvery player who crosses a milestone threshold gets permanently inducted. Players are ranked by '}
          <Text style={styles.introStrong}>induction order</Text>
          {' — #1 is the first to achieve that tier.'}
        </Text>
      </View>

      {/* Search + Find Me toolbar */}
      <View style={{ gap: 8 }}>
        <SearchRow
          value={search}
          onChangeText={onSearchChange}
          placeholder="Search by player name, tag, or clan…"
          variant="milestones"
        />
        {/* web milestones-tab.tsx :84-112: the button is a flex-col/stretch item →
            FULL WIDTH on phone (368×30.5), content left-aligned. */}
        <Pressable onPress={onFindMe} style={({ pressed }) => [styles.findMeBtn, pressed && styles.pressed]}>
          {/* web milestones-tab.tsx:111 — <Crosshair className="w-3 h-3" /> Find Me */}
          <CrosshairIcon size={12} color={styles.findMeBtnText.color as string} />
          <Text style={styles.findMeBtnText}>Find Me</Text>
        </Pressable>
      </View>

      {/* Tier filter */}
      <View style={styles.filterRow}>
        <Text style={styles.filterLabel}>Filter:</Text>
        <FilterPill active={tierFilter === 'all'} label="All Tiers" onPress={() => onTierFilterChange('all')} />
        {HALL_OF_FAME_TIERS.map((t) => (
          <FilterPill
            key={t.id}
            active={tierFilter === t.id}
            label={`${t.badge.split(' ')[0]} ${tierShortLabel(t.name)}${tierCounts[t.id] ? ` (${tierCounts[t.id]})` : ''}`}
            onPress={() => onTierFilterChange(t.id)}
          />
        ))}
      </View>

      {/* Loading */}
      {loading ? (
        // D27 (web milestones-tab.tsx:146): text-yellow-400 spinner.
        <TabLoading label="Loading milestones…" color={theme.yellow400} />
      ) : null}

      {/* Truncation hint (list is capped per fetch) — D31: raw {total}, no grouping */}
      {!loading && total > entries.length ? (
        <Text style={styles.countHint}>
          Showing first {entries.length} of {total} inductees — earliest first
        </Text>
      ) : null}

      {/* Flat table */}
      {!loading && entries.length > 0 && !(filtered.length === 0 && search.trim()) ? (
        <View style={styles.listBox}>
          {filtered.map((entry, idx) => {
            const tier = TIER_MAP[entry.milestoneTierId ?? ''] ?? HALL_OF_FAME_TIERS[0];
            const rank = idx + 1; // induction order — earliest first
            const isFirst = firstAchievers[entry.milestoneTierId ?? '']?.userTag === entry.playerTag;
            const isMe = myPlayerTag !== null && entry.playerTag === myPlayerTag;
            const isHighlighted = highlightTag !== null && entry.playerTag === highlightTag;
            const key = entry.id || `${entry.playerTag}-${idx}`;
            const isExpanded = expanded === key;
            return (
              <View
                key={key}
                style={[
                  styles.rowCard,
                  isMe && !isExpanded ? styles.rowMe : null,
                  isHighlighted ? styles.rowHighlight : null,
                ]}
              >
                <Pressable
                  onPress={() => setExpanded(isExpanded ? null : key)}
                  style={({ pressed }) => [styles.rowMainMile, pressed && styles.pressed]}
                >
                  <Text style={[styles.rowRank, rank === 1 ? styles.rowRankGold : null]} numberOfLines={1}>
                    {rank === 1 ? '👑 #1' : rank === 2 || rank === 3 ? MEDALS[rank] : `#${rank}`}
                  </Text>
                  <Text style={styles.rowFlag}>{countryFlag(entry.country)}</Text>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {entry.playerName}
                  </Text>
                  {/* web milestones-table.tsx:112-119: First!/YOU pills are SIBLINGS of the
                      flex-1 name (gap-2 row) — between name and chips */}
                  {isFirst ? (
                    <View style={styles.pillFirst}>
                      <CheckIcon size={12} color={theme.emerald400} />
                      <Text style={styles.pillFirstText}>First!</Text>
                    </View>
                  ) : null}
                  {isMe ? (
                    <View style={styles.pillYou}>
                      <Text style={styles.pillYouText}>YOU</Text>
                    </View>
                  ) : null}
                  <Text style={styles.rowChips}>{fmtChips(entry.chipsAtInduction)}c</Text>
                  <ChevronDownIcon size={16} color={theme.slate500} style={isExpanded ? styles.rowChevronOpen : null} />
                </Pressable>
                {isExpanded ? (
                  <View style={styles.rowExpandedMile}>
                    <View style={styles.expMetaRow}>
                      <Text style={styles.expMeta}>
                        {entry.playerTag}
                        {entry.clanTag ? ` [${entry.clanTag}]` : ''}
                      </Text>
                      <Text style={styles.expMeta}>{fmtDate(entry.inductedAt)}</Text>
                    </View>
                    <Text style={styles.expTitle} numberOfLines={2}>
                      {tier.badge.split(' ')[0]} {tier.name}
                    </Text>
                    <Text style={styles.expThreshold}>{fmtChips(tier.chips)}c threshold</Text>
                    {/* Inductee → dossier (web milestones-table.tsx:133 "View Profile") */}
                    {onInspectPlayer ? (
                      <Pressable
                        onPress={() => onInspectPlayer(entry)}
                        accessibilityLabel="View profile"
                        style={({ pressed }) => [styles.inspectBtn, pressed && styles.pressed]}
                      >
                        <EyeIcon size={10} color={theme.bronze} />
                        <Text style={styles.inspectBtnText}>View Profile</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Empty states */}
      {!loading && entries.length === 0 ? (
        <View style={styles.emptyBox}>
          {/* D28 (web milestones-tab.tsx:173): text-[11px] text-slate-500 */}
          <Text style={styles.emptyTextSm}>No milestone inductees yet</Text>
        </View>
      ) : null}
      {!loading && entries.length > 0 && filtered.length === 0 && search.trim() ? (
        <View style={styles.emptySearchBox}>
          {/* web milestones-table.tsx:48 — mobile p-8 (32px) text-xs (12px) slate-500 */}
          <Text style={styles.emptySearchText}>{`No players found matching "${search}"`}</Text>
        </View>
      ) : null}

      {/* Pagination — Gmail-style */}
      <PaginationBlock
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />
    </View>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

export function HallOfFamePanel({ onToast, onInspectPlayer }: HallOfFameProps) {
  const styles = useStyles(makeStyles);
  const { player } = useAuth();

  // ── Shared state ──
  const [tab, setTab] = useState<HofTab>('my-hof');
  const [notice, setNotice] = useState<{ msg: string; tone: ToastTone } | null>(null);
  const aliveRef = useRef(true);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Stats bar state ──
  const [stats, setStats] = useState<HofStats | null>(null);

  // ── My HOF state ──
  const [myLoading, setMyLoading] = useState(false);
  const [myError, setMyError] = useState(false);
  const [myTotalEntries, setMyTotalEntries] = useState(0);
  const [myCurrentChips, setMyCurrentChips] = useState(0);
  const [myMilestoneEntries, setMyMilestoneEntries] = useState<MyEntry[]>([]);
  const [myChampionshipEntries, setMyChampionshipEntries] = useState<MyEntry[]>([]);
  const [myNextMilestone, setMyNextMilestone] = useState<NextMilestone | null>(null);

  // ── Champions state ──
  const [champLoading, setChampLoading] = useState(false);
  const [champYear, setChampYear] = useState<number | null>(null);
  const [champSearch, setChampSearch] = useState('');
  const [debouncedChampSearch, setDebouncedChampSearch] = useState('');
  const [champEntries, setChampEntries] = useState<InducteeEntry[]>([]);
  const [champTotal, setChampTotal] = useState(0);
  const [champPage, setChampPage] = useState(1);
  const [champPageSize, setChampPageSize] = useState(25);

  // ── Milestones state ──
  const [mileLoading, setMileLoading] = useState(false);
  const [mileTierFilter, setMileTierFilter] = useState<string>('all');
  const [mileSearch, setMileSearch] = useState('');
  const [mileEntries, setMileEntries] = useState<InducteeEntry[]>([]);
  const [mileTotal, setMileTotal] = useState(0);
  const [milePage, setMilePage] = useState(1);
  const [milePageSize, setMilePageSize] = useState(25);
  const [mileFirstAchievers, setMileFirstAchievers] = useState<HofStats['milestoneFirstAchievers']>({});
  const [highlightTag, setHighlightTag] = useState<string | null>(null);

  // ── Web notify parity: toast hook when wired, inline notice otherwise ──
  const notify = useCallback(
    (msg: string, tone: ToastTone = 'info') => {
      if (onToast) {
        onToast(msg, tone);
        return;
      }
      if (aliveRef.current) setNotice({ msg, tone });
    },
    [onToast],
  );

  // Auto-clear the inline notice
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => {
      if (aliveRef.current) setNotice(null);
    }, 3200);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // ── Fetch stats on mount (stats bar is optional, fail silently) ──
  useEffect(() => {
    let cancelled = false;
    apiJson<unknown>('/api/hof/stats')
      .then((data) => {
        if (!cancelled) setStats(normalizeStats(data));
      })
      .catch(() => {
        /* stats bar is optional, fail silently */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Fetch my-entries when tab is my-hof and player exists ──
  useEffect(() => {
    if (tab !== 'my-hof' || !player) return;
    let cancelled = false;
    setMyLoading(true);
    setMyError(false);
    apiJson<unknown>('/api/hof/my-entries')
      .then((data) => {
        if (cancelled) return;
        const d = asRecord(data);
        setMyTotalEntries(num(d.totalEntries, 0));
        setMyCurrentChips(num(d.currentChips, 0));
        setMyMilestoneEntries(toMyEntries(d.milestoneEntries));
        setMyChampionshipEntries(toMyEntries(d.championshipEntries));
        setMyNextMilestone(toNextMilestone(d.nextMilestone));
        setMyError(false);
      })
      .catch(() => {
        if (!cancelled) setMyError(true);
      })
      .finally(() => {
        if (!cancelled) setMyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, player]);

  // Debounce the champions search so typing doesn't fire a request per keystroke
  useEffect(() => {
    const t = setTimeout(() => setDebouncedChampSearch(champSearch), 300);
    return () => clearTimeout(t);
  }, [champSearch]);

  // Reset champions page to 1 when search/year changes
  useEffect(() => {
    setChampPage(1);
  }, [champSearch, champYear]);
  // Reset milestones page to 1 when search/tier filter changes
  useEffect(() => {
    setMilePage(1);
  }, [mileSearch, mileTierFilter]);

  // Fetch champions when tab changes or filters change
  useEffect(() => {
    if (tab !== 'champions') return;
    let cancelled = false;
    setChampLoading(true);
    const params = new URLSearchParams({
      type: 'championship',
      limit: String(champPageSize),
      offset: String((champPage - 1) * champPageSize),
    });
    if (champYear) params.set('year', String(champYear));
    if (debouncedChampSearch) params.set('search', debouncedChampSearch);
    apiJson<unknown>(`/api/hof/inductees?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        const d = asRecord(data);
        setChampEntries(toInductees(d.entries));
        setChampTotal(num(d.total, 0));
      })
      .catch(() => {
        if (!cancelled) {
          setChampEntries([]);
          setChampTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setChampLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, champYear, debouncedChampSearch, champPage, champPageSize]);

  // Fetch milestones when tab changes or filter changes
  useEffect(() => {
    if (tab !== 'milestones') return;
    let cancelled = false;
    setMileLoading(true);
    const params = new URLSearchParams({
      type: 'milestone',
      limit: String(milePageSize),
      offset: String((milePage - 1) * milePageSize),
    });
    if (mileTierFilter !== 'all') params.set('milestoneTier', mileTierFilter);
    apiJson<unknown>(`/api/hof/inductees?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        const d = asRecord(data);
        setMileEntries(toInductees(d.entries));
        setMileTotal(num(d.total, 0));
      })
      .catch(() => {
        if (!cancelled) {
          setMileEntries([]);
          setMileTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setMileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, mileTierFilter, milePage, milePageSize]);

  // Populate milestoneFirstAchievers from stats (web parity)
  useEffect(() => {
    if (!stats?.milestoneFirstAchievers) return;
    const hasReal = Object.values(stats.milestoneFirstAchievers).some(Boolean);
    if (hasReal) {
      setMileFirstAchievers(stats.milestoneFirstAchievers);
    }
  }, [stats]);

  // ── Derived ──
  const champYears = useMemo(() => {
    if (stats?.championshipYears && stats.championshipYears.length > 0) {
      return stats.championshipYears.map((y) => y.year).sort((a, b) => b - a);
    }
    return [];
  }, [stats]);

  // ── Inspect helper (web hall-of-fame.tsx inspectEntry parity) ──
  // The dossier modal refetches the full profile from the tag — only it is
  // needed here (web passes chipsAtInduction/achievedAt for the inspector;
  // the native dossier derives them server-side).
  function inspectEntry(entry: InducteeEntry) {
    if (!onInspectPlayer) return;
    onInspectPlayer(entry.playerTag);
  }

  // Find Me (Milestones Wing) — highlight the own row, else check the real HOF
  // record (same strings/flow as web; highlight replaces scrollIntoView).
  const handleFindMe = useCallback(async () => {
    const myTag = player?.userTag ?? null;
    const myRow = myTag ? mileEntries.find((e) => e.playerTag === myTag) : undefined;
    if (myRow && myTag) {
      setHighlightTag(myTag);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        if (aliveRef.current) setHighlightTag(null);
      }, 2000);
      notify('Found you in the milestones list!', 'success');
      return;
    }
    // The list shows the earliest inductees — before claiming the player isn't
    // inducted, check their actual HOF record.
    try {
      const data = asRecord(await apiJson<unknown>('/api/hof/my-entries'));
      if (num(data.totalEntries, 0) > 0) {
        notify(
          'You are inducted! This list shows the earliest 100 — see all your entries in the My HOF Profile tab.',
          'info',
        );
      } else {
        notify('You are not yet inducted into any milestone. Keep banking chips!', 'info');
      }
    } catch {
      notify('You are not yet inducted into any milestone. Keep banking chips!', 'info');
    }
  }, [player?.userTag, mileEntries, notify]);

  function switchTab(next: HofTab) {
    if (next === tab) return;
    playSfx('click');
    haptic('tickOn');
    setTab(next);
  }

  if (!player) {
    // D33 (web hall-of-fame.tsx:245): signed-out returns ONLY the NotSignedIn
    // card — no HOF header block. Web NotSignedIn primitive: rounded-2xl
    // border bg-slate-900/60 p-8 (32px), text-sm text-slate-400 centered.
    return (
      <Panel>
        <Text style={styles.signedOutText}>Not signed in.</Text>
      </Panel>
    );
  }

  // HOF audit 2026-11-25: the web panel root IS the card — rounded-2xl
  // border-slate-800/80 bg-slate-900/60 p-2.5 overflow-hidden (hall-of-fame.tsx
  // :248). Panel = theme.card + radius 16 + border + pad 10; gap 10 replicates
  // the web header/tabs/stats mb-2.5 rhythm; overflow hidden clips the glow.
  return (
    <Panel style={styles.rootCard}>
      {/* D24 (web hall-of-fame.tsx:249): yellow-500/10 glow — rgba(234,179,8,0.1) */}
      <GlowBlob color="rgba(234,179,8,0.1)" size={224} style={{ top: -48, right: -48 }} />
      {/* Header (web hall-of-fame.tsx — h2 text-base font-black text-white tracking-tight + p text-[11px] text-slate-400,
          border-b border-slate-800 pb-2.5 mb-2.5) */}
      <View style={styles.headerBlock}>
        <View style={styles.headerTitleRow}>
          <CrownIcon size={16} color={theme.yellow400} />
          <Text style={styles.headerTitle}>NaagMoney Hall of Fame & Esports Shrine</Text>
        </View>
        <Text style={styles.headerSub}>
          Permanent shrine for milestone achievers and championship legends. Every record is immutable and here
          forever.
        </Text>
      </View>

      {notice ? (
        <Text
          style={[
            styles.notice,
            {
              color:
                notice.tone === 'error'
                  ? theme.danger
                  : notice.tone === 'success'
                    ? theme.success
                    : theme.goldBright,
            },
          ]}
        >
          {notice.msg}
        </Text>
      ) : null}

      {/* Tabs */}
      <View style={styles.tabStrip}>
        {/* Web PanelTabBtn icons (w-3 h-3) — idle slate-500 / active yellow-300;
            light: idle #475569, active + icon #92400E (va-panel-tab-btn light rules). */}
        <HofTabBtn
          active={tab === 'my-hof'}
          icon={<StarIcon size={12} color={tab === 'my-hof' ? (styles.tabTextActive.color as string) : (styles.tabText.color as string)} />}
          label="My HOF Profile"
          onPress={() => switchTab('my-hof')}
        />
        <HofTabBtn
          active={tab === 'champions'}
          icon={<TrophyIcon size={12} color={tab === 'champions' ? (styles.tabTextActive.color as string) : (styles.tabText.color as string)} />}
          label="Champions Wing"
          onPress={() => switchTab('champions')}
        />
        <HofTabBtn
          active={tab === 'milestones'}
          icon={<SparklesIcon size={12} color={tab === 'milestones' ? (styles.tabTextActive.color as string) : (styles.tabText.color as string)} />}
          label="Milestones Wing"
          onPress={() => switchTab('milestones')}
        />
      </View>

      {/* Stats bar */}
      {stats ? <StatsBar stats={stats} /> : null}

      {/* ═══════════════════ TAB: My HOF Profile ═══════════════════ */}
      {tab === 'my-hof' ? (
        <MyHofTab
          loading={myLoading}
          error={myError}
          totalEntries={myTotalEntries}
          currentChips={myCurrentChips}
          milestoneEntries={myMilestoneEntries}
          championshipEntries={myChampionshipEntries}
          nextMilestone={myNextMilestone}
        />
      ) : null}

      {/* ═══════════════════ TAB: Champions Wing ═══════════════════ */}
      {tab === 'champions' ? (
        <ChampionsTab
          loading={champLoading}
          year={champYear}
          years={champYears}
          search={champSearch}
          entries={champEntries}
          total={champTotal}
          onYearChange={setChampYear}
          onSearchChange={setChampSearch}
          onInspectEntry={inspectEntry}
          page={champPage}
          pageSize={champPageSize}
          onPageChange={setChampPage}
          onPageSizeChange={(size) => {
            setChampPageSize(size);
            setChampPage(1);
          }}
        />
      ) : null}

      {/* ═══════════════════ TAB: Milestones Wing ═══════════════════ */}
      {tab === 'milestones' ? (
        <MilestonesTab
          loading={mileLoading}
          tierFilter={mileTierFilter}
          search={mileSearch}
          entries={mileEntries}
          total={mileTotal}
          tierCounts={stats?.milestoneCounts ?? {}}
          firstAchievers={mileFirstAchievers}
          myPlayerTag={player?.userTag ?? null}
          highlightTag={highlightTag}
          onTierFilterChange={setMileTierFilter}
          onSearchChange={setMileSearch}
          onFindMe={() => void handleFindMe()}
          onInspectPlayer={inspectEntry}
          page={milePage}
          pageSize={milePageSize}
          onPageChange={setMilePage}
          onPageSizeChange={(size) => {
            setMilePageSize(size);
            setMilePage(1);
          }}
        />
      ) : null}
    </Panel>
  );
}

// ── Styles (TRUE slate palette mapping of the web Tailwind classes) ───────────
// Theme-reactive factory — useStyles rebuilds on light/dark flip.
// HOF audit 2026-11-25: every box verified LIVE against the PWA at 390×844 in
// BOTH themes. Web line-height rule = 1.5 × font-size (inherited unitless from
// html, TW preflight) unless a TW text-* scale class sets its own (text-xs→16,
// text-sm→20, text-lg→28, text-base→24). CSS-strut: inline MicroLabels inside
// lh-24 parents occupy 24px line boxes (stat cells, summary cards, next-card).
function makeStyles() {
  const light = getThemeMode() === 'light';
  // Web light remap (globals.css:438-440): the [class*="text-amber-"] /
  // [class*="text-yellow-"] catch-alls also hit amber-200 / yellow-100, so the
  // intro boxes flip to deep amber #B45309 in light mode.
  const introAmber = light ? '#B45309' : '#FDE68A'; // text-amber-200
  const introGold = light ? '#B45309' : '#FEF08A'; // text-yellow-200
  return StyleSheet.create({
  // ── Panel root (web hall-of-fame.tsx:248 rounded-2xl border-slate-800/80
  //    bg-slate-900/60 p-2.5 overflow-hidden; Panel provides card/border/radius/pad) ──
  rootCard: { gap: 10, overflow: 'hidden' },

  // ── Notice ──
  notice: { color: theme.goldBright, fontSize: 11, lineHeight: 16.5, marginTop: -4 },

  // ── Signed-out (web _panel-primitives NotSignedIn: p-8 text-sm text-slate-400) ──
  signedOutText: { color: theme.mutedForeground, fontSize: 14, lineHeight: 21, textAlign: 'center', paddingVertical: 22 },

  // ── Header (web h2 text-base font-black tracking-tight lh 24 + p text-[11px] lh 16.5 mt-1,
  //    border-b border-slate-800 pb-2.5 — parent gap 10 provides the mb-2.5 rhythm) ──
  headerBlock: { paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: theme.border },
  // web h2 = flex items-center gap-1.5 (6px) with Crown w-4 h-4 text-yellow-400
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { fontSize: 16, lineHeight: 24, fontWeight: '900', fontFamily: sansFamily('900'), color: theme.foreground, letterSpacing: -0.4, flexShrink: 1 },
  headerSub: { fontSize: 11, lineHeight: 16.5, color: theme.mutedForeground, marginTop: 4, fontWeight: light ? '700' : '400' },

  // ── Tabs (web: bg-slate-950 p-1 rounded-xl(14) border-slate-800/60 strip + PanelTabBtn yellow) ──
  tabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/60 (D34: rgba(30,41,59,*) → border)
    borderRadius: 14, // rounded-xl — web scale xl=14 (LIVE: 14px)
    padding: 4,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10, // rounded-lg = 10px (LIVE) — h 25 = 15 lh + 8 + 2 border
    borderWidth: 1,
    borderColor: 'transparent',
  },
  // PanelTabBtn yellow active — dark: yellow-500/20 bg + /40 border + yellow-300 text;
  // light: .va-panel-tab-btn[data-active=true] → #fef3c7 / #f59e0b / #92400e.
  tabBtnActive: light
    ? { borderColor: '#F59E0B', backgroundColor: '#FEF3C7' }
    : { borderColor: 'rgba(234,179,8,0.4)', backgroundColor: 'rgba(234,179,8,0.2)' },
  tabText: { color: light ? '#475569' : theme.slate500, fontSize: 10, lineHeight: 15, fontWeight: '700' }, // PanelTabBtn idle (light rule :670 #475569)
  tabTextActive: { color: light ? '#92400E' : theme.yellow300 }, // yellow-300 dark / #92400e light (rule :665)

  // ── D27 loading row (web hof/*: py-10, Loader2 20px, ml-2 text-xs text-slate-400) ──
  loadingRow: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: 8 },
  loadingText: { color: theme.mutedForeground, fontSize: 12, lineHeight: 16 },

  // ── Stats bar (web: grid-cols-2 gap-2 p-2.5 rounded-xl border-slate-800/60 bg-slate-950/80;
  //    cell h 72 = 2×24 line boxes + mt-1 4 + value lh 20 → wrap, no shrink) ──
  statsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: 14, // rounded-xl (LIVE)
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/60 (D34)
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (D34)
  },
  statCell: { flex: 1, minWidth: '45%', alignItems: 'center', gap: 4 },
  // web MicroLabel + text-[11px]: fs 11, tracking-widest 1.1, lh = 1.5×11 = 16.5
  // BUT the cell's line boxes are 24px (parent lh 24 strut) → RN lh 24.
  statLabel: { fontSize: 11, lineHeight: 24, letterSpacing: 1.1 },
  statValue: { color: theme.foreground, fontSize: 14, lineHeight: 20, fontWeight: '900', fontFamily: monoFamily('900') },

  // ── Intro boxes (web: rounded-xl p-2.5 text-[11px] leading-relaxed lh 17.875;
  //    title <br/> body = consecutive lines, NO gap; champions = amber, milestones = yellow) ──
  introBox: { borderRadius: 14, borderWidth: 1, padding: 10, gap: 0 },
  // HOF audit 2026-11-25 (light, live): html.light flips bg-amber-950/10 →
  // amber-50 #FFFEB and border-amber-500/30 → amber-300 #FCD34D (LIVE PWA).
  // NOTE: bg-yellow-950/10 (milestones) has NO light rule — keeps its tint.
  introAmber: light
    ? { borderColor: '#FCD34D', backgroundColor: '#FFFBEB' }
    : { borderColor: 'rgba(245,158,11,0.3)', backgroundColor: 'rgba(69,26,3,0.1)' },
  introGold: { borderColor: 'rgba(234,179,8,0.3)', backgroundColor: 'rgba(66,32,6,0.1)' },
  // HOF audit 2026-11-25 (light, live): the html.light catch-als bold the
  // intro text — amber-200 body/title → fw700, the <strong> title → fw900
  // (LIVE: strong computed fw900 in light, fw700 in dark). Dark: title 700 /
  // body 400 (leading-relaxed wraps then match the web per-mode).
  introTitleAmber: { color: introAmber, fontSize: 11, lineHeight: 17.875, fontWeight: light ? '900' : '700' },
  introTitleGold: { color: introGold, fontSize: 11, lineHeight: 17.875, fontWeight: light ? '900' : '700' },
  introTextAmber: { color: introAmber, fontSize: 11, lineHeight: 17.875, fontWeight: light ? '700' : '400' },
  introTextGold: { color: introGold, fontSize: 11, lineHeight: 17.875, fontWeight: light ? '700' : '400' },
  // D32: <strong>induction order</strong> inside the milestones intro body.
  introStrong: { fontWeight: '700' },

  // ── Filters + search (web: rounded-full font-mono text-[11px] lh 16.5 font-bold pills;
  //    tight = px-2 py-0.5 → h 22.5, roomy = px-2.5 py-1 → h 26.5; light idle = slate-200/300) ──
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  filterLabel: {
    color: theme.info,
    fontSize: 11,
    lineHeight: 16.5,
    fontFamily: monoFamily(),
    textTransform: 'uppercase',
    letterSpacing: 1.1, // tracking-widest = 0.1em @ 11px (LIVE 1.1px)
    fontWeight: light ? '700' : '400', // light: text-slate-500 → bold
  },
  pill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
    // px-2 py-0.5 (tight) — h 22.5 = 16.5 + 4 + 2 border
    paddingHorizontal: 8,
    paddingVertical: 2,
    justifyContent: 'center',
    maxWidth: '100%',
  },
  // champions YEAR pills (web champions-tab.tsx:81): px-2.5 py-1 → h 26.5
  pillRoomy: { paddingHorizontal: 10, paddingVertical: 4 },
  // light idle pills: rounded-full.bg-slate-950 → #e2e8f0 / #cbd5e1 (globals.css:408-413)
  pillIdleLight: light ? { backgroundColor: '#E2E8F0', borderColor: '#CBD5E1' } : {},
  pillActive: { borderColor: 'rgba(234,179,8,0.4)', backgroundColor: 'rgba(234,179,8,0.2)' },
  // Champions year-filter active pill (bg-amber-500/20 border-amber-500/40 text-amber-300;
  // light: .bg-amber-500/20 → #fef3c7 + #f59e0b)
  pillActiveAmber: light
    ? { borderColor: '#F59E0B', backgroundColor: '#FEF3C7' }
    : { borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.2)' },
  pillText: { color: theme.info, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },
  pillTextActive: { color: theme.yellow300 }, // text-yellow-300 (D34)
  pillTextActiveAmber: { color: theme.amber300 }, // text-amber-300 (D34)
  // Champions search (web champions-tab.tsx :89-108): transparent row + boxed input
  searchRowTransparent: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // input box: px-2.5 py-1 rounded-lg border-slate-800 bg-slate-950 → h 26.5
  searchInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  // Milestones search (web milestones-tab.tsx :64): row IS the box — p-1 rounded-xl
  // border-slate-800 bg-slate-950/80 → h 26.5 with bare transparent input
  searchPanelBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    padding: 4,
  },
  searchInput: { flex: 1, color: theme.foreground, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily(), paddingVertical: 0 },
  searchClear: { paddingHorizontal: 4, paddingVertical: 4, justifyContent: 'center' },
  searchClearText: { color: theme.info, fontSize: 13, lineHeight: 14 },
  // Find Me (web milestones-tab.tsx :109): full-width stretch item, px-2.5 py-1.5
  // rounded-lg → 30.5 tall, content LEFT; light: .bg-yellow-500/15 → #fef3c7/#fcd34d/#92400e
  findMeBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? '#FCD34D' : 'rgba(234,179,8,0.4)',
    backgroundColor: light ? '#FEF3C7' : 'rgba(234,179,8,0.15)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  findMeBtnText: { color: light ? '#92400E' : theme.yellow300, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },

  // ── Hints + empty states (web: text-[11px] font-mono text-slate-600 hint;
  //    rounded-2xl border-slate-800 bg-slate-950/80 empty boxes p-5 → 20px) ──
  countHint: { color: theme.slate600, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily(), textAlign: 'center' },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (D34)
    padding: 20,
    alignItems: 'center',
  },
  // My-HOF "not inducted" copy (web my-hof-tab.tsx:179): text-xs leading-relaxed → 12/19.5.
  emptyText: { color: theme.mutedForeground, fontSize: 12, textAlign: 'center', lineHeight: 19.5 },
  // Champions/milestones empty boxes (D28 — web :127/:173): text-[11px] lh 16.5 text-slate-500.
  emptyTextSm: { color: theme.slate500, fontSize: 11, textAlign: 'center', lineHeight: 16.5, fontWeight: light ? '700' : '400' }, // light: text-slate-500 → #1e293b + bold (globals.css)
  // Milestones no-match box (web milestones-table.tsx:48): p-8 (32px) text-xs (12/16) slate-500.
  emptySearchBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
    padding: 32,
    alignItems: 'center',
  },
  emptySearchText: { color: theme.slate500, fontSize: 12, textAlign: 'center', lineHeight: 16 },

  // ── Tables (web: rounded-2xl border-slate-800/60 bg-slate-950/80, divide-y divide-slate-900,
  //    mobile rows inherit fs 16 / lh 24 from the panel root — rank/flag/name/chips 16, badge 14/20) ──
  listBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${theme.border}99`,
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (D34)
    overflow: 'hidden',
  },
  rowCard: { borderBottomWidth: 1, borderBottomColor: theme.slate900 },
  rowMe: { backgroundColor: 'rgba(234,179,8,0.1)' },
  rowHighlight: { borderWidth: 2, borderColor: 'rgba(250,204,21,0.6)' },
  // D29 (web champions-tab.tsx:172): p-2 — 8px collapsed row padding; h 42 = 24 lh + 16 + border
  rowMainChamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
  },
  // D29 (web milestones-table.tsx:105): p-3 — 12px collapsed row padding
  rowMainMile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
  },
  // web rank span: font-mono text-slate-400 font-bold w-8 — fs 16 lh 24 inherited
  rowRank: {
    width: 32,
    color: theme.mutedForeground,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  rowRankGold: { color: theme.yellow400 },
  // web champions row: flag+name share one flex-1 items-center gap-1 span
  rowNameFlex: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowFlag: { fontSize: 16, lineHeight: 24 },
  rowName: { color: theme.foreground, fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1 },
  rowBadge: { fontSize: 14, lineHeight: 20 },
  rowChips: { color: theme.emerald400, fontSize: 16, lineHeight: 24, fontWeight: '700', fontFamily: monoFamily('700') },
  // Rows use ChevronDownIcon (16px slate-500 — web w-4 h-4 text-slate-500) — rotates 180° when expanded
  rowChevronOpen: { transform: [{ rotate: '180deg' }] },
  // Champions expanded (web champions-tab.tsx:185): px-2 pb-2 pt-0 + inner border-t pt-2 space-y-1
  rowExpandedChamp: {
    borderTopWidth: 1,
    borderTopColor: `${theme.border}80`,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 4,
  },
  // Milestones expanded (web milestones-table.tsx:125): px-3 pb-3 pt-0 + inner border-t pt-2 space-y-1
  rowExpandedMile: {
    borderTopWidth: 1,
    borderTopColor: `${theme.border}80`,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 4,
  },
  // expanded container = text-[11px] → lh 16.5 (1.5×11) on every child line
  expMetaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  expMeta: { color: theme.info, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily() },
  expTitle: { color: theme.slate300, fontSize: 11, lineHeight: 16.5 },
  expThreshold: { color: theme.info, fontSize: 11, lineHeight: 16.5 },
  // "View Profile" inspect pills (web: bg-bronze/15 border border-bronze/30 text-bronze,
  // mt-1.5 px-2 py-0.5 rounded-md text-[10px] + Eye w-2.5 h-2.5 gap-1) → h 21
  inspectBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(97,68,32,0.3)',
    backgroundColor: 'rgba(97,68,32,0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 6,
  },
  // D30 (web champions-tab.tsx:192 / milestones-table.tsx:133): text-bronze font-bold.
  inspectBtnText: { color: theme.bronze, fontSize: 10, lineHeight: 15, fontWeight: '700' },

  // ── Row pills (web: First! = emerald-500/10 pill + Check 12px gap-0.5; YOU = yellow-500/10 rounded(4) badge) ──
  pillFirst: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    backgroundColor: 'rgba(16,185,129,0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pillFirstText: { color: theme.emerald400, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily() },
  pillYou: {
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(234,179,8,0.3)',
    backgroundColor: 'rgba(234,179,8,0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pillYouText: { color: theme.yellow400, fontSize: 11, lineHeight: 16.5, fontWeight: '700', fontFamily: monoFamily('700') },

  // ── My HOF tab (web my-hof-tab.tsx mobile: grid-cols-1 gap-2.5 summary cards p-2.5 rounded-xl;
  //    label line box 24 (strut) + value mt-1 lh 28 → card h 78; next-card h 82.5) ──
  summaryGrid: { gap: 10 },
  summaryCard: {
    borderRadius: 14, // rounded-xl (LIVE)
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  // light: [class*="bg-emerald-950"] → #ecfdf5 + border #6ee7b7 (globals.css:344-347)
  summaryCardEmerald: light ? { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' } : {},
  // MicroLabel strut: web labels sit in the parent's 24px line box
  cardLabel: { lineHeight: 24 },
  summaryValue: { color: theme.foreground, fontSize: 18, lineHeight: 28, fontWeight: '900', fontFamily: monoFamily('900') },
  // light: colored values flip to fw 700 via [class*="text-yellow-/emerald-"] (fw700 !important)
  summaryValueColored: light ? { fontWeight: '700' } : {},
  nextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? 'rgba(180,83,9,0.2)' : 'rgba(171,128,0,0.2)', // border-gold/20 (--gold #AB8000 dark LIVE / #B45309 light)
    backgroundColor: 'rgba(57,40,21,0.1)', // bg-bronze-dark/10 (#392815 LIVE, same both modes)
    padding: 10,
  },
  nextIconBox: {
    width: 36,
    height: 36,
    borderRadius: 14, // rounded-xl (LIVE 14px)
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextName: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  nextBadge: { color: theme.goldBright, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily() },
  // HOF audit 2026-11-25 (light, live): [class*="text-gold-bright"] flips to
  // amber-700 #B45309 + fw700; dark keeps #BB9100 / fw400.
  nextBadgeLight: { color: '#B45309', fontWeight: '700' },
  // D26 (web my-hof-tab.tsx:73): text-reward — light flips to #047857 (fw stays 900).
  nextNeeded: { color: theme.reward, fontSize: 14, lineHeight: 20, fontWeight: '900', fontFamily: monoFamily('900') },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitleText: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  myRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14, // rounded-xl (LIVE)
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (D34)
    padding: 8,
  },
  myBadge: { fontSize: 16, lineHeight: 24 },
  myTitle: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  myMeta: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily() },
  inductedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    backgroundColor: 'rgba(16,185,129,0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  inductedText: { color: theme.emerald400, fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily() },
  myErrorText: { color: theme.info, fontSize: 14, textAlign: 'center', paddingVertical: 20 },

  // ── Pagination (web components/ui/pagination.tsx: px-4 py-2.5 border-t border-slate-800/60
  //    bg-slate-950/40, slate-700 borders, slate-900 selects, mono range/total, fs 10 lh 15) ──
  pagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border, // border-slate-800/60 (D34)
    backgroundColor: theme.cardAlt, // bg-slate-950/40 (D34)
  },
  pagLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  pagRange: { color: theme.mutedForeground, fontSize: 10, lineHeight: 15, fontFamily: monoFamily(), fontWeight: light ? '700' : '400' },
  pagDiv: { color: theme.slate700, fontSize: 10, lineHeight: 15, fontWeight: light ? '700' : '400' },
  pagPerPage: {
    color: theme.info,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  // HOF audit 2026-11-25: web <select> (LIVE dark 53x21 / light 54x21) —
  // bg slate-900, border slate-700, radius 4, px-1.5 py-0.5, value = SANS
  // 10/15 + native arrow. minWidth 53 pins the intrinsic widest-option width
  // (Chrome sizes the select to the longest option — '250' — not the value).
  pagSizes: { flexDirection: 'row', position: 'relative', marginLeft: -6 }, // web nests the select INSIDE the label (gap-1.5 = 6) — compensate the row's gap-3 (12)
  pagSizeBtn: {
    minWidth: 53,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 3,
    borderWidth: 1,
    borderColor: theme.slate700,
    backgroundColor: theme.slate900,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2, // select py-0.5 → h 21
  },
  // overlay menu — opens ABOVE the box (pagination sits at the screen bottom;
  // native selects open upward when the dropdown would overflow).
  pagSizeMenu: {
    position: 'absolute',
    bottom: 25,
    left: 0,
    minWidth: 53,
    borderWidth: 1,
    borderColor: theme.slate700,
    backgroundColor: theme.slate900,
    borderRadius: 4,
    overflow: 'hidden',
  },
  pagSizeMenuItem: { paddingHorizontal: 6, paddingVertical: 3 },
  pagSizeActive: { borderColor: theme.goldBright, backgroundColor: `${theme.goldBright}1A` },
  pagSizeText: { color: theme.foreground, fontSize: 10, lineHeight: 15, fontFamily: sansFamily(), fontWeight: '400' },
  pagSizeTextActive: { color: theme.goldBright },
  pagRight: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pagNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: theme.slate700,
    borderRadius: 10, // rounded-lg (LIVE)
    paddingHorizontal: 10,
    paddingVertical: 4, // py-1 → h 22 (icon-only at phone width)
    // light: hover:bg-slate-800 catch-all paints the button #f8fafc (LIVE)
    backgroundColor: light ? '#F8FAFC' : 'transparent',
  },
  pagDisabled: { opacity: 0.3 },
  pagPageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pagInput: {
    width: 40,
    backgroundColor: theme.slate900,
    borderWidth: 1,
    borderColor: theme.slate700,
    borderRadius: 4,
    color: theme.foreground,
    fontSize: 10,
    lineHeight: 15,
    fontFamily: monoFamily(),
    textAlign: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2, // py-0.5 → h 21
    fontWeight: light ? '700' : '400',
  },
  pagTotal: { color: theme.foreground, fontSize: 10, lineHeight: 15, fontFamily: monoFamily(), fontWeight: light ? '700' : '400' },

  // ── Shared ──
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  });
}
export default HallOfFamePanel;
