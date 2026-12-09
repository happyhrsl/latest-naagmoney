import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { serverRegistry } from '@/lib/server-registry';

/**
 * GET /api/ready — lightweight production readiness gate.
 *
 * Unlike /api/health, this endpoint does not enumerate application tables.
 * Kubernetes should use it to decide whether the gateway may receive traffic:
 * PostgreSQL must answer and distributed Redis coordination must be connected.
 */
export async function GET() {
  const started = Date.now();

  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error('[ready] database unavailable', error);
    return NextResponse.json(
      { ok: false, database: 'unavailable', redis: serverRegistry.isDistributed() },
      { status: 503 },
    );
  }

  const redisReady = serverRegistry.isDistributed();
  if (!redisReady) {
    return NextResponse.json(
      { ok: false, database: 'connected', redis: 'unavailable' },
      { status: 503 },
    );
  }

  return NextResponse.json({
    ok: true,
    database: 'connected',
    redis: 'connected',
    latencyMs: Date.now() - started,
    timestamp: new Date().toISOString(),
  });
}
