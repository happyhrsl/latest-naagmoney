import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { refundWarsOnDisband } from '@/lib/clan-weekly';
import { logAdminAction } from '@/lib/audit';

// POST /api/clans/disband  (Leader only)
//
// SEC-05: previously the clan treasury (`bankedChips`) was simply destroyed
// when the clan was deleted — members who had deposited chips (tracked via
// `Player.clanDeposited`) lost everything. We now prorate the treasury back
// to members proportional to their `clanDeposited` BEFORE the cascade delete.
//
// Proration formula (per member, only when totalDeposited > 0 AND treasury > 0):
//     share = floor(treasury * member.clanDeposited / totalDeposited)
//
// If no member has ever deposited (totalDeposited === 0) — e.g. the treasury
// was populated purely by war winnings, challenge rewards, or shop-refund
// quirks — there is no fair way to attribute the chips back, so the treasury
// is forfeit. This case is documented and logged.
//
// All chip movements happen inside `db.$transaction` with a re-read of the
// clan treasury after `refundWarsOnDisband` runs (the war-refund step credits
// the Leader's personal bank, not the clan treasury, so the treasury value
// is stable — but the re-read is defensive against future changes).
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let warsCancelled = 0;
  let refundSummary: {
    treasuryBefore: number;
    totalDeposited: number;
    totalRefunded: number;
    membersRefunded: number;
    forfeited: number;
  } = { treasuryBefore: 0, totalDeposited: 0, totalRefunded: 0, membersRefunded: 0, forfeited: 0 };
  let disbandedClanTag: string | null = null;

  try {
    const txResult = await db.$transaction(async (tx) => {
      const me = await tx.player.findUnique({ where: { id: session.playerId } });
      if (!me || !me.clanTag) throw new Error('NOT_IN_CLAN');
      if (me.clanRank !== 'Leader') throw new Error('NOT_LEADER');

      const clanTag = me.clanTag;

      // Verify clan exists
      const clan = await tx.clan.findUnique({ where: { tag: clanTag } });
      if (!clan) throw new Error('CLAN_NOT_FOUND');

      // T50 (BUG 3): refund escrowed war wagers BEFORE the cascade delete.
      // Declaring war deducts the wager from BOTH treasuries; without this,
      // disbanding mid-war permanently destroyed the surviving clan's escrow
      // (chip leak). The disbanding clan's own wager goes back to the Leader's
      // personal bank; the opponent's wager goes back to their treasury.
      warsCancelled = await refundWarsOnDisband(tx, clanTag, me.id);

      // SEC-05: prorate treasury refund to members BEFORE the cascade delete.
      // Re-read the clan inside the tx so we observe the post-war-refund
      // state (defensive — refundWarsOnDisband does not touch this clan's
      // treasury, but the re-read is race-proof against any concurrent
      // deposit/payout/shop transactions).
      const clanNow = await tx.clan.findUnique({ where: { tag: clanTag } });
      if (!clanNow) throw new Error('CLAN_NOT_FOUND');
      const treasuryBefore = clanNow.bankedChips;

      // Capture every member's id + clanDeposited snapshot in-transaction.
      const members = await tx.player.findMany({
        where: { clanTag },
        select: { id: true, clanDeposited: true },
      });

      const totalDeposited = members.reduce((sum, m) => sum + m.clanDeposited, 0);

      let totalRefunded = 0;
      let membersRefunded = 0;

      if (totalDeposited > 0 && treasuryBefore > 0) {
        // Proportional refund: each member gets floor(treasury * theirDeposited / totalDeposited).
        // The aggregate floor remainder (sub-chip rounding loss) stays in the
        // treasury, which is about to be deleted — i.e. ≤ N chips are
        // forfeited where N = number of members. This is intentional and
        // unavoidable without fractional chips.
        for (const m of members) {
          const share = Math.floor((treasuryBefore * m.clanDeposited) / totalDeposited);
          // Zero clanDeposited, clanTag, AND clanRank on the same update —
          // matches the pattern in clans/leave/route.ts and clans/kick/route.ts.
          // Leader is included here (they are a member too).
          await tx.player.update({
            where: { id: m.id },
            data: {
              ...(share > 0 ? { bankedChips: { increment: share } } : {}),
              clanTag: null,
              clanRank: null,
              clanDeposited: 0,
            },
          });
          if (share > 0) {
            totalRefunded += share;
            membersRefunded++;
          }
        }
      } else {
        // No one deposited (treasury is from war winnings / challenge rewards
        // / other non-deposit sources) OR treasury is already at 0 — there is
        // no fair way to attribute the chips back. Treasury is forfeit
        // (documented). Still zero everyone's membership fields.
        await tx.player.updateMany({
          where: { clanTag },
          data: { clanTag: null, clanRank: null, clanDeposited: 0 },
        });
      }

      const forfeited = Math.max(0, treasuryBefore - totalRefunded);

      // Delete all ClanActivity for the clan
      await tx.clanActivity.deleteMany({ where: { clanTag } });

      // Delete all ClanChallenge for the clan
      await tx.clanChallenge.deleteMany({ where: { clanTag } });

      // Delete all ClanMessages for the clan
      await tx.clanMessage.deleteMany({ where: { clanTag } });

      // Delete the clan itself (cascade-deletes ClanPurchase, ClanWar,
      // ClanInvite, ClanJoinRequest — schema has onDelete: Cascade).
      await tx.clan.delete({ where: { tag: clanTag } });

      return {
        treasuryBefore,
        totalDeposited,
        totalRefunded,
        membersRefunded,
        forfeited,
        clanTag,
      };
    });

    refundSummary = {
      treasuryBefore: txResult.treasuryBefore,
      totalDeposited: txResult.totalDeposited,
      totalRefunded: txResult.totalRefunded,
      membersRefunded: txResult.membersRefunded,
      forfeited: txResult.forfeited,
    };
    disbandedClanTag = txResult.clanTag;

    // SEC-05: audit-log the disband + refund totals. Fire-and-forget per the
    // logAdminAction contract — a logging failure must never roll back an
    // already-committed disband.
    await logAdminAction(
      { playerId: session.playerId, userTag: session.userTag },
      'clan_disband',
      'Clan',
      disbandedClanTag ?? undefined,
      {
        clanTag: disbandedClanTag,
        warsCancelled,
        ...refundSummary,
      },
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    const errorMap: Record<string, { error: string; status: number }> = {
      NOT_IN_CLAN: { error: 'Not in a clan.', status: 400 },
      NOT_LEADER: { error: 'Only the Leader can disband the clan.', status: 403 },
      CLAN_NOT_FOUND: { error: 'Clan not found.', status: 404 },
    };
    if (msg in errorMap) {
      const { error, status } = errorMap[msg];
      return NextResponse.json({ error }, { status });
    }
    console.error('[clans/disband] error', e);
    return NextResponse.json({ error: 'Failed to disband clan.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, warsCancelled, refund: refundSummary });
}
