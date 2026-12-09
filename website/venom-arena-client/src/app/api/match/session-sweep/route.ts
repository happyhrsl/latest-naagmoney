import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyInternalSecret } from '@/lib/api-helpers';
import { recoverInterruptedMatches } from '@/lib/match-session';

/**
 * POST /api/match/session-sweep
 *
 * Automated stale MatchSession reaper. Finds ACTIVE sessions whose lastHeartbeat
 * is older than STALE_THRESHOLD_MS (25s) and refunds them via the same
 * recoverInterruptedMatches() path the internal /api/match/recovery endpoint uses.
 *
 * This endpoint is called by scripts/reaper-cron.sh every 60s (alongside the
 * existing PendingMatchResult reaper). It closes the gap where a player
 * disconnects without settling their match (closed tab, network drop, crash)
 * and never returns — without this sweeper, their Arena Entry chips would be stuck
 * in the ACTIVE session forever.
 *
 * SECURITY: internal-only (requires INTERNAL_SECRET). Regular players cannot
 * call this. The refund is server-authoritative and idempotent — duplicate
 * sweeps on the same session return { refunded: false, error: 'match_already_refunded' }.
 *
 * Returns: { ok, scanned, recovered, totalRefundedChips, results[] }
 */
export async function POST(req: Request) {
  if (!verifyInternalSecret(req as any)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const STALE_THRESHOLD_MS = 25_000;
  const BATCH_LIMIT = 100;

  try {
    // Find stale ACTIVE sessions
    const cutoff = new Date(Date.now() - STALE_THRESHOLD_MS);
    const staleSessions = await db.matchSession.findMany({
      where: {
        matchState: 'ACTIVE',
        lastHeartbeat: { lt: cutoff },
      },
      select: { id: true, userTag: true, arenaId: true, serverId: true, buyIn: true },
      orderBy: { lastHeartbeat: 'asc' },
      take: BATCH_LIMIT,
    });

    if (staleSessions.length === 0) {
      return NextResponse.json({
        ok: true,
        scanned: 0,
        recovered: 0,
        totalRefundedChips: 0,
        results: [],
      });
    }

    // Recover them via the existing idempotent recovery path
    const summary = await recoverInterruptedMatches({
      staleThresholdMs: STALE_THRESHOLD_MS,
      reason: 'SERVER_CRASH',
    });

    return NextResponse.json({
      ok: true,
      scanned: staleSessions.length,
      recovered: summary.recoveredCount,
      totalRefundedChips: summary.totalRefundedChips,
      totalTicketsRestored: summary.totalTicketsRestored,
      results: summary.results,
    });
  } catch (err: any) {
    console.error('[session-sweep] error:', err);
    return NextResponse.json(
      { ok: false, error: err.message || 'Sweep failed' },
      { status: 500 },
    );
  }
}
