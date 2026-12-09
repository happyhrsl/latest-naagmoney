'use client';

/**
 * BUILD-11 — `ArenaSelector` panel.
 *
 * Displays 30 online competitive tiers (10c → 1B) grouped by difficulty
 * with filter tabs, plus 3 offline practice arenas.
 *
 * Difficulty groups: Beginner (1-6) · Medium (7-12) · High Stakes (13-18) ·
 *                     Extreme (19-24) · Legendary (25-30)
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Filter,
  Globe,
  Landmark,
  Play,
  Shield,
  Swords,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  ARENA_TIERS,
  PRACTICE_TIERS,
  REGIONS,
  REGION_NAMES,
  regionOf,
  VALID_REGIONS,
  JADE_CORRIDOR_TIER_ID,
} from '@/lib/game-config';
import {
  PanelSkeleton,
  NotSignedIn,
  notify,
  type ToastFn,
} from './_panel-primitives';

import { chipShort, chipFull } from '@/lib/format-chips';
import { resolveOfflineBotTarget, ONLINE_ARENA_PLAYER_CAP, ARENA_SCALING_THRESHOLD } from '@/lib/snake/config';

import { ArenaChoiceModal } from '@/components/modals/arena-choice-modal';

// ── Difficulty filter groups ──────────────────────────────────────────

const DIFFICULTY_GROUPS: { label: string; difficulty: string | null; accent: string }[] = [
  { label: 'All',       difficulty: null,            accent: 'text-slate-400' },
  { label: 'Beginner',   difficulty: 'Beginner',    accent: 'text-emerald-400' },
  { label: 'Medium',     difficulty: 'Medium',      accent: 'text-amber-400' },
  { label: 'High Stakes', difficulty: 'High Stakes', accent: 'text-rose-400' },
  { label: 'Extreme',    difficulty: 'Extreme' as const,     accent: 'text-red-400' },
  { label: 'Legendary',  difficulty: 'Legendary' as const,  accent: 'text-yellow-400' },
] as const;

interface ArenaSelectorProps {
  onPlay: (arenaId: string, isOnline: boolean) => void;
  onToast?: ToastFn;
}

interface ArenaStats {
  players: number;
  maxPlayers: number;
  /** Live real players per regional server (Task 43 — honest region counts). */
  regions?: Record<string, number>;
  /** Sibling shards per arena/region (e.g. "tier-1:DEFAULT:2": { players: 0, maxPlayers: 500 }) */
  shards?: Record<string, { players: number; maxPlayers: number }>;
}

// ── Regional server selection (Task 43) ──────────────────────────────
// The game server shards arenas by region: "tier-1:SA", "tier-1:NA", ...
// "auto" keeps the legacy behavior (region derived from the player's country);
// an explicit choice is appended to the arena id and honored by the server,
// letting friends on different countries play on the SAME regional server.
type RegionChoice = 'auto' | (typeof VALID_REGIONS)[number];

const REGION_STORAGE_KEY = 'va-server-region';

function loadStoredRegion(): RegionChoice {
  try {
    const v = window.localStorage.getItem(REGION_STORAGE_KEY);
    if (v && (VALID_REGIONS as readonly string[]).includes(v)) return v as RegionChoice;
  } catch { /* private mode / storage disabled — auto */ }
  return 'auto';
}

export function ArenaSelector({ onPlay, onToast }: ArenaSelectorProps) {
  const { player, loading } = useAuth();
  const [isOnline, setIsOnline] = useState(true);
  const [selectedTierId, setSelectedTierId] = useState<string>('tier-1');
  const [mobileExpandedId, setMobileExpandedId] = useState<string | null>('tier-1');
  const [difficultyFilter, setDifficultyFilter] = useState<string | null>('Beginner');
  const [regionChoice, setRegionChoice] = useState<RegionChoice>(loadStoredRegion);
  const [showServerMenu, setShowServerMenu] = useState(false);
  const [bufferZoneChoice, setBufferZoneChoice] = useState<null | {
    arenaName: string;
    playerCount: number;
    joinId: string;
    freshJoinId: string;
    freshRegionName: string;
    freshPlayerCount: number;
  }>(null);
  const serverMenuRef = useRef<HTMLDivElement>(null);
  const [arenaStats, setArenaStats] = useState<
    Record<string, ArenaStats>
  >({});
  // BOT-SCALE: the offline population is adaptive now (device heuristic or a
  // venom:bot-count override), so the detail card shows the REAL number this
  // device will simulate instead of a hardcoded "1,000 Bots".
  const [offlineBotLabel] = useState(() => {
    try {
      const { count, source } = resolveOfflineBotTarget();
      return `${count.toLocaleString()} Bots${source === 'device' ? ' (auto)' : ''}`;
    } catch { return 'Adaptive'; }
  });

  // Poll live arena stats every 5 seconds while in online mode.
  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;

    const fetchStats = async () => {
      try {
        const res = await fetch('/api/arena-stats');
        if (!res.ok) return;
        const data = (await res.json()) as Record<string, ArenaStats>;
        if (!cancelled) setArenaStats(data);
      } catch {
        /* network errors silently ignored — stats are decorative */
      }
    };

    void fetchStats();
    const interval = setInterval(() => void fetchStats(), 5000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isOnline]);

  // Filtered tier list for online mode (hook before early returns)
  const filteredOnlineTiers = useMemo(() => {
    if (!difficultyFilter) return ARENA_TIERS;
    return ARENA_TIERS.filter((t) => t.difficulty === difficultyFilter);
  }, [difficultyFilter]);

  // Region the player actually joins (explicit pick, or country-derived auto)
  const autoRegion = player?.country ? regionOf(player.country) : 'EU';
  const effectiveRegion: string =
    regionChoice === 'auto' ? autoRegion : regionChoice;

  // Find highest affordable tier (hook before early returns)
  const highestAffordableTier = useMemo(() => {
    if (!isOnline) return null;
    if (!player) return null;
    for (let i = ARENA_TIERS.length - 1; i >= 0; i--) {
      if (player.bankedChips >= ARENA_TIERS[i].buyIn) return ARENA_TIERS[i];
    }
    return null;
  }, [isOnline, player]);

  // Persist the regional server choice per player/device
  useEffect(() => {
    try {
      if (regionChoice === 'auto') window.localStorage.removeItem(REGION_STORAGE_KEY);
      else window.localStorage.setItem(REGION_STORAGE_KEY, regionChoice);
    } catch { /* storage unavailable — choice stays for this session only */ }
  }, [regionChoice]);

  // Close the server chooser on outside click
  useEffect(() => {
    if (!showServerMenu) return;
    const handler = (e: MouseEvent) => {
      if (serverMenuRef.current && !serverMenuRef.current.contains(e.target as Node)) {
        setShowServerMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showServerMenu]);

  // Country change → the country-derived server becomes primary again
  // (Task 46). An explicit server override is device-scoped and must not
  // outlive the country it was chosen under.
  const lastCountryRef = useRef<string | null>(null);
  useEffect(() => {
    const c = player?.country ?? null;
    if (lastCountryRef.current && c && c !== lastCountryRef.current) {
      setRegionChoice('auto');
    }
    lastCountryRef.current = c;
  }, [player?.country]);

  if (loading) return <PanelSkeleton count={4} height="h-40" />;

  if (!player) return <NotSignedIn />;

  const tiersList = isOnline ? filteredOnlineTiers : PRACTICE_TIERS;
  const selectedTier =
    tiersList.find((t) => t.id === selectedTierId) || tiersList[0];
  const canAfford = player.bankedChips >= selectedTier.buyIn;
  const canPlay = !isOnline || canAfford || (selectedTier.id === JADE_CORRIDOR_TIER_ID && (player?.tickets ?? 0) > 0);
  // Derive tier index (1-based) for display
  const tierIndex = isOnline
    ? ARENA_TIERS.findIndex((t) => t.id === selectedTier.id) + 1
    : 0;

  function handleModeSwitch(online: boolean) {
    setIsOnline(online);
    if (online) {
      setDifficultyFilter('Beginner');
      setSelectedTierId('tier-1');
      setMobileExpandedId('tier-1');
    } else {
      setSelectedTierId('practice-easy');
      setMobileExpandedId('practice-easy');
    }
  }

  function handleDifficultyFilter(diff: string | null) {
    setDifficultyFilter(diff);
    const target = diff
      ? ARENA_TIERS.find((t) => t.difficulty === diff)
      : ARENA_TIERS[0];
    if (target) {
      setSelectedTierId(target.id);
      setMobileExpandedId(target.id);
    }
  }

  function handleJumpToAffordable() {
    if (!highestAffordableTier) return;
    setDifficultyFilter(null);
    setSelectedTierId(highestAffordableTier.id);
    setMobileExpandedId(highestAffordableTier.id); // expand the accordion on mobile too
  }

  async function handleEnterArena() {
    // Jade Corridor: allow entry with Virtual Ticket even if chips insufficient
    const hasTicket = (player?.tickets ?? 0) > 0;
    const isJade = selectedTier.id === JADE_CORRIDOR_TIER_ID;
    if (isOnline && !canAfford && !(isJade && hasTicket)) {
      notify(
        'Insufficient chips to enter this arena! Claim daily rewards or play lower stakes to rebuild.',
        'error',
        onToast,
      );
      return;
    }
    // Explicit regional server choice rides on the arena id ("tier-1:NA") —
    // the game server honors it and the Arena Entry transaction uses the base id.
    const joinId =
      isOnline && regionChoice !== 'auto'
        ? `${selectedTier.id}:${regionChoice}`
        : selectedTier.id;

    // Sibling arenas are shown DIRECTLY in the lobby list (below the primary
    // arena). Players just click ENTER on whichever arena they want — no
    // choice modal needed. If the primary arena is full (500), the server
    // will auto-route to a sibling via getOrCreateArena.
    onPlay(joinId, isOnline);
  }

  return (
    <div
      id="arena-selector"
      className="grid grid-cols-1 lg:grid-cols-12 lg:gap-2 gap-2"
    >
      {/* LEFT: tier list */}
      <div className="lg:col-span-7 flex flex-col lg:gap-1 gap-1.5">
        {/* Header row: title + mode toggle */}
        <div className="flex items-center justify-between px-2">
          <div>
            <h3 className="text-[11px] lg:text-[11px] font-bold font-sans uppercase tracking-wider text-slate-400">
              {isOnline ? 'Online PvP Shards' : 'Practice Arenas'}
            </h3>
            <p className="text-[11px] text-slate-500 font-sans lg:text-[11px] lg:mt-0">
              {isOnline ? '30 tiers · 10c → 1B chips' : 'Choose your difficulty'}
            </p>
          </div>

          {/* Mode Selector */}
          <div className="flex bg-slate-950 p-0.5 lg:p-0.5 rounded-lg border border-slate-800/80">
            <button
              type="button"
              onClick={() => handleModeSwitch(true)}
              className={`px-2 py-0.5 lg:px-1.5 lg:py-0.5 rounded-md text-[11px] lg:text-[11px] font-sans font-medium flex items-center gap-1 transition-all ${
                isOnline
                  ? 'bg-primary/25 text-primary border border-primary/20'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <Users className="w-3 h-3" /> Online
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch(false)}
              className={`px-2 py-0.5 lg:px-1.5 lg:py-0.5 rounded-md text-[11px] lg:text-[11px] font-sans font-medium flex items-center gap-1 transition-all ${
                !isOnline
                  ? 'bg-amber-600/25 text-amber-300 border border-amber-500/20'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <Swords className="w-3 h-3" /> Offline
            </button>
          </div>
        </div>

        {/* Difficulty filter tabs (online mode only) */}
        {isOnline && (
          <div className="flex items-center gap-1 lg:gap-1 lg:px-1 px-1 flex-wrap">
            <Filter className="w-3 h-3 text-slate-600 shrink-0" />
            {DIFFICULTY_GROUPS.map((group) => {
              const isActive = difficultyFilter === group.difficulty;
              const count = group.difficulty
                ? ARENA_TIERS.filter((t) => t.difficulty === group.difficulty).length
                : ARENA_TIERS.length;
              return (
                <button
                  key={group.label}
                  type="button"
                  onClick={() => handleDifficultyFilter(group.difficulty)}
                  className={`px-1.5 py-0.5 lg:px-1.5 lg:py-0.5 rounded-md text-[11px] lg:text-[11px] font-sans font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                    isActive
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-slate-950 border-slate-800/80 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {group.label}
                  <span className="ml-1 text-slate-600 lg:text-[11px]">({count})</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Regional server chip + compact chooser (Task 46). The PRIMARY
            server is always the one derived from the profile country — the
            small "Choose" popover exists only for players who deliberately
            want a different regional server (e.g. cross-region friends). */}
        {isOnline && (
          <div className="relative flex items-center gap-1.5 lg:gap-1.5 lg:px-1 px-1 flex-wrap" ref={serverMenuRef}>
            <Globe className="w-3 h-3 text-slate-600 shrink-0" aria-hidden="true" />
            <span className="sr-only">Regional server</span>
            <span className="text-[11px] font-sans uppercase tracking-wider text-slate-500">Server:</span>
            <span className="flex items-center gap-1 text-[11px] font-sans font-bold text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block" aria-hidden="true" />
              {REGION_NAMES[effectiveRegion]}
            </span>
            {regionChoice !== 'auto' && (
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-amber-400/80">
                override
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowServerMenu(v => !v)}
              aria-haspopup="menu"
              aria-expanded={showServerMenu}
              className="px-1.5 py-0.5 rounded-md text-[10px] font-sans font-bold uppercase tracking-wider border bg-slate-950 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700 transition-all cursor-pointer"
            >
              Choose
            </button>

            {showServerMenu && (
              <div className="absolute z-50 top-full left-0 lg:left-1 mt-1 w-64 max-w-[calc(100vw-2rem)] bg-slate-950 border border-slate-800 rounded-lg shadow-2xl overflow-hidden">
                <div className="px-2.5 py-1.5 border-b border-slate-800">
                  <p className="text-[9px] font-sans uppercase tracking-wider text-slate-500">
                    Primary — from your country ({player.country || '?'})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setRegionChoice('auto'); setShowServerMenu(false); }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-sans text-left hover:bg-slate-900 transition ${regionChoice === 'auto' ? 'text-emerald-400' : 'text-slate-300'}`}
                >
                  <span className="flex items-center gap-1.5">
                    <Zap className="w-3 h-3 shrink-0" />
                    Auto — {REGION_NAMES[autoRegion]}
                  </span>
                  {regionChoice === 'auto' && <span className="text-[9px]">✓</span>}
                </button>
                <div className="px-2.5 py-1 border-t border-slate-800/70 bg-slate-950">
                  <p className="text-[9px] font-sans uppercase tracking-wider text-slate-500">Or pick another regional server</p>
                </div>
                <div className="max-h-56 overflow-y-auto va-scroll">
                  {REGIONS.map((r) => {
                    const isActive = regionChoice === r.code;
                    const regionLive =
                      arenaStats[selectedTier.id]?.regions?.[r.code] ?? 0;
                    return (
                      <button
                        key={r.code}
                        type="button"
                        onClick={() => { setRegionChoice(r.code); setShowServerMenu(false); }}
                        title={`Join the ${r.name} regional server${regionLive > 0 ? ` — ${regionLive} live here` : ''}`}
                        className={`w-full flex items-center justify-between px-2.5 py-1 text-[11px] font-sans text-left hover:bg-slate-900 transition ${isActive ? 'text-white bg-slate-900/70' : 'text-slate-400'}`}
                      >
                        <span>{r.name}</span>
                        <span className="flex items-center gap-1.5">
                          <span className={`font-mono ${regionLive > 0 ? 'text-emerald-400' : 'text-slate-600'}`}>
                            {regionLive} live
                          </span>
                          {isActive && <span className="text-[9px]">✓</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="px-2.5 py-1 border-t border-slate-800 text-[9px] font-sans text-slate-500">
                  You always default to your country&apos;s server unless you pick one here.
                </div>
              </div>
            )}
          </div>
        )}

        {/* Highest affordable badge (online mode) */}
        {isOnline && highestAffordableTier && (
          <div className="px-1">
            <button
              type="button"
              onClick={handleJumpToAffordable}
              className="text-[11px] lg:text-[11px] font-sans text-emerald-400/70 hover:text-emerald-400 transition-colors cursor-pointer flex items-center gap-1"
            >
              <Zap className="w-2.5 h-2.5" />
              Jump to highest affordable: {highestAffordableTier.name} ({chipFull(highestAffordableTier.buyIn)})
            </button>
          </div>
        )}

        {/* Tiers list — no max-height needed since filter shows max 6 tiers */}
        <div className="flex flex-col gap-1 lg:gap-0.5 lg:pr-0 pr-0">
          {tiersList.map((tier) => {
            const active = tier.id === selectedTierId;
            const unaffordable =
              isOnline && player.bankedChips < tier.buyIn;
            return (
              <div key={tier.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTierId(tier.id);
                    setMobileExpandedId(prev => prev === tier.id ? null : tier.id);
                  }}
                  className={`relative flex items-center justify-between p-2 lg:w-full lg:grid lg:grid-cols-[auto_1fr_5rem_7rem_auto] lg:items-center lg:p-1.5 rounded-xl border transition-all text-left group ${
                    active
                      ? 'bg-slate-800/50 border-primary shadow-md shadow-gold-dark/20'
                      : 'bg-slate-900 border-slate-800/80 hover:border-slate-700/80'
                  }`}
                >
                  <div className="flex items-center gap-2 lg:gap-2 min-w-0 lg:contents">
                    {/* Glowing accent dot */}
                    <div
                      aria-hidden="true"
                      className="w-2.5 h-2.5 lg:w-2.5 lg:h-2.5 rounded-full border border-white/20 shadow-lg shrink-0"
                      style={{
                        backgroundColor: tier.accentColor,
                        boxShadow: active
                          ? `0 0 12px ${tier.accentColor}`
                          : 'none',
                      }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] lg:text-[11px] font-bold font-sans text-white group-hover:text-gold-bright transition-colors">
                          {tier.name}
                        </span>
                        <span
                          className={`text-[11px] lg:text-[11px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider font-sans border border-transparent ${tier.color}`}
                        >
                          {tier.difficulty}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 font-sans mt-0 lg:text-[11px] lg:mt-0">
                        {tier.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 lg:gap-1.5 shrink-0 lg:contents">
                    <div className={isOnline ? 'text-right mr-1.5 select-none lg:w-20' : 'lg:w-20'}>
                      {isOnline && (
                        <>
                        <span className="text-[11px] lg:text-[11px] text-slate-500 block uppercase font-mono tracking-wider">
                          Online
                        </span>
                        <span className="text-[11px] lg:text-[11px] font-bold font-mono text-info flex items-center justify-end gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block" />
                          {arenaStats[tier.id]
                            ? `${arenaStats[tier.id].regions?.[effectiveRegion] ?? 0} / ${arenaStats[tier.id].maxPlayers.toLocaleString()}`
                            : `— / ${ONLINE_ARENA_PLAYER_CAP.toLocaleString()}`}
                        </span>
                        </>
                      )}
                    </div>
                    <div className="text-right lg:w-28">
                      <span className="text-[11px] lg:text-[11px] text-slate-500 block uppercase font-mono tracking-wider">
                        Arena Entry
                      </span>
                      <span
                        className={`text-[11px] lg:text-[11px] font-bold font-mono block ${
                          unaffordable ? 'text-red-400' : 'text-emerald-400'
                        }`}
                      >
                        {tier.buyIn === 0 ? 'FREE' : `${tier.buyIn.toLocaleString()}c`}
                      </span>
                      {tier.buyIn >= 1_000 && (
                        <span className={`text-[11px] lg:text-[11px] font-mono block mt-0 lg:mt-0 ${unaffordable ? 'text-red-400/50' : 'text-emerald-400/50'}`}>
                          {chipShort(tier.buyIn)}
                        </span>
                      )}
                    </div>
                    <ChevronRight
                      className={`w-3 h-3 lg:w-3 lg:h-3 text-slate-500 transition-transform ${
                        active ? 'translate-x-1 text-primary' : ''
                      }`}
                    />
                  </div>
                </button>

                {/* Sibling shard arenas — shown directly in the list below the
                    primary arena. Each sibling is a separate room with the same
                    tier config but its own 500-entity arena. Players just click
                    ENTER to join — no modal, no complicated choice UI. */}
                {isOnline && arenaStats[tier.id]?.shards &&
                  Object.entries(arenaStats[tier.id]?.shards ?? {})
                    .filter(([shardId]) => shardId.startsWith(`${tier.id}:${effectiveRegion}:`))
                    .map(([shardId, shardData]) => {
                      const shardNum = shardId.split(':')[2] || '2';
                      const shardPlayers = shardData.players ?? 0;
                      const shardUnaffordable = player.bankedChips < tier.buyIn;
                      return (
                        <button
                          key={shardId}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlay(shardId, isOnline);
                          }}
                          className={`relative flex items-center justify-between p-2 lg:w-full lg:grid lg:grid-cols-[auto_1fr_5rem_7rem_auto] lg:items-center lg:p-1.5 rounded-xl border transition-all text-left group ml-4 lg:ml-4 border-l-2 ${
                            shardPlayers === 0
                              ? 'bg-slate-900/50 border-slate-700/50 hover:border-emerald-600/40'
                              : 'bg-slate-900 border-slate-800/80 hover:border-slate-700/80'
                          }`}
                          style={{ borderLeftColor: tier.accentColor }}
                        >
                          <div className="flex items-center gap-2 lg:gap-2 min-w-0 lg:contents">
                            <div
                              aria-hidden="true"
                              className="w-2 h-2 lg:w-2 lg:h-2 rounded-full border border-white/20 shrink-0"
                              style={{ backgroundColor: tier.accentColor, opacity: 0.7 }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] lg:text-[11px] font-bold font-sans text-slate-300 group-hover:text-gold-bright transition-colors">
                                  {tier.name} {shardNum}
                                </span>
                                {shardPlayers === 0 && (
                                  <span className="text-[9px] lg:text-[9px] px-1 py-0.5 rounded font-bold uppercase tracking-wider font-sans border border-emerald-600/30 text-emerald-400 bg-emerald-950/30">
                                    FRESH
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 font-sans mt-0 lg:text-[11px]">
                                Sibling arena · {REGION_NAMES[effectiveRegion] || effectiveRegion}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 lg:gap-1.5 shrink-0 lg:contents">
                            <div className="text-right mr-1.5 select-none lg:w-20">
                              <span className="text-[11px] lg:text-[11px] text-slate-500 block uppercase font-mono tracking-wider">
                                Online
                              </span>
                              <span className="text-[11px] lg:text-[11px] font-bold font-mono text-info flex items-center justify-end gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block" />
                                {shardPlayers} / {shardData.maxPlayers?.toLocaleString() ?? '500'}
                              </span>
                            </div>
                            <div className="text-right lg:w-28">
                              <span className="text-[11px] lg:text-[11px] text-slate-500 block uppercase font-mono tracking-wider">
                                Arena Entry
                              </span>
                              <span className={`text-[11px] lg:text-[11px] font-bold font-mono block ${shardUnaffordable ? 'text-red-400' : 'text-emerald-400'}`}>
                                {tier.buyIn === 0 ? 'FREE' : `${tier.buyIn.toLocaleString()}c`}
                              </span>
                            </div>
                            <ChevronRight className="w-3 h-3 lg:w-3 lg:h-3 text-slate-500 transition-transform group-hover:translate-x-1 group-hover:text-primary" />
                          </div>
                        </button>
                      );
                    })
                }

                {/* Inline accordion detail — mobile only */}
                {tier.id === mobileExpandedId && (
                  <div
                    className="lg:hidden ml-4 pl-3 border-l-2 border-primary/50 py-2 flex flex-col gap-1.5"
                    style={{ borderLeftColor: tier.accentColor }}
                  >
                    {/* Stats row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-sans text-slate-400">
                      <span><span className="text-slate-500">Extraction:</span> <span className="font-mono font-semibold text-emerald-400">EXIT ANYTIME</span></span>
                      <span><span className="text-slate-500">Bots:</span> <span className="font-mono font-semibold text-info">{isOnline ? tier.botsCount.toLocaleString() : offlineBotLabel}</span></span>
                      <span><span className="text-slate-500">XP:</span> <span className="font-mono font-semibold text-gold">{isOnline ? `x${tier.rewardMultiplier}` : 'None (0 XP)'}</span></span>
                      {isOnline && (
                        <span><span className="text-slate-500">Server:</span> <span className="font-mono font-semibold text-info">{REGION_NAMES[effectiveRegion]} · {arenaStats[tier.id]?.regions?.[effectiveRegion] ?? 0} live</span></span>
                      )}
                    </div>

                    {/* Warning — full text matching desktop */}
                    <div className="text-[11px] text-info/80 font-sans leading-tight">
                      {isOnline
                        ? <><strong>ONLINE MULTIPLAYER:</strong> Live arena of {ONLINE_ARENA_PLAYER_CAP.toLocaleString()} snakes — AI bots plus real players combined. Every real join displaces a bot, so you always spawn near the action. Collect star chips from defeated <strong>real</strong> players (bots never drop stars) and extract alive to bank. Commission: <strong>0% with ≤3 real players</strong>, <strong>20% with ≥4</strong>. Die and your Arena Entry is gone.</>
                        : <><strong>OFFLINE PRACTICE MODE:</strong> Risk-free training ground. Test your skills against {offlineBotLabel} in a bounded practice arena — no wagering, no chip loss, no XP. Extract or exit anytime!</>
                      }
                    </div>

                    {/* Buy button */}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleEnterArena(); }}
                      className={`w-full py-1.5 rounded-lg font-sans font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        (!isOnline || player.bankedChips >= tier.buyIn || (tier.id === JADE_CORRIDOR_TIER_ID && (player.tickets ?? 0) > 0))
                          ? isOnline
                            ? 'bg-primary hover:bg-gold-bright text-primary-foreground shadow-lg shadow-gold-dark/30 border border-gold-dark'
                            : 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-lg shadow-amber-950/30 border border-amber-500'
                          : 'bg-slate-950 border border-slate-800 text-slate-600 cursor-not-allowed'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      {isOnline
                        ? (player.bankedChips >= tier.buyIn
                          ? `ENTER ARENA (-${chipFull(tier.buyIn)})`
                          : tier.id === JADE_CORRIDOR_TIER_ID && (player.tickets ?? 0) > 0
                            ? `ENTER (TICKET: ${player.tickets} left)`
                            : 'STAKE AMOUNT EXCEEDS BANK')
                        : 'START PRACTICE MODE (FREE)'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* RIGHT: selected arena detail card — sticky so ENTER stays visible */}
      <div className="hidden lg:flex lg:col-span-5 lg:sticky lg:top-4 lg:self-start lg:flex-col justify-between bg-slate-900 border border-slate-800 rounded-2xl p-6 lg:p-2 shadow-2xl relative overflow-hidden">
        {/* Glow */}
        <div
          aria-hidden="true"
          className="absolute -top-12 -right-12 w-48 h-48 lg:w-24 lg:h-24 rounded-full blur-3xl opacity-10 pointer-events-none transition-all duration-300"
          style={{ backgroundColor: selectedTier.accentColor }}
        />

        <div>
          <span
            className={`text-[10px] lg:text-[11px] px-2 lg:px-1.5 py-1 lg:py-0.5 rounded-full font-bold uppercase tracking-wider font-sans border border-transparent ${selectedTier.color}`}
          >
            {selectedTier.difficulty} Match
          </span>

          <h2 className="text-2xl lg:text-[11px] font-bold font-sans tracking-tight text-white mt-4 lg:mt-1 flex items-center gap-2">
            {selectedTier.name}
            {isOnline && tierIndex > 0 && (
              <span className="text-[10px] lg:text-[11px] font-mono font-bold text-slate-500 bg-slate-950/60 px-2 py-0.5 rounded-full border border-slate-800">
                TIER {tierIndex} / {ARENA_TIERS.length}
              </span>
            )}
          </h2>

          <p className="text-sm text-slate-300 font-sans mt-2.5 lg:text-[11px] lg:mt-0.5 leading-relaxed">
            {selectedTier.description}
          </p>

          {/* Details list */}
          <div className="flex flex-col gap-3 lg:gap-1 mt-6 lg:mt-1 bg-slate-950/60 p-4 lg:p-1.5 rounded-xl border border-slate-800/60">
            <DetailRow
              icon={<Landmark className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-slate-500" />}
              label="Stake Arena Entry"
              value={
                selectedTier.buyIn === 0
                  ? 'FREE'
                  : `${chipFull(selectedTier.buyIn)}`
              }
              valueClass="text-white"
            />

            <DetailRow
              icon={<Trophy className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-slate-500" />}
              label="Extraction"
              value={'EXIT ANYTIME'}
              valueClass="text-emerald-400"
            />

            <DetailRow
              icon={<Users className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-slate-500" />}
              label="Bot Population"
              value={!isOnline ? offlineBotLabel : `${selectedTier.botsCount.toLocaleString()} Bots`}
              valueClass="text-info"
            />

            {isOnline && (
              <div className="flex items-center justify-between text-xs lg:text-[11px] font-sans text-slate-400 border-t border-slate-900/50 pt-2.5 lg:pt-1 mt-0.5 lg:mt-0">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Your Server — {REGION_NAMES[effectiveRegion]}
                </span>
                <span className="font-mono text-emerald-400 font-semibold">
                  {arenaStats[selectedTier.id]
                    ? `${arenaStats[selectedTier.id].regions?.[effectiveRegion] ?? 0} / ${arenaStats[selectedTier.id].maxPlayers.toLocaleString()}`
                    : `0 / ${ONLINE_ARENA_PLAYER_CAP.toLocaleString()}`}
                </span>
              </div>
            )}

            <DetailRow
              icon={<Zap className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-slate-500" />}
              label="XP Multiplier"
              value={isOnline ? `x${selectedTier.rewardMultiplier} Multi` : 'None (0 XP)'}
              valueClass="text-gold"
            />
          </div>

          {/* Mode warning */}
          <div className="mt-4 lg:mt-1 p-3 lg:p-1.5 rounded-lg bg-muted/30 border border-border/40 text-[11px] text-info font-sans flex items-start gap-2 leading-relaxed">
            <Shield className="w-4 h-4 lg:w-3 lg:h-3 text-info shrink-0 mt-0.5" />
            <div>
              {isOnline ? (
                <span>
                  <strong>ONLINE MULTIPLAYER:</strong> Live arena of {ONLINE_ARENA_PLAYER_CAP.toLocaleString()} snakes — AI bots plus real
                  players combined. Every real join displaces a bot, so you always spawn near
                  the action. Collect star chips from defeated <strong>real</strong> players
                  (bots never drop stars) and extract alive to bank your winnings.
                  Graduated commission: <strong>0% with ≤3 real players</strong>, <strong>20% with ≥4</strong>.
                  Die and your Arena Entry is gone.
                </span>
              ) : (
                <span>
                  <strong>OFFLINE PRACTICE MODE:</strong> Risk-free training
                  ground. Test your skills against {offlineBotLabel} in a bounded practice
                  arena — no wagering, no chip loss, no XP. Extract or exit anytime!
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Enter trigger */}
        <div className="mt-6 lg:mt-1 pt-4 lg:pt-1 border-t border-slate-800/60">
          <button
            type="button"
            onClick={handleEnterArena}
            className={`w-full py-3 lg:py-1 rounded-xl font-sans font-bold text-sm lg:text-[11px] flex items-center justify-center gap-2 transition duration-200 cursor-pointer ${
              canPlay
                ? isOnline
                  ? 'bg-primary hover:bg-gold-bright text-primary-foreground shadow-lg shadow-gold-dark/30 border border-gold-dark'
                  : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white shadow-lg shadow-amber-950/30 border border-amber-500'
                : 'bg-slate-950 border border-slate-800 text-slate-600 cursor-not-allowed'
            }`}
          >
            <Play className="w-4 h-4 lg:w-3 lg:h-3 fill-current" />
            {isOnline
              ? canPlay
                ? (canAfford
                  ? `ENTER ARENA (-${chipFull(selectedTier.buyIn)})`
                  : `ENTER (TICKET: ${player?.tickets ?? 0} left)`)
                : 'STAKE AMOUNT EXCEEDS BANK'
              : 'START PRACTICE MODE (FREE)'}
          </button>
        </div>
      </div>

      {/* Dynamic Arena Scaling: buffer-zone choice modal. Shown when the
          selected arena has 450+ real players. The player can choose to
          join the crowded arena or be routed to the least-crowded regional
          server. */}
      {bufferZoneChoice && (
        <ArenaChoiceModal
          arenaName={bufferZoneChoice.arenaName}
          playerCount={bufferZoneChoice.playerCount}
          maxPlayers={ONLINE_ARENA_PLAYER_CAP}
          freshRegionName={bufferZoneChoice.freshRegionName}
          freshPlayerCount={bufferZoneChoice.freshPlayerCount}
          onChooseCrowded={() => {
            const choice = bufferZoneChoice;
            setBufferZoneChoice(null);
            onPlay(choice.joinId, true);
          }}
          onChooseFresh={() => {
            const choice = bufferZoneChoice;
            setBufferZoneChoice(null);
            onPlay(choice.freshJoinId, true);
          }}
          onClose={() => setBufferZoneChoice(null)}
        />
      )}
    </div>
  );
}

function DetailRow({
  icon,
  label,
  value,
  valueClass = 'text-white',
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="flex items-center justify-between text-[11px] lg:text-[11px] font-sans text-slate-400">
      <span className="flex items-center gap-1.5">
        {icon}
        {label}
      </span>
      <span className={`font-mono font-semibold ${valueClass}`}>{value}</span>
    </div>
  );
}

