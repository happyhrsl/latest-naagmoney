// ============================================================================
// preview-visibility.ts — web-parity viewport gate for live shop previews
// ============================================================================
// FIELD REPORT (2026-12-02): "in skins and lab the snake skin previews are
// lagging a lot and seem stuck, very slow." Root cause: the shop gallery
// mounts ~199 animated Skia previews (136 free presets + 63 manufactured)
// and EVERY one runs a permanent 60fps rAF loop — the RN port dropped the
// web's IntersectionObserver gate (game-snake-preview.tsx:394 "pause rAF
// when off-screen — huge perf win with 20+ cards", demo-skin-preview.tsx:20
// "each card animates only while visible").
//
// Fix (same semantics, RN primitives): registered preview hosts are
// measured against the WINDOW every 300ms (one batched measureInWindow per
// host per tick — a trivial bridge cost compared to 199×60fps Skia picture
// records). A preview whose box sits fully outside the viewport (±40px
// slack) flips `visible=false`; the preview's rAF loop keeps ALIVE but
// skips the entire sim+draw when not visible — identical to the web's
// "off-screen → skip entirely (no movement sim, no draw, no rAF)".
//
// Loop lifecycle: the shared interval starts on the first registration and
// stops when the last host unregisters (panel unmount / view-tab switch).

import type { ComponentRef, MutableRefObject } from 'react';
import { Dimensions, type View } from 'react-native';

/** RN 0.88 host instance for a <View> ref — exposes measureInWindow. */
type ViewInstance = ComponentRef<typeof View>;

export interface PreviewVisibilityHandle {
  /** Read every frame from the preview's rAF loop. */
  visible: boolean;
}

interface TrackedHost {
  ref: MutableRefObject<ViewInstance | null>;
  handle: PreviewVisibilityHandle;
}

const hosts = new Map<string, TrackedHost>();
let seq = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let winH = 0;

function refreshWindowHeight(): void {
  try {
    winH = Dimensions.get('window').height;
  } catch {
    winH = 800;
  }
}

function measureAll(): void {
  if (winH <= 0) refreshWindowHeight();
  for (const host of hosts.values()) {
    const view = host.ref.current;
    if (!view) continue;
    view.measureInWindow((x: number, y: number, w: number, h: number) => {
      // ±40px slack so edge-of-viewport previews animate instead of popping.
      host.handle.visible = y < winH + 40 && y + h > -40;
      void x; void w; // unused
    });
  }
}

function startLoop(): void {
  if (timer !== null) return;
  refreshWindowHeight();
  // First pass runs almost immediately so fresh cards above the fold
  // animate right away (the first interval tick would otherwise stall them
  // for 300ms).
  setTimeout(measureAll, 50);
  timer = setInterval(measureAll, 300);
}

function stopLoop(): void {
  if (timer === null) return;
  clearInterval(timer);
  timer = null;
}

/** Register a preview host view. Returns the visibility handle the preview
 *  loop polls each frame. Call the returned unregister on unmount. */
export function trackPreviewVisibility(
  ref: MutableRefObject<ViewInstance | null>,
): { handle: PreviewVisibilityHandle; unregister: () => void } {
  const id = `pv_${++seq}`;
  const handle: PreviewVisibilityHandle = { visible: true };
  hosts.set(id, { ref, handle });
  startLoop();
  return {
    handle,
    unregister: () => {
      hosts.delete(id);
      if (hosts.size === 0) stopLoop();
    },
  };
}
