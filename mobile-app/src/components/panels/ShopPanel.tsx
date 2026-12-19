// ============================================================================
// ShopPanel.tsx — Identity Workshop & Shop (full web cosmetics-shop.tsx parity)
// ============================================================================
// Web source: venom-arena-client/src/components/panels/cosmetics-shop.tsx
// (+ cosmetics/cosmetics-types.ts, cosmetics-cards.tsx, backgrounds-section.tsx).
//
// Views (web tabs, same labels): My Inventory · 🎨 Skin & Effect Gallery ·
// Backgrounds · 🧬 Genetic Pattern Lab. Gallery category filters (web exact):
// 🌈 All Items / ⚡ Neon Serpents (893) / 🐍 Ready Presets (Free!) / ✨ Premium Shop.
//
// Catalog (all prices/values 1:1 with the web):
//   • Gallery = PRESET_SKINS (web SKIN_PRESETS) ONLY — the web shop never sells
//     the 10 engine atlas DEFAULT_SKINS (skin-viper-green … skin-cyber-phantom).
//     Any engine default still referenced by currentSkin/unlockedSkins is
//     resurfaced in My Inventory as an owned item so equips keep working.
//   • ALL_COSMETICS + PASS_FREE_COSMETICS + PASS_ELITE_COSMETICS +
//     LEGACY_PREMIUM_COSMETICS from @/lib/game-config (same ids/costs/rarity)
//   • Pass skins are registered into the native skin registry on module load
//     (registerSkinAsset) so the game engine can draw them once claimed.
//
// Flows (server contract — every shop route is POST-only, web-identical):
//   • Buy/equip premium: POST /api/player/cosmetic { action, skinId } with
//     action='buy' when unowned (server deducts chips, unlocks AND equips the
//     fresh purchase atomically) or action='equip' when owned (server sets
//     currentSkin). One request — no separate current-skin call.
//   • Free presets + legacy engine defaults + NEON SERPENTS (893-skin
//     catalog, all free): POST /api/player/current-skin { skinId }.
//   • Backgrounds: POST /api/player/background { backgroundId } (ids validated
//     against the web's 75-theme bg2-* catalog (2026-12-14; old bg-* ids fall back).
//   • Genetic Lab: local save (venom_custom_skin_state) + POST
//     /api/player/custom-skins with the WEB body shape
//     { name, colors, bodyStyle, taperStyle, glow, id? } — deploy upserts
//     id='custom-lab-skin', save-to-inventory omits id (server generates one).
//     Native extras (segments/labBodyStyle/labTaperStyle) stay LOCAL-only.
//     Then POST /api/player/current-skin { skinId }.
//   • Inventory: DELETE /api/player/custom-skins { id } (web parity).
//
// Preview: LIVE wiggle preview — ShopSnakePreview is a 1:1 RN Skia port of
// the website's GameSnakePreview economy mode (same seeded movement,
// pre-simulated buffer, fixed-step walk, gradient segments + head + eyes),
// matching the web shop card-for-card.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { ShopSnakePreview } from '@/components/ShopSnakePreview';
import { DemoShopPreview } from '@/components/DemoShopPreview';
import { BackgroundSwatchPreview } from '@/components/BackgroundSwatchPreview';
import { trackPreviewVisibility } from '@/components/preview-visibility';
import { getWebBgSpec } from '@/lib/game/web-theme-specs';
import { BACKGROUND_THEMES } from '@/lib/game/background-themes';
import { WEB_SKIN_PRESETS } from '@/lib/game/web-presets';
import { getPresetVisualProps, getPatternVisualProps } from '@/lib/game/preset-visuals';
import { getDemoSkin } from '@/lib/game/demo-skin-data';
import { getDemoSkin as getWebDemoMeta } from '@/lib/game/web-demo/demo-skins';
import { apiJson, ApiError } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  GhostButton,
  GradientCTA,
  Loading,
  GlowBlob,
  getThemeMode,
  useStyles,
} from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import {
  BackpackIcon,
  CheckCircle2Icon,
  CrownIcon,
  PlusIcon,
  ShoppingBagIcon,
  SparklesIcon,
  Trash2Icon,
  WallpaperIcon,
} from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { NEON_SKINS, type NeonSkinDef } from '@/lib/game/neon-serpents';
import { NEON_ECONOMY } from '@/lib/game/neon-economy.generated';
import {
  packSkinIds,
  packSummary,
  STARTER_PACK_COUNT,
  LEGENDARY_PACK_COUNT,
  type PackTier,
} from '@/lib/game/skin-packs';
import { NeonSkinCard } from '@/components/panels/shop/NeonSkinCard';
import {
  DEFAULT_SKINS,
  registerSkinAsset,
  type SkinAsset,
} from '@/lib/game/skins';
import { PRESET_SKINS, PREMIUM_COSMETIC_SKINS } from '@/lib/game/preset-skins';
import {
  ALL_COSMETICS,
  LEGACY_PREMIUM_COSMETICS,
  PASS_ELITE_COSMETICS,
  PASS_FREE_COSMETICS,
  type Skin,
} from '@/lib/game-config';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import {
  loadLocalCustomSkinState,
  registerCustomSkinData,
  removeCustomSkinData,
  saveLocalCustomSkinState,
  type CustomSkinSegment,
  type LocalCustomSkinState,
} from '@/lib/game/custom-skins';
import type { SkinRarity } from '@/lib/game/types';

// ─── Web catalog constants (cosmetics-types.ts / backgrounds.ts parity) ──────

const MAX_CUSTOM = 5;
const LAB_SKIN_ID = 'custom-lab-skin';
const WEB_DEFAULT_SEQUENCE = ['#06b6d4', '#a855f7', '#06b6d4', '#a855f7'];

type ShopView = 'inventory' | 'presets' | 'backgrounds' | 'editor';
type CategoryFilter = 'all' | 'neon' | 'presets' | 'premium';
// Premium Shop sub-tabs (web cosmetics/cosmetics-types.ts PREMIUM_SUB_TABS).
type PremiumSub = 'rare' | 'epic' | 'legendary' | 'packs';
const PREMIUM_SUB_TABS: { id: PremiumSub; label: string }[] = [
  { id: 'rare', label: '🔵 Rare' },
  { id: 'epic', label: '🟣 Epic' },
  { id: 'legendary', label: '🟡 Legendary' },
  { id: 'packs', label: '🎁 Buy Pack' },
];
type BodyStyle =
  | 'smooth'
  | 'dragon'
  | 'armored'
  | 'crystal'
  | 'obsidian'
  | 'basilisk'
  | 'stellar'
  | 'fortress'
  | 'stingray'
  | 'phantom';
type TaperStyle = 'natural' | 'uniform' | 'wave' | 'heavy';
type BgFilter = 'all' | 'light' | 'dark' | 'vibrant';

interface CustomSkinEntry {
  id: string;
  name: string;
  colors: string[];
  bodyStyle: string;
  taperStyle: string;
  glow: boolean;
}

interface BgTheme {
  id: string;
  name: string;
  category: 'light' | 'dark' | 'vibrant';
  c1: string;
  c2?: string;
  accent: string;
}

const VIEW_TABS: Array<{
  id: ShopView;
  label: string;
  /** Web tab icons (lucide Backpack / Wallpaper at w-3.5 = 14px); gallery + lab keep emoji. */
  Icon?: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { id: 'inventory', label: 'My Inventory', Icon: BackpackIcon },
  { id: 'backgrounds', label: 'Backgrounds', Icon: WallpaperIcon },
  { id: 'presets', label: '🎨 Skin & Effect Gallery' },
  { id: 'editor', label: '🧬 Genetic Pattern Lab' },
];

// Web parity (cosmetics-types.ts CATEGORY_TABS): Presets / Premium Shop / All.
// Neon skins live inside Premium Shop's rarity sub-tabs (🔵/🟣/🟡) + the All
// view — there is no standalone Neon tab on the website.
const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'presets', label: '🐍 Ready Presets (Free!)' },
  { id: 'premium', label: '✨ Premium Shop' },
  { id: 'all', label: '🌈 All Items' },
];

// ─── Web-exact RENDERED palette (canvas-pixel verified 2026-11-24) ──────────
// The site's Tailwind v4 oklch tokens render DIFFERENTLY from the classic hex
// the app palette was mined with. Chrome pixel truth (canvas fillStyle →
// getImageData, cross-checked against PWA screenshots):
//   --gold      oklch(0.619 .139 91.1)  → #A58100  (NOT #D4AF37)
//   --gold-bright oklch(0.672 .145 93.2) → #B49200  (NOT #E8C547)
//   --gold-dark oklch(0.483 .101 86.6)  → #775900  (NOT #9A7B2E)
//   --bronze    oklch(0.408 .063 74.3)  → #5E4420  (NOT #7A5F3A)
//   primary-foreground (dark)           → #09090B
//   emerald-400 → #00D492 · emerald-500 #00BC7D · emerald-600 #009966
//   teal-400 → #00CDBA · teal-500 #00BBA7 · teal-600 #00948A
//   amber-300 #FFDA59 · amber-400 #FFB900 · amber-500 #FE9A00
//   slate-300 #CAD5E2 · slate-400 #90A1B9 · slate-500 #62748E
//   slate-800 #1D293D · slate-900 #0F172B · slate-950 #020618
// Light mode (globals.css html.light): --gold #B45309, --gold-bright #D97706,
// --gold-dark #78350F, primary buttons #F5A33E + border #D97706.
const WEB = {
  gold: '#A58100',
  goldBright: '#B49200',
  goldDark: '#775900',
  primaryFg: '#09090B',
  bronze: '#5E4420',
  bronzeDark: '#312A26',
  emerald400: '#00D492',
  emerald500: '#00BC7D',
  emerald600: '#009966',
  emerald800: '#125F3A',
  emerald950: '#002C22',
  emerald100: '#D0FAE5',
  teal400: '#00CDBA',
  teal500: '#00BBA7',
  teal600: '#00948A',
  amber300: '#FFDA59',
  amber400: '#FFB900',
  amber500: '#FE9A00',
  amber200: '#FEE683',
  amber300Bc: '#FFDA59',
  slate200: '#E2E8F0',
  slate300: '#CAD5E2',
  slate400: '#90A1B9',
  slate500: '#62748E',
  slate700: '#314158',
  slate800: '#1D293D',
  slate900: '#0F172B',
  slate950: '#020618',
  rose400: '#FF637E',
  rose800: '#A50036',
  rose950: '#4D0218',
  // light counterparts (html.light rules)
  lGoldText: '#B45309',
  lGoldBright: '#D97706',
  lGoldDark: '#78350F',
  lEmerald: '#047857',
  lRose: '#B91C1C',
  lInk: '#0F172A',
  lInk2: '#1E293B',
  lWhite: '#FFFFFF',
  lIvory: '#FEF8EE',
  lAmberBc: '#FDE68A',
  lAmberBc2: '#FCD34D',
  lSlate50: '#F8FAFC',
  lSlate100Bc: '#CBD5E1',
  lPrimary: '#F5A33E',
  lPrimaryBc: '#D97706',
};

/** Web view-tab active treatments (cosmetics-shop.tsx:529-573): inventory=emerald-600,
 *  backgrounds=teal-600, gallery=primary, lab=bronze — RENDERED values. The
 *  gallery (bg-primary) follows html.light's #F5A33E + text #0F172A; the other
 *  three accent fills are theme-invariant. */
const VIEW_TAB_ACTIVE_DARK: Record<ShopView, { backgroundColor: string; textColor: string }> = {
  inventory: { backgroundColor: WEB.emerald600, textColor: '#FFFFFF' },
  backgrounds: { backgroundColor: WEB.teal600, textColor: '#FFFFFF' },
  presets: { backgroundColor: WEB.gold, textColor: WEB.primaryFg },
  editor: { backgroundColor: WEB.bronze, textColor: '#FFFFFF' },
};
const VIEW_TAB_ACTIVE_LIGHT: Record<ShopView, { backgroundColor: string; textColor: string }> = {
  ...VIEW_TAB_ACTIVE_DARK,
  presets: { backgroundColor: WEB.lPrimary, textColor: WEB.lInk },
};
const viewTabActive = () =>
  getThemeMode() === 'light' ? VIEW_TAB_ACTIVE_LIGHT : VIEW_TAB_ACTIVE_DARK;

/** The 28-swatch genetic palette (web PALETTE_COLORS — same order/hex). */
const PALETTE_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Red Alert', hex: '#ef4444' },
  { name: 'Solar Orange', hex: '#f97316' },
  { name: 'Midas Gold', hex: '#f59e0b' },
  { name: 'Lemon Yellow', hex: '#facc15' },
  { name: 'Acid Green', hex: '#22c55e' },
  { name: 'Bright Turquoise', hex: '#14b8a6' },
  { name: 'Cyber Cyan', hex: '#06b6d4' },
  { name: 'Light Sky Blue', hex: '#38bdf8' },
  { name: 'Sapphire', hex: '#3b82f6' },
  { name: 'Royal Indigo', hex: '#6366f1' },
  { name: 'Lavender Violet', hex: '#a78bfa' },
  { name: 'Shadow Purple', hex: '#a855f7' },
  { name: 'Fuchsia', hex: '#e879f9' },
  { name: 'Orchid Pink', hex: '#ec4899' },
  { name: 'Rose', hex: '#fb7185' },
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Slate Gray', hex: '#64748b' },
  { name: 'Pitch Black', hex: '#090d16' },
  { name: 'Coral', hex: '#ff7f50' },
  { name: 'Bronze', hex: '#cd853f' },
  { name: 'Olive', hex: '#556b2f' },
  { name: 'Silver', hex: '#c0c0c0' },
  { name: 'Deep Magenta', hex: '#ff1493' },
  { name: 'Midnight Blue', hex: '#191970' },
  { name: 'Burgundy', hex: '#800020' },
  { name: 'Sea Green', hex: '#2e8b57' },
  { name: 'Hot Pink', hex: '#ff69b4' },
  { name: 'Copper', hex: '#b87333' },
];

const BODY_STYLE_OPTIONS: Array<{ id: BodyStyle; label: string; desc: string }> = [
  { id: 'smooth', label: 'Smooth Circles', desc: 'Standard sleek nodes' },
  { id: 'dragon', label: 'Dragon Scales', desc: 'Alternating jagged spikes' },
  { id: 'armored', label: 'Armored Plates', desc: 'Futuristic squad blocks' },
  { id: 'crystal', label: 'Crystal Shards', desc: 'Alternating shiny gems' },
  { id: 'obsidian', label: 'Spiky Obsidian', desc: 'Full high-threat spikes' },
  { id: 'basilisk', label: 'Basilisk Diamonds', desc: 'Pointy royal nodes' },
  { id: 'stellar', label: 'Stellar Stars', desc: 'Rotating 5-pointed stars' },
  { id: 'fortress', label: 'Fortress Hex', desc: 'Hexagonal armor plating' },
  { id: 'stingray', label: 'Stingray Blades', desc: 'Forward-pointing triangles' },
  { id: 'phantom', label: 'Phantom Ghost', desc: 'Semi-transparent specters' },
];

const TAPER_OPTIONS: Array<{ id: TaperStyle; label: string }> = [
  { id: 'natural', label: 'Natural Taper' },
  { id: 'uniform', label: 'Uniform Width' },
  { id: 'wave', label: 'Sinuous Wave' },
  { id: 'heavy', label: 'Heavy Head' },
];

/** The 75 arena background themes (2026-12-14 web bg2-* catalog). Derived
 *  from the native catalog so the shop can never drift from the in-game
 *  rendering; old bg-* equipped ids fall back to the first theme in-game. */
const BG_THEMES: BgTheme[] = BACKGROUND_THEMES.map((t) => ({
  id: t.id,
  name: t.name,
  category: t.category ?? 'dark',
  c1: t.base.colors[0],
  ...(t.base.colors.length > 1 ? { c2: t.base.colors[1] } : {}),
  accent: `rgb(${t.accentRgb})`,
}));

const BG_COUNTS: Record<BgFilter, number> = {
  all: BG_THEMES.length,
  light: BG_THEMES.filter((t) => t.category === 'light').length,
  dark: BG_THEMES.filter((t) => t.category === 'dark').length,
  vibrant: BG_THEMES.filter((t) => t.category === 'vibrant').length,
};

// ─── Pass skins → native registry (engine can draw claimed pass cosmetics) ──

/** Determine rarity based on cost (web skin-registry.ts:15-21 — 1:1). */
function rarityFromCost(cost: number): SkinRarity {
  if (cost === 0) return 'common';
  if (cost <= 200) return 'common';
  if (cost <= 500) return 'rare';
  if (cost <= 1000) return 'epic';
  return 'legendary';
}

function passSkinAsset(c: Skin, rarity: SkinRarity): SkinAsset {
  return {
    id: c.id,
    name: c.name,
    rarity,
    bodyColor: c.color,
    headColor: c.secondaryColor ?? c.color,
    accentColor: c.secondaryColor ?? c.color,
    pattern: 'gradient',
    animation: 'none',
  };
}
// PASS-SKIN RARITY (web skin-registry.ts:39 parity): rarity = item.rarity ??
// rarityFromCost(cost). Every pass cosmetic (free AND elite track) is cost 0
// with no explicit rarity → both tracks are 'common' on the web. The native
// panel previously hard-coded 'rare'/'epic' — fixed to the web derivation.
for (const c of PASS_FREE_COSMETICS) registerSkinAsset(passSkinAsset(c, c.rarity ?? rarityFromCost(c.cost)));
for (const c of PASS_ELITE_COSMETICS) registerSkinAsset(passSkinAsset(c, c.rarity ?? rarityFromCost(c.cost)));

const PASS_SKIN_IDS: Set<string> = new Set(
  [...PASS_FREE_COSMETICS, ...PASS_ELITE_COSMETICS].map((c) => c.id),
);

const RARITY_BY_ID = new Map<string, SkinRarity>();
for (const a of [...DEFAULT_SKINS, ...PRESET_SKINS, ...PREMIUM_COSMETIC_SKINS]) {
  RARITY_BY_ID.set(a.id, a.rarity);
}
for (const c of PASS_FREE_COSMETICS) RARITY_BY_ID.set(c.id, c.rarity ?? rarityFromCost(c.cost));
for (const c of PASS_ELITE_COSMETICS) RARITY_BY_ID.set(c.id, c.rarity ?? rarityFromCost(c.cost));

function rarityOf(id: string): SkinRarity {
  return RARITY_BY_ID.get(id) ?? 'common';
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function chunkRows<T>(list: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

const SEG_SHAPES: CustomSkinSegment['shape'][] = ['smooth', 'spike', 'diamond', 'square'];

function normalizeShape(shape: unknown): CustomSkinSegment['shape'] {
  return SEG_SHAPES.includes(shape as CustomSkinSegment['shape'])
    ? (shape as CustomSkinSegment['shape'])
    : 'smooth';
}

/** Segment shapes per body style (native renderer supports 4 shapes). */
function shapesForBodyStyle(style: BodyStyle, count: number): CustomSkinSegment['shape'][] {
  const out: CustomSkinSegment['shape'][] = [];
  for (let i = 0; i < count; i++) {
    switch (style) {
      case 'dragon': out.push(i % 2 === 1 ? 'spike' : 'smooth'); break;
      case 'armored': out.push('square'); break;
      case 'crystal': out.push(i % 2 === 1 ? 'diamond' : 'smooth'); break;
      case 'obsidian': out.push('spike'); break;
      case 'basilisk': out.push('diamond'); break;
      default: out.push('smooth'); break;
    }
  }
  return out;
}

/** Reverse of shapesForBodyStyle — mirrors the web's stored-state loader. */
function deriveBodyStyle(segments: Array<{ shape: string }> | undefined): BodyStyle {
  const shapes = (segments ?? []).map((s) => s.shape);
  if (shapes.length === 0) return 'smooth';
  if (shapes.every((s) => s === 'smooth')) return 'smooth';
  if (shapes.every((s) => s === 'spike')) return 'obsidian';
  if (shapes.every((s) => s === 'diamond')) return 'basilisk';
  if (shapes.some((s) => s === 'spike')) return 'dragon';
  if (shapes.some((s) => s === 'square')) return 'armored';
  if (shapes.some((s) => s === 'diamond')) return 'crystal';
  return 'smooth';
}

/** Lab meta is persisted as extra keys on the local custom-skin state. */
interface StoredLabMeta {
  labBodyStyle?: string;
  labTaperStyle?: string;
}

function isBodyStyle(v: unknown): v is BodyStyle {
  return BODY_STYLE_OPTIONS.some((o) => o.id === v);
}
function isTaperStyle(v: unknown): v is TaperStyle {
  return TAPER_OPTIONS.some((o) => o.id === v);
}

function readStoredSequence(): string[] {
  const s = loadLocalCustomSkinState();
  const colors =
    s?.customSkinSegments?.map((seg) => seg.color).filter((c) => typeof c === 'string' && c.length > 0) ?? [];
  return colors.length > 0 ? colors : [...WEB_DEFAULT_SEQUENCE];
}

function readStoredBodyStyle(): BodyStyle {
  const s = loadLocalCustomSkinState() as (LocalCustomSkinState & StoredLabMeta) | null;
  if (s && isBodyStyle(s.labBodyStyle)) return s.labBodyStyle;
  return deriveBodyStyle(s?.customSkinSegments);
}

function readStoredTaperStyle(): TaperStyle {
  const s = loadLocalCustomSkinState() as (LocalCustomSkinState & StoredLabMeta) | null;
  return s && isTaperStyle(s.labTaperStyle) ? s.labTaperStyle : 'natural';
}

function parseCustomEntry(raw: Record<string, unknown>): CustomSkinEntry | null {
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : typeof raw.skinId === 'string' ? raw.skinId : '';
  const colors = Array.isArray(raw.colors)
    ? (raw.colors as unknown[]).filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];
  if (!id || colors.length === 0) return null;
  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name : 'Custom Skin',
    colors,
    bodyStyle: typeof raw.bodyStyle === 'string' ? raw.bodyStyle : 'smooth',
    taperStyle: typeof raw.taperStyle === 'string' ? raw.taperStyle : 'natural',
    glow: raw.glow === true,
  };
}

function parseCustomEntries(raw: unknown): CustomSkinEntry[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>)
    .map(parseCustomEntry)
    .filter((e): e is CustomSkinEntry => e !== null);
}

function colorsForSkin(item: Skin): string[] {
  const colors = [item.color];
  if (item.secondaryColor) colors.push(item.secondaryColor);
  return colors;
}

function colorsForAsset(a: SkinAsset): string[] {
  return [a.bodyColor, a.accentColor];
}

// ─── Web preview visuals (web getSkinVisuals: pattern props → solid fallback) ─

interface PreviewVisuals {
  colors: string[];
  bodyStyle: string;
  taperStyle: string;
}

function previewPropsFor(skinId: string, fallbackColors: string[]): PreviewVisuals {
  const vis = getPresetVisualProps(skinId) ?? getPatternVisualProps(skinId);
  if (vis) {
    return { colors: vis.colors, bodyStyle: vis.shape, taperStyle: vis.taper };
  }
  return { colors: fallbackColors, bodyStyle: 'smooth', taperStyle: 'natural' };
}

const _webPresetMeta = new Map(WEB_SKIN_PRESETS.map((p) => [p.id, p]));
function webMetaFor(skinId: string): { description?: string; emoji?: string } | null {
  return _webPresetMeta.get(skinId) ?? null;
}

// ─── Live skin preview box (web h-[80px] bg-slate-900/45 rounded-xl border) ──

function LivePreviewBox({
  skinId,
  fallbackColors,
  height = 80,
  visuals,
  segments = 18,
  boxStyle,
  canvasW,
  canvasH,
}: {
  skinId: string;
  fallbackColors: string[];
  height?: number;
  /** Extra style for the bordered preview box (lab preview kills the gallery mb). */
  boxStyle?: import('react-native').ViewStyle;
  /** Explicit visuals (Genetic Lab live state) — overrides skinId lookup. */
  visuals?: PreviewVisuals;
  /** Segment count (web cosmetics-cards:18 gallery / :14 inventory / :16 dialog / :24 lab). */
  segments?: number;
  /** Canvas attribute size (web lab preview 480×100, LIVE-DOM). */
  canvasW?: number;
  canvasH?: number;
}) {
  const styles = useStyles(makeStyles);
  // SHOP-PERF FIX (2026-12-02): web-parity off-screen gate. Every gallery
  // card mounts a live 60fps Skia preview; ~199 of them at once (136 presets
  // + 63 manufactured) starved the JS thread — the "skins/lab previews lag,
  // stuck, slow" field report. The host box view is measured against the
  // window every 300ms (preview-visibility.ts) and each preview loop skips
  // its whole frame while off-screen — exactly what the website's
  // IntersectionObserver does (game-snake-preview.tsx:394).
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const visEntry = useMemo(() => trackPreviewVisibility(hostRef), []);
  useEffect(() => () => visEntry.unregister(), [visEntry]);
  // Website cosmetics-cards.tsx:196-211 — premium/pass/demo skins resolve
  // through the demo registry and render with the FAITHFUL demo renderer
  // (palette LUT + animated pattern + trail); only the free presets fall
  // through to the GameSnakePreview port. The old path rendered EVERY skin
  // with the 2-color ShopSnakePreview — the "premium skins are not like
  // website" report.
  // Web: the preview canvas is h-20/w-full INSIDE the 80px bordered box and
  // crops under the border — the inner absoluteFill wrapper reproduces that
  // (canvas measures the full 336x80, LIVE-DOM parity).
  if (!visuals && getDemoSkin(skinId)) {
    return (
      <View ref={hostRef} style={[styles.previewBox, { height }, boxStyle]}>
        <View style={[styles.previewCanvasWrap, { height }]}>
          <DemoShopPreview skinId={skinId} visEntry={visEntry.handle} />
        </View>
      </View>
    );
  }
  const vis = visuals ?? previewPropsFor(skinId, fallbackColors);
  return (
    <View
      ref={hostRef}
      style={[
        styles.previewBox,
        { height },
        boxStyle,
      ]}
    >
      <View style={[styles.previewCanvasWrap, { height }]}>
        <ShopSnakePreview
          colors={vis.colors}
          bodyStyle={vis.bodyStyle}
          taperStyle={vis.taperStyle}
          segments={segments}
          speed={1.2}
          scale={0.8}
          seed={skinId}
          canvasW={canvasW}
          canvasH={canvasH}
          visEntry={visEntry.handle}
        />
      </View>
    </View>
  );
}

// ─── Catalog card (web PresetCard / SkinCard unified) ────────────────────────

// Badge icons (web cosmetics-cards.tsx: lucide Check / Lock at w-2 h-2 = 8px)
function CheckIcon({ size = 8, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

function LockIcon({ size = 8, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Rect width={18} height={11} x={3} y={11} rx={2} ry={2} />
      <Path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </Svg>
  );
}

// Web lab/gallery icons not in the shared set — inlined lucide paths at the
// web's exact mobile sizes (cosmetics-shop.tsx: Palette/Sliders/Wand2/Save
// w-3.5 sm → 14px mobile; helper Plus/ArrowLeftRight/Trash2 w-3 → 12px).
function PaletteIcon({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={13.5} cy={6.5} r={0.5} fill={color} />
      <Circle cx={17.5} cy={10.5} r={0.5} fill={color} />
      <Circle cx={8.5} cy={7.5} r={0.5} fill={color} />
      <Circle cx={6.5} cy={12.5} r={0.5} fill={color} />
      <Path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </Svg>
  );
}

function SlidersIcon({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Line x1={4} x2={4} y1={21} y2={14} />
      <Line x1={4} x2={4} y1={10} y2={3} />
      <Line x1={12} x2={12} y1={21} y2={12} />
      <Line x1={12} x2={12} y1={8} y2={3} />
      <Line x1={20} x2={20} y1={21} y2={16} />
      <Line x1={20} x2={20} y1={12} y2={3} />
      <Line x1={2} x2={6} y1={14} y2={14} />
      <Line x1={10} x2={14} y1={8} y2={8} />
      <Line x1={18} x2={22} y1={16} y2={16} />
    </Svg>
  );
}

function Wand2Icon({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" />
      <Path d="m14 7 3 3" />
      <Path d="M5 6v4" />
      <Path d="M19 14v4" />
      <Path d="M10 2v2" />
      <Path d="M7 8H3" />
      <Path d="M21 16h-4" />
      <Path d="M11 3H9" />
    </Svg>
  );
}

function SaveIcon({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <Path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" />
      <Path d="M7 3v4a1 1 0 0 0 1 1h7" />
    </Svg>
  );
}

function ArrowLeftRightIcon({ size = 12, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 3 4 7l4 4" />
      <Path d="M4 7h16" />
      <Path d="m16 21 4-4-4-4" />
      <Path d="M20 17H4" />
    </Svg>
  );
}

function SkinCard({
  skinId,
  name,
  colors,
  equipped,
  owned,
  isPassSkin,
  cost,
  canAfford,
  busy,
  free,
  description,
  accent = 'emerald',
  onPress,
}: {
  skinId: string;
  name: string;
  colors: string[];
  equipped: boolean;
  owned: boolean;
  isPassSkin: boolean;
  cost: number;
  canAfford: boolean;
  busy: boolean;
  /** Free gallery items (ready presets) show no ownership badge. */
  free?: boolean;
  description?: string;
  /** Web cosmetics-cards accent: PresetCard=gold (S3: presets keep gold),
   *  SkinCard/inventory=emerald (S3: active badge + border go emerald). */
  accent?: 'gold' | 'emerald';
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  const lockedPass = isPassSkin && !owned;
  // Website cosmetics-cards.tsx:153-165 — demo-registry skins (premium +
  // pass) show a tier badge top-left: Legendary (amber) / Premium (bronze).
  // Tier comes from the VERBATIM web demo registry (pass skins are Legendary
  // there even though their asset rarity is 'common' — web parity).
  const demoMeta = typeof getWebDemoMeta === 'function' ? getWebDemoMeta(skinId) : null;
  const tier = demoMeta?.tier ?? null;
  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        equipped && (accent === 'emerald' ? styles.cardActiveEmerald : styles.cardActive),
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      disabled={busy || equipped || lockedPass}
    >
      {/* Active / Locked badge (top-right) FIRST in DOM order — web
          cosmetics-cards.tsx:187-191 renders {active ? ActiveBadge :
          (!unlocked && LockedBadge)} BEFORE the tier badge, so the word-diff
          order is Locked → tier. Locked shows for ANY unowned card (incl.
          buyable premium, LIVE-DOM: 63 manufactured cards carry it). */}
      {equipped ? (
        <View
          style={[styles.activeBadge, accent === 'emerald' ? styles.activeBadgeEmerald : null]}
          pointerEvents="none"
        >
          <CheckIcon size={8} color={accent === 'emerald' ? theme.emerald400 : theme.goldBright} />
          <Text
            style={accent === 'emerald' ? styles.activeBadgeTextEmerald : styles.activeBadgeText}
          >
            Active
          </Text>
        </View>
      ) : !owned ? (
        <View style={styles.lockedBadge} pointerEvents="none">
          <LockIcon size={8} color="#fbbf24" />
          <Text style={styles.lockedBadgeText}>Locked</Text>
        </View>
      ) : null}
      {/* Tier badge (top-left) — web cosmetics-cards.tsx:155-165. Web renders
          the label under a CSS `uppercase` class → LEGENDARY / PREMIUM. */}
      {tier ? (
        <View
          style={[
            styles.tierBadge,
            tier === 'Legendary' ? styles.tierBadgeLegendary : styles.tierBadgePremium,
          ]}
          pointerEvents="none"
        >
          <Text
            style={
              tier === 'Legendary' ? styles.tierBadgeTextLegendary : styles.tierBadgeTextPremium
            }
          >
            {tier.toUpperCase()}
          </Text>
        </View>
      ) : null}

      {/* Live wiggling snake preview (web GameSnakePreview economy mode) */}
      <LivePreviewBox skinId={skinId} fallbackColors={colors} />

      {/* Name — centered 11px bold white (web h3) */}
      <Text style={styles.cardName} numberOfLines={1}>
        {name}
      </Text>

      {/* Description — centered 11px slate-500 (web p) */}
      {description ? (
        <Text style={styles.cardDesc}>{description}</Text>
      ) : null}

      {/* Button visuals only — the outer card Pressable owns the tap.
          Web button states (cosmetics-cards.tsx:229-266): equipped =
          emerald-950/40 + emerald-400 (emerald accent, S4) or bronze-dark/40 +
          gold-bright (gold accent); unlocked = slate-900 + slate-300; pass =
          bronze/10 + bronze (S12: CrownIcon + "Claim from Pass"); affordable
          price = amber-500/10 + amber-400 (S12: SparklesIcon + "Unlock (N
          Chips)"); too-expensive = slate-900/40 muted. */}
      <View style={styles.cardBtnWrap} pointerEvents="none">
        {equipped ? (
          <View
            style={[
              styles.cardBtnBox,
              accent === 'emerald' ? styles.cardBtnEquippedEmerald : styles.cardBtnEquipped,
            ]}
          >
            <Text
              style={
                accent === 'emerald' ? styles.cardBtnTextEquippedEmerald : styles.cardBtnTextEquipped
              }
            >
              EQUIPPED
            </Text>
          </View>
        ) : lockedPass ? (
          <View style={[styles.cardBtnBox, styles.cardBtnPass]}>
            <CrownIcon size={10} color={theme.bronze} />
            <Text style={styles.cardBtnTextPass}>Claim from Pass</Text>
          </View>
        ) : owned || free ? (
          <View style={[styles.cardBtnBox, styles.cardBtnIdle]}>
            <Text style={styles.cardBtnTextIdle}>{busy ? '…' : 'EQUIP SKIN'}</Text>
          </View>
        ) : (
          <View
            style={[
              styles.cardBtnBox,
              canAfford ? styles.cardBtnPrice : styles.cardBtnIdleMuted,
            ]}
          >
            {/* S12: web :263-264 — lucide Sparkles amber-400 before the label */}
            <SparklesIcon size={10} color={canAfford ? WEB.amber400 : WEB.slate500} />
            <Text
              style={
                canAfford ? styles.cardBtnTextPrice : styles.cardBtnTextIdleMuted
              }
            >
              {busy ? '…' : `Unlock (${cost} Chips)`}
            </Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

// ─── Main component ──────────────────────────────────────────────────────────

export function ShopPanel() {
  const styles = useStyles(makeStyles);
  const { player, refresh, setPlayer } = useAuth();

  // View state (web defaults: shopView='presets', category='all')
  const [shopView, setShopView] = useState<ShopView>('presets');
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [bgFilter, setBgFilter] = useState<BgFilter>('all');

  // NEON CATALOG PAGING (web cosmetics-shop.tsx:99-113): the catalog has 893
  // skins and every card owns a live preview — rendering all of them at once
  // would allocate hundreds of canvases. Filter by the catalog's own
  // categories ('All' + 'Classic' = non-premium + every distinct ns.cat in
  // catalog order) and reveal 48 cards at a time.
  const [neonCat, setNeonCat] = useState<string>('All');
  const [neonShown, setNeonShown] = useState(48);
  const neonCats = useMemo(() => {
    const seen: string[] = ['All', 'Classic'];
    for (const ns of NEON_SKINS) {
      if (ns.cat && !seen.includes(ns.cat)) seen.push(ns.cat);
    }
    return seen;
  }, []);
  const neonFiltered = useMemo(
    () =>
      NEON_SKINS.filter(
        (ns) =>
          neonCat === 'All' ||
          (neonCat === 'Classic' ? !ns.prem : ns.cat === neonCat),
      ),
    [neonCat],
  );

  // ── Premium Shop sub-tabs (web cosmetics-shop.tsx): 🔵 Rare / 🟣 Epic /
  // 🟡 Legendary / 🎁 Buy Pack. Neon skins are grouped by their AUTHORED rarity
  // from NEON_ECONOMY (web :119-127), not a cost heuristic. Buy Pack browses the
  // deterministic packs from skin-packs.ts; its buy buttons are "Coming soon"
  // (checkout is finalised server-side — same as the web).
  const [premiumSub, setPremiumSub] = useState<PremiumSub>('rare');
  const [viewPack, setViewPack] = useState<{ tier: PackTier; index: number } | null>(null);
  const [packShown, setPackShown] = useState(48);
  const neonByRarity = useMemo(() => {
    const g: Record<'rare' | 'epic' | 'legendary', typeof NEON_SKINS> = { rare: [], epic: [], legendary: [] };
    for (const ns of NEON_SKINS) {
      const r = NEON_ECONOMY[ns.id]?.r ?? (ns.prem ? 'epic' : 'rare');
      g[r].push(ns);
    }
    return g;
  }, []);
  // id → display name for the Buy Pack "view skins" list (catalog + manufactured).
  const skinNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const ns of NEON_SKINS) m.set(ns.id, ns.name);
    for (const c of ALL_COSMETICS) if (c.type === 'skin') m.set(c.id, c.name);
    return m;
  }, []);

  // Genetic Lab state (loaded from the stored custom-skin state, like web)
  const [customState, setCustomState] = useState<LocalCustomSkinState | null>(() => loadLocalCustomSkinState());
  const [colorSequence, setColorSequence] = useState<string[]>(readStoredSequence);
  const [bodyStyle, setBodyStyle] = useState<BodyStyle>(readStoredBodyStyle);
  const [taperStyle, setTaperStyle] = useState<TaperStyle>(readStoredTaperStyle);

  // Save-to-inventory dialog
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);

  // Busy / feedback
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyBg, setBusyBg] = useState<string | null>(null);
  const [busyCustom, setBusyCustom] = useState<string | null>(null);
  const [labBusy, setLabBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Re-register a previously deployed lab skin so offline play draws it.
  useEffect(() => {
    const s = loadLocalCustomSkinState();
    if (s?.useCustomSkin && s.customSkinSegments.length > 0) {
      registerCustomSkinData('player', s.currentSkin, {
        colors: s.customSkinSegments.map((seg) => seg.color),
        segments: s.customSkinSegments.map((seg) => ({
          color: seg.color,
          shape: normalizeShape(seg.shape),
          glow: !!seg.glow,
          sizeScale: seg.sizeScale ?? 1,
        })),
        bodyStyle: deriveBodyStyle(s.customSkinSegments),
        taperStyle: readStoredTaperStyle(),
        glow: s.customSkinSegments.some((seg) => seg.glow),
      });
    }
  }, []);

  // ── actions ────────────────────────────────────────────────────────────────

  const clearCustomOverride = () => {
    if (customState?.useCustomSkin) {
      const next: LocalCustomSkinState = { ...customState, useCustomSkin: false };
      saveLocalCustomSkinState(next);
      setCustomState(next);
    }
    removeCustomSkinData('player');
  };

  /**
   * Manufactured skins (premium shop / pass claims) — web postCosmetic parity:
   * ONE POST /api/player/cosmetic with action='buy' (unowned → server deducts
   * chips, unlocks and equips the fresh purchase atomically) or action='equip'
   * (owned → server sets currentSkin). No separate current-skin request.
   */
  const equipManufactured = async (item: Skin) => {
    if (!player || busyId) return;
    const isPassSkin = PASS_SKIN_IDS.has(item.id);
    const unlocked = Array.isArray(player.unlockedSkins) ? player.unlockedSkins : [];
    const owned = unlocked.includes(item.id);
    // Locked pass skins cannot be purchased — only claimed from the pass.
    if (isPassSkin && !owned) return;
    if (!owned && player.bankedChips < item.cost) {
      playSfx('click');
      setError(`You need ${item.cost} chips to unlock ${item.name}! Play matches to earn chips.`);
      return;
    }
    setBusyId(item.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    haptic('tickOn');
    try {
      // POST /api/player/cosmetic { action, skinId } — 'buy' when unowned,
      // 'equip' when owned (the server equips skin-type cosmetics itself).
      await apiJson('/api/player/cosmetic', {
        method: 'POST',
        body: JSON.stringify({ action: owned ? 'equip' : 'buy', skinId: item.id }),
      });
      clearCustomOverride();
      if (!owned) {
        setMsg(`Unlocked & Equipped ${item.name}! -${item.cost} CHIPS`);
        haptic('cash');
        playSfx('cash');
      } else {
        setMsg(`Equipped Body Skin: ${item.name}`);
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message || 'Action failed.');
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  };

  /** Free skins (ready presets + legacy engine defaults) — equip via current-skin. */
  const equipFreeSkin = async (asset: SkinAsset, injected: boolean) => {
    if (!player || busyId) return;
    setBusyId(asset.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    haptic('tickOn');
    try {
      await apiJson('/api/player/current-skin', { method: 'POST', body: JSON.stringify({ skinId: asset.id }) });
      clearCustomOverride();
      setMsg(injected ? `Injected DNA: ${asset.name}! Equipped in Battle Arena.` : `Equipped Body Skin: ${asset.name}`);
      await refresh();
    } catch (e) {
      setError((e as Error).message || 'Action failed.');
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  };

  /**
   * Neon Serpents equip — web handleEquipNeonSkin parity
   * (cosmetics-shop.tsx:252-279): NO chips check (the whole 893-skin catalog
   * is free), the stored custom-skin state keeps its lab segments but the
   * useCustomSkin override clears, the profile updates OPTIMISTICALLY
   * (web optimisticProfile), then POST /api/player/current-skin { skinId }.
   * Server refusal rolls the profile back with an error toast (FIX
   * EQUIP-SYNC P2); a network failure keeps the local choice — the next
   * refresh re-syncs (web :278).
   */
  const equipNeonSkin = async (ns: NeonSkinDef) => {
    if (!player || busyId) return;
    // NEON ECONOMY PARITY (2026-12-19): the website SELLS the 893 neon skins for
    // chips (NEON_ECONOMY) and buys them through the same chip-charging cosmetic
    // route as premium skins; the app previously treated the whole catalog as
    // FREE. Now: free/owned skins equip as before; an unowned PRICED skin must
    // be bought first (chips check → POST cosmetic action:'buy' → server deducts
    // + unlocks + equips atomically), exactly like equipManufactured.
    const unlocked = Array.isArray(player.unlockedSkins) ? player.unlockedSkins : [];
    const cost = NEON_ECONOMY[ns.id]?.c ?? 0;
    const owned = cost === 0 || unlocked.includes(ns.id);
    if (!owned && player.bankedChips < cost) {
      playSfx('click');
      setError(`You need ${cost} chips to unlock ${ns.name}! Play matches to earn chips.`);
      return;
    }
    setBusyId(ns.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    haptic('tickOn');
    const before = player;
    const next: LocalCustomSkinState = {
      ...(customState ?? { useCustomSkin: false, currentSkin: ns.id, customSkinSegments: [] }),
      useCustomSkin: false,
      currentSkin: ns.id,
      customSkinSegments: customState?.customSkinSegments || [],
    };
    saveLocalCustomSkinState(next);
    setCustomState(next);
    // The runtime custom-override cache is no longer authoritative — the
    // engine resolves ns-* / nsx-* ids through the neon registry (S1 port),
    // mirroring the web renderer's customState.useCustomSkin check.
    removeCustomSkinData('player');
    // Optimistic profile (web optimisticProfile:167-171) — update at once;
    // roll back ONLY if the server refuses.
    setPlayer({ ...before, currentSkin: ns.id });
    try {
      if (!owned) {
        // BUY: the server deducts chips, unlocks AND equips atomically.
        await apiJson('/api/player/cosmetic', {
          method: 'POST',
          body: JSON.stringify({ action: 'buy', skinId: ns.id }),
        });
        setMsg(`Unlocked & Equipped ${ns.name}! -${cost} CHIPS`);
        haptic('cash');
        playSfx('cash');
        await refresh(); // pull fresh chips + unlockedSkins
      } else {
        // Owned / free → plain equip.
        await apiJson('/api/player/current-skin', {
          method: 'POST',
          body: JSON.stringify({ skinId: ns.id }),
        });
        setMsg(`Equipped Neon Serpent: ${ns.name}! Ready for Battle Arena.`);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status > 0) {
        // Server rejection (web :274-277) — restore the previous profile.
        setPlayer(before);
        setError((e as Error).message || 'The server rejected the change — your previous skin is still equipped.');
      }
      // Network failure (ApiError status 0): web :278 keeps the local
      // choice; the next refresh re-syncs.
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  };

  /** Saved custom design from the account inventory (web handleEquipInventorySkin). */
  const equipCustomSkin = async (entry: CustomSkinEntry) => {
    if (busyCustom) return;
    setBusyCustom(entry.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    haptic('tickOn');
    const style: BodyStyle = isBodyStyle(entry.bodyStyle) ? entry.bodyStyle : 'smooth';
    const segments = entry.colors.map((color, i) => ({
      color,
      shape: shapesForBodyStyle(style, entry.colors.length)[i],
      glow: entry.glow,
      sizeScale: 1,
    }));
    const state: LocalCustomSkinState = {
      useCustomSkin: true,
      currentSkin: entry.id,
      customSkinSegments: segments,
    };
    saveLocalCustomSkinState({
      ...state,
      labBodyStyle: entry.bodyStyle,
      labTaperStyle: entry.taperStyle,
    } as LocalCustomSkinState);
    setCustomState(state);
    registerCustomSkinData('player', entry.id, {
      colors: entry.colors,
      segments,
      bodyStyle: entry.bodyStyle,
      taperStyle: entry.taperStyle,
      glow: entry.glow,
    });
    try {
      await apiJson('/api/player/current-skin', { method: 'POST', body: JSON.stringify({ skinId: entry.id }) });
      await refresh();
    } catch {
      /* non-critical — the local equip still applies */
    }
    setMsg(`Equipped: ${entry.name}`);
    if (aliveRef.current) setBusyCustom(null);
  };

  const deleteCustomSkin = async (entry: CustomSkinEntry) => {
    if (busyCustom) return;
    setBusyCustom(entry.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    try {
      await apiJson('/api/player/custom-skins', { method: 'DELETE', body: JSON.stringify({ id: entry.id }) });
      if (customState?.useCustomSkin && customState.currentSkin === entry.id) {
        const next: LocalCustomSkinState = { ...customState, useCustomSkin: false };
        saveLocalCustomSkinState(next);
        setCustomState(next);
        removeCustomSkinData('player');
      }
      await refresh();
      haptic('tickOn');
      setMsg(`Deleted "${entry.name}" from inventory.`);
    } catch (e) {
      setError((e as Error).message || 'Failed to delete.');
    } finally {
      if (aliveRef.current) setBusyCustom(null);
    }
  };

  const equipBackground = async (t: BgTheme) => {
    if (!player || busyBg) return;
    setBusyBg(t.id);
    setError(null);
    setMsg(null);
    playSfx('click');
    haptic('tickOn');
    try {
      await apiJson('/api/player/background', { method: 'POST', body: JSON.stringify({ backgroundId: t.id }) });
      setMsg(`${t.name} equipped! Applied in Battle Arena.`);
      await refresh();
    } catch (e) {
      setError((e as Error).message || 'Failed to equip background.');
    } finally {
      if (aliveRef.current) setBusyBg(null);
    }
  };

  // ── genetic lab handlers (web guards + strings) ────────────────────────────

  const handleAppendColor = (hex: string) => {
    if (colorSequence.length >= 24) {
      setError('Maximum 24 segments in stripe pattern!');
      return;
    }
    setError(null);
    haptic('tickOn');
    setColorSequence([...colorSequence, hex]);
  };

  const handleRemoveColorAt = (index: number) => {
    if (colorSequence.length <= 1) {
      setError('Stripe sequence must have at least 1 color node!');
      return;
    }
    setError(null);
    haptic('tickOn');
    setColorSequence(colorSequence.filter((_, idx) => idx !== index));
  };

  const handleClearSequence = () => {
    setColorSequence(['#ffffff']);
    setError(null);
    setMsg('Sequence reset.');
  };

  const handleDoublePattern = () => {
    if (colorSequence.length >= 12) {
      setError('Sequence too long to double!');
      return;
    }
    setError(null);
    haptic('tickOn');
    setColorSequence([...colorSequence, ...colorSequence]);
  };

  const handleMirrorPattern = () => {
    if (colorSequence.length >= 12) {
      setError('Sequence too long to mirror!');
      return;
    }
    setError(null);
    haptic('tickOn');
    setColorSequence([...colorSequence, ...[...colorSequence].reverse()]);
  };

  const handleRandomizePattern = () => {
    const stylePool = BODY_STYLE_OPTIONS.map((o) => o.id);
    const taperPool = TAPER_OPTIONS.map((o) => o.id);
    const count = Math.floor(Math.random() * 3) + 2;
    const sequence: string[] = [];
    for (let i = 0; i < count; i++) {
      sequence.push(PALETTE_COLORS[Math.floor(Math.random() * PALETTE_COLORS.length)]!.hex);
    }
    setColorSequence(sequence);
    setBodyStyle(stylePool[Math.floor(Math.random() * stylePool.length)]!);
    setTaperStyle(taperPool[Math.floor(Math.random() * taperPool.length)]!);
    setError(null);
    setMsg('Mutated new genetic chain!');
    haptic('tickOn');
  };

  /** Deploy: local equip + account sync + current-skin (web handleDeployCustomSkin). */
  const deployLab = async () => {
    if (labBusy) return;
    if (colorSequence.length === 0) {
      setError('Choose at least 1 color node before deploying!');
      return;
    }
    setLabBusy(true);
    setError(null);
    setMsg(null);
    playSfx('click');
    const shapes = shapesForBodyStyle(bodyStyle, colorSequence.length);
    const segments = colorSequence.map((color, i) => ({
      color,
      shape: shapes[i],
      glow: false,
      sizeScale: 1,
    }));
    const state: LocalCustomSkinState = {
      useCustomSkin: true,
      currentSkin: LAB_SKIN_ID,
      customSkinSegments: segments,
    };
    saveLocalCustomSkinState({
      ...state,
      labBodyStyle: bodyStyle,
      labTaperStyle: taperStyle,
    } as LocalCustomSkinState);
    setCustomState(state);
    registerCustomSkinData('player', LAB_SKIN_ID, {
      colors: colorSequence,
      segments,
      bodyStyle,
      taperStyle,
      glow: false,
    });
    try {
      // Web body shape exactly (POST /api/player/custom-skins): the server
      // upserts { name, colors, bodyStyle, taperStyle, glow } under this id.
      // Native-only extras (segments, labBodyStyle/labTaperStyle) stay in the
      // local custom-skin state and are never sent to the API.
      await apiJson('/api/player/custom-skins', {
        method: 'POST',
        body: JSON.stringify({
          id: LAB_SKIN_ID,
          name: 'Lab Design',
          colors: colorSequence,
          bodyStyle,
          taperStyle,
          glow: false,
        }),
      });
      await apiJson('/api/player/current-skin', { method: 'POST', body: JSON.stringify({ skinId: LAB_SKIN_ID }) });
      await refresh();
      haptic('tickOn');
      setMsg('🧪 Genetic Custom Segment deployed! Equipped in Battle Arena.');
    } catch {
      setMsg(
        'Deployed locally, but failed to save to account — other players will see a default skin. Reload and try again.',
      );
    } finally {
      if (aliveRef.current) setLabBusy(false);
    }
  };

  const saveToInventory = async () => {
    if (saving) return;
    const name = saveName.trim();
    if (!name) {
      setError('Please enter a name for your skin.');
      return;
    }
    if (colorSequence.length === 0) {
      setError('Design a skin first before saving!');
      return;
    }
    setSaving(true);
    setError(null);
    setMsg(null);
    playSfx('click');
    try {
      // Web body shape (no id → server generates one; glow=false like the web).
      await apiJson('/api/player/custom-skins', {
        method: 'POST',
        body: JSON.stringify({ name, colors: colorSequence, bodyStyle, taperStyle, glow: false }),
      });
      await refresh();
      setSaveDialogOpen(false);
      setSaveName('');
      haptic('tickOn');
      setMsg(`Saved "${name}" to your inventory!`);
    } catch (e) {
      setError((e as Error).message || 'Failed to save skin.');
    } finally {
      if (aliveRef.current) setSaving(false);
    }
  };

  if (!player) return <Loading label="Loading shop" />;

  // ── derived lists (web parity) ─────────────────────────────────────────────
  const p = player;
  const unlocked = Array.isArray(p.unlockedSkins) ? p.unlockedSkins : [];
  const ownedIds = new Set(unlocked);
  const allPassCosmetics = [...PASS_FREE_COSMETICS, ...PASS_ELITE_COSMETICS];
  const ownedLegacyCosmetics = LEGACY_PREMIUM_COSMETICS.filter((c) => ownedIds.has(c.id));
  const manufacturedSkins = [...ALL_COSMETICS, ...allPassCosmetics, ...ownedLegacyCosmetics].filter(
    (c) => c.type === 'skin',
  );
  const inventoryPassSkins = allPassCosmetics.filter((c) => c.type === 'skin' && ownedIds.has(c.id));
  const customSkins = parseCustomEntries(p.customSkins);
  const customSkinSlotsUsed = customSkins.length;
  // Web gallery composition (cosmetics-shop.tsx): SKIN_PRESETS only — the 10
  // engine atlas DEFAULT_SKINS are never offered in the gallery.
  const freeCatalog: SkinAsset[] = [...PRESET_SKINS];

  const isSkinActive = (id: string) => customState?.useCustomSkin !== true && p.currentSkin === id;
  const isCustomSkinActive = (id: string) =>
    customState?.useCustomSkin === true && customState.currentSkin === id;
  // Web isNeonActive (cosmetics-shop.tsx:128-129) — the equipped neon id wins
  // unless a custom lab skin override is active.
  const isNeonActive = (ns: NeonSkinDef) =>
    customState?.useCustomSkin !== true && p.currentSkin === ns.id;

  const deployedUniqueColors = [
    ...new Set(customState?.customSkinSegments?.map((seg) => seg.color) ?? []),
  ].join(',');
  const isCustomLabDeployed =
    customState?.useCustomSkin === true &&
    customState.currentSkin === LAB_SKIN_ID &&
    deployedUniqueColors === colorSequence.join(',') &&
    (customState?.customSkinSegments?.length ?? 0) > 0;

  const showPresetsTab = activeCategory === 'all' || activeCategory === 'presets';
  const showNeonTab = activeCategory === 'all' || activeCategory === 'neon';
  // The flat manufactured grid shows only under "All". The Premium category now
  // uses the website's rarity sub-tabs (Rare/Epic/Legendary) + Buy Pack.
  const showPremiumTab = activeCategory === 'all';
  const premiumActive = activeCategory === 'premium';
  const showPacks = premiumActive && premiumSub === 'packs';
  const showPremiumRarity = premiumActive && premiumSub !== 'packs';
  const premiumRarityNeon = showPremiumRarity ? neonByRarity[premiumSub as 'rare' | 'epic' | 'legendary'] : [];
  const premiumRarityManufactured = showPremiumRarity
    ? manufacturedSkins.filter((c) => (c.rarity ?? 'legendary') === premiumSub)
    : [];
  const bgThemes =
    bgFilter === 'all' ? BG_THEMES : BG_THEMES.filter((t) => t.category === bgFilter);

  // ── render ─────────────────────────────────────────────────────────────────
  return (
    /* Panel root (web cosmetics-shop.tsx:506): bg-slate-900 border border-slate-800
       rounded-2xl p-3 shadow-2xl overflow-hidden — LIVE-DOM: w390 pad12 radius16,
       dark bg rgb(15,23,43) border rgb(29,41,61); light #FFFFFF border #FDE68A. */
    <View style={styles.panelRoot}>
      {/* Decor (web :509-510): gold/5 blur-3xl circle 320px top-right +
          bronze/5 240px bottom-left (-bottom-10 -left-10) */}
      <GlowBlob color="rgba(165,129,0,0.05)" size={320} style={{ top: 0, right: 0 }} />
      <GlowBlob color="rgba(94,68,32,0.05)" size={240} style={{ bottom: -40, left: -40 }} />

      {/* Panel header (web :513-529): flex-col gap-2 mb-2 pb-2 border-b — the
          h2 block + tabs BOTH live inside the bordered header (gap-2 = 8px).
          LIVE-DOM: h2 13→37, subtitle mt4 → 41, tab strip y87. */}
      <View style={styles.headerBlock}>
        <View>
          <View style={styles.headerRow}>
            <ShoppingBagIcon size={16} color={getThemeMode() === 'light' ? WEB.lPrimary : WEB.gold} />
            <Text style={styles.headerTitle}>Identity Workshop & Shop</Text>
          </View>
          <Text style={styles.headerSub}>
            Browse and equip real-time wiggling skins or customize your own custom repeating venom snake DNA blueprint!
          </Text>
        </View>

        {/* View-mode tabs */}
        <View style={styles.tabWrap}>
        {VIEW_TABS.map((tab) => {
          const active = shopView === tab.id;
          return (
            <Pressable
              key={tab.id}
              style={[
                styles.tab,
                active && {
                  backgroundColor: viewTabActive()[tab.id].backgroundColor,
                },
                active && getThemeMode() === 'light' ? styles.tabActiveBorder : null,
              ]}
              onPress={() => {
                if (shopView !== tab.id) {
                  playSfx('click');
                  haptic('tickOn');
                  setShopView(tab.id);
                }
              }}
            >
              <View style={[styles.tabInner, tab.Icon ? styles.tabInnerIcon : null]}>
                {tab.Icon ? (
                  <tab.Icon
                    size={16}
                    color={active ? viewTabActive()[tab.id].textColor : WEB.slate400}
                  />
                ) : null}
                <Text style={[styles.tabText, active && { color: viewTabActive()[tab.id].textColor }, active ? styles.tabTextActive : null]}>
                  {tab.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {msg ? <Text style={styles.success}>{msg}</Text> : null}

      {/* ────────────── MY INVENTORY ────────────── */}
      {shopView === 'inventory' ? (
        <View style={{ gap: 12 }}>
          <View style={styles.slotRow}>
            {/* S9 (web :583-585): emerald font-black on the NUMBER only; the
                "/5" tail keeps the outer slate-400 mono-bold slotText style. */}
            <Text style={styles.slotText}>
              CUSTOM SLOTS:{' '}
              <Text style={styles.slotCount}>{customSkinSlotsUsed}</Text>/{MAX_CUSTOM}
            </Text>
            {/* Web: Plus w-3.5 + "Save Current Lab Design" — px-3 py-1.5 bg-bronze
                text-white font-bold text-[11px] rounded-lg disabled:bg-slate-800 */}
            <Pressable
              style={({ pressed }) => [
                styles.saveLabBtn,
                customSkinSlotsUsed >= MAX_CUSTOM && styles.saveLabBtnDisabled,
                pressed && styles.pressed,
              ]}
              onPress={() => {
                setSaveName('');
                setSaveDialogOpen(true);
              }}
              disabled={customSkinSlotsUsed >= MAX_CUSTOM}
            >
              <PlusIcon size={14} color="#FFFFFF" />
              <Text style={styles.saveLabBtnText}>Save Current Lab Design</Text>
            </Pressable>
          </View>

          {inventoryPassSkins.length > 0 ? (
            <View style={{ gap: 16 }}>
              <Text style={styles.groupHeading}>
                🏆 Pass & Premium Skins{' '}
                <Text style={styles.sectionCount}>({inventoryPassSkins.length})</Text>
              </Text>
              {inventoryPassSkins.map((item) => (
                <SkinCard
                  key={item.id}
                  skinId={item.id}
                  name={item.name}
                  colors={colorsForSkin(item)}
                  equipped={isSkinActive(item.id)}
                  owned={true}
                  isPassSkin={PASS_SKIN_IDS.has(item.id)}
                  cost={item.cost}
                  canAfford={true}
                  busy={busyId === item.id}
                  description={item.description ?? webMetaFor(item.id)?.description}
                  accent="emerald"
                  onPress={() => void equipManufactured(item)}
                />
              ))}
            </View>
          ) : null}

          {customSkins.length > 0 ? (
            <View style={{ gap: 16 }}>
              <Text style={styles.groupHeading}>
                🧬 My Custom Designs <Text style={styles.sectionCount}>({customSkins.length})</Text>
              </Text>
              {customSkins.map((entry) => {
                const isActive = isCustomSkinActive(entry.id);
                return (
                  <View key={entry.id} style={[styles.customCard, isActive && styles.customCardActive]}>
                    {/* Live preview of the saved custom design (web inventory
                        renders custom skins with GameSnakePreview segments=14) */}
                    <LivePreviewBox skinId={entry.id} fallbackColors={entry.colors} height={60} segments={14} />
                    <View style={styles.rowBetween}>
                      <View style={{ flexShrink: 1 }}>
                        <Text style={styles.cardName} numberOfLines={1}>
                          {entry.name}
                        </Text>
                        <Text style={styles.cardSub}>Custom Design</Text>
                      </View>
                      <View style={styles.rowGap}>
                        {/* Web: trash-icon button (p-1.5 rounded-lg text-slate-500 hover:text-red-400) */}
                        <Pressable
                          style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                          onPress={() => void deleteCustomSkin(entry)}
                          disabled={busyCustom !== null}
                        >
                          {({ pressed }) => (
                            <Trash2Icon
                              size={14}
                              color={pressed || busyCustom === entry.id ? WEB.rose400 : WEB.slate500}
                            />
                          )}
                        </Pressable>
                        {/* S5 (web :675-685): Equip chip = bg-slate-800 text-slate-300;
                            Equipped = bg-emerald-600 text-white. */}
                        <Pressable
                          onPress={() => void equipCustomSkin(entry)}
                          disabled={busyCustom !== null || isActive}
                          style={({ pressed }) => [
                            styles.customEquipChip,
                            isActive ? styles.customEquipChipActive : null,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={
                              isActive ? styles.customEquipChipTextActive : styles.customEquipChipText
                            }
                          >
                            {busyCustom === entry.id ? '…' : isActive ? 'Equipped' : 'Equip'}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {inventoryPassSkins.length === 0 && customSkins.length === 0 ? (
            /* Web :696-704 — text-center py-12: Backpack w-12 (48) slate-700 mb-3,
               "Your inventory is empty." text-sm text-slate-400 (REGULAR weight),
               hint text-xs text-slate-500 mt-1. Shared EmptyState is fw700 fg —
               web inventory empty state differs, so it is rendered locally. */
            <View style={styles.invEmpty}>
              <BackpackIcon size={48} color='#334155' />
              <Text style={styles.invEmptyTitle}>Your inventory is empty.</Text>
              <Text style={styles.invEmptyHint}>
                Claim skins from the Season Pass or save designs from the Genetic Lab.
              </Text>
            </View>
          ) : null}
        </View>
      ) : shopView === 'presets' ? (
        /* ────────────── SKIN & EFFECT GALLERY ────────────── */
        <View style={{ gap: 12 }}>
          <View style={styles.filterWrap}>
            {CATEGORY_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => {
                    playSfx('click');
                    setActiveCategory(tab.id);
                  }}
                >
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>{tab.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Premium Shop sub-tabs (web cosmetics-shop.tsx:950) — only while the
              Premium Shop category is selected: 🔵 Rare / 🟣 Epic / 🟡 Legendary
              / 🎁 Buy Pack. */}
          {premiumActive ? (
            <View style={styles.filterWrap}>
              {PREMIUM_SUB_TABS.map((t) => {
                const active = premiumSub === t.id;
                return (
                  <Pressable
                    key={t.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => {
                      playSfx('click');
                      setPremiumSub(t.id);
                      setViewPack(null);
                      setNeonShown(48);
                    }}
                  >
                    <Text style={[styles.filterText, active && styles.filterTextActive]}>{t.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {showPresetsTab
            ? freeCatalog.map((asset) => {
                const meta = webMetaFor(asset.id);
                return (
                  <SkinCard
                    key={asset.id}
                    skinId={asset.id}
                    name={asset.name}
                    colors={colorsForAsset(asset)}
                    equipped={isSkinActive(asset.id)}
                    owned={true}
                    isPassSkin={false}
                    cost={0}
                    canAfford={true}
                    busy={busyId === asset.id}
                    free={true}
                    description={meta?.description}
                    accent="gold"
                    onPress={() => void equipFreeSkin(asset, asset.id.startsWith('preset-'))}
                  />
                );
              })
            : null}

          {showPremiumTab
            ? manufacturedSkins.map((item) => {
                const isOwned = ownedIds.has(item.id);
                const isPassSkin = PASS_SKIN_IDS.has(item.id);
                const meta = webMetaFor(item.id);
                return (
                  <SkinCard
                    key={item.id}
                    skinId={item.id}
                    name={item.name}
                    colors={colorsForSkin(item)}
                    equipped={isSkinActive(item.id)}
                    owned={isOwned}
                    isPassSkin={isPassSkin}
                    cost={item.cost}
                    canAfford={!isPassSkin && p.bankedChips >= item.cost}
                    busy={busyId === item.id}
                    description={item.description ?? meta?.description}
                    accent="emerald"
                    onPress={() => void equipManufactured(item)}
                  />
                );
              })
            : null}

          {/* PREMIUM SHOP — Rare / Epic / Legendary sub-tab: neon skins grouped
              by their authored NEON_ECONOMY rarity + manufactured skins of that
              tier (web cosmetics-shop.tsx:119-134, 1101). */}
          {showPremiumRarity ? (
            <>
              {premiumRarityManufactured.map((item) => {
                const isOwned = ownedIds.has(item.id);
                const isPassSkin = PASS_SKIN_IDS.has(item.id);
                const meta = webMetaFor(item.id);
                return (
                  <SkinCard
                    key={item.id}
                    skinId={item.id}
                    name={item.name}
                    colors={colorsForSkin(item)}
                    equipped={isSkinActive(item.id)}
                    owned={isOwned}
                    isPassSkin={isPassSkin}
                    cost={item.cost}
                    canAfford={!isPassSkin && p.bankedChips >= item.cost}
                    busy={busyId === item.id}
                    description={item.description ?? meta?.description}
                    accent="emerald"
                    onPress={() => void equipManufactured(item)}
                  />
                );
              })}
              {premiumRarityNeon.slice(0, neonShown).map((ns) => (
                <NeonSkinCard
                  key={ns.id}
                  skin={ns}
                  active={isNeonActive(ns)}
                  busy={busyId === ns.id}
                  cost={NEON_ECONOMY[ns.id]?.c ?? 0}
                  owned={
                    (NEON_ECONOMY[ns.id]?.c ?? 0) === 0 ||
                    (Array.isArray(player?.unlockedSkins) ? player.unlockedSkins : []).includes(ns.id)
                  }
                  onPress={() => void equipNeonSkin(ns)}
                />
              ))}
              {neonShown < premiumRarityNeon.length ? (
                <Pressable
                  style={({ pressed }) => [styles.neonLoadMore, pressed && styles.pressed]}
                  onPress={() => {
                    playSfx('click');
                    setNeonShown((n) => n + 48);
                  }}
                >
                  <Text style={styles.neonLoadMoreText}>
                    Load more ({premiumRarityNeon.length - neonShown} left)
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : null}

          {/* BUY PACK sub-tab (web cosmetics-shop.tsx:969-1075). Packs bundle many
              skins; buy buttons are "Coming soon" (checkout finalised server-side,
              same as web). */}
          {showPacks ? (
            viewPack ? (
              (() => {
                const ids = packSkinIds(viewPack.tier, viewPack.index);
                const sm = packSummary(viewPack.tier, viewPack.index);
                const title =
                  viewPack.tier === 'founders'
                    ? "Founder's Pack"
                    : `${viewPack.tier === 'starter' ? 'Starter' : 'Legendary'} Pack ${viewPack.index + 1}`;
                return (
                  <View style={{ gap: 8 }}>
                    <View style={styles.packDetailHeader}>
                      <Pressable
                        style={styles.packBackBtn}
                        onPress={() => {
                          playSfx('click');
                          setViewPack(null);
                          setPackShown(48);
                        }}
                      >
                        <Text style={styles.packBackText}>← Back to packs</Text>
                      </Pressable>
                      <Text style={styles.packDetailTitle}>{title}</Text>
                      <Text style={styles.packDetailMeta}>
                        {sm.total} skins · {sm.rare}R / {sm.epic}E / {sm.legendary}L
                      </Text>
                    </View>
                    <View style={styles.packGrid}>
                      {ids.slice(0, packShown).map((id) => {
                        const r = NEON_ECONOMY[id]?.r ?? 'legendary';
                        return (
                          <View key={id} style={styles.packSkinRow}>
                            <Text style={styles.packSkinName} numberOfLines={1}>
                              {skinNameById.get(id) ?? id}
                            </Text>
                            <Text
                              style={[
                                styles.packRarityChip,
                                r === 'legendary'
                                  ? styles.packRarityLegendary
                                  : r === 'epic'
                                    ? styles.packRarityEpic
                                    : styles.packRarityRare,
                              ]}
                            >
                              {r[0].toUpperCase()}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    {packShown < ids.length ? (
                      <Pressable
                        style={({ pressed }) => [styles.neonLoadMore, pressed && styles.pressed]}
                        onPress={() => {
                          playSfx('click');
                          setPackShown((n) => n + 48);
                        }}
                      >
                        <Text style={styles.neonLoadMoreText}>Load more ({ids.length - packShown} left)</Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })()
            ) : (
              <View style={{ gap: 12 }}>
                <Text style={styles.packIntro}>
                  Packs unlock many skins at once. Each tier splits the whole collection into
                  non-overlapping packs — pick any pack and see exactly what&apos;s inside. Checkout
                  is being finalised; the buy buttons go live once payment is connected.
                </Text>
                {(
                  [
                    { tier: 'starter' as PackTier, name: 'Starter Pack', price: '$4.99', count: STARTER_PACK_COUNT },
                    { tier: 'legendary' as PackTier, name: 'Legendary Pack', price: '$9.99', count: LEGENDARY_PACK_COUNT },
                    { tier: 'founders' as PackTier, name: "Founder's Pack", price: '$19.99', count: 1 },
                  ]
                ).map((grp) => (
                  <View key={grp.tier} style={{ gap: 6 }}>
                    <Text style={styles.packTierHeading}>
                      <Text style={styles.packTierPrice}>{grp.price}</Text> {grp.name}{' '}
                      {grp.count === 1 ? '(everything)' : `(${grp.count} packs)`}
                    </Text>
                    {Array.from({ length: grp.count }).map((_, i) => {
                      const sm = packSummary(grp.tier, i);
                      const label = grp.tier === 'founders' ? grp.name : `${grp.name} ${i + 1}`;
                      return (
                        <View key={i} style={styles.packCard}>
                          <View style={styles.packCardTop}>
                            <Text style={styles.packCardName}>{label}</Text>
                            <Text style={styles.packCardPrice}>{grp.price}</Text>
                          </View>
                          <Text style={styles.packCardMeta}>
                            {sm.total} skins · {sm.rare}R / {sm.epic}E / {sm.legendary}L
                          </Text>
                          <View style={styles.packCardBtns}>
                            <Pressable
                              style={styles.packViewBtn}
                              onPress={() => {
                                playSfx('click');
                                setViewPack({ tier: grp.tier, index: i });
                                setPackShown(48);
                              }}
                            >
                              <Text style={styles.packViewText}>View skins</Text>
                            </Pressable>
                            <View style={styles.packBuyBtn}>
                              <Text style={styles.packBuyText}>Coming soon</Text>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )
          ) : null}

          {/* C. NEON SERPENTS COLLECTION — the owner's catalog (893 skins).
              Web cosmetics-shop.tsx:897-913: cyan uppercase label + category
              select + "<n> skins" count. The web uses a <select> dropdown —
              native reuses the app's horizontal chip row (same control the
              gallery filters / Backgrounds filters use). Selecting a category
              resets the paging window to 48 (web :903). */}
          {showNeonTab ? (
            <>
              <View style={styles.neonHeaderRow}>
                {/* Web text-cyan-300 `uppercase` class → NEON SERPENTS */}
                <Text style={styles.neonLabel}>NEON SERPENTS</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.neonCatScroll}
                  contentContainerStyle={styles.neonCatScrollContent}
                >
                  {neonCats.map((c) => (
                    <Pressable
                      key={c}
                      style={[styles.filterChip, neonCat === c && styles.filterChipActive]}
                      onPress={() => {
                        playSfx('click');
                        setNeonCat(c);
                        setNeonShown(48);
                      }}
                    >
                      <Text style={[styles.filterText, neonCat === c && styles.filterTextActive]}>
                        {c}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {/* Web :911 — "<n> skins" count */}
                <Text style={styles.neonCount}>{neonFiltered.length} skins</Text>
              </View>

              {/* Paged cards — first 48, Load more appends 48 (web :914-922).
                  NeonSkinCard lazily mounts its live preview and skips ALL
                  draw work while off-screen (trackPreviewVisibility). */}
              {neonFiltered.slice(0, neonShown).map((ns) => (
                <NeonSkinCard
                  key={ns.id}
                  skin={ns}
                  active={isNeonActive(ns)}
                  busy={busyId === ns.id}
                  cost={NEON_ECONOMY[ns.id]?.c ?? 0}
                  owned={(NEON_ECONOMY[ns.id]?.c ?? 0) === 0 || (Array.isArray(player?.unlockedSkins) ? player.unlockedSkins : []).includes(ns.id)}
                  onPress={() => void equipNeonSkin(ns)}
                />
              ))}

              {/* Load more (web :923-930) — appends 48, label "(n left)" */}
              {neonShown < neonFiltered.length ? (
                <Pressable
                  style={({ pressed }) => [styles.neonLoadMore, pressed && styles.pressed]}
                  onPress={() => {
                    playSfx('click');
                    setNeonShown((n) => n + 48);
                  }}
                >
                  <Text style={styles.neonLoadMoreText}>
                    Load more ({neonFiltered.length - neonShown} left)
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>
      ) : shopView === 'backgrounds' ? (
        /* ────────────── ARENA BACKGROUNDS ────────────── */
        <View style={{ gap: 12 }}>
          <View style={{ gap: 2 }}>
            <View style={styles.rowGap}>
              {/* Web :70 — text-sm (14px) font-bold + FREE badge rounded(4) px-1.5
                  py-0.5 text-[10px] teal — local badge, ChipBadge is 8px-radius. */}
              <Text style={styles.bgHeading}>Arena Backgrounds</Text>
              <View style={styles.bgFreeBadge}>
                <Text style={styles.bgFreeBadgeText}>FREE · {BG_THEMES.length}</Text>
              </View>
            </View>
            <Text style={styles.bgSub}>
              Fully static themes — zero performance cost. Tint the arena floor, boundary ring and minimap accent.
            </Text>
          </View>

          {/* Web: flex gap-1.5 overflow-x-auto — horizontal scroll pill row */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.bgFilterScroll}
          >
            {(['all', 'light', 'dark', 'vibrant'] as BgFilter[]).map((tab) => {
              const active = bgFilter === tab;
              return (
                <Pressable
                  key={tab}
                  style={[styles.bgChip, active && styles.bgChipActive]}
                  onPress={() => {
                    playSfx('click');
                    setBgFilter(tab);
                  }}
                >
                  {/* Web :89 — `capitalize` class renders All / Light / Dark / Vibrant */}
                  <Text style={[styles.bgChipText, active && styles.bgChipTextActive]}>
                    {tab.charAt(0).toUpperCase() + tab.slice(1)} ({BG_COUNTS[tab]})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Web :101 — grid max-h-[60vh] overflow-y-auto pr-1 (4px) */}
          <ScrollView
            style={styles.bgGridScroll}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
          {chunkRows(bgThemes, 2).map((row, ri) => (
            <View key={`bg-${ri}`} style={styles.bgGridRow}>
              {row.map((t) => {
                const active = t.id === p.currentBackground;
                const isBusy = busyBg === t.id;
                return (
                  <Pressable
                    key={t.id}
                    style={({ pressed }) => [
                      styles.bgCard,
                      active && styles.bgCardActive,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => void equipBackground(t)}
                    disabled={busyBg !== null}
                  >
                    {/* Web :115-117 — BackgroundSwatch canvas w-full h-20: the SAME
                        drawBackgroundSample painter as gameplay (WYSIWYG). */}
                    {(() => {
                      const spec = getWebBgSpec(t.id);
                      if (!spec) {
                        return (
                          <View style={[styles.bgSwatchFallback, { backgroundColor: t.c1 }, isBusy && { opacity: 0.5 }]}>
                            {t.c2 ? <View style={[styles.bgSwatch2, { backgroundColor: t.c2 }]} /> : null}
                          </View>
                        );
                      }
                      return (
                        <View style={[styles.bgSwatch, isBusy && { opacity: 0.5 }]} pointerEvents="none">
                          <BackgroundSwatchPreview theme={spec} width={154} height={80} />
                        </View>
                      );
                    })()}
                    {/* Web :118-125 — name row mt-2 px-0.5 + CheckCircle w-4 (16px) */}
                    <View style={styles.bgNameRow}>
                      <Text style={styles.bgName} numberOfLines={1}>
                        {t.name}
                      </Text>
                      {active ? <CheckCircle2Icon size={16} color={WEB.teal400} /> : null}
                    </View>
                    {/* Web :127-131 — accent chip absolute top-3 right-3 (12/12) w-3.5 */}
                    <View style={[styles.bgAccent, { backgroundColor: t.accent }]} />
                  </Pressable>
                );
              })}
            </View>
          ))}
          </ScrollView>
        </View>
      ) : (
        /* ────────────── GENETIC PATTERN LAB ──────────────
           Web :780 — grid gap-3 (12px) between left/right columns at mobile.
           LEFT column (web :782): flex-col gap-2 (8px): [stats (order-1),
           preview (order-2)]. RIGHT column (web :873): flex-col gap-3 (12px):
           [STEP 1, STEP 2, STEP 3]. */
        <View style={{ gap: 12 }}>
          <View style={styles.labLeftCol}>
          {/* Stats card (web :803): bg-slate-950 p-2 rounded-2xl — children use
              explicit margins (label mb-1, blocks mt-2), NOT a flex gap. */}
          <Panel style={styles.labStatsCard}>
            {/* Web label (:804): text-[11px] text-gold font-mono tracking-widest
                font-extrabold mb-1 — LIVE-DOM ls 1.1px mb4. */}
            <Text style={styles.labStatsLabel}>GENETIC PROFILE STATS</Text>
            <View style={styles.stepHeadingRow}>
              <PaletteIcon size={14} color={WEB.gold} />
              <Text style={styles.h3}>Pattern DNA Engine</Text>
            </View>
            <Text style={styles.subEngine}>
              Your stripe nodes loop continuously as your snake grows in the arena. You can tweak color
              order, skin geometries, and tapering physics before deploying!
            </Text>
            <View style={styles.nodesBox}>
              <Text style={styles.nodesText}>
                NODES: <Text style={styles.nodesCount}>{colorSequence.length} nodes</Text>
              </Text>
            </View>
            {/* Web deploy CTA (:827-843) — S1: GoldButton/gold (bg-primary +
                border-gold-dark) while NOT deployed; emerald→teal GradientCTA
                + CheckCircle2 ONLY once deployed & equipped. */}
            {isCustomLabDeployed ? (
              <GradientCTA
                label="DNA DEPLOYED & EQUIPPED (ACTIVE)"
                onPress={() => void deployLab()}
                busy={labBusy}
                colors={[WEB.emerald600, WEB.teal600]}
                textColor="#FFFFFF"
                radius={14}
                fontSize={11}
                fontWeight="700"
                icon={<CheckCircle2Icon size={12} color={WEB.emerald100} />}
                style={styles.deployBtn}
              />
            ) : (
              /* LIVE-DOM (web :827-843): py6 radius14 fs11 fw700 h30.5 — exact
                 gold Pressable instead of the 48px-tall GoldButton primitive. */
              <Pressable
                onPress={() => void deployLab()}
                disabled={labBusy}
                style={({ pressed }) => [
                  styles.deployBtn,
                  styles.deployGoldBtn,
                  labBusy && styles.goldBtnDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Wand2Icon size={12} color="#050506" />
                <Text style={styles.deployBtnText}>
                  {labBusy ? 'DEPLOYING…' : 'DEPLOY TO BATTLE-ARENA'}
                </Text>
              </Pressable>
            )}
            {/* S2 (web :847-853): deploy-vs-save explainer — body slate-500
                10px, "Deploy" lead slate-400 semibold, "Save to Inventory"
                span emerald-400 semibold. */}
            <Text style={styles.deployExplainer}>
              <Text style={styles.deployExplainerLead}>Deploy</Text> equips it instantly (design stays on
              this device). <Text style={styles.deployExplainerSave}>Save to Inventory</Text> keeps it on
              your account — usable on any device and shown to other players in online arenas.
            </Text>
            <View pointerEvents={customSkinSlotsUsed >= MAX_CUSTOM ? 'none' : 'auto'}>
              {/* S7 (web :856-864): bg-slate-900 + border-emerald-800/40 +
                  text-emerald-400 — replaces the old emerald-tinted bg. */}
              <Pressable
                style={({ pressed }) => [
                  styles.labSaveBtn,
                  customSkinSlotsUsed >= MAX_CUSTOM ? styles.labSaveBtnFull : null,
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  setSaveName('');
                  setSaveDialogOpen(true);
                }}
              >
                {/* Web :866 — Save lucide icon w-3.5 (14px) before the label */}
                <SaveIcon
                  size={14}
                  color={customSkinSlotsUsed >= MAX_CUSTOM ? '#475569' : WEB.emerald400}
                />
                <Text
                  style={
                    customSkinSlotsUsed >= MAX_CUSTOM ? styles.labSaveBtnTextFull : styles.labSaveBtnText
                  }
                >
                  SAVE TO INVENTORY ({customSkinSlotsUsed}/{MAX_CUSTOM})
                </Text>
              </Pressable>
            </View>
          </Panel>

          {/* Preview card (web :787): bg-slate-900/60 border-slate-800/80
              rounded-2xl p-3 — translucent slate-900, p-3 = 12px. */}
          <Panel style={styles.labPreviewCard}>
            <LivePreviewBox
              skinId={LAB_SKIN_ID}
              fallbackColors={colorSequence}
              height={70.4}
              segments={24}
              // Web lab canvas sits DIRECTLY in the card (no border/bg box):
              // css 337.9x70.4 = full content width (LIVE-DOM).
              boxStyle={{ marginBottom: 0, borderWidth: 0, backgroundColor: 'transparent' }}
              canvasW={480}
              canvasH={100}
              visuals={{
                colors: colorSequence.length > 0 ? colorSequence : ['#22c55e'],
                bodyStyle,
                taperStyle,
              }}
            />
          </Panel>
          </View>

          <View style={styles.labRightCol}>
          <Panel style={styles.labCard}>
            {/* Web :876-891 — the STEP label + h3 + desc live in ONE inner div
                (no flex gap): label→h3 = 0, h3→desc = mt-1 (4px). LIVE-DOM. */}
            <View>
            {/* Web :877 — STEP labels are text-[11px] font-mono tracking-wider
                (LIVE-DOM fs11 ls0.55 fw700), NOT the shared 10px MicroLabel. */}
            <Text style={styles.stepLabel}>STEP 1</Text>
            <View style={styles.stepHeadingRow}>
              <PaletteIcon size={14} color={WEB.gold} />
              <Text style={styles.h3}>Construct Stripe Sequence</Text>
            </View>
            {/* S10 (web :884-890): web wording verbatim — "Click any palette
                color…" + gold-semibold erase hint. */}
            <Text style={styles.sub}>
              Click any palette color below to append it to the tail sequence.{' '}
              <Text style={styles.subGold}>
                Click any crown node inside the wiggling strip to erase it.
              </Text>
            </Text>
            </View>
            {/* Palette (web :894): MOBILE grid-cols-10 gap-0.5 — 10 swatches per row,
                aspect-square cells (LIVE-DOM: 32.8px circles, 2px gap, hover Plus icon). */}
            <View style={styles.paletteGrid}>
            {chunkRows(PALETTE_COLORS, 10).map((row, ri) => (
              <View key={`pal-${ri}`} style={styles.paletteRow}>
                {row.map((col) => (
                  <Pressable
                    key={col.hex}
                    style={({ pressed }) => [
                      styles.paletteDot,
                      { backgroundColor: col.hex },
                      pressed && styles.pressed,
                    ]}
                    onPress={() => handleAppendColor(col.hex)}
                    accessibilityLabel={`Add ${col.name}`}
                  />
                ))}
              </View>
            ))}
            </View>
            <View style={styles.seqStrip}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 2, alignItems: 'center' }}>
                {colorSequence.map((col, idx) => (
                  <Pressable
                    key={`${idx}-${col}`}
                    style={({ pressed }) => [
                      styles.seqNode,
                      { backgroundColor: col },
                      pressed && styles.pressed,
                    ]}
                    onPress={() => handleRemoveColorAt(idx)}
                  >
                    {/* Web crown-strip erase ring sits OVER the swatch (LIVE-DOM
                        22x22 rgba(231,0,35,0.9) on every node), label above. */}
                    <View style={styles.seqNodeOverlay} pointerEvents="none" />
                    <Text style={styles.seqNodeText}>{idx === 0 ? '👑' : idx}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            {/* Web :946 helper row — flex-wrap gap-2 (8px), no margin (last child) */}
            <View style={styles.helperRow}>
              <Pressable
                style={({ pressed }) => [styles.helperChip, pressed && styles.pressed]}
                onPress={handleDoublePattern}
              >
                {/* Web :952 — Plus w-3 (12px) text-gold before the label */}
                <PlusIcon size={12} color={WEB.gold} />
                <Text style={styles.helperText}>Double Sequence Length</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.helperChip, pressed && styles.pressed]}
                onPress={handleMirrorPattern}
              >
                {/* Web :960 — ArrowLeftRight w-3 (12px) text-gold */}
                <ArrowLeftRightIcon size={12} color={WEB.gold} />
                <Text style={styles.helperText}>Mirror Symmetrically</Text>
              </Pressable>
              {/* Web :966 — 🎲 Mutate DNA carries ml-auto: on the wrapped second
                  row it pushes flush right against Reset (LIVE-DOM x187.1). */}
              <View style={styles.helperRowEnd}>
                <Pressable
                  style={({ pressed }) => [styles.helperChip, styles.helperChipGold, pressed && styles.pressed]}
                  onPress={handleRandomizePattern}
                >
                  <Text style={styles.helperTextGold}>🎲 Mutate DNA</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.helperChip,
                    styles.helperChipDanger,
                    pressed && styles.pressed,
                  ]}
                  onPress={handleClearSequence}
                >
                  {/* Web :975 — Trash2 w-3 (12px) */}
                  <Trash2Icon size={12} color={WEB.rose400} />
                  <Text style={styles.helperTextDanger}>Reset</Text>
                </Pressable>
              </View>
            </View>
          </Panel>

          <Panel style={styles.labCard}>
            <View>
            <Text style={styles.stepLabel}>STEP 2</Text>
            <View style={styles.stepHeadingRow}>
              <SlidersIcon size={14} color={WEB.gold} />
              <Text style={styles.h3}>Choose Segment Geometry</Text>
            </View>
            </View>
            {/* Web :992 — grid grid-cols-2 gap-1.5 (6px) */}
            <View style={styles.geoGridWrap}>
            {chunkRows(BODY_STYLE_OPTIONS, 2).map((row, ri) => (
              <View key={`body-${ri}`} style={styles.gridRow}>
                {row.map((style) => {
                  const active = bodyStyle === style.id;
                  return (
                    <Pressable
                      key={style.id}
                      style={[styles.styleOption, active && styles.styleOptionActive]}
                      onPress={() => {
                        playSfx('click');
                        setBodyStyle(style.id);
                      }}
                    >
                      <Text style={styles.styleOptionLabel}>{style.label}</Text>
                      <Text style={styles.styleOptionDesc}>{style.desc}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            </View>
          </Panel>

          <Panel style={styles.labCard}>
            <View>
            <Text style={styles.stepLabel}>STEP 3</Text>
            <Text style={styles.h3}>Body Taper Physics</Text>
            {/* S11 (web :1024-1026): step-3 description, 11px slate-400. */}
            <Text style={styles.subStep3}>Configure snake tail scaling density styles.</Text>
            </View>
            {/* Web :1029 — grid grid-cols-2 gap-1.5 (6px) */}
            <View style={styles.geoGridWrap}>
            {chunkRows(TAPER_OPTIONS, 2).map((row, ri) => (
              <View key={`taper-${ri}`} style={styles.gridRow}>
                {row.map((tap) => {
                  const active = taperStyle === tap.id;
                  return (
                    <Pressable
                      key={tap.id}
                      style={[styles.taperChip, active && styles.taperChipActive]}
                      onPress={() => {
                        playSfx('click');
                        setTaperStyle(tap.id);
                      }}
                    >
                      <Text style={[styles.taperText, active && styles.taperTextActive]}>{tap.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            </View>
          </Panel>
          </View>
        </View>
      )}

      {/* ─── SAVE TO INVENTORY DIALOG ─── */}
      <Modal visible={saveDialogOpen} transparent animationType="fade" onRequestClose={() => setSaveDialogOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.h3}>Save to Inventory</Text>
              <Pressable onPress={() => setSaveDialogOpen(false)} hitSlop={10}>
                <Text style={styles.modalClose}>✕</Text>
              </Pressable>
            </View>
            <View style={styles.modalPreview}>
              <LivePreviewBox
                skinId={LAB_SKIN_ID}
                fallbackColors={colorSequence}
                height={72}
                segments={16}
                visuals={{
                  colors: colorSequence.length > 0 ? colorSequence : ['#22c55e'],
                  bodyStyle,
                  taperStyle,
                }}
              />
            </View>
            <MicroLabel>NAME YOUR SKIN</MicroLabel>
            <TextInput
              style={styles.input}
              value={saveName}
              onChangeText={(v) => setSaveName(v.slice(0, 30))}
              placeholder="e.g. Shadow Viper"
              placeholderTextColor={WEB.slate500}
              autoFocus
              maxLength={30}
            />
            <View style={styles.rowGap}>
              <GhostButton
                label="Cancel"
                onPress={() => setSaveDialogOpen(false)}
                style={[styles.dialogBtn, styles.cardBtn]}
              />
              {/* S8 (web :1104-1111): Save CTA = bg-emerald-600 text-white,
                  disabled bg-slate-700 — replaces the old gold GoldButton. */}
              <Pressable
                onPress={() => void saveToInventory()}
                disabled={saving || saveName.trim().length === 0}
                style={({ pressed }) => [
                  styles.dialogBtn,
                  styles.dialogSaveBtn,
                  (saving || saveName.trim().length === 0) && styles.dialogSaveBtnDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.dialogSaveBtnText}>{saving ? 'Saving...' : 'Save Skin'}</Text>
              </Pressable>
            </View>
            {customSkinSlotsUsed >= MAX_CUSTOM ? (
              <Text style={styles.warn}>Inventory full! Delete a skin to make room.</Text>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  // Web light-mode token map (globals.css html.light) — verified against the
  // LIVE-DOM light audit of cosmetics-shop at 390w:
  //   bg-slate-900 → #FFFFFF + border #FDE68A (+ amber shadow)
  //   bg-slate-950 → #FEF8EE (+ border #FCD34D when border-transparent)
  //   class containing bg-slate-800 (incl. hover: variants) → #F8FAFC + #CBD5E1
  //   border-slate-800/700/900 → #FDE68A
  //   text-slate-300 → #1E293B fw700 · text-slate-400 → #0F172A fw700
  //   text-slate-500 → #1E293B fw700 · text-gold → #B45309 · text-emerald-400 → #047857
  //   text-rose-400 → #B91C1C · bg-primary buttons → #F5A33E + border #D97706
  const L = {
    white: '#FFFFFF',
    ivory: '#FEF8EE',
    amberBorder: '#FDE68A',
    amberBorder2: '#FCD34D',
    slate50: '#F8FAFC',
    slate100Bc: '#CBD5E1',
    ink: '#0F172A',
    ink2: '#1E293B',
    goldText: '#B45309',
    emeraldText: '#047857',
    roseText: '#B91C1C',
    primary: '#F5A33E',
    primaryBc: '#D97706',
  };
  return StyleSheet.create({
  gridRow: { flexDirection: 'row', gap: 6 },
  // Background theme grid rows (web grid gap-3)
  bgGridRow: { flexDirection: 'row', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  // Web :582 slot counter row — flex justify-between px-1 (4px)
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { color: theme.danger, fontSize: 12 },
  success: { color: theme.success, fontSize: 12, fontWeight: '700' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },

  // ── Panel root (web :506) ── bg-slate-900 border-slate-800 rounded-2xl p-3
  // shadow-2xl overflow-hidden. LIVE-DOM: w390 pad12 radius16; dark bg
  // rgb(15,23,43) border rgb(29,41,61); light #FFFFFF border #FDE68A.
  panelRoot: {
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    padding: 12,
    overflow: 'hidden',
    // shadow-2xl (web globals: 0 25px 50px -12px rgb(0 0 0 / 0.25); light card
    // rule swaps in the soft amber shadow)
    shadowColor: '#000000',
    shadowOpacity: light ? 0 : 0.25,
    shadowRadius: 25,
    shadowOffset: { width: 0, height: 12 },
    elevation: light ? 0 : 12,
  },
  // ── Header (web :513) ── flex-col gap-2 mb-2 pb-2 border-b border-slate-800
  headerBlock: {
    gap: 8,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: light ? WEB.lAmberBc : WEB.slate800,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // LIVE-DOM: fs16 lh24 fw700 ls-0.4 (tracking-tight)
  headerTitle: {
    color: light ? L.ink : '#FFFFFF',
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  // LIVE-DOM: fs11 lh16.5 mt4 slate-400 (light #0F172A fw700)
  headerSub: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    marginTop: 4,
    fontWeight: light ? '700' : '400',
  },

  // View tabs (web :529): flex-wrap gap-1 bg-slate-950 p-1 rounded-xl border-slate-800/80
  tabWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : 'rgba(40,40,46,0.8)',
    borderRadius: 14,
    padding: 4,
  },
  // LIVE-DOM: px8 py4 radius10 h24 dark / h25 light (light content rounds 1px
  // taller); light ACTIVE tab adds a 1px #D97706 border + fw800 label.
  tab: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'transparent',
    justifyContent: 'center',
  },
  // light ACTIVE tab adds the 1px #D77706-style border (bg stays view-driven)
  tabActiveBorder: {
    borderWidth: light ? 1 : 0,
    borderColor: WEB.lPrimaryBc,
  },
  tabText: { color: light ? WEB.lInk : WEB.slate400, fontSize: 10, lineHeight: 15, fontWeight: '700' },
  tabTextActive: { fontWeight: light ? '800' : '700' },
  // Web tab buttons: flex items-center gap-1.5 (6px) — dark icon-tab content
  // 16px → h24; light rounds icon tabs 1px taller → h25 (LIVE-DOM). Emoji-only
  // tabs stay lh15 (h23 wrapped / h25 active-with-border).
  tabInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tabInnerIcon: { minHeight: light ? 17 : 16 },

  // Filter chips (web: px-3.5 py-1.5 rounded-lg text-xs; active bg-slate-800
  // text-white border-slate-700)
  // Gallery category filters (web :709): flex-wrap gap-2 mb-3 — LIVE-DOM:
  // gap8 mb12. Web chips: px-3.5 py-1.5 rounded-lg → radius10, h30.
  // gallery wrapper gap-3 already provides the web mb-3 spacing
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // STEP 1 helper row (web :946): same wrap/gap, no bottom margin
  helperRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Web :966 ml-auto → second wrapped row is right-aligned
  // flexGrow 1 → the wrapped second row takes the full width so flex-end lands
  // mut+rst flush right (web ml-auto, LIVE-DOM mut x187.1 / rst x298.6)
  helperRowEnd: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', flexGrow: 1 },
  // Background filter pills (web: flex gap-1.5 overflow-x-auto — horizontal scroll)
  bgFilterScroll: { flexDirection: 'row', gap: 6, paddingVertical: 2, paddingRight: 8 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc2 : 'transparent',
    justifyContent: 'center',
  },
  // Web active: bg-slate-800 text-white border-slate-700 → light rule
  // button.bg-slate-800.text-white: #F5A33E + border #D97706 + text #0F172A
  filterChipActive: {
    backgroundColor: light ? WEB.lPrimary : WEB.slate800,
    borderColor: light ? WEB.lPrimaryBc : WEB.slate700,
  },
  filterText: { color: light ? WEB.lInk : WEB.slate400, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  filterTextActive: { color: light ? L.ink : '#FFFFFF' },

  // Neon Serpents header (web :899-912): flex items-center gap-2 — cyan
  // uppercase label + category control + count. The category chips reuse the
  // gallery filterChip look (bg-slate-950 / active bg-slate-800).
  neonHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  // Web :900 — text-[11px] font-bold uppercase tracking-wider text-cyan-300
  // (rendered cyan-300 #67E8F9; the web light theme does not remap cyan).
  neonLabel: {
    color: '#67E8F9',
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    letterSpacing: 0.55,
  },
  neonCatScroll: { flex: 1 },
  neonCatScrollContent: { flexDirection: 'row', gap: 6, paddingRight: 8, alignItems: 'center' },
  // Web :911 — text-[11px] text-slate-500 "<n> skins"
  neonCount: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: light ? '700' : '400',
  },
  // Web :923-930 load-more — col-span-full rounded-xl(14) border-slate-700
  // bg-slate-900 py-2(8) text-xs(12) font-bold text-slate-200 (#E2E8F0).
  neonLoadMore: {
    alignSelf: 'stretch',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate700,
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neonLoadMoreText: {
    color: light ? WEB.lInk : WEB.slate200,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },

  // ── Buy Pack (web cosmetics-shop.tsx:969-1075) ─────────────────────────────
  packIntro: { color: light ? WEB.lInk : WEB.slate400, fontSize: 11, lineHeight: 16 },
  packTierHeading: { color: light ? WEB.lInk : WEB.slate200, fontSize: 12, fontWeight: '700' },
  packTierPrice: { color: '#34d399', fontWeight: '900' },
  packCard: {
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    backgroundColor: light ? WEB.lWhite : '#0b1220',
    borderRadius: 16,
    padding: 12,
    gap: 2,
  },
  packCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  packCardName: { color: light ? WEB.lInk : '#ffffff', fontSize: 12, fontWeight: '900' },
  packCardPrice: { color: '#34d399', fontSize: 11, fontWeight: '700' },
  packCardMeta: { color: light ? WEB.lInk : WEB.slate400, fontSize: 11 },
  packCardBtns: { flexDirection: 'row', gap: 6, marginTop: 10 },
  packViewBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate700,
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    alignItems: 'center',
  },
  packViewText: { color: light ? WEB.lInk : WEB.slate200, fontSize: 11, fontWeight: '700' },
  packBuyBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    backgroundColor: 'rgba(15,23,42,0.6)',
    alignItems: 'center',
  },
  packBuyText: { color: WEB.slate500, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  packDetailHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  packBackBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate700,
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
  },
  packBackText: { color: light ? WEB.lInk : WEB.slate200, fontSize: 11, fontWeight: '700' },
  packDetailTitle: { color: light ? WEB.lInk : '#ffffff', fontSize: 12, fontWeight: '900' },
  packDetailMeta: { color: WEB.slate500, fontSize: 11 },
  packGrid: { gap: 6 },
  packSkinRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    backgroundColor: light ? WEB.lWhite : '#0b1220',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  packSkinName: { color: light ? WEB.lInk : WEB.slate200, fontSize: 11, fontWeight: '600', flex: 1, marginRight: 8 },
  packRarityChip: { fontSize: 9, fontWeight: '900', borderRadius: 8, paddingHorizontal: 5, overflow: 'hidden' },
  packRarityRare: { color: '#7dd3fc', borderWidth: 1, borderColor: 'rgba(56,189,248,0.3)' },
  packRarityEpic: { color: '#f0abfc', borderWidth: 1, borderColor: 'rgba(217,70,239,0.3)' },
  packRarityLegendary: { color: '#fcd34d', borderWidth: 1, borderColor: 'rgba(245,158,11,0.3)' },

  // Background category pills (web: px-3 py-1 rounded-full text-xs; active
  // bg-teal-500 text-slate-950, inactive bg-slate-800/80 text-slate-400)
  // LIVE-DOM: px12 py4 full-pill h30 fs12; inactive bg-slate-800/80 → light #F8FAFC
  bgChip: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: light ? WEB.lSlate50 : 'rgba(29,41,61,0.8)',
    justifyContent: 'center',
  },
  bgChipActive: { backgroundColor: '#14B8A6' },
  bgChipText: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  bgChipTextActive: { color: light ? L.ink : '#020617', fontWeight: '700' },

  // Skin cards — web PresetCard/SkinCard: p-3 (12px), rounded-2xl (16px),
  // bg-slate-950, border-slate-800, single-column on mobile (grid-cols-1).
  card: {
    alignSelf: 'stretch',
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    padding: 12,
    alignItems: 'center',
    // Badges anchor to the card (web card is `relative` — cosmetics-cards
    // className 'relative' + absolute badge corners)
    position: 'relative',
  },
  // ── Card badges (web cosmetics-cards.tsx:12-33 + 155-165) ──
  tierBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    zIndex: 10,
  },
  tierBadgeLegendary: {
    backgroundColor: light ? '#FEF3C7' : 'rgba(254, 154, 0, 0.15)',
    borderColor: light ? '#FCD34D' : 'rgba(254, 154, 0, 0.3)',
  },
  tierBadgePremium: {
    backgroundColor: 'rgba(94, 68, 32, 0.15)',
    borderColor: 'rgba(94, 68, 32, 0.3)',
  },
  // Web: text-amber-300 / text-bronze under CSS uppercase — rendered values
  tierBadgeTextLegendary: {
    color: light ? '#92400E' : '#FFD230',
    fontSize: 11,
    lineHeight: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  tierBadgeTextPremium: { color: WEB.bronze, fontSize: 11, lineHeight: 11, fontWeight: '700', letterSpacing: 0.5 },
  activeBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    // light html.rules flip the amber family to SOLID amber-100/300 (LIVE-DOM
    // light: bg #FEF3C9 border #FCD34D text #92400E)
    backgroundColor: light ? '#FEF3C7' : 'rgba(165, 129, 0, 0.15)',
    borderColor: light ? '#FCD34D' : 'rgba(165, 129, 0, 0.3)',
    zIndex: 10,
  },
  activeBadgeText: { color: light ? '#92400E' : WEB.goldBright, fontSize: 11, lineHeight: 11, fontWeight: '700', letterSpacing: 0.5 },
  // S3 (web cosmetics-cards.tsx:12-25): emerald ActiveBadge variant —
  // bg-emerald-500/15 text-emerald-400 border-emerald-500/30.
  activeBadgeEmerald: {
    backgroundColor: 'rgba(0,188,125,0.15)',
    borderColor: 'rgba(0,188,125,0.3)',
  },
  activeBadgeTextEmerald: {
    color: light ? WEB.lEmerald : WEB.emerald400,
    fontSize: 11,
    lineHeight: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  lockedBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: light ? '#FEF3C7' : 'rgba(254, 154, 0, 0.1)',
    borderColor: light ? '#FCD34D' : 'rgba(254, 154, 0, 0.2)',
    zIndex: 10,
  },
  lockedBadgeText: { color: light ? '#92400E' : WEB.amber400, fontSize: 11, lineHeight: 11, fontWeight: '700', letterSpacing: 0.5 },
  // Web active card: border-gold shadow-lg(shadow-gold-dark/60) ring-1(gold/25)
  // translate-y-[-2px] — LIVE-DOM card 2px above grid slot (y238 vs 240).
  cardActive: {
    borderColor: light ? '#FCD34D' : WEB.gold,
    transform: [{ translateY: -2 }],
    boxShadow: '0 10px 15px -3px rgba(119,89,13,0.6), 0 0 0 1px rgba(165,129,0,0.25)',
  },
  // S3: emerald active card (SkinCard accent=emerald)
  cardActiveEmerald: {
    borderColor: WEB.emerald500,
    transform: [{ translateY: -2 }],
    boxShadow: '0 10px 15px -3px rgba(10,44,25,0.6), 0 0 0 1px rgba(0,188,125,0.25)',
  },
  // Inner wrapper: extends 1px under the border so the canvas measures the
  // full box size exactly like the web canvas (336x80 LIVE-DOM).
  // Canvas fills the padding box horizontally but keeps the BOX height —
  // web canvas = 336x80 inside the 338x80 bordered box (bottom 2px clipped
  // under the border, LIVE-DOM).
  previewCanvasWrap: { position: 'absolute', top: 0, left: 0, right: 0 },
  // Preview box: h-[80px] bg-slate-900/45 rounded-xl(14) border-slate-800/40
  // mb-2.5 (10px) — LIVE-DOM: radius14 bg #FFFFFF light, canvas fills 80px.
  previewBox: {
    alignSelf: 'stretch',
    height: 80,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? L.amberBorder : 'rgba(40,40,46,0.4)',
    backgroundColor: light ? L.white : 'rgba(24,22,32,0.45)',
    overflow: 'hidden',
    marginBottom: 10,
  },
  // Name: text-[11px] font-bold tracking-tight centered — LIVE-DOM lh13.75 ls-0.275
  cardName: {
    color: light ? L.ink : '#FFFFFF',
    fontSize: 11,
    lineHeight: 13.75,
    letterSpacing: -0.275,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  // Description: text-[11px] text-slate-500 centered leading-snug mb-2.5 px-1
  // — LIVE-DOM lh15.125 mb10; light #1E293B fw700 (text-slate-500 rule)
  cardDesc: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 11,
    lineHeight: 15.125,
    fontWeight: light ? '700' : '400',
    textAlign: 'center',
    paddingHorizontal: 4,
    marginTop: 2,
    marginBottom: 10,
  },
  cardSub: { color: WEB.slate400, fontSize: 10 },
  // Web equip button states (cosmetics-cards.tsx:231-266):
  // w-full py-1.5 rounded-lg text-[11px] font-bold uppercase
  // Web equip buttons: w-full py-1.5 rounded-lg(10) — LIVE-DOM h28.5, no floor.
  cardBtnBox: {
    alignSelf: 'stretch',
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  cardBtnEquipped: {
    backgroundColor: light ? '#FEF3C7' : 'rgba(57,40,17,0.4)',
    borderColor: light ? '#FCD34D' : 'rgba(164,128,4,0.2)',
    borderWidth: 1,
  },
  cardBtnTextEquipped: { color: light ? '#92400E' : WEB.goldBright, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  // S4 (web cosmetics-cards.tsx:229-233): emerald Equipped button —
  // emerald-950/40 approx bg + text-emerald-400 + border-emerald-500/20.
  cardBtnEquippedEmerald: {
    backgroundColor: 'rgba(10,44,25,0.4)',
    borderColor: 'rgba(0,188,125,0.2)',
    borderWidth: 1,
  },
  cardBtnTextEquippedEmerald: { color: light ? L.emeraldText : theme.emerald400, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  // Idle: bg-slate-900 text-slate-300 (web :241) — light #FFFFFF + #1E293B fw700
  cardBtnIdle: { backgroundColor: light ? WEB.lWhite : WEB.slate900 },
  cardBtnTextIdle: {
    color: light ? L.ink2 : WEB.slate300,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  cardBtnIdleMuted: { backgroundColor: light ? WEB.lWhite : 'rgba(24,22,32,0.4)' },
  cardBtnTextIdleMuted: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  cardBtnPass: {
    // Chrome alpha-bronze renders rgba(95,68,28,x) (oklab path) while the
    // opaque text-bronze renders #5E4420 — LIVE-DOM both measured.
    backgroundColor: 'rgba(95,68,28,0.1)',
    borderColor: 'rgba(95,68,28,0.3)',
    borderWidth: 1,
  },
  cardBtnTextPass: { color: WEB.bronze, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  cardBtnPrice: {
    backgroundColor: 'rgba(254,154,0,0.1)',
    borderColor: 'rgba(254,154,0,0.2)',
    borderWidth: 1,
  },
  cardBtnTextPrice: {
    color: light ? WEB.lGoldText : WEB.amber400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '900',
  },
  cardBtnWrap: { alignSelf: 'stretch' },
  cardBtn: { alignSelf: 'stretch', marginTop: 2 },
  // Web deploy CTA (bg-primary branch): LIVE-DOM py6 radius14 fs11 fw700 h30.5
  // Web :827 — px-2 (8) gap-1 (4) py-1.5 (6) rounded-xl(14) — LIVE-DOM h30.5
  deployBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 14,
    marginTop: 8,
  },
  deployBtnText: {
    color: light ? WEB.lInk : '#050506',
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: light ? '800' : '700',
  },
  goldBtnDisabled: { opacity: 0.5 },
  // Inventory
  // "Save Current Lab Design" CTA (web: px-3 py-1.5 bg-bronze text-white
  // font-bold text-[11px] rounded-lg disabled:bg-slate-800 — compact, minHeight 30)
  // Web: px-3 py-1.5 bg-bronze text-white rounded-lg — RENDERED bronze #5E4420;
  // light disabled:bg-slate-800 class pulls the [class*="bg-slate-800"] rule
  // (#F8FAFC + text #0F172A, LIVE-DOM light).
  saveLabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: WEB.bronze,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  saveLabBtnDisabled: { backgroundColor: light ? WEB.lSlate50 : '#1E293B' },
  saveLabBtnText: {
    color: light ? WEB.lInk : '#FFFFFF',
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  // LIVE-DOM: mono fs11 fw700 lh16.5 NO letter-spacing; light #0F172A.
  slotText: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // S9: emerald font-black on the NUMBER only ("/5" inherits slotText)
  slotCount: { color: light ? WEB.lEmerald : WEB.emerald400, fontWeight: '900' },
  // Web group headings: text-xs font-bold text-slate-300 (whole heading incl. count)
  groupHeading: {
    color: light ? WEB.lInk2 : WEB.slate300,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 12,
  },
  sectionCount: { color: WEB.slate500, fontWeight: '400' },
  h3: { color: light ? WEB.lInk : '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  sub: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: light ? '700' : '400',
    marginTop: 4,
  },
  // Web custom-inventory card (:642): bg-slate-950 border rounded-xl(14) p-3,
  // preview + mt-3 (12) row.
  customCard: {
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    padding: 12,
    gap: 12,
  },
  customCardActive: { borderColor: WEB.emerald500 },
  // S5 (web :675-685): inventory custom Equip chip — idle bg-slate-800
  // text-slate-300; equipped bg-emerald-600 text-white.
  // Web: rounded-lg(10) px-3 py-1.5; idle bg-slate-800 → light #F8FAFC
  customEquipChip: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: light ? WEB.lSlate50 : WEB.slate800,
  },
  customEquipChipActive: { backgroundColor: WEB.emerald600 },
  customEquipChipText: {
    color: light ? WEB.lInk2 : WEB.slate300,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  customEquipChipTextActive: { color: '#FFFFFF', fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  // Web custom-card delete: trash icon button (p-1.5 rounded-lg text-slate-500
  // hover:text-red-400) — 44px floor kept for touch
  // Web: p-1.5 rounded-lg(10)
  deleteBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },

  // Inventory empty state (web :696-704) — text-center py-12
  invEmpty: { alignItems: 'center', paddingTop: 48, paddingBottom: 48 },
  invEmptyTitle: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: light ? '700' : '400',
    marginTop: 12,
  },
  invEmptyHint: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: light ? '700' : '400',
    marginTop: 4,
  },

  // Backgrounds
  bgCard: {
    flex: 1,
    backgroundColor: theme.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 8,
    position: 'relative',
  },
  bgCardActive: {
    borderColor: WEB.teal500,
    backgroundColor: 'rgba(0,187,167,0.1)',
  },
  // Web :101 — max-h-[60vh] overflow-y-auto pr-1 (4px)
  bgGridScroll: { maxHeight: typeof window !== 'undefined' && window.innerHeight ? Math.round(window.innerHeight * 0.6) : Math.round(require('react-native').Dimensions.get('window').height * 0.6), paddingRight: 4 },
  // Web :118-118 name row — mt-2 (8) px-0.5 (2) justify-between
  bgNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingHorizontal: 2,
  },
  // Web :70 h3 — text-sm (14px) font-bold text-slate-100
  bgHeading: {
    color: light ? WEB.lInk : '#F1F5F9',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  // Web :72 FREE badge — rounded(4) px-1.5 py-0.5 text-[10px] teal
  bgFreeBadge: {
    backgroundColor: 'rgba(0,187,167,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(0,187,167,0.3)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  bgFreeBadgeText: { color: WEB.teal400, fontSize: 10, lineHeight: 14.3, fontWeight: '700' },
  // Web :76 — text-xs (12px) mt-0.5
  bgSub: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: light ? '700' : '400',
    marginTop: 2,
  },
  // Web :115 swatch wrapper rounded-lg(10) border-slate-950/60; :127 accent chip
  // absolute top-3 right-3 (12/12) w-3.5 (14px).
  // Web :115 — the canvas is h-20 (80) inside the bordered rounded-lg wrapper
  // → border-box 82 (LIVE-DOM card 124 tall). The Skia painter fills the
  // content box (80×154 at 390w) exactly like the web canvas.
  bgSwatch: {
    height: 82,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(2,6,24,0.6)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bgSwatchFallback: { alignSelf: 'stretch', height: 80 },
  bgSwatch2: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '50%', opacity: 0.6 },
  bgAccent: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'rgba(2,6,24,0.6)',
  },
  bgName: {
    color: light ? WEB.lInk : WEB.slate200,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    flexShrink: 1,
  },

  // Genetic lab — web lab cards: bg-slate-950 border-slate-800 rounded-2xl p-2 (8px)
  // LIVE-DOM dark: bg rgb(2,6,23) border rgb(29,41,61); light: #FEF8EE + #FDE68A.
  // Step cards (web :875/:981/:1016) carry flex-col gap-2 (8px).
  labCard: {
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    padding: 8,
    gap: 8,
  },
  // Stats card (web :803) has NO gap — children use explicit web margins.
  labStatsCard: {
    backgroundColor: light ? WEB.lIvory : WEB.slate950,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    padding: 8,
    gap: 0,
  },
  // Web :782 left column — flex-col gap-2 (8px); :873 right column gap-3 (12px)
  labLeftCol: { gap: 8 },
  labRightCol: { gap: 12 },
  // web :894 palette grid gap-0.5 (2px); :992/:1029 grids gap-1.5 (6px)
  paletteGrid: { gap: 2 },
  geoGridWrap: { gap: 6 },
  // STEP labels (web :877): text-[11px] font-mono tracking-wider block uppercase
  // font-bold — LIVE-DOM fs11 fw700 lh16.5 ls0.55; light #1E293B.
  stepLabel: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: 0.55,
  },
  // web :810 engine desc — mt-1.5 (6px)
  subEngine: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: light ? '700' : '400',
    marginTop: 6,
  },
  // web :1024 step-3 desc — mt-0.5 (2px) leading-relaxed (17.875)
  subStep3: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 11,
    lineHeight: 17.875,
    fontWeight: light ? '700' : '400',
    marginTop: 2,
  },
  // Preview card (web :787): bg-slate-900/60 border-slate-800/80 rounded-2xl p-3
  labPreviewCard: {
    backgroundColor: light ? WEB.lWhite : 'rgba(24,22,32,0.6)',
    borderColor: light ? WEB.lAmberBc : 'rgba(40,40,46,0.8)',
    padding: 12,
    gap: 0,
  },
  // Web :816 NODES box — px-2.5 py-1.5 rounded-lg(10) bg-slate-900 mono fs11
  nodesBox: {
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
  },
  nodesText: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontFamily: monoFamily('400'),
  },
  nodesCount: {
    color: light ? WEB.lGoldText : WEB.gold,
    fontWeight: '900',
    fontFamily: monoFamily('900'),
  },
  // Web stats label: text-[11px] text-gold font-mono tracking-widest font-extrabold
  labStatsLabel: {
    color: light ? WEB.lGoldText : WEB.gold,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '800',
    fontFamily: monoFamily('800'),
    letterSpacing: 1.1,
    marginBottom: 4,
  },
  // Lab section headings with lucide icons (web: flex items-center gap-1.5)
  stepHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // S1: gold deploy CTA (web :830 bg-primary border border-gold-dark) —
  // RENDERED values; light button.bg-primary rule: #F5A33E + border #D97706 fw800.
  deployGoldBtn: {
    backgroundColor: light ? WEB.lPrimary : WEB.gold,
    borderWidth: 1,
    borderColor: light ? WEB.lPrimaryBc : WEB.goldDark,
  },
  // S2 (web :848-853): body text-[10px] text-slate-500; "Deploy" span
  // text-slate-400 font-semibold; "Save to Inventory" span emerald-400
  // font-semibold.
  // LIVE-DOM: fs10 lh13.75 mt8; light #1E293B fw700 (text-slate-500 rule)
  deployExplainer: {
    color: light ? WEB.lInk2 : WEB.slate500,
    fontSize: 10,
    lineHeight: 13.75,
    marginTop: 8,
    fontWeight: light ? '700' : '400',
  },
  deployExplainerLead: {
    color: light ? WEB.lInk : WEB.slate400,
    fontWeight: '600',
  },
  deployExplainerSave: {
    color: light ? WEB.lEmerald : WEB.emerald400,
    fontWeight: '600',
  },
  // S10: second sentence of the Step 1 copy is gold font-semibold
  subGold: { color: light ? WEB.lGoldText : WEB.gold, fontWeight: '600' },
  // S7 (web :856-864): bg-slate-900 border-emerald-800/40 text-emerald-400
  // (full slot state = border-slate-800 text-slate-600 per web :862)
  // LIVE-DOM: py8 radius14 mt8 h34.5; light: bg #F8FAFC + border #CBD5E1 (the
  // hover:bg-slate-800 substring pulls the bg-slate-800 light rule) + #047857.
  labSaveBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: light ? WEB.lSlate100Bc : 'rgba(18,95,58,0.4)',
    backgroundColor: light ? WEB.lSlate50 : WEB.slate900,
    borderRadius: 14,
    paddingVertical: 8,
    marginTop: 8,
  },
  labSaveBtnFull: { borderColor: light ? WEB.lSlate100Bc : WEB.slate800 },
  labSaveBtnText: {
    color: light ? WEB.lEmerald : WEB.emerald400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  labSaveBtnTextFull: {
    color: light ? '#64748b' : '#475569',
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  // Palette (web :894): grid-cols-10 gap-0.5 — LIVE-DOM 32.8px circles gap2.
  paletteRow: { flexDirection: 'row', gap: 2 },
  paletteDot: {
    width: 32.8,
    height: 32.8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Web :916 — bg-slate-900 border-slate-800/80 rounded-xl(14) p-2 min-h-[44px]
  seqStrip: {
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : 'rgba(40,40,46,0.8)',
    padding: 8,
    minHeight: 44,
  },
  seqNode: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(8,5,16,0.45)',
  },
  // Web crown-strip nodes carry an inset-1 erase ring OVER every node
  // (22x22 pill, rose/crimson at 0.9 — LIVE-DOM all four nodes) with the
  // label still drawn above it in white.
  seqNodeOverlay: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    bottom: 1,
    borderRadius: 11,
    backgroundColor: 'rgba(231,0,35,0.9)',
  },
  seqNodeText: { fontSize: 10, lineHeight: 15, fontWeight: '900', color: '#020618' },
  // Web :946-976 — px-2.5 py-1 rounded-lg(10) fs11 fw700 h26.5
  helperChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: light ? WEB.lSlate50 : WEB.slate900,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    justifyContent: 'center',
  },
  helperChipGold: {
    borderColor: 'rgba(94,68,32,0.2)',
    backgroundColor: 'rgba(57,40,17,0.2)',
  },
  helperChipDanger: {
    borderColor: 'rgba(165,0,54,0.2)',
    backgroundColor: 'rgba(77,2,24,0.1)',
  },
  helperText: {
    color: light ? WEB.lInk2 : WEB.slate300,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  helperTextGold: { color: WEB.bronze, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  helperTextDanger: {
    color: light ? WEB.lRose : WEB.rose400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
  },
  // Web :998 — p-1.5 (6) rounded-xl(14) border slate-800/80; label+desc stack.
  styleOption: {
    flex: 1,
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : 'rgba(29,41,61,0.8)',
    padding: 6,
  },
  styleOptionActive: { borderColor: light ? WEB.lPrimary : WEB.gold, backgroundColor: light ? 'rgba(245,163,62,0.1)' : 'rgba(165,129,0,0.1)' },
  styleOptionLabel: { color: light ? WEB.lInk : '#FFFFFF', fontSize: 10, lineHeight: 15, fontWeight: '700' },
  styleOptionDesc: {
    color: light ? WEB.lInk : WEB.slate400,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: light ? '700' : '400',
    marginTop: 2,
  },
  // Web :1035 — py-1 px-1.5 rounded-lg(10) fs11 fw600
  taperChip: {
    flex: 1,
    backgroundColor: light ? WEB.lWhite : WEB.slate900,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light ? WEB.lAmberBc : WEB.slate800,
    paddingVertical: 4,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taperChipActive: { borderColor: light ? WEB.lPrimary : WEB.gold, backgroundColor: light ? 'rgba(245,163,62,0.15)' : 'rgba(165,129,0,0.15)' },
  taperText: { color: light ? WEB.lInk : WEB.slate400, fontSize: 11, lineHeight: 16.5, fontWeight: '600' },
  taperTextActive: { color: light ? WEB.lPrimary : WEB.gold, fontWeight: '600' },

  // Save dialog
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 384,
    backgroundColor: WEB.slate900,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WEB.slate700,
    padding: 24,
    gap: 10,
  },
  modalClose: { color: WEB.slate400, fontSize: 16, fontWeight: '700' },
  modalPreview: { backgroundColor: theme.cardAlt, borderRadius: 12, padding: 12 },
  input: {
    backgroundColor: theme.cardAlt,
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    color: theme.foreground,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  dialogBtn: { flex: 1 },
  // S8 (web :1104-1111): Save Skin CTA — bg-emerald-600 text-white,
  // disabled:bg-slate-700 disabled:text-slate-500.
  dialogSaveBtn: {
    minHeight: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: WEB.emerald600,
  },
  dialogSaveBtnDisabled: { backgroundColor: theme.slate700 },
  dialogSaveBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  warn: { color: theme.amber400, fontSize: 10, textAlign: 'center' },
  });
}

export default ShopPanel;
