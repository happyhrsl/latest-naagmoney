import { db } from '../src/lib/db';

async function main() {
  // Find ALL admin players (in case there's more than one)
  const admins = await db.player.findMany({
    where: { OR: [{ userTag: 'VIPER-ADMIN' }, { role: 'admin' }] },
    select: { id: true, name: true, userTag: true, bankedChips: true, role: true }
  });

  console.log(`Found ${admins.length} admin player(s):`);
  for (const a of admins) {
    console.log(`  - id=${a.id} tag=${a.userTag} name=${a.name} chips=${a.bankedChips} role=${a.role}`);
  }

  for (const admin of admins) {
    // Get ALL HallOfFame entries for admin (any inductionType)
    const allEntries = await db.hallOfFameEntry.findMany({
      where: { playerId: admin.id },
    });

    console.log(`\n=== HallOfFame entries for ${admin.userTag}: ${allEntries.length} ===`);
    for (const e of allEntries) {
      console.log(JSON.stringify({
        id: e.id,
        inductionType: e.inductionType,
        milestoneTierId: e.milestoneTierId,
        championshipYear: e.championshipYear,
        hofBadge: e.hofBadge,
        title: e.title,
        chipsAtInduction: e.chipsAtInduction,
        inductedAt: e.inductedAt,
      }, null, 2));
    }

    // Also check playerMilestone records
    const milestones = await db.playerMilestone.findMany({
      where: { playerId: admin.id },
    });
    console.log(`\nPlayerMilestone records for ${admin.userTag}: ${milestones.length}`);
    for (const m of milestones) {
      console.log(JSON.stringify({ id: m.id, tierId: m.tierId, chipsAtMilestone: m.chipsAtMilestone, createdAt: m.createdAt }, null, 2));
    }
  }

  // Also show total counts across ALL players (to see if any other player has milestone entries)
  const allHofCount = await db.hallOfFameEntry.count({ where: { inductionType: 'milestone' } });
  console.log(`\n=== Total milestone-type HoF entries across ALL players: ${allHofCount} ===`);

  const allHof = await db.hallOfFameEntry.findMany({
    where: { inductionType: 'milestone' },
    include: { player: { select: { userTag: true, name: true, bankedChips: true } } },
    take: 20,
    orderBy: { inductedAt: 'desc' },
  });
  for (const e of allHof) {
    console.log(`  - ${e.player.userTag} (${e.player.name}, chips=${e.player.bankedChips}): tier=${e.milestoneTierId} chipsAtInduction=${e.chipsAtInduction} at=${e.inductedAt.toISOString()}`);
  }
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
