// ============================================================================
// neon-runtime.ts — platform picker for the Neon Serpents rendering stack (S2)
// ============================================================================
// Chooses the NMSpriteFactory backing S1's neon-serpents* modules:
//   • native (iOS/Android): skia-ctx.ts — GPU offscreen Skia surfaces
//   • web    (Expo-web export): web-ctx.ts — DOM <canvas> sprites (Chrome caps
//     ~16 WebGL contexts; the web build must not burn one per sprite — see
//     snake-paints.ts "white box" note). The game canvas itself still renders
//     with Skia on web; skia-ctx lazily converts DOM sprites to SkImages.
//
// installNeonSpriteFactory() auto-runs ONCE at first import (guarded) — every
// consumer that imports this module (snake-render-core, neon-preview, …) gets
// a working factory without extra boot wiring.
// ============================================================================

import { Platform } from 'react-native';
import type { SkCanvas, SkImage } from '@shopify/react-native-skia';
import type { NMGfxCtx, NMSpriteFactory, NMSprite } from './neon-ctx';
import { getNMSpriteFactory, setNMSpriteFactory } from './neon-ctx';
import { attachSkiaCanvas, getSkImageFromSprite } from './skia-ctx';
import type { NeonPreviewOpts } from './neon-preview';
import { getNeonSkin, type NeonSkinDef } from './neon-serpents';

let _installed = false;

/**
 * Install the platform sprite factory. Idempotent (no-op once installed).
 * Called automatically at module import; call again manually only after
 * setNMSpriteFactory(null).
 */
export function installNeonSpriteFactory(): void {
  if (_installed && getNMSpriteFactory()) return;
  if (Platform.OS === 'web') {
    // Lazy require — web-ctx is never evaluated on native.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createWebSpriteFactory } = require('./web-ctx') as {
      createWebSpriteFactory(): NMSpriteFactory;
    };
    setNMSpriteFactory(createWebSpriteFactory());
  } else {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createSkiaSpriteFactory } = require('./skia-ctx') as {
      createSkiaSpriteFactory(): NMSpriteFactory;
    };
    setNMSpriteFactory(createSkiaSpriteFactory());
  }
  _installed = true;
}

installNeonSpriteFactory();

// ─── Context accessors (consumed by snake-render-core / previews) ────────────

/** Skia canvas → NMGfxCtx (shared instance, zero-alloc per snake per frame). */
export function getNeonGfxCtxForSkia(canvas: SkCanvas): NMGfxCtx {
  return attachSkiaCanvas(canvas);
}

/** Browser 2D context → NMGfxCtx (web export / sandbox preview only). */
export function getNeonGfxCtxForDom2d(ctx2d: CanvasRenderingContext2D): NMGfxCtx {
  // Lazy require — web-ctx is never evaluated on native.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createDomGfxCtx } = require('./web-ctx') as {
    createDomGfxCtx(c: CanvasRenderingContext2D): NMGfxCtx;
  };
  return createDomGfxCtx(ctx2d);
}

// ─── Shared preview renderer (used by neon-preview.ts on both platforms) ────

/**
 * Draw the Neon Serpents shop preview (web GameSnakePreview coil math +
 * card background) into an EXISTING Skia canvas at logical size (0,0,w,h).
 * Returns the resolved NeonSkinDef (null when the id is unknown).
 */
export function renderNeonSkinPreview(
  canvas: SkCanvas,
  skinIdOrDef: string | NeonSkinDef,
  width: number,
  height: number,
  nowMs: number,
  opts?: NeonPreviewOpts,
): NeonSkinDef | null {
  const skin =
    typeof skinIdOrDef === 'string'
      ? getNeonSkin(skinIdOrDef) ?? null
      : skinIdOrDef;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { renderNeonSkinPreviewInto } = require('./neon-preview') as {
    renderNeonSkinPreviewInto(
      ctx: NMGfxCtx,
      skin: NeonSkinDef | null,
      width: number,
      height: number,
      nowMs: number,
      opts?: NeonPreviewOpts,
    ): void;
  };
  const g = attachSkiaCanvas(canvas);
  renderNeonSkinPreviewInto(g, skin, width, height, nowMs, opts);
  return skin;
}

/** Internal: SkImage snapshot of a finished preview sprite (native path). */
export function neonPreviewSpriteToImage(sprite: NMSprite | null): SkImage | null {
  if (!sprite) return null;
  return getSkImageFromSprite(sprite);
}
