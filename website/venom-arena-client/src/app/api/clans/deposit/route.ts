import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { utcMonday } from '@/lib/date-utils';
import { playerActionLimit } from '@/lib/api-helpers';
import { ensureWeeklyChallenges } from '@/lib/clan-weekly';

// POST /api/clans/deposit  body: { tag, amount }
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Anti-hammer (X6): treasury movement
  const rl = playerActionLimit(session.playerId, 'clan-deposit', 30, 60_000);
  if (rl) return rl;

  const body = await req.json().catch(() => ({}));
  const tag = String(body.tag || '').toUpperCase().trim();
  const amount = Math.floor(Number(body.amount) || 0);

  if (!tag || amount <= 0) {
    return NextResponse.json({ error: 'Invalid tag or amount.' }, { status: 400 });
  }
  if (amount < 1) {
    return NextResponse.json({ error: 'Minimum deposit is 1 chip.' }, { status: 400 });
  }
  if (amount > 1_000_000) {
    return NextResponse.json({ error: 'Max deposit is 1,000,000 chips per transaction.' }, { status: 400 });
  }

  try {
    const result = await db.$transaction(async (tx) => {
      const me = await tx.player.findUnique({ where: { id: session.playerId } });
      if (!me) throw new Error('PLAYER_NOT_FOUND');
      if (me.clanTag !== tag) throw new Error('NOT_MEMBER');
      if (me.bankedChips < amount) throw new Error('INSUFFICIENT');

      const clan = await tx.clan.findUnique({ where: { tag } });
      if (!clan) throw new Error('CLAN_NOT_FOUND');

      // Atomic: deduct from player (no totalLost increment), add to clan treasury
      await tx.player.update({
        where: { id: me.id },
        data: { 
          bankedChips: { decrement: amount },
          clanDeposited: { increment: amount },
        },
      });
      await tx.clan.update({
        where: { tag },
        data: { 
          bankedChips: { increment: amount },
          totalDeposited: { increment: amount },
          xp: { increment: Math.floor(amount * 0.05) }, // 5% XP per deposit
        },
      });

      // Log activity
      await tx.clanActivity.create({
        data: {
          clanTag: tag,
          type: 'deposit',
          actorTag: me.userTag,
          actorName: me.name,
          detail: `deposited ${amount.toLocaleString()}c`,
        },
      });

      // Write to TransactionLedger so the deposit appears in the player's
      // unified transaction history (matches + rewards + clan treasury moves).
      // amount is NEGATIVE because chips are leaving the player's wallet.
      const playerAfterDeposit = await tx.player.findUnique({ where: { id: me.id }, select: { bankedChips: true } });
      await tx.transactionLedger.create({
        data: {
          playerId: me.id,
          type: 'CLAN_DEPOSIT',
          amount: -amount,
          balanceAfter: playerAfterDeposit?.bankedChips ?? 0,
          reason: 'clan_treasury_deposit',
          referenceId: tag,
          metadata: JSON.stringify({ clanTag: tag, amount, treasuryAfter: clan.bankedChips + amount }),
          createdAt: new Date(),
        },
      });

      // Update treasury challenge progress for current week
      const weekStart = utcMonday();

      // T50 (BUG 2): challenges are created lazily on first weekly GET — without
      // this, deposits made BEFORE the first GET incremented 0 rows and the
      // progress was lost. Idempotent (skipDuplicates + unique index).
      await ensureWeeklyChallenges(tx, tag, weekStart);

      await tx.clanChallenge.updateMany({
        where: { clanTag: tag, type: 'treasury_target', weekStart, claimed: false },
        data: { progress: { increment: amount } },
      });

      // Update deposit_streak challenge progress (count each deposit transaction)
      await tx.clanChallenge.updateMany({
        where: { clanTag: tag, type: 'deposit_streak', weekStart, claimed: false },
        data: { progress: { increment: 1 } },
      });

      // Check level up
      const updatedClan = await tx.clan.findUnique({ where: { tag }, select: { xp: true, level: true } });
      let newLevel = updatedClan?.level || 1;
      let currentXp = updatedClan?.xp || 0;
      const xpNeeded = newLevel * 1000;
      if (currentXp >= xpNeeded) {
        newLevel++;
        currentXp = currentXp - xpNeeded;
        await tx.clan.update({
          where: { tag },
          data: { level: newLevel, xp: currentXp },
        });
        await tx.clanActivity.create({
          data: {
            clanTag: tag,
            type: 'level_up',
            actorTag: me.userTag,
            actorName: me.name,
            detail: `Clan reached Level ${newLevel}!`,
          },
        });
      }

      const treasury = await tx.clan.findUnique({ where: { tag }, select: { bankedChips: true, level: true, xp: true } });
      return { bankedChips: treasury?.bankedChips || 0, level: treasury?.level || 1, xp: treasury?.xp || 0 };
    });

    return NextResponse.json({ ok: true, newTreasury: result.bankedChips, level: result.level, xp: result.xp });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    const errorMap: Record<string, { error: string; status: number }> = {
      PLAYER_NOT_FOUND: { error: 'Not found.', status: 404 },
      NOT_MEMBER: { error: 'You are not a member of this clan.', status: 403 },
      INSUFFICIENT: { error: 'Insufficient chips.', status: 400 },
      CLAN_NOT_FOUND: { error: 'Clan not found.', status: 404 },
    };
    if (msg in errorMap) {
      const { error, status } = errorMap[msg];
      return NextResponse.json({ error }, { status });
    }
    console.error('[clans/deposit] error', e);
    return NextResponse.json({ error: 'Deposit failed.' }, { status: 500 });
  }
}
