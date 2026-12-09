// ============================================================================
// POST /api/security/signal — RASP / App-Integrity telemetry ingestion
// (Security Playbook Layer 3 client-RASP + Layer 5 HMAC request signing)
// ============================================================================
// Two modes (single endpoint so the client needs exactly one integration):
//
//   { mode: 'enroll', platform, deviceId }        → { keyId, key, expiresAt }
//       Issues a random 32-byte hex signal key. The RAW key is returned once
//       and never stored; only sha256(key) is kept (it doubles as the shared
//       HMAC key). Optional live session links the key to that player.
//
//   { mode: 'signal', type, platform, ... }       → 202 { accepted, stored }
//       Headers: x-signal-key-id / x-signal-ts / x-signal-sig where sig is
//       HMAC-SHA256(keyHashUtf8, `${ts}.${rawBody}`). Verifies freshness
//       (±10 min), key validity, and signature (constant-time) before
//       persisting an append-only SecuritySignal row.
//
// CSRF: exempt in middleware via SIGNED_WEBHOOK_PATHS — this endpoint
// verifies its OWN HMAC signature (same security model as the Stripe
// webhook; a browser CSRF attacker cannot read or derive the signal key).
//
// Guarantees:
//   • Rate limited per IP (enroll is the expensive path — 10/hour).
//   • Every failure path returns 2xx/4xx JSON — never throws to the client.
//   • No PII stored: playerTag only (already a game identifier), no IPs,
//     no emails; details payload size-capped.
// ============================================================================

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { rateLimit } from '@/lib/api-helpers';
import {
  ensureSecurityTables,
  sha256Hex,
  signalSignature,
  signaturesMatch,
  SIGNAL_KEY_TTL_MS,
  SIGNAL_CLOCK_SKEW_MS,
  MAX_SIGNAL_BODY_BYTES,
} from '@/lib/security-signal';

const PLATFORMS = new Set(['android', 'ios', 'web', 'unknown']);
const MAX_TYPE_LEN = 64;
const MAX_STR_LEN = 128;

function str(v: unknown, max = MAX_STR_LEN): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().slice(0, max);
  return s.length > 0 ? s : undefined;
}

function platformOf(v: unknown): string {
  return PLATFORMS.has(v as string) ? (v as string) : 'unknown';
}

export async function POST(req: NextRequest) {
  // ── rate limits (per IP) ────────────────────────────────────────────────
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limited = rateLimit(`security-signal:${ip}`, 60, 5 * 60 * 1000);
  if (limited) return limited;

  // ── parse raw body (signature covers the EXACT bytes received) ─────────
  const raw = await req.text();
  if (raw.length > MAX_SIGNAL_BODY_BYTES) {
    return NextResponse.json({ error: 'Body too large.' }, { status: 413 });
  }
  const body = (await (async () => {
    try {
      return JSON.parse(raw || '{}') as Record<string, unknown>;
    } catch {
      return {};
    }
  })()) as Record<string, unknown>;

  const mode = body.mode;
  if (mode !== 'enroll' && mode !== 'signal') {
    return NextResponse.json({ error: 'mode must be "enroll" or "signal".' }, { status: 400 });
  }

  // Provisioning is checked for both modes; if the DB is unreachable we
  // still let the client proceed (telemetry is advisory, never blocking).
  const storageReady = await ensureSecurityTables();
  if (!storageReady) {
    return NextResponse.json(
      { accepted: false, stored: false, reason: 'storage_unavailable' },
      { status: 202 },
    );
  }

  // Link to the player when a live session accompanies the call (optional).
  const session = await getSession().catch(() => null);

  // ── ENROLL ──────────────────────────────────────────────────────────────
  if (mode === 'enroll') {
    // Key issuance is the expensive path — tighter limit.
    const enrollLimited = rateLimit(`security-enroll:${ip}`, 10, 60 * 60 * 1000);
    if (enrollLimited) return enrollLimited;

    try {
      const key = crypto.randomBytes(32).toString('hex');
      const row = await db.signalKey.create({
        data: {
          keyHash: sha256Hex(key),
          playerTag: session?.userTag ?? null,
          deviceId: str(body.deviceId, 64) ?? null,
          platform: platformOf(body.platform),
          expiresAt: new Date(Date.now() + SIGNAL_KEY_TTL_MS),
        },
      });
      return NextResponse.json(
        { keyId: row.id, key, expiresAt: row.expiresAt.toISOString() },
        { status: 200 },
      );
    } catch (e) {
      console.error('[security-signal] enroll failed:', e);
      return NextResponse.json(
        { accepted: false, stored: false, reason: 'enroll_failed' },
        { status: 202 },
      );
    }
  }

  // ── SIGNAL (signed) ─────────────────────────────────────────────────────
  const keyId = str(req.headers.get('x-signal-key-id'), 64);
  const ts = str(req.headers.get('x-signal-ts'), 32);
  const sig = str(req.headers.get('x-signal-sig'), 128);
  if (!keyId || !ts || !sig) {
    return NextResponse.json(
      { error: 'x-signal-key-id, x-signal-ts and x-signal-sig headers are required.' },
      { status: 400 },
    );
  }
  const tsNum = Number(ts);
  if (!Number.isSafeInteger(tsNum)) {
    return NextResponse.json({ error: 'Invalid timestamp.' }, { status: 400 });
  }
  if (Math.abs(Date.now() - tsNum) > SIGNAL_CLOCK_SKEW_MS) {
    return NextResponse.json({ error: 'Stale timestamp.' }, { status: 401 });
  }

  let keyRow;
  try {
    keyRow = await db.signalKey.findUnique({ where: { id: keyId } });
  } catch (e) {
    console.error('[security-signal] key lookup failed:', e);
    return NextResponse.json(
      { accepted: false, stored: false, reason: 'storage_unavailable' },
      { status: 202 },
    );
  }
  if (!keyRow || keyRow.revoked || keyRow.expiresAt.getTime() < Date.now()) {
    return NextResponse.json({ error: 'Invalid signal key.' }, { status: 401 });
  }

  const expected = signalSignature(keyRow.keyHash, ts, raw);
  if (!signaturesMatch(expected, sig)) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }

  // Mark key usage (fire-and-forget — must not delay the response).
  void db.signalKey
    .update({ where: { id: keyId }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  // ── validate signal payload ─────────────────────────────────────────────
  const type = str(body.type, MAX_TYPE_LEN);
  if (!type) {
    return NextResponse.json({ error: 'type is required.' }, { status: 400 });
  }
  const verdictRaw = str(body.verdict, 16);
  const verdict =
    verdictRaw && ['pass', 'fail', 'unverified', 'unknown'].includes(verdictRaw)
      ? verdictRaw
      : undefined;
  const details =
    body.details && typeof body.details === 'object' && !Array.isArray(body.details)
      ? (JSON.parse(JSON.stringify(body.details)) as Prisma.InputJsonValue)
      : undefined;

  try {
    const created = await db.securitySignal.create({
      data: {
        type,
        platform: platformOf(body.platform),
        appVersion: str(body.appVersion, 32) ?? null,
        deviceModel: str(body.deviceModel, 64) ?? null,
        osVersion: str(body.osVersion, 32) ?? null,
        playerTag: session?.userTag ?? keyRow.playerTag ?? null,
        deviceId: str(body.deviceId, 64) ?? keyRow.deviceId ?? null,
        verdict: verdict ?? null,
        details: details ?? undefined,
        keyId,
      },
    });
    return NextResponse.json({ accepted: true, stored: true, id: created.id }, { status: 202 });
  } catch (e) {
    console.error('[security-signal] store failed:', e);
    return NextResponse.json(
      { accepted: true, stored: false, reason: 'storage_unavailable' },
      { status: 202 },
    );
  }
}
