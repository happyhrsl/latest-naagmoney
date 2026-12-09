import { db } from '../src/lib/db';

async function main() {
  const models = Object.keys(db) as Array<keyof typeof db>;
  const serverModels = models.filter(m =>
    m.toLowerCase().includes('server') ||
    m.toLowerCase().includes('fleet') ||
    m.toLowerCase().includes('host')
  );
  console.log('DB models matching server/fleet/host:', serverModels);

  for (const m of serverModels) {
    try {
      // @ts-expect-error dynamic access
      const rows = await db[m].findMany();
      console.log(`\n=== ${m} (${rows.length} rows) ===`);
      for (const r of rows) {
        console.log(JSON.stringify(r, null, 2));
      }
    } catch (e) {
      console.log(`(could not query ${m}: ${(e as Error).message})`);
    }
  }
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exit(1); })
  .finally(() => process.exit(0));
