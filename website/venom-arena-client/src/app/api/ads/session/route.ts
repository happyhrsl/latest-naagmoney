import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { playerActionLimit } from '@/lib/api-helpers';
import { JOIN_AD_WINDOW_MS } from '@/lib/game-config';
import { rewardedAdsAvailable } from '@/lib/ads';
import { webRewardedConfigured } from '@/lib/ads-web-config';

const SESSION_TTL_MS = 10 * 60 * 1000; // nonce lives 10 minutes

// GET /api/ads/session            → today's ad status (card counter)
// GET /api/ads/session?nonce=XXX  → poll a specific session { credited, purpose }
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const nonce = req.nextUrl.searchParams.get('nonce');

  if (nonce) {
    const row = await db.adRewardSession.findUnique({ where: { nonce } });
    // Only the owning player may poll a nonce.
    if (!row || row.playerId !== session.playerId) {
      return NextResponse.json({ error: 'Unknown ad session.' }, { status: 404 });
    }
    const base: Record<string, unknown> = {
      credited: row.consumed,
      purpose: row.purpose,
    };
    if (row.purpose === 'join' && row.consumed) {
      // Join-gate sessions unlock the window instead of crediting chips.
      const player = await db.player.findUnique({
        where: { id: session.playerId },
        select: { adUnlockUntil: true },
      });
      base.unlockUntil = player?.adUnlockUntil ?? null;
      base.windowMs = JOIN_AD_WINDOW_MS;
    }
    return NextResponse.json(base);
  }

  return NextResponse.json({
    adsAvailable: rewardedAdsAvailable(),
  });
}

// POST /api/ads/session → issue a one-time nonce bound to this player.
// The nonce travels inside the ad's SSV custom_data (<=64 bytes) and comes
// back signed by Google to /api/ads/ssv — that callback is the ONLY way
// chips are credited / the join window is unlocked for an ad.
//
// Body: { platform?: 'android' | 'ios' | 'web' } (default 'unknown')
//   All ad sessions now unlock the 10-min pre-join window (chips-ads retired).
//   platform → which ad surface the nonce will be shown on. Client-reported
//   (the server has no signal at issuance time), allowlist-validated, and
//   powers the desktop-vs-mobile revenue split in the admin dashboard.
const PLATFORMS = new Set(['android', 'ios', 'web']);
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rl = playerActionLimit(session.playerId, 'ads-session', 10, 60_000);
  if (rl) return rl;

  const body = await req.json().catch(() => ({}));
  const purpose = 'join';
  const platform = PLATFORMS.has(body?.platform) ? body.platform : 'unknown';

  // Nonces serve two real-ad surfaces: native (AdMob SSV) and desktop/web
  // (Ad Placement API reward → /api/ads/web-reward). At least one must be
  // configured; the mock path never issues nonces (it mints its own).
  if (!rewardedAdsAvailable() && !webRewardedConfigured()) {
    return NextResponse.json({ error: 'Rewarded ads are not available in this client.' }, { status: 403 });
  }

  const nonce = crypto.randomBytes(16).toString('hex'); // 32 chars — fits the 64-byte SSV custom_data cap
  await db.adRewardSession.create({
    data: { playerId: session.playerId, nonce, purpose, platform },
  });

  return NextResponse.json({
    nonce,
    expiresInMs: SESSION_TTL_MS,
  });
}
