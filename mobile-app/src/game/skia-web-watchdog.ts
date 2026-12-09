// ============================================================================
// skia-web-watchdog.ts — WebGL context-loss self-healing (WEB PREVIEW ONLY)
// ============================================================================
// The web preview renders the world through react-native-skia's WebGL
// surface. Browsers (notably software-GL / backgrounded tabs / memory
// pressure on mobile) can DROP the WebGL context at any moment — the canvas
// then stays white while the React HUD keeps updating. RN Skia's built-in
// 'webglcontextrestored' path does not repaint pictures swapped through the
// imperative setPicture API, so we self-heal: detect the loss and remount
// the <SkiaPictureView> (key bump) — the render loop's next frame paints the
// new surface within one rAF.
//
// Native (iOS/Android) is untouched — the hook is a no-op there.
// ============================================================================

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { MutableRefObject } from 'react';

interface WatchdogSurface {
  /** The imperative ref currently attached to the live <SkiaPictureView>. */
  surfaceRef: MutableRefObject<unknown>;
  /** Watch only while the game screen is mounted. */
  enabled: boolean;
}

function findGameCanvas(surface: unknown): HTMLCanvasElement | null {
  // Preferred: the DOM node of the Skia view (RN-web forward-ref view).
  const direct = surface as { getDOMNode?: () => Element | null } | null;
  const node = direct?.getDOMNode?.();
  if (node) {
    const c = node.tagName === 'CANVAS' ? (node as HTMLCanvasElement) : node.querySelector('canvas');
    if (c) return c as HTMLCanvasElement;
  }
  // Fallback: the fullscreen game canvas (the world view is the only
  // canvas at ~viewport size while a game screen is mounted).
  const candidates = Array.from(document.querySelectorAll('canvas'));
  for (const c of candidates) {
    if (c.width >= window.innerWidth * 0.85 && c.height >= window.innerHeight * 0.85) return c;
  }
  return candidates.length > 0 ? (candidates[candidates.length - 1] as HTMLCanvasElement) : null;
}

function isContextLost(canvas: HTMLCanvasElement): boolean {
  try {
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    return !!gl && gl.isContextLost();
  } catch {
    return false;
  }
}

/**
 * Polls the game canvas for WebGL context loss and returns a remount key —
 * bump it onto the <SkiaPictureView key=...> so a dead surface is replaced
 * with a fresh one (the loop repaints it on the next frame).
 */
export function useSkiaSurfaceWatchdog({ surfaceRef, enabled }: WatchdogSurface): number {
  const [remountKey, setRemountKey] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return;
    let alive = true;
    const id = setInterval(() => {
      if (!alive) return;
      const canvas = findGameCanvas(surfaceRef.current);
      if (canvas && isContextLost(canvas)) {
        setRemountKey((k) => k + 1);
      }
    }, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [enabled, surfaceRef]);

  return remountKey;
}
