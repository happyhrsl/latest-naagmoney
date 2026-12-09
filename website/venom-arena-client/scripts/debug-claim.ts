import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
config();
const db = new PrismaClient();
const tag = process.argv[2];
if (!tag) { console.error('Usage: bun scripts/debug-claim.ts <userTag>'); process.exit(1); }
(async () => {
  const p = await db.player.findUnique({
    where: { userTag: tag },
    select: { userTag: true, name: true, bankedChips: true, totalEarned: true, xp: true, level: true }
  });
  if (!p) { console.error('Player not found:', tag); process.exit(1); }
  console.log('Player in DB:', p);
  const ledger = await db.transactionLedger.findMany({
    where: { playerId: p.id, type: 'CHALLENGE_REWARD' },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { createdAt: true, amount: true, balanceAfter: true, referenceId: true, metadata: true }
  });
  console.log('\nLast 10 CHALLENGE_REWARD entries:');
  for (const e of ledger) {
    console.log(`  ${e.createdAt.toISOString()} | +${e.amount}c | balanceAfter=${e.balanceAfter} | ref=${e.referenceId}`);
  }
  const agg = await db.transactionLedger.aggregate({
    where: { playerId: p.id, type: 'CHALLENGE_REWARD' },
    _sum: { amount: true },
    _count: true
  });
  console.log('\nLifetime challenge rewards:', { count: agg._count, totalChips: agg._sum.amount ?? 0 });
  await db.$disconnect();
})();
