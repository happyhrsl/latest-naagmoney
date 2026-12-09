'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { PlayerProfile } from '@/lib/types';
import { apiUrl } from '@/lib/api-base';
import { setActiveBackgroundTheme } from '@/lib/snake/backgrounds';
import {
  installCsrfInterceptor,
  refreshCsrfToken,
} from '@/lib/api-client';
import { initAudio } from '@/lib/audio';
import { getSettings } from '@/lib/settings';
import { generateCustomSegments } from '@/components/panels/cosmetics/cosmetics-utils';
import type { CustomSkinState } from '@/components/panels/cosmetics/cosmetics-types';

const PLAYER_CACHE_KEY = 'va_player_cache';

// React-documented isomorphic layout-effect alias: on the client this is
// useLayoutEffect (runs right after hydration commits but BEFORE the browser
// paints — so state restored here never flashes the wrong UI); on the server
// it is useEffect (layout effects are not allowed during SSR).
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface AuthCtx {
  player: PlayerProfile | null;
  loading: boolean;
  /** Audit U10: true when /api/auth/me rejected the session because the account is banned */
  banned: boolean;
  refresh: () => Promise<void>;
  setPlayer: (p: PlayerProfile | null) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({
  player: null,
  loading: true,
  banned: false,
  refresh: async () => {},
  setPlayer: () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  // HYDRATION-SAFE session restore — root-cause fix for React error #418
  // ("Expected server HTML to contain a matching <HTML>") for LOGGED-IN
  // users:
  //
  // The homepage HTML is statically prerendered — the server ALWAYS renders
  // the logged-out LandingPage (it has no cookies/identity at build time).
  // The old code read localStorage INSIDE the useState initializers, so a
  // logged-in visitor's very FIRST client render already had a non-null
  // player (dashboard tree) while the server HTML it must hydrate against
  // shows the LandingPage → hydration mismatch → React error #418 → React
  // threw away the whole server DOM (which also broke Google auto-ads
  // anchors → the "no_div" adsbygoogle error). Logged-out visitors never
  // diverged — which is exactly why the error survived every deploy while
  // Incognito/clean browsers and AdSense reviewers never saw it.
  //
  // FIX: the first client render is player:null + loading:true on BOTH
  // server and client (byte-identical to the prerendered HTML), then the
  // cached session is restored in a post-hydration PRE-PAINT layout effect.
  // Layout effects flush before the browser paints, so logged-in users still
  // see their dashboard instantly — same UX as before, minus the #418.
  const [player, setPlayer] = useState<PlayerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [banned, setBanned] = useState(false);

  // Restore the cached session ("stay logged in" across reloads/offline)
  // immediately after hydration, before first paint. refresh() below still
  // re-syncs against the server in the background.
  useIsoLayoutEffect(() => {
    try {
      const cached = localStorage.getItem(PLAYER_CACHE_KEY);
      if (!cached) return;
      const restored = JSON.parse(cached) as PlayerProfile;
      if (restored) {
        setPlayer(restored);
        setLoading(false); // cached session → skip the spinner; refresh() re-syncs
      }
    } catch {
      // Corrupted cache — ignore it; refresh() will resolve the real state.
    }
  }, []);

  // FIX CROSS-ACCOUNT: when the logged-in player changes (different userTag),
  // clear ALL stale state from the previous account. This prevents:
  // - Admin's skin from appearing on P H's snake (localStorage + runtime cache)
  // - Old guest's tactical challenges from showing for 3 seconds
  // - Gameplay lag/hangs from stale runtime caches
  const prevPlayerTagRef = useRef<string | null>(null);
  useEffect(() => {
    const currentTag = player?.userTag ?? null;
    if (prevPlayerTagRef.current !== null && prevPlayerTagRef.current !== currentTag) {
      // Player changed — clear ALL stale state
      try {
        // 1. Clear localStorage custom skin state
        localStorage.removeItem('venom_custom_skin_state');
        // FIX RACE E: clear music position so Player A's saved position
        // doesn't bleed into Player B's session (was causing "music works
        // for one player but not another" on shared devices).
        localStorage.removeItem('naagmoney_music_position');
        // 2. Dispatch a custom event so the game-socket can clear its runtime cache
        window.dispatchEvent(new CustomEvent('naagmoney:account-switch'));
      } catch {}
    }
    prevPlayerTagRef.current = currentTag;
  }, [player?.userTag]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/auth/me'), { cache: 'no-store' });
      if (!res.ok) {
        // Only clear the player if the server explicitly rejected the session
        // (e.g., 401 Unauthorized, 403 Banned). Don't clear on network errors.
        setPlayer(null);
        try { localStorage.removeItem(PLAYER_CACHE_KEY); } catch {}
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setBanned(res.status === 403 && data.error === 'banned');
        return;
      }
      const data = await res.json();
      if (data.takenOver) {
        toast.error('Your account was logged in on another device. Please log in again to continue.');
      }
      const newPlayer = data.player || null;
      setPlayer(newPlayer);
      // Cache the player profile so it survives offline reloads
      try {
        if (newPlayer) {
          localStorage.setItem(PLAYER_CACHE_KEY, JSON.stringify(newPlayer));
          // FIX: restore custom skin state from DB if localStorage was cleared
          const existingSkin = localStorage.getItem('venom_custom_skin_state');
          if (!existingSkin && newPlayer.currentSkin && newPlayer.customSkins?.length > 0) {
            const skinEntry = newPlayer.customSkins.find((sk: any) => sk.id === newPlayer.currentSkin);
            if (skinEntry) {
              const segments = generateCustomSegments(
                skinEntry.colors,
                skinEntry.bodyStyle as any,
                skinEntry.taperStyle as any,
                skinEntry.glow
              );
              const skinState: CustomSkinState = {
                useCustomSkin: true,
                currentSkin: newPlayer.currentSkin,
                customSkinSegments: segments,
                ownerTag: newPlayer.userTag,
              };
              localStorage.setItem('venom_custom_skin_state', JSON.stringify(skinState));
            }
          }
        } else {
          localStorage.removeItem(PLAYER_CACHE_KEY);
        }
      } catch {}
      setBanned(false);
    } catch {
      // Network error (offline, server unreachable, etc.).
      // DO NOT log the user out — preserve the existing player session so
      // they can continue using the app offline (e.g., offline practice
      // arena) and auto-reconnect when the internet returns.
      // The player state already has the cached value from localStorage
      // (or the previous successful fetch), so the user stays logged in.
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch(apiUrl('/api/auth/logout'), { method: 'POST' });
    } catch {}
    setPlayer(null);
    setBanned(false);
    try { localStorage.removeItem(PLAYER_CACHE_KEY); } catch {}
  }, []);

  // Wrap setPlayer so external callers also update the cache
  const setPlayerWithCache = useCallback((p: PlayerProfile | null) => {
    setPlayer(p);
    try {
      if (p) {
        localStorage.setItem(PLAYER_CACHE_KEY, JSON.stringify(p));
      } else {
        localStorage.removeItem(PLAYER_CACHE_KEY);
      }
    } catch {}
  }, []);

  // Audit SEC-03 (CSRF) bootstrap:
  //   1. Install the global fetch interceptor (idempotent) so all existing
  //      direct-fetch call sites get the `x-csrf-token` header injected on
  //      mutating requests without a risky mass refactor.
  //   2. Fetch a CSRF token from /api/auth/csrf. The endpoint is exempt from
  //      CSRF (it mints the token) and from auth (login form needs it before
  //      session exists). The cookie is the source of truth — refreshCsrfToken
  //      ensures it exists on the very first page load.
  // Runs once on mount, before the auth/me refresh below, so the cookie is
  // set by the time any mutating call fires.
  useEffect(() => {
    installCsrfInterceptor();
    void refreshCsrfToken();
    getSettings();
    // NOTE: initAudio() is NOT called here. It registers global click/touch
    // listeners that start theme music on ANY interaction — including on
    // the landing page (logged-out). We only want music in the GAME (after
    // login). initAudio() is now called in a separate effect below, gated
    // on `player` being non-null (logged in).
  }, []);

  // Initialize the audio system ONLY when the player is logged in.
  // This prevents theme music from starting on clicks on the landing page.
  // initAudio() registers global pointerdown/mousedown/touchstart/keydown
  // listeners → unlockAudio() → syncMusic() → startMusic() if music is on.
  // By gating it on `player`, those listeners don't exist on the landing page.
  useEffect(() => {
    if (!player) return;
    initAudio();
  }, [player]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Push the equipped arena background into the render module whenever the
  // profile loads/refreshes (covers every equip path: shop → refresh() → here).
  useEffect(() => {
    setActiveBackgroundTheme(player?.currentBackground);
  }, [player?.currentBackground]);

  return (
    <Ctx.Provider value={{ player, loading, banned, refresh, setPlayer: setPlayerWithCache, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  return useContext(Ctx);
}
