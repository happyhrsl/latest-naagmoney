// VA-HAPTICS: vibration feedback gated by the user's settings toggle.
//
// Two backends (auto-selected):
//  1. Native Capacitor Haptics (@capacitor/haptics) — works on iOS + Android
//     when running inside the Capacitor WebView. iOS Safari's web Vibration
//     API is a silent no-op, so without this plugin iOS players feel
//     nothing. The plugin uses native UIFeedbackGenerator (iOS) /
//     Vibrator service (Android).
//  2. Web Vibration API (navigator.vibrate) — Android Chrome/WebView,
//     desktop. Degrades to a no-op where unsupported.
//
// The Capacitor import is lazy + try/catch'd so the web build (no native
// runtime) never crashes — the module just isn't present in a plain browser.

import { getSettings } from './settings';
import type { GameSettings } from './settings';

let nativeHaptics: {
  impact(style: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid'): Promise<void>;
  notification(type: 'success' | 'warning' | 'error'): Promise<void>;
  // The @capacitor/haptics plugin accepts either {duration} or a number[]
  // pattern; we type it loosely to avoid coupling to the exact plugin type.
  vibrate(options: { duration?: number } | number[]): Promise<void>;
} | null = null;
let nativeChecked = false;

async function loadNativeHaptics(): Promise<typeof nativeHaptics> {
  if (nativeChecked) return nativeHaptics;
  nativeChecked = true;
  if (typeof window === 'undefined') return null;
  try {
    // Detect the Capacitor native runtime (works for both iOS + Android).
    // @capacitor/core's registerPlugin exposes Capacitor.isNativePlatform().
    const cap = await import('@capacitor/core');
    const isNative = cap.Capacitor?.isNativePlatform?.() ?? false;
    if (!isNative) return null;
    const mod = await import('@capacitor/haptics');
    // Cast to our local shape — the plugin's surface matches.
    nativeHaptics = mod.Haptics as unknown as typeof nativeHaptics;
    return nativeHaptics;
  } catch {
    return null; // Web-only build — fall back to navigator.vibrate.
  }
}

export function hapticSupported(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') return true;
  // Native haptics may be available even when navigator.vibrate is missing
  // (iOS); we'll probe lazily on first call. Report true so the Settings
  // toggle stays enabled — the user can still flip it off if they prefer.
  return true;
}

/** Fire a haptic. `pattern` is the web Vibration API pattern (ms pulses);
 *  on native iOS this maps to ImpactFeedback (medium) or a notification buzz.
 *  Sync signature (fire-and-forget) so callers don't need to await — the
 *  native plugin load is async but the call site never blocks on feedback. */
export function haptic(pattern: number | number[]): void {
  const settings: GameSettings = getSettings();
  if (!settings.haptics) return;

  // Fire-and-forget — never let feedback block gameplay or break the call site.
  void (async () => {
    // Native (iOS / Android Capacitor app) — preferred when available.
    const native = await loadNativeHaptics();
    if (native) {
      try {
        if (Array.isArray(pattern)) {
          await native.vibrate({ duration: pattern.reduce((a, b) => a + b, 0) });
        } else if (pattern <= 20) {
          await native.impact('light');
        } else if (pattern <= 80) {
          await native.impact('medium');
        } else {
          await native.impact('heavy');
        }
        return;
      } catch {
        // Fall through to web API.
      }
    }

    // Web Vibration API (Android Chrome/WebView, desktop).
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Never let feedback break gameplay.
      }
    }
  })();
}

/** Presets so game + UI use consistent feels. */
export const HAPTIC = {
  /** In-game: elimination. */
  death: [60, 50, 90] as number[],
  /** In-game: successful extraction (cash-out). */
  cash: [30, 40, 30, 40, 70] as number[],
  /** UI: toggle switched on. */
  tickOn: 15 as number,
};
