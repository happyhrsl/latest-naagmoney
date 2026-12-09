import { db } from '../src/lib/db';
import bcrypt from 'bcryptjs';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@naagmoney.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'VIPER-ADMIN';
const ADMIN_ROLE = 'admin' as const;
const ADMIN_TAG = 'VIPER-ADMIN';

async function main() {
  console.log(`[Seed Admin] Processing administrator credentials for ${ADMIN_EMAIL}...`);
  const hash = bcrypt.hashSync(ADMIN_PASSWORD, 12);

  // Check for existing records by email or userTag to avoid duplicate key collisions
  const existingByEmail = await db.player.findUnique({ where: { email: ADMIN_EMAIL } });
  const existingByTag = await db.player.findUnique({ where: { userTag: ADMIN_TAG } });

  const farFuture = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  let player;
  if (existingByEmail) {
    player = await db.player.update({
      where: { id: existingByEmail.id },
      data: {
        passwordHash: hash,
        role: ADMIN_ROLE,
        emailVerified: true,
        userTag: ADMIN_TAG,
        banned: false,
        adFreeUntil: farFuture,
        adUnlockUntil: farFuture,
      },
    });
    console.log(`[Seed Admin] Updated existing account by email (${existingByEmail.id})`);
  } else if (existingByTag) {
    player = await db.player.update({
      where: { id: existingByTag.id },
      data: {
        email: ADMIN_EMAIL,
        passwordHash: hash,
        role: ADMIN_ROLE,
        emailVerified: true,
        banned: false,
        adFreeUntil: farFuture,
        adUnlockUntil: farFuture,
      },
    });
    console.log(`[Seed Admin] Updated existing account by tag (${existingByTag.id})`);
  } else {
    player = await db.player.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: hash,
        userTag: ADMIN_TAG,
        name: 'Admin',
        role: ADMIN_ROLE,
        emailVerified: true,
        country: 'US',
        region: 'DEFAULT',
        bankedChips: 1_000_000_000,
        totalEarned: 1_000_000_000,
        level: 99,
        xp: 999999,
        adFreeUntil: farFuture,
        adUnlockUntil: farFuture,
        unlockedSkins: JSON.stringify(['skin-default', 'trail-none', 'death-default']),
      },
    });
    console.log(`[Seed Admin] Created new administrator record (${player.id})`);
  }

  console.log(`[Seed Admin] Admin ready: id=${player.id}, email=${player.email}, userTag=${player.userTag}, role=${player.role}`);
  await db.$disconnect();
}

main().catch((err) => {
  console.error('[Seed Admin Error]:', err);
  process.exit(1);
});
