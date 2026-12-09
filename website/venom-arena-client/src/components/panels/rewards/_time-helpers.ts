// Shared time helpers for rewards tabs.
// Created to remove verbatim duplication of `timeLabel` between
// src/components/panels/rewards/daily-streak-tab.tsx and
// src/components/panels/rewards/hourly-tab.tsx.

/** Format a millisecond duration as an H:MM:SS countdown string. */
export function timeLabel(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
