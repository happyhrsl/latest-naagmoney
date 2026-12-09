import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
config();

const db = new PrismaClient();

const tag = process.argv[2];
if (!tag) {
  console.error('Usage: bun scripts/debug-my-clips.ts <userTag>');
  process.exit(1);
}

async function main() {
  const player = await db.player.findUnique({
    where: { userTag: tag },
    select: { id: true, userTag: true, name: true, email: true, createdAt: true },
  });

  if (!player) {
    console.error(`Player not found: ${tag}`);
    process.exit(1);
  }

  console.log(`\n=== Player: ${player.userTag} (${player.name}) ===`);
  console.log(`Email: ${player.email ?? 'none'}`);
  console.log(`Joined: ${player.createdAt.toISOString()}`);
  console.log('');

  const allMyClips = await db.clip.findMany({
    where: { playerId: player.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, title: true, cardType: true, platform: true, status: true,
      url: true, createdAt: true, upvotes: true, downvotes: true, featured: true,
      chipsExtracted: true, kills: true,
    },
  });

  console.log(`=== ALL clips owned by ${player.userTag} (${allMyClips.length} total) ===\n`);
  if (allMyClips.length === 0) {
    console.log('  YOU HAVE NO CLIPS AT ALL.');
    console.log('  - No match cards (auto-generated from impressive matches)');
    console.log('  - No user-submitted clips (YouTube/Shorts/Instagram)');
    console.log('');
    console.log('  This is why every tab shows the empty state / guide.');
  } else {
    for (const c of allMyClips) {
      console.log(`  ${c.createdAt.toISOString().slice(0, 10)} | ${c.cardType.padEnd(10)} | ${c.platform.padEnd(15)} | ${c.status.padEnd(10)} | ${c.title.slice(0, 50)}`);
      console.log(`    url: ${c.url || '(none)'}`);
      console.log(`    upvotes: ${c.upvotes}, downvotes: ${c.downvotes}, featured: ${c.featured}, chips: ${c.chipsExtracted}, kills: ${c.kills}`);
    }
  }

  console.log('\n=== Breakdown ===');
  const byType: Record<string, number> = {};
  const byPlatform: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  for (const c of allMyClips) {
    byType[c.cardType] = (byType[c.cardType] || 0) + 1;
    byPlatform[c.platform] = (byPlatform[c.platform] || 0) + 1;
    byStatus[c.status] = (byStatus[c.status] || 0) + 1;
  }
  console.log('By cardType:', byType);
  console.log('By platform:', byPlatform);
  console.log('By status:', byStatus);

  console.log('\n=== What each Highlights tab shows for YOU ===\n');

  const allApproved = allMyClips.filter(c => c.status === 'approved');
  console.log(`[ALL tab] ${allApproved.length} approved clip(s)`);
  console.log(`  - Match Cards: ${allApproved.filter(c => c.cardType === 'match-card').length}`);
  console.log(`  - YouTube Videos: ${allApproved.filter(c => c.platform === 'YouTube').length}`);
  console.log(`  - Shorts: ${allApproved.filter(c => c.platform === 'YouTube Shorts').length}`);
  console.log(`  - Instagram Reels: ${allApproved.filter(c => c.platform === 'Instagram').length}`);

  const globalMatchCards = await db.clip.count({ where: { cardType: 'match-card', status: 'approved' } });
  console.log(`\n[Matches tab] (global) ${globalMatchCards} approved match card(s) exist`);

  const globalYt = await db.clip.count({ where: { cardType: 'user-clip', platform: 'YouTube', status: 'approved' } });
  console.log(`[YouTube tab] (global) ${globalYt} approved YouTube video(s) exist`);

  const globalShorts = await db.clip.count({ where: { cardType: 'user-clip', platform: 'YouTube Shorts', status: 'approved' } });
  console.log(`[Shorts tab] (global) ${globalShorts} approved Short(s) exist`);

  const globalIg = await db.clip.count({ where: { cardType: 'user-clip', platform: 'Instagram', status: 'approved' } });
  console.log(`[Instagram tab] (global) ${globalIg} approved Reel(s) exist`);

  console.log('\n=== My Clips mode (myClipsOnly=true) ===\n');
  console.log(`[My Clips + All] ${allMyClips.length} clip(s) (includes pending/rejected)`);
  console.log(`[My Clips + Matches] ${allMyClips.filter(c => c.cardType === 'match-card').length} match card(s)`);
  console.log(`[My Clips + YouTube] ${allMyClips.filter(c => c.platform === 'YouTube').length} YouTube video(s)`);
  console.log(`[My Clips + Shorts] ${allMyClips.filter(c => c.platform === 'YouTube Shorts').length} Short(s)`);
  console.log(`[My Clips + Instagram] ${allMyClips.filter(c => c.platform === 'Instagram').length} Reel(s)`);

  const featured = await db.clip.findFirst({
    where: { featured: true, status: 'approved' },
    select: { id: true, title: true, cardType: true, platform: true, playerId: true },
  });
  console.log('\n=== Top Play (featured) ===');
  if (featured) {
    const fp = await db.player.findUnique({ where: { id: featured.playerId }, select: { userTag: true, name: true } });
    console.log(`  ${featured.title} (${featured.cardType}/${featured.platform})`);
    console.log(`  by ${fp?.userTag} (${fp?.name})`);
  } else {
    console.log('  No featured clip (Top Play) set.');
  }

  console.log('\n=== Done ===\n');
}

main()
  .catch((e) => { console.error('Failed:', e); process.exit(1); })
  .finally(async () => { await db.$disconnect(); });
