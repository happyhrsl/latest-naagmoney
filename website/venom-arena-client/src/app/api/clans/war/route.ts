import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { expireStaleWars } from '@/lib/clan-war-expiry';

// GET /api/clans/war?tag=XXX
// Returns the active war for a clan, or null if none.
// T50: requires a signed-in session — this was the only clan read reachable
// without auth (every other clan endpoint returns 401 when signed out).
// Audit SEC-09 fix: now also requires the caller to be a member of the
// queried clan (me.clanTag === tag) — previously any logged-in player could
// enumerate every clan's war activity, pot sizes, and scores for reconnaissance.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const tag = String(searchParams.get('tag') || '').toUpperCase().trim();

  if (!tag) {
    return NextResponse.json({ error: 'Missing tag parameter.' }, { status: 400 });
  }

  // SEC-09: membership check — only members can query their own clan's war.
  const me = await db.player.findUnique({
    where: { id: session.playerId },
    select: { clanTag: true },
  });
  if (!me || me.clanTag !== tag) {
    return NextResponse.json({ error: 'Forbidden — you can only view your own clan\'s war.' }, { status: 403 });
  }

  try {
    // SECOND-AUDIT #6: self-healing war view — expired wars (72h TTL) are
    // closed and both wagers refunded before the lookup, so a stale 'active'
    // war never blocks the clan UI forever.
    await expireStaleWars(db);

    const war = await db.clanWar.findFirst({
      where: {
        OR: [
          { declarerTag: tag, status: 'active' },
          { targetTag: tag, status: 'active' },
        ],
      },
      include: {
        declarer: { select: { name: true } },
        target: { select: { name: true } },
      },
    });

    if (!war) {
      return NextResponse.json({ war: null });
    }

    return NextResponse.json({
      war: {
        id: war.id,
        declarerTag: war.declarerTag,
        declarerName: war.declarer.name,
        targetTag: war.targetTag,
        targetName: war.target.name,
        wager: war.wager,
        declarerScore: war.declarerScore,
        targetScore: war.targetScore,
        totalPot: war.wager * 2,
        startedAt: war.startedAt.toISOString(),
      },
    });
  } catch (e) {
    console.error('[clans/war] error', e);
    return NextResponse.json({ error: 'Failed to fetch war.' }, { status: 500 });
  }
}
