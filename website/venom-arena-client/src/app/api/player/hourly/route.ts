import { NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { toProfile } from '@/lib/player-helpers';
import { HOURLY_REWARD_MIN, HOURLY_REWARD_MAX, levelRewardMultiplier, seasonalBonusFor } from '@/lib/game-config';
import { playerActionLimit } from '@/lib/api-helpers';
import { utcToday } from '@/lib/date-utils';

const ONE_HOUR_MS = 60 * 60 * 1000;

// GET /api/player/hourly — check if hourly claim is available
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const player = await db.player.findUnique({ where: { id: session.playerId } });
    if (!player) return NextResponse.json({ error: 'Player not found.' }, { status: 404 });

    const now = Date.now();
    const lastClaim = player.lastHourlyClaim?.getTime() ?? 0;
    const canClaim = !lastClaim || (now - lastClaim >= ONE_HOUR_MS);
    const timeLeftMs = canClaim ? 0 : Math.max(0, ONE_HOUR_MS - (now - lastClaim));

    return NextResponse.json({
      canClaim,
      timeLeftMs,
      nextReward: { min: HOURLY_REWARD_MIN, max: HOURLY_REWARD_MAX },
    });
  } catch (e) {
    console.error('[hourly] GET error', e);
    return NextResponse.json({ error: 'Failed to check hourly claim.' }, { status: 500 });
  }
}

// POST /api/player/hourly — claim hourly reward
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Anti-hammer (X6): hourly claim, DB-guarded; limit is belt-and-braces
  const rl = playerActionLimit(session.playerId, 'hourly', 3, 60_000);
  if (rl) return rl;

  try {
    const result = await db.$transaction(async (tx) => {
      const player = await tx.player.findUnique({ where: { id: session.playerId } });
      if (!player) throw new Error('PLAYER_NOT_FOUND');

      // Random base reward
      const baseReward = randomInt(HOURLY_REWARD_MIN, HOURLY_REWARD_MAX + 1);

      // Level multiplier
      const lvlMult = levelRewardMultiplier(player.level);

      // Seasonal bonus (year-agnostic — same holiday repeats every year)
      const today = utcToday();
      const seasonal = seasonalBonusFor(today);
      const seasonalMult = seasonal ? seasonal.multiplier : 1;

      // Final reward
      const reward = Math.floor(baseReward * lvlMult * seasonalMult);

      // SECOND-AUDIT FIX #5 (race): the old read-then-update let two
      // concurrent POSTs both pass the cooldown check inside the transaction
      // and both increment (SQLite serializes WRITES, not the earlier READ).
      // The cooldown now lives in the UPDATE's WHERE clause — only ONE
      // concurrent claim can flip lastHourlyClaim; the loser matches 0 rows.
      const now = Date.now();
      const updated = await tx.player.updateMany({
        where: {
          id: session.playerId,
          OR: [
            { lastHourlyClaim: null },
            { lastHourlyClaim: { lt: new Date(now - ONE_HOUR_MS) } },
          ],
        },
        data: {
          bankedChips: { increment: reward },
          totalEarned: { increment: reward },
          lastHourlyClaim: new Date(now),
        },
      });
      if (updated.count === 0) throw new Error('COOLDOWN_ACTIVE');

      // Re-read the row the guarded update actually won (for the ledger's
      // balanceAfter + response profile).
      const won = await tx.player.findUnique({ where: { id: session.playerId } });
      if (!won) throw new Error('PLAYER_NOT_FOUND');

      await tx.hourlyClaim.create({
        data: {
          playerId: player.id,
          reward,
        },
      });
      // Ledger entry so the reward appears in match history
      await tx.transactionLedger.create({
        data: {
          playerId: player.id,
          type: 'HOURLY_CLAIM',
          amount: reward,
          balanceAfter: won.bankedChips,
          reason: 'hourly_reward',
          createdAt: new Date(),
        },
      });

      return { updated: won, reward, lvlMult, seasonal };
    });

    return NextResponse.json({
      player: toProfile(result.updated),
      reward: result.reward,
      levelMultiplier: result.lvlMult,
      seasonalBonus: result.seasonal
        ? { multiplier: result.seasonal.multiplier, label: result.seasonal.label }
        : null,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'PLAYER_NOT_FOUND') {
      return NextResponse.json({ error: 'Player not found.' }, { status: 404 });
    }
    if (msg === 'COOLDOWN_ACTIVE') {
      return NextResponse.json({ error: 'Hourly claim on cooldown. Wait a bit!' }, { status: 400 });
    }
    console.error('[hourly] POST error', e);
    return NextResponse.json({ error: 'Hourly claim failed.' }, { status: 500 });
  }
}
