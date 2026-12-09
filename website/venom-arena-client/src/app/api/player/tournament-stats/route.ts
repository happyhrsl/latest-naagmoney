import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { championshipYear } from '@/lib/game-config';

// GET /api/player/tournament-stats
// Returns real data for the Annual Tournament Guardrails section
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const pid = session.playerId;
    // IST championship year — the same calendar the Jan-1 wallet flip and the
    // ChampionshipRegistration year use. The old new Date().getFullYear()
    // followed the SERVER clock (UTC), so on Dec 31 evening IST the guardrail
    // window already counted the NEW year while the championship still ran
    // the OLD one — mismatched caps.
    const currentYear = championshipYear();

    // 1. Matches played this year — count ALL MatchHistory (all rows are online
    // matches; the offline game doesn't POST results, so every row is an online match).
    // Year boundaries in IST (+05:30) to match the championship calendar.
    const currentYearStart = new Date(`${currentYear}-01-01T00:00:00+05:30`).toISOString();
    const nextYearStart = new Date(`${currentYear + 1}-01-01T00:00:00+05:30`).toISOString();
    const gamesPlayed = await db.matchHistory.count({
      where: {
        playerId: pid,
        createdAt: { gte: new Date(currentYearStart), lt: new Date(nextYearStart) },
      },
    });
    const MAX_MATCHES = 10_000;
    const MATCHES_REMAINING = MAX_MATCHES - gamesPlayed;

    // 2. Annual buy cap (25 lakh = 2,500,000)
    // Sum of all Purchase amounts for this player this year
    const purchases = await db.purchase.findMany({
      where: {
        playerId: pid,
        createdAt: { gte: new Date(currentYearStart) },
      },
      select: { amountChips: true },
    });
    const totalBought = purchases.reduce((sum, p) => sum + p.amountChips, 0);
    const ANNUAL_BUY_CAP = 2_500_000;
    const buyCapRemaining = Math.max(0, ANNUAL_BUY_CAP - totalBought);

    return NextResponse.json({
      matchesPlayed: gamesPlayed,
      matchesMax: MAX_MATCHES,
      matchesRemaining: MATCHES_REMAINING,
      totalBought,
      annualBuyCap: ANNUAL_BUY_CAP,
      buyCapRemaining,
      year: currentYear,
    });
  } catch (e) {
    console.error('[tournament-stats] GET error', e);
    // Return zeros as fallback so the UI still works
    return NextResponse.json({
      matchesPlayed: 0,
      matchesMax: 10000,
      matchesRemaining: 10000,
      totalBought: 0,
      annualBuyCap: 2500000,
      buyCapRemaining: 2500000,
      year: new Date().getFullYear(),
    });
  }
}
