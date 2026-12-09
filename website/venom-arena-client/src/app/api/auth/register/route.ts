import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { Prisma } from '@prisma/client';
import {
  signSession,
  setSessionCookie,
  hashPassword,
  generateUniqueUserTag,
} from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';
import { toProfile, encodeSkins, generateReferralCode } from '@/lib/player-helpers';
import { DEFAULT_UNLOCKED_SKINS } from '@/lib/constants';
import { REGISTERED_STARTER_CHIPS, regionOf } from '@/lib/game-config';
import { rateLimit } from '@/lib/api-helpers';
import { detectCountry } from '@/lib/geoip';
import { COUNTRIES } from '@/lib/game-config';
import { containsBannedWords } from '@/lib/profanity';

export async function POST(req: NextRequest) {
  try {
    // Rate limit: max 10 per 15 min per IP
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const rl = rateLimit(`register:${ip}`, 10, 15 * 60 * 1000);
    if (rl) return rl;
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').toLowerCase().trim();
    const password = String(body.password || '');
    const name = String(body.name || '').trim().slice(0, 20);
    const pin = String(body.pin || '').trim();
    // Referral code: use the body value if provided, otherwise fall back to
    // the va_referral cookie (set when user visited ?ref=CODE).
    const refCookie = req.cookies.get('va_referral')?.value?.trim().toUpperCase() || '';
    const referralCodeInput = (String(body.referralCode || '').trim().toUpperCase() || refCookie);
    const clientCountry = String(body.country || '').trim();

    // P0-AGE-GATE: server-side enforcement of the 13+ / Terms acceptance.
    // The client (RegisterForm) renders two required checkboxes and
    // disables the submit button until both are checked, but a malicious
    // client can simply POST without those fields. Rejecting here means
    // no account is created without an affirmative age + Terms signal —
    // required for App Store 4.8, Play Families policy, and GDPR Art. 8.
    if (body.ageConfirmed !== true || body.termsAccepted !== true) {
      return NextResponse.json(
        { error: 'Please confirm your age and accept the Terms to continue.', code: 'AGE_GATE_REQUIRED' },
        { status: 400 },
      );
    }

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
    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Display name must be at least 2 characters.' }, { status: 400 });
    }
    if (containsBannedWords(name)) {
      return NextResponse.json({ error: 'Display name contains inappropriate language.' }, { status: 400 });
    }
    if (pin && !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: 'Security PIN must be 6 digits.' }, { status: 400 });
    }

    const existing = await db.player.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: 'If this email is not already registered, you can create an account. If you already have an account, please log in.' }, { status: 200 });
    }

    // Validate referral code if provided
    let referrerId: string | null = null;
    if (referralCodeInput) {
      const referrer = await db.player.findUnique({ where: { referralCode: referralCodeInput } });
      if (!referrer) {
        return NextResponse.json({ error: 'Invalid referral code.' }, { status: 400 });
      }
      referrerId = referrer.id;
    }

    // Country: use client-provided value if valid, otherwise auto-detect via GeoIP
    let country: string;
    if (clientCountry && clientCountry !== 'AUTO' && COUNTRIES.some(c => c.code === clientCountry)) {
      country = clientCountry;
    } else {
      country = await detectCountry(ip, req.headers);
      if (!country) country = 'US'; // fallback for registered users (they can change later)
    }

    // Compute region from country
    const region = regionOf(country);

    const passwordHash = await hashPassword(password);
    // Security (audit A3): store the security PIN as a bcrypt hash, never
    // plaintext — change-pin and forgot-password compare with bcrypt.compare.
    const securityPinHash = pin ? await hashPassword(pin) : null;
    const userTag = await generateUniqueUserTag();
    const referralCode = generateReferralCode();

    const player = await db.player.create({
      data: {
        email,
        passwordHash,
        securityPin: securityPinHash,
        userTag,
        name,
        country,
        region,
        unlockedSkins: encodeSkins(DEFAULT_UNLOCKED_SKINS),
        bankedChips: REGISTERED_STARTER_CHIPS,
        totalEarned: REGISTERED_STARTER_CHIPS,
        emailVerified: false,
        referralCode,
      },
    });

    // Link referral if code was provided
    if (referrerId) {
      await db.referral.create({
        data: {
          referrerId,
          referredId: player.id,
          status: 'pending',
        },
      });
    }

    const token = await signSession({
      playerId: player.id,
      userTag: player.userTag,
      role: 'player',
    });
    await setSessionCookie(token);

    // Audit SEC-03 fix: issue the CSRF token alongside the session.
    const csrfToken = generateCsrfToken();
    await setCsrfCookie(csrfToken);

    return NextResponse.json({ player: toProfile(player), csrfToken });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ error: 'If this email is not already registered, you can create an account. If you already have an account, please log in.' }, { status: 200 });
    }
    console.error('[auth/register] error', e);
    return NextResponse.json({ error: 'Registration failed. Please try again.' }, { status: 500 });
  }
}
