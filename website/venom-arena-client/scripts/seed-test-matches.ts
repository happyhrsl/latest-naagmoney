import { db } from '../src/lib/db';

// Seed 30 MatchHistory rows for a test player so the profile "Match History
// Ledger" can be visually verified (chips banner, summary row, Balance After
// column, and the "Load 25 More" pagination since 30 > 25-per-page).
//
// Usage: bun scripts/seed-test-matches.ts <email>
// (Player must already be registered via /api/auth/register.)

const EMAIL = process.argv[2] || 'verifytest1@example.org';

// Real arena ids+names from src/lib/game-config ARENA_TIERS (so the buy-in
// lookup ARENA_BUYIN[arenaId] resolves and shows e.g. "Scrap Alley (10c)").
const ARENAS = [
  { id: 'tier-1', name: 'Scrap Alley' },
  { id: 'tier-2', name: 'Rust Market' },
  { id: 'tier-3', name: 'Copper Lane' },
];

async function main() {
  const player = await db.player.findUnique({
    where: { email: EMAIL },
    select: { id: true, userTag: true, name: true, bankedChips: true },
  });
  if (!player) {
    console.error(`No player found for email "${EMAIL}". Register first via /api/auth/register.`);
    process.exit(1);
  }

  // Idempotent: wipe prior seeded matches for this player.
  const wiped = await db.matchHistory.deleteMany({ where: { playerId: player.id } });
  console.log(`Wiped ${wiped.count} prior matches for ${player.name} [${player.userTag}].`);

  // Known balance so the chips banner + Balance-After math is verifiable.
  const KNOWN_BANKED = 1000;
  await db.player.update({ where: { id: player.id }, data: { bankedChips: KNOWN_BANKED } });

  const now = Date.now();
  const rows = Array.from({ length: 30 }, (_, i) => {
    const isExtract = i % 2 === 0; // alternate EXTRACTED / COLLIDED
    const arena = ARENAS[i % ARENAS.length];
    const status = isExtract ? 'EXTRACTED' : 'COLLIDED';
    const chipsEarned = isExtract ? 50 + i * 7 : 0;
    const chipsLost = isExtract ? 0 : 30 + i * 5;
    return {
      playerId: player.id,
      arenaId: arena.id,
      arenaName: arena.name,
      isOnline: i % 3 !== 0, // some practice, mostly online
      status,
      chipsEarned,
      chipsLost,
      kills: i % 5,
      snakeLength: 10 + i,
      durationSec: 20 + i * 3,
      killerName: !isExtract ? (i % 4 === 1 ? 'RivalAce' : null) : null,
      killerIsBot: !isExtract ? (i % 4 === 1 ? false : true) : null,
      createdAt: new Date(now - i * 3600_000), // 1h apart, newest first
    };
  });

  await db.matchHistory.createMany({ data: rows });
  const total = await db.matchHistory.count({ where: { playerId: player.id } });

  console.log(`Seeded ${rows.length} matches (DB now holds ${total}).`);
  console.log(`bankedChips set to ${KNOWN_BANKED}c — newest match "Balance After" should show ${KNOWN_BANKED}c.`);
  console.log(`Net across all 30 = ${rows.reduce((s, r) => s + r.chipsEarned - r.chipsLost, 0)}c.`);
}

main()
  .catch((e) => {
    console.error('seed-test-matches failed:', e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
