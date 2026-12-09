/**
 * GET /api/championship/standings
 *
 * Query params:
 *   scope=global|regional|national
 *   region=APAC|SA|MEA|NA|SA_AM|EU|CIS|OC
 *   country=IN
 *   rankFilter=all|rank1|rank2_10|rank11_50|rank51_100
 *   search=q
 *   clanView=true  (returns clan-aggregated rankings instead of player list)
 */
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { championshipYear, yearizePrizeTitle, CHAMPIONSHIP_PRIZE_TIERS, countryFlag, regionOf } from '@/lib/game-config';

function prizeForRank(rank: number) {
  if (rank === 1) return CHAMPIONSHIP_PRIZE_TIERS[0];
  if (rank <= 10) return CHAMPIONSHIP_PRIZE_TIERS[1];
  if (rank <= 50) return CHAMPIONSHIP_PRIZE_TIERS[2];
  if (rank <= 100) return CHAMPIONSHIP_PRIZE_TIERS[3];
  return null;
}

function rankCat(rank: number): string {
  if (rank === 1) return 'rank1';
  if (rank <= 10) return 'rank2_10';
  if (rank <= 50) return 'rank11_50';
  return 'rank51_100';
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  // The championship year is computed PER REQUEST from the IST calendar —
  // never a hardcoded constant (a frozen 2026 constant kept serving stale
  // standings after every Jan 1 flip).
  const CURRENT_YEAR = championshipYear();
  const u = new URL(req.url);
  const scope  = u.searchParams.get('scope')  || 'global';
  const region = u.searchParams.get('region') || '';
  const country= u.searchParams.get('country')|| '';
  const rf     = u.searchParams.get('rankFilter') || 'all';
  const search = u.searchParams.get('search') || '';
  const clanV  = u.searchParams.get('clanView') === 'true';
  // Pagination params (player view only — clan view returns all clans)
  const limit = Math.min(Math.max(1, parseInt(u.searchParams.get('limit') || '25', 10) || 25), 100);
  const offset = Math.min(Math.max(0, parseInt(u.searchParams.get('offset') || '0', 10) || 0), 10000);

  /* ── Fetch registered players (banned players excluded — same policy as
     the lobby leaderboard /api/leaderboard, which filters banned=false) ── */
  const regs = await db.championshipRegistration.findMany({
    where: { year: CURRENT_YEAR, isActive: true },
    include: { player: { select: {
      userTag: true, name: true, country: true, bankedChips: true,
      level: true, clanTag: true, createdAt: true, banned: true,
    }}},
  });

  const eligible = regs.filter(r => !r.player.banned);

  const sorted = eligible
    .map(r => ({
      userTag: r.player.userTag,
      name: r.player.name,
      country: r.player.country,
      region: regionOf(r.player.country || ''),
      bankedChips: r.player.bankedChips,
      level: r.player.level,
      clanTag: r.player.clanTag || '',
      gamesPlayed: r.gamesPlayed,
      createdAt: r.player.createdAt.toISOString(),
      isPlayer: session?.userTag === r.player.userTag,
    }))
    .sort((a, b) => {
      if (b.bankedChips !== a.bankedChips) return b.bankedChips - a.bankedChips;
      if (b.level !== a.level) return b.level - a.level;
      return a.createdAt.localeCompare(b.createdAt);
    })
    .map((c, i) => ({ ...c, rank: i + 1 }));

  /* ── Clan aggregated view (with search + pagination + my-clan-rank) ──── */
  if (clanV) {
    // Fetch clan names from db.clan so search can match name, not just tag
    const clanRows = await db.clan.findMany({ select: { tag: true, name: true } });
    const clanNameMap = new Map(clanRows.map(c => [c.tag, c.name]));

    const map = new Map<string, { tag:string; name:string; totalChips:number; count:number; topChips:number; topName:string; topCountry:string; topTag:string; topLevel:number }>();
    for (const c of sorted) {
      if (!c.clanTag) continue;
      const e = map.get(c.clanTag);
      if (e) {
        e.totalChips += c.bankedChips;
        e.count++;
        if (c.bankedChips > e.topChips) { e.topChips = c.bankedChips; e.topName = c.name; e.topCountry = c.country; e.topTag = c.userTag; e.topLevel = c.level; }
      } else {
        map.set(c.clanTag, { tag: c.clanTag, name: clanNameMap.get(c.clanTag) || c.clanTag, totalChips: c.bankedChips, count: 1, topChips: c.bankedChips, topName: c.name, topCountry: c.country, topTag: c.userTag, topLevel: c.level });
      }
    }
    let clans = Array.from(map.values())
      .sort((a, b) => b.totalChips - a.totalChips)
      .map((c, i) => ({ ...c, rank: i + 1, avgChips: Math.round(c.totalChips / c.count) }));

    // Apply search filter (match tag OR name, case-insensitive)
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      clans = clans.filter(c => c.tag.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
    }

    // Capture the requesting player's clan rank (for Find My Clan button)
    let myClanStatus: { rank: number; tag: string; name: string; totalChips: number } | null = null;
    if (session?.playerId) {
      const me = sorted.find(c => c.isPlayer);
      if (me?.clanTag) {
        const allClansSorted = Array.from(map.values()).sort((a, b) => b.totalChips - a.totalChips);
        const rankIdx = allClansSorted.findIndex(c => c.tag === me.clanTag);
        if (rankIdx !== -1) {
          const myClan = allClansSorted[rankIdx];
          myClanStatus = { rank: rankIdx + 1, tag: myClan.tag, name: myClan.name, totalChips: myClan.totalChips };
        }
      }
    }

    // Pagination
    const clanTotal = clans.length;
    const paginatedClans = clans.slice(offset, offset + limit);

    return NextResponse.json({
      view: 'clan',
      entries: paginatedClans,
      total: clanTotal,
      offset,
      limit,
      hasRealData: eligible.length > 0,
      myClanStatus,
    });
  }

  /* ── Player view ──────────────────────────────────────────── */
  let filtered = sorted;
  if (scope === 'regional' && region) filtered = filtered.filter(c => c.region === region);
  else if (scope === 'national' && country) filtered = filtered.filter(c => c.country === country);
  if (rf !== 'all') {
    filtered = filtered.filter(c =>
      rf === 'rank51_100' ? (c.rank >= 51 && c.rank <= 100) : rankCat(c.rank) === rf);
  }
  if (search.trim()) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(c =>
      c.name.toLowerCase().includes(q) || c.userTag.toLowerCase().includes(q) || c.clanTag.toLowerCase().includes(q));
  }

  // Capture the TRUE total before slicing (for pagination).
  // Cap at 100 entries to match prize tiers (championship only pays top 100).
  const trueTotal = filtered.length;
  const maxChampionshipEntries = 100;
  const capped = filtered.slice(0, maxChampionshipEntries);
  // Apply pagination on top of the 100-entry cap
  const paginated = capped.slice(offset, offset + limit);

  const entries = paginated.map(c => {
    const p = prizeForRank(c.rank);
    return {
      ...c,
      prize: p ? { chipsReward: p.chipsReward, crownTitle: yearizePrizeTitle(p.crownTitle, CURRENT_YEAR) } : null,
      efficiency: c.gamesPlayed > 0 ? Math.round(c.bankedChips / c.gamesPlayed) : 0,
      flag: countryFlag(c.country),
    };
  });

  /* ── Player summary (for My Championship card) ────────────── */
  type PlayerStatus = {
    rank: number; bankedChips: number; gamesPlayed: number; efficiency: number;
    prize: { chipsReward: number; crownTitle: string } | null;
    gapAbove: number | null; gapBelow: number | null;
    aboveName: string | null; belowName: string | null;
  };
  let playerStatus: PlayerStatus | null = null;
  if (session) {
    const me = sorted.find(c => c.isPlayer);
    if (me) {
      const idx = sorted.indexOf(me);
      const above = idx > 0 ? sorted[idx - 1] : null;
      const below = idx < sorted.length - 1 ? sorted[idx + 1] : null;
      playerStatus = {
        rank: me.rank,
        bankedChips: me.bankedChips,
        gamesPlayed: me.gamesPlayed,
        efficiency: me.gamesPlayed > 0 ? Math.round(me.bankedChips / me.gamesPlayed) : 0,
        prize: prizeForRank(me.rank) ? { chipsReward: prizeForRank(me.rank)!.chipsReward, crownTitle: yearizePrizeTitle(prizeForRank(me.rank)!.crownTitle, CURRENT_YEAR) } : null,
        gapAbove: above ? above.bankedChips - me.bankedChips : null,
        gapBelow: below ? me.bankedChips - below.bankedChips : null,
        aboveName: above?.name ?? null,
        belowName: below?.name ?? null,
      };
    }
  }

  return NextResponse.json({ view: scope, entries, total: trueTotal, offset, limit, hasRealData: eligible.length > 0, playerStatus });
}
