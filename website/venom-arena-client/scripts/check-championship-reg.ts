import { db } from '../src/lib/db';

async function main() {
  // Count championship registrations for 2026
  const totalRegs = await db.championshipRegistration.count({
    where: { year: 2026, isActive: true }
  });
  console.log(`Championship registrations (2026, isActive=true): ${totalRegs}`);

  // Count total players
  const totalPlayers = await db.player.count({ where: { banned: false } });
  console.log(`Total non-banned players: ${totalPlayers}`);

  // Show the registrations
  console.log('\n=== Registered players ===');
  const regs = await db.championshipRegistration.findMany({
    where: { year: 2026, isActive: true },
    include: {
      player: {
        select: { userTag: true, name: true, country: true, bankedChips: true, banned: true }
      }
    },
    orderBy: { player: { bankedChips: 'desc' } }
  });
  for (const r of regs) {
    console.log(`  ${r.player.userTag} — ${r.player.name} — ${r.player.country} — ${r.player.bankedChips}c — gamesPlayed=${r.gamesPlayed} — banned=${r.player.banned}`);
  }
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
