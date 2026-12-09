import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { db } from '@/lib/db';
import { getSession, verifySession, COOKIE_NAME } from '@/lib/auth';
import { toProfile, ensureReferralCode } from '@/lib/player-helpers';

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      // Check if the session was invalidated by a takeover (another device
      // logged in → tokenVersion bumped). If the cookie is still present +
      // lastTakeoverAt is recent, return takenOver: true so the auth-provider
      // can show a friendly "logged in elsewhere" message (not a silent kick).
      try {
        const token = (await cookies()).get(COOKIE_NAME)?.value;
        if (token) {
          const oldPayload = verifySession(token); // verifies JWT signature/exp only
          if (oldPayload?.playerId) {
            const p = await db.player.findUnique({
              where: { id: oldPayload.playerId },
              select: { lastTakeoverAt: true, tokenVersion: true },
            });
            const recentTakeover =
              p?.lastTakeoverAt &&
              Date.now() - p.lastTakeoverAt.getTime() < 5 * 60 * 1000 &&
              oldPayload.tokenVersion !== p.tokenVersion;
            if (recentTakeover) {
              return NextResponse.json({ player: null, takenOver: true });
            }
          }
        }
      } catch {
        /* cookie parse failure — fall through to null */
      }
      return NextResponse.json({ player: null });
    }
    let player = await db.player.findUnique({ where: { id: session.playerId } });
    if (!player) {
      return NextResponse.json({ player: null });
    }
    if (player.banned) {
      return NextResponse.json({ error: 'banned' }, { status: 403 });
    }

    // Auto-generate referral code for existing users who don't have one
    if (!player.referralCode) {
      await ensureReferralCode(player.id);
      const refreshed = await db.player.findUnique({ where: { id: session.playerId } });
      if (!refreshed) return NextResponse.json({ player: null }, { status: 500 });
      player = refreshed;
    }

    return NextResponse.json({ player: toProfile(player) });
  } catch (e) {
    console.error('[auth/me] error', e);
    return NextResponse.json({ player: null }, { status: 500 });
  }
}