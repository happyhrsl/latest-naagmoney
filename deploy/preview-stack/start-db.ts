#!/usr/bin/env bun
// Deployment DB runner — derived from venom-arena-client/scripts/dev-postgres.ts
// (same embedded-postgres engine, same defaults). Runs user-space PostgreSQL
// for the preview instance. Data lives under $DATA_DIR (cloud-writable volume).
import { existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import EmbeddedPostgres from 'embedded-postgres';

const DATA_DIR = process.env.DATA_DIR || resolve(import.meta.dir, './data');
const DB_DIR = process.env.DB_DIR || resolve(DATA_DIR, 'postgres-data');
const PG_PORT = parseInt(process.env.PG_PORT || '5432', 10);
const PG_USER = process.env.PG_USER || 'venom';
const PG_PASSWORD = process.env.PG_PASSWORD || 'venom';
const PG_DB = process.env.PG_DB || 'naagmoney';

async function probe(): Promise<boolean> {
  try {
    const socket = await Bun.connect({
      hostname: '127.0.0.1',
      port: PG_PORT,
      socket: { data: () => {} },
    });
    socket.end();
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (await probe()) {
    console.log('[db] postgres already listening — skipping init');
    process.exit(0);
  }
  mkdirSync(DB_DIR, { recursive: true });
  const firstBoot = !existsSync(resolve(DB_DIR, 'PG_VERSION'));
  const pg = new EmbeddedPostgres({
    databaseDir: DB_DIR,
    user: PG_USER,
    password: PG_PASSWORD,
    port: PG_PORT,
    persistent: true,
    initdbFlags: ['-E', 'UTF8', '--locale=C'],
  });
  if (firstBoot) {
    await pg.initialise();
    console.log('[db] cluster initialised');
  }
  await pg.start();
  if (firstBoot) {
    await pg.createDatabase(PG_DB);
  }
  console.log(`[db] postgres ready on :${PG_PORT} (data: ${DB_DIR})`);
  // keep process alive — pg runs inside this process
  setInterval(() => {}, 1 << 30);
}

main().catch((err) => {
  console.error('[db] fatal:', err);
  process.exit(1);
});
