import { NextResponse } from 'next/server';
import { getSession, signSession } from '@/lib/auth';

// GET /api/auth/game-token
// Returns a short-lived JWT for the Socket.IO game server.
// The session cookie is httpOnly, so the browser can't read it.
// This endpoint re-signs a 1-hour token for game auth.
//
// P1-SESSION-SECURITY PART B: the response now carries `expiresAt` (ms epoch)
// so the client (OnlineSnakeGame.tsx) can arm a pre-emptive refresh timer at
// (expiresAt - 5min) — without it the 1h game-token JWT would silently expire
// mid-match and the WS reconnect after the 1h mark would fail match/verify
// with `exp` expired → 'Session expired' overlay, no resume. With expiresAt
// the client refreshes 5min before expiry and the next reconnect uses the
// fresh token. The session cookie itself (7-30d) far outlives the 1h game
// token, so a refresh fetch always succeeds for a logged-in user.

// Game-token lifetime. Kept in sync with the '1h' string passed to
// signSession below — exported here so the client can derive the same value
// if the route response is ever malformed.
export const GAME_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    const token = await signSession({
      playerId: session.playerId,
      userTag: session.userTag,
      role: session.role,
      scope: 'game', // audit A2: 1h WS-only credential — rejected as a session cookie
    }, '1h');
    // P1-SESSION-SECURITY PART B: expiresAt = issuance + 1h. The JWT's `exp`
    // claim is in seconds; the client consumes ms for Date.now() math. Use
    // Date.now()+TTL so the value is monotonic with the server clock the
    // client will compare against (avoids clock-skew edge cases between the
    // JWT signer's clock and the client's clock).
    const expiresAt = Date.now() + GAME_TOKEN_TTL_MS;
    return NextResponse.json({ token, expiresAt });
  } catch (e) {
    console.error('[game-token] error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
