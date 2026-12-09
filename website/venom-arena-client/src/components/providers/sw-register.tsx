'use client';

import { useEffect } from 'react';

/**
 * T4-M3: registers the offline-shell service worker (public/sw.js).
 *
 * PRODUCTION-ONLY on purpose: in `next dev` a service worker caches stale
 * HMR chunks and breaks hot reload / the live preview. When the app is
 * deployed via a production build (`next build` + standalone start), this
 * activates the offline shell.
 *
 * DEV CLEANUP (2026-09-14): a SW registered by a previous production
 * session persists across browser sessions and keeps serving stale
 * /_next/static/* chunks (cache-first strategy) even after a fresh
 * `next dev` server starts — so returning users see old UI until they
 * hard-refresh. To kill this forever, in dev mode we now actively
 * unregister every SW and wipe every cache on each page load.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // DEV MODE: purge any stale SW + caches from a previous prod session.
    // This is the difference between "user sees stale code" and "user sees
    // fresh code on first load". Runs on every navigation in dev.
    if (process.env.NODE_ENV !== 'production') {
      let cancelled = false;
      (async () => {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          if (!cancelled && regs.length > 0) {
            // Force a clean reload so no in-flight stale responses remain.
            window.location.reload();
          }
        } catch {
          // Best-effort cleanup — never surface errors to the user.
        }
      })();
      return () => { cancelled = true; };
    }

    // PRODUCTION: register the offline-shell SW.
    const register = () => {
      // FIX S10: `updateViaCache: 'none'` — the update CHECK itself must
      // bypass the browser HTTP cache. iOS WebKit was serving a stale cached
      // sw.js to the update check after deployments, so the old SW kept
      // controlling pages and the activate-time cache cleanup never ran.
      // `reg.update()` additionally forces an update check on EVERY page
      // load instead of waiting for the browser's own rare checks — a new
      // deploy is picked up on the first visit, not "eventually".
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update())
        .catch(() => {
          // Offline shell is progressive enhancement — never surface errors.
        });
      // NOTE: Do NOT add a controllerchange reload listener. It causes the
      // page to reload mid-video when a new SW activates — the intro video
      // plays for 3 sec then restarts. The SW will take over on the NEXT
      // page load naturally; no forced reload needed.
    };

    if (document.readyState === 'complete') {
      register();
      return;
    }
    window.addEventListener('load', register, { once: true });
    return () => window.removeEventListener('load', register);
  }, []);

  return null;
}
