// ============================================================================
// background-themes.ts — arena background catalog + Skia painters
// ============================================================================
// Port of the web's venom-arena-client/src/lib/snake/backgrounds.ts catalog
// (OWNER REQUEST 2026-12-14, regenerated from web source): 75 fully-static
// themes — 15 colour families × 5 patterns each (grid / dots / hex / stars /
// dunes). All ids are 'bg2-*'; every theme is deliberately dark (base
// luminance ≤ ~0.02) with faint patterns so food, snakes and the HUD always
// stay the brightest things on screen. Each theme is PURE DATA (base
// solid/linear/radial + world-locked pattern + accent) — the painters at the
// bottom are the Skia equivalents of the web drawBackgroundBase /
// drawBackgroundPattern / drawArenaBoundary (hud.ts:537-589).
// The active theme is resolved from the persisted player profile
// ('va_player_cache' → currentBackground) exactly like the web's AuthProvider
// → setActiveBackgroundTheme(player.currentBackground). Nothing equipped →
// the FIRST theme (bg2-obsidian-grid), mirroring the web's
// `getBackgroundById(id) ?? BACKGROUND_THEMES[0]` fallback — pre-2026-12-14
// 'bg-*' equipped ids no longer exist and fall back cleanly.
//
// neonTile: the web catalog type carries an optional Neon Serpents procedural
// tile floor (NeonTileSpec) but NONE of the 75 shipped themes set one. The
// field is kept for data parity; the Skia path does a graceful base-colour
// skip when it is ever set (see drawBackgroundPatternSkia).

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
  };
  accentRgb: string;
  /** optional Neon Serpents procedural tile-pattern floor (web parity; no
   *  shipped bg2-* theme sets one — Skia path skips it gracefully) */
  neonTile?: NeonTileSpec;
}

export type NeonTileKind =
  | 'hex'
  | 'grid'
  | 'blueprint'
  | 'dots'
  | 'checker'
  | 'brick'
  | 'diag'
  | 'tri'
  | 'diamond'
  | 'scales'
  | 'cross'
  | 'wave'
  | 'stars'
  | 'plank';

export interface NeonTileSpec {
  kind: NeonTileKind;
  a: string;
  b: string;
  c: string;
}

export const BACKGROUND_THEMES: BackgroundTheme[] = [
  // ── Obsidian (dark) ──────────────────────────────────────────────────────
  { category: "dark", id: "bg2-obsidian-grid", name: "Obsidian Grid", base: { type: "linear", colors: ['#12131a', '#0a0a0d'] }, pattern: { type: "grid", rgb: '156,166,211', opacity: 0.07 }, accentRgb: '104,120,202' },
  { category: "dark", id: "bg2-obsidian-dots", name: "Obsidian Dots", base: { type: "radial", colors: ['#12131a', '#0a0a0d'] }, pattern: { type: "dots", size: 90, rgb: '156,166,211', opacity: 0.1 }, accentRgb: '104,120,202' },
  { category: "dark", id: "bg2-obsidian-hex", name: "Obsidian Hex", base: { type: "linear", colors: ['#12131a', '#0a0a0d'] }, pattern: { type: "hex", size: 70, rgb: '156,166,211', opacity: 0.07 }, accentRgb: '104,120,202' },
  { category: "dark", id: "bg2-obsidian-stars", name: "Obsidian Stars", base: { type: "radial", colors: ['#12131a', '#0a0a0d'] }, pattern: { type: "stars", size: 260, rgb: '203,208,230', opacity: 0.16, glowRgb: '222,224,237', glowOpacity: 0.08 }, accentRgb: '104,120,202' },
  { category: "dark", id: "bg2-obsidian-dunes", name: "Obsidian Waves", base: { type: "linear", colors: ['#12131a', '#0a0a0d'] }, pattern: { type: "dunes", size: 220, rgb: '156,166,211', opacity: 0.06 }, accentRgb: '104,120,202' },
  // ── Midnight (vibrant) ───────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-midnight-grid", name: "Midnight Grid", base: { type: "radial", colors: ['#0a1122', '#060911'] }, pattern: { type: "grid", rgb: '130,162,237', opacity: 0.07 }, accentRgb: '66,118,240' },
  { category: "vibrant", id: "bg2-midnight-dots", name: "Midnight Dots", base: { type: "linear", colors: ['#0a1122', '#060911'] }, pattern: { type: "dots", size: 90, rgb: '130,162,237', opacity: 0.1 }, accentRgb: '66,118,240' },
  { category: "vibrant", id: "bg2-midnight-hex", name: "Midnight Hex", base: { type: "radial", colors: ['#0a1122', '#060911'] }, pattern: { type: "hex", size: 70, rgb: '130,162,237', opacity: 0.07 }, accentRgb: '66,118,240' },
  { category: "vibrant", id: "bg2-midnight-stars", name: "Midnight Stars", base: { type: "linear", colors: ['#0a1122', '#060911'] }, pattern: { type: "stars", size: 260, rgb: '203,211,230', opacity: 0.16, glowRgb: '222,226,237', glowOpacity: 0.08 }, accentRgb: '66,118,240' },
  { category: "vibrant", id: "bg2-midnight-dunes", name: "Midnight Waves", base: { type: "radial", colors: ['#0a1122', '#060911'] }, pattern: { type: "dunes", size: 220, rgb: '130,162,237', opacity: 0.06 }, accentRgb: '66,118,240' },
  // ── Abyss (vibrant) ──────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-abyss-grid", name: "Abyss Grid", base: { type: "linear", colors: ['#081620', '#050d12'] }, pattern: { type: "grid", rgb: '126,193,241', opacity: 0.07 }, accentRgb: '61,168,245' },
  { category: "vibrant", id: "bg2-abyss-dots", name: "Abyss Dots", base: { type: "radial", colors: ['#081620', '#050d12'] }, pattern: { type: "dots", size: 90, rgb: '126,193,241', opacity: 0.1 }, accentRgb: '61,168,245' },
  { category: "vibrant", id: "bg2-abyss-hex", name: "Abyss Hex", base: { type: "linear", colors: ['#081620', '#050d12'] }, pattern: { type: "hex", size: 70, rgb: '126,193,241', opacity: 0.07 }, accentRgb: '61,168,245' },
  { category: "vibrant", id: "bg2-abyss-stars", name: "Abyss Stars", base: { type: "radial", colors: ['#081620', '#050d12'] }, pattern: { type: "stars", size: 260, rgb: '203,219,230', opacity: 0.16, glowRgb: '222,231,237', glowOpacity: 0.08 }, accentRgb: '61,168,245' },
  { category: "vibrant", id: "bg2-abyss-dunes", name: "Abyss Waves", base: { type: "linear", colors: ['#081620', '#050d12'] }, pattern: { type: "dunes", size: 220, rgb: '126,193,241', opacity: 0.06 }, accentRgb: '61,168,245' },
  // ── Lagoon (vibrant) ─────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-lagoon-grid", name: "Lagoon Grid", base: { type: "radial", colors: ['#061719', '#051012'] }, pattern: { type: "grid", rgb: '126,229,241', opacity: 0.07 }, accentRgb: '61,226,245' },
  { category: "vibrant", id: "bg2-lagoon-dots", name: "Lagoon Dots", base: { type: "linear", colors: ['#061719', '#051012'] }, pattern: { type: "dots", size: 90, rgb: '126,229,241', opacity: 0.1 }, accentRgb: '61,226,245' },
  { category: "vibrant", id: "bg2-lagoon-hex", name: "Lagoon Hex", base: { type: "radial", colors: ['#061719', '#051012'] }, pattern: { type: "hex", size: 70, rgb: '126,229,241', opacity: 0.07 }, accentRgb: '61,226,245' },
  { category: "vibrant", id: "bg2-lagoon-stars", name: "Lagoon Stars", base: { type: "linear", colors: ['#061719', '#051012'] }, pattern: { type: "stars", size: 260, rgb: '203,227,230', opacity: 0.16, glowRgb: '222,236,237', glowOpacity: 0.08 }, accentRgb: '61,226,245' },
  { category: "vibrant", id: "bg2-lagoon-dunes", name: "Lagoon Waves", base: { type: "radial", colors: ['#061719', '#051012'] }, pattern: { type: "dunes", size: 220, rgb: '126,229,241', opacity: 0.06 }, accentRgb: '61,226,245' },
  // ── Jade (vibrant) ───────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-jade-grid", name: "Jade Grid", base: { type: "linear", colors: ['#071811', '#06110d'] }, pattern: { type: "grid", rgb: '134,234,200', opacity: 0.07 }, accentRgb: '71,235,180' },
  { category: "vibrant", id: "bg2-jade-dots", name: "Jade Dots", base: { type: "radial", colors: ['#071811', '#06110d'] }, pattern: { type: "dots", size: 90, rgb: '134,234,200', opacity: 0.1 }, accentRgb: '71,235,180' },
  { category: "vibrant", id: "bg2-jade-hex", name: "Jade Hex", base: { type: "linear", colors: ['#071811', '#06110d'] }, pattern: { type: "hex", size: 70, rgb: '134,234,200', opacity: 0.07 }, accentRgb: '71,235,180' },
  { category: "vibrant", id: "bg2-jade-stars", name: "Jade Stars", base: { type: "radial", colors: ['#071811', '#06110d'] }, pattern: { type: "stars", size: 260, rgb: '203,230,221', opacity: 0.16, glowRgb: '222,237,232', glowOpacity: 0.08 }, accentRgb: '71,235,180' },
  { category: "vibrant", id: "bg2-jade-dunes", name: "Jade Waves", base: { type: "linear", colors: ['#071811', '#06110d'] }, pattern: { type: "dunes", size: 220, rgb: '134,234,200', opacity: 0.06 }, accentRgb: '71,235,180' },
  // ── Forest (dark) ────────────────────────────────────────────────────────
  { category: "dark", id: "bg2-forest-grid", name: "Forest Grid", base: { type: "radial", colors: ['#08170d', '#071009'] }, pattern: { type: "grid", rgb: '137,230,160', opacity: 0.07 }, accentRgb: '76,230,115' },
  { category: "dark", id: "bg2-forest-dots", name: "Forest Dots", base: { type: "linear", colors: ['#08170d', '#071009'] }, pattern: { type: "dots", size: 90, rgb: '137,230,160', opacity: 0.1 }, accentRgb: '76,230,115' },
  { category: "dark", id: "bg2-forest-hex", name: "Forest Hex", base: { type: "radial", colors: ['#08170d', '#071009'] }, pattern: { type: "hex", size: 70, rgb: '137,230,160', opacity: 0.07 }, accentRgb: '76,230,115' },
  { category: "dark", id: "bg2-forest-stars", name: "Forest Stars", base: { type: "linear", colors: ['#08170d', '#071009'] }, pattern: { type: "stars", size: 260, rgb: '203,230,210', opacity: 0.16, glowRgb: '222,237,226', glowOpacity: 0.08 }, accentRgb: '76,230,115' },
  { category: "dark", id: "bg2-forest-dunes", name: "Forest Waves", base: { type: "radial", colors: ['#08170d', '#071009'] }, pattern: { type: "dunes", size: 220, rgb: '137,230,160', opacity: 0.06 }, accentRgb: '76,230,115' },
  // ── Moss (dark) ──────────────────────────────────────────────────────────
  { category: "dark", id: "bg2-moss-grid", name: "Moss Grid", base: { type: "linear", colors: ['#0f1609', '#0b1007'] }, pattern: { type: "grid", rgb: '176,226,141', opacity: 0.07 }, accentRgb: '141,224,82' },
  { category: "dark", id: "bg2-moss-dots", name: "Moss Dots", base: { type: "radial", colors: ['#0f1609', '#0b1007'] }, pattern: { type: "dots", size: 90, rgb: '176,226,141', opacity: 0.1 }, accentRgb: '141,224,82' },
  { category: "dark", id: "bg2-moss-hex", name: "Moss Hex", base: { type: "linear", colors: ['#0f1609', '#0b1007'] }, pattern: { type: "hex", size: 70, rgb: '176,226,141', opacity: 0.07 }, accentRgb: '141,224,82' },
  { category: "dark", id: "bg2-moss-stars", name: "Moss Stars", base: { type: "radial", colors: ['#0f1609', '#0b1007'] }, pattern: { type: "stars", size: 260, rgb: '215,230,203', opacity: 0.16, glowRgb: '228,237,222', glowOpacity: 0.08 }, accentRgb: '141,224,82' },
  { category: "dark", id: "bg2-moss-dunes", name: "Moss Waves", base: { type: "linear", colors: ['#0f1609', '#0b1007'] }, pattern: { type: "dunes", size: 220, rgb: '176,226,141', opacity: 0.06 }, accentRgb: '141,224,82' },
  // ── Amber (vibrant) ──────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-amber-grid", name: "Amber Grid", base: { type: "radial", colors: ['#1b1307', '#110d06'] }, pattern: { type: "grid", rgb: '237,198,130', opacity: 0.07 }, accentRgb: '240,176,66' },
  { category: "vibrant", id: "bg2-amber-dots", name: "Amber Dots", base: { type: "linear", colors: ['#1b1307', '#110d06'] }, pattern: { type: "dots", size: 90, rgb: '237,198,130', opacity: 0.1 }, accentRgb: '240,176,66' },
  { category: "vibrant", id: "bg2-amber-hex", name: "Amber Hex", base: { type: "radial", colors: ['#1b1307', '#110d06'] }, pattern: { type: "hex", size: 70, rgb: '237,198,130', opacity: 0.07 }, accentRgb: '240,176,66' },
  { category: "vibrant", id: "bg2-amber-stars", name: "Amber Stars", base: { type: "linear", colors: ['#1b1307', '#110d06'] }, pattern: { type: "stars", size: 260, rgb: '230,220,203', opacity: 0.16, glowRgb: '237,232,222', glowOpacity: 0.08 }, accentRgb: '240,176,66' },
  { category: "vibrant", id: "bg2-amber-dunes", name: "Amber Waves", base: { type: "radial", colors: ['#1b1307', '#110d06'] }, pattern: { type: "dunes", size: 220, rgb: '237,198,130', opacity: 0.06 }, accentRgb: '240,176,66' },
  // ── Copper (vibrant) ─────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-copper-grid", name: "Copper Grid", base: { type: "linear", colors: ['#1f1109', '#110a06'] }, pattern: { type: "grid", rgb: '237,166,130', opacity: 0.07 }, accentRgb: '240,124,66' },
  { category: "vibrant", id: "bg2-copper-dots", name: "Copper Dots", base: { type: "radial", colors: ['#1f1109', '#110a06'] }, pattern: { type: "dots", size: 90, rgb: '237,166,130', opacity: 0.1 }, accentRgb: '240,124,66' },
  { category: "vibrant", id: "bg2-copper-hex", name: "Copper Hex", base: { type: "linear", colors: ['#1f1109', '#110a06'] }, pattern: { type: "hex", size: 70, rgb: '237,166,130', opacity: 0.07 }, accentRgb: '240,124,66' },
  { category: "vibrant", id: "bg2-copper-stars", name: "Copper Stars", base: { type: "radial", colors: ['#1f1109', '#110a06'] }, pattern: { type: "stars", size: 260, rgb: '230,212,203', opacity: 0.16, glowRgb: '237,227,222', glowOpacity: 0.08 }, accentRgb: '240,124,66' },
  { category: "vibrant", id: "bg2-copper-dunes", name: "Copper Waves", base: { type: "linear", colors: ['#1f1109', '#110a06'] }, pattern: { type: "dunes", size: 220, rgb: '237,166,130', opacity: 0.06 }, accentRgb: '240,124,66' },
  // ── Ember (vibrant) ──────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-ember-grid", name: "Ember Grid", base: { type: "radial", colors: ['#220c0a', '#110706'] }, pattern: { type: "grid", rgb: '237,139,130', opacity: 0.07 }, accentRgb: '240,81,66' },
  { category: "vibrant", id: "bg2-ember-dots", name: "Ember Dots", base: { type: "linear", colors: ['#220c0a', '#110706'] }, pattern: { type: "dots", size: 90, rgb: '237,139,130', opacity: 0.1 }, accentRgb: '240,81,66' },
  { category: "vibrant", id: "bg2-ember-hex", name: "Ember Hex", base: { type: "radial", colors: ['#220c0a', '#110706'] }, pattern: { type: "hex", size: 70, rgb: '237,139,130', opacity: 0.07 }, accentRgb: '240,81,66' },
  { category: "vibrant", id: "bg2-ember-stars", name: "Ember Stars", base: { type: "linear", colors: ['#220c0a', '#110706'] }, pattern: { type: "stars", size: 260, rgb: '230,206,203', opacity: 0.16, glowRgb: '237,223,222', glowOpacity: 0.08 }, accentRgb: '240,81,66' },
  { category: "vibrant", id: "bg2-ember-dunes", name: "Ember Waves", base: { type: "radial", colors: ['#220c0a', '#110706'] }, pattern: { type: "dunes", size: 220, rgb: '237,139,130', opacity: 0.06 }, accentRgb: '240,81,66' },
  // ── Wine (vibrant) ───────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-wine-grid", name: "Wine Grid", base: { type: "linear", colors: ['#210b12', '#11060a'] }, pattern: { type: "grid", rgb: '234,134,167', opacity: 0.07 }, accentRgb: '235,71,126' },
  { category: "vibrant", id: "bg2-wine-dots", name: "Wine Dots", base: { type: "radial", colors: ['#210b12', '#11060a'] }, pattern: { type: "dots", size: 90, rgb: '234,134,167', opacity: 0.1 }, accentRgb: '235,71,126' },
  { category: "vibrant", id: "bg2-wine-hex", name: "Wine Hex", base: { type: "linear", colors: ['#210b12', '#11060a'] }, pattern: { type: "hex", size: 70, rgb: '234,134,167', opacity: 0.07 }, accentRgb: '235,71,126' },
  { category: "vibrant", id: "bg2-wine-stars", name: "Wine Stars", base: { type: "radial", colors: ['#210b12', '#11060a'] }, pattern: { type: "stars", size: 260, rgb: '230,203,212', opacity: 0.16, glowRgb: '237,222,227', glowOpacity: 0.08 }, accentRgb: '235,71,126' },
  { category: "vibrant", id: "bg2-wine-dunes", name: "Wine Waves", base: { type: "linear", colors: ['#210b12', '#11060a'] }, pattern: { type: "dunes", size: 220, rgb: '234,134,167', opacity: 0.06 }, accentRgb: '235,71,126' },
  // ── Orchid (dark) ────────────────────────────────────────────────────────
  { category: "dark", id: "bg2-orchid-grid", name: "Orchid Grid", base: { type: "radial", colors: ['#1f0c1f', '#100710'] }, pattern: { type: "grid", rgb: '230,137,230', opacity: 0.07 }, accentRgb: '230,76,230' },
  { category: "dark", id: "bg2-orchid-dots", name: "Orchid Dots", base: { type: "linear", colors: ['#1f0c1f', '#100710'] }, pattern: { type: "dots", size: 90, rgb: '230,137,230', opacity: 0.1 }, accentRgb: '230,76,230' },
  { category: "dark", id: "bg2-orchid-hex", name: "Orchid Hex", base: { type: "radial", colors: ['#1f0c1f', '#100710'] }, pattern: { type: "hex", size: 70, rgb: '230,137,230', opacity: 0.07 }, accentRgb: '230,76,230' },
  { category: "dark", id: "bg2-orchid-stars", name: "Orchid Stars", base: { type: "linear", colors: ['#1f0c1f', '#100710'] }, pattern: { type: "stars", size: 260, rgb: '230,203,230', opacity: 0.16, glowRgb: '237,222,237', glowOpacity: 0.08 }, accentRgb: '230,76,230' },
  { category: "dark", id: "bg2-orchid-dunes", name: "Orchid Waves", base: { type: "radial", colors: ['#1f0c1f', '#100710'] }, pattern: { type: "dunes", size: 220, rgb: '230,137,230', opacity: 0.06 }, accentRgb: '230,76,230' },
  // ── Violet (vibrant) ─────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-violet-grid", name: "Violet Grid", base: { type: "linear", colors: ['#160b21', '#0b0611'] }, pattern: { type: "grid", rgb: '184,134,234', opacity: 0.07 }, accentRgb: '153,71,235' },
  { category: "vibrant", id: "bg2-violet-dots", name: "Violet Dots", base: { type: "radial", colors: ['#160b21', '#0b0611'] }, pattern: { type: "dots", size: 90, rgb: '184,134,234', opacity: 0.1 }, accentRgb: '153,71,235' },
  { category: "vibrant", id: "bg2-violet-hex", name: "Violet Hex", base: { type: "linear", colors: ['#160b21', '#0b0611'] }, pattern: { type: "hex", size: 70, rgb: '184,134,234', opacity: 0.07 }, accentRgb: '153,71,235' },
  { category: "vibrant", id: "bg2-violet-stars", name: "Violet Stars", base: { type: "radial", colors: ['#160b21', '#0b0611'] }, pattern: { type: "stars", size: 260, rgb: '217,203,230', opacity: 0.16, glowRgb: '230,222,237', glowOpacity: 0.08 }, accentRgb: '153,71,235' },
  { category: "vibrant", id: "bg2-violet-dunes", name: "Violet Waves", base: { type: "linear", colors: ['#160b21', '#0b0611'] }, pattern: { type: "dunes", size: 220, rgb: '184,134,234', opacity: 0.06 }, accentRgb: '153,71,235' },
  // ── Indigo (vibrant) ─────────────────────────────────────────────────────
  { category: "vibrant", id: "bg2-indigo-grid", name: "Indigo Grid", base: { type: "radial", colors: ['#0c0a22', '#070611'] }, pattern: { type: "grid", rgb: '139,130,237', opacity: 0.07 }, accentRgb: '81,66,240' },
  { category: "vibrant", id: "bg2-indigo-dots", name: "Indigo Dots", base: { type: "linear", colors: ['#0c0a22', '#070611'] }, pattern: { type: "dots", size: 90, rgb: '139,130,237', opacity: 0.1 }, accentRgb: '81,66,240' },
  { category: "vibrant", id: "bg2-indigo-hex", name: "Indigo Hex", base: { type: "radial", colors: ['#0c0a22', '#070611'] }, pattern: { type: "hex", size: 70, rgb: '139,130,237', opacity: 0.07 }, accentRgb: '81,66,240' },
  { category: "vibrant", id: "bg2-indigo-stars", name: "Indigo Stars", base: { type: "linear", colors: ['#0c0a22', '#070611'] }, pattern: { type: "stars", size: 260, rgb: '206,203,230', opacity: 0.16, glowRgb: '223,222,237', glowOpacity: 0.08 }, accentRgb: '81,66,240' },
  { category: "vibrant", id: "bg2-indigo-dunes", name: "Indigo Waves", base: { type: "radial", colors: ['#0c0a22', '#070611'] }, pattern: { type: "dunes", size: 220, rgb: '139,130,237', opacity: 0.06 }, accentRgb: '81,66,240' },
  // ── Graphite (dark) ──────────────────────────────────────────────────────
  { category: "dark", id: "bg2-graphite-grid", name: "Graphite Grid", base: { type: "linear", colors: ['#121415', '#0b0b0c'] }, pattern: { type: "grid", rgb: '164,184,204', opacity: 0.07 }, accentRgb: '114,153,192' },
  { category: "dark", id: "bg2-graphite-dots", name: "Graphite Dots", base: { type: "radial", colors: ['#121415', '#0b0b0c'] }, pattern: { type: "dots", size: 90, rgb: '164,184,204', opacity: 0.1 }, accentRgb: '114,153,192' },
  { category: "dark", id: "bg2-graphite-hex", name: "Graphite Hex", base: { type: "linear", colors: ['#121415', '#0b0b0c'] }, pattern: { type: "hex", size: 70, rgb: '164,184,204', opacity: 0.07 }, accentRgb: '114,153,192' },
  { category: "dark", id: "bg2-graphite-stars", name: "Graphite Stars", base: { type: "radial", colors: ['#121415', '#0b0b0c'] }, pattern: { type: "stars", size: 260, rgb: '203,217,230', opacity: 0.16, glowRgb: '222,230,237', glowOpacity: 0.08 }, accentRgb: '114,153,192' },
  { category: "dark", id: "bg2-graphite-dunes", name: "Graphite Waves", base: { type: "linear", colors: ['#121415', '#0b0b0c'] }, pattern: { type: "dunes", size: 220, rgb: '164,184,204', opacity: 0.06 }, accentRgb: '114,153,192' },
];

/** First catalog theme — the web's fallback for unknown/stale equipped ids
 *  (`getBackgroundById(id) ?? BACKGROUND_THEMES[0]`, backgrounds.ts:217).
 *  Pre-2026-12-14 'bg-*' ids land here cleanly. */
export const CLASSIC_DARK: BackgroundTheme = BACKGROUND_THEMES[0]!;

// ─── Active theme resolution (web setActiveBackgroundTheme parity) ──────────

let activeTheme: BackgroundTheme = CLASSIC_DARK;

/** Explicit theme override (web AuthProvider → setActiveBackgroundTheme). */
export function setActiveBackgroundTheme(id: string | null | undefined): void {
  activeTheme = getBackgroundById(id ?? '') ?? CLASSIC_DARK;
}

export function getActiveBackgroundTheme(): BackgroundTheme {
  return activeTheme;
}

export function getBackgroundById(id: string): BackgroundTheme | undefined {
  return BACKGROUND_THEMES.find((t) => t.id === id);
}

/** Cached player-cache read — resolves the equipped background theme. */
let _profileCacheRaw: string | null = null;
let _profileCacheTheme: BackgroundTheme = CLASSIC_DARK;

/** Read 'va_player_cache' → currentBackground (web AuthProvider parity).
 *  Falls back to the FIRST theme when nothing is equipped / profile missing /
 *  the id is a stale pre-bg2 catalog entry (web getBackgroundById ?? [0]). */
export function resolveActiveBackgroundTheme(): BackgroundTheme {
  let raw: string | null = null;
  try {
    raw = storage.getItem('va_player_cache');
  } catch {
    raw = null;
  }
  if (raw !== _profileCacheRaw) {
    _profileCacheRaw = raw;
    let theme: BackgroundTheme = CLASSIC_DARK;
    if (raw) {
      try {
        const bgId = (JSON.parse(raw) as { currentBackground?: string }).currentBackground;
        theme = getBackgroundById(bgId ?? '') ?? CLASSIC_DARK;
      } catch {
        theme = CLASSIC_DARK;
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

/** Paint the world-locked pattern (grid/pinstripe/dunes/dots/hex/stars).
 *
 *  NATIVE NOTE (neonTile graceful skip): the web drawBackgroundPattern
 *  early-returns into drawNeonTilePattern when a theme carries a
 *  NeonTileSpec — a DOM-canvas tile + ctx.createPattern repeat fill that has
 *  no Hermes-safe Skia equivalent here. None of the 75 shipped bg2-* themes
 *  set neonTile; if one ever does, this path keeps the BASE colour only
 *  (documented deviation — no wrong-pattern overlay). */
export function drawBackgroundPatternSkia(
  canvas: SkCanvas,
  theme: BackgroundTheme,
  camera: BgCamera,
  width: number,
  height: number,
  dpr: number,
): void {
  if (theme.neonTile) return; // graceful skip — see NATIVE NOTE above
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
 *  Whole grid is one Path → one stroke op (cheaper than per-line drawLine).
 *  Grid spacing falls back to 100 (= web ARENA_GRID_SIZE) when the spec omits
 *  size — every bg2-*-grid theme does. */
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

/** Web drawHexPattern — flat-top hexagon cells (circumradius size/2). */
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
    canvas.drawPath(
      builder.build(),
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
