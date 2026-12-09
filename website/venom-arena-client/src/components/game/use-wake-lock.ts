'use client';

// VA-WAKE-LOCK: keeps the screen awake during gameplay so the phone doesn't
// go to sleep while the user is playing (like YouTube/other games do).
//
// HOW IT WORKS:
// The Screen Wake Lock API (navigator.wakeLock.request('screen')) requires
// an ACTIVE user gesture on mobile browsers. The challenge: by the time
// React's useEffect runs (after the click that navigated to the game), the
// gesture is no longer "active" → the browser rejects the request.
//
// SOLUTION: Listen for the FIRST user interaction (pointerdown/touchstart/
// mousedown) inside the game and request the lock SYNCHRONOUSLY in that
// gesture handler (not in an async function called from it). The gesture
// is active during the event handler → the browser accepts the request.
//
// Once acquired, the lock keeps the screen on INDEFINITELY — no touches
// needed. The screen will NOT sleep for 3+ hours as long as:
// - The game component stays mounted
// - The page stays visible (not backgrounded)
//
// The browser can release the lock (page visibility change, low battery).
// We listen for the sentinel's 'release' event + re-acquire on the next
// interaction + re-acquire on visibilitychange.
//
// SUPPORTED on Chrome/Edge (Android + desktop), Safari 16.4+ (iOS).
// Falls back silently where unsupported.
//
// SHARED SINGLETON (2026-11-28): THREE components request a wake lock
// during a match — (home)/page.tsx (with !!player), GameCanvas, and
// OnlineSnakeGame. Without sharing, each mounted consumer acquired its OWN
// sentinel → the "[WakeLock] acquired" log appeared TWICE per match and two
// 30s re-request timers ran. One module-level sentinel + a consumer
// refcount fixes that: the lock is requested once while at least one
// consumer is active and released when the last consumer unmounts.

import { useEffect } from 'react';

type WakeLockSentinel = {
  release?: () => Promise<void>;
  addEventListener?: (event: string, handler: () => void) => void;
  removeEventListener?: (event: string, handler: () => void) => void;
  released?: boolean;
};
type WakeLockType = { request(type: string): Promise<WakeLockSentinel> };
type NavigatorWithWakeLock = Navigator & { wakeLock?: WakeLockType };

// ── Module-level shared state ────────────────────────────────────────────────
let sharedSentinel: WakeLockSentinel | null = null;
let sharedRequestInFlight = false;
let sharedConsumers = 0;

function wakeLockHeld(): boolean {
  return sharedSentinel !== null || sharedRequestInFlight;
}

/** Request the shared lock once. MUST be called synchronously from a user
 *  gesture handler on mobile — the gesture context is what satisfies the
 *  browser's requirement. */
function requestSharedWakeLock(): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as NavigatorWithWakeLock;
  if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;
  if (wakeLockHeld()) return; // already held (or request in flight)

  sharedRequestInFlight = true;
  try {
    // request() returns a Promise — calling it SYNCHRONOUSLY in the gesture
    // handler is what satisfies the browser's gesture requirement.
    const p = nav.wakeLock.request('screen');
    p.then((s: WakeLockSentinel) => {
      sharedRequestInFlight = false;
      if (sharedConsumers === 0) {
        // Every consumer unmounted while the request was in flight.
        s?.release?.();
        return;
      }
      sharedSentinel = s;
      // Listen for the browser releasing the lock (tab hidden, low battery).
      s?.addEventListener?.('release', () => {
        sharedSentinel = null;
      });
      console.log('[WakeLock] Screen wake lock acquired — screen will stay on during gameplay');
    }).catch(() => {
      sharedRequestInFlight = false;
      // Gesture didn't satisfy the browser — will retry on next interaction.
    });
  } catch {
    sharedRequestInFlight = false;
    // ignore
  }
}

/** Drop one consumer; release the shared lock only when the LAST one leaves. */
function releaseSharedWakeLockForOneConsumer(): void {
  sharedConsumers = Math.max(0, sharedConsumers - 1);
  if (sharedConsumers === 0) {
    const s = sharedSentinel;
    sharedSentinel = null;
    s?.release?.();
  }
}

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    if (typeof navigator === 'undefined') return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;

    sharedConsumers += 1;

    // 1. Try immediately (works on desktop browsers that don't require a
    //    gesture). No-ops if another consumer already holds the lock.
    requestSharedWakeLock();

    // 2. Retry on EVERY user interaction until acquired.
    //    Mobile browsers require an active gesture — the event handler IS
    //    the gesture context, so requestSharedWakeLock() called from here
    //    works.
    const onInteraction = () => {
      if (!wakeLockHeld()) requestSharedWakeLock();
    };
    document.addEventListener('pointerdown', onInteraction, { passive: true });
    document.addEventListener('touchstart', onInteraction, { passive: true });
    document.addEventListener('mousedown', onInteraction, { passive: true });
    document.addEventListener('keydown', onInteraction, { passive: true });

    // 3. Re-acquire on visibilitychange (tab returns to foreground). The
    //    browser auto-releases the lock on background → its 'release' event
    //    clears the shared sentinel → we simply re-request here.
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !wakeLockHeld()) {
        // visibilitychange is NOT a user gesture, but most browsers allow
        // wake lock re-acquisition if it was previously held.
        requestSharedWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // 4. Periodic safety net: re-request every 30 seconds if not acquired.
    //    This catches edge cases where the lock was released silently and
    //    no interaction has happened yet.
    const safetyInterval = setInterval(() => {
      if (!wakeLockHeld() && document.visibilityState === 'visible') {
        // This won't work without a gesture on mobile, but on desktop it
        // provides a safety net.
        requestSharedWakeLock();
      }
    }, 30000);

    return () => {
      document.removeEventListener('pointerdown', onInteraction);
      document.removeEventListener('touchstart', onInteraction);
      document.removeEventListener('mousedown', onInteraction);
      document.removeEventListener('keydown', onInteraction);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(safetyInterval);
      releaseSharedWakeLockForOneConsumer();
    };
  }, [active]);
}
