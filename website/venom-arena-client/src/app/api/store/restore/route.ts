import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';

// GET /api/store/restore
// Apple App Store Guideline 3.1.1 requires a "Restore Purchases" mechanism
// for non-consumable IAP. Time Passes grant a time-limited ad-free entitlement
// tracked server-side (Player.adFreeUntil). When a user reinstalls the app or
// switches devices, this endpoint re-fetches their active entitlements so the
// client UI reflects the correct state without re-prompting the store.
//
// This does NOT re-charge the user or re-verify receipts — it simply returns
// the current server-side entitlement state (which was set by /store/verify-pass
// at the time of original purchase). The receipt verification happens once at
// purchase time; restoration is a read of the existing DB state.
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const player = await db.player.findUnique({
      where: { id: session.playerId },
      select: {
        adFreeUntil: true,
        hasElitePass: true,
        passClaimedFree: true,
        passClaimedElite: true,
        bankedChips: true,
        tickets: true,
      },
    });

    if (!player) {
      return NextResponse.json({ error: 'Player not found.' }, { status: 404 });
    }

    const now = new Date();
    const hasActiveTimePass = player.adFreeUntil ? player.adFreeUntil > now : false;

    return NextResponse.json({
      ok: true,
      restored: true,
      entitlements: {
        adFreeUntil: player.adFreeUntil?.toISOString() ?? null,
        hasActiveTimePass,
        hasElitePass: player.hasElitePass,
        bankedChips: player.bankedChips,
        tickets: player.tickets,
      },
    });
  } catch (e) {
    console.error('[store/restore] error', e);
    return NextResponse.json({ error: 'Failed to restore purchases.' }, { status: 500 });
  }
}
