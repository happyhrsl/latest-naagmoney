import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyInternalSecret } from '@/lib/api-helpers';
import {
  processMatchResult,
  parseMatchResultPayload,
  type MatchResultPayload,
} from '@/lib/match-result-processor';

// POST /api/match/result/reaper
//
// GAME-02 recovery sweeper. Finds PendingMatchResult rows that have been
// `pending` for more than 30 seconds — long enough that the live processing
// call clearly failed (game-server crash, Next.js restart, network drop, or
// /api/match/result returned a 5xx) — and replays them through the SAME
// processor the live route uses, so a replayed result is byte-for-byte
// identical to a clean one.
//
// Bypasses the timestamp-freshness + in-memory dedupe checks (those live in
// the route as defense-in-depth; pending rows may legitimately be older than
// 5 min by the time a sweep picks them up). The content-signature on the row
// is the durable idempotency key — and since the GAME-02 atomic-claim change,
// the pending row is claimed (pending → done) INSIDE the credit transaction,
// so "credit committed but mark-done failed" double-credit window no longer
// exists: a duplicate replay claims 0 rows and returns { duplicate: true }
// without touching chips.
//
// Returns { swept, succeeded, failed }. Run via scripts/reaper-cron.sh
// (every 60s) — see DEPLOY.md §"Pending match reaper".

const REAPER_STALE_MS = 30 * 1000; // only sweep rows pending > 30s
const REAPER_BATCH_LIMIT = 50;      // bound runtime per sweep
const REAPER_MAX_ATTEMPTS = 5;     // give up after this many replay failures

export async function POST(req: NextRequest) {
  if (!verifyInternalSecret(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const cutoff = new Date(Date.now() - REAPER_STALE_MS);

  let rows: Array<{ id: string; payload: string; attempts: number }>;
  try {
    rows = await db.pendingMatchResult.findMany({
      where: { status: 'pending', createdAt: { lt: cutoff } },
      orderBy: { createdAt: 'asc' },
      take: REAPER_BATCH_LIMIT,
      select: { id: true, payload: true, attempts: true },
    });
  } catch (err) {
    console.error('[match/result/reaper] query error', err);
    return NextResponse.json({ error: 'Failed to query pending rows.' }, { status: 500 });
  }

  let succeeded = 0;
  let failed = 0;

  for (const row of rows) {
    let payload: MatchResultPayload;
    try {
      const raw = JSON.parse(row.payload) as Record<string, unknown>;
      // parseMatchResultPayload throws on missing userTag/arenaId — surface
      // that as a permanently-failed row so the reaper stops retrying junk.
      payload = { ...parseMatchResultPayload(raw), pendingId: row.id };
    } catch (err) {
      console.error(`[match/result/reaper] row ${row.id} corrupt payload`, err);
      await markFailed(row.id, row.attempts + 1, 'corrupt payload');
      failed++;
      continue;
    }

    const outcome = await processMatchResult(payload);
    if (outcome.ok) {
      try {
        await db.pendingMatchResult.update({
          where: { id: row.id },
          data: {
            status: 'done',
            processedAt: new Date(),
            attempts: { increment: 1 },
          },
        });
      } catch (err) {
        // Belt-and-suspenders only — the transaction already claimed the row
        // (pending → done) atomically with the credit, so this only fails if
        // the row vanished mid-flight. Never an idempotency risk anymore.
        console.warn(`[match/result/reaper] row ${row.id} succeeded but mark-done failed`, err);
      }
      succeeded++;
    } else if (outcome.duplicate) {
      // Another path (live route or a concurrent sweep) already claimed +
      // credited this result inside its transaction. The row is `done` in the
      // DB — count it and move on. No retry, no failure, no double-credit.
      succeeded++;
    } else {
      const newAttempts = row.attempts + 1;
      if (newAttempts >= REAPER_MAX_ATTEMPTS) {
        await markFailed(row.id, newAttempts, outcome.error);
      } else {
        try {
          await db.pendingMatchResult.update({
            where: { id: row.id },
            data: { attempts: newAttempts },
          });
        } catch (err) {
          console.warn(`[match/result/reaper] row ${row.id} increment failed`, err);
        }
      }
      failed++;
      console.warn(`[match/result/reaper] row ${row.id} replay failed (attempt ${newAttempts}): ${outcome.error}`);
    }
  }

  return NextResponse.json({ swept: rows.length, succeeded, failed });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function markFailed(id: string, attempts: number, reason: string): Promise<void> {
  try {
    await db.pendingMatchResult.updateMany({
      // status guard: never clobber a row that was claimed `done` by a
      // concurrent live-route credit or reaper sweep between our read + write.
      where: { id, status: 'pending' },
      data: { status: 'failed', attempts, processedAt: new Date() },
    });
  } catch (err) {
    console.error(`[match/result/reaper] failed to mark row ${id} as failed`, err);
  }
  console.error(`[match/result/reaper] row ${id} permanently failed after ${attempts} attempts: ${reason}`);
}
