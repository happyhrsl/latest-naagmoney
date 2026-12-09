import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { ensureReferralCode } from '@/lib/player-helpers';

// GET /api/player/referral — get referral code + list of referred players
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const referralCode = await ensureReferralCode(session.playerId);
    const player = await db.player.findUnique({ where: { id: session.playerId } });
    if (!player) return NextResponse.json({ error: 'Player not found.' }, { status: 404 });

    const [referrals, myReferral] = await Promise.all([
      db.referral.findMany({
        where: { referrerId: player.id },
        include: {
          referred: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      db.referral.findUnique({
        where: { referredId: player.id },
        include: {
          referrer: { select: { id: true, name: true, referralCode: true } },
        },
      }),
    ]);

    return NextResponse.json({
      referralCode: player.referralCode,
      hasReferrer: !!myReferral,
      referrerName: myReferral?.referrer.name ?? null,
      referrerCode: myReferral?.referrer.referralCode ?? null,
      referrals: referrals.map((r) => ({
        id: r.id,
        referredName: r.referred.name,
        status: r.status,
        matchesPlayed: r.matchesPlayed,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    console.error('[referral] GET error', e);
    return NextResponse.json({ error: 'Failed to load referral info.' }, { status: 500 });
  }
}

// POST /api/player/referral — REMOVED (audit T60).
//
// The locked spec + Rules (S00 & FAQ) promise: "a referral code can only be
// entered during registration, never added afterwards". The register route
// links the code while creating the account; this endpoint previously let any
// signed-in player attach a code AFTER the fact (an alt-account abuse vector
// that contradicted the documented rule — no UI ever called it). It now
// returns 410 Gone so the API matches the promise players read.
export async function POST() {
  return NextResponse.json(
    {
      error: 'Referral codes can only be entered during registration — they cannot be added afterwards.',
      code: 'referral_registration_only',
    },
    { status: 410 },
  );
}
