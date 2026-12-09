import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';

// GET /api/player/control-scheme
// Returns the player's cloud-synced mobile control scheme
// ('classic' | 'joystick' | 'arrow'). Null on the column means "never set";
// the caller treats null as 'classic' (the default).
//
// This is the "server → device" half of the cloud-sync: a new device pulls
// the user's preference on first run. The "device → server" half is a POST
// from Settings whenever the user changes the scheme.
//
// Why a dedicated endpoint (not part of /api/player): the settings sync runs
// once on Settings-open + once on login, and a lightweight endpoint avoids
// pulling the full player profile (which joins a dozen relations) just to
// read one column.

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const p = await db.player.findUnique({
      where: { id: session.playerId },
      select: { controlScheme: true },
    });
    return NextResponse.json({ controlScheme: p?.controlScheme ?? null });
  } catch (e) {
    console.error('[control-scheme GET] error', e);
    return NextResponse.json({ error: 'Failed to load control scheme.' }, { status: 500 });
  }
}

// POST /api/player/control-scheme
// body: { scheme: 'classic' | 'joystick' | 'arrow' }
// Persists the user's mobile control scheme to their account so it survives
// device switches. Fire-and-forget from the client's perspective — the
// device-local localStorage setting (src/lib/settings.ts) remains the runtime
// source of truth; this just backs it up to the cloud.
const VALID_SCHEMES = new Set(['classic', 'joystick']);

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const scheme = String(body.scheme || '').trim();
  if (!VALID_SCHEMES.has(scheme)) {
    return NextResponse.json({ error: 'Invalid scheme. Must be classic, joystick, or arrow.' }, { status: 400 });
  }
  try {
    await db.player.update({
      where: { id: session.playerId },
      data: { controlScheme: scheme },
    });
    return NextResponse.json({ ok: true, controlScheme: scheme });
  } catch (e) {
    console.error('[control-scheme POST] error', e);
    return NextResponse.json({ error: 'Failed to save control scheme.' }, { status: 500 });
  }
}
