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
  /** Show a direction arrow in front of your snake's head pointing where it
   *  is steering (like slither.io's pointer). Off by default. (web
   *  settings.ts:65) */
  directionArrow: boolean;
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
  directionArrow: false,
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
      // Merge so settings added later always have safe defaults (web
      // settings.ts:121-122 parity).
      directionArrow:
        typeof parsed.directionArrow === 'boolean'
          ? parsed.directionArrow
          : DEFAULT_SETTINGS.directionArrow,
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

// ── AUTO-PERF (2026-12-14) ───────────────────────────────────────────────────
// Module-level runtime degradation driven by the game loop's FPS watchdog
// (useGameLoop.ts). When a device can't hold ~40fps the watchdog escalates:
//   level 1 → autoPerf = true  (high-quality passes off: boost glow, fancy
//             fills — snake-render-core reads effectivePerfMode())
//   level 2 → + render loop throttled to 30fps (useGameLoop skips alternate
//             frames; input send rides the rendered frame — ≥ web's 20Hz gate)
// Recovery is hysteresis-gated (2 consecutive good windows) so flappy devices
// don't oscillate. A user-set perfMode always forces level ≥ 1 immediately.
let autoPerf = false;
let autoLevel: 0 | 1 | 2 = 0;

/** True when either the user enabled perfMode OR the watchdog degraded. */
export function effectivePerfMode(): boolean {
  return autoPerf || getSettings().perfMode;
}

/** Watchdog → render-quality level (0 full, 1 no fancy passes, 2 +30fps). */
export function setAutoPerfLevel(level: 0 | 1 | 2): void {
  autoLevel = level;
  autoPerf = level >= 1;
  if (level >= 1) {
    // Cheap render paths read perfMode each frame via getSettings() — swap
    // the flag in WITHOUT persisting (the device setting stays untouched).
    cached = { ...(cached ?? readStore()), perfMode: true };
  } else {
    cached = readStore(); // re-read → manual perfMode honored again
  }
}

/** Current runtime level (watchdog hysteresis bookkeeping). */
export function readAutoPerfLevel(): 0 | 1 | 2 {
  return autoLevel;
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
