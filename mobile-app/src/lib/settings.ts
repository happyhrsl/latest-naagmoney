// ============================================================================
// settings.ts — device-scoped game settings (1:1 port of web settings.ts)
// ============================================================================
// Same schema, same storage key ('va.settings.v1'), same defaults. Persisted
// via the AsyncStorage-backed storage shim instead of localStorage.

export type OrientationMode = 'portrait' | 'landscape';
export type AppTheme = 'dark' | 'light';
export type ControlScheme = 'classic' | 'joystick';

export interface GameSettings {
  theme: AppTheme;
  music: boolean;
  sound: boolean;
  haptics: boolean;
  orientation: OrientationMode;
  /** Render at 1x device pixels (battery saver). Skia is GPU-accelerated, so
   *  the native app rarely needs this — kept for parity. */
  perfMode: boolean;
  controlScheme: ControlScheme;
  /** Auto-landscape while in a match; restores orientation on exit. */
  landscapeInMatch: boolean;
  joystickSide: 'left' | 'right';
}

const STORAGE_KEY = 'va.settings.v1';

export const DEFAULT_SETTINGS: GameSettings = {
  theme: 'dark',
  music: true,
  sound: true,
  haptics: true,
  orientation: 'portrait',
  perfMode: false,
  controlScheme: 'classic',
  landscapeInMatch: false,
  joystickSide: 'left',
};

import { storage } from '@/lib/storage';

type Listener = (s: GameSettings) => void;

let cached: GameSettings | null = null;
const listeners = new Set<Listener>();

function readStore(): GameSettings {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      music: typeof parsed.music === 'boolean' ? parsed.music : DEFAULT_SETTINGS.music,
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : DEFAULT_SETTINGS.sound,
      haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULT_SETTINGS.haptics,
      orientation: parsed.orientation === 'landscape' ? 'landscape' : 'portrait',
      perfMode: typeof parsed.perfMode === 'boolean' ? parsed.perfMode : DEFAULT_SETTINGS.perfMode,
      controlScheme: parsed.controlScheme === 'joystick' ? 'joystick' : 'classic',
      landscapeInMatch:
        typeof parsed.landscapeInMatch === 'boolean'
          ? parsed.landscapeInMatch
          : DEFAULT_SETTINGS.landscapeInMatch,
      joystickSide: parsed.joystickSide === 'right' ? 'right' : 'left',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persist(s: GameSettings): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(s));
}

export function getSettings(): GameSettings {
  if (!cached) cached = readStore();
  return cached;
}

export function updateSettings(patch: Partial<GameSettings>): GameSettings {
  const next = { ...getSettings(), ...patch };
  cached = next;
  persist(next);
  for (const l of listeners) l(next);
  return next;
}

export function subscribeSettings(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Called when the account switches — device settings survive (per-device). */
export function resetRuntimeCaches(): void {
  cached = readStore();
}
