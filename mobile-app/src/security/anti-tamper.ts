// ============================================================================
// anti-tamper.ts — Security Playbook Layer 3 (Anti-Tamper & RASP) — v1
// ============================================================================
// HONEST SCOPE (no security theater):
// A JavaScript-only module can never equal native RASP. This file implements
// ONLY the checks that are reliable today WITHOUT adding native modules:
//   • Android emulator detection (Platform.constants build-fingerprint
//     heuristics — covers stock/generic SDK images, Genymotion, Nox,
//     BlueStacks, VMware/VirtualBox).
//   • Detect-and-log semantics: nothing is blocked, because a false positive
//     must NEVER brick a legitimate device. Signals are logged so the
//     operator can correlate abuse reports from the admin dashboard.
//
// What requires native code (documented in docs/SECURITY-ROADMAP-6-LAYERS.md,
// to be enabled after one CI build validates them):
//   • APK signature SHA-256 verification at startup
//   • Installer-source check (com.android.vending vs sideload)
//   • Frida/Xposed/debugger detection → freeRASP or Play Integrity
//   • iOS jailbreak detection
// The server remains the real trust anchor: every chip mutation, commission
// calculation and ad credit is already server-side (Layer 1).

import { Platform } from 'react-native';

// Local declaration so this module type-checks even without RN's global env
// types (Metro injects the real value at bundle time; it is true in dev,
// false in release builds).
declare const __DEV__: boolean;

interface AndroidBuildConstants {
  Brand?: string;
  Manufacturer?: string;
  Model?: string;
  Product?: string;
  Fingerprint?: string;
}

/** Best-effort Android emulator detection via build fingerprint heuristics. */
export function isAndroidEmulator(): boolean {
  if (Platform.OS !== 'android') return false;
  const c = (Platform.constants ?? {}) as AndroidBuildConstants;
  const hay = [c.Brand, c.Manufacturer, c.Model, c.Product, c.Fingerprint]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (hay.length === 0) return false;
  if (/generic|sdk_gphone|emulator|x86_64|vbox|nox|bluestacks|genymotion/.test(hay)) return true;
  // Stock Google SDK images: brand "google" with sdk/emulator markers.
  return c.Brand === 'google' && /sdk|emulator/.test(hay);
}

export interface TamperSignals {
  /** Build fingerprint looks like an Android emulator. */
  emulator: boolean;
  /** True when running a development bundle (checks are skipped). */
  dev: boolean;
  /** Best-effort device model (for signal attribution; no identifiers). */
  deviceModel?: string;
  /** Best-effort OS release (for signal attribution). */
  osVersion?: string;
}

export function collectSignals(): TamperSignals {
  let dev = false;
  try {
    dev = typeof __DEV__ !== 'undefined' ? __DEV__ : false;
  } catch {
    dev = false;
  }
  const c = (Platform.constants ?? {}) as AndroidBuildConstants & { Release?: string };
  const deviceModel = [c.Manufacturer, c.Model].filter(Boolean).join(' ') || undefined;
  const osVersion = Platform.OS === 'android' ? `Android ${c.Release ?? '?'}` : `iOS ${Platform.Version ?? '?'}`;
  return { emulator: isAndroidEmulator(), dev, deviceModel, osVersion };
}

/**
 * Boot-time audit — called once from App.tsx. Dev builds exit immediately
 * (simulators and Expo Go are legitimate development surfaces). Release
 * builds log a single warn line per signal; warn survives the release
 * console-stripping config so it is visible in shipped-build diagnostics.
 */
export function auditStartupSecurity(): void {
  try {
    const s = collectSignals();
    if (s.dev) return;
    if (s.emulator) {
      console.warn('[security] emulator-like device detected (release build) — session flagged locally');
    }
    // Signal delivery to /api/security/signal is handled by rasp.ts
    // (initRaspTelemetry, called from App.tsx alongside this audit).
  } catch {
    // Never throw at boot — security telemetry must not break the app.
  }
}
