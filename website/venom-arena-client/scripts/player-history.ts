// Full transaction history for a specific player.
import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
config();

const db = new PrismaClient();

const tag = process.argv[2];
if (!tag) {
  console.error('Usage: bun scripts/player-history.ts <userTag>');
  process.exit(1);
}

async function main() {
  const player = await db.player.findUnique({
    where: { userTag: tag },
    select: {
      id: true, userTag: true, name: true, bankedChips: true,
      totalEarned: true, totalLost: true, xp: true, level: true, createdAt: true,
    },
  });

  if (!player) {
    console.error(`Player not found: ${tag}`);
    process.exit(1);
  }

  console.log(`\n=== FULL TRANSACTION HISTORY for ${player.userTag} (${player.name}) ===`);
  console.log(`Current balance: ${player.bankedChips}c`);
  console.log(`Lifetime earned: ${player.totalEarned}c`);
  console.log(`Lifetime lost: ${player.totalLost}c`);
  console.log(`Account created: ${player.createdAt.toISOString()}`);
  console.log('');

  const allTx = await db.transactionLedger.findMany({
    where: { playerId: player.id },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, type: true, amount: true, balanceAfter: true, reason: true, referenceId: true, metadata: true },
  });

  console.log(`Total transactions: ${allTx.length}\n`);
  console.log('TIMESTAMP                | TYPE              | AMOUNT  | BAL_AFTER | REASON                          | META');
  console.log('-------------------------|-------------------|---------|-----------|---------------------------------|-----');

  let prevBalance = 0;
  for (const t of allTx) {
    const ts = t.createdAt.toISOString().replace('T', ' ').slice(0, 19);
    const type = (t.type || '').slice(0, 17).padEnd(17);
    const amt = String(t.amount).padStart(7);
    const bal = String(t.balanceAfter).padStart(9);
    const reason = (t.reason || '').slice(0, 31).padEnd(31);
    const meta = t.metadata || '';
    let flag = '';
    if (prevBalance !== 0 && t.balanceAfter !== prevBalance + t.amount) {
      flag = ` WARNING: EXPECTED ${prevBalance + t.amount}`;
    }
    console.log(`${ts} | ${type} | ${amt} | ${bal} | ${reason} | ${meta}${flag}`);
    prevBalance = t.balanceAfter;
  }

  console.log('\n=== Summary by transaction type ===');
  const byType = new Map<string, { count: number; sum: number }>();
  for (const t of allTx) {
    const key = t.type || 'UNKNOWN';
    const entry = byType.get(key) || { count: 0, sum: 0 };
    entry.count++;
    entry.sum += t.amount;
    byType.set(key, entry);
  }
  for (const [type, data] of byType) {
    console.log(`  ${type.padEnd(20)} | ${String(data.count).padStart(5)} txns | ${String(data.sum).padStart(10)}c net`);
  }

  console.log('\n=== Transactions on 2026-10-22 between 14:00 and 16:00 UTC ===');
  const start = new Date('2026-10-22T14:00:00Z');
  const end = new Date('2026-10-22T16:00:00Z');
  const window = allTx.filter(t => t.createdAt >= start && t.createdAt <= end);
  console.log(`Found ${window.length} transactions in this window:\n`);
  for (const t of window) {
    const ts = t.createdAt.toISOString().replace('T', ' ').slice(0, 19);
    console.log(`  ${ts} | ${t.type} | ${t.amount >= 0 ? '+' : ''}${t.amount}c | balanceAfter=${t.balanceAfter} | reason=${t.reason} | ref=${t.referenceId}`);
    if (t.metadata) console.log(`    metadata: ${t.metadata}`);
  }

  console.log('\n=== All CLAIMED challenges for this player ===');
  const claimed = await db.challenge.findMany({
    where: { playerId: player.id, claimed: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true, title: true, reward: true, completed: true, claimed: true, createdAt: true },
  });
  for (const c of claimed) {
    console.log(`  ${c.createdAt.toISOString()} | ${c.title} | reward=${c.reward}c | id=${c.id}`);
  }

  console.log('\n=== Done ===\n');
}

main()
  .catch((e) => { console.error('Failed:', e); process.exit(1); })
  .finally(async () => { await db.$disconnect(); });
