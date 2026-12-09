'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  GlowBlob,
  NotSignedIn,
  notify,
  type ToastFn,
} from './_panel-primitives';
import {
  Sparkles,
  Timer,
  Activity,
} from 'lucide-react';
import { Pagination } from '@/components/ui/pagination';
import { PlayerStatusCard, type PlayerStatus } from './championships/player-status-card';
import {
  StandingsTable,
  PastChampionships,
  type Scope,
  type RankFilter,
  type ApiEntry,
  type ClanEntry,
  type ArchiveEntry,
} from './championships/standings-table';
import { countryFlag, championshipYear, type InspectedPlayer } from '@/lib/game-config';

// ============================================================================
// Types
// ============================================================================

interface ChampionshipsProps {
  onToast?: ToastFn;
  /** Open a player's profile (inspector modal) from the standings/podium/clan view. */
  onInspectPlayer?: (p: InspectedPlayer) => void;
}

// ============================================================================
// Constants
// ============================================================================

const CHAMPIONSHIP_END_DATE = new Date('2027-01-01T00:00:00Z');

// ============================================================================
// Helpers
// ============================================================================

function pad2(n: number) { return String(n).padStart(2, '0'); }

function useCountdown(target: Date) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const diff = Math.max(0, target.getTime() - now);
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff % 86_400_000) / 3_600_000),
    minutes: Math.floor((diff % 3_600_000) / 60_000),
    seconds: Math.floor((diff % 60_000) / 1000),
  };
}

// ============================================================================
// Main Component
// ============================================================================

export function Championships({ onToast, onInspectPlayer }: ChampionshipsProps) {
  const { player, refresh } = useAuth();
  const isAdmin = player?.role === 'admin';
  const listRef = useRef<HTMLOListElement>(null);
  const cd = useCountdown(CHAMPIONSHIP_END_DATE);

  // ── State ────────────────────────────────────────────────────────────────
  const [scope, setScope] = useState<Scope>('GLOBAL');
  const [region, setRegion] = useState('ALL');
  const [country, setCountry] = useState('ALL');
  const [rankFilter, setRankFilter] = useState<RankFilter>('all');
  const [search, setSearch] = useState('');
  // Debounced search — the standings API is server-side; without this we fire
  // one request per keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const [findMeHighlight, setFindMeHighlight] = useState(false);
  const [findMeResult, setFindMeResult] = useState<ApiEntry | null>(null);

  // Profile inspection — championship rank IS the global ladder rank (standings
  // sort by lifetime banked chips), so it is passed as globalRank for the
  // inspector's rank chip.
  function inspectEntry(e: ApiEntry) {
    onInspectPlayer?.({
      name: e.name, userTag: e.userTag, country: e.country,
      flag: countryFlag(e.country), bankedChips: e.bankedChips, level: e.level,
      clanTag: e.clanTag || undefined,
      clanName: e.clanTag ? 'Clan ' + e.clanTag : undefined,
      globalRank: e.rank,
    });
  }

  function inspectClanTop(c: ClanEntry) {
    if (!c.topTag) return;
    onInspectPlayer?.({
      name: c.topName, userTag: c.topTag, country: c.topCountry,
      flag: countryFlag(c.topCountry), bankedChips: c.topChips, level: c.topLevel,
      clanTag: c.tag, clanName: 'Clan ' + c.tag,
    });
  }

  // P3: API-driven state
  const [registered, setRegistered] = useState(false);
  const [regChecked, setRegChecked] = useState(false); // true once the register check fetch completes
  const [gamesPlayed, setGamesPlayed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<ApiEntry[]>([]);
  const [clanEntries, setClanEntries] = useState<ClanEntry[]>([]);
  // Pagination state — player view
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  // Pagination state — clan view (independent from player view)
  const [clanPage, setClanPage] = useState(1);
  const [clanPageSize, setClanPageSize] = useState(25);
  const [clanTotal, setClanTotal] = useState(0);
  const [myClanStatus, setMyClanStatus] = useState<{ rank: number; tag: string; name: string; totalChips: number } | null>(null);
  const [hasRealData, setHasRealData] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus | null>(null);
  const [archives, setArchives] = useState<ArchiveEntry[]>([]);

  // ── Data loading helper (called from handlers, not directly in effects) ──
  const fetchStandings = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({ scope: scope === 'CLAN' ? 'global' : scope });
      if (scope === 'REGIONAL' && region !== 'ALL') params.set('region', region);
      if (scope === 'NATIONAL' && country !== 'ALL') params.set('country', country);
      if (rankFilter !== 'all') params.set('rankFilter', rankFilter);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch);
      // Pagination params (player view only)
      params.set('limit', String(pageSize));
      params.set('offset', String((page - 1) * pageSize));
      const res = await fetch(`/api/championship/standings?${params}`);
      if (res.ok) {
        const data = await res.json();
        setHasRealData(data.hasRealData);
        setPlayerStatus(data.playerStatus ?? null);
        setEntries(data.entries ?? []);
        if (typeof data.total === 'number') setTotal(data.total);
      }
    } catch { /* silent */ }
    if (!silent) setLoading(false);
  }, [scope, region, country, rankFilter, debouncedSearch, page, pageSize]);

  const fetchClans = useCallback(async () => {
    try {
      const params = new URLSearchParams({ clanView: 'true' });
      if (debouncedSearch.trim()) params.set('search', debouncedSearch);
      params.set('limit', String(clanPageSize));
      params.set('offset', String((clanPage - 1) * clanPageSize));
      const res = await fetch(`/api/championship/standings?${params}`);
      if (res.ok) {
        const data = await res.json();
        setClanEntries(data.entries ?? []);
        if (data.hasRealData) setHasRealData(true);
        if (typeof data.total === 'number') setClanTotal(data.total);
        setMyClanStatus(data.myClanStatus ?? null);
      }
    } catch { /* silent */ }
  }, [debouncedSearch, clanPage, clanPageSize]);

  // ── Mount: load registration, archives, clans ────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [regRes, arcRes, clanRes] = await Promise.all([
          fetch('/api/championship/register'),
          fetch('/api/championship/archives'),
          fetch(`/api/championship/standings?clanView=true&limit=${clanPageSize}&offset=${(clanPage - 1) * clanPageSize}`),
        ]);
        if (regRes.ok && !cancelled) {
          const d = await regRes.json();
          setRegistered(d.registered);
          setGamesPlayed(d.gamesPlayed ?? 0);
          setRegChecked(true);
        } else if (!cancelled) {
          setRegChecked(true);
        }
        if (arcRes.ok && !cancelled) {
          const d = await arcRes.json();
          setArchives(d.archives ?? []);
        }
        if (clanRes.ok && !cancelled) {
          const d = await clanRes.json();
          setClanEntries(d.entries ?? []);
          if (d.hasRealData) setHasRealData(true);
          if (typeof d.total === 'number') setClanTotal(d.total);
          setMyClanStatus(d.myClanStatus ?? null);
        }
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Reset to page 1 when scope/filters change
  useEffect(() => {
    setPage(1);
  }, [scope, region, country, rankFilter, debouncedSearch]);

  // ── Standings: refetch when scope/filters/page/pageSize change ────────────
  useEffect(() => {
    if (scope === 'CLAN') return;
    let cancelled = false;
    const params = new URLSearchParams({ scope });
    if (scope === 'REGIONAL' && region !== 'ALL') params.set('region', region);
    if (scope === 'NATIONAL' && country !== 'ALL') params.set('country', country);
    if (rankFilter !== 'all') params.set('rankFilter', rankFilter);
    if (debouncedSearch.trim()) params.set('search', debouncedSearch);
    params.set('limit', String(pageSize));
    params.set('offset', String((page - 1) * pageSize));
    queueMicrotask(() => setLoading(true));
    fetch(`/api/championship/standings?${params}`)
      .then(r => r.json())
      .then(data => { if (!cancelled) { setHasRealData(data.hasRealData); setPlayerStatus(data.playerStatus ?? null); setEntries(data.entries ?? []); if (typeof data.total === 'number') setTotal(data.total); } })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [scope, region, country, rankFilter, debouncedSearch, page, pageSize]);

  // Reset clan page to 1 when search changes
  useEffect(() => {
    setClanPage(1);
  }, [debouncedSearch]);

  // ── Clan view: refetch when clan page/pageSize/search changes ─────────────
  useEffect(() => {
    if (scope !== 'CLAN') return;
    let cancelled = false;
    const params = new URLSearchParams({ clanView: 'true' });
    if (debouncedSearch.trim()) params.set('search', debouncedSearch);
    params.set('limit', String(clanPageSize));
    params.set('offset', String((clanPage - 1) * clanPageSize));
    fetch(`/api/championship/standings?${params}`)
      .then(r => r.json())
      .then(data => { if (!cancelled) { setClanEntries(data.entries ?? []); if (typeof data.total === 'number') setClanTotal(data.total); setMyClanStatus(data.myClanStatus ?? null); if (data.hasRealData) setHasRealData(true); } })
      .catch(() => {})
      .finally(() => {});
    return () => { cancelled = true; };
  }, [scope, debouncedSearch, clanPage, clanPageSize]);

  // ── Find My Clan: jump to the page containing the player's clan ──────────
  function handleFindMyClan() {
    if (!myClanStatus) return;
    const targetPage = Math.floor((myClanStatus.rank - 1) / clanPageSize) + 1;
    setClanPage(targetPage);
  }

  // ── Display entries: use real data or empty ─────────────────────────────
  const displayEntries = useMemo<ApiEntry[]>(() => {
    if (hasRealData) return entries;
    return [];
  }, [hasRealData, entries]);

  // ── Filtered entries ──────────────────────────────────────────────────────
  const filteredEntries = useMemo(() => {
    return displayEntries;
  }, [displayEntries]);

  const top3 = useMemo(() => (scope === 'CLAN' ? [] : filteredEntries.slice(0, 3)), [scope, filteredEntries]);

  // ── Player summary data ──────────────────────────────────────────────────
  const mySummary = useMemo(() => {
    if (!registered || !player) return null;
    if (playerStatus) return playerStatus;
    const me = displayEntries.find(c => c.isPlayer);
    if (!me) return null;
    const idx = displayEntries.indexOf(me);
    const above = idx > 0 ? displayEntries[idx - 1] : null;
    const below = idx < displayEntries.length - 1 ? displayEntries[idx + 1] : null;
    return {
      rank: me.rank, bankedChips: me.bankedChips, gamesPlayed: me.gamesPlayed,
      efficiency: me.efficiency, prize: me.prize,
      gapAbove: above ? above.bankedChips - me.bankedChips : null,
      gapBelow: below ? me.bankedChips - below.bankedChips : null,
      aboveName: above?.name ?? null, belowName: below?.name ?? null,
    };
  }, [registered, player, playerStatus, displayEntries]);

  if (!player) return <NotSignedIn />;

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handleRegister() {
    if (registered) {
      notify(`You are already registered for the ${championshipYear()} Championship — play games to climb ranks!`, 'info', onToast);
      return;
    }
    try {
      const res = await fetch('/api/championship/register', { method: 'POST' });
      // Safe parse: a 500 from a mis-deployed server may be HTML — never let
      // json() throw inside this handler or it masquerades as "Network error".
      let data: { error?: string; gamesPlayed?: number } | null = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (res.ok && data) {
        setRegistered(true);
        setGamesPlayed(data.gamesPlayed ?? 0);
        notify(`🏆 REGISTERED FOR THE ${championshipYear()} ANNUAL NAAGMONEY WORLD CHAMPIONSHIP! Match limit: 10,000 — good luck!`, 'success', onToast);
        fetchStandings(true); fetchClans();
      } else {
        notify(data?.error || `Registration failed (server error ${res.status}).`, 'error', onToast);
      }
    } catch {
      notify('Network error during registration. Check your connection and try again.', 'error', onToast);
    }
  }

  function handleFindMe() {
    setFindMeResult(null);
    if (scope === 'CLAN') {
      notify('Find Me tracks your personal rank — switch to Global, Regional, or National tabs.', 'info', onToast);
      return;
    }
    if (!registered || !player) { notify('Register for the championship first!', 'error', onToast); return; }
    const myRow = listRef.current?.querySelector<HTMLElement>('[data-champ-me="true"]');
    if (myRow) {
      myRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFindMeHighlight(true);
      setTimeout(() => setFindMeHighlight(false), 3000);
      notify('Found you in the standings!', 'success', onToast);
    } else if (mySummary) {
      // Standings list is capped at the top 100 — registered players outside
      // it still get their real rank from the server's playerStatus.
      const me = displayEntries.find(c => c.isPlayer);
      if (me) {
        setFindMeResult(me);
        notify(`You're ranked #${me.rank} globally — not visible in the current view.`, 'info', onToast);
      } else {
        setFindMeResult({
          rank: mySummary.rank,
          userTag: player.userTag,
          name: player.name,
          country: player.country ?? '',
          region: '',
          bankedChips: mySummary.bankedChips,
          level: player.level,
          clanTag: player.clanTag ?? '',
          gamesPlayed: mySummary.gamesPlayed,
          createdAt: '',
          isPlayer: true,
          prize: mySummary.prize,
          efficiency: mySummary.efficiency,
          flag: '',
        });
        notify(`You're ranked #${mySummary.rank} globally — your row isn't in the current view.`, 'info', onToast);
      }
    } else {
      notify('Could not find your championship entry.', 'error', onToast);
    }
  }

  function handleScopeChange(s: Scope) {
    setScope(s);
    setRegion('ALL');
    setCountry('ALL');
    setRankFilter('all');
    setSearch('');
    setFindMeResult(null);
  }

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="relative rounded-2xl border border-slate-800/80 bg-slate-900/60 shadow-md p-2.5 sm:p-5 lg:p-2 overflow-hidden">
      <GlowBlob color="bg-amber-500/10" className="-top-12 -right-12 w-64 h-64 lg:w-32 lg:h-32" />

      {/* ═══ HERO BANNER ═══ */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-950/40 via-slate-900 to-bronze-dark/40 p-2.5 sm:p-5 lg:p-2 border border-amber-500/30 shadow-md mb-3 sm:mb-6 lg:mb-1">
        <div className="absolute top-0 right-0 w-72 h-72 bg-amber-500/10 rounded-full blur-3xl pointer-events-none lg:w-32 lg:h-32" aria-hidden />
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap mb-2 sm:mb-3 lg:mb-0.5">
          <span className="bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded uppercase tracking-widest">OFFICIAL 1-YEAR TOURNAMENT</span>
          <span className="inline-flex items-center gap-1 bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded uppercase tracking-widest">
            <Activity className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> DB-BACKED REGISTRATION
          </span>
          <span className="inline-flex items-center gap-1 bg-gold/15 border border-gold/40 text-gold-bright text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded uppercase tracking-widest">
            <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> JAN 1 HALL OF FAME PAYOUT
          </span>
        </div>
        <h1 className="text-lg sm:text-2xl md:text-3xl font-black text-white tracking-tight lg:text-sm">{championshipYear()} ANNUAL NAAGMONEY WORLD CHAMPIONSHIP</h1>
        <p className="text-[11px] sm:text-xs md:text-sm text-slate-300 mt-1.5 sm:mt-2 lg:text-[11px] max-w-3xl leading-relaxed">
          Join anytime during the year! Play up to 10,000 ranked games. When the year ends, the <strong className="text-amber-300">top 100 registered players with the most banked chips</strong> share a massive chip prize pool and are permanently inducted into the Hall of Fame on January 1st — track your position across Global, Regional, National, and Clan standings!
        </p>
        <div className="mt-3 sm:mt-5 p-2.5 sm:p-4 rounded-xl bg-slate-950/70 border border-amber-500/30 lg:mt-1 lg:p-1.5">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2 flex-wrap gap-1.5 sm:gap-2 lg:mb-0.5 lg:gap-1">
            <span className="inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-widest text-amber-300"><Timer className="w-3 h-3 sm:w-4 sm:h-4 lg:w-3 lg:h-3" /> YEAR-END FINALE &amp; JAN 1 PAYOUT IN:</span>
            <span className="text-[10px] sm:text-[11px] font-mono text-slate-500">Payout Date: Midnight UTC, 01 January 2027</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2 md:gap-3 lg:gap-1">
            {[{ v: cd.days, l: 'Days' }, { v: cd.hours, l: 'Hours' }, { v: cd.minutes, l: 'Mins' }, { v: cd.seconds, l: 'Secs' }].map((t) => (
              <div key={t.l} className="text-center bg-slate-900 border border-slate-800 rounded-lg py-1.5 sm:py-2.5 lg:py-1">
                <div className="text-lg sm:text-2xl md:text-3xl font-black font-mono text-amber-400 tabular-nums lg:text-sm">{pad2(t.v)}</div>
                <div className="text-[9px] sm:text-[11px] font-mono uppercase text-slate-500 mt-0.5">{t.l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ═══ PAST CHAMPIONSHIP ARCHIVES (P3-4) ═══ */}
      <PastChampionships archives={archives} />

      {/* ═══ PLAYER STATUS + PRIZE TIERS ═══ */}
      {regChecked && (
      <PlayerStatusCard
        registered={registered}
        mySummary={mySummary}
        player={player}
        gamesPlayed={gamesPlayed}
        onRegister={handleRegister}
      />
      )}

      {/* ═══ STANDINGS TABLE ═══ */}
      <StandingsTable
        scope={scope}
        region={region}
        country={country}
        rankFilter={rankFilter}
        search={search}
        onScopeChange={handleScopeChange}
        onRegionChange={setRegion}
        onCountryChange={setCountry}
        onRankFilterChange={setRankFilter}
        onSearchChange={setSearch}
        entries={filteredEntries}
        clanEntries={clanEntries}
        hasRealData={hasRealData}
        isAdmin={isAdmin}
        loading={loading}
        findMeHighlight={findMeHighlight}
        findMeResult={findMeResult}
        listRef={listRef}
        onFindMe={handleFindMe}
        onClearFindMeResult={() => setFindMeResult(null)}
        onInspect={inspectEntry}
        onInspectClanTop={inspectClanTop}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        clanPage={clanPage}
        clanPageSize={clanPageSize}
        clanTotal={clanTotal}
        onClanPageChange={setClanPage}
        onClanPageSizeChange={(size) => {
          setClanPageSize(size);
          setClanPage(1);
        }}
        myClanStatus={myClanStatus}
        onFindMyClan={handleFindMyClan}
      />
    </div>
  );
}

