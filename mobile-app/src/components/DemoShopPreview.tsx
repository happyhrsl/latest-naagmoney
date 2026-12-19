// ============================================================================
// DemoShopPreview (SKIA / native) — live premium-skin preview for the Shop.
//
// Native counterpart of the website's DemoSkinPreview
// (venom-arena-client/src/components/panels/cosmetics/demo-skin-preview.tsx):
// the EXACT website mini-sim (wander + sine wiggle — createDemoSim /
// stepDemoSim / sampleDemoSpine from the verbatim web-demo copy) rendered
// through the FAITHFUL Skia demo pipeline in snake-render-core.ts (palette
// LUT body, all 57 animated patterns, trail particles, extra layers) — the
// same pipeline the world renderer uses for demo skins in gameplay.
//
// The old path rendered premium skins through ShopSnakePreview (2 flat
// colors alternating) — nothing like the website. This fixes the
// "premium skins are not like website has" report.
// ============================================================================

import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { SkiaPictureView } from '@shopify/react-native-skia';
import {
  Skia,
  type SkPicture,
  type SkCanvas,
} from '@shopify/react-native-skia';

import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/game/config';
import { swapPictureOnSurface } from '@/lib/game/touch-input';
import { getDemoSkin, type DemoSkinDef } from '@/lib/game/demo-skin-data';
import type { PreviewVisibilityHandle } from '@/components/preview-visibility';
import { isNeonSkinId, getNeonSkin } from '@/lib/game/neon-serpents';
import { NeonSkinPreviewSurface } from '@/components/ShopSnakePreview';
import {
  createDemoSim,
  stepDemoSim,
  sampleDemoSpine,
} from '@/lib/game/web-demo/demo-renderer';
import type { DemoSim } from '@/lib/game/web-demo/demo-renderer';
import {
  createDemoFxState,
  spawnDemoTrail,
  updateDemoParts,
  drawDemoParts,
  demoRadiiArray,
  demoDrawGlow,
  demoDrawBody,
  demoDrawPattern,
  demoDrawHead,
  demoDrawExtra,
  drawResponsiveEyesSkia,
} from '@/lib/game/snake-render-core';
import type { DemoFxState } from '@/lib/game/snake-render-core';

/** GameSnakePreview's card segment radius in canvas units (cards use scale=0.8). */
const GAME_SEG_R = SNAKE_RADIUS * CAMERA_BASE_ZOOM * 0.8;
/** Demo sim's default head radius in world units (createDemoSim default). */
const DEMO_BASE_R = 5.4;
/** Card canvas geometry — the website's 320×80 card canvas. */
const BW = 320;
const BH = 80;
/** world→canvas scale so the demo snake is exactly the game snake's size. */
const K = GAME_SEG_R / DEMO_BASE_R;
/** Sim world size that exactly fills the 320×80 canvas through K. */
const VW = BW / K;
const VH = BH / K;

export function DemoShopPreview({
  skinId,
  segCount = 26,
  visEntry,
}: {
  /** Catalog id ('skin-molten-core') or raw demo id ('molten_core'). */
  skinId: string;
  /** Body length in segments (demo tiles use 26). */
  segCount?: number;
  /** SHOP-PERF FIX (2026-12-02): web-parity visibility gate — the demo
   *  pipeline is the HEAVIEST preview path (trail particles + glow + all
   *  63 animated patterns + per-frame Float64Array allocations). Off-screen
   *  cards skip the entire frame (web demo-skin-preview.tsx:20 "each card
   *  animates only while visible (IntersectionObserver)"). */
  visEntry?: PreviewVisibilityHandle;
}) {
  const surfaceRef = useRef<SkiaPictureView | null>(null);
  const pictureRef = useRef<SkPicture | null>(null);
  const rafRef = useRef(0);
  const runningRef = useRef(true);
  const visRef = useRef<PreviewVisibilityHandle | null>(visEntry ?? null);
  visRef.current = visEntry ?? null;
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const simRef = useRef<DemoSim | null>(null);
  const fxRef = useRef<DemoFxState | null>(null);
  const lastTsRef = useRef(0);

  useEffect(() => {
    runningRef.current = true;
    simRef.current = null;
    fxRef.current = null;
    lastTsRef.current = 0;

    const def: DemoSkinDef | null = getDemoSkin(skinId);
    if (!def) return;

    const frame = (ts: number): void => {
      if (!runningRef.current) return;
      rafRef.current = requestAnimationFrame(frame);

      // SHOP-PERF FIX: off-screen → skip entirely (no sim, no allocations,
      // no picture record). rAF chain stays alive for instant resume.
      const vis = visRef.current;
      if (vis && !vis.visible) return;

      const w = sizeRef.current.width;
      const h = sizeRef.current.height;
      if (w < 2 || h < 2) return;

      let dt = lastTsRef.current ? (ts - lastTsRef.current) / 1000 : 0.016;
      lastTsRef.current = ts;
      if (dt > 0.05) dt = 0.05;
      if (dt < 0.001) dt = 0.001;

      if (!simRef.current) {
        simRef.current = createDemoSim(VW, VH, { segCount });
        // Pre-run the sim so the snake is fully formed on frame 1 (web
        // pre-simulate parity).
        for (let i = 0; i < 120; i++) stepDemoSim(simRef.current, 0.016);
      }
      if (!fxRef.current) fxRef.current = createDemoFxState();
      const sim = simRef.current;
      const fx = fxRef.current;

      stepDemoSim(sim, dt);
      const pts = sampleDemoSpine(sim);
      const n = pts.length;
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        xs[i] = pts[i]!.x;
        ys[i] = pts[i]!.y;
      }
      const radii = demoRadiiArray(n, sim.baseR);
      const timeSec = ts / 1000;

      // ── Record the picture (transparent background — the card's
      //    bg-slate-900/45 box shows through, web parity) ──
      const recorder = Skia.PictureRecorder();
      const canvas: SkCanvas = recorder.beginRecording(Skia.XYWHRect(0, 0, w, h));

      // world→canvas: the sim world (VW×VH) maps onto the actual view box —
      // the same non-uniform stretch the web's CSS does on its 320×80
      // backing canvas.
      canvas.save();
      canvas.scale(w / VW, h / VH);

      // Website renderDemoSimFrame order (:2751-2766): trail particles
      // BEHIND the body → glow (skipped: boosting=false in shop) → body →
      // pattern → head → extra.
      const tailIdx = n - 1;
      spawnDemoTrail(fx, def, dt, xs[tailIdx] ?? 0, ys[tailIdx] ?? 0, radii[radii.length - 1] ?? 2);
      updateDemoParts(fx, dt);
      drawDemoParts(canvas, fx);
      demoDrawGlow(canvas, def, xs, ys, n, sim.baseR, timeSec, false);
      demoDrawBody(canvas, def, xs, ys, radii, n, timeSec);
      demoDrawPattern(canvas, def, xs, ys, radii, n, timeSec);
      demoDrawHead(canvas, def, xs, ys, radii, timeSec);
      demoDrawExtra(canvas, def, xs, ys, radii, n, timeSec);
      canvas.restore();

      // Responsive eyes overlay (website demo-skin-preview.tsx:120-125) —
      // screen space, head radius = baseR * 1.14 through the same scale.
      const headScaleX = w / VW;
      const headScaleY = h / VH;
      const headR = sim.baseR * 1.14 * ((headScaleX + headScaleY) / 2);
      drawResponsiveEyesSkia(
        canvas,
        sim.x * headScaleX,
        sim.y * headScaleY,
        sim.ang,
        sim.ang,
        headR,
        false,
        skinId,
        ts,
      );

      const pic = recorder.finishRecordingAsPicture();
      if (swapPictureOnSurface(surfaceRef.current, pic)) {
        const prev = pictureRef.current;
        pictureRef.current = pic;
        if (prev && prev !== pic) (prev as { dispose?: () => void }).dispose?.();
      } else {
        (pic as { dispose?: () => void }).dispose?.();
      }
    };

    rafRef.current = requestAnimationFrame(frame);

    return () => {
      runningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      const prev = pictureRef.current;
      pictureRef.current = null;
      prev?.dispose?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skinId, segCount]);

  // NEON SERPENTS: neon catalog ids (ns-* / nsx-*) are not demo skins — route
  // them through the faithful neon pipeline (S2). Defensive: the shop's
  // LivePreviewBox / ShopSnakePreview normally intercept neon ids before
  // this component, so this branch only fires on direct neon usage.
  if (skinId && isNeonSkinId(skinId)) {
    const neonSkin = getNeonSkin(skinId);
    if (neonSkin) {
      return <NeonSkinPreviewSurface skin={neonSkin} visEntry={visEntry} />;
    }
  }

  return (
    <View style={styles.fill} pointerEvents="none">
      <SkiaPictureView
        ref={surfaceRef}
        style={StyleSheet.absoluteFill}
        onLayout={(e) => {
          sizeRef.current = {
            width: e.nativeEvent.layout.width,
            height: e.nativeEvent.layout.height,
          };
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { alignSelf: 'stretch', height: '100%', width: '100%', overflow: 'hidden' },
});
