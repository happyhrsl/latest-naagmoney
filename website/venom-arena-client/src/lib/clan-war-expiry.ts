// ============================================================================
// SECOND-AUDIT #6 — Clan war expiry (escrow reaper)
// ============================================================================
// Wars are escrowed: declare deducts `wager` from BOTH treasuries up front.
// A war ends only when a clan reaches 50 kills (match-result-processor).
// If nobody fights, the war stayed 'active' FOREVER — both wagers locked,
// and the declare route's active-war checks blocked both clans from any new
// war. This reaper expires stale wars and refunds both wagers.
//
// Called lazily (no cron needed):
//   - api/clans/war/declare (inside its transaction, before the active-war
//     checks) so a blocked clan can always declare again after the TTL.
//   - api/clans/war GET so the war view self-heals and shows the refund.
//
// Race safety vs the match-processor finalize: both paths end a war through
// a guarded `updateMany WHERE status='active'` flip — exactly ONE of them
// wins the flip, and ONLY the winner moves the money.
// ============================================================================

import { Prisma } from '@prisma/client';

/** Wars older than this are expired with both wagers refunded (72 hours). */
export const WAR_TTL_MS = 72 * 60 * 60 * 1000;

/**
 * Expire stale active wars. Returns the number of wars refunded.
 * Safe to call with either `db` or a `tx` client; safe to call concurrently
 * (the status flip is guarded, refunds happen only on the winning flip).
 */
export async function expireStaleWars(
  tx: Prisma.TransactionClient,
): Promise<number> {
  const cutoff = new Date(Date.now() - WAR_TTL_MS);
  const stale = await tx.clanWar.findMany({
    where: { status: 'active', startedAt: { lt: cutoff } },
    take: 10, // bounded per call — the next declare/view sweeps the rest
    select: { id: true, declarerTag: true, targetTag: true, wager: true },
  });

  let refunded = 0;
  for (const war of stale) {
    // Guarded end: only the caller that flips status 'active'→'ended' pays.
    const ended = await tx.clanWar.updateMany({
      where: { id: war.id, status: 'active' },
      data: { status: 'ended', endedAt: new Date(), winnerTag: null },
    });
    if (ended.count !== 1) continue;

    // Refund each side its OWN wager (the pot was never merged anywhere).
    await tx.clan.update({
      where: { tag: war.declarerTag },
      data: { bankedChips: { increment: war.wager } },
    });
    await tx.clan.update({
      where: { tag: war.targetTag },
      data: { bankedChips: { increment: war.wager } },
    });
    const detail = `War expired after ${WAR_TTL_MS / (60 * 60 * 1000)}h with no winner — both wagers refunded`;
    await tx.clanActivity.create({
      data: { clanTag: war.declarerTag, type: 'war_end', actorTag: 'system', actorName: 'System', detail },
    });
    await tx.clanActivity.create({
      data: { clanTag: war.targetTag, type: 'war_end', actorTag: 'system', actorName: 'System', detail },
    });
    refunded++;
  }
  return refunded;
}
