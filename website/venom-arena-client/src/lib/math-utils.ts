// Shared math helpers used across atlas + render-snake-atlas (and other modules).
// Created to remove verbatim duplication of `clamp` between
// src/lib/snake/atlas.ts and src/components/game/render-snake-atlas.tsx.

/** Clamp a value between min and max. */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
