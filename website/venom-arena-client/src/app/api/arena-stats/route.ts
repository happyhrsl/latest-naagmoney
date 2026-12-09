import { NextResponse } from 'next/server';
import { ALL_ARENAS, VALID_REGIONS, gameServerBaseUrl } from '@/lib/game-config';
import { ONLINE_ARENA_PLAYER_CAP } from '@/lib/snake/config';

// GET /api/arena-stats
// Returns live player counts per arena (proxied from game-server /stats endpoint).
// maxPlayers = ONLINE_ARENA_PLAYER_CAP (500, Task 38) — alive real players + bots.
// The game server keys arenas by REGIONAL room id ("tier-1:SA", "tier-1:NA", ...),
// so we AGGREGATE every "<tierId>:<region>" room into its parent tier entry.
// players = real connected players only (bots are never counted).
// Falls back to players=0 if game server unreachable.
//
// Task 43: each tier also carries a per-region breakdown so the lobby can show
// honest counts — "your regional server: 1/500" vs "all regions combined: 2/500".
export async function GET() {
  // Try to fetch live stats from the game server
  try {
    const res = await fetch(`${gameServerBaseUrl()}/stats`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = (await res.json()) as Record<
        string,
        { players?: number; realPlayers?: number; maxPlayers?: number }
      >;
      // Merge with ALL_ARENAS to ensure every arena has an entry
      const merged: Record<
        string,
        {
          players: number;
          maxPlayers: number;
          regions: Record<string, number>;
          shards: Record<string, { players: number; maxPlayers: number }>;
        }
      > = {};
      for (const arena of ALL_ARENAS) {
        let players = 0;
        const regions: Record<string, number> = {};
        const shards: Record<string, { players: number; maxPlayers: number }> = {};
        for (const code of VALID_REGIONS) regions[code] = 0;
        for (const [key, live] of Object.entries(data)) {
          // Exact match (legacy non-regional ids) or regional sub-room match.
          // The ':' guard prevents tier-10:xx from matching tier-1.
          if (key === arena.id || key.startsWith(`${arena.id}:`)) {
            // FIX: use realPlayers (alive real players only) instead of
            // players (which includes dead/disconnected players still in
            // the arena's players Map during cleanup). This was causing
            // the arena selector to show "1 live" when no one was actually
            // in the arena — the stale playerCount hadn't been cleaned up yet.
            const n = live?.realPlayers ?? 0;
            const parts = key.split(':');
            // FIX: only count the PRIMARY arena (parts.length <= 2, i.e.
            // "tier-1" or "tier-1:NA") in the top-level player count and
            // per-region breakdown. Sibling shards (parts.length > 2, e.g.
            // "tier-1:NA:2") are counted SEPARATELY in the shards map so
            // the lobby shows the correct count for each arena individually.
            // The old code summed ALL arenas (primary + siblings) into the
            // top-level count, so the primary showed 3 when it really had 2.
            if (parts.length <= 2) {
              players += n;
              if (parts.length > 1) {
                const region = parts[1];
                if (region in regions) regions[region] += n;
              }
            }
            if (parts.length > 2) {
              shards[key] = {
                players: live?.realPlayers ?? 0,
                maxPlayers: live?.maxPlayers ?? ONLINE_ARENA_PLAYER_CAP,
              };
            }
          }
        }
        merged[arena.id] = {
          players,
          maxPlayers: ONLINE_ARENA_PLAYER_CAP,
          regions,
          shards,
        };
      }
      return NextResponse.json(merged);
    }
  } catch {
    // Game server unreachable — return static data
  }

  // Fallback: no game server connection
  const fallback: Record<
    string,
    {
      players: number;
      maxPlayers: number;
      regions: Record<string, number>;
      shards: Record<string, { players: number; maxPlayers: number }>;
    }
  > = {};
  for (const arena of ALL_ARENAS) {
    const regions: Record<string, number> = {};
    for (const code of VALID_REGIONS) regions[code] = 0;
    fallback[arena.id] = {
      players: 0,
      maxPlayers: ONLINE_ARENA_PLAYER_CAP,
      regions,
      shards: {},
    };
  }
  return NextResponse.json(fallback);
}
