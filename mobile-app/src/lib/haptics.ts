// ============================================================================
// haptics.ts — native haptic feedback (replaces @capacitor/haptics)
// ============================================================================
// Same presets as the web's src/lib/haptics.ts, driven by expo-haptics.
// Gated by settings.haptics; web fallback navigator.vibrate is not needed.

import * as Haptics from 'expo-haptics';
import { getSettings } from '@/lib/settings';

/** Haptic pattern presets — identical timings to the web client. */
export const HAPTIC = {
  /** Death: 60ms — 50ms pause — 90ms double thud */
  death: [60, 50, 90] as const,
  /** Cash-out: light-light-heavy triple tap + long finish */
  cash: [30, 40, 30, 40, 70] as const,
  /** UI tick: 15ms */
  tickOn: [15] as const,
  /** Kill confirm: single medium */
  kill: [40] as const,
} as const;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function playDurations(durations: readonly number[]): Promise<void> {
  for (const d of durations) {
    if (d <= 0) continue;
    // Expo Haptics has no raw-duration API; approximate with impact styles.
    if (d >= 70) await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    else if (d >= 30) await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    else await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await sleep(d);
  }
}

/** Fire a named haptic preset (no-op when haptics are disabled in settings). */
export function haptic(pattern: keyof typeof HAPTIC | readonly number[]): void {
  if (!getSettings().haptics) return;
  const durations = typeof pattern === 'string' ? HAPTIC[pattern] : pattern;
  void playDurations(durations).catch(() => {});
}

/** Simple one-shot impact (settings-gated). */
export function impact(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  if (!getSettings().haptics) return;
  const map = {
    light: Haptics.ImpactFeedbackStyle.Light,
    medium: Haptics.ImpactFeedbackStyle.Medium,
    heavy: Haptics.ImpactFeedbackStyle.Heavy,
  } as const;
  void Haptics.impactAsync(map[style]).catch(() => {});
}

/** UI selection tick (settings-gated). */
export function selectionTick(): void {
  if (!getSettings().haptics) return;
  void Haptics.selectionAsync().catch(() => {});
}
