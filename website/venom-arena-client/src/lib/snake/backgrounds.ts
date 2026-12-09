// ============================================================================
// Background Themes — static procedural arena backgrounds (cosmetic only)
// ============================================================================
// 8 fully-static themes (zero per-frame animation, zero particles, zero new
// rAF loops). Each theme is PURE DATA: a base (solid or gradient, cached per
// viewport size), a repeating pattern drawn world-locked with the same
// batched-path discipline as the original grid, and a theme-tinted arena
// boundary + minimap accent.
//
// Readability contract (every theme):
//   - base stays dark; line-pattern alpha ≤ 0.10 so food / snakes / boosts
//     remain the brightest elements on screen
//   - 'bg-neon-hex' (NEON SERPENTS default, owner 2026-12-10) reproduces the
//     reference build's dark hex-tile floor; 'bg-classic-dark' (the original
//     #0a0a0f + 6% white grid) stays available and is the safety fallback if
//     an equipped theme id ever stops resolving.
//
// This module is isomorphic: the equip API imports getBackgroundById() for
// validation, the game render path imports the painters, the shop UI imports
// the catalog + drawBackgroundSample() for WYSIWYG swatches (same code path
// as gameplay → preview can never drift from the real thing).

import { ARENA_GRID_SIZE } from './config';
import type { Camera, Viewport } from './types';

// ─── Types ─────────────────────────────────────────────────────────────────

type BackgroundPatternType =
  | 'grid'      // square grid, both axes (classic / synthwave / blood moon)
  | 'pinstripe' // vertical world-locked lines only (championship gold)
  | 'dunes'     // static sine bands (desert pit)
  | 'dots'      // world-lattice dots (deep ocean)
  | 'hex'       // flat-top hexagon cells (venom pit)
  | 'stars'     // deterministic two-depth star specks (nebula)
  | 'none';

interface BackgroundPattern {
  type: BackgroundPatternType;
  /** 'r,g,b' triple — composed into the precomputed patternStyle */
  rgb: string;
  /** max alpha (≤ 0.10 for line patterns per the readability contract) */
  opacity: number;
  /** world-px spacing; omitted for grid/pinstripe → ARENA_GRID_SIZE */
  size?: number;
  /** optional second glow stroke (neon grid) / second star depth */
  glowRgb?: string;
  glowOpacity?: number;
  /** NEON SERPENTS hex tiles: cell fill tint 'r,g,b' (drawn UNDER the stroke) */
  fillRgb?: string;
  fillOpacity?: number;
}

interface BackgroundBase {
  type: 'solid' | 'linear' | 'radial';
  /** solid: single color; linear: [top, bottom]; radial: [center, edge] */
  colors: string[];
}

export interface BackgroundTheme {
  id: string;
  name: string;
  category?: 'light' | 'dark' | 'vibrant';
  base: BackgroundBase;
  pattern: BackgroundPattern;
  /** boundary ring + minimap accent tint, 'r,g,b' */
  accentRgb: string;
  /** precomputed stroke styles for the 3 boundary rings (0.08 / 0.15 / 0.5) */
  boundaryStrokes: [string, string, string];
  /** precomputed pattern style, e.g. 'rgba(255,255,255,0.06)' */
  patternStyle: string;
  /** precomputed glow style for neon grids / second star depth */
  patternGlowStyle?: string;
  /** precomputed cell fill style for filled hex tiles (Neon Serpents floor) */
  patternFillStyle?: string;
}

// ─── Catalog ───────────────────────────────────────────────────────────────

interface ThemeSpec {
  id: string;
  name: string;
  category?: 'light' | 'dark' | 'vibrant';
  base: BackgroundBase;
  pattern: BackgroundPattern;
  accentRgb: string;
}

function makeTheme(spec: ThemeSpec): BackgroundTheme {
  return {
    ...spec,
    category: spec.category ?? 'dark',
    boundaryStrokes: [
      `rgba(${spec.accentRgb},0.08)`,
      `rgba(${spec.accentRgb},0.15)`,
      `rgba(${spec.accentRgb},0.5)`,
    ],
    patternStyle: `rgba(${spec.pattern.rgb},${spec.pattern.opacity})`,
    patternFillStyle: spec.pattern.fillRgb !== undefined
      ? `rgba(${spec.pattern.fillRgb},${spec.pattern.fillOpacity ?? 1})`
      : undefined,
    patternGlowStyle: spec.pattern.glowRgb
      ? `rgba(${spec.pattern.glowRgb},${spec.pattern.glowOpacity ?? 0.05})`
      : undefined,
  };
}

export const BACKGROUND_THEMES: BackgroundTheme[] = [
  // ── Neon Serpents default floor (owner 2026-12-10) ──
  // Faithful port of the reference build's arena: #161c22 base, dark filled
  // hex tiles (#0e1216 fill, #1f2830 bevel stroke) at the same 26px
  // circumradius, red boundary ring.
  makeTheme({
    id: 'bg-neon-hex',
    name: 'Neon Hex',
    category: 'dark',
    base: { type: 'solid', colors: ['#161c22'] },
    pattern: { type: 'hex', rgb: '31,40,48', opacity: 0.85, size: 52, fillRgb: '14,18,22', fillOpacity: 0.85 },
    accentRgb: '224,42,42',
  }),
  // ── Original Themes (Dark) ──
  makeTheme({
    id: 'bg-classic-dark',
    name: 'Classic Dark',
    category: 'dark',
    base: { type: 'solid', colors: ['#0a0a0f'] },
    pattern: { type: 'grid', rgb: '255,255,255', opacity: 0.06 },
    accentRgb: '239,68,68',
  }),
  makeTheme({
    id: 'bg-neon-synthwave',
    name: 'Neon Synthwave',
    category: 'dark',
    base: { type: 'linear', colors: ['#1a1033', '#0d0a1f'] },
    pattern: { type: 'grid', rgb: '236,72,153', opacity: 0.09, glowRgb: '34,211,238', glowOpacity: 0.05 },
    accentRgb: '236,72,153',
  }),
  makeTheme({
    id: 'bg-venom-pit',
    name: 'Venom Pit',
    category: 'dark',
    base: { type: 'radial', colors: ['#0d1b12', '#050a06'] },
    pattern: { type: 'hex', rgb: '52,211,153', opacity: 0.07, size: 120 },
    accentRgb: '52,211,153',
  }),
  makeTheme({
    id: 'bg-deep-ocean',
    name: 'Deep Ocean',
    category: 'dark',
    base: { type: 'linear', colors: ['#07253a', '#04121e'] },
    pattern: { type: 'dots', rgb: '125,211,252', opacity: 0.1, size: 90 },
    accentRgb: '56,189,248',
  }),
  makeTheme({
    id: 'bg-desert-pit',
    name: 'Desert Pit',
    category: 'dark',
    base: { type: 'linear', colors: ['#2a1f12', '#140f08'] },
    pattern: { type: 'dunes', rgb: '217,119,6', opacity: 0.08, size: 150 },
    accentRgb: '245,158,11',
  }),
  makeTheme({
    id: 'bg-blood-moon',
    name: 'Blood Moon',
    category: 'dark',
    base: { type: 'radial', colors: ['#1c0b10', '#070304'] },
    pattern: { type: 'grid', rgb: '239,68,68', opacity: 0.06 },
    accentRgb: '239,68,68',
  }),
  makeTheme({
    id: 'bg-nebula',
    name: 'Nebula',
    category: 'dark',
    base: { type: 'solid', colors: ['#05050c'] },
    pattern: { type: 'stars', rgb: '196,181,253', opacity: 0.3, size: 170, glowRgb: '129,140,248', glowOpacity: 0.2 },
    accentRgb: '139,92,246',
  }),
  makeTheme({
    id: 'bg-championship-gold',
    name: 'Championship Gold',
    category: 'dark',
    base: { type: 'linear', colors: ['#15130c', '#0a0906'] },
    pattern: { type: 'pinstripe', rgb: '202,138,4', opacity: 0.07, size: 130 },
    accentRgb: '234,179,8',
  }),

  // ── 25 Light Themes (Semi-light, soft pastel & mineral palettes) ──
  makeTheme({
    id: 'bg-ivory-matrix',
    name: 'Ivory Matrix',
    category: 'light',
    base: { type: 'solid', colors: ['#c0cad6'] },
    pattern: { type: 'grid', rgb: '71,85,105', opacity: 0.09 },
    accentRgb: '16,185,129',
  }),
  makeTheme({
    id: 'bg-sakura-blossom',
    name: 'Sakura Blossom',
    category: 'light',
    base: { type: 'linear', colors: ['#d4b4c6', '#c4a0b4'] },
    pattern: { type: 'hex', rgb: '190,24,93', opacity: 0.09, size: 110 },
    accentRgb: '236,72,153',
  }),
  makeTheme({
    id: 'bg-arctic-frost',
    name: 'Arctic Frost',
    category: 'light',
    base: { type: 'linear', colors: ['#a4c8dc', '#8cb8cc'] },
    pattern: { type: 'dots', rgb: '3,105,161', opacity: 0.09, size: 85 },
    accentRgb: '6,182,212',
  }),
  makeTheme({
    id: 'bg-sunlight-meadow',
    name: 'Sunlight Meadow',
    category: 'light',
    base: { type: 'radial', colors: ['#b4cca6', '#9eb890'] },
    pattern: { type: 'grid', rgb: '63,98,18', opacity: 0.09 },
    accentRgb: '132,204,22',
  }),
  makeTheme({
    id: 'bg-lavender-haze',
    name: 'Lavender Haze',
    category: 'light',
    base: { type: 'linear', colors: ['#c4b4d6', '#ae9ec2'] },
    pattern: { type: 'pinstripe', rgb: '126,34,206', opacity: 0.09, size: 120 },
    accentRgb: '168,85,247',
  }),
  makeTheme({
    id: 'bg-desert-sand',
    name: 'Desert Sand',
    category: 'light',
    base: { type: 'linear', colors: ['#d2c2a6', '#bcac90'] },
    pattern: { type: 'dunes', rgb: '180,83,9', opacity: 0.09, size: 140 },
    accentRgb: '245,158,11',
  }),
  makeTheme({
    id: 'bg-paper-blueprint',
    name: 'Paper Blueprint',
    category: 'light',
    base: { type: 'solid', colors: ['#a0bbd6'] },
    pattern: { type: 'grid', rgb: '29,78,216', opacity: 0.09 },
    accentRgb: '37,99,235',
  }),
  makeTheme({
    id: 'bg-pearl-hex',
    name: 'Pearl Hex',
    category: 'light',
    base: { type: 'radial', colors: ['#c2c8d2', '#acb2bc'] },
    pattern: { type: 'hex', rgb: '51,65,85', opacity: 0.09, size: 115 },
    accentRgb: '148,163,184',
  }),
  makeTheme({
    id: 'bg-mint-horizon',
    name: 'Mint Horizon',
    category: 'light',
    base: { type: 'linear', colors: ['#a0d0c2', '#8cbcaa'] },
    pattern: { type: 'dots', rgb: '15,118,110', opacity: 0.09, size: 95 },
    accentRgb: '20,184,166',
  }),
  makeTheme({
    id: 'bg-peach-sunrise',
    name: 'Peach Sunrise',
    category: 'light',
    base: { type: 'linear', colors: ['#d6b49e', '#c2a08a'] },
    pattern: { type: 'grid', rgb: '194,65,12', opacity: 0.09 },
    accentRgb: '249,115,22',
  }),
  makeTheme({
    id: 'bg-alabaster-marble',
    name: 'Alabaster Marble',
    category: 'light',
    base: { type: 'radial', colors: ['#c4ccd6', '#b0b8c2'] },
    pattern: { type: 'dunes', rgb: '71,85,105', opacity: 0.09, size: 160 },
    accentRgb: '71,85,105',
  }),
  makeTheme({
    id: 'bg-celestial-dawn',
    name: 'Celestial Dawn',
    category: 'light',
    base: { type: 'linear', colors: ['#b6b0d2', '#a09abe'] },
    pattern: { type: 'stars', rgb: '67,56,202', opacity: 0.16, size: 160, glowRgb: '126,34,206', glowOpacity: 0.08 },
    accentRgb: '99,102,241',
  }),
  makeTheme({
    id: 'bg-champagne-luxe',
    name: 'Champagne Luxe',
    category: 'light',
    base: { type: 'linear', colors: ['#d0c4a4', '#baae8e'] },
    pattern: { type: 'pinstripe', rgb: '161,98,7', opacity: 0.09, size: 125 },
    accentRgb: '217,119,6',
  }),
  makeTheme({
    id: 'bg-glacier-crystal',
    name: 'Glacier Crystal',
    category: 'light',
    base: { type: 'radial', colors: ['#9ec8d0', '#88b2ba'] },
    pattern: { type: 'hex', rgb: '15,118,110', opacity: 0.09, size: 105 },
    accentRgb: '13,148,136',
  }),
  makeTheme({
    id: 'bg-rose-quartz',
    name: 'Rose Quartz',
    category: 'light',
    base: { type: 'solid', colors: ['#d2aab2'] },
    pattern: { type: 'dots', rgb: '190,18,60', opacity: 0.09, size: 90 },
    accentRgb: '244,63,94',
  }),
  makeTheme({
    id: 'bg-vanilla-chalk',
    name: 'Vanilla Chalk',
    category: 'light',
    base: { type: 'solid', colors: ['#d2ccae'] },
    pattern: { type: 'grid', rgb: '133,77,14', opacity: 0.09 },
    accentRgb: '161,98,7',
  }),
  makeTheme({
    id: 'bg-skyline-vista',
    name: 'Skyline Vista',
    category: 'light',
    base: { type: 'linear', colors: ['#9ec0dc', '#88aac4'] },
    pattern: { type: 'grid', rgb: '3,105,161', opacity: 0.09 },
    accentRgb: '14,165,233',
  }),
  makeTheme({
    id: 'bg-cotton-candy',
    name: 'Cotton Candy',
    category: 'light',
    base: { type: 'linear', colors: ['#d2b0d2', '#bc9abc'] },
    pattern: { type: 'dots', rgb: '190,24,93', opacity: 0.09, size: 80 },
    accentRgb: '244,114,182',
  }),
  makeTheme({
    id: 'bg-breeze-wave',
    name: 'Breeze Wave',
    category: 'light',
    base: { type: 'linear', colors: ['#9eccd2', '#86b6bc'] },
    pattern: { type: 'dunes', rgb: '14,116,144', opacity: 0.09, size: 135 },
    accentRgb: '6,182,212',
  }),
  makeTheme({
    id: 'bg-linen-grid',
    name: 'Linen Grid',
    category: 'light',
    base: { type: 'solid', colors: ['#cac0ac'] },
    pattern: { type: 'grid', rgb: '120,53,15', opacity: 0.09 },
    accentRgb: '180,83,9',
  }),
  makeTheme({
    id: 'bg-opal-shimmer',
    name: 'Opal Shimmer',
    category: 'light',
    base: { type: 'radial', colors: ['#c4b4d2', '#ae9ebe'] },
    pattern: { type: 'stars', rgb: '109,40,217', opacity: 0.16, size: 155, glowRgb: '190,24,93', glowOpacity: 0.08 },
    accentRgb: '139,92,246',
  }),
  makeTheme({
    id: 'bg-nordic-birch',
    name: 'Nordic Birch',
    category: 'light',
    base: { type: 'linear', colors: ['#bac2ba', '#a4aca4'] },
    pattern: { type: 'pinstripe', rgb: '68,64,60', opacity: 0.09, size: 115 },
    accentRgb: '22,101,52',
  }),
  makeTheme({
    id: 'bg-morning-dew',
    name: 'Morning Dew',
    category: 'light',
    base: { type: 'linear', colors: ['#a8ceb4', '#92b89e'] },
    pattern: { type: 'dots', rgb: '4,120,87', opacity: 0.09, size: 85 },
    accentRgb: '16,185,129',
  }),
  makeTheme({
    id: 'bg-silver-circuit',
    name: 'Silver Circuit',
    category: 'light',
    base: { type: 'solid', colors: ['#bcc2cc'] },
    pattern: { type: 'hex', rgb: '51,65,85', opacity: 0.09, size: 120 },
    accentRgb: '71,85,105',
  }),
  makeTheme({
    id: 'bg-dawn-mirage',
    name: 'Dawn Mirage',
    category: 'light',
    base: { type: 'linear', colors: ['#d2aab0', '#bc949a'] },
    pattern: { type: 'dunes', rgb: '190,18,60', opacity: 0.09, size: 145 },
    accentRgb: '225,29,72',
  }),

  // ── 25 Colorful & Patterned Themes (Vibrant - toned down, anti-glare) ──
  makeTheme({
    id: 'bg-cyberpunk-neon',
    name: 'Cyberpunk Neon',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#180e29', '#0d0718'] },
    pattern: { type: 'grid', rgb: '250,204,21', opacity: 0.08, glowRgb: '236,72,153', glowOpacity: 0.04 },
    accentRgb: '250,204,21',
  }),
  makeTheme({
    id: 'bg-vaporwave-sunset',
    name: 'Vaporwave Sunset',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#280842', '#150702'] },
    pattern: { type: 'grid', rgb: '244,63,94', opacity: 0.08, glowRgb: '251,146,60', glowOpacity: 0.04 },
    accentRgb: '244,63,94',
  }),
  makeTheme({
    id: 'bg-emerald-matrix',
    name: 'Emerald Matrix',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#022c22', '#011713'] },
    pattern: { type: 'hex', rgb: '16,185,129', opacity: 0.08, size: 110 },
    accentRgb: '16,185,129',
  }),
  makeTheme({
    id: 'bg-ruby-inferno',
    name: 'Ruby Inferno',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#2b0707', '#120202'] },
    pattern: { type: 'grid', rgb: '239,68,68', opacity: 0.08, glowRgb: '249,115,22', glowOpacity: 0.04 },
    accentRgb: '239,68,68',
  }),
  makeTheme({
    id: 'bg-cosmic-void',
    name: 'Cosmic Void',
    category: 'vibrant',
    base: { type: 'solid', colors: ['#030712'] },
    pattern: { type: 'stars', rgb: '168,85,247', opacity: 0.16, size: 150, glowRgb: '56,189,248', glowOpacity: 0.08 },
    accentRgb: '168,85,247',
  }),
  makeTheme({
    id: 'bg-electric-ocean',
    name: 'Electric Ocean',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#082f49', '#02131e'] },
    pattern: { type: 'dots', rgb: '6,182,212', opacity: 0.09, size: 85 },
    accentRgb: '6,182,212',
  }),
  makeTheme({
    id: 'bg-golden-pharaoh',
    name: 'Golden Pharaoh',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#17120a', '#0c0905'] },
    pattern: { type: 'pinstripe', rgb: '234,179,8', opacity: 0.08, size: 120 },
    accentRgb: '234,179,8',
  }),
  makeTheme({
    id: 'bg-toxic-wasteland',
    name: 'Toxic Wasteland',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#14280f', '#070f05'] },
    pattern: { type: 'dunes', rgb: '132,204,22', opacity: 0.08, size: 135 },
    accentRgb: '132,204,22',
  }),
  makeTheme({
    id: 'bg-amethyst-cavern',
    name: 'Amethyst Cavern',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#250540', '#0e0118'] },
    pattern: { type: 'hex', rgb: '192,132,252', opacity: 0.08, size: 115 },
    accentRgb: '192,132,252',
  }),
  makeTheme({
    id: 'bg-sunset-horizon',
    name: 'Sunset Horizon',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#2c0d05', '#120401'] },
    pattern: { type: 'pinstripe', rgb: '251,146,60', opacity: 0.08, size: 130 },
    accentRgb: '251,146,60',
  }),
  makeTheme({
    id: 'bg-solar-flare',
    name: 'Solar Flare',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#2c1102', '#120400'] },
    pattern: { type: 'hex', rgb: '245,158,11', opacity: 0.08, size: 125 },
    accentRgb: '245,158,11',
  }),
  makeTheme({
    id: 'bg-bioluminescence',
    name: 'Bioluminescence',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#042f2e', '#011414'] },
    pattern: { type: 'dots', rgb: '45,212,191', opacity: 0.09, size: 80 },
    accentRgb: '45,212,191',
  }),
  makeTheme({
    id: 'bg-retro-arcade',
    name: 'Retro Arcade',
    category: 'vibrant',
    base: { type: 'solid', colors: ['#180e29'] },
    pattern: { type: 'grid', rgb: '236,72,153', opacity: 0.08, glowRgb: '56,189,248', glowOpacity: 0.04 },
    accentRgb: '236,72,153',
  }),
  makeTheme({
    id: 'bg-glitch-dimension',
    name: 'Glitch Dimension',
    category: 'vibrant',
    base: { type: 'solid', colors: ['#09090b'] },
    pattern: { type: 'dots', rgb: '0,245,255', opacity: 0.09, size: 75 },
    accentRgb: '6,182,212',
  }),
  makeTheme({
    id: 'bg-obsidian-dragon',
    name: 'Obsidian Dragon',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#180505', '#080202'] },
    pattern: { type: 'hex', rgb: '220,38,38', opacity: 0.08, size: 105 },
    accentRgb: '220,38,38',
  }),
  makeTheme({
    id: 'bg-quantum-lattice',
    name: 'Quantum Lattice',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#0f172a', '#030712'] },
    pattern: { type: 'grid', rgb: '99,102,241', opacity: 0.08, glowRgb: '168,85,247', glowOpacity: 0.04 },
    accentRgb: '99,102,241',
  }),
  makeTheme({
    id: 'bg-tropicana',
    name: 'Tropicana',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#042f2e', '#141235'] },
    pattern: { type: 'dunes', rgb: '234,88,12', opacity: 0.08, size: 140 },
    accentRgb: '234,88,12',
  }),
  makeTheme({
    id: 'bg-midnight-sapphire',
    name: 'Midnight Sapphire',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#031c38', '#010914'] },
    pattern: { type: 'grid', rgb: '37,99,235', opacity: 0.08 },
    accentRgb: '59,130,246',
  }),
  makeTheme({
    id: 'bg-molten-magma',
    name: 'Molten Magma',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#240901', '#0d0200'] },
    pattern: { type: 'dunes', rgb: '255,107,0', opacity: 0.08, size: 145 },
    accentRgb: '255,107,0',
  }),
  makeTheme({
    id: 'bg-prism-rainbow',
    name: 'Prism Rainbow',
    category: 'vibrant',
    base: { type: 'solid', colors: ['#0d0c14'] },
    pattern: { type: 'stars', rgb: '217,70,239', opacity: 0.16, size: 140, glowRgb: '34,211,238', glowOpacity: 0.08 },
    accentRgb: '217,70,239',
  }),
  makeTheme({
    id: 'bg-cyber-grid-2099',
    name: 'Cyber Grid 2099',
    category: 'vibrant',
    base: { type: 'solid', colors: ['#021b18'] },
    pattern: { type: 'grid', rgb: '34,197,94', opacity: 0.08, glowRgb: '16,185,129', glowOpacity: 0.04 },
    accentRgb: '34,197,94',
  }),
  makeTheme({
    id: 'bg-royal-velvet',
    name: 'Royal Velvet',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#24061d', '#0d010b'] },
    pattern: { type: 'pinstripe', rgb: '251,191,36', opacity: 0.08, size: 125 },
    accentRgb: '251,191,36',
  }),
  makeTheme({
    id: 'bg-galactic-supernova',
    name: 'Galactic Supernova',
    category: 'vibrant',
    base: { type: 'radial', colors: ['#18082e', '#05020a'] },
    pattern: { type: 'stars', rgb: '56,189,248', opacity: 0.16, size: 160, glowRgb: '244,114,182', glowOpacity: 0.08 },
    accentRgb: '56,189,248',
  }),
  makeTheme({
    id: 'bg-circuit-board',
    name: 'Circuit Board',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#062314', '#020f08'] },
    pattern: { type: 'grid', rgb: '74,222,128', opacity: 0.08, glowRgb: '234,179,8', glowOpacity: 0.04 },
    accentRgb: '74,222,128',
  }),
  makeTheme({
    id: 'bg-aurora-borealis',
    name: 'Aurora Borealis',
    category: 'vibrant',
    base: { type: 'linear', colors: ['#032128', '#140827'] },
    pattern: { type: 'dunes', rgb: '45,212,191', opacity: 0.08, size: 150 },
    accentRgb: '45,212,191',
  }),
];

export function getBackgroundById(id: string): BackgroundTheme | undefined {
  return BACKGROUND_THEMES.find((t) => t.id === id);
}

// ─── Active theme (module-level, mirrors minimap-zoom state pattern) ───────

let activeTheme: BackgroundTheme = BACKGROUND_THEMES[0];

/** Called from AuthProvider whenever the player profile loads/refreshes. */
export function setActiveBackgroundTheme(id: string | null | undefined): void {
  activeTheme = getBackgroundById(id ?? '') ?? BACKGROUND_THEMES[0];
}

export function getActiveBackgroundTheme(): BackgroundTheme {
  return activeTheme;
}

// ─── Base painting (gradient cached per ctx+size — never per frame) ────────

let baseCache: {
  ctx: CanvasRenderingContext2D;
  key: string;
  style: string | CanvasGradient;
} | null = null;

export function drawBackgroundBase(
  ctx: CanvasRenderingContext2D,
  theme: BackgroundTheme,
  w: number,
  h: number,
): void {
  const b = theme.base;
  if (b.type === 'solid') {
    ctx.fillStyle = b.colors[0];
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const key = `${theme.id}|${w}x${h}`;
  if (!baseCache || baseCache.ctx !== ctx || baseCache.key !== key) {
    let grad: CanvasGradient;
    if (b.type === 'linear') {
      grad = ctx.createLinearGradient(0, 0, 0, h);
    } else {
      grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.sqrt(w * w + h * h) / 2);
    }
    grad.addColorStop(0, b.colors[0]);
    grad.addColorStop(1, b.colors[1]);
    baseCache = { ctx, key, style: grad };
  }
  ctx.fillStyle = baseCache.style as CanvasGradient;
  ctx.fillRect(0, 0, w, h);
}

// ─── Pattern painting ──────────────────────────────────────────────────────
// Line patterns (grid/pinstripe) use the original pixel-snapped screen-space
// algorithm (crisp at any DPR — see "CRITICAL BLUR FIX" heritage). Lattice
// patterns (dots/hex/dunes) draw in world transform. Stars draw in screen
// space (constant speck size, like real sky).

function dpr(): number {
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
}

function drawLinesPattern(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  spacingWorld: number,
  style: string,
  verticalOnly: boolean,
  glowStyle?: string,
): void {
  const zoom = camera.zoom;
  const zoomed = spacingWorld * zoom;
  // Sparse patterns cull earlier than the classic grid (dense unreadable).
  if (zoomed < (verticalOnly ? 14 : 4)) return;
  const dp = dpr();
  const cw = viewport.width;
  const ch = viewport.height;

  ctx.lineWidth = 1 / dp;
  ctx.strokeStyle = style;

  let offsetX = (-camera.x * zoom + cw / 2) % zoomed;
  if (offsetX < 0) offsetX += zoomed;
  ctx.beginPath();
  for (let x = offsetX; x < cw; x += zoomed) {
    const ix = (x + 0.5) | 0;
    ctx.moveTo(ix, 0);
    ctx.lineTo(ix, ch);
  }
  if (!verticalOnly) {
    let offsetY = (-camera.y * zoom + ch / 2) % zoomed;
    if (offsetY < 0) offsetY += zoomed;
    for (let y = offsetY; y < ch; y += zoomed) {
      const iy = (y + 0.5) | 0;
      ctx.moveTo(0, iy);
      ctx.lineTo(cw, iy);
    }
  }
  // Neon glow: stroke the SAME path wide+faint first, then crisp main stroke.
  if (glowStyle) {
    ctx.lineWidth = 3 / dp;
    ctx.strokeStyle = glowStyle;
    ctx.stroke();
    ctx.lineWidth = 1 / dp;
    ctx.strokeStyle = style;
  }
  ctx.stroke();
}

function withWorldTransform(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  fn: (bounds: { left: number; right: number; top: number; bottom: number }) => void,
): void {
  const zoom = camera.zoom;
  ctx.save();
  ctx.translate(viewport.width / 2 - camera.x * zoom, viewport.height / 2 - camera.y * zoom);
  ctx.scale(zoom, zoom);
  fn({
    left: camera.x - viewport.width / (2 * zoom),
    right: camera.x + viewport.width / (2 * zoom),
    top: camera.y - viewport.height / (2 * zoom),
    bottom: camera.y + viewport.height / (2 * zoom),
  });
  ctx.restore();
}

function drawDotsPattern(ctx: CanvasRenderingContext2D, theme: BackgroundTheme, camera: Camera, viewport: Viewport): void {
  const size = theme.pattern.size ?? 90;
  if (size * camera.zoom < 14) return;
  withWorldTransform(ctx, camera, viewport, ({ left, right, top, bottom }) => {
    ctx.fillStyle = theme.patternStyle;
    const r = 1.4 / camera.zoom; // ≈1.4 screen px regardless of zoom
    ctx.beginPath();
    for (let ix = Math.floor(left / size); ix <= Math.floor(right / size); ix++) {
      for (let iy = Math.floor(top / size); iy <= Math.floor(bottom / size); iy++) {
        const cx = ix * size;
        const cy = iy * size;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  });
}

function drawHexPattern(ctx: CanvasRenderingContext2D, theme: BackgroundTheme, camera: Camera, viewport: Viewport): void {
  const R = (theme.pattern.size ?? 120) / 2; // hexagon circumradius (world px)
  const wStep = R * Math.sqrt(3); // flat-top column spacing
  const hStep = R * 1.5;
  if (wStep * camera.zoom < 12) return;
  const dp = dpr();
  // NEON SERPENTS floor: optional per-cell FILL pass under the outline stroke
  // (bg-neon-hex fills #0e1216 tiles and strokes #1f2830 bevels).
  const fillStyle = theme.patternFillStyle;
  withWorldTransform(ctx, camera, viewport, ({ left, right, top, bottom }) => {
    const row0 = Math.floor(top / hStep);
    const row1 = Math.floor(bottom / hStep);
    const colSpan = Math.floor((right - left) / wStep) + 2;
    if ((row1 - row0 + 1) * colSpan > 1600) return; // perf cap when zoomed far out
    // Precompute the 6 vertex offsets once — same for every cell.
    const vx: number[] = [], vy: number[] = [];
    for (let v = 0; v < 6; v++) {
      const a = (Math.PI / 3) * v;
      vx.push(R * Math.cos(a));
      vy.push(R * Math.sin(a));
    }
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      for (let row = row0; row <= row1; row++) {
        const cy = row * hStep;
        const offset = row & 1 ? wStep / 2 : 0;
        const col0 = Math.floor((left - offset) / wStep);
        const col1 = Math.floor((right - offset) / wStep);
        for (let col = col0; col <= col1; col++) {
          const cx = col * wStep + offset;
          for (let v = 0; v < 6; v++) {
            if (v === 0) ctx.moveTo(cx + vx[0]!, cy + vy[0]!);
            else ctx.lineTo(cx + vx[v]!, cy + vy[v]!);
          }
          ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.strokeStyle = theme.patternStyle;
    ctx.lineWidth = 1 / dp / camera.zoom; // 1 physical pixel
    ctx.beginPath();
    for (let row = row0; row <= row1; row++) {
      const cy = row * hStep;
      const offset = row & 1 ? wStep / 2 : 0;
      const col0 = Math.floor((left - offset) / wStep);
      const col1 = Math.floor((right - offset) / wStep);
      for (let col = col0; col <= col1; col++) {
        const cx = col * wStep + offset;
        for (let v = 0; v < 6; v++) {
          if (v === 0) ctx.moveTo(cx + vx[0]!, cy + vy[0]!);
          else ctx.lineTo(cx + vx[v]!, cy + vy[v]!);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();
  });
}

function drawDunesPattern(ctx: CanvasRenderingContext2D, theme: BackgroundTheme, camera: Camera, viewport: Viewport): void {
  const size = theme.pattern.size ?? 150;
  if (size * camera.zoom < 26) return;
  const dp = dpr();
  withWorldTransform(ctx, camera, viewport, ({ left, right, top, bottom }) => {
    ctx.strokeStyle = theme.patternStyle;
    ctx.lineWidth = 2 / dp / camera.zoom;
    const lambda = size * 1.9;
    const amp = size * 0.22;
    const stepX = size / 6;
    ctx.beginPath();
    for (let row = Math.floor(top / size); row <= Math.floor(bottom / size); row++) {
      const baseY = row * size;
      const startX = Math.floor(left / stepX) * stepX;
      for (let x = startX; x <= right + stepX; x += stepX) {
        // Deterministic per-row phase → static bands locked to the world.
        const y = baseY + Math.sin(x / lambda + row * 1.7) * amp;
        if (x === startX) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  });
}

/** Deterministic 0..1 hash for star jitter (no RNG state, stable per cell). */
function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function drawStarsPattern(ctx: CanvasRenderingContext2D, theme: BackgroundTheme, camera: Camera, viewport: Viewport): void {
  const cw = viewport.width;
  const ch = viewport.height;
  const zoom = camera.zoom;
  const baseSize = theme.pattern.size ?? 170;
  const passes = [
    { size: baseSize, rgb: theme.pattern.rgb, alpha: theme.pattern.opacity, rBase: 0.9 },
    {
      size: baseSize * 2.1,
      rgb: theme.pattern.glowRgb ?? theme.pattern.rgb,
      alpha: theme.pattern.glowOpacity ?? theme.pattern.opacity * 0.7,
      rBase: 0.6,
    },
  ];
  const left = camera.x - cw / (2 * zoom);
  const right = camera.x + cw / (2 * zoom);
  const top = camera.y - ch / (2 * zoom);
  const bottom = camera.y + ch / (2 * zoom);
  for (const pass of passes) {
    const cols = Math.ceil((right - left) / pass.size) + 1;
    const rows = Math.ceil((bottom - top) / pass.size) + 1;
    if (cols * rows > 600) continue; // perf cap when zoomed far out
    ctx.fillStyle = `rgba(${pass.rgb},${pass.alpha})`;
    ctx.beginPath();
    for (let ix = Math.floor(left / pass.size); ix <= Math.floor(right / pass.size); ix++) {
      for (let iy = Math.floor(top / pass.size); iy <= Math.floor(bottom / pass.size); iy++) {
        const wx = (ix + hash2(ix, iy)) * pass.size;
        const wy = (iy + hash2(iy * 7 + 13, ix * 5 + 3)) * pass.size;
        const sx = cw / 2 + (wx - camera.x) * zoom;
        const sy = ch / 2 + (wy - camera.y) * zoom;
        if (sx < -2 || sx > cw + 2 || sy < -2 || sy > ch + 2) continue;
        const r = pass.rBase + hash2(ix + 31, iy + 17) * 0.9;
        ctx.moveTo(sx + r, sy);
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
}

export function drawBackgroundPattern(
  ctx: CanvasRenderingContext2D,
  theme: BackgroundTheme,
  camera: Camera,
  viewport: Viewport,
): void {
  const p = theme.pattern;
  switch (p.type) {
    case 'grid':
      drawLinesPattern(ctx, camera, viewport, p.size ?? ARENA_GRID_SIZE, theme.patternStyle, false, theme.patternGlowStyle);
      break;
    case 'pinstripe':
      drawLinesPattern(ctx, camera, viewport, p.size ?? ARENA_GRID_SIZE, theme.patternStyle, true);
      break;
    case 'dunes':
      drawDunesPattern(ctx, theme, camera, viewport);
      break;
    case 'dots':
      drawDotsPattern(ctx, theme, camera, viewport);
      break;
    case 'hex':
      drawHexPattern(ctx, theme, camera, viewport);
      break;
    case 'stars':
      drawStarsPattern(ctx, theme, camera, viewport);
      break;
    case 'none':
      break;
  }
}

// ─── Static sample (shop swatches — SAME painters as gameplay) ─────────────
// Draws base + pattern with a fixed fake camera. Used by the Backgrounds
// panel so what you see on the card is exactly what the arena renders.

export function drawBackgroundSample(
  ctx: CanvasRenderingContext2D,
  theme: BackgroundTheme,
  w: number,
  h: number,
): void {
  const zoom = 0.4;
  drawBackgroundBase(ctx, theme, w, h);
  const camera: Camera = { x: 0, y: 0, zoom };
  const viewport: Viewport = { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
  drawBackgroundPattern(ctx, theme, camera, viewport);
}
