import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { db } from '@/lib/db';
import { requireAuth, rateLimit } from '@/lib/api-helpers';
import { sendEmail, verificationEmailHtml } from '@/lib/email';

export async function POST() {
  const { session, error } = await requireAuth();
  if (error) return error;

  // Rate limit: 1 request per 60 seconds per player
  const rl = rateLimit(`send-verify:${session.playerId}`, 1, 60_000);
  if (rl) return rl;

  const player = await db.player.findUnique({
    where: { id: session.playerId },
    select: { email: true, emailVerified: true, name: true },
  });

  if (!player?.email) {
    return NextResponse.json({ error: 'No email on file.' }, { status: 400 });
  }

  if (player.emailVerified) {
    return NextResponse.json({ error: 'Email already verified.' }, { status: 400 });
  }

  // Generate a random 32-char hex token
  const token = randomBytes(16).toString('hex');

  // Delete any existing tokens for this email
  await db.verificationToken.deleteMany({ where: { email: player.email } });

  // Store new token with 24h expiry
  await db.verificationToken.create({
    data: {
      token,
      email: player.email,
      playerId: session.playerId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  // Build the verification URL. Uses the deployed base URL (APP_URL or
  // NEXTAUTH_URL) so the link works regardless of where the user opens it.
  const baseUrl = process.env.APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
  const verifyUrl = `${baseUrl}/verify-email?token=${token}`;

  // Actually send the email via Resend. If RESEND_API_KEY is not set,
  // sendEmail returns { ok: false, reason: 'not-configured' } — we return
  // a clear error so the user knows to ask the operator to wire the key.
  // Security: the token is NEVER returned in the API response — the only
  // way to verify is to click the link in the email (proof of ownership).
  const result = await sendEmail({
    to: player.email,
    subject: 'Verify your email — NaagMoney',
    html: verificationEmailHtml({ verifyUrl, playerName: player.name }),
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: 'Email service not configured. Contact support.' },
      { status: 503 },
    );
  }

  return NextResponse.json({ sent: true });
}

