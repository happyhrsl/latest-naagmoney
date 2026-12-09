import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyInternalSecret } from '@/lib/api-helpers';

// GET /api/auth/check-banned?playerId=<id>
// P1-SESSION-SECURITY PART A: lightweight per-connection periodic re-check
// called by the game server's `startBannedRecheck` interval (default every
// 60s per live WS connection). Returns `{ banned: boolean, tokenVersion:
// number }` after a single-column SELECT on Player by primary key.
//
// Why a dedicated endpoint (instead of reusing /api/match/verify):
//   /api/match/verify re-resolves the full spawn-safe profile (cosmetic lookups,
//   custom-skin JSON parse, rarity derivation) on every call — that's ~5-10×
//   the cost of this single primary-key SELECT. At 500 concurrent players the
//   banned re-check fires ~8 times/sec total; the dedicated route keeps each
//   call O(1) on the DB and skips all the post-processing.
//
// Auth: this is an INTERNAL endpoint (called only by the game server with the
// x-internal-secret header). It is NOT callable from the browser — the same
// INTERNAL_SECRET gate as /api/match/verify. A leaked secret could read the
// banned flag of any playerId (read-only, low-sensitivity), but a leaked
// secret already lets an attacker forge match results (much worse), so the
// threat surface is not expanded.
//
// Caching: the caller (game-server startBannedRecheck) only fires the
// interval every 60s per connection — that IS the cache. No additional
// memoization layer is needed here (one HTTP round-trip per interval per
// connection is the design point).
export async function GET(req: NextRequest) {
  try {
    if (!verifyInternalSecret(req)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const playerId = req.nextUrl.searchParams.get('playerId') || '';
    if (!playerId) {
      return NextResponse.json({ error: 'Missing playerId' }, { status: 400 });
    }

    // Single-column primary-key SELECT. tokenVersion is included so the
    // caller can also detect a mid-session password change / forced logout
    // (tokenVersion mismatch → kick, same as match/verify's WS-open check).
    // Currently the game server only consumes `banned`, but tokenVersion is
    // surfaced for a future tightening of the kick policy without a second
    // round-trip.
    const player = await db.player.findUnique({
      where: { id: playerId },
      select: { banned: true, tokenVersion: true },
    });

    if (!player) {
      // Player deleted mid-session — treat as banned so the game server kicks
      // the stale connection (deleting a player's row while they have an
      // active WS would otherwise leave a ghost snake).
      return NextResponse.json({ banned: true, tokenVersion: 0, notFound: true });
    }

    return NextResponse.json({
      banned: player.banned === true,
      tokenVersion: player.tokenVersion,
    });
  } catch (e) {
    console.error('[check-banned] error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
