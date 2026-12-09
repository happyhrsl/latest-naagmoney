import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/api-helpers';
import { REGION_SERVERS, VALID_REGIONS, ALL_ARENAS, gameServerBaseUrl } from '@/lib/game-config';

/**
 * GET /api/admin/monitor
 *
 * Aggregates live infrastructure metrics for the admin Monitor tab:
 *   - Web server health (inline — we're running)
 *   - Game server health + stats (fetches from game server :3001)
 *   - Database health (table counts + pending match results)
 *   - Regional server status (probes each region's /health)
 *   - Player activity (concurrent players, recent matches)
 */
export async function GET() {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const t0 = Date.now();

  // ── 1. Web server health (inline — we ARE the web server) ──────────────
  const webHealth = {
    status: 'online' as const,
    uptime: process.uptime(),
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    responseTimeMs: 0, // filled below
  };

  // ── 2. Game server health + stats ────────────────────────────────────────
  let gameServer: {
    status: 'online' | 'offline';
    arenas?: number;
    players?: number;
    stats?: Record<string, { players: number; maxPlayers: number }>;
    health?: unknown;
  } = { status: 'offline' as const };

  try {
    const [healthRes, statsRes] = await Promise.all([
      fetch(`${gameServerBaseUrl()}/health`, { signal: AbortSignal.timeout(2000) }),
      fetch(`${gameServerBaseUrl()}/stats`, { signal: AbortSignal.timeout(2000) }),
    ]);
    if (healthRes.ok && statsRes.ok) {
      const health = await healthRes.json();
      const stats = await statsRes.json();
      const arenaCount = Object.keys(stats).length;
      const totalPlayers = Object.values(stats).reduce(
        (sum: number, s: any) => sum + (s.players || 0),
        0,
      );
      gameServer = { status: 'online', arenas: arenaCount, players: totalPlayers, stats, health };
    }
  } catch {
    // Game server unreachable
  }

  // ── 3. Database health ──────────────────────────────────────────────────
  let dbHealth: {
    status: 'online' | 'offline';
    players?: number;
    pendingResults?: number;
    matchesToday?: number;
    extractionsToday?: number;
    deathsToday?: number;
    newPlayersToday?: number;
  } = { status: 'offline' };

  try {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [players, pendingResults, matchesToday, newPlayersToday] = await Promise.all([
      db.player.count(),
      db.pendingMatchResult.count({ where: { status: 'pending' } }),
      db.matchHistory.count({ where: { createdAt: { gte: oneDayAgo } } }),
      db.player.count({ where: { createdAt: { gte: oneDayAgo } } }),
    ]);
    const [extractionsToday, deathsToday] = await Promise.all([
      db.matchHistory.count({ where: { createdAt: { gte: oneDayAgo }, status: 'EXTRACTED' } }),
      db.matchHistory.count({ where: { createdAt: { gte: oneDayAgo }, status: 'COLLIDED' } }),
    ]);
    dbHealth = { status: 'online', players, pendingResults, matchesToday, extractionsToday, deathsToday, newPlayersToday };
  } catch {
    // DB unreachable
  }

  // ── 4. Regional server status ────────────────────────────────────────────
  const regions = await Promise.all(
    VALID_REGIONS.map(async (region) => {
      const rs = REGION_SERVERS[region];
      try {
        const res = await fetch(`http://${rs.host}:${rs.port}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        return { region, host: rs.host, port: rs.port, status: res.ok ? ('online' as const) : ('degraded' as const) };
      } catch {
        return { region, host: rs.host, port: rs.port, status: 'offline' as const };
      }
    }),
  );

  // ── 5. Active arenas (from game server stats) ───────────────────────────
  const activeArenas = gameServer.stats
    ? Object.entries(gameServer.stats)
        .filter(([, s]: [string, any]) => s.players > 0)
        .map(([arenaId, s]: [string, any]) => ({ arenaId, players: s.players, maxPlayers: s.maxPlayers }))
        .sort((a, b) => b.players - a.players)
    : [];

  webHealth.responseTimeMs = Date.now() - t0;

  return NextResponse.json({
    timestamp: Date.now(),
    web: webHealth,
    gameServer,
    database: dbHealth,
    regions,
    activeArenas,
    totalArenas: ALL_ARENAS.length,
  });
}
