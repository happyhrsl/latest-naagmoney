'use client';

/**
 * DemoSkinPreview — live animated preview for the 12 demo-registry skins.
 *
 * Runs the EXACT mini-sim from the demo site (wander + wiggle) and renders
 * it with the FAITHFUL ported renderer (demo-renderer.ts), so a card in the
 * Shop / Skins lab looks like a tile on https://skins-demo.trackreels.workers.dev/
 * — animated pattern, pulsing glow, and the skin's real particle trail.
 *
 * SIZE PARITY (2026-09-12, user request): the demo snake must render at the
 * SAME on-screen size as the GameSnakePreview cards (e.g. "The Lion Snake"
 * preset). Those cards use GameSnakePreview with width=320 height=80
 * scale=0.8 → segment radius = SNAKE_RADIUS × CAMERA_BASE_ZOOM × 0.8 canvas
 * units on a 320×80 canvas that CSS-stretches to 100% × 80px inside the card.
 * We therefore draw the demo world onto an IDENTICAL 320×80 canvas, scaled
 * so the demo snake's head radius (baseR world units) lands exactly on the
 * game segment radius, with the same CSS sizing. Same card, same snake size.
 *
 * Perf: each card animates only while visible (IntersectionObserver), DPR
 * capped at 2, and the sim dt is clamped like the demo (≤50ms).
 */

import { useEffect, useMemo, useRef } from 'react';
import { SNAKE_RADIUS, CAMERA_BASE_ZOOM } from '@/lib/snake/config';
import { getDemoSkin } from '@/lib/snake/demo-skins';
import type { DemoSkinDef } from '@/lib/snake/demo-skins';
import { createDemoSim, createDemoFxState, renderDemoSimFrame } from '@/lib/snake/demo-renderer';
import type { DemoSim, DemoFxState } from '@/lib/snake/demo-renderer';
import { drawResponsiveEyes } from '@/components/game/render-snake-atlas';

const MAX_DPR = 2;

/** GameSnakePreview's card segment radius in canvas units (cards use scale=0.8). */
const GAME_SEG_R = SNAKE_RADIUS * CAMERA_BASE_ZOOM * 0.8; // 3 × 1.6 × 0.8 = 3.84
/** Demo sim's default head radius in world units (createDemoSim default). */
const DEMO_BASE_R = 5.4;
/** Card canvas geometry — identical to GameSnakePreview's 320×80 card canvas. */
const BW = 320;
const BH = 80;
/** world→canvas scale so the demo snake is exactly the game snake's size. */
const K = GAME_SEG_R / DEMO_BASE_R; // ≈ 0.711
/** Sim world size that exactly fills the 320×80 canvas through K. */
const VW = BW / K; // ≈ 450
const VH = BH / K; // ≈ 112.5

export function DemoSkinPreview({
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
  // Resolve once per (skin, skinId) — plain memo, no ref-during-render.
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

    // Sim lives in a fixed virtual world (VW×VH); the canvas maps it 1:1 onto
    // the 320×80 card canvas through the size-parity scale K.
    const sim: DemoSim = createDemoSim(VW, VH, { segCount });
    const fx: DemoFxState = createDemoFxState(70); // demo tile cap

    // Size the backing store + set the fixed world→canvas transform. The
    // scale is recomputed from the sim's ACTUAL baseR (defensive against a
    // future baseR default change) so parity always holds.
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
      // skipEyes=true: the demo pipeline skips its static eyes. We overlay
      // drawResponsiveEyes below so the preview matches gameplay (mouse-
      // tracking, blinking, boost-dilated pupils). Without this the preview
      // had static eyes that felt different from gameplay.
      renderDemoSimFrame(ctx, sim, def, fx, now, dt, true);
      // Overlay responsive eyes at the sim's head position. The sim head is
      // at (sim.x, sim.y) in world coords; the ctx transform maps world→canvas.
      // moveAngle=targetAngle=sim.ang (no mouse in preview → look forward).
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

  if (!def) return null;
  // CSS sizing matches GameSnakePreview's card canvas: full card width,
  // fixed 80px height (the card box is h-[140px] mobile / h-[80px] desktop,
  // exactly like the preset/lion cards).
  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height: `${BH}px`, display: 'block' }} />;
}
