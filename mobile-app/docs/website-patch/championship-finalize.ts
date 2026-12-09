// Shared championship year-close core (Jan-1 automation fix).
//
// Used by BOTH:
//   - ensureYearRollover() in lib/year-rollover.ts  → the AUTOMATIC Jan 1 IST
//     close (snapshot -> crown -> reset -> pay -> archive in one transaction)
//   - POST /api/admin/championship/finalize         → the MANUAL fallback
//     (admin session; same ranking, same prizes, same archive gate)
//
// so the manual tool and the automation can never drift apart.
//
// TRAP THIS KILLS (old behavior): the manual tool ranked winners by the LIVE
// bankedChips, so running it on Jan 1+ (after the automatic reset zeroed every
// wallet) picked wrong winners, and running it Dec 31 (before the reset) paid
// prizes straight into wallets the Jan 1 reset then wiped. One bad outcome was
// unavoidable. Now the automatic path computes standings from PRE-reset chips,
// zeroes wallets, THEN pays the prizes — winners start the new year holding
// exactly their prize chips, and nothing else survives the reset.
//
// SAFETY:
//   - Idempotent money path: an archive row with payoutsProcessed=true refuses
//     a second payout for the same year (status 'already_processed').
//   - A durable year-end SNAPSHOT of the final standings is written to
//     GameConfig (key championship_final_standings_<year>) BEFORE any reset,
//     so the final rankings are permanently auditable even after every wallet
//     is zeroed. No schema migration needed — GameConfig.value is a text field.
import { Prisma } from '@prisma/client';
import { CHAMPIONSHIP_PRIZE_TIERS, yearizePrizeTitle } from '@/lib/game-config';

export type FinalizeTx = Prisma.TransactionClient;

export interface FinalizeRankRow {
  playerId: string;
  userTag: string;
  name: string;
  country: string;
  bankedChips: number;
  level: number;
  clanTag: string;
  createdAt: number;
  banned?: boolean;
  gamesPlayed?: number;
}

export type FinalizeOutcome = {
  status: 'paid' | 'already_processed' | 'no_registrations';
  year: number;
  totalParticipants: number;
  winnersPaid: number;
  inducted: number;
  winner: { tag: string; name: string; country: string; chips: number } | null;
  topClan: { tag: string; count: number } | null;
};

export function prizeForRank(rank: number) {
  if (rank === 1) return CHAMPIONSHIP_PRIZE_TIERS[0];
  if (rank <= 10) return CHAMPIONSHIP_PRIZE_TIERS[1];
  if (rank <= 50) return CHAMPIONSHIP_PRIZE_TIERS[2];
  if (rank <= 100) return CHAMPIONSHIP_PRIZE_TIERS[3];
  return null;
}

export function hofBadgeForRank(rank: number): string {
  if (rank === 1) return 'crown';
  if (rank <= 10) return 'silver';
  if (rank <= 50) return 'bronze';
  return 'contender';
}

/**
 * Rank eligible registrations by the SAME order as the live standings API:
 * bankedChips desc -> level desc -> join date asc.
 */
export function rankRegistrations(rows: FinalizeRankRow[]): FinalizeRankRow[] {
  return [...rows].sort((a, b) => {
    if (b.bankedChips !== a.bankedChips) return b.bankedChips - a.bankedChips;
    if (b.level !== a.level) return b.level - a.level;
    return a.createdAt - b.createdAt;
  });
}

/**
 * Durable year-end snapshot — the authoritative final standings, written
 * BEFORE any wallet reset. Capped at 1000 rows (~150 KB) to stay well within
 * a sane GameConfig row size. upsert = re-running a manual finalize after a
 * partial failure refreshes the snapshot instead of failing.
 */
export async function writeFinalStandingsSnapshot(
  tx: FinalizeTx,
  year: number,
  source: 'auto-rollover' | 'manual-finalize',
  ranked: FinalizeRankRow[],
): Promise<number> {
  if (ranked.length === 0) return 0;
  const payload = {
    year,
    source,
    generatedAt: new Date().toISOString(),
    note: 'PRE-RESET final bankedChips — the authoritative year-end championship standings.',
    entries: ranked.slice(0, 1000).map((c, i) => ({
      rank: i + 1,
      userTag: c.userTag,
      name: c.name,
      country: c.country,
      chips: c.bankedChips,
      level: c.level,
      clanTag: c.clanTag,
      gamesPlayed: c.gamesPlayed ?? null,
    })),
  };
  const key = `championship_final_standings_${year}`;
  await tx.gameConfig.upsert({
    where: { key },
    create: {
      key,
      value: JSON.stringify(payload),
      label: `Championship ${year} final standings snapshot (pre-reset)`,
      category: 'economy',
      type: 'json',
    },
    update: { value: JSON.stringify(payload) },
  });
  return payload.entries.length;
}

/**
 * Crown + pay + induct + archive for one championship year. The caller owns
 * the transaction (and therefore WHERE in its own flow the wallet reset
 * happens). Ranking is computed from whatever bankedChips currently hold, so
 * the automatic rollover must call this AFTER zeroing wallets only when it has
 * already captured the ranked list — see year-rollover.ts for the canonical
 * snapshot -> rank -> zero -> pay order.
 */
export async function finalizeChampionshipInTx(
  tx: FinalizeTx,
  year: number,
  opts: { preRanked?: FinalizeRankRow[] } = {},
): Promise<FinalizeOutcome> {
  const base: FinalizeOutcome = {
    status: 'no_registrations', year, totalParticipants: 0, winnersPaid: 0,
    inducted: 0, winner: null, topClan: null,
  };

  // 0) Idempotency gate — refuse if this year was already finalized & paid.
  const existingArchive = await tx.championshipArchive.findUnique({ where: { year } });
  if (existingArchive?.payoutsProcessed) {
    return {
      ...base,
      status: 'already_processed',
      totalParticipants: existingArchive.totalParticipants ?? 0,
    };
  }

  // 1) Load + rank the year's ACTIVE registrations (banned excluded — same
  //    policy as the standings API and lobby leaderboard). A caller that has
  //    already ranked from PRE-reset chips (the automatic Jan 1 rollover)
  //    passes preRanked — in that case the live chips MUST NOT be re-read,
  //    because the caller may have already zeroed wallets inside the same
  //    transaction (zeroed chips would rank everybody equally).
  let sorted: FinalizeRankRow[];
  if (opts.preRanked && opts.preRanked.length > 0) {
    sorted = opts.preRanked;
  } else {
    const regs = await tx.championshipRegistration.findMany({
      where: { year, isActive: true },
      include: { player: { select: {
        id: true, userTag: true, name: true, country: true, bankedChips: true,
        level: true, clanTag: true, createdAt: true, banned: true,
      }}},
    });
    const eligible = regs.filter((r) => !r.player.banned);
    if (eligible.length === 0) return base;
    sorted = rankRegistrations(eligible.map((r) => ({
      playerId: r.player.id,
      userTag: r.player.userTag,
      name: r.player.name,
      country: r.player.country,
      bankedChips: r.player.bankedChips,
      level: r.player.level,
      clanTag: r.player.clanTag || '',
      createdAt: r.player.createdAt.getTime(),
    })));
  }

  const winners = sorted.slice(0, 100)
    .map((c, i) => ({ ...c, rank: i + 1, prize: prizeForRank(i + 1) }))
    .filter((c) => c.prize !== null);

  const winner = sorted[0];

  // Top clan = most members inside the top 100 (tie -> first encountered),
  // matching the archive field's documented meaning.
  const clanCount = new Map<string, { count: number }>();
  for (const c of sorted.slice(0, 100)) {
    if (!c.clanTag) continue;
    const e = clanCount.get(c.clanTag) ?? { count: 0 };
    e.count += 1;
    clanCount.set(c.clanTag, e);
  }
  let topClan: { tag: string; count: number } | null = null;
  for (const [tag, e] of clanCount) {
    if (!topClan || e.count > topClan.count) topClan = { tag, count: e.count };
  }
  let topClanName: string | null = null;
  if (topClan) {
    const clan = await tx.clan.findUnique({ where: { tag: topClan.tag }, select: { name: true } });
    topClanName = clan?.name ?? topClan.tag;
  }

  // 2) Prize payouts — one updateMany per distinct reward tier.
  const byReward = new Map<number, string[]>();
  for (const w of winners) {
    const ids = byReward.get(w.prize!.chipsReward) ?? [];
    ids.push(w.playerId);
    byReward.set(w.prize!.chipsReward, ids);
  }
  let paid = 0;
  for (const [reward, ids] of byReward) {
    const res = await tx.player.updateMany({
      where: { id: { in: ids } },
      data: { bankedChips: { increment: reward }, totalEarned: { increment: reward } },
    });
    paid += res.count;
  }

  // 3) HOF inductions — same badge/title resolution as /api/hof/induct so
  //    manual and automated entries are indistinguishable. Titles go through
  //    yearizePrizeTitle so e.g. 2027's winner is "2027 WORLD NAAGMONEY
  //    CHAMPION", never the 2026 placeholder.
  const hofRows = winners.map((w) => ({
    playerId: w.playerId,
    inductionType: 'championship' as const,
    championshipYear: year,
    championshipRank: w.rank,
    hofBadge: hofBadgeForRank(w.rank),
    title: yearizePrizeTitle(w.prize!.title, year),
    chipsAtInduction: w.bankedChips,
  }));
  // Replace any pre-existing (e.g. manually inducted) championship entries
  // for this year with the canonical finalization records.
  await tx.hallOfFameEntry.deleteMany({
    where: { inductionType: 'championship', championshipYear: year },
  });
  await tx.hallOfFameEntry.createMany({ data: hofRows });
  const inducted = hofRows.length;

  // 4) Archive row — payoutsProcessed=true is the idempotency gate.
  await tx.championshipArchive.upsert({
    where: { year },
    create: {
      year,
      title: `${year} Annual NaagMoney World Championship`,
      status: 'completed',
      winnerTag: winner.userTag,
      winnerName: winner.name,
      winnerCountry: winner.country,
      winnerClanTag: winner.clanTag || null,
      winnerChips: winner.bankedChips,
      totalParticipants: sorted.length,
      topClanTag: topClan?.tag ?? null,
      topClanName: topClanName,
      payoutsProcessed: true,
      finalizedAt: new Date(),
    },
    update: {
      status: 'completed',
      winnerTag: winner.userTag,
      winnerName: winner.name,
      winnerCountry: winner.country,
      winnerClanTag: winner.clanTag || null,
      winnerChips: winner.bankedChips,
      totalParticipants: sorted.length,
      topClanTag: topClan?.tag ?? null,
      topClanName: topClanName,
      payoutsProcessed: true,
      finalizedAt: new Date(),
    },
  });

  return {
    status: 'paid',
    year,
    totalParticipants: sorted.length,
    winnersPaid: paid,
    inducted,
    winner: { tag: winner.userTag, name: winner.name, country: winner.country, chips: winner.bankedChips },
    topClan,
  };
}
