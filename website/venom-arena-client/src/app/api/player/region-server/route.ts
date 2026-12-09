import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { db } from '@/lib/db';
import { allocateGameServer } from '@/lib/fleet-allocator';

/**
 * GET /api/player/region-server
 *
 * Dynamic Fleet Matchmaker & Allocator:
 * Returns the optimal live game server endpoint for the authenticated player.
 * Dispatches to least-loaded registered fleet hosts, accounts for distributed session
 * locks for reconnection, and falls back gracefully to regional configs.
 */
export async function GET(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const player = await db.player.findUnique({
      where: { id: session.playerId },
      select: { id: true, region: true, country: true },
    });

    if (!player) {
      return NextResponse.json({ error: 'Player not found' }, { status: 404 });
    }

    const allocation = await allocateGameServer(player.id, player.region || 'DEFAULT');

    // LIVE-TEST FIX 2026-11-22: for the single-VPS static fallback, echo the
    // request's own host into wsUrl. The page can be served from BOTH
    // https://naagmoney.com and https://www.naagmoney.com; the static
    // fallback hardcodes NEXT_PUBLIC_APP_URL (apex), so a www user got a
    // cross-host WS URL. Harmless once the game server accepts both origins,
    // but same-host keeps the Origin check exact-matched end to end.
    // Fleet-registered servers (own public endpoints) are NOT rewritten.
    const reqHost = req.headers.get('host');
    if (reqHost && allocation.wsUrl && allocation.serverId?.startsWith('static-')) {
      try {
        const u = new URL(allocation.wsUrl);
        if (u.hostname !== reqHost.toLowerCase()) {
          u.hostname = reqHost.toLowerCase();
          allocation.wsUrl = u.toString();
        }
      } catch { /* keep original wsUrl */ }
    }

    return NextResponse.json({
      region: allocation.region,
      regionName: allocation.regionName,
      country: player.country,
      server: {
        serverId: allocation.serverId,
        host: allocation.host,
        port: allocation.port,
        wsUrl: allocation.wsUrl,
        tls: allocation.tls,
      },
      reconnect: allocation.reconnect || false,
    });
  } catch (e) {
    console.error('[region-server] allocation error', e);
    return NextResponse.json({ error: 'Failed to allocate region server' }, { status: 500 });
  }
}
