// ============================================================================
// Neon Serpents bot-pool skins — DATA-ONLY port of the web catalog.
// ============================================================================
// NATIVE PORT: the web engine imports getNeonBotSkinEntries() from
// neon-serpents.ts (a 1695-line catalog + Canvas2D draw-code module). Hermes
// has no canvas, so the native app ships ONLY the basic bot-pool entries as
// pure data. This module was generated from the web catalog by running
// buildNeonCatalog() (src/lib/snake/neon-serpents-catalog.js) and replicating
// the web's exact id/entry derivation in neon-serpents.ts:
//
//   const seen = new Set();
//   for (const s of _catalog.SKINS) {
//     const isPrem = s.prem === 1;
//     const base = `${isPrem ? 'nsx' : 'ns'}-${slugifyName(s.name)}`;
//     let id = base;
//     for (let k = 2; seen.has(id); k++) id = `${base}-${k}`;
//     seen.add(id);
//     ...NEON_SKINS entry with c = s.c
//   }
//   getNeonBotSkinEntries() = NEON_SKINS.filter((sk) => !sk.prem).map(...)
//
// → the 56 basic `ns-*` catalog skins below, in catalog order. Premium
// `nsx-*` entries are intentionally omitted (bots never use them — they are
// player cosmetics rendered through per-segment code-drawn functions).
//
// Return shape matches the web function exactly:
//   Array<{ skinId: string; bodyColor: string; headColor: string }>
// (engine.ts maps each entry into BOT_SKIN_POOL with accentColor = headColor,
// rarity = 'common' — same as the web).
// ============================================================================

/** [skinId, bodyColor, headColor] — basic `ns-*` catalog skins, catalog order. */
const NEON_BOT_SKIN_DATA: Array<[string, string, string]> = [
  ['ns-grape', '#9a5cf0', '#7b3fd0'],
  ['ns-ocean', '#2b7fff', '#18b4ff'],
  ['ns-ice', '#d8f3ff', '#9fd8ff'],
  ['ns-lime', '#8be32a', '#63c71a'],
  ['ns-rainbow', '#ff4d4d', '#ff9f40'],
  ['ns-coral-reef', '#ff6f61', '#ffb199'],
  ['ns-zebra', '#f4f4f4', '#262626'],
  ['ns-candy', '#ff5fa8', '#ffffff'],
  ['ns-toxic', '#b6ff2a', '#2a2a2a'],
  ['ns-sunset', '#ff5e3a', '#ff9a3a'],
  ['ns-galaxy', '#5b3df0', '#2a1a7a'],
  ['ns-peacock', '#12b5a6', '#1f5fd6'],
  ['ns-lava', '#ff3b1a', '#ffb000'],
  ['ns-panda', '#f8f8f8', '#f8f8f8'],
  ['ns-tiger', '#ff9a1f', '#ff9a1f'],
  ['ns-fox', '#f08a24', '#f08a24'],
  ['ns-frog', '#4fcf4a', '#3fb83a'],
  ['ns-cat', '#9aa3b0', '#9aa3b0'],
  ['ns-beagle', '#b9783c', '#a5662f'],
  ['ns-cow', '#f7f7f7', '#f7f7f7'],
  ['ns-piggy', '#ff9ab5', '#ff8aa8'],
  ['ns-lion', '#e8a23a', '#d28f2c'],
  ['ns-teddy-bear', '#8b5a2b', '#7a4d22'],
  ['ns-bunny', '#f4f4f4', '#ffd9e4'],
  ['ns-dragon', '#d62828', '#b01c1c'],
  ['ns-unicorn', '#ffffff', '#ffd1f0'],
  ['ns-robot', '#cfd5df', '#8d97a8'],
  ['ns-alien', '#7be36a', '#5cc24f'],
  ['ns-ghost', '#f3f6ff', '#dfe6ff'],
  ['ns-pumpkin', '#ff8a1f', '#e06a0a'],
  ['ns-skull', '#efe6d2', '#cfc3a6'],
  ['ns-shark', '#6b8ca3', '#5b7a91'],
  ['ns-monkey', '#8a5a36', '#74482a'],
  ['ns-rainbow-flow', '#ff3b3b', '#ff9f1c'],
  ['ns-neon-pulse', '#00f0ff', '#ff2bd6'],
  ['ns-inferno', '#7a0a00', '#ff3b00'],
  ['ns-frostbite', '#8fd0ff', '#ffffff'],
  ['ns-thunder', '#2a2a4a', '#ffe83a'],
  ['ns-galaxy-swirl', '#2b0f6a', '#7a3cff'],
  ['ns-aurora', '#16d98a', '#2fe6c9'],
  ['ns-gold-rush', '#a87a12', '#ffd34a'],
  ['ns-toxic-bubble', '#5cff2a', '#c8ff2a'],
  ['ns-ocean-wave', '#0b4fa8', '#27b5ff'],
  ['ns-disco-fever', '#ff3b8a', '#ffe14a'],
  ['ns-cyber-glitch', '#00f0ff', '#ff2bd6'],
  ['ns-hologram', '#0a4a5a', '#37e8ff'],
  ['ns-candy-swirl', '#ff4fa0', '#ffffff'],
  ['ns-heartbeat', '#7a0a22', '#ff2d55'],
  ['ns-starry-night', '#0a1244', '#1b2f8a'],
  ['ns-emerald-dragon', '#0e7a3a', '#2fe07a'],
  ['ns-phoenix', '#b0140a', '#ff6a00'],
  ['ns-angel', '#fff8dc', '#ffffff'],
  ['ns-devil', '#3a0010', '#d80f2a'],
  ['ns-matrix', '#031a0a', '#16c24a'],
  ['ns-biolume', '#031c28', '#12e0c0'],
  ['ns-chameleon', '#4fcf4a', '#2fb8d8'],
];

/**
 * Server-safe / bot-pool list of skin ids & colors (web parity — bots stay on
 * the basic `ns-*` catalog skins; premium `nsx-*` are player-cosmetics only).
 */
export function getNeonBotSkinEntries(): Array<{ skinId: string; bodyColor: string; headColor: string }> {
  return NEON_BOT_SKIN_DATA.map(([skinId, bodyColor, headColor]) => ({
    skinId,
    bodyColor,
    headColor,
  }));
}
