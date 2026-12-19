// ============================================================================
// skins.ts — Skin registry (native port, Skia-rendering oriented)
// ============================================================================
// The web builds OffscreenCanvas sprite atlases per skin (atlas.ts, 1042
// lines). Skia is faster at gradient blitting, so the native renderer draws
// snakes with GPU gradient circles along the path (visually equivalent to the
// web's renderSnakeFallback — same colors, same rarity glow) plus a gradient
// head. Skin metadata below is 1:1 with the web's DEFAULT_SKINS.

import type { SkinRarity } from './types';
import {
  getCustomSkinData,
  loadLocalCustomSkinState,
  type LocalCustomSkinState,
} from './custom-skins';
import { PRESET_SKINS, PREMIUM_COSMETIC_SKINS } from './preset-skins';
import { PASS_FREE_COSMETICS, PASS_ELITE_COSMETICS } from '../game-config';
import type { Skin as ConfigSkin } from '../game-config';
import { getPresetVisualProps, getPatternVisualProps } from './preset-visuals';
import type { PresetVisualProps } from './preset-visuals';
// S2 NEON SERPENTS: register the full ns-*/nsx-* catalog (893 web entries —
// 56 basics + 837 premium incl. code-drawn premium seg/head pipelines) into
// this native registry so getPlayerSkinAsset resolves server currentSkin ids
// exactly like the web's skin-registry.ts neonSkinMap block (:157-194).
import { ALL_NEON_SKINS } from './neon-serpents';
import type { NeonSkinDef } from './neon-serpents';

export interface SkinAsset {
  id: string;
  name: string;
  rarity: SkinRarity;
  bodyColor: string;
  headColor: string;
  accentColor: string;
  pattern: string;
  animation: string;
  hasParticles?: boolean;
  /** FULL web visual props (per-segment colors, body shape, taper, glow) —
   *  attached from the generated preset-visuals catalog so the Skia renderers
   *  can draw preset/pattern skins exactly like the website. */
  visual?: PresetVisualProps;
}

/** Rarity glow colors — matches the web's rarity halo palette. */
export const RARITY_GLOW: Record<SkinRarity, string> = {
  common: '#94a3b8',
  uncommon: '#22c55e',
  rare: '#3b82f6',
  epic: '#a855f7',
  legendary: '#eab308',
  mythic: '#ec4899',
  divine: '#fbbf24',
};

export const RARITY_LABEL: Record<SkinRarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythic: 'Mythic',
  divine: 'Divine',
};

/** The 10 built-in default skins (1:1 with web atlas.ts DEFAULT_SKINS). */
export const DEFAULT_SKINS: SkinAsset[] = [
  { id: 'skin-viper-green', name: 'Viper Green', rarity: 'common', bodyColor: '#22c55e', headColor: '#16a34a', accentColor: '#4ade80', pattern: 'gradient', animation: 'none' },
  { id: 'skin-coral-red', name: 'Coral Red', rarity: 'common', bodyColor: '#ef4444', headColor: '#dc2626', accentColor: '#fca5a5', pattern: 'striped', animation: 'none' },
  { id: 'skin-ocean-blue', name: 'Ocean Blue', rarity: 'common', bodyColor: '#0ea5e9', headColor: '#0284c7', accentColor: '#7dd3fc', pattern: 'spotted', animation: 'none' },
  { id: 'skin-royal-purple', name: 'Royal Purple', rarity: 'rare', bodyColor: '#a855f7', headColor: '#9333ea', accentColor: '#d8b4fe', pattern: 'gradient', animation: 'none' },
  { id: 'skin-golden', name: 'Golden', rarity: 'rare', bodyColor: '#eab308', headColor: '#ca8a04', accentColor: '#fef08a', pattern: 'spiral', animation: 'none' },
  { id: 'skin-shadow', name: 'Shadow', rarity: 'rare', bodyColor: '#374151', headColor: '#1f2937', accentColor: '#9ca3af', pattern: 'striped', animation: 'none' },
  { id: 'skin-neon-pink', name: 'Neon Pink', rarity: 'epic', bodyColor: '#ec4899', headColor: '#db2777', accentColor: '#f9a8d4', pattern: 'pulse', animation: 'pulse' },
  { id: 'skin-arctic', name: 'Arctic', rarity: 'epic', bodyColor: '#67e8f9', headColor: '#22d3ee', accentColor: '#cffafe', pattern: 'gradient', animation: 'flow' },
  { id: 'skin-lava-core', name: 'Lava Core', rarity: 'epic', bodyColor: '#dc2626', headColor: '#f97316', accentColor: '#fbbf24', pattern: 'lava', animation: 'lava' },
  { id: 'skin-cyber-phantom', name: 'Cyber Phantom', rarity: 'legendary', bodyColor: '#06b6d4', headColor: '#8b5cf6', accentColor: '#22d3ee', pattern: 'cyber', animation: 'cyberpulse', hasParticles: true },
];

const registry = new Map<string, SkinAsset>();
// Register EVERY skin a website account can own: the 10 atlas defaults + the
// full web catalog (73 free presets + legacy stock + premium shop skins) +
// the 40 season-pass cosmetics (B3). Without this, a player whose web account
// wears e.g. 'preset-lion' or 'pass-f1-ember-worm' would fall back to
// Viper Green in the native app (and SkiaWorldRenderer used to CLOBBER the
// worn skin onto the self snake's color/headColor/rarity).
// Each entry is enriched with the FULL web visual props (colors/shape/taper/
// glow) from preset-visuals so the renderer can paint per-segment cycling,
// shape overrides and boost-gated glow exactly like the website.
for (const s of [...DEFAULT_SKINS, ...PRESET_SKINS, ...PREMIUM_COSMETIC_SKINS]) {
  const visual = getPresetVisualProps(s.id) ?? getPatternVisualProps(s.id) ?? undefined;
  registry.set(s.id, visual ? { ...s, visual } : s);
}

// ─── B3(a): season-pass skins → registry (web skin-registry.ts parity) ──────
// The web registers PASS_FREE_COSMETICS + PASS_ELITE_COSMETICS through the
// same registerCosmeticSkin path as premium shop skins. All 40 pass ids ALSO
// exist in the demo-skin catalog, so the render pipeline draws them through
// the faithful demo renderer (getDemoSkin resolves first); this registry
// entry only guarantees getPlayerSkinAsset never falls back to Viper Green.

/** Rarity from cost (web skin-registry.ts:15-21 — 1:1). */
function rarityFromCost(cost: number): SkinRarity {
  if (cost === 0) return 'common';
  if (cost <= 200) return 'common';
  if (cost <= 500) return 'rare';
  if (cost <= 1000) return 'epic';
  return 'legendary';
}

/** Pattern passthrough/rename (web skin-registry.ts mapCosmeticPattern). */
function mapCosmeticPattern(pattern?: string): SkinAsset['pattern'] {
  switch (pattern) {
    case 'cracks':
    case 'facets':
    case 'circuit':
    case 'starfield':
    case 'sheen':
    case 'mottle':
    case 'rgbSplit':
    case 'interference':
    case 'edgeLight':
    case 'spots':
    case 'arcs':
    case 'ermine':
    case 'rings':
    case 'waves':
    case 'runes':
    case 'chevron':
    case 'scales':
    case 'bolt':
      return pattern;
    case 'neon': return 'spotted';
    case 'rainbow': return 'gradient';
    case 'camo': return 'spotted';
    case 'metallic': return 'solid';
    default: return 'solid';
  }
}

/** Animation from pattern + cost (web skin-registry.ts mapCosmeticAnimation). */
function mapCosmeticAnimation(pattern?: string, cost?: number): SkinAsset['animation'] {
  if (cost !== undefined && cost >= 1200) return 'glow';
  switch (pattern) {
    case 'neon': return 'pulse';
    case 'rainbow': return 'flow';
    default: return 'none';
  }
}

function registerCosmeticSkin(item: ConfigSkin): void {
  const bodyColor = item.color;
  const headColor = item.secondaryColor ?? bodyColor;
  const accentColor = lightenHex(bodyColor, 0.4);
  const pattern = mapCosmeticPattern(item.pattern);
  const animation = mapCosmeticAnimation(item.pattern, item.cost);
  const rarity = item.rarity ?? rarityFromCost(item.cost);
  registry.set(item.id, {
    id: item.id,
    name: item.name,
    rarity,
    bodyColor,
    headColor,
    accentColor,
    pattern,
    animation,
  });
}

for (const item of PASS_FREE_COSMETICS) {
  if (item.type === 'skin') registerCosmeticSkin(item);
}
for (const item of PASS_ELITE_COSMETICS) {
  if (item.type === 'skin') registerCosmeticSkin(item);
}

// Legacy manufactured-skin ids ('skin-fish', 'skin-lion', 'skin-motorbike',
// 'skin-coin') resolve to their free preset twins so accounts that still wear
// one keep rendering it after the 2026-09-05 premium-shop relocation.
// Mirror of the web's LEGACY_SKIN_ALIAS (cosmetics-types.ts:924-933) and its
// registry registration (skin-registry.ts:147-155).
export const LEGACY_SKIN_ALIAS: Record<string, string> = {
  'skin-fish': 'preset-fish',
  'skin-lion': 'preset-lion',
  'skin-motorbike': 'preset-motorbike',
  'skin-coin': 'preset-coin',
};

/** Map a legacy manufactured skin id onto its free preset twin. */
export function resolveLegacySkinId(skinId: string): string {
  return LEGACY_SKIN_ALIAS[skinId] ?? skinId;
}

for (const [legacyId, targetId] of Object.entries(LEGACY_SKIN_ALIAS)) {
  const target = registry.get(targetId);
  if (target && !registry.has(legacyId)) {
    registry.set(legacyId, { ...target, id: legacyId });
  }
}

// ─── S2: NEON SERPENTS catalog → registry (web skin-registry.ts:157-194 1:1) ─

/** Premium category → rarity (web skin-registry.ts premiumNeonRarity :162-180).
 *  Flashy collections read as legendary; the rest epic/rare. */
function premiumNeonRarity(cat: string | undefined): SkinRarity {
  switch (cat) {
    case 'Vehicles':
    case 'Treasure':
    case 'Mythic':
      return 'legendary';
    case 'Space':
    case 'Sea':
    case 'Games':
    case 'Fantasy':
    case 'Tech':
    case 'Winged':
    case 'Neon':
    case 'Creatures':
      return 'epic';
    default:
      return 'rare';
  }
}

/**
 * Neon def → registry SkinAsset. bodyColor/headColor = first catalog color,
 * accent = second (or first), pattern 'neon', animation = anim?.k (flow /
 * pulse / chase / glitch). The GAME renderer bypasses these flat props (the
 * neon branch in snake-render-core resolves the full NeonSkinDef), but shop
 * inventory/ownership flows and every non-neon consumer keep working.
 */
function neonSkinAsset(ns: NeonSkinDef): SkinAsset {
  const bodyColor = ns.c[0] || '#4ade80';
  return {
    id: ns.id,
    name: ns.name,
    rarity: ns.prem ? premiumNeonRarity(ns.cat) : ns.anim ? 'epic' : 'common',
    bodyColor,
    headColor: bodyColor,
    accentColor: ns.c[1] || bodyColor,
    pattern: 'neon',
    animation: ns.anim ? ns.anim.k : 'none',
  };
}

// Registered AFTER presets/legacy so ns-*/nsx- ids (disjoint id space) coexist
// without shadowing anything — resolution order custom → self lab → registry
// preserves the web getActiveSkin priority (custom lab > server currentSkin;
// neon IS the server currentSkin domain).
for (const ns of ALL_NEON_SKINS) {
  if (!registry.has(ns.id)) registry.set(ns.id, neonSkinAsset(ns));
}

export function registerSkinAsset(skin: SkinAsset): void {
  registry.set(skin.id, skin);
}

export function registerDefaultSkins(): void {
  for (const s of [...DEFAULT_SKINS, ...PRESET_SKINS, ...PREMIUM_COSMETIC_SKINS]) {
    const visual = getPresetVisualProps(s.id) ?? getPatternVisualProps(s.id) ?? undefined;
    registry.set(s.id, visual ? { ...s, visual } : s);
  }
}

/**
 * Full visual props for a skin id (visual-attached registry entry → preset
 * catalog → pattern catalog). Null = plain solid skin (server colors).
 */
export function getSkinVisualProps(skinId: string): PresetVisualProps | null {
  if (!skinId) return null;
  const entry = registry.get(resolveLegacySkinId(skinId));
  if (entry?.visual) return entry.visual;
  return getPresetVisualProps(skinId) ?? getPatternVisualProps(skinId);
}

/** Resolve the visual asset for a snake.
 *  Order: remote/local custom skin → self persisted custom skin → registry skin → default. */
export function getPlayerSkinAsset(
  snakeId: string,
  skinId?: string,
): SkinAsset {
  // Custom (Genetic Lab) skins — remote broadcast or local player state
  const custom = getCustomSkinData(snakeId);
  if (custom && custom.colors.length > 0) {
    return {
      id: `custom:${snakeId}`,
      name: 'Custom',
      rarity: 'epic',
      bodyColor: custom.colors[0] ?? '#22c55e',
      headColor: custom.colors[0] ?? '#16a34a',
      accentColor: custom.colors[1] ?? custom.colors[0] ?? '#4ade80',
      pattern: custom.bodyStyle === 'striped' ? 'striped' : custom.bodyStyle,
      animation: custom.glow ? 'pulse' : 'none',
      hasParticles: custom.glow,
    };
  }

  // D7 SELF-SKIN (web skin-registry.ts:276-300): the game server never echoes
  // your own OP_CUSTOM_SKIN back (server game-server/index.ts:4366 excludes
  // self from the broadcast), so the runtime cache above only holds REMOTE
  // skins. For the LOCAL player's snake, resolve the equipped custom skin
  // from the persisted local state ('venom_custom_skin_state') — exactly like
  // the web's getPlayerSkinAsset reads localStorage for the local player.
  // Self detection mirrors the web's isSelf + ownerTag cross-account guard
  // (render-snake-atlas.tsx:1636-1650):
  //   • offline engine keys the local snake as 'player'
  //     (OfflineGameScreen / ShopPanel registerCustomSkinData('player', …));
  //   • online the server ids the local snake 'player-<userTag>'
  //     (server spawnPlayer) — matched against the state's ownerTag, which
  //     saveLocalCustomSkinState stamps from 'va_player_cache'.
  if (skinId) {
    const local = loadLocalCustomSkinState();
    const isSelfSnake =
      snakeId === 'player' ||
      (!!local?.ownerTag && snakeId === `player-${local.ownerTag}`);
    if (
      isSelfSnake &&
      local &&
      local.useCustomSkin &&
      local.currentSkin === skinId
    ) {
      // Custom lab skin — segments if equipped, web default fallback otherwise
      if (skinId === 'custom-lab-skin') {
        return getCustomLabSkinFromState(local);
      }
      // Custom DB skin (saved via Genetic Lab inventory) — web isCustomDBSkin
      if (
        skinId.startsWith('custom-') &&
        Array.isArray(local.customSkinSegments) &&
        local.customSkinSegments.length > 0
      ) {
        return buildSkinAssetFromSegments(skinId, local.customSkinSegments);
      }
    }
  }

  const found = skinId ? registry.get(resolveLegacySkinId(skinId)) : undefined;
  return found ?? DEFAULT_SKINS[0]!;
}

/** Fallback palette used when the server sends an unknown color string. */
export function fallbackColor(color: string | undefined, isBot: boolean): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return isBot ? '#64748b' : '#d97706';
}

/** Secondary/head color for a snake (server sends `sc`; fall back to accent). */
export function headColorFor(color: string, sc: string | undefined, skin: SkinAsset): string {
  if (sc && /^#[0-9a-fA-F]{6}$/.test(sc)) return sc;
  return skin.headColor;
}

// ─── Self custom-skin asset builders (web skin-registry.ts:317-381 parity) ──

/** Lighten a hex color by `factor` (web cosmetics-utils.ts lightenHex). */
function lightenHex(hex: string, factor: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const nr = Math.round(r + (255 - r) * factor);
  const ng = Math.round(g + (255 - g) * factor);
  const nb = Math.round(b + (255 - b) * factor);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

/** Fallback asset when a lab skin is equipped but has no stored segments
 *  (web getCustomLabSkin default, skin-registry.ts:326-335). */
function defaultLabSkinAsset(): SkinAsset {
  return {
    id: 'custom-lab-skin',
    name: 'Custom Lab Skin',
    rarity: 'rare',
    bodyColor: '#06b6d4',
    headColor: '#a855f7',
    accentColor: '#22d3ee',
    pattern: 'gradient',
    animation: 'glow',
  };
}

/** Custom lab skin from the local persisted state (web getCustomLabSkinFromState). */
function getCustomLabSkinFromState(state: LocalCustomSkinState): SkinAsset {
  const segs = state.customSkinSegments;
  if (segs && segs.length > 0) {
    return buildSkinAssetFromSegments('custom-lab-skin', segs);
  }
  return defaultLabSkinAsset();
}

/** Build a SkinAsset from custom segment data (web buildSkinAssetFromSegments,
 *  skin-registry.ts:357-381 — shape-based pattern + glow animation). */
function buildSkinAssetFromSegments(
  skinId: string,
  segs: Array<{ color: string; shape: string; glow: boolean }>,
): SkinAsset {
  const bodyColor = segs[0].color;
  const headColor = segs[0].color;
  const accentColor = segs.length > 1 ? segs[1].color : lightenHex(bodyColor, 0.3);

  const shapes = new Set(segs.map((s) => s.shape));
  let pattern: SkinAsset['pattern'] = 'solid';
  if (shapes.has('spike')) pattern = 'spotted';
  else if (shapes.has('diamond')) pattern = 'gradient';
  else if (shapes.has('square')) pattern = 'striped';
  else if (segs.some((s) => s.color !== bodyColor)) pattern = 'striped';

  const hasGlow = segs.some((s) => s.glow);

  return {
    id: skinId,
    name: 'Custom Skin',
    rarity: 'rare',
    bodyColor,
    headColor,
    accentColor,
    pattern,
    animation: hasGlow ? 'glow' : 'none',
  };
}
