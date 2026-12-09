import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';

// GET /api/admin/search-players?q=<query>&banned=true&limit=20
// Admin-only. Searches players by name or userTag (case-insensitive contains).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden: admin role required' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();
  const bannedParam = searchParams.get('banned');
  // Default limit raised from 20 to 100 so admins see all players without
  // needing to paginate. Cap raised from 50 to 500 to support large player
  // bases. The UI also supports offset-based pagination for very large bases.
  let limit = parseInt(searchParams.get('limit') || '100', 10);
  if (isNaN(limit) || limit < 1) limit = 100;
  if (limit > 500) limit = 500;
  const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);

  const whereClause: Record<string, unknown> = {};

  if (q) {
    // Case-insensitive search on name + userTag + email. Without mode: 'insensitive',
    // searching "bhushan" returns 0 results even though "Bhushan Utekar" exists —
    // because Postgres' default text search is case-sensitive. Also include email
    // so admins can search by email (useful for support tickets).
    whereClause.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { userTag: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
    ];
  }

  if (bannedParam === 'true') {
    whereClause.banned = true;
  } else if (bannedParam === 'false') {
    whereClause.banned = false;
  }

  const [players, total] = await Promise.all([
    db.player.findMany({
      where: whereClause,
      select: {
        id: true,
        userTag: true,
        name: true,
        country: true,
        avatar: true,
        role: true,
        banned: true,
        bankedChips: true,
        level: true,
        clanTag: true,
        clanRank: true,
        lastSeenAt: true,
        createdAt: true,
        // AUDIT auth-support fields (hashes are stripped below — never sent):
        email: true,
        emailVerified: true,
        oauthProvider: true,
        passwordHash: true,
        securityPin: true,
      },
      orderBy: { lastSeenAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    db.player.count({ where: whereClause }),
  ]);

  // Strip secret material — the admin UI only needs presence booleans.
  const safePlayers = players.map((p) => {
    const { passwordHash, securityPin, ...rest } = p;
    return {
      ...rest,
      hasPassword: !!passwordHash,
      hasPin: !!securityPin,
    };
  });

  return NextResponse.json({ players: safePlayers, total });
}
