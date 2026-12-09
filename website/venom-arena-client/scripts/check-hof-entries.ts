import { db } from '../src/lib/db';

async function main() {
  const milestoneCount = await db.hallOfFameEntry.count({ where: { inductionType: 'milestone' } });
  const championshipCount = await db.hallOfFameEntry.count({ where: { inductionType: 'championship' } });
  console.log(`Hall of Fame entries:`);
  console.log(`  Milestone: ${milestoneCount}`);
  console.log(`  Championship: ${championshipCount}`);

  if (championshipCount > 0) {
    console.log('\n=== Championship inductees ===');
    const champs = await db.hallOfFameEntry.findMany({
      where: { inductionType: 'championship' },
      include: { player: { select: { userTag: true, name: true } } },
      take: 10,
    });
    for (const c of champs) {
      console.log(`  ${c.player.userTag} — ${c.player.name} — year=${c.championshipYear} rank=${c.championshipRank}`);
    }
  }
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
