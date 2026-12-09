// ============================================================================
// orientation.ts — runtime orientation lock (replaces @capacitor/screen-orientation)
// ============================================================================
// Mirrors the web's applyOrientation(): called on boot with the user's
// preferred orientation, and on match enter/exit with the landscapeInMatch
// setting. Web's screen.orientation.lock has no direct RN equivalent —
// expo-screen-orientation lockAsync IS the native equivalent (stronger).

import * as ScreenOrientation from 'expo-screen-orientation';
import { getSettings } from '@/lib/settings';
import { Platform } from 'react-native';

let locked = false;

/** Apply the requested orientation. 'portrait' | 'landscape'. */
export async function applyOrientation(mode: 'portrait' | 'landscape'): Promise<void> {
  try {
    if (Platform.OS === 'android' || Platform.OS === 'ios') {
      if (mode === 'landscape') {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT);
      } else {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
      }
      locked = true;
    }
  } catch (e) {
    console.warn('[orientation] lock failed:', e);
  }
}

/** Called on app boot — applies the user's saved orientation preference. */
export function applyBootOrientation(): void {
  void applyOrientation(getSettings().orientation);
}

/** Enter a match — honors the landscapeInMatch setting. */
export function lockForMatch(): void {
  const s = getSettings();
  if (s.landscapeInMatch || s.orientation === 'landscape') {
    void applyOrientation('landscape');
  } else {
    void applyOrientation('portrait');
  }
}

/** Exit a match — restore the user's preferred orientation. */
export function unlockAfterMatch(): void {
  void applyOrientation(getSettings().orientation);
}

export function isLocked(): boolean {
  return locked;
}
