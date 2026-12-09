import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  signSession,
  setSessionCookie,
  generateUniqueUserTag,
} from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';
import { toProfile, encodeSkins, generateReferralCode } from '@/lib/player-helpers';
import { DEFAULT_UNLOCKED_SKINS } from '@/lib/constants';
import { rateLimit } from '@/lib/api-helpers';
import { detectCountry } from '@/lib/geoip';
import { COUNTRIES, regionOf } from '@/lib/game-config';

export async function POST(req: NextRequest) {
  try {
    // Rate limit: max 10 per 15 min per IP (bypassed in dev/test mode so
    // multiple preview tabs can all play as guest without hitting the cap).
    if (process.env.LOAD_TEST_MODE !== 'true' &&
        process.env.RATE_LIMIT_DISABLED !== 'true' &&
        process.env.NODE_ENV !== 'test') {
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const rl = rateLimit(`guest:${ip}`, 10, 15 * 60 * 1000);
      if (rl) return rl;
    }
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || 'Guest').trim().slice(0, 20) || 'Guest';

    // P0-AGE-GATE: server-side enforcement — the GuestPlaySection client
    // requires the 13+ + Terms checkboxes before the button enables, but a
    // malicious client can POST without them. Rejecting here closes the
    // bypass on the easiest account-creation path (App Store 4.8 / Play
    // Families / GDPR Art. 8). Guest is the path most likely to be scripted.
    if (body.ageConfirmed !== true || body.termsAccepted !== true) {
      return NextResponse.json(
        { error: 'Please confirm your age and accept the Terms to continue.', code: 'AGE_GATE_REQUIRED' },
        { status: 400 },
      );
    }

    // Country: use client-provided value if valid, otherwise auto-detect via GeoIP
    let country: string;
    const clientCountry = String(body.country || '').trim();
    if (clientCountry && clientCountry !== 'AUTO' && COUNTRIES.some(c => c.code === clientCountry)) {
      country = clientCountry;
    } else {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      // GeoIP auto-detect (returns '' for private/localhost IPs)
      country = await detectCountry(ip, req.headers);
      // If GeoIP can't determine (localhost, no CF header, API failure), require manual selection
      if (!country) {
        return NextResponse.json(
          { error: 'Please select your country to continue.', code: 'COUNTRY_REQUIRED' },
          { status: 400 },
        );
      }
    }

    // Compute region from country
    const region = regionOf(country);

    const userTag = await generateUniqueUserTag();
    const referralCode = generateReferralCode();
    const player = await db.player.create({
      data: {
        email: null,
        passwordHash: null,
        userTag,
        name,
        country,
        region,
        unlockedSkins: encodeSkins(DEFAULT_UNLOCKED_SKINS),
        bankedChips: 150,
        totalEarned: 150,
        referralCode,
      },
    });

    const token = await signSession({
      playerId: player.id,
      userTag: player.userTag,
      role: 'player',
    });
    await setSessionCookie(token);

    // Audit SEC-03 fix: issue the CSRF token alongside the session.
    const csrfToken = generateCsrfToken();
    await setCsrfCookie(csrfToken);

    // REFERRAL: read the va_referral cookie (set when user visited ?ref=CODE)
    // and create a Referral record linking the referrer to this new guest.
    // Best-effort — duplicate referral or DB error shouldn't block guest login.
    const refCookie = req.cookies.get('va_referral')?.value;
    if (refCookie) {
      try {
        const referrer = await db.player.findUnique({
          where: { referralCode: refCookie.trim().toUpperCase() },
          select: { id: true },
        });
        if (referrer && referrer.id !== player.id) {
          await db.referral.create({
            data: {
              referrerId: referrer.id,
              referredId: player.id,
              status: 'pending',
            },
          });
        }
      } catch {
        // best-effort — don't block guest login
      }
    }

    return NextResponse.json({ player: toProfile(player), csrfToken });
  } catch (e) {
    console.error('[auth/guest] error', e);
    return NextResponse.json({ error: 'Guest login failed.' }, { status: 500 });
  }
}
