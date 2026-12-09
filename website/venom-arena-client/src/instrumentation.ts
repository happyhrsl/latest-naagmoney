/**
 * Next.js Instrumentation Hook — Sentry Integration (server + edge runtime)
 *
 * This file is auto-loaded by Next.js on server startup. If SENTRY_DSN is
 * set in the environment, it initializes error tracking. If SENTRY_DSN is
 * not set, it silently no-ops — zero overhead, zero telemetry.
 *
 * To enable Sentry in production:
 *   1. Create a project at sentry.io (platform: Next.js / Node)
 *   2. Set SENTRY_DSN in .env (server errors) and
 *      NEXT_PUBLIC_SENTRY_DSN in .env (browser errors — same DSN value)
 *   3. Restart the web service (no rebuild needed for DSN-only changes)
 *
 * Client-side init lives in src/instrumentation-client.ts (Next.js 15+
 * convention) so browser crashes/unhandled rejections are captured too.
 * NOTE for STORE-COMPLIANCE.md: once a DSN is set, the Data Safety form's
 * "Diagnostics" + "Crash logs" answers are accurate as written there.
 */

export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return; // Sentry not configured — skip entirely

  try {
    const Sentry = await import('@sentry/nextjs');

    Sentry.init({
      dsn,
      tracesSampleRate: 0.1, // 10% of transactions traced (perf monitoring)
      environment: process.env.NODE_ENV || 'development',
      // Server-side capture in dev is noise — prod only. Client init (see
      // instrumentation-client.ts) applies its own dev guard.
      enabled: process.env.NODE_ENV === 'production',
    });
    console.log('[Sentry] server error tracking initialized');
  } catch (err) {
    console.warn('[Sentry] init failed — continuing without error tracking', err);
  }
}
