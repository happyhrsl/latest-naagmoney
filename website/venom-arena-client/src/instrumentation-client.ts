/**
 * Next.js client instrumentation — Sentry browser SDK (Next.js 15+ hook).
 *
 * Auto-loaded by Next.js in the browser bundle when present. Guards on
 * NEXT_PUBLIC_SENTRY_DSN so dev builds and unconfigured deployments load
 * zero Sentry code (dynamic import keeps it out of the initial path).
 *
 * Set NEXT_PUBLIC_SENTRY_DSN (same value as SENTRY_DSN) to enable browser
 * crash + unhandled-rejection reporting. See STORE-COMPLIANCE.md — when
 * enabled, the Data Safety "Crash logs / Diagnostics" disclosures apply.
 */

export async function register() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return; // not configured — skip entirely

  if (process.env.NODE_ENV !== 'production') return; // dev noise guard

  try {
    const Sentry = await import('@sentry/nextjs');
    Sentry.init({
      dsn,
      environment: 'production',
      // Breadcrumbs for game errors (canvas/WebSocket context) — low volume
      maxBreadcrumbs: 25,
      // Ignore the expected auth 403 warns surfaced by the console, not thrown
      // (captureConsole is NOT enabled — only real unhandled errors land here)
    });
  } catch {
    // Never break the game because monitoring failed to boot
  }
}
