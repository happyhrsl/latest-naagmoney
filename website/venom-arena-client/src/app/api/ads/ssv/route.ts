import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { JOIN_AD_WINDOW_MS } from '@/lib/game-config';
import { verifySsvCallback } from '@/lib/ads-ssv';

const SESSION_TTL_MS = 10 * 60 * 1000;

// GET /api/ads/ssv — AdMob Server-Side Verification callback (Google → us).
//
// Google calls this URL (configured per ad unit in the AdMob console) right
// after a user earns the reward, with a cryptographically signed query string.
// We:
//   1. verify the ECDSA signature against Google's public verifier keys,
//   2. look up the AdRewardSession by the signed custom_data nonce,
//   3. claim the nonce (single-use) and unlock the 10-min pre-join window
//      (sets Player.adUnlockUntil). Chips-ads retired — no chip crediting.
//      Ads exist at exactly one surface (the pre-join gate), never mid-game.
//
// Google expects HTTP 200 and retries non-200 up to five times. We always
// answer 200 with a status body; retry storms only happen for genuine
// delivery problems, never for rejected/forged callbacks.
export async function GET(req: NextRequest) {
  // Keep the RAW query string — the signature covers it percent-encoded.
  const rawQuery = (new URL(req.url).search || '').replace(/^\?/, '');

  try {
    const { customData } = await verifySsvCallback(rawQuery);
    const nonce = customData;

    if (!nonce) {
      return NextResponse.json({ status: 'rejected', reason: 'missing custom_data' });
    }

    const result = await db.$transaction(async (tx) => {
      const row = await tx.adRewardSession.findUnique({ where: { nonce } });
      if (!row) return 'unknown_session' as const;
      if (Date.now() - row.createdAt.getTime() > SESSION_TTL_MS) return 'expired' as const;

      // Single-use claim — replays and concurrent callbacks no-op here.
      const claimed = await tx.adRewardSession.updateMany({
        where: { id: row.id, consumed: false },
        data: { consumed: true, consumedAt: new Date() },
      });
      if (claimed.count !== 1) return 'already_used' as const;

      // All rewarded ads unlock the 10-min join window. Chips-ads retired —
      // no chip crediting. Legacy 'chips'-purpose nonces also unlock (safe).
      await tx.player.update({
        where: { id: row.playerId },
        data: { adUnlockUntil: new Date(Date.now() + JOIN_AD_WINDOW_MS) },
      });
      return 'unlocked' as const;
    });

    return NextResponse.json({ status: result });
  } catch (e) {
    // Signature/verification failures: answer 200 so Google does not retry a
    // forged or malformed callback. Everything is logged for ops review.
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[ads/ssv] rejected callback:', msg, '\n[ads/ssv] raw query:', rawQuery);
    return NextResponse.json({ status: 'rejected', reason: 'verification_failed' });
  }
}
