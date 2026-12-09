// ============================================================================
// security-signal.ts — RASP / App-Integrity signal ingestion (Layers 3 + 5)
// ============================================================================
// Server half of the native security-telemetry pipeline (naagmoney-native
// src/security/rasp.ts). Design goals, in priority order:
//   1. NEVER break a client: telemetry must not 500 gameplay surfaces.
//   2. ZERO deployment coupling: the tables are self-provisioned below with
//      idempotent `CREATE TABLE IF NOT EXISTS` DDL that matches the Prisma
//      models in prisma/schema.prisma exactly. This repo has NO migration
//      history (production schema is db-push managed), so adding a
//      migrations folder would corrupt `prisma migrate deploy` on the next
//      release. The runtime DDL is additive-only and safe to re-run.
//   3. Raw HMAC keys are NEVER persisted: at enroll time the server returns
//      a random 32-byte hex key and stores only sha256(key). That hash is
//      then used as the shared HMAC key on BOTH sides, so a database leak
//      alone cannot forge signed signals.
//
// Threat model (honest scope): signals are ADVISORY telemetry for the admin
// dashboard (clone/tamper/emulator detection + abuse correlation). They do
// not gate gameplay. Enforcement comes later from server-verified Play
// Integrity verdicts (needs the operator's Google Cloud service account).
// Any actor can enroll and sign "clean" signals — but a clone that trips
// freeRASP on a real device WILL emit the threat signal, which is the
// detection we care about.
// ============================================================================

import crypto from 'crypto';
import { db } from '@/lib/db';

export const SIGNAL_KEY_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const SIGNAL_CLOCK_SKEW_MS = 10 * 60 * 1000; // ±10 min replay window
export const MAX_SIGNAL_BODY_BYTES = 16 * 1024; // 16 KB cap on details

// ---------------------------------------------------------------------------
// One-shot idempotent DDL — mirrors prisma/schema.prisma exactly.
// ---------------------------------------------------------------------------

const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "SecuritySignal" (
     "id"          TEXT NOT NULL,
     "type"        TEXT NOT NULL,
     "platform"    TEXT NOT NULL,
     "appVersion"  TEXT,
     "deviceModel" TEXT,
     "osVersion"   TEXT,
     "playerTag"   TEXT,
     "deviceId"    TEXT,
     "verdict"     TEXT,
     "details"     JSONB,
     "keyId"       TEXT,
     "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "SecuritySignal_pkey" PRIMARY KEY ("id")
   )`,
  `CREATE INDEX IF NOT EXISTS "SecuritySignal_type_createdAt_idx" ON "SecuritySignal"("type", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "SecuritySignal_playerTag_idx" ON "SecuritySignal"("playerTag")`,
  `CREATE INDEX IF NOT EXISTS "SecuritySignal_createdAt_idx" ON "SecuritySignal"("createdAt")`,
  `CREATE TABLE IF NOT EXISTS "SignalKey" (
     "id"         TEXT NOT NULL,
     "keyHash"    TEXT NOT NULL,
     "playerTag"  TEXT,
     "deviceId"   TEXT,
     "platform"   TEXT,
     "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "expiresAt"  TIMESTAMP(3) NOT NULL,
     "lastUsedAt" TIMESTAMP(3),
     "revoked"    BOOLEAN NOT NULL DEFAULT false,
     CONSTRAINT "SignalKey_pkey" PRIMARY KEY ("id")
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "SignalKey_keyHash_key" ON "SignalKey"("keyHash")`,
  `CREATE INDEX IF NOT EXISTS "SignalKey_playerTag_idx" ON "SignalKey"("playerTag")`,
];

let tablesReady: Promise<boolean> | null = null;

/** Provision tables once per process; returns false only if the DB is down. */
export function ensureSecurityTables(): Promise<boolean> {
  if (!tablesReady) {
    tablesReady = (async () => {
      try {
        for (const sql of DDL) {
          await db.$executeRawUnsafe(sql);
        }
        return true;
      } catch (e) {
        console.error('[security-signal] table provisioning failed (will retry next request):', e);
        tablesReady = null; // allow retry
        return false;
      }
    })();
  }
  return tablesReady;
}

// ---------------------------------------------------------------------------
// HMAC primitives — Node side. Client side mirrors these in pure TS
// (naagmoney-native/src/security/sha256.ts) and is validated against
// Node's crypto in CI before shipping.
// ---------------------------------------------------------------------------

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * HMAC-SHA256 over `${ts}.${rawBody}` with the UTF-8 bytes of the hex key
 * string. Mirrors hmacSha256Hex() on the client — keep them in lockstep.
 */
export function signalSignature(keyHexUtf8: string, ts: string, rawBody: string): string {
  return crypto
    .createHmac('sha256', Buffer.from(keyHexUtf8, 'utf8'))
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');
}

/** Constant-time signature compare (length-guarded). */
export function signaturesMatch(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}
