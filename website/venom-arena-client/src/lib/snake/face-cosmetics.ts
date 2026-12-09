// Face cosmetics (hats, eyes, mouths, ears, wings, goggles, nose) — RETIRED.
//
// The 19 character-face skins (skin-cf-*) were removed first; the face-
// cosmetics accessories feature is now also retired. This file is a minimal
// no-op stub kept so the two renderers that import these names
// (game-snake-preview.tsx + render-snake-atlas.tsx) don't break — they'll
// just render the snake body without any face cosmetics drawn on top.
//
// The original 1,585-line file (FACE_COSMETICS array + all draw functions +
// getCosmeticsBySlot + writeEquippedCosmetics + SLOT_INFO + the FaceCosmetic/
// CosmeticSlot/CosmeticRarity types) was deleted. If face cosmetics are ever
// re-introduced, rebuild from scratch — don't try to revive the old code.

export type EquippedCosmetics = {
  eyes?: string; mouth?: string; ears?: string; wings?: string;
  nose?: string; hat?: string; goggles?: string;
};

export function getFaceCosmeticById(_id?: string): undefined {
  return undefined;
}

export function readEquippedCosmetics(): EquippedCosmetics | null {
  return null;
}

export function renderEquippedCosmetics(..._args: unknown[]): void {
  // No-op — face cosmetics retired. The snake renders without cosmetics.
}
