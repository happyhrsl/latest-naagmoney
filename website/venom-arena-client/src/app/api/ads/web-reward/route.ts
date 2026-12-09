import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { playerActionLimit } from '@/lib/api-helpers';
import { JOIN_AD_WINDOW_MS } from '@/lib/game-config';
import { webRewardedConfigured } from '@/lib/ads-web-config';

const SESSION_TTL_MS = 10 * 60 * 1000; // matches the nonce TTL in /api/ads/session
const MIN_VIEW_MS = 5_000; // a rewarded video always runs ≥5s — instant claims are rejected

// POST /api/ads/web-reward — server-side credit for a REAL web rewarded ad.
//
// Web (AdSense H5 Games / Ad Placement API) has no AdMob-style signed SSV
// callback, so the web trust chain is:
//   1. server-issued single-use nonce  (POST /api/ads/session, purpose='join')
//   2. reward event fired by Google's in-page SDK (window.adBreak adViewed)
//   3. THIS route: binds the nonce to the calling player, enforces single-use,
//      a 10-minute TTL, and a minimum view time, then unlocks the join window.
// This is deliberately weaker than the native AdMob ECDSA SSV path and only
// ever unlocks the virtual-chips join window — it can never mint chips.
//
// Body: { nonce: string }
// 200 → { credited: true, purpose:'join', unlockUntil, windowMs }
export async function POST(req: NextRequest) {
  if (!webRewardedConfigured()) {
    return NextResponse.json({ error: 'Not found.' }, { status: 403 });
  }

  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const rl = playerActionLimit(session.playerId, 'ads-web-reward', 10, 60_000);
  if (rl) return rl;

  const body = await req.json().catch(() => ({}));
  const nonce = typeof body?.nonce === 'string' ? body.nonce : '';
  if (nonce.length < 16 || nonce.length > 64) {
    return NextResponse.json({ error: 'Invalid ad session.' }, { status: 400 });
  }

  const result = await db.$transaction(async (tx) => {
    const row = await tx.adRewardSession.findUnique({ where: { nonce } });
    if (!row || row.playerId !== session.playerId) return 'unknown_session' as const;
    if (row.purpose !== 'join') return 'wrong_purpose' as const;
    const age = Date.now() - row.createdAt.getTime();
    if (age > SESSION_TTL_MS) return 'expired' as const;
    if (age < MIN_VIEW_MS) return 'too_fast' as const;

    // Single-use claim — replays and concurrent calls no-op here.
    // platform='web' is forced server-side: this route is only reachable from
    // the AdSense Ad Placement API flow, so the platform is authoritative here
    // even if the nonce was issued before platform tracking (or mislabeled).
    const claimed = await tx.adRewardSession.updateMany({
      where: { id: row.id, consumed: false },
      data: { consumed: true, consumedAt: new Date(), platform: 'web' },
    });
    if (claimed.count !== 1) return 'already_used' as const;

    await tx.player.update({
      where: { id: row.playerId },
      data: { adUnlockUntil: new Date(Date.now() + JOIN_AD_WINDOW_MS) },
    });
    return 'unlocked' as const;
  });

  if (result !== 'unlocked') {
    return NextResponse.json({ error: `Ad reward rejected: ${result}.` }, { status: 409 });
  }

  const player = await db.player.findUnique({
    where: { id: session.playerId },
    select: { adUnlockUntil: true },
  });

  return NextResponse.json({
    credited: true,
    purpose: 'join',
    unlockUntil: player?.adUnlockUntil ?? null,
    windowMs: JOIN_AD_WINDOW_MS,
  });
}
