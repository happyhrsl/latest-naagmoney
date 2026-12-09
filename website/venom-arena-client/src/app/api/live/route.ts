import { NextResponse } from 'next/server';

/**
 * GET /api/live — process liveness only.
 *
 * This endpoint intentionally performs no database or Redis checks. A healthy
 * process can stay alive while dependencies recover; readiness controls traffic.
 */
export async function GET() {
  return NextResponse.json({ ok: true });
}
