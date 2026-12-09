// One-off data migration (Neon Serpents merge 2026-12-10): players whose
// currentBackground still holds the OLD schema default 'bg-classic-dark'
// (nobody who actively equipped another theme) are flipped to the new
// default 'bg-neon-hex'. Run: unset DATABASE_URL; bun scripts/flip-default-background.ts
import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
const res = await db.player.updateMany({
  where: { currentBackground: 'bg-classic-dark' },
  data: { currentBackground: 'bg-neon-hex' },
});
console.log('flipped rows:', res.count);
await db.$disconnect();
