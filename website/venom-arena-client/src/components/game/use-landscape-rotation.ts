'use client';

// VA-LANDSCAPE-ROTATION: makes "Landscape in matches" actually work on the
// desktop preview + mobile browsers where the native orientation lock fails.
//
// The native path (Capacitor @capacitor/screen-orientation) rotates the
// PHYSICAL device — works in the native Android/iOS app. On the WEB,
// `screen.orientation.lock('landscape')` is a silent no-op on desktop
// browsers and only works on mobile browsers in fullscreen mode. So a user
// testing "Landscape in matches" in the desktop preview sees nothing happen.
//
// This hook adds a CSS-rotation fallback: when landscapeInMatch is on AND the
// viewport is STILL portrait (i.e. the native/fullscreen lock didn't engage),
// the game container is CSS-rotated 90° so it DISPLAYS as landscape. The
// InputHandler's `rotated` flag is set so touch/mouse coordinates are
// translated through the rotation (see input.ts toInternal).
//
// Flow:
//   1. On mount, if landscapeInMatch: try native orientation lock + fullscreen.
//   2. Track viewport aspect via resize listener.
//   3. shouldRotate = landscapeInMatch && viewportIsPortrait (h > w).
//   4. set input.rotated = shouldRotate (live).
//   5. On unmount: restore the user's normal orientation + exit fullscreen.
//
// Returns shouldRotate so the game component can apply the CSS transform.

import { useEffect, useState, type MutableRefObject } from 'react';
import type { InputHandler } from './input';
import { getSettings } from '@/lib/settings';
import { applyOrientation } from '@/lib/orientation';
import { isTouchDevice } from '@/lib/device';

function viewportIsPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

export function useLandscapeRotation(
  inputRef: MutableRefObject<InputHandler | null>,
): boolean {
  // Read the setting once at mount — matches the existing wasLandscapeInMatch
  // snapshot pattern. (If the user changes it mid-match, the change applies on
  // the next arena entry.)
  const enabled = getSettings().landscapeInMatch;
  const [shouldRotate, setShouldRotate] = useState(() => enabled && viewportIsPortrait());

  useEffect(() => {
    if (!enabled) {
      inputRef.current?.setRotated(false);
      return;
    }

    // Try the native + fullscreen path (mobile web only). Best-effort —
    // failures fall through to the CSS rotation fallback below.
    // Desktop: skip native orientation lock + requestFullscreen entirely —
    // desktop can't lock orientation, and requestFullscreen() puts the browser
    // into native fullscreen (user has to press ESC to exit). The CSS rotation
    // fallback below handles the visual rotation on desktop without fullscreen.
    if (isTouchDevice()) {
      void applyOrientation('landscape');
      // Fullscreen request (mobile browsers require this before orientation.lock).
      // Needs a user gesture — entering the arena is one, but React's useEffect
      // may run after the gesture expired. Chrome is lenient; Safari is stricter.
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        el.requestFullscreen().catch(() => { /* best-effort */ });
      }
    }

    const recompute = () => {
      const next = enabled && viewportIsPortrait();
      setShouldRotate(next);
      inputRef.current?.setRotated(next);
    };
    recompute(); // set initial state on the input handler
    window.addEventListener('resize', recompute);
    window.screen?.orientation?.addEventListener?.('change', recompute);

    return () => {
      window.removeEventListener('resize', recompute);
      window.screen?.orientation?.removeEventListener?.('change', recompute);
      // Restore the user's normal orientation + exit fullscreen on arena exit.
      // (The input handler's `rotated` flag is not reset here — on unmount the
      // handler is destroyed; on a setting toggle, the re-setup's recompute()
      // sets the new value. Avoids the stale-ref cleanup warning.)
      void applyOrientation(getSettings().orientation);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => { /* best-effort */ });
      }
    };
  }, [enabled, inputRef]);

  return shouldRotate;
}
