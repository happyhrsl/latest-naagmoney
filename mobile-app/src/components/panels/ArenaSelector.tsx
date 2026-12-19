// ============================================================================
// ArenaSelector.tsx — 30 competitive tiers + 3 practice arenas (web parity)
// ============================================================================
// Web arena-selector.tsx has an ONLINE / PRACTICE mode toggle:
//   · ONLINE  → the 30 competitive tiers (10c → 1B Arena Entry), server-authoritative
//     multiplayer, live per-arena player counts (GET /api/arena-stats, 5s poll).
//   · PRACTICE → the 3 offline arenas (Easy / Medium / Hard) — free, no Arena Entry,
//     played locally against the on-device bot engine (500 AI snakes).
// This component mirrors that exactly: joins go through onJoin (online, gated)
// or onJoinOffline (local practice, no gate).
//
// FIX-7 (audit): /api/arena-stats returns a Record keyed by arena id —
//   Record<arenaId, { players, maxPlayers, regions, shards }> — NOT the legacy
//   `{ arenas: [...] }` array this file used to assume. Calling `.find()` on it
//   threw TypeError on the first successful poll. The payload is now parsed
//   defensively (both shapes tolerated) and the web-parity lobby info is
//   rendered: players/maxPlayers for the player's region, sibling-shard rows
//   with FRESH badges, Arena Entry affordability states (bankedChips vs buyIn,
//   web copy verbatim) and the "Jump to highest affordable" shortcut.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  Animated,
  Platform,
} from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  ALL_ARENAS,
  JADE_CORRIDOR_TIER_ID,
  PRACTICE_TIERS,
  REGIONS,
  REGION_NAMES,
  VALID_REGIONS,
  regionOf,
} from '@/lib/game-config';
import { resolveOfflineBotTarget } from '@/lib/offline/config';
import { storage } from '@/lib/storage';
import { useAuth } from '@/state/AuthProvider';
import { LinearGradient } from 'expo-linear-gradient';
import { monoFamily } from '@/lib/fonts';

// Local structural type — the shared game-config copy does not export it
type RegionChoice = 'auto' | (typeof VALID_REGIONS)[number];
import { theme, EmptyState, useStyles, getThemeMode, toast } from '@/components/ui';
import { UsersIcon, SwordsIcon, FilterIcon, PlayIcon, ZapIcon, GlobeIcon, ChevronRightIcon } from '@/lib/icons';
import { ArenaChoiceModal } from '@/components/modals/ArenaChoiceModal';
import { chipFull, chipShort } from '@/lib/format-chips';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';

// Server-side online arena population cap (alive real players + bots combined,
// snake/config.ts ONLINE_ARENA_PLAYER_CAP). The arena-stats route always sends
// maxPlayers = this value; kept local as the display fallback when the payload
// omits or garbles it.
const ONLINE_ARENA_PLAYER_CAP = 500;

// Dynamic Arena Scaling (web lib/snake/config.ts:742-751): when the selected
// arena's real-player count reaches this threshold it is "in the buffer zone"
// and the join shows the ArenaChoiceModal (crowded vs fresh regional table).
// Web reads NEXT_PUBLIC_ARENA_SCALING_THRESHOLD (default 450); native pins the
// production default.
const ARENA_SCALING_THRESHOLD = 450;

// ── /api/arena-stats response parsing (FIX-7) ────────────────────────────────
// REAL server shape (venom-arena-client/src/app/api/arena-stats/route.ts):
//   Record<arenaId, {
//     players: number;    // real players in the tier's primary rooms
//     maxPlayers: number; // ONLINE_ARENA_PLAYER_CAP (500)
//     regions: Record<regionCode, number>;
//     shards: Record<'tier-1:EU:2', { players: number; maxPlayers: number }>;
//   }>
// Legacy tolerance: an older proxy may emit [{ arenaId, players, bots }].
export interface ArenaShardStat {
  players: number;
  maxPlayers: number;
}

export interface ArenaStatsEntry {
  players: number;
  maxPlayers: number;
  regions: Record<string, number>;
  shards: Record<string, ArenaShardStat>;
}

export type ArenaStatsMap = Record<string, ArenaStatsEntry>;

function asFiniteNum(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function parseRecordOfNumbers(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = asFiniteNum(v);
    }
  }
  return out;
}

function parseShards(value: unknown): Record<string, ArenaShardStat> {
  const out: Record<string, ArenaShardStat> = {};
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) continue;
      const o = v as Record<string, unknown>;
      out[k] = {
        players: asFiniteNum(o.players),
        maxPlayers: asFiniteNum(o.maxPlayers, ONLINE_ARENA_PLAYER_CAP),
      };
    }
  }
  return out;
}

/** Defensive parse of the /api/arena-stats payload — never trust the wire.
 *  Accepts the current Record shape and the legacy array shape; anything else
 *  yields an empty map (counts render as "— / 500") instead of crashing. */
export function parseArenaStats(raw: unknown): ArenaStatsMap {
  const out: ArenaStatsMap = {};
  if (raw === null || typeof raw !== 'object') return out;

  if (Array.isArray(raw)) {
    // Legacy [{ arenaId, players, bots }] shape.
    for (const item of raw) {
      if (item === null || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const id = typeof o.arenaId === 'string' ? o.arenaId : '';
      if (id === '') continue;
      out[id] = {
        players: asFiniteNum(o.players),
        maxPlayers: ONLINE_ARENA_PLAYER_CAP,
        regions: {},
        shards: {},
      };
    }
    return out;
  }

  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (id === '' || v === null || typeof v !== 'object' || Array.isArray(v)) continue;
    const o = v as Record<string, unknown>;
    out[id] = {
      players: asFiniteNum(o.players),
      maxPlayers: asFiniteNum(o.maxPlayers, ONLINE_ARENA_PLAYER_CAP),
      regions: parseRecordOfNumbers(o.regions),
      shards: parseShards(o.shards),
    };
  }
  return out;
}

// Web arena-selector.tsx:50-57 — difficulty filter groups + counts.
const DIFFICULTY_GROUPS: { label: string; difficulty: string | null; accent: string }[] = [
  { label: 'All', difficulty: null, accent: '#94a3b8' },
  { label: 'Beginner', difficulty: 'Beginner', accent: '#34d399' },
  { label: 'Medium', difficulty: 'Medium', accent: '#fbbf24' },
  { label: 'High Stakes', difficulty: 'High Stakes', accent: '#fb7185' },
  { label: 'Extreme', difficulty: 'Extreme', accent: '#f87171' },
  { label: 'Legendary', difficulty: 'Legendary', accent: '#facc15' },
];

// Web tier.color strings are Tailwind class lists
// (bg-emerald-500/10 border-emerald-500/30 text-emerald-400). Parse them
// into RN hexes with the Tailwind v3 palette.
const TW_PALETTE: Record<string, Record<string, string>> = {
  emerald: { '300': '#6ee7b7', '400': '#34d399', '500': '#10b981' },
  cyan: { '300': '#67e8f9', '400': '#22d3ee', '500': '#06b6d4' },
  teal: { '300': '#5eead4', '400': '#2dd4bf', '500': '#14b8a6' },
  amber: { '300': '#fcd34d', '400': '#fbbf24', '500': '#f59e0b' },
  orange: { '300': '#fdba74', '400': '#fb923c', '500': '#f97316' },
  rose: { '300': '#fda4af', '400': '#fb7185', '500': '#f43f5e' },
  red: { '300': '#fca5a5', '400': '#f87171', '500': '#ef4444' },
  pink: { '300': '#f9a8d4', '400': '#f472b6', '500': '#ec4899' },
  purple: { '300': '#d8b4fe', '400': '#c084fc', '500': '#a855f7' },
  fuchsia: { '300': '#f0abfc', '400': '#e879f9', '500': '#d946ef' },
  sky: { '300': '#7dd3fc', '400': '#38bdf8', '500': '#0ea5e9' },
  lime: { '300': '#bef264', '400': '#a3e635', '500': '#84cc16' },
  yellow: { '300': '#fde047', '400': '#facc15', '500': '#eab308' },
};

function twClassColor(cls: string): string {
  const m = /^([a-z]+)-(\d{3})$/.exec(cls);
  if (!m) return '#94a3b8';
  return TW_PALETTE[m[1]]?.[m[2]] ?? '#94a3b8';
}

// ── html.light remaps for the tier color classes (globals.css:435-463) ──────
// Tier `color` strings look like "bg-emerald-500/10 border-emerald-500/30
// text-emerald-400". In light mode the TEXT family remaps broadly
// ([class*="text-emerald-"] → #047857 …), but the translucent SURFACES only
// remap for the five families with explicit .bg-<c>-500/10 rules
// (emerald/amber/red/rose/yellow — globals.css:481-513). teal/violet/purple
// have NO light rules — they keep their dark rgba in light mode.
const TW_LIGHT_TEXT: Record<string, string> = {
  emerald: '#047857', // w700
  cyan: '#0E7490', // w700
  amber: '#B45309', // w700
  yellow: '#B45309', // w700
  orange: '#B45309', // w700
  rose: '#B91C1C', // w800
  red: '#B91C1C', // w800
  pink: '#BE185D', // w700
};

const TW_LIGHT_SURFACE: Record<string, { bg: string; border: string }> = {
  'emerald-500': { bg: '#ECFDF5', border: '#6EE7B7' }, // html.light .bg-emerald-500/10
  'amber-500': { bg: '#FEF3C7', border: '#FCD34D' }, // .bg-amber-500/10
  'red-500': { bg: '#FEF2F2', border: '#FCA5A5' }, // .bg-red-500/10
  'rose-500': { bg: '#FEF2F2', border: '#FCA5A5' }, // .bg-rose-500/10
  'yellow-500': { bg: '#FEF3C7', border: '#FCD34D' }, // .bg-yellow-500/10
};

function parseTierColor(
  color: string,
  light: boolean,
): { text: string; bg: string; border: string; weight: '700' | '800' } {
  let text = '#94a3b8';
  let bg = 'rgba(148,163,184,0.1)';
  let border = 'rgba(148,163,184,0.3)';
  const textM = /text-([a-z]+-\d{3})/.exec(color);
  if (textM) {
    text = light && TW_LIGHT_TEXT[textM[1]] ? TW_LIGHT_TEXT[textM[1]] : twClassColor(textM[1]);
  }
  const bgM = /bg-([a-z]+-\d{3})\/(\d+)/.exec(color);
  const lightSurface = bgM && light ? TW_LIGHT_SURFACE[`${bgM[1]}-${bgM[2]}`] : undefined;
  if (bgM) {
    if (lightSurface) {
      // html.light .bg-<c>-500/10 pins BOTH the surface and its border color.
      bg = lightSurface.bg;
      border = lightSurface.border;
    } else {
      const hex = twClassColor(`${bgM[1]}-${bgM[2]}`);
      const a = Number(bgM[3]) / 100;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      bg = `rgba(${r},${g},${b},${a})`;
    }
  }
  const borderM = /border-([a-z]+-\d{3})\/(\d+)/.exec(color);
  if (borderM && !lightSurface) {
    const hex = twClassColor(`${borderM[1]}-${borderM[2]}`);
    const a = Number(borderM[3]) / 100;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    border = `rgba(${r},${g},${b},${a})`;
  }
  // html.light accent text weights: rose/red → 800, everything else → 700.
  const weight: '700' | '800' =
    light && (textM?.[1] === 'rose' || textM?.[1] === 'red') ? '800' : '700';
  return { text, bg, border, weight };
}

const DIFFICULTY_COLOR: Record<string, string> = {
  Beginner: theme.success,
  Medium: theme.warning,
  'High Stakes': theme.goldBright,
  Extreme: theme.danger,
  Legendary: '#fbbf24',
};

// Shared pulsing status dot (web `animate-pulse`) — Animated opacity 1 → 0.4 → 1.
// Used by the server chip's region dot and the tier rows' Online column.
// Web dot is bg-emerald-500 (#10B981) — globals.css has NO html.light remap
// for plain bg-emerald-500, so it stays #10B981 in BOTH themes. A theme token
// here would wrongly flip to #059669 in light mode.
function PulseDot({ size = 6, color = '#10B981' }: { size?: number; color?: string }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.4, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    pulse.start();
    return () => pulse.stop(); // clean up on unmount
  }, [opacity]);
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        opacity,
      }}
    />
  );
}

export function ArenaSelector({
  onJoin,
  onJoinOffline,
}: {
  onJoin: (arenaId: string) => void;
  onJoinOffline: (arenaId: string) => void;
}) {
  const styles = useStyles(makeStyles);
  // Light-mode parity: useStyles bumps a version counter on every theme flip,
  // so this re-evaluates exactly when dark↔light changes.
  const light = getThemeMode() === 'light';
  const { player } = useAuth();
  // Web default is ONLINE (isOnline=true in arena-selector.tsx)
  const [isOnline, setIsOnline] = useState(true);
  const [stats, setStats] = useState<ArenaStatsMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Web parity: primary-region choice — persisted under the SAME key the web
  // uses ('va-server-region'). Joins append `:REGION` exactly like the web
  // (tier-8:EU), which is how friends coordinate on one regional shard.
  const [regionChoice, setRegionChoice] = useState<RegionChoice>(
    () => ((storage.getItem('va-server-region') as RegionChoice) || 'auto'),
  );
  const [regionMenuOpen, setRegionMenuOpen] = useState(false);
  // Web arena-selector.tsx:50-57,95 — difficulty filter chips (default
  // Beginner) + the mobile accordion (tap a row to expand its detail).
  const [difficultyFilter, setDifficultyFilter] = useState<string | null>('Beginner');
  const [mobileExpandedId, setMobileExpandedId] = useState<string | null>('tier-1');
  // Dynamic Arena Scaling buffer-zone choice (web arena-selector.tsx:98-105,
  // :778-801): set when the player taps BUY IN on an arena whose live real
  // players >= ARENA_SCALING_THRESHOLD; the modal routes to either the crowded
  // joinId or the least-crowded freshJoinId.
  const [bufferZoneChoice, setBufferZoneChoice] = useState<null | {
    arenaName: string;
    playerCount: number;
    maxPlayers: number;
    joinId: string;
    freshJoinId: string;
    freshRegionName: string;
    freshPlayerCount: number;
  }>(null);
  // Web :113-119 — adaptive bot label for the practice detail rows.
  const offlineBotLabel = useMemo(() => {
    try {
      const { count, source } = resolveOfflineBotTarget();
      // PHASE-4: the session watchdog tier is surfaced honestly — a
    // device-auto session shows "N Bots (auto)" instead of a bare count
    // (the old UI hid the downgrade completely).
    return `${count.toLocaleString('en-US')} Bots${source !== 'override' ? ' (auto)' : ''}`;
    } catch {
      return 'Adaptive';
    }
  }, []);

  // Web affordability model: player.bankedChips vs tier.buyIn (the join gate
  // applies the same guard). Missing/partial profile → 0 chips.
  const bankedChips = typeof player?.bankedChips === 'number' ? player.bankedChips : 0;
  const tickets = typeof player?.tickets === 'number' ? player.tickets : 0;

  const applyRegionChoice = (choice: RegionChoice) => {
    setRegionChoice(choice);
    if (choice === 'auto') storage.removeItem('va-server-region');
    else storage.setItem('va-server-region', choice);
  };

  const joinOnline = (arenaId: string) => {
    // Same id format the web sends: tier-8 (auto) or tier-8:EU (pinned)
    onJoin(regionChoice !== 'auto' ? `${arenaId}:${regionChoice}` : arenaId);
  };

  useEffect(() => {
    if (!isOnline) return; // web parity: no stats polling in practice mode
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    // Stale-while-revalidate boot: paint the last cached player counts the
    // moment the panel mounts (no spinner/zero-state), then take over the
    // live 5s poll. The cache is refreshed by every successful poll below.
    const cachedRaw = storage.getItem('va_arena_stats_cache_v1');
    let hasData = false;
    if (cachedRaw) {
      try {
        setStats(parseArenaStats(JSON.parse(cachedRaw) as unknown));
        hasData = true;
      } catch {
        /* corrupt cache — ignore, the first poll corrects it */
      }
    }
    const poll = async () => {
      try {
        // FIX-7: parse defensively — the payload is Record<arenaId, entry>.
        const data = await apiJson<unknown>('/api/arena-stats');
        if (!cancelled) {
          setStats(parseArenaStats(data));
          setError(null);
          hasData = true;
          storage.setItem('va_arena_stats_cache_v1', JSON.stringify(data));
        }
      } catch (e) {
        // Surface the error only when the panel has NO data at all to paint —
        // cached counts stay visible on transient poll failures.
        if (!cancelled && !hasData) setError((e as Error).message);
      }
    };
    void poll();
    timer = setInterval(poll, 5000);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  // Web parity: region the player actually joins — the explicit pick, or the
  // one derived from the profile country when the choice is "auto".
  const autoRegion = player?.country ? regionOf(player.country) : 'EU';
  const effectiveRegion: string = regionChoice === 'auto' ? autoRegion : regionChoice;

  const onlineTiers = useMemo(() => ALL_ARENAS.filter((a) => !a.isPractice), []);
  // Web :312-338 — the difficulty chips filter the list; All shows everything.
  const visibleOnlineTiers = useMemo(
    () =>
      difficultyFilter
        ? onlineTiers.filter((a) => a.difficulty === difficultyFilter)
        : onlineTiers,
    [difficultyFilter, onlineTiers],
  );
  const practiceTiers = useMemo(() => ALL_ARENAS.filter((a) => a.isPractice), []);

  // Web parity: highest affordable tier (source of "Jump to highest affordable").
  const highestAffordableTier = useMemo(() => {
    for (let i = onlineTiers.length - 1; i >= 0; i--) {
      if (bankedChips >= onlineTiers[i].buyIn) return onlineTiers[i];
    }
    return null;
  }, [bankedChips, onlineTiers]);

  // Live real players on the effective region's primary rooms (null = no data).
  const regionPlayersIn = (tierId: string): number | null => {
    const entry = stats?.[tierId];
    if (!entry) return null;
    if (effectiveRegion in entry.regions) return entry.regions[effectiveRegion] ?? 0;
    // Legacy payloads without a regions map → fall back to the combined count.
    return entry.players;
  };

  // Region-sheet live counts. The web picker shows the selected tier's count;
  // native has no selected tier, so the picker aggregates every online tier
  // per region ("N live" on that regional server across all arenas).
  const regionLiveTotal = (regionCode: string): number => {
    let total = 0;
    for (const t of onlineTiers) total += stats?.[t.id]?.regions?.[regionCode] ?? 0;
    return total;
  };


  return (
    <View style={{ gap: 6 }}>
      {/* Header row: web :276-309 — title LEFT, compact segmented mode toggle
          RIGHT (Online first: Users icon + bg-primary/25; Offline: Swords +
          bg-amber-600/25), 11px, container bg-slate-950 p-0.5 rounded-lg. */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.headerTitle}>
            {isOnline ? 'Online PvP Shards' : 'Practice Arenas'}
          </Text>
          <Text style={styles.headerSub}>
            {isOnline ? '30 tiers · 10c → 1B chips' : 'Choose your difficulty'}
          </Text>
        </View>
        <View style={styles.modeToggle}>
          <Pressable
            style={({ pressed }) => [styles.modeBtn, isOnline && styles.modeBtnOnline, pressed && { opacity: 0.85 }]}
            onPress={() => {
              haptic('tickOn');
              playSfx('click');
              setIsOnline(true);
              setDifficultyFilter('Beginner');
              setMobileExpandedId('tier-1');
            }}
          >
            <UsersIcon size={12} color={isOnline ? theme.primary : theme.slate500} />
            <Text style={[styles.modeBtnText, isOnline && styles.modeBtnTextOnline]}>Online</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.modeBtn, !isOnline && styles.modeBtnOffline, pressed && { opacity: 0.85 }]}
            onPress={() => {
              haptic('tickOn');
              playSfx('click');
              setIsOnline(false);
              setMobileExpandedId('practice-easy');
            }}
          >
            <SwordsIcon size={12} color={!isOnline ? theme.amber300 : theme.slate500} />
            <Text style={[styles.modeBtnText, !isOnline && styles.modeBtnTextOffline]}>Offline</Text>
          </Pressable>
        </View>
      </View>

      {isOnline ? (
        <>
          {error ? <Text style={styles.error}>{error}</Text> : null}

          {/* Difficulty filter chips (web :312-338) — Filter icon + counts,
              active = bg-slate-800 border-slate-600 text-white. */}
          <View style={styles.filterRow}>
            <FilterIcon size={12} color={theme.slate600} />
            {DIFFICULTY_GROUPS.map((group) => {
              const isActive = difficultyFilter === group.difficulty;
              const count = group.difficulty
                ? onlineTiers.filter((t) => t.difficulty === group.difficulty).length
                : onlineTiers.length;
              return (
                <Pressable
                  key={group.label}
                  style={({ pressed }) => [
                    styles.filterChip,
                    isActive ? styles.filterChipActive : null,
                    pressed && { opacity: 0.85 },
                  ]}
                  onPress={() => {
                    haptic('tickOn');
                    playSfx('click');
                    setDifficultyFilter(group.difficulty);
                    const target = group.difficulty
                      ? onlineTiers.find((t) => t.difficulty === group.difficulty)
                      : onlineTiers[0];
                    if (target) setMobileExpandedId(target.id);
                  }}
                >
                  <Text style={[styles.filterChipText, { color: isActive ? (light ? '#0F172A' : '#FFFFFF') : theme.slate500 }]}>
                    {group.label}
                    <Text
                      style={[
                        styles.filterChipCount,
                        isActive && light ? styles.filterChipCountLight : null,
                      ]}
                    >
                      {' '}({count})
                    </Text>
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Region/server picker (web :344-419 — same key, same shard ids).
              Web-exact row: Globe icon + "Server:" label + plain region name
              (pulsing dot) + override badge, then a SMALL bordered "Choose"
              button right after the name (NOT a full-width pill — the old
              bordered container around the whole row spread CHOOSE to the
              right edge, where the web keeps it inline next to the region).
              Only the Choose button opens the picker, as on web; the popover
              stays absolutely anchored to this row (z-50 top-full left-0 mt-1
              w-64), not a modal. */}
          <View style={styles.regionRow}>
            <GlobeIcon size={12} color={theme.slate600} />
            <Text style={styles.regionLabel}>Server:</Text>
            <View style={styles.regionNameWrap}>
              <PulseDot />
              <Text style={styles.regionBtnText}>
                {REGION_NAMES[effectiveRegion] ?? effectiveRegion}
              </Text>
            </View>
            {regionChoice !== 'auto' ? <Text style={styles.overrideTag}>OVERRIDE</Text> : null}
            <Pressable
              style={({ pressed }) => [styles.regionChoose, pressed && { opacity: 0.85 }]}
              hitSlop={6}
              onPress={() => setRegionMenuOpen((open) => !open)}
            >
              <Text style={styles.regionChooseText}>Choose</Text>
            </Pressable>

            {/* Chooser popover (web :368-417): header → Auto row (Zap icon) →
                divider → scrollable region list with per-region live totals. */}
            {regionMenuOpen ? (
              <View style={styles.regionPopover}>
                <Text style={styles.regionPopoverHeader}>
                  Primary — from your country ({player?.country || '?'})
                </Text>
                <Pressable
                  style={[styles.regionOption, styles.regionOptionAuto, regionChoice === 'auto' && styles.regionOptionActive]}
                  onPress={() => {
                    haptic('tickOn');
                    applyRegionChoice('auto');
                    setRegionMenuOpen(false);
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <ZapIcon size={12} color={regionChoice === 'auto' ? theme.emerald400 : theme.slate300} />
                    <Text
                      style={{
                        fontSize: 11,
                        // Web Auto row: text-emerald-400 when active, text-slate-300 when not
                        // (NOT the region rows' slate-400/white pair — globals.css has no
                        // slate-300 bg remap here, the token flips correctly).
                        color: regionChoice === 'auto' ? theme.emerald400 : theme.slate300,
                      }}
                    >
                      Auto — {REGION_NAMES[autoRegion] ?? 'EU'}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {/* AR5 (web :375-385): the Auto row has NO live count — only
                        the ✓ marker when active. */}
                    {regionChoice === 'auto' ? <Text style={styles.regionCheck}>✓</Text> : null}
                  </View>
                </Pressable>
                {/* AR4 (web :386-388): divider label row before the region list. */}
                <View style={styles.regionDividerLabel}>
                  <Text style={styles.regionDividerText}>Or pick another regional server</Text>
                </View>
                <ScrollView style={styles.regionList} nestedScrollEnabled>
                  {REGIONS.map((r) => {
                    const live = regionLiveTotal(r.code);
                    return (
                      <Pressable
                        key={r.code}
                        style={[styles.regionOption, regionChoice === r.code && styles.regionOptionActive]}
                        onPress={() => {
                          haptic('tickOn');
                          applyRegionChoice(r.code);
                          setRegionMenuOpen(false);
                        }}
                      >
                        <Text
                          style={[styles.regionOptionText, regionChoice === r.code && styles.regionOptionTextActive]}
                        >
                          {/* AR3 (web :402): plain region name — no flag emoji. */}
                          {r.name}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text style={[styles.regionLive, { color: live > 0 ? theme.emerald400 : theme.slate600 }]}>
                            {live} live
                          </Text>
                          {regionChoice === r.code ? <Text style={styles.regionCheckRow}>✓</Text> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                {/* web :413-415 — popover footer line (was missing entirely). */}
                <View style={styles.regionPopoverFooter}>
                  <Text style={styles.regionPopoverFooterText}>
                    You always default to your country's server unless you pick one here.
                  </Text>
                </View>
              </View>
            ) : null}
          </View>

          {/* Web parity: jump to the highest tier the bank can cover.
              Spec Section 4: clears the difficulty filter first (the default
              'Beginner' filter would otherwise hide the target tier), then
              expands that tier's mobile accordion. */}
          {highestAffordableTier ? (
            <Pressable
              style={({ pressed }) => [styles.jumpBtn, pressed && { opacity: 0.8 }]}
              onPress={() => {
                haptic('tickOn');
                playSfx('click');
                setDifficultyFilter(null);
                setMobileExpandedId(highestAffordableTier.id);
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <ZapIcon size={11} color={light ? '#047857' : 'rgba(52,211,153,0.7)'} />
                <Text style={styles.jumpBtnText}>
                  Jump to highest affordable: {highestAffordableTier.name} (
                  {chipFull(highestAffordableTier.buyIn)})
                </Text>
              </View>
            </Pressable>
          ) : null}

          {/* Arena list — web mobile accordion: tap a row to expand its
              detail (stats + warning + buy button) inline (web :443-644). */}
          <View style={{ gap: 4 }}>
            {visibleOnlineTiers.map((a) => {
              const entry = stats?.[a.id] ?? null;
              const regionPlayers = regionPlayersIn(a.id);
              const maxPlayers = entry?.maxPlayers ?? ONLINE_ARENA_PLAYER_CAP;
              const canAfford = bankedChips >= a.buyIn;
              const isJade = a.id === JADE_CORRIDOR_TIER_ID;
              const ticketOk = isJade && tickets > 0;
              const expanded = mobileExpandedId === a.id;
              const tierColors = parseTierColor(a.color, light);
              const buyLabel = canAfford
                ? `BUY IN ARENA (-${chipFull(a.buyIn)})`
                : ticketOk
                  ? `BUY IN (TICKET: ${tickets} left)`
                  : 'STAKE AMOUNT EXCEEDS BANK';
              const buyEnabled = canAfford || ticketOk;
              const siblingShards = entry
                ? Object.entries(entry.shards).filter(([shardId]) =>
                    shardId.startsWith(`${a.id}:${effectiveRegion}:`),
                  )
                : [];
              return (
                <View key={a.id}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.arenaCard,
                      expanded ? styles.arenaCardActive : null,
                      pressed && { opacity: 0.9 },
                    ]}
                    onPress={() => {
                      haptic('tickOn');
                      setMobileExpandedId((prev) => (prev === a.id ? null : a.id));
                    }}
                  >
                    {/* Glowing accent dot — web :459-468 (10px, glow when active) */}
                    <View
                      style={[
                        styles.accentDot,
                        { backgroundColor: a.accentColor },
                        expanded ? { shadowColor: a.accentColor, shadowOpacity: 1, shadowRadius: 12 } : null,
                      ]}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Text style={styles.arenaName}>{a.name}</Text>
                        <View
                          style={[
                            styles.diffBadge,
                            { backgroundColor: tierColors.bg, borderColor: tierColors.border },
                          ]}
                        >
                          <Text style={[styles.diffText, { color: tierColors.text, fontWeight: tierColors.weight }]}>{a.difficulty}</Text>
                        </View>
                      </View>
                      {/* web :478 — NO line clamp: the full description always
                          renders (a 2-line numberOfLines here clipped every
                          arena's text so the app showed "…perfect for learning
                          the…" where the PWA shows the whole sentence). */}
                      <Text style={styles.arenaDesc}>
                        {a.description}
                      </Text>
                    </View>
                    <View style={styles.cardRight}>
                      {/* web :485 — the Online block carries mr-1.5 (6px) on top of gap-1.5. */}
                      <View style={styles.statBlockOnline}>
                        <Text style={styles.statLabel}>Online</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
                          <PulseDot />
                          <Text style={styles.statValueInfo}>
                            {regionPlayers === null
                              ? `— / ${ONLINE_ARENA_PLAYER_CAP}`
                              : `${regionPlayers} / ${maxPlayers}`}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.statBlock}>
                        <Text style={styles.statLabel}>Arena Entry</Text>
                        <Text
                          style={[
                            styles.statValueBuy,
                            // AR9: lowercase #34d399/#f87171 → emerald400/red400 tokens
                            { color: canAfford || a.buyIn === 0 ? theme.emerald400 : theme.red400 },
                          ]}
                        >
                          {a.buyIn === 0 ? 'FREE' : `${a.buyIn.toLocaleString('en-US')}c`}
                        </Text>
                        {a.buyIn >= 1000 ? (
                          <Text
                            style={[
                              styles.statValueSub,
                              // dark: text-emerald-400/50 · text-red-400/50 (kept literal);
                              // light: html.light [class*="text-emerald-"]/"text-red-"] pins the
                              // color at FULL opacity (#047857 / #B91C1C) — no 50% alpha.
                              {
                                color: canAfford
                                  ? light
                                    ? '#047857'
                                    : 'rgba(52,211,153,0.5)'
                                  : light
                                    ? '#B91C1C'
                                    : 'rgba(248,113,113,0.5)',
                              },
                            ]}
                          >
                            {chipShort(a.buyIn)}
                          </Text>
                        ) : null}
                      </View>
                      {/* web: ChevronRight — translate-x-1 (4px) + text-primary when active */}
                      <View style={[expanded ? { transform: [{ translateX: 4 }] } : null]}>
                        <ChevronRightIcon size={12} color={expanded ? theme.primary : theme.slate500} />
                      </View>
                    </View>
                  </Pressable>

                  {/* Inline accordion detail — web :598-644 (ml-4 pl-3
                      border-l-2 border-primary/50, stats + warning + buy CTA) */}
                  {expanded ? (
                    // Web inline style borderLeftColor: tier.accentColor — the gold
                    // rgba(212,175,55,0.5) this used to hardcode was wrong in BOTH modes.
                    <View style={[styles.expandedDetail, { borderLeftColor: a.accentColor }]}>
                      <View style={styles.detailStats}>
                        <Text style={styles.detailStat}>
                          <Text style={styles.detailStatLabel}>Extraction: </Text>
                          <Text style={styles.detailStatOk}>EXIT ANYTIME</Text>
                        </Text>
                        <Text style={styles.detailStat}>
                          <Text style={styles.detailStatLabel}>Bots: </Text>
                          <Text style={styles.detailStatInfo}>{a.botsCount.toLocaleString('en-US')}</Text>
                        </Text>
                        <Text style={styles.detailStat}>
                          <Text style={styles.detailStatLabel}>XP: </Text>
                          <Text style={styles.detailStatGold}>x{a.rewardMultiplier}</Text>
                        </Text>
                        <Text style={styles.detailStat}>
                          <Text style={styles.detailStatLabel}>Server: </Text>
                          <Text style={styles.detailStatInfo}>
                            {REGION_NAMES[effectiveRegion] ?? effectiveRegion} · {regionPlayers ?? 0} live
                          </Text>
                        </Text>
                      </View>
                      <Text style={styles.detailWarning}>
                        <Text style={{ fontWeight: '700' }}>ONLINE MULTIPLAYER: </Text>
                        Live arena of {ONLINE_ARENA_PLAYER_CAP.toLocaleString('en-US')} snakes — AI bots plus real players
                        combined. Every real join displaces a bot, so you always spawn near the action. Collect star chips
                        from defeated <Text style={{ fontWeight: '700' }}>real</Text> players (bots never drop stars) and
                        extract alive to bank. Commission: <Text style={{ fontWeight: '700' }}>0% with ≤3 real players</Text>,{' '}
                        <Text style={{ fontWeight: '700' }}>20% with ≥4</Text>. Die and your Arena Entry is gone.
                      </Text>
                      <Pressable
                        style={({ pressed }) => [
                          styles.buyBtn,
                          buyEnabled ? styles.buyBtnEnabled : styles.buyBtnDisabled,
                          pressed && { opacity: 0.9 },
                        ]}
                        // web :623-642 — the button is NEVER disabled; tapping it
                        // while unaffordable fires an error toast (handleEnterArena).
                        onPress={() => {
                          haptic('tickOn');
                          playSfx('click');
                          // web handleEnterArena guard — verbatim toast text.
                          if (!canAfford && !ticketOk) {
                            toast.error('Insufficient chips to enter this arena! Claim daily rewards or play lower stakes to rebuild.');
                            return;
                          }
                          // Dynamic Arena Scaling: buffer-zone intercept
                          // (web :778-801 intent + arena-choice-modal.tsx
                          // docstring — the client checks the real player
                          // count BEFORE joining). 450+ real players in this
                          // arena's effective region → offer crowded vs
                          // fresh regional table instead of joining direct.
                          if (regionPlayers !== null && regionPlayers >= ARENA_SCALING_THRESHOLD) {
                            const regions = stats?.[a.id]?.regions ?? {};
                            let fresh: { code: string; players: number } | null = null;
                            for (const [code, players] of Object.entries(regions)) {
                              if (code === effectiveRegion) continue;
                              if (!fresh || players < fresh.players) fresh = { code, players };
                            }
                            if (fresh) {
                              setBufferZoneChoice({
                                arenaName: a.name,
                                playerCount: regionPlayers,
                                maxPlayers: ONLINE_ARENA_PLAYER_CAP,
                                joinId: regionChoice !== 'auto' ? `${a.id}:${regionChoice}` : a.id,
                                freshJoinId: `${a.id}:${fresh.code}`,
                                freshRegionName: REGION_NAMES[fresh.code] ?? fresh.code,
                                freshPlayerCount: fresh.players,
                              });
                              return;
                            }
                          }
                          // Web parity (page.tsx handlePlayArena): BUY IN goes
                          // straight to onJoin — the page raises JoinGateModal
                          // itself; no extra pre-join intercept here.
                          joinOnline(a.id);
                        }}
                      >
                        <PlayIcon size={12} color={buyEnabled ? theme.primaryForeground : theme.slate600} />
                        <Text
                          style={[
                            styles.buyBtnText,
                            {
                              color: buyEnabled ? theme.primaryForeground : theme.slate600,
                              // dark font-bold 700 · light: button.bg-primary children w800,
                              // disabled text-slate-600 forced w600.
                              fontWeight: buyEnabled ? (light ? '800' : '700') : light ? '600' : '700',
                            },
                          ]}
                        >
                          {buyLabel}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {/* Sibling shard rooms (web :645-700) */}
                  {siblingShards.map(([shardId, shard]) => {
                    const shardNum = shardId.split(':')[2] || '2';
                    const shardPlayers = shard.players;
                    return (
                      <Pressable
                        key={shardId}
                        style={({ pressed }) => [
                          styles.shardRow,
                          shardPlayers === 0 && !light
                            ? {
                                // web :546 — empty shard: bg-slate-900/50 border-slate-700/50.
                                // Dark only: in light BOTH /50 variants remap to the white
                                // card + #fde68a border (the base theme tokens already give
                                // exactly that), so the dark rgba override would leak.
                                backgroundColor: 'rgba(15,23,42,0.5)',
                                borderColor: 'rgba(51,65,85,0.5)',
                              }
                            : null,
                          { borderLeftColor: a.accentColor },
                          pressed && { opacity: 0.85 },
                        ]}
                        onPress={() => {
                          haptic('tickOn');
                          onJoin(shardId);
                        }}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={styles.shardName}>
                              {a.name} {shardNum}
                            </Text>
                            {shardPlayers === 0 ? (
                              <View style={styles.freshBadge}>
                                <Text style={styles.freshText}>FRESH</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.shardSub}>
                            Sibling arena · {REGION_NAMES[effectiveRegion] || effectiveRegion}
                          </Text>
                        </View>
                        {/* AR6 (web :573-590): shard meta = the SAME stacked
                            "Online" / "Arena Entry" labeled blocks as the primary
                            row, with the FULL Arena Entry ({buyIn.toLocaleString()}c). */}
                        <View style={styles.cardRight}>
                          {/* AR6 (web :574) — shard Online block keeps the same mr-1.5. */}
                          <View style={styles.statBlockOnline}>
                            <Text style={styles.statLabel}>Online</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
                              <PulseDot />
                              <Text style={styles.statValueInfo}>
                                {shardPlayers} / {shard.maxPlayers}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.statBlock}>
                            <Text style={styles.statLabel}>Arena Entry</Text>
                            <Text
                              style={[
                                styles.statValueBuy,
                                { color: a.buyIn === 0 || canAfford ? theme.emerald400 : theme.red400 },
                              ]}
                            >
                              {a.buyIn === 0 ? 'FREE' : `${a.buyIn.toLocaleString('en-US')}c`}
                            </Text>
                          </View>
                          <ChevronRightIcon size={12} color={theme.slate500} />
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
            {visibleOnlineTiers.length === 0 ? <EmptyState title="No arenas in this difficulty" /> : null}
          </View>
        </>
      ) : (
        /* ── PRACTICE: the 3 offline arenas (web parity accordion) ── */
        <View style={{ gap: 4 }}>
          {practiceTiers.map((a) => {
            const expanded = mobileExpandedId === a.id;
            const tierColors = parseTierColor(a.color, light);
            return (
              <View key={a.id}>
                <Pressable
                  style={({ pressed }) => [
                    styles.arenaCard,
                    expanded ? styles.arenaCardActive : null,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={() => {
                    haptic('tickOn');
                    setMobileExpandedId((prev) => (prev === a.id ? null : a.id));
                  }}
                >
                  <View
                    style={[
                      styles.accentDot,
                      { backgroundColor: a.accentColor },
                      expanded ? { shadowColor: a.accentColor, shadowOpacity: 1, shadowRadius: 12 } : null,
                    ]}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={styles.arenaName}>{a.name}</Text>
                      <View
                        style={[
                          styles.diffBadge,
                          { backgroundColor: tierColors.bg, borderColor: tierColors.border },
                        ]}
                      >
                        <Text style={[styles.diffText, { color: tierColors.text, fontWeight: tierColors.weight }]}>{a.difficulty}</Text>
                      </View>
                    </View>
                    {/* web :568 practice rows — same: no line clamp. */}
                    <Text style={styles.arenaDesc}>
                      {a.description}
                    </Text>
                  </View>
                  <View style={styles.cardRight}>
                    <View style={styles.statBlock}>
                      <Text style={styles.statLabel}>Arena Entry</Text>
                      <Text style={[styles.statValueBuy, { color: theme.emerald400 }]}>FREE</Text>
                    </View>
                    <View style={[expanded ? { transform: [{ translateX: 4 }] } : null]}>
                      <ChevronRightIcon size={12} color={expanded ? theme.primary : theme.slate500} />
                    </View>
                  </View>
                </Pressable>

                {expanded ? (
                  // Same web inline borderLeftColor: tier.accentColor as the online accordion.
                  <View style={[styles.expandedDetail, { borderLeftColor: a.accentColor }]}>
                    <View style={styles.detailStats}>
                      <Text style={styles.detailStat}>
                        <Text style={styles.detailStatLabel}>Extraction: </Text>
                        <Text style={styles.detailStatOk}>EXIT ANYTIME</Text>
                      </Text>
                      <Text style={styles.detailStat}>
                        <Text style={styles.detailStatLabel}>Bots: </Text>
                        <Text style={styles.detailStatInfo}>{offlineBotLabel}</Text>
                      </Text>
                      <Text style={styles.detailStat}>
                        <Text style={styles.detailStatLabel}>XP: </Text>
                        <Text style={styles.detailStatGold}>None (0 XP)</Text>
                      </Text>
                    </View>
                    <Text style={styles.detailWarning}>
                      <Text style={{ fontWeight: '700' }}>OFFLINE PRACTICE MODE: </Text>
                      Risk-free training ground. Test your skills against {offlineBotLabel} in a bounded practice
                      arena — no wagering, no chip loss, no XP. Extract or exit anytime!
                    </Text>
                    <Pressable
                      style={({ pressed }) => [styles.practiceBtn, pressed && { opacity: 0.9 }]}
                      onPress={() => {
                        haptic('tickOn');
                        onJoinOffline(a.id);
                      }}
                    >
                      {/* web :630 — bg-gradient-to-r from-amber-500 to-amber-600.
                          NO html.light remap for this gradient (only from-amber-950
                          remaps), so the amber gradient itself stays in light mode;
                          only text-white → #0f172a flips. */}
                      <LinearGradient
                        colors={['#F59E0B', '#D97706']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={StyleSheet.absoluteFill}
                      />
                      {/* WEB PAINT-ORDER FIX: the absoluteFill gradient paints in
                          the positioned layer, ABOVE in-flow content. RNW Text
                          gets position:relative (so the label shows), but the raw
                          react-native-svg <svg> is static → the filled ▶ rendered
                          fully behind the gradient (invisible in BOTH modes).
                          position:relative + zIndex:1 lifts the icon back on top,
                          matching web's <Play fill-current /> (arena-selector :634). */}
                      <PlayIcon
                        size={12}
                        color={theme.foreground}
                        style={{ position: 'relative', zIndex: 1 }}
                      />
                      <Text style={styles.practiceBtnText}>START PRACTICE MODE (FREE)</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {/* Tap-outside surface for the anchored region popover — renders above
          the panel content (later sibling) but below the popover itself, which
          is lifted by regionRow's zIndex/elevation. */}
      {regionMenuOpen ? (
        <Pressable
          style={styles.regionOutsideTap}
          onPress={() => setRegionMenuOpen(false)}
          accessibilityLabel="Close server region picker"
        />
      ) : null}

      {/* Dynamic Arena Scaling: buffer-zone choice modal. Shown when the
          selected arena has 450+ real players (web arena-selector.tsx:778-801).
          The player can join the crowded arena or be routed to the
          least-crowded regional server of the same tier. */}
      {bufferZoneChoice ? (
        <ArenaChoiceModal
          arenaName={bufferZoneChoice.arenaName}
          playerCount={bufferZoneChoice.playerCount}
          maxPlayers={bufferZoneChoice.maxPlayers}
          freshRegionName={bufferZoneChoice.freshRegionName}
          freshPlayerCount={bufferZoneChoice.freshPlayerCount}
          onChooseCrowded={() => {
            const choice = bufferZoneChoice;
            setBufferZoneChoice(null);
            onJoin(choice.joinId);
          }}
          onChooseFresh={() => {
            const choice = bufferZoneChoice;
            setBufferZoneChoice(null);
            onJoin(choice.freshJoinId);
          }}
          onClose={() => setBufferZoneChoice(null)}
        />
      ) : null}
    </View>
  );
}

function makeStyles() {
  // Theme-reactive (useStyles re-invokes on every dark↔light flip).
  // Light values = the html.light remaps in web globals.css (NOT guesses):
  //   bg-slate-900 → white + #fde68a border + warm shadow (:194-199)
  //   bg-slate-950 → #fef8ee (:209-213) · border-slate-800/700 → #fde68a (:398)
  //   text-white → #0f172a (:362) · text-info → #0369a1 w700 (:471)
  //   button.bg-slate-800 → #f5a33e/#d97706/#0f172a + warm shadow (:232-246)
  //   button.bg-primary → #f5a33e/#d97706/#0f172a w800 + warm shadow (:555-564)
  //   .bg-slate-800/50 (active arena row) → #fffdf5/#f5a33e + amber shadow (:287)
  //   [class*="bg-emerald-950"] → #ecfdf5/#6ee7b7 (:344)
  // Web @theme radii (--radius: 0.625rem): md=8 · lg=10 · xl=14.
  const light = getThemeMode() === 'light';
  // [class*="bg-slate-900"] light warm shadow, EXACT two-layer (globals.css:198).
  const warmCardShadow = { boxShadow: '0 2px 6px -1px rgba(180,83,9,0.08), 0 1px 3px rgba(180,83,9,0.05)' };
  return StyleSheet.create({
  error: { color: theme.danger, fontSize: 12, lineHeight: 18 },
  jumpBtn: { paddingVertical: 4, paddingHorizontal: 4 },
  // text-emerald-400/70 → light: [class*="text-emerald-"] #047857 w700 (alpha dropped)
  jumpBtnText: { color: light ? '#047857' : 'rgba(52,211,153,0.7)', fontSize: 11, fontWeight: light ? '700' : '400', lineHeight: 16.5 },
  // text-amber-400/80 → light: [class*="text-amber-"] #B45309 w700
  overrideTag: { color: light ? '#B45309' : 'rgba(251,191,36,0.8)', fontSize: 9, fontWeight: '700', letterSpacing: 0.5, lineHeight: 13.5 },
  // ── Header row + segmented mode toggle (web :276-309) ──
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 8,
  },
  headerTitle: {
    color: theme.slate400, // AR9 (#94A3B8 → theme.slate400)
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5, // tracking-wider
    lineHeight: 16.5, // web preflight line-height 1.5 @ 11px
  },
  headerSub: { color: theme.slate500, fontSize: 11, lineHeight: 16.5 },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: theme.slate950, // web bg-slate-950
    padding: 2,
    borderRadius: 10, // web rounded-lg = 10px
    borderWidth: 1,
    borderColor: theme.border, // AR9: rgba(30,41,59,0.8) → theme.border
  },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8, // web rounded-md = 8px
    borderWidth: 1,
    borderColor: 'transparent',
  },
  // bg-primary/25 + border-primary/20: --primary dark #D4AF37 vs light #F5A33E
  // (no html.light rule touches bg-primary/25 — the tint follows the token).
  modeBtnOnline: light
    ? { backgroundColor: 'rgba(245,163,62,0.25)', borderColor: 'rgba(245,163,62,0.2)' }
    : { backgroundColor: 'rgba(212,175,55,0.25)', borderColor: 'rgba(212,175,55,0.2)' },
  // bg-amber-600/25 (#D97706) has NO light remap — stays in both themes.
  modeBtnOffline: { backgroundColor: 'rgba(217,119,6,0.25)', borderColor: 'rgba(245,158,11,0.2)' },
  modeBtnText: { fontSize: 11, fontWeight: '500', color: theme.slate500, lineHeight: 16.5 },
  modeBtnTextOnline: { color: theme.primary },
  modeBtnTextOffline: { color: theme.amber300 }, // AR9: #FCD34D → theme.amber300 (web text-amber-300)
  // ── Difficulty filter chips (web :312-338) ──
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    flexWrap: 'wrap',
  },
  filterChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8, // web rounded-md = 8px
    borderWidth: 1,
    backgroundColor: theme.slate950, // web bg-slate-950
    borderColor: theme.border,
  },
  // Active chip (web bg-slate-800 border-slate-600 text-white):
  // dark = #1E293B/#475569/white; LIGHT = html.light button.bg-slate-800
  // → #f5a33e bg + #d97706 border + #0f172a text + 0 2px 6px rgba(180,83,9,0.2).
  filterChipActive: light
    ? {
        backgroundColor: '#F5A33E',
        borderColor: '#D97706',
        boxShadow: '0 2px 6px rgba(180,83,9,0.2)',
      }
    : {
        backgroundColor: theme.slate800, // AR1 (web :328 bg-slate-800 = #1E293B) — was #334155
        borderColor: '#475569', // web border-slate-600
      },
  filterChipText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 16.5 },
  filterChipCount: { color: theme.slate600, fontWeight: '400' },
  // button.bg-slate-800 * → #0f172a w700 in light (count inherits the active tint).
  filterChipCountLight: { color: '#0F172A', fontWeight: '700' },
  // ── Arena accordion cards (web :443-523 mobile metrics) ──
  arenaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.slate900, // AR9: #0F172A → theme.slate900 (web bg-slate-900)
    borderRadius: 14, // web rounded-xl = 14px
    borderWidth: 1,
    borderColor: theme.border,
    padding: 8,
    ...(light ? warmCardShadow : {}),
  },
  // Active row (web bg-slate-800/50 border-primary shadow-gold-dark/20):
  // dark = #1E293B @50% (was slate-700 #334155 — wrong step, fixed) + gold-dark/20;
  // LIGHT = html.light .bg-slate-800\/50 → #fffdf5 + #f5a33e + amber shadow (:287).
  arenaCardActive: light
    ? {
        backgroundColor: '#FFFDF5',
        borderColor: '#F5A33E',
        boxShadow: '0 2px 8px rgba(245,163,62,0.15)',
      }
    : {
        backgroundColor: 'rgba(30,41,59,0.5)', // web bg-slate-800/50 = #1E293B @50%
        borderColor: theme.primary,
        boxShadow: '0 4px 6px -1px rgba(154,123,46,0.2), 0 2px 4px -2px rgba(154,123,46,0.2)',
      },
  // AR8 (web :459): accent dot has a white/20 border ring; the active glow
  // shadow (0 0 12px accent) is applied inline when the row is expanded.
  accentDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    shadowOpacity: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  arenaName: { color: theme.foreground, fontWeight: '700', fontSize: 11, lineHeight: 16.5 }, // web text-white → #0f172a light
  diffBadge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
  },
  // Weight rides inline per-tier (parseTierColor: light rose/red → 800).
  diffText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 16.5 },
  arenaDesc: { color: theme.slate400, fontSize: 11, lineHeight: 16.5 }, // web preflight 1.5
  cardRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  // web :485/:500 — BOTH stat blocks are CONTENT-width on mobile (text-right
  // only; the fixed w-20/w-28 classes apply at lg: desktop, not mobile).
  // A minWidth here (was 76) inflated each block ~15-30px → the right cluster
  // measured 176px vs the web's 129px, squeezed the description to 146px
  // (web 225px) and pushed ONLINE/ARENA ENTRY off the PWA alignment.
  statBlock: { alignItems: 'flex-end' },
  // web Online block carries mr-1.5 (6px) on TOP of the row gap-1.5 — 12px
  // between ONLINE and ARENA ENTRY columns measured live on the PWA.
  statBlockOnline: { alignItems: 'flex-end', marginRight: 6 },
  statLabel: {
    color: theme.slate500,
    fontSize: 11,
    textTransform: 'uppercase',
    fontFamily: monoFamily('400'), // web font-mono
    letterSpacing: 0.5,
    lineHeight: 16.5,
  },
  // web text-info: dark --info #64748B · light html.light .text-info #0369A1 w700
  // (globals.css:471 — NOT the slate-500 remap; the Online column reads #0369A1 in light).
  statValueInfo: { color: light ? '#0369A1' : theme.info, fontSize: 11, fontWeight: '700', fontFamily: monoFamily('700'), lineHeight: 16.5 },
  statValueBuy: { fontSize: 11, fontWeight: '700', fontFamily: monoFamily('700'), lineHeight: 16.5 },
  statValueSub: { fontSize: 11, fontFamily: monoFamily('400'), lineHeight: 16.5 },
  // ── Expanded inline detail (web :598-644: ml-4 pl-3 border-l-2) ──
  expandedDetail: {
    marginLeft: 16,
    paddingLeft: 12,
    borderLeftWidth: 2,
    paddingVertical: 8,
    gap: 6,
  },
  detailStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 2,
  },
  detailStat: { fontSize: 11, lineHeight: 16.5 },
  detailStatLabel: { color: theme.slate500 },
  detailStatOk: { color: theme.emerald400, fontFamily: monoFamily('700'), fontWeight: '600' }, // text-emerald-400
  // text-info (Bots/Server values): dark font-semibold 600 · light #0369A1 w700.
  detailStatInfo: { color: light ? '#0369A1' : theme.info, fontFamily: monoFamily('700'), fontWeight: light ? '700' : '600' },
  // web text-gold = --text-gold: dark #E8C547 (goldBright — NOT --gold #D4AF37),
  // light html.light .text-gold #B45309.
  detailStatGold: { color: light ? theme.gold : theme.goldBright, fontFamily: monoFamily('700'), fontWeight: '600' },
  // text-info/80: the ".text-info" light rule does NOT match the /80 class token,
  // so --info @80% stays in BOTH themes (verified against globals.css:471).
  detailWarning: {
    color: 'rgba(100,116,139,0.8)', // web text-info/80
    fontSize: 11,
    lineHeight: 13.75, // web leading-tight (1.25) — NOT preflight 1.5 (measured 13.75px live)
  },
  // Buy button — web :629-642 (bg-primary border-gold-dark, or disabled slate)
  buyBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    borderRadius: 10, // web rounded-lg = 10px
    borderWidth: 1,
  },
  // DARK: shadow-lg shadow-gold-dark/30 (#9A7B2E @30%, two-layer like the CTA fix);
  // LIGHT: html.light button.bg-primary → #f5a33e + #d97706 + 0 2px 6px rgba(180,83,9,0.2).
  buyBtnEnabled: light
    ? {
        backgroundColor: theme.primary, // #F5A33E
        borderColor: '#D97706',
        boxShadow: '0 2px 6px rgba(180,83,9,0.2)',
      }
    : {
        backgroundColor: theme.gold, // AR9: #D4AF37 → theme.gold (web bg-primary --primary)
        borderColor: theme.goldDark,
        boxShadow: '0 10px 15px -3px rgba(154,123,46,0.3), 0 4px 6px -4px rgba(154,123,46,0.3)',
      },
  buyBtnDisabled: {
    backgroundColor: theme.slate950, // web bg-slate-950
    borderColor: theme.border,
  },
  buyBtnText: { fontSize: 11, fontWeight: '700', lineHeight: 16.5 },
  // Offline practice button — amber gradient (web :636). shadow-lg shadow-amber-950/30
  // (#451A03 @30%) has no light remap → both themes.
  practiceBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    borderRadius: 10, // web rounded-lg = 10px
    borderWidth: 1,
    borderColor: theme.warning, // web border-amber-500
    overflow: 'hidden',
    boxShadow: '0 10px 15px -3px rgba(69,26,3,0.3), 0 4px 6px -4px rgba(69,26,3,0.3)',
  },
  practiceBtnText: { color: theme.foreground, fontSize: 11, fontWeight: '700', lineHeight: 16.5 }, // text-white → #0f172a light
  // ── Sibling shard rows (web :537-593 mobile: p-2 rounded-xl ml-4 border-l-2) ──
  shardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderLeftWidth: 2,
    borderColor: theme.border, // web border-slate-800/80
    borderRadius: 14, // web rounded-xl = 14px
    paddingVertical: 8,
    paddingHorizontal: 8,
    backgroundColor: theme.slate900, // AR9: #0F172A → theme.slate900
    marginLeft: 16,
    ...(light ? warmCardShadow : {}),
  },
  // AR7 (web :559): shard name text-slate-300 — was white.
  shardName: { color: theme.slate300, fontWeight: '700', fontSize: 11, lineHeight: 16.5 },
  shardSub: { color: theme.slate500, fontSize: 11, lineHeight: 16.5 }, // web text-slate-500
  // FRESH badge (bg-emerald-950/30 border-emerald-600/30 text-emerald-400):
  // light [class*="bg-emerald-950"] → #ecfdf5 + #6ee7b7 (globals.css:344).
  freshBadge: light
    ? {
        borderWidth: 1,
        borderColor: '#6EE7B7',
        backgroundColor: '#ECFDF5',
        borderRadius: 4,
        paddingHorizontal: 4,
        paddingVertical: 2,
      }
    : {
        borderWidth: 1,
        borderColor: 'rgba(5,150,105,0.3)', // web border-emerald-600/30
        backgroundColor: 'rgba(2,44,34,0.3)', // web bg-emerald-950/30
        borderRadius: 4,
        paddingHorizontal: 4,
        paddingVertical: 2,
      },
  freshText: { color: theme.emerald400, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, lineHeight: 13.5 },
  // ── Region/server chip + anchored chooser popover (web :344-419) ──
  regionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingVertical: 2,
    // Lift the chip + its anchored popover above the sibling rows while open.
    zIndex: 50,
    elevation: 12,
  },
  // web :348 — uppercase tracking-wider text-slate-500 ("SERVER:", not "Server:").
  regionLabel: { color: theme.slate500, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 16.5 },
  // web :349-352 — plain inline region name (flex items-center gap-1 text-[11px]
  // font-bold text-white); NO bordered pill around it (old regionBtn removed).
  regionNameWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  regionBtnText: { color: theme.foreground, fontSize: 11, fontWeight: '700', lineHeight: 16.5 }, // text-white → #0f172a light
  // AR2 (web :358-366): "Choose" is a SMALL bordered button right after the
  // region name: px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase
  // tracking-wider border bg-slate-950 border-slate-800/80 text-slate-400.
  regionChoose: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
    borderRadius: 8, // rounded-md
    borderWidth: 1,
    backgroundColor: theme.slate950,
    borderColor: theme.border, // border-slate-800/80 (same AR9 mapping as modeToggle)
  },
  regionChooseText: {
    color: theme.slate400,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    lineHeight: 15,
  },
  regionOutsideTap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  regionPopover: {
    position: 'absolute',
    top: '100%', // web top-full
    left: 0, // web left-0
    marginTop: 4, // web mt-1
    width: 256, // web w-64
    maxWidth: '100%', // web max-w-[calc(100vw-2rem)] — clamps at the panel edge
    backgroundColor: theme.slate950, // web bg-slate-950
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 10, // web rounded-lg = 10px
    overflow: 'hidden', // web overflow-hidden — clip children to the radius
    zIndex: 50,
    elevation: 16, // web shadow-2xl (+ Android draw order above the backdrop)
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  // web :370-374 — px-2.5 py-1.5 border-b border-slate-800; text-[9px] uppercase
  // tracking-wider text-slate-500 (was 10px slate-400 w500 — fixed).
  regionPopoverHeader: {
    color: theme.slate500,
    fontSize: 9,
    fontWeight: '400',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    lineHeight: 13.5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  // AR4 (web :386-388): divider label row — px-2.5 py-1 border-t border-slate-800/70.
  // Light: [class*="border-slate-800"] remaps the /70 divider to #fde68a too.
  regionDividerLabel: {
    borderTopWidth: 1,
    borderTopColor: light ? '#FDE68A' : 'rgba(30,41,59,0.7)', // web border-slate-800/70
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  regionDividerText: {
    color: theme.slate500,
    fontSize: 9,
    fontWeight: '400',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    lineHeight: 13.5,
  },
  regionList: { maxHeight: 224 }, // web max-h-56 overflow-y-auto
  // Region rows — web :395-409 are FULL-BLEED, borderless, px-2.5 py-1 (the
  // old invented per-row border/radius is gone). Auto row = py-1.5 (:378).
  regionOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  regionOptionAuto: { paddingVertical: 6 },
  // Active region row (web text-white bg-slate-900/70): dark = #0F172A @70%;
  // light = [class*="bg-slate-900"] → white + #fde68a border + warm shadow.
  regionOptionActive: light
    ? {
        backgroundColor: '#FFFFFF',
        borderColor: '#FDE68A',
        borderWidth: 1,
        ...warmCardShadow,
      }
    : { backgroundColor: 'rgba(15,23,42,0.7)' },
  regionOptionText: { color: theme.slate400, fontSize: 11, fontWeight: '400', lineHeight: 16.5 },
  regionOptionTextActive: { color: theme.foreground, fontWeight: '400' }, // web text-white — no weight bump
  regionLive: { fontSize: 11, fontWeight: '700', fontFamily: monoFamily('400'), lineHeight: 16.5 },
  regionCheck: { color: theme.emerald400, fontWeight: '700', fontSize: 9, lineHeight: 13.5 }, // Auto row ✓ inherits emerald
  // Region-row ✓ inherits the row's text-white (→ #0f172a light), NOT emerald.
  regionCheckRow: { color: theme.foreground, fontWeight: '700', fontSize: 9, lineHeight: 13.5 },
  // web :413-415 — px-2.5 py-1 border-t border-slate-800 text-[9px] text-slate-500.
  regionPopoverFooter: {
    borderTopWidth: 1,
    borderTopColor: theme.border, // web border-slate-800
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  regionPopoverFooterText: { color: theme.slate500, fontSize: 9, fontWeight: '400', lineHeight: 13.5 },
  });
}

export default ArenaSelector;
