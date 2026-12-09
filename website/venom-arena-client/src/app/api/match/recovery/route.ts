import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalSecret } from '@/lib/api-helpers';
import { getSession } from '@/lib/auth';
import {
  recoverInterruptedMatches,
  refundMatchSession,
  type RefundReason,
} from '@/lib/match-session';

/**
 * POST /api/match/recovery
 * Internal endpoint for recovering interrupted/unsettled matches following:
 * - Server process crash
 * - Host hardware/VM failure
 * - Arena unexpected termination
 * - Automated dead-host sweeper
 *
 * Authenticates via shared INTERNAL_SECRET or valid admin session.
 * Regular players CANNOT invoke this route directly.
 */
export async function POST(req: NextRequest) {
  const isInternal = verifyInternalSecret(req);
  let isAdmin = false;
  if (!isInternal) {
    // SECOND-AUDIT #9: the old fallback read a cookie named 'token' (the real
    // session cookie is 'va_session'), so the admin path could NEVER
    // authenticate — and it skipped the banned/tokenVersion/scope checks.
    // Use the standard getSession(): same checks as every other admin route.
    const session = await getSession();
    isAdmin = session?.role === 'admin';
  }

  if (!isInternal && !isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const matchId = body.matchId ? String(body.matchId) : undefined;
  const serverId = body.serverId ? String(body.serverId) : undefined;
  const arenaId = body.arenaId ? String(body.arenaId) : undefined;
  const reason = (body.reason || 'SERVER_CRASH') as RefundReason;
  const staleThresholdMs = Number(body.staleThresholdMs) || 25000;

  // Single session recovery
  if (matchId) {
    const result = await refundMatchSession(matchId, reason);
    return NextResponse.json({
      ok: true,
      single: true,
      result,
    });
  }

  // Fleet / Arena sweep recovery
  const summary = await recoverInterruptedMatches({
    serverId,
    arenaId,
    staleThresholdMs,
    reason,
  });

  return NextResponse.json({
    ok: true,
    single: false,
    summary,
  });
}
