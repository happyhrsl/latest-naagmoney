// Shared date/time formatting helpers for admin panels.
// Created to remove verbatim duplication of `fmtWhen` and `fmtDaysLeft`
// between src/components/panels/admin/players/pass-tickets.tsx and
// src/components/panels/admin/economy-tab.tsx.

/** Format an ISO date string into a friendly en-IN timestamp. Falls back to the
 *  raw string when the input is not parseable. */
export function fmtWhen(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Format the time remaining until an ISO date — e.g. "3d 5h left", "8h left", "expired". */
export function fmtDaysLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
}
