// Shared color helpers used across snake atlas + face-cosmetics modules.
// Created to remove verbatim duplication of `hexToRgb` between
// src/lib/snake/atlas.ts and src/lib/snake/face-cosmetics.ts.

/** Parse a hex color string (e.g. "#ff0000" or "ff0000") to [r, g, b]. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}
