import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyInternalSecret } from '@/lib/api-helpers';
import {
  parseMatchResultPayload,
  computeMatchResultSignature,
} from '@/lib/match-result-processor';

// POST /api/match/result/pending
//
// GAME-02 durable queue write. Called by the game server BEFORE the actual
// processing call to /api/match/result so a crash between death/extract and
// the credit commit can be replayed by the reaper.
//
// Idempotency: the row key is the content-signature (same one computed in
// /api/match/result). Replaying the same body returns the existing pendingId
// without resetting progress. If the row already has status="done" the call
// is a no-op (the credit already happened) — caller may skip the follow-up
// processing fetch entirely.

export async function POST(req: NextRequest) {
  if (!verifyInternalSecret(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const rawBody = await req.json().catch(() => ({}));

  let signature: string;
  let payloadJson: string;
  try {
    const payload = parseMatchResultPayload(rawBody);
    signature = computeMatchResultSignature(payload);
    payloadJson = JSON.stringify(rawBody);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  try {
    // upsert by signature: if the row already exists and is `done`, leave it
    // alone (idempotent — caller already got their chips). If it exists and
    // is `pending`/`failed`, refresh the payload and reset to pending (so a
    // game-server retry on the SAME result doesn't strand an old failure).
    const existing = await db.pendingMatchResult.findUnique({ where: { signature } });

    if (existing && existing.status === 'done') {
      return NextResponse.json({ pendingId: existing.id, status: 'done' });
    }

    const row = existing
      ? await db.pendingMatchResult.update({
          where: { id: existing.id },
          data: {
            payload: payloadJson,
            status: 'pending',
            // Reset attempts when the game server retries — the reaper counts
            // attempts per sweep cycle, not per game-server retry.
            ...(existing.status === 'failed' ? { attempts: 0 } : {}),
          },
        })
      : await db.pendingMatchResult.create({
          data: { signature, payload: payloadJson, status: 'pending' },
        });

    return NextResponse.json({ pendingId: row.id, status: row.status });
  } catch (err) {
    console.error('[match/result/pending] error', err);
    return NextResponse.json({ error: 'Failed to persist pending match result.' }, { status: 500 });
  }
}
