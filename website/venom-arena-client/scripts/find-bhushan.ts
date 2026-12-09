import { db } from '../src/lib/db';

async function main() {
  // Search by name (case-insensitive, contains)
  console.log('=== Players with name containing "bhushan" (case-insensitive) ===');
  const byName = await db.player.findMany({
    where: { name: { contains: 'bhushan', mode: 'insensitive' } },
    select: { id: true, userTag: true, name: true, email: true, country: true, region: true, banned: true, createdAt: true, lastSeenAt: true, bankedChips: true }
  });
  for (const p of byName) {
    console.log(JSON.stringify(p, null, 2));
  }
  console.log(`Total found by name: ${byName.length}`);

  // Search by email (case-insensitive, contains)
  console.log('\n=== Players with email containing "bhushan" ===');
  const byEmail = await db.player.findMany({
    where: { email: { contains: 'bhushan', mode: 'insensitive' } },
    select: { id: true, userTag: true, name: true, email: true, country: true, banned: true }
  });
  for (const p of byEmail) {
    console.log(JSON.stringify(p, null, 2));
  }
  console.log(`Total found by email: ${byEmail.length}`);

  // Search by userTag (case-insensitive, contains)
  console.log('\n=== Players with userTag containing "bhushan" ===');
  const byTag = await db.player.findMany({
    where: { userTag: { contains: 'bhushan', mode: 'insensitive' } },
    select: { id: true, userTag: true, name: true, email: true }
  });
  for (const p of byTag) {
    console.log(JSON.stringify(p, null, 2));
  }
  console.log(`Total found by userTag: ${byTag.length}`);

  // Show ALL players count
  const total = await db.player.count();
  console.log(`\n=== Total players in DB: ${total} ===`);

  // Show last 20 players to see if bhushan is recent
  console.log('\n=== Last 20 created players ===');
  const recent = await db.player.findMany({
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { userTag: true, name: true, email: true, createdAt: true }
  });
  for (const p of recent) {
    console.log(`  ${p.createdAt.toISOString()} — ${p.userTag} — ${p.name} — ${p.email ?? 'null'}`);
  }
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
