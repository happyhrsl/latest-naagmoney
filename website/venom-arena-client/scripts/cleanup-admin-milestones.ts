import { db } from '../src/lib/db';

async function main() {
  // Find admin
  const admin = await db.player.findFirst({
    where: { OR: [{ userTag: 'VIPER-ADMIN' }, { role: 'admin' }] },
    select: { id: true, name: true, userTag: true, bankedChips: true }
  });

  if (!admin) {
    console.log('Admin not found');
    return;
  }

  console.log(`Found admin: ${admin.name} (${admin.userTag}) — current bankedChips=${admin.bankedChips.toLocaleString()}`);

  // List existing PlayerMilestone records
  const existing = await db.playerMilestone.findMany({
    where: { playerId: admin.id },
    select: { id: true, tierId: true, chipsAtMilestone: true, createdAt: true }
  });
  console.log(`\nFound ${existing.length} stale PlayerMilestone records to delete:`);
  for (const m of existing) {
    console.log(`  - tier=${m.tierId} chips=${m.chipsAtMilestone.toLocaleString()} at=${m.createdAt.toISOString()}`);
  }

  if (existing.length === 0) {
    console.log('Nothing to clean up');
    return;
  }

  // Delete them
  const deleted = await db.playerMilestone.deleteMany({
    where: { playerId: admin.id }
  });
  console.log(`\n✓ Deleted ${deleted.count} stale PlayerMilestone records for admin`);
  console.log('Hall of Fame → Milestone Wing will no longer show admin old ~1 billion chip milestones');
  console.log('Admin can now earn milestones naturally going forward (e.g., when balance reaches 1 lakh, 5 lakh, etc.)');
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
