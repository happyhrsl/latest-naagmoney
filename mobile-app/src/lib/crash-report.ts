// ============================================================================
// crash-report.ts — on-device crash evidence for TEST builds
// ============================================================================
// Goal: when the app crashes on a real phone, the NEXT launch must SHOW the
// cause on screen (Alert + Copy) so the tester can screenshot it and send it
// back. Two sources are collected:
//   1. Native (Kotlin) uncaught exceptions — written by MainApplication.kt
//      (injected by the CI workflow after expo prebuild) into
//      <external-files>/crash-last.txt, read here via expo-file-system.
//   2. JS uncaught errors — saved to storage by the global ErrorUtils handler
//      installed at boot (before any other module can throw).
// This file is test tooling: it never blocks, never throws, and strips itself
// out of the way (no-op catch-all) if anything it touches is unavailable.
// ============================================================================

import { Platform } from 'react-native';
import { storage } from '@/lib/storage';

const JS_CRASH_KEY = 'nm.crash.last.js.v1';
const NATIVE_CRASH_PATH = 'crash-last.txt';

interface StoredJsCrash {
  message: string;
  stack: string;
  at: number;
}

function isNative(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

// ---------------------------------------------------------------------------
// 1) JS global handler — install FIRST, before App require can throw.
// ---------------------------------------------------------------------------
export function installJsCrashHandler(): void {
  if (!isNative()) return;
  try {
    const g = globalThis as {
      ErrorUtils?: {
        setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void;
        getGlobalHandler?: () => ((e: unknown, fatal?: boolean) => void) | undefined;
      };
    };
    const prev = g.ErrorUtils?.getGlobalHandler?.();
    g.ErrorUtils?.setGlobalHandler((error: unknown, fatal?: boolean) => {
      try {
        const err = error as { message?: string; stack?: string };
        const record: StoredJsCrash = {
          message: String(err?.message ?? error ?? 'unknown JS error'),
          stack: String(err?.stack ?? '').slice(0, 4000),
          at: Date.now(),
        };
        storage.setItem(JS_CRASH_KEY, JSON.stringify(record));
      } catch {
        // never let the reporter itself crash
      }
      // keep RN's default behaviour (release: app dies as before)
      try {
        prev?.(error, fatal);
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore — reporting is best-effort
  }
}

// ---------------------------------------------------------------------------
// 2) Read back + display on next launch.
// ---------------------------------------------------------------------------
export async function showPendingCrashReport(): Promise<void> {
  if (!isNative()) return;
  try {
    const parts: string[] = [];

    // JS crash from previous launch
    const rawJs = storage.getItem(JS_CRASH_KEY);
    if (rawJs) {
      try {
        const rec = JSON.parse(rawJs) as StoredJsCrash;
        parts.push(`[JS error]\n${rec.message}\n${rec.stack}`.slice(0, 1800));
        storage.removeItem?.(JS_CRASH_KEY);
      } catch {
        storage.removeItem?.(JS_CRASH_KEY);
      }
    }

    // Native crash from previous launch (written by injected Kotlin handler)
    try {
      const { File, Paths } = require('expo-file-system');
      const file = new File(Paths.cache, NATIVE_CRASH_PATH);
      if (file.exists) {
        const text = String(file.text()).slice(0, 1800);
        if (text.trim()) parts.push(`[Native crash]\n${text}`);
        file.delete();
      }
    } catch {
      // expo-file-system API differences — try legacy API shape
      try {
        const FS = require('expo-file-system') as {
          documentDirectory?: string | null;
          readAsStringAsync?: (s: string, o?: unknown) => Promise<string>;
          deleteAsync?: (s: string, o?: unknown) => Promise<void>;
        };
        // NOTE: legacy API needs a full URI; Paths API above is preferred.
      } catch {
        // ignore — native file simply won't be shown
      }
    }

    if (parts.length === 0) return;

    const body = parts.join('\n\n———\n\n').slice(0, 3600);
    // Delay so the splash/intro is on screen and the alert is visible.
    setTimeout(() => {
      try {
        const { Alert } = require('react-native');
        Alert.alert(
          'NaagMoney — last crash report (test build)',
          body,
          [
            {
              text: 'Copy report',
              onPress: () => {
                try {
                  const { Clipboard } = require('react-native');
                  Clipboard.setString(body);
                } catch {
                  // ignore
                }
              },
            },
            { text: 'Close', style: 'cancel' },
          ],
          { cancelable: true },
        );
      } catch {
        // ignore
      }
    }, 4000);
  } catch {
    // never crash because of the reporter
  }
}
