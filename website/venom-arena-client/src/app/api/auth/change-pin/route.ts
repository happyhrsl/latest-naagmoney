import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import bcrypt from 'bcryptjs';

/**
 * POST /api/auth/change-pin
 *
 * Changes the player's 6-digit Security PIN.
 * Requires current session + either existing PIN verification or first-time set.
 *
 * Body: { currentPin?: string, newPin: string }
 *   - If player already has a PIN, currentPin is required
 *   - If player has no PIN, currentPin is not needed (first time setup)
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const currentPin = String(body.currentPin || '').trim();
    const newPin = String(body.newPin || '').trim();

    // Validate new PIN format
    if (!/^\d{6}$/.test(newPin)) {
      return NextResponse.json({ error: 'New Security PIN must be 6 digits.' }, { status: 400 });
    }

    const player = await db.player.findUnique({ where: { id: session.playerId } });
    if (!player) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }

    // Guest accounts (no email) cannot set a PIN — PIN is for password recovery
    if (!player.email) {
      return NextResponse.json({ error: 'Guest accounts cannot set a Security PIN.' }, { status: 403 });
    }

    // If player already has a PIN, verify the current one
    if (player.securityPin) {
      if (!/^\d{6}$/.test(currentPin)) {
        return NextResponse.json({ error: 'Current Security PIN (6 digits) is required.' }, { status: 400 });
      }
      const valid = await bcrypt.compare(currentPin, player.securityPin);
      if (!valid) {
        return NextResponse.json({ error: 'Current Security PIN is incorrect.' }, { status: 401 });
      }
    }

    const hash = await bcrypt.hash(newPin, 12);
    await db.player.update({
      where: { id: session.playerId },
      data: { securityPin: hash },
    });

    return NextResponse.json({
      ok: true,
      message: player.securityPin ? 'Security PIN updated successfully.' : 'Security PIN set successfully.',
    });
  } catch (e) {
    console.error('[auth/change-pin] error', e);
    return NextResponse.json({ error: 'Failed to change PIN.' }, { status: 500 });
  }
}
