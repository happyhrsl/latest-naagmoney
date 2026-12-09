import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  signSession,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';
import { toProfile } from '@/lib/player-helpers';
import { rateLimit } from '@/lib/api-helpers';

const SESSION_REMEMBER_DAYS = 30;
const SESSION_DEFAULT_DAYS = 7;

export async function POST(req: NextRequest) {
  try {
    // Rate limit: max 10 per 15 min per IP (bypassed in test mode or when
    // RATE_LIMIT_DISABLED=true or x-internal-secret header is present).
    // RATE_LIMIT_DISABLED is for automated load-test scripts that need to
    // simulate many logins without triggering IP throttling.
    const hasInternalSecret = req.headers.get('x-internal-secret') === process.env.INTERNAL_SECRET;
    if (process.env.LOAD_TEST_MODE !== 'true' &&
        process.env.RATE_LIMIT_DISABLED !== 'true' &&
        !hasInternalSecret &&
        process.env.NODE_ENV !== 'test') {
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const rl = rateLimit(`login:${ip}`, 10, 15 * 60 * 1000);
      if (rl) return rl;
    }
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').toLowerCase().trim();
    const password = String(body.password || '');
    const remember = Boolean(body.remember);

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const player = await db.player.findUnique({ where: { email } });
    if (!player || !player.passwordHash) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }
    if (player.banned) {
      return NextResponse.json({ error: 'This account has been banned.' }, { status: 403 });
    }

    const ok = await verifyPassword(password, player.passwordHash);
    if (!ok) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    // Concurrent-login prevention (issues 3+4): if the account has an ACTIVE
    // session (lastSeenAt within 5 min — the other device is using it), ask
    // the user to confirm takeover BEFORE invalidating that session. This
    // replaces the old silent-401 behavior with a friendly "take over?" prompt.
    // forceTakeover=true means the user confirmed → proceed (bump tokenVersion
    // → the old session is invalidated → the other device gets a friendly
    // "logged in elsewhere" message on its next /api/auth/me).
    const ACTIVE_SESSION_MS = 5 * 60 * 1000; // 5 min
    const forceTakeover = body.forceTakeover === true;
    const hasActiveSession =
      player.lastSeenAt && (Date.now() - player.lastSeenAt.getTime() < ACTIVE_SESSION_MS);

    if (hasActiveSession && !forceTakeover) {
      return NextResponse.json({
        confirmTakeover: true,
        message: 'This account is already logged in on another device. Taking over will log out the other device.',
      });
    }

    // Bump tokenVersion (invalidates any prior session on the account) +
    // record the takeover time (for the friendly "logged in elsewhere" message
    // on the other device's next /api/auth/me call).
    await db.player.update({
      where: { id: player.id },
      data: {
        tokenVersion: { increment: 1 },
        lastTakeoverAt: new Date(),
        lastSeenAt: new Date(),
      },
    });

    const sessionDays = remember ? SESSION_REMEMBER_DAYS : SESSION_DEFAULT_DAYS;
    const token = await signSession({
      playerId: player.id,
      userTag: player.userTag,
      role: player.role as 'player' | 'admin',
    }, `${sessionDays}d`);
    await setSessionCookie(token, sessionDays * 24 * 60 * 60);

    // Audit SEC-03 fix: issue the CSRF token alongside the session. The
    // cookie is httpOnly:false so the client JS can read it; the value is
    // also returned in the body for the immediate post-login mutating call.
    const csrfToken = generateCsrfToken();
    await setCsrfCookie(csrfToken);

    return NextResponse.json({ player: toProfile(player), csrfToken });
  } catch (e) {
    console.error('[auth/login] error', e);
    return NextResponse.json({ error: 'Login failed. Please try again.' }, { status: 500 });
  }
}
