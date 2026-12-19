/**
 * DemoShopPreview (WEB) — 1:1 port of the website's DemoSkinPreview
 * (venom-arena-client/src/components/panels/cosmetics/demo-skin-preview.tsx).
 *
 * Runs the EXACT website mini-sim (wander + wiggle) through the VERBATIM
 * website demo renderer (src/lib/game/web-demo/demo-renderer.ts — copied
 * byte-for-byte from venom-arena-client/src/lib/snake/demo-renderer.ts), so a
 * premium/pass card in the native Shop looks EXACTLY like the website card:
 * palette-LUT body, animated pattern overlay, particle trail, extra layers.
 *
 * SIZE PARITY (website demo-skin-preview.tsx:11-45): cards draw a 320×80
 * canvas scaled so the demo snake's head radius (5.4 world units) lands
 * exactly on the game segment radius (SNAKE_RADIUS × CAMERA_BASE_ZOOM × 0.8).
 * No background is drawn — the card's translucent box shows through (web
 * parity; the old ShopSnakePreview filled an opaque #0e0e14 backdrop).
 *
 * Perf: IntersectionObserver pause, DPR ≤ 2, dt clamped [0.001, 0.05].
 */

import { useEffect, useMemo, useRef } from 'react';
import { createElement } from 'react';
import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/game/config';
import { getDemoSkin } from '@/lib/game/web-demo/demo-skins';
import type { DemoSkinDef } from '@/lib/game/web-demo/demo-skins';
import {
  createDemoSim,
  createDemoFxState,
  renderDemoSimFrame,
} from '@/lib/game/web-demo/demo-renderer';
import type { DemoSim, DemoFxState } from '@/lib/game/web-demo/demo-renderer';
import { drawResponsiveEyes } from '@/lib/game/web-demo/responsive-eyes';
import { isNeonSkinId, getNeonSkin } from '@/lib/game/neon-serpents';
import { NeonSkinPreviewCanvas } from '@/components/ShopSnakePreview.web';

const MAX_DPR = 2;

/** GameSnakePreview's card segment radius in canvas units (cards use scale=0.8). */
const GAME_SEG_R = SNAKE_RADIUS * CAMERA_BASE_ZOOM * 0.8;
/** Demo sim's default head radius in world units (createDemoSim default). */
const DEMO_BASE_R = 5.4;
/** Card canvas geometry — identical to GameSnakePreview's 320×80 card canvas. */
const BW = 320;
const BH = 80;
/** world→canvas scale so the demo snake is exactly the game snake's size. */
const K = GAME_SEG_R / DEMO_BASE_R;
/** Sim world size that exactly fills the 320×80 canvas through K. */
const VW = BW / K;
const VH = BH / K;

export function DemoShopPreview({
  skinId,
  skin,
  className,
  segCount = 26,
}: {
  /** Catalog id ('skin-molten-core') or raw demo id ('molten_core'). */
  skinId?: string;
  /** Pre-resolved def (wins over skinId when both given). */
  skin?: DemoSkinDef | null;
  className?: string;
  /** Body length in segments (demo tiles use 26). */
  segCount?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const def = useMemo<DemoSkinDef | null>(
    () => (skin !== undefined ? skin : (skinId ? getDemoSkin(skinId) ?? null : null)),
    [skin, skinId],
  );

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !def) return;

    const ctx = cv.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let visible = true;
    let lastTs = 0;
    let disposed = false;

    const sim: DemoSim = createDemoSim(VW, VH, { segCount });
    const fx: DemoFxState = createDemoFxState(70); // demo tile cap

    const applyTransform = () => {
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const pw = Math.round(BW * dpr);
      const ph = Math.round(BH * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      const k = GAME_SEG_R / sim.baseR;
      ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
    };

    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting); }, { rootMargin: '80px' })
      : null;
    if (io) io.observe(cv);

    const frame = (ts: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      const now = ts / 1000;
      let dt = lastTs ? now - lastTs : 0.016;
      lastTs = now;
      if (dt > 0.05) dt = 0.05;
      if (dt < 0.001) dt = 0.001;
      if (!visible || document.hidden) return;
      applyTransform();
      ctx.clearRect(-40, -40, VW + 80, VH + 80);
      // skipEyes=true — the website overlays drawResponsiveEyes (blink /
      // pupil) below so the preview matches gameplay.
      renderDemoSimFrame(ctx, sim, def, fx, now, dt, true);
      const headR = sim.baseR * 1.14;
      drawResponsiveEyes(ctx, sim.x, sim.y, sim.ang, sim.ang, headR, false, skinId || def.id, ts);
    };

    applyTransform();
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (io) io.disconnect();
    };
  }, [def, segCount, skinId]);

  // NEON SERPENTS: neon catalog ids (ns-* / nsx-*) are not demo skins — route
  // them through the faithful neon pipeline (S2). Defensive: the shop's
  // LivePreviewBox / ShopSnakePreview normally intercept neon ids before
  // this component, so this branch only fires on direct neon usage.
  if (!def && skinId && isNeonSkinId(skinId)) {
    const neonSkin = getNeonSkin(skinId);
    if (neonSkin) return createElement(NeonSkinPreviewCanvas, { skin: neonSkin });
  }

  if (!def) return null;
  // CSS sizing matches the website card canvas: full card width, 80px tall.
  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height: `${BH}px`, display: 'block' }} />;
}

export default DemoShopPreview;
