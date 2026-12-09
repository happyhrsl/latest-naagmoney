import { db } from '../src/lib/db';

// Fix: admin's currentSkin was 'skin-cf-panda' (removed from catalog).
// Reset to skin-default + remove any skin-cf-* from unlockedSkins.
async function main() {
  const players = await db.player.findMany({ select: { id: true, currentSkin: true, unlockedSkins: true, role: true } });
  let fixed = 0;
  for (const p of players) {
    let unlocked: string[] = [];
    try { unlocked = JSON.parse(p.unlockedSkins || '[]'); } catch {}
    const cleaned = unlocked.filter(s => !s.startsWith('skin-cf-'));
    const currentIsCf = p.currentSkin?.startsWith('skin-cf-');
    if (currentIsCf || cleaned.length !== unlocked.length) {
      await db.player.update({
        where: { id: p.id },
        data: {
          currentSkin: currentIsCf ? 'skin-default' : p.currentSkin,
          unlockedSkins: JSON.stringify(cleaned),
        },
      });
      console.log(`Fixed ${p.id}: currentSkin ${currentIsCf ? p.currentSkin + ' → skin-default' : '(unchanged)'}, removed ${unlocked.length - cleaned.length} skin-cf-* from unlockedSkins`);
      fixed++;
    }
  }
  console.log(`Done. ${fixed} players had orphaned skin-cf-* references.`);
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
