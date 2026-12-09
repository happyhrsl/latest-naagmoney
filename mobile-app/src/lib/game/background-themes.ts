// ============================================================================
// background-themes.ts — arena background catalog + Skia painters
// ============================================================================
// 1:1 port of the web's venom-arena-client/src/lib/snake/backgrounds.ts:
// 59 fully-static themes (zero per-frame animation). Each theme is
// PURE DATA (base solid/linear/radial + world-locked pattern + accent) and the
// catalog below is AUTO-GENERATED from the web makeTheme spec list.
// The painters (bottom of file) are the Skia equivalents of drawBackgroundBase /
// drawBackgroundPattern / drawArenaBoundary (hud.ts:537-589).
// The active theme is resolved from the persisted player profile
// ('va_player_cache' → currentBackground) exactly like the web's AuthProvider
// → setActiveBackgroundTheme(player.currentBackground). Nothing equipped →
// 'bg-neon-hex' (NEON SERPENTS default floor, owner 2026-12-10); the original
// 'bg-classic-dark' stays available and remains the hard safety fallback.

export interface BackgroundTheme {
  id: string;
  name: string;
  category?: 'light' | 'dark' | 'vibrant';
  base: { type: 'solid' | 'linear' | 'radial'; colors: string[] };
  pattern: {
    type: 'grid' | 'pinstripe' | 'dunes' | 'dots' | 'hex' | 'stars' | 'none';
    rgb: string;
    opacity: number;
    size?: number;
    glowRgb?: string;
    glowOpacity?: number;
    /** NEON SERPENTS hex tiles: cell fill tint 'r,g,b' (drawn UNDER the stroke) */
    fillRgb?: string;
    fillOpacity?: number;
  };
  accentRgb: string;
}

export const BACKGROUND_THEMES: BackgroundTheme[] = [
  { category: "dark", id: "bg-neon-hex", name: "Neon Hex", base: { type: "solid", colors: ['#161c22'] }, pattern: { type: "hex", rgb: '31,40,48', opacity: 0.85, size: 52, fillRgb: '14,18,22', fillOpacity: 0.85 }, accentRgb: '224,42,42' },
  { category: "dark", id: "bg-classic-dark", name: "Classic Dark", base: { type: "solid", colors: ['#0a0a0f'] }, pattern: { type: "grid", rgb: '255,255,255', opacity: 0.06 }, accentRgb: '239,68,68' },
  { category: "dark", id: "bg-neon-synthwave", name: "Neon Synthwave", base: { type: "linear", colors: ['#1a1033', '#0d0a1f'] }, pattern: { type: "grid", rgb: '236,72,153', opacity: 0.09, glowRgb: '34,211,238', glowOpacity: 0.05 }, accentRgb: '236,72,153' },
  { category: "dark", id: "bg-venom-pit", name: "Venom Pit", base: { type: "radial", colors: ['#0d1b12', '#050a06'] }, pattern: { type: "hex", rgb: '52,211,153', opacity: 0.07, size: 120 }, accentRgb: '52,211,153' },
  { category: "dark", id: "bg-deep-ocean", name: "Deep Ocean", base: { type: "linear", colors: ['#07253a', '#04121e'] }, pattern: { type: "dots", rgb: '125,211,252', opacity: 0.1, size: 90 }, accentRgb: '56,189,248' },
  { category: "dark", id: "bg-desert-pit", name: "Desert Pit", base: { type: "linear", colors: ['#2a1f12', '#140f08'] }, pattern: { type: "dunes", rgb: '217,119,6', opacity: 0.08, size: 150 }, accentRgb: '245,158,11' },
  { category: "dark", id: "bg-blood-moon", name: "Blood Moon", base: { type: "radial", colors: ['#1c0b10', '#070304'] }, pattern: { type: "grid", rgb: '239,68,68', opacity: 0.06 }, accentRgb: '239,68,68' },
  { category: "dark", id: "bg-nebula", name: "Nebula", base: { type: "solid", colors: ['#05050c'] }, pattern: { type: "stars", rgb: '196,181,253', opacity: 0.3, size: 170, glowRgb: '129,140,248', glowOpacity: 0.2 }, accentRgb: '139,92,246' },
  { category: "dark", id: "bg-championship-gold", name: "Championship Gold", base: { type: "linear", colors: ['#15130c', '#0a0906'] }, pattern: { type: "pinstripe", rgb: '202,138,4', opacity: 0.07, size: 130 }, accentRgb: '234,179,8' },
  { category: "light", id: "bg-ivory-matrix", name: "Ivory Matrix", base: { type: "solid", colors: ['#c0cad6'] }, pattern: { type: "grid", rgb: '71,85,105', opacity: 0.09 }, accentRgb: '16,185,129' },
  { category: "light", id: "bg-sakura-blossom", name: "Sakura Blossom", base: { type: "linear", colors: ['#d4b4c6', '#c4a0b4'] }, pattern: { type: "hex", rgb: '190,24,93', opacity: 0.09, size: 110 }, accentRgb: '236,72,153' },
  { category: "light", id: "bg-arctic-frost", name: "Arctic Frost", base: { type: "linear", colors: ['#a4c8dc', '#8cb8cc'] }, pattern: { type: "dots", rgb: '3,105,161', opacity: 0.09, size: 85 }, accentRgb: '6,182,212' },
  { category: "light", id: "bg-sunlight-meadow", name: "Sunlight Meadow", base: { type: "radial", colors: ['#b4cca6', '#9eb890'] }, pattern: { type: "grid", rgb: '63,98,18', opacity: 0.09 }, accentRgb: '132,204,22' },
  { category: "light", id: "bg-lavender-haze", name: "Lavender Haze", base: { type: "linear", colors: ['#c4b4d6', '#ae9ec2'] }, pattern: { type: "pinstripe", rgb: '126,34,206', opacity: 0.09, size: 120 }, accentRgb: '168,85,247' },
  { category: "light", id: "bg-desert-sand", name: "Desert Sand", base: { type: "linear", colors: ['#d2c2a6', '#bcac90'] }, pattern: { type: "dunes", rgb: '180,83,9', opacity: 0.09, size: 140 }, accentRgb: '245,158,11' },
  { category: "light", id: "bg-paper-blueprint", name: "Paper Blueprint", base: { type: "solid", colors: ['#a0bbd6'] }, pattern: { type: "grid", rgb: '29,78,216', opacity: 0.09 }, accentRgb: '37,99,235' },
  { category: "light", id: "bg-pearl-hex", name: "Pearl Hex", base: { type: "radial", colors: ['#c2c8d2', '#acb2bc'] }, pattern: { type: "hex", rgb: '51,65,85', opacity: 0.09, size: 115 }, accentRgb: '148,163,184' },
  { category: "light", id: "bg-mint-horizon", name: "Mint Horizon", base: { type: "linear", colors: ['#a0d0c2', '#8cbcaa'] }, pattern: { type: "dots", rgb: '15,118,110', opacity: 0.09, size: 95 }, accentRgb: '20,184,166' },
  { category: "light", id: "bg-peach-sunrise", name: "Peach Sunrise", base: { type: "linear", colors: ['#d6b49e', '#c2a08a'] }, pattern: { type: "grid", rgb: '194,65,12', opacity: 0.09 }, accentRgb: '249,115,22' },
  { category: "light", id: "bg-alabaster-marble", name: "Alabaster Marble", base: { type: "radial", colors: ['#c4ccd6', '#b0b8c2'] }, pattern: { type: "dunes", rgb: '71,85,105', opacity: 0.09, size: 160 }, accentRgb: '71,85,105' },
  { category: "light", id: "bg-celestial-dawn", name: "Celestial Dawn", base: { type: "linear", colors: ['#b6b0d2', '#a09abe'] }, pattern: { type: "stars", rgb: '67,56,202', opacity: 0.16, size: 160, glowRgb: '126,34,206', glowOpacity: 0.08 }, accentRgb: '99,102,241' },
  { category: "light", id: "bg-champagne-luxe", name: "Champagne Luxe", base: { type: "linear", colors: ['#d0c4a4', '#baae8e'] }, pattern: { type: "pinstripe", rgb: '161,98,7', opacity: 0.09, size: 125 }, accentRgb: '217,119,6' },
  { category: "light", id: "bg-glacier-crystal", name: "Glacier Crystal", base: { type: "radial", colors: ['#9ec8d0', '#88b2ba'] }, pattern: { type: "hex", rgb: '15,118,110', opacity: 0.09, size: 105 }, accentRgb: '13,148,136' },
  { category: "light", id: "bg-rose-quartz", name: "Rose Quartz", base: { type: "solid", colors: ['#d2aab2'] }, pattern: { type: "dots", rgb: '190,18,60', opacity: 0.09, size: 90 }, accentRgb: '244,63,94' },
  { category: "light", id: "bg-vanilla-chalk", name: "Vanilla Chalk", base: { type: "solid", colors: ['#d2ccae'] }, pattern: { type: "grid", rgb: '133,77,14', opacity: 0.09 }, accentRgb: '161,98,7' },
  { category: "light", id: "bg-skyline-vista", name: "Skyline Vista", base: { type: "linear", colors: ['#9ec0dc', '#88aac4'] }, pattern: { type: "grid", rgb: '3,105,161', opacity: 0.09 }, accentRgb: '14,165,233' },
  { category: "light", id: "bg-cotton-candy", name: "Cotton Candy", base: { type: "linear", colors: ['#d2b0d2', '#bc9abc'] }, pattern: { type: "dots", rgb: '190,24,93', opacity: 0.09, size: 80 }, accentRgb: '244,114,182' },
  { category: "light", id: "bg-breeze-wave", name: "Breeze Wave", base: { type: "linear", colors: ['#9eccd2', '#86b6bc'] }, pattern: { type: "dunes", rgb: '14,116,144', opacity: 0.09, size: 135 }, accentRgb: '6,182,212' },
  { category: "light", id: "bg-linen-grid", name: "Linen Grid", base: { type: "solid", colors: ['#cac0ac'] }, pattern: { type: "grid", rgb: '120,53,15', opacity: 0.09 }, accentRgb: '180,83,9' },
  { category: "light", id: "bg-opal-shimmer", name: "Opal Shimmer", base: { type: "radial", colors: ['#c4b4d2', '#ae9ebe'] }, pattern: { type: "stars", rgb: '109,40,217', opacity: 0.16, size: 155, glowRgb: '190,24,93', glowOpacity: 0.08 }, accentRgb: '139,92,246' },
  { category: "light", id: "bg-nordic-birch", name: "Nordic Birch", base: { type: "linear", colors: ['#bac2ba', '#a4aca4'] }, pattern: { type: "pinstripe", rgb: '68,64,60', opacity: 0.09, size: 115 }, accentRgb: '22,101,52' },
  { category: "light", id: "bg-morning-dew", name: "Morning Dew", base: { type: "linear", colors: ['#a8ceb4', '#92b89e'] }, pattern: { type: "dots", rgb: '4,120,87', opacity: 0.09, size: 85 }, accentRgb: '16,185,129' },
  { category: "light", id: "bg-silver-circuit", name: "Silver Circuit", base: { type: "solid", colors: ['#bcc2cc'] }, pattern: { type: "hex", rgb: '51,65,85', opacity: 0.09, size: 120 }, accentRgb: '71,85,105' },
  { category: "light", id: "bg-dawn-mirage", name: "Dawn Mirage", base: { type: "linear", colors: ['#d2aab0', '#bc949a'] }, pattern: { type: "dunes", rgb: '190,18,60', opacity: 0.09, size: 145 }, accentRgb: '225,29,72' },
  { category: "vibrant", id: "bg-cyberpunk-neon", name: "Cyberpunk Neon", base: { type: "linear", colors: ['#180e29', '#0d0718'] }, pattern: { type: "grid", rgb: '250,204,21', opacity: 0.08, glowRgb: '236,72,153', glowOpacity: 0.04 }, accentRgb: '250,204,21' },
  { category: "vibrant", id: "bg-vaporwave-sunset", name: "Vaporwave Sunset", base: { type: "linear", colors: ['#280842', '#150702'] }, pattern: { type: "grid", rgb: '244,63,94', opacity: 0.08, glowRgb: '251,146,60', glowOpacity: 0.04 }, accentRgb: '244,63,94' },
  { category: "vibrant", id: "bg-emerald-matrix", name: "Emerald Matrix", base: { type: "radial", colors: ['#022c22', '#011713'] }, pattern: { type: "hex", rgb: '16,185,129', opacity: 0.08, size: 110 }, accentRgb: '16,185,129' },
  { category: "vibrant", id: "bg-ruby-inferno", name: "Ruby Inferno", base: { type: "radial", colors: ['#2b0707', '#120202'] }, pattern: { type: "grid", rgb: '239,68,68', opacity: 0.08, glowRgb: '249,115,22', glowOpacity: 0.04 }, accentRgb: '239,68,68' },
  { category: "vibrant", id: "bg-cosmic-void", name: "Cosmic Void", base: { type: "solid", colors: ['#030712'] }, pattern: { type: "stars", rgb: '168,85,247', opacity: 0.16, size: 150, glowRgb: '56,189,248', glowOpacity: 0.08 }, accentRgb: '168,85,247' },
  { category: "vibrant", id: "bg-electric-ocean", name: "Electric Ocean", base: { type: "linear", colors: ['#082f49', '#02131e'] }, pattern: { type: "dots", rgb: '6,182,212', opacity: 0.09, size: 85 }, accentRgb: '6,182,212' },
  { category: "vibrant", id: "bg-golden-pharaoh", name: "Golden Pharaoh", base: { type: "linear", colors: ['#17120a', '#0c0905'] }, pattern: { type: "pinstripe", rgb: '234,179,8', opacity: 0.08, size: 120 }, accentRgb: '234,179,8' },
  { category: "vibrant", id: "bg-toxic-wasteland", name: "Toxic Wasteland", base: { type: "radial", colors: ['#14280f', '#070f05'] }, pattern: { type: "dunes", rgb: '132,204,22', opacity: 0.08, size: 135 }, accentRgb: '132,204,22' },
  { category: "vibrant", id: "bg-amethyst-cavern", name: "Amethyst Cavern", base: { type: "radial", colors: ['#250540', '#0e0118'] }, pattern: { type: "hex", rgb: '192,132,252', opacity: 0.08, size: 115 }, accentRgb: '192,132,252' },
  { category: "vibrant", id: "bg-sunset-horizon", name: "Sunset Horizon", base: { type: "linear", colors: ['#2c0d05', '#120401'] }, pattern: { type: "pinstripe", rgb: '251,146,60', opacity: 0.08, size: 130 }, accentRgb: '251,146,60' },
  { category: "vibrant", id: "bg-solar-flare", name: "Solar Flare", base: { type: "radial", colors: ['#2c1102', '#120400'] }, pattern: { type: "hex", rgb: '245,158,11', opacity: 0.08, size: 125 }, accentRgb: '245,158,11' },
  { category: "vibrant", id: "bg-bioluminescence", name: "Bioluminescence", base: { type: "linear", colors: ['#042f2e', '#011414'] }, pattern: { type: "dots", rgb: '45,212,191', opacity: 0.09, size: 80 }, accentRgb: '45,212,191' },
  { category: "vibrant", id: "bg-retro-arcade", name: "Retro Arcade", base: { type: "solid", colors: ['#180e29'] }, pattern: { type: "grid", rgb: '236,72,153', opacity: 0.08, glowRgb: '56,189,248', glowOpacity: 0.04 }, accentRgb: '236,72,153' },
  { category: "vibrant", id: "bg-glitch-dimension", name: "Glitch Dimension", base: { type: "solid", colors: ['#09090b'] }, pattern: { type: "dots", rgb: '0,245,255', opacity: 0.09, size: 75 }, accentRgb: '6,182,212' },
  { category: "vibrant", id: "bg-obsidian-dragon", name: "Obsidian Dragon", base: { type: "radial", colors: ['#180505', '#080202'] }, pattern: { type: "hex", rgb: '220,38,38', opacity: 0.08, size: 105 }, accentRgb: '220,38,38' },
  { category: "vibrant", id: "bg-quantum-lattice", name: "Quantum Lattice", base: { type: "linear", colors: ['#0f172a', '#030712'] }, pattern: { type: "grid", rgb: '99,102,241', opacity: 0.08, glowRgb: '168,85,247', glowOpacity: 0.04 }, accentRgb: '99,102,241' },
  { category: "vibrant", id: "bg-tropicana", name: "Tropicana", base: { type: "linear", colors: ['#042f2e', '#141235'] }, pattern: { type: "dunes", rgb: '234,88,12', opacity: 0.08, size: 140 }, accentRgb: '234,88,12' },
  { category: "vibrant", id: "bg-midnight-sapphire", name: "Midnight Sapphire", base: { type: "radial", colors: ['#031c38', '#010914'] }, pattern: { type: "grid", rgb: '37,99,235', opacity: 0.08 }, accentRgb: '59,130,246' },
  { category: "vibrant", id: "bg-molten-magma", name: "Molten Magma", base: { type: "linear", colors: ['#240901', '#0d0200'] }, pattern: { type: "dunes", rgb: '255,107,0', opacity: 0.08, size: 145 }, accentRgb: '255,107,0' },
  { category: "vibrant", id: "bg-prism-rainbow", name: "Prism Rainbow", base: { type: "solid", colors: ['#0d0c14'] }, pattern: { type: "stars", rgb: '217,70,239', opacity: 0.16, size: 140, glowRgb: '34,211,238', glowOpacity: 0.08 }, accentRgb: '217,70,239' },
  { category: "vibrant", id: "bg-cyber-grid-2099", name: "Cyber Grid 2099", base: { type: "solid", colors: ['#021b18'] }, pattern: { type: "grid", rgb: '34,197,94', opacity: 0.08, glowRgb: '16,185,129', glowOpacity: 0.04 }, accentRgb: '34,197,94' },
  { category: "vibrant", id: "bg-royal-velvet", name: "Royal Velvet", base: { type: "linear", colors: ['#24061d', '#0d010b'] }, pattern: { type: "pinstripe", rgb: '251,191,36', opacity: 0.08, size: 125 }, accentRgb: '251,191,36' },
  { category: "vibrant", id: "bg-galactic-supernova", name: "Galactic Supernova", base: { type: "radial", colors: ['#18082e', '#05020a'] }, pattern: { type: "stars", rgb: '56,189,248', opacity: 0.16, size: 160, glowRgb: '244,114,182', glowOpacity: 0.08 }, accentRgb: '56,189,248' },
  { category: "vibrant", id: "bg-circuit-board", name: "Circuit Board", base: { type: "linear", colors: ['#062314', '#020f08'] }, pattern: { type: "grid", rgb: '74,222,128', opacity: 0.08, glowRgb: '234,179,8', glowOpacity: 0.04 }, accentRgb: '74,222,128' },
  { category: "vibrant", id: "bg-aurora-borealis", name: "Aurora Borealis", base: { type: "linear", colors: ['#032128', '#140827'] }, pattern: { type: "dunes", rgb: '45,212,191', opacity: 0.08, size: 150 }, accentRgb: '45,212,191' },
];

/** NEON SERPENTS default floor (bg-neon-hex) — first catalog entry. */
export const NEON_HEX: BackgroundTheme = BACKGROUND_THEMES[0]!;
/** Original dark grid theme — kept as the hard safety fallback. */
export const CLASSIC_DARK: BackgroundTheme =
  BACKGROUND_THEMES.find((t) => t.id === 'bg-classic-dark') ?? NEON_HEX;

// ─── Active theme resolution (web setActiveBackgroundTheme parity) ──────────

let activeTheme: BackgroundTheme = NEON_HEX;

/** Explicit theme override (web AuthProvider → setActiveBackgroundTheme). */
export function setActiveBackgroundTheme(id: string | null | undefined): void {
  activeTheme = getBackgroundById(id ?? '') ?? NEON_HEX;
}

export function getActiveBackgroundTheme(): BackgroundTheme {
  return activeTheme;
}

export function getBackgroundById(id: string): BackgroundTheme | undefined {
  return BACKGROUND_THEMES.find((t) => t.id === id);
}

/** Cached player-cache read — resolves the equipped background theme. */
let _profileCacheRaw: string | null = null;
let _profileCacheTheme: BackgroundTheme = NEON_HEX;

/** Read 'va_player_cache' → currentBackground (web AuthProvider parity).
 *  Falls back to the Neon Serpents default floor when nothing is equipped /
 *  profile missing. */
export function resolveActiveBackgroundTheme(): BackgroundTheme {
  let raw: string | null = null;
  try {
    raw = storage.getItem('va_player_cache');
  } catch {
    raw = null;
  }
  if (raw !== _profileCacheRaw) {
    _profileCacheRaw = raw;
    let theme: BackgroundTheme = NEON_HEX;
    if (raw) {
      try {
        const bgId = (JSON.parse(raw) as { currentBackground?: string }).currentBackground;
        theme = getBackgroundById(bgId ?? '') ?? NEON_HEX;
      } catch {
        theme = NEON_HEX;
      }
    }
    _profileCacheTheme = theme;
  }
  activeTheme = _profileCacheTheme;
  return activeTheme;
}

// ─── Skia painters (web drawBackgroundBase / drawBackgroundPattern) ─────────

import {
  Skia,
  PaintStyle,
  TileMode,
} from '@shopify/react-native-skia';
import type { SkCanvas, SkPaint, SkRect } from '@shopify/react-native-skia';
import { strokePaint, fillPaint } from './snake-paints';
import { storage } from '@/lib/storage';

/** Precomputed boundary stroke styles for the 3 rings (web makeTheme). */
export function themeBoundaryStrokes(theme: BackgroundTheme): [string, string, string] {
  return [
    `rgba(${theme.accentRgb},0.08)`,
    `rgba(${theme.accentRgb},0.15)`,
    `rgba(${theme.accentRgb},0.5)`,
  ];
}

function themePatternStyle(theme: BackgroundTheme): string {
  return `rgba(${theme.pattern.rgb},${theme.pattern.opacity})`;
}

function themePatternFillStyle(theme: BackgroundTheme): string | null {
  return theme.pattern.fillRgb !== undefined
    ? `rgba(${theme.pattern.fillRgb},${theme.pattern.fillOpacity ?? 1})`
    : null;
}

function themePatternGlowStyle(theme: BackgroundTheme): string | null {
  return theme.pattern.glowRgb
    ? `rgba(${theme.pattern.glowRgb},${theme.pattern.glowOpacity ?? 0.05})`
    : null;
}

// Base paints are cached per (theme|w|h) — gradient shaders depend on size.
const _baseCache = new Map<string, SkPaint>();
const _themePaintCache = new Map<string, SkPaint>();

function basePaintFor(theme: BackgroundTheme, w: number, h: number): SkPaint {
  const b = theme.base;
  if (b.type === 'solid') {
    return fillPaint(b.colors[0] ?? '#0a0a0f');
  }
  const key = `${theme.id}|${Math.round(w)}x${Math.round(h)}`;
  let p = _baseCache.get(key);
  if (!p) {
    p = Skia.Paint();
    p.setStyle(PaintStyle.Fill);
    p.setAntiAlias(false);
    if (b.type === 'linear') {
      p.setShader(
        Skia.Shader.MakeLinearGradient(
          { x: 0, y: 0 },
          { x: 0, y: h },
          [Skia.Color(b.colors[0] ?? '#000'), Skia.Color(b.colors[1] ?? b.colors[0] ?? '#000')],
          null,
          TileMode.Clamp,
        ),
      );
    } else {
      p.setShader(
        Skia.Shader.MakeRadialGradient(
          { x: w / 2, y: h / 2 },
          Math.sqrt(w * w + h * h) / 2,
          [Skia.Color(b.colors[0] ?? '#000'), Skia.Color(b.colors[1] ?? b.colors[0] ?? '#000')],
          null,
          TileMode.Clamp,
        ),
      );
    }
    if (_baseCache.size >= 32) _baseCache.clear();
    _baseCache.set(key, p);
  }
  return p;
}

function patternStrokeFor(theme: BackgroundTheme, keySuffix: string): SkPaint {
  const key = `${theme.id}|${keySuffix}`;
  let p = _themePaintCache.get(key);
  if (!p) {
    p = strokePaint(themePatternStyle(theme), 1, 1);
    if (_themePaintCache.size >= 96) _themePaintCache.clear();
    _themePaintCache.set(key, p);
  }
  return p;
}

export interface BgCamera {
  x: number;
  y: number;
  zoom: number;
}

/** Paint the theme base (solid/linear/radial). Full-screen. */
export function drawBackgroundBaseSkia(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  w: number,
  h: number,
): void {
  canvas.drawPaint(basePaintFor(theme, w, h));
}

/** Paint the world-locked pattern (grid/pinstripe/dunes/dots/hex/stars). */
export function drawBackgroundPatternSkia(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
  dpr: number,
): void {
  const p = theme.pattern;
  switch (p.type) {
    case 'grid':
      drawLinesPattern(canvas, camera, width, height, dpr, p.size ?? 100, theme, false);
      break;
    case 'pinstripe':
      drawLinesPattern(canvas, camera, width, height, dpr, p.size ?? 100, theme, true);
      break;
    case 'dots':
      drawDotsPattern(canvas, theme, camera, width, height);
      break;
    case 'hex':
      drawHexPattern(canvas, theme, camera, width, height, dpr);
      break;
    case 'dunes':
      drawDunesPattern(canvas, theme, camera, width, height, dpr);
      break;
    case 'stars':
      drawStarsPattern(canvas, theme, camera, width, height);
      break;
    case 'none':
      break;
  }
}

function withWorldTransform(
  canvas: SkCanvas,
  camera: BgCamera,
  width: number,
  height: number,
  fn: (left: number, right: number, top: number, bottom: number) => void,
): void {
  const zoom = camera.zoom;
  canvas.save();
  canvas.translate(width / 2 - camera.x * zoom, height / 2 - camera.y * zoom);
  canvas.scale(zoom, zoom);
  fn(
    camera.x - width / (2 * zoom),
    camera.x + width / (2 * zoom),
    camera.y - height / (2 * zoom),
    camera.y + height / (2 * zoom),
  );
  canvas.restore();
}

/** Web drawLinesPattern — pixel-snapped screen-space grid/pinstripe.
 *  Whole grid is one Path → one stroke op (cheaper than per-line drawLine). */
function drawLinesPattern(
  canvas: SkCanvas,
  camera: BgCamera,
  width: number,
  height: number,
  dpr: number,
  spacingWorld: number,
  theme: BackgroundTheme,
  verticalOnly: boolean,
): void {
  const zoomed = spacingWorld * camera.zoom;
  if (zoomed < (verticalOnly ? 14 : 4)) return;
  const glowStyle = themePatternGlowStyle(theme);
  const builder = Skia.PathBuilder.Make();
  let offsetX = (-camera.x * camera.zoom + width / 2) % zoomed;
  if (offsetX < 0) offsetX += zoomed;
  for (let x = offsetX; x < width; x += zoomed) {
    const ix = Math.round(x) + 0.5;
    builder.moveTo(ix, 0);
    builder.lineTo(ix, height);
  }
  if (!verticalOnly) {
    let offsetY = (-camera.y * camera.zoom + height / 2) % zoomed;
    if (offsetY < 0) offsetY += zoomed;
    for (let y = offsetY; y < height; y += zoomed) {
      const iy = Math.round(y) + 0.5;
      builder.moveTo(0, iy);
      builder.lineTo(width, iy);
    }
  }
  const path = builder.build();
  // Neon glow: stroke the SAME path wide+faint first, then crisp main stroke.
  if (glowStyle) {
    canvas.drawPath(path, strokePaint(glowStyle, 3 / dpr, 1));
  }
  canvas.drawPath(path, patternStrokeFor(theme, verticalOnly ? 'v' : 'g'));
}

/** Web drawDotsPattern — world-lattice dots ≈1.4 screen px. */
function drawDotsPattern(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
): void {
  const size = theme.pattern.size ?? 90;
  if (size * camera.zoom < 14) return;
  withWorldTransform(canvas, camera, width, height, (left, right, top, bottom) => {
    const r = 1.4 / camera.zoom;
    const builder = Skia.PathBuilder.Make();
    for (let ix = Math.floor(left / size); ix <= Math.floor(right / size); ix++) {
      for (let iy = Math.floor(top / size); iy <= Math.floor(bottom / size); iy++) {
        builder.addCircle(ix * size, iy * size, r, false);
      }
    }
    canvas.drawPath(builder.build(), fillPaint(themePatternStyle(theme)));
  });
}

/** Web drawHexPattern — flat-top hexagon cells (circumradius size/2).
 *  NEON SERPENTS: optional per-cell FILL pass under the outline stroke
 *  (bg-neon-hex fills #0e1216 tiles and strokes #1f2830 bevels). */
function drawHexPattern(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
  dpr: number,
): void {
  const R = (theme.pattern.size ?? 120) / 2;
  const wStep = R * Math.sqrt(3);
  const hStep = R * 1.5;
  if (wStep * camera.zoom < 12) return;
  const fillStyle = themePatternFillStyle(theme);
  withWorldTransform(canvas, camera, width, height, (left, right, top, bottom) => {
    const row0 = Math.floor(top / hStep);
    const row1 = Math.floor(bottom / hStep);
    const colSpan = Math.floor((right - left) / wStep) + 2;
    if ((row1 - row0 + 1) * colSpan > 1600) return;
    const builder = Skia.PathBuilder.Make();
    for (let row = row0; row <= row1; row++) {
      const cy = row * hStep;
      const offset = row & 1 ? wStep / 2 : 0;
      const col0 = Math.floor((left - offset) / wStep);
      const col1 = Math.floor((right - offset) / wStep);
      for (let col = col0; col <= col1; col++) {
        const cx = col * wStep + offset;
        for (let v = 0; v < 6; v++) {
          const a = (Math.PI / 3) * v;
          const vx = cx + R * Math.cos(a);
          const vy = cy + R * Math.sin(a);
          if (v === 0) builder.moveTo(vx, vy);
          else builder.lineTo(vx, vy);
        }
        builder.close();
      }
    }
    const path = builder.build();
    if (fillStyle) {
      const fillKey = `${theme.id}|hexfill`;
      let fp = _themePaintCache.get(fillKey);
      if (!fp) {
        fp = fillPaint(fillStyle);
        if (_themePaintCache.size >= 96) _themePaintCache.clear();
        _themePaintCache.set(fillKey, fp);
      }
      canvas.drawPath(path, fp);
    }
    canvas.drawPath(
      path,
      strokePaint(themePatternStyle(theme), 1 / dpr / camera.zoom, 1),
    );
  });
}

/** Web drawDunesPattern — static sine bands locked to the world. */
function drawDunesPattern(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
  dpr: number,
): void {
  const size = theme.pattern.size ?? 150;
  if (size * camera.zoom < 26) return;
  withWorldTransform(canvas, camera, width, height, (left, right, top, bottom) => {
    const lambda = size * 1.9;
    const amp = size * 0.22;
    const stepX = size / 6;
    const builder = Skia.PathBuilder.Make();
    for (let row = Math.floor(top / size); row <= Math.floor(bottom / size); row++) {
      const baseY = row * size;
      const startX = Math.floor(left / stepX) * stepX;
      for (let x = startX; x <= right + stepX; x += stepX) {
        const y = baseY + Math.sin(x / lambda + row * 1.7) * amp;
        if (x === startX) builder.moveTo(x, y);
        else builder.lineTo(x, y);
      }
    }
    canvas.drawPath(
      builder.build(),
      strokePaint(themePatternStyle(theme), 2 / dpr / camera.zoom, 1),
    );
  });
}

/** Deterministic 0..1 hash for star jitter (web hash2). */
function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Web drawStarsPattern — deterministic two-depth star specks (screen space). */
function drawStarsPattern(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
): void {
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
  const left = camera.x - width / (2 * zoom);
  const right = camera.x + width / (2 * zoom);
  const top = camera.y - height / (2 * zoom);
  const bottom = camera.y + height / (2 * zoom);
  for (const pass of passes) {
    const cols = Math.ceil((right - left) / pass.size) + 1;
    const rows = Math.ceil((bottom - top) / pass.size) + 1;
    if (cols * rows > 600) continue;
    const builder = Skia.PathBuilder.Make();
    for (let ix = Math.floor(left / pass.size); ix <= Math.floor(right / pass.size); ix++) {
      for (let iy = Math.floor(top / pass.size); iy <= Math.floor(bottom / pass.size); iy++) {
        const wx = (ix + hash2(ix, iy)) * pass.size;
        const wy = (iy + hash2(iy * 7 + 13, ix * 5 + 3)) * pass.size;
        const sx = width / 2 + (wx - camera.x) * zoom;
        const sy = height / 2 + (wy - camera.y) * zoom;
        if (sx < -2 || sx > width + 2 || sy < -2 || sy > height + 2) continue;
        const r = pass.rBase + hash2(ix + 31, iy + 17) * 0.9;
        builder.addCircle(sx, sy, r, false);
      }
    }
    canvas.drawPath(
      builder.build(),
      fillPaint(`rgba(${pass.rgb},${pass.alpha})`),
    );
  }
}

// ─── Arena boundary (web hud.ts drawArenaBoundary :537-589) ─────────────────
// 3 theme-tinted strokes (60/20/3 × zoom) + camera-lag B_LERP 0.4 smoothing.

// PHASE-3 JITTER FIX: the ring is anchored to the RAW camera — the old
// 0.4-per-frame smoothed anchor trailed ~1.5 frames behind the world (grid,
// food, snakes all use the raw camera transform) and oscillated with speed
// changes → the visible world-vs-ring wobble (app offline "shaking" report).
let _bSmoothX = NaN;
let _bSmoothY = NaN;
const B_LERP = 1.0; // 1.0 = exact raw-camera anchor (smoothing disabled)

/** Reset the boundary smoothing state (new match / new arena). */
export function resetBoundarySmoothing(): void {
  _bSmoothX = NaN;
  _bSmoothY = NaN;
}

export function drawArenaBoundarySkia(
  canvas: SkCanvas,
  camera: BgCamera,
  width: number,
  height: number,
  mapRadius: number,
  theme: BackgroundTheme,
): void {
  if (mapRadius <= 0) return;
  const zoom = camera.zoom;
  const targetSx = width / 2 - camera.x * zoom;
  const targetSy = height / 2 - camera.y * zoom;
  if (Number.isNaN(_bSmoothX)) {
    _bSmoothX = targetSx;
    _bSmoothY = targetSy;
  } else {
    _bSmoothX += (targetSx - _bSmoothX) * B_LERP;
    _bSmoothY += (targetSy - _bSmoothY) * B_LERP;
  }
  const sx = _bSmoothX;
  const sy = _bSmoothY;
  const screenRadius = mapRadius * zoom;

  // Cull: skip if the entire boundary is off-screen
  if (
    sx + screenRadius < -50 || sx - screenRadius > width + 50 ||
    sy + screenRadius < -50 || sy - screenRadius > height + 50
  ) {
    return;
  }

  const [outer, mid, core] = themeBoundaryStrokes(theme);
  const rect: SkRect = Skia.XYWHRect(sx - screenRadius, sy - screenRadius, screenRadius * 2, screenRadius * 2);
  // Outer glow (thick, faint)
  canvas.drawOval(rect, strokePaint(outer, 60 * zoom, 1));
  // Mid glow
  canvas.drawOval(rect, strokePaint(mid, 20 * zoom, 1));
  // Core wall line (bright, thin)
  canvas.drawOval(rect, strokePaint(core, 3 * zoom, 1));
}
