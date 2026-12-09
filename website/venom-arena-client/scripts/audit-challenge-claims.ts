// Audit ALL recent challenge claims across ALL players.
import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
config();

const db = new PrismaClient();

async function main() {
  console.log('\n=== AUDIT: Recent Challenge Claims (all players) ===\n');

  // 1. Last 20 CHALLENGE_REWARD ledger entries
  const recentClaims = await db.transactionLedger.findMany({
    where: { type: 'CHALLENGE_REWARD' },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      player: {
        select: { userTag: true, name: true, bankedChips: true, level: true },
      },
    },
  });

  if (recentClaims.length === 0) {
    console.log('No CHALLENGE_REWARD entries found in the ledger.');
    console.log('This means EITHER:');
    console.log('  - No one has ever claimed a challenge reward, OR');
    console.log('  - The claim endpoint is failing BEFORE writing the ledger entry');
    console.log('  - The transaction commits the chip increment + claimed flag but');
    console.log('    FAILS on the ledger create (would be a partial-commit bug,');
    console.log('    but Prisma transactions are atomic so this should not happen).');
    await db.$disconnect();
    return;
  }

  console.log(`Found ${recentClaims.length} recent CHALLENGE_REWARD entries:\n`);
  console.log('TIMESTAMP                | USERTAG     | NAME              | AMOUNT  | BAL_AFTER | CURRENT_BAL | STATUS');
  console.log('-------------------------|-------------|-------------------|---------|-----------|-------------|--------');
  for (const e of recentClaims) {
    const ts = e.createdAt.toISOString().replace('T', ' ').slice(0, 19);
    const tag = (e.player.userTag || '').padEnd(11);
    const name = (e.player.name || '').slice(0, 17).padEnd(17);
    const amt = `+${e.amount}c`.padStart(7);
    const after = String(e.balanceAfter).padStart(9);
    const current = String(e.player.bankedChips).padStart(11);
    let status: string;
    if (e.balanceAfter === e.player.bankedChips) {
      status = 'OK (no change since)';
    } else if (e.player.bankedChips > e.balanceAfter) {
      status = 'OK (earned more after)';
    } else {
      status = `OK (spent ${e.balanceAfter - e.player.bankedChips}c after)`;
    }
    console.log(`${ts} | ${tag} | ${name} | ${amt} | ${after} | ${current} | ${status}`);
  }

  // 2. Summary
  const now = new Date();
  const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [agg24h, agg7d, aggLifetime] = await Promise.all([
    db.transactionLedger.aggregate({
      where: { type: 'CHALLENGE_REWARD', createdAt: { gte: last24h } },
      _sum: { amount: true }, _count: true,
    }),
    db.transactionLedger.aggregate({
      where: { type: 'CHALLENGE_REWARD', createdAt: { gte: last7d } },
      _sum: { amount: true }, _count: true,
    }),
    db.transactionLedger.aggregate({
      where: { type: 'CHALLENGE_REWARD' },
      _sum: { amount: true }, _count: true,
    }),
  ]);

  console.log('\n=== Summary ===');
  console.log(`Last 24h:    ${agg24h._count} claims, ${agg24h._sum.amount ?? 0}c credited`);
  console.log(`Last 7 days: ${agg7d._count} claims, ${agg7d._sum.amount ?? 0}c credited`);
  console.log(`Lifetime:    ${aggLifetime._count} claims, ${aggLifetime._sum.amount ?? 0}c credited`);

  // 3. Sanity check: claimed challenges with no ledger entry
  console.log('\n=== Sanity check: claimed challenges with NO ledger entry ===');
  const claimedChallenges = await db.challenge.findMany({
    where: { claimed: true },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    select: { id: true, playerId: true, title: true, reward: true, updatedAt: true },
  });

  let orphanedCount = 0;
  if (claimedChallenges.length > 0) {
    const challengeIds = new Set(claimedChallenges.map(c => c.id));
    const ledgerRefs = await db.transactionLedger.findMany({
      where: { type: 'CHALLENGE_REWARD', referenceId: { in: Array.from(challengeIds) } },
      select: { referenceId: true },
    });
    const ledgerRefSet = new Set(ledgerRefs.map(l => l.referenceId));
    for (const c of claimedChallenges) {
      if (!ledgerRefSet.has(c.id)) {
        orphanedCount++;
        const player = await db.player.findUnique({
          where: { id: c.playerId },
          select: { userTag: true, name: true, bankedChips: true },
        });
        console.log(`  ORPHANED: ${c.title} | reward=${c.reward}c | claimed at ${c.updatedAt.toISOString()}`);
        console.log(`            player: ${player?.userTag} (${player?.name}) | current balance: ${player?.bankedChips}c`);
      }
    }
  }
  if (orphanedCount === 0) {
    console.log(`  OK - all ${claimedChallenges.length} claimed challenges have a matching ledger entry.`);
  } else {
    console.log(`  WARNING: ${orphanedCount} claimed challenge(s) have NO matching ledger entry - possible partial-commit bug!`);
  }

  // 4. Show full recent transaction history for the most-recent claimer
  if (recentClaims.length > 0) {
    const latestPlayerId = recentClaims[0].playerId;
    const latestPlayer = recentClaims[0].player;
    console.log(`\n=== Recent transaction history for ${latestPlayer.userTag} (${latestPlayer.name}) ===`);
    console.log(`Current balance: ${latestPlayer.bankedChips}c\n`);

    const txHistory = await db.transactionLedger.findMany({
      where: { playerId: latestPlayerId },
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: { createdAt: true, type: true, amount: true, balanceAfter: true, reason: true },
    });

    console.log('TIMESTAMP                | TYPE              | AMOUNT  | BAL_AFTER | REASON');
    console.log('-------------------------|-------------------|---------|-----------|-------');
    for (const t of txHistory) {
      const ts = t.createdAt.toISOString().replace('T', ' ').slice(0, 19);
      const type = (t.type || '').slice(0, 17).padEnd(17);
      const amt = String(t.amount).padStart(7);
      const bal = String(t.balanceAfter).padStart(9);
      console.log(`${ts} | ${type} | ${amt} | ${bal} | ${t.reason || ''}`);
    }
  }

  console.log('\n=== Audit complete ===\n');
}

main()
  .catch((e) => { console.error('Audit failed:', e); process.exit(1); })
  .finally(async () => { await db.$disconnect(); });
