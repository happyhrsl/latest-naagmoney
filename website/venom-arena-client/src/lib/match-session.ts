import { db } from '@/lib/db';

export type MatchState = 'ACTIVE' | 'SETTLED' | 'REFUND_PENDING' | 'REFUNDED' | 'ABORTED';
export type SettlementType =
  | 'NORMAL_DEATH'
  | 'NORMAL_EXTRACTION'
  | 'SERVER_CRASH'
  | 'ARENA_FAILURE'
  | 'HOST_FAILURE'
  | 'ADMIN_ABORT'
  | 'MATCH_ABORT';

export type RefundReason =
  | 'SERVER_CRASH'
  | 'ARENA_FAILURE'
  | 'HOST_FAILURE'
  | 'ADMIN_ABORT'
  | 'MATCH_ABORT';

export interface CreateMatchSessionParams {
  playerId: string;
  userTag: string;
  arenaId: string;
  serverId?: string;
  buyIn: number;
  ticketUsed?: boolean;
}

export interface SettleMatchSessionParams {
  matchId: string;
  outcome: 'extract' | 'death';
  carriedChips?: number;
  kills?: number;
  durationSec?: number;
}

export interface RefundResult {
  matchId: string;
  refunded: boolean;
  amount: number;
  ticketRestored: boolean;
  reason: string;
  error?: string;
}

export interface RecoverySummary {
  scanned: number;
  recoveredCount: number;
  totalRefundedChips: number;
  totalTicketsRestored: number;
  results: RefundResult[];
}

/**
 * Creates an authoritative MatchSession and durable TransactionLedger record at match join time.
 */
export async function createMatchSession(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  params: CreateMatchSessionParams
) {
  const { playerId, userTag, arenaId, serverId = 'default', buyIn, ticketUsed = false } = params;

  const session = await tx.matchSession.create({
    data: {
      playerId,
      userTag,
      arenaId,
      serverId,
      buyIn,
      ticketUsed,
      matchState: 'ACTIVE',
      refundStatus: 'NONE',
      // Explicit timestamps — schema-level clock_timestamp() default fixes
      // the transaction_timestamp bug globally; this is defense-in-depth.
      createdAt: new Date(),
      lastHeartbeat: new Date(),
    },
  });

  // Append durable transaction ledger entry
  const player = await tx.player.findUniqueOrThrow({
    where: { id: playerId },
    select: { bankedChips: true },
  });

  if (!ticketUsed && buyIn > 0) {
    await tx.transactionLedger.create({
      data: {
        playerId,
        type: 'BUY_IN',
        amount: -buyIn,
        balanceAfter: player.bankedChips,
        reason: 'match_buy_in',
        referenceId: session.id,
        metadata: JSON.stringify({ arenaId, serverId }),
        createdAt: new Date(),
      },
    });
  }

  return session;
}

/**
 * Settles a normally finished match (NORMAL_DEATH or NORMAL_EXTRACTION).
 * Once SETTLED, the session cannot be refunded by any crash recovery process.
 */
export async function settleMatchSession(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  params: SettleMatchSessionParams
) {
  const { matchId, outcome, carriedChips = 0, kills = 0, durationSec = 0 } = params;

  const settlementType: SettlementType =
    outcome === 'extract' ? 'NORMAL_EXTRACTION' : 'NORMAL_DEATH';

  const updated = await tx.matchSession.updateMany({
    where: {
      id: matchId,
      matchState: 'ACTIVE',
    },
    data: {
      matchState: 'SETTLED',
      settlementType,
      carriedChips,
      kills,
      durationSec,
      settledAt: new Date(),
    },
  });

  return updated.count > 0;
}

/**
 * Idempotently refunds an unsettled MatchSession due to infrastructure or server failure.
 * Guarantees that:
 * 1. Already SETTLED sessions (normal deaths / extracts) are NEVER refunded.
 * 2. Already REFUNDED sessions return refunded: false with 0 additional chips credited.
 * 3. Exact single refund executed atomically with wallet balance update and transaction audit log.
 */
export async function refundMatchSession(
  matchId: string,
  reason: RefundReason
): Promise<RefundResult> {
  return await db.$transaction(async (tx) => {
    // 1. Fetch current session to verify existence and ownership
    const session = await tx.matchSession.findUnique({
      where: { id: matchId },
    });

    if (!session) {
      return {
        matchId,
        refunded: false,
        amount: 0,
        ticketRestored: false,
        reason,
        error: 'session_not_found',
      };
    }

    if (session.matchState === 'SETTLED') {
      return {
        matchId,
        refunded: false,
        amount: 0,
        ticketRestored: false,
        reason,
        error: 'match_already_settled_normally',
      };
    }

    if (session.matchState === 'REFUNDED' || session.refundStatus === 'REFUNDED') {
      return {
        matchId,
        refunded: false,
        amount: 0,
        ticketRestored: false,
        reason,
        error: 'match_already_refunded',
      };
    }

    // 2. Atomic state transition: ACTIVE / REFUND_PENDING -> REFUNDED
    const claimed = await tx.matchSession.updateMany({
      where: {
        id: matchId,
        matchState: { in: ['ACTIVE', 'REFUND_PENDING'] },
        refundStatus: { not: 'REFUNDED' },
      },
      data: {
        matchState: 'REFUNDED',
        settlementType: reason as SettlementType,
        refundStatus: 'REFUNDED',
        refundAmount: session.buyIn,
        refundReason: reason,
        refundedAt: new Date(),
      },
    });

    if (claimed.count === 0) {
      return {
        matchId,
        refunded: false,
        amount: 0,
        ticketRestored: false,
        reason,
        error: 'concurrent_refund_conflict',
      };
    }

    // 3. Credit wallet / tickets
    let ticketRestored = false;
    let refundedChips = 0;

    if (session.ticketUsed) {
      await tx.player.update({
        where: { id: session.playerId },
        data: { tickets: { increment: 1 } },
      });
      await tx.ticketLedger.create({
        data: {
          playerId: session.playerId,
          delta: 1,
          reason: `${reason.toLowerCase()}_refund`,
          refId: session.id,
          createdAt: new Date(),
        },
      });
      ticketRestored = true;
    } else if (session.buyIn > 0) {
      refundedChips = session.buyIn;
      const updatedPlayer = await tx.player.update({
        where: { id: session.playerId },
        data: {
          bankedChips: { increment: session.buyIn },
          totalLost: { decrement: session.buyIn },
        },
        select: { bankedChips: true },
      });

      await tx.transactionLedger.create({
        data: {
          playerId: session.playerId,
          type: 'REFUND',
          amount: session.buyIn,
          balanceAfter: updatedPlayer.bankedChips,
          reason: `${reason.toLowerCase()}_refund`,
          referenceId: session.id,
          metadata: JSON.stringify({
            arenaId: session.arenaId,
            serverId: session.serverId,
            originalBuyIn: session.buyIn,
          }),
          createdAt: new Date(),
        },
      });
    }

    return {
      matchId,
      refunded: true,
      amount: refundedChips,
      ticketRestored,
      reason,
    };
  }, {
    timeout: 30_000,      // 30s (production fix for cross-region VPS → Supabase Tokyo latency)
    maxWait: 35_000,
  });
}

/**
 * Recovers all unsettled active matches for a dead server, terminated arena, or stale heartbeat.
 */
export async function recoverInterruptedMatches(options: {
  serverId?: string;
  arenaId?: string;
  staleThresholdMs?: number;
  reason?: RefundReason;
}): Promise<RecoverySummary> {
  const {
    serverId,
    arenaId,
    staleThresholdMs = 25000,
    reason = 'SERVER_CRASH',
  } = options;

  const staleDate = new Date(Date.now() - staleThresholdMs);

  // Find candidate active sessions
  const candidates = await db.matchSession.findMany({
    where: {
      matchState: 'ACTIVE',
      ...(serverId ? { serverId } : {}),
      ...(arenaId ? { arenaId } : {}),
      ...(!serverId && !arenaId ? { lastHeartbeat: { lt: staleDate } } : {}),
    },
    take: 500,
  });

  const results: RefundResult[] = [];
  let totalRefundedChips = 0;
  let totalTicketsRestored = 0;
  let recoveredCount = 0;

  for (const candidate of candidates) {
    try {
      const res = await refundMatchSession(candidate.id, reason);
      results.push(res);
      if (res.refunded) {
        recoveredCount++;
        totalRefundedChips += res.amount;
        if (res.ticketRestored) totalTicketsRestored++;
      }
    } catch (err: any) {
      results.push({
        matchId: candidate.id,
        refunded: false,
        amount: 0,
        ticketRestored: false,
        reason,
        error: err.message || 'refund_failed',
      });
    }
  }

  return {
    scanned: candidates.length,
    recoveredCount,
    totalRefundedChips,
    totalTicketsRestored,
    results,
  };
}

/**
 * Updates the last heartbeat for an active session to prevent premature recovery.
 */
export async function heartbeatMatchSession(matchId: string) {
  try {
    await db.matchSession.updateMany({
      where: { id: matchId, matchState: 'ACTIVE' },
      data: { lastHeartbeat: new Date() },
    });
  } catch {}
}
