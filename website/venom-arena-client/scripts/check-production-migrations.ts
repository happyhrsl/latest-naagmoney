#!/usr/bin/env bun
/**
 * Production migration preflight.
 *
 * This intentionally FAILS while no Prisma migration history exists. It is
 * a release safety gate, not a migration generator: schema changes must be
 * generated/reviewed against a disposable PostgreSQL database first.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dir, '..');
const migrationsDir = join(root, 'prisma', 'migrations');
const schemaPath = join(root, 'prisma', 'schema.prisma');

if (!existsSync(schemaPath)) {
  console.error('MIGRATION PREFLIGHT: FAIL — prisma/schema.prisma is missing.');
  process.exit(1);
}

if (!existsSync(migrationsDir)) {
  console.error('MIGRATION PREFLIGHT: FAIL — prisma/migrations does not exist.');
  console.error('Create and review a real baseline migration before production rollout.');
  process.exit(1);
}

const migrations = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (migrations.length === 0) {
  console.error('MIGRATION PREFLIGHT: FAIL — prisma/migrations is empty.');
  process.exit(1);
}

const invalid = migrations.filter((name) => !/^\d{14}_[A-Za-z0-9_-]+$/.test(name));
if (invalid.length) {
  console.error('MIGRATION PREFLIGHT: FAIL — invalid migration directory names:');
  invalid.forEach((name) => console.error(`- ${name}`));
  process.exit(1);
}

const missingSql = migrations.filter((name) => {
  const sql = join(migrationsDir, name, 'migration.sql');
  return !existsSync(sql) || readFileSync(sql, 'utf8').trim().length === 0;
});

if (missingSql.length) {
  console.error('MIGRATION PREFLIGHT: FAIL — migrations missing non-empty migration.sql:');
  missingSql.forEach((name) => console.error(`- ${name}`));
  process.exit(1);
}

console.log('MIGRATION PREFLIGHT: PASS');
console.log(`- Migration directories: ${migrations.length}`);
console.log(`- Latest migration: ${migrations[migrations.length - 1]}`);
