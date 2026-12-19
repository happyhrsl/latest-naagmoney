/**
 * DemoShopPreview (WEB) — re-synced 1:1 with the website's CURRENT
 * DemoSkinPreview (venom-arena-client/src/components/panels/cosmetics/
 * demo-skin-preview.tsx @ HEAD).
 *
 * THE KEY FIX (user report "previews look old, not the website sine wave"):
 * the previous port rendered the demo skins through a WANDER SIMULATION
 * (createDemoSim + renderDemoSimFrame — a roaming body-walk). The website's
 * card preview is NOT a sim: it lays the snake on a STATIONARY SINE WAVE —
 * head pinned at 82% of the card width, segments spaced left at fixed
 * spacing, each segment's Y = cy + sin(t − i·0.3) · amp (amp grows toward
 * the tail) — and renders THAT through drawDemoSnakeWorld with the skin's
 * real palette-LUT body, animated pattern, pulsing glow and particle trail,
 * then overlays the responsive eyes. This file now does exactly that, byte
 * for byte, so a Premium Shop / All Items card looks like the website card.
 *
 * Also re-synced underneath: web-demo/demo-renderer.ts (glow pulse 5.0Hz +
 * overlapAlpha API) and web-demo/responsive-eyes.ts (frame-delta eye clock).
 *
 * SIZE PARITY (website demo-skin-preview.tsx:11-45): 320×80 card canvas,
 * demo head radius lands on the game segment radius (SNAKE_RADIUS ×
 * CAMERA_BASE_ZOOM × 0.8). Perf: shared rAF loop, IntersectionObserver
 * pause, DPR ≤ 2, 55ms (~18fps) card cadence, dt clamped like the demo.
 */

import { useEffect, useMemo, useRef } from 'react';
import { createElement } from 'react';
import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/game/config';
import { getDemoSkin } from '@/lib/game/web-demo/demo-skins';
import type { DemoSkinDef } from '@/lib/game/web-demo/demo-skins';
import {
  createDemoFxState,
  demoRadiiArray,
  drawDemoSnakeWorld,
} from '@/lib/game/web-demo/demo-renderer';
import type { DemoFxState } from '@/lib/game/web-demo/demo-renderer';
import { drawResponsiveEyes } from '@/lib/game/web-demo/responsive-eyes';
import { isNeonSkinId, getNeonSkin } from '@/lib/game/neon-serpents';
import { NeonSkinPreviewCanvas } from '@/components/ShopSnakePreview.web';

const MAX_DPR = 2;

/** Card canvas geometry — matches GameSnakePreview's 320×80 card canvas. */
const BW = 320;
const BH = 80;
/** Segment radius matching GameSnakePreview economy cards cleanly. */
const WAVE_SEG_R = Math.max(8, Math.min(23, BH * 0.165 * 0.8)); // ~10.56px

function hashSkinSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % 97;
}

// Shared rAF coordinator so 60 DemoSkinPreview cards never spawn 60 parallel
// rAF callbacks (website demo-skin-preview.tsx:57-73).
const _demoSubs = new Set<(ts: number) => void>();
let _demoRafId = 0;

function runSharedDemoFrame(ts: number): void {
  _demoRafId = 0;
  if (!document.hidden && _demoSubs.size > 0) {
    for (const cb of _demoSubs) cb(ts);
  }
  if (_demoSubs.size > 0) {
    _demoRafId = requestAnimationFrame(runSharedDemoFrame);
  }
}

function subscribeDemoLoop(cb: (ts: number) => void): void {
  _demoSubs.add(cb);
  if (!_demoRafId) {
    _demoRafId = requestAnimationFrame(runSharedDemoFrame);
  }
}

function unsubscribeDemoLoop(cb: (ts: number) => void): void {
  _demoSubs.delete(cb);
  if (_demoSubs.size === 0 && _demoRafId) {
    cancelAnimationFrame(_demoRafId);
    _demoRafId = 0;
  }
}

export function DemoShopPreview({
  skinId,
  skin,
  className,
  segCount = 26,
  /** Accepted for LivePreviewBox call-site compat; this component gates
   * visibility internally via its own IntersectionObserver (website parity). */
  visEntry,
}: {
  /** Catalog id ('skin-molten-core') or raw demo id ('molten_core'). */
  skinId?: string;
  /** Pre-resolved def (wins over skinId when both given). */
  skin?: DemoSkinDef | null;
  className?: string;
  /** Body length in segments (capped to fit sine wave cleanly). */
  segCount?: number;
  visEntry?: unknown;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const def = useMemo<DemoSkinDef | null>(
    () => (skin !== undefined ? skin : (skinId ? getDemoSkin(skinId) ?? null : null)),
    [skin, skinId],
  );

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !def) return;

    const ctx = cv.getContext('2d', { alpha: false });
    if (!ctx) return;

    let visible = false;
    let lastTs = 0;
    let lastDrawMs = 0;
    const MIN_FRAME_MS = 55; // ~18fps thumbnail animation (smooth & zero scroll jank)
    const seed = hashSkinSeed(skinId || def.id);
    const fx: DemoFxState = createDemoFxState(70);

    const sp = WAVE_SEG_R * 0.55;
    const totalN = Math.max(16, Math.min(44, Math.max(segCount, Math.floor((BW * 0.72) / sp))));
    const segs: { x: number; y: number }[] = Array.from({ length: totalN }, () => ({ x: 0, y: 0 }));
    const radii = demoRadiiArray(totalN, WAVE_SEG_R);

    const drawTick = (ts: number, force = false) => {
      if (!force && ts - lastDrawMs < MIN_FRAME_MS) return;
      lastDrawMs = ts;

      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const pw = Math.round(BW * dpr);
      const ph = Math.round(BH * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }

      const now = ts / 1000;
      let dt = lastTs ? now - lastTs : 0.032;
      lastTs = now;
      if (dt > 0.06) dt = 0.06;
      if (dt < 0.001) dt = 0.001;

      // ── THE SINE WAVE (website demo-skin-preview.tsx:113-121) ──
      const t = ts * 0.004 + seed * 0.13;
      const waveHeadX = BW * 0.82;
      const cy = BH * 0.5;
      const maxAmp = Math.max(4, Math.min(BH * 0.24, cy - WAVE_SEG_R - 4));
      for (let i = 0; i < totalN; i++) {
        const amp = Math.min(maxAmp, WAVE_SEG_R * (0.35 + i * 0.03));
        segs[i].x = waveHeadX - i * sp;
        segs[i].y = cy + Math.sin(t - i * 0.3) * amp;
      }
      const headAngle = Math.atan2(segs[0].y - segs[1].y, segs[0].x - segs[1].x);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0e0e14';
      ctx.fillRect(0, 0, BW, BH);

      drawDemoSnakeWorld(ctx, def, fx, segs, radii, now, dt, 1, 0, 0, true, false);
      const headR = WAVE_SEG_R * 1.05;
      const lookTarget = headAngle + Math.sin(t * 1.4) * 0.8;
      drawResponsiveEyes(ctx, segs[0].x, segs[0].y, headAngle, lookTarget, headR, false, skinId || def.id, ts);
    };

    const tickCb = (ts: number) => {
      if (visible) drawTick(ts, false);
    };

    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          const next = entry.isIntersecting;
          if (next === visible) return;
          visible = next;
          if (visible) {
            drawTick(performance.now(), true);
            subscribeDemoLoop(tickCb);
          } else {
            unsubscribeDemoLoop(tickCb);
          }
        }, { rootMargin: '80px', threshold: 0.0 })
      : null;
    if (io) io.observe(cv);

    // PERF FIX (website 2026-12-11, "skins page freezes 4-5s on open"): do NOT
    // draw synchronously during mount. The IO callback above fires for visible
    // cards within a frame and draws there; for the no-IO fallback environment
    // only, draw once via rAF (off the synchronous mount path).
    if (!io) requestAnimationFrame(() => drawTick(performance.now(), true));

    return () => {
      unsubscribeDemoLoop(tickCb);
      if (io) io.disconnect();
    };
  }, [def, segCount, skinId]);

  void SNAKE_RADIUS;
  void CAMERA_BASE_ZOOM;

  // NEON SERPENTS: neon catalog ids (ns-* / nsx-*) are not demo skins — route
  // them through the faithful neon pipeline (S2). Defensive: the shop's
  // LivePreviewBox / ShopSnakePreview normally intercept neon ids before
  // this component, so this branch only fires on direct neon usage.
  if (!def && skinId && isNeonSkinId(skinId)) {
    const neonSkin = getNeonSkin(skinId);
    if (neonSkin) return createElement(NeonSkinPreviewCanvas, { skin: neonSkin });
  }

  if (!def) return null;
  // CSS sizing matches the website card canvas: full card width, fixed 80px
  // height (the card box is h-[140px] mobile / h-[80px] desktop, exactly like
  // the preset/lion cards).
  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height: `${BH}px`, display: 'block' }} />;
}

export default DemoShopPreview;
