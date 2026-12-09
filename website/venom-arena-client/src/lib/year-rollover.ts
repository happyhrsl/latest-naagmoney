// Yearly wallet rollover (locked spec 2026-09-04):
// "On 1 Jan every wallet resets to zero for the New Year Championship."
//
// Semantics:
//   - bankedChips -> 0 for EVERYONE. Levels, stats, cosmetics, passes and
//     tickets are untouched.
//   - Chips already staked in live matches settle into the zeroed wallet
//     when their results arrive (extracts still credit; deaths add nothing).
//   - The reset fires when the year flips in IST (UTC+5:30) — the player
//     base's calendar.
//
// Mechanism: lazy + idempotent. `ensureYearRollover()` is called from
// getSession() (every authenticated request); it is memoized to a single
// integer compare per process per year, and a CAS'd GameConfig marker row
// guarantees exactly one process performs the bulk reset even across
// restarts — no cron dependency, works after downtime over New Year.
import { db } from '@/lib/db';
import {
  finalizeChampionshipInTx,
  rankRegistrations,
  writeFinalStandingsSnapshot,
  prizeForRank,
  type FinalizeRankRow,
} from '@/lib/championship-finalize';

const ROLLOVER_KEY = 'wallet_reset_year';

let lastCheckedYear = 0;

export function currentIstYear(now = Date.now()): number {
  return new Date(now + 5.5 * 60 * 60 * 1000).getUTCFullYear();
}

export async function ensureYearRollover(): Promise<void> {
  const year = currentIstYear();
  if (year === lastCheckedYear) return;
  // Set immediately — at most one DB pass per year per process, even under
  // concurrent first-requests after a year flip.
  lastCheckedYear = year;
  try {
    await db.$transaction(async (tx) => {
      const current = await tx.gameConfig.findUnique({ where: { key: ROLLOVER_KEY } });
      if (!current) {
        // FIRST RUN BASELINE: record the deployment year WITHOUT resetting —
        // otherwise deploying mid-year would wipe every wallet immediately.
        // The reset must only ever fire on a genuine year FLIP (Jan 1).
        await tx.gameConfig.create({
          data: {
            key: ROLLOVER_KEY,
            value: String(year),
            label: 'Last wallet reset year (Jan 1 IST)',
            category: 'economy',
            type: 'string',
          },
        });
        return;
      }
      const marker = Number(current.value);
      if (marker >= year) return;
      // CAS claim: only one process wins the year-close.
      const claimed = await tx.gameConfig.updateMany({
        where: { key: ROLLOVER_KEY, value: current.value },
        data: { value: String(year) },
      });
      if (claimed.count !== 1) return;
      // ONE PROTECTED STEP — snapshot -> crown -> reset -> pay -> archive:
      //   1. Rank the finished year's championship from PRE-reset chips and
      //      write a permanent final-standings snapshot (GameConfig).
      //   2. Zero every wallet (the New Year reset).
      //   3. Pay the top-100 prizes into the FRESH wallets + induct the Hall
      //      of Fame + write the archive (payoutsProcessed=true gate).
      // Everything here is one transaction: if any step fails, ALL of it rolls
      // back (including the marker above) and the next request retries safely.
      const outcome = await autoFinalizeAndReset(tx, year);
      console.info(
        `[year-rollover] Year ${year} IST close: ${JSON.stringify(outcome)}`,
      );
    });
  } catch (e) {
    // Never block auth on rollover problems. The memoized year advanced, but
    // the marker row is only written on success — a restart re-checks and
    // completes the reset. Acceptable eventual consistency for a yearly event.
    console.error('[year-rollover] failed:', e);
  }
}

/**
 * The automatic Jan 1 IST close. MUST run inside the caller's transaction.
 *
 * Order matters and is the whole point of this function:
 *   snapshot -> rank (PRE-reset chips) -> zero wallets -> pay -> induct -> archive
 *
 * Old trap this replaces: the manual finalize tool ranked by live chips, so
 * paying before the reset got prizes wiped by the reset, and paying after the
 * reset picked winners from zeroed wallets. Neither is possible anymore:
 * winners are always computed from year-end (pre-reset) chips, and prizes are
 * always paid into the fresh (post-reset) wallets.
 */
async function autoFinalizeAndReset(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], newYear: number) {
  const prevYear = newYear - 1;

  // 1) Rank the finished year from PRE-reset chips (banned excluded — same
  //    policy as the standings API). This list is the source of truth for
  //    both the snapshot and the payouts.
  const regs = await tx.championshipRegistration.findMany({
    where: { year: prevYear, isActive: true },
    include: { player: { select: {
      id: true, userTag: true, name: true, country: true, bankedChips: true,
      level: true, clanTag: true, createdAt: true, banned: true,
    }}},
  });
  const ranked = rankRegistrations(regs
    .filter((r) => !r.player.banned)
    .map((r): FinalizeRankRow => ({
      playerId: r.player.id,
      userTag: r.player.userTag,
      name: r.player.name,
      country: r.player.country,
      bankedChips: r.player.bankedChips,
      level: r.player.level,
      clanTag: r.player.clanTag || '',
      createdAt: r.player.createdAt.getTime(),
      gamesPlayed: r.gamesPlayed,
    })));

  // 2) Permanent year-end snapshot BEFORE any zeroing (survives the reset;
  //    auditable even if payouts were already handled manually).
  const snapshotted = await writeFinalStandingsSnapshot(tx, prevYear, 'auto-rollover', ranked);

  // 3) The New Year reset — zero every wallet.
  await tx.player.updateMany({ data: { bankedChips: 0 } });

  // 4) Crown + pay + induct + archive, using the PRE-reset rankings.
  //    Prizes are paid into the fresh wallets, so winners start the year
  //    holding exactly their prize chips.
  if (ranked.length === 0) {
    // Nobody registered for the finished year — reset still happens, there is
    // simply no championship to crown.
    return {
      newYear, prevYear, status: 'no_registrations' as const,
      participants: 0, winnersPaid: 0, inducted: 0, snapshotRows: 0,
      winner: null as null | { tag: string; name: string },
    };
  }
  const outcome = await finalizeChampionshipInTx(tx, prevYear, { preRanked: ranked });

  if (outcome.status === 'already_processed') {
    // Admin already ran the manual finalize BEFORE the flip (archive says
    // payoutsProcessed=true) — so the prizes were paid into pre-reset wallets
    // and step 3 just zeroed them. Rescue: re-credit the prize chips from the
    // canonical Hall of Fame entries so winners keep their prizes. Runs inside
    // the same once-per-year CAS transaction, so it can never double-pay.
    const rescued = await rescuePrizesAfterReset(tx, prevYear);
    return {
      newYear, prevYear, status: 'already_processed_prizes_rescued' as const,
      participants: outcome.totalParticipants, winnersPaid: rescued,
      inducted: 0, snapshotRows: snapshotted,
      winner: null as null | { tag: string; name: string },
    };
  }

  return {
    newYear, prevYear, status: outcome.status,
    participants: outcome.totalParticipants,
    winnersPaid: outcome.winnersPaid,
    inducted: outcome.inducted,
    snapshotRows: snapshotted,
    winner: outcome.winner ? { tag: outcome.winner.tag, name: outcome.winner.name } : null,
  };
}

/**
 * Re-credit championship prizes for `year` AFTER a wallet reset, using the
 * canonical Hall of Fame entries (playerId + rank) written by finalization.
 * Only safe inside the once-per-year rollover transaction (no independent
 * idempotency — the CAS marker above is the gate).
 */
async function rescuePrizesAfterReset(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], year: number): Promise<number> {
  const hofRows = await tx.hallOfFameEntry.findMany({
    where: { inductionType: 'championship', championshipYear: year, championshipRank: { not: null } },
    select: { playerId: true, championshipRank: true },
  });
  const byReward = new Map<number, string[]>();
  for (const h of hofRows) {
    const prize = prizeForRank(h.championshipRank!);
    if (!prize) continue;
    const ids = byReward.get(prize.chipsReward) ?? [];
    ids.push(h.playerId);
    byReward.set(prize.chipsReward, ids);
  }
  let rescued = 0;
  for (const [reward, ids] of byReward) {
    const res = await tx.player.updateMany({
      where: { id: { in: ids } },
      data: { bankedChips: { increment: reward }, totalEarned: { increment: reward } },
    });
    rescued += res.count;
  }
  return rescued;
}

export async function walletResetStatus(): Promise<{ lastResetYear: number; currentIstYear: number; resetDue: boolean }> {
  const row = await db.gameConfig.findUnique({ where: { key: ROLLOVER_KEY } });
  const last = row ? Number(row.value) : 0;
  const cur = currentIstYear();
  return { lastResetYear: last, currentIstYear: cur, resetDue: last < cur };
}

/**
 * Admin-forced immediate reset (same semantics as the Jan 1 rollover).
 * WARNING: this zeroes wallets WITHOUT crowning/paying the championship —
 * the Jan 1 automatic close (or the manual finalize tool BEFORE running
 * this) is the only way to pay out a finished year safely.
 */
export async function forceWalletReset(): Promise<number> {
  const res = await db.player.updateMany({ data: { bankedChips: 0 } });
  return res.count;
}
