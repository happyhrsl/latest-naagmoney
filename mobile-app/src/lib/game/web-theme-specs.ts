// ============================================================================
// web-theme-specs.ts — shop-swatch theme specs for BackgroundSwatchPreview.
// 2026-12-14: the web replaced ALL 58 old themes with the 75 bg2-* catalog
// (venom-arena-client/src/lib/snake/backgrounds.ts). This file no longer
// hard-codes specs — it DERIVES every spec from the native catalog in
// background-themes.ts (itself regenerated verbatim from the web), so the
// swatches can never drift from the in-game Skia rendering (WYSIWYG contract).
// ============================================================================

import type { WebThemeSpec } from '@/components/BackgroundSwatchPreview';
import { BACKGROUND_THEMES } from '@/lib/game/background-themes';

export const WEB_BG_THEMES: WebThemeSpec[] = BACKGROUND_THEMES.map((t) => ({
  id: t.id,
  name: t.name,
  category: t.category ?? 'dark',
  baseType: t.base.type,
  baseColors: [...t.base.colors],
  pattern: {
    type: t.pattern.type,
    rgb: t.pattern.rgb,
    opacity: t.pattern.opacity,
    ...(t.pattern.size !== undefined ? { size: t.pattern.size } : {}),
    ...(t.pattern.glowRgb !== undefined ? { glowRgb: t.pattern.glowRgb } : {}),
    ...(t.pattern.glowOpacity !== undefined ? { glowOpacity: t.pattern.glowOpacity } : {}),
  },
  accentRgb: t.accentRgb,
}));

export function getWebBgSpec(id: string): WebThemeSpec | null {
  return WEB_BG_THEMES.find((t) => t.id === id) ?? null;
}