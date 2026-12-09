import { db } from '../src/lib/db';

// Remove the verification test account + its matches (player delete cascades to
// MatchHistory). Idempotent.
const EMAIL = 'verifytest1@example.org';

async function main() {
  const p = await db.player.findUnique({ where: { email: EMAIL }, select: { id: true, name: true, userTag: true } });
  if (!p) {
    console.log(`No test player for ${EMAIL} — nothing to clean.`);
    return;
  }
  const matches = await db.matchHistory.count({ where: { playerId: p.id } });
  await db.player.delete({ where: { id: p.id } });
  console.log(`Deleted ${p.name} [${p.userTag}] + ${matches} matches.`);
}

main()
  .catch((e) => { console.error('cleanup failed:', e); process.exit(1); })
  .finally(() => db.$disconnect());
