import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { hashPassword, signSession, setSessionCookie } from '@/lib/auth';
import { createHash } from 'crypto';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const token = String(body.token || '');
    const newPassword = String(body.newPassword || '');

    if (!token) {
      return NextResponse.json({ error: 'Reset token is required.' }, { status: 400 });
    }
    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }

    // SECOND-AUDIT #10: the stored value is the SHA-256 hash of the emailed
    // token (see forgot-password/send) — compare against the hash.
    const tokenHash = createHash('sha256').update(token).digest('hex');

    // Find the player by reset token
    const player = await db.player.findFirst({
      where: {
        passwordResetToken: tokenHash,
        passwordResetExpires: { gt: new Date() },
      },
    });

    if (!player) {
      return NextResponse.json({ error: 'Invalid or expired reset link. Please request a new one.' }, { status: 400 });
    }

    // Hash the new password
    const passwordHash = await hashPassword(newPassword);

    // Update the player: set new password, clear reset token, bump tokenVersion
    await db.player.update({
      where: { id: player.id },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetExpires: null,
        tokenVersion: { increment: 1 },
      },
    });

    // Create a new session so the user is logged in immediately
    const session = await signSession({
      playerId: player.id,
      userTag: player.userTag,
      role: player.role as 'player' | 'admin',
      tokenVersion: player.tokenVersion + 1,
      scope: 'session',
    });
    await setSessionCookie(session);

    return NextResponse.json({
      ok: true,
      message: 'Password reset successfully. You are now logged in.',
    });
  } catch (e) {
    console.error('[reset-password] error', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
