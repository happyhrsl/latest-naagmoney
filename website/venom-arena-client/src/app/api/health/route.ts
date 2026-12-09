import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

/**
 * GET /api/health — deployment self-check (public, no sensitive data).
 *
 * PERFORMANCE: single DB round-trip — combines the connectivity check
 * (SELECT 1) and table existence check (pg_tables) into ONE query.
 */

const EXPECTED_TABLES = [
  'Player', 'PlayerMilestone', 'HallOfFameEntry', 'ChampionshipRegistration',
  'Clip', 'ClipUpvote', 'HourlyClaim', 'Challenge', 'Referral',
  'Friendship', 'Follow', 'Rival', 'Clan', 'ClanWar', 'ClanActivity',
  'MatchHistory', 'DailyClaim',
];

export async function GET() {
  const started = Date.now();
  try {
    // Single query: get ALL public table names, then filter in JS.
    // Can't use IN clause with $queryRaw (treats array as single string).
    const allTables = await db.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `;

    const existingSet = new Set(allTables.map((t) => t.tablename));
    const tables: Record<string, 'OK' | 'MISSING'> = {};
    const missing: string[] = [];

    for (const table of EXPECTED_TABLES) {
      if (existingSet.has(table)) {
        tables[table] = 'OK';
      } else {
        tables[table] = 'MISSING';
        missing.push(table);
      }
    }

    return NextResponse.json({
      ok: missing.length === 0,
      database: 'connected',
      latencyMs: Date.now() - started,
      tables,
      missingTables: missing,
      ...(missing.length > 0
        ? { action: 'Run: npx prisma db push (then restart venom-web AND venom-game)' }
        : {}),
      timestamp: new Date().toISOString(),
    });
  } catch (e) {
    console.error('[health] database unreachable', e);
    return NextResponse.json(
      { ok: false, database: 'unreachable', action: 'Check DATABASE_URL and that the PostgreSQL server is running/reachable.' },
      { status: 500 },
    );
  }
}
