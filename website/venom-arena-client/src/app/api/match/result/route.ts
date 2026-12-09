import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyInternalSecret } from '@/lib/api-helpers';
import {
  processMatchResult,
  parseMatchResultPayload,
  computeMatchResultSignature,
  type MatchResultPayload,
} from '@/lib/match-result-processor';

// ---------------------------------------------------------------------------
// Replay dedupe (security hardening — audit finding X7):
// The game server is the only legitimate caller of this route, but any holder
// of the internal secret could previously re-post the same body forever (the
// timestamp check was skipped when `timestamp` was absent) and mint chips on
// every replay. Two defenses:
//   1. `timestamp` is now MANDATORY (fresh within 5 min, not future-dated).
//   2. A bounded in-memory dedupe of recent result signatures — identical
//      content (player/outcome/amounts/kills/score/duration) within 10 min is
//      rejected even with a freshly-minted timestamp.
// Single-instance SQLite deploy: in-memory is sufficient. If this service is
// ever scaled horizontally, move this set to Redis or a DB unique constraint.
//
// GAME-02: a SECOND durable layer now exists. The game server writes a
// `pending` row to PendingMatchResult BEFORE calling this route. After the
// transaction commits we mark the matching row `done` so the reaper can tell
// which crashes still need replaying. The pending row is located by
// `pendingId` (preferred — passed back by the game server) or by signature.
// ---------------------------------------------------------------------------
const RECENT_RESULT_SIGNATURES = new Map<string, number>();
const SIGNATURE_TTL_MS = 10 * 60 * 1000;
const SIGNATURE_MAX_ENTRIES = 10000;

function pruneSignatures(now: number) {
  for (const [k, t] of RECENT_RESULT_SIGNATURES) {
    if (now - t > SIGNATURE_TTL_MS) RECENT_RESULT_SIGNATURES.delete(k);
  }
  // Hard cap so a flood can't grow the map unbounded
  while (RECENT_RESULT_SIGNATURES.size > SIGNATURE_MAX_ENTRIES) {
    const oldest = RECENT_RESULT_SIGNATURES.keys().next().value;
    if (oldest === undefined) break;
    RECENT_RESULT_SIGNATURES.delete(oldest);
  }
}

// POST /api/match/result
// Called by the Socket.IO game server (mini-service) when a player extracts or dies.
// Authenticates via a shared internal secret (NOT the user JWT).
//
// body: {
//   userTag: string,
//   arenaId: string,
//   outcome: 'extract' | 'death',
//   carriedChips: number,
//   kills: number,
//   durationSeconds: number,
//   score?: number,
//   bankedAmount?: number,
//   starsCollected?: number,
//   killerTag?: string  (when outcome === 'death'),
//   pendingId?: string  (GAME-02: forwarded by the game server so we can mark
//                        the PendingMatchResult row done — see match-result-processor)
// }
export async function POST(req: NextRequest) {
  if (!verifyInternalSecret(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // AUDIT FIX 2026-09-14: verify HMAC-SHA256 over the result body.
  // The game server computes the HMAC using INTERNAL_SECRET + a pepper.
  // This prevents chip forgery even if INTERNAL_SECRET leaks — the attacker
  // would also need to know the pepper and compute the HMAC correctly.
  const receivedHmac = req.headers.get('x-result-hmac') || '';
  if (!receivedHmac) {
    return NextResponse.json({ error: 'Missing result HMAC.' }, { status: 403 });
  }

  const rawBodyText = await req.text().catch(() => '');
  if (!rawBodyText) {
    return NextResponse.json({ error: 'Empty request body.' }, { status: 400 });
  }

  // Verify HMAC using the same key derivation as the game server
  const INTERNAL_SECRET = process.env.INTERNAL_SECRET || '';
  const expectedHmac = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(INTERNAL_SECRET + ':result-hmac-pepper'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  ).then(key =>
    crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBodyText)),
  ).then(buf =>
    Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''),
  );

  if (receivedHmac !== expectedHmac) {
    return NextResponse.json({ error: 'Invalid result HMAC.' }, { status: 403 });
  }

  // Re-parse the body from text (we consumed it above for HMAC verification)
  let rawBody: Record<string, unknown>;
  try {
    rawBody = JSON.parse(rawBodyText);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  // Coerce + validate basic shape. parseMatchResultPayload throws on missing
  // required fields — surface that as a 400 rather than a 500.
  let payload: MatchResultPayload;
  try {
    payload = parseMatchResultPayload(rawBody);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  // Replay-attack protection (X7 — now mandatory, previously skipped when absent):
  const matchTimestamp = payload.timestamp ?? 0;
  if (!matchTimestamp) {
    return NextResponse.json({ error: 'Match result rejected: timestamp is required.' }, { status: 400 });
  }
  if (Date.now() - matchTimestamp > 5 * 60 * 1000) {
    return NextResponse.json({ error: 'Match result expired.' }, { status: 400 });
  }
  if (matchTimestamp - Date.now() > 2 * 60 * 1000) {
    return NextResponse.json({ error: 'Match result timestamp is in the future.' }, { status: 400 });
  }

  // Content-based replay dedupe: extracts (chip-minting) are deduped on the
  // full result content — replaying with a freshly minted timestamp is still
  // caught. Deaths mint no chips, so they include the timestamp in the
  // signature (blocks exact replays, and two legitimately identical deaths
  // within 10 min are still credited).
  const nowMs = Date.now();
  pruneSignatures(nowMs);
  const resultSignature = computeMatchResultSignature(payload);
  if (RECENT_RESULT_SIGNATURES.has(resultSignature)) {
    return NextResponse.json({ error: 'Duplicate match result rejected.' }, { status: 409 });
  }
  RECENT_RESULT_SIGNATURES.set(resultSignature, nowMs);

  // Run the actual chip-credit + side-effect transaction (shared with the
  // reaper so a crashed result is replayed byte-for-byte identically).
  const outcome = await processMatchResult(payload);
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status ?? 500 });
  }

  // GAME-02: mark the durable pending row as done. Idempotent — the row may
  // not exist (the game server's pending write failed/best-effort, or this is
  // a legacy caller). Wrapped in try/catch so a missing/broken pending row
  // never fails an already-committed credit.
  try {
    const where = payload.pendingId
      ? { id: payload.pendingId }
      : { signature: resultSignature };
    await db.pendingMatchResult.updateMany({
      where: { ...where, status: { not: 'done' } },
      data: { status: 'done', processedAt: new Date(), attempts: { increment: 1 } },
    });
  } catch (err) {
    console.warn('[match/result] failed to mark pending row done', err);
  }

  const r = outcome.result;
  return NextResponse.json({
    player: r.profile,
    chipsEarned: r.chipsEarned,
    chipsLost: r.chipsLost,
    // commission = what the server already deducted: carriedChips - bankedAmount
    commission: r.commission,
    xpGained: r.xpGained,
    newLevel: r.newLevel,
    newBankedChips: r.newBankedChips,
    passXpGained: r.passXpGained,
    newPassTier: r.newPassTier,
  });
}
