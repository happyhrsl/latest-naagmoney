// ============================================================================
// SKIN PACKS — SHARED (shop UI + server grant on purchase)
// Verbatim port of venom-arena-client/src/lib/snake/skin-packs.ts.
// ----------------------------------------------------------------------------
// The full paid collection (924 catalog + 63 premium) is partitioned three
// ways:
//   • Starter  ($4.99 each) — split into 10 disjoint packs (~99 skins each)
//   • Legendary($9.99 each) — split into 3  disjoint packs (~329 skins each)
//   • Founder's($19.99)     — every skin in one pack
// Within a tier the packs never share a skin. Allocation is deterministic
// (round-robin within each rarity, ids sorted) so the client preview and the
// server grant always agree.
// ============================================================================

import { NEON_ECONOMY, type NeonRarity } from '@/lib/game/neon-economy.generated';
import { ALL_COSMETICS } from '@/lib/game-config';

export type PackTier = 'starter' | 'legendary' | 'founders';
export const STARTER_PACK_COUNT = 10;
export const LEGENDARY_PACK_COUNT = 3;

export interface PackSummary {
  rare: number;
  epic: number;
  legendary: number;
  total: number;
}

/** Stable ordered list of every paid skin id with its rarity. */
function allPaidSkins(): { id: string; r: NeonRarity }[] {
  const out: { id: string; r: NeonRarity }[] = [];
  for (const [id, e] of Object.entries(NEON_ECONOMY)) out.push({ id, r: e.r });
  // Premium manufactured skins are all legendary (repriced 2026-12-16).
  for (const c of ALL_COSMETICS) if (c.type === 'skin') out.push({ id: c.id, r: 'legendary' });
  return out;
}

/** Partition all skins into `groupCount` disjoint packs, balanced per rarity. */
function buildPacks(groupCount: number): string[][] {
  const byRarity: Record<NeonRarity, string[]> = { rare: [], epic: [], legendary: [] };
  for (const s of allPaidSkins()) byRarity[s.r].push(s.id);
  (['rare', 'epic', 'legendary'] as NeonRarity[]).forEach((r) => byRarity[r].sort());

  const packs: string[][] = Array.from({ length: groupCount }, () => []);
  (['rare', 'epic', 'legendary'] as NeonRarity[]).forEach((r) => {
    byRarity[r].forEach((id, idx) => packs[idx % groupCount].push(id));
  });
  return packs;
}

const STARTER_PACKS = buildPacks(STARTER_PACK_COUNT);
const LEGENDARY_PACKS = buildPacks(LEGENDARY_PACK_COUNT);
const FOUNDERS_PACK = allPaidSkins().map((s) => s.id);

/** The skin ids inside a given pack. `index` is 0-based; ignored for founders. */
export function packSkinIds(tier: PackTier, index = 0): string[] {
  if (tier === 'founders') return FOUNDERS_PACK;
  if (tier === 'legendary') return LEGENDARY_PACKS[index] ?? [];
  return STARTER_PACKS[index] ?? [];
}

export function packSummary(tier: PackTier, index = 0): PackSummary {
  const ids = packSkinIds(tier, index);
  const s: PackSummary = { rare: 0, epic: 0, legendary: 0, total: ids.length };
  for (const id of ids) {
    const r = NEON_ECONOMY[id]?.r ?? 'legendary'; // manufactured ids → legendary
    s[r]++;
  }
  return s;
}

/** How many packs a tier has (1 for founders). */
export function packCount(tier: PackTier): number {
  if (tier === 'starter') return STARTER_PACK_COUNT;
  if (tier === 'legendary') return LEGENDARY_PACK_COUNT;
  return 1;
}
