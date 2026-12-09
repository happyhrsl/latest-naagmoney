// ============================================================================
// storage.ts — localStorage-compatible shim over AsyncStorage
// ============================================================================
// The web client stores device state in localStorage with stable keys:
//   va.settings.v1, va_player_cache, venom_custom_skin_state, va_main_tab,
//   naagmoney_music_position, venom-high-score[-online]-<arena>, ...
// This shim lets ported modules keep their exact code shape.

import AsyncStorage from '@react-native-async-storage/async-storage';

const mem = new Map<string, string>();
// RACE FIX: `flushed` used to flip true the moment init() STARTED, so every
// later awaiter (App boot, AuthProvider boot, settings) returned immediately
// while the AsyncStorage read was still in flight — they then read an EMPTY
// cache, cached DEFAULT_SETTINGS over the user's saved prefs (music/theme/
// haptics silently reset), and the offline session cache was missed. init()
// now shares ONE in-flight promise: every caller awaits the SAME real load.
let loaded = false;
let initPromise: Promise<void> | null = null;

export const storage = {
  async init() {
    if (loaded) return;
    if (!initPromise) {
      initPromise = (async () => {
        try {
          const keys = await AsyncStorage.getAllKeys();
          if (keys.length > 0) {
            const pairs = await AsyncStorage.multiGet(keys as string[]);
            for (const [k, v] of pairs) {
              if (k && v != null) mem.set(k, v);
            }
          }
          loaded = true;
        } catch {
          // first launch — empty store is fine
          loaded = true;
        }
      })();
    }
    await initPromise;
  },

  getItem(key: string): string | null {
    return mem.get(key) ?? null;
  },

  setItem(key: string, value: string): void {
    mem.set(key, value);
    // Fire-and-forget persist — mirrors localStorage's synchronous feel.
    void AsyncStorage.setItem(key, value).catch(() => {});
  },

  removeItem(key: string): void {
    mem.delete(key);
    void AsyncStorage.removeItem(key).catch(() => {});
  },

  /** Explicit async flush used before account switch / logout. */
  async flush(): Promise<void> {
    try {
      await Promise.all(
        [...mem.entries()].map(([k, v]) => AsyncStorage.setItem(k, v)),
      );
    } catch {
      /* best effort */
    }
  },
};

// Warm the cache in the background; AuthProvider also awaits init() explicitly.
void storage.init();
