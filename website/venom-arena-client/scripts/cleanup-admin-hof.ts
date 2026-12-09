import { db } from '../src/lib/db';

async function main() {
  // Find admin player (by userTag OR by role)
  const admin = await db.player.findFirst({
    where: {
      OR: [
        { userTag: 'VIPER-ADMIN' },
        { role: 'admin' }
      ]
    },
    select: { id: true, name: true, userTag: true, bankedChips: true }
  });

  if (!admin) {
    console.log('Admin player not found');
    return;
  }

  console.log(`Found admin: ${admin.name} (${admin.userTag}) — current bankedChips=${admin.bankedChips.toLocaleString()}`);

  // List existing milestone HoF entries
  const existing = await db.hallOfFameEntry.findMany({
    where: { playerId: admin.id, inductionType: 'milestone' },
    select: { id: true, milestoneTierId: true, chipsAtInduction: true, inductedAt: true }
  });
  console.log(`Found ${existing.length} stale milestone HoF entries to delete:`);
  for (const e of existing) {
    console.log(`  - tier=${e.milestoneTierId} chips=${e.chipsAtInduction.toLocaleString()} at=${e.inductedAt.toISOString()}`);
  }

  if (existing.length === 0) {
    console.log('Nothing to clean up');
    return;
  }

  // Delete them
  const deleted = await db.hallOfFameEntry.deleteMany({
    where: { playerId: admin.id, inductionType: 'milestone' }
  });
  console.log(`Deleted ${deleted.count} stale milestone HoF entries for admin`);
  console.log('Done — Hall of Fame will no longer show admin old ~1 billion chip milestones');
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
