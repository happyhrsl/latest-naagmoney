// Test setup — runs before all test files (via bunfig.toml preload).
// Sets the env vars required by the modules under test, WITHOUT touching the
// real dev database. Unit tests never query the DB; integration tests set
// their own DATABASE_URL.

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'venom-arena-test-jwt-secret-0123456789abcdef0123456789abcdef';

// Point Prisma at a throwaway URL so the db singleton (imported
// transitively via @/lib/auth -> @/lib/db) never touches the dev DB.
// Prisma connects lazily (on first query), so unit tests (no queries) never
// actually connect — this just prevents any accidental dev-DB writes.
// (Schema provider is postgresql; unit tests never open a connection, so a
// file: style URL is never validated here. Integration tests talk to the
// LIVE dev server instead of connecting themselves.)
if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('custom.db')) {
  process.env.DATABASE_URL = 'file::memory:';
}
