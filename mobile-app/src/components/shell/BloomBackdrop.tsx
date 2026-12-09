// ============================================================================
// BloomBackdrop.tsx — the website's ambient body blooms (globals.css:780-786)
// ============================================================================
// LIVE-DOM VERIFIED (2026-11-24, naagmoney.com guest session):
//   • DARK: the shell root div is OPAQUE bg-slate-950 (#020617) — the body's
//     fixed radial blooms sit BEHIND it and are INVISIBLE. Dark = flat #020617.
//     (getComputedStyle(div.min-h-dvh).backgroundColor === "lab(1.77 …)" = #020617,
//     backgroundImage === "none".) So this component renders NULL in dark mode.
//   • LIGHT: html.light turns the same root div TRANSPARENT (!important), so the
//     #f5a33e canvas + two fixed radial blooms DO show through:
//     radial-gradient(circle at 18% 12%, rgba(255,255,255,0.22), transparent 50%)
//     radial-gradient(circle at 82% 88%, rgba(180,83,9,0.20),  transparent 50%)
// CSS `circle at X% Y% … transparent R%` measures R against the FARTHEST
// CORNER from the center point, so the radius is computed per-bloom the same
// way. Rendered with react-native-skia RadialGradient (true radial, exact
// parity — expo-linear-gradient only does linear). pointerEvents="none" so
// it never intercepts touches; the shell renders it as the first child so
// translucent chrome (header / tab bar) sits over it exactly like the web.

import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Circle, RadialGradient, vec } from '@shopify/react-native-skia';
import { getThemeMode, useThemeVersion } from '@/components/ui';

interface BloomSpec {
  cx: number; // 0..1 of width
  cy: number; // 0..1 of height
  color: string; // 'r,g,b' triplet
  alpha: number;
  extent: number; // CSS "transparent R%" stop (fraction of farthest corner)
}

// globals.css verbatim — light body blooms (172-176). DARK RENDERS NOTHING:
// the opaque root (bg-slate-950) hides the body blooms on the real site.
const LIGHT_BLOOMS: BloomSpec[] = [
  { cx: 0.18, cy: 0.12, color: '255,255,255', alpha: 0.22, extent: 0.5 },
  { cx: 0.82, cy: 0.88, color: '180,83,9', alpha: 0.2, extent: 0.5 }, // amber-900-ish (#b45309)
];

/** CSS radial-gradient radius rule: the R% stop is relative to the distance
 *  from the center point to the FARTHEST corner of the box. */
function farthestCornerRadius(cx: number, cy: number, w: number, h: number): number {
  const x = cx * w;
  const y = cy * h;
  return Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
}

export function BloomBackdrop() {
  useThemeVersion(); // re-render on light/dark switches (bloom set swaps)
  const { width, height } = useWindowDimensions();
  const isLight = getThemeMode() === 'light';

  // Dark = flat #020617 (live-verified): no blooms in dark mode.
  if (!isLight) return null;
  const blooms = LIGHT_BLOOMS;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {blooms.map((bloom, i) => {
          const r = bloom.extent * farthestCornerRadius(bloom.cx, bloom.cy, width, height);
          const c = vec(bloom.cx * width, bloom.cy * height);
          return (
            <Circle key={`${bloom.cx}-${i}`} c={c} r={r}>
              <RadialGradient
                c={c}
                r={r}
                colors={[`rgba(${bloom.color},${bloom.alpha})`, `rgba(${bloom.color},0)`]}
                positions={[0, 1]}
              />
            </Circle>
          );
        })}
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  // Clip the (oversized) gradient circles to the shell bounds — mirrors the
  // body's overflow behavior on the web.
  clip: { overflow: 'hidden' },
});

export default BloomBackdrop;
