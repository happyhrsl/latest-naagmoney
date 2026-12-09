import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/api-helpers';
import { logAdminAction } from '@/lib/audit';
import { championshipYear } from '@/lib/game-config';
import {
  finalizeChampionshipInTx,
  rankRegistrations,
  writeFinalStandingsSnapshot,
  type FinalizeRankRow,
} from '@/lib/championship-finalize';

// POST /api/admin/championship/finalize   body: { year?: number, force?: boolean }
//
// Year-end championship finalization — the MANUAL fallback payout tool.
// This is now a BACKUP: on Jan 1 (IST) the automatic year-close in
// lib/year-rollover.ts runs the same logic by itself (snapshot -> crown ->
// reset -> pay -> archive in one protected step). An admin only needs this
// route if the automation must be run by hand for an older year.
//
// What it does for the given year:
//   1. Loads that year's ACTIVE registrations (banned players excluded — same
//      policy as the standings API and lobby leaderboard).
//   2. Ranks by bankedChips desc -> level desc -> join date asc (identical to
//      the live standings API) and writes the permanent final-standings
//      snapshot to GameConfig BEFORE touching wallets.
//   3. Pays the top-100 chip prizes atomically (5M / 2.5M / 1M / 250K).
//   4. Inducts the top 100 into the Hall of Fame (inductionType='championship',
//      badges crown/silver/bronze/contender — same resolution as
//      POST /api/hof/induct, so manual and automated inductions match).
//   5. Writes/updates the ChampionshipArchive row (winner, top clan,
//      participants, payoutsProcessed=true, finalizedAt).
//
// SAFETY:
//   - Admin-only (requireAdmin) + audit-logged ('championship_finalize').
//   - Idempotent money path: if the archive row already says
//     payoutsProcessed=true the route refuses (409) — prizes can never be
//     paid twice for the same year.
//   - Default year = last completed IST calendar year; finalizing the CURRENT
//     calendar year requires { force: true } (e.g. testing).
//   - TIMING NOTE: run this BEFORE the Jan 1 IST wallet flip — the automatic
//     flip computes its winners from PRE-reset chips, so a manual finalize
//     any time before midnight is safe; its prizes are re-credited
//     automatically after the reset (see year-rollover.ts rescue path).

export async function POST(req: NextRequest) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => ({})) as { year?: number; force?: boolean };
  const currentCalYear = championshipYear(); // IST — same calendar as the wallet flip
  const year = Number(body.year) || currentCalYear - 1;

  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    return NextResponse.json({ error: 'Invalid year.' }, { status: 400 });
  }
  if (year >= currentCalYear && !body.force) {
    return NextResponse.json(
      { error: `Year ${year} has not finished yet (current calendar year: ${currentCalYear}). Pass { force: true } to override for testing.` },
      { status: 400 },
    );
  }

  // Idempotency gate — refuse early (nice 409) if this year was already
  // finalized & paid. The transaction below re-checks the same gate.
  const existingArchive = await db.championshipArchive.findUnique({ where: { year } });
  if (existingArchive?.payoutsProcessed) {
    return NextResponse.json(
      { error: `Championship ${year} was already finalized and payouts processed (finalized at ${existingArchive.finalizedAt?.toISOString() ?? 'n/a'}). Payouts cannot run twice.`, alreadyFinalized: true },
      { status: 409 },
    );
  }

  // ── Single transaction: snapshot + payouts + inductions + archive ────────
  // Kept deliberately SHORT (batched statements, not per-winner queries).
  try {
    const result = await db.$transaction(async (tx) => {
      // Snapshot + rank from CURRENT (pre-reset) chips — the authoritative
      // year-end standings. Written first so the record exists even if a
      // later step fails (the whole tx would roll back; the retry rewrites it).
      const regs = await tx.championshipRegistration.findMany({
        where: { year, isActive: true },
        include: { player: { select: {
          id: true, userTag: true, name: true, country: true, bankedChips: true,
          level: true, clanTag: true, createdAt: true, banned: true,
        }}},
      });
      const ranked: FinalizeRankRow[] = rankRegistrations(regs
        .filter((r) => !r.player.banned)
        .map((r) => ({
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
      const snapshotRows = await writeFinalStandingsSnapshot(tx, year, 'manual-finalize', ranked);

      const outcome = await finalizeChampionshipInTx(tx, year, { preRanked: ranked.length > 0 ? ranked : undefined });
      return { outcome, snapshotRows };
    }, { maxWait: 10_000, timeout: 60_000 });

    if (result.outcome.status === 'already_processed') {
      return NextResponse.json(
        { error: `Championship ${year} was already finalized and payouts processed. Payouts cannot run twice.`, alreadyFinalized: true },
        { status: 409 },
      );
    }
    if (result.outcome.status === 'no_registrations') {
      return NextResponse.json({ error: `No active (non-banned) registrations for year ${year} — nothing to finalize.` }, { status: 400 });
    }

    await logAdminAction(session, 'championship_finalize', 'championship', String(year), {
      totalParticipants: result.outcome.totalParticipants,
      winnersPaid: result.outcome.winnersPaid,
      inducted: result.outcome.inducted,
      snapshotRows: result.snapshotRows,
      winner: result.outcome.winner?.tag ?? null,
      topClan: result.outcome.topClan?.tag ?? null,
    });

    return NextResponse.json({
      ok: true,
      year,
      totalParticipants: result.outcome.totalParticipants,
      winnersPaid: result.outcome.winnersPaid,
      inducted: result.outcome.inducted,
      snapshotRows: result.snapshotRows,
      winner: result.outcome.winner
        ? { tag: result.outcome.winner.tag, name: result.outcome.winner.name, chips: result.outcome.winner.chips }
        : null,
      topClan: result.outcome.topClan ? { tag: result.outcome.topClan.tag, members: result.outcome.topClan.count } : null,
    });
  } catch (e) {
    console.error('[admin/championship/finalize] error', e);
    return NextResponse.json(
      { error: 'Finalization failed inside the transaction — nothing was paid. Check server logs and retry.' },
      { status: 500 },
    );
  }
}
