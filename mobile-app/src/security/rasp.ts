// ============================================================================
// rasp.ts — Security Playbook Layer 3 v2 (freeRASP + Play Integrity) and
//           Layer 5 (HMAC-signed security signals)
// ============================================================================
// Pairs with the server endpoint POST /api/security/signal
// (venom-arena-client: src/app/api/security/signal/route.ts).
//
// What this module does, in boot order:
//   1. Mints a stable, random, non-PII install id (once).
//   2. Enrolls an HMAC signal key with the server (once; 7-day TTL, renewed
//      transparently). The RAW key is persisted only in expo-secure-store
//      (Android Keystore / iOS Keychain); the server stores only its
//      SHA-256 hash, which doubles as the shared HMAC key on both sides.
//   3. Starts freeRASP (native only) and forwards every threat callback
//      (root/hooks/debugger/emulator/screenshot/bootloader/…) as a signed
//      signal. Signature/config checks REQUIRE the release certificate
//      hashes — see RELEASE_CERT_SHA256 in config/env.ts.
//   4. Android: Play Integrity verdict via @expo/app-integrity (official
//      SDK-58 module), gated on EXPO_PUBLIC_CLOUD_PROJECT_NUMBER — Google
//      assigns the cloud project number when Play Console is set up.
//   5. Emits the anti-tamper.ts emulator fingerprint as a signal too.
//
// HARD RULES (unchanged from v1):
//   • Security telemetry must NEVER block, crash, or delay gameplay. Every
//     step is fire-and-forget with its own catch.
//   • Detect-and-log/flag semantics only — nothing is killed or blocked.
//     Enforcement comes later, from server-verified Play Integrity verdicts
//     (needs the operator's Google Cloud service account; documented in
//     docs/SECURITY-ROADMAP-6-LAYERS.md).
//   • Web builds: this module is a NO-OP (the web client is not a tamper
//     surface; native modules are lazy-required so the web export stays
//     clean and freeRASP/Integrity code never executes on web).
// ============================================================================

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { apiUrl } from '@/lib/api';
import { storage } from '@/lib/storage';
import { APP_VERSION, CLOUD_PROJECT_NUMBER, RELEASE_CERT_SHA256, FREERASP_IOS_TEAM_ID } from '@/config/env';
import { collectSignals } from '@/security/anti-tamper';
import { hmacSha256Hex, sha256Hex } from '@/security/sha256';

// Local declaration (mirrors anti-tamper.ts) — set by Metro at bundle time.
declare const __DEV__: boolean;

const SECURE_STORE_KEY = 'nm.rasp.signalkey.v1';
const DEVICE_ID_KEY = 'nm.rasp.deviceid.v1';
const SAME_TYPE_THROTTLE_MS = 30_000; // max one signal per type per 30s

interface EnrolledKey {
  keyId: string;
  key: string;
  keyHash: string; // sha256(key) — the HMAC key both sides use
  expiresAt: number;
}

let enrolled: EnrolledKey | null = null;
let enrolling: Promise<EnrolledKey | null> | null = null;
const lastSentAt = new Map<string, number>();
let bootDone = false;

function isNative(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

function isDev(): boolean {
  try {
    return typeof __DEV__ !== 'undefined' ? __DEV__ : false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Install id — random, stable, no device fingerprinting (privacy by design).
// ---------------------------------------------------------------------------

function getDeviceId(): string {
  const existing = storage.getItem(DEVICE_ID_KEY);
  if (existing && /^[0-9a-f]{32}$/.test(existing)) return existing;
  const fresh = randomHex(16);
  try {
    storage.setItem(DEVICE_ID_KEY, fresh);
  } catch {
    // storage unavailable — fall through with a per-session id
  }
  return fresh;
}

function randomHex(bytes: number): string {
  let out = '';
  for (let i = 0; i < bytes * 2; i++) {
    out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Secure persistence for the enrolled key (Keystore/Keychain-backed).
// ---------------------------------------------------------------------------

async function loadEnrolledKey(): Promise<EnrolledKey | null> {
  if (enrolled) return enrolled;
  try {
    const raw = await SecureStore.getItemAsync(SECURE_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { keyId?: string; key?: string; expiresAt?: number };
      if (
        parsed.keyId &&
        parsed.key &&
        typeof parsed.expiresAt === 'number' &&
        parsed.expiresAt > Date.now() + 60_000
      ) {
        enrolled = { keyId: parsed.keyId, key: parsed.key, keyHash: sha256Hex(parsed.key), expiresAt: parsed.expiresAt };
        return enrolled;
      }
    }
  } catch {
    // SecureStore unavailable (or malformed) — re-enroll below
  }
  return null;
}

async function persistEnrolledKey(k: EnrolledKey): Promise<void> {
  enrolled = k;
  try {
    await SecureStore.setItemAsync(
      SECURE_STORE_KEY,
      JSON.stringify({ keyId: k.keyId, key: k.key, expiresAt: k.expiresAt }),
    );
  } catch {
    // In-memory only for this session — next boot re-enrolls (fine: the
    // server keeps the old key valid until TTL).
  }
}

/** Enroll (or reuse) the HMAC signal key. Returns null if the server is unavailable. */
async function ensureEnrolledKey(): Promise<EnrolledKey | null> {
  if (!isNative()) return null;
  if (enrolled) return enrolled;
  if (enrolling) return enrolling;
  enrolling = (async () => {
    const existing = await loadEnrolledKey();
    if (existing) return existing;
    try {
      const res = await fetch(apiUrl('/api/security/signal'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'enroll', platform: Platform.OS, deviceId: getDeviceId() }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { keyId?: string; key?: string; expiresAt?: string };
      if (!data.keyId || !data.key) return null;
      const enrolledKey: EnrolledKey = {
        keyId: data.keyId,
        key: data.key,
        keyHash: sha256Hex(data.key),
        expiresAt: data.expiresAt ? Date.parse(data.expiresAt) : Date.now() + 7 * 24 * 3600_000,
      };
      await persistEnrolledKey(enrolledKey);
      return enrolledKey;
    } catch {
      return null; // offline/first-launch before backend reachable — retry next boot
    } finally {
      enrolling = null;
    }
  })();
  return enrolling;
}

// ---------------------------------------------------------------------------
// Signed signal delivery (Layer 5: timestamped HMAC per request).
// ---------------------------------------------------------------------------

/**
 * Send one signed security signal. Fire-and-forget: resolves immediately,
 * never throws. Throttled per type so threat storms cannot flood the API.
 */
export function sendSecuritySignal(
  type: string,
  details?: Record<string, unknown>,
  verdict?: 'pass' | 'fail' | 'unverified' | 'unknown',
): void {
  if (!isNative()) return;
  void (async () => {
    try {
      const k = await ensureEnrolledKey();
      if (!k) return; // not enrolled yet — freeRASP v6 will re-fire on later events
      const now = Date.now();
      const last = lastSentAt.get(type) ?? 0;
      if (now - last < SAME_TYPE_THROTTLE_MS) return;
      lastSentAt.set(type, now);

      const s = collectSignals();
      const payload = {
        mode: 'signal',
        type,
        platform: Platform.OS,
        appVersion: APP_VERSION,
        deviceModel: s.deviceModel,
        osVersion: s.osVersion,
        deviceId: getDeviceId(),
        verdict,
        details,
      };
      const raw = JSON.stringify(payload);
      const ts = String(now);
      const sig = hmacSha256Hex(k.keyHash, `${ts}.${raw}`);
      await fetch(apiUrl('/api/security/signal'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signal-key-id': k.keyId,
          'x-signal-ts': ts,
          'x-signal-sig': sig,
        },
        body: raw,
      });
    } catch {
      // telemetry must never surface an error to the user
    }
  })();
}

// ---------------------------------------------------------------------------
// freeRASP (Layer 3 v2) — threat callbacks → signed signals.
// ---------------------------------------------------------------------------

interface FreeRaspModule {
  setThreatListeners(actions: Record<string, (...args: unknown[]) => void>): Promise<void>;
  talsecStart(config: {
    watcherMail: string;
    isProd: boolean;
    killOnBypass: boolean;
    androidConfig: { packageName: string; certificateHashes: string[]; supportedAlternativeStores?: string[] };
    iosConfig?: { appBundleIds: string[]; appTeamId: string };
  }): Promise<void>;
}

async function startFreeRasp(): Promise<void> {
  // Lazy require — never executed on web; a missing native module (e.g. a
  // build that predates the dependency) degrades to no-op with one log line.
  let freerasp: FreeRaspModule | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    freerasp = require('freerasp-react-native') as FreeRaspModule;
  } catch {
    console.warn('[security] freeRASP native module unavailable — threat detection disabled');
    return;
  }
  if (!freerasp) return;

  const certHashes = RELEASE_CERT_SHA256.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (certHashes.length === 0) {
    // PROD-mode Talsec (isProd=true, which every release build is) requires at
    // least one certificate hash — starting it with an empty hash list hands
    // the native SDK an invalid production config. Until the operator sets
    // EXPO_PUBLIC_RELEASE_CERT_SHA256, skip the start entirely: appIntegrity
    // could not fire anyway, and "detect-and-log, never block" is the rule.
    console.warn('[security] RELEASE_CERT_SHA256 not set — skipping freeRASP start (prod config requires >=1 cert hash)');
    return;
  }

  const threat = (type: string, details?: Record<string, unknown>) =>
    sendSecuritySignal(type, details, 'fail');

  try {
    await freerasp.setThreatListeners({
      privilegedAccess: () => threat('privileged_access'),
      debug: () => threat('debugger'),
      simulator: () => threat('simulator'),
      appIntegrity: () => threat('app_integrity', { note: 'signature mismatch — possible repackage/clone' }),
      unofficialStore: () => threat('unofficial_store'),
      hooks: () => threat('hooks', { note: 'frida/xposed-like hooking' }),
      deviceBinding: () => threat('device_binding'),
      deviceID: () => threat('device_id_change'),
      passcode: () => threat('passcode_change'),
      secureHardwareNotAvailable: () => threat('secure_hardware_missing'),
      obfuscationIssues: () => threat('obfuscation_issue'),
      devMode: () => threat('dev_mode'),
      systemVPN: () => threat('system_vpn'),
      malware: (apps) => {
        const list = Array.isArray(apps)
          ? (apps as Array<{ packageInfo?: { packageName?: string } }>)
              .map((a) => a?.packageInfo?.packageName)
              .filter((p): p is string => typeof p === 'string')
          : [];
        sendSecuritySignal('malware', { packages: list.slice(0, 10) }, 'fail');
      },
      adbEnabled: () => threat('adb_enabled'),
      screenshot: () => sendSecuritySignal('screenshot'),
      screenRecording: () => threat('screen_recording'),
      multiInstance: () => threat('multi_instance'),
      timeSpoofing: () => threat('time_spoofing'),
      locationSpoofing: () => threat('location_spoofing'),
      unsecureWifi: () => sendSecuritySignal('unsecure_wifi'),
      automation: () => threat('automation'),
      bootloader: () => threat('bootloader_unlocked'),
    });

    const config: Parameters<FreeRaspModule['talsecStart']>[0] = {
      watcherMail: 'naagmoney@support.com',
      isProd: !isDev(),
      killOnBypass: false, // detect-and-flag only — a false positive must not brick a device
      androidConfig: {
        packageName: 'com.naagmoney.game',
        certificateHashes: certHashes,
        supportedAlternativeStores: [], // Google Play only
      },
    };
    if (Platform.OS === 'ios') {
      if (!FREERASP_IOS_TEAM_ID) {
        console.warn('[security] FREERASP_IOS_TEAM_ID not set — iOS freeRASP start skipped');
        return;
      }
      config.iosConfig = { appBundleIds: ['com.naagmoney.game'], appTeamId: FREERASP_IOS_TEAM_ID };
    }
    await freerasp.talsecStart(config);
    sendSecuritySignal('rasp_started', { certHashesConfigured: certHashes.length > 0 }, 'pass');
  } catch (e) {
    console.warn('[security] freeRASP start failed (non-fatal):', e instanceof Error ? e.message : e);
  }
}

// ---------------------------------------------------------------------------
// Play Integrity (Android) via @expo/app-integrity — official SDK-58 module.
// ---------------------------------------------------------------------------

async function requestPlayIntegrity(): Promise<void> {
  if (Platform.OS !== 'android' || !CLOUD_PROJECT_NUMBER) {
    if (Platform.OS === 'android' && !CLOUD_PROJECT_NUMBER && !isDev()) {
      console.warn('[security] CLOUD_PROJECT_NUMBER not set — Play Integrity skipped');
    }
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const integrity = require('@expo/app-integrity') as {
      prepareIntegrityTokenProviderAsync(cloudProjectNumber: string): Promise<void>;
      requestIntegrityCheckAsync(requestHash: string): Promise<string>;
    };
    await integrity.prepareIntegrityTokenProviderAsync(CLOUD_PROJECT_NUMBER);
    const requestHash = sha256Hex(getDeviceId()).slice(0, 64);
    const token = await integrity.requestIntegrityCheckAsync(requestHash);
    // Stored server-side as verdict 'unverified' until the Google service
    // account decode step is wired (needs operator's GCP credentials).
    sendSecuritySignal('integrity_verdict', { requestHash, integrityToken: token }, 'unverified');
  } catch (e) {
    console.warn('[security] Play Integrity check failed (non-fatal):', e instanceof Error ? e.message : e);
  }
}

// ---------------------------------------------------------------------------
// Boot entry — called once from App.tsx.
// ---------------------------------------------------------------------------

export function initRaspTelemetry(): void {
  if (bootDone || !isNative()) return;
  bootDone = true;
  void (async () => {
    try {
      await ensureEnrolledKey();

      // Emulator fingerprint from anti-tamper v1 (release builds only).
      const s = collectSignals();
      if (!s.dev && s.emulator) {
        sendSecuritySignal('emulator_fingerprint', { source: 'anti-tamper-v1' }, 'fail');
      }

      await startFreeRasp();
      await requestPlayIntegrity();
    } catch {
      // absolute containment: telemetry must never break boot
    }
  })();
}
