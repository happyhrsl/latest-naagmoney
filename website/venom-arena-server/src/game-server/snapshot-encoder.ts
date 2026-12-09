import { OP, StringTable, StringTable as ST, WriteBuffer } from './protocol';

// Re-export RADIUS_TO_INDEX for convenience
const { RADIUS_TO_INDEX } = ST;

export interface SnapshotData {
  t: number;           // tick
  ts: number;          // authoritative server wall-clock timestamp (ms)
  br: number;          // boundaryRadius
  s: any[];            // snakes array
  f: any[];            // flat food array [x, y, radius, color, magnetized, ...]
  ps: number;          // playerScore
  pk: number;          // playerKills
  st: number[];        // flat star array [x, y, value, id, radius, ...]
  pc: number;          // playerCarriedChips
  m: number[];         // flat minimap array [x, y, score, isBot, ...]
  mode?: 'head-only';  // optional mode flag
  fu?: boolean;         // true when `f` contains a fresh food viewport update
  // ISSUE-3 (owner 2026-12-05: "death converts to food with ~1s delay"):
  // snake ids that died since this connection's last snapshot (already
  // present in the connection's string table). Written as a TRAILING
  // section guarded by header flag 0x08 — legacy readers ignore the tail.
  // The client deletes these corpses the same frame the corpse food ships,
  // instead of holding them frozen for the 600ms vanish grace ON TOP of
  // the food (that overlay was the perceived ~1s conversion delay).
  dd?: string[];
}

// ── Singleton WriteBuffer (avoids per-tick allocation) ───────────────────────

let _wb: WriteBuffer | null = null;
function getWriteBuffer(): WriteBuffer {
  if (!_wb) _wb = new WriteBuffer(65536); // 64KB initial
  _wb.reset();
  return _wb;
}

// ── Cached Minimap binary buffer (pre-encoded once per tick across all players) ──
let _lastMinimapTick = -1;
let _cachedMinimapBytes: Uint8Array | null = null;
let _cachedMinimapLen = 0;

// ── UTF-8 encoder singleton ──────────────────────────────────────────────────

const _encoder = new TextEncoder();

// ── Helpers ──────────────────────────────────────────────────────────────────

function clampI16(v: number): number {
  return v < -32768 ? -32768 : v > 32767 ? 32767 : v | 0;
}

// T49 COLLISION FIX (anti-phantom-tail spine):
// Head-only snapshots carry NO path, so a freshly-visible snake used to be
// reconstructed client-side as a SYNTHETIC STRAIGHT tail of full visual
// length pointing opposite the heading. The server hitbox follows the TRUE
// trail meanwhile — players died crossing a region that rendered EMPTY, and
// the elimination banner showed the bot's phantom "tail extended very big".
// Fix: on FIRST visibility to a player the server embeds a coarse spine of
// the snake's real trail in that snake's snapshot entry (flag 0x10, u8 point
// count, then i16 x/y pairs). Cost: ≤ 40 points × 4 B = 161 B, ONCE per
// snake per player — steady-state snapshots are unchanged.
const SPINE_FLAG_BIT = 0x10;
// SPAWN SHIELD (owner 2026-11-28): bit 5 = shield-remaining u16 follows the
// fixed snake block. Only real players can be shielded (bots never are), so
// the field is absent for every bot in practice — zero bandwidth cost there.
const SHIELD_FLAG_BIT = 0x20;
// ISSUE-3 DEATH LIST: header flag bit 3 — a trailing u16-count + u16
// string-table-indices section follows the minimap. Written LAST so legacy
// readers that stop after the minimap are unaffected.
const DEATH_LIST_FLAG_BIT = 0x08;

// ── Main encoder ─────────────────────────────────────────────────────────────

/**
 * Encode a snapshot object into a binary ArrayBuffer.
 * Uses the stringTable to convert strings to u16 indices.
 * Returns the new string indices that were added (for STRING_TABLE delta).
 */
export function encodeSnapshot(
  data: SnapshotData,
  stringTable: StringTable,
): { buffer: ArrayBuffer; newStrings: number[] } {
  const snakes: any[] = data.s ?? [];
  const foods: any[] = data.f ?? [];
  const stars: number[] = data.st ?? [];
  const minimap: number[] = data.m ?? [];

  const snakeCount = snakes.length;
  const foodCount = Math.floor(foods.length / 5);
  const starCount = Math.floor(stars.length / 5);
  const minimapCount = Math.floor(minimap.length / 4);
  const isHeadOnly = data.mode === 'head-only';

  // ── Track new strings added during Pass 2 (Write) ────────────────────────
  const sizeBefore = stringTable.strings.length;

  // ── Pass 1: Calculate buffer size and allocate ────────────────────────────

  // Header: 1(OP) + 4(tick) + 8(serverTimestamp) + 4(boundaryRadius) + 4(playerScore)
  //       + 2(playerKills) + 4(playerChips) + 1(flags) + 2(snakeCount) + 2(foodCount)
  //       + 2(starCount) + 2(minimapCount) = 36 bytes
  let totalSize = 36;

  // Per snake (full and head-only): 2+2+4+4+4+4+2+2+2+1+1+2+2 = 32 + optional 4 (carriedChips)
  // T49: + optional spine (1 count byte + 4 B per point, ≤ 40 points)
  for (const snake of snakes) {
    totalSize += 2 + 2 + 4 + 4 + 4 + 4 + 2 + 2 + 2 + 1 + 1 + 2 + 2; // 32
    if ((snake.cc ?? 0) > 0) totalSize += 4; // carriedChips
    const sp: number[] | undefined = snake.sp;
    if (sp && sp.length >= 4) totalSize += 1 + Math.floor(sp.length / 2) * 4;
  }

  // Per food (stride 5): 4+4+1+2+1 = 12 bytes
  totalSize += foodCount * 12;

  // Per star (stride 5): 4+4+2+2+1 = 13 bytes
  totalSize += starCount * 15;

  // Per minimap (stride 4): 2+2+2+1 = 7 bytes
  totalSize += minimapCount * 7;

  // ── Pass 3: Write everything ──────────────────────────────────────────────

  const wb = getWriteBuffer();

  // Header
  wb.writeU8(OP.SNAPSHOT);
  wb.writeU32(data.t ?? 0);
  wb.writeF64(data.ts ?? Date.now());
  wb.writeF32(data.br ?? 2000);
  wb.writeF32(data.ps ?? 0);
  wb.writeU16(data.pk ?? 0);
  wb.writeF32(data.pc ?? 0);

  // flags byte: bit 1 = head-only mode; bit 2 = food update present; bit 3 =
  // trailing death-list present (ISSUE-3).
  // A zero foodCount is valid data, so the explicit update bit prevents the
  // client from confusing "no food update this frame" with "zero food exists".
  const deadIds: string[] | undefined = data.dd;
  const hasDeathList = !!deadIds && deadIds.length > 0;
  const flags = (isHeadOnly ? 0x02 : 0x00) | (data.fu ? 0x04 : 0x00) | (hasDeathList ? DEATH_LIST_FLAG_BIT : 0x00);
  wb.writeU8(flags);

  wb.writeU16(snakeCount);
  wb.writeU16(foodCount);
  wb.writeU16(starCount);
  wb.writeU16(minimapCount);

  // ── Snakes ─────────────────────────────────────────────────────────────────

  const mapHalf = data.br ?? 2000; // boundaryRadius used as mapHalf for minimap

  for (const snake of snakes) {
    const snakeIdIdx = stringTable.getOrAdd(String(snake.id ?? ''));
    const nameIdx = stringTable.getOrAdd(String(snake.name ?? ''));
    const colorIdx = stringTable.getOrAdd(String(snake.color ?? ''));
    const headColIdx = stringTable.getOrAdd(String(snake.sc ?? ''));
    const hasCarriedChips = (snake.cc ?? 0) > 0;
    // T49: first-sight spine (real trail sample, head → tail)
    const spine: number[] | undefined = snake.sp;
    const hasSpine = !!(spine && spine.length >= 4);
    // SPAWN SHIELD: remaining protection ms for REAL PLAYERS (0 for bots —
    // bots have no shield). 0-6000 fits u16; only sent when > 0.
    const shieldMs: number = Math.max(0, Math.min(0xffff, Math.trunc(snake.ss ?? 0)));
    const hasShield = shieldMs > 0;

    // flags: bit 0=isPlayer, bit 1=isBot, bit 2=boosting, bit 3=hasCarriedChips,
    //        bit 4=hasSpine (T49), bit 5=hasShieldRemain (V3)
    const snakeFlags: number =
      ((snake.ip ? 1 : 0) << 0) |
      ((snake.ib ? 1 : 0) << 1) |
      ((snake.bo ? 1 : 0) << 2) |
      (hasCarriedChips ? (1 << 3) : 0) |
      (hasSpine ? SPINE_FLAG_BIT : 0) |
      (hasShield ? SHIELD_FLAG_BIT : 0);

    const skinIdx = snake.si != null ? stringTable.getOrAdd(String(snake.si)) : 0xffff;
    const rarityIdx = snake.ra != null ? stringTable.getOrAdd(String(snake.ra)) : 0xffff;

    wb.writeU16(snakeIdIdx);
    wb.writeU16(nameIdx);
    wb.writeF32(snake.hx ?? 0);
    wb.writeF32(snake.hy ?? 0);
    wb.writeF32(snake.angle ?? 0);
    wb.writeU32(Math.trunc(snake.score ?? 0));

    // Always send colorIdx, headColIdx, bodyLen — order must match
    // the client binary parser in game-socket.ts exactly.
    wb.writeU16(colorIdx);
    wb.writeU16(headColIdx);
    wb.writeU16(snake.bl ?? 0);
    wb.writeU8(Math.round((snake.br ?? 1.2) * 10)); // bodyRadius * 10 for 0.1 precision
    wb.writeU8(snakeFlags);
    wb.writeU16(skinIdx);
    wb.writeU16(rarityIdx);

    // SPAWN SHIELD: remaining ms (u16) — reader must consume EXACTLY this.
    if (hasShield) {
      wb.writeU16(shieldMs);
    }

    if (hasCarriedChips) {
      wb.writeF32(snake.cc);
    }

    // T49: spine points — u8 count, then (i16 x, i16 y) pairs, head → tail.
    // Reader must consume EXACTLY what is written: count is written as u8 and
    // re-read verbatim client-side (pairs are ≤ 255 → ≤ 1020 B, bounded).
    if (hasSpine && spine) {
      const pairs = Math.floor(spine.length / 2);
      wb.writeU8(pairs);
      for (let i = 0; i + 1 < pairs * 2; i += 2) {
        wb.writeI16(clampI16(Math.round(spine[i])));
        wb.writeI16(clampI16(Math.round(spine[i + 1])));
      }
    }
  }

  // ── Food (stride 5) ───────────────────────────────────────────────────────

  for (let i = 0; i + 4 < foods.length; i += 5) {
    const x = Number(foods[i]) || 0;
    const y = Number(foods[i + 1]) || 0;
    const radius = Number(foods[i + 2]) || 1.5;
    const colorIdx = stringTable.getOrAdd(String(foods[i + 3] ?? ''));
    const magnetized = foods[i + 4] === 1 ? 1 : 0;

    wb.writeF32(x);
    wb.writeF32(y);
    wb.writeU8(RADIUS_TO_INDEX(radius));
    wb.writeU16(colorIdx);
    wb.writeU8(magnetized);
  }

  // ── Stars (stride 5) ──────────────────────────────────────────────────────

  for (let i = 0; i + 4 < stars.length; i += 5) {
    wb.writeF32(Number(stars[i]) || 0);       // x
    wb.writeF32(Number(stars[i + 1]) || 0);   // y
    // FIX O14: star value as f32 (was u16-clamped at 65535 — high-stakes
    // stars worth 80M+ chips were LABELED 65.5kc on the client while paying
    // their true value; 4 bytes/star keeps labels honest)
    wb.writeF32(Math.max(0, Number(stars[i + 2]) || 0));   // value
    wb.writeU16(Number(stars[i + 3]) || 0);   // id
    wb.writeU8(Number(stars[i + 4]) || 0);    // radius
  }

  // ── Minimap (stride 4) — pre-encoded ONCE per tick across all players ──
  if (minimap.length > 0) {
    if (data.t !== _lastMinimapTick) {
      _lastMinimapTick = data.t;
      const mCount = Math.floor(minimap.length / 4);
      const needed = mCount * 7;
      if (!_cachedMinimapBytes || _cachedMinimapBytes.length < needed) {
        _cachedMinimapBytes = new Uint8Array(needed + 1024);
      }
      const dv = new DataView(_cachedMinimapBytes.buffer, _cachedMinimapBytes.byteOffset, _cachedMinimapBytes.byteLength);
      const safeMapHalf = mapHalf > 0 ? mapHalf : 1;
      let pos = 0;
      for (let i = 0; i + 3 < minimap.length; i += 4) {
        const mx = Number(minimap[i]) || 0;
        const my = Number(minimap[i + 1]) || 0;
        const mscore = Number(minimap[i + 2]) || 0;
        const misBot = minimap[i + 3] ? 1 : 0;

        const cx = clampI16(Math.round((mx / safeMapHalf) * 32767));
        const cy = clampI16(Math.round((my / safeMapHalf) * 32767));

        dv.setInt16(pos, cx, true); pos += 2;
        dv.setInt16(pos, cy, true); pos += 2;
        dv.setUint16(pos, Math.max(0, Math.min(65535, Math.trunc(mscore))), true); pos += 2;
        dv.setUint8(pos, misBot); pos += 1;
      }
      _cachedMinimapLen = pos;
    }
    if (_cachedMinimapBytes) {
      wb.writeBytes(_cachedMinimapBytes.subarray(0, _cachedMinimapLen));
    }
  }

  // ── ISSUE-3: trailing death list (u16 count + u16 string-table indices) ──
  // Written LAST — legacy readers that stop after the minimap ignore it.
  // Every id passed in was already added to this connection's string table
  // while the snake was alive, so getOrAdd never appends new strings here
  // (newStrings stays clean) and the section costs 2 bytes + 2 bytes/death.
  if (hasDeathList && deadIds) {
    wb.writeU16(Math.min(deadIds.length, 0xffff));
    for (let i = 0; i < deadIds.length && i < 0xffff; i++) {
      wb.writeU16(stringTable.getOrAdd(deadIds[i]));
    }
  }

  // ── Return ─────────────────────────────────────────────────────────────────

  const newStrings: number[] = [];
  for (let i = sizeBefore; i < stringTable.strings.length; i++) {
    newStrings.push(i);
  }

  return {
    buffer: wb.toBuffer(),
    newStrings,
  };
}
