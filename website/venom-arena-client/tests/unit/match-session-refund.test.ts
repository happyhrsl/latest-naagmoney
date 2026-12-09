import { describe, test, expect, beforeAll } from 'bun:test';
import { db } from '@/lib/db';
import {
  createMatchSession,
  settleMatchSession,
  refundMatchSession,
  recoverInterruptedMatches,
} from '@/lib/match-session';

describe('Authoritative MatchSession & Crash-Failure Refund Verification', () => {
  let testPlayerId: string;
  const testUserTag = `TEST-RF-${Date.now()}`;
  const initialChips = 5000;

  beforeAll(async () => {
    // Create dedicated test player
    const player = await db.player.create({
      data: {
        userTag: testUserTag,
        name: 'Refund Test Viper',
        email: `${testUserTag.toLowerCase()}@test.naagmoney.com`,
        bankedChips: initialChips,
        totalEarned: initialChips,
        country: 'IN',
        region: 'IN',
      },
    });
    testPlayerId = player.id;
  });

  test('1. Normal death = normal settlement, NO refund', async () => {
    const buyIn = 500;
    // Step 1: Join match, debit chips
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn }, totalLost: { increment: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-2',
        serverId: 'gs-test-01',
        buyIn,
      });
    });

    expect(session.matchState).toBe('ACTIVE');
    expect(session.buyIn).toBe(buyIn);

    // Step 2: Normal death settlement
    const settled = await db.$transaction(async (tx) => {
      return await settleMatchSession(tx, {
        matchId: session.id,
        outcome: 'death',
        durationSec: 42,
      });
    });
    expect(settled).toBe(true);

    const afterDeathSession = await db.matchSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(afterDeathSession.matchState).toBe('SETTLED');
    expect(afterDeathSession.settlementType).toBe('NORMAL_DEATH');
    expect(afterDeathSession.refundStatus).toBe('NONE');

    // Step 3: Attempt refund on settled match — must be REJECTED
    const refundAttempt = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(refundAttempt.refunded).toBe(false);
    expect(refundAttempt.amount).toBe(0);
    expect(refundAttempt.error).toBe('match_already_settled_normally');

    // Check player balance was not refunded
    const player = await db.player.findUniqueOrThrow({ where: { id: testPlayerId } });
    expect(player.bankedChips).toBe(initialChips - buyIn);
  });

  test('2. Normal extraction = normal settlement, payout credited, NO refund', async () => {
    const buyIn = 300;
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn }, totalLost: { increment: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-2',
        serverId: 'gs-test-01',
        buyIn,
      });
    });

    const carriedChips = 850;
    // Settle extraction
    await db.$transaction(async (tx) => {
      await settleMatchSession(tx, {
        matchId: session.id,
        outcome: 'extract',
        carriedChips,
        kills: 2,
        durationSec: 120,
      });
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { increment: carriedChips } },
      });
    });

    const extractedSession = await db.matchSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(extractedSession.matchState).toBe('SETTLED');
    expect(extractedSession.settlementType).toBe('NORMAL_EXTRACTION');

    // Attempt refund — must be REJECTED
    const refundAttempt = await refundMatchSession(session.id, 'HOST_FAILURE');
    expect(refundAttempt.refunded).toBe(false);
    expect(refundAttempt.amount).toBe(0);
  });

  test('3. Server crash = automatic buy-in refund with ledger entry', async () => {
    const buyIn = 1000;
    const preJoinPlayer = await db.player.findUniqueOrThrow({ where: { id: testPlayerId } });
    const preJoinBalance = preJoinPlayer.bankedChips;

    // Join and deduct buy-in
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn }, totalLost: { increment: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-3',
        serverId: 'gs-crashed-node-1',
        buyIn,
      });
    });

    expect(session.matchState).toBe('ACTIVE');

    // Server process crashes while match is ACTIVE -> trigger crash recovery
    const recoveryResult = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(recoveryResult.refunded).toBe(true);
    expect(recoveryResult.amount).toBe(buyIn);
    expect(recoveryResult.reason).toBe('SERVER_CRASH');

    // Verify session state in DB
    const postSession = await db.matchSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(postSession.matchState).toBe('REFUNDED');
    expect(postSession.refundStatus).toBe('REFUNDED');
    expect(postSession.refundAmount).toBe(buyIn);
    expect(postSession.refundReason).toBe('SERVER_CRASH');
    expect(postSession.refundedAt).not.toBeNull();

    // Verify wallet balance restored exactly
    const postPlayer = await db.player.findUniqueOrThrow({ where: { id: testPlayerId } });
    expect(postPlayer.bankedChips).toBe(preJoinBalance);

    // Verify TransactionLedger record
    const ledger = await db.transactionLedger.findFirst({
      where: { referenceId: session.id, type: 'REFUND' },
    });
    expect(ledger).not.toBeNull();
    expect(ledger?.amount).toBe(buyIn);
    expect(ledger?.reason).toBe('server_crash_refund');
  });

  test('4. Repeated recovery = NO DOUBLE REFUND (Idempotent)', async () => {
    const buyIn = 800;
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn }, totalLost: { increment: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-4',
        serverId: 'gs-crashed-node-2',
        buyIn,
      });
    });

    // First refund succeeds
    const firstRefund = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(firstRefund.refunded).toBe(true);
    expect(firstRefund.amount).toBe(800);

    const balanceAfterFirst = (await db.player.findUniqueOrThrow({ where: { id: testPlayerId } })).bankedChips;

    // Second refund attempt on same match
    const secondRefund = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(secondRefund.refunded).toBe(false);
    expect(secondRefund.amount).toBe(0);
    expect(secondRefund.error).toBe('match_already_refunded');

    // Third refund attempt
    const thirdRefund = await refundMatchSession(session.id, 'HOST_FAILURE');
    expect(thirdRefund.refunded).toBe(false);
    expect(thirdRefund.amount).toBe(0);

    // Verify balance is completely unchanged
    const balanceAfterRetries = (await db.player.findUniqueOrThrow({ where: { id: testPlayerId } })).bankedChips;
    expect(balanceAfterRetries).toBe(balanceAfterFirst);
  });

  test('5. Multi-match fleet host crash sweep recovers all affected sessions once', async () => {
    const crashedHost = 'gs-host-dead-99';
    const buyIn = 250;

    // Create 3 concurrent matches on crashedHost
    const s1 = await db.$transaction(tx => createMatchSession(tx, {
      playerId: testPlayerId, userTag: testUserTag, arenaId: 'tier-1', serverId: crashedHost, buyIn,
    }));
    const s2 = await db.$transaction(tx => createMatchSession(tx, {
      playerId: testPlayerId, userTag: testUserTag, arenaId: 'tier-2', serverId: crashedHost, buyIn,
    }));
    const s3 = await db.$transaction(tx => createMatchSession(tx, {
      playerId: testPlayerId, userTag: testUserTag, arenaId: 'tier-3', serverId: crashedHost, buyIn,
    }));

    // Host crashes: execute fleet sweep recovery for crashedHost
    const sweep1 = await recoverInterruptedMatches({
      serverId: crashedHost,
      reason: 'HOST_FAILURE',
    });

    expect(sweep1.scanned).toBe(3);
    expect(sweep1.recoveredCount).toBe(3);
    expect(sweep1.totalRefundedChips).toBe(buyIn * 3);

    // Run sweep a second time — must find 0 active candidates and refund 0 chips
    const sweep2 = await recoverInterruptedMatches({
      serverId: crashedHost,
      reason: 'HOST_FAILURE',
    });

    expect(sweep2.scanned).toBe(0);
    expect(sweep2.recoveredCount).toBe(0);
    expect(sweep2.totalRefundedChips).toBe(0);
  });

  test('6. Arena failure recovers all active matches in that arena', async () => {
    const failedArena = 'tier-jade-crash-test';
    const buyIn = 400;

    const session = await db.$transaction(tx => createMatchSession(tx, {
      playerId: testPlayerId, userTag: testUserTag, arenaId: failedArena, serverId: 'gs-live-1', buyIn,
    }));

    const arenaSweep = await recoverInterruptedMatches({
      arenaId: failedArena,
      reason: 'ARENA_FAILURE',
    });

    expect(arenaSweep.recoveredCount).toBe(1);
    expect(arenaSweep.totalRefundedChips).toBe(buyIn);

    const postArenaSession = await db.matchSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(postArenaSession.refundReason).toBe('ARENA_FAILURE');
    expect(postArenaSession.matchState).toBe('REFUNDED');
  });

  test('7. Client cannot fake server failure — unauthenticated recovery returns 403 Forbidden', async () => {
    const { POST } = await import('@/app/api/match/recovery/route');
    const fakeClientReq = new Request('http://localhost:3000/api/match/recovery', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Deliberately no x-internal-secret and no admin cookie
      },
      body: JSON.stringify({
        matchId: 'fake-match-attempt',
        reason: 'SERVER_CRASH',
      }),
    });

    const res = await POST(fakeClientReq as any);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe('Forbidden');
  });

  test('8. Virtual Ticket entry crash restores ticket without chip minting', async () => {
    // Give test player 1 ticket
    await db.player.update({
      where: { id: testPlayerId },
      data: { tickets: 1 },
    });

    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { tickets: { decrement: 1 } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-jade-corridor',
        serverId: 'gs-node-ticket-test',
        buyIn: 0,
        ticketUsed: true,
      });
    });

    expect(session.ticketUsed).toBe(true);

    // Host crashes: refund ticket
    const refundRes = await refundMatchSession(session.id, 'HOST_FAILURE');
    expect(refundRes.refunded).toBe(true);
    expect(refundRes.ticketRestored).toBe(true);
    expect(refundRes.amount).toBe(0); // 0 chips minted!

    const postPlayer = await db.player.findUniqueOrThrow({ where: { id: testPlayerId } });
    expect(postPlayer.tickets).toBe(1); // ticket restored

    const ticketLedger = await db.ticketLedger.findFirst({
      where: { refId: session.id, reason: 'host_failure_refund' },
    });
    expect(ticketLedger).not.toBeNull();
    expect(ticketLedger?.delta).toBe(1);
  });

  test('9. Ledger integrity: every chip delta has matching TransactionLedger entry', async () => {
    const buyIn = 600;
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-5',
        serverId: 'gs-ledger-audit',
        buyIn,
      });
    });

    // Buy-in ledger entry
    const buyInLedger = await db.transactionLedger.findFirst({
      where: { referenceId: session.id, type: 'BUY_IN' },
    });
    expect(buyInLedger).not.toBeNull();
    expect(buyInLedger?.amount).toBe(-buyIn);

    // Refund
    await refundMatchSession(session.id, 'ADMIN_ABORT');

    // Refund ledger entry
    const refundLedger = await db.transactionLedger.findFirst({
      where: { referenceId: session.id, type: 'REFUND' },
    });
    expect(refundLedger).not.toBeNull();
    expect(refundLedger?.amount).toBe(buyIn);
    expect(refundLedger?.reason).toBe('admin_abort_refund');
  });

  test('10. Reconnect does not create duplicate refunds or rewards', async () => {
    const buyIn = 500;
    const session = await db.$transaction(async (tx) => {
      await tx.player.update({
        where: { id: testPlayerId },
        data: { bankedChips: { decrement: buyIn } },
      });
      return await createMatchSession(tx, {
        playerId: testPlayerId,
        userTag: testUserTag,
        arenaId: 'tier-6',
        serverId: 'gs-reconnect-host',
        buyIn,
      });
    });

    // Player reconnects while match is active — session remains active
    const active = await db.matchSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(active.matchState).toBe('ACTIVE');

    // Host crashes: exactly one refund occurs
    const refund = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(refund.refunded).toBe(true);

    // Player client reconnects to new host: attempting to re-refund old session yields 0
    const secondAttempt = await refundMatchSession(session.id, 'SERVER_CRASH');
    expect(secondAttempt.refunded).toBe(false);
    expect(secondAttempt.amount).toBe(0);
  });
});
