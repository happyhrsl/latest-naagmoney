// VA-SETTINGS: per-device game settings, persisted in localStorage.
//
// Why localStorage (not Player columns): settings are device-scoped by
// nature (orientation/perf are hardware properties, not account
// properties), they must work offline, and reading them in the render
// loop must never touch the network or a React provider. Cloud-sync of
// preferences can be layered later without changing call sites — every
// consumer reads through getSettings()/subscribe().

export type OrientationMode = 'portrait' | 'landscape';
export type AppTheme = 'dark' | 'light';

/**
 * Mobile control scheme — the genre's two user-selectable modes.
 *  - 'classic'  : drag anywhere on the canvas to steer; boost via the
 *                 dedicated Boost button or double-tap-and-hold.
 *  - 'joystick' : a fixed-base virtual joystick (lower-left) steers;
 *                 boost is a dedicated button (decoupled).
 * Desktop keyboard + mouse work in both schemes (they override touch).
 *
 * 'arrow' (D-pad) was removed — the on-screen D-pad didn't actually steer
 * the snake (only keyboard arrow keys worked), so the option was misleading.
 */
export type ControlScheme = 'classic' | 'joystick';

export interface GameSettings {
  /** Visual theme: dark (default) or light mode */
  theme: AppTheme;
  /** Theme music track (looping file, starts after first user gesture). */
  music: boolean;
  /** Sound effects (clicks, chip pickup, death, cash-out). */
  sound: boolean;
  /** Vibration feedback (native Android; no-op where unsupported). */
  haptics: boolean;
  /** Mobile screen orientation. Default portrait (user decision). */
  orientation: OrientationMode;
  /**
   * Performance mode: renders at 1x device pixels instead of the 2x cap
   * (halves fragment work on low-end phones — battery saver).
   */
  perfMode: boolean;
  /**
   * Mobile touch control scheme. 'classic' is the genre default
   * (drag-to-steer). See ControlScheme doc-comment above.
   */
  controlScheme: ControlScheme;
  /**
   * Landscape-during-match: when enabled, entering an arena auto-locks the
   * device to landscape (better for 2-thumb joystick play); exiting the arena
   * restores the user's normal `orientation` setting. Default false (the
   * arena respects the user's chosen orientation).
   */
  landscapeInMatch: boolean;
  /**
   * Which side the virtual joystick sits on (joystick mode only). 'left' is
   * the default (right-handed play — right thumb on Boost button). 'right'
   * is for left-handed play. The Boost/Extract buttons move to the opposite
   * side so they don't overlap.
   */
  joystickSide: 'left' | 'right';
}

const STORAGE_KEY = 'va.settings.v1';

const DEFAULT_SETTINGS: GameSettings = {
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

export const SUPPORT_EMAIL = 'naagmoney@support.com';
export const APP_VERSION = 'v0.2.1';

// App Store + Google Play download URLs. Set via env vars so the operator
// can deploy with the real URLs when the apps are published. When a URL
// is empty (env not set), the corresponding badge is hidden on the login
// page. These are NEXT_PUBLIC_ so they're inlined at build time into the
// client bundle.
export const APP_STORE_URL = process.env.NEXT_PUBLIC_APP_STORE_URL || 'https://apps.apple.com/app/idYOUR_APP_STORE_ID';
export const GOOGLE_PLAY_URL = process.env.NEXT_PUBLIC_GOOGLE_PLAY_URL || 'https://play.google.com/store/apps/details?id=com.naagmoney.game';

type Listener = (s: GameSettings) => void;

let cached: GameSettings | null = null;
const listeners = new Set<Listener>();

function readStore(): GameSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    // Merge so new settings added later always have safe defaults.
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      music: typeof parsed.music === 'boolean' ? parsed.music : DEFAULT_SETTINGS.music,
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : DEFAULT_SETTINGS.sound,
      haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULT_SETTINGS.haptics,
      orientation:
        parsed.orientation === 'landscape' ? 'landscape' : 'portrait',
      perfMode:
        typeof parsed.perfMode === 'boolean' ? parsed.perfMode : DEFAULT_SETTINGS.perfMode,
      controlScheme:
        parsed.controlScheme === 'joystick' ? 'joystick' : 'classic',
      landscapeInMatch:
        typeof parsed.landscapeInMatch === 'boolean' ? parsed.landscapeInMatch : DEFAULT_SETTINGS.landscapeInMatch,
      joystickSide:
        parsed.joystickSide === 'right' ? 'right' : 'left',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Apply theme class to document root element */
export function applyTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.add('light');
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
    root.classList.remove('light');
  }
}

export function getSettings(): GameSettings {
  if (!cached) {
    cached = readStore();
    if (typeof window !== 'undefined') {
      applyTheme(cached.theme);
    }
  }
  return cached;
}

/** Patch settings, persist, notify subscribers. Returns the new state. */
export function updateSettings(patch: Partial<GameSettings>): GameSettings {
  const next = { ...getSettings(), ...patch };
  cached = next;
  if (patch.theme) {
    applyTheme(next.theme);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode / storage full — in-memory settings still work.
  }
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      // A broken listener must never break the settings write path.
    }
  }
  return next;
}

export function subscribeSettings(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * DPR for canvas rendering with the Performance-mode lever applied.
 * Single source of truth — GameCanvas and OnlineSnakeGame both call this
 * so the cap can never drift between the two loops.
 */
export function renderDpr(): number {
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cap = getSettings().perfMode ? 1 : 2;
  // Auto-cap at 1x on mobile (touch + small screen) — a 2x DPR canvas backing
  // store has 4x the fragment fill work of a 1x canvas, dropping mobile Chrome
  // to 30-45fps → lag. Capping at 1x on mobile doubles fragment throughput →
  // closer to 60fps. Desktop (large screen, typically no touch) keeps 2x for
  // visual crispness. Users can still override via Performance Mode in settings.
  const isMobile = typeof window !== 'undefined'
    && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0)
    && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) < 768;
  return Math.min(raw, isMobile ? 1 : cap);
}
