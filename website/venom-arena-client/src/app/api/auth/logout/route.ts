import { NextResponse } from 'next/server';
import { clearSessionCookie, getSession } from '@/lib/auth';
import { db } from '@/lib/db';

// Audit SEC-02 fix: logout MUST invalidate the session by bumping
// tokenVersion. Previously this route only cleared the cookie, so a stolen
// session JWT (via XSS, log file, shared device, etc.) remained valid for
// up to 30 days. Now the server-side tokenVersion is incremented, and
// getSession() rejects any token whose tokenVersion claim doesn't match.
export async function POST() {
  // Try to invalidate the session server-side. If we can't resolve the
  // session (e.g. cookie already gone), still clear the cookie so the
  // client-side state is consistent.
  try {
    const session = await getSession();
    if (session) {
      await db.player.update({
        where: { id: session.playerId },
        data: { tokenVersion: { increment: 1 } },
      });
    }
  } catch {
    // Best-effort: don't fail the logout if the DB is unreachable.
    // The cookie is still cleared below.
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
