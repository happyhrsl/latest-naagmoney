import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { Prisma } from '@prisma/client';
import { getSession, signSession, setSessionCookie, hashPassword } from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';
import { toProfile } from '@/lib/player-helpers';
import { REGISTERED_STARTER_CHIPS } from '@/lib/game-config';

/**
 * POST /api/auth/upgrade
 *
 * Upgrades a guest account to a registered account.
 * Preserves ALL existing progress (chips, stats, cosmetics, friends, etc.)
 *
 * Body: { name, email, password, pin?, referralCode? }
 *
 * Rules & Guide Section 0:
 *   "Guest accounts can upgrade to registered later (in Profile panel).
 *    All progress carries over when upgrading."
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').toLowerCase().trim();
    const password = String(body.password || '');
    const name = String(body.name || '').trim().slice(0, 20);
    const pin = String(body.pin || '').trim();
    const referralCodeInput = String(body.referralCode || '').trim().toUpperCase();

    // Validate inputs
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Valid email is required.' }, { status: 400 });
    }

    // Block disposable email domains
    const domain = email.split('@')[1]?.toLowerCase() || '';
    const DISPOSABLE_DOMAINS = [
      'mailinator.com','guerrillamail.com','tempmail.com','throwaway.email',
      'yopmail.com','sharklasers.com','guerrillamailblock.com','grr.la',
      'dispostable.com','maildrop.cc','mailnesia.com','tempail.com',
      'fakeinbox.com','trashmail.com','tempinbox.com','mohmal.com',
      'burpcollaborator.net','10minutemail.com','tempmail.io','burnermail.io',
    ];
    if (DISPOSABLE_DOMAINS.some(d => domain === d || domain.endsWith('.' + d))) {
      return NextResponse.json({ error: 'Disposable/temporary email addresses are not allowed. Please use a real email.' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ error: 'Display name is required.' }, { status: 400 });
    }
    if (pin && !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: 'Security PIN must be 6 digits.' }, { status: 400 });
    }

    // Check this player exists
    const player = await db.player.findUnique({ where: { id: session.playerId } });
    if (!player) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }

    // Only guests can upgrade (identified by null email)
    if (player.email) {
      return NextResponse.json({ error: 'This account is already registered.' }, { status: 400 });
    }

    // Check if email is already taken
    const existing = await db.player.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: 'If this email is not already registered, you can link it. If it is already in use, log in to that account instead.' }, { status: 200 });
    }

    // Validate referral code if provided
    let referrerId: string | null = null;
    if (referralCodeInput) {
      const referrer = await db.player.findUnique({ where: { referralCode: referralCodeInput } });
      if (!referrer) {
        return NextResponse.json({ error: 'Invalid referral code.' }, { status: 400 });
      }
      // Can't refer yourself
      if (referrer.id === session.playerId) {
        return NextResponse.json({ error: 'You cannot use your own referral code.' }, { status: 400 });
      }
      referrerId = referrer.id;
    }

    // Upgrade: set email, password, name, PIN — keep everything else
    // Grant chip bonus so total = REGISTERED_STARTER_CHIPS (they had 150 as guest = same)
    const passwordHash = await hashPassword(password);
    // Security (audit A3): hash the security PIN (plaintext broke PIN change
    // and PIN-based password recovery, which compare via bcrypt).
    const securityPinHash = pin ? await hashPassword(pin) : null;
    const currentChips = player.bankedChips || 0;
    const chipBonus = Math.max(0, REGISTERED_STARTER_CHIPS - currentChips);
    const upgraded = await db.player.update({
      where: { id: session.playerId },
      data: {
        email,
        passwordHash,
        name,
        securityPin: securityPinHash,
        emailVerified: false,
        ...(chipBonus > 0 ? { bankedChips: { increment: chipBonus }, totalEarned: { increment: chipBonus } } : {}),
      },
    });

    // Link referral if code was provided
    if (referrerId) {
      await db.referral.create({
        data: {
          referrerId,
          referredId: session.playerId,
          status: 'pending',
        },
      });
    }

    // ANTI-ABUSE FIX: check if the player (who was a guest) already has a
    // pending referral from when they first joined as a guest. If they've
    // already played 5+ matches, activate the referral NOW (since they just
    // registered by upgrading). This closes the loop: guest plays 5 matches
    // → referral stays pending → guest upgrades to registered → referral
    // activates → both players get 2,500 chips.
    const { REFERRAL_MATCH_THRESHOLD, REFERRAL_REWARD } = await import('@/lib/game-config');
    const existingReferral = await db.referral.findUnique({
      where: { referredId: session.playerId },
    });
    if (existingReferral && existingReferral.status === 'pending' && existingReferral.matchesPlayed >= REFERRAL_MATCH_THRESHOLD) {
      const claimed = await db.referral.updateMany({
        where: { id: existingReferral.id, status: 'pending' },
        data: { status: 'claimed', reward: REFERRAL_REWARD },
      });
      if (claimed.count === 1) {
        // Credit both players + create ledger entries
        const referredPlayer = await db.player.update({
          where: { id: session.playerId },
          data: { bankedChips: { increment: REFERRAL_REWARD }, totalEarned: { increment: REFERRAL_REWARD } },
          select: { bankedChips: true },
        });
        const referrerPlayer = await db.player.update({
          where: { id: existingReferral.referrerId },
          data: { bankedChips: { increment: REFERRAL_REWARD }, totalEarned: { increment: REFERRAL_REWARD } },
          select: { bankedChips: true },
        });
        await db.transactionLedger.create({
          data: {
            playerId: session.playerId,
            type: 'REFERRAL_REWARD',
            amount: REFERRAL_REWARD,
            balanceAfter: referredPlayer.bankedChips,
            reason: 'referral_reward',
            referenceId: existingReferral.id,
            createdAt: new Date(),
          },
        });
        await db.transactionLedger.create({
          data: {
            playerId: existingReferral.referrerId,
            type: 'REFERRAL_REWARD',
            amount: REFERRAL_REWARD,
            balanceAfter: referrerPlayer.bankedChips,
            reason: 'referral_reward',
            referenceId: existingReferral.id,
            createdAt: new Date(),
          },
        });
      }
    }

    // Issue a fresh session token
    const token = await signSession({
      playerId: upgraded.id,
      userTag: upgraded.userTag,
      role: upgraded.role as 'player' | 'admin',
    });
    await setSessionCookie(token);

    // Audit SEC-03 fix: rotate the CSRF token so the new session is
    // independently protected (the old guest token would still work, but
    // rotating is cheap and reduces token-reuse surface area).
    const csrfToken = generateCsrfToken();
    await setCsrfCookie(csrfToken);

    return NextResponse.json({ player: toProfile(upgraded), csrfToken });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ error: 'If this email is not already registered, you can link it. If it is already in use, log in to that account instead.' }, { status: 200 });
    }
    console.error('[auth/upgrade] error', e);
    return NextResponse.json({ error: 'Upgrade failed. Please try again.' }, { status: 500 });
  }
}
