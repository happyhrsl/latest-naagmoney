#!/usr/bin/env bun
// ============================================================================
// dev-postgres.ts — user-space PostgreSQL for local development.
//
// Production runs PostgreSQL via docker-compose (see DEPLOY.md). This script
// gives the dev sandbox the SAME engine using embedded-postgres prebuilt
// binaries — no root, no docker, no system packages.
//
//   bun scripts/dev-postgres.ts            # start (idempotent, daemonizes)
//   bun scripts/dev-postgres.ts --status   # probe only
//
// Defaults (override via env): DB_DIR, PG_PORT, PG_USER, PG_PASSWORD, PG_DB
// The datasource URL these produce must match DATABASE_URL in .env:
//   postgresql://venom:venom@127.0.0.1:5432/naagmoney?schema=public
// ============================================================================

import { existsSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import EmbeddedPostgres from 'embedded-postgres';

const DB_DIR = process.env.DB_DIR || resolve(import.meta.dir, '../db/postgres-data');
const PG_PORT = parseInt(process.env.PG_PORT || '5432', 10);
const PG_USER = process.env.PG_USER || 'venom';
const PG_PASSWORD = process.env.PG_PASSWORD || 'venom';
const PG_DB = process.env.PG_DB || 'naagmoney';

async function probe(): Promise<boolean> {
  // Raw TCP probe — postgres doesn't speak HTTP, so fetch is unreliable here.
  try {
    const socket = Bun.connect({
      hostname: '127.0.0.1',
      port: PG_PORT,
      socket: { data: () => {} },
    });
    await socket;
    socket.then((s) => s.end()).catch(() => {});
    return true; // connected → something owns the port
  } catch {
    return false; // connection refused → port free
  }
}

async function main() {
  if (await probe()) {
    console.log(`[dev-postgres] Something is already listening on :${PG_PORT} — assuming postgres is up.`);
    process.exit(0);
  }

  mkdirSync(DB_DIR, { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir: DB_DIR,
    user: PG_USER,
    password: PG_PASSWORD,
    port: PG_PORT,
    persistent: true, // keep the data dir across runs
    initdbFlags: ['-E', 'UTF8', '--locale=C'],
  });

  // initialise() populates the data dir — only needed (and only valid) once.
  if (!existsSync(`${DB_DIR}/PG_VERSION`)) {
    await pg.initialise();
    console.log('[dev-postgres] cluster initialised');
  }
  try {
    await pg.start();
    console.log(`[dev-postgres] postgres ready on :${PG_PORT} (data: ${DB_DIR})`);
  } catch (e) {
    // start() throws if the server is already running — treat as success.
    console.log(`[dev-postgres] start() reported: ${e} — continuing (likely already up).`);
    process.exit(0);
  }

  // Create the app database if missing (idempotent).
  try {
    await pg.createDatabase(PG_DB);
    console.log(`[dev-postgres] created database "${PG_DB}"`);
  } catch {
    /* already exists */
  }

  // Keep the process alive as the daemon's parent. embedded-postgres keeps
  // the child attached; exiting would kill the server.
  setInterval(() => {}, 60_000);
}

main().catch((e) => {
  console.error('[dev-postgres] FATAL', e);
  process.exit(1);
});
