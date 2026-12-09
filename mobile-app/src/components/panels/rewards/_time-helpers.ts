// ============================================================================
// _time-helpers.ts — shared time helpers for the rewards tabs
// ============================================================================
// Native port of venom-arena-client rewards/_time-helpers.ts (canonical copy
// shared by DailyStreakTab + HourlyTab, exactly like the web).

/** Format a millisecond duration as an H:MM:SS countdown string. */
export function timeLabel(ms: number): string {
  if (ms <= 0 || !Number.isFinite(ms)) return '00:00:00';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
